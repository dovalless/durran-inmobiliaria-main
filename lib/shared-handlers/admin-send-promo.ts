import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { isValidEmail } from '../subscriber-match.js';
import { buildPromoEmail, type PromoHouse } from '../promo-email.js';

/**
 * POST /api/admin-send-promo
 * Body: { house_id: string, emails: string[] }
 *
 * Envía el correo de oportunidad ("Véndeme esta casa") a los destinatarios que
 * el admin marcó tras revisar la lista de coincidencias. NUNCA es automático:
 * solo envía a los emails explícitos del body.
 *
 * Serverless function para Vercel (SMTP desde variables de entorno). Degradable:
 * cada destinatario se valida y se intenta enviar por separado; los fallos se
 * reportan sin abortar el lote.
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

function resolveBaseUrl(reqHost?: string): string {
  if (process.env.NODE_ENV === 'production') {
    return process.env.APP_URL || (reqHost ? `https://${reqHost}` : 'https://inmobiliaria-duran.vercel.app');
  }
  return 'http://localhost:3000';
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
    const emails: string[] = Array.isArray(req.body?.emails)
      ? req.body.emails.map((e: unknown) => String(e || '').toLowerCase().trim()).filter(isValidEmail)
      : [];
    if (!houseId) return res.status(400).json({ ok: false, error: 'house_id es requerido.' });
    if (emails.length === 0) {
      return res.status(400).json({ ok: false, error: 'Ningún email válido para enviar.' });
    }

    // Datos de la casa para armar el correo (si no existe → error claro).
    const { data: houseRow, error: hErr } = await supabase
      .from('houses')
      .select('id, title, city, style, price_estimate_usd, price_estimate_dop, bedrooms, total_area_m2, listing_type')
      .eq('id', houseId)
      .maybeSingle();
    if (hErr) return res.status(400).json({ ok: false, error: hErr.message });
    if (!houseRow) return res.status(404).json({ ok: false, error: 'Casa no encontrada.' });
    const title = houseRow.title || 'Obra DURÁN';
    const priceUsd = Number(houseRow.price_estimate_usd) || 0;
    const priceDop = Number(houseRow.price_estimate_dop) || 0;
    const priceText = priceUsd > 0
      ? `US$${Math.round(priceUsd).toLocaleString('en-US')}`
      : (priceDop > 0 ? `RD$${Math.round(priceDop).toLocaleString('en-US')}` : 'Consultar precio');

    const promoHouse: PromoHouse = {
      id: houseRow.id,
      title,
      city: houseRow.city || null,
      style: houseRow.style || null,
      priceText,
      areaM2: Number(houseRow.total_area_m2) || null,
      bedrooms: Number(houseRow.bedrooms) || null,
      listingType: houseRow.listing_type || 'Venta',
    };

    // SMTP.
    const { default: nodemailer } = await import('nodemailer');
    const smtpUser = process.env.SMTP_USER || '';
    const smtpPass = process.env.SMTP_PASS || '';
    if (!smtpUser || !smtpPass) {
      return res.status(400).json({ ok: false, error: 'SMTP no configurado en este entorno.' });
    }
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() !== 'false',
      auth: { user: smtpUser, pass: smtpPass },
    });

    const baseUrl = resolveBaseUrl(req.headers.host);
    const from = process.env.SMTP_FROM || (smtpUser ? `DURÁN Inmobiliaria <${smtpUser}>` : 'DURÁN Inmobiliaria');

    const sent: string[] = [];
    const failed: Array<{ email: string; reason: string }> = [];
    for (const email of emails) {
      try {
        const unsubscribeUrl = `${baseUrl}/#/unsubscribe?email=${encodeURIComponent(email)}`;
        const mail = buildPromoEmail({ toName: null, house: promoHouse, baseUrl, unsubscribeUrl });
        await transporter.sendMail({
          from,
          replyTo: process.env.SMTP_FROM_ACCOUNT || smtpUser || from,
          to: email,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            'X-Entity-Ref-ID': `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
          },
        });
        sent.push(email);
      } catch (err) {
        failed.push({ email, reason: (err as Error)?.message || 'SMTP error' });
      }
    }

    return res.json({ ok: true, sent, failed, total: emails.length });
  } catch (err) {
    console.warn('[DURAN] admin-send-promo:', (err as Error)?.message);
    return res.status(500).json({ ok: false, error: 'Error interno al enviar el correo.' });
  }
}