-- ============================================================
-- DURÁN Inmobiliaria · SISTEMA PREDICTIVO (todo-en-uno)
--
-- PEga este archivo COMPLETO en el SQL Editor de Supabase y ejecuta.
-- Es IDEMPOTENTE: se puede re-ejecutar sin error. Origina 3 tablas/RPC:
--
--   SECCIÓN 1 · learning_prediction_log
--     → tabla prediction_log (pronósticos del Asesor) y columna
--       conviction en conversion_events. RLS: anónimo solo INSERT.
--   SECCIÓN 2 · demand_top_rpc
--     → RPC get_top_demand: las obras más demandadas por OTROS clientes
--       (agregado anónimo en Postgres, 30 días). Señal social honesta.
--   SECCIÓN 3 · learning_calibrate_rpc
--     → RPC calibrate_predictions: cruza prediction_log con
--       conversion_events y etiqueta outcome (72 h) + backfill de
--       convicción de los contactos históricos.
--
-- ============================================================


-- ############################################################
-- SECCIÓN 1 · prediction_log + convicción (aprendizaje)
-- ############################################################
-- ============================================================
-- DURÁN Inmobiliaria · MOTOR DE APRENDIZAJE (3ª ola)
--   prediction_log + convicción del Asesor IA
--
-- Qué hace:
--   1) Añade `conviction` (0-1) a conversion_events: la IA reporta, al
--      responder, QUÉ TAN CONVENCIDO quedó el cliente de avanzar (cotizar /
--      agendar visita). Ese valor viaja con el evento WHATSAPP_CONTACT y es
--      la fuente del medidor "Tasa de objetivo" del admin.
--   2) Crea `prediction_log`: la bitácora de pronósticos del Asesor. Cada
--      respuesta registra QUÉ predijo (acción recomendada, probabilidad y
--      convicción). El resultado REAL sigue viviendo en conversion_events
--      (WHATSAPP_CONTACT con su conviction). La calibración (predecir →
--      medir → ajustar) cruza ambas tablas sin borrar nada.
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- ============================================================

-- 1) convicción en conversion_events (nullable → no rompe nada)
ALTER TABLE public.conversion_events
  ADD COLUMN IF NOT EXISTS conviction numeric(3,2);

-- Convicción vs. toque a WhatsApp (hecho real, no pronóstico).
CREATE INDEX IF NOT EXISTS idx_conversion_conviction
  ON public.conversion_events (event_type, conviction)
  WHERE event_type = 'WHATSAPP_CONTACT';

-- 2) prediction_log — pronósticos servidos por el Asesor IA
CREATE TABLE IF NOT EXISTS public.prediction_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id          text NOT NULL,
  house_id            text,              -- casa dominante al momento de predecir
  predicted_action    text,              -- WHATSAPP_QUOTE | WHATSAPP_VISIT | … (nextBestAction)
  probability         numeric(3,2),      -- 0-1: score de intención / 100
  conviction          numeric(3,2),      -- 0-1: convicción auto-reportada por la IA
  matched_house_ids   text[],            -- obras recomendadas (opcional)
  outcome             text,              -- WHATSAPP_CONTACT / none (lo llena la SECCIÓN 3)
  created_at          timestamptz NOT NULL DEFAULT NOW()
);

-- Índices para calibración y zoom por visitante.
CREATE INDEX IF NOT EXISTS idx_prediction_log_created
  ON public.prediction_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prediction_log_visitor
  ON public.prediction_log (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prediction_log_house
  ON public.prediction_log (house_id);

-- RLS: anónimo SOLO inserta (su propio pronóstico); authenticated lee agregados.
ALTER TABLE public.prediction_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'prediction_log' AND policyname = 'anon can insert predictions') THEN
    CREATE POLICY "anon can insert predictions"
      ON public.prediction_log
      FOR INSERT
      TO anon
      WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'prediction_log' AND policyname = 'auth can read predictions') THEN
    CREATE POLICY "auth can read predictions"
      ON public.prediction_log
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;


