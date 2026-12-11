import { HouseProject } from '../types';

export const LISTING_TYPES = ['Venta', 'Alquiler', 'Solar'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

// Un Solar se puede vender O arrendar. La plantilla financiera (listingTemplate)
// decide cómo se comporta: 'venta' (o sin plantilla) → se vende; 'alquiler' → se
// arrienda. Venta y Alquiler conservan su comportamiento de siempre.
const listingSaleLike = (house: Pick<HouseProject, 'listingType' | 'listingTemplate'>): boolean => {
  if (house.listingType === 'Solar') return (house.listingTemplate || 'venta') !== 'alquiler';
  return (house.listingType || 'Venta') === 'Venta';
};

export const isForSale = (house: Pick<HouseProject, 'listingType' | 'listingTemplate'>): boolean =>
  listingSaleLike(house);

export const isForRent = (
  house: Pick<HouseProject, 'listingType' | 'listingTemplate'>
): boolean => {
  if (house.listingType === 'Solar') return (house.listingTemplate || 'venta') === 'alquiler';
  return (house.listingType || 'Venta') === 'Alquiler';
};

// Amortización francesa (interés compuesto): pago fijo mensual.
//   i = r/12/100 ; cuota = P·i/(1−(1+i)^−n) ; total = cuota·n ; interés = total − P
export function computeAmortization(
  principal: number,
  annualRatePct: number,
  months: number
): { cuota: number; totalFinanciado: number; interesTotal: number } {
  const P = Number(principal) || 0;
  const n = Number(months) || 0;
  const r = Number(annualRatePct) || 0;
  if (P <= 0 || n <= 0) return { cuota: 0, totalFinanciado: 0, interesTotal: 0 };
  if (r <= 0) {
    const cuota = P / n;
    return { cuota, totalFinanciado: P, interesTotal: 0 };
  }
  const i = r / 12 / 100;
  const cuota = (P * i) / (1 - Math.pow(1 + i, -n));
  const totalFinanciado = cuota * n;
  return { cuota, totalFinanciado, interesTotal: totalFinanciado - P };
}

// Tasa de referencia para convertir USD -> DOP cuando un proyecto de Alquiler o
// Solar no trae precio en pesos. Así el catálogo SIEMPRE muestra precios en DOP.
export const DOP_PER_USD = 60;

export interface DisplayPrice {
  label: string;
  value: number;
  currency: 'USD' | 'DOP';
}

// Convierte un monto entre USD y DOP. Usa la tasa en vivo si se pasa (rate) o la
// de referencia DOP_PER_USD si no. Centraliza la conversión que antes se hacía
// a mano (val * DOP_PER_USD / val / DOP_PER_USD) en cada handler y helper.
export function convertCurrency(
  amount: number,
  from: 'USD' | 'DOP',
  to: 'USD' | 'DOP',
  rate = DOP_PER_USD
): number {
  if (from === to) return amount;
  const r = rate && rate > 0 ? rate : DOP_PER_USD;
  return from === 'USD' ? Math.round(amount * r) : Math.round(amount / r);
}

// Devuelve el equivalente del precio en la OTRA moneda (USD <-> DOP). Útil para
// mostrar el precio en ambas divisas en card, ficha y admin cuando la propiedad
// es "precio ajustable".
export function getAlternatePrice(primary: DisplayPrice, rate?: number): DisplayPrice {
  return {
    label: primary.label,
    value: convertCurrency(
      primary.value,
      primary.currency,
      primary.currency === 'USD' ? 'DOP' : 'USD',
      rate
    ),
    currency: primary.currency === 'USD' ? 'DOP' : 'USD',
  };
}

// Moneda de presentación de una propiedad: se respeta la elegida por el admin
// (priceCurrency). Si no está definida, se toma el valor que tenga precargado
// (USD para Venta, DOP para el resto) sin imponer ninguna regla nueva.
function resolveDisplayCurrency(
  house: Pick<HouseProject, 'listingType' | 'priceCurrency'>
): 'USD' | 'DOP' {
  if (house.priceCurrency === 'DOP' || house.priceCurrency === 'USD') {
    return house.priceCurrency;
  }
  return isForSale(house) ? 'USD' : 'DOP';
}

function priceLabel(house: Pick<HouseProject, 'listingType'>): string {
  if (house.listingType === 'Alquiler') return 'Precio de Alquiler';
  return 'Precio';
}

export function getDisplayPrice(
  house: Pick<
    HouseProject,
    'listingType' | 'priceCurrency' | 'priceEstimateUSD' | 'priceEstimateDOP'
  >
): DisplayPrice {
  const currency = resolveDisplayCurrency(house);

  if (currency === 'DOP') {
    const dopValue =
      house.priceEstimateDOP && house.priceEstimateDOP > 0
        ? house.priceEstimateDOP
        : Math.round((house.priceEstimateUSD || 0) * DOP_PER_USD);
    return { label: priceLabel(house), value: dopValue, currency: 'DOP' };
  }

  const usdValue =
    house.priceEstimateUSD && house.priceEstimateUSD > 0
      ? house.priceEstimateUSD
      : Math.round((house.priceEstimateDOP || 0) / DOP_PER_USD);
  return { label: priceLabel(house), value: usdValue, currency: 'USD' };
}

// Precio en USD normalizado (para filtrar con un rango común sin importar la moneda).
export function getDisplayPriceUSD(
  house: Pick<
    HouseProject,
    'listingType' | 'priceCurrency' | 'priceEstimateUSD' | 'priceEstimateDOP'
  >
): number {
  const price = getDisplayPrice(house);
  return price.currency === 'USD' ? price.value : Math.round(price.value / DOP_PER_USD);
}

export function hasSeparationPrice(
  house: Pick<HouseProject, 'separationPriceUSD' | 'separationPriceDOP'>
): boolean {
  return (house.separationPriceUSD || 0) > 0 || (house.separationPriceDOP || 0) > 0;
}

export function hasDepositPrice(
  house: Pick<HouseProject, 'depositPriceUSD' | 'depositPriceDOP'>
): boolean {
  return (house.depositPriceUSD || 0) > 0 || (house.depositPriceDOP || 0) > 0;
}

export function getSeparationPrice(
  house: Pick<HouseProject, 'separationCurrency' | 'separationPriceUSD' | 'separationPriceDOP'>
): DisplayPrice {
  const currency = house.separationCurrency === 'DOP' ? 'DOP' : 'USD';
  if (currency === 'DOP') {
    const dopValue =
      house.separationPriceDOP && house.separationPriceDOP > 0
        ? house.separationPriceDOP
        : Math.round((house.separationPriceUSD || 0) * DOP_PER_USD);
    return { label: 'Separación Inicial', value: dopValue, currency: 'DOP' };
  }
  const usdValue =
    house.separationPriceUSD && house.separationPriceUSD > 0
      ? house.separationPriceUSD
      : Math.round((house.separationPriceDOP || 0) / DOP_PER_USD);
  return { label: 'Separación Inicial', value: usdValue, currency: 'USD' };
}

// ============================================================================
// PRECIO INICIAL, SEPARACIÓN / RESERVA Y CUOTAS (Plan de Pagos)
// Nota: "separationPrice*" era el nombre anterior del Precio Inicial. Se
// conserva como respaldo para propiedades creadas antes de la migración.
// ============================================================================

export function hasInitialPrice(
  house: Pick<
    HouseProject,
    'initialPriceUSD' | 'initialPriceDOP' | 'separationPriceUSD' | 'separationPriceDOP'
  >
): boolean {
  return (
    (house.initialPriceUSD || 0) > 0 ||
    (house.initialPriceDOP || 0) > 0 ||
    (house.separationPriceUSD || 0) > 0 ||
    (house.separationPriceDOP || 0) > 0
  );
}

export function getInitialPrice(
  house: Pick<
    HouseProject,
    | 'initialCurrency'
    | 'initialPriceUSD'
    | 'initialPriceDOP'
    | 'separationCurrency'
    | 'separationPriceUSD'
    | 'separationPriceDOP'
  >
): DisplayPrice {
  const currency =
    house.initialCurrency === 'DOP' || house.separationCurrency === 'DOP' ? 'DOP' : 'USD';
  if (currency === 'DOP') {
    const dopValue =
      house.initialPriceDOP && house.initialPriceDOP > 0
        ? house.initialPriceDOP
        : house.separationPriceDOP && house.separationPriceDOP > 0
          ? house.separationPriceDOP
          : Math.round((house.initialPriceUSD || house.separationPriceUSD || 0) * DOP_PER_USD);
    return { label: 'Precio Inicial', value: dopValue, currency: 'DOP' };
  }
  const usdValue =
    house.initialPriceUSD && house.initialPriceUSD > 0
      ? house.initialPriceUSD
      : house.separationPriceUSD && house.separationPriceUSD > 0
        ? house.separationPriceUSD
        : Math.round((house.initialPriceDOP || house.separationPriceDOP || 0) / DOP_PER_USD);
  return { label: 'Precio Inicial', value: usdValue, currency: 'USD' };
}

// Precio inicial mostrado para propiedades en VENTA: si el admin no cargó un
// monto, se usa el porcentaje configurado del precio total (20% por defecto,
// pero el admin puede cambiarlo libremente, ej. 5% o 30%). El porcentaje llega
// desde el panel de configuración del admin (site_settings.initial_price_percent).
export function getInitialPriceForSale(
  house: Pick<
    HouseProject,
    | 'listingType'
    | 'priceCurrency'
    | 'priceEstimateUSD'
    | 'priceEstimateDOP'
    | 'initialCurrency'
    | 'initialPriceUSD'
    | 'initialPriceDOP'
    | 'separationCurrency'
    | 'separationPriceUSD'
    | 'separationPriceDOP'
  >,
  initialPercent = 20
): DisplayPrice {
  const stored = getInitialPrice(house);
  if (stored.value > 0) return { ...stored, label: 'Precio Inicial' };
  if (isForSale(house)) {
    const pct = Math.min(100, Math.max(1, Number(initialPercent) || 20));
    const price = getDisplayPrice(house);
    return {
      label: `Precio Inicial (${pct}%)`,
      value: Math.round(price.value * (pct / 100)),
      currency: price.currency,
    };
  }
  return { ...stored, label: 'Precio Inicial' };
}

export function hasReservationPrice(
  house: Pick<HouseProject, 'reservationPriceUSD' | 'reservationPriceDOP'>
): boolean {
  return (house.reservationPriceUSD || 0) > 0 || (house.reservationPriceDOP || 0) > 0;
}

export function getReservationPrice(
  house: Pick<HouseProject, 'reservationCurrency' | 'reservationPriceUSD' | 'reservationPriceDOP'>
): DisplayPrice {
  const currency = house.reservationCurrency === 'DOP' ? 'DOP' : 'USD';
  if (currency === 'DOP') {
    const dopValue =
      house.reservationPriceDOP && house.reservationPriceDOP > 0
        ? house.reservationPriceDOP
        : Math.round((house.reservationPriceUSD || 0) * DOP_PER_USD);
    return { label: 'Separación / Reserva', value: dopValue, currency: 'DOP' };
  }
  const usdValue =
    house.reservationPriceUSD && house.reservationPriceUSD > 0
      ? house.reservationPriceUSD
      : Math.round((house.reservationPriceDOP || 0) / DOP_PER_USD);
  return { label: 'Separación / Reserva', value: usdValue, currency: 'USD' };
}

export function hasInstallments(
  house: Pick<HouseProject, 'installmentCount' | 'installmentPriceUSD' | 'installmentPriceDOP'>
): boolean {
  return (house.installmentCount || 0) > 0;
}

export function getInstallmentPrice(
  house: Pick<
    HouseProject,
    | 'installmentCurrency'
    | 'installmentPriceUSD'
    | 'installmentPriceDOP'
    | 'installmentCount'
    | 'financingInterestRate'
    | 'priceEstimateUSD'
    | 'priceEstimateDOP'
    | 'reservationPriceUSD'
    | 'reservationPriceDOP'
    | 'initialPriceUSD'
    | 'initialPriceDOP'
    | 'initialPricePercent'
  >
): DisplayPrice {
  const currency = house.installmentCurrency === 'DOP' ? 'DOP' : 'USD';
  const hasExplicitUsd = (house.installmentPriceUSD || 0) > 0;
  const hasExplicitDop = (house.installmentPriceDOP || 0) > 0;

  if (hasExplicitUsd || hasExplicitDop) {
    if (currency === 'DOP') {
      const dopValue = hasExplicitDop
        ? house.installmentPriceDOP!
        : Math.round((house.installmentPriceUSD || 0) * DOP_PER_USD);
      return { label: 'Cuota', value: dopValue, currency: 'DOP' };
    }
    const usdValue = hasExplicitUsd
      ? house.installmentPriceUSD!
      : Math.round((house.installmentPriceDOP || 0) / DOP_PER_USD);
    return { label: 'Cuota', value: usdValue, currency: 'USD' };
  }

  // NO hay explicit prices, calculamos de forma dinámica:
  const n = house.installmentCount || 0;
  const rate = house.financingInterestRate || 0;

  if (n > 0) {
    const baseTotalUsd = house.priceEstimateUSD || 0;
    const baseTotalDop = house.priceEstimateDOP || 0;
    const baseTotal = currency === 'DOP' ? baseTotalDop : baseTotalUsd;

    let initialUsd = house.initialPriceUSD || 0;
    let initialDop = house.initialPriceDOP || 0;

    // Si no hay monto inicial manual pero hay un porcentaje, lo calculamos
    const pct = Math.min(100, Math.max(1, house.initialPricePercent || 20));
    if (initialUsd <= 0) initialUsd = Math.round((baseTotalUsd * pct) / 100);
    if (initialDop <= 0) initialDop = Math.round((baseTotalDop * pct) / 100);

    const initial = currency === 'DOP' ? initialDop : initialUsd;
    const resto = Math.max(0, baseTotal - initial);

    if (currency === 'DOP') {
      const pDop = computeAmortization(resto, rate, n);
      return { label: 'Cuota', value: Math.round(pDop.cuota), currency: 'DOP' };
    } else {
      const pUsd = computeAmortization(resto, rate, n);
      return { label: 'Cuota', value: Math.round(pUsd.cuota), currency: 'USD' };
    }
  }

  return { label: 'Cuota', value: 0, currency };
}

export function getDepositPrice(
  house: Pick<
    HouseProject,
    | 'depositCurrency'
    | 'depositPriceUSD'
    | 'depositPriceDOP'
    | 'depositMonths'
    | 'priceEstimateUSD'
    | 'priceEstimateDOP'
  >
): DisplayPrice {
  const currency = house.depositCurrency === 'USD' ? 'USD' : 'DOP';
  const hasExplicit = (house.depositPriceUSD || 0) > 0 || (house.depositPriceDOP || 0) > 0;

  // Si no hay monto fijo pero el admin puso meses de depósito, se calcula como
  // renta × meses (promesa de la UI del admin: "Si pones meses, la ficha
  // calculará el depósito = renta × meses").
  if (!hasExplicit && (house.depositMonths || 0) > 0) {
    const months = house.depositMonths || 0;
    if (currency === 'DOP') {
      const rentDop =
        house.priceEstimateDOP && house.priceEstimateDOP > 0
          ? house.priceEstimateDOP
          : Math.round((house.priceEstimateUSD || 0) * DOP_PER_USD);
      return { label: 'Depósito', value: Math.round(rentDop * months), currency: 'DOP' };
    }
    const rentUsd =
      house.priceEstimateUSD && house.priceEstimateUSD > 0
        ? house.priceEstimateUSD
        : Math.round((house.priceEstimateDOP || 0) / DOP_PER_USD);
    return { label: 'Depósito', value: Math.round(rentUsd * months), currency: 'USD' };
  }

  if (currency === 'DOP') {
    const dopValue =
      house.depositPriceDOP && house.depositPriceDOP > 0
        ? house.depositPriceDOP
        : Math.round((house.depositPriceUSD || 0) * DOP_PER_USD);
    return { label: 'Depósito', value: dopValue, currency: 'DOP' };
  }
  const usdValue =
    house.depositPriceUSD && house.depositPriceUSD > 0
      ? house.depositPriceUSD
      : Math.round((house.depositPriceDOP || 0) / DOP_PER_USD);
  return { label: 'Depósito', value: usdValue, currency: 'USD' };
}

export function formatDisplayPrice(
  house: Pick<HouseProject, 'listingType' | 'priceEstimateUSD' | 'priceEstimateDOP'>
): string {
  const price = getDisplayPrice(house);
  return `$${formatMoney(price.value)} ${price.currency}`;
}

// Formatea un número con separador de miles en coma (1,234,567) sin importar el
// locale del navegador. Se usa para precios y montos en admin y catálogo.
export function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US');
}

// Parsea un valor de input de dinero (puede traer comas, espacios o el símbolo)
// y devuelve el número. Retorna 0 si no es válido.
export function parseMoneyInput(raw: string): number {
  const cleaned = String(raw ?? '').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n !== 0 ? n : 0;
}

// Etiqueta legible del periodo de renta de un Alquiler (mensual, trimestral...).
export function getRentPeriodLabel(period?: string): string {
  if (period === 'trimestral') return 'trimestre';
  if (period === 'semestral') return 'semestre';
  if (period === 'anual') return 'año';
  return 'mes';
}
