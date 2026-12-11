import { getSupabaseClient, requireAdmin } from '../supabase-admin.js';
import { runAgentTurn, executeConfirmedAction } from '../agent.js';

/**
 * POST /api/admin-ai-agent
 * El Asesor de Venta IA del panel admin.
 *  · body { message, history?, houseId? }            → chat (1 turno con herramientas)
 *  · body { confirm: { tool, args } }               → ejecuta una acción YA confirmada
 *    por el admin (única vía de aplicar cambios; se traza en agent_actions).
 * Solo admin (JWT). Serverless function para Vercel.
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
    const actor = session.email || 'admin';

    // ── Confirmación de una acción propuesta (autorización explícita) ──
    if (req.body?.confirm?.tool) {
      const action = req.body.confirm;
      if (!action?.args) {
        return res.status(400).json({ ok: false, error: 'Faltan los argumentos de la acción.' });
      }
      const result = await executeConfirmedAction(supabase, actor, action);
      return res.json({ ok: result.ok, result, error: result.ok ? undefined : result.mensaje });
    }

    // ── Chat (un turno) ──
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
    console.error('[DURAN] /api/admin-ai-agent:', err);
    return res
      .status(err?.status || 500)
      .json({ ok: false, error: err?.message || 'Error interno del servidor.' });
  }
}