# Inmobiliaria DURÁN — Obras Llave en Mano

Web de la inmobiliaria DURÁN: catálogo de residencias llave en mano, buscador inteligente,
simulador de presupuestos, ficha técnica por obra y un **Asesor Inmobiliario IA** integrado.

---

## Stack

- **Frontend:** React 19 + Vite 6 + Tailwind CSS 4 (SPA con landing, catálogo y panel admin).
- **Backend:** Express (`server.ts`) para desarrollo local + **Vercel Serverless Functions** (`api/*.ts`) para producción.
- **Datos:** Supabase (Postgres + pgvector + Storage) con Row Level Security.
- **IA:** Gemini (principal) + OpenRouter (respaldo automático), usando `fetch` nativo (sin SDK ESM).
- **Vectorización:** pgvector + modelo gratuito integrado `gte-small` (384 dims) via Supabase Edge Functions.
- **Renderizado:** WebGL/3D decorativo (three / ogl) solo donde se importa.

---

## Rediseño de la portada — Lujo Editorial (2026-09-12)

Cambio de look de la página inicial (`src/App.tsx`) de un estilo glass azul genérico a un
**lujo editorial**: fotografía real grande como protagonista, paleta crema/ivory + charcoal
con el azul cobalto DURÁN `#0214a4` como **acento** y bronce/dorado como acento secundario,
y ritmo chiaroscuro (hero claro → marquee oscuro → empresa clara → proceso crema → servicios
oscuros → contacto claro → footer oscuro).

- **Sistema visual:** fondos `#f6f0e4/#fdf8ef/#f3ecdb` (claros) y `#131416/#0d0e10` (oscuros);
  dorado `#c9a35f/#8c6d3f/#e0c078`. Tipografía: Playfair Display (display), Space Grotesk
  (labels), Cinzel (métricas gigantes). Se eliminan BlurText duplicado, el vidrio glass
  monótono, los gradientes azules repetidos en CTAs y el glow ambiental `aura-background`.
- **Fotografía de Servicios editable desde admin:** 2 columnas nuevas `services_image_url` y
  `services_image_url_2` en `site_settings` (migración `sql/site_settings_services_images.sql`,
  idempotente). En el panel "Portada" hay un bloque compacto para subir/pegar cada foto. Si
  una queda vacía, la portada cae automáticamente a la **obra real del catálogo** (galería de
  `houses`) y, si no hay catálogo, a un panel tipográfico editorial (nunca stock Unsplash).
- **Auth en la portada:** se portan `UserAvatarButton` + `AuthModal` (ya existentes del
  catálogo, `src/lib/customer-auth.ts`) al header de la landing y se añade un bloque CTA
  "Registrarse / Iniciar sesión" en el hero (guardar favoritos · recibir alertas). La sesión
  es compartida con el catálogo (localStorage `duran_customer_session_v1`).
- **Mini-formulario "Solicitar asesoría"** en la sección de contacto: nombre + WhatsApp abren
  WhatsApp con el mensaje precargado (`buildWaMe` de `src/lib/conversion.ts`) → captura el
  lead real, sin backend nuevo.
- **Métricas sin duplicar:** el hero conserva +450 / 10 Años / A+; el marquee oscuro muestra
  solo las 3 distintas (100% · 30 Días · +15).
- **Rendimiento:** se respetan los kill-switches de `src/index.css` (sin backdrop-filter
  masivo ni mix-blend; se usan `couture-card`/`marquee-track` existentes). Nota: `.gradient-gold`
  histórico sigue siendo azul; el dorado real son utilidades arbitrarias de Tailwind en `App.tsx`.

---

## Centro de Mando — 2ª ola (2026-09-12)

Segundo lote de mejoras: el carrusel de Servicios ahora se alimenta de una **obra real**
elegida desde el admin, el **email de leads calientes queda desactivado** (todo se ve en el
panel), y el detalle de **suscriptores y propiedades** gana la info completa recolectada y
**gráficas avanzadas y animadas** (tendencia diaria real, donas, medidores y rankings).

### Carrusel de Servicios por obra (en vez de 2 fotos manuales)

- **Admin → Portada → "Carrusel de la sección Servicios":** selector de obra (patrón idéntico
  al de la obra destacada del hero). Al elegirla, su **galería completa** (`house.galleryImages`
  + `heroImage`) pasa a ser el carrusel de la portada, con auto-giro cada 5 s, flechas en hover,
  puntos dorados y caption con el nombre de la obra y contador `01 / N`.
- Nueva columna `services_gallery_property_id` en `site_settings` (migración
  `sql/site_settings_services_carousel.sql`, idempotente). Sin la migración, el código degrada
  solo (cae a las fotos legacy o a obra real del catálogo, nunca rompe).
