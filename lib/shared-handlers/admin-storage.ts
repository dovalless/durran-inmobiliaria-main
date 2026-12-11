import { getSupabaseClient, requireAdmin } from '../supabase-admin.js';
import { getStorageUsage, getRecentPrunes, runPrune } from '../poda.js';

/**
 * GET /api/admin-storage
 * Panel de mantenimiento: espacio usado en tiempo real (BD + storage),
 * tamaño por tabla candidata, y ENSAYO de poda (qué se liberaría).
 * Solo admin (JWT). Serverless function para Vercel.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }
  try {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });
    }
    await requireAdmin(supabase, req);

    const usage = await getStorageUsage(supabase);
    const estimate = await runPrune(supabase, { dryRun: true, motivo: 'estimacion-panel' }).catch((e: any) => {
      console.warn('[DURAN] storage estimate:', e?.message);
      return null;
    });
    const recent = await getRecentPrunes(supabase, 10);

    return res.json({ ok: true, usage, estimate, recent });
  } catch (err: any) {
    console.error('[DURAN] /api/admin-storage:', err);
    return res
      .status(err?.status || 500)
      .json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
}