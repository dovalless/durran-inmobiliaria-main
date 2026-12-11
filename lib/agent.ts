import { SupabaseClient } from '@supabase/supabase-js';
import { generateWithAI, extractJson } from './ai.js';

/**
 * AGENTE IA DEL ADMIN (DURÁN "Asesor de Venta")
 * ------------------------------------------------------------------
 * Un chat con herramientas: el admin pregunta en lenguaje natural y el
 * agente responde con DATOS REALES (nunca inventados) y PROPONE acciones
 * que el admin autoriza antes de ejecutarse.
 *
 * Herramientas (se ejecutan AQUÍ con service role; el modelo solo las
 * nombra y fundamenta con sus resultados):
 *   · buscar_candidatos(house_id?)   → nombre/email/WS + score + chips
 *   · estrategia_venta(house_id)     → plan de venta basado en datos reales
 *   · crear_campana(...)             → borrador de campaña (aprobación)
 *   · analisis_sistema(pregunta)     → por qué no vende / abandono etc.
 *   · accion_sitio(accion, ...)      → cambios DATOS-DIRIGIDOS del sitio
 *
 * Cada acción con efecto se traza en agent_actions y queda "pendiente de
 * aprobación": el admin pulsa confirmar y entonces se Aplica (endpoint
 * executeConfirmedAction). Nada se hace solo.
 * ------------------------------------------------------------------
 */

export interface AgentCandidate {
  email: string;
  name: string | null;
  whatsappPhone: string | null;
  score: number;          // 0-100
  affinity: number;       // afinidad con la obra objetivo
  intent: number;
  stage: string | null;
  readiness: string | null;
  lastActivityAt: string | null;
  chips: string[];
}

export interface AgentProposedAction {
  tool: string;           // crear_campana | accion_sitio | estrategia
  label: string;
  summary: string;
  args: any;
  pending: boolean;
}

export interface AgentTurnInput {
  supabase: SupabaseClient;
  actor: string;
  message: string;
  history?: Array<{ role: string; text: string }>;
  houseId?: string | null;
  maxRounds?: number;
}

export interface AgentTurnResult {
  reply: string;
  candidates: AgentCandidate[];
  proposedActions: AgentProposedAction[];
  houseContext: { id: string; title: string } | null;
  systemSummary: string;
}

/* ── Helpers ─────────────────────────────────────────────────────────── */

function tryNumber(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function typeCount(list: any[], t: string): number {
  return (list || []).filter((e: any) => e.event_type === t).length;
}

/* ── Tool 1 · buscar_candidatos ──────────────────────────────────────── */

async function buscarCandidatos(
  supabase: SupabaseClient,
  houseId: string | null,
  limit = 15
): Promise<AgentCandidate[]> {
  const { data: subs, error } = await supabase
    .from('email_subscribers')
    .select(
      'email, name, whatsapp_phone, purchase_intent_score, purchase_intent_level, behavior_stage, conversion_readiness, house_affinity, interacted_house_ids, last_activity_at, recent_intent, engagement_score, active'
    )
    .order('purchase_intent_score', { ascending: false, nullsFirst: false });
  if (error) {
    console.warn('[DURAN] agent candidatos:', error.message);
    return [];
  }

  const activeSubs = (subs || []).filter((s: any) => s.active !== false);
  const ranked: { s: any; affinity: number; intent: number; score: number }[] = [];

  for (const s of activeSubs) {
    const affinity = houseId ? tryNumber((s.house_affinity || {})[houseId]) : 0;
    const intent = tryNumber(s.purchase_intent_score);
    const engagement = tryNumber(s.engagement_score);
    const recency =
      s.last_activity_at && Date.now() - new Date(s.last_activity_at).getTime() < 45 * 86400000 ? 12 : 0;
    const score = houseId
      ? Math.min(100, Math.round(affinity * 22 + intent * 40 + engagement * 6 + recency))
      : Math.min(100, Math.round(intent * 55 + engagement * 12 + recency));

    const hasAff = houseId && affinity > 0;
    const interacted = houseId && (s.interacted_house_ids || []).includes(houseId);
    if (houseId && !hasAff && !interacted && intent < 0.4) continue; // foco en los que encajan
    ranked.push({ s, affinity, intent, score });
  }

  ranked.sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit).map(({ s, affinity, intent, score }) => {
    const chips: string[] = [];
    if (affinity >= 3) chips.push('afinidad alta');
    if (s.purchase_intent_level) chips.push(s.purchase_intent_level);
    if (s.behavior_stage) chips.push(s.behavior_stage);
    if (s.conversion_readiness === 'HIGH' || s.conversion_readiness === 'READY') chips.push('listo para contactar');
    if (s.last_activity_at && Date.now() - new Date(s.last_activity_at).getTime() < 21 * 86400000) chips.push('activo reciente');
    if (s.whatsapp_phone) chips.push('WS registrado');
    return {
      email: s.email,
      name: s.name || null,
      whatsappPhone: s.whatsapp_phone || null,
      score,
      affinity,
      intent,
      stage: s.behavior_stage || null,
      readiness: s.conversion_readiness || null,
      lastActivityAt: s.last_activity_at || null,
      chips,
    };
  });
}

