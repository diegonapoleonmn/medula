// Función de Supabase "generar": crea preguntas hermanas con IA (Claude) a partir de las que el usuario falló o adivinó.
// Un solo archivo para pegarlo en Supabase → Edge Functions → editor (las dependencias se bajan solas con npm:).
//
// POST {action:"generar", ids:["<id de pregunta>", ...], more:["<id>", ...]}   (usuario con sesión y acceso pagado)
//   ids:  primera pregunta hermana de cada una (si ya tiene alguna, no hace nada).
//   more: una hermana MÁS de cada una, para los repasos (la web la pide cuando ya vio todas las que tiene).
//         Se guardan con source_id "<id>~1", "<id>~2"… (tope de seguridad MAX_SIBLINGS), sin cambiar la tabla.
//   → responde enseguida {ok, queued} y genera en segundo plano, guardándolas en gen_items.
//   Cada pregunta nueva prueba el MISMO concepto con otro caso, con el mismo formato del banco.
//   Si falta ANTHROPIC_API_KEY responde {ok:false, reason:"no_configurada"} y la web sigue igual.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY  obligatorio. Tu clave de la consola de Anthropic (empieza con sk-ant-).
//   DAILY_GEN_CAP      opcional, preguntas generadas por usuario por día (por defecto 100).
//   GEN_MODEL          opcional, modelo de Claude (por defecto claude-haiku-5-5).
//   EXAM               opcional, por defecto enam
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.

import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk@1.25.0/helpers/zod";
import { z } from "npm:zod@4.6.7";

const env = (k: string, d = "") => (Deno.env.get(k) ?? d).trim();
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MAX_PER_CALL = 10;
export const MAX_SIBLINGS = 50;  // tope de seguridad de hermanas por pregunta (la cadena sigue mientras haya repasos)
const L = "ABCD";

export function cfg() {
  return {
    key: env("ANTHROPIC_API_KEY"),
    cap: Math.max(0, Math.min(500, parseInt(env("DAILY_GEN_CAP", "100")) || 100)),
    model: env("GEN_MODEL", "claude-haiku-5-5"),
    exam: env("EXAM", "enam"),
    sbUrl: env("SUPABASE_URL").replace(/\/$/, ""),
    anon: env("SUPABASE_ANON_KEY"),
    service: env("SUPABASE_SERVICE_ROLE_KEY"),
  };
}
type Cfg = ReturnType<typeof cfg>;