- Las **fotos manuales** (`services_image_url` / `_2`) se conservan como **fallback legacy**
  dentro de "Opciones avanzadas" (colapsado) en el mismo panel, por compatibilidad.

### Sin Gmail por leads calientes (solo panel admin)

- `sendAdvisorAlert` en `server.ts` queda **desactivado** (no-op que devuelve `true`): ya no se
  envía correo ni aviso por WhatsApp a quien sea por cada lead caliente. La firma, el dedupe y el
  contrato de `/api/lead-alert` se conservan intactos (el frontend es fire-and-forget).
- Los leads calientes **siguen viéndose** en Admin → Leads → "Leads calientes" (alimentado por
  `/api/admin-analytics`). Para reactivar el aviso, restaura el cuerpo comentado de la función.

### Detalle de propiedad con gráficas avanzadas y animadas

- El backend **`api/admin-property-stats.ts`** ahora agrega `created_at` en los eventos de
  interés y de conversión y devuelve **`trend`**: la tendencia diaria real por propiedad
  (`{ fecha, vistas, contactos, favoritos, whatsapp, cotización, visita }`, asc por día).
- En el detalle (Admin → Propiedades → clic en una obra): 2 **Áreas** animadas de tendencia
  diaria (vistas azul / contactos índigo), una **Dona** "Mix de canales" (whatsapp/cotización/
  visita/favoritos) con legend, y un **ranking gráfico** (`BarList`) de los suscriptores
  interesados por afinidad junto al listado con avatares.

### Detalle de suscriptor: info completa + micro-gráficas

- El panel de detalle (Admin → Suscriptores → clic) ahora muestra el **callout de la próxima
  acción recomendada (NBA)** traducida, el bloque **"Preferencias recolectadas"** (estilos,
  zonas, presupuesto, habitaciones en chips) que ya viajaba en la API pero no se pintaba, un
  **medidor radial (RadialGauge)** de la fuerza de intención y un **`BarList`** de afinidad por
  propiedad (top 5).

### Migración pendiente

Ejecutar una vez en Supabase → SQL Editor: `sql/site_settings_services_carousel.sql`.
Sin ella, la columna nueva no existe y el código degrada automáticamente (sin romper).

---

## Véndeme esta casa + muñeco enriquecido + catálogo recomendado (2026-09-13)

Tres mejoras que comparten un principio: **aditivas y con degradación suave**. Si
una tabla o una columna aún no existe en la base, el sitio se comporta
exactamente como antes; nada nuevo rompe lo que ya funciona.

### Muñeco más preciso (`search_events`)

El Asesor IA ya conocía el comportamiento directo (vistas, favoritos, contactos,
comparaciones pedidas por chat). Ahora también registra lo que cada visitante
hace en el catálogo **sin tocar ninguna ficha**:

| Evento | Se registra cuando… | Qué alimenta del perfil |
|---|---|---|
| `kind='search'` | escribes en el buscador y te detienes ~600 ms | ciudad, estilo, presupuesto derivados del texto |
| `kind='filter'` | cambias ciudad/estilo/precio/m²/habitaciones | preferencias de ciudad, estilo, recámaras y rango de precio |
| `kind='compare'` | abres el comparador | señal `compare` por cada casa comparada |

- **Debounce 600 ms** e ignora la primera carga de la página → no registra ruido.
- **Fire-and-forget** (`void` + try/catch en `recordSearchEvent`): si la tabla
  falla, el catálogo sigue igual.
- El servidor (`api/ai-search.ts`) los lee (3 meses) y los pasa como inputs que
  el motor de conversión ya entiende (`cities`, `styles`, `bedrooms`,
  `budget{min,max,mid}`, señal `compare`) → el muñeco se vuelve **más preciso,
  sobre todo para quien aún no ha hecho clic en ninguna propiedad**.
- SQL: sección 4 de `sql/predictive_system_master.sql` o `sql/parte-2.sql`.

### "Véndeme esta casa" (promoción controlada por el admin)

Detecta obras con poca tracción y, con un botón, les da salida **sin vender más
barato**:

- `houses.promoted` (`boolean`, sección 5) — el interruptor. Al activarlo la obra:
  1. **SUBIRÁ al top** del catálogo para quien active "Recomendadas para ti".
  2. Se incluye en el bloque **"OPORTUNIDAD A PROMOVER"** del prompt del chat: el
     Asesor la propone de forma natural solo en conversaciones genéricas y si
     encaja con el perfil; nunca la impone si piden algo concreto y distinto.
  3. El admin revisa la lista de **suscriptores que encajan** (top 20, rankeados
     por afinidad + intención + preferencias) y **envía el correo de oportunidad
     — siempre revisando antes, nunca automático**.
- **Vendida = se elimina la fila.** No hay estado "vendida": el JOIN a `houses`
  de `get_top_demand` y del catálogo la saca al instante y la siguiente toma su
  lugar (comportamiento ya existente, sin cambios).
