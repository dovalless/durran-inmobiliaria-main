/**
 * lib/intent.ts — MOTOR CENTRALIZADO DE CONVERSIÓN de DURÁN.
 *
 * Es la ÚNICA fuente de verdad de las reglas de scoring/etapas del motor
 * avanzado de conversión. Lo usan:
 *   - api/ai-search.ts   → perfil en tiempo real del visitante (chat)
 *   - server.ts          → cron sync-subscriber-profiles, emails, lead-alert
 *
 * Notas clave:
 *   - FUNCIONES PURAS salvo getConversionInsights() (que sí consulta la BD).
 *   - ADITIVO y a prueba de fallos: si algo falta, devuelve perfil vacío.
 *   - El botón/CTA lo controla la aplicación (determinista); aquí solo se
 *     calcula cuál es la mejor PRÓXIMA ACCIÓN para ese visitante.
 *   - NUNCA se inventa urgencia/disponibilidad: esas variantes solo las marca
 *     el caller cuando hay un motivo real (bajada de precio / entrega).
 */

// ────────────────────────────────────────────────────────────────────────
// Tipos públicos
// ────────────────────────────────────────────────────────────────────────

export type IntentLevel = 'cold' | 'warm' | 'hot' | 'very_hot';
export type Readiness = 'LOW' | 'MEDIUM' | 'HIGH' | 'READY';
export type BehaviorStage =
  | 'discovering'
  | 'comparing'
  | 'evaluating'
  | 'ready_to_contact'
  | 'conversion_ready';

export const NEXT_BEST_ACTIONS = [
  'WHATSAPP_QUOTE',
  'WHATSAPP_VISIT',
  'SHOW_SIMILAR_HOUSES',
  'ASK_BUDGET',
  'ASK_LOCATION',
  'CONTINUE_DISCOVERY',
] as const;
export type NextBestAction = (typeof NEXT_BEST_ACTIONS)[number];

export const CTA_VARIANTS = ['PERSONALIZED', 'QUOTE_FIRST', 'VISIT_FIRST', 'URGENCY', 'AVAILABILITY'] as const;
export type CtaVariant = (typeof CTA_VARIANTS)[number];

export type NormalizedKind =
  | 'view'
  | 'favorite'
  | 'contact'
  | 'whatsapp'
  | 'quote'
  | 'visit'
  | 'price_ask'
  | 'financing_ask'
  | 'compare'
  | 'email_return';

export interface NormalizedEvent {
  houseId: string | null;
  kind: NormalizedKind;
  /** Antigüedad en días (0 = hoy). Determina el decay. */
  daysSince: number;
  /** Peso base de la señal (SIGNAL_WEIGHTS). */
  weight: number;
  /** Mismo acto físico visto desde dos fuentes (p. ej. contacto + whatsapp). */
  dedupeKey?: string;
}

export interface ProfileInput {
  /** Eventos ya fusionados y deduplicados (ver mergeAndDedupe). */
  events: NormalizedEvent[];
  /** Segundos de ficha por casa. */
  timeByHouse: Record<string, number>;
  cities: string[];
  styles: string[];
  bedrooms?: number | null;
  budget?: { min?: number | null; max?: number | null; mid?: number | null };
  /** ISO de la última actividad. */
  lastActivityAt?: string | null;
}

export interface VisitorProfile {
  vistas: number;
  casasVistas: number;
  favoritos: number;
  contactos: number;
  whatsappContacts: number;
  comparaciones: number;
  priceAsks: number;
  financingAsks: number;
  visitRequests: number;
  emailReturns: number;
  distinctHouseIds: string[];
  timeByHouse: Record<string, number>;
  ciudades: string[];
  estilos: string[];
  dormitorios?: number | null;
  presupuesto?: { min?: number | null; max?: number | null; mid?: number | null };
  casaDestacada?: { id: string; dwellSec: number; affinity: number };
  engagementScore: number;
  purchaseIntentScore: number;
  recentIntent: number;
  purchaseIntentLevel: IntentLevel;
  conversionReadiness: Readiness;
  behaviorStage: BehaviorStage;
  nextBestAction: NextBestAction;
  preferredAction: 'quote' | 'visit' | 'combined' | 'ask_budget' | 'ask_location' | 'browse';
  daysSinceLastActivity: number | null;
  lastActivityAt?: string | null;
  houseAffinity: Record<string, number>;
}

