import { supabase } from './supabase';

/**
 * Tipos del "Centro de Mando" del admin.
 * Reflejan EXACTAMENTE la respuesta de /api/admin-analytics (server.ts),
 * que lee Supabase con el service role pero exige sesión de admin (JWT).
 */

export type AnalyticsPeriod = 7 | 30 | 90 | 365;

export interface AdminKpis {
  views: number;
  contacts: number;
  favorites: number;
  whatsapp: number;
  quote: number;
  visit: number;
  ctaClicks: number;
  ctaImpressions: number;
  ctr: number;
  /** Visitantes únicos del periodo (interés + conversión + search_events). */
  visitors?: number;
  /** Visitantes únicos que tocaron WhatsApp / cotizaron / pidieron visita. */
  leads?: number;
  /** Tasa de conversión real: leads / visitantes (%), 1 decimal. */
  visitorConversionPct?: number | null;
  totalEvents: number;
  avgDwellSec: number;
  dwellTotalSec: number;
  subscribersActive: number;
  subscribersTotal: number;
  subscribersNew: number;
  alertsTotal: number;
}

export interface TrendDay {
  date: string;
  views: number;
  contacts: number;
  favorites: number;
  whatsapp: number;
  quote: number;
  visit: number;
  clicks: number;
}

export interface HouseRankingEntry {
  id: string;
  views: number;
  contacts: number;
  favorites: number;
  dwellSec: number;
  sessions: number;
  whatsapp: number;
  quote: number;
  visit: number;
  ctaClicks: number;
  title?: string;
  city?: string;
  listingType?: string;
  totalAreaM2?: number;
  priceEstimateUSD?: number;
  interest: number;
}

export interface HotLead {
  email: string;
  name?: string;
  whatsappPhone?: string | null;
  level?: string;
  stage?: string;
  readiness?: string;
  lastActivityAt?: string;
  recentIntent?: number;
  purchaseIntentScore?: number;
}

/* ── APRENDIZAJE del Asesor: convicción + precisión (calibración) ─────────── */

/** Convicción media auto-reportada por la IA en los contactos a WhatsApp. */
export interface ConvictionStats {
  count: number;         // WHATSAPP_CONTACT con convicción en el período
  contactsTotal: number; // WHATSAPP_CONTACT totales del período
  mean: number | null;   // 0-1; null si count === 0
}

/** Un tramo de probabilidad de la calibración (0-20% … 80-100%). */
export interface PredictionBin {
  min: number;
  max: number;
  total: number;          // predicciones etiquetadas en el bin
  converted: number;      // de ellas sí hubo WHATSAPP_CONTACT
  ratePct: number | null; // tasa real (%), null si total === 0
}

/** Precisión del Asesor sobre prediction_log del período. */
export interface PredictionStats {
  total: number;                    // predicciones (incluidas pendientes)
  labeled: number;                  // con outcome asignado
  pending: number;                  // horizonte de 72 h sin vencer
  converted: number;
  conversionRatePct: number | null; // global sobre labeled
  brier: number | null;             // menor = mejor calibración
  bins: PredictionBin[];
  recent: Array<{
    id: string;
    probability: number | null;
    conviction: number | null;
    outcome: string | null;
    predictedAction: string | null;
    createdAt: string;
  }>;
}

export interface AdminAnalyticsPayload {
  ok: boolean;
  period: { from: string; to: string; days: number };
  kpis: AdminKpis;
  trend: TrendDay[];
  bySource: Record<string, number>;
  byVariant: Record<string, { impressions: number; clicks: number; events: number }>;
  byStage: Record<string, number>;
  byReadiness: Record<string, number>;
  byLevel: Record<string, number>;
  stockLow: Array<{ id: string; title: string; city: string; availableUnits: number; totalUnits: number | null }>;
  preSalesSoon: Array<{ id: string; title: string; deadline: string }>;
  houseRanking: HouseRankingEntry[];
  alerts: Record<string, number>;
  hotLeads: HotLead[];
  /** Aprendizaje del Asesor (opcional: null si no hay datos o falla). */
  convictionStats?: ConvictionStats | null;
  predictionStats?: PredictionStats | null;
}

/** Periodos disponibles del selector (estilo paneles profesionales). */
export const ANALYTICS_PERIODS: Array<{ days: AnalyticsPeriod; label: string; cmp?: string }> = [
  { days: 7, label: '7 días' },
  { days: 30, label: '30 días' },
  { days: 90, label: '90 días' },
  { days: 365, label: 'Este año' },
];

/**
 * Consulta el endpoint protegido de estadísticas con la sesión del admin.
 * Sin access_token (o con sesión caducada) lanza un error visible.
 */
export async function fetchAdminAnalytics(days: number): Promise<AdminAnalyticsPayload> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('No autorizado. Vuelve a iniciar sesión.');
  const res = await fetch(`/api/admin-analytics?days=${days}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error || 'Error al cargar las estadísticas.');
  }
  return json as AdminAnalyticsPayload;
}