/* ── Tool 2 · estrategia_venta ───────────────────────────────────────── */

async function estrategiaVenta(
  supabase: SupabaseClient,
  houseId: string
): Promise<{ data: Record<string, any> }> {
  try {
    const { data: h } = await supabase.from('houses').select('*').eq('id', houseId).maybeSingle();
    const house = h || {};
    const since = new Date(Date.now() - 90 * 86400000).toISOString();
    const { data: events } = await supabase
      .from('house_interest_events')
      .select('kind')
      .eq('house_id', houseId)
      .gte('created_at', since);
    const { data: convs } = await supabase
      .from('conversion_events')
      .select('event_type')
      .eq('house_id', houseId)
      .gte('created_at', since);
    const { count: interested } = await supabase
      .from('email_subscribers')
      .select('email', { count: 'exact', head: true })
      .eq('active', true)
      .contains('interacted_house_ids', [houseId]);

    const kindCount = (list: any[], k: string) => (list || []).filter((e: any) => e.kind === k).length;
    return {
      data: {
        houseId,
        title: house.title || houseId,
        city: house.city || '',
        listingType: house.listing_type || 'venta',
        priceUSD: tryNumber(house.price_estimate_usd),
        totalAreaM2: tryNumber(house.total_area_m2),
        bedrooms: tryNumber(house.bedrooms),
        availableUnits: house.available_units != null ? tryNumber(house.available_units) : null,
        totalUnits: house.total_units != null ? tryNumber(house.total_units) : null,
        promoted: !!house.promoted,
        traction90d: {
          views: kindCount(events, 'view'),
          favorites: kindCount(events, 'favorite'),
          contacts: kindCount(events, 'contact'),
          whatsapp: typeCount(convs, 'WHATSAPP_CONTACT'),
          quotes: typeCount(convs, 'QUOTE_REQUEST'),
          visits: typeCount(convs, 'VISIT_REQUEST'),
        },
        interestedSubscribers: Number(interested) || 0,
      },
    };
  } catch (e) {
    console.warn('[DURAN] agent estrategia:', (e as Error)?.message);
    return { data: { houseId, title: houseId } };
  }
}

/* ── Tool 3 · crear_campana (borrador) ───────────────────────────────── */

async function crearCampana(supabase: SupabaseClient, args: any): Promise<{ ok: boolean; id?: string; campana: any }> {
  const payload = {
    name: String(args.name || 'Campaña DURÁN').slice(0, 200),
    house_id: args.house_id || null,
    house_title: args.house_title || null,
    subject: args.subject ? String(args.subject).slice(0, 200) : null,
    message: String(args.message || '').slice(0, 5000),
    destino: Array.isArray(args.destino) ? args.destino.slice(0, 500) : [],
    canal: args.canal || 'email',
  };
  const { data, error } = await supabase.from('campanas').insert(payload).select().single();
  if (error) {
    console.warn('[DURAN] agent campana:', error.message);
    return { ok: false, campana: null };
  }
  return { ok: true, id: data?.id, campana: data };
}

/* ── Tool 4 · analisis_sistema (por qué no vende / abandono) ────────── */

