import { HouseProject } from '../../types';
import { getDisplayPriceUSD } from '../../lib/format';

export { AnimatedBarChart } from './AnimatedBarChart';
export type { BarChartData } from './AnimatedBarChart';
export { AnimatedRadialGauge, RadialGaugeRow } from './AnimatedRadialGauge';
export type { RadialGaugeData } from './AnimatedRadialGauge';
export { AnimatedScatterChart } from './AnimatedScatterChart';
export type { ScatterChartData, ScatterPoint } from './AnimatedScatterChart';
export { AnimatedCounter } from './AnimatedCounter';
export type { CounterData } from './AnimatedCounter';
export { ChartsPanel, MiniCharts } from './ComparisonVisuals';

/**
 * Precio en USD de una obra, NORMALIZADO a USD aunque el catálogo la cotice en
 * DOP (reutiliza getDisplayPriceUSD). Sin esto, las obras en RD$ daban $0 en
 * las gráficas (barras vacías) y los gráficos "no tenían sentido".
 */
export function housePriceUSD(h: HouseProject): number {
  return getDisplayPriceUSD(h) || 0;
}

/** Construye datos para el gráfico de barras de precios del comparator / asesor. */
export function buildPriceBarData(houses: HouseProject[], title = 'Precio / Presupuesto'): {
  labels: string[];
  values: number[];
  unit: 'USD';
  colors: string[];
  title: string;
} {
  const short = houses.map((h) => (h.title || '').split(' ').slice(0, 2).join(' ') || 'Obra');
  return {
    labels: short,
    values: houses.map((h) => housePriceUSD(h) || 0),
    unit: 'USD',
    colors: houses.map((_, i) => ['#0214a4', '#3b82f6', '#60a5fa', '#93c5fd'][i % 4]),
    title,
  };
}

/** Construye datos para el scatter precio (Y) vs superficie (X), tamaño = dormitorios. */
export function buildScatterData(
  houses: HouseProject[],
  title = 'Precio vs Superficie'
) {
  return {
    title,
    xLabel: 'Superficie (m²)',
    yLabel: 'Precio (USD)',
    points: houses.map((h, i) => ({
      x: h.totalAreaM2 || 0,
      y: housePriceUSD(h) || 0,
      r: 4 + (h.bedrooms || 1) * 3,
      label: (h.title || '').split(' ')[0] || `#${i + 1}`,
      color: ['#2b6cb0', '#3b82f6', '#0ea5e9', '#06b6d4'][i % 4],
    })),
  };
}

/**
 * Índice de Valor DURÁN (0–100): combina atributos REALES de la obra
 * (dormitorios, baños, plantas, eficiencia, garaje, superficie). Transparente
 * y basado en datos del catálogo, pensado para ayudar a comparar.
 */
export function computeValueScore(h: HouseProject): number {
  let score = 40;
  score += Math.min(4, h.bedrooms || 0) * 6;
  score += Math.min(4, h.bathrooms || 0) * 5;
  score += Math.min(4, h.floors || 1) * 4;
  score += (h.garageCapacity || 0) * 3;
  const rating = (h.energyRating || '').toUpperCase();
  score += rating.startsWith('A+') ? 14 : rating.startsWith('A') ? 10 : rating.startsWith('B') ? 6 : 3;
  score += Math.min(10, (h.totalAreaM2 || 0) / 20);
  return Math.max(10, Math.min(98, Math.round(score)));
}

/** Construye los gauges radiales (índice de valor) del comparator. */
export function buildGaugeData(houses: HouseProject[]) {
  const pairs: [string, string][] = [
    ['#0214a4', '#93c5fd'],
    ['#3b82f6', '#93c5fd'],
    ['#0ea5e9', '#93c5fd'],
    ['#06b6d4', '#93c5fd'],
  ];
  return houses.map((h, i) => ({
    value: computeValueScore(h),
    max: 100,
    label: (h.title || '').split(' ').slice(0, 2).join(' ') || `Obra ${i + 1}`,
    gradient: pairs[i % pairs.length],
  }));
}
