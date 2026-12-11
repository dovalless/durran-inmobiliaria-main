import React, { memo, useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { HouseProject } from '../../types';
import {
  AnimatedBarChart,
  AnimatedScatterChart,
  RadialGaugeRow,
  AnimatedCounter,
  buildPriceBarData,
  buildScatterData,
  buildGaugeData,
  housePriceUSD,
} from './index';

/**
 * Piezas visuales reutilizables para "vender" con datos: fila de medidores del
 * Índice de Valor DURÁN + barras de precio + dispersión precio/superficie +
 * contadores clave. Los datos se construyen desde el catálogo real con los
 * builders de `charts/index.ts` (sin re-inventar lógica).
 */

/** Variante completa para el Comparador. */
export const ChartsPanel = memo(function ChartsPanel({
  houses,
  className = '',
}: {
  houses: HouseProject[];
  className?: string;
}) {
  const gaugeData = useMemo(() => buildGaugeData(houses), [houses]);
  const barData = useMemo(() => buildPriceBarData(houses), [houses]);
  const scatterData = useMemo(() => buildScatterData(houses), [houses]);

  const avgArea = houses.length
    ? Math.round(houses.reduce((a, h) => a + (h.totalAreaM2 || 0), 0) / houses.length)
    : 0;
  const maxBedrooms = houses.length
    ? Math.max(...houses.map((h) => h.bedrooms || 0))
    : 0;
  // "Plazo de obra" sólo se muestra cuando ALGUNA obra tiene un valor real
  // cargado (desde el admin); si todas son 0/desconocido, se oculta.
  const anyBuildTime = houses.some((h) => (h.buildTimeMonths || 0) > 0);
  const minBuild = anyBuildTime
    ? Math.min(...houses.map((h) => (h.buildTimeMonths || 0)).filter((v) => v > 0))
    : 0;

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Contadores clave */}
      <div className={`grid gap-3 ${anyBuildTime ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <div className="luxury-glass rounded-2xl p-3">
          <AnimatedCounter data={{ value: avgArea, suffix: ' m²', label: 'Superficie media' }} />
        </div>
        <div className="luxury-glass rounded-2xl p-3">
          <AnimatedCounter data={{ value: maxBedrooms, suffix: ' dorms', label: 'Máx. dormitorios' }} />
        </div>
        {anyBuildTime && (
          <div className="luxury-glass rounded-2xl p-3">
            <AnimatedCounter data={{ value: minBuild, suffix: ' meses', label: 'Obra más rápida' }} />
          </div>
        )}
      </div>

      {/* Índice de Valor DURÁN */}
      <div className="luxury-glass rounded-2xl p-5 border border-white/60 shadow-lg">
        <h4 className="font-display font-bold text-slate-900 text-sm tracking-wide mb-4">
          Índice de Valor DURÁN
          <span className="ml-2 text-[10px] font-mono font-semibold text-blue-600 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full align-middle">
            0 – 100
          </span>
        </h4>
        <RadialGaugeRow gauges={gaugeData} />
      </div>

      {/* Barras + dispersión */}
      <div className="grid md:grid-cols-2 gap-4">
        <AnimatedBarChart data={barData} height={230} />
        <AnimatedScatterChart data={scatterData} width={420} height={240} />
      </div>
    </div>
  );
});

ChartsPanel.displayName = 'ChartsPanel';

/** Variante compacta para caber en el ancho del chat (420px). */
export const MiniCharts = memo(function MiniCharts({
  houses,
  className = '',
}: {
  houses: HouseProject[];
  className?: string;
}) {
  const gaugeData = useMemo(() => buildGaugeData(houses), [houses]);
  const barData = useMemo(() => buildPriceBarData(houses), [houses]);

  const bestIndex = useMemo(() => {
    if (!houses.length) return null;
    return houses.reduce((best, h, i) => {
      const score = buildGaugeData([h])[0].value;
      return !best || score > best.score ? { score, index: i, house: h } : best;
    }, null as { score: number; index: number; house: HouseProject } | null);
  }, [houses]);

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="luxury-glass rounded-xl p-3 border border-white/60 shadow-md">
        <div className="flex items-center gap-1.5 mb-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
          <TrendingUp className="w-3 h-3 text-blue-600" />
          Índice de Valor DURÁN
        </div>
        <RadialGaugeRow gauges={gaugeData} />
      </div>

      <div className="luxury-glass rounded-xl p-3 border border-white/60 shadow-md">
        <AnimatedBarChart data={{ ...barData, keyInsight: undefined }} height={150} />
      </div>

      {bestIndex && (
        <div className="luxury-glass rounded-xl p-3 border border-white/60 shadow-md flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0214a4] to-indigo-600 flex items-center justify-center text-white shadow-lg shrink-0"
            aria-hidden
          >
            <span className="font-display font-black">{bestIndex.score}</span>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Mejor Índice de Valor</p>
            <p className="text-xs font-bold text-slate-800 truncate">{bestIndex.house.title}</p>
            <p className="text-[11px] text-blue-600 font-mono font-semibold">
              {housePriceUSD(bestIndex.house) > 0 ? `$${housePriceUSD(bestIndex.house).toLocaleString()}` : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

MiniCharts.displayName = 'MiniCharts';
