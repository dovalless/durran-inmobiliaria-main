import React, { memo, useMemo, useRef } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';

export interface ScatterPoint {
  x: number; // superficie (m²)
  y: number; // precio (USD)
  r: number; // tamaño por dormitorios (px scale)
  label: string;
  color: string;
}

export interface ScatterChartData {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
  title: string;
  keyInsight?: string;
}

const COLORS = ['#0214a4', '#3b82f6', '#22c55e', '#f59e0b'];

export const AnimatedScatterChart = memo(function AnimatedScatterChart({
  data,
  width = 400,
  height = 260,
}: {
  data: ScatterChartData;
  width?: number;
  height?: number;
}) {
  const reduced = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inView = useInView(wrapRef, { once: true, margin: '-40px' });

  const { minX, maxX, minY, maxY } = useMemo(() => {
    const xs = data.points.map((p) => p.x);
    const ys = data.points.map((p) => p.y);
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }, [data.points]);

  const pad = 42;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  const toPlot = (p: ScatterPoint) => {
    const px = (p.x - minX === 0 && maxX - minX === 0 ? 0 : minX === maxX ? 0.5 : (p.x - minX) / (maxX - minX || 1));
    const py = minY === maxY ? 0.5 : (p.y - minY) / (maxY - minY || 1);
    return {
      x: pad + px * plotW,
      y: pad + plotH - py * plotH,
      r: 6 + Math.min(p.r, 24),
    };
  };

  return (
    <div ref={wrapRef} className="luxury-glass rounded-2xl p-5 border border-white/60 shadow-lg relative overflow-hidden">
      <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 rounded-full bg-sky-500/10 blur-2xl" />
      <h4 className="font-display font-bold text-slate-900 text-sm mb-1">{data.title}</h4>
      {data.keyInsight && (
        <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">{data.keyInsight}</p>
      )}

      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
        <defs>
          <linearGradient id="scatterGlow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0214a4" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#0214a4" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* axes */}
        <line x1={pad} y1={pad} x2={pad} y2={pad + plotH} stroke="#e2e8f0" strokeWidth="1" />
        <line x1={pad} y1={pad + plotH} x2={pad + plotW} y2={pad + plotH} stroke="#e2e8f0" strokeWidth="1" />

        {/* axis labels */}
        <text x={pad + plotW / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#64748b">
          {data.xLabel}
        </text>
        <text
          x={12}
          y={pad + plotH / 2}
          textAnchor="middle"
          fontSize="10"
          fill="#64748b"
          transform={`rotate(-90 12 ${pad + plotH / 2})`}
        >
          {data.yLabel}
        </text>

        {/* points */}
        {data.points.map((p, i) => {
          const pos = toPlot(p);
          const color = p.color || COLORS[i % COLORS.length];
          return (
            <g key={`${p.label}-${i}`}>
              {/* halo */}
              <motion.circle
                cx={pos.x}
                cy={pos.y}
                r={pos.r}
                fill="none"
                stroke={color}
                strokeOpacity="0.3"
                strokeWidth="1"
                initial={{ opacity: 0, scale: 0 }}
                animate={inView ? { opacity: 1, scale: 1 } : {}}
                transition={{ delay: 0.2 + i * 0.15, duration: 0.4 }}
              />
              {/* core */}
              <motion.circle
                cx={pos.x}
                cy={pos.y}
                r={pos.r - 2}
                fill={color}
                initial={{ opacity: 0, scale: 0 }}
                animate={inView ? { opacity: 0.9, scale: 1 } : {}}
                transition={{ type: 'spring', stiffness: 200, damping: 15, delay: 0.1 + i * 0.15 }}
                whileHover={{ scale: 1.2 }}
                style={{ cursor: 'pointer' }}
              />
              {/* label */}
              <motion.text
                x={pos.x}
                y={pos.y - pos.r - 6}
                textAnchor="middle"
                fontSize="9"
                fontWeight="600"
                fill={color}
                initial={{ opacity: 0 }}
                animate={inView ? { opacity: 1 } : {}}
                transition={{ delay: 0.4 + i * 0.15 }}
              >
                {p.label}
              </motion.text>
            </g>
          );
        })}
      </svg>
    </div>
  );
});

AnimatedScatterChart.displayName = 'AnimatedScatterChart';