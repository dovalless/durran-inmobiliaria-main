import 'dotenv/config';
// Fix: en algunos entornos Windows el fetch nativo de Node falla con
// "certificate is not yet valid" por diferencias de reloj o certs intermedios.
// SOLO se aplica en desarrollo (local). En producción NUNCA se desactiva la
// verificación TLS: hacerlo expone a ataques MITM y el server.ts ni siquiera
// corre en Vercel. La causa raíz en local suele ser el reloj desincronizado.
if (
  process.env.NODE_ENV !== 'production' &&
  process.env.NODE_TLS_REJECT_UNAUTHORIZED === undefined
) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}
import express from 'express';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

// Enum de tipos del responseSchema (mismos valores que acepta la API REST de
// Gemini). Sustituye al import de @google/genai, que ya no se usa.
const Type = {
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN',
  ARRAY: 'ARRAY',
  OBJECT: 'OBJECT',
} as const;
import { buildMapEmbedUrl } from './src/lib/map.js';
import {
  SUPABASE_URL_FALLBACK,
  SUPABASE_ANON_KEY_FALLBACK,
  generateWithAI,
  extractJson,
  streamAIAsSSE,
} from './lib/ai.js';
// re-export para compatibilidad con código que importa desde './server'
export { extractJson };
import { rateLimit } from './lib/rate-limit.js';
import { embedHouse, embedAllMissing } from './lib/vectorize.js';
import { matchBuyersForHouse, isValidEmail } from './lib/subscriber-match.js';
import { buildPromoEmail } from './lib/promo-email.js';
// Motor centralizado de conversión (FASES B/I/J): reglas únicas de intent,
// etapas, affinity y próximo mejor paso. Compartido con api/ai-search.ts.
import {
  computeVisitorProfile,
  mergeAndDedupe,
  DWELL_ENGAGED_SEG,
  getConversionInsights,
} from './lib/intent.js';
// Calibración del Asesor IA (cierre del ciclo predecir → medir → ajustar):
// etiqueta outcomes en prediction_log y calcula convicción + precisión.
import {
  calibratePredictions,
  getConvictionStats,
  getPredictionStats,
  PREDICTION_HORIZON_HOURS,
} from './lib/predict-calibrate.js';
import { getStorageUsage, getRecentPrunes, runPrune } from './lib/poda.js';
import { runAgentTurn, executeConfirmedAction } from './lib/agent.js';

// Se exporta la misma aplicación para que Vercel la ejecute como una única
// Serverless Function. El servidor local sigue usando esta instancia abajo.
const app = express();
export default app;
const PORT = 3000;

// El chatbot envía el catálogo completo de Supabase en el body del POST,
// que supera el límite por defecto de 100kb (error 413 Payload Too Large).
app.use(express.json({ limit: '10mb' }));

// Rate limit por IP para las rutas de IA: protege la cuota de Gemini/OpenRouter
// de abuso (spam), que agotaría la cuota y el coste. Ver lib/rate-limit.ts.
app.use(['/api/ai-search', '/api/ai-compare', '/api/ai-fill'], (req, res, next) => {
  const rl = rateLimit(req);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res
      .status(429)
      .json({ error: 'Demasiadas solicitudes. Intenta de nuevo en unos segundos.' });
  }
  next();
});

/**
 * Fetch the live catalog of houses directly from the Supabase database.
 * Used as the source of truth so the AI always answers with REAL data.
 */
async function fetchCatalogFromSupabase() {
  const url = (process.env.SUPABASE_URL || SUPABASE_URL_FALLBACK).replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY_FALLBACK;
  const client = createClient(url, key);

  const { data, error } = await client
    .from('houses')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return Array.isArray(data) ? data : [];
}

// Los proveedores de IA (Gemini principal + OpenRouter de respaldo)
// están configurados en ./lib/ai.ts

// API: Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// ── POST /api/preseed ─────────────────────────────────────────────────────
// Calienta la conexión a Supabase (cold start) y cachea el catálogo de casas
// en memoria para que el PRIMER render / primera llamada AI no espere la
// latencia inicial de la DB (~2-6s). El frontend llama esto al arrancar
// (src/main.tsx) y en silencio, sin bloquear el render.
let preseedCache: {
  houses: any[];
  at: number;
} | null = null;
const PRESEED_TTL_MS = 60_000; // 1 min — los datos son frescos y no se abusa de Supabase

app.get('/api/preseed', async (_req, res) => {
  if (preseedCache && Date.now() - preseedCache.at < PRESEED_TTL_MS) {
    return res.json({ ok: true, cached: true, houses: preseedCache.houses.length, at: preseedCache.at });
  }
  const start = Date.now();
  // 1) Ping ligero a Supabase para abrir la conexión/pool.
  const supabase = getEmailSupabaseClient();
  if (supabase) {
    await supabase.from('houses').select('id').limit(1).maybeSingle();
  }
  // 2) Catalogo completo cacheado para los endpoints que lo necesitan
  //    (ai-search, ai-compare, emails). Si falla, no rompe — solo se salta.
  let houses: any[] = [];
  try {
    houses = await fetchCatalogFromSupabase();
  } catch {
    /* catálogo no crítico en el preseed */
  }
  preseedCache = { houses, at: Date.now() };
  res.json({ ok: true, cached: false, houses: houses.length, ms: Date.now() - start });
});

/**
 * Sigue los redirects de un enlace de Google Maps (maps.app.goo.gl / goo.gl) y
 * devuelve la URL final real con las coordenadas exactas.
 */
async function resolveMapUrl(url: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(url, { redirect: 'follow', signal: controller.signal });
    clearTimeout(timeout);
    return upstream.url && /^https?:\/\//i.test(upstream.url) ? upstream.url : url;
  } catch {
    return url;
  }
}

/**
 * Extrae el nombre del lugar / dirección legible de una URL de Google Maps
 * resuelta (ej: "/maps/place/El+Caimito,+56000+Moca" -> "El Caimito, 56000 Moca").
 */
