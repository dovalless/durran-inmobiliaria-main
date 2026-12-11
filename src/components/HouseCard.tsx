import React, { memo, useState, useCallback } from 'react';
import { Heart, Scale, ArrowUpRight, MapPin, Home, Eye, MessageSquare, Users, Flame, Share2 } from 'lucide-react';
import { HouseProject } from '../types';
import {
  getDisplayPrice,
  getInitialPriceForSale,
  getReservationPrice,
  getDepositPrice,
  hasInitialPrice,
  hasReservationPrice,
  hasDepositPrice,
  hasInstallments,
  getInstallmentPrice,
  formatMoney,
  getRentPeriodLabel,
  isForRent,
  getAlternatePrice,
} from '../lib/format';
import BorderGlow from './reactbits/BorderGlow';
import { cardImageUrl } from '../lib/images';
import { useExchangeRate } from '../hooks/useExchangeRate';
import { HouseInterestStats, getInterestPresentation, getDemandBar } from '../lib/interest';
import { ShareModal } from './ShareModal';

interface HouseCardProps {
  house: HouseProject;
  /** Estadísticas de interés (nivel + personas este mes). Opcional: sin datos no se pinta badge. */
  interest?: HouseInterestStats;
  onOpenDetail: (house: HouseProject) => void;
  isFavorite: boolean;
  onToggleFavorite: (houseId: string) => void;
  isCompared: boolean;
  onToggleCompare: (houseId: string) => void;
  initialPercent?: number;
  /** true = imagen eager + prioridad alta (primeras cards visibles sin scroll) */
  priority?: boolean;
}

