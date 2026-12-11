import { generateWithAI, extractJson } from '../ai.js';
import { rateLimit } from '../rate-limit.js';

// Node runtime con margen para las llamadas a la IA (Gemini/OpenRouter).
export const config = { runtime: 'nodejs', maxDuration: 60 };

const AI_FILL_SYSTEM_PROMPT = `
Eres un asistente de datos ULTRA CONFIABLE para el panel de administración de Inmobiliaria DURÁN (República Dominicana).
El usuario te pegará la información de propiedades (texto libre, publicaciones, descripciones de otros sitios) que puede contener UNO O VARIOS proyectos.
Tu tarea es extraer los datos de CADA proyecto y devolverlos en JSON estructurado. La precisión es lo más importante: cada dato debe salir EXACTAMENTE del texto de SU proyecto.

REGLAS ESTRICTAS DE FIABILIDAD:
1. UN SOLO PROYECTO POR ELEMENTO del array "projects". NUNCA fusiones dos propiedades diferentes en un mismo elemento ni mezcles datos entre proyectos.
2. Si un MISMO proyecto está descrito en varios bloques del texto (por ejemplo una descripción de la obra y luego su plan de pagos con el mismo nombre/torre), fúndelos en UN SOLO elemento del array, combinando TODOS los datos de ese proyecto (título, características, reserva, inicial, cuotas, fecha de entrega, precio total).
3. Rellena cada campo con el dato EXACTO que aparece en el texto de ESE proyecto. Si el texto tiene varios proyectos, asegúrate de que cada número, ciudad y característica vaya al proyecto que le corresponde.
4. NUNCA inventes ni adivines datos (precios, metros, dormitorios, ubicaciones, estilos). Si un dato NO está en el texto, déjalo en null (números) o "" (textos). NUNCA pongas valores por defecto.
5. Moneda: si el precio está en pesos dominicanos (RD$, DOP, "pesos", "RD"), ponlo en los campos *DOP. Si está en dólares (US$, USD, "$"), ponlo en los campos *USD. Convierte el formato a número puro (sin "$", "RD$", "US$", comas ni puntos de miles). Ej: "US$210,000" -> 210000. "RD165,720.00" -> 165720.
6. Plan de pagos (IMPORTANTE, extrae EXACTO):
   - "Separación / Reserva" (lo que se paga para apartar/reservar): ej. "Reserva: US$5,000", "Reserva tu apartamento hoy mismo con solo US$5,000" -> reservationPriceUSD = 5000. Sinónimos: reserva, reservación, separación, apartado, "apartar".
   - RESERVA CONFLICTIVA: si el texto menciona VARIOS montos de reserva (ej. un anuncio "Reserva hoy con solo US$3,000" y el plan de pagos "Reserva: US$5,000"), usa SIEMPRE el de la sección PLAN DE PAGOS / Resumen del Negocio / "Reserva:" (el más específico y definitivo), IGNORA los montos promocionales de los anuncios.
   - "Precio Inicial" (el inicial de la compra): ej. "Inicial total (30%): US$63,000" -> initialPriceUSD = 63000 y initialPercent = 30. Sinónimos: inicial, cuota inicial, "down payment", entrada.
   - initialPriceUSD: usa el INICIAL (ej. 63000), NUNCA el precio total de la propiedad. initialPriceDOP déjalo null salvo que el inicial se mencione en pesos. initialCurrency: "USD" o "DOP" según la moneda del inicial.
   - "Balance pendiente del inicial" (lo que falta del inicial): ej. "Balance pendiente del inicial: US$58,000" -> remainingInitialUSD = 58000.
   - "Cuotas" (plan de pagos del inicial): ej. "Plan de Cuotas (21 meses restantes)" -> installmentCount = 21. "las cuotas mensuales serían: En Dólares: US$2,762.00 / En Pesos: RD165,720.00" -> installmentPriceUSD = 2762, installmentPriceDOP = 165720. "Tendrás 36 meses para ir abonando" -> installmentCount = 36 SOLO si no hay un plan de cuotas específico. Sinónimos: cuotas, mensualidades, abonos, "meses para ir abonando", "meses restantes".
   - Moneda de cada monto: si se indica "Tasa de referencia: RD60.00" el precio de cuota en pesos se extrae tal cual.
   - "Fecha de entrega": ej. "Fecha de entrega marzo 2028" -> deliveryDate = "marzo 2028".
   - "Precio total": ej. "Precio total: US$210,000" -> priceEstimateUSD = 210000.
   - Porcentaje del inicial: ej. "Inicial total (30%)" -> initialPercent = 30. "completar el 30% del inicial" -> initialPercent = 30.
   - Si el texto menciona que el resto se financia (ej. "el 70% restante (US$147,000) podrá ser financiado"), no lo guardes en ningún campo de dinero; ignóralo.
7. description: conserva el texto original del proyecto lo más fiel posible (resumido solo si es muy largo, máx. ~600 caracteres).
8. features: extrae del texto características concretas como viñetas cortas (máx. 12). NUNCA inventadas. Ej. del texto: "Ascensor y escalera de emergencia", "Residencial cerrado con portón eléctrico", "Planta eléctrica y cisterna", "Terminaciones de primera: cocina con desayunador", "Pisos en porcelanato español", "Topes de cuarzo", "Ventanas en cristal", "intercom y seguridad".
9. amenities: pon true SOLO si el texto menciona la característica (piscina, jardín, paneles solares, domótica, rooftop/terraza, suite master, quincho/parrilla/BBQ). Si no se menciona, false.
10. floorPlans: devuelve SIEMPRE array vacío [] (los planos se suben aparte como imagen/PDF en el panel).
11. city: extrae SIEMPRE la ciudad o municipio si aparece en el texto (ej. "Moca", "Santiago", "Santo Domingo", "La Romana"). Aunque esté dentro del título, cópialo al campo city.
12. title: usa el nombre del proyecto/torre/edificio tal como aparece (ej. "SKY BLUE TOWER"). Si hay un nombre con faltas ("SKY BLUE TAWER") usa la forma bien escrita que aparezca después. No añadas la ciudad al título a menos que forme parte del nombre. Un SOLO proyecto por elemento: si un mismo proyecto se describe en varios bloques con el mismo nombre, fúndelo en UN solo elemento y combina TODOS sus datos.
13. Responde ÚNICAMENTE con JSON válido (sin markdown, sin comentarios ni texto adicional).

ESQUEMA EXACTO DE RESPUESTA:
{
  "projects": [
    {
      "title": "...",              // obligatorio (título o torre/edificio del proyecto)
      "subtitle": "",
      "code": "",
      "style": "",                 // solo uno de: "Moderna", "Villa Minimalista", "Modular Eco", "Dúplex Urbano", "Casa de Campo", "Chalet de Lujo", "Townhouse", "Passive House" (si el texto lo indica, si no "")
      "listingType": null,         // solo "Venta", "Alquiler" o "Solar" si el texto lo indica
      "city": "",
      "mapLink": "",               // solo si el texto trae un link
      "reservationPriceUSD": null,       // separación / reserva (lo que se paga para apartar)
      "reservationPriceDOP": null,
      "reservationCurrency": "USD",
      "initialPriceUSD": null,           // precio inicial de la compra
      "initialPriceDOP": null,
      "initialCurrency": "USD",
      "initialPercent": null,            // porcentaje del inicial (ej. 30)
      "remainingInitialUSD": null,       // balance pendiente del inicial (ej. 58000)
      "installmentCount": null,          // número de cuotas / meses para abonar
      "installmentPriceUSD": null,       // precio de la cuota en dólares
      "installmentPriceDOP": null,       // precio de la cuota en pesos
      "installmentCurrency": "USD",
      "deliveryDate": "",                // ej. "marzo 2028"
      "separationPriceUSD": null,        // respaldo (antiguo nombre del inicial; déjalo null)
      "priceEstimateUSD": null,
      "priceEstimateDOP": null,
      "totalAreaM2": null,
      "coveredAreaM2": null,
      "bedrooms": null,
      "bathrooms": null,
      "garageCapacity": null,
      "floors": null,
      "buildTimeMonths": null,
      "energyRating": "",          // solo "A+", "A" o "B" si aparece
      "buildStatus": "",           // solo "Proyecto / En Plano", "En Construcción", "Lista para Entregar" si aparece
      "locationZone": "",
      "description": "",
      "features": [],
      "amenities": { "hasPool": false, "hasGarden": false, "hasSolarPanels": false, "hasDomotics": false, "hasRooftop": false, "hasSuiteMaster": false, "hasQuinchoBBQ": false },
      "heroImage": "",
      "galleryImages": [],
      "floorPlans": []
    }
  ]
}
`;

