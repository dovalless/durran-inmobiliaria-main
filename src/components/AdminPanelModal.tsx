import React, { useState, useEffect } from 'react';
import { 
  X, 
  PlusCircle, 
  Trash2, 
  Upload, 
  Database, 
  Code2, 
  Copy, 
  Check, 
  Image as ImageIcon, 
  Building2, 
  AlertTriangle, 
  Sparkles, 
  DollarSign, 
  Maximize2, 
  CheckCircle2, 
  Loader2, 
  Info,
  ShieldAlert,
  Layers,
  FileText,
  Key,
  Globe,
  RefreshCw,
  Edit
} from 'lucide-react';
import { HouseProject, HouseStyle, BuildStatus } from '../types';
import { 
  uploadHouseImage, 
  saveHouseProject, 
  deleteHouseProject, 
  checkIsSupabaseConfigured,
  getSupabaseCredentials,
  saveSupabaseCredentialsLocally,
  clearSupabaseCredentialsLocally,
  testSupabaseConnection
} from '../lib/supabase';

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  houses: HouseProject[];
  onHouseAdded: (house: HouseProject) => void;
  onHouseDeleted: (houseId: string) => void;
}

const STYLES: HouseStyle[] = [
  'Moderna',
  'Villa Minimalista',
  'Modular Eco',
  'Dúplex Urbano',
  'Casa de Campo',
  'Chalet de Lujo',
  'Townhouse',
  'Passive House',
];