- Endpoints (con JWT de admin, patrón de `/api/admin-analytics`):
  - `POST /api/admin-promote-house` `{house_id, promoted}` → actualiza la bandera
    y devuelve la fila + coincidencias (serverless + ruta en `server.ts`).
  - `POST /api/admin-send-promo` `{house_id, emails[]}` → envía solo a los emails
    explícitos; devuelve enviados/fallidos.
- Emparejamiento en `lib/subscriber-match.ts` (degrade a vacío si algo falla);
  plantilla de correo compartida en `lib/promo-email.ts` (idéntica en serverless
  y Express), con CTA a `/#/house/<id>?utm_source=email&utm_campaign=promo`.
- **UI admin:** Centro de Mando → Propiedades → obra → **"Véndeme esta casa"**
  abre el modal: promover + listado con checkboxes (por qué encaja cada uno:
  afinidad/ciudad/presupuesto/intención) → "Enviar correo a N".

### Catálogo recomendado (chip "✨ Recomendadas para ti")

La reordenación **nunca es automática**: por defecto el catálogo se ve
exactamente igual que hoy (cero riesgo de SEO o de cambio visual). Solo cuando el
visitante activa el chip en la barra de filtros se reordena, sobre las casas ya
filtradas:

1. Promovidas (`promoted`) → arriba
2. Destacadas (`featured`)
3. Afinidad local de este navegador (`getLocalAffinity`: vistas/favoritos/contactos)
4. Demanda global (`interestStats`) como desempate

Cabecera "Basado en tus búsquedas y favoritos" mientras está activo. **Sin llamadas
nuevas al servidor**: instantáneo y sin riesgo. Quitar el chip vuelve al orden normal.

> Nota de alcance: el ranking es local + demanda + promoción. Un endpoint
> serverless con el muñeco completo del servidor queda como extensión futura.

### Cómo activarlo (una sola vez)

Ejecutar en Supabase → SQL Editor. Todo es **idempotente**, se puede re-ejecutar:

- **`sql/parte-1.sql`** → `prediction_log`, `get_top_demand`, `calibrate_predictions`
  (si ya corriste el master completo, se puede saltar).
- **`sql/parte-2.sql`** → backfill de convicción, `search_events`, `houses.promoted`.

Verificación rápida:

```sql
SELECT * FROM public.search_events LIMIT 5;             -- vacía al inicio
SELECT id, title, promoted FROM public.houses LIMIT 5;  -- promoted = false
SELECT * FROM public.get_top_demand(30, 6);             -- funciona igual
SELECT * FROM public.calibrate_predictions();           -- {"updated":n,...}
```

> Correo de oportunidad: necesita `SMTP_HOST/SMTP_USER/SMTP_PASS` (ver Variables
> de entorno). En el panel admin el envío solo sale tras marcar destinatarios.

---

## Arquitectura general

```
┌─────────────────────────────────────────────────────────────────────┐
│                        FRONTEND (React SPA)                         │
│  Landing · Catálogo · Chatbot IA · Comparador · Admin Panel         │
│                                                                     │
│  AiChatbot.tsx          →  /api/ai-search   (SSE streaming)         │
│  CompareModal.tsx       →  /api/ai-compare  (SSE streaming)         │
│  SubscribeButton.tsx    →  /api/subscribe    (JSON)                 │
│  HouseCard / Search     →  Supabase REST     (anon key, RLS)        │
└────────────────────┬───────────────────────────┬────────────────────┘
                     │                           │
          ┌──────────▼──────────┐    ┌───────────▼──────────┐
          │  Vercel / Express   │    │  Supabase             │
          │  (serverless)       │    │  (Postgres + Edge Fn) │
          │                     │    │                       │
          │  api/ai-search.ts   │    │  houses              │
          │  api/ai-compare.ts  │    │  house_embeddings    │
          │  api/subscribe.*    │    │  email_subscribers   │
          │  server.ts          │◄───│  ai_interests        │
          │                     │    │  email_queue         │
          │  lib/vectorize.ts   │    │  house_price_snapshots│
          │  lib/ai-interests.ts│    │                       │
          │                     │    │  RPC:                 │
          │  Gemini / OpenRouter│    │  search_houses_...    │
          └─────────────────────┘    └───────────┬──────────┘
                                                  │
                                  ┌───────────────▼───────────────┐
                                  │  Supabase Edge Functions      │
                                  │                               │
                                  │  embed       (gte-small)      │
                                  │  embed-house (gte-small)      │
                                  └───────────────────────────────┘
```

---

## Motor de búsqueda semántica (pgvector + gte-small)

