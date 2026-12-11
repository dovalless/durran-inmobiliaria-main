import React, { useState, useEffect } from 'react';
import { Sparkles, Loader2, Trash2, Upload, CheckCircle2, Building2, MapPin, AlertTriangle, X, FileUp, FileText, PlusCircle, DollarSign, Layers, ChevronDown, ChevronUp } from 'lucide-react';
import { HouseProject, FloorPlan } from '../types';
import { uploadHouseImage, saveHouseProject, getDynamicMetadata } from '../lib/supabase';

interface AdminBulkImportProps {
  onHouseAdded: (house: HouseProject) => void;
  defaultInitialPercent?: number;
}

const LISTING_OPTIONS = ['Venta', 'Alquiler', 'Solar'] as const;
const STATUS_OPTIONS = ['Proyecto / En Plano', 'En Construcción', 'Lista para Entregar'];
const ENERGY_OPTIONS = ['A+', 'A', 'B'];

interface DraftProject {
  key: string;
  title: string;
  subtitle: string;
  code: string;
  style: string;
  listingType: 'Venta' | 'Alquiler' | 'Solar';
  city: string;
  mapLink: string;
  separationPriceUSD: number;
  initialPriceUSD: number;
  initialPriceDOP: number;
  initialCurrency: 'USD' | 'DOP';
  initialPercent: number;
  reservationPriceUSD: number;
  reservationPriceDOP: number;
  reservationCurrency: 'USD' | 'DOP';
  installmentCount: number;
  installmentPriceUSD: number;
  installmentPriceDOP: number;
  installmentCurrency: 'USD' | 'DOP';
  deliveryDate: string;
  depositPriceUSD: number;
  depositPriceDOP: number;
  depositNote: string;
  priceEstimateUSD: number;
  priceEstimateDOP: number;
  totalAreaM2: number;
  coveredAreaM2: number;
  bedrooms: number;
  bathrooms: number;
  garageCapacity: number;
  floors: number;
  buildTimeMonths: number;
  energyRating: string;
  buildStatus: string;
  locationZone: string;
  description: string;
  features: string[];
  amenities: {
    hasPool: boolean;
    hasGarden: boolean;
    hasSolarPanels: boolean;
    hasDomotics: boolean;
    hasRooftop: boolean;
    hasSuiteMaster: boolean;
    hasQuinchoBBQ: boolean;
  };
  amenitiesList: string[];
  heroImage: string;
  galleryImages: string[];
  floorPlans: FloorPlan[];
  currencyMode: 'USD' | 'DOP';
}

const AMENITY_LIST: { key: keyof DraftProject['amenities']; label: string }[] = [
  { key: 'hasPool', label: 'Piscina' },
  { key: 'hasGarden', label: 'Jardín' },
  { key: 'hasSolarPanels', label: 'Paneles Solares' },
  { key: 'hasDomotics', label: 'Domótica' },
  { key: 'hasRooftop', label: 'Rooftop' },
  { key: 'hasSuiteMaster', label: 'Suite Master' },
  { key: 'hasQuinchoBBQ', label: 'Quincho/BBQ' },
];

const pickNum = (...vals: any[]): number => {
  for (const v of vals) {
    const n = Number(v);
    if (v !== null && v !== undefined && v !== '' && !Number.isNaN(n)) return n;
  }
  return 0;
};

const pickStr = (...vals: any[]): string => {
  for (const v of vals) {
    if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
  }
  return '';
};

