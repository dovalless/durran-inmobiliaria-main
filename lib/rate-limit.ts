/**
 * Rate limiter en memoria (ventana deslizante) por IP.
 *
 * Protege las rutas de IA de abuso (alguien que spamea /api/ai-* agota la
 * cuota de Gemini/OpenRouter y el coste). Es una mitigación SUAVE: en Vercel
 * cada instancia serverless tiene su propia memoria, así que el límite es
 * por instancia y no global. Para límites estrictos conviene también un
 * limiter a nivel de edge/WAF. En local (server.ts) sí aplica de forma global.
 */
export const RATE_LIMIT_DEFAULT_MAX = 10;
export const RATE_LIMIT_WINDOW_MS = 60_000;

interface Bucket {
  count: number;
  windowStart: number;
}

const buckets = new Map<string, Bucket>();

function getClientIp(req: any): string {
  const headers = req?.headers;
  if (headers) {
    const xf = headers['x-forwarded-for'] || headers['X-Forwarded-For'];
    if (typeof xf === 'string') {
      const first = xf.split(',')[0].trim();
      if (first) return first;
    }
    const cf = headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf) return cf;
  }
  const remote = req?.socket?.remoteAddress;
  return typeof remote === 'string' && remote ? remote : 'unknown';
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function rateLimit(
  req: any,
  max = RATE_LIMIT_DEFAULT_MAX,
  windowMs = RATE_LIMIT_WINDOW_MS
): RateLimitResult {
  const ip = getClientIp(req);
  const now = Date.now();
  let bucket = buckets.get(ip);
  if (!bucket || now - bucket.windowStart >= windowMs) {
    bucket = { count: 0, windowStart: now };
    buckets.set(ip, bucket);
  }
  bucket.count += 1;
  const allowed = bucket.count <= max;
  const retryAfterSec = Math.max(1, Math.ceil((bucket.windowStart + windowMs - now) / 1000));

  // Evita que el Map crezca sin límite con IPs que dejan de pedir.
  if (buckets.size > 10_000) {
    for (const [key, b] of buckets) {
      if (now - b.windowStart >= windowMs) buckets.delete(key);
    }
  }

  return { allowed, remaining: Math.max(0, max - bucket.count), retryAfterSec };
}
