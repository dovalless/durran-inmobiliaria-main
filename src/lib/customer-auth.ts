/**
 * Cuenta de cliente del catálogo público DURÁN (sin Supabase Auth).
 *
 * El sistema usa la tabla de SUSCRIPTORES del newsletter (email_subscribers):
 * - Registrarse  = suscribirse con email + nombre + WhatsApp → POST /api/subscribe
 *                  (envía el correo de bienvenida YA programado; nunca duplica
 *                  porque hace upsert por email).
 * - Iniciar sesión = verificar email + WhatsApp (el número actúa como contraseña)
 *                  contra la tabla → POST /api/subscriber-login (SOLO LECTURA,
 *                  no escribe nada, por eso no se duplica en otro dispositivo).
 * - La sesión se guarda en localStorage del dispositivo (se restaura al recargar).
 */
import { gravatarUrl } from './avatar';

export interface CustomerUser {
  email: string;
  name: string | null;
  whatsappPhone: string | null;
  avatarUrl: string;
}

/** Clave de la sesión local del cliente. */
const SESSION_KEY = 'duran_customer_session_v1';

/** Lee la sesión guardada en este dispositivo (o null si no hay). */
export function getCustomerSession(): CustomerUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { email?: string; name?: string; whatsappPhone?: string };
    if (!data.email) return null;
    return {
      email: data.email,
      name: data.name || null,
      whatsappPhone: data.whatsappPhone || null,
      avatarUrl: gravatarUrl(data.email, 80),
    };
  } catch {
    return null;
  }
}

/** Guarda la sesión del cliente en este dispositivo. */
export function saveCustomerSession(
  email: string,
  name: string | null,
  whatsappPhone: string | null,
): CustomerUser {
  const user: CustomerUser = {
    email,
    name,
    whatsappPhone,
    avatarUrl: gravatarUrl(email, 80),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ email, name, whatsappPhone }));
  } catch {
    // Sin localStorage no se persiste, pero la sesión de memoria sigue viva.
  }
  return user;
}

/** Cierra la sesión de este dispositivo (solo borra localStorage). */
export function signOut(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

/** IDs de casas con las que el visitante interactuó (para el digest/re-engagement). */
function getInteractedHouseIds(): string[] {
  try {
    const raw = localStorage.getItem('duran_interest_state_v1');
    if (!raw) return [];
    const state = JSON.parse(raw);
    const houses = state?.houses || {};
    return Object.keys(houses);
  } catch {
    return [];
  }
}

/**
 * Registrarse = suscribirse. Usa el MISMO endpoint /api/subscribe del newsletter:
 * - Hace upsert por email → nunca crea duplicados.
 * - Envía el correo de bienvenida ya programado (con su dedupe interno).
 */
export async function subscribeCustomer(
  email: string,
  name: string,
  whatsappPhone: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    // Preferencias del visitante (mismas que manda SubscribeModal) para que el
    // correo de bienvenida/digest llegue personalizado. No es bloqueante.
    let preferences: any = {};
    try {
      const { getHousesCatalog } = await import('./supabase');
      const houses = await getHousesCatalog();
      const { getConsolidatedPreferences } = await import('./preferences');
      preferences = getConsolidatedPreferences(houses);
    } catch {
      // Sin preferencias no es bloqueante.
    }
    const { getVisitorId } = await import('./interest');

    const res = await fetch('/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        name: name.trim(),
        whatsappPhone: whatsappPhone.trim(),
        preferences,
        visitorId: getVisitorId(),
        interactedHouseIds: getInteractedHouseIds(),
      }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (!data.ok) {
      return { ok: false, error: data.error || 'Error al registrarte. Intenta de nuevo.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Error de conexión. Verifica tu internet e intenta de nuevo.' };
  }
}

/**
 * Iniciar sesión = verificar email + WhatsApp contra la tabla de suscriptores.
 * El endpoint es de SOLO LECTURA: no escribe nada (por eso nunca se duplica una
 * persona al entrar desde otro dispositivo) y no envía correos.
 */
export async function loginCustomer(
  email: string,
  whatsappPhone: string,
): Promise<{ ok: boolean; error?: string; notFound?: boolean; user?: CustomerUser }> {
  try {
    const res = await fetch('/api/subscriber-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        whatsappPhone: whatsappPhone.trim(),
      }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (!data.ok) {
      return {
        ok: false,
        error: data.error || 'No se pudo iniciar sesión.',
        notFound: Boolean(data.notFound),
      };
    }
    const user = saveCustomerSession(
      data.user.email,
      data.user.name || null,
      data.user.whatsappPhone || null,
    );
    return { ok: true, user };
  } catch {
    return { ok: false, error: 'Error de conexión. Verifica tu internet e intenta de nuevo.' };
  }
}