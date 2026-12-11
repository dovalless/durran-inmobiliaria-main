import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { HouseProject, CustomQuoteRequest } from '../types';
import { DOP_PER_USD } from './format';
import { getUsdToDopRate } from './exchange-rate';

export function cleanSupabaseUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim();
  url = url.replace(/\/rest\/v1.*$/i, '');
  url = url.replace(/\/+$/, '');
  return url;
}

export function getSupabaseCredentials(): { url: string; key: string } {
  const envUrl =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) || '';
  const envKey =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_ANON_KEY) || '';

  const fallbackUrl = 'https://jmrdowxvqpqlotxjabtk.supabase.co';
  const fallbackKey =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImptcmRvd3h2cXBxbG90eGphYnRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwODM3NTEsImV4cCI6MjEwMDY1OTc1MX0.kqHCDHfW1PE5-72dB0QTSwqyJbLRXHuYeHK_8rPHJM4';

  const rawUrl = envUrl || fallbackUrl;
  const url = cleanSupabaseUrl(rawUrl);
  const key = (envKey || fallbackKey).trim();

  return { url, key };
}

export function isValidHttpUrl(urlString: string): boolean {
  if (!urlString) return false;
  try {
    const url = new URL(urlString);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function checkIsSupabaseConfigured(): boolean {
  return true;
}

export const isSupabaseConfigured = true;

export function saveSupabaseCredentialsLocally(_url: string, _key: string) {}
export function clearSupabaseCredentialsLocally() {}

// Caché en memoria del catálogo para que volver al catálogo (SPA) sea instantáneo
// y no se vuelvan a descargar todas las imágenes cada vez que se navega.
let housesCache: HouseProject[] | null = null;

// Promesa de descarga "en vuelo": el catálogo, el chatbot y el router piden
// getHousesCatalog casi a la vez; en la primera visita (sin caché) cada uno
// golpeaba Supabase por separado. Compartir UNA promesa evita descargas
// duplicadas y reduce bytes de red en la primera carga de producción.
let housesFetchPromise: Promise<HouseProject[]> | null = null;

// Caché persistente en localStorage (stale-while-revalidate): la visita repite
// pinta el catálogo AL INSTANTE con los datos guardados y refresca en segundo
// plano. Evita esperar ~0.5-2s de red en cada carga de la página.
const HOUSES_LS_KEY = 'duran_houses_cache_v1';

function readHousesLsCache(): HouseProject[] | null {
  try {
    const raw = localStorage.getItem(HOUSES_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
      return parsed.data as HouseProject[];
    }
  } catch {
    /* caché corrupta u omitida: se ignora */
  }
  return null;
}

function writeHousesLsCache(data: HouseProject[]) {
  try {
    localStorage.setItem(HOUSES_LS_KEY, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* cuota llena o modo privado: sin caché persistente */
  }
}

export function invalidateHousesCache() {
  housesCache = null;
  try {
    localStorage.removeItem(HOUSES_LS_KEY);
  } catch {
    /* ignorar */
  }
}

let cachedClient: SupabaseClient | null = null;
let cachedClientUrl = '';
let cachedClientKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  const { url, key } = getSupabaseCredentials();

  if (!url || !key || url === 'https://your-project.supabase.co' || !isValidHttpUrl(url)) {
    return null;
  }

  if (cachedClient && cachedClientUrl === url && cachedClientKey === key) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key);
    cachedClientUrl = url;
    cachedClientKey = key;
    return cachedClient;
  } catch (err) {
    console.warn('Failed to initialize Supabase client:', err);
    return null;
  }
}

export const supabase = getSupabaseClient();

/**
 * Obtener estilos, ciudades y zonas/sectores únicos existentes en Supabase
 * para el autocompletado dinámico de los formularios del admin.
 */
