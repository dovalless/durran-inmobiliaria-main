/**
 * Labels y colores compartidos para las secciones de análisis del admin.
 * Evita duplicación entre SuscriptoresAnalytics, PropiedadesAnalytics y SubscriberDetailPanel.
 */

export const stageLabels: Record<string, string> = {
  discovering: 'Descubriendo',
  comparing: 'Comparando',
  evaluating: 'Evaluando',
  ready_to_contact: 'Listo para contactar',
  conversion_ready: 'Listo para comprar',
};

export const levelLabels: Record<string, string> = {
  cold: 'Frío',
  warm: 'Tibio',
  hot: 'Caliente',
  very_hot: 'Muy caliente',
};

export const readinessLabels: Record<string, string> = {
  LOW: 'Baja',
  MEDIUM: 'Media',
  HIGH: 'Alta',
  READY: 'Lista',
};

export const readinessColors: Record<string, string> = {
  LOW: 'bg-slate-800 text-slate-300',
  MEDIUM: 'bg-amber-500/10 text-amber-400',
  HIGH: 'bg-orange-500/10 text-orange-400',
  READY: 'bg-emerald-500/10 text-emerald-400',
};

export const levelColors: Record<string, string> = {
  cold: 'bg-slate-800 text-slate-300',
  warm: 'bg-amber-500/10 text-amber-400',
  hot: 'bg-orange-500/10 text-orange-400',
  very_hot: 'bg-red-500/10 text-red-400',
};
