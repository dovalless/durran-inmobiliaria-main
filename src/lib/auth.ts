import { supabase } from './supabase';

/**
 * Autenticación del panel de administración con Supabase Auth.
 *
 * IMPORTANTE (decisión del usuario): este login protege la INTERFAZ del admin,
 * pero NO la base de datos. No se aplican políticas RLS: la llave anónima del
 * frontend sigue permitiendo escribir en las tablas. Si en el futuro se quiere
 * proteger también el dato, hay que endurecer las políticas de `houses` y
 * `house-images` para que solo usuarios autenticados puedan INSERT/UPDATE/DELETE.
 */

export async function getAdminSession(): Promise<{ session: { user: unknown } | null }> {
  if (!supabase) return { session: null };
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.warn('Error obteniendo sesión de Supabase:', error.message);
    return { session: null };
  }
  return { session: data.session };
}

export async function signInAdmin(
  email: string,
  password: string
): Promise<{ session: { user: unknown } | null; error?: string }> {
  if (!supabase) return { session: null, error: 'Supabase no está configurado.' };
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { session: null, error: error.message };
  return { session: data.session };
}

export async function signOutAdmin(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export function onAdminAuthChange(
  callback: (session: { user: unknown } | null) => void
): () => void {
  if (!supabase) {
    callback(null);
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}