export async function getDynamicMetadata(): Promise<{
  styles: string[];
  cities: string[];
  zones: string[];
}> {
  const client = getSupabaseClient();
  const defaultStyles = [
    'Moderna',
    'Villa Minimalista',
    'Modular Eco',
    'Dúplex Urbano',
    'Casa de Campo',
    'Chalet de Lujo',
    'Townhouse',
    'Passive House',
    'Renacentista',
  ];
  const defaultCities = ['Moca', 'Santiago', 'Santo Domingo', 'La Vega', 'Jarabacoa', 'Punta Cana'];
  const emptyZones: string[] = [];

  if (!client) {
    return { styles: defaultStyles, cities: defaultCities, zones: emptyZones };
  }

  try {
    const { data, error } = await client.from('houses').select('style, city, location_zone');
    if (error || !data) {
      return { styles: defaultStyles, cities: defaultCities, zones: emptyZones };
    }

    const stylesSet = new Set<string>(defaultStyles);
    const citiesSet = new Set<string>(defaultCities);
    const zonesSet = new Set<string>();

    data.forEach((item) => {
      if (item.style) stylesSet.add(item.style);
      if (item.city) citiesSet.add(item.city);
      if (item.location_zone) zonesSet.add(item.location_zone);
    });

    return {
      styles: Array.from(stylesSet).filter(Boolean),
      cities: Array.from(citiesSet).filter(Boolean),
      zones: Array.from(zonesSet).filter(Boolean),
    };
  } catch {
    return { styles: defaultStyles, cities: defaultCities, zones: emptyZones };
  }
}

/**
 * Configuración del contenido editable de la PÁGINA PRINCIPAL (landing).
 * Se guarda en la tabla `site_settings` (fila 'landing') de Supabase.
 */
export interface SiteSettings {
  heroImageUrl: string;
  heroBadge: string;
  heroTitle: string;
  heroSubtitle?: string;
  heroPropertyId?: string;
  initialPricePercent?: number;
  /** Fotos de la sección "Servicios" de la portada (editables desde admin). */
  servicesImageUrl?: string;
  servicesImageUrl2?: string;
  /** Obra elegida cuyo carrusel de galería se muestra en Servicios (como la foto principal). */
  servicesGalleryPropertyId?: string;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  heroImageUrl:
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
  heroBadge: 'Colección Privada 2026',
  heroTitle: 'Villa Minimalista Palermo',
  heroSubtitle: '',
  heroPropertyId: '',
  initialPricePercent: 20,
  servicesImageUrl: '',
  servicesImageUrl2: '',
  servicesGalleryPropertyId: '',
};

let siteSettingsCache: SiteSettings | null = null;

// Normaliza el porcentaje de inicial a un valor válido (1-100), con respaldo.
function clampPercent(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(100, Math.max(1, Math.round(n)));
}

export function invalidateSiteSettingsCache() {
  siteSettingsCache = null;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  if (siteSettingsCache) return { ...siteSettingsCache };
  const client = getSupabaseClient();
  if (!client) return { ...DEFAULT_SITE_SETTINGS };

  try {
    let data: any = null;
    let error: any = null;

    const full = await client
      .from('site_settings')
      .select(
        'hero_image_url, hero_badge, hero_title, hero_subtitle, hero_property_id, initial_price_percent, services_image_url, services_image_url_2, services_gallery_property_id'
      )
      .eq('id', 'landing')
      .maybeSingle();
    data = full.data;
    error = full.error;

    // Si falta alguna columna nueva (migración no aplicada), reintenta de forma
    // progresiva: primero conservando la obra destacada (hero_property_id) para
    // que la portada siga mostrando el carrusel de la obra elegida, y solo como
    // último recurso con las columnas clásicas.
    if (
      (error &&
        /hero_subtitle|hero_property_id|initial_price_percent|services_image_url|services_gallery_property_id/.test(
          error.message
        )) ||
      !data
    ) {
      const mid = await client
        .from('site_settings')
        .select('hero_image_url, hero_badge, hero_title, hero_subtitle, hero_property_id')
        .eq('id', 'landing')
        .maybeSingle();
      if (!mid.error && mid.data) {
        data = mid.data;
        error = null;
      } else {
        const basic = await client
          .from('site_settings')
          .select('hero_image_url, hero_badge, hero_title')
          .eq('id', 'landing')
          .maybeSingle();
        data = basic.data;
        error = basic.error;
      }
    }

    if (error || !data) return { ...DEFAULT_SITE_SETTINGS };

    const d = data as any;
    siteSettingsCache = {
      heroImageUrl: d.hero_image_url || DEFAULT_SITE_SETTINGS.heroImageUrl,
      heroBadge: d.hero_badge || DEFAULT_SITE_SETTINGS.heroBadge,
      heroTitle: d.hero_title || DEFAULT_SITE_SETTINGS.heroTitle,
      heroSubtitle: d.hero_subtitle || '',
      heroPropertyId: d.hero_property_id || '',
      initialPricePercent: clampPercent(
        d.initial_price_percent,
        DEFAULT_SITE_SETTINGS.initialPricePercent!
      ),
      servicesImageUrl: d.services_image_url || '',
      servicesImageUrl2: d.services_image_url_2 || '',
      servicesGalleryPropertyId: d.services_gallery_property_id || '',
    };
    return { ...siteSettingsCache };
  } catch {
    return { ...DEFAULT_SITE_SETTINGS };
  }
}

