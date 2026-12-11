
import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { getHousesCatalog, getSiteSettings } from './lib/supabase';
import { HouseProject, FilterState } from './types';
import { getDisplayPriceUSD, formatDisplayPrice } from './lib/format';
import { searchHouses } from './lib/search';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { FilterDrawer } from './components/FilterDrawer';
import { HouseCard } from './components/HouseCard';
import { HouseDetailModal } from './components/HouseDetailModal';
import { GeneralAdvisoryModal } from './components/GeneralAdvisoryModal';
import { Footer } from './components/Footer';
import { AiChatbot } from './components/AiChatbot';
import { SubscribeButton } from './components/SubscribeButton';
import { EmailPreviewFab } from './components/EmailPreviewFab';
import { AuthModal } from './components/AuthModal';
import {
  getCustomerSession,
  signOut as customerSignOut,
  CustomerUser,
} from './lib/customer-auth';
import { Sparkles, LayoutGrid, List, Heart, RotateCcw, AlertCircle, Loader2, Tag, KeyRound, Home, Calculator, DollarSign } from 'lucide-react';
import BlurText from './components/reactbits/BlurText';
import { preloadImageSet, heroImageUrls, CARD_IMAGE_WIDTH } from './lib/images';
import {
  fetchHouseInterestStats,
  subscribeInterestStats,
  trackInteraction,
  recordSearchEvent,
  getLocalAffinity,
} from './lib/interest';
import { handleEmailReturnAtLoad } from './lib/conversion';

// Componentes pesados cargados en diferido (no bloquean el catálogo inicial)
const CompareModal = lazy(() => import('./components/CompareModal').then(m => ({ default: m.CompareModal })));
const BudgetCalculator = lazy(() => import('./components/BudgetCalculator').then(m => ({ default: m.BudgetCalculator })));
const LoanCalculator = lazy(() => import('./components/admin/LoanCalculator').then(m => ({ default: m.LoanCalculator })));
const ConstructionProcess = lazy(() => import('./components/ConstructionProcess').then(m => ({ default: m.ConstructionProcess })));
const AdminPage = lazy(() => import('./components/AdminPage').then(m => ({ default: m.AdminPage })));
const QuoteSuccessModal = lazy(() => import('./components/QuoteSuccessModal').then(m => ({ default: m.QuoteSuccessModal })));

/* ============================================================================
   FEED POR LOTES (estilo Instagram/Facebook)
   En vez de montar TODAS las cards de golpe (cada una con su glow, sombras y
   handlers → la página se congela al llegar), se renderizan de a tandas:
   - Se pintan BATCH_SIZE cards al inicio.
   - Un IntersectionObserver detecta que te acercas al final (rootMargin
     1400px ANTES de llegar) y agrega BATCH_STEP más.
   - Cada tanda dispara el prefetch de las fotos de la SIGUIENTE tanda, así
     cuando haces scroll las imágenes ya están en caché y aparecen al instante.
   ============================================================================ */
const BATCH_SIZE = 9;   // cards visibles inicialmente
const BATCH_STEP = 6;   // cards agregadas por tanta

// En móvil reducimos la anticipación del feed y la concurrencia de descarga:
// menos ráfagas de red/decodificación = scroll fluido incluso en 4G.
const IS_MOBILE = typeof window !== 'undefined' && window.innerWidth < 768;
const SENTINEL_MARGIN = IS_MOBILE ? '700px 0px' : '1400px 0px';
const PRELOAD_CONCURRENCY = IS_MOBILE ? 2 : 4;


// Aísla cada card del catálogo: si una obra concreta fallara al renderizar,
// el resto del grid sigue mostrándose completo en vez de quedarse en blanco.
class CardErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  props: { children: React.ReactNode };
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Card render error:', error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="house-card luxury-glass h-full min-h-[380px] rounded-[21px] flex items-center justify-center text-center p-6">
          <p className="text-xs font-semibold text-slate-400">Esta obra no puede mostrarse en este momento.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

const INITIAL_FILTERS: FilterState = {
 searchTerm: '',
 style: 'Todos',
 listingType: 'Todos',
 city: 'Todas',
 zone: 'Todas',
 buildStatus: 'Todos',
 minPrice: 0,
  maxPrice: 3000000,
  minArea: 0,
  maxArea: 1000000,
 bedrooms: 'Todos',
 bathrooms: 'Todos',
 floors: 'Todos',
 energyRating: 'Todos',
 amenities: {
 hasPool: false,
 hasGarden: false,
 hasSolarPanels: false,
 hasDomotics: false,
 hasRooftop: false,
 hasQuinchoBBQ: false,
 },
};

/** Extrae el id de casa de un hash tipo "#/house/123" (los enlaces "Ver ficha"
 *  de los correos apuntan a `${baseUrl}/#/house/<id>`). Devuelve null si no hay. */
function houseIdFromHash(): string | null {
  const m = window.location.hash.match(/^#\/?house\/([^/?#]+)/i);
  return m && m[1] ? decodeURIComponent(m[1]) : null;
}

/** Convierte FilterState a un objeto simple para search_events.filters (jsonb).
 *  Se omiten los valores por defecto para no llenar la base con ruido. */
function buildTrackFilters(f: FilterState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.searchTerm.trim()) out.searchTerm = f.searchTerm.trim().slice(0, 120);
  if (f.style !== 'Todos') out.style = f.style;
  if (f.listingType !== 'Todos') out.listingType = f.listingType;
  if (f.city !== 'Todas') out.city = f.city;
  if (f.zone !== 'Todas') out.zone = f.zone;
  if (f.buildStatus !== 'Todos') out.buildStatus = f.buildStatus;
  if (f.minPrice > 0) out.minPrice = f.minPrice;
  if (f.maxPrice < 100000000) out.maxPrice = f.maxPrice;
  if (f.minArea > 0) out.minArea = f.minArea;
  if (f.maxArea < 1000000) out.maxArea = f.maxArea;
  if (f.bedrooms !== 'Todos') out.bedrooms = f.bedrooms;
  if (f.bathrooms !== 'Todos') out.bathrooms = f.bathrooms;
  if (f.floors !== 'Todos') out.floors = f.floors;
  if (f.energyRating !== 'Todos') out.energyRating = f.energyRating;
  const am = Object.entries(f.amenities).filter(([, v]) => v).map(([k]) => k);
  if (am.length) out.amenities = am;
  return out;
}

