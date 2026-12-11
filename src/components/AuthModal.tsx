import React, { useState, useCallback, useEffect, useRef } from 'react';
import { X, Mail, User, Phone, Loader2, AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { subscribeCustomer, loginCustomer, saveCustomerSession } from '../lib/customer-auth';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Se llama cuando el usuario se autentica (para refrescar el avatar). */
  onAuthenticated?: () => void;
}

/**
 * Modal de login / registro para el catálogo DURÁN.
 *
 * Un solo formulario con dos modos:
 * - "Iniciar sesión": email + contraseña.
 * - "Crear cuenta": email + contraseña + nombre + WhatsApp.
 *
 * Usa Supabase Auth; los datos extra (nombre, WhatsApp) se guardan en
 * user_metadata y aparecen en el avatar/dropdown del usuario.
 */
export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const emailRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  // Focus en el email al abrir.
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => emailRef.current?.focus(), 200);
    }
  }, [isOpen]);

  // Cerrar con Escape.
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const switchMode = useCallback((m: 'login' | 'register') => {
    setMode(m);
    setStatus('idle');
    setErrorMsg('');
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg('Ingresa un correo electrónico válido.');
      setStatus('error');
      return;
    }
    if (!whatsappPhone.trim()) {
      setErrorMsg('Escribe tu número de WhatsApp.');
      setStatus('error');
      return;
    }
    if (mode === 'register' && !name.trim()) {
      setErrorMsg('Escribe tu nombre completo.');
      setStatus('error');
      return;
    }

    setStatus('loading');
    setErrorMsg('');

    try {
      if (mode === 'register') {
        // Registrarse = suscribirse al newsletter (este correo ya está programado
        // para dar la bienvenida). Upsert por email: nunca se duplica.
        const res = await subscribeCustomer(email, name, whatsappPhone);
        if (!res.ok) {
          setErrorMsg(res.error || 'Error al registrarte. Intenta de nuevo.');
          setStatus('error');
          return;
        }
        // Guardar la sesión local (email + nombre + WhatsApp) para mostrar el avatar.
        saveCustomerSession(email.trim().toLowerCase(), name.trim(), whatsappPhone.trim());
        setSuccessMsg('Cuenta creada. ¡Bienvenido a DURÁN! Te enviamos un correo de bienvenida.');
      } else {
        // Iniciar sesión = verificar email + WhatsApp (el número es tu contraseña).
        const res = await loginCustomer(email, whatsappPhone);
        if (!res.ok) {
          setErrorMsg(res.error || 'No se pudo iniciar sesión.');
          setStatus('error');
          return;
        }
        setSuccessMsg('Sesión iniciada. ¡Hola de nuevo!');
      }

      setStatus('success');
      setShowSuccess(true);
      onAuthenticated?.();
      // Cerrar el modal tras un instante para que se vea el check.
      setTimeout(onClose, 900);
    } catch {
      setErrorMsg('Error de conexión. Verifica tu internet e intenta de nuevo.');
      setStatus('error');
    }
  }, [mode, email, name, whatsappPhone, onAuthenticated, onClose]);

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
      aria-label={mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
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
          <div className="absolute inset-0 opacity-10 pointer-events-none">
            <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-white/30 blur-2xl" />
            <div className="absolute -bottom-12 -left-12 w-48 h-48 rounded-full bg-white/20 blur-2xl" />
          </div>
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-4">
              <User className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-xl font-black text-white font-display tracking-tight">
              {mode === 'login' ? 'Iniciar sesión' : 'Crea tu cuenta'}
            </h2>
            <p className="text-sm text-blue-100 mt-2 max-w-xs mx-auto leading-relaxed">
              {mode === 'login'
                ? 'Entra con tu correo y tu número de WhatsApp para guardar tus favoritos.'
                : 'Regístrate con tu correo, nombre y WhatsApp para guardar tus favoritos y recibir las mejores propiedades.'}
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
              <h3 className="text-lg font-bold text-slate-900 font-display">¡Listo! 🎉</h3>
              <p className="text-sm text-slate-500 mt-2 max-w-xs mx-auto leading-relaxed">
                {successMsg}
              </p>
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
                    ref={emailRef}
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setStatus('idle'); }}
                    placeholder="Tu correo electrónico *"
                    required
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                  />
                </div>

                {mode === 'register' && (
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => { setName(e.target.value); setStatus('idle'); }}
                      placeholder="Nombre completo *"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                    />
                  </div>
                )}

                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="tel"
                    value={whatsappPhone}
                    onChange={(e) => { setWhatsappPhone(e.target.value); setStatus('idle'); }}
                    placeholder={mode === 'login' ? 'Tu número de WhatsApp *' : 'Tu WhatsApp * (ej: 809-555-1234)'}
                    required
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0214a4]/30 focus:border-[#0214a4] transition-all font-medium"
                  />
                </div>
                {mode === 'login' && (
                  <p className="text-[11px] text-slate-400 text-center -mt-1">
                    Usa el mismo número de WhatsApp de tu registro — funciona como tu contraseña.
                  </p>
                )}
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
                    {mode === 'login' ? 'Iniciando sesión...' : 'Creando tu cuenta...'}
                  </>
                ) : (
                  mode === 'login' ? 'Iniciar sesión' : 'Crear mi cuenta'
                )}
              </button>

              {/* Cambio de modo */}
              <div className="text-center">
                {mode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-xs font-bold text-[#0214a4] hover:text-blue-700 transition-colors"
                  >
                    ¿No tienes cuenta? <span className="underline">Créala aquí</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs font-bold text-[#0214a4] hover:text-blue-700 transition-colors"
                  >
                    ¿Ya tienes cuenta? <span className="underline">Inicia sesión</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                <p className="text-[11px] text-slate-400 text-center">
                  Tus datos están protegidos. Solo los usamos para mejorar tu experiencia.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};