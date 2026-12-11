import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL_FALLBACK, SUPABASE_ANON_KEY_FALLBACK } from './ai.js';

/**
 * Registro de interés captado por la IA (asesor + comparador) en la tabla
 * `ai_interests`. El cron /api/sync-subscriber-profiles lee estas filas para
 * alimentar el `preferences` del suscriptor (ciudades, estilos, presupuesto).
 *
 * Es FIRE-AND-FORGET: se dispara desde el result-builder al terminar el SSE y
 * NUNCA retrasa la respuesta ni rompe la función si la tabla no existe.
 */
let client: ReturnType<typeof createClient> | null = null;

export function persistAiInterest(input: {
  visitorId?: string;
  kind: 'chat' | 'compare';
  houseIds: string[];
  query?: string;
  budgetUsd?: number | null;
  areaM2?: number | null;
}) {
  try {
    const visitorId = (input.visitorId || '').toString().trim();
    if (!visitorId) return;

    const houseIds = (input.houseIds || [])
      .map((x) => (typeof x === 'string' ? x : (x as any)?.id))
      .filter(Boolean)
      .slice(0, 30);
    if (houseIds.length === 0 && !input.query) return;

    if (!client) {
      const url = (process.env.SUPABASE_URL || SUPABASE_URL_FALLBACK)
        .replace(/\/rest\/v1.*$/i, '')
        .replace(/\/+$/, '');
      const key = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY_FALLBACK;
      client = createClient(url, key);
    }

    // "YYYY-MM" para agrupar por mes igual que house_interest_events.
    const month = new Date().toISOString().slice(0, 7);

    void Promise.resolve(
      client
        .from('ai_interests')
        .insert({
          visitor_id: visitorId,
          kind: input.kind,
          month,
          query: input.query ?? null,
          budget_usd: input.budgetUsd ?? null,
          area_m2: input.areaM2 ?? null,
          house_ids: houseIds,
        } as any)
    )
      .then(() => {
        /* ok */
      })
      .catch(() => {
        /* tabla ausente / red: se ignora */
      });
  } catch {
    /* el logging nunca debe romper la respuesta */
  }
}