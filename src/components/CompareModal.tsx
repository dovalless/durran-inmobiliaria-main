import React, { useState, useEffect, useMemo } from 'react';
import { X, Scale, Trash2, Check, ExternalLink, ArrowRight, Sparkles, Loader2, RefreshCw, BarChart3 } from 'lucide-react';
import { HouseProject } from '../types';
import { formatDisplayPrice, getDisplayPriceUSD } from '../lib/format';
import { optimizeImageUrl } from '../lib/images';
import { useAIStream, extractStreamField } from '../hooks/useAIStream';
import { ChartsPanel } from './charts';
import { reportConversionEvent, buildWaMe } from '../lib/conversion';
import { trackInteraction } from '../lib/interest';

interface CompareModalProps {
 isOpen: boolean;
 onClose: () => void;
 comparedHouses: HouseProject[];
 onRemoveCompare: (houseId: string) => void;
 onClearAll: () => void;
 onSelectHouseDetail: (house: HouseProject) => void;
}

interface CompareAnalysis {
 overview: string;
 prosConPros: string[];
 bestValue: string;
 bestForFamilies: string;
 bestForInvestment: string;
 recommendation: string;
 comparisonMatrix?: Record<string, unknown>[];
}

const ANALYSIS_FIELDS: { key: keyof CompareAnalysis; title: string; icon: typeof Scale }[] = [
 { key: 'overview', title: 'Resumen General', icon: Scale },
 { key: 'bestValue', title: 'Mejor Relación Precio / Valor', icon: Check },
 { key: 'bestForFamilies', title: 'Mejor Opción para Familias', icon: Check },
 { key: 'bestForInvestment', title: 'Mejor para Inversión / Alquiler', icon: Check },
 { key: 'recommendation', title: 'Recomendación Final', icon: Sparkles },
];

