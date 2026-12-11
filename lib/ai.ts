/**
 * Proveedores de IA (Gemini principal + OpenRouter de respaldo) usando SOLO
 * fetch nativo. Sin @google/genai ni otras dependencias ESM-only: ese SDK era
 * la causa de FUNCTION_INVOCATION_FAILED en los cold starts de Vercel
 * (paquete ESM-only que el runtime no lograba cargar a tiempo).
 *
 * REQUISITO EN VERCEL: configurar GEMINI_API_KEY (y opcionalmente
 * OPENROUTER_API_KEY) en Settings > Environment Variables y redesplegar.
 * El archivo .env local NUNCA se sube a Vercel automáticamente.
 */

// Claves hardcodeadas eliminadas a propósito: estaban expuestas en el repo
// (riesgo de seguridad) y además ya no eran válidas. Usa variables de entorno.
export const OPENROUTER_API_KEY_FALLBACK = '';
export const GEMINI_API_KEY_FALLBACK = '';

export const SUPABASE_URL_FALLBACK = 'https://jmrdowxvqpqlotxjabtk.supabase.co';
export const SUPABASE_ANON_KEY_FALLBACK =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImptcmRvd3h2cXBxbG90eGphYnRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwODM3NTEsImV4cCI6MjEwMDY1OTc1MX0.kqHCDHfW1PE5-72dB0QTSwqyJbLRXHuYeHK_8rPHJM4';

// Modelo PRINCIPAL: Gemini (Google AI). Modelos activos de ultra-baja latencia (2.5 flash-lite / 2.5 flash / 2.0 flash).
export const GEMINI_DEFAULT_MODEL =
  process.env.GEMINI_MODEL || 'models/gemini-3-flash-preview';
// Respaldos de Gemini si el primero no está disponible o falla por cuota.
export const GEMINI_MODEL_FALLBACKS: string[] = [
  'models/gemini-3.5-flash',
  'models/gemini-3.5-flash-lite', // Nuevo respaldo principal
  'models/gemini-2.5-flash',
  'models/gemini-2.0-flash',
  'models/gemini-2.0-flash-lite',
];

// Modelo de RESPALDO: OpenRouter (gratis y rápido).
export const OPENROUTER_DEFAULT_MODEL =
  process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
export const OPENROUTER_MODEL_FALLBACKS: string[] = [
  'google/gemma-2-9b-it:free',
  'qwen/qwen-2.5-72b-instruct:free',
  'meta-llama/llama-3.1-8b-instruct:free',
  'mistralai/mistral-7b-instruct:free',
];

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';

// Timeout por llamada a la IA (ms): si un proveedor no responde a tiempo,
// pasamos al siguiente. Evita que el chatbot se quede colgado minutos.
const AI_FETCH_TIMEOUT_MS = 25_000;

/** fetch con AbortSignal.timeout — si la API tarda más, se corta y se reintenta con otro modelo. */
function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = AI_FETCH_TIMEOUT_MS): Promise<Response> {
  // AbortSignal.timeout está disponible en Node ≥18 y Vercel Edge Runtime.
  const signal = AbortSignal.timeout(timeoutMs);
  return fetch(url, { ...init, signal });
}

/** Los modelos 2.5 tienen "thinking" implícito que añade latencia; lo apagamos. */
function shouldDisableThinking(model: string): boolean {
  // Solo desactivar 'thinking' en modelos de la serie 2.5 para reducir latencia.
  return /gemini-2\.5/i.test(model);
}

export interface GenParams {
  systemInstruction: string;
  userMessage: string;
  history?: Array<{ role: string; text: string }>;
  maxOutputTokens?: number;
  temperature?: number;
  geminiSchema?: any;
}

export interface GenResult {
  text: string;
  provider: 'openrouter' | 'gemini';
  model: string;
}

/** Eventos emitidos por el generador de streaming (SSE desde los endpoints). */
export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; provider: 'openrouter' | 'gemini'; model: string };

function unique(values: string[]): string[] {
  return values.filter((v, i, arr) => !!v && arr.indexOf(v) === i);
}

function getOpenRouterKey(): string {
  return (
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENROUTER_API_KEY_2 ||
    OPENROUTER_API_KEY_FALLBACK
  );
}

function getGeminiKey(): string {
  return process.env.GEMINI_API_KEY || GEMINI_API_KEY_FALLBACK;
}

/** Segunda API de Gemini (opcional): reparte la cuota gratuita diaria. */
function getGeminiKey2(): string {
  return process.env.GEMINI_API_KEY_2 || '';
}

