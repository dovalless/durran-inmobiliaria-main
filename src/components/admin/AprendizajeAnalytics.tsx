import React from 'react';
import { Brain, Target, Gauge, CheckCircle2, TrendingUp } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState, shortDate } from './ui';
import { RadialGauge } from './charts';
import { KpiCard } from './KpiCard';
import type { PredictionBin } from '../../lib/admin-analytics';

/**
 * APRENDIZAJE — el medidor "Tasa de objetivo" (convicción que la IA reporta
 * en los contactos a WhatsApp) y la "Precisión del Asesor" (calibración:
 * cuánto acierta la predicción de cada turno contra el resultado real).
 *
 * Fuente: GET /api/admin-analytics → convictionStats + predictionStats.
 * El cierre del ciclo: predicción → outcome etiquetado (72 h) → medir → ajustar.
 */
export const AprendizajeAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();

  const cs = data?.convictionStats ?? null;
  const ps = data?.predictionStats ?? null;

  const binColor = (rate: number | null): string => {
    if (rate === null) return 'bg-slate-700';
    if (rate >= 66) return 'bg-emerald-500';
    if (rate >= 33) return 'bg-amber-500';
    return 'bg-rose-500';
  };

  const binBarWidth = (rate: number | null): string => (rate === null ? '0%' : `${Math.max(2, Math.min(100, rate))}%`);

  const outcomeBadge = (outcome: string | null) => {
    if (outcome === 'WHATSAPP_CONTACT') {
      return <span className="text-[9px] font-extrabold uppercase rounded-full px-2 py-1 bg-emerald-500/10 text-emerald-400">Contactó</span>;
    }
    if (outcome === 'none') {
      return <span className="text-[9px] font-extrabold uppercase rounded-full px-2 py-1 bg-slate-800 text-slate-400">Sin contacto</span>;
    }
    return <span className="text-[9px] font-extrabold uppercase rounded-full px-2 py-1 bg-amber-500/10 text-amber-400">Pendiente</span>;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Aprendizaje del Asesor"
        subtitle="Convicción que logra y precisión de sus predicciones"
        icon={<Brain className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}

      {data && !loading && (
        <>
          {/* Fila Quantum: medidor de convicción + KPIs de calibración */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Tasa de objetivo"
              subtitle="Convicción media que la IA detectó en los contactos a WhatsApp"
              icon={<CheckCircle2 className="w-4 h-4" />}
              glow
              note={cs?.count
                ? `${cs.count} contactos con convicción de ${cs.contactsTotal} en total. Mientras más cerca de 100, más convencidos llegan al WhatsApp.`
                : 'Cada nuevo contacto a WhatsApp ya registra la convicción que la IA detectó; los históricos se recalculan automáticamente.'}
            >
              {cs && cs.count > 0 ? (
                <div className="flex items-center justify-center py-2">
                  <RadialGauge
                    value={(cs.mean || 0) * 100}
                    max={100}
                    suffix="%"
                    label="convicción media"
                  />
                </div>
              ) : (
                <EmptyState text="Todavía no hay contactos con convicción en este periodo. Aparecerá en cuanto un cliente abra WhatsApp tras una recomendación." />
              )}
            </SectionCard>

            <SectionCard
              title="Precisión del Asesor"
              subtitle="Los pronósticos se calibran contra el contacto real (ventana de 72 h)"
              icon={<Target className="w-4 h-4" />}
              note="Un Brier bajo y una curva creciente por confianza = la IA sabe cuándo acertará. Cada turno del chat alimenta este aprendizaje."
            >
              {ps && ps.total > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <KpiCard
                    label="Precisión"
                    value={ps.conversionRatePct ?? 0}
                    suffix="%"
                    icon={Target}
                    accent="text-emerald-400 bg-emerald-500/10"
                    hint={`${ps.labeled} calibrados de ${ps.total} pronósticos`}
                    format={(v) => v.toFixed(1)}
                  />
                  <KpiCard
                    label="Pendientes"
                    value={ps.pending}
                    icon={Gauge}
                    accent="text-amber-400 bg-amber-500/10"
                    hint="ventana de 72 h sin vencer"
                  />
                  <KpiCard
                    label="Brier score"
                    value={ps.brier ?? 0}
                    format={(v) => v.toFixed(3)}
                    icon={Brain}
                    accent="text-blue-400 bg-blue-500/10"
                    hint="menor = mejor calibración"
                  />
                </div>
              ) : (
                <EmptyState text="Aún no hay pronósticos del Asesor en este periodo. Se generan al preguntar en el chat." />
              )}
            </SectionCard>
          </div>

          {/* Calibración por nivel de confianza */}
          {ps && ps.bins && ps.bins.some((b) => b.total > 0) && (
            <SectionCard
              title="Calibración por nivel de confianza"
              subtitle="Cada tramo de probabilidad predicha vs. la tasa real de contactos"
              icon={<TrendingUp className="w-4 h-4" />}
              note="Si la curva sube con la confianza, el Asesor está bien calibrado: cuando predice alto, de verdad convence. Si un tramo alto convierte poco, ahí se ajusta la persuasión."
            >
              <div className="space-y-2.5">
                {ps.bins.map((b: PredictionBin) => (
                  <div key={`${b.min}-${b.max}`} className="flex items-center gap-3">
                    <span className="text-[10px] font-extrabold text-slate-300 w-12 shrink-0 tabular-nums">
                      {Math.round(b.min * 100)}–{Math.round(b.max * 100)}%
                    </span>
                    <div className="flex-1 h-3 rounded-full bg-slate-800/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${binColor(b.ratePct)} transition-all`}
                        style={{ width: binBarWidth(b.ratePct) }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 w-12 shrink-0 text-right tabular-nums">
                      {b.total > 0 ? `${b.converted}/${b.total} · ${b.ratePct}%` : 'sin datos'}
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {/* Últimas predicciones etiquetadas */}
          {ps && ps.recent && ps.recent.length > 0 && (
            <SectionCard
              title="Últimas predicciones"
              subtitle="Los turnos más recientes del chat y su resultado"
              icon={<Gauge className="w-4 h-4" />}
            >
              <div className="space-y-1.5">
                {ps.recent.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 bg-slate-950/60 rounded-xl px-3 py-2 border border-slate-800/60"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-200 truncate">
                        {r.predictedAction || 'Acción recomendada'}
                      </p>
                      <p className="text-[9px] text-slate-500">{shortDate(r.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {typeof r.probability === 'number' && (
                        <span className="text-[10px] font-extrabold text-blue-400 bg-blue-500/10 rounded-full px-2 py-0.5 tabular-nums">
                          prob {Math.round(r.probability * 100)}%
                        </span>
                      )}
                      {typeof r.conviction === 'number' && (
                        <span className="text-[10px] font-extrabold text-fuchsia-400 bg-fuchsia-500/10 rounded-full px-2 py-0.5 tabular-nums">
                          conv {Math.round(r.conviction * 100)}%
                        </span>
                      )}
                      {outcomeBadge(r.outcome)}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {!ps?.total && !cs?.count && (
            <SectionCard title="Aprendizaje del Asesor" icon={<Brain className="w-4 h-4" />}>
              <EmptyState text="El aprendizaje arranca con cada conversación del chat: se registra lo que la IA predice y se mide el contacto real. Este panel será el reporte de ese ciclo." />
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
};