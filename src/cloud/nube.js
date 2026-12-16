/*
 * Nube: entrada con mail y clave, y guardado en la nube (Supabase) de los datos de la app.
 * La app sigue guardando en el navegador (localStorage); este módulo copia esos datos
 * a la cuenta y los trae al abrir en otro aparato. Sin librerías: habla directo con Supabase.
 *
 * Uso: Nube.start({ url, key, app, storeKey, title, onReady })
 *      Nube.changed()  → avisar que la app guardó algo (se sube a los 1,5 segundos)
 *      Nube.downloads  → descarga común del navegador (fuera de claude.ai)
 */
(function (root) {
  'use strict';
  let cfg = null, sess = null, meta = null, timer = null, busy = false, status = 'ok', panelOpen = false, conflict = false;
  const K = s => 'nube.' + cfg.app + '.' + s;
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } };
  const saveMeta = () => write(K('meta'), meta);
  const device = () => (/Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'celular' : 'computadora');

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }

  /* ---------- Supabase ---------- */
  class NetError extends Error {}
  async function call(path, opts = {}, auth = true) {
    const headers = { apikey: cfg.key, 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (auth && sess) headers.Authorization = 'Bearer ' + sess.access_token;
    let res;
    try { res = await fetch(cfg.url + path, { ...opts, headers }); } catch (e) { throw new NetError('sin conexión'); }
    const txt = await res.text();
    let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = txt; }
    return { status: res.status, ok: res.ok, body };
  }
  function keep(b) {
    sess = { access_token: b.access_token, refresh_token: b.refresh_token, expires_at: Date.now() + (b.expires_in || 3600) * 1000, email: b.user && b.user.email, userId: b.user && b.user.id };
    write(K('session'), sess);
  }
  async function fresh() {
    if (!sess) return false;
    if (sess.expires_at - Date.now() > 90000) return true;
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: sess.refresh_token }) }, false);
    if (r.ok) { keep(r.body); return true; }
    if (r.status >= 400 && r.status < 500) { sess = null; write(K('session'), null); return false; }
    throw new NetError('servidor');
  }
  async function signIn(email, password) {
    const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), password }) }, false);
    if (!r.ok) return r.status === 400 || r.status === 401 ? 'El mail o la clave no son correctos.' : 'No se pudo entrar. Probá de nuevo en un rato.';
    keep(r.body); return null;
  }
  async function remote(full) {
    if (!(await fresh())) throw new Error('sesión');
    const r = await call('/rest/v1/app_state?select=' + (full ? 'data,version,updated_at,device' : 'version,updated_at,device') + '&user_id=eq.' + sess.userId);
    if (!r.ok) throw new NetError('lectura');
    return r.body && r.body[0] ? r.body[0] : null;
  }
  async function push(force) {
    if (busy) return; busy = true;
    try {
      const txt = localStorage.getItem(cfg.storeKey);
      if (!txt && meta.version == null) { meta.dirty = false; saveMeta(); return; }
      if (!(await fresh())) { showLogin('Tu sesión venció: volvé a entrar.'); return; }
      setStatus('saving');
      const data = txt ? JSON.parse(txt) : {}; // {} = la app borró sus datos
      if (force) { const rm = await remote(false); meta.version = rm ? rm.version : null; }
      let r;
      if (meta.version == null) {
        r = await call('/rest/v1/app_state', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: sess.userId, data, version: 1, device: device() }) });
        if (r.status === 409) { conflict = true; setStatus('conflict'); return; }
      } else {
        r = await call('/rest/v1/app_state?user_id=eq.' + sess.userId + '&version=eq.' + meta.version, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, version: meta.version + 1, device: device(), updated_at: new Date().toISOString() }) });
        if (r.ok && Array.isArray(r.body) && !r.body.length) { conflict = true; setStatus('conflict'); return; }
      }
      if (!r.ok) throw new NetError('guardado');
      meta.version = r.body[0].version;
      if (localStorage.getItem(cfg.storeKey) === txt) meta.dirty = false;
      saveMeta(); conflict = false; setStatus(meta.dirty ? 'saving' : 'ok');
      if (meta.dirty) schedule();
    } catch (e) {
      setStatus(e instanceof NetError ? 'offline' : 'error');
    } finally { busy = false; }
  }
  function putLocal(data) {
    if (!data || (typeof data === 'object' && !Object.keys(data).length)) localStorage.removeItem(cfg.storeKey);
    else localStorage.setItem(cfg.storeKey, JSON.stringify(data));
  }
  function schedule(ms = 1500) { clearTimeout(timer); timer = setTimeout(() => push(false), ms); }
  async function bringCloud() {
    const rm = await remote(true);
    if (rm) { putLocal(rm.data); meta.version = rm.version; }
    meta.dirty = false; saveMeta(); location.reload();
  }

  /* ---------- Pantallas ---------- */
  function css() {
    if (document.getElementById('nube-css')) return;
    document.head.append(el('style', { id: 'nube-css' }, `
:root{--nb-bg:#f3f6f5;--nb-card:#fff;--nb-ink:#142624;--nb-mut:#566a67;--nb-line:#d5dfdc;--nb-acc:#0d7468;--nb-ok:#1d7448;--nb-warn:#9a5b00;--nb-bad:#b42318}
@media (prefers-color-scheme: dark){:root{--nb-bg:#0f1716;--nb-card:#16211f;--nb-ink:#e6efed;--nb-mut:#9db1ad;--nb-line:#2b3a37;--nb-acc:#3fb3a3;--nb-ok:#5cc28a;--nb-warn:#e3a33c;--nb-bad:#f07a6e}}
#nube-login{position:fixed;inset:0;z-index:9998;background:var(--nb-bg);color:var(--nb-ink);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Figtree,"Segoe UI",system-ui,sans-serif}
#nube-login form{background:var(--nb-card);border:1px solid var(--nb-line);border-radius:16px;padding:28px 22px;width:100%;max-width:380px;display:flex;flex-direction:column;gap:14px;box-shadow:0 6px 30px rgba(0,0,0,.08)}
#nube-login h1{margin:0;font-size:28px}#nube-login p{margin:0;color:var(--nb-mut);font-size:14px;line-height:1.4}
#nube-login label{display:flex;flex-direction:column;gap:6px;font-weight:600;font-size:15px}
#nube-login input{font:inherit;font-size:16px;padding:12px;border:1px solid var(--nb-line);border-radius:10px;background:var(--nb-bg);color:var(--nb-ink)}
#nube-login button,#nube-panel button{font:inherit;font-weight:700;font-size:15px;padding:12px 16px;border-radius:10px;border:1px solid var(--nb-line);background:var(--nb-card);color:var(--nb-ink);cursor:pointer}
#nube-login button.p,#nube-panel button.p{background:var(--nb-acc);border-color:var(--nb-acc);color:#fff}
#nube-login .err{color:var(--nb-bad);font-weight:600}
body.nube-con-pill{padding-bottom:58px}
#nube-pill{position:fixed;left:10px;bottom:10px;z-index:9997;font:600 13px Figtree,"Segoe UI",system-ui,sans-serif;padding:7px 12px;border-radius:999px;border:1px solid var(--nb-line);background:var(--nb-card);color:var(--nb-ink);box-shadow:0 2px 10px rgba(0,0,0,.12);cursor:pointer;max-width:calc(100vw - 20px)}
#nube-pill.ok{color:var(--nb-ok)}#nube-pill.offline,#nube-pill.saving{color:var(--nb-warn)}#nube-pill.conflict,#nube-pill.error{color:#fff;background:var(--nb-bad);border-color:var(--nb-bad)}
#nube-panel{position:fixed;left:10px;bottom:52px;z-index:9997;width:min(340px,calc(100vw - 20px));background:var(--nb-card);color:var(--nb-ink);border:1px solid var(--nb-line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px;font:15px Figtree,"Segoe UI",system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.18)}
#nube-panel .m{color:var(--nb-mut);font-size:13px}#nube-panel .row{display:flex;gap:8px;flex-wrap:wrap}
`));
  }
  const TXT = { ok: '✓ Guardado en la nube', saving: 'Guardando…', offline: 'Sin conexión: se guarda cuando vuelva', conflict: '⚠ Cambios desde otro aparato', error: '⚠ No se pudo guardar' };
  function setStatus(s) { status = s; paintPill(); }
  function paintPill() {
    let p = document.getElementById('nube-pill');
    if (!sess) { if (p) p.remove(); return; }
    if (!p) { p = el('button', { type: 'button', id: 'nube-pill', onclick: () => { panelOpen = !panelOpen; paintPanel(); } }); document.body.append(p); document.body.classList.add('nube-con-pill'); }
    p.className = status; p.textContent = TXT[status] || '';
    if (status === 'conflict' && !panelOpen) { panelOpen = true; }
    paintPanel();
  }
  function paintPanel() {
    const old = document.getElementById('nube-panel'); if (old) old.remove();
    if (!panelOpen || !sess) return;
    document.body.append(el('div', { id: 'nube-panel', role: 'dialog', 'aria-label': 'Cuenta' },
      el('div', null, el('strong', null, 'Cuenta: '), sess.email || ''),
      conflict ? [el('strong', { style: 'color:var(--nb-bad)' }, 'Hay cambios más nuevos desde otro aparato.'),
        el('div', { class: 'm' }, 'Elegí con cuáles datos seguir. Los otros se pierden.'),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'nube-traer', onclick: () => bringCloud().catch(() => setStatus('offline')) }, 'Traer los de la nube'),
          el('button', { type: 'button', id: 'nube-mios', onclick: () => { conflict = false; push(true); } }, 'Quedarme con los de este aparato'))]
        : el('div', { class: 'm' }, TXT[status] + (status === 'ok' ? '. Entrá con esta cuenta en otro aparato y vas a ver lo mismo.' : '')),
      el('div', { class: 'row' },
        conflict ? null : el('button', { type: 'button', id: 'nube-refrescar', onclick: () => { if (meta.dirty) { push(false); return; } bringCloud().catch(() => setStatus('offline')); } }, 'Traer los de la nube'),
        el('button', { type: 'button', id: 'nube-salir', onclick: signOut }, 'Salir'),
        el('button', { type: 'button', id: 'nube-ocultar', onclick: () => { panelOpen = false; paintPanel(); } }, 'Ocultar'))));
  }
  function showLogin(msg) {
    sess = null; write(K('session'), null);
    const p = document.getElementById('nube-pill'); if (p) p.remove();
    panelOpen = false; paintPanel();
    const old = document.getElementById('nube-login'); if (old) old.remove();
    const err = el('p', { class: 'err', role: 'alert' }, msg || '');
    if (!msg) err.style.display = 'none';
    const email = el('input', { id: 'nube-email', type: 'email', autocomplete: 'username', inputmode: 'email', required: true });
    const pass = el('input', { id: 'nube-pass', type: 'password', autocomplete: 'current-password', required: true });
    const btn = el('button', { type: 'submit', class: 'p', id: 'nube-entrar' }, 'Entrar');
    const form = el('form', { onsubmit: async e => {
      e.preventDefault(); btn.disabled = true; btn.textContent = 'Entrando…'; err.style.display = 'none';
      let m; try { m = await signIn(email.value, pass.value); } catch (x) { m = 'No hay conexión. Revisá internet y probá de nuevo.'; }
      if (m) { err.textContent = m; err.style.display = ''; btn.disabled = false; btn.textContent = 'Entrar'; return; }
      location.reload();
    } },
      el('h1', null, cfg.title), el('p', null, 'Entrá con el mail y la clave que te dieron.'),
      el('label', { for: 'nube-email' }, 'Mail', email), el('label', { for: 'nube-pass' }, 'Clave', pass), err, btn,
      el('p', null, '¿Olvidaste la clave? Pedísela a quien te dio la cuenta.'));
    document.body.append(el('div', { id: 'nube-login' }, form));
    const app = document.getElementById('app'); if (app) app.style.display = 'none';
  }
  function ask(title, text, yes, no) {
    return new Promise(res => {
      const box = el('div', { id: 'nube-login' }, el('form', { onsubmit: e => e.preventDefault() }, el('h1', { style: 'font-size:22px' }, title), el('p', null, text),
        el('button', { type: 'button', class: 'p', id: 'nube-si', onclick: () => { box.remove(); res(true); } }, yes),
        el('button', { type: 'button', id: 'nube-no', onclick: () => { box.remove(); res(false); } }, no)));
      document.body.append(box);
    });
  }
  async function signOut() {
    if (meta && meta.dirty) {
      try { await push(false); } catch (e) { /* nada */ }
      if (meta.dirty && !(await ask('Hay cambios sin subir', 'No hay conexión y hay cambios que todavía no llegaron a la nube. Si salís ahora, se pierden.', 'Salir igual', 'Quedarme'))) return;
    }
    try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { /* nada */ }
    write(K('session'), null); write(K('meta'), null);
    try { localStorage.removeItem(cfg.storeKey); } catch (e) { /* nada */ }
    location.reload();
  }

  /* ---------- Arranque ---------- */
  async function start(options) {
    cfg = options; css();
    sess = read(K('session'), null);
    if (!sess) { showLogin(); return; }
    let online = true;
    try { if (!(await fresh())) { showLogin('Tu sesión venció: volvé a entrar.'); return; } } catch (e) { online = false; }
    meta = read(K('meta'), null);
    if (!meta || meta.userId !== sess.userId) {
      // Otra cuenta en este navegador: no se mezclan datos.
      if (meta) { try { localStorage.removeItem(cfg.storeKey); } catch (e) { /* nada */ } }
      meta = { userId: sess.userId, version: null, dirty: !!localStorage.getItem(cfg.storeKey), firstTime: true };
      saveMeta();
    }
    let rm = null;
    if (online) { try { rm = await remote(true); } catch (e) { online = false; } }
    if (online) {
      if (rm) {
        if (meta.dirty && !meta.firstTime && meta.version !== rm.version) conflict = true;
        else if (!meta.dirty || meta.firstTime) { putLocal(rm.data); meta.version = rm.version; meta.dirty = false; }
      } else if (localStorage.getItem(cfg.storeKey) && meta.version == null && meta.firstTime) {
        const up = await ask('¿Subir los datos de este navegador?', 'Tu cuenta todavía está vacía y este navegador tiene datos cargados.', 'Sí, subirlos a mi cuenta', 'No, empezar de cero');
        if (!up) localStorage.removeItem(cfg.storeKey);
        meta.dirty = up;
      } else if (rm == null && meta.version != null) { meta.version = null; meta.dirty = !!localStorage.getItem(cfg.storeKey); }
      meta.firstTime = false; saveMeta();
    }
    status = conflict ? 'conflict' : !online ? 'offline' : meta.dirty ? 'saving' : 'ok';
    const app = document.getElementById('app'); if (app) app.style.display = '';
    cfg.onReady();
    paintPill();
    if (meta.dirty && online && !conflict) schedule(300);
    window.addEventListener('online', () => { if (meta.dirty) schedule(300); });
    setInterval(() => { if (meta.dirty && !busy && !conflict) push(false); }, 30000);
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || conflict) return;
      if (meta.dirty) { schedule(100); return; }
      try { const r = await remote(false); if (r && r.version !== meta.version) await bringCloud(); else setStatus('ok'); } catch (e) { /* sin conexión */ }
    });
  }
  function changed() {
    if (!meta) return;
    meta.dirty = true; saveMeta();
    if (!conflict) { if (status !== 'offline') setStatus('saving'); schedule(); }
  }
  // Descarga común del navegador (fuera de claude.ai).
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: /\.json$/i.test(filename) ? 'application/json' : 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
  };
  root.Nube = { start, changed, downloads };
})(typeof self !== 'undefined' ? self : this);
