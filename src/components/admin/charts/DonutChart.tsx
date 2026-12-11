import React, { useEffect, useRef, useState } from 'react';
import { motion, animate, useInView, useReducedMotion } from 'motion/react';

/**
 * DONA CUÁNTICA — gráfica de anillos SVG con glow y partículas orbitando.
 * Cada segmento se dibuja en secuencia (stroke-dashoffset) y el número central
 * "sube" con count-up al entrar en pantalla. Se usa para composiciones / %
 * en Suscriptores (etapa, intención), Interés y Dashboard.
 */
export interface DonutSegment {
  label: string;
  value: number;
  color: string;
  glow?: boolean; // segmento destacado con blur luminoso extra
}

export const DonutChart: React.FC<{
  data: DonutSegment[];
  centerLabel?: string;
  centerValue?: string;
  size?: number;
  thickness?: number;
  className?: string;
}> = ({ data, centerLabel, centerValue, size = 180, thickness = 18, className = '' }) => {
  const total = data.reduce((a, s) => a + (s.value || 0), 0);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  const reduced = useReducedMotion();
  const [displayTotal, setDisplayTotal] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (reduced) { setDisplayTotal(total); return; }
    const controls = animate(0, total, {
      duration: 1.1, ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplayTotal(v),
    });
    return () => controls.stop();
  }, [inView, total, reduced]);

  if (total === 0) {
    return <p className="text-xs text-slate-500 py-6 text-center">Sin datos en este periodo.</p>;
  }

  const CENTER = size / 2;
  const R = CENTER - thickness / 2 - 4;
  const CIRC = 2 * Math.PI * R;

  // Acumulado en porcentaje para el offset base de cada segmento.
  let acc = 0;
  const segments = data.filter((s) => s.value > 0).map((s) => {
    const frac = s.value / total;
    const seg = { ...s, offset: acc * CIRC, len: frac * CIRC };
    acc += frac;
    return seg;
  });

  /** Partículas decorativas orbitando (coordenadas polares sobre el diámetro). */
  const particles = Array.from({ length: 3 }).map((_, i) => {
    const ang = i * ((Math.PI * 2) / 3);
    const pr = CENTER - 10;
    return { x: CENTER + pr * Math.cos(ang), y: CENTER + pr * Math.sin(ang) };
  });

  return (
    <div ref={ref} className={`flex flex-col items-center gap-4 ${className}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90">
          {/* anillo base */}
          <circle cx={CENTER} cy={CENTER} r={R} fill="none" stroke="#1e293b" strokeWidth={thickness} />
          {segments.map((s, i) => (
            <motion.circle
              key={s.label}
              cx={CENTER} cy={CENTER} r={R}
              fill="none"
              stroke={s.color}
              strokeWidth={thickness}
              strokeLinecap="butt"
              strokeDasharray={`${s.len} ${CIRC - s.len}`}
              filter={s.glow ? 'url(#glow-md)' : undefined}
              initial={{ strokeDashoffset: s.offset + s.len, opacity: 0 }}
              animate={inView ? { strokeDashoffset: s.offset, opacity: 1 } : {}}
              transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: i * 0.18 }}
            />
          ))}
        </svg>

        {/* partículas orbitando */}
        {inView && (
          <div className="absolute inset-0 pointer-events-none">
            <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full">
              {particles.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r="2"
                  fill={i === 1 ? '#34d399' : '#60a5fa'}
                  filter="url(#glow-sm)">
                  <animate attributeName="opacity" values="0.2;1;0.2" dur={`${3 + i}s`} repeatCount="indefinite" />
                </circle>
              ))}
            </svg>
          </div>
        )}

        {/* centro con count-up */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="font-display font-black text-2xl text-white tabular-nums tracking-tight">
            {centerValue ?? `${Math.round(displayTotal).toLocaleString()}`}
          </span>
          {centerLabel && (
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-0.5 px-3 leading-tight">
              {centerLabel}
            </span>
          )}
        </div>
      </div>

      {/* leyenda con dots */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 w-full">
        {segments.map((s) => (
          <div key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color, boxShadow: `0 0 6px ${s.color}` }} />
              <span className="text-[10px] font-semibold text-slate-300 truncate">{s.label}</span>
            </span>
            <span className="text-[10px] font-bold text-white tabular-nums shrink-0">
              {Math.round((s.value / total) * 100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};