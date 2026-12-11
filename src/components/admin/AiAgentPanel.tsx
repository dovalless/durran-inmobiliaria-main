import React, { useRef, useState } from 'react';
import { Send, Sparkles, User, Mail, MessageCircle, CheckCircle2, Loader2, AlertTriangle, Wrench } from 'lucide-react';
import { SectionHeader } from './ui';
import {
  askAgent,
  confirmAgentAction,
  AgentTurn,
  AgentTurnResult,
  AgentCandidate,
  AgentProposedAction,
} from '../../lib/ai-agent';

export const WHATSAPP_NUMBER = '18298530986';

/**
 * ASESOR DE VENTA IA — chat del panel admin sobre OpenRouter/Gemini.
 * El admin pregunta en lenguaje natural; el agente responde con datos
 * reales y propone acciones que el admin SIEMPRE confirma antes.
 */
export const AiAgentPanel: React.FC<{ initialHouseId?: string | null; initialHouseTitle?: string | null }> = ({
  initialHouseId = null,
  initialHouseTitle = null,
}) => {
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [houseId, setHouseId] = useState<string | null>(initialHouseId);
  const endRef = useRef<HTMLDivElement>(null);

  const scroll = () => {
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  const historyFor = (list: AgentTurn[]): Array<{ role: string; text: string }> =>
    list
      .filter((t) => t.text)
      .slice(-10)
      .map((t) => ({ role: t.role, text: t.text }));

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setBusy(true);
    setError(null);
    const userTurn: AgentTurn = { role: 'user', text: msg };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    setInput('');
    try {
      const res: AgentTurnResult = await askAgent(msg, {
        history: historyFor(turns),
        houseId,
      });
      if (res.houseContext) setHouseId(res.houseContext.id);
      setTurns([...nextTurns, { role: 'assistant', text: res.reply, candidates: res.candidates, proposedActions: res.proposedActions, houseContext: res.houseContext }]);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      scroll();
    }
  };

  const confirm = async (action: AgentProposedAction, idx: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await confirmAgentAction({ tool: action.tool, args: action.args });
      const msg = `${action.label} → ${r.mensaje}`;
      setTurns([...turns, { role: 'assistant', text: msg }]);
      setTurns((prev) => {
        const last = prev[prev.length - 1];
        if (last) {
          const actions = (last.proposedActions || []).map((a, i) => (i === idx ? { ...a, pending: false } : a));
          return [...prev.slice(0, -1), { ...last, proposedActions: actions }];
        }
        return prev;
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      scroll();
    }
  };

  const promptFn = (p: string) => send(p);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-5">
      <SectionHeader
        title="Asesor de Venta IA"
        subtitle="Pregúntale por candidatos, estrategias o por qué algo no vende. Él propone; tú autorizas."
        icon={<Sparkles className="w-6 h-6 text-fuchsia-400" />}
      />

      {error && (
        <p className="text-[11px] font-bold rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 px-4 py-3">
          {error}
        </p>
      )}

      {/* Sugerencias rápidas */}
      {turns.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {[
            '🎯 Dame los mejores candidatos para vender una casa',
            '📈 ¿Por qué hay abandono y no se vende tanto?',
            '🚀 Quiero una estrategia autónoma para vender una casa',
            '📧 Crea una campaña para los interesados de una obra',
          ].map((s) => (
            <button
              key={s}
              onClick={() => promptFn(s)}
              className="px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] font-bold text-slate-300 hover:border-fuchsia-500/50 hover:text-white transition-all"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {/* Conversación */}
      <div className="space-y-4">
        {turns.map((t, i) => (
          <MessageBubble key={i} turn={t} onConfirm={(a, j) => confirm(a, j)} />
        ))}
        {busy && (
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
            <Loader2 className="w-4 h-4 text-fuchsia-400 animate-spin" />
            <p className="text-[11px] text-slate-400">El Asesor está consultando los datos…</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Entrada */}
      <div className="sticky bottom-4 z-10">
        <div className="flex items-end gap-2 rounded-2xl bg-slate-900/90 border border-slate-800 p-2.5 shadow-xl shadow-black/30">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            placeholder="Ej: Dame los mejores candidatos para vender la obra Quantum Premium…"
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-600 outline-none resize-none min-h-[38px] max-h-32 py-2 px-2"
          />
          <button
            onClick={() => send()}
            disabled={busy || !input.trim()}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-blue-600 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            Preguntar
          </button>
        </div>
        <p className="text-[9px] text-slate-500 mt-1.5 px-1">
          Cada acción se muestra aquí para que la APRUEBES. Nada se envía ni se modifica sin tu confirmación.
        </p>
      </div>
    </div>
  );
};

/* ── Burbuja de mensaje (usuario o asistente con cards) ── */

const MessageBubble: React.FC<{ turn: AgentTurn; onConfirm: (a: AgentProposedAction, i: number) => void }> = ({
  turn,
  onConfirm,
}) => {
  const isUser = turn.role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[86%] rounded-2xl px-4 py-3 ${
          isUser ? 'bg-blue-600/80 text-white' : 'bg-slate-900/80 border border-slate-800'
        }`}
      >
        {!isUser && (
          <div className="flex items-center gap-1.5 mb-2 text-fuchsia-400">
            <Sparkles className="w-3 h-3" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Asesor DURÁN</span>
          </div>
        )}
        <p className={`text-[12px] leading-relaxed whitespace-pre-wrap ${isUser ? 'text-white' : 'text-slate-200'}`}>
          {turn.text}
        </p>

        {turn.houseContext && !isUser && (
          <p className="text-[10px] text-blue-300 mt-2">
            🏠 Obra en contexto: <b>{turn.houseContext.title}</b>
          </p>
        )}

        {!isUser && turn.candidates?.length ? <CandidateList candidates={turn.candidates} /> : null}

        {!isUser && turn.proposedActions?.length ? (
          <div className="mt-3 space-y-2">
            {turn.proposedActions.map((a, i) => (
              <ProposedAction key={i} action={a} onConfirm={() => onConfirm(a, i)} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

const CandidateList: React.FC<{ candidates: AgentCandidate[] }> = ({ candidates }) => (
  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
    {candidates.map((c) => (
      <div key={c.email} className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-fuchsia-600 flex items-center justify-center">
            <User className="w-3.5 h-3.5 text-white" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-black text-white truncate">
              {c.name || c.email.split('@')[0]}
            </p>
            <p className="text-[9px] text-slate-400 truncate">
              {c.email}
              {c.whatsappPhone ? ` · 📱 ${c.whatsappPhone}` : ' · sin WS'}
            </p>
          </div>
          <span className="text-[10px] font-black text-blue-300 tabular-nums">{c.score}</span>
        </div>
        <div className="flex flex-wrap gap-1 mb-2">
          {c.chips.slice(0, 3).map((ch, j) => (
            <span key={j} className="text-[8px] font-bold rounded-full bg-slate-800 text-slate-300 px-1.5 py-0.5">
              {ch}
            </span>
          ))}
        </div>
        <div className="flex gap-1.5">
          {c.whatsappPhone ? (
            <a
              href={`https://wa.me/${String(c.whatsappPhone).replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                '¡Hola! Te escribo de Inmobiliaria Durán. 🏠'
              )}`}
              target="_blank"
              rel="noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 py-1.5 text-[10px] font-extrabold text-white"
            >
              <MessageCircle className="w-3 h-3" /> WS
            </a>
          ) : (
            <span className="flex-1 rounded-lg bg-slate-800 text-slate-500 py-1.5 text-center text-[9px] font-bold">
              sin WS
            </span>
          )}
          <a
            href={`mailto:${c.email}?subject=${encodeURIComponent('Oportunidad · Inmobiliaria Durán')}`}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600/80 hover:bg-blue-500 py-1.5 text-[10px] font-extrabold text-white"
          >
            <Mail className="w-3 h-3" /> Correo
          </a>
        </div>
      </div>
    ))}
  </div>
);

const ProposedAction: React.FC<{ action: AgentProposedAction; onConfirm: () => void }> = ({ action, onConfirm }) => (
  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
    <div className="flex items-start gap-2">
      <Wrench className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-extrabold text-amber-200">{action.label}</p>
        <p className="text-[10px] text-slate-300 mt-0.5">{action.summary}</p>
        <button
          onClick={onConfirm}
          disabled={!action.pending}
          className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[10px] font-extrabold ${
            action.pending
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
              : 'bg-slate-800 text-slate-500 cursor-default'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          {action.pending ? 'Confirmar y aplicar' : 'Aplicada ✓'}
        </button>
      </div>
    </div>
  </div>
);