import * as C from './config.js';
import { store } from './store.js';
import { Engine, today, BASE_SIM, RISK_MIN } from './engine.js';
import { BANCO } from './catalog.js';

/* ---------- constantes ---------- */
const AREAS = { MED: ['Medicina', 40], PED: ['Pediatría', 34], EMG: ['Emergencias y críticos', 16], GO: ['Gineco-obstetricia', 30], CIR: ['Cirugía general', 30], SP: ['Salud pública y prevención', 14], CB: ['Ciencias básicas', 10], ETI: ['Ética', 2], INV: ['Investigación', 2], GES: ['Gestión', 2] };
const CONF = [['s', 'Seguro'], ['d', 'Dudo'], ['g', 'Adiviné']];
const ERR = [['k', 'No sabía'], ['r', 'Leí mal']];   // "Leí mal" no cuenta para el modelo de riesgo (ver engine.trainingRows)
const SEC = [['d', 'Definición'], ['c', 'Clínica'], ['dx', 'Diagnóstico'], ['m', 'Manejo']];
const L = 'ABCD';
const ZONES = [[0.8001, 'Muy fácil', 'Más de 80%: ya dominas buena parte de esto. Más alto no siempre es mejor; sigue con el Bloque estándar, que prioriza lo que más te cuesta.'], [0.70, 'Zona ideal', 'Entre 70 y 80%: cuesta lo justo para encontrar lo que te falta.'], [0, 'Exigente', 'Menos de 70%: está costando. Revisa tus errores con calma; esas preguntas volverán como repaso.']];
const zoneOf = p => ZONES.find(z => p >= z[0]);
// Tips de estudio con evidencia (rotan en el Inicio)
const TIPS = [
  ['Responder preguntas fija más que releer el resumen.', 'Roediger y Karpicke, 2006'],
  ['Repasar en días separados retiene más que repasar todo junto.', 'Cepeda et al., 2006'],
  ['Mezclar temas te enseña a distinguir cuadros parecidos.', 'Rohrer y Taylor, 2007'],
  ['Un error con mucha seguridad, una vez corregido, se recuerda mejor.', 'Butterfield y Metcalfe, 2001'],
  ['Intentar responder antes de leer la explicación mejora lo que aprendes después, aunque falles.', 'Kornell, Hays y Bjork, 2009'],
  ['Lo que cuesta un poco se queda más: las dificultades deseables.', 'Bjork, 1994'],
  ['Dormir bien después de estudiar ayuda a consolidar lo aprendido.', 'Diekelmann y Born, 2010'],
  ['Corregir cada error justo después de responder evita que se fije la respuesta equivocada.', 'Butler y Roediger, 2008'],
  ['Practicar con tiempo, como en el examen, entrena el ritmo que necesitarás ese día.', 'Simulacros en Médula'],
  ['Ver la explicación aunque hayas acertado afianza los aciertos dudosos.', 'Butler, Karpicke y Roediger, 2008'],
  ['Repasar justo cuando estás por olvidar retiene más con menos repasos.', 'Ye et al., 2022 (FSRS)'],
];
const JOKES = [   // de vez en cuando, en la pantalla de carga
  'Cargando más rápido que una interconsulta a cardiología.',
  'Esto carga antes de que salgan los resultados del laboratorio.',
  'Paciente de 45 años que acude por… sí, ya sabes cómo empieza.',
  'Mientras carga, toma agua. Tus riñones y la pregunta de nefro te lo agradecen.',
  'Ni la guardia nocturna te pide tan poco: solo un bloque.',
  'Buscando la alternativa «todas las anteriores»… no hay, lo sentimos.',
  'Calentando el estetoscopio…',
  'El café corre por tu cuenta.',
];
let loadT = null, loadStart = 0;
const LOAD_MIN = 2000;   // la pantalla de carga con el nombre se ve al menos 2 s
function stopLoader() { clearInterval(loadT); loadT = null; }
async function loaderMin() { if (!loadStart) return; const w = LOAD_MIN - (Date.now() - loadStart); loadStart = 0; if (w > 0) await new Promise(r => setTimeout(r, w)); }
function showLoader() {
  stopLoader(); loadStart = Date.now();
  let n = Math.floor(Math.random() * TIPS.length), k = 0;
  const pick = () => { k++; if (k % 4 === 0) return [JOKES[Math.floor(Math.random() * JOKES.length)], '']; n = (n + 1) % TIPS.length; return TIPS[n]; };
  const draw = ([t, src]) => `<p class="lt">${esc(t)}</p><div class="small mut">${src ? esc(src) : '😄'}</div>`;
  app.innerHTML = `<div class="wrap narrow"><div class="loader"><h1 class="lbrand">${esc(C.BRAND)}</h1><div class="spin" aria-hidden="true"></div><p class="mut small" style="margin:12px 0 18px">Cargando preguntas…</p><div class="card tipc" id="ltip">${draw(pick())}</div></div></div>`;
  loadT = setInterval(() => { const el = document.getElementById('ltip'); if (!el) return stopLoader(); el.classList.add('fade'); setTimeout(() => { el.innerHTML = draw(pick()); el.classList.remove('fade'); }, 250); }, 4000);
}
const TOUR = [
  ['Ahorra tiempo', 'Estudia solo lo que te falta, no lo que ya dominas.'],
  ['Preguntas como el ENAM', 'Basadas en exámenes reales, con la explicación de cada alternativa y, cuando ayuda, la trampa y un tip para recordar.'],
  ['Lo que más riesgo tienes de fallar', 'El modelo aprende de ti y te trae de vuelta lo que estás por olvidar, justo a tiempo.' + (C.AI_GEN ? ' Y nunca repites una pregunta: cuando fallas, se crea una nueva del mismo tema.' : '')],
  ['Practica como el día del examen', `${C.CATALOG.simulacros} simulacros de 180 preguntas con tiempo, o bloques en modo examen o modo tutor. Te sugerimos empezar con el Simulacro 1 para conocer tu punto de partida.`],
  ['Respaldado por evidencia', '<ul class="tourl"><li>Practicar con preguntas retiene más que releer <span class="mut">(Roediger y Karpicke, 2006)</span>.</li><li>Repasar espaciado retiene más que repasar todo junto <span class="mut">(Cepeda et al., 2006)</span>.</li><li>Mezclar temas ayuda a elegir la respuesta correcta <span class="mut">(Rohrer y Taylor, 2007)</span>.</li><li>Ver la explicación después de responder corrige errores y afianza los aciertos dudosos; por eso te pedimos tu seguridad <span class="mut">(Butler, Karpicke y Roediger, 2008)</span>.</li><li>El momento de cada repaso se calcula con un modelo de olvido tipo FSRS <span class="mut">(Ye et al., 2022)</span>.</li></ul>'],
];
const TOUR_KEY = 'medula.v1:tour';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const $ = s => document.querySelector(s);
const app = $('#app');
const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const fdate = ts => new Date(ts).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const dayOf = ts => { const d = new Date(ts); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };

/* ---------- estado ---------- */
let DATA = null, BY = new Map(), SIMS = new Map(), TEMA = new Map(), ENG = null;
let GEN = [];   // preguntas generadas con IA para este usuario (tabla gen_items)
let ST = null, sess = null, tick = null, authMsg = '';
let F = { cells: [], flag: false }, revLimit = 50, keepF = false;   // filtros de revisión (selección múltiple)   // filtros de revisión
let ACC = null, PAYRET = null, payPoll = null;          // acceso pagado y vuelta desde Mercado Pago
// Precio vigente: el de lanzamiento hasta LAUNCH_UNTIL, después el normal (cambia solo)
const launchOn = () => { const end = new Date(C.LAUNCH_UNTIL || ''); return !!C.LAUNCH_PRICE_LABEL && !isNaN(end) && Date.now() <= end.getTime(); };
const price = () => launchOn() ? C.LAUNCH_PRICE_LABEL : C.PRICE_LABEL;
const unlockLbl = () => 'Desbloquear todo · ' + (launchOn() ? `<s class="was">${esc(C.PRICE_LABEL)}</s> ${esc(C.LAUNCH_PRICE_LABEL)} por lanzamiento` : esc(price()));
const launchNote = () => launchOn() ? `Precio de lanzamiento ${C.LAUNCH_PRICE_LABEL} hasta el ${new Date(C.LAUNCH_UNTIL).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', timeZone: 'America/Lima' })} (luego ${C.PRICE_LABEL}).` : '';
const locked = () => !!(ACC && ACC.required && !ACC.paid);
const isGuest = () => !!(store.user && store.user.guest);   // probando sin cuenta
const fday = ts => new Date(ts).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
// Mercado Pago vuelve a la web con ?pago=1&payment_id=...&status=...
{ const q = new URLSearchParams(location.search); if (q.has('pago')) { PAYRET = { id: q.get('order_id') || q.get('payment_id') || q.get('collection_id') || '', status: q.get('status') || q.get('collection_status') || '' }; window.history.replaceState(null, '', location.pathname + '#pago'); } }

const blank = () => ({ study: { resp: {}, rep: {}, reports: {}, err: {}, plan: { blocks: 2, size: 40 } }, attempts: {}, sessions: {} });
function fromDocs(docs) {
  const s = blank();
  if (docs.study) s.study = Object.assign(s.study, docs.study);
  for (const k of ['resp', 'rep', 'reports', 'err']) s.study[k] = s.study[k] || {};
  s.study.plan = Object.assign({ blocks: 2, size: 40 }, s.study.plan || {});
  if (s.study.plan.blocks === 4 && !s.study.plan.custom) s.study.plan.blocks = 2;   // el default antiguo era 4; si nunca lo cambiaste pasa a 2
  for (const [k, v] of Object.entries(docs)) {
    if (k.startsWith('attempt:')) s.attempts[k.slice(8)] = v;
    if (k.startsWith('session:')) s.sessions[k.slice(8)] = v;
  }
  return s;
}
function toDocs() {
  const d = { study: ST.study };
  for (const [k, v] of Object.entries(ST.attempts)) d['attempt:' + k] = v;
  for (const [k, v] of Object.entries(ST.sessions)) d['session:' + k] = v;
  return d;
}
const saveStudy = () => store.saveDoc('study', ST.study);
// Bloque estándar: hasta que la persona elija, abre en Modo tutor con 10 preguntas (gratis) o 20 (acceso completo); luego recuerda lo suyo
const planMode = () => { const p = ST.study.plan; return p.modeSet ? (p.mode === 'estudio' ? 'estudio' : 'examen') : 'estudio'; };
const planSize = () => { const p = ST.study.plan; return p.sizeSet ? p.size : locked() ? 10 : 20; };
const saveAttempt = id => store.saveDoc('attempt:' + id, ST.attempts[id]);
const saveSess = x => { ST.sessions[x.id] = x; store.saveDoc('session:' + x.id, x); };

function toast(t) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2600); }

/* ---------- marco ---------- */
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); };
function themeBtn() { const b = $('#themeBtn'); if (!b) return; const d = isDark(); b.textContent = d ? '☀️' : '🌙'; b.title = d ? 'Cambiar a modo día' : 'Cambiar a modo noche'; b.setAttribute('aria-label', b.title); }
function shell() {
  themeBtn();
  document.title = C.BRAND + ' · Banco ' + C.EXAM_LABEL;
  $('#brandName').textContent = C.BRAND;
  $('#foot').textContent = `No afiliado a ASPEFAM${C.SUPPORT_CONTACT ? ' · Soporte: ' + C.SUPPORT_CONTACT : ''}`;
  const b = $('#banner');
  b.innerHTML = (store.mode === 'demo' ? '<div class="demo">Modo demo: las cuentas y el progreso se guardan solo en este navegador.</div>' : '') +
    (isGuest() && DATA ? `<div class="freebar">Estás probando sin cuenta con preguntas de muestra. Tu avance se guarda en este navegador. <a href="#registro">Crear cuenta</a> · <a href="#login">Entrar</a></div>`
      : store.user && DATA && locked() ? `<div class="freebar">Versión gratis: preguntas de muestra. <a href="#comprar">${unlockLbl()}</a></div>` : '') +
    (store.status === 'error' ? '<div class="syncerr">No se pudo guardar en la nube. Se reintenta solo; tu avance queda guardado en este navegador.</div>' : '');
  const h = location.hash.slice(1) || 'inicio';
  const items = store.user && DATA ? [['inicio', 'Inicio'], ['banco', 'Banco'], ['historial', 'Historial'], ['simulacros', 'Simulacros'], ...(isGuest() ? [['login', 'Entrar']] : [['ajustes', 'Ajustes']]), ...(locked() ? [['comprar', 'Desbloquear']] : [])] : [];
  const cur = ['practicar', 'bloque-a'].includes(h) ? 'banco' : h === 'registro' || h === 'olvide' ? 'login' : h;
  $('#menu').innerHTML = items.map(([k, t]) => `<a href="#${k}" class="${cur === k ? 'on' : ''}">${t}</a>`).join('');
}

