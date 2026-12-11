import React, { useRef } from 'react';
import { motion, useInView } from 'motion/react';
import { shortNumber } from '../ui';

/**
 * BARRA DE ENERGÍA APILADA — una barra compuesta por segmentos de color que
 * crecen en secuencia horizontal (stagger), cada uno con count-up. Ideal para
 * desgloses: tipos de alerta, distribución por nivel, tipos de operación.
 */
export const StackedBar: React.FC<{
  segments: Array<{ label: string; value: number; color: string }>;
  className?: string;
  height?: number;
}> = ({ segments, className = '', height = 18 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  const clean = segments.filter((s) => s.value > 0);

  if (clean.length === 0) {
    return <p className="text-xs text-slate-500 py-6 text-center">Sin datos en este periodo.</p>;
  }

  const total = clean.reduce((a, s) => a + s.value, 0);

  return (
    <div ref={ref} className={className}>
      <div className="rounded-xl overflow-hidden flex" style={{ height }}>
        {clean.map((s, i) => {
          const pct = (s.value / total) * 100;
          return (
            <motion.div
              key={s.label}
              initial={{ width: 0, opacity: 0 }}
              animate={inView ? { width: `${pct}%`, opacity: 1 } : {}}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1], delay: i * 0.12 }}
              className="relative h-full overflow-hidden"
              style={{
                background: `linear-gradient(180deg, ${s.color}ee, ${s.color}77)`,
                boxShadow: `inset 0 0 10px ${s.color}66`,
              }}
              title={`${s.label}: ${s.value.toLocaleString()}`}
            >
              <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                {pct >= 14 ? `${Math.round(pct)}%` : ''}
              </span>
            </motion.div>
          );
        })}
      </div>

      {/* leyenda */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mt-3">
        {clean.map((s) => (
          <div key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color, boxShadow: `0 0 6px ${s.color}` }} />
              <span className="text-[10px] font-semibold text-slate-300 truncate">{s.label}</span>
            </span>
            <span className="text-[10px] font-bold text-white tabular-nums shrink-0">
              {shortNumber(s.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};