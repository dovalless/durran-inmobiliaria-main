// ─── POST /api/email-samples ──────────────────────────────────────────
// SIMULACROS (botón flotante temporal para revisar el diseño de cada tipo).
// Activo en desarrollo o si EMAIL_TESTS_ENABLED=true.
// Endpoint standalone para Vercel (server.ts no corre en Vercel).

import { createClient } from '@supabase/supabase-js';
import { generateWithAI, extractJson } from '../ai.js';
import { rateLimit } from '../rate-limit.js';

const BRAND_DARK = '#0214a4';
const BRAND_MID = '#1e50e0';
const BRAND_LIGHT = '#3b82f6';

const EMAIL_LOGO_PUBLIC_URL =
  'https://jmrdowxvqpqlotxjabtk.supabase.co/storage/v1/object/public/house-images/logo/email-logo.png';

function emailLogoUrl(baseUrl: string): string {
  return process.env.EMAIL_LOGO_URL || EMAIL_LOGO_PUBLIC_URL || `${baseUrl}/email-logo.png`;
}

function isValidHttpUrlForEmail(s: string): boolean {
  try { return new URL(s).protocol === 'https:'; } catch { return false; }
}

function getEmailSupabaseClient() {
  const rawUrl = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || '';
  const url = rawUrl.replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  if (!url || !key || !isValidHttpUrlForEmail(url)) return null;
  return createClient(url, key);
}

