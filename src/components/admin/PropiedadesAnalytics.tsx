import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Building2, MapPin, Eye, MessageCircle, Heart, Phone,
  ArrowLeft, TrendingUp, Target, MousePointerClick,
  Timer, Users, Tag, Sparkles, Send, X, Loader2, CheckCircle2,
} from 'lucide-react';
import { AnalyticsPeriod } from '../../lib/admin-analytics';
import {
  fetchPropertyStats, promoteHouse, sendPromoEmail,
  PropertyStats, PropertySubscriber, PromoteHouseResponse,
} from '../../lib/admin-subscribers';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState, fmtDwell, shortNumber } from './ui';
import { SubscriberAvatar } from './SubscriberAvatar';
import { SubscriberDetailPanel } from './SubscriberDetailPanel';
import { AdminImage } from './AdminImage';
import { StackedBar, DonutChart } from './charts';
import { AreaChart } from './AreaChart';
import { BarList } from './BarList';
import { stageLabels, levelLabels, levelColors } from '../../lib/admin-labels';

/**
 * PROPIEDADES — sección del Centro de Mando con la estadística casa por casa:
 * grid de cards con imagen de Supabase y drill-down a detalle con
 * suscriptores interesados (afinidad + score).
 */
export const PropiedadesAnalytics: React.FC = () => {
  const [period, setPeriod] = useState<AnalyticsPeriod>(30);
  const [data, setData] = useState<PropertyStats[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailEmail, setDetailEmail] = useState<string | null>(null);
  const [promoteFor, setPromoteFor] = useState<PropertyStats | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchPropertyStats(period)
      .then((d) => { if (alive) setData(d.properties || []); })
      .catch((e: Error) => {
        if (!alive) return;
        setError(e?.message || 'Error al cargar propiedades.');
        setData(null);
      })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [period, refresh]);

  const retry = () => setRefresh((r) => r + 1);
  const selected = data?.find((p) => p.id === selectedId) || null;

  // Datos para las gráficas de tendencia diaria del detalle de la propiedad.
  const trendViews = useMemo(
    () => (selected ? selected.trend.map((d) => d.views || 0) : []),
    [selected]
  );
  const trendContacts = useMemo(
    () => (selected ? selected.trend.map((d) => d.contacts || 0) : []),
    [selected]
  );
  const trendLabels = useMemo(
    () => (selected ? selected.trend.map((d) => d.date.slice(5, 10)) : []), // MM-DD
    [selected]
  );

  // Mix de canales de contacto de la propiedad para la dona del detalle.
  const contactMix = useMemo(() => {
    if (!selected) return [];
    return [
      { label: 'WhatsApp', value: selected.whatsapp, color: '#34d399' },
      { label: 'Cotización', value: selected.quote, color: '#a78bfa' },
      { label: 'Visita pedida', value: selected.visit, color: '#2dd4bf' },
      { label: 'Favoritos', value: selected.favorites, color: '#fb7185' },
    ].filter((s) => s.value > 0);
  }, [selected]);

  // Conteo por tipo de operación para el sumario (venta / alquiler / solar).
  const typeCounts = useMemo(() => {
    const m: Record<string, number> = {};
    (data || []).forEach((p) => { const t = p.listingType || 'Venta'; m[t] = (m[t] || 0) + 1; });
    return Object.entries(m);
  }, [data]);
  const TYPE_COLORS = ['#3b82f6', '#34d399', '#f59e0b', '#8b5cf6'];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Propiedades"
        subtitle="Estadísticas casa por casa en el periodo"
        icon={<Building2 className="w-6 h-6 text-blue-400" />}
        period={period}
        onPeriodChange={setPeriod}
      />

      {loading && <SectionLoading />}
      {error && <SectionError message={error} onRetry={retry} />}
      {!loading && !error && (!data || data.length === 0) && <EmptyState text="Aún no hay propiedades registradas." />}

      {!loading && !error && data && data.length > 0 && !selected && (
        <>
          <SectionCard
            title="Cartera por tipo de operación"
            subtitle={`${data.length} propiedades en catálogo · cuántas de cada tipo`}
            icon={<Building2 className="w-4 h-4" />}
            glow
            note="Cuántas propiedades tienes de cada tipo (venta, alquiler, solar). Te ayuda a ver si tu oferta está balanceada y qué segmento domina."
          >
            <StackedBar
              segments={typeCounts.map(([t, c], i) => ({
                label: t,
                value: c,
                color: TYPE_COLORS[i % TYPE_COLORS.length],
              }))}
            />
          </SectionCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.map((p) => (
              <PropertyCard key={p.id} p={p} onClick={() => setSelectedId(p.id)} />
            ))}
          </div>
        </>
      )}

      {!loading && !error && selected && (
        <div className="space-y-6">
          {/* Volver */}
          <button onClick={() => setSelectedId(null)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs font-bold text-slate-300 hover:text-white hover:border-slate-700 transition-all">
            <ArrowLeft className="w-3.5 h-3.5" /> Volver al listado
          </button>

          {/* Hero */}
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
            {selected.heroImage ? (
              <AdminImage
                src={selected.heroImage}
                alt={selected.title}
                width={960}
                quality={70}
                className="w-full h-56 sm:h-72 object-cover"
                fallback={
                  <div className="w-full h-56 sm:h-72 bg-slate-800/50 flex items-center justify-center">
                    <Building2 className="w-10 h-10 text-slate-600" />
                  </div>
                }
              />
            ) : (
              <div className="w-full h-56 sm:h-72 bg-slate-800/50 flex items-center justify-center">
                <Building2 className="w-10 h-10 text-slate-600" />
              </div>
            )}
            <div className="p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="text-lg font-black text-white">{selected.title}</h3>
                  <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> {selected.city || '—'}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-blue-500/10 text-blue-400">
                    {selected.listingType || 'Venta'}
                  </span>
                  {selected.availableUnits != null && selected.totalUnits != null ? (
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${selected.availableUnits > 0 ? 'bg-slate-800 text-slate-300' : 'bg-rose-500/10 text-rose-400'}`}>
                      {selected.availableUnits > 0 ? `${selected.availableUnits}/${selected.totalUnits} disponibles` : 'Sin stock'}
                    </span>
                  ) : null}
                </div>
              </div>
              <button
                onClick={() => setPromoteFor(selected)}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-500 hover:from-blue-500 hover:to-violet-400 hover:shadow-lg hover:shadow-blue-500/30 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" /> Véndeme esta casa
              </button>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            <KPI icon={<Eye className="w-4 h-4" />} label="Vistas" value={shortNumber(selected.views)} accent="text-blue-400 bg-blue-500/10" />
            <KPI icon={<MessageCircle className="w-4 h-4" />} label="Contactos" value={shortNumber(selected.contacts)} accent="text-emerald-400 bg-emerald-500/10" />
            <KPI icon={<Heart className="w-4 h-4" />} label="Favoritos" value={shortNumber(selected.favorites)} accent="text-rose-400 bg-rose-500/10" />
            <KPI icon={<Phone className="w-4 h-4" />} label="WhatsApp" value={shortNumber(selected.whatsapp)} accent="text-green-400 bg-green-500/10" />
            <KPI icon={<TrendingUp className="w-4 h-4" />} label="Cotizaciones" value={shortNumber(selected.quote)} accent="text-violet-400 bg-violet-500/10" />
            <KPI icon={<Target className="w-4 h-4" />} label="Visitas pedidas" value={shortNumber(selected.visit)} accent="text-teal-400 bg-teal-500/10" />
            <KPI icon={<MousePointerClick className="w-4 h-4" />} label="Clics CTA" value={shortNumber(selected.ctaClicks)} accent="text-amber-400 bg-amber-500/10" />
            <KPI icon={<Timer className="w-4 h-4" />} label="Tiempo en ficha" value={fmtDwell(selected.dwellSec)} accent="text-slate-300 bg-slate-700/50" />
          </div>

          {/* Detalles extra */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <InfoBox label="Precio USD" value={selected.priceEstimateUSD ? `$${shortNumber(selected.priceEstimateUSD)}` : '—'} />
            <InfoBox label="Área m²" value={selected.totalAreaM2 ? `${selected.totalAreaM2} m²` : '—'} />
            <InfoBox label="Sesiones de visita" value={String(selected.sessions)} />
            <InfoBox label="Tipo" value={selected.listingType || '—'} />
          </div>

          {/* Tendencia diaria real: 2 áreas animadas (vistas / contactos) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Vistas diarias"
              subtitle="Interés real día a día en el periodo"
              icon={<Eye className="w-4 h-4 text-blue-400" />}
              glow
            >
              {trendViews.length ? (
                <AreaChart data={trendViews} color="#3b82f6" labels={trendLabels} id="pv-views" />
              ) : (
                <EmptyState text="Sin eventos de vista en este periodo." />
              )}
            </SectionCard>
            <SectionCard
              title="Contactos diarios"
              subtitle="Interacciones de contacto día a día"
              icon={<MessageCircle className="w-4 h-4 text-indigo-400" />}
              glow
            >
              {trendContacts.length ? (
                <AreaChart data={trendContacts} color="#818cf8" labels={trendLabels} id="pv-contacts" />
              ) : (
                <EmptyState text="Sin contactos en este periodo." />
              )}
            </SectionCard>
          </div>

          {/* Mix de contactos (dona) */}
          <SectionCard
            title="Mix de canales de contacto"
            subtitle="De dónde llegan las interacciones de esta propiedad"
            icon={<Target className="w-4 h-4 text-violet-400" />}
            glow
          >
            {contactMix.length ? (
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <DonutChart
                  data={contactMix}
                  size={190}
                  thickness={20}
                  centerValue={String(shortNumber(selected.contacts + selected.whatsapp + selected.quote + selected.visit + selected.favorites))}
                  centerLabel="interacciones"
                />
                <div className="w-full min-w-0 space-y-2">
                  {contactMix.map((s) => (
                    <div key={s.label} className="flex items-center gap-3">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                      <span className="text-xs text-slate-300 flex-1 truncate">{s.label}</span>
                      <span className="text-xs font-bold text-white tabular-nums">{shortNumber(s.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState text="Sin interacciones de conversión en este periodo." />
            )}
          </SectionCard>

          {/* Suscriptores interesados: ranking gráfico + listado con favorecidos */}
          <SectionCard title="Suscriptores interesados" subtitle="Top 10 por afinidad con esta propiedad" icon={<Users className="w-4 h-4" />}>
            {selected.interestedSubscribers.length === 0 ? (
              <EmptyState text="Ningún suscriptor ha interactuado con esta propiedad." />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <BarList
                  items={[...selected.interestedSubscribers]
                    .sort((a, b) => b.affinity - a.affinity)
                    .map((s) => ({
                      id: s.email,
                      label: s.name || s.email,
                      value: Math.round(s.affinity),
                      sub: `${s.score} pts`,
                    }))}
                  color="#818cf8"
                  emptyText="Sin afinidad registrada."
                />
                <div className="space-y-2">
                  {selected.interestedSubscribers.map((s, idx) => (
                    <SubRow key={s.email} idx={idx} s={s} onClick={() => setDetailEmail(s.email)} />
                  ))}
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      <AnimatePresence>
        {detailEmail && (
          <SubscriberDetailPanel email={detailEmail} onClose={() => setDetailEmail(null)} />
        )}
        {promoteFor && (
          <PromoteModal
            house={promoteFor}
            onClose={() => setPromoteFor(null)}
            onDone={() => { setPromoteFor(null); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

/**
 * Modal "Véndeme esta casa": promueve la propiedad y deja revisar los
 * suscriptores que encajan ANTES de enviarles el correo (nunca automático).
 */
const PromoteModal: React.FC<{
  house: PropertyStats;
  onClose: () => void;
  onDone: () => void;
}> = ({ house, onClose, onDone }) => {
  const [data, setData] = useState<PromoteHouseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<string[] | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Encender la promoción al abrir (idempotente). Devuelve los coincidentes.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    promoteHouse(house.id, true)
      .then((d) => { if (!alive) return; setData(d); setSelected(new Set(d.buyers.map((b) => b.email).slice(0, 5))); })
      .catch((e: Error) => { if (!alive) return; setSendError(e?.message || 'No se pudo promover.'); })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [house.id]);

  const toggleAll = () => {
    if (!data) return;
    setSelected(selected.size === data.buyers.length ? new Set() : new Set(data.buyers.map((b) => b.email)));
  };

  const toggleOne = (email: string) => {
    const next = new Set(selected);
    if (next.has(email)) next.delete(email); else next.add(email);
    setSelected(next);
  };

  const unpromote = () => {
    if (busy) return;
    setBusy(true);
    promoteHouse(house.id, false)
      .then(() => onDone())
      .catch((e: Error) => setSendError(e?.message || 'No se pudo quitar la promoción.'))
      .finally(() => setBusy(false));
  };

  const send = async () => {
    if (selected.size === 0 || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await sendPromoEmail(house.id, Array.from(selected));
      setSent(res.sent);
    } catch (e) {
      setSendError((e as Error)?.message || 'No se pudo enviar.');
    } finally {
      setSending(false);
    }
  };

  const priceText = data?.house?.priceText;
  const chips = [
    data?.house?.listingType || house.listingType || 'Venta',
    data?.house?.city || house.city || '',
    data?.house?.areaM2 ? `${data.house.areaM2} m²` : '',
    data?.house?.bedrooms ? `${data.house.bedrooms} dormitorios` : '',
  ].filter(Boolean).slice(0, 4);

  return (
    <div className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
      <div className="relative w-full max-w-full sm:max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl shadow-blue-500/10 my-8">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-800 bg-gradient-to-r from-blue-600/10 via-indigo-500/10 to-violet-500/10">
          <div className="min-w-0">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-400" /> Véndeme esta casa
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">{house.title}</p>
          </div>
          <button onClick={busy ? undefined : onClose} className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {loading && (
            <div className="py-10 flex flex-col items-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
              <p className="text-xs">Promoviendo la propiedad y buscando coincidencias…</p>
            </div>
          )}

          {!loading && sendError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {sendError}
              <div className="mt-3 flex gap-2">
                <button onClick={onDone} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 transition-colors">Cerrar</button>
              </div>
            </div>
          )}

          {!loading && data && !sendError && (
            <>
              {/* Resumen de la casa + estado */}
              <div className="rounded-xl bg-slate-800/40 border border-slate-700/60 px-4 py-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{data.house.title}</p>
                    {chips.length ? (
                      <p className="text-[10px] text-slate-400 mt-0.5">{chips.join(' · ')}</p>
                    ) : null}
                  </div>
                  {priceText ? <span className="text-sm font-black text-blue-400 shrink-0">{priceText}</span> : null}
                </div>
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  {data.promoted ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/15 text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> En primera posición
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-700 text-slate-300">No promovida</span>
                  )}
                  <button onClick={unpromote} disabled={busy}
                    className="text-[10px] font-bold text-rose-400 hover:text-rose-300 hover:underline disabled:opacity-50 transition-colors">
                    Quitar promoción
                  </button>
                  <span className="text-[10px] text-slate-500 ml-auto">
                    En colocación para &ldquo;Véndeme esta casa&rdquo;
                  </span>
                </div>
              </div>

              {/* Coincidencias */}
              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <h4 className="text-xs font-black text-white uppercase tracking-wider">Coincidencias</h4>
                  {data.buyers.length > 0 && (
                    <button onClick={toggleAll} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 transition-colors">
                      {selected.size === data.buyers.length ? 'Quitar todas' : 'Seleccionar todas'}
                    </button>
                  )}
                </div>

                {data.buyers.length === 0 ? (
                  <p className="text-[11px] text-slate-500 rounded-xl bg-slate-800/40 border border-slate-800 px-4 py-5 text-center">
                    Ningún suscriptor coincide aún con esta propiedad. Nadie la ha visto ni declarado preferencia por ella.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {data.buyers.map((b) => (
                      <label key={b.email} className="flex items-start gap-3 rounded-xl bg-slate-800/40 border border-slate-800 px-3 py-2.5 hover:border-slate-700 transition-colors cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected.has(b.email)}
                          onChange={() => toggleOne(b.email)}
                          className="mt-1 accent-blue-500 w-3.5 h-3.5 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-xs font-bold text-white truncate">{b.name || b.email}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-extrabold shrink-0 ${levelColors[b.level] || 'bg-slate-800 text-slate-400'}`}>
                              {levelLabels[b.level] || b.level || '—'}
                            </span>
                          </span>
                          <span className="text-[10px] text-slate-500 truncate block">{b.email}</span>
                          {b.reasons.length > 0 && (
                            <span className="flex flex-wrap gap-1 mt-1.5">
                              {b.reasons.map((r) => (
                                <span key={r} className="px-1.5 py-0.5 rounded-full text-[8px] font-bold bg-blue-500/10 text-blue-400">{r}</span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span className="text-right shrink-0">
                          <span className="block text-[11px] font-black text-blue-400">{Math.round(b.affinity)}%</span>
                          <span className="block text-[9px] text-slate-500">afinidad</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Correo enviado */}
          {!loading && sent && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-4 text-center">
              <p className="text-xs font-bold text-emerald-300">Se enviaron {sent.length} correos de oportunidad.</p>
              <p className="text-[10px] text-slate-400 mt-1">Los destinatarios verán la propiedad en su correo con el botón a la ficha.</p>
              <button onClick={onDone} className="mt-3 px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-[11px] font-bold text-emerald-300 transition-colors">
                Listo
              </button>
            </div>
          )}
        </div>

        {/* Pie: enviar (solo si hay revisión hecha) */}
        {!loading && data && !sent && (
          <div className="px-5 py-4 border-t border-slate-800 bg-slate-900/90 flex items-center gap-2 justify-end">
            <button onClick={onClose} disabled={sending} className="px-4 py-2 rounded-xl text-[11px] font-bold text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-50">
              Cancelar
            </button>
            <button onClick={send} disabled={sending || selected.size === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[11px] font-black text-white bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-500 hover:from-blue-500 hover:to-violet-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all">
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Enviar correo a {selected.size}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/** Card de propiedad en el grid. */
const PropertyCard: React.FC<{ p: PropertyStats; onClick: () => void }> = ({ p, onClick }) => (
  <button onClick={onClick} className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden text-left transition-all hover:border-blue-500/40 hover:shadow-xl hover:shadow-blue-500/20 group">
    {p.heroImage ? (
      <AdminImage
        src={p.heroImage}
        alt={p.title}
        className="w-full h-40 object-cover group-hover:scale-[1.02] transition-transform duration-300"
        fallback={
          <div className="w-full h-40 bg-slate-800/50 flex items-center justify-center">
            <Building2 className="w-8 h-8 text-slate-600" />
          </div>
        }
      />
    ) : (
      <div className="w-full h-40 bg-slate-800/50 flex items-center justify-center">
        <Building2 className="w-8 h-8 text-slate-600" />
      </div>
    )}
    <div className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-white truncate">{p.title}</p>
          <p className="text-[10px] text-slate-500 mt-0.5 truncate">{p.city || '—'}</p>
        </div>
        {p.availableUnits != null && p.availableUnits === 0 && (
          <span className="px-2 py-0.5 rounded-full text-[8px] font-extrabold bg-rose-500/10 text-rose-400 shrink-0">
            Sin stock
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-3">
        <StatPill icon={<Eye className="w-3 h-3" />} label={String(p.views)} />
        <StatPill icon={<MessageCircle className="w-3 h-3" />} label={String(p.contacts)} />
        <StatPill icon={<Heart className="w-3 h-3" />} label={String(p.favorites)} />
        <StatPill icon={<Phone className="w-3 h-3" />} label={String(p.whatsapp)} />
        {p.views === 0 && p.contacts === 0 && (
          <span className="px-1.5 py-0.5 rounded-full text-[8px] font-extrabold bg-amber-500/10 text-amber-400 inline-flex items-center gap-1">
            <Sparkles className="w-2 h-2" /> Sin tracción
          </span>
        )}
      </div>
      {p.priceEstimateUSD ? (
        <p className="text-[10px] text-slate-400 mt-3 flex items-center gap-1">
          <Tag className="w-3 h-3" /> ${shortNumber(p.priceEstimateUSD)}
        </p>
      ) : null}
    </div>
  </button>
);

/** Pill de stat para la card. */
const StatPill: React.FC<{ icon: React.ReactNode; label: string }> = ({ icon, label }) => (
  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 tabular-nums">
    {icon}{label}
  </span>
);

/** Tarjeta KPI grande del detalle. */
const KPI: React.FC<{ icon: React.ReactNode; label: string; value: string; accent: string }> = ({ icon, label, value, accent }) => (
  <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4">
    <span className={`p-2 rounded-xl inline-block ${accent}`}>{icon}</span>
    <p className="text-lg font-black text-white tabular-nums mt-2 leading-none">{value}</p>
    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mt-1">{label}</p>
  </div>
);

/** Caja de dato extra del detalle. */
const InfoBox: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4">
    <p className="text-lg font-black text-white tabular-nums leading-none">{value}</p>
    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mt-1">{label}</p>
  </div>
);

/** Fila de suscriptor interesado. */
const SubRow: React.FC<{ idx: number; s: PropertySubscriber; onClick: () => void }> = ({ idx, s, onClick }) => (
  <button onClick={onClick}
    className="w-full flex items-center gap-3 py-3 px-3 rounded-xl hover:bg-slate-800/50 transition-all text-left group">
    <span className="text-[10px] font-extrabold text-slate-500 w-5 text-right tabular-nums shrink-0">{idx + 1}</span>
    <SubscriberAvatar email={s.email} name={s.name} size={36} />
    <div className="min-w-0 flex-1">
      <p className="text-xs font-bold text-white truncate">{s.name || s.email}</p>
      <p className="text-[10px] text-slate-500 truncate">{s.email}</p>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {s.whatsappPhone && <Phone className="w-3 h-3 text-emerald-400" />}
      {s.level && (
        <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold ${levelColors[s.level] || 'bg-slate-800 text-slate-400'}`}>
          {levelLabels[s.level] || s.level}
        </span>
      )}
      {s.stage && (
        <span className="hidden sm:inline px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-blue-500/10 text-blue-400">
          {stageLabels[s.stage] || s.stage}
        </span>
      )}
      <span className="text-[10px] font-extrabold text-blue-400 bg-blue-500/10 rounded-full px-2 py-0.5 tabular-nums">
        {Math.round(s.affinity)}%
      </span>
      <span className="text-sm font-black text-white tabular-nums w-8 text-right">{s.score}</span>
    </div>
  </button>
);