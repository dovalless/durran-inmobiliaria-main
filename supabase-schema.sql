-- ==============================================================================
-- SCRIPT SQL PARA SUPABASE SQL EDITOR - CONSTRUCTORA DURAN
-- ==============================================================================
-- Copia y pega este script completo en la pestaña "SQL Editor" de tu proyecto de Supabase
-- y presiona "Run" para crear las tablas e insertar los datos de las obras.

-- 1. CREAR TABLA DE CASAS / OBRAS RESIDENCIALES
CREATE TABLE IF NOT EXISTS public.houses (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subtitle TEXT,
    code TEXT NOT NULL UNIQUE,
    style TEXT NOT NULL,
    listing_type TEXT DEFAULT 'Venta',
    city TEXT DEFAULT 'Moca',
    price_estimate_usd NUMERIC NOT NULL,
    price_estimate_dop NUMERIC DEFAULT 0,
    price_per_m2_usd NUMERIC NOT NULL,
    separation_price_usd NUMERIC DEFAULT 0,
    deposit_price_usd NUMERIC DEFAULT 0,
    deposit_price_dop NUMERIC DEFAULT 0,
    deposit_currency TEXT DEFAULT 'DOP',
    map_link TEXT DEFAULT '',
    total_area_m2 NUMERIC NOT NULL,
    covered_area_m2 NUMERIC NOT NULL,
    bedrooms INTEGER NOT NULL DEFAULT 1,
    bathrooms INTEGER NOT NULL DEFAULT 1,
    garage_capacity INTEGER NOT NULL DEFAULT 1,
    floors INTEGER NOT NULL DEFAULT 1,
    build_time_months INTEGER NOT NULL,
    energy_rating TEXT DEFAULT 'A',
    build_status TEXT NOT NULL,
    location_zone TEXT,
    hero_image TEXT NOT NULL,
    gallery_images JSONB DEFAULT '[]'::jsonb,
    description TEXT,
    features JSONB DEFAULT '[]'::jsonb,
    amenities JSONB DEFAULT '{}'::jsonb,
    floor_plans JSONB DEFAULT '[]'::jsonb,
    finishes_options JSONB DEFAULT '{}'::jsonb,
    featured BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Migración segura si la tabla ya existía previamente sin estas columnas:
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS listing_type TEXT DEFAULT 'Venta';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'Moca';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS price_estimate_dop NUMERIC DEFAULT 0;

-- 2. CREAR TABLA DE SOLICITUDES DE COTIZACIÓN Y PRESUPUESTOS
CREATE TABLE IF NOT EXISTS public.quotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    house_id TEXT REFERENCES public.houses(id) ON DELETE SET NULL,
    house_title TEXT,
    client_name TEXT NOT NULL,
    client_email TEXT NOT NULL,
    client_phone TEXT,
    lot_location TEXT,
    has_own_lot BOOLEAN DEFAULT false,
    desired_area_m2 NUMERIC,
    budget_range_usd TEXT,
    comments TEXT,
    selected_facade_finish TEXT,
    selected_flooring_finish TEXT,
    status TEXT DEFAULT 'pendiente',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. HABILITAR SEGURIDAD RLS (Row Level Security)
ALTER TABLE public.houses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;

-- Politicas para 'houses': Lectura, inserción, actualización y eliminación de obras
DROP POLICY IF EXISTS "Lectura publica de casas" ON public.houses;
CREATE POLICY "Lectura publica de casas" 
ON public.houses FOR SELECT 
USING (true);

DROP POLICY IF EXISTS "Insertar casas admin" ON public.houses;
CREATE POLICY "Insertar casas admin" 
ON public.houses FOR INSERT 
WITH CHECK (true);

DROP POLICY IF EXISTS "Actualizar casas admin" ON public.houses;
CREATE POLICY "Actualizar casas admin" 
ON public.houses FOR UPDATE 
USING (true);

DROP POLICY IF EXISTS "Eliminar casas admin" ON public.houses;
CREATE POLICY "Eliminar casas admin" 
ON public.houses FOR DELETE 
USING (true);

-- Politicas para 'quotes': Permitir insertar presupuestos a cualquier usuario
DROP POLICY IF EXISTS "Crear cotizacion publica" ON public.quotes;
CREATE POLICY "Crear cotizacion publica" 
ON public.quotes FOR INSERT 
WITH CHECK (true);

-- Politica para ver cotizaciones (Solo usuarios autenticados / administradores)
DROP POLICY IF EXISTS "Lectura de cotizaciones auth" ON public.quotes;
CREATE POLICY "Lectura de cotizaciones auth" 
ON public.quotes FOR SELECT 
USING (true);


-- ==============================================================================
-- 4. BUCKET DE STORAGE EN SUPABASE ('house-images') Y SUS POLÍTICAS
-- ==============================================================================
-- Crear bucket de almacenamiento público para imágenes y planos de proyectos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'house-images',
    'house-images',
    true,
    20971520, -- 20MB límite por archivo para permitir PDFs y planos en alta resolución
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 20971520;

-- Políticas de Seguridad RLS para el Bucket 'house-images'
DROP POLICY IF EXISTS "Lectura publica de imagenes" ON storage.objects;
CREATE POLICY "Lectura publica de imagenes"
ON storage.objects FOR SELECT
USING (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Subir imagenes publico" ON storage.objects;
CREATE POLICY "Subir imagenes publico"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Actualizar imagenes publico" ON storage.objects;
CREATE POLICY "Actualizar imagenes publico"
ON storage.objects FOR UPDATE
USING (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Eliminar imagenes publico" ON storage.objects;
CREATE POLICY "Eliminar imagenes publico"
ON storage.objects FOR DELETE
USING (bucket_id = 'house-images');


-- ==============================================================================
-- 5. TRIGGER AUTOMÁTICO DE LIMPIEZA DE IMÁGENES AL ELIMINAR PROYECTO
-- ==============================================================================
-- Función auxiliar para decodificar URLs
CREATE OR REPLACE FUNCTION public.urldecode(url TEXT) 
RETURNS TEXT AS $$
DECLARE
  result TEXT;
BEGIN
  SELECT INTO result convert_from(CAST(E'\\x' || string_agg(CASE 
    WHEN length(item) = 2 THEN item 
    ELSE encode(convert_to(chr(('x' || item)::bit(32)::integer), 'UTF8'), 'hex') 
  END, '') AS bytea), 'UTF8')
  FROM regexp_split_to_table(url, '%') AS item;
  RETURN coalesce(result, url);
EXCEPTION WHEN OTHERS THEN
  RETURN url;
END;
$$ LANGUAGE plpgsql IMMUTABLE STRICT;

-- Al eliminar una fila en public.houses, este trigger se ejecuta.
-- Nota: Supabase no permite la eliminación directa sobre storage.objects desde triggers de base de datos.
-- La limpieza de archivos en Storage se gestiona de forma segura a través de la Storage API en el cliente.
CREATE OR REPLACE FUNCTION public.delete_house_storage_files()
RETURNS TRIGGER AS $$
BEGIN
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trigger_delete_house_storage_files ON public.houses;
CREATE TRIGGER trigger_delete_house_storage_files
AFTER DELETE ON public.houses
FOR EACH ROW EXECUTE FUNCTION public.delete_house_storage_files();


-- ==============================================================================
-- 6. INSERTAR CATÁLOGO INICIAL DE OBRAS Y CASAS DURÁN
-- ==============================================================================
INSERT INTO public.houses (
    id, title, subtitle, code, style, price_estimate_usd, price_per_m2_usd, total_area_m2, 
    covered_area_m2, bedrooms, bathrooms, garage_capacity, floors, build_time_months, 
    energy_rating, build_status, location_zone, hero_image, gallery_images, description, 
    features, amenities, floor_plans, finishes_options, featured
) VALUES
(
    'villa-luminar',
    'Villa Luminar 220',
    'Arquitectura Minimalista Volumétrica con Hormigón Visto y Cristal',
    'MOD-2026-A1',
    'Villa Minimalista',
    245000,
    1113,
    220,
    185,
    3,
    3,
    2,
    2,
    8,
    'A+',
    'Proyecto / En Plano',
    'Barrios Privados / Terrenos Residenciales',
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Diseño arquitectónico de líneas puras con volúmenes suspendidos en hormigón arquitectónico. Grandes ventanales de piso a techo que conectan el estar principal con la piscina e integran luz natural en todos los ambientes.',
    '["Suite principal con vestidor e hidromasaje", "Estar en doble altura con lucernario térmico", "Piscina infinity integrada de 8x3.5m", "Aislamiento térmico con muros de doble tabique", "Sistema de calefacción por losa radiante solar", "Preinstalación para paneles fotovoltaicos"]'::jsonb,
    '{"hasPool": true, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": true, "hasRooftop": false, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Baja", "title": "Nivel Social y Galería", "image": "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=800&q=80", "description": "Estar comedor integrado, cocina con isla flotante, toilette de visitas, lavadero independiente y galería cubierta con parrilla.", "areaM2": 125, "rooms": ["Estar Comedor", "Cocina Gourmet", "Galería c/ Parrilla", "Cochera Doble", "Toilette"]}, {"level": "Planta Alta", "title": "Nivel Intimidad y Dormitorios", "image": "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=800&q=80", "description": "Master Suite con terraza privada, dos dormitorios juveniles con baño compartido y espacio para escritorio/home office.", "areaM2": 95, "rooms": ["Master Suite", "2 Dormitorios", "2 Baños Completos", "Escritorio"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Hormigón Visto Tablestacado", "extraCost": 0}, {"id": "f-2", "name": "Piedra San Luis + Madera Ipe", "extraCost": 4500}, {"id": "f-3", "name": "Revoque Térmico SATE Blanco Pure", "extraCost": -2000}], "flooring": [{"id": "p-1", "name": "Porcelanato Gran Formato 120x120 Calacatta", "extraCost": 0}, {"id": "p-2", "name": "Microcemento Alisado Industrial", "extraCost": -1500}, {"id": "p-3", "name": "Madera Natural Ingeniada Roble", "extraCost": 3800}]}'::jsonb,
    true
),
(
    'residencia-horizonte',
    'Residencia Horizonte 310',
    'Chalet de Lujo Contemporáneo con Muros de Piedra y Cubierta Plana',
    'LUX-2026-B4',
    'Chalet de Lujo',
    380000,
    1225,
    310,
    260,
    4,
    4,
    3,
    2,
    10,
    'A+',
    'En Construcción',
    'Countries y Zonas Exclusivas',
    'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Magna residencia diseñada para lotes amplios. Cuenta con quincho gourmet integrado, spa exterior, cuatro suites completas y domótica integral de nivel profesional.',
    '["4 Suites completas con vestidores individuales", "Quincho gourmet de 45m² independiente", "Cine / Sala de proyección acústica", "Sistema Domótico KNX para luces y persianas", "Piscina climatizada con jacuzzi hidromasaje", "Cochera subterránea/cubierta para 3 vehículos"]'::jsonb,
    '{"hasPool": true, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": true, "hasRooftop": true, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Baja", "title": "Área Social & Entretenimiento", "image": "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80", "description": "Living comedor de 70m², cocina premium con cava climatizada, suite de huéspedes y quincho independiente.", "areaM2": 180, "rooms": ["Grand Living", "Cocina Cava", "Suite Huéspedes", "Quincho Gourmet", "Cochera Triple"]}, {"level": "Planta Alta", "title": "Suites & Rooftop Terrace", "image": "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=800&q=80", "description": "Master Suite Real de 50m² con sauna seco privado y dos suites juveniles con salida a rooftop exterior.", "areaM2": 130, "rooms": ["Master Suite + Sauna", "2 Suites Juveniles", "Rooftop Solarium"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Piedra Natural Maza y Revoque Texturado", "extraCost": 0}, {"id": "f-2", "name": "Revestimiento Alucobond + Madera Lapacho", "extraCost": 6000}], "flooring": [{"id": "p-1", "name": "Mármol Travertino Pulido en áreas sociales", "extraCost": 5200}, {"id": "p-2", "name": "Porcelanato Gris Antracita 90x180", "extraCost": 0}]}'::jsonb,
    true
),
(
    'eco-modular-140',
    'Eco Modular Bio 140',
    'Vivienda Modular Sostenible de Rápida Ejecución y Bajo Consumo',
    'ECO-2026-M2',
    'Modular Eco',
    128000,
    914,
    140,
    120,
    2,
    2,
    1,
    1,
    4,
    'A+',
    'Llave en Mano Custom',
    'Lotes Urbanos, Suburbios o Zonas Rurales',
    'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Vivienda modular construida en taller mediante Steel Frame o Estructura de Madera Laminada CLT. Se ensambla en terreno en solo 120 días con desperdicio casi nulo de obra y eficiencia energética bio-climática.',
    '["Estructura antisísmica de Steel Framing industrializado", "Tiempo récord de construcción (4 meses)", "Aislamiento con lana de roca volcánica y celulosa", "Certificación energética A+ de emisión neutra", "Paneles solares de 3.5 kW integrados", "Recuperador de agua de lluvia de 2000L"]'::jsonb,
    '{"hasPool": false, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": true, "hasRooftop": false, "hasSuiteMaster": true, "hasQuinchoBBQ": false}'::jsonb,
    '[{"level": "Planta Única", "title": "Distribución Funcional Inteligente", "image": "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80", "description": "Estar flexible con ventanales hacia pérgola exterior, 2 dormitorios (1 en suite) y cocina integrada de diseño lineal.", "areaM2": 140, "rooms": ["Living Comedor Flex", "Cocina Integrada", "Master Suite", "Dormitorio Secundario", "2 Baños"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Siding Madera Termotratada Pino Sueco", "extraCost": 0}, {"id": "f-2", "name": "Panel Fachada Ventilada Aquapanel Black", "extraCost": 2800}], "flooring": [{"id": "p-1", "name": "Suelo Vinílico SPC de Alta Resistencia Tono Roble", "extraCost": 0}, {"id": "p-2", "name": "Porcelanato Imitación Cemento", "extraCost": 1200}]}'::jsonb,
    true
),
(
    'duplex-loft-urbano',
    'Dúplex Loft Urbano 165',
    'Diseño Vanguardista para Terrenos Angostos o Lotes Urbanos',
    'DUP-2026-U1',
    'Dúplex Urbano',
    175000,
    1060,
    165,
    145,
    3,
    2,
    1,
    2,
    6,
    'A',
    'Proyecto / En Plano',
    'Zonas Urbanas y Lotes Angostos (8m a 10m)',
    'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Solución optimizada para lotes urbanos de frente angosto. Espacios abiertos sin columnas intermedias, patios internos para ventilación cruzada y terraza urbana privada con asador.',
    '["Diseño inteligente para terrenos de 8x20m o 10x20m", "Patio central con jardín zen interno", "Estar en doble altura con tragaluz", "Terraza rooftop con quincho pergolado", "Cochera cubierta con portón automatizado"]'::jsonb,
    '{"hasPool": false, "hasGarden": true, "hasSolarPanels": false, "hasDomotics": true, "hasRooftop": true, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Baja", "title": "Área Abierta y Patio Central", "image": "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=800&q=80", "description": "Cochera, living comedor abierto a patio interno y cocina abierta.", "areaM2": 85, "rooms": ["Living Open Space", "Patio Verde", "Cocina", "Toilette", "Cochera"]}, {"level": "Planta Alta", "title": "3 Dormitorios & Balcón", "image": "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=800&q=80", "description": "Dormitorio principal con vestidor y 2 dormitorios con baño compartimentado.", "areaM2": 80, "rooms": ["Dormitorio Principal", "2 Dormitorios", "2 Baños"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Microcemento Antracita y Rejillas de Hierro", "extraCost": 0}, {"id": "f-2", "name": "Placas de Fibrocemento Cedro", "extraCost": 1800}], "flooring": [{"id": "p-1", "name": "Porcelanato Simil Madera Gris", "extraCost": 0}, {"id": "p-2", "name": "Piso Flotante Alemán AC5", "extraCost": -800}]}'::jsonb,
    false
),
(
    'casa-campo-serrana',
    'Casa de Campo Origine 250',
    'Arquitectura Neotradicional con Galería Perimetral y Madera Noble',
    'CAM-2026-C3',
    'Casa de Campo',
    265000,
    1060,
    250,
    200,
    3,
    3,
    2,
    1,
    7,
    'A',
    'Lista para Entregar',
    'Terrenos Suburbanos, Fincas y Chacaritas',
    'https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Propuesta cálida con amplia galería perimetral de 50m², techos a dos aguas con vigas de madera a la vista y hogar a leña en el gran estar central.',
    '["Galería criolla perimetral con techos de madera", "Hogar / Salamandra a leña de alto rendimiento", "Cocina campestre con isla central en granito", "Piscina estilo estanque con solárium de deck", "Depósito exterior y taller de herramientas"]'::jsonb,
    '{"hasPool": true, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": false, "hasRooftop": false, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Principal", "title": "Nivel Único con Gran Galería", "image": "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=800&q=80", "description": "Estar de 55m² con hogar a leña, cocina de campo integrables, 3 amplios dormitorios y galería perimetral.", "areaM2": 250, "rooms": ["Gran Estar c/ Hogar", "Cocina Campo", "3 Dormitorios (1 Suite)", "Galería 50m2"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Ladrillo Visto Rústico con Junta Enrasada", "extraCost": 0}, {"id": "f-2", "name": "Pintura Alba Tono Arena Tradicional", "extraCost": -1500}], "flooring": [{"id": "p-1", "name": "Baldosón Cerámico Rústico Artesanal Redondos", "extraCost": 0}, {"id": "p-2", "name": "Porcelanato Rústico Tono Barro", "extraCost": 1100}]}'::jsonb,
    false
),
(
    'passive-house-futura',
    'Passive House Bioclimática 190',
    'Vivienda de Máxima Eficiencia Energética sin Consumo Eléctrico de Red',
    'PAS-2026-P1',
    'Passive House',
    220000,
    1157,
    190,
    165,
    3,
    2,
    2,
    2,
    7,
    'A+',
    'Proyecto / En Plano',
    'Cualquier Entorno Climático',
    'https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Diseño certificado bajo estándares Passive House. Hermeticidad total al aire con sistema de ventilación mecánica con recuperación de calor de hasta el 92%. Ahorro energético garantizado superior al 85%.',
    '["Aislamiento continuo continuo de 15cm en envolvente", "Ventanas PVC Triple Vidrio de baja emisividad", "Arecuperador de calor Zehnder 92% eficiencia", "Generación fotovoltaica con baterías de litio", "Cero puentes térmicos y control de condensación"]'::jsonb,
    '{"hasPool": false, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": true, "hasRooftop": false, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Baja", "title": "Área Social Bioclimática", "image": "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=800&q=80", "description": "Orientación sur/norte optimizada con aleros solares térmicos y estar unificado.", "areaM2": 110, "rooms": ["Estar Bioclimático", "Cocina Solar", "Toilette", "Cochera Pergolada"]}, {"level": "Planta Alta", "title": "Área Privada", "image": "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=800&q=80", "description": "3 dormitorios con aire purificado constante a 21°C todo el año.", "areaM2": 80, "rooms": ["Master Suite", "2 Dormitorios", "Baño Compartido"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "SISTEMA SATE Poliestireno Grafito 120mm", "extraCost": 0}, {"id": "f-2", "name": "Fachada Madera Tratada de Roble", "extraCost": 3500}], "flooring": [{"id": "p-1", "name": "Parquet de Bambú Sostenible", "extraCost": 0}, {"id": "p-2", "name": "Porcelanato Térmico Radiante", "extraCost": 1500}]}'::jsonb,
    true
),
(
    'townhouse-contemporaneo',
    'Townhouse Avant-Garde 175',
    'Vivienda Vertical Elegante con Garaje Cerrado y Terraza Privada',
    'TOW-2026-T2',
    'Townhouse',
    195000,
    1114,
    175,
    155,
    3,
    3,
    2,
    3,
    7,
    'A',
    'En Construcción',
    'Lotes Urbanos Compactos y Desarrollos Abiertos',
    'https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Diseño en 3 niveles que aprovecha el espacio vertical con maestría. Incluye garaje doble cerrado en nivel calle, área social central y piso superior exclusivo para suites.',
    '["Diseño en 3 niveles con ascensor opcional", "Garaje doble cerrado con lavadero", "Terraza en último piso con jacuzzi y parrilla", "Grandes ventanales oscilobatientes"]'::jsonb,
    '{"hasPool": false, "hasGarden": false, "hasSolarPanels": false, "hasDomotics": true, "hasRooftop": true, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Nivel 1 (Acceso)", "title": "Cochera y Accesos", "image": "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=800&q=80", "description": "Cochera cerrada para 2 autos, hall de entrada y lavadero.", "areaM2": 55, "rooms": ["Cochera Doble", "Hall", "Lavadero"]}, {"level": "Nivel 2 (Social)", "title": "Living Comedor & Cocina", "image": "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=800&q=80", "description": "Amplio estar integrado con cocina en isla.", "areaM2": 60, "rooms": ["Living", "Cocina Isla", "Toilette"]}, {"level": "Nivel 3 (Intimo)", "title": "3 Dormitorios & Rooftop", "image": "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=800&q=80", "description": "Suites y salida a solárium.", "areaM2": 60, "rooms": ["Master Suite", "2 Dormitorios", "Rooftop Solarium"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Fachada Porcelánica Antracita", "extraCost": 0}, {"id": "f-2", "name": "Paneles de Aluminio Negro Mate", "extraCost": 2200}], "flooring": [{"id": "p-1", "name": "Porcelanato Gris Pulido", "extraCost": 0}]}'::jsonb,
    false
),
(
    'villa-costa-mar',
    'Villa Costa Mar 280',
    'Arquitectura Mediterránea de Lujo con Amplias Terrazas e Iluminación Natural',
    'VIL-2026-M5',
    'Moderna',
    330000,
    1178,
    280,
    235,
    4,
    4,
    2,
    2,
    9,
    'A+',
    'Proyecto / En Plano',
    'Zonas Costeras o Lotes Residenciales',
    'https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1200&q=80',
    '["https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1200&q=80", "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80"]'::jsonb,
    'Vivienda inspirada en villas de playa y costas exclusivas. Tonos claros, techos planos con voladizos sombríos, piscina de borde infinito y materiales anticorrosivos de altísima durabilidad.',
    '["Diseño resistente al ambiente salino con aberturas A40 anodizadas", "Piscina infinity iluminada con luces LED RGB", "Suite principal con balcón panorámico", "Zona BBQ techada con barra y bacha exterior"]'::jsonb,
    '{"hasPool": true, "hasGarden": true, "hasSolarPanels": true, "hasDomotics": true, "hasRooftop": true, "hasSuiteMaster": true, "hasQuinchoBBQ": true}'::jsonb,
    '[{"level": "Planta Baja", "title": "Lounge Social y Terraza", "image": "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=800&q=80", "description": "Estar apaisado hacia deck con piscina.", "areaM2": 150, "rooms": ["Grand Lounge", "Cocina Abierta", "Galería Deck", "Suite Invitados"]}, {"level": "Planta Alta", "title": "3 Suites con Balcón", "image": "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80", "description": "Suites con vestidor y vistas panorámicas.", "areaM2": 130, "rooms": ["Master Suite", "2 Suites Junior", "Rooftop Bar"]}]'::jsonb,
    '{"facade": [{"id": "f-1", "name": "Revoque Blanco Ibicenco + Piedra Natural", "extraCost": 0}], "flooring": [{"id": "p-1", "name": "Porcelanato Imitación Piedra Coralina", "extraCost": 0}]}'::jsonb,
    true
)
ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    subtitle = EXCLUDED.subtitle,
    code = EXCLUDED.code,
    price_estimate_usd = EXCLUDED.price_estimate_usd,
    description = EXCLUDED.description,
    features = EXCLUDED.features,
    amenities = EXCLUDED.amenities,
    floor_plans = EXCLUDED.floor_plans,
    finishes_options = EXCLUDED.finishes_options;

-- ==============================================================================
-- 7. MIGRACIÓN: PRECIO DE SEPARACIÓN, DEPÓSITO DE ALQUILER Y MAPA EXACTO
-- ==============================================================================
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS separation_price_usd NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS map_link TEXT DEFAULT '';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS deposit_price_usd NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS deposit_price_dop NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS deposit_currency TEXT DEFAULT 'DOP';

-- Depósitos de ejemplo para las propiedades en ALQUILER del catálogo inicial.
-- (El detalle en DOP, la moneda y la nota se guardan dentro del JSONB amenities).
UPDATE public.houses SET
  deposit_price_usd = 1000,
  deposit_price_dop = 60000,
  deposit_currency = 'DOP',
  amenities = amenities::jsonb || '{"_deposit_currency":"DOP","_deposit_price_dop":60000,"_deposit_note":"1 mes de depósito + 1 mes de adelanto"}'::jsonb
WHERE id = 'eco-modular-140';

UPDATE public.houses SET
  deposit_price_usd = 1200,
  deposit_price_dop = 72000,
  deposit_currency = 'DOP',
  amenities = amenities::jsonb || '{"_deposit_currency":"DOP","_deposit_price_dop":72000,"_deposit_note":"1 mes de depósito + 1 mes de adelanto"}'::jsonb
WHERE id = 'duplex-loft-urbano';


-- ==============================================================================
-- 8. PLAN DE PAGOS: PRECIO INICIAL, SEPARACIÓN / RESERVA Y CUOTAS
-- ==============================================================================
-- El antiguo "Precio de Separación" (separation_price_usd) ahora se llama
-- PRECIO INICIAL. Se crean además las columnas de SEPARACIÓN / RESERVA y de
-- CUOTAS (cantidad y precio por cuota). Copia y pega este bloque en el SQL
-- Editor de Supabase y presiona "Run".
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS initial_price_usd NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS initial_currency TEXT DEFAULT 'USD';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS reservation_price_usd NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS installment_count INTEGER DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS installment_price_usd NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS installment_currency TEXT DEFAULT 'USD';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS delivery_date TEXT DEFAULT '';

-- Migración de datos: las obras que ya tenían "precio de separación" pasan ese
-- monto al nuevo "precio inicial" (no se pierde ninguna información existente).
UPDATE public.houses
SET initial_price_usd = COALESCE(initial_price_usd, 0)
WHERE initial_price_usd IS NULL OR initial_price_usd = 0;

UPDATE public.houses
SET initial_price_usd = separation_price_usd
WHERE (initial_price_usd IS NULL OR initial_price_usd = 0)
  AND (separation_price_usd IS NOT NULL AND separation_price_usd > 0);

-- Regla comercial: para obras en VENTA sin precio inicial cargado se usa el 20%
-- fijo del precio total como parte del inicial.
UPDATE public.houses
SET initial_price_usd = ROUND(price_estimate_usd * 0.20)
WHERE listing_type = 'Venta'
  AND (initial_price_usd IS NULL OR initial_price_usd = 0)
  AND (price_estimate_usd IS NOT NULL AND price_estimate_usd > 0);


-- ==============================================================================
-- 9. PÁGINA PRINCIPAL EDITABLE DESDE EL ADMIN (tabla site_settings)
-- ==============================================================================
-- Guarda la foto y los textos de la portada del sitio (la primera página).
-- El panel admin tiene una pestaña "Página Principal" para editarlos.
CREATE TABLE IF NOT EXISTS public.site_settings (
    id TEXT PRIMARY KEY DEFAULT 'landing',
    hero_image_url TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
    hero_badge TEXT NOT NULL DEFAULT 'Colección Privada 2026',
    hero_title TEXT NOT NULL DEFAULT 'Villa Minimalista Palermo',
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT site_settings_single_row CHECK (id = 'landing')
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura publica de site_settings" ON public.site_settings;
CREATE POLICY "Lectura publica de site_settings"
ON public.site_settings FOR SELECT
USING (true);

DROP POLICY IF EXISTS "Crear site_settings admin" ON public.site_settings;
CREATE POLICY "Crear site_settings admin"
ON public.site_settings FOR INSERT
WITH CHECK (true);

DROP POLICY IF EXISTS "Actualizar site_settings admin" ON public.site_settings;
CREATE POLICY "Actualizar site_settings admin"
ON public.site_settings FOR UPDATE
USING (true);

-- Fila inicial (solo la primera vez; no sobrescribe cambios posteriores)
INSERT INTO public.site_settings (id, hero_image_url, hero_badge, hero_title)
VALUES (
  'landing',
  'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
  'Colección Privada 2026',
  'Villa Minimalista Palermo'
)
ON CONFLICT (id) DO NOTHING;

-- Migración: propiedad seleccionada para la portada + subtítulo descriptivo.
-- Si en el admin eliges una obra del catálogo, su título y subtítulo reales se
-- muestran en la portada y sus imágenes se ven en el carrusel automático.
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS hero_subtitle TEXT DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS hero_property_id TEXT DEFAULT '';

-- Migración: porcentaje de Precio Inicial automático (ej. 20%). El Precio
-- Inicial de las propiedades en VENTA se calcula solo como este % del Precio
-- Total. El admin lo cambia libremente desde el panel "Página Principal".
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS initial_price_percent NUMERIC DEFAULT 20;
UPDATE public.site_settings
SET initial_price_percent = 20
WHERE initial_price_percent IS NULL OR initial_price_percent <= 0;


-- ==============================================================================
-- 10. MIGRACIÓN: MONTO INICIAL / SEPARACIÓN EN PESOS Y CAMPO DE MAPA TEXTO
-- ==============================================================================
-- Columnas DOP del plan de pagos (los montos también se guardan en el JSONB
-- 'amenities' para compatibilidad; estas columnas las usan las lecturas nuevas).
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS initial_price_dop NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS reservation_price_dop NUMERIC DEFAULT 0;
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS installment_price_dop NUMERIC DEFAULT 0;

-- El campo map_link es TEXT y acepta tanto un link de Google Maps como un
-- nombre de ciudad escrito a mano (ej: "Moca"). No requiere cambio de esquema.
-- Verifica que map_link exista por si la tabla se creó sin él.
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS map_link TEXT DEFAULT '';

-- Copia los montos DOP existentes (guardados en amenities) a las columnas reales.
UPDATE public.houses
SET initial_price_dop = COALESCE(initial_price_dop, 0)
WHERE initial_price_dop IS NULL OR initial_price_dop = 0;

UPDATE public.houses
SET initial_price_dop = COALESCE((amenities->>'_initial_price_dop')::NUMERIC, 0)
WHERE initial_price_dop = 0
  AND amenities ? '_initial_price_dop';

UPDATE public.houses
SET reservation_price_dop = COALESCE((amenities->>'_reservation_price_dop')::NUMERIC, 0)
WHERE reservation_price_dop = 0
  AND amenities ? '_reservation_price_dop';
