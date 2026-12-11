import { supabase } from './supabase';

/**
 * Cliente del panel de Mantenimiento (/api/admin-storage y /api/admin-prune).
 * Reflexionan 1:1 la respuesta del servidor. Solo admin (JWT Bearer).
 */

export interface StorageTab {
  name: string;
  bytes: number;
}

export interface StorageBucket {
  name: string;
  bytes: number;
  files: number;
}

export interface StorageUsage {
  dbBytes: number;
  dbHuman: string;
  pct: number; // % del plan (500 MB) usado
  bytesRemaining: number;
  tabs: StorageTab[];
  buckets: StorageBucket[];
}

export interface PruneEstimate {
  dryRun: boolean;
  keepMonths: number;
  cutoff: string;
  interestRows: number;
  searchDel: number;
  conversionDel: number;
  sessionsDel: number;
  predPesoMuerto: number;
  rowsFreed: number;
  approxBytes: number | undefined;
  estimadoMb: string | undefined;
}

export interface RecentPrune {
  ranAt: string;
  dryRun: boolean;
  keepMonths: number;
  motivo: string | null;
  tally: any;
}

export interface StoragePayload {
  usage: StorageUsage;
  estimate: PruneEstimate | null;
  recent: RecentPrune[];
}

async function get<T>(path: string): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('No autorizado. Vuelve a iniciar sesión.');
  const res = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error || 'Error al consultar el estado.');
  }
  return json as T;
}

async function post<T>(path: string, payload: any): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('No autorizado. Vuelve a iniciar sesión.');
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error || 'Error en la operación.');
  }
  return json as T;
}

export async function fetchStorage(): Promise<StoragePayload> {
  return get<StoragePayload>('/api/admin-storage');
}

export async function runPrune(opts: {
  dryRun: boolean;
  keepMonths?: number;
  confirm?: string;
}): Promise<{ result: PruneEstimate; usage: StorageUsage | null; actor: string | null }> {
  return post('/api/admin-prune', {
    dry_run: opts.dryRun,
    keep_months: opts.keepMonths ?? 9,
    confirm: opts.confirm || '',
  });
}

/** Formato humano de bytes. */
export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}