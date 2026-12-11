-- ═══════════════════════════════════════════════════════════════════════════
-- DURÁN Inmobiliaria · site_settings.services_gallery_property_id
-- Idempotente: seguro ejecutar varias veces.
-- Ejecutar en Supabase → SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- Añade las columnas para las fotos del carrusel de Servicios y la obra
-- seleccionada. Sin estas el select de site_settings falla con 400.
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS services_gallery_property_id TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS services_image_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS services_image_url_2 TEXT DEFAULT '';

-- Verificación: debe devolver 1 fila con las columnas nuevas.
SELECT id, hero_title, services_gallery_property_id, services_image_url, services_image_url_2
FROM public.site_settings WHERE id = 'landing';
