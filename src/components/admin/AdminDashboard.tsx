import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Eye,
  FileText,
  Heart,
  MessageCircle,
  MousePointerClick,
  Timer,
  TrendingUp,
  Users,
  AlertTriangle,
} from 'lucide-react';
import {
  AnalyticsPeriod,
  ANALYTICS_PERIODS,
  AdminAnalyticsPayload,
  TrendDay,
  fetchAdminAnalytics,
} from '../../lib/admin-analytics';
import { KpiCard } from './KpiCard';
import { AreaChart } from './AreaChart';
import { BarList } from './BarList';
import { DonutChart, RadialGauge } from './charts';
import { SectionCard, fmtDwell, shortDate } from './ui';

/**
 * Dashboard del Centro de Mando (estética dark premium, animaciones fluidas).
 * Rangos de fecha como en paneles profesionales: la selección cambia la ventana
 * y calcula el delta (%) contra la ventana previa (fetch de 2× period).
 */

type TrendKey = keyof Pick<TrendDay, 'views' | 'contacts' | 'favorites' | 'whatsapp' | 'quote' | 'visit' | 'clicks'>;

const ALERT_LABELS: Record<string, string> = {
  stock_remaining_1: 'Stock bajo (1 unidad)',
  quote_follow_up: 'Seguimiento de cotización',
  pre_sale_alert: 'Preventa por expirar',
  other: 'Otras alertas',
};

