import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { matchBuyersForHouse } from '../subscriber-match.js';

/**
 * POST /api/admin-promote-house
 * Body: { house_id: string, promoted: boolean }
 *
 * Enciende/apaga la bandera "Véndeme esta casa" (houses.promoted) y devuelve
 * la fila actualizada + la lista de suscriptores que MAS encajan con esa casa
 * (para que el admin los revise antes de enviar el correo).
 *
 * Serverless function para Vercel. Degradable: si `promoted` no existe aún en
 * la base (SQL no ejecutado), devuelve error claro sin romper el resto.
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
  if (req.method !== 'POST') {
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

    const houseId = String(req.body?.house_id || '').trim();
    const promoted = Boolean(req.body?.promoted);
    if (!houseId) return res.status(400).json({ ok: false, error: 'house_id es requerido.' });

    // 1. Actualizar la bandera. Si la columna no existe, el error llega aquí y
    //    se reporta con instrucciones (el admin entiende: ejecutar el SQL).
    const { data: houseRow, error: upErr } = await supabase
      .from('houses')
      .update({ promoted })
      .eq('id', houseId)
      .select('id, title, city, style, price_estimate_usd, price_estimate_dop, bedrooms, total_area_m2, listing_type, promoted')
      .maybeSingle();
    if (upErr) {
      const msg = String(upErr.message || '');
      if (msg.includes('promoted')) {
        return res.status(400).json({
          ok: false,
          error:
            'La columna promoted aún no existe en la base. Ejecuta el archivo sql/predictive_system_master.sql (SECCIÓN 5) en el SQL Editor de Supabase.',
        });
      }
      return res.status(400).json({ ok: false, error: upErr.message });
    }
    if (!houseRow) return res.status(404).json({ ok: false, error: 'Casa no encontrada.' });

    // 2. Emparejar compradores (degradable: vacío si algo falla).
    const buyers = await matchBuyersForHouse(supabase, {
      id: houseRow.id,
      city: houseRow.city,
      style: houseRow.style,
      priceEstimateUSD: Number(houseRow.price_estimate_usd) || 0,
      bedrooms: Number(houseRow.bedrooms) || null,
      listingType: houseRow.listing_type || null,
    });

    return res.json({
      ok: true,
      promoted: promoted === true,
      house: {
        id: houseRow.id,
        title: houseRow.title || houseRow.id,
        city: houseRow.city || '',
        style: houseRow.style || '',
        priceText: Number(houseRow.price_estimate_usd) > 0
          ? `US$${Math.round(Number(houseRow.price_estimate_usd)).toLocaleString('en-US')}`
          : (Number(houseRow.price_estimate_dop) > 0
              ? `RD$${Math.round(Number(houseRow.price_estimate_dop)).toLocaleString('en-US')}`
              : ''),
        areaM2: Number(houseRow.total_area_m2) || null,
        bedrooms: Number(houseRow.bedrooms) || null,
        listingType: houseRow.listing_type || 'Venta',
      },
      buyers,
    });
  } catch (err) {
    console.warn('[DURAN] admin-promote-house:', (err as Error)?.message);
    return res.status(500).json({ ok: false, error: 'Error interno al promover la casa.' });
  }
}