/*
 * Nube: entrada con mail y clave, y guardado en la nube (Supabase) de los datos de la app.
 * La app sigue guardando en el navegador (localStorage); este módulo copia esos datos
 * a la cuenta y los trae al abrir en otro aparato. Sin librerías: habla directo con Supabase.
 *
 * Uso: Nube.start({ url, key, app, storeKey, title, onReady })
 *      Nube.changed()  → avisar que la app guardó algo (se sube a los 1,5 segundos)
 *      Nube.downloads  → descarga común del navegador (fuera de claude.ai)
 *      Con records: true guarda cosa por cosa (tabla app_records): varias personas cargan a la vez;
 *      lo que cargan los demás llega solo y se avisa a la app con window.CadeloRemoto(cambió).
 */
(function (root) {
  'use strict';
  let cfg = null, sess = null, meta = null, timer = null, busy = false, status = 'ok', panelOpen = false, conflict = false;
  // Modo «cosa por cosa» (cfg.records): varias personas cargan a la vez sin pisarse.
  let SY = null, conflicts = [], online = true, pollTimer = null, panelShownFor = false;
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
    if (cfg.devices) headers['x-cadelo-aparato'] = devToken();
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
  function schedule(ms = 1500) { clearTimeout(timer); timer = setTimeout(() => (cfg.records ? syncNow() : push(false)), ms); }
  async function bringCloud() {
    const rm = await remote(true);
    if (rm) { putLocal(rm.data); meta.version = rm.version; }
    meta.dirty = false; saveMeta(); location.reload();
  }

  /* ---------- Cosa por cosa (varias personas a la vez) ---------- */
  const BATCH = 300;
  function readJSON(k, d) { try { const t = localStorage.getItem(k); return t ? JSON.parse(t) : d; } catch (e) { return d; } }
  // Estado del aparato: lo de acá (local), lo último acordado con la nube (base) y qué revisión vio de cada cosa.
  function ctxNow() { return { local: readJSON(cfg.storeKey, {}) || {}, base: readJSON(K('base'), {}) || {}, revs: meta.revs || {} }; }
  function saveCtx(r, localChanged) {
    try { localStorage.setItem(K('base'), JSON.stringify(r.base)); } catch (e) { /* nada */ }
    meta.revs = r.revs; saveMeta();
    if (localChanged) { try { localStorage.setItem(cfg.storeKey, JSON.stringify(r.local)); } catch (e) { /* nada */ } }
  }
  function addConflicts(list) {
    for (const c of list || []) { conflicts = conflicts.filter(x => x.key !== c.key); conflicts.push(c); }
    meta.conflicts = conflicts; saveMeta();
  }
  const conflictKeys = () => new Set(conflicts.map(c => c.key));
  async function rpcPush(items, seed) {
    const r = await call('/rest/v1/rpc/push_records', { method: 'POST', body: JSON.stringify({ items: items.map(({ coll, rid, data, deleted, base }) => ({ coll, rid, data, deleted, base })), p_device: device(), p_by: (currentUser() || {}).name || null, p_seed: !!seed }) });
    if (!r.ok) throw new NetError('guardado');
    return r.body;
  }
  // Trae de la nube lo que cambió desde la última vez (con un margen, por si algo llegó tarde).
  async function pullRows(sinceIso) {
    const out = []; let offset = 0;
    const filt = sinceIso ? '&updated_at=gte.' + encodeURIComponent(new Date(new Date(sinceIso).getTime() - 120000).toISOString()) : '';
    for (;;) {
      const r = await call('/rest/v1/app_records?select=coll,rid,rev,pos,data,deleted,by:by_user,device,updated_at&order=rev.asc&limit=1000&offset=' + offset + filt);
      if (!r.ok) throw new NetError('lectura');
      out.push(...r.body);
      if (r.body.length < 1000) break;
      offset += 1000;
    }
    return out;
  }
  function notifyApp(localChanged) { if (typeof window.CadeloRemoto === 'function') { try { window.CadeloRemoto(!!localChanged); } catch (e) { /* nada */ } } }
  async function syncNow() {
    if (busy || !meta || meta.mode !== 'rec') return;
    busy = true;
    try {
      if (!(await fresh())) { showLogin('Tu sesión venció: volvé a entrar.'); return; }
      let any = false;
      // 1) Subir lo de este aparato.
      for (let round = 0; round < 3; round++) {
        const sent = SY.pending(ctxNow(), conflictKeys()).slice(0, BATCH);
        if (!sent.length) break;
        setStatus('saving');
        const res = await rpcPush(sent, false);
        const before = localStorage.getItem(cfg.storeKey);
        const r = SY.afterPush(ctxNow(), sent, res);
        saveCtx(r, r.changed); addConflicts(r.conflicts);
        if (r.changed || before !== localStorage.getItem(cfg.storeKey)) any = true;
        any = true;
      }
      // 2) Traer lo de los demás.
      const rows = await pullRows(meta.seen);
      if (rows.length) {
        const r = SY.applyRemote(ctxNow(), rows);
        saveCtx(r, r.changed); addConflicts(r.conflicts);
        meta.seen = rows.reduce((m, x) => (x.updated_at > m ? x.updated_at : m), meta.seen || ''); saveMeta();
        if (r.changed) any = true;
      }
      online = true;
      const left = SY.pending(ctxNow(), conflictKeys()).length;
      setStatus(conflicts.length ? 'conflict' : left ? 'saving' : 'ok');
      if (any) notifyApp(true);
      if (left && !conflicts.length) schedule(400);
      // Si al usuario lo dieron de baja desde otro aparato, deja de poder trabajar.
      if (cfg.users && sess) { const u = read(K('user'), null); if (u && !u.create) { const um = ensureUser(); if (um) { clearInterval(pollTimer); showLogin(um); } } }
    } catch (e) {
      online = !(e instanceof NetError);
      setStatus(e instanceof NetError ? 'offline' : 'error');
    } finally { busy = false; }
  }
  // Primera vez con el modo nuevo en este navegador: arma los datos desde la nube, o sube los que hay.
  async function initRecords(intro) {
    const head = await call('/rest/v1/app_records?select=rid&limit=1');
    if (!head.ok) throw new NetError('lectura');
    if (head.body.length) {
      // La cuenta ya está cosa por cosa: se arma todo desde la nube.
      const old = localStorage.getItem(cfg.storeKey);
      if (old && meta.dirty && meta.userId === sess.userId) { try { localStorage.setItem(K('respaldo'), old); } catch (e) { /* nada */ } }
      const rows = await pullRows(null);
      const st = SY.build(rows);
      const revs = {}; for (const x of rows) revs[SY.key(x.coll, x.rid)] = x.rev;
      try { localStorage.setItem(cfg.storeKey, JSON.stringify(st)); localStorage.setItem(K('base'), JSON.stringify(st)); } catch (e) { /* nada */ }
      meta = { userId: sess.userId, mode: 'rec', revs, seen: rows.reduce((m, x) => (x.updated_at > m ? x.updated_at : m), ''), conflicts: [] };
      saveMeta(); return;
    }
    // Cuenta sin datos cosa por cosa: se pasan los que hay (los de la nube vieja o los de este navegador).
    let data = null;
    const rm = await remote(true);
    const sameUser = meta && meta.userId === sess.userId;
    if (sameUser && meta.dirty && localStorage.getItem(cfg.storeKey)) data = readJSON(cfg.storeKey, null);
    else if (rm && rm.data && Object.keys(rm.data).length) data = rm.data;
    else if (localStorage.getItem(cfg.storeKey)) {
      await intro;
      const up = await ask('¿Subir los datos de este navegador?', 'Tu cuenta todavía está vacía y este navegador tiene datos cargados.', 'Sí, subirlos a mi cuenta', 'No, empezar de cero');
      data = up ? readJSON(cfg.storeKey, null) : null;
    }
    meta = { userId: sess.userId, mode: 'rec', revs: {}, seen: '', conflicts: [] };
    try { localStorage.setItem(K('base'), '{}'); } catch (e) { /* nada */ }
    if (!data) { try { localStorage.removeItem(cfg.storeKey); } catch (e) { /* nada */ } saveMeta(); return; }
    try { localStorage.setItem(cfg.storeKey, JSON.stringify(data)); } catch (e) { /* nada */ }
    const items = SY.seedItems(data);
    const revs = {};
    for (let i = 0; i < items.length; i += BATCH) {
      const chunk = items.slice(i, i + BATCH);
      const res = await rpcPush(chunk, true);
      for (const a of res.applied || []) revs[SY.key(a.coll, a.rid)] = a.rev;
    }
    try { localStorage.setItem(K('base'), JSON.stringify(data)); } catch (e) { /* nada */ }
    meta.revs = revs; saveMeta();
  }
  async function startRecords(intro) {
    SY = root.CadeloSync;
    meta = read(K('meta'), null);
    const ready = meta && meta.mode === 'rec' && meta.userId === sess.userId;
    if (!ready && meta && meta.userId && meta.userId !== sess.userId) { try { localStorage.removeItem(cfg.storeKey); localStorage.removeItem(K('base')); } catch (e) { /* nada */ } meta = null; }
    if (!ready) {
      try { await initRecords(intro); } catch (e) {
        await intro;
        showLogin('Para abrir por primera vez en este aparato hace falta internet. Revisá la conexión y probá de nuevo.'); return false;
      }
    }
    conflicts = meta.conflicts || [];
    return true;
  }
  function resolveAll(choice) {
    let ctx = ctxNow();
    for (const c of conflicts) ctx = SY.resolve(ctx, c, choice);
    conflicts = []; meta.conflicts = []; saveCtx(ctx, true);
    notifyApp(true); setStatus('saving'); panelOpen = false; paintPanel(); schedule(100);
  }
  // ¿Esta cosa todavía no llegó a la nube? (por ejemplo, un remito sin número confirmado)
  function pendingRec(coll, id) { return !!(meta && meta.mode === 'rec' && meta.revs && meta.revs[coll + '|' + id] == null); }

  /* ---------- Pantallas ---------- */
  function css() {
    if (document.getElementById('nube-css')) return;
    if (INST()) document.head.append(el('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Sora:wght@800&display=swap' }));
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
#nube-login .nb-pass{position:relative;display:flex}#nube-login .nb-pass input{flex:1;min-width:0;padding-right:52px}
#nube-login button.nb-eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);padding:8px;border:0;background:transparent;color:var(--nb-mut);line-height:0;border-radius:8px}
#nube-login .err{color:var(--nb-bad);font-weight:600}
body.nube-con-pill{padding-bottom:58px}
body.nube-con-pill .side-foot{padding-bottom:46px}
#nube-pill{position:fixed;left:10px;bottom:10px;z-index:9997;font:600 13px Figtree,"Segoe UI",system-ui,sans-serif;padding:7px 12px;border-radius:999px;border:1px solid var(--nb-line);background:var(--nb-card);color:var(--nb-ink);box-shadow:0 2px 10px rgba(0,0,0,.12);cursor:pointer;max-width:calc(100vw - 20px)}
#nube-pill.ok{color:var(--nb-ok)}#nube-pill.offline,#nube-pill.saving{color:var(--nb-warn)}#nube-pill.conflict,#nube-pill.error{color:#fff;background:var(--nb-bad);border-color:var(--nb-bad)}
#nube-panel{position:fixed;left:10px;bottom:52px;z-index:9997;width:min(340px,calc(100vw - 20px));background:var(--nb-card);color:var(--nb-ink);border:1px solid var(--nb-line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px;font:15px Figtree,"Segoe UI",system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.18)}
#nube-panel .m{color:var(--nb-mut);font-size:13px}#nube-panel .row{display:flex;gap:8px;flex-wrap:wrap}
:root[data-theme="dark"]{--nb-bg:#0f1716;--nb-card:#16211f;--nb-ink:#e6efed;--nb-mut:#9db1ad;--nb-line:#2b3a37;--nb-acc:#3fb3a3;--nb-ok:#5cc28a;--nb-warn:#e3a33c;--nb-bad:#f07a6e}
html.nb-inst{--nb-acc:#c2410c}
#nube-login.look-cadelo,#nube-splash{background:#000;color:#fff}
.nb-band-l{position:absolute;top:0;left:0;bottom:0;width:min(13vw,72px);background:#ff6b1a}
.nb-band-b{position:absolute;left:0;right:0;bottom:0;height:min(7vh,56px);background:#ff6b1a}
#nube-login.look-cadelo form{position:relative;z-index:1;background:transparent;border:0;box-shadow:none;margin-left:min(13vw,72px);margin-bottom:min(7vh,56px)}
#nube-login.look-cadelo h1,.nb-mark{font:800 clamp(40px,11vw,56px)/1 Sora,Figtree,system-ui,sans-serif;letter-spacing:-.02em;text-align:center;color:#fff}
.nb-mark i{font-style:normal;color:#ff6b1a}
.nb-mark.rr{font-size:clamp(30px,8.5vw,46px);line-height:1.05}
#nube-login.look-cadelo label{color:#d0d0d0}
#nube-login.look-cadelo input{background:#121212;border-color:#3a3a3a;color:#fff}
#nube-login.look-cadelo p{color:#a0a0a0;text-align:center}
#nube-login.look-cadelo .err{color:#ff8a70}
#nube-login.look-cadelo button.p{background:#ff6b1a;border-color:#ff6b1a;color:#160a02;font-weight:800}
#nube-login.look-cadelo button:not(.p){background:#121212;color:#fff;border-color:#3a3a3a}
#nube-login.look-cadelo button.nb-eye{background:transparent;border:0;color:#bdbdbd}
#nube-splash{position:fixed;inset:0;z-index:9999;transition:opacity .5s}
#nube-splash.out{opacity:0}
#nube-splash .nb-band-l{transform-origin:top;animation:nbBajar .9s .1s cubic-bezier(.6,0,.2,1) both}
#nube-splash .nb-band-b{transform-origin:left;animation:nbCorrer .8s .9s cubic-bezier(.6,0,.2,1) both}
@keyframes nbBajar{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes nbCorrer{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.nb-center{position:absolute;left:min(13vw,72px);right:0;top:0;bottom:min(7vh,56px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:0 20px;text-align:center}
.nb-phrase{font:500 clamp(18px,5vw,24px)/1.35 Figtree,system-ui,sans-serif;color:#d8d8d8;opacity:0;transform:translateY(8px);transition:opacity .7s,transform .7s}
.nb-phrase em{color:#ff6b1a;font-style:normal;font-weight:700}
.nb-phrase.on{opacity:1;transform:none}
#nube-instalar{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9996;width:min(400px,calc(100vw - 20px));background:#000;color:#fff;border-left:8px solid #ff6b1a;border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;font:15px Figtree,"Segoe UI",system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)}
#nube-instalar strong{font-size:16px}#nube-instalar .m{color:#cfcfcf;font-size:14px;line-height:1.4}#nube-instalar ol{margin:0;padding-left:20px;color:#e6e6e6;font-size:14px;line-height:1.5}
#nube-instalar .row{display:flex;gap:8px;flex-wrap:wrap}
#nube-instalar button{font:inherit;font-weight:700;font-size:15px;padding:10px 14px;border-radius:10px;border:1px solid #3a3a3a;background:#121212;color:#fff;cursor:pointer}
#nube-instalar button.p{background:#ff6b1a;border-color:#ff6b1a;color:#160a02;font-weight:800}
@media (prefers-reduced-motion:reduce){#nube-splash *{animation:none!important;transition:none!important}}
`));
  }
  const TXT = { ok: '✓ Guardado en la nube', saving: 'Guardando…', offline: 'Sin conexión: se guarda cuando vuelva', conflict: '⚠ Cambios desde otro aparato', error: '⚠ No se pudo guardar' };
  const TXT_REC = { ...TXT, ok: '✓ Al día con la nube', saving: 'Guardando…', conflict: '⚠ Hay que elegir' };
  function setStatus(s) { const was = status; status = s; paintPill(); if (cfg && cfg.records && was !== s) notifyApp(false); }
  function paintPill() {
    let p = document.getElementById('nube-pill');
    if (!sess) { if (p) p.remove(); return; }
    if (!p) { p = el('button', { type: 'button', id: 'nube-pill', onclick: () => { panelOpen = !panelOpen; paintPanel(); } }); document.body.append(p); document.body.classList.add('nube-con-pill'); }
    p.className = status; p.textContent = (cfg.records ? TXT_REC : TXT)[status] || '';
    if (status === 'conflict' && !panelOpen && !panelShownFor) { panelOpen = true; panelShownFor = true; }
    if (status !== 'conflict') panelShownFor = false;
    paintPanel();
  }
  function paintPanel() {
    const old = document.getElementById('nube-panel'); if (old) old.remove();
    if (!panelOpen || !sess) return;
    if (cfg.records) { paintPanelRec(); return; }
    document.body.append(el('div', { id: 'nube-panel', role: 'dialog', 'aria-label': 'Cuenta' },
      el('div', null, el('strong', null, 'Cuenta: '), sess.email || ''),
      conflict ? [el('strong', { style: 'color:var(--nb-bad)' }, 'Hay cambios más nuevos desde otro aparato.'),
        el('div', { class: 'm' }, 'Elegí con cuáles datos seguir. Los otros se pierden.'),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'nube-traer', onclick: () => bringCloud().catch(() => setStatus('offline')) }, 'Traer los de la nube'),
          el('button', { type: 'button', id: 'nube-mios', onclick: () => { conflict = false; push(true); } }, 'Quedarme con los de este aparato'))]
        : el('div', { class: 'm' }, TXT[status] + (status === 'ok' ? '. Entrá con esta cuenta en otro aparato y vas a ver lo mismo.' : '')),
      el('div', { class: 'row' },
        conflict ? null : el('button', { type: 'button', id: 'nube-refrescar', onclick: () => { if (meta.dirty) { push(false); return; } bringCloud().catch(() => setStatus('offline')); } }, 'Traer los de la nube'),
        instalada() ? null : el('button', { type: 'button', id: 'nube-acceso', onclick: () => { panelOpen = false; paintPanel(); showInstall(true); } }, 'Acceso directo'),
        el('button', { type: 'button', id: 'nube-salir', onclick: signOut }, 'Salir'),
        el('button', { type: 'button', id: 'nube-ocultar', onclick: () => { panelOpen = false; paintPanel(); } }, 'Ocultar'))));
  }
  function paintPanelRec() {
    const quien = c => (c.by ? c.by : 'Otro aparato') + (c.device ? ' (' + c.device + ')' : '');
    const n = conflicts.length;
    document.body.append(el('div', { id: 'nube-panel', role: 'dialog', 'aria-label': 'Cuenta' },
      el('div', null, el('strong', null, 'Cuenta: '), sess.email || ''),
      currentUser() ? el('div', null, el('strong', null, 'Usuario: '), currentUser().name) : null,
      n ? [el('strong', { style: 'color:var(--nb-bad)' }, n === 1 ? 'Alguien cambió lo mismo que vos al mismo tiempo.' : n + ' cosas las cambió otra persona al mismo tiempo que vos.'),
        el('ul', { id: 'nube-choques', style: 'margin:0;padding-left:18px;font-size:14px' }, conflicts.slice(0, 6).map(c => el('li', null, SY.describe(c), el('span', { class: 'm' }, ' · ' + quien(c)))), n > 6 ? el('li', null, 'y ' + (n - 6) + ' más') : null),
        el('div', { class: 'm' }, 'Elegí con qué quedarte. Todo lo demás que cargaron los dos ya quedó guardado.'),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'nube-mios', onclick: () => resolveAll('mine') }, 'Quedarme con lo mío'),
          el('button', { type: 'button', id: 'nube-traer', onclick: () => resolveAll('theirs') }, 'Usar lo del otro'))]
        : el('div', { class: 'm' }, status === 'ok' ? 'Todo guardado. Lo que cargan otras personas de la cuenta aparece solo en unos segundos.' : status === 'offline' ? 'Sin conexión: seguí cargando, se sube todo cuando vuelva internet.' : (TXT_REC[status] || '')),
      el('div', { class: 'row' },
        n ? null : el('button', { type: 'button', id: 'nube-refrescar', onclick: () => syncNow() }, 'Actualizar ahora'),
        currentUser() ? el('button', { type: 'button', id: 'nube-cambiar', onclick: () => switchUser() }, 'Cambiar de usuario') : null,
        dev && dev.owner ? el('button', { type: 'button', id: 'nube-aparatos-btn', onclick: openAparatos }, 'Aparatos' + (dev.pending || dev.expiring ? ' (' + ((dev.pending || 0) + (dev.expiring || 0)) + ')' : '')) : null,
        instalada() ? null : el('button', { type: 'button', id: 'nube-acceso', onclick: () => { panelOpen = false; paintPanel(); showInstall(true); } }, 'Acceso directo'),
        el('button', { type: 'button', id: 'nube-salir', onclick: signOut }, 'Salir'),
        el('button', { type: 'button', id: 'nube-ocultar', onclick: () => { panelOpen = false; paintPanel(); } }, 'Ocultar'))));
  }
  // Colores institucionales (negro y naranja): iguales en Cadelo y Rentabilidad Real, no cambian con la paleta de adentro.
  const INST = () => cfg.look === 'cadelo' || cfg.look === 'rr';
  const mark = () => cfg.look === 'rr' ? el('div', { class: 'nb-mark rr' }, 'Rentabilidad ', el('i', null, 'Real')) : el('div', { class: 'nb-mark' }, 'Ca', el('i', null, 'de'), 'lo');
  // Presentación al abrir: negro, franja naranja que baja por la izquierda y corre por abajo, y el nombre.
  // La frase «Por emprendedores, para emprendedores» se sacó por ahora (17/12/2026, pedido de Mariano).
  function splash() {
    return new Promise(res => {
      const box = el('div', { id: 'nube-splash', role: 'presentation' }, el('div', { class: 'nb-band-l' }), el('div', { class: 'nb-band-b' }), el('div', { class: 'nb-center' }, mark()));
      let done = false; const ts = [];
      const end = () => { if (done) return; done = true; ts.forEach(clearTimeout); res(); box.classList.add('out'); setTimeout(() => box.remove(), 500); };
      box.addEventListener('click', end);
      document.body.append(box);
      ts.push(setTimeout(end, 2800));
    });
  }
  // Con usuarios (cfg.users): mail y clave del negocio + usuario. switching = «Cambiar de usuario» (se puede cancelar).
  function showLogin(msg, { switching = false, unlock = null } = {}) {
    // unlock = al abrir la app: pide la clave y el usuario de nuevo (un aparato lo usan varias personas).
    const prevUser = sess && sess.userId;
    const keepOpen = switching || !!unlock;
    if (!keepOpen) { sess = null; write(K('session'), null); const p = document.getElementById('nube-pill'); if (p) p.remove(); }
    panelOpen = false; paintPanel();
    const old = document.getElementById('nube-login'); if (old) old.remove();
    const err = el('p', { class: 'err', role: 'alert' }, msg || '');
    if (!msg) err.style.display = 'none';
    const U = !!cfg.users;
    const email = el('input', { id: 'nube-email', type: 'email', autocomplete: 'username', inputmode: 'email', required: true });
    if (U && read(K('mail'), null)) email.value = read(K('mail'), '');
    const pass = el('input', { id: 'nube-pass', type: 'password', autocomplete: 'current-password', required: true });
    // Ojito: muestra u oculta lo que se escribe en la clave, así no se equivocan.
    const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';
    const eye = el('button', { type: 'button', id: 'nube-ver-clave', class: 'nb-eye', 'aria-label': 'Ver la clave', 'aria-pressed': 'false' });
    eye.innerHTML = EYE;
    eye.addEventListener('click', () => { const show = pass.type === 'password'; pass.type = show ? 'text' : 'password'; eye.innerHTML = show ? EYE_OFF : EYE; eye.setAttribute('aria-label', show ? 'Ocultar la clave' : 'Ver la clave'); eye.setAttribute('aria-pressed', String(show)); pass.focus(); });
    const user = U ? el('input', { id: 'nube-usuario', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true }) : null;
    const btn = el('button', { type: 'submit', class: 'p', id: 'nube-entrar' }, 'Entrar');
    const box = INST() ? el('div', { id: 'nube-login', class: 'look-cadelo' }, el('div', { class: 'nb-band-l' }), el('div', { class: 'nb-band-b' })) : el('div', { id: 'nube-login' });
    const fail = m => { err.textContent = m; err.style.display = ''; btn.disabled = false; btn.textContent = 'Entrar'; };
    const form = el('form', { onsubmit: async e => {
      e.preventDefault(); btn.disabled = true; btn.textContent = 'Entrando…'; err.style.display = 'none';
      const keepSess = sess;
      const back = () => { if (keepOpen) { sess = keepSess; write(K('session'), sess); } };
      const mail = email.value.trim().toLowerCase();
      let m, offline = false; try { m = await signIn(email.value, pass.value); } catch (x) { offline = true; m = 'No hay conexión. Revisá internet y probá de nuevo.'; }
      if (offline && unlock && U) {
        // Sin internet: se compara con la última clave que se usó en este aparato y con los usuarios que ya tiene.
        back();
        const lk = read(K('lock'), null);
        if (!lk || lk.mail !== mail || lk.h !== (await hashKey(mail, pass.value, lk.salt))) { fail('Sin internet: el mail o la clave no coinciden con los que se usaron en este aparato.'); return; }
        const um = pickUserLocal(user.value); if (um) { fail(um); return; }
        box.remove(); unlock(); return;
      }
      if (m) { back(); fail(m); return; }
      if (cfg.devices) {
        // ¿Este aparato está aprobado? Si no, queda esperando la aprobación de un dueño.
        const typed = U ? user.value.replace(/\s+/g, ' ').trim() : null;
        let d; try { d = await hello(typed, 'entrada'); } catch (x) { if (keepOpen) back(); else { sess = null; write(K('session'), null); } fail('No hay conexión. Revisá internet y probá de nuevo.'); return; }
        if (devBlocked(d)) {
          if (U) { write(K('mail'), mail); write(K('espera'), typed); }
          box.remove();
          const pw = pass.value;
          showWait(d, typed, async () => {
            if (U) {
              let um; try { um = await pickUser(typed); } catch (x) { um = 'No hay conexión. Revisá internet y probá de nuevo.'; }
              if (um) { showLogin(um); return; }
              await saveLock(mail, pw); write(K('espera'), null);
            }
            try { sessionStorage.setItem('nube.recien', '1'); } catch (x) { /* nada */ }
            location.reload();
          });
          return;
        }
      }
      if (U) {
        write(K('mail'), mail);
        let um; try { um = await pickUser(user.value); } catch (x) { um = 'No hay conexión. Revisá internet y probá de nuevo.'; }
        if (um) { if (keepOpen) back(); else { sess = null; write(K('session'), null); } fail(um); return; }
        await saveLock(mail, pass.value);
        if (unlock && prevUser === sess.userId) { box.remove(); unlock(); return; }
        if (keepOpen && prevUser && prevUser !== sess.userId) {
          // Otra cuenta: los datos de este navegador eran de la anterior.
          if (meta && meta.mode === 'rec' && SY.pending(ctxNow(), conflictKeys()).length && !(await ask('Hay cambios sin subir', 'Hay cambios de la otra cuenta que todavía no llegaron a la nube. Si seguís, se pierden.', 'Seguir igual', 'Quedarme'))) { sess = keepSess; write(K('session'), sess); fail('No se cambió de cuenta.'); return; }
          write(K('meta'), null); try { localStorage.removeItem(cfg.storeKey); localStorage.removeItem(K('base')); } catch (x) { /* nada */ }
        }
      }
      try { sessionStorage.setItem('nube.recien', '1'); } catch (x) { /* nada */ }
      location.reload();
    } },
      INST() ? mark() : el('h1', null, cfg.title),
      switching ? el('p', null, 'Cambiar de usuario: poné el mail y la clave del negocio y tu usuario.') : unlock ? el('p', null, 'Para entrar, poné la clave del negocio y tu usuario.') : INST() ? null : el('p', null, 'Entrá con el mail y la clave que te dieron.'),
      el('label', { for: 'nube-email' }, U ? 'Mail del negocio' : INST() ? 'Usuario' : 'Mail', email),
      el('label', { for: 'nube-pass' }, U ? 'Clave del negocio' : INST() ? 'Contraseña' : 'Clave', el('div', { class: 'nb-pass' }, pass, eye)),
      U ? el('label', { for: 'nube-usuario' }, 'Tu usuario', user) : null,
      err, btn,
      switching ? el('button', { type: 'button', id: 'nube-cancelar', onclick: () => { box.remove(); } }, 'Cancelar') : null,
      el('p', null, U ? '¿No tenés usuario? Pedíselo al dueño de la cuenta (Configuración → Usuarios).' : INST() ? '¿Olvidaste la contraseña? Pedísela a quien te dio la cuenta.' : '¿Olvidaste la clave? Pedísela a quien te dio la cuenta.'));
    box.append(form);
    document.body.append(box);
    if (!switching) { const app = document.getElementById('app'); if (app) app.style.display = 'none'; }
    if (unlock) { const p = document.getElementById('nube-pill'); if (p) p.style.display = 'none'; }
    setTimeout(() => { try { (email.value ? (pass) : email).focus(); } catch (x) { /* nada */ } }, 50);
  }
  /* ---------- Aparatos: solo entran los aprobados por los dueños ---------- */
  // Cada navegador tiene su llave propia (no se borra al salir). Si borran los datos del navegador,
  // el aparato cuenta como nuevo y vuelve a pedir aprobación.
  let dev = null, ownerPin = null, ownerPinAt = 0, devTimer = null;
  const TOKK = 'cadelo.aparato.llave';
  function devToken() {
    let t = null; try { t = localStorage.getItem(TOKK); } catch (e) { /* nada */ }
    if (!t || t.length < 32) {
      const b = new Uint8Array(24); crypto.getRandomValues(b);
      t = Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem(TOKK, t); } catch (e) { /* nada */ }
    }
    return t;
  }
  async function hello(user, event) {
    const r = await call('/rest/v1/rpc/sec_hello', { method: 'POST', body: JSON.stringify({ p_user: user || null, p_kind: device(), p_ua: navigator.userAgent, p_event: event || 'control' }) });
    if (!r.ok) throw new NetError('aparato');
    dev = r.body; write(K('aparato'), { status: dev.status, control: dev.control });
    if (typeof window.CadeloAparatos === 'function') { try { window.CadeloAparatos(); } catch (e) { /* nada */ } }
    return dev;
  }
  const devBlocked = d => !!(d && d.control && d.status !== 'aprobado');
  async function rpc(name, body) {
    try { await fresh(); } catch (e) { /* sin señal */ }
    let r; try { r = await call('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) }); } catch (e) { return { error: 'No hay conexión. Probá de nuevo.' }; }
    if (!r.ok) return { error: 'No se pudo. Probá de nuevo.' };
    return r.body || {};
  }
  async function quietSignOut() {
    try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { /* nada */ }
    sess = null; write(K('session'), null); location.reload();
  }
  // Cartel mientras el aparato espera la aprobación. onOk se llama cuando lo aprueban.
  function showWait(d, user, onOk) {
    const old = document.getElementById('nube-login'); if (old) old.remove();
    const app = document.getElementById('app'); if (app) app.style.display = 'none';
    const pl = document.getElementById('nube-pill'); if (pl) pl.style.display = 'none';
    clearInterval(devTimer);
    const box = el('div', { id: 'nube-login', class: INST() ? 'look-cadelo' : null, 'data-espera': '1' }, INST() ? [el('div', { class: 'nb-band-l' }), el('div', { class: 'nb-band-b' })] : null);
    const err = el('p', { class: 'err', role: 'alert', style: 'display:none' });
    const done = () => { clearInterval(devTimer); box.remove(); onOk(); };
    let form;
    if (d.owner && !d.any_pin) {
      // Primera vez con el control prendido: el primer dueño crea su clave y su aparato queda aprobado.
      const p1 = el('input', { id: 'ap-pin1', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: '6' });
      const p2 = el('input', { id: 'ap-pin2', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: '6' });
      const btn = el('button', { type: 'submit', class: 'p', id: 'ap-crear' }, 'Crear clave y entrar');
      form = el('form', { onsubmit: async e => {
        e.preventDefault(); err.style.display = 'none';
        if (!/^\d{4,6}$/.test(p1.value)) { err.textContent = 'La clave de dueño tiene que tener de 4 a 6 números.'; err.style.display = ''; return; }
        if (p1.value !== p2.value) { err.textContent = 'Las dos claves no coinciden.'; err.style.display = ''; return; }
        btn.disabled = true;
        const r = await rpc('sec_owner_setpin', { p_user: user, p_pin: p1.value });
        btn.disabled = false;
        if (r.error) { err.textContent = r.error; err.style.display = ''; return; }
        ownerPin = p1.value; ownerPinAt = Date.now();
        try { await hello(user, 'control'); } catch (x) { /* sigue */ }
        done();
      } },
        mark(), el('h1', { style: 'font-size:22px' }, 'Creá tu clave de dueño'),
        el('p', null, 'Desde hoy, cada aparato nuevo tiene que ser aprobado por un dueño. Con esta clave (de 4 a 6 números) vas a aprobarlos. No se la des a nadie.'),
        el('label', { for: 'ap-pin1' }, 'Clave de dueño', p1), el('label', { for: 'ap-pin2' }, 'Repetila', p2), err, btn,
        el('button', { type: 'button', id: 'ap-salir', onclick: quietSignOut }, 'Salir'));
    } else {
      const rej = d.status === 'rechazado';
      const expired = !rej && d.expires && new Date(d.expires).getTime() <= Date.now();
      const retry = el('button', { type: 'button', class: 'p', id: 'ap-reintentar', onclick: async () => {
        retry.disabled = true;
        try { const x = await hello(user, 'espera'); if (!devBlocked(x)) { done(); return; } if (x.status !== d.status) { showWait(x, user, onOk); return; } err.textContent = 'Todavía no está aprobado.'; } catch (e) { err.textContent = 'No hay conexión. Probá de nuevo.'; }
        err.style.display = ''; retry.disabled = false;
      } }, 'Probar de nuevo');
      form = el('form', { onsubmit: e => e.preventDefault() },
        mark(), el('h1', { style: 'font-size:22px' }, rej ? 'Este aparato no está aprobado' : expired ? 'Venció la aprobación de este aparato' : 'Falta aprobar este aparato'),
        el('p', null, rej ? 'Para usar la cuenta desde este aparato, hablá con el dueño de la cuenta.' : expired ? 'El dueño de la cuenta lo había aprobado hasta el ' + fmt(d.expires) + '. Para seguir usándolo, lo tiene que aprobar de nuevo. Apenas lo apruebe, entrás solo.' : 'Por seguridad, este aparato tiene que ser aprobado por el dueño de la cuenta. Apenas lo aprueben, entrás solo.'),
        err, retry,
        d.wa ? el('button', { type: 'button', id: 'ap-wa', onclick: () => {
          // Avisarle al dueño: abre WhatsApp con el mensaje ya escrito.
          const txt = 'Hola, soy ' + (user || 'alguien de la cuenta') + '. Pido entrar a Cadelo desde ' + describe(navigator.userAgent, device()).replace(/^./, c => c.toLowerCase()) + (expired ? ' (se venció la aprobación)' : ' (aparato nuevo)') + '. ¿Me lo aprobás? Inicio → Para atender → Ver.';
          window.open('https://wa.me/' + String(d.wa).replace(/\D/g, '') + '?text=' + encodeURIComponent(txt), '_blank');
        } }, 'Avisarle al dueño por WhatsApp') : null,
        el('button', { type: 'button', id: 'ap-salir', onclick: quietSignOut }, 'Salir'));
      devTimer = setInterval(async () => { try { const x = await hello(user, 'espera'); if (!devBlocked(x)) done(); else if (x.status !== d.status) showWait(x, user, onOk); } catch (e) { /* sin señal */ } }, 15000);
    }
    box.append(form); document.body.append(box);
  }
  // Mientras se usa la app: cada 2 minutos se fija si al aparato lo sacaron. Si lo sacaron, se cierra la sesión como siempre.
  function watchDevice() {
    const check = async () => {
      if (!sess || document.getElementById('nube-login')) return;
      let d; try { d = await hello((currentUser() || {}).name, 'control'); } catch (e) { return; }
      if (devBlocked(d)) { clearInterval(devTimer); clearInterval(pollTimer); showLogin('Tu sesión se cerró. Volvé a entrar.'); }
    };
    devTimer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, 120000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }

  /* ---------- Panel de aparatos (solo dueños, con su clave) ---------- */
  const fmt = t => { if (!t) return '—'; const d = new Date(t); const p = n => String(n).padStart(2, '0'); return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  function describe(ua, kind) {
    const s = String(ua || '');
    const sys = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : '';
    const m = s.match(/Chrome\/(\d+)/);
    const br = /SamsungBrowser/.test(s) ? 'navegador Samsung' : /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : m ? 'Chrome ' + m[1] : /Safari\//.test(s) ? 'Safari' : '';
    return (kind === 'celular' ? 'Celular' : 'Computadora') + (sys ? ' ' + sys : '') + (br ? ' · ' + br : '');
  }
  const COLL = { remitos: 'Remito', cargas: 'Carga', clients: 'Cliente', movements: 'Movimiento de caja', articles: 'Artículo', stockMoves: 'Stock', purchases: 'Compra', suppliers: 'Proveedor', shipments: 'Envío', routes: 'Hoja de ruta', users: 'Usuario', workOrders: 'Orden de trabajo', accounts: 'Cuenta', people: 'Persona', partners: 'Socio', shipping: 'Envío (tarifa)', pickupPoints: 'Punto de retiro', fixedCosts: 'Gasto fijo', cashCounts: 'Arqueo', couriers: 'Mensajero', debtNotices: 'Reclamo de pago', rubros: 'Rubro', stockCounts: 'Conteo de stock', supplierBills: 'Factura de proveedor', exchanges: 'Cambio', priceLog: 'Cambio de precio', log: 'Registro', _: 'Dato general' };
  const ownerName = () => (currentUser() || {}).name || '';
  const pinFresh = () => ownerPin && Date.now() - ownerPinAt < 10 * 60 * 1000;
  function apCss() {
    if (document.getElementById('nube-ap-css')) return;
    document.head.append(el('style', { id: 'nube-ap-css' }, `
#nube-aparatos{position:fixed;inset:0;z-index:9990;background:rgba(0,0,0,.45);display:flex;justify-content:center;align-items:flex-start;overflow:auto;padding:16px;font:15px Figtree,"Segoe UI",system-ui,sans-serif;color:var(--nb-ink)}
#nube-aparatos .ap-card{background:var(--nb-card);border:1px solid var(--nb-line);border-radius:16px;width:100%;max-width:720px;padding:18px;display:flex;flex-direction:column;gap:12px;box-shadow:0 10px 40px rgba(0,0,0,.25)}
#nube-aparatos .ap-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
#nube-aparatos h2{margin:0;font-size:22px}#nube-aparatos h3{margin:6px 0 0;font-size:16px}
#nube-aparatos button{font:inherit;font-weight:700;font-size:14px;padding:9px 13px;border-radius:10px;border:1px solid var(--nb-line);background:var(--nb-card);color:var(--nb-ink);cursor:pointer}
#nube-aparatos button.p{background:var(--nb-acc);border-color:var(--nb-acc);color:#fff}
#nube-aparatos button.bad{color:var(--nb-bad)}
#nube-aparatos input{font:inherit;font-size:16px;padding:10px;border:1px solid var(--nb-line);border-radius:10px;background:var(--nb-bg);color:var(--nb-ink);min-width:0}
#nube-aparatos label{display:flex;flex-direction:column;gap:6px;font-weight:600}
#nube-aparatos .m{color:var(--nb-mut);font-size:13px;line-height:1.4}
#nube-aparatos .err{color:var(--nb-bad);font-weight:600}
#nube-aparatos .ap-item{border:1px solid var(--nb-line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
#nube-aparatos .ap-item.pend{border-color:var(--nb-acc);border-width:2px}
#nube-aparatos .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#nube-aparatos .ap-chip{border-radius:999px;font-weight:600}
#nube-aparatos .ap-chip[aria-pressed="true"]{background:var(--nb-acc);border-color:var(--nb-acc);color:#fff}
#nube-aparatos .ap-cant{width:7em}
#nube-aparatos .ap-vence{font-weight:700}
#nube-aparatos .ap-pronto{color:var(--nb-bad);font-weight:700}
#nube-aparatos table{border-collapse:collapse;width:100%;font-size:13px}
#nube-aparatos td,#nube-aparatos th{text-align:left;padding:6px;border-bottom:1px solid var(--nb-line);vertical-align:top}
@media (max-width:640px){#nube-aparatos{padding:8px 8px 76px}#nube-aparatos .ap-card{padding:14px}#nube-aparatos .ap-log td:nth-child(5),#nube-aparatos .ap-log th:nth-child(5){display:none}}
`));
  }
  async function openAparatos() {
    if (!dev || !dev.owner) return;
    apCss(); panelOpen = false; paintPanel();
    const old = document.getElementById('nube-aparatos'); if (old) old.remove();
    const card = el('div', { class: 'ap-card', role: 'dialog', 'aria-label': 'Aparatos' });
    const box = el('div', { id: 'nube-aparatos' }, card);
    const close = () => box.remove();
    box.addEventListener('click', e => { if (e.target === box) close(); });
    document.body.append(box);
    const head = (title, back) => el('div', { class: 'ap-head' }, back ? el('button', { type: 'button', id: 'ap-volver', onclick: back }, '← Volver') : el('h2', null, title), back ? el('h2', null, title) : null, el('button', { type: 'button', id: 'ap-cerrar', onclick: close }, 'Ocultar'));
    const paint = (...kids) => card.replaceChildren(...kids.flat(Infinity).filter(Boolean));
    const errP = () => el('p', { class: 'err', role: 'alert', style: 'display:none' });
    const showErr = (p, m) => { p.textContent = m; p.style.display = ''; };

    function askPin() {
      const create = !dev.has_pin;
      const p1 = el('input', { id: 'ap-pin', type: 'password', inputmode: 'numeric', autocomplete: create ? 'new-password' : 'current-password', maxlength: '6' });
      const p2 = create ? el('input', { id: 'ap-pin2', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: '6' }) : null;
      const err = errP();
      const btn = el('button', { type: 'submit', class: 'p', id: 'ap-pin-ok' }, create ? 'Crear clave' : 'Entrar');
      paint(head('Aparatos'), el('form', { style: 'display:flex;flex-direction:column;gap:12px', onsubmit: async e => {
        e.preventDefault(); err.style.display = 'none';
        if (create) {
          if (!/^\d{4,6}$/.test(p1.value)) return showErr(err, 'La clave de dueño tiene que tener de 4 a 6 números.');
          if (p1.value !== p2.value) return showErr(err, 'Las dos claves no coinciden.');
          btn.disabled = true; const r = await rpc('sec_owner_setpin', { p_user: ownerName(), p_pin: p1.value }); btn.disabled = false;
          if (r.error) return showErr(err, r.error);
          dev.has_pin = true;
        }
        ownerPin = p1.value; ownerPinAt = Date.now(); load();
      } },
        el('p', { class: 'm' }, create ? 'Creá tu clave de dueño (de 4 a 6 números). La vas a usar para aprobar aparatos y ver el registro. No se la des a nadie.' : 'Poné tu clave de dueño.'),
        el('label', { for: 'ap-pin' }, 'Clave de dueño', p1), p2 ? el('label', { for: 'ap-pin2' }, 'Repetila', p2) : null, err, btn));
      setTimeout(() => { try { p1.focus(); } catch (x) { /* nada */ } }, 50);
    }
    async function load() {
      paint(head('Aparatos'), el('p', { class: 'm' }, 'Cargando…'));
      const r = await rpc('sec_panel', { p_user: ownerName(), p_pin: ownerPin });
      if (r.error) { ownerPin = null; if (r.error === 'sin clave') { dev.has_pin = false; } askPin(); const p = card.querySelector('.err'); if (p && r.error !== 'sin clave') showErr(p, r.error); return; }
      ownerPinAt = Date.now(); main(r);
      try { await hello(ownerName(), 'control'); } catch (e) { /* nada */ }
    }
    async function act(id, action, label, unit, count) {
      const body = { p_user: ownerName(), p_pin: ownerPin, p_device: id, p_action: action, p_label: label || null };
      if (unit) { body.p_unit = unit; body.p_count = unit === 'siempre' ? null : Number(count); }
      const r = await rpc('sec_decide', body);
      if (r.error) { alertBox(r.error); return; }
      load();
    }
    function alertBox(m) { const p = card.querySelector('#ap-msg'); if (p) { p.textContent = m; p.style.display = ''; } }
    // Elegir por cuánto tiempo vale la aprobación: Días (1 a 31), Semanas (1 a 3), Meses (1 a 12) o Siempre.
    const UL = () => root.CadeloUsuarios;
    function plazoPicker(idp, st, errEl) {
      const wrap = el('div', { class: 'ap-plazo', style: 'display:flex;flex-direction:column;gap:8px' });
      const draw = () => {
        const P = UL() ? UL().PLAZOS : {};
        const prev = el('p', { class: 'm ap-vence', id: idp + '-vence' });
        const upd = () => {
          if (errEl) errEl.style.display = 'none';
          if (!st.unit) { prev.textContent = ''; return; }
          const r = UL() ? UL().plazo(st.unit, st.unit === 'siempre' ? null : st.count) : { ok: false, error: '' };
          prev.textContent = r.ok ? UL().venceTxt(r.until) + (r.until ? ' (' + r.text + ' desde ahora)' : ': queda hasta que lo saques') : (st.count === '' ? '' : r.error);
          prev.style.color = r.ok || st.count === '' ? '' : 'var(--nb-bad)';
        };
        const cant = st.unit && st.unit !== 'siempre' ? el('input', { id: idp + '-cant', class: 'ap-cant', type: 'text', inputmode: 'numeric', maxlength: '2', autocomplete: 'off', value: st.count, placeholder: '1 a ' + P[st.unit].max,
          oninput: e => { st.count = e.target.value.replace(/\D/g, ''); if (e.target.value !== st.count) e.target.value = st.count; upd(); } }) : null;
        wrap.replaceChildren(
          el('span', { style: 'font-weight:600' }, '¿Por cuánto tiempo?'),
          el('div', { class: 'row' }, Object.entries(P).map(([k, v]) => el('button', { type: 'button', class: 'ap-chip', id: idp + '-' + k, 'aria-pressed': String(st.unit === k),
            onclick: () => { st.unit = k; if (k === 'siempre') st.count = ''; draw(); const c = document.getElementById(idp + '-cant'); if (c) c.focus(); } }, v.label))),
          cant ? el('label', { for: idp + '-cant' }, '¿Cuántos ' + P[st.unit].many + '?', cant) : null,
          prev);
        upd();
      };
      draw();
      return wrap;
    }
    const checkPlazo = st => { if (!UL()) return { ok: true }; return UL().plazo(st.unit, st.unit === 'siempre' ? null : st.count); };
    function plazoScreen(d, action) {
      const st = { unit: null, count: '' };
      const err = errP();
      const title = action === 'aprobar' ? 'Aprobar aparato' : 'Cambiar plazo';
      paint(head(title, () => main(last)),
        el('p', null, el('strong', null, d.label || describe(d.ua, d.kind))),
        el('p', { class: 'm' }, action === 'aprobar' ? 'Se cuenta desde ahora.' : (d.expires_at ? 'Hoy: ' + UL().venceTxt(d.expires_at) + '. ' : 'Hoy: sin vencimiento. ') + 'El plazo nuevo se cuenta desde ahora.'),
        plazoPicker('ap-pz', st, err), err,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'ap-pz-guardar', onclick: () => {
          const c = checkPlazo(st); if (!c.ok) return showErr(err, c.error);
          act(d.id, action, null, st.unit, st.count);
        } }, action === 'aprobar' ? 'Aprobar' : 'Guardar plazo')));
    }
    const open = {};
    function toggle(key, label, n, body) {
      const btn = el('button', { type: 'button', id: 'ap-ver-' + key, onclick: () => { open[key] = !open[key]; main(last); } }, open[key] ? 'Ocultar' : 'Ver (' + n + ')');
      return [el('div', { class: 'row', style: 'justify-content:space-between' }, el('h3', null, label + ' (' + n + ')'), n ? btn : null), open[key] && n ? body() : null];
    }
    let last = null; const pz = {};
    function main(r) {
      last = r;
      const ds = r.devices || [];
      const name = d => d.label || describe(d.ua, d.kind);
      const pend = ds.filter(d => d.status === 'pendiente').sort((a, b) => (b.last_seen || '').localeCompare(a.last_seen || ''));
      const ok = ds.filter(d => d.status === 'aprobado').sort((a, b) => (a.expires_at ? 0 : 1) - (b.expires_at ? 0 : 1) || String(a.expires_at || '').localeCompare(String(b.expires_at || '')));
      const soon = ok.filter(d => UL() && UL().vencePronto(d.expires_at));
      const rej = ds.filter(d => d.status === 'rechazado');
      const byId = Object.fromEntries(ds.map(d => [d.id, d]));
      const msg = el('p', { class: 'err', id: 'ap-msg', role: 'alert', style: 'display:none' });
      const pendItem = d => {
        const inp = el('input', { id: 'ap-nombre-' + d.id, type: 'text', value: d.label || ((d.kind === 'celular' ? 'Celu de ' : 'Compu de ') + (d.last_user || d.first_user || '')), 'aria-label': 'Nombre del aparato' });
        const st = pz[d.id] || (pz[d.id] = { unit: null, count: '' });
        const err = errP();
        return el('div', { class: 'ap-item pend', 'data-id': d.id },
          el('strong', null, describe(d.ua, d.kind)),
          el('div', { class: 'm' }, 'Usuario: ' + (d.last_user || '—') + ' · Pidió entrar: ' + fmt(d.last_seen) + ' · Internet: ' + (d.last_ip || '—')),
          d.expires_at ? el('div', { class: 'm' }, 'Estaba aprobado: ' + (d.label || '') + '. Su aprobación venció el ' + fmt(d.expires_at) + '.') : null,
          el('label', null, 'Nombre para reconocerlo', inp),
          plazoPicker('ap-pz-' + d.id, st, err), err,
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'ap-aprobar-' + d.id, onclick: () => { const c = checkPlazo(st); if (!c.ok) return showErr(err, c.error); act(d.id, 'aprobar', inp.value, st.unit, st.count); } }, 'Aprobar'),
            el('button', { type: 'button', class: 'bad', id: 'ap-rechazar-' + d.id, onclick: () => act(d.id, 'rechazar') }, 'Rechazar')));
      };
      const okItem = d => el('div', { class: 'ap-item', 'data-id': d.id },
        el('div', { class: 'row', style: 'justify-content:space-between' }, el('strong', null, name(d) + (d.id === r.me ? ' (este aparato)' : '')), el('span', { class: 'm' }, describe(d.ua, d.kind))),
        el('div', { class: 'm' }, 'Último uso: ' + fmt(d.last_seen) + ' · Último usuario: ' + (d.last_user || '—') + ' · Entradas: ' + d.entries + ' · Cambios cargados: ' + d.changes + (d.decided_by ? ' · Aprobó: ' + d.decided_by : '')),
        el('div', { class: UL() && UL().vencePronto(d.expires_at) ? 'ap-pronto' : 'm ap-vence', id: 'ap-vence-' + d.id }, (UL() ? UL().venceTxt(d.expires_at) : '') + (UL() && UL().vencePronto(d.expires_at) ? ' · vence pronto' : '')),
        el('div', { class: 'row' },
          el('button', { type: 'button', id: 'ap-que-' + d.id, onclick: () => changes(d) }, 'Qué cargó'),
          el('button', { type: 'button', id: 'ap-plazo-' + d.id, onclick: () => plazoScreen(d, 'plazo') }, 'Cambiar plazo'),
          el('button', { type: 'button', id: 'ap-renombrar-' + d.id, onclick: () => rename(d) }, 'Cambiar nombre'),
          d.id === r.me ? null : el('button', { type: 'button', class: 'bad', id: 'ap-sacar-' + d.id, onclick: async () => { if (await ask('¿Sacar «' + name(d) + '»?', 'Se le cierra la sesión y no puede volver a entrar hasta que lo aprueben de nuevo.', 'Sí, sacarlo', 'No')) act(d.id, 'sacar'); } }, 'Sacar')));
      const rejItem = d => el('div', { class: 'ap-item', 'data-id': d.id },
        el('strong', null, name(d)), el('div', { class: 'm' }, describe(d.ua, d.kind) + ' · Último intento: ' + fmt(d.last_seen) + ' · Usuario: ' + (d.last_user || '—') + ' · Internet: ' + (d.last_ip || '—')),
        el('div', { class: 'row' }, el('button', { type: 'button', id: 'ap-reaprobar-' + d.id, onclick: () => plazoScreen(d, 'aprobar') }, 'Aprobar')));
      const log = () => el('table', { class: 'ap-log', id: 'ap-registro' }, el('thead', null, el('tr', null, ['Cuándo', 'Aparato', 'Usuario', 'Qué pasó', 'Internet'].map(t => el('th', null, t)))),
        el('tbody', null, (r.log || []).map(l => el('tr', null, el('td', null, fmt(l.at)), el('td', null, l.device && byId[l.device] ? name(byId[l.device]) : '—'), el('td', null, l.user || '—'), el('td', null, l.event + (l.detail ? ' (' + l.detail + ')' : '')), el('td', null, l.ip || '—')))));
      paint(head('Aparatos'), msg,
        el('p', { class: 'm' }, 'Solo entran a la cuenta los aparatos aprobados. Esta pantalla la ven únicamente los dueños.'),
        el('h3', null, pend.length ? 'Piden entrar (' + pend.length + ')' : 'Nadie está pidiendo entrar'),
        pend.map(pendItem),
        soon.length ? el('p', { class: 'ap-pronto', id: 'ap-pronto' }, soon.length === 1 ? '1 aparato vence en los próximos 3 días: ' + name(soon[0]) + '. Tocá «Ver» en Aprobados para cambiarle el plazo.' : soon.length + ' aparatos vencen en los próximos 3 días. Tocá «Ver» en Aprobados para cambiarles el plazo.') : null,
        toggle('ok', 'Aprobados', ok.length, () => ok.map(okItem)),
        toggle('rej', 'Rechazados', rej.length, () => rej.map(rejItem)),
        toggle('log', 'Registro', (r.log || []).length, log),
        el('div', { class: 'row' }, el('button', { type: 'button', id: 'ap-actualizar', onclick: load }, 'Actualizar'), el('button', { type: 'button', id: 'ap-cambiar-clave', onclick: changePin }, 'Cambiar mi clave de dueño')));
    }
    function rename(d) {
      const inp = el('input', { id: 'ap-nuevo-nombre', type: 'text', value: d.label || '', maxlength: '40' });
      paint(head('Cambiar nombre', () => main(last)), el('p', { class: 'm' }, describe(d.ua, d.kind)), el('label', { for: 'ap-nuevo-nombre' }, 'Nombre', inp),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'ap-guardar-nombre', onclick: () => act(d.id, 'nombrar', inp.value) }, 'Guardar')));
    }
    async function changes(d) {
      paint(head('Qué cargó', () => main(last)), el('p', { class: 'm' }, 'Cargando…'));
      const r = await rpc('sec_device_changes', { p_user: ownerName(), p_pin: ownerPin, p_device: d.id });
      if (r.error) { paint(head('Qué cargó', () => main(last)), el('p', { class: 'err' }, r.error)); return; }
      const items = r.items || [];
      const money = v => v == null || v === '' || isNaN(+v) ? '' : '$ ' + Math.round(+v).toLocaleString('es-AR');
      paint(head('Qué cargó', () => main(last)),
        el('p', { class: 'm' }, (d.label || describe(d.ua, d.kind)) + ': lo último que se guardó desde este aparato (hasta 100). Total de cambios cargados: ' + d.changes + '.'),
        items.length ? el('table', { id: 'ap-cambios' }, el('thead', null, el('tr', null, ['Cuándo', 'Qué', 'Detalle', 'Usuario'].map(t => el('th', null, t)))),
          el('tbody', null, items.map(x => el('tr', null, el('td', null, fmt(x.at)), el('td', null, (COLL[x.coll] || x.coll) + (x.deleted ? ' (borrado)' : '')),
            el('td', null, [x.what, x.client, money(x.total || x.amount)].filter(Boolean).join(' · ') || '—'), el('td', null, x.by || '—'))))) : el('p', null, 'Todavía no cargó nada.'));
    }
    function changePin() {
      const a = el('input', { id: 'ap-pin-viejo', type: 'password', inputmode: 'numeric', maxlength: '6' });
      const b = el('input', { id: 'ap-pin-nuevo', type: 'password', inputmode: 'numeric', maxlength: '6' });
      const c = el('input', { id: 'ap-pin-nuevo2', type: 'password', inputmode: 'numeric', maxlength: '6' });
      const err = errP();
      paint(head('Cambiar mi clave de dueño', () => main(last)),
        el('label', { for: 'ap-pin-viejo' }, 'Clave actual', a), el('label', { for: 'ap-pin-nuevo' }, 'Clave nueva (4 a 6 números)', b), el('label', { for: 'ap-pin-nuevo2' }, 'Repetí la nueva', c), err,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'p', id: 'ap-pin-guardar', onclick: async () => {
          if (!/^\d{4,6}$/.test(b.value)) return showErr(err, 'La clave de dueño tiene que tener de 4 a 6 números.');
          if (b.value !== c.value) return showErr(err, 'Las dos claves nuevas no coinciden.');
          const r = await rpc('sec_owner_changepin', { p_user: ownerName(), p_pin: a.value, p_new: b.value });
          if (r.error) return showErr(err, r.error);
          ownerPin = b.value; ownerPinAt = Date.now(); load();
        } }, 'Guardar')));
    }
    if (pinFresh()) load(); else askPin();
  }

  /* ---------- Usuarios de la cuenta ---------- */
  const ukey = n => (root.CadeloUsuarios ? root.CadeloUsuarios.key(n) : String(n || '').toLowerCase().replace(/\s+/g, ''));
  const newId = () => 'usr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // Después de entrar con mail y clave: ¿existe ese usuario en la cuenta? Si la cuenta no tiene ninguno, el primero queda como dueño.
  async function pickUser(name) {
    const n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n || !ukey(n)) return 'Escribí tu usuario.';
    const r = await call('/rest/v1/app_records?select=data&coll=eq.users&deleted=eq.false');
    if (!r.ok) throw new NetError('lectura');
    const act = (r.body || []).map(x => x.data).filter(u => u && u.active !== false);
    if (!act.length) { write(K('user'), { id: newId(), name: n, role: 'dueno', create: true }); return null; }
    const u = act.find(x => ukey(x.name) === ukey(n));
    if (!u) return 'No hay un usuario «' + n + '» en esta cuenta. Pedile al dueño que lo cree en Configuración → Usuarios.';
    write(K('user'), { id: u.id, name: u.name, role: u.role });
    return null;
  }
  // Sin internet: el usuario se busca en los datos que ya tiene este aparato.
  function pickUserLocal(name) {
    const n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n || !ukey(n)) return 'Escribí tu usuario.';
    const st = readJSON(cfg.storeKey, {}) || {};
    const u = (Array.isArray(st.users) ? st.users : []).find(x => x && x.active !== false && ukey(x.name) === ukey(n));
    if (!u) return 'No hay un usuario «' + n + '» en esta cuenta. Pedile al dueño que lo cree en Configuración → Usuarios.';
    write(K('user'), { id: u.id, name: u.name, role: u.role });
    return null;
  }
  // Guarda una huella de la clave (no la clave) para poder entrar sin internet.
  async function hashKey(mail, pass, salt) {
    try {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + mail + '|' + pass));
      return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
    } catch (e) { return null; }
  }
  async function saveLock(mail, pass) {
    const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const h = await hashKey(mail, pass, salt);
    if (h) write(K('lock'), { mail, salt, h });
  }
  // Al abrir: confirma el usuario contra los datos (si lo dieron de baja, no entra).
  function ensureUser() {
    const u = read(K('user'), null);
    if (!u) return 'Ahora cada persona entra con su usuario.';
    const st = readJSON(cfg.storeKey, {}) || {};
    const users = Array.isArray(st.users) ? st.users : [];
    const act = users.filter(x => x && x.active !== false);
    if (u.create) {
      if (!act.length) {
        const rec = { id: u.id, name: u.name, role: 'dueno', active: true, createdAt: new Date().toISOString().slice(0, 10) };
        st.users = [...users, rec];
        try { localStorage.setItem(cfg.storeKey, JSON.stringify(st)); } catch (e) { /* nada */ }
        write(K('user'), { id: rec.id, name: rec.name, role: rec.role }); return null;
      }
      const m = act.find(x => ukey(x.name) === ukey(u.name));
      if (!m) { write(K('user'), null); return 'No hay un usuario «' + u.name + '» en esta cuenta.'; }
      write(K('user'), { id: m.id, name: m.name, role: m.role }); return null;
    }
    const rec = users.find(x => x && x.id === u.id);
    if (!rec || rec.active === false) { write(K('user'), null); return rec ? 'Tu usuario fue dado de baja. Pedile al dueño que lo vuelva a habilitar.' : 'Ahora cada persona entra con su usuario.'; }
    if (rec.name !== u.name || rec.role !== u.role) write(K('user'), { id: rec.id, name: rec.name, role: rec.role });
    return null;
  }
  // A los minutos elegidos en Configuración → Usuarios (15 si no se eligió), sin usar o al volver a la app,
  // pide de nuevo la clave y el usuario. Celular y computadora pueden tener tiempos distintos.
  function idleMinutes() {
    const kind = (window.matchMedia && matchMedia('(pointer: coarse)').matches) ? 'celu' : 'compu';
    const st = readJSON(cfg.storeKey, null);
    const v = st && st.security && st.security.lock && st.security.lock[kind];
    return Number.isInteger(v) && v >= 1 && v <= 480 ? v : 15;
  }
  function idleLock() {
    const IDLE = idleMinutes() * 60 * 1000;
    let last = Date.now(), locked = false;
    const touch = () => { if (!locked) last = Date.now(); };
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, touch, { passive: true, capture: true });
    async function lockNow() {
      if (locked || document.getElementById('nube-login')) return;
      locked = true;
      const before = (read(K('user'), null) || {}).id;
      await new Promise(res => showLogin(null, { unlock: res }));
      const um = ensureUser(); if (um) { showLogin(um); return; }
      if ((read(K('user'), null) || {}).id !== before) {
        // Entró otra persona: se vuelve a armar la pantalla a su nombre.
        try { sessionStorage.setItem('nube.recien', '1'); } catch (e) { /* nada */ }
        location.reload(); return;
      }
      const app = document.getElementById('app'); if (app) app.style.display = '';
      const pl = document.getElementById('nube-pill'); if (pl) pl.style.display = '';
      locked = false; last = Date.now();
    }
    setInterval(() => { if (Date.now() - last > IDLE) lockNow(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - last > IDLE) lockNow(); });
  }
  const currentUser = () => (cfg && cfg.users ? read(K('user'), null) : null);
  async function switchUser() {
    try { await syncNow(); } catch (e) { /* sigue */ }
    showLogin(null, { switching: true });
  }
  function ask(title, text, yes, no) {
    return new Promise(res => {
      const box = el('div', { id: 'nube-login', class: INST() ? 'look-cadelo' : null }, INST() ? [el('div', { class: 'nb-band-l' }), el('div', { class: 'nb-band-b' })] : null, el('form', { onsubmit: e => e.preventDefault() }, el('h1', { style: 'font-size:22px' }, title), el('p', null, text),
        el('button', { type: 'button', class: 'p', id: 'nube-si', onclick: () => { box.remove(); res(true); } }, yes),
        el('button', { type: 'button', id: 'nube-no', onclick: () => { box.remove(); res(false); } }, no)));
      document.body.append(box);
    });
  }
  async function signOut() {
    if (cfg.records && meta && meta.mode === 'rec') {
      await syncNow();
      if (SY.pending(ctxNow(), conflictKeys()).length && !(await ask('Hay cambios sin subir', 'Hay cambios que todavía no llegaron a la nube. Si salís ahora, se pierden.', 'Salir igual', 'Quedarme'))) return;
      try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { /* nada */ }
      write(K('session'), null); write(K('meta'), null); write(K('user'), null); write(K('lock'), null);
      try { localStorage.removeItem(cfg.storeKey); localStorage.removeItem(K('base')); } catch (e) { /* nada */ }
      location.reload(); return;
    }
    if (meta && meta.dirty) {
      try { await push(false); } catch (e) { /* nada */ }
      if (meta.dirty && !(await ask('Hay cambios sin subir', 'No hay conexión y hay cambios que todavía no llegaron a la nube. Si salís ahora, se pierden.', 'Salir igual', 'Quedarme'))) return;
    }
    try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { /* nada */ }
    write(K('session'), null); write(K('meta'), null);
    try { localStorage.removeItem(cfg.storeKey); } catch (e) { /* nada */ }
    location.reload();
  }

  /* ---------- Acceso directo (instalar en la pantalla de inicio) ---------- */
  let promptInstalar = null;
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptInstalar = e; if (document.getElementById('nube-instalar')) showInstall(true); });
    window.addEventListener('appinstalled', () => { promptInstalar = null; const c = document.getElementById('nube-instalar'); if (c) c.remove(); });
  }
  const instalada = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const esIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function showInstall(force) {
    const old = document.getElementById('nube-instalar'); if (old) old.remove();
    if (instalada() || !sess) return;
    if (!force && read(K('acceso'), null)) return;
    const name = cfg.title;
    const cerrar = () => { write(K('acceso'), 1); box.remove(); };
    let cuerpo, acciones;
    if (promptInstalar) {
      cuerpo = el('div', { class: 'm' }, 'Queda un ícono en tu pantalla de inicio y se abre con un toque, como una app.');
      acciones = el('button', { type: 'button', class: 'p', id: 'nube-instalar-si', onclick: async () => {
        const pr = promptInstalar; promptInstalar = null;
        try { pr.prompt(); const r = await pr.userChoice; if (r && r.outcome === 'accepted') { write(K('acceso'), 1); box.remove(); return; } } catch (e) { /* nada */ }
        showInstall(true);
      } }, 'Agregar');
    } else if (esIphone()) {
      cuerpo = el('ol', null, el('li', null, 'Abrí esta página en Safari.'), el('li', null, 'Tocá el botón Compartir (el cuadrado con la flecha para arriba).'), el('li', null, 'Elegí «Agregar a inicio» y después «Agregar».'));
    } else {
      cuerpo = el('ol', null, el('li', null, 'Abrí el menú del navegador (los tres puntos ⋮ o el botón Compartir).'), el('li', null, 'Elegí «Instalar app» o «Agregar a la pantalla de inicio».'));
    }
    const box = el('div', { id: 'nube-instalar', role: 'dialog', 'aria-label': 'Acceso directo' },
      el('strong', null, 'Poné ' + name + ' en tu pantalla de inicio'), cuerpo,
      el('div', { class: 'row' }, acciones || null, el('button', { type: 'button', id: 'nube-instalar-no', onclick: cerrar }, 'Ocultar')));
    document.body.append(box);
  }
  function registerSW() {
    if (!('serviceWorker' in navigator) || (location.protocol !== 'https:' && location.hostname !== 'localhost')) return;
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin acceso directo sin conexión */ });
  }

  /* ---------- Arranque ---------- */
  async function start(options) {
    cfg = options; css(); registerSW(); if (INST()) document.documentElement.classList.add('nb-inst');
    const intro = INST() && !sessionStorage.getItem('nube.intro') ? splash() : Promise.resolve();
    try { sessionStorage.setItem('nube.intro', '1'); } catch (e) { /* nada */ }
    sess = read(K('session'), null);
    if (!sess) { await intro; showLogin(); return; }
    let online = true;
    try { if (!(await fresh())) { await intro; showLogin('Tu sesión venció: volvé a entrar.'); return; } } catch (e) { online = false; }
    if (cfg.devices) {
      let d = null;
      if (online) { try { d = await hello((read(K('user'), null) || {}).name, 'control'); } catch (e) { /* sin señal: se usa lo último que se supo */ } }
      const cached = read(K('aparato'), null);
      if (d ? devBlocked(d) : devBlocked(cached)) {
        await intro;
        const wu = (read(K('user'), null) || {}).name || read(K('espera'), null);
        showWait(d || { control: true, status: cached.status }, wu, async () => {
          if (!read(K('user'), null) && wu) {
            let um; try { um = await pickUser(wu); } catch (x) { um = 'No hay conexión. Revisá internet y probá de nuevo.'; }
            if (um) { showLogin(um); return; }
            write(K('espera'), null);
            try { sessionStorage.setItem('nube.recien', '1'); } catch (x) { /* nada */ }
          }
          location.reload();
        });
        return;
      }
    }
    if (cfg.records) {
      if (!(await startRecords(intro))) return;
      if (online) { try { await syncNow(); } catch (e) { /* sigue sin conexión */ } } else status = 'offline';
      if (!online) status = 'offline';
      if (cfg.users) {
        const um = ensureUser();
        if (um) { await intro; showLogin(um); return; }
        if (SY.pending(ctxNow(), conflictKeys()).length) schedule(300);
        // Cada vez que se abre: clave del negocio y usuario (el aparato lo pueden usar varias personas).
        await intro;
        let recien = false; try { recien = !!sessionStorage.getItem('nube.recien'); sessionStorage.removeItem('nube.recien'); } catch (e) { /* nada */ }
        if (!recien) await new Promise(res => showLogin(null, { unlock: res }));
        const um2 = ensureUser(); if (um2) { showLogin(um2); return; }
        const pl = document.getElementById('nube-pill'); if (pl) pl.style.display = '';
      }
      await intro;
      const app = document.getElementById('app'); if (app) app.style.display = '';
      cfg.onReady();
      paintPill();
      setTimeout(() => showInstall(false), 2500);
      window.addEventListener('online', () => schedule(300));
      // Cada 10 segundos (con la app a la vista) trae lo que cargaron los demás.
      pollTimer = setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 10000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(100); });
      window.addEventListener('pagehide', () => { if (SY.pending(ctxNow(), conflictKeys()).length) syncNow(); });
      if (cfg.users) idleLock();
      if (cfg.devices) watchDevice();
      return;
    }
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
        await intro;
        const up = await ask('¿Subir los datos de este navegador?', 'Tu cuenta todavía está vacía y este navegador tiene datos cargados.', 'Sí, subirlos a mi cuenta', 'No, empezar de cero');
        if (!up) localStorage.removeItem(cfg.storeKey);
        meta.dirty = up;
      } else if (rm == null && meta.version != null) { meta.version = null; meta.dirty = !!localStorage.getItem(cfg.storeKey); }
      meta.firstTime = false; saveMeta();
    }
    status = conflict ? 'conflict' : !online ? 'offline' : meta.dirty ? 'saving' : 'ok';
    await intro;
    const app = document.getElementById('app'); if (app) app.style.display = '';
    cfg.onReady();
    paintPill();
    setTimeout(() => showInstall(false), 2500);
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
    if (cfg.records) { if (status !== 'offline' && status !== 'conflict') setStatus('saving'); schedule(800); return; }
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
  async function rest(p, opts = {}) { try { await fresh(); } catch (e) { /* sin señal */ } return call('/rest/v1/' + p, opts); }
  root.Nube = { start, rest, email: () => (sess && sess.email) || null, changed, downloads, showInstall, pending: pendingRec, isOnline: () => navigator.onLine !== false && status !== 'offline', user: currentUser, switchUser,
    aparatos: { info: () => (dev && dev.owner ? { pending: dev.pending || 0, expiring: dev.expiring || 0, control: !!dev.control } : null), open: () => openAparatos() } };
})(typeof self !== 'undefined' ? self : this);
