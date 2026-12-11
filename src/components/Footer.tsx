import React from 'react';
import { Phone, Mail, MapPin, Download, ShieldCheck, ArrowUpRight, Sparkles } from 'lucide-react';
import { DuranLogo } from './DuranLogo';

interface FooterProps {
  onNavigateToSection: (sectionId: string) => void;
  onOpenAiChat: () => void;
  isDarkMode?: boolean;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigateToSection,
  onOpenAiChat,
  isDarkMode = true,
}) => {
  return (
    <footer id="contact" className="bg-slate-50 text-slate-700 border-t border-slate-300/60 transition-colors relative overflow-hidden">
      <div className="absolute inset-0 opacity-40 pointer-events-none">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#0214a4]/10 blur-3xl" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-blue-600/10 blur-3xl" />
      </div>
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Brand Col */}
          <div className="space-y-4">
            <div
              onClick={() => onNavigateToSection('catalog')}
              className="cursor-pointer inline-block"
            >
              <DuranLogo className="h-10" variant="dark" />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Empresa líder en desarrollo y construcción de residencias unifamiliares, villas de diseño y arquitectura de alta gama. Precio cerrado y garantía estructural.
            </p>

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg crystal-glass glass-edge border-white/60 text-xs text-[#0214a4] font-semibold shadow-sm">
              <ShieldCheck className="w-4 h-4 text-blue-500 " />
              <span>Garantía Estructural Certificada por 10 Años</span>
            </div>
          </div>

          {/* Quick Nav */}
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">Navegación Rápida</h4>
            <ul className="space-y-2.5 text-xs">
              <li>
                <button
                  onClick={() => onNavigateToSection('catalog')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Catálogo de Obras DURÁN
                </button>
              </li>
              <li>
                <button
                  onClick={onOpenAiChat}
                  className="hover:text-blue-600 transition-colors flex items-center gap-1 text-blue-600 font-semibold"
                >
                  <span>Asesor Inmobiliario Durán</span>
                  <Sparkles className="w-3 h-3 text-blue-500" />
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigateToSection('calculator')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Calculadora de Costos m²
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigateToSection('process')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Proceso de Obra DURÁN
                </button>
              </li>
            </ul>
          </div>

          {/* Contact Info */}
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">Contacto Comercial</h4>
            <ul className="space-y-3 text-xs">
              <li className="flex items-start gap-2.5 text-slate-600 ">
                <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Moca, Provincia Espaillat, República Dominicana</span>
              </li>
              <li className="flex items-center gap-2.5 text-slate-600 ">
                <Phone className="w-4 h-4 text-blue-600 shrink-0" />
                <span>829-853-0986</span>
              </li>
              <li className="flex items-center gap-2.5 text-slate-600 ">
                <Mail className="w-4 h-4 text-blue-600 shrink-0" />
                <span>jfdjuanduran@gmail.com</span>
              </li>
            </ul>
          </div>

          {/* Download Brochure */}
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">Dossier Técnico</h4>
            <p className="text-xs text-slate-600 mb-3">
              Descarga nuestro catálogo exclusivo de proyectos 2026 en PDF con planos y memoria descriptiva.
            </p>
            <a
              href="#catalog"
              className="px-4 py-3 rounded-xl crystal-glass glass-edge border-white/60 hover:border-blue-500/50 text-slate-800 text-xs font-bold transition-all flex items-center justify-center gap-2 hover:text-blue-600 shadow-sm"
            >
              <Download className="w-4 h-4 text-blue-600 " />
              <span>Descargar Catálogo PDF</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </a>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-slate-200/60 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 ">
          <p>© 2026 DURÁN Inmobiliaria & Arquitectura Residencial. Todos los derechos reservados.</p>
          <div className="flex gap-4">
            <span className="hover:text-slate-700 cursor-pointer">Términos y Condiciones</span>
            <span>•</span>
            <span className="hover:text-slate-700 cursor-pointer">Política de Privacidad</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
