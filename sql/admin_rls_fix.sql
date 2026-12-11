-- ═══════════════════════════════════════════════════════════════════════════
-- ADMIN RLS FIX — Políticas de lectura para que el panel admin funcione.
-- Idempotente: safe ejecutar múltiples veces sin daños.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. email_subscribers: permitir SELECT para que el admin pueda leer suscriptores
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_subscribers'
      AND policyname = 'anon can read subscribers'
  ) THEN
    NULL; -- ya existe
  ELSE
    EXECUTE 'CREATE POLICY "anon can read subscribers"
      ON public.email_subscribers
      FOR SELECT
      USING (true)';
  END IF;
END $$;

-- 2. email_subscribers: permitir UPDATE para que el admin pueda actualizar scores
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_subscribers'
      AND policyname = 'anon can update subscribers'
  ) THEN
    NULL;
  ELSE
    EXECUTE 'CREATE POLICY "anon can update subscribers"
      ON public.email_subscribers
      FOR UPDATE
      USING (true)';
  END IF;
END $$;

-- 3. email_queue: permitir INSERT/SELECT para el sistema de correos
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_queue'
      AND policyname = 'anon can write queue'
  ) THEN
    NULL;
  ELSE
    EXECUTE 'CREATE POLICY "anon can write queue"
      ON public.email_queue
      FOR ALL
      USING (true)';
  END IF;
END $$;

-- 4. email_history: permitir INSERT/SELECT para el sistema de correos
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_history'
      AND policyname = 'anon can write history'
  ) THEN
    NULL;
  ELSE
    EXECUTE 'CREATE POLICY "anon can write history"
      ON public.email_history
      FOR ALL
      USING (true)';
  END IF;
END $$;

-- 5. house_interest_events: habilitar RLS + políticas de lectura/escritura
DO $$ BEGIN
  IF to_regclass('public.house_interest_events') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.house_interest_events ENABLE ROW LEVEL SECURITY';
    -- Solo crear si no existe
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'house_interest_events'
        AND policyname = 'anon can read interest events'
    ) THEN
      EXECUTE 'CREATE POLICY "anon can read interest events"
        ON public.house_interest_events
        FOR SELECT
        USING (true)';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'house_interest_events'
        AND policyname = 'anon can insert interest events'
    ) THEN
      EXECUTE 'CREATE POLICY "anon can insert interest events"
        ON public.house_interest_events
        FOR INSERT
        WITH CHECK (true)';
    END IF;
  END IF;
END $$;

-- 6. alert_events: permitir SELECT para el admin
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'alert_events'
      AND policyname = 'anon can read alerts'
  ) THEN
    NULL;
  ELSE
    IF to_regclass('public.alert_events') IS NOT NULL THEN
      EXECUTE 'CREATE POLICY "anon can read alerts"
        ON public.alert_events
        FOR SELECT
        USING (true)';
    END IF;
  END IF;
END $$;
