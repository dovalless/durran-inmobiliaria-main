import React from 'react';
import { Compass, FileText, Hammer, Sparkles, KeyRound, Building2, Activity, Headphones, ShieldCheck, CheckCircle2 } from 'lucide-react';

export const ConstructionProcess: React.FC = () => {
 const steps = [
 {
 step: '01',
 title: 'Asesoría y Terreno',
 icon: Compass,
 description: 'Analizamos las condiciones de tu lote o te asesoramos en la elección. Definimos tus necesidades de m² y presupuesto.',
 },
 {
 step: '02',
 title: 'Proyecto 3D y Permisos',
 icon: FileText,
 description: 'Elaboramos anteproyecto, renders 3D realistas, carpetas técnicas e iniciamos gestiones municipales y de barrio privado.',
 },
 {
 step: '03',
 title: 'Cimentación y Estructura',
 icon: Hammer,
 description: 'Ejecución de bases, plateas de hormigón, mampostería estructural o paneles Steel Frame con ensayos de calidad continuos.',
 },
 {
 step: '04',
 title: 'Instalaciones y Acabados',
 icon: Sparkles,
 description: 'Montaje de redes eléctricas, sanitarias, aislaciones térmicas de alta densidad, revestimientos, aberturas DVH y pintura.',
 },
 {
 step: '05',
 title: 'Entrega y Supervisión Final',
 icon: KeyRound,
 description: 'Revisión final de estándares DURÁN, limpieza profunda de obra y entrega formal de llaves junto con tu certificado de garantía por 10 años.',
 },
 {
 step: '06',
 title: 'Alquiler de tu Propiedad',
 icon: Building2,
 description: 'Gestionamos el alquiler de tu vivienda: búsqueda y selección de inquilinos, contrato, garantías y administración del cobro mensual.',
 },
 {
 step: '07',
 title: 'Seguimiento de Obra en Tiempo Real',
 icon: Activity,
 description: 'Informes semanales con fotos, video y avance de tareas vía WhatsApp y panel de cliente. Vos acompañás cada etapa desde tu celular.',
 },
 {
 step: '08',
 title: 'Postventa y Garantía de 10 Años',
 icon: Headphones,
 description: 'Soporte técnico permanente: atención de consultas, mantenimiento preventivo y cobertura real de la garantía estructural DURÁN.',
 },
 ];

 return (
  <section id="process" className="py-16 bg-white text-slate-900 border-t border-slate-300/60 transition-colors relative overflow-hidden">
  <div className="absolute inset-0 opacity-40 pointer-events-none">
  <div className="absolute top-1/2 -left-24 w-80 h-80 rounded-full bg-[#0214a4]/10 blur-3xl" />
  <div className="absolute -top-24 right-1/3 w-72 h-72 rounded-full bg-blue-600/10 blur-3xl" />
  </div>
  <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
 <div className="text-center max-w-2xl mx-auto mb-12">
 <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-600 text-xs font-bold mb-3">
 <ShieldCheck className="w-3.5 h-3.5 text-red-500 " />
 <span>Método Constructivo Certificado DURÁN</span>
 </div>
 <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
 Nuestro Proceso de Obra DURÁN
 </h2>
 <p className="text-xs sm:text-sm text-slate-500 mt-2">
 Desde el primer boceto hasta la entrega final de llaves, garantizamos cumplimiento de plazos, presupuesto cerrado y la máxima calidad técnica.
 </p>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
 {steps.map((s, idx) => {
 const Icon = s.icon;
 return (
  <div
  key={idx}
  className="crystal-glass glass-edge p-5 rounded-2xl border-white/50 hover:border-blue-500/50 transition-all flex flex-col justify-between space-y-4 shadow-sm"
  >
  <div>
  <div className="flex items-center justify-between mb-3">
  <span className="text-2xl font-black text-blue-500/30 font-mono">{s.step}</span>
  <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600">
  <Icon className="w-5 h-5" />
  </div>
  </div>
 <h3 className="text-sm font-bold text-slate-900 mb-2">{s.title}</h3>
 <p className="text-xs text-slate-500 leading-relaxed">{s.description}</p>
 </div>

 <div className="pt-2 border-t border-slate-200 flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 ">
 <CheckCircle2 className="w-3.5 h-3.5" />
 <span>Control de Calidad DURÁN</span>
 </div>
 </div>
 );
 })}
 </div>
 </div>
 </section>
 );
};