function normalizeGeminiModel(model: string): string {
  return `models/${String(model).replace(/^models\//, '')}`;
}

function buildMessages(params: GenParams): any[] {
  const messages: any[] = [{ role: 'system', content: params.systemInstruction }];
  if (Array.isArray(params.history)) {
    for (const turn of params.history.slice(-10)) {
      if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
      messages.push({
        role: turn.role === 'model' || turn.role === 'assistant' ? 'assistant' : 'user',
        content: String(turn.text),
      });
    }
  }
  messages.push({ role: 'user', content: params.userMessage });
  return messages;
}

function isRetriableModelError(err: any): boolean {
  const status = err?.status || err?.statusCode;
  const msg = String(err?.message || err || '');
  return (
    status === 404 ||
    status === 429 ||
    status === 400 ||
    status === 503 ||
    msg.includes('no longer available') ||
    msg.includes('is not found') ||
    msg.includes('not found') ||
    msg.includes('does not exist') ||
    msg.includes('does not support') ||
    msg.includes('No endpoints') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('high demand') ||
    msg.includes('RESOURCE_EXHAUSTED')
  );
}

/* ============================== GEMINI (REST) ============================= */

async function callGeminiModel(
  model: string,
  params: GenParams,
  apiKey: string
): Promise<{ text: string; model: string }> {
  if (!apiKey) {
    const err: any = new Error(
      'Falta GEMINI_API_KEY: configúrala en Vercel (Settings > Environment Variables) y redespliega.'
    );
    err.status = 401;
    throw err;
  }

  const contents: any[] = (Array.isArray(params.history) ? params.history.slice(-10) : [])
    .filter((turn: any) => turn && typeof turn.text === 'string' && turn.text.trim())
    .map((turn: any) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(turn.text) }],
    }));
  contents.push({ role: 'user', parts: [{ text: params.userMessage }] });

  let lastError: any = null;
  for (const candidate of unique([model, ...GEMINI_MODEL_FALLBACKS])) {
    const url = `${GEMINI_API_BASE}/${normalizeGeminiModel(candidate)}:generateContent`;
    try {
      const response = await fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemInstruction }] },
          contents,
          generationConfig: {
            temperature: params.temperature ?? 0.6,
            maxOutputTokens: params.maxOutputTokens ?? 900,
            responseMimeType: 'application/json',
            ...(params.geminiSchema ? { responseSchema: params.geminiSchema } : {}),
          },
        }),
      });

      const data: any = await response.json().catch(() => ({}));

      if (!response.ok) {
        const status = response.status;
        const errMsg = data?.error?.message || response.statusText || `HTTP ${status}`;
        const err: any = new Error(`Gemini ${status}: ${errMsg}`);
        err.status = status;
        if (isRetriableModelError(err) && candidate !== GEMINI_MODEL_FALLBACKS[GEMINI_MODEL_FALLBACKS.length - 1]) {
          console.warn(`[DURAN] Gemini modelo ${candidate} falló (${status}); probando el siguiente.`);
          lastError = err;
          continue;
        }
        throw err;
      }

      const blocked = data?.promptFeedback?.blockReason;
      if (blocked) {
        throw new Error(`Gemini bloqueó la solicitud (${blocked}).`);
      }

      const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p?.text || '').join('').trim();
      if (!text) {
        throw new Error(`Gemini (${candidate}): respuesta vacía`);
      }
      return { text, model: candidate };
    } catch (err: any) {
      lastError = err;
      // Errores de red (fetch lanzando) también son reintentables con el
      // siguiente modelo; los que ya tienen status siguen la lógica de arriba.
      if (!err?.status && candidate !== GEMINI_MODEL_FALLBACKS[GEMINI_MODEL_FALLBACKS.length - 1]) {
        continue;
      }
      if (err?.status && isRetriableModelError(err) && candidate !== GEMINI_MODEL_FALLBACKS[GEMINI_MODEL_FALLBACKS.length - 1]) {
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('Gemini: no se pudo completar la solicitud.');
}

async function generateWithGemini(params: GenParams, apiKey: string): Promise<{ text: string; model: string }> {
  const requested = process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  return callGeminiModel(normalizeGeminiModel(requested), params, apiKey);
}

/* ============================ OPENROUTER (REST) =========================== */

async function generateWithOpenRouter(params: GenParams): Promise<{ text: string; model: string }> {
  const requested = process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL;
  const candidates = unique([requested, ...OPENROUTER_MODEL_FALLBACKS]);

  const apiKey = getOpenRouterKey();
  if (!apiKey) {
    const err: any = new Error(
      'Falta OPENROUTER_API_KEY: configúrala en Vercel (Settings > Environment Variables) y redespliega.'
    );
    err.status = 401;
    throw err;
  }

  const referer = process.env.APP_URL || 'https://durran-inmobiliaria.vercel.app';

  let lastError: any = null;
  for (const model of candidates) {
    try {
      const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': referer,
          'X-Title': 'Inmobiliaria DURAN',
        },
        body: JSON.stringify({
          model,
          messages: buildMessages(params),
          max_tokens: params.maxOutputTokens ?? 900,
          temperature: params.temperature ?? 0.6,
          response_format: { type: 'json_object' },
        }),
      });

      const data: any = await response.json().catch(() => ({}));

      if (!response.ok) {
        const status = response.status;
        const errMsg = data?.error?.message || response.statusText || `HTTP ${status}`;
        const err: any = new Error(`OpenRouter ${status}: ${errMsg}`);
        err.status = status;
        if (isRetriableModelError(err) && model !== candidates[candidates.length - 1]) {
          console.warn(`[DURAN] OpenRouter modelo ${model} no disponible (${status}); probando el siguiente.`);
          lastError = err;
          continue;
        }
        throw err;
      }

      const text: string | undefined = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error(`OpenRouter (${model}): respuesta vacía`);
      }
      return { text, model };
    } catch (err: any) {
      lastError = err;
      if ((err?.status === 404 || (err?.message || '').includes('does not exist')) && model !== candidates[candidates.length - 1]) {
        continue;
      }
    }
  }
  throw lastError || new Error('OpenRouter: no se pudo completar la solicitud.');
}

