/**
 * lib/bandit.ts — APRENDIZAJE DEL CTA (Capa 1 del motor de conversión).
 *
 * Reemplaza el A/B determinista (hash visitante+casa) por un **multi-armed
 * bandit con Thompson sampling** cuando hay datos reales suficientes:
 * el sistema observa qué variante de botón consigue que la gente abra
 * WhatsApp y empieza a mostrar más la ganadora, dejando siempre un piso de
 * exploración para que las demás puedan mejorar.
 *
 * REGLAS CLAVE (centralizadas aquí):
 *   - Parte el bandit SOLO entre las variantes honestas:
 *     PERSONALIZED | QUOTE_FIRST | VISIT_FIRST.
 *   - URGENCY / AVAILABILITY NUNCA pasan por el bandit: solo se activan con
 *     una razón REAL (bajada de precio / entrega inmediata) en el caller.
 *   - Éxito = WHATSAPP_CONTACT con esa cta_variant (el visitante abrió
 *     WhatsApp preguntando por la obra). NO se asume que eso sea una visita:
 *     es el paso visitante→WhatsApp, el objetivo del funel.
 *   - Hasta que cada brazo tenga >= BANDIT_MIN_IMPRESSIONS impresiones, se
 *     usa el fallback (hash determinista): el bandit solo aprende con datos.
 *
 * Todas las funciones "puras" reciben sus datos por parámetro (testables sin
 * I/O). getBanditVariant() es la única que consulta la BD, con cache TTL para
 * no golpear Supabase en cada request (mismo patrón catalogCache).
 */

import type { CtaVariant } from './intent.js';

/** Variantes honestas que el bandit decide (nunca urgencia inventada). */
export const CTA_BANDIT_POOL: CtaVariant[] = ['PERSONALIZED', 'QUOTE_FIRST', 'VISIT_FIRST'];

/** Impresiones mínimas por brazo antes de empezar a aprender (evita ruido). */
export const BANDIT_MIN_IMPRESSIONS = 20;

/** Piso de exploración (epsilon-greedy): ~10% de elecciones al azar entre las
 *  variantes honestas. Garantiza que una variante mala hoy pueda ser
 *  descubierta mañana si mejora; NUNCA inventa urgencia ni variantes de casa. */
export const BANDIT_EPSILON = 0.1;

/** Ventana de datos que aportan al conteo (reciente = comportamiento actual). */
export const BANDIT_WINDOW_DAYS = 30;

/** Cache de conteos: no releer Supabase en cada request. */
export const BANDIT_TTL_MS = 30 * 60 * 1000;

export interface BanditArm {
  impressions: number;
  successes: number;
}

export type BanditCounts = Record<string, BanditArm>;

const EMPTY_COUNTS: BanditCounts = {};

/** Cache en memoria módulo-nivel (por proceso serverless). */
let countsCache: { at: number; counts: BanditCounts | null } = { at: 0, counts: EMPTY_COUNTS };

/**
 * Muestrea una distribución Beta(a, b) con el algoritmo de Johnk (sin
 * dependencias, solo rand() uniforme). Con prior uniforme (1,1):
 * Beta(successes+1, impressions-successes+1). Es un DRAW real (no la media):
 * por eso Thompson explora los brazos inciertos y explota los conocidos.
 * Para shapes pequeñas (nuestro caso real) converge muy rápido.
 */
export function sampleBeta(successes: number, impressions: number, rand: () => number = Math.random): number {
  const a = successes + 1;
  const b = impressions - successes + 1;
  for (let i = 0; i < 200; i++) {
    const u1 = Math.max(rand(), 1e-9);
    const u2 = Math.max(rand(), 1e-9);
    const x = Math.pow(u1, 1 / a);
    const y = Math.pow(u2, 1 / b);
    if (x + y <= 1) return x / (x + y);
  }
  // Extremadamente raro; fallback a la media (comportamiento razonable).
  const mean = a / (a + b);
  return Math.max(0, Math.min(1, mean));
}