El Asesor IA de DURÁN usa **búsqueda semántica** para encontrar propiedades:
no busca solo por palabras exactas, sino que **entiende el significado**. Si un
visitante escribe "casa para una familia con niños", el sistema encuentra propiedades
con parques cercanos, varias habitaciones y zona residencial, aunque la descripción
no contenga esas palabras exactas.

### ¿Cómo funciona?

**1. Indexación automática (escritura):**

Cuando insertas o actualizas una fila en la tabla `houses`:

```
houses (INSERT/UPDATE/DELETE)
    │
    ▼  (trigger: trigger_house_auto_embed)
pg_net ─── HTTP POST (fire-and-forget, no bloquea) ──▶ Edge Function: embed-house
                                                          │
                                                          ▼
                                                    Supabase.ai.Session('gte-small')
                                                    (modelo GRATUITO, 384 dims)
                                                          │
                                                          ▼
                                                    upsert en house_embeddings
```

- El trigger llama a la Edge Function de forma asíncrona (`pg_net`): el INSERT de la
  casa **no espera** a que termine el embedding.
- Si borras una casa, el trigger manda `operation: DELETE` y la Edge Function borra su embedding.
- `ON DELETE CASCADE` en la tabla `house_embeddings` respalda la limpieza.

**2. Búsqueda (lectura):**

Cuando el visitante escribe una consulta en el chatbot:

```
Visitante escribe: "busco una casa moderna con piscina"
    │
    ▼  AiChatbot.tsx → /api/ai-search  (SSE streaming)
    │
    ▼  api/ai-search.ts
    │     1. hasEmbeddings() ── ¿existe al menos un embedding?
    │     2. vectorSearch(prompt)
    │           │
    │           ▼  lib/vectorize.ts
    │           │     1. generateEmbedding(prompt) ──▶ Edge Function: embed
    │           │        → vector 384 dims del prompt del usuario
    │           │     2. RPC search_houses_by_embedding
    │           │        → cosine similarity contra house_embeddings
    │           │        → devuelve top 10 propiedades más similares
    │           │
    │     3. Prompt al LLM (Gemini/OpenRouter) con las propiedades relevantes
    │     4. Streaming de la respuesta al frontend
    │     5. persistAiInterest() → escribe en ai_interests (fire-and-forget)
    │
    ▼  Respuesta streaming al visitante
```

### Modelos y dimensiones

| Componente | Modelo | Dims | Costo |
|---|---|---|---|
| `embed-house` (Edge Function) | `gte-small` (Supabase.ai) | 384 | GRATIS |
| `embed` (Edge Function) | `gte-small` (Supabase.ai) | 384 | GRATIS |
| `search_houses_by_embedding` (RPC) | cosine similarity | 384 | GRATIS |

**Todo corre dentro de Supabase**: no necesitas OpenAI, Gemini ni n8n para la
vectorización. El modelo `gte-small` es gratuito y está integrado en Supabase.

### Archivos involucrados

| Archivo | Rol |
|---|---|
| `sql/house_vectorization.sql` | Infraestructura SQL completa: extensiones, tabla, índice HNSW, RPC, triggers, RLS |
| `supabase/functions/embed/index.ts` | Edge Function: embebe el prompt del usuario (gte-small, 384 dims) |
| `supabase/functions/embed-house/index.ts` | Edge Function: vectoriza propiedades, borra embeddings en DELETE |
| `lib/vectorize.ts` | Módulo server-side: `vectorSearch()`, `embedHouse()`, `hasEmbeddings()`, `generateEmbedding()` |
| `api/ai-search.ts` | Serverless: usa vector search para encontrar propiedades relevantes |
| `server.ts` (endpoint `/api/embed-houses`) | Vectoriza propiedades manualmente o en batch |

---

## Sistema de IA y perfiles de suscriptores

### Flujo completo de datos

```
Visitante interactúa con la web
    │
    ├─ Visita propiedades  ──▶ house_interest_events (views, contacts, favorites)
    ├─ Usa el Asesor IA    ──▶ ai_interests (query, matchedHouseIds, budget)
    ├─ Compara propiedades ──▶ ai_interests (kind='compare', houseIds)
    │
    ▼
sync-subscriber-profiles (cron diario)
    │  Agrega: views*1 + favorites*2 + contacts*4 → engagement_score
    │  Deriva: ciudades, estilos, rango de precio, dormitorios → preferences
    │
    ▼
Email system
    ├─ /api/send-daily-digest      → Casas nuevas + re-engagement
    ├─ /api/send-reengagement      → Vio pero no contactó
    ├─ /api/send-weekly-summary    → Resumen semanal IA
    ├─ /api/send-trending          → Alta demanda
    └─ /api/check-price-drops     → Bajó de precio
```

### Persistencia del Asesor IA

| Endpoint | Qué captura | Tabla |
|---|---|---|
| `api/ai-search.ts` | Casas recomendadas, presupuesto, metros, prompt del visitante | `ai_interests` |
| `api/ai-compare.ts` | Casas comparadas, prompt del visitante | `ai_interests` |

