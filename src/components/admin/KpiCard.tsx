import React, { useEffect, useRef, useState } from 'react';
import { animate, useInView, useReducedMotion } from 'motion/react';
import { LucideIcon } from 'lucide-react';
import { DeltaBadge, shortNumber } from './ui';

/**
 * Tarjeta KPI animada del Centro de Mando.
 * El número "sube" con una animación fluida (motion) al entrar en pantalla o
 * al cambiar el periodo, como en un dashboard premium.
 */
export const KpiCard: React.FC<{
  label: string;
  value: number;
  delta?: number | null;
  icon: LucideIcon;
  accent: string; // clase de color del icono/fondo (ej: 'text-blue-400 bg-blue-500/10')
  suffix?: string;
  hint?: string;
  format?: (v: number) => string;
}> = ({ label, value, delta = null, icon: Icon, accent, suffix = '', hint, format }) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-20px' });
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setDisplay(Number(value) || 0);
      return;
    }
    const controls = animate(0, Number(value) || 0, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(v),
    });
    return () => controls.stop();
  }, [inView, value, reduced]);

  return (
    <div
      ref={ref}
      className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4 flex items-start justify-between gap-3 shadow-xl shadow-black/20"
    >
      <div className="min-w-0">
        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
          {label}
        </div>
        <div className="flex items-baseline gap-1.5 mt-1.5">
          <span className="font-display font-black text-2xl text-white tabular-nums tracking-tight">
            {format ? format(display) : shortNumber(Math.round(display))}
            {suffix && <span className="text-sm text-slate-400">{suffix}</span>}
          </span>
          <DeltaBadge delta={delta} />
        </div>
        {hint && <div className="text-[9px] text-slate-500 mt-1 truncate">{hint}</div>}
      </div>
      <span className={`p-2 rounded-xl shrink-0 ${accent}`}>
        <Icon className="w-4 h-4" />
      </span>
    </div>
  );
};