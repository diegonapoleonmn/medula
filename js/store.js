// Guardado y cuentas. Dos modos con la misma interfaz:
//  - demo: cuentas falsas y progreso en localStorage (para probar sin Supabase)
//  - supabase: cuentas reales, progreso en la tabla user_docs y banco en tablas protegidas
import { EXAM, SUPABASE_URL, SUPABASE_ANON_KEY, REQUIRE_ACCESS } from './config.js';

const LS = 'medula.v1';
const lsGet = (k, d) => { try { const v = localStorage.getItem(LS + ':' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(LS + ':' + k, JSON.stringify(v)); } catch (e) { console.warn('localStorage lleno', e); } };
const lsDel = k => { try { localStorage.removeItem(LS + ':' + k); } catch (e) {} };

function slugId(email) { let h = 2166136261; for (const c of email) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return 'demo-' + (h >>> 0).toString(36); }

class DemoStore {
  constructor() { this.mode = 'demo'; this.user = null; this.recovery = false; }
  async init() { const s = lsGet('session', null); this.user = s && s.id ? s : null; return this.user; }
  async signUp(email, password) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Escribe un correo válido.');
    if (String(password || '').length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
    const users = lsGet('users', {}); if (users[email]) throw new Error('Ya existe una cuenta con ese correo. Inicia sesión.');
    users[email] = { id: slugId(email), email, created: Date.now() }; lsSet('users', users);
    this.user = users[email]; lsSet('session', this.user); return { user: this.user, needsConfirm: false };
  }
  async signIn(email, password) {
    email = String(email || '').trim().toLowerCase(); const users = lsGet('users', {});
    if (!users[email]) throw new Error('No hay una cuenta con ese correo en este navegador. Regístrate primero.');
    if (!password) throw new Error('Escribe tu contraseña.');
    this.user = users[email]; lsSet('session', this.user); return this.user;
  }
  async resetPassword() { return true; }
  async updatePassword() { return true; }
  async signOut() { await this.flush(); this.user = null; lsDel('session'); }
  async loadContent() {
    const r = await fetch('data/questions.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('No se encontró data/questions.json');
    const d = await r.json();
    const ok = x => !x.exam || x.exam === EXAM;
    const acc = await this.getAccess(), locked = acc.required && !acc.paid, show = x => !locked || x.free;
    return { items: d.items.filter(ok).filter(x => !x.hidden).filter(show), sims: d.sims.filter(ok), temas: (d.temas || []).filter(ok).filter(show) };
  }
  // Pago simulado: en demo no se cobra nada; el botón solo marca la cuenta como pagada en este navegador.
  async getAccess() { const until = this.user ? lsGet('demo-paid:' + EXAM + ':' + this.user.id, null) : null;
    return { required: !!REQUIRE_ACCESS, paid: !!until && new Date(until) > new Date(), until }; }
  async startCheckout() { const until = new Date(Date.now() + 120 * 864e5).toISOString(); lsSet('demo-paid:' + EXAM + ':' + this.user.id, until); return { demo: true }; }
  async confirmPayment() { return { ok: true }; }
  _key() { return 'docs:' + EXAM + ':' + this.user.id; }
  async loadDocs() { return lsGet(this._key(), {}); }
  saveDoc(key, data) { const all = lsGet(this._key(), {}); all[key] = data; lsSet(this._key(), all); }
  saveDocs(map) { const all = lsGet(this._key(), {}); Object.assign(all, map); lsSet(this._key(), all); }
  deleteDoc(key) { const all = lsGet(this._key(), {}); delete all[key]; lsSet(this._key(), all); }
  async report() { return true; }
  async flush() { return true; }
  // Preguntas generadas con IA: en demo no hay (las crea la función "generar" de Supabase)
  async loadGen() { return []; }
  async requestGen() { return null; }
  onAuthChange() {}
}

class SupaStore {
  constructor() { this.mode = 'supabase'; this.genEnabled = true; this.user = null; this.sb = null; this.pending = new Map(); this.timer = null; this.recovery = false; this.status = 'ok'; this.onStatus = () => {}; }
  async init() {
    const mod = await import('https://esm.sh/@supabase/supabase-js@2');
    this.sb = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    this.sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'PASSWORD_RECOVERY') { this.recovery = true; if (this._cb) this._cb('recovery'); }
      if (!(session && session.user) && this.guest) return;   // en modo prueba sin cuenta no hay sesión: se queda como visitante
      this.user = session && session.user ? { id: session.user.id, email: session.user.email } : null;
      if (this.user) this.guest = false;
    });
    const { data } = await this.sb.auth.getSession();
    const s = data && data.session; this.user = s ? { id: s.user.id, email: s.user.email } : null;
    if (/type=recovery/.test(location.hash + location.search)) this.recovery = true;
    window.addEventListener('beforeunload', () => { this.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(); });
    return this.user;
  }
  onAuthChange(cb) { this._cb = cb; }
  _err(e) { const m = (e && e.message) || String(e);
    if (/Invalid login credentials/i.test(m)) return new Error('Correo o contraseña incorrectos.');
    if (/Email not confirmed/i.test(m)) return new Error('Primero confirma tu correo: revisa tu bandeja (y spam).');
    if (/already registered/i.test(m)) return new Error('Ya existe una cuenta con ese correo. Inicia sesión.');
    if (/Password should be/i.test(m)) return new Error('La contraseña debe tener al menos 6 caracteres.');
    if (/rate limit/i.test(m)) return new Error('Demasiados intentos. Espera unos minutos y vuelve a intentar.');
    return new Error(m); }
  _redirect() { return location.origin + location.pathname; }
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email: String(email).trim(), password, options: { emailRedirectTo: this._redirect() } });
    if (error) throw this._err(error);
    if (data.session) { this.user = { id: data.user.id, email: data.user.email }; return { user: this.user, needsConfirm: false }; }
    return { user: null, needsConfirm: true };
  }
  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: String(email).trim(), password });
    if (error) throw this._err(error);
    this.user = { id: data.user.id, email: data.user.email }; return this.user;
  }
  async resetPassword(email) {
    const { error } = await this.sb.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: this._redirect() + '#nueva-clave' });
    if (error) throw this._err(error); return true;
  }
  async updatePassword(pw) { const { error } = await this.sb.auth.updateUser({ password: pw }); if (error) throw this._err(error); this.recovery = false; return true; }
  async signOut() { await this.flush(); await this.sb.auth.signOut(); this.user = null; }
  async _all(table, cols) {
    const out = []; const step = 1000;
    for (let from = 0; ; from += step) {
      const { data, error } = await this.sb.from(table).select(cols).eq('exam', EXAM).range(from, from + step - 1);
      if (error) throw this._err(error);
      out.push(...data); if (data.length < step) break;
    }
    return out;
  }
  async loadContent() {
    const [items, sims, temas] = await Promise.all([this._all('items', 'data'), this._all('sims', 'data,sort'), this._all('temas', 'data')]);
    return { items: items.map(r => r.data), sims: sims.sort((a, b) => (a.sort || 0) - (b.sort || 0)).map(r => r.data), temas: temas.map(r => r.data) };
  }
  async getAccess() {
    const [st, ac] = await Promise.all([
      this.sb.from('app_settings').select('require_access').eq('id', 1).maybeSingle(),
      this.sb.from('access').select('valid_until').eq('exam', EXAM).maybeSingle()]);
    const required = st.error ? true : !(st.data && st.data.require_access === false);
    const until = ac.data ? ac.data.valid_until : null;
    return { required, paid: !!until && new Date(until) > new Date(), until };
  }
  async _fn(body) {
    const { data, error } = await this.sb.functions.invoke('mercadopago', { body });
    if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) {} throw new Error(m || 'No se pudo conectar con el pago.'); }
    return data;
  }
  async startCheckout() { return this._fn({ action: 'crear' }); }        // devuelve {url} de Mercado Pago o {already:true}
  async confirmPayment(orderId) { return this._fn({ action: 'confirmar', order_id: String(orderId || '') }); }
  async loadDocs() {
    const out = {}; const { data, error } = await this.sb.from('user_docs').select('key,data').eq('exam', EXAM);
    if (error) throw this._err(error);
    for (const r of data) out[r.key] = r.data;
    const local = lsGet('pending:' + EXAM + ':' + this.user.id, null);   // cambios que no alcanzaron a subir
    if (local) { Object.assign(out, local); for (const [k, v] of Object.entries(local)) this.pending.set(k, v); this._schedule(10); }
    return out;
  }
  _backupPending() { lsSet('pending:' + EXAM + ':' + this.user.id, Object.fromEntries(this.pending)); }
  saveDoc(key, data) { if (!this.user) return; this.pending.set(key, JSON.parse(JSON.stringify(data))); this._backupPending(); this._schedule(1500); }
  saveDocs(map) { for (const [k, v] of Object.entries(map)) this.pending.set(k, JSON.parse(JSON.stringify(v))); this._backupPending(); this._schedule(10); }
  async deleteDoc(key) { this.pending.delete(key); this._backupPending(); if (this.user) await this.sb.from('user_docs').delete().eq('exam', EXAM).eq('key', key); }
  _schedule(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), ms); }
  async flush() {
    if (!this.user || !this.pending.size) return true;
    const rows = [...this.pending.entries()].map(([key, data]) => ({ user_id: this.user.id, exam: EXAM, key, data, updated_at: new Date().toISOString() }));
    const sent = new Map(this.pending); this.pending.clear();
    const { error } = await this.sb.from('user_docs').upsert(rows, { onConflict: 'user_id,exam,key' });
    if (error) { for (const [k, v] of sent) if (!this.pending.has(k)) this.pending.set(k, v); this._backupPending(); this.status = 'error'; this.onStatus('error'); this._schedule(15000); return false; }
    this._backupPending(); if (!this.pending.size) lsDel('pending:' + EXAM + ':' + this.user.id);
    if (this.status !== 'ok') { this.status = 'ok'; this.onStatus('ok'); }
    return true;
  }
  async report(itemId, note) { if (!this.user) return; await this.sb.from('reports').insert({ user_id: this.user.id, exam: EXAM, item_id: itemId, note: note || '' }); }
  // Preguntas generadas con IA (tabla gen_items). Si la tabla o la función no existen, no pasa nada.
  async loadGen() {
    if (!this.user) return [];
    try { const { data, error } = await this.sb.from('gen_items').select('data').eq('exam', EXAM).order('created_at', { ascending: true }).limit(2000); return error || !data ? [] : data.map(r => r.data); }
    catch (e) { return []; }
  }
  async requestGen(ids, more = []) {
    if (!this.user || !((ids && ids.length) || (more && more.length))) return null;
    try { const { data, error } = await this.sb.functions.invoke('generar', { body: { action: 'generar', ids: ids || [], more: more || [] } }); return error ? null : data; }
    catch (e) { return null; }
  }
}

