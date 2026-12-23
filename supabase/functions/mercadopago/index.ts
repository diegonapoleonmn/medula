// Función de Supabase "mercadopago": cobra con Mercado Pago (Checkout Pro) y activa la cuenta sola.
// Un solo archivo, sin dependencias, para pegarlo en Supabase → Edge Functions → editor.
// Acciones:
//   POST {action:"crear"}                    (usuario con sesión) → crea el pago y devuelve {url} de Mercado Pago
//   POST {action:"confirmar", payment_id}    (usuario con sesión) → revisa un pago al volver de Mercado Pago
//   POST/GET de Mercado Pago (webhook)       → revisa el pago en la API de Mercado Pago y da acceso si está aprobado
// El acceso solo se da después de consultar el pago directamente a Mercado Pago con tu access token,
// así que un aviso falso no puede desbloquear a nadie.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   MP_ACCESS_TOKEN   obligatorio. El de prueba empieza con TEST- ; el real con APP_USR-
//   SITE_URL          obligatorio. Dirección de tu web, ej. https://tuusuario.github.io/medula/
//   PRICE_PEN         opcional, precio en soles (por defecto 49)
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

function cfg() {
  return {
    token: env("MP_ACCESS_TOKEN"),
    site: env("SITE_URL"),
    price: Number(env("PRICE_PEN", "49")) || 49,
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

// Revisa un pago en Mercado Pago, lo guarda y da (o quita) el acceso. Devuelve el estado.
async function processPayment(c: ReturnType<typeof cfg>, paymentId: string, mustBeUser?: string) {
  if (!/^\d+$/.test(paymentId)) return { ok: false, reason: "id inválido" };
  const p = await mp(c, `/v1/payments/${paymentId}`);
  const [uid, exam] = String(p.external_reference || "").split("|");
  if (!UUID.test(uid || "") || exam !== c.exam) return { ok: false, reason: "pago de otra cosa" };
  if (mustBeUser && uid !== mustBeUser) return { ok: false, reason: "el pago es de otra cuenta" };
  const amount = Number(p.transaction_amount || 0), currency = String(p.currency_id || "");
  const status = String(p.status || "");
  await rest(c, "payments?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: String(p.id), user_id: uid, exam, status, status_detail: String(p.status_detail || ""),
      amount, currency, live: p.live_mode === true, updated_at: new Date().toISOString(),
    }),
  });
  const source = `mercadopago:${p.id}`;
  if (status === "approved") {
    if (currency !== "PEN" || amount + 0.01 < c.price) return { ok: false, status, reason: "monto o moneda no coinciden" };
    const cur = await accessOf(c, uid);
    const until = cur && new Date(cur.valid_until) > new Date(c.until) ? cur.valid_until : new Date(c.until).toISOString();
    await rest(c, "access?on_conflict=user_id,exam", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: uid, exam, valid_until: until, source }),
    });
    return { ok: true, status, valid_until: until };
  }
  if (["refunded", "charged_back", "cancelled"].includes(status)) {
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
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  let manifest = "";
  if (id) manifest += `id:${id};`;
  if (reqId) manifest += `request-id:${reqId};`;
  if (parts.ts) manifest += `ts:${parts.ts};`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(c.whsecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === parts.v1;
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
        const r = await processPayment(c, String(body.payment_id || ""), user.id);
        return json(r);
      }
      const cur = await accessOf(c, user.id);
      if (cur && new Date(cur.valid_until) > new Date()) return json({ already: true, valid_until: cur.valid_until });
      if (!c.site) return json({ error: "Falta configurar SITE_URL en los secretos de la función." }, 500);
      const back = c.site + (c.site.includes("?") ? "&" : "?") + "pago=1";
      const pref = await mp(c, "/checkout/preferences", {
        method: "POST",
        headers: { "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          items: [{ id: `${c.exam}-acceso`, title: `${c.app} · acceso completo ${c.exam.toUpperCase()}`, quantity: 1, currency_id: "PEN", unit_price: c.price }],
          payer: user.email ? { email: user.email } : undefined,
          external_reference: `${user.id}|${c.exam}`,
          metadata: { user_id: user.id, exam: c.exam },
          back_urls: { success: back, failure: back, pending: back },
          auto_return: "approved",
          notification_url: `${c.sbUrl}/functions/v1/mercadopago`,
          statement_descriptor: c.app.normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 13),
        }),
      });
      const test = c.token.startsWith("TEST-");
      return json({ url: test && pref.sandbox_init_point ? pref.sandbox_init_point : pref.init_point, test });
    }

    // --- aviso de Mercado Pago (webhook) ---
    const type = String(body.type || body.topic || url.searchParams.get("type") || url.searchParams.get("topic") || "");
    const dataId = String((body.data as { id?: unknown } | undefined)?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "");
    if (type !== "payment" || !dataId) return json({ ignored: true });  // otros avisos (merchant_order, etc.)
    if (!(await signatureOk(c, req, url.searchParams.get("data.id") || dataId))) return json({ error: "firma inválida" }, 401);
    const r = await processPayment(c, dataId);
    return json({ received: true, ...r });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);  // Mercado Pago reintenta si no recibe 200
  }
}

if (typeof Deno !== "undefined" && (Deno as unknown as { serve?: unknown }).serve) Deno.serve(handle);
