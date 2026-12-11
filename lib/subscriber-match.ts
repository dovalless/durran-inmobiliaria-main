/**
 * DURÁN · Emparejamiento de compradores para "Véndeme esta casa"
 *
 * Busca los suscriptores activos que MÁS encajan con una casa concreta para
 * que el admin los revise antes de enviarles el correo de oportunidad.
 *
 * Fuentes (todas opcionales y degradables):
 *  - `house_affinity[house_id]`  → afinidad histórica real (0-100).
 *  - `interacted_house_ids`      → la vio/solicitó directamente.
 *  - `preferences.cities/styles` → ciudad/estilo que declaró querer.
 *  - `preferences.priceMax`      → presupuesto cercano al precio de la casa.
 *  - `purchase_intent_score`     → intención de compra del muñeco.
 *
 * SIEMPRE degrada con elegancia: si una columna/tabla falta, esa señal se
 * ignora y el resto sigue funcionando. Nunca lanza ni rompe la ruta.
 */

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim());
}

export interface MatchedBuyer {
  email: string;
  name: string | null;
  whatsappPhone?: string | null;
  /** Afinidad histórica de esa casa (0-100). */
  affinity: number;
  /** purchase_intent_score del muñeco (0-100). */
  score: number;
  level: string;
  stage: string;
  /** Chips legibles de por qué encaja. */
  reasons: string[];
}

export interface HouseForMatch {
  id: string;
  city?: string | null;
  style?: string | null;
  priceEstimateUSD?: number | null;
  bedrooms?: number | null;
  listingType?: string | null;
}

/** Rango "cerca de" para presupuesto (evita la sensibilidad al signo). */
function near(a: number, b: number, tol: number): boolean {
  const denom = Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.abs(a - b) / denom <= tol;
}

/**
 * Devuelve los N suscriptores activos que mejor encajan con la casa, ordenados
 * por afinidad + intención + señales de preferencias. Vacío si algo falla o la
 * casa no existe (el admin ve "sin coincidencias" sin romper la ruta).
 */
export async function matchBuyersForHouse(
  supabase: any,
  house: HouseForMatch | null,
  opts?: { limit?: number }
): Promise<MatchedBuyer[]> {
  const limit = opts?.limit ?? 20;
  if (!supabase || !house) return [];

  try {
    const { data: subs, error } = await supabase
      .from('email_subscribers')
      .select(
        'email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, house_affinity, interacted_house_ids, preferences'
      );
    if (error) throw error;

    const houseCity = String(house.city || '').toLowerCase();
    const houseStyle = String(house.style || '').toLowerCase();
    const housePrice = Number(house.priceEstimateUSD) || 0;
    const houseId = house.id;

    const ranked: Array<{ buyer: MatchedBuyer; score: number }> = [];
    for (const s of subs || []) {
      const email = String(s.email || '').toLowerCase().trim();
      if (!isValidEmail(email)) continue;

      const affinity = Number((s.house_affinity && typeof s.house_affinity === 'object' ? s.house_affinity : {})[houseId]) || 0;
      const interacted = Array.isArray(s.interacted_house_ids)
        ? (s.interacted_house_ids as string[])
        : [];
      const prefs =
        s.preferences && typeof s.preferences === 'object'
          ? (s.preferences as Record<string, unknown>)
          : {};
      const prefsCities = (Array.isArray(prefs.cities) ? prefs.cities : [])
        .filter((c: unknown): c is string => typeof c === 'string');
      const prefsStyles = (Array.isArray(prefs.styles) ? prefs.styles : [])
        .filter((st: unknown): st is string => typeof st === 'string');
      const prefsBudget = Number(prefs.priceMax ?? prefs.budgetMax ?? 0);
      const intent = Number(s.purchase_intent_score) || 0;

      const reasons: string[] = [];
      if (affinity > 0) reasons.push(`Afinidad ${Math.round(affinity)}%`);
      if (interacted.includes(houseId)) reasons.push('La vio / la solicitó');
      if (houseCity && prefsCities.some((c: string) => c.toLowerCase() === houseCity)) {
        reasons.push(`Ciudad: ${house.city}`);
      }
      if (houseStyle && prefsStyles.some((st: string) => st.toLowerCase() === houseStyle)) {
        reasons.push(`Estilo: ${house.style}`);
      }
      if (housePrice > 0 && prefsBudget > 0 && near(housePrice, prefsBudget, 0.35)) {
        reasons.push('Dentro de su presupuesto');
      }
      if (intent >= 50) reasons.push('Alta intención');

      // Sin NINGUNA relación con la casa → fuera (evita spam).
      if (reasons.length === 0 && affinity <= 0 && !interacted.includes(houseId)) continue;

      const total = affinity * 2 + intent + reasons.length * 5;
      ranked.push({
        buyer: {
          email,
          name: s.name || null,
          whatsappPhone: s.whatsapp_phone || null,
          affinity: Math.min(100, Math.max(0, Math.round(affinity))),
          score: Math.min(100, Math.round(intent)),
          level: s.purchase_intent_level || '',
          stage: s.behavior_stage || '',
          reasons,
        },
        score: total,
      });
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, limit).map((r) => r.buyer);
  } catch (e) {
    console.warn('[DURAN] matchBuyersForHouse fallback (vacío):', (e as Error)?.message);
    return [];
  }
}