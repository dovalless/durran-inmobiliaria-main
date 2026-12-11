import React, { useMemo } from 'react';
import { motion } from 'motion/react';

/**
 * Gráfica de tendencia (área/spline) del Centro de Mando — versión "Quantum":
 * cruce de splines Catmull-Rom → Bézier, área con gradiente, línea con glow
 * (SVG filter), y dots que aparecen con spring en cada punto. Misma API que
 * la anterior AreaChart para no romper los paneles que ya la usan.
 */
export const AreaChart: React.FC<{
  data: number[];
  color?: string; // hex del trazo y gradiente (default azul DURÁN)
  height?: number;
  labels?: string[];
  id?: string;
}> = ({ data, color = '#3b82f6', height = 120, labels, id = 'ac' }) => {
  const W = 320;
  const H = height;
  const PAD_X = 4;
  const PAD_Y = 10;

  const { linePath, areaPath, points } = useMemo(() => {
    const n = data.length;
    if (n === 0) return { linePath: '', areaPath: '', points: [] as Array<{ x: number; y: number }> };
    const max = Math.max(1, ...data);
    const step = n > 1 ? (W - PAD_X * 2) / (n - 1) : 0;
    const pts = data.map((v, i) => ({
      x: n > 1 ? PAD_X + i * step : W / 2,
      y: H - PAD_Y - (v / max) * (H - PAD_Y * 2),
    }));
    if (n === 1) {
      const p = pts[0];
      return {
        linePath: `M${p.x},${H - PAD_Y} L${p.x},${p.y}`,
        areaPath: `M${p.x},${H - PAD_Y} L${p.x},${p.y} L${p.x},${H - PAD_Y} Z`,
        points: pts,
      };
    }
    // Catmull-Rom a Bézier para curva suave y "fluida".
    const d: string[] = [`M${pts[0].x},${pts[0].y}`];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d.push(`C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`);
    }
    const line = d.join(' ');
    const area = `${line} L${pts[pts.length - 1].x},${H - PAD_Y} L${pts[0].x},${H - PAD_Y} Z`;
    return { linePath: line, areaPath: area, points: pts };
  }, [data, H]);

  if (data.length === 0) return null;
  const gradId = `${id}-grad`;

  return (
    <div className="relative w-full" style={{ height }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-full overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.4} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>

        {/* rejilla horizontal */}
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={PAD_X}
            x2={W - PAD_X}
            y1={H - PAD_Y - f * (H - PAD_Y * 2)}
            y2={H - PAD_Y - f * (H - PAD_Y * 2)}
            stroke="#1e293b"
            strokeWidth="0.4"
            strokeDasharray="4 4"
          />
        ))}

        {/* área con fade-in */}
        {areaPath && (
          <motion.path
            d={areaPath}
            fill={`url(#${gradId})`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.2 }}
          />
        )}

        {/* glow trail: capa difusa bajo la línea (bloom) */}
        {linePath && (
          <motion.path
            d={linePath}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.28"
            filter="url(#glow-sm)"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.3, ease: 'easeInOut' }}
          />
        )}

        {/* línea principal dibujándose */}
        {linePath && (
          <motion.path
            d={linePath}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            className="trail-glow"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.3, ease: 'easeInOut' }}
          />
        )}

        {/* dots animados en cada punto (springs con stagger) */}
        {points.map((p, i) => (
          <motion.circle
            key={i}
            cx={p.x}
            cy={p.y}
            r="2.2"
            fill={color}
            stroke="#0f172a"
            strokeWidth="1"
            filter="url(#glow-sm)"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.9 + i * 0.02, type: 'spring', stiffness: 260, damping: 15 }}
          />
        ))}
      </svg>
    </div>
  );
};