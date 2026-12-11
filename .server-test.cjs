// DRY-RUN: lista el bucket house-images y suma el peso real (no modifica nada).
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

function loadEnv(path) {
  const out = {};
  try {
    const txt = fs.readFileSync(path, 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)="?([^"\n]*)"?\s*$/);
      if (m) out[m[1]] = m[2];
    }
  } catch {}
  return out;
}

(async () => {
  const env = { ...loadEnv('.env'), ...process.env };
  const url = env.SUPABASE_URL || process.env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) { console.error('Faltan SUPABASE_URL/SERVICE_KEY'); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });

  for (const prefix of ['houses', 'logo']) {
    const { data, error } = await sb.storage.from('house-images').list(prefix, {
      limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' },
    });
    if (error) { console.error(`ERROR listando ${prefix}:`, error.message); continue; }
    let total = 0, count = 0, big = 0, small = 0;
    for (const f of data) {
      const size = f.metadata?.size ?? 0;
      total += size;
      count++;
      if (size > 500 * 1024) big++; else small++;
    }
    console.log(`[${prefix}] archivos=${count} total=${(total/1024/1024).toFixed(1)} MB  (>500KB: ${big}, <=500KB: ${small})`);
  }
})().catch((e) => { console.error(e); process.exit(1); });