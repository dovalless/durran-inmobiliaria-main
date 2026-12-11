// Vercel Serverless Function for the Google Maps short-link resolver.
// Espejo de server.ts (ruta /api/resolve-map) para que enlaces cortos
// (maps.app.goo.gl) también se puedan incrustar en producción, donde server.ts
// no corre. Replica la lógica con timeout y fallbacks para no crashear nunca.
import { buildMapEmbedUrl } from '../src/lib/map.js';

export const config = { runtime: 'nodejs', maxDuration: 10 };

/**
 * Sigue los redirects de un enlace de Google Maps (maps.app.goo.gl / goo.gl) y
 * devuelve la URL final real con las coordenadas exactas.
 */
async function resolveMapUrl(url: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(url, { redirect: 'follow', signal: controller.signal });
    clearTimeout(timeout);
    return upstream.url && /^https?:\/\//i.test(upstream.url) ? upstream.url : url;
  } catch {
    return url;
  }
}

/**
 * Extrae el nombre del lugar / dirección legible de una URL de Google Maps
 * resuelta (ej: "/maps/place/El+Caimito,+56000+Moca" -> "El Caimito, 56000 Moca").
 */
function extractPlaceNameFromMapUrl(finalUrl: string): string | null {
  if (!finalUrl) return null;
  const placeMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/);
  if (placeMatch) {
    const name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    if (name) return name;
  }
  const qMatch = finalUrl.match(/[?&](?:q|query)=([^&#]+)/);
  if (qMatch && !/^-?\d+\.\d+,-?\d+\.\d+$/.test(decodeURIComponent(qMatch[1]))) {
    const name = decodeURIComponent(qMatch[1].replace(/\+/g, ' ')).trim();
    if (name) return name;
  }
  return null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const url = String(req.query.url || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return res.json({ ok: false, finalUrl: url, placeName: null, embedUrl: buildMapEmbedUrl(url) });
  }
  const finalUrl = await resolveMapUrl(url);
  const placeName = extractPlaceNameFromMapUrl(finalUrl) || extractPlaceNameFromMapUrl(url);
  const embedUrl = buildMapEmbedUrl(finalUrl);
  return res.json({ ok: true, finalUrl, placeName, embedUrl });
}