// ────────────────────────────────────────────────────────────────────────
// Reglas centralizadas: pesos y caps (punto ÚNICO de ajuste)
// ────────────────────────────────────────────────────────────────────────

export const SIGNAL_WEIGHTS = {
  view: { w: 1, cap: 6 },
  favorite: { w: 2, cap: 6 },
  contact: { w: 4, cap: 8 },
  whatsapp: { w: 10, cap: 10 },
  quote: { w: 4, cap: 8 },
  visit: { w: 8, cap: 8 },
  price_ask: { w: 4, cap: 8 },
  financing_ask: { w: 5, cap: 5 },
  compare: { w: 2, cap: 4 },
  email_return: { w: 3, cap: 3 },
  /** Volver a la misma casa (vistas ≥2): +3 una vez por casa, tope global +3. */
  repeat_return: { w: 3, cap: 3 },
  /** Múltiples casas distintas: +2 si ≥3, +4 si ≥6. */
  multi_interaction: { w: 2, cap: 4 },
} as const;

export const DWELL_THRESHOLD_60 = 60; // +2 por casa con ≥60s
export const DWELL_THRESHOLD_120 = 120; // +3 (sustituye al de 60)
export const DWELL_ENGAGED_SEG = 60; // "vista comprometida" para engagement/readiness
export const AFFINITY_DISCARD_MIN_VIEWS = 2; // descarte solo si se repite ≥2 veces
export const AFFINITY_DISCARD_MAX_DWELL = 10; // y con <10s
const DECAY_HALF_DAYS = 30;

/** Decay exponencial: eventos recientes pesan más. */
export function applyRecency(raw: number, daysSince: number): number {
  if (!Number.isFinite(daysSince) || daysSince <= 0) return raw;
  return raw * Math.exp(-daysSince / DECAY_HALF_DAYS);
}

/** Clasificación de intención. */
export function classifyIntent(score: number): { level: IntentLevel; label: string } {
  if (score >= 35) return { level: 'very_hot', label: 'MUY ALTA' };
  if (score >= 20) return { level: 'hot', label: 'ALTA' };
  if (score >= 10) return { level: 'warm', label: 'MEDIA' };
  return { level: 'cold', label: 'BAJA' };
}

/** Hash determinista (no criptográfico) para A/B estable por visitante+casa. */
export function stableHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Elige la variante de CTA. NUNCA inventa urgencia/disponibilidad: esas solo
 * se activan si el caller pasa razones REALES (bajada de precio / entrega).
 */
export function pickCtaVariant(opts: {
  visitorId: string;
  houseId: string;
  priceDropped?: boolean;
  availableNow?: boolean;
}): CtaVariant {
  if (opts.priceDropped) return 'URGENCY';
  if (opts.availableNow) return 'AVAILABILITY';
  const pool: CtaVariant[] = ['PERSONALIZED', 'QUOTE_FIRST', 'VISIT_FIRST'];
  return pool[stableHash(`${opts.visitorId}:${opts.houseId}`) % pool.length];
}

// ────────────────────────────────────────────────────────────────────────
// Fusionar / deduplicar filas de la BD → eventos normalizados
// ────────────────────────────────────────────────────────────────────────

function daysBetweenMs(nowMs: number, atMs: number): number {
  return Math.max(0, Math.floor((nowMs - atMs) / 86_400_000));
}

/** Convierte una fecha (ISO o mes 'YYYY-MM') a timestamp; fallback = ayer. */
function toTs(nowMs: number, date?: string | null): number | null {
  if (!date) return null;
  const iso = date.includes('T');
  if (iso) {
    const t = Date.parse(date);
    return Number.isFinite(t) ? t : null;
  }
  // 'YYYY-MM' → fin de mes (mercado recency aproximada de filas sin timestamp)
  const [y, m] = date.split('-').map((x) => Number(x));
  if (!y || !m) return null;
  return new Date(Date.UTC(y, m, 0, 23, 59, 59)).getTime();
}

