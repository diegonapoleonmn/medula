// Motor de estudio (portado de la app original, sin IA):
// rasgos TF-IDF hasheados + regresión logística que predice el riesgo de fallar cada pregunta,
// exploración ponderada por frecuencia y repasos por riesgo de olvido (sin días fijos).
//
// Repasos: cada pregunta vista tiene una "estabilidad" S (días hasta que la probabilidad de recordarla
// baja a 90%) que se ajusta con cada respuesta, su seguridad y el tiempo que pasó (curva de olvido de FSRS:
// R = (1 + t / 9S)^-1). El modelo de contenido acorta o alarga esa estabilidad según lo difícil que te resulte el tema.
// El Bloque estándar toma como repaso las vistas con más riesgo hoy; no hay una pila de pendientes que crezca.
// Una pregunta se retira de los repasos tras 3 aciertos seguros seguidos con estabilidad de 3 semanas o más.

export const RISK_MIN = 0.2;   // desde este riesgo una pregunta vista cuenta como repaso
// Peso de cada área en el ENAM (preguntas de 180) y arranque equilibrado
export const AREA_W = { MED: 40, PED: 34, GO: 30, CIR: 30, EMG: 16, SP: 14, CB: 10, ETI: 2, INV: 2, GES: 2 };
const AREA_TOT = Object.values(AREA_W).reduce((a, b) => a + b, 0);
export const WARM_N = 150;   // respuestas en el banco hasta que el modelo de riesgo empieza a decidir (o el Simulacro 1)
const DAY = 864e5;
export const recall = (days, S) => 1 / (1 + Math.max(0, days) / (9 * S));
const firstS = (ok, conf) => !ok ? 0.3 : conf === 'g' ? 0.5 : conf === 'd' ? 2.5 : 6;
export const BASE_SIM = 'ext-2026-07';    // primer simulacro: línea base para el modelo

export const today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };

const STOP = new Set('de la el en y a los las del se que con por un una para es al lo su sus o como mas le ha hace desde presenta examen cual son sin no si ser esta este esto entre sobre tras paciente anos ano dias dia horas hora acude refiere antecedente antecedentes lab hay muy desde hace ante the cada otra otro tiene tuvo fue'.split(' '));
const nrm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const DIM = 1 << 15;
function hsh(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0) % DIM; }

function rawFeats(it) {
  const st = nrm(it.s), all = st + ' ' + it.o.map(nrm).join(' ');
  const w = all.split(/[^a-z0-9]+/).filter(x => x.length > 2 && !STOP.has(x)); const f = [];
  for (let i = 0; i < w.length; i++) { f.push('w:' + w[i]); if (i) f.push('b:' + w[i - 1] + '_' + w[i]); }
  const q = st.slice(Math.max(0, st.lastIndexOf('?') > 0 ? st.lastIndexOf('¿') : st.length - 160));
  const T = [['dx', /diagnost/], ['tto', /tratamiento|manejo|conducta|indicaci|terapia|medida|accion/], ['mec', /mecanismo|fisiopat|explica|causa de/], ['agente', /agente|germen|etiolog|microorganismo|bacteria/], ['exam', /examen|estudio|prueba|confirma|solicit/], ['comp', /complicaci|pronostic|riesgo/], ['concepto', /principio|define|denomina|clasifica|tipo de|corresponde/], ['numero', /dosis|cuant|semana|dias|mg/]];
  for (const [k, r] of T) if (r.test(q)) f.push('q:' + k);
  const A = [['rn', /recien nacido|neonat|\brn\b/], ['lact', /lactante/], ['nino', /preescolar|escolar|nino|nina/], ['adol', /adolescente/], ['gest', /gestante|primigesta|multigesta|segundigesta|puerpera|embarazo/], ['mayor', /(6\d|7\d|8\d|9\d) anos/]];
  for (const [k, r] of A) if (r.test(st)) f.push('age:' + k);
  const nums = (st.match(/\d+/g) || []).length; f.push('nums:' + Math.min(4, Math.floor(nums / 4)));
  f.push('len:' + Math.min(4, Math.floor(st.length / 180)));
  if (/no |excepto|incorrect|falso/.test(q)) f.push('q:neg');
  if (it.area) f.push('area:' + it.area);
  return f;
}