export const CompareModal: React.FC<CompareModalProps> = ({
 isOpen,
 onClose,
 comparedHouses,
 onRemoveCompare,
 onClearAll,
 onSelectHouseDetail,
}) => {
 const [isAnalyzing, setIsAnalyzing] = useState(false);
 const [analysis, setAnalysis] = useState<CompareAnalysis | null>(null);
 const [analysisError, setAnalysisError] = useState<string | null>(null);
 const [showCharts, setShowCharts] = useState(true);

 // Mejor opción DETERMINISTA por datos reales: más m² por dólar. Nunca se
 // inventa una "ganadora"; el CTA empuja hacia la casa con mejor valor real.
 const bestValueHouse = useMemo(() => {
   const priced = comparedHouses.filter((h) => getDisplayPriceUSD(h) > 0);
   if (priced.length === 0) return null;
   return priced.reduce((best, h) => {
     const bestRatio = best.totalAreaM2 / getDisplayPriceUSD(best);
     const hRatio = h.totalAreaM2 / getDisplayPriceUSD(h);
     return hRatio > bestRatio ? h : best;
   });
 }, [comparedHouses]);

 // Al abrir el comparador con obras, registramos la impresión (source compare).
 // Una sola por (lead, variante 'none', mes); suficiente para medir el CTR.
 useEffect(() => {
   if (isOpen && comparedHouses.length > 0) {
     reportConversionEvent({ eventType: 'CTA_IMPRESSION', source: 'compare' });
   }
   // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [isOpen, comparedHouses.length > 0]);

 const handleCompareCta = (house: HouseProject) => {
   const houseTitle = house.title;
   reportConversionEvent({
     houseId: house.id,
     eventType: 'CTA_CLICK',
     source: 'compare',
     ctx: { ctaVariant: 'compare-best-value', houseTitle },
   });
   reportConversionEvent({
     houseId: house.id,
     eventType: 'WHATSAPP_CONTACT',
     source: 'compare',
     ctx: { ctaVariant: 'compare-best-value', houseTitle },
   });
   trackInteraction(house.id, 'contact', { houseTitle });
   window.open(
     buildWaMe({
       house: { title: houseTitle, priceText: formatDisplayPrice(house) },
       action: 'combined',
     }),
     '_blank'
   );
 };

 // Streaming SSE: el overview se escribe en vivo mientras la IA termina.
 const aiStream = useAIStream<any>('/api/ai-compare');
 const liveOverview = extractStreamField(aiStream.raw, 'overview');

 // Barra de progreso: rastrea cuántos campos del análisis JSON están completos.
 const AI_FIELDS = ['overview', 'prosConPros', 'bestValue', 'bestForFamilies', 'bestForInvestment', 'recommendation', 'comparisonMatrix'] as const;
 const progressPercent = useMemo(() => {
   if (!aiStream.raw) return 0;
   let count = 0;
   for (const field of AI_FIELDS) {
     // Campo de array: buscar que tenga al menos un elemento.
     if (field === 'prosConPros' || field === 'comparisonMatrix') {
       const re = new RegExp(`"${field}"\\s*:\\s*\\[`);
       if (re.test(aiStream.raw)) count++;
     } else {
       const re = new RegExp(`"${field}"\\s*:\\s*"[^"]{10,}"`);
       if (re.test(aiStream.raw)) count++;
     }
   }
   return Math.min(99, Math.round((count / AI_FIELDS.length) * 100));
 }, [aiStream.raw]);

 // Limpiar el estado cuando se cierra el modal.
 useEffect(() => {
   if (!isOpen) {
     aiStream.reset();
     setAnalysis(null);
     setAnalysisError(null);
     setIsAnalyzing(false);
   }
   // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [isOpen]);

 if (!isOpen) return null;

 const runAnalysis = async () => {
   setIsAnalyzing(true);
   setAnalysisError(null);
   setAnalysis(null);
   // Las obras viajan bastante livianas: el endpoint sólo usa un subconjunto
   // de campos para armar el contexto (ya NO duplica el JSON en el prompt).
   // El visitorId asocia esta comparación al perfil del visitante (ai_interests)
   // para que alimente el perfil del suscriptor.
   const vid = (() => {
     try {
       let v = localStorage.getItem('duran_visitor_id');
       if (!v) {
         v = `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
         localStorage.setItem('duran_visitor_id', v);
       }
       return v;
     } catch {
       return '';
     }
   })();
   const res = await aiStream.start({
     housesToCompare: comparedHouses.map((h) => ({ ...h, priceUSD: getDisplayPriceUSD(h) })),
     userPrompt: undefined,
     visitorId: vid,
   });
   if (!res.ok || !res.result?.analysis) {
     setAnalysisError(res.error || 'Ocurrió un error al conectar con la IA.');
   } else {
     setAnalysis(res.result.analysis);
   }
   setIsAnalyzing(false);
 };

 const renderField = (key: keyof CompareAnalysis, title: string) => {
   const value = analysis?.[key];
   if (!value) return null;
   return (
     <div className="rounded-2xl bg-white border border-slate-300 p-4 shadow-sm">
       <h4 className="text-[11px] font-bold text-blue-700 uppercase tracking-wider mb-1.5">{title}</h4>
       <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">{String(value)}</p>
     </div>
   );
 };

 return (
  <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/70 backdrop-blur-xl flex items-center justify-center p-4">
  <div
  className="w-full max-w-5xl bg-slate-50 border border-slate-200 rounded-3xl text-slate-800 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[85vh]"
  onClick={(e) => e.stopPropagation()}
  >
 {/* Header */}
 <div className="p-5 bg-gradient-to-r from-[#0214a4] via-blue-700 to-indigo-800 border-b border-blue-900 flex items-center justify-between shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 rounded-xl bg-white/15 border border-white/30 text-white shadow-lg">
 <Scale className="w-5 h-5" />
 </div>
 <div>
 <h3 className="text-lg font-bold text-white font-display tracking-wide">Comparativa DURÁN</h3>
 <p className="text-xs text-blue-100">Analiza, compara y decide tu mejor inversión</p>
 </div>
 </div>

 <div className="flex items-center gap-2">
 {comparedHouses.length > 1 && (
   <span className="px-2.5 py-1 rounded-full bg-white/15 border border-white/30 text-white text-xs font-bold font-mono">
     {comparedHouses.length} obras
   </span>
 )}
 {comparedHouses.length > 0 && (
 <button
 onClick={onClearAll}
 className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors shadow"
 >
 <Trash2 className="w-3.5 h-3.5 text-red-500" />
 Vaciar
 </button>
 )}
 <button
 onClick={onClose}
 className="p-2 rounded-xl text-blue-100 hover:text-white hover:bg-white/15 transition-colors"
 >
 <X className="w-5 h-5" />
 </button>
 </div>
 </div>

 {/* Comparison Content */}
 <div className="p-6 overflow-y-auto flex-1">
 {comparedHouses.length === 0 ? (
 <div className="text-center py-12 text-slate-500 space-y-3">
 <Scale className="w-12 h-12 mx-auto text-slate-400 opacity-50" />
 <p className="text-sm font-semibold">No has seleccionado obras para comparar.</p>
 <p className="text-xs text-slate-400 max-w-sm mx-auto">
 Haz clic en el icono de balanza en las tarjetas del catálogo para sumar modelos a la comparativa.
 </p>
 </div>
 ) : (
 <>
 {/* Comparativa Visual: gráficos premium, siempre visibles */}
 <div className="mb-6">
 <div className="flex items-center justify-between mb-3">
 <div className="flex items-center gap-2">
 <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600">
 <BarChart3 className="w-4 h-4" />
 </div>
 <div>
 <h4 className="text-sm font-bold text-slate-900">Comparativa Visual</h4>
 <p className="text-[11px] text-slate-500">Datos reales del catálogo, animados</p>
 </div>
 </div>
 <button
 onClick={() => setShowCharts((s) => !s)}
 className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold transition-colors"
 >
 {showCharts ? 'Ocultar' : 'Mostrar'}
 </button>
 </div>
 {showCharts && <ChartsPanel houses={comparedHouses} />}
 </div>

 <table className="w-full text-left text-xs border-collapse min-w-[600px]">
 <thead>
 <tr>
 <th className="p-3 bg-slate-200/70 text-slate-700 font-bold uppercase tracking-wider w-40">Especificación</th>
 {comparedHouses.map((house) => (
 <th key={house.id} className="p-3 bg-slate-200/70 border-l border-slate-300 min-w-[200px] align-top">
 <div className="space-y-2">
 <img
 src={optimizeImageUrl(house.heroImage, 480, 70)}
 alt={house.title}
 className="w-full h-24 object-cover rounded-xl border border-slate-200"
 />
 <div className="flex items-center justify-between">
 <span className="font-bold text-slate-900 text-sm truncate">{house.title}</span>
 <button
 onClick={() => onRemoveCompare(house.id)}
 className="text-slate-400 hover:text-rose-500"
 title="Quitar"
 >
 <X className="w-4 h-4" />
 </button>
 </div>
 </div>
 </th>
 ))}
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-200">
 <tr>
 <td className="p-3 font-semibold text-slate-500">Estilo</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200 font-bold text-blue-600">{h.style}</td>
 ))}
 </tr>

 <tr>
 <td className="p-3 font-semibold text-slate-500">Precio / Presupuesto</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200 font-mono font-bold text-blue-600 text-sm">
 {formatDisplayPrice(h)}
 </td>
 ))}
 </tr>

 <tr>
 <td className="p-3 font-semibold text-slate-500">Superficie Total</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200 font-mono text-slate-700">{h.totalAreaM2} m²</td>
 ))}
 </tr>

 <tr>
 <td className="p-3 font-semibold text-slate-500">Dormitorios / Baños</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200 text-slate-700">
 {h.bedrooms} Dorm. / {h.bathrooms} Baños
 </td>
 ))}
 </tr>

 <tr>
 <td className="p-3 font-semibold text-slate-500">Eficiencia Energética</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200 text-emerald-600 font-bold">{h.energyRating}</td>
 ))}
 </tr>

 <tr>
 <td className="p-3 font-semibold text-slate-500">Acción</td>
 {comparedHouses.map((h) => (
 <td key={h.id} className="p-3 border-l border-slate-200">
 <button
 onClick={() => {
 onClose();
 onSelectHouseDetail(h);
 }}
 className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1 shadow-md"
 >
 <span>Ver Ficha</span>
 <ExternalLink className="w-3.5 h-3.5" />
 </button>
 </td>
 ))}
 </tr>
 </tbody>
 </table>

 {/* AI Analysis */}
 <div className="mt-6 border-t border-slate-200 pt-6">
 <div className="flex items-center justify-between mb-3">
 <div className="flex items-center gap-2">
 <div className="p-2 rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-lg shadow-indigo-500/25">
 <Sparkles className="w-4 h-4" />
 </div>
 <div>
 <h4 className="text-sm font-bold text-slate-900">Análisis Inteligente con IA</h4>
 <p className="text-[11px] text-slate-500">Gemini evalúa valor, familias e inversión de forma objetiva</p>
 </div>
 </div>
 {analysis && (
 <button
 onClick={runAnalysis}
 disabled={isAnalyzing}
 className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
 >
 <RefreshCw className="w-3.5 h-3.5" />
 Regenerar
 </button>
 )}
 </div>

 {!analysis && !isAnalyzing && (
 <button
 onClick={runAnalysis}
 className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer"
 >
 <Sparkles className="w-4 h-4" />
 Analizar Comparativa con IA
 </button>
 )}

 {isAnalyzing && (
 <div className="py-6 space-y-4">
   <div className="flex items-center gap-3 text-slate-500">
     <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
     <p className="text-xs font-semibold">Analizando las obras seleccionadas...</p>
   </div>
   {/* Barra de progreso: refleja cuántos campos del análisis ya llegaron */}
   <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
     <div className="flex items-center justify-between mb-2">
       <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Progreso del análisis</span>
       <span className="text-xs font-bold text-indigo-600 font-mono">{progressPercent}%</span>
     </div>
     <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
       <div
         className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-blue-600 transition-all duration-500 ease-out"
         style={{ width: `${Math.max(progressPercent, 2)}%` }}
       />
     </div>
     <p className="text-[11px] text-slate-400 mt-2">
       {progressPercent >= 99
         ? 'Análisis casi listo, armando el resultado final...'
         : progressPercent >= 60
         ? 'La IA está elaborando las recomendaciones...'
         : progressPercent >= 30
         ? 'Comparando superficies, precios y eficiencia...'
         : 'Preparando el análisis de las obras...'}
     </p>
   </div>
   {/* Overview en vivo mientras llegan los deltas */}
   {liveOverview && (
     <div className="rounded-2xl bg-white border border-blue-200 p-4 shadow-sm">
       <h4 className="text-[11px] font-bold text-blue-600 uppercase tracking-wider mb-1.5">Resumen General</h4>
       <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{liveOverview}▍</p>
     </div>
   )}
 </div>
 )}

 {analysisError && (
 <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs">
 {analysisError}
 </div>
 )}

 {analysis && (
 <div className="space-y-3">
 {ANALYSIS_FIELDS.map(({ key, title }) => renderField(key, title))}

 {Array.isArray(analysis.prosConPros) && analysis.prosConPros.length > 0 && (
 <div className="rounded-2xl bg-white border border-slate-300 p-4 shadow-sm">
 <h4 className="text-[11px] font-bold text-blue-700 uppercase tracking-wider mb-2">Pros y Contras por Obra</h4>
 <ul className="space-y-1.5">
 {analysis.prosConPros.map((item, i) => (
 <li key={i} className="text-xs text-slate-800 leading-relaxed flex gap-2">
 <ArrowRight className="w-3.5 h-3.5 mt-0.5 text-indigo-500 shrink-0" />
 <span className="whitespace-pre-line">{item}</span>
 </li>
 ))}
 </ul>
 </div>
 )}
 </div>
 )}

 {/* CTA de conversión (source compare): empuja la mejor opción real a
     WhatsApp con cotización + visita presencial, prefill completo. */}
 {bestValueHouse && (
 <div className="mt-6 rounded-2xl bg-gradient-to-br from-emerald-500 to-blue-700 p-5 text-white shadow-xl shadow-emerald-700/20">
 <div className="flex items-start gap-3">
 <div className="p-2 rounded-xl bg-white/15 border border-white/30 shrink-0">
 <Check className="w-5 h-5" />
 </div>
 <div className="flex-1">
 <h4 className="text-sm font-bold font-display tracking-wide">
 Ganadora por valor real: {bestValueHouse.title}
 </h4>
 <p className="text-[11px] text-white/90 mt-0.5">
 {bestValueHouse.totalAreaM2} m² · {formatDisplayPrice(bestValueHouse)} · {bestValueHouse.style}
 </p>
 <p className="text-[11px] text-white/80 mt-1">
 Mejor relación m²/dólar comparada con las demás obras de tu lista.
 </p>
 </div>
 </div>
 <button
 onClick={() => handleCompareCta(bestValueHouse)}
 className="mt-4 w-full py-3.5 rounded-xl bg-white text-emerald-700 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg transition-transform hover:scale-[1.01]"
 >
 <ArrowRight className="w-4 h-4" />
 Cotizar y Agendar Visita de esta obra
 </button>
 </div>
 )}
 </div>
 </>
 )}
 </div>
 </div>
 </div>
 );
};