export function mergeAndDedupe(opts: {
  interestRows: Array<{ house_id: string; kind: string; created_at?: string | null; month?: string | null }>;
  conversionRows: Array<{ house_id: string | null; event_type: string; created_at?: string | null; month?: string | null }>;
  aiRows: Array<{ kind: string; query?: string | null; budget_usd?: number | null; area_m2?: number | null; created_at?: string | null; month?: string | null; house_ids?: string[] | null }>;
  dwellRows: Array<{ house_id: string; dwell_sec: number; created_at?: string | null; updated_at?: string | null }>;
  nowMs?: number;
}): {
  events: NormalizedEvent[];
  timeByHouse: Record<string, number>;
  lastActivityMs: number | null;
  cities: string[];
  styles: string[];
  bedrooms?: number | null;
  budget?: { min?: number | null; max?: number | null; mid?: number | null };
} {
  const nowMs = opts.nowMs ?? Date.now();
  const events: NormalizedEvent[] = [];
  const push = (e: NormalizedEvent) => events.push(e);

  // --- house_interest_events: view / favorite / contact -------------------
  // El contacto global se añade luego con el dedupe contra whatsapp/quote.
  const contactKeys = new Set<string>(); // dedupeKey por casa+mes
  const contactCount = new Map<string, number>();
  for (const c of opts.conversionRows) {
    if (c.event_type === 'WHATSAPP_CONTACT' || c.event_type === 'QUOTE_REQUEST') {
      const key = `${c.house_id ?? ''}::${(c.month ?? monthOf(c.created_at, nowMs))}`;
      contactKeys.add(key);
    }
  }

  for (const r of opts.interestRows) {
    const d = daysBetweenMs(nowMs, toTs(nowMs, r.created_at) ?? nowMs);
    if (r.kind === 'view') {
      push({ houseId: r.house_id, kind: 'view', daysSince: d, weight: SIGNAL_WEIGHTS.view.w });
    } else if (r.kind === 'favorite') {
      push({ houseId: r.house_id, kind: 'favorite', daysSince: d, weight: SIGNAL_WEIGHTS.favorite.w });
    } else if (r.kind === 'contact') {
      const key = `${r.house_id}::${r.month ?? monthOf(r.created_at, nowMs)}`;
      // Dedupe: si ese mismo acto ya llegó como WHATSAPP_CONTACT/QUOTE_REQUEST
      // (más informativo, mayor peso), no se suma el contacto base aparte.
      if (contactKeys.has(key)) continue;
      const c = (contactCount.get(r.house_id) ?? 0) + 1;
      contactCount.set(r.house_id, c);
      push({ houseId: r.house_id, kind: 'contact', daysSince: d, weight: SIGNAL_WEIGHTS.contact.w, dedupeKey: key });
    }
  }

  // --- conversion_events: whatsapp / quote / visit -------------------------
  for (const c of opts.conversionRows) {
    if (c.event_type === 'CTA_IMPRESSION' || c.event_type === 'CTA_CLICK') continue; // solo atribución (+0)
    const d = daysBetweenMs(nowMs, toTs(nowMs, c.created_at) ?? nowMs);
    if (c.event_type === 'WHATSAPP_CONTACT') {
      push({ houseId: c.house_id, kind: 'whatsapp', daysSince: d, weight: SIGNAL_WEIGHTS.whatsapp.w });
    } else if (c.event_type === 'QUOTE_REQUEST') {
      push({ houseId: c.house_id, kind: 'quote', daysSince: d, weight: SIGNAL_WEIGHTS.quote.w });
    } else if (c.event_type === 'VISIT_REQUEST') {
      push({ houseId: c.house_id, kind: 'visit', daysSince: d, weight: SIGNAL_WEIGHTS.visit.w });
    } else if (c.event_type === 'EMAIL_RETURN') {
      push({ houseId: c.house_id, kind: 'email_return', daysSince: d, weight: SIGNAL_WEIGHTS.email_return.w });
    }
  }

  // --- ai_interests: compare + preguntas (precio/financiamiento/visita) ----
  for (const r of opts.aiRows) {
    const d = daysBetweenMs(nowMs, toTs(nowMs, r.created_at) ?? nowMs);
    if (r.kind === 'compare') {
      push({ houseId: null, kind: 'compare', daysSince: d, weight: SIGNAL_WEIGHTS.compare.w });
    } else if (r.kind === 'chat' && r.query) {
      const q = r.query.toLowerCase();
      if (/(financi|cr[ée]dito|cuota|plazo de pago|financia)/.test(q)) {
        push({ houseId: null, kind: 'financing_ask', daysSince: d, weight: SIGNAL_WEIGHTS.financing_ask.w, dedupeKey: `fin:${r.created_at ?? d}` });
      }
      if (/(visita|ver la casa|conocer la obra|agendar|presenci)/.test(q)) {
        push({ houseId: null, kind: 'visit', daysSince: d, weight: SIGNAL_WEIGHTS.visit.w, dedupeKey: `visit:${r.created_at ?? d}` });
      }
      if (/(precio|precios|cu[áa]nto cuesta|costo|disponibil|entrega inmediata|listo)/.test(q)) {
        push({ houseId: null, kind: 'price_ask', daysSince: d, weight: SIGNAL_WEIGHTS.price_ask.w });
      }
    }
  }

  // --- email return (atribución utm, evento EMAIL_RETURN en conversion_events)

  // Simplificación de dedupes por clave en ai (mismo acto detectado 2 veces)
  const seen = new Set<string>();
  const deduped = events.filter((e) => {
    if (!e.dedupeKey) return true;
    if (seen.has(e.dedupeKey)) return false;
    seen.add(e.dedupeKey);
    return true;
  });

  // --- dwell: seconds por casa + last activity ---------------------------
  const timeByHouse: Record<string, number> = {};
  let lastActivityMs: number | null = null;
  for (const r of opts.dwellRows) {
    timeByHouse[r.house_id] = (timeByHouse[r.house_id] ?? 0) + r.dwell_sec;
    const t = toTs(nowMs, r.updated_at ?? r.created_at);
    if (t && (!lastActivityMs || t > lastActivityMs)) lastActivityMs = t;
  }
  for (const r of opts.interestRows) {
    const t = toTs(nowMs, r.created_at);
    if (t && (!lastActivityMs || t > lastActivityMs)) lastActivityMs = t;
  }
  for (const c of opts.conversionRows) {
    const t = toTs(nowMs, c.created_at);
    if (t && (!lastActivityMs || t > lastActivityMs)) lastActivityMs = t;
  }

  return {
    events: deduped,
    timeByHouse,
    lastActivityMs,
    cities: [],
    styles: [],
    bedrooms: null,
    budget: undefined,
  };
}

