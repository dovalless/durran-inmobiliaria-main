-- ============================================================
-- DURÁN Inmobiliaria · MAESTRO — EJECUTAR EN SUPABASE
-- ------------------------------------------------------------------
-- ESTE ES EL ÚNICO ARCHIVO QUE TIENES QUE PEGAR AHORA.
-- Incluye, todo idempotente (puedes repetirlo sin error):
--   [1] Backfill de convicción histórica         (predicción, pendiente)
--   [2] search_events                            (búsquedas/filtros/comparaciones, pendiente)
--   [3] houses.promoted                          (bandera "véndeme esta casa", pendiente)
--   [4] senales_acumuladas                       (RESUMEN que PRESERVA el aprendizaje)
--   [5] poda_log + poda_automatica()             (poda con rollup: no pierde lo aprendido)
--   [6] get_storage_usage()                      (detección de espacio disponible)
--   [7] agent_actions + campanas                 (traza y campañas del Agente IA del admin)
-- ------------------------------------------------------------------
-- CÓMO USAR:
--   Supabase → SQL Editor → pega TODO → RUN  (no importa si ya corriste
--   parte-1/parte-2: todo es IF NOT EXISTS / CREATE OR REPLACE / DO).
-- ============================================================


-- ############################################################
-- [1] BACKFILL convicción histórica (corregido)
-- WHATSAPP_CONTACT previos al wiring tenían convicción NULL.
-- Copiamos la de la predicción previa más cercana del mismo visitante.
-- Solo rellena NULL → idempotente.
-- ############################################################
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
 WHERE ce.event_type = 'WHATSAPP_CONTACT'
   AND ce.conviction IS NULL;


-- ############################################################
-- [2] search_events — qué busca/filtra/compara cada visitante
-- (RLS IDÉNTICA a house_interest_events: anon INSERT + SELECT)
-- ############################################################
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

CREATE INDEX IF NOT EXISTS idx_search_events_visitor ON public.search_events (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_events_created  ON public.search_events (created_at);
CREATE INDEX IF NOT EXISTS idx_search_events_month    ON public.search_events (month);

ALTER TABLE public.search_events ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'anon can insert search events') THEN
    CREATE POLICY "anon can insert search events" ON public.search_events FOR INSERT TO anon WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'anon can read search events') THEN
    CREATE POLICY "anon can read search events" ON public.search_events FOR SELECT TO anon USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_events' AND policyname = 'auth can read search events') THEN
    CREATE POLICY "auth can read search events" ON public.search_events FOR SELECT TO authenticated USING (true);
  END IF;
END $$;


-- ############################################################
-- [3] houses.promoted — bandera "véndeme esta casa"
-- ############################################################
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS promoted boolean NOT NULL DEFAULT false;


-- ############################################################
-- [4] senales_acumuladas — MEMORIA A LARGO PLAZO (no se borra)
-- Rollup por (visitante, casa): cuántas veces vio, marcó favorito,
-- contactó, tocó WhatsApp/cotizó/pidió visita, y la última vez.
-- Es EXACTAMENTE la señal que alimenta el muñeco y la afinidad.
-- La poda NUNCA borra de aquí: solo agrega. Aprender, se aprende.
-- ############################################################
CREATE TABLE IF NOT EXISTS public.senales_acumuladas (
  visitor_id  text NOT NULL,
  house_id    text NOT NULL,
  views       integer NOT NULL DEFAULT 0,
  favorites   integer NOT NULL DEFAULT 0,
  contacts    integer NOT NULL DEFAULT 0,
  whatsapp    integer NOT NULL DEFAULT 0,
  quote       integer NOT NULL DEFAULT 0,
  visit       integer NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  PRIMARY KEY (visitor_id, house_id)
);

CREATE INDEX IF NOT EXISTS idx_senales_acumuladas_house ON public.senales_acumuladas (house_id, views DESC);
CREATE INDEX IF NOT EXISTS idx_senales_acumuladas_last ON public.senales_acumuladas (last_seen_at);
-- Solo el servidor (service role) agrega/lee. Sin política anon: anónimos no la ven.
ALTER TABLE public.senales_acumuladas ENABLE ROW LEVEL SECURITY;


