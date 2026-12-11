-- ============================================================
-- DURÁN Inmobiliaria · APRENDIZAJE — Calibración del Asesor IA
--
-- Cierra el ciclo "predecir → medir → ajustar":
--   a) Etiqueta prediction_log.outcome cruzando con conversion_events:
--        'WHATSAPP_CONTACT'  → el visitante abrió WhatsApp en (created_at, +72h]
--        'none'              → el horizonte venció y no hubo contacto
--      NUNCA escribe 'none' antes de que venza el horizonte: esa fila queda
--      "pendiente" (outcome NULL) hasta el corte de madurez.
--   b) Rellena la convicción de WHATSAPP_CONTACT históricos (previos a que el
--      chat reportara convicción) copiando la de la predicción previa más
--      cercana del mismo visitante. Idempotente (solo NULL).
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- Ejecuta este script en el SQL Editor de Supabase.
-- ============================================================

-- ============================================================
-- Índice parcial: acelera el barrido de predicciones sin etiquetar.
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_prediction_log_outcome_null
  ON public.prediction_log (created_at)
  WHERE outcome IS NULL;

-- ============================================================
-- RPC: calibrate_predictions(p_horizon_hours, p_batch_limit)
--   El servidor (framework.js lib/predict-calibrate.ts) la llama con el
--   cliente service-role: como SECURITY INVOKER corre con ese rol, que elude
--   RLS y puede hacer UPDATE. Devuelve un resumen jsonb.
--
-- La lógica vive EN POSTGRES (un solo round-trip, sin subir filas al
-- servidor): por cada predicción madura decide con un EXISTS y etiqueta por
-- lotes (p_batch_limit) para no dejar locks largos.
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
  -- Solo predicciones "maduras": su ventana de conversión ya cerró. Mientras
  -- created_at >= v_cutoff el horizonte NO ha pasado → outcome queda NULL
  -- (pendiente). Nunca se marca 'none' prematuro.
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

-- Solo la llama el servidor (server.ts) con el cliente service-role, que
-- elude RLS y puede hacer UPDATE. NO se expone a anon/authenticated.
GRANT EXECUTE ON FUNCTION public.calibrate_predictions(integer, integer)
  TO service_role;

-- ============================================================
-- Backfill de convicción histórica (opcional, idempotente).
--   WHATSAPP_CONTACT registrados ANTES del wiring del chat no tenían
--   convicción (NULL). Copiamos la de la predicción previa más cercana del
--   mismo visitante para que la "Tasa de objetivo" arranque con histórico.
--   Solo rellena NULL → se puede re-ejecutar sin tocar datos nuevos.
-- ============================================================
UPDATE public.conversion_events ce
   SET conviction = p.conviction
  FROM LATERAL (
    SELECT p.conviction
      FROM public.prediction_log p
     WHERE p.visitor_id   = ce.visitor_id
       AND p.conviction   IS NOT NULL
       AND p.created_at   <= ce.created_at
     ORDER BY p.created_at DESC
     LIMIT 1
  ) p
 WHERE ce.event_type  = 'WHATSAPP_CONTACT'
   AND ce.conviction  IS NULL;

-- ============================================================
-- Verificación:
--   SELECT * FROM public.calibrate_predictions();   -- {updated, remaining, ...}
--   SELECT outcome, count(*) FROM public.prediction_log GROUP BY outcome;
--   SELECT event_type, count(*) FROM public.conversion_events
--     WHERE event_type='WHATSAPP_CONTACT' AND conviction IS NOT NULL;
-- ============================================================