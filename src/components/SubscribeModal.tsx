import React, { useState, useCallback, useRef, useEffect } from 'react';
import { X, Mail, User, Phone, Loader2, CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';
import { getConsolidatedPreferences } from '../lib/preferences';
import { getHousesCatalog } from '../lib/supabase';

/** IDs de las casas con las que el visitante interactuó (ficha, favorito, contacto).
 *  Se usa para el re-engagement en el digest diario. */
function getInteractedHouseIds(): string[] {
  try {
    const raw = localStorage.getItem('duran_interest_state_v1');
    if (!raw) return [];
    const state = JSON.parse(raw);
    const houses = state?.houses || {};
    return Object.keys(houses);
  } catch {
    return [];
  }
}

/** ID estable del visitante (mismo que usa interest.ts). */
function getVisitorId(): string {
  try {
    let id = localStorage.getItem('duran_visitor_id');
    if (!id) {
      id = `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem('duran_visitor_id', id);
    }
    return id;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 10)}`;
  }
}

interface SubscribeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Modal de suscripción al newsletter DURÁN Inmobiliaria.
 *
 * Diseño profesional con el logo DURÁN, colores de marca (#0214a4),
 * y animaciones suaves. Captura email + nombre + preferencias del
 * localStorage del visitante.
 */
export const SubscribeModal: React.FC<SubscribeModalProps> = ({ isOpen, onClose }) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  // Focus automático al abrir
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 200);
    }
  }, [isOpen]);

  // Cerrar con Escape
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg('Ingresa un correo electrónico válido.');
      setStatus('error');
      return;
    }

    setStatus('loading');
    setErrorMsg('');

    try {
      // Obtener preferencias consolidadas del visitante
      let preferences = {};
      try {
        const houses = await getHousesCatalog();
        preferences = getConsolidatedPreferences(houses);
      } catch {
        // Sin preferencias no es bloqueante
      }

      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          name: name.trim() || undefined,
          whatsappPhone: whatsappPhone.trim() || undefined,
          preferences,
          visitorId: getVisitorId(),
          interactedHouseIds: getInteractedHouseIds(),
        }),
      });

      const data = await res.json();

      if (data.ok) {
        setStatus('success');
        setShowSuccess(true);
      } else {
        setErrorMsg(data.error || 'Error al suscribirse. Intenta de nuevo.');
        setStatus('error');
      }
    } catch {
      setErrorMsg('Error de conexión. Verifica tu internet e intenta de nuevo.');
      setStatus('error');
    }
  }, [email, name]);

  const handleClose = useCallback(() => {
    setShowSuccess(false);
    setEmail('');
    setName('');
    setWhatsappPhone('');
    setStatus('idle');
    setErrorMsg('');
    onClose();
  }, [onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === backdropRef.current) handleClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Suscribirse al newsletter"
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" />

      {/* Modal */}
      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl shadow-slate-900/20 overflow-hidden animate-in zoom-in-95 fade-in duration-200">
        {/* Close button */}
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 z-10 w-8 h-8 rounded-full bg-white/80 hover:bg-white flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
          aria-label="Cerrar"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header con gradiente de marca */}
        <div className="bg-gradient-to-br from-[#0214a4] via-blue-700 to-blue-500 px-8 pt-10 pb-12 text-center relative overflow-hidden">
          {/* Patrón decorativo de fondo */}
          <div className="absolute inset-0 opacity-10 pointer-events-none">
            <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-white/30 blur-2xl" />
            <div className="absolute -bottom-12 -left-12 w-48 h-48 rounded-full bg-white/20 blur-2xl" />
          </div>
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-4">
              <Mail className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-xl font-black text-white font-display tracking-tight">
              Recibe propiedades antes que nadie
            </h2>
            <p className="text-sm text-blue-100 mt-2 max-w-xs mx-auto leading-relaxed">
              Un correo diario con las propiedades que coinciden con lo que buscas. Sin spam, sin ruido.
            </p>
          </div>
        </div>

        {/* Contenido */}
        <div className="px-8 py-8 -mt-6 relative z-10">
          {showSuccess ? (
            /* Estado de éxito */
            <div className="text-center space-y-4 py-6">
              <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8 text-emerald-500" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 font-display">¡Suscripción confirmada! 🎉</h3>
                <p className="text-sm text-slate-500 mt-2 max-w-xs mx-auto leading-relaxed">
                  Te enviamos un correo de bienvenida. Revisa tu bandeja de entrada.
                </p>
              </div>
              <button
                onClick={handleClose}
                className="px-6 py-2.5 rounded-xl bg-[#0214a4] hover:bg-blue-600 text-white font-bold text-sm transition-colors"
              >
                Cerrar
              </button>
            </div>
          ) : (
            /* Formulario */
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-3">
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    ref={inputRef}
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setStatus('idle'); }}
                    placeholder="Tu correo electrónico *"
                    required
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                  />
                </div>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Tu nombre (opcional)"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                  />
                </div>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="tel"
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="Tu WhatsApp (opcional)"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                  />
                </div>
              </div>

              {/* Mensaje de error */}
              {status === 'error' && (
                <div className="flex items-start gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-600 font-medium">{errorMsg}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={status === 'loading'}
                className="w-full py-3.5 rounded-xl bg-[#0214a4] hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed text-white font-extrabold text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#0214a4]/20"
              >
                {status === 'loading' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Suscribiendo...
                  </>
                ) : (
                  'Suscribirme gratis'
                )}
              </button>

              <div className="flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                <p className="text-[11px] text-slate-400 text-center">
                  1 correo al día · Cancela cuando quieras · Sin spam
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
