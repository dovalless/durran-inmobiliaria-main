import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'motion/react';

export interface RadialGaugeData {
  value: number;
  max: number;
  label: string;
  gradient: [string, string]; // [startColor, endColor]
  sublabel?: string;
}

const GAUGE_SIZE = 90;
const STROKE_WIDTH = 8;
const RADIUS = (GAUGE_SIZE - STROKE_WIDTH) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const AnimatedRadialGauge = memo(function AnimatedRadialGauge({
  data,
  size = GAUGE_SIZE,
  showLabel = true,
}: {
  data: RadialGaugeData;
  size?: number;
  showLabel?: boolean;
}) {
  const reduced = useReducedMotion();
  const ratio = useMemo(() => Math.min(1, Math.max(0, data.value / Math.max(1, data.max))), [data.value, data.max]);
  const pct = Math.round(ratio * 100);

  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const [display, setDisplay] = useState(0);

  // Contador animado del porcentaje central (se muestra al entrar en pantalla).
  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setDisplay(pct);
      return;
    }
    const controls = animate(0, pct, {
      duration: 1.1,
      ease: 'easeOut',
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [inView, pct, reduced]);

  const svgSize = size;
  const cx = svgSize / 2;
  const cy = svgSize / 2;
  const r = (svgSize - STROKE_WIDTH) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - ratio);

  return (
    <div ref={ref} className="flex flex-col items-center gap-2">
      <div className="relative group" style={{ width: svgSize, height: svgSize }}>
        <svg width={svgSize} height={svgSize} viewBox={`0 0 ${svgSize} ${svgSize}`}>
          <defs>
            <linearGradient id={`rg-${data.label.replace(/\s/g, '')}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={data.gradient[0]} />
              <stop offset="100%" stopColor={data.gradient[1]} />
            </linearGradient>
            <filter id="rg-glow">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          {/* Track */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={STROKE_WIDTH}
          />

          {/* Value arc */}
          <motion.circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={`url(#rg-${data.label.replace(/\s/g, '')})`}
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="round"
            strokeDasharray={circ}
            transform={`rotate(-90 ${cx} ${cy})`}
            filter="url(#rg-glow)"
            initial={{ strokeDashoffset: circ }}
            animate={inView ? { strokeDashoffset: reduced ? circ * (1 - ratio) : offset } : { strokeDashoffset: circ }}
            transition={{ type: 'spring', stiffness: 60, damping: 12, delay: 0.3 }}
          />

          {/* Center percentage */}
          <motion.text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="20"
            fontWeight="800"
            fill="#0214a4"
            fontFamily="'Playfair Display', 'Cormorant Garamond', Georgia, serif"
            initial={inView ? { opacity: 0, scale: 0.8 } : false}
            animate={inView ? { opacity: 1, scale: 1 } : undefined}
            transition={{ delay: 0.5, duration: 0.35 }}
          >
            {display}
          </motion.text>
        </svg>
      </div>

      {showLabel && (
        <div className="text-center">
          <span className="text-[11px] font-bold text-slate-700 font-display block">{data.label}</span>
          {data.sublabel && (
            <span className="text-[10px] text-slate-500 block mt-0.5">{data.sublabel}</span>
          )}
        </div>
      )}
    </div>
  );
});

AnimatedRadialGauge.displayName = 'AnimatedRadialGauge';

/**
 * Multiple gauges in a row.
 */
export const RadialGaugeRow = memo(function RadialGaugeRow({
  gauges,
}: {
  gauges: RadialGaugeData[];
}) {
  if (gauges.length === 0) return null;
  return (
    <div className="flex flex-wrap justify-center gap-6">
      {gauges.map((g) => (
        <AnimatedRadialGauge key={g.label} data={g} />
      ))}
    </div>
  );
});

RadialGaugeRow.displayName = 'RadialGaugeRow';