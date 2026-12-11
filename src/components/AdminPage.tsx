import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  PlusCircle,
  Trash2,
  Upload,
  Image as ImageIcon,
  Building2,
  Sparkles,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  Layers,
  FileText,
  Edit,
  MapPin,
  Map,
  Percent,
  Calculator,
  LogOut,
  TrendingUp,
  Eye,
  Users,
  Bell,
  Bot,
  HardDrive,
  Menu, // Added for mobile drawer
  X, // Added for mobile drawer close button
} from 'lucide-react';
import { HouseProject, HouseStyle, BuildStatus, FloorPlan, HouseTestimonial } from '../types';
import {
  formatDisplayPrice,
  formatMoney,
  DOP_PER_USD,
  computeAmortization,
  convertCurrency,
} from '../lib/format';
import { getUsdToDopRate } from '../lib/exchange-rate';
import { useExchangeRate } from '../hooks/useExchangeRate';
import { AdminBulkImport } from './AdminBulkImport';
import { AdminLogin } from './AdminLogin';
import { getAdminSession, signOutAdmin, onAdminAuthChange } from '../lib/auth';
import {
  uploadHouseImage,
  saveHouseProject,
  deleteHouseProject,
  testSupabaseConnection,
  getHousesCatalog,
  invalidateHousesCache,
  getSiteSettings,
  saveSiteSettings,
  DEFAULT_SITE_SETTINGS,
  type SiteSettings,
} from '../lib/supabase';
import { AdminDashboard } from './admin/AdminDashboard';
import { InteresAnalytics } from './admin/InteresAnalytics';
import { ConversionAnalytics } from './admin/ConversionAnalytics';
import { LeadsAnalytics } from './admin/LeadsAnalytics';
import { AlertsAnalytics } from './admin/AlertsAnalytics';
import { SuscriptoresAnalytics } from './admin/SuscriptoresAnalytics';
import { PropiedadesAnalytics } from './admin/PropiedadesAnalytics';
import { AprendizajeAnalytics } from './admin/AprendizajeAnalytics';
import { AiAgentPanel } from './admin/AiAgentPanel';
import { MantenimientoAnalytics } from './admin/MantenimientoAnalytics';
import { GlowDefs } from './admin/GlowDefs';
import './admin/glow.css';

const BUILD_STATUSES: BuildStatus[] = [
  'Proyecto / En Plano',
  'En Construcción',
  'Lista para Entregar',
];

// Muestra la equivalencia del precio en la OTRA moneda usando el tipo de cambio
// ACTUAL (API, no el fijo DOP_PER_USD). Se usa bajo los campos de precio del
// admin para que el usuario "tenga una idea" del valor real en ambas divisas,
// antes incluso de activar el precio ajustable.
function DualCurrencyHint({ usd, dop, liveRate }: { usd: number; dop: number; liveRate: number }) {
  if (liveRate <= 0 || (usd <= 0 && dop <= 0)) return null;
  const liveUsd = usd > 0 ? usd : convertCurrency(dop, 'DOP', 'USD', liveRate);
  const liveDop = dop > 0 ? dop : convertCurrency(usd, 'USD', 'DOP', liveRate);
  return (
    <p className="text-[9px] text-slate-400 font-mono mt-1">
      ≈ ${formatMoney(liveUsd)} USD / RD${formatMoney(liveDop)} DOP
      <span className="text-slate-500"> (tipo de cambio de hoy {liveRate.toFixed(2)})</span>
    </p>
  );
}

type AdminSection =
  | 'dashboard'
  | 'catalog'
  | 'create'
  | 'bulk'
  | 'landing'
  | 'interes'
  | 'conversion'
  | 'leads'
  | 'correos'
  | 'suscriptores'
  | 'propiedades'
  | 'aprendizaje'
  | 'asesor'
  | 'mantenimiento';