// ---------- Supabase (REST con la clave de servicio; solo en el servidor) ----------
async function rest(c: Cfg, path: string, init: RequestInit = {}) {
  const r = await fetch(`${c.sbUrl}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: c.service, Authorization: `Bearer ${c.service}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function userFrom(c: Cfg, req: Request) {
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === c.anon) return null;
  const r = await fetch(`${c.sbUrl}/auth/v1/user`, { headers: { apikey: c.anon, Authorization: `Bearer ${tok}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}
async function hasAccess(c: Cfg, uid: string) {
  const st = await rest(c, "app_settings?id=eq.1&select=require_access");
  if (st && st[0] && st[0].require_access === false) return true;
  const rows = await rest(c, `access?user_id=eq.${uid}&exam=eq.${encodeURIComponent(c.exam)}&select=valid_until`);
  return !!(rows && rows[0] && new Date(rows[0].valid_until) > new Date());
}
// Inicio del día en Lima (UTC-5, sin horario de verano)
export function limaDayStart(now = new Date()) {
  const d = new Date(now.getTime() - 5 * 3600e3);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 5)).toISOString();
}
const inList = (ids: string[]) => `(${ids.map(i => `"${i.replace(/["\\]/g, "")}"`).join(",")})`;

// ---------- lo que Claude debe devolver ----------
const GenSchema = z.object({
  s: z.string(),                 // enunciado (caso clínico + pregunta)
  o: z.array(z.string()),        // 4 alternativas, sin letras
  k: z.enum(["A", "B", "C", "D"]),
  x: z.array(z.string()),        // por qué cada alternativa es correcta o no (mismo orden que o)
  e: z.string(),                 // explicación general
  t: z.string(),                 // trampa ("" si no hay)
  d: z.string(),                 // tip sucio: casi siempre "" (solo trucos que no requieren saber el tema)
  tb: z.string(),                // tabla en markdown ("" si no ayuda)
  p: z.string(),                 // para recordar (una línea)
});
export type Gen = z.infer<typeof GenSchema>;

const SYSTEM = `Eres un médico peruano que escribe preguntas para el ENAM (Examen Nacional de Medicina del Perú).
Te doy una pregunta del banco que un estudiante falló o adivinó. Escribe UNA pregunta hermana nueva:
- Mide el MISMO concepto o decisión clínica, pero con OTRO caso: otro paciente (edad, sexo, contexto), otros datos y otras alternativas. No copies frases del original.
- Estilo ENAM: viñeta clínica breve y realista en español, luego la pregunta. Usa guías y normas del MINSA/EsSalud cuando apliquen.
- Exactamente 4 alternativas plausibles y del mismo tipo, sin letras al inicio, sin "todas/ninguna de las anteriores". Una sola correcta.
- La alternativa correcta va en la letra que te indico.
- x: una explicación corta por alternativa, en el mismo orden, diciendo por qué es correcta o incorrecta (sin empezar con "Correcta:" ni "Incorrecta:").
- e: explicación general del concepto en 2 a 4 oraciones.
- t: la trampa de la pregunta en 1 oración, o "" si no hay.
- d (tip sucio): casi siempre "". Escríbelo solo si hay un verdadero truco de examen que permite llegar a la respuesta SIN saber el tema (por ejemplo, una alternativa redactada distinto a las demás o un dato del enunciado que delata la respuesta), en 1 oración. Nunca lo uses para explicar el concepto, dar un dato clínico o repetir la explicación: eso va en e o en p. Si dudas, déjalo en "".
- tb: una tabla corta en markdown (| col | col |) solo si ayuda a comparar opciones; si no, "".
- p: lo que hay que recordar, en una línea.
Si el concepto del original es dudoso o está desactualizado, usa la conducta vigente.`;

export function buildPrompt(src: any, letter: string, avoid: string[] = []) {
  const opts = (src.o || []).map((o: string, i: number) => `${L[i]}) ${o}`).join("\n");
  const xp = (src.x || []).map((x: string, i: number) => (x ? `${L[i]}: ${x}` : "")).filter(Boolean).join("\n");
  return `Pregunta original (área ${src.area || "-"}):
${src.s}
${opts}
Respuesta: ${src.k}
${src.e ? `Explicación: ${src.e}\n` : ""}${xp ? `Razones:\n${xp}\n` : ""}${src.p ? `Para recordar: ${src.p}\n` : ""}
${avoid.length ? `Ya existen estas versiones hermanas; usa un paciente y un caso distintos a todas:\n${avoid.map(a => "- " + String(a).slice(0, 220)).join("\n")}\n` : ""}Escribe la pregunta hermana. La correcta debe ir en la letra ${letter}.`;
}

// Revisa que la pregunta sirva antes de guardarla
export function validGen(g: Gen | null | undefined): g is Gen {
  if (!g) return false;
  if (typeof g.s !== "string" || g.s.trim().length < 40) return false;
  if (!Array.isArray(g.o) || g.o.length !== 4 || g.o.some(o => typeof o !== "string" || !o.trim())) return false;
  if (new Set(g.o.map(o => o.trim().toLowerCase())).size !== 4) return false;
  if (!L.includes(g.k)) return false;
  if (!Array.isArray(g.x) || g.x.length !== 4) return false;
  return true;
}
const clean = (o: string) => o.replace(/^\s*[A-Da-d][\)\.\-:]\s+/, "").trim();
const stripPrefix = (x: string) => String(x || "").replace(/^\s*(in)?correcta\s*[:.\-–]\s*/i, "").trim();

export async function generateOne(client: Anthropic, c: Cfg, src: any, avoid: string[] = []): Promise<Gen | null> {
  const letter = L[Math.floor(Math.random() * 4)];
  const res = await client.messages.parse({
    model: c.model,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: "user", content: buildPrompt(src, letter, avoid) }],
    output_config: { effort: "medium", format: zodOutputFormat(GenSchema) },
  });
  if (res.stop_reason !== "end_turn") return null;   // refusal, schema_enforcement_failed, max_tokens…: se descarta
  const g = res.parsed_output as Gen | null;
  if (!g) return null;
  g.o = (g.o || []).map(clean);
  g.x = (g.x || []).map(stripPrefix);
  return validGen(g) ? g : null;
}

type Job = { id: string; sid: string; avoid: string[] };
export async function work(c: Cfg, client: Anthropic, uid: string, jobs: (Job | string)[]) {
  let made = 0;
  for (const jb of jobs) {
    const { id, sid, avoid } = typeof jb === "string" ? { id: jb, sid: jb, avoid: [] as string[] } : jb;
    try {
      const rows = await rest(c, `items?exam=eq.${encodeURIComponent(c.exam)}&id=eq.${encodeURIComponent(id)}&select=data,area,tema`);
      const src = rows && rows[0] ? { ...rows[0].data, area: rows[0].area ?? rows[0].data.area, tema: rows[0].tema ?? rows[0].data.tema } : null;
      if (!src || !Array.isArray(src.o) || src.o.length !== 4) continue;
      const g = await generateOne(client, c, src, avoid);
      if (!g) continue;
      const gid = "g-" + crypto.randomUUID().slice(0, 12);
      const data = { id: gid, exam: c.exam, set: "gen", gen: true, src: id, area: src.area || null, tema: src.tema || null, f: src.f || 0, ...g };
      await rest(c, "gen_items?on_conflict=user_id,exam,source_id", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ id: gid, user_id: uid, exam: c.exam, source_id: sid, data }),
      });
      made++;
    } catch (e) {
      // Clave inválida, sin saldo o límite de la API: no tiene sentido seguir con las demás
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.RateLimitError ||
          (e instanceof Anthropic.BadRequestError && /credit|billing/i.test(e.message))) { console.error("generar: se detiene:", e.message); break; }
      console.error("generar: falló", id, e instanceof Error ? e.message : e);
    }
  }
  return made;
}

export async function handle(req: Request, bg: (p: Promise<unknown>) => void = p => void p) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const c = cfg();
  let body: any = {};
  try { body = await req.json(); } catch (_) { /* vacío */ }
  if (body.action !== "generar") return json({ error: "Acción desconocida" }, 400);
  const user = await userFrom(c, req);
  if (!user) return json({ error: "Inicia sesión." }, 401);
  if (!c.key) return json({ ok: false, reason: "no_configurada" });
  if (!(await hasAccess(c, user.id))) return json({ ok: false, reason: "sin_acceso" }, 403);

  const clean = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((x: unknown) => String(x)).filter((x: string) => x && !x.startsWith("g-") && !x.includes("~") && x.length < 80))].slice(0, 50) as string[];
  let ids = clean(body.ids);
  const more = clean(body.more).filter(i => !ids.includes(i));
  if (!ids.length && !more.length) return json({ ok: true, queued: 0 });
  const jobs: Job[] = [];
  if (ids.length) {
    const done = await rest(c, `gen_items?user_id=eq.${user.id}&exam=eq.${encodeURIComponent(c.exam)}&source_id=in.${encodeURIComponent(inList(ids))}&select=source_id`);
    const have = new Set((done || []).map((r: any) => r.source_id));
    for (const i of ids) if (!have.has(i)) jobs.push({ id: i, sid: i, avoid: [] });
  }
  if (more.length) {   // cuántas hermanas tiene ya cada una, para pedir la siguiente y que no se parezca a las anteriores
    const mine = await rest(c, `gen_items?user_id=eq.${user.id}&exam=eq.${encodeURIComponent(c.exam)}&select=source_id,data`);
    const by = new Map<string, any[]>();
    for (const r of mine || []) { const base = String(r.source_id).split("~")[0]; if (!by.has(base)) by.set(base, []); by.get(base)!.push(r); }
    for (const i of more) {
      const rows = by.get(i) || [], n = rows.length; if (n >= MAX_SIBLINGS) continue;
      const used = new Set(rows.map(r => String(r.source_id))); let k = n; while (used.has(k ? `${i}~${k}` : i)) k++;
      jobs.push({ id: i, sid: k ? `${i}~${k}` : i, avoid: rows.map(r => r.data && r.data.s).filter(Boolean) });
    }
  }
  const today = await rest(c, `gen_items?user_id=eq.${user.id}&created_at=gte.${encodeURIComponent(limaDayStart())}&select=id`);
  const left = Math.max(0, c.cap - (today || []).length);
  const todo = jobs.slice(0, Math.min(left, MAX_PER_CALL));
  if (!todo.length) return json({ ok: true, queued: 0, left });

  const client = new Anthropic({ apiKey: c.key });
  bg(work(c, client, user.id, todo));   // sigue en segundo plano; la web no espera
  return json({ ok: true, queued: todo.length, left: left - todo.length });
}

// En Supabase: EdgeRuntime.waitUntil deja terminar el trabajo después de responder.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
if (typeof Deno !== "undefined" && (Deno as any).serve) {
  Deno.serve(req => handle(req, p => {
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(p);
    else p.catch(() => {});
  }));
}