-- ############################################################
-- SECCIÓN 2 · get_top_demand (señal social de OTROS clientes)
-- ############################################################
-- ============================================================
-- DURÁN Inmobiliaria · DEMANDA GLOBAL (aprendizaje agregado)
--
-- Objetivo: saber qué obras están "funcionando" para el conjunto
-- de visitantes (agregado anónimo) y dárselo al Asesor IA como
-- señal de confianza social al persuadir — SIN reemplazar el
-- expediente (muñeco) de cada cliente particular.
--
-- Eficiencia: el ranking se computa EN POSTGRES y devuelve solo
-- unas pocas filas (top). Nada de enviar los eventos al servidor,
-- ni cómputo pesado, ni tablas nuevas (usa las que ya existen:
-- house_interest_events + conversion_events).
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_top_demand(
  p_days  integer DEFAULT 30,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (
  house_id  text,
  score     integer,
  views     bigint,
  favorites bigint,
  contacts  bigint,
  whatsapps bigint,
  quotes    bigint,
  visits    bigint,
  reason    text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH ev AS (
    -- Interés (vistas/favoritos/contactos) + conversión (whatsapp/cotización/visita).
    -- SOLO casas VIVAS del catálogo (JOIN a houses): si vendes/borras una obra,
    -- deja de contarse al instante y el top lo toma la que le sigue.
    SELECT e.house_id, e.kind AS tipo
      FROM public.house_interest_events e
      JOIN public.houses h ON h.id = e.house_id
     WHERE e.created_at >= NOW() - make_interval(days => p_days)
    UNION ALL
    SELECT c.house_id, c.event_type AS tipo
      FROM public.conversion_events c
      JOIN public.houses h ON h.id = c.house_id
     WHERE c.created_at >= NOW() - make_interval(days => p_days)
  ),
  agg AS (
    SELECT
      house_id,
      COUNT(*) FILTER (WHERE tipo = 'view')             AS views,
      COUNT(*) FILTER (WHERE tipo = 'favorite')         AS favorites,
      COUNT(*) FILTER (WHERE tipo = 'contact')          AS contacts,
      COUNT(*) FILTER (WHERE tipo = 'WHATSAPP_CONTACT') AS whatsapps,
      COUNT(*) FILTER (WHERE tipo = 'QUOTE_REQUEST')    AS quotes,
      COUNT(*) FILTER (WHERE tipo = 'VISIT_REQUEST')    AS visits
    FROM ev
    WHERE house_id IS NOT NULL AND house_id <> ''
    GROUP BY house_id
  ),
  scored AS (
    SELECT *,
           1*views + 2*favorites + 3*contacts + 5*whatsapps + 7*quotes + 10*visits AS raw
    FROM agg
  ),
  maxed AS (SELECT GREATEST(MAX(raw), 1) AS m FROM scored),
  ranked AS (
    SELECT
      s.house_id,
      ROUND(100.0 * s.raw / maxed.m)::int AS score,
      s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits,
      CASE
        WHEN s.visits     > 0 AND s.visits     = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.visits::text     || ' solicitud(es) de visita'
        WHEN s.quotes     > 0 AND s.quotes     = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.quotes::text     || ' cotización(es)'
        WHEN s.whatsapps  > 0 AND s.whatsapps  = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.whatsapps::text  || ' consulta(s) por WhatsApp'
        WHEN s.contacts   > 0 AND s.contacts   = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.contacts::text   || ' contacto(s)'
        WHEN s.favorites  > 0 AND s.favorites  = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.favorites::text  || ' favorito(s)'
        ELSE s.views::text || ' vista(s)'
      END AS reason
    FROM scored s CROSS JOIN maxed
  )
  SELECT house_id, score, views, favorites, contacts, whatsapps, quotes, visits, reason
    FROM ranked
   ORDER BY score DESC, (whatsapps + 2*quotes + 3*visits) DESC, views DESC
   LIMIT p_limit;
$$;

-- Permitimos que la llame cualquier rol (anon/authenticated/service_role).
GRANT EXECUTE ON FUNCTION public.get_top_demand(integer, integer) TO anon, authenticated, service_role;


-- ############################################################
-- SECCIÓN 3 · calibrate_predictions (etiquetar resultado real)
-- ############################################################
-- ============================================================
-- 3a) Índice parcial: acelera el barrido de predicciones sin etiquetar.
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_prediction_log_outcome_null
  ON public.prediction_log (created_at)
  WHERE outcome IS NULL;

-- ============================================================
-- 3b) RPC: calibrate_predictions(p_horizon_hours, p_batch_limit)
--   Marca outcome='WHATSAPP_CONTACT' si el visitante abrió WhatsApp en
--   (pred.created_at, +72h]; 'none' SOLO cuando el horizonte venció.
--   NUNCA marca 'none' prematuro: la fila queda pendiente.
--   VOLATILE (escribe) + SECURITY INVOKER: corre con el rol que la llama
--   (el servidor usa service-role, que elude RLS y puede UPDATE).
-- ============================================================
CREATE OR REPLACE FUNCTION public.calibrate_predictions(
  p_horizon_hours int DEFAULT 72,
  p_batch_limit   int DEFAULT 5000
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cutoff   timestamptz := NOW() - (interval '1 hour' * p_horizon_hours);
  v_updated  int;
  v_remaining int;
BEGIN
  WITH cand AS (
    SELECT id
      FROM public.prediction_log
     WHERE outcome IS NULL
       AND created_at < v_cutoff
     ORDER BY created_at ASC
     LIMIT p_batch_limit
  )
  UPDATE public.prediction_log p
     SET outcome = CASE WHEN EXISTS (
           SELECT 1 FROM public.conversion_events ce
            WHERE ce.visitor_id = p.visitor_id
              AND ce.event_type   = 'WHATSAPP_CONTACT'
              AND ce.created_at >  p.created_at
              AND ce.created_at <= p.created_at + (interval '1 hour' * p_horizon_hours)
         ) THEN 'WHATSAPP_CONTACT' ELSE 'none' END
    FROM cand
   WHERE p.id = cand.id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  SELECT count(*) INTO v_remaining
    FROM public.prediction_log
   WHERE outcome IS NULL
     AND created_at < v_cutoff;

  RETURN jsonb_build_object(
    'updated',        v_updated,
    'remaining',      v_remaining,
    'horizonHours',   p_horizon_hours,
    'at',             NOW()
  );
END;
$$;

-- Solo la llama el servidor (server.ts) con el cliente service-role.
-- NO se expone a anon/authenticated.
GRANT EXECUTE ON FUNCTION public.calibrate_predictions(integer, integer)
  TO service_role;

-- ============================================================
-- 3c) Backfill de convicción histórica (opcional, idempotente).
--   WHATSAPP_CONTACT registrados ANTES del wiring del chat no tenían
--   convicción (NULL). Copiamos la de la predicción previa más cercana del
--   mismo visitante para que la "Tasa de objetivo" arranque con histórico.
--   Solo rellena NULL → se puede re-ejecutar sin tocar datos nuevos.
-- ============================================================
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