/** Ítem de la barra lateral del Centro de Mando. */
const SidebarItem: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
  badge?: number;
  onClick?: () => void;
}> = ({ icon: Icon, label, active, badge, onClick }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all ${
      active
        ? 'bg-blue-600/20 text-blue-300 shadow-inner'
        : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
    }`}
  >
    <Icon className="w-4 h-4 shrink-0" />
    <span className="truncate flex-1 text-left">{label}</span>
    {typeof badge === 'number' && badge > 0 && (
      <span className="text-[9px] font-extrabold bg-slate-800 text-slate-300 rounded-full px-1.5 py-0.5 tabular-nums">
        {badge}
      </span>
    )}
  </button>
);

export const AdminPage: React.FC = () => {
  const [houses, setHouses] = useState<HouseProject[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<{ success: boolean; message: string }>({
    success: true,
    message: 'Conectado',
  });

  // Gate de autenticación: el admin solo se muestra con sesión activa. Sin
  // sesión se muestra la pantalla de login (AdminLogin). Decisión del usuario:
  // protege la INTERFAZ, no la base (sin RLS). Ver nota en src/lib/auth.ts.
  type AuthState = 'loading' | 'authenticated' | 'anonymous';
  const [authState, setAuthState] = useState<AuthState>('loading');

  useEffect(() => {
    let active = true;
    getAdminSession().then(({ session }) => {
      if (!active) return;
      setAuthState(session ? 'authenticated' : 'anonymous');
    });
    const unsubscribe = onAdminAuthChange((session) => {
      if (!active) return;
      setAuthState(session ? 'authenticated' : 'anonymous');
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    // Datos SIEMPRE frescos: evita que el desplegable de "Obra destacada"
    // muestre o guarde IDs viejos de la caché local cuando el catálogo cambió
    // (p. ej., obras recreadas con IDs nuevos), lo que hacía que la portada
    // terminara mostrando una obra distinta a la seleccionada.
    invalidateHousesCache();
    getHousesCatalog().then((fetched) => {
      if (fetched && fetched.length > 0) {
        setHouses(fetched);
      }
    });
    testSupabaseConnection().then((res) => {
      setConnectionStatus(res);
    });
    getSiteSettings().then((s) => {
      setSiteSettings(s);
      setSiteSettingsLoading(false);
    });
  }, []);

  // Configuración de la Página Principal (landing): foto + textos editables.
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({ ...DEFAULT_SITE_SETTINGS });
  const [siteSettingsLoading, setSiteSettingsLoading] = useState(true);
  const [siteSettingsSaving, setSiteSettingsSaving] = useState(false);
  const [siteSettingsStatus, setSiteSettingsStatus] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  const siteSettingsStatusRef = useRef<HTMLDivElement | null>(null);

  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    console.log('DEBUG: Saving site settings:', siteSettings);
    setSiteSettingsSaving(true);
    setSiteSettingsStatus(null);
    try {
      const res = await saveSiteSettings(siteSettings);
      setSiteSettingsStatus(
        res.success
          ? {
              success: true,
              message:
                '✓ Configuración guardada. La portada y el % de inicial automático se aplican de inmediato en la web (refresca si estaba abierta).',
            }
          : { success: false, message: res.message || 'No se pudo guardar.' }
      );
    } catch (err: any) {
      console.error('Error guardando la portada:', err);
      setSiteSettingsStatus({
        success: false,
        message: err?.message || 'Error inesperado al guardar la portada.',
      });
    } finally {
      setSiteSettingsSaving(false);
    }
    requestAnimationFrame(() => {
      siteSettingsStatusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const handleLandingImageUpload = async (file: File) => {
    const res = await uploadHouseImage(file);
    if (res.error) {
      setSiteSettingsStatus({ success: false, message: res.error });
      return;
    }
    if (res.url) setSiteSettings((prev) => ({ ...prev, heroImageUrl: res.url }));
  };

  // Sube la foto de la sección "Servicios" (foto 1 o 2) de la portada.
  const handleServicesImageUpload = async (slot: 1 | 2, file: File) => {
    const res = await uploadHouseImage(file);
    if (res.error) {
      setSiteSettingsStatus({ success: false, message: res.error });
      return;
    }
    if (res.url) {
      setSiteSettings((prev) => ({
        ...prev,
        servicesImageUrl: slot === 1 ? res.url : prev.servicesImageUrl,
        servicesImageUrl2: slot === 2 ? res.url : prev.servicesImageUrl2,
      }));
    }
  };

  // Al elegir una obra del catálogo, la portada muestra su título, subtítulo,
  // sello (código) e imágenes reales (carrusel) para evitar textos duplicados.
  const handleSelectHeroProperty = (id: string) => {
    if (!id) {
      setSiteSettings((prev) => ({ ...prev, heroPropertyId: '', heroSubtitle: '' }));
      return;
    }
    const house = houses.find((h) => h.id === id);
    if (!house) return;
    // Verificar que la propiedad tenga una imagen de portada válida
    if (!house.heroImage) {
      setSiteSettingsStatus({
        success: false,
        message: 'La propiedad seleccionada no tiene imagen de portada. Por favor, suba una imagen o seleccione otra propiedad.',
      });
      return;
    }
    setSiteSettings((prev) => ({
      ...prev,
      heroPropertyId: id,
      heroTitle: house.title,
      heroSubtitle: house.subtitle || '',
      heroBadge: house.code || prev.heroBadge,
      heroImageUrl: house.heroImage || prev.heroImageUrl,
    }));
  };

  // Al elegir una obra, su galería completa pasa a ser el carrusel de la
  // sección "Servicios" de la portada (mismo patrón que la obra destacada).
  const handleSelectServicesProperty = (id: string) => {
    setSiteSettings((prev) => ({ ...prev, servicesGalleryPropertyId: id }));
  };

  const onHouseAdded = (newHouse: HouseProject) => {
    setHouses((prev) => {
      const exists = prev.some((h) => h.id === newHouse.id);
      if (exists) {
        return prev.map((h) => (h.id === newHouse.id ? newHouse : h));
      }
      return [newHouse, ...prev];
    });
  };

  const onHouseDeleted = (deletedHouseId: string) => {
    setHouses((prev) => prev.filter((h) => h.id !== deletedHouseId));
  };

  const [activeTab, setActiveTab] = useState<'catalog' | 'create' | 'bulk' | 'landing'>('catalog');
  const [activeSection, setActiveSection] = useState<AdminSection>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false); // State for mobile menu

  // Cambia a una pestaña heredada (catálogo/crear/bulk/portada) manteniendo
  // sincronizadas sección lateral y pestaña interna.
  const goTab = (tab: 'catalog' | 'create' | 'bulk' | 'landing') => {
    setActiveTab(tab);
    setActiveSection(tab);
    setIsMobileMenuOpen(false); // Close mobile menu when a tab is selected
  };

  // Dynamic styles and cities lists derived automatically from existing houses + localStorage
  const availableStyles = useMemo(
    () =>
      Array.from(
        new Set([
          'Moderna',
          'Villa Minimalista',
          'Modular Eco',
          'Dúplex Urbano',
          'Casa de Campo',
          'Chalet de Lujo',
          'Townhouse',
          'Passive House',
          ...houses.map((h) => h.style).filter(Boolean),
        ])
      ),
    [houses]
  );

  const availableCities = useMemo(
    () => Array.from(new Set([...houses.map((h) => h.city).filter(Boolean)])),
    [houses]
  );

  const availableZones = useMemo(
    () => Array.from(new Set(houses.map((h) => h.locationZone).filter(Boolean) as string[])),
    [houses]
  );

  const availableBuildStatuses = useMemo(
    () =>
      Array.from(
        new Set([
          'Proyecto / En Plano',
          'En Construcción',
          'Lista para Entregar',
          ...houses.map((h) => h.buildStatus).filter(Boolean),
        ])
      ),
    [houses]
  );

  // Search & Filters in Admin
  const [adminSearch, setAdminSearch] = useState('');
  const [adminCityFilter, setAdminCityFilter] = useState('Todas');
  const [adminListingFilter, setAdminListingFilter] = useState<
    'Todos' | 'Venta' | 'Alquiler' | 'Solar'
  >('Todos');

  // Delete modal state
  const [deletingHouse, setDeletingHouse] = useState<HouseProject | null>(null);
  const [isDeletingLoading, setIsDeletingLoading] = useState(false);
  const [deleteStatusMessage, setDeleteStatusMessage] = useState<string | null>(null);

  // Helper to load from localStorage safely
  const getSavedForm = () => {
    try {
      const saved = localStorage.getItem('duran_admin_form_autosave');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Error reading autosave:', e);
    }
    return {};
  };

  const initialData = getSavedForm();

  // Edit or Create House State
  const [editingHouseId, setEditingHouseId] = useState<string | null>(
    initialData.editingHouseId || null
  );

  // Form State initialized directly from localStorage
  const [formTitle, setFormTitle] = useState(initialData.formTitle || '');
  const [formSubtitle, setFormSubtitle] = useState(initialData.formSubtitle || '');
  const [formCode, setFormCode] = useState(
    initialData.formCode || ''
  );
  const [formStyle, setFormStyle] = useState<HouseStyle>(initialData.formStyle || '');
  const [formListingType, setFormListingType] = useState<string>(initialData.formListingType || '');
  // Plantilla financiera de un Solar: 'venta' | 'alquiler'. Solo aplica a Solar.
  const [formListingTemplate, setFormListingTemplate] = useState<'venta' | 'alquiler'>(
    initialData.formListingTemplate || 'venta'
  );
  // Precio ajustable: indexa el precio al tipo de cambio actual (compensa la
  // devaluación del peso/dólar). El precio real se guarda y el ajuste se aplica
  // solo al leer.
  const [formPriceAdjustable, setFormPriceAdjustable] = useState<boolean>(
    Boolean(initialData.formPriceAdjustable)
  );
  const [formPriceBaseRate, setFormPriceBaseRate] = useState<number>(
    Number(initialData.formPriceBaseRate) || 0
  );
  // Campos financieros que el admin editó a mano. Cuando un campo está en este
  // set, el auto-cálculo NO lo sobreescribe al cambiar el precio total (la edición
  // manual rompe la cascada, pero nunca se le quita la posibilidad al admin).
  const [autoOverrides, setAutoOverrides] = useState<Set<string>>(new Set());
  // Tasa USD → DOP en vivo (API con caché 12h), para el indicador y las
  // equivalencias en ambas divisas.
  const liveRate = useExchangeRate();
  const [formCity, setFormCity] = useState(initialData.formCity || '');
  const [formMapLink, setFormMapLink] = useState(initialData.formMapLink || '');
  const [formBuildStatus, setFormBuildStatus] = useState<BuildStatus>(
    initialData.formBuildStatus || ''
  );
  // — Stock real + preventa + testimonios (MOTOR DE CRECIMIENTO) —
  const [formTotalUnits, setFormTotalUnits] = useState<number>(initialData.formTotalUnits || 0);
  const [formUnitTypes, setFormUnitTypes] = useState<string>(
    Array.isArray(initialData.formUnitTypes) ? initialData.formUnitTypes.join(', ') : ''
  );
  const [formAvailableUnits, setFormAvailableUnits] = useState<number>(
    initialData.formAvailableUnits || 0
  );
  const [formPreSaleDeadline, setFormPreSaleDeadline] = useState<string>(
    initialData.formPreSaleDeadline || ''
  );
  const [formTestimonials, setFormTestimonials] = useState<HouseTestimonial[]>(
    initialData.formTestimonials || []
  );
  const [formUnits, setFormUnits] = useState<any[]>(
    Array.isArray(initialData.formUnits) ? initialData.formUnits : (Array.isArray((initialData.units || (initialData.formUnits || []))) ? (initialData.units || initialData.formUnits || []) : [])
  );
  const [formPriceUSD, setFormPriceUSD] = useState<number>(initialData.formPriceUSD || 0);
  const [formPriceDOP, setFormPriceDOP] = useState<number>(initialData.formPriceDOP || 0);
  const [priceCurrency, setPriceCurrency] = useState<'USD' | 'DOP'>(
    initialData.priceCurrency || 'USD'
  );
  const [formSeparationPriceUSD, setFormSeparationPriceUSD] = useState<number>(
    initialData.formSeparationPriceUSD || 0
  );
  const [formSeparationPriceDOP, setFormSeparationPriceDOP] = useState<number>(
    initialData.formSeparationPriceDOP || 0
  );
  const [separationCurrency, setSeparationCurrency] = useState<'USD' | 'DOP'>(
    initialData.separationCurrency || 'USD'
  );
  const [initialPercent, setInitialPercent] = useState<number>(
    Number(initialData.initialPercent) || 20
  );
  const [formReservationPriceUSD, setFormReservationPriceUSD] = useState<number>(
    initialData.formReservationPriceUSD || 0
  );
  const [formReservationPriceDOP, setFormReservationPriceDOP] = useState<number>(
    initialData.formReservationPriceDOP || 0
  );
  const [reservationCurrency, setReservationCurrency] = useState<'USD' | 'DOP'>(
    initialData.reservationCurrency || 'USD'
  );
  const [formInstallmentCount, setFormInstallmentCount] = useState<number>(
    initialData.formInstallmentCount || 0
  );
  const [formInstallmentPriceUSD, setFormInstallmentPriceUSD] = useState<number>(
    initialData.formInstallmentPriceUSD || 0
  );
  const [formInstallmentPriceDOP, setFormInstallmentPriceDOP] = useState<number>(
    initialData.formInstallmentPriceDOP || 0
  );
  const [installmentCurrency, setInstallmentCurrency] = useState<'USD' | 'DOP'>(
    initialData.installmentCurrency || 'USD'
  );
  const [formDeliveryDate, setFormDeliveryDate] = useState<string>(
    initialData.formDeliveryDate || ''
  );
  const [formDepositPriceUSD, setFormDepositPriceUSD] = useState<number>(
    initialData.formDepositPriceUSD || 0
  );
  const [formDepositPriceDOP, setFormDepositPriceDOP] = useState<number>(
    initialData.formDepositPriceDOP || 0
  );
  const [depositCurrency, setDepositCurrency] = useState<'USD' | 'DOP'>(
    initialData.depositCurrency || 'DOP'
  );
  const [formDepositNote, setFormDepositNote] = useState<string>(initialData.formDepositNote || '');
  const [formFinancingInterestRate, setFormFinancingInterestRate] = useState<number>(
    Number(initialData.formFinancingInterestRate) || 0
  );
  const [formRentPeriod, setFormRentPeriod] = useState<string>(
    initialData.formRentPeriod || 'mensual'
  );
  const [formLeaseTermMonths, setFormLeaseTermMonths] = useState<number>(
    Number(initialData.formLeaseTermMonths) || 0
  );
  const [formDepositMonths, setFormDepositMonths] = useState<number>(
    Number(initialData.formDepositMonths) || 0
  );
  const [formRentIncludes, setFormRentIncludes] = useState<string>(
    initialData.formRentIncludes || ''
  );
  const [formTotalArea, setFormTotalArea] = useState<number>(initialData.formTotalArea || 0);
  const [formCoveredArea, setFormCoveredArea] = useState<number>(initialData.formCoveredArea || 0);
  const [formBedrooms, setFormBedrooms] = useState<number>(initialData.formBedrooms || 0);
  const [formBathrooms, setFormBathrooms] = useState<number>(initialData.formBathrooms || 0);
  const [formGarage, setFormGarage] = useState<number>(initialData.formGarage || 0);
  const [formFloors, setFormFloors] = useState<number>(initialData.formFloors || 0);
  const [formBuildTimeMonths, setFormBuildTimeMonths] = useState<number>(
    initialData.formBuildTimeMonths || 0
  );
  const [formEnergyRating, setFormEnergyRating] = useState<'A+' | 'A' | 'B'>(
    initialData.formEnergyRating || 'A+'
  );
  const [formLocationZone, setFormLocationZone] = useState(initialData.formLocationZone || '');
  const [formHeroImage, setFormHeroImage] = useState(initialData.formHeroImage || '');
  const [formGalleryImages, setFormGalleryImages] = useState<string[]>(
    Array.isArray(initialData.formGalleryImages) ? initialData.formGalleryImages : []
  );
  const [uploadingGalleryIndex, setUploadingGalleryIndex] = useState(false);
  const [formDescription, setFormDescription] = useState(initialData.formDescription || '');
  const [formFeaturesText, setFormFeaturesText] = useState(initialData.formFeaturesText || '');
  const [showListingSuggestions, setShowListingSuggestions] = useState(false);

  // Floor Plans State
  const [formFloorPlans, setFormFloorPlans] = useState<FloorPlan[]>(
    Array.isArray(initialData.formFloorPlans) ? initialData.formFloorPlans : []
  );
  const [uploadingPlanIndex, setUploadingPlanIndex] = useState<number | null>(null);

  // Amenidades dinámicas: lista libre de etiquetas + sugerencias cargadas
  // de las propiedades existentes (dinámico, no estático).
  const [formAmenitiesList, setFormAmenitiesList] = useState<string[]>(
    Array.isArray(initialData.formAmenitiesList) ? initialData.formAmenitiesList : []
  );
  const [amenityInput, setAmenityInput] = useState('');

  const addAmenity = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setFormAmenitiesList((prev) =>
      prev.some((a) => a.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    setAmenityInput('');
  };

  const removeAmenity = (name: string) => {
    setFormAmenitiesList((prev) => prev.filter((a) => a !== name));
  };

  const amenitySuggestions = useMemo(
    () =>
      Array.from(
        new Set([
          'Piscina Infinity',
          'Jardín Paisajístico',
          'Paneles Solares',
          'Domótica Inteligente',
          'Rooftop / Solarium',
          'Quincho / Parrilla',
          'Ascensor Privado',
          'Gimnasio',
          'Sala de Cine',
          'Cava de Vinos',
          'Jacuzzi Exterior',
          'Cocina Gourmet',
          'Suite Master con Walk-in',
          'Terraza Panorámica',
          'Estacionamiento Techado',
          'Cisterna 10,000 Lts',
          'Smart Home',
          'Cámaras de Seguridad',
          'Turbo Jet',
          'Chimenea Central',
          'Gimnasio Climatizado',
          'Bar',
          'BBQ',
          'Portón Eléctrico',
          'Planta Eléctrica',
          'Intercom y Seguridad',
          'Topes de Cuarzo',
          'Porcelanato',
          'Walk-in Closet',
          ...houses.flatMap((h) => h.amenitiesList || []),
        ])
      ).filter(Boolean),
    [houses]
  );

  // Mantiene sincronizados los campos USD/DOP: al escribir en una moneda se
  // recalcula automáticamente la otra (1 USD = DOP_PER_USD pesos).
  // Marca un campo financiero como editado a mano para que el auto-cálculo no lo
  // sobreescriba al cambiar el Precio Total. El admin siempre puede volver a
  // editarlo; una edición manual rompe la cascada de ese campo.
  const markOverride = (field: string) => setAutoOverrides((prev) => new Set(prev).add(field));

  const handlePriceFieldChange = (currency: 'USD' | 'DOP', rawValue: string) => {
    const val = Number(rawValue) || 0;
    const pct = (Number(initialPercent) || 0) / 100;
    let usd: number;
    let dop: number;
    if (currency === 'USD') {
      usd = val;
      dop = Math.round(val * DOP_PER_USD);
    } else {
      dop = val;
      usd = Math.round(val / DOP_PER_USD);
    }
    setFormPriceUSD(usd);
    setFormPriceDOP(dop);

    // Cascada automática: al escribir el Precio Total se recalculan los campos
    // derivados (Inicial, Cuota, Depósito) con su fórmula, salvo que el admin los
    // haya editado a mano (autoOverrides). El admin siempre puede editarlos.

    // Precio Inicial en VENTA = porcentaje configurado del total (20% por defecto).
    if (isVentaLike && !autoOverrides.has('initial')) {
      const iniUsd = Math.round(usd * pct);
      const iniDop = Math.round(dop * pct);
      setFormSeparationPriceUSD(iniUsd);
      setFormSeparationPriceDOP(iniDop);
    }

    // Cuota de financiación (VENTA): resto = total − inicial y sobre ese resto se
    // aplica la amortización francesa (interés) según la tasa y el nº de cuotas.
    if (
      isVentaLike &&
      (Number(formInstallmentCount) || 0) > 0 &&
      !autoOverrides.has('installment')
    ) {
      const restoUsd = Math.round(usd * (1 - pct));
      const restoDop = Math.round(dop * (1 - pct));
      const rate = Number(formFinancingInterestRate) || 0;
      const n = Number(formInstallmentCount) || 0;
      const planUsd = computeAmortization(restoUsd, rate, n);
      const planDop = computeAmortization(restoDop, rate, n);
      setFormInstallmentPriceUSD(Math.round(planUsd.cuota));
      setFormInstallmentPriceDOP(Math.round(planDop.cuota));
    }

    // Depósito de Alquiler: si hay meses configurados y no fue editado a mano, se
    // calcula como renta × meses.
    if (isAlquilerLike && (Number(formDepositMonths) || 0) > 0 && !autoOverrides.has('deposit')) {
      const months = Number(formDepositMonths) || 0;
      setFormDepositPriceUSD(Math.round(usd * months));
      setFormDepositPriceDOP(Math.round(dop * months));
    }
  };

  const handleSeparationPriceFieldChange = (currency: 'USD' | 'DOP', rawValue: string) => {
    markOverride('initial');
    const val = Number(rawValue) || 0;
    if (currency === 'USD') {
      setFormSeparationPriceUSD(val);
      setFormSeparationPriceDOP(Math.round(val * DOP_PER_USD));
    } else {
      setFormSeparationPriceDOP(val);
      setFormSeparationPriceUSD(Math.round(val / DOP_PER_USD));
    }
  };

  // Recalcula el Precio Inicial como el porcentaje configurado del Precio Total
  // (aplica a operaciones de VENTA). Se dispara al cambiar el porcentaje, el
  // precio total o el tipo de operación. El admin siempre puede editarlo a mano.
  // También re-dispara la cascada de Cuota y Depósito como al cambiar el total.
  const recalcInitialFromTotal = (pct: number) => {
    const totalUsd =
      Number(formPriceUSD) > 0
        ? Number(formPriceUSD)
        : Math.round((Number(formPriceDOP) || 0) / DOP_PER_USD);
    const totalDop =
      Number(formPriceDOP) > 0 ? Number(formPriceDOP) : Math.round(totalUsd * DOP_PER_USD);
    const ratio = Math.min(1, Math.max(0.01, (Number(pct) || 20) / 100));
    if (!autoOverrides.has('initial')) {
      setFormSeparationPriceUSD(Math.round(totalUsd * ratio));
      setFormSeparationPriceDOP(Math.round(totalDop * ratio));
    }
    // Cuota y depósito siguen la misma cascada que el cambio de precio total.
    if (
      isVentaLike &&
      (Number(formInstallmentCount) || 0) > 0 &&
      !autoOverrides.has('installment')
    ) {
      const rate = Number(formFinancingInterestRate) || 0;
      const n = Number(formInstallmentCount) || 0;
      const restoUsd = Math.round(totalUsd * (1 - ratio));
      const restoDop = Math.round(totalDop * (1 - ratio));
      setFormInstallmentPriceUSD(Math.round(computeAmortization(restoUsd, rate, n).cuota));
      setFormInstallmentPriceDOP(Math.round(computeAmortization(restoDop, rate, n).cuota));
    }
    if (isAlquilerLike && (Number(formDepositMonths) || 0) > 0 && !autoOverrides.has('deposit')) {
      const months = Number(formDepositMonths) || 0;
      setFormDepositPriceUSD(Math.round(totalUsd * months));
      setFormDepositPriceDOP(Math.round(totalDop * months));
    }
  };

  // Resumen de pago en vivo: toma el Precio Total, aplica el porcentaje del campo
  // "% del total" y de ahí salen el Inicial y el Resto a financiar. Si hay cuotas
  // configuradas, además sugiere la cuota = Resto ÷ N cuotas.
  const paymentSummary = useMemo(() => {
    const totalUsd =
      Number(formPriceUSD) > 0
        ? Number(formPriceUSD)
        : Math.round((Number(formPriceDOP) || 0) / DOP_PER_USD);
    const totalDop =
      Number(formPriceDOP) > 0 ? Number(formPriceDOP) : Math.round(totalUsd * DOP_PER_USD);
    const total = priceCurrency === 'DOP' ? totalDop : totalUsd;
    const pct = Math.min(100, Math.max(1, Number(initialPercent) || 20));
    const manualUsd = Number(formSeparationPriceUSD) || 0;
    const manualDop = Number(formSeparationPriceDOP) || 0;
    const initial =
      priceCurrency === 'DOP'
        ? manualDop > 0
          ? manualDop
          : Math.round((totalDop * pct) / 100)
        : manualUsd > 0
          ? manualUsd
          : Math.round((totalUsd * pct) / 100);
    const resto = Math.max(0, total - initial);
    const cuotas = Number(formInstallmentCount) || 0;
    const cuotaSugerida = cuotas > 0 ? Math.round(resto / cuotas) : null;
    return {
      totalUsd,
      totalDop,
      total,
      pct,
      initial,
      resto,
      cuotas,
      cuotaSugerida,
      currency: priceCurrency,
    };
  }, [
    priceCurrency,
    formPriceUSD,
    formPriceDOP,
    formSeparationPriceUSD,
    formSeparationPriceDOP,
    initialPercent,
    formInstallmentCount,
  ]);

  // Un Solar se comporta como Venta o como Alquiler según la plantilla elegida.
  // Estos booleanos reemplazan los checks "formListingType === 'Venta'/'Alquiler'"
  // en todo el form para que el Solar respete su plantilla financiera.
  const isVentaLike =
    formListingType === 'Venta' ||
    (formListingType === 'Solar' && formListingTemplate !== 'alquiler');
  const isAlquilerLike =
    formListingType === 'Alquiler' ||
    (formListingType === 'Solar' && formListingTemplate === 'alquiler');

  // Plan de financiamiento en vivo: toma el Resto a financiar, aplica la tasa de
  // interés (amortización francesa) y con el número de cuotas obtiene el valor de
  // cada cuota y el precio financiado total CON interés. Se muestra en el panel
  // del admin y alimenta el botón "Aplicar cuota a los campos".
  const financingPlan = useMemo(() => {
    if (paymentSummary.total <= 0 || paymentSummary.cuotas <= 0 || paymentSummary.resto <= 0) {
      return null;
    }
    const rate = formFinancingInterestRate || 0;
    const usdResto =
      paymentSummary.currency === 'USD'
        ? paymentSummary.resto
        : Math.round(paymentSummary.resto / DOP_PER_USD);
    const dopResto =
      paymentSummary.currency === 'DOP'
        ? paymentSummary.resto
        : Math.round(paymentSummary.resto * DOP_PER_USD);
    return {
      usd: computeAmortization(usdResto, rate, paymentSummary.cuotas),
      dop: computeAmortization(dopResto, rate, paymentSummary.cuotas),
      rate,
      currency: paymentSummary.currency,
    };
  }, [paymentSummary, formFinancingInterestRate]);

  const handleReservationPriceFieldChange = (currency: 'USD' | 'DOP', rawValue: string) => {
    markOverride('reservation');
    const val = Number(rawValue) || 0;
    if (currency === 'USD') {
      setFormReservationPriceUSD(val);
      setFormReservationPriceDOP(Math.round(val * DOP_PER_USD));
    } else {
      setFormReservationPriceDOP(val);
      setFormReservationPriceUSD(Math.round(val / DOP_PER_USD));
    }
  };

  const handleInstallmentPriceFieldChange = (currency: 'USD' | 'DOP', rawValue: string) => {
    markOverride('installment');
    const val = Number(rawValue) || 0;
    if (currency === 'USD') {
      setFormInstallmentPriceUSD(val);
      setFormInstallmentPriceDOP(Math.round(val * DOP_PER_USD));
    } else {
      setFormInstallmentPriceDOP(val);
      setFormInstallmentPriceUSD(Math.round(val / DOP_PER_USD));
    }
  };

  const handleDepositPriceFieldChange = (currency: 'USD' | 'DOP', rawValue: string) => {
    markOverride('deposit');
    const val = Number(rawValue) || 0;
    if (currency === 'USD') {
      setFormDepositPriceUSD(val);
      setFormDepositPriceDOP(Math.round(val * DOP_PER_USD));
    } else {
      setFormDepositPriceDOP(val);
      setFormDepositPriceUSD(Math.round(val / DOP_PER_USD));
    }
  };

  // Cambio de "meses de depósito" en Alquiler: recalcula el depósito = renta × meses
  // (salvo que el admin lo haya fijado a mano).
  const handleDepositMonthsChange = (raw: string) => {
    const months = Number(raw) || 0;
    setFormDepositMonths(months);
    if (months > 0 && !autoOverrides.has('deposit')) {
      const usd = Number(formPriceUSD) || Math.round((Number(formPriceDOP) || 0) / DOP_PER_USD);
      const dop = Number(formPriceDOP) || Math.round((Number(formPriceUSD) || 0) * DOP_PER_USD);
      setFormDepositPriceUSD(Math.round(usd * months));
      setFormDepositPriceDOP(Math.round(dop * months));
    }
  };

  // Cambio del nº de cuotas en VENTA: recalcula la cuota = amortización(resto,
  // tasa, cuotas) salvo que el admin la haya fijado a mano.
  const handleInstallmentCountChange = (raw: string) => {
    const count = Number(raw) || 0;
    setFormInstallmentCount(count);
    if (count > 0 && isVentaLike && !autoOverrides.has('installment')) {
      const totalUsd =
        Number(formPriceUSD) || Math.round((Number(formPriceDOP) || 0) / DOP_PER_USD);
      const totalDop =
        Number(formPriceDOP) || Math.round((Number(formPriceUSD) || 0) * DOP_PER_USD);
      const pct = (Number(initialPercent) || 20) / 100;
      const rate = Number(formFinancingInterestRate) || 0;
      const restoUsd = Math.round(totalUsd * (1 - pct));
      const restoDop = Math.round(totalDop * (1 - pct));
      setFormInstallmentPriceUSD(Math.round(computeAmortization(restoUsd, rate, count).cuota));
      setFormInstallmentPriceDOP(Math.round(computeAmortization(restoDop, rate, count).cuota));
    }
  };

  // Cambio de la tasa de interés en VENTA: recalcula la cuota (misma lógica).
  const handleFinancingRateChange = (raw: string) => {
    const rate = Number(raw) || 0;
    setFormFinancingInterestRate(rate);
    if (
      (Number(formInstallmentCount) || 0) > 0 &&
      isVentaLike &&
      !autoOverrides.has('installment')
    ) {
      const totalUsd =
        Number(formPriceUSD) || Math.round((Number(formPriceDOP) || 0) / DOP_PER_USD);
      const totalDop =
        Number(formPriceDOP) || Math.round((Number(formPriceUSD) || 0) * DOP_PER_USD);
      const pct = (Number(initialPercent) || 20) / 100;
      const n = Number(formInstallmentCount) || 0;
      const restoUsd = Math.round(totalUsd * (1 - pct));
      const restoDop = Math.round(totalDop * (1 - pct));
      setFormInstallmentPriceUSD(Math.round(computeAmortization(restoUsd, rate, n).cuota));
      setFormInstallmentPriceDOP(Math.round(computeAmortization(restoDop, rate, n).cuota));
    }
  };

  // Autosave Form State to localStorage on every change (con debounce para no
  // escribir a cada tecla y mantener la app fluida).
  const autosaveTimer = useRef<number | null>(null);
  const latestFormSnapshot = useRef('');

  useEffect(() => {
    const formDataToSave = {
      editingHouseId,
      formTitle,
      formSubtitle,
      formCode,
      formStyle,
      formListingType,
      formListingTemplate,
      formPriceAdjustable,
      formPriceBaseRate,
      formCity,
      formMapLink,
      formBuildStatus,
      formPriceUSD,
      formPriceDOP,
      priceCurrency,
      formSeparationPriceUSD,
      formSeparationPriceDOP,
      separationCurrency,
      initialPercent,
      formReservationPriceUSD,
      formReservationPriceDOP,
      reservationCurrency,
      formInstallmentCount,
      formInstallmentPriceUSD,
      formInstallmentPriceDOP,
      installmentCurrency,
      formDeliveryDate,
      formDepositPriceUSD,
      formDepositPriceDOP,
      depositCurrency,
      formDepositNote,
      formFinancingInterestRate,
      formRentPeriod,
      formLeaseTermMonths,
      formDepositMonths,
      formRentIncludes,
      formTotalArea,
      formCoveredArea,
      formBedrooms,
      formBathrooms,
      formGarage,
      formFloors,
      formBuildTimeMonths,
      formEnergyRating,
      formLocationZone,
      formHeroImage,
      formGalleryImages,
      formDescription,
      formFeaturesText,
      formFloorPlans,
      formAmenitiesList,
    };
    latestFormSnapshot.current = JSON.stringify(formDataToSave);
    if (autosaveTimer.current !== null) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem('duran_admin_form_autosave', latestFormSnapshot.current);
      } catch {
        // Si el almacenamiento está lleno o no disponible, ignoramos sin romper.
      }
    }, 400);
    return () => {
      if (autosaveTimer.current !== null) window.clearTimeout(autosaveTimer.current);
    };
  }, [
    editingHouseId,
    formTitle,
    formSubtitle,
    formCode,
    formStyle,
    formListingType,
    formListingTemplate,
    formPriceAdjustable,
    formPriceBaseRate,
    formCity,
    formMapLink,
    formBuildStatus,
    formPriceUSD,
    formPriceDOP,
    priceCurrency,
    formSeparationPriceUSD,
    formSeparationPriceDOP,
    separationCurrency,
    initialPercent,
    formReservationPriceUSD,
    formReservationPriceDOP,
    reservationCurrency,
    formInstallmentCount,
    formInstallmentPriceUSD,
    formInstallmentPriceDOP,
    installmentCurrency,
    formDeliveryDate,
    formDepositPriceUSD,
    formDepositPriceDOP,
    depositCurrency,
    formDepositNote,
    formFinancingInterestRate,
    formRentPeriod,
    formLeaseTermMonths,
    formDepositMonths,
    formRentIncludes,
    formTotalArea,
    formCoveredArea,
    formBedrooms,
    formBathrooms,
    formGarage,
    formFloors,
    formBuildTimeMonths,
    formEnergyRating,
    formLocationZone,
    formHeroImage,
    formGalleryImages,
    formDescription,
    formFeaturesText,
    formFloorPlans,
    formAmenitiesList,
  ]);

  // Status message
  const [formStatus, setFormStatus] = useState<{
    loading?: boolean;
    success?: boolean;
    message?: string;
  }>({});
  const [uploadingImage, setUploadingImage] = useState(false);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [uploadingGallery, setUploadingGallery] = useState(false);

  // AI Autofill State
  const [aiFillOpen, setAiFillOpen] = useState(false);
  const [aiFillText, setAiFillText] = useState('');
  const [aiFilling, setAiFilling] = useState(false);
  const [aiFillMessage, setAiFillMessage] = useState<{ success: boolean; message: string } | null>(
    null
  );

  // Convierte a número aceptando strings ("3", "RD$ 8,500,000", "150 m²") o números.
  // Retorna null si no hay un valor numérico válido.
  // Convierte a número aceptando strings ("3", "RD$ 8,500,000", "150 m²") o números.
  // Retorna el valor entero redondeado.
  const toInt = (v: any): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? Math.round(n) : null;
  };

  const setNumeric = (value: any, setter: (n: number) => void) => {
    const n = toInt(value);
    if (n !== null && n > 0) setter(n);
  };

  // Igual que setNumeric pero conserva decimales (ej. 3.5 baños).
  const setDecimal = (value: any, setter: (n: number) => void) => {
    if (value === null || value === undefined || value === '') return;
    const n =
      typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(n) && n > 0) setter(n);
  };

  const applyAiProject = (p: any) => {
    if (!p) return;
    if (p.title) setFormTitle(String(p.title));
    if (p.subtitle) setFormSubtitle(String(p.subtitle));
    if (p.code) setFormCode(String(p.code));
    if (p.style) setFormStyle(String(p.style) as HouseStyle);
    if (p.listingType) setFormListingType(String(p.listingType));
    if (p.priceCurrency === 'USD' || p.priceCurrency === 'DOP') setPriceCurrency(p.priceCurrency);
    if (p.separationCurrency === 'USD' || p.separationCurrency === 'DOP')
      setSeparationCurrency(p.separationCurrency);
    if (p.initialCurrency === 'USD' || p.initialCurrency === 'DOP')
      setSeparationCurrency(p.initialCurrency);
    if (p.reservationCurrency === 'USD' || p.reservationCurrency === 'DOP')
      setReservationCurrency(p.reservationCurrency);
    if (p.installmentCurrency === 'USD' || p.installmentCurrency === 'DOP')
      setInstallmentCurrency(p.installmentCurrency);
    if (p.city) setFormCity(String(p.city));
    const mapLink = p.mapLink || p.mapsLink || p.map_link || p.mapUrl;
    if (mapLink) setFormMapLink(String(mapLink).trim());
    const autoUsd = toInt(p.priceEstimateUSD);
    const autoDop = toInt(p.priceEstimateDOP);
    const usdFinal = autoUsd || (autoDop ? Math.round(autoDop / DOP_PER_USD) : 0);
    const dopFinal = autoDop || (autoUsd ? Math.round(autoUsd * DOP_PER_USD) : 0);
    if (usdFinal > 0) setFormPriceUSD(usdFinal);
    if (dopFinal > 0) setFormPriceDOP(dopFinal);
    const sepUsdVal = toInt(p.separationPriceUSD) || toInt(p.initialPriceUSD);
    const sepDopVal = toInt(p.separationPriceDOP) || toInt(p.initialPriceDOP);
    const sepUsdFinal = sepUsdVal || (sepDopVal ? Math.round(sepDopVal / DOP_PER_USD) : 0);
    const sepDopFinal = sepDopVal || (sepUsdVal ? Math.round(sepUsdVal * DOP_PER_USD) : 0);
    if (sepUsdFinal > 0) setFormSeparationPriceUSD(sepUsdFinal);
    if (sepDopFinal > 0) setFormSeparationPriceDOP(sepDopFinal);
    const resUsdVal = toInt(p.reservationPriceUSD);
    const resDopVal = toInt(p.reservationPriceDOP);
    const resUsdFinal = resUsdVal || (resDopVal ? Math.round(resDopVal / DOP_PER_USD) : 0);
    const resDopFinal = resDopVal || (resUsdVal ? Math.round(resUsdVal * DOP_PER_USD) : 0);
    if (resUsdFinal > 0) setFormReservationPriceUSD(resUsdFinal);
    if (resDopFinal > 0) setFormReservationPriceDOP(resDopFinal);
    setNumeric(p.installmentCount, setFormInstallmentCount);
    const instUsdVal = toInt(p.installmentPriceUSD);
    const instDopVal = toInt(p.installmentPriceDOP);
    const instUsdFinal = instUsdVal || (instDopVal ? Math.round(instDopVal / DOP_PER_USD) : 0);
    const instDopFinal = instDopVal || (instUsdVal ? Math.round(instUsdVal * DOP_PER_USD) : 0);
    if (instUsdFinal > 0) setFormInstallmentPriceUSD(instUsdFinal);
    if (instDopFinal > 0) setFormInstallmentPriceDOP(instDopFinal);
    if (p.deliveryDate) setFormDeliveryDate(String(p.deliveryDate));
    if (p.depositCurrency === 'USD' || p.depositCurrency === 'DOP')
      setDepositCurrency(p.depositCurrency);
    const depUsdVal = toInt(p.depositPriceUSD);
    const depDopVal = toInt(p.depositPriceDOP);
    const depUsdFinal = depUsdVal || (depDopVal ? Math.round(depDopVal / DOP_PER_USD) : 0);
    const depDopFinal = depDopVal || (depUsdVal ? Math.round(depUsdVal * DOP_PER_USD) : 0);
    if (depUsdFinal > 0) setFormDepositPriceUSD(depUsdFinal);
    if (depDopFinal > 0) setFormDepositPriceDOP(depDopFinal);
    if (p.depositNote) setFormDepositNote(String(p.depositNote));
    setNumeric(p.financingInterestRate, setFormFinancingInterestRate);
    if (p.rentPeriod) setFormRentPeriod(String(p.rentPeriod));
    setNumeric(p.leaseTermMonths, setFormLeaseTermMonths);
    setNumeric(p.depositMonths, setFormDepositMonths);
    if (p.rentIncludes) setFormRentIncludes(String(p.rentIncludes));
    setNumeric(p.totalAreaM2, setFormTotalArea);
    setNumeric(p.coveredAreaM2, setFormCoveredArea);
    setNumeric(p.bedrooms, setFormBedrooms);
    setDecimal(p.bathrooms, setFormBathrooms);
    setNumeric(p.garageCapacity, setFormGarage);
    setNumeric(p.floors, setFormFloors);
    setNumeric(p.buildTimeMonths, setFormBuildTimeMonths);
    if (['A+', 'A', 'B'].includes(p.energyRating)) setFormEnergyRating(p.energyRating);
    if (p.buildStatus) setFormBuildStatus(String(p.buildStatus) as BuildStatus);
    if (p.locationZone) setFormLocationZone(String(p.locationZone));
    if (p.description) setFormDescription(String(p.description));
    if (Array.isArray(p.features) && p.features.length > 0)
      setFormFeaturesText(p.features.map(String).join('\n'));
    if (p.amenitiesList || p.amenities) {
      const aiAmenities: string[] = [];
      if (Array.isArray(p.amenitiesList)) aiAmenities.push(...p.amenitiesList.map(String));
      if (p.amenities && typeof p.amenities === 'object') {
        const flagMap: Record<string, string> = {
          hasPool: 'Piscina Infinity',
          hasGarden: 'Jardín Paisajístico',
          hasSolarPanels: 'Paneles Solares',
          hasDomotics: 'Domótica Inteligente',
          hasRooftop: 'Rooftop / Solarium',
          hasQuinchoBBQ: 'Quincho / Parrilla',
          hasSuiteMaster: 'Suite Master con Walk-in',
        };
        Object.entries(p.amenities).forEach(([key, val]) => {
          if (val === true && flagMap[key]) aiAmenities.push(flagMap[key]);
        });
      }
      if (aiAmenities.length > 0) setFormAmenitiesList(aiAmenities);
    }
    if (Array.isArray(p.floorPlans) && p.floorPlans.length > 0) setFormFloorPlans(p.floorPlans);
  };

  const handleAiFill = async () => {
    if (!aiFillText.trim()) {
      alert('Pega primero el texto o descripción de la propiedad.');
      return;
    }
    setAiFilling(true);
    setAiFillMessage(null);
    try {
      const res = await fetch('/api/ai-fill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: aiFillText }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.projects) || data.projects.length === 0) {
        throw new Error(data.error || data.message || 'No se pudo extraer el proyecto.');
      }
      applyAiProject(data.projects[0]);
      setAiFillMessage({
        success: true,
        message: 'Campos completados con IA. Revisa y ajusta lo que falte.',
      });
    } catch (err: any) {
      setAiFillMessage({
        success: false,
        message: err?.message || 'No se pudo analizar el texto.',
      });
    } finally {
      setAiFilling(false);
    }
  };

  // Handle Image Upload to Supabase Storage (multi-select: la primera se usa
  // como principal y el resto se agregan automáticamente a la galería)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setUploadingImage(true);
    const results = await Promise.all(files.map((file: File) => uploadHouseImage(file)));
    setUploadingImage(false);

    const newUrls = results.filter((r) => r.url).map((r) => r.url as string);
    const failed = results.find((r) => !r.url);
    if (failed) alert(`Error al subir imagen: ${failed.error || 'No se pudo subir'}`);

    if (newUrls.length > 0) {
      setFormHeroImage(newUrls[0]);
      if (newUrls.length > 1) {
        setFormGalleryImages((prev) => [...prev.filter(Boolean), ...newUrls.slice(1)]);
      }
    }
  };

  // Handle Gallery Image Upload (multiple files) to Supabase Storage
  const handleGalleryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setUploadingGallery(true);
    const newUrls: string[] = [];
    for (const file of files as File[]) {
      const res = await uploadHouseImage(file);
      if (res.url) {
        newUrls.push(res.url);
      } else {
        alert(`Error al subir imagen de galería: ${res.error || 'No se pudo subir'}`);
      }
    }
    setUploadingGallery(false);

    if (newUrls.length > 0) {
      setFormGalleryImages((prev) => [...prev.filter(Boolean), ...newUrls]);
    }
  };

  const handleAddGalleryUrl = () => {
    const url = galleryUrlInput.trim();
    if (!url) return;
    setFormGalleryImages((prev) => [...prev.filter(Boolean), url]);
    setGalleryUrlInput('');
  };

  const handleRemoveGalleryImage = (index: number) => {
    setFormGalleryImages((prev) => prev.filter((_, i) => i !== index));
  };

  // Handle Floor Plan File Upload (Image or PDF)
  const handleFloorPlanFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    index: number
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingPlanIndex(index);
    const res = await uploadHouseImage(file);
    setUploadingPlanIndex(null);

    if (res.url) {
      const updated = [...formFloorPlans];
      updated[index].image = res.url;
      setFormFloorPlans(updated);
    } else {
      alert(`Error al subir archivo de plano: ${res.error || 'No se pudo subir'}`);
    }
  };

  // Populate form for editing
  const handleStartEdit = (house: HouseProject) => {
    setEditingHouseId(house.id);
    setFormTitle(house.title);
    setFormSubtitle(house.subtitle || '');
    setFormCode(house.code);
    setFormStyle(house.style);
    setFormListingType(house.listingType || 'Venta');
    setFormListingTemplate(
      house.listingType === 'Solar' && house.listingTemplate ? house.listingTemplate : 'venta'
    );
    setFormPriceAdjustable(Boolean(house.priceAdjustable));
    setFormPriceBaseRate(Number(house.priceBaseRate) || 0);
    setFormCity(house.city || '');
    setFormMapLink((house as any).mapLink || '');
    setFormBuildStatus(house.buildStatus || 'Proyecto / En Plano');
    setFormTotalUnits(house.totalUnits || 0);
    setFormUnitTypes(Array.isArray(house.unitTypes) ? house.unitTypes.join(', ') : '');
    setFormAvailableUnits(house.availableUnits ?? 0);
    setFormPreSaleDeadline(house.preSaleDeadline || '');
    setFormTestimonials(Array.isArray(house.testimonials) ? house.testimonials : []);
    setFormPriceUSD(house.priceEstimateUSD);
    setFormPriceDOP(house.priceEstimateDOP || Math.round(house.priceEstimateUSD * DOP_PER_USD));
    setPriceCurrency(house.priceCurrency || (house.listingType === 'Venta' ? 'USD' : 'DOP'));
    setFormSeparationPriceUSD(house.separationPriceUSD || house.initialPriceUSD || 0);
    setFormSeparationPriceDOP(
      house.separationPriceDOP ||
        house.initialPriceDOP ||
        (house.separationPriceUSD || house.initialPriceUSD
          ? Math.round((house.separationPriceUSD || house.initialPriceUSD || 0) * DOP_PER_USD)
          : 0)
    );
    setSeparationCurrency(house.separationCurrency || house.initialCurrency || 'USD');

    // Deriva el porcentaje del Precio Inicial a partir del inicial y el precio
    // total reales de la obra (para que el campo "% del total" muestre el valor
    // que se usó al publicarla).
    const editTotalUsd =
      house.priceEstimateUSD || Math.round((house.priceEstimateDOP || 0) / DOP_PER_USD);
    const editInitialUsd = house.separationPriceUSD || house.initialPriceUSD || 0;
    if (editTotalUsd > 0 && editInitialUsd > 0) {
      setInitialPercent(
        Math.min(100, Math.max(1, Math.round((editInitialUsd / editTotalUsd) * 100)))
      );
    } else {
      setInitialPercent(20);
    }
    setFormReservationPriceUSD(house.reservationPriceUSD || 0);
    setFormReservationPriceDOP(
      house.reservationPriceDOP ||
        (house.reservationPriceUSD ? Math.round(house.reservationPriceUSD * DOP_PER_USD) : 0)
    );
    setReservationCurrency(house.reservationCurrency || 'USD');
    setFormInstallmentCount(house.installmentCount || 0);
    setFormInstallmentPriceUSD(house.installmentPriceUSD || 0);
    setFormInstallmentPriceDOP(
      house.installmentPriceDOP ||
        (house.installmentPriceUSD ? Math.round(house.installmentPriceUSD * DOP_PER_USD) : 0)
    );
    setInstallmentCurrency(house.installmentCurrency || 'USD');
    setFormDeliveryDate(house.deliveryDate || '');
    setFormDepositPriceUSD(house.depositPriceUSD || 0);
    setFormDepositPriceDOP(
      house.depositPriceDOP ||
        (house.depositPriceUSD ? Math.round(house.depositPriceUSD * DOP_PER_USD) : 0)
    );
    setDepositCurrency(house.depositCurrency || 'DOP');
    setFormDepositNote(house.depositNote || '');
    setFormFinancingInterestRate(house.financingInterestRate || 0);
    setFormRentPeriod(house.rentPeriod || 'mensual');
    setFormLeaseTermMonths(house.leaseTermMonths || 0);
    setFormDepositMonths(house.depositMonths || 0);
    setFormUnits(Array.isArray(house.units) ? house.units : []);
    setFormRentIncludes(house.rentIncludes || '');
    setFormTotalArea(house.totalAreaM2);
    setFormCoveredArea(house.coveredAreaM2);
    setFormBedrooms(house.bedrooms);
    setFormBathrooms(house.bathrooms);
    setFormGarage(house.garageCapacity);
    setFormFloors(house.floors);
    setFormBuildTimeMonths(house.buildTimeMonths);
    setFormEnergyRating(house.energyRating);
    setFormLocationZone(house.locationZone);
    setFormHeroImage(house.heroImage);
    setFormGalleryImages(
      Array.isArray(house.galleryImages) ? house.galleryImages : [house.heroImage]
    );
    setFormDescription(house.description);
    setFormFeaturesText(Array.isArray(house.features) ? house.features.join('\n') : '');

    if (house.floorPlans && house.floorPlans.length > 0) {
      setFormFloorPlans(house.floorPlans);
    }

    // Amenidades: si la propiedad ya tiene lista propia la usamos; si no,
    // reconstruimos desde las casillas booleanas que tenga guardadas.
    const legacyFlagMap: Record<string, string> = {
      hasPool: 'Piscina Infinity',
      hasGarden: 'Jardín Paisajístico',
      hasSolarPanels: 'Paneles Solares',
      hasDomotics: 'Domótica Inteligente',
      hasRooftop: 'Rooftop / Solarium',
      hasSuiteMaster: 'Suite Master con Walk-in',
      hasQuinchoBBQ: 'Quincho / Parrilla',
    };
    const mergedTags = new Set<string>(
      Array.isArray(house.amenitiesList) ? house.amenitiesList : []
    );
    if (house.amenities) {
      Object.entries(house.amenities).forEach(([key, val]) => {
        if (val === true && legacyFlagMap[key]) mergedTags.add(legacyFlagMap[key]);
      });
    }
    setFormAmenitiesList(Array.from(mergedTags));
    setAmenityInput('');

    // Detecta qué campos traen valores guardados que NO coinciden con lo que el
    // auto-cálculo generaría, y los marca como "editados a mano". Así, al cambiar
    // el precio total durante la edición, esos valores personalizados NO se
    // sobreescriben (el admin los puso a propósito).
    // Nota: derivamos el % local (igual que el setInitialPercent de arriba) porque
    // el estado initialPercent aún no se actualizó en este mismo render.
    const overrides = new Set<string>();
    const derivedPct =
      editTotalUsd > 0 && editInitialUsd > 0
        ? Math.min(100, Math.max(1, Math.round((editInitialUsd / editTotalUsd) * 100))) / 100
        : 0.2;
    const autoPct = Math.min(1, Math.max(0.01, derivedPct));
    const autoIniUsd = Math.round(editTotalUsd * autoPct);
    if (editInitialUsd > 0 && Math.abs(editInitialUsd - autoIniUsd) > 1) {
      overrides.add('initial');
    }
    if ((house.installmentCount || 0) > 0 && (house.installmentPriceUSD || 0) > 0) {
      const autoRestoUsd = Math.round(editTotalUsd * (1 - autoPct));
      const autoCuotaUsd = Math.round(
        computeAmortization(
          autoRestoUsd,
          house.financingInterestRate || 0,
          house.installmentCount || 0
        ).cuota
      );
      if (Math.abs(house.installmentPriceUSD - autoCuotaUsd) > 1) {
        overrides.add('installment');
      }
    }
    if ((house.depositMonths || 0) > 0 && (house.depositPriceUSD || 0) > 0) {
      const autoDepUsd = Math.round(editTotalUsd * (house.depositMonths || 0));
      if (Math.abs(house.depositPriceUSD - autoDepUsd) > 1) {
        overrides.add('deposit');
      }
    }
    setAutoOverrides(overrides);

    goTab('create');
  };

  // Reset form for creating new
  const handleResetForm = () => {
    setEditingHouseId(null);
    setAutoOverrides(new Set());
    setFormTitle('');
    setFormSubtitle('');
    setFormCode('');
    setFormStyle('');
    setFormListingType('');
    setFormListingTemplate('venta');
    setFormPriceAdjustable(false);
    setFormPriceBaseRate(0);
    setFormCity('');
    setFormMapLink('');
    setFormBuildStatus('');
    setFormTotalUnits(0);
    setFormUnitTypes('');
    setFormAvailableUnits(0);
    setFormPreSaleDeadline('');
    setFormTestimonials([]);
    setFormUnits([]);
    setPriceCurrency('USD');
    setFormPriceUSD(0);
    setFormPriceDOP(0);
    setSeparationCurrency('USD');
    // El % de inicial por defecto es el configurado globalmente en el panel
    // "Página Principal" (site_settings.initial_price_percent), default 20%.
    setInitialPercent(Number(siteSettings.initialPricePercent) || 20);
    setFormSeparationPriceUSD(0);
    setFormSeparationPriceDOP(0);
    setReservationCurrency('USD');
    setFormReservationPriceUSD(0);
    setFormReservationPriceDOP(0);
    setInstallmentCurrency('USD');
    setFormInstallmentCount(0);
    setFormInstallmentPriceUSD(0);
    setFormInstallmentPriceDOP(0);
    setFormDeliveryDate('');
    setDepositCurrency('DOP');
    setFormDepositPriceUSD(0);
    setFormDepositPriceDOP(0);
    setFormDepositNote('');
    setFormFinancingInterestRate(0);
    setFormRentPeriod('mensual');
    setFormLeaseTermMonths(0);
    setFormDepositMonths(0);
    setFormRentIncludes('');
    setFormTotalArea(0);
    setFormCoveredArea(0);
    setFormBedrooms(0);
    setFormBathrooms(0);
    setFormGarage(0);
    setFormFloors(0);
    setFormBuildTimeMonths(0);
    setFormEnergyRating('A+');
    setFormLocationZone('');
    setFormHeroImage('');
    setFormGalleryImages([]);
    setFormDescription('');
    setFormFeaturesText('');
    setFormFloorPlans([]);
    setFormAmenitiesList([]);
    setAmenityInput('');
    setFormStatus({});
  };

  // Save / Publish House
  const handleSubmitHouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle || !formCode) {
      alert('Por favor completa el Título y el Código de la Obra.');
      return;
    }

    // Verificar que el código no colisione con otra obra existente.
    const codeUpper = formCode.trim().toUpperCase();
    const collision = houses.find(
      (h) => h.code && h.code.trim().toUpperCase() === codeUpper && h.id !== editingHouseId
    );
    if (collision) {
      alert(
        `El código "${formCode.trim()}" ya está en uso por la obra "${collision.title}". No se puede publicar con un código duplicado.`
      );
      return;
    }

    const priceValue = priceCurrency === 'DOP' ? formPriceDOP : formPriceUSD;
    if (!priceValue || priceValue <= 0) {
      alert(
        priceCurrency === 'DOP'
          ? 'Ingresa el precio en Pesos (DOP). Sin este dato el precio se mostrará mal.'
          : 'Ingresa el precio en Dólares (USD). Sin este dato el precio se mostrará mal.'
      );
      return;
    }

    setFormStatus({ loading: true });

    const galleryArray = formGalleryImages.filter(Boolean);

    const featuresArray = formFeaturesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const refUsd = formPriceUSD || Math.round(formPriceDOP / DOP_PER_USD);
    const pricePerM2 = Math.round(refUsd / (formTotalArea || 1));

    // Regla comercial: en VENTA, si el admin no cargó un Precio Inicial se usa
    // automáticamente el porcentaje configurado (20% fijo por defecto) del
    // precio total como parte del inicial.
    const isVentaLike =
      formListingType === 'Venta' ||
      (formListingType === 'Solar' && formListingTemplate !== 'alquiler');
    const isSaleListing = isVentaLike;
    const initialPct = (Number(initialPercent) || 20) / 100;
    let initialUsd = Number(formSeparationPriceUSD) || 0;
    let initialDop = Number(formSeparationPriceDOP) || 0;
    if (isSaleListing && initialUsd === 0 && initialDop === 0) {
      if (priceCurrency === 'DOP') {
        initialDop = Math.round(Number(formPriceDOP) * initialPct);
        initialUsd = Math.round(initialDop / DOP_PER_USD);
      } else {
        initialUsd = Math.round(Number(formPriceUSD) * initialPct);
        initialDop = Math.round(initialUsd * DOP_PER_USD);
      }
    }

    const housePayload: HouseProject & { mapLink?: string } = {
      id: editingHouseId || `duran_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      title: formTitle,
      subtitle: formSubtitle || formStyle,
      code: formCode,
      style: formStyle,
      listingType: formListingType,
      listingTemplate: formListingType === 'Solar' ? formListingTemplate : undefined,
      priceAdjustable: formPriceAdjustable,
      priceBaseRate: formPriceBaseRate > 0 ? formPriceBaseRate : undefined,
      city: formCity,
      mapLink: formMapLink,
      separationPriceUSD: initialUsd > 0 ? initialUsd : undefined,
      separationPriceDOP: initialDop > 0 ? initialDop : undefined,
      initialPriceUSD: initialUsd > 0 ? initialUsd : undefined,
      initialPriceDOP: initialDop > 0 ? initialDop : undefined,
      initialCurrency: separationCurrency,
      reservationPriceUSD: Number(formReservationPriceUSD) || undefined,
      reservationPriceDOP: Number(formReservationPriceDOP) || undefined,
      reservationCurrency,
      installmentCount: Number(formInstallmentCount) || undefined,
      installmentPriceUSD: Number(formInstallmentPriceUSD) || undefined,
      installmentPriceDOP: Number(formInstallmentPriceDOP) || undefined,
      installmentCurrency,
      deliveryDate: formDeliveryDate || undefined,
      depositPriceUSD: Number(formDepositPriceUSD) || undefined,
      depositPriceDOP: Number(formDepositPriceDOP) || undefined,
      depositNote: formDepositNote || undefined,
      financingInterestRate: formFinancingInterestRate > 0 ? formFinancingInterestRate : undefined,
      rentPeriod: formRentPeriod || undefined,
      leaseTermMonths: formLeaseTermMonths > 0 ? formLeaseTermMonths : undefined,
      depositMonths: formDepositMonths > 0 ? formDepositMonths : undefined,
      rentIncludes: formRentIncludes || undefined,
      priceCurrency,
      separationCurrency,
      depositCurrency,
      priceEstimateUSD: Number(formPriceUSD),
      priceEstimateDOP: Number(formPriceDOP) || undefined,
      pricePerM2USD: pricePerM2,
      totalAreaM2: Number(formTotalArea),
      coveredAreaM2: Number(formCoveredArea),
      bedrooms: Number(formBedrooms),
      bathrooms: Number(formBathrooms),
      garageCapacity: Number(formGarage) || 0,
      floors: Number(formFloors),
      buildTimeMonths: Number(formBuildTimeMonths),
      energyRating: formEnergyRating,
      buildStatus: formBuildStatus,
      locationZone: formLocationZone,
      heroImage: formHeroImage,
      galleryImages: galleryArray.length > 0 ? galleryArray : [formHeroImage],
      description: formDescription,
      features: featuresArray,
      amenitiesList: formAmenitiesList,
      amenities: {
        hasPool: formAmenitiesList.some((a) => /piscina|pool/i.test(a)),
        hasGarden: formAmenitiesList.some((a) => /jard|garden|patio/i.test(a)),
        hasSolarPanels: formAmenitiesList.some((a) => /solar|panel/i.test(a)),
        hasDomotics: formAmenitiesList.some((a) => /domótica|domotica|smart|inteligente/i.test(a)),
        hasRooftop: formAmenitiesList.some((a) => /rooftop|solarium|terraza/i.test(a)),
        hasSuiteMaster: formAmenitiesList.some((a) => /suite/i.test(a)),
        hasQuinchoBBQ: formAmenitiesList.some((a) =>
          /quincho|parrilla|bbq|barbacoa|asador/i.test(a)
        ),
      },
      floorPlans: formFloorPlans,
      finishesOptions: {
        facade: ['Piedra natural', 'Revoque texturado', 'Hormigón visto'] as any,
        flooring: ['Porcelanato Premium', 'Madera ingeniería', 'Microcemento'] as any,
      },
      featured: true,
      totalUnits: Number(formTotalUnits) > 0 ? Number(formTotalUnits) : undefined,
      unitTypes:
        formUnitTypes.split(',').map((s) => s.trim()).filter(Boolean).length > 0
          ? formUnitTypes.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
      availableUnits: Number(formAvailableUnits) > 0 ? Number(formAvailableUnits) : undefined,
      preSaleDeadline: formPreSaleDeadline || undefined,
      testimonials: formTestimonials.length > 0 ? formTestimonials : undefined,
      units: Array.isArray(formUnits) && formUnits.length > 0 ? formUnits : undefined,
    };

    const res = await saveHouseProject(housePayload as HouseProject);

    if (res.success) {
      onHouseAdded(housePayload as HouseProject);
      setFormStatus({ success: true, message: '¡Obra guardada y publicada exitosamente!' });
      setTimeout(() => {
        goTab('catalog');
        handleResetForm();
      }, 1200);
    } else {
      setFormStatus({ success: false, message: res.message || 'Error al guardar la obra' });
    }
  };

  // Confirm Delete
  const handleConfirmDelete = async () => {
    if (!deletingHouse) return;
    setIsDeletingLoading(true);
    setDeleteStatusMessage('Eliminando...');

    const res = await deleteHouseProject(deletingHouse);
    setIsDeletingLoading(false);

    if (res.success) {
      onHouseDeleted(deletingHouse.id);
      setDeletingHouse(null);
      setDeleteStatusMessage(null);
    } else {
      setDeleteStatusMessage(`Error: ${res.message}`);
    }
  };

  // Filtered houses list for admin management
  const filteredAdminHouses = houses.filter((h) => {
    if (adminSearch.trim() !== '') {
      const term = adminSearch.toLowerCase();
      const matchTitle = h.title.toLowerCase().includes(term);
      const matchCode = h.code.toLowerCase().includes(term);
      const matchStyle = h.style.toLowerCase().includes(term);
      if (!matchTitle && !matchCode && !matchStyle) return false;
    }
    if (
      adminCityFilter !== 'Todas' &&
      (h.city || '').toLowerCase() !== adminCityFilter.toLowerCase()
    ) {
      return false;
    }
    if (adminListingFilter !== 'Todos' && (h.listingType || 'Venta') !== adminListingFilter) {
      return false;
    }
    return true;
  });

  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
      </div>
    );
  }

  if (authState === 'anonymous') {
    return <AdminLogin />;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex h-screen overflow-hidden">
      {/* Filters SVG de glow para todos los gráficos del Centro de Mando */}
      <GlowDefs />

      {/* ─── Barra lateral (escritorio) ─── */}
      <aside className="w-60 shrink-0 bg-slate-900/80 border-r border-slate-800 hidden md:flex flex-col py-5 overflow-y-auto">
        <div className="px-5 pb-5">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-lg shadow-blue-600/30">
              <Building2 className="w-4 h-4 text-white" />
            </span>
            <div>
              <h1 className="text-sm font-black text-white tracking-tight leading-none">DURÁN</h1>
              <p className="text-[10px] text-slate-400 font-semibold mt-1">Centro de Mando</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-5 px-3 overflow-y-auto">
          <div>
            <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
              Panel
            </p>
            <SidebarItem
              icon={TrendingUp}
              label="Dashboard"
              active={activeSection === 'dashboard'}
              onClick={() => {
                setActiveSection('dashboard');
                setIsMobileMenuOpen(false);
              }}
            />
          </div>

          <div>
            <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
              Gestión de Obras
            </p>
            <div className="space-y-0.5">
              <SidebarItem
                icon={Building2}
                label="Catálogo de Obras"
                badge={houses.length}
                active={activeSection === 'catalog'}
                onClick={() => {
                  goTab('catalog');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={PlusCircle}
                label="Nueva Obra"
                active={activeSection === 'create'}
                onClick={() => {
                  handleResetForm();
                  goTab('create');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={Sparkles}
                label="Carga Masiva IA"
                active={activeSection === 'bulk'}
                onClick={() => {
                  goTab('bulk');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={ImageIcon}
                label="Página Principal"
                active={activeSection === 'landing'}
                onClick={() => {
                  goTab('landing');
                  setIsMobileMenuOpen(false);
                }}
              />
            </div>
          </div>

          <div>
            <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
              Análisis
            </p>
            <div className="space-y-0.5">
              <SidebarItem
                icon={Eye}
                label="Interés"
                active={activeSection === 'interes'}
                onClick={() => {
                  setActiveSection('interes');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={Percent}
                label="Conversión"
                active={activeSection === 'conversion'}
                onClick={() => {
                  setActiveSection('conversion');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={Users}
                label="Leads"
                active={activeSection === 'leads'}
                onClick={() => {
                  setActiveSection('leads');
                  setIsMobileMenuOpen(false);
                }}
              />
              <SidebarItem
                icon={Bell}
                label="Alertas"
                active={activeSection === 'correos'}
                onClick={() => setActiveSection('correos')}
              />
              <SidebarItem
                icon={Layers}
                label="Suscriptores"
                active={activeSection === 'suscriptores'}
                onClick={() => setActiveSection('suscriptores')}
              />
              <SidebarItem
                icon={Building2}
                label="Propiedades"
                active={activeSection === 'propiedades'}
                onClick={() => setActiveSection('propiedades')}
              />
              <SidebarItem
                icon={Sparkles}
                label="Aprendizaje"
                active={activeSection === 'aprendizaje'}
                onClick={() => setActiveSection('aprendizaje')}
              />
            </div>
          </div>

          <div>
            <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
              IA y operación
            </p>
            <div className="space-y-0.5">
              <SidebarItem
                icon={Bot}
                label="Asesor de Venta"
                active={activeSection === 'asesor'}
                onClick={() => setActiveSection('asesor')}
              />
              <SidebarItem
                icon={HardDrive}
                label="Mantenimiento"
                active={activeSection === 'mantenimiento'}
                onClick={() => setActiveSection('mantenimiento')}
              />
            </div>
          </div>
        </nav>

        <div className="px-3 pt-4 mt-4 border-t border-slate-800">
          <button
            onClick={() => signOutAdmin()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[11px] font-bold text-slate-400 hover:text-rose-400 hover:bg-slate-800/60 transition-all"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* ─── Contenido ─── */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Barra superior (móvil) */}
        <header className="md:hidden bg-slate-900/90 border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {/* Mobile menu toggle */}
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-1.5 -ml-1.5 rounded-lg text-slate-400 hover:text-white transition-colors"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shrink-0">
              <Building2 className="w-3.5 h-3.5 text-white" />
            </span>
            <span className="text-xs font-black text-white truncate">DURÁN · Centro de Mando</span>
          </div>
          <button
            onClick={() => {
              signOutAdmin();
              setIsMobileMenuOpen(false);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 font-bold text-[11px] flex items-center gap-1.5 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Salir
          </button>
        </header>

        {/* Mobile Sidebar / Drawer Overlay */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/20 backdrop-blur-md md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          >
            <aside
              className="w-60 h-full bg-slate-900/90 border-r border-slate-800 flex flex-col py-5 overflow-y-auto"
              onClick={(e) => e.stopPropagation()} // Prevent closing when clicking inside sidebar
            >
              <div className="px-5 pb-5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-lg shadow-blue-600/30">
                    <Building2 className="w-4 h-4 text-white" />
                  </span>
                  <div>
                    <h1 className="text-sm font-black text-white tracking-tight leading-none">DURÁN</h1>
                    <p className="text-[10px] text-slate-400 font-semibold mt-1">Centro de Mando</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white transition-colors"
                  aria-label="Cerrar menú"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex-1 space-y-5 px-3 overflow-y-auto">
                <div>
                  <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
                    Panel
                  </p>
                  <SidebarItem
                    icon={TrendingUp}
                    label="Dashboard"
                    active={activeSection === 'dashboard'}
                    onClick={() => {
                      setActiveSection('dashboard');
                      setIsMobileMenuOpen(false);
                    }}
                  />
                </div>

                <div>
                  <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
                    Gestión de Obras
                  </p>
                  <div className="space-y-0.5">
                    <SidebarItem
                      icon={Building2}
                      label="Catálogo de Obras"
                      badge={houses.length}
                      active={activeSection === 'catalog'}
                      onClick={() => goTab('catalog')}
                    />
                    <SidebarItem
                      icon={PlusCircle}
                      label="Nueva Obra"
                      active={activeSection === 'create'}
                      onClick={() => {
                        handleResetForm();
                        goTab('create');
                      }}
                    />
                    <SidebarItem
                      icon={Sparkles}
                      label="Carga Masiva IA"
                      active={activeSection === 'bulk'}
                      onClick={() => goTab('bulk')}
                    />
                    <SidebarItem
                      icon={ImageIcon}
                      label="Página Principal"
                      active={activeSection === 'landing'}
                      onClick={() => goTab('landing')}
                    />
                  </div>
                </div>

                <div>
                  <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
                    Análisis
                  </p>
                  <div className="space-y-0.5">
                    <SidebarItem
                      icon={Eye}
                      label="Interés"
                      active={activeSection === 'interes'}
                      onClick={() => setActiveSection('interes')}
                    />
                    <SidebarItem
                      icon={Percent}
                      label="Conversión"
                      active={activeSection === 'conversion'}
                      onClick={() => setActiveSection('conversion')}
                    />
                    <SidebarItem
                      icon={Users}
                      label="Leads"
                      active={activeSection === 'leads'}
                      onClick={() => setActiveSection('leads')}
                    />
                    <SidebarItem
                      icon={Bell}
                      label="Alertas"
                      active={activeSection === 'correos'}
                      onClick={() => setActiveSection('correos')}
                    />
                    <SidebarItem
                      icon={Layers}
                      label="Suscriptores"
                      active={activeSection === 'suscriptores'}
                      onClick={() => setActiveSection('suscriptores')}
                    />
                    <SidebarItem
                      icon={Building2}
                      label="Propiedades"
                      active={activeSection === 'propiedades'}
                      onClick={() => setActiveSection('propiedades')}
                    />
                    <SidebarItem
                      icon={Sparkles}
                      label="Aprendizaje"
                      active={activeSection === 'aprendizaje'}
                      onClick={() => setActiveSection('aprendizaje')}
                    />
                  </div>
                </div>

                <div>
                  <p className="px-2 mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
                    IA y operación
                  </p>
                  <div className="space-y-0.5">
                    <SidebarItem
                      icon={Bot}
                      label="Asesor de Venta"
                      active={activeSection === 'asesor'}
                      onClick={() => setActiveSection('asesor')}
                    />
                    <SidebarItem
                      icon={HardDrive}
                      label="Mantenimiento"
                      active={activeSection === 'mantenimiento'}
                      onClick={() => setActiveSection('mantenimiento')}
                    />
                  </div>
                </div>
              </nav>

              <div className="px-3 pt-4 mt-4 border-t border-slate-800">
                <button
                  onClick={() => signOutAdmin()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[11px] font-bold text-slate-400 hover:text-rose-400 hover:bg-slate-800/60 transition-all"
                >
                  <LogOut className="w-4 h-4" />
                  Cerrar sesión
                </button>
              </div>
            </aside>
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {activeSection === 'dashboard' && <AdminDashboard />}

          {/* Secciones de análisis (construidas en fases siguientes) */}
          {activeSection === 'interes' && <InteresAnalytics />}
          {activeSection === 'conversion' && <ConversionAnalytics />}
          {activeSection === 'leads' && <LeadsAnalytics />}
          {activeSection === 'correos' && <AlertsAnalytics />}
          {activeSection === 'suscriptores' && <SuscriptoresAnalytics />}
          {activeSection === 'propiedades' && <PropiedadesAnalytics />}
          {activeSection === 'aprendizaje' && <AprendizajeAnalytics />}
          {activeSection === 'asesor' && <AiAgentPanel />}
          {activeSection === 'mantenimiento' && <MantenimientoAnalytics />}

          {(activeSection === 'catalog' ||
            activeSection === 'create' ||
            activeSection === 'bulk' ||
            activeSection === 'landing') && (
            <>
              {/* Sub-nav heredado (Catálogo / Crear / Carga / Portada) */}
              <div className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-4 sm:px-6 flex gap-2 overflow-x-auto">
                <button
                  onClick={() => goTab('catalog')}
                  className={`py-3 px-5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'catalog'
                      ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Building2 className="w-4 h-4" />
                  <span>Catálogo de Obras ({houses.length})</span>
                </button>

                <button
                  onClick={() => {
                    handleResetForm();
                    goTab('create');
                  }}
                  className={`py-3 px-5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'create'
                      ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>{editingHouseId ? 'Editar Proyecto' : 'Crear / Publicar Proyecto'}</span>
                </button>

                <button
                  onClick={() => goTab('bulk')}
                  className={`py-3 px-5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'bulk'
                      ? 'border-indigo-500 text-indigo-400 bg-indigo-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Carga Masiva IA</span>
                </button>

                <button
                  onClick={() => goTab('landing')}
                  className={`py-3 px-5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'landing'
                      ? 'border-amber-500 text-amber-400 bg-amber-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Página Principal</span>
                </button>
              </div>

              <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex-1">
                {activeTab === 'catalog' && (
          <div className="space-y-6">
            {/* Search & Filters */}
            <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="w-full sm:w-80">
                <input
                  type="text"
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="Buscar obra por nombre, código..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto justify-end flex-wrap">
                <select
                  value={adminCityFilter}
                  onChange={(e) => setAdminCityFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="Todas">Todas las Ciudades</option>
                  {availableCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={adminListingFilter}
                  onChange={(e: any) => setAdminListingFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="Todos">Todos los tipos</option>
                  {Array.from(
                    new Set([
                      'Venta',
                      'Alquiler',
                      'Solar',
                      ...houses.map((h) => h.listingType).filter(Boolean),
                    ])
                  )
                    .filter((t) => t !== 'Todos')
                    .map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Houses Table / Grid */}
            <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      <th className="py-3.5 px-4">Obra / Código</th>
                      <th className="py-3.5 px-4">Estilo / Ciudad</th>
                      <th className="py-3.5 px-4">Operación</th>
                      <th className="py-3.5 px-4">Precio</th>
                      <th className="py-3.5 px-4">Área</th>
                      <th className="py-3.5 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-xs">
                    {filteredAdminHouses.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-slate-500">
                          No se encontraron proyectos que coincidan con la búsqueda.
                        </td>
                      </tr>
                    ) : (
                      filteredAdminHouses.map((house) => (
                        <tr key={house.id} className="hover:bg-slate-855 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <img
                                src={house.heroImage}
                                alt={house.title}
                                className="w-12 h-9 rounded-lg object-cover border border-slate-700"
                              />
                              <div>
                                <span className="font-bold text-white block line-clamp-1">
                                  {house.title}
                                </span>
                                <span className="text-[10px] font-mono text-blue-400">
                                  {house.code}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <span className="font-semibold text-slate-300 block">
                              {house.style}
                            </span>
                            <span className="text-[11px] text-slate-400 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-amber-400" />
                              {house.city || '—'}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold text-[10px] uppercase ${
                                house.listingType === 'Alquiler'
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                  : house.listingType === 'Solar'
                                    ? 'bg-amber-950 text-amber-300 border border-amber-500/40'
                                    : 'bg-blue-950 text-blue-300 border border-blue-500/40'
                              }`}
                            >
                              {house.listingType || 'Venta'}
                            </span>
                          </td>

                          <td className="py-3 px-4 font-mono font-bold text-emerald-400">
                            {formatDisplayPrice(house)}
                          </td>

                          <td className="py-3 px-4 text-slate-300 font-mono">
                            {house.totalAreaM2} m² ({house.bedrooms} dorm)
                          </td>

                          <td className="py-3 px-4 text-right space-x-2">
                            <button
                              onClick={() => handleStartEdit(house)}
                              className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/40 text-blue-400 font-bold transition-all inline-flex items-center gap-1"
                              title="Editar proyecto"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>

                            <button
                              onClick={() => setDeletingHouse(house)}
                              className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/40 text-red-400 font-bold transition-all inline-flex items-center gap-1"
                              title="Eliminar proyecto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Eliminar</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'create' && (
          <form
            onSubmit={handleSubmitHouse}
            className="space-y-8 bg-slate-900 p-8 rounded-3xl border border-slate-800 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-extrabold text-white">
                  {editingHouseId ? 'Editar Proyecto de Obra' : 'Publicar Nuevo Proyecto'}
                </h2>
                <p className="text-xs text-slate-400">
                  Completa los datos, estilos y planos (imágenes o PDF) de la propiedad.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiFillOpen((v) => !v);
                    setAiFillMessage(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-indigo-600/30"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{aiFillOpen ? 'Cerrar IA' : '✨ Autollenar con IA'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('catalog')}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Cancelar
                </button>
              </div>
            </div>

            {aiFillOpen && (
              <div className="p-5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 space-y-3">
                <label className="block text-xs font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>
                    Pega la descripción o publicación de la propiedad y la IA completará el
                    formulario
                  </span>
                </label>
                <textarea
                  rows={4}
                  value={aiFillText}
                  onChange={(e) => setAiFillText(e.target.value)}
                  placeholder="Ej: Villa en venta en Moca con 3 habitaciones, 2 baños, 220m², piscina, precio RD$ 8,500,000..."
                  className="w-full p-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none font-mono focus:outline-none focus:border-indigo-500"
                />
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAiFill}
                    disabled={aiFilling}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-indigo-600/30"
                  >
                    {aiFilling ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>{aiFilling ? 'Completando con IA...' : 'Completar Campos con IA'}</span>
                  </button>
                  {aiFillMessage && (
                    <span
                      className={`text-[11px] font-bold ${aiFillMessage.success ? 'text-emerald-400' : 'text-red-400'}`}
                    >
                      {aiFillMessage.message}
                    </span>
                  )}
                </div>
              </div>
            )}

            {formStatus.message && (
              <div
                className={`p-4 rounded-xl text-xs font-bold ${
                  formStatus.success
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/50'
                    : 'bg-red-950/80 text-red-300 border border-red-500/50'
                }`}
              >
                {formStatus.message}
              </div>
            )}

            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  Título de la Obra *
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ej: Villa Residencial Palermo San Jerónimo"
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500 font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  Código de Referencia *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="Ej: DURAN-901"
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500 font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      let next = 100;
                      const used = new Set(
                        houses.map((h) => {
                          const m = (h.code || '').match(/(\d+)/);
                          return m ? parseInt(m[1], 10) : 0;
                        })
                      );
                      while (used.has(next)) next++;
                      setFormCode(`DURAN-${next}`);
                    }}
                    className="shrink-0 px-4 py-3 rounded-xl bg-[#c9a35f]/10 border border-[#c9a35f]/30 text-[#c9a35f] text-xs font-mono font-bold hover:bg-[#c9a35f]/20 transition"
                    title="Generar código único automático"
                  >
                    Auto
                  </button>
                </div>
              </div>
            </div>

            {/* Subtitle & Listing Type */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  Subtítulo Descriptivo
                </label>
                <input
                  type="text"
                  value={formSubtitle}
                  onChange={(e) => setFormSubtitle(e.target.value)}
                  placeholder="Ej: Diseño de autor con amplios ventanales y piscina infinity"
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-2">
                  Tipo de Operación (Dinámico / Sugerencias)
                </label>
                <div className="relative">
                <input
                  type="text"
                  value={formListingType}
                  onFocus={() => setShowListingSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowListingSuggestions(false), 200)}
                  onChange={(e) => {
                    const t = e.target.value;
                    setFormListingType(t);
                    if (t.trim().toLowerCase() === 'venta') {
                      recalcInitialFromTotal(Number(initialPercent) || 20);
                    }
                  }}
                  placeholder="Ej: Venta, Alquiler, Solar..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500 font-bold"
                />
                {showListingSuggestions && (
                  <div className="absolute z-10 w-full mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                    {Array.from(
                      new Set([
                        'Venta',
                        'Alquiler',
                        'Solar',
                        ...houses.map((h) => h.listingType).filter(Boolean),
                      ])
                    ).map((t) => (
                      <div
                        key={t}
                        className="px-4 py-2 text-xs text-white hover:bg-blue-600 cursor-pointer"
                        onClick={() => {
                          setFormListingType(t);
                          setShowListingSuggestions(false);
                        }}
                      >
                        {t}
                      </div>
                    ))}
                  </div>
                )}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Puedes elegir de la lista o escribir un tipo nuevo (ej. "Alquiler temporada").
                </p>
              </div>
            </div>

            {/* Dynamic Architecture Style & City (Auto-suggested from saved projects) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 rounded-2xl bg-slate-950 border border-slate-800">
              {/* Architecture Style */}
              <div className="space-y-3">
                <label className="block text-xs font-bold text-blue-400 flex items-center justify-between">
                  <span>Estilo de Arquitectura (Dinámico / Sugerencias)</span>
                  <span className="text-[10px] text-slate-400">Se actualiza automáticamente</span>
                </label>
                <input
                  type="text"
                  list="styles-suggestions"
                  value={formStyle}
                  onChange={(e) => setFormStyle(e.target.value as HouseStyle)}
                  placeholder="Escribe o selecciona estilo..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-blue-500"
                />
                <datalist id="styles-suggestions">
                  {availableStyles.map((st) => (
                    <option key={st} value={st} />
                  ))}
                </datalist>
                <p className="text-[11px] text-slate-500">
                  Puedes elegir de la lista o escribir uno nuevo que se guardará para futuros
                  proyectos.
                </p>
              </div>

              {/* City / Location */}
              <div className="space-y-3">
                <label className="block text-xs font-bold text-amber-400 flex items-center justify-between">
                  <span>Ciudad / Ubicación (Dinámica / Sugerencias)</span>
                  <span className="text-[10px] text-slate-400">Se actualiza automáticamente</span>
                </label>
                <input
                  type="text"
                  list="cities-suggestions"
                  value={formCity}
                  onChange={(e) => setFormCity(e.target.value)}
                  placeholder="Escribe o selecciona ciudad..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-amber-500"
                />
                <datalist id="cities-suggestions">
                  {availableCities.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <p className="text-[11px] text-slate-500">
                  Puedes escribir cualquier ciudad o región y quedará guardada como sugerencia.
                </p>
              </div>

              {/* Zona / Sector (Dinámico / Sugerencias) */}
              <div className="space-y-3 md:col-span-2">
                <label className="block text-xs font-bold text-teal-400 flex items-center justify-between">
                  <span>Zona / Sector / Barrio (Dinámico / Sugerencias)</span>
                  <span className="text-[10px] text-slate-400">Se actualiza automáticamente</span>
                </label>
                <input
                  type="text"
                  list="zones-suggestions"
                  value={formLocationZone}
                  onChange={(e) => setFormLocationZone(e.target.value)}
                  placeholder="Escribe o selecciona la zona exacta del terreno..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-teal-500"
                />
                <datalist id="zones-suggestions">
                  {availableZones.map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
                <p className="text-[11px] text-slate-500">
                  Todas las zonas usadas en otros proyectos aparecen aquí para que las selecciones
                  rápido.
                </p>
              </div>
            </div>

            {/* Exact Map Link o Nombre de Ciudad */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <label className="block text-xs font-bold text-white flex items-center gap-2">
                <Map className="w-4 h-4 text-emerald-400" />
                <span>Ubicación en el Mapa (link de Google Maps O nombre de ciudad)</span>
              </label>
              <input
                type="text"
                value={formMapLink}
                onChange={(e) => setFormMapLink(e.target.value)}
                placeholder='Ej: "Moca" o "https://maps.google.com/?q=..."'
                className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-400">
                Puedes escribir el nombre de la ciudad (ej:{' '}
                <strong className="text-emerald-400">Moca</strong>) y el mapa la mostrará, o pegar
                el enlace exacto de Google Maps para ver la ubicación exacta del terreno o barrio.
              </p>
            </div>

            {/* Precios y Plan de Pagos (USD / DOP) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                {formListingType === 'Solar' && (
                  <div className="rounded-xl bg-slate-900/70 border border-emerald-500/20 p-3 space-y-2">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-300 block">
                      Plantilla financiera del Solar
                    </span>
                    <p className="text-[10px] text-slate-400">
                      ¿El terreno se vende o se arrienda? Elige la plantilla y el panel mostrará el
                      plan de pagos correspondiente.
                    </p>
                    <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-700">
                      <button
                        type="button"
                        onClick={() => setFormListingTemplate('venta')}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all ${formListingTemplate !== 'alquiler' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        Venta
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormListingTemplate('alquiler')}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all ${formListingTemplate === 'alquiler' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        Alquiler
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="block text-xs font-bold text-slate-300">
                    {isAlquilerLike
                      ? 'Renta (monto por período)'
                      : 'Precio Total (en la moneda que elijas)'}
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {isAlquilerLike && (
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 border border-slate-700 px-2 py-0.5">
                        <span className="text-[9px] text-slate-400 font-bold">Cada:</span>
                        <select
                          value={formRentPeriod}
                          onChange={(e) => setFormRentPeriod(e.target.value)}
                          className="bg-slate-950 border border-slate-700 rounded-md text-[11px] font-mono font-bold text-white px-1 py-0.5 focus:outline-none focus:border-emerald-500"
                        >
                          <option value="mensual">mes</option>
                          <option value="trimestral">trimestre</option>
                          <option value="semestral">semestre</option>
                          <option value="anual">año</option>
                        </select>
                      </div>
                    )}
                    <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                      <button
                        type="button"
                        onClick={() => setPriceCurrency('USD')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${priceCurrency === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        USD ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriceCurrency('DOP')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${priceCurrency === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        DOP (RD$)
                      </button>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">En Dólares (USD)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      min="0"
                      value={formPriceUSD ? formatMoney(formPriceUSD) : ''}
                      onChange={(e) =>
                        handlePriceFieldChange('USD', e.target.value.replace(/[^\d.-]/g, ''))
                      }
                      placeholder="0"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-blue-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">En Pesos (RD$)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      min="0"
                      value={formPriceDOP ? formatMoney(formPriceDOP) : ''}
                      onChange={(e) =>
                        handlePriceFieldChange('DOP', e.target.value.replace(/[^\d.-]/g, ''))
                      }
                      placeholder="0"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <DualCurrencyHint usd={formPriceUSD} dop={formPriceDOP} liveRate={liveRate} />
                <p className="text-[10px] text-slate-500">
                  {isAlquilerLike
                    ? `Monto que se paga cada período. Escribe en una casilla y la otra se convierte sola (1 USD = ${DOP_PER_USD} DOP).`
                    : `Elige la moneda que usarás: escribe en una casilla y la otra se convierte sola (1 USD = ${DOP_PER_USD} DOP).`}
                </p>
              </div>

              {isVentaLike ? (
                <div className="p-4 rounded-2xl bg-slate-950 border border-amber-700/30 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="block text-xs font-bold text-amber-400">Precio Inicial</label>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 border border-slate-700 px-2 py-0.5">
                        <span className="text-[9px] text-slate-400 font-bold">% del total:</span>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={initialPercent || ''}
                          onChange={(e) => {
                            const pct = Math.min(100, Math.max(1, Number(e.target.value) || 0));
                            setInitialPercent(pct);
                            if (isVentaLike) {
                              recalcInitialFromTotal(pct);
                            }
                          }}
                          className="w-12 bg-slate-950 border border-amber-700/40 rounded-md text-center text-[11px] font-mono font-bold text-amber-300 focus:outline-none focus:border-amber-500"
                          title="Porcentaje del precio total que se calcula automáticamente como Precio Inicial"
                        />
                        <span className="text-[10px] text-amber-300 font-bold">%</span>
                      </div>
                      <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                        <button
                          type="button"
                          onClick={() => setSeparationCurrency('USD')}
                          className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${separationCurrency === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                        >
                          USD ($)
                        </button>
                        <button
                          type="button"
                          onClick={() => setSeparationCurrency('DOP')}
                          className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${separationCurrency === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                        >
                          DOP (RD$)
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Dólares (USD)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formSeparationPriceUSD ? formatMoney(formSeparationPriceUSD) : ''}
                        onChange={(e) =>
                          handleSeparationPriceFieldChange(
                            'USD',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-blue-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                        placeholder={
                          isVentaLike
                            ? `Auto: ${initialPercent}% = $${formatMoney(Math.round(((priceCurrency === 'DOP' ? formPriceDOP : formPriceUSD) * (Number(initialPercent) || 20)) / 100))}`
                            : '0'
                        }
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Pesos (RD$)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formSeparationPriceDOP ? formatMoney(formSeparationPriceDOP) : ''}
                        onChange={(e) =>
                          handleSeparationPriceFieldChange(
                            'DOP',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                        placeholder="0"
                      />
                    </div>
                  </div>
                  <DualCurrencyHint
                    usd={formSeparationPriceUSD}
                    dop={formSeparationPriceDOP}
                    liveRate={liveRate}
                  />
                  {paymentSummary.total > 0 && (
                    <div className="mt-3 rounded-xl bg-slate-900/70 border border-amber-500/20 p-3 space-y-2">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-amber-300 block">
                        Resumen del Plan de Pagos
                      </span>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Precio Total</span>
                        <span className="font-mono font-bold text-white">
                          ${formatMoney(paymentSummary.total)} {paymentSummary.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Inicial ({paymentSummary.pct}%)</span>
                        <span className="font-mono font-bold text-amber-300">
                          ${formatMoney(paymentSummary.initial)} {paymentSummary.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Resto a financiar</span>
                        <span className="font-mono font-bold text-cyan-300">
                          ${formatMoney(paymentSummary.resto)} {paymentSummary.currency}
                        </span>
                      </div>
                      {paymentSummary.cuotas > 0 && paymentSummary.cuotaSugerida !== null && (
                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-dashed border-slate-700">
                          <span className="text-slate-400">{paymentSummary.cuotas} cuotas de</span>
                          <span className="font-mono font-bold text-indigo-300">
                            ${formatMoney(paymentSummary.cuotaSugerida)} {paymentSummary.currency}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-[10px] text-slate-500">
                    {isVentaLike
                      ? `Se calcula solo al escribir el Precio Total: toma el ${initialPercent}% del mismo. Puedes editarlo a mano aquí o cambiar el porcentaje cuando lo necesites.`
                      : 'Precio inicial de la operación.'}
                  </p>
                </div>
              ) : isAlquilerLike ? (
                <div className="p-4 rounded-2xl bg-slate-950 border border-purple-700/30 space-y-3">
                  <label className="block text-xs font-bold text-purple-400">
                    Condiciones del Contrato
                  </label>
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">
                      Duración del contrato en meses (0 = negociable)
                    </span>
                    <input
                      type="number"
                      min="0"
                      value={formLeaseTermMonths || ''}
                      onChange={(e) => setFormLeaseTermMonths(Number(e.target.value) || 0)}
                      placeholder="ej: 12"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-purple-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">
                      Incluye la renta (ej: mantenimiento, agua, impuestos)
                    </span>
                    <input
                      type="text"
                      value={formRentIncludes}
                      onChange={(e) => setFormRentIncludes(e.target.value)}
                      placeholder="Ej: mantenimiento + agua, o dejarlo vacío"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-purple-700/40 text-xs text-white font-bold focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Se muestra en la ficha junto a la renta y el depósito.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <label className="block text-xs font-bold text-slate-300">
                    Solar sin plantilla financiera
                  </label>
                  <p className="text-[10px] text-slate-500">
                    Sube la plantilla arriba: <strong>Venta</strong> mostrará el plan de pagos y
                    financiación, <strong>Alquiler</strong> las condiciones del contrato y depósito.
                  </p>
                </div>
              )}
            </div>

            {/* Precio ajustable: indexa el precio al tipo de cambio actual */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    Precio ajustable por tipo de cambio
                  </label>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Mantiene el valor real del precio aunque el USD o el peso se devalúen: si el
                    dólar pierde valor (inflación), el precio sube para restituirlo; igual con el
                    peso.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formPriceAdjustable}
                  onClick={async () => {
                    const next = !formPriceAdjustable;
                    setFormPriceAdjustable(next);
                    if (next && (!formPriceBaseRate || formPriceBaseRate <= 0)) {
                      // Tomamos la tasa REAL de hoy como base para que el ajuste
                      // parta del valor actual, no de DOP_PER_USD (60).
                      const rate = await getUsdToDopRate();
                      setFormPriceBaseRate(rate);
                    }
                  }}
                  className={`relative w-11 h-6 rounded-full transition-colors ${
                    formPriceAdjustable ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      formPriceAdjustable ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
              {formPriceAdjustable && (
                <div className="space-y-1.5">
                  <p className="text-[10px] text-emerald-400/90">
                    Activo: se guarda el precio real y el catálogo lo muestra ajustado al tipo de
                    cambio actual.
                  </p>
                  {liveRate > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-emerald-950/40 border border-emerald-700/30 px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-emerald-300">
                        1 USD ≈ {liveRate.toFixed(2)} DOP
                      </span>
                      {formPriceBaseRate > 0 && (
                        <>
                          <span className="text-[10px] text-emerald-400/80">
                            base: 1 USD ≈ {formPriceBaseRate.toFixed(2)} DOP
                          </span>
                          {(Number(formPriceUSD) > 0 || Number(formPriceDOP) > 0) && (
                            <span className="text-[10px] text-emerald-200 font-mono">
                              → ajustado: $
                              {formatMoney(
                                Math.round(
                                  (Number(formPriceUSD) || 0) * (formPriceBaseRate / liveRate)
                                )
                              )}{' '}
                              USD / RD$
                              {formatMoney(
                                Math.round(
                                  (Number(formPriceDOP) || 0) * (liveRate / formPriceBaseRate)
                                )
                              )}{' '}
                              DOP
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {isVentaLike && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-950 border border-cyan-700/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-cyan-400">
                      Separación / Reserva
                    </label>
                    <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                      <button
                        type="button"
                        onClick={() => setReservationCurrency('USD')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${reservationCurrency === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        USD ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setReservationCurrency('DOP')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${reservationCurrency === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        DOP (RD$)
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Dólares (USD)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formReservationPriceUSD ? formatMoney(formReservationPriceUSD) : ''}
                        onChange={(e) =>
                          handleReservationPriceFieldChange(
                            'USD',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-blue-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Pesos (RD$)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formReservationPriceDOP ? formatMoney(formReservationPriceDOP) : ''}
                        onChange={(e) =>
                          handleReservationPriceFieldChange(
                            'DOP',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                        placeholder="0"
                      />
                    </div>
                  </div>
                  <DualCurrencyHint
                    usd={formReservationPriceUSD}
                    dop={formReservationPriceDOP}
                    liveRate={liveRate}
                  />
                  <p className="text-[10px] text-slate-500">
                    Monto que el cliente paga para apartar o reservar la unidad (ej: "Reserva
                    US$3,000").
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-950 border border-indigo-700/30 space-y-3">
                  <label className="block text-xs font-bold text-indigo-400">
                    Financiación y Cuotas
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">
                        Número de Cuotas / Meses
                      </span>
                      <input
                        type="number"
                        min="0"
                        value={formInstallmentCount || ''}
                        onChange={(e) => handleInstallmentCountChange(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-indigo-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
                        placeholder="ej: 36"
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">
                        Tasa de Interés Anual (%)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={formFinancingInterestRate || ''}
                        onChange={(e) => handleFinancingRateChange(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-indigo-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
                        placeholder="ej: 8.5 (vacío = sin interés)"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[9px] text-slate-400 block mb-1">
                        Fecha de Entrega Estimada
                      </span>
                      <input
                        type="text"
                        value={formDeliveryDate}
                        onChange={(e) => setFormDeliveryDate(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-indigo-700/40 text-xs text-white font-bold focus:outline-none focus:border-indigo-500"
                        placeholder="ej: marzo 2028"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-indigo-300">
                      Precio de cada Cuota
                    </label>
                    <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                      <button
                        type="button"
                        onClick={() => setInstallmentCurrency('USD')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${installmentCurrency === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        USD ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setInstallmentCurrency('DOP')}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${installmentCurrency === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                      >
                        DOP (RD$)
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Dólares (USD)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formInstallmentPriceUSD ? formatMoney(formInstallmentPriceUSD) : ''}
                        onChange={(e) =>
                          handleInstallmentPriceFieldChange(
                            'USD',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-blue-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 block mb-1">En Pesos (RD$)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        min="0"
                        value={formInstallmentPriceDOP ? formatMoney(formInstallmentPriceDOP) : ''}
                        onChange={(e) =>
                          handleInstallmentPriceFieldChange(
                            'DOP',
                            e.target.value.replace(/[^\d.-]/g, '')
                          )
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                        placeholder="0"
                      />
                    </div>
                  </div>
                  <DualCurrencyHint
                    usd={formInstallmentPriceUSD}
                    dop={formInstallmentPriceDOP}
                    liveRate={liveRate}
                  />
                  {financingPlan && (
                    <div className="rounded-xl bg-slate-900/70 border border-indigo-500/20 p-3 space-y-2">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-300 block">
                        Financiamiento con interés (compuesto)
                      </span>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Resto a financiar</span>
                        <span className="font-mono font-bold text-cyan-300">
                          ${formatMoney(paymentSummary.resto)} {paymentSummary.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Tasa anual</span>
                        <span className="font-mono font-bold text-white">
                          {financingPlan.rate > 0 ? `${financingPlan.rate}%` : '0% (sin interés)'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">
                          Cada cuota ({paymentSummary.cuotas} en total)
                        </span>
                        <span className="font-mono font-bold text-indigo-300">
                          $
                          {formatMoney(
                            financingPlan.currency === 'USD'
                              ? financingPlan.usd.cuota
                              : financingPlan.dop.cuota
                          )}{' '}
                          {financingPlan.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Precio financiado (con interés)</span>
                        <span className="font-mono font-bold text-white">
                          $
                          {formatMoney(
                            financingPlan.currency === 'USD'
                              ? financingPlan.usd.totalFinanciado
                              : financingPlan.dop.totalFinanciado
                          )}{' '}
                          {financingPlan.currency}
                        </span>
                      </div>
                      {financingPlan.rate > 0 && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Interés total</span>
                          <span className="font-mono font-bold text-amber-300">
                            $
                            {formatMoney(
                              financingPlan.currency === 'USD'
                                ? financingPlan.usd.interesTotal
                                : financingPlan.dop.interesTotal
                            )}{' '}
                            {financingPlan.currency}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const plan =
                            financingPlan.currency === 'USD'
                              ? financingPlan.usd
                              : financingPlan.dop;
                          const cuotaUsd =
                            financingPlan.currency === 'USD'
                              ? plan.cuota
                              : Math.round(plan.cuota / DOP_PER_USD);
                          const cuotaDop =
                            financingPlan.currency === 'DOP'
                              ? plan.cuota
                              : Math.round(plan.cuota * DOP_PER_USD);
                          if (installmentCurrency === 'DOP') {
                            setFormInstallmentPriceDOP(Math.round(cuotaDop));
                            setFormInstallmentPriceUSD(Math.round(cuotaUsd));
                          } else {
                            setFormInstallmentPriceUSD(Math.round(cuotaUsd));
                            setFormInstallmentPriceDOP(Math.round(cuotaDop));
                          }
                        }}
                        className="w-full py-2 rounded-xl bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-300 border border-indigo-500/30 font-bold text-[11px] transition-all flex items-center justify-center gap-2"
                        title="Aplica el valor de cada cuota calculado (con interés) a los campos USD/DOP"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        <span>
                          Aplicar cuota a los campos ({formatMoney(paymentSummary.cuotas)} cuotas a
                          {financingPlan.rate > 0 ? ` ${financingPlan.rate}%` : ' 0%'})
                        </span>
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-slate-500">
                    El calculador toma el Resto a financiar (Precio Total − Inicial), le aplica la
                    tasa de interés compuesto y con el número de cuotas obtiene el valor de cada
                    cuota y el precio financiado total. El botón copia la cuota a los campos de
                    abajo para guardarla con la obra.
                  </p>
                </div>
              </div>
            )}

            {isAlquilerLike && (
              <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-700/30 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-emerald-400">
                    Depósito del Alquiler
                  </label>
                  <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                    <button
                      type="button"
                      onClick={() => setDepositCurrency('USD')}
                      className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${depositCurrency === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                    >
                      USD ($)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDepositCurrency('DOP')}
                      className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${depositCurrency === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                    >
                      DOP (RD$)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">En Dólares (USD)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      min="0"
                      value={formDepositPriceUSD ? formatMoney(formDepositPriceUSD) : ''}
                      onChange={(e) =>
                        handleDepositPriceFieldChange('USD', e.target.value.replace(/[^\d.-]/g, ''))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-blue-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-blue-500"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 block mb-1">En Pesos (RD$)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      min="0"
                      value={formDepositPriceDOP ? formatMoney(formDepositPriceDOP) : ''}
                      onChange={(e) =>
                        handleDepositPriceFieldChange('DOP', e.target.value.replace(/[^\d.-]/g, ''))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                      placeholder="0"
                    />
                  </div>
                </div>
                <DualCurrencyHint
                  usd={formDepositPriceUSD}
                  dop={formDepositPriceDOP}
                  liveRate={liveRate}
                />
                <div>
                  <span className="text-[9px] text-slate-400 block mb-1">
                    Número de meses de depósito (0 = monto fijo de arriba)
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={formDepositMonths || ''}
                    onChange={(e) => handleDepositMonthsChange(e.target.value)}
                    placeholder="ej: 2 (= 2 meses de renta de garantía)"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <span className="text-[9px] text-slate-400 block mb-1">
                    Detalle de los depósitos (ej: "1 mes de depósito + 1 mes de adelanto")
                  </span>
                  <input
                    type="text"
                    value={formDepositNote}
                    onChange={(e) => setFormDepositNote(e.target.value)}
                    placeholder="Ej: 1 mes de depósito + 1 mes de adelanto, o 2 meses de garantía"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  Depósitos obligatorios para alquilar. Si pones meses, la ficha calculará el
                  depósito = renta × meses; si dejas el monto fijo, se muestra ese monto. Solo se
                  muestra en propiedades de Alquiler.
                </p>
              </div>
            )}

            {/* Areas & Estado */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Área Total (m²)
                </label>
                <input
                  type="number"
                  required
                  value={formTotalArea || ''}
                  onChange={(e) => setFormTotalArea(Number(e.target.value))}
                  placeholder="Ej: 220"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Área Cubierta (m²)
                </label>
                <input
                  type="number"
                  required
                  value={formCoveredArea || ''}
                  onChange={(e) => setFormCoveredArea(Number(e.target.value))}
                  placeholder="Ej: 185"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Estado de Obra (Dinámico)
                </label>
                <input
                  type="text"
                  list="buildstatus-suggestions"
                  value={formBuildStatus}
                  onChange={(e: any) => setFormBuildStatus(e.target.value)}
                  placeholder="Estado de obra..."
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-blue-500"
                />
                <datalist id="buildstatus-suggestions">
                  {availableBuildStatuses.map((bs) => (
                    <option key={bs} value={bs} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Inventario real + preventa (MOTOR DE CRECIMIENTO) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Unidades Totales
                </label>
                <input
                  type="number"
                  min={0}
                  value={formTotalUnits || ''}
                  onChange={(e) => setFormTotalUnits(Number(e.target.value))}
                  placeholder="ej: 8"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Tipos de unidad
                </label>
                <input
                  type="text"
                  value={formUnitTypes}
                  onChange={(e) => setFormUnitTypes(e.target.value)}
                  placeholder="ej: 2 recámaras, 3 recámaras, Penthouse (separados por coma)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Unidades Disponibles
                </label>
                <input
                  type="number"
                  min={0}
                  value={formAvailableUnits || ''}
                  onChange={(e) => setFormAvailableUnits(Number(e.target.value))}
                  placeholder="ej: 3 (mueve 'Solo quedan')"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Fin de Preventa (fecha real)
                </label>
                <input
                  type="datetime-local"
                  value={formPreSaleDeadline || ''}
                  onChange={(e) => setFormPreSaleDeadline(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
                <span className="text-[9px] text-slate-500 block mt-1">
                  Solo se muestra si es una fecha futura. Nunca inventes una fecha.
                </span>
              </div>
              <div className="sm:col-span-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Testimonios de compradores
                  </label>
                </div>
                <div className="space-y-2">
                  {formTestimonials.map((t, idx) => (
                    <div key={idx} className="rounded-lg bg-slate-950 border border-slate-700 p-2">
                      <input
                        type="text"
                        value={t.clientName}
                        onChange={(e) =>
                          setFormTestimonials((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, clientName: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Nombre (ej: Familia Pérez)"
                        className="w-full px-2 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-white mb-1"
                      />
                      <textarea
                        value={t.text}
                        onChange={(e) =>
                          setFormTestimonials((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x))
                          )
                        }
                        placeholder="Reseña real..."
                        rows={2}
                        className="w-full px-2 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-white mb-1"
                      />
                      <input
                        type="text"
                        value={t.year || ''}
                        onChange={(e) =>
                          setFormTestimonials((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, year: e.target.value } : x))
                          )
                        }
                        placeholder="Año (ej: 2025)"
                        className="w-full px-2 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-white mb-1"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setFormTestimonials((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[10px] text-red-400 hover:text-red-300 font-bold"
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setFormTestimonials((prev) => [...prev, { clientName: '', text: '', year: '' }])
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-indigo-950/60 border border-dashed border-indigo-700/50 text-[11px] text-indigo-300 font-bold hover:bg-indigo-900/40"
                  >
                    + Añadir testimonio
                  </button>
                </div>
              </div>
            </div>

            {/* Unidades individuales (multi-unit) */}
            <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 mt-2">
              <div className="flex items-center justify-between mb-3">
                <label className="block text-xs font-bold text-slate-300">Unidades del Proyecto</label>
                <button
                  type="button"
                  onClick={() => setFormUnits((prev) => [...prev, { id: `unit_${Date.now()}`, name: '', level: '', bedrooms: 1, bathrooms: 1, parkingSpots: 0, areaM2: 0, priceUSD: 0, initialPriceUSD: 0, status: 'Disponible' }])}
                  className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold transition-all"
                >
                  + Añadir unidad
                </button>
              </div>
              {formUnits.length === 0 ? (
                <p className="text-[11px] text-slate-500">No hay unidades. Haz clic en "Añadir unidad" para gestionar inventario.</p>
              ) : (
                <div className="space-y-3">
                  {formUnits.map((unit, idx) => (
                    <div key={unit.id || idx} className="rounded-xl bg-slate-900 border border-slate-700 p-3 space-y-2">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Nombre</label>
                          <input
                            type="text"
                            value={unit.name || ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, name: e.target.value } : u))}
                            placeholder="Ej: Apto 101"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Nivel</label>
                          <input
                            type="text"
                            value={unit.level || ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, level: e.target.value } : u))}
                            placeholder="Ej: Planta 3"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Habitaciones</label>
                          <input
                            type="number"
                            value={unit.bedrooms || ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, bedrooms: Number(e.target.value) } : u))}
                            placeholder="0"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Baños</label>
                          <input
                            type="number"
                            value={unit.bathrooms || ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, bathrooms: Number(e.target.value) } : u))}
                            placeholder="0"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Parqueos</label>
                          <input
                            type="number"
                            value={unit.parkingSpots ?? ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, parkingSpots: Number(e.target.value) } : u))}
                            placeholder="0"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">M²</label>
                          <input
                            type="number"
                            value={unit.areaM2 || ''}
                            onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, areaM2: Number(e.target.value) } : u))}
                            placeholder="0"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 sm:col-span-2">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Precio USD</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={unit.priceUSD ? Number(unit.priceUSD).toLocaleString('en-US') : ''}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/,/g, '');
                              const num = Number(raw);
                              if (!isNaN(num)) setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, priceUSD: num } : u));
                            }}
                            placeholder="En USD"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 sm:col-span-2">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Precio DOP (Opcional)</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={unit.priceDOP ? Number(unit.priceDOP).toLocaleString('en-US') : ''}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/,/g, '');
                              const num = Number(raw);
                              if (!isNaN(num)) setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, priceDOP: num } : u));
                            }}
                            placeholder="En DOP"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 sm:col-span-2">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Inicial USD (Opcional)</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={unit.initialPriceUSD ? Number(unit.initialPriceUSD).toLocaleString('en-US') : ''}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/,/g, '');
                              const num = Number(raw);
                              if (!isNaN(num)) setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, initialPriceUSD: num } : u));
                            }}
                            placeholder="Vacío = % automático"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 sm:col-span-2">
                          <label className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">Inicial DOP (Opcional)</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={unit.initialPriceDOP ? Number(unit.initialPriceDOP).toLocaleString('en-US') : ''}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/,/g, '');
                              const num = Number(raw);
                              if (!isNaN(num)) setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, initialPriceDOP: num } : u));
                            }}
                            placeholder="Vacío = % automático"
                            className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={unit.status || 'Disponible'}
                          onChange={(e) => setFormUnits((prev) => prev.map((u, i) => i === idx ? { ...u, status: e.target.value } : u))}
                          className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white font-bold"
                        >
                          <option value="Disponible">Disponible</option>
                          <option value="Vendida">Vendida</option>
                          <option value="Reservada">Reservada</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setFormUnits((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[10px] text-red-400 hover:text-red-300 font-bold px-2 py-1 rounded-lg hover:bg-red-900/30 transition-colors"
                        >
                          Quitar unidad
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rooms & Details */}
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Dormitorios</label>
                <input
                  type="number"
                  value={formBedrooms || ''}
                  onChange={(e) => setFormBedrooms(Number(e.target.value))}
                  placeholder="Ej: 3"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Baños</label>
                <input
                  type="number"
                  value={formBathrooms || ''}
                  onChange={(e) => setFormBathrooms(Number(e.target.value))}
                  placeholder="Ej: 2"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Cocheras</label>
                <input
                  type="number"
                  value={formGarage || ''}
                  onChange={(e) => setFormGarage(Number(e.target.value))}
                  placeholder="Ej: 2"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Plantas</label>
                <input
                  type="number"
                  value={formFloors || ''}
                  onChange={(e) => setFormFloors(Number(e.target.value))}
                  placeholder="Ej: 2"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Meses Obra</label>
                <input
                  type="number"
                  value={formBuildTimeMonths || ''}
                  onChange={(e) => setFormBuildTimeMonths(Number(e.target.value))}
                  placeholder="Ej: 8"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Eficiencia</label>
                <select
                  value={formEnergyRating}
                  onChange={(e: any) => setFormEnergyRating(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-bold"
                >
                  <option value="A+">A+</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                </select>
              </div>
            </div>

            {/* Hero Image & Upload */}
            <div className="space-y-4 p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <label className="block text-xs font-bold text-white flex items-center justify-between">
                <span>Imagen Principal (Hero Image) - Subir Archivo</span>
                {uploadingImage && (
                  <span className="text-amber-400 animate-pulse text-[11px]">
                    Subiendo imagen...
                  </span>
                )}
              </label>

              <div className="flex items-center gap-3">
                <label className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all">
                  <Upload className="w-4 h-4" />
                  <span>Subir Imagen Principal</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="text-[10px] text-slate-500">
                Las imágenes se comprimen y redimensionan automáticamente al subirlas para que el
                catálogo cargue rápido.
              </p>

              {formHeroImage && (
                <div className="aspect-[16/6] rounded-xl overflow-hidden border border-slate-700 bg-slate-900">
                  <img src={formHeroImage} alt="Preview" className="w-full h-full object-cover" />
                </div>
              )}
            </div>

            {/* Floor Plans Uploader (Image or PDF) */}
            <div className="space-y-4 p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-400" />
                  <span>Planos del Proyecto (Imágenes o Archivos PDF)</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setFormFloorPlans([
                      ...formFloorPlans,
                      {
                        level: `Planta ${formFloorPlans.length + 1}`,
                        title: 'Nuevo Nivel',
                        image: '',
                        description: 'Distribución de ambientes',
                        areaM2: 80,
                        rooms: ['Ambiente 1', 'Ambiente 2'],
                      },
                    ])
                  }
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" /> Agregar Nivel / Plano
                </button>
              </div>

              <div className="space-y-4">
                {formFloorPlans.map((plan, pIdx) => (
                  <div
                    key={pIdx}
                    className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <input
                        type="text"
                        value={plan.level}
                        onChange={(e) => {
                          const updated = [...formFloorPlans];
                          updated[pIdx].level = e.target.value;
                          setFormFloorPlans(updated);
                        }}
                        placeholder="Nivel (ej. Planta Baja)"
                        className="w-1/3 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-bold"
                      />
                      <input
                        type="text"
                        value={plan.title}
                        onChange={(e) => {
                          const updated = [...formFloorPlans];
                          updated[pIdx].title = e.target.value;
                          setFormFloorPlans(updated);
                        }}
                        placeholder="Título del plano (ej. Distribución y Cocina)"
                        className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setFormFloorPlans(formFloorPlans.filter((_, i) => i !== pIdx));
                        }}
                        className="p-2 rounded-lg bg-red-600/20 hover:bg-red-600/40 text-red-400"
                        title="Eliminar plano"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 items-center">
                      <input
                        type="url"
                        value={plan.image}
                        onChange={(e) => {
                          const updated = [...formFloorPlans];
                          updated[pIdx].image = e.target.value;
                          setFormFloorPlans(updated);
                        }}
                        placeholder="URL de la imagen o archivo PDF del plano..."
                        className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                      />
                      <label className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow transition-all shrink-0">
                        <Upload className="w-4 h-4" />
                        <span>
                          {uploadingPlanIndex === pIdx ? 'Subiendo...' : 'Subir Plano (Img/PDF)'}
                        </span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={(e) => handleFloorPlanFileUpload(e, pIdx)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="col-span-2">
                        <label className="block text-[11px] font-bold text-slate-400 mb-1">
                          Descripción del Nivel
                        </label>
                        <textarea
                          value={plan.description}
                          onChange={(e) => {
                            const updated = [...formFloorPlans];
                            updated[pIdx].description = e.target.value;
                            setFormFloorPlans(updated);
                          }}
                          placeholder="Ej: Estar comedor integrado, cocina con isla flotante, toilette de visitas..."
                          rows={2}
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white resize-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-400 mb-1">
                          Área (m²)
                        </label>
                        <input
                          type="number"
                          value={plan.areaM2}
                          onChange={(e) => {
                            const updated = [...formFloorPlans];
                            updated[pIdx].areaM2 = Number(e.target.value) || 0;
                            setFormFloorPlans(updated);
                          }}
                          placeholder="120"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                        />
                      </div>

                      <div className="col-span-2">
                        <label className="block text-[11px] font-bold text-slate-400 mb-1">
                          Ambientes / Distribución (un ítem por línea)
                        </label>
                        <textarea
                          value={plan.rooms.join('\n')}
                          onChange={(e) => {
                            const updated = [...formFloorPlans];
                            updated[pIdx].rooms = e.target.value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            setFormFloorPlans(updated);
                          }}
                          placeholder={'Living Comedor\nCocina Gourmet\nToilette\nCochera Doble'}
                          rows={3}
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white resize-none font-mono"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Constructive Specifications */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <label className="block text-xs font-bold text-slate-300 mb-2">
                Descripción General de la Obra
              </label>
              <textarea
                rows={4}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Ej: Diseño arquitectónico de líneas puras con volúmenes suspendidos en hormigón arquitectónico. Grandes ventanales de piso a techo..."
                className="w-full p-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Este texto se muestra en la ficha de la obra en el catálogo.
              </p>
            </div>

            {/* Gallery Images */}
            <div className="space-y-4 p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <label className="block text-xs font-bold text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-blue-400" />
                  <span>Galería de Imágenes (hasta 8)</span>
                </label>
                <label className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow transition-all">
                  <Upload className="w-4 h-4" />
                  <span>{uploadingGallery ? 'Subiendo...' : 'Subir Imágenes'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleGalleryFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={galleryUrlInput}
                  onChange={(e) => setGalleryUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddGalleryUrl();
                    }
                  }}
                  placeholder="Pega una URL de imagen y presiona Enter o Agregar..."
                  className="flex-1 px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={handleAddGalleryUrl}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all"
                >
                  Agregar URL
                </button>
              </div>

              {formGalleryImages.filter(Boolean).length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {formGalleryImages.filter(Boolean).map((img, gIdx) => (
                    <div
                      key={`${img}-${gIdx}`}
                      className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-700 bg-slate-900 group"
                    >
                      <img
                        src={img}
                        alt={`Galería ${gIdx + 1}`}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      {img !== formHeroImage && (
                        <button
                          type="button"
                          onClick={() => setFormHeroImage(img)}
                          className="absolute bottom-1.5 left-1.5 p-1.5 rounded-lg bg-blue-600/90 hover:bg-blue-500 text-white opacity-0 group-hover:opacity-100 transition-opacity text-[9px] font-bold"
                          title="Usar como imagen principal"
                        >
                          Principal
                        </button>
                      )}
                      {img === formHeroImage && (
                        <span className="absolute bottom-1.5 left-1.5 px-2 py-1 rounded-lg bg-emerald-600/90 text-white text-[9px] font-bold">
                          Principal
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveGalleryImage(gIdx)}
                        className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Quitar imagen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  No hay imágenes de galería. Sube archivos o agrega URLs.
                </p>
              )}
            </div>

            {/* Constructive Specifications */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <label className="block text-xs font-bold text-blue-400 mb-2">
                Especificaciones Constructivas (Un ítem por línea)
              </label>
              <textarea
                rows={5}
                value={formFeaturesText}
                onChange={(e) => setFormFeaturesText(e.target.value)}
                placeholder="Diseño Premium&#10;Estructura Antisísmica&#10;Calefacción por Loza Radiante"
                className="w-full p-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Cada línea se mostrará como una especificación constructiva verificada en la ficha
                de la obra.
              </p>
            </div>

            {/* Equipamiento y Amenidades Destacadas (dinámico) */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <label className="block text-xs font-bold text-emerald-400 flex items-center justify-between">
                <span>Equipamiento y Amenidades Destacadas (Dinámico)</span>
                <span className="text-[10px] text-slate-500">Escribe cualquier amenidad</span>
              </label>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={amenityInput}
                  onChange={(e) => setAmenityInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addAmenity(amenityInput);
                    }
                  }}
                  placeholder="Escribe una amenidad... (ej: Ascensor privado)"
                  className="flex-1 px-4 py-3 rounded-xl bg-slate-900 border border-emerald-700/40 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => addAmenity(amenityInput)}
                  className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Agregar
                </button>
              </div>

              {formAmenitiesList.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {formAmenitiesList.map((amenity) => (
                    <span
                      key={amenity}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold"
                    >
                      {amenity}
                      <button
                        type="button"
                        onClick={() => removeAmenity(amenity)}
                        className="text-emerald-400/70 hover:text-white transition-colors"
                        title="Quitar"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">No hay amenidades agregadas todavía.</p>
              )}

              <div>
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block mb-2">
                  Sugerencias (da clic para agregar)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {amenitySuggestions
                    .filter(
                      (s) => !formAmenitiesList.some((a) => a.toLowerCase() === s.toLowerCase())
                    )
                    .map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => addAmenity(suggestion)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 text-[11px] font-semibold transition-all"
                      >
                        + {suggestion}
                      </button>
                    ))}
                </div>
              </div>
            </div>

            {/* Submit Button */}
            <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('catalog')}
                className="px-6 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs"
              >
                Cancelar
              </button>

              <button
                type="submit"
                disabled={formStatus.loading}
                className="px-8 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-2 shadow-xl shadow-blue-600/30"
              >
                {formStatus.loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{editingHouseId ? 'Actualizar Obra' : 'Publicar Obra'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {activeTab === 'landing' && (
          <form
            onSubmit={handleSaveSiteSettings}
            className="space-y-8 bg-slate-900 p-8 rounded-3xl border border-slate-800 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
                  <ImageIcon className="w-5 h-5 text-amber-400" />
                  Página Principal (Landing)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  La foto y el texto de la portada del sitio. Estos cambios se ven de inmediato en
                  la primera página.
                </p>
              </div>
            </div>

            {siteSettingsLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>Cargando configuración actual...</span>
              </div>
            )}

            {siteSettingsStatus && (
              <div
                ref={siteSettingsStatusRef}
                className={`p-4 rounded-xl text-xs font-bold ${
                  siteSettingsStatus.success
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/50'
                    : 'bg-red-950/80 text-red-300 border border-red-500/50'
                }`}
              >
                {siteSettingsStatus.message}
              </div>
            )}

            <div className="rounded-2xl bg-slate-950 border border-amber-700/30 p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-amber-400 mb-2">
                  Obra destacada en la portada (carrusel automático)
                </label>
                <select
                  value={siteSettings.heroPropertyId || ''}
                  onChange={(e) => handleSelectHeroProperty(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-bold"
                >
                  <option value="">— Sin selección (texto manual abajo) —</option>
                  {houses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.title} {h.code ? `· ${h.code}` : ''} {h.city ? `· ${h.city}` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
                  Al elegir una obra, su <strong className="text-amber-400">título</strong>,{' '}
                  <strong className="text-amber-400">subtítulo</strong> y todas sus{' '}
                  <strong className="text-amber-400">imágenes</strong> se muestran automáticamente
                  en la portada, una a una y desplazándose hacia la derecha. Evita duplicar textos.
                </p>
              </div>
              {siteSettings.heroPropertyId &&
                (() => {
                  const sel = houses.find((h) => h.id === siteSettings.heroPropertyId);
                  return sel ? (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/30">
                      {sel.heroImage && (
                        <img
                          src={sel.heroImage}
                          alt={sel.title}
                          className="w-16 h-12 rounded-lg object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white truncate">{sel.title}</p>
                        {sel.subtitle && (
                          <p className="text-[11px] text-emerald-300/80 truncate">{sel.subtitle}</p>
                        )}
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {sel.galleryImages?.length || 1} imagen(es) en el carrusel
                        </p>
                      </div>
                    </div>
                  ) : null;
                })()}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <label className="block text-xs font-bold text-amber-400">
                  Foto Principal de la Portada
                </label>
                <div className="rounded-2xl overflow-hidden border border-slate-700 aspect-[16/10] bg-slate-950 relative">
                  {siteSettings.heroImageUrl ? (
                    <img
                      src={siteSettings.heroImageUrl}
                      alt="Portada actual"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-600 text-xs font-bold">
                      Sin imagen
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="block">
                    <span className="text-[11px] text-slate-400 block mb-1">URL de la imagen</span>
                    <input
                      type="text"
                      value={siteSettings.heroImageUrl}
                      onChange={(e) =>
                        setSiteSettings((prev) => ({ ...prev, heroImageUrl: e.target.value }))
                      }
                      placeholder="https://... (o sube una imagen)"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-400 block mb-1">
                      o subir imagen (recomendado)
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleLandingImageUpload(file);
                      }}
                      className="w-full text-xs text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-amber-600 file:text-white file:text-xs file:font-bold file:cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-2">
                    Texto del sello (badge) sobre la foto
                  </label>
                  <input
                    type="text"
                    value={siteSettings.heroBadge}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({ ...prev, heroBadge: e.target.value }))
                    }
                    placeholder="Ej: Colección Privada 2026"
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-2">
                    Texto grande debajo de la foto
                  </label>
                  <input
                    type="text"
                    value={siteSettings.heroTitle}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({ ...prev, heroTitle: e.target.value }))
                    }
                    placeholder="Ej: Villa Minimalista Palermo"
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-2">
                    Subtítulo descriptivo (opcional)
                  </label>
                  <input
                    type="text"
                    value={siteSettings.heroSubtitle || ''}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({ ...prev, heroSubtitle: e.target.value }))
                    }
                    placeholder="Ej: Arquitectura minimalista con hormigón visto y cristal"
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-bold"
                  />
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-amber-700/30 space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-amber-400 block">
                    Vista previa
                  </span>
                  <div className="crystal-glass-dark glass-edge rounded-xl px-4 py-3">
                    <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-blue-300">
                      {siteSettings.heroBadge}
                    </span>
                    <span className="block text-base font-black font-cinzel text-white">
                      {siteSettings.heroTitle}
                    </span>
                    {siteSettings.heroSubtitle && (
                      <span className="block text-[11px] text-slate-300/80 mt-1">
                        {siteSettings.heroSubtitle}
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Se guarda en la tabla{' '}
                  <code className="text-amber-400 font-mono">site_settings</code> de Supabase (fila
                  "landing"). Si la tabla no existe aún, ejecuta el script SQL que se indica.
                </p>
              </div>
            </div>

            {/* Panel: Carrusel de la sección "Servicios" (obra elegida → su galería) */}
            <div className="rounded-2xl bg-slate-950 border border-amber-700/30 p-5 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1 min-w-[240px]">
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-amber-400" />
                    Carrusel de la sección Servicios
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Elige una obra del catálogo y su{' '}
                    <strong className="text-amber-400">galería completa</strong> se muestra en
                    carrusel en la sección "Servicios" de la portada, una a una y desplazándose
                    automáticamente.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-amber-400 mb-2">
                  Obra del carrusel de Servicios
                </label>
                <select
                  value={siteSettings.servicesGalleryPropertyId || ''}
                  onChange={(e) => handleSelectServicesProperty(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-bold"
                >
                  <option value="">— Sin selección (usa fotos reales del catálogo) —</option>
                  {houses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.title} {h.code ? `· ${h.code}` : ''} {h.city ? `· ${h.city}` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
                  Las fotos se cargan subiéndolas a la <strong className="text-amber-400">obra</strong>{' '}
                  en el editor de Obras (su galería); la portada las alterna solas. Si no eliges
                  obra, se usan las fotos reales de tus obras del catálogo o las fotos manuales de
                  abajo si ya las configuraste.
                </p>
              </div>

              {siteSettings.servicesGalleryPropertyId &&
                (() => {
                  const sel = houses.find((h) => h.id === siteSettings.servicesGalleryPropertyId);
                  return sel ? (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/30">
                      {sel.heroImage && (
                        <img
                          src={sel.heroImage}
                          alt={sel.title}
                          className="w-16 h-12 rounded-lg object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white truncate">{sel.title}</p>
                        {sel.subtitle && (
                          <p className="text-[11px] text-emerald-300/80 truncate">{sel.subtitle}</p>
                        )}
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {sel.galleryImages?.length || 1} imagen(es) en el carrusel
                        </p>
                      </div>
                    </div>
                  ) : null;
                })()}

              {/* Fallback legacy: fotos manuales (se conservan por compatibilidad) */}
              <details className="group">
                <summary className="cursor-pointer text-[11px] font-bold text-slate-500 hover:text-amber-400 transition-colors select-none">
                  Opciones avanzadas · fotos manuales (solo si no eliges obra)
                </summary>
                <div className="mt-3 space-y-4">
                  {([1, 2] as const).map((slot) => {
                    const field = slot === 1 ? 'servicesImageUrl' : 'servicesImageUrl2';
                    const url = siteSettings[field] || '';
                    return (
                      <div
                        key={slot}
                        className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start"
                      >
                        <div className="rounded-xl overflow-hidden border border-slate-700 aspect-[16/10] bg-slate-950 relative">
                          {url ? (
                            <img
                              src={url}
                              alt={`Foto Servicios ${slot}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-600 text-[11px] font-bold">
                              Sin foto manual
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col gap-2">
                          <label className="block">
                            <span className="text-[11px] text-slate-400 block mb-1">
                              URL de la foto {slot}
                            </span>
                            <input
                              type="text"
                              value={url}
                              onChange={(e) =>
                                setSiteSettings((prev) => ({
                                  ...prev,
                                  [field]: e.target.value,
                                }))
                              }
                              placeholder="https://..."
                              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] text-slate-400 block mb-1">
                              o subir imagen
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleServicesImageUpload(slot, file);
                              }}
                              className="w-full text-xs text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-amber-600 file:text-white file:text-xs file:font-bold file:cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>

            {/* Panel: Porcentaje de Inicial automático del Precio Total */}
            <div className="rounded-2xl bg-slate-950 border border-blue-700/30 p-5 space-y-3">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1 min-w-[240px]">
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <Percent className="w-4 h-4 text-blue-400" />
                    Porcentaje de Inicial automático
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    En propiedades en <strong className="text-blue-300">VENTA</strong>, el Precio
                    Inicial se calcula automáticamente como este porcentaje del Precio Total.
                    Cámbialo libremente (ej. 5%, 10%, 20%, 30%) y se aplicará en todo el catálogo
                    para las obras que no tengan un inicial manual. Puedes sobrescribirlo obra por
                    obra en el formulario.
                  </p>
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-slate-900 border border-blue-700/40 px-3 py-2">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={siteSettings.initialPricePercent || 20}
                    onChange={(e) => {
                      const pct = Math.min(100, Math.max(1, Number(e.target.value) || 20));
                      setSiteSettings((prev) => ({ ...prev, initialPricePercent: pct }));
                    }}
                    className="w-16 bg-slate-950 border border-blue-700/40 rounded-md text-center text-sm font-mono font-bold text-blue-300 focus:outline-none focus:border-blue-500"
                    title="Porcentaje del Precio Total que se usa como Precio Inicial en ventas"
                  />
                  <span className="text-sm font-bold text-blue-300">%</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Actual:{' '}
                <strong className="text-blue-300">{siteSettings.initialPricePercent || 20}%</strong>{' '}
                del precio total = inicial automático. Recuerda pulsar "Guardar Cambios" para
                aplicarlo al catálogo.
              </p>
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="submit"
                disabled={siteSettingsSaving}
                className="px-8 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-2 shadow-xl shadow-amber-600/30"
              >
                {siteSettingsSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Guardar Cambios de la Portada</span>
              </button>
            </div>
          </form>
        )}

        {activeTab === 'bulk' && (
          <AdminBulkImport
            onHouseAdded={onHouseAdded}
            defaultInitialPercent={Number(siteSettings.initialPricePercent) || 20}
          />
        )}
              </main>
            </>
          )}

      {/* Delete Confirmation Modal */}
      {deletingHouse && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-red-500/30 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <ShieldAlert className="w-6 h-6" />
              <h3 className="text-base font-bold text-white">¿Eliminar proyecto?</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Estás a punto de eliminar permanentemente la obra{' '}
              <strong className="text-white">{houseTitleHelper(deletingHouse)}</strong> de la base
              de datos. Esta acción no se puede deshacer.
            </p>
            {deleteStatusMessage && (
              <p className="text-xs font-bold text-amber-400">{deleteStatusMessage}</p>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setDeletingHouse(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={isDeletingLoading}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-2"
              >
                {isDeletingLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>Sí, Eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
};

function houseTitleHelper(h: HouseProject) {
  return `${h.title} (${h.code})`;
}