function resolveBaseUrl(reqHost?: string): string {
  if (process.env.NODE_ENV === 'production') {
    return process.env.APP_URL || (reqHost ? `https://${reqHost}` : 'https://durran-inmobiliaria-2ydwl3fr0.vercel.app');
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

function emailButtonCell(href: string, label: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 4px">
    <tr><td align="center" style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 70%,${BRAND_LIGHT} 100%);border-radius:8px">
      <a href="${href}" style="display:block;width:100%;padding:13px 20px;color:#fff;font-size:14px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">${label}</a>
    </td></tr>
  </table>`;
}

function emailHeaderHtml(senderAccount: string, baseUrl: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_DARK};border-radius:12px 12px 0 0">
    <tr><td style="padding:16px 30px">
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="55%" align="left">
          <span style="font-size:17px;color:#fff;font-weight:bold;font-family:Arial,Helvetica,sans-serif">DURÁN&nbsp;Inmobiliaria</span>
          <br/><span style="font-size:11px;color:#c7d2fe;font-family:Arial,Helvetica,sans-serif">Moca &middot; República Dominicana</span>
        </td>
        <td width="45%" align="right">
          <table cellpadding="0" cellspacing="0" style="margin-left:auto"><tr>
            <td style="padding-right:10px">
              <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN" width="52" height="16" style="display:block;width:52px;height:16px;border-radius:3px" />
            </td>
            <td align="left">
              <span style="font-size:11px;color:#e0e7ff;font-family:Arial,Helvetica,sans-serif">${senderAccount}</span>
            </td>
          </tr></table>
        </td>
      </tr></table>
    </td></tr>
  </table>`;
}

function emailFooterHtml(unsubscribeUrl: string, baseUrl: string): string {
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1a6b;border-radius:0 0 12px 12px">
    <tr><td style="padding:26px 30px 30px;text-align:center">
      <table cellpadding="0" cellspacing="0" style="margin:0 auto 12px"><tr>
        <td style="padding-right:10px">
          <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN" width="52" height="16" style="display:block;width:52px;height:16px;border-radius:3px" />
        </td>
        <td align="left"><span style="font-size:12px;color:#b6c4f0;font-weight:bold;font-family:Arial,Helvetica,sans-serif">DURÁN Inmobiliaria</span></td>
      </tr></table>
      <p style="margin:0 0 6px;font-size:12px;color:#93a5d4;font-family:Arial,Helvetica,sans-serif">
        Moca, República Dominicana &middot; Tel/WhatsApp
        <a href="https://wa.me/18298530986" style="color:#93a5d4;text-decoration:underline">829-853-0986</a>
      </p>
      <p style="margin:0 0 14px;font-size:12px;color:#93a5d4;font-family:Arial,Helvetica,sans-serif">
        <a href="${baseUrl}" style="color:#93a5d4;text-decoration:underline">duraninmobiliaria.com</a>
      </p>
      <p style="margin:0 0 16px;font-size:11px;color:#7f8fc6;font-family:Arial,Helvetica,sans-serif">
        Recibes este correo porque te suscribiste al newsletter de DURÁN Inmobiliaria. Máximo 1 correo al día.
        Para darte de baja, usa el enlace:
      </p>
      <a href="${unsubscribeUrl}" style="display:inline-block;padding:10px 20px;border:1px solid #7f8fc6;border-radius:6px;color:#e0e7ff;font-size:12px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">Cancelar suscripción</a>
    </td></tr>
  </table>`;
}

function propertyCardHtml(property: {
  title: string; city: string; priceUSD: number; bedrooms: number;
  bathrooms: number; totalAreaM2: number; heroImage: string; id: string;
  listingType: string; buildStatus: string;
}, baseUrl: string, campaign: string = 'digest'): string {
  const priceFormatted = new Intl.NumberFormat('en-US').format(property.priceUSD);
  const propertyUrl = `${baseUrl}/#/house/${property.id}?utm_source=email&utm_campaign=${campaign}&utm_house=${property.id}`;
  const badgeText = (property.buildStatus || property.listingType || 'Venta').toUpperCase();
  return `
  <table width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#fff">
    <tr>
      <td style="padding:0;background:#eef2ff">
        <img src="${property.heroImage}" alt="${property.title}" style="width:100%;height:auto;min-height:120px;display:block" />
      </td>
    </tr>
    <tr><td style="padding:18px 22px 4px;font-family:Arial,Helvetica,sans-serif">
      <span style="display:inline-block;padding:3px 10px;background:#eef2ff;color:${BRAND_DARK};border-radius:999px;font-size:10px;font-weight:bold;letter-spacing:0.08em">${badgeText}</span>
      <h3 style="margin:10px 0 2px;font-size:18px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${property.title}</h3>
      <p style="margin:0;font-size:12px;color:#64748b;font-family:Arial,Helvetica,sans-serif">${property.city}${property.buildStatus ? ` &middot; ${property.buildStatus}` : ''}</p>
    </td></tr>
    <tr><td style="padding:12px 22px;font-family:Arial,Helvetica,sans-serif">
      <table cellpadding="0" cellspacing="0" style="width:100%"><tr>
        <td style="font-size:12px;color:#334155;padding-right:14px">🛏 ${property.bedrooms} dorm</td>
        <td style="font-size:12px;color:#334155;padding-right:14px">🚿 ${property.bathrooms} baños</td>
        <td style="font-size:12px;color:#334155">📐 ${property.totalAreaM2} m²</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:12px 22px;border-top:1px solid #f1f5f9;font-family:Arial,Helvetica,sans-serif">
      <p style="margin:0;font-size:22px;color:${BRAND_DARK};font-weight:bold">$${priceFormatted} <span style="font-size:12px;color:#94a3b8;font-weight:normal">USD</span></p>
      ${emailButtonCell(propertyUrl, 'Ver ficha &rarr;')}
      <p style="margin:10px 0 0;font-size:10px;color:#94a3b8;text-align:center;font-family:Arial,Helvetica,sans-serif">Publicado por DURÁN Inmobiliaria &middot; 829-853-0986</p>
    </td></tr>
  </table>`;
}

const EMAIL_SHELL_HEAD = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:26px 12px">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 6px 28px rgba(2,20,164,0.08)">`;

const EMAIL_SHELL_FOOT = `
    </table>
  </td></tr>
</table>
</body>`;

function buildDailyDigestHtml(
  subscriberName: string | null,
  subscriberEmail: string,
  newProperties: any[],
  reengagementProperties: any[],
  unsubscribeUrl: string,
  baseUrl: string,
  campaign: string = 'digest',
  conversion: any = null,
): { html: string; text: string } {
  const header = emailHeaderHtml(process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com', baseUrl);
  const greeting = subscriberName ? `Hola ${subscriberName},` : 'Hola,';
  const today = new Date().toLocaleDateString('es-DO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  let newPropertiesHtml = '';
  if (newProperties.length > 0) {
    newPropertiesHtml = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 4px">
      <tr><td style="padding:0 30px">
        <p style="margin:0 0 4px;font-size:10px;color:${BRAND_DARK};font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">Nuevas propiedades para ti</p>
        <h2 style="margin:0;font-size:21px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Las mejores opciones de hoy</h2>
      </td></tr>
    </table>`;
    for (const prop of newProperties) {
      newPropertiesHtml += propertyCardHtml(prop, baseUrl, campaign);
    }
  }

  let reengagementHtml = '';
  if (reengagementProperties.length > 0) {
    reengagementHtml = `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:30px 0 4px">
      <tr><td style="padding:0 30px">
        <p style="margin:0 0 4px;font-size:10px;color:#f97316;font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">Todavía te interesan</p>
        <h2 style="margin:0;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Las propiedades que estuviste viendo</h2>
        <p style="margin:6px 0 0;font-size:12px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Estuviste cotizándolas y aún están disponibles. ¡No dejes que se te escapen!</p>
      </td></tr>
    </table>`;
    for (const prop of reengagementProperties) {
      reengagementHtml += propertyCardHtml(prop, baseUrl, campaign);
    }
  }

  const propertiesHtml = newPropertiesHtml + reengagementHtml;

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 60%,${BRAND_LIGHT} 100%);padding:30px 30px 26px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:11px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.18em">Tu digest diario &middot; ${today}</p>
        <h1 style="margin:0;font-size:24px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold">Propiedades que combinan contigo</h1>
      </td></tr>
      <tr><td style="padding:28px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <h2 style="margin:0 0 4px;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${greeting}</h2>
        <p style="margin:0;font-size:13px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Enviado a ${subscriberEmail}</p>
        <p style="margin:14px 0 0;font-size:14px;color:#334155;line-height:1.6;font-family:Arial,Helvetica,sans-serif">
          ${newProperties.length > 0
            ? `Hoy tenemos <strong>${newProperties.length} ${newProperties.length === 1 ? 'propiedad nueva' : 'propiedades nuevas'}</strong> que podrían encantarte.`
            : 'Hoy no hay propiedades nuevas, pero te tenemos algo especial.'}
        </p>
      </td></tr>
      ${propertiesHtml ? `<tr><td style="padding:6px 30px">${propertiesHtml}</td></tr>` : `
      <tr><td style="padding:16px 30px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 10px;font-size:14px;color:#334155">Nuestro catálogo sigue creciendo. &iexcl;No dejes de revisarlo!</p>
      </td></tr>`}
      <tr><td style="padding:16px 30px 8px">${emailButtonCell(`${baseUrl}?utm_source=email&utm_campaign=${campaign}`, 'Explorar catálogo completo')}</td></tr>
      ${EMAIL_SHELL_FOOT}`;

  let text = `${greeting}\n\nHoy en DURÁN Inmobiliaria:\n`;
  for (const p of newProperties) text += `- ${p.title} (${p.city}) — US$${Number(p.priceUSD) || 0} USD — ${baseUrl}/#/house/${p.id}\n`;
  text += `\nExplora el catálogo: ${baseUrl}\nContacto / WhatsApp: 829-853-0986\n\nPara cancelar tu suscripción: ${unsubscribeUrl}\nDURÁN Inmobiliaria · Moca, República Dominicana`;

  return { html, text };
}