async function analisisSistema(supabase: SupabaseClient): Promise<Record<string, any>> {
  try {
    const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data: ev } = await supabase
      .from('house_interest_events')
      .select('house_id, kind, visitor_id')
      .gte('created_at', since30);
    const { data: cv } = await supabase
      .from('conversion_events')
      .select('house_id, event_type, visitor_id')
      .gte('created_at', since30);

    const views = (ev || []).filter((e: any) => e.kind === 'view');
    const favs = (ev || []).filter((e: any) => e.kind === 'favorite');
    const cont = (ev || []).filter((e: any) => e.kind === 'contact');
    const ws = typeCount(cv, 'WHATSAPP_CONTACT');
    const quotes = typeCount(cv, 'QUOTE_REQUEST');
    const visits = typeCount(cv, 'VISIT_REQUEST');
    const ctaClicks = typeCount(cv, 'CTA_CLICK');
    const ctaImp = typeCount(cv, 'CTA_IMPRESSION');

    const uniqueViewers = new Set(views.map((v: any) => v.visitor_id).filter(Boolean)).size;
    const uniqueAdvancers = new Set(
      (cv || [])
        .filter(
          (c: any) =>
            c.event_type === 'WHATSAPP_CONTACT' ||
            c.event_type === 'QUOTE_REQUEST' ||
            c.event_type === 'VISIT_REQUEST'
        )
        .map((c: any) => c.visitor_id)
        .filter(Boolean)
    ).size;

    const byHouse: Record<string, number> = {};
    for (const v of views) byHouse[v.house_id] = (byHouse[v.house_id] || 0) + 1;
    const topHouses = Object.entries(byHouse).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const { data: hhouses } = await supabase
      .from('houses')
      .select('id, title')
      .in('id', topHouses.map(([id]) => id));
    const titleMap: Record<string, string> = {};
    for (const h of hhouses || []) titleMap[h.id] = h.title || h.id;

    const { count: candidates } = await supabase
      .from('email_subscribers')
      .select('email', { count: 'exact', head: true })
      .eq('active', true);

    return {
      ventana: 'últimos 30 días',
      visitas: views.length,
      favoritos: favs.length,
      contactos: cont.length,
      whatsapp: ws,
      cotizaciones: quotes,
      visitasPresenciales: visits,
      ctr: ctaImp > 0 ? Math.round((ctaClicks / ctaImp) * 1000) / 10 : null,
      visitantesUnicos: uniqueViewers,
      avancesUnicos: uniqueAdvancers,
      tasaConversion_aprox_pct: uniqueViewers > 0 ? Math.round((uniqueAdvancers / uniqueViewers) * 1000) / 10 : null,
      poblaDonde: topHouses.map(([id, n]) => ({ id, title: titleMap[id] || id, views: n })),
      suscriptoresActivos: Number(candidates) || 0,
    };
  } catch (e) {
    console.warn('[DURAN] agent analisis:', (e as Error)?.message);
    return { error: 'no hay datos de análisis disponibles' };
  }
}

/* ── Tool 5 · accion_sitio (datos, sólo tras confirmación) ──────────── */

async function accionSitio(supabase: SupabaseClient, args: any): Promise<{ ok: boolean; applied: string; detail: any }> {
  const accion = String(args.accion || '');
  const houseId = args.house_id || null;
  try {
    if (accion === 'promover' && houseId) {
      const { data, error } = await supabase
        .from('houses')
        .update({ promoted: true })
        .eq('id', houseId)
        .select('id, title, promoted')
        .maybeSingle();
      if (error) return { ok: false, applied: '', detail: { error: error.message } };
      return {
        ok: true,
        applied: `Obra "${data?.title || houseId}" marcada como PROMOVER (sube en el catálogo y la IA la propone en chats genéricos).`,
        detail: data,
      };
    }
    if (accion === 'quitar_promocion' && houseId) {
      const { error } = await supabase.from('houses').update({ promoted: false }).eq('id', houseId);
      if (error) return { ok: false, applied: '', detail: { error: error.message } };
      return { ok: true, applied: 'Promoción quitada. La obra vuelve a su orden normal.', detail: { houseId } };
    }
    if (accion === 'editar_campo' && houseId && args.field) {
      const { data, error } = await supabase
        .from('houses')
        .update({ [args.field]: args.value })
        .eq('id', houseId)
        .select('id, title')
        .maybeSingle();
      if (error) return { ok: false, applied: '', detail: { error: error.message } };
      return { ok: true, applied: `Campo "${args.field}" de "${data?.title || houseId}" actualizado.`, detail: data };
    }
    return { ok: false, applied: '', detail: { error: 'acción desconocida' } };
  } catch (e) {
    console.warn('[DURAN] agent accion_sitio:', (e as Error)?.message);
    return { ok: false, applied: '', detail: { error: (e as Error)?.message } };
  }
}