function monthOf(date: string | null | undefined, nowMs: number): string {
  if (!date) return new Date(nowMs).toISOString().slice(0, 7);
  return date.slice(0, 7);
}

// ────────────────────────────────────────────────────────────────────────
// Cálculo de puntuaciones
// ────────────────────────────────────────────────────────────────────────

export function computeIntent(events: NormalizedEvent[]): { raw: number; recent: number } {
  // Conteos por señal (los caps se aplican al agregado, no por evento)
  let views = 0,
    favorites = 0,
    contacts = 0,
    whatsapps = 0,
    quotes = 0,
    visits = 0,
    priceAsks = 0,
    financingAsks = 0,
    compares = 0,
    emailReturns = 0;

  // Para el decay: guardamos cuánto de cada señal está dentro de X días
  const perSignal: Record<string, number> = {};

  const add = (kind: string, w: number, daysSince: number) => {
    perSignal[kind] = (perSignal[kind] ?? 0) + w;
    perSignal[`${kind}:recent`] = (perSignal[`${kind}:recent`] ?? 0) + applyRecency(w, daysSince);
  };

  for (const e of events) {
    if (e.kind === 'view') {
      views++;
      add('view', e.weight, e.daysSince);
    } else if (e.kind === 'favorite') {
      favorites++;
      add('favorite', e.weight, e.daysSince);
    } else if (e.kind === 'contact') {
      contacts++;
      add('contact', e.weight, e.daysSince);
    } else if (e.kind === 'whatsapp') {
      whatsapps++;
      add('whatsapp', e.weight, e.daysSince);
    } else if (e.kind === 'quote') {
      quotes++;
      add('quote', e.weight, e.daysSince);
    } else if (e.kind === 'visit') {
      visits++;
      add('visit', e.weight, e.daysSince);
    } else if (e.kind === 'price_ask') {
      priceAsks++;
      add('price_ask', e.weight, e.daysSince);
    } else if (e.kind === 'financing_ask') {
      financingAsks++;
      add('financing_ask', e.weight, e.daysSince);
    } else if (e.kind === 'compare') {
      compares++;
      add('compare', e.weight, e.daysSince);
    } else if (e.kind === 'email_return') {
      emailReturns++;
      add('email_return', e.weight, e.daysSince);
    }
  }

  const cap = (kind: string, max: number) => Math.min(perSignal[kind] ?? 0, max);
  const raw =
    cap('view', SIGNAL_WEIGHTS.view.cap) +
    cap('favorite', SIGNAL_WEIGHTS.favorite.cap) +
    cap('contact', SIGNAL_WEIGHTS.contact.cap) +
    cap('quote', SIGNAL_WEIGHTS.quote.cap) +
    cap('visit', SIGNAL_WEIGHTS.visit.cap) +
    cap('whatsapp', SIGNAL_WEIGHTS.whatsapp.cap) +
    cap('price_ask', SIGNAL_WEIGHTS.price_ask.cap) +
    cap('financing_ask', SIGNAL_WEIGHTS.financing_ask.cap) +
    cap('compare', SIGNAL_WEIGHTS.compare.cap) +
    cap('email_return', SIGNAL_WEIGHTS.email_return.cap);

  const recent =
    cap('view:recent', SIGNAL_WEIGHTS.view.cap) +
    cap('favorite:recent', SIGNAL_WEIGHTS.favorite.cap) +
    cap('contact:recent', SIGNAL_WEIGHTS.contact.cap) +
    cap('quote:recent', SIGNAL_WEIGHTS.quote.cap) +
    cap('visit:recent', SIGNAL_WEIGHTS.visit.cap) +
    cap('whatsapp:recent', SIGNAL_WEIGHTS.whatsapp.cap) +
    cap('price_ask:recent', SIGNAL_WEIGHTS.price_ask.cap) +
    cap('financing_ask:recent', SIGNAL_WEIGHTS.financing_ask.cap) +
    cap('compare:recent', SIGNAL_WEIGHTS.compare.cap) +
    cap('email_return:recent', SIGNAL_WEIGHTS.email_return.cap);

  return { raw, recent };
}