function buildWelcomeHtml(
  name: string | null,
  subscriberEmail: string,
  unsubscribeUrl: string,
  baseUrl: string,
): { html: string; text: string } {
  const header = emailHeaderHtml(process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com', baseUrl);
  const firstName = name ? name.trim().split(/\s+/)[0] : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';

  const benefit = (icon: string, title: string, subtitle: string) => `
    <td width="33%" valign="top" style="background:#f4f7fb;border-radius:12px;padding:18px 10px;text-align:center;font-family:Arial,Helvetica,sans-serif">
      <p style="margin:0 0 8px;font-size:22px;line-height:1">${icon}</p>
      <p style="margin:0 0 3px;font-size:12px;color:#0f172a;font-weight:bold">${title}</p>
      <p style="margin:0;font-size:10px;color:#64748b">${subtitle}</p>
    </td>`;

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 65%,${BRAND_LIGHT} 100%);padding:46px 30px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <img src="${emailLogoUrl(baseUrl)}" alt="DURÁN Inmobiliaria" width="150" style="width:150px;height:auto;display:block;margin:0 auto 22px;border-radius:4px" />
        <p style="margin:0 0 8px;font-size:10px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.24em">Bienvenida &middot; Moca, República Dominicana</p>
        <h1 style="margin:0;font-size:26px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold;line-height:1.35">${greeting},<br/>tu suscripción está confirmada</h1>
      </td></tr>
      <tr><td style="padding:34px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 6px;font-size:14px;color:#334155;line-height:1.75">
          Gracias por unirte a <strong style="color:${BRAND_DARK}">DURÁN Inmobiliaria</strong>. A partir de ahora y cada
          mañana recibirás en tu bandeja las propiedades que mejor se ajustan a lo que buscas:
          dormitorios, zona, presupuesto.
        </p>
        <p style="margin:0;font-size:13px;color:#94a3b8">Confirmado en <strong>${subscriberEmail}</strong></p>
      </td></tr>
      <tr><td style="padding:24px 30px 6px;font-family:Arial,Helvetica,sans-serif">
        <table width="100%" cellpadding="0" cellspacing="0"><tr>
          <td width="1%"></td>
          ${benefit('🔍', 'Selección personalizada', 'Casas que coinciden con tu perfil')}
          <td width="2%"></td>
          ${benefit('📩', '1 correo al día', 'Solo lo relevante, nunca spam')}
          <td width="2%"></td>
          ${benefit('✅', 'Cancela en 1 clic', 'Cuando tú quieras, sin vueltas')}
          <td width="1%"></td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:22px 30px 4px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:13px;color:#334155;text-align:center">Ponte manos a la obra:</p>
      </td></tr>
      <tr><td style="padding:6px 30px 10px">${emailButtonCell(`${baseUrl}/#/catalog`, 'Explorar el catálogo ahora')}</td></tr>
      <tr><td style="padding:2px 30px 6px;text-align:center;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0;font-size:11px;color:#94a3b8">Si llegaste por un amigo, cuéntale que en DURÁN cada proyecto se construye para durar.</p>
      </td></tr>
      ${emailFooterHtml(unsubscribeUrl, baseUrl)}
${EMAIL_SHELL_FOOT}`;

  const text = `${greeting},\n\nGracias por suscribirte a DURÁN Inmobiliaria.\n\nA partir de ahora recibirás 1 correo al día con las propiedades que mejor se ajustan a tus preferencias.\n\nMira el catálogo aquí: ${baseUrl}\n\nContacto: 829-853-0986 (WhatsApp).\n\nSi no deseas seguir recibiendo estos correos, cancela aquí: ${unsubscribeUrl}\nDURÁN Inmobiliaria · Moca, República Dominicana`;
  return { html, text };
}

function buildPersuasiveHtml(opts: {
  name: string | null;
  subscriberEmail: string;
  eyebrow: string;
  heading: string;
  tagColor: string;
  aiIntro: string;
  houses: any[];
  ctaHref: string;
  ctaLabel: string;
  unsubscribeUrl: string;
  baseUrl: string;
  campaign?: string;
  conversion?: any;
}): { html: string; text: string } {
  const header = emailHeaderHtml(
    process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || 'inmobiliariaduran7@gmail.com',
    opts.baseUrl,
  );
  const firstName = opts.name ? opts.name.trim().split(/\s+/)[0] : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';
  const today = new Date().toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long' });
  const campaign = opts.campaign || 'digest';

  const cards = opts.houses.map((p) => propertyCardHtml(p, opts.baseUrl, campaign)).join('');

  const html = `${EMAIL_SHELL_HEAD}
      ${header}
      <tr><td style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 60%,${BRAND_LIGHT} 100%);padding:30px 30px 26px;font-family:Arial,Helvetica,sans-serif">
        <p style="margin:0 0 4px;font-size:11px;color:#c7d2fe;text-transform:uppercase;letter-spacing:0.18em">${opts.eyebrow} &middot; ${today}</p>
        <h1 style="margin:0;font-size:24px;color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${opts.heading}</h1>
      </td></tr>
      <tr><td style="padding:28px 30px 0;font-family:Arial,Helvetica,sans-serif">
        <h2 style="margin:0 0 4px;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${greeting},</h2>
        <p style="margin:0;font-size:13px;color:#64748b;font-family:Arial,Helvetica,sans-serif">Enviado a ${opts.subscriberEmail}</p>
        <p style="margin:14px 0 0;font-size:14px;color:#334155;line-height:1.7;font-family:Arial,Helvetica,sans-serif">${opts.aiIntro}</p>
      </td></tr>
      <tr><td style="padding:6px 30px">
        <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 4px">
          <tr><td style="padding:0">
            <p style="margin:0 0 4px;font-size:10px;color:${opts.tagColor};font-weight:bold;text-transform:uppercase;letter-spacing:0.14em;font-family:Arial,Helvetica,sans-serif">${opts.eyebrow}</p>
            <h2 style="margin:0;font-size:20px;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-weight:bold">${opts.houses.length} ${opts.houses.length === 1 ? 'propiedad para ti' : 'propiedades para ti'}</h2>
          </td></tr>
        </table>
        ${cards}
      </td></tr>
      <tr><td style="padding:16px 30px 8px">${emailButtonCell(opts.ctaHref, opts.ctaLabel)}</td></tr>
      ${EMAIL_SHELL_FOOT}`;

  const text =
`${greeting},