export const HouseCard: React.FC<HouseCardProps> = memo(function HouseCard({
  house,
  interest,
  onOpenDetail,
  isFavorite,
  onToggleFavorite,
  isCompared,
  onToggleCompare,
  initialPercent = 20,
  priority = false,
}) {
  const [imgReady, setImgReady] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  // Si la imagen ya venía del caché, el evento load puede haberse disparado
  // antes de montar el handler: comprobamos complete en el ref callback.
  // Se hace en el SIGUIENTE frame (rAF) para que React confirme el estado
  // después del paint y la transición de opacidad no se pierda ni salte.
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) {
      requestAnimationFrame(() => setImgReady(true));
    }
  }, []);
  const price = getDisplayPrice(house);
  // Un Solar puede vender O arrendar según la plantilla financiera elegida en
  // el admin (listingTemplate). isForRent decide el bloque de renta: aplica a
  // Alquiler y a Solar con plantilla 'alquiler'.
  const isRental = isForRent(house);
  // Tasa USD→DOP en vivo: solo se muestra la moneda secundaria en propiedades
  // con "precio ajustable" (el precio real ya viene ajustado al leer).\
  const liveRate = useExchangeRate();
  const showDual = Boolean(house.priceAdjustable) && liveRate > 0;
  const altPrice = showDual ? getAlternatePrice(price, liveRate) : null;
  const showsRentBlock = isRental;

  // Calculo de rangos (precio total) si hay unidades
  const hasUnits = Array.isArray(house.units) && house.units.length > 0;
  const unitPrices = hasUnits ? house.units!.map(u => {
    if (price.currency === 'DOP') return u.priceDOP || Math.round((u.priceUSD || 0) * (house.priceEstimateDOP ? house.priceEstimateDOP / house.priceEstimateUSD : 58));
    return u.priceUSD || 0;
  }).filter(p => p > 0) : [];
  if (hasUnits && price.value > 0) {
    unitPrices.push(price.value);
  }
  const minPriceVal = unitPrices.length ? Math.min(...unitPrices) : 0;
  const maxPriceVal = unitPrices.length ? Math.max(...unitPrices) : 0;

  const initial = getInitialPriceForSale(house, initialPercent);

  // Calculo de rangos (inicial) si hay unidades
  const unitInitials = hasUnits ? house.units!.map(u => {
    const isDop = price.currency === 'DOP';
    if (isDop && u.initialPriceDOP) return u.initialPriceDOP;
    if (!isDop && u.initialPriceUSD) return u.initialPriceUSD;

    // fallback automatico % de inicial
    const basePriceUSD = u.priceUSD || 0;
    const basePriceDOP = u.priceDOP || Math.round(basePriceUSD * (house.priceEstimateDOP ? house.priceEstimateDOP / house.priceEstimateUSD : 58));
    const mockHouse = { ...house, priceEstimateUSD: basePriceUSD, priceEstimateDOP: basePriceDOP, initialPriceUSD: 0, initialPriceDOP: 0, separationPriceUSD: 0, separationPriceDOP: 0 };
    return getInitialPriceForSale(mockHouse as HouseProject, initialPercent).value;
  }).filter(p => p > 0) : [];
  if (hasUnits && initial.value > 0) {
    unitInitials.push(initial.value);
  }
  const minInitialVal = unitInitials.length ? Math.min(...unitInitials) : 0;
  const maxInitialVal = unitInitials.length ? Math.max(...unitInitials) : 0;

  const reservation = getReservationPrice(house);
  const deposit = getDepositPrice(house);
  const showInitial = !isRental && (hasInitialPrice(house) || price.value > 0);
  const showReservation = !isRental && hasReservationPrice(house);
  const showDeposit = showsRentBlock && (hasDepositPrice(house) || (house.depositMonths || 0) > 0);
  const cuotas = getInstallmentPrice(house);
  const showCuotas = !isRental && hasInstallments(house);
  // Nivel de interés: solo se pinta si hay actividad real este mes (score > 0).
  const interestLevel = interest ? getInterestPresentation(interest) : null;

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const cardContent = (
      <div
        onClick={() => onOpenDetail(house)}
        className={`group glass-edge h-full rounded-[14px] overflow-hidden flex flex-col transition-transform duration-300 ease-out hover:-translate-y-1 transform-gpu will-change-transform contain-paint ${isMobile ? 'crystal-glass-fast' : 'house-card-glass'}`}
        style={{
          background: 'linear-gradient(165deg, #1a1816 0%, #141312 100%)',
          borderColor: 'rgba(201, 163, 95, 0.25)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 10px 30px -12px rgba(201, 163, 95, 0.18)',
        }}
      >
        {/* Thumbnail Container */}
        <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-[#0214a4] via-blue-600 to-[#60a5fa]">
          {house.heroImage ? (
            <img
              ref={imgRef}
              src={cardImageUrl(house.heroImage)}
              alt={house.title}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'auto'}
              draggable={false}
              onLoad={() => setImgReady(true)}
              onError={(e) => {
                const el = e.currentTarget;
                if (!el.dataset.triedRaw && house.heroImage) {
                  el.dataset.triedRaw = '1';
                  el.src = house.heroImage;
                } else {
                  el.style.display = 'none';
                }
              }}
              className={`w-full h-full object-cover transition-[transform,opacity] duration-300 ease-out will-change-[opacity] group-hover:scale-110 ${
                imgReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Home className="w-10 h-10 text-white/80" />
            </div>
          )}

          {/* Gradient Overlay for Readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#131416] via-[#131416]/40 to-transparent opacity-90" />

          {/* Top Badges */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 z-10">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`px-2.5 py-1 rounded-lg border text-xs font-extrabold uppercase tracking-wider ${
                  house.listingType === 'Alquiler'
                    ? 'bg-[#1a1816] border-[#c9a35f]/40 text-[#c9a35f]'
                    : 'bg-[#141312]/95 border-[#c9a35f]/40 text-[#f6f0e4]'
                }`}
              >
                {house.listingType || 'Venta'}
              </span>

              {house.city && (
                <span className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-slate-600/70 text-slate-100 text-xs font-semibold flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-blue-300" />
                  {house.city}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Compare Toggle */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCompare(house.id);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  isCompared
                    ? 'bg-blue-500 text-white font-bold'
                    : 'bg-slate-950/80 text-slate-200 hover:text-white hover:bg-slate-900 border border-slate-700/60'
                }`}
                title={isCompared ? 'En comparación' : 'Añadir a comparación'}
              >
                <Scale className="w-4 h-4" />
              </button>

              {/* Favorite Toggle */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(house.id);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  isFavorite
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-950/80 text-slate-200 hover:text-red-400 hover:bg-slate-900 border border-slate-700/60'
                }`}
                title={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              >
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-white' : ''}`} />
              </button>

              {/* Share Toggle */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsShareOpen(true);
                }}
                className="p-2 rounded-xl bg-slate-950/80 text-slate-200 hover:text-white hover:bg-slate-900 border border-slate-700/60 transition-colors"
                title="Compartir propiedad"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Status Badge */}
          <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-[#c9a35f] text-[#141312] font-bold text-[11px]">
              {house.buildStatus}
            </span>
            {typeof house.availableUnits === 'number' && house.availableUnits <= 5 && (
              <span className="px-2 py-0.5 rounded-md bg-[#c9a35f]/20 border border-[#c9a35f]/40 text-[#f6f0e4] font-bold text-[10px] flex items-center gap-1">
                <Flame className="w-3 h-3" />
                Solo quedan {house.availableUnits}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md bg-slate-950/70 border border-blue-300/40 text-blue-100 font-grotesk text-[10px] font-bold">
              Eficiencia {house.energyRating}
            </span>
          </div>
        </div>

        {/* Card Content Body */}
        <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-[11px] text-[#b9af9c] font-grotesk mb-1">
              <span>CÓD: {house.code}</span>
            </div>

            <h3
              onClick={() => onOpenDetail(house)}
              className="font-display text-lg font-extrabold text-[#f6f0e4] group-hover:text-[#c9a35f] transition-colors cursor-pointer line-clamp-1"
            >
              {house.title}
            </h3>

            <p className="text-xs text-[#b9af9c] line-clamp-2 mt-1 leading-relaxed">
              {house.subtitle}
            </p>

            {/* Multi-unit badge: solo si la propiedad tiene unidades cargadas */}
            {Array.isArray(house.units) && house.units.length > 0 && (() => {
              const disponibles = house.units.filter(u => u.status === 'Disponible').length;
              return (
                <div className="mt-2 flex flex-col gap-1">
                  {/* Chips de disponibilidad y total */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-900/60 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold">
                      🏢 {house.units.length} unidade{house.units.length === 1 ? '' : 's'}
                    </span>
                    {disponibles > 0 ? (
                      <span className="px-2 py-0.5 rounded-md bg-blue-900/50 border border-blue-400/30 text-blue-200 text-[10px] font-bold">
                        {disponibles} disponible{disponibles === 1 ? '' : 's'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-red-900/50 border border-red-400/30 text-red-300 text-[10px] font-bold">
                        Sin disponibilidad
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

          </div>

          {/* Technical Specs Grid */}
          <div className="grid grid-cols-4 gap-1.5 py-2.5 border-y border-slate-200/70 text-center">
            <div className="crystal-glass glass-edge rounded-lg p-1.5 border-white/70 bg-white/40">
              <span className="text-[10px] text-[#b9af9c] block font-semibold">Superficie</span>
              <span className="text-xs font-extrabold text-[#c9a35f] font-grotesk block">
                {house.totalAreaM2}m²
              </span>
            </div>

            <div className="rounded-lg p-1.5 border border-white/10 bg-white/5">
              <span className="text-[10px] text-[#b9af9c] block font-semibold">Dorms</span>
              <span className="text-xs font-extrabold text-[#c9a35f] font-grotesk block">
                {house.bedrooms}
              </span>
            </div>

            <div className="rounded-lg p-1.5 border border-white/10 bg-white/5">
              <span className="text-[10px] text-[#b9af9c] block font-semibold">Baños</span>
              <span className="text-xs font-extrabold text-[#c9a35f] font-grotesk block">
                {house.bathrooms}
              </span>
            </div>

            <div className="rounded-lg p-1.5 border border-white/10 bg-white/5">
              <span className="text-[10px] text-[#b9af9c] block font-semibold">Plantas</span>
              <span className="text-xs font-extrabold text-[#c9a35f] font-grotesk block">
                {house.floors}
              </span>
            </div>
          </div>

          {!isMobile && interest && interestLevel && (
            <div className="pt-1.5 pb-0.5">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[8px] font-semibold uppercase tracking-wide text-slate-400">
                  Demanda
                </span>
                <span className={`text-[9px] font-extrabold ${getDemandBar(interest).textClass}`}>
                  {interestLevel.label}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${getDemandBar(interest).colorClass}`}
                  style={{ width: `${getDemandBar(interest).fill}%` }}
                />
              </div>
            </div>
          )}

          {!isMobile && interest && (
            <div
              className="grid grid-cols-4 gap-1 pt-1 pb-0.5 text-center"
              title="Actividad de los visitantes este mes"
            >
              {[
                { icon: Eye, value: interest.views, label: 'Vistas' },
                { icon: MessageSquare, value: interest.contacts, label: 'Contactos' },
                { icon: Heart, value: interest.favorites, label: 'Favoritos' },
                { icon: Users, value: interest.interestedCount, label: 'Actividad' },
              ].map((s, idx) => (
                <div key={idx} className="flex flex-col items-center gap-0.5">
                  <s.icon className="w-3 h-3 text-blue-500" />
                  <span className="font-mono text-[10px] font-extrabold text-slate-700 leading-none">
                    {s.value}
                  </span>
                  <span className="text-[8px] font-semibold text-slate-400 uppercase tracking-wide">
                    {s.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Footer Price & Action CTA */}
          <div className="flex items-center justify-between pt-1">
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wider text-[#b9af9c] block">
                {price.label}
              </span>
              <div className="text-xl font-black text-[#c9a35f] font-grotesk tracking-tight flex items-baseline gap-1">
                {minPriceVal > 0 && minPriceVal !== maxPriceVal ? (
                  <>
                    ${minPriceVal.toLocaleString('en-US')} – ${maxPriceVal.toLocaleString('en-US')}
                    <span className="text-xs font-normal text-[#b9af9c]">{price.currency}</span>
                  </>
                ) : minPriceVal > 0 ? (
                  <>
                    ${minPriceVal.toLocaleString('en-US')}
                    <span className="text-xs font-normal text-[#b9af9c]">{price.currency}</span>
                  </>
                ) : (
                  <>
                    ${formatMoney(price.value)}
                    <span className="text-xs font-normal text-[#b9af9c]">{price.currency}</span>
                  </>
                )}
                {showsRentBlock && house.rentPeriod && (
                  <span className="text-[10px] font-semibold text-slate-400">
                    por {getRentPeriodLabel(house.rentPeriod)}
                  </span>
                )}
              </div>
              {altPrice && (
                <span className="text-[10px] text-slate-400 font-normal block mt-0.5">
                  ≈ ${formatMoney(altPrice.value)} {altPrice.currency}
                  <span className="text-slate-300/70"> (tipo de cambio actual)</span>
                </span>
              )}

              {(showInitial || showReservation || showDeposit || showCuotas) && (
                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                  {showInitial && (
                    <span className="px-2 py-0.5 rounded-md bg-[#1a1816] border border-[#c9a35f]/30 text-[#c9a35f] text-[10px] font-bold whitespace-nowrap">
                      {minInitialVal > 0 && minInitialVal !== maxInitialVal
                        ? `Inicial: $${minInitialVal.toLocaleString('en-US')} – $${maxInitialVal.toLocaleString('en-US')} ${price.currency}`
                        : minInitialVal > 0
                          ? `Inicial: $${minInitialVal.toLocaleString('en-US')} ${price.currency}`
                          : `Inicial: $${formatMoney(initial.value)} ${initial.currency}`}
                    </span>
                  )}
                  {showReservation && (
                    <span className="px-2 py-0.5 rounded-md bg-[#1a1816] border border-[#c9a35f]/30 text-[#f6f0e4] text-[10px] font-bold whitespace-nowrap">
                      Separación: ${formatMoney(reservation.value)} {reservation.currency}
                    </span>
                  )}
                  {showCuotas && (
                    <span className="px-2 py-0.5 rounded-md bg-[#1a1816] border border-[#c9a35f]/30 text-[#f6f0e4] text-[10px] font-bold whitespace-nowrap">
                      {house.installmentCount} cuotas de ${formatMoney(cuotas.value)}{' '}
                      {cuotas.currency}
                    </span>
                  )}
                  {!isRental && house.financingInterestRate > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-[#1a1816] border border-[#c9a35f]/30 text-[#c9a35f] text-[10px] font-bold whitespace-nowrap">
                      Interés: {house.financingInterestRate}% anual
                    </span>
                  )}
                  {showDeposit && (
                    <span className="px-2 py-0.5 rounded-md bg-[#1a1816] border border-[#c9a35f]/30 text-[#f6f0e4] text-[10px] font-bold whitespace-nowrap">
                      {house.depositNote
                        ? `Depósito: ${house.depositNote} ($${formatMoney(deposit.value)} ${deposit.currency})`
                        : `Depósito: $${formatMoney(deposit.value)} ${deposit.currency}`}
                    </span>
                  )}
                  {showsRentBlock && house.depositMonths > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-purple-700 text-[10px] font-bold whitespace-nowrap">
                      {house.depositMonths} meses dep.
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetail(house);
              }}
              className="btn-couture-luxury sm:w-auto px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-[#0214a4] hover:bg-blue-500 text-white font-bold text-[9px] sm:text-[11px] flex items-center gap-0.5 sm:gap-1 transition-all shadow-md shadow-[#0214a4]/20 shrink-0"
            >
              <span>Ver Ficha</span>
              <ArrowUpRight className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
          </div>
        </div>

        <ShareModal
          isOpen={isShareOpen}
          onClose={() => setIsShareOpen(false)}
          url={`${window.location.origin}/#/house/${house.id}`}
          title={house.title}
        />
      </div>
  );

  return !isMobile ? (
    <BorderGlow
      className="group cursor-pointer house-card"
      borderRadius={14}
      glowRadius={26}
      animated={false}
      fillOpacity={0.4}
    >
      {cardContent}
    </BorderGlow>
  ) : cardContent;
});

HouseCard.displayName = 'HouseCard';
