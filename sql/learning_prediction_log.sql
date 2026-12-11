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
-- Ejecuta este script en el SQL Editor de Supabase.
-- ============================================================

-- ============================================================
-- 1) convicción en conversion_events (nullable → no rompe nada)
-- ============================================================
ALTER TABLE public.conversion_events
  ADD COLUMN IF NOT EXISTS conviction numeric(3,2);

-- Convicción vs. toque a WhatsApp (hecho real, no pronóstico).
CREATE INDEX IF NOT EXISTS idx_conversion_conviction
  ON public.conversion_events (event_type, conviction)
  WHERE event_type = 'WHATSAPP_CONTACT';

-- ============================================================
-- 2) prediction_log — pronósticos servidos por el Asesor IA
--    (lo que la IA predijo antes de conocer el resultado real)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.prediction_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id          text NOT NULL,
  house_id            text,              -- casa dominante al momento de predecir
  predicted_action    text,              -- WHATSAPP_QUOTE | WHATSAPP_VISIT | … (nextBestAction)
  probability         numeric(3,2),      -- 0-1: score de intención / 100
  conviction          numeric(3,2),      -- 0-1: convicción auto-reportada por la IA
  matched_house_ids   text[],            -- obras recomendadas (opcional)
  outcome             text,              -- reservado: WHATSAPP_CONTACT / none (calibración)
  created_at          timestamptz NOT NULL DEFAULT NOW()
);

-- Índices para calibración y zoom por visitante.
CREATE INDEX IF NOT EXISTS idx_prediction_log_created
  ON public.prediction_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prediction_log_visitor
  ON public.prediction_log (visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prediction_log_house
  ON public.prediction_log (house_id);

-- ============================================================
-- RLS: anónimo SOLO inserta (su propio pronóstico); el admin
-- (authenticated/service_role) lee los agregados. Nunca se exponen
-- datos de un cliente concreto a otro.
-- ============================================================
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

-- ============================================================
-- Verificación:
--   SELECT * FROM public.conversion_events
--    WHERE event_type='WHATSAPP_CONTACT' AND conviction IS NOT NULL LIMIT 5;
--   SELECT count(*) AS pronosticos FROM public.prediction_log;
-- ============================================================