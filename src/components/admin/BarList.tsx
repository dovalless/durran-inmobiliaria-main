import React, { useRef, useState, useEffect } from 'react';
import { motion, animate, useInView, useReducedMotion } from 'motion/react';
import { shortNumber } from './ui';

/**
 * Lista de barras horizontales ranqueadas (Top propiedades, Alertas, ...) —
 * versión "Quantum": gradiente animado, glow en el #1 (shine effect al entrar),
 * count-up en cada número. Misma API que la anterior BarList.
 */
export const BarList: React.FC<{
  items: Array<{ id: string; label: string; value: number; sub?: string }>;
  color?: string; // hex base de la barra (gradiente derivado)
  max?: number; // valor máximo de la escala (default: max de los items)
  emptyText?: string;
}> = ({ items, color = '#3b82f6', max, emptyText = 'Sin datos en este periodo.' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  const reduced = useReducedMotion();
  const cap = max ?? Math.max(1, ...items.map((i) => i.value));
  const [displays, setDisplays] = useState<Record<string, number>>({});

  // Count-up de cada valor al entrar en pantalla.
  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      const map: Record<string, number> = {};
      items.forEach((i, idx) => { map[`${i.id}-${idx}`] = i.value; });
      setDisplays(map);
      return;
    }
    const controls = items.map((i, idx) =>
      animate(0, i.value, {
        duration: 0.9,
        delay: idx * 0.05,
        ease: [0.16, 1, 0.3, 1],
        onUpdate: (v) => setDisplays((p) => ({ ...p, [`${i.id}-${idx}`]: v })),
      })
    );
    return () => controls.forEach((c) => c.stop());
  }, [inView, items, reduced]);

  if (!items.length) {
    return <p className="text-xs text-slate-500 py-6 text-center">{emptyText}</p>;
  }

  return (
    <div ref={ref} className="space-y-3">
      {items.slice(0, 10).map((item, idx) => {
        const pct = Math.min(100, Math.round((item.value / cap) * 100));
        const isTop = idx === 0 && item.value > 0;
        const shown = displays[`${item.id}-${idx}`] ?? 0;
        return (
          <div key={item.id || item.label}>
            <div className="flex items-center justify-between gap-3 mb-1">
              <span className="text-[11px] font-semibold text-slate-300 truncate flex items-center gap-2 min-w-0">
                <span className={`text-[9px] font-black tabular-nums w-4 shrink-0 ${isTop ? 'text-blue-400' : 'text-slate-600'}`}>
                  {idx + 1}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              <span className="text-[11px] font-bold text-white tabular-nums shrink-0">
                {shortNumber(Math.round(shown))}
                {item.sub && <span className="text-slate-500 text-[9px] font-semibold ml-1.5">{item.sub}</span>}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800/80 overflow-hidden relative">
              <motion.div
                className={`h-full rounded-full ${isTop ? 'shine-sweep' : ''}`}
                style={{
                  background: `linear-gradient(90deg, ${color}dd, ${color}55)`,
                  boxShadow: isTop ? `0 0 10px ${color}88` : undefined,
                }}
                initial={{ width: 0 }}
                animate={inView ? { width: `${Math.max(2, pct)}%` } : {}}
                transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: idx * 0.04 }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};