/** Engagement (muñeco actual): views + favorites*2 + contacts*4 (+ engaged dwell). */
export function computeEngagement(events: NormalizedEvent[], timeByHouse: Record<string, number>): number {
  let views = 0,
    favorites = 0,
    contacts = 0,
    whatsapps = 0,
    quotes = 0;
  for (const e of events) {
    if (e.kind === 'view') views++;
    else if (e.kind === 'favorite') favorites++;
    else if (e.kind === 'contact') contacts++;
    else if (e.kind === 'whatsapp') whatsapps++;
    else if (e.kind === 'quote') quotes++;
  }
  const engaged = Object.values(timeByHouse).filter((s) => s >= DWELL_ENGAGED_SEG).length;
  return views * 1 + favorites * 2 + (contacts + whatsapps + quotes) * 4 + engaged * 2;
}

/** Afinidad 0–100 por casa + penalización por descartes repetidos (≥2). */
export function houseAffinity(opts: {
  viewsByHouse: Map<string, number>;
  favByHouse: Map<string, number>;
  contactByHouse: Map<string, number>;
  dwellByHouse: Record<string, number>;
}): { affinity: Record<string, number>; topId?: string } {
  const { viewsByHouse, favByHouse, contactByHouse, dwellByHouse } = opts;
  const ids = new Set<string>([...viewsByHouse.keys(), ...Object.keys(dwellByHouse)]);
  const affinity: Record<string, number> = {};

  for (const id of ids) {
    const views = viewsByHouse.get(id) ?? 0;
    const fav = favByHouse.get(id) ?? 0;
    const ctc = contactByHouse.get(id) ?? 0;
    const dwell = dwellByHouse[id] ?? 0;
    // "Descarte": volvió (≥2 vistas) pero con dwell mínima y sin favorito/contacto.
    const discarded =
      views >= AFFINITY_DISCARD_MIN_VIEWS && dwell < AFFINITY_DISCARD_MAX_DWELL && fav === 0 && ctc === 0;
    let a = views * 10 + Math.floor(dwell / 30) * 2 + fav * 30 + ctc * 45;
    if (discarded) a -= 15;
    affinity[id] = Math.max(0, Math.min(100, a));
  }

  let topId: string | undefined;
  let top = -1;
  for (const id of Object.keys(affinity)) {
    if (affinity[id] > top) {
      top = affinity[id];
      topId = id;
    }
  }
  return { affinity, topId };
}