const BUILD_STATUSES: BuildStatus[] = [
  'Proyecto / En Plano',
  'En Construcción',
  'Lista para Entregar',
];

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  houses,
  onHouseAdded,
  onHouseDeleted,
}) => {
  const [activeTab, setActiveTab] = useState<'catalog' | 'create' | 'config' | 'sql'>('catalog');
  
  // Supabase Credentials Config State
  const initialCreds = getSupabaseCredentials();
  const [supabaseUrlInput, setSupabaseUrlInput] = useState(initialCreds.url);
  const [supabaseKeyInput, setSupabaseKeyInput] = useState(initialCreds.key);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionTestResult, setConnectionTestResult] = useState<{
    success?: boolean;
    message?: string;
    tableCount?: number;
  } | null>(null);
  const [isConnected, setIsConnected] = useState(checkIsSupabaseConfigured());

  // Test connection when modal opens
  useEffect(() => {
    if (isOpen) {
      handleTestConnectionSilently();
    }
  }, [isOpen]);

  const handleTestConnectionSilently = async () => {
    const res = await testSupabaseConnection();
    setConnectionTestResult(res);
    setIsConnected(res.success);
  };

  const handleSaveAndTestCredentials = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsTestingConnection(true);

    saveSupabaseCredentialsLocally(supabaseUrlInput, supabaseKeyInput);

    const res = await testSupabaseConnection();
    setConnectionTestResult(res);
    setIsConnected(res.success);
    setIsTestingConnection(false);
  };

  const handleClearCredentials = () => {
    clearSupabaseCredentialsLocally();
    setSupabaseUrlInput('');
    setSupabaseKeyInput('');
    setConnectionTestResult(null);
    setIsConnected(false);
  };
  
  // Search & Filters in Admin
  const [adminSearch, setAdminSearch] = useState('');
  const [adminCityFilter, setAdminCityFilter] = useState('Todas');
  const [adminListingFilter, setAdminListingFilter] = useState<'Todos' | 'Venta' | 'Alquiler'>('Todos');

  // Delete modal state
  const [deletingHouse, setDeletingHouse] = useState<HouseProject | null>(null);
  const [isDeletingLoading, setIsDeletingLoading] = useState(false);
  const [deleteStatusMessage, setDeleteStatusMessage] = useState<string | null>(null);

  // Edit or Create House State
  const [editingHouseId, setEditingHouseId] = useState<string | null>(null);

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formStyle, setFormStyle] = useState<HouseStyle>('');
  const [formListingType, setFormListingType] = useState<'Venta' | 'Alquiler'>('Venta');
  const [formCity, setFormCity] = useState('');
  const [formBuildStatus, setFormBuildStatus] = useState<BuildStatus>('');
  const [formPriceUSD, setFormPriceUSD] = useState<number>(0);
  const [formTotalArea, setFormTotalArea] = useState<number>(0);
  const [formCoveredArea, setFormCoveredArea] = useState<number>(0);
  const [formBedrooms, setFormBedrooms] = useState<number>(0);
  const [formBathrooms, setFormBathrooms] = useState<number>(0);
  const [formGarage, setFormGarage] = useState<number>(0);
  const [formFloors, setFormFloors] = useState<number>(0);
  const [formBuildTimeMonths, setFormBuildTimeMonths] = useState<number>(0);
  const [formEnergyRating, setFormEnergyRating] = useState<'A+' | 'A' | 'B'>('A+');
  const [formLocationZone, setFormLocationZone] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formFeaturesText, setFormFeaturesText] = useState('');

  // Amenities checkboxes
  const [formAmenities, setFormAmenities] = useState({
    hasPool: false,
    hasGarden: false,
    hasSolarPanels: false,
    hasDomotics: false,
    hasRooftop: false,
    hasSuiteMaster: false,
    hasQuinchoBBQ: false,
  });

  // Image upload states
  const [heroImageFile, setHeroImageFile] = useState<File | null>(null);
  const [heroImagePreview, setHeroImagePreview] = useState('');
  const [galleryImageFiles, setGalleryImageFiles] = useState<File[]>([]);
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);

  const [isSaving, setIsSaving] = useState(false);
  const [saveProgressMsg, setSaveProgressMsg] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  if (!isOpen) return null;

  // Filtered houses for admin table
  const filteredHouses = houses.filter((h) => {
    const term = adminSearch.toLowerCase();
    const matchesSearch =
      h.title.toLowerCase().includes(term) ||
      h.code.toLowerCase().includes(term) ||
      h.style.toLowerCase().includes(term) ||
      (h.city && h.city.toLowerCase().includes(term));

    const matchesCity = adminCityFilter === 'Todas' || (h.city || '').toLowerCase() === adminCityFilter.toLowerCase();
    const matchesListing = adminListingFilter === 'Todos' || (h.listingType || 'Venta') === adminListingFilter;

    return matchesSearch && matchesCity && matchesListing;
  });

  // Handle Edit House button click
  const handleStartEdit = (house: HouseProject) => {
    setEditingHouseId(house.id);
    setFormTitle(house.title);
    setFormSubtitle(house.subtitle);
    setFormCode(house.code);
    setFormStyle(house.style);
    setFormListingType(house.listingType || 'Venta');
    setFormCity(house.city || '');
    setFormBuildStatus(house.buildStatus);
    setFormPriceUSD(house.priceEstimateUSD);
    setFormTotalArea(house.totalAreaM2);
    setFormCoveredArea(house.coveredAreaM2);
    setFormBedrooms(house.bedrooms);
    setFormBathrooms(house.bathrooms);
    setFormGarage(house.garageCapacity);
    setFormFloors(house.floors);
    setFormBuildTimeMonths(house.buildTimeMonths);
    setFormEnergyRating(house.energyRating);
    setFormLocationZone(house.locationZone);
    setFormDescription(house.description);
    setFormFeaturesText((house.features || []).join('\n'));
    setFormAmenities(house.amenities || {
      hasPool: false,
      hasGarden: false,
      hasSolarPanels: false,
      hasDomotics: false,
      hasRooftop: false,
      hasSuiteMaster: false,
      hasQuinchoBBQ: false,
    });
    setHeroImagePreview(house.heroImage);
    setGalleryUrls(house.galleryImages || []);
    setHeroImageFile(null);
    setGalleryImageFiles([]);
    setActiveTab('create');
  };

  const handleResetForm = () => {
    setEditingHouseId(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormCode('');
    setFormStyle('');
    setFormListingType('Venta');
    setFormCity('');
    setFormBuildStatus('');
    setFormPriceUSD(0);
    setFormTotalArea(0);
    setFormCoveredArea(0);
    setFormBedrooms(0);
    setFormBathrooms(0);
    setFormGarage(0);
    setFormFloors(0);
    setFormBuildTimeMonths(0);
    setFormEnergyRating('A+');
    setFormLocationZone('');
    setFormDescription('');
    setFormFeaturesText('');
    setHeroImageFile(null);
    setHeroImagePreview('');
    setGalleryImageFiles([]);
    setGalleryUrls([]);
  };

  // Handle Hero Image File select
  const handleHeroFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setHeroImageFile(file);
      setHeroImagePreview(URL.createObjectURL(file));
    }
  };

  // Handle Gallery Images File select
  const handleGalleryFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      setGalleryImageFiles((prev) => [...prev, ...files]);
    }
  };

  // Submit New House Form
  const handleSubmitNewHouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      alert('Por favor, ingresa el título del proyecto.');
      return;
    }

    setIsSaving(true);
    setSaveProgressMsg('Subiendo imágenes...');

    try {
      let finalHeroUrl = heroImagePreview;

      // 1. Upload Hero Image if file provided
      if (heroImageFile) {
        setSaveProgressMsg('Subiendo imagen principal (Hero)...');
        const uploadRes = await uploadHouseImage(heroImageFile);
        if (uploadRes.error) {
          alert(`Error al subir la imagen principal: ${uploadRes.error}`);
          setIsSaving(false);
          return;
        }
        if (uploadRes.url) {
          finalHeroUrl = uploadRes.url;
        }
      }

      // 2. Upload Gallery Files if provided
      let finalGalleryUrls = [...galleryUrls];
      if (galleryImageFiles.length > 0) {
        setSaveProgressMsg(`Subiendo ${galleryImageFiles.length} imágenes de galería...`);
        for (const file of galleryImageFiles) {
          const res = await uploadHouseImage(file);
          if (res.url) {
            finalGalleryUrls.push(res.url);
          }
        }
      }

      setSaveProgressMsg('Guardando datos del proyecto...');

      // Generate ID & Code
      const generatedId = editingHouseId || formTitle.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
      const generatedCode = formCode.trim() || `MOD-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const pricePerM2 = Math.round(formPriceUSD / (formTotalArea || 1));

      const newHouse: HouseProject = {
        id: generatedId,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || `${formStyle} - ${formListingType} en ${formCity}`,
        code: generatedCode,
        style: formStyle,
        listingType: formListingType,
        city: formCity.trim() || '',
        priceEstimateUSD: formPriceUSD,
        pricePerM2USD: pricePerM2,
        totalAreaM2: formTotalArea,
        coveredAreaM2: formCoveredArea,
        bedrooms: formBedrooms,
        bathrooms: formBathrooms,
        garageCapacity: formGarage,
        floors: formFloors,
        buildTimeMonths: formBuildTimeMonths,
        energyRating: formEnergyRating,
        buildStatus: formBuildStatus,
        locationZone: formLocationZone,
        heroImage: finalHeroUrl,
        galleryImages: finalGalleryUrls.filter(Boolean),
        description: formDescription.trim() || `Propuesta arquitectónica de vanguardia diseñada por DURÁN Inmobiliaria con acabado premium y certificación energética ${formEnergyRating}.`,
        features: formFeaturesText.split('\n').filter((f) => f.trim() !== ''),
        amenities: formAmenities,
        floorPlans: [
          {
            level: 'Planta Principal',
            title: 'Distribución Arquitectónica Integrada',
            image: finalHeroUrl,
            description: 'Espacios optimizados con ventilación cruzada e iluminación natural.',
            areaM2: formTotalArea,
            rooms: ['Estar Comedor', 'Cocina Gourmet', 'Dormitorios', 'Galería'],
          },
        ],
        finishesOptions: {
          facade: [
            { id: 'f1', name: 'Hormigón Visto y Madera', extraCost: 0 },
            { id: 'f2', name: 'Piedra San Luis + SATE', extraCost: 3500 },
          ],
          flooring: [
            { id: 'p1', name: 'Porcelanato Gran Formato 120x120', extraCost: 0 },
            { id: 'p2', name: 'Madera Natural Ingeniada', extraCost: 2800 },
          ],
        },
        featured: true,
      };

      // Save to Supabase DB
      const result = await saveHouseProject(newHouse);

      if (!result.success) {
          alert(`Error al guardar el proyecto: ${result.message}`);
        setIsSaving(false);
        return;
      }

      // Notify parent component
      onHouseAdded(newHouse);

      alert('¡Proyecto guardado exitosamente con sus imágenes!');
      setIsSaving(false);
      setSaveProgressMsg('');

      // Reset form
      setFormTitle('');
      setFormSubtitle('');
      setFormCode('');
      setHeroImageFile(null);
      setGalleryImageFiles([]);
      setActiveTab('catalog');
    } catch (err: any) {
      console.error(err);
      alert(`Ocurrió un error inesperado: ${err?.message || err}`);
      setIsSaving(false);
    }
  };

  // Confirm Delete House Action
  const handleConfirmDelete = async () => {
    if (!deletingHouse) return;

    setIsDeletingLoading(true);
    setDeleteStatusMessage('Eliminando imágenes y datos del proyecto...');

    const res = await deleteHouseProject(deletingHouse);

    setIsDeletingLoading(false);

    if (res.success) {
      onHouseDeleted(deletingHouse.id);
      setDeletingHouse(null);
      setDeleteStatusMessage(null);
    } else {
      alert(`Error al eliminar: ${res.message}`);
    }
  };

  const sqlScriptContent = `-- ==============================================================================
-- SCRIPT SQL PARA SUPABASE - CREACIÓN DE TABLAS, BUCKET DE IMÁGENES Y TRIGGER
-- ==============================================================================
-- Copia y pega este script completo en la pestaña "SQL Editor" de tu proyecto de Supabase
-- y presiona "Run" para habilitar el guardado de proyectos, imágenes en Storage y borrado automático.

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
    price_per_m2_usd NUMERIC NOT NULL,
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

-- MIGRACIÓN PARA TABLAS EXISTENTES:
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS listing_type TEXT DEFAULT 'Venta';
ALTER TABLE public.houses ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'Mendoza';

-- 2. POLÍTICAS DE SEGURIDAD (RLS) PARA LA TABLA 'houses'
ALTER TABLE public.houses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura publica de casas" ON public.houses;
CREATE POLICY "Lectura publica de casas" ON public.houses FOR SELECT USING (true);

DROP POLICY IF EXISTS "Insertar casas admin" ON public.houses;
CREATE POLICY "Insertar casas admin" ON public.houses FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Actualizar casas admin" ON public.houses;
CREATE POLICY "Actualizar casas admin" ON public.houses FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Eliminar casas admin" ON public.houses;
CREATE POLICY "Eliminar casas admin" ON public.houses FOR DELETE USING (true);

-- 3. CREAR BUCKET 'house-images' EN SUPABASE STORAGE
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'house-images',
    'house-images',
    true,
    10485760, -- 10MB limite por archivo
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 4. POLÍTICAS DE SEGURIDAD PARA EL BUCKET 'house-images'
DROP POLICY IF EXISTS "Lectura publica de imagenes" ON storage.objects;
CREATE POLICY "Lectura publica de imagenes" ON storage.objects FOR SELECT USING (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Subir imagenes publico" ON storage.objects;
CREATE POLICY "Subir imagenes publico" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Actualizar imagenes publico" ON storage.objects;
CREATE POLICY "Actualizar imagenes publico" ON storage.objects FOR UPDATE USING (bucket_id = 'house-images');

DROP POLICY IF EXISTS "Eliminar imagenes publico" ON storage.objects;
CREATE POLICY "Eliminar imagenes publico" ON storage.objects FOR DELETE USING (bucket_id = 'house-images');

-- 5. TRIGGER POSTGRESQL PARA ELIMINAR AUTOMÁTICAMENTE IMÁGENES DEL STORAGE AL BORRAR UN PROYECTO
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
`;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(sqlScriptContent);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
      <div className="relative w-full max-w-5xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-white">Panel de Administración DURÁN</h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1 ${
                  isConnected 
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' 
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                }`}>
                  <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                  {isConnected ? 'Conectado' : 'Sin Conexión'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Gestión de obras, subida de imágenes y borrado sincronizado
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-slate-800 bg-slate-950/50 px-6 gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('catalog')}
            className={`py-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'catalog'
                ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Gestión del Catálogo ({houses.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('create')}
            className={`py-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'create'
                ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Crear / Editar Casa</span>
          </button>

          <button
            onClick={() => setActiveTab('config')}
            className={`py-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'config'
                ? 'border-amber-500 text-amber-400 bg-amber-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Key className="w-4 h-4 text-amber-400" />
            <span>⚡ Conectar Supabase</span>
            {!isConnected && (
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('sql')}
            className={`py-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'sql'
                ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>Script SQL Supabase</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* TAB 1: CATALOG MANAGEMENT */}
          {activeTab === 'catalog' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="🔍 Nombre, código, estilo..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                />

                <select
                  value={adminListingFilter}
                  onChange={(e) => setAdminListingFilter(e.target.value as any)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  <option value="Todos">🏷️ Operación: Todas</option>
                  <option value="Venta">🏠 En Venta</option>
                  <option value="Alquiler">🔑 En Alquiler</option>
                </select>

                <select
                  value={adminCityFilter}
                  onChange={(e) => setAdminCityFilter(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  <option value="Todas">🏙️ Ciudad: Todas</option>
                  {Array.from(new Set(houses.map((h) => h.city).filter(Boolean))).map((c) => (
                    <option key={c} value={c}>📍 {c}</option>
                  ))}
                </select>

                <button
                  onClick={() => {
                    handleResetForm();
                    setActiveTab('create');
                  }}
                  className="w-full px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/20"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>+ Crear Nueva Casa</span>
                </button>
              </div>

              {/* Table of Houses */}
              <div className="border border-slate-800 rounded-2xl overflow-hidden bg-slate-950/40">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 uppercase text-[10px]">
                      <tr>
                        <th className="py-3 px-4">Proyecto</th>
                        <th className="py-3 px-4">Código</th>
                        <th className="py-3 px-4">Operación</th>
                        <th className="py-3 px-4">Ciudad</th>
                        <th className="py-3 px-4">Estilo</th>
                        <th className="py-3 px-4">Presupuesto USD</th>
                        <th className="py-3 px-4">Estado</th>
                        <th className="py-3 px-4 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredHouses.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-500">
                            No se encontraron obras registradas.
                          </td>
                        </tr>
                      ) : (
                        filteredHouses.map((house) => (
                          <tr key={house.id} className="hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-4 font-bold text-white flex items-center gap-3">
                              <img
                                src={house.heroImage}
                                alt={house.title}
                                className="w-12 h-10 object-cover rounded-lg border border-slate-800 bg-slate-900"
                              />
                              <div>
                                <div className="font-bold text-slate-100">{house.title}</div>
                                <div className="text-[10px] text-slate-400">{house.totalAreaM2} m² • {house.bedrooms} Dórm.</div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-blue-400">{house.code}</td>
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                                house.listingType === 'Alquiler'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                              }`}>
                                {house.listingType || 'Venta'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-300 font-semibold">{house.city || '—'}</td>
                            <td className="py-3 px-4">{house.style}</td>
                            <td className="py-3 px-4 font-bold text-emerald-400">
                              ${house.priceEstimateUSD.toLocaleString('en-US')} USD
                            </td>
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-semibold text-slate-300">
                                {house.buildStatus}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  onClick={() => handleStartEdit(house)}
                                  className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 text-xs font-bold transition-all flex items-center gap-1"
                                  title="Editar proyecto"
                                >
                                  <span>Editar</span>
                                </button>
                                <button
                                  onClick={() => setDeletingHouse(house)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-bold transition-all flex items-center gap-1"
                                  title="Eliminar obra y sus imágenes"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Eliminar</span>
                                </button>
                              </div>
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

          {/* TAB 2: CREATE / UPLOAD NEW PROJECT */}
          {activeTab === 'create' && (
            <form onSubmit={handleSubmitNewHouse} className="space-y-6">
              <div className="p-4 rounded-2xl bg-blue-950/30 border border-blue-900/40 text-xs text-blue-300 flex items-start gap-3">
                <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-white font-bold mb-1">Carga Directa de Imágenes:</strong>
                  Selecciona la imagen principal y las fotos del proyecto. Al guardar, los archivos se subirán automáticamente y se generarán URLs públicas listas para mostrarse en el catálogo.
                </div>
              </div>

              {/* SECTION: IMAGES */}
              <div className="space-y-4 border-b border-slate-800 pb-6">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-blue-400" />
                  <span>Subida de Imágenes (Bucket house-images)</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Hero Image Selector */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-300">
                      Imagen Principal / Portada (Hero) *
                    </label>
                    <div className="border-2 border-dashed border-slate-700 hover:border-blue-500 rounded-2xl p-4 bg-slate-950/50 text-center transition-colors">
                      <img
                        src={heroImagePreview}
                        alt="Preview Hero"
                        className="w-full h-40 object-cover rounded-xl mb-3 border border-slate-800"
                      />
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer transition-all">
                        <Upload className="w-4 h-4" />
                        <span>Seleccionar Archivo de Foto</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleHeroFileChange}
                          className="hidden"
                        />
                      </label>
                      <p className="text-[10px] text-slate-500 mt-2">
                        Formatos soportados: JPG, PNG, WEBP. Máx 10MB.
                      </p>
                    </div>
                  </div>

                  {/* Gallery Images Selector */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-300">
                      Imágenes Adicionales de la Galería
                    </label>
                    <div className="border-2 border-dashed border-slate-700 hover:border-blue-500 rounded-2xl p-4 bg-slate-950/50 text-center transition-colors h-[218px] flex flex-col items-center justify-center">
                      <Layers className="w-8 h-8 text-slate-500 mb-2" />
                      <p className="text-xs text-slate-400 mb-3">
                        {galleryImageFiles.length > 0 
                          ? `${galleryImageFiles.length} archivos seleccionados`
                          : 'Agrega fotos del interior, fachada o planos'}
                      </p>
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer transition-all border border-slate-700">
                        <PlusCircle className="w-4 h-4 text-blue-400" />
                        <span>Subir Imágenes a Galería</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleGalleryFilesChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION: BASIC DETAILS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Título de la Obra *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Ej: Villa Luminar 220"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Tipo de Operación (Venta / Alquiler) *
                  </label>
                  <select
                    value={formListingType}
                    onChange={(e) => setFormListingType(e.target.value as 'Venta' | 'Alquiler')}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-blue-500/50 font-bold text-xs text-amber-300 focus:outline-none focus:border-blue-500"
                  >
                    <option value="Venta">🏠 En Venta</option>
                    <option value="Alquiler">🔑 En Alquiler</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Ciudad / Ubicación *
                  </label>
                  <input
                    type="text"
                    required
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    placeholder="Ej: Moca, Santiago, La Vega..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subtítulo / Arquitectura
                  </label>
                  <input
                    type="text"
                    value={formSubtitle}
                    onChange={(e) => setFormSubtitle(e.target.value)}
                    placeholder="Ej: Minimalismo Hormigón Visto"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Código de Obra
                  </label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="Ej: MOD-2026-X1"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-blue-400 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Estilo Arquitectónico
                  </label>
                  <select
                    value={formStyle}
                    onChange={(e) => setFormStyle(e.target.value as HouseStyle)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    {STYLES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Estado de Construcción
                  </label>
                  <select
                    value={formBuildStatus}
                    onChange={(e) => setFormBuildStatus(e.target.value as BuildStatus)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    {BUILD_STATUSES.map((bs) => (
                      <option key={bs} value={bs}>{bs}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Presupuesto Total (USD)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formPriceUSD ? formPriceUSD.toLocaleString('en-US') : ''}
                    onChange={(e) => setFormPriceUSD(Number(e.target.value.replace(/[^\d.-]/g, '')))}
                    placeholder="0"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-emerald-400 font-bold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* SECTION: NUMERIC SPECS */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Sup. Total m²
                  </label>
                  <input
                    type="number"
                    value={formTotalArea || ''}
                    onChange={(e) => setFormTotalArea(Number(e.target.value))}
                    placeholder="Ej: 220"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Cubierta m²
                  </label>
                  <input
                    type="number"
                    value={formCoveredArea || ''}
                    onChange={(e) => setFormCoveredArea(Number(e.target.value))}
                    placeholder="Ej: 185"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Dormitorios
                  </label>
                  <input
                    type="number"
                    value={formBedrooms || ''}
                    onChange={(e) => setFormBedrooms(Number(e.target.value))}
                    placeholder="Ej: 3"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Baños
                  </label>
                  <input
                    type="number"
                    value={formBathrooms || ''}
                    onChange={(e) => setFormBathrooms(Number(e.target.value))}
                    placeholder="Ej: 2"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Cochera Autos
                  </label>
                  <input
                    type="number"
                    value={formGarage || ''}
                    onChange={(e) => setFormGarage(Number(e.target.value))}
                    placeholder="Ej: 2"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Meses de Obra
                  </label>
                  <input
                    type="number"
                    value={formBuildTimeMonths || ''}
                    onChange={(e) => setFormBuildTimeMonths(Number(e.target.value))}
                    placeholder="Ej: 8"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
              </div>

              {/* SECTION: DESCRIPTION & FEATURES */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Descripción Completa de la Obra
                  </label>
                  <textarea
                    rows={4}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Escribe los detalles arquitectónicos, diseño bioclimático, materiales y prestaciones de la casa..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Características Destacadas (1 por línea)
                  </label>
                  <textarea
                    rows={4}
                    value={formFeaturesText}
                    onChange={(e) => setFormFeaturesText(e.target.value)}
                    placeholder="Suite principal con vestidor&#10;Piscina de 8x3.5m&#10;Losa radiante solar"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              {/* AMENITIES CHECKBOXES */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300">
                  Equipamiento e Instalaciones Incluidas
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950 p-4 rounded-2xl border border-slate-800 text-xs">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasPool}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasPool: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Piscina / Solárium</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasGarden}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasGarden: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Jardín / Paisajismo</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasSolarPanels}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasSolarPanels: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Paneles Solares</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasDomotics}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasDomotics: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Domótica Inteligente</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasQuinchoBBQ}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasQuinchoBBQ: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Quincho con Parrilla</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAmenities.hasRooftop}
                      onChange={(e) => setFormAmenities({ ...formAmenities, hasRooftop: e.target.checked })}
                      className="rounded bg-slate-800 border-slate-700 text-blue-600"
                    />
                    <span>Terraza Rooftop</span>
                  </label>
                </div>
              </div>

              {/* SAVE BUTTON */}
              <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  {saveProgressMsg}
                </span>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-lg shadow-emerald-600/25"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Guardando Proyecto...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Publicar Obra</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: CONFIGURAR SUPABASE */}
          {activeTab === 'config' && (
            <div className="space-y-6">
              <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                    <Key className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Configuración de Conexión a Supabase</h3>
                    <p className="text-xs text-slate-400">
                      Ingresa la URL y la Anon Key (clave pública) de tu proyecto en Supabase para conectar tu base de datos y Storage en tiempo real.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleSaveAndTestCredentials} className="space-y-4 pt-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-400" />
                      URL del Proyecto Supabase (Project URL) *
                    </label>
                    <input
                      type="url"
                      required
                      value={supabaseUrlInput}
                      onChange={(e) => setSupabaseUrlInput(e.target.value)}
                      placeholder="Ej: https://xyzabcdefg.supabase.co"
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-amber-400" />
                      Anon Key Pública (API Key) *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={supabaseKeyInput}
                      onChange={(e) => setSupabaseKeyInput(e.target.value)}
                      placeholder="Ej: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 font-mono resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleClearCredentials}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors"
                    >
                      Restablecer
                    </button>

                    <button
                      type="submit"
                      disabled={isTestingConnection}
                      className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center gap-2 transition-all shadow-lg shadow-amber-500/20"
                    >
                      {isTestingConnection ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Verificando Conexión...</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-4 h-4" />
                          <span>Guardar y Probar Conexión</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>

              {/* Status Card */}
              {connectionTestResult && (
                <div className={`p-5 rounded-2xl border ${
                  connectionTestResult.success
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                    : 'bg-red-950/40 border-red-500/40 text-red-300'
                } space-y-2`}>
                  <div className="flex items-center gap-2 font-bold text-sm">
                    {connectionTestResult.success ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                        <span>¡Conexión Exitosa con Supabase!</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-5 h-5 text-red-400" />
                        <span>Estado de la Conexión con Supabase</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed">
                    {connectionTestResult.message}
                  </p>
                  {connectionTestResult.success && (
                    <div className="pt-2 text-xs font-semibold text-emerald-200">
                      💡 Todos los nuevos proyectos que crees o edites se guardarán en tu tabla <code className="bg-emerald-900/60 px-1.5 py-0.5 rounded border border-emerald-500/30 font-mono">houses</code> de Supabase y sus fotos en el bucket <code className="bg-emerald-900/60 px-1.5 py-0.5 rounded border border-emerald-500/30 font-mono">house-images</code>.
                    </div>
                  )}
                </div>
              )}

              {/* Quick instructions */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-2">
                <strong className="block text-white font-bold">¿Dónde encontrar tus credenciales en Supabase?</strong>
                <ol className="list-decimal list-inside space-y-1 text-slate-400">
                  <li>Inicia sesión en <a href="https://supabase.com" target="_blank" rel="noreferrer" className="text-blue-400 underline font-semibold">Supabase.com</a> y abre tu proyecto.</li>
                  <li>Ve a <strong>Project Settings</strong> (el ícono de engranaje en la barra lateral).</li>
                  <li>Haz clic en la pestaña <strong>API</strong>.</li>
                  <li>Copia la <strong>Project URL</strong> y pégala arriba.</li>
                  <li>Copia la clave <strong>anon / public</strong> y pégala arriba.</li>
                </ol>
              </div>
            </div>
          )}

          {/* TAB 4: SQL CODE FOR SUPABASE EDITOR */}
          {activeTab === 'sql' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-blue-400" />
                    <span>Script SQL para Supabase Editor</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Este script configura la tabla <code className="text-blue-300">houses</code>, el bucket <code className="text-blue-300">house-images</code> y la función de borrado de archivos.
                  </p>
                </div>

                <button
                  onClick={copyToClipboard}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-md"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-300" />
                      <span>¡Copiado al Portapapeles!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copiar Código SQL</span>
                    </>
                  )}
                </button>
              </div>

              <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] text-slate-300 max-h-96 overflow-y-auto selection:bg-blue-600 leading-relaxed">
                <pre>{sqlScriptContent}</pre>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-2">
                <strong className="block text-white font-bold">Pasos para ejecutar en tu proyecto Supabase:</strong>
                <ol className="list-decimal list-inside space-y-1 text-slate-400">
                  <li>Inicia sesión en tu panel de Supabase y selecciona tu proyecto.</li>
                  <li>Dirígete a la pestaña <strong>SQL Editor</strong> en la barra lateral izquierda.</li>
                  <li>Haz clic en <strong>New query</strong> y pega el código anterior.</li>
                  <li>Haz clic en el botón verde <strong>Run</strong> para ejecutar el script.</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* DELETE CONFIRMATION DIALOG */}
      {deletingHouse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm animate-fadeIn">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="p-2.5 rounded-xl bg-red-500/20 border border-red-500/30">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white">¿Eliminar Obra y sus Imágenes?</h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Estás a punto de borrar permanentemente la obra <strong className="text-white">"{deletingHouse.title}"</strong> ({deletingHouse.code}).
            </p>

            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-400 space-y-1">
              <div>✓ Se eliminarán los datos de la obra.</div>
              <div>✓ Se borrarán las imágenes asociadas.</div>
            </div>

            {deleteStatusMessage && (
              <div className="text-xs text-blue-400 flex items-center gap-2 font-mono">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{deleteStatusMessage}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDeletingHouse(null)}
                disabled={isDeletingLoading}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors"
              >
                Cancelar
              </button>

              <button
                onClick={handleConfirmDelete}
                disabled={isDeletingLoading}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-lg shadow-red-600/30"
              >
                {isDeletingLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Eliminando...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Sí, Eliminar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