const normalizeDraft = (raw: any, idx: number, defaultPct = 20): DraftProject => ({
  key: `draft_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
  title: pickStr(raw?.title, raw?.name, raw?.nombre, raw?.projectName),
  subtitle: pickStr(raw?.subtitle, raw?.subtitulo, raw?.shortDescription, raw?.tagline),
  code: pickStr(raw?.code, raw?.codigo, raw?.modelCode) || `DURAN-${Math.floor(100 + Math.random() * 900)}`,
  style: pickStr(raw?.style, raw?.estilo) || 'Moderna',
  listingType: (LISTING_OPTIONS as readonly string[]).includes(raw?.listingType) ? raw.listingType : 'Venta',
  city: pickStr(raw?.city, raw?.ciudad, raw?.ubicacion, raw?.municipio) || 'Moca',
  mapLink: pickStr(raw?.mapLink, raw?.mapsLink, raw?.map_link, raw?.maps, raw?.mapUrl),
  separationPriceUSD: pickNum(raw?.separationPriceUSD, raw?.separationPrice, raw?.reservaUSD, raw?.apartPriceUSD),
  initialPriceUSD: pickNum(raw?.separationPriceUSD, raw?.separationPrice, raw?.initialPriceUSD, raw?.initialPrice, raw?.initialUSD, raw?.inicialUSD, raw?.reservaUSD, raw?.apartPriceUSD),
  initialPriceDOP: pickNum(raw?.initialPriceDOP, raw?.initialDOP, raw?.inicialDOP),
  initialCurrency: raw?.initialCurrency === 'DOP' || raw?.initialCurrency === 'USD' ? raw.initialCurrency : 'USD',
  initialPercent: pickNum(raw?.initialPercent, raw?.porcentajeInicial, raw?.percent) || defaultPct,
  reservationPriceUSD: pickNum(raw?.reservationPriceUSD, raw?.reservationUSD, raw?.reservaUSD, raw?.separacionUSD),
  reservationPriceDOP: pickNum(raw?.reservationPriceDOP, raw?.reservationDOP, raw?.reservaDOP),
  reservationCurrency: raw?.reservationCurrency === 'DOP' || raw?.reservationCurrency === 'USD' ? raw.reservationCurrency : 'USD',
  installmentCount: pickNum(raw?.installmentCount, raw?.cuotas, raw?.installments, raw?.months, raw?.meses),
  installmentPriceUSD: pickNum(raw?.installmentPriceUSD, raw?.cuotaUSD, raw?.installmentUSD, raw?.cuotaPrecioUSD),
  installmentPriceDOP: pickNum(raw?.installmentPriceDOP, raw?.cuotaDOP, raw?.installmentDOP, raw?.cuotaPrecioDOP),
  installmentCurrency: raw?.installmentCurrency === 'DOP' || raw?.installmentCurrency === 'USD' ? raw.installmentCurrency : 'USD',
  deliveryDate: pickStr(raw?.deliveryDate, raw?.fechaEntrega, raw?.entrega, raw?.delivery),
  depositPriceUSD: pickNum(raw?.depositPriceUSD, raw?.depositUSD, raw?.depositoUSD, raw?.depositPrice),
  depositPriceDOP: pickNum(raw?.depositPriceDOP, raw?.depositDOP, raw?.depositoDOP, raw?.depositoRD),
  depositNote: pickStr(raw?.depositNote, raw?.depositNoteText, raw?.detalleDeposito, raw?.depositos),
  priceEstimateUSD: pickNum(raw?.priceEstimateUSD, raw?.priceUSD, raw?.price_usd, raw?.precioUSD, raw?.price),
  priceEstimateDOP: pickNum(raw?.priceEstimateDOP, raw?.priceDOP, raw?.price_dop, raw?.precioDOP, raw?.precio_dop, raw?.precioRD),
  totalAreaM2: pickNum(raw?.totalAreaM2, raw?.totalArea, raw?.areaTotalM2, raw?.area, raw?.surfaceM2, raw?.areaM2),
  coveredAreaM2: pickNum(raw?.coveredAreaM2, raw?.coveredArea, raw?.areaCubiertaM2, raw?.builtAreaM2),
  bedrooms: pickNum(raw?.bedrooms, raw?.dormitorios, raw?.habitaciones, raw?.rooms),
  bathrooms: pickNum(raw?.bathrooms, raw?.banos, raw?.baños),
  garageCapacity: pickNum(raw?.garageCapacity, raw?.garage, raw?.cocheras, raw?.parking, raw?.parkingSpots),
  floors: pickNum(raw?.floors, raw?.levels, raw?.plantas, raw?.pisos) || 1,
  buildTimeMonths: pickNum(raw?.buildTimeMonths, raw?.buildTime, raw?.plazoMeses, raw?.monthsToBuild, raw?.constructionTimeMonths),
  energyRating: (ENERGY_OPTIONS as readonly string[]).includes(raw?.energyRating) ? raw.energyRating : 'A',
  buildStatus: (STATUS_OPTIONS as readonly string[]).includes(raw?.buildStatus) ? raw.buildStatus : STATUS_OPTIONS[0],
  locationZone: pickStr(raw?.locationZone, raw?.zone, raw?.barrio, raw?.sector, raw?.location_zone),
  description: String(raw?.description ?? raw?.descripcion ?? ''),
  features: Array.isArray(raw?.features) ? raw.features.map(String) : Array.isArray(raw?.caracteristicas) ? raw.caracteristicas.map(String) : [],
  amenities: {
    hasPool: !!(raw?.amenities?.hasPool ?? raw?.amenities?.piscina ?? raw?.hasPool),
    hasGarden: !!(raw?.amenities?.hasGarden ?? raw?.amenities?.jardin ?? raw?.hasGarden),
    hasSolarPanels: !!(raw?.amenities?.hasSolarPanels ?? raw?.amenities?.panelesSolares ?? raw?.hasSolarPanels),
    hasDomotics: !!(raw?.amenities?.hasDomotics ?? raw?.amenities?.domotica ?? raw?.hasDomotics),
    hasRooftop: !!(raw?.amenities?.hasRooftop ?? raw?.amenities?.rooftop ?? raw?.hasRooftop),
    hasSuiteMaster: !!(raw?.amenities?.hasSuiteMaster ?? raw?.amenities?.suiteMaster ?? raw?.hasSuiteMaster),
    hasQuinchoBBQ: !!(raw?.amenities?.hasQuinchoBBQ ?? raw?.amenities?.quincho ?? raw?.hasQuinchoBBQ),
  },
  amenitiesList: Array.isArray(raw?.amenitiesList)
    ? raw.amenitiesList.filter(Boolean).map(String).slice(0, 14)
    : [],
  heroImage: pickStr(raw?.heroImage, raw?.image, raw?.imageUrl, raw?.mainImage, raw?.foto, raw?.coverImage),
  galleryImages: Array.isArray(raw?.galleryImages)
    ? raw.galleryImages.filter(Boolean).map(String)
    : Array.isArray(raw?.images)
    ? raw.images.filter(Boolean).map(String)
    : Array.isArray(raw?.gallery)
    ? raw.gallery.filter(Boolean).map(String)
    : [],
  floorPlans: Array.isArray(raw?.floorPlans) ? raw.floorPlans : [],
  currencyMode: 'USD',
});

export const AdminBulkImport: React.FC<AdminBulkImportProps> = ({ onHouseAdded, defaultInitialPercent = 20 }) => {
  const [bulkText, setBulkText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [drafts, setDrafts] = useState<DraftProject[]>([]);
  const [analyzeMessage, setAnalyzeMessage] = useState<{ success: boolean; message: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<string | null>(null);
  const [uploadingPlan, setUploadingPlan] = useState<{ key: string; index: number } | null>(null);
  const [selectedGroupTab, setSelectedGroupTab] = useState<string>('todos');
  const [analyzeMode, setAnalyzeMode] = useState<'auto' | 'single' | 'bulk'>('auto');
  const [collapsedDrafts, setCollapsedDrafts] = useState<Set<string>>(new Set());
  const [publishedCount, setPublishedCount] = useState(0);

  // Opciones dinámicas cargadas desde Supabase
  const [dynamicStyles, setDynamicStyles] = useState<string[]>(['Moderna', 'Villa Minimalista', 'Modular Eco', 'Dúplex Urbano', 'Casa de Campo', 'Chalet de Lujo', 'Townhouse', 'Passive House']);
  const [dynamicCities, setDynamicCities] = useState<string[]>(['Moca', 'Santiago', 'Santo Domingo', 'La Vega', 'Punta Cana']);
  const [dynamicZones, setDynamicZones] = useState<string[]>([]);

  useEffect(() => {
    getDynamicMetadata().then((res) => {
      if (res.styles.length > 0) setDynamicStyles(res.styles);
      if (res.cities.length > 0) setDynamicCities(res.cities);
      if (res.zones.length > 0) setDynamicZones(res.zones);
    });
  }, []);

  const updateDraft = (key: string, patch: Partial<DraftProject>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const updateFloorPlan = (key: string, index: number, patch: Partial<FloorPlan>) => {
    setDrafts((prev) =>
      prev.map((d) =>
        d.key === key
          ? { ...d, floorPlans: d.floorPlans.map((p, i) => (i === index ? { ...p, ...patch } : p)) }
          : d
      )
    );
  };

  const addFloorPlan = (key: string) => {
    setDrafts((prev) =>
      prev.map((d) =>
        d.key === key
          ? {
              ...d,
              floorPlans: [
                ...d.floorPlans,
                {
                  level: `Planta ${d.floorPlans.length + 1}`,
                  title: 'Nuevo Nivel',
                  image: '',
                  description: 'Distribución de ambientes',
                  areaM2: 0,
                  rooms: [],
                },
              ],
            }
          : d
      )
    );
  };

  const removeFloorPlan = (key: string, index: number) => {
    setDrafts((prev) =>
      prev.map((d) => (d.key === key ? { ...d, floorPlans: d.floorPlans.filter((_, i) => i !== index) } : d))
    );
  };

  const toggleCollapse = (key: string) => {
    setCollapsedDrafts((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const setAllCollapsed = (collapsed: boolean) => {
    setCollapsedDrafts(collapsed ? new Set(drafts.map((d) => d.key)) : new Set());
  };

  const handleAnalyze = async () => {
    if (!bulkText.trim()) {
      alert('Pega primero el texto de los proyectos.');
      return;
    }
    setAnalyzing(true);
    setAnalyzeMessage(null);
    setPublishMsg(null);
    setDrafts([]);
    try {
      const effectiveMode =
        analyzeMode === 'auto' ? (bulkText.trim().length < 2600 ? 'single' : 'bulk') : analyzeMode;
      const res = await fetch('/api/ai-fill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: effectiveMode, text: bulkText }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.projects) || data.projects.length === 0) {
        throw new Error(data.error || data.message || 'No se detectaron proyectos en el texto.');
      }
      setDrafts(data.projects.map((p: any, i: number) => normalizeDraft(p, i, defaultInitialPercent)));
      setAnalyzeMessage({
        success: true,
        message:
          effectiveMode === 'single'
            ? `Proyecto detectado. Todos los campos ya se llenaron con la IA; revísalos y pulsa "Publicar".`
            : `Se detectaron ${data.projects.length} proyecto(s). Revísalos por grupos y pulsa "Publicar Todos".`,
      });
    } catch (err: any) {
      setAnalyzeMessage({ success: false, message: err?.message || 'No se pudo analizar el texto.' });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setBulkText((prev) => (prev.trim() ? prev + '\n\n' + content : content));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const uploadImage = async (file: File): Promise<string | null> => {
    const res = await uploadHouseImage(file);
    if (res.url) return res.url;
    alert(`Error al subir imagen: ${res.error || 'No se pudo subir'}`);
    return null;
  };

  const handleHeroUpload = async (key: string, file: File) => {
    const url = await uploadImage(file);
    if (url) updateDraft(key, { heroImage: url });
  };

  const handleGalleryUpload = async (key: string, files: FileList) => {
    const urls: string[] = [];
    for (const f of Array.from(files)) {
      const u = await uploadImage(f);
      if (u) urls.push(u);
    }
    if (urls.length > 0) {
      const current = drafts.find((d) => d.key === key);
      updateDraft(key, { galleryImages: [...(current?.galleryImages || []), ...urls] });
    }
  };

  const removeGalleryImage = (key: string, index: number) => {
    const current = drafts.find((d) => d.key === key);
    if (current) {
      updateDraft(key, { galleryImages: current.galleryImages.filter((_, i) => i !== index) });
    }
  };

  const handleFloorPlanUpload = async (key: string, index: number, file: File) => {
    setUploadingPlan({ key, index });
    const url = await uploadImage(file);
    setUploadingPlan(null);
    if (url) updateFloorPlan(key, index, { image: url });
  };

  const publishAll = async () => {
    if (drafts.length === 0) return;
    setPublishing(true);
    setPublishMsg('');
    setPublishedCount(0);
    let ok = 0;
    let fail = 0;
    let firstError = '';

    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (!d.title.trim()) {
        fail++;
        firstError = firstError || `El proyecto #${i + 1} no tiene título.`;
        setPublishedCount(ok);
        continue;
      }
      
      const usdVal = d.currencyMode === 'USD' ? d.priceEstimateUSD : (d.priceEstimateDOP ? d.priceEstimateDOP / 60 : d.priceEstimateUSD);
      const dopVal = d.currencyMode === 'DOP' ? d.priceEstimateDOP : (d.priceEstimateUSD ? d.priceEstimateUSD * 60 : d.priceEstimateDOP);
      const pricePerM2 = Math.round((usdVal || 0) / (d.totalAreaM2 || 1));

      const house: HouseProject & { mapLink?: string } = {
        id: `duran_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 4)}`,
        title: d.title.trim(),
        subtitle: d.subtitle.trim() || d.style,
        code: d.code.trim(),
        style: d.style.trim() as any,
        listingType: d.listingType,
        city: d.city.trim() || 'Moca',
        mapLink: d.mapLink.trim(),
        separationPriceUSD: d.separationPriceUSD || undefined,
        initialPriceUSD: d.initialPriceUSD || d.separationPriceUSD || (d.listingType === 'Venta' && usdVal ? Math.round(usdVal * ((d.initialPercent || 20) / 100)) : 0) || undefined,
        initialPriceDOP: d.initialPriceDOP || undefined,
        initialCurrency: d.initialCurrency,
        reservationPriceUSD: d.reservationPriceUSD || undefined,
        reservationPriceDOP: d.reservationPriceDOP || undefined,
        reservationCurrency: d.reservationCurrency,
        installmentCount: d.installmentCount || undefined,
        installmentPriceUSD: d.installmentPriceUSD || undefined,
        installmentPriceDOP: d.installmentPriceDOP || undefined,
        installmentCurrency: d.installmentCurrency,
        deliveryDate: d.deliveryDate || undefined,
        depositPriceUSD: d.depositPriceUSD || undefined,
        depositPriceDOP: d.depositPriceDOP || undefined,
        depositNote: d.depositNote || undefined,
        depositCurrency: d.listingType === 'Alquiler' ? 'DOP' : 'USD',
        priceCurrency: d.currencyMode === 'DOP' ? 'DOP' : 'USD',
        priceEstimateUSD: usdVal || 0,
        priceEstimateDOP: dopVal || 0,
        pricePerM2USD: pricePerM2,
        totalAreaM2: d.totalAreaM2,
        coveredAreaM2: d.coveredAreaM2,
        bedrooms: d.bedrooms,
        bathrooms: d.bathrooms,
        garageCapacity: d.garageCapacity,
        floors: d.floors,
        buildTimeMonths: d.buildTimeMonths,
        energyRating: d.energyRating as any,
        buildStatus: d.buildStatus as any,
        locationZone: d.locationZone,
        heroImage: d.heroImage || 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
        galleryImages: d.galleryImages.length > 0 ? d.galleryImages : [d.heroImage].filter(Boolean),
        description: d.description,
        features: d.features,
        amenities: d.amenities,
        amenitiesList: d.amenitiesList,
        floorPlans: d.floorPlans,
        finishesOptions: { facade: [], flooring: [] },
        featured: true,
      };

      const res = await saveHouseProject(house as HouseProject);
      if (res.success) {
        ok++;
        onHouseAdded(house as HouseProject);
      } else {
        fail++;
        firstError = firstError || `Error en "${d.title}": ${res.message}`;
      }
      setPublishedCount(ok);
    }

    setPublishing(false);
    setPublishedCount(0);
    alert(`Carga masiva terminada: ${ok} publicado(s), ${fail} con error.`);
    if (fail === 0) {
      setDrafts([]);
      setBulkText('');
      setAnalyzeMessage(null);
      getDynamicMetadata().then((res) => {
        if (res.styles.length > 0) setDynamicStyles(res.styles);
        if (res.cities.length > 0) setDynamicCities(res.cities);
        if (res.zones.length > 0) setDynamicZones(res.zones);
      });
    } else {
      setPublishMsg(firstError);
    }
  };

  // Filtrar borradores según la pestaña grupal seleccionada
  const filteredDrafts = drafts.filter((d) => {
    if (selectedGroupTab === 'todos') return true;
    if (selectedGroupTab === 'venta' && d.listingType === 'Venta') return true;
    if (selectedGroupTab === 'alquiler' && d.listingType === 'Alquiler') return true;
    if (selectedGroupTab === 'solar' && d.listingType === 'Solar') return true;
    if (selectedGroupTab === 'en_plano' && d.buildStatus === 'Proyecto / En Plano') return true;
    if (selectedGroupTab === 'en_construccion' && d.buildStatus === 'En Construcción') return true;
    return false;
  });

  const inputCls =
    'w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-blue-500';
  const rowInputCls =
    'px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-blue-500';
  const labelCls = 'block text-[10px] font-bold text-slate-400 mb-1';

  return (
    <div className="space-y-6 max-w-full overflow-hidden px-2 sm:px-0">
      {/* Instrucciones */}
      <div className="p-4 sm:p-5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 text-xs text-indigo-200 flex flex-col sm:flex-row items-start gap-3">
        <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="block text-white font-bold text-sm">Panel de Administración Dinámico y por Grupos</strong>
          <p>Pega publicaciones con varios proyectos (Ventas, Alquileres, Solares, En Plano, etc.). La IA los clasificará automáticamente y podrás verlos tanto en vista general como agrupados por etapas y categorías.</p>
        </div>
      </div>

      {/* Texto y análisis */}
      <div className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 shadow-xl">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <label className="block text-xs font-bold text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <span>Texto o Publicaciones de Proyectos</span>
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer transition-all border border-slate-700">
            <FileUp className="w-3.5 h-3.5" />
            Subir archivo .txt
            <input
              type="file"
              accept=".txt,text/plain,.md"
              className="hidden"
              onChange={handleFileImport}
            />
          </label>
        </div>
        <textarea
          rows={5}
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder={'Ej: Casa en alquiler, Solar en venta, Villa en plano...'}
          className="w-full p-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none font-mono focus:outline-none focus:border-indigo-500"
        />

        {/* Selector de modo de análisis */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl bg-slate-900/60 border border-slate-800 p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">¿Cuántos proyectos?</span>
            <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-700">
              {([
                { id: 'auto', label: 'Auto (Recomendado)' },
                { id: 'single', label: 'Un solo proyecto' },
                { id: 'bulk', label: 'Varios proyectos' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAnalyzeMode(m.id)}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all whitespace-nowrap ${
                    analyzeMode === m.id ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <span className="text-[10px] text-slate-500 leading-relaxed">
            {analyzeMode === 'auto'
              ? 'Detecta automáticamente: si el texto es corto lo trata como un solo proyecto y rellena todos los campos con la descripción completa.'
              : analyzeMode === 'single'
              ? 'Un solo proyecto: rellena todos los campos y guarda la descripción completa, sin errores.'
              : 'Divide el texto en bloques y analiza varios proyectos en paralelo.'}
          </span>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={analyzing}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all"
          >
            {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{analyzing ? 'Analizando con IA...' : '✨ Analizar y Agrupar con IA'}</span>
          </button>
          {analyzeMessage && (
            <span className={`text-[11px] font-bold ${analyzeMessage.success ? 'text-emerald-400' : 'text-red-400'}`}>
              {analyzeMessage.message}
            </span>
          )}
        </div>
      </div>

      {/* Lista de borradores y Vista por Grupos */}
      {drafts.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-900/80 p-4 rounded-2xl border border-slate-800">
            <span className="text-xs sm:text-sm font-extrabold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-400" />
              <span>Gestión por Grupos ({drafts.length} total)</span>
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setAllCollapsed(true)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 border border-slate-700 transition-all"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                Colapsar
              </button>
              <button
                type="button"
                onClick={() => setAllCollapsed(false)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 border border-slate-700 transition-all"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                Expandir
              </button>
              <button
                type="button"
                onClick={publishAll}
                disabled={publishing}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-xl shadow-emerald-600/30 transition-all"
              >
                {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>
                  {publishing
                    ? `Publicando ${publishedCount}/${drafts.length}...`
                    : `Publicar Todos (${drafts.length})`}
                </span>
              </button>
            </div>
          </div>

          {/* Pestañas de Grupos / Etapas */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
            {[
              { id: 'todos', label: `Ver Todos (${drafts.length})` },
              { id: 'venta', label: `Ventas (${drafts.filter(d => d.listingType === 'Venta').length})` },
              { id: 'alquiler', label: `Alquileres (${drafts.filter(d => d.listingType === 'Alquiler').length})` },
              { id: 'solar', label: `Solares (${drafts.filter(d => d.listingType === 'Solar').length})` },
              { id: 'en_plano', label: `En Plano (${drafts.filter(d => d.buildStatus === 'Proyecto / En Plano').length})` },
              { id: 'en_construccion', label: `En Construcción (${drafts.filter(d => d.buildStatus === 'En Construcción').length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedGroupTab(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  selectedGroupTab === tab.id
                    ? 'bg-blue-600 text-white border-blue-500 shadow-lg shadow-blue-600/20'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {publishMsg && (
            <p className="text-xs font-bold text-amber-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {publishMsg}
            </p>
          )}

          <div className="space-y-6">
            {filteredDrafts.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-500">
                No hay proyectos en este grupo o categoría seleccionada.
              </div>
            ) : (
              filteredDrafts.map((d, idx) => (
                <div key={d.key} className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleCollapse(d.key)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-all shrink-0"
                        title={collapsedDrafts.has(d.key) ? 'Expandir borrador' : 'Colapsar borrador'}
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${collapsedDrafts.has(d.key) ? '-rotate-90' : ''}`} />
                      </button>
                      <span className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center gap-2 min-w-0">
                        <Building2 className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          Proyecto #{idx + 1} — <span className="text-white font-extrabold">{d.title || 'Sin título'}</span>
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/50 border border-emerald-500/30 px-1.5 py-0.5 rounded-md shrink-0">[{d.listingType}]</span>
                      <span className="text-[10px] font-mono text-amber-400 bg-amber-950/50 border border-amber-500/30 px-1.5 py-0.5 rounded-md hidden sm:inline-block">[{d.buildStatus}]</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {collapsedDrafts.has(d.key) && (
                        <span className="text-[10px] text-slate-400 font-mono hidden sm:inline-block">
                          {d.city || '—'} · {d.priceEstimateUSD ? `$${Number(d.priceEstimateUSD).toLocaleString('en-US')}` : d.priceEstimateDOP ? `RD$${Number(d.priceEstimateDOP).toLocaleString('en-US')}` : '—'} · {d.bedrooms} hab · {d.totalAreaM2}m²
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setDrafts((prev) => prev.filter((x) => x.key !== d.key))}
                        className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/40 text-red-400 text-xs font-bold flex items-center gap-1.5 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Eliminar
                      </button>
                    </div>
                  </div>

                  {collapsedDrafts.has(d.key) ? (
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => toggleCollapse(d.key)}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all"
                      >
                        <ChevronDown className="w-3.5 h-3.5 inline-block mr-1 -rotate-90" />
                        Editar este proyecto
                      </button>
                      {d.amenitiesList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {d.amenitiesList.slice(0, 6).map((am, ai) => (
                            <span key={ai} className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] text-slate-300 font-bold">
                              {am}
                            </span>
                          ))}
                          {d.amenitiesList.length > 6 && (
                            <span className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] text-slate-500 font-bold">
                              +{d.amenitiesList.length - 6} más
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>

                  {/* Datos principales */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Título *</label>
                      <input
                        className={inputCls}
                        value={d.title}
                        onChange={(e) => updateDraft(d.key, { title: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Código</label>
                      <input
                        className={inputCls}
                        value={d.code}
                        onChange={(e) => updateDraft(d.key, { code: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Operación (Grupo)</label>
                      <select
                        className={inputCls}
                        value={d.listingType}
                        onChange={(e) => updateDraft(d.key, { listingType: e.target.value as any })}
                      >
                        {LISTING_OPTIONS.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Estilo de Casa (Dinámico)</label>
                      <input
                        className={inputCls}
                        list={`styles-list-${d.key}`}
                        value={d.style}
                        onChange={(e) => updateDraft(d.key, { style: e.target.value })}
                        placeholder="Ej. Renacentista, Moderna..."
                      />
                      <datalist id={`styles-list-${d.key}`}>
                        {dynamicStyles.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className={labelCls}>Ciudad</label>
                      <input
                        className={inputCls}
                        list={`city-list-${d.key}`}
                        value={d.city}
                        onChange={(e) => updateDraft(d.key, { city: e.target.value })}
                        placeholder="Ej. Moca, Santiago..."
                      />
                      <datalist id={`city-list-${d.key}`}>
                        {dynamicCities.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>

                    {/* Selector de Precio con Moneda USD / DOP */}
                    <div className="sm:col-span-2 p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className={`${labelCls} mb-0 flex items-center gap-1`}>
                          <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                          Precio Principal
                        </label>
                        <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-700">
                          <button
                            type="button"
                            onClick={() => updateDraft(d.key, { currencyMode: 'USD' })}
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${d.currencyMode === 'USD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                          >
                            USD ($)
                          </button>
                          <button
                            type="button"
                            onClick={() => updateDraft(d.key, { currencyMode: 'DOP' })}
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all ${d.currencyMode === 'DOP' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
                          >
                            DOP (RD$)
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[9px] text-slate-400 block">En Dólares (USD)</span>
                          <input
                            type="number"
                            className={inputCls}
                            value={d.priceEstimateUSD || ''}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              updateDraft(d.key, {
                                priceEstimateUSD: val,
                                priceEstimateDOP: Math.round(val * 60),
                              });
                            }}
                          />
                        </div>
                        <div>
                          <span className="text-[9px] text-slate-400 block">En Pesos (RD$)</span>
                          <input
                            type="number"
                            className={inputCls}
                            value={d.priceEstimateDOP || ''}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              updateDraft(d.key, {
                                priceEstimateDOP: val,
                                priceEstimateUSD: Math.round(val / 60),
                              });
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>Área Total (m²)</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.totalAreaM2}
                        onChange={(e) => updateDraft(d.key, { totalAreaM2: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Área Cubierta (m²)</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.coveredAreaM2}
                        onChange={(e) => updateDraft(d.key, { coveredAreaM2: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Dormitorios</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.bedrooms}
                        onChange={(e) => updateDraft(d.key, { bedrooms: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Baños</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.bathrooms}
                        onChange={(e) => updateDraft(d.key, { bathrooms: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Cocheras</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.garageCapacity}
                        onChange={(e) => updateDraft(d.key, { garageCapacity: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Plantas / Niveles</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.floors}
                        onChange={(e) => updateDraft(d.key, { floors: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Meses de Construcción</label>
                      <input
                        type="number"
                        className={inputCls}
                        value={d.buildTimeMonths}
                        onChange={(e) => updateDraft(d.key, { buildTimeMonths: Number(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Eficiencia Energética</label>
                      <select
                        className={inputCls}
                        value={d.energyRating}
                        onChange={(e) => updateDraft(d.key, { energyRating: e.target.value })}
                      >
                        {ENERGY_OPTIONS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Estado de Obra (Etapa)</label>
                      <select
                        className={inputCls}
                        value={d.buildStatus}
                        onChange={(e) => updateDraft(d.key, { buildStatus: e.target.value })}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelCls}>Zona / Sector</label>
                      <input
                        className={inputCls}
                        list={`zones-list-${d.key}`}
                        value={d.locationZone}
                        onChange={(e) => updateDraft(d.key, { locationZone: e.target.value })}
                        placeholder="Ej. Barrios Privados, Countries, Zonas Urbanas..."
                      />
                      <datalist id={`zones-list-${d.key}`}>
                        {dynamicZones.map((z) => (
                          <option key={z} value={z} />
                        ))}
                      </datalist>
                    </div>
                    <div className="sm:col-span-4">
                      <label className={`${labelCls} flex items-center gap-1`}>
                        <MapPin className="w-3 h-3 text-emerald-400" />
                        Link de Google Maps / Waze
                      </label>
                      <input
                        className={inputCls}
                        placeholder='Link de Google Maps o nombre de ciudad (ej: "Moca")'
                        value={d.mapLink}
                        onChange={(e) => updateDraft(d.key, { mapLink: e.target.value })}
                      />
                    </div>
                  </div>

                  {/* Plan de Pagos (Inicial, Separación/Reserva y Cuotas) */}
                  <div className="p-4 rounded-xl bg-slate-900 border border-indigo-800 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className={`${labelCls} text-white font-bold mb-0`}>Plan de Pagos (Inicial, Separación / Reserva y Cuotas)</label>
                      {d.listingType === 'Venta' && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1">
                          <span className="text-[9px] text-slate-400 font-bold">% del total:</span>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            className="w-12 bg-slate-900 border border-indigo-700/40 rounded-md text-center text-[11px] font-mono font-bold text-indigo-300 focus:outline-none focus:border-indigo-500"
                            value={d.initialPercent || ''}
                            onChange={(e) => updateDraft(d.key, { initialPercent: Math.min(100, Math.max(1, Number(e.target.value) || 0)) })}
                            title="Porcentaje del precio total que se usa como Precio Inicial en ventas"
                          />
                          <span className="text-[10px] text-indigo-300 font-bold">%</span>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-[9px] text-slate-400 block mb-1">Precio Inicial (USD)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.initialPriceUSD || ''}
                          onChange={(e) => updateDraft(d.key, { initialPriceUSD: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-[9px] text-slate-400 block mb-1">Precio Inicial (DOP)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.initialPriceDOP || ''}
                          onChange={(e) => updateDraft(d.key, { initialPriceDOP: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-[9px] text-slate-400 block mb-1">Separación / Reserva (USD)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.reservationPriceUSD || ''}
                          onChange={(e) => updateDraft(d.key, { reservationPriceUSD: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-[9px] text-slate-400 block mb-1">Separación / Reserva (DOP)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.reservationPriceDOP || ''}
                          onChange={(e) => updateDraft(d.key, { reservationPriceDOP: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block mb-1">Nº de Cuotas</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.installmentCount || ''}
                          onChange={(e) => updateDraft(d.key, { installmentCount: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block mb-1">Precio Cuota (USD)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.installmentPriceUSD || ''}
                          onChange={(e) => updateDraft(d.key, { installmentPriceUSD: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block mb-1">Precio Cuota (DOP)</span>
                        <input
                          type="number"
                          className={inputCls}
                          value={d.installmentPriceDOP || ''}
                          onChange={(e) => updateDraft(d.key, { installmentPriceDOP: Number(e.target.value) || 0 })}
                        />
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block mb-1">Fecha de Entrega</span>
                        <input
                          className={inputCls}
                          value={d.deliveryDate}
                          onChange={(e) => updateDraft(d.key, { deliveryDate: e.target.value })}
                          placeholder="ej: marzo 2028"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500">En ventas, si el inicial queda en 0 se aplicará automáticamente el {d.initialPercent || 20}% del precio total al publicar.</p>
                  </div>

                  {/* Imágenes */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-900 border border-slate-800">
                    <div className="space-y-2">
                      <label className={labelCls}>Imagen Principal</label>
                      {d.heroImage ? (
                        <img src={d.heroImage} alt="Hero" className="w-full h-32 object-cover rounded-lg border border-slate-700" />
                      ) : (
                        <div className="w-full h-32 rounded-lg border border-dashed border-slate-700 flex items-center justify-center text-[10px] text-slate-500">
                          Sin imagen principal
                        </div>
                      )}
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer transition-all shadow">
                        <Upload className="w-3.5 h-3.5" />
                        Subir Imagen Principal
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files?.[0]) handleHeroUpload(d.key, e.target.files[0]);
                          }}
                        />
                      </label>
                    </div>

                    <div className="space-y-2">
                      <label className={labelCls}>Galería de Imágenes</label>
                      <div className="flex gap-2 flex-wrap min-h-[5rem] items-center">
                        {d.galleryImages.length > 0 ? (
                          d.galleryImages.map((g, gi) => (
                            <div key={gi} className="relative">
                              <img src={g} alt="Galería" className="w-16 h-16 object-cover rounded-lg border border-slate-700" />
                              <button
                                type="button"
                                onClick={() => removeGalleryImage(d.key, gi)}
                                className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-red-600 text-white shadow"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))
                        ) : (
                          <span className="text-[10px] text-slate-500">Sin imágenes de galería</span>
                        )}
                      </div>
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer transition-all border border-slate-700">
                        <Upload className="w-3.5 h-3.5" />
                        Subir a Galería
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) handleGalleryUpload(d.key, e.target.files);
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Descripción y características */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Descripción del Proyecto</label>
                      <textarea
                        rows={3}
                        className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none focus:outline-none focus:border-blue-500"
                        value={d.description}
                        onChange={(e) => updateDraft(d.key, { description: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Características (1 por línea)</label>
                      <textarea
                        rows={3}
                        className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white resize-none font-mono focus:outline-none focus:border-blue-500"
                        value={d.features.join('\n')}
                        onChange={(e) =>
                          updateDraft(d.key, {
                            features: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Amenities */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {AMENITY_LIST.map(({ key, label }) => (
                      <label
                        key={key}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border transition-all ${
                          d.amenities[key]
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-500/50 shadow'
                            : 'bg-slate-900 text-slate-400 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="hidden"
                          checked={d.amenities[key]}
                          onChange={(e) =>
                            updateDraft(d.key, { amenities: { ...d.amenities, [key]: e.target.checked } })
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>

                  {/* Planos del Proyecto */}
                  <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <label className={`${labelCls} flex items-center gap-1.5 mb-0 text-white font-bold`}>
                        <FileText className="w-3.5 h-3.5 text-blue-400" />
                        <span>Planos del Proyecto</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => addFloorPlan(d.key)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1 shadow"
                      >
                        <PlusCircle className="w-3.5 h-3.5" /> Agregar Plano / Nivel
                      </button>
                    </div>

                    {d.floorPlans.length === 0 && (
                      <span className="text-[10px] text-slate-500 block">
                        Sin planos agregados.
                      </span>
                    )}

                    <div className="space-y-3">
                      {d.floorPlans.map((plan, pIdx) => (
                        <div key={pIdx} className="p-3 rounded-xl bg-slate-950 border border-slate-700 space-y-3">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <input
                              type="text"
                              className={`${rowInputCls} w-full sm:w-1/3`}
                              value={plan.level}
                              onChange={(e) => updateFloorPlan(d.key, pIdx, { level: e.target.value })}
                              placeholder="Nivel (ej. Planta Baja)"
                            />
                            <input
                              type="text"
                              className={`${rowInputCls} flex-1`}
                              value={plan.title}
                              onChange={(e) => updateFloorPlan(d.key, pIdx, { title: e.target.value })}
                              placeholder="Título del plano..."
                            />
                            <button
                              type="button"
                              onClick={() => removeFloorPlan(d.key, pIdx)}
                              className="p-2 rounded-lg bg-red-600/20 hover:bg-red-600/40 text-red-400"
                              title="Eliminar plano"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2 items-center">
                            <input
                              type="url"
                              className={`${rowInputCls} w-full flex-1`}
                              value={plan.image}
                              onChange={(e) => updateFloorPlan(d.key, pIdx, { image: e.target.value })}
                              placeholder="URL de imagen o PDF del plano..."
                            />
                            <label className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer transition-all shrink-0">
                              <Upload className="w-3.5 h-3.5" />
                              {uploadingPlan?.key === d.key && uploadingPlan.index === pIdx
                                ? 'Subiendo...'
                                : 'Subir Plano'}
                              <input
                                type="file"
                                accept="image/*,application/pdf"
                                className="hidden"
                                onChange={(e) => {
                                  if (e.target.files?.[0]) handleFloorPlanUpload(d.key, pIdx, e.target.files[0]);
                                }}
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={publishAll}
              disabled={publishing}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-xl shadow-emerald-600/30 transition-all"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{publishing ? `Publicando ${publishedCount}/${drafts.length}...` : `Publicar Todos (${drafts.length})`}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
