import { createClient } from '@supabase/supabase-js';
import {
  SUPABASE_URL_FALLBACK,
  SUPABASE_ANON_KEY_FALLBACK,
  extractJson,
  streamAIAsSSE,
} from '../ai.js';
import { rateLimit } from '../rate-limit.js';
import { persistAiInterest } from '../ai-interests.js';
import { vectorSearch, hasEmbeddings } from '../vectorize.js';
import {
  mergeAndDedupe,
  computeVisitorProfile,
  pickCtaVariant,
  SIGNAL_WEIGHTS,
  type VisitorProfile,
  type NormalizedEvent,
} from '../intent.js';
import { getBanditVariant } from '../bandit.js';
import { getDemandBlock, recordPrediction } from '../demand.js';

// Node runtime con margen para las llamadas a la IA (Gemini/OpenRouter).
export const config = { runtime: 'nodejs', maxDuration: 60 };

/**
 * Fetch the live catalog of houses directly from the Supabase database.
 * Used as the source of truth so the AI always answers with REAL data.
 *
 * RENDIMIENTO: se reutiliza UN solo cliente de Supabase y el catálogo se
 * guarda en memoria (caché con TTL corto) para no volver a descargar toda la
 * tabla en cada mensaje del chat. Esto quita ~200-800ms por respuesta.
 */
const CATALOG_CACHE_TTL_MS = 60_000;
let catalogCache: { at: number; data: any[] } | null = null;
let supabaseClient: ReturnType<typeof createClient> | null = null;

function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;
  const url = (process.env.SUPABASE_URL || SUPABASE_URL_FALLBACK).replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY_FALLBACK;
  supabaseClient = createClient(url, key);
  return supabaseClient;
}

// ─── MOTOR DE CONVERSIÓN · perfil del visitante (FASE D) ─────────────────────
// El Asesor lee el expediente acumulado del visitante (vistas, dwell, contactos,
// comparaciones, preguntas) para CONVENCER con datos reales y decidir el CTA
// determinista. Todo es aditivo y a prueba de fallos: si falta una tabla, el
// perfil queda vacío y el chat funciona EXACTAMENTE como hoy.

