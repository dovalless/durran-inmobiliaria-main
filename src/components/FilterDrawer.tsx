import React, { useMemo } from 'react';
import { X, SlidersHorizontal, RotateCcw, Check, Sparkles, Building, DollarSign, Ruler, Bed, Bath, Layers, Zap } from 'lucide-react';
import { FilterState, HouseProject } from '../types';
import { getDisplayPriceUSD } from '../lib/format';
import { getDynamicMetadata } from '../lib/supabase';

interface FilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  filters: FilterState;
  onFilterChange: (updated: FilterState) => void;
  onResetFilters: () => void;
  totalResultsCount: number;
  listingOptions?: string[];
  houses: HouseProject[];
}

export const FilterDrawer: React.FC<FilterDrawerProps> = ({
  isOpen,
  onClose,
  filters,
  onFilterChange,
  onResetFilters,
  totalResultsCount,
  listingOptions,
  houses,
}) => {
  const allHouses = houses || [];

  // Opciones derivadas dinámicamente de las variables reales de los proyectos,
  // con valores de respaldo solo cuando aún no hay datos cargados.
  // Precio máximo dinámico según tipo de operación (dato real guardado en admin)
  const maxPriceByType = (type: string) => {
    const arr = allHouses.filter(h => (h.listingType||'Venta') === (type||'Todos')).map(h => h.listingType==='Alquiler' ? (h.priceEstimateDOP || Math.round((h.priceEstimateUSD||0)*58)) : (h.priceEstimateUSD||0));
    if (!arr.length) return type==='Alquiler' ? 50000 : 1000000;
    const maxVal = Math.max(...arr);
    return Math.ceil(maxVal * 1.05); // levemente superior al más caro
  };
  const { houseStyles, listingTypes, cities, zones, energies, buildStatuses, areaLimit, bedroomOptions, bathroomOptions, adminStyles, adminCities, adminZones, adminBuildStatuses } = useMemo(() => {
    const unique = (values: (string | undefined)[], fallback: string[]): string[] => {
      const set = new Set<string>();
      for (const v of values) {
        const t = (v || '').trim();
        if (t) set.add(t);
      }
      return set.size > 0 ? Array.from(set).sort((a, b) => a.localeCompare(b, 'es')) : fallback;
    };

    const prices = allHouses.map((h) => getDisplayPriceUSD(h)).filter((p) => p > 0);
    const areas = allHouses.map((h) => h.totalAreaM2).filter((a) => a > 0);
    const maxPriceUSD = prices.length > 0 ? Math.ceil(Math.max(...prices) * 1.05) : 1000000;
    const maxAreaM2 = areas.length > 0 ? Math.max(...areas) : 350;
    const maxBedrooms = Math.max(1, ...allHouses.map((h) => h.bedrooms || 1));
    const maxBathrooms = Math.max(1, ...allHouses.map((h) => h.bathrooms || 1));

    // Dinámico directo desde casas; sin respaldo genérico para que coincida 1:1 con Supabase/admin
    // Extraemos los valores exactos de Supabase/admin, sin respaldo estático
    const adminData = getDynamicMetadata ? { styles: [], cities: [], zones: [] } : { styles: [], cities: [], zones: [] };
    const presentStyles = unique(allHouses.map((h) => h.style), adminData.styles);
    const presentListing = unique([...allHouses.map((h) => h.listingType || ''), ...(listingOptions || [])], ['Venta', 'Alquiler', 'Solar']);
    const presentCities = unique(allHouses.map((h) => h.city), []);
    const presentZones = unique(allHouses.map((h) => h.locationZone), []);
    const presentEnergies = unique(allHouses.map((h) => h.energyRating), ['A+', 'A', 'B']);
    const presentBuildStatuses = unique(allHouses.map((h) => h.buildStatus), ['Proyecto / En Plano', 'En Construcción', 'Lista para Entregar']);

    return {
      houseStyles: ['Todos', ...presentStyles],
      listingTypes: ['Todos', ...new Set(['Venta', 'Alquiler', 'Solar', ...presentListing])].sort(),
      cities: ['Todas', ...presentCities],
      zones: ['Todas', ...presentZones],
      energies: ['Todos', ...presentEnergies],
      buildStatuses: ['Todos', ...presentBuildStatuses],
      areaLimit: Math.max(80, Math.ceil(maxAreaM2 / 10) * 10),
      bedroomOptions: ['Todos', ...Array.from({ length: maxBedrooms }, (_, i) => i + 1)],
      bathroomOptions: ['Todos', ...Array.from({ length: maxBathrooms }, (_, i) => i + 1)],
    };
  }, [allHouses, listingOptions]);

  if (!isOpen) return null;

 const handleAmenityToggle = (key: keyof FilterState['amenities']) => {
 onFilterChange({
 ...filters,
 amenities: {
 ...filters.amenities,
 [key]: !filters.amenities[key],
 },
 });
 };

  const priceLimit = maxPriceByType(filters.listingType);
 return (
  <div className="fixed inset-0 z-[80] overflow-hidden bg-slate-950/70 backdrop-blur-sm flex justify-end">
  <div 
  className="w-full max-w-md crystal-glass glass-static glass-edge border-white/60 text-slate-800 h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-300"
  onClick={(e) => e.stopPropagation()}
  >
 {/* Header */}
 <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50 ">
 <div className="flex items-center gap-2.5">
  <div className="p-2 rounded-xl bg-[#0214a4]/10 border border-[#0214a4]/20 text-[#0214a4] ">
  <SlidersHorizontal className="w-5 h-5" />
  </div>
 <div>
 <h3 className="text-lg font-bold text-slate-900 ">Filtros de Búsqueda</h3>
 <p className="text-xs text-slate-500 ">Filtra por especificaciones técnicas y presupuesto</p>
 </div>
 </div>
 <button
 onClick={onClose}
 className="p-2 rounded-xl text-slate-500 hover:text-slate-900 :text-white hover:bg-slate-200 :bg-slate-800 transition-colors"
 >
 <X className="w-5 h-5" />
 </button>
 </div>

 {/* Scrollable Form Body */}
 <div className="flex-1 overflow-y-auto p-5 space-y-6">
 {/* Operación: Venta o Alquiler */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 flex items-center gap-2">
  <Building className="w-4 h-4" />
  Tipo de Operación
  </label>
 <div className="flex flex-wrap gap-2">
 {listingTypes.map((type) => (
 <button
 key={type}
 type="button"
 onClick={() => onFilterChange({ ...filters, listingType: type })}
 className={`min-w-[90px] px-4 py-2 rounded-xl text-xs font-bold transition-all ${
 filters.listingType === type
 ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20 border border-blue-400'
 : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-800 border border-slate-300 '
 }`}
 >
 {type}
 </button>
 ))}
 </div>
 </div>

 {/* Filtro por Ciudad */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 flex items-center gap-2">
  <Building className="w-4 h-4" />
  Ciudad / Ubicación
  </label>
  <select
  value={filters.city || 'Todas'}
  onChange={(e) => onFilterChange({ ...filters, city: e.target.value })}
  className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0214a4]"
  >
 {cities.map((city) => (
 <option key={city} value={city}>
 {city === 'Todas' ? '🏙️ Todas las ciudades' : `📍 ${city}`}
 </option>
 ))}
 </select>
 </div>

 {/* Filtro por Zona / Sector */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 flex items-center gap-2">
  <Building className="w-4 h-4" />
  Zona / Sector
  </label>
  <select
  value={filters.zone || 'Todas'}
  onChange={(e) => onFilterChange({ ...filters, zone: e.target.value })}
  className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0214a4]"
  >
  {zones.map((zone) => (
  <option key={zone} value={zone}>
  {zone === 'Todas' ? '🏘️ Todas las zonas' : `📍 ${zone}`}
  </option>
  ))}
  </select>
  </div>

 {/* Style Selector */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 flex items-center gap-2">
  <Building className="w-4 h-4" />
  Estilo Arquitectónico
  </label>
  <div className="flex flex-wrap gap-2">
  {houseStyles.map((style) => (
  <button
  key={style}
  type="button"
  onClick={() => onFilterChange({ ...filters, style })}
  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
  filters.style === style
  ? 'bg-[#0214a4] text-white font-bold shadow-md shadow-[#0214a4]/30'
  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-800 border border-slate-300 '
  }`}
  >
 {style}
 </button>
 ))}
 </div>
 </div>

 {/* Build Status */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 flex items-center gap-2">
  <Layers className="w-4 h-4" />
  Estado de la Obra
  </label>
  <div className="flex flex-wrap gap-2">
  {buildStatuses.map((status) => (
  <button
  key={status}
  type="button"
  onClick={() => onFilterChange({ ...filters, buildStatus: status })}
  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
  filters.buildStatus === status
  ? 'bg-[#0214a4] text-white font-bold shadow-md'
  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-800 border border-slate-300 '
  }`}
  >
 {status}
 </button>
 ))}
 </div>
 </div>

 {/* Price Range Slider */}
 <div>
 <div className="flex items-center justify-between mb-2">
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider flex items-center gap-2">
  <DollarSign className="w-4 h-4" />
  Presupuesto Máximo
  </label>
<span className="text-xs font-mono font-bold text-[#0214a4] ">
  Hasta ${(filters.priceCurrency==='DOP' ? Math.round(Math.min(filters.maxPrice, priceLimit)*58) : Math.min(filters.maxPrice, priceLimit)).toLocaleString()} {filters.priceCurrency||'USD'}
  </span>
  </div>
  <input
  type="range"
  min={0}
  max={priceLimit}
  step={1}
  value={Math.min(filters.maxPrice, priceLimit)}
  onChange={(e) => onFilterChange({ ...filters, maxPrice: Number(e.target.value) })}
  className="w-full accent-[#0214a4] bg-slate-200 h-2 rounded-lg cursor-pointer"
  />
  <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
  <span>$0 {filters.priceCurrency||'USD'}</span>
  <span>${(filters.priceCurrency==='DOP'?Math.round(priceLimit*58):priceLimit).toLocaleString()}+ {filters.priceCurrency||'USD'}</span>
  </div>
 </div>

<div className="bg-blue-50/60 border border-blue-100 rounded-xl p-3 space-y-3 mb-4">
  <div className="font-bold text-xs text-[#0214a4]">Alquiler / Venta dinámica (del Admin)</div>
  <div className="flex gap-2">
    <button type="button" onClick={() => onFilterChange({ ...filters, listingType: 'Alquiler', priceCurrency: 'USD' })} className={`px-2 py-1 rounded text-xs font-bold border ${filters.listingType==='Alquiler'?'bg-blue-600 text-white':'bg-white text-slate-600'}`}>Alquiler USD</button>
    <button type="button" onClick={() => onFilterChange({ ...filters, listingType: 'Alquiler', priceCurrency: 'DOP' })} className={`px-2 py-1 rounded text-xs font-bold border ${filters.listingType==='Alquiler'?'bg-blue-600 text-white':'bg-white text-slate-600'}`}>Alquiler DOP</button>
    <button type="button" onClick={() => onFilterChange({ ...filters, listingType: 'Venta', priceCurrency: 'USD' })} className={`px-2 py-1 rounded text-xs font-bold border ${filters.listingType==='Venta'?'bg-blue-600 text-white':'bg-white text-slate-600'}`}>Venta USD</button>
    <button type="button" onClick={() => onFilterChange({ ...filters, listingType: 'Venta', priceCurrency: 'DOP' })} className={`px-2 py-1 rounded text-xs font-bold border ${filters.listingType==='Venta'?'bg-blue-600 text-white':'bg-white text-slate-600'}`}>Venta DOP</button>
  </div>
  <div className="text-[10px]">Renta / Precio: ${filters.maxPrice.toLocaleString()} {filters.priceCurrency||'USD'}</div>
  <div className="grid grid-cols-2 gap-2">
    <input type="number" placeholder="Mes contrato" min={0} max={36} value={filters.contractMonths||''} onChange={e=>onFilterChange({...filters,contractMonths:+e.target.value||0})} className="w-full text-xs bg-white border rounded px-2 py-1"/>
    <input type="number" placeholder="Depósito (meses)" min={0} max={6} value={filters.depositMonths||''} onChange={e=>onFilterChange({...filters,depositMonths:+e.target.value||0})} className="w-full text-xs bg-white border rounded px-2 py-1"/>
  </div>
</div>
 {/* Area Range Slider */}
 <div>
 <div className="flex items-center justify-between mb-2">
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider flex items-center gap-2">
  <Ruler className="w-4 h-4" />
  Superficie Mínima (m²)
  </label>
<span className="text-xs font-mono font-bold text-[#0214a4] ">
  Desde {Math.min(filters.minArea, areaLimit)} m²
  </span>
  </div>
  <input
  type="range"
  min={0}
  max={areaLimit}
  step={10}
  value={Math.min(filters.minArea, areaLimit)}
  onChange={(e) => onFilterChange({ ...filters, minArea: Number(e.target.value) })}
  className="w-full accent-[#0214a4] bg-slate-200 h-2 rounded-lg cursor-pointer"
  />
  <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
  <span>0 m²</span>
  <span>{areaLimit}+ m²</span>
  </div>
 </div>

 {/* Bedrooms & Bathrooms */}
 <div className="grid grid-cols-2 gap-4">
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2 flex items-center gap-1.5">
  <Bed className="w-4 h-4" />
  Dormitorios
  </label>
<div className="flex gap-1">
  {bedroomOptions.map((num) => (
  <button
  key={num.toString()}
  type="button"
  onClick={() => onFilterChange({ ...filters, bedrooms: num as any })}
  className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
  filters.bedrooms === num
  ? 'bg-[#0214a4] text-white'
  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-700'
  }`}
  >
  {num === 'Todos' ? 'Todos' : `${num}+`}
  </button>
  ))}
  </div>
  </div>

  <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2 flex items-center gap-1.5">
  <Bath className="w-4 h-4" />
  Baños
  </label>
  <div className="flex gap-1">
  {bathroomOptions.map((num) => (
  <button
  key={num.toString()}
  type="button"
  onClick={() => onFilterChange({ ...filters, bathrooms: num as any })}
  className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
  filters.bathrooms === num
  ? 'bg-[#0214a4] text-white'
  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-700'
  }`}
  >
 {num === 'Todos' ? 'Todos' : `${num}+`}
 </button>
 ))}
 </div>
 </div>
 </div>

 {/* Energy Rating */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2 flex items-center gap-1.5">
  <Zap className="w-4 h-4" />
  Eficiencia Energética
  </label>
 <div className="flex gap-2 flex-wrap">
 {energies.map((rating) => (
 <button
 key={rating}
 type="button"
 onClick={() => onFilterChange({ ...filters, energyRating: rating })}
 className={`flex-1 min-w-[52px] py-1.5 rounded-lg text-xs font-bold transition-all ${
 filters.energyRating === rating
 ? 'bg-emerald-500 text-slate-950'
 : 'bg-slate-100 text-slate-700 hover:bg-slate-200 :bg-slate-700'
 }`}
 >
 {rating}
 </button>
 ))}
 </div>
 </div>

 {/* Amenities & Extras */}
 <div>
  <label className="text-xs font-bold text-[#0214a4] uppercase tracking-wider mb-2.5 block">
  Comodidades y Equipamiento
  </label>
 <div className="grid grid-cols-2 gap-2">
 {[
 { key: 'hasPool', label: 'Piscina / Solárium' },
 { key: 'hasGarden', label: 'Jardín / Patio' },
 { key: 'hasSolarPanels', label: 'Paneles Solares' },
 { key: 'hasDomotics', label: 'Sistema Domótico' },
 { key: 'hasRooftop', label: 'Rooftop Terraza' },
 { key: 'hasQuinchoBBQ', label: 'Quincho / Asador' },
 ].map(({ key, label }) => {
 const isChecked = filters.amenities[key as keyof FilterState['amenities']];
 return (
 <button
 key={key}
 type="button"
 onClick={() => handleAmenityToggle(key as keyof FilterState['amenities'])}
  className={`p-2.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between border transition-all ${
  isChecked
  ? 'bg-[#0214a4]/15 border-[#0214a4]/50 text-[#0214a4] font-bold'
  : 'bg-slate-100 border-slate-200 text-slate-700 hover:border-slate-400 :border-slate-700'
  }`}
  >
  <span>{label}</span>
  {isChecked && <Check className="w-4 h-4 text-[#0214a4] " />}
 </button>
 );
 })}
 </div>
 </div>
 </div>

 {/* Footer Actions */}
 <div className="p-5 border-t border-slate-200 bg-slate-50 flex items-center gap-3">
 <button
 type="button"
 onClick={onResetFilters}
 className="px-4 py-3 rounded-xl bg-slate-200 hover:bg-slate-300 :bg-slate-700 text-slate-800 text-xs font-bold transition-all flex items-center justify-center gap-1.5"
 >
 <RotateCcw className="w-4 h-4" />
 Limpiar
 </button>

  <button
  type="button"
  onClick={onClose}
  className="flex-1 py-3 rounded-xl bg-[#0214a4] hover:bg-blue-500 text-white text-xs font-bold transition-all shadow-lg shadow-[#0214a4]/25 text-center"
  >
  Ver {totalResultsCount} Obras Encontradas
  </button>
 </div>
 </div>
 </div>
 );
};
