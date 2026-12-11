import { DOP_PER_USD } from './format';

/**
 * Tipo de cambio USD → DOP consultado a una API pública (fawazahmed0 Currency
 * API, gratis, sin key y con datos actualizados varias veces al día). El
 * resultado se cachea en memoria y en localStorage con un TTL de 12h para no
 * golpear la API en cada carga.
 *
 * Si la llamada falla (sin red, CORS, API caída) se devuelve la tasa de
 * referencia DOP_PER_USD y la app sigue funcionando sin romperse.
 */

const STORAGE_KEY = 'duran_usd_dop_rate';
const TTL_MS = 12 * 60 * 60 * 1000; // 12 horas

interface CachedRate {
  rate: number;
  timestamp: number;
}

let memoryCache: { rate: number; fetchedAt: number } | null = null;

function readLocalCache(): CachedRate | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRate;
    if (typeof parsed.rate !== 'number' || typeof parsed.timestamp !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getUsdToDopRate(): Promise<number> {
  // Caché en memoria (compartida entre llamadas de la misma sesión).
  if (memoryCache && Date.now() - memoryCache.fetchedAt < TTL_MS) return memoryCache.rate;

  // Caché persistente (entre sesiones) dentro del TTL.
  const local = readLocalCache();
  if (local && Date.now() - local.timestamp < TTL_MS) {
    memoryCache = { rate: local.rate, fetchedAt: local.timestamp };
    return local.rate;
  }

  try {
    const res = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { usd?: { dop?: number } };
    const rate = Number(data?.usd?.dop);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('Tasa inválida');

    memoryCache = { rate, fetchedAt: Date.now() };
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ rate, timestamp: Date.now() } satisfies CachedRate)
      );
    } catch {
      // localStorage lleno o bloqueado: seguimos con la caché en memoria.
    }
    return rate;
  } catch {
    return DOP_PER_USD;
  }
}