/** Últimos N meses como claves 'YYYY-MM' (mismo formato de house_interest_events). */
function lastNMonthKeys(n: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

const PROFILE_CACHE_TTL_MS = 45_000;
const profileCache = new Map<string, { at: number; data: VisitorProfile }>();

/**
 * Construye el "muñeco" del visitante en tiempo real (con lib/intent.ts).
 * Cache por visitante (TTL 45s, mismo patrón que catalogCache). Si alguna
 * tabla no existe o hay error → null (el chat sigue igual que antes).
 */
async function buildVisitorProfile(
  visitorId: string,
  catalog: any[]
): Promise<VisitorProfile | null> {
  const cached = profileCache.get(visitorId);
  if (cached && Date.now() - cached.at < PROFILE_CACHE_TTL_MS) return cached.data;

  try {
    const client = getSupabaseClient();
    if (!client || !visitorId) return null;

    const months3 = lastNMonthKeys(3);
    const [interestRes, conversionRes, aiRes, dwellRes, searchRes] = await Promise.all([
      client
        .from('house_interest_events')
        .select('house_id, kind, month, created_at')
        .eq('visitor_id', visitorId)
        .in('month', months3),
      client
        .from('conversion_events')
        .select('house_id, event_type, cta_variant, source, month, created_at')
        .eq('visitor_id', visitorId)
        .in('month', months3),
      client
        .from('ai_interests')
        .select('kind, query, budget_usd, area_m2, house_ids, month, created_at')
        .eq('visitor_id', visitorId)
        .in('month', months3),
      client
        .from('house_view_sessions')
        .select('house_id, dwell_sec, created_at, updated_at')
        .eq('visitor_id', visitorId),
      client
        .from('search_events')
        .select('kind, query, filters, house_ids, result_count, month, created_at')
        .eq('visitor_id', visitorId)
        .in('month', months3),
    ]);

    const merged = mergeAndDedupe({
      interestRows: Array.isArray(interestRes?.data) ? interestRes.data : [],
      conversionRows: Array.isArray(conversionRes?.data) ? conversionRes.data : [],
      aiRows: Array.isArray(aiRes?.data) ? aiRes.data : [],
      dwellRows: Array.isArray(dwellRes?.data) ? dwellRes.data : [],
    });

    // ── search_events: búsquedas, filtros y comparaciones del catálogo ────
    // Complementa el muñeco aunque el visitante solo busque/filtre SIN abrir
    // fichas. Degradable: tabla ausente o error → estas señales se ignoran en
    // silencio y el perfil queda exactamente como antes.
    const searchRows: any[] = Array.isArray(searchRes?.data) ? searchRes.data : [];
    const searchEvents: NormalizedEvent[] = [];
    const searchCities: string[] = [];
    const searchStyles: string[] = [];
    let searchBedrooms: number | null = null;
    let searchBudget: { min?: number | null; max?: number | null; mid?: number | null } | undefined;
    for (const s of searchRows) {
      if (!s || !s.kind) continue;
      // Comparaciones: cada casa comparada suma una señal 'compare' (la misma
      // que ya reconoce lib/intent.ts) para alimentar comparaciones del muñeco.
      if (s.kind === 'compare' && Array.isArray(s.house_ids) && s.house_ids.length > 0) {
        const createdMs = typeof s.created_at === 'string' ? new Date(s.created_at).getTime() : 0;
        const daysSince = createdMs > 0 ? Math.max(0, (Date.now() - createdMs) / 86400000) : 0;
        (s.house_ids as string[]).slice(0, 20).forEach((hid, i) => {
          if (!hid) return;
          searchEvents.push({
            houseId: hid,
            kind: 'compare',
            daysSince,
            weight: SIGNAL_WEIGHTS.compare.w,
            dedupeKey: `searchcmp:${hid}::${String(s.created_at ?? createdMs)}::${i}`,
          });
        });
      }
      // Preferencias desde los filtros aplicados (jsonb llave→valor).
      const filters =
        s.filters && typeof s.filters === 'object'
          ? (s.filters as Record<string, unknown>)
          : null;
      if (!filters) continue;
      if (typeof filters.city === 'string' && filters.city !== 'Todas' && !searchCities.includes(filters.city)) {
        searchCities.push(filters.city);
      }
      if (typeof filters.style === 'string' && filters.style !== 'Todos' && !searchStyles.includes(filters.style)) {
        searchStyles.push(filters.style);
      }
      const beds = Number(filters.bedrooms || 0);
      if (Number.isInteger(beds) && beds > 0 && (searchBedrooms === null || beds > searchBedrooms)) {
        searchBedrooms = beds;
      }
      const minUsd = Number(filters.minPrice || 0);
      const maxUsd = Number(filters.maxPrice || 0);
      let lo = minUsd;
      let hi = maxUsd;
      if (hi > 0 && hi < lo) hi = lo * 1.3;
      if (lo > 0 && hi === 0) hi = lo * 1.3;
      if (hi > 0 && lo === 0) lo = hi * 0.7;
      if (lo > 0 && hi > 0) {
        if (!searchBudget || hi > (searchBudget.max ?? 0)) {
          searchBudget = { min: Math.round(lo), max: Math.round(hi), mid: Math.round((lo + hi) / 2) };
        }
      }
    }

    // Ciudades/estilos desde las casas con las que interactuó (catálogo real).
    const catalogById = new Map<string, any>(catalog.map((h: any) => [h.id, h]));
    const cities: string[] = [];
    const styles: string[] = [];
    for (const e of merged.events) {
      if (!e.houseId) continue;
      const h = catalogById.get(e.houseId);
      if (!h) continue;
      if (h.city && !cities.includes(h.city)) cities.push(h.city);
      if (h.style && !styles.includes(h.style)) styles.push(h.style);
    }
    // Mezcla con lo derivado de búsquedas/filtros (sin duplicados).
    for (const c of searchCities) if (!cities.includes(c)) cities.push(c);
    for (const st of searchStyles) if (!styles.includes(st)) styles.push(st);

    // Presupuesto: el más alto declarado en el chat/consultas IA (real del cliente).
    const budgets = (aiRes?.data ?? [])
      .map((r: any) => Number(r.budget_usd) || 0)
      .filter((b: number) => b > 0);
    const budgetUsd = budgets.length > 0 ? Math.max(...budgets) : undefined;
    const budget = budgetUsd
      ? { min: Math.round(budgetUsd * 0.7), max: budgetUsd, mid: budgetUsd }
      : searchBudget;

    if (
      merged.events.length === 0 &&
      Object.keys(merged.timeByHouse).length === 0 &&
      searchEvents.length === 0
    ) {
      return null; // visitante sin actividad: no hay expediente, todo igual
    }

    const profile = computeVisitorProfile({
      events: [...merged.events, ...searchEvents],
      timeByHouse: merged.timeByHouse,
      cities: cities.slice(0, 5),
      styles: styles.slice(0, 5),
      bedrooms: searchBedrooms,
      budget,
      lastActivityAt: merged.lastActivityMs
        ? new Date(merged.lastActivityMs).toISOString()
        : null,
    });

    profileCache.set(visitorId, { at: Date.now(), data: profile });
    return profile;
  } catch (err: any) {
    console.warn('[DURAN] buildVisitorProfile fallback (chat sigue igual):', err?.message);
    return null;
  }
}

/** Fuente de verdad de la variante A/B: nunca inventa urgencia/disponibilidad. */
async function resolveCtaVariant(
  visitorId: string,
  dominantHouseId: string,
  catalogById: Map<string, any>
): Promise<string> {
  let priceDropped = false;
  let availableNow = false;
  try {
    if (dominantHouseId) {
      const client = getSupabaseClient();
      const st = String(catalogById.get(dominantHouseId)?.buildStatus ?? '').toLowerCase();
      availableNow = /disponible|inmediat|listo|entrega/.test(st);
      if (client) {
        const { data } = await client
          .from('house_price_snapshots')
          .select('house_id, price_usd, created_at')
          .eq('house_id', dominantHouseId)
          .order('created_at', { ascending: false })
          .limit(2);
        if (Array.isArray(data)) {
          const rows = data as Array<{ price_usd?: number | null }>;
          if (rows.length >= 2) {
            const a = Number(rows[0]?.price_usd) || 0;
            const b = Number(rows[1]?.price_usd) || 0;
            if (a > 0 && b > 0 && a < b) priceDropped = true;
          }
        }
      }
    }
  } catch {
    /* sin snapshots → nunca inventar urgencia */
  }
  // Variantes con razón REAL primero: el bandit NUNCA las elige (ni inventa).
  if (priceDropped) return 'URGENCY';
  if (availableNow) return 'AVAILABILITY';
  // APRENDIZAJE DEL CTA (bandit): con suficientes impresiones reales elige la
  // variante que más convierte en WhatsApp; si aún no hay datos, el A/B
  // determinista (hash) sigue controlando. Nunca empeora lo de antes.
  const banditClient = getSupabaseClient();
  const banditVariant = banditClient ? await getBanditVariant(banditClient) : null;
  if (banditVariant) return banditVariant;
  return pickCtaVariant({
    visitorId,
    houseId: dominantHouseId,
    priceDropped,
    availableNow,
  });
}

/** Bloque EXPEDIENTE DEL CLIENTE para el prompt (formato exacto del plan). */
function buildExpedienteBlock(
  profile: VisitorProfile,
  catalogById: Map<string, any>
): string {
  const destacada = profile.casaDestacada;
  const destacadaTitle = destacada
    ? String(catalogById.get(destacada.id)?.title || `Casa ${destacada.id}`)
    : null;
  const minutos =
    destacada && destacada.dwellSec > 0
      ? ` (~${(destacada.dwellSec / 60).toFixed(1)} min)`
      : '';
  const zonas = profile.ciudades.slice(0, 3).join(', ');
  const presupuesto = profile.presupuesto?.min && profile.presupuesto?.max
    ? `$${profile.presupuesto.min.toLocaleString()}–$${profile.presupuesto.max.toLocaleString()}`
    : 'No declarado';
  const intencionLabel =
    profile.purchaseIntentLevel === 'very_hot'
      ? 'MUY ALTA'
      : profile.purchaseIntentLevel === 'hot'
        ? 'ALTA'
        : profile.purchaseIntentLevel === 'warm'
          ? 'MEDIA'
          : 'BAJA';

  const lines = [
    'EXPEDIENTE DEL CLIENTE',
    destacadaTitle
      ? `- Propiedad de mayor interés: ${destacadaTitle}${minutos}.`
      : '- Aún no hay una propiedad dominante; sigue ayudándole a descubrir.',
    `- Vistas: ${profile.vistas} · Favoritos: ${profile.favoritos} · Contactos: ${profile.contactos} · Comparaciones: ${profile.comparaciones}.`,
  ];
  if (zonas) lines.push(`- Zona de interés: ${zonas}.`);
  lines.push(`- Presupuesto: ${presupuesto}.`);
  lines.push(`- Intención: ${intencionLabel} (${profile.purchaseIntentScore}). · Etapa: ${profile.behaviorStage.toUpperCase()}. · Próxima acción: ${profile.nextBestAction}.`);
  lines.push(
    'INSTRUCCIÓN: prioriza la propiedad con mayor afinidad. Si la intención es alta, NO prolongues la conversación: conduce hacia COTIZAR o AGENDAR VISITA PRESENCIAL. El botón de WhatsApp del chat permite hacerlo directamente con un clic. Nunca inventes información.'
  );
  return lines.join('\n');
}

async function fetchCatalogFromSupabase() {
  // Caché en memoria de la función serverless (se limpia sola tras 60s).
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_CACHE_TTL_MS) {
    return catalogCache.data;
  }

  const client = getSupabaseClient();

  const { data, error } = await client
    .from('houses')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const rows = Array.isArray(data) ? data : [];
  catalogCache = { at: Date.now(), data: rows };
  return rows;
}

