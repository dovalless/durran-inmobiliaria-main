import { createClient } from '@supabase/supabase-js';

/**
 * Vectorización de propiedades — TODO dentro de Supabase (sin n8n, sin OpenAI,
 * sin Gemini). Usa el modelo GRATUITO integrado `gte-small` (384 dims) a través
 * de las Edge Functions de Supabase.
 *
 * Cómo funciona:
 *   1) El TRIGGER de la base (sql/house_vectorization.sql) llama a la Edge
 *      Function `embed-house` en cada INSERT/UPDATE de una casa → el embedding
 *      se guarda en `house_embeddings` automáticamente. ON DELETE CASCADE
 *      elimina el embedding si se borra la casa.
 *   2) Al buscar (api/ai-search.ts), este módulo embede el prompt del usuario
 *      con la Edge Function `embed` (mismo gte-small) y llama al RPC
 *      `search_houses_by_embedding` para obtener las top-N más parecidas.
 *   3) Si la Edge Function no responde, se cae al catálogo cacheado (seguro).
 */

const EMBEDDING_DIMS = 384; // gte-small → 384 dimensiones

/* ── Supabase client (service role para leer/escribir embedding del prompt) ─ */
function getSupabaseClient() {
  const url = (process.env.SUPABASE_URL || '')
    .replace(/\/rest\/v1.*$/i, '')
    .replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || '';
  return createClient(url, key);
}

function edgeBaseUrl(): string {
  return (process.env.SUPABASE_URL || '')
    .replace(/\/rest\/v1.*$/i, '')
    .replace(/\/+$/, '') + '/functions/v1';
}

function edgeAuth(): string {
  // La Edge Function `embed` acepta la key service_role (Vercel ya la tiene
  // como SUPABASE_SERVICE_KEY para los correos).
  return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || '';
}

function generateEmbeddingText(h: any): string {
  const parts: string[] = [];
  if (h.title) parts.push(h.title);
  if (h.city) parts.push(`Ubicación: ${h.city}`);
  if (h.style) parts.push(`Estilo: ${h.style}`);
  if (h.description) parts.push(h.description);
  if (h.features && Array.isArray(h.features)) parts.push(`Características: ${h.features.join(', ')}`);
  if (h.amenities && Array.isArray(h.amenities)) parts.push(`Amenidades: ${h.amenities.join(', ')}`);
  if (h.bedrooms) parts.push(`${h.bedrooms} dormitorios`);
  if (h.bathrooms) parts.push(`${h.bathrooms} baños`);
  if (h.total_area_m2) parts.push(`${h.total_area_m2}m² de área`);
  if (h.price_estimate_usd) parts.push(`Precio: $${h.price_estimate_usd} USD`);
  if (h.build_status) parts.push(`Estado: ${h.build_status}`);
  if (h.listing_type) parts.push(`Tipo: ${h.listing_type}`);
  return parts.join('. ');
}

/** Genera un embedding con la Edge Function GRATUITA `embed` de Supabase. */
async function generateEmbedding(text: string): Promise<number[]> {
  const res = await fetch(`${edgeBaseUrl()}/embed`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${edgeAuth()}`,
    },
    body: JSON.stringify({ input: text }),
  });
  if (!res.ok) {
    throw new Error(`Supabase embed Edge Function error (${res.status})`);
  }
  const data = await res.json();
  const values = data?.embedding;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('La Edge Function embed devolvió un vector vacío');
  }
  return values;
}

/** Embedder una casa vía la Edge Function `embed-house` (la usa /api/embed-houses). */
export async function embedHouse(houseId: string): Promise<boolean> {
  try {
    const res = await fetch(`${edgeBaseUrl()}/embed-house`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${edgeAuth()}`,
      },
      body: JSON.stringify({ houseId }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data?.ok === true;
  } catch {
    return false;
  }
}

/** Embedder todas las casas sin embedding (fallback: normalmente el trigger lo hace solo). */
export async function embedAllMissing(): Promise<{ total: number; embedded: number; failed: number; message?: string }> {
  try {
    const res = await fetch(`${edgeBaseUrl()}/embed-house`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${edgeAuth()}`,
      },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    return data || { total: 0, embedded: 0, failed: 0 };
  } catch {
    return { total: 0, embedded: 0, failed: 0 };
  }
}

/** Búsqueda semántica: embebe el prompt (gte-small) y llama al RPC vector. */
export async function vectorSearch(queryText: string, opts: {
  matchCount?: number;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number;
} = {}): Promise<any[]> {
  const supabase = getSupabaseClient();
  const embedding = await generateEmbedding(queryText);

  const { data, error } = await supabase.rpc('search_houses_by_embedding', {
    query_embedding: JSON.stringify(embedding),
    match_count: opts.matchCount || 10,
    filter_city: opts.city || null,
    filter_min_price: opts.minPrice || null,
    filter_max_price: opts.maxPrice || null,
    filter_bedrooms: opts.bedrooms || null,
  });

  if (error) {
    console.warn('[DURAN] vectorSearch RPC error:', error.message);
    return [];
  }
  return data || [];
}

/** Verificar si hay embeddings disponibles (para decidir usar vector o no). */
export async function hasEmbeddings(): Promise<boolean> {
  const supabase = getSupabaseClient();
  const { count, error } = await supabase
    .from('house_embeddings')
    .select('house_id', { count: 'exact', head: true });
  if (error) return false;
  return (count || 0) > 0;
}