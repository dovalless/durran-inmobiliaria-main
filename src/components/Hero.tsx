import React, { useState, useRef, useEffect } from 'react';
import { Search, Sparkles, SlidersHorizontal, Shield, Award, Ruler, MapPin } from 'lucide-react';
import { motion } from 'motion/react';
import { HouseProject } from '../types';
import { formatDisplayPrice } from '../lib/format';
import { searchHouses } from '../lib/search';
import { optimizeImageUrl } from '../lib/images';
import BlurText from './reactbits/BlurText';

interface HeroProps {
  onSearch: (term: string) => void;
  onOpenAiChat: () => void;
  onOpenFilter: () => void;
  allHouses: HouseProject[];
  onSelectHouse: (house: HouseProject) => void;
}

export const Hero: React.FC<HeroProps> = ({
  onSearch,
  onOpenAiChat,
  onOpenFilter,
  allHouses,
  onSelectHouse,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const insideWrapper = wrapperRef.current?.contains(target);
      const insideDropdown = dropdownRef.current?.contains(target);
      if (!insideWrapper && !insideDropdown) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sugerencias: se usa el mismo buscador inteligente del catálogo, así el
  // desplegable entiende lenguaje natural ("alquiler 12000 dop con piscina").
  const suggestions = React.useMemo(() => {
    if (!searchInput.trim()) {
      return allHouses.slice(0, 5);
    }
    return searchHouses(allHouses, searchInput).slice(0, 6);
  }, [searchInput, allHouses]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch(searchInput);
    setIsFocused(false);
  };

  const quickTags = [
    'Villa Minimalista',
    'Modernas 3 Dormitorios',
    'Con Piscina',
    'Modular Eco',
    'Dúplex Urbano',
    'Casas de Campo'
  ];

  return (
    <section className="relative bg-[#f6f0e4] text-[#1c1917] min-h-[580px] flex items-center pt-8 pb-16 border-b border-[#1c1917]/10 transition-colors overflow-hidden">
      {/* Background Architectural Render Image with Gradient Overlays */}
      <div className="absolute inset-0 z-0 opacity-15 scale-105 transform overflow-hidden">
        <img
          src="https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1600&q=70"
          alt="Obra de construcción moderna y arquitectura de lujo"
          decoding="async"
          fetchPriority="low"
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#f6f0e4] via-[#f6f0e4]/80 to-[#f6f0e4]/40 " />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#c9a35f]/15 via-transparent to-transparent" />
      </div>

      {/* ReactBits Particles overlay */}
      <div className="absolute inset-0 z-0 pointer-events-none opacity-40">
        <div className="w-full h-full bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#0214a4]/10 via-transparent to-transparent" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 w-full">
        <div className="max-w-5xl">
          {/* Tagline Badge */}
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/60 border border-[#0214a4]/20 text-[#0214a4] text-[10px] font-bold mb-6 shadow-sm uppercase tracking-[0.2em]"
          >
            <span className="w-2 h-2 rounded-full bg-[#0214a4]" />
            <span>DURÁN INMOBILIARIA • Construcción Premium & Calidad Certificada</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-[#141312] leading-tight mb-6"
          >
            Construimos tu hogar con <br className="hidden sm:inline" />
            <span className="text-[#0214a4]">
              Ingeniería DURÁN e IA
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="text-base sm:text-lg text-[#4a443a] leading-relaxed mb-8 font-normal max-w-2xl"
          >
            Explora nuestro catálogo de residencias de diseño, simula presupuestos por m², o consultale a nuestro <strong className="text-[#0214a4] font-bold">Asesor Durán</strong> para encontrar la obra perfecta para tu terreno.
          </motion.p>

          {/* Combined Search Form */}
          <motion.div
            ref={wrapperRef}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="relative bg-white/60 p-3 rounded-2xl border border-[#1c1917]/10 shadow-2xl shadow-[#141312]/10 mb-6 z-40"
          >
            <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 flex items-center">
                <Search className="w-5 h-5 text-[#0214a4] absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => setIsFocused(true)}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    onSearch(e.target.value);
                    setIsFocused(true);
                  }}
                  placeholder="Busca con palabras: ej. alquiler 12,000 dop 3 habitaciones piscina..."
                  className="w-full bg-white/70 border border-[#1c1917]/15 text-[#141312] placeholder-[#6b6458]/60 rounded-xl pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-[#0214a4] transition-colors"
                />

                {isFocused && suggestions.length > 0 && (
                  <div
                    ref={dropdownRef}
                    className="absolute top-full left-0 right-0 mt-2 z-[80]"
                  >
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.15 }}
                        className="bg-[#fcfaf5] border border-[#c9a35f]/30 rounded-2xl shadow-2xl overflow-hidden divide-y divide-[#c9a35f]/10"
                      >
                        <div className="px-4 py-2 bg-[#fdf8ef] text-[10px] font-bold text-[#4a443a] uppercase tracking-wider flex items-center justify-between">
                          <span>{searchInput.trim() ? 'Sugerencias de Obras' : 'Obras Populares'}</span>
                          <span className="text-[#0214a4] font-grotesk">{suggestions.length} resultados</span>
                        </div>
                        <div className="max-h-72 overflow-y-auto">
                          {suggestions.map((house) => (
                            <div
                              key={house.id}
                              onClick={() => {
                                setSearchInput(house.title);
                                onSearch(house.title);
                                onSelectHouse(house);
                                setIsFocused(false);
                              }}
                              className="p-3 hover:bg-[#ede7da] transition-colors flex items-center gap-3 cursor-pointer group"
                            >
                              {house.heroImage ? (
                                <img
                                  src={optimizeImageUrl(house.heroImage, 120, 65, 90)}
                                  alt={house.title}
                                  className="w-12 h-9 rounded-lg object-cover border border-[#1c1917]/10"
                                />
                              ) : (
                                <div className="w-12 h-9 rounded-lg bg-[#0214a4] border border-[#1c1917]/10" />
                              )}
                              <div className="flex-1 min-w-0">
                                <h4 className="text-xs font-bold text-[#141312] group-hover:text-[#0214a4] transition-colors truncate">
                                  {house.title}
                                </h4>
                                <div className="flex items-center gap-2 text-[10px] text-[#6b6458]">
                                  <span className="font-grotesk text-[#0214a4]">{house.code}</span>
                                  <span>•</span>
                                  <span>{house.style}</span>
                                </div>
                              </div>
                              <span className="text-xs font-grotesk font-bold text-[#8c6d3f]">
                                {formatDisplayPrice(house)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    </div>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  id="btn-hero-search"
                  className="btn-couture-luxury px-6 py-3 rounded-xl bg-[#0214a4] hover:bg-[#1e2fbb] text-white font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#0214a4]/20 active:scale-95"
                >
                  <span>Buscar</span>
                  <Search className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenFilter}
                  id="btn-hero-filter"
                  className="px-4 py-3 rounded-xl bg-white/70 hover:bg-white text-[#141312] border border-[#1c1917]/15 text-xs font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#0214a4]" />
                  <span className="hidden sm:inline">Filtros</span>
                </button>
              </div>
            </form>

            {/* AI Callout Banner in Search */}
            <div className="mt-3 pt-3 border-t border-[#1c1917]/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide">
              <span className="text-[#4a443a] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#c9a35f]" />
                ¿Quieres que la IA encuentre tu proyecto?
              </span>
              <button
                type="button"
                onClick={onOpenAiChat}
                className="text-[#0214a4] hover:text-[#1e2fbb] underline underline-offset-4 flex items-center gap-1 transition-colors"
              >
                Hablar con Asesor Durán →
              </button>
            </div>
          </motion.div>

          {/* Quick Filter Tags */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="flex flex-wrap items-center gap-2 mb-10"
          >
            <span className="text-[10px] font-bold text-[#6b6458] uppercase tracking-[0.2em] mr-1">Búsquedas rápidas:</span>
            {quickTags.map((tag) => (
              <button
                key={tag}
                onClick={() => {
                  setSearchInput(tag);
                  onSearch(tag);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/60 border border-[#1c1917]/10 hover:border-[#0214a4]/50 text-[#4a443a] hover:text-[#0214a4] text-[11px] font-bold uppercase tracking-wider transition-all"
              >
                {tag}
              </button>
            ))}
          </motion.div>

          {/* Trust Highlights */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.5 }}
            className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-6 border-t border-[#1c1917]/10"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#0214a4]/5 border border-[#0214a4]/10 flex items-center justify-center text-[#0214a4]">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#141312]">Garantía 10 Años</h4>
                <p className="text-[10px] text-[#6b6458]">Estructura antisísmica</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#c9a35f]/10 border border-[#c9a35f]/20 flex items-center justify-center text-[#8c6d3f]">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#141312]">Precio Cerrado</h4>
                <p className="text-[10px] text-[#6b6458]">Presupuesto fijo</p>
              </div>
            </div>

            <div className="flex items-center gap-3 col-span-2 sm:col-span-1">
              <div className="w-10 h-10 rounded-xl bg-[#0214a4]/5 border border-[#0214a4]/10 flex items-center justify-center text-[#0214a4]">
                <Ruler className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#141312]">Diseño a Medida</h4>
                <p className="text-[10px] text-[#6b6458]">Adaptado a tu terreno</p>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
