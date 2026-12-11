-- ═══════════════════════════════════════════════════════════════════════════
-- ADMIN FEATURES — Centro de Mando expandido
-- Idempotente: safe ejecutar múltiples veces sin daños.
-- REQUIERE: conversion_engine.sql ejecutado primero (índice de intent_score depende de purchase_intent_score).
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. WhatsApp phone (opcional) en suscriptores
DO $$ BEGIN
  IF to_regclass('public.email_subscribers') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.email_subscribers ADD COLUMN IF NOT EXISTS whatsapp_phone text';
  END IF;
END $$;

-- 2. Índice para ranking por score de intención
DO $$ BEGIN
  IF to_regclass('public.email_subscribers') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_email_subscribers_intent_score ON public.email_subscribers (purchase_intent_score DESC NULLS LAST)';
  END IF;
END $$;

-- 3. Tabla de eventos de interés por propiedad (usada por admin-analytics y admin-property-stats)
DO $$ BEGIN
  IF to_regclass('public.house_interest_events') IS NULL THEN
    EXECUTE 'CREATE TABLE public.house_interest_events (
      id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
      visitor_id text NOT NULL,
      house_id text,
      kind text NOT NULL,
      month text,
      created_at timestamptz DEFAULT now()
    )';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_hie_visitor ON public.house_interest_events (visitor_id, created_at DESC)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_hie_house ON public.house_interest_events (house_id, created_at DESC)';
  END IF;
END $$;

-- 4. Columna month en house_interest_events (la usan interest.ts, ai-search.ts y los emails)
DO $$ BEGIN
  IF to_regclass('public.house_interest_events') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.house_interest_events ADD COLUMN IF NOT EXISTS month text';
  END IF;
END $$;

-- 5. site_settings.initial_price_percent (usada por la portada y BudgetCalculator; da 400 si falta)
DO $$ BEGIN
  IF to_regclass('public.site_settings') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS initial_price_percent NUMERIC DEFAULT 20';
  END IF;
END $$;
