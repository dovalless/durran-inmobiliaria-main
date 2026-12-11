import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * GET /api/admin-subscribers
 * GET /api/admin-subscribers?email=user@example.com
 *
 * Lista completa de suscriptores o detalle individual.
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

    const email = String(req.query.email || '').trim().toLowerCase();

    // --- Detalle individual ---
    if (email) {
      const { data: sub, error: subErr } = await supabase
        .from('email_subscribers')
        .select('*')
        .eq('email', email)
        .single();

      if (subErr) {
        console.warn('[DURAN] admin-subscribers detail error:', subErr.message);
        return res.status(404).json({ ok: false, error: 'Suscriptor no encontrado.' });
      }
      if (!sub) return res.status(404).json({ ok: false, error: 'Suscriptor no encontrado.' });

      const visitorId = sub.visitor_id;
      let favoriteProperties: any[] = [];
      let totalDwellSec = 0;
      let activityHistory: any[] = [];

      if (visitorId) {
        const threeMonthsAgo = new Date(Date.now() - 90 * 86400000).toISOString();

        const { data: events } = await supabase
          .from('house_interest_events')
          .select('house_id, kind, created_at')
          .eq('visitor_id', visitorId)
          .gte('created_at', threeMonthsAgo)
          .order('created_at', { ascending: false });

        const { data: sessions } = await supabase
          .from('house_view_sessions')
          .select('house_id, dwell_sec')
          .eq('visitor_id', visitorId);
        for (const s of sessions || []) totalDwellSec += Number(s.dwell_sec) || 0;

        const { data: conversions } = await supabase
          .from('conversion_events')
          .select('house_id, event_type, created_at')
          .eq('visitor_id', visitorId)
          .gte('created_at', threeMonthsAgo)
          .order('created_at', { ascending: false });

        // Historial (últimos 50)
        const evList = (events || []).map((e: any) => ({ kind: e.kind, houseId: e.house_id, createdAt: e.created_at }));
        const cList = (conversions || []).map((c: any) => ({ kind: c.event_type, houseId: c.house_id, createdAt: c.created_at }));
        activityHistory = [...evList, ...cList]
          .sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .slice(0, 50);

        // Enriquecer con títulos de casa
        const houseIds = [...new Set(activityHistory.map((h: any) => h.houseId).filter(Boolean))];
        if (houseIds.length > 0) {
          const { data: houses } = await supabase.from('houses').select('id, title').in('id', houseIds);
          const titleMap: Record<string, string> = {};
          for (const h of houses || []) titleMap[h.id] = h.title || h.id;
          for (const h of activityHistory) h.houseTitle = h.houseId ? titleMap[h.houseId] || null : null;
        }

        // Propiedades favoritas
        const affinity = sub.house_affinity || {};
        const affinityEntries = Object.entries(affinity)
          .filter(([_, v]) => Number(v) > 0)
          .sort((a: any, b: any) => Number(b[1]) - Number(a[1]))
          .slice(0, 10);

        if (affinityEntries.length > 0) {
          const affIds = affinityEntries.map(([k]) => k);
          const { data: affHouses } = await supabase
            .from('houses')
            .select('id, title, city, hero_image, price_estimate_usd')
            .in('id', affIds);
          const houseMap: Record<string, any> = {};
          for (const h of affHouses || []) houseMap[h.id] = h;

          const dwellByHouse: Record<string, number> = {};
          for (const s of sessions || []) dwellByHouse[s.house_id] = (dwellByHouse[s.house_id] || 0) + (Number(s.dwell_sec) || 0);

          const statsByHouse: Record<string, { views: number; contacts: number; favorites: number }> = {};
          for (const e of events || []) {
            const hId = e.house_id;
            if (!statsByHouse[hId]) statsByHouse[hId] = { views: 0, contacts: 0, favorites: 0 };
            if (e.kind === 'view') statsByHouse[hId].views++;
            else if (e.kind === 'contact') statsByHouse[hId].contacts++;
            else if (e.kind === 'favorite') statsByHouse[hId].favorites++;
          }

          favoriteProperties = affinityEntries.map(([houseId, score]) => {
            const h = houseMap[houseId];
            return {
              houseId,
              affinity: Number(score),
              dwellSec: dwellByHouse[houseId] || 0,
              views: statsByHouse[houseId]?.views || 0,
              contacts: statsByHouse[houseId]?.contacts || 0,
              favorites: statsByHouse[houseId]?.favorites || 0,
              title: h?.title || houseId,
              city: h?.city || '',
              heroImage: h?.hero_image || '',
              priceEstimateUSD: Number(h?.price_estimate_usd) || 0,
            };
          });
        }
      }

      return res.json({
        ok: true,
        subscriber: {
          email: sub.email,
          name: sub.name,
          whatsappPhone: sub.whatsapp_phone,
          preferences: sub.preferences || {},
          purchaseIntentScore: Number(sub.purchase_intent_score) || 0,
          purchaseIntentLevel: sub.purchase_intent_level,
          behaviorStage: sub.behavior_stage,
          conversionReadiness: sub.conversion_readiness,
          nextBestAction: sub.next_best_action,
          lastActivityAt: sub.last_activity_at,
          daysSinceLastActivity: Number(sub.days_since_last_activity) || 0,
          recentIntent: Number(sub.recent_intent) || 0,
          engagementScore: Number(sub.engagement_score) || 0,
          active: sub.active !== false,
          createdAt: sub.created_at,
          interactedHouseIds: sub.interacted_house_ids || [],
          houseAffinity: sub.house_affinity || {},
        },
        favoriteProperties,
        totalDwellSec,
        activityHistory,
      });
    }

    // --- Lista completa ---
    const { data: rows, error: listErr } = await supabase
      .from('email_subscribers')
      .select('email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, conversion_readiness, last_activity_at, recent_intent, engagement_score, active, created_at, interacted_house_ids, house_affinity')
      .order('purchase_intent_score', { ascending: false, nullsFirst: false });

    if (listErr) {
      console.warn('[DURAN] admin-subscribers list error:', listErr.message);
      // Still return empty array — don't block the UI
    }

    const subscribers = (rows || []).map((r: any) => ({
      email: r.email,
      name: r.name,
      whatsappPhone: r.whatsapp_phone,
      purchaseIntentScore: Number(r.purchase_intent_score) || 0,
      purchaseIntentLevel: r.purchase_intent_level,
      behaviorStage: r.behavior_stage,
      conversionReadiness: r.conversion_readiness,
      lastActivityAt: r.last_activity_at,
      recentIntent: Number(r.recent_intent) || 0,
      engagementScore: Number(r.engagement_score) || 0,
      active: r.active !== false,
      createdAt: r.created_at,
      interactedHouseIds: r.interacted_house_ids || [],
      houseAffinity: r.house_affinity || {},
    }));

    res.json({ ok: true, subscribers });
  } catch (err) {
    console.error('[DURAN] Error en /api/admin-subscribers:', err);
    res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
  }
}