function extractPlaceNameFromMapUrl(finalUrl: string): string | null {
  if (!finalUrl) return null;
  const placeMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/);
  if (placeMatch) {
    const name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    if (name) return name;
  }
  const qMatch = finalUrl.match(/[?&](?:q|query)=([^&#]+)/);
  if (qMatch && !/^-?\d+\.\d+,-?\d+\.\d+$/.test(decodeURIComponent(qMatch[1]))) {
    const name = decodeURIComponent(qMatch[1].replace(/\+/g, ' ')).trim();
    if (name) return name;
  }
  return null;
}

/**
 * Busca el primer enlace de mapa (Google Maps) dentro de un texto libre.
 * Soporta links cortos (maps.app.goo.gl / goo.gl) y URLs completas de Google Maps.
 */
function extractMapLinkFromText(text: string): string {
  const t = text || '';
  const short = t.match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl)\/[^\s"'<>]+/i);
  if (short) return short[0];
  const full = t.match(/https?:\/\/(?:www\.)?google\.[a-z.]+\/maps\/[^\s"'<>]+/i);
  if (full) return full[0];
  const anyMap = t.match(/https?:\/\/(?:www\.)?maps\.[a-z0-9.]+\/[^\s"'<>]+/i);
  if (anyMap) return anyMap[0];
  return '';
}

// API: Resolve Google Maps short links (goo.gl / maps.app.goo.gl) into the real
// URL so the client can extract the exact coordinates and place name. Short links
// can't be rendered directly inside an <iframe>.
app.get('/api/resolve-map', async (req, res) => {
  const url = String(req.query.url || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return res.json({ ok: false, finalUrl: url, placeName: null, embedUrl: buildMapEmbedUrl(url) });
  }
  const finalUrl = await resolveMapUrl(url);
  const placeName = extractPlaceNameFromMapUrl(finalUrl) || extractPlaceNameFromMapUrl(url);
  const embedUrl = buildMapEmbedUrl(finalUrl, undefined);
  res.json({ ok: true, finalUrl, placeName, embedUrl });
});

// API: Gemini AI Conversational Search Endpoint (Gemini principal + Supabase)
app.post('/api/ai-search', async (req, res) => {
  try {
    const { prompt, userBudget, userArea, housesCatalog, history, userName, isSearch } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Un prompt válido es requerido.' });
    }

    // Use the catalog sent by the frontend (live Supabase data) when available.
    // Otherwise query the Supabase database directly so answers are always REAL.
    let catalogSource =
      Array.isArray(housesCatalog) && housesCatalog.length > 0
        ? housesCatalog
        : null;

    if (!catalogSource || catalogSource.length === 0) {
      try {
        const dbHouses = await fetchCatalogFromSupabase();
        if (dbHouses.length > 0) {
          catalogSource = dbHouses;
        }
      } catch (err: any) {
        console.warn('Supabase fallback fetch failed, using static catalog:', err?.message);
      }
    }

    if (!catalogSource || catalogSource.length === 0) {
      catalogSource = [];
    }

    // El cliente indica si es una búsqueda o una conversación (saludo/pregunta).
    // En conversación NO incrustamos todo el catálogo: era lo que hacía lenta la
    // respuesta al "hola" (procesaba 150 obras sin necesidad).
    const isRealSearch = isSearch === true;

    // Catálogo COMPLETO para el razonamiento de la IA: debe tener acceso a todos
    // los proyectos reales (base de datos Supabase) para conversar y recomendar
    // con datos exactos.
    const catalogContext = (isRealSearch ? catalogSource : []).filter((h: any) => {
      const type = String(h.listingType || h.listing_type || h.type || '').toLowerCase();
      // Excluir solares o terrenos cuando el usuario pide casas/villas/apartamentos
      if (type.includes('solar') || type.includes('terreno')) return false;
      const title = String(h.title || '').toLowerCase();
      if (title.includes('solar') || title.includes('terreno')) return false;
      return true;
    }).map((h: any) => ({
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
      description: h.description,
      features: h.features,
      amenitiesList: h.amenitiesList,
      amenities: h.amenities,
    }));

    const clientName = userName && String(userName).trim() ? String(userName).trim() : null;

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

Debes responder estrictamente en formato JSON válido con este esquema:
- aiAnalysis (obligatorio): tu respuesta conversacional en español (saludo con el nombre si lo sabes, breve sondeo, análisis del cliente, recomendación detallada por propiedad y cierre comercial con la invitación a WhatsApp cuando corresponda). Concreta, profesional y con detalles reales del catálogo.
- matchedHouseIds (obligatorio cuando recomiendes casas): Array de string con los IDs exactos de los modelos recomendados (máximo 5). Vacío si no corresponde.
- suggestedStyles (opcional): Array de estilos arquitectónicos recomendados.
- architecturalTips (opcional): Array de hasta 2 consejos personalizados de arquitectura.
- estimatedCostRange (opcional): Rango de costo estimado en USD (ej. "$220,000 - $260,000 USD").
- estimatedTimeline (opcional): Tiempo estimado de ejecución de obra (ej. "6 a 8 meses").
- followUpQuestion (opcional): Una pregunta breve y natural para seguir la conversación (presupuesto, zona, habitaciones, plazo de entrega, etc.).
- needsMoreInfo (opcional): true solo si necesitas que el cliente te dé más datos (presupuesto, zona, habitaciones, etc.) antes de recomendar.

${catalogLine}
    `;

    const userMessage = `
${clientName ? `El cliente que te escribe se llama: ${clientName}.` : ''}
Solicitud del cliente: "${prompt}"
${userBudget ? `Presupuesto aproximado ingresado: $${userBudget} USD.` : ''}
${userArea ? `Metros cuadrados deseados: ${userArea} m².` : ''}

Responde como agente inmobiliario senior, de forma conversacional, profesional y con datos reales y detallados del catálogo.
    `;

    // Multi-turn history para recordar contexto de la conversación
    const safeHistory = Array.isArray(history) ? history.slice(-8) : [];

    await streamAIAsSSE(
      res,
      {
        systemInstruction,
        userMessage,
        history: safeHistory,
        maxOutputTokens: 2000,
        temperature: 0.6,
        geminiSchema: {
          type: Type.OBJECT,
          properties: {
            matchedHouseIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'IDs de las casas recomendadas',
            },
            aiAnalysis: {
              type: Type.STRING,
              description: 'Respuesta conversacional y análisis en lenguaje profesional',
            },
            suggestedStyles: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            architecturalTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            estimatedCostRange: { type: Type.STRING },
            estimatedTimeline: { type: Type.STRING },
            followUpQuestion: {
              type: Type.STRING,
              description: 'Pregunta breve y natural para seguir la conversación',
            },
            needsMoreInfo: {
              type: Type.BOOLEAN,
              description: 'true si el asesor necesita más datos del cliente antes de recomendar',
            },
          },
          required: ['aiAnalysis'],
        },
      },
      (jsonText: string, provider: string, model: string) => {
        const parsedData = extractJson(jsonText) || {};
        return {
          success: true,
          provider,
          model,
          recommendation: {
            ...parsedData,
            reasoning: parsedData.aiAnalysis || parsedData.summary || parsedData.reasoning,
          },
        };
      }
    );
  } catch (error: any) {
    // Si el stream ya empezó a escribir, no podemos devolver un JSON normal.
    try {
      res.write(`data: ${JSON.stringify({ type: 'error', message: error?.message || 'Error al procesar la consulta con IA.' })}\n\n`);
      res.end();
    } catch {
      res.status(500).json({ error: 'Error al procesar la consulta con IA.', message: error.message });
    }
  }
});

// API: Gemini AI Comparison of selected house models
app.post('/api/ai-compare', async (req, res) => {
  try {
    const { housesToCompare, userPrompt } = req.body || {};

    if (!Array.isArray(housesToCompare) || housesToCompare.length < 2) {
      return res.status(400).json({ error: 'Se requieren al menos 2 obras para comparar.' });
    }

    const compareContext = housesToCompare.map((h: any) => ({
      id: h.id,
      title: h.title,
      style: h.style,
      city: h.city,
      priceUSD: h.priceUSD ?? h.priceEstimateUSD ?? h.price,
      totalAreaM2: h.totalAreaM2 ?? h.area,
      bedrooms: h.bedrooms,
      bathrooms: h.bathrooms,
      floors: h.floors,
      buildTimeMonths: h.buildTimeMonths,
      energyRating: h.energyRating,
      buildStatus: h.buildStatus,
      description: h.description,
      features: h.features,
      amenities: h.amenities,
    }));

    const systemInstruction = `
Eres "DURÁN", un asesor inmobiliario senior de Inmobiliaria DURÁN en República Dominicana, experto en arquitectura y construcción premium.
El usuario seleccionó varias obras del catálogo REAL de la empresa y pide una comparación técnica y de valor.

Obras a comparar (datos exactos de la base de datos): ${JSON.stringify(compareContext)}

Reglas:
1. NUNCA inventes modelos, precios, metros, características, plazos ni ubicaciones que no estén en los datos entregados. Usa SIEMPRE los números reales del JSON (superficie, precio USD, dormitorios, baños, eficiencia).
2. Analiza de forma objetiva y NUMÉRICA: compara, por cada obra, superficie total, precio, precio por m² (calcúlalo: precioUSD / totalAreaM2), dormitorios/baños, eficiencia energética y estilo.
3. El campo "buildTimeMonths" (plazo de obra) puede ser 0 o no existir. SOLO lo menciones cuando tenga un valor mayor a 0 en los datos; si es 0/ausente, NO hables de plazos ni de rapidez de construcción.
4. Concluye con claridad quién gana en cada perfil (mejor relación precio/m², mejor eficiencia, más amplia para familias, mejor inversión) y da UNA recomendación final decidida, no ambigua.
5. En "comparisonMatrix" devuelve UN objeto por obra, SIEMPRE con los valores reales, con al menos estas claves: obra, ciudad, precioUSD, superficieM2, dormitorios, banos, eficiencia. Solo incluye plazoMeses si buildTimeMonths es mayor a 0. NUNCA dejes objetos vacíos.
6. En "prosConPros" escribe UNA entrada por obra con el formato: "Obra: Pro - ... Contra - ...".
7. Responde en español, formato profesional y persuasivo, con viñetas y títulos cuando ayuden a la lectura.
8. Sé DETALLADO y ESPECÍFICO: menciona cantidades exactas, compara metros cuadrados reales, precios exactos por m², y diferencia numérica entre obras. No seas genérico.
    `;

    // Las obras a comparar ya están en el systemInstruction (NO se re-serializan
    // aquí para no duplicar tokens y reducir la latencia). El user solo trae la
    // petición concreta y las instrucciones de salida.
    const userMessage = `
${userPrompt ? `Preferencias o requerimientos del usuario: "${userPrompt}"` : ''}

Devuelve SIEMPRE un análisis completo y con datos reales que incluya:
- overview: resumen general de la comparativa, citando las obras y sus datos clave (precio, superficie, dormitorios, precio/m²). Sé detallado y numérico.
- prosConPros: UNA entrada por obra con MÍNIMO 2 pros y 1 contra cada uno, formato "Obra: Pro - ... Contra - ...".
- bestValue: cuál ofrece mejor relación precio/valor (usa precio/m² calculado) y por qué, con datos concretos.
- bestForFamilies: cuál es mejor para familias numerosas y por qué, comparando dormitorios, superficie y amenities.
- bestForInvestment: cuál es mejor para inversión o alquiler y por qué, con análisis de retorno.
- recommendation: UNA recomendación final clara y decidida, con el motivo concreto y datos que la respalden.
- comparisonMatrix: UN objeto por obra, con los valores REALES y al menos: obra, ciudad, precioUSD, superficieM2, dormitorios, banos, eficiencia. NUNCA vacíos.
    `;

    await streamAIAsSSE(
      res,
      {
        systemInstruction,
        userMessage,
        maxOutputTokens: 2500,
        temperature: 0.5,
        geminiSchema: {
          type: Type.OBJECT,
          properties: {
            overview: { type: Type.STRING },
            prosConPros: { type: Type.ARRAY, items: { type: Type.STRING } },
            bestValue: { type: Type.STRING },
            bestForFamilies: { type: Type.STRING },
            bestForInvestment: { type: Type.STRING },
            recommendation: { type: Type.STRING },
            comparisonMatrix: { type: Type.ARRAY, items: { type: Type.OBJECT } },
          },
          required: ['overview', 'recommendation'],
        },
      },
      (jsonText: string, provider: string, model: string) => {
        const parsedData = extractJson(jsonText) || {};
        return {
          success: true,
          provider,
          model,
          analysis: parsedData,
        };
      }
    );
  } catch (error: any) {
    console.error('Error in /api/ai-compare:', error);
    try {
      res.write(`data: ${JSON.stringify({ type: 'error', message: error?.message || 'Error al procesar la comparativa con IA.' })}\n\n`);
      res.end();
    } catch {
      res.status(500).json({ error: 'Error al procesar la comparativa con IA.', message: error.message });
    }
  }
});

// Divide el texto en bloques (uno o varios proyectos) separados por líneas en
// blanco o separadores (---, ***, títulos con #). Pequeños fragmentos se anexan
// al bloque anterior para no romper un proyecto.
function splitTextIntoChunks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const parts = normalized.split(/\n\s*\n+|(?:\r?\n)?\s*(?:[-–—_*•]{3,}|#{1,6}\s)\s*(?:\r?\n)?/);
  const blocks: string[] = [];
  for (const raw of parts) {
    const b = raw.trim();
    if (!b) continue;
    if (/^[-–—_*•]{3,}$/.test(b) || /^#{1,6}\s/.test(b)) continue;
    const prev = blocks[blocks.length - 1];
    if (prev && b.split(/\s+/).length < 5 && prev.split(/\s+/).length < 80) {
      blocks[blocks.length - 1] = prev + '\n' + b;
    } else {
      blocks.push(b);
    }
  }
  const out: string[] = [];
  for (const block of blocks) {
    if (block.length <= 3500) {
      out.push(block);
      continue;
    }
    let current = '';
    for (const line of block.split('\n')) {
      if (current && (current + '\n' + line).length > 1500) {
        out.push(current);
        current = line;
      } else {
        current = current ? current + '\n' + line : line;
      }
    }
    if (current.trim()) out.push(current);
  }
  return out.map((b) => b.trim()).filter(Boolean);
}

// Ejecuta N tareas en paralelo con un límite de concurrencia.
// Devuelve los resultados; si un chunk falla, lanza el primer error para que el
// endpoint devuelva el error real en vez de un resultado vacío silencioso.
async function runConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let firstError: any = null;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (e) {
        console.warn('[DURAN] Chunk falló:', e);
        if (!firstError) firstError = e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (firstError) throw firstError;
  return results;
}

// Elimina proyectos repetidos (por título normalizado)
function dedupeProjects(projects: any[]): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const p of projects) {
    if (!p || typeof p !== 'object') continue;
    const title = String(p.title || '').trim();
    if (!title) continue;
    const key = title.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

const AI_FILL_SYSTEM_PROMPT = `
Eres un asistente de datos ULTRA CONFIABLE para el panel de administración de Inmobiliaria DURÁN (República Dominicana).
El usuario te pegará la información de propiedades (texto libre, publicaciones, descripciones de otros sitios) que puede contener UNO O VARIOS proyectos.
Tu tarea es extraer los datos de CADA proyecto y devolverlos en JSON estructurado. La precisión es lo más importante: cada dato debe salir EXACTAMENTE del texto de SU proyecto.

REGLAS ESTRICTAS DE FIABILIDAD:
1. UN SOLO PROYECTO POR ELEMENTO del array "projects". NUNCA fusiones dos propiedades en un mismo elemento ni mezcles datos entre proyectos.
2. Rellena cada campo con el dato EXACTO que aparece en el texto de ESE proyecto. Si el texto tiene varios proyectos, asegúrate de que cada número, ciudad y característica vaya al proyecto que le corresponde.
3. NUNCA inventes ni adivines datos (precios, metros, dormitorios, ubicaciones, estilos). Si un dato NO está en el texto, déjalo en null (números) o "" (textos). NUNCA pongas valores por defecto.
4. Moneda: si el precio está en pesos dominicanos (RD$, DOP, "pesos"), ponlo en priceEstimateDOP. Si está en dólares (US$, USD, "dólares"), ponlo en priceEstimateUSD. Convierte el formato a número puro (sin "$", "RD$", comas ni "US$").
5. description: CONSERVA EXACTAMENTE el texto original COMPLETO del proyecto, sin recortar, resumir ni reescribir. Copia el texto tal como viene (con sus saltos de línea y puntuación). Solo si el texto supera ~4000 caracteres puedes recortar el final.
6. features: extrae del texto las características concretas como viñetas cortas (máx. 12), ej: "3.5 baños", "2 parqueos privados", "Cocina con desayunador", "Porcelanato español". NUNCA inventadas.
7. amenities (booleanos): pon true SOLO si el texto menciona la característica: piscina/jacuzzi/picuzzi/spa → hasPool; jardín/patio → hasGarden; paneles solares → hasSolarPanels; domótica/smart/inteligente → hasDomotics; rooftop/terraza/solarium/balcón social → hasRooftop; suite master/walk-in closet → hasSuiteMaster; quincho/parrilla/BBQ/barbacoa/asador → hasQuinchoBBQ. Si no se menciona, false.
8. amenitiesList: EXTRAE TODAS las amenidades y terminaciones mencionadas como etiquetas cortas (ej. ["Gimnasio climatizado", "Bar", "Ascensor", "Portón eléctrico", "Planta eléctrica", "Cisterna", "Intercom y seguridad", "Topes de cuarzo"]). Un item por amenidad distinta, máx. 14. NUNCA inventadas.
9. PLAN DE PAGOS: extrae con precisión estos campos cuando aparezcan:
   - separationPriceUSD / separationPriceDOP: el precio INICIAL o inicial total (ej. "Inicial total (30%): US$63,000" → 63000). Puede venir como "30%", "US$63,000", "RD$...". Este ES el precio inicial de compra.
   - initialPriceUSD / initialPriceDOP / initialCurrency: déjalos SIEMPRE en null (o "") — el inicial se guarda únicamente en separationPriceUSD / separationPriceDOP. NUNCA pongas el precio total en initialPriceUSD.
   - reservationPriceUSD / reservationPriceDOP: el monto de RESERVA o apartado (ej. "Reserva: US$5,000", "Reserva tu apartamento hoy mismo con solo US$5,000" → 5000).
   - RESERVA CONFLICTIVA: si el texto menciona VARIOS montos de reserva distintos (ej. un anuncio dice "Reserva hoy con solo US$3,000" y luego el plan de pagos dice "Reserva: US$5,000"), usa SIEMPRE el monto que aparece en la sección de PLAN DE PAGOS / Resumen del Negocio / "Reserva:" (el más específico y definitivo del negocio), e IGNORA los montos promocionales de los anuncios al inicio del texto.
   - installmentCount: el número de cuotas o meses. Si aparece un "Plan de Cuotas (N meses restantes)" o "Plan de Cuotas (N meses)", usa ESE número específico de cuotas (ej. "Plan de Cuotas (21 meses restantes)" → 21). Un anuncio general como "Tendrás 36 meses para ir abonando" SOLO se usa si no existe un plan de cuotas específico en el texto.
   - installmentPriceUSD / installmentPriceDOP: el valor de CADA cuota mensual (ej. "US$2,762.00" → 2762 y "RD165,720.00" → 165720).
   - deliveryDate: la fecha de entrega tal cual (ej. "marzo 2028").
   - depositPriceUSD / depositPriceDOP / depositNote: solo para ALQUILER (ej. "1 mes de depósito").
   - METROS: totalAreaM2 = el área total o tamaño de la unidad (ej. "Apartamentos de 150m²" → 150). coveredAreaM2 = solo si el texto menciona explícitamente área cubierta/construida. En SOLARES/terrenos, "metros del solar/terreno" → totalAreaM2. Si hay varios tamaños de unidad, usa el que mencione el proyecto/torre principal.
10. floorPlans: devuelve SIEMPRE array vacío [] (los planos se suben aparte como imagen/PDF en el panel).
11. city: extrae SIEMPRE la ciudad o municipio si aparece en el texto (ej. "Moca", "Santiago", "Santo Domingo", "La Romana"). Aunque esté dentro del título o del link de mapas, cópialo al campo city. Si el texto trae un link de Google Maps, usa el nombre del lugar/dirección del link para deducir la ciudad y el sector (locationZone).
12. locationZone: extrae el sector, barrio, municipio o zona exacta del lugar (ej. "El Caimito", "Piantini", "El centro de Moca"). Si el link de mapas indica una dirección, usa ese dato.
13. mapLink: extrae EXACTAMENTE la URL de Google Maps que aparezca en el texto (puede ser maps.app.goo.gl/XXXX, goo.gl/XXXX o https://www.google.com/maps/place/...). Copia la URL completa tal cual, sin recortarle parámetros ni caracteres. Si el texto trae más de un link, usa el de mapas.
14. code: extrae el código de referencia si aparece (ej. "Código:(dj345)" → "dj345").
15. TITLE: usa el nombre del proyecto/torre/edificio tal como aparece en el texto (ej. "SKY BLUE TOWER", "Sky Blue Tower", "Torre Sky Blue"). No añadas la ciudad al título a menos que forme parte del nombre oficial. Si hay un nombre con faltas de ortografía (ej. "SKY BLUE TAWER") usa la forma bien escrita que aparezca después (ej. "SKY BLUE TOWER"). Un SOLO proyecto por elemento: si un mismo proyecto se describe en varios bloques del texto, fúndelo en UN solo elemento y combina TODOS sus datos.
16. Responde ÚNICAMENTE con JSON válido (sin markdown, sin comentarios ni texto adicional).

ESQUEMA EXACTO DE RESPUESTA:
{
  "projects": [
    {
      "title": "...",              // obligatorio
      "subtitle": "",
      "code": "",
      "style": "",                 // solo uno de: "Moderna", "Villa Minimalista", "Modular Eco", "Dúplex Urbano", "Casa de Campo", "Chalet de Lujo", "Townhouse", "Passive House" (si el texto lo indica, si no "")
      "listingType": null,         // solo "Venta", "Alquiler" o "Solar" si el texto lo indica
      "city": "",
      "mapLink": "",               // solo si el texto trae un link
      "separationPriceUSD": null,
      "separationPriceDOP": null,
      "initialPriceUSD": null,
      "initialPriceDOP": null,
      "initialCurrency": "",
      "reservationPriceUSD": null,
      "reservationPriceDOP": null,
      "reservationCurrency": "",
      "installmentCount": null,
      "installmentPriceUSD": null,
      "installmentPriceDOP": null,
      "installmentCurrency": "",
      "deliveryDate": "",
      "depositPriceUSD": null,
      "depositPriceDOP": null,
      "depositNote": "",
      "priceEstimateUSD": null,
      "priceEstimateDOP": null,
      "totalAreaM2": null,
      "coveredAreaM2": null,
      "bedrooms": null,
      "bathrooms": null,
      "garageCapacity": null,
      "floors": null,
      "buildTimeMonths": null,
      "energyRating": "",          // solo "A+", "A" o "B" si aparece
      "buildStatus": "",           // solo "Proyecto / En Plano", "En Construcción", "Lista para Entregar" si aparece
      "locationZone": "",
      "description": "",
      "features": [],
      "amenities": { "hasPool": false, "hasGarden": false, "hasSolarPanels": false, "hasDomotics": false, "hasRooftop": false, "hasSuiteMaster": false, "hasQuinchoBBQ": false },
      "amenitiesList": [],
      "heroImage": "",
      "galleryImages": [],
      "floorPlans": []
    }
  ]
}
`;

// API: AI autofill - estructura proyectos desde texto (modo individual o masivo)
app.post('/api/ai-fill', async (req, res) => {
  try {
    const { mode, text } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'El texto a analizar es requerido.' });
    }

    const isBulk = mode === 'bulk';

    // Modo MOCK: devuelve proyectos de ejemplo sin llamar a IA.
    // Ideal para probar rápido el flujo del admin (cards, imágenes, publicar).
    // Actívalo con la variable de entorno MOCK_AI=1.
    if (process.env.MOCK_AI === '1') {
      const n = Math.max(1, splitTextIntoChunks(text).length);
      const projects = Array.from({ length: n }, (_, i) => ({
        title: `Proyecto de prueba #${i + 1}`,
        subtitle: 'Datos de ejemplo (modo MOCK - sin IA)',
        code: `DURAN-${i + 1}0${i + 1}`,
        style: 'Villa Minimalista',
        listingType: i % 3 === 0 ? 'Solar' : i % 3 === 1 ? 'Alquiler' : 'Venta',
        city: ['Moca', 'Santiago', 'Santo Domingo'][i % 3],
        priceEstimateUSD: 200000 + i * 50000,
        priceEstimateDOP: 0,
        totalAreaM2: 150 + i * 30,
        coveredAreaM2: 120 + i * 20,
        bedrooms: 2 + (i % 3),
        bathrooms: 2,
        garageCapacity: 2,
        floors: 2,
        buildTimeMonths: 8,
        energyRating: 'A+',
        buildStatus: 'Proyecto / En Plano',
        locationZone: 'Barrios Privados',
        description: 'Propiedad de ejemplo generada automáticamente para verificar el flujo de carga masiva. (Modo MOCK)',
        features: ['Precio cerrado', 'Estructura antisísmica'],
        amenities: { hasPool: i % 2 === 0, hasGarden: true, hasSolarPanels: false, hasDomotics: false, hasRooftop: false, hasSuiteMaster: true, hasQuinchoBBQ: true },
        floorPlans: [],
      }));
      return res.json({ success: true, mock: true, projects });
    }

    // En modo bulk se divide el texto y se procesan los bloques en paralelo
    const chunks = isBulk ? splitTextIntoChunks(text) : [text.trim()];
    if (chunks.length === 0) chunks.push(text.trim());

    const analyzeChunk = async (chunk: string): Promise<any[]> => {
      // Resuelve links de mapas del texto para darle a la IA el nombre del lugar
      // (dirección) y así poder completar city, locationZone y mapLink con precisión.
      const mapLink = extractMapLinkFromText(chunk);
      let enrichedChunk = chunk;
      if (mapLink) {
        const finalUrl = await resolveMapUrl(mapLink);
        const placeName = extractPlaceNameFromMapUrl(finalUrl);
        if (placeName) {
          enrichedChunk = `${chunk}\n\n[INFO DEL LINK DE MAPAS del texto: la URL "${mapLink}" corresponde al lugar "${placeName}". Úsalo para completar city y locationZone. El campo mapLink debe quedar EXACTAMENTE como la URL original: ${mapLink}]`;
        }
      }

      const userMessage = `
Texto a analizar${isBulk ? ' (puede contener UNO O VARIOS proyectos. DEBES devolver un elemento del array "projects" por CADA proyecto distinto que detectes. NUNCA fusiones dos propiedades en un solo elemento ni mezcles datos entre proyectos.)' : ' (UN solo proyecto)'}:
"""
${enrichedChunk}
"""

Analiza el texto y devuelve el JSON con el/los proyecto(s) detectados según el esquema indicado.
IMPORTANTE: cada dato debe pertenecer EXCLUSIVAMENTE al proyecto que le corresponde. No inventes ni adivines datos: si un campo no está en el texto, déjalo en null o "".
      `;

      const response = await generateWithAI({
        systemInstruction: AI_FILL_SYSTEM_PROMPT,
        userMessage,
        maxOutputTokens: 2600,
        temperature: 0.2,
      });

      const parsed = extractJson(response.text || '{}');
      const projects = Array.isArray(parsed?.projects) ? parsed.projects : [];
      // En modo individual (un solo proyecto) la descripción debe quedar SIEMPRE
      // con el texto original completo, sin recortes ni errores.
      if (!isBulk) {
        for (const p of projects) {
          if (p) p.description = chunk.trim();
        }
        // Fallback garantizado: si la IA no devuelve ningún proyecto, se crea uno
        // mínimo con el texto completo para que el admin nunca quede vacío.
        if (projects.length === 0) {
          const firstLine = chunk.trim().split('\n')[0] || '';
          projects.push({
            title: (firstLine.replace(/[.:\-—–]*$/g, '').trim() || 'Proyecto').slice(0, 80),
            subtitle: '',
            code: '',
            style: '',
            listingType: null,
            city: '',
            mapLink: '',
            separationPriceUSD: null,
            separationPriceDOP: null,
            initialPriceUSD: null,
            initialPriceDOP: null,
            initialCurrency: '',
            reservationPriceUSD: null,
            reservationPriceDOP: null,
            reservationCurrency: '',
            installmentCount: null,
            installmentPriceUSD: null,
            installmentPriceDOP: null,
            installmentCurrency: '',
            deliveryDate: '',
            depositPriceUSD: null,
            depositPriceDOP: null,
            depositNote: '',
            priceEstimateUSD: null,
            priceEstimateDOP: null,
            totalAreaM2: null,
            coveredAreaM2: null,
            bedrooms: null,
            bathrooms: null,
            garageCapacity: null,
            floors: null,
            buildTimeMonths: null,
            energyRating: '',
            buildStatus: '',
            locationZone: '',
            description: chunk.trim(),
            features: [],
            amenities: {
              hasPool: false,
              hasGarden: false,
              hasSolarPanels: false,
              hasDomotics: false,
              hasRooftop: false,
              hasSuiteMaster: false,
              hasQuinchoBBQ: false,
            },
            amenitiesList: [],
            heroImage: '',
            galleryImages: [],
            floorPlans: [],
          });
        }
      }
      // Garantiza que el link de mapas quede siempre capturado aunque la IA lo omita.
      return mapLink
        ? projects.map((p: any) => ({ ...(p || {}), mapLink: p?.mapLink || mapLink }))
        : projects;
    };

    const results = await runConcurrent(chunks, 5, analyzeChunk);
    const projects = dedupeProjects(results.flat());

    return res.json({ success: true, projects });
  } catch (error: any) {
    console.error('Error in /api/ai-fill:', error);
    return res.status(500).json({
      error: 'Error al procesar el texto con IA.',
      message: error.message,
    });
  }
});

/* ============================================================================
   NOTIFICACIONES AUTOMÁTICAS (correo de confirmación + aviso de lead al asesor)
   Se envían SOLO si hay credenciales en variables de entorno:
     - Correo: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM
       (SMTP propio del usuario → el correo sale con marca DURÁN y SIN branding
       de Supabase ni de ningún tercero).
     - WhatsApp al asesor: WA_TOKEN, WA_PHONE_ID, WA_ADVISOR_PHONE
       (WhatsApp Cloud API de Meta).
   Sin credenciales, los endpoints responden 200 y no envían nada: nunca rompen.
   ============================================================================ */

// Cuántos contactos del MISMO visitante a la MISMA casa disparan el aviso al asesor.
const LEAD_ALERT_MIN = 2;
// No repetir el aviso del mismo lead dentro de la misma ventana (24 h).
const LEAD_ALERT_WINDOW_MS = 24 * 60 * 60 * 1000;
const leadAlerted = new Map<string, number>();

/** Envía el correo de confirmación al cliente con un SMTP propio (sin branding de terceros). */
async function sendFollowUpEmail(to: string, data: any): Promise<boolean> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return false;
  try {
    // Import dinámico: no rompe el build aunque la dependencia no esté instalada.
    const { default: nodemailer } = await import('nodemailer');
    const secure = String(process.env.SMTP_SECURE || '').toLowerCase() !== 'false';
    const from = process.env.SMTP_FROM || `DURÁN Inmobiliaria <${user}>`;
    const transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure,
      auth: { user, pass },
    });
    const houseInfo = data?.houseTitle ? `Propiedad de interés: <strong>${data.houseTitle}</strong><br/>` : '';
    await transporter.sendMail({
      from,
      to,
      subject: 'Hemos recibido tu solicitud · DURÁN Inmobiliaria',
      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:560px;margin:0 auto">
          <h2 style="color:#0214a4;margin-bottom:4px">Gracias por tu interés</h2>
          <hr style="border:none;border-top:2px solid #0214a4;width:3rem" />
          <p style="margin-top:16px">Hola${data?.name ? `, <strong>${data.name}</strong>` : ''}:</p>
          ${houseInfo ? `<p>${houseInfo}</p>` : ''}
          <p>Recibimos tu solicitud y un asesor inmobiliario de <strong>DURÁN Inmobiliaria</strong> se comunicará contigo en menos de 24 horas para coordinar la visita o cotización.</p>
          <br/>
          <p style="font-size:12px;color:#64748b">DURÁN Inmobiliaria · Moca, República Dominicana · 829-853-0986</p>
        </div>`,
    });
    return true;
  } catch (err) {
    console.warn('[DURAN] No se pudo enviar el correo (SMTP no configurado o error):', err);
    return false;
  }
}

/** Envía un mensaje de WhatsApp al asesor inmobiliario (WhatsApp Cloud API de Meta). */
async function sendWhatsAppAdvisor(text: string): Promise<boolean> {
  const token = process.env.WA_TOKEN;
  const phoneId = process.env.WA_PHONE_ID;
  const to = process.env.WA_ADVISOR_PHONE;
  if (!token || !phoneId || !to) return false;
  try {
    const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text },
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[DURAN] No se pudo enviar el aviso por WhatsApp:', err);
    return false;
  }
}

/**
 * Aviso al asesor por lead caliente — DESACTIVADO.
 *
 * A petición del cliente, ya NO se envía Gmail ni aviso por WhatsApp por cada
 * lead caliente: todos los leads calientes se ven en el panel admin (Admin →
 * Leads → "Leads calientes", alimentado por /api/admin-analytics). La firma se
 * conserva y devuelve `true` para no alterar el contrato de /api/lead-alert
 * (el frontend es fire-and-forget e ignora la respuesta de todas formas).
 *
 * Para reactivar, restaura el cuerpo anterior (sendWhatsAppAdvisor → correo a
 * ADVISOR_EMAIL). `sendWhatsAppAdvisor` se mantiene definida por si se quiere
 * volver a usar.
 */
async function sendAdvisorAlert(_text: string): Promise<boolean> {
  // No hacer nada: los leads calientes solo se ven en el panel admin.
  return true;
}

// API: Process Custom Quote Request
app.post('/api/quote', (req, res) => {
  const quoteData = req.body;
  console.log('Cotización recibida en el servidor:', quoteData);
  // Correo de confirmación al cliente en segundo plano (nunca bloquea la respuesta).
  if (quoteData?.email) {
    sendFollowUpEmail(String(quoteData.email), quoteData).then((sent) => {
      if (!sent) console.log('[DURAN] Correo de confirmación no enviado (SMTP no configurado).');
    });
    // Alerta automática de SEGUIMIENTO (24–72 h, MOTOR DE CRECIMIENTO): agendamos
    // el recordatorio "¿pudiste revisar la ficha de X?" para dentro de 48 h.
    // Dedupe nativo UNIQUE(email, kind, house_id): solo sale una vez por casa.
    void scheduleQuoteFollowUp(String(quoteData.email), quoteData).catch(() => {});
  }
  res.json({
    success: true,
    quoteId: `COT-${Math.floor(100000 + Math.random() * 900000)}`,
    message: 'Su solicitud de presupuesto y cotización fue recibida con éxito. Un arquitecto comercial se comunicará en menos de 24 hs.',
  });
});

/** Agendamos el recordatorio de seguimiento (48 h) tras una cotización.
 *  Fire-and-forget: si no hay tabla o Supabase, no se rompe nada. */
async function scheduleQuoteFollowUp(email: string, quoteData: any): Promise<void> {
  const supabase = getEmailSupabaseClient();
  if (!supabase) return;
  const houseId = String(quoteData?.houseId || '');
  const sentAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(); // 48 h después
  try {
    await supabase.from('alert_events').upsert(
      {
        email,
        kind: 'quote_follow_up',
        house_id: houseId,
        ctx: {
          house_title: quoteData?.houseTitle || '',
          name: quoteData?.clientName || quoteData?.name || '',
        },
        sent_at: sentAt, // el cron solo envía los que YA tienen sent_at <= now()
      },
      { onConflict: 'email,kind,house_id', ignoreDuplicates: true }
    );
  } catch (err) {
    console.warn('[DURAN] No se pudo agendar el seguimiento (¿tabla alert_events?):', err);
  }
}

// API: Lead alert → avisa al asesor inmobiliario cuando un mismo visitante
// contacta REPETIDAMENTE por la misma propiedad (interés alto = lead caliente).
/** Formatea segundos de dwell como "4m 32s" para el aviso del asesor. */
function formatDwellSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// Umbrales del aviso por INTERÉS ALTO (además de los contactos repetidos):
//   · revisitas ≥3 a la misma casa  ('revisits')
//   · ≥120 s en la ficha            ('dwell')
const LEAD_ALERT_VIEWS_MIN = 3;
const LEAD_ALERT_DWELL_MIN = 120;

app.post('/api/lead-alert', async (req, res) => {
  try {
    const { houseId, visitorId: v, contactCount, viewCount, month, reason } = req.body || {};
    const count = Number(contactCount) || 0;
    const views = Number(viewCount) || 0;
    const dwell = Number(req.body?.dwellSec) || 0;
    if (!houseId || !v) {
      return res.json({ ok: true, alerted: false });
    }
    // Razón real del aviso: contacto repetido, revisitas o tiempo en ficha.
    const okReason =
      reason === 'revisits'
        ? views >= LEAD_ALERT_VIEWS_MIN
        : reason === 'dwell'
          ? dwell >= LEAD_ALERT_DWELL_MIN
          : count >= LEAD_ALERT_MIN; // 'contact' (o razón desconocida) mantiene el criterio original
    if (!okReason) {
      return res.json({ ok: true, alerted: false });
    }
    const key = `${v}:${houseId}:${month || ''}`;
    const last = leadAlerted.get(key) || 0;
    if (Date.now() - last < LEAD_ALERT_WINDOW_MS) {
      return res.json({ ok: true, alerted: false });
    }
    leadAlerted.set(key, Date.now());

    // ── Aviso ENRIQUECIDO (FASE H): usa el body ampliado del frontend
    // (houseTitle, dwellSec, prefsSummary). Si no llegan, cae al texto actual.
    const houseTitle = req.body?.houseTitle as string | undefined;
    const dwellSec = Number(req.body?.dwellSec) || 0;
    const prefsSummary = req.body?.prefsSummary as string | undefined;

    const lines: string[] = ['🔥 Cliente MUY interesado'];
    lines.push(houseTitle ? `Propiedad: ${houseTitle}` : `Propiedad: ${houseId}`);
    const sig: string[] = [];
    if (dwellSec >= 10) sig.push(`Tiempo: ${formatDwellSec(dwellSec)}`);
    if (reason === 'revisits') sig.push(`Revisitas: ${views} a la misma casa`);
    else if (reason === 'dwell') sig.push(`Mucho tiempo en la ficha`);
    else sig.push(`Contactos: ${count} este mes`);
    lines.push(sig.join(' · '));
    if (prefsSummary) lines.push(prefsSummary);

    // Si el visitante es un suscriptor con muñeco persistido (FASE I), añade
    // el intent/etapa/readiness reales. Lectura opcional: nunca bloquea el aviso.
    try {
      const supabase = getEmailSupabaseClient();
      const { data: muneco } = await supabase
        .from('email_subscribers')
        .select('purchase_intent_score, purchase_intent_level, behavior_stage, conversion_readiness, next_best_action')
        .eq('visitor_id', v)
        .maybeSingle();
      if (muneco) {
        const intent = Number(muneco.purchase_intent_score) || 0;
        const m: string[] = [];
        if (intent) m.push(`Intent: ${intent}`);
        if (muneco.purchase_intent_level) m.push(muneco.purchase_intent_level);
        if (muneco.behavior_stage) m.push(`Etapa: ${muneco.behavior_stage}`);
        if (muneco.conversion_readiness) m.push(`Readiness: ${muneco.conversion_readiness}`);
        if (m.length) lines.push(m.join(' · '));
        const ready = String(muneco.conversion_readiness || '').toUpperCase() === 'READY'
          || String(muneco.behavior_stage || '') === 'conversion_ready';
        if (ready) {
          const nba = String(muneco.next_best_action || '');
          lines.push(nba === 'WHATSAPP_VISIT'
            ? '👉 ACCIÓN: AGENDAR VISITA PRESENCIAL'
            : nba === 'WHATSAPP_QUOTE'
              ? '👉 ACCIÓN: COTIZAR INMEDIATO'
              : '👉 ACCIÓN: GESTIONAR LEAD CALIENTE');
        }
      }
    } catch {
      /* sin suscripción/muñeco: se ignora, el aviso sigue siendo útil */
    }

    const text = lines.join('\n');
    await sendAdvisorAlert(text);
    res.json({ ok: true, alerted: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al procesar aviso de lead.', message: (err as Error)?.message });
  }
});

/* ============================================================================
   SISTEMA DE CORREO ELECTRÓNICO DURÁN Inmobiliaria
   - POST /api/subscribe         → captura email + preferencias del visitante
   - POST /api/send-daily-digest → envía digest diario (llamado por Vercel Cron)
   - POST /api/unsubscribe       → cancela suscripción

   Tablas Supabase requeridas:
     email_subscribers, email_queue, email_history

   Variables de entorno:
     SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM
     EMAIL_CRON_SECRET (clave para proteger el endpoint de envío)
   ============================================================================ */

// Límites de envío: nunca consumir el 100% del límite de Gmail (500/día)
const EMAIL_DAILY_MAX = 300; // tope diario: 300 para no gastar los créditos gratuitos
const SMTP_CONFIGURED = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

// Dedupe de emails de bienvenida: evita doble envío cuando dos peticiones
// concurrentes con el mismo email resuelven el upsert (upsert es atómico,
// pero ambos pasan el bloque de "enviar email").
const recentWelcomeSent = new Map<string, number>();

/**
 * Crea cliente Supabase server-side para el sistema de correos.
 *
 * Usa la service_role key cuando está disponible (recomendado: deja el RLS
 * activo y el servidor gestiona suscripciones/colas/historial con privilegios
 * completos). Si no existe, cae a la anon key (asume políticas RLS abiertas o
 * RLS desactivado en las tablas de correo).
 */
function getEmailSupabaseClient() {
  const rawUrl = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || '';
  const url = rawUrl.replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  if (!url || !key || !isValidHttpUrlForEmail(url)) return null;
  return createClient(url, key);
}

function isValidHttpUrlForEmail(s: string): boolean {
  try { return new URL(s).protocol === 'https:'; } catch { return false; }
}

/** Construye el transporter SMTP reutilizable (se crea una vez). */
let cachedTransporter: any = null;
function getTransporter() {
  if (cachedTransporter) return cachedTransporter;
  if (!SMTP_CONFIGURED) return null;
  return (async () => {
    const { default: nodemailer } = await import('nodemailer');
    cachedTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() !== 'false',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    return cachedTransporter;
  })();
}

// ── Templates de correo HTML corporativos ────────────────────────────────────
// Diseño responsive en tablas (compatible con Gmail), logo incrustado en línea
// (data URI, sin adjuntos descargables) y tamaño contenido para evitar el
// "Ver mensaje completo" que Gmail muestra sobre ~102 KB.

const BRAND_DARK = '#0214a4';
const BRAND_MID = '#1e50e0';
const BRAND_LIGHT = '#3b82f6';

/** URL pública base según entorno.
 *  - Local (desarrollo): http://localhost:PORT (el logo e imáágenes se sirven del propio server).
 *  - Producción (Vercel): APP_URL, o el host de la petición como respaldo.
 *  Así un simulacro enviado desde local apunta a localhost y uno real a la web desplegada. */
function resolveBaseUrl(reqHost?: string): string {
  if (process.env.NODE_ENV === 'production') {
    return process.env.APP_URL || (reqHost ? `https://${reqHost}` : 'https://inmobiliaria-duran.vercel.app');
  }
  return `http://localhost:${PORT}`;
}

/** Botón de llamada a la acción compatible con correos (tabla, sin float).
 *  "Quita el botón flotante": usamos tablas apilables, nunca position:fixed. */
function emailButtonCell(href: string, label: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 4px">
    <tr><td align="center" style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 70%,${BRAND_LIGHT} 100%);border-radius:8px">
      <a href="${href}" style="display:block;width:100%;padding:13px 20px;color:#fff;font-size:14px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">${label}</a>
    </td></tr>
  </table>`;
}

/**
 * Select de suscriptores (con el muñeco persistente de la FASE I) que DEGRADA
 * con elegancia: si las columnas del motor de conversión aún no existen en la
 * base (SQL de Fase A no aplicado), reintenta con la proyección clásica → el
 * correo sale igual que hoy. Backward-compatible por diseño.
 */
async function selectEmailSubscribersProjection(supabase: any, columns: string[], opts?: { orderBy?: string }): Promise<any[]> {
  const munecoCols = ['purchase_intent_score', 'next_best_action', 'conversion_readiness'];
  try {
    let q = supabase.from('email_subscribers').select([...columns, ...munecoCols].join(', ')).eq('active', true);
    if (opts?.orderBy) q = q.order(opts.orderBy, { ascending: false });
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  } catch (e: any) {
    if (String(e?.message || '').includes('does not exist')) {
      let q = supabase.from('email_subscribers').select(columns.join(', ')).eq('active', true);
      if (opts?.orderBy) q = q.order(opts.orderBy, { ascending: false });
      const { data } = await q;
      return data || [];
    }
    throw e;
  }
}

/** Datos del muñeco que los CTA de correo necesitan (opcional en cada email). */
interface EmailConversionOpts {
  readiness?: string | null;
  nextBestAction?: string | null;
  name?: string | null;
  house?: { title?: string; priceText?: string } | null;
}

/** Arma el objeto de conversión de un suscriptor + la casa destacada del correo.
 *  La casa SIEMPRE es una propiedad real del email (houses[0]); nunca inventada. */
function emailConversionOpts(sub: any, house: any, name?: string | null): EmailConversionOpts {
  return {
    readiness: sub?.conversion_readiness ?? sub?.preferences?.conversion_readiness ?? null,
    nextBestAction: sub?.next_best_action ?? sub?.preferences?.next_best_action ?? null,
    name: name ?? sub?.name ?? null,
    house: house
      ? { title: house.title || '', priceText: `US$${Number(house.priceUSD || 0).toLocaleString()}` }
      : null,
  };
}

/** Prefill de WhatsApp para CTA de correo (mismo mensaje que el frontend
 *  buildWaMe). El cliente abre wa.me con el mensaje armado; no escribe nada. */
function whatsappCtaHref(opts: { name?: string | null; houseTitle?: string; priceText?: string; action: 'quote' | 'visit' | 'combined' }): string {
  const lines = ['¡Hola Inmobiliaria Durán! 👋'];
  if (opts.name) lines.push(`Soy *${opts.name}*.`);
  if (opts.houseTitle) {
    lines.push(opts.priceText ? `Me interesa *${opts.houseTitle}* (${opts.priceText}).` : `Me interesa *${opts.houseTitle}*.`);
  }
  if (opts.action === 'quote' || opts.action === 'combined') lines.push('Quiero *solicitar una cotización* de esta obra.');
  if (opts.action === 'visit' || opts.action === 'combined') lines.push('Quiero *agendar una visita*, preferiblemente *presencial*. ¿Cuándo sería posible?');
  const text = encodeURIComponent(lines.join('\n'));
  return `https://wa.me/18298530986?text=${text}`;
}

