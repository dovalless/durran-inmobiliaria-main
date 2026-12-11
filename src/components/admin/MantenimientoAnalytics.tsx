import React, { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, Trash2, RefreshCw, ShieldCheck, Layers } from 'lucide-react';
import { SectionHeader, SectionCard, EmptyState, SectionLoading, SectionError } from './ui';
import {
  fetchStorage,
  runPrune,
  fmtBytes,
  StoragePayload,
  PruneEstimate,
} from '../../lib/admin-mantenimiento';

/**
 * MANTENIMIENTO — espacio del proyecto (límite 500 MB) en tiempo real y
 * poda CON AUTORIZACIÓN del administrador. La poda hace rollup a
 * senales_acumuladas antes de borrar: lo aprendido (afinidad por obra)
 * NUNCA se elimina; solo se limpió el detalle bruto.
 */
export const MantenimientoAnalytics: React.FC = () => {
  const [data, setData] = useState<StoragePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchStorage());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doPrune = async (dryRun: boolean) => {
    setBusy(true);
    setResultMsg(null);
    try {
      const res = await runPrune({
        dryRun,
        confirm: dryRun ? '' : confirmText,
      });
      setData((prev) =>
        prev ? { ...prev, usage: res.usage || prev.usage, estimate: res.result, recent: prev.recent } : prev
      );
      setResultMsg(
        dryRun
          ? `ENSAYO → liberaría ${res.result.rowsFreed.toLocaleString()} filas (~${res.result.estimadoMb}). Nada se borró.`
          : `Poda ejecutada ✓ → se liberaron ${res.result.rowsFreed.toLocaleString()} filas. Afinidad aprendida intacta.`
      );
      if (!dryRun) setConfirmText('');
      load();
    } catch (e: any) {
      setResultMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const usage = data?.usage;
  const estimate = data?.estimate as PruneEstimate | null;
  const pct = usage?.pct ?? 0;
  const over = pct >= 85;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Mantenimiento y espacio"
        subtitle="Uso real del proyecto (límite 500 MB) y liberación controlada de datos antiguos"
        icon={<HardDrive className="w-6 h-6 text-teal-400" />}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={load} />}

      {data && (
        <>
          {/* Gauge de espacio */}
          <SectionCard
            title="Espacio del proyecto"
            subtitle={`${usage?.dbHuman || '—'} usados · ${fmtBytes(usage?.bytesRemaining || 0)} libres`}
            icon={<Database className="w-4 h-4" />}
            glow={over}
          >
            <div className="flex items-center gap-5 flex-wrap">
              <div className="relative w-36 h-36 shrink-0">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle cx="60" cy="60" r="50" fill="none" stroke="#1e293b" strokeWidth="12" />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke={over ? '#f43f5e' : pct >= 60 ? '#f59e0b' : '#34d399'}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={`${(pct / 100) * 314} 314`}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className={`text-2xl font-black tabular-nums ${over ? 'text-rose-400' : 'text-white'}`}>
                    {pct}%
                  </span>
                  <span className="text-[9px] text-slate-400 uppercase tracking-wider">de 500 MB</span>
                </div>
              </div>
              <div className="flex-1 min-w-[220px] space-y-1.5">
                {over && (
                  <p className="text-[11px] font-bold text-rose-400">
                    ⚠️ Cerca del límite: ejecuta una poda o libera imágenes.
                  </p>
                )}
                <p className="text-[11px] text-slate-400">
                  La poda agrega primero a <b>senales_acumuladas</b> (qué candidato gusta de qué obra) y luego borra
                  los eventos brutos antiguos. <b>Nunca se pierde la afinidad aprendida.</b>
                </p>
                <p className="text-[10px] text-slate-500">Base de datos: {usage?.dbHuman}</p>
              </div>
            </div>
          </SectionCard>

          {/* Qué liberaría la poda */}
          <SectionCard
            title="¿Qué se puede limpiar?"
            subtitle="Ensayamos la poda (9 meses de retención) — no borra nada hasta que confirmes"
            icon={<Trash2 className="w-4 h-4" />}
          >
            {estimate ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <Stat label="Eventos de interés" value={estimate.interestRows.toLocaleString()} />
                  <Stat label="Búsquedas/filtros" value={estimate.searchDel.toLocaleString()} />
                  <Stat label="CTA/conversiones" value={estimate.conversionDel.toLocaleString()} />
                  <Stat label="Sesiones de tiempo" value={estimate.sessionsDel.toLocaleString()} />
                  <Stat label="Predicciones muertas" value={estimate.predPesoMuerto.toLocaleString()} accent />
                </div>
                <p className="text-[11px] text-slate-300 mt-4">
                  Total: <b className="text-emerald-400">{estimate.rowsFreed.toLocaleString()} filas</b> · ahorro
                  estimado <b className="text-emerald-400">~{estimate.estimadoMb}</b>
                </p>
                <p className="text-[10px] text-slate-500 mt-1">
                  Lo que NUNCA se toca: prediction_log etiquetado (la calibración), senales_acumuladas (la memoria), y
                  los suscriptores.
                </p>

                <div className="mt-5 rounded-xl bg-slate-900/60 border border-slate-800 p-4">
                  <p className="text-[11px] font-bold text-white mb-2">Liberar espacio (con autorización)</p>
                  <div className="flex items-center gap-2">
                    <input
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder={'Escribe CONFIRMAR para podar de verdad'}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 outline-none focus:border-teal-500"
                    />
                    <button
                      onClick={() => doPrune(false)}
                      disabled={busy || confirmText.trim() !== 'CONFIRMAR'}
                      className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-xs inline-flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Podar ahora
                    </button>
                  </div>
                  <p className="text-[9px] text-slate-500 mt-2">
                    Escribir la palabra CONFIRMAR es la doble autorización: el sistema se asegura de que eres tú.
                  </p>
                </div>
              </>
            ) : (
              <EmptyState text="Ejecuta el SQL MASTER en Supabase (secciones [5]-[6]) para activar la poda." />
            )}
            {resultMsg && (
              <p
                className={`mt-4 text-[11px] font-bold rounded-lg px-3 py-2 ${
                  resultMsg.startsWith('⚠️')
                    ? 'bg-rose-500/10 text-rose-300'
                    : 'bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {resultMsg}
              </p>
            )}
            <button
              onClick={() => doPrune(true)}
              disabled={busy}
              className="mt-4 text-[11px] font-bold text-slate-400 hover:text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Rehacer ensayo
            </button>
          </SectionCard>

          {/* Tamaño por tabla */}
          <SectionCard
            title="Dónde está cada cosa"
            subtitle="Bytes por tabla (candidatas a limpiar primero las de más arriba)"
            icon={<Layers className="w-4 h-4" />}
          >
            <div className="space-y-1.5">
              {usage?.tabs?.length ? (
                usage.tabs.map((t) => {
                  const w = Math.max(2, (t.bytes / Math.max(1, usage.tabs[0].bytes)) * 100);
                  return (
                    <div key={t.name} className="flex items-center gap-3">
                      <span className="text-[10px] font-semibold text-slate-300 w-44 truncate">{t.name}</span>
                      <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-teal-500/70" style={{ width: `${w}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-400 tabular-nums w-20 text-right">{fmtBytes(t.bytes)}</span>
                    </div>
                  );
                })
              ) : (
                <EmptyState text="Sin datos de tamaño." />
              )}
            </div>
            {usage?.buckets?.length ? (
              <p className="text-[10px] text-slate-500 mt-3">
                Imágenes (storage): {usage.buckets.map((b) => `${b.name} ${fmtBytes(b.bytes)} / ${b.files} archivos`).join(' · ')}
              </p>
            ) : null}
          </SectionCard>

          {/* Historial de podas */}
          <SectionCard
            title="Bitácora de podas"
            subtitle="Toda ejecución queda registrada (ensayos y reales)"
            icon={<Database className="w-4 h-4" />}
          >
            {data.recent?.length ? (
              <div className="space-y-1.5">
                {data.recent.map((r, i) => (
                  <div key={i} className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">
                      {r.dryRun ? '🧪 Ensayo' : '✅ Poda real'} · {new Date(r.ranAt).toLocaleString('es')} · {r.keepMonths} meses
                    </span>
                    <span className="text-slate-500 text-[10px]">{r.tally?.rowsFreed ?? r.tally?.interest_rows ?? ''}</span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text="Aún no hay ejecuciones registradas." />
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; accent?: boolean }> = ({ label, value, accent }) => (
  <div className={`rounded-xl border p-3 ${accent ? 'bg-rose-500/5 border-rose-500/20' : 'bg-slate-900/60 border-slate-800'}`}>
    <p className={`text-lg font-black tabular-nums ${accent ? 'text-rose-300' : 'text-slate-100'}`}>{value}</p>
    <p className="text-[9px] text-slate-500 mt-0.5">{label}</p>
  </div>
);