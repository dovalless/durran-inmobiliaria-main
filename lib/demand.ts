import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * lib/demand.ts — Señal social global + bitácora de predicciones del Asesor IA.
 *
 * DOS funciones, ambas server-side (api/ai-search.ts):
 *
 * 1) getDemandBlock(): lee el ranking "OBRAS MÁS DEMANDADAS POR OTROS CLIENTES"
 *    que computa POSTGRES (RPC get_top_demand, sql/demand_top_rpc.sql) y lo
 *    convierte en un pequeño bloque de texto (~10 líneas) que se inyecta en el
 *    sistema del prompt. La agregación se hace EN LA BASE (solo sube el top-N),
 *    así la respuesta sigue siendo rápida. Caché en memoria con TTL corto.
 *
 * 2) recordPrediction(): registra en prediction_log (sql/learning_prediction_log.sql)
 *    QUÉ predijo la IA en cada respuesta (acción recomendada, probabilidad,
 *    convicción autoevaluada, casas sugeridas). Es fire-and-forget: si la tabla
 *    no existe o falla, la respuesta del chat NO se ve afectada.
 */

const DEMAND_CACHE_TTL_MS = 60_000;
let demandCache: { at: number; block: string } | null = null;

/**
 * Construye el bloque textual de demanda global. Devuelve '' si no hay datos
 * o la RPC no existe (el prompt se arma igual, sin este bloque).
 */
export async function getDemandBlock(
  supabase: SupabaseClient | null,
  catalogById?: Map<string, any>
): Promise<string> {
  try {
    if (!supabase) return '';

    if (demandCache && Date.now() - demandCache.at < DEMAND_CACHE_TTL_MS) {
      return demandCache.block;
    }

    const { data, error } = await supabase.rpc('get_top_demand', {
      p_days: 30,
      p_limit: 4,
    });

    if (error || !Array.isArray(data) || data.length === 0) {
      return ''; // sin demanda aún: no se inventa nada
    }

    // Solo los 4 primeros, con título real del catálogo cuando exista.
    const lines = data.slice(0, 4).map((d: any) => {
      const title = catalogById?.get(d.house_id)?.title || `La obra solicitada`;
      const score = typeof d.score === 'number' ? d.score : 0;
      return `- ${title}: nivel de demanda ${score}/100 — ${Array.isArray(d.reason) ? d.reason.join(', ') : d.reason || 'alta actividad de otros clientes.'}`;
    });

    const block = [
      'DEMANDA DE OTROS CLIENTES (últimos 30 días): obras que otros visitantes están viendo, cotizando o pidiendo visitar:',
      ...lines,
      'INSTRUCCIÓN: úsalo como SEÑAL SOCIAL HONESTA (no inventes ni exageres). Refuérdalo EN UNIÓN con el expediente de este cliente: si le encaja, menciona que es una de las obras más demandadas; nunca lo impongas sobre sus necesidades reales.',
    ].join('\n');

    demandCache = { at: Date.now(), block };
    return block;
  } catch {
    return '';
  }
}

export interface PredictionInput {
  visitorId?: string;
  houseId?: string | null;
  predictedAction?: string | null;
  probability?: number | null; // 0-1
  conviction?: number | null;  // 0-1 (autoevaluación de la IA)
  matchedHouseIds?: string[];
  outcome?: string | null;
}

/** Clamp 0-1 para valores numéricos, null si no es número finito. */
function clampUnit(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(1, v));
}

/**
 * Registra el pronóstico de un turno del Asesor en prediction_log.
 * Fire-and-forget: nunca bloquea la respuesta ni rompe el chat.
 */
export function recordPrediction(supabase: SupabaseClient | null, input: PredictionInput): void {
  try {
    if (!supabase || !input.visitorId) return;
    void Promise.resolve(
      supabase
        .from('prediction_log')
        .insert({
          visitor_id: input.visitorId,
          house_id: input.houseId || null,
          predicted_action: input.predictedAction || null,
          probability: clampUnit(input.probability),
          conviction: clampUnit(input.conviction),
          matched_house_ids: Array.isArray(input.matchedHouseIds) ? input.matchedHouseIds : null,
          outcome: input.outcome || null,
        } as any)
    )
      .then(() => {})
      .catch((err: any) => {
        // No logueamos en producción por ruido: la bitácora es best-effort.
        console.warn('[DURAN] prediction_log insert fallback:', err?.message);
      });
  } catch {
    /* nunca romper el chat por la bitácora */
  }
}