- `visitorId` se genera en el frontend (localStorage `duran_visitor_id`) y viaja en cada request.
- `persistAiInterest()` es fire-and-forget: nunca bloquea la respuesta al usuario.
- `sync-subscriber-profiles` agrupa los datos por suscriptor y actualiza `preferences` en `email_subscribers`.

---

## Motor avanzado de conversión

Objetivo de negocio: **maximizar «visitante → WhatsApp → cotización o VISITA
PRESENCIAL»**, aprendiendo el *muñeco* del cliente desde su comportamiento real
y decidiendo cuándo está listo para comprar. Dos principios rectores:

- **El botón/CTA lo controla la aplicación (determinista)**; la IA persuade solo
  en el texto. Nunca se inventa urgencia, disponibilidad ni escasez: esas
  variantes solo se activan con una razón real (bajada de precio / entrega).
- **Reglas centralizadas** en `lib/intent.ts`: un solo módulo es la fuente de
  verdad de pesos, caps, etapas y la próxima acción recomendada.

### Embudo y atribución

```
CTA_IMPRESSION → CTA_CLICK → WHATSAPP_CONTACT → QUOTE_REQUEST → VISIT_REQUEST
                     (atribución, +0)   │                │            │
                                         └─ VISIT_SCHEDULED/VISIT_COMPLETED
                                                 (por el asesor, fuera del MVP)
Regreso por email (?utm_source=email) → EMAIL_RETURN (+3, una vez por día)
```

Todo se registra *append-only* en la tabla `conversion_events` (fire-and-forget,
anon key). Además se captura el **dwell** real (tiempo de ficha abierta, beat de
15 s, pausa cuando la pestaña deja de verse) en `house_view_sessions`.

### Pesos de señal (`SIGNAL_WEIGHTS` — punto único de ajuste en `lib/intent.ts`)

| Señal | + | Cap | Fuente |
|---|---|---|---|
| view | 1 | 6 | `house_interest_events` |
| favorite | 2 | 6 | `house_interest_events` |
| contact | 4 | 8 | `house_interest_events` (véase dedupe) |
| whatsapp | 10 | 10 | `conversion_events` |
| quote | 4 | 8 | `conversion_events` |
| visit (solicitar visita) | 8 | 8 | chat por regex o `conversion_events` |
| price_ask (preguntar precio/disponibilidad) | 4 | 8 | chat por regex |
| financing_ask (financiamiento/calculadora) | 5 | 5 | chat por regex |
| compare | 2 | 4 | `ai_interests kind='compare'` |
| email_return (regreso por utm) | 3 | 3 | `conversion_events` |
| repeat_return (volver a la misma casa) | 3 | 3 | vistas ≥2 misma casa |
| multi_interaction (≥3 casas distintas) | 2 | 4 | casas vistas |
| dwell ≥60 s | 2 | — | `house_view_sessions` |
| dwell ≥120 s | 3 (sustituye a 60) | — | `house_view_sessions` |

**Dedupe:** si el mismo acto físico llegó como `WHATSAPP_CONTACT`/`QUOTE_REQUEST`
en `conversion_events` y como `contact` en `house_interest_events` (misma
`casa::mes`), solo cuenta el más informativo (whatsapp/quote). `CTA_CLICK` y
`CTA_IMPRESSION` valen **+0** (solo atribución).

**Recency:** cada señal decae con `exp(-días/30)` para el `recent_intent`; el
`purchase_intent_score` usa pesos planos con caps.

### Clasificación e etapas

| Intención | Rango | | Etapa de comportamiento | |
|---|---|---|---|---|
| cold | 0–9 | | `discovering` | <2 casas, sin favoritos/contactos |
| warm | 10–19 | | `comparing` | ≥2 casas o usó el comparador |
| hot | 20–34 | | `evaluating` | ≥3 casas, o dwell≥60 s, o favoritos>0 |
| very_hot | ≥35 | | `ready_to_contact` | contacto>0, o intent≥20, o (favorito+dwell) |
| | | | `conversion_ready` | intent≥35, o pidió visita, o WhatsApp |

**Readiness** (`LOW | MEDIUM | HIGH | READY`): READY si intent≥35, visitas o
WhatsApp; HIGH si intent≥20 o (favorito + dwell≥60 s); MEDIUM si intent≥10.
En `conversion_ready`/READY los emails y el chat dejan de recomendar catálogos y
priorizan la conversión.

### CTA determinista (frontend, `src/lib/conversion.ts` → `buildWaMe`)

