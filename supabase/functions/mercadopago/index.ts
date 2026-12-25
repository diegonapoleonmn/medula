// Función de Supabase "mercadopago": cobra con Mercado Pago (Checkout Pro vía API de Orders) y activa la cuenta sola.
// Un solo archivo, sin dependencias, para pegarlo en Supabase → Edge Functions → editor.
// Acciones:
//   POST {action:"crear"}                   (usuario con sesión) → crea una order y devuelve {url} (checkout_url de Mercado Pago)
//   POST {action:"confirmar", order_id?}    (usuario con sesión) → al volver de Mercado Pago revisa esa order, o sus últimas pendientes
//   POST de Mercado Pago (webhook "Order")  → revisa la order en la API de Mercado Pago y da (o quita) el acceso
// El acceso solo se da después de consultar la order directamente a Mercado Pago con tu access token,
// así que un aviso falso no puede desbloquear a nadie. Un reembolso total o un contracargo quitan el acceso.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   MP_ACCESS_TOKEN   obligatorio. El de prueba empieza con TEST- ; el real con APP_USR-
//   SITE_URL          obligatorio. Dirección de tu web, ej. https://tuusuario.github.io/medula/
//   PRICE_PEN         opcional, precio normal en soles (por defecto 39)
//   LAUNCH_PRICE_PEN  opcional, precio de lanzamiento en soles (por defecto 29)
//   LAUNCH_UNTIL      opcional, hasta cuándo rige el de lanzamiento (por defecto 2027-01-06T23:59:59-05:00); después cobra PRICE_PEN solo
//   ACCESS_UNTIL      opcional, hasta cuándo vale el acceso (por defecto 2027-04-30T23:59:59-05:00)
//   APP_NAME          opcional, nombre que sale en Mercado Pago (por defecto Médula)
//   EXAM              opcional, por defecto enam
//   MP_WEBHOOK_SECRET opcional, la "clave secreta" de Webhooks de Mercado Pago para verificar la firma
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.

const env = (k: string, d = "") => (Deno.env.get(k) ?? d).trim();
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MP = "https://api.mercadopago.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Precio que se cobra en un momento dado: el de lanzamiento hasta LAUNCH_UNTIL, después el normal
export function priceAt(c: { price: number; launch: number; launchUntil: string }, when: Date = new Date()) {
  const end = new Date(c.launchUntil);
  return c.launch > 0 && !isNaN(end.getTime()) && when <= end ? Math.min(c.launch, c.price) : c.price;
}

