import { extractJson, streamAIAsSSE } from '../ai.js';
import { rateLimit } from '../rate-limit.js';
import { persistAiInterest } from '../ai-interests.js';

// Node runtime con margen para las llamadas a la IA (Gemini/OpenRouter).
export const config = { runtime: 'nodejs', maxDuration: 60 };

// Vercel Serverless Function for AI Comparison of selected house models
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
    const { housesToCompare, userPrompt, visitorId } = req.body || {};

    if (!Array.isArray(housesToCompare) || housesToCompare.length < 2) {
      return res.status(400).json({ error: 'Se requieren al menos 2 obras para comparar.' });
    }

    const compareContext = housesToCompare.map((h: any) => ({
      id: h.id,
      title: h.title,
      style: h.style,
      city: h.city,
      priceUSD: h.priceUSD ?? h.priceEstimateUSD ?? h.price,
      totalAreaM2: h.totalAreaM2 ?? h.area,
      bedrooms: h.bedrooms,
      bathrooms: h.bathrooms,
      floors: h.floors,
      buildTimeMonths: h.buildTimeMonths,
      energyRating: h.energyRating,
      buildStatus: h.buildStatus,
      description: h.description,
      features: h.features,
      amenities: h.amenities,
    }));

    const systemInstruction = `
Eres "DURÁN", un asesor inmobiliario senior de Inmobiliaria DURÁN en República Dominicana, experto en arquitectura y construcción premium.
El usuario seleccionó varias obras del catálogo REAL de la empresa y pide una comparación técnica y de valor.

Obras a comparar (datos exactos de la base de datos): ${JSON.stringify(compareContext)}

Reglas:
1. NUNCA inventes modelos, precios, metros, características, plazos ni ubicaciones que no estén en los datos entregados. Usa SIEMPRE los números reales del JSON (superficie, precio USD, dormitorios, baños, eficiencia).
2. Analiza de forma objetiva y NUMÉRICA: compara, por cada obra, superficie total, precio, precio por m² (calcúlalo: precioUSD / totalAreaM2), dormitorios/baños, eficiencia energética y estilo.
3. El campo "buildTimeMonths" (plazo de obra) puede ser 0 o no existir. SOLO lo menciones cuando tenga un valor mayor a 0 en los datos; si es 0/ausente, NO hables de plazos ni de rapidez de construcción.
4. Concluye con claridad quién gana en cada perfil (mejor relación precio/m², mejor eficiencia, más amplia para familias, mejor inversión) y da UNA recomendación final decidida, no ambigua.
5. En "comparisonMatrix" devuelve UN objeto por obra, SIEMPRE con los valores reales, con al menos estas claves: obra, ciudad, precioUSD, superficieM2, dormitorios, banos, eficiencia. Solo incluye plazoMeses si buildTimeMonths es mayor a 0. NUNCA dejes objetos vacíos.
6. En "prosConPros" escribe UNA entrada por obra con el formato: "Obra: Pro - ... Contra - ...".
7. Responde en español, formato profesional y persuasivo, con viñetas y títulos cuando ayuden a la lectura.
8. Sé DETALLADO y ESPECÍFICO: menciona cantidades exactas, compara metros cuadrados reales, precios exactos por m², y diferencia numérica entre obras. No seas genérico.
    `;

    // Las obras a comparar ya están en el systemInstruction (NO se re-serializan
    // aquí para no duplicar tokens y reducir la latencia). El user solo trae la
    // petición concreta y las instrucciones de salida.
    const userMessage = `
${userPrompt ? `Preferencias o requerimientos del usuario: "${userPrompt}"` : ''}

Devuelve SIEMPRE un análisis completo y con datos reales que incluya:
- overview: resumen general de la comparativa, citando las obras y sus datos clave (precio, superficie, dormitorios, precio/m²). Sé detallado y numérico.
- prosConPros: UNA entrada por obra con MÍNIMO 2 pros y 1 contra cada uno, formato "Obra: Pro - ... Contra - ...".
- bestValue: cuál ofrece mejor relación precio/valor (usa precio/m² calculado) y por qué, con datos concretos.
- bestForFamilies: cuál es mejor para familias numerosas y por qué, comparando dormitorios, superficie y amenities.
- bestForInvestment: cuál es mejor para inversión o alquiler y por qué, con análisis de retorno.
- recommendation: UNA recomendación final clara y decidida, con el motivo concreto y datos que la respalden.
- comparisonMatrix: UN objeto por obra, con los valores REALES y al menos: obra, ciudad, precioUSD, superficieM2, dormitorios, banos, eficiencia. NUNCA vacíos.
    `;

    await streamAIAsSSE(
      res,
      {
        systemInstruction,
        userMessage,
        maxOutputTokens: 2500,
        temperature: 0.5,
        geminiSchema: {
          type: 'OBJECT',
          properties: {
            overview: { type: 'STRING' },
            prosConPros: { type: 'ARRAY', items: { type: 'STRING' } },
            bestValue: { type: 'STRING' },
            bestForFamilies: { type: 'STRING' },
            bestForInvestment: { type: 'STRING' },
            recommendation: { type: 'STRING' },
            comparisonMatrix: { type: 'ARRAY', items: { type: 'OBJECT' } },
          },
          required: ['overview', 'recommendation'],
        },
      },
      (jsonText: string, provider: string, model: string) => {
        const parsedData = extractJson(jsonText) || {};
        // Alimentar el perfil del suscriptor con las casas que comparó.
        persistAiInterest({
          visitorId,
          kind: 'compare',
          houseIds: housesToCompare.map((h: any) => h.id),
          query: userPrompt,
        });
        return {
          success: true,
          provider,
          model,
          analysis: parsedData,
        };
      }
    );
  } catch (error: any) {
    console.error('Vercel AI Compare error:', error);
    return res.status(500).json({
      error: 'Error al procesar la comparativa con IA.',
      message: error.message,
    });
  }
}