-- ═══════════════════════════════════════════════════════════════════════════
-- DURÁN Inmobiliaria · site_settings.services_image_url(_2)
-- Idempotente: seguro ejecutar varias veces.
-- Ejecutar en Supabase → SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- Añade las 2 columnas para las fotos de la sección "Servicios" de la portada
-- (editables desde el panel admin, igual que la foto principal). Sin ellas el
-- select completo de site_settings falla con 400 (42703: column does not exist)
-- y el código degrada automáticamente a las columnas clásicas.
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS services_image_url  TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS services_image_url_2 TEXT DEFAULT '';

-- Verificación: debe devolver 1 fila con las 2 columnas nuevas.
SELECT id, hero_title, services_image_url, services_image_url_2
FROM public.site_settings WHERE id = 'landing';