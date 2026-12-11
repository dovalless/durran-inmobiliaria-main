import { HouseProject } from '../types';
import { DOP_PER_USD, getDisplayPriceUSD } from './format';

/* ============================================================================
   BUSCADOR INTELIGENTE (estilo Google)
   Interpreta una consulta en lenguaje natural —"alquiler 12,000 dop con
   piscina", "casa moderna 3 habitaciones santiago 250k"— y devuelve las
   propiedades ordenadas por RELEVANCIA (las que más se acercan primero),
   en vez de descartar todo lo que no coincide literalmente.
   ============================================================================ */

export interface ParsedQuery {
  raw: string;
  listingType?: 'Venta' | 'Alquiler' | 'Solar';
  budget?: number;
  budgetCurrency?: 'USD' | 'DOP';
  maxOnly?: boolean; // "hasta X", "menos de X"
  minOnly?: boolean; // "desde X", "más de X"
  bedrooms?: number;
  bathrooms?: number;
  areaM2?: number;
  city?: string;
  zone?: string;
  style?: string;
  amenities: string[]; // claves de HouseProject['amenities']
  wantsGarage: boolean;
  tokens: string[];
}

/** Normaliza quitando acentos y pasando a minúsculas. */
function normalize(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const AMENITY_MAP: { re: RegExp; key: string }[] = [
  { re: /piscina|pool/, key: 'hasPool' },
  { re: /jardin|patio|garden/, key: 'hasGarden' },
  { re: /\bpaneles?\s+solares?\b|\benergia\s+solar\b|\bsistema\s+solar\b|\btecho\s+solar\b/, key: 'hasSolarPanels' },
  { re: /domotica|domotics|casa inteligente/, key: 'hasDomotics' },
  { re: /rooftop|terraza/, key: 'hasRooftop' },
  { re: /suite master/, key: 'hasSuiteMaster' },
  { re: /quincho|parrilla|bbq|barbacoa/, key: 'hasQuinchoBBQ' },
];

// Palabras que NO deben buscarse como texto libre porque ya se interpretaron
// como criterio estructurado o son relleno gramatical.
const STOPWORDS = new Set(
  (
    'de del la el los las un una unas unos y o en con para por al a que se su mi me yo ' +
    'busco buscar buscando quiero necesito muestrame ensename recomienda dame encuentro ' +
    'casa casas vivienda apartamento apto villa villas propiedad propiedades proyecto ' +
    'proyectos modelos modelo inmueble inmuebles ' +
    'venta comprar compro alquiler alquilar alquilo renta rentar rento alquilando ' +
    'presupuesto precio coste costo valor ' +
    'habitacion habitaciones dormitorio dormitorios cuarto cuartos recamara recamaras hab ' +
    'bano banos bano m2 mts2 metro metros cuadrados ' +
    'dolar dolares usd pesos dop rd dominicano dominicana ' +
    'hasta menos mas desde maximo minimo max min alrededor cerca ' +
    'dorm hab'
  ).split(/\s+/)
);

// Grupos de sinónimos del rubro: si el usuario busca una palabra, también
// puntúan sus equivalentes (solar ≈ terreno ≈ lote), como haría Google.
const TOKEN_SYNONYMS: Record<string, string[]> = {
  solar: ['terreno', 'lote', 'solares', 'terrenos', 'lotes'],
  solares: ['solar', 'terreno', 'lote', 'terrenos', 'lotes'],
  terreno: ['solar', 'lote', 'terrenos', 'solares', 'lotes'],
  terrenos: ['terreno', 'solar', 'lote', 'solares', 'lotes'],
  lote: ['solar', 'terreno', 'lotes', 'solares', 'terrenos'],
  lotes: ['lote', 'solar', 'terreno', 'solares', 'terrenos'],
  piscina: ['pileta', 'piscinas'],
  pileta: ['piscina', 'piscinas'],
  garaje: ['garage', 'parqueo', 'estacionamiento'],
  garage: ['garaje', 'parqueo', 'estacionamiento'],
  parqueo: ['garaje', 'garage', 'estacionamiento'],
  estacionamiento: ['garaje', 'garage', 'parqueo'],
  quincho: ['parrilla', 'bbq'],
  terraza: ['rooftop'],
  rooftop: ['terraza'],
  jacuzzi: ['yacuzi', 'spa'],
};

/**
 * Variantes de búsqueda difusa para un token: el token original, su forma
 * singular/plural y sus sinónimos del rubro. Así "solares" también encuentra
 * descripciones que dicen "solar", "terreno" o "lote".
 */
function expandToken(token: string): string[] {
  const out = new Set<string>([token]);
  if (token.endsWith('es') && token.length > 4) out.add(token.slice(0, -2));
  else if (token.endsWith('s') && token.length > 3) out.add(token.slice(0, -1));
  for (const v of [...out]) {
    const syn = TOKEN_SYNONYMS[v];
    if (syn) syn.forEach((s) => out.add(s));
  }
  return [...out];
}

/**
 * Parsea un número escrito de cualquier forma habitual:
 * "12,000" · "12.000" · "12,000.50" · "12.000,50" · "250k" · "12 mil".
 */
function parseAmount(raw: string): number {
  let s = raw.trim();
  const kMatch = /^(\d+(?:[.,]\d+)?)\s*(?:k|mil)$/i.exec(s);
  if (kMatch) return parseFloat(kMatch[1].replace(',', '.')) * 1000;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    // El último separador que aparece es el decimal.
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    // "12,000" (miles) vs "12,50" (decimal)
    s = /^[+-]?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(/,/g, '.');
  } else if (hasDot) {
    s = /^[+-]?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  }
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+|\d+`;
// Número seguido de unidad NO monetaria → no es un precio.
const UNIT_AFTER = String.raw`\s*(?:m2|m²|mts2|metros?|hab|habitacion(?:es)?|dormitorio(?:s)?|cuarto(?:s)?|bano?s|baños?|plantas?|pisos?)`;
const CURRENCY_WORDS = String.raw`usd|us\$|d[oó]lares?|dolares|verde[s]?|dop|rd\$?|pesos?|dominican[oa]s?`;

export function parseSearchQuery(text: string, houses: HouseProject[]): ParsedQuery {
  const raw = (text || '').trim();
  const t = normalize(raw);
  const q: ParsedQuery = { raw, amenities: [], wantsGarage: false, tokens: [] };
  if (!t) return q;

  // ---- Tipo de operación -------------------------------------------------
  if (/alquil|rent[ao]|arriend/.test(t)) q.listingType = 'Alquiler';
  else if (/\bsolar(?:es)?\b|terreno[s]?\b|lote[s]?\b/.test(t)) q.listingType = 'Solar';
  else if (/venta|comprar|compro|adquirir/.test(t)) q.listingType = 'Venta';

  // ---- Presupuesto / precio ----------------------------------------------
  const currency: 'USD' | 'DOP' | undefined =
    /\b(usd|us\$|d[oó]lares?|dolares|verdes?)\b/.test(t)
      ? 'USD'
      : /\b(dop|rd\$?|pesos?|dominican[oa]s?)\b/.test(t)
        ? 'DOP'
        : undefined;

  const maxOnly = /hasta|menos de|maximo|maximo de|no mas de|por debajo de|barat/.test(t);
  const minOnly = /desde|m[aá]s de|minimo de|por encima de|arriba de/.test(t);

  const amountRe = new RegExp(
    `(?:(\\$)|\\b(${CURRENCY_WORDS})\\b)?\\s*(${NUM})(\\s*(?:k|mil)\\b)?(?!${UNIT_AFTER})`,
    'gi'
  );
  let budgetFragment = '';
  for (const m of raw.matchAll(amountRe)) {
    const value = parseAmount(m[3] + (m[4] ? ' k' : ''));
    if (!value) continue;
    // Ignorar cantidades absurdamente pequeñas o números de año.
    if (value < 100 || (value >= 1900 && value <= 2100 && !/[$]|usd|dop|rd|peso/i.test(m[0]))) continue;
    q.budget = value;
    q.budgetCurrency =
      currency ?? (m[1] ? 'USD' : m[2] ? (/\b(usd|us\$|d[oó]lares?|dolares|verde)/i.test(m[2]) ? 'USD' : 'DOP') : undefined);
    q.maxOnly = maxOnly;
    q.minOnly = minOnly;
    budgetFragment = normalize(m[0]);
    break; // solo el primer monto relevante
  }

  // ---- Habitaciones / baños ----------------------------------------------
  const bedRe = [
    /\b(\d{1,2})\s*(?:hab|habitaciones?|dormitorios?|dorm|cuartos?|recamaras?|rooms?)\b/,
    /\b(?:hab|habitaciones?|dormitorios?|dorm|cuartos?|recamaras?)\w*\s*(?:de\s*)?(\d{1,2})\b/,
  ];
  for (const p of bedRe) {
    const m = t.match(p);
    const n = m ? parseInt(m[1], 10) : NaN;
    if (n >= 1 && n <= 15) {
      q.bedrooms = n;
      break;
    }
  }
  const bathRe = /\b(\d{1,2})\s*(?:banos?|baños?|banios?)\b|\b(?:banos?|baños?)\s*(?:de\s*)?(\d{1,2})\b/;
  const bm = t.match(bathRe);
  const bn = bm ? parseInt(bm[1] || bm[2], 10) : NaN;
  if (bn >= 1 && bn <= 10) q.bathrooms = bn;

  // ---- Área ---------------------------------------------------------------
  const areaRe = new RegExp(`(${NUM})\\s*(?:m2|m²|mts2|metros?(?:\\s*cuadrados?)?)`, 'i');
  const am = t.match(areaRe);
  if (am) {
    const v = parseAmount(am[1]);
    if (v >= 20 && v <= 20000) q.areaM2 = v;
  }

  // ---- Ciudad -------------------------------------------------------------
  const cities = Array.from(new Set(houses.map((h) => (h.city || '').trim()).filter(Boolean)));
  const sortedCities = cities.sort((a, b) => b.length - a.length);
  for (const c of sortedCities) {
    const nc = normalize(c);
    if (nc && t.includes(nc)) {
      q.city = c;
      break;
    }
  }

  // ---- Estilo arquitectónico ----------------------------------------------
  const styles = Array.from(new Set(houses.map((h) => h.style).filter(Boolean)));
  const styleAliases: [RegExp, string][] = [
    [/minimal/, 'Villa Minimalista'],
    [/moderna|moderno|modern/, 'Moderna'],
    [/\beco\b|modular/, 'Modular Eco'],
    [/duplex|urbano/, 'Dúplex Urbano'],
    [/campo|r[uú]stic/, 'Casa de Campo'],
    [/chalet|luj[oú]/, 'Chalet de Lujo'],
    [/townhouse|town/, 'Townhouse'],
    [/passive/, 'Passive House'],
  ];
  for (const c of styles.sort((a, b) => b.length - a.length)) {
    if (t.includes(normalize(c))) {
      q.style = c;
      break;
    }
  }
  if (!q.style) {
    const available = new Set(styles);
    for (const [re, name] of styleAliases) {
      if (re.test(t) && available.has(name)) {
        q.style = name;
        break;
      }
    }
  }

  // ---- Amenidades ----------------------------------------------------------
  for (const { re, key } of AMENITY_MAP) {
    if (re.test(t)) q.amenities.push(key);
  }
  if (/garaje|garage|parqueo|parking|estacionamiento/.test(t)) q.wantsGarage = true;

  // ---- Tokens libres -------------------------------------------------------
  const extraTokens: string[] = [];
  let rest = t;
  if (q.city) rest = rest.split(normalize(q.city)).join(' ');
  if (q.style) rest = rest.split(normalize(q.style)).join(' ');
  if (budgetFragment) rest = rest.split(budgetFragment).join(' ');
  // Zonas / sectores: si el texto menciona una zona conocida del catálogo, se
  // guarda como criterio estructurado (q.zone) para que puntúe fuerte sobre
  // locationZone, igual que la ciudad. Se detecta SIEMPRE, no solo si no hay
  // ciudad, porque un sector puede coincidir con varias ciudades.
  const zones = Array.from(
    new Set(houses.map((h) => (normalize(h.locationZone || '') || '').trim()))
  )
    .filter((z) => z.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const z of zones) {
    if (t.includes(z)) {
      if (!q.city) extraTokens.push(z); // respaldo textual; si hay city se puntúa abajo
      q.zone = z;
      rest = rest.split(z).join(' ');
      break;
    }
  }
  const tokens = rest
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  tokens.push(...extraTokens);
  q.tokens = Array.from(new Set(tokens));
  return q;
}

interface ScoreResult {
  score: number;
}

function scoreHouse(house: HouseProject, q: ParsedQuery): ScoreResult {
  let score = 0;

  const title = normalize(house.title);
  const subtitle = normalize(house.subtitle || '');
  const description = normalize(house.description || '');
  const zone = normalize(house.locationZone || '');
  const cityN = normalize(house.city || '');
  const codeN = normalize(house.code || '');
  const styleN = normalize(house.style || '');
  const listingN = normalize(house.listingType || '');
  const featuresText = normalize(
    [(house.features || []).join(' '), (house.amenitiesList || []).join(' ')].join(' ')
  );

  // ---- Búsqueda por código de obra (ej. "DURAN-710", "duran 710", "710", "#710") ----
  if (house.code) {
    const rawQ = normalize(q.raw);
    const cleanHouseCode = normalize(house.code).replace(/[^a-z0-9]/g, '');
    const cleanQuery = rawQ.replace(/[^a-z0-9]/g, '');
    const houseCodeLower = normalize(house.code);

    if (rawQ.includes(houseCodeLower) || (cleanQuery && cleanQuery === cleanHouseCode)) {
      score += 50; // Coincidencia exacta del código
    } else if (cleanQuery.length >= 2 && cleanHouseCode.includes(cleanQuery)) {
      score += 30; // Coincidencia parcial del código
    } else {
      // Coincidencia por número de la obra (ej. "710" encuentra "DURAN-710")
      const houseDigits = (house.code || '').replace(/\D/g, '');
      const queryDigits = q.raw.match(/\b\d{2,6}\b/g);
      if (houseDigits && queryDigits && queryDigits.includes(houseDigits)) {
        score += 35;
      }
    }
  }

  // ---- Tokens libres (búsqueda textual difusa palabra por palabra) --------
  // Cada token se busca también en sus variantes (singular/plural y
  // sinónimos del rubro): "solares" encuentra textos que dicen "solar",
  // "terreno" o "lote". Gana la mejor coincidencia de cada token.
  if (q.tokens.length > 0) {
    for (const token of q.tokens) {
      let bestFieldScore = 0;
      for (const variant of expandToken(token)) {
        const factor = variant === token ? 1 : 0.75;
        let fieldScore = 0;
        if (title.includes(variant)) fieldScore = 1.6;
        else if (
          codeN.includes(variant) ||
          styleN.includes(variant) ||
          cityN.includes(variant) ||
          listingN.includes(variant)
        )
          fieldScore = 1.4;
        else if (
          subtitle.includes(variant) ||
          zone.includes(variant) ||
          featuresText.includes(variant) ||
          description.includes(variant)
        )
          fieldScore = 1;
        fieldScore *= factor;
        if (fieldScore > bestFieldScore) bestFieldScore = fieldScore;
      }
      score += bestFieldScore;
    }
  }

  // ---- Tipo de operación ----------------------------------------------------
  if (q.listingType) {
    const type = house.listingType || 'Venta';
    if (type === q.listingType) score += 6;
    // "solar" es palabra de doble uso (tipo de operación Y característica del
    // terreno): NO penaliza a las publicadas como Venta, porque los solares
    // reales se encuentran por su texto (título/descripción). Para Venta y
    // Alquiler la intención comercial es explícita → penalización fuerte.
    else if (q.listingType !== 'Solar') score -= 7;
  }

  // ---- Precio (se evalúa la mejor interpretación de moneda posible) --------
  if (q.budget) {
    const priceUSD = getDisplayPriceUSD(house);
    const candidates =
      q.budgetCurrency === 'USD'
        ? [q.budget]
        : q.budgetCurrency === 'DOP'
          ? [q.budget / DOP_PER_USD]
          : [q.budget, q.budget / DOP_PER_USD]; // sin moneda explícita: probamos ambas

    let best = -Infinity;
    for (const target of candidates) {
      if (!priceUSD || priceUSD <= 0) continue;
      let s: number;
      if (q.maxOnly) {
        // "hasta X": lo que cabe puntúa lleno; lo que se pasa decae rápido.
        s = priceUSD <= target ? 5 : Math.max(-2, 5 - Math.log(priceUSD / target) * 6);
      } else if (q.minOnly) {
        s = priceUSD >= target ? 5 : Math.max(-2, 5 - Math.log(target / priceUSD) * 6);
      } else {
        // "cerca de X": tolerancia ±10% llena; fuera, decae logarítmicamente.
        const ratio = priceUSD / target;
        if (ratio >= 0.9 && ratio <= 1.1) s = 5;
        else if (ratio >= 0.75 && ratio <= 1.3) s = 3.5;
        else if (ratio >= 0.5 && ratio <= 1.8) s = 2;
        else s = Math.max(-2, 2 - Math.abs(Math.log(ratio)) * 2);
      }
      best = Math.max(best, s);
    }
    if (Number.isFinite(best)) score += best;
  }

  // ---- Habitaciones / baños -------------------------------------------------
  if (q.bedrooms !== undefined) {
    if (house.bedrooms === q.bedrooms) score += 3;
    else if (house.bedrooms > q.bedrooms) score += 2;
    else score += house.bedrooms / q.bedrooms;
  }
  if (q.bathrooms !== undefined) {
    if (house.bathrooms === q.bathrooms) score += 1.5;
    else if (house.bathrooms > q.bathrooms) score += 1;
    else score += (house.bathrooms / q.bathrooms) * 1.5 - 1;
  }

  // ---- Área ------------------------------------------------------------------
  if (q.areaM2) {
    const area = Number(house.totalAreaM2) || 0;
    if (area > 0) {
      const ratio = area / q.areaM2;
      if (ratio >= 0.85 && ratio <= 1.15) score += 2.5;
      else if (ratio >= 0.65 && ratio <= 1.35) score += 1.2;
      else score -= 1;
    }
  }

  // ---- Ciudad / zona -----------------------------------------------------------
  if (q.city) {
    if ((house.city || '').toLowerCase() === q.city.toLowerCase()) score += 3;
    else if (zone.includes(normalize(q.city)) || cityN.includes(normalize(q.city))) score += 1.5;
  }
  // Zona / sector (criterio estructurado): coincide con locationZone o con el
  // texto libre (subtítulo/descripción) si el dato de zona está vacío. Solo
  // suma puntos positivos para no ocultar obras que de otro modo encajarían.
  if (q.zone) {
    const nz = normalize(q.zone);
    if (zone.includes(nz)) score += 4;
    else if (subtitle.includes(nz) || description.includes(nz) || title.includes(nz)) score += 2;
  }

  // ---- Estilo ---------------------------------------------------------------------
  if (q.style) {
    if (house.style === q.style) score += 2.5;
    else score -= 1.5;
  }

  // ---- Amenidades -------------------------------------------------------------------
  for (const key of q.amenities) {
    if (house.amenities && (house.amenities as Record<string, boolean>)[key]) score += 1.2;
    else if (featuresText.includes(normalize(key).replace('has', ''))) score += 0.6;
  }
  if (q.wantsGarage && (house.garageCapacity || 0) > 0) score += 1;

  // ---- Desempate leve por destacados -------------------------------------------------
  if (house.featured) score += 0.25;

  return { score };
}

/** ¿La consulta trae algún criterio estructurado (precio, operación, etc.)? */
function hasStructuredCriteria(q: ParsedQuery): boolean {
  return Boolean(
    q.listingType || q.budget || q.bedrooms !== undefined || q.bathrooms !== undefined ||
      q.areaM2 || q.city || q.zone || q.style || q.amenities.length > 0 || q.wantsGarage
  );
}

/**
 * Busca en el catálogo con la consulta dada y devuelve las propiedades
 * ordenadas de la más relevante a la menos relevante. Las que no se parecen
 * nada a la búsqueda quedan fuera.
 *
 * - Consulta vacía o solo palabras de relleno → devuelve el catálogo igual.
 * - Texto libre ("villa") → cualquier propiedad cuyo texto lo mencione.
 * - Criterios estructurados ("alquiler 12000 dop 3 habitaciones") → ranking
 *   ponderado donde cada criterio aporta puntos y las coincidencias exactas
 *   van arriba aunque las aproximadas también aparecen después.
 */
export function searchHouses(houses: HouseProject[], term: string): HouseProject[] {
  const q = parseSearchQuery(term, houses);
  const emptyQuery = !q.raw || (!hasStructuredCriteria(q) && q.tokens.length === 0);
  if (emptyQuery) return houses;

  const scored = houses
    .map((h) => ({ house: h, ...scoreHouse(h, q) }))
    // Umbral bajo (0.6): basta UNA mención aproximada/sinónimo en el texto
    // para aparecer al final del ranking, como los resultados "quizás" de
    // Google. Las irrelevantes (score 0 o negativo) quedan fuera.
    .filter((s) => s.score >= 0.6);

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.house);
}
