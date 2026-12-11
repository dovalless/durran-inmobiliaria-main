import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, Bot, User, ArrowRight, MessageSquare, MessageCircle, BarChart3 } from 'lucide-react';
import { getHousesCatalog } from '../lib/supabase';
import { HouseProject } from '../types';
import { formatDisplayPrice } from '../lib/format';
import { optimizeImageUrl } from '../lib/images';
import { DuranLogo } from './DuranLogo';
import { useAIStream, extractStreamField } from '../hooks/useAIStream';
import { MiniCharts } from './charts';
import { reportConversionEvent, buildWaMe } from '../lib/conversion';
import { trackInteraction, getDwellSeconds } from '../lib/interest';

interface Message {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  recommendation?: {
    matchedHouseIds: string[];
    aiAnalysis: string;
    suggestedStyles: string[];
    architecturalTips: string[];
    estimatedCostRange: string;
    estimatedTimeline: string;
    followUpQuestion?: string;
    needsMoreInfo?: boolean;
    /** Convicción 0-1 auto-reportada por la IA (medidor "Tasa de objetivo"). */
    conviction?: number;
  };
  matchedHouses?: HouseProject[];
  categoryChips?: string[];
  provider?: string;
  model?: string;
  /** Motor de conversión: intención + CTA determinista elegidos en el SERVIDOR. */
  visitorIntent?: {
    intentScore: number;
    intentLevel: string;
    readiness: string;
    stage: string;
    nextBestAction: string;
    ctaVariant: string;
    dominantHouseId?: string | null;
    casaDestacada?: { id: string; dwellSec: number; affinity: number } | null;
  } | null;
  timestamp: string;
}

interface AiChatbotProps {
  onOpenHouseDetail?: (house: HouseProject) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pregunta pre-cargada (ej: desde una ficha de propiedad). Se envía sola
      al abrir el chat y luego se notifica su consumo para limpiarla. */
  pendingQuestion?: string | null;
  onPendingQuestionConsumed?: () => void;
}

const SUGGESTIONS = [
  'Busco una casa moderna de 3 habitaciones, ¿qué me recomiendas?',
  'Quiero una villa con piscina y buenos acabados, ¿cuál es la mejor?',
  'Tengo un presupuesto de $250,000 USD, ¿qué modelos entran?',
  '¿Tienen casas disponibles para entrega inmediata?',
];



function buildCategoryChips(houses: HouseProject[]): string[] {
  const unique = Array.from(new Set(houses.map((h) => h.style).filter(Boolean)));
  const order = ['Villa Minimalista', 'Moderna', 'Modular Eco', 'Dúplex Urbano', 'Casa de Campo', 'Chalet de Lujo', 'Townhouse', 'Passive House'];
  return order.filter((s) => unique.includes(s));
}

const MAX_USER_MESSAGES = 10;
// 0 = el botón de WhatsApp aparece desde el primer momento.
const ADVISORY_BUTTON_AFTER = 0;
const WHATSAPP_NUMBER = '18298530986';

/** Logo oficial de WhatsApp en SVG (lucide no lo incluye). */
const WhatsAppIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.297-.497.1-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.587 6.05l-1.65 6.02 6.166-1.618a11.85 11.85 0 005.79 1.47h.005c6.554 0 11.89-5.335 11.893-11.893a11.82 11.82 0 00-3.48-8.413z" />
  </svg>
);
const BLOCK_DURATION_HOURS = 24;
const BLOCK_DURATION_MS = BLOCK_DURATION_HOURS * 60 * 60 * 1000;
// Bloqueo por límite de mensajes temporalmente DESACTIVADO.
// Ponlo en true para reactivar el límite de mensajes + bloqueo de 24h.
const CHAT_LIMIT_ENABLED = false;

/**
 * El catálogo NO se envía en cada mensaje: el endpoint /api/ai-search lo
 * obtiene directamente de Supabase (con caché en el servidor). Enviar el
 * catálogo completo en el body ralentizaba mucho las respuestas (subida
 * grande + prompt gigante para la IA).
 */

const STORAGE_MSG_COUNT_KEY = 'duran_chat_user_message_count';
const STORAGE_BLOCKED_AT_KEY = 'duran_chat_blocked_at';
const STORAGE_NAME_KEY = 'duran_user_name';

function loadPersistedUserName(): string {
  try {
    return window.localStorage.getItem(STORAGE_NAME_KEY) || '';
  } catch {
    return '';
  }
}

function persistUserName(name: string) {
  try {
    window.localStorage.setItem(STORAGE_NAME_KEY, name);
  } catch {
    /* ignore storage errors */
  }
}

function detectUserName(text: string): string | null {
  const m = text.match(
    /(?:me llamo|mi nombre es|me dicen|yo soy|yo me llamo|soy)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)/i
  );
  return m ? m[1] : null;
}