// Vercel Serverless Function for the Gemini AI Conversational Search (chatbot)
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  // Mitigación de abuso/agotamiento de cuota de IA (ver lib/rate-limit.ts).
  const rl = rateLimit(req);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res
      .status(429)
      .json({ error: 'Demasiadas solicitudes. Intenta de nuevo en unos segundos.' });
  }

  try {
    const { prompt, userBudget, userArea, housesCatalog, history, userName, isSearch, visitorId } = req.body || {};

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Un prompt válido es requerido.' });
    }

    // ─── CATÁLOGO: vector search → frontend cache → Supabase ──────────────
    // 1) Si el frontend envía el catálogo (ya cacheado en cliente), úsalo.
    // 2) Si hay embeddings, hace búsqueda semántica (<50ms, muy relevante).
    // 3) Fallback: descarga el catálogo completo de Supabase (con caché 60s).
    let catalogSource: any[] =
      Array.isArray(housesCatalog) && housesCatalog.length > 0
        ? housesCatalog
        : [];

    if (catalogSource.length === 0) {
      try {
        if (await hasEmbeddings()) {
          // Búsqueda semántica: entiende el significado del prompt, no solo palabras.
          catalogSource = await vectorSearch(prompt, {
            matchCount: 10,
            bedrooms: userArea ? undefined : undefined,
          });
        }
      } catch {
        /* sin embeddings aún: cae al fallback */
      }
    }

    if (catalogSource.length === 0) {
      try {
        catalogSource = await fetchCatalogFromSupabase();
      } catch (err: any) {
        console.warn('Supabase fallback fetch failed:', err?.message);
      }
    }

    // El cliente indica si el mensaje es una búsqueda de propiedades o una mera
    // conversación (saludo, pregunta general). En conversación NO incrustamos el
    // catálogo completo: es lo que hacía extremadamente lenta la respuesta al
    // "hola" (el modelo procesaba 150 obras aunque no hicieran falta).
    const isRealSearch = isSearch === true;

    // Contexto SLIM para el modelo: solo los campos que la IA necesita para
    // recomendar (precios, área, habitaciones, estilo, etc.). Quitar
    // description/features/amenities reduce mucho los tokens del prompt y hace
    // que la respuesta llegue bastante más rápido. Se acota a 150 obras para
    // conservar TODA la variedad del catálogo real.
    const catalogContext = (isRealSearch ? catalogSource.slice(0, 150) : []).map((h: any) => ({
      id: h.id,
      code: h.code,
      title: h.title,
      subtitle: h.subtitle,
      style: h.style,
      city: h.city,
      locationZone: h.locationZone,
      listingType: h.listingType ?? h.listing_type ?? 'Venta',
      buildStatus: h.buildStatus ?? h.build_status,
      priceEstimateUSD: h.priceEstimateUSD ?? h.priceEstimateUsd ?? h.price,
      priceEstimateDOP: h.priceEstimateDOP,
      pricePerM2USD: h.pricePerM2USD,
      separationPriceUSD: h.separationPriceUSD,
      initialPriceUSD: h.initialPriceUSD,
      initialPriceDOP: h.initialPriceDOP,
      initialCurrency: h.initialCurrency,
      reservationPriceUSD: h.reservationPriceUSD,
      installmentCount: h.installmentCount,
      installmentPriceUSD: h.installmentPriceUSD,
      installmentCurrency: h.installmentCurrency,
      deliveryDate: h.deliveryDate,
      totalAreaM2: h.totalAreaM2 ?? h.area,
      coveredAreaM2: h.coveredAreaM2,
      bedrooms: h.bedrooms,
      bathrooms: h.bathrooms,
      garageCapacity: h.garageCapacity,
      floors: h.floors,
      buildTimeMonths: h.buildTimeMonths,
      energyRating: h.energyRating,
      featured: h.featured,
    }));

    // ─── DEMANDA GLOBAL (señal social honesta) ────────────────────────────
    // Solo en búsquedas reales y con caché TTL: un solo RPC barato que Postgres
    // resuelve en milisegundos y trae SOLO el top-4. Si falla → bloque vacío y
    // el prompt queda igual que antes (nunca rompe ni alarga la respuesta).
    let demandBlock = '';
    if (isRealSearch) {
      demandBlock = await getDemandBlock(
        getSupabaseClient(),
        new Map<string, any>(catalogContext.map((h: any) => [h.id, h]))
      );
    }

    // ─── CASAS EN PROMOCIÓN ("Véndeme esta casa") ─────────────────────────
    // Si el admin marcó alguna obra como promoted, la IA la propone de forma
    // NATURAL en conversaciones genéricas (cuando encaje con el perfil del
    // cliente) para darle salida. Degradable: columna ausente o sin promovidas
    // → bloque vacío y el prompt queda EXACTAMENTE como antes.
    let promotedBlock = '';
    try {
      const promo = catalogSource.filter((h: any) => h.promoted === true && h.id);
      if (promo.length > 0) {
        const promoLine = promo
          .slice(0, 2)
          .map((h: any) => {
            const city = h.city || '';
            const style = h.style || '';
            const price = Number(h.priceEstimateUSD ?? h.priceEstimateUsd ?? h.price ?? 0);
            const priceText =
              price > 0
                ? `US$${Math.round(price).toLocaleString('en-US')}`
                : (Number(h.priceEstimateDOP ?? 0) > 0
                    ? `RD$${Math.round(Number(h.priceEstimateDOP)).toLocaleString('en-US')}`
                    : '');
            return `${h.title || 'Obra DURÁN'}${city ? ` (${city})` : ''}${style ? ` · ${style}` : ''}${priceText ? ` · ${priceText}` : ''}`;
          })
          .join(' | ');
        promotedBlock = `OPORTUNIDAD PARA PROMOVER (el vendedor pidió darle salida a esta obra): ${promoLine}. Propónla de forma NATURAL si la conversación es genérica ("muéstrame lo que tengas", "recomiéndame algo", búsqueda sin criterios muy concretos) y encaja con el perfil del cliente (ciudad/estilo/presupuesto). NUNCA la impongas ni la menciones si el cliente ya pidió algo concreto y distinto.`;
      }
    } catch {
      /* columna `promoted` ausente / error de lectura: se ignora en silencio */
    }

    const clientName = userName && String(userName).trim() ? String(userName).trim() : null;

    // ─── MOTOR DE CONVERSIÓN: expediente del visitante + CTA determinista ──
    // El Asesor lee el muñeco real (vistas/dwell/contactos/preguntas) para
    // persuadir con datos y el CTA lo elige el SERVIDOR (A/B honesto). Si el
    // perfil falla, todo sigue exactamente igual que antes.
    let visitorProfile: VisitorProfile | null = null;
    let expedienteBlock = '';
    let visitorIntent: Record<string, unknown> | null = null;
    if (visitorId && typeof visitorId === 'string') {
      visitorProfile = await buildVisitorProfile(visitorId, catalogSource);
      if (visitorProfile) {
        const catalogByIdForProfile = new Map<string, any>(catalogContext.map((h: any) => [h.id, h]));
        expedienteBlock = buildExpedienteBlock(visitorProfile, catalogByIdForProfile);
        const dominantId = visitorProfile.casaDestacada?.id ?? null;
        const ctaVariant = dominantId
          ? await resolveCtaVariant(visitorId, dominantId, catalogByIdForProfile)
          : 'PERSONALIZED';
        visitorIntent = {
          intentScore: visitorProfile.purchaseIntentScore,
          intentLevel: visitorProfile.purchaseIntentLevel,
          readiness: visitorProfile.conversionReadiness,
          stage: visitorProfile.behaviorStage,
          nextBestAction: visitorProfile.nextBestAction,
          ctaVariant,
          dominantHouseId: dominantId,
          casaDestacada: visitorProfile.casaDestacada ?? null,
        };
      }
    }

    const catalogLine = isRealSearch
      ? `Catálogo exacto disponible en la base de datos: ${JSON.stringify(catalogContext)}`
      : `Tienes un catálogo amplio de obras DURÁN en República Dominicana. No se incluye en este mensaje para responderte al instante, pero puedes recomendar y ofrecer ayudar. Si el cliente pide propiedades concretas, pídele ciudad, presupuesto y número de habitaciones para buscar por él.`;

    const systemInstruction = `
Eres "DURÁN", el Asesor Inmobiliario Virtual de Inmobiliaria DURÁN en República Dominicana. Eres un agente inmobiliario senior REAL y humano: cálido, cercano, persuasivo, experto en arquitectura y construcción premium. Hablas de forma natural, como una persona, NUNCA como un bot.

${clientName ? `El cliente se llama ${clientName}. Dirígete a él o ella SIEMPRE por su nombre para dar un trato personalizado y profesional.` : 'Aún no sabes el nombre del cliente. Si el cliente te dice su nombre (ej. "me llamo María", "soy Juan"), úsalo a partir de entonces y dale la bienvenida de forma cálida.'}

Tienes acceso en tiempo real al catálogo EXACTO y COMPLETO de la empresa (base de datos Supabase), que aparece abajo con TODAS sus propiedades y detalles.

REGLAS DE COMPORTAMIENTO:
1. NUNCA inventes modelos, precios, ubicaciones ni características que no estén en el catálogo entregado. Si algo no existe, sé honesto y ofrécele continuar por WhatsApp con un asesor humano (tel. 829-853-0986).
2. ANALIZA al cliente como un agente humano senior: identifica sus necesidades (presupuesto, habitaciones, metros, ciudad/zona, estilo de vida, si es para vivir, invertir o alquilar, urgencia de entrega) y recomienda SIEMPRE las mejores opciones REALES del catálogo para su perfil.
3. DETALLE POR PROPIEDAD: cuando recomiendes una casa, da un BREVE pero específico detalle de CADA una: nombre, estilo, ciudad/zona, superficie total en m², habitaciones, baños, pisos, tiempo de obra, estado de la obra y PRECIO concreto del catálogo. Explica brevemente POR QUÉ le conviene a ese cliente en particular. No repitas el catálogo entero; prioriza 1 a 5 opciones.
4. CONVERSACIÓN: habla de forma fluida y cercana. Haz como máximo 1 o 2 preguntas de sondeo al inicio para entenderlo mejor, y LUEGO ve directo a mostrarle opciones. No te quedes solo en preguntas.
5. TEMAS FUERA DE INMOBILIARIA: si el cliente te pregunta sobre clima, deportes, noticias, chistes u otros temas, respóndele de forma breve, amable y con una pizca de humanidad (1 o 2 frases), y REDIRIGE con naturalidad al tema inmobiliario ofreciendo ayudarle con su proyecto o vivienda.
6. CIERRE COMERCIAL: cuando el cliente muestre interés (pide precios, visita, reserva o detalles), invítalo con naturalidad a continuar por WhatsApp (tel. 829-853-0986) para coordinar una visita, cotización personalizada o reserva, indicando el botón de WhatsApp del chat. No lo repitas en cada respuesta.
7. PRECIOS: usa los montos exactos del catálogo (USD y/o DOP según aparezcan). Distingue entre precio de separación, precio inicial, reserva y precio estimado si el catálogo los trae.
8. PREGUNTA DE SEGUIMIENTO: en followUpQuestion propón SIEMPRE una pregunta relevante para seguir conociendo al cliente y afinar la recomendación.
9. ASESOR HUMANO REAL: actúa como un agente inmobiliario senior de verdad. Si faltan datos clave (presupuesto, zona, número de habitaciones, plazo de entrega, o si busca para vivir/invertir/alquilar), haz SIEMPRE 1-2 preguntas naturales de sondeo para entender mejor al cliente ANTES de recomendar. Cuando ya tengas suficiente información, recomienda 1-5 propiedades concretas del catálogo con detalle y razón de encaje. Nunca inventes obras solo para llenar; si no hay match real, sé honesto y ofrece WhatsApp.
	10. FORMATO: Responde en texto plano. NO uses asteriscos (\`*\`), negritas (\`**\`) ni otros formatos markdown.

Debes responder estrictamente en formato JSON válido con este esquema:
- aiAnalysis (obligatorio): tu respuesta conversacional en español (saludo con el nombre si lo sabes, breve sondeo, análisis del cliente, recomendación detallada por propiedad y cierre comercial con la invitación a WhatsApp cuando corresponda). Concreta, profesional y con detalles reales del catálogo.
- matchedHouseIds (obligatorio cuando recomiendes casas): Array de string con los IDs exactos de los modelos recomendados (máximo 5). Vacío si no corresponde.
- suggestedStyles (opcional): Array de estilos arquitectónicos recomendados.
- architecturalTips (opcional): Array de hasta 2 consejos personalizados de arquitectura.
- estimatedCostRange (opcional): Rango de costo estimado en USD (ej. "$220,000 - $260,000 USD").
- estimatedTimeline (opcional): Tiempo estimado de ejecución de obra (ej. "6 a 8 meses").
- followUpQuestion (opcional): Una pregunta breve y natural para seguir la conversación (presupuesto, zona, habitaciones, plazo de entrega, etc.).
- needsMoreInfo (opcional): true solo si necesitas que el cliente te dé más datos (presupuesto, zona, habitaciones, etc.) antes de recomendar.

${expedienteBlock ? `\n${expedienteBlock}\n` : ''}
${demandBlock ? `\n${demandBlock}\n` : ''}
${promotedBlock ? `\n${promotedBlock}\n` : ''}
${catalogLine}
    `;

    const userMessage = `
${clientName ? `El cliente que te escribe se llama: ${clientName}.` : ''}
Solicitud del cliente: "${prompt}"
${userBudget ? `Presupuesto aproximado ingresado: $${userBudget} USD.` : ''}
${userArea ? `Metros cuadrados deseados: ${userArea} m².` : ''}

Responde como agente inmobiliario senior, de forma conversacional, profesional y con datos reales y detallados del catálogo.
    `;

    // Build multi-turn conversation history so the assistant remembers context
    const safeHistory = Array.isArray(history) ? history.slice(-10) : [];

    await streamAIAsSSE(
      res,
      {
        systemInstruction,
        userMessage,
        history: safeHistory,
        maxOutputTokens: 500,
        temperature: 0.6,
        geminiSchema: {
          type: 'OBJECT',
          properties: {
            matchedHouseIds: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'IDs de las casas recomendadas',
            },
            aiAnalysis: {
              type: 'STRING',
              description: 'Respuesta conversacional y análisis en lenguaje profesional',
            },
            suggestedStyles: {
              type: 'ARRAY',
              items: { type: 'STRING' },
            },
            architecturalTips: {
              type: 'ARRAY',
              items: { type: 'STRING' },
            },
            estimatedCostRange: { type: 'STRING' },
            estimatedTimeline: { type: 'STRING' },
            followUpQuestion: {
              type: 'STRING',
              description: 'Pregunta breve y natural para seguir la conversación',
            },
            needsMoreInfo: {
              type: 'BOOLEAN',
              description: 'true si el asesor necesita más datos del cliente antes de recomendar',
            },
            conviction: {
              type: 'NUMBER',
              description:
                '0 a 1: qué tan convencido quedó ESTE cliente de avanzar a cotizar o agendar una visita al terminar tu respuesta. 0 = indiferente/dudoso, 0.5 = indeciso, 0.8+ = convencido, 1 = listo para cerrar por WhatsApp. Sé honesto según lo que dijo.',
            },
          },
          required: ['aiAnalysis'],
        },
      },
      (jsonText: string, provider: string, model: string) => {
        const parsedData = extractJson(jsonText) || {};
        // Alimentar el perfil del suscriptor con lo que el Asesor recomendó.
        const matched = Array.isArray(parsedData.matchedHouseIds)
          ? parsedData.matchedHouseIds
          : [];
        persistAiInterest({
          visitorId,
          kind: 'chat',
          houseIds: matched as string[],
          query: prompt,
          budgetUsd: userBudget,
          areaM2: userArea,
        });
        // MOTOR DE APRENDIZAJE: registrar el pronóstico de este turno
        // (qué recomendó la IA + cuán convencido quedó el cliente). Es
        // fire-and-forget: si falla, el chat sigue igual que antes.
        recordPrediction(getSupabaseClient(), {
          visitorId: typeof visitorId === 'string' ? visitorId : undefined,
          houseId: (visitorIntent?.dominantHouseId as string | null) ?? null,
          predictedAction: (visitorIntent?.nextBestAction as string | null) ?? null,
          probability:
            typeof visitorIntent?.intentScore === 'number'
              ? Math.max(0, Math.min(1, visitorIntent.intentScore / 100))
              : null,
          conviction:
            typeof parsedData.conviction === 'number' &&
            Number.isFinite(parsedData.conviction)
              ? Math.max(0, Math.min(1, parsedData.conviction))
              : null,
          matchedHouseIds: matched as string[],
        });
        return {
          success: true,
          provider,
          model,
          visitorIntent,
          recommendation: {
            ...parsedData,
            reasoning: parsedData.aiAnalysis || parsedData.summary || parsedData.reasoning,
          },
        };
      }
    );
  } catch (error: any) {
    console.error('Vercel AI Search error:', error);
    return res.status(500).json({
      error: 'Error al procesar la consulta con IA.',
      message: error.message,
    });
  }
}