/**
 * Bloque CTA fuerte de WhatsApp en el correo cuando el suscriptor está listo
 * (readiness HIGH/READY vía el cron de la FASE I) y hay una propiedad concreta.
 * Si no, devuelve '' y el correo conserva su CTA suave actual.
 */
function conversionCtaRow(o: EmailConversionOpts): string {
  const r = String(o.readiness || 'LOW').toUpperCase();
  if (r !== 'HIGH' && r !== 'READY') return '';
  if (!o.house?.title) return '';
  const action: 'quote' | 'visit' | 'combined' =
    o.nextBestAction === 'WHATSAPP_VISIT' ? 'visit'
    : o.nextBestAction === 'WHATSAPP_QUOTE' ? 'quote'
    : 'combined';
  const href = whatsappCtaHref({ name: o.name, houseTitle: o.house.title, priceText: o.house.priceText, action });
  const label = action === 'visit' ? 'Agendar visita presencial'
    : action === 'quote' ? 'Cotizar esta propiedad'
    : 'Cotizar y agendar visita';
  return `
  <tr><td style="padding:16px 30px 4px">
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0;background:#059669;border-radius:8px">
      <tr><td align="center">
        <a href="${href}" style="display:block;width:100%;padding:14px 20px;color:#fff;font-size:15px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">${label} &middot; WhatsApp</a>
      </td></tr>
    </table>
  </td></tr>`;
}

/**
 * URL pública del logo de DURÁN subido a Supabase Storage (bucket house-images,
 * mismo bucket que las fotos del catálogo, lectura pública). Los clientes de
 * correo renderizan esta URL HTTPS de Supabase; en cambio un baseUrl local
 * (http://localhost) o un data:-URI se bloquean o no cargan.
 * Override con la variable EMAIL_LOGO_URL si se sube a otra ubicación.
 */
const EMAIL_LOGO_PUBLIC_URL =
  'https://jmrdowxvqpqlotxjabtk.supabase.co/storage/v1/object/public/house-images/logo/email-logo.png';
function emailLogoUrl(baseUrl: string): string {
  return process.env.EMAIL_LOGO_URL || EMAIL_LOGO_PUBLIC_URL || `${baseUrl}/email-logo.png`;
}

/** Barra superior: marca a la izquierda, foto/logo + cuenta del remitente a la derecha. */
function emailHeaderHtml(senderAccount: string, baseUrl: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_DARK};border-radius:12px 12px 0 0">
    <tr><td style="padding:16px 30px">
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="55%" align="left">
          <span style="font-size:17px;color:#fff;font-weight:bold;font-family:Arial,Helvetica,sans-serif">DURÁN&nbsp;Inmobiliaria</span>
          <br/><span style="font-size:11px;color:#c7d2fe;font-family:Arial,Helvetica,sans-serif">Moca &middot; República Dominicana</span>
        </td>
        <td width="45%" align="right">
          <table cellpadding="0" cellspacing="0" style="margin-left:auto"><tr>
            <td style="padding-right:10px">
              <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN" width="52" height="16"
                   style="display:block;width:52px;height:16px;border-radius:3px" />
            </td>
            <td align="left">
              <span style="font-size:11px;color:#e0e7ff;font-family:Arial,Helvetica,sans-serif">${senderAccount}</span>
            </td>
          </tr></table>
        </td>
      </tr></table>
    </td></tr>
  </table>`;
}

/** Pie de página corporativo (al final de cada correo). */
function emailFooterHtml(unsubscribeUrl: string, baseUrl: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1a6b;border-radius:0 0 12px 12px">
    <tr><td style="padding:26px 30px 30px;text-align:center">
      <table cellpadding="0" cellspacing="0" style="margin:0 auto 12px"><tr>
        <td style="padding-right:10px">
          <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN" width="52" height="16"
               style="display:block;width:52px;height:16px;border-radius:3px" />
        </td>
        <td align="left"><span style="font-size:12px;color:#b6c4f0;font-weight:bold;font-family:Arial,Helvetica,sans-serif">DURÁN Inmobiliaria</span></td>
      </tr></table>
      <p style="margin:0 0 6px;font-size:12px;color:#93a5d4;font-family:Arial,Helvetica,sans-serif">
        Moca, República Dominicana &middot; Tel/WhatsApp
        <a href="https://wa.me/18298530986" style="color:#93a5d4;text-decoration:underline">829-853-0986</a>
      </p>
      <p style="margin:0 0 14px;font-size:12px;color:#93a5d4;font-family:Arial,Helvetica,sans-serif">
        <a href="${baseUrl}" style="color:#93a5d4;text-decoration:underline">duraninmobiliaria.com</a>
      </p>
      <p style="margin:0 0 16px;font-size:11px;color:#7f8fc6;font-family:Arial,Helvetica,sans-serif">
        Recibes este correo porque te suscribiste al newsletter de DURÁN Inmobiliaria. Máximo 1 correo al d&iacute;a.
        Para darte de baja, usa el enlace:
      </p>
      <a href="${unsubscribeUrl}" style="display:inline-block;padding:10px 20px;border:1px solid #7f8fc6;border-radius:6px;color:#e0e7ff;font-size:12px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">Cancelar suscripción</a>
    </td></tr>
  </table>`;
}

/** Tarjeta de propiedad: imagen, specs, precio y CTA real al final de cada ficha,
 *  más el mini-pie de ficha ("Publicado por DURÁN"). */
function propertyCardHtml(property: {
  title: string; city: string; priceUSD: number; bedrooms: number;
  bathrooms: number; totalAreaM2: number; heroImage: string; id: string;
  listingType: string; buildStatus: string;
}, baseUrl: string, campaign: string = 'digest'): string {
  const priceFormatted = new Intl.NumberFormat('en-US').format(property.priceUSD);
  // Atribución email → web: el frontend lee ?utm_source=email al cargar y
  // registra EMAIL_RETURN (señal +3). Sin utm no hay señal.
  const propertyUrl = `${baseUrl}/#/house/${property.id}?utm_source=email&utm_campaign=${campaign}&utm_house=${property.id}`;
  const badgeText = (property.buildStatus || property.listingType || 'Venta').toUpperCase();
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#fff">
    <tr>
      <td style="padding:0;background:#eef2ff">
        <img src="${property.heroImage}" alt="${property.title}" style="width:100%;height:auto;min-height:120px;display:block" />
      </td>
    </tr>
    <tr><td style="padding:18px 22px 4px;font-family:Arial,Helvetica,sans-serif">
      <span style="display:inline-block;padding:3px 10px;background:#eef2ff;color:${BRAND_DARK};border-radius:999px;font-size:10px;font-weight:bold;letter-spacing:0.08em">${badgeText}</span>
      <h3 style="margin:10px 0 2px;font-size:18px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${property.title}</h3>
      <p style="margin:0;font-size:12px;color:#64748b;font-family:Arial,Helvetica,sans-serif">${property.city}${property.buildStatus ? ` &middot; ${property.buildStatus}` : ''}</p>
    </td></tr>
    <tr><td style="padding:12px 22px;font-family:Arial,Helvetica,sans-serif">
      <table cellpadding="0" cellspacing="0" style="width:100%"><tr>
        <td style="font-size:12px;color:#334155;padding-right:14px">🛏 ${property.bedrooms} dorm</td>
        <td style="font-size:12px;color:#334155;padding-right:14px">🚿 ${property.bathrooms} baños</td>
        <td style="font-size:12px;color:#334155">📐 ${property.totalAreaM2} m²</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:12px 22px;border-top:1px solid #f1f5f9;font-family:Arial,Helvetica,sans-serif">
      <p style="margin:0;font-size:22px;color:${BRAND_DARK};font-weight:bold">$${priceFormatted} <span style="font-size:12px;color:#94a3b8;font-weight:normal">USD</span></p>
      ${emailButtonCell(propertyUrl, 'Ver ficha &rarr;')}
      <p style="margin:10px 0 0;font-size:10px;color:#94a3b8;text-align:center;font-family:Arial,Helvetica,sans-serif">Publicado por DURÁN Inmobiliaria &middot; 829-853-0986</p>
    </td></tr>
  </table>`;
}

const EMAIL_SHELL_HEAD = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:26px 12px">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 6px 28px rgba(2,20,164,0.08)">`;

const EMAIL_SHELL_FOOT = `
    </table>
  </td></tr>
</table>
</body>`;

/** Template principal: digest diario con propiedades nuevas + re-engagement. */
function buildDailyDigestHtml(
  subscriberName: string | null,
  subscriberEmail: string,
  newProperties: any[],
  reengagementProperties: any[],
  unsubscribeUrl: string,
  baseUrl: string,
  campaign: string = 'digest',
  conversion: EmailConversionOpts | null = null,
): { html: string; text: string; attachments?: any[] } {
  const header = emailHeaderHtml(process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com', baseUrl);
  const greeting = subscriberName ? `Hola ${subscriberName},` : 'Hola,';
  const today = new Date().toLocaleDateString('es-DO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  let newPropertiesHtml = '';
  if (newProperties.length > 0) {
    newPropertiesHtml = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 4px">
      <tr><td style="padding:0 30px">
        <p style="margin:0 0 4px;font-size:10px;color:${BRAND_DARK};font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">Nuevas propiedades para ti</p>
        <h2 style="margin:0;font-size:21px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Las mejores opciones de hoy</h2>
      </td></tr>
    </table>`;
    for (const prop of newProperties) {
      newPropertiesHtml += propertyCardHtml(prop, baseUrl, campaign);
    }
  }

  let reengagementHtml = '';
  if (reengagementProperties.length > 0) {
    reengagementHtml = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:30px 0 4px">
      <tr><td style="padding:0 30px">
        <p style="margin:0 0 4px;font-size:10px;color:#f97316;font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">Todavía te interesan</p>
        <h2 style="margin:0;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Las propiedades que estuviste viendo</h2>
        <p style="margin:6px 0 0;font-size:12px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Estuviste cotizándolas y aún están disponibles. ¡No dejes que se te escapen!</p>
      </td></tr>
    </table>`;
    for (const prop of reengagementProperties) {
      reengagementHtml += propertyCardHtml(prop, baseUrl, campaign);
    }
  }

  const propertiesHtml = newPropertiesHtml + reengagementHtml;

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 60%,${BRAND_LIGHT} 100%);padding:30px 30px 26px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:11px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.18em">Tu digest diario &middot; ${today}</p>
        <h1 style="margin:0;font-size:24px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Propiedades que combinan contigo</h1>
      </td></tr>
      <tr><td style="padding:28px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <h2 style="margin:0 0 4px;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${greeting}</h2>
        <p style="margin:0;font-size:13px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Enviado a ${subscriberEmail}</p>
        <p style="margin:14px 0 0;font-size:14px;color:#334155;line-height:1.6;font-family:Arial,Helvetica,sans-serif">
          ${newProperties.length > 0
            ? `Hoy tenemos <strong>${newProperties.length} ${newProperties.length === 1 ? 'propiedad nueva' : 'propiedades nuevas'}</strong> que podrían encantarte.`
            : 'Hoy no hay propiedades nuevas, pero te tenemos algo especial.'}
        </p>
      </td></tr>
      ${propertiesHtml ? `<tr><td style="padding:6px 30px">${propertiesHtml}</td></tr>` : `
      <tr><td style="padding:16px 30px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 10px;font-size:14px;color:#334155">Nuestro catálogo sigue creciendo. &iexcl;No dejes de revisarlo!</p>
      </td></tr>`}
      <tr><td style="padding:16px 30px 8px">${emailButtonCell(`${baseUrl}?utm_source=email&utm_campaign=${campaign}`, 'Explorar catálogo completo')}</td></tr>
      ${conversionCtaRow(conversion || {})}
      ${emailFooterHtml(unsubscribeUrl, baseUrl)}
${EMAIL_SHELL_FOOT}`;

  const text = buildPlainText(subscriberName, newProperties, reengagementProperties, baseUrl, unsubscribeUrl);
  return { html, text };
}

/** Template genérico: correo persuasivo con párrafo IA + tarjetas de propiedad.
 *  Sirve tanto para el re-engagement ("vio pero no contactó") como para el
 *  resumen semanal. El párrafo lo genera generatePersuasiveCopy(). */
function buildPersuasiveHtml(opts: {
  name: string | null;
  subscriberEmail: string;
  eyebrow: string;
  heading: string;
  tagColor: string;
  aiIntro: string;
  houses: any[];
  ctaHref: string;
  ctaLabel: string;
  unsubscribeUrl: string;
  baseUrl: string;
  campaign?: string;
  conversion?: EmailConversionOpts | null;
}): { html: string; text: string } {
  const header = emailHeaderHtml(
    process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com',
    opts.baseUrl,
  );
  const firstName = opts.name ? opts.name.trim().split(/\s+/)[0] : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';
  const today = new Date().toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long' });
  const campaign = opts.campaign || 'digest';

  const cards = opts.houses.map((p) => propertyCardHtml(p, opts.baseUrl, campaign)).join('');

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 60%,${BRAND_LIGHT} 100%);padding:30px 30px 26px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:11px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.18em">${opts.eyebrow} &middot; ${today}</p>
        <h1 style="margin:0;font-size:24px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${opts.heading}</h1>
      </td></tr>
      <tr><td style="padding:28px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <h2 style="margin:0 0 4px;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${greeting},</h2>
        <p style="margin:0;font-size:13px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Enviado a ${opts.subscriberEmail}</p>
        <p style="margin:14px 0 0;font-size:14px;color:#334155;line-height:1.7;font-family:Arial,Helvetica,sans-serif">${opts.aiIntro}</p>
      </td></tr>
      <tr><td style="padding:6px 30px">
        <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 4px">
          <tr><td style="padding:0">
            <p style="margin:0 0 4px;font-size:10px;color:${opts.tagColor};font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">${opts.eyebrow}</p>
            <h2 style="margin:0;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${opts.houses.length} ${opts.houses.length === 1 ? 'propiedad para ti' : 'propiedades para ti'}</h2>
          </td></tr>
        </table>
        ${cards}
      </td></tr>
      <tr><td style="padding:16px 30px 8px">${emailButtonCell(opts.ctaHref, opts.ctaLabel)}</td></tr>
      ${conversionCtaRow(opts.conversion || {})}
      ${emailFooterHtml(opts.unsubscribeUrl, opts.baseUrl)}
${EMAIL_SHELL_FOOT}`;

  const text =
`${greeting},

${opts.aiIntro}

${opts.houses.map((p) => `- ${p.title} (${p.city}) — US$${Number(p.priceUSD) || 0} USD — ${opts.baseUrl}/#/house/${p.id}`).join('\n')}

Explora el catálogo: ${opts.ctaHref}
Contacto / WhatsApp: 829-853-0986

Para cancelar tu suscripción: ${opts.unsubscribeUrl}
DURÁN Inmobiliaria · Moca, República Dominicana`;

  return { html, text };
}

/** Template de bienvenida (confirmación de suscripción, 1 solo correo).
 *  Diseño elegante: hero con logo grande, saludo personalizado, beneficios y CTA. */
function buildWelcomeHtml(
  name: string | null,
  subscriberEmail: string,
  unsubscribeUrl: string,
  baseUrl: string,
): { html: string; text: string; attachments?: any[] } {
  const header = emailHeaderHtml(process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com', baseUrl);
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';

  const benefit = (icon: string, title: string, subtitle: string) => `
    <td width="33%" valign="top" style="background:#f4f7fb;border-radius:12px;padding:18px 10px;text-align:center;font-family:Arial,Helvetica,sans-serif">
      <p style="margin:0 0 8px;font-size:22px;line-height:1">${icon}</p>
      <p style="margin:0 0 3px;font-size:12px;color:#0f172a;font-weight:bold">${title}</p>
      <p style="margin:0;font-size:10px;color:#64748b">${subtitle}</p>
    </td>`;

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 65%,${BRAND_LIGHT} 100%);padding:46px 30px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN Inmobiliaria" width="150" style="width:150px;height:auto;display:block;margin:0 auto 22px;border-radius:4px" />
        <p style="margin:0 0 8px;font-size:10px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.24em">Bienvenida &middot; Moca, Rep&uacute;blica Dominicana</p>
        <h1 style="margin:0;font-size:26px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold;line-height:1.35">${greeting},<br/>tu suscripci&oacute;n est&aacute; confirmada</h1>
      </td></tr>
      <tr><td style="padding:34px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 6px;font-size:14px;color:#334155;line-height:1.75">
          Gracias por unirte a <strong style="color:${BRAND_DARK}">DURÁN Inmobiliaria</strong>. A partir de ahora y cada
          ma&ntilde;ana recibir&aacute;s en tu bandeja las propiedades que mejor se ajustan a lo que buscas:
          dormitorios, zona, presupuesto.
        </p>
        <p style="margin:0;font-size:13px;color:#94a3b8">Confirmado en <strong>${subscriberEmail}</strong></p>
      </td></tr>
      <tr><td style="padding:24px 30px 6px;font-family:Arial,Helvetica,sans-serif">
        <table width="100%" cellpadding="0" cellspacing="0"><tr>
          <td width="1%"></td>
          ${benefit('🔍', 'Selección personalizada', 'Casas que coinciden con tu perfil')}
          <td width="2%"></td>
          ${benefit('📩', '1 correo al día', 'Solo lo relevante, nunca spam')}
          <td width="2%"></td>
          ${benefit('✅', 'Cancela en 1 clic', 'Cuando tú quieras, sin vueltas')}
          <td width="1%"></td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:22px 30px 4px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:13px;color:#334155;text-align:center">Ponte manos a la obra:</p>
      </td></tr>
      <tr><td style="padding:6px 30px 10px">${emailButtonCell(`${baseUrl}/#/catalog`, 'Explorar el catálogo ahora')}</td></tr>
      <tr><td style="padding:2px 30px 6px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0;font-size:11px;color:#94a3b8">Si llegaste por un amigo, cu&eacute;ntale que en DURÁN cada proyecto se construye para durar.</p>
      </td></tr>
      ${emailFooterHtml(unsubscribeUrl, baseUrl)}
${EMAIL_SHELL_FOOT}`;

  const text =
`${greeting},

Gracias por suscribirte a DURÁN Inmobiliaria.

A partir de ahora recibirás 1 correo al día con las propiedades que mejor se ajustan a tus preferencias.

Mira el catálogo aquí: ${baseUrl}

Contacto: 829-853-0986 (WhatsApp).

Si no deseas seguir recibiendo estos correos, cancela aquí: ${unsubscribeUrl}`;
  return { html, text };
}

/** Versión texto plano simple (importante para entregabilidad: sube el score A/B de spam). */
function buildPlainText(
  subscriberName: string | null,
  newProperties: any[],
  reengagementProperties: any[],
  baseUrl: string,
  unsubscribeUrl: string,
): string {
  const greeting = subscriberName ? `Hola ${subscriberName},` : 'Hola,';
  let lines = [`${greeting}\n`, 'Hoy en DURÁN Inmobiliaria:\n'];
  const listProps = (label: string, list: any[]) => {
    if (list.length === 0) return;
    lines.push(`${label}:`);
    for (const p of list) lines.push(`- ${p.title} (${p.city}) — US$${Number(p.priceUSD) || 0} USD — ${baseUrl}/#/house/${p.id}`);
    lines.push('');
  };
  listProps('Propiedades nuevas para ti', newProperties);
  listProps('Las que viste y siguen disponibles', reengagementProperties);
  lines.push(`Explora el catálogo completo: ${baseUrl}`);
  lines.push('Contacto / WhatsApp: 829-853-0986\n');
  lines.push(`Para cancelar tu suscripción: ${unsubscribeUrl}`);
  lines.push('');
  lines.push('DURÁN Inmobiliaria · Moca, República Dominicana');
  return lines.join('\n');
}

// ── Opciones de envío (entregabilidad: List-Unsubscribe + texto plano + reply) ─
type DuranMailArgs = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  unsubscribeUrl?: string;
};
function duranMailOptions(a: DuranMailArgs): Record<string, any> {
  const from = process.env.SMTP_FROM || (process.env.SMTP_USER ? `DURÁN Inmobiliaria <${process.env.SMTP_USER}>` : 'DURÁN Inmobiliaria');
  const m: Record<string, any> = {
    from,
    replyTo: process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || from,
    to: a.to,
    subject: a.subject,
    html: a.html,
  };
  if (a.text) m.text = a.text;
  // Cabeceras anti-spam estándar: permiten a Gmail mostrar "Cancelar suscripción"
  // automáticamente y subir la reputación de la cuenta remitente.
  if (a.unsubscribeUrl) {
    m.headers = {
      'List-Unsubscribe': `<${a.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      'X-Entity-Ref-ID': `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    };
  }
  return m;
}