/** Etapa del embudo (behavior sequence). High-first. */
export function behaviorStage(opts: {
  intent: number;
  casasVistas: number;
  favoritos: number;
  contactos: number;
  whatsapps: number;
  visitRequests: number;
  comparaciones: number;
  maxDwell: number;
}): BehaviorStage {
  const { intent, casasVistas, favoritos, contactos, whatsapps, visitRequests, comparaciones, maxDwell } = opts;
  if (intent >= 35 || visitRequests > 0 || whatsapps > 0) return 'conversion_ready';
  if (contactos > 0 || intent >= 20 || (favoritos > 0 && maxDwell >= DWELL_ENGAGED_SEG)) return 'ready_to_contact';
  if (casasVistas >= 3 || maxDwell >= DWELL_ENGAGED_SEG || favoritos > 0) return 'evaluating';
  if (casasVistas >= 2 || comparaciones > 0) return 'comparing';
  return 'discovering';
}

/** Listo para comprar: LOW | MEDIUM | HIGH | READY. */
export function conversionReadiness(opts: {
  intent: number;
  visitRequests: number;
  whatsapps: number;
  favoritos: number;
  maxDwell: number;
}): Readiness {
  const { intent, visitRequests, whatsapps, favoritos, maxDwell } = opts;
  if (intent >= 35 || visitRequests > 0 || whatsapps > 0) return 'READY';
  if (intent >= 20 || (favoritos > 0 && maxDwell >= DWELL_ENGAGED_SEG)) return 'HIGH';
  if (intent >= 10) return 'MEDIUM';
  return 'LOW';
}

/** Mejor próxima acción (determinista, para el CTA del frontend). */
export function getNextBestAction(opts: {
  intent: number;
  priceAsks: number;
  visitRequests: number;
  favoritos: number;
  casasVistas: number;
  dominante: boolean;
  maxDwell: number;
  tienePresupuesto: boolean;
  tieneZona: boolean;
}): NextBestAction {
  const { intent, priceAsks, visitRequests, favoritos, casasVistas, dominante, maxDwell, tienePresupuesto, tieneZona } = opts;
  if (intent >= 20 && dominante && maxDwell >= DWELL_ENGAGED_SEG) return 'WHATSAPP_VISIT';
  if (priceAsks > 0 || intent >= 20 && visitRequests > 0) return 'WHATSAPP_QUOTE';
  if (intent >= 20 && !dominante) return 'SHOW_SIMILAR_HOUSES';
  if ((intent >= 10 || casasVistas >= 2) && !tienePresupuesto) return 'ASK_BUDGET';
  if (favoritos > 0 && casasVistas >= 2 && !tieneZona) return 'ASK_LOCATION';
  return 'CONTINUE_DISCOVERY';
}