/* ============================ STREAMING (SSE) ============================= */

/**
 * Variante en STREAMING de Gemini (REST + alt=sse): emite los tokens de forma
 * incremental. Misma lógica de reintento entre modelos que la versión normal.
 */
async function* generateWithGeminiStream(
  params: GenParams,
  apiKey: string
): AsyncGenerator<StreamEvent, void, unknown> {
  if (!apiKey) {
    const err: any = new Error(
      'Falta la clave de Gemini: configúrala en Vercel (Settings > Environment Variables) y redespliega.'
    );
    err.status = 401;
    throw err;
  }

  const contents: any[] = (Array.isArray(params.history) ? params.history.slice(-10) : [])
    .filter((turn: any) => turn && typeof turn.text === 'string' && turn.text.trim())
    .map((turn: any) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(turn.text) }],
    }));
  contents.push({ role: 'user', parts: [{ text: params.userMessage }] });

  const requested = process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const candidates = unique([normalizeGeminiModel(requested), ...GEMINI_MODEL_FALLBACKS]);
  let lastError: any = null;

  for (const candidate of candidates) {
    const url = `${GEMINI_API_BASE}/${normalizeGeminiModel(candidate)}:streamGenerateContent?alt=sse`;
    try {
      const response = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemInstruction }] },
          contents,
          generationConfig: {
            temperature: params.temperature ?? 0.6,
            maxOutputTokens: params.maxOutputTokens ?? 900,
            responseMimeType: 'application/json',
            ...(params.geminiSchema ? { responseSchema: params.geminiSchema } : {}),
          },
        }),
      });

      if (!response.ok) {
        const data: any = await response.json().catch(() => ({}));
        const err: any = new Error(`Gemini ${response.status}: ${data?.error?.message || response.statusText}`);
        err.status = response.status;
        if (isRetriableModelError(err) && candidate !== candidates[candidates.length - 1]) {
          lastError = err;
          continue;
        }
        throw err;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Gemini: sin cuerpo de streaming');
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).replace(/\r$/, '');
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          let chunk: any;
          try { chunk = JSON.parse(payload); } catch { continue; }
          const parts: any[] = chunk?.candidates?.[0]?.content?.parts || [];
          const t = parts.map((p: any) => p?.text || '').join('');
          if (t) yield { type: 'delta', text: t };
        }
      }
      yield { type: 'done', provider: 'gemini', model: candidate };
      return;
    } catch (err: any) {
      lastError = err;
      const retriable = err?.status ? isRetriableModelError(err) : true;
      if (retriable && candidate !== candidates[candidates.length - 1]) continue;
      throw lastError;
    }
  }
  throw lastError || new Error('Gemini: no se pudo completar la solicitud en streaming.');
}

/**
 * Variante en STREAMING de OpenRouter (chat/completions + stream:true).
 */
