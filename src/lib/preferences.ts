/**
 * preferences.ts
 *
 * Captura las preferencias de búsqueda del visitante desde el localStorage
 * y las envía al servidor al momento de suscribirse al newsletter.
 *
 * Extrae: estilos, ciudades, rango de precios, habitaciones mínimas.
 * Persiste en localStorage (clave: duran_user_prefs).
 */

export interface UserPreferences {
  /** Estilos de arquitectura que el visitante ha explorado */
  styles: string[];
  /** Ciudades que el visitante ha buscado o filtrado */
  cities: string[];
  /** Rango de precios que el visitante ha usado */
  priceMin: number | null;
  priceMax: number | null;
  /** Número mínimo de habitaciones deseado */
  bedrooms: number | null;
  /** Timestamp de la última actualización */
  updatedAt: number;
}

const PREFS_KEY = 'duran_user_prefs';
const INTERACTION_KEY = 'duran_interest_state_v1';

/** Lee las preferencias guardadas del visitante */
export function getStoredPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as UserPreferences;
      if (parsed?.updatedAt && Date.now() - parsed.updatedAt < 30 * 24 * 60 * 60 * 1000) {
        return parsed;
      }
    }
  } catch {
    /* preferencias corruptas */
  }
  return { styles: [], cities: [], priceMin: null, priceMax: null, bedrooms: null, updatedAt: 0 };
}

/** Guarda preferencias en localStorage */
export function savePreferences(prefs: Partial<UserPreferences>) {
  try {
    const current = getStoredPreferences();
    const updated = { ...current, ...prefs, updatedAt: Date.now() };
    localStorage.setItem(PREFS_KEY, JSON.stringify(updated));
  } catch {
    /* localStorage no disponible */
  }
}

/** Actualiza preferencias desde los filtros actuales del catálogo */
export function updatePreferencesFromFilters(filters: {
  style?: string;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number | string;
}) {
  const prefs = getStoredPreferences();

  if (filters.style && filters.style !== 'Todos') {
    if (!prefs.styles.includes(filters.style)) {
      prefs.styles = [...prefs.styles.slice(-4), filters.style]; // máx 5 estilos recientes
    }
  }

  if (filters.city && filters.city !== 'Todas') {
    if (!prefs.cities.includes(filters.city)) {
      prefs.cities = [...prefs.cities.slice(-4), filters.city]; // máx 5 ciudades recientes
    }
  }

  if (filters.minPrice != null && filters.minPrice > 0) {
    prefs.priceMin = filters.minPrice;
  }
  if (filters.maxPrice != null && filters.maxPrice < 100000000) {
    prefs.priceMax = filters.maxPrice;
  }

  if (filters.bedrooms != null && filters.bedrooms !== 'Todos') {
    const beds = Number(filters.bedrooms);
    if (beds > 0) prefs.bedrooms = beds;
  }

  prefs.updatedAt = Date.now();
  savePreferences(prefs);
}

/**
 * Extrae preferencias de las interacciones registradas en interest.ts.
 * Lee el estado de interés del localStorage y analiza qué casas ha visto
 * el visitante para deducir sus preferencias de estilo y ciudad.
 */
export function extractPreferencesFromInteractions(
  houses: Array<{ id: string; style?: string; city?: string; priceEstimateUSD?: number; bedrooms?: number }>
): Partial<UserPreferences> {
  try {
    const raw = localStorage.getItem(INTERACTION_KEY);
    if (!raw) return {};
    const state = JSON.parse(raw);
    if (!state?.houses) return {};

    const viewedIds = Object.keys(state.houses);
    if (viewedIds.length === 0) return {};

    const viewedHouses = houses.filter((h) => viewedIds.includes(h.id));
    if (viewedHouses.length === 0) return {};

    const styles = [...new Set(viewedHouses.map((h) => h.style).filter(Boolean))];
    const cities = [...new Set(viewedHouses.map((h) => h.city).filter(Boolean))];
    const prices = viewedHouses.map((h) => Number(h.priceEstimateUSD) || 0).filter((p) => p > 0);
    const bedrooms = viewedHouses.map((h) => Number(h.bedrooms) || 0).filter((b) => b > 0);

    return {
      styles: styles.slice(0, 5),
      cities: cities.slice(0, 5),
      priceMin: prices.length > 0 ? Math.min(...prices) : null,
      priceMax: prices.length > 0 ? Math.max(...prices) : null,
      bedrooms: bedrooms.length > 0 ? Math.min(...bedrooms) : null,
    };
  } catch {
    return {};
  }
}

/**
 * Obtiene las preferencias consolidadas: combina las guardadas con las
 * extraídas de las interacciones del visitante.
 */
export function getConsolidatedPreferences(
  houses: Array<{ id: string; style?: string; city?: string; priceEstimateUSD?: number; bedrooms?: number }>
): UserPreferences {
  const stored = getStoredPreferences();
  const fromInteractions = extractPreferencesFromInteractions(houses);

  return {
    styles: stored.styles.length > 0 ? stored.styles : (fromInteractions.styles || []),
    cities: stored.cities.length > 0 ? stored.cities : (fromInteractions.cities || []),
    priceMin: stored.priceMin ?? fromInteractions.priceMin ?? null,
    priceMax: stored.priceMax ?? fromInteractions.priceMax ?? null,
    bedrooms: stored.bedrooms ?? fromInteractions.bedrooms ?? null,
    updatedAt: Math.max(stored.updatedAt, fromInteractions.updatedAt || 0),
  };
}