| `next_best_action` | Botón | Prefill WhatsApp |
|---|---|---|
| WHATSAPP_VISIT | Agendar Visita Presencial | nombre · propiedad · precio · visita presencial |
| WHATSAPP_QUOTE | Cotizar esta Propiedad | nombre · propiedad · precio · presupuesto |
| READY/HIGH + casa dominante | Cotizar y Agendar Visita | ambos |
| SHOW_SIMILAR_HOUSES | ver similares (sin CTA grande) | — |
| ASK_BUDGET / ASK_LOCATION | botón que reenvía la pregunta al chat | — |
| CONTINUE_DISCOVERY | CTA suave «ver más en tu zona» | — |

La variante A/B (`PERSONALIZED | QUOTE_FIRST | VISIT_FIRST | URGENCY |
AVAILABILITY`) la elige **el servidor** (`pickCtaVariant`): bajada de precio
real → URGENCY; entrega inmediata real → AVAILABILITY; si no, `hash(visitante+casa)`
entre los tres honestos. El usuario **no escribe nada** a mano en WhatsApp.

### Persistencia del muñeco en el suscriptor

El cron `sync-subscriber-profiles` (diario) consulta `house_interest_events`,
`house_view_sessions`, `ai_interests` y `conversion_events`, y con `lib/intent.ts`
escribe en `email_subscribers`: `purchase_intent_score`, `purchase_intent_level`,
`behavior_stage`, `conversion_readiness`, `next_best_action`,
`last_activity_at`, `days_since_last_activity`, `recent_intent`,
`house_affinity`, además de `preferences.timeByHouse` (casas ≥30 s). Esos campos
alimentan los **emails con CTA por readiness** (digest, reengagement, weekly,
trending, pricedrop) y el **aviso de lead** (`/api/lead-alert`) que prioriza la
atención del asesor.

> Degradación suave: si el cron aún no corrió o la tabla no tiene las columnas,
> `selectEmailSubscribersProjection` cae a la proyección base y los emails salen
> como antes. El sistema nunca deja de funcionar por una columna faltante.

### Insights del embudo (`/api/conversion-insights`)

Endpoint protegido con `EMAIL_CRON_SECRET` (`?days=30`, tope 90) que devuelve:
`totalEvents`, `ctr` (clics/impresiones), `whatsapp`, `quoteRequests`,
`visitRequests` y desgloses `byVariant`, `byHouse`, `bySource`. Sin ML: son
estadísticas propias de atribución para medir el funel.

### Aprendizaje del CTA (bandit — Capa 1)

`lib/bandit.ts` reemplaza el A/B determinista (hash visitante+casa) por un
**multi-armed bandit con Thompson sampling** cuando hay datos reales:

- Esquema: `CTA_IMPRESSION` = impresión del botón; **éxito** = `WHATSAPP_CONTACT`
  con esa variante (el visitante abrió WhatsApp por esa obra). No se asume que
  sea una visita: es el paso visitante→WhatsApp.
- Arma el bandit **solo entre las variantes honestas**
  (`PERSONALIZED | QUOTE_FIRST | VISIT_FIRST`). `URGENCY`/`AVAILABILITY` nunca
  pasan por él: solo se activan con una razón real (bajada de precio / entrega).
- **Umbral** (`BANDIT_MIN_IMPRESSIONS`, 20 por brazo): hasta alcanzarlo, se usa
  el hash determinista actual — el bandit solo aprende con datos.
- **Thompson + ε-greedy**: un draw `Beta(s+1, imp-s+1)` por variante (explorar lo
  incierto, explotar lo conocido) con un piso de exploración de ~10% (`BANDIT_EPSILON`)
  para que una variante mala hoy pueda descubrirse mañana. **Nunca inventa
  urgencia ni escasez.**
- `conversion_events` guarda `cta_variant` en cada impresión/clic/contacto → el
  sistema aprende continuamente de la base de datos sin añadir tablas nuevas.

**Estado actual:** ya implementado y verificado (tests 8/8) en `lib/bandit.ts` +
`api/ai-search.ts` (`resolveCtaVariant`). Se activa automáticamente en cuanto
cada variante del chat acumule ≥20 impresiones; mientras tanto el hash
determinista sigue mandando. Es la primera capa de un camino hacia modelos
estadísticos — las siguientes (aprender pesos de señales, similaridad entre
visitantes que convirtieron) crecen encima sin romper esto.

> **Mapa del motor de conversión (índice de esta sección):**
> embudo y atribución · pesos de señal (`SIGNAL_WEIGHTS`) · clasificación y
> etapas · CTA determinista · muñeco persistente · insights · aprendizaje del
> CTA (bandit) · retención de datos · configuración manual.

### Retención de datos del motor (`/api/cleanup-old-events`)

> ⚠️ **PENDIENTE POR ACTIVAR — no está agendado todavía.** El endpoint ya existe
> en `server.ts`, pero **hay que activarlo en el futuro** (p. ej. en el
> calendario de crons de Vercel, una vez al día o a la semana) para evitar que
> la fase gratuita de Supabase acumule archivos basura. Hasta que se active, los
> registros de tracking seguirán creciendo sin límite.

