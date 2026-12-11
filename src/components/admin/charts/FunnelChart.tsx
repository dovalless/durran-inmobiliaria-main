import React, { useRef } from 'react';
import { motion, useInView } from 'motion/react';
import { shortNumber } from '../ui';

/**
 * EMBUDO DE ENERGÍA — el embudo de conversión con gradiente animado, glow y
 * flechas de porcentaje entre pasos. Cada barra se desliza + desvanece en
 * secuencia (stagger). Es el hero del panel Conversión.
 */
export interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

export const FunnelChart: React.FC<{
  steps: FunnelStep[];
  className?: string;
}> = ({ steps, className = '' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  const clean = steps.filter((s) => s.value > 0);

  if (clean.length === 0) {
    return <p className="text-xs text-slate-500 py-6 text-center">Sin datos en este periodo.</p>;
  }

  const max = Math.max(...clean.map((s) => s.value));
  const hardest = clean[0].value || 1;

  return (
    <div ref={ref} className={`space-y-1 ${className}`}>
      {clean.map((s, i) => {
        const pct = Math.max(6, Math.round((s.value / max) * 100));
        // Conversión del paso anterior al actual.
        const prev = clean[i - 1];
        const drop = prev && prev.value > 0 ? Math.round((s.value / prev.value) * 100) : null;
        return (
          <div key={s.label}>
            <motion.div
              initial={{ opacity: 0, x: i % 2 === 0 ? -24 : 24, scaleX: 0.6 }}
              animate={inView ? { opacity: 1, x: 0, scaleX: 1 } : {}}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: i * 0.16 }}
              className="flex items-center gap-3"
            >
              {/* barra con anchura proporcional */}
              <div className="flex-1 min-w-0">
                <div
                  className="h-9 rounded-lg overflow-hidden shadow-[0_0_14px_rgba(0,0,0,0.35)] relative neon-bar"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${s.color}cc, ${s.color}66)`,
                    boxShadow: `0 0 16px ${s.color}44, inset 0 0 12px ${s.color}55`,
                    marginLeft: `${(100 - pct) / 2}%`,
                  }}
                >
                  <div className="absolute inset-0 flex items-center px-3">
                    <span className="text-[10px] font-extrabold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] truncate">
                      {s.label}
                    </span>
                  </div>
                </div>
              </div>
              {/* valor + % de conversión */}
              <div className="w-28 shrink-0 text-right">
                <span className="text-[12px] font-black text-white tabular-nums">{shortNumber(s.value)}</span>
              </div>
            </motion.div>

            {/* flecha de conversión entre pasos */}
            {drop !== null && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={inView ? { opacity: 1 } : {}}
                transition={{ delay: (i + 1) * 0.16 + 0.1 }}
                className="flex items-center gap-1 pl-1 mb-1"
              >
                <span
                  className="inline-block w-px h-3"
                  style={{ background: `linear-gradient(to bottom, ${clean[i - 1].color}, ${s.color})`, boxShadow: `0 0 6px ${s.color}` }}
                />
                <span className="text-[9px] font-extrabold tabular-nums" style={{ color: s.color }}>
                  {drop}%{drop < 100 ? ' se convierte' : ''}
                </span>
              </motion.div>
            )}
          </div>
        );
      })}
      <p className="text-[9px] text-slate-500 mt-2 italic">
        {shortNumber(hardest)} personas entraron al embudo · cada paso muestra cuántas siguieron adelante.
      </p>
    </div>
  );
};