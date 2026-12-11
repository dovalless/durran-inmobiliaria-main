import React, { useState } from 'react';
import { Mail } from 'lucide-react';
import { SubscribeModal } from './SubscribeModal';

/**
 * Botón flotante de suscripción al newsletter DURÁN.
 *
 * Siempre visible en la esquina inferior izquierda (no tapa el chatbot de IA
 * que está a la derecha). Al hacer clic abre el modal de suscripción.
 *
 * Se oculta automáticamente cuando el modal está abierto.
 */
export const SubscribeButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {/* Botón flotante */}
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 left-6 z-40 group flex items-center gap-2 px-4 py-3 rounded-2xl bg-[#0214a4] text-white font-bold text-xs shadow-lg shadow-[#0214a4]/25 hover:shadow-xl hover:shadow-[#0214a4]/35 hover:-translate-y-0.5 transition-all duration-300"
        aria-label="Suscribirse al newsletter de DURÁN Inmobiliaria"
      >
        <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
          <Mail className="w-4 h-4 text-white" />
        </div>
        <span className="hidden sm:block font-extrabold tracking-wide">
          Suscribirse
        </span>
      </button>

      {/* Modal */}
      <SubscribeModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
};
