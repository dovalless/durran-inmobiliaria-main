import { getSupabaseClient, requireAdmin } from '../supabase-admin.js';
import { runPrune, getStorageUsage } from '../poda.js';

/**
 * POST /api/admin-prune
 * Podar con AUTORIZACIÓN del administrador.
 *  · dry_run=true  → ENSAYO (nada se borra; devuelve qué liberaría).
 *  · dry_run=false → ejecuta la poda real tras confirmar el admin.
 * La poda SIEMPRE hace rollup a senales_acumuladas antes de borrar, así
 * que la afinidad aprendida se conserva. Traza cada ejecución en poda_log.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }
  try {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    }
    const session = await requireAdmin(supabase, req);

    const dryRun = req.body?.dry_run !== false;
    const keepMonths = Math.max(3, Math.min(24, Number(req.body?.keep_months) || 9));
    const confirm = String(req.body?.confirm || '');
    if (!dryRun && confirm !== 'CONFIRMAR') {
      return res.status(400).json({ ok: false, error: 'Debes escribir CONFIRMAR para podar de verdad.' });
    }

    const result = await runPrune(supabase, {
      keepMonths,
      dryRun,
      motivo: dryRun ? 'ensayo-admin' : `podar-admin:${session.email || '?'}`,
    });

    // Antes/después del espacio (tras una poda real) copan el panel.
    let usage: any = null;
    try {
      usage = await getStorageUsage(supabase);
    } catch (e: any) {
      console.warn('[DURAN] admin-prune usage after:', e?.message);
    }

    return res.json({ ok: true, result, usage, actor: session.email });
  } catch (err: any) {
    console.error('[DURAN] /api/admin-prune:', err);
    return res
      .status(err?.status || 500)
      .json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
}