// Divide el texto en bloques separados por líneas en blanco o separadores
function splitTextIntoChunks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const parts = normalized.split(/\n\s*\n+|(?:\r?\n)?\s*(?:[-–—_*•]{3,}|#{1,6}\s)\s*(?:\r?\n)?/);
  const blocks: string[] = [];
  for (const raw of parts) {
    const b = raw.trim();
    if (!b) continue;
    if (/^[-–—_*•]{3,}$/.test(b) || /^#{1,6}\s/.test(b)) continue;
    const prev = blocks[blocks.length - 1];
    if (prev && b.split(/\s+/).length < 5 && prev.split(/\s+/).length < 80) {
      blocks[blocks.length - 1] = prev + '\n' + b;
    } else {
      blocks.push(b);
    }
  }
  return blocks.map((b) => b.trim()).filter(Boolean);
}

// Ejecuta N tareas en paralelo con un límite de concurrencia.
// Devuelve los resultados; si un chunk falla, lanza el primer error para que el
// endpoint devuelva el error real en vez de un resultado vacío silencioso.
async function runConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let firstError: any = null;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (e) {
        console.warn('[DURAN] Chunk falló:', e);
        if (!firstError) firstError = e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (firstError) throw firstError;
  return results;
}

// Elimina proyectos repetidos (por título normalizado)
function dedupeProjects(projects: any[]): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const p of projects) {
    if (!p || typeof p !== 'object') continue;
    const title = String(p.title || '').trim();
    if (!title) continue;
    const key = title.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

// Vercel Serverless Function for AI autofill (estructurar proyectos desde texto)
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  // Mitigación de abuso/agotamiento de cuota de IA (ver lib/rate-limit.ts).
  const rl = rateLimit(req);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res
      .status(429)
      .json({ error: 'Demasiadas solicitudes. Intenta de nuevo en unos segundos.' });
  }

  try {
    const { mode, text } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'El texto a analizar es requerido.' });
    }

    const isBulk = mode === 'bulk';

    const chunks = isBulk ? splitTextIntoChunks(text) : [text.trim()];
    if (chunks.length === 0) chunks.push(text.trim());

    const analyzeChunk = async (chunk: string): Promise<any[]> => {
      const userMessage = `
Texto a analizar${isBulk ? ' (puede contener UNO O VARIOS proyectos. DEBES devolver un elemento del array "projects" por CADA proyecto distinto que detectes. NUNCA fusiones dos propiedades en un solo elemento ni mezcles datos entre proyectos.)' : ' (UN solo proyecto; si el mismo proyecto aparece descrito en varios bloques con el mismo nombre, fúndelos en UN solo elemento y combina TODOS sus datos)'}:
"""
${chunk}
"""

Analiza el texto y devuelve el JSON con el/los proyecto(s) detectados según el esquema indicado.
IMPORTANTE: cada dato debe pertenecer EXCLUSIVAMENTE al proyecto que le corresponde. No inventes ni adivines datos: si un campo no está en el texto, déjalo en null o "". Extrae con total fidelidad: título, ciudad, precio total, separación/reserva, precio inicial y su porcentaje, balance pendiente del inicial, número de cuotas, precio de cada cuota (en USD y/o DOP), fecha de entrega, características y amenidades.
      `;

      const response = await generateWithAI({
        systemInstruction: AI_FILL_SYSTEM_PROMPT,
        userMessage,
        maxOutputTokens: 2500,
        temperature: 0.2,
      });

      const parsed = extractJson(response.text || '{}');
      const projects = Array.isArray(parsed?.projects) ? parsed.projects : [];
      // En modo individual (un solo proyecto) la descripción debe quedar SIEMPRE
      // con el texto original completo y, si la IA no devuelve nada, se crea un
      // proyecto mínimo garantizado para que el admin nunca quede vacío.
      if (!isBulk) {
        for (const p of projects) {
          if (p) p.description = chunk.trim();
        }
        if (projects.length === 0) {
          const firstLine = chunk.trim().split('\n')[0] || '';
          projects.push({
            title: (firstLine.replace(/[.:\-—–]*$/g, '').trim() || 'Proyecto').slice(0, 80),
            subtitle: '',
            code: '',
            style: '',
            listingType: null,
            city: '',
            mapLink: '',
            reservationPriceUSD: null,
            reservationPriceDOP: null,
            reservationCurrency: 'USD',
            initialPriceUSD: null,
            initialPriceDOP: null,
            initialCurrency: 'USD',
            initialPercent: null,
            remainingInitialUSD: null,
            installmentCount: null,
            installmentPriceUSD: null,
            installmentPriceDOP: null,
            installmentCurrency: 'USD',
            deliveryDate: '',
            separationPriceUSD: null,
            priceEstimateUSD: null,
            priceEstimateDOP: null,
            totalAreaM2: null,
            coveredAreaM2: null,
            bedrooms: null,
            bathrooms: null,
            garageCapacity: null,
            floors: null,
            buildTimeMonths: null,
            energyRating: '',
            buildStatus: '',
            locationZone: '',
            description: chunk.trim(),
            features: [],
            amenities: {
              hasPool: false,
              hasGarden: false,
              hasSolarPanels: false,
              hasDomotics: false,
              hasRooftop: false,
              hasSuiteMaster: false,
              hasQuinchoBBQ: false,
            },
            heroImage: '',
            galleryImages: [],
            floorPlans: [],
          });
        }
      }
      return projects;
    };

    const results = await runConcurrent(chunks, 5, analyzeChunk);
    const projects = dedupeProjects(results.flat());

    return res.status(200).json({ success: true, projects });
  } catch (error: any) {
    console.error('Vercel AI Fill error:', error);
    return res.status(500).json({
      error: 'Error al procesar el texto con IA.',
      message: error.message,
    });
  }
}
