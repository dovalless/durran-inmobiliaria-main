import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

type CurtainNavigator = (target: string) => void;

// Registro global para navegar con la cortina desde cualquier componente
let navigateWithCurtain: ((target: string) => void) | null = null;
let curtainNavigator: CurtainNavigator | null = null;

/**
 * Permite que la app (SPA) registre su propio navegador: en lugar de recargar la
 * página, la cortina cambia de ruta en memoria y la transición es instantánea.
 */
export function setCurtainNavigator(fn: CurtainNavigator | null) {
  curtainNavigator = fn;
}

export function curtainNavigate(target: string) {
  if (navigateWithCurtain) {
    navigateWithCurtain(target);
  } else if (curtainNavigator) {
    curtainNavigator(target);
  } else {
    window.location.href = target;
  }
}

interface PageCurtainProps {
  /** Nombre del efecto de cortina: 'wipe' | 'doors' | 'iris' */
  effect?: 'wipe' | 'doors' | 'iris';
  /** Duración en segundos de la animación de salida */
  duration?: number;
  /** True para mostrar el reveal de entrada al montar (cortina que se abre) */
  revealOnMount?: boolean;
}

/**
 * Transición de página tipo cortina construida sobre `motion` (solo GPU:
 * transform/opacity). Rápida (≤ 0.45s) y fluida: tapa la pantalla al salir y la
 * destapa al entrar, sin recargar la página cuando hay un navegador registrado.
 */
export const PageCurtain: React.FC<PageCurtainProps> = ({
  effect = 'wipe',
  duration = 0.45,
  revealOnMount = true,
}) => {
  const [visible, setVisible] = useState(revealOnMount);
  const [leaving, setLeaving] = useState<string | null>(null);
  const pendingNav = useRef<string | null>(null);

  const exit = useCallback((target: string) => {
    if (pendingNav.current) return;
    pendingNav.current = target;
    setLeaving(target);
    setVisible(true);
  }, []);

  useEffect(() => {
    navigateWithCurtain = exit;
    return () => {
      navigateWithCurtain = null;
    };
  }, [exit]);

  // La cortina terminó de TAPAR la pantalla: navegamos y luego se destapa.
  const handleCoverComplete = () => {
    const target = pendingNav.current;
    if (!target || !leaving) return;
    pendingNav.current = null;
    setLeaving(null);
    if (curtainNavigator) {
      curtainNavigator(target);
    } else {
      window.location.href = target;
    }
  };

  // La cortina terminó de DESTAPAR: se desmonta para no bloquear la interacción.
  const handleRevealComplete = () => {
    if (leaving) return;
    setVisible(false);
  };

  const doorEase = [0.76, 0, 0.24, 1] as const;
  const covering = leaving !== null;

  return (
    <>
      {visible && (
        <div className="fixed inset-0 z-[9999] pointer-events-none curtain-stage" aria-hidden>
          {/* Wipe: cortina que barre de derecha a izquierda (tapa) y se retira (destapa) */}
          {effect === 'wipe' && (
            <motion.div
              key="wipe"
              className="absolute inset-y-0 right-0 w-full curtain-panel bg-gradient-to-r from-slate-950 via-[#0a1228] to-slate-900"
              initial={{ x: covering ? '100%' : 0 }}
              animate={{ x: covering ? 0 : '100%' }}
              transition={{
                duration: covering ? duration : duration * 0.9,
                ease: doorEase,
              }}
              onAnimationComplete={covering ? handleCoverComplete : handleRevealComplete}
            />
          )}

          {/* Doors: dos cortinas que se cierran desde los bordes */}
          {effect === 'doors' && (
            <>
              <motion.div
                key="door-left"
                className="absolute inset-y-0 left-0 w-1/2 curtain-panel bg-slate-950"
                initial={{ x: covering ? '-100%' : 0 }}
                animate={{ x: covering ? 0 : '-100%' }}
                transition={{
                  duration: covering ? duration : duration * 0.9,
                  ease: doorEase,
                }}
                onAnimationComplete={covering ? handleCoverComplete : handleRevealComplete}
              />
              <motion.div
                key="door-right"
                className="absolute inset-y-0 right-0 w-1/2 curtain-panel bg-slate-950"
                initial={{ x: covering ? '100%' : 0 }}
                animate={{ x: covering ? 0 : '100%' }}
                transition={{
                  duration: covering ? duration : duration * 0.9,
                  ease: doorEase,
                }}
                onAnimationComplete={covering ? handleCoverComplete : handleRevealComplete}
              />
            </>
          )}

          {/* Iris: círculo que se expande desde el centro */}
          {effect === 'iris' && (
            <motion.div
              key="iris"
              className="absolute inset-0 flex items-center justify-center"
              initial={{ opacity: covering ? 0 : 1 }}
              animate={{ opacity: covering ? 1 : 0 }}
              transition={{ duration: covering ? duration : duration * 0.9, ease: doorEase }}
              onAnimationComplete={covering ? handleCoverComplete : handleRevealComplete}
            >
              <motion.div
                className="w-full h-full bg-[#0a1228] rounded-full curtain-panel"
                initial={{ scale: covering ? 0 : 6 }}
                animate={{ scale: covering ? 6 : 0 }}
                transition={{
                  duration: covering ? duration : duration * 0.9,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </motion.div>
          )}
        </div>
      )}
    </>
  );
};