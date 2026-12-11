import { useCallback, useRef, useState } from 'react';

/**
 * Consume un endpoint de IA que responde por Server-Sent Events (SSE):
 *
 *   data: {"type":"delta","text":"..."}
 *   data: {"type":"result","data":{...}}
 *   data: {"type":"done"}
 *   data: {"type":"error","message":"..."}
 *
 * Expone `raw` (JSON crudo acumulado) para render en vivo, `result` (payload
 * estructurado final), `isStreaming` y `error`. Se usa en el Asesor Durán y en
 * el comparador.
 */

export interface StreamStartResult<T> {
  ok: boolean;
  result: T | null;
  error: string | null;
}

type SSEState<T> = {
  isStreaming: boolean;
  /** Texto crudo acumulado de los deltas (JSON en construcción). */
  raw: string;
  /** Payload estructurado del evento `result`. */
  result: T | null;
  error: string | null;
  /** Dispara la llamada; resuelve con el resultado final estructurado. */
  start: (body: unknown) => Promise<StreamStartResult<T>>;
  stop: () => void;
  reset: () => void;
};

export function useAIStream<T = any>(endpoint: string): SSEState<T> {
  const [isStreaming, setIsStreaming] = useState(false);
  const [raw, setRaw] = useState('');
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setRaw('');
    setResult(null);
    setError(null);
    setIsStreaming(false);
  }, []);

  const start = useCallback(
    async (body: unknown): Promise<StreamStartResult<T>> => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setIsStreaming(true);
      setRaw('');
      setResult(null);
      setError(null);

      let finalResult: T | null = null;
      let finalError: string | null = null;

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });

        if (!res.ok || !res.body) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d?.message || d?.error || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';

        // eslint-disable-next-line no-labels
        outer: while (true) {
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
            let ev: any;
            try {
              ev = JSON.parse(payload);
            } catch {
              continue;
            }
            if (!ev || typeof ev !== 'object' || !ev.type) continue;
            if (ev.type === 'delta') {
              setRaw((prev) => prev + (ev.text || ''));
            } else if (ev.type === 'result') {
              finalResult = ev.data as T;
              setResult(ev.data as T);
            } else if (ev.type === 'error') {
              finalError = ev.message || 'Error al procesar la IA.';
              setError(finalError);
              // eslint-disable-next-line no-labels
              break outer;
            } else if (ev.type === 'done') {
              // eslint-disable-next-line no-labels
              break outer;
            }
          }
        }
      } catch (e: any) {
        if (e && e.name !== 'AbortError') {
          finalError = e?.message || 'Error de red al conectar con la IA.';
          setError(finalError);
        }
      } finally {
        setIsStreaming(false);
      }

      return { ok: !finalError, result: finalResult, error: finalError };
    },
    [endpoint]
  );

  return { isStreaming, raw, result, error, start, stop, reset };
}

/**
 * Extrae el valor (creciente) de un campo string dentro de un JSON que se está
 * construyendo por streaming. Sirve para ir mostrando en vivo el texto
 * conversacional (aiAnalysis / overview) mientras llegan los deltas.
 */
export function extractStreamField(raw: string, field: string): string {
  if (!raw) return '';
  const re = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`);
  const m = raw.match(re);
  if (!m) return '';
  return m[1]
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\t/g, '\t');
}

/** Da formato compacto a números grandes (1234567 -> "1.2M"). */
export function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(Math.round(value));
}