function loadPersistedMessageCount(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_MSG_COUNT_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function persistMessageCount(count: number) {
  try {
    window.localStorage.setItem(STORAGE_MSG_COUNT_KEY, String(count));
  } catch {
    /* ignore storage errors */
  }
}

function loadBlockedAt(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_BLOCKED_AT_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function persistBlockedAt(ts: number) {
  try {
    window.localStorage.setItem(STORAGE_BLOCKED_AT_KEY, String(ts));
  } catch {
    /* ignore storage errors */
  }
}

function clearBlockedAt() {
  try {
    window.localStorage.removeItem(STORAGE_BLOCKED_AT_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function extractBedrooms(text: string): number | null {
  const t = text.toLowerCase();
  const patterns = [
    /\b(\d)\s*(?:habitacion|habitaciones|dormitorio|dormitorios|cuarto|cuartos|recamara|recamaras|dorm|rooms?)\b/,
    /\b(?:habitacion|habitaciones|dormitorio|dormitorios|cuarto|cuartos|recamara|recamaras|dorm)\w*\s+(\d)\b/,
  ];
  for (const p of patterns) {
    const m = t.match(p);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 10) return n;
    }
  }
  return null;
}

function parseAmount(token: string): number {
  let s = token.replace(/\$/g, '').replace(/\s*(usd|rd\$?|dólares|dolares|pesos)/gi, '').trim();
  const k = /(\d+(?:[.,]\d+)?)k$/i.exec(s);
  if (k) return parseFloat(k[1].replace(/,/g, '')) * 1000;
  s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function extractBudgetUSD(text: string): number | null {
  const t = text.toLowerCase();
  // "250 mil", "250mil", "250,000", "$250,000", "250k", "$250k", "250 mil dolares", etc.
  const milMatch = t.match(/([\d]+(?:[.,]\d+)?)\s*mil\b/i);
  if (milMatch) {
    const v = parseFloat(milMatch[1].replace(/,/g, ''));
    return v > 0 ? v * 1000 : null;
  }
  // "$250,000 USD", "$250000", "250,000 dólares"
  const dollarMatch = text.match(/\$\s*([\d][\d.,]*k?)\s*(?:usd|dólares|dolares)?/i);
  if (dollarMatch) {
    const v = parseAmount(dollarMatch[1]);
    return v > 0 ? v : null;
  }
  // "250k", "250K"
  const kMatch = t.match(/\b([\d]+(?:[.,]\d+)?)\s*k\b/i);
  if (kMatch) {
    const v = parseFloat(kMatch[1].replace(/,/g, ''));
    return v > 0 ? v * 1000 : null;
  }
  // "presupuesto de 250000", "cuesta 250000"
  const presuMatch = text.match(/(?:presupuesto|budget|cuesta|costar|valor)\s*(?:de\s*|más\s*o\s*menos\s*(?:de\s*)?)?(?:\$?\s*)([\d][\d.,]*k?)/i);
  if (presuMatch) {
    const v = parseAmount(presuMatch[1]);
    return v > 0 ? v : null;
  }
  // Números grandes sueltos seguidos de USD/dólares (ej: "250000 usd")
  const usdMatch = text.match(/([\d][\d.,]{2,})\s*(?:usd|dólares|dolares)/i);
  if (usdMatch) {
    const v = parseAmount(usdMatch[1]);
    return v > 0 ? v : null;
  }
  return null;
}

function extractCities(text: string, houses: HouseProject[]): string[] {
  const t = text.toLowerCase();
  const found: string[] = [];
  for (const h of houses) {
    const c = (h.city || '').trim();
    if (c && t.includes(c.toLowerCase()) && !found.some((f) => f.toLowerCase() === c.toLowerCase())) {
      found.push(c);
    }
  }
  return found;
}

const STYLE_MAP: [RegExp, string][] = [
  [/moderna|moderno|modern/, 'Moderna'],
  [/minimal/, 'Villa Minimalista'],
  [/eco|modular/, 'Modular Eco'],
  [/d[uú]plex|urbano/, 'Dúplex Urbano'],
  [/campo|rustic/, 'Casa de Campo'],
  [/chalet/, 'Chalet de Lujo'],
  [/townhouse/, 'Townhouse'],
  [/passive/, 'Passive House'],
];

const AMENITY_MAP: { re: RegExp; key: keyof HouseProject['amenities'] }[] = [
  { re: /piscina|pool/, key: 'hasPool' },
  { re: /jard[ií]n|garden/, key: 'hasGarden' },
  { re: /panel\w*\s*solar|energ[ií]a solar|solar\b/, key: 'hasSolarPanels' },
  { re: /dom[oó]tica|domotics/, key: 'hasDomotics' },
  { re: /rooftop|terraza/, key: 'hasRooftop' },
  { re: /suite master/, key: 'hasSuiteMaster' },
  { re: /quincho|parrilla|bbq/, key: 'hasQuinchoBBQ' },
];

/**
 * Detecta si el mensaje del usuario parece una búsqueda de propiedades
 * (menciona criterios como habitaciones, presupuesto, ciudad, estilo, amenidades)
 * vs una conversación normal (saludo, pregunta, presentación, etc.).
 */
function looksLikePropertySearch(text: string, houses: HouseProject[]): boolean {
  const t = text.toLowerCase();
  if (extractBedrooms(text) !== null) return true;
  if (extractBudgetUSD(text) !== null) return true;
  if (extractCities(text, houses).length > 0) return true;
  if (STYLE_MAP.some(([re]) => re.test(t))) return true;
  if (AMENITY_MAP.some(({ re }) => re.test(t))) return true;
  // Palabras clave que indican búsqueda inmobiliaria
  const searchKeywords = /\b(casa|casas|vivienda|apartamento|apto|villa|terreno|solar|propiedad|propiedades|proyecto|proyectos|modelo|modelos|catálogo|catalogo|comprar|alquil|rent|venta|busco|quiero|necesito|recomiend|muestr|enseñ|disponible|entrega|habitacion|dormitorio|cuarto|baño|piscina|garaje|parqueo|m2|metros|precio|costo|inversión|inversion|presupuesto)\b/i;
  if (searchKeywords.test(t)) return true;
  return false;
}

/**
 * Buscador local instantáneo: filtra el catálogo cargado en el navegador para
 * mostrar las tarjetas de propiedades AL INSTANTE, sin esperar a la IA.
 * Solo devuelve resultados si el usuario realmente busca propiedades.
 */
function matchHousesLocal(text: string, houses: HouseProject[]): HouseProject[] {
  if (houses.length === 0) return [];
  // Si el mensaje no parece una búsqueda de propiedades, no mostrar nada.
  // Dejamos que la IA decida qué recomendar.
  if (!looksLikePropertySearch(text, houses)) return [];

  const t = text.toLowerCase();
  const bedrooms = extractBedrooms(text);
  const budget = extractBudgetUSD(text);
  const cities = extractCities(text, houses);
  const style = STYLE_MAP.find(([re]) => re.test(t))?.[1] || null;
  const wantedAmenities = AMENITY_MAP.filter(({ re }) => re.test(t)).map(({ key }) => key);

  const scored = houses.map((h) => {
    let score = 0;
    if (bedrooms !== null && h.bedrooms === bedrooms) score += 3;
    if (cities.length > 0 && cities.some((c) => (h.city || '').toLowerCase() === c.toLowerCase())) score += 3;
    if (style && (h.style || '').toLowerCase() === style.toLowerCase()) score += 2;
    if (budget !== null) {
      const isSale = (h.listingType || 'Venta') === 'Venta';
      const price = isSale
        ? h.priceEstimateUSD || 0
        : h.priceEstimateDOP || (h.priceEstimateUSD || 0) * 60;
      if (price > 0 && price <= budget) score += 2;
      else if (price > 0 && price <= budget * 1.3) score += 1;
    }
    for (const key of wantedAmenities) {
      if (h.amenities && h.amenities[key]) score += 1;
    }
    if (h.featured) score += 0.5;
    return { house: h, score };
  });

  const top = scored
    .sort((a, b) => b.score - a.score)
    .filter((s) => s.score >= 1)
    .slice(0, 5)
    .map((s) => s.house);

  // Solo devolver resultados si hay matches reales con score >= 1.
  // NO devolver casas por defecto si no hay coincidencias.
  return top;
}

export const AiChatbot: React.FC<AiChatbotProps> = ({
  onOpenHouseDetail,
  isOpen: controlledOpen,
  onOpenChange,
  pendingQuestion,
  onPendingQuestionConsumed,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpen = (open: boolean) => {
    setInternalOpen(open);
    onOpenChange?.(open);
  };

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      sender: 'bot',
      text: '¡Hola! Soy DURÁN, tu Asesor Inmobiliario Virtual. Dime qué buscas (ciudad, presupuesto, habitaciones o estilo) y te muestro ya las propiedades que encajan. Si prefieres una atención más personal, usa el botón de WhatsApp y un agente humano te atenderá.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [history, setHistory] = useState<{ role: 'user' | 'model'; text: string }[]>([]);
  const [houses, setHouses] = useState<HouseProject[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [userMessageCount, setUserMessageCount] = useState<number>(loadPersistedMessageCount);
  const [blockedAt, setBlockedAt] = useState<number>(loadBlockedAt);
  const [userName, setUserName] = useState<string>(loadPersistedUserName);
  const [now, setNow] = useState<number>(Date.now());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Streaming (SSE) del endpoint del Asesor Durán. `raw` acumula el JSON en
  // construcción y `result` es el payload final. Enviamos una sola petición a
  // la vez (cada `start` aborta la anterior).
  const aiStream = useAIStream<any>('/api/ai-search');
  const streamingMsgIdRef = useRef<string | null>(null);
  // Mensaje cuyos gráficos comparativos están desplegados (uno a la vez).
  const [chartsOpenId, setChartsOpenId] = useState<string | null>(null);

  const hasAdvisoryButton = userMessageCount >= ADVISORY_BUTTON_AFTER;
  const hasReachedLimit = CHAT_LIMIT_ENABLED && userMessageCount >= MAX_USER_MESSAGES;

  // Con el límite desactivado se limpia cualquier bloqueo guardado para que
  // los navegadores que ya estaban bloqueados queden desbloqueados al instante.
  useEffect(() => {
    if (CHAT_LIMIT_ENABLED) return;
    if (loadBlockedAt() > 0 || loadPersistedMessageCount() > 0) {
      clearBlockedAt();
      persistMessageCount(0);
    }
    setBlockedAt(0);
    setUserMessageCount(0);
  }, []);

  // 24h unlock logic: if a block timestamp exists and expired, reset the counter.
  useEffect(() => {
    if (blockedAt > 0 && Date.now() >= blockedAt + BLOCK_DURATION_MS) {
      clearBlockedAt();
      setBlockedAt(0);
      setUserMessageCount(0);
      persistMessageCount(0);
    }
  }, [blockedAt]);

  // Live countdown while blocked.
  useEffect(() => {
    if (blockedAt <= 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [blockedAt]);

  const remainingBlockMs =
    blockedAt > 0 ? Math.max(0, blockedAt + BLOCK_DURATION_MS - now) : 0;
  const isBlocked = remainingBlockMs > 0;
  const chatLocked = hasReachedLimit || isBlocked;

  const openWhatsAppAdvisory = () => {
    const conversation = messages
      .filter((m) => m.sender === 'user' || m.sender === 'bot')
      .slice(-10)
      .map((m) => `${m.sender === 'user' ? '👤 Cliente' : '🤖 Asesor IA'}: ${m.text}`)
      .join('\n\n');

    const message = `¡Hola Inmobiliaria Durán! 👋\n\nQuiero *continuar mi asesoría* con un agente humano para una mejor conversación.\n\n💬 *Conversación que llevaba con el Asesor IA:*\n${conversation || 'Quiero información sobre sus proyectos.'}\n\n¿Me pueden ayudar con una asesoría personalizada o agendar una visita? ¡Gracias!`;

    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, '_blank');
  };

  /**
   * CTA determinista (Fase E): el botón lo decide el SERVIDOR
   * (visitorIntent.nextBestAction) — nunca el capricho de la IA. Cada
   * variante se registra (impresión ya en handleSend; clique aquí) para medir
   * CTR A/B. Nunca inventa urgencia ni disponibilidad.
   */
  const renderConversionCta = (msg: Message) => {
    const vi = msg.visitorIntent;
    if (!vi || !msg.matchedHouses || msg.matchedHouses.length === 0) return null;

    const dominant = vi.casaDestacada
      ? [...msg.matchedHouses, ...houses].find((h) => h.id === vi.casaDestacada!.id)
      : undefined;
    const target = dominant ?? msg.matchedHouses[0];
    const variant = vi.ctaVariant || 'PERSONALIZED';
    const budget = msg.recommendation?.estimatedCostRange || undefined;

    // A) Falta información clave → pedírsela al chat (sin empujar venta aún).
    if (vi.nextBestAction === 'ASK_BUDGET' || vi.nextBestAction === 'ASK_LOCATION') {
      const isBudget = vi.nextBestAction === 'ASK_BUDGET';
      return (
        <button
          onClick={() =>
            handleSend(
              undefined,
              isBudget
                ? 'Quiero definir mi presupuesto. Muéstrame la mejor obra y cuánto invertir.'
                : 'No me limito a una sola ciudad: ayúdame a encontrar la mejor obra.'
            )
          }
          className="w-full mt-2 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          {isBudget ? 'Definir mi presupuesto' : 'Ampliar mi zona de interés'}
        </button>
      );
    }

    // B) Aún explorando → CTA suave / similares (el embudo empuja más adelante).
    if (vi.nextBestAction === 'CONTINUE_DISCOVERY' || vi.nextBestAction === 'SHOW_SIMILAR_HOUSES') {
      const text =
        vi.nextBestAction === 'SHOW_SIMILAR_HOUSES' && target
          ? `Muéstrame más propiedades similares a "${target.title}".`
          : 'Muéstrame más opciones en mi zona o dentro de mi presupuesto.';
      return (
        <button
          onClick={() => handleSend(undefined, text)}
          className="w-full mt-2 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
        >
          <ArrowRight className="w-3.5 h-3.5" />
          {vi.nextBestAction === 'SHOW_SIMILAR_HOUSES' ? 'Ver propiedades similares' : 'Ver más opciones'}
        </button>
      );
    }

    // C) Intención lista → CTA fuerte de WhatsApp (prefill: usuario NO escribe).
    let action: 'quote' | 'visit' | 'combined' = 'quote';
    let label = 'Cotizar esta Propiedad';
    if (vi.nextBestAction === 'WHATSAPP_VISIT') {
      action = 'visit';
      label = 'Agendar Visita Presencial';
    } else if (vi.nextBestAction === 'WHATSAPP_QUOTE') {
      action = 'quote';
      label = 'Cotizar esta Propiedad';
    }
    if ((vi.readiness === 'HIGH' || vi.readiness === 'READY') && dominant) {
      action = 'combined';
      label = 'Cotizar y Agendar Visita';
    }

    const houseId = target.id;
    return (
      <button
        onClick={() => {
          reportConversionEvent({
            houseId,
            eventType: 'CTA_CLICK',
            variant,
            source: 'chat',
            ctx: { action, nextBestAction: vi.nextBestAction },
          });
          reportConversionEvent({
            houseId,
            eventType: 'WHATSAPP_CONTACT',
            variant,
            source: 'chat',
            ctx: { action, intent: vi.intentScore, readiness: vi.readiness, dwellSec: getDwellSeconds(houseId) },
            // Convicción que la IA reportó en este turno (si Gemini la dio):
            // alimenta el medidor "Tasa de objetivo" del admin.
            conviction:
              typeof msg.recommendation?.conviction === 'number' &&
              Number.isFinite(msg.recommendation.conviction)
                ? Math.max(0, Math.min(1, msg.recommendation.conviction))
                : null,
          });
          trackInteraction(houseId, 'contact', { houseTitle: target.title });
          window.open(
            buildWaMe({
              house: { title: target.title, priceText: formatDisplayPrice(target) },
              name: userName || undefined,
              budget,
              action,
            }),
            '_blank'
          );
        }}
        className="w-full mt-2 py-3 rounded-xl bg-[#25D366] hover:bg-[#1eb857] text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30 cursor-pointer"
      >
        <WhatsAppIcon className="w-4 h-4" />
        {label}
      </button>
    );
  };

  useEffect(() => {
    getHousesCatalog()
      .then((data) => {
        if (data && data.length > 0) {
          setHouses(data);
        }
      })
      .catch((err) => console.error('Error loading houses for chatbot:', err));
  }, []);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, loading]);

  // Streaming en vivo: mientras la IA emite deltas, la burbuja instantánea va
  // mostrando el texto de aiAnalysis que se está construyendo (efecto tipeo),
  // sin esperar a que termine toda la respuesta.
  useEffect(() => {
    const id = streamingMsgIdRef.current;
    if (!id || !loading) return;
    const live = extractStreamField(aiStream.raw, 'aiAnalysis');
    if (live) {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, text: `${live}▍` } : m))
      );
    }
  }, [aiStream.raw, loading]);

  const handleSend = async (e?: React.FormEvent, customText?: string) => {
    if (e) e.preventDefault();
    const textToSend = customText || input;
    if (!textToSend.trim() || loading) return;

    if (hasReachedLimit) {
      const limitMsg: Message = {
        id: Date.now().toString(),
        sender: 'bot',
        text: `Has llegado al límite de ${MAX_USER_MESSAGES} mensajes del chat con el Asesor Durán. Para continuar, presiona el botón "Hablar por WhatsApp" y un agente humano de DURÁN te atenderá en el momento (829-853-0986).`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, limitMsg]);
      return;
    }

    const userText = textToSend.trim();
    if (!customText) setInput('');

    const userMsg: Message = {
      id: Date.now().toString(),
      sender: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setHistory((prev) => [...prev, { role: 'user', text: userText }]);
    const newCount = userMessageCount + 1;
    setUserMessageCount(newCount);
    persistMessageCount(newCount);

    // After reaching the 10-message limit, start the 24h block.
    if (CHAT_LIMIT_ENABLED && newCount >= MAX_USER_MESSAGES) {
      const ts = Date.now();
      setBlockedAt(ts);
      persistBlockedAt(ts);
      setNow(ts);
    }

    setLoading(true);

    // Detectar y recordar el nombre del cliente para pasarlo a la IA.
    const detectedName = detectUserName(userText);
    if (detectedName && !userName) {
      setUserName(detectedName);
      persistUserName(detectedName);
    }

    // Busqueda local INSTANTANEA eliminada: para evitar mostrar tarjetas antes
    // de que la IA responda (lo que causaba que aparecieran solares o casas que no
    // correspondían o parpadeos), ahora el bot muestra un indicador de carga limpio
    // y espera a que la IA devuelva su análisis y recomendaciones exactas.
    const isSearch = looksLikePropertySearch(userText, houses);
    const instantMatches = isSearch ? matchHousesLocal(userText, houses) : [];
    const instantMsgId = `bot_${Date.now()}`;
    const instantMsg: Message = {
      id: instantMsgId,
      sender: 'bot',
      text: 'Analizando las mejores opciones para ti...',
      matchedHouses: undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, instantMsg]);
    // Marcar el ID del mensaje de streaming para que el useEffect de streaming
    // en vivo actualice esta burbuja con el texto de aiAnalysis en tiempo real.
    streamingMsgIdRef.current = instantMsgId;

    try {
      // Enviamos UNA sola petición por mensaje usando el streaming SSE del hook
      // useAIStream: el texto de aiAnalysis se va escribiendo en vivo mientras
      // la IA termina (efecto tipeo) y el result final llega al completarse.
      // El catálogo NO viaja en el body: el endpoint /api/ai-search lo obtiene
      // directo de Supabase (con caché en el servidor).
      // El visitorId permite que el servidor asocie esta consulta al perfil
      // del visitante (tabla ai_interests) y alimente el perfil del suscriptor.
      const vid = (() => {
        try {
          let v = localStorage.getItem('duran_visitor_id');
          if (!v) {
            v = `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
            localStorage.setItem('duran_visitor_id', v);
          }
          return v;
        } catch {
          return '';
        }
      })();
      // Extraer presupuesto para enviarlo explícitamente al servidor
      const detectedBudget = extractBudgetUSD(userText);
      const res = await aiStream.start({
        prompt: userText,
        history: history.slice(-6),
        userName: userName || detectedName || undefined,
        visitorId: vid,
        userBudget: detectedBudget || undefined,
        // Avisa al servidor si es búsqueda real: si no lo es (saludos/preguntas
        // generales), el servidor NO incrusta el catálogo completo, y la
        // respuesta a "hola" llega casi al instante.
        isSearch: isSearch,
      });

      if (!res.ok || !res.result?.success || !res.result?.recommendation) {
        throw new Error(res.error || 'Error al procesar la consulta con IA.');
      }

      const rec = res.result.recommendation || {};
      const rawText = rec.aiAnalysis || rec.reasoning || '';

      // Usar las casas que la IA recomienda por ID.
      let aiMatchedHouses = Array.isArray(rec.matchedHouseIds) && rec.matchedHouseIds.length > 0
        ? houses.filter((h) => rec.matchedHouseIds.includes(h.id))
        : [];

      // FALLBACK: si la IA no devolvió texto y/o casas (JSON cortado, parse
      // incompleto, timeout de tokens), usamos las casas del match local
      // instantáneo que ya teníamos para que el usuario NUNCA vea un mensaje
      // vacío sin propiedades cuando claramente buscaba algo.
      if (aiMatchedHouses.length === 0 && instantMatches.length > 0) {
        aiMatchedHouses = instantMatches;
      }

      const replyText = rawText
        ? rawText
        : aiMatchedHouses.length > 0
          ? `¡Perfecto! Encontré estas opciones que se ajustan a lo que buscas. Revisa las fichas y si alguna te interesa, dale a "Háblame de esta" para que te dé todos los detalles, o escríbenos por WhatsApp al 829-853-0986 para una asesoría personalizada.`
          : 'Disculpa, no encontré propiedades que coincidan exactamente con tu búsqueda. ¿Podrías darme más detalles como la ciudad, el número de habitaciones o tu presupuesto? También puedes contactarnos por WhatsApp al 829-853-0986 para una atención directa.';

      const visitorIntent = res.result?.visitorIntent ?? null;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === instantMsgId
            ? {
                ...m,
                text: replyText,
                recommendation: rec,
                matchedHouses: aiMatchedHouses.length > 0 ? aiMatchedHouses : undefined,
                provider: res.result.provider,
                model: res.result.model,
                visitorIntent,
              }
            : m
        )
      );
      setHistory((prev) => [...prev, { role: 'model', text: replyText }]);

      // Cada recomendación con CTA cuenta una impresión (dedupe por mes en
      // conversion.ts). Es la base del CTR A/B: se miden variantes reales.
      if (visitorIntent && aiMatchedHouses.length > 0) {
        reportConversionEvent({
          houseId: (visitorIntent?.dominantHouseId ?? aiMatchedHouses[0]?.id) || null,
          eventType: 'CTA_IMPRESSION',
          variant: visitorIntent.ctaVariant,
          source: 'chat',
          ctx: {
            intent: visitorIntent.intentScore,
            readiness: visitorIntent.readiness,
            stage: visitorIntent.stage,
            nextBestAction: visitorIntent.nextBestAction,
          },
        });
      }
    } catch (error: any) {
      console.error('Chatbot AI error:', error);
      // Si la IA falla pero tenemos matches locales, mostrarlos con un mensaje
      // honesto. Si no hay matches, invitar a WhatsApp.
      const fallbackText = instantMatches.length > 0
        ? 'Tuve un inconveniente técnico con el análisis, pero encontré estas opciones que podrían interesarte. Si quieres más detalles, escríbenos por WhatsApp al 829-853-0986.'
        : 'Disculpa, tuve un problema técnico al procesar tu consulta. Por favor intenta de nuevo o contáctanos por WhatsApp al 829-853-0986 para atención inmediata.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === instantMsgId
            ? {
                ...m,
                text: fallbackText,
                matchedHouses: instantMatches.length > 0 ? instantMatches : undefined,
              }
            : m
        )
      );
    } finally {
      streamingMsgIdRef.current = null;
      setLoading(false);
    }
  };

  // Pregunta pre-cargada (botón "Preguntar a la IA" de una ficha): se envía
  // automáticamente una sola vez cuando el chat está abierto.
  const sentPendingRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !pendingQuestion) return;
    if (sentPendingRef.current === pendingQuestion || loading) return;
    sentPendingRef.current = pendingQuestion;
    handleSend(undefined, pendingQuestion);
    onPendingQuestionConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pendingQuestion, loading]);

  const showSuggestions = messages.length <= 2 && !loading;

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {!isOpen && (
        <>
          {/* Botón de acción directo a WhatsApp: siempre visible junto al
              asesor IA para contactar a un agente humano al instante. */}
          <a
            href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
              '¡Hola Inmobiliaria Durán! 👋 Quiero información sobre sus proyectos.'
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group mb-3 flex items-center justify-center w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1eb857] text-white shadow-2xl shadow-emerald-600/40 transition-all duration-300 hover:scale-110 cursor-pointer"
            aria-label="Contactar por WhatsApp"
            title="Escríbenos por WhatsApp"
          >
            <WhatsAppIcon className="w-7 h-7" />
          </a>
          <button
          onClick={() => setOpen(true)}
          className="group relative flex items-center gap-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-5 py-3.5 rounded-full shadow-2xl transition-all duration-300 hover:scale-105 border border-blue-400/30 cursor-pointer"
          aria-label="Abrir Asesor Inmobiliario IA"
        >
          {/* Punto de notificación estático: animate-ping aquí era un
              repintado perpetuo en TODA la página mientras el chat está
              cerrado (mata la fluidez del scroll). */}
          <span className="absolute -top-1 -right-1 flex h-3 w-3">
            <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500 ring-2 ring-blue-400/40"></span>
          </span>
          <Sparkles className="w-5 h-5 text-blue-100" />
          <span className="font-semibold text-sm tracking-wide">Asesor Durán</span>
          {chatLocked && (
            <span className="px-2 py-1 rounded-full bg-white/15 border border-white/30 text-[10px] font-mono font-bold text-blue-100 tabular-nums">
              {formatCountdown(remainingBlockMs)}
            </span>
          )}
        </button>
        </>
      )}

      {isOpen && (
        <div className="w-[90vw] sm:w-[420px] h-[600px] max-h-[85vh] bg-white/95 glass-static border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          {/* Header */}
          <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 px-5 py-4 border-b border-blue-500 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/90 border border-white/40 flex items-center justify-center overflow-hidden p-1">
                <DuranLogo className="h-8 w-auto" variant="dark" />
              </div>
              <div>
                <h3 className="font-display text-white font-bold text-sm flex items-center gap-2 tracking-wide">
                  Asesor Inmobiliario IA
                  <span className="text-[10px] bg-white/20 text-white px-2 py-0.5 rounded-full border border-white/30 font-mono">
                    Durán
                  </span>
                </h3>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="text-blue-100 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors"
              aria-label="Cerrar chat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.sender === 'bot' && (
                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/30 flex-shrink-0 flex items-center justify-center text-blue-600 mt-1">
                    <Bot className="w-4 h-4" />
                  </div>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-blue-600 text-white rounded-tr-none shadow-lg'
                      : 'bg-slate-100 text-slate-800 border border-slate-200 rounded-tl-none shadow-md'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text.replace(/\*\*/g, '').replace(/\*/g, '')}</p>

                  {msg.categoryChips && msg.categoryChips.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-200">
                      <span className="text-blue-700 font-bold block text-xs mb-2">
                        ¿Qué te interesa ver? Elige una categoría:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.categoryChips.map((chip) => (
                          <button
                            key={chip}
                            onClick={() =>
                              handleSend(undefined, `Quiero ver las obras de la categoría ${chip}.`)
                            }
                            className="px-3 py-1.5 rounded-lg bg-white border border-blue-200 text-blue-700 text-[11px] font-bold hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-all cursor-pointer"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.recommendation && (
                    <div className="mt-3 pt-3 border-t border-slate-200 space-y-2 text-xs">
                      {msg.recommendation.estimatedCostRange && (
                        <div className="flex justify-between items-center bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                          <span className="text-slate-500 font-medium">Inversión Estimada:</span>
                          <span className="text-[#0214a4] font-bold font-mono">
                            {msg.recommendation.estimatedCostRange}
                          </span>
                        </div>
                      )}
                      {msg.recommendation.estimatedTimeline && (
                        <div className="flex justify-between items-center bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                          <span className="text-slate-500 font-medium">Tiempo de Obra:</span>
                          <span className="text-emerald-600 font-bold font-mono">
                            {msg.recommendation.estimatedTimeline}
                          </span>
                        </div>
                      )}

                      {msg.recommendation.architecturalTips && msg.recommendation.architecturalTips.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <span className="text-slate-500 font-semibold block">Consejos del Arquitecto:</span>
                          <ul className="list-disc list-inside text-slate-700 space-y-0.5 pl-1">
                            {msg.recommendation.architecturalTips.map((tip, idx) => (
                              <li key={idx}>{tip}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {msg.recommendation.followUpQuestion && (
                        <button
                          onClick={() =>
                            handleSend(undefined, msg.recommendation?.followUpQuestion || '')
                          }
                          className="w-full mt-2 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          {msg.recommendation.followUpQuestion}
                        </button>
                      )}
                    </div>
                  )}

                  {msg.matchedHouses && msg.matchedHouses.length > 0 && (msg.recommendation || msg.text) && (
                    <div className="pt-2 space-y-2">
                      <span className="text-blue-700 font-bold block">Obras Recomendadas en Catálogo:</span>
                      <div className="space-y-2.5">
                        {msg.matchedHouses.map((house) => (
                          <div
                            key={house.id}
                            onClick={() => onOpenHouseDetail && onOpenHouseDetail(house)}
                            className="bg-white hover:bg-blue-50 p-2.5 rounded-xl border border-blue-200 hover:border-blue-500/50 cursor-pointer transition-all group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                                <img
                                  src={optimizeImageUrl(house.heroImage, 140, 70, 140)}
                                  alt={house.title}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute top-0.5 left-0.5 px-1 py-0.5 rounded bg-blue-600 text-white text-[8px] font-black font-mono">
                                  CÓD {house.code}
                                </span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <h4 className="text-slate-900 font-semibold text-xs truncate group-hover:text-blue-600 transition-colors">
                                  {house.title}
                                </h4>
                                <p className="text-slate-500 text-[11px] truncate">
                                  {house.style} • {house.locationZone}
                                </p>
                                <span className="text-[#0214a4] font-mono text-xs font-bold">
                                  {formatDisplayPrice(house)}
                                </span>
                              </div>
                              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                            </div>
                            <div className="grid grid-cols-4 gap-1.5 mt-2 pt-2 border-t border-slate-200 text-center">
                              <div className="bg-slate-100 rounded-lg py-1">
                                <span className="text-[9px] text-slate-500 block font-semibold">Superficie</span>
                                <span className="text-[11px] font-bold text-slate-800 font-mono">{house.totalAreaM2} m²</span>
                              </div>
                              <div className="bg-slate-100 rounded-lg py-1">
                                <span className="text-[9px] text-slate-500 block font-semibold">Dorms</span>
                                <span className="text-[11px] font-bold text-slate-800 font-mono">{house.bedrooms}</span>
                              </div>
                              <div className="bg-slate-100 rounded-lg py-1">
                                <span className="text-[9px] text-slate-500 block font-semibold">Baños</span>
                                <span className="text-[11px] font-bold text-slate-800 font-mono">{house.bathrooms}</span>
                              </div>
                              {house.buildTimeMonths > 0 && (
                                <div className="bg-slate-100 rounded-lg py-1">
                                  <span className="text-[9px] text-slate-500 block font-semibold">Obra</span>
                                  <span className="text-[11px] font-bold text-slate-800 font-mono">{house.buildTimeMonths}m</span>
                                </div>
                              )}
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSend(undefined, `Cuéntame más sobre "${house.title}" (Cód. ${house.code}). Quiero saber sus características, precio y por qué me convendría esta obra.`);
                              }}
                              className="w-full mt-2 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Háblame de esta propiedad
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Gráficos premium que ayudan a convencer */}
                      <button
                        onClick={() =>
                          setChartsOpenId(chartsOpenId === msg.id ? null : msg.id)
                        }
                        className="w-full mt-2 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-600/20 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        {chartsOpenId === msg.id ? 'Ocultar gráficos' : 'Ver gráficos comparativos'}
                      </button>
                      {chartsOpenId === msg.id && msg.matchedHouses && (
                        <div className="pt-1">
                          <MiniCharts houses={msg.matchedHouses} />
                        </div>
                      )}
                    </div>
                  )}

                  {renderConversionCta(msg)}

                  <span className="text-[10px] text-slate-400 mt-1 block text-right font-mono">
                    {msg.timestamp}
                  </span>
                </div>
                {msg.sender === 'user' && (
                  <div className="w-8 h-8 rounded-lg bg-blue-600 flex-shrink-0 flex items-center justify-center text-white mt-1 shadow-md">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}

            {showSuggestions && (
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSend(undefined, s)}
                    className="text-left text-[11px] bg-slate-100 border border-slate-200 text-slate-700 hover:border-blue-500/60 hover:text-blue-600 px-3 py-2 rounded-xl transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div className="flex gap-3 items-end">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#0214a4] to-indigo-600 shadow-lg shadow-blue-600/40 flex items-center justify-center text-white">
                  <Sparkles className="w-4 h-4 animate-pulse" />
                </div>
                <div className="bg-white px-4 py-3 rounded-2xl rounded-tl-none border border-blue-100/80 shadow-md flex items-center gap-2.5">
                  {/* Anillo giratorio en gradiente */}
                  <span className="relative flex h-4 w-4 items-center justify-center">
                    <span className="absolute inset-0 rounded-full border-[1.5px] border-blue-100" />
                    <span className="absolute inset-0 rounded-full border-[1.5px] border-transparent border-t-[#0214a4] border-r-indigo-400 animate-spin" />
                    <span className="w-1 h-1 rounded-full bg-[#0214a4] animate-pulse" />
                  </span>
                  <span className="text-slate-600 text-xs font-medium">
                    Analizando y afinando tu recomendación
                  </span>
                  {/* Puntos de escritura animados */}
                  <span className="flex items-center gap-0.5">
                    <span className="w-1 h-1 rounded-full bg-[#0214a4] animate-bounce" />
                    <span className="w-1 h-1 rounded-full bg-blue-500 animate-bounce [animation-delay:120ms]" />
                    <span className="w-1 h-1 rounded-full bg-indigo-500 animate-bounce [animation-delay:240ms]" />
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Footer */}
          <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2">
            {chatLocked && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
                <div className="flex items-center gap-2 text-red-700">
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">
                    Llegaste al límite de {MAX_USER_MESSAGES} mensajes del Asesor Durán
                  </span>
                </div>
                <button
                  onClick={openWhatsAppAdvisory}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  Hablar por WhatsApp ahora (829-853-0986)
                </button>
                <div className="flex items-center justify-center gap-2 bg-white rounded-lg border border-red-200 px-3 py-2">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Se desbloquea en</span>
                  <span className="font-mono font-black text-red-600 text-sm tabular-nums">
                    {formatCountdown(remainingBlockMs)}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 text-center">
                  El contador se reinicia en este navegador cada 24 horas.
                </p>
              </div>
            )}

            {!chatLocked && hasAdvisoryButton && (
              <button
                onClick={openWhatsAppAdvisory}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/30 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Seguir Asesoría con un Agente Humano
              </button>
            )}

            <form
              onSubmit={handleSend}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={chatLocked}
                placeholder={
                  chatLocked
                    ? 'Chat bloqueado por 24h, contáctanos por WhatsApp'
                    : 'Ej: Busco casa moderna de 3 dormitorios en Moca...'
                }
                className="flex-1 bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 transition-colors disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={loading || !input.trim() || chatLocked}
                className="bg-gradient-to-br from-[#0214a4] via-blue-600 to-indigo-600 hover:from-blue-600 hover:to-indigo-500 disabled:opacity-50 disabled:hover:from-[#0214a4] disabled:hover:via-blue-600 disabled:hover:to-indigo-600 text-white p-2.5 rounded-xl transition-all shadow-lg shadow-blue-600/30 flex items-center justify-center cursor-pointer"
                aria-label="Enviar mensaje"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            {CHAT_LIMIT_ENABLED && (
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10px] text-slate-500 font-mono">
                  Mensajes usados: {Math.min(userMessageCount, MAX_USER_MESSAGES)}/{MAX_USER_MESSAGES}
                </span>
                {chatLocked && (
                  <span className="text-[10px] text-emerald-600 font-semibold">
                    Chat bloqueado por 24h, asesor humano disponible
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
