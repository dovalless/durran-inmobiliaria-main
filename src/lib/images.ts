/**
 * Optimiza una URL de imagen para que el navegador descargue una versión
 * redimensionada y en formato moderno (WebP automático).
 *
 * IMPORTANTE: Supabase SOLO aplica transformaciones (width/height/quality)
 * a través del endpoint /render/image/public/. En /object/public/ los
 * parámetros se ignoran y se descarga la imagen ORIGINAL (190KB+ por foto),
 * que era la causa principal de la lentitud del catálogo en producción.
 */
/**
 * Extrae el FILE_ID de una URL de Google Drive:
 *   /file/d/<ID>/view · /open?id=<ID> · /uc?id=<ID> · /d/<ID>
 */
function driveFileId(rawUrl: string): string | null {
  const byQuery = rawUrl.match(/[?&]id=([^&#]+)/);
  if (byQuery) return decodeURIComponent(byQuery[1]);
  const byPath = rawUrl.match(/\/file\/d\/([^/?#]+)/) || rawUrl.match(/[?&]folder\/+d\/([^/?#]+)/);
  if (byPath) return decodeURIComponent(byPath[1]);
  const byD = rawUrl.match(/\/d\/([^/?#]+)/);
  if (byD) return decodeURIComponent(byD[1]);
  return null;
}

/**
 * Reescribe un link de COMPARTIR de Google Drive (que el navegador recibe como
 * página HTML, no como imagen) al endpoint directo /uc?export=view que sí
 * responde con la imagen binaria. Los formatos ya directos (thumbnail, export=view,
 * drive.usercontent, lh3) se dejan intactos.
 */
function normalizeDriveImageUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.hostname !== 'drive.google.com') return rawUrl;
    // Formatos que ya devuelven la imagen directamente.
    if (u.pathname.includes('/thumbnail') || u.searchParams.get('export') === 'view') return rawUrl;
    const id = driveFileId(rawUrl);
    if (!id) return rawUrl;
    return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(id)}`;
  } catch {
    return rawUrl;
  }
}

export function optimizeImageUrl(rawUrl: string, width = 720, quality = 72, height?: number): string {
  if (!rawUrl) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (u.hostname === 'drive.google.com') {
      return normalizeDriveImageUrl(u.toString());
    }
    if (
      u.hostname.includes('supabase.co') &&
      u.pathname.includes('/storage/v1/object/public/')
    ) {
      // NOTE: Supabase transformations are currently broken due to Pro feature being off.
      // We skip replacing with /render/image/public so we don't trigger 403 errors and extra onError downloads.
      return u.toString();
    }
    if (u.hostname.includes('unsplash.com')) {
      u.searchParams.set('w', String(width));
      u.searchParams.set('q', String(quality));
      u.searchParams.set('auto', 'format');
      u.searchParams.set('fit', 'crop');
      if (height && height > 0) {
        u.searchParams.set('h', String(height));
      }
      return u.toString();
    }
    if (u.searchParams.has('w') || u.searchParams.has('width')) {
      u.searchParams.set('w', String(width));
      u.searchParams.set('q', String(quality));
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/**
 * Revierte una URL transformada de Supabase (/storage/v1/render/image/...)
 * a la ORIGINAL (/storage/v1/object/public/...) para usarla como fallback
 * si las transformaciones de imagen NO están habilitadas (HTTP 403
 * FeatureNotEnabled): la foto original siempre responde, aunque sea más
 * pesada. Si la URL no es una transformada, la devuelve intacta.
 */
export function stripStorageTransform(url: string): string {
  if (!url) return url;
  try {
    const u = new URL(url);
    if (u.hostname.includes('supabase.co') && u.pathname.includes('/render/image/public/')) {
      u.pathname = u.pathname.replace('/render/image/public/', '/object/public/');
      u.search = ''; // width/height/quality/resize solo aplican al endpoint render
      return u.toString();
    }
  } catch {
    /* URL inválida → se deja igual */
  }
  return url;
}

// Proporción 16:10 usada por las cards del catálogo (aspect-[16/10]).
const CARD_ASPECT_RATIO = 10 / 16;

// Tamaño/calidad ÚNICO para portadas de cards. Cards y precarga deben usar
// SIEMPRE estos valores para que la precarga llene el caché del navegador y
// al hacer scroll la imagen aparezca instantánea (estilo Instagram).
export const CARD_IMAGE_WIDTH = 640;
export const CARD_IMAGE_QUALITY = 70;

export function cardImageUrl(
  rawUrl: string,
  width: number = CARD_IMAGE_WIDTH,
  quality: number = CARD_IMAGE_QUALITY
): string {
  return optimizeImageUrl(rawUrl, width, quality, Math.round(width * CARD_ASPECT_RATIO));
}

export function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    if (!url) {
      resolve();
      return;
    }
    try {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = url;
      if (typeof img.decode === 'function') {
        img.decode().catch(() => resolve());
      }
    } catch {
      resolve();
    }
  });
}

export function heroImageUrls(houses: Array<{ heroImage?: string }>): string[] {
  return houses.map((h) => h.heroImage).filter(Boolean) as string[];
}

export async function preloadImageSet(urls: string[], width: number = CARD_IMAGE_WIDTH, concurrency = 4): Promise<void> {
  // Pre-carga con el MISMO tamaño y proporción que usan las cards (16:10), para
  // que el navegador reutilice el caché y no descargue la imagen dos veces.
  const targets = Array.from(
    new Set(urls.filter(Boolean).map((u) => cardImageUrl(u, width, CARD_IMAGE_QUALITY)))
  );
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const url = targets[next++];
      await preloadImage(url);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, targets.length)) }, worker)
  );
}