import React from 'react';
import { Loader2 } from 'lucide-react';
import { ANALYTICS_PERIODS, AnalyticsPeriod } from '../../lib/admin-analytics';

/**
 * Primitivas de UI del "Centro de Mando" (estética dark premium).
 * Reutilizadas por todas las secciones de análisis del admin.
 */

/** Contenedor de sección: tarjeta con título + subtítulo + contenido. */
export const SectionCard: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  glow?: boolean; // borde/brightness pulsante (Quantum Premium)
  note?: string; // caption explicativo en lenguaje claro para el admin
}> = ({ title, subtitle, icon, children, className = '', glow = false, note }) => (
  <div
    className={`rounded-2xl bg-slate-900/70 border border-slate-800 p-5 shadow-xl shadow-black/20 ${glow ? 'glow-card' : ''} ${className}`}
  >
    <div className="flex items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="text-blue-300 shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-white truncate">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-400 mt-0.5 truncate">{subtitle}</p>}
        </div>
      </div>
    </div>
    {children}
    {note && (
      <p className="text-[10px] text-slate-400/80 italic mt-3 border-l-2 border-blue-500/30 pl-2 leading-relaxed">
        💡 {note}
      </p>
    )}
  </div>
);

/** Badge de delta (% frente al periodo anterior), estilo Instagram. */
export const DeltaBadge: React.FC<{ delta: number | null }> = ({ delta }) => {
  if (delta === null || !Number.isFinite(delta)) {
    return <span className="text-[10px] font-bold text-slate-500">—</span>;
  }
  const up = delta > 0;
  const flat = Math.abs(delta) < 0.05;
  if (flat) return <span className="text-[10px] font-bold text-slate-400">0%</span>;
  return (
    <span
      className={`text-[10px] font-extrabold flex items-center gap-0.5 ${
        up ? 'text-emerald-400' : 'text-rose-400'
      }`}
    >
      {up ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}%
    </span>
  );
};

/** Numero corto: 1234 → "1.2k", 1200000 → "1.2M". */
export function shortNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString();
}

/** Fecha ISO corta → "03 sep" */
export function shortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es', { month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

/** 123 s → "2m 03s" */
export function fmtDwell(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/** Estado de carga vacío (si no hay datos). */
export const EmptyState: React.FC<{ text?: string }> = ({ text = 'Sin datos en este periodo.' }) => (
  <div className="text-center py-8 text-xs text-slate-500">{text}</div>
);

/** Selector de rango de fechas (estilo paneles profesionales). */
export const PeriodChips: React.FC<{ period: AnalyticsPeriod; onChange: (p: AnalyticsPeriod) => void }> = ({
  period,
  onChange,
}) => (
  <div className="flex gap-1 bg-slate-900/80 border border-slate-800 rounded-xl p-1">
    {ANALYTICS_PERIODS.map((p) => (
      <button
        key={p.days}
        onClick={() => onChange(p.days)}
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
);

/** Encabezado de sección de análisis: título + subtítulo + selector de rango opcional. */
export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  period?: AnalyticsPeriod;
  onPeriodChange?: (p: AnalyticsPeriod) => void;
}> = ({ title, subtitle, icon, period, onPeriodChange }) => (
  <div className="flex items-start justify-between gap-4 flex-wrap">
    <div>
      <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
        {icon}
        {title}
      </h2>
      {subtitle && <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>}
    </div>
    {period !== undefined && onPeriodChange && (
      <PeriodChips period={period} onChange={onPeriodChange} />
    )}
  </div>
);

/** Carga de una sección (caja + skeletons). */
export const SectionLoading: React.FC = () => (
  <div className="h-24 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
);

/** Error de una sección con reintento. */
export const SectionError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div className="rounded-2xl bg-slate-900/70 border border-rose-500/20 p-8 text-center">
    <p className="text-xs text-slate-400 mb-4">{message}</p>
    <button
      onClick={onRetry}
      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center gap-2"
    >
      <Loader2 className="w-3.5 h-3.5" />
      Reintentar
    </button>
  </div>
);