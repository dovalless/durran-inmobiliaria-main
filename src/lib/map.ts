/**
 * Utilidades para convertir links de Google Maps (con o sin coordenadas)
 * en URLs de embed válidas que muestren la ubicación exacta del terreno.
 */

export interface MapCoordinates {
  lat: number;
  lng: number;
}

/**
 * Extrae coordenadas exactas de un link de mapas.
 * Soporta los formatos comunes:
 *  - @lat,lng,zoom       (enlaces "Compartir" de Google Maps)
 *  - !3dlat!4dlng        (enlaces /maps/data=...)
 *  - ?ll=lat,lng         (Google Maps, Waze /ul, HERE)
 *  - ?center=lat,lng     (Google Maps clásico)
 *  - ?q=lat,lng / loc:   (búsquedas por coordenadas)
 */
export function getMapCoordinates(link: string): MapCoordinates | null {
  if (!link) return null;

  // @lat,lng,zoom  (Google Maps "Compartir")
  const atCoord = link.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[,\s/]|$)/);
  if (atCoord) {
    return { lat: parseFloat(atCoord[1]), lng: parseFloat(atCoord[2]) };
  }

  // !3dlat!4dlng  (links /maps/data=...)
  const dataCoord = link.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (dataCoord) {
    return { lat: parseFloat(dataCoord[1]), lng: parseFloat(dataCoord[2]) };
  }

  // /maps/search/lat,+-lng  (resultado de resolver links cortos maps.app.goo.gl)
  const searchCoord = link.match(/\/maps\/search\/([+-]?\d+(?:\.\d+)?),\s*\+?([+-]?\d+(?:\.\d+)?)/);
  if (searchCoord) {
    return { lat: parseFloat(searchCoord[1]), lng: parseFloat(searchCoord[2]) };
  }

  // /maps/place/lat,lng  (ubicación con coordenadas en la ruta, sin @)
  const placeCoord = link.match(/\/maps\/place\/([+-]?\d+(?:\.\d+)?),\s*\+?([+-]?\d+(?:\.\d+)?)/);
  if (placeCoord) {
    return { lat: parseFloat(placeCoord[1]), lng: parseFloat(placeCoord[2]) };
  }

  // ll= / center= / geocode= (Google Maps, Waze, HERE)
  const llCoord = link.match(/[?&](?:ll|center|geocode)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (llCoord) {
    return { lat: parseFloat(llCoord[1]), lng: parseFloat(llCoord[2]) };
  }

  // q=lat,lng o q=loc:lat,lng
  const qCoord = link.match(/[?&](?:q|query)=(?:loc:)?(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (qCoord) {
    return { lat: parseFloat(qCoord[1]), lng: parseFloat(qCoord[2]) };
  }

  return null;
}

/**
 * Extrae el nombre de un lugar / término de búsqueda de un link de Google Maps.
 * Devuelve null si no hay un término legible.
 */
export function getMapQueryText(link: string): string | null {
  if (!link) return null;

  const placeMatch = link.match(/\/maps\/place\/([^/@?]+)/);
  if (placeMatch) {
    return decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim() || null;
  }

  const qMatch = link.match(/[?&](?:q|query)=([^&#]+)/);
  if (qMatch && !/^-?\d+\.\d+,-?\d+\.\d+$/.test(qMatch[1])) {
    return decodeURIComponent(qMatch[1].replace(/\+/g, ' ')).trim() || null;
  }

  return null;
}

/**
 * Extrae el Place ID de un link de Google Maps.
 * Los enlaces cortos (maps.app.goo.gl) resuelven a URLs como:
 *   /maps/place/Nombre/data=!4m2!3m1!1s0x...:0x...!18m1!1e1
 * El Place ID permite mostrar el pin EXACTO en el embed.
 */
export function getMapPlaceId(link: string): string | null {
  if (!link) return null;
  const m = link.match(/1s(0x[0-9a-fA-F]{6,}:0x[0-9a-fA-F]{6,})/);
  if (m) return m[1];
  return null;
}

/**
 * Detecta si el campo "mapa" contiene un NOMBRE DE LUGAR en texto plano
 * (ej: "Moca", "Santiago, República Dominicana") en lugar de un link.
 * El admin puede escribir una ciudad o pegar un link; ambas opciones funcionan.
 */
export function isCityTextMapInput(link: string): boolean {
  const t = (link || '').trim();
  if (!t) return false;
  if (/^https?:\/\//i.test(t)) return false;
  if (/maps\.|goo\.gl|waze|here\.com|www\./i.test(t)) return false;
  if (!/[a-zA-ZÁÉÍÓÚÑáéíóúñ0-9]/.test(t)) return false;
  return true;
}

/**
 * Devuelve el enlace para abrir el mapa en una pestaña nueva.
 * Si el campo es un link real se usa tal cual; si es un nombre de lugar
 * (o no hay nada) se construye una búsqueda de Google Maps con ese texto.
 */
export function getMapHref(link: string, city?: string, placeName?: string | null): string {
  const t = (link || '').trim();
  if (/^https?:\/\//i.test(t)) return t;
  const query =
    placeName ||
    (isCityTextMapInput(t) ? t : undefined) ||
    city ||
    'Moca, Republica Dominicana';
  return `https://maps.google.com/?q=${encodeURIComponent(query)}`;
}

/**
 * Construye la URL de embed de Google Maps para un proyecto.
 * Prioriza las coordenadas exactas del link; si no las hay, usa el Place ID;
 * luego el lugar buscado; después un nombre de ciudad escrito en texto plano;
 * y como último recurso la ciudad del proyecto.
 */
export function buildMapEmbedUrl(link: string, city?: string): string {
  const trimmedLink = (link || '').trim();

  // Si ya es un embed directo (pb=...) se usa tal cual.
  if (trimmedLink && (trimmedLink.includes('/embed') || trimmedLink.includes('pb='))) {
    return trimmedLink;
  }

  const coords = getMapCoordinates(trimmedLink);
  if (coords) {
    return `https://maps.google.com/maps?q=${coords.lat},${coords.lng}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  const placeId = getMapPlaceId(trimmedLink);
  if (placeId) {
    return `https://maps.google.com/maps?q=place_id:${placeId}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  const query = getMapQueryText(trimmedLink);
  if (query) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
  }

  // El campo puede ser un NOMBRE DE CIUDAD escrito a mano (ej: "Moca").
  if (isCityTextMapInput(trimmedLink)) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(trimmedLink)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
  }

  // Enlaces cortos (goo.gl / maps.app.goo.gl) NO pueden renderizarse dentro de un
  // <iframe>. Si llegaron aquí es porque no se pudieron resolver; se usa la ciudad
  // como respaldo en vez de mostrar un mapa vacío.
  if (/goo\.gl|maps\.app\.goo\.gl/i.test(trimmedLink)) {
    return buildFallbackEmbed(city);
  }

  // Waze / HERE: se pasan como consulta para que Google los resuelva.
  if (/waze\.com\/ul|www\.waze\b|maps\.here/i.test(trimmedLink)) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(trimmedLink)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
  }

  return buildFallbackEmbed(city);
}

function buildFallbackEmbed(city?: string): string {
  const fallback = city ? `${city}, Republica Dominicana` : 'Moca, Provincia Espaillat, Republica Dominicana';
  return `https://maps.google.com/maps?q=${encodeURIComponent(fallback)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
}

export function isValidMapLink(link: string): boolean {
  if (!link) return false;
  if (isCityTextMapInput(link)) return true;
  return /maps\.google|google\.com\/maps|goo\.gl|maps\.app\.goo\.gl|waze\.com|maps\.here|^https?:\/\//i.test(link.trim());
}

/**
 * Indica si el link es un acortador de Google Maps (goo.gl / maps.app.goo.gl).
 * Estos NO pueden renderizarse dentro de un <iframe>: hay que resolverlos primero
 * para obtener la URL real (con coordenadas exactas).
 */
export function isShortMapLink(link: string): boolean {
  if (!link) return false;
  return /maps\.app\.goo\.gl|goo\.gl/i.test(link.trim());
}

/**
 * Resuelve un link de mapa para obtener una URL de embed válida.
 * - Links normales: se convierten directamente con buildMapEmbedUrl.
 * - Links cortos (goo.gl): se resuelven contra el servidor (que sigue los
 *   redirects) y luego se extraen las coordenadas exactas.
 * Siempre devuelve una URL de embed funcional (nunca lanza).
 */
export async function resolveMapLink(link: string, city?: string): Promise<string> {
  const trimmed = (link || '').trim();
  if (!isShortMapLink(trimmed)) {
    return buildMapEmbedUrl(trimmed, city);
  }
  try {
    const res = await fetch(`/api/resolve-map?url=${encodeURIComponent(trimmed)}`, {
      headers: { 'Accept': 'application/json' },
    });
    const data = await res.json().catch(() => null);
    return buildMapEmbedUrl(data?.finalUrl || trimmed, city);
  } catch {
    return buildMapEmbedUrl(trimmed, city);
  }
}

export interface ResolvedMapInfo {
  embedUrl: string;
  placeName: string | null;
}

/**
 * Versión enriquecida de resolveMapLink: además de la URL de embed, devuelve el
 * nombre del lugar / dirección exacta que se muestra en la ficha del proyecto.
 */
export async function resolveMapInfo(link: string, city?: string): Promise<ResolvedMapInfo> {
  const trimmed = (link || '').trim();
  if (!isShortMapLink(trimmed)) {
    return {
      embedUrl: buildMapEmbedUrl(trimmed, city),
      placeName: isCityTextMapInput(trimmed) ? trimmed : getMapQueryText(trimmed),
    };
  }
  try {
    const res = await fetch(`/api/resolve-map?url=${encodeURIComponent(trimmed)}`, {
      headers: { 'Accept': 'application/json' },
    });
    const data = await res.json().catch(() => null);
    const finalUrl = data?.finalUrl || trimmed;
    return {
      embedUrl: buildMapEmbedUrl(finalUrl, city),
      placeName: data?.placeName || getMapQueryText(finalUrl),
    };
  } catch {
    return { embedUrl: buildMapEmbedUrl(trimmed, city), placeName: getMapQueryText(trimmed) };
  }
}
