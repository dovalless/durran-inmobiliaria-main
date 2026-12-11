-- ═══════════════════════════════════════════════════════════════════════════
-- DURÁN Inmobiliaria · site_settings.initial_price_percent
-- Idempotente: seguro ejecutar varias veces.
-- Ejecutar en Supabase → SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- Añade la columna que falta para que la portada y el panel del admin puedan
-- leer/guardar el % de pago inicial del precio. Sin ella el select completo de
-- site_settings falla con 400 (42703: column does not exist) en cada carga.
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS initial_price_percent NUMERIC DEFAULT 20;

-- Verificación: debe devolver 1 fila con initial_price_percent = 20
SELECT id, hero_title, initial_price_percent FROM public.site_settings WHERE id = 'landing';