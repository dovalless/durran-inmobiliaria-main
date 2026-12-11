-- ============================================================
-- DURÁN Inmobiliaria · SISTEMA PREDICTIVO — PARTE 2 de 2
--
-- EJECUTA PRIMERO la PARTE 1. Luego abre este archivo, copia
-- TODO el contenido, pégalo en el SQL Editor de Supabase y
-- pulsa RUN.
--
-- PARTE 2 = Sección 3c (backfill corregido) + Sec. 4 + Sec. 5:
--   · Backfill de convicción histórica (UPDATE corregido)
--   · Tabla search_events (búsquedas/filtros/comparaciones)
--   · Columna houses.promoted ("Véndeme esta casa")
--
-- Es IDEMPOTENTE: se puede re-ejecutar sin error.
-- ============================================================


-- ############################################################
-- SECCIÓN 3c · Backfill de convicción histórica (corregido)
-- ############################################################
-- WHATSAPP_CONTACT registrados ANTES del wiring del chat no tenían
-- convicción (NULL). Copiamos la de la predicción previa más cercana
-- del mismo visitante (subconsulta correlacionada en SET, que SÍ es
-- válida en Postgres). Solo rellena NULL → idempotente.
UPDATE public.conversion_events ce
   SET conviction = (
       SELECT p.conviction
         FROM public.prediction_log p
        WHERE p.visitor_id   = ce.visitor_id
          AND p.conviction   IS NOT NULL
          AND p.created_at   <= ce.created_at
        ORDER BY p.created_at DESC
        LIMIT 1
   )
 WHERE ce.event_type  = 'WHATSAPP_CONTACT'
   AND ce.conviction  IS NULL;


-- ############################################################
-- SECCIÓN 4 · search_events (muñeco: búsquedas + filtros + comparaciones)
-- ############################################################
-- Qué hace: registra lo que CADA visitante hace en el catálogo:
--   kind='search' → el texto que busca en el buscador inteligente.
--   kind='filter' → los filtros que aplica (ciudad, estilo, precio, m², hab…).
--   kind='compare' → qué casas compara en el comparador.
-- RLS COPIA EXACTA de house_interest_events: anon puede INSERT y SELECT.
-- ES IDEMPOTENTE.

CREATE TABLE IF NOT EXISTS public.search_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id   text NOT NULL,
  kind         text NOT NULL,      -- 'search' | 'filter' | 'compare'
  query        text,               -- texto de búsqueda (kind='search')
  filters      jsonb,              -- filtros activos (kind='filter'/'search')
  house_ids    text[],             -- casas comparadas (kind='compare')
  result_count integer,            -- nº de resultados visibles en ese momento
  month        text NOT NULL,      -- 'YYYY-MM' (poda consistente con el resto)
  created_at   timestamptz NOT NULL DEFAULT NOW()
);

-- Índices: zoom por visitante (muñeco), poda por antigüedad y por mes.
CREATE INDEX IF NOT EXISTS idx_search_events_visitor
  ON public.search_events (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_events_created
  ON public.search_events (created_at);
CREATE INDEX IF NOT EXISTS idx_search_events_month
  ON public.search_events (month);

-- RLS: anónimo puede insertar su propia actividad y leer agregados.
ALTER TABLE public.search_events ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'anon can insert search events') THEN
    CREATE POLICY "anon can insert search events"
      ON public.search_events
      FOR INSERT
      TO anon
      WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'anon can read search events') THEN
    CREATE POLICY "anon can read search events"
      ON public.search_events
      FOR SELECT
      TO anon
      USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'auth can read search events') THEN
    CREATE POLICY "auth can read search events"
      ON public.search_events
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;


-- ############################################################
-- SECCIÓN 5 · houses.promoted (bandera "véndeme esta casa")
-- ############################################################
-- Un interruptor booleano en cada obra que el admin enciende con el
-- botón "Véndeme esta casa". Con promoted=true la obra:
--   · sube al TOP del catálogo para los visitantes que encajan;
--   · se incluye en el bloque "OPORTUNIDAD A PROMOVER" del Asesor;
--   · alimenta el envío de correo a suscriptores interesados (revisando antes).
-- Nada más: cuando la obra se vende, simplemente se ELIMINA la fila.
ALTER TABLE public.houses
  ADD COLUMN IF NOT EXISTS promoted boolean NOT NULL DEFAULT false;


-- ============================================================
-- VERIFICACIÓN (después de ejecutar):
--   SELECT * FROM public.search_events LIMIT 5;            -- vacío al inicio
--   SELECT id, title, promoted FROM public.houses LIMIT 5; -- promoted false
--   SELECT * FROM public.get_top_demand(30, 6);            -- sigue funcionando
--   SELECT * FROM public.calibrate_predictions();          -- {updated, remaining, ...}
-- ============================================================