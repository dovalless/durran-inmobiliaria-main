export type HouseStyle =
  | 'Moderna'
  | 'Villa Minimalista'
  | 'Modular Eco'
  | 'Dúplex Urbano'
  | 'Casa de Campo'
  | 'Chalet de Lujo'
  | 'Townhouse'
  | 'Passive House'
  | (string & {});

export type BuildStatus =
  'Proyecto / En Plano' | 'En Construcción' | 'Lista para Entregar' | (string & {});

export interface FloorPlan {
  level: string;
  title: string;
  image: string;
  description: string;
  areaM2: number;
  rooms: string[];
}

export interface MaterialOption {
  id: string;
  name: string;
  extraCost: number;
  image?: string;
}

export interface HouseTestimonial {
  /** Nombre del comprador real (prueba social auténtica: "Familia Pérez"). */
  clientName: string;
  /** Reseña en sus palabras. */
  text: string;
  /** Año de la entrega (2025, 2024...). */
  year?: string;
}

export type PriceCurrency = 'USD' | 'DOP';

export interface HouseUnit {
  id: string;
  name: string;
  level?: string;
  bedrooms: number;
  bathrooms: number;
  parkingSpots?: number;
  areaM2: number;
  priceUSD: number;
  priceDOP?: number;
  initialPriceUSD?: number;
  initialPriceDOP?: number;
  status: 'Disponible' | 'Vendida' | 'Reservada';
}

export interface HouseProject {
  id: string;
  title: string;
  subtitle: string;
  code: string;
  style: HouseStyle;
  listingType?: string;
  /** Plantilla financiera para Solar: 'venta' | 'alquiler'. Sin valor → venta (default). */
  listingTemplate?: 'venta' | 'alquiler';
  /** Si true, el precio se indexa al tipo de cambio actual (precio ajustable). */
  priceAdjustable?: boolean;
  /** Tipo de cambio USD→DOP al momento de fijar el precio base. */
  priceBaseRate?: number;
  city?: string;
  mapLink?: string;
  separationPriceUSD?: number;
  separationPriceDOP?: number;
  depositPriceUSD?: number;
  depositPriceDOP?: number;
  depositNote?: string;
  priceCurrency?: PriceCurrency;
  separationCurrency?: PriceCurrency;
  depositCurrency?: PriceCurrency;
  initialPriceUSD?: number;
  initialPriceDOP?: number;
  initialCurrency?: PriceCurrency;
  reservationPriceUSD?: number;
  reservationPriceDOP?: number;
  reservationCurrency?: PriceCurrency;
  installmentCount?: number;
  installmentPriceUSD?: number;
  installmentPriceDOP?: number;
  installmentCurrency?: PriceCurrency;
  deliveryDate?: string;
  financingInterestRate?: number;
  rentPeriod?: string;
  leaseTermMonths?: number;
  depositMonths?: number;
  rentIncludes?: string;
  priceEstimateUSD: number;
  priceEstimateDOP?: number;
  pricePerM2USD: number;
  totalAreaM2: number;
  coveredAreaM2: number;
  bedrooms: number;
  bathrooms: number;
  garageCapacity: number;
  floors: number;
  buildTimeMonths: number;
  energyRating: 'A+' | 'A' | 'B' | string;
  buildStatus: BuildStatus;
  locationZone: string;
  heroImage: string;
  galleryImages: string[];
  description: string;
  features: string[];
  amenitiesList?: string[];
  contractMonths?: number;
  amenities: {
    hasPool: boolean;
    hasGarden: boolean;
    hasSolarPanels: boolean;
    hasDomotics: boolean;
    hasRooftop: boolean;
    hasSuiteMaster: boolean;
    hasQuinchoBBQ: boolean;
  };
  floorPlans: FloorPlan[];
  finishesOptions: {
    facade: MaterialOption[];
    flooring: MaterialOption[];
  };
  featured?: boolean;
  /** Bandera "Véndeme esta casa": la obra se promueve en catálogo y chat IA. */
  promoted?: boolean;
  /** Unidades totales del modelo (escasez real del lado de la oferta). NULL = no gestionado. */
  totalUnits?: number;
  /** Unidades gestionadas individualmente. */
  units?: HouseUnit[];
  /** Unidades que quedan disponibles. NULL = no gestionado. */
  availableUnits?: number;
  /** Tipologías de unidades (multi-unit): ['2 recámaras', '3 recámaras', 'Penthouse']. */
  unitTypes?: string[];
  /** Fecha REAL de fin de precio de preventa (ISO). Solo se muestra si es futura. */
  preSaleDeadline?: string;
  /** Reseñas reales de compradores entregados de este modelo. */
  testimonials?: HouseTestimonial[];
}

export interface FilterState {
  searchTerm: string;
  style: HouseStyle | 'Todos';
  listingType: 'Todos' | (string & {});
  priceCurrency: 'USD' | 'DOP';
  city: string | 'Todas';
  zone: string | 'Todas';
  buildStatus: BuildStatus | 'Todos';
  minPrice: number;
  maxPrice: number;
  minArea: number;
  maxArea: number;
  bedrooms: number | 'Todos';
  bathrooms: number | 'Todos';
  floors: number | 'Todos';
  energyRating: string | 'Todos';
  amenities: {
    hasPool: boolean;
    hasGarden: boolean;
    hasSolarPanels: boolean;
    hasDomotics: boolean;
    hasRooftop: boolean;
    hasQuinchoBBQ: boolean;
  };
}

export interface AiSearchRequest {
  prompt: string;
  userBudget?: number;
  userArea?: number;
}

export interface AiSearchRecommendation {
  matchedHouseIds: string[];
  aiAnalysis: string;
  suggestedStyles: string[];
  architecturalTips: string[];
  estimatedCostRange: string;
  estimatedTimeline: string;
}

export interface CustomQuoteRequest {
  houseId?: string;
  houseTitle?: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  lotLocation: string;
  hasOwnLot: boolean;
  desiredAreaM2: number;
  budgetRangeUSD: string;
  comments: string;
  selectedFacadeFinish?: string;
  selectedFlooringFinish?: string;
}