// ── Copy persuasivo con IA (mismo modelo de Gemini que Asesor Durán) ─────────
// Genera asunto + intro del correo pidiendo JSON (los proveedores de lib/ai.ts
// fuerzan salida JSON). Si la IA falla o tarda, se cae a un texto por defecto:
// el correo NUNCA deja de enviarse por un problema del generador.

type PersuasiveCopy = { subject: string; body: string };

const DEFAULT_PAIR: PersuasiveCopy = {
  subject: 'DURÁN Inmobiliaria · Propiedades que no te puedes perder',
  body: 'En DURÁN Inmobiliaria tenemos opciones que combinan contigo. ¿Las vemos?',
};

async function generatePersuasiveCopy(
  task: 'reengagement' | 'weekly' | 'trending' | 'pricedrop',
  userContext: { name?: string | null; city?: string },
  houses: any[],
): Promise<PersuasiveCopy> {
  if (!houses || houses.length === 0) return DEFAULT_PAIR;

  const first = houses[0];
  const city = userContext.city || first.city || 'tu zona';
  const name = (userContext.name || '').trim().split(/\s+/)[0] || '';
  const greeting = name ? `Hola ${name}` : 'Hola';
  const houseList = houses
    .slice(0, 3)
    .map((h) => `- "${h.title}" en ${h.city || 'Moca'} — US$${Number(h.priceUSD) || Number(h.price_estimate_usd) || 0}`)
    .join('\n');

  const instructions =
    task === 'reengagement'
      ? `El visitante vio estas propiedades pero aún no nos contactó. Redáctale un recordatorio amable y persuasivo (no agresivo) para invitarlo a preguntar por la que más le gustó.`
      : task === 'trending'
        ? `Estas propiedades están generando mucho interés (mucha gente las ve) pero aún nadie ha preguntado por ellas. Crea urgencia sin exagerar: son oportunidades que no suelen durar.`
        : task === 'pricedrop'
          ? `Estas propiedades BAJARON de precio. Comunícalo como una oportunidad concreta (menciona "ahora más barata" / "precio reducido") y anima al suscriptor a aprovecharla antes de que se vaya.`
          : `Resumen semanal personalizado. El suscriptor busca propiedades en ${city}. Destaca cuáles le convienen y anímalo a explorarlas.`;

  const systemInstruction =
    'Eres el asesor comercial de DURÁN Inmobiliaria (Moca, República Dominicana). ' +
    'Redacta correos breves, cálidos y persuasivos en español dominicano. ' +
    'Solo responde JSON válido con exactamente dos campos: "subject" (asunto, máx 60 caracteres) y "body" (párrafo de 2 a 4 oraciones, máx 120 palabras). ' +
    'No uses markdown ni emojis. Menciona nombres de propiedades solo si están en la lista dada.';

  try {
    const result = await generateWithAI({
      systemInstruction,
      userMessage: `${instructions}\n\nPropiedades en contexto:\n${houseList}\n\nRespuesta en JSON:`,
      maxOutputTokens: 300,
      temperature: 0.7,
    });
    const parsed = extractJson(result.text);
    if (parsed && typeof parsed.subject === 'string' && typeof parsed.body === 'string') {
      const subject = parsed.subject.trim().slice(0, 90);
      const body = parsed.body.trim().slice(0, 400);
      if (subject && body) return { subject, body };
    }
  } catch (err: any) {
    console.warn('[DURAN] Copy IA falló; usando texto por defecto:', err?.message);
  }

  // Respaldo con plantilla segura (sin IA)
  if (task === 'reengagement') {
    return {
      subject: `DURÁN Inmobiliaria · ${first.title || 'Una propiedad'} sigue disponible`,
      body: `${greeting}, estuviste viendo "${first.title || 'una propiedad'}" en ${city} hace poco y todavía está disponible. Si quieres más detalles o agendar una visita, escríbenos por WhatsApp: 829-853-0986.`,
    };
  }
  if (task === 'trending') {
    return {
      subject: 'DURÁN Inmobiliaria · Estas propiedades se están mirando mucho',
      body: `${greeting}, estas propiedades están generando bastante interés y por eso te avisamos antes que a nadie. Si alguna te convence, pregunta ya: en ${city} las buenas oportunidades no duran. WhatsApp: 829-853-0986.`,
    };
  }
  if (task === 'pricedrop') {
    return {
      subject: 'DURÁN Inmobiliaria · ¡Bajaron de precio!',
      body: `${greeting}, buenas noticias: ${first.title || 'una propiedad'} que puede interesarte ahora está más barata. No dejes pasar la oportunidad y escríbenos por WhatsApp: 829-853-0986.`,
    };
  }
  return {
    subject: 'DURÁN Inmobiliaria · Tu resumen semanal de propiedades',
    body: `${greeting}, esta semana te preparamos ${houses.length === 1 ? 'una propiedad que' : `${houses.length} propiedades que`} van contigo en ${city}. Dale un vistazo y cuéntanos cuál te llama la atención.`,
  };
}

/** Props de muestra para los simulacros (usa casas reales si es posible). */
async function getSampleHouses(): Promise<any[]> {
  try {
    const supabase = getEmailSupabaseClient();
    if (!supabase) throw new Error('sin db');
    const { data } = await supabase
      .from('houses')
      .select('id,title,city,price_estimate_usd,bedrooms,bathrooms,total_area_m2,hero_image,listing_type,build_status')
      .limit(2);
    if (Array.isArray(data) && data.length > 0) {
      return data.map((h: any) => ({
        id: h.id,
        title: h.title || 'Propiedad DURÁN',
        city: h.city || 'Moca',
        priceUSD: Number(h.price_estimate_usd) || 0,
        bedrooms: Number(h.bedrooms) || 0,
        bathrooms: Number(h.bathrooms) || 0,
        totalAreaM2: Number(h.total_area_m2) || 0,
        heroImage: h.hero_image || '',
        listingType: h.listing_type || 'Venta',
        buildStatus: h.build_status || '',
      }));
    }
  } catch {
    /* usa props de muestra */
  }
  return [
    {
      id: 'muestra-1', title: 'Villa de Muestra en Moca', city: 'Moca',
      priceUSD: 185000, bedrooms: 3, bathrooms: 2, totalAreaM2: 220,
      heroImage: 'https://placehold.co/600x300/0214a4/ffffff?text=DURAN+Villa', listingType: 'Venta', buildStatus: 'Planos',
    },
    {
      id: 'muestra-2', title: 'Apartamento Vista Santiago', city: 'Santiago',
      priceUSD: 125000, bedrooms: 2, bathrooms: 2, totalAreaM2: 118,
      heroImage: 'https://placehold.co/600x300/1e50e0/ffffff?text=DURAN+Apto', listingType: 'Venta', buildStatus: 'Entrega 2026',
    },
  ];
}

// ── POST /api/email-samples ──────────────────────────────────────────────────
// SIMULACROS (botón flotante temporal para revisar el diseño de cada tipo).
// Solo activo en desarrollo o si EMAIL_TESTS_ENABLED=true (furante pruebas).
app.post('/api/email-samples', async (req, res) => {
  const testsEnabled = process.env.NODE_ENV !== 'production' || process.env.EMAIL_TESTS_ENABLED === 'true';
  if (!testsEnabled) {
    return res.status(403).json({ ok: false, error: 'Simulacros deshabilitados en producción.' });
  }
  try {
    const { to, type } = req.body || {};
    const cleanTo = String(to || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      return res.status(400).json({ ok: false, error: 'Indica un correo de destino válido.' });
    }
    if (!SMTP_CONFIGURED) return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });
    const transporter = await getTransporter();
    if (!transporter) return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });

    const baseUrl = resolveBaseUrl(req.headers.host);
    const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(cleanTo)}`;
    const houses = await getSampleHouses();
    const reeng = houses.slice(0, 2);

    const kinds = type === 'all' ? ['welcome', 'digest', 'reengagement', 'weekly', 'trending', 'pricedrop'] : [String(type || 'welcome')];
    const results: Array<{ type: string; ok: boolean; error?: string }> = [];

    for (const kind of kinds) {
      try {
        if (kind === 'welcome') {
          const t = buildWelcomeHtml('Cliente de Prueba', cleanTo, unsubscribeUrl, baseUrl);
          await transporter.sendMail(duranMailOptions({
            to: cleanTo,
            subject: 'DURÁN Inmobiliaria · Bienvenido(a), tus propiedades personalizadas te esperan',
            html: t.html, text: t.text, unsubscribeUrl,
          }));
        } else if (kind === 'digest') {
          // Sample con CTA de conversión: readiness READY para que quien revisa
          // el diseño vea el bloque de CTA fuerte de WhatsApp (FASE G). Solo en
          // simulacros; los emails reales usan el readiness del cron.
          const sampleConversion: EmailConversionOpts = {
            readiness: 'READY',
            nextBestAction: 'WHATSAPP_VISIT',
            name: 'Cliente de Prueba',
            house: houses[0] ? { title: houses[0].title, priceText: `US$${Number(houses[0].priceUSD || 0).toLocaleString()}` } : null,
          };
          const t = buildDailyDigestHtml('Cliente de Prueba', cleanTo, houses, [], unsubscribeUrl, baseUrl, 'digest', sampleConversion);
          await transporter.sendMail(duranMailOptions({
            to: cleanTo,
            subject: `DURÁN Inmobiliaria · ${houses.length} ${houses.length === 1 ? 'propiedad nueva para ti' : 'propiedades nuevas para ti'}`,
            html: t.html, text: t.text, unsubscribeUrl,
          }));
        } else if (kind === 'reengagement') {
          const t = buildDailyDigestHtml('Cliente de Prueba', cleanTo, [], reeng, unsubscribeUrl, baseUrl);
          await transporter.sendMail(duranMailOptions({
            to: cleanTo,
            subject: 'DURÁN Inmobiliaria · Las propiedades que viste siguen disponibles',
            html: t.html, text: t.text, unsubscribeUrl,
          }));
        } else if (kind === 'weekly' || kind === 'trending' || kind === 'pricedrop') {
          // Samples de los tipos generados con IA (buildPersuasiveHtml), igual que
          // en los cron reales: weekly (Resumen semanal), trending (Alta demanda),
          // pricedrop (Precio reducido). La copia AI cae a plantilla segura si falla.
          const task = kind as 'weekly' | 'trending' | 'pricedrop';
          const copy = await generatePersuasiveCopy(task, { name: 'Cliente de Prueba', city: houses[0]?.city || 'Moca' }, houses.slice(0, 3));
          const metaMap: Record<string, { eyebrow: string; heading: string; tagColor: string; ctaLabel: string; subject: string }> = {
            weekly: { eyebrow: 'Resumen semanal', heading: 'Tu semana en propiedades', tagColor: BRAND_DARK, ctaLabel: 'Explorar el catálogo', subject: copy.subject },
            trending: { eyebrow: 'Alta demanda', heading: 'Se están mirando mucho (y aún no preguntan)', tagColor: '#f97316', ctaLabel: 'Ver estas propiedades', subject: copy.subject },
            pricedrop: { eyebrow: 'Precio reducido', heading: 'Estas propiedades bajaron de precio', tagColor: '#16a34a', ctaLabel: 'Ver las que bajaron', subject: copy.subject },
          };
          const meta = metaMap[task] || metaMap.weekly;
          const sampleConversion: EmailConversionOpts = {
            readiness: 'READY',
            nextBestAction: 'WHATSAPP_VISIT',
            name: 'Cliente de Prueba',
            house: houses[0] ? { title: houses[0].title, priceText: `US$${Number(houses[0].priceUSD || 0).toLocaleString()}` } : null,
          };
          const tpl = buildPersuasiveHtml({
            name: 'Cliente de Prueba',
            subscriberEmail: cleanTo,
            eyebrow: meta.eyebrow,
            heading: meta.heading,
            tagColor: meta.tagColor,
            aiIntro: copy.body,
            houses: houses.slice(0, 3),
            ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=${task}`,
            ctaLabel: meta.ctaLabel,
            unsubscribeUrl,
            baseUrl,
            campaign: task,
            conversion: sampleConversion,
          });
          await transporter.sendMail(duranMailOptions({
            to: cleanTo,
            subject: `DURÁN Inmobiliaria · ${meta.subject}`,
            html: tpl.html, text: tpl.text, unsubscribeUrl,
          }));
        } else {
          results.push({ type: kind, ok: false, error: 'Tipo desconocido.' });
          continue;
        }
        results.push({ type: kind, ok: true });
      } catch (err: any) {
        results.push({ type: kind, ok: false, error: err?.message || String(err) });
      }
    }
    res.json({ ok: true, results });
  } catch (err) {
    console.error('[DURAN] Error en /api/email-samples:', err);
    res.status(500).json({ ok: false, error: 'Error al enviar simulacros.' });
  }
});

