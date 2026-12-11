import React from 'react';
import { Building2, Flame } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState } from './ui';
import { BarList } from './BarList';
import { DonutChart } from './charts';

/**
 * INTERÉS — qué atrae a los visitantes: ranking de propiedades + nivel de
 * intención de compra del muñeco persistente (email_subscribers).
 */
export const InteresAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();

  const levelLabels: Record<string, string> = {
    cold: 'Frío',
    warm: 'Tibio',
    hot: 'Caliente',
    very_hot: 'Muy caliente',
  };

  const levelColor: Record<string, string> = {
    cold: '#64748b',
    warm: '#f59e0b',
    hot: '#f97316',
    very_hot: '#ef4444',
  };

  const byLevel = Object.entries(data?.byLevel || {});

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Interés"
        subtitle="Lo que más atrae a tus visitantes"
        icon={<Building2 className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}

      {data && !loading && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Top propiedades"
              subtitle="Vistas + contactos + favoritos en el periodo"
              icon={<Flame className="w-4 h-4" />}
            >
              <BarList
                color="#3b82f6"
                items={(data.houseRanking || []).map((h) => ({
                  id: h.id,
                  label: h.title || h.id,
                  sub: h.city ? h.city : undefined,
                  value: h.interest,
                }))}
              />
            </SectionCard>

            <SectionCard
              title="Nivel de intención de compra"
              subtitle="Cómo se distribuye el muñeco de tus suscriptores (muy calientes → fríos)"
              icon={<Flame className="w-4 h-4" />}
              glow
              note="El 'muñeco' es la estimación automática de qué tan cerca está cada suscriptor de comprar, según lo que hace en la web (ver, contactar, favoritos)."
            >
              {byLevel.length > 0 ? (
                <DonutChart
                  data={byLevel
                    .map(([level, count]) => ({
                      label: levelLabels[level] || level,
                      value: (count as number) || 0,
                      color: levelColor[level] || '#3b82f6',
                    }))
                    .filter((s) => s.value > 0)}
                  centerLabel="suscriptores"
                />
              ) : (
                <EmptyState text="Aún no hay suscriptores con nivel de intención calculado." />
              )}
            </SectionCard>
          </div>

          {data.hotLeads.length > 0 && (
            <SectionCard title="Leads más calientes" subtitle="Suscripción al interés inmediato de compra">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.hotLeads.slice(0, 6).map((lead, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 bg-slate-950/60 rounded-xl px-3 py-2 border border-slate-800/60">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-200 truncate">
                        {lead.name || lead.email}
                      </p>
                      <p className="text-[9px] text-slate-500 truncate">{lead.email}</p>
                    </div>
                    <span
                      className={`text-[9px] font-extrabold uppercase rounded-full px-2 py-0.5 shrink-0 ${
                        lead.level === 'very_hot' || lead.level === 'hot'
                          ? 'bg-red-500/10 text-red-400'
                          : 'bg-amber-500/10 text-amber-400'
                      }`}
                    >
                      {lead.level || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
};