import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  X, Loader2, Mail, Phone, Calendar, Clock, Eye, MessageCircle,
  Heart, TrendingUp, Target, Zap, ArrowRight,
} from 'lucide-react';
import { fetchSubscriberDetail, SubscriberDetailResponse } from '../../lib/admin-subscribers';
import { SubscriberAvatar } from './SubscriberAvatar';
import { fmtDwell, shortDate, shortNumber } from './ui';
import { AdminImage } from './AdminImage';
import { RadialGauge } from './charts';
import { BarList } from './BarList';
import { stageLabels, levelLabels, readinessLabels, readinessColors, levelColors } from '../../lib/admin-labels';

/**
 * Traduce la "próxima acción recomendada" del motor de conversión al panel.
 * Valores generados en lib/intent.ts (lib/intent.ts getNextBestAction).
 */
const NBA_LABELS: Record<string, { text: string; desc: string }> = {
  WHATSAPP_VISIT: { text: 'Agendar visita presencial', desc: 'El lead está muy caliente: invítalo a ver la propiedad.' },
  WHATSAPP_QUOTE: { text: 'Cotizar inmediato', desc: 'Pide presupuesto ahora para convertir la intención.' },
  SHOW_SIMILAR_HOUSES: { text: 'Mostrar propiedades similares', desc: 'Explora alternativas parecidas para mantener el interés.' },
  ASK_BUDGET: { text: 'Preguntar por presupuesto', desc: 'Aún no conocemos su rango de precios; conviene indagarlo.' },
  ASK_LOCATION: { text: 'Preguntar por zona', desc: 'Falta conocer la zona de su interés para afinar la oferta.' },
  CONTINUE_DISCOVERY: { text: 'Seguir descubriendo', desc: 'Sigue explorando el catálogo; aún está en fase de descubrimiento.' },
  GESTIONAR: { text: 'Gestionar lead caliente', desc: 'Contacta por el canal preferido y avanza el proceso.' },
};

/**
 * Panel slide-in desde la derecha con el detalle completo de un suscriptor:
 * foto, nombre, email, WhatsApp, score, etapa, propiedades favoritas,
 * tiempo total en fichas e historial de actividad.
 */
