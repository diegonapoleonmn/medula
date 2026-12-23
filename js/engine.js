// Motor de estudio (portado de la app original, sin IA):
// rasgos TF-IDF hasheados + regresión logística que predice el riesgo de fallar cada pregunta,
// exploración ponderada por frecuencia y repasos espaciados de los errores propios.

export const SPACE = [1, 3, 7];           // días hasta el siguiente repaso según la etapa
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

  dueRepasos(ST, exclude = new Set()) {
    const t = today();
    return Object.entries(ST.study.rep || {}).filter(([id, c]) => !c.mastered && c.due <= t && !exclude.has(id) && this.byId.has(id))
      .map(([id, c]) => { const it = this.byId.get(id); return { it, v: (c.hot ? 1.5 : 1) * (1 + 0.6 * (it.f || 0)) * Math.min(3, 1 + (t - c.due) / 2) * (0.5 + this.risk(it)) }; })
      .sort((a, b) => b.v - a.v).map(x => x.it);
  }
  unseenPool(ST) { return this.pool.filter(i => !ST.study.resp[i.id]); }

  // Bloque A: >50% preguntas no vistas elegidas por exploración (temas frecuentes y poco cubiertos),
  // el resto por riesgo predicho; hasta 15% repasos de errores vencidos.
  selectBlockA(ST, SZ) {
    this.train(ST);
    const off = this.unseenPool(ST).map(i => [i, this.risk(i)]).sort((a, b) => b[1] - a[1]);
    const reps = this.dueRepasos(ST).map(i => [i, this.risk(i)]);
    let ng = Math.min(reps.length, Math.round(SZ * 0.15));
    if (off.length < SZ - ng) ng = Math.min(reps.length, SZ - off.length);
    const nE = Math.min(off.length, Math.round(SZ * 0.5)), cov = this.coverFn(ST);
    const byE = off.map(x => [x, this.exploreScore(x[0], cov)]).sort((a, b) => b[1] - a[1]);
    const pickE = byE.slice(0, nE).map(x => x[0]), ids = new Set(pickE.map(x => x[0].id));
    const ordered = [...pickE, ...off.filter(x => !ids.has(x[0].id))];
    const t = today();
    const units = [...ordered.slice(0, Math.max(0, SZ - ng)).map(x => ({ it: x[0], p: x[1], rep: false })), ...reps.slice(0, ng).map(x => ({ it: x[0], p: x[1], rep: true }))]
      .map(u => { const c = (ST.study.rep || {})[u.it.id]; const due = u.rep && c && c.due <= t ? 0.2 : 0; return [u, u.p + due + Math.random() * 0.3]; })
      .sort((a, b) => b[1] - a[1]).map(x => x[0]);
    return units.slice(0, SZ);
  }

  // Registra una respuesta del modo estudio y actualiza el repaso espaciado.
  record(ST, it, ans, conf, mode, p, isRep) {
    const s = ST.study, ok = ans === it.k, t = today(); const prev = s.resp[it.id];
    s.resp[it.id] = { a: ans, ok, conf, ts: Date.now(), mode, p: Math.round((p ?? this.risk(it)) * 100) / 100, n: (prev ? prev.n || 1 : 0) + 1 };
    s.rep = s.rep || {};
    if (it.set !== 'pool') return;
    const c = s.rep[it.id];
    if (c && !c.mastered && (isRep || c.due <= t)) {
      if (ok && conf !== 'g') { c.stage++; if (c.stage >= 3) c.mastered = true; else c.due = t + SPACE[c.stage]; }
      else { c.stage = 0; c.due = t + SPACE[0]; c.hot = c.hot || conf === 's'; }
    } else if (!c && (!ok || conf === 'g')) {
      s.rep[it.id] = { stage: 0, due: t + SPACE[0], hot: conf === 's', since: t };
    }
  }
}
