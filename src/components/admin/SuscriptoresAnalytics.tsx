import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence } from 'motion/react';
import { Layers, UserPlus, UserCheck, Mail, Search, Phone, Loader2, Trophy, List } from 'lucide-react';
import { useAdminAnalytics } from './useAdminAnalytics';
import { SectionCard, SectionHeader, SectionLoading, SectionError, EmptyState, shortNumber, shortDate } from './ui';
import { DonutChart } from './charts';
import { SubscriberAvatar } from './SubscriberAvatar';
import { SubscriberDetailPanel } from './SubscriberDetailPanel';
import { fetchSubscribersList, SubscriberListItem } from '../../lib/admin-subscribers';
import { stageLabels, levelLabels, readinessLabels, readinessColors, levelColors } from '../../lib/admin-labels';

type SubTab = 'resumen' | 'candidatos' | 'todos';

/** Paleta cuántica de la sección Suscriptores (etapas y niveles de intención). */
const SUS_PALETTE = ['#3b82f6', '#8b5cf6', '#f59e0b', '#2dd4bf', '#34d399', '#f43f5e'];

/**
 * SUSCRIPTORES — la base de datos del negocio con 3 vistas:
 * Resumen (stats agregadas), Candidatos (rankeados por score),
 * Todos (tabla completa con búsqueda + detalle individual).
 */