// ── POST /api/subscribe ──────────────────────────────────────────────────────
app.post('/api/subscribe', async (req, res) => {
  try {
    const { email, name, whatsappPhone, preferences, visitorId, interactedHouseIds } = req.body || {};
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ ok: false, error: 'Se requiere un correo electrónico válido.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name && typeof name === 'string' ? name.trim() : null;
    const cleanWhatsApp = whatsappPhone && typeof whatsappPhone === 'string' ? whatsappPhone.trim() : null;

    // Para re-engagement: registramos el visitor_id y las casas con las que
    // interactuó el visitante (las envía el frontend desde localStorage).
    const cleanVisitorId = visitorId && typeof visitorId === 'string' ? visitorId.trim() : null;
    const cleanInteracted =
      Array.isArray(interactedHouseIds)
        ? interactedHouseIds.filter((id: unknown) => typeof id === 'string' && id)
        : [];

    const supabase = getEmailSupabaseClient();
    if (!supabase) {
      return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    }

    // Fusionar interacted_house_ids con los ya almacenados para no borrar historial
    // cuando el visitante regresa con localStorage limpiado.
    let mergedInteracted = cleanInteracted;
    if (cleanInteracted.length > 0) {
      try {
        const { data: existing } = await supabase
          .from('email_subscribers')
          .select('interacted_house_ids')
          .eq('email', cleanEmail)
          .maybeSingle();
        if (existing?.interacted_house_ids && Array.isArray(existing.interacted_house_ids)) {
          mergedInteracted = Array.from(new Set([...existing.interacted_house_ids, ...cleanInteracted]));
        }
      } catch {
        // Si falla (tabla no existe aún), usamos el array del frontend
      }
    }

    // Intentar INSERT; si el email ya existe, se ignora el error (upsert silencioso).
    // Solamente añadimos whatsapp_phone si se escribió un número: así, mientras la
    // columna no esté migrada (sql/admin_features.sql), el registro no falla.
    const upsertRow: Record<string, unknown> = {
      email: cleanEmail,
      name: cleanName,
      preferences: preferences || {},
      visitor_id: cleanVisitorId,
      interacted_house_ids: mergedInteracted,
      active: true,
    };
    if (cleanWhatsApp) upsertRow.whatsapp_phone = cleanWhatsApp;

    let { error } = await supabase
      .from('email_subscribers')
      .upsert(upsertRow, { onConflict: 'email' });

    // Si la columna whatsapp_phone aún no existe (PGRST204), reintenta una vez
    // SIN ella para no romper la suscripción en producción.
    if (error && /whatsapp_phone/i.test(error.message || '')) {
      delete upsertRow.whatsapp_phone;
      const retry = await supabase
        .from('email_subscribers')
        .upsert(upsertRow, { onConflict: 'email' });
      error = retry.error;

      // Si el retry funcionó, guardar el teléfono por separado (best-effort).
      if (!error && cleanWhatsApp) {
        try {
          await supabase
            .from('email_subscribers')
            .update({ whatsapp_phone: cleanWhatsApp })
            .eq('email', cleanEmail);
        } catch {
          // La columna aún no existe — se perderá el número, pero la suscripción está segura.
        }
      }
    }

    if (error) {
      // Si la tabla no existe, devolvemos error claro que indique el SQL.
      // OJO: "schema cache" aparece también en errores de COLUMNA (PGRST204),
      // así que solo contamos mensajes de tabla real (PGRST205 / relation).
      const tableMissing = /does not exist|Could not find the table/i.test(error.message || '');
      if (tableMissing) {
        return res.status(500).json({ ok: false, error: 'La tabla email_subscribers no existe. Ejecuta el SQL de configuración.' });
      }
      console.error('[DURAN] Error guardando suscriptor:', error);
      return res.status(500).json({ ok: false, error: 'Error al guardar la suscripción.' });
    }

    // Enviar correo de bienvenida (fire-and-forget, en background)
    // Dedupe: no enviar más de una vez por email dentro de 5 minutos.
    const now = Date.now();
    const lastSent = recentWelcomeSent.get(cleanEmail) || 0;
    if (SMTP_CONFIGURED && now - lastSent > 5 * 60_000) {
      recentWelcomeSent.set(cleanEmail, now);
      try {
        const baseUrl = resolveBaseUrl(req.headers.host);
        const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(cleanEmail)}`;
        const welcome = buildWelcomeHtml(cleanName, cleanEmail, unsubscribeUrl, baseUrl);
        const transporter = await getTransporter();
        if (transporter) {
          await transporter.sendMail(duranMailOptions({
            to: cleanEmail,
            subject: 'DURÁN Inmobiliaria · Bienvenido(a), tus propiedades personalizadas te esperan',
            html: welcome.html,
            text: welcome.text,
            unsubscribeUrl,
          }));
        }
      } catch (err) {
        console.warn('[DURAN] No se pudo enviar correo de bienvenida:', err);
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('[DURAN] Error en /api/subscribe:', err);
    res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
  }
});

// ── POST /api/subscriber-login ───────────────────────────────────────────────
// Verificación DE SOLO LECTURA del suscriptor para "iniciar sesión" con email +
// WhatsApp (el número actúa como contraseña, sin Supabase Auth).
// Solo valida que exista un suscriptor con ese email y ese número: NO escribe
// en la tabla (nunca duplica) y NO envía correos (los switches de correo quedan
// intactos). Entrar desde OTRO dispositivo localiza la MISMA fila.
app.post('/api/subscriber-login', async (req, res) => {
  try {
    const { email, whatsappPhone } = req.body || {};
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ ok: false, error: 'Se requiere un correo electrónico válido.' });
    }
    if (!whatsappPhone || typeof whatsappPhone !== 'string') {
      return res.status(400).json({ ok: false, error: 'Se requiere tu número de WhatsApp.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanWhatsApp = whatsappPhone.trim();

    const supabase = getEmailSupabaseClient();
    if (!supabase) {
      return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    }

    const { data, error } = await supabase
      .from('email_subscribers')
      .select('email, name, whatsapp_phone, active')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (error) {
      console.error('[DURAN] Error verificando suscriptor en /api/subscriber-login:', error);
      return res.status(500).json({ ok: false, error: 'Error al verificar tu cuenta. Intenta de nuevo.' });
    }
    if (!data) {
      return res.json({
        ok: false,
        notFound: true,
        error: 'No encontramos una cuenta con ese correo. Regístrate primero.',
      });
    }

    // El número de WhatsApp actúa como contraseña: solo comparamos dígitos
    // (espacios, guiones y prefijos se ignoran) para ser amigables.
    const storedPhone = typeof data.whatsapp_phone === 'string' ? data.whatsapp_phone.trim() : '';
    if (!storedPhone || normalizeDigits(storedPhone) !== normalizeDigits(cleanWhatsApp)) {
      return res.json({
        ok: false,
        error: 'El número de WhatsApp no coincide con el de tu cuenta. Usa "Registrarme" si necesitas actualizarlo.',
      });
    }

    res.json({
      ok: true,
      user: {
        email: data.email,
        name: data.name || null,
        whatsappPhone: storedPhone || null,
      },
    });
  } catch (err) {
    console.error('[DURAN] Error en /api/subscriber-login:', err);
    res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
  }
});

/** Compara números ignorando todo lo que no sea dígito. */
function normalizeDigits(v: string): string {
  return String(v || '').replace(/[^\d]/g, '');
}

// ── POST /api/unsubscribe ────────────────────────────────────────────────────
app.get('/api/unsubscribe', async (req, res) => {
  try {
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).send('Correo no válido.');
    }
    const supabase = getEmailSupabaseClient();
    if (supabase) {
      await supabase.from('email_subscribers').update({ active: false }).eq('email', email);
    }
    res.send(`
      <!DOCTYPE html><html><head><meta charset="utf-8"></head>
      <body style="font-family:Arial,sans-serif;text-align:center;padding:60px 20px;color:#334155">
        <h2 style="color:#0214a4">Suscripción cancelada</h2>
        <p>Tu suscripción a los correos de DURÁN Inmobiliaria ha sido cancelada.</p>
        <p style="font-size:12px;color:#94a3b8;margin-top:20px">Si cambias de opinión, puedes volver a suscribirte en nuestro sitio.</p>
      </body></html>
    `);
  } catch {
    res.send('Suscripción cancelada.');
  }
});

// ── /api/send-daily-digest (GET + POST) ──────────────────────────────────────
// Llamado por Vercel Cron Job cada día (Vercel cron hace GET por defecto, pero
// se acepta POST también para pruebas manuales). Protegido con EMAIL_CRON_SECRET.
// Rate limit: máx 350 correos/día (70% del límite Gmail = 500).
// Deduplicación: no envía el mismo contenido dos veces al mismo usuario.
// Priorización: usuarios más activos primero.
// Vercel Cron inyecta CRON_SECRET. Conservamos EMAIL_CRON_SECRET para no
// invalidar instalaciones locales ya configuradas con el nombre anterior.
function getCronSecret(): string | undefined {
  return process.env.CRON_SECRET || process.env.EMAIL_CRON_SECRET;
}

async function handleSendDailyDigest(req: any, res: any) {
  // Verificar autorización. El secret puede venir de:
  //   - header  Authorization: Bearer <secret>   (recomendado en Vercel Cron)
  //   - header  x-cron-secret: <secret>
  //   - query   ?secret=<secret>
  const cronSecret = getCronSecret();
  const authHeader = req.headers['authorization'] || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1]?.trim();
  const reqSecret = bearer || req.headers['x-cron-secret'] || req.query.secret;

  // Si hay EMAIL_CRON_SECRET configurado, exigir coincidencia exacta.
  if (cronSecret) {
    if (!reqSecret || reqSecret !== cronSecret) {
      return res.status(401).json({ ok: false, error: 'No autorizado.' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    // Sin secret en producción es un riesgo de spam: negar.
    return res.status(401).json({ ok: false, error: 'CRON_SECRET no configurado.' });
  }

  if (!SMTP_CONFIGURED) {
    return res.json({ ok: true, message: 'SMTP no configurado, digest omitido.' });
  }

  const supabase = getEmailSupabaseClient();
  if (!supabase) {
    return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  }

  const transporter = await getTransporter();
  if (!transporter) {
    return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });
  }

  const baseUrl = resolveBaseUrl(req.headers.host);
  const todayStr = new Date().toISOString().split('T')[0];

  try {
    // 1. Obtener casas publicadas recientemente (últimas 48h para cubrir casas de ayer)
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    let recentHouses: any[] = [];
    try {
      const { data: housesData } = await supabase
        .from('houses')
        .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status, created_at')
        .gte('created_at', twoDaysAgo)
        .order('created_at', { ascending: false });
      if (housesData) recentHouses = housesData;
    } catch {
      console.warn('[DURAN] No se pudo obtener casas recientes');
    }

    // Catálogo COMPLETO (una sola carga) para el re-engagement: buscamos por id
    // las casas que el visitante interactuó (pueden ser antiguas, no recientes).
    let allHousesById: Record<string, any> = {};
    try {
      const { data: allHouses } = await supabase
        .from('houses')
        .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
      if (allHouses) {
        for (const h of allHouses) if (h?.id) allHousesById[h.id] = h;
      }
    } catch {
      // Sin catálogo completo, el re-engagement queda vacío (no bloquea el digest)
    }

    // Este correo es el de "nuevas propiedades": SOLO se envía el día después
    // de publicarse casas nuevas (una vez por lote, deduplicado por email_history).
    // Si no hay propiedades nuevas en las últimas 48h, se omite.
    if (recentHouses.length === 0) {
      console.log('[DURAN] Digest omitido: no hay propiedades nuevas en 48h.');
      return res.json({ ok: true, sent: 0, failed: 0, skipped: 0, reason: 'Sin propiedades nuevas, correo omitido.' });
    }

    // 2. Obtener suscriptores activos, priorizados por actividad
    let subscribers: any[] = [];
    try {
      // Con el muñeco (FASE I) si las columnas existen; degrada a la proyección clásica si no.
      subscribers = await selectEmailSubscribersProjection(
        supabase,
        ['email', 'name', 'preferences', 'engagement_score', 'visitor_id', 'interacted_house_ids'],
        { orderBy: 'engagement_score' },
      );
    } catch (err: any) {
      if (err?.message?.includes('does not exist')) {
        return res.status(500).json({ ok: false, error: 'Tabla email_subscribers no existe. Ejecuta el SQL de configuración.' });
      }
      throw err;
    }

    // Ventana de ~1 semana para deduplicación y re-engagement (definida antes
    // de usarse en las consultas de historial y de quotes).
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    // Re-engagement: qué casas YA cotizó/compró cada suscriptor (para NO
    // volver a enviárselas). Los emails que cotizaron están en la tabla quotes.
    let quotedHouseIdsByEmail: Record<string, Set<string>> = {};
    try {
      const { data: quotesData } = await supabase
        .from('quotes')
        .select('client_email, house_id, created_at')
        .gte('created_at', weekAgo);
      if (quotesData) {
        for (const q of quotesData) {
          const e = String(q.client_email || '').trim().toLowerCase();
          if (!e || !q.house_id) continue;
          if (!quotedHouseIdsByEmail[e]) quotedHouseIdsByEmail[e] = new Set();
          quotedHouseIdsByEmail[e].add(q.house_id);
        }
      }
    } catch {
      // Si la tabla quotes no existe, no hay re-engagement por quieba (no bloqueante)
    }

    // 3. Obtener historial de envíos recientes (últimos 7 días) para deduplicación
    const recentHistory: Record<string, string[]> = {}; // email → [house_ids enviados]
    try {
      const { data: historyData } = await supabase
        .from('email_history')
        .select('email, house_ids')
        .gte('sent_at', weekAgo);
      if (historyData) {
        for (const row of historyData) {
          const ids = Array.isArray(row.house_ids) ? row.house_ids : [];
          if (!recentHistory[row.email]) recentHistory[row.email] = [];
          recentHistory[row.email].push(...ids);
        }
      }
    } catch {
      // Si la tabla no existe, funciona sin deduplicación (no es bloqueante)
    }

    // 4. Filtrar: solo suscriptores que NO recibieron email hoy
    const { data: todaySent } = await supabase
      .from('email_history')
      .select('email')
      .gte('sent_at', todayStr);
    const alreadySentToday = new Set((todaySent || []).map((r: any) => r.email));
    const pendingSubscribers = subscribers.filter((s) => !alreadySentToday.has(s.email));

    // 5. Rate limit: máximo EMAIL_DAILY_MAX correos
    const toSend = pendingSubscribers.slice(0, EMAIL_DAILY_MAX);

    // 6. Enviar correos
    let sentCount = 0;
    let failedCount = 0;

    for (const subscriber of toSend) {
      try {
        const email = subscriber.email;
        const prefs = subscriber.preferences || {};
        const sentHouseIds = new Set(recentHistory[email] || []);

        // Filtrar casas por preferencias del usuario
        let matchedHouses = recentHouses.filter((h) => {
          if (sentHouseIds.has(h.id)) return false;
          // Filtro por ciudad
          if (prefs.cities && Array.isArray(prefs.cities) && prefs.cities.length > 0) {
            if (!prefs.cities.includes(h.city)) return false;
          }
          // Filtro por estilo
          if (prefs.styles && Array.isArray(prefs.styles) && prefs.styles.length > 0) {
            if (!prefs.styles.includes(h.style)) return false;
          }
          // Filtro por precio (±30% del rango del usuario)
          if (prefs.priceMin != null && prefs.priceMax != null) {
            const price = Number(h.price_estimate_usd) || 0;
            if (price > 0) {
              const margin = (prefs.priceMax - prefs.priceMin) * 0.3;
              if (price < (prefs.priceMin - margin) || price > (prefs.priceMax + margin)) return false;
            }
          }
          // Filtro por habitaciones
          if (prefs.bedrooms != null && Number(prefs.bedrooms) > 0) {
            if (h.bedrooms < Number(prefs.bedrooms)) return false;
          }
          return true;
        });

        // Si no hay casas que coincidan, tomar las primeras 3 recientes (mejor que nada)
        if (matchedHouses.length === 0) {
          matchedHouses = recentHouses.filter((h) => !sentHouseIds.has(h.id)).slice(0, 3);
        }

        // (si no hay casas nuevas, mandamos igual el digest con re-engagement)

        // ── Re-engagement: casas con las que interactuó pero NO cotizó ──
        // Prioridad: favoritos > vistos. Excluye las ya enviadas y las ya
        // cotizadas por este email (para no insistir con las que ya avanzó).
        const interactedIds = Array.isArray(subscriber.interacted_house_ids)
          ? subscriber.interacted_house_ids
          : [];
        const quotedSet = quotedHouseIdsByEmail[email] || new Set<string>();
        let reengagementHouses: any[] = [];
        // Las casas interactuadas que aún NO fueron enviadas ni cotizadas.
        // Limitamos a 2 por correo (re-engagement: "te estás perdiendo esto").
        const reengIds = interactedIds
          .filter((hid: string) => !sentHouseIds.has(hid) && !quotedSet.has(hid) && allHousesById[hid])
          .slice(0, 2);
        for (const hid of reengIds) {
          const h = allHousesById[hid];
          reengagementHouses.push({
            id: h.id,
            title: h.title,
            city: h.city || '',
            priceUSD: Number(h.price_estimate_usd) || 0,
            bedrooms: Number(h.bedrooms) || 0,
            bathrooms: Number(h.bathrooms) || 0,
            totalAreaM2: Number(h.total_area_m2) || 0,
            heroImage: h.hero_image || '',
            listingType: h.listing_type || 'Venta',
            buildStatus: h.build_status || '',
          });
        }

        // Si no hay NADA que enviar (todo ya fue enviado), saltar
        if (matchedHouses.length === 0 && reengagementHouses.length === 0) continue;

        const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(email)}`;
        const digest = buildDailyDigestHtml(
          subscriber.name,
          email,
          matchedHouses.map((h) => ({
            id: h.id,
            title: h.title,
            city: h.city || '',
            priceUSD: Number(h.price_estimate_usd) || 0,
            bedrooms: Number(h.bedrooms) || 0,
            bathrooms: Number(h.bathrooms) || 0,
            totalAreaM2: Number(h.total_area_m2) || 0,
            heroImage: h.hero_image || '',
            listingType: h.listing_type || 'Venta',
            buildStatus: h.build_status || '',
          })),
          reengagementHouses,
          unsubscribeUrl,
          baseUrl,
          'digest',
          emailConversionOpts(subscriber, matchedHouses[0] || reengagementHouses[0]),
        );

        let subject: string;
        if (matchedHouses.length > 0 && reengagementHouses.length > 0) {
          subject = `DURÁN Inmobiliaria · ${matchedHouses.length} ${matchedHouses.length === 1 ? 'propiedad nueva para ti' : 'propiedades nuevas para ti'}`;
        } else if (reengagementHouses.length > 0) {
          subject = 'DURÁN Inmobiliaria · Las propiedades que viste siguen disponibles';
        } else {
          subject = `DURÁN Inmobiliaria · ${matchedHouses.length} ${matchedHouses.length === 1 ? 'propiedad nueva' : 'propiedades nuevas'} que combinan contigo`;
        }

        await transporter.sendMail(duranMailOptions({
          to: email,
          subject,
          html: digest.html,
          text: digest.text,
          unsubscribeUrl,
        }));

        // Registrar en historial para deduplicación (nuevas + re-engagement:
        // nunca volver a enviar las mismas propiedades al mismo suscriptor).
        try {
          const allSentIds = [
            ...matchedHouses.map((h: any) => h.id),
            ...reengagementHouses.map((h: any) => h.id),
          ];
          const uniqueSentIds = Array.from(new Set(allSentIds.filter(Boolean)));
          await supabase.from('email_history').insert({
            email,
            house_ids: uniqueSentIds,
            sent_at: new Date().toISOString(),
          });
        } catch {
          // Si la tabla no existe, se ignora (no bloquea el envío)
        }

        sentCount++;
      } catch (err) {
        console.warn(`[DURAN] Error enviando digest a ${subscriber.email}:`, err);
        failedCount++;
      }
    }

    const skippedCount = pendingSubscribers.length - toSend.length;
    console.log(`[DURAN] Digest enviado: ${sentCount} éxitos, ${failedCount} fallos, ${skippedCount} pendientes para mañana.`);

    res.json({
      ok: true,
      sent: sentCount,
      failed: failedCount,
      pending: skippedCount,
      total: subscribers.length,
      recentHouses: recentHouses.length,
    });
  } catch (err) {
    console.error('[DURAN] Error en /api/send-daily-digest:', err);
    res.status(500).json({ ok: false, error: 'Error al procesar el digest.' });
  }
}

// Vercel Cron Jobs hace GET por defecto; se acepta POST para pruebas manuales.
app.get('/api/send-daily-digest', handleSendDailyDigest);
app.post('/api/send-daily-digest', handleSendDailyDigest);

// ── Auth compartida de endpoints cron ───────────────────────────────────────
function requireCronAuth(req: any, res: any): boolean {
  const cronSecret = getCronSecret();
  const authHeader = req.headers['authorization'] || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1]?.trim();
  const reqSecret = bearer || req.headers['x-cron-secret'] || req.query.secret;
  if (cronSecret) {
    if (!reqSecret || reqSecret !== cronSecret) {
      res.status(401).json({ ok: false, error: 'No autorizado.' });
      return false;
    }
  } else if (process.env.NODE_ENV === 'production') {
    res.status(401).json({ ok: false, error: 'CRON_SECRET no configurado.' });
    return false;
  }
  return true;
}

// Convierte una fila de `houses` de Supabase a los props que esperan las plantillas.
function mapHouseProps(h: any): any {
  return {
    id: h.id,
    title: h.title,
    city: h.city || '',
    priceUSD: Number(h.price_estimate_usd) || 0,
    bedrooms: Number(h.bedrooms) || 0,
    bathrooms: Number(h.bathrooms) || 0,
    totalAreaM2: Number(h.total_area_m2) || 0,
    heroImage: h.hero_image || '',
    listingType: h.listing_type || 'Venta',
    buildStatus: h.build_status || '',
  };
}

/** Devuelve los meses (clave "YYYY-MM") recientes para consultar intereses. */
function recentMonthKeys(count: number): string[] {
  const keys: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return keys;
}

// ── Correo "vio pero no contactó" ────────────────────────────────────────────
// Se envía a quienes vieron una propiedad 2+ veces (en los últimos 2 meses) y
// NUNCA dieron click en WhatsApp ni en "Cotizar". Límite EMAIL_DAILY_MAX/día.
async function handleSendReengagement(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  if (!SMTP_CONFIGURED) return res.json({ ok: true, message: 'SMTP no configurado, re-engagement omitido.' });

  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const transporter = await getTransporter();
  if (!transporter) return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });

  const baseUrl = resolveBaseUrl(req.headers.host);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const todayStr = new Date().toISOString().split('T')[0];
  const months = recentMonthKeys(2);

  try {
    // Catálogo completo por id (para traducir house_id → datos de la casa)
    let allHousesById: Record<string, any> = {};
    const { data: allHouses } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
    if (allHouses) for (const h of allHouses) if (h?.id) allHousesById[h.id] = h;

    // Suscriptores activos que tienen visitor_id (sin visitor no hay historial)
    const subscribers = (await selectEmailSubscribersProjection(
      supabase,
      ['email', 'name', 'preferences', 'visitor_id', 'interacted_house_ids'],
    )).filter((s: any) => s.visitor_id);

    // Quiénes ya recibieron correo hoy (evitar spam de varios sistemas en el mismo día)
    const { data: todaySent } = await supabase
      .from('email_history')
      .select('email')
      .gte('sent_at', todayStr);
    const alreadySentToday = new Set((todaySent || []).map((r: any) => r.email));

    // Historial 7 días: casas ya enviadas (para no repetir)
    const recentHistory: Record<string, Set<string>> = {};
    const { data: historyData } = await supabase
      .from('email_history')
      .select('email, house_ids')
      .gte('sent_at', weekAgo);
    if (historyData) {
      for (const row of historyData) {
        if (!recentHistory[row.email]) recentHistory[row.email] = new Set();
        for (const id of row.house_ids || []) recentHistory[row.email].add(id);
      }
    }

    let sentCount = 0;
    let failedCount = 0;
    let processed = 0;

    for (const subscriber of subscribers) {
      if (sentCount >= EMAIL_DAILY_MAX) break;
      if (alreadySentToday.has(subscriber.email)) continue;

      const visitorId = subscriber.visitor_id;

      // Agregar intereses del visitante: viewss/contacts por casa (2 meses)
      let interestRows: any[] = [];
      try {
        const { data } = await supabase
          .from('house_interest_events')
          .select('house_id, kind')
          .eq('visitor_id', visitorId)
          .in('month', months);
        if (data) interestRows = data;
      } catch {
        continue; // tabla inexistente → no hay re-engagement posible
      }

      const statsByHouse: Record<string, { views: number; contacts: number }> = {};
      for (const row of interestRows) {
        if (!row.house_id) continue;
        const st = (statsByHouse[row.house_id] ||= { views: 0, contacts: 0 });
        if (row.kind === 'view') st.views += 1;
        else if (row.kind === 'contact') st.contacts += 1;
      }

      // Candidatas: 2+ vistas y 0 contactos, que no hayan sido ya enviadas
      const viewedIds = Object.keys(statsByHouse)
        .filter((hid) => statsByHouse[hid].views >= 2 && statsByHouse[hid].contacts === 0)
        .filter((hid) => allHousesById[hid] && !(recentHistory[subscriber.email]?.has(hid)))
        .sort((a, b) => statsByHouse[b].views - statsByHouse[a].views)
        .slice(0, 2);

      if (viewedIds.length === 0) continue;

      const houses = viewedIds.map((hid) => mapHouseProps(allHousesById[hid]));

      processed++;
      const copy = await generatePersuasiveCopy('reengagement', { name: subscriber.name, city: houses[0].city }, houses);
      const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(subscriber.email)}`;
      const tpl = buildPersuasiveHtml({
        name: subscriber.name,
        subscriberEmail: subscriber.email,
        eyebrow: 'Todavía te esperamos',
        heading: 'Las propiedades que viste siguen disponibles',
        tagColor: '#f97316',
        aiIntro: copy.body,
        houses,
        ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=reengagement`,
        ctaLabel: 'Ver propiedades ahora',
        unsubscribeUrl,
        baseUrl,
        campaign: 'reengagement',
        conversion: emailConversionOpts(subscriber, houses[0]),
      });

      try {
        await transporter.sendMail(duranMailOptions({
          to: subscriber.email,
          subject: copy.subject,
          html: tpl.html,
          text: tpl.text,
          unsubscribeUrl,
        }));
        await supabase.from('email_history').insert({
          email: subscriber.email,
          house_ids: houses.map((h) => h.id),
          kind: 'reengagement',
          sent_at: new Date().toISOString(),
        });
        sentCount++;
      } catch (err: any) {
        console.warn(`[DURAN] Re-engagement falló para ${subscriber.email}:`, err?.message);
        failedCount++;
      }
    }

    console.log(`[DURAN] Re-engagement enviado: ${sentCount} éxitos, ${failedCount} fallos.`);
    res.json({ ok: true, sent: sentCount, failed: failedCount, processed });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/send-reengagement:', err);
    res.status(500).json({ ok: false, error: 'Error al procesar el re-engagement.' });
  }
}
app.get('/api/send-reengagement', handleSendReengagement);
app.post('/api/send-reengagement', handleSendReengagement);