/* ---------- autenticación ---------- */
function authView(kind) {
  const t = { login: 'Inicia sesión', registro: 'Crea tu cuenta', olvide: 'Recuperar contraseña', 'nueva-clave': 'Nueva contraseña' }[kind];
  const email = kind !== 'nueva-clave' ? `<label for="em">Correo</label><input id="em" type="email" autocomplete="email" required>` : '';
  const pw = kind !== 'olvide' ? `<label for="pw">Contraseña</label><input id="pw" type="password" autocomplete="${kind === 'login' ? 'current-password' : 'new-password'}" minlength="6" required>` : '';
  const btn = { login: 'Entrar', registro: 'Crear cuenta', olvide: 'Enviar enlace', 'nueva-clave': 'Guardar contraseña' }[kind];
  const links = (kind === 'login' ? `<p class="small"><a href="#registro">Crear una cuenta</a> · <a href="#olvide">Olvidé mi contraseña</a></p>`
    : kind === 'nueva-clave' ? '' : `<p class="small"><a href="#login">Ya tengo cuenta</a></p>`)
    + (kind === 'login' || kind === 'registro' ? (isGuest()
      ? `<p class="small mut">Tu avance de la prueba se suma a tu cuenta. <a href="#inicio">Volver a la prueba</a></p>`
      : `<div class="guestbox"><p class="small mut" style="margin:0">¿Solo quieres ver cómo es? Resuelve las preguntas de muestra sin registrarte.</p><div class="nav" style="margin-top:8px"><button data-act="guest">Probar gratis sin cuenta</button></div></div>`) : '');
  const tabs = kind === 'login' || kind === 'registro' ? `<div class="tabs" style="margin:0 0 12px">${[['login', 'Entrar'], ['registro', 'Crear cuenta']].map(([k, n]) => `<a class="btn ${kind === k ? 'pri' : ''}" href="#${k}">${n}</a>`).join('')}</div>` : '';
  app.innerHTML = `<div class="wrap"><div class="auth card">${tabs}<h2>${t}</h2>
    <p class="mut small">${kind === 'olvide' ? 'Te enviaremos un enlace a tu correo para crear una contraseña nueva.' : `${esc(C.BRAND)}: banco de preguntas del ${C.EXAM_LABEL} con explicaciones, simulacros con tiempo y repasos que se adaptan a ti.`}${store.mode === 'demo' && kind !== 'olvide' ? ' En modo demo cualquier correo y contraseña sirven.' : ''}</p>
    <form id="authf">${email}${pw}<div class="nav"><button class="pri" type="submit">${btn}</button></div></form>
    <p class="err" id="aerr">${esc(authMsg)}</p>${links}</div></div>`;
  authMsg = '';
  $('#authf').onsubmit = async e => {
    e.preventDefault(); const em = $('#em') ? $('#em').value : '', pwv = $('#pw') ? $('#pw').value : ''; const er = $('#aerr'); er.className = 'err'; er.textContent = '';
    const bt = e.target.querySelector('button'); bt.disabled = true;
    try {
      if (kind === 'login') { await store.signIn(em, pwv); resetAll(); await goHome(); }
      else if (kind === 'registro') { const r = await store.signUp(em, pwv); if (r.needsConfirm) { er.className = 'okmsg'; er.textContent = 'Listo. Te enviamos un correo para confirmar tu cuenta; ábrelo y luego inicia sesión.'; } else { resetAll(); await goHome(); } }
      else if (kind === 'olvide') { await store.resetPassword(em); er.className = 'okmsg'; er.textContent = 'Si el correo tiene cuenta, te llegará un enlace en unos minutos (revisa spam).'; }
      else { await store.updatePassword(pwv); toast('Contraseña actualizada'); location.hash = 'inicio'; await boot(); }
    } catch (x) { er.textContent = x.message || 'Algo falló. Vuelve a intentar.'; }
    bt.disabled = false;
  };
}

