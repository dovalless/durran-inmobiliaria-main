import React, { useState, useRef, useEffect } from 'react';
import { User, LogOut, Mail, Phone } from 'lucide-react';
import { CustomerUser } from '../lib/customer-auth';
import { getInitials, avatarColor } from '../lib/avatar';

interface UserAvatarButtonProps {
  /** Usuario autenticado o null si es anónimo. */
  user: CustomerUser | null;
  /** Abre el modal de login/registro. */
  onOpenAuth: () => void;
  /** Cierra sesión. */
  onSignOut: () => void;
}

/**
 * Botón de cuenta en la navbar, al estilo de las webs con "Registrarse / iniciar sesión".
 *
 * - Anónimo: botón redondo con icono User + "Iniciar sesión".
 * - Autenticado: avatar con imagen de Gravatar del email (fallback a iniciales
 *   con color). Al hacer clic abre un dropdown con nombre, email, WhatsApp
 *   y botón "Cerrar sesión".
 */
export const UserAvatarButton: React.FC<UserAvatarButtonProps> = ({ user, onOpenAuth, onSignOut }) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Cerrar el dropdown al hacer clic fuera.
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Resetear el fallback cuando cambia el usuario.
  useEffect(() => {
    setAvatarFailed(false);
    setDropdownOpen(false);
  }, [user?.email]);

  if (!user) {
    return (
      <button
        onClick={onOpenAuth}
        className="shrink-0 rounded-xl px-2 sm:px-3.5 py-2 sm:py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 sm:gap-2 active:scale-95 transition-all bg-[#0214a4] text-white shadow-lg shadow-[#0214a4]/25 hover:bg-blue-700"
        title="Iniciar sesión o crear cuenta"
      >
        <User className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">Iniciar sesión</span>
      </button>
    );
  }

  const initials = getInitials(user.name);
  const initialsColor = avatarColor(user.email);

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setDropdownOpen((o) => !o)}
        className="shrink-0 w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden border-2 border-blue-500/40 shadow-lg shadow-blue-500/20 flex items-center justify-center active:scale-95 transition-all hover:border-blue-500"
        title="Mi cuenta"
      >
        {!avatarFailed ? (
          <img
            src={user.avatarUrl}
            alt={user.name || user.email}
            className="w-full h-full object-cover"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className={`w-full h-full flex items-center justify-center text-white text-sm font-black ${initialsColor}`}>
            {initials}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {dropdownOpen && (
        <div className="absolute right-0 top-[calc(100%+8px)] w-64 rounded-2xl bg-white border border-slate-200 shadow-2xl shadow-slate-900/15 overflow-hidden z-50">
          <div className="px-4 py-4 bg-gradient-to-br from-[#0214a4] via-blue-700 to-blue-500">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/20 overflow-hidden flex items-center justify-center shrink-0">
                {!avatarFailed ? (
                  <img src={user.avatarUrl} alt={user.name || user.email} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-white text-sm font-black">{initials}</span>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-black text-white truncate">{user.name || 'Mi cuenta'}</p>
                <p className="text-[11px] text-blue-100 truncate">{user.email}</p>
              </div>
            </div>
          </div>

          <div className="p-2 space-y-0.5">
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-600">
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{user.email}</span>
            </div>
            {user.whatsappPhone && (
              <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-600">
                <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{user.whatsappPhone}</span>
              </div>
            )}
            <button
              onClick={() => { setDropdownOpen(false); onSignOut(); }}
              className="w-full flex items-center gap-2 px-3 py-2.5 mt-1 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </div>
  );
};