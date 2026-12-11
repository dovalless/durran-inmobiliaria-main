-- ============================================================
-- DURÁN Inmobiliaria · Sistema de Correo Electrónico
-- Tablas necesarias para el newsletter + digest diario
-- Ejecuta este script en el SQL Editor de Supabase
-- ============================================================

-- 1) email_subscribers: visitantes suscritos al newsletter
CREATE TABLE IF NOT EXISTS public.email_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  name text,
  preferences jsonb DEFAULT '{}'::jsonb,
  -- Re-engagement: quién es el visitante y con qué casas interactuó
  visitor_id text,
  interacted_house_ids text[] DEFAULT '{}',
  engagement_score numeric DEFAULT 0,
  active boolean DEFAULT TRUE,
  created_at timestamptz DEFAULT NOW(),
  updated_at timestamptz DEFAULT NOW()
);

-- 2) email_queue: cola de envíos pendientes (soporta el rate limit diario)
CREATE TABLE IF NOT EXISTS public.email_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL REFERENCES public.email_subscribers(email) ON DELETE CASCADE,
  house_ids text[] DEFAULT '{}',
  status text DEFAULT 'pending',       -- pending | sent | failed
  sent_at timestamptz,
  created_at timestamptz DEFAULT NOW()
);

-- 3) email_history: historial de correos enviados (deduplicación)
CREATE TABLE IF NOT EXISTS public.email_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL REFERENCES public.email_subscribers(email) ON DELETE CASCADE,
  house_ids text[] DEFAULT '{}',
  kind text DEFAULT 'digest',          -- digest | welcome | reengagement | weekly
  sent_at timestamptz DEFAULT NOW()
);

-- ============================================================
-- Índices para los correos automáticos nuevos:
--   * "nuevas propiedades"  → /api/send-daily-digest (solo cuando hay casas
--     publicadas en 48h, una vez por lote, dedup por email_history)
--   * "vio pero no contactó" → /api/send-reengagement (2+ vistas y 0 contactos)
--   * "resumen semanal IA"   → /api/send-weekly-summary (1 por semana por email)
--   * "alta demanda"         → /api/send-trending (top de interacción, 0 contactos)
--   * "bajó de precio"       → /api/check-price-drops (usa house_price_snapshots)
-- ============================================================

-- Tabla de snapshots de precio: permite detectar bajadas de precio con el
-- tiempo (//api/check-price-drops compara contra la última captura y luego
-- inserta la actual). La primera ejecución solo crea la línea base.
CREATE TABLE IF NOT EXISTS public.house_price_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  house_id text NOT NULL,
  price_usd numeric,
  captured_at timestamptz DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_price_snapshot_house_unique
  ON public.house_price_snapshots (house_id);

-- Índice para el re-engagement: buscar intereses por visitante y mes.
-- Se crea SOLO si la tabla house_interest_events existe (si no existe aún,
-- este bloque no falla; el índice se puede crear después desde este mismo script).
DO $$
BEGIN
  IF to_regclass('public.house_interest_events') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_interest_visitor_month
      ON public.house_interest_events (visitor_id, month, house_id);
  END IF;
END $$;

-- ============================================================
-- INTERESES CAPTADOS POR LA IA (asesor + comparador)
-- El perfil del suscriptor se alimenta también de lo que el Asesor IA le
-- recomendó (matchedHouseIds) y de las casas que comparó (house_ids), además
-- del presupuesto/metros que declaró en el chat (budget_usd / area_m2).
-- Lo escribe api/ai-search.ts y api/ai-compare.ts (fire-and-forget) y lo
-- agrega el cron /api/sync-subscriber-profiles al preferences del suscriptor.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ai_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'chat',  -- chat | compare
  month text,
  query text,
  budget_usd numeric,
  area_m2 numeric,
  house_ids text[] DEFAULT '{}',
  created_at timestamptz DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_interests_visitor_month
  ON public.ai_interests (visitor_id, month);

ALTER TABLE public.ai_interests ENABLE ROW LEVEL SECURITY;
-- Las políticas no admiten IF NOT EXISTS en todas las versiones de PG; se
-- envuelven en un DO que solo crea la política si no existe ya.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'ai_interests'
      AND policyname = 'anon can insert ai_interests'
  ) THEN
    CREATE POLICY "anon can insert ai_interests"
      ON public.ai_interests
      FOR INSERT
      TO anon
      WITH CHECK (TRUE);
  END IF;
END $$;

-- Índice para el resumen semanal: historial por tipo.
CREATE INDEX IF NOT EXISTS idx_email_history_kind
  ON public.email_history (kind, sent_at DESC);

-- Índice para saber quién recibió correo hoy.
CREATE INDEX IF NOT EXISTS idx_email_history_email_sent
  ON public.email_history (email, sent_at DESC);

-- Índices para acelerar las consultas del digest diario
CREATE INDEX IF NOT EXISTS idx_email_subscribers_active
  ON public.email_subscribers (active, engagement_score DESC);
CREATE INDEX IF NOT EXISTS idx_email_history_email_sent_at
  ON public.email_history (email, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_queue_status
  ON public.email_queue (status, created_at ASC);

-- ============================================================
-- POLÍTICAS RLS
-- El frontend (key anon) solo INSERTA nuevas suscripciones.
-- El servidor Node.js (server.ts) debe usar la SERVICE_ROLE KEY
-- (SUPABASE_SERVICE_KEY) para gestionar suscriptores, cola e
-- historial con permisos completos. La service_role key BYPASSA
-- el RLS, así que NO necesita políticas.
--
-- IMPORTANTE: en Vercel añade la variable de entorno:
--   SUPABASE_SERVICE_KEY = <tu service_role key de Supabase>
-- (Settings → API → service_role secret)
-- ============================================================

ALTER TABLE public.email_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_history ENABLE ROW LEVEL SECURITY;

-- Permitir que el frontend (anon key) inserte nuevas suscripciones
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'email_subscribers'
      AND policyname = 'anon can subscribe'
  ) THEN
    CREATE POLICY "anon can subscribe"
      ON public.email_subscribers
      FOR INSERT
      TO anon
      WITH CHECK (TRUE);
  END IF;
END $$;

-- Aviso: si el servidor trabaja con la key anon (sin service_role),
-- descomenta estas políticas para que anon pueda SELECT/UPDATE:
-- CREATE POLICY "anon can read subscribers"
--   ON public.email_subscribers
--   FOR SELECT
--   TO anon
--   USING (TRUE);
-- CREATE POLICY "anon can update subscribers"
--   ON public.email_subscribers
--   FOR UPDATE
--   TO anon
--   USING (TRUE);
-- CREATE POLICY "anon can write queue"
--   ON public.email_queue
--   FOR ALL
--   TO anon
--   USING (TRUE);
-- CREATE POLICY "anon can write history"
--   ON public.email_history
--   FOR ALL
--   TO anon
--   USING (TRUE);