/**
 * ELECCIÓN (pura): dado el conteo actual, ¿qué variante mostrar?
 *  - Si algún brazo todavía no tiene >= BANDIT_MIN_IMPRESSIONS → fallback
 *    (aún no hay datos fiables: seguimos con el hash determinista).
 *  - Si no, Thompson: cada brazo "tira" un valor de su distribución de
 *    conversión y gana el de mayor tirada (explora lo incierto, explota lo
 *    conocido). Distribución con la prior uniforme evita que un brazo sin
 *    éxitos muera del todo (piso de exploración).
 */
export function chooseCtaVariant(
  counts: BanditCounts | null | undefined,
  fallback: CtaVariant,
  rand: () => number = Math.random
): CtaVariant {
  if (!counts || Object.keys(counts).length === 0) return fallback;

  const arms = CTA_BANDIT_POOL.filter((v) => counts[v]);
  if (arms.length < 2) return fallback; // un solo brazo con datos: nada que aprender

  for (const v of arms) {
    const arm = counts[v];
    if (!arm || arm.impressions < BANDIT_MIN_IMPRESSIONS) return fallback;
  }

  // Piso de exploración (epsilon-greedy): aun con datos, una parte fija de
  // elecciones es aleatoria entre las variantes honestas → nada muere nunca.
  if (rand() < BANDIT_EPSILON) {
    return arms[Math.floor(rand() * arms.length)];
  }

  // Thompson: un draw Beta real por brazo (explota lo conocido, explora lo
  // incierto). Gana el brazo de mayor tirada.
  let best: CtaVariant = arms[0];
  let bestDraw = -1;
  for (const v of arms) {
    const arm = counts[v];
    const draw = sampleBeta(arm.successes, arm.impressions, rand);
    if (draw > bestDraw) {
      bestDraw = draw;
      best = v;
    }
  }
  return best;
}

/**
 * Lee los conteos reales de impresiones/éxitos por variante desde
 * conversion_events (ventana BANDIT_WINDOW_DAYS). Con cache TTL. Devolver
 * null indica "este proyecto aún no tiene datos de bandit" (sin error).
 */
export async function loadCtaBanditCounts(client: any, opts: { days?: number; ttlMs?: number } = {}): Promise<BanditCounts | null> {
  const days = opts.days ?? BANDIT_WINDOW_DAYS;
  const ttlMs = opts.ttlMs ?? BANDIT_TTL_MS;
  const now = Date.now();

  if (countsCache.counts && now - countsCache.at < ttlMs) return countsCache.counts;
  if (!client) return null; // sin BD configurada: el A/B determinista sigue

  try {
    const since = new Date(now - days * 86_400_000).toISOString();
    const { data } = await client
      .from('conversion_events')
      .select('event_type, cta_variant')
      .in('event_type', ['CTA_IMPRESSION', 'WHATSAPP_CONTACT'])
      .in('cta_variant', CTA_BANDIT_POOL)
      .gte('created_at', since);

    const counts: BanditCounts = {};
    for (const v of CTA_BANDIT_POOL) counts[v] = { impressions: 0, successes: 0 };
    if (Array.isArray(data)) {
      for (const r of data) {
        const v = r.cta_variant as string;
        if (!v || !counts[v]) continue;
        if (r.event_type === 'CTA_IMPRESSION') counts[v].impressions += 1;
        else if (r.event_type === 'WHATSAPP_CONTACT') counts[v].successes += 1;
      }
    }

    countsCache = { at: now, counts };
    return counts;
  } catch {
    // Sin tabla o sin red: no hay bandit hoy; el A/B determinista sigue.
    return null;
  }
}

/**
 * API de un solo paso para el caller: devuelve la variante que el bandit
 * recomienda (null = "usa tu fallback actual todavía"). El caller decide
 * URGENCY/AVAILABILITY REALES ANTES de llamar aquí.
 */
export async function getBanditVariant(
  client: any,
  opts: { days?: number; ttlMs?: number; fallback?: CtaVariant } = {}
): Promise<CtaVariant | null> {
  const counts = await loadCtaBanditCounts(client, opts);
  if (!counts) return null;
  const fallback = opts.fallback ?? 'PERSONALIZED';
  return chooseCtaVariant(counts, fallback);
}