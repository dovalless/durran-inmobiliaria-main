import { SupabaseClient } from '@supabase/supabase-js';

/**
 * PODA CON MEMORIA — limpiar sin perder aprendizaje.
 *
 * · getStorageUsage(): lectura de espacio REAL (BD + storage) vía el RPC
 *   get_storage_usage() del SQL MASTER.
 * · runPrune(): invoca poda_automatica(keep_months, dry_run, motivo).
 *   Con dry_run=true NO borra nada: es el ENSAYO que muestra lo que se
 *   liberaría. La poda cuenta SIEMPRE con rollup a senales_acumuladas,
 *   así que la afinidad aprendida (qué visitante gusta de qué casa)
 *   sobrevive aunque se borre el evento bruto.
 * · Todo es degradable: si el RPC no existe (SQL MASTER sin ejecutar),
 *   devuelve un error claro y NO rompe el resto del admin.
 */
export const QUOTA_BYTES = 500 * 1024 * 1024; // límite del plan (500 MB)

export interface StorageUsage {
  dbBytes: number;
  dbHuman: string;
  pct: number; // % del plan usado
  bytesRemaining: number;
  tabs: Array<{ name: string; bytes: number }>;
  buckets: Array<{ name: string; bytes: number; files: number }>;
}

export async function getStorageUsage(supabase: SupabaseClient): Promise<StorageUsage> {
  const { data, error } = await supabase.rpc('get_storage_usage');
  if (error) {
    const e: any = new Error(
      'Falta ejecutar el SQL MASTER en Supabase (sección [6] get_storage_usage). ' + error.message
    );
    e.status = 500;
    throw e;
  }
  const dbBytes = Number(data?.db_bytes) || 0;
  return {
    dbBytes,
    dbHuman: data?.db_human || `${Math.round(dbBytes / 1048576)} MB`,
    pct: Math.round((dbBytes / QUOTA_BYTES) * 1000) / 10,
    bytesRemaining: Math.max(0, QUOTA_BYTES - dbBytes),
    tabs: (data?.tabs || []).map((t: any) => ({ name: String(t.name || ''), bytes: Number(t.bytes) || 0 })),
    buckets: (data?.buckets || []).map((b: any) => ({
      name: String(b.name || ''),
      bytes: Number(b.bytes) || 0,
      files: Number(b.files) || 0,
    })),
  };
}

export interface PruneResult {
  dryRun: boolean;
  keepMonths: number;
  cutoff: string;
  interestRows: number;
  searchDel: number;
  conversionDel: number;
  sessionsDel: number;
  predPesoMuerto: number;
  rowsFreed: number;
  approxBytes?: number;
  estimadoMb?: string;
}

export async function runPrune(
  supabase: SupabaseClient,
  opts: { keepMonths?: number; dryRun?: boolean; motivo?: string; approxBytesPerRow?: number }
): Promise<PruneResult> {
  const keepMonths = opts.keepMonths ?? 9;
  const dryRun = opts.dryRun ?? true;
  const { data, error } = await supabase.rpc('poda_automatica', {
    p_keep_months: keepMonths,
    p_dry_run: dryRun,
    p_motivo: opts.motivo || (dryRun ? 'ensayo-admin' : 'podar-admin'),
  });
  if (error) {
    const e: any = new Error('Falta ejecutar el SQL MASTER en Supabase (sección [5]). ' + error.message);
    e.status = 500;
    throw e;
  }
  const rowsFreed =
    (Number(data?.interest_rows) || 0) +
    (Number(data?.search_del) || 0) +
    (Number(data?.conversion_del) || 0) +
    (Number(data?.sessions_del) || 0) +
    (Number(data?.pred_peso_muerto) || 0);
  const approxBytes = Math.max(0, Math.round(rowsFreed * (opts.approxBytesPerRow ?? 420)));
  return {
    dryRun: data?.dry_run !== false,
    keepMonths,
    cutoff: data?.cutoff || '',
    interestRows: Number(data?.interest_rows) || 0,
    searchDel: Number(data?.search_del) || 0,
    conversionDel: Number(data?.conversion_del) || 0,
    sessionsDel: Number(data?.sessions_del) || 0,
    predPesoMuerto: Number(data?.pred_peso_muerto) || 0,
    rowsFreed,
    approxBytes,
    estimadoMb: approxBytes > 0 ? `${(approxBytes / 1048576).toFixed(1)} MB aprox.` : '< 1 MB',
  };
}

/** Últimas ejecuciones de poda (auditoría visible). */
export async function getRecentPrunes(supabase: SupabaseClient, limit = 10) {
  const { data, error } = await supabase
    .from('poda_log')
    .select('*')
    .order('ran_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data || []).map((r: any) => ({
    ranAt: r.ran_at,
    dryRun: r.dry_run,
    keepMonths: r.keep_months,
    motivo: r.motivo,
    tally: r.tally,
  }));
}