// ────────────────────────────────────────────────────────────────────────
// Perfil completo del visitante
// ────────────────────────────────────────────────────────────────────────

export function computeVisitorProfile(input: ProfileInput): VisitorProfile {
  const { events, timeByHouse, cities, styles, bedrooms, budget, lastActivityAt } = input;

  const counts = { views: 0, favorites: 0, contacts: 0, whatsapps: 0, quotes: 0, visits: 0, priceAsks: 0, financingAsks: 0, compares: 0, emailReturns: 0 };
  const viewsByHouse = new Map<string, number>();
  const favByHouse = new Map<string, number>();
  const contactByHouse = new Map<string, number>();
  const distinct = new Set<string>();
  const dwellByHouse = { ...timeByHouse };

  for (const e of events) {
    if (e.houseId) {
      distinct.add(e.houseId);
      if (e.kind === 'view') viewsByHouse.set(e.houseId, (viewsByHouse.get(e.houseId) ?? 0) + 1);
      if (e.kind === 'favorite') favByHouse.set(e.houseId, (favByHouse.get(e.houseId) ?? 0) + 1);
      if (e.kind === 'contact') contactByHouse.set(e.houseId, (contactByHouse.get(e.houseId) ?? 0) + 1);
    }
    if (e.kind === 'view') counts.views++;
    else if (e.kind === 'favorite') counts.favorites++;
    else if (e.kind === 'contact') counts.contacts++;
    else if (e.kind === 'whatsapp') counts.whatsapps++;
    else if (e.kind === 'quote') counts.quotes++;
    else if (e.kind === 'visit') counts.visits++;
    else if (e.kind === 'price_ask') counts.priceAsks++;
    else if (e.kind === 'financing_ask') counts.financingAsks++;
    else if (e.kind === 'compare') counts.compares++;
    else if (e.kind === 'email_return') counts.emailReturns++;
  }

  const { raw, recent } = computeIntent(events);
  const maxDwell = Object.values(dwellByHouse).reduce((m, s) => Math.max(m, s), 0);
  const stageInput = {
    casasVistas: distinct.size,
    favoritos: counts.favorites,
    contactos: counts.contacts,
    whatsapps: counts.whatsapps,
    visitRequests: counts.visits,
    comparaciones: counts.compares,
    maxDwell,
    intent: raw,
  };
  const stage = behaviorStage(stageInput);
  const readiness = conversionReadiness({ ...stageInput });
  const { level, label } = classifyIntent(raw);

  const casaAffinity = houseAffinity({ viewsByHouse, favByHouse, contactByHouse, dwellByHouse });
  const topAff = casaAffinity.topId ? casaAffinity.affinity[casaAffinity.topId] : 0;
  const sortedAff = Object.entries(casaAffinity.affinity).sort((a, b) => b[1] - a[1]);
  const secondAff = sortedAff.length >= 2 ? sortedAff[1][1] : -1;
  const dominante = !!casaAffinity.topId && (secondAff < 20 || topAff >= secondAff * 2);

  const casaDestacada = casaAffinity.topId
    ? { id: casaAffinity.topId, dwellSec: dwellByHouse[casaAffinity.topId] ?? 0, affinity: topAff }
    : undefined;

  const nextBestAction = getNextBestAction({
    intent: raw,
    priceAsks: counts.priceAsks,
    visitRequests: counts.visits,
    favoritos: counts.favorites,
    casasVistas: distinct.size,
    dominante,
    maxDwell,
    tienePresupuesto: !!(budget?.min || budget?.max || budget?.mid),
    tieneZona: cities.length > 0,
  });

  const preferredAction: VisitorProfile['preferredAction'] =
    nextBestAction === 'WHATSAPP_VISIT'
      ? 'visit'
      : nextBestAction === 'WHATSAPP_QUOTE'
        ? 'quote'
        : nextBestAction === 'SHOW_SIMILAR_HOUSES'
          ? 'browse'
          : nextBestAction === 'ASK_BUDGET'
            ? 'ask_budget'
            : nextBestAction === 'ASK_LOCATION'
              ? 'ask_location'
              : 'browse';

  const daysSinceLastActivity = lastActivityAt
    ? Math.max(0, Math.floor((Date.now() - new Date(lastActivityAt).getTime()) / 86_400_000))
    : null;

  return {
    vistas: counts.views,
    casasVistas: distinct.size,
    favoritos: counts.favorites,
    contactos: counts.contacts,
    whatsappContacts: counts.whatsapps,
    comparaciones: counts.compares,
    priceAsks: counts.priceAsks,
    financingAsks: counts.financingAsks,
    visitRequests: counts.visits,
    emailReturns: counts.emailReturns,
    distinctHouseIds: [...distinct],
    timeByHouse,
    ciudades: cities,
    estilos: styles,
    dormitorios: bedrooms ?? null,
    presupuesto: budget ?? undefined,
    casaDestacada,
    engagementScore: computeEngagement(events, timeByHouse),
    purchaseIntentScore: raw,
    recentIntent: Math.round(recent * 10) / 10,
    purchaseIntentLevel: level,
    conversionReadiness: readiness,
    behaviorStage: stage,
    nextBestAction,
    preferredAction,
    daysSinceLastActivity,
    lastActivityAt: lastActivityAt ?? null,
    houseAffinity: casaAffinity.affinity,
  };
}