export class Engine {
  constructor(items) {
    this.items = items; this.byId = new Map(items.map(i => [i.id, i]));
    this.pool = items.filter(i => i.set === 'pool');
    this.VC = new Map(); this.MODEL = null;
    const df = new Float32Array(DIM);
    for (const d of items) { const seen = new Set(rawFeats(d).map(hsh)); for (const i of seen) df[i]++; }
    const N = items.length; this.IDF = df.map(x => Math.log((N + 1) / (x + 1)) + 1);
  }
  vec(it) {
    if (this.VC.has(it.id)) return this.VC.get(it.id);
    const tf = new Map(); for (const f of rawFeats(it)) { const i = hsh(f); tf.set(i, (tf.get(i) || 0) + 1); }
    const v = []; let n = 0; for (const [i, c] of tf) { const x = (1 + Math.log(c)) * this.IDF[i]; v.push([i, x]); n += x * x; }
    n = Math.sqrt(n) || 1; for (const p of v) p[1] /= n; this.VC.set(it.id, v); return v;
  }
  static label(ok, conf) { return !ok ? 1 : conf === 'g' ? 0.8 : conf === 'd' ? 0.35 : 0; }
  trainingRows(ST) {
    const rows = []; const base = ST.attempts[BASE_SIM];
    const misread = id => (ST.study.err || {})[id] === 'r';   // "Leí mal": el error no cuenta como tema difícil
    if (base && base.status === 'done') for (const [id, a] of Object.entries(base.answers || {})) { const it = this.byId.get(id); if (it && !(a !== it.k && misread(id))) rows.push({ v: this.vec(it), y: Engine.label(a === it.k, (base.conf || {})[id]) }); }
    for (const [id, r] of Object.entries(ST.study.resp)) { const it = this.byId.get(id); if (it && !(!r.ok && misread(id))) rows.push({ v: this.vec(it), y: Engine.label(r.ok, r.conf) }); }
    return rows;
  }
  train(ST) {
    const rows = this.trainingRows(ST); if (rows.length < 10) { this.MODEL = null; return; }
    const W = new Float32Array(DIM); let b = 0; const pos = rows.reduce((s, r) => s + r.y, 0), n = rows.length;
    const wp = n / (2 * Math.max(pos, 1)), wn = n / (2 * Math.max(n - pos, 1)), l2 = 1e-4;
    for (let ep = 0; ep < 30; ep++) {
      const lr = 0.6 / (1 + ep * 0.15);
      for (let k = rows.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rows[k], rows[j]] = [rows[j], rows[k]]; }
      for (const r of rows) {
        let z = b; for (const [i, x] of r.v) z += W[i] * x; const p = 1 / (1 + Math.exp(-z));
        const g = (p - r.y) * (r.y * wp + (1 - r.y) * wn); for (const [i, x] of r.v) W[i] -= lr * (g * x + l2 * W[i]); b -= lr * g * 0.1;
      }
    }
    this.MODEL = { W, b, n, pos };
  }
  risk(it) { if (!this.MODEL) return 0.5; let z = this.MODEL.b; for (const [i, x] of this.vec(it)) z += this.MODEL.W[i] * x; return 1 / (1 + Math.exp(-z)); }
  coverFn(ST) {
    const av = Object.keys(ST.study.resp).map(id => this.byId.get(id)).filter(Boolean).slice(-400).map(it => this.vec(it));
    return it => { const v = new Map(this.vec(it)); let m = 0; for (const a of av) { let s = 0; for (const [i, x] of a) if (v.has(i)) s += v.get(i) * x; if (s > m) m = s; } return m; };
  }
  exploreScore(it, cov) { return (1 + 0.6 * (it.f || 0)) * (1 - Math.min(1, cov(it) * 2.5)) + Math.random() * 0.15; }

  // Estado de memoria de una pregunta vista. Si aún no tiene, se deduce de lo guardado antes (respuesta y repaso viejo).
  memOf(ST, id) {
    const st = ST.study, m = (st.mem || {})[id]; if (m) return m;
    const r = st.resp[id]; if (!r) return null;
    const c = (st.rep || {})[id], t = r.ts || Date.now();
    if (c && c.mastered) return { S: 30, t, k: 3, l: 1, done: true };
    const S = c && c.stage ? [0.3, 3, 7][Math.min(2, c.stage)] : firstS(r.ok, r.conf);
    return { S, t, k: r.ok && r.conf === 's' ? 1 : 0, l: r.ok ? 0 : 1 };
  }
  // Probabilidad de fallarla hoy: olvido según tu historial; el modelo de contenido acorta la estabilidad
  // de las que predice difíciles para ti y alarga la de las fáciles.
  pFail(ST, it, now = Date.now()) {
    const m = this.memOf(ST, it.id); if (!m || m.done) return 0;
    return 1 - recall((now - m.t) / DAY, m.S * (1.3 - 0.6 * this.risk(it)));
  }
  // Vistas del banco (no retiradas) ordenadas por riesgo de fallarlas hoy. Con min, solo las que pasan ese riesgo.
  repasos(ST, { min = RISK_MIN, exclude = new Set() } = {}) {
    const now = Date.now(), out = [];
    for (const id of Object.keys(ST.study.resp)) {
      const it = this.byId.get(id); if (!it || it.set !== 'pool' || exclude.has(id)) continue;
      const m = this.memOf(ST, id); if (!m || m.done) continue;
      const p = this.pFail(ST, it, now); if (p >= min) out.push({ it, p, v: p * (1 + 0.15 * (it.f || 0)) });
    }
    return out.sort((a, b) => b.v - a.v);
  }
  dueRepasos(ST) { return this.repasos(ST).map(x => x.it); }
  unseenPool(ST) { return this.pool.filter(i => !ST.study.resp[i.id]); }

  // Bloque estándar.
  // - Arranque equilibrado: con menos de WARM_N respuestas en el banco y sin el Simulacro 1 terminado, las nuevas se
  //   reparten según el peso de cada área en el ENAM y, dentro de cada área, por exploración (temas frecuentes y poco
  //   cubiertos); el riesgo del modelo no decide todavía.
  // - Luego: >50% de las nuevas por exploración y el resto por riesgo predicho.
  // - Repasos: hasta 20% (las vistas con más riesgo hoy). Si ya no quedan no vistas, se completa con repasos.
  // - Tope por área, siempre: ninguna área pasa de ~1.5 veces su peso en el ENAM dentro del bloque (mínimo 1);
  //   solo si no alcanzan preguntas de otras áreas se rellena por encima del tope.
  // Con swap (usuarios con IA): cada repaso se sirve como una pregunta hermana aún no vista; si no hay, ese repaso se
  // salta (nunca se repite la pregunta). Sin swap (versión gratis), el repaso es la misma pregunta.
  warmup(ST) {
    const base = ST.attempts && ST.attempts[BASE_SIM];
    if (base && base.status === 'done') return false;
    let n = 0; for (const id of Object.keys(ST.study.resp)) { const it = this.byId.get(id); if (it && it.set === 'pool') n++; }
    return n < WARM_N;
  }
  // noRep: sin repasos (cuando no hay preguntas hermanas con IA, una pregunta vista no vuelve a salir)
  // skip: ids ya respondidos en una práctica o bloque abiertos (aún no guardados en resp)
  selectBlockA(ST, SZ, { swap = null, noRep = false, skip = null } = {}) {
    this.train(ST);
    const warm = this.warmup(ST), cov = this.coverFn(ST);
    const cap = a => Math.max(1, Math.ceil(1.5 * SZ * (AREA_W[a] || 2) / AREA_TOT));
    const off = this.unseenPool(ST).filter(i => !skip || !skip.has(i.id)).map(i => [i, this.risk(i)]).sort((a, b) => b[1] - a[1]);
    const asRep = list => { if (!swap) return list.map(x => [x.it, x.p, null]); const out = [];
      for (const x of list) { const g = swap(x.it); if (g) out.push([g, x.p, x.it.id]); } return out; };
    let reps = noRep ? [] : asRep(this.repasos(ST));
    if (!noRep && off.length + reps.length < SZ) { const have = new Set(reps.map(x => x[2] || x[0].id)); reps = [...reps, ...asRep(this.repasos(ST, { min: 0, exclude: have }))]; }
    let ng = Math.min(reps.length, Math.round(SZ * 0.2));
    if (off.length < SZ - ng) ng = Math.min(reps.length, SZ - off.length);
    const cnt = {}, area = it => it.area || 'MED', room = it => (cnt[area(it)] || 0) < cap(area(it)), take = it => { cnt[area(it)] = (cnt[area(it)] || 0) + 1; };
    // repasos (con tope por área)
    const repU = [];
    for (const x of reps) { if (repU.length >= ng) break; if (room(x[0])) { take(x[0]); repU.push({ it: x[0], p: x[1], rep: true, src: x[2] }); } }
    // orden de preferencia para las nuevas
    const ex = off.map(x => [x, this.exploreScore(x[0], cov)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    let ordered;
    const nNew = SZ - repU.length;
    if (warm) {
      const byA = {}; for (const x of ex) (byA[area(x[0])] = byA[area(x[0])] || []).push(x);
      const ks = Object.keys(AREA_W).filter(a => byA[a]), wsum = ks.reduce((t, a) => t + AREA_W[a], 0) || 1;
      const raw = ks.map(a => [a, nNew * AREA_W[a] / wsum]), q = {}; let used = 0;
      for (const [a, r] of raw) { q[a] = Math.floor(r); used += q[a]; }
      for (const [a] of raw.sort((x, y) => (y[1] % 1) - (x[1] % 1))) { if (used >= nNew) break; q[a]++; used++; }
      const first = []; for (const a of ks) first.push(...byA[a].slice(0, q[a]));
      const firstIds = new Set(first.map(x => x[0].id));
      ordered = [...first, ...ex.filter(x => !firstIds.has(x[0].id))];
    } else {
      const nE = Math.min(off.length, Math.round(SZ * 0.5)), pickE = ex.slice(0, nE), ids = new Set(pickE.map(x => x[0].id));
      ordered = [...pickE, ...off.filter(x => !ids.has(x[0].id))];
    }
    const newU = [], usedIds = new Set();
    for (const x of ordered) { if (newU.length >= nNew) break; if (room(x[0])) { take(x[0]); usedIds.add(x[0].id); newU.push({ it: x[0], p: x[1], rep: false }); } }
    // si los topes dejaron huecos: primero más repasos con espacio, luego cualquier nueva, luego cualquier repaso
    const repIds = new Set(repU.map(u => u.it.id));
    for (const x of reps) { if (repU.length + newU.length >= SZ) break; if (!repIds.has(x[0].id) && room(x[0])) { take(x[0]); repIds.add(x[0].id); repU.push({ it: x[0], p: x[1], rep: true, src: x[2] }); } }
    for (const x of ordered) { if (repU.length + newU.length >= SZ) break; if (!usedIds.has(x[0].id)) { take(x[0]); usedIds.add(x[0].id); newU.push({ it: x[0], p: x[1], rep: false }); } }
    for (const x of reps) { if (repU.length + newU.length >= SZ) break; if (!repIds.has(x[0].id)) { take(x[0]); repIds.add(x[0].id); repU.push({ it: x[0], p: x[1], rep: true, src: x[2] }); } }
    const units = [...newU, ...repU].map(u => [u, (warm ? 0.5 : u.p) + (u.rep ? 0.2 : 0) + Math.random() * 0.3]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    return units.slice(0, SZ);
  }

  // Registra una respuesta (bloques y práctica por tema) y actualiza la memoria de esa pregunta.
  record(ST, it, ans, conf, mode, p) {
    const s = ST.study, ok = ans === it.k, now = Date.now(); const prev = s.resp[it.id];
    const m0 = it.set === 'pool' ? this.memOf(ST, it.id) : null;   // antes de pisar la respuesta anterior
    s.resp[it.id] = { a: ans, ok, conf, ts: now, mode, p: Math.round((p ?? this.risk(it)) * 100) / 100, n: (prev ? prev.n || 1 : 0) + 1 };
    if (it.set !== 'pool') return;
    s.mem = s.mem || {};
    s.mem[it.id] = Engine.nextMem(m0, ok, conf, now);
  }
  // Respuesta a una pregunta hermana: cuenta en la memoria de la pregunta original del banco
  recordMem(ST, it, ok, conf) {
    if (!it || it.set !== 'pool') return;
    const s = ST.study; s.mem = s.mem || {};
    s.mem[it.id] = Engine.nextMem(this.memOf(ST, it.id), ok, conf, Date.now());
  }
  // Nueva estabilidad tras responder. Acertar cuando ya costaba recordar (R baja) la sube más; repetir al toque, poco.
  static nextMem(m0, ok, conf, now = Date.now()) {
    if (!m0) { const S = firstS(ok, conf); return { S, t: now, k: ok && conf === 's' ? 1 : 0, l: ok ? 0 : 1 }; }
    const R = recall((now - m0.t) / DAY, m0.S); let S = m0.S, k = m0.k || 0, l = m0.l || 0;
    if (!ok) { S = Math.max(0.3, Math.min(1, S * 0.3)); k = 0; l++; }
    else if (conf === 'g') { S = Math.max(0.4, Math.min(1, S * 0.5)); k = 0; }
    else if (conf === 'd') { S = S * (1.05 + 1.5 * (1 - R)); k = 0; }
    else { S = S * (1.1 + 5 * (1 - R)); k++; }
    S = Math.min(365, Math.round(S * 100) / 100);
    const m = { S, t: now, k, l }; if (k >= 3 && S >= 21) m.done = true;
    return m;
  }
}