-- ############################################################
-- [5] poda_log + poda_automatica() — poda con memoria
-- El servidor la llama (endpoint admin o umbral de espacio). Con
-- p_dry_run=true devuelve lo que BORRARÍA sin tocar nada. La poda
-- SIEMPRE agrega antes a senales_acumuladas, así que la afinidad
-- aprendida sobrevive aunque se borre el evento bruto.
-- NO toca prediction_log (es el aprendizaje de calibración) salvo
-- predicciones que jamás se etiquetaron (>90 días, peso muerto).
-- ############################################################
CREATE TABLE IF NOT EXISTS public.poda_log (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ran_at    timestamptz NOT NULL DEFAULT NOW(),
  dry_run   boolean NOT NULL,
  keep_months integer NOT NULL,
  motivo    text,
  tally     jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE OR REPLACE FUNCTION public.poda_automatica(
  p_keep_months integer DEFAULT 9,       -- meses de retención de eventos brutos
  p_dry_run     boolean DEFAULT true,    -- true = ENSAYO (no borra)
  p_motivo      text DEFAULT 'rutina'
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cutoff      timestamptz := NOW() - make_interval(months => GREATEST(p_keep_months, 1));
  v_interest_rows bigint := 0;
  v_search_del  bigint := 0;
  v_conv_del    bigint := 0;
  v_sessions_del bigint := 0;
  v_pred_del    bigint := 0;
  v_tally       jsonb;
BEGIN
  -- PASO 1 · ROLLUP: agrega el interés antiguo a la memoria de largo plazo.
  INSERT INTO public.senales_acumuladas (visitor_id, house_id, views, favorites, contacts, last_seen_at)
  SELECT
    e.visitor_id,
    e.house_id,
    COUNT(*) FILTER (WHERE e.kind = 'view'),
    COUNT(*) FILTER (WHERE e.kind = 'favorite'),
    COUNT(*) FILTER (WHERE e.kind = 'contact'),
    MAX(e.created_at)
  FROM public.house_interest_events e
  WHERE e.created_at < v_cutoff
    AND e.visitor_id IS NOT NULL AND e.visitor_id <> ''
    AND e.house_id   IS NOT NULL AND e.house_id   <> ''
  GROUP BY e.visitor_id, e.house_id
  ON CONFLICT (visitor_id, house_id)
  DO UPDATE SET
    views       = public.senales_acumuladas.views       + EXCLUDED.views,
    favorites   = public.senales_acumuladas.favorites   + EXCLUDED.favorites,
    contacts    = public.senales_acumuladas.contacts    + EXCLUDED.contacts,
    last_seen_at = GREATEST(public.senales_acumuladas.last_seen_at, EXCLUDED.last_seen_at);

  -- PASO 2 · ROLLUP conversión (contactos) → memoria de largo plazo.
  INSERT INTO public.senales_acumuladas (visitor_id, house_id, whatsapp, quote, visit, last_seen_at)
  SELECT
    c.visitor_id, c.house_id,
    COUNT(*) FILTER (WHERE c.event_type = 'WHATSAPP_CONTACT'),
    COUNT(*) FILTER (WHERE c.event_type = 'QUOTE_REQUEST'),
    COUNT(*) FILTER (WHERE c.event_type = 'VISIT_REQUEST'),
    MAX(c.created_at)
  FROM public.conversion_events c
  WHERE c.created_at < v_cutoff
    AND c.visitor_id IS NOT NULL AND c.visitor_id <> ''
    AND c.house_id   IS NOT NULL AND c.house_id   <> ''
  GROUP BY c.visitor_id, c.house_id
  ON CONFLICT (visitor_id, house_id)
  DO UPDATE SET
    whatsapp    = public.senales_acumuladas.whatsapp + EXCLUDED.whatsapp,
    quote       = public.senales_acumuladas.quote    + EXCLUDED.quote,
    visit       = public.senales_acumuladas.visit    + EXCLUDED.visit,
    last_seen_at = GREATEST(public.senales_acumuladas.last_seen_at, EXCLUDED.last_seen_at);

  -- PASO 3 · cuenta filas viejas de cada tabla (para el informe).
  SELECT COUNT(*) INTO v_interest_rows FROM public.house_interest_events WHERE created_at < v_cutoff;
  SELECT COUNT(*) INTO v_search_del     FROM public.search_events          WHERE created_at < v_cutoff;
  SELECT COUNT(*) INTO v_conv_del       FROM public.conversion_events      WHERE created_at < v_cutoff;
  SELECT COUNT(*) INTO v_sessions_del   FROM public.house_view_sessions    WHERE updated_at < v_cutoff - interval '6 months';
  SELECT COUNT(*) INTO v_pred_del       FROM public.prediction_log         WHERE outcome IS NULL AND created_at < NOW() - interval '90 days';

  -- PASO 4 · BORRA (solo si NO es ensayo).
  IF NOT p_dry_run THEN
    DELETE FROM public.house_interest_events WHERE created_at < v_cutoff;
    DELETE FROM public.search_events         WHERE created_at < v_cutoff;
    DELETE FROM public.conversion_events     WHERE created_at < v_cutoff;
    DELETE FROM public.house_view_sessions   WHERE updated_at < v_cutoff - interval '6 months';
    DELETE FROM public.prediction_log        WHERE outcome IS NULL AND created_at < NOW() - interval '90 days';
  END IF;

  v_tally := jsonb_build_object(
    'dry_run',        p_dry_run,
    'keep_months',    p_keep_months,
    'cutoff',         v_cutoff,
    'interest_rows',  v_interest_rows,
    'search_del',     v_search_del,
    'conversion_del', v_conv_del,
    'sessions_del',   v_sessions_del,
    'pred_peso_muerto', v_pred_del
  );

  INSERT INTO public.poda_log (dry_run, keep_months, motivo, tally)
  VALUES (p_dry_run, p_keep_months, p_motivo, v_tally);

  RETURN v_tally;
END;
$$;

-- Solo el servidor lo invoca (service role). Anónimos NO.
REVOKE ALL ON FUNCTION public.poda_automatica(integer, boolean, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.poda_automatica(integer, boolean, text) TO service_role;


-- ############################################################
-- [6] get_storage_usage() — espacio usado EN TIEMPO REAL
-- Devuelve: db_bytes (la base), tabs (bytes por tabla candidata a
-- podar) y buckets (storage: qué imágenes ocupan). El panel admin
-- lo pinta y propone qué limpiar.
-- ############################################################
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_db_bytes bigint;
  v_tabs jsonb;
  v_buckets jsonb;
BEGIN
  SELECT pg_database_size(current_database()) INTO v_db_bytes;

  -- Tamaño de cada tabla candidata. COALESCE + subconsulta: si una tabla aún
  -- no existe cuenta como 0 (no rompe la función, no da error 42P01).
  WITH nombres AS (
    SELECT unnest(ARRAY[
      'house_interest_events', 'conversion_events', 'search_events',
      'house_view_sessions',   'prediction_log',    'email_queue',
      'email_history',         'senales_acumuladas','poda_log',
      'agent_actions',         'campanas'
    ]) AS tn
  ),
  tam AS (
    SELECT
      tn,
      COALESCE((SELECT pg_total_relation_size(format('%I.%I', 'public', tn))), 0) AS bytes
    FROM nombres
  )
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('name', tn, 'bytes', bytes) ORDER BY bytes DESC),
    '[]'::jsonb
  )
  INTO v_tabs
  FROM tam
  WHERE bytes > 0;

  -- Storage (imágenes de casas, logos…) dentro del límite del proyecto.
  SELECT COALESCE(jsonb_agg(b ORDER BY b.bytes DESC), '[]'::jsonb) INTO v_buckets
  FROM (
    SELECT
      bucket_id AS name,
      SUM((metadata->>'size')::bigint) AS bytes,
      COUNT(*) AS files
    FROM storage.objects
    GROUP BY bucket_id
  ) AS b;

  RETURN jsonb_build_object(
    'db_bytes',  v_db_bytes,
    'db_human',  pg_size_pretty(v_db_bytes),
    'tabs',      v_tabs,
    'buckets',   v_buckets
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO service_role;


-- ############################################################
-- [8] houses.unit_types — tipologías multi-unit (opcional)
-- Cuando una obra es un edificio de varias unidades, el admin puede
-- listar los tipos (ej: {'2 recámaras','3 recámaras','Penthouse'}).
-- La ficha muestra un selector y la tipología elegida viaja en la
-- cotización. Si la columna queda NULL/vacía, la ficha se comporta
-- exactamente como hoy (cero cambio de comportamiento).
-- ############################################################
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS unit_types text[];

-- ############################################################
-- [7] agent_actions + campanas — el Agente IA del admin
--  · agent_actions: TODO lo que el agente hace/pide queda trazado
--    (lección aprendida + auditoría: quién, qué, cuándo, aprobado).
--    El admin SIEMPRE autoriza antes de que algo se aplique.
--  · campanas: las campañas de venta que el admin crea desde el panel
--    ("atacar la venta de una casa"): a qué obra apunta, qué mensaje,
--    a qué destinatarios, en qué estado está.
-- ############################################################
CREATE TABLE IF NOT EXISTS public.campanas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  house_id    text,
  house_title text,
  subject     text,
  message     text,
  destino     text[] DEFAULT '{}',      -- emails/WS seleccionados
  estado      text DEFAULT 'borrador',  -- borrador | lista | enviandose | enviada | pausada
  canal       text DEFAULT 'email',     -- email | whatsapp | ambos
  created_by  text,
  created_at  timestamptz DEFAULT NOW(),
  updated_at  timestamptz DEFAULT NOW(),
  sent_at     timestamptz
);

CREATE TABLE IF NOT EXISTS public.agent_actions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor      text,               -- email del admin
  kind       text NOT NULL,      -- buscar_candidatos|estrategia|crear_campana|analisis|accion_sitio|enviar
  payload    jsonb DEFAULT '{}'::jsonb,
  resultado  jsonb DEFAULT '{}'::jsonb,
  aprobado   boolean DEFAULT false,
  created_at timestamptz DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_actions_actor ON public.agent_actions (actor, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_campanas_estado     ON public.campanas (estado, house_id);

ALTER TABLE public.campanas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_actions ENABLE ROW LEVEL SECURITY;
-- Sin políticas anónimas: solo service_role (server) los lee/escribe.


-- ============================================================
-- VERIFICACIÓN (después de PEGAR y ejecutar):
--   SELECT public.poda_automatica(9, true, 'primer ensayo');
--      → {interest_rows: N, ...} con dry_run=true (NADA se borró)
--   SELECT public.get_storage_usage();
--      → {db_human: "123 MB", tabs: [...], buckets: [...]}
--   SELECT * FROM public.search_events LIMIT 5;      -- vacía (empezando)
--   SELECT id, title, promoted FROM public.houses LIMIT 3;  -- promoted false
-- ============================================================