export const SubscriberDetailPanel: React.FC<{
  email: string;
  onClose: () => void;
}> = ({ email, onClose }) => {
  const [data, setData] = useState<SubscriberDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchSubscriberDetail(email)
      .then((d) => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive) setError(e?.message || 'Error al cargar.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [email]);

  // Cerrar con Escape
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const sub = data?.subscriber;

  const kindIcons: Record<string, React.ReactNode> = {
    view: <Eye className="w-3.5 h-3.5 text-blue-400" />,
    contact: <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />,
    favorite: <Heart className="w-3.5 h-3.5 text-rose-400" />,
    CTA_IMPRESSION: <Eye className="w-3.5 h-3.5 text-slate-400" />,
    CTA_CLICK: <ArrowRight className="w-3.5 h-3.5 text-amber-400" />,
    WHATSAPP_CONTACT: <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />,
    QUOTE_REQUEST: <TrendingUp className="w-3.5 h-3.5 text-blue-400" />,
    VISIT_REQUEST: <Target className="w-3.5 h-3.5 text-teal-400" />,
  };
  const kindLabels: Record<string, string> = {
    view: 'Vista', contact: 'Contacto', favorite: 'Favorito',
    CTA_IMPRESSION: 'CTA visto', CTA_CLICK: 'CTA clic',
    WHATSAPP_CONTACT: 'WhatsApp', QUOTE_REQUEST: 'Cotización',
    VISIT_REQUEST: 'Solicitud de visita',
  };

  return (
    <>
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Panel */}
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className="fixed right-0 top-0 h-full w-full max-w-full sm:max-w-lg bg-slate-950 border-l border-slate-800 shadow-2xl z-50 flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {sub && <SubscriberAvatar email={sub.email} name={sub.name} size={48} />}
            <div className="min-w-0">
              {loading ? (
                <div className="h-5 w-32 bg-slate-800 rounded animate-pulse" />
              ) : (
                <>
                  <p className="text-sm font-bold text-white truncate">{sub?.name || sub?.email}</p>
                  <p className="text-[11px] text-slate-400 truncate">{sub?.email}</p>
                </>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
            </div>
          )}
          {error && (
            <div className="p-8 text-center">
              <p className="text-xs text-slate-400">{error}</p>
            </div>
          )}
          {sub && !loading && !error && (
            <div className="p-5 space-y-6">

              {/* Badges de estado */}
              <div className="flex flex-wrap gap-2">
                {sub.conversionReadiness && (
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${readinessColors[sub.conversionReadiness] || 'bg-slate-800 text-slate-400'}`}>
                    {readinessLabels[sub.conversionReadiness] || sub.conversionReadiness}
                  </span>
                )}
                {sub.purchaseIntentLevel && (
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${levelColors[sub.purchaseIntentLevel] || 'bg-slate-800 text-slate-400'}`}>
                    {levelLabels[sub.purchaseIntentLevel] || sub.purchaseIntentLevel}
                  </span>
                )}
                {sub.behaviorStage && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-blue-500/10 text-blue-400">
                    {stageLabels[sub.behaviorStage] || sub.behaviorStage}
                  </span>
                )}
              </div>

              {/* Próxima acción recomendada (NBA) */}
              {sub.nextBestAction && (() => {
                const nba = NBA_LABELS[sub.nextBestAction] || { text: sub.nextBestAction, desc: 'Sigue la recomendación del motor de conversión.' };
                return (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
                    <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Zap className="w-3 h-3" /> Próxima acción recomendada
                    </p>
                    <p className="text-sm font-bold text-white mt-1.5">{nba.text}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{nba.desc}</p>
                  </div>
                );
              })()}

              {/* KPIs */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Score de intención</p>
                  <p className="text-xl font-black text-white tabular-nums mt-1">{sub.purchaseIntentScore}</p>
                </div>
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Engagement</p>
                  <p className="text-xl font-black text-white tabular-nums mt-1">{shortNumber(sub.engagementScore)}</p>
                </div>
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Días sin actividad</p>
                  <p className="text-xl font-black text-white tabular-nums mt-1">{sub.daysSinceLastActivity}</p>
                </div>
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Tiempo total en fichas</p>
                  <p className="text-xl font-black text-white tabular-nums mt-1">{fmtDwell(data?.totalDwellSec || 0)}</p>
                </div>
              </div>

              {/* WhatsApp */}
              <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 flex items-center gap-3">
                <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">WhatsApp</p>
                  <p className="text-xs text-white mt-0.5">
                    {sub.whatsappPhone || <span className="text-slate-500 italic">Sin WhatsApp registrado</span>}
                  </p>
                </div>
              </div>

              {/* Micro-gráficas: medidor de score + ranking de afinidad */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 flex flex-col items-center">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 self-start mb-1">Fuerza de intención</p>
                  <RadialGauge
                    value={sub.purchaseIntentScore}
                    max={100}
                    color={sub.purchaseIntentScore >= 66 ? '#34d399' : sub.purchaseIntentScore >= 33 ? '#f59e0b' : '#f43f5e'}
                    label="Score"
                    suffix=""
                    size={140}
                  />
                </div>
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <p className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 mb-3">Afinidad por propiedad</p>
                  {data?.favoriteProperties?.length ? (
                    <BarList
                      items={[...data.favoriteProperties]
                        .sort((a, b) => b.affinity - a.affinity)
                        .slice(0, 5)
                        .map((p) => ({
                          id: p.houseId,
                          label: p.title,
                          value: Math.round(p.affinity),
                          sub: p.dwellSec > 0 ? fmtDwell(p.dwellSec) : undefined,
                        }))}
                      color="#818cf8"
                      emptyText="Sin afinidad registrada."
                    />
                  ) : (
                    <p className="text-[11px] text-slate-500 py-4 text-center">Sin afinidad registrada.</p>
                  )}
                </div>
              </div>

              {/* Preferencias recolectadas */}
              {(() => {
                const prefs = sub.preferences || {};
                const styles = Array.isArray(prefs.styles) ? (prefs.styles as string[]) : [];
                const cities = Array.isArray(prefs.cities) ? (prefs.cities as string[]) : [];
                const priceMin = typeof prefs.priceMin === 'number' ? prefs.priceMin : null;
                const priceMax = typeof prefs.priceMax === 'number' ? prefs.priceMax : null;
                const bedrooms = typeof prefs.bedrooms === 'number' ? prefs.bedrooms : null;
                const hasAny = styles.length > 0 || cities.length > 0 || priceMin != null || priceMax != null || bedrooms != null;
                if (!hasAny) return null;
                return (
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-3">
                      <Mail className="w-3.5 h-3.5 inline mr-1" />
                      Preferencias recolectadas
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {styles.map((s) => (
                        <span key={`st-${s}`} className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-violet-500/10 text-violet-300 border border-violet-500/20">
                          Estilo · {s}
                        </span>
                      ))}
                      {cities.map((c) => (
                        <span key={`ci-${c}`} className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-teal-500/10 text-teal-300 border border-teal-500/20">
                          Zona · {c}
                        </span>
                      ))}
                      {(priceMin != null || priceMax != null) && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/20 tabular-nums">
                          Presupuesto · {priceMin != null ? `$${shortNumber(priceMin)}` : '?'}
                          {priceMax != null ? `–$${shortNumber(priceMax)}` : ' +'}
                        </span>
                      )}
                      {bedrooms != null && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                          {bedrooms}+ hab.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Propiedades favoritas */}
              {(data?.favoriteProperties?.length ?? 0) > 0 && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-3">
                    <Heart className="w-3.5 h-3.5 inline mr-1" />
                    Propiedades favoritas
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {data!.favoriteProperties.map((p) => (
                      <div key={p.houseId} className="rounded-xl bg-slate-900/70 border border-slate-800 overflow-hidden">
                        {p.heroImage && (
                          <AdminImage src={p.heroImage} alt={p.title} width={200} quality={60} className="w-full h-20 object-cover" />
                        )}
                        <div className="p-2">
                          <p className="text-[11px] font-bold text-white truncate">{p.title}</p>
                          <p className="text-[9px] text-slate-500">{p.city}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[9px] font-extrabold text-blue-400 bg-blue-500/10 rounded-full px-1.5 py-0.5 tabular-nums">
                              Afinidad {Math.round(p.affinity)}%
                            </span>
                            {p.dwellSec > 0 && (
                              <span className="text-[9px] text-slate-500 tabular-nums">{fmtDwell(p.dwellSec)}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[9px] text-slate-500 flex items-center gap-0.5">
                              <Eye className="w-2.5 h-2.5" />{p.views}
                            </span>
                            <span className="text-[9px] text-slate-500 flex items-center gap-0.5">
                              <Heart className="w-2.5 h-2.5" />{p.favorites}
                            </span>
                            <span className="text-[9px] text-slate-500 flex items-center gap-0.5">
                              <MessageCircle className="w-2.5 h-2.5" />{p.contacts}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Historial de actividad */}
              {(data?.activityHistory?.length ?? 0) > 0 && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-3">
                    <Clock className="w-3.5 h-3.5 inline mr-1" />
                    Historial de actividad
                  </p>
                  <div className="space-y-2">
                    {data!.activityHistory.map((h, i) => (
                      <div key={i} className="flex items-center gap-3 py-2 border-b border-slate-800/50 last:border-0">
                        {kindIcons[h.kind] || <Zap className="w-3.5 h-3.5 text-slate-400" />}
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] text-slate-200">
                            {kindLabels[h.kind] || h.kind}
                            {h.houseTitle && <span className="text-slate-400"> · {h.houseTitle}</span>}
                          </p>
                        </div>
                        <span className="text-[9px] text-slate-500 shrink-0 tabular-nums">
                          {h.createdAt ? shortDate(h.createdAt) : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Última actividad */}
              {sub.lastActivityAt && (
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <Calendar className="w-3 h-3" />
                  Última actividad: {shortDate(sub.lastActivityAt)}
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </>
  );
};