async function* generateWithOpenRouterStream(
  params: GenParams
): AsyncGenerator<StreamEvent, void, unknown> {
  const apiKey = getOpenRouterKey();
  if (!apiKey) {
    const err: any = new Error(
      'Falta OPENROUTER_API_KEY: configúrala en Vercel (Settings > Environment Variables) y redespliega.'
    );
    err.status = 401;
    throw err;
  }
  const referer = process.env.APP_URL || 'https://durran-inmobiliaria.vercel.app';
  const requested = process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL;
  const candidates = unique([requested, ...OPENROUTER_MODEL_FALLBACKS]);
  let lastError: any = null;

  for (const model of candidates) {
    try {
      const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': referer,
          'X-Title': 'Inmobiliaria DURAN',
        },
        body: JSON.stringify({
          model,
          messages: buildMessages(params),
          max_tokens: params.maxOutputTokens ?? 900,
          temperature: params.temperature ?? 0.6,
          response_format: { type: 'json_object' },
          stream: true,
        }),
      });

      if (!response.ok) {
        const data: any = await response.json().catch(() => ({}));
        const err: any = new Error(`OpenRouter ${response.status}: ${data?.error?.message || response.statusText}`);
        err.status = response.status;
        if (isRetriableModelError(err) && model !== candidates[candidates.length - 1]) {
          lastError = err;
          continue;
        }
        throw err;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('OpenRouter: sin cuerpo de streaming');
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).replace(/\r$/, '');
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let chunk: any;
          try { chunk = JSON.parse(payload); } catch { continue; }
          const delta = chunk?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta) yield { type: 'delta', text: delta };
        }
      }
      yield { type: 'done', provider: 'openrouter', model };
      return;
    } catch (err: any) {
      lastError = err;
      if (
        (err?.status === 404 || (err?.message || '').includes('does not exist')) &&
        model !== candidates[candidates.length - 1]
      ) {
        continue;
      }
      throw lastError;
    }
  }
  throw lastError || new Error('OpenRouter: no se pudo completar la solicitud en streaming.');
}

/**
 * Genera UNA respuesta de IA en streaming respetando la distribución de carga:
 * arranca en el proveedor "lead" (alterna Gemini₁ · Gemini₂ · OpenRouter) y si
 * ese falla o agota cuota diaria, el siguiente responde NUNCA se corta la charla.
 * Emite eventos SSE (deltas + done).
 */
export async function* generateWithAIStream(
  params: GenParams
): AsyncGenerator<StreamEvent> {
  const order = providerOrder();
  let lastError: any = null;
  for (const provider of order) {
    try {
      if (provider === 'openrouter') {
        yield* shieldedStream(generateWithOpenRouterStream(params));
      } else {
        yield* shieldedStream(generateWithGeminiStream(params, geminiKeyFor(provider)));
      }
      return;
    } catch (err: any) {
      if (err?.emitted) throw err; // ya salió texto parcial: no duplicar
      lastError = err;
      console.warn(`[DURAN] ${PROVIDER_LABELS[provider]} stream falló; usando el siguiente proveedor:`, err?.message);
    }
  }
  throw lastError || new Error('Todas las APIs de IA fallaron.');
}

/**
 * Escribe una respuesta Server-Sent Events (SSE) a `res` a partir del
 * generador de streaming, acumula los deltas y al terminar envía un evento
 * `result` con el payload estructurado (lo construye `buildResult`).
 * Compatible con los handlers de Vercel (api/*) y con Express (server.ts).
 */
export async function streamAIAsSSE(
  res: any,
  params: GenParams,
  buildResult: (text: string, provider: string, model: string) => any
): Promise<void> {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (obj: any) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  let full = '';
  let provider = '';
  let model = '';
  try {
    for await (const ev of generateWithAIStream(params)) {
      if (ev.type === 'delta') {
        full += ev.text;
        send({ type: 'delta', text: ev.text });
      } else if (ev.type === 'done') {
        provider = ev.provider;
        model = ev.model;
      }
    }
    send({ type: 'result', data: buildResult(full, provider, model) });
    send({ type: 'done' });
    res.end();
  } catch (e: any) {
    console.error('[DURAN] Stream error:', e?.message);
    try {
      send({ type: 'error', message: e?.message || 'Error al procesar la solicitud con IA.' });
      res.end();
    } catch {
      /* res ya cerrado */
    }
  }
}

/* =============================== ORQUESTADOR ============================== */

