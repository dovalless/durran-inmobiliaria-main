-- ============================================================
-- DURÁN Inmobiliaria · MOTOR AVANZADO DE CONVERSIÓN
-- Dwell time + atribución + intent score + A/B
--
-- Objetivo: maximizar  visitante → WhatsApp → cotización o
-- visita PRESENCIAL, aprendiendo el muñeco del cliente desde
-- su comportamiento real.
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- ADITIVO: no toca la lógica existente; todo es backward-compatible.
-- Ejecuta este script en el SQL Editor de Supabase.
-- ============================================================

-- ============================================================
-- 1) house_view_sessions: cuántos segundos estuvo abierta cada
--    ficha (dwell). El frontend acumula con el RPC add_house_view_time
--    (heartbeat cada 15s + flush al cerrar). Una fila por
--    (visitante, casa, mes), SUMANDO segundos.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.house_view_sessions (
  visitor_id text NOT NULL,
  house_id   text NOT NULL,
  month      text NOT NULL,              -- 'YYYY-MM' (igual que house_interest_events)
  dwell_sec  integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW(),
  PRIMARY KEY (visitor_id, house_id, month)
);

CREATE INDEX IF NOT EXISTS idx_house_view_sessions_visitor
  ON public.house_view_sessions (visitor_id, month);

-- Suma atómica de segundos desde el frontend (anon):
--   SELECT public.add_house_view_time('v_abc', 'casa-1', 45, '2026-09');
-- SECURITY DEFINER: corre como owner, por eso puede escribir aunque la
-- tabla tenga RLS. El GRANT permite que la anon key la invoque.
CREATE OR REPLACE FUNCTION public.add_house_view_time(
  v_visitor text,
  v_house   text,
  v_sec     int,
  v_month   text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.house_view_sessions (visitor_id, house_id, month, dwell_sec, updated_at)
  VALUES (v_visitor, v_house, v_month, GREATEST(v_sec, 0), NOW())
  ON CONFLICT (visitor_id, house_id, month)
  DO UPDATE SET
    dwell_sec = public.house_view_sessions.dwell_sec + EXCLUDED.dwell_sec,
    updated_at = NOW();
END;
$$;

GRANT EXECUTE ON FUNCTION public.add_house_view_time TO anon;

-- Lectura anónima (la usa el perfil calculado de api/ai-search con la
-- anon key, igual que lee house_interest_events). Escritura solo por RPC.
ALTER TABLE public.house_view_sessions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'house_view_sessions'
      AND policyname = 'anon can read view sessions'
  ) THEN
    CREATE POLICY "anon can read view sessions"
      ON public.house_view_sessions
      FOR SELECT
      TO anon
      USING (TRUE);
  END IF;
END $$;

-- ============================================================
-- 2) conversion_events: registro APPEND-ONLY de atribución + A/B.
--    Embudo:  CTA_IMPRESSION → CTA_CLICK → WHATSAPP_CONTACT →
--            QUOTE_REQUEST → VISIT_REQUEST → VISIT_SCHEDULED →
--            VISIT_COMPLETED (los dos últimos los marca el asesor).
--    lead_id = visitor_id + ':' + house_id  (une el funnel de un lead).
--    ctx jsonb guarda intent, engagement, dwell, next_best_action, etc.
--    NO asumimos que un WhatsApp equivale a una visita.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.conversion_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id     text NOT NULL,
  visitor_id  text NOT NULL,
  house_id    text,
  event_type  text NOT NULL,   -- CTA_IMPRESSION|CTA_CLICK|WHATSAPP_CONTACT|QUOTE_REQUEST|VISIT_REQUEST|EMAIL_RETURN|VISIT_SCHEDULED|VISIT_COMPLETED
  cta_variant text,            -- PERSONALIZED|QUOTE_FIRST|VISIT_FIRST|URGENCY|AVAILABILITY
  source      text,            -- chat|compare|email|calculator|modal|hero
  month       text,
  ctx         jsonb DEFAULT '{}'::jsonb,
  created_at  timestamptz DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversion_events_visitor
  ON public.conversion_events (visitor_id, month);
CREATE INDEX IF NOT EXISTS idx_conversion_events_lead
  ON public.conversion_events (lead_id);
CREATE INDEX IF NOT EXISTS idx_conversion_events_type
  ON public.conversion_events (event_type, month);

-- El frontend (anon key) solo INSERTA impresiones/clics/conversión.
-- El server (service role / anon) lee para el perfil y los insights.
ALTER TABLE public.conversion_events ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'conversion_events'
      AND policyname = 'anon can insert conversion'
  ) THEN
    CREATE POLICY "anon can insert conversion"
      ON public.conversion_events
      FOR INSERT
      TO anon
      WITH CHECK (TRUE);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'conversion_events'
      AND policyname = 'anon can read own conversion'
  ) THEN
    CREATE POLICY "anon can read own conversion"
      ON public.conversion_events
      FOR SELECT
      TO anon
      USING (TRUE);
  END IF;
END $$;

-- ============================================================
-- 3) Timestamps aditivos para granularidad de recency.
--    house_interest_events NO se crea aquí (ya existe en Supabase);
--    solo le añadimos created_at si no lo tiene (guardado con DO).
--    ai_interests ya trae created_at (email_subscription.sql), pero el
--    IF NOT EXISTS lo mantiene a salvo.
-- ============================================================
DO $$
BEGIN
  IF to_regclass('public.house_interest_events') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.house_interest_events ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT NOW()';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.ai_interests') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.ai_interests ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT NOW()';
  END IF;
END $$;

-- ============================================================
-- 4) Muñeco persistente en email_subscribers (lo escribe el cron
--    /api/sync-subscriber-profiles con lib/intent.ts). Aditivo: las
--    columnas nuevas no afectan a los handlers existentes.
-- ============================================================
DO $$
BEGIN
  IF to_regclass('public.email_subscribers') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS purchase_intent_score numeric DEFAULT 0';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS purchase_intent_level text';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS behavior_stage text';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS conversion_readiness text';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS next_best_action text';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS last_activity_at timestamptz';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS days_since_last_activity int DEFAULT 0';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS recent_intent numeric DEFAULT 0';
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS house_affinity jsonb DEFAULT ''{}''::jsonb';
  END IF;
END $$;

-- ============================================================
-- RESUMEN:
--   * house_view_sessions + add_house_view_time  → dwell del cliente
--   * conversion_events                          → atribución + A/B
--   * created_at (aditivo)                       → recency granular
--   * email_subscribers + campos del muñeco      → lo escribe el cron
-- ============================================================