export const AdminDashboard: React.FC = () => {
  const [period, setPeriod] = useState<AnalyticsPeriod>(30);
  const [data, setData] = useState<AdminAnalyticsPayload | null>(null);
  const [prevData, setPrevData] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const prevDays = Math.min(365, (period as number) * 2) as AnalyticsPeriod;
    Promise.all([fetchAdminAnalytics(period), fetchAdminAnalytics(prevDays)])
      .then(([cur, prev]) => {
        if (!alive) return;
        setData(cur);
        setPrevData(prev);
      })
      .catch((e: Error) => {
        if (!alive) return;
        setError(e?.message || 'Error al cargar las estadísticas.');
        setData(null);
        setPrevData(null);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period, refresh]);

  /** Delta % de una serie diaria contra la ventana previa (ambas de prevData.trend). */
  const deltaOf = useMemo(() => {
    const trend = prevData?.trend || [];
    const n = trend.length;
    return (key: TrendKey, windowDays: number): number | null => {
      if (n < windowDays * 2) return null;
      const cur = trend.slice(n - windowDays).reduce((a, t) => a + (t[key] || 0), 0);
      const prev = trend.slice(n - windowDays * 2, n - windowDays).reduce((a, t) => a + (t[key] || 0), 0);
      if (prev === 0) return null;
      return Math.round(((cur - prev) / prev) * 1000) / 10;
    };
  }, [prevData]);

  const charts = useMemo(() => {
    const t = data?.trend || [];
    const labels = t.map((d) => d.date);
    return {
      views: t.map((d) => d.views),
      contacts: t.map((d) => d.contacts),
      whatsapp: t.map((d) => d.whatsapp),
      quote: t.map((d) => d.quote),
      conversion: t.map((d) => d.whatsapp + d.quote),
    };
  }, [data]);

  const kpis = data?.kpis;
  const periodLabel = ANALYTICS_PERIODS.find((p) => p.days === period)?.label || `${period} días`;
  const contactTotal = (kpis?.whatsapp ?? 0) + (kpis?.quote ?? 0) + (kpis?.visit ?? 0) + (kpis?.favorites ?? 0);

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
        <SkeletonBar />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-48 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full">
        <div className="rounded-2xl bg-slate-900/70 border border-rose-500/20 p-8 text-center">
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-white mb-1">No se pudieron cargar las estadísticas</h3>
          <p className="text-xs text-slate-400 mb-4">{error}</p>
          <button
            onClick={() => setRefresh((r) => r + 1)}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      {/* Encabezado + selector de rango */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-blue-400" />
            Dashboard
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Actividad de los últimos {periodLabel.toLowerCase()} ·{' '}
            {kpis ? `${kpis.totalEvents.toLocaleString()} eventos registrados` : '—'}
          </p>
        </div>
        <div className="flex gap-1 bg-slate-900/80 border border-slate-800 rounded-xl p-1">
          {ANALYTICS_PERIODS.map((p) => (
            <button
              key={p.days}
              onClick={() => setPeriod(p.days)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all ${
                period === p.days
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI grid */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard
            label="Vistas de ficha"
            value={kpis.views}
            delta={deltaOf('views', period)}
            icon={Eye}
            accent="text-blue-400 bg-blue-500/10"
            hint="Aperturas de propiedades"
          />
          <KpiCard
            label="Contactos"
            value={kpis.contacts}
            delta={deltaOf('contacts', period)}
            icon={Users}
            accent="text-indigo-400 bg-indigo-500/10"
            hint="Formularios de contacto"
          />
          <KpiCard
            label="WhatsApp"
            value={kpis.whatsapp}
            delta={deltaOf('whatsapp', period)}
            icon={MessageCircle}
            accent="text-emerald-400 bg-emerald-500/10"
            hint="Clics en botones WhatsApp"
          />
          <KpiCard
            label="Cotizaciones"
            value={kpis.quote}
            delta={deltaOf('quote', period)}
            icon={FileText}
            accent="text-amber-400 bg-amber-500/10"
            hint="Solicitudes de precio"
          />
          <KpiCard
            label="Favoritos"
            value={kpis.favorites}
            delta={deltaOf('favorites', period)}
            icon={Heart}
            accent="text-rose-400 bg-rose-500/10"
            hint="Propiedades marcadas"
          />
          <KpiCard
            label="Tasa de conversión"
            value={kpis.ctr}
            suffix="%"
            icon={MousePointerClick}
            accent="text-violet-400 bg-violet-500/10"
            hint={`${kpis.ctaClicks} clics / ${kpis.ctaImpressions} impresiones de CTA`}
          />
          <KpiCard
            label="Tiempo medio en ficha"
            value={kpis.avgDwellSec}
            format={(v) => fmtDwell(Math.round(v))}
            icon={Timer}
            accent="text-cyan-400 bg-cyan-500/10"
            hint={`${kpis.dwellTotalSec.toLocaleString()}s acumulados`}
          />
          <KpiCard
            label="Visitas presenciales"
            value={kpis.visit}
            delta={deltaOf('visit', period)}
            icon={Building2}
            accent="text-teal-400 bg-teal-500/10"
            hint="Solicitudes de visita"
          />
        </div>
      )}

      {/* Gráficas de tendencia */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard
          title="Vistas diarias"
          subtitle="Tendencia en el periodo"
          icon={<Eye className="w-4 h-4" />}
        >
          <AreaChart data={charts.views} color="#3b82f6" labels={data?.trend.map((t) => t.date)} id="vistas" />
          <ChartLabels data={data?.trend || []} />
        </SectionCard>

        <SectionCard
          title="Contactos diarios"
          subtitle="Interés directo por las propiedades"
          icon={<Users className="w-4 h-4" />}
        >
          <AreaChart data={charts.contacts} color="#818cf8" labels={data?.trend.map((t) => t.date)} id="contactos" />
          <ChartLabels data={data?.trend || []} />
        </SectionCard>

        <SectionCard
          title="Conversión: WhatsApp + Cotizaciones"
          subtitle="Acciones que acercan la venta"
          icon={<MessageCircle className="w-4 h-4" />}
        >
          <AreaChart data={charts.conversion} color="#34d399" labels={data?.trend.map((t) => t.date)} id="conversion" />
          <ChartLabels data={data?.trend || []} />
        </SectionCard>
      </div>

      {/* Composición + medidor — Quantum Premium */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Composición de contactos"
          subtitle="Qué tipo de contacto genera cada interacción"
          icon={<MessageCircle className="w-4 h-4" />}
          glow
          note="Qué canal atrae más: WhatsApp, cotizar precio o pedir visita. El segmento más grande es tu canal más fuerte."
        >
          <DonutChart
            data={[
              { label: 'WhatsApp', value: kpis?.whatsapp ?? 0, color: '#34d399', glow: true },
              { label: 'Cotizaciones', value: kpis?.quote ?? 0, color: '#f59e0b' },
              { label: 'Visitas', value: kpis?.visit ?? 0, color: '#2dd4bf' },
              { label: 'Favoritos', value: kpis?.favorites ?? 0, color: '#f43f5e' },
            ]}
            centerLabel="contactos"
            centerValue={contactTotal.toLocaleString()}
          />
        </SectionCard>

        <SectionCard
          title="Tasa de conversión"
          subtitle="Clics sobre impresiones de CTA (cuánta gente hace clic)"
          icon={<MousePointerClick className="w-4 h-4" />}
          glow
          note="Es el % de personas que, al ver un botón de acción, decide hacer clic. Arriba de 5% es un muy buen resultado."
        >
          <div className="flex items-center justify-center py-2">
            <RadialGauge
              value={kpis?.ctr ?? 0}
              max={30}
              suffix="%"
              label="conversión de CTA"
            />
          </div>
        </SectionCard>
      </div>

      {/* Ranking + alertas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Top propiedades"
          subtitle="Las que más interés generan (vistas + contactos + favoritos)"
          icon={<Building2 className="w-4 h-4" />}
        >
          <BarList
            color="#3b82f6"
            items={(data?.houseRanking || []).map((h) => ({
              id: h.id,
              label: h.title || h.id,
              sub: h.city ? `${h.city}` : undefined,
              value: h.interest,
            }))}
          />
        </SectionCard>

        <SectionCard
          title="Alertas automáticas"
          subtitle={`${kpis?.alertsTotal ?? 0} enviadas en el periodo`}
          icon={<Bell className="w-4 h-4" />}
        >
          <BarList
            color="#f59e0b"
            items={Object.entries(data?.alerts || {})
              .map(([kind, value]) => ({
                id: kind,
                label: ALERT_LABELS[kind] || kind,
                value: value as number,
              }))
              .sort((a, b) => b.value - a.value)}
          />
        </SectionCard>
      </div>

      {/* Stock bajo + preventa */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Stock bajo"
          subtitle="Propiedades con pocas unidades disponibles (datos reales)"
          icon={<AlertTriangle className="w-4 h-4" />}
        >
          {(data?.stockLow.length ?? 0) > 0 ? (
            <ul className="space-y-2.5">
              {(data?.stockLow || []).slice(0, 8).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-200 truncate">{s.title}</p>
                    <p className="text-[9px] text-slate-500">{s.city || 'Sin ciudad'}</p>
                  </div>
                  <span className="text-[10px] font-extrabold text-amber-400 bg-amber-500/10 rounded-full px-2 py-0.5 shrink-0 tabular-nums">
                    Quedan {s.availableUnits}
                    {s.totalUnits ? ` de ${s.totalUnits}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500 py-4 text-center">Ninguna propiedad con stock crítico.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Preventa por vencer"
          subtitle="Cierra pronto su preventa (48 h)"
          icon={<Timer className="w-4 h-4" />}
        >
          {(data?.preSalesSoon.length ?? 0) > 0 ? (
            <ul className="space-y-2.5">
              {(data?.preSalesSoon || []).slice(0, 8).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3">
                  <p className="text-[11px] font-semibold text-slate-200 truncate">{s.title}</p>
                  <span className="text-[10px] font-bold text-red-400 truncate">
                    {shortDate(s.deadline)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500 py-4 text-center">Sin preventas por vencer.</p>
          )}
        </SectionCard>
      </div>
    </div>
  );
};

/** Etiquetas de fechas bajo cada gráfica. */
const ChartLabels: React.FC<{ data: TrendDay[] }> = ({ data }) => {
  if (!data.length) return null;
  return (
    <div className="flex items-center justify-between mt-1 text-[9px] text-slate-500 font-semibold">
      <span>{shortDate(data[0].date)}</span>
      <span>{shortDate(data[data.length - 1].date)}</span>
    </div>
  );
};

const SkeletonBar: React.FC = () => (
  <div className="flex items-center justify-between gap-4 flex-wrap">
    <div className="h-8 w-48 rounded-xl bg-slate-900/60 border border-slate-800 animate-pulse" />
    <div className="h-9 w-64 rounded-xl bg-slate-900/60 border border-slate-800 animate-pulse" />
  </div>
);