// ── Resumen semanal con IA ──────────────────────────────────────────────────
// Correo personalizado por suscriptor: propiedades recientes + las que van con
// su perfil + las que vio. El párrafo lo genera la IA (persuasivo). Se planifica
// a diario (cron) pero cada suscriptor recibe SOLO 1 por semana (dedup 7 días);
// así, si hay más de 300 suscriptores, se reparten naturalmente entre días.
async function handleSendWeeklySummary(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  if (!SMTP_CONFIGURED) return res.json({ ok: true, message: 'SMTP no configurado, resumen semanal omitido.' });

  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const transporter = await getTransporter();
  if (!transporter) return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });

  const baseUrl = resolveBaseUrl(req.headers.host);
  const todayStr = new Date().toISOString().split('T')[0];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  try {
    // Propiedades recientes (7 días) + catálogo completo
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    let recentHouses: any[] = [];
    let allHousesById: Record<string, any> = {};
    const { data: recentData } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status, created_at')
      .gte('created_at', sevenDaysAgo)
      .order('created_at', { ascending: false })
      .limit(6);
    if (recentData) recentHouses = recentData;
    const { data: allHouses } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
    if (allHouses) for (const h of allHouses) if (h?.id) allHousesById[h.id] = h;

    // Interés global por casa (para el bloque "líderes de interés" de la semana)
    const interestByHouse: Record<string, number> = {};
    try {
      const { data: interestRows } = await supabase
        .from('house_interest_events')
        .select('house_id, kind')
        .in('month', recentMonthKeys(1));
      if (interestRows) {
        for (const row of interestRows) {
          if (row.house_id) interestByHouse[row.house_id] = (interestByHouse[row.house_id] || 0) + 1;
        }
      }
    } catch {
      /* sin tabla de interés: el bloque popular queda vacío */
    }

    const subscribersData = await selectEmailSubscribersProjection(
      supabase,
      ['email', 'name', 'preferences', 'visitor_id', 'interacted_house_ids'],
    );

    // Ya recibieron correo hoy / esta semana (kind = weekly)
    const { data: todaySent } = await supabase
      .from('email_history')
      .select('email')
      .gte('sent_at', todayStr);
    const alreadySentToday = new Set((todaySent || []).map((r: any) => r.email));

    let weeklySkipped: Set<string> = new Set();
    try {
      const { data: weeklySent } = await supabase
        .from('email_history')
        .select('email')
        .eq('kind', 'weekly')
        .gte('sent_at', weekAgo);
      weeklySkipped = new Set((weeklySent || []).map((r: any) => r.email));
    } catch {
      /* sin historial: no hay dedup semanal */
    }

    let sentCount = 0;
    let failedCount = 0;
    let processed = 0;

    for (const subscriber of subscribersData || []) {
      if (sentCount >= EMAIL_DAILY_MAX) break;
      if (alreadySentToday.has(subscriber.email)) continue;
      if (weeklySkipped.has(subscriber.email)) continue;

      const prefs = subscriber.preferences || {};
      let chosen: any[] = [];

      // 1) Recientes que coinciden con sus preferencias (ciudad/estilo/precio/hab)
      const matchedRecent = recentHouses.filter((h) => {
        if (prefs.cities?.length && !prefs.cities.includes(h.city)) return false;
        if (prefs.styles?.length && !prefs.styles.includes(h.style)) return false;
        if (prefs.priceMin != null && prefs.priceMax != null) {
          const price = Number(h.price_estimate_usd) || 0;
          if (price > 0) {
            const margin = (prefs.priceMax - prefs.priceMin) * 0.3;
            if (price < prefs.priceMin - margin || price > prefs.priceMax + margin) return false;
          }
        }
        if (prefs.bedrooms != null && Number(prefs.bedrooms) > 0 && h.bedrooms < Number(prefs.bedrooms)) return false;
        return true;
      });
      chosen.push(...matchedRecent);

      // 2) Las que estuvo viendo (interacted_house_ids) y siguen disponibles
      const interacted = (subscriber.interacted_house_ids || []) as string[];
      for (const hid of interacted) {
        if (chosen.length >= 4) break;
        if (allHousesById[hid] && !chosen.some((c) => c.id === hid)) chosen.push(allHousesById[hid]);
      }

      // 3) Las más populares esta semana (si aún falta espacio)
      const popular = Object.entries(interestByHouse)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([hid]) => allHousesById[hid])
        .filter((h) => h && !chosen.some((c) => c.id === h.id));
      for (const h of popular) {
        if (chosen.length >= 4) break;
        chosen.push(h);
      }

      if (chosen.length === 0) continue;

      const houses = chosen.slice(0, 4).map(mapHouseProps);
      processed++;
      const copy = await generatePersuasiveCopy('weekly', { name: subscriber.name, city: prefs.cities?.[0] }, houses);
      const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(subscriber.email)}`;
      const tpl = buildPersuasiveHtml({
        name: subscriber.name,
        subscriberEmail: subscriber.email,
        eyebrow: 'Resumen semanal',
        heading: 'Tu semana en propiedades',
        tagColor: BRAND_DARK,
        aiIntro: copy.body,
        houses,
        ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=weekly`,
        ctaLabel: 'Explorar el catálogo',
        unsubscribeUrl,
        baseUrl,
        campaign: 'weekly',
        conversion: emailConversionOpts(subscriber, houses[0]),
      });

      try {
        await transporter.sendMail(duranMailOptions({
          to: subscriber.email,
          subject: copy.subject,
          html: tpl.html,
          text: tpl.text,
          unsubscribeUrl,
        }));
        await supabase.from('email_history').insert({
          email: subscriber.email,
          house_ids: houses.map((h) => h.id),
          kind: 'weekly',
          sent_at: new Date().toISOString(),
        });
        sentCount++;
      } catch (err: any) {
        console.warn(`[DURAN] Resumen semanal falló para ${subscriber.email}:`, err?.message);
        failedCount++;
      }
    }

    console.log(`[DURAN] Resumen semanal enviado: ${sentCount} éxitos, ${failedCount} fallos.`);
    res.json({ ok: true, sent: sentCount, failed: failedCount, processed });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/send-weekly-summary:', err);
    res.status(500).json({ ok: false, error: 'Error al procesar el resumen semanal.' });
  }
}
app.get('/api/send-weekly-summary', handleSendWeeklySummary);
app.post('/api/send-weekly-summary', handleSendWeeklySummary);

// ── Sincronizar el PERFIL vivo de cada suscriptor ────────────────────────────
// El perfil (preferences) es una LINEA que se actualiza con el comportamiento
// real de cada suscriptor: sus interacciones (view/contact/favorite en
// house_interest_events) + lo que cotizó (quotes). Con esto:
//   * engagement_score deja de ser un campo muerto (se recalcula aquí).
//   * preferences (ciudades, estilos, rango de precio, habitaciones) se
//     regenera constantemente → los correos digets/semanales son más precisos.
// Se ejecuta a diario por cron; no envía correos, solo actualiza datos.
async function handleSyncSubscriberProfiles(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });

  const months = recentMonthKeys(3);

  try {
    // Catálogo completo por id (para leer ciudad/estilo/precio/habitaciones)
    let allHousesById: Record<string, any> = {};
    const { data: allHouses } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
    if (allHouses) for (const h of allHouses) if (h?.id) allHousesById[h.id] = h;

    const { data: subscribersData } = await supabase
      .from('email_subscribers')
      .select('email, visitor_id, preferences')
      .eq('active', true);
    const subscribers = (subscribersData || []).filter((s: any) => s.visitor_id);

    let updated = 0;
    let skipped = 0;

    for (const subscriber of subscribers) {
      try {
        // 1) Señales reales (3 meses): intereses + IA + EMBUDO de conversión
        //    (conversion_events) + dwell (house_view_sessions).
        let interestRows: any[] = [];
        let aiRows: any[] = [];
        let conversionRows: any[] = [];
        let dwellRows: any[] = [];
        try {
          const { data } = await supabase
            .from('house_interest_events')
            .select('house_id, kind, month, created_at')
            .eq('visitor_id', subscriber.visitor_id)
            .in('month', months);
          if (data) interestRows = data;
        } catch {
          /* tabla ausente: seguimos con lo que haya de la IA */
        }
        try {
          const { data } = await supabase
            .from('ai_interests')
            .select('kind, house_ids, budget_usd, area_m2, month, created_at')
            .eq('visitor_id', subscriber.visitor_id)
            .in('month', months);
          if (data) aiRows = data;
        } catch {
          /* tabla ausente: se ignora */
        }
        try {
          const { data } = await supabase
            .from('conversion_events')
            .select('house_id, event_type, cta_variant, source, month, created_at')
            .eq('visitor_id', subscriber.visitor_id)
            .in('month', months);
          if (data) conversionRows = data;
        } catch {
          /* tabla ausente (SQL Fase A no aplicado): se ignora */
        }
        try {
          const { data } = await supabase
            .from('house_view_sessions')
            .select('house_id, dwell_sec, created_at, updated_at')
            .eq('visitor_id', subscriber.visitor_id);
          if (data) dwellRows = data;
        } catch {
          /* tabla ausente (SQL Fase A no aplicado): se ignora */
        }

        // 2) Fusionar señales deduplicadas (mismo razonamiento que el chat:
        //    contacto vs whatsapp/quote no se cuentan dos veces).
        const merged = mergeAndDedupe({
          interestRows,
          conversionRows,
          aiRows,
          dwellRows,
        });

        // Preferencias derivadas: ciudades/estilos desde las casas con historia real.
        const cities: string[] = [];
        const styles: string[] = [];
        const pricesFromHouses: number[] = [];
        for (const e of merged.events) {
          if (!e.houseId) continue;
          const h = allHousesById[e.houseId];
          if (!h) continue;
          if (h.city && !cities.includes(h.city)) cities.push(h.city);
          if (h.style && !styles.includes(h.style)) styles.push(h.style);
          const price = Number(h.price_estimate_usd);
          if (price > 0) pricesFromHouses.push(price);
        }
        // El presupuesto que declaró en el chat/comparador define su rango.
        const budgets = aiRows.map((r: any) => Number(r.budget_usd) || 0).filter((b: number) => b > 0);
        const budgetUsd = budgets.length > 0 ? Math.max(...budgets) : undefined;

        // Sin ninguna señal (ni siquiera dwell): perfil vacío, se salta.
        if (merged.events.length === 0 && Object.keys(merged.timeByHouse).length === 0) { skipped++; continue; }

        // 3) MUÑECO COMPLETO con las reglas centralizadas de lib/intent.ts:
        //    intent + recency + etápas + affinity + próximo mejor paso. El MISMO
        //    perfil que ve el Asesor en el chat, ahora persistido en el suscriptor.
        const profile = computeVisitorProfile({
          events: merged.events,
          timeByHouse: merged.timeByHouse,
          cities: cities.slice(0, 5),
          styles: styles.slice(0, 5),
          bedrooms: undefined,
          budget: budgetUsd
            ? { min: Math.round(budgetUsd * 0.7), max: budgetUsd, mid: budgetUsd }
            : undefined,
          lastActivityAt: merged.lastActivityMs
            ? new Date(merged.lastActivityMs).toISOString()
            : null,
        });

        // 4) engagement_score clásico (vistas/favs/contactos) + engaged*2 por
        //    cada casa con ≥60s de ficha. No rompe el orden del digest.
        const engagedIds = Object.keys(merged.timeByHouse).filter((hid) => merged.timeByHouse[hid] >= DWELL_ENGAGED_SEG);
        let score = 0;
        for (const e of merged.events) {
          if (e.kind === 'view') score += 1;
          else if (e.kind === 'favorite') score += 2;
          else if (e.kind === 'contact') score += 4;
          else if (e.kind === 'whatsapp') score += 4;
          else if (e.kind === 'quote') score += 4;
        }
        score += engagedIds.length * 2;

        // 5) preferences finales (las mismas + timeByHouse para el asesor).
        const houseIds = [...new Set(merged.events.map((e) => e.houseId).filter(Boolean))];
        const interactedIds = [...new Set([...houseIds, ...Object.keys(merged.timeByHouse)])];
        const prefs: Record<string, any> = {
          cities: cities.slice(0, 3),
          styles: styles.slice(0, 5),
        };
        if (pricesFromHouses.length > 0) {
          const sorted = pricesFromHouses.sort((a, b) => a - b);
          prefs.priceMin = sorted[Math.floor(sorted.length / 2)];
          prefs.priceMax = sorted[sorted.length - 1];
        }
        const timeByHouse = Object.fromEntries(
          Object.entries(merged.timeByHouse).filter(([, s]) => Number(s) >= 30)
        );
        if (Object.keys(timeByHouse).length > 0) prefs.timeByHouse = timeByHouse;

        // 6) Persistir la línea del suscriptor con el muñeco (sin tocar lo demás).
        await supabase
          .from('email_subscribers')
          .update({
            preferences: prefs,
            engagement_score: Math.round(score),
            interacted_house_ids: interactedIds,
            purchase_intent_score: profile.purchaseIntentScore,
            purchase_intent_level: profile.purchaseIntentLevel,
            behavior_stage: profile.behaviorStage,
            conversion_readiness: profile.conversionReadiness,
            next_best_action: profile.nextBestAction,
            last_activity_at: profile.lastActivityAt,
            days_since_last_activity: profile.daysSinceLastActivity ?? 0,
            recent_intent: profile.recentIntent,
            house_affinity: profile.houseAffinity,
            updated_at: new Date().toISOString(),
          })
          .eq('email', subscriber.email);

        updated++;
      } catch (err: any) {
        console.warn(`[DURAN] Sync de perfil falló para ${subscriber.email}:`, err?.message);
      }
    }

    console.log(`[DURAN] Sync perfiles: ${updated} actualizados, ${skipped} sin actividad.`);
    res.json({ ok: true, updated, skipped });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/sync-subscriber-profiles:', err);
    res.status(500).json({ ok: false, error: 'Error al sincronizar perfiles.' });
  }
}
app.get('/api/sync-subscriber-profiles', handleSyncSubscriberProfiles);
app.post('/api/sync-subscriber-profiles', handleSyncSubscriberProfiles);

// ── Calibración de predicciones del Asesor (cron, higiene diaria) ──────────
// Etiqueta prediction_log.outcome (horizonte de 72 h) aunque nadie abra el
// admin. El backfill también ocurre al cargar /api/admin-analytics, así que
// si Vercel no enruta crons a server.ts esto es opcional: cero impacto.
async function handleCalibratePredictions(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  try {
    const result = await calibratePredictions(supabase);
    res.json({
      ok: true,
      updated: result?.updated ?? 0,
      remaining: result?.remaining ?? 0,
      horizonHours: PREDICTION_HORIZON_HOURS,
    });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/calibrate-predictions:', err);
    res.status(500).json({ ok: false, error: 'Error al calibrar predicciones.' });
  }
}
app.get('/api/calibrate-predictions', handleCalibratePredictions);
app.post('/api/calibrate-predictions', handleCalibratePredictions);

// ── Insights del embudo de conversión (FASE J) ───────────────────────────────
// Estadísticas propias desde conversion_events: CTR por variante, contacto
// por fuente/propiedad, ratios quote/visit. Protegido con EMAIL_CRON_SECRET.
app.get('/api/conversion-insights', async (req: any, res: any) => {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
  const insights = await getConversionInsights(supabase, { days });
  res.json(insights);
});

// ── Retención de datos del motor (LIMPIEZA ANTIGUA) ────────────────────────
// Borra registros de tracking más viejos que `days` (default 90, tope 180)
// para que la fase gratuita de Supabase no acumule basura. Seguro:
//   · recency pesa exp(-d/30) → ~0.05 a los 90 días (insignificante);
//   · el bandit aprende con la ventana de 30 días (BANDIT_WINDOW_DAYS);
//   · el cron del muñeco y el chat leen como máximo 3 meses.
// Las filas históricas SIN created_at (pre-migración) se conservan siempre.
app.post('/api/cleanup-old-events', async (req: any, res: any) => {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const days = Math.min(180, Math.max(1, Number(req.query.days) || 90));
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const results: Record<string, number> = {};
  const tables = ['conversion_events', 'house_view_sessions', 'house_interest_events', 'ai_interests'];
  for (const table of tables) {
    try {
      const { data, error } = await supabase.from(table).delete().lt('created_at', cutoff).select();
      results[table] = error ? -1 : Array.isArray(data) ? data.length : 0;
    } catch {
      results[table] = -1;
    }
  }
  res.json({ ok: true, days, cutoff, results });
});

// ── CENTRO DE MANDO: ANALYTICS DEL ADMIN ──────────────────────────────────
// El admin autenticado (Supabase Auth) lee datos AGREGADOS de todas las
// fuentes usando la service role (las tablas sensibles conservan su RLS:
// anon NO puede leerlas). Seguridad: se valida el JWT del admin con
// auth.getUser(token) → 401 si no hay sesión válida.
// Proceso (todo en try/catch; ante cualquier fallo de una tabla se responde
// con la información que sí esté disponible, nunca se rompe el endpoint).
app.get('/api/admin-analytics', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: userData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !userData?.user) {
      return res.status(401).json({ ok: false, error: 'Sesión inválida.' });
    }

    const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const fromIso = from.toISOString();
    const toIso = to.toISOString();

    const dayKey = (d: string | null | undefined): string => {
      if (!d) return '';
      const s = String(d).slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
    };

    // --- house_interest_events: vistas / contactos / favoritos ---
    let views = 0, contacts = 0, favorites = 0;
    // Visitantes únicos (para la "tasa de conversión real": de cada N visitantes,
    // cuántos llegan a tocar WhatsApp/cotizar/visita). El Set llena-se falso-si-falla.
    const visitorsSet = new Set<string>();
    const leadsSet = new Set<string>();
    const interestTrend: Record<string, { views: number; contacts: number; favorites: number }> = {};
    const byHouse: Record<
      string,
      { views: number; contacts: number; favorites: number; dwellSec: number; sessions: number; whatsapp: number; quote: number; visit: number; ctaClicks: number }
    > = {};
    const ensureHouse = (id: string) => (byHouse[id] ||= { views: 0, contacts: 0, favorites: 0, dwellSec: 0, sessions: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0 });
    try {
      const { data: rows } = await supabase
        .from('house_interest_events')
        .select('house_id, kind, visitor_id, created_at')
        .gte('created_at', fromIso);
      for (const r of rows || []) {
        const h = r.house_id;
        if (!h) continue;
        const k = r.kind;
        ensureHouse(h);
        if (r.visitor_id) visitorsSet.add(r.visitor_id);
        if (k === 'view') { views++; byHouse[h].views++; }
        else if (k === 'contact') { contacts++; byHouse[h].contacts++; }
        else if (k === 'favorite') { favorites++; byHouse[h].favorites++; }
        const dk = dayKey(r.created_at);
        if (dk) {
          interestTrend[dk] ||= { views: 0, contacts: 0, favorites: 0 };
          const m = interestTrend[dk];
          if (k === 'view') m.views++;
          else if (k === 'contact') m.contacts++;
          else if (k === 'favorite') m.favorites++;
        }
      }
    } catch (e) { console.warn('[DURAN] analytics interest:', (e as Error)?.message); }

    // --- house_view_sessions: tiempo de ficha ---
    let totalDwell = 0, sessionCount = 0;
    try {
      const { data: rows } = await supabase
        .from('house_view_sessions')
        .select('house_id, dwell_sec, updated_at')
        .gte('updated_at', fromIso);
      for (const r of rows || []) {
        const sec = Number(r.dwell_sec) || 0;
        totalDwell += sec;
        sessionCount += 1;
        ensureHouse(r.house_id || '').dwellSec += sec;
        ensureHouse(r.house_id || '').sessions += 1;
      }
    } catch (e) { console.warn('[DURAN] analytics dwell:', (e as Error)?.message); }

    // --- conversion_events: embudo y atribución ---
    const bySource: Record<string, number> = {};
    const byVariant: Record<string, { impressions: number; clicks: number; events: number }> = {};
    let whatsapp = 0, quote = 0, visit = 0, ctaClicks = 0, ctaImpressions = 0;
    const conversionTrend: Record<string, { whatsapp: number; quote: number; visit: number; clicks: number }> = {};
    try {
      const { data: rows } = await supabase
        .from('conversion_events')
        .select('house_id, event_type, cta_variant, source, visitor_id, created_at')
        .gte('created_at', fromIso);
      for (const r of rows || []) {
        const et = r.event_type;
        const h = r.house_id;
        if (!h) continue;
        ensureHouse(h);
        if (r.visitor_id) visitorsSet.add(r.visitor_id);
        if (et === 'WHATSAPP_CONTACT') { whatsapp++; byHouse[h].whatsapp++; if (r.visitor_id) leadsSet.add(r.visitor_id); }
        else if (et === 'QUOTE_REQUEST') { quote++; byHouse[h].quote++; if (r.visitor_id) leadsSet.add(r.visitor_id); }
        else if (et === 'VISIT_REQUEST' || et === 'VISIT_SCHEDULED') { visit++; byHouse[h].visit++; if (r.visitor_id) leadsSet.add(r.visitor_id); }
        else if (et === 'CTA_CLICK') { ctaClicks++; byHouse[h].ctaClicks++; }
        else if (et === 'CTA_IMPRESSION') { ctaImpressions++; }

        if (r.source) bySource[r.source] = (bySource[r.source] || 0) + 1;
        if (r.cta_variant) {
          byVariant[r.cta_variant] ||= { impressions: 0, clicks: 0, events: 0 };
          byVariant[r.cta_variant].events++;
          if (et === 'CTA_IMPRESSION') byVariant[r.cta_variant].impressions++;
          if (et === 'CTA_CLICK') byVariant[r.cta_variant].clicks++;
        }
        const dk = dayKey(r.created_at);
        if (dk) {
          conversionTrend[dk] ||= { whatsapp: 0, quote: 0, visit: 0, clicks: 0 };
          const m = conversionTrend[dk];
          if (et === 'WHATSAPP_CONTACT') m.whatsapp++;
          else if (et === 'QUOTE_REQUEST') m.quote++;
          else if (et === 'VISIT_REQUEST' || et === 'VISIT_SCHEDULED') m.visit++;
          else if (et === 'CTA_CLICK') m.clicks++;
        }
      }
    } catch (e) { console.warn('[DURAN] analytics conversion:', (e as Error)?.message); }

    // --- search_events: quien solo buscó/filtró/comparó (muñeco) también cuenta ---
    try {
      const { data: rows } = await supabase
        .from('search_events')
        .select('visitor_id')
        .gte('created_at', fromIso);
      for (const r of rows || []) { if (r.visitor_id) visitorsSet.add(r.visitor_id); }
    } catch (e) { console.warn('[DURAN] analytics search_events:', (e as Error)?.message); }

    // --- email_subscribers: distribución del muñeco ---
    let subscribersActive = 0, subscribersTotal = 0, subscribersNew = 0;
    const byStage: Record<string, number> = {};
    const byReadiness: Record<string, number> = {};
    const byLevel: Record<string, number> = {};
    const hotLeads: Array<{ email: string; name?: string; whatsappPhone?: string | null; level?: string; stage?: string; readiness?: string; lastActivityAt?: string; recentIntent?: number; purchaseIntentScore?: number }> = [];
    try {
      const { data: rows } = await supabase
        .from('email_subscribers')
        .select('email, name, whatsapp_phone, active, purchase_intent_score, purchase_intent_level, behavior_stage, conversion_readiness, last_activity_at, recent_intent, created_at');
      for (const r of rows || []) {
        const email = String(r.email || '');
        if (!email) continue;
        subscribersTotal++;
        if (r.active !== false) subscribersActive++;
        if ((r.created_at || '') >= fromIso) subscribersNew++;
        if (r.behavior_stage) byStage[r.behavior_stage] = (byStage[r.behavior_stage] || 0) + 1;
        if (r.conversion_readiness) byReadiness[r.conversion_readiness] = (byReadiness[r.conversion_readiness] || 0) + 1;
        if (r.purchase_intent_level) byLevel[r.purchase_intent_level] = (byLevel[r.purchase_intent_level] || 0) + 1;
        const level = String(r.purchase_intent_level || '').toLowerCase();
        if (level === 'hot' || level === 'very_hot' || r.conversion_readiness === 'ready' || r.conversion_readiness === 'high' || r.conversion_readiness === 'very_high') {
          hotLeads.push({
            email,
            name: r.name || undefined,
            whatsappPhone: r.whatsapp_phone || null,
            level: r.purchase_intent_level || undefined,
            stage: r.behavior_stage || undefined,
            readiness: r.conversion_readiness || undefined,
            lastActivityAt: r.last_activity_at || undefined,
            recentIntent: Number(r.recent_intent) || undefined,
            purchaseIntentScore: Number(r.purchase_intent_score) || 0,
          });
        }
      }
    } catch (e) { console.warn('[DURAN] analytics subscribers:', (e as Error)?.message); }
    // Sort readiness: READY > HIGH > MEDIUM > LOW > unknown (0)
    const readinessRank: Record<string, number> = { ready: 5, high: 4, medium: 3, low: 2 };
    hotLeads.sort(
      (a, b) =>
        (readinessRank[(a.readiness || '').toLowerCase()] || 0) - (readinessRank[(b.readiness || '').toLowerCase()] || 0) ||
        (Number(b.recentIntent) || 0) - (Number(a.recentIntent) || 0)
    );

    // --- alert_events: alertas automáticas enviadas ---
    const alerts: Record<string, number> = {};
    const alertsTrend: Record<string, Record<string, number>> = {};
    let alertsTotal = 0;
    try {
      const { data: rows } = await supabase
        .from('alert_events')
        .select('kind, sent_at')
        .gte('sent_at', fromIso);
      for (const r of rows || []) {
        const k = r.kind || 'other';
        alerts[k] = (alerts[k] || 0) + 1;
        alertsTotal++;
        const dk = dayKey(r.sent_at);
        if (dk) {
          alertsTrend[dk] ||= {};
          alertsTrend[dk][k] = (alertsTrend[dk][k] || 0) + 1;
        }
      }
    } catch (e) { console.warn('[DURAN] analytics alerts:', (e as Error)?.message); }

    // --- houses: catálogo para enriquecer + stock/preventa ---
    let houseTitles: Record<string, any> = {};
    let stockLow: Array<{ id: string; title: string; city: string; availableUnits: number; totalUnits: number | null }> = [];
    let preSalesSoon: Array<{ id: string; title: string; deadline: string }> = [];
    try {
      const { data: rows } = await supabase
        .from('houses')
        .select('id,title,city,listing_type,hero_image,available_units,total_units,pre_sale_deadline,total_area_m2,price_estimate_usd');
      for (const r of rows || []) {
        houseTitles[r.id] = { title: r.title || r.id, city: r.city || '', listingType: r.listing_type || 'Venta', heroImage: r.hero_image || '', totalAreaM2: Number(r.total_area_m2) || 0, priceEstimateUSD: Number(r.price_estimate_usd) || 0 };
        if (Number.isFinite(Number(r.available_units)) && Number(r.available_units) <= 5) {
          stockLow.push({ id: r.id, title: r.title || r.id, city: r.city || '', availableUnits: Number(r.available_units), totalUnits: Number(r.total_units) || null });
        }
        if (r.pre_sale_deadline && r.pre_sale_deadline >= fromIso && r.pre_sale_deadline <= toIso) {
          preSalesSoon.push({ id: r.id, title: r.title || r.id, deadline: r.pre_sale_deadline });
        }
      }
    } catch (e) { console.warn('[DURAN] analytics houses:', (e as Error)?.message); }

    // --- APRENDIZAJE: calibración del Asesor + precisión (degradable) -------
    // Etiqueta outcomes pendientes (RPC en Postgres) y calcula la convicción
    // media de los contactos + la precisión de las predicciones del período.
    // Cada bloque va en try/catch propio: si algo falla, el panel sigue
    // respondiendo como antes con estos campos en null.
    let convictionStats: any = null;
    let predictionStats: any = null;
    try { await calibratePredictions(supabase); } catch (e: any) { console.warn('[DURAN] analytics calibrate:', e?.message); }
    try { convictionStats = await getConvictionStats(supabase, fromIso); } catch (e: any) { console.warn('[DURAN] analytics conviction:', e?.message); }
    try { predictionStats = await getPredictionStats(supabase, fromIso); } catch (e: any) { console.warn('[DURAN] analytics predictions:', e?.message); }

    // --- Serie diaria continua (cero-llenado para que la gráfica no tenga huecos) ---
    const trend: Array<{ date: string; views: number; contacts: number; favorites: number; whatsapp: number; quote: number; visit: number; clicks: number }> = [];
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      const dk = d.toISOString().slice(0, 10);
      const it = interestTrend[dk] || { views: 0, contacts: 0, favorites: 0 };
      const ct = conversionTrend[dk] || { whatsapp: 0, quote: 0, visit: 0, clicks: 0 };
      trend.push({
        date: dk,
        views: it.views || 0,
        contacts: it.contacts || 0,
        favorites: it.favorites || 0,
        whatsapp: ct.whatsapp || 0,
        quote: ct.quote || 0,
        visit: ct.visit || 0,
        clicks: ct.clicks || 0,
      });
    }

    const houseRanking = Object.entries(byHouse)
      .map(([id, v]) => ({ id, ...v, ...(houseTitles[id] || {}), interest: v.views + v.contacts + v.favorites }))
      .sort((a, b) => b.interest - a.interest)
      .slice(0, 30);

    res.json({
      ok: true,
      period: { from: fromIso, to: toIso, days },
      kpis: {
        views, contacts, favorites, whatsapp, quote, visit,
        ctaClicks, ctaImpressions,
        ctr: ctaImpressions > 0 ? Math.round((ctaClicks / ctaImpressions) * 1000) / 10 : 0,
        visitors: visitorsSet.size,
        leads: leadsSet.size,
        visitorConversionPct: visitorsSet.size > 0 ? Math.round((leadsSet.size / visitorsSet.size) * 1000) / 10 : 0,
        totalEvents: views + contacts + favorites + ctaImpressions + ctaClicks + whatsapp + quote + visit,
        avgDwellSec: sessionCount > 0 ? Math.round(totalDwell / sessionCount) : 0,
        dwellTotalSec: totalDwell,
        subscribersActive, subscribersTotal, subscribersNew,
        alertsTotal,
      },
      trend,
      bySource,
      byVariant,
      byStage,
      byReadiness,
      byLevel,
      stockLow,
      preSalesSoon,
      houseRanking,
      alerts,
      hotLeads: hotLeads.slice(0, 50),
      convictionStats,
      predictionStats,
    });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-analytics:', err);
    res.status(500).json({ ok: false, error: 'Error al obtener estadísticas.' });
  }
});