Qué hace cuando se active: borra tracking mayor a `?days=` (default 90, tope 180)
de `conversion_events`, `house_view_sessions`, `house_interest_events` y
`ai_interests` (solo filas con `created_at`; las históricas sin timestamp se
conservan). **No corta el aprendizaje**: la recencia pesa `exp(-días/30)`
(~0.05 a los 90 días), el bandit usa una ventana de 30 días y el cron del muñeco
lee ≤3 meses — nada que consume el motor necesita datos de más de 90 días.

```bash
# Agendar cuando se quiera activar (protegido con EMAIL_CRON_SECRET):
POST /api/cleanup-old-events?days=90
Authorization: Bearer EMAIL_CRON_SECRET
```

### Configuración manual

1. Abrir **Supabase → SQL Editor** y ejecutar **una vez** `sql/conversion_engine.sql`
   (idempotente: se puede re-ejecutar sin error). Crea `house_view_sessions`,
   `conversion_events`, el RPC `add_house_view_time`, las columnas del muñeco y
   las políticas RLS de anon.
2. No hay variables de entorno nuevas. El cron diario de sync ya existe.
3. La búsqueda semántica, el chat, los emails y el comparador empiezan a
   alimentar el motor automáticamente.

---

## Variables de entorno

### Vercel (producción)

| Variable | Descripción |
|---|---|
| `SUPABASE_URL` | URL de tu proyecto Supabase |
| `SUPABASE_ANON_KEY` | Anon key (pública, se usa en frontend) |
| `SUPABASE_SERVICE_KEY` | Service role key (solo server-side, nunca en frontend) |
| `GEMINI_API_KEY` | API key de Google Gemini |
| `OPENROUTER_API_KEY` | API key de OpenRouter (respaldo) |
| `EMAIL_CRON_SECRET` | Secret para proteger endpoints de cron |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Servidor SMTP de salida (p. ej. `smtp.gmail.com` / `587` / `false`) |
| `SMTP_USER` / `SMTP_PASS` | Cuenta + contraseña de aplicación para enviar correo (necesario para "Véndeme esta casa") |
| `SMTP_FROM` / `SMTP_FROM_ACCOUNT` | Remitente visible y Reply-To (por defecto usan `SMTP_USER`) |
| `APP_URL` | URL pública usada en los enlaces de correo |

### Supabase Edge Functions (dashboard)

| Secret | Descripción |
|---|---|
| `SUPABASE_URL` | Inyectada automáticamente (default secret) |
| `SUPABASE_ANON_KEY` | Inyectada automáticamente (default secret) |
| `SUPABASE_SECRET_KEYS` | JSON auto-inyectado con la key de administración actual |

> **Nota:** `embed-house` lee la key de administración de `SUPABASE_SECRET_KEYS["default"]`
> (auto-inyectado por Supabase). No necesita secrets manuales. Si por alguna razón no
> está disponible, intenta leer `SERVICE_ROLE_KEY` como fallback.

---

## Estructura de archivos

```
api/                    Vercel Serverless Functions
  ai-search.ts            Asesor IA (vector search + LLM streaming + muñeco enriquecido)
  ai-compare.ts           Comparador de propiedades (LLM streaming)
  subscribe.ts            Suscripción al newsletter
  unsubscribe.ts          Cancelación de suscripción
  admin-promote-house.ts  "Véndeme esta casa": encender/apagar promoted + coincidencias
  admin-send-promo.ts     Enviar correo de oportunidad a destinatarios elegidos (JWT admin)
  admin-subscribers.ts    Suscriptores + detalle del Centro de Mando (JWT admin)
  admin-property-stats.ts Estadística casa por casa del Centro de Mando (JWT admin)
lib/
  ai.ts                   Orquestador de IA (Gemini + OpenRouter, con fallbacks)
  vectorize.ts            Vector search, embeddings, RPC calls
  ai-interests.ts         Persistencia fire-and-forget de intereses IA
  intent.ts               MOTOR DE CONVERSIÓN: pesos, etapas, perfil, insights
  bandit.ts               APRENDIZAJE DEL CTA: Thompson sampling + ε-greedy
  subscriber-match.ts     Emparejamiento de compradores para "Véndeme esta casa"
  promo-email.ts          Plantilla del correo de oportunidad (compartida serverless/Express)
  rate-limit.ts           Rate limiting en memoria
server.ts               Servidor Express (dev) + crons (digest, reengagement, trending, etc.)
sql/
  email_subscription.sql  Tablas de email + ai_interests + RLS
  house_vectorization.sql pgvector + triggers + RPC + RLS
  conversion_engine.sql   Motor de conversión: dwell, conversion_events, muñeco, RLS
  site_settings_services_images.sql  Fotos de "Servicios" de la portada (admin)
  site_settings_services_carousel.sql Obra del carrusel de Servicios (admin)
  predictive_system_master.sql  Todo el sistema predictivo (search_events + promoted + RPCs)
  parte-1.sql             Secciones 1–3b para copiar/pegar en Supabase (idempotente)
  parte-2.sql             Secciones 3c–5 para copiar/pegar en Supabase (idempotente)
supabase/functions/
  embed/index.ts          Edge Function: embebe texto del usuario
  embed-house/index.ts    Edge Function: vectoriza/borra propiedades
src/
  App.tsx                 Landing (index.html)
  CatalogApp.tsx          Catálogo + buscador + admin (catalog.html / admin.html)
  components/
    AiChatbot.tsx           Chatbot IA con streaming SSE
    CompareModal.tsx        Comparador de propiedades lado a lado
    HouseCard.tsx           Tarjeta de propiedad
    SubscribeButton.tsx     Botón de suscripción
    EmailPreviewFab.tsx     Preview de email
    AdminPanel.tsx          Panel de administración
    AuthModal.tsx           Modal login/registro de cliente (catálogo + portada)
    UserAvatarButton.tsx    Botón de cuenta/avatar en la navbar
  lib/
    supabase.ts             Cliente Supabase (anon key)
    search.ts               Búsqueda local en catálogo
    preferences.ts          Preferencias del visitante
    customer-auth.ts        Cuenta de cliente (email_subscribers), sesión localStorage
    conversion.ts           CTA determinista + buildWaMe (WhatsApp)
    interest.ts             MUÑECO: intereses por casa, recordSearchEvent, afinidad local
```