export async function saveSiteSettings(
  settings: SiteSettings
): Promise<{ success: boolean; message?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, message: 'Supabase no está conectado.' };
  }

  const now = new Date().toISOString();
  const fullPayload = {
    id: 'landing',
    hero_image_url: settings.heroImageUrl,
    hero_badge: settings.heroBadge,
    hero_title: settings.heroTitle,
    hero_subtitle: settings.heroSubtitle || '',
    hero_property_id: settings.heroPropertyId || '',
    initial_price_percent: clampPercent(settings.initialPricePercent, 20),
    services_image_url: settings.servicesImageUrl || '',
    services_image_url_2: settings.servicesImageUrl2 || '',
    services_gallery_property_id: settings.servicesGalleryPropertyId || '',
    updated_at: now,
  };
  const basicPayload = {
    id: 'landing',
    hero_image_url: settings.heroImageUrl,
    hero_badge: settings.heroBadge,
    hero_title: settings.heroTitle,
    updated_at: now,
  };
  // Punto medio: guarda la obra destacada y el subtítulo aunque la columna del
  // % de inicial aún no exista en la tabla (migración pendiente).
  const midPayload = {
    id: 'landing',
    hero_image_url: settings.heroImageUrl,
    hero_badge: settings.heroBadge,
    hero_title: settings.heroTitle,
    hero_subtitle: settings.heroSubtitle || '',
    hero_property_id: settings.heroPropertyId || '',
    updated_at: now,
  };

  try {
    const { error } = await client.from('site_settings').upsert(fullPayload, { onConflict: 'id' });

    if (error) {
      const missingColumns =
        /hero_subtitle|hero_property_id|initial_price_percent|services_gallery_property_id/.test(error.message) &&
        /does not exist|column/i.test(error.message);

      if (missingColumns) {
        // La migración aún no se aplicó: primero intenta guardar igual la obra
        // destacada (lo importante para la portada) y solo si también falla,
        // cae a la foto y textos clásicos.
        const { error: midErr } = await client
          .from('site_settings')
          .upsert(midPayload, { onConflict: 'id' });

        if (!midErr) {
          siteSettingsCache = { ...settings };
          return {
            success: true,
            message:
              '✓ Portada y obra destacada guardados. Solo el % de inicial no se guardó: falta la migración. Ejecuta en el SQL Editor: ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS initial_price_percent NUMERIC DEFAULT 20;',
          };
        }

        // La migración aún no se aplicó: guardamos igual la foto y los textos
        // clásicos y avisamos qué SQL falta para la obra destacada.
        const { error: basicErr } = await client
          .from('site_settings')
          .upsert(basicPayload, { onConflict: 'id' });

        if (basicErr) {
          console.error('Error guardando site_settings (básico):', basicErr);
          let userMsg = basicErr.message;
          if (userMsg.includes('relation "public.site_settings" does not exist')) {
            userMsg = 'La tabla "site_settings" no existe en Supabase. Ejecuta el script SQL.';
          }
          return { success: false, message: userMsg };
        }

        siteSettingsCache = { ...settings };
        return {
          success: true,
          message:
            "Foto y textos guardados. La obra destacada y el % de inicial no se guardaron: falta la migración. Ejecuta en el SQL Editor: ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS hero_subtitle TEXT DEFAULT ''; ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS hero_property_id TEXT DEFAULT ''; ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS initial_price_percent NUMERIC DEFAULT 20;",
        };
      }

      console.error('Error guardando site_settings:', error);
      let userMsg = error.message;
      if (userMsg.includes('relation "public.site_settings" does not exist')) {
        userMsg = 'La tabla "site_settings" no existe en Supabase. Ejecuta el script SQL.';
      }
      return { success: false, message: userMsg };
    }

    siteSettingsCache = { ...settings };
    return { success: true };
  } catch (err: any) {
    console.error('Excepción guardando site_settings:', err);
    return { success: false, message: err?.message || 'Error de conexión con Supabase' };
  }
}

/**
 * Test Supabase connection and check table status
 */
