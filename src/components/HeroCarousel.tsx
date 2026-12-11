import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Building2 } from 'lucide-react';
import { stripStorageTransform } from '../lib/images';

interface HeroCarouselProps {
  images: string[];
  alt: string;
  height?: string;
  interval?: number;
  badge?: string;
  title?: string;
  subtitle?: string;
}

/**
 * Carrusel de la portada: muestra las imágenes una a una desplazándose hacia la
 * derecha automáticamente (intervalo configurable) con puntos de navegación,
 * flechas, contador de diapositivas, barra de progreso y un efecto sutil
 * Ken Burns en la imagen activa para un acabado cinematográfico y elegante.
 * Incluye el sello (badge), el título y el subtítulo descriptivo de la obra.
 */
export const HeroCarousel: React.FC<HeroCarouselProps> = ({
  images,
  alt,
  height = '460px',
  interval = 4200,
  badge,
  title,
  subtitle,
}) => {
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [index, setIndex] = useState(0);
  const paused = useRef(false);

  const slides = useMemo(
    () => (Array.isArray(images) ? images.filter((src) => src && !failed.has(src)) : []),
    [images, failed]
  );

  const goTo = useCallback(
    (i: number) => {
      if (slides.length === 0) return;
      setIndex(((i % slides.length) + slides.length) % slides.length);
    },
    [slides.length]
  );

  const next = useCallback(() => goTo(index + 1), [goTo, index]);
  const prev = useCallback(() => goTo(index - 1), [goTo, index]);

  useEffect(() => {
    if (index > slides.length - 1) {
      setIndex(0);
    }
  }, [slides.length, index]);

  // Avance automático; se pausa mientras el cursor está sobre el carrusel.
  useEffect(() => {
    if (slides.length <= 1) return;
    const t = setInterval(() => {
      if (!paused.current) setIndex((i) => (i + 1) % slides.length);
    }, interval);
    return () => clearInterval(t);
  }, [slides.length, interval]);

  if (slides.length === 0) {
    return (
      <div
        className="relative w-full overflow-hidden bg-gradient-to-br from-[#0214a4] via-slate-900 to-slate-950 select-none flex flex-col items-center justify-center gap-3"
        style={{ height }}
      >
        <Building2 className="w-12 h-12 text-white/70" />
        <span className="text-sm font-black uppercase tracking-[0.2em] text-white/60 font-cinzel">DURÁN Inmobiliaria</span>
      </div>
    );
  }

  const handleImageError = (src: string) => {
    setFailed((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));
  };

  return (
    <div
      className="relative w-full overflow-hidden bg-slate-950 select-none"
      style={{ height }}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
    >
      {/* Track */}
      <div
        className="flex h-full"
        style={{ transform: `translateX(-${index * 100}%)`, transition: 'transform 1.1s cubic-bezier(0.22, 1, 0.36, 1)' }}
      >
        {slides.map((src, i) => (
          <img
            key={i}
            src={src}
            alt={alt}
            draggable={false}
            onError={(e) => {
              const el = e.currentTarget as HTMLImageElement;
              const raw = stripStorageTransform(el.src);
              if (raw !== el.src) {
                // La URL transformada (render) falló (p. ej. transformaciones
                // de imagen no habilitadas → 403). Cae a la ORIGINAL; si esta
                // también falla, se sigue limpiando la diapositiva.
                el.onerror = () => handleImageError(src);
                el.src = raw;
              } else {
                handleImageError(src);
              }
            }}
            className={`w-full h-full shrink-0 object-cover select-none pointer-events-none ${
              i === index ? 'kenburns-anim' : ''
            }`}
          />
        ))}
      </div>

      {/* Sombreado inferior y superior para legibilidad */}
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-slate-950/40 to-transparent pointer-events-none" />

      {/* Overlay: sello + título + subtítulo */}
      {(badge || title || subtitle) && (
        <div className="absolute inset-x-0 bottom-0 z-10 p-5 sm:p-7 pb-9 pointer-events-none">
          {badge && (
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.25em] text-amber-300">
                {badge}
              </span>
              <span className="flex-1 h-px bg-gradient-to-r from-amber-300/50 to-transparent" />
            </div>
          )}
          {title && (
            <h3 className="text-lg sm:text-2xl lg:text-[1.8rem] font-black font-cinzel text-white leading-tight drop-shadow-lg">
              {title}
            </h3>
          )}
          {subtitle && (
            <p className="text-[11px] sm:text-sm text-slate-200/90 mt-1 max-w-md leading-snug drop-shadow">
              {subtitle}
            </p>
          )}
        </div>
      )}

      {/* Contador de diapositivas */}
      {slides.length > 1 && (
        <div className="absolute top-4 right-5 z-20 flex items-center gap-1.5 rounded-full bg-slate-950/50 backdrop-blur-md border border-white/15 px-3 py-1.5 pointer-events-none">
          <span className="text-[10px] font-mono font-bold text-white tracking-widest">
            {String(index + 1).padStart(2, '0')} <span className="text-white/50">/</span>{' '}
            {String(slides.length).padStart(2, '0')}
          </span>
        </div>
      )}

      {/* Flechas de navegación */}
      {slides.length > 1 && (
        <>
          <button
            onClick={prev}
            aria-label="Imagen anterior"
            className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/40 hover:bg-amber-500/90 hover:text-slate-950 text-white backdrop-blur-md border border-white/15 flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={next}
            aria-label="Imagen siguiente"
            className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/40 hover:bg-amber-500/90 hover:text-slate-950 text-white backdrop-blur-md border border-white/15 flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Puntos de navegación */}
      {slides.length > 1 && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => goTo(i)}
              aria-label={`Ver imagen ${i + 1}`}
              className={`h-1.5 sm:h-2 rounded-full transition-all duration-300 pointer-events-auto ${
                i === index ? 'w-8 bg-amber-300 shadow-md shadow-amber-500/40' : 'w-2 bg-white/60 hover:bg-white'
              }`}
            />
          ))}
        </div>
      )}

      {/* Barra de progreso del autoplay */}
      {slides.length > 1 && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/10 z-20">
          <div
            key={index}
            className="h-full bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500"
            style={{ animation: `carousel-progress ${interval}ms linear forwards` }}
          />
        </div>
      )}

      <style>{`
        @keyframes kenburns {
          from { transform: scale(1.02) translateX(0); }
          to { transform: scale(1.14) translateX(1.5%); }
        }
        .kenburns-anim {
          animation: kenburns ${interval + 1200}ms ease-out forwards;
        }
        @keyframes carousel-progress {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>
    </div>
  );
};