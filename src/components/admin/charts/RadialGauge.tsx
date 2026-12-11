import React, { useEffect, useRef, useState } from 'react';
import { motion, animate, useInView, useReducedMotion } from 'motion/react';

/**
 * MEDIDOR RADIAL — arco SVG que crece de 0 al valor con spring y trail de luz.
 * El número central hace count-up. Un anillo exterior decorativo gira lento
 * (spin-slow). Se usa para % de conversión (Dashboard) y concentración de
 * leads calientes (Leads).
 */
export const RadialGauge: React.FC<{
  value: number;
  max?: number;
  label?: string;
  suffix?: string;
  color?: string; // hex base (por defecto se elige según %)
  size?: number;
  className?: string;
}> = ({ value, max = 100, label, suffix = '%', color, size = 170, className = '' }) => {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (reduced) { setDisplay(value); return; }
    const controls = animate(0, value, {
      duration: 1.2, ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(v),
    });
    return () => controls.stop();
  }, [inView, value, reduced]);

  const activeColor = color || (pct >= 66 ? '#34d399' : pct >= 33 ? '#f59e0b' : '#f43f5e');
  const CENTER = size / 2;
  const R = CENTER - 12;
  const ARC_LEN = Math.PI * R; // semicírculo
  const ANGLE = Math.min(180, (pct / 100) * 180);
  const ARC = (ANGLE / 180) * ARC_LEN;

  // Fin del arco (radianes) para la punta luminosa.
  const rad = (ANGLE * Math.PI) / 180;
  const tipX = CENTER + R * Math.cos(rad - Math.PI);
  const tipY = CENTER + R * Math.sin(rad - Math.PI);
  const tipVisible = pct >= 2;

  return (
    <div ref={ref} className={`flex flex-col items-center gap-3 ${className}`}>
      <div className="relative" style={{ width: size, height: size / 2 + 12 }}>
        <svg viewBox={`0 0 ${size} ${size / 2 + 12}`} className="w-full h-full">
          {/* base */}
          <path
            d={`M 8 ${CENTER} A ${R} ${R} 0 0 1 ${size - 8} ${CENTER}`}
            fill="none" stroke="#1e293b" strokeWidth="11" strokeLinecap="round"
          />
          {/* arco activo con glow + trail */}
          <motion.path
            d={`M 8 ${CENTER} A ${R} ${R} 0 0 1 ${size - 8} ${CENTER}`}
            fill="none" stroke={activeColor} strokeWidth="11" strokeLinecap="round"
            strokeDasharray={ARC_LEN}
            filter="url(#glow-md)"
            initial={{ strokeDashoffset: ARC_LEN }}
            animate={inView ? { strokeDashoffset: ARC_LEN - ARC } : {}}
            transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
          />
          {/* trail de luz difuso que duplica el resplandor */}
          <motion.path
            d={`M 8 ${CENTER} A ${R} ${R} 0 0 1 ${size - 8} ${CENTER}`}
            fill="none" stroke={activeColor} strokeWidth="18" strokeLinecap="round"
            strokeDasharray={ARC_LEN} opacity="0.25" strokeDashoffset={ARC_LEN}
            initial={{ strokeDashoffset: ARC_LEN }}
            animate={inView ? { strokeDashoffset: ARC_LEN - ARC } : {}}
            transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
          />
          {/* punta luminosa */}
          {tipVisible && inView && (
            <motion.circle cx={tipX} cy={tipY} r="4" fill={activeColor}
              filter="url(#glow-sm)"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 1.1, type: 'spring', stiffness: 300, damping: 14 }}
            />
          )}
        </svg>

        {/* anillo decorativo girando */}
        <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 pointer-events-none spin-slow">
          <circle cx={CENTER} cy={CENTER + 6} r={size / 2 - 2} fill="none"
            stroke="rgba(96, 165, 250, 0.25)" strokeWidth="1"
            strokeDasharray="3 10" />
        </svg>

        {/* número central */}
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center text-center pointer-events-none">
          <span className="font-display font-black text-3xl text-white tabular-nums tracking-tight">
            {reduced ? Math.round(value) : Math.round(display * 10) / 10}
            <span className="text-base text-slate-400">{suffix}</span>
          </span>
          {label && (
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-0.5 px-3 text-center leading-tight">
              {label}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};