// ── GET /api/admin-subscribers ─────────────────────────────────────────────
// Lista completa de suscriptores (?email= para detalle individual).
app.get('/api/admin-subscribers', async (req: any, res: any) => {
  try {
    // Auth: Bearer JWT del admin
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const email = String(req.query.email || '').trim().toLowerCase();

    // --- Detalle individual ---
    if (email) {
      const { data: sub } = await supabase
        .from('email_subscribers')
        .select('*')
        .eq('email', email)
        .single();
      if (!sub) return res.status(404).json({ ok: false, error: 'Suscriptor no encontrado.' });

      // Datos del visitor_id (si existe)
      const visitorId = sub.visitor_id;
      let favoriteProperties: any[] = [];
      let totalDwellSec = 0;
      let activityHistory: any[] = [];

      if (visitorId) {
        const threeMonthsAgo = new Date(Date.now() - 90 * 86400000).toISOString();

        // Intereses
        const { data: events } = await supabase
          .from('house_interest_events')
          .select('house_id, kind, created_at')
          .eq('visitor_id', visitorId)
          .gte('created_at', threeMonthsAgo)
          .order('created_at', { ascending: false });

        // Dwell
        const { data: sessions } = await supabase
          .from('house_view_sessions')
          .select('house_id, dwell_sec')
          .eq('visitor_id', visitorId);
        for (const s of sessions || []) totalDwellSec += Number(s.dwell_sec) || 0;

        // Conversiones
        const { data: conversions } = await supabase
          .from('conversion_events')
          .select('house_id, event_type, created_at')
          .eq('visitor_id', visitorId)
          .gte('created_at', threeMonthsAgo)
          .order('created_at', { ascending: false });

        // Construir historial (últimos 50)
        const evList = (events || []).map((e: any) => ({ kind: e.kind, houseId: e.house_id, createdAt: e.created_at }));
        const cList = (conversions || []).map((c: any) => ({ kind: c.event_type, houseId: c.house_id, createdAt: c.created_at }));
        activityHistory = [...evList, ...cList]
          .sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .slice(0, 50);

        // Enriquecer activityHistory con títulos de casa
        const houseIds = [...new Set(activityHistory.map((h: any) => h.houseId).filter(Boolean))];
        if (houseIds.length > 0) {
          const { data: houses } = await supabase.from('houses').select('id, title').in('id', houseIds);
          const titleMap: Record<string, string> = {};
          for (const h of houses || []) titleMap[h.id] = h.title || h.id;
          for (const h of activityHistory) h.houseTitle = h.houseId ? titleMap[h.houseId] || null : null;
        }

        // Propiedades favoritas (por house_affinity)
        const affinity = sub.house_affinity || {};
        const affinityEntries = Object.entries(affinity)
          .filter(([_, v]) => Number(v) > 0)
          .sort((a: any, b: any) => Number(b[1]) - Number(a[1]))
          .slice(0, 10);

        if (affinityEntries.length > 0) {
          const affIds = affinityEntries.map(([k]) => k);
          const { data: affHouses } = await supabase
            .from('houses')
            .select('id, title, city, hero_image, price_estimate_usd')
            .in('id', affIds);
          const houseMap: Record<string, any> = {};
          for (const h of affHouses || []) houseMap[h.id] = h;

          // Dwell por casa
          const dwellByHouse: Record<string, number> = {};
          for (const s of sessions || []) dwellByHouse[s.house_id] = (dwellByHouse[s.house_id] || 0) + (Number(s.dwell_sec) || 0);

          // Intereses por casa
          const statsByHouse: Record<string, { views: number; contacts: number; favorites: number }> = {};
          for (const e of events || []) {
            const hId = e.house_id;
            if (!statsByHouse[hId]) statsByHouse[hId] = { views: 0, contacts: 0, favorites: 0 };
            if (e.kind === 'view') statsByHouse[hId].views++;
            else if (e.kind === 'contact') statsByHouse[hId].contacts++;
            else if (e.kind === 'favorite') statsByHouse[hId].favorites++;
          }

          favoriteProperties = affinityEntries.map(([houseId, score]) => {
            const h = houseMap[houseId];
            return {
              houseId,
              affinity: Number(score),
              dwellSec: dwellByHouse[houseId] || 0,
              views: statsByHouse[houseId]?.views || 0,
              contacts: statsByHouse[houseId]?.contacts || 0,
              favorites: statsByHouse[houseId]?.favorites || 0,
              title: h?.title || houseId,
              city: h?.city || '',
              heroImage: h?.hero_image || '',
              priceEstimateUSD: Number(h?.price_estimate_usd) || 0,
            };
          });
        }
      }

      return res.json({
        ok: true,
        subscriber: {
          email: sub.email,
          name: sub.name,
          whatsappPhone: sub.whatsapp_phone,
          preferences: sub.preferences || {},
          purchaseIntentScore: Number(sub.purchase_intent_score) || 0,
          purchaseIntentLevel: sub.purchase_intent_level,
          behaviorStage: sub.behavior_stage,
          conversionReadiness: sub.conversion_readiness,
          nextBestAction: sub.next_best_action,
          lastActivityAt: sub.last_activity_at,
          daysSinceLastActivity: Number(sub.days_since_last_activity) || 0,
          recentIntent: Number(sub.recent_intent) || 0,
          engagementScore: Number(sub.engagement_score) || 0,
          active: sub.active !== false,
          createdAt: sub.created_at,
          interactedHouseIds: sub.interacted_house_ids || [],
          houseAffinity: sub.house_affinity || {},
        },
        favoriteProperties,
        totalDwellSec,
        activityHistory,
      });
    }

    // --- Lista completa ---
    const { data: rows, error: listErr } = await supabase
      .from('email_subscribers')
      .select('email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, conversion_readiness, last_activity_at, recent_intent, engagement_score, active, created_at, interacted_house_ids, house_affinity')
      .order('purchase_intent_score', { ascending: false, nullsFirst: false });

    if (listErr) {
      console.warn('[DURAN] admin-subscribers list query error:', listErr.message);
    }

    const subscribers = (rows || []).map((r: any) => ({
      email: r.email,
      name: r.name,
      whatsappPhone: r.whatsapp_phone || null,
      purchaseIntentScore: Number(r.purchase_intent_score) || 0,
      purchaseIntentLevel: r.purchase_intent_level,
      behaviorStage: r.behavior_stage,
      conversionReadiness: r.conversion_readiness,
      lastActivityAt: r.last_activity_at,
      recentIntent: Number(r.recent_intent) || 0,
      engagementScore: Number(r.engagement_score) || 0,
      active: r.active !== false,
      createdAt: r.created_at,
      interactedHouseIds: r.interacted_house_ids || [],
      houseAffinity: r.house_affinity || {},
    }));

    res.json({ ok: true, subscribers });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-subscribers:', err);
    res.status(500).json({ ok: false, error: 'Error al obtener suscriptores.' });
  }
});

// ── GET /api/admin-property-stats ──────────────────────────────────────────
// Estadísticas por propiedad (con imágenes de Supabase y suscriptores interesados).
app.get('/api/admin-property-stats', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const from = new Date(Date.now() - days * 86400000);
    const fromIso = from.toISOString();
    const to = new Date();
    const toIso = to.toISOString();

    // 1. Datos de interés por casa
    const byHouse: Record<string, { views: number; contacts: number; favorites: number; whatsapp: number; quote: number; visit: number; ctaClicks: number; dwellSec: number; sessions: number }> = {};
    try {
      const { data: events } = await supabase
        .from('house_interest_events')
        .select('house_id, kind')
        .gte('created_at', fromIso);
      for (const e of events || []) {
        const hId = e.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        if (e.kind === 'view') byHouse[hId].views++;
        else if (e.kind === 'contact') byHouse[hId].contacts++;
        else if (e.kind === 'favorite') byHouse[hId].favorites++;
      }
    } catch (e) { console.warn('[DURAN] property-stats interest:', (e as Error)?.message); }

    try {
      const { data: sessions } = await supabase
        .from('house_view_sessions')
        .select('house_id, dwell_sec')
        .gte('updated_at', fromIso);
      for (const s of sessions || []) {
        const hId = s.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        byHouse[hId].dwellSec += Number(s.dwell_sec) || 0;
        byHouse[hId].sessions++;
      }
    } catch (e) { console.warn('[DURAN] property-stats dwell:', (e as Error)?.message); }

    try {
      const { data: convs } = await supabase
        .from('conversion_events')
        .select('house_id, event_type')
        .gte('created_at', fromIso);
      for (const c of convs || []) {
        const hId = c.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        if (c.event_type === 'WHATSAPP_CONTACT') byHouse[hId].whatsapp++;
        else if (c.event_type === 'QUOTE_REQUEST') byHouse[hId].quote++;
        else if (c.event_type === 'VISIT_REQUEST') byHouse[hId].visit++;
        else if (c.event_type === 'CTA_CLICK') byHouse[hId].ctaClicks++;
      }
    } catch (e) { console.warn('[DURAN] property-stats conversion:', (e as Error)?.message); }

    // 2. Datos de casas (con hero_image)
    const houseMeta: Record<string, any> = {};
    try {
      const { data: houses } = await supabase
        .from('houses')
        .select('id, title, city, listing_type, hero_image, price_estimate_usd, total_area_m2, available_units, total_units');
      for (const h of houses || []) {
        houseMeta[h.id] = {
          title: h.title || h.id,
          city: h.city || '',
          listingType: h.listing_type || 'Venta',
          heroImage: h.hero_image || '',
          priceEstimateUSD: Number(h.price_estimate_usd) || 0,
          totalAreaM2: Number(h.total_area_m2) || 0,
          availableUnits: h.available_units != null ? Number(h.available_units) : null,
          totalUnits: h.total_units != null ? Number(h.total_units) : null,
        };
      }
    } catch (e) { console.warn('[DURAN] property-stats houses:', (e as Error)?.message); }

    // 3. Suscriptores con afinidad por casa
    const { data: allSubs } = await supabase
      .from('email_subscribers')
      .select('email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, house_affinity, interacted_house_ids');

    const subsByHouse: Record<string, Array<{ email: string; name: string | null; whatsappPhone: string | null; affinity: number; score: number; level: string; stage: string }>> = {};
    for (const sub of allSubs || []) {
      const affinity = sub.house_affinity || {};
      const interacted = sub.interacted_house_ids || [];
      const houseIds = new Set<string>([
        ...Object.keys(affinity).filter((k) => Number(affinity[k]) > 0),
        ...interacted,
      ]);
      for (const hId of houseIds) {
        if (!subsByHouse[hId]) subsByHouse[hId] = [];
        subsByHouse[hId].push({
          email: sub.email,
          name: sub.name,
          whatsappPhone: sub.whatsapp_phone || null,
          affinity: Number(affinity[hId]) || 0,
          score: Number(sub.purchase_intent_score) || 0,
          level: sub.purchase_intent_level || '',
          stage: sub.behavior_stage || '',
        });
      }
    }

    // 4. Construir respuesta
    const properties = Object.entries(byHouse)
      .map(([id, stats]) => ({
        id,
        ...(houseMeta[id] || { title: id, city: '', listingType: 'Venta', heroImage: '', priceEstimateUSD: 0, totalAreaM2: 0, availableUnits: null, totalUnits: null }),
        ...stats,
        interestedSubscribers: (subsByHouse[id] || [])
          .sort((a, b) => b.affinity - a.affinity || b.score - a.score)
          .slice(0, 10),
      }))
      .sort((a, b) => (b.views + b.contacts + b.favorites) - (a.views + a.contacts + a.favorites));

    // Agregar propiedades sin eventos pero con meta de houses (para mostrarlas con stats 0)
    for (const [id, meta] of Object.entries(houseMeta)) {
      if (!byHouse[id]) {
        properties.push({
          id,
          ...meta,
          views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0,
          interestedSubscribers: (subsByHouse[id] || [])
            .sort((a: any, b: any) => b.affinity - a.affinity || b.score - a.score)
            .slice(0, 10),
        });
      }
    }

    res.json({
      ok: true,
      period: { from: fromIso, to: toIso, days },
      properties,
    });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-property-stats:', err);
    res.status(500).json({ ok: false, error: 'Error al obtener estadísticas de propiedades.' });
  }
});

// ── "VÉNDEME ESTA CASA" (ADMIN) ───────────────────────────────────────────
// Botón del admin para darle salida a una propiedad con poca tracción:
//   1) POST /api/admin-promote-house → enciende `houses.promoted` (la pone de
//      primera en el catálogo para quienes encajan + la propone la IA en
//      conversaciones genéricas) y devuelve la lista de suscriptores que más
//      encajan para REVISAR (nunca se envía correo automático).
//   2) POST /api/admin-send-promo → envía el correo de oportunidad DURÁN a
//      los emails que el admin marcó explícitamente.
// Ambas validan el JWT del admin (patrón de /api/admin-analytics) y degradan
// con elegancia: si la columna `promoted` no existe aún, se avisa con claridad.
app.post('/api/admin-promote-house', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const houseId = String(req.body?.house_id || '').trim();
    const promoted = Boolean(req.body?.promoted);
    if (!houseId) return res.status(400).json({ ok: false, error: 'house_id es requerido.' });

    const { data: houseRow, error: upErr } = await supabase
      .from('houses')
      .update({ promoted })
      .eq('id', houseId)
      .select('id, title, city, style, price_estimate_usd, price_estimate_dop, bedrooms, total_area_m2, listing_type, promoted')
      .maybeSingle();
    if (upErr) {
      const msg = String(upErr.message || '');
      if (msg.includes('promoted')) {
        return res.status(400).json({
          ok: false,
          error:
            'La columna promoted aún no existe en la base. Ejecuta el archivo sql/predictive_system_master.sql (SECCIÓN 5) en el SQL Editor de Supabase.',
        });
      }
      return res.status(400).json({ ok: false, error: upErr.message });
    }
    if (!houseRow) return res.status(404).json({ ok: false, error: 'Casa no encontrada.' });

    const buyers = await matchBuyersForHouse(supabase, {
      id: houseRow.id,
      city: houseRow.city,
      style: houseRow.style,
      priceEstimateUSD: Number(houseRow.price_estimate_usd) || 0,
      bedrooms: Number(houseRow.bedrooms) || null,
      listingType: houseRow.listing_type || null,
    });

    res.json({
      ok: true,
      promoted: promoted === true,
      house: {
        id: houseRow.id,
        title: houseRow.title || houseRow.id,
        city: houseRow.city || '',
        style: houseRow.style || '',
        priceText:
          Number(houseRow.price_estimate_usd) > 0
            ? `US$${Math.round(Number(houseRow.price_estimate_usd)).toLocaleString('en-US')}`
            : Number(houseRow.price_estimate_dop) > 0
              ? `RD$${Math.round(Number(houseRow.price_estimate_dop)).toLocaleString('en-US')}`
              : '',
        areaM2: Number(houseRow.total_area_m2) || null,
        bedrooms: Number(houseRow.bedrooms) || null,
        listingType: houseRow.listing_type || 'Venta',
      },
      buyers,
    });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-promote-house:', err);
    res.status(500).json({ ok: false, error: 'Error al promover la casa.' });
  }
});

app.post('/api/admin-send-promo', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const houseId = String(req.body?.house_id || '').trim();
    const emails: string[] = Array.isArray(req.body?.emails)
      ? req.body.emails.map((e: unknown) => String(e || '').toLowerCase().trim()).filter(isValidEmail)
      : [];
    if (!houseId) return res.status(400).json({ ok: false, error: 'house_id es requerido.' });
    if (emails.length === 0) {
      return res.status(400).json({ ok: false, error: 'Ningún email válido para enviar.' });
    }

    const { data: houseRow, error: hErr } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, price_estimate_dop, bedrooms, total_area_m2, listing_type')
      .eq('id', houseId)
      .maybeSingle();
    if (hErr) return res.status(400).json({ ok: false, error: hErr.message });
    if (!houseRow) return res.status(404).json({ ok: false, error: 'Casa no encontrada.' });

    const transporter = await getTransporter();
    if (!transporter) return res.json({ ok: true, message: 'SMTP no configurado, correo omitido.' });

    const baseUrl = resolveBaseUrl(req.headers.host);
    const priceUsd = Number(houseRow.price_estimate_usd) || 0;
    const priceDop = Number(houseRow.price_estimate_dop) || 0;

    const sent: string[] = [];
    const failed: Array<{ email: string; reason: string }> = [];
    for (const email of emails) {
      try {
        const unsubscribeUrl = `${baseUrl}/#/unsubscribe?email=${encodeURIComponent(email)}`;
        const mail = buildPromoEmail({
          toName: null,
          house: {
            id: houseRow.id,
            title: houseRow.title || 'Obra DURÁN',
            city: houseRow.city || null,
            style: houseRow.style || null,
            priceText:
              priceUsd > 0
                ? `US$${Math.round(priceUsd).toLocaleString('en-US')}`
                : priceDop > 0
                  ? `RD$${Math.round(priceDop).toLocaleString('en-US')}`
                  : 'Consultar precio',
            areaM2: Number(houseRow.total_area_m2) || null,
            bedrooms: Number(houseRow.bedrooms) || null,
            listingType: houseRow.listing_type || 'Venta',
          },
          baseUrl,
          unsubscribeUrl,
        });
        await transporter.sendMail(duranMailOptions({ to: email, subject: mail.subject, html: mail.html, text: mail.text, unsubscribeUrl }));
        sent.push(email);
      } catch (err) {
        failed.push({ email, reason: (err as Error)?.message || 'SMTP error' });
      }
    }

    res.json({ ok: true, sent, failed, total: emails.length });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-send-promo:', err);
    res.status(500).json({ ok: false, error: 'Error al enviar el correo.' });
  }
});

// ── GET /api/admin-storage ──────────────────────────────────────────
app.get('/api/admin-storage', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const usage = await getStorageUsage(supabase);
    const estimate = await runPrune(supabase, { dryRun: true, motivo: 'estimacion-panel' }).catch((e: any) => {
      console.warn('[DURAN] storage estimate:', e?.message);
      return null;
    });
    const recent = await getRecentPrunes(supabase, 10);

    return res.json({ ok: true, usage, estimate, recent });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-storage:', err);
    res.status(err?.status || 500).json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
});

// ── POST /api/admin-prune ───────────────────────────────────────────
app.post('/api/admin-prune', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const dryRun = req.body?.dry_run !== false;
    const keepMonths = Math.max(3, Math.min(24, Number(req.body?.keep_months) || 9));
    const confirm = String(req.body?.confirm || '');
    if (!dryRun && confirm !== 'CONFIRMAR') {
      return res.status(400).json({ ok: false, error: 'Debes escribir CONFIRMAR para podar de verdad.' });
    }

    const result = await runPrune(supabase, {
      keepMonths,
      dryRun,
      motivo: dryRun ? 'ensayo-admin' : `podar-admin:${authData.user.email || '?'}`,
    });

    let usage: any = null;
    try {
      usage = await getStorageUsage(supabase);
    } catch (e: any) {
      console.warn('[DURAN] admin-prune usage after:', e?.message);
    }

    return res.json({ ok: true, result, usage, actor: authData.user.email });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-prune:', err);
    res.status(err?.status || 500).json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
});

