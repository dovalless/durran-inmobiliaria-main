import React from 'react';
import { Bell, Mail } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState } from './ui';
import { StackedBar } from './charts';

/**
 * ALERTAS — el motor de crecimiento en acción: qué alertas automáticas se
 * enviaron (dedupe por email/propiedad) y el estado del stock/preventa que
 * las dispara. 100 % condiciones reales, sin urgencia inventada.
 */
export const AlertsAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();

  const alertLabels: Record<string, string> = {
    stock_remaining_1: 'Stock bajo (1 unidad)',
    quote_follow_up: 'Seguimiento de cotización',
    pre_sale_alert: 'Preventa por expirar',
    other: 'Otras',
  };

  const byKind = Object.entries(data?.alerts || {})
    .map(([kind, count]) => ({
      id: kind,
      label: alertLabels[kind] || kind,
      value: count as number,
    }))
    .sort((a, b) => b.value - a.value);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Alertas"
        subtitle="Automatizaciones enviadas por el motor de crecimiento"
        icon={<Bell className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}

      {data && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard
            title="Alertas por tipo"
            subtitle={`${data.kpis.alertsTotal} correos automáticos en el periodo`}
            icon={<Mail className="w-4 h-4" />}
            glow
            note="Desglose visual de qué tipo de correo se envió más: stock bajo, seguimiento de cotización o preventa."
          >
            <StackedBar
              segments={byKind.map((k, i) => ({
                label: k.label,
                value: k.value,
                color: ['#f59e0b', '#8b5cf6', '#2dd4bf', '#3b82f6'][i % 4],
              }))}
            />
          </SectionCard>

          <SectionCard
            title="Por qué se disparan"
            subtitle="Condiciones reales detectadas hoy"
            icon={<Bell className="w-4 h-4" />}
          >
            <div className="space-y-4">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                  ⚠️ Stock bajo en propiedades
                </p>
                {data.stockLow.length > 0 ? (
                  <div className="space-y-1.5">
                    {data.stockLow.slice(0, 5).map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-slate-300 truncate">{s.title}</span>
                        <span className="text-[10px] font-extrabold text-amber-400 bg-amber-500/10 rounded-full px-2 py-0.5 shrink-0 tabular-nums">
                          Quedan {s.availableUnits}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">Sin stock crítico ahora mismo.</p>
                )}
              </div>

              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                  ⏰ Preventa por vencer (48 h)
                </p>
                {data.preSalesSoon.length > 0 ? (
                  <div className="space-y-1.5">
                    {data.preSalesSoon.slice(0, 5).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-3 text-[11px]">
                        <span className="text-slate-300 truncate">{p.title}</span>
                        <span className="text-[10px] font-bold text-red-400 shrink-0">
                          {new Date(p.deadline).toLocaleDateString('es', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">Sin preventas por vencer.</p>
                )}
              </div>

              {byKind.length === 0 && data.stockLow.length === 0 && data.preSalesSoon.length === 0 && (
                <EmptyState />
              )}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
};