export const SuscriptoresAnalytics: React.FC = () => {
  const { period, setPeriod, data, loading, error, retry } = useAdminAnalytics();
  const [activeTab, setActiveTab] = useState<SubTab>('resumen');

  // Datos para Candidatos y Todos
  const [subscribers, setSubscribers] = useState<SubscriberListItem[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [detailEmail, setDetailEmail] = useState<string | null>(null);

  // Cargar suscriptores cuando se cambia a candidatos o todos
  useEffect(() => {
    if (activeTab === 'resumen') return;
    let alive = true;
    setSubsLoading(true);
    setSubsError(null);
    fetchSubscribersList()
      .then((list) => { if (alive) setSubscribers(list); })
      .catch((e: Error) => { if (alive) setSubsError(e?.message || 'Error al cargar.'); })
      .finally(() => { if (alive) setSubsLoading(false); });
    return () => { alive = false; };
  }, [activeTab]);

  const byStage = Object.entries(data?.byStage || {});
  const byLevel = Object.entries(data?.byLevel || {});

  // Filtrado por búsqueda
  const filtered = useMemo(() => {
    if (!search.trim()) return subscribers;
    const q = search.toLowerCase();
    return subscribers.filter((s) =>
      (s.email || '').toLowerCase().includes(q) ||
      (s.name || '').toLowerCase().includes(q)
    );
  }, [subscribers, search]);

  // Candidatos: ordenados por score descendente
  const candidates = useMemo(() =>
    [...subscribers].sort((a, b) => b.purchaseIntentScore - a.purchaseIntentScore),
  [subscribers]);

  const tabs: Array<{ key: SubTab; label: string; icon: React.ReactNode }> = [
    { key: 'resumen', label: 'Resumen', icon: <Layers className="w-3.5 h-3.5" /> },
    { key: 'candidatos', label: 'Candidatos', icon: <Trophy className="w-3.5 h-3.5" /> },
    { key: 'todos', label: 'Todos', icon: <List className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <SectionHeader
        title="Suscriptores"
        subtitle="Tu base de interés y el muñeco de cada suscriptor"
        icon={<Layers className="w-6 h-6 text-blue-400" />}
        period={activeTab === 'resumen' ? period : undefined}
        onPeriodChange={activeTab === 'resumen' ? setPeriod : undefined}
      />

      {/* Sub-tabs */}
      <div className="flex gap-1 bg-slate-900/80 border border-slate-800 rounded-xl p-1">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`px-4 py-2 rounded-lg text-[11px] font-extrabold transition-all flex items-center gap-1.5 ${
              activeTab === t.key
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {loading && activeTab === 'resumen' && <SectionLoading />}
      {error && activeTab === 'resumen' && <SectionError message={error} onRetry={retry} />}

      {/* ─── TAB RESUMEN ─── */}
      {activeTab === 'resumen' && data && !loading && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <MiniStat icon={<Layers className="w-4 h-4" />} label="Suscriptores totales"
              value={shortNumber(data.kpis.subscribersTotal)} accent="text-blue-400 bg-blue-500/10" />
            <MiniStat icon={<UserCheck className="w-4 h-4" />} label="Activos"
              value={shortNumber(data.kpis.subscribersActive)} accent="text-emerald-400 bg-emerald-500/10" />
            <MiniStat icon={<UserPlus className="w-4 h-4" />} label="Nuevos en el periodo"
              value={shortNumber(data.kpis.subscribersNew)} accent="text-violet-400 bg-violet-500/10" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard
              title="Etapa en el embudo"
              subtitle="Dónde está cada suscriptor (behavior_stage)"
              icon={<Mail className="w-4 h-4" />}
              glow
              note="El embudo dice en qué punto está cada persona: recién suscrita, interesada, contactando, pidiendo visita o lista para comprar."
            >
              <DonutChart
                data={byStage
                  .map(([s, c], i) => ({ label: stageLabels[s] || s, value: c as number, color: SUS_PALETTE[i % SUS_PALETTE.length] }))
                  .filter((s) => s.value > 0)}
                centerLabel="suscriptores"
              />
            </SectionCard>
            <SectionCard
              title="Nivel de intención"
              subtitle="Distribución del score de compra"
              icon={<Layers className="w-4 h-4" />}
              glow
              note="Cuánta gente está fría, tibia o caliente para comprar. Los 'calientes' merecen seguimiento más rápido."
            >
              <DonutChart
                data={byLevel
                  .map(([l, c], i) => ({ label: levelLabels[l] || l, value: c as number, color: SUS_PALETTE[(i + 2) % SUS_PALETTE.length] }))
                  .filter((s) => s.value > 0)}
                centerLabel="suscriptores"
              />
            </SectionCard>
          </div>
        </>
      )}

      {/* ─── TAB CANDIDATOS ─── */}
      {activeTab === 'candidatos' && (
        <SectionCard title="Mejores candidatos" subtitle="Ranked por score de intención de compra" icon={<Trophy className="w-4 h-4" />}>
          {subsLoading && (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
            </div>
          )}
          {subsError && <p className="text-xs text-slate-400 text-center py-8">{subsError}</p>}
          {!subsLoading && !subsError && candidates.length === 0 && <EmptyState text="Aún no hay suscriptores." />}
          {!subsLoading && !subsError && candidates.length > 0 && (
            <div className="space-y-2">
              {candidates.map((s, idx) => (
                <button key={s.email} onClick={() => setDetailEmail(s.email)}
                  className="w-full flex items-center gap-3 py-3 px-3 rounded-xl hover:bg-slate-800/50 transition-all text-left group">
                  <span className="text-[10px] font-extrabold text-slate-500 w-5 text-right tabular-nums shrink-0">
                    {idx + 1}
                  </span>
                  <SubscriberAvatar email={s.email} name={s.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">{s.name || s.email}</p>
                    <p className="text-[10px] text-slate-500 truncate">{s.email}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {s.whatsappPhone && <Phone className="w-3 h-3 text-emerald-400" />}
                    {s.purchaseIntentLevel && (
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold ${levelColors[s.purchaseIntentLevel] || 'bg-slate-800 text-slate-400'}`}>
                        {levelLabels[s.purchaseIntentLevel] || s.purchaseIntentLevel}
                      </span>
                    )}
                    {s.conversionReadiness && (
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold ${readinessColors[s.conversionReadiness] || 'bg-slate-800 text-slate-400'}`}>
                        {readinessLabels[s.conversionReadiness] || s.conversionReadiness}
                      </span>
                    )}
                    <span className="text-sm font-black text-white tabular-nums w-8 text-right">{s.purchaseIntentScore}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* ─── TAB TODOS ─── */}
      {activeTab === 'todos' && (
        <SectionCard title="Todos los suscriptores" subtitle={`${filtered.length} suscriptores`} icon={<List className="w-4 h-4" />}>
          {/* Buscador */}
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
          </div>

          {subsLoading && (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
            </div>
          )}
          {subsError && <p className="text-xs text-slate-400 text-center py-8">{subsError}</p>}
          {!subsLoading && !subsError && filtered.length === 0 && <EmptyState text={search ? 'Sin resultados para esta búsqueda.' : 'Aún no hay suscriptores.'} />}
          {!subsLoading && !subsError && filtered.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-800">
                    <th className="text-left text-[9px] font-extrabold uppercase tracking-wider text-slate-500 pb-2 pr-3">Suscriptor</th>
                    <th className="text-left text-[9px] font-extrabold uppercase tracking-wider text-slate-500 pb-2 pr-3 hidden sm:table-cell">Score</th>
                    <th className="text-left text-[9px] font-extrabold uppercase tracking-wider text-slate-500 pb-2 pr-3 hidden md:table-cell">Etapa</th>
                    <th className="text-left text-[9px] font-extrabold uppercase tracking-wider text-slate-500 pb-2 pr-3 hidden lg:table-cell">Última actividad</th>
                    <th className="text-center text-[9px] font-extrabold uppercase tracking-wider text-slate-500 pb-2">WhatsApp</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={s.email} onClick={() => setDetailEmail(s.email)}
                      className="border-b border-slate-800/50 hover:bg-slate-800/30 cursor-pointer transition-colors">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <SubscriberAvatar email={s.email} name={s.name} size={32} />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{s.name || '—'}</p>
                            <p className="text-[10px] text-slate-500 truncate">{s.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 hidden sm:table-cell">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-black text-white tabular-nums">{s.purchaseIntentScore}</span>
                          {s.purchaseIntentLevel && (
                            <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-extrabold ${levelColors[s.purchaseIntentLevel] || 'bg-slate-800 text-slate-400'}`}>
                              {levelLabels[s.purchaseIntentLevel] || s.purchaseIntentLevel}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-3 hidden md:table-cell">
                        <span className="text-[10px] text-slate-400">{stageLabels[s.behaviorStage || ''] || '—'}</span>
                      </td>
                      <td className="py-3 pr-3 hidden lg:table-cell">
                        <span className="text-[10px] text-slate-500 tabular-nums">{s.lastActivityAt ? shortDate(s.lastActivityAt) : '—'}</span>
                      </td>
                      <td className="py-3 text-center">
                        {s.whatsappPhone ? (
                          <Phone className="w-3.5 h-3.5 text-emerald-400 mx-auto" />
                        ) : (
                          <span className="text-[10px] text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* Panel de detalle */}
      <AnimatePresence>
        {detailEmail && (
          <SubscriberDetailPanel email={detailEmail} onClose={() => setDetailEmail(null)} />
        )}
      </AnimatePresence>
    </div>
  );
};

/** Tarjeta de stat compacta para el resumen de suscriptores. */
const MiniStat: React.FC<{ icon: React.ReactNode; label: string; value: string; accent: string }> = ({
  icon, label, value, accent,
}) => (
  <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4 flex items-center gap-3">
    <span className={`p-2 rounded-xl shrink-0 ${accent}`}>{icon}</span>
    <div className="min-w-0">
      <p className="text-xl font-black text-white tabular-nums leading-none">{value}</p>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mt-1 truncate">{label}</p>
    </div>
  </div>
);
