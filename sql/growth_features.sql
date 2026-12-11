-- ============================================================
-- DURÁN Inmobiliaria · MOTOR DE CRECIMIENTO
-- Stock real por proyecto + preventa + testimonios + ALERTAS
-- AUTOMÁTICAS (sin aprobación manual).
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- ES ADITIVO: no toca la lógica existente; todo es backward-compatible.
-- Ejecuta este archivo en el SQL Editor de Supabase.
-- ============================================================

-- ============================================================
-- 1) Stock real + preventa + testimonios en `houses`.
--    available_units = unidades que quedan de ese modelo (la
--    controla el admin). pre_sale_deadline = fecha REAL del fin de
--    precio de preventa (si es futura, la ficha muestra cuenta
--    regresiva; nunca se inventa). testimonials = reseñas reales
--    de compradores entregados (JSONB, array de
--    {clientName, text, year}).
-- ============================================================
DO $$
BEGIN
  IF to_regclass('public.houses') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS total_units int';
    EXECUTE 'ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS available_units int';
    EXECUTE 'ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS pre_sale_deadline timestamptz';
    EXECUTE 'ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS testimonials jsonb DEFAULT ''[]''::jsonb';
  END IF;
END $$;

-- ============================================================
-- 2) property_waitlist: "Avísame si queda 1 unidad".
--    El frontend registra con la anon key (solo INSERT; RLS sin
--    SELECT anónimo). El server (service role) la lee en el cron
--    cuando available_units llega a 1 y marca notified_at.
--    UNIQUE(house_id, email): una persona una sola vez por casa.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.property_waitlist (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  house_id    text NOT NULL,
  email       text NOT NULL,
  name        text,
  notified_at timestamptz,          -- cuándo se envió el aviso (NULL = pendiente)
  created_at  timestamptz DEFAULT NOW(),
  UNIQUE (house_id, email)
);

CREATE INDEX IF NOT EXISTS idx_property_waitlist_house
  ON public.property_waitlist (house_id, notified_at);

ALTER TABLE public.property_waitlist ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'property_waitlist'
      AND policyname = 'anon can insert waitlist'
  ) THEN
    CREATE POLICY "anon can insert waitlist"
      ON public.property_waitlist
      FOR INSERT
      TO anon
      WITH CHECK (TRUE);
  END IF;
END $$;

-- ============================================================
-- 3) alert_events: dedupe central de las alertas automáticas.
--    kinds:  quote_follow_up   (cotizó → recordatorio 24–72 h)
--            stock_remaining_1 (unidad en lista de espera llegó a 1)
--            pre_sale_alert    (preventa expira en <48 h)
--    El cron /api/send-alerts inserta (upsert) y envía el correo
--    con marca DURÁN. UNIQUE(email, kind, house_id) garantiza que
--    cada correo sale una sola vez, aunque el cron corra dos veces.
--    Solo la toca el server (service role): RLS habilitada SIN
--    políticas anónimas.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.alert_events (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email    text NOT NULL,
  kind     text NOT NULL,
  house_id text NOT NULL DEFAULT '',
  ctx      jsonb DEFAULT '{}'::jsonb,   -- {house_title, avail, total, ...}
  sent_at  timestamptz DEFAULT NOW(),
  UNIQUE (email, kind, house_id)
);

CREATE INDEX IF NOT EXISTS idx_alert_events_pending
  ON public.alert_events (kind, sent_at);

ALTER TABLE public.alert_events ENABLE ROW LEVEL SECURITY;
-- Sin políticas anon: solo el service role (cron) lee/escribe.