import { getSupabaseClient } from './supabase';
import { getVisitorId, currentMonthKey } from './interest';

/**
 * conversion.ts — Atribución + A/B del motor de conversión (FASE C/E/F/G).
 *
 * Registra cada paso del embudo en la tabla `conversion_events` (append-only,
 * anon key, fire-and-forget). No asumimos que un WhatsApp equivale a una
 * visita: solo registramos "qué pasó", y el score/estadísticas los calcula
 * `lib/intent.ts` en el servidor.
 *
 * Embudo: CTA_IMPRESSION → CTA_CLICK → WHATSAPP_CONTACT → QUOTE_REQUEST →
 *         VISIT_REQUEST → (VISIT_SCHEDULED / VISIT_COMPLETED, por el asesor)
 *         + EMAIL_RETURN (regreso por utm de un correo).
 *
 * El CTA es DETERMINISTA: la variante la elige el servidor (Fase D) y aquí
 * solo se renderiza/reporta. Nunca se inventa urgencia ni disponibilidad.
 */

export type ConversionEventType =
  | 'CTA_IMPRESSION'
  | 'CTA_CLICK'
  | 'WHATSAPP_CONTACT'
  | 'QUOTE_REQUEST'
  | 'VISIT_REQUEST'
  | 'EMAIL_RETURN';

export type ConversionSource =
  | 'chat'
  | 'compare'
  | 'email'
  | 'calculator'
  | 'modal'
  | 'hero';

export interface ConversionEventInput {
  houseId?: string | null;
  eventType: ConversionEventType;
  /** Variante A/B elegida en el servidor (PERSONALIZED|QUOTE_FIRST|VISIT_FIRST|URGENCY|AVAILABILITY). */
  variant?: string | null;
  source?: ConversionSource;
  /** Contexto de atribución: intent, engagement, dwell, next_best_action, budget… */
  ctx?: Record<string, unknown>;
  /** Convicción auto-reportada por la IA en ese turno (0-1). Alimenta el
   *  medidor "Tasa de objetivo" del admin. Opcional: null si no aplica. */
  conviction?: number | null;
}

/** Número de WhatsApp para wa.me (sin '+'). TODO centralizar con el chat/emails. */
export const WHATSAPP_NUMBER = '18298530986';

/* ── Dedupe de impresiones por (lead, variante, día) en localStorage ───── */
const LS_IMPRESSION_KEY = 'duran_cta_impressions_v1';

function isImpressionSeen(key: string): boolean {
  try {
    const raw = localStorage.getItem(LS_IMPRESSION_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    return map[key] === currentMonthKey();
  } catch {
    return false;
  }
}

function markImpressionSeen(key: string) {
  try {
    const raw = localStorage.getItem(LS_IMPRESSION_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[key] = currentMonthKey();
    localStorage.setItem(LS_IMPRESSION_KEY, JSON.stringify(map));
  } catch {
    /* localStorage no disponible: se reporta igual */
  }
}

/**
 * Inserta un evento de conversión (fire-and-forget). Los CTA_IMPRESSION de
 * la misma casa+variante se registran UNA vez por mes para no ensuciar el CTR.
 */
export function reportConversionEvent(input: ConversionEventInput): void {
  const { houseId, eventType, variant = null, source = 'chat', ctx = {}, conviction = null } = input;
  try {
    const visitor = getVisitorId();
    const month = currentMonthKey();
    const hId = houseId || null;
    const leadId = `${visitor}:${hId ?? 'unknown'}`;
    const conv =
      typeof conviction === 'number' && Number.isFinite(conviction)
        ? Math.max(0, Math.min(1, conviction))
        : null;

    // Una impresión por (casa, variante, mes): suficiente para medir CTR.
    if (eventType === 'CTA_IMPRESSION') {
      const impKey = `${leadId}::${variant ?? 'none'}`;
      if (isImpressionSeen(impKey)) return;
      markImpressionSeen(impKey);
    }

    const client = getSupabaseClient();
    if (!client) return;
    // El builder .insert() es un Thenable (no una Promise real): lo envolvemos
    // en Promise.resolve para poder encadenar .catch sin error de tipos.
    void Promise.resolve(
      client.from('conversion_events').insert({
        lead_id: leadId,
        visitor_id: visitor,
        house_id: hId,
        event_type: eventType,
        cta_variant: variant,
        source,
        month,
        ctx,
        conviction: conv,
      })
    )
      .then(() => {})
      .catch(() => {});
  } catch {
    /* nunca debe romper la UI */
  }
}

/** Forma canónica del envío que abre el chat de WhatsApp (el usuario no escribe nada). */
export function buildWaMe(opts: {
  house?: { title?: string; priceText?: string } | null;
  name?: string;
  unit?: string; // tipología multi-unit (opcional)
  budget?: string;
  action: 'quote' | 'visit' | 'combined' | 'budget';
}): string {
  const lines: string[] = ['¡Hola Inmobiliaria Durán! 👋'];
  if (opts.name) lines.push(`Soy *${opts.name}*.`);
  if (opts.house?.title) {
    const price = opts.house.priceText ? ` (${opts.house.priceText})` : '';
    lines.push(`Me interesa *${opts.house.title}*${price}.`);
  }
  if (opts.unit) lines.push(`Elegí la unidad de tipo *${opts.unit}*.`);
  if (opts.budget) lines.push(`Mi presupuesto es ${opts.budget}.`);

  if (opts.action === 'quote' || opts.action === 'combined') {
    lines.push('Quiero *solicitar una cotización* de esta obra.');
  }
  if (opts.action === 'visit' || opts.action === 'combined') {
    lines.push('Quiero *agendar una visita*, preferiblemente *presencial*. ¿Cuándo sería posible?');
  }
  if (opts.action === 'budget') {
    lines.push('Quiero ver opciones dentro de mi presupuesto y *agendar una visita presencial*.');
  }

  const text = encodeURIComponent(lines.join('\n'));
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${text}`;
}

/**
 * Atribución de correo → web. Se llama UNA vez al cargar el catálogo. Si la
 * ficha viene de un email (`?utm_source=email...`), registra `EMAIL_RETURN`
 * una vez por día (señal +3 de retorno y visibilidad del canal para el asesor).
 */
export function handleEmailReturnAtLoad(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('utm_source') !== 'email') return;
    const campaign = params.get('utm_campaign') || 'digest';
    const houseId = params.get('utm_house');
    const visitor = getVisitorId();
    const day = new Date().toISOString().slice(0, 10);
    const key = `duran_email_return:${visitor}:${day}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    reportConversionEvent({
      houseId,
      eventType: 'EMAIL_RETURN',
      source: 'email',
      ctx: { campaign, via: 'manual' },
    });
  } catch {
    /* sin window/localStorage (SSR no aplica aquí): se ignora */
  }
}