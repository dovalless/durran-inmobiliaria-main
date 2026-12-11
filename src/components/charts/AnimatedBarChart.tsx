import React, { memo, useRef, useMemo } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';

export interface BarChartData {
  labels: string[];
  values: number[];
  unit: 'USD' | 'm²' | 'months' | 'score';
  colors?: string[];
  title: string;
  keyInsight?: string;
}

const CHART_COLORS = [
  '#0214a4',
  '#1e40af',
  '#3b82f6',
  '#60a5fa',
  '#93c5fd',
  '#dbeafe',
];

const formatValue = (v: number, unit: BarChartData['unit']): string => {
  if (unit === 'USD') return `$${v.toLocaleString()}`;
  if (unit === 'm²') return `${v.toLocaleString()} m²`;
  if (unit === 'months') return `${v} m`;
  if (unit === 'score') return `${v}/100`;
  return String(v);
};

/** Gradiente vertical por barra: de un tono claro acromático del color a la marca. */
function barGradient(id: string, base: string): React.ReactNode {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
      <stop offset="35%" stopColor={base} stopOpacity="0.9" />
      <stop offset="100%" stopColor={base} />
    </linearGradient>
  );
}

export const AnimatedBarChart = memo(function AnimatedBarChart({
  data,
  height = 220,
  showInsight = true,
}: {
  data: BarChartData;
  height?: number;
  showInsight?: boolean;
}) {
  const reduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { once: true, margin: '-40px' });
  const maxValue = useMemo(() => Math.max(...data.values, 1), [data.values]);

  // Reduced motion: no animation delay / stagger
  const delay = reduced ? 0 : 0.08;

  return (
    <div
      ref={containerRef}
      className="luxury-glass rounded-2xl p-5 border border-white/60 shadow-lg relative overflow-hidden"
      style={{ minHeight: height }}
    >
      <div className="pointer-events-none absolute -top-10 -right-10 w-40 h-40 rounded-full bg-blue-500/10 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-12 -left-8 w-44 h-44 rounded-full bg-indigo-400/10 blur-2xl" />

      <div className="mb-4 relative">
        <h4 className="font-display font-bold text-slate-900 text-sm tracking-wide">{data.title}</h4>
        {showInsight && data.keyInsight && (
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{data.keyInsight}</p>
        )}
      </div>

      <svg
        width="100%"
        height={height - 60}
        viewBox={`0 0 ${data.labels.length * 50 + 40} ${height - 60}`}
        preserveAspectRatio="none"
        className="w-full h-full relative"
      >
        <defs>
          {/* Glow suave para las barras */}
          <filter id="barGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Grid lines */}
        {[0.25, 0.5, 0.75, 1].map((p) => (
          <motion.line
            key={p}
            x1={20}
            y1={20 + (height - 80) * (1 - p)}
            x2={20 + data.labels.length * 50}
            y2={20 + (height - 80) * (1 - p)}
            stroke="currentColor"
            strokeOpacity="0.06"
            strokeWidth="1"
            initial={{ opacity: 0 }}
            animate={inView ? { opacity: 1 } : {}}
            transition={{ delay: 0.2 + p * 0.05, duration: 0.4 }}
          />
        ))}

        {/* Bars */}
        {data.labels.map((label, i) => {
          const value = data.values[i];
          const barHeight = ((height - 80) * value) / maxValue;
          const x = 20 + i * 50;
          const y = height - 60 - barHeight;
          const w = 34;
          const base = data.colors?.[i] || CHART_COLORS[i % CHART_COLORS.length];
          const gid = `barGrad-${i}`;

          return (
            <g key={label}>
              <defs>{barGradient(gid, base)}</defs>

              {/* Base fantasma para un efecto de "crecimiento" */}
              {!reduced && inView && (
                <motion.rect
                  x={x}
                  y={height - 60}
                  width={w}
                  height={0}
                  rx={4}
                  ry={4}
                  fill={base}
                  opacity={0.08}
                  initial={{ height: 0 }}
                  animate={{ height: barHeight }}
                  transition={{ duration: 0.5, delay: i * delay }}
                />
              )}

              {/* Barra animada con gradiente */}
              <motion.rect
                x={x}
                y={height - 60}
                width={w}
                height={0}
                rx={4}
                ry={4}
                fill={`url(#${gid})`}
                opacity={0.96}
                filter="url(#barGlow)"
                initial={{ height: 0, y: height - 60 }}
                animate={inView ? { height: barHeight, y } : {}}
                transition={{ type: 'spring', stiffness: 180, damping: 20, delay: i * delay }}
                whileHover={{ scaleY: 1.03, originY: 1, opacity: 1, filter: 'drop-shadow(0 0 6px rgba(2,20,164,0.35))' }}
                style={{ cursor: 'pointer' }}
              />

              {/* Valor sobre la barra */}
              <motion.text
                x={x + w / 2}
                y={y - 8}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="#0214a4"
                fontFamily="'Playfair Display', 'Cormorant Garamond', Georgia, serif"
                initial={{ opacity: 0, y: 10 }}
                animate={inView ? { opacity: 1, y: 0 } : {}}
                transition={{ delay: 0.3 + i * delay, duration: 0.3 }}
              >
                {formatValue(value, data.unit)}
              </motion.text>

              {/* Etiqueta inferior */}
              <motion.text
                x={x + w / 2}
                y={height - 32}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
                fontWeight="500"
                initial={{ opacity: 0, y: 8 }}
                animate={inView ? { opacity: 1, y: 0 } : {}}
                transition={{ delay: 0.35 + i * delay, duration: 0.3 }}
              >
                {label.length > 12 ? label.slice(0, 11) + '…' : label}
              </motion.text>
            </g>
          );
        })}
      </svg>
    </div>
  );
});

AnimatedBarChart.displayName = 'AnimatedBarChart';
