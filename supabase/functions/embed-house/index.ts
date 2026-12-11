// Función Edge de Supabase que vectoriza una propiedad automáticamente.
//
// La llama el trigger de la base (trigger_house_auto_embed) cada vez que una
// casa se INSERTA o ACTUALIZA, y también se puede llamar manualmente:
//   POST https://<ref>.supabase.co/functions/v1/embed-house
//   { "houseId": "id-de-la-casa" }   → vectoriza UNA casa
//   {}                                → vectoriza TODAS las pendientes
//
// Usa el modelo GRATUITO integrado de Supabase: Supabase.ai.Session('gte-small').
// No requiere OpenAI, Gemini ni ninguna API key externa. Corre dentro del
// Edge Runtime (Deno) de Supabase, no en Vercel.

const EMBEDDING_MODEL = 'gte-small';
const EMBEDDING_DIMS = 384;

// En Edge Functions de Supabase:
//   - SUPABASE_URL y SUPABASE_ANON_KEY se inyectan automáticamente (default secrets).
//   - SUPABASE_SECRET_KEYS (JSON auto-inyectado) trae la key actual del proyecto
//     ("default" = la service role / sb_secret_...). Es la forma que recomienda
//     Supabase hoy; la usamos con un fallback seguro.
//   - SERVICE_ROLE_KEY es un secret personal (opcional) por si no está el JSON.
//     NO uses nombres que empiecen con "SUPABASE_" al crear secrets manuales.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';

// Resuelve la key de administración (para REST interno), con prioridad:
//   1) SUPABASE_SECRET_KEYS["default"]  (auto-inyectado, formato moderno)
//   2) secret personal SERVICE_ROLE_KEY (compatibilidad)
const resolveServiceKey = (): string => {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.default === 'string' && parsed.default.length > 10) {
        return parsed.default;
      }
    } catch { /* caer al fallback */ }
  }
  return Deno.env.get('SERVICE_ROLE_KEY') ?? '';
};

const SERVICE_KEY = resolveServiceKey();

const session = new Supabase.ai.Session(EMBEDDING_MODEL);

// PostgREST exige el encabezado `apikey` además de `Authorization`.
const restHeaders = (): Record<string, string> => ({
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
});

// Construye el texto descriptivo de la casa (el mismo que se usará para buscar)
const houseToText = (h: any): string => {
  const parts: string[] = [];
  if (h.title) parts.push(h.title);
  if (h.city) parts.push(`Ubicación: ${h.city}`);
  if (h.style) parts.push(`Estilo: ${h.style}`);
  if (h.description) parts.push(h.description);
  if (Array.isArray(h.features)) parts.push(`Características: ${h.features.join(', ')}`);
  if (Array.isArray(h.amenities)) parts.push(`Amenidades: ${h.amenities.join(', ')}`);
  if (h.bedrooms) parts.push(`${h.bedrooms} dormitorios`);
  if (h.bathrooms) parts.push(`${h.bathrooms} baños`);
  if (h.total_area_m2) parts.push(`${h.total_area_m2}m² de área`);
  if (h.price_estimate_usd) parts.push(`Precio: $${h.price_estimate_usd} USD`);
  if (h.build_status) parts.push(`Estado: ${h.build_status}`);
  if (h.listing_type) parts.push(`Tipo: ${h.listing_type}`);
  return parts.join('. ');
};

const embedAndStore = async (houseId: string): Promise<{ ok: boolean; reason?: string }> => {
  // Leer la casa
  const houseRes = await fetch(
    `${SUPABASE_URL}/rest/v1/houses?id=eq.${houseId}&select=title,city,style,description,features,amenities,bedrooms,bathrooms,total_area_m2,price_estimate_usd,build_status,listing_type`,
    { headers: restHeaders() }
  );
  if (!houseRes.ok) return { ok: false, reason: 'No se pudo leer la casa' };
  const house = await houseRes.json();
  if (!Array.isArray(house) || house.length === 0) return { ok: false, reason: 'Casa no encontrada' };

  const text = houseToText(house[0]);
  if (!text.trim()) return { ok: false, reason: 'Casa sin texto descriptivo' };

  // Generar embedding GRATIS con gte-small (integrado en Supabase)
  const embedding = await session.run(text, { mean_pool: true, normalize: true });
  if (!embedding || !Array.isArray(embedding) || embedding.length !== EMBEDDING_DIMS) {
    return { ok: false, reason: 'Embedding con dimensiones inesperadas' };
  }

  // Guardar en house_embeddings
  const upsertRes = await fetch(
    `${SUPABASE_URL}/rest/v1/house_embeddings?on_conflict=house_id`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SERVICE_KEY,
        'Authorization': `Bearer ${SERVICE_KEY}`,
        'Prefer': 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        house_id: houseId,
        embedding: JSON.stringify(embedding),
        model: EMBEDDING_MODEL,
        updated_at: new Date().toISOString(),
      }),
    }
  );

  return upsertRes.ok
    ? { ok: true }
    : { ok: false, reason: `Supabase upsert: ${upsertRes.status}` };
};

Deno.serve(async (req) => {
  try {
    const { houseId, operation } = await req.json().catch(() => ({}));

    // DELETE: la casa ya no existe en houses → solo borramos su embedding.
    if (operation === 'DELETE' && typeof houseId === 'string' && houseId) {
      const delRes = await fetch(
        `${SUPABASE_URL}/rest/v1/house_embeddings?house_id=eq.${houseId}`,
        { method: 'DELETE', headers: restHeaders() }
      );
      return Response.json({ ok: delRes.ok, action: 'embedding deleted' });
    }

    if (typeof houseId === 'string' && houseId) {
      // Vectorizar (o actualizar) una casa específica (INSERT o UPDATE)
      const r = await embedAndStore(houseId);
      return Response.json({ ok: r.ok, reason: r.reason });
    }

    // Sin houseId: vectorizar todas las pendientes.
    // (Lista las casas y busca cuáles aún no tienen embedding.)
    const [housesRes, existingRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/houses?select=id`, {
        headers: restHeaders(),
      }),
      fetch(`${SUPABASE_URL}/rest/v1/house_embeddings?select=house_id`, {
        headers: restHeaders(),
      }),
    ]);

    const houses = await housesRes.json();
    const existing = await existingRes.json();

    // Si la tabla no existe (o el service role key es inválido), PostgREST
    // devuelve un OBJETO de error {message:...} en vez de un array. Lo
    // detectamos para devolver el motivo real y no un crash raro.
    if (!Array.isArray(existing)) {
      return Response.json({
        ok: false,
        reason: `house_embeddings no devolvió una lista (¿ejecutaste el SQL?): ${JSON.stringify(existing)}`,
      });
    }

    const existingIds = new Set((existing || []).map((e: any) => e.house_id));
    const missing = (houses || []).filter((h: any) => !existingIds.has(h.id));

    let embedded = 0;
    let failed = 0;
    for (const h of missing) {
      const r = await embedAndStore(h.id);
      if (r.ok) embedded++;
      else failed++;
    }

    return Response.json({ ok: true, total: missing.length, embedded, failed });
  } catch (err) {
    return Response.json({ ok: false, reason: String(err) }, { status: 500 });
  }
});