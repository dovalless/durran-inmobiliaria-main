import React, { useState } from 'react';
import { SlidersHorizontal, Heart, Scale, Calculator, Compass, Landmark, Home, Menu, X, ArrowRight } from 'lucide-react';
import { DuranLogo } from './DuranLogo';
import { curtainNavigate } from './PageCurtain';
import { UserAvatarButton } from './UserAvatarButton';
import { CustomerUser } from '../lib/customer-auth';

interface NavbarProps {
  onOpenAiChat: () => void;
  onOpenFilter: () => void;
  onOpenCompare: () => void;
  onOpenFavorites: () => void;
  onNavigateToSection: (sectionId: string) => void;
  favoritesCount: number;
  compareCount: number;
  activeFilterCount: number;
  /** Usuario autenticado del catálogo (null si es anónimo). */
  user?: CustomerUser | null;
  /** Abre el modal de login/registro. */
  onOpenAuth?: () => void;
  /** Cierra sesión. */
  onSignOut?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenAiChat,
  onOpenFilter,
  onOpenCompare,
  onOpenFavorites,
  onNavigateToSection,
  favoritesCount,
  compareCount,
  activeFilterCount,
  user = null,
  onOpenAuth,
  onSignOut,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full luxury-glass-nav text-[#1c1917] transition-all">
      <div className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 h-24 flex items-center justify-between">
        {/* Grupo izquierdo: logo */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          {/* Brand Logo - Redirects to Landing Page */}
          <div
            onClick={() => { curtainNavigate('/'); }}
            className="flex items-center cursor-pointer group py-1 active:scale-95 transition-transform duration-200"
            id="btn-nav-logo"
          >
            <DuranLogo className="h-14 sm:h-16 transition-transform duration-300 group-hover:scale-105" variant="dark" />
          </div>
        </div>

        {/* Center Nav Links - Desktop */}
        <nav className="hidden lg:flex items-center gap-8 text-[11px] font-grotesk font-bold uppercase tracking-[0.28em] text-[#4a443a]">
          <button
            onClick={() => { curtainNavigate('/'); }}
            className="hover:text-[#0214a4] transition-colors py-1 flex items-center gap-1.5 active:scale-95"
          >
            <span>Inicio</span>
          </button>

          <button
            onClick={() => onNavigateToSection('catalog')}
            className="hover:text-[#0214a4] transition-colors py-1 flex items-center gap-1.5 active:scale-95"
          >
            <span>Catálogo</span>
          </button>

          <button
            onClick={() => onNavigateToSection('calculator')}
            className="hover:text-[#0214a4] transition-colors py-1 flex items-center gap-1.5 active:scale-95"
          >
            <span>Cotizador</span>
          </button>

          <button
            onClick={() => onNavigateToSection('process')}
            className="hover:text-[#0214a4] transition-colors py-1 flex items-center gap-1.5 active:scale-95"
          >
            <span>Proceso</span>
          </button>

          <button
            onClick={() => onNavigateToSection('contact')}
            className="hover:text-[#0214a4] transition-colors py-1 flex items-center gap-1.5 active:scale-95"
          >
            <span>Contacto</span>
          </button>
        </nav>

        {/* Actions & Triggers */}
        <div className="flex items-center gap-3">
          {/* Mobile Menu Toggle */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden p-2 rounded-xl bg-white/60 border border-[#1c1917]/15 text-[#1c1917] active:scale-95 transition-transform"
            title="Menú"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          {/* Filter Button */}
          <button
            onClick={onOpenFilter}
            id="btn-open-filter-nav"
            className="px-3.5 py-2.5 rounded-xl bg-white/60 hover:bg-white text-[#1c1917] border border-[#1c1917]/15 text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-1.5 active:scale-95"
            title="Filtros avanzados"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0214a4]" />
            <span className="hidden md:inline">Filtros</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-[#0214a4] text-white text-[10px] font-bold flex items-center justify-center ml-0.5">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Compare Counter Button */}
          <button
            onClick={onOpenCompare}
            id="btn-open-compare-nav"
            className="px-3.5 py-2.5 rounded-xl bg-white/60 hover:bg-white text-[#1c1917] border border-[#1c1917]/15 text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-1.5 relative active:scale-95"
            title="Comparar obras"
          >
            <Scale className="w-3.5 h-3.5 text-[#c9a35f]" />
            <span className="hidden md:inline">Comparar</span>
            {compareCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0214a4] text-white text-[10px] font-bold flex items-center justify-center shadow-lg">
                {compareCount}
              </span>
            )}
          </button>

          {/* Favorites Counter Button */}
          <button
            onClick={onOpenFavorites}
            id="btn-open-favorites-nav"
            className="px-3.5 py-2.5 rounded-xl bg-white/60 hover:bg-white text-[#1c1917] border border-[#1c1917]/15 text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-1.5 relative active:scale-95"
            title="Obras favoritas"
          >
            <Heart className={`w-3.5 h-3.5 ${favoritesCount > 0 ? 'text-red-600 fill-red-600' : 'text-[#6b6458]'}`} />
            {favoritesCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-lg">
                {favoritesCount}
              </span>
            )}
          </button>

          {/* Cuenta / Iniciar sesión */}
          {onOpenAuth && onSignOut && (
            <UserAvatarButton user={user} onOpenAuth={onOpenAuth} onSignOut={onSignOut} />
          )}
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-[#f6f0e4] border-t border-[#1c1917]/10 px-6 py-6 space-y-3">
          {[
            { label: 'Inicio', action: () => { curtainNavigate('/'); } },
            { label: 'Catálogo', action: () => onNavigateToSection('catalog') },
            { label: 'Cotizador', action: () => onNavigateToSection('calculator') },
            { label: 'Proceso', action: () => onNavigateToSection('process') },
            { label: 'Contacto', action: () => onNavigateToSection('contact') },
          ].map((item) => (
            <button
              key={item.label}
              onClick={() => { item.action(); setMobileMenuOpen(false); }}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white/60 hover:bg-white transition-colors text-[#1c1917] text-xs font-bold uppercase tracking-[0.2em] text-left border border-[#1c1917]/10"
            >
              <span>{item.label}</span>
              <ArrowRight className="w-4 h-4 text-[#c9a35f]" />
            </button>
          ))}
        </div>
      )}
    </header>
  );
};
