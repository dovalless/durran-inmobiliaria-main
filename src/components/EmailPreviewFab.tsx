import React, { useState } from 'react';
import { Mail, Send, Loader2, CheckCircle2, AlertCircle, X, Wand2 } from 'lucide-react';

/**
 * Botón flotante TEMPORAL para enviar "simulacros" de los distintos tipos de
 * correo configurados (welcome / digest / reengagement) a la bandeja de la
 * persona que está revisando el diseño. Se desactiva en producción en el
 * servidor (endpoint /api/email-samples), así que aquí solo se usa en dev.
 */
const TYPES: { key: string; label: string }[] = [
  { key: 'welcome', label: 'Bienvenida' },
  { key: 'digest', label: 'Digest · nuevas' },
  { key: 'reengagement', label: 'Re-engagement' },
  { key: 'weekly', label: 'Semanal' },
  { key: 'trending', label: 'Alta demanda' },
  { key: 'pricedrop', label: 'Bajó de precio' },
  { key: 'all', label: 'Todas' },
];

type Status = { ok: boolean; message: string } | null;

export const EmailPreviewFab: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);

  async function send(type: string) {
    const email = to.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus({ ok: false, message: 'Ingresa un correo de destino válido.' });
      return;
    }
    setBusy(type);
    setStatus(null);
    try {
      const res = await fetch('/api/email-samples', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: email, type }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && Array.isArray(data.results)) {
        const failed = data.results.filter((r: any) => !r.ok);
        if (failed.length) {
          setStatus({ ok: false, message: `${failed[0].type}: ${failed[0].error || 'falló'}` });
        } else {
          setStatus({ ok: true, message: `Enviados: ${data.results.map((r: any) => r.type).join(', ')}` });
        }
      } else {
        setStatus({ ok: false, message: data.error || 'Error al enviar simulacros.' });
      }
    } catch {
      setStatus({ ok: false, message: 'Error de conexión.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {/* Botón flotante */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-3 rounded-2xl bg-slate-900 text-white font-bold text-xs shadow-xl shadow-slate-900/30 border border-blue-500/40 hover:bg-slate-800 transition-colors"
        aria-label="Enviar simulacros de correo (temporal)"
        title="Simulacros de correo — temporal"
      >
        <Wand2 className="w-4 h-4 text-blue-400" />
        <span className="hidden sm:block font-extrabold tracking-wide">Simulacros</span>
      </button>

      {open && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm bg-white rounded-2xl shadow-2xl shadow-slate-900/20 border border-slate-100 p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-extrabold text-slate-900">📧 Simulacros de correo <span className="text-slate-400 font-medium">(temporal)</span></p>
            <button onClick={() => setOpen(false)} className="w-6 h-6 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400" aria-label="Cerrar">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="Correo de destino *"
                className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {TYPES.map((t) => (
                <button
                  key={t.key}
                  onClick={() => send(t.key)}
                  disabled={busy !== null}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#0214a4] hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                >
                  {busy === t.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {t.label}
                </button>
              ))}
            </div>

            {status && (
              <div className={`flex items-start gap-2 px-3 py-2.5 rounded-xl text-xs font-medium ${status.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                {status.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                <span>{status.message}</span>
              </div>
            )}

            <p className="text-[10px] text-slate-400 leading-relaxed">
              Envía una copia de cada correo a la bandeja indicada. Solo activo en desarrollo; en producción el endpoint está bloqueado.
            </p>
          </div>
        </div>
      )}
    </>
  );
};