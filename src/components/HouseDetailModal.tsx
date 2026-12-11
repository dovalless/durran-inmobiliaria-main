import React, { useState, useEffect } from 'react';
import {
  X,
  Ruler,
  Bed,
  Bath,
  Layers,
  Clock,
  ShieldCheck,
  Download,
  Send,
  CheckCircle2,
  DollarSign,
  Sparkles,
  Phone,
  Mail,
  MapPin,
  Building2,
  CarFront,
  Check,
  FileText,
  ExternalLink,
  MessageSquare,
  Loader2,
  Heart,
  ChevronLeft,
  Star,
  Eye,
  Users,
  Warehouse,
  Zap,
  Timer,
  Calculator,
  Waves,
  Leaf,
  Sun,
  Cpu,
  BedDouble,
  Flame,
  Share2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { HouseProject } from '../types';
import { submitQuoteRequest } from '../lib/supabase';
import { ShareModal } from './ShareModal';
import {
  getDisplayPrice,
  isForSale,
  formatDisplayPrice,
  getInitialPriceForSale,
  getReservationPrice,
  getDepositPrice,
  hasInitialPrice,
  hasReservationPrice,
  hasDepositPrice,
  hasInstallments,
  getInstallmentPrice,
  getRentPeriodLabel,
  getAlternatePrice,
} from '../lib/format';
import { resolveMapInfo, buildMapEmbedUrl, isShortMapLink, getMapHref } from '../lib/map';
import { optimizeImageUrl } from '../lib/images';
import { useExchangeRate } from '../hooks/useExchangeRate';
import {
  HouseInterestStats,
  getInterestPresentation,
  getInterestLevel,
  getDemandBar,
  trackInteraction,
  startDwellTracking,
  getDwellSeconds,
  getVisitorId,
  currentMonthKey,
} from '../lib/interest';
import { reportConversionEvent, buildWaMe } from '../lib/conversion';

interface HouseDetailModalProps {
  house: HouseProject | null;
  onClose: () => void;
  onRequestQuote: (houseTitle: string, calculatedPrice: number) => void;
  initialPercent?: number;
  /** Abre el Asesor Durán (IA) con el contexto de esta propiedad y unidad. */
  onAskAi?: (house: HouseProject, unit?: any) => void;
  /** Nivel de interés real de esta propiedad (badge de prueba social). */
  interest?: HouseInterestStats;
  /** Si esta propiedad está en favoritos del usuario. */
  isFavorite?: boolean;
  /** Alterna el estado de favorito para esta propiedad. */
  onToggleFavorite?: (houseId: string) => void;
}

export const HouseDetailModal: React.FC<HouseDetailModalProps> = ({
  house,
  onClose,
  onRequestQuote,
  initialPercent = 20,
  onAskAi,
  interest,
  isFavorite = false,
  onToggleFavorite,
}) => {
  const [mapEmbedSrc, setMapEmbedSrc] = useState<string>('');
  const [mapPlaceName, setMapPlaceName] = useState<string | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState(house?.heroImage || '');
  const [activeTab, setActiveTab] = useState<'overview' | 'plans' | 'quote'>('overview');

  const [selectedUnit, setSelectedUnit] = useState<any | null>(null);

  // Tipo de unidad elegido (multi-unit opcional): si la obra lista tipologías
  // y hay más de una, la ficha muestra un selector y la tipología viaja en la
  // cotización y en el WhatsApp. Sin unitTypes → cero cambio de comportamiento.
  const unitTypes = house?.unitTypes?.length ? house.unitTypes : [];
  const [unitType, setUnitType] = useState<string>(unitTypes[0] || '');
  useEffect(() => {
    const first = house?.unitTypes?.length ? house.unitTypes[0] || '' : '';
    setUnitType(first);
  }, [house?.id]);

  // Image fallback state: tracks whether optimized URL failed so we can retry raw.
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [thumbFailed, setThumbFailed] = useState<Record<number, boolean>>({});
  const [planFailed, setPlanFailed] = useState<Record<number, boolean>>({});
  const [selectedFloorPlanIndex, setSelectedFloorPlanIndex] = useState(0);

  // Cuenta regresiva de preventa (solo cuando hay una fecha REAL futura).
  const [countdownNow, setCountdownNow] = useState(() => Date.now());
  useEffect(() => {
    if (!house?.preSaleDeadline) return;
    setCountdownNow(Date.now());
    const t = setInterval(() => setCountdownNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [house?.id, house?.preSaleDeadline]);

  const preSaleDeadlineMs = house?.preSaleDeadline
    ? new Date(house.preSaleDeadline).getTime()
    : 0;
  const preSaleLeftMs = preSaleDeadlineMs - countdownNow;
  const showPreSaleCountdown = preSaleLeftMs > 0;
  const cdDays = Math.floor(preSaleLeftMs / 86_400_000);
  const cdHours = Math.floor((preSaleLeftMs % 86_400_000) / 3_600_000);
  const cdMinutes = Math.floor((preSaleLeftMs % 3_600_000) / 60_000);
  const cdSeconds = Math.floor((preSaleLeftMs % 60_000) / 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');

  // Stock real: badge "Solo quedan X" cuando disponible y bajo.
  const showStockBadge = typeof house?.availableUnits === 'number' && house.availableUnits <= 5;

  const [quoteForm, setQuoteForm] = useState({
    name: '',
    email: '',
    phone: '',
    location: '',
    comments: '',
  });
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteSuccess, setQuoteSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setMapEmbedSrc('');
    setMapPlaceName(null);
    if (house) {
      const link = house.mapLink || '';
      const isShort = isShortMapLink(link);
      setMapLoading(isShort);
      resolveMapInfo(link, house.city || '').then((info) => {
        if (!active) return;
        setMapEmbedSrc(info.embedUrl);
        setMapPlaceName(info.placeName);
        setMapLoading(false);
      });
    }
    return () => {
      active = false;
    };
  }, [house?.id, house?.mapLink]);

  useEffect(() => {
    setSelectedImage(house?.heroImage || '');
    setActiveTab('overview');
    setSelectedFloorPlanIndex(0);
    setHeroImgFailed(false);
    setThumbFailed({});
    setPlanFailed({});
    setQuoteForm({ name: '', email: '', phone: '', location: '', comments: '' });
    setQuoteSuccess(false);
    // Abrir la ficha cuenta como señal de interés para la propiedad (una vez
    // por mes; el dedupe lo resuelve el módulo). Fire-and-forget.
    if (house?.id) trackInteraction(house.id, 'view');
  }, [house?.id]);

  // Dwell: mide el tiempo REAL de ficha abierta (heartbeat 15s por RPC), pausa
  // si la pestaña queda oculta y hace flush al cerrar/cambiar de casa. El modal
  // nunca se desmonta (pasa a null), así que el cleanup es lo que cierra el track.
  useEffect(() => {
    if (!house?.id) return;
    const tracker = startDwellTracking(house.id);
    const houseId = house.id;
    return () => {
      tracker.dispose();
      // Al cerrar la ficha, si el visitante estuvo ≥120 s en ella sin otra
      // interacción, avisamos al asesor (interés alto). El server deduplica.
      const dwellSec = getDwellSeconds(houseId) || 0;
      if (dwellSec >= 120) {
        try {
          fetch('/api/lead-alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              houseId,
              visitorId: getVisitorId(),
              contactCount: 0,
              viewCount: 0,
              dwellSec,
              reason: 'dwell',
              houseTitle: house?.title || undefined,
              month: currentMonthKey(),
            }),
          });
        } catch {
          /* sin backend: se ignora */
        }
      }
    };
    // deps intencionales: la ficha cambia de casa cuando cambia house?.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [house?.id]);

  // Tasa USD→DOP en vivo (API con caché). Solo se usa para mostrar la moneda
  // secundaria en propiedades con "precio ajustable".
  const liveRate = useExchangeRate();

  if (!house) return null;

  const calculatedPriceUSD = selectedUnit ? (selectedUnit.priceUSD || 0) : house.priceEstimateUSD;
  const price = getDisplayPrice(house);
  // En propiedades con "precio ajustable" mostramos el equivalente en la otra
  // moneda (el precio real ya viene ajustado al leer desde la DB).
  const showDual = Boolean(house.priceAdjustable) && liveRate > 0;
  const altPrice = showDual ? getAlternatePrice(price, liveRate) : null;
  // Un Solar puede vender O arrendar según la plantilla financiera elegida en
  // el admin (listingTemplate). isForSale (template-aware) decide el bloque de
  // venta: aplica a Venta y a Solar con plantilla 'venta' (o sin plantilla).
  // Si hay unidades individuales y hay una seleccionada, los pagos se calculan
  // dinámicamente a partir del precio de esa unidad (sin afectar la obra base).
  const unitPriceUSD = selectedUnit ? (selectedUnit.priceUSD || 0) : 0;
  const unitPriceDOP = selectedUnit ? (selectedUnit.priceDOP || 0) : 0;
  const activePriceUSD = selectedUnit ? unitPriceUSD : house.priceEstimateUSD;
  const activePriceDOP = selectedUnit ? (unitPriceDOP > 0 ? unitPriceDOP : Math.round(unitPriceUSD * (house.priceEstimateDOP ? (house.priceEstimateDOP / house.priceEstimateUSD) : 58))) : (house.priceEstimateDOP || Math.round(house.priceEstimateUSD * 58));

  // Recalcular pagos con el precio activo (de la unidad seleccionada o base)
  const showsSaleBlock = isForSale(house);

  // Si la unidad tiene un initialPriceUSD o DOP definido, lo usamos; si no, calculamos por % automatico
  const initial = selectedUnit
    ? (house.initialCurrency === 'DOP' && selectedUnit.initialPriceDOP > 0)
      ? { value: selectedUnit.initialPriceDOP, currency: 'DOP' as const }
      : (house.initialCurrency !== 'DOP' && selectedUnit.initialPriceUSD > 0)
        ? { value: selectedUnit.initialPriceUSD, currency: 'USD' as const }
        : getInitialPriceForSale({ ...house, priceEstimateUSD: activePriceUSD, priceEstimateDOP: activePriceDOP, initialPriceUSD: 0, initialPriceDOP: 0, separationPriceUSD: 0, separationPriceDOP: 0 }, initialPercent)
    : getInitialPriceForSale(house, initialPercent);
  const showInitialPrice =
    showsSaleBlock && (hasInitialPrice(house) || (activePriceUSD || 0) > 0);
  const reservation = selectedUnit
    ? getReservationPrice({ ...house, priceEstimateUSD: activePriceUSD, priceEstimateDOP: activePriceDOP })
    : getReservationPrice(house);
  const showReservationPrice = showsSaleBlock && hasReservationPrice(house);
  const deposit = selectedUnit
    ? getDepositPrice({ ...house, priceEstimateUSD: activePriceUSD, priceEstimateDOP: activePriceDOP })
    : getDepositPrice(house);
  const showDepositPrice =
    !isForSale(house) && (hasDepositPrice(house) || (house.depositMonths || 0) > 0);
  const cuota = selectedUnit
    ? getInstallmentPrice({
        ...house,
        priceEstimateUSD: activePriceUSD,
        priceEstimateDOP: activePriceDOP,
        installmentPriceUSD: 0,
        installmentPriceDOP: 0,
        initialPriceUSD: initial.currency === 'USD' ? initial.value : 0,
        initialPriceDOP: initial.currency === 'DOP' ? initial.value : 0,
      })
    : getInstallmentPrice(house);
  const showCuotas = showsSaleBlock && hasInstallments(house);
  // Equivalencias en la otra moneda para los sub-precios (solo precio ajustable).
  const altInitial = showDual && showInitialPrice ? getAlternatePrice(initial, liveRate) : null;
  const altReservation =
    showDual && showReservationPrice ? getAlternatePrice(reservation, liveRate) : null;
  const altCuota = showDual && showCuotas ? getAlternatePrice(cuota, liveRate) : null;
  const altDeposit = showDual && showDepositPrice ? getAlternatePrice(deposit, liveRate) : null;
  // Amenidades con su ícono elegante: los flags conocidos mapean a un ícono
  // dedicado; las amenidades libres del admin salen con un ícono genérico.
  const amenityItems: { icon: LucideIcon; label: string }[] = (() => {
    const legacyIconMap: Record<string, { icon: LucideIcon; label: string }> = {
      hasPool: { icon: Waves, label: 'Piscina Infinity' },
      hasGarden: { icon: Leaf, label: 'Jardín Paisajístico' },
      hasSolarPanels: { icon: Sun, label: 'Paneles Solares' },
      hasDomotics: { icon: Cpu, label: 'Domótica Inteligente' },
      hasRooftop: { icon: Building2, label: 'Rooftop / Solarium' },
      hasSuiteMaster: { icon: BedDouble, label: 'Suite Master + Walk-in' },
      hasQuinchoBBQ: { icon: Flame, label: 'Quincho / Parrilla' },
    };
    const items: { icon: LucideIcon; label: string }[] = [];
    (Array.isArray(house.amenitiesList) ? house.amenitiesList : []).forEach((t) => {
      if (t) items.push({ icon: Sparkles, label: t });
    });
    Object.entries(house.amenities || {}).forEach(([key, val]) => {
      if (val === true && legacyIconMap[key]) items.push(legacyIconMap[key]);
    });
    return items;
  })();

  // Badge de interés real: solo se pinta si hay actividad (interesCount > 0).
  const interestLevel = interest ? getInterestPresentation(interest) : null;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteSubmitting(true);

    try {
      await submitQuoteRequest({
        houseId: house.id,
        houseTitle: house.title,
        clientName: quoteForm.name,
        clientEmail: quoteForm.email,
        clientPhone: quoteForm.phone,
        lotLocation: quoteForm.location,
        // La asesoría de la ficha es SOLO sobre esta propiedad (ya construida o en
        // plano): no aplica la pregunta de terreno/lote propio.
        hasOwnLot: false,
        desiredAreaM2: house.totalAreaM2,
        budgetRangeUSD: `${formatDisplayPrice(house)}`,
        comments: unitType
          ? `${quoteForm.comments}${quoteForm.comments ? ' · ' : ''}[Unidad: ${unitType}]`
          : quoteForm.comments,
      });

      await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          houseId: house.id,
          houseTitle: house.title,
          calculatedPriceUSD,
          ...quoteForm,
        }),
      });

      // Enviar una cotización es una señal fuerte de interés (una vez al mes).
      trackInteraction(house.id, 'contact', { houseTitle: house.title });
      reportConversionEvent({
        houseId: house.id,
        eventType: 'QUOTE_REQUEST',
        source: 'modal',
        ctx: {
          dwellSec: getDwellSeconds(house.id),
          houseTitle: house.title,
          via: 'quote-form',
          unitType: unitType || undefined,
        },
      });

      setQuoteSuccess(true);
      setTimeout(() => {
        onRequestQuote(house.title, calculatedPriceUSD);
      }, 1200);
    } catch (err) {
      console.error('Error submitting quote:', err);
    } finally {
      setQuoteSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-white sm:bg-slate-950/70 sm:backdrop-blur-xl sm:flex sm:items-center sm:justify-center sm:p-4">
      <div
        className="relative w-full h-full sm:h-auto sm:max-w-5xl sm:crystal-glass sm:glass-static sm:glass-edge sm:border-white/60 sm:rounded-3xl text-slate-800 sm:shadow-2xl sm:my-6 sm:max-h-[90vh] bg-white sm:bg-white/90 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ─── Scroll completo: la imagen queda pegada (sticky) y el panel sube tapándola ─── */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* ─── Imagen hero — sticky, nunca se mueve; el panel la cubre al scrollear ─── */}
          <div className="sticky top-0">
            <div className="aspect-[16/10] sm:aspect-[2/1] overflow-hidden bg-slate-100 relative group">
              {selectedImage ? (
                <img
                  src={heroImgFailed ? selectedImage : optimizeImageUrl(selectedImage, 1200, 78, 750)}
                  alt={house.title}
                  className="w-full h-full object-cover cursor-pointer"
                  onClick={() => setExpandedImage(selectedImage)}
                  onError={(e) => {
                    if (!heroImgFailed && selectedImage) {
                      setHeroImgFailed(true);
                    } else {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-slate-200">
                  <Building2 className="w-12 h-12 text-slate-400" />
                </div>
              )}
              {/* Botón visual de expansión */}
              <button
                onClick={() => setExpandedImage(selectedImage)}
                className="absolute top-4 right-4 bg-white/80 backdrop-blur-sm p-2 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <ExternalLink className="w-5 h-5 text-slate-800" />
              </button>
            </div>

            {/* Overlay controls */}
            <div className="absolute top-0 left-0 right-0 p-4 flex items-center justify-between z-30">
              <button
                onClick={onClose}
                className="w-10 h-10 rounded-full bg-white/90 backdrop-blur-md flex items-center justify-center shadow-lg hover:bg-white transition-colors"
              >
                <ChevronLeft className="w-5 h-5 text-slate-800" />
              </button>
              <button
                onClick={() => onToggleFavorite?.(house.id)}
                className="w-10 h-10 rounded-full bg-white/90 backdrop-blur-md flex items-center justify-center shadow-lg hover:bg-white transition-colors"
                title={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              >
                <Heart className={`w-5 h-5 transition-colors ${isFavorite ? 'text-red-500 fill-red-500' : 'text-slate-600'}`} />
              </button>
              <button
                onClick={() => setIsShareOpen(true)}
                className="w-10 h-10 rounded-full bg-white/90 backdrop-blur-md flex items-center justify-center shadow-lg hover:bg-white transition-colors"
                title="Compartir propiedad"
              >
                <Share2 className="w-5 h-5 text-slate-600" />
              </button>
            </div>

            {/* Thumbnails — franja en la costura entre imagen y panel, completas e intactas */}
            {house.galleryImages.length > 1 && (
              <div className="absolute bottom-6 sm:bottom-8 left-3 right-3 flex gap-2 overflow-x-auto pb-1 z-30">
                {house.galleryImages.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => { setSelectedImage(img); setHeroImgFailed(false); }}
                    className={`relative w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition-all ${
                      selectedImage === img
                        ? 'border-white scale-105 shadow-md'
                        : 'border-white/50 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={thumbFailed[idx] ? img : optimizeImageUrl(img, 200, 70, 140)}
                      alt="Vista"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        if (!thumbFailed[idx]) {
                          setThumbFailed((prev) => ({ ...prev, [idx]: true }));
                        } else {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }
                      }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ─── Panel de contenido — sube por encima de la imagen al scrollear ─── */}
          <div className="relative z-10 -mt-4 sm:-mt-6 rounded-t-[28px] sm:rounded-t-[32px] bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.10)] min-h-[70vh] sm:min-h-0 pb-1">
            <div className="p-5 sm:p-8 space-y-6 pb-8 pt-7">
              {/* Title + Rating */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/30 text-blue-600 font-mono text-[10px] font-bold">
                      CÓD: {house.code}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 font-mono text-[10px] font-bold">
                      {house.buildStatus}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    {house.title}
                  </h2>
                </div>
                {/* El panel de interés va abajo de la ficha (no tapa los chips de clasificación). */}
              </div>

            {/* Selector de unidad individual (si hay unidades en la obra) */}

            {/* Price */}
            <div>
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                {price.label}
              </span>
              <div className="text-2xl sm:text-3xl font-black text-amber-600 font-mono tracking-tight">
                ${selectedUnit
                  ? (price.currency === 'DOP'
                      ? (unitPriceDOP || activePriceDOP).toLocaleString('en-US')
                      : (unitPriceUSD || 0).toLocaleString('en-US'))
                  : price.value.toLocaleString('en-US')
                } {price.currency}
              </div>
              {!isForSale(house) && house.rentPeriod && (
                <span className="text-[11px] text-slate-500 font-bold">
                  por {getRentPeriodLabel(house.rentPeriod)}
                </span>
              )}
              {altPrice && (
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  ≈ ${altPrice.value.toLocaleString('en-US')} {altPrice.currency}
                  <span className="text-slate-400"> (tipo de cambio actual)</span>
                </div>
              )}
            </div>

            {/* Stock real + preventa (MOTOR DE CRECIMIENTO) */}
            {(showStockBadge || showPreSaleCountdown) && (
              <div className="flex flex-wrap gap-2">
                {showStockBadge && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 text-[11px] font-extrabold">
                    <Flame className="w-3.5 h-3.5" />
                    Solo quedan {house?.availableUnits}
                    {typeof house?.totalUnits === 'number' && house.totalUnits > 0
                      ? ` de ${house.totalUnits}`
                      : ''}
                  </span>
                )}
                {showPreSaleCountdown && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 text-[11px] font-extrabold font-mono">
                    <Timer className="w-3.5 h-3.5" />
                    Preventa termina en {cdDays}d {pad2(cdHours)}:{pad2(cdMinutes)}:{pad2(cdSeconds)}
                  </span>
                )}
              </div>
            )}

            {/* Location */}
            <div className="flex items-center gap-2 text-slate-600">
              <MapPin className="w-4 h-4 text-slate-400" />
              <span className="text-sm font-medium">
                {house.locationZone || ''}{house.city ? `, ${house.city}` : ''}
              </span>
            </div>

            {/* Description */}
            {house.description && (
              <p className="text-sm text-slate-600 leading-relaxed">
                {house.description}
              </p>
            )}

            {/* Selector de unidad individual (si hay unidades en la obra) */}
            {(house.units && house.units.length > 0) && (
              <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-3 space-y-2">
                <label className="text-xs font-bold text-slate-700 block flex items-center gap-1.5">
                  🏢 Selecciona una unidad
                  <span className="text-[10px] font-normal text-slate-400">(el precio y pagos se actualizan)</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {house.units.map((unit) => (
                    <button
                      key={unit.id}
                      type="button"
                      onClick={() => setSelectedUnit(selectedUnit?.id === unit.id ? null : unit)}
                      className={`text-left px-3 py-2.5 rounded-xl border text-xs font-bold transition-all duration-300 transform hover:scale-105 active:scale-95 ${
                        selectedUnit?.id === unit.id
                          ? 'bg-blue-50 border-blue-400 text-blue-700 shadow-sm ring-1 ring-blue-300'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300 hover:bg-blue-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>{unit.name || 'Unidad'}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${unit.status === 'Vendida' ? 'bg-red-100 text-red-600' : unit.status === 'Reservada' ? 'bg-amber-100 text-amber-600' : 'bg-emerald-100 text-emerald-700'}`}>
                          {unit.status}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                        {unit.bedrooms} hab · {unit.bathrooms} baños{(unit.parkingSpots ?? 0) > 0 ? ` · ${unit.parkingSpots} parqueo${unit.parkingSpots === 1 ? '' : 's'}` : ''} · {unit.areaM2} m²
                      </div>
                      <div className="text-[11px] font-extrabold text-slate-800 mt-1 font-mono">
                        {price.currency === 'DOP'
                          ? `$${(unit.priceDOP || Math.round((unit.priceUSD || 0) * (house.priceEstimateDOP ? (house.priceEstimateDOP / house.priceEstimateUSD) : 58))).toLocaleString('en-US')} DOP`
                          : `$${(unit.priceUSD || 0).toLocaleString('en-US')} USD`
                        }
                      </div>
                    </button>
                  ))}
                </div>
                {selectedUnit && (
                  <p className="text-[10px] text-blue-600 font-semibold text-center">
                    ✓ Precio y pagos calculados para: {selectedUnit.name}
                  </p>
                )}
              </div>
            )}

            {/* ─── Panel de interés: total protagonista + desglose con nombre por ícono ─── */}
            {interest && interestLevel && (() => {
              const demandBar = getDemandBar(interest);
              return (
                <div className="rounded-2xl border border-blue-100 bg-gradient-to-r from-slate-50 via-white to-blue-50/50 p-4">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <h3 className="text-[11px] font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      Interés en esta propiedad
                    </h3>
                    <span
                      className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold shrink-0 ${interestLevel.chip}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${interestLevel.dot}`} />
                      {interestLevel.label}
                    </span>
                  </div>

                  {/* Barra de demanda según el nivel alcanzado */}
                  <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${demandBar.colorClass}`}
                      style={{ width: `${demandBar.fill}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1.5">
                    Demanda {interestLevel.label.toLowerCase()} según la actividad de los visitantes.
                  </p>

                  {/* Desglose: cada ícono con su nombre debajo */}
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    {[
                      { icon: Eye, value: interest.views, label: 'Vistas' },
                      { icon: MessageSquare, value: interest.contacts, label: 'Contactos' },
                      { icon: Heart, value: interest.favorites, label: 'Favoritos' },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="flex flex-col items-center gap-1 p-2 rounded-xl bg-white/70 border border-slate-100"
                      >
                        <s.icon className="w-4 h-4 text-blue-500" />
                        <span className="text-sm font-black text-slate-800 font-mono leading-none">
                          {s.value}
                        </span>
                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">
                          {s.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Testimonios de compradores (prueba social real, MOTOR DE CRECIMIENTO) */}
            {Array.isArray(house.testimonials) && house.testimonials.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-400" />
                  Compradores reales
                </h3>
                <div className="grid gap-2">
                  {house.testimonials.map((t, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5"
                    >
                      <p className="text-[13px] text-slate-700 leading-relaxed italic">
                        “{t.text}”
                      </p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <span className="w-6 h-6 rounded-full bg-[#0214a4] text-white text-[9px] font-extrabold flex items-center justify-center">
                          {(t.clientName || 'D').trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="text-[11px] font-extrabold text-slate-800">
                          {t.clientName}
                        </span>
                        {t.year && (
                          <span className="text-[10px] text-slate-400 font-semibold">· {t.year}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Especificaciones Técnicas — íconos elegantes, solo celdas con datos */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Especificaciones Técnicas</h3>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {([
                  { icon: Ruler, label: 'Superficie', value: `${house.totalAreaM2}m²` },
                  house.coveredAreaM2 > 0
                    ? { icon: Warehouse, label: 'Cubierta', value: `${house.coveredAreaM2}m²` }
                    : null,
                  { icon: Bed, label: 'Habitaciones', value: `${house.bedrooms}` },
                  { icon: Bath, label: 'Baños', value: `${house.bathrooms}` },
                  house.garageCapacity > 0
                    ? { icon: CarFront, label: 'Cocheras', value: `${house.garageCapacity}` }
                    : null,
                  house.floors > 0
                    ? { icon: Layers, label: 'Plantas', value: `${house.floors}` }
                    : null,
                  house.energyRating
                    ? { icon: Zap, label: 'Eficiencia', value: `${house.energyRating}` }
                    : null,
                  house.buildTimeMonths > 0
                    ? { icon: Timer, label: 'Tiempo de obra', value: `${house.buildTimeMonths} meses` }
                    : null,
                  (house.pricePerM2USD || 0) > 0
                    ? { icon: Calculator, label: 'Precio / m²', value: `$${(house.pricePerM2USD || 0).toLocaleString('en-US')}` }
                    : null,
                ].filter(Boolean) as { icon: LucideIcon; label: string; value: string }[]).map((spec, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-2xl bg-slate-50 border border-slate-100"
                  >
                    <spec.icon className="w-4 h-4 text-blue-500" />
                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">
                      {spec.label}
                    </span>
                    <span className="text-xs font-extrabold text-slate-800 text-center leading-tight">
                      {spec.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Agent Section */}
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-100">
              <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#0214a4] to-blue-500 flex items-center justify-center text-white font-bold text-lg shrink-0">
                D
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-slate-900">Inmobiliaria Durán</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <span className="text-xs font-bold text-slate-700">4.8</span>
                  <span className="text-[11px] text-slate-400">(120+ reseñas)</span>
                </div>
              </div>
              <button
                onClick={() => {
                  const phoneNumber = '18298530986';
                  const message = `¡Hola Inmobiliaria Durán! 👋\n\nMe interesa cotizar la propiedad:\n🏠 *${house.title}* (Cód: ${house.code})${selectedUnit ? `\n🏢 Unidad: *${selectedUnit.name || 'Unidad seleccionada'}*` : ''}\n💰 Precio estimado: ${selectedUnit ? `*${(price.currency === 'DOP' ? (unitPriceDOP || activePriceDOP) : (unitPriceUSD || 0)).toLocaleString('en-US')} ${price.currency}*` : `*${formatDisplayPrice(house)}*`}\n📐 Superficie: ${house.totalAreaM2}m² | 🛏️ ${house.bedrooms} hab | 🚿 ${house.bathrooms} baños${selectedUnit ? `\n📐 Unidad: ${selectedUnit.bedrooms} hab · ${selectedUnit.bathrooms} baños · ${selectedUnit.areaM2} m²` : ''}\n🏗️ Estado: ${house.buildStatus}\n\n🖼️ *Foto del proyecto:* ${house.heroImage}\n\n👤 *Mis Datos:*\nNombre: (por completar)\nTeléfono: (por completar)\nEmail: (por completar)\nUbicación de interés: (por completar)`;
                  trackInteraction(house.id, 'contact', { houseTitle: house.title });
                  reportConversionEvent({
                    houseId: house.id,
                    eventType: 'WHATSAPP_CONTACT',
                    source: 'modal',
                    ctx: {
                      dwellSec: getDwellSeconds(house.id),
                      houseTitle: house.title,
                      via: 'agent',
                    },
                  });
                  window.open(
                    `https://wa.me/${phoneNumber}?text=${encodeURIComponent(message)}`,
                    '_blank'
                  );
                }}
                className="px-4 py-2.5 rounded-xl bg-[#0214a4] hover:bg-blue-700 text-white font-bold text-xs transition-all shadow-md shadow-[#0214a4]/25 shrink-0 flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Contactar
              </button>
            </div>

            {/* Financial Details */}
            {(showInitialPrice || showReservationPrice || showCuotas || showDepositPrice) && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Formas de Pago</h3>
                <div className="space-y-2">
                  {showInitialPrice && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50 border border-blue-100">
                      <span className="text-xs font-bold text-[#0214a4]">{initial.label}</span>
                      <span className="text-sm font-black text-[#0214a4] font-mono">
                        ${initial.value.toLocaleString('en-US')} {initial.currency}
                      </span>
                    </div>
                  )}
                  {altInitial && (
                    <div className="text-[10px] text-slate-400 font-mono text-right">
                      ≈ ${altInitial.value.toLocaleString('en-US')} {altInitial.currency}
                    </div>
                  )}
                  {showReservationPrice && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-cyan-50 border border-cyan-100">
                      <span className="text-xs font-bold text-cyan-600">{reservation.label}</span>
                      <span className="text-sm font-black text-cyan-700 font-mono">
                        ${reservation.value.toLocaleString('en-US')} {reservation.currency}
                      </span>
                    </div>
                  )}
                  {showCuotas && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-indigo-50 border border-indigo-100">
                      <span className="text-xs font-bold text-indigo-600">
                        {house.installmentCount} Cuotas de
                      </span>
                      <span className="text-sm font-black text-indigo-700 font-mono">
                        ${cuota.value.toLocaleString('en-US')} {cuota.currency}
                      </span>
                    </div>
                  )}
                  {showCuotas && house.financingInterestRate > 0 && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-indigo-50/50 border border-indigo-100/50">
                      <span className="text-xs font-bold text-indigo-500">Tasa de Interés Anual</span>
                      <span className="text-sm font-black text-indigo-600 font-mono">
                        {house.financingInterestRate}%
                      </span>
                    </div>
                  )}
                  {house.deliveryDate && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50 border border-amber-100">
                      <span className="text-xs font-bold text-amber-600">Fecha de Entrega</span>
                      <span className="text-sm font-black text-amber-700 font-mono">{house.deliveryDate}</span>
                    </div>
                  )}
                  {showDepositPrice && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                      <span className="text-xs font-bold text-emerald-600">{deposit.label}</span>
                      <span className="text-sm font-black text-emerald-700 font-mono">
                        ${deposit.value.toLocaleString('en-US')} {deposit.currency}
                      </span>
                    </div>
                  )}
                  {showDepositPrice && house.depositMonths > 0 && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/50 border border-emerald-100/50">
                      <span className="text-xs font-bold text-emerald-500">Meses de Depósito</span>
                      <span className="text-sm font-black text-emerald-600 font-mono">
                        {house.depositMonths} de renta
                      </span>
                    </div>
                  )}
                  {!isForSale(house) && house.leaseTermMonths > 0 && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-violet-50 border border-violet-100">
                      <span className="text-xs font-bold text-violet-600">Contrato</span>
                      <span className="text-sm font-black text-violet-700 font-mono">
                        {house.leaseTermMonths} meses
                      </span>
                    </div>
                  )}
                  {!isForSale(house) && house.rentIncludes && (
                    <div className="p-3 rounded-xl bg-violet-50/60 border border-violet-100/60">
                      <span className="text-[10px] font-bold text-violet-500 uppercase tracking-wide block mb-1">
                        La renta incluye
                      </span>
                      <span className="text-[11px] text-slate-700 font-medium leading-relaxed">
                        {house.rentIncludes}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Features */}
            {house.features.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3">Características</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {house.features.map((feat, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-2.5"
                    >
                      <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                      <span className="text-xs text-slate-700 font-medium">{feat}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Equipamiento y Amenidades — cada amenidad con su ícono elegante */}
            {amenityItems.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3">Equipamiento y Amenidades</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {amenityItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100"
                    >
                      <item.icon className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-[11px] font-bold text-slate-700">{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AI Button */}
            {onAskAi && (
              <button
                onClick={() => onAskAi(house, selectedUnit || undefined)}
                className="w-full py-3 rounded-xl bg-[#0214a4]/5 hover:bg-[#0214a4]/10 text-[#0214a4] border border-[#0214a4]/30 font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
                title="Abre el Asesor Durán (IA) con la información de este proyecto"
              >
                <Sparkles className="w-4 h-4" />
                <span>Preguntar a la IA sobre {selectedUnit ? `la unidad ${selectedUnit.name}` : 'este proyecto'}</span>
              </button>
            )}

            {/* Tabs for Plans and Quote */}
            <div className="border-t border-slate-200 pt-4">
              <div className="flex gap-2 pb-2">
                {[
                  { id: 'plans', label: 'Planos' },
                  { id: 'quote', label: 'Asesoría' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`flex-1 py-3 px-4 rounded-xl text-xs font-extrabold transition-all shadow-sm ${
                      activeTab === tab.id
                        ? 'bg-[#c9a35f] text-[#141312] shadow-md'
                        : 'bg-white border border-slate-200 text-slate-600 hover:border-[#c9a35f]/50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab: Floor Plans */}
              {activeTab === 'plans' && (
                <div className="space-y-4 pt-4">
                  <div className="flex flex-wrap gap-2">
                    {house.floorPlans.map((plan, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedFloorPlanIndex(idx)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                          selectedFloorPlanIndex === idx
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        {plan.level}: {plan.title}
                      </button>
                    ))}
                  </div>

                  {house.floorPlans[selectedFloorPlanIndex] && (
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                      <div className="aspect-[4/3] rounded-xl overflow-hidden bg-slate-200 border border-slate-300">
                        {house.floorPlans[selectedFloorPlanIndex].image.toLowerCase().endsWith('.pdf') ? (
                          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-slate-900 text-white text-center">
                            <FileText className="w-12 h-12 text-blue-400 mb-2" />
                            <span className="text-xs font-mono font-bold mb-2">Plano PDF</span>
                            <a
                              href={house.floorPlans[selectedFloorPlanIndex].image}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5" /> Descargar
                            </a>
                          </div>
                        ) : (
                          <img
                            src={planFailed[selectedFloorPlanIndex]
                              ? house.floorPlans[selectedFloorPlanIndex].image
                              : optimizeImageUrl(house.floorPlans[selectedFloorPlanIndex].image, 1200, 78)}
                            alt={house.floorPlans[selectedFloorPlanIndex].title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              if (!planFailed[selectedFloorPlanIndex]) {
                                setPlanFailed((prev) => ({ ...prev, [selectedFloorPlanIndex]: true }));
                              } else {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }
                            }}
                          />
                        )}
                      </div>
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900">
                          {house.floorPlans[selectedFloorPlanIndex].level}
                        </h4>
                        <p className="text-xs font-bold text-slate-700 mt-0.5">
                          {house.floorPlans[selectedFloorPlanIndex].title}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          {house.floorPlans[selectedFloorPlanIndex].description}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {house.floorPlans[selectedFloorPlanIndex].rooms.map((room, rIdx) => (
                          <span
                            key={rIdx}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-medium flex items-center gap-1"
                          >
                            <Check className="w-3 h-3 text-blue-500" />
                            {room}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Quote Form */}
              {activeTab === 'quote' && (
                <div className="pt-4">
                  {quoteSuccess ? (
                    <div className="text-center py-6 space-y-4">
                      <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-500 flex items-center justify-center mx-auto">
                        <Check className="w-6 h-6" />
                      </div>
                      <h4 className="text-lg font-bold text-slate-900">¡Solicitud Registrada!</h4>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Nos pondremos en contacto a la brevedad.
                      </p>
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            const message = buildWaMe({
                              house: { title: house.title, priceText: formatDisplayPrice(house) },
                              name: quoteForm.name || undefined,
                              unit: unitType || undefined,
                              action: 'combined',
                            });
                            trackInteraction(house.id, 'contact', { houseTitle: house.title });
                            reportConversionEvent({
                              houseId: house.id,
                              eventType: 'WHATSAPP_CONTACT',
                              source: 'modal',
                              ctx: {
                                dwellSec: getDwellSeconds(house.id),
                                houseTitle: house.title,
                                via: 'quote-whatsapp',
                              },
                            });
                            window.open(message, '_blank');
                          }}
                          className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30"
                        >
                          <MessageSquare className="w-4 h-4" />
                          Enviar por WhatsApp
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleFormSubmit} className="space-y-3">
                      <h4 className="text-sm font-bold text-slate-900">Solicitar Asesoría</h4>
                      {unitTypes.length > 1 && (
                        <div>
                          <p className="text-[11px] font-bold text-slate-700 mb-1.5">
                            Tipo de unidad
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {unitTypes.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setUnitType(t)}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all border ${
                                  unitType === t
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-600 border-slate-300 hover:border-blue-400'
                                }`}
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={quoteForm.name}
                          onChange={(e) => setQuoteForm({ ...quoteForm, name: e.target.value })}
                          placeholder="Nombre y Apellido *"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="email"
                          required
                          value={quoteForm.email}
                          onChange={(e) => setQuoteForm({ ...quoteForm, email: e.target.value })}
                          placeholder="Correo Electrónico *"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="tel"
                          required
                          value={quoteForm.phone}
                          onChange={(e) => setQuoteForm({ ...quoteForm, phone: e.target.value })}
                          placeholder="Teléfono / WhatsApp *"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          value={quoteForm.location}
                          onChange={(e) => setQuoteForm({ ...quoteForm, location: e.target.value })}
                          placeholder="Ubicación / Sector Deseado"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={quoteSubmitting}
                        className="w-full py-3 rounded-xl bg-[#0214a4] hover:bg-blue-700 text-white font-bold text-xs transition-all shadow-lg shadow-[#0214a4]/20"
                      >
                        {quoteSubmitting ? 'Enviando...' : 'Enviar Solicitud'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const message = buildWaMe({
                            house: { title: house.title, priceText: formatDisplayPrice(house) },
                            name: quoteForm.name || undefined,
                            unit: unitType || undefined,
                            action: 'combined',
                          });
                          trackInteraction(house.id, 'contact', { houseTitle: house.title });
                          reportConversionEvent({
                            houseId: house.id,
                            eventType: 'WHATSAPP_CONTACT',
                            source: 'modal',
                            ctx: {
                              dwellSec: getDwellSeconds(house.id),
                              houseTitle: house.title,
                              via: 'quote-whatsapp',
                            },
                          });
                          window.open(message, '_blank');
                        }}
                        className="w-full py-3 rounded-xl bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-600 border border-emerald-500/30 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                      >
                        <MessageSquare className="w-4 h-4" />
                        Contactar por WhatsApp
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Map */}
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-500" />
                Ubicación
              </h3>
              <div className="aspect-[16/9] rounded-xl overflow-hidden border border-slate-200 bg-slate-900 relative">
                {(() => {
                  const link = house.mapLink;
                  if (link && link.includes('<iframe')) {
                    return (
                      <div
                        className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:border-0"
                        dangerouslySetInnerHTML={{ __html: link }}
                      />
                    );
                  } else {
                    return (
                      <>
                        <iframe
                          src={mapEmbedSrc || buildMapEmbedUrl(link, house.city)}
                          title={house.title}
                          className="w-full h-full border-0"
                          loading="lazy"
                          allowFullScreen
                        />
                        {mapLoading && (
                          <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white">
                            <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                            <span className="text-[11px] font-bold text-slate-200">Cargando mapa...</span>
                          </div>
                        )}
                      </>
                    );
                  }
                })()}
              </div>
              <a
                href={getMapHref(house.mapLink || '', house.city, mapPlaceName)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow transition-all"
              >
                <span>Abrir en Google Maps</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
      </div>
      {expandedImage && (
        <div
          className="fixed inset-0 z-[80] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setExpandedImage(null)}
        >
          <button
            onClick={() => setExpandedImage(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-white shadow-lg hover:bg-white/30 transition-colors"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={expandedImage}
            alt="Imagen expandida"
            className="max-w-full max-h-full object-contain"
          />
        </div>
      )}
    </div>
  );
};