export default function CatalogApp() {
  const [houses, setHouses] = useState<HouseProject[]>([]);
  // Nivel de interés por casa (clave = house.id). Se llena con UNA query
  // agregada no bloqueante; cada card/modal lee su entrada por id.
  const [interestStats, setInterestStats] = useState<Record<string, import('./lib/interest').HouseInterestStats>>({});
  // % de inicial configurado en el panel admin (site_settings). Se usa para
  // calcular automáticamente el Precio Inicial = % × Precio Total en ventas.
  const [initialPercent, setInitialPercent] = useState(20);
  // Muestra un estado de carga amable mientras llega el catálogo desde Supabase
  // para no confundir al usuario con el mensaje de "sin resultados".
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [activeCalculator, setActiveCalculator] = useState('build');
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
 // Ref con la última lista de casas para comparar sin depender del closure.
 const housesRef = useRef(houses);
 housesRef.current = houses;

 // Marca temporal del último refresh. Se usa para que volver a la pestaña
 // (evento focus) NO dispare una descarga completa + re-precarga de imágenes
 // en cada ocasión: solo refresca si la caché lleva un rato sin actualizarse.
 const lastRefreshRef = useRef(0);
 const REFOCUS_COOLDOWN_MS = 2 * 60 * 1000;

 // Separate views: 'catalog' (landing page) vs 'admin' (separate admin page)
 const [currentView, setCurrentView] = useState<'catalog' | 'admin'>(() => {
 return window.location.hash === '#admin' ? 'admin' : 'catalog';
 });

 useEffect(() => {
 // Atribución de email → web: si esta visita vino de un correo
 // (?utm_source=email), registramos EMAIL_RETURN una vez por día.
 handleEmailReturnAtLoad();

 const handleHashChange = () => {
 if (window.location.hash === '#admin') {
 setCurrentView('admin');
 } else {
 setCurrentView('catalog');
 }
 };
 window.addEventListener('hashchange', handleHashChange);
 return () => window.removeEventListener('hashchange', handleHashChange);
 }, []);

const handleViewChange = (view: 'catalog' | 'admin') => {
  setCurrentView(view);
  window.location.hash = view === 'admin' ? '#admin' : '#/catalog';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Precarga SOLO las portadas visibles (primeras filas) en segundo plano.
  // Usa el MISMO ancho y calidad que renderizan las cards para que el
  // navegador reutilice el caché: la primera fila aparece sin esperar descarga.
  const preloadHeroes = (list: HouseProject[]) => {
    return preloadImageSet(heroImageUrls(list.slice(0, 6)), CARD_IMAGE_WIDTH, PRELOAD_CONCURRENCY);
  };

  // Fetch houses from Supabase if connected.
  // `preload` controla si además se precargan las portadas visibles: en el
  // refetch silencioso de window.focus NO re-precargamos, para no golpear la
  // red otra vez al volver a la pestaña.
  const refreshHouses = async (preload = true) => {
    const fetchedHouses = await getHousesCatalog();
    lastRefreshRef.current = Date.now();
    if (fetchedHouses && fetchedHouses.length > 0) {
      const byId = new Map<string, HouseProject>();
      fetchedHouses.forEach((h) => {
        if (h && h.id) byId.set(h.id, h);
      });
      const next = Array.from(byId.values());
      // Si no cambió nada, evitamos re-render innecesario (y salto de cards).
      const current = housesRef.current;
      const sameSet =
        current.length === next.length && current.every((h, i) => h.id === next[i].id);
      if (sameSet) {
        setCatalogLoading(false);
        return;
      }
      // Pintamos las cards de inmediato y precargamos las portadas en paralelo
      // para que el catálogo se vea al instante en vez de esperar todas las fotos.
      setHouses(next);
      setCatalogLoading(false);
      if (preload) preloadHeroes(next);
      // Nivel de interés real por casa: UNA query agregada no bloqueante.
      // Cada card/modal lee su entrada por id desde interestStats.
      fetchHouseInterestStats(next.map((h) => h.id))
        .then(setInterestStats)
        .catch(() => {});
    } else {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    refreshHouses();
    getSiteSettings().then((s) => {
      if (s.initialPricePercent && s.initialPricePercent > 0) {
        setInitialPercent(s.initialPricePercent);
      }
    });
  }, []);

  // Actualización del interés en vivo: cuando ocurre una interacción (abrir
  // ficha, contactar, cotizar, favorito) el módulo emite las stats nuevas y
  // aquí se refresca la entrada de esa casa sin recargar ni re-fetchear todo.
  useEffect(() => {
    return subscribeInterestStats((stats) => {
      setInterestStats((prev) => ({ ...prev, [stats.houseId]: stats }));
    });
  }, []);

  // Refetch the catalog when returning to the catalog view so edits made in the
  // admin (same page or another tab) show up immediately instead of stale data.
  const isFirstCatalogRender = useRef(true);
  useEffect(() => {
    if (isFirstCatalogRender.current) {
      isFirstCatalogRender.current = false;
      return;
    }
    if (currentView === 'catalog') {
      refreshHouses();
      // Re-lee la configuración global (porcentaje de inicial) por si cambió en
      // el panel admin mientras se editaba el catálogo.
      getSiteSettings().then((s) => {
        if (s.initialPricePercent && s.initialPricePercent > 0) {
          setInitialPercent(s.initialPricePercent);
        }
      });
    }
  }, [currentView]);

  useEffect(() => {
    // Refetch al volver a la pestaña SOLO si la caché lleva > cooldown sin
    // actualizarse, y sin re-precargar imágenes (evita golpes de red y saltos
    // al cambiar de pestaña en móvil/producción).
    const handleFocus = () => {
      if (Date.now() - lastRefreshRef.current > REFOCUS_COOLDOWN_MS) {
        refreshHouses(false);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

 // Favorites & Compare State
 const [favorites, setFavorites] = useState<string[]>([]);
 const [comparedHouseIds, setComparedHouseIds] = useState<string[]>([]);
 const [onlyFavoritesMode, setOnlyFavoritesMode] = useState<boolean>(false);
 // Modo "Recomendadas para ti": reordena el catálogo según afinidad local + demanda + promoted. OFF por defecto.
 const [showRecommended, setShowRecommended] = useState<boolean>(false);

 // Cuenta de cliente (sistema de suscripción, sin Supabase Auth).
// La sesión se lee de localStorage al montar; al registrarse/iniciar sesión
// el AuthModal la guarda y refrescamos el estado con onAuthenticated.
 const [customerUser, setCustomerUser] = useState<CustomerUser | null>(() => getCustomerSession());
 const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

 const handleCustomerSignOut = useCallback(() => {
   customerSignOut();
   setCustomerUser(null);
   setIsAuthModalOpen(false);
 }, []);

 const handleCustomerAuthenticated = useCallback(() => {
   setCustomerUser(getCustomerSession());
 }, []);

// View Mode: Grid or List
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Feed por lotes: cuántas cards se renderizan actualmente
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Category quick-select: 'Todo' (vista general) or a specific style category
  const styleCategories = useMemo(() => {
    const order = ['Villa Minimalista', 'Moderna', 'Modular Eco', 'Dúplex Urbano', 'Casa de Campo', 'Chalet de Lujo', 'Townhouse', 'Passive House'];
    const present = Array.from(new Set(houses.map((h) => h.style).filter(Boolean)));
    return order.filter((s) => present.includes(s));
  }, [houses]);

  // Tipos de operación disponibles en el catálogo (Venta / Alquiler / Solar...),
  // en orden fijo para que los botones no cambien de posición al recargar.
  const listingTypeOptions = useMemo(() => {
    const order = ['Venta', 'Alquiler', 'Solar'];
    const present = new Set(houses.map((h) => h.listingType || 'Venta'));
    return order.filter((t) => present.has(t));
  }, [houses]);

  const handleCategorySelect = (style: string) => {
    setFilters((prev) => ({ ...prev, style: style === 'Todo' ? 'Todos' : (style as HouseProject['style']) }));
  };

  const handleListingTypeSelect = (type: string) => {
    setFilters((prev) => ({ ...prev, listingType: type }));
  };

 // Modals state
 const [isAiChatOpen, setIsAiChatOpen] = useState(false);
 const [isFilterOpen, setIsFilterOpen] = useState(false);
 const [isCompareOpen, setIsCompareOpen] = useState(false);
 const [isGeneralAdvisoryOpen, setIsGeneralAdvisoryOpen] = useState(false);
 const [selectedDetailHouse, setSelectedDetailHouse] = useState<HouseProject | null>(null);
 // Pregunta pre-cargada para el Asesor IA (botón "Preguntar a la IA" de una ficha)
 const [aiPendingQuestion, setAiPendingQuestion] = useState<string | null>(null);
  const [quoteSuccessModal, setQuoteSuccessModal] = useState<{ open: boolean; title?: string; price?: number; image?: string }>({
    open: false,
  });

  // Deep-link desde correos ("Ver ficha"): el enlace es "#/house/<id>".
  // Si la URL lo trae, al cargar (una vez lleguen las casas) abrimos la ficha
  // automáticamente; si el usuario pisa el enlace ya en la página, la abre al
  // instante. Funciona en local y en Vercel porque es un hash (sin rewrites).
  const requestedHouseIdRef = useRef<string | null>(houseIdFromHash());

  const openHouseFromId = (id: string) => {
    const found = housesRef.current.find((h) => h.id === id);
    if (!found) return false;
    setCurrentView('catalog');
    setSelectedDetailHouse(found);
    window.scrollTo({ top: 0 });
    return true;
  };

  useEffect(() => {
    const id = requestedHouseIdRef.current;
    if (id) {
      if (openHouseFromId(id)) requestedHouseIdRef.current = null;
    }
  }, [houses]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#admin') return;
      const id = houseIdFromHash();
      if (!id) return;
      requestedHouseIdRef.current = id;
      if (openHouseFromId(id)) requestedHouseIdRef.current = null;
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Admin House Handlers
  const handleHouseAdded = useCallback((newHouse: HouseProject) => {
    setHouses((prev) => {
      const exists = prev.some((h) => h.id === newHouse.id);
      if (exists) {
        return prev.map((h) => (h.id === newHouse.id ? newHouse : h));
      }
      return [newHouse, ...prev];
    });
  }, []);

  const handleHouseDeleted = useCallback((deletedHouseId: string) => {
    setHouses((prev) => prev.filter((h) => h.id !== deletedHouseId));
  }, []);

// Calculate active filters count
 const activeFilterCount = useMemo(() => {
  let count = 0;
  if (filters.style !== 'Todos') count++;
  if (filters.buildStatus !== 'Todos') count++;
  if (filters.listingType !== 'Todos') count++;
  if (filters.city !== 'Todas') count++;
  if (filters.zone !== 'Todas') count++;
  const prices = houses.map((h) => getDisplayPriceUSD(h)).filter((p) => p > 0);
  const priceCap = prices.length > 0 ? Math.ceil(Math.max(...prices) / 50000) * 50000 : 500000;
  if (filters.maxPrice < priceCap) count++;
  if (filters.minArea > 0) count++;
  if (filters.bedrooms !== 'Todos') count++;
  if (filters.bathrooms !== 'Todos') count++;
  if (filters.energyRating !== 'Todos') count++;
  if (Object.values(filters.amenities).some(Boolean)) count++;
  return count;
 }, [houses, filters]);

 // Abrir ficha: estable por referencia para NO romper el memo de HouseCard
 // (una función inline re-creada en cada render re-renderiza TODAS las cards).
 const openDetailHouse = useCallback((h: HouseProject) => setSelectedDetailHouse(h), []);

 // Toggle Favorite
 const handleToggleFavorite = useCallback((houseId: string) => {
 setFavorites((prev) => {
   const adding = !prev.includes(houseId);
   // El favorito cuenta como señal de interés (una vez por mes, gracias al
   // dedupe interno del módulo). Fire-and-forget: nunca bloquea el UI.
   if (adding) trackInteraction(houseId, 'favorite');
   return adding ? [...prev, houseId] : prev.filter((id) => id !== houseId);
 });
 }, []);

 // Toggle Compare
 const handleToggleCompare = useCallback((houseId: string) => {
 setComparedHouseIds((prev) => {
 if (prev.includes(houseId)) {
 return prev.filter((id) => id !== houseId);
 }
 if (prev.length >= 4) {
 alert('Puedes comparar un máximo de 4 modelos simultáneamente.');
 return prev;
 }
 return [...prev, houseId];
 });
 }, []);

 // Filter houses logic
 const filteredHouses = useMemo(() => {
  // Búsqueda inteligente (estilo Google): interpreta la consulta completa
  // ("alquiler 12,000 dop con piscina", "casa moderna 3 habitaciones santiago")
  // detectando tipo de operación, presupuesto con moneda, habitaciones, baños,
  // m², ciudad, estilo y amenidades. Ordena por relevancia: primero las que
  // más se acercan a todo lo pedido, y las aproximadas también aparecen.
  const base = filters.searchTerm.trim() !== ''
   ? searchHouses(houses, filters.searchTerm)
   : houses;

  return base.filter((house) => {
  // Favorites filter
  if (onlyFavoritesMode && !favorites.includes(house.id)) {
  return false;
  }

  // House Style
 if (filters.style !== 'Todos' && house.style !== filters.style) {
 return false;
 }

 // Listing Type (Venta / Alquiler)
 if (filters.listingType !== 'Todos' && (house.listingType || 'Venta') !== filters.listingType) {
 return false;
 }

 // City
 if (filters.city !== 'Todas' && (house.city || '').trim().toLowerCase() !== (filters.city || '').trim().toLowerCase()) {
 return false;
 }

 // Zona / Sector
 if (filters.zone !== 'Todas' && (house.locationZone || '').trim().toLowerCase() !== (filters.zone || '').trim().toLowerCase()) {
 return false;
 }

 // Build Status
 if (filters.buildStatus !== 'Todos' && (house.buildStatus || '').trim().toLowerCase() !== (filters.buildStatus || '').trim().toLowerCase()) {
 return false;
 }

// Price Range (se compara en USD usando el precio mostrado de cada propiedad,
   // sin importar si está publicada en USD o en DOP). Nunca se oculta una obra
   // por falta de precio: si el precio no es válido (>0) el filtro no aplica.
   const priceUSD = getDisplayPriceUSD(house);
   if (priceUSD > 0 && (priceUSD < filters.minPrice || priceUSD > filters.maxPrice)) {
   return false;
   }

  // Area Range (solo filtra si la obra tiene un área válida mayor a 0)
  const areaValue = Number(house.totalAreaM2) || 0;
  if (areaValue > 0 && (areaValue < filters.minArea || areaValue > filters.maxArea)) {
  return false;
  }

 // Bedrooms
 if (filters.bedrooms !== 'Todos') {
 const beds = Number(filters.bedrooms);
 if (house.bedrooms < beds) return false;
 }

 // Bathrooms
 if (filters.bathrooms !== 'Todos') {
 const baths = Number(filters.bathrooms);
 if (house.bathrooms < baths) return false;
 }

 // Floors
 if (filters.floors !== 'Todos') {
 const fl = Number(filters.floors);
 if (house.floors !== fl) return false;
 }

 // Energy Rating
 if (filters.energyRating !== 'Todos' && house.energyRating !== filters.energyRating) {
 return false;
 }

 // Amenities
 if (filters.amenities.hasPool && !house.amenities?.hasPool) return false;
 if (filters.amenities.hasGarden && !house.amenities?.hasGarden) return false;
 if (filters.amenities.hasSolarPanels && !house.amenities?.hasSolarPanels) return false;
 if (filters.amenities.hasDomotics && !house.amenities?.hasDomotics) return false;
 if (filters.amenities.hasRooftop && !house.amenities?.hasRooftop) return false;
 if (filters.amenities.hasQuinchoBBQ && !house.amenities?.hasQuinchoBBQ) return false;

 return true;
 });
  }, [houses, filters, onlyFavoritesMode, favorites]);

  // ── Catálogo adaptativo: reordenación "Recomendadas para ti" ─────────────
  // Cuando `showRecommended` está activo, reordena las casas ya filtradas
  // priorizando: promoted → featured → afinidad local → demanda global.
  // Sin llamadas al servidor: es instantáneo y cero riesgo.
  const recommendedHouses = useMemo(() => {
    if (!showRecommended) return filteredHouses;
    const local = getLocalAffinity();
    let maxLocal = 1;
    for (const v of Object.values(local)) maxLocal = Math.max(maxLocal, v);
    let maxDemand = 1;
    for (const idKey of Object.keys(interestStats)) {
      const s = interestStats[idKey];
      if (s) maxDemand = Math.max(maxDemand, s.interestedCount);
    }

    const scored = filteredHouses.map((h) => {
      let score = 0;
      // 1) Promoted: tope más alto
      if (h.promoted) score += 10000;
      // 2) Featured: segundo nivel
      if (h.featured) score += 5000;
      // 3) Afinidad local (este visitante ya vio/contactó/favoritó)
      const localAff = local[h.id] || 0;
      score += (localAff / maxLocal) * 1000;
      // 4) Demanda global (interestStats de todos los visitantes)
      const statsEntry = interestStats[h.id];
      const demand = statsEntry ? statsEntry.interestedCount : 0;
      score += (demand / maxDemand) * 100;
      return { house: h, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.house);
  }, [showRecommended, filteredHouses, interestStats]);

  // Group houses by Tipo de Operación (Venta / Alquiler, dynamic)
  const operationGroups = useMemo(() => {
    const groups: { type: string; houses: HouseProject[] }[] = [];
    const source = showRecommended ? recommendedHouses : filteredHouses;
    for (const house of source) {
      const type = house.listingType || 'Venta';
      const existing = groups.find((g) => g.type === type);
      if (existing) {
        existing.houses.push(house);
      } else {
        groups.push({ type, houses: [house] });
      }
    }
    return groups;
  }, [showRecommended, recommendedHouses, filteredHouses]);

  // Firma estable de los CRITERIOS de filtro (sin favoritos/comparar/datos).
  // El feed solo se reinicia cuando el usuario cambia la búsqueda o los
  // filtros; marcar favoritos o un refetch de datos NO debe colapsar las
  // tandas ya cargadas (era la causa de que las cards desaparecieran y
  // volvieran a aparecer al hacer scroll o al dar corazón).
  const filterCriteriaSignature = useMemo(() => {
    return JSON.stringify([
      filters.searchTerm,
      filters.style,
      filters.listingType,
      filters.city,
      filters.zone,
      filters.buildStatus,
      filters.minPrice,
      filters.maxPrice,
      filters.minArea,
      filters.maxArea,
      filters.bedrooms,
      filters.bathrooms,
      filters.floors,
      filters.energyRating,
      filters.amenities,
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // Al cambiar el criterio de filtro (búsqueda, categoría, etc.)
  // volvemos a mostrar solo la primera tanda.
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [filterCriteriaSignature]);

  // ── Tracking de búsquedas/filtros/comparaciones en `search_events` ──────
  // Refs con los valores FRESCOS de filtros y conteo visible para el tracking
  // (el efecto con debounce los lee sin dependencias que disparen el timer en
  // cada tecla). Debounce ~600ms: solo cuenta cuando la persona se detiene.
  // Se ignora el primer render (el estado inicial no es una búsqueda real).
  // Fire-and-forget: si la tabla aún no existe, el catálogo sigue igual.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const visibleCountRef = useRef(filteredHouses.length);
  visibleCountRef.current = filteredHouses.length;
  const firstFilterRenderRef = useRef(true);
  useEffect(() => {
    if (firstFilterRenderRef.current) {
      firstFilterRenderRef.current = false;
      return;
    }
    const f = filtersRef.current;
    const timer = window.setTimeout(() => {
      void recordSearchEvent(
        f.searchTerm.trim() !== '' ? 'search' : 'filter',
        f.searchTerm.trim() !== ''
          ? { query: f.searchTerm.trim(), filters: buildTrackFilters(f), resultCount: visibleCountRef.current }
          : { filters: buildTrackFilters(f), resultCount: visibleCountRef.current }
      );
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterCriteriaSignature]);

  // Registrar comparación: al abrir el comparador se guardan qué casas se
  // estaban comparando (hasta 20). No se repite al cerrar ni al añadir/quitar.
  useEffect(() => {
    if (isCompareOpen && comparedHouseIds.length > 0) {
      void recordSearchEvent('compare', { houseIds: comparedHouseIds });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCompareOpen]);

  // Porción visible de cada grupo respetando el orden original y el cupo
  // de cards visibles (el presupuesto se consume entre grupos).
  const visibleGroups = useMemo(() => {
    let budget = visibleCount;
    return operationGroups
      .map((g) => {
        const houses = g.houses.slice(0, Math.max(0, budget));
        budget -= houses.length;
        return { type: g.type, houses };
      })
      .filter((g) => g.houses.length > 0);
  }, [operationGroups, visibleCount]);

  const hasMoreHouses = visibleCount < filteredHouses.length;

  const getOperationBadgeClass = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes('alquil') || t.includes('rent')) return 'bg-blue-400/10 text-blue-500 border-blue-400/30';
    if (t.includes('venta') || t.includes('sale')) return 'bg-blue-600/10 text-blue-600 border-blue-500/30';
    return 'bg-indigo-500/10 text-indigo-600 border-indigo-500/30';
  };

  const getOperationIcon = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes('alquil') || t.includes('rent')) return <KeyRound className="w-4 h-4" />;
    if (t.includes('venta') || t.includes('sale')) return <Home className="w-4 h-4" />;
    return <Tag className="w-4 h-4" />;
  };

  const comparedHousesList = useMemo(() => {
  return houses.filter((h) => comparedHouseIds.includes(h.id));
  }, [houses, comparedHouseIds]);

  // Las 6 primeras cards del orden visible cargan su portada con prioridad
  // (eager + fetchpriority high); el resto va en diferido (lazy) para que la
  // carga inicial en Vercel sea rápida y no compitan todas las fotos a la vez.
  const priorityHouseIds = useMemo(
    () => new Set(filteredHouses.slice(0, 6).map((h) => h.id)),
    [filteredHouses]
  );

  // Sentinel de infinite scroll: cuando el usuario se acerca al final del
  // feed, agregamos la siguiente tanda SIN que lo note. En móvil la
  // anticipación es menor (700px) para no descargar varias fotos a la vez.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || catalogLoading || !hasMoreHouses) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((c) => Math.min(c + BATCH_STEP, filteredHouses.length));
        }
      },
      { rootMargin: SENTINEL_MARGIN }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [catalogLoading, hasMoreHouses, visibleCount, filteredHouses.length]);

  // Prefetch de las portadas de la SIGUIENTE tanda apenas montamos una:
  // al hacer scroll, las imágenes ya viven en el caché → aparecen instantáneas
  // (así se siente Instagram: nunca esperando "carga con el scroll").
  useEffect(() => {
    if (filteredHouses.length === 0) return;
    const upcoming = filteredHouses.slice(visibleCount, visibleCount + BATCH_STEP);
    if (upcoming.length > 0) {
      preloadImageSet(heroImageUrls(upcoming), CARD_IMAGE_WIDTH, PRELOAD_CONCURRENCY);
    }
  }, [visibleCount, filteredHouses]);

 // Abre el Asesor Durán (IA) con el contexto completo de una propiedad concreta
 // (botón "Preguntar a la IA sobre este proyecto" de la ficha).
 const askAiAboutHouse = useCallback((house: HouseProject) => {
   setSelectedDetailHouse(null);
   const priceTxt = formatDisplayPrice(house);
   const details = [
     house.listingType || 'Venta',
     house.city ? `en ${house.city}` : '',
     house.locationZone || '',
     house.totalAreaM2 ? `${house.totalAreaM2} m²` : '',
     `${house.bedrooms} dorm / ${house.bathrooms} baños`,
     `precio ${priceTxt}`,
     house.buildStatus ? `estado: ${house.buildStatus}` : '',
     house.code ? `(Cód: ${house.code})` : '',
   ].filter(Boolean).join(', ');
   setAiPendingQuestion(
     `Quiero asesoría sobre este proyecto concreto: "${house.title}" — ${details}. Dame detalles, formas de pago y el siguiente paso.`
   );
   setIsAiChatOpen(true);
 }, []);

 const handleNavigateToSection = useCallback((sectionId: string) => {
 if (currentView !== 'catalog') {
 handleViewChange('catalog');
 setTimeout(() => {
 const el = document.getElementById(sectionId);
 if (el) el.scrollIntoView({ behavior: 'smooth' });
 }, 150);
 return;
 }
 const el = document.getElementById(sectionId);
 if (el) {
 el.scrollIntoView({ behavior: 'smooth' });
 }
 }, [currentView]);

 // If view is 'admin', render the separate Admin Page
  if (currentView === 'admin') {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>}>
        <AdminPage
          houses={houses}
          onHouseAdded={handleHouseAdded}
          onHouseDeleted={handleHouseDeleted}
          onBackToCatalog={() => handleViewChange('catalog')}
        />
      </Suspense>
    );
  }

return (
    <div className="min-h-screen flex flex-col font-sans selection:bg-[#c9a35f] selection:text-[#f6f0e4] transition-colors duration-700 isolate text-[#141312] bg-[#f6f0e4]">
   {/* Navbar */}
 <Navbar
 onOpenAiChat={() => setIsAiChatOpen(true)}
 onOpenFilter={() => setIsFilterOpen(true)}
 onOpenCompare={() => setIsCompareOpen(true)}
 onOpenFavorites={() => setOnlyFavoritesMode(!onlyFavoritesMode)}
 onNavigateToSection={handleNavigateToSection}
 favoritesCount={favorites.length}
 compareCount={comparedHouseIds.length}
 activeFilterCount={activeFilterCount}
 user={customerUser}
 onOpenAuth={() => setIsAuthModalOpen(true)}
 onSignOut={handleCustomerSignOut}
 />

  {/* Hero Section */}
  <Hero
  onSearch={(term) => setFilters((prev) => ({ ...prev, searchTerm: term }))}
  onOpenAiChat={() => setIsAiChatOpen(true)}
  onOpenFilter={() => setIsFilterOpen(true)}
  allHouses={houses}
  onSelectHouse={(house) => setSelectedDetailHouse(house)}
  />

  {/* Main Catalog Section */}
  <main id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 w-full flex-1">
  {/* Catalog Header & Controls */}
  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-8 pb-6 border-b border-[#c9a35f]/20">
  <div>
  <div className="flex items-center gap-2 mb-1">
  <span className="px-2.5 py-0.5 rounded-md luxury-glass border-[#c9a35f]/30 text-[#c9a35f] border font-extrabold text-[10px] uppercase tracking-wider">
  Catálogo Vigente
  </span>
  {onlyFavoritesMode && (
  <span className="px-2.5 py-0.5 rounded-md bg-red-600/10 text-red-500 border border-red-500/30 font-extrabold text-[10px] uppercase tracking-wider">
  Mostrando Favoritos ({favorites.length})
  </span>
  )}
  </div>
  <h2 className="font-display text-2xl sm:text-3xl font-black text-[#141312] tracking-tight">
  <BlurText
  text="Obras & Residencias de Diseño"
  delay={40}
  direction="top"
  stepDuration={0.2}
  />
  </h2>
  <p className="text-xs sm:text-sm text-slate-600 mt-1">
  Mostrando {filteredHouses.length} de {houses.length} modelos de arquitectura con especificaciones detalladas
  </p>
  </div>

  <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end flex-wrap">
  {/* Quick Favorites Toggle */}
  {favorites.length > 0 && (
  <button
  onClick={() => setOnlyFavoritesMode(!onlyFavoritesMode)}
  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border ${
  onlyFavoritesMode
  ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f]'
  : 'luxury-glass border-[#c9a35f]/50 text-[#141312] hover:text-[#c9a35f]'
  }`}
  >
  <Heart className={`w-3.5 h-3.5 ${onlyFavoritesMode ? 'fill-[#141312]' : ''}`} />
  <span>{onlyFavoritesMode ? 'Ver Todos' : `Favoritos (${favorites.length})`}</span>
  </button>
  )}

  {/* Active Filters Reset */}
  {activeFilterCount > 0 && (
  <button
  onClick={() => { console.log('Resetting filters to:', INITIAL_FILTERS); setFilters(INITIAL_FILTERS); setVisibleCount(BATCH_SIZE); }}
  className="px-3 py-2 rounded-xl bg-[#c9a35f]/10 hover:bg-[#c9a35f]/20 text-[#c9a35f] border border-[#c9a35f]/30 text-xs font-bold transition-all flex items-center gap-1.5"
  >
  <RotateCcw className="w-3.5 h-3.5" />
  <span>Limpiar Filtros ({activeFilterCount})</span>
  </button>
  )}

  {/* View Mode Switcher */}
  <div className="flex items-center luxury-glass p-1 rounded-xl border-[#c9a35f]/30">
  <button
  onClick={() => setViewMode('grid')}
  className={`p-2 rounded-lg transition-all ${
  viewMode === 'grid' ? 'bg-[#c9a35f] text-[#141312] shadow-md' : 'text-[#8f877a] hover:text-[#141312]'
  }`}
  title="Vista en Cuadrícula"
  >
  <LayoutGrid className="w-4 h-4" />
  </button>
  <button
  onClick={() => setViewMode('list')}
  className={`p-2 rounded-lg transition-all ${
  viewMode === 'list' ? 'bg-[#c9a35f] text-[#141312] shadow-md' : 'text-[#8f877a] hover:text-[#141312]'
  }`}
  title="Vista en Lista"
  >
  <List className="w-4 h-4" />
  </button>
  </div>
  </div>
  </div>

  {/* Category & Operation Quick-Select Bar */}
  <div className="flex flex-wrap items-center gap-2 mb-6">
    <span className="text-xs font-bold text-[#141312] uppercase tracking-wider mr-1 flex items-center gap-1.5">
      <Home className="w-3.5 h-3.5 text-[#c9a35f]" />
      Operación:
    </span>
    <button
      onClick={() => handleListingTypeSelect('Todos')}
      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${
        filters.listingType === 'Todos'
          ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f] shadow-md'
          : 'bg-white border-[#c9a35f]/50 text-[#141312] hover:border-[#c9a35f]/60 hover:text-[#c9a35f]'
      }`}
    >
      Todas
    </button>
    {listingTypeOptions.map((type) => (
      <button
        key={type}
        onClick={() => handleListingTypeSelect(type)}
        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 ${
          filters.listingType === type
            ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f] shadow-md'
            : 'bg-white border-[#c9a35f]/50 text-[#141312] hover:border-[#c9a35f]/60 hover:text-[#c9a35f]'
        }`}
      >
        {type.toLowerCase().includes('alquil') ? <KeyRound className="w-3.5 h-3.5" /> : <Home className="w-3.5 h-3.5" />}
        {type}
      </button>
    ))}

    <span className="hidden sm:block w-px h-5 bg-slate-300/80 mx-1.5" aria-hidden="true" />

    <span className="text-xs font-bold text-[#b9af9c] uppercase tracking-wider mr-1 flex items-center gap-1.5">
      <Tag className="w-3.5 h-3.5 text-[#c9a35f]" />
      Ver:
    </span>
    <button
      onClick={() => handleCategorySelect('Todo')}
      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${
        filters.style === 'Todos'
          ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f] shadow-md'
          : 'bg-white border-[#c9a35f]/50 text-[#141312] hover:border-[#c9a35f]/60 hover:text-[#c9a35f]'
      }`}
    >
      Todos
    </button>
    {styleCategories.map((cat) => (
      <button
        key={cat}
        onClick={() => handleCategorySelect(cat)}
        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${
          filters.style === cat
            ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f] shadow-md'
            : 'bg-white border-[#c9a35f]/50 text-[#141312] hover:border-[#c9a35f]/60 hover:text-[#c9a35f]'
        }`}
      >
        {cat}
      </button>
    ))}

    <span className="hidden sm:block w-px h-5 bg-[#c9a35f]/30 mx-1.5" aria-hidden="true" />

    {/* Recomendadas para ti: reordena el catálogo según afinidad local + demanda + promovidas */}
    <button
      onClick={() => setShowRecommended((v) => !v)}
      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 ${
        showRecommended
          ? 'bg-[#c9a35f] text-[#141312] border-[#c9a35f] shadow-md'
          : 'bg-white border-[#c9a35f]/50 text-[#141312] hover:border-[#c9a35f]/60 hover:text-[#c9a35f]'
      }`}
      title="Reordena el catálogo mostrando primero las propiedades que más encajan contigo (tus búsquedas, favoritos y demanda)"
    >
      <Sparkles className={`w-3.5 h-3.5 ${showRecommended ? 'fill-[#141312]' : ''}`} />
      <span>Recomendadas para ti</span>
    </button>
  </div>

  {showRecommended && (
    <p className="text-[11px] font-semibold text-fuchsia-700 bg-fuchsia-50 border border-fuchsia-200 rounded-lg px-3 py-2 mb-4">
      <Sparkles className="inline w-3 h-3 mr-1 -mt-0.5" />
      Basado en tus búsquedas, favoritos y la demanda de otros clientes. Desmarca y el catálogo vuelve al orden normal.
    </p>
  )}

  {/* Houses Grid or List */}
  {filteredHouses.length === 0 ? (
  catalogLoading ? (
  <div className="space-y-12 my-8" aria-busy="true" aria-label="Cargando catálogo">
  <div className="flex items-center gap-3 mb-2">
  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Cargando catálogo desde la base de datos...</span>
  </div>
  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
  {Array.from({ length: 6 }).map((_, i) => (
  <div key={i} className="card-enter house-card-glass rounded-[14px] overflow-hidden" style={{ '--card-i': Math.min(i, 6) } as React.CSSProperties}>
  <div className="aspect-[16/10] skeleton-glass" />
  <div className="p-4 sm:p-5 space-y-3">
  <div className="h-4 w-3/4 skeleton-glass" />
  <div className="h-3 w-1/2 skeleton-glass" />
  <div className="h-8 w-full skeleton-glass rounded-xl mt-4" />
  </div>
  </div>
  ))}
  </div>
  </div>
  ) : (
  <div className="p-16 rounded-3xl luxury-glass border-white/50 text-center space-y-4 my-8 shadow-sm">
  <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-600 flex items-center justify-center mx-auto border border-blue-500/30">
  <AlertCircle className="w-6 h-6" />
  </div>
  <h3 className="text-lg font-bold text-slate-900 ">No se encontraron modelos con los filtros seleccionados</h3>
  <p className="text-xs text-slate-600 max-w-md mx-auto">
   Intenta relajar los filtros de búsqueda, limpiar los criterios o consultar con nuestro Asesor Durán.
  </p>
  <div className="flex items-center justify-center gap-3 pt-2">
  <button
  onClick={() => { console.log('Resetting filters to:', INITIAL_FILTERS); setFilters(INITIAL_FILTERS); setVisibleCount(BATCH_SIZE); }}
  className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 :bg-slate-700 text-slate-800 text-xs font-bold transition-all"
  >
  Restablecer Filtros
  </button>
  <button
  onClick={() => setIsAiChatOpen(true)}
  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all flex items-center gap-2 shadow-lg shadow-blue-600/20"
  >
  <Sparkles className="w-4 h-4" />
   <span>Hablar con Asesor Durán</span>
  </button>
  </div>
  </div>
  )
  ) : (
  <div className="space-y-12">
   {visibleGroups.map((group) => (
   <section key={group.type} className="operation-group">
   {/* Operation Type Header */}
   <div className="flex items-center gap-3 mb-6">
   <span className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border font-extrabold text-[11px] uppercase tracking-wider ${getOperationBadgeClass(group.type)}`}>
   {getOperationIcon(group.type)}
   <span>{group.type}</span>
   </span>
   <span className="px-2.5 py-1 rounded-lg bg-slate-200/70 text-slate-600 text-xs font-bold font-grotesk">
   {filteredHouses.filter((h) => (h.listingType || 'Venta') === group.type).length} {group.houses.length === 1 ? 'modelo' : 'modelos'}
   </span>
   <div className="flex-1 h-px bg-gradient-to-r from-slate-300 to-transparent" />
   </div>

   <div className={viewMode === 'grid' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6" : "space-y-4"}>
   {group.houses.map((house, idx) => (
   <CardErrorBoundary key={house.id}>
   <div className="card-enter" style={{ '--card-i': Math.min(idx, 6) } as React.CSSProperties}>
   <HouseCard
   key={house.id}
   house={house}
   interest={interestStats[house.id]}
   onOpenDetail={openDetailHouse}
   isFavorite={favorites.includes(house.id)}
   onToggleFavorite={handleToggleFavorite}
   isCompared={comparedHouseIds.includes(house.id)}
   onToggleCompare={handleToggleCompare}
   initialPercent={initialPercent}
   priority={priorityHouseIds.has(house.id)}
   />
   </div>
   </CardErrorBoundary>
   ))}
   </div>
   </section>
   ))}

   {/* Sentinel del infinite scroll: se mantiene 1400px por debajo del
       viewport para cargar la siguiente tanda antes de que haga falta. */}
   {hasMoreHouses && (
     <div ref={sentinelRef} className="h-8 w-full" aria-hidden="true" />
   )}
   </div>
  )}
 </main>

{/* Selector de Calculadoras */}
  <section className="max-w-5xl mx-auto px-6 py-16">
    <div className="text-center mb-10">
      <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mb-3">Herramientas DURÁN</h2>
      <p className="text-xs sm:text-sm text-slate-500">Selecciona la calculadora que necesitas para tu proyecto.</p>
    </div>
    <div className="flex flex-wrap justify-center gap-4 mb-12">
      <button
        onClick={() => setActiveCalculator('build')}
        className={"px-6 py-3 rounded-2xl font-bold text-sm transition-all shadow-lg flex items-center gap-2 " + (activeCalculator === 'build' ? 'bg-[#0214a4] text-white shadow-[#0214a4]/25' : 'bg-white text-slate-700 border border-slate-200 hover:border-[#0214a4] hover:text-[#0214a4]')}
      >
        <span>Calculadora de Costos de Construcción</span>
      </button>
      <button
        onClick={() => setActiveCalculator('loan')}
        className={"px-6 py-3 rounded-2xl font-bold text-sm transition-all shadow-lg flex items-center gap-2 " + (activeCalculator === 'loan' ? 'bg-[#0214a4] text-white shadow-[#0214a4]/25' : 'bg-white text-slate-700 border border-slate-200 hover:border-[#0214a4] hover:text-[#0214a4]')}
      >
        <span>Calculadora de Préstamos</span>
      </button>
    </div>
    <Suspense fallback={null}>
      {activeCalculator === 'build' && (
        <BudgetCalculator
          onRequestCustomQuote={(area, price) => {
            setQuoteSuccessModal({
              open: true,
              title: `Proyecto Personalizado (${area} m²)`,
              price,
            });
          }}
        />
      )}
      {activeCalculator === 'loan' && <LoanCalculator />}
    </Suspense>
  </section>
  {/* Construction Process Section */}
  <Suspense fallback={null}>
    <ConstructionProcess />
  </Suspense>

  {/* CTA de Asesoría General (sin vínculo a ningún proyecto) */}
  <section className="relative py-14 px-4 bg-gradient-to-br from-[#0214a4] via-blue-700 to-blue-500 text-white overflow-hidden">
    <div className="liquid-motion-glass absolute inset-0 opacity-30 pointer-events-none" aria-hidden="true" />
    <div className="absolute inset-0 opacity-20 pointer-events-none">
      <div className="absolute -top-24 left-1/4 w-72 h-72 rounded-full bg-white/30 blur-3xl" />
    </div>
    <div className="relative max-w-3xl mx-auto text-center space-y-4">
      <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/25 text-blue-100 text-xs font-extrabold uppercase tracking-wider">
        <Sparkles className="w-3.5 h-3.5" />
        Asesoría Personalizada
      </span>
      <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
        ¿Aún no encuentras lo que buscas?
      </h2>
      <p className="text-sm text-blue-100 max-w-xl mx-auto leading-relaxed">
        Cuéntanos qué necesitas —terreno, presupuesto, tiempos, financiamiento— y un asesor
        DURÁN te orienta sin compromiso, sin estar atado a ningún proyecto del catálogo.
      </p>
      <button
        onClick={() => setIsGeneralAdvisoryOpen(true)}
        id="btn-asesoria-general-footer"
        className="btn-couture-luxury mt-2 px-8 py-3.5 rounded-2xl bg-white text-[#0214a4] hover:bg-blue-50 font-extrabold text-sm shadow-2xl transition-all hover:-translate-y-0.5 inline-flex items-center gap-2"
      >
        <Sparkles className="w-4 h-4" />
        Solicitar Asesoría General
      </button>
    </div>
  </section>

  {/* Footer */}
  <Footer
    onNavigateToSection={handleNavigateToSection}
    onOpenAiChat={() => setIsAiChatOpen(true)}
  />

 {/* Filter Drawer */}
 <FilterDrawer
 isOpen={isFilterOpen}
 onClose={() => setIsFilterOpen(false)}
 filters={filters}
 onFilterChange={setFilters}
 onResetFilters={() => setFilters(INITIAL_FILTERS)}
 totalResultsCount={filteredHouses.length}
 listingOptions={Array.from(new Set(houses.map((h) => h.listingType).filter(Boolean)))}
 houses={houses}
 />

  {/* House Detail Inspection Modal */}
  <HouseDetailModal
  house={selectedDetailHouse}
  interest={selectedDetailHouse ? interestStats[selectedDetailHouse.id] : undefined}
  onClose={() => setSelectedDetailHouse(null)}
  onAskAi={askAiAboutHouse}
  onRequestQuote={(title, calculatedPrice) => {
    setSelectedDetailHouse(null);
    setQuoteSuccessModal({
      open: true,
      title,
      price: calculatedPrice,
      image: selectedDetailHouse?.heroImage,
    });
  }}
  initialPercent={initialPercent}
  isFavorite={selectedDetailHouse ? favorites.includes(selectedDetailHouse.id) : false}
  onToggleFavorite={handleToggleFavorite}
 />

  {/* Side-by-side Compare Modal */}
  <Suspense fallback={null}>
    <CompareModal
      isOpen={isCompareOpen}
      onClose={() => setIsCompareOpen(false)}
      comparedHouses={comparedHousesList}
      onRemoveCompare={handleToggleCompare}
      onClearAll={() => setComparedHouseIds([])}
      onSelectHouseDetail={(house) => setSelectedDetailHouse(house)}
    />
  </Suspense>

  {/* Quote Confirmation Modal */}
  <Suspense fallback={null}>
    <QuoteSuccessModal
      isOpen={quoteSuccessModal.open}
      onClose={() => setQuoteSuccessModal({ open: false })}
      houseTitle={quoteSuccessModal.title}
      calculatedPriceUSD={quoteSuccessModal.price}
      houseImageUrl={quoteSuccessModal.image}
    />
  </Suspense>

  {/* Asesoría General (sin proyecto vinculado) */}
  <GeneralAdvisoryModal
    isOpen={isGeneralAdvisoryOpen}
    onClose={() => setIsGeneralAdvisoryOpen(false)}
  />

  {/* Floating AI Chatbot Assistant (único asesor IA) */}
  <AiChatbot
  isOpen={isAiChatOpen}
  onOpenChange={setIsAiChatOpen}
  onOpenHouseDetail={(house) => setSelectedDetailHouse(house)}
  pendingQuestion={aiPendingQuestion}
  onPendingQuestionConsumed={() => setAiPendingQuestion(null)}
  />

  {/* Modal de login / registro de clientes */}
  <AuthModal
    isOpen={isAuthModalOpen}
    onClose={() => setIsAuthModalOpen(false)}
    onAuthenticated={handleCustomerAuthenticated}
  />

  {/* Botón flotante de suscripción al newsletter (siempre visible) */}
  <SubscribeButton />

  {/* Botón flotante TEMPORAL de simulacros de correo (solo desarrollo) */}
  <EmailPreviewFab />
 </div>
 );
}
