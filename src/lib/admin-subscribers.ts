import { supabase } from './supabase';

/**
 * Tipos y funciones de fetch para la sección de Suscriptores expandida
 * y la vista de Propiedades del Centro de Mando.
 */

export interface SubscriberListItem {
  email: string;
  name: string | null;
  whatsappPhone: string | null;
  purchaseIntentScore: number;
  purchaseIntentLevel: string | null;
  behaviorStage: string | null;
  conversionReadiness: string | null;
  lastActivityAt: string | null;
  recentIntent: number;
  engagementScore: number;
  active: boolean;
  createdAt: string;
  interactedHouseIds: string[];
  houseAffinity: Record<string, number>;
}

export interface FavoriteProperty {
  houseId: string;
  affinity: number;
  dwellSec: number;
  views: number;
  contacts: number;
  favorites: number;
  title: string;
  city: string;
  heroImage: string;
  priceEstimateUSD: number;
}

export interface ActivityHistoryEntry {
  kind: string;
  houseId: string | null;
  houseTitle: string | null;
  createdAt: string;
}

export interface SubscriberDetail extends SubscriberListItem {
  preferences: Record<string, unknown>;
  nextBestAction: string | null;
  daysSinceLastActivity: number;
}

export interface SubscriberDetailResponse {
  ok: boolean;
  subscriber: SubscriberDetail;
  favoriteProperties: FavoriteProperty[];
  totalDwellSec: number;
  activityHistory: ActivityHistoryEntry[];
}

export interface PropertySubscriber {
  email: string;
  name: string | null;
  whatsappPhone: string | null;
  affinity: number;
  score: number;
  level: string;
  stage: string;
}

/** Un día de la tendencia real de una propiedad (vistas/contactos/conversión). */
export interface PropertyTrendDay {
  date: string;
  views: number;
  contacts: number;
  favorites: number;
  whatsapp: number;
  quote: number;
  visit: number;
}

export interface PropertyStats {
  id: string;
  title: string;
  city: string;
  listingType: string;
  heroImage: string;
  priceEstimateUSD: number;
  totalAreaM2: number;
  availableUnits: number | null;
  totalUnits: number | null;
  views: number;
  contacts: number;
  favorites: number;
  whatsapp: number;
  quote: number;
  visit: number;
  dwellSec: number;
  sessions: number;
  ctaClicks: number;
  trend: PropertyTrendDay[];
  interestedSubscribers: PropertySubscriber[];
}

export interface PropertyStatsResponse {
  ok: boolean;
  period: { from: string; to: string; days: number };
  properties: PropertyStats[];
}

/** Helper para obtener el token de sesión del admin. */
async function getAuthToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('No autorizado. Vuelve a iniciar sesión.');
  return token;
}

/** Lista completa de suscriptores, rankeados por purchase_intent_score. */
export async function fetchSubscribersList(): Promise<SubscriberListItem[]> {
  const token = await getAuthToken();
  const res = await fetch('/api/admin-subscribers', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Error al cargar suscriptores.');
  return json.subscribers as SubscriberListItem[];
}

/** Detalle completo de un suscriptor (foto, stats, propiedades, historial). */
export async function fetchSubscriberDetail(email: string): Promise<SubscriberDetailResponse> {
  const token = await getAuthToken();
  const res = await fetch(`/api/admin-subscribers?email=${encodeURIComponent(email)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Error al cargar el suscriptor.');
  return json as SubscriberDetailResponse;
}

/** Estadísticas por propiedad (con imágenes y suscriptores interesados). */
export async function fetchPropertyStats(days: number): Promise<PropertyStatsResponse> {
  const token = await getAuthToken();
  const res = await fetch(`/api/admin-property-stats?days=${days}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Error al cargar estadísticas de propiedades.');
  return json as PropertyStatsResponse;
}

/* ---------------- "Véndeme esta casa" (promoción + correo de oportunidad) ---------------- */

export interface PromoteHouseBuyer {
  email: string;
  name: string | null;
  whatsappPhone?: string | null;
  /** Afinidad histórica de esa casa (0-100). */
  affinity: number;
  /** purchase_intent_score del muñeco (0-100). */
  score: number;
  level: string;
  stage: string;
  /** Chips legibles de por qué encaja. */
  reasons: string[];
}

export interface PromoteHouseResponse {
  ok: boolean;
  promoted: boolean;
  house: {
    id: string;
    title: string;
    city: string;
    style: string;
    priceText: string;
    areaM2: number | null;
    bedrooms: number | null;
    listingType: string;
  };
  buyers: PromoteHouseBuyer[];
}

export interface SendPromoResponse {
  ok: boolean;
  sent: string[];
  failed: Array<{ email: string; reason: string }>;
  total: number;
}

/**
 * Enciende/apaga la bandera "Véndeme esta casa" (houses.promoted) y devuelve
 * la lista de suscriptores que mejor encajan con la casa para revisión.
 */
export async function promoteHouse(houseId: string, promoted: boolean): Promise<PromoteHouseResponse> {
  const token = await getAuthToken();
  const res = await fetch('/api/admin-promote-house', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ house_id: houseId, promoted }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Error al actualizar la promoción.');
  return json as PromoteHouseResponse;
}

/** Envía el correo de oportunidad DURÁN a los destinatarios seleccionados. */
export async function sendPromoEmail(houseId: string, emails: string[]): Promise<SendPromoResponse> {
  const token = await getAuthToken();
  const res = await fetch('/api/admin-send-promo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ house_id: houseId, emails }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Error al enviar el correo.');
  return json as SendPromoResponse;
}