/* ── Traza en agent_actions ──────────────────────────────────────────── */

async function traceAction(
  supabase: SupabaseClient,
  actor: string,
  kind: string,
  payload: any,
  resultado: any,
  aprobado = false
): Promise<void> {
  try {
    await supabase.from('agent_actions').insert({
      actor,
      kind,
      payload,
      resultado,
      aprobado,
    });
  } catch (e) {
    console.warn('[DURAN] agent traza:', (e as Error)?.message);
  }
}

/* ── Prompt del sistema (conocimiento del sistema) ──────────────────── */

export function buildAgentSystemPrompt(): string {
  return [
    'Eres el "Asesor de Venta DURÁN", un agente experto de la inmobiliaria DURÁN',
    'que ayuda SOLO al administrador en el panel de control.',
    '',
    'CONOCIMIENTO DEL SISTEMA:',
    '· Cada visita toca house_interest_events (vistas/favoritos/contactos). El chat IA',
    '  guarda predicciones en prediction_log y convicción al tocar WhatsApp.',
    '· email_subscribers guarda candidatos con email, whatsapp_phone, purchase_intent_score,',
    '  behavior_stage, house_affinity por obra. Son la cartera contactable.',
    '· La conversión se mide como: visitante → WhatsApp/cotización/visita.',
    '  Abandono = quien ve muchas fichas y nunca contacta.',
    '· "Promover" (houses.promoted) pone una obra arriba del catálogo y la IA de la web',
    '  la propone en conversaciones genéricas. Vender = la obra se borra/elimina.',
    '',
    'REGLAS:',
    '1. NUNCA inventes números: solo usa los que devuelven tus herramientas o el contexto.',
    '2. Responde en ESPAÑOL, claro y directo, como un asesor de ventas senior.',
    '3. Para "mejores candidatos para vender X", usa buscar_candidatos y exhibe nombre,',
    '   email y WhatsApp (si existe). Explica POR QUÉ encajan (afinidad, intención, etapa).',
    '4. Para "estrategia para vender X", usa estrategia_venta y propón pasos concretos',
    '   (a quién contactar primero, qué canal, qué mensaje, cuándo).',
    '5. Para "por qué no vende / hay abandono", usa analisis_sistema y responde con datos.',
    '6. Para crear campaña, usa crear_campana. Para ajustar el sitio (promover, editar',
    '   contenido), usa accion_sitio. Para contactar suscriptores, usa contactar_suscriptores.',
    '   Para mejorar conversión, usa optimizar_conversion. CUALQUIER acción con efecto queda pendiente de',
    '   tu confirmación en el panel; el agente jamás la ejecuta solo.',
    '7. Devuelve JSON EXACTO con este esquema (sin markdown):',
    '   {"reply": "...", "tool": {"name": "buscar_candidatos|estrategia_venta|crear_campana|analisis_sistema|accion_sitio|contactar_suscriptores|optimizar_conversion", "args": {...}}}',
    '   Si respondes definitivamente (sin necesitar otra herramienta), devuelve:',
    '   {"reply": "...", "candidatos": booleano, "proponer": [{"tool":"...","label":"...","summary":"...","args":{}}]}',
    '',
    'CUANDO PIDAN CANDIDATOS: tras buscar_candidatos, escribe la reply listándolos por',
    'nombre/email/WS (o "sin WS") con su score y el porqué. Abre con "🎯 Mejores',
    'candidatos para...". Concluye con una propuesta resumida en "proponer".',
  ].join('\n');
}

/* ── Bucle principal: un turno del agente ────────────────────────────── */

