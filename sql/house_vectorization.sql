-- ============================================================
-- DURÁN Inmobiliaria · Vectorización AUTOMÁTICA de propiedades
-- pgvector + modelo gratuito integrado de Supabase (gte-small)
-- Ejecuta este script EN ORDEN en el SQL Editor de Supabase.
-- ============================================================
-- ¿Cómo funciona todo?
--   1. Activas la extensión `vector` (pgvector, ya integrado en Supabase).
--   2. Creas `house_embeddings`: espejo de `houses` con un vector de 384 dims
--      (dimensiones del modelo GRATUITO integrado `gte-small`).
--   3. Trigger: al INSERTAR/ACTUALIZAR/BORRAR una casa, `pg_net` llama
--      (fire-and-forget, sin bloquear) a tu Edge Function `embed-house`, que
--      genera el embedding GRATIS y lo escribe en house_embeddings.
--   4. Al BORRAR la casa, el trigger manda operation=DELETE para borrar su
--      embedding (y además `ON DELETE CASCADE` lo respalda).
--   5. SEGURIDAD SIMPLE: el trigger usa la ANON key (pública, JWT válido) solo
--      para SUPERAR la verificación verify_jwt de la Edge Function. No expone
--      nada sensible. La key de administración REAL la obtiene embed-house sola
--      desde SUPABASE_SECRET_KEYS (auto-inyectada); este script no la guarda.
-- ============================================================

-- 0) El modelo GRATUITO es `gte-small` — corre dentro de las Edge Functions
--    de Supabase mediante Supabase.ai.Session (sin API key, sin n8n).
--    PRODUCE VECTORES DE 384 DIMENSIONES.

-- 1) Activar pgvector
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- 1b) Activar pg_net (permite al trigger llamar a la Edge Function de forma
--     asíncrona — el INSERT de la casa NO espera a que termine el embedding).
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 2) Tabla de embeddings: espejo de `houses` (384 dims de gte-small)
CREATE TABLE IF NOT EXISTS public.house_embeddings (
  house_id    text PRIMARY KEY REFERENCES public.houses(id) ON DELETE CASCADE,
  embedding   vector(384),
  model       text DEFAULT 'gte-small',
  updated_at  timestamptz DEFAULT NOW()
);

-- 3) Índice HNSW para búsqueda por similaridad coseno ultrarrápida (<50ms).
CREATE INDEX IF NOT EXISTS idx_house_embedding_cosine
  ON public.house_embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 200);

-- 4) Función RPC: búsqueda semántica por embeddings.
--    Recibe un vector de 384 dims, devuelve las N propiedades más similares.
--    Acepta filtros opcionales por ciudad, presupuesto, dormitorios.
CREATE OR REPLACE FUNCTION public.search_houses_by_embedding(
  query_embedding  vector(384),
  match_count      int DEFAULT 10,
  filter_city      text DEFAULT NULL,
  filter_min_price numeric DEFAULT NULL,
  filter_max_price numeric DEFAULT NULL,
  filter_bedrooms  int DEFAULT NULL
)
RETURNS TABLE (
  house_id     text,
  title        text,
  city         text,
  style        text,
  price_usd    numeric,
  bedrooms     int,
  bathrooms    int,
  total_area_m2 numeric,
  hero_image   text,
  listing_type text,
  build_status text,
  similarity   float
)
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN QUERY
  SELECT
    h.id AS house_id,
    h.title,
    h.city,
    h.style,
    h.price_estimate_usd AS price_usd,
    h.bedrooms,
    h.bathrooms,
    h.total_area_m2,
    h.hero_image,
    h.listing_type,
    h.build_status,
    (1 - (he.embedding <=> query_embedding))::float AS similarity
  FROM public.house_embeddings he
  JOIN public.houses h ON h.id = he.house_id
  WHERE
    (filter_city IS NULL OR h.city ILIKE '%' || filter_city || '%')
    AND (filter_min_price IS NULL OR h.price_estimate_usd >= filter_min_price)
    AND (filter_max_price IS NULL OR h.price_estimate_usd <= filter_max_price)
    AND (filter_bedrooms IS NULL OR h.bedrooms >= filter_bedrooms)
  ORDER BY he.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- 5) TRIGGER AUTOMÁTICO (INSERT/UPDATE/DELETE):
--    - INSERT/UPDATE → llama a embed-house para generar/actualizar el embedding.
--    - DELETE → llama a embed-house con operation=DELETE para borrar el embedding.
--    ⚠️ REEMPLAZA TU_ANON_KEY por tu anon key (pública, JWT válido — el mismo de
--    Settings → API → anon public). No es secreta: ya viaja en tu web pública.
--    Sirve solo para pasar verify_jwt de la Edge Function.
DROP TRIGGER IF EXISTS trigger_house_auto_embed ON public.houses;

CREATE OR REPLACE FUNCTION public.trigger_house_auto_embed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  house_id  text;
  operation text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    house_id  := OLD.id;
    operation := 'DELETE';
  ELSE
    house_id  := NEW.id;
    operation := TG_OP;
  END IF;

  PERFORM net.http_post(
    url := 'https://jmrdowxvqpqlotxjabtk.supabase.co/functions/v1/embed-house',
    body := jsonb_build_object(
      'houseId', house_id,
      'operation', operation
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer TU_ANON_KEY'
    )
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_house_auto_embed
  AFTER INSERT OR UPDATE OR DELETE ON public.houses
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_house_auto_embed();

-- 6) RLS: permitir lectura anónima de embeddings (la búsqueda la inicia la IA)
ALTER TABLE public.house_embeddings ENABLE ROW LEVEL SECURITY;
-- Las políticas no admiten IF NOT EXISTS en todas las versiones de PG; se
-- envuelven en un DO que solo crea la política si no existe ya.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'house_embeddings'
      AND policyname = 'anon can read embeddings'
  ) THEN
    CREATE POLICY "anon can read embeddings"
      ON public.house_embeddings
      FOR SELECT
      TO anon
      USING (TRUE);
  END IF;
END $$;

-- ============================================================
-- RESUMEN:
--   - house_embeddings: vector 384 de cada propiedad (gte-small, GRATIS)
--   - idx_house_embedding_cosine: índice HNSW <50ms
--   - trigger_house_auto_embed: vectoriza SOLO en cada INSERT/UPDATE
--   - ON DELETE CASCADE: borrar la casa → borra su embedding
--   - search_houses_by_embedding: RPC que el Asesor IA llama
--
-- PRÓXIMO PASO (fuera de este archivo):
--   Despliega la Edge Function `embed-house` desde la carpeta
--   supabase/functions/embed-house de tu repositorio (dashboard de Supabase
--   → Edge Functions → deploy). NO necesita ninguna API key externa.
-- ============================================================