// ---------- prueba gratis sin cuenta ----------
// El visitante usa la misma web con un usuario "guest": solo ve la muestra gratis (en Supabase lo asegura la política
// de anon) y su avance se guarda en este navegador. Al crear cuenta o entrar, ese avance se suma a su cuenta.
const GUEST_DOCS = 'guestdocs:' + EXAM;
function mergeDocs(acc, g) {
  const out = Object.assign({}, acc), changed = {};
  for (const [k, v] of Object.entries(g || {})) {
    if (k === 'study' && out.study) {
      const st = JSON.parse(JSON.stringify(out.study)); let ch = false;
      for (const f of ['resp', 'rep', 'err', 'reports']) { st[f] = st[f] || {}; for (const [id, x] of Object.entries((v && v[f]) || {})) if (!(id in st[f])) { st[f][id] = x; ch = true; } }
      if (ch) { out.study = st; changed.study = st; }
    } else if (!(k in out)) { out[k] = v; changed[k] = v; }
  }
  return { out, changed };
}
function withGuest(b) {
  const real = {};
  for (const k of ['init', 'getAccess', 'loadDocs', 'saveDoc', 'saveDocs', 'deleteDoc', 'flush', 'report', 'loadGen', 'requestGen', 'signIn', 'signUp', 'signOut', 'startCheckout']) real[k] = b[k].bind(b);
  const G = () => !!(b.user && b.user.guest);
  b.guest = false;
  b.startGuest = () => { lsSet('guestmode', 1); b.guest = true; b.user = { id: 'guest', email: '', guest: true }; return b.user; };
  // Sin sesión se entra directo en modo prueba (no hay pantalla de login obligatoria)
  b.init = async () => { const u = await real.init(); if (!u) b.startGuest(); return b.user; };
  b.getAccess = async () => G() ? { required: true, paid: false, until: null } : real.getAccess();
  b.loadDocs = async () => {
    if (G()) return lsGet(GUEST_DOCS, {});
    const acc = await real.loadDocs(), g = lsGet(GUEST_DOCS, null);
    if (!g) return acc;
    const { out, changed } = mergeDocs(acc, g);
    if (Object.keys(changed).length) real.saveDocs(changed);
    lsDel(GUEST_DOCS); return out;
  };
  b.saveDoc = (key, data) => { if (!G()) return real.saveDoc(key, data); const all = lsGet(GUEST_DOCS, {}); all[key] = data; lsSet(GUEST_DOCS, all); };
  b.saveDocs = map => { if (!G()) return real.saveDocs(map); const all = lsGet(GUEST_DOCS, {}); Object.assign(all, map); lsSet(GUEST_DOCS, all); };
  b.deleteDoc = async key => { if (!G()) return real.deleteDoc(key); const all = lsGet(GUEST_DOCS, {}); delete all[key]; lsSet(GUEST_DOCS, all); };
  b.flush = async () => G() ? true : real.flush();
  b.report = async (...a) => G() ? true : real.report(...a);
  b.loadGen = async () => G() ? [] : real.loadGen();
  b.requestGen = async (ids, more) => G() ? null : real.requestGen(ids, more);
  b.startCheckout = async () => { if (G()) throw new Error('Crea tu cuenta o inicia sesión para pagar.'); return real.startCheckout(); };
  const leave = u => { if (u && u.id && !u.guest) { b.guest = false; lsDel('guestmode'); } return u; };
  b.signIn = async (...a) => leave(await real.signIn(...a));
  b.signUp = async (...a) => { const r = await real.signUp(...a); leave(r && r.user); return r; };
  b.signOut = async () => { if (!G()) await real.signOut(); b.startGuest(); };
  return b;
}

export const store = withGuest(SUPABASE_URL ? new SupaStore() : new DemoStore());
