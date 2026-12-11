import React from 'react';
import { MessageCircle, FileText, Building2, MousePointerClick, GitCompareArrows, DoorOpen, Users, Brain, Target } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState } from './ui';
import { KpiCard } from './KpiCard';
import { BarList } from './BarList';
import { FunnelChart, RadialGauge } from './charts';
import { AreaChart } from './AreaChart';

/**
 * CONVERSIÓN — el embudo medible: qué CTA, qué origen y qué acción mueven al
 * visitante hacia WhatsApp / cotización / visita. Todo con datos reales
 * (conversion_events), nunca inventado.
 */
export const ConversionAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();

  const variantLabels: Record<string, string> = {
    PERSONALIZED: 'Personalizado',
    QUOTE_FIRST: 'Cotizar primero',
    VISIT_FIRST: 'Visita primero',
    URGENCY: 'Urgencia real',
    AVAILABILITY: 'Disponibilidad real',
  };

  const sourceLabels: Record<string, string> = {
    chat: 'Chat IA',
    compare: 'Comparador',
    email: 'Email',
    calculator: 'Calculadora',
    modal: 'Ficha',
    hero: 'Portada',
    house_card: 'Card',
  };

  const byVariant = Object.entries(data?.byVariant || {}) as Array<
    [string, { impressions: number; clicks: number; events: number }]
  >;
  const bySource = Object.entries(data?.bySource || {}) as Array<[string, number]>;

  /* Conversión real: cruce de personas únicas (interés + conversión + búsquedas). */
  const visitors = data?.kpis.visitors ?? 0;
  const leads = data?.kpis.leads ?? 0;
  const conversionPct: number | null = data?.kpis.visitorConversionPct ?? null;
  const advisorRate: number | null = data?.predictionStats?.conversionRatePct ?? null;
  const convMean: number | null = data?.convictionStats?.mean ?? null;
  const leadTrend = (data?.trend || []).map((d) => d.whatsapp + d.quote + d.visit);
  const trendLabels = (data?.trend || []).map((d) => d.date.slice(5, 10));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Conversión"
        subtitle="Embudo: impresión → clic → WhatsApp / cotización / visita"
        icon={<GitCompareArrows className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}

      {data && !loading && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <KpiCard
              label="WhatsApp"
              value={data.kpis.whatsapp}
              icon={MessageCircle}
              accent="text-emerald-400 bg-emerald-500/10"
              hint="Contactos por WhatsApp"
            />
            <KpiCard
              label="Cotizaciones"
              value={data.kpis.quote}
              icon={FileText}
              accent="text-amber-400 bg-amber-500/10"
              hint="Solicitudes de precio"
            />
            <KpiCard
              label="Visitas presenciales"
              value={data.kpis.visit}
              icon={Building2}
              accent="text-teal-400 bg-teal-500/10"
              hint="Solicitudes de visita"
            />
            <KpiCard
              label="Tasa de conversión"
              value={data.kpis.ctr}
              suffix="%"
              icon={MousePointerClick}
              accent="text-violet-400 bg-violet-500/10"
              hint={`${data.kpis.ctaClicks} clics / ${data.kpis.ctaImpressions} impresiones`}
            />
          </div>

          {/* Embudo de conversión — Quantum Premium */}
          <SectionCard
            title="Embudo de conversión"
            subtitle="De las impresiones hasta la acción que acerca la venta"
            icon={<GitCompareArrows className="w-4 h-4" />}
            glow
            note="Cada barra muestra cuántas personas llegaron al siguiente paso. Si entre 'Clics' y 'Contactos' se pierden muchos, revisa el texto del botón."
          >
            <FunnelChart
              steps={[
                { label: 'Impresiones de CTA', value: data.kpis.ctaImpressions, color: '#3b82f6' },
                { label: 'Clics', value: data.kpis.ctaClicks, color: '#8b5cf6' },
                { label: 'Contactos que avanzan', value: data.kpis.whatsapp + data.kpis.quote + data.kpis.visit, color: '#34d399' },
              ]}
            />
          </SectionCard>

          {/* Conversión real: visitantes únicos → avance + tasa del Asesor */}
          {(visitors > 0 || conversionPct != null || advisorRate != null || convMean != null) && (
            <SectionCard
              title="Tasa de conversión real y del Asesor"
              subtitle="De visitantes únicos a quienes tocan WhatsApp / cotizan / piden visita"
              icon={<Target className="w-4 h-4" />}
              glow
              note="La tasa real cruza personas únicas (búsquedas + fichas + CTA): cuántas de cada 10 visitantes avanzan. La del Asesor mide de cada 10 chats cuántos acaban tocando WhatsApp, con la convicción media que la IA reportó al contactar."
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
                <div className="flex flex-col items-center">
                  {conversionPct != null ? (
                    <>
                      <RadialGauge value={conversionPct} max={100} suffix="%" label="visitan y avanzan" />
                      <p className="text-[10px] text-slate-400 mt-2 text-center max-w-[150px]">
                        {visitors > 0
                          ? `${leads} de ${visitors} visitantes únicos`
                          : `${leads} lead sobre ${visitors} visitantes`}
                      </p>
                    </>
                  ) : (
                    <EmptyState text="Sin visitantes ni avance en el periodo." />
                  )}
                </div>

                <div className="lg:col-span-2 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Avance diario (WhatsApp + cotización + visita)
                  </p>
                  {leadTrend.some((n) => n > 0) ? (
                    <AreaChart data={leadTrend} color="#34d399" labels={trendLabels} id="conv-real" />
                  ) : (
                    <EmptyState text="Aún no hay avances (WhatsApp/cotización/visita) en este periodo." />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
                <FramingChip
                  label="Conversión del sitio"
                  text={conversionPct != null ? (conversionPct / 10).toFixed(1) : '—'}
                  unit="de cada 10 visitantes entran a cotizar ó tocan WS"
                  icon={<Users className="w-3.5 h-3.5" />}
                  accent="text-blue-400 bg-blue-500/10"
                />
                <FramingChip
                  label="Conversión del Asesor"
                  text={advisorRate != null ? (advisorRate / 10).toFixed(2) : '—'}
                  unit="de cada 10 chats tocan WhatsApp"
                  icon={<MessageCircle className="w-3.5 h-3.5" />}
                  accent="text-emerald-400 bg-emerald-500/10"
                />
                <FramingChip
                  label="Convicción media"
                  text={convMean != null ? (convMean * 100).toFixed(1) : '—'}
                  unit="% convencidos al agendar/contactar"
                  icon={<Brain className="w-3.5 h-3.5" />}
                  accent="text-fuchsia-400 bg-fuchsia-500/10"
                />
              </div>
            </SectionCard>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Rendimiento por variante de CTA"
              subtitle="Impresiones, clics y CTR del test A/B real"
              icon={<GitCompareArrows className="w-4 h-4" />}
            >
              {byVariant.length > 0 ? (
                <div className="space-y-3">
                  {byVariant.map(([variant, v]) => {
                    const ctr = v.impressions > 0 ? Math.round((v.clicks / v.impressions) * 1000) / 10 : 0;
                    return (
                      <div key={variant} className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-slate-200 truncate">
                            {variantLabels[variant] || variant}
                          </p>
                          <p className="text-[9px] text-slate-500">
                            {v.clicks} clics · {v.impressions} impresiones
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-extrabold rounded-full px-2 py-0.5 shrink-0 tabular-nums ${
                            ctr > 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-500'
                          }`}
                        >
                          {ctr}% CTR
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState text="Aún no hay impresiones ni clics de CTA en este periodo." />
              )}
            </SectionCard>

            <SectionCard
              title="Origen de la conversión"
              subtitle="Dónde ocurrió la acción (atribución)"
              icon={<DoorOpen className="w-4 h-4" />}
            >
              <BarList
                color="#34d399"
                items={bySource
                  .map(([source, count]) => ({
                    id: source,
                    label: sourceLabels[source] || source,
                    value: count as number,
                  }))
                  .sort((a, b) => b.value - a.value)}
              />
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
};

/** Chip de lectura rápida: "de cada 10 …" con icono y acento propio. */
const FramingChip: React.FC<{
  label: string;
  text: string;
  unit: string;
  icon: React.ReactNode;
  accent: string;
}> = ({ label, text, unit, icon, accent }) => (
  <div className="rounded-xl bg-slate-900/60 border border-slate-800 px-3 py-2.5">
    <div className="flex items-center justify-between gap-2 mb-1">
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <span className={`rounded-full p-1 ${accent}`}>{icon}</span>
    </div>
    <p className="text-lg font-extrabold text-slate-100 leading-none tabular-nums">{text}</p>
    <p className="text-[9px] text-slate-500 mt-1">{unit}</p>
  </div>
);