import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * GET /api/admin-property-stats?days=30
 *
 * Estadísticas por propiedad con imágenes de Supabase y suscriptores interesados.
 * Serverless function para Vercel.
 */

function getSupabaseClient(): SupabaseClient | null {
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

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return res.status(401).json({ ok: false, error: 'No autorizado.' });

    const supabase = getSupabaseClient();
    if (!supabase) return res.status(500).json({ ok: false, error: 'Base de datos no configurada.' });

    const { data: authData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !authData?.user) return res.status(401).json({ ok: false, error: 'Sesión inválida.' });

    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const from = new Date(Date.now() - days * 86400000);
    const fromIso = from.toISOString();

    // 1. Datos de interés por casa
    const byHouse: Record<string, { views: number; contacts: number; favorites: number; whatsapp: number; quote: number; visit: number; ctaClicks: number; dwellSec: number; sessions: number }> = {};
    // Tendencia diaria real por casa: { houseId: { 'YYYY-MM-DD': { views, contacts, favorites, whatsapp, quote, visit } } }
    const trendByHouse: Record<string, Record<string, { views: number; contacts: number; favorites: number; whatsapp: number; quote: number; visit: number }>> = {};

    try {
      const { data: events, error: eventsErr } = await supabase
        .from('house_interest_events')
        .select('house_id, kind, created_at')
        .gte('created_at', fromIso);
      if (eventsErr) console.warn('[DURAN] property-stats interest:', eventsErr.message);
      for (const e of events || []) {
        const hId = e.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        if (e.kind === 'view') byHouse[hId].views++;
        else if (e.kind === 'contact') byHouse[hId].contacts++;
        else if (e.kind === 'favorite') byHouse[hId].favorites++;
        // Tendencia diaria real de interés (vistas / contactos / favoritos).
        const day = String(e.created_at || '').slice(0, 10);
        if (day) {
          if (!trendByHouse[hId]) trendByHouse[hId] = {};
          const b = trendByHouse[hId][day] || (trendByHouse[hId][day] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0 });
          if (e.kind === 'view') b.views++;
          else if (e.kind === 'contact') b.contacts++;
          else if (e.kind === 'favorite') b.favorites++;
        }
      }
    } catch (e) { console.warn('[DURAN] property-stats interest catch:', (e as Error)?.message); }

    try {
      const { data: sessions, error: sessErr } = await supabase
        .from('house_view_sessions')
        .select('house_id, dwell_sec')
        .gte('updated_at', fromIso);
      if (sessErr) console.warn('[DURAN] property-stats dwell:', sessErr.message);
      for (const s of sessions || []) {
        const hId = s.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        byHouse[hId].dwellSec += Number(s.dwell_sec) || 0;
        byHouse[hId].sessions++;
      }
    } catch (e) { console.warn('[DURAN] property-stats dwell catch:', (e as Error)?.message); }

    try {
      const { data: convs, error: convErr } = await supabase
        .from('conversion_events')
        .select('house_id, event_type, created_at')
        .gte('created_at', fromIso);
      if (convErr) console.warn('[DURAN] property-stats conversion:', convErr.message);
      for (const c of convs || []) {
        const hId = c.house_id;
        if (!hId) continue;
        if (!byHouse[hId]) byHouse[hId] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0, ctaClicks: 0, dwellSec: 0, sessions: 0 };
        if (c.event_type === 'WHATSAPP_CONTACT') byHouse[hId].whatsapp++;
        else if (c.event_type === 'QUOTE_REQUEST') byHouse[hId].quote++;
        else if (c.event_type === 'VISIT_REQUEST') byHouse[hId].visit++;
        else if (c.event_type === 'CTA_CLICK') byHouse[hId].ctaClicks++;
        // Tendencia diaria real de conversión (whatsapp / cotización / visita).
        const day = String(c.created_at || '').slice(0, 10);
        if (day) {
          if (!trendByHouse[hId]) trendByHouse[hId] = {};
          const b = trendByHouse[hId][day] || (trendByHouse[hId][day] = { views: 0, contacts: 0, favorites: 0, whatsapp: 0, quote: 0, visit: 0 });
          if (c.event_type === 'WHATSAPP_CONTACT') b.whatsapp++;
          else if (c.event_type === 'QUOTE_REQUEST') b.quote++;
          else if (c.event_type === 'VISIT_REQUEST') b.visit++;
        }
      }
    } catch (e) { console.warn('[DURAN] property-stats conversion catch:', (e as Error)?.message); }

    // 2. Datos de casas (con hero_image)
    const houseMeta: Record<string, any> = {};
    try {
      const { data: houses, error: housesErr } = await supabase
        .from('houses')
        .select('id, title, city, listing_type, hero_image, price_estimate_usd, total_area_m2, available_units, total_units');
      if (housesErr) console.warn('[DURAN] property-stats houses:', housesErr.message);
      for (const h of houses || []) houseMeta[h.id] = h;
    } catch (e) { console.warn('[DURAN] property-stats houses catch:', (e as Error)?.message); }

    // 3. Suscriptores interesados por propiedad
    const allSubsMap: Record<string, any[]> = {};
    try {
      const { data: allSubs, error: subsErr } = await supabase
        .from('email_subscribers')
        .select('email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, house_affinity, interacted_house_ids');
      if (subsErr) console.warn('[DURAN] property-stats subscribers:', subsErr.message);
      for (const s of allSubs || []) {
        const affinity = s.house_affinity || {};
        for (const [houseId, aff] of Object.entries(affinity)) {
          if (Number(aff) > 0) {
            if (!allSubsMap[houseId]) allSubsMap[houseId] = [];
            allSubsMap[houseId].push({
              email: s.email,
              name: s.name,
              whatsappPhone: s.whatsapp_phone,
              affinity: Number(aff),
              score: Number(s.purchase_intent_score) || 0,
              level: s.purchase_intent_level || '',
              stage: s.behavior_stage || '',
            });
          }
        }
        // Also check interacted_house_ids
        for (const hid of s.interacted_house_ids || []) {
          if (!allSubsMap[hid]) allSubsMap[hid] = [];
          // Avoid duplicates
          if (!allSubsMap[hid].some((x: any) => x.email === s.email)) {
            allSubsMap[hid].push({
              email: s.email,
              name: s.name,
              whatsappPhone: s.whatsapp_phone,
              affinity: 0,
              score: Number(s.purchase_intent_score) || 0,
              level: s.purchase_intent_level || '',
              stage: s.behavior_stage || '',
            });
          }
        }
      }
    } catch (e) { console.warn('[DURAN] property-stats subscribers catch:', (e as Error)?.message); }

    // 4. Construir respuesta
    // Tendencia diaria ordenada asc (hoja por día completa para no rellenar huecos
    // con ceros en el frontend; los días sin datos se rellenan con 0).
    const buildTrend = (id: string) => {
      const raw = trendByHouse[id] || {};
      return Object.keys(raw)
        .sort()
        .map((date) => ({
          date,
          views: raw[date].views || 0,
          contacts: raw[date].contacts || 0,
          favorites: raw[date].favorites || 0,
          whatsapp: raw[date].whatsapp || 0,
          quote: raw[date].quote || 0,
          visit: raw[date].visit || 0,
        }));
    };

    const properties = Object.entries(houseMeta).map(([id, h]) => ({
      id,
      title: h.title || id,
      city: h.city || '',
      listingType: h.listing_type || 'Venta',
      heroImage: h.hero_image || '',
      priceEstimateUSD: Number(h.price_estimate_usd) || 0,
      totalAreaM2: Number(h.total_area_m2) || 0,
      availableUnits: h.available_units != null ? Number(h.available_units) : null,
      totalUnits: h.total_units != null ? Number(h.total_units) : null,
      views: byHouse[id]?.views || 0,
      contacts: byHouse[id]?.contacts || 0,
      favorites: byHouse[id]?.favorites || 0,
      whatsapp: byHouse[id]?.whatsapp || 0,
      quote: byHouse[id]?.quote || 0,
      visit: byHouse[id]?.visit || 0,
      dwellSec: byHouse[id]?.dwellSec || 0,
      sessions: byHouse[id]?.sessions || 0,
      ctaClicks: byHouse[id]?.ctaClicks || 0,
      trend: buildTrend(id),
      interestedSubscribers: (allSubsMap[id] || [])
        .sort((a: any, b: any) => b.affinity - a.affinity)
        .slice(0, 10),
    })).sort((a, b) => b.views - a.views);

    res.json({
      ok: true,
      period: { from: fromIso, to: new Date().toISOString(), days },
      properties,
    });
  } catch (err) {
    console.error('[DURAN] Error en /api/admin-property-stats:', err);
    res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
  }
}
