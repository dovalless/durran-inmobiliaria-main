import { getSupabaseClient } from './supabase';
import { getStoredPreferences } from './preferences';

/**
 * Sistema de interés real por propiedad (prueba social).
 *
 * Cada interacción del visitante (abrir la ficha, contactar por WhatsApp/
 * email, cotizar o marcar como favorito) se registra SIEMPRE y se acumula
 * durante el mes en curso:
 *  - De forma local (localStorage) para este navegador.
 *  - En Supabase (tabla `house_interest_events`) cuando el proyecto está
 *    conectado, para acumular el interés de todos los visitantes.
 *
 * No hay límite "una vez al mes": cada clic/contacto/favorito suma.
 * El módulo es a prueba de fallos: si la tabla no existe o Supabase no está
 * configurado, funciona solo con los datos locales y NUNCA rompe la UI.
 */

export type InterestKind = 'view' | 'contact' | 'favorite';

export interface HouseInterestStats {
  houseId: string;
  /** Veces que abrieron la ficha este mes. */
  views: number;
  /** Veces que contactaron/cotizaron este mes. */
  contacts: number;
  /** Veces que marcaron favorito este mes. */
  favorites: number;
  /** Total de interacciones acumuladas este mes (vistas + contactos + favs). */
  interestedCount: number;
}

/* ── Umbrales del nivel de interés (por interacciones acumuladas/mes) ──
   Ajustables aquí mismo: sube/baja estos números según el tráfico real. */
const MIN_MEDIA = 10; // ≥10 interacciones → "Con interés"
const MIN_ALTA = 50; // ≥50 interacciones → "Alta demanda"

export function getInterestLevel(stats: HouseInterestStats): 'baja' | 'media' | 'alta' {
  const count = stats.interestedCount;
  if (count >= MIN_ALTA) return 'alta';
  if (count >= MIN_MEDIA) return 'media';
  return 'baja';
}

/** Presentación visual del nivel (label + clases de color del chip y del punto). */
export function getInterestPresentation(stats: HouseInterestStats): {
  label: string;
  chip: string;
  dot: string;
} {
  const level = getInterestLevel(stats);
  switch (level) {
    case 'alta':
      return {
        label: 'Alta demanda',
        chip: 'bg-orange-500/95 border border-orange-300/60 text-orange-50',
        dot: 'bg-orange-200',
      };
    case 'media':
      return {
        label: 'Con interés',
        chip: 'bg-amber-500/95 border border-amber-300/60 text-amber-50',
        dot: 'bg-amber-200',
      };
    default:
      return {
        label: 'Interés nuevo',
        chip: 'bg-slate-800/85 border border-slate-500/60 text-slate-100',
        dot: 'bg-slate-300',
      };
  }
}

/**
 * Barra de demanda: nivel de llenado + color según el nivel de interés.
 * Reutilizada en la card y en la ficha para que sea "la misma barra".
 */
export function getDemandBar(stats: HouseInterestStats): {
  fill: number;
  colorClass: string;
  textClass: string;
} {
  const level = getInterestLevel(stats);
  switch (level) {
    case 'alta':
      return { fill: 92, colorClass: 'bg-orange-500', textClass: 'text-orange-600' };
    case 'media':
      return { fill: 62, colorClass: 'bg-amber-500', textClass: 'text-amber-600' };
    default:
      return { fill: 35, colorClass: 'bg-slate-400', textClass: 'text-slate-500' };
  }
}

/* ── Persistencia local (mes actual, acumulativos) ───────────────────── */
const LS_STATE_KEY = 'duran_interest_state_v1';
const LS_VISITOR_KEY = 'duran_visitor_id';

interface LocalState {
  month: string;
  houses: Record<string, Partial<Record<InterestKind, number>>>;
}

