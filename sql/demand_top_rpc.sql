-- ============================================================
-- DURÁN Inmobiliaria · DEMANDA GLOBAL (aprendizaje agregado)
--
-- Objetivo: saber qué obras están "funcionando" para el conjunto
-- de visitantes (agregado anónimo) y dárselo al Asesor IA como
-- señal de confianza social al persuadir — SIN reemplazar el
-- expediente (muñeco) de cada cliente particular.
--
-- Eficiencia: el ranking se computa EN POSTGRES y devuelve solo
-- unas pocas filas (top). Nada de enviar los eventos al servidor,
-- ni cómputo pesado, ni tablas nuevas (usa las que ya existen:
-- house_interest_events + conversion_events).
--
-- ES IDEMPOTENTE: se puede ejecutar varias veces sin error.
-- Ejecuta este script en el SQL Editor de Supabase.
-- ============================================================

-- ============================================================
-- Función RPC: get_top_demand(p_days, p_limit)
-- Se llama desde el serverless:
--   supabase.rpc('get_top_demand', { p_days: 30, p_limit: 6 })
-- Devuelve las N obras más demandadas (0-100) con conteos reales
-- y una frase honesta de "por qué" (la señal dominante).
--
-- SECURITY DEFINER + search_path fijo: la función corre como el
-- dueño (ve todos los eventos aun con RLS) pero SOLO expone
-- AGREGADOS (conteos por obra) — nunca datos de un cliente concreto.
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_top_demand(
  p_days  integer DEFAULT 30,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (
  house_id  text,
  score     integer,
  views     bigint,
  favorites bigint,
  contacts  bigint,
  whatsapps bigint,
  quotes    bigint,
  visits    bigint,
  reason    text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH ev AS (
    -- Interés (vistas/favoritos/contactos) + conversión (whatsapp/cotización/visita).
    -- SOLO casas VIVAS del catálogo (JOIN a houses): si vendes/borras una obra,
    -- deja de contarse al instante y el top lo toma la que le sigue. Sus eventos
    -- históricos quedan, pero ya no influyen en la demanda ni en las recomendaciones.
    SELECT e.house_id, e.kind AS tipo
      FROM public.house_interest_events e
      JOIN public.houses h ON h.id = e.house_id
     WHERE e.created_at >= NOW() - make_interval(days => p_days)
    UNION ALL
    SELECT c.house_id, c.event_type AS tipo
      FROM public.conversion_events c
      JOIN public.houses h ON h.id = c.house_id
     WHERE c.created_at >= NOW() - make_interval(days => p_days)
  ),
  agg AS (
    SELECT
      house_id,
      COUNT(*) FILTER (WHERE tipo = 'view')             AS views,
      COUNT(*) FILTER (WHERE tipo = 'favorite')         AS favorites,
      COUNT(*) FILTER (WHERE tipo = 'contact')          AS contacts,
      COUNT(*) FILTER (WHERE tipo = 'WHATSAPP_CONTACT') AS whatsapps,
      COUNT(*) FILTER (WHERE tipo = 'QUOTE_REQUEST')    AS quotes,
      COUNT(*) FILTER (WHERE tipo = 'VISIT_REQUEST')    AS visits
    FROM ev
    WHERE house_id IS NOT NULL AND house_id <> ''
    GROUP BY house_id
  ),
  scored AS (
    SELECT *,
           1*views + 2*favorites + 3*contacts + 5*whatsapps + 7*quotes + 10*visits AS raw
    FROM agg
  ),
  maxed AS (SELECT GREATEST(MAX(raw), 1) AS m FROM scored),
  ranked AS (
    SELECT
      s.house_id,
      ROUND(100.0 * s.raw / maxed.m)::int AS score,
      s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits,
      CASE
        WHEN s.visits     > 0 AND s.visits     = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.visits::text     || ' solicitud(es) de visita'
        WHEN s.quotes     > 0 AND s.quotes     = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.quotes::text     || ' cotización(es)'
        WHEN s.whatsapps  > 0 AND s.whatsapps  = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.whatsapps::text  || ' consulta(s) por WhatsApp'
        WHEN s.contacts   > 0 AND s.contacts   = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.contacts::text   || ' contacto(s)'
        WHEN s.favorites  > 0 AND s.favorites  = GREATEST(s.views, s.favorites, s.contacts, s.whatsapps, s.quotes, s.visits) THEN s.favorites::text  || ' favorito(s)'
        ELSE s.views::text || ' vista(s)'
      END AS reason
    FROM scored s CROSS JOIN maxed
  )
  SELECT house_id, score, views, favorites, contacts, whatsapps, quotes, visits, reason
    FROM ranked
   ORDER BY score DESC, (whatsapps + 2*quotes + 3*visits) DESC, views DESC
   LIMIT p_limit;
$$;

-- Permitimos que la llame cualquier rol (anon/authenticated/service_role).
GRANT EXECUTE ON FUNCTION public.get_top_demand(integer, integer) TO anon, authenticated, service_role;

-- ============================================================
-- Verificación: debe devolver hasta 6 filas (o 0 si no hay eventos).
--   SELECT * FROM public.get_top_demand(30, 6);
-- ============================================================