// ── POST /api/admin-ai-agent ────────────────────────────────────────
app.post('/api/admin-ai-agent', async (req: any, res: any) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const supabase = getEmailSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });
    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });
    const actor = authData.user.email || 'admin';

    if (req.body?.confirm?.tool) {
      const action = req.body.confirm;
      if (!action?.args) {
        return res.status(400).json({ ok: false, error: 'Faltan los argumentos de la acción.' });
      }
      const result = await executeConfirmedAction(supabase, actor, action);
      return res.json({ ok: result.ok, result, error: result.ok ? undefined : result.mensaje });
    }

    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ ok: false, error: 'Escribe un mensaje para el Asesor de Venta.' });
    }

    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const result = await runAgentTurn({
      supabase,
      actor,
      message,
      history: history.slice(-12),
      houseId: req.body?.houseId || null,
    });

    return res.json({ ok: true, result });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/admin-ai-agent:', err);
    res.status(err?.status || 500).json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
});

// ── ALERTAS AUTOMÁTICAS (MOTOR DE CRECIMIENTO) ────────────────────────────
// Cron diario (Vercel Cron → /api/send-alerts, 12:15) que deduce condiciones
// REALES y envía el correo de marca DURÁN correspondiente SIN aprobación
// manual y SIN branding de Supabase:
//   · quote_follow_up   → recordatorio 48 h después de cotizar una casa
//   · stock_remaining_1 → cuando una unidad en espera / con afinidad baja a 1
//   · pre_sale_alert    → la preventa de una casa expira en <48 h
// Dedupe: UNIQUE(email, kind, house_id) + marca ctx.sent=true tras enviar.
/** Card mínima para propertyCardHtml a partir de una fila de `houses`. */
function alertHouseCard(h: any): any {
  return {
    id: h.id,
    title: h.title || h.id,
    city: h.city || '',
    priceUSD: Number(h.price_estimate_usd || 0),
    bedrooms: Number(h.bedrooms || 0),
    bathrooms: Number(h.bathrooms || 0),
    totalAreaM2: Number(h.total_area_m2 || 0),
    heroImage: h.hero_image || '',
    listingType: h.listing_type || 'Venta',
    buildStatus: h.build_status || '',
  };
}

app.post('/api/send-alerts', async (req: any, res: any) => {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const transporter = await getTransporter();
  if (!transporter) return res.json({ ok: true, message: 'SMTP no configurado, alertas omitidas.' });

  const baseUrl = resolveBaseUrl(req?.headers?.host as string | undefined);
  const summary = { quote_follow_up: 0, stock_remaining_1: 0, pre_sale_alert: 0 };
  const sent: string[] = [];

  const unsubscribeUrl = (email: string) => `${baseUrl}/#/unsubscribe?email=${encodeURIComponent(email)}`;

  async function sendAlertMail(email: string, subject: string, html: string, text: string): Promise<boolean> {
    try {
      await transporter.sendMail(
        duranMailOptions({ to: email, subject, html, text, unsubscribeUrl: unsubscribeUrl(email) })
      );
      return true;
    } catch (err) {
      console.warn('[DURAN] Alerta no enviada a', email, ':', (err as Error)?.message);
      return false;
    }
  }

  // Reduce un texto plano corto a partir del build (solo para entregabilidad).
  const toText = (intro: string, ctaLabel: string, url: string) =>
    `${intro}\n\n${ctaLabel}: ${url}\n\nDURÁN Inmobiliaria · 829-853-0986`;

  const nowIso = new Date().toISOString();

  // 1) Seguimiento post-cotización (24–72 h): agendado en /api/quote 48 h antes.
  try {
    const { data: qRows } = await supabase
      .from('alert_events')
      .select('id,email,house_id,ctx')
      .eq('kind', 'quote_follow_up')
      .lte('sent_at', nowIso);
    for (const r of qRows || []) {
      if (r.ctx?.sent) continue;
      const email = String(r.email || '').toLowerCase();
      if (!email) continue;
      const title = r.ctx?.house_title || 'la propiedad que cotizaste';
      const name = r.ctx?.name || '';
      const firstName = name.trim().split(/\s+/)[0] || '';
      const url = `${baseUrl}/#/house/${r.house_id}?utm_source=email&utm_campaign=followup&utm_house=${r.house_id}`;
      const intro = firstName
        ? `Hola ${firstName}, hace un par de días cotizaste "${title}". ¿Pudiste revisar la ficha con calma? Quedé atento a tus dudas — DURÁN`
        : `Hace un par de días cotizaste "${title}". ¿Pudiste revisar la ficha con calma? Quedé atento a tus dudas — DURÁN`;
      const html = buildPersuasiveHtml({
        name: firstName || null,
        subscriberEmail: email,
        eyebrow: 'Seguimiento',
        heading: `¿Pudiste revisar ${title}?`,
        tagColor: BRAND_MID,
        aiIntro: intro,
        houses: [alertHouseCard({ id: r.house_id, title, city: '', priceUSD: 0 })],
        ctaHref: url,
        ctaLabel: 'Ver la ficha otra vez',
        unsubscribeUrl: unsubscribeUrl(email),
        baseUrl,
        campaign: 'followup',
      }).html;
      const ok = await sendAlertMail(email, `DURÁN Inmobiliaria · ¿Pudiste revisar ${title}?`, html, toText(intro, 'Ver la ficha', url));
      if (ok) {
        await supabase.from('alert_events').update({ ctx: { ...(r.ctx || {}), sent: true } }).eq('id', r.id);
        summary.quote_follow_up += 1;
        sent.push(email);
      }
    }
  } catch (err) {
    console.warn('[DURAN] alerts→quote_follow_up:', (err as Error)?.message);
  }

  // 2) Stock real: casas con available_units = 1 → aviso a quien la cotizó/
  //    espera o mostró afinidad. Solo el admin baja el stock (nunca se inventa).
  try {
    const { data: lowStock } = await supabase
      .from('houses')
      .select('id,title,city,price_estimate_usd,bedrooms,bathrooms,total_area_m2,hero_image,listing_type,build_status')
      .eq('available_units', 1);
    for (const h of lowStock || []) {
      const emails = new Set<string>();
      const { data: waitlistRows } = await supabase
        .from('property_waitlist')
        .select('email')
        .eq('house_id', h.id)
        .is('notified_at', null);
      for (const w of waitlistRows || []) emails.add(String(w.email || '').toLowerCase());
      const { data: affinityRows } = await supabase
        .from('email_subscribers')
        .select('email')
        .contains('interacted_house_ids', [h.id]);
      for (const s of affinityRows || []) emails.add(String(s.email || '').toLowerCase());

      for (const email of emails) {
        if (!email) continue;
        const { error } = await supabase.from('alert_events').upsert(
          { email, kind: 'stock_remaining_1', house_id: h.id, ctx: { house_title: h.title }, sent_at: nowIso },
          { onConflict: 'email,kind,house_id', ignoreDuplicates: true }
        );
        if (error) continue; // ya avisada antes (or contrato UNIQUE)
        const url = `${baseUrl}/#/house/${h.id}?utm_source=email&utm_campaign=stock&utm_house=${h.id}`;
        const intro = `Solo queda 1 unidad de "${h.title}" en DURÁN Inmobiliaria. Si estaba en tu lista, este es el momento de dar el paso.`;
        const html = buildPersuasiveHtml({
          name: null,
          subscriberEmail: email,
          eyebrow: 'Disponibilidad real',
          heading: `¡Solo queda 1 unidad de ${h.title}!`,
          tagColor: '#dc2626',
          aiIntro: intro,
          houses: [alertHouseCard(h)],
          ctaHref: url,
          ctaLabel: 'Ver disponibilidad',
          unsubscribeUrl: unsubscribeUrl(email),
          baseUrl,
          campaign: 'stock',
        }).html;
        const ok = await sendAlertMail(email, `DURÁN Inmobiliaria · Solo queda 1 unidad de ${h.title}`, html, toText(intro, 'Ver disponibilidad', url));
        if (ok) {
          summary.stock_remaining_1 += 1;
          sent.push(email);
          await supabase.from('property_waitlist').update({ notified_at: nowIso }).eq('house_id', h.id).eq('email', email);
        } else {
          // no fue enviado: liberamos la fila para reintentarlo mañana
          await supabase.from('alert_events').delete().eq('email', email).eq('kind', 'stock_remaining_1').eq('house_id', h.id);
        }
      }
    }
  } catch (err) {
    console.warn('[DURAN] alerts→stock:', (err as Error)?.message);
  }

  // 3) Preventa: fecha real (pre_sale_deadline) que expira en <48 h.
  try {
    const soonIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const { data: preSale } = await supabase
      .from('houses')
      .select('id,title,city,price_estimate_usd,bedrooms,bathrooms,total_area_m2,hero_image,listing_type,build_status')
      .gt('pre_sale_deadline', nowIso)
      .lte('pre_sale_deadline', soonIso);
    for (const h of preSale || []) {
      const emails = new Set<string>();
      const { data: aff } = await supabase
        .from('email_subscribers')
        .select('email')
        .contains('interacted_house_ids', [h.id]);
      for (const s of aff || []) emails.add(String(s.email || '').toLowerCase());
      for (const email of emails) {
        if (!email) continue;
        const { error } = await supabase.from('alert_events').upsert(
          { email, kind: 'pre_sale_alert', house_id: h.id, ctx: { house_title: h.title }, sent_at: nowIso },
          { onConflict: 'email,kind,house_id', ignoreDuplicates: true }
        );
        if (error) continue;
        const url = `${baseUrl}/#/house/${h.id}?utm_source=email&utm_campaign=presale&utm_house=${h.id}`;
        const intro = `El precio de preventa de "${h.title}" deja de estar disponible en menos de 48 horas. Si te interesa, es mejor no esperar.`;
        const html = buildPersuasiveHtml({
          name: null,
          subscriberEmail: email,
          eyebrow: 'Preventa',
          heading: `La preventa de ${h.title} termina pronto`,
          tagColor: BRAND_DARK,
          aiIntro: intro,
          houses: [alertHouseCard(h)],
          ctaHref: url,
          ctaLabel: 'Revisar preventa',
          unsubscribeUrl: unsubscribeUrl(email),
          baseUrl,
          campaign: 'presale',
        }).html;
        const ok = await sendAlertMail(email, `DURÁN Inmobiliaria · Preventa de ${h.title} por terminar`, html, toText(intro, 'Revisar preventa', url));
        if (ok) {
          summary.pre_sale_alert += 1;
          sent.push(email);
        } else {
          await supabase.from('alert_events').delete().eq('email', email).eq('kind', 'pre_sale_alert').eq('house_id', h.id);
        }
      }
    }
  } catch (err) {
    console.warn('[DURAN] alerts→pre_sale:', (err as Error)?.message);
  }

  res.json({ ok: true, summary, sentCount: sent.length });
});

// ── Alta demanda (tendencias sin conversión) ─────────────────────────────────
// Propiedades con mucho interés (muchas vistas) pero 0 contactos → "urgencia":
// todo el mundo las mira pero nadie ha preguntado todavía. Se envía a quienes
// tienen perfil compatible con al menos una de ellas. Límite EMAIL_DAILY_MAX.
async function handleSendTrending(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  if (!SMTP_CONFIGURED) return res.json({ ok: true, message: 'SMTP no configurado, tendencias omitidas.' });

  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });
  const transporter = await getTransporter();
  if (!transporter) return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });

  const baseUrl = resolveBaseUrl(req.headers.host);
  const todayStr = new Date().toISOString().split('T')[0];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const months = recentMonthKeys(2);

  try {
    // Interés agregado por casa (vistas vs contactos) en los últimos 2 meses
    const interestByHouse: Record<string, { views: number; contacts: number }> = {};
    try {
      const { data: rows } = await supabase
        .from('house_interest_events')
        .select('house_id, kind')
        .in('month', months);
      if (rows) {
        for (const r of rows) {
          if (!r.house_id) continue;
          const st = (interestByHouse[r.house_id] ||= { views: 0, contacts: 0 });
          if (r.kind === 'view') st.views += 1;
          else if (r.kind === 'contact') st.contacts += 1;
        }
      }
    } catch {
      return res.json({ ok: true, sent: 0, message: 'Sin tabla de interés.' });
    }

    // Catálogo + qué ya se cotizó (no promocionar algo vendido/cerrado)
    let allHousesById: Record<string, any> = {};
    const { data: allHouses } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
    if (allHouses) for (const h of allHouses) if (h?.id) allHousesById[h.id] = h;
    const quotedSet = new Set<string>();
    const { data: quotesData } = await supabase.from('quotes').select('house_id');
    if (quotesData) for (const q of quotesData) if (q.house_id) quotedSet.add(q.house_id);

    // Top tendencia: 10+ vistas, 0 contactos, no vendida
    const trending = Object.entries(interestByHouse)
      .filter(([hid, st]) => st.views >= 10 && st.contacts === 0 && allHousesById[hid] && !quotedSet.has(hid))
      .sort((a, b) => b[1].views - a[1].views)
      .slice(0, 5)
      .map(([hid]) => allHousesById[hid]);

    if (trending.length === 0) return res.json({ ok: true, sent: 0, message: 'Sin casas en tendencia hoy.' });

    const { data: todaySent } = await supabase.from('email_history').select('email').gte('sent_at', todayStr);
    const alreadySentToday = new Set((todaySent || []).map((r: any) => r.email));

    const subsData = await selectEmailSubscribersProjection(supabase, ['email', 'name', 'preferences']);

    const matchesTrending = (prefs: any, house: any): boolean => {
      if (!prefs) return true;
      if (prefs.cities?.length && !prefs.cities.includes(house.city)) return false;
      if (prefs.styles?.length && !prefs.styles.includes(house.style)) return false;
      if (prefs.priceMin != null && prefs.priceMax != null) {
        const price = Number(house.price_estimate_usd) || 0;
        if (price > 0) {
          const margin = (prefs.priceMax - prefs.priceMin) * 0.3;
          if (price < prefs.priceMin - margin || price > prefs.priceMax + margin) return false;
        }
      }
      return true;
    };

    let sentCount = 0;
    let failedCount = 0;

    for (const sub of subsData || []) {
      if (sentCount >= EMAIL_DAILY_MAX) break;
      if (alreadySentToday.has(sub.email)) continue;
      const mine = trending.filter((h) => matchesTrending(sub.preferences || {}, h));
      if (mine.length === 0) continue;

      const houses = mine.slice(0, 3).map(mapHouseProps);
      const copy = await generatePersuasiveCopy('trending', { name: sub.name, city: houses[0].city }, houses);
      const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(sub.email)}`;
      const tpl = buildPersuasiveHtml({
        name: sub.name,
        subscriberEmail: sub.email,
        eyebrow: 'Alta demanda',
        heading: 'Se están mirando mucho (y aún no preguntan)',
        tagColor: '#f97316',
        aiIntro: copy.body,
        houses,
        ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=trending`,
        ctaLabel: 'Ver estas propiedades',
        unsubscribeUrl,
        baseUrl,
        campaign: 'trending',
        conversion: emailConversionOpts(sub, houses[0]),
      });

      try {
        await transporter.sendMail(duranMailOptions({
          to: sub.email,
          subject: copy.subject,
          html: tpl.html,
          text: tpl.text,
          unsubscribeUrl,
        }));
        await supabase.from('email_history').insert({
          email: sub.email,
          house_ids: houses.map((h) => h.id),
          kind: 'trending',
          sent_at: new Date().toISOString(),
        });
        sentCount++;
      } catch (err: any) {
        console.warn(`[DURAN] Trending falló para ${sub.email}:`, err?.message);
        failedCount++;
      }
    }

    console.log(`[DURAN] Tendencias enviadas: ${sentCount} éxitos, ${failedCount} fallos.`);
    res.json({ ok: true, sent: sentCount, failed: failedCount });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/send-trending:', err);
    res.status(500).json({ ok: false, error: 'Error al procesar tendencias.' });
  }
}
app.get('/api/send-trending', handleSendTrending);
app.post('/api/send-trending', handleSendTrending);

// ── Bajó de precio ───────────────────────────────────────────────────────────
// Compara el precio actual de cada casa contra el último snapshot
// (house_price_snapshots) y avisa a los interesados de las que bajaron.
// Después actualiza el snapshot (solo se conserva el más reciente por casa).
// La primera ejecución solo crea la línea base (no envía nada).
async function handleCheckPriceDrops(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;
  const supabase = getEmailSupabaseClient();
  if (!supabase) return res.status(500).json({ ok: false, error: 'Supabase no configurado.' });

  const baseUrl = resolveBaseUrl(req.headers.host);
  const todayStr = new Date().toISOString().split('T')[0];

  try {
    const { data: houses } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, bedrooms, bathrooms, total_area_m2, hero_image, listing_type, build_status');
    if (!houses || houses.length === 0) return res.json({ ok: true, sent: 0, message: 'Sin casas.' });

    const { data: snapshots } = await supabase.from('house_price_snapshots').select('house_id, price_usd');
    const lastPrice: Record<string, number> = {};
    if (snapshots) for (const s of snapshots) if (s.house_id) lastPrice[s.house_id] = Number(s.price_usd);

    // Registrar el snapshot actual (upsert: se conserva el último por casa)
    for (const h of houses) {
      try {
        await supabase
          .from('house_price_snapshots')
          .upsert(
            { house_id: h.id, price_usd: Number(h.price_estimate_usd) || 0, captured_at: new Date().toISOString() },
            { onConflict: 'house_id' },
          );
      } catch {} // sin romper el flujo si el snapshot falla
    }

    // Casas que bajaron respecto a la última captura
    const dropped: any[] = [];
    for (const h of houses) {
      const cur = Number(h.price_estimate_usd) || 0;
      const prev = lastPrice[h.id];
      if (prev && cur > 0 && cur < prev) {
        dropped.push({ ...h, previousPrice: prev });
      }
    }
    if (dropped.length === 0) return res.json({ ok: true, sent: 0, message: 'Sin bajadas de precio.' });

    // Suscriptores interesados: los que interactuaron con la casa o con perfil afín
    const subsData = await selectEmailSubscribersProjection(
      supabase,
      ['email', 'name', 'preferences', 'visitor_id', 'interacted_house_ids'],
    );
    const { data: todaySent } = await supabase.from('email_history').select('email').gte('sent_at', todayStr);
    const alreadySentToday = new Set((todaySent || []).map((r: any) => r.email));

    let sentCount = 0;
    let failedCount = 0;
    let transporter: any = null;
    if (SMTP_CONFIGURED) transporter = await getTransporter();
    else return res.json({ ok: true, sent: 0, dropped: dropped.length, message: 'SMTP no configurado (línea base guardada).' });

    for (const sub of subsData || []) {
      if (sentCount >= EMAIL_DAILY_MAX) break;
      if (alreadySentToday.has(sub.email)) continue;
      const interactedSet = new Set(sub.interacted_house_ids || []);
      // A quien tocó la casa directamente, o cuyo perfil encaja (precio ahora dentro de rango)
      const mine = dropped.filter((d) => {
        if (interactedSet.has(d.id)) return true;
        const prefs = sub.preferences || {};
        if (prefs.cities?.length && !prefs.cities.includes(d.city)) return false;
        if (prefs.priceMin != null && prefs.priceMax != null) {
          const cur = Number(d.price_estimate_usd) || 0;
          if (cur > 0 && (cur < prefs.priceMin || cur > prefs.priceMax)) return false;
        }
        return true;
      });
      if (mine.length === 0) continue;

      const houses = mine.slice(0, 3).map((d: any) => ({ ...mapHouseProps(d), previousPrice: d.previousPrice }));
      const copy = await generatePersuasiveCopy('pricedrop', { name: sub.name, city: houses[0].city }, houses);
      const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(sub.email)}`;
      const tpl = buildPersuasiveHtml({
        name: sub.name,
        subscriberEmail: sub.email,
        eyebrow: 'Precio reducido',
        heading: 'Estas propiedades bajaron de precio',
        tagColor: '#16a34a',
        aiIntro: copy.body,
        houses,
        ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=pricedrop`,
        ctaLabel: 'Ver las que bajaron',
        unsubscribeUrl,
        baseUrl,
        campaign: 'pricedrop',
        conversion: emailConversionOpts(sub, houses[0]),
      });

      try {
        await transporter.sendMail(duranMailOptions({
          to: sub.email,
          subject: copy.subject,
          html: tpl.html,
          text: tpl.text,
          unsubscribeUrl,
        }));
        await supabase.from('email_history').insert({
          email: sub.email,
          house_ids: houses.map((h) => h.id),
          kind: 'pricedrop',
          sent_at: new Date().toISOString(),
        });
        sentCount++;
      } catch (err: any) {
        console.warn(`[DURAN] PriceDrop falló para ${sub.email}:`, err?.message);
        failedCount++;
      }
    }

    console.log(`[DURAN] Bajadas de precio: ${dropped.length} casas, ${sentCount} envíos, ${failedCount} fallos.`);
    res.json({ ok: true, sent: sentCount, failed: failedCount, dropped: dropped.length });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/check-price-drops:', err);
    res.status(500).json({ ok: false, error: 'Error al procesar bajadas de precio.' });
  }
}
app.get('/api/check-price-drops', handleCheckPriceDrops);
app.post('/api/check-price-drops', handleCheckPriceDrops);

// ─── Vectorización: genera embeddings de propiedades (pgvector + Gemini) ──
// POST /api/embed-houses — Protegido con EMAIL_CRON_SECRET.
// Body: { houseId?: string }  → si houseId, embedde solo esa casa.
// Sin body o sin houseId → embedde todas las casas sin embedding (batch).
async function handleEmbedHouses(req: any, res: any) {
  if (!requireCronAuth(req, res)) return;

  try {
    const { houseId } = req.body || {};

    if (houseId && typeof houseId === 'string') {
      // Embedder una casa específica
      const ok = await embedHouse(houseId);
      return res.json({
        ok,
        message: ok
          ? `Casa ${houseId} vectorizada correctamente.`
          : `No se pudo vectorizar la casa ${houseId} (verifica que exista y tenga descripción).`,
      });
    }

    // Batch: embedder todas las casas sin embedding
    const result = await embedAllMissing();
    return res.json({
      ok: true,
      ...result,
      message: `Batch completado: ${result.embedded} embedding(s) generado(s), ${result.failed} fallo(s) de ${result.total} pendiente(s).`,
    });
  } catch (err: any) {
    console.error('[DURAN] Error en /api/embed-houses:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Error al vectorizar.' });
  }
}
app.get('/api/embed-houses', handleEmbedHouses);
app.post('/api/embed-houses', handleEmbedHouses);

// Start Express + Vite dev server or static server
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    // Mount Vite middleware AFTER API routes so /api/* is handled by Express
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Servidor DURÁN Inmobiliaria corriendo en http://0.0.0.0:${PORT}`);
  });
}

// En Vercel este módulo lo importa api/[...path].ts. Arrancar un listener ahí
// dejaría la Function colgada; Vercel invoca directamente la app de Express.
if (!process.env.VERCEL) {
  void startServer();
}
