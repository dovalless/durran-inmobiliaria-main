import React, { useState } from 'react';
import { Calculator, DollarSign, Clock, Layers, Sparkles, Check, ArrowRight, Building, ShieldCheck, MessageCircle } from 'lucide-react';
import { reportConversionEvent, buildWaMe } from '../lib/conversion';

interface BudgetCalculatorProps {
 onRequestCustomQuote: (estimatedArea: number, estimatedPrice: number) => void;
}

export const BudgetCalculator: React.FC<BudgetCalculatorProps> = ({
 onRequestCustomQuote,
}) => {
 const [areaM2, setAreaM2] = useState<number>(180);
 const [qualityTier, setQualityTier] = useState<'standard' | 'premium' | 'luxury'>('premium');
 const [terrainType, setTerrainType] = useState<'flat' | 'slight' | 'complex'>('flat');

 const [extras, setExtras] = useState({
 pool: true,
 solar: false,
 domotics: true,
 quincho: true,
 landscaping: false,
 });

 const baseRates = {
 standard: 950,
 premium: 1200,
 luxury: 1550,
 };

 const terrainMultipliers = {
 flat: 1.0,
 slight: 1.05,
 complex: 1.15,
 };

 const extraCosts = {
 pool: 18000,
 solar: 8500,
 domotics: 4500,
 quincho: 9500,
 landscaping: 3500,
 };

 // Calculations
 const ratePerM2 = Math.round(baseRates[qualityTier] * terrainMultipliers[terrainType]);
 const baseConstructionCost = areaM2 * ratePerM2;

 const totalExtrasCost =
 (extras.pool ? extraCosts.pool : 0) +
 (extras.solar ? extraCosts.solar : 0) +
 (extras.domotics ? extraCosts.domotics : 0) +
 (extras.quincho ? extraCosts.quincho : 0) +
 (extras.landscaping ? extraCosts.landscaping : 0);

 const grandTotalUSD = baseConstructionCost + totalExtrasCost;

 // Estimated Months
 const estimatedMonths = Math.max(5, Math.ceil(areaM2 / 28));

 // CTA de conversión (source calculator): usar la calculadora con un monto
 // definido es una señal real de presupuesto. Reportamos QUOTE_REQUEST con el
 // monto y abrimos WhatsApp con prefill de "cotizar según mi presupuesto".
 // Nunca inventamos descuentos ni plazos: solo el dato que el usuario definió.
 const handleBudgetCta = () => {
   const budget = `USD $${grandTotalUSD.toLocaleString()} (aprox. ${areaM2} m²)`;
   reportConversionEvent({
     eventType: 'QUOTE_REQUEST',
     source: 'calculator',
     ctx: { budget, areaM2, estimatedMonths },
   });
   window.open(
     buildWaMe({
       budget,
       action: 'budget',
       house: { title: 'Proyecto DURÁN a medida' },
     }),
     '_blank'
   );
 };

 return (
  <section id="calculator" className="py-16 bg-slate-100 text-slate-900 border-t border-slate-300/60 transition-colors relative overflow-hidden">
  <div className="absolute inset-0 opacity-40 pointer-events-none">
  <div className="absolute -top-24 left-1/4 w-72 h-72 rounded-full bg-[#0214a4]/10 blur-3xl" />
  <div className="absolute -bottom-24 right-1/4 w-72 h-72 rounded-full bg-blue-600/10 blur-3xl" />
  </div>
  <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
 {/* Section Header */}
 <div className="text-center max-w-2xl mx-auto mb-12">
  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-700 text-xs font-bold mb-3">
  <Calculator className="w-3.5 h-3.5" />
  <span>Simulador de Obra DURÁN</span>
  </div>
  <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
  Calculadora de Costos de Construcción
  </h2>
  <p className="text-xs sm:text-sm text-slate-600 mt-2">
 Configura la superficie, nivel de terminaciones y adicionales para obtener una estimación en tiempo real de tu residencia DURÁN.
 </p>
 </div>

 <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
  {/* Controls Input Panel */}
  <div className="lg:col-span-7 crystal-glass glass-edge rounded-3xl p-6 border-white/50 space-y-6 shadow-xl transition-colors">
 {/* Area m2 slider */}
 <div>
 <div className="flex justify-between items-center mb-2">
 <label className="text-xs font-bold text-blue-600 uppercase tracking-wider">
 Superficie a Construir
 </label>
 <span className="text-base font-extrabold text-slate-900 font-mono">{areaM2} m²</span>
 </div>
 <input
 type="range"
 min={70}
 max={400}
 step={10}
 value={areaM2}
 onChange={(e) => setAreaM2(Number(e.target.value))}
 className="w-full accent-blue-600 bg-slate-200 h-2.5 rounded-lg cursor-pointer"
 />
 <div className="flex justify-between text-[11px] text-slate-500 mt-1 font-mono">
 <span>70 m² (Compacta)</span>
 <span>200 m² (Familiar)</span>
 <span>400 m² (Residencia)</span>
 </div>
 </div>

 {/* Quality Tier Cards */}
 <div>
 <label className="text-xs font-bold text-blue-600 uppercase tracking-wider block mb-2.5">
 Nivel de Acabados & Especificaciones DURÁN
 </label>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
 {[
 { id: 'standard', label: 'Estándar DURÁN', rate: 950, desc: 'Porcelanatos estándar, griferías monocomando, carpintería aluminio M3' },
 { id: 'premium', label: 'Premium Gold', rate: 1200, desc: 'Losa radiante, porcelanatos gran formato, aberturas DVH A40' },
 { id: 'luxury', label: 'Luxury Custom', rate: 1550, desc: 'Hormigón visto, domótica KNX, revestimientos importados, diseño exclusivo' },
 ].map((tier) => (
 <button
 key={tier.id}
 type="button"
 onClick={() => setQualityTier(tier.id as any)}
 className={`p-3.5 rounded-2xl border text-left transition-all ${
 qualityTier === tier.id
 ? 'bg-blue-600/15 border-blue-500 text-slate-900 shadow-lg'
 : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-400 :border-slate-700'
 }`}
 >
 <span className="text-xs font-bold block">{tier.label}</span>
 <span className="text-sm font-extrabold text-blue-600 font-mono mt-1 block">
 ${tier.rate} USD/m²
 </span>
 <span className="text-[10px] text-slate-500 block mt-1 leading-snug">{tier.desc}</span>
 </button>
 ))}
 </div>
 </div>

 {/* Terrain Type */}
 <div>
 <label className="text-xs font-bold text-blue-600 uppercase tracking-wider block mb-2">
 Topografía del Terreno
 </label>
 <div className="grid grid-cols-3 gap-2">
 {[
 { id: 'flat', label: 'Plano / Urbano' },
 { id: 'slight', label: 'Pendiente Suave' },
 { id: 'complex', label: 'Pendiente Compleja' },
 ].map((t) => (
 <button
 key={t.id}
 type="button"
 onClick={() => setTerrainType(t.id as any)}
 className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all ${
 terrainType === t.id
 ? 'bg-blue-600 text-white font-bold'
 : 'bg-slate-50 text-slate-700 border border-slate-200 '
 }`}
 >
 {t.label}
 </button>
 ))}
 </div>
 </div>

 {/* Extras Checkboxes */}
 <div>
 <label className="text-xs font-bold text-blue-600 uppercase tracking-wider block mb-2.5">
 Adicionales y Equipamiento Exterior
 </label>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
 {[
 { key: 'pool', label: 'Piscina de Hormigón (8x3.5m) con Deck', cost: 18000 },
 { key: 'solar', label: 'Sistema Solar Fotovoltaico (3.5 kW)', cost: 8500 },
 { key: 'domotics', label: 'Domótica Integral de Iluminación y Riego', cost: 4500 },
 { key: 'quincho', label: 'Quincho Gourmet Equipado con Asador', cost: 9500 },
 { key: 'landscaping', label: 'Paisajismo y Riego Automatizado', cost: 3500 },
 ].map(({ key, label, cost }) => {
 const isChecked = extras[key as keyof typeof extras];
 return (
 <button
 key={key}
 type="button"
 onClick={() =>
 setExtras({ ...extras, [key]: !isChecked })
 }
 className={`p-3 rounded-xl text-xs text-left border flex items-center justify-between transition-all ${
 isChecked
 ? 'bg-blue-600/15 border-blue-500 text-blue-600 font-bold'
 : 'bg-slate-50 border-slate-200 text-slate-600 '
 }`}
 >
 <div>
 <span className="font-semibold block">{label}</span>
 <span className="text-[10px] text-blue-600 font-mono">+ ${cost.toLocaleString()} USD</span>
 </div>
 {isChecked && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
 </button>
 );
 })}
 </div>
 </div>
 </div>

  {/* Results Summary Box */}
  <div className="lg:col-span-5 rounded-3xl p-6 space-y-6 transition-colors shadow-2xl crystal-glass glass-edge border-white/50">
 <div className="flex items-center justify-between pb-4 border-b border-slate-200 ">
 <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">Resumen de Estimación DURÁN</span>
  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-[10px] font-mono font-bold">
  Precio Cerrado
  </span>
  </div>

  <div className="space-y-4">
  <div>
  <span className="text-xs text-slate-600 block font-medium">Presupuesto Estimado Total:</span>
  <div className="text-3xl sm:text-4xl font-black text-blue-700 font-mono mt-1">
  ${grandTotalUSD.toLocaleString()} <span className="text-lg text-slate-500 font-normal">USD</span>
  </div>
  </div>

 <div className="grid grid-cols-2 gap-3 pt-2">
 <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 ">
 <span className="text-[10px] text-slate-500 block">Costo promedio por m²:</span>
 <span className="text-sm font-bold text-slate-900 font-mono">${Math.round(grandTotalUSD / areaM2)} USD/m²</span>
 </div>

 <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 ">
 <span className="text-[10px] text-slate-500 block">Tiempo estimado de obra:</span>
 <span className="text-sm font-bold text-blue-600 font-mono">{estimatedMonths} Meses</span>
 </div>
 </div>

 {/* Cost Breakdown */}
 <div className="space-y-2 text-xs pt-3 border-t border-slate-200 ">
 <div className="flex justify-between text-slate-700 ">
 <span>Obra Gruesa e Instalaciones:</span>
 <span className="font-mono text-slate-900 ">${Math.round(baseConstructionCost * 0.65).toLocaleString()} USD</span>
 </div>
 <div className="flex justify-between text-slate-700 ">
 <span>Terminaciones y Pinturas:</span>
 <span className="font-mono text-slate-900 ">${Math.round(baseConstructionCost * 0.35).toLocaleString()} USD</span>
 </div>
 <div className="flex justify-between text-slate-700 ">
 <span>Adicionales Seleccionados:</span>
 <span className="font-mono text-blue-600 ">${totalExtrasCost.toLocaleString()} USD</span>
 </div>
 </div>

 {/* Payment Milestones Plan */}
 <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
 <span className="text-[11px] font-bold text-slate-800 block mb-1">Esquema de Pagos por Hitos de Obra:</span>
 <div className="text-[11px] text-slate-700 flex justify-between">
 <span>• 20% Anticipo y Proyecto</span>
 <span className="font-mono">${Math.round(grandTotalUSD * 0.2).toLocaleString()} USD</span>
 </div>
 <div className="text-[11px] text-slate-700 flex justify-between">
 <span>• 30% Cimentación y Estructura</span>
 <span className="font-mono">${Math.round(grandTotalUSD * 0.3).toLocaleString()} USD</span>
 </div>
 <div className="text-[11px] text-slate-700 flex justify-between">
 <span>• 30% Muros, Cubierta e Instalaciones</span>
 <span className="font-mono">${Math.round(grandTotalUSD * 0.3).toLocaleString()} USD</span>
 </div>
 <div className="text-[11px] text-slate-700 flex justify-between">
 <span>• 20% Acabados y Entrega Final</span>
 <span className="font-mono">${Math.round(grandTotalUSD * 0.2).toLocaleString()} USD</span>
 </div>
 </div>

 {/* Action Button */}
 <button
 onClick={() => onRequestCustomQuote(areaM2, grandTotalUSD)}
 className="w-full py-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2"
 >
 <span>Solicitar Proyecto DURÁN para este Presupuesto</span>
 <ArrowRight className="w-4 h-4" />
 </button>

 {/* CTA de conversión (source calculator): empuja a WhatsApp con el presupuesto
     definido, sin que el usuario tenga que escribir nada. */}
 <button
 onClick={handleBudgetCta}
 className="w-full py-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
 >
 <MessageCircle className="w-4 h-4" />
 <span>Cotizar según mi presupuesto</span>
 </button>
 </div>
 </div>
 </div>
 </div>
 </section>
 );
};
