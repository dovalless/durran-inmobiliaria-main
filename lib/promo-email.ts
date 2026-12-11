/**
 * DURÁN · Correo de oportunidad para "Véndeme esta casa"
 *
 * Plantilla HTML corporativa (tablas, estilos inline → compatible Gmail) para
 * el correo que el admin envía a los suscriptores que encajan con una casa en
 * promoción. Se comparte entre server.ts (desarrollo) y las Serverless
 * Functions (producción) para que el correo sea idéntico en ambos entornos.
 *
 * LOGO embebido en línea (data URI) — sin adjuntos descargables.
 */
import { DURAN_EMAIL_LOGO_DATA_URI } from '../src/lib/email-logo-small.js';

const BRAND_DARK = '#0214a4';
const BRAND_MID = '#1e50e0';
const BRAND_LIGHT = '#3b82f6';

export interface PromoHouse {
  id: string;
  title?: string;
  city?: string | null;
  style?: string | null;
  priceText?: string;
  areaM2?: number | null;
  bedrooms?: number | null;
  listingType?: string | null;
}

export interface PromoEmailOpts {
  /** Nombre del suscriptor (para el saludo). */
  toName?: string | null;
  house: PromoHouse;
  baseUrl: string;
  unsubscribeUrl: string;
}

/** Texto plano para la entregabilidad (y el anti-spam). */
function buildText(opts: PromoEmailOpts): string {
  const { house, baseUrl, unsubscribeUrl, toName } = opts;
  const firstName = toName ? (toName.trim().split(/\s+/)[0] || '') : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';
  const props = [
    house.listingType || 'Venta',
    house.city,
    house.areaM2 ? `${house.areaM2} m²` : '',
    house.bedrooms ? `${house.bedrooms} dormitorios` : '',
    house.priceText,
  ]
    .filter(Boolean)
    .join(' · ');
  const url = `${baseUrl}/#/house/${house.id}?utm_source=email&utm_campaign=promo&utm_house=${house.id}`;
  return [
    `${greeting},`,
    `En DURÁN Inmobiliaria hay una oportunidad que encaja contigo: "${house.title || 'Esta obra'}"${props ? ` — ${props}` : ''}.`,
    'Es una propiedad que queremos mostrar a quienes la buscan: ve la ficha con todos los detalles y el siguiente paso.',
    '',
    `Ver la ficha: ${url}`,
    '',
    'DURÁN Inmobiliaria · Moca, República Dominicana',
    'Contacto / WhatsApp: 829-853-0986',
    '',
    `Para cancelar tu suscripción: ${unsubscribeUrl}`,
  ].join('\n');
}

export function buildPromoEmail(opts: PromoEmailOpts): { subject: string; html: string; text: string } {
  const { house, baseUrl, unsubscribeUrl, toName } = opts;
  const firstName = toName ? (toName.trim().split(/\s+/)[0] || '') : '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';
  const priceText = house.priceText || 'US$0';
  const url = `${baseUrl}/#/house/${house.id}?utm_source=email&utm_campaign=promo&utm_house=${house.id}`;

  const chips = [
    house.listingType || 'Venta',
    house.city,
    house.areaM2 ? `${house.areaM2} m²` : '',
    house.bedrooms ? `${house.bedrooms} dormitorios` : '',
  ]
    .filter(Boolean)
    .slice(0, 4);

  const subject = `DURÁN · Oportunidad: ${house.title || 'Una propiedad para ti'}`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#eef1f8">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f8;padding:24px 12px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
          <!-- Cabecera con logo -->
          <tr>
            <td align="center" style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 60%,${BRAND_LIGHT} 100%);padding:26px 20px 22px">
              <a href="${baseUrl}"><img src="${DURAN_EMAIL_LOGO_DATA_URI}" alt="DURÁN Inmobiliaria" width="168" style="display:inline-block;border:0"></a>
            </td>
          </tr>
          <!-- Cuerpo -->
          <tr>
            <td style="padding:28px 26px 8px">
              <p style="margin:0 0 6px;font-size:11px;color:#666;text-transform:uppercase;letter-spacing:0.16em">Oportunidad para ti &middot; Inmobiliaria DURÁN</p>
              <h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#0f172a">${greeting}, tenemos una propiedad pensada para ti</h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155">
                Esta obra acaba de sumarse a nuestra lista de oportunidades: <strong>"${house.title || 'Esta obra'}"</strong>.
                Es exactamente el tipo de propiedad que buscamos acercarte, así que la pusimos de primera para ti.
              </p>
            </td>
          </tr>
          <!-- Card de la propiedad -->
          <tr>
            <td style="padding:4px 26px 8px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
                <tr>
                  <td style="background:#f8fafc;padding:16px 18px">
                    <p style="margin:0 0 6px;font-size:15px;font-weight:bold;color:#0f172a">${house.title || 'Obra DURÁN'}</p>
                    ${chips.length ? `<p style="margin:0 0 10px;font-size:12px;color:#475569">${chips.join(' &middot; ')}</p>` : ''}
                    <p style="margin:0 0 12px;font-size:16px;font-weight:bold;color:${BRAND_MID}">${priceText}</p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td align="center" style="background:linear-gradient(135deg,${BRAND_DARK} 0%,${BRAND_MID} 70%,${BRAND_LIGHT} 100%);border-radius:8px">
                          <a href="${url}" style="display:block;width:100%;padding:13px 20px;color:#fff;font-size:14px;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif">Ver la ficha y el siguiente paso</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Pie -->
          <tr>
            <td style="padding:16px 26px 24px">
              <p style="margin:0 0 6px;font-size:13px;line-height:1.55;color:#475569">
                ¿Te llama la atención? Escríbenos por WhatsApp al <strong>829-853-0986</strong> o responde este correo y te damos precio de separación, planes de pago y disponibilidad.
              </p>
              <p style="margin:10px 0 0;font-size:11px;color:#94a3b8">
                DURÁN Inmobiliaria &middot; Moca, República Dominicana<br>
                <a href="${unsubscribeUrl}" style="color:#94a3b8">Cancelar suscripción</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text: buildText(opts) };
}