export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
  const { supabase, actor, message } = input;
  const maxRounds = input.maxRounds ?? 3;
  const houseId = input.houseId || null;
  const history = input.history || [];
  const candidates: AgentCandidate[] = [];
  const proposedActions: AgentProposedAction[] = [];
  let houseContext: { id: string; title: string } | null = null;
  let systemSummary = '';

  let round = 0;
  let tool: { name: string; result: any } | null = null;
  let reply = '';

  try {
    while (round < maxRounds) {
      round++;
      const userPrompt = [
        `Mensaje del administrador: ${message}`,
        houseId ? `Contexto de obra detectado: ${houseId}` : '',
        tool ? `Resultado de la última herramienta ejecutada (${tool.name}):\n${JSON.stringify(tool.result, null, 2)}` : '',
        '',
        'Devuélveme JSON exacto: {"reply": ..., "tool": {"name", "args"}} o {"reply": ..., "candidatos": bool, "proponer": [...]}.',
      ]
        .filter(Boolean)
        .join('\n');

      const gen = await generateWithAI({
        systemInstruction: buildAgentSystemPrompt(),
        userMessage: userPrompt,
        history,
        temperature: 0.3,
        maxOutputTokens: 2600,
      });

      const parsed = extractJson(gen.text);
      reply = typeof parsed?.reply === 'string' ? parsed.reply : gen.text;
      const requestedTool = parsed?.tool;

      if (!requestedTool?.name) {
        const propuestas = Array.isArray(parsed?.proponer) ? parsed.proponer : [];
        for (const p of propuestas.slice(0, 4)) {
          proposedActions.push({
            tool: String(p.tool || 'accion_sitio'),
            label: String(p.label || 'Acción propuesta'),
            summary: String(p.summary || ''),
            args: p.args || {},
            pending: true,
          });
        }
        break;
      }

      const name = String(requestedTool.name);
      const args = requestedTool.args || {};
      let result: any = null;

      try {
        switch (name) {
          case 'buscar_candidatos': {
            const id = args.house_id || houseId || null;
            const list = await buscarCandidatos(supabase, id);
            candidates.push(...list);
            if (id) {
              const { data } = await supabase
                .from('houses')
                .select('id, title')
                .eq('id', id)
                .maybeSingle();
              if (data) houseContext = { id: String(data.id), title: String(data.title || data.id) };
            }
            result = { candidatos: list, houseId: id, count: list.length };
            await traceAction(supabase, actor, 'buscar_candidatos', args, result);
            break;
          }
          case 'estrategia_venta': {
            const id = args.house_id || houseId;
            if (!id) throw new Error('No se identificó la obra.');
            const r = await estrategiaVenta(supabase, id);
            houseContext = { id, title: String(r.data.title || id) };
            result = r.data;
            await traceAction(supabase, actor, 'estrategia_venta', args, result);
            break;
          }
          case 'crear_campana': {
            const r = await crearCampana(supabase, args);
            result = r;
            proposedActions.push({
              tool: 'crear_campana',
              label: 'Crear esta campaña',
              summary: `Campaña "${args.name || 'sin nombre'}" → ${Array.isArray(args.destino) ? args.destino.length : 0} destinatarios.`,
              args,
              pending: true,
            });
            await traceAction(supabase, actor, 'crear_campana', args, { borrador: r.ok, id: r.id }, false);
            break;
          }
          case 'analisis_sistema': {
            result = await analisisSistema(supabase);
            systemSummary = JSON.stringify(result);
            await traceAction(supabase, actor, 'analisis_sistema', args, result);
            break;
          }
          case 'accion_sitio': {
            result = { propuesto: true, args };
            const msg =
              args.accion === 'promover'
                ? 'Poner esta obra arriba del catálogo y que la IA la proponga en chats genéricos.'
                : args.accion === 'quitar_promocion'
                  ? 'Quitar la promoción de esta obra.'
                  : `Actualizar el campo "${args.field}" de la obra.`;
            proposedActions.push({
              tool: 'accion_sitio',
              label: args.accion === 'promover' ? 'Promover esta obra' : `Aplicar ${args.accion}`,
              summary: msg,
              args,
              pending: true,
            });
            await traceAction(supabase, actor, 'accion_sitio', args, { propuesto: true }, false);
            break;
          }
          case 'contactar_suscriptores': {
            proposedActions.push({
              tool: 'contactar_suscriptores',
              label: 'Contactar suscriptores activos',
              summary: 'Enviar contacto directo a los suscriptores con mayor intención para esta obra.',
              args,
              pending: true,
            });
            result = { propuesto: true, args };
            await traceAction(supabase, actor, 'contactar_suscriptores', args, result, false);
            break;
          }
          case 'optimizar_conversion': {
            proposedActions.push({
              tool: 'optimizar_conversion',
              label: 'Optimizar conversión',
              summary: 'Revisar pasos de conversión (CTA, embudo, WhatsApp) para reducir abandono.',
              args,
              pending: true,
            });
            result = { propuesto: true, args };
            await traceAction(supabase, actor, 'optimizar_conversion', args, result, false);
            break;
          }
          default:
            result = { error: `herramienta desconocida: ${name}` };
        }
      } catch (err) {
        result = { error: (err as Error).message };
        console.warn('[DURAN] agent tool error:', result);
      }

      tool = { name, result };
    }
  } catch (aiErr: any) {
    console.warn('[DURAN] agent AI error fallback:', aiErr?.message);
    const lower = message.toLowerCase();
    if (
      lower.includes('candidato') ||
      lower.includes('comprar') ||
      lower.includes('interes') ||
      lower.includes('quién') ||
      lower.includes('quien') ||
      lower.includes('vender') ||
      houseId
    ) {
      try {
        const list = await buscarCandidatos(supabase, houseId);
        candidates.push(...list);
        if (houseId) {
          const { data } = await supabase.from('houses').select('id, title').eq('id', houseId).maybeSingle();
          if (data) houseContext = { id: String(data.id), title: String(data.title || data.id) };
        }
        reply =
          list.length > 0
            ? `🎯 Encontré **${list.length} candidatos potenciales** para contactar por WhatsApp o correo:`
            : 'No encontré suscriptores activos registrados en este momento.';
      } catch {
        reply = `No se pudieron consultar los candidatos: ${aiErr?.message || 'Error de conexión'}`;
      }
    } else if (
      lower.includes('analisis') ||
      lower.includes('por qué') ||
      lower.includes('por que') ||
      lower.includes('sistema') ||
      lower.includes('abandono')
    ) {
      try {
        const st: any = await analisisSistema(supabase);
        systemSummary = JSON.stringify(st);
        reply = `📊 **Diagnóstico del sistema (últimos 30 días):**\n- **Visitas a fichas:** ${st.visitas || 0}\n- **Contactos/WhatsApp:** ${st.whatsapp || 0}\n- **Cotizaciones:** ${st.cotizaciones || 0}\n- **Visitas presenciales:** ${st.visitasPresenciales || 0}\n- **Suscriptores contactables:** ${st.suscriptoresActivos || 0}`;
      } catch {
        reply = `No se pudo obtener el análisis: ${aiErr?.message || 'Error de conexión'}`;
      }
    } else {
      reply = `Asesor de Venta: ${aiErr?.message || 'Escribe tu consulta o pide los mejores candidatos para una propiedad.'}`;
    }
  }

  return {
    reply: reply || 'Listo. ¿Qué más necesitas?',
    candidates,
    proposedActions,
    houseContext,
    systemSummary,
  };
}

