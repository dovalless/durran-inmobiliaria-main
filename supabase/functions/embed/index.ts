// Edge Function GRATUITA: genera un embedding de un texto (para la búsqueda).
//
// La usa el Asesor DURÁN (api/ai-search.ts en Vercel) para embeder el prompt
// del usuario con el MISMO modelo que vectorizó las casas (gte-small, 384 dims),
// así la similaridad coseno es comparable.
//
//   POST https://<ref>.supabase.co/functions/v1/embed
//   { "input": "busco una casa moderna con jardín cerca del mar" }
//   → { "embedding": [ ... 384 números ... ] }

const session = new Supabase.ai.Session('gte-small');

Deno.serve(async (req) => {
  try {
    const { input } = await req.json();
    if (!input || typeof input !== 'string' || !input.trim()) {
      return new Response(JSON.stringify({ error: 'input requerido' }), { status: 400 });
    }
    const embedding = await session.run(input, { mean_pool: true, normalize: true });
    return Response.json({ embedding });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
});