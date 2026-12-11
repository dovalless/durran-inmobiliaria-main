import React, { useEffect, useState } from 'react';
import { cardImageUrl } from '../../lib/images';

/**
 * Imagen del admin con fallback automático (misma lógica que HouseCard del catálogo).
 * El catálogo público muestra bien las imágenes porque tiene onError fallback; el admin
 * no lo tenía y por eso las del panel Propiedades se veían rotas.
 *
 * 1) intenta la versión optimizada con cardImageUrl (endpoint /render de Supabase)
 * 2) si falla, reintenta con la URL original (/object)
 * 3) si falla otra vez, muestra el placeholder (`fallback`) o se oculta
 */
type Stage = 'optimized' | 'raw' | 'hidden';

export const AdminImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
  width?: number;
  quality?: number;
  fallback?: React.ReactNode;
}> = ({ src, alt, className = '', width = 640, quality = 60, fallback = null }) => {
  const [stage, setStage] = useState<Stage>(src ? 'optimized' : 'hidden');

  // Si cambia la URL (drill-down a otra propiedad), reinicia el fallback.
  useEffect(() => {
    setStage(src ? 'optimized' : 'hidden');
  }, [src]);

  if (!src || stage === 'hidden') {
    if (fallback) return <>{fallback}</>;
    return <div className={className} aria-hidden />;
  }

  return (
    <img
      src={stage === 'optimized' ? cardImageUrl(src, width, quality) : src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={className}
      onError={() => setStage((s) => (s === 'optimized' ? 'raw' : 'hidden'))}
    />
  );
};