// ────────────────────────────────────────────────────────────────────────
// Insights (estadísticas propias de conversión; sin ML por ahora)
// ────────────────────────────────────────────────────────────────────────

export async function getConversionInsights(
  client: any,
  opts: { days?: number } = {}
): Promise<Record<string, unknown>> {
  const days = opts.days ?? 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const empty = (): Record<string, unknown> => ({
    ok: false,
    reason: 'sin datos de conversion_events aún',
    days,
  });

  try {
    const { data: rows } = await client
      .from('conversion_events')
      .select('house_id, event_type, cta_variant, source, ctx, created_at')
      .gte('created_at', since);

    if (!Array.isArray(rows) || rows.length === 0) return empty();

    const count = (fn: (r: any) => boolean) => rows.filter(fn).length;
    const impressions = count((r) => r.event_type === 'CTA_IMPRESSION');
    const clicks = count((r) => r.event_type === 'CTA_CLICK');
    const whatsappContacts = count((r) => r.event_type === 'WHATSAPP_CONTACT');
    const quoteRequests = count((r) => r.event_type === 'QUOTE_REQUEST');
    const visits = count((r) => r.event_type === 'VISIT_REQUEST');

    // Por variante
    const byVariant: Record<string, { impressions: number; clicks: number; events: number }> = {};
    for (const r of rows) {
      const v = r.cta_variant || 'NONE';
      byVariant[v] = byVariant[v] ?? { impressions: 0, clicks: 0, events: 0 };
      byVariant[v].events++;
      if (r.event_type === 'CTA_IMPRESSION') byVariant[v].impressions++;
      if (r.event_type === 'CTA_CLICK') byVariant[v].clicks++;
    }

    // Por propiedad
    const byHouse: Record<string, { total: number; whatsapp: number; quote: number }> = {};
    for (const r of rows) {
      if (!r.house_id) continue;
      byHouse[r.house_id] = byHouse[r.house_id] ?? { total: 0, whatsapp: 0, quote: 0 };
      byHouse[r.house_id].total++;
      if (r.event_type === 'WHATSAPP_CONTACT') byHouse[r.house_id].whatsapp++;
      if (r.event_type === 'QUOTE_REQUEST') byHouse[r.house_id].quote++;
    }

    // Por fuente
    const bySource: Record<string, number> = {};
    for (const r of rows) {
      const s = r.source || 'unknown';
      bySource[s] = (bySource[s] ?? 0) + 1;
    }

    return {
      ok: true,
      days,
      totalEvents: rows.length,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : 0,
      whatsapp: whatsappContacts,
      quoteRequests,
      visitRequests: visits,
      byVariant,
      byHouse,
      bySource,
    };
  } catch (err) {
    return { ok: false, reason: String((err as Error)?.message ?? err), days };
  }
}