-- ============================================================
-- VERIFICACIÓN RÁPIDA (después de ejecutar):
--   SELECT * FROM public.get_top_demand(30, 6);            -- obras más demandadas
--   SELECT * FROM public.calibrate_predictions();          -- {updated, remaining, ...}
--   SELECT outcome, count(*) FROM public.prediction_log GROUP BY outcome;
--   SELECT count(*) FROM public.conversion_events
--     WHERE event_type='WHATSAPP_CONTACT' AND conviction IS NOT NULL;
-- ============================================================


-- ############################################################
-- SECCIÓN 4 · search_events (muñeco: búsquedas + filtros + comparaciones)
-- ############################################################
-- ============================================================
-- DURÁN Inmobiliaria · MUÑECO MÁS RICO
--
-- Qué hace: registra lo que CADA visitante hace en el catálogo, no solo lo que
-- toca:
--   kind='search'  → el texto que busca en el buscador inteligente.
--   kind='filter'  → los filtros que aplica (ciudad, estilo, precio, m², hab…).
--   kind='compare' → qué casas compara en el comparador.
-- La IA usa esto (junto con vistas/favoritos/contactos/tiempo) para armar el
-- muñeco: saber preferencias de ciudad, estilo, presupuesto, recámaras aunque
-- el visitante no haya hecho click en ninguna ficha todavía.
--
-- RLS COPIA EXACTA de house_interest_events (sql/admin_rls_fix.sql): anon puede
-- INSERT y SELECT (el chat serverless la lee con cliente anónimo); service_role
-- elude RLS. Los datos son por visitante/agregados, nunca información sensible.
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- ============================================================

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
-- ============================================================
-- Un interruptor booleano en cada obra que el admin enciende con el botón
-- "Véndeme esta casa". Con promoted=true la obra:
--   · sube al TOP del catálogo para los visitantes que encajan (chip o normal);
--   · se incluye en el bloque "OPORTUNIDAD A PROMOVER" del prompt del Asesor;
--   · alimenta el envío de correo a suscriptores interesados (revisando antes).
-- Nada más: cuando la obra se vende, simplemente se ELIMINA la fila (la
-- re-normalización ya la hace el JOIN a houses de get_top_demand). No se
-- conserva ningún estado "vendida" permanente.
-- ============================================================
ALTER TABLE public.houses
  ADD COLUMN IF NOT EXISTS promoted boolean NOT NULL DEFAULT false;


-- ============================================================
-- VERIFICACIÓN FINAL (después de ejecutar todo el archivo):
--   SELECT * FROM public.search_events LIMIT 5;             -- vacío al inicio
--   SELECT id, title, promoted FROM public.houses LIMIT 5;  -- promoted false
--   SELECT * FROM public.get_top_demand(30, 6);             -- sigue funcionando
--   SELECT * FROM public.calibrate_predictions();           -- {updated, remaining, ...}
-- ============================================================