/* ---------- arranque ---------- */
let firstBoot = true;
async function goHome() { if (location.hash !== '#inicio') location.hash = 'inicio'; else await boot(); }   // el cambio de hash ya arranca la web
function resetAll() { leaveRunning('reset'); sess = null; ST = null; DATA = null; ENG = null; GEN = []; ACC = null; }
async function boot() {
  shell();
  if (!store.user) { if (!/^#(login|registro|olvide)$/.test(location.hash)) location.hash = 'login'; route(); return; }
  if (!DATA) {
    showLoader();
    try {
      try { ACC = await store.getAccess(); } catch (e) { ACC = { required: true, paid: false, until: null }; }
      DATA = await store.loadContent();
      DATA.items = DATA.items.filter(i => !i.hidden);   // preguntas ocultas (clave por verificar) no salen en ningún modo
      BY = new Map(DATA.items.map(i => [i.id, i]));
      DATA.sims = DATA.sims.filter(sm => !/extra/i.test((sm.role || '') + ' ' + (sm.title || '')));   // solo los 4 simulacros
      for (const sm of DATA.sims) { sm.total = sm.items.length; sm.items = sm.items.filter(id => BY.has(id)); sm.n = sm.items.length; sm.minutes = sm.n; sm.name = simName(sm); } SIMS = new Map(DATA.sims.map(s => [s.id, s])); TEMA = new Map(DATA.temas.map(t => [t.id, t]));
      ENG = new Engine(DATA.items);
      await loadGen();
    } catch (e) { DATA = null; app.innerHTML = `<div class="wrap"><h2>No se pudieron cargar las preguntas</h2><p class="mut">${esc(e.message)}</p><button data-act="reload">Reintentar</button></div>`; return; }
    if (!DATA.items.length) { const em = store.user.email; DATA = null; app.innerHTML = `<div class="wrap narrow"><h2>Tu cuenta aún no tiene acceso al banco</h2><p class="mut">Entraste como ${esc(em)}. Cuando se active tu acceso, recarga esta página.${C.SUPPORT_CONTACT ? ' Soporte: ' + esc(C.SUPPORT_CONTACT) : ''}</p><div class="nav"><button data-act="reload">Recargar</button><button data-act="logout">Cerrar sesión</button></div></div>`; return; }
  }
  if (!ST) { try { ST = fromDocs(await store.loadDocs()); } catch (e) { app.innerHTML = `<div class="wrap"><h2>No se pudo cargar tu progreso</h2><p class="mut">${esc(e.message)}</p><button data-act="reload">Reintentar</button></div>`; return; } }
  await loaderMin();
  // La primera vez sin sesión siempre abre el Inicio (aunque quede un #login viejo en la dirección)
  if (isGuest() ? (firstBoot ? /^#?(login|registro|olvide)?$/ : /^#?$/).test(location.hash) : /^#(login|registro|olvide|)$/.test(location.hash)) location.hash = PAYRET ? 'pago' : 'inicio';
  firstBoot = false;
  stopLoader();
  route();
}

function leaveRunning(next) {
  if (sess && sess.mode === 'A' && !sess.done && next !== 'bloque-a') { saveSess(packA()); sess = null; }
  const m = /^sim-(.+)$/.exec(curView || '');
  if (m && next !== curView) { const a = ST && ST.attempts[m[1]]; if (a && a.status === 'running') { a.status = 'paused'; saveAttempt(m[1]); } }
  clearInterval(tick); tick = null; closeModal(); if (next !== 'pago') { clearTimeout(payPoll); payPoll = null; }
}
let curView = null;
function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'inicio';
  if (store.recovery && h !== 'nueva-clave') { location.hash = 'nueva-clave'; return; }
  if (!store.user) { leaveRunning(h); curView = h; shell(); return authView(['login', 'registro', 'olvide'].includes(h) ? h : 'login'); }
  if (h === 'nueva-clave') { curView = h; shell(); return authView('nueva-clave'); }
  if (isGuest() && ['login', 'registro', 'olvide'].includes(h)) { leaveRunning(h); curView = h; shell(); return authView(h); }
  if (!DATA || !ST) return boot();
  if (/^(sesion-|resultado-|revisar$)/.test(h) && h !== curView) { if (!keepF) F = ALL(); keepF = false; revLimit = 50; }
  leaveRunning(h); curView = h; shell(); window.scrollTo(0, 0);
  let m;
  if (h === 'inicio') return home();
  if (h === 'bloque-a') return blockA();
  if ((m = /^sesion-(.+)$/.exec(h))) return reviewA(m[1]);
  if (h === 'simulacros') return simList();
  if ((m = /^sim-(.+)$/.exec(h))) return simView(m[1]);
  if ((m = /^resultado-(.+)$/.exec(h))) return simResults(m[1]);
  if (h === 'errores') { F = QUICK(); keepF = true; location.hash = 'revisar'; return; }
  if (h === 'revisar') return reviewAll();
  if (h === 'resumenes') { location.hash = 'inicio'; return; }   // los resúmenes ya no existen
  if (h === 'practicar') return practice();
  if (h === 'banco') return bank();
  if (h === 'historial') return history();
  if (h === 'ajustes') return settings();
  if (h === 'comprar') return buyView();
  if (h === 'pago') return payView();
  location.hash = 'inicio';
}

/* ---------- preguntas generadas con IA: los repasos nunca repiten la pregunta ---------- */
// Con IA (cuenta pagada en Supabase), cada repaso de una pregunta del banco llega como una pregunta hermana
// (mismo concepto, otro caso) que la persona aún no vio. Si no hay una lista, ese repaso se salta y se pide en
// segundo plano para el próximo bloque. Las hermanas se piden por adelantado cuando un repaso se acerca.
const okGen = g => g && g.id && Array.isArray(g.o) && g.o.length === 4 && 'ABCD'.includes(g.k) && g.s;
let SIB = new Map();   // id de la pregunta del banco → sus hermanas
async function loadGen() {
  if (!store.loadGen || !DATA) return;
  let list = []; try { list = await store.loadGen(); } catch (e) { list = []; }
  GEN = (list || []).filter(okGen).map(g => Object.assign({}, g, { set: 'gen', gen: true }));
  SIB = new Map();
  for (const g of GEN) { if (!BY.has(g.id)) BY.set(g.id, g); if (g.src) { if (!SIB.has(g.src)) SIB.set(g.src, []); SIB.get(g.src).push(g); } }
}
const aiOn = () => !!(store.genEnabled && !locked() && !isGuest());
// Respondidas en prácticas o bloques que siguen abiertos: aún no están en resp, pero ya cuentan como vistas
function openAns() { const s = new Set(), add = x => { for (const [id, a] of Object.entries((x && x.ans) || {})) if (a) s.add(id); };
  for (const x of Object.values(ST.sessions)) if (x.open) add(x); if (sess && sess.mode === 'A' && !sess.done) add(sess); return s; }
const seenId = (id, oa) => !!ST.study.resp[id] || (oa || openAns()).has(id);
const freshSib = (srcId, used, oa) => (SIB.get(srcId) || []).find(g => !seenId(g.id, oa) && !(used && used.has(g.id))) || null;
let genAt = 0;
function refreshGen() { if (!aiOn() || Date.now() - genAt < 60000) return; genAt = Date.now(); loadGen().then(prefetchSibs).catch(() => {}); }
const asked = new Map();   // id → cuándo se pidió su próxima hermana (evita pedirla dos veces seguidas)
// Pide hermanas de las vistas que pronto serán repaso y no tienen una nueva lista
function prefetchSibs() {
  if (!aiOn() || !store.requestGen || !ENG) return;
  const soon = Date.now() + 1.5 * 864e5, now = Date.now(), need = [];
  for (const id of Object.keys(ST.study.resp)) {
    const it = BY.get(id); if (!it || it.set !== 'pool' || freshSib(id)) continue;
    const m = ENG.memOf(ST, id); if (!m || m.done) continue;
    if (now - (asked.get(id) || 0) < 15 * 60e3) continue;
    const p = ENG.pFail(ST, it, soon); if (p >= RISK_MIN) need.push([id, p]);
  }
  const more = need.sort((a, b) => b[1] - a[1]).slice(0, 10).map(x => x[0]);
  if (!more.length) return;
  for (const id of more) asked.set(id, now);
  store.requestGen([], more).then(() => { genAt = 0; setTimeout(refreshGen, 60000); }).catch(() => {});
}
const genPill = it => it && it.gen ? '<span class="pill ai" title="Pregunta nueva del mismo concepto que una que ya viste, creada con IA para que nunca repitas una pregunta. Si ves un error, repórtala.">Generada de tus errores</span>' : '';

/* ---------- tip de estudio y recorrido ---------- */
function tipCard() {
  const t = TIPS[Math.floor(Date.now() / 36e5) % TIPS.length];   // cambia cada hora
  return `<div class="card tipc" style="margin-top:18px"><div class="small mut">💡 Tip de estudio</div><p style="margin:6px 0 2px">${esc(t[0])}</p><div class="small mut">${esc(t[1])}</div><p class="small" style="margin:10px 0 0"><a href="#" data-act="tour">¿Cómo funciona Médula?</a></p></div>`;
}
function openTour(k) {
  closeTour(); k = Math.max(0, Math.min(TOUR.length - 1, k)); const [h, b] = TOUR[k], last = k === TOUR.length - 1;
  const el = document.createElement('div'); el.className = 'tour'; el.id = 'tour';
  el.innerHTML = `<div class="tourbox card" role="dialog" aria-modal="true" aria-label="Cómo funciona Médula"><div class="small mut">${k + 1} de ${TOUR.length}</div><h2 style="margin:6px 0 8px">${h}</h2><div class="tourb">${b}</div>
    <div class="nav">${k ? `<button data-act="tourGo" data-arg="${k - 1}">← Atrás</button>` : ''}${last ? '<button class="pri" data-act="tourEnd">Empezar</button>' : `<button class="pri" data-act="tourGo" data-arg="${k + 1}">Siguiente →</button><button data-act="tourEnd">Saltar</button>`}</div></div>`;
  document.body.appendChild(el);
}
function closeTour() { const el = document.getElementById('tour'); if (el) el.remove(); try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) {} }

/* ---------- inicio ---------- */
function allAnswers() {   // [{it, ok, conf, ts}] de estudio + simulacros terminados
  const out = [];
  for (const [id, r] of Object.entries(ST.study.resp)) { const it = BY.get(id); if (it) out.push({ it, ok: r.ok, conf: r.conf, ts: r.ts }); }
  for (const [sid, a] of Object.entries(ST.attempts)) if (a.status === 'done') for (const id of (SIMS.get(sid) || { items: [] }).items) { const it = BY.get(id), an = a.answers[id]; if (it && an) out.push({ it, ok: an === it.k, conf: a.conf[id], ts: a.finishedAt }); }
  return out;
}
function areaBars(rows) {
  const ar = {}; for (const r of rows) { const k = r.it.area || 'MED'; (ar[k] = ar[k] || [0, 0]); ar[k][1]++; if (r.ok) ar[k][0]++; }
  const ks = Object.keys(AREAS).filter(k => ar[k]);
  if (!ks.length) return '<p class="mut small">Aún no hay respuestas. Aparecerán al terminar tu primer bloque o simulacro.</p>';
  return `<div class="bars">${ks.map(k => { const [c, n] = ar[k], p = pct(c, n); return `<div class="bar-row"><span>${AREAS[k][0]} <span class="mut small">(${AREAS[k][1]} en el examen)</span></span><div class="bar"><i class="${p < 60 ? 'lo' : ''}" style="width:${p}%"></i></div><span class="v">${c}/${n} · ${p}%</span></div>`; }).join('')}</div>`;
}
const openA = () => Object.values(ST.sessions).filter(x => x.mode === 'A' && x.open && !x.custom).sort((a, b) => b.start - a.start)[0];
function doneToday() { const t = today(); let n = 0; for (const x of Object.values(ST.sessions)) if (x.mode === 'A') { if (!x.open && x.end && dayOf(x.end) === t) n += (x.items || []).length; if (x.open && dayOf(x.start) === t) n += Object.keys(x.ans || {}).length; } return n; }
function planCard() {
  const st = ST.study, plan = st.plan, mode = planMode(), goal = plan.blocks * planSize(), dt = doneToday(), oa = openA();
  const na = oa ? Object.keys(oa.ans || {}).length : 0;
  const modes = `<p class="small" style="margin:0 0 6px"><b>Modo</b></p><div class="tabs" style="margin:0 0 4px">${[['examen', 'Modo examen'], ['estudio', 'Modo tutor']].map(([k, t]) => `<button class="chip ${mode === k ? 'on' : ''}" data-act="setmode" data-arg="${k}">${t}</button>`).join('')}${mode === 'examen' ? `<button class="chip ${plan.timed !== false ? 'on' : ''}" data-act="settimed">⏱ Con tiempo</button>` : ''}</div>
        <p class="small mut" style="margin:0 0 10px">${mode === 'estudio' ? 'Respondes una y ves su corrección al toque.' : `Respondes todo${plan.timed !== false ? ' con 1 minuto por pregunta' : ' sin tiempo'} y revisas al final.`}</p>
        <label for="bs" class="small" style="margin:0 0 6px;display:block"><b>Número de preguntas</b> <span class="mut">(de 5 a 100)</span></label><input id="bs" type="number" inputmode="numeric" min="5" max="100" value="${planSize()}" style="width:110px;margin-bottom:4px">`;
  const open = !oa ? '' : `<p class="small" style="margin:0 0 4px">Tienes un bloque ${oa.study ? 'en modo tutor' : 'en modo examen'} a medias: ${na} de ${oa.ids.length} respondidas.</p>`;
  const btns = oa ? `<button class="pri" data-act="resumeA" data-arg="${esc(oa.id)}">Continuar el bloque actual</button><button data-act="newA">Empezar uno nuevo</button>` : `<a class="btn pri" id="bsgo" href="#bloque-a">Empezar Bloque estándar · ${planSize()} preguntas</a>`;
  return `<div class="card"><h3>Bloque estándar <span class="pill ok">Recomendado</span></h3><p class="mut small" style="margin:4px 0 0">Elige por ti: primero lo que más se pregunta, luego lo que más riesgo tienes de fallar, más tus repasos.</p><p class="mut small">Plan de hoy: ${plan.blocks} bloque${plan.blocks === 1 ? '' : 's'} de ${plan.size} preguntas · llevas ${dt} de ${goal}</p>
        <div class="bar" style="margin:8px 0 14px"><i style="width:${Math.min(100, pct(dt, goal))}%"></i></div>
        ${oa ? open : modes}
        <div class="nav">${btns}${isGuest() ? '' : '<a class="btn" href="#ajustes">Cambiar plan</a>'}</div></div>`;
}
function home() {
  refreshGen();
  const st = ST.study, pool = ENG.pool, seen = pool.filter(i => st.resp[i.id]).length;
  const rs = Object.values(st.resp), ok = rs.filter(r => r.ok && r.conf !== 'g').length;
  const reps = ENG.repasos(ST).length;
  const ed = C.NEXT_EXAM_DATE ? new Date(C.NEXT_EXAM_DATE) : null, days = ed && !isNaN(ed) ? Math.ceil((ed - Date.now()) / 864e5) : null;
  const base = ST.attempts[BASE_SIM];
  const paused = DATA.sims.filter(s => ST.attempts[s.id] && ST.attempts[s.id].status !== 'done' && ST.attempts[s.id].status);
  app.innerHTML = `<div class="wrap">
    <div class="row" style="align-items:flex-end"><h1 style="margin:0">El banco que se adapta a ti</h1>${days === null ? '' : `<span class="sp"></span><div class="card" style="padding:12px 18px"><div class="mut small">${C.EXAM_LABEL}</div><div class="big">${Math.max(0, days)}</div><div class="small mut">${days === 1 ? 'día' : 'días'}</div></div>`}</div>
    ${locked() ? `<div class="card" style="margin-top:18px;border-color:var(--acc2)"><strong>Estás en la versión gratis.</strong> <span class="mut">Tienes preguntas de muestra con su explicación completa. Desbloquea todas las preguntas del banco y los ${C.CATALOG.simulacros} simulacros basados en ENAM reales, ${esc(C.ACCESS_LABEL)}.${launchOn() ? ' <b>' + esc(launchNote()) + '</b>' : ''}</span><div class="nav"><a class="btn pri" href="#comprar">${unlockLbl()}</a></div></div>`
    : !base || base.status !== 'done' ? `<div class="card" style="margin-top:18px;border-color:var(--acc2)"><strong>Empieza con el Simulacro 1 para conocer tu punto de partida.</strong> <span class="mut">Así el Bloque estándar sabe desde el inicio qué áreas te cuestan. Es opcional: también puedes empezar con un bloque.</span><div class="nav"><a class="btn pri" href="#sim-${BASE_SIM}">${base ? 'Continuar' : 'Hacer'} el Simulacro 1</a></div></div>` : ''}
    <div class="grid g3" style="margin-top:18px">
      <div class="card"><div class="mut small">Preguntas respondidas</div><div class="big">${seen}</div><div class="small mut">en bloques y prácticas</div></div>
      <div class="card"><div class="mut small">Aciertos (sin adivinar)</div><div class="big">${rs.length ? pct(ok, rs.length) + '%' : '—'}</div><div class="small mut">Lo ideal es 70–80%: más alto no siempre es mejor, significa que ya dominas esas preguntas.</div></div>
      <div class="card"><div class="mut small">Repasos con más riesgo hoy</div><div class="big">${reps}</div><div class="small mut">preguntas vistas que es más probable que falles hoy</div></div>
    </div>
    <div class="grid g2" style="margin-top:18px">
      ${planCard()}
      <div class="card"><h3>Simulacros</h3>${paused.map(s => `<p class="small">⏸ ${esc(s.name)} en pausa · <a href="#sim-${esc(s.id)}">continuar</a></p>`).join('')}
        <div class="list" style="margin-top:8px">${DATA.sims.map(s => simLine(s)).join('')}</div></div>
    </div>
    ${practiceCard()}
    <div class="card" style="margin-top:18px"><h3>Por área</h3><p class="mut small">Bloques y simulacros terminados. En rojo, menos de 60%.</p>${areaBars(allAnswers())}</div>
    ${tipCard()}
  </div>`;
  if (!localStorage.getItem(TOUR_KEY)) openTour(0);
}
function simLine(s) {
  if (locked()) return `<div class="li"><div><div class="t">🔒 ${esc(s.name)}</div><div class="small mut">${s.total || 180} preguntas con tiempo</div></div><span class="sp"></span><a class="btn" href="#comprar">Desbloquear</a></div>`;
  const a = ST.attempts[s.id]; const st = !a ? '' : a.status === 'done' ? `<span class="pill ok">nota ${(a.score.c * 20 / a.score.n).toFixed(1)}</span>` : '<span class="pill warn">en pausa</span>';
  return `<div class="li"><div><div class="t">${esc(s.name)}</div><div class="small mut">${s.n} preguntas</div></div><span class="sp"></span>${st}<a class="btn" href="#${a && a.status === 'done' ? 'resultado-' : 'sim-'}${esc(s.id)}">${!a ? 'Hacer' : a.status === 'done' ? 'Ver' : 'Continuar'}</a>${a ? `<button class="danger" data-act="simDel" data-arg="${esc(s.id)}">Eliminar</button>` : ''}</div>`;
}

// "Simulacro 1 · Línea base" → "Simulacro 1 (base)"; "Simulacro 4 · Final" → "Simulacro 4 (final)"; el resto, solo "Simulacro N"
function simName(sm) {
  // Sirve con títulos nuevos ("Simulacro 1 (base)") y viejos ("Simulacro 1 · Línea base" + role): nunca duplica el paréntesis
  const raw = String(sm.title || 'Simulacro'), r = ((sm.role || '') + ' ' + raw).toLowerCase();
  const base = raw.split('·')[0].replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || 'Simulacro';
  return base + (/base/.test(r) ? ' (base)' : /final/.test(r) ? ' (final)' : '');
}

/* ---------- filtros de revisión: resultado × seguridad, marcadas y el atajo "incorrectas y adivinadas" ---------- */
// Dos filas (Correctas / Incorrectas) × seguridad (Seguro / Dudé / Adiviné). Cada chip se prende y apaga solo;
// se muestran las preguntas de cualquier casilla prendida. Sin casillas prendidas = todas. "Marcadas" se suma como condición.
const CELLS = ['ok-s', 'ok-d', 'ok-g', 'bad-s', 'bad-d', 'bad-g'];
const QUICK = () => ({ cells: ['bad-s', 'bad-d', 'bad-g', 'ok-g'], flag: false });
const ALL = () => ({ cells: [], flag: false });
const cellOf = (ok, conf) => (ok ? 'ok-' : 'bad-') + (conf === 's' || conf === 'g' ? conf : 'd');
function passF(ok, conf, flagged) {
  if (F.flag && !flagged) return false;
  return !F.cells.length || F.cells.includes(cellOf(ok, conf));
}
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
function filterBar() {
  const c = (act, arg, on, t) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-arg="${arg}">${t}</button>`;
  const row = (k, name) => { const ks = ['s', 'd', 'g'].map(x => k + '-' + x), all = ks.every(x => F.cells.includes(x));
    return `<div class="tabs">${c('frow', k, all, name)}${[['s', 'Seguro'], ['d', 'Dudé'], ['g', 'Adiviné']].map(([x, t]) => c('fcell', k + '-' + x, F.cells.includes(k + '-' + x), t)).join('')}</div>`; };
  return `<div class="filt">
    <div class="tabs">${c('fall', '', !F.cells.length && !F.flag, 'Todas')}${c('fq', '', sameSet(F.cells, QUICK().cells), 'Incorrectas y adivinadas')}${c('fflag', '', F.flag, '⚑ Marcadas')}</div>
    ${row('ok', '✓ Correctas')}${row('bad', '✗ Incorrectas')}</div>`;
}

/* ---------- opciones y explicaciones ---------- */
function optsHTML(it, ans, act, strike) {
  return it.o.map((o, j) => { const l = L[j], x = strike && strike[l];
    return `<div class="orow"><button class="opt ${ans === l ? 'sel' : ''} ${x ? 'x' : ''}" data-act="${act}" data-arg="${l}"><b>${l}</b><span>${esc(o)}</span></button><button class="stk ${x ? 'on' : ''}" data-act="strike" data-arg="${l}" title="Tachar" aria-label="Tachar ${l}">✕</button></div>`; }).join('');
}
function revealHTML(it, ans) {
  const opts = it.o.map((o, j) => { const l = L[j], good = l === it.k, mine = l === ans, xp = it.x && it.x[j];
    return `<div class="opt rv ${good ? 'good' : mine ? 'wrong' : ''}"><div class="ol"><b>${l}</b><span>${esc(o)}${good ? ' ✓' : mine ? ' ✗' : ''}</span></div>${xp ? `<p class="oxp">${md(xp)}</p>` : ''}</div>`; }).join('');
  const box = (cls, ico, name, v) => v && String(v).trim() && !/^(no hay|ninguno|ninguna|no aplica|n\/a|-|—)\.?$/i.test(String(v).trim()) ? `<div class="xb ${cls}"><strong>${ico} ${name}</strong><div>${md(v)}</div></div>` : '';
  return `<div class="opts">${opts}</div>${box('xe', '🩺', 'Explicación', it.e)}${box('xt', '🪤', 'Trampa', it.t)}${box('xd', '🕵', 'Tip sucio', it.d)}${box('rec', '💡', 'Para recordar', it.p)}${mdTable(it.tb)}`;
}
// Tabla en markdown (| a | b |) → tabla HTML con scroll horizontal en pantallas chicas
function mdTable(src) {
  if (!src || !String(src).trim()) return '';
  const lines = String(src).trim().split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const cells = ln => ln.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const rows = lines.filter(ln => ln.includes('|') && !/^\|?\s*:?-{2,}/.test(ln)).map(cells);
  if (rows.length < 2) return `<div class="xb"><div>${md(src)}</div></div>`;
  const [h, ...body] = rows;
  return `<div class="tbw"><table class="tb mdt"><thead><tr>${h.map(c => `<th>${md(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${h.map((_, i) => `<td>${md(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const bullets = v => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean).map(x => `<li>${md(x)}</li>`).join('');
const keyPill = it => it.keyLow ? '<span class="pill warn" title="La clave oficial no se publicó; esta es la más probable">clave por verificar</span>' : '';
const areaPill = it => it.area && AREAS[it.area] ? `<span class="pill">${AREAS[it.area][0]}</span>` : '';
function errChips(id) { const e = ST.study.err[id]; return `<div class="conf"><span class="small mut">¿Por qué fallaste?</span>${ERR.map(([k, t]) => `<button class="chip ${e === k ? 'on' : ''}" data-act="errtag" data-arg="${esc(id)}|${k}">${t}</button>`).join('')}</div>`; }
function reportHTML(id) { const r = ST.study.reports[id]; return r ? '<span class="small mut">Reportada ✓ Gracias.</span>' : `<button class="chip" data-act="report" data-arg="${esc(id)}">Reportar error</button>`; }
function reviewItem(it, ans, conf, head, opts = {}) {
  const ok = ans === it.k;
  return `<div class="ri" id="ri-${esc(it.id)}"><div class="qn">${head}<span class="pill ${ok ? 'ok' : 'bad'}">${!ans ? 'sin responder' : ok ? (conf === 'g' ? 'bien, adivinada' : 'bien') : 'mal'}</span>${conf ? `<span class="pill">${CONF.find(c => c[0] === conf)[1]}</span>` : ''}${areaPill(it)}${opts.rep && !it.gen ? '<span class="pill rep">repaso</span>' : ''}${genPill(it)}${keyPill(it)}</div>
    <p class="stem">${esc(it.s)}</p>${revealHTML(it, ans)}${ans && (!ok || conf === 'g') ? errChips(it.id) : ''}<div class="nav">${reportHTML(it.id)}</div></div>`;
}

/* ---------- Bloque estándar (modo examen o modo tutor) ---------- */
const sessName = (x, long) => x.custom ? 'Práctica por tema' + (long && x.title ? ': ' + x.title : '') : 'Bloque estándar';
function packA() { const x = sess; return { id: x.id, mode: 'A', custom: !!x.custom, title: x.title || '', study: !!x.study, timed: !!x.timed, rev: x.rev || {}, start: x.start, open: !x.done, ids: x.list.map(i => i.id), ps: x.ps, reps: x.reps, srcs: x.srcs || [], i: x.i, ans: x.ans, conf: x.conf, flags: x.flags, strike: x.strike, left: x.left, tt: x.tt, items: x.items || [], end: x.end || null }; }
function sessFrom(x) {
  const keep = x.ids.map((k, j) => BY.has(k) ? j : -1).filter(j => j >= 0), pick = a => keep.map(j => (a || [])[j]);
  const list = keep.map(j => BY.get(x.ids[j]));
  if (!list.length) return null;
  return { id: x.id, mode: 'A', custom: !!x.custom, title: x.title || '', study: !!x.study, timed: !x.study && x.timed !== false, rev: x.rev || {}, start: x.start, list, ps: pick(x.ps), reps: pick(x.reps), srcs: pick(x.srcs), i: Math.min(x.i || 0, list.length - 1), ans: x.ans || {}, conf: x.conf || {}, flags: x.flags || {}, strike: x.strike || {}, left: Math.max(60, x.left || 0), tt: x.tt || {}, done: false };
}
function resumeA(id) {
  const x = ST.sessions[id]; if (!x || !x.open) { location.hash = 'inicio'; return; }
  sess = sessFrom(x); if (!sess) { x.open = false; saveSess(x); location.hash = 'inicio'; return; }
  if (location.hash === '#bloque-a') blockA(); else location.hash = 'bloque-a';
}
function blockA() {
  if (!sess || sess.mode !== 'A') {
    const oa = openA(); if (oa) return resumeA(oa.id);
    const so = openAns(), units = ENG.selectBlockA(ST, planSize(), aiOn() ? { swap: it => freshSib(it.id, null, so), skip: so } : { noRep: true, skip: so });   // nunca se repite una pregunta ya respondida
    if (locked() && !ENG.unseenPool(ST).length) { app.innerHTML = `<div class="wrap narrow"><h1>Terminaste la muestra gratis</h1><p class="mut">Respondiste todas las preguntas de muestra. Con el acceso completo tienes todas las preguntas del banco y los ${C.CATALOG.simulacros} simulacros basados en ENAM reales, ${esc(C.ACCESS_LABEL)}, y tu progreso sigue donde lo dejaste.</p><div class="nav"><a class="btn pri" href="#comprar">${unlockLbl()}</a><a class="btn" href="#revisar">Revisar mis preguntas</a></div></div>`; return; }
    if (!units.length) { app.innerHTML = `<div class="wrap narrow"><h1>Respondiste todo el banco</h1><p class="mut">No quedan preguntas nuevas ni repasos para hoy. Haz un simulacro o revisa tus preguntas.</p><div class="nav"><a class="btn pri" href="#simulacros">Simulacros</a><a class="btn" href="#revisar">Revisar mis preguntas</a></div></div>`; return; }
    const pl = ST.study.plan, study = planMode() === 'estudio', timed = !study && pl.timed !== false;
    sess = { id: 's' + Date.now(), mode: 'A', study, timed, rev: {}, start: Date.now(), list: units.map(u => u.it), ps: units.map(u => Math.round(u.p * 100) / 100), reps: units.map(u => u.rep ? 1 : 0), srcs: units.map(u => u.src || null), i: 0, ans: {}, conf: {}, flags: {}, strike: {}, left: units.length * 60, tt: {}, done: false };
    saveSess(packA());
  }
  renderA();
  clearInterval(tick); sess.shown = Date.now();
  tick = setInterval(() => {
    if (!sess || sess.mode !== 'A' || sess.done) { clearInterval(tick); return; }
    if (!sess.timed) return;   // sin tiempo (modo tutor o examen sin tiempo)
    sess.left--; const t = $('#tmA'); if (t) { t.textContent = fmt(sess.left); t.classList.toggle('low', sess.left < 300); }
    if (sess.left % 20 === 0) saveSess(packA());
    if (sess.left <= 0) finishA();
  }, 1000);
}
function trackTime() { if (sess && sess.shown) { const id = sess.list[sess.i].id; sess.tt[id] = Math.round((sess.tt[id] || 0) + Math.min(600, (Date.now() - sess.shown) / 1000)); } if (sess) sess.shown = Date.now(); }
function renderA() {
  const it = sess.list[sess.i], ans = sess.ans[it.id], n = sess.list.length, done = Object.keys(sess.ans).length;
  const shown = sess.study && sess.rev && sess.rev[it.id], last = sess.i === n - 1;
  const body = shown
    ? `${revealHTML(it, ans)}${ans && (ans !== it.k || sess.conf[it.id] === 'g') ? errChips(it.id) : ''}<div class="nav">${reportHTML(it.id)}</div>
       <div class="nav"><button data-act="movA" data-arg="-1" ${sess.i === 0 ? 'disabled' : ''}>← Anterior</button>${last ? '<button class="pri" data-act="finA">🏁 Terminar</button>' : '<button class="pri" data-act="movA" data-arg="1">Siguiente →</button>'}</div>`
    : `<div class="opts">${optsHTML(it, ans, 'pickA', sess.strike[it.id])}</div>
       <div class="conf"><span class="small mut">¿Qué tan seguro?</span>${CONF.map(([k, t]) => `<button class="chip ${sess.conf[it.id] === k ? 'on' : ''}" data-act="confA" data-arg="${k}">${t}</button>`).join('')}</div>
       <div class="nav"><button data-act="movA" data-arg="-1" ${sess.i === 0 ? 'disabled' : ''}>← Anterior</button>${sess.study ? `<button class="pri" data-act="revealA" ${ans ? '' : 'disabled'}>Corregir</button>` : `<button class="pri" data-act="movA" data-arg="1" ${last ? 'disabled' : ''}>Siguiente →</button>`}</div>
       <p class="small mut" style="margin-top:12px">Teclado: 1–4 o A–D elige · S seguro, F dudo, G adiviné${sess.study ? ' · Enter corrige' : ''} · ← → navega · ✕ tacha una alternativa.</p>`;
  app.innerHTML = `<div class="wrap narrow">
    <div class="sessbar"><button data-act="exitA">⏸ Salir · continuar después</button><button data-act="finA">🏁 ${sess.study ? 'Terminar' : 'Terminar y corregir'}</button></div>
    <div class="qn"><button class="flagb ${sess.flags[it.id] ? 'on' : ''}" data-act="flagA">⚑ ${sess.flags[it.id] ? 'Marcada' : 'Marcar'}</button><span>${sessName(sess)}${sess.study ? ' · tutor' : ''} · ${sess.i + 1} de ${n}</span><span class="pill">${done} respondidas</span>${sess.reps[sess.i] && !it.gen ? '<span class="pill rep">repaso</span>' : ''}${genPill(it)}<span class="sp"></span>${sess.timed ? `<span class="timer" id="tmA">${fmt(sess.left)}</span>` : ''}</div>
    <p class="stem">${esc(it.s)}</p>${body}</div>`;
}
function finishA(nav = true) {
  clearInterval(tick); trackTime(); sess.done = true; sess.end = Date.now(); sess.items = [];
  sess.list.forEach((it, j) => { const a = sess.ans[it.id]; if (!a) return; const conf = sess.conf[it.id] || 'd';
    const src = (sess.srcs || [])[j] || null;
    ENG.record(ST, it, a, conf, 'A', sess.ps[j], !!sess.reps[j]);
    if (src) ENG.recordMem(ST, BY.get(src), a === it.k, conf);   // la hermana cuenta como repaso de su pregunta original
    sess.items.push({ id: it.id, a, ok: a === it.k, conf, p: sess.ps[j], f: !!sess.flags[it.id], t: sess.tt[it.id] || 0, rep: sess.reps[j] || 0, src }); });
  const doc = packA(); doc.open = false; saveSess(doc); saveStudy();
  prefetchSibs();
  const id = sess.id; sess = null; if (nav) location.hash = 'sesion-' + id;
}
function freeLeft() {   // aviso al terminar un bloque en la versión gratis
  const k = ENG.unseenPool(ST).length;
  return `<div class="card" style="margin:12px 0;border-color:var(--acc2)"><strong>${k ? `Te ${k === 1 ? 'queda 1 pregunta gratis' : `quedan ${k} preguntas gratis`}.` : 'Ya respondiste todas las preguntas gratis.'}</strong> <span class="mut">Desbloquea todo por ${esc(price())}${launchOn() ? ' (precio de lanzamiento)' : ''}.</span><div class="nav"><a class="btn pri" href="#comprar">${unlockLbl()}</a></div></div>`;
}
function reviewA(id) {
  const x = ST.sessions[id]; if (!x) { location.hash = 'historial'; return; }
  if (x.open) return resumeA(id);
  const items = (x.items || []).map(r => ({ r, it: BY.get(r.id) })).filter(z => z.it);
  const c = items.filter(z => z.r.ok).length, cs = items.filter(z => z.r.ok && z.r.conf !== 'g').length, n = items.length, z = zoneOf(n ? cs / n : 0);
  const shown = items.filter(z => passF(z.r.ok, z.r.conf, z.r.f));
  app.innerHTML = `<div class="wrap narrow"><p class="mut small" style="margin:0">${esc(sessName(x, true))}${x.study ? ' · tutor' : ''} · ${fdate(x.start)}</p><h1>${c} de ${n} correctas</h1>
    <p class="mut">${n ? `${pct(cs, n)}% sin contar adivinadas · <strong>${z[1]}</strong>: ${z[2]}` : 'No respondiste preguntas en este bloque.'}</p>
    ${(x.ids || []).length - n > 0 ? `<p class="small mut">${x.ids.length - n} quedaron sin responder y vuelven al banco.</p>` : ''}
    ${locked() ? freeLeft() : ''}
    ${filterBar()}
    <div>${shown.map(({ r, it }) => reviewItem(it, r.a, r.conf, `<span>Pregunta ${items.findIndex(q => q.it.id === it.id) + 1}</span>`, { rep: r.rep })).join('') || '<p class="mut">Nada que mostrar con este filtro.</p>'}</div>
    <div class="nav"><a class="btn pri" href="#inicio">Volver al inicio</a>${x.custom ? '<a class="btn" href="#practicar">Armar otra práctica</a>' : ''}</div></div>`;
}

/* ---------- Practicar por tema (como "Create Test" de UWorld; solo banco, no simulacros) ---------- */
// Filtros de estado: se suman (OR). "Todas" apaga los demás. Temas: selección múltiple por área.
const PST = [['all', 'Todas'], ['new', 'No vistas'], ['bad', 'Incorrectas'], ['flag', '⚑ Marcadas'], ['unsure', 'Dudadas o adivinadas']];
const PMAX = 100;
let P = { st: ['all'], sel: [], n: 20, mode: 'estudio', timed: true, open: [] };
const openP = () => Object.values(ST.sessions).filter(x => x.mode === 'A' && x.open && x.custom).sort((a, b) => b.start - a.start)[0];
const tKey = it => (it.area || 'MED') + '|' + (it.tema || '');
function flaggedIds() {   // marcadas en bloques (la marca más reciente manda)
  const out = new Set();
  for (const x of Object.values(ST.sessions).filter(x => x.mode === 'A').sort((a, b) => a.start - b.start)) {
    if (x.flags) { for (const id of x.ids || Object.keys(x.flags)) x.flags[id] ? out.add(id) : out.delete(id); }
    else for (const r of x.items || []) r.f ? out.add(r.id) : out.delete(r.id);
  }
  return out;
}
function pStatus() {
  const fl = flaggedIds(), R = ST.study.resp, oa = openAns();
  // la respuesta más reciente del concepto: la pregunta del banco o cualquiera de sus hermanas
  const last = id => { let r = R[id]; for (const g of SIB.get(id) || []) { const q = R[g.id]; if (q && (!r || (q.ts || 0) > (r.ts || 0))) r = q; } return r; };
  return it => { const r = last(it.id); return { new: !r && !oa.has(it.id), bad: !!r && !r.ok, flag: fl.has(it.id), unsure: !!r && (r.conf === 'd' || r.conf === 'g') }; };
}
const pPass = s => P.st.includes('all') || P.st.some(k => s[k]);
// Áreas → temas. Cada fila: key, t (título), total (en el banco completo), have (a tu alcance), ids (a tu alcance y con el filtro)
function pGroups() {
  const stat = pStatus(), byA = {}, cnt = { all: 0, new: 0, bad: 0, flag: 0, unsure: 0 };
  const row = (a, tema, title) => { const A = byA[a] = byA[a] || new Map(), k = a + '|' + tema;
    if (!A.has(k)) A.set(k, { key: k, area: a, tema, t: title || (tema && TEMA.get(tema) ? TEMA.get(tema).t : ''), total: 0, have: 0, ids: [] });
    return A.get(k); };
  if (locked()) for (const [a, list] of Object.entries(BANCO)) for (const [tema, title, n] of list) row(a, tema, title).total = n;
  for (const it of ENG.pool) {
    const r = row(it.area || 'MED', it.tema || '', ''), s = stat(it); r.have++; if (!locked()) r.total++;
    cnt.all++; for (const k of ['new', 'bad', 'flag', 'unsure']) if (s[k]) cnt[k]++;
    if (aiOn() ? pPass(s) : s.new) r.ids.push(it.id);   // sin IA solo las no vistas: nunca se repite una pregunta
  }
  const groups = Object.keys(AREAS).filter(a => byA[a]).map(a => {
    const rows = [...byA[a].values()].map(r => Object.assign(r, { total: Math.max(r.total, r.have) }));
    rows.sort((x, y) => (!x.tema) - (!y.tema) || (x.t || '').localeCompare(y.t || '', 'es'));
    return { area: a, rows };
  });
  return { groups, cnt };
}
const pSelIds = groups => { const sel = new Set(P.sel); return groups.flatMap(g => g.rows.filter(r => sel.has(r.key)).flatMap(r => r.ids)); };
const ckI = st => `<i class="ck ${st}" aria-hidden="true"></i>`;
const rerender = () => { const y = window.scrollY; (curView === 'banco' ? bank : home)(); window.scrollTo(0, y); };
function bank() {
  app.innerHTML = `<div class="wrap narrow"><h1>Banco de preguntas</h1><p class="mut">Elige cómo practicar. Para el día a día te recomendamos el Bloque estándar.</p>
    <div style="margin-top:16px">${planCard()}</div>${practiceCard()}
    <p class="small mut" style="margin-top:16px">Los simulacros completos están en <a href="#simulacros">Simulacros</a>.</p></div>`;
}
function practiceCard() {
  const op = openP();
  return `<div class="card" style="margin-top:18px"><div class="row" style="flex-wrap:wrap;gap:10px"><div style="flex:1;min-width:220px"><h3 style="margin:0">Practicar por tema</h3><p class="mut small" style="margin:4px 0 0">Arma tu propio bloque: elige áreas y temas, filtra (no vistas, incorrectas, marcadas…) y decide cuántas preguntas.</p></div>
    <div class="nav" style="margin:0">${op ? `<button data-act="resumeA" data-arg="${esc(op.id)}">Continuar práctica (${Object.keys(op.ans || {}).length}/${op.ids.length})</button>` : ''}<a class="btn" href="#practicar">Armar práctica</a></div></div></div>`;
}
// Sin números del banco: solo se avisa si hay menos preguntas de las pedidas
const pMsg = (k, av) => k > av ? 'Con esta selección hay menos preguntas de las que pediste: tu práctica tendrá todas las que hay.' : 'Listo para armar tu práctica.';
const pBtn = (k, av) => !av ? 'Crear práctica' : k > av ? 'Crear práctica con todas las que hay' : `Crear práctica · ${k} pregunta${k === 1 ? '' : 's'}`;
function practice() {
  const { groups, cnt } = pGroups(), sel = new Set(P.sel), ids = pSelIds(groups), av = ids.length;
  const k = Math.max(1, Math.min(PMAX, P.n || 1)), take = Math.min(k, av), op = openP();
  const anyHave = groups.some(g => g.rows.some(r => r.have));
  const areaState = g => { const rs = g.rows.filter(r => r.have), on = rs.filter(r => sel.has(r.key)).length; return !rs.length ? 'off' : on === rs.length ? 'on' : on ? 'part' : ''; };
  const msg = !P.sel.length ? 'Elige al menos un área o un tema.'
    : !av ? 'Con este filtro no queda ninguna pregunta en lo que elegiste. Prueba con «Todas» o con otros temas.'
    : pMsg(k, av);
  const y = window.scrollY;
  app.innerHTML = `<div class="wrap narrow"><h1>Practicar por tema</h1>
    <p class="mut">Arma tu propio bloque con los temas que quieras reforzar. Para tu práctica diaria te recomendamos el <a href="#banco">Bloque estándar</a>, que ya elige por ti lo que más se pregunta y lo que más te cuesta.</p>
    ${op ? `<div class="card" style="border-color:var(--acc2);margin-top:12px"><strong>Tienes una práctica a medias.</strong> <span class="mut">${esc(op.title || '')} · ${Object.keys(op.ans || {}).length} de ${op.ids.length} respondidas.</span><div class="nav"><button class="pri" data-act="resumeA" data-arg="${esc(op.id)}">Continuar</button><button data-act="pend" data-arg="${esc(op.id)}">Terminarla y ver resultados</button></div></div>` : ''}
    ${locked() ? `<div class="card" style="margin-top:12px"><strong>🔒 Versión gratis.</strong> <span class="mut">Puedes armar prácticas con las preguntas de muestra. Los temas con candado se abren con el acceso completo.</span><div class="nav"><a class="btn" href="#${isGuest() ? 'registro' : 'comprar'}">${isGuest() ? 'Crear cuenta' : unlockLbl()}</a></div></div>` : ''}
    ${aiOn() ? `<div class="card" style="margin-top:14px"><h3>1. Qué preguntas</h3><p class="mut small" style="margin-top:0">Puedes elegir varias; se suman. Las que ya respondiste llegan como preguntas nuevas del mismo tema, nunca la misma.</p>
      <div class="tabs">${PST.map(([key, t]) => `<button class="chip ${P.st.includes(key) ? 'on' : ''}" data-act="pst" data-arg="${key}">${t}</button>`).join('')}</div></div>`
    : locked() && !ENG.unseenPool(ST).length ? freeLeft() : `<div class="card" style="margin-top:14px"><h3>1. Qué preguntas</h3><p class="mut small" style="margin:0">Cada pregunta sale una sola vez: tu práctica usa solo las que aún no respondiste.</p></div>`}
    <div class="card" style="margin-top:14px"><div class="row"><h3 style="margin:0">2. Áreas y temas</h3><span class="sp"></span><button class="lnk" data-act="pall">Seleccionar todo</button><button class="lnk" data-act="pnone" ${P.sel.length ? '' : 'disabled'}>Limpiar</button></div>
      <p class="mut small">Toca un área para elegirla entera, o abre sus temas. Los temas en gris no tienen preguntas con el filtro que elegiste.</p>
      ${anyHave ? '' : '<p class="mut">No hay preguntas del banco a tu alcance.</p>'}
      <div class="plist">${groups.map(g => { const st = areaState(g), op2 = P.open.includes(g.area), lk = g.rows.reduce((a, r) => a + r.total - r.have, 0), all = g.rows.reduce((a, r) => a + r.ids.length, 0), zt = 'title="Sin preguntas con este filtro"';
        return `<div class="pa ${st === 'off' ? 'dis' : ''}"><div class="pah"><button class="ckb ${st !== 'off' && !all ? 'zero' : ''}" data-act="parea" data-arg="${g.area}" ${st === 'off' ? 'disabled' : ''} ${st !== 'off' && !all ? zt : ''}>${ckI(st)}<span class="pn">${AREAS[g.area][0]}</span>${st === 'off' && lk ? '<span class="lk">🔒</span>' : ''}</button><button class="lnk" data-act="popen" data-arg="${g.area}" aria-expanded="${op2}">${op2 ? 'Ocultar' : 'Ver'} temas (${g.rows.length}) ${op2 ? '▴' : '▾'}</button></div>
          ${op2 ? `<div class="ptl">${g.rows.map(r => `<button class="ckb pt ${r.have ? (r.ids.length ? '' : 'zero') : 'dis'}" data-act="ptema" data-arg="${esc(r.key)}" ${r.have ? (r.ids.length ? '' : zt) : 'disabled'}>${ckI(sel.has(r.key) ? 'on' : r.have ? '' : 'off')}<span class="pn">${esc(r.t || 'Otros temas')}</span>${!r.have && r.total ? '<span class="lk">🔒</span>' : ''}</button>`).join('')}</div>` : ''}</div>`; }).join('')}</div></div>
    <div class="card" style="margin-top:14px"><h3>3. Cuántas y cómo</h3>
      <div class="row" style="flex-wrap:wrap;gap:14px;align-items:flex-end"><div><label for="pn">Número de preguntas</label><input id="pn" type="number" min="1" max="${PMAX}" value="${k}" style="width:110px"></div>
      <div class="tabs" style="margin:0">${[['estudio', 'Modo tutor'], ['examen', 'Modo examen']].map(([m, t]) => `<button class="chip ${P.mode === m ? 'on' : ''}" data-act="pmode" data-arg="${m}">${t}</button>`).join('')}${P.mode === 'examen' ? `<button class="chip ${P.timed ? 'on' : ''}" data-act="ptimed">⏱ Con tiempo</button>` : ''}</div></div>
      <p class="small mut" style="margin:8px 0 0">${P.mode === 'estudio' ? 'Respondes una y ves su corrección al toque.' : `Respondes todo${P.timed ? ' con 1 minuto por pregunta' : ' sin tiempo'} y revisas al final.`}</p></div>
    <div class="pbar"><span class="small ${av && P.sel.length ? 'mut' : 'warnt'}" id="pmsg">${msg}</span><span class="sp"></span><button class="pri" id="pgo" data-act="pstart" ${take ? '' : 'disabled'}>${pBtn(k, av)}</button></div>
  </div>`;
  window.scrollTo(0, y);
  const inp = $('#pn');
  inp.oninput = () => { const v = parseInt(inp.value, 10); if (!(v > 0)) return; P.n = Math.min(PMAX, v);
    $('#pgo').textContent = pBtn(P.n, av); if (P.sel.length && av) $('#pmsg').textContent = pMsg(P.n, av); };
  inp.onchange = () => { const v = parseInt(inp.value, 10); P.n = Math.max(1, Math.min(PMAX, v > 0 ? v : 20)); inp.value = P.n; inp.oninput(); };
}
function pTitle(groups) {
  const sel = new Set(P.sel), parts = [];
  for (const g of groups) { const rs = g.rows.filter(r => r.have), on = rs.filter(r => sel.has(r.key));
    if (!on.length) continue; if (on.length === rs.length) parts.push(AREAS[g.area][0]); else parts.push(...on.map(r => r.t || 'Otros temas de ' + AREAS[g.area][0])); }
  return parts.length > 3 ? parts.slice(0, 3).join(', ') + ` y ${parts.length - 3} más` : parts.join(', ');
}
function startPractice() {
  const { groups } = pGroups(), ids = pSelIds(groups);
  const take = Math.min(Math.max(1, Math.min(PMAX, P.n || 1)), ids.length); if (!take) { practice(); return; }
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  // Con IA, lo ya visto llega como pregunta hermana nueva (nunca la misma); si aún no hay una, se pide y se salta
  const list = [], srcs = [], used = new Set(), need = [], ai = aiOn(), oa = openAns();
  for (const id of ids) {
    if (list.length >= take) break;
    const it = BY.get(id); if (!it) continue;
    if (!seenId(id, oa)) { list.push(it); srcs.push(null); continue; }
    if (!ai) continue;   // sin IA, lo ya respondido no vuelve a salir
    const g = freshSib(id, used, oa); if (g) { used.add(g.id); list.push(g); srcs.push(id); } else need.push(id);
  }
  if (need.length && store.requestGen) { const now = Date.now(); const more = need.filter(id => now - (asked.get(id) || 0) > 15 * 60e3).slice(0, 10); more.forEach(id => asked.set(id, now)); if (more.length) store.requestGen([], more).then(() => { genAt = 0; setTimeout(refreshGen, 60000); }).catch(() => {}); }
  if (!list.length) { practice(); toast('Estamos creando preguntas nuevas de lo que elegiste para que no repitas ninguna. Vuelve a intentarlo en unos minutos.'); return; }
  if (list.length < take && need.length) toast(`Tu práctica tiene ${list.length}: las demás se están creando como preguntas nuevas para que no repitas ninguna.`);
  const old = openP(); if (old) { const keep = sess; sess = sessFrom(old); if (sess && Object.keys(sess.ans).length) finishA(false); else if (old) { old.open = false; saveSess(old); } sess = keep; }
  const study = P.mode === 'estudio', timed = !study && P.timed;
  sess = { id: 's' + Date.now(), mode: 'A', custom: true, title: pTitle(groups), study, timed, rev: {}, start: Date.now(), list, ps: list.map(it => Math.round(ENG.risk(it) * 100) / 100), reps: srcs.map(x => x ? 1 : 0), srcs, i: 0, ans: {}, conf: {}, flags: {}, strike: {}, left: list.length * 60, tt: {}, done: false };
  saveSess(packA());
  if (location.hash === '#bloque-a') blockA(); else location.hash = 'bloque-a';
}

/* ---------- simulacros ---------- */
function simList() { app.innerHTML = `<div class="wrap narrow"><h1>Simulacros</h1><div class="list" style="margin-top:14px">${DATA.sims.map(simLine).join('')}</div></div>`; }
function simView(id) {
  const s = SIMS.get(id); if (!s) { location.hash = 'simulacros'; return; }
  if (locked() || !s.n) { location.hash = 'comprar'; return; }
  const a = ST.attempts[id];
  if (a && a.status === 'done') { location.hash = 'resultado-' + id; return; }
  if (!a) { app.innerHTML = `<div class="wrap narrow"><h1>${esc(s.name)}</h1><p class="mut">${s.n} preguntas · ${fmt(s.minutes * 60)} · las respuestas se ven al terminar.</p><div class="nav"><button class="pri" data-act="simStart" data-arg="${esc(id)}">Empezar</button><a class="btn" href="#simulacros">Volver</a></div></div>`; return; }
  if (a.status === 'paused') { a.status = 'running'; saveAttempt(id); }
  renderSim(id);
  clearInterval(tick);
  tick = setInterval(() => {
    const at = ST.attempts[id]; if (!at || at.status !== 'running' || curView !== 'sim-' + id) { return; }
    if (at.hold) return;
    at.left--; const t = $('#tmS'); if (t) { t.textContent = fmt(at.left); t.classList.toggle('low', at.left < 600); }
    if (at.left % 15 === 0) saveAttempt(id);
    if (at.left <= 0) finishSim(id);
  }, 1000);
}
function renderSim(id) {
  const s = SIMS.get(id), a = ST.attempts[id], ids = s.items, i = a.cur || 0, it = BY.get(ids[i]), done = Object.keys(a.answers).length;
  if (a.hold) { app.innerHTML = `<div class="wrap narrow"><div class="paused"><h2>Simulacro en pausa</h2><p class="mut">Tiempo restante: ${fmt(a.left)} · ${done} de ${ids.length} respondidas</p><div class="nav" style="justify-content:center"><button class="pri" data-act="simResume" data-arg="${esc(id)}">Continuar</button><a class="btn" href="#inicio">Salir y seguir después</a></div></div></div>`; return; }
  app.innerHTML = `<div class="wrap"><div class="ex"><section>
    <div class="sessbar"><button data-act="simPause" data-arg="${esc(id)}">⏸ Pausar</button><button data-act="simFin" data-arg="${esc(id)}">🏁 Terminar</button></div>
    <div class="qn"><button class="flagb ${a.flags[it.id] ? 'on' : ''}" data-act="flagS" data-arg="${esc(id)}">⚑ ${a.flags[it.id] ? 'Marcada' : 'Marcar'}</button><span>${esc(s.name)} · ${i + 1} de ${ids.length}</span><span class="sp"></span><span class="timer" id="tmS">${fmt(a.left)}</span></div>
    <p class="stem">${esc(it.s)}</p><div class="opts">${optsHTML(it, a.answers[it.id], 'pickS', (a.strike || {})[it.id])}</div>
    <div class="conf"><span class="small mut">¿Qué tan seguro?</span>${CONF.map(([k, t]) => `<button class="chip ${a.conf[it.id] === k ? 'on' : ''}" data-act="confS" data-arg="${k}">${t}</button>`).join('')}</div>
    <div class="nav"><button data-act="movS" data-arg="-1" ${i === 0 ? 'disabled' : ''}>← Anterior</button><button class="pri" data-act="movS" data-arg="1" ${i === ids.length - 1 ? 'disabled' : ''}>Siguiente →</button></div>
    </section><aside class="sheet"><div class="small mut" style="margin-bottom:8px">${done} de ${ids.length} respondidas</div><div class="bub">${ids.map((q, j) => `<button class="${a.answers[q] ? 'ans' : ''} ${j === i ? 'cur' : ''} ${a.flags[q] ? 'fl' : ''}" data-act="goS" data-arg="${j}">${j + 1}</button>`).join('')}</div></aside></div></div>`;
}
function scoreSim(id) {
  const s = SIMS.get(id), a = ST.attempts[id]; let c = 0; const ar = {}, cf = { s: [0, 0], d: [0, 0], g: [0, 0], n: [0, 0] };
  for (const qid of s.items) { const it = BY.get(qid); if (!it) continue; const an = a.answers[qid], ok = an === it.k; if (ok) c++;
    const k = it.area || 'MED'; (ar[k] = ar[k] || [0, 0]); ar[k][1]++; if (ok) ar[k][0]++;
    if (an) { const cc = a.conf[qid] || 'n'; cf[cc][1]++; if (ok) cf[cc][0]++; } }
  return { c, n: s.items.length, ar, cf };
}
function finishSim(id) {
  clearInterval(tick); const a = ST.attempts[id]; a.status = 'done'; a.finishedAt = Date.now(); a.hold = false; const sc = scoreSim(id); a.score = { c: sc.c, n: sc.n };
  saveAttempt(id); closeModal(); F = QUICK(); keepF = true;
  location.hash = 'resultado-' + id;
}
function simResults(id) {
  const s = SIMS.get(id), a = ST.attempts[id]; if (!s || !a || a.status !== 'done') { location.hash = 'sim-' + id; return; }
  const sc = scoreSim(id), nota = sc.c * 20 / sc.n;
  const rows = s.items.map((qid, j) => ({ it: BY.get(qid), j })).filter(x => x.it);
  const shown = rows.filter(x => passF(a.answers[x.it.id] === x.it.k, a.conf[x.it.id], a.flags[x.it.id]));
  const confRow = (k, t) => { const [c, n] = sc.cf[k]; return n ? `<tr><td>${t}</td><td>${n}</td><td>${pct(c, n)}%</td></tr>` : ''; };
  app.innerHTML = `<div class="wrap narrow"><p class="mut small" style="margin:0">${fdate(a.finishedAt)}</p><h1>${esc(s.name)}</h1>
    <div class="grid g3" style="margin-top:14px"><div class="card"><div class="mut small">Nota</div><div class="big">${nota.toFixed(2)}</div><div class="small mut">sobre 20</div></div><div class="card"><div class="mut small">Correctas</div><div class="big">${sc.c}<span class="mut" style="font-size:20px">/${sc.n}</span></div><div class="small mut">${pct(sc.c, sc.n)}%</div></div>
    <div class="card"><div class="mut small">Por seguridad</div><table class="tb"><tr><th></th><th>n</th><th>bien</th></tr>${confRow('s', 'Seguro')}${confRow('d', 'Dudo')}${confRow('g', 'Adiviné')}${confRow('n', 'Sin marcar')}</table></div></div>
    <div class="card" style="margin-top:16px"><h3>Por área</h3>${areaBars(rows.map(x => ({ it: x.it, ok: a.answers[x.it.id] === x.it.k })))}</div>
    <h2 style="margin-top:24px">Revisión</h2>
    ${filterBar()}
    <div>${shown.map(x => reviewItem(x.it, a.answers[x.it.id], a.conf[x.it.id], `<span>Pregunta ${x.j + 1}</span>`)).join('') || '<p class="mut">Nada que mostrar con este filtro.</p>'}</div>
    <div class="nav"><a class="btn pri" href="#inicio">Volver al inicio</a><button data-act="simRedo" data-arg="${esc(id)}">Borrar y volver a hacerlo</button></div></div>`;
}

/* ---------- revisar todas mis preguntas (reemplaza "Mis errores") ---------- */
function answerRows() {   // una fila por respuesta: bloques (la última) + simulacros terminados
  const rows = [], st = ST.study, flagged = new Set();
  for (const x of Object.values(ST.sessions)) for (const r of (x.items || [])) if (r.f) flagged.add(r.id);
  for (const [id, r] of Object.entries(st.resp)) { const it = BY.get(id); if (it) rows.push({ it, a: r.a, conf: r.conf, ok: r.ok, ts: r.ts, src: 'Banco', f: flagged.has(id), rep: id }); }
  for (const [sid, a] of Object.entries(ST.attempts)) { if (a.status !== 'done') continue; const s = SIMS.get(sid); if (!s) continue;
    s.items.forEach((qid, j) => { const it = BY.get(qid), an = a.answers[qid]; if (it && an) rows.push({ it, a: an, conf: a.conf[qid], ok: an === it.k, ts: a.finishedAt, src: s.name + ' · pregunta ' + (j + 1), f: !!a.flags[qid] }); }); }
  rows.sort((x, y) => y.ts - x.ts);
  return rows;
}
function reviewAll() {
  const rows = answerRows(), shown = rows.filter(r => passF(r.ok, r.conf, r.f));
  const now = Date.now();
  const head = r => { const m = r.rep && r.it.set === 'pool' ? ENG.memOf(ST, r.rep) : null, pf = m && !m.done ? ENG.pFail(ST, r.it, now) : 0;
    const rp = !m ? '' : m.done ? '<span class="pill ok">dominada</span>' : pf >= RISK_MIN ? '<span class="pill rep">para repasar hoy</span>' : '';
    return `<span>${esc(r.src)}</span><span class="pill ${r.ok ? 'ok' : 'bad'}">${r.ok ? (r.conf === 'g' ? 'bien, adivinada' : 'bien') : 'mal'}</span>${r.conf ? `<span class="pill">${CONF.find(c => c[0] === r.conf)[1]}</span>` : ''}${areaPill(r.it)}${genPill(r.it)}${rp}`; };
  app.innerHTML = `<div class="wrap narrow"><p class="small" style="margin:0"><a href="#historial">← Historial</a></p><h1>Mis preguntas</h1>${filterBar()}
    <p class="small mut">${shown.length} de ${rows.length}</p>
    <div>${shown.slice(0, revLimit).map(r => `<div class="ri"><div class="qn">${head(r)}</div><details class="sum"><summary>${esc(r.it.s.slice(0, 110))}${r.it.s.length > 110 ? '…' : ''}</summary><p class="stem" style="font-size:16px">${esc(r.it.s)}</p>${revealHTML(r.it, r.a)}${!r.ok || r.conf === 'g' ? errChips(r.it.id) : ''}<div class="nav">${reportHTML(r.it.id)}</div></details></div>`).join('') || '<p class="mut">Nada que mostrar con este filtro.</p>'}</div>
    ${shown.length > revLimit ? `<div class="nav"><button data-act="more">Ver ${Math.min(50, shown.length - revLimit)} más</button></div>` : ''}</div>`;
}

/* ---------- resúmenes ---------- */
function history() {
  const ses = Object.values(ST.sessions).filter(x => x.mode === 'A').sort((a, b) => b.start - a.start);
  const sims = DATA.sims.filter(s => ST.attempts[s.id] && ST.attempts[s.id].status === 'done'), part = DATA.sims.filter(s => ST.attempts[s.id] && ST.attempts[s.id].status && ST.attempts[s.id].status !== 'done');
  app.innerHTML = `<div class="wrap narrow"><h1>Historial</h1>
    <div class="nav"><button class="pri" data-act="revq">Revisar incorrectas y adivinadas</button><button data-act="reva">Todas mis preguntas</button></div>
    <h3 style="margin-top:18px">Simulacros</h3><div class="list" style="margin-top:8px">${part.map(s => { const a = ST.attempts[s.id], n = Object.keys(a.answers || {}).length;
      return `<div class="li"><div><div class="t">${esc(s.name)}</div><div class="small mut">en pausa · ${n} de ${s.n} respondidas · quedan ${fmt(a.left)}</div></div><span class="sp"></span><span class="pill warn">en pausa</span><a class="btn pri" href="#sim-${esc(s.id)}">Continuar</a><button data-act="simEndH" data-arg="${esc(s.id)}">Terminar y ver resultados</button><button class="danger" data-act="simDel" data-arg="${esc(s.id)}">Eliminar</button></div>`; }).join('')}${sims.map(s => { const a = ST.attempts[s.id]; return `<div class="li"><div><div class="t">${esc(s.name)}</div><div class="small mut">${fdate(a.finishedAt)} · ${a.score.c}/${a.score.n}</div></div><span class="sp"></span><span class="pill ok">nota ${(a.score.c * 20 / a.score.n).toFixed(1)}</span><a class="btn" href="#resultado-${esc(s.id)}">Ver</a><button class="danger" data-act="simDel" data-arg="${esc(s.id)}">Eliminar</button></div>`; }).join('') || (part.length ? '' : '<p class="mut small">Aún no empiezas ningún simulacro.</p>')}</div>
    <h3 style="margin-top:22px">Bloques</h3><div class="list" style="margin-top:8px">${ses.map(x => { const n = (x.items || []).length, c = (x.items || []).filter(i => i.ok).length;
      return `<div class="li"><div><div class="t">${esc(sessName(x, true))}${x.study ? ' · tutor' : ''} · ${fdate(x.start)}</div><div class="small mut">${x.open ? `en curso · ${Object.keys(x.ans || {}).length} de ${x.ids.length}` : `${c} de ${n} correctas${n ? ' · ' + pct(c, n) + '%' : ''}`}</div></div><span class="sp"></span>${x.open ? `<button data-act="resumeA" data-arg="${esc(x.id)}">Continuar</button>` : `<a class="btn" href="#sesion-${esc(x.id)}">Ver</a>`}</div>`; }).join('') || '<p class="mut small">Aún no haces bloques.</p>'}</div></div>`;
}

/* ---------- ajustes ---------- */
function settings() {
  if (isGuest()) { location.hash = 'registro'; return; }
  const p = ST.study.plan;
  app.innerHTML = `<div class="wrap narrow"><h1>Ajustes</h1>
    <div class="card" style="margin-top:16px"><h3>Tu acceso</h3><p class="mut small">${!ACC || !ACC.required ? 'Acceso completo.' : ACC.paid ? 'Acceso completo hasta el ' + fday(ACC.until) + '.' : 'Versión gratis (muestra).'}</p>${locked() ? `<div class="nav"><a class="btn pri" href="#comprar">${unlockLbl()}</a></div>` : ''}</div>
    <div class="card" style="margin-top:16px"><h3>Plan diario</h3><div class="grid g2"><div><label for="pb">Bloques por día</label><input id="pb" type="number" min="1" max="10" value="${p.blocks}"></div><div><label for="ps">Preguntas por bloque</label><input id="ps" type="number" min="5" max="100" step="5" value="${planSize()}"></div></div><div class="nav"><button class="pri" data-act="savePlan">Guardar plan</button></div></div>
    <div class="card" style="margin-top:16px"><h3>Cómo funciona Médula</h3><p class="mut small">El propósito y la evidencia detrás de Médula, en ${TOUR.length} tarjetas.</p><div class="nav"><button data-act="tour">Ver el recorrido</button></div></div>
    <div class="card" style="margin-top:16px"><h3>Respaldo</h3><p class="mut small">Descarga tu progreso en un archivo o restáuralo desde uno. Restaurar reemplaza tu progreso actual.</p><div class="nav"><button data-act="backup">Descargar respaldo (.json)</button><label class="btn" style="margin:0;color:inherit">Restaurar desde archivo<input id="rf" type="file" accept="application/json,.json" hidden></label></div></div>
    <div class="card" style="margin-top:16px"><h3>Cuenta</h3><p class="mut small">${esc(store.user.email)}${store.mode === 'demo' ? ' · modo demo' : ''}</p>
      ${store.mode === 'supabase' ? `<label for="np">Cambiar contraseña</label><div class="row"><input id="np" type="password" minlength="6" autocomplete="new-password" style="flex:1"><button data-act="newpw">Guardar</button></div>` : ''}
      <div class="nav"><button data-act="logout">Cerrar sesión</button></div></div></div>`;
  $('#rf').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); restore(d); } catch (x) { toast('El archivo no es un respaldo válido'); } };
}
function backup() {
  const blob = new Blob([JSON.stringify({ app: 'medula', exam: C.EXAM, v: 1, at: Date.now(), docs: toDocs() })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${C.BRAND.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}-respaldo-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000); return blob;
}
function restore(d) {
  if (!d || !d.docs || typeof d.docs !== 'object' || (d.exam && d.exam !== C.EXAM)) { toast('El archivo no es un respaldo de este examen'); return false; }
  sess = null; ST = fromDocs(d.docs); store.saveDocs(toDocs()); toast('Progreso restaurado'); location.hash = 'inicio'; route(); return true;
}

/* ---------- ventana de confirmación (centrada, sobre toda la pantalla) ---------- */
function showModal({ title, text, yes, yesArg = '', yesLabel = 'Terminar', noLabel = 'Seguir respondiendo', danger = false }) {
  closeModal();
  const el = document.createElement('div'); el.className = 'tour modal'; el.id = 'modal'; el.dataset.act = 'modalNo';
  el.innerHTML = `<div class="tourbox card" role="alertdialog" aria-modal="true" aria-labelledby="mdt" aria-describedby="mdd" data-act="noop"><h2 id="mdt" style="margin:0 0 8px">${esc(title)}</h2><p id="mdd" class="mut" style="margin:0">${esc(text)}</p>
    <div class="nav" style="margin-top:18px"><button class="pri${danger ? ' danger' : ''}" data-act="${yes}" data-arg="${esc(yesArg)}">${esc(yesLabel)}</button><button data-act="modalNo">${esc(noLabel)}</button></div></div>`;
  document.body.appendChild(el); const b = el.querySelector('[data-act="modalNo"]'); if (b) b.focus();
}
function closeModal() { const el = document.getElementById('modal'); if (el) el.remove(); }
function simAsk(id, fromHistory) {
  const a = ST.attempts[id], s = SIMS.get(id); if (!a || !s || a.status === 'done') return;
  const left = s.items.length - Object.keys(a.answers || {}).length;
  showModal({ title: '¿Terminar el simulacro?', text: left ? `Te ${left === 1 ? 'falta 1 pregunta' : `faltan ${left} preguntas`} sin responder. Cuentan como incorrectas.` : 'Ya respondiste todas. Verás tu nota y tu corrección.', yes: 'simFinYes', yesArg: id, yesLabel: fromHistory ? 'Terminar y ver resultados' : 'Terminar' });
}

/* ---------- acciones ---------- */
/* ---------- compra con Mercado Pago ---------- */
function buyView() {
  if (isGuest()) { app.innerHTML = `<div class="wrap narrow"><h1>Crea tu cuenta para desbloquear</h1><p class="mut">Con tu cuenta pagas una sola vez (${esc(price())}, acceso ${esc(C.ACCESS_LABEL)}) y tu avance de la prueba se pasa a tu cuenta.</p><div class="nav"><a class="btn pri" href="#registro">Crear cuenta</a><a class="btn" href="#login">Ya tengo cuenta</a></div></div>`; return; }
  if (!locked()) { app.innerHTML = `<div class="wrap narrow"><h1>Ya tienes acceso completo</h1><p class="mut">${ACC && ACC.until ? 'Vale hasta el ' + fday(ACC.until) + '.' : ''}</p><div class="nav"><a class="btn pri" href="#inicio">Ir al inicio</a></div></div>`; return; }
  app.innerHTML = `<div class="wrap narrow"><h1>Desbloquea todo ${esc(C.BRAND)}</h1>
    <div class="card" style="margin-top:14px"><div class="big">${esc(price())}${launchOn() ? ` <s class="mut" style="font-size:22px">${esc(C.PRICE_LABEL)}</s>` : ''}</div>${launchOn() ? `<p class="small" style="margin:0 0 4px;color:var(--acc)"><b>${esc(launchNote())}</b></p>` : ''}<p class="mut small" style="margin-top:0">Un solo pago, acceso ${esc(C.ACCESS_LABEL)}. Sin suscripción.</p>
      <ul><li><b>Todas las preguntas del banco</b>, con explicación de cada alternativa</li><li><b>Los ${C.CATALOG.simulacros} simulacros</b> basados en ENAM reales, con tiempo y nota</li><li>Bloque estándar que elige tus preguntas según lo que más se pregunta y lo que más te cuesta, en modo examen o tutor</li><li>Práctica por tema con filtros, y repasos de lo que estás por olvidar</li>${C.AI_GEN ? '<li><b>Nunca repites una pregunta:</b> cada repaso llega como una pregunta nueva del mismo concepto, creada con IA para ti</li>' : ''}</ul>
      <div class="nav"><button class="pri" data-act="buy">${store.mode === 'demo' ? 'Simular pago (demo)' : 'Pagar con Mercado Pago'}</button><a class="btn" href="#inicio">Ahora no</a></div>
      <p class="err" id="buyerr"></p>${waSmall()}
      <p class="small mut">${store.mode === 'demo' ? 'Modo demo: no se cobra nada; el botón solo desbloquea este navegador para probar.' : 'Pagas en la página segura de Mercado Pago. Apenas se apruebe el pago, tu cuenta se desbloquea sola y conservas tu progreso.'}</p></div></div>`;
}
// WhatsApp como plan B si Mercado Pago rechaza el pago (por ejemplo Yape marcado como sospechoso)
const waLink = () => 'https://wa.me/' + C.WHATSAPP + '?text=' + encodeURIComponent('Hola, quiero pagar Médula por Yape o Plin. El correo de mi cuenta en medula.study es: ' + (store.user && !store.user.guest && store.user.email ? store.user.email : ''));
const waSmall = () => C.WHATSAPP ? `<div class="waalt"><span class="mut">¿Problemas para pagar? Escríbeme y te paso mi Yape o Plin.</span><a class="btn wabtn" href="${esc(waLink())}" target="_blank" rel="noopener"><svg class="wai" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.6-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.6 11.6 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3z"/></svg>Escríbeme por WhatsApp</a></div>` : '';
const waBtn = (cls = 'pri') => C.WHATSAPP ? `<a class="btn ${cls}" href="${esc(waLink())}" target="_blank" rel="noopener">Escribir por WhatsApp</a>` : '';
function payView() {
  const r = PAYRET || {}, st = r.status;
  const msg = m => { const el = $('#paymsg'); if (el) el.innerHTML = m; };
  if (!locked() && ACC && ACC.paid) { PAYRET = null; app.innerHTML = `<div class="wrap narrow"><h1>¡Listo, ya tienes acceso completo!</h1><p class="mut">Vale hasta el ${fday(ACC.until)}.</p><div class="nav"><a class="btn pri" href="#inicio">Empezar a estudiar</a></div></div>`; return; }
  if (['rejected', 'failure', 'failed', 'cancelled', 'canceled', 'null'].includes(st)) { PAYRET = null; app.innerHTML = `<div class="wrap narrow"><h1>Tu pago no pasó</h1><div class="card" style="margin-top:12px;border-color:var(--acc2)"><strong>Tu pago no pasó y no se te cobró nada.</strong> <span class="mut">${C.WHATSAPP ? 'Escríbeme por WhatsApp y te paso mi Yape o Plin.' : 'Puedes intentarlo de nuevo con otro medio de pago.'}</span><div class="nav">${waBtn()}<a class="btn${C.WHATSAPP ? '' : ' pri'}" href="#comprar">Intentar de nuevo</a><a class="btn" href="#inicio">Volver</a></div></div></div>`; return; }
  app.innerHTML = `<div class="wrap narrow"><h1>Confirmando tu pago…</h1><p class="mut" id="paymsg">${st === 'pending' || st === 'in_process' ? 'Tu pago está pendiente en Mercado Pago. Tu cuenta se desbloquea sola cuando se apruebe; puedes cerrar esta página.' : 'Esto suele tardar unos segundos. No cierres esta página.'}</p><div class="nav"><a class="btn" href="#inicio">Ir al inicio</a></div></div>`;
  let tries = 0;
  const check = async () => {
    try {
      if (tries % 5 === 0) await store.confirmPayment(r.id || '').catch(() => null);   // revisa la order con Mercado Pago (al inicio y cada ~15 s)
      const a = await store.getAccess();
      if (a.paid) { ACC = a; PAYRET = null; DATA = null; ENG = null; toast('¡Pago aprobado! Ya tienes acceso completo.'); location.hash = 'pago'; await boot(); return; }
    } catch (e) {}
    tries++;
    if (tries < 40 && curView === 'pago') payPoll = setTimeout(check, 3000);
    else if (curView === 'pago') msg('Aún no vemos el pago aprobado. Si Mercado Pago ya te lo cobró, recarga esta página en unos minutos.' + (C.WHATSAPP ? ` Si tu pago no pasó, <a href="${esc(waLink())}" target="_blank" rel="noopener">escríbeme por WhatsApp</a> y te paso mi Yape o Plin.` : C.SUPPORT_CONTACT ? ' Si sigue igual, escribe a ' + esc(C.SUPPORT_CONTACT) + '.' : ''));
  };
  check();
}

const ACT = {
  reload: () => location.reload(),
  guest: async () => { store.startGuest(); resetAll(); await goHome(); },
  buy: async (arg, b) => {
    b.disabled = true; const er = $('#buyerr'); if (er) er.textContent = '';
    try {
      const r = await store.startCheckout();
      if (r && r.url) { location.href = r.url; return; }
      if (r && (r.demo || r.already)) { DATA = null; ENG = null; toast(r.demo ? 'Pago simulado: acceso completo en este navegador.' : 'Tu cuenta ya tenía acceso completo.'); location.hash = 'inicio'; await boot(); return; }
      throw new Error('Mercado Pago no devolvió el enlace de pago.');
    } catch (e) { if (er) er.textContent = (e && e.message) || 'No se pudo iniciar el pago. Vuelve a intentar.'; b.disabled = false; }
  },
  logout: async () => { leaveRunning('logout'); await store.signOut(); resetAll(); await goHome(); },   // al salir queda en modo prueba
  resumeA: id => resumeA(id),
  pst: k => { if (k === 'all') P.st = ['all']; else { const s = P.st.filter(x => x !== 'all'); P.st = s.includes(k) ? s.filter(x => x !== k) : [...s, k]; if (!P.st.length) P.st = ['all']; } practice(); },
  parea: a => { const g = pGroups().groups.find(x => x.area === a); if (!g) return; const ks = g.rows.filter(r => r.have).map(r => r.key), all = ks.every(x => P.sel.includes(x)); P.sel = all ? P.sel.filter(x => !ks.includes(x)) : [...new Set([...P.sel, ...ks])]; practice(); },
  ptema: key => { P.sel = P.sel.includes(key) ? P.sel.filter(x => x !== key) : [...P.sel, key]; practice(); },
  popen: a => { P.open = P.open.includes(a) ? P.open.filter(x => x !== a) : [...P.open, a]; practice(); },
  pall: () => { P.sel = pGroups().groups.flatMap(g => g.rows.filter(r => r.have).map(r => r.key)); practice(); },
  pnone: () => { P.sel = []; practice(); },
  pmode: m => { P.mode = m === 'examen' ? 'examen' : 'estudio'; practice(); },
  ptimed: () => { P.timed = !P.timed; practice(); },
  pstart: () => startPractice(),
  pend: id => { const x = ST.sessions[id]; if (!x || !x.open) return practice(); const s2 = sessFrom(x); if (!s2) { x.open = false; saveSess(x); return practice(); } sess = s2; finishA(); },
  pickA: l => { const it = sess.list[sess.i]; if (sess.study && sess.rev[it.id]) return; sess.ans[it.id] = sess.ans[it.id] === l ? undefined : l; if (!sess.ans[it.id]) delete sess.ans[it.id]; saveSess(packA()); renderA(); },
  confA: k => { const it = sess.list[sess.i]; if (sess.study && sess.rev[it.id]) return; sess.conf[it.id] = k; saveSess(packA()); renderA(); },
  movA: d => { trackTime(); sess.i = Math.max(0, Math.min(sess.list.length - 1, sess.i + Number(d))); saveSess(packA()); renderA(); window.scrollTo(0, 0); },
  flagA: () => { const it = sess.list[sess.i]; sess.flags[it.id] = !sess.flags[it.id]; saveSess(packA()); renderA(); },
  exitA: () => { trackTime(); location.hash = 'inicio'; },
  finA: () => { const n = sess.list.length, left = n - Object.keys(sess.ans).length;
    showModal({ title: '¿Terminar el bloque?', text: left ? `Te ${left === 1 ? 'falta 1 pregunta' : `faltan ${left} preguntas`} sin responder. No cuentan y vuelven al banco.` : 'Ya respondiste todas. Verás tu corrección.', yes: 'finAyes' }); },
  revealA: () => { const it = sess.list[sess.i]; if (!sess.ans[it.id]) return; trackTime(); sess.rev[it.id] = true; saveSess(packA()); renderA(); },
  setmode: k => { ST.study.plan.mode = k === 'estudio' ? 'estudio' : 'examen'; ST.study.plan.modeSet = true; saveStudy(); rerender(); },
  settimed: () => { ST.study.plan.timed = ST.study.plan.timed === false; saveStudy(); rerender(); },
  tour: () => openTour(0),
  tourGo: k => openTour(Number(k)),
  tourEnd: () => closeTour(),
  finAyes: () => { closeModal(); finishA(); },
  modalNo: () => closeModal(),
  noop: () => {},
  strike: l => {
    if (sess && sess.mode === 'A' && curView === 'bloque-a') { const id = sess.list[sess.i].id; const s = sess.strike[id] = sess.strike[id] || {}; s[l] = !s[l]; saveSess(packA()); renderA(); return; }
    const m = /^sim-(.+)$/.exec(curView || ''); if (m) { const a = ST.attempts[m[1]], id = SIMS.get(m[1]).items[a.cur || 0]; a.strike = a.strike || {}; const s = a.strike[id] = a.strike[id] || {}; s[l] = !s[l]; saveAttempt(m[1]); renderSim(m[1]); }
  },
  simStart: id => { const s = SIMS.get(id); ST.attempts[id] = { status: 'running', answers: {}, conf: {}, flags: {}, strike: {}, left: s.minutes * 60, cur: 0, startedAt: Date.now() }; saveAttempt(id); simView(id); },
  pickS: l => { const id = simId(), a = ST.attempts[id], q = SIMS.get(id).items[a.cur || 0]; if (a.answers[q] === l) delete a.answers[q]; else a.answers[q] = l; saveAttempt(id); renderSim(id); },
  confS: k => { const id = simId(), a = ST.attempts[id], q = SIMS.get(id).items[a.cur || 0]; a.conf[q] = k; saveAttempt(id); renderSim(id); },
  movS: d => { const id = simId(), a = ST.attempts[id]; a.cur = Math.max(0, Math.min(SIMS.get(id).items.length - 1, (a.cur || 0) + Number(d))); saveAttempt(id); renderSim(id); window.scrollTo(0, 0); },
  goS: j => { const id = simId(), a = ST.attempts[id]; a.cur = Number(j); saveAttempt(id); renderSim(id); window.scrollTo(0, 0); },
  flagS: id => { const a = ST.attempts[id], q = SIMS.get(id).items[a.cur || 0]; a.flags[q] = !a.flags[q]; saveAttempt(id); renderSim(id); },
  simPause: id => { const a = ST.attempts[id]; a.hold = true; saveAttempt(id); renderSim(id); },
  simResume: id => { const a = ST.attempts[id]; a.hold = false; a.status = 'running'; saveAttempt(id); renderSim(id); },
  simFin: id => simAsk(id),
  simFinYes: id => { closeModal(); finishSim(id); },
  newA: () => { const oa = openA(); if (!oa) return; const na = Object.keys(oa.ans || {}).length;
    showModal({ title: '¿Empezar un bloque nuevo?', text: `El bloque actual se termina y se corrige con lo que respondiste (${na} de ${oa.ids.length}). Las que no respondiste vuelven al banco.`, yes: 'newAyes', yesLabel: 'Empezar uno nuevo', noLabel: 'Cancelar' }); },
  newAyes: () => { closeModal(); const oa = openA(); if (oa) { const keep = sess; sess = sessFrom(oa); if (sess) finishA(false); else { oa.open = false; saveSess(oa); } sess = keep; toast('Guardamos el bloque anterior en tu Historial. Elige el modo y empieza.'); } rerender(); },
  simEndH: id => simAsk(id, true),
  theme: () => { const t = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('medula.theme', t); } catch (e) {} themeBtn(); },
  simDel: id => showModal({ title: '¿Eliminar este simulacro?', text: 'Se borran tus respuestas y tu nota como si nunca lo hubieras hecho: sale de tu Historial y de tus estadísticas, y podrás volver a hacerlo desde cero. No se puede deshacer.', yes: 'simDelYes', yesArg: id, yesLabel: 'Eliminar', noLabel: 'Cancelar', danger: true }),
  simDelYes: id => { closeModal(); if (simId() === id) clearInterval(tick); delete ST.attempts[id]; store.deleteDoc('attempt:' + id); toast('Simulacro eliminado'); route(); },
  simRedo: id => showModal({ title: '¿Borrar este intento?', text: 'Se borran tus respuestas y tu nota de este simulacro para que lo vuelvas a hacer desde cero. No se puede deshacer.', yes: 'simRedoYes', yesArg: id, yesLabel: 'Borrar y volver a hacerlo', noLabel: 'Cancelar', danger: true }),
  simRedoYes: id => { closeModal(); delete ST.attempts[id]; store.deleteDoc('attempt:' + id); location.hash = 'sim-' + id; },
  fq: () => { F = QUICK(); revLimit = 50; route(); },
  fall: () => { F = ALL(); revLimit = 50; route(); },
  fflag: () => { F = { cells: F.cells, flag: !F.flag }; revLimit = 50; route(); },
  fcell: k => { const has = F.cells.includes(k); F = { cells: has ? F.cells.filter(x => x !== k) : [...F.cells, k], flag: F.flag }; revLimit = 50; route(); },
  frow: k => { const ks = ['s', 'd', 'g'].map(x => k + '-' + x), all = ks.every(x => F.cells.includes(x)); F = { cells: all ? F.cells.filter(x => !ks.includes(x)) : [...new Set([...F.cells, ...ks])], flag: F.flag }; revLimit = 50; route(); },
  more: () => { revLimit += 50; const y = window.scrollY; reviewAll(); window.scrollTo(0, y); },
  revq: () => { F = QUICK(); keepF = true; location.hash = 'revisar'; },
  reva: () => { F = ALL(); keepF = true; location.hash = 'revisar'; },
  errtag: arg => { const [id, k] = arg.split('|'); ST.study.err[id] = ST.study.err[id] === k ? undefined : k; if (!ST.study.err[id]) delete ST.study.err[id]; saveStudy();
    document.querySelectorAll(`[data-act="errtag"][data-arg^="${CSS.escape(id)}|"]`).forEach(b => b.classList.toggle('on', b.dataset.arg === id + '|' + ST.study.err[id])); },
  report: (id, el) => { const box = document.createElement('div'); box.className = 'card'; box.style.marginTop = '8px'; box.innerHTML = `<label>¿Qué está mal? (clave, enunciado, explicación…)</label><textarea rows="3" maxlength="600"></textarea><div class="nav"><button class="pri">Enviar reporte</button></div>`;
    el.replaceWith(box); box.querySelector('textarea').focus();
    box.querySelector('button').onclick = async () => { const note = box.querySelector('textarea').value.trim(); ST.study.reports[id] = { ts: Date.now(), note }; saveStudy(); try { await store.report(id, note); } catch (e) {} box.outerHTML = '<span class="small mut">Reportada ✓ Gracias.</span>'; }; },
  savePlan: () => { const b = Math.max(1, Math.min(10, parseInt($('#pb').value) || 4)), s = Math.max(5, Math.min(100, parseInt($('#ps').value) || 40)); ST.study.plan = { ...ST.study.plan, blocks: b, size: s, custom: true, sizeSet: true }; saveStudy(); toast('Plan guardado'); },
  backup: () => backup(),
  newpw: async () => { const v = $('#np').value; try { await store.updatePassword(v); toast('Contraseña actualizada'); $('#np').value = ''; } catch (e) { toast(e.message); } },
};
const simId = () => (/^sim-(.+)$/.exec(curView || '') || [])[1];

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const f = ACT[b.dataset.act]; if (!f) return; e.preventDefault(); f(b.dataset.arg, b);
});
document.addEventListener('contextmenu', e => {
  const b = e.target.closest('.opt[data-act]'); if (!b) return; e.preventDefault(); ACT.strike(b.dataset.arg);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('modal')) { closeModal(); return; }
  if (document.getElementById('modal')) return;   // con la ventana abierta, el teclado no responde preguntas
  if (e.key === 'Escape' && document.getElementById('tour')) { closeTour(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) return;
  const k = e.key.toLowerCase(); const inA = curView === 'bloque-a' && sess && sess.mode === 'A'; const sid = simId(); const inS = sid && ST && ST.attempts[sid] && ST.attempts[sid].status === 'running' && !ST.attempts[sid].hold;
  if (!inA && !inS) return;
  const map = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', a: 'A', b: 'B', c: 'C', d: 'D' };
  if (inA && sess.study && sess.rev[sess.list[sess.i].id] && (map[k] || k === 's' || k === 'g' || k === 'f')) return;
  if (map[k] && !(k === 'd' && e.shiftKey)) { e.preventDefault(); (inA ? ACT.pickA : ACT.pickS)(map[k]); return; }
  if (k === 's' || k === 'g' || k === 'f') { e.preventDefault(); (inA ? ACT.confA : ACT.confS)({ s: 's', f: 'd', g: 'g' }[k]); return; }
  if (k === 'enter' && inA && sess.study && !sess.rev[sess.list[sess.i].id]) { e.preventDefault(); ACT.revealA(); return; }
  if (k === 'arrowright') { e.preventDefault(); (inA ? ACT.movA : ACT.movS)(1); }
  if (k === 'arrowleft') { e.preventDefault(); (inA ? ACT.movA : ACT.movS)(-1); }
});
// Número de preguntas del Bloque estándar: se escribe (5 a 100) y se recuerda
document.addEventListener('input', e => { if (e.target.id !== 'bs' || !ST) return; const v = parseInt(e.target.value, 10); if (!(v >= 5 && v <= 100)) return;
  ST.study.plan.size = v; ST.study.plan.sizeSet = true; const b = $('#bsgo'); if (b) b.textContent = `Empezar Bloque estándar · ${v} preguntas`; });
document.addEventListener('change', e => { if (e.target.id !== 'bs' || !ST) return; const v = parseInt(e.target.value, 10);
  ST.study.plan.size = Math.max(5, Math.min(100, v > 0 ? v : planSize())); ST.study.plan.sizeSet = true; saveStudy(); rerender(); });
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', () => { if (sess && sess.mode === 'A' && !sess.done) saveSess(packA()); const id = simId(); if (id && ST && ST.attempts[id]) { if (ST.attempts[id].status === 'running') ST.attempts[id].status = 'paused'; saveAttempt(id); } store.flush(); });
store.onStatus = () => shell();
store.onAuthChange(ev => { if (ev === 'recovery') { location.hash = 'nueva-clave'; route(); } });

// Para pruebas automáticas
window.__clave = { get ST() { return ST; }, get sess() { return sess; }, get DATA() { return DATA; }, pAvail: () => pSelIds(pGroups().groups).length, loadGen: () => loadGen(), prefetch: () => prefetchSibs(), get SIB() { return SIB; }, pCounts: () => pGroups().cnt, ACT, backup, restore, route, finishSim, finishA };

store.init().then(boot).catch(e => { app.innerHTML = `<div class="wrap"><h2>No se pudo iniciar</h2><p class="mut">${esc(e.message)}</p><button data-act="reload">Reintentar</button></div>`; });