/**
 * Distribución de carga entre las APIs de IA para que NO se agote rápido el
 * cupo gratuito diario de una sola (Gemini₁ · Gemini₂ · OpenRouter).
 *
 * - Solo se usan las APIs que tienen llave configurada (comportamiento previo intacto).
 * - Round-robin: cada llamada alterna el proveedor "lead"; si el lead falla o agota
 *   cuota, el siguiente de la lista responde, así NUNCA se corta la respuesta.
 * - Ambos Gemini usan SIEMPRE el modelo flash-lite-preview (GEMINI_MODEL).
 */
type AiProvider = 'gemini1' | 'gemini2' | 'openrouter';

const PROVIDER_LABELS: Record<AiProvider, string> = {
  gemini1: 'Gemini (API 1)',
  gemini2: 'Gemini (API 2)',
  openrouter: 'OpenRouter',
};

function hasProvider(p: AiProvider): boolean {
  if (p === 'gemini1') return !!getGeminiKey();
  if (p === 'gemini2') return !!getGeminiKey2();
  return !!getOpenRouterKey();
}

function providersAvailable(): AiProvider[] {
  return (['gemini1', 'gemini2', 'openrouter'] as AiProvider[]).filter(hasProvider);
}

let aiBalanceCount = 0;
function pickLeadProvider(): AiProvider {
  const available = providersAvailable();
  if (available.length === 0) return 'gemini1'; // provocará error claro de configuración
  return available[aiBalanceCount++ % available.length];
}

/** Orden de intento: el lead primero y el resto como respaldo. */
function providerOrder(): AiProvider[] {
  const lead = pickLeadProvider();
  return [lead, ...providersAvailable().filter((p) => p !== lead)];
}

/** Clave Gemini según el proveedor (gemini2 → segunda API). */
function geminiKeyFor(p: AiProvider): string {
  return p === 'gemini2' ? getGeminiKey2() : getGeminiKey();
}

/**
 * Envuelve un generador de streaming y marca el error si YA emitió texto; así el
 * orquestador NO reintenta con otro proveedor (evita texto duplicado al chat).
 */
async function* shieldedStream(
  gen: AsyncGenerator<StreamEvent>
): AsyncGenerator<StreamEvent> {
  let emitted = false;
  try {
    for (;;) {
      const { value, done } = await gen.next();
      if (done) return;
      if (value.type === 'delta' && value.text) emitted = true;
      yield value;
    }
  } catch (err: any) {
    if (emitted) err.emitted = true;
    throw err;
  }
}

/**
 * Genera UNA respuesta de IA (no-stream) respetando la distribución de carga:
 * arranca en el proveedor "lead" y si ese falla o agota cuota, el siguiente
 * responde; solo lanza si TODAS las APIs fallan.
 */
export async function generateWithAI(params: GenParams): Promise<GenResult> {
  const order = providerOrder();
  let lastError: any = null;
  for (const provider of order) {
    try {
      const result =
        provider === 'openrouter'
          ? await generateWithOpenRouter(params)
          : await generateWithGemini(params, geminiKeyFor(provider));
      return {
        ...result,
        provider: provider === 'openrouter' ? 'openrouter' : 'gemini',
      };
    } catch (err: any) {
      lastError = err;
      console.warn(`[DURAN] ${PROVIDER_LABELS[provider]} falló; usando el siguiente proveedor:`, err?.message);
    }
  }
  throw lastError || new Error('Todas las APIs de IA fallaron.');
}

// Extrae el JSON de una respuesta de texto (tolera bloques de código, ruido y JSON truncado)
export function extractJson(text: string): any {
  if (!text) return null;
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1) return null;
  // Intentar parsear el JSON completo
  if (end > start) {
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      // JSON incompleto o malformado — intentar recuperar campos clave
    }
  }
  // FALLBACK: JSON truncado (la IA se quedó sin tokens). Intentamos extraer
  // al menos el campo aiAnalysis y matchedHouseIds usando regex.
  const result: any = {};
  const analysisMatch = t.match(/"aiAnalysis"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (analysisMatch) {
    result.aiAnalysis = analysisMatch[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  const idsMatch = t.match(/"matchedHouseIds"\s*:\s*\[([\s\S]*?)]/);
  if (idsMatch) {
    try {
      result.matchedHouseIds = JSON.parse(`[${idsMatch[1]}]`);
    } catch {
      // extraer IDs individuales con regex
      const ids = idsMatch[1].match(/"([^"]+)"/g);
      if (ids) result.matchedHouseIds = ids.map((s: string) => s.replace(/"/g, ''));
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}