function monthKey(): string {
  // Año-mes local actual ("2026-09").
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${m}`;
}

function readLocalState(): LocalState {
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalState;
      if (parsed?.month === monthKey() && parsed?.houses) return parsed;
    }
  } catch {
    /* JSON corrupto: se reinicia */
  }
  return { month: monthKey(), houses: {} };
}

function writeLocalState(state: LocalState) {
  try {
    localStorage.setItem(LS_STATE_KEY, JSON.stringify(state));
  } catch {
    /* almacenamiento no disponible (modo privado) → se ignora */
  }
}

/** Clave de mes local ('YYYY-MM'), reutilizada por conversion.ts. */
export function currentMonthKey(): string {
  return monthKey();
}

/** ID estable de este visitante, reutilizado por conversion.ts. */
export function getVisitorId(): string {
  return visitorId();
}

/** Mapa de afinidad local por casa (vistas + contactos + favoritos este mes).
 *  Usado por el catálogo adaptativo para ordenar "Recomendadas para ti". */
export function getLocalAffinity(): Record<string, number> {
  const state = readLocalState();
  const result: Record<string, number> = {};
  for (const [id, kinds] of Object.entries(state.houses)) {
    const total = (kinds.view || 0) + (kinds.contact || 0) + (kinds.favorite || 0);
    if (total > 0) result[id] = total;
  }
  return result;
}

/** ID estable de este visitante, se reutiliza en todos los registros. */
function visitorId(): string {
  try {
    let id = localStorage.getItem(LS_VISITOR_KEY);
    if (!id) {
      id = `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(LS_VISITOR_KEY, id);
    }
    return id;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 10)}`;
  }
}

/* ── Tracking de búsquedas, filtros y comparaciones (muñeco más rico) ── */

export interface SearchEventPayload {
  /** Texto del buscador inteligente (kind='search'). */
  query?: string | null;
  /** Filtros activos en formato llave→valor (kind='filter'/'search'). */
  filters?: Record<string, unknown> | null;
  /** Casas comparadas (kind='compare'). */
  houseIds?: string[] | null;
  /** Cuántas propiedades eran visibles en ese momento. */
  resultCount?: number | null;
}

/**
 * Registra la actividad del catálogo (búsqueda de texto, filtros aplicados o
 * comparaciones) en `search_events`. Fire-and-forget y a prueba de fallos:
 * si la tabla no existe o Supabase está apagado, no pasa nada y la UI sigue
 * igual. Alimenta el muñeco del visitante (ciudad/estilo/presupuesto/
 * recámaras) y la reordenación de "Recomendadas para ti".
 */
export async function recordSearchEvent(
  kind: 'search' | 'filter' | 'compare',
  payload?: SearchEventPayload
): Promise<void> {
  try {
    const client = getSupabaseClient();
    if (!client) return;
    const filters =
      payload?.filters && Object.keys(payload.filters).length > 0 ? payload.filters : null;
    const houseIds = Array.isArray(payload?.houseIds)
      ? payload.houseIds.filter(Boolean).slice(0, 20)
      : null;
    const row: Record<string, unknown> = {
      visitor_id: getVisitorId(),
      kind,
      month: monthKey(),
    };
    if (payload?.query) row.query = String(payload.query).slice(0, 300);
    if (filters) row.filters = filters;
    if (houseIds && houseIds.length > 0) row.house_ids = houseIds;
    if (typeof payload?.resultCount === 'number' && payload.resultCount >= 0) {
      row.result_count = payload.resultCount;
    }
    await client.from('search_events').insert(row);
  } catch {
    /* tabla ausente / modo local / red: se ignora, nunca rompe la UI */
  }
}

/* ── Bus de eventos en vivo (UI se actualiza sin recargar) ──────────── */
type InterestListener = (stats: HouseInterestStats) => void;
const listeners = new Set<InterestListener>();

function emit(stats?: HouseInterestStats) {
  if (!stats) return;
  listeners.forEach((l) => {
    try {
      l(stats);
    } catch {
      /* listener indeseado no debe romper los demás */
    }
  });
}

export function subscribeInterestStats(listener: InterestListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ── Lectura de estadísticas por casa ────────────────────────────────── */
export async function fetchHouseInterestStats(
  houseIds: string[]
): Promise<Record<string, HouseInterestStats>> {
  const ids = Array.from(new Set(houseIds.filter(Boolean)));
  if (ids.length === 0) return {};

  const month = monthKey();
  const result: Record<string, HouseInterestStats> = {};

  // Fuente preferida: Supabase (interés global de todos los visitantes).
  // Solo se cae a local si no hay tabla/configuración; nunca se interrumpe.
  let useGlobal = false;
  const globalByKind: Record<string, Record<InterestKind, number>> = {};
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('house_interest_events')
        .select('house_id, kind')
        .eq('month', month)
        .in('house_id', ids);
      if (!error && Array.isArray(data)) {
        useGlobal = true;
        for (const row of data) {
          const hId: string = row.house_id;
          const kind = row.kind as InterestKind;
          if (!globalByKind[hId]) {
            globalByKind[hId] = { view: 0, contact: 0, favorite: 0 };
          }
          if (kind && globalByKind[hId][kind] !== undefined) {
            globalByKind[hId][kind] += 1;
          }
        }
      }
    } catch {
      /* tabla ausente / red: fallback local */
    }
  }

  const local = readLocalState();

  for (const id of ids) {
    let views = 0;
    let contacts = 0;
    let favorites = 0;

    if (useGlobal) {
      const g = globalByKind[id];
      if (g) {
        views = g.view;
        contacts = g.contact;
        favorites = g.favorite;
      }
    } else {
      const h = local.houses[id];
      if (h) {
        views = h.view || 0;
        contacts = h.contact || 0;
        favorites = h.favorite || 0;
      }
    }

    const interestedCount = views + contacts + favorites;
    if (interestedCount <= 0) continue; // solo casas con actividad
    result[id] = { houseId: id, views, contacts, favorites, interestedCount };
  }
  return result;
}

/* ── Tiempo de ficha abierta (dwell) — alimenta el score de intención ──
   `startDwellTracking` acumula segundos ABONADOS en esta sesión y los manda
   al RPC `add_house_view_time` con un heartbeat de 15s. Si la pestaña queda
   oculta (visibilitychange) NO se suma tiempo. Al cerrar la ficha se hace
   flush del resto. Fire-and-forget: si la tabla no existe, el sitio sigue
   funcionando igual (y los segundos quedan en el acumulado de la sesión). */

const LS_DWELL_KEY = 'duran_dwell_pending_v1';
/** Segundos confirmados o pendientes de enviar durante esta sesión, por casa. */
const dwellAccum: Record<string, number> = {};

export interface DwellTracker {
  /** Envía el delta acumulado hasta ahora (llamado por el heartbeat y el cierre). */
  flush: () => void;
  /** Corta el timer y hace flush del tramo restante. */
  dispose: () => void;
}

/** Segundos de ficha abierta acumulados en esta sesión para una casa. */
export function getDwellSeconds(houseId: string): number {
  return dwellAccum[houseId] || 0;
}

/** Persistencia local de respaldo de los segundos confirmados (por si el RPC falla). */
function writeDwellPending(houseId: string, sec: number) {
  try {
    const raw = localStorage.getItem(LS_DWELL_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    map[houseId] = (map[houseId] || 0) + sec;
    localStorage.setItem(LS_DWELL_KEY, JSON.stringify(map));
  } catch {
    /* localStorage no disponible → solo en memoria */
  }
}

/** Manda segundos al RPC de Supabase (fire-and-forget, no rompe la UI). */
export function addHouseViewTime(houseId: string, sec: number): void {
  if (!houseId || !(sec > 0)) return;
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const v = visitorId();
    const month = monthKey();
    // la promesa se ignora a propósito: nunca debe frenar la interacción.
    // El builder .rpc() es un Thenable: lo envolvemos en Promise.resolve para
    // poder encadenar .catch sin error de tipos.
    void Promise.resolve(
      client.rpc('add_house_view_time', { v_visitor: v, v_house: houseId, v_sec: sec, v_month: month })
    )
      .then(() => writeDwellPending(houseId, 0))
      .catch(() => writeDwellPending(houseId, sec));
  } catch {
    writeDwellPending(houseId, sec);
  }
}

/**
 * Abre el tracking de dwell para la ficha de una casa. El `timeout` de 15s
 * fracciona el tiempo real para que el RPC acumule de forma incremental; la
 * visibilidad de la pestaña pausa el conteo (no se premia mirar otras cosas).
 */
export function startDwellTracking(houseId: string): DwellTracker {
  let lastStamp = performance.now();
  let wasVisible = document.visibilityState === 'visible';
  let timerId: number | null = null;

  const flush = () => {
    const now = performance.now();
    const elapsed = now - lastStamp;
    lastStamp = now;
    const visible = document.visibilityState === 'visible';
    if (visible && wasVisible && elapsed >= 1000) {
      const sec = Math.floor(elapsed / 1000);
      if (sec > 0) {
        dwellAccum[houseId] = (dwellAccum[houseId] || 0) + sec;
        addHouseViewTime(houseId, sec);
      }
    }
    wasVisible = visible;
  };

  timerId = window.setInterval(flush, 15_000);

  return {
    flush,
    dispose() {
      if (timerId !== null) window.clearInterval(timerId);
      flush();
    },
  };
}

/** Resumen de texto de preferencias para el aviso al asesor (nunca rompe UI). */
export function buildPrefsSummaryText(): string {
  try {
    const p = getStoredPreferences();
    const parts: string[] = [];
    if (p.cities.length) parts.push(`Zona: ${p.cities.slice(0, 3).join(', ')}`);
    if (p.styles.length) parts.push(`Estilos: ${p.styles.slice(0, 3).join(', ')}`);
    if (p.priceMin || p.priceMax)
      parts.push(`Presupuesto: $${p.priceMin || '?'}-$${p.priceMax || '?'}`);
    if (p.bedrooms) parts.push(`Dormitorios: ${p.bedrooms}+`);
    return parts.join(' · ');
  } catch {
    return '';
  }
}

/* ── Registro de una interacción (acumula sin límite mensual) ────────── */
export async function trackInteraction(
  houseId: string,
  kind: InterestKind,
  extra?: { houseTitle?: string }
): Promise<HouseInterestStats | undefined> {
  if (!houseId) return undefined;

  const month = monthKey();

  // Acumular localmente en el mes en curso (se reinicia al cambiar de mes).
  const local = readLocalState();
  const house = local.houses[houseId] || (local.houses[houseId] = {});
  house[kind] = (house[kind] || 0) + 1;
  writeLocalState(local);

  // Persistir en Supabase (fire-and-forget: nunca bloquea ni rompe la UI).
  const client = getSupabaseClient();
  const visitor = visitorId();
  if (client) {
    try {
      await client.from('house_interest_events').insert({
        visitor_id: visitor,
        house_id: houseId,
        kind,
        month,
      });
    } catch {
      /* tabla ausente: modo local */
    }
  }

  // Aviso al asesor inmobiliario por INTERÉS ALTO (lead scoring):
  //   · contactó/cotizó por la misma propiedad,
  //   · volvió a ver la misma propiedad ≥3 veces,
  //   · estuvo ≥120 s en la ficha.
  // El servidor valida los umbrales reales y decide si ya se avisó antes
  // (dedupe). Fire-and-forget: un fallo de red aquí NUNCA afecta la UI.
  const dwellSec = getDwellSeconds(houseId) || 0;
  const viewCount = house.view || 0;
  const strongInterest =
    kind === 'contact' || viewCount >= 3 || dwellSec >= 120;
  if (strongInterest) {
    try {
      await fetch('/api/lead-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          houseId,
          visitorId: visitor,
          contactCount: house.contact || 0,
          viewCount,
          month,
          reason: kind === 'contact' ? 'contact' : viewCount >= 3 ? 'revisits' : 'dwell',
          // Campos ampliados del motor de conversión (el server decide cómo
          // usarlos; si no llegan, envía el aviso actual sin cambios).
          houseTitle: extra?.houseTitle || undefined,
          dwellSec: dwellSec || undefined,
          prefsSummary: buildPrefsSummaryText() || undefined,
        }),
      });
    } catch {
      /* sin backend de avisos: se ignora */
    }
  }

  // Refrescar y notificar a la UI (la ficha/card se actualiza al instante).
  const stats = (await fetchHouseInterestStats([houseId]))[houseId];
  emit(stats);
  return stats;
}