function cfg() {
  return {
    token: env("MP_ACCESS_TOKEN"),
    site: env("SITE_URL"),
    price: Number(env("PRICE_PEN", "39")) || 39,
    launch: Number(env("LAUNCH_PRICE_PEN", "29")) || 0,
    launchUntil: env("LAUNCH_UNTIL", "2027-01-06T23:59:59-05:00"),
    until: env("ACCESS_UNTIL", "2027-04-30T23:59:59-05:00"),
    app: env("APP_NAME", "Médula"),
    exam: env("EXAM", "enam"),
    whsecret: env("MP_WEBHOOK_SECRET"),
    sbUrl: env("SUPABASE_URL").replace(/\/$/, ""),
    anon: env("SUPABASE_ANON_KEY"),
    service: env("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

// ---------- Supabase (REST, con la clave de servicio; solo en el servidor) ----------
async function rest(c: ReturnType<typeof cfg>, path: string, init: RequestInit = {}) {
  const r = await fetch(`${c.sbUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: c.service, Authorization: `Bearer ${c.service}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function userFrom(c: ReturnType<typeof cfg>, req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const tok = auth.replace(/^Bearer\s+/i, "");
  if (!tok || tok === c.anon) return null;
  const r = await fetch(`${c.sbUrl}/auth/v1/user`, { headers: { apikey: c.anon, Authorization: `Bearer ${tok}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? { id: u.id as string, email: (u.email || "") as string } : null;
}
async function accessOf(c: ReturnType<typeof cfg>, uid: string) {
  const rows = await rest(c, `access?user_id=eq.${uid}&exam=eq.${encodeURIComponent(c.exam)}&select=valid_until,source`);
  return rows && rows[0] ? rows[0] : null;
}

// ---------- Mercado Pago ----------
async function mp(c: ReturnType<typeof cfg>, path: string, init: RequestInit = {}) {
  const r = await fetch(`${MP}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

// external_reference solo admite letras, números, "-" y "_": "enam_<user_id>"
const extRef = (c: ReturnType<typeof cfg>, uid: string) => `${c.exam}_${uid}`;
function parseRef(ref: string) { const k = ref.indexOf("_"); return k < 0 ? ["", ""] : [ref.slice(k + 1), ref.slice(0, k)]; }
const ORDER_ID = /^[A-Za-z0-9_-]{6,64}$/;

// Revisa una order en Mercado Pago (API de Orders), la guarda y da (o quita) el acceso. Devuelve el estado.
async function processOrder(c: ReturnType<typeof cfg>, orderId: string, mustBeUser?: string) {
  if (!ORDER_ID.test(orderId)) return { ok: false, reason: "id inválido" };
  const o = await mp(c, `/v1/orders/${encodeURIComponent(orderId)}`);
  const [uid, exam] = parseRef(String(o.external_reference || ""));
  if (!UUID.test(uid || "") || exam !== c.exam) return { ok: false, reason: "order de otra cosa" };
  if (mustBeUser && uid !== mustBeUser) return { ok: false, reason: "la order es de otra cuenta" };
  const amount = Number(o.total_paid_amount || o.total_amount || 0), currency = String(o.currency || "");
  const status = String(o.status || ""), detail = String(o.status_detail || "");
  await rest(c, "payments?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: String(o.id), user_id: uid, exam, status, status_detail: detail,
      amount, currency, live: !c.token.startsWith("TEST-"), updated_at: new Date().toISOString(),
    }),
  });
  const source = `mercadopago:${o.id}`;
  const paid = status === "processed" && (detail === "accredited" || (o.transactions?.payments || []).some((p: { status?: string; status_detail?: string }) => p.status === "processed" && p.status_detail === "accredited"));
  if (paid) {
    // se compara con el precio vigente cuando se creó la order (una compra de lanzamiento puede acreditarse después)
    const made = new Date(String(o.created_date || o.date_created || "")), due = priceAt(c, isNaN(made.getTime()) ? new Date() : made);
    if (currency !== "PEN" || amount + 0.01 < due) return { ok: false, status, reason: "monto o moneda no coinciden" };
    const cur = await accessOf(c, uid);
    const until = cur && new Date(cur.valid_until) > new Date(c.until) ? cur.valid_until : new Date(c.until).toISOString();
    await rest(c, "access?on_conflict=user_id,exam", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: uid, exam, valid_until: until, source }),
    });
    return { ok: true, status, valid_until: until };
  }
  if (["refunded", "charged_back", "canceled"].includes(status)) {
    const cur = await accessOf(c, uid);
    if (cur && cur.source === source) {
      await rest(c, `access?user_id=eq.${uid}&exam=eq.${encodeURIComponent(exam)}`, { method: "DELETE" });
    }
  }
  return { ok: false, status };
}

// Firma de Webhooks de Mercado Pago (solo si configuraste MP_WEBHOOK_SECRET y llega la cabecera)
async function signatureOk(c: ReturnType<typeof cfg>, req: Request, dataId: string) {
  const sig = req.headers.get("x-signature");
  if (!c.whsecret || !sig) return true;
  const parts = Object.fromEntries(sig.split(",").map((s) => s.trim().split("=", 2) as [string, string]));
  const reqId = req.headers.get("x-request-id") || "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(c.whsecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // Mercado Pago pide el id en minúsculas cuando es alfanumérico; se prueba también tal cual por si acaso
  for (const id of [...new Set([dataId.toLowerCase(), dataId])]) {
    let manifest = "";
    if (id) manifest += `id:${id};`;
    if (reqId) manifest += `request-id:${reqId};`;
    if (parts.ts) manifest += `ts:${parts.ts};`;
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)));
    if ([...mac].map((b) => b.toString(16).padStart(2, "0")).join("") === parts.v1) return true;
  }
  return false;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const c = cfg();
  if (!c.token || !c.sbUrl || !c.service) return json({ error: "Falta configurar MP_ACCESS_TOKEN en los secretos de la función." }, 500);
  const url = new URL(req.url);
  let body: Record<string, unknown> = {};
  if (req.method === "POST") body = await req.json().catch(() => ({}));

  try {
    // --- acciones de la web (con sesión) ---
    if (body.action === "crear" || body.action === "confirmar") {
      const user = await userFrom(c, req);
      if (!user) return json({ error: "Inicia sesión para pagar." }, 401);
      if (body.action === "confirmar") {
        // Al volver de Mercado Pago: revisa la order que llega en la dirección o, si no llega, las últimas pendientes de este usuario
        const given = String(body.order_id || body.payment_id || "");
        let ids: string[] = given && ORDER_ID.test(given) ? [given] : [];
        if (!ids.length) {
          const since = new Date(Date.now() - 3 * 864e5).toISOString();
          const rows = await rest(c, `payments?user_id=eq.${user.id}&exam=eq.${encodeURIComponent(c.exam)}&created_at=gte.${encodeURIComponent(since)}&status=not.in.(processed,refunded,canceled,expired,failed)&order=created_at.desc&limit=5&select=id`);
          ids = (rows || []).map((r: { id: string }) => r.id);
        }
        let last: Record<string, unknown> = { ok: false, reason: "sin order" };
        for (const id of ids) { last = await processOrder(c, id, user.id).catch((e) => ({ ok: false, reason: String(e.message || e) })); if (last.ok) break; }
        return json(last);
      }
      const cur = await accessOf(c, user.id);
      if (cur && new Date(cur.valid_until) > new Date()) return json({ already: true, valid_until: cur.valid_until });
      if (!c.site) return json({ error: "Falta configurar SITE_URL en los secretos de la función." }, 500);
      if (!user.email) return json({ error: "Tu cuenta no tiene correo; Mercado Pago lo pide para pagar." }, 400);
      const back = c.site + (c.site.includes("?") ? "&" : "?") + "pago=1";
      const total = priceAt(c).toFixed(2);
      const title = `${c.app} · acceso completo ${c.exam.toUpperCase()}`;
      const order = await mp(c, "/v1/orders", {
        method: "POST",
        headers: { "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          type: "online",
          processing_mode: "manual",
          total_amount: total,
          external_reference: extRef(c, user.id),
          description: title,
          payer: { email: user.email },
          items: [{ title, unit_price: total, quantity: 1 }],
          config: {
            statement_descriptor: c.app.normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 13),
            online: { success_url: back, failure_url: back, pending_url: back, auto_return: "approved" },
          },
        }),
      });
      if (!order || !order.id || !order.checkout_url) throw new Error("Mercado Pago no devolvió el enlace de pago.");
      // Se guarda la order para poder revisarla al volver, aunque la dirección de vuelta no traiga su id
      await rest(c, "payments?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ id: String(order.id), user_id: user.id, exam: c.exam, status: String(order.status || "created"), amount: Number(total), currency: String(order.currency || "PEN"), live: !c.token.startsWith("TEST-") }),
      });
      return json({ url: order.checkout_url, order_id: order.id, test: c.token.startsWith("TEST-") });
    }

    // --- aviso de Mercado Pago (webhook del evento "Order") ---
    const type = String(body.type || url.searchParams.get("type") || url.searchParams.get("topic") || "");
    const dataId = String(url.searchParams.get("data.id") ?? (body.data as { id?: unknown } | undefined)?.id ?? "");
    if (type !== "order" || !dataId) return json({ ignored: true });  // otros avisos
    if (!(await signatureOk(c, req, dataId))) return json({ error: "firma inválida" }, 401);
    const r = await processOrder(c, dataId);
    return json({ received: true, ...r });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);  // Mercado Pago reintenta si no recibe 200
  }
}

if (typeof Deno !== "undefined" && (Deno as unknown as { serve?: unknown }).serve) Deno.serve(handle);
