import React from 'react';
import { Users, Zap, Activity } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState } from './ui';
import { RadialGauge, StackedBar } from './charts';

/**
 * LEADS — el asesor ve en un vistazo quién está listo para contactar:
 * leads calientes con nivel de intención, etapa del embudo y disposición a
 * comprar (computed por el cron sync-subscriber-profiles).
 */
export const LeadsAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();

  const stageLabels: Record<string, string> = {
    discovering: 'Descubriendo',
    comparing: 'Comparando',
    evaluating: 'Evaluando',
    ready_to_contact: 'Listo para contactar',
    conversion_ready: 'Listo para comprar',
  };

  const readinessLabels: Record<string, string> = {
    LOW: 'Baja',
    MEDIUM: 'Media',
    HIGH: 'Alta',
    READY: 'Listo',
  };

  const readinessColor: Record<string, string> = {
    LOW: 'bg-slate-800 text-slate-400',
    MEDIUM: 'bg-amber-500/10 text-amber-400',
    HIGH: 'bg-orange-500/10 text-orange-400',
    READY: 'bg-emerald-500/10 text-emerald-400',
  };

  const byReadiness = Object.entries(data?.byReadiness || {});

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Leads"
        subtitle="Interesados listos para la conversión"
        icon={<Zap className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}

      {data && !loading && (
        <>
          {data.hotLeads.length > 0 ? (
            <SectionCard
              title="Leads calientes"
              subtitle={`${data.hotLeads.length} con intención / disposición de compra alta`}
              icon={<Users className="w-4 h-4" />}
            >
              <div className="space-y-2">
                {data.hotLeads.map((lead, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 bg-slate-950/60 rounded-xl px-3 py-2.5 border border-slate-800/60"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-200 truncate">
                        {lead.name || 'Sin nombre'}
                      </p>
                      <p className="text-[9px] text-slate-500 truncate">{lead.email}</p>
                      {lead.stage && (
                        <p className="text-[9px] text-slate-400 mt-0.5 truncate">
                          {stageLabels[lead.stage] || lead.stage}
                          {lead.lastActivityAt
                            ? ` · actividad ${new Date(lead.lastActivityAt).toLocaleDateString('es', { day: 'numeric', month: 'short' })}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof lead.recentIntent === 'number' && lead.recentIntent > 0 && (
                        <span className="text-[10px] font-extrabold text-blue-400 bg-blue-500/10 rounded-full px-2 py-0.5 tabular-nums">
                          {lead.recentIntent} pts
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-extrabold uppercase rounded-full px-2 py-1 ${
                          readinessColor[lead.readiness || ''] || 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {lead.readiness ? readinessLabels[lead.readiness] || lead.readiness : lead.level || '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          ) : (
            <SectionCard title="Leads calientes" icon={<Users className="w-4 h-4" />}>
              <EmptyState text="Aún no hay leads con intención alta. El sistema los detectará con el comportamiento real." />
            </SectionCard>
          )}

          {/* Fila Quantum: concentración + disposición */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Concentración de leads calientes"
              subtitle="Del total de suscriptores, cuántos están listos para contactar"
              icon={<Zap className="w-4 h-4" />}
              glow
              note="Un % alto aquí significa que tu base está madura y lista; ahí es donde concentrar el seguimiento."
            >
              <div className="flex items-center justify-center py-2">
                <RadialGauge
                  value={data.hotLeads.length}
                  max={data.kpis.subscribersActive || 1}
                  suffix="%"
                  label="de suscriptores activos"
                />
              </div>
            </SectionCard>

            <SectionCard
              title="Disposición a comprar"
              subtitle="Distribución por readiness (suscriptores)"
              icon={<Activity className="w-4 h-4" />}
              note="Varios 'Listo' o 'Alta' → hay gente cerca de decidir. Varios 'Baja' → todavía están descubriendo."
            >
              {byReadiness.length > 0 ? (
                <StackedBar
                  segments={[
                    { label: 'Listo', value: byReadiness.find(([k]) => k === 'READY')?.[1] as number || 0, color: '#34d399' },
                    { label: 'Alta', value: byReadiness.find(([k]) => k === 'HIGH')?.[1] as number || 0, color: '#8b5cf6' },
                    { label: 'Media', value: byReadiness.find(([k]) => k === 'MEDIUM')?.[1] as number || 0, color: '#f59e0b' },
                    { label: 'Baja', value: byReadiness.find(([k]) => k === 'LOW')?.[1] as number || 0, color: '#3b82f6' },
                  ]}
                />
              ) : (
                <EmptyState text="Sin distribución de readiness todavía." />
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
};