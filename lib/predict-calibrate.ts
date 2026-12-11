import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * lib/predict-calibrate.ts — CALIBRACIÓN del Asesor IA (cierre del ciclo
 * "predecir → medir → ajustar"). Server-side (server.ts).
 *
 * Tres funciones:
 *   1) calibratePredictions(): etiqueta prediction_log.outcome cruzando con
 *      conversion_events (WHATSAPP_CONTACT en la ventana de la predicción).
 *      El cruce se resuelve EN POSTGRES (RPC public.calibrate_predictions,
 *      sql/learning_calibrate_rpc.sql): un solo round-trip, nunca 'none'
 *      prematuro, batch limitado.
 *   2) getConvictionStats(): convicción media que la IA auto-reportó en los
 *      WHATSAPP_CONTACT del período → medidor "Tasa de objetivo" del admin.
 *   3) getPredictionStats(): precisión del Asesor sobre prediction_log del
 *      período (bins de probabilidad vs. tasa real de conversión, Brier,
 *      últimas predicciones). Las predicciones pendientes van a total/pending
 *      pero NO a labeled/accuracy/bins.
 *
 * TODAS degradan: si la tabla, la RPC o la red falla, devuelven null y el
 * flujo que las llama (admin-analytics, cron) sigue igual que antes.
 */

export const PREDICTION_HORIZON_HOURS = 72;

export interface ConvictionStats {
  count: number;         // WHATSAPP_CONTACT con conviction NOT NULL en el período
  contactsTotal: number; // WHATSAPP_CONTACT totales del período (denominador)
  mean: number | null;   // 0-1; null si count === 0
}

export interface PredictionBin {
  min: number;           // límite inferior de probability (0, 0.2, 0.4, …)
  max: number;           // límite superior (0.2 … 1)
  total: number;         // predicciones ETIQUETADAS dentro del bin
  converted: number;     // de ellas, outcome === 'WHATSAPP_CONTACT'
  ratePct: number | null;// tasa real % (1 decimal); null si total === 0
}

export interface PredictionStats {
  total: number;              // predicciones del período (incluidas pendientes)
  labeled: number;            // ya con outcome asignado
  pending: number;            // sin outcome (horizonte sin vencer)
  converted: number;
  conversionRatePct: number | null; // global sobre labeled
  brier: number | null;       // media (probability - y)^2, y ∈ {0,1}
  bins: PredictionBin[];
  recent: Array<{
    id: string;
    probability: number | null;
    conviction: number | null;
    outcome: string | null;
    predictedAction: string | null;
    createdAt: string;
  }>;
}

/**
 * Etiqueta outcome en prediction_log vía la RPC calibrate_predictions.
 * Fire-and-forget seguro: si falla devuelve null (el caller lo degrada).
 */
export async function calibratePredictions(
  supabase: SupabaseClient | null
): Promise<{ updated: number; remaining: number } | null> {
  try {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('calibrate_predictions', {
      p_horizon_hours: PREDICTION_HORIZON_HOURS,
      p_batch_limit: 5000,
    });
    if (error) {
      console.warn('[DURAN] calibrate_predictions RPC:', error.message);
      return null;
    }
    return {
      updated: Number(data?.updated) || 0,
      remaining: Number(data?.remaining) || 0,
    };
  } catch (e: any) {
    console.warn('[DURAN] calibratePredictions:', e?.message);
    return null;
  }
}

/**
 * Convicción media auto-reportada en WHATSAPP_CONTACT del período
 * (medidor "Tasa de objetivo" del admin).
 */
export async function getConvictionStats(
  supabase: SupabaseClient | null,
  fromIso: string
): Promise<ConvictionStats | null> {
  try {
    if (!supabase) return null;
    const { data: rows, error } = await supabase
      .from('conversion_events')
      .select('conviction')
      .eq('event_type', 'WHATSAPP_CONTACT')
      .gte('created_at', fromIso);
    if (error) return null;
    const list = Array.isArray(rows) ? rows : [];
    const withConv = list.filter(
      (r: any) => r?.conviction !== null && Number.isFinite(Number(r?.conviction))
    );
    const mean =
      withConv.length > 0
        ? withConv.reduce((a, r) => a + Number(r.conviction), 0) / withConv.length
        : null;
    return { count: withConv.length, contactsTotal: list.length, mean };
  } catch {
    return null;
  }
}

/**
 * Precisión del Asesor sobre prediction_log del período. Las predicciones
 * pendientes (horizonte sin vencer) aparecen en total/pending pero NO
 * cuentan para accuracy/bins.
 */
export async function getPredictionStats(
  supabase: SupabaseClient | null,
  fromIso: string
): Promise<PredictionStats | null> {
  try {
    if (!supabase) return null;
    const { data: rows, error } = await supabase
      .from('prediction_log')
      .select('id, probability, conviction, outcome, predicted_action, created_at')
      .gte('created_at', fromIso);
    if (error || !Array.isArray(rows)) return null;

    const ranges = [
      { min: 0, max: 0.2 },
      { min: 0.2, max: 0.4 },
      { min: 0.4, max: 0.6 },
      { min: 0.6, max: 0.8 },
      { min: 0.8, max: 1.0 },
    ];
    const bins: PredictionBin[] = ranges.map((r) => ({
      ...r,
      total: 0,
      converted: 0,
      ratePct: null,
    }));

    let labeled = 0;
    let converted = 0;
    let sumSq = 0;
    let brierCnt = 0;

    for (const r of rows) {
      const y = r.outcome === 'WHATSAPP_CONTACT' ? 1 : 0;
      if (r.outcome) {
        labeled++;
        if (y) converted++;
      }

      const p = Number(r.probability);
      if (Number.isFinite(p)) {
        const bin = p >= 0.8 ? bins[4] : bins.find((b) => p >= b.min && p < b.max);
        if (bin) {
          bin.total++;
          if (y) bin.converted++;
        }
        if (r.outcome) {
          const d = p - y;
          sumSq += d * d;
          brierCnt++;
        }
      }
    }

    for (const b of bins) {
      b.ratePct = b.total > 0 ? Math.round((b.converted / b.total) * 1000) / 10 : null;
    }

    const recent = [...rows]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 10)
      .map((r) => ({
        id: r.id,
        probability: r.probability != null ? Number(r.probability) : null,
        conviction: r.conviction != null ? Number(r.conviction) : null,
        outcome: r.outcome ?? null,
        predictedAction: r.predicted_action ?? null,
        createdAt: r.created_at,
      }));

    return {
      total: rows.length,
      labeled,
      pending: rows.filter((r) => !r.outcome).length,
      converted,
      conversionRatePct:
        labeled > 0 ? Math.round((converted / labeled) * 1000) / 10 : null,
      brier: brierCnt > 0 ? Math.round((sumSq / brierCnt) * 1000) / 1000 : null,
      bins,
      recent,
    };
  } catch {
    return null;
  }
}