---

## Requisitos

- Node.js >= 22

## Correr en local

1. Instalar dependencias:
   ```bash
   npm install
   ```
2. Crear `.env` a partir de `.env.example` (`copy .env.example .env` en Windows) y rellenar:
   - `GEMINI_API_KEY` (obligatoria para la IA)
   - `OPENROUTER_API_KEY` (respaldo, opcional)
   - `SUPABASE_URL` / `SUPABASE_ANON_KEY` (+ versiones `VITE_` para el cliente)
   - `SUPABASE_SERVICE_KEY` (solo para crons en server.ts)
3. Arrancar el servidor de desarrollo:
   ```bash
   npm run dev
   ```
   Se sirve en `http://localhost:3000`.

## Build y producción

```bash
npm run build   # vite build + bundle del server en dist/
npm run start   # sirve la app compilada
```

En **Vercel**, el proyecto se despliega con el build de Vite; las funciones de IA viven en
`api/*`. Configura las mismas variables de entorno en *Settings → Environment Variables*
(las claves nunca se suben con el código).

## Enlaces del SPA

- `/` → Landing
- `#/catalog` o `catalog.html` → Catálogo
- `#admin` o `admin.html` → Panel admin (dentro del catálogo)

---

## Seguridad

- **RLS activo** en todas las tablas. El frontend (anon key) solo puede INSERTAR suscripciones y SELECT de propiedades/embeddings.
- **Service role key** solo se usa server-side (Vercel env vars + Edge Function `SUPABASE_SECRET_KEYS`). Nunca se expone al navegador.
- **Edge Functions** usan la key de administración de `SUPABASE_SECRET_KEYS` (auto-inyectada), no secrets manuales.
- **El trigger** usa la anon key (pública, JWT válido) solo para pasar `verify_jwt` de las Edge Functions. No expone credenciales sensibles.
- **Rotar service role key:** si se expone, rota en Project Settings → API y actualiza la variable de entorno en Vercel. El trigger no necesita cambios (usa la anon key).

## Mantenimiento

| Tarea | Cómo |
|---|---|
| Agregar propiedades | Insertar en `houses` (panel admin o Supabase). El trigger las vectoriza automáticamente. |
| Re-vectorizar todo | Invoke `embed-house` con body `{}` (batch: vectoriza todas las pendientes). |
| Verificar embeddings | `SELECT COUNT(*) FROM house_embeddings` y comparar con `SELECT COUNT(*) FROM houses`. |
| Verificar RPC | `SELECT * FROM search_houses_by_embedding('[...384 dims...]', 5)`. |
| Rotar keys | Settings → API → regenerar. Actualizar en Vercel env vars. El trigger y Edge Functions no cambian. |
| Verificar crons | `/api/sync-subscriber-profiles`, `/api/send-daily-digest`, etc. (protegidos con `EMAIL_CRON_SECRET`). |
| Verificar `search_events` | `SELECT count(*) FROM search_events` después de buscar/filtrar/comparar en el catálogo. |
| Promover una obra | Admin → Propiedades → obra → "Véndeme esta casa" → seleccionar destinatarios → enviar (requiere SMTP configurado). |