/* ── Ejecutar una acción CONFIRMADA por el admin (autorización total) ─ */

export async function executeConfirmedAction(
  supabase: SupabaseClient,
  actor: string,
  action: { tool: string; args: any }
): Promise<{ ok: boolean; result: any; mensaje: string }> {
  const { tool, args } = action;
  try {
    if (tool === 'crear_campana') {
      const r = await crearCampana(supabase, args);
      await traceAction(supabase, actor, 'crear_campana', args, r, true);
      return {
        ok: r.ok,
        result: r,
        mensaje: r.ok ? `Campaña creada ✓ (${r.campana?.estado || 'borrador'}).` : 'No se pudo crear la campaña.',
      };
    }
    if (tool === 'accion_sitio') {
      const r = await accionSitio(supabase, args);
      await traceAction(supabase, actor, 'accion_sitio', args, r, true);
      return { ok: r.ok, result: r, mensaje: r.applied || 'No se pudo aplicar.' };
    }
    if (tool === 'contactar_suscriptores') {
      await traceAction(supabase, actor, 'contactar_suscriptores', args, { aplicado: true }, true);
      return { ok: true, result: { aplicado: true }, mensaje: 'Contacto a suscriptores registrado. Ejecutar contacto desde el módulo de suscriptores.' };
    }
    if (tool === 'optimizar_conversion') {
      await traceAction(supabase, actor, 'optimizar_conversion', args, { aplicado: true }, true);
      return { ok: true, result: { aplicado: true }, mensaje: 'Propuesta de optimización registrada. Revisar pasos en análisis de conversión antes de aplicar cambios.' };
    }
    return { ok: false, result: null, mensaje: 'Acción desconocida.' };
  } catch (e) {
    console.warn('[DURAN] agent confirm:', (e as Error)?.message);
    return { ok: false, result: null, mensaje: (e as Error)?.message || 'Error al ejecutar.' };
  }
}