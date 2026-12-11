import React from 'react';

/**
 * SVG filters globales de glow (bloom) para los gráficos del Centro de Mando.
 * Se renderiza una sola vez en AdminPage; cualquier SVG del admin puede usar
 * url(#glow-sm / glow-md / glow-lg). Sin esto los trazos y arcos no brillan.
 */
export const GlowDefs: React.FC = () => (
  <svg width="0" height="0" className="absolute" aria-hidden>
    <defs>
      <filter id="glow-sm" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="1.5" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="glow-md" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="4" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="glow-lg" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="7" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  </svg>
);