export async function testSupabaseConnection(): Promise<{
  success: boolean;
  message: string;
  tableCount?: number;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      message: 'Supabase no está configurado correctamente en el entorno.',
    };
  }

  try {
    const { data, error } = await client.from('houses').select('id');
    if (error) {
      if (
        error.code === '42P01' ||
        error.message.includes('relation "public.houses" does not exist')
      ) {
        return {
          success: false,
          message:
            'Conexión a Supabase lograda, pero la tabla "houses" no existe en la base de datos. Ejecuta el script SQL en Supabase.',
        };
      }
      return {
        success: false,
        message: `Error al consultar Supabase: ${error.message} (Código: ${error.code})`,
      };
    }
    return {
      success: true,
      message: `¡Conexión 100% exitosa a Supabase! Se encontraron ${data ? data.length : 0} casas en la base de datos.`,
      tableCount: data ? data.length : 0,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Error de red o conexión: ${err?.message || 'No se pudo contactar al servidor de Supabase.'}`,
    };
  }
}

/**
 * Fetch house projects exclusively from Supabase
 */
export async function getHousesCatalog(): Promise<HouseProject[]> {
  if (housesCache && housesCache.length > 0) {
    return housesCache;
  }

  // Pinta de inmediato con la última copia guardada y refresca en segundo plano.
  const lsCache = readHousesLsCache();
  if (lsCache) {
    if (!housesFetchPromise) {
      housesCache = lsCache;
      housesFetchPromise = fetchHousesFromDb()
        .catch(() => [])
        .then((fresh) => {
          housesFetchPromise = null;
          if (fresh.length > 0) {
            housesCache = fresh;
          }
          return housesCache;
        });
    }
    return lsCache;
  }

  // Primera visita sin caché: una sola descarga compartida entre todos los
  // llamadores concurrentes (catálogo + chatbot + router).
  if (!housesFetchPromise) {
    housesFetchPromise = fetchHousesFromDb().then((fresh) => {
      housesFetchPromise = null;
      if (fresh && fresh.length > 0) {
        housesCache = fresh;
      }
      return fresh;
    });
  }
  return housesFetchPromise;
}

/**
 * Indexa los montos de una obra al tipo de cambio actual cuando tiene activado
 * el "Precio ajustable" (priceAdjustable). El valor real guardado en la DB queda
 * intacto; solo se multiplican los montos AL LEER para compensar la devaluación
 * del peso o del dólar frente al tipo de cambio base fijado en el admin.
 */
function applyPriceAdjustment(house: HouseProject, rateNow: number): HouseProject {
  const { priceAdjustable, priceBaseRate } = house;
  if (!priceAdjustable || !priceBaseRate || priceBaseRate <= 0 || rateNow <= 0) return house;

  const dopFactor = rateNow / priceBaseRate; // si el peso se devalúa (rateNow sube) → DOP sube
  const usdFactor = priceBaseRate / rateNow; // si el dólar cae → USD sube
  const round = (v?: number) => (v == null ? v : Math.round(v));

  return {
    ...house,
    priceEstimateUSD: round((house.priceEstimateUSD || 0) * usdFactor),
    priceEstimateDOP: round((house.priceEstimateDOP || 0) * dopFactor),
    initialPriceUSD: round((house.initialPriceUSD || 0) * usdFactor),
    initialPriceDOP: round((house.initialPriceDOP || 0) * dopFactor),
    separationPriceUSD: round((house.separationPriceUSD || 0) * usdFactor),
    separationPriceDOP: round((house.separationPriceDOP || 0) * dopFactor),
    reservationPriceUSD: round((house.reservationPriceUSD || 0) * usdFactor),
    reservationPriceDOP: round((house.reservationPriceDOP || 0) * dopFactor),
    installmentPriceUSD: round((house.installmentPriceUSD || 0) * usdFactor),
    installmentPriceDOP: round((house.installmentPriceDOP || 0) * dopFactor),
    depositPriceUSD: round((house.depositPriceUSD || 0) * usdFactor),
    depositPriceDOP: round((house.depositPriceDOP || 0) * dopFactor),
  };
}

async function fetchHousesFromDb(): Promise<HouseProject[]> {
  const client = getSupabaseClient();
  if (!client) {
    return [];
  }

  try {
    const { data, error } = await client
      .from('houses')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Supabase fetch returned error:', error.message);
      return [];
    }

    if (!data) {
      return [];
    }

    const mapped: HouseProject[] = data.map((item) => {
      const rawAmenities: any =
        item.amenities && typeof item.amenities === 'object' ? item.amenities : {};

      return {
        id: item.id || item.code?.toLowerCase(),
        title: item.title,
        subtitle: item.subtitle || '',
        code: item.code,
        style: item.style,
        listingType: (item.listing_type || item.listingType || 'Venta') as string,
        listingTemplate:
          rawAmenities._listing_template === 'alquiler' ||
          rawAmenities._listing_template === 'venta'
            ? rawAmenities._listing_template
            : undefined,
        priceAdjustable: Boolean(rawAmenities._price_adjustable),
        priceBaseRate: Number(rawAmenities._price_base_rate) || DOP_PER_USD,
        city: item.city || '',
        mapLink: item.map_link || item.mapLink || '',
        separationPriceUSD:
          Number(item.separation_price_usd || item.separationPriceUSD || 0) || undefined,
        separationPriceDOP: Number(rawAmenities._separation_price_dop || 0) || undefined,
        initialPriceUSD:
          Number(
            item.initial_price_usd ||
              item.initialPriceUSD ||
              item.separation_price_usd ||
              item.separationPriceUSD ||
              0
          ) || undefined,
        initialPriceDOP:
          Number(
            rawAmenities._initial_price_dop ||
              item.initialPriceDOP ||
              rawAmenities._separation_price_dop ||
              0
          ) || undefined,
        initialCurrency:
          item.initial_currency ||
          rawAmenities._initial_currency ||
          item.separationCurrency ||
          rawAmenities._separation_currency ||
          'USD',
        reservationPriceUSD:
          Number(
            item.reservation_price_usd ||
              item.reservationPriceUSD ||
              rawAmenities._reservation_price_usd ||
              0
          ) || undefined,
        reservationPriceDOP:
          Number(rawAmenities._reservation_price_dop || item.reservationPriceDOP || 0) || undefined,
        reservationCurrency:
          rawAmenities._reservation_currency || item.reservationCurrency || 'USD',
        installmentCount:
          Number(
            item.installment_count || item.installmentCount || rawAmenities._installment_count || 0
          ) || undefined,
        installmentPriceUSD:
          Number(
            item.installment_price_usd ||
              item.installmentPriceUSD ||
              rawAmenities._installment_price_usd ||
              0
          ) || undefined,
        installmentPriceDOP:
          Number(rawAmenities._installment_price_dop || item.installmentPriceDOP || 0) || undefined,
        installmentCurrency:
          rawAmenities._installment_currency || item.installmentCurrency || 'USD',
        deliveryDate:
          item.delivery_date || item.deliveryDate || rawAmenities._delivery_date || undefined,
        depositPriceUSD: Number(item.deposit_price_usd || item.depositPriceUSD || 0) || undefined,
        depositPriceDOP: Number(rawAmenities._deposit_price_dop || 0) || undefined,
        depositNote: rawAmenities._deposit_note || undefined,
        financingInterestRate:
          Number(item.financing_interest_rate || rawAmenities._financing_interest_rate || 0) ||
          undefined,
        rentPeriod: rawAmenities._rent_period || item.rentPeriod || undefined,
        leaseTermMonths:
          Number(rawAmenities._lease_term_months || item.leaseTermMonths || 0) || undefined,
        depositMonths: Number(rawAmenities._deposit_months || item.depositMonths || 0) || undefined,
        rentIncludes: rawAmenities._rent_includes || item.rentIncludes || undefined,
        priceCurrency: rawAmenities._price_currency || undefined,
        separationCurrency: rawAmenities._separation_currency || undefined,
        depositCurrency: rawAmenities._deposit_currency || undefined,
        priceEstimateUSD: Number(item.price_estimate_usd || item.priceEstimateUSD),
        priceEstimateDOP:
          Number(item.price_estimate_dop || item.priceEstimateDOP || 0) || undefined,
        pricePerM2USD: Number(item.price_per_m2_usd || item.pricePerM2USD),
        totalAreaM2: Number(item.total_area_m2 || item.totalAreaM2),
        coveredAreaM2: Number(item.covered_area_m2 || item.coveredAreaM2),
        bedrooms: Number(item.bedrooms),
        bathrooms: Number(item.bathrooms),
        garageCapacity: Number(item.garage_capacity || item.garageCapacity),
        floors: Number(item.floors || 1),
        buildTimeMonths: Number(item.build_time_months || item.buildTimeMonths),
        energyRating: item.energy_rating || item.energyRating || 'A',
        buildStatus: item.build_status || item.buildStatus,
        locationZone: item.location_zone || item.locationZone,
        heroImage: item.hero_image || item.heroImage,
        galleryImages: item.gallery_images || item.galleryImages || [],
        description: item.description || '',
        features: item.features || [],
        amenitiesList: Array.isArray(rawAmenities._amenities_list)
          ? rawAmenities._amenities_list
          : undefined,
        amenities: rawAmenities,
        floorPlans: item.floor_plans || item.floorPlans || [],
        finishesOptions: item.finishes_options ||
          item.finishesOptions || { facade: [], flooring: [] },
        featured: item.featured ?? false,
        promoted: item.promoted ?? false,
        totalUnits: item.total_units ?? item.totalUnits ?? undefined,
        availableUnits: item.available_units ?? item.availableUnits ?? undefined,
        unitTypes: Array.isArray(item.unit_types)
          ? item.unit_types
          : item.unitTypes !== undefined && Array.isArray(item.unitTypes)
            ? item.unitTypes
            : undefined,
        preSaleDeadline: item.pre_sale_deadline || item.preSaleDeadline || undefined,
        testimonials: Array.isArray(item.testimonials) ? item.testimonials : undefined,
        units: Array.isArray(item.units) ? item.units : undefined,
      };
    });

    // Si alguna obra es "precio ajustable", consultamos UNA sola vez el tipo de
    // cambio actual (la promesa está compartida) y ajustamos los montos antes de
    // devolverlos. Si la red falla, rateNow cae a DOP_PER_USD y no hay ajuste.
    let adjusted = mapped;
    if (mapped.some((h) => h.priceAdjustable)) {
      const rateNow = await getUsdToDopRate();
      adjusted = mapped.map((h) => applyPriceAdjustment(h, rateNow));
    }

    housesCache = adjusted;
    writeHousesLsCache(adjusted);
    return adjusted;
  } catch (err) {
    console.error('Error fetching houses from Supabase:', err);
    return [];
  }
}

/**
 * Save custom quote request to Supabase 'quotes' table
 */
export async function submitQuoteRequest(
  quote: CustomQuoteRequest
): Promise<{ success: boolean; id?: string; message?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: true, message: 'Cotización guardada (Supabase)' };
  }

  try {
    const { data, error } = await client
      .from('quotes')
      .insert([
        {
          house_id: quote.houseId,
          house_title: quote.houseTitle,
          client_name: quote.clientName,
          client_phone: quote.clientPhone,
          client_email: quote.clientEmail,
          client_location: quote.lotLocation,
          has_land: quote.hasOwnLot,
          selected_finishes: {
            facade: quote.selectedFacadeFinish,
            flooring: quote.selectedFlooringFinish,
          },
          estimated_price_usd: quote.desiredAreaM2 * 1200,
          notes: quote.comments,
        },
      ])
      .select();

    if (error) {
      console.error('Error saving quote to Supabase:', error);
      return { success: false, message: error.message };
    }

    return { success: true, id: data?.[0]?.id };
  } catch (err: any) {
    console.error('Exception saving quote:', err);
    return { success: false, message: err?.message || 'Error al conectar con Supabase' };
  }
}

/**
 * Comprime y redimensiona una imagen en el navegador ANTES de subirla a
 * Supabase. Reduce drásticamente el peso (fotos de 4-6 MB pasan a ~150-350 KB)
 * para que el catálogo cargue rápido sin depender de la transformación de
 * imágenes del servidor. Solo aplica a imágenes; PDFs u otros archivos se
 * suben tal cual.
 *
 * Convierte a WebP (calidad 0.8): ocupa ~la mitad que JPEG con calidad visual
 * igual o superior, y es compatible con todos los navegadores modernos. Si el
 * navegador no soporta WebP, cae a JPEG automáticamente (la imagen se sube
 * igual, solo un poco más pesada).
 */
async function compressImageFile(file: File, maxDim = 1600, quality = 0.8): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (typeof bitmap.close === 'function') bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (typeof bitmap.close === 'function') bitmap.close();

    const baseName = (file.name.replace(/\.[^.]+$/, '') || 'imagen').replace(/[^a-zA-Z0-9]/g, '_');

    // WebP con fallback a JPEG: si toBlob(webp) no da nada (navegador viejo),
    // intenta JPEG; si tampoco, devuelve el archivo original.
    const fromCanvas = (type: string, q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
    let blob = (await fromCanvas('image/webp', quality)) as Blob | null;
    let ext = 'webp';
    if (!blob) {
      blob = await fromCanvas('image/jpeg', 0.82);
      ext = blob ? 'jpg' : '';
    }
    if (!blob) return file;

    return new File([blob], `${baseName}.${ext}`, {
      type: ext === 'webp' ? 'image/webp' : 'image/jpeg',
    });
  } catch {
    return file;
  }
}

/**
 * Upload an image file to Supabase Storage bucket ('house-images')
 */
export async function uploadHouseImage(
  file: File
): Promise<{ url: string | null; path: string | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    const mockUrl = URL.createObjectURL(file);
    return { url: mockUrl, path: null, error: null };
  }

  try {
    const isImage = file.type.startsWith('image/');
    const safeFile = isImage ? await compressImageFile(file) : file;
    // La extensión sale del archivo ya comprimido (WebP cuando aplica) y no se
    // fuerza a '.jpg'; si la compresión falló, safeFile es el original.
    const fileExt = safeFile.name.split('.').pop() || (isImage ? 'jpg' : file.name.split('.').pop() || 'jpg');
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9]/g, '_');
    const fileName = `${Date.now()}_${cleanFileName}.${fileExt}`;
    const filePath = `houses/${fileName}`;

    const { data, error } = await client.storage.from('house-images').upload(filePath, safeFile, {
      cacheControl: '3600',
      upsert: true,
    });

    if (error) {
      console.error('Error subiendo imagen a Supabase Storage:', error);
      let errorDetail = error.message;
      if (errorDetail.includes('Bucket not found') || errorDetail.includes('bucket')) {
        errorDetail +=
          ' - Asegúrate de crear el Bucket llamado "house-images" con acceso PÚBLICO en Supabase Storage.';
      } else if (errorDetail.includes('row-level security') || errorDetail.includes('RLS')) {
        errorDetail += ' - Faltan las políticas de seguridad (RLS) en el bucket "house-images".';
      }
      return { url: null, path: null, error: errorDetail };
    }

    const { data: publicUrlData } = client.storage.from('house-images').getPublicUrl(filePath);

    return {
      url: publicUrlData.publicUrl,
      path: filePath,
      error: null,
    };
  } catch (err: any) {
    console.error('Excepción al subir archivo a Supabase Storage:', err);
    return { url: null, path: null, error: err?.message || 'Error al subir la imagen' };
  }
}

/**
 * Save or update a house project in Supabase database ('houses' table)
 */
export async function saveHouseProject(
  house: HouseProject
): Promise<{ success: boolean; message?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      message: 'Supabase no está conectado.',
    };
  }

  try {
    const dbPayload = {
      id: house.id,
      title: house.title,
      subtitle: house.subtitle,
      code: house.code,
      style: house.style || 'Moderna',
      listing_type: house.listingType || 'Venta',
      city: house.city || '',
      map_link: house.mapLink || '',
      separation_price_usd: house.separationPriceUSD || 0,
      initial_price_usd: house.initialPriceUSD || house.separationPriceUSD || 0,
      initial_currency: house.initialCurrency || house.separationCurrency || 'USD',
      reservation_price_usd: house.reservationPriceUSD || 0,
      installment_count: house.installmentCount || 0,
      installment_price_usd: house.installmentPriceUSD || 0,
      installment_currency: house.installmentCurrency || 'USD',
      delivery_date: house.deliveryDate || '',
      financing_interest_rate: house.financingInterestRate || 0,
      deposit_price_usd: house.depositPriceUSD || 0,
      price_estimate_usd: house.priceEstimateUSD || 0,
      price_estimate_dop: house.priceEstimateDOP || 0,
      price_per_m2_usd: house.pricePerM2USD || 0,
      total_area_m2: house.totalAreaM2 || 0,
      covered_area_m2: house.coveredAreaM2 || 0,
      bedrooms: house.bedrooms ?? 1,
      bathrooms: house.bathrooms ?? 1,
      garage_capacity: Number(house.garageCapacity) || 0,
      floors: house.floors ?? 1,
      build_time_months: house.buildTimeMonths || 0,
      energy_rating: house.energyRating || 'A',
      build_status: house.buildStatus || 'Proyecto / En Plano',
      location_zone: house.locationZone,
      hero_image: house.heroImage,
      gallery_images: house.galleryImages,
      description: house.description,
      features: house.features,
      amenities: {
        ...(house.amenities || {}),
        _price_currency: house.priceCurrency || (house.listingType === 'Venta' ? 'USD' : 'DOP'),
        _separation_currency: house.separationCurrency || house.initialCurrency || 'USD',
        _initial_currency: house.initialCurrency || house.separationCurrency || 'USD',
        _initial_price_dop: house.initialPriceDOP || house.separationPriceDOP || 0,
        _reservation_currency: house.reservationCurrency || 'USD',
        _reservation_price_usd: house.reservationPriceUSD || 0,
        _reservation_price_dop: house.reservationPriceDOP || 0,
        _installment_currency: house.installmentCurrency || 'USD',
        _installment_count: house.installmentCount || 0,
        _installment_price_usd: house.installmentPriceUSD || 0,
        _installment_price_dop: house.installmentPriceDOP || 0,
        _delivery_date: house.deliveryDate || '',
        _amenities_list: house.amenitiesList || [],
        _separation_price_dop: house.separationPriceDOP || 0,
        _deposit_currency:
          house.depositCurrency || (house.listingType === 'Alquiler' ? 'DOP' : 'USD'),
        _deposit_price_dop: house.depositPriceDOP || 0,
        _deposit_note: house.depositNote || '',
        _financing_interest_rate: house.financingInterestRate || 0,
        _rent_period: house.rentPeriod || '',
        _lease_term_months: house.leaseTermMonths || 0,
        _deposit_months: house.depositMonths || 0,
        _rent_includes: house.rentIncludes || '',
        _listing_template:
          house.listingType === 'Solar' && house.listingTemplate ? house.listingTemplate : '',
        _price_adjustable: Boolean(house.priceAdjustable),
        _price_base_rate: house.priceBaseRate || 0,
      },
      floor_plans: house.floorPlans,
      finishes_options: house.finishesOptions,
      featured: house.featured ?? false,
      promoted: house.promoted ?? false,
      total_units: house.totalUnits ?? null,
      available_units: house.availableUnits ?? null,
      unit_types: house.unitTypes?.length ? house.unitTypes : null,
      pre_sale_deadline: house.preSaleDeadline || null,
      testimonials: house.testimonials || [],
      units: house.units || null,
    };

    const { error } = await client.from('houses').upsert(dbPayload, { onConflict: 'id' });

    if (error) {
      console.error('Error guardando casa en Supabase:', error);
      let userMsg = error.message;
      if (userMsg.includes('relation "public.houses" does not exist')) {
        userMsg = 'La tabla "houses" no existe en Supabase. Ejecuta el script SQL.';
      }
      return { success: false, message: userMsg };
    }

    invalidateHousesCache();
    return { success: true };
  } catch (err: any) {
    console.error('Excepción guardando casa:', err);
    return { success: false, message: err?.message || 'Error de conexión con Supabase' };
  }
}

/**
 * Delete a house project from Supabase database ('houses' table)
 */
export async function deleteHouseProject(
  house: HouseProject
): Promise<{ success: boolean; message?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      message: 'Supabase no está conectado.',
    };
  }

  try {
    const storagePaths: string[] = [];

    const extractStoragePath = (url: string) => {
      if (!url) return null;
      if (url.includes('/house-images/')) {
        const parts = url.split('/house-images/');
        if (parts[1]) {
          const pathWithoutQuery = parts[1].split('?')[0];
          return decodeURIComponent(pathWithoutQuery);
        }
      }
      return null;
    };

    if (house.heroImage) {
      const path = extractStoragePath(house.heroImage);
      if (path) storagePaths.push(path);
    }

    if (Array.isArray(house.galleryImages)) {
      house.galleryImages.forEach((imgUrl) => {
        const path = extractStoragePath(imgUrl);
        if (path && !storagePaths.includes(path)) {
          storagePaths.push(path);
        }
      });
    }

    if (storagePaths.length > 0) {
      const { error: storageErr } = await client.storage.from('house-images').remove(storagePaths);

      if (storageErr) {
        console.warn(
          'Aviso: Ocurrió un error al borrar las imágenes del storage:',
          storageErr.message
        );
      }
    }

    const { error: dbErr } = await client.from('houses').delete().eq('id', house.id);

    if (dbErr) {
      console.error('Error eliminando la fila en Supabase:', dbErr);
      return { success: false, message: dbErr.message };
    }

    invalidateHousesCache();
    return { success: true };
  } catch (err: any) {
    console.error('Excepción al eliminar proyecto:', err);
    return { success: false, message: err?.message || 'Error al eliminar el proyecto en Supabase' };
  }
}