${opts.aiIntro}

${opts.houses.map((p) => `- ${p.title} (${p.city}) — US$${Number(p.priceUSD) || 0} USD — ${opts.baseUrl}/#/house/${p.id}`).join('\n')}

Explora el catálogo: ${opts.ctaHref}
Contacto / WhatsApp: 829-853-0986

Para cancelar tu suscripción: ${opts.unsubscribeUrl}
DURÁN Inmobiliaria · Moca, República Dominicana`;

  return { html, text };
}

function conversionCtaRow(o: any): string {
  const r = String(o.readiness || 'LOW').toUpperCase();
  if (r !== 'HIGH' && r !== 'READY') return '';
  if (!o.house?.title) return '';
  const action = o.nextBestAction === 'WHATSAPP_VISIT' ? 'visit'
    : o.nextBestAction === 'WHATSAPP_QUOTE' ? 'quote'
    : 'combined';
  const href = whatsappCtaHref({ name: o.name, houseTitle: o.house.title, priceText: o.house.priceText, action });
  const label = action === 'visit' ? 'Agendar visita presencial'
    : action === 'quote' ? 'Cotizar esta propiedad'
    : 'Cotizar y agendar visita';
  return `
  <tr><td style="padding:16px 30px 4px">
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0;background:#059669;border-radius:8px">
      <tr><td align="center">
        <a href="${href}" style="display:block;width:100%;padding:14px 20px;color:#fff;font-size:15px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">${label} &middot; WhatsApp</a>
      </td></tr>
    </table>
  </td></tr>`;
}

function whatsappCtaHref(opts: { name?: string | null; houseTitle?: string; priceText?: string; action: 'quote' | 'visit' | 'combined' }): string {
  const lines = ['¡Hola Inmobiliaria Durán! 👋'];
  if (opts.name) lines.push(`Soy *${opts.name}*.`);
  if (opts.houseTitle) {
    lines.push(opts.priceText ? `Me interesa *${opts.houseTitle}* (${opts.priceText}).` : `Me interesa *${opts.houseTitle}*.`);
  }
  if (opts.action === 'quote' || opts.action === 'combined') lines.push('Quiero *solicitar una cotización* de esta obra.');
  if (opts.action === 'visit' || opts.action === 'combined') lines.push('Quiero *agendar una visita*, preferiblemente *presencial*. ¿Cuándo sería posible?');
  const text = encodeURIComponent(lines.join('\n'));
  return `https://wa.me/18298530986?text=${text}`;
}

