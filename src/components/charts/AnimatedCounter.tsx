import React, { useEffect, useRef, useState } from 'react';
import { animate, useInView, useReducedMotion } from 'motion/react';

export interface CounterData {
  value: number;
  prefix?: string;
  suffix?: string;
  label?: string;
}

export const AnimatedCounter = ({
  data,
  duration = 1.2,
}: {
  data: CounterData;
  duration?: number;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setDisplay(data.value);
      return;
    }
    const controls = animate(0, data.value, {
      duration,
      ease: 'easeOut',
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [inView, data.value, duration, reduced]);

  return (
    <div ref={ref} className="text-center">
      <div className="font-display font-black text-3xl text-[#0214a4] tabular-nums tracking-tight">
        {data.prefix}
        {display.toLocaleString()}
        {data.suffix}
      </div>
      {data.label && (
        <div className="text-[11px] font-semibold text-slate-500 mt-1 uppercase tracking-wider">
          {data.label}
        </div>
      )}
    </div>
  );
};
