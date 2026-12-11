import { supabase } from './supabase';

/**
 * Cliente del Asesor de Venta IA (/api/admin-ai-agent).
 * Patrón idéntico a fetchAdminAnalytics: Bearer JWT del admin, tipado.
 */

export interface AgentCandidate {
  email: string;
  name: string | null;
  whatsappPhone: string | null;
  score: number;
  affinity: number;
  intent: number;
  stage: string | null;
  readiness: string | null;
  lastActivityAt: string | null;
  chips: string[];
}

export interface AgentProposedAction {
  tool: string;
  label: string;
  summary: string;
  args: any;
  pending: boolean;
}

export interface AgentTurnResult {
  reply: string;
  candidates: AgentCandidate[];
  proposedActions: AgentProposedAction[];
  houseContext: { id: string; title: string } | null;
  systemSummary: string;
}

export interface AgentTurn {
  role: 'user' | 'assistant';
  text: string;
  candidates?: AgentCandidate[];
  proposedActions?: AgentProposedAction[];
  houseContext?: { id: string; title: string } | null;
}

async function post(path: string, payload: any): Promise<any> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('No autorizado. Vuelve a iniciar sesión.');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    const msg = json?.error || 'Error en el Asesor de Venta.';
    throw new Error(msg.includes('Falta ejecutar el SQL MASTER') ? msg : `Error: ${msg}`);
  }
  return json;
}

/** Un turno del chat con el agente. */
export async function askAgent(
  message: string,
  opts: { history?: Array<{ role: string; text: string }>; houseId?: string | null } = {}
): Promise<AgentTurnResult> {
  const json = await post('/api/admin-ai-agent', {
    message,
    history: opts.history || [],
    houseId: opts.houseId || null,
  });
  return json.result as AgentTurnResult;
}

/** Confirmar y ejecutar una acción propuesta (solo el admin). */
export async function confirmAgentAction(action: {
  tool: string;
  args: any;
}): Promise<{ ok: boolean; mensaje: string; result: any }> {
  const json = await post('/api/admin-ai-agent', { confirm: action });
  return { ok: json.ok, mensaje: json.result?.mensaje || json.error || 'Hecho.', result: json.result };
}