// Vercel Serverless Function for the custom quote request endpoint.
// Espejo de server.ts (ruta /api/quote) para que la ficha de cada obra
// (HouseDetailModal) reciba una respuesta real también en producción.
export const config = { runtime: 'nodejs' };

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const quoteData = req.body || {};
  // La solicitud se guarda en Supabase desde el cliente (submitQuoteRequest);
  // aquí solo se asienta el recibo y se loguea igual que en server.ts.
  console.log('Cotización recibida (serverless):', quoteData);

  return res.json({
    success: true,
    quoteId: `COT-${Math.floor(100000 + Math.random() * 900000)}`,
    message:
      'Su solicitud de presupuesto y cotización fue recibida con éxito. Un arquitecto comercial se comunicará en menos de 24 hs.',
  });
}