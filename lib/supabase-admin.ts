import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * Clientes y sesión compartidos para las rutas admin (serverless).
 * Patrón único: SUPABASE_SERVICE_KEY (bypassa el RLS) si existe; si no,
 * cae a la anon key. La sesión SIEMPRE se valida con getUser(Bearer JWT).
 */

export function getSupabaseClient(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || '').replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;
  try {
    if (new URL(url).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return createClient(url, key);
}

export interface AdminSession {
  email: string | null;
  user: any;
}

/** Valida el Bearer token y devuelve el admin. Lanza Error con status. */
export async function requireAdmin(supabase: SupabaseClient, req: any): Promise<AdminSession> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) {
    const err: any = new Error('No autorizado.');
    err.status = 401;
    throw err;
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    const err: any = new Error('Sesión inválida.');
    err.status = 401;
    throw err;
  }
  return { email: data.user.email || null, user: data.user };
}