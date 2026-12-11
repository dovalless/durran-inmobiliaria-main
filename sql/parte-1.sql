-- ============================================================
-- DURÁN Inmobiliaria · SISTEMA PREDICTIVO — PARTE 1 de 2
--
-- Abre este archivo, copia TODO el contenido, pégalo en el
-- SQL Editor de Supabase y pulsa RUN.
--
-- PARTE 1 = Secciones 1, 2, 3a y 3b:
--   · prediction_log + columna conviction en conversion_events
--   · RPC get_top_demand
--   · RPC calibrate_predictions
--
-- Es IDEMPOTENTE: si ya lo habías empezado a ejecutar, repetirlo
-- no rompe nada (todo es IF NOT EXISTS / CREATE OR REPLACE).
-- ============================================================


-- ############################################################
-- SECCIÓN 1 · prediction_log + convicción (aprendizaje)
-- ############################################################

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

-- 3a) Índice parcial: acelera el barrido de predicciones sin etiquetar.
CREATE INDEX IF NOT EXISTS idx_prediction_log_outcome_null
  ON public.prediction_log (created_at)
  WHERE outcome IS NULL;

-- 3b) RPC: calibrate_predictions(p_horizon_hours, p_batch_limit)
--   Marca outcome='WHATSAPP_CONTACT' si el visitante abrió WhatsApp en
--   (pred.created_at, +72h]; 'none' SOLO cuando el horizonte venció.
--   NUNCA marca 'none' prematuro: la fila queda pendiente.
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