function duranMailOptions(to: string, subject: string, html: string, text?: string, unsubscribeUrl?: string): Record<string, any> {
  const from = process.env.SMTP_FROM || (process.env.SMTP_USER ? `DURÁN Inmobiliaria <${process.env.SMTP_USER}>` : 'DURÁN Inmobiliaria');
  const m: Record<string, any> = { from, replyTo: process.env.SMTP_FROM_ACCOUNT || process.env.SMTP_USER || from, to, subject, html };
  if (text) m.text = text;
  if (unsubscribeUrl) {
    m.headers = {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      'X-Entity-Ref-ID': `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    };
  }
  return m;
}

async function getSampleHouses(): Promise<any[]> {
  const supabase = getEmailSupabaseClient();
  if (!supabase) throw new Error('sin db');
  const { data } = await supabase
    .from('houses')
    .select('id,title,city,price_estimate_usd,bedrooms,bathrooms,total_area_m2,hero_image,listing_type,build_status')
    .limit(2);
  if (Array.isArray(data) && data.length > 0) {
    return data.map((h: any) => ({
      id: h.id,
      title: h.title || 'Propiedad DURÁN',
      city: h.city || 'Moca',
      priceUSD: Number(h.price_estimate_usd) || 0,
      bedrooms: Number(h.bedrooms) || 0,
      bathrooms: Number(h.bathrooms) || 0,
      totalAreaM2: Number(h.total_area_m2) || 0,
      heroImage: h.hero_image || '',
      listingType: h.listing_type || 'Venta',
      buildStatus: h.build_status || '',
    }));
  }
  return [
    { id: 'muestra-1', title: 'Villa de Muestra en Moca', city: 'Moca', priceUSD: 185000, bedrooms: 3, bathrooms: 2, totalAreaM2: 220, heroImage: 'https://placehold.co/600x300/0214a4/ffffff?text=DURAN+Villa', listingType: 'Venta', buildStatus: 'Planos' },
    { id: 'muestra-2', title: 'Apartamento Vista Santiago', city: 'Santiago', priceUSD: 125000, bedrooms: 2, bathrooms: 2, totalAreaM2: 118, heroImage: 'https://placehold.co/600x300/1e50e0/ffffff?text=DURAN+Apto', listingType: 'Venta', buildStatus: 'Entrega 2026' },
  ];
}

async function generatePersuasiveCopy(task: string, userContext: any, houses: any[]): Promise<{ subject: string; body: string }> {
  const DEFAULT_PAIR = { subject: 'DURÁN Inmobiliaria · Propiedades que no te puedes perder', body: 'En DURÁN Inmobiliaria tenemos opciones que combinan contigo. ¿Las vemos?' };
  if (!houses || houses.length === 0) return DEFAULT_PAIR;
  const first = houses[0];
  const city = userContext.city || first.city || 'tu zona';
  const name = (userContext.name || '').trim().split(/\s+/)[0] || '';
  const greeting = name ? `Hola ${name}` : 'Hola';
  const houseList = houses.slice(0, 3).map((h: any) => `- "${h.title}" en ${h.city || 'Moca'} — US$${Number(h.priceUSD) || Number(h.price_estimate_usd) || 0}`).join('\n');

  const instructions =
    task === 'reengagement' ? `El visitante vio estas propiedades pero aún no nos contactó. Redáctale un recordatorio amable y persuasivo (no agresivo) para invitarlo a preguntar por la que más le gustó.` :
    task === 'trending' ? `Estas propiedades están generando mucho interés (mucha gente las ve) pero aún nadie ha preguntado por ellas. Crea urgencia sin exagerar: son oportunidades que no suelen durar.` :
    task === 'pricedrop' ? `Estas propiedades BAJARON de precio. Comunícalo como una oportunidad concreta (menciona "ahora más barata" / "precio reducido") y anima al suscriptor a aprovecharla antes de que se vaya.` :
    `Resumen semanal personalizado. El suscriptor busca propiedades en ${city}. Destaca cuáles le convienen y anímalo a explorarlas.`;

  const systemInstruction =
    'Eres el asesor comercial de DURÁN Inmobiliaria (Moca, República Dominicana). ' +
    'Redacta correos breves, cálidos y persuasivos en español dominicano. ' +
    'Solo responde JSON válido con exactamente dos campos: "subject" (asunto, máx 60 caracteres) y "body" (párrafo de 2 a 4 oraciones, máx 120 palabras). ' +
    'No uses markdown ni emojis. Menciona nombres de propiedades solo si están en la lista dada.';

  try {
    const result = await generateWithAI({ systemInstruction, userMessage: `${instructions}\n\nPropiedades en contexto:\n${houseList}\n\nRespuesta en JSON:`, maxOutputTokens: 300, temperature: 0.7 });
    const parsed = extractJson(result.text || '{}');
    if (parsed && typeof parsed.subject === 'string' && typeof parsed.body === 'string') {
      const subject = parsed.subject.trim().slice(0, 90);
      const body = parsed.body.trim().slice(0, 400);
      if (subject && body) return { subject, body };
    }
  } catch (err: any) {
    console.warn('[DURAN] Copy IA falló; usando texto por defecto:', err?.message);
  }

  if (task === 'reengagement') return { subject: `DURÁN Inmobiliaria · ${first.title || 'Una propiedad'} sigue disponible`, body: `${greeting}, estuviste viendo "${first.title || 'una propiedad'}" en ${city} hace poco y todavía está disponible. Si quieres más detalles o agendar una visita, escríbenos por WhatsApp: 829-853-0986.` };
  if (task === 'trending') return { subject: 'DURÁN Inmobiliaria · Estas propiedades se están mirando mucho', body: `${greeting}, estas propiedades están generando bastante interés y por eso te avisamos antes que a nadie. Si alguna te convence, pregunta ya: en ${city} las buenas oportunidades no duran. WhatsApp: 829-853-0986.` };
  if (task === 'pricedrop') return { subject: 'DURÁN Inmobiliaria · ¡Bajaron de precio!', body: `${greeting}, buenas noticias: ${first.title || 'una propiedad'} que puede interesarte ahora está más barata. No dejes pasar la oportunidad y escríbenos por WhatsApp: 829-853-0986.` };
  return { subject: 'DURÁN Inmobiliaria · Tu resumen semanal de propiedades', body: `${greeting}, esta semana te preparamos ${houses.length === 1 ? 'una propiedad que' : `${houses.length} propiedades que`} van contigo en ${city}. Dale un vistazo y cuéntanos cuál te llama la atención.` };
}

// ── Handler ───────────────────────────────────────────────────────────
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  }

  const testsEnabled = process.env.NODE_ENV !== 'production' || process.env.EMAIL_TESTS_ENABLED === 'true';
  if (!testsEnabled) {
    return res.status(403).json({ ok: false, error: 'Simulacros deshabilitados en producción.' });
  }

  try {
    console.log('[DURAN] body recibido:', JSON.stringify(req.body));
    const { to, type } = req.body || {};
    const cleanTo = String(to || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      console.warn('[DURAN] Correo inválido:', cleanTo);
      return res.status(400).json({ ok: false, error: 'Indica un correo de destino válido.' });
    }

    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    console.log('[DURAN] SMTP config check:', !!host, !!user, !!pass);
    if (!host || !user || !pass) {
      return res.status(500).json({ ok: false, error: 'SMTP no configurado.' });
    }

    const { default: nodemailer } = await import('nodemailer');
    const secure = String(process.env.SMTP_SECURE || '').toLowerCase() !== 'false';
    const from = process.env.SMTP_FROM || `DURÁN Inmobiliaria <${user}>`;
    const transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure,
      auth: { user, pass },
    });
    console.log('[DURAN] Transport creado.');

    const baseUrl = resolveBaseUrl(req.headers.host);
    const unsubscribeUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(cleanTo)}`;
    const houses = await getSampleHouses();
    const reeng = houses.slice(0, 2);

    const kinds = type === 'all' ? ['welcome', 'digest', 'reengagement', 'weekly', 'trending', 'pricedrop'] : [String(type || 'welcome')];
    const results: Array<{ type: string; ok: boolean; error?: string }> = [];

    for (const kind of kinds) {
      try {
        if (kind === 'welcome') {
          console.log('[DURAN] Preparando welcome...');
          const t = buildWelcomeHtml('Cliente de Prueba', cleanTo, unsubscribeUrl, baseUrl);
          console.log('[DURAN] HTML welcome generado.');
          await transporter.sendMail(duranMailOptions(cleanTo, 'DURÁN Inmobiliaria · Bienvenido(a), tus propiedades personalizadas te esperan', t.html, t.text, unsubscribeUrl));
          console.log('[DURAN] Welcome enviado.');
        } else if (kind === 'digest') {
          const sampleConversion = { readiness: 'READY', nextBestAction: 'WHATSAPP_VISIT', name: 'Cliente de Prueba', house: houses[0] ? { title: houses[0].title, priceText: `US$${Number(houses[0].priceUSD || 0).toLocaleString()}` } : null };
          const t = buildDailyDigestHtml('Cliente de Prueba', cleanTo, houses, [], unsubscribeUrl, baseUrl, 'digest', sampleConversion);
          await transporter.sendMail(duranMailOptions(cleanTo, `DURÁN Inmobiliaria · ${houses.length} ${houses.length === 1 ? 'propiedad nueva para ti' : 'propiedades nuevas para ti'}`, t.html, t.text, unsubscribeUrl));
        } else if (kind === 'reengagement') {
          const t = buildDailyDigestHtml('Cliente de Prueba', cleanTo, [], reeng, unsubscribeUrl, baseUrl);
          await transporter.sendMail(duranMailOptions(cleanTo, 'DURÁN Inmobiliaria · Las propiedades que viste siguen disponibles', t.html, t.text, unsubscribeUrl));
        } else if (kind === 'weekly' || kind === 'trending' || kind === 'pricedrop') {
          const task = kind as 'weekly' | 'trending' | 'pricedrop';
          const copy = await generatePersuasiveCopy(task, { name: 'Cliente de Prueba', city: houses[0]?.city || 'Moca' }, houses.slice(0, 3));
          const metaMap: Record<string, { eyebrow: string; heading: string; tagColor: string; ctaLabel: string; subject: string }> = {
            weekly: { eyebrow: 'Resumen semanal', heading: 'Tu semana en propiedades', tagColor: BRAND_DARK, ctaLabel: 'Explorar el catálogo', subject: copy.subject },
            trending: { eyebrow: 'Alta demanda', heading: 'Se están mirando mucho (y aún no preguntan)', tagColor: '#f97316', ctaLabel: 'Ver estas propiedades', subject: copy.subject },
            pricedrop: { eyebrow: 'Precio reducido', heading: 'Estas propiedades bajaron de precio', tagColor: '#16a34a', ctaLabel: 'Ver las que bajaron', subject: copy.subject },
          };
          const meta = metaMap[task] || metaMap.weekly;
          const sampleConversion = { readiness: 'READY', nextBestAction: 'WHATSAPP_VISIT', name: 'Cliente de Prueba', house: houses[0] ? { title: houses[0].title, priceText: `US$${Number(houses[0].priceUSD || 0).toLocaleString()}` } : null };
          const tpl = buildPersuasiveHtml({ name: 'Cliente de Prueba', subscriberEmail: cleanTo, eyebrow: meta.eyebrow, heading: meta.heading, tagColor: meta.tagColor, aiIntro: copy.body, houses: houses.slice(0, 3), ctaHref: `${baseUrl}/#/catalog?utm_source=email&utm_campaign=${task}`, ctaLabel: meta.ctaLabel, unsubscribeUrl, baseUrl, campaign: task, conversion: sampleConversion });
          await transporter.sendMail(duranMailOptions(cleanTo, `DURÁN Inmobiliaria · ${meta.subject}`, tpl.html, tpl.text, unsubscribeUrl));
        } else {
          results.push({ type: kind, ok: false, error: 'Tipo desconocido.' });
          continue;
        }
        results.push({ type: kind, ok: true });
      } catch (err: any) {
        console.error(`[DURAN] Error enviando ${kind}:`, err);
        results.push({ type: kind, ok: false, error: err?.message || String(err) });
      }
    }
    res.json({ ok: true, results });
  } catch (err) {
    console.error('[DURAN] Error fatal en /api/email-samples:', err);
    res.status(500).json({ ok: false, error: 'Error al enviar simulacros.', details: err instanceof Error ? err.message : String(err) });
  }
}
