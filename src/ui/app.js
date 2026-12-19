/* Cadelo — pantallas. Toda la lógica de cálculo vive en CadeloCore (src/logic). */
(function () {
  'use strict';
  const C = window.CadeloCore;
  const K = window.CadeloClients;
  const T = window.CadeloTabular;
  const R = window.CadeloRemitos;
  const X = window.CadeloCaja;
  const D = window.CadeloDeposito;
  const F = window.CadeloFiscal;
  const P = window.CadeloReportes;
  const G = window.CadeloCargas;
  const PV = window.CadeloProveedores;
  const S = window.CadeloStock;
  const CP = window.CadeloCompras;
  const TR = window.CadeloTrabajos;
  const W = window.CadeloSueldos;
  const V = window.CadeloDevoluciones;
  const PL = window.CadeloPlanillas;
  const Q = window.CadeloControl;
  const U = window.CadeloUsuarios;
  let shCancelWhy = '';
  const STORE_KEY = 'cadelo.state.v1';
  // Qué versión es: la de datos reales (armada con --edition) o la de prueba.
  const EDITION = window.CADELO_EDITION || { name: 'Cadelo de prueba', real: false };
  const root = document.getElementById('app');
  try { document.documentElement.lang = 'es-AR'; } catch (e) { /* nada */ }

  /* ---------- Estado y guardado ---------- */
  let state = load();
  try { state = window.CadeloClients.ensureCodes(state); state = window.CadeloProveedores.ensureSuppliers(state); } catch (e) { /* nada */ }
  // Uniones de clientes hechas antes: pasar a la que quedó lo que había quedado suelto.
  try { const fix = window.CadeloRemitos.repairMerged(state); if (fix.moved) { state = fix.state; localStorage.setItem(STORE_KEY, C.serialize(state)); } } catch (e) { /* nada */ }
  // Arreglos de datos que vienen con una versión armada (por ejemplo, unir clientes repetidas): se aplican una sola vez.
  try {
    for (const p of window.CADELO_PATCHES || []) {
      if ((state.appliedPatches || []).includes(p.id)) continue;
      if (p.merges) state = window.CadeloRemitos.mergePairs(state, p.merges).state;
      state = { ...state, appliedPatches: [...(state.appliedPatches || []), p.id] };
      localStorage.setItem(STORE_KEY, C.serialize(state));
    }
  } catch (e) { /* nada */ }
  // Clientes que deben y tienen saldo a favor a la vez (de antes de esta regla): se descuenta solo.
  try { const st = window.CadeloCaja.settleCredits(state, C.isoDate(new Date())); if (st.settled.length) { state = st.state; localStorage.setItem(STORE_KEY, C.serialize(state)); } } catch (e) { /* nada */ }
  // Usuario que está trabajando (versión en la nube): firma lo que se carga.
  const curUser = () => (window.Nube && typeof window.Nube.user === 'function' ? window.Nube.user() : null);
  let lastSaved = state;
  let storageOk = true;
  // Espacio que ocupa lo guardado en este navegador (el navegador da unos 5 millones de caracteres por página).
  const STORE_LIMIT = 5000000;
  let storedChars = 0;
  try { storedChars = (localStorage.getItem(STORE_KEY) || '').length; } catch (e) { /* nada */ }
  const storagePct = () => Math.min(100, Math.round(storedChars / STORE_LIMIT * 100));
  const mb = n => (n / 1000000).toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  let downloads = null;
  let flash = null; // { kind, text } mensaje de error del paso
  let confirming = null;
  let pendingAcctType = 'banco';

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) { const r = C.parseBackup(raw); if (r.ok) return r.state; }
    } catch (e) { /* sin almacenamiento */ }
    // Versión armada con datos iniciales (por ejemplo, la de un negocio ya cargado): se usan solo si este navegador todavía no tiene nada.
    if (window.CADELO_SEED) { const r = C.parseBackup(JSON.stringify(window.CADELO_SEED)); if (r.ok) { try { localStorage.setItem(STORE_KEY, C.serialize(r.state)); } catch (e) { /* nada */ } return r.state; } }
    return C.emptyState();
  }
  function save() {
    if (lastSaved && blockedChange(lastSaved, state)) {
      // Se queda con lo de antes (salvo lo de la pantalla: filtros, lo último buscado).
      const keep = {}; for (const k of SOFT_KEYS) if (k in state) keep[k] = state[k];
      state = { ...lastSaved, ...keep };
      setTimeout(() => toast('Con tu permiso, esta parte solo la podés ver'), 0);
    }
    state = settle(state);
    const me = curUser(); if (me && U) state = U.stamp(lastSaved, state, me.name);
    lastSaved = state;
    const txt = C.serialize(state);
    try { localStorage.setItem(STORE_KEY, txt); storageOk = true; storedChars = txt.length; }
    catch (e) { storageOk = false; }
    if (storageOk && window.Nube) window.Nube.changed();
  }
  // Nube «cosa por cosa»: llegó algo de otro aparato (o la nube confirmó un número). Se toma al instante;
  // la pantalla se redibuja cuando la persona no está escribiendo.
  let remotePaintT = null;
  function remotePaint() {
    clearTimeout(remotePaintT);
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { remotePaintT = setTimeout(remotePaint, 1500); return; }
    render();
  }
  window.CadeloRemoto = changed => { if (changed) { state = load(); lastSaved = state; } remotePaint(); };
  // Aparatos: cuando cambia cuántos piden entrar (solo lo ven los dueños).
  window.CadeloAparatos = () => { if (state && state.setupDone) remotePaint(); };
  // Remito hecho acá que todavía no tiene el número confirmado por la nube.
  const numPending = r => !!(r && r.source === 'propio' && window.Nube && typeof window.Nube.pending === 'function' && window.Nube.pending('remitos', r.id));
  // Número de remito que reservó la carga (va en la bolsa). Provisorio hasta que la nube lo confirma.
  const cargaPending = cg => !!(cg && window.Nube && typeof window.Nube.pending === 'function' && window.Nube.pending('cargas', cg.id));
  const cargaNum = cg => cg && cg.number ? cg.number + (cargaPending(cg) ? ' (provisorio)' : '') : 'Se numera al guardar la carga';
  const pendingMsg = () => (window.Nube && window.Nube.isOnline && !window.Nube.isOnline() ? 'Sin internet: el número se confirma cuando vuelva la conexión.' : 'La nube está dando el número: un segundo.');
  // Regla: nunca deuda y saldo a favor juntos; si pasa, se descuenta solo.
  function settle(s) { const r = X.settleCredits(s, today()); return r.settled.length ? r.state : s; }
  function set(next) { state = next; save(); render(); }
  /* ---------- Permisos (etapa 3): qué ve y qué cambia cada usuario ---------- */
  const SOFT_KEYS = ['ui', 'recentClients', 'appliedPatches', 'setupStep'];
  function myPerms() { const me = curUser(); return me && U ? U.permsOf(state, me.id) : null; }
  // ¿Puede ver (o modificar) esa área? Sin usuarios (versión de prueba), todo.
  function canArea(area, level = 'ver') { const p = myPerms(); return !p || U.can(p, area, level); }
  const canRoute = (route, level = 'ver') => canArea(U ? U.routeArea(route) : null, level);
  // En una parte que solo puede ver, no se guarda ningún cambio (lo que el cálculo hace solo, como el stock de un remito, sí).
  function blockedChange(prev, next) {
    if (!prev || prev === next || canRoute(currentRoute(), 'mod')) return false;
    return Object.keys({ ...prev, ...next }).some(k => !SOFT_KEYS.includes(k) && prev[k] !== next[k]);
  }
  // Botones que cargan, cambian o borran: en «Ve» no aparecen.
  const RO_HIDE = /^(\+|nuev|import|guard|agreg|aplic|borr|abrir la|devoluci|cargar|generar|mandar|registr|cerrar|reabr|armar|anul|correg|dar de baja|asent|marc|confirm|crear|cobrar|gasto u otro|arqueo|conteo|rendir|liquid|elimin|quitar|editar|cambiar|unir|recib|entreg|prepar|controlar|despach|asign|usar|sí,|restaur|subir|sacar|sumar|pasar|duplic|termin|aprob|rechaz|enviar|reponer|ajust|actualiz|deshac|volver a abrir|empez|ya lo|modific)/i;
  function applyReadOnly(body) {
    if (!body || !body.querySelectorAll) return body;
    body.querySelectorAll('button, a.btn').forEach(b => {
      const t = (b.textContent || '').trim();
      if (/^←/.test(t) || b.closest('[data-ro-keep]') || b.matches('.chip.toggle')) return; // los chips son filtros
      if (RO_HIDE.test(t)) b.style.display = 'none';
    });
    // Los campos para cargar quedan bloqueados (los buscadores y las fechas de los filtros, no).
    body.querySelectorAll('input, textarea, select').forEach(e => { if (!['search', 'date', 'month', 'checkbox', 'radio'].includes(e.type) && !/-q$|search|scan/.test(e.id || '')) e.disabled = true; });
    const band = h('div', { class: 'msg info ro-band', id: 'ro-band' }, 'Esta parte la podés ver, pero no cargar ni cambiar nada.');
    body.insertBefore(band, body.firstChild);
    return body;
  }
  function viewNoAccess() {
    return h('div', { class: 'page', id: 'no-access' }, h('h1', null, 'No tenés acceso a esta parte'),
      h('p', { class: 'muted' }, 'Si la necesitás, pedile al dueño de la cuenta que te la habilite en Configuración → Usuarios.'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#inicio' }, '← Volver al inicio')));
  }
  function apply(result) {
    if (!result.ok) { flash = { kind: 'error', text: result.error }; render(); return false; }
    flash = null; set(result.state); return true;
  }

  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then(d => { downloads = d; render(); }).catch(() => {});
  } else if (window.Nube) downloads = window.Nube.downloads;

  /* ---------- Ayudas para armar el DOM (sin innerHTML con datos) ---------- */
  function h(tag, attrs, ...kids) {
    if (tag === 'input' && attrs && attrs.type === 'date') return dateBox(attrs);
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  const t = key => C.term(key, state.business.language);

  // Casillero de fecha propio: siempre día/mes/año, sin importar el idioma del celu o la compu.
  // Por dentro la fecha se sigue guardando igual (2026-12-18); el onchange recibe ese mismo valor.
  function dateBox(attrs) {
    const { id, value, onchange, disabled, style } = attrs;
    let cur = value || '';
    const hoyIso = () => C.isoDate(new Date());
    const native = document.createElement('input');
    native.type = 'date'; native.tabIndex = -1; native.setAttribute('aria-hidden', 'true'); native.className = 'datebox-native';
    native.value = cur;
    const txt = h('input', { id, type: 'text', class: 'datebox-txt', inputmode: 'numeric', autocomplete: 'off', maxlength: '10', placeholder: 'dd/mm/aaaa', 'aria-label': attrs['aria-label'] || null, disabled: !!disabled, value: C.dmy(cur) });
    const apply = iso => {
      txt.classList.remove('bad');
      cur = iso; txt.value = C.dmy(iso); native.value = iso;
      if (onchange) onchange({ target: { value: iso, id }, currentTarget: txt });
    };
    txt.addEventListener('input', e => {
      if (e.inputType && e.inputType.startsWith('delete')) return;
      if (/^\d{2}$/.test(txt.value) || /^\d{1,2}\/\d{2}$/.test(txt.value)) txt.value += '/';
    });
    txt.addEventListener('change', () => {
      const iso = C.parseDmy(txt.value, hoyIso());
      if (iso === null) { txt.value = C.dmy(cur); txt.classList.add('bad'); toast('Esa fecha no existe. Escribila como día/mes/año, por ejemplo 18/12/2026.'); return; }
      if (iso === cur) { txt.value = C.dmy(cur); return; }
      apply(iso);
    });
    native.addEventListener('change', () => { if (native.value && native.value !== cur) apply(native.value); });
    const cal = h('button', { type: 'button', class: 'datebox-btn', id: id ? id + '-cal' : null, title: 'Elegir en el calendario', 'aria-label': 'Elegir en el calendario', disabled: !!disabled, onclick: () => {
      try { if (native.showPicker) { native.showPicker(); return; } } catch (e) { /* sigue abajo */ }
      native.focus(); native.click();
    } }, '📅');
    const hoy = disabled ? null : h('button', { type: 'button', class: 'datebox-btn', id: id ? id + '-hoy' : null, onclick: () => { const t0 = hoyIso(); if (t0 !== cur) apply(t0); } }, 'Hoy');
    return h('span', { class: 'datebox', style: style || null }, txt, cal, hoy, native);
  }
  const money = n => state.ui.hideAmounts ? h('span', { class: 'amount hidden-amount', 'aria-label': 'Monto oculto' }, '$ •••••') : h('span', { class: 'amount' }, C.formatMoney(n));

  function toast(text) {
    document.querySelectorAll('.toast').forEach(x => x.remove());
    const el = h('div', { class: 'toast', role: 'status' }, text);
    document.body.append(el);
    setTimeout(() => el.remove(), 2600);
  }

  function initials(name) {
    const w = C.cleanName(name).split(' ').filter(Boolean);
    return ((w[0] || 'C')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  }
  function logoBox(cls) {
    const b = state.business;
    return h('div', { class: cls }, b.logo ? h('img', { src: b.logo, alt: 'Logo de ' + (b.name || 'tu negocio') }) : initials(b.name || 'Cadelo'));
  }

  // Marca de cuenta de práctica: raya roja fija arriba y «PRÁCTICA» en el nombre de la pestaña.
  function practiceMark() {
    const on = !!(state.business && state.business.practice);
    try { document.body.classList.toggle('cuenta-practica', on); const t = document.title.replace(/^PRÁCTICA · /, ''); document.title = on ? 'PRÁCTICA · ' + t : t; } catch (e) { /* nada */ }
    return null;
  }

  /* ---------- Respaldo ---------- */
  async function downloadBackup() {
    if (!downloads) { toast('Esta vista no permite descargar archivos.'); return; }
    try {
      await downloads.save({ filename: C.backupFileName(state), data: C.serialize(state) });
      toast('Respaldo descargado');
    } catch (e) {
      if (e && e.code === 'declined') return;
      toast('No se pudo descargar el respaldo.');
    }
  }
  /* ---------- Respaldo automático en una carpeta de la compu (Chrome o Edge) ---------- */
  // Se elige la carpeta una vez; cada día, al abrir Cadelo, se guarda ahí un archivo que pisa al anterior.
  const bkCan = typeof window.showDirectoryPicker === 'function' && !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  let bkDir = null, bkAsk = false, bkBusy = false;
  const bkKey = () => 'cadelo.respaldo.dia.' + ((window.Nube && window.Nube.email && window.Nube.email()) || 'local');
  const bkLast = () => { try { return localStorage.getItem(bkKey()); } catch (e) { return null; } };
  function bkDb() {
    return new Promise((ok, no) => { const r = indexedDB.open('cadelo-respaldo', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  }
  async function bkGet() { try { const db = await bkDb(); return await new Promise(ok => { const q = db.transaction('kv').objectStore('kv').get('carpeta'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } }
  async function bkPut(v) { try { const db = await bkDb(); await new Promise(ok => { const t = db.transaction('kv', 'readwrite'); v ? t.objectStore('kv').put(v, 'carpeta') : t.objectStore('kv').delete('carpeta'); t.oncomplete = ok; t.onerror = ok; }); } catch (e) { /* nada */ } }
  async function bkWrite(quiet) {
    if (!bkDir || bkBusy) return false;
    bkBusy = true;
    try {
      const f = await bkDir.getFileHandle(C.autoBackupName(state), { create: true });
      const w = await f.createWritable(); await w.write(C.serialize(state)); await w.close();
      try { localStorage.setItem(bkKey(), C.isoDate(new Date())); } catch (e) { /* nada */ }
      bkAsk = false; render();
      toast(quiet ? 'Respaldo del día guardado en «' + bkDir.name + '»' : 'Respaldo guardado en «' + bkDir.name + '»');
      return true;
    } catch (e) { toast('No se pudo guardar el respaldo en la carpeta. Elegila de nuevo en Configuración → Respaldo.'); return false; }
    finally { bkBusy = false; }
  }
  async function bkPerm(ask) {
    if (!bkDir || !bkDir.queryPermission) return !!bkDir;
    let p = await bkDir.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted' && ask) p = await bkDir.requestPermission({ mode: 'readwrite' });
    return p === 'granted';
  }
  async function bkChoose() {
    try {
      const d = await window.showDirectoryPicker({ id: 'cadelo-respaldos', mode: 'readwrite', startIn: 'documents' });
      bkDir = d; await bkPut(d); await bkWrite(false);
    } catch (e) { if (!e || e.name !== 'AbortError') toast('No se pudo usar esa carpeta.'); }
  }
  async function bkForget() { bkDir = null; bkAsk = false; await bkPut(null); render(); toast('Listo: ya no se guarda el respaldo en la carpeta.'); }
  // Al abrir (y si queda abierto de un día para otro): si toca, lo guarda; si el navegador pide permiso, avisa arriba.
  async function bkCheck() {
    if (!bkCan || !state.setupDone || !bkDir || !C.autoBackupDue(bkLast())) return;
    if (await bkPerm(false)) bkWrite(true); else if (!bkAsk) { bkAsk = true; render(); }
  }
  if (bkCan) {
    bkGet().then(d => { bkDir = d; if (d) render(); setTimeout(bkCheck, window.Nube ? 8000 : 1500); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') bkCheck(); });
  }
  function bkBanner() {
    if (!bkAsk || !bkDir || !C.autoBackupDue(bkLast())) return null;
    return h('div', { class: 'savebar', id: 'bk-ask', style: 'margin-bottom:16px;max-width:980px;margin-inline:auto' },
      h('span', null, h('strong', null, 'Respaldo del día: '), 'el navegador pide permiso para guardarlo en la carpeta «' + bkDir.name + '».'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'bk-allow', onclick: async () => { if (await bkPerm(true)) bkWrite(true); else toast('Sin permiso no se puede guardar. Probá de nuevo o elegí otra carpeta.'); } }, 'Permitir'),
        h('button', { type: 'button', id: 'bk-later', onclick: () => { bkAsk = false; render(); } }, 'Hoy no')));
  }
  function bkSection() {
    if (!bkCan) return h('p', { class: 'small muted', id: 'bk-no' }, 'El respaldo automático en una carpeta funciona en la compu con Chrome o Edge. Acá el respaldo va a Descargas.');
    const last = bkLast();
    return h('div', { class: 'stack', style: 'gap:8px', id: 'bk-box' },
      h('strong', null, 'Respaldo automático en una carpeta de esta compu'),
      bkDir ? h('p', { class: 'small', style: 'margin:0' }, 'Carpeta: ', h('strong', { id: 'bk-folder' }, bkDir.name), '. Cada día, al abrir Cadelo, se guarda ahí «' + C.autoBackupName(state) + '» y pisa al anterior: siempre queda el último.', last ? h('span', { class: 'muted', id: 'bk-last' }, ' Último: ' + fmtDate(last) + '.') : null)
        : h('p', { class: 'small muted', style: 'margin:0' }, 'Elegí (o creá) una carpeta una sola vez. Cadelo guarda ahí el respaldo una vez por día, solo, y pisa al anterior.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: bkDir ? null : 'primary', id: 'bk-choose', onclick: bkChoose }, bkDir ? 'Cambiar carpeta' : 'Elegir carpeta para los respaldos'),
        bkDir ? h('button', { type: 'button', id: 'bk-now', onclick: async () => { if (await bkPerm(true)) bkWrite(false); } }, 'Guardar ahora') : null,
        bkDir ? h('button', { type: 'button', class: 'ghost', id: 'bk-forget', onclick: bkForget }, 'Dejar de usar la carpeta') : null));
  }
  function restoreInput(onDone) {
    return h('input', {
      type: 'file', accept: '.json,application/json', 'aria-label': 'Elegir archivo de respaldo',
      onchange: async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const r = C.parseBackup(await f.text());
        if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
        flash = null; set(PV.ensureSuppliers(K.ensureCodes(r.state))); toast('Respaldo restaurado'); if (onDone) onDone();
      },
    });
  }

  /* ---------- Logo ---------- */
  function pickLogo(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { flash = { kind: 'error', text: 'El logo tiene que ser una imagen (PNG, JPG…).' }; render(); return; }
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => {
      const max = 256, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      set({ ...state, business: { ...state.business, logo: c.toDataURL('image/png') } });
    };
    img.onerror = () => { flash = { kind: 'error', text: 'No pude abrir esa imagen.' }; render(); };
    img.src = url;
  }

  /* ---------- Bloques de configuración (se usan en el asistente y en Configuración) ---------- */
  const blocks = {
    negocio() {
      const b = state.business;
      return h('div', { class: 'stack' },
        h('label', { class: 'field', for: 'biz-name' }, 'Nombre del negocio',
          h('input', { id: 'biz-name', type: 'text', value: b.name, placeholder: 'Por ejemplo: El Baúl', autocomplete: 'organization',
            oninput: e => { state = { ...state, business: { ...state.business, name: e.target.value } }; save(); refreshNav(); const nb = document.getElementById('next'); if (nb) nb.disabled = !C.stepComplete(state, 'negocio'); } })),
        h('div', { class: 'field' }, h('span', null, 'Logo ', h('span', { class: 'hint' }, '(opcional: va en los remitos y en la hoja de ruta)')),
          h('div', { class: 'logo-pick' },
            h('div', { class: 'logo-preview' }, b.logo ? h('img', { src: b.logo, alt: 'Logo cargado' }) : 'Sin logo'),
            h('span', { class: 'btn file-btn' }, b.logo ? 'Cambiar logo' : 'Subir logo', h('input', { id: 'biz-logo', type: 'file', accept: 'image/*', onchange: pickLogo, 'aria-label': 'Subir logo' })),
            b.logo ? h('button', { class: 'ghost', type: 'button', onclick: () => set({ ...state, business: { ...state.business, logo: null } }) }, 'Quitar') : null)),
        // Cuenta de práctica: se ve una franja roja arriba para no confundirla con la de verdad.
        h('div', { class: 'field', id: 'cfg-practica' }, h('span', null, '¿Es una cuenta de práctica? ', h('span', { class: 'hint' }, '(si la usás para practicar, se marca en rojo arriba de todo así no la confundís con la de verdad)')),
          h('div', { class: 'row' },
            h('button', { type: 'button', id: 'practica-no', class: 'chip toggle', 'aria-pressed': String(!b.practice), onclick: () => set({ ...state, business: { ...state.business, practice: false } }) }, 'No, es la de verdad'),
            h('button', { type: 'button', id: 'practica-si', class: 'chip toggle', 'aria-pressed': String(!!b.practice), onclick: () => set({ ...state, business: { ...state.business, practice: true } }) }, 'Sí, es de práctica'))));
    },
    fiscal() {
      const cur = state.business.fiscal;
      const info = {
        monotributo: 'Cargás categoría e Ingresos Brutos de cada uno. Cadelo te avisa si te acercás al tope de la categoría.',
        ri: 'Las cuentas son de la empresa. En cada remito se separa el IVA.',
        sociedad: 'Las cuentas son de la empresa. En cada remito se separa el IVA.',
        nose: 'No pasa nada: lo completás después en Configuración.',
      };
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' }, Object.entries(F.REGIMENES).map(([k, v]) =>
          h('button', { type: 'button', class: 'choice', id: 'reg-' + k, 'aria-pressed': String(cur === k), onclick: () => set({ ...state, business: { ...state.business, fiscal: k } }) },
            h('strong', null, v.label), h('span', null, v.hint)))),
        cur ? h('div', { class: 'msg info' }, info[cur]) : null,
        h('p', { class: 'muted small' }, 'Son las mismas opciones que Rentabilidad Real. Cadelo no liquida impuestos: registra lo que pagás y te avisa de los topes. Verificalo siempre con tu contador.'));
    },
    socios() {
      const b = state.business;
      const mono = b.fiscal === 'monotributo';
      const choose = mode => {
        let ps = (state.partners || []).map(F.normalizeSocio);
        if (mode === 'solo') ps = ps.length ? [ps[0]] : [F.blankSocio(b.name ? 'Yo' : 'Yo')];
        if (mode === 'socios') while (ps.length < 2) ps.push(F.blankSocio('Socio ' + (ps.length + 1)));
        set({ ...state, partners: ps, business: { ...b, socios: mode }, accounts: mode === 'solo' ? state.accounts.map(a => ({ ...a, titularId: null })) : state.accounts });
      };
      const up = (id, patch) => apply(F.setSocio(state, id, patch));
      const issue = b.socios === 'socios' ? F.participationIssue(state) : null;
      const socioCard = (p, i) => {
        const cuota = mono ? F.cuotaMonotributo(p, C.isoDate(new Date()), state) : null;
        return h('div', { class: 'card flat', style: 'background:var(--surface-2)' },
          h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'soc-name-' + i }, b.socios === 'solo' ? 'Tu nombre' : 'Nombre', h('input', { id: 'soc-name-' + i, type: 'text', value: /^(Socio \d+|Yo)$/.test(p.name) ? '' : p.name, placeholder: b.socios === 'solo' ? 'Escribí tu nombre' : 'Nombre del socio ' + (i + 1), onchange: e => { if (e.target.value.trim()) up(p.id, { name: e.target.value }); } })),
            b.socios === 'socios' ? h('label', { class: 'field', for: 'soc-part-' + i }, 'Participación (%)', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'soc-part-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: p.participacion == null ? '' : String(Math.round(p.participacion * 1000) / 10).replace('.', ','), onchange: e => up(p.id, { participacion: e.target.value }) })) : null),
          mono ? [
            h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Categoría de monotributo'),
              h('div', { class: 'chips' }, F.ESCALA.map(e => h('button', { type: 'button', id: 'soc-cat-' + i + '-' + e.categoria, class: 'chip toggle', 'aria-pressed': String(p.categoria === e.categoria), onclick: () => up(p.id, { categoria: e.categoria }) }, e.categoria)),
                h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!p.categoria), onclick: () => up(p.id, { categoria: null }) }, 'No sé'))),
            h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Actividad'),
              h('div', { class: 'chips' }, [['productos', 'Venta de productos'], ['servicios', 'Servicios']].map(([k, l]) => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(p.actividadFiscal === k), onclick: () => up(p.id, { actividadFiscal: k }) }, l)))),
            cuota != null ? h('p', { class: 'small' }, 'Cuota mensual de la categoría ' + p.categoria + ': ', h('strong', null, C.formatMoney(cuota)), h('span', { class: 'muted' }, ' · tope de 12 meses: ' + C.formatMoney(F.categoria(p.categoria, C.isoDate(new Date()), state).tope12m))) : null,
            h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Ingresos Brutos'),
              h('div', { class: 'chips' }, Object.entries(F.IIBB).map(([k, l]) => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(p.regimenIIBB === k), onclick: () => up(p.id, { regimenIIBB: k }) }, l))),
              p.regimenIIBB === 'local' || p.regimenIIBB === 'convenio' ? h('label', { class: 'field', for: 'soc-iibb-' + i, style: 'max-width:340px' }, '¿Qué porcentaje pagás de Ingresos Brutos?', h('span', { class: 'hint' }, 'Lo dice tu constancia o tu contador. Si pagás 3%, escribí 3.'), h('input', { id: 'soc-iibb-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: p.alicuotaIIBB == null ? '' : String(Math.round(p.alicuotaIIBB * 10000) / 100).replace('.', ','), onchange: e => up(p.id, { alicuotaIIBB: e.target.value }) }))
                : p.regimenIIBB === 'fijo' || p.regimenIIBB === 'unificado' ? (() => {
                  const today0 = C.isoDate(new Date());
                  const provs = F.PROVINCIAS.filter(x => p.regimenIIBB !== 'unificado' || x.unificado);
                  const tabla = F.iibbTabla(p, today0, state);
                  const total = F.pagoMensualMonotributo(p, today0, state);
                  return h('div', { class: 'stack', style: 'gap:6px' },
                    h('span', { style: 'font-weight:600' }, '¿En qué provincia?'),
                    h('div', { class: 'chips' }, provs.map(x => h('button', { type: 'button', id: 'soc-prov-' + i + '-' + x.codigo, class: 'chip toggle', 'aria-pressed': String(p.provincia === x.codigo), onclick: () => up(p.id, { provincia: x.codigo }) }, x.nombre))),
                    !p.provincia ? null
                      : tabla != null ? h('p', { class: 'small' }, 'Ingresos Brutos de la categoría ' + p.categoria + ': ', h('strong', null, C.formatMoney(tabla)), ' por mes.',
                          p.regimenIIBB === 'unificado' && total != null ? [' Pagás en total ', h('strong', null, C.formatMoney(total)), ' por mes en ARCA (monotributo + Ingresos Brutos).'] : null)
                      : !p.categoria ? h('p', { class: 'small muted' }, 'Elegí la categoría para ver el importe.')
                      : h('div', { class: 'stack', style: 'gap:6px' },
                          h('div', { class: 'msg warn' }, 'Todavía no tenemos la tabla de ' + F.PROVINCIAS.find(x => x.codigo === p.provincia).nombre + '. Mientras tanto, escribí el monto de Ingresos Brutos que figura en tu boleta. Cuando llegue la tabla, se completa solo.'),
                          h('label', { class: 'field', for: 'soc-iibbc-' + i, style: 'max-width:240px' }, 'Ingresos Brutos por mes', h('input', { id: 'soc-iibbc-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: p.cuotaIIBBMensual == null ? '' : C.formatMoney(p.cuotaIIBBMensual).replace('$ ', ''), onchange: e => up(p.id, { cuotaIIBBMensual: e.target.value }) }))));
                })() : null)] : null,
          b.socios === 'socios' && state.partners.length > 2 ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'icon danger', onclick: () => set({ ...state, partners: state.partners.filter(x => x.id !== p.id), accounts: state.accounts.map(a => a.titularId === p.id ? { ...a, titularId: null } : a) }) }, 'Quitar socio')) : null);
      };
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' },
          h('button', { type: 'button', class: 'choice', id: 'soc-solo', 'aria-pressed': String(b.socios === 'solo'), onclick: () => choose('solo') }, h('strong', null, 'Solo yo'), h('span', null, 'El negocio es de una sola persona.')),
          h('button', { type: 'button', class: 'choice', id: 'soc-socios', 'aria-pressed': String(b.socios === 'socios'), onclick: () => choose('socios') }, h('strong', null, 'Con socios'), h('span', null, 'Hasta 4 personas.'))),
        b.socios ? (state.partners || []).map(socioCard) : null,
        b.socios === 'socios' && state.partners.length < 4 ? h('div', { class: 'row' }, h('button', { type: 'button', id: 'soc-add', onclick: () => set({ ...state, partners: [...state.partners, F.blankSocio('Socio ' + (state.partners.length + 1))] }) }, '+ Agregar socio')) : null,
        issue ? h('div', { class: 'msg warn' }, issue) : null,
        mono ? h('p', { class: 'muted small' }, 'Escala de monotributo: ' + F.tablesOf(state).fuente + '. Igual que en Rentabilidad Real. En la versión en línea se actualiza sola.') : null);
    },
    lenguaje() {
      const cur = state.business.language;
      const rows = ['receivables', 'cashCount', 'credit', 'ownerDraw'];
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' },
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === 'sencillo'), onclick: () => set({ ...state, business: { ...state.business, language: 'sencillo' } }) },
            h('strong', null, 'Sencillo'), h('span', null, 'Palabras de todos los días, con ayudas cortas.')),
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === 'tecnico'), onclick: () => set({ ...state, business: { ...state.business, language: 'tecnico' } }) },
            h('strong', null, 'Técnico'), h('span', null, 'Términos de administración y contabilidad.'))),
        h('div', { class: 'compare', role: 'table', 'aria-label': 'Ejemplos de lenguaje' },
          h('div', { class: 'h', role: 'columnheader' }, 'Sencillo'), h('div', { class: 'h', role: 'columnheader' }, 'Técnico'),
          rows.map(k => [h('div', { role: 'cell' }, C.TERMS[k].sencillo), h('div', { role: 'cell' }, C.TERMS[k].tecnico)])),
        h('p', { class: 'muted small' }, 'Cambia solo las palabras, nunca los números. Lo podés cambiar cuando quieras.'));
    },
    despacho() {
      const cur = state.business.ships;
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' },
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === true), onclick: () => set({ ...state, business: { ...state.business, ships: true } }) },
            h('strong', null, 'Preparo pedidos y los entrego después'), h('span', null, 'Moto, correo, transporte o retiro más tarde.')),
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === false), onclick: () => set({ ...state, business: { ...state.business, ships: false } }) },
            h('strong', null, 'Vendo y entrego en el momento'), h('span', null, 'El cliente se lleva la mercadería al pagar.'))),
        h('p', { class: 'muted small' }, 'En los dos casos quedan activos Depósito y Logística: la mercadería sale igual y queda registrada. Esto solo define qué te proponemos primero. Lo podés cambiar después.'));
    },
    cuentas() {
      const typeBtns = Object.entries(C.ACCOUNT_TYPES).filter(([k]) => k !== 'efectivo').map(([k, v]) =>
        h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(pendingAcctType === k), onclick: () => { pendingAcctType = k; render(); } }, v.label));
      const add = () => {
        const inp = document.getElementById('acc-name');
        if (apply(C.addAccount(state, { type: pendingAcctType, name: inp.value }))) { toast('Cuenta agregada'); focusLater('acc-name'); }
      };
      return h('div', { class: 'stack' },
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', null, 'Tipo'), h('th', { class: 'r' }, ''))),
          h('tbody', null, state.accounts.map(a => acctEdit && acctEdit.id === a.id ? h('tr', null, h('td', { colspan: '3' }, accountEditor(a))) : h('tr', null,
            h('td', null, h('strong', null, a.name), a.alias ? h('div', { class: 'small muted' }, 'Alias: ' + a.alias) : null),
            h('td', { class: 'muted' }, C.ACCOUNT_TYPES[a.type] ? C.ACCOUNT_TYPES[a.type].label : a.type,
              F.accountsHaveOwner(state) ? h('div', { class: 'chips', style: 'margin-top:6px' }, h('span', { class: 'small', style: 'align-self:center' }, 'A nombre de:'), state.partners.map(p => h('button', { type: 'button', id: 'own-' + a.id + '-' + p.id, class: 'chip toggle', 'aria-pressed': String(a.titularId === p.id), onclick: () => apply(F.setAccountOwner(state, a.id, a.titularId === p.id ? null : p.id)) }, p.name))) : null),
            h('td', { class: 'r' }, h('div', { class: 'row', style: 'gap:6px;justify-content:flex-end' },
              h('button', { type: 'button', class: 'icon', id: 'acc-edit-' + a.id, 'aria-label': 'Editar ' + a.name, onclick: () => { acctEdit = { id: a.id, name: a.name, type: a.type, alias: a.alias || '' }; flash = null; render(); } }, 'Editar'),
              a.fixed ? h('span', { class: 'tag' }, 'Fija') : h('button', { type: 'button', class: 'icon danger', 'aria-label': 'Quitar ' + a.name, onclick: () => apply(C.removeAccount(state, a.id)) }, 'Quitar')))))))),
        h('div', { class: 'stack' },
          h('span', { class: 'small', style: 'font-weight:600' }, 'Agregar una cuenta: ¿de qué tipo es?'),
          h('div', { class: 'chips' }, typeBtns),
          h('div', { class: 'inline-add' },
            h('input', { id: 'acc-name', type: 'text', placeholder: C.ACCOUNT_TYPES[pendingAcctType].hint.startsWith('Mercado') ? 'Por ejemplo: Mercado Pago' : 'Por ejemplo: Banco Galicia, Cuenta de Dami…', 'aria-label': 'Nombre de la cuenta',
              onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }),
            h('button', { type: 'button', class: 'primary', onclick: add }, 'Agregar'))),
        F.accountsHaveOwner(state) ? h('div', { class: 'msg info' }, 'Como cada socio factura con su monotributo, elegí a nombre de quién está cada cuenta. Lo que entra ahí se suma a lo facturado por ese socio, para controlar el tope de su categoría.') : (state.business.fiscal === 'ri' || state.business.fiscal === 'sociedad') ? h('p', { class: 'muted small' }, 'Son las cuentas de la empresa: no hace falta decir a nombre de quién están.') : null,
        h('p', { class: 'muted small' }, 'Ponele el nombre que quieras: el del banco, el de la billetera, el que te sirva. Efectivo viene siempre.'));
    },
    saldos() {
      const rows = state.accounts.map(a => h('tr', null,
        h('td', null, h('strong', null, a.name), h('div', { class: 'muted small' }, C.ACCOUNT_TYPES[a.type] ? C.ACCOUNT_TYPES[a.type].label : '')),
        h('td', { class: 'r', style: 'width: 46%' },
          h('input', { id: 'open-' + a.id, class: 'money', type: 'text', inputmode: 'decimal', placeholder: '$ 0', 'aria-label': 'Saldo inicial de ' + a.name,
            value: a.opening == null ? '' : C.formatMoney(a.opening).replace('$ ', ''),
            onchange: e => apply(C.setOpening(state, a.id, e.target.value)) }))));
      return h('div', { class: 'stack' },
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', { class: 'r' }, t('openingBalance')))),
          h('tbody', null, rows),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', { class: 'r' }, h('span', { class: 'amount' }, C.formatMoney(C.totalOpening(state)))))))),
        h('label', { class: 'field', for: 'open-date', style: 'max-width:260px' }, 'Fecha de arranque',
          h('input', { id: 'open-date', type: 'date', value: state.openingDate, onchange: e => set({ ...state, openingDate: e.target.value || state.openingDate }) })),
        h('p', { class: 'muted small' }, 'Se carga una sola vez. Después cada mes arranca con lo que quedó del anterior. Podés escribir 150.000, 150000 o 150 mil.'),
        state.business.fiscal === 'monotributo' ? h('div', { class: 'stack' }, h('strong', null, 'Lo facturado en los últimos 12 meses (opcional)'),
          h('p', { class: 'muted small' }, 'Sirve para que el aviso de tope de monotributo funcione desde el primer día. Si no lo sabés, dejalo vacío: el aviso te va a decir que todavía está incompleto.'),
          h('div', { class: 'grid2' }, state.partners.map((p, i) => h('label', { class: 'field', for: 'fac-' + i }, p.name + ': facturó en 12 meses',
            h('input', { id: 'fac-' + i, type: 'text', inputmode: 'decimal', class: 'money', placeholder: '$ 0', value: (p.facturacionPrevia || []).length ? C.formatMoney(p.facturacionPrevia.reduce((a, x) => a + x, 0)).replace('$ ', '') : '', onchange: e => apply(F.setSocio(state, p.id, { facturacion12m: e.target.value })) }))))) : null);
    },
    gastos() {
      const fcs = state.fixedCosts || [];
      const has = n => fcs.some(f => C.normalizeText(f.name) === C.normalizeText(n));
      const addCustom = () => { const inp = document.getElementById('gf-new'); if (apply(C.addFixedCost(state, { name: inp.value }))) focusLater('gf-new'); };
      return h('div', { class: 'stack' },
        h('span', { style: 'font-weight:600' }, 'Tocá los que tenés:'),
        h('div', { class: 'chips' }, C.FIXED_CATALOG.map(n => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(has(n)), onclick: () => { const f = fcs.find(x => C.normalizeText(x.name) === C.normalizeText(n)); apply(f ? C.removeFixedCost(state, f.id) : C.addFixedCost(state, { name: n })); } }, n))),
        h('div', { class: 'inline-add' }, h('input', { id: 'gf-new', type: 'text', placeholder: 'Otro gasto fijo', 'aria-label': 'Otro gasto fijo', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } } }), h('button', { type: 'button', onclick: addCustom }, 'Agregar')),
        fcs.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Gasto'), h('th', { class: 'r' }, 'Cuánto es por mes (aprox.)'), h('th', null, ''))),
          h('tbody', null, fcs.map((f, i) => h('tr', null, h('td', null, f.name),
            h('td', { class: 'r', style: 'width:46%' }, h('input', { id: 'gf-amt-' + i, type: 'text', inputmode: 'decimal', class: 'money', placeholder: '$ 0', value: f.amount == null ? '' : C.formatMoney(f.amount).replace('$ ', ''), 'aria-label': 'Importe de ' + f.name, onchange: e => apply(C.setFixedCost(state, f.id, { amount: e.target.value })) })),
            h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar ' + f.name, onclick: () => apply(C.removeFixedCost(state, f.id)) }, '×'))))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total por mes'), h('td', { class: 'r' }, h('span', { class: 'amount' }, C.formatMoney(fcs.reduce((t, f) => t + (f.amount || 0), 0)))), h('td', null, ''))))) : null,
        h('p', { class: 'muted small' }, 'Es una lista para no olvidarte de nada: cuando pagues uno en Caja, el importe aparece solo y lo podés cambiar. En el resumen cuenta recién cuando lo pagás.'));
    },
    equipo() {
      return h('div', { class: 'stack' },
        listEditor('people', 'Personas que trabajan', 'Por ejemplo: Damián, Lalo', 'Preparan pedidos, controlan, cobran.'),
        h('p', { class: 'muted small' }, 'Los socios se cargan en el paso «Solo o con socios».'));
    },
    envios() {
      return h('div', { class: 'stack' },
        h('div', { class: 'stack' },
          h('span', { style: 'font-weight:600' }, 'Medios de envío que usás'),
          h('div', { class: 'chips' }, C.SUGGESTED_SHIPPING.map(name => {
            const on = state.shipping.some(x => C.normalizeText(x.name) === C.normalizeText(name));
            return h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(on), onclick: () => set({ ...state, shipping: C.toggleInList(state.shipping, name) }) }, name);
          })),
          listEditor('shipping', null, 'Otro medio: Uber Flash, cadete…', null, true)),
        listEditor('pickupPoints', 'Puntos de retiro', 'Por ejemplo: Local Caballito, Flores', 'Lugares donde los clientes pueden retirar.'));
    },
    proveedores() {
      const add = () => { const inp = document.getElementById('add-suppliers'); const r = PV.addSupplier(state, { name: inp.value }); if (apply(r)) focusLater('add-suppliers'); };
      return h('div', { class: 'stack' },
        h('span', { style: 'font-weight:600' }, 'Proveedores y marcas', h('span', { class: 'muted small', style: 'font-weight:450' }, ' · Es opcional. Después completás sus datos en Proveedores, o los importás desde Excel.')),
        (state.suppliers || []).length ? h('div', { class: 'chips' }, state.suppliers.map(x => h('span', { class: 'chip' }, x.name,
          h('button', { type: 'button', 'aria-label': 'Quitar ' + x.name, onclick: () => apply(PV.removeSupplier(state, x.id)) }, '×')))) : null,
        h('div', { class: 'inline-add' },
          h('input', { id: 'add-suppliers', type: 'text', placeholder: 'Por ejemplo: la textil, la imprenta', 'aria-label': 'Nuevo proveedor', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }),
          h('button', { type: 'button', onclick: add }, 'Agregar')));
    },
    remitos() {
      const n = state.remitoNumbering;
      return h('div', { class: 'stack' },
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'rem-prefix' }, 'Punto de venta', h('span', { class: 'hint' }, 'Hasta 5 números'),
            h('input', { id: 'rem-prefix', type: 'text', inputmode: 'numeric', value: n.prefix, onchange: e => apply(C.setNumbering(state, { prefix: e.target.value })) })),
          h('label', { class: 'field', for: 'rem-next' }, 'Próximo número', h('span', { class: 'hint' }, 'Si venías numerando en otro sistema, seguí desde ahí'),
            h('input', { id: 'rem-next', type: 'text', inputmode: 'numeric', value: String(n.next), onchange: e => apply(C.setNumbering(state, { next: e.target.value })) }))),
        h('div', { class: 'msg info' }, 'Tu próximo remito va a salir con el número ', h('strong', { class: 'num' }, C.formatRemitoNumber(n.prefix, n.next)), '. Los números siguen solos, uno tras otro.'),
        h('div', { class: 'stack', style: 'gap:6px', id: 'cfg-upd-color' },
          h('span', { style: 'font-weight:600' }, 'Color de la leyenda «Actualizado»', h('span', { class: 'muted small', style: 'font-weight:450' }, ' · Sale en el remito que se corrige después de mandárselo a la clienta. Elegí uno que resalte.')),
          h('div', { class: 'row' }, Object.entries(UPD_COLORS).map(([k, [lbl, col]]) => h('button', { type: 'button', id: 'upd-color-' + k, class: 'chip toggle', 'aria-pressed': String(updKey() === k), onclick: () => apply({ ok: true, state: { ...state, business: { ...state.business, updatedColor: k } } }) },
            h('span', { 'aria-hidden': 'true', style: 'display:inline-block;width:14px;height:14px;border-radius:4px;margin-right:6px;vertical-align:-2px;background:' + (col || BRAND()) }), lbl))),
          h('span', { class: 'upd-badge', id: 'upd-sample', style: 'align-self:flex-start;background:' + updColor() }, 'ACTUALIZADO EL ' + fmtDate(today()))));
    },
    alertas() {
      const alertVal = key => state.alerts[key] != null ? state.alerts[key] : key === 'remindDays' ? RC.REMIND_DEFAULT : null;
      const rows = [
        ['overdueDays', 'Avisarme cuando un cliente está ' + t('overdue').toLowerCase() + ' después de (también es cuándo se le reclama el pago)', [5, 7, 15, 30]],
        ['remindDays', 'Reclamos de pago: se puede volver a avisar a la misma clienta a los', [3, 5, 7, 15]],
        ['storedOrderDays', 'Pedidos guardados sin retirar: avisarme a los', [15, 30, 45]],
        ['exchangeDays', 'Cambios pendientes de resolver: avisarme a los', [3, 7, 15]],
        ['cargaDays', 'Cargas abiertas sin generar el remito: avisarme a los', [7, 15, 30]],
      ];
      return h('div', { class: 'stack' }, rows.map(([key, label, presets]) =>
        h('div', { class: 'stack', style: 'gap:6px' },
          h('span', { style: 'font-weight:600' }, label),
          h('div', { class: 'row' },
            presets.map(d => h('button', { type: 'button', class: 'chip toggle', id: 'alert-' + key + '-' + d, 'aria-pressed': String(alertVal(key) === d), onclick: () => apply(C.setAlert(state, key, d)) }, d + ' días')),
            h('label', { class: 'row small muted', style: 'gap:6px' }, 'Otro:',
              h('input', { type: 'text', inputmode: 'numeric', style: 'width:80px', value: presets.includes(alertVal(key)) ? '' : String(alertVal(key)), 'aria-label': 'Otra cantidad de días',
                onchange: e => { if (e.target.value) apply(C.setAlert(state, key, e.target.value)); } }))))),
        h('p', { class: 'muted small' }, 'En la versión en línea estos avisos llegan al celular de quien elijas.'));
    },
  };

  let acctEdit = null;
  function accountEditor(a) {
    const e = acctEdit;
    const save = () => {
      let st = state, r;
      if (!a.fixed && e.name !== a.name) { r = C.renameAccount(st, a.id, e.name); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } st = r.state; }
      if (!a.fixed && e.type !== a.type) { r = C.setAccountType(st, a.id, e.type); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } st = r.state; }
      r = C.setAccountAlias(st, a.id, e.alias); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } st = r.state;
      acctEdit = null; flash = null; set(st); toast('Cuenta guardada');
    };
    return h('div', { class: 'card flat', style: 'background:var(--surface-2)' },
      a.fixed ? h('strong', null, 'Efectivo') : h('label', { class: 'field', for: 'ae-name' }, 'Nombre', h('input', { id: 'ae-name', type: 'text', value: e.name, oninput: ev => { e.name = ev.target.value; } })),
      a.fixed ? null : h('div', { class: 'chips' }, Object.entries(C.ACCOUNT_TYPES).filter(([k]) => k !== 'efectivo').map(([k, v]) => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(e.type === k), onclick: () => { e.type = k; render(); } }, v.label))),
      a.fixed ? null : h('label', { class: 'field', for: 'ae-alias' }, 'Alias para transferir', h('span', { class: 'hint' }, 'Opcional. Sale en los remitos para que te paguen'), h('input', { id: 'ae-alias', type: 'text', value: e.alias, placeholder: 'mi.negocio.banco', oninput: ev => { e.alias = ev.target.value; } })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ae-save', onclick: save }, 'Guardar cambios'), h('button', { type: 'button', onclick: () => { acctEdit = null; render(); } }, 'Cancelar')));
  }

  function listEditor(key, title, placeholder, hint, compact) {
    const id = 'add-' + key;
    const add = () => {
      const inp = document.getElementById(id);
      const r = C.addToList(state[key], inp.value);
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; set({ ...state, [key]: r.list }); focusLater(id);
    };
    const custom = compact ? state[key].filter(x => !C.SUGGESTED_SHIPPING.some(s => C.normalizeText(s) === C.normalizeText(x.name))) : state[key];
    return h('div', { class: 'stack' },
      title ? h('span', { style: 'font-weight:600' }, title, hint ? h('span', { class: 'muted small', style: 'font-weight:450' }, ' · ' + hint) : null) : null,
      custom.length ? h('div', { class: 'chips' }, custom.map(x => h('span', { class: 'chip' }, x.name,
        h('button', { type: 'button', 'aria-label': 'Quitar ' + x.name, onclick: () => set({ ...state, [key]: C.removeFromList(state[key], x.id) }) }, '×')))) : null,
      h('div', { class: 'inline-add' },
        h('input', { id, type: 'text', placeholder, 'aria-label': title || placeholder, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }),
        h('button', { type: 'button', onclick: add }, 'Agregar')));
  }

  // Lleva a una parte de Configuración (por ejemplo, «Dónde tenés la plata»).
  function goConfig(sectionId) {
    const scroll = () => setTimeout(() => { const el = document.getElementById(sectionId); if (el) el.scrollIntoView({ block: 'start' }); }, 60);
    if (location.hash === '#configuracion') { render(); scroll(); return; }
    location.hash = '#configuracion'; scroll();
  }
  // Tablas que en el celu se ven como tarjetas: cada dato lleva el nombre de su columna.
  function cardLabels(rootEl) {
    rootEl.querySelectorAll('table.m-cards').forEach(tb => {
      const hs = tb.tHead && tb.tHead.rows[0] ? [...tb.tHead.rows[0].cells].map(c => c.textContent.trim()) : [];
      tb.querySelectorAll('tbody tr, tfoot tr').forEach(tr => {
        const cs = [...tr.cells];
        if (cs[0] && !cs.some(c => c.classList.contains('mc-t'))) cs[0].classList.add('mc-t');
        cs.forEach((c, i) => { if (!c.hasAttribute('data-l')) c.setAttribute('data-l', hs[i] || ''); });
      });
    });
  }
  function focusLater(id) { setTimeout(() => { const el = document.getElementById(id); if (el) el.focus(); }, 0); }

  const LEADS = {
    negocio: 'Empecemos por lo básico. Con el nombre alcanza; el logo lo podés subir ahora o después.',
    fiscal: '¿Cómo está inscripto tu negocio?',
    socios: '¿Trabajás solo o con socios?',
    lenguaje: '¿Cómo preferís que te hable Cadelo?',
    despacho: '¿Preparás pedidos para entregar después, o vendés y entregás en el momento?',
    cuentas: 'Cargá todas las cuentas donde entra o sale plata. Efectivo ya está.',
    saldos: '¿Con cuánta plata arranca cada cuenta hoy? Si no lo sabés ahora, lo completás después.',
    equipo: '¿Quiénes trabajan con vos? Sirve para saber quién preparó, controló o cobró.',
    envios: '¿Cómo entregás y dónde pueden retirar?',
    proveedores: '¿A quién le comprás mercadería o servicios?',
    remitos: 'Cadelo genera tus remitos con número automático y correlativo.',
    alertas: '¿Cuándo querés que te avisemos? Cada negocio pone sus tiempos.',
    gastos: '¿Qué gastos fijos tiene tu negocio todos los meses?',
  };

  /* ---------- Pantallas ---------- */
  function viewWelcome() {
    return h('div', { class: 'welcome' }, h('div', { class: 'welcome-box' },
      h('div', { class: 'welcome-logo', 'aria-label': 'Cadelo' }, 'Ca', h('span', null, 'de'), 'lo'),
      h('div', { class: 'spell' }, h('span', null, h('b', null, 'Ca'), 'ja'), h('span', null, h('b', null, 'De'), 'pósito'), h('span', null, h('b', null, 'Lo'), 'gística')),
      h('h1', null, 'Tu negocio ordenado, de la venta a la entrega.'),
      h('p', { class: 'muted' }, 'Vamos a configurar tu negocio en unos minutos, con preguntas cortas. Lo obligatorio son ' + C.stepsFor(state).filter(x => x.required).length + ' pasos; el resto lo podés completar después.'),
      flash ? h('div', { class: 'msg ' + flash.kind }, flash.text) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', id: 'start', onclick: () => set({ ...state, setupStep: 1 }) }, 'Empezar'),
        h('span', { class: 'btn file-btn' }, 'Restaurar un respaldo', restoreInput())),
      h('p', { class: 'muted small' }, window.Nube ? 'Tus datos se guardan en tu cuenta: los ves igual desde la compu o el teléfono entrando con tu usuario y contraseña.' : 'Versión demo. Tus datos se guardan solo en este navegador: no viajan a ningún servidor. Descargá un respaldo de vez en cuando.'),
      h('p', { class: 'muted small' }, C.PLANS[C.planOf(state)].label + ' · ', h('button', { type: 'button', class: 'ghost', id: 'welcome-plan', style: 'min-height:auto;padding:0 4px', onclick: () => { welcomePlans = !welcomePlans; render(); } }, 'Habilitación (solo Cadelo)')),
      welcomePlans ? planChooser() : null));
  }

  function viewSetup() {
    const steps = C.stepsFor(state);
    let idx = Math.min(Math.max(state.setupStep - 1, 0), steps.length - 1);
    const step = steps[idx];
    const done = C.stepComplete(state, step.id);
    const go = i => { flash = null; set({ ...state, setupStep: i + 1 }); scrollTop(); };
    const isLast = idx === steps.length - 1;
    const finish = () => {
      const r = C.finishSetup(state);
      if (!r.ok) {
        const missing = steps.filter(s => s.required && !C.stepComplete(state, s.id));
        flash = { kind: 'error', text: 'Falta completar: ' + missing.map(s => s.title).join(', ') + '.' };
        render(); return;
      }
      flash = null; set({ ...r.state }); location.hash = '#inicio'; toast('¡Listo! Tu negocio está configurado');
    };
    const pct = Math.round(((idx + 1) / steps.length) * 100);
    return h('div', { class: 'setup' },
      h('aside', { class: 'setup-side' },
        h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, 'C'), h('div', null, h('div', { class: 'brand-name' }, 'Cadelo'), h('div', { class: 'brand-sub' }, 'Configuración inicial'))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { class: 'small muted' }, 'Paso ' + (idx + 1) + ' de ' + steps.length), h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { style: 'width:' + pct + '%' }))),
        h('ol', { class: 'steps' }, steps.map((s, i) => h('li', { class: (i === idx ? 'current ' : '') + (i !== idx && C.stepComplete(state, s.id) && (s.required || i < idx) ? 'done' : '') },
          h('button', { type: 'button', onclick: () => go(i), 'aria-label': 'Ir a ' + s.title },
            h('span', { class: 'dot' }, i !== idx && C.stepComplete(state, s.id) && (s.required || i < idx) ? '✓' : String(i + 1)), h('span', null, s.title), s.required ? null : h('span', { class: 'opt' }, 'opcional')))))),
      h('main', { class: 'setup-main' }, h('div', { class: 'setup-card' },
        h('div', { class: 'stack', style: 'gap:8px' },
          h('span', { class: 'small', style: 'color:var(--accent);font-weight:700;letter-spacing:.05em;text-transform:uppercase' }, step.required ? 'Paso ' + (idx + 1) : 'Paso ' + (idx + 1) + ' · opcional'),
          h('h1', null, step.title), h('p', { class: 'lead' }, LEADS[step.id])),
        flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
        blocks[step.id](),
        h('div', { class: 'setup-foot' },
          h('div', { class: 'row' }, idx > 0 ? h('button', { type: 'button', onclick: () => go(idx - 1) }, '← Atrás') : h('button', { type: 'button', onclick: () => set({ ...state, setupStep: 0 }) }, '← Inicio')),
          h('div', { class: 'row' },
            !step.required && !isLast ? h('button', { type: 'button', class: 'ghost', onclick: () => go(idx + 1) }, 'Lo hago después') : null,
            isLast ? h('button', { type: 'button', class: 'primary', id: 'finish', onclick: finish }, 'Terminar configuración')
              : h('button', { type: 'button', class: 'primary', id: 'next', disabled: step.required && !done, onclick: () => go(idx + 1) }, 'Siguiente →'))),
        idx >= 4 && C.canFinishSetup(state) && !isLast ? h('p', { class: 'small muted' }, 'Ya completaste lo obligatorio. ', h('button', { type: 'button', class: 'ghost', style: 'min-height:auto;padding:0 4px', onclick: finish }, 'Terminar ahora'), ' y seguir después desde Configuración.') : null)));
  }

  function scrollTop() { try { window.scrollTo({ top: 0 }); } catch (e) { /* nada */ } }

  const MODULES = [
    { id: 'inicio', label: 'Inicio' },
    { id: 'reportes', label: 'Reportes' },
    { id: 'tablero', label: 'Tablero', hidden: true },
    { id: 'clientes', label: 'Clientes' },
    { id: 'proveedores', label: 'Proveedores' },
    { id: 'stock', label: 'Stock', needs: 'stock' },
    { id: 'trabajos', label: 'Trabajos', needs: 'stock', show: () => usesWorkOrders() },
    { id: 'remitos', label: 'Facturación', needs: 'deposito' },
    { id: 'caja', label: 'Caja' },
    { id: 'deposito', label: 'Depósito', needs: 'deposito' },
    { id: 'logistica', label: 'Logística', needs: 'deposito' },
    { id: 'configuracion', label: 'Configuración' },
    { id: 'sumar', label: '+ Sumar módulos', upsell: true },
    { id: 'habilitacion', label: 'Habilitación', hidden: true },
  ];
  const lockedFeatures = () => Object.keys(C.FEATURE_LABEL).filter(f => !C.has(state, f));
  const SOON = {
    clientes: ['Importar clientes desde cualquier Excel', 'Detectar clientes repetidos y unirlas', 'Ficha con dirección, teléfono y horarios', 'Buscador automático: escribís unas letras y aparece'],
    remitos: ['Importar remitos desde cualquier Excel, sin duplicar', 'Aviso si falta un número', 'Generar remitos propios con tu logo, numeración automática', 'Anular un remito y que impacte en todo'],
    caja: ['Cobros: un pago para varios remitos, señas, separar el envío', 'Compras, pagos, retiros de socios, pasar plata entre cuentas', t('cashCount') + ' y cierre de semana', t('receivables') + ' por cliente y antigüedad'],
    deposito: ['Armar envíos con pasos de control', 'Bloqueo si no está pago o no coinciden las unidades', 'Pedidos pendientes con aviso de días'],
    logistica: ['Hoja de ruta para mandar por WhatsApp', 'Mensajeros con tarifario por zona', 'Liquidación de la moto, que pasa sola a Caja'],
  };

  function currentRoute() {
    const r = (location.hash || '#inicio').slice(1);
    const m = MODULES.find(x => x.id === r);
    if (!m) return 'inicio';
    return r;
  }

  // «Volver a reportes» arriba y abajo de cada reporte (también Tablero y Caja abiertos desde Reportes).
  function addReportsBack(route, body) {
    if (route !== 'caja' && route !== 'tablero') fromReports = false;
    const inReport = route === 'reportes' && repUI.view;
    const outside = route === 'tablero' || (route === 'caja' && fromReports);
    if (!(inReport || outside) || !body || !body.appendChild) return;
    const mk = id => h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id, onclick: () => { fromReports = false; repUI = { view: null }; if (currentRoute() === 'reportes') { render(); scrollTop(); } else location.hash = '#reportes'; } }, '← Volver a reportes'));
    if (outside) body.insertBefore(mk('rep-back'), body.firstChild);
    body.appendChild(mk('rep-back-bottom'));
  }

  function viewShell() {
    const route = currentRoute();
    const nav = MODULES.filter(m => !m.hidden && (!m.needs || C.has(state, m.needs)) && (!m.show || m.show()) && (!m.upsell || lockedFeatures().length) && canRoute(m.id)).map(m =>
      h('a', { href: '#' + m.id, 'aria-current': route === m.id || (m.id === 'reportes' && route === 'tablero') ? 'page' : null, class: m.stage ? 'soon' : null, onclick: () => resetModule(m.id) },
        h('span', null, m.label), m.stage ? h('span', { class: 'tag' }, 'Etapa ' + m.stage) : null));
    const views = { inicio: viewHome, reportes: viewReportes, tablero: () => locked() ? viewLock('el tablero') : !myReportAreas().includes('general') ? viewReportes() : viewBoard(), configuracion: viewConfig, proveedores: viewProveedores, stock: viewStock, trabajos: viewTrabajos, sumar: () => viewUpsell(null), habilitacion: viewHabilitacion, clientes: viewClients, remitos: viewRemitos, caja: viewCaja, deposito: viewDeposito, logistica: viewLogistica };
    const mod = MODULES.find(m => m.id === route);
    const body = !canRoute(route) ? viewNoAccess() : mod && mod.needs && !C.has(state, mod.needs) ? viewUpsell(mod.needs) : views[route] ? views[route]() : viewSoon(mod);
    addReportsBack(route, body);
    if (canRoute(route) && !canRoute(route, 'mod')) applyReadOnly(body);
    return h('div', { class: 'shell' },
      h('aside', { class: 'side' },
        h('div', { class: 'brand' }, logoBox('brand-mark'), h('div', { style: 'min-width:0' }, h('div', { class: 'brand-name', id: 'nav-name' }, state.business.name || 'Tu negocio'), h('div', { class: 'brand-sub' }, EDITION.real ? EDITION.name + ' · datos reales' : EDITION.cloud ? 'Cadelo' : 'Cadelo de prueba'),
          curUser() ? h('button', { type: 'button', class: 'user-chip', id: 'user-switch', title: 'Cambiar de usuario', onclick: () => window.Nube.switchUser() }, h('span', { 'aria-hidden': 'true' }, '👤 '), h('strong', { id: 'user-name' }, curUser().name), h('span', { class: 'muted uc-sep' }, ' · '), h('span', { class: 'muted uc-act' }, 'Cambiar de usuario')) : null)),
        h('nav', { class: 'nav', 'aria-label': 'Secciones' }, nav),
        h('div', { class: 'side-foot' },
          !storageOk ? h('div', { class: 'msg warn' }, 'Este navegador no deja guardar. Descargá un respaldo.') : storagePct() >= 70 ? h('a', { class: 'msg warn', href: '#configuracion', id: 'side-space' }, 'Espacio usado: ' + storagePct() + ' %. Mirá Configuración → Espacio.') : null,
          h('span', null, window.Nube ? 'Datos guardados en tu cuenta, en la nube.' : 'Datos guardados en este navegador.'),
          downloads ? h('button', { type: 'button', class: 'icon', onclick: downloadBackup }, 'Descargar respaldo') : null)),
      h('main', { class: 'main' }, practiceMark(), state.business && state.business.practice ? h('div', { class: 'edition-band practica', id: 'edition-band' }, 'CUENTA DE PRÁCTICA · lo que cargues acá no es de verdad') : h('div', { class: 'edition-band ' + (EDITION.real || EDITION.cloud ? 'real' : 'test'), id: 'edition-band' }, EDITION.real ? EDITION.name + ' · datos reales' : EDITION.cloud ? ('Cadelo ' + C.cleanName((state.business && state.business.name) || '')).trim().toUpperCase() : 'Cadelo de prueba · no cargues datos reales'), bkBanner(), pendingFlowBanner(), body));
  }

  // Al entrar a una sección desde el menú, vuelve a su pantalla principal.
  function resetModule(id) {
    if (id === 'clientes') clientUI = { mode: 'list' };
    if (id === 'remitos') remitoUI = { mode: 'list' };
    if (id === 'caja') cajaUI = { tab: 'resumen' };
    if (id === 'deposito') depUI = {};
    if (id === 'logistica') logUI = {};
    if (id === 'reportes') repUI = { view: null };
    fromReports = false;
    if (id === 'proveedores') provUI = { mode: 'list' };
    if (id === 'stock') stockUI = { tab: 'articulos', mode: 'list' };
    if (id === 'trabajos') trabUI = { mode: 'list', filter: 'abiertas' };
    flash = null; confirming = null;
    if (currentRoute() === id) render();
  }

  // Gestión iniciada en un cobro con envío que todavía no se terminó.
  function pendingFlowBanner() {
    const pf = state.pendingFlow;
    if (!pf) return null;
    const sh = (state.shipments || []).find(x => x.id === pf.shipmentId);
    if (!sh || sh.status !== 'armando') return null;
    if (currentRoute() === 'deposito' && depUI.shipId === sh.id) return null;
    const c = clientById(sh.clientId);
    return h('div', { class: 'savebar', style: 'margin-bottom:16px;max-width:980px;margin-inline:auto' }, h('span', null, h('strong', null, 'Gestión sin terminar: '), 'envío ' + sh.number + (c ? ' de ' + c.name : '') + '. Falta la preparación y el control.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'pf-go', onclick: () => { depUI = { shipId: sh.id }; location.hash = '#deposito'; render(); } }, 'Terminar la gestión'),
        h('button', { type: 'button', id: 'pf-later', onclick: () => { set({ ...state, pendingFlow: null }); toast('Queda en Depósito como «envío armándose»: lo retomás o lo cancelás desde ahí.'); } }, 'Dejarlo para después')));
  }

  /* ---------- Escalones: sumar módulos y habilitación ---------- */
  const UPSELL = {
    deposito: ['Remitos propios con tu logo o importados de tu sistema', 'Preparación y control de cada pedido', 'Envíos, mensajeros, tarifas y hoja de ruta', 'Rendición de la moto, que pasa sola a Caja'],
    stock: ['Artículos por rubro y proveedor, con lector de código de barras', 'Precio de costo y precio de venta armado ahí mismo', 'Rentabilidad bruta por artículo, cliente y período', 'Compras que suman y ventas que restan, con conteo de stock'],
  };
  function viewUpsell(feature) {
    const list = feature ? [feature] : lockedFeatures();
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Sumar módulos'), h('h1', null, feature ? '¿Querés sumar ' + C.FEATURE_LABEL[feature] + '?' : 'Lo que le podés sumar a Cadelo'))),
      list.length ? list.map(f => h('section', { class: 'card', id: 'up-' + f }, h('h2', null, C.FEATURE_LABEL[f]),
        h('ul', { class: 'muted', style: 'margin:0;padding-left:20px' }, UPSELL[f].map(x => h('li', null, x))),
        h('div', { class: 'msg info' }, 'Para sumarlo, contactate con Cadelo y lo habilitamos en tu cuenta. No se pierde nada de lo que ya cargaste.'))) :
        h('section', { class: 'card' }, h('p', null, 'Ya tenés todos los módulos.')));
  }
  function planChooser() {
    const cur = C.planOf(state);
    return h('section', { class: 'card', style: 'text-align:left' }, h('h3', null, 'Habilitación según contrato (solo Cadelo)'),
      h('p', { class: 'muted small' }, 'En la demo se elige acá para ver cómo le aparece Cadelo a cada cliente. En la versión en línea sale del contrato y el usuario no lo puede cambiar.'),
      h('div', { class: 'choice-grid' }, Object.entries(C.PLANS).map(([k, v]) =>
        h('button', { type: 'button', class: 'choice', id: 'plan-' + k, 'aria-pressed': String(cur === k), onclick: () => { if (apply(C.setPlan(state, k))) toast('Habilitado: ' + v.label); } }, h('strong', null, v.label), h('span', null, v.desc)))));
  }
  function viewHabilitacion() {
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Solo para Cadelo'), h('h1', null, 'Habilitación'))),
      planChooser());
  }
  let welcomePlans = false;

  /* ---------- Buscador genérico (proveedores, artículos) ---------- */
  function picker({ id, placeholder, label, search, name, meta, onPick, onCreate, createText, exact, emptyText }) {
    const wrap = h('div', { class: 'picker' });
    const input = h('input', { id, type: 'search', autocomplete: 'off', placeholder, 'aria-label': label || placeholder, role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id + '-list' });
    const list = h('ul', { class: 'picker-list', id: id + '-list', role: 'listbox', hidden: true });
    let items = []; let hi = 0;
    function paint() {
      const q = input.value;
      const res = search(q);
      items = res.map(x => ({ kind: 'item', x }));
      const nm = C.cleanName(q);
      if (onCreate && nm && !res.some(x => C.normalizeText(name(x)) === C.normalizeText(nm))) items.push({ kind: 'create', name: nm });
      hi = Math.min(hi, Math.max(items.length - 1, 0));
      list.replaceChildren(...items.map((it, i) => h('li', { role: 'option', 'aria-selected': String(i === hi), class: 'picker-item' + (it.kind === 'create' ? ' create' : ''),
        onmousedown: e => { e.preventDefault(); choose(i); }, onmousemove: () => { if (hi !== i) { hi = i; paint(); } } },
        it.kind === 'item' ? [h('span', { class: 'pi-name' }, name(it.x)), h('span', { class: 'pi-meta' }, meta ? meta(it.x) : '')] : [h('span', { class: 'pi-name' }, (createText || '＋ Crear «{n}»').replace('{n}', it.name))])),
        ...(q && !items.length ? [h('li', { class: 'picker-empty', role: 'presentation' }, emptyText ? emptyText(q) : 'No hay resultados.')] : []));
      const open = items.length > 0 || !!q;
      list.hidden = !open; input.setAttribute('aria-expanded', String(open));
    }
    function choose(i) {
      const it = items[i]; if (!it) return;
      close(); input.value = '';
      if (it.kind === 'item') onPick(it.x); else onCreate(it.name);
    }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    // Pistola: si lo escrito coincide exacto con un código, se elige solo (no hace falta Enter ni Tab).
    let timer = null;
    const pickExact = () => { const hit = exact ? exact(input.value) : null; if (!hit) return false; clearTimeout(timer); close(); input.value = ''; onPick(hit); return true; };
    input.addEventListener('input', () => { hi = 0; paint(); if (exact) { clearTimeout(timer); timer = setTimeout(pickExact, 200); } });
    input.addEventListener('focus', paint);
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) paint(); hi = Math.min(hi + 1, items.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(hi - 1, 0); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (pickExact()) return; if (list.hidden) paint(); choose(hi); }
      else if (e.key === 'Tab' && input.value && pickExact()) { e.preventDefault(); }
      else if (e.key === 'Escape') { close(); }
    });
    wrap.append(input, list);
    return wrap;
  }

  /* ---------- Planillas modelo para importar ---------- */
  // Excel con logo y colores de Cadelo, las columnas en orden y una hoja «Cómo completarla».
  // La biblioteca para armarlo (ExcelJS) se baja recién cuando alguien toca el botón.
  const MD = window.CadeloModelos;
  const RC = window.CadeloReclamos;
  const LB = window.CadeloEtiquetas;
  let excelJsP = null;
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (excelJsP) return excelJsP;
    const urls = ['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'];
    const one = src => new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = src; sc.onload = () => (window.ExcelJS ? ok(window.ExcelJS) : ko(new Error('sin ExcelJS'))); sc.onerror = () => { sc.remove(); ko(new Error('no cargó')); }; document.head.appendChild(sc); });
    excelJsP = one(urls[0]).catch(() => one(urls[1])).catch(e => { excelJsP = null; throw e; });
    return excelJsP;
  }
  async function downloadModelo(kind, fields) {
    if (!downloads) { toast('Esta vista no permite descargar archivos.'); return; }
    let lib;
    try { toast('Armando la planilla…'); lib = await loadExcelJS(); }
    catch (e) { toast('No se pudo armar la planilla. Revisá la conexión y probá de nuevo.'); return; }
    try {
      const r = await MD.build(lib, kind, fields);
      await downloads.save({ filename: r.file, data: new Blob([r.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) });
      toast('Planilla modelo descargada');
    } catch (e) {
      if (e && e.code === 'declined') return;
      toast('No se pudo descargar la planilla.');
    }
  }
  function modeloCard(kind, fields) {
    return h('section', { class: 'card', id: 'modelo-card' },
      h('h3', null, 'Planilla modelo'),
      h('p', { class: 'muted small' }, 'Si preferís ordenar los datos antes: bajá la planilla modelo de Cadelo, pegá tus datos en las columnas y subila acá con «Elegir archivo». Lo que dejes vacío no molesta: se carga lo que esté completo.'),
      h('div', { class: 'row' }, h('button', { type: 'button', id: 'modelo-bajar', onclick: () => downloadModelo(kind, fields) }, 'Descargar planilla modelo')));
  }
  // Reconoce la planilla modelo; si no lo es, busca las columnas como siempre.
  function detectImport(rows, kind, fields, detect) {
    const m = MD && MD.recognize(rows, kind, fields);
    return m || detect(rows);
  }
  // Tarjeta de columnas: con la planilla modelo no hace falta revisarlas (se pueden ver igual).
  function columnsCard(u, setU, fields, fieldRow) {
    if (u.modelo && !u.verCols) return h('section', { class: 'card', id: 'modelo-ok' },
      h('h3', null, 'Planilla modelo de Cadelo'),
      h('p', { class: 'muted small' }, 'Archivo: ' + u.file + '. Es la planilla modelo: las columnas ya están ubicadas, no hace falta revisarlas.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost small', id: 'modelo-ver-cols', onclick: () => { setU({ ...u, verCols: true }); render(); } }, 'Ver columnas')));
    return h('section', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', null, '¿Qué hay en cada columna?'),
        u.modelo ? h('button', { type: 'button', class: 'ghost small', id: 'modelo-ocultar-cols', onclick: () => { setU({ ...u, verCols: false }); render(); } }, 'Ocultar') : null),
      h('p', { class: 'muted small' }, 'Archivo: ' + u.file + '. Ya marqué lo que reconocí; corregilo si algo no está bien.'),
      Object.entries(fields).map(([f, spec]) => fieldRow(f, spec)));
  }

  /* ---------- Importar desde Excel (genérico) ---------- */
  // cfg: { ui, setUi(u), title, noun, fields, detect, plan, applyPlan, cols: [[label, key]], onBack, onDone }
  function importWizard(cfg) {
    const u = cfg.ui;
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: cfg.onBack }, '← Volver'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, cfg.title), h('h1', null, 'Desde un Excel')));
    const err = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    if (u.step === 'archivo') {
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' },
          h('p', null, 'Subí la planilla tal cual la baja tu sistema: .xls, .xlsx o .csv. Cadelo encuentra los títulos y saltea encabezados, filas vacías y totales.'),
          h('div', { class: 'row' }, h('span', { class: 'btn file-btn primary', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Elegir archivo',
            h('input', { id: 'import-file', type: 'file', accept: '.xls,.xlsx,.csv,.ods', 'aria-label': 'Elegir archivo', onchange: async e => {
              const f = e.target.files && e.target.files[0]; if (!f) return;
              try {
                const rows = await readSheet(f);
                const det = detectImport(rows, cfg.kind, cfg.fields, cfg.detect);
                if (!det.ok) { flash = { kind: 'error', text: det.error }; render(); return; }
                flash = null; cfg.setUi({ step: 'columnas', file: f.name, rows, headerRow: det.headerRow, columns: { ...det.columns }, headers: det.headers, modelo: !!det.modelo }); render();
              } catch (ex) { flash = { kind: 'error', text: ex.message || 'No pude leer el archivo.' }; render(); }
            } }))),
          h('p', { class: 'muted small' }, 'El archivo se lee en tu navegador y no se sube a ningún lado.')),
        cfg.kind ? modeloCard(cfg.kind, cfg.fields) : null);
    }
    if (u.step === 'columnas') {
      const plan = cfg.plan(u.rows, u.headerRow, u.columns);
      const fieldRow = (f, spec) => h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, spec.label, spec.required ? ' *' : h('span', { class: 'muted small', style: 'font-weight:450' }, ' (opcional)')),
        h('div', { class: 'chips' },
          u.headers.map(hd => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] === hd.index), onclick: () => {
            const cols = { ...u.columns };
            for (const k of Object.keys(cols)) if (cols[k] === hd.index) delete cols[k];
            cols[f] = hd.index; cfg.setUi({ ...u, columns: cols }); render();
          } }, hd.label)),
          spec.required ? null : h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] == null), onclick: () => { const cols = { ...u.columns }; delete cols[f]; cfg.setUi({ ...u, columns: cols }); render(); } }, 'No tiene')));
      const n = plan.ok ? (plan.summary.added + (plan.summary.updated || 0) - (cfg.review ? (u.skip || []).length : 0)) : 0;
      return h('div', { class: 'page' }, back, head, err,
        columnsCard(u, cfg.setUi, cfg.fields, fieldRow),
        cfg.extra ? cfg.extra(u) : null,
        plan.ok && cfg.review ? cfg.review(plan, u) : null,
        plan.ok ? h('section', { class: 'card' }, h('h3', null, 'Así van a quedar'),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, cfg.cols.map(([l]) => h('th', null, l)))),
            h('tbody', null, plan.items.slice(0, 6).map(it => h('tr', null, cfg.cols.map(([, k]) => h('td', { class: 'small' }, it[k] == null || it[k] === '' ? '—' : String(it[k])))))))),
          h('div', { class: 'msg info' }, h('strong', null, plan.summary.total + ' ' + cfg.noun + ' encontrados. '),
            plan.summary.added + ' nuevos', plan.summary.updated ? ' · ' + plan.summary.updated + ' ya estaban: se actualizan, no se duplican' : '', plan.summary.ignored ? ' · ' + plan.summary.ignored + ' filas se ignoran (sin nombre o repetidas)' : '', '.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'do-import', disabled: !n, onclick: () => {
            const r = cfg.applyPlan(plan, u); set(r.state); cfg.setUi({ step: 'listo', summary: { ...plan.summary, updated: (plan.summary.updated || 0) - (cfg.review ? (u.skip || []).length : 0), qtyMoves: r.qtyMoves || 0, qtyMode: u.qtyMode } }); render(); scrollTop();
          } }, 'Importar ' + n + ' ' + cfg.noun))) : h('div', { class: 'msg error' }, plan.error));
    }
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, h('h3', null, '¡Importación lista!'),
        h('p', null, u.summary.added + ' ' + cfg.noun + ' nuevos' + (u.summary.updated ? ', ' + u.summary.updated + ' completados' : '') + '.'),
        u.summary.qtyMoves ? h('p', { class: 'small', id: 'import-qty' }, (u.summary.qtyMode === 'sumar' ? 'Se sumó la cantidad a ' : 'Se ajustó el stock por conteo en ') + plural(u.summary.qtyMoves, 'artículo que ya estaba', 'artículos que ya estaban') + '. Queda en el historial de cada artículo.') : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'import-done', onclick: cfg.onDone }, 'Ver ' + cfg.noun))));
  }

  /* ---------- Proveedores ---------- */
  let provUI = { mode: 'list' };
  const supplierById = id => (state.suppliers || []).find(p => p.id === id);
  const supplierSearch = q => PV.search(state, q, 10);
  const supplierMeta = p => [p.code, PV.KINDS[p.kind], p.ctaCte ? 'Cuenta corriente' : null].filter(Boolean).join(' · ');
  function openSupplier(p) { provUI = { mode: 'ficha', id: p.id }; flash = null; confirming = null; render(); scrollTop(); }
  function createSupplier(name, then) {
    const r = PV.addSupplier(state, { name });
    if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
    flash = null; state = r.state; save(); toast('Proveedor creado'); then(r.supplier);
  }
  function supplierPicker(id, onPick, placeholder) {
    return picker({ id, placeholder: placeholder || 'Buscar proveedor: nombre, código o CUIT', label: 'Buscar proveedor', search: supplierSearch, name: p => p.name, meta: supplierMeta,
      onPick, onCreate: name => createSupplier(name, onPick), createText: '＋ Crear «{n}» como proveedor nuevo' });
  }

  function viewProveedores() {
    if (provUI.mode === 'ficha') return viewSupplierCard();
    if (provUI.mode === 'importar') return importWizard({ ui: provUI, setUi: u => { provUI = { mode: 'importar', ...u }; }, title: 'Importar proveedores', noun: 'proveedores', kind: 'proveedores', fields: PV.IMPORT_FIELDS,
      detect: rows => PV.detectColumns(rows), plan: (rows, hr, cols) => PV.planImport(state, rows, hr, cols), applyPlan: plan => PV.applyImport(state, plan),
      cols: [['Nombre', 'name'], ['Código', 'extCode'], ['CUIT', 'cuit'], ['Teléfono', 'phone']], onBack: () => { provUI = { mode: 'list' }; flash = null; render(); }, onDone: () => { provUI = { mode: 'list' }; render(); } });
    const td = today();
    const all = (state.suppliers || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const pay = PV.payables(state, td);
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Proveedores'), h('h1', null, all.length ? all.length + ' proveedores' : 'Tus proveedores')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'prov-import', onclick: () => { provUI = { mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', class: 'primary', id: 'prov-new', onclick: () => { focusLater('prov-search'); toast('Escribí el nombre y elegí «Crear»'); } }, 'Nuevo proveedor'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('div', { class: 'card' },
        h('label', { class: 'field', for: 'prov-search' }, 'Buscar o crear', h('span', { class: 'hint' }, 'Escribí unas letras del nombre. También busca por código o CUIT.')),
        supplierPicker('prov-search', openSupplier)),
      pay.overdue.length || pay.soon.length ? h('div', { class: 'msg warn' }, h('strong', null, 'A pagar: '),
        pay.overdue.length ? plural(pay.overdue.length, 'factura vencida', 'facturas vencidas') + ' (' + C.formatMoney(pay.overdue.reduce((t, x) => t + x.due, 0)) + ')' : '',
        pay.overdue.length && pay.soon.length ? ' · ' : '',
        pay.soon.length ? plural(pay.soon.length, 'vence', 'vencen') + ' en los próximos 7 días (' + C.formatMoney(pay.soon.reduce((t, x) => t + x.due, 0)) + ')' : '', '.') : null,
      !all.length ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no tenés proveedores'), h('p', null, 'Importalos desde un Excel o creá el primero escribiendo su nombre en el buscador. El proveedor es opcional: no hace falta para cargar gastos o artículos.'))
        : h('div', { class: 'card', style: 'padding:8px 12px' }, h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
            h('thead', null, h('tr', null, h('th', null, 'Nombre'), h('th', null, 'Código'), h('th', null, 'Qué te vende'), h('th', null, 'Teléfono'), h('th', { class: 'r' }, 'Le debés'))),
            h('tbody', null, all.map(p => { const a = PV.supplierAccount(state, p.id, td);
              return h('tr', { tabindex: '0', onclick: () => openSupplier(p), onkeydown: e => { if (e.key === 'Enter') openSupplier(p); } },
                h('td', null, h('strong', null, p.name)), h('td', { class: 'num small muted' }, [p.code, p.extCode].filter(Boolean).join(' · ')), h('td', { class: 'small' }, PV.KINDS[p.kind]),
                h('td', { class: 'small' }, p.phone || h('span', { class: 'muted' }, '—')),
                h('td', { class: 'r' }, p.ctaCte ? (a.debt ? h('span', { class: a.overdue ? 'neg' : '' }, money(a.debt)) : h('span', { class: 'muted' }, '—')) : h('span', { class: 'muted small' }, 'Paga al contado'))); }))))));
  }

  function viewSupplierCard() {
    const p = supplierById(provUI.id);
    if (!p) { provUI = { mode: 'list' }; return viewProveedores(); }
    const td = today();
    const FIELDS = ['name', 'contact', 'phone', 'email', 'cuit', 'alias', 'cbu', 'address', 'notes', 'extCode'];
    if (!provUI.draft || provUI.draftFor !== p.id) provUI = { ...provUI, draftFor: p.id, dirty: false, draft: Object.fromEntries(FIELDS.map(f => [f, p[f] || ''])) };
    const d = provUI.draft;
    const field = (f, label, hint, attrs) => h('label', { class: 'field', for: 'prov-' + f }, label, hint ? h('span', { class: 'hint' }, hint) : null,
      h('input', { id: 'prov-' + f, type: 'text', value: d[f] || '', ...(attrs || {}), oninput: e => { d[f] = e.target.value; if (!provUI.dirty) { provUI.dirty = true; render(); } } }));
    const saveDraft = () => { const r = PV.updateSupplier(state, p.id, d); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return false; } flash = null; provUI = { ...provUI, dirty: false, draft: null, leaving: false }; set(r.state); toast('Cambios guardados'); return true; };
    const discard = () => { provUI = { ...provUI, dirty: false, draft: null, leaving: false }; flash = null; render(); };
    const goBack = () => { if (provUI.dirty) { provUI = { ...provUI, leaving: true }; render(); return; } provUI = { mode: 'list' }; flash = null; confirming = null; render(); };
    const saveBar = provUI.dirty ? h('div', { class: 'savebar' }, h('span', null, provUI.leaving ? 'Tenés cambios sin guardar. ¿Qué hacemos?' : 'Tenés cambios sin guardar.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'prov-save', onclick: () => { const leaving = provUI.leaving; if (saveDraft() && leaving) { provUI = { mode: 'list' }; render(); } } }, 'Guardar cambios'),
        h('button', { type: 'button', id: 'prov-cancel', onclick: () => { const leaving = provUI.leaving; discard(); if (leaving) { provUI = { mode: 'list' }; render(); } } }, provUI.leaving ? 'Salir sin guardar' : 'Cancelar'))) : null;
    const acc = PV.supplierAccount(state, p.id, td);
    const bf = provUI.bill || (provUI.bill = { date: td, number: '', amount: '', dueDate: '' });
    const pays = (state.movements || []).filter(m => m.type === 'egreso' && (m.supplierId === p.id)).sort((a, b) => b.date.localeCompare(a.date));
    const vig = (state.supplierBills || []).filter(b => b.supplierId === p.id && b.status === 'vigente').sort((a, b) => b.date.localeCompare(a.date));
    const unpaid = new Map(PV.unpaidBills(state, p.id).map(x => [x.bill.id, x.due]));
    const goPay = () => { movForm = { ...newMov(), kind: 'proveedor', supplierId: p.id }; cajaUI = { tab: 'movimiento' }; location.hash = '#caja'; render(); focusLater('mov-amount'); };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: goBack }, '← Volver a proveedores')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Ficha del proveedor · ' + (p.code || '')), h('h1', null, p.name)),
        h('button', { type: 'button', class: 'primary', id: 'prov-pay', onclick: goPay }, 'Registrar un pago')),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      saveBar,
      h('section', { class: 'card' }, h('h3', null, 'Qué te vende'),
        h('div', { class: 'chips' }, Object.entries(PV.KINDS).map(([k, l]) => h('button', { type: 'button', id: 'prov-kind-' + k, class: 'chip toggle', 'aria-pressed': String(p.kind === k), onclick: () => apply(PV.updateSupplier(state, p.id, { kind: k })) }, l))),
        h('p', { class: 'small muted' }, p.kind === 'servicio' ? 'Sus pagos van a «Gastos variables».' : 'Sus pagos van a «Compra de mercadería».')),
      h('section', { class: 'card' }, h('h3', null, 'Datos'),
        h('div', { class: 'grid2' }, field('name', 'Nombre'), field('contact', 'Contacto', 'Vendedor o persona de referencia'), field('phone', 'Teléfono', 'Para WhatsApp', { inputmode: 'tel' }), field('email', 'Email', null, { inputmode: 'email' }),
          field('cuit', 'CUIT', null, { inputmode: 'numeric' }), field('extCode', 'Código en tu sistema', 'Opcional')),
        h('h3', null, 'Para pagarle'),
        h('div', { class: 'grid2' }, field('alias', 'Alias'), field('cbu', 'CBU o CVU', null, { inputmode: 'numeric' })),
        field('address', 'Dirección'), field('notes', 'Notas internas', 'Solo las ven ustedes')),
      saveBar ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: saveDraft }, 'Guardar cambios'), h('button', { type: 'button', onclick: discard }, 'Cancelar')) : null,
      h('section', { class: 'card' }, h('h3', null, 'Cuenta corriente'),
        h('div', { class: 'chips' },
          h('button', { type: 'button', id: 'prov-cc-no', class: 'chip toggle', 'aria-pressed': String(!p.ctaCte), onclick: () => apply(PV.updateSupplier(state, p.id, { ctaCte: false })) }, 'Le pago al contado'),
          h('button', { type: 'button', id: 'prov-cc-si', class: 'chip toggle', 'aria-pressed': String(!!p.ctaCte), onclick: () => apply(PV.updateSupplier(state, p.id, { ctaCte: true })) }, 'Me da plazo (cuenta corriente)')),
        p.ctaCte ? [
          h('label', { class: 'field', for: 'prov-term', style: 'max-width:240px' }, 'Plazo de pago habitual', h('span', { class: 'hint' }, 'Días desde la factura'),
            h('input', { id: 'prov-term', type: 'text', inputmode: 'numeric', value: String(p.termDays == null ? 30 : p.termDays), onchange: e => apply(PV.updateSupplier(state, p.id, { termDays: e.target.value })) })),
          h('div', { class: 'stats' }, statMoney('Le debés', acc.debt), statMoney('Vencido', acc.overdue), acc.credit ? statMoney('A tu favor (anticipo)', acc.credit) : null,
            h('div', { class: 'stat' }, h('span', { class: 'stat-v num' }, acc.nextDue ? fmtDate(acc.nextDue) : '—'), h('span', { class: 'stat-l' }, 'Próximo vencimiento'))),
          h('h3', null, 'Cargar una factura o compra a pagar'),
          h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'bill-amount' }, 'Importe', h('input', { id: 'bill-amount', type: 'text', inputmode: 'decimal', class: 'money', placeholder: '$ 0', value: bf.amount, oninput: e => { bf.amount = e.target.value; } })),
            h('label', { class: 'field', for: 'bill-number' }, 'Número de factura o remito', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'bill-number', type: 'text', value: bf.number, oninput: e => { bf.number = e.target.value; } })),
            h('label', { class: 'field', for: 'bill-date' }, 'Fecha', h('input', { id: 'bill-date', type: 'date', value: bf.date, onchange: e => { bf.date = e.target.value; } })),
            h('label', { class: 'field', for: 'bill-due' }, 'Vence', h('span', { class: 'hint' }, 'Si lo dejás vacío: fecha + ' + (p.termDays == null ? 30 : p.termDays) + ' días'), h('input', { id: 'bill-due', type: 'date', value: bf.dueDate, onchange: e => { bf.dueDate = e.target.value; } }))),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'bill-add', onclick: () => { const r = PV.addBill(state, { supplierId: p.id, ...bf }); if (apply(r)) { provUI.bill = null; render(); toast('Factura cargada: vence el ' + fmtDate(r.bill.dueDate)); } } }, 'Cargar factura')),
          vig.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', null, 'Vence'), h('th', { class: 'r' }, 'Importe'), h('th', { class: 'r' }, 'Falta'), h('th', null, ''))),
            h('tbody', null, vig.map(b => { const due = unpaid.get(b.id) || 0;
              return h('tr', null, h('td', { class: 'num small' }, fmtDate(b.date)), h('td', { class: 'num small' }, b.number || '—'),
                h('td', { class: 'num small' }, h('span', { class: due && b.dueDate < td ? 'neg' : '' }, fmtDate(b.dueDate))), h('td', { class: 'r' }, money(b.amount)),
                h('td', { class: 'r' }, due ? money(due) : h('span', { class: 'pill pill-ok' }, 'Pagada')),
                h('td', { class: 'r' }, confirming === 'bill-' + b.id
                  ? h('span', { class: 'row' }, h('button', { type: 'button', class: 'danger solid icon', onclick: () => { confirming = null; if (apply(PV.annulBill(state, b.id))) toast('Factura anulada'); } }, 'Sí, anular'), h('button', { type: 'button', class: 'icon', onclick: () => { confirming = null; render(); } }, 'No'))
                  : h('button', { type: 'button', class: 'icon', onclick: () => { confirming = 'bill-' + b.id; render(); } }, 'Anular'))); })))) : h('p', { class: 'muted small' }, 'Sin facturas cargadas.'),
          h('p', { class: 'small muted' }, 'Los pagos se aplican solos a la factura que vence primero. Si pagás de más, queda a tu favor para la próxima.')]
          : h('p', { class: 'small muted' }, 'Cada pago sale de la caja en el momento. Si te da plazo, elegí «Me da plazo» y cargá sus facturas.')),
      h('section', { class: 'card' }, h('h3', null, 'Pagos'),
        pays.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Cuenta'), h('th', null, 'Nota'), h('th', { class: 'r' }, 'Importe'))),
          h('tbody', null, pays.slice(0, 50).map(m => h('tr', null, h('td', { class: 'num small' }, fmtDate(m.date)), h('td', { class: 'small' }, accName(m.accountId)), h('td', { class: 'small' }, m.notes || '—'), h('td', { class: 'r' }, money(m.amount))))))) : h('p', { class: 'muted small' }, 'Todavía no le pagaste nada.')),
      h('section', { class: 'card' },
        confirming === 'delp-' + p.id
          ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar a ' + p.name + '?'), h('span', { class: 'small' }, 'No se puede deshacer.'),
              h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; if (apply(PV.removeSupplier(state, p.id))) { provUI = { mode: 'list' }; render(); toast('Proveedor borrado'); } } }, 'Sí, borrar'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', id: 'prov-del', onclick: () => { confirming = 'delp-' + p.id; render(); } }, 'Borrar proveedor'))));
  }

  // Reporte de proveedores: lo pagado y lo facturado en el período, y lo que hay que pagar.
  function reportProveedores(back) {
    const [f, to] = periodRange(period);
    const rows = PV.paymentsBySupplier(state, f, to);
    const pay = PV.payables(state, today(), 7);
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, 'Proveedores'))),
      pay.all.length ? h('section', { class: 'card' }, h('h3', null, 'A pagar'),
        h('div', { class: 'stats' }, statMoney('Total que debés', pay.total), statMoney('Vencido', pay.overdue.reduce((t, x) => t + x.due, 0)), statMoney('Vence en 7 días', pay.soon.reduce((t, x) => t + x.due, 0))),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Vence'), h('th', null, 'Proveedor'), h('th', null, 'Factura'), h('th', { class: 'r' }, 'Falta'))),
          h('tbody', null, pay.all.slice(0, 50).map(x => h('tr', null, h('td', { class: 'num small' }, h('span', { class: x.days < 0 ? 'neg' : '' }, fmtDate(x.bill.dueDate))), h('td', null, x.supplier.name), h('td', { class: 'num small' }, x.bill.number || '—'), h('td', { class: 'r' }, money(x.due)))))))) : null,
      h('section', { class: 'card' }, periodPicker(render),
        rows.length ? exportBar('proveedores', () => ({ file: 'proveedores', title: 'Proveedores', subtitle: fmtDate(periodRange(period)[0]) + ' al ' + fmtDate(periodRange(period)[1]),
          cols: [['Proveedor', 'text'], ['Facturó', 'money'], ['Le pagaste', 'money'], ['Pagos', 'num']],
          rows: rows.map(x => [x.name, x.billed || null, x.paid, x.count]),
          total: ['Total', C.round2(rows.reduce((t2, x) => t2 + (x.billed || 0), 0)), C.round2(rows.reduce((t2, x) => t2 + x.paid, 0)), rows.reduce((t2, x) => t2 + x.count, 0)] })) : null,
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Proveedor'), h('th', { class: 'r' }, 'Facturó'), h('th', { class: 'r' }, 'Le pagaste'), h('th', { class: 'r' }, 'Pagos'))),
          h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.name), h('td', { class: 'r' }, x.billed ? money(x.billed) : h('span', { class: 'muted' }, '—')), h('td', { class: 'r' }, money(x.paid)), h('td', { class: 'r num' }, String(x.count)))))))
          : h('p', { class: 'muted' }, 'No hubo compras ni pagos a proveedores en el período.')));
  }

  /* ---------- Stock ---------- */
  let stockUI = { tab: 'articulos', mode: 'list' };
  const articleById = id => (state.articles || []).find(a => a.id === id);
  const rubroName = id => { const r = (state.rubros || []).find(x => x.id === id); return r ? r.name : ''; };
  const looksLikeCode = s => /^[0-9A-Za-z-]{6,}$/.test(s) && /\d/.test(s) && !/\s/.test(s);
  const pct = v => v == null ? '—' : String(v).replace('.', ',') + '%';
  const qtyTxt = v => (Math.round(v * 100) / 100).toString().replace('.', ',');
  const ivaNote = () => C.usesIva(state.business.fiscal) ? ' (sin IVA)' : '';

  function blankArticleDraft(patch) { return { type: 'producto', name: '', code: '', barcode: '', size: '', color: '', unit: 'unidad', rubroId: stockUI.rubro || null, supplierId: null, cost: '', priceMode: 'recargo', markup: '', price: '', minStock: '', initialQty: '', ...(patch || {}) }; }
  function openArticle(a) { stockUI = { tab: 'articulos', mode: 'ficha', id: a.id }; flash = null; confirming = null; render(); scrollTop(); }
  function newArticle(patch) { stockUI = { tab: 'articulos', mode: 'nuevo', draft: blankArticleDraft(patch) }; flash = null; render(); scrollTop(); focusLater(patch && patch.barcode ? 'art-name' : 'art-name'); }

  // Caja de "Escaneá o buscá": la pistola escribe el código y aprieta Enter.
  function scanBox({ id, placeholder, onArticle, onUnknown, type }) {
    return picker({ id, placeholder: placeholder || 'Escaneá el código o escribí la descripción', label: 'Escaneá o buscá un artículo',
      search: q => { const ex = S.findByCode(state, q); const res = S.search(state, q, { type }); return ex && !res.includes(ex) ? [ex, ...res] : res; },
      name: a => a.name, meta: a => [a.code, a.barcode, a.size ? 'Talle ' + a.size : '', a.color, 'Stock ' + qtyTxt(S.stockOf(state, a.id))].filter(Boolean).join(' · '),
      onPick: onArticle, onCreate: onUnknown ? txt => onUnknown(txt) : null, createText: '＋ No está cargado: crear «{n}»',
      exact: q => { const a = S.findByCode(state, q); return a && a.active !== false && (!type || a.type === type) ? a : null; },
      emptyText: q => 'No encontré «' + q + '». Si es un código nuevo, cargalo en Stock → Nuevo artículo.' });
  }

  // Al importar artículos: elegir un rubro para todos los de la planilla.
  function importRubroAll(u) {
    const rs = state.rubros || [];
    const pickR = id => { stockUI = { ...stockUI, rubroAll: id }; render(); };
    const addNew = () => { const r = S.addRubro(state, stockUI.newRubro); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } stockUI = { ...stockUI, rubroAll: r.rubro.id, newRubro: '' }; flash = null; if (r.existed) render(); else set(r.state); };
    return h('section', { class: 'card' }, h('h3', null, '¿De qué rubro son todos?'),
      h('p', { class: 'muted small' }, 'Tocá el rubro y todos los artículos de la planilla quedan en ese rubro.' + (u.columns.rubro != null ? ' Si no elegís ninguno, se usa la columna de rubro de la planilla.' : '')),
      h('div', { class: 'chips' },
        rs.map(x => h('button', { type: 'button', id: 'imp-rub-' + x.id, class: 'chip toggle', 'aria-pressed': String(stockUI.rubroAll === x.id), onclick: () => pickR(x.id) }, x.name)),
        h('button', { type: 'button', id: 'imp-rub-none', class: 'chip toggle', 'aria-pressed': String(!stockUI.rubroAll), onclick: () => pickR(null) }, u.columns.rubro != null ? 'El de la planilla' : 'Sin rubro')),
      h('div', { class: 'row' }, h('input', { id: 'imp-rub-new', type: 'text', value: stockUI.newRubro || '', placeholder: 'Rubro nuevo', 'aria-label': 'Rubro nuevo', style: 'flex:1;min-width:0', oninput: e => { stockUI.newRubro = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addNew(); } } }),
        h('button', { type: 'button', id: 'imp-rub-add', onclick: addNew }, 'Agregar')));
  }

  // Importar artículos: los que ya están cargados se muestran antes, con lo que cambia, para tildar cuáles actualizar.
  function importReviewArticles(plan, u) {
    const ex = plan.items.filter(it => it.match);
    if (!ex.length) return null;
    const upd = patch => { stockUI = { tab: 'articulos', mode: 'importar', ...u, ...patch }; render(); };
    const skip = new Set(u.skip || []), mode = u.qtyMode || 'no', open = !!u.reviewOpen;
    const byName = ex.filter(it => it.match.by === 'descripción').length;
    const val = (lbl, v) => v == null ? '—' : /Costo|Precio/.test(lbl) ? C.formatMoney(v) : String(v);
    const qtyTxt2 = it => { const now = it.match.qtyNow; if (it.qty == null || mode === 'no') return 'Stock: ' + qtyTxt(now) + ' (no se toca)'; const to = mode === 'sumar' ? C.round2(now + it.qty) : it.qty; return 'Stock: ' + qtyTxt(now) + ' → ' + qtyTxt(to) + (mode === 'sumar' ? ' (+' + qtyTxt(it.qty) + ')' : ' (conteo)'); };
    return h('section', { class: 'card', id: 'imp-existentes' },
      h('div', { class: 'row between', style: 'align-items:center;gap:10px' },
        h('div', { class: 'stack', style: 'gap:2px' }, h('h3', { style: 'margin:0' }, 'Ya están cargados: ' + ex.length),
          h('span', { class: 'small muted' }, 'No se duplican: se actualizan los que dejes tildados' + (skip.size ? ' (' + (ex.length - skip.size) + ' de ' + ex.length + ')' : '') + '.'),
          byName ? h('span', { class: 'small warn-text', id: 'imp-por-nombre' }, plural(byName, 'coincide', 'coinciden') + ' solo por descripción: revisalos antes de importar.') : null),
        h('button', { type: 'button', class: open ? '' : 'primary', id: 'imp-ex-ver', onclick: () => upd({ reviewOpen: !open }) }, open ? 'Ocultar' : 'Ver la lista')),
      h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, '¿Qué hacemos con la cantidad de la planilla en los que ya están?'),
        h('div', { class: 'chips', id: 'imp-qty-mode' }, [['no', 'No tocar el stock'], ['sumar', 'Sumar (entró mercadería)'], ['reemplazar', 'Reemplazar (es un conteo)']].map(([k, l]) =>
          h('button', { type: 'button', class: 'chip toggle', id: 'imp-qty-' + k, 'aria-pressed': String(mode === k), onclick: () => upd({ qtyMode: k }) }, l)))),
      open ? h('div', { class: 'stack', id: 'imp-ex-lista', style: 'gap:6px' },
        h('div', { class: 'row', style: 'gap:8px' },
          h('button', { type: 'button', class: 'ghost', id: 'imp-ex-todos', onclick: () => upd({ skip: [] }) }, 'Tildar todos'),
          h('button', { type: 'button', class: 'ghost', id: 'imp-ex-ninguno', onclick: () => upd({ skip: ex.map(it => it.row) }) }, 'Destildar todos')),
        ex.map(it => { const on = !skip.has(it.row);
          return h('label', { class: 'imp-ex-item' + (it.match.by === 'descripción' ? ' warn' : ''), 'data-row': it.row, style: 'display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid var(--line)' },
            h('input', { type: 'checkbox', id: 'imp-ex-' + it.row, checked: on, style: 'margin-top:4px', onchange: () => { const n2 = new Set(skip); if (on) n2.add(it.row); else n2.delete(it.row); upd({ skip: [...n2] }); } }),
            h('span', { class: 'stack', style: 'gap:2px' },
              h('strong', null, it.match.name, it.match.code ? h('span', { class: 'small muted num', style: 'font-weight:450' }, ' · ' + it.match.code) : null),
              h('span', { class: 'small ' + (it.match.by === 'descripción' ? 'warn-text' : 'muted') }, 'Coincide por ' + it.match.by + (it.match.by === 'descripción' && it.name !== it.match.name ? ' («' + it.name + '» en la planilla)' : '')),
              h('span', { class: 'small' }, it.match.changes.length ? it.match.changes.map(c => c.label + ': ' + val(c.label, c.from) + ' → ' + val(c.label, c.to)).join(' · ') : 'Sin cambios de precio ni datos'),
              h('span', { class: 'small muted' }, qtyTxt2(it)))); }),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'imp-ex-ocultar', onclick: () => upd({ reviewOpen: false }) }, 'Ocultar'))) : null);
  }

  function viewStock() {
    if (stockUI.mode === 'ficha' || stockUI.mode === 'nuevo') return viewArticleCard();
    if (stockUI.mode === 'importar') return importWizard({ ui: stockUI, setUi: u => { stockUI = { tab: 'articulos', mode: 'importar', ...u }; }, title: 'Importar artículos', noun: 'artículos', kind: 'articulos', fields: S.IMPORT_FIELDS,
      detect: rows => S.detectColumns(rows), plan: (rows, hr, cols) => { const p = S.planImport(state, rows, hr, cols); const rn = stockUI.rubroAll && rubroName(stockUI.rubroAll); return p.ok && rn ? { ...p, items: p.items.map(it => ({ ...it, rubro: rn })) } : p; },
      extra: u => importRubroAll(u), review: (plan, u) => importReviewArticles(plan, u), applyPlan: (plan, u) => S.applyImport(state, plan, { date: today(), qtyMode: (u && u.qtyMode) || 'no', skip: (u && u.skip) || [] }),
      cols: [['Código', 'code'], ['Descripción', 'name'], ['Rubro', 'rubro'], ['Proveedor', 'supplier'], ['Stock', 'qty'], ['Costo', 'cost'], ['Venta', 'price']],
      onBack: () => { stockUI = { tab: 'articulos', mode: 'list' }; flash = null; render(); }, onDone: () => { stockUI = { tab: 'articulos', mode: 'list' }; render(); } });
    const tabs = [['articulos', 'Artículos'], ['compras', 'Compras'], ['rubros', 'Rubros'], ['conteo', 'Conteo de stock']];
    const body = { articulos: stockArticles, compras: stockCompras, rubros: stockRubros, conteo: stockCount }[stockUI.tab] || stockArticles;
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Stock'), h('h1', null, (state.articles || []).length ? plural(state.articles.length, 'artículo', 'artículos') : 'Tu stock')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'art-import', onclick: () => { stockUI = { tab: 'articulos', mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', class: 'primary', id: 'art-new', onclick: () => newArticle() }, 'Nuevo artículo'))),
      h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { type: 'button', role: 'tab', id: 'stab-' + k, 'aria-selected': String(stockUI.tab === k), onclick: () => { stockUI = { tab: k, mode: 'list' }; flash = null; confirming = null; render(); } }, l))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      body());
  }

  function stockArticles() {
    const st = S.stockMap(state);
    const sm = S.summary(state);
    const all = (state.articles || []).filter(a => a.active || stockUI.showInactive);
    const types = new Set(all.map(a => a.type));
    const byType = stockUI.type ? all.filter(a => a.type === stockUI.type) : all;
    const rubs = (state.rubros || []).filter(r => byType.some(a => a.rubroId === r.id));
    const inRubro = stockUI.rubro ? byType.filter(a => a.rubroId === stockUI.rubro) : byType;
    const provIds = [...new Set(inRubro.map(a => a.supplierId).filter(Boolean))];
    const preEst = stockUI.prov ? inRubro.filter(a => a.supplierId === stockUI.prov) : inRubro;
    const estOf = a => S.stockStatus(a, st.get(a.id) || 0);
    const estCount = k => preEst.filter(a => estOf(a) === k).length;
    const list = (stockUI.est ? preEst.filter(a => estOf(a) === stockUI.est) : preEst).slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const sf = stockUI.type || stockUI.rubro || stockUI.prov ? S.summary(state, { type: stockUI.type, rubroId: stockUI.rubro, supplierId: stockUI.prov }) : sm;
    const filt = [stockUI.type ? 'Tipo: ' + S.TYPES[stockUI.type] : '', stockUI.rubro ? 'Rubro: ' + rubroName(stockUI.rubro) : '', stockUI.prov ? 'Proveedor: ' + ((supplierById(stockUI.prov) || {}).name || '') : ''].filter(Boolean);
    const chip = (id, label, on, fn) => h('button', { type: 'button', id, class: 'chip toggle', 'aria-pressed': String(on), onclick: fn }, label);
    const showList = !!(stockUI.type || stockUI.rubro || stockUI.prov || stockUI.est || stockUI.showAll);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'card' },
        h('label', { class: 'field', for: 'art-scan' }, 'Escaneá o buscá', h('span', { class: 'hint' }, 'Con la pistola: poné el cursor acá y pasá el código. También busca por descripción o código.')),
        scanBox({ id: 'art-scan', onArticle: openArticle, onUnknown: txt => newArticle(looksLikeCode(txt) ? { barcode: txt } : { name: txt }) })),
      h('section', { class: 'card' },
        filt.length ? h('div', { class: 'row', id: 'stock-filtro' }, h('span', { class: 'pill' }, filt.join(' · ')), h('span', { class: 'small muted' }, 'Los números son solo de esto. Tocá «Todos» para ver el total.')) : null,
        h('div', { class: 'stats', id: 'stock-stats' }, stat('Unidades en stock', qtyTxt(sf.units)), statMoney('Valor a costo' + ivaNote(), sf.atCost), statMoney('Valor a precio de venta', sf.atPrice), statMoney('Ganancia bruta si se vende todo', sf.potentialGain)),
        sm.low.length ? h('div', { class: 'msg warn' }, h('strong', null, 'Stock bajo: '), sm.low.slice(0, 6).map(x => x.article.name + ' (' + qtyTxt(x.qty) + ')').join(', ') + (sm.low.length > 6 ? '…' : '') + '.') : null,
        sm.negative.length ? h('div', { class: 'msg error' }, h('strong', null, 'Stock en negativo: '), sm.negative.slice(0, 6).map(x => x.article.name + ' (' + qtyTxt(x.qty) + ')').join(', ') + '. Revisá con un conteo.') : null),
      h('section', { class: 'card' },
        types.size > 1 ? h('div', { class: 'chips' }, chip('ty-all', 'Todo', !stockUI.type, () => { stockUI = { ...stockUI, type: null, rubro: null, prov: null }; render(); }),
          Object.entries(S.TYPES).map(([k, l]) => chip('ty-' + k, l, stockUI.type === k, () => { stockUI = { ...stockUI, type: k, rubro: null, prov: null }; render(); }))) : null,
        rubs.length ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Rubro'),
          h('div', { class: 'chips' }, chip('rb-all', 'Todos', !stockUI.rubro, () => { stockUI = { ...stockUI, rubro: null, prov: null }; render(); }),
            rubs.map(r => chip('rb-' + r.id, r.name, stockUI.rubro === r.id, () => { stockUI = { ...stockUI, rubro: r.id, prov: null }; render(); })))) : null,
        stockUI.rubro && provIds.length ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Proveedor'),
          h('div', { class: 'chips' }, chip('pv-all', 'Todos', !stockUI.prov, () => { stockUI = { ...stockUI, prov: null }; render(); }),
            provIds.map(id => chip('pv-' + id, (supplierById(id) || {}).name || '—', stockUI.prov === id, () => { stockUI = { ...stockUI, prov: id }; render(); })))) : null,
        all.length ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Estado'),
          h('div', { class: 'chips' }, chip('est-all', 'Todos', !stockUI.est, () => { stockUI = { ...stockUI, est: null }; render(); }),
            [['bajo', 'Bajo el mínimo'], ['sin', 'Sin stock'], ['sobre', 'Sobre el máximo']].map(([k, l]) => chip('est-' + k, l + ' (' + estCount(k) + ')', stockUI.est === k, () => { stockUI = { ...stockUI, est: stockUI.est === k ? null : k }; render(); })))) : null,
        all.length && !showList ? h('div', { class: 'row between', id: 'stock-hidden' }, h('span', { class: 'small muted' }, 'Buscá un artículo arriba o tocá un filtro para ver la lista.'), h('button', { type: 'button', id: 'stock-all', onclick: () => { stockUI = { ...stockUI, showAll: true }; render(); } }, 'Ver todos (' + all.length + ')'))
        : !all.length ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no cargaste artículos'), h('p', null, 'Importalos desde el Excel de tu lista de precios o de tu sistema, o cargalos uno por uno con «Nuevo artículo». Con la pistola, escaneá un código que no esté cargado y Cadelo te ofrece crearlo.'))
          : [stockUI.showAll ? h('div', { class: 'row between' }, h('span', { class: 'small muted' }, 'Lista completa: ' + plural(list.length, 'artículo', 'artículos')), h('button', { type: 'button', id: 'stock-hide', onclick: () => { stockUI = { ...stockUI, showAll: false }; render(); } }, 'Ocultar la lista')) : null,
            exportBar('stock', () => ({ file: 'stock', title: 'Stock', subtitle: [stockUI.rubro ? rubroName(stockUI.rubro) : '', stockUI.prov ? ((supplierById(stockUI.prov) || {}).name || '') : ''].filter(Boolean).join(' · '),
              cols: [['Código', 'text'], ['Descripción', 'text'], ['Rubro', 'text'], ['Stock', 'num'], ['Mín.', 'num'], ['Máx.', 'num'], ['Estado', 'text'], ['Costo', 'money'], ['Venta', 'money'], ['Total a costo', 'money'], ['Total a venta', 'money'], ['Ganancia', 'pct']],
              rows: list.map(a => { const qp = Math.max(st.get(a.id) || 0, 0); return [a.barcode || a.code, a.name, rubroName(a.rubroId), st.get(a.id) || 0, a.minStock, a.maxStock, EST_LABEL[estOf(a)], a.cost, a.price, a.cost != null ? C.round2(qp * a.cost) : null, a.price != null ? C.round2(qp * a.price) : null, S.margin(a.cost, a.price).markup]; }),
              total: (() => { let u = 0, tc = 0, tv = 0; for (const a of list) { const qp = Math.max(st.get(a.id) || 0, 0); u += qp; if (a.cost != null) tc += qp * a.cost; if (a.price != null) tv += qp * a.price; } return ['', 'Total (' + plural(list.length, 'artículo', 'artículos') + ')', '', u, null, null, '', null, null, C.round2(tc), C.round2(tv), null]; })() })),
            h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
            h('thead', null, h('tr', null, h('th', null, 'Código'), h('th', null, 'Descripción'), h('th', null, 'Rubro'), h('th', { class: 'r' }, 'Stock'), h('th', null, 'Estado'), h('th', { class: 'r', style: 'white-space:nowrap' }, 'Mín./Máx.'), h('th', { class: 'r' }, 'Costo'), h('th', { class: 'r' }, 'Venta'), h('th', { class: 'r' }, 'Total a costo'), h('th', { class: 'r' }, 'Total a venta'), h('th', { class: 'r' }, 'Ganancia bruta'))),
            h('tbody', null, list.slice(0, listLimit).map(a => { const q = st.get(a.id) || 0; const mg = S.margin(a.cost, a.price); const qp = Math.max(q, 0);
              return h('tr', { tabindex: '0', onclick: () => openArticle(a), onkeydown: e => { if (e.key === 'Enter') openArticle(a); } },
                h('td', { class: 'num small' }, a.barcode || a.code, a.barcode ? h('div', { class: 'small muted' }, a.code) : null), h('td', null, h('strong', null, a.name), !a.active ? h('span', { class: 'tag' }, 'De baja') : null, a.type === 'material' && types.size > 1 ? h('span', { class: 'tag' }, 'Material') : null),
                h('td', { class: 'small' }, rubroName(a.rubroId) || h('span', { class: 'muted' }, '—')),
                h('td', { class: 'r num' }, h('span', { class: q < 0 ? 'neg' : '' }, qtyTxt(q))),
                h('td', null, estPill(estOf(a))),
                h('td', { class: 'r num small', style: 'white-space:nowrap' }, a.minStock == null && a.maxStock == null ? h('span', { class: 'muted' }, '—') : (a.minStock == null ? '—' : qtyTxt(a.minStock)) + ' / ' + (a.maxStock == null ? '—' : qtyTxt(a.maxStock))),
                h('td', { class: 'r' }, a.cost != null ? money(a.cost) : h('span', { class: 'muted' }, '—')), h('td', { class: 'r' }, a.price != null ? money(a.price) : h('span', { class: 'muted' }, '—')),
                h('td', { class: 'r' }, a.cost != null ? money(C.round2(qp * a.cost)) : h('span', { class: 'muted' }, '—')), h('td', { class: 'r' }, a.price != null ? money(C.round2(qp * a.price)) : h('span', { class: 'muted' }, '—')),
                h('td', { class: 'r num small' }, pct(mg.markup))); })),
            (() => { let u = 0, tc = 0, tv = 0; for (const a of list) { const qp = Math.max(st.get(a.id) || 0, 0); u += qp; if (a.cost != null) tc += qp * a.cost; if (a.price != null) tv += qp * a.price; }
              return h('tfoot', null, h('tr', { id: 'stock-totals' }, h('td', null, ''), h('td', null, h('strong', null, 'Total (' + plural(list.length, 'artículo', 'artículos') + ')')), h('td', null, ''),
                h('td', { class: 'r num' }, h('strong', null, qtyTxt(u))), h('td', null, ''), h('td', null, ''), h('td', null, ''), h('td', null, ''),
                h('td', { class: 'r' }, h('strong', null, money(C.round2(tc)))), h('td', { class: 'r' }, h('strong', null, money(C.round2(tv)))), h('td', null, ''))); })()))],
        showList && list.length > listLimit ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { listLimit += 100; render(); } }, 'Mostrar más (' + (list.length - listLimit) + ' restantes)')) : null,
        all.length && showList ? h('p', { class: 'small muted' }, 'Ganancia: cuánto le sumás al costo (recargo). Tocá un artículo para ver su ficha y sus movimientos.') : null),
      all.length ? limitsCard() : null,
      resetStockCard());
  }

  const EST_LABEL = { sin: 'Sin stock', bajo: 'Bajo el mínimo', ok: 'Bien', sobre: 'Sobre el máximo' };
  function estPill(k) { return h('span', { class: 'pill ' + ({ sin: 'pill-bad', bajo: 'pill-warn', sobre: 'pill-sobre', ok: 'pill-ok' }[k]) }, EST_LABEL[k]); }
  // Mínimo y máximo para muchos artículos a la vez (un rubro o todos).
  let limUI = { rubro: null, min: '', max: '' };
  function limitsCard() {
    const rs = (state.rubros || []).filter(r => (state.articles || []).some(a => a.active && a.rubroId === r.id));
    const go = () => { const r = S.setLimitsBulk(state, { rubroId: limUI.rubro, min: limUI.min, max: limUI.max }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } const n = r.count; limUI = { ...limUI, min: '', max: '' }; flash = null; set(r.state); toast('Listo: mínimo y máximo en ' + plural(n, 'artículo', 'artículos')); };
    return h('details', { class: 'card flat', id: 'stock-limits', open: limUI.open || null, ontoggle: e => { limUI.open = e.target.open; } }, h('summary', null, 'Poner mínimo y máximo a muchos artículos'),
      h('p', { class: 'small' }, 'Elegí el rubro, poné el mínimo y el máximo, y se aplica a todos sus artículos. Después corregís en la ficha los que sean distintos. Lo que dejes vacío no se toca.'),
      h('div', { class: 'chips' }, h('button', { type: 'button', id: 'lim-all', class: 'chip toggle', 'aria-pressed': String(!limUI.rubro), onclick: () => { limUI.rubro = null; render(); } }, 'Todos los artículos'),
        rs.map(r => h('button', { type: 'button', id: 'lim-rb-' + r.id, class: 'chip toggle', 'aria-pressed': String(limUI.rubro === r.id), onclick: () => { limUI.rubro = r.id; render(); } }, r.name))),
      h('div', { class: 'grid2' },
        h('label', { class: 'field', for: 'lim-min' }, 'Stock mínimo', h('input', { id: 'lim-min', type: 'text', inputmode: 'decimal', value: limUI.min, oninput: e => { limUI.min = e.target.value; } })),
        h('label', { class: 'field', for: 'lim-max' }, 'Stock máximo', h('input', { id: 'lim-max', type: 'text', inputmode: 'decimal', value: limUI.max, oninput: e => { limUI.max = e.target.value; } }))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'lim-go', onclick: go }, 'Aplicar a ' + (limUI.rubro ? rubroName(limUI.rubro) : 'todos'))));
  }

  // Empezar el stock de cero (por ejemplo, después de una prueba). Pide confirmación.
  function resetStockCard() {
    const na = (state.articles || []).length, nr = (state.rubros || []).length, np = (state.purchases || []).length;
    if (!na && !nr && !np) return null;
    const what = [na ? plural(na, 'artículo', 'artículos') : '', nr ? plural(nr, 'rubro', 'rubros') : '', np ? plural(np, 'compra', 'compras') + ' (con su pago o su deuda al proveedor)' : ''].filter(Boolean).join(', ');
    return h('details', { class: 'card flat', id: 'stock-reset', open: confirming === 'stock-reset' }, h('summary', null, 'Empezar el stock de cero'),
      h('p', { class: 'small' }, 'Se borra todo lo de Stock: ' + what + ', y los movimientos y conteos. Los remitos, clientes y la caja (salvo el pago de esas compras) no se tocan. No se puede deshacer: si querés, descargá antes un respaldo.'),
      confirming === 'stock-reset'
        ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'stock-reset-yes', onclick: () => { confirming = null; const r = S.resetStock(state); stockUI = { tab: 'articulos', mode: 'list' }; if (apply(r)) toast('Stock en cero: se borraron ' + what); } }, 'Sí, borrar todo el stock'),
          h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar'))
        : h('button', { type: 'button', class: 'danger', id: 'stock-reset-go', onclick: () => { confirming = 'stock-reset'; render(); } }, 'Borrar todo el stock'));
  }

  /* ---------- Etiquetas con código de barras (Brother QL-800, rollo 17 × 54 mm) ---------- */
  let lblUI = null; // { items: [{ id, qty }], from }
  // Abre la ventana de etiquetas. Si un artículo no tiene código de barras, se lo arma (con permiso de Stock).
  function openLabels(items, from) {
    const mod = canArea('stock', 'mod');
    const ok = items.filter(it => { const a = articleById(it.id); return a && (a.barcode || mod); });
    const seen = new Set(); const list = [];
    for (const it of ok) { if (seen.has(it.id)) { list.find(x => x.id === it.id).qty += it.qty; continue; } seen.add(it.id); list.push({ id: it.id, qty: Math.max(1, it.qty) }); }
    if (!list.length) { toast('No hay artículos con código para imprimir.'); return; }
    const r = LB.ensureBarcodes(state, list.map(x => x.id));
    lblUI = { items: list.map(x => ({ ...x, qty: String(Math.min(LB.MAX_LABELS, x.qty)) })), from: from || '', made: r.made };
    if (r.made.length) set(r.state); else render();
  }
  function svgBars(code) {
    const b = LB.bars(code);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    if (!b) return svg;
    svg.setAttribute('viewBox', '0 0 ' + b.width + ' 10'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('aria-hidden', 'true');
    for (const x of b.bars) { const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', x.x); r.setAttribute('y', 0); r.setAttribute('width', x.w); r.setAttribute('height', 10); r.setAttribute('fill', '#000'); svg.append(r); }
    return svg;
  }
  function labelEl(a) {
    const l = LB.labelOf(a);
    return h('div', { class: 'lbl' + (l.price ? '' : ' noprice') }, h('div', { class: 'n' }, l.name), h('div', { class: 'r' }, svgBars(l.code), l.price ? h('div', { class: 'p' }, l.price) : null), h('div', { class: 'c' }, l.code));
  }
  function printLabels(list) {
    document.getElementById('print-labels')?.remove(); document.getElementById('lbl-page')?.remove();
    const box = h('div', { id: 'print-labels' });
    // La Brother toma el DK-1204 parado (17 mm de ancho × 54 mm de largo): cada hoja va parada y la etiqueta, girada.
    for (const it of list) for (let i = 0; i < it.qty; i++) box.append(h('div', { class: 'lbl-hoja' }, labelEl(it.a)));
    const st = h('style', { id: 'lbl-page' }, '@page{size:' + LB.SIZE.h + 'mm ' + LB.SIZE.w + 'mm;margin:0}');
    document.head.append(st); document.body.append(box); document.body.classList.add('printing-labels');
    const done = () => { document.body.classList.remove('printing-labels'); box.remove(); st.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch (e) { toast('No se pudo abrir la impresión.'); } setTimeout(done, 1500); }, 50);
  }
  // Copia un texto (el número de remito de la carga) para pegarlo en el despacho, la bolsa o un WhatsApp.
  async function copyText(text, ok) {
    try { await navigator.clipboard.writeText(text); toast(ok || 'Copiado'); }
    catch (e) { try { const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select(); const done = document.execCommand('copy'); ta.remove(); toast(done ? (ok || 'Copiado') : 'No se pudo copiar: anotalo a mano'); } catch (e2) { toast('No se pudo copiar: anotalo a mano'); } }
  }
  // Etiqueta para la bolsa de una carga (misma Brother y mismo rollo que las de los artículos).
  function bagLabelEl(number, name) {
    const l = LB.bagLabelOf(number, name);
    return h('div', { class: 'lbl bolsa noprice' }, h('div', { class: 'n' }, l.number), h('div', { class: 'r' }, l.code ? svgBars(l.code) : null), h('div', { class: 'c' }, l.name));
  }
  function printBagLabel(number, name) {
    if (!number) { toast('La carga todavía no tiene número.'); return; }
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) toast('La Brother va por cable a la compu: imprimila desde ahí.');
    document.getElementById('print-labels')?.remove(); document.getElementById('lbl-page')?.remove();
    const box = h('div', { id: 'print-labels' }, h('div', { class: 'lbl-hoja' }, bagLabelEl(number, name)));
    const st = h('style', { id: 'lbl-page' }, '@page{size:' + LB.SIZE.h + 'mm ' + LB.SIZE.w + 'mm;margin:0}');
    document.head.append(st); document.body.append(box); document.body.classList.add('printing-labels');
    const done = () => { document.body.classList.remove('printing-labels'); box.remove(); st.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch (e) { toast('No se pudo abrir la impresión.'); } setTimeout(done, 1500); }, 50);
  }
  // Botones del número de la carga: copiar y etiqueta para la bolsa.
  const cargaNumButtons = (px, number, name) => [
    h('button', { type: 'button', class: 'primary', id: px + '-copiar', onclick: () => copyText(number, 'Número copiado: ' + number) }, 'Copiar número'),
    h('button', { type: 'button', id: px + '-etiqueta', onclick: () => printBagLabel(number, name) }, 'Etiqueta para la bolsa')];

  function labelDialog() {
    const L = lblUI;
    const close = () => { lblUI = null; render(); };
    const rows = L.items.map(it => ({ it, a: articleById(it.id) })).filter(x => x.a);
    const total = rows.reduce((t, x) => t + LB.cleanQty(x.it.qty), 0);
    const phone = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    const go = () => {
      const list = rows.map(x => ({ a: articleById(x.it.id), qty: LB.cleanQty(x.it.qty) })).filter(x => x.a && x.a.barcode && x.qty);
      if (!list.length) { toast('Poné cuántas etiquetas querés.'); return; }
      if (total > LB.MAX_LABELS) { toast('Son muchas: hasta ' + LB.MAX_LABELS + ' por vez.'); return; }
      printLabels(list);
    };
    return h('div', { class: 'lbl-overlay', id: 'lbl-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Etiquetas para imprimir', onclick: e => { if (e.target.id === 'lbl-dialog') close(); } },
      h('section', { class: 'card' },
        h('div', { class: 'row between' }, h('h3', { style: 'margin:0' }, 'Etiquetas para imprimir', L.from ? h('span', { class: 'muted small', style: 'font-weight:450' }, ' · ' + L.from) : null), h('button', { type: 'button', id: 'lbl-close', onclick: close }, 'Ocultar')),
        h('p', { class: 'small muted' }, 'Rollo DK-11204 o compatible DK 1204 (17 × 54 mm) en la QL-800. Sale parada, como la toma la Brother.'),
        L.made && L.made.length ? h('div', { class: 'msg ok', id: 'lbl-made' }, (L.made.length === 1 ? 'Se le armó código de barras a ' + L.made[0].name + ': ' + L.made[0].code : 'Se les armó código de barras a ' + L.made.length + ' artículos que no tenían') + '. Ya queda guardado en su ficha.') : null,
        phone ? h('div', { class: 'msg warn', id: 'lbl-phone' }, 'La Brother QL-800 va por cable a la compu: imprimí desde ahí. Desde el celu podés ver cómo quedan.') : null,
        h('div', { class: 'lbl-prev', id: 'lbl-preview' }, rows.length ? labelEl(rows[0].a) : null),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', null, 'Código'), h('th', { class: 'r' }, 'Etiquetas'), h('th', null, ''))),
          h('tbody', null, rows.map((x, i) => h('tr', null, h('td', null, LB.labelOf(x.a).name, x.a.price == null ? h('div', { class: 'small muted' }, 'Sin precio de venta: sale sin precio') : null), h('td', { class: 'num small' }, x.a.barcode),
            h('td', { class: 'r' }, h('input', { id: 'lbl-q-' + i, type: 'text', inputmode: 'numeric', value: x.it.qty, style: 'max-width:80px;text-align:right', 'aria-label': 'Cuántas etiquetas de ' + x.a.name, oninput: e => { x.it.qty = e.target.value; }, onchange: () => render() })),
            h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar', id: 'lbl-rm-' + i, onclick: () => { L.items = L.items.filter(y => y !== x.it); if (!L.items.length) lblUI = null; render(); } }, '×'))))))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'lbl-print', onclick: go }, 'Imprimir ' + plural(total, 'etiqueta', 'etiquetas')), h('button', { type: 'button', id: 'lbl-cancel', onclick: close }, 'Cancelar')),
        h('details', { class: 'small', id: 'lbl-help' }, h('summary', null, 'Cómo imprimir en la Brother (la primera vez)'),
          h('ol', null,
            h('li', null, 'Imprimí desde la compu que tiene la Brother QL-800 conectada, con su programa (driver) instalado.'),
            h('li', null, 'En la ventana de imprimir, en «Destino», elegí la Brother QL-800.'),
            h('li', null, 'En «Más opciones»: tamaño de papel «17mm x 54mm» (DK-1204), diseño «Vertical», márgenes «Ninguno» y escala 100 %.'),
            h('li', null, 'Si la impresora tiene prendida la luz verde «Editor Lite», dejá apretado ese botón hasta que se apague: con esa luz prendida no imprime desde la compu.'),
            h('li', null, 'Mirá la vista previa: una etiqueta por hoja. Imprimí primero una de prueba y pasale la pistola.')))));
  }

  function viewArticleCard() {
    const isNew = stockUI.mode === 'nuevo';
    const a = isNew ? null : articleById(stockUI.id);
    if (!isNew && !a) { stockUI = { tab: 'articulos', mode: 'list' }; return viewStock(); }
    if (!isNew && !stockUI.edit) return viewArticleRead(a);
    if (!isNew && (!stockUI.draft || stockUI.draftFor !== a.id)) {
      stockUI = { ...stockUI, draftFor: a.id, dirty: false, draft: { ...a, cost: a.cost == null ? '' : C.formatMoney(a.cost).replace('$ ', ''), price: a.price == null ? '' : C.formatMoney(a.price).replace('$ ', ''), markup: a.markup == null ? '' : String(a.markup).replace('.', ','), minStock: a.minStock == null ? '' : String(a.minStock), maxStock: a.maxStock == null ? '' : String(a.maxStock) } };
    }
    const d = stockUI.draft;
    const touch = () => { if (!stockUI.dirty) { stockUI.dirty = true; render(); } };
    const field = (f, label, hint, attrs, rerender) => h('label', { class: 'field', for: 'art-' + f }, label, hint ? h('span', { class: 'hint' }, hint) : null,
      h('input', { id: 'art-' + f, type: 'text', value: d[f] == null ? '' : d[f], ...(attrs || {}), oninput: e => { d[f] = e.target.value; touch(); }, onchange: rerender ? () => render() : null }));
    const cost = C.parseMoney(d.cost);
    const markup = d.markup === '' ? null : Number(String(d.markup).replace(',', '.'));
    const price = d.priceMode === 'recargo' ? S.priceFromMarkup(cost, Number.isFinite(markup) ? markup : null) : C.parseMoney(d.price);
    const mg = S.margin(cost, price);
    const back = () => { if (stockUI.dirty && !isNew) { stockUI = { ...stockUI, leaving: true }; render(); return; } stockUI = isNew ? { tab: 'articulos', mode: 'list', rubro: stockUI.rubro } : { ...stockUI, edit: false, draft: null, dirty: false, leaving: false }; flash = null; confirming = null; render(); };
    const save = again => {
      const data = { ...d, markup: d.markup === '' ? null : d.markup };
      const r = isNew ? S.addArticle(state, data, today()) : S.updateArticle(state, a.id, data);
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return false; }
      flash = null; set(r.state);
      if (isNew && again) { stockUI = { tab: 'articulos', mode: 'nuevo', draft: blankArticleDraft({ rubroId: d.rubroId, supplierId: d.supplierId, type: d.type, priceMode: d.priceMode, markup: d.markup }) }; render(); focusLater('art-name'); toast('Artículo guardado: ' + r.article.code); }
      else if (isNew) { openArticle(r.article); toast('Artículo guardado: ' + r.article.code); }
      else { stockUI = { ...stockUI, edit: false, dirty: false, draft: null, leaving: false }; render(); toast('Cambios guardados'); }
      return r.article || true;
    };
    const discard = () => { stockUI = { ...stockUI, edit: false, dirty: false, draft: null, leaving: false }; flash = null; render(); };
    const saveBar = !isNew ? h('div', { class: 'savebar', id: 'art-editbar' }, h('span', null, stockUI.leaving ? 'Tenés cambios sin guardar. ¿Qué hacemos?' : stockUI.dirty ? 'Tenés cambios sin guardar.' : 'Estás modificando el artículo.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'art-save', onclick: () => save() }, 'Guardar cambios'),
        h('button', { type: 'button', id: 'art-cancel', onclick: discard }, stockUI.leaving ? 'Salir sin guardar' : 'Cancelar'))) : null;
    const sp = d.supplierId ? supplierById(d.supplierId) : null;
    const q = a ? S.stockOf(state, a.id) : 0;
    const mv = a ? S.articleMoves(state, a.id) : [];
    const addRub = () => { const inp = document.getElementById('art-newrubro'); const r = S.addRubro(state, inp.value); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } d.rubroId = r.rubro.id; stockUI.dirty = true; flash = null; set(r.state); };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'art-back', onclick: back }, isNew ? '← Volver al stock' : '← Volver a la ficha')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, isNew ? 'Nuevo artículo' : 'Modificar artículo · ' + a.code), h('h1', null, isNew ? (d.name || 'Nuevo artículo') : a.name))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      saveBar,
      h('section', { class: 'card' }, h('h3', null, '¿Para qué es?'),
        h('div', { class: 'chips' }, Object.entries(S.TYPES).map(([k, l]) => h('button', { type: 'button', id: 'art-type-' + k, class: 'chip toggle', 'aria-pressed': String(d.type === k), onclick: () => { d.type = k; stockUI.dirty = true; render(); } }, l))),
        h('p', { class: 'small muted' }, d.type === 'material' ? 'Repuestos e insumos que usás en tus trabajos (por ejemplo, un mecánico o un gasista). Salen del stock en la orden de trabajo.' : 'Lo que vendés tal cual. Sale del stock en el remito.'),
        d.type === 'material' ? h('button', { type: 'button', id: 'art-consumable', class: 'chip toggle', 'aria-pressed': String(!!d.consumable), onclick: () => { d.consumable = !d.consumable; stockUI.dirty = true; render(); } }, 'Insumo chico: se da por usado al comprarlo (cinta, teflón, grasa)') : null),
      h('section', { class: 'card' }, h('h3', null, 'Datos'),
        field('name', 'Descripción', 'Por ejemplo: Remera lisa negra talle M'),
        h('div', { class: 'grid2' },
          field('barcode', 'Código de barras', 'Si trae código, pasá la pistola acá. Si no, dejalo vacío: Cadelo lo arma al tocar «Generar etiqueta»', { inputmode: 'numeric', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); focusLater('art-cost'); } } }),
          field('code', 'Código interno', isNew ? 'Si lo dejás vacío, Cadelo pone uno (A-0001…)' : null),
          field('unit', 'Unidad', 'Unidad, metro, kilo, litro…'),
          field('size', 'Talle', 'Optativo'),
          field('color', 'Color', 'Optativo'))),
      h('section', { class: 'card' }, h('h3', null, 'Rubro'),
        h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!d.rubroId), onclick: () => { d.rubroId = null; stockUI.dirty = true; render(); } }, 'Sin rubro'),
          (state.rubros || []).map(r => h('button', { type: 'button', id: 'art-rb-' + r.id, class: 'chip toggle', 'aria-pressed': String(d.rubroId === r.id), onclick: () => { d.rubroId = r.id; stockUI.dirty = true; render(); } }, r.name))),
        h('div', { class: 'inline-add' }, h('input', { id: 'art-newrubro', type: 'text', placeholder: 'Rubro nuevo: remeras, buzos, repuestos…', 'aria-label': 'Rubro nuevo', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addRub(); } } }), h('button', { type: 'button', id: 'art-addrubro', onclick: addRub }, 'Agregar rubro'))),
      h('section', { class: 'card' }, h('h3', null, 'Proveedor ', h('span', { class: 'muted small', style: 'font-weight:450' }, '(opcional)')),
        sp ? h('div', { class: 'row between' }, h('div', null, h('strong', null, sp.name), h('div', { class: 'small muted' }, supplierMeta(sp))), h('button', { type: 'button', onclick: () => { d.supplierId = null; stockUI.dirty = true; render(); } }, 'Quitar'))
          : supplierPicker('art-supplier', p => { d.supplierId = p.id; stockUI.dirty = true; render(); }, 'Buscá o creá el proveedor (si no lo cargás, no pasa nada)')),
      h('section', { class: 'card' }, h('h3', null, 'Precio'),
        h('div', { class: 'grid2' }, field('cost', 'Precio de costo' + ivaNote(), 'Lo que te cuesta a vos', { inputmode: 'decimal', class: 'money', placeholder: '$ 0' }, true)),
        h('div', { class: 'chips' },
          h('button', { type: 'button', id: 'art-pm-recargo', class: 'chip toggle', 'aria-pressed': String(d.priceMode === 'recargo'), onclick: () => { d.priceMode = 'recargo'; stockUI.dirty = true; render(); } }, 'Le sumo un % al costo'),
          h('button', { type: 'button', id: 'art-pm-precio', class: 'chip toggle', 'aria-pressed': String(d.priceMode === 'precio'), onclick: () => { if (d.priceMode === 'recargo' && price != null) d.price = C.formatMoney(price).replace('$ ', ''); d.priceMode = 'precio'; stockUI.dirty = true; render(); } }, 'Pongo el precio de venta')),
        d.priceMode === 'recargo' ? h('div', { class: 'grid2' }, field('markup', 'Recargo sobre el costo (%)', 'Por ejemplo: 80', { inputmode: 'decimal' }, true))
          : h('div', { class: 'grid2' }, field('price', 'Precio de venta' + ivaNote(), null, { inputmode: 'decimal', class: 'money', placeholder: '$ 0' }, true)),
        h('div', { class: 'stats' }, statMoney('Precio de venta', price || 0), mg.gain == null ? stat('Ganancia bruta por unidad', '—') : statMoney('Ganancia bruta por unidad', mg.gain),
          stat('Recargo sobre el costo', pct(mg.markup)), stat('Margen bruto', pct(mg.margin))),
        h('p', { class: 'small muted' }, 'Bruto: antes de gastos fijos, sueldos, envíos e impuestos.')),
      h('section', { class: 'card' }, h('h3', null, 'Stock'),
        isNew ? [h('div', { class: 'grid2' }, field('initialQty', 'Cantidad que tenés hoy', 'Stock inicial', { inputmode: 'decimal' })), h('div', { class: 'grid2' }, field('minStock', 'Stock mínimo', 'Te avisa cuando quedan esto o menos (opcional)', { inputmode: 'decimal' }), field('maxStock', 'Stock máximo', 'Hasta cuánto reponer (opcional)', { inputmode: 'decimal' }))]
          : [h('div', { class: 'stats' }, stat('Hay ahora', qtyTxt(q)), a.cost != null ? statMoney('Vale a costo', q > 0 ? q * a.cost : 0) : null),
            sumarStock(a, q),
            h('div', { class: 'grid2' }, field('minStock', 'Stock mínimo', 'Te avisa cuando quedan esto o menos (opcional)', { inputmode: 'decimal' }), field('maxStock', 'Stock máximo', 'Hasta cuánto reponer (opcional)', { inputmode: 'decimal' })),
            mv.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
              h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Movimiento'), h('th', null, 'Detalle'), h('th', { class: 'r' }, 'Cantidad'))),
              h('tbody', null, mv.slice(0, 40).map(m => h('tr', null, h('td', { class: 'num small' }, fmtDate(m.date)), h('td', { class: 'small' }, S.MOVE_KINDS[m.kind]), h('td', { class: 'small muted' }, m.note || '—'),
                h('td', { class: 'r num' }, h('span', { class: m.qty < 0 ? 'neg' : 'pos' }, (m.qty > 0 ? '+' : '') + qtyTxt(m.qty)))))))) : h('p', { class: 'muted small' }, 'Sin movimientos.'),
            h('p', { class: 'small muted' }, 'El stock se mueve solo con las compras, las ventas y las devoluciones. Para corregirlo, usá «Conteo de stock».')]),
      isNew ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'art-create', onclick: () => save(false) }, 'Guardar artículo'), h('button', { type: 'button', id: 'art-create-more', onclick: () => save(true) }, 'Guardar y cargar otro'),
          canArea('stock', 'mod') ? h('button', { type: 'button', id: 'art-create-label', onclick: () => { const q = d.initialQty, u = d.unit; const art = save(false); if (art && art.id) openLabels([{ id: art.id, qty: LB.suggestQty(q, u) }], 'Artículo nuevo'); } }, 'Guardar y generar etiqueta') : null)
        : h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'art-save-b', onclick: () => save() }, 'Guardar cambios'), h('button', { type: 'button', id: 'art-cancel-b', onclick: discard }, 'Cancelar')));
  }

  // Ficha para mirar: todo a la vista, sin poder tocar nada hasta «Modificar datos».
  function viewArticleRead(a) {
    const q = S.stockOf(state, a.id);
    const mv = S.articleMoves(state, a.id);
    const sp = a.supplierId ? supplierById(a.supplierId) : null;
    const mg = S.margin(a.cost, a.price);
    const qtyOr = v => v == null || v === '' ? '—' : qtyTxt(v);
    const edit = () => { stockUI = { ...stockUI, edit: true, draft: null, draftFor: null, dirty: false, leaving: false }; flash = null; render(); scrollTop(); };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { stockUI = { tab: 'articulos', mode: 'list', rubro: stockUI.rubro }; flash = null; confirming = null; render(); } }, '← Volver al stock')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Ficha del artículo · ' + a.code), h('h1', null, a.name, !a.active ? h('span', { class: 'tag', style: 'margin-left:8px' }, 'De baja') : null)),
        h('div', { class: 'row' }, a.barcode || canArea('stock', 'mod') ? h('button', { type: 'button', id: 'art-label', onclick: () => openLabels([{ id: a.id, qty: 1 }], a.code) }, a.barcode ? 'Imprimir etiqueta' : 'Generar etiqueta') : null,
          h('button', { type: 'button', class: 'primary', id: 'art-edit', onclick: edit }, 'Modificar datos'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card', id: 'art-read-stock' }, h('h3', null, 'Stock'),
        h('div', { class: 'stats' }, stat('Hay ahora', qtyTxt(q)), h('div', { class: 'stat' }, h('span', { class: 'stat-v' }, estPill(S.stockStatus(a, q))), h('span', { class: 'stat-l' }, 'Estado')), stat('Mínimo / máximo', qtyOr(a.minStock) + ' / ' + qtyOr(a.maxStock)), a.cost != null ? statMoney('Vale a costo', q > 0 ? q * a.cost : 0) : null), sumarStock(a, q)),
      writeOffCard(a, q),
      h('section', { class: 'card', id: 'art-read-precio' }, h('h3', null, 'Precio'),
        h('div', { class: 'stats' }, a.cost != null ? statMoney('Costo' + ivaNote(), a.cost) : stat('Costo', '—'), a.price != null ? statMoney('Precio de venta' + ivaNote(), a.price) : stat('Precio de venta', '—'),
          mg.gain == null ? stat('Ganancia bruta por unidad', '—') : statMoney('Ganancia bruta por unidad', mg.gain), stat('Recargo sobre el costo', pct(mg.markup)), stat('Margen bruto', pct(mg.margin)))),
      h('section', { class: 'card', id: 'art-read-datos' }, h('h3', null, 'Datos'),
        h('dl', { class: 'kv' },
          h('dt', null, 'Código de barras'), h('dd', { class: 'num' }, a.barcode || '—'),
          h('dt', null, 'Código interno'), h('dd', { class: 'num' }, a.code || '—'),
          h('dt', null, 'Rubro'), h('dd', null, rubroName(a.rubroId) || 'Sin rubro'),
          h('dt', null, 'Proveedor'), h('dd', null, sp ? sp.name : '—'),
          h('dt', null, 'Para qué es'), h('dd', null, S.TYPES[a.type] + (a.type === 'material' && a.consumable ? ' · insumo chico' : '')),
          h('dt', null, 'Unidad'), h('dd', null, a.unit || '—'),
          a.size ? [h('dt', null, 'Talle'), h('dd', null, a.size)] : null,
          a.color ? [h('dt', null, 'Color'), h('dd', null, a.color)] : null)),
      h('section', { class: 'card', id: 'art-read-mov' }, h('h3', null, 'Movimientos'),
        mv.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Movimiento'), h('th', null, 'Detalle'), h('th', { class: 'r' }, 'Cantidad'))),
          h('tbody', null, mv.slice(0, 40).map(m => h('tr', null, h('td', { class: 'num small' }, fmtDate(m.date)), h('td', { class: 'small' }, S.MOVE_KINDS[m.kind]), h('td', { class: 'small muted' }, m.note || '—'),
            h('td', { class: 'r num' }, h('span', { class: m.qty < 0 ? 'neg' : 'pos' }, (m.qty > 0 ? '+' : '') + qtyTxt(m.qty)))))))) : h('p', { class: 'muted small' }, 'Sin movimientos.'),
        h('p', { class: 'small muted' }, 'El stock se mueve con las compras, las ventas, las devoluciones y las bajas de mercadería. Para corregirlo, usá «Conteo de stock».')),
      h('section', { class: 'card' }, h('div', { class: 'row' },
        h('button', { type: 'button', id: 'art-toggle', onclick: () => { if (apply(S.updateArticle(state, a.id, { active: !a.active }))) toast(a.active ? 'Artículo dado de baja' : 'Artículo activo otra vez'); } }, a.active ? 'Dar de baja' : 'Volver a activar'),
        confirming === 'dela-' + a.id
          ? h('span', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; if (apply(S.removeArticle(state, a.id))) { stockUI = { tab: 'articulos', mode: 'list' }; render(); toast('Artículo borrado'); } } }, 'Sí, borrar'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar'))
          : h('button', { type: 'button', class: 'danger', id: 'art-del', onclick: () => { confirming = 'dela-' + a.id; render(); } }, 'Borrar artículo')),
        h('p', { class: 'small muted' }, 'Dado de baja no aparece para vender ni comprar, pero queda su historia.')));
  }

  // «Sumar stock» desde la ficha: pregunta de dónde viene y lleva a Compras o a Conteo con el artículo ya elegido.
  function sumarStock(a, q) {
    if (!canArea('stock', 'mod')) return null;
    const open = stockUI.sumar === a.id;
    const toggle = () => { if (stockUI.edit && stockUI.dirty) { toast('Primero guardá o cancelá los cambios del artículo.'); return; } stockUI = { ...stockUI, sumar: open ? null : a.id }; render(); };
    const toCompra = () => { const cp = newPurchaseDraft(); cp.lines.push({ articleId: a.id, qty: '1', cost: a.cost == null ? '' : C.formatMoney(a.cost).replace('$ ', '') }); stockUI = { tab: 'compras', mode: 'list', sub: 'nueva', cp }; flash = null; render(); scrollTop(); toast('Compra nueva con «' + a.name + '»: poné cantidad, costo y proveedor'); };
    const toConteo = () => { stockUI = { tab: 'conteo', mode: 'list', count: { counts: { [a.id]: '' }, order: [a.id], reason: '', date: today() } }; flash = null; render(); scrollTop(); focusLater('cnt-' + a.id); };
    return h('div', { class: 'stack', id: 'art-sumar', style: 'gap:8px;margin-top:6px' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: open ? '' : 'primary', id: 'art-sumar-btn', onclick: toggle }, open ? 'Ocultar' : 'Sumar stock')),
      open ? h('div', { class: 'stack', id: 'art-sumar-opc', style: 'gap:8px' },
        h('span', { style: 'font-weight:600' }, '¿De dónde viene la mercadería?'),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          h('button', { type: 'button', class: 'primary', id: 'art-sumar-compra', onclick: toCompra }, 'Entró de un proveedor (compra)'),
          h('button', { type: 'button', id: 'art-sumar-conteo', onclick: toConteo }, 'Es una corrección (conteo)')),
        h('p', { class: 'small muted', style: 'margin:0' }, 'Compra: queda el costo y el proveedor. Corrección: ponés lo que hay en el estante (hoy dice ' + qtyTxt(q) + ') y Cadelo ajusta la diferencia con su motivo.')) : null);
  }

  // Baja de mercadería (rotura, robo, regalo…): sale del stock en el momento, con motivo; queda en el reporte de Control.
  function writeOffCard(a, q) {
    const wo = stockUI.wo && stockUI.wo.id === a.id ? stockUI.wo : null;
    const open = () => { stockUI = { ...stockUI, wo: { id: a.id, qty: '1', reason: '', date: today() } }; flash = null; render(); };
    const close = () => { stockUI = { ...stockUI, wo: null }; flash = null; render(); };
    if (!wo) return h('section', { class: 'card', id: 'art-wo' }, h('div', { class: 'row between' }, h('h3', null, 'Baja de mercadería'),
      h('button', { type: 'button', id: 'wo-open', onclick: open }, 'Dar de baja unidades')),
      h('p', { class: 'small muted' }, 'Para lo que se rompió, se perdió, se regaló o se usó en el negocio. Sale del stock con su motivo.'));
    const go = () => {
      const r = S.writeOff(state, { articleId: a.id, qty: wo.qty, date: wo.date, reason: wo.reason });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      stockUI = { ...stockUI, wo: null }; flash = null; set(r.state); toast('Listo: ' + qtyTxt(Math.abs(r.move.qty)) + ' fuera del stock (' + r.move.note + ')');
    };
    return h('section', { class: 'card', id: 'art-wo' }, h('div', { class: 'row between' }, h('h3', null, 'Baja de mercadería'), h('button', { type: 'button', id: 'wo-hide', onclick: close }, 'Ocultar')),
      h('p', { class: 'small muted' }, 'Hay ahora: ' + qtyTxt(q) + '. ¿Por qué sale?'),
      h('div', { class: 'chips' }, S.WRITE_OFF_REASONS.map(m => h('button', { type: 'button', class: 'chip toggle', id: 'wo-r-' + C.normalizeText(m).replace(/ /g, '-'), 'aria-pressed': String(wo.reason === m), onclick: () => { wo.reason = m; render(); } }, m))),
      h('div', { class: 'grid2' },
        h('label', { class: 'field', for: 'wo-reason' }, 'Motivo', h('input', { id: 'wo-reason', type: 'text', value: wo.reason, placeholder: 'U otro motivo', oninput: e => { wo.reason = e.target.value; } })),
        h('label', { class: 'field', for: 'wo-qty' }, 'Cuántas', h('input', { id: 'wo-qty', type: 'text', inputmode: 'decimal', value: wo.qty, oninput: e => { wo.qty = e.target.value; } })),
        h('label', { class: 'field', for: 'wo-date' }, 'Fecha', h('input', { id: 'wo-date', type: 'date', value: wo.date, onchange: e => { wo.date = e.target.value; } }))),
      a.cost != null ? h('p', { class: 'small muted' }, 'Se pierde a costo ' + C.formatMoney(a.cost) + ' por unidad.') : null,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'wo-go', onclick: go }, 'Sacar del stock'), h('button', { type: 'button', onclick: close }, 'Cancelar')));
  }

  function stockRubros() {
    const add = () => { const inp = document.getElementById('rub-new'); const r = S.addRubro(state, inp.value); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } if (r.existed) { flash = { kind: 'error', text: 'Ya existe ese rubro.' }; render(); return; } flash = null; set(r.state); focusLater('rub-new'); };
    const count = id => (state.articles || []).filter(a => a.rubroId === id).length;
    return h('section', { class: 'card' }, h('h3', null, 'Rubros'),
      h('p', { class: 'small muted' }, 'Agrupan los artículos (por ejemplo: remeras, buzos, accesorios). En cada rubro, los artículos se pueden filtrar por proveedor.'),
      h('div', { class: 'inline-add' }, h('input', { id: 'rub-new', type: 'text', placeholder: 'Rubro nuevo', 'aria-label': 'Rubro nuevo', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }), h('button', { type: 'button', id: 'rub-add', onclick: add }, 'Agregar')),
      (state.rubros || []).length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Rubro'), h('th', { class: 'r' }, 'Artículos'), h('th', null, ''))),
        h('tbody', null, state.rubros.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map(r => h('tr', null,
          h('td', null, h('input', { type: 'text', value: r.name, 'aria-label': 'Nombre del rubro', onchange: e => apply(S.renameRubro(state, r.id, e.target.value)) })),
          h('td', { class: 'r num' }, String(count(r.id))),
          h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', onclick: () => apply(S.removeRubro(state, r.id)) }, 'Borrar'))))))) : h('p', { class: 'muted small' }, 'Todavía no hay rubros.'));
  }

  function stockCount() {
    const cu = stockUI.count || (stockUI.count = { counts: {}, order: [], reason: '', date: today() });
    const add = (a, n) => { cu.counts[a.id] = String((Number(String(cu.counts[a.id] || 0).replace(',', '.')) || 0) + (n || 1)); if (!cu.order.includes(a.id)) cu.order.unshift(a.id); render(); focusLater('cnt-scan'); };
    const rows = S.countDiff(state, cu.counts);
    const diffs = rows.filter(x => x.diff !== 0);
    const loadRubro = id => { for (const a of (state.articles || []).filter(x => x.active && (!id || x.rubroId === id))) { if (cu.counts[a.id] == null) cu.counts[a.id] = ''; if (!cu.order.includes(a.id)) cu.order.push(a.id); } render(); };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, 'Contá lo que hay'),
        h('p', { class: 'small muted' }, 'Escaneá cada unidad con la pistola (cada pasada suma 1), o cargá un rubro entero y escribí las cantidades. Cadelo te muestra la diferencia con lo que dice el sistema.'),
        scanBox({ id: 'cnt-scan', placeholder: 'Escaneá o buscá el artículo', onArticle: a => add(a, 1), onUnknown: null }),
        (state.rubros || []).length ? h('div', { class: 'chips' }, h('span', { class: 'small muted' }, 'Cargar para contar: '), h('button', { type: 'button', class: 'chip', id: 'cnt-all', onclick: () => loadRubro(null) }, 'Todo'),
          state.rubros.map(r => h('button', { type: 'button', class: 'chip', onclick: () => loadRubro(r.id) }, r.name))) : h('button', { type: 'button', class: 'chip', id: 'cnt-all', onclick: () => loadRubro(null) }, 'Cargar todos los artículos')),
      cu.order.length ? h('section', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Dice el sistema'), h('th', { class: 'r' }, 'Contaste'), h('th', { class: 'r' }, 'Diferencia'))),
        h('tbody', null, cu.order.map(id => { const a = articleById(id); if (!a) return null; const sys = S.stockOf(state, id); const c = cu.counts[id]; const dv = c === '' || c == null ? null : (Number(String(c).replace(',', '.')) - sys);
          return h('tr', null, h('td', null, a.name, h('div', { class: 'small muted' }, a.code)), h('td', { class: 'r num' }, qtyTxt(sys)),
            h('td', { class: 'r' }, h('input', { id: 'cnt-' + id, type: 'text', inputmode: 'decimal', value: c == null ? '' : c, style: 'max-width:90px;text-align:right', 'aria-label': 'Contaste de ' + a.name, oninput: e => { cu.counts[id] = e.target.value; }, onchange: () => render() })),
            h('td', { class: 'r num' }, dv == null || !Number.isFinite(dv) ? h('span', { class: 'muted' }, '—') : h('span', { class: dv < 0 ? 'neg' : dv > 0 ? 'pos' : '' }, (dv > 0 ? '+' : '') + qtyTxt(dv)))); })))),
        diffs.length ? [
          h('div', { class: 'msg warn' }, plural(diffs.length, 'artículo tiene', 'artículos tienen') + ' diferencia.'),
          h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿Por qué hay diferencia?'),
            h('div', { class: 'chips' }, S.REASONS.map(x => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(cu.reason === x), onclick: () => { cu.reason = x; render(); } }, x))),
            h('input', { id: 'cnt-reason', type: 'text', value: cu.reason, placeholder: 'U otro motivo', 'aria-label': 'Motivo', oninput: e => { cu.reason = e.target.value; } })),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cnt-apply', onclick: () => { const r = S.applyCount(state, { date: cu.date, counts: cu.counts, reason: cu.reason }); if (apply(r)) { stockUI = { tab: 'conteo', mode: 'list' }; render(); toast('Stock ajustado en ' + plural(r.adjusted, 'artículo', 'artículos')); } } }, 'Ajustar el stock'),
            h('button', { type: 'button', onclick: () => { stockUI = { tab: 'conteo', mode: 'list' }; render(); } }, 'Empezar de nuevo'))]
          : rows.length ? h('div', { class: 'msg info' }, 'Todo coincide con el sistema.') : null) : null);
  }

  /* ---------- Compras por artículo ---------- */
  function newPurchaseDraft() { return { date: today(), supplierId: null, docNumber: '', lines: [], iva: '', pay: 'contado', accountId: null, dueDate: '', newArt: null }; }
  const purchaseById = id => (state.purchases || []).find(p => p.id === id);

  function stockCompras() {
    if (stockUI.sub === 'nueva') return purchaseNew();
    if (stockUI.sub === 'recibir') return purchaseReceive();
    const list = (state.purchases || []).slice().sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    const pend = CP.pending(state);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cp-new', onclick: () => { stockUI = { tab: 'compras', mode: 'list', sub: 'nueva', cp: newPurchaseDraft() }; flash = null; render(); focusLater('cp-scan'); } }, 'Nueva compra')),
      stockUI.askLbl && purchaseById(stockUI.askLbl.id) ? h('section', { class: 'card', id: 'cp-ask-lbl' }, h('h3', null, '¿Querés generar las etiquetas?'),
        h('p', { class: 'small' }, (stockUI.askLbl.n === 1 ? 'Entró 1 artículo sin código de barras.' : 'Entraron ' + stockUI.askLbl.n + ' artículos sin código de barras.') + ' Cadelo les arma el código y te deja las etiquetas listas para imprimir.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cp-ask-yes', onclick: () => { const p = purchaseById(stockUI.askLbl.id); stockUI = { ...stockUI, askLbl: null }; purchaseLabels(p); } }, 'Sí, generar etiquetas'),
          h('button', { type: 'button', id: 'cp-ask-no', onclick: () => { stockUI = { ...stockUI, askLbl: null }; render(); } }, 'Ahora no')),
        h('p', { class: 'small muted' }, 'Después también las podés generar desde la compra («Etiquetas») o desde la ficha de cada artículo.')) : null,
      pend.length ? h('div', { class: 'msg warn' }, h('strong', null, plural(pend.length, 'compra por recibir', 'compras por recibir') + '. '), 'El stock suma cuando se recibe en el depósito.') : null,
      h('section', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Compra'), h('th', null, 'Fecha'), h('th', null, 'Proveedor'), h('th', { class: 'r' }, 'Unidades'), h('th', { class: 'r' }, 'Total'), h('th', null, 'Pago'), h('th', null, 'Estado'), h('th', null, ''))),
        h('tbody', null, list.map(p => h('tr', null, h('td', { class: 'num small' }, p.number, p.docNumber ? h('div', { class: 'muted' }, p.docNumber) : null), h('td', { class: 'num small' }, fmtDate(p.date)),
          h('td', null, p.supplierId ? (supplierById(p.supplierId) || {}).name : h('span', { class: 'muted' }, 'Sin proveedor')),
          h('td', { class: 'r num' }, qtyTxt(p.lines.reduce((t, l) => t + l.qty, 0))), h('td', { class: 'r' }, money(p.total)),
          h('td', { class: 'small' }, p.pay === 'cuenta' ? 'A cuenta' : 'Pagada'),
          h('td', null, h('span', { class: 'pill ' + ({ por_recibir: 'pill-warn', recibida: 'pill-ok', con_diferencia: 'pill-info', anulada: 'pill-bad' })[p.status] }, CP.STATUS[p.status])),
          h('td', { class: 'r' }, p.status !== 'anulada' && canArea('stock', 'mod') ? h('button', { type: 'button', class: 'icon', id: 'cp-lbl-' + p.id, onclick: () => purchaseLabels(p) }, 'Etiquetas') : null, p.status === 'por_recibir' ? h('span', { class: 'row', style: 'justify-content:flex-end' },
            h('button', { type: 'button', class: 'icon', id: 'cp-rec-' + p.id, onclick: () => { stockUI = { tab: 'compras', mode: 'list', sub: 'recibir', id: p.id, rec: {} }; flash = null; render(); } }, 'Recibir'),
            confirming === 'cpa-' + p.id ? [h('button', { type: 'button', class: 'danger solid icon', onclick: () => { confirming = null; if (apply(CP.annulPurchase(state, p.id))) toast('Compra anulada'); } }, 'Sí, anular'), h('button', { type: 'button', class: 'icon', onclick: () => { confirming = null; render(); } }, 'No')]
              : h('button', { type: 'button', class: 'icon', onclick: () => { confirming = 'cpa-' + p.id; render(); } }, 'Anular')) : null))))))
        : h('div', { class: 'empty' }, h('h3', null, 'Todavía no cargaste compras'), h('p', null, 'Cargá lo que le compraste a un proveedor, artículo por artículo (con la pistola o buscando). Cuando la mercadería llega, se recibe y suma al stock.'))));
  }

  function purchaseLabels(p) { if (p) openLabels(p.lines.map(l => { const a = articleById(l.articleId); return { id: l.articleId, qty: LB.suggestQty(l.qty, a && a.unit) }; }), 'Compra ' + p.number); }

  function purchaseNew() {
    const f = stockUI.cp || (stockUI.cp = newPurchaseDraft());
    const sp = f.supplierId ? supplierById(f.supplierId) : null;
    const addLine = (a, n) => { const l = f.lines.find(x => x.articleId === a.id); if (l) l.qty = String((Number(String(l.qty).replace(',', '.')) || 0) + (n || 1)); else f.lines.push({ articleId: a.id, qty: String(n || 1), cost: a.cost == null ? '' : C.formatMoney(a.cost).replace('$ ', '') }); render(); focusLater('cp-scan'); };
    const neto = f.lines.reduce((t, l) => t + (Number(String(l.qty).replace(',', '.')) || 0) * (C.parseMoney(l.cost) || 0), 0);
    const total = neto + (C.parseMoney(f.iva) || 0);
    const submit = () => {
      const r = CP.createPurchase(state, { ...f, lines: f.lines });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      const sinCodigo = r.purchase.lines.filter(l => { const a = (r.state.articles || []).find(x => x.id === l.articleId); return a && !a.barcode; }).length;
      flash = null; stockUI = { tab: 'compras', mode: 'list', askLbl: sinCodigo && canArea('stock', 'mod') ? { id: r.purchase.id, n: sinCodigo } : null }; set(r.state); scrollTop();
      toast('Compra ' + r.purchase.number + ' cargada: ' + (r.purchase.pay === 'cuenta' ? 'queda a pagar al proveedor' : 'pagada') + '. Falta recibirla.');
    };
    const na = f.newArt;
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { stockUI = { tab: 'compras', mode: 'list' }; flash = null; render(); } }, '← Volver a compras')),
      h('section', { class: 'card' }, h('h3', null, 'Proveedor ', h('span', { class: 'muted small', style: 'font-weight:450' }, '(opcional si la pagás en el momento)')),
        sp ? h('div', { class: 'row between' }, h('div', null, h('strong', null, sp.name), h('div', { class: 'small muted' }, supplierMeta(sp))), h('button', { type: 'button', onclick: () => { f.supplierId = null; render(); } }, 'Cambiar'))
          : supplierPicker('cp-supplier', p => { f.supplierId = p.id; if (p.ctaCte) f.pay = 'cuenta'; render(); focusLater('cp-scan'); }),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'cp-doc' }, 'Número de factura o remito del proveedor', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cp-doc', type: 'text', value: f.docNumber, oninput: e => { f.docNumber = e.target.value; } })),
          h('label', { class: 'field', for: 'cp-date' }, 'Fecha', h('input', { id: 'cp-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } })))),
      h('section', { class: 'card' }, h('h3', null, 'Artículos'),
        scanBox({ id: 'cp-scan', placeholder: 'Escaneá o buscá el artículo (cada pasada suma 1)', onArticle: a => addLine(a, 1), onUnknown: txt => { f.newArt = looksLikeCode(txt) ? { barcode: txt, name: '', cost: '' } : { barcode: '', name: txt, cost: '' }; render(); focusLater(f.newArt.name ? 'cp-na-cost' : 'cp-na-name'); } }),
        na ? h('div', { class: 'card', style: 'background:var(--surface-2, transparent)' }, h('strong', null, 'Artículo nuevo' + (na.barcode ? ' · código ' + na.barcode : '')),
          h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'cp-na-name' }, 'Descripción', h('input', { id: 'cp-na-name', type: 'text', value: na.name, oninput: e => { na.name = e.target.value; } })),
            h('label', { class: 'field', for: 'cp-na-cost' }, 'Costo' + ivaNote(), h('input', { id: 'cp-na-cost', type: 'text', inputmode: 'decimal', class: 'money', value: na.cost, oninput: e => { na.cost = e.target.value; } }))),
          h('p', { class: 'small muted' }, 'Después completás el rubro y el precio de venta en su ficha.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cp-na-add', onclick: () => { const r = S.addArticle(state, { name: na.name, barcode: na.barcode, cost: na.cost, supplierId: f.supplierId }, today()); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; state = r.state; save(); f.newArt = null; addLine(r.article, 1); } }, 'Crear y agregar'),
            h('button', { type: 'button', onclick: () => { f.newArt = null; render(); } }, 'Cancelar'))) : null,
        f.lines.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cantidad'), h('th', { class: 'r' }, 'Costo' + ivaNote()), h('th', { class: 'r' }, 'Subtotal'), h('th', null, ''))),
          h('tbody', null, f.lines.map((l, i) => { const a = articleById(l.articleId); const sub = (Number(String(l.qty).replace(',', '.')) || 0) * (C.parseMoney(l.cost) || 0);
            return h('tr', null, h('td', null, a ? a.name : '—', a && a.cost != null && C.parseMoney(l.cost) !== a.cost ? h('div', { class: 'small', style: 'color:var(--warn, inherit)' }, 'Antes costaba ' + C.formatMoney(a.cost)) : null),
              h('td', { class: 'r' }, h('input', { id: 'cp-q-' + i, type: 'text', inputmode: 'decimal', value: l.qty, style: 'max-width:80px;text-align:right', 'aria-label': 'Cantidad', oninput: e => { l.qty = e.target.value; }, onchange: () => render() })),
              h('td', { class: 'r' }, h('input', { id: 'cp-c-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: l.cost, style: 'max-width:120px', 'aria-label': 'Costo', oninput: e => { l.cost = e.target.value; }, onchange: () => render() })),
              h('td', { class: 'r' }, money(sub)), h('td', { class: 'r' }, h('span', { class: 'row', style: 'justify-content:flex-end;gap:6px;flex-wrap:nowrap' }, canArea('stock', 'mod') ? h('button', { type: 'button', class: 'icon', id: 'cp-lbl-' + i, onclick: () => openLabels([{ id: l.articleId, qty: LB.suggestQty(l.qty, a && a.unit) }], 'Compra nueva') }, 'Etiqueta') : null, h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar', onclick: () => { f.lines.splice(i, 1); render(); } }, '×')))); })))) : h('p', { class: 'muted small' }, 'Escaneá o buscá los artículos que compraste.'),
        f.lines.length > 1 && canArea('stock', 'mod') ? h('div', { class: 'row' }, h('button', { type: 'button', id: 'cp-lbl-all', onclick: () => openLabels(f.lines.map(l => { const a = articleById(l.articleId); return { id: l.articleId, qty: LB.suggestQty(l.qty, a && a.unit) }; }), 'Compra nueva') }, 'Generar etiquetas de todo')) : null,
        C.usesIva(state.business.fiscal) ? h('label', { class: 'field', for: 'cp-iva', style: 'max-width:260px' }, 'IVA de la factura', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cp-iva', type: 'text', inputmode: 'decimal', class: 'money', value: f.iva, oninput: e => { f.iva = e.target.value; }, onchange: () => render() })) : null,
        h('div', { class: 'big-total' }, money(total))),
      h('section', { class: 'card' }, h('h3', null, '¿La pagaste?'),
        h('div', { class: 'chips' },
          h('button', { type: 'button', id: 'cp-pay-contado', class: 'chip toggle', 'aria-pressed': String(f.pay === 'contado'), onclick: () => { f.pay = 'contado'; render(); } }, 'Sí, la pagué ahora'),
          h('button', { type: 'button', id: 'cp-pay-cuenta', class: 'chip toggle', 'aria-pressed': String(f.pay === 'cuenta'), onclick: () => { f.pay = 'cuenta'; render(); } }, 'No, quedo debiendo')),
        f.pay === 'contado' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿De qué cuenta salió?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'cp-acc'))
          : h('div', { class: 'stack', style: 'gap:6px' }, !sp ? h('p', { class: 'small' }, 'Elegí el proveedor arriba: la compra queda como factura a pagarle.') : h('p', { class: 'small muted' }, 'Queda en la cuenta corriente de ' + sp.name + '.'),
            h('label', { class: 'field', for: 'cp-due', style: 'max-width:240px' }, 'Vence', h('span', { class: 'hint' }, 'Si lo dejás vacío: fecha + ' + (sp && sp.termDays != null ? sp.termDays : 30) + ' días'), h('input', { id: 'cp-due', type: 'date', value: f.dueDate, onchange: e => { f.dueDate = e.target.value; } }))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cp-save', onclick: submit }, 'Guardar compra'))));
  }

  function purchaseReceive() {
    const p = purchaseById(stockUI.id);
    if (!p) { stockUI = { tab: 'compras', mode: 'list' }; return stockCompras(); }
    const rec = stockUI.rec || (stockUI.rec = {});
    if (stockUI.changes) {
      const ch = stockUI.changes;
      const done = () => { stockUI = { tab: 'compras', mode: 'list' }; render(); };
      return h('section', { class: 'card' }, h('span', { class: 'eyebrow' }, 'Compra ' + p.number + ' recibida'), h('h3', null, 'Cambió el costo de ' + plural(ch.length, 'artículo', 'artículos')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Costo antes'), h('th', { class: 'r' }, 'Costo ahora'), h('th', { class: 'r' }, 'Venta hoy'), h('th', { class: 'r' }, 'Venta con el mismo recargo'), h('th', null, ''))),
          h('tbody', null, ch.map((x, i) => h('tr', null, h('td', null, x.article.name), h('td', { class: 'r' }, x.oldCost == null ? '—' : money(x.oldCost)), h('td', { class: 'r' }, money(x.newCost)),
            h('td', { class: 'r' }, x.oldPrice == null ? '—' : money(x.oldPrice)), h('td', { class: 'r' }, x.newPrice == null ? '—' : h('strong', null, money(x.newPrice))),
            h('td', { class: 'r' }, x.done ? h('span', { class: 'pill pill-ok' }, x.done) : h('span', { class: 'row', style: 'justify-content:flex-end' },
              x.newPrice != null ? h('button', { type: 'button', class: 'icon primary', id: 'cc-both-' + i, onclick: () => { const r = CP.applyCostUpdate(state, x.article.id, x.newCost, { keepMarkup: true }); if (r.ok) { state = r.state; save(); x.done = 'Costo y precio actualizados'; render(); } } }, 'Actualizar costo y precio') : null,
              h('button', { type: 'button', class: 'icon', id: 'cc-cost-' + i, onclick: () => { const r = CP.applyCostUpdate(state, x.article.id, x.newCost, { keepMarkup: false }); if (r.ok) { state = r.state; save(); x.done = 'Solo el costo'; render(); } } }, 'Solo el costo'),
              h('button', { type: 'button', class: 'icon', onclick: () => { x.done = 'Sin cambios'; render(); } }, 'Dejar como está')))))))),
        h('p', { class: 'small muted' }, '«Actualizar costo y precio» mantiene la misma ganancia en porcentaje. «Solo el costo» deja el precio de venta como está (ganás menos).'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cc-done', onclick: done }, 'Listo')));
    }
    const go = () => {
      const r = CP.receivePurchase(state, p.id, { date: today(), received: rec });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; state = r.state; save();
      toast(r.purchase.status === 'recibida' ? 'Recibida completa: el stock ya sumó' : 'Recibida con diferencia: sumó lo que llegó');
      if (r.costChanges.length) { stockUI = { ...stockUI, changes: r.costChanges.map(x => ({ ...x })) }; render(); } else { stockUI = { tab: 'compras', mode: 'list' }; render(); }
    };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { stockUI = { tab: 'compras', mode: 'list' }; flash = null; render(); } }, '← Volver a compras')),
      h('section', { class: 'card' }, h('span', { class: 'eyebrow' }, 'Recibir compra ' + p.number), h('h3', null, (p.supplierId ? (supplierById(p.supplierId) || {}).name : 'Sin proveedor') + ' · ' + fmtDate(p.date)),
        h('p', { class: 'small muted' }, 'Contá lo que llegó. Si llegó todo, tocá «Llegó completo». Si falta o sobra algo, corregí la cantidad.'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Pedido'), h('th', { class: 'r' }, 'Llegó'))),
          h('tbody', null, p.lines.map(l => { const a = articleById(l.articleId);
            return h('tr', null, h('td', null, a ? a.name : '—'), h('td', { class: 'r num' }, qtyTxt(l.qty)),
              h('td', { class: 'r' }, h('input', { id: 'rec-' + l.articleId, type: 'text', inputmode: 'decimal', value: rec[l.articleId] == null ? qtyTxt(l.qty) : rec[l.articleId], style: 'max-width:90px;text-align:right', 'aria-label': 'Llegó de ' + (a ? a.name : ''), oninput: e => { rec[l.articleId] = e.target.value; } }))); })))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rec-go', onclick: go }, 'Confirmar lo que llegó'))));
  }

  // En Depósito: compras que tienen que llegar.
  function depRecibir() {
    const pend = CP.pending(state);
    return h('section', { class: 'card' }, h('h3', null, 'Compras por recibir'),
      pend.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Compra'), h('th', null, 'Fecha'), h('th', null, 'Proveedor'), h('th', { class: 'r' }, 'Unidades'), h('th', null, ''))),
        h('tbody', null, pend.map(p => h('tr', null, h('td', { class: 'num small' }, p.number), h('td', { class: 'num small' }, fmtDate(p.date)), h('td', null, p.supplierId ? (supplierById(p.supplierId) || {}).name : '—'),
          h('td', { class: 'r num' }, qtyTxt(p.lines.reduce((t, l) => t + l.qty, 0))),
          h('td', { class: 'r' }, h('button', { type: 'button', class: 'primary icon', id: 'dep-rec-' + p.id, onclick: () => { stockUI = { tab: 'compras', mode: 'list', sub: 'recibir', id: p.id, rec: {} }; location.hash = '#stock'; render(); } }, 'Recibir')))))))
        : h('p', { class: 'muted' }, 'No hay compras esperando.'));
  }

  /* ---------- Órdenes de trabajo ---------- */
  let trabUI = { mode: 'list', filter: 'abiertas' };
  const usesWorkOrders = () => C.has(state, 'stock') && (state.business.services || (state.workOrders || []).length || (state.articles || []).some(a => a.type === 'material'));
  const orderPill = o => h('span', { class: 'pill ' + ({ presupuesto: 'pill-info', aprobado: 'pill-info', en_curso: 'pill-warn', terminado: 'pill-ok', anulado: 'pill-bad' })[o.status] }, TR.STATUS[o.status]);

  function viewTrabajos() {
    if (trabUI.mode === 'ficha') return viewOrderCard();
    if (trabUI.mode === 'nueva') {
      const f = trabUI.f || (trabUI.f = { clientId: null, equipment: '', problem: '', date: today() });
      const cli = f.clientId ? clientById(f.clientId) : null;
      return h('div', { class: 'page' },
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { trabUI = { mode: 'list', filter: 'abiertas' }; flash = null; render(); } }, '← Volver a trabajos')),
        h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Trabajos'), h('h1', null, 'Nueva orden de trabajo'))),
        flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
        h('section', { class: 'card' }, h('h3', null, 'Cliente'),
          cli ? h('div', { class: 'row between' }, h('strong', null, cli.name), h('button', { type: 'button', onclick: () => { f.clientId = null; render(); } }, 'Cambiar'))
            : clientPicker({ id: 'ot-client', placeholder: 'Escribí el nombre del cliente', onPick: c => { f.clientId = c.id; render(); focusLater('ot-equipment'); } })),
        h('section', { class: 'card' }, h('h3', null, 'Qué hay que hacer'),
          h('label', { class: 'field', for: 'ot-equipment' }, 'Equipo o vehículo', h('span', { class: 'hint' }, 'Por ejemplo: calefón marca X, auto patente Y'), h('input', { id: 'ot-equipment', type: 'text', value: f.equipment, oninput: e => { f.equipment = e.target.value; } })),
          h('label', { class: 'field', for: 'ot-problem' }, 'Qué le pasa o qué hay que hacer', h('input', { id: 'ot-problem', type: 'text', value: f.problem, oninput: e => { f.problem = e.target.value; } })),
          h('label', { class: 'field', for: 'ot-date', style: 'max-width:220px' }, 'Fecha', h('input', { id: 'ot-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ot-create', onclick: () => { const r = TR.createOrder(state, f); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; trabUI = { mode: 'ficha', id: r.order.id }; set(r.state); toast('Orden ' + r.order.number + ' abierta'); focusLater('ot-labor-desc-0'); } }, 'Abrir la orden')));
    }
    const all = (state.workOrders || []).slice().sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    const flt = { abiertas: o => !['terminado', 'anulado'].includes(o.status), terminadas: o => o.status === 'terminado', todas: () => true }[trabUI.filter || 'abiertas'];
    const list = all.filter(flt);
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Trabajos'), h('h1', null, 'Órdenes de trabajo')),
        h('button', { type: 'button', class: 'primary', id: 'ot-new', onclick: () => { trabUI = { mode: 'nueva' }; flash = null; render(); focusLater('ot-client'); } }, 'Nueva orden')),
      h('div', { class: 'chips' }, [['abiertas', 'Abiertas'], ['terminadas', 'Terminadas'], ['todas', 'Todas']].map(([k, l]) => h('button', { type: 'button', class: 'chip toggle', id: 'otf-' + k, 'aria-pressed': String((trabUI.filter || 'abiertas') === k), onclick: () => { trabUI = { mode: 'list', filter: k }; render(); } }, l))),
      h('section', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
        h('thead', null, h('tr', null, h('th', null, 'Orden'), h('th', null, 'Fecha'), h('th', null, 'Cliente'), h('th', null, 'Equipo'), h('th', null, 'Estado'), h('th', { class: 'r' }, 'Total'))),
        h('tbody', null, list.map(o => { const c = clientById(o.clientId); const open = () => { trabUI = { mode: 'ficha', id: o.id }; flash = null; render(); scrollTop(); };
          return h('tr', { tabindex: '0', onclick: open, onkeydown: e => { if (e.key === 'Enter') open(); } }, h('td', { class: 'num small' }, o.number), h('td', { class: 'num small' }, fmtDate(o.date)), h('td', null, c ? c.name : '—'),
            h('td', { class: 'small' }, o.equipment || o.problem || '—'), h('td', null, orderPill(o)), h('td', { class: 'r' }, money(TR.totals(o).total))); }))))
        : h('div', { class: 'empty' }, h('h3', null, 'No hay órdenes ' + ({ abiertas: 'abiertas', terminadas: 'terminadas', todas: '' })[trabUI.filter || 'abiertas']), h('p', null, 'Abrí una orden por cada trabajo: cargás el presupuesto, lo mandás por WhatsApp y, cuando lo aprueban, vas cargando los materiales que usás. Al terminar queda el remito para cobrar.'))));
  }

  function viewOrderCard() {
    const o = (state.workOrders || []).find(x => x.id === trabUI.id);
    if (!o) { trabUI = { mode: 'list' }; return viewTrabajos(); }
    const c = clientById(o.clientId);
    const closed = o.status === 'terminado' || o.status === 'anulado';
    const t = TR.totals(o);
    const lab = trabUI.labor && trabUI.laborFor === o.id ? trabUI.labor : (trabUI.labor = o.labor.map(l => ({ desc: l.desc, amount: C.formatMoney(l.amount).replace('$ ', '') })), trabUI.laborFor = o.id, trabUI.labor);
    if (!closed && !lab.length) lab.push({ desc: 'Mano de obra', amount: '' });
    const saveLabor = () => { const r = TR.setLabor(state, o.id, lab); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; set(r.state); };
    const nextLabel = { presupuesto: 'El cliente aprobó el presupuesto', aprobado: 'Empezar el trabajo', en_curso: 'Terminar y generar el remito' }[o.status];
    const go = () => { saveLabor(); const r = TR.advance(state, o.id, { date: today(), aliasAccountId: state.ui.lastAlias || null }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; state = r.state; save(); trabUI.labor = null; render();
      toast(r.order.status === 'terminado' ? 'Trabajo terminado: remito generado, queda en la cuenta del cliente' : r.order.status === 'en_curso' ? 'Trabajo en curso: los materiales salieron del stock' : 'Presupuesto aprobado'); };
    const wa = c && c.phone ? R.whatsappLink(c.phone, TR.budgetText(state, o)) : null;
    const rem = o.remitoId ? state.remitos.find(r => r.id === o.remitoId) : null;
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { trabUI = { mode: 'list', filter: 'abiertas' }; flash = null; confirming = null; render(); } }, '← Volver a trabajos')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Orden de trabajo · ' + fmtDate(o.date)), h('h1', { class: 'num' }, o.number)), orderPill(o)),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card' }, h('h3', null, c ? c.name : 'Cliente'), h('p', null, [o.equipment, o.problem].filter(Boolean).join(' · ')),
        h('div', { class: 'chips' }, ['presupuesto', 'aprobado', 'en_curso', 'terminado'].map(k => h('span', { class: 'chip', style: o.status === k ? 'font-weight:700;border-color:var(--accent)' : 'opacity:.6' }, TR.STATUS[k])))),
      h('section', { class: 'card' }, h('h3', null, 'Mano de obra'),
        closed ? (o.labor.length ? h('table', { class: 'list' }, h('tbody', null, o.labor.map(l => h('tr', null, h('td', null, l.desc), h('td', { class: 'r' }, money(l.amount)))))) : h('p', { class: 'muted small' }, 'Sin mano de obra.'))
          : [h('div', { class: 'stack', style: 'gap:8px' }, lab.map((l, i) => h('div', { class: 'grid2' },
              h('input', { id: 'ot-labor-desc-' + i, type: 'text', value: l.desc, placeholder: 'Qué se hizo', 'aria-label': 'Descripción', oninput: e => { l.desc = e.target.value; }, onchange: saveLabor }),
              h('input', { id: 'ot-labor-amt-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: l.amount, placeholder: '$ 0', 'aria-label': 'Importe', oninput: e => { l.amount = e.target.value; }, onchange: saveLabor })))),
            h('button', { type: 'button', onclick: () => { lab.push({ desc: '', amount: '' }); render(); focusLater('ot-labor-desc-' + (lab.length - 1)); } }, '+ Otra tarea')]),
      h('section', { class: 'card' }, h('h3', null, 'Materiales y repuestos'),
        h('p', { class: 'small muted' }, o.status === 'en_curso' ? 'Lo que cargues ahora sale del stock en el momento.' : closed ? '' : 'En el presupuesto son estimados. Salen del stock cuando empezás el trabajo.'),
        !closed ? scanBox({ id: 'ot-scan', placeholder: 'Escaneá o buscá el repuesto o material', onArticle: a => { if (apply(TR.addPart(state, o.id, { articleId: a.id, qty: 1, date: today() }))) focusLater('ot-scan'); }, onUnknown: null }) : null,
        o.parts.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Material'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', { class: 'r' }, 'Subtotal'), h('th', null, ''))),
          h('tbody', null, o.parts.map((p, i) => h('tr', null, h('td', null, p.desc, h('div', { class: 'small muted' }, p.used ? 'Usado · salió del stock' : 'Estimado')),
            h('td', { class: 'r num' }, qtyTxt(p.qty)),
            h('td', { class: 'r' }, closed ? money(p.price) : h('input', { type: 'text', inputmode: 'decimal', class: 'money', style: 'max-width:120px', value: C.formatMoney(p.price).replace('$ ', ''), 'aria-label': 'Precio', onchange: e => apply(TR.setPartPrice(state, o.id, i, e.target.value)) })),
            h('td', { class: 'r' }, money(p.qty * p.price)),
            h('td', { class: 'r' }, closed ? null : h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar', onclick: () => apply(TR.removePart(state, o.id, i, today())) }, '×'))))))) : h('p', { class: 'muted small' }, 'Sin materiales.')),
      h('section', { class: 'card' }, h('h3', null, 'Total'),
        h('div', { class: 'stats' }, statMoney('Total a cobrar', t.total), statMoney('Mano de obra', t.labor), statMoney('Materiales', t.partsPrice), statMoney('Ganancia bruta en materiales', t.gainParts), statMoney('Ganancia bruta total', t.gain)),
        h('p', { class: 'small muted' }, 'Ganancia bruta: lo cobrado menos lo que te costaron los materiales. Bruto: antes de gastos fijos, sueldos, envíos e impuestos.'),
        rem ? h('div', { class: 'msg info row between' }, h('span', null, 'Remito ', h('strong', { class: 'num' }, rem.number), ' generado: queda en la cuenta del cliente para cobrarlo.'), h('button', { type: 'button', id: 'ot-rem', onclick: () => { remitoUI = { mode: 'detalle', id: rem.id }; location.hash = '#remitos'; render(); } }, 'Ver remito')) : null,
        !closed ? h('div', { class: 'row' },
          h('button', { type: 'button', class: 'primary', id: 'ot-next', onclick: go }, nextLabel),
          o.status === 'presupuesto' ? (wa ? h('a', { class: 'btn', id: 'ot-wa', href: wa, target: '_blank', rel: 'noopener', onclick: saveLabor }, 'Mandar presupuesto por WhatsApp') : h('span', { class: 'small muted' }, 'Cargá el teléfono del cliente para mandarle el presupuesto por WhatsApp.')) : null,
          confirming === 'ota-' + o.id ? [h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; if (apply(TR.annulOrder(state, o.id, today()))) toast('Orden anulada' + (o.parts.some(p => p.used) ? ': los materiales volvieron al stock' : '')); } }, 'Sí, anular'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'No')]
            : h('button', { type: 'button', class: 'danger', id: 'ot-annul', onclick: () => { confirming = 'ota-' + o.id; render(); } }, 'Anular')) : null),
      (o.history || []).length ? h('section', { class: 'card' }, h('h3', null, 'Historia'), h('ul', { class: 'muted small', style: 'margin:0;padding-left:20px' }, o.history.map(x => h('li', null, fmtDate(x.date) + ' · ' + x.what)))) : null);
  }

  /* ---------- Sueldos (Configuración) ---------- */
  let salUI = { id: null };
  function salarySection() {
    const ym = today().slice(0, 7);
    const all = W.payees(state);
    const row = x => {
      const cur = W.salaryFor(x, ym);
      const editing = salUI.id === x.id;
      const save = () => { const r = W.setSalary(state, x.id, { amount: salUI.amount, from: salUI.from }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } const from = salUI.from; flash = null; salUI = { id: null }; set(r.state); toast('Sueldo guardado desde ' + W.monthName(from)); };
      return h('div', { class: 'stack', style: 'gap:6px;padding:10px 0;border-top:1px solid var(--line)' },
        h('div', { class: 'row between' }, h('div', null, h('strong', null, x.name), x.socio ? h('span', { class: 'small muted' }, ' · socio' + (x.share ? ' ' + String(x.share).replace('.', ',') + '%' : '')) : null,
            h('div', { class: 'small' }, cur ? ['Sueldo de ' + W.monthName(ym) + ': ', money(cur)] : h('span', { class: 'muted' }, 'Sin sueldo cargado'))),
          editing ? null : h('button', { type: 'button', id: 'sal-edit-' + x.id, onclick: () => { salUI = { id: x.id, amount: cur ? C.formatMoney(cur).replace('$ ', '') : '', from: ym }; flash = null; render(); focusLater('sal-amount'); } }, cur ? 'Cambiar' : 'Cargar sueldo')),
        x.salaries.length > 1 || (x.salaries.length && x.salaries[0].from > ym) ? h('p', { class: 'small muted', style: 'margin:0' }, x.salaries.map(v => 'desde ' + W.monthName(v.from) + ': ' + (v.amount ? C.formatMoney(v.amount) : 'sin sueldo')).join(' · ')) : null,
        editing ? h('div', { class: 'stack', style: 'gap:8px' },
          h('label', { class: 'field', for: 'sal-amount' }, 'Sueldo por mes', h('input', { id: 'sal-amount', type: 'text', inputmode: 'decimal', class: 'money', value: salUI.amount, placeholder: '$ 0', oninput: e => { salUI.amount = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); save(); } } })),
          h('span', { class: 'small', style: 'font-weight:600' }, '¿Desde qué mes?'),
          h('div', { class: 'chips' }, [W.addMonths(ym, -1), ym, W.addMonths(ym, 1)].map(m => h('button', { type: 'button', id: 'sal-from-' + m, class: 'chip toggle', 'aria-pressed': String(salUI.from === m), onclick: () => { salUI.from = m; render(); } }, W.monthName(m)))),
          h('p', { class: 'small muted', style: 'margin:0' }, 'Los meses anteriores quedan con el sueldo que tenían.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sal-save', onclick: save }, 'Guardar'), h('button', { type: 'button', onclick: () => { salUI = { id: null }; render(); } }, 'Cancelar'))) : null);
    };
    return h('section', { class: 'card', id: 'cfg-sueldos' }, h('h2', null, 'Sueldos'),
      h('p', { class: 'muted small' }, 'El sueldo de cada persona queda cargado: al pagarlo en Caja se completa solo, descontando los adelantos. Los socios también pueden tener sueldo; lo que se llevan de las ganancias se carga aparte, como Retiro de ganancias.'),
      all.length ? all.map(row) : h('p', { class: 'muted small' }, 'Primero cargá las personas que trabajan y los socios.'));
  }

  /* ---------- Clave para ver los números ---------- */
  let unlocked = false;
  async function pinHash(pin) {
    try { const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cadelo:' + pin)); return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }
    catch (e) { let x = 0; for (const ch of 'cadelo:' + pin) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return 'h' + x; }
  }
  const locked = () => !!(state.security && state.security.pinHash) && !unlocked;
  function viewLock(what, inline) {
    const go = async () => { const v = document.getElementById('lock-pin').value.trim(); if (await pinHash(v) === state.security.pinHash) { unlocked = true; flash = null; render(); } else { flash = { kind: 'error', text: 'La clave no es correcta.' }; render(); focusLater('lock-pin'); } };
    const box = h('div', { class: 'card', style: 'max-width:420px' }, h('h2', null, 'Pedí la clave'), h('p', { class: 'muted' }, 'Para ver ' + what + ' hace falta la clave.'),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('div', { class: 'inline-add' }, h('input', { id: 'lock-pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', placeholder: 'Clave', 'aria-label': 'Clave', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); go(); } } }), h('button', { type: 'button', class: 'primary', id: 'lock-go', onclick: go }, 'Entrar')));
    setTimeout(() => { const el = document.getElementById('lock-pin'); if (el && !el.value) el.focus(); }, 0);
    return inline ? box : h('div', { class: 'page' }, box);
  }

  /* ---------- Reportes ---------- */
  let repUI = { view: null };
  let fromReports = false; // entró a Caja desde Reportes: se muestra «Volver a reportes»
  // Reportes por área: cada usuario ve los de las áreas que tiene habilitadas en Configuración → Usuarios.
  const REP_VIEW_AREA = { ventas: 'ventas', clientes: 'ventas', ranking: 'ventas', rentabilidad: 'stock', reposicion: 'stock', proveedores: 'proveedores', rutas: 'logistica' };
  const myReportAreas = () => U ? U.reportAreas(state, myPerms()) : ['general', 'caja', 'ventas', 'stock', 'logistica', 'proveedores'];
  function viewReportes() {
    if (locked()) return viewLock('los reportes');
    const mine = myReportAreas();
    const allowed = v => mine.includes(v === 'control' ? (repUI.area || 'general') : REP_VIEW_AREA[v]);
    if (repUI.view === 'clientes') repUI = { view: 'ventas', tab: 'cliente' };
    if (repUI.view && !allowed(repUI.view)) repUI = { view: null };
    const back = repUI.fromRemito ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'ctl-back-remito', onclick: () => { repUI = { view: null }; location.hash = '#remitos'; } }, '← Volver al remito'))
      : h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { repUI = { view: null }; render(); } }, '← Volver a reportes'));
    if (repUI.view === 'ventas') return reportVentas(back);
    if (repUI.view === 'proveedores') return reportProveedores(back);
    if (repUI.view === 'rentabilidad') return reportRentabilidad(back);
    if (repUI.view === 'ranking') return reportRanking(back);
    if (repUI.view === 'reposicion') return reportReposicion(back);
    if (repUI.view === 'rutas') return reportRutas(back);
    if (repUI.view === 'control') return reportControl(back);
    const card = (id, title, desc, fn) => h('button', { type: 'button', class: 'choice', id: 'rep-' + id, onclick: fn }, h('strong', null, title), h('span', null, desc));
    const dep = C.has(state, 'deposito'), stk = C.has(state, 'stock');
    const cards = {
      general: [
        card('tablero', 'Tablero', 'Cómo está el negocio hoy: plata, deudas y avisos.', () => { fromReports = true; location.hash = '#tablero'; }),
        card('control', 'Control completo', 'Todo lo que salió de lo normal, de todas las áreas juntas.', () => { repUI = { view: 'control', area: null }; render(); }),
      ],
      caja: [
        card('caja', 'Resumen de caja', 'Saldos por cuenta, en qué se fue la plata, cortes semanales.', () => { fromReports = true; cajaUI = { tab: 'resumen' }; location.hash = '#caja'; }),
        !dep ? null : card('deudores', 'Deudores', 'Quién te debe, cuánto y hace cuántos días.', () => { fromReports = true; cajaUI = { tab: 'deudores' }; location.hash = '#caja'; }),
        card('impuestos', 'Impuestos', 'Topes de monotributo e impuestos pagados.', () => { fromReports = true; cajaUI = { tab: 'impuestos' }; location.hash = '#caja'; }),
      ],
      ventas: [
        card('ventas', 'Ventas', 'Cuánto vendiste por semana y por cliente: quién compra más y compras fuera de lo habitual.', () => { repUI = { view: 'ventas' }; render(); }),
        !stk ? null : card('ranking', 'Más vendidos', 'Los 10 artículos que más se venden, por unidades o por pesos.', () => { repUI = { view: 'ranking' }; render(); }),
      ],
      stock: [
        card('reposicion', 'Reposición', 'Qué está bajo el mínimo y cuánto pedir a cada proveedor.', () => { repUI = { view: 'reposicion' }; render(); }),
        card('rentabilidad', 'Rentabilidad bruta', 'Cuánto ganás sobre lo que vendés: por artículo, rubro, proveedor y cliente.', () => { repUI = { view: 'rentabilidad' }; render(); }),
      ],
      logistica: [
        card('rutas', 'Hojas de ruta y envíos', 'Quién llevó, qué se entregó, lo cobrado por envíos y lo pagado a cada mensajero.', () => { repUI = { view: 'rutas' }; render(); }),
      ],
      proveedores: [
        card('proveedores', 'Proveedores', 'Lo que les pagaste, lo que te facturaron y lo que vence.', () => { repUI = { view: 'proveedores' }; render(); }),
      ],
    };
    // «Para atender» de cada área: lo fuera de lo normal del período (sale del reporte de Control).
    const [f, to] = periodRange(period);
    const secs = controlSections(Q.report(state, f, to));
    const attend = ra => {
      if (ra.control && !ra.control.length) return null;
      const list = secs.filter(x => x.n && (!ra.control || ra.control.includes(x.key)));
      const n = list.reduce((t2, x) => t2 + x.n, 0);
      const sub = (list.length ? list.map(x => x.title + ' (' + x.n + ')').join(' · ') + ' · ' : '') + fmtDate(f) + ' al ' + fmtDate(to);
      return h('div', { class: 'alert-list', style: 'margin-bottom:10px' }, alertRow('al-rep-' + ra.id, n ? 'warn' : 'ok', n ? plural(n, 'caso', 'casos') + ' fuera de lo normal' : 'Nada fuera de lo normal', sub,
        n ? () => { repUI = { view: 'control', area: ra.control ? ra.id : null }; render(); } : null));
    };
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, '¿Qué querés ver?'))),
      mine.length ? h('div', { class: 'stack', style: 'gap:18px' }, U.REPORT_AREAS.filter(ra => mine.includes(ra.id)).map(ra => {
        const cs = cards[ra.id].filter(Boolean);
        return h('section', { class: 'rep-group', id: 'repg-' + ra.id }, h('h2', { class: 'rep-group-title' }, ra.label), attend(ra), h('div', { class: 'choice-grid' }, cs));
      })) : h('div', { class: 'msg info' }, 'No tenés reportes habilitados. Se habilitan en Configuración → Usuarios, según las áreas de cada persona.'));
  }

  // Reporte de hojas de ruta: arriba lo que hay que mirar, después por mensajero, y la lista se abre con «Ver».
  function reportRutas(back) {
    const [f, to] = periodRange(period);
    const g = D.routesReport(state, f, to);
    const open = !!repUI.list;
    const sub = fmtDate(f) + ' al ' + fmtDate(to);
    const withDiff = g.rows.filter(x => x.diff);
    const st = { en_calle: 'En la calle', rendida: 'Rendida' };
    const signedMoney = v => v == null ? h('span', { class: 'muted' }, '—') : v < 0 ? h('span', { class: 'neg' }, '−', money(-v)) : money(v);
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes · Depósito y Logística'), h('h1', null, 'Hojas de ruta y envíos'))),
      h('section', { class: 'card' }, periodPicker(render),
        h('div', { class: 'stats' }, stat('Hojas de ruta', g.routes), stat('Paradas', g.stops), stat('Entregadas', g.delivered), stat('No entregadas', g.failed),
          statMoney('Cobrado en destino', g.collected), statMoney('Pagado a la mensajería', g.courierPay)),
        h('p', { class: 'small muted' }, 'Entregadas y no entregadas cuentan las hojas ya rendidas. Cobrado y pagado: en las que están en la calle es lo previsto.')),
      h('section', { class: 'card', id: 'rutas-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-rutas-calle', g.onStreet ? 'warn' : 'ok', g.onStreet ? plural(g.onStreet, 'hoja de ruta en la calle', 'hojas de ruta en la calle') + ' sin rendir' : 'Todas las hojas de ruta están rendidas', g.onStreet ? 'Se rinden en Logística → Hojas de ruta.' : null),
          alertRow('al-rutas-dif', withDiff.length ? 'warn' : 'ok', withDiff.length ? plural(withDiff.length, 'rendición', 'rendiciones') + ' con diferencia · ' + C.formatMoney(g.diff) : 'Ninguna rendición con diferencia', withDiff.length ? withDiff.map(x => x.number + ' (' + x.courier + ')').join(' · ') : null))),
      (() => { const env = X.periodSummary(state, f, to).envios; return h('section', { class: 'card', id: 'rutas-envios' }, h('h3', null, 'Envíos: lo cobrado contra lo pagado'),
        h('div', { class: 'stats' }, statMoney('Cobrado a clientes por envíos', env.cobrado), statMoney('Pagado a la mensajería', env.pagado),
          h('div', { class: 'stat' }, h('span', { class: 'stat-v ' + (env.resultado < 0 ? 'neg' : 'pos') }, env.resultado < 0 ? ['−', money(-env.resultado)] : money(env.resultado)), h('span', { class: 'stat-l' }, env.resultado < 0 ? 'Pusiste de tu bolsillo' : 'Te quedó a favor'))),
        h('p', { class: 'small muted' }, 'Sale de la caja del período: lo que cobraste por envíos y lo que le pagaste a la mensajería.')); })(),
      g.byCourier.length ? h('section', { class: 'card' }, h('h3', null, 'Por mensajero'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'rutas-cour' },
          h('thead', null, h('tr', null, h('th', null, 'Mensajero'), h('th', { class: 'r' }, 'Hojas'), h('th', { class: 'r' }, 'Paradas'), h('th', { class: 'r' }, 'Se le pagó'), h('th', { class: 'r' }, 'Diferencias'))),
          h('tbody', null, g.byCourier.map(x => h('tr', null, h('td', { class: 'mc-t' }, x.courier), h('td', { class: 'r num' }, String(x.routes)), h('td', { class: 'r num' }, String(x.stops)), h('td', { class: 'r' }, money(x.courierPay)), h('td', { class: 'r' }, signedMoney(x.diff || null)))))))) : null,
      h('section', { class: 'card', id: 'rutas-list' }, h('div', { class: 'row between' }, h('h3', null, 'Cada hoja de ruta'),
          g.rows.length ? h('button', { type: 'button', id: 'rutas-toggle', onclick: () => { repUI = { view: 'rutas', list: !open }; render(); } }, open ? 'Ocultar' : 'Ver') : null),
        g.rows.length ? h('p', { class: 'small muted' }, plural(g.rows.length, 'hoja de ruta', 'hojas de ruta') + ' del ' + sub + '.') : h('p', { class: 'muted' }, 'No hubo hojas de ruta en el período.'),
        g.rows.length ? exportBar('rutas', () => ({ file: 'hojas-de-ruta', title: 'Hojas de ruta', subtitle: sub,
          cols: [['Número', 'text'], ['Fecha', 'text'], ['Mensajero', 'text'], ['Estado', 'text'], ['Paradas', 'num'], ['Entregadas', 'num'], ['No entregadas', 'num'], ['Cobrado', 'money'], ['Pagado al mensajero', 'money'], ['Tenía que traer', 'money'], ['Trajo', 'money'], ['Diferencia', 'money']],
          rows: g.rows.map(x => [x.number, fmtDate(x.date), x.courier, st[x.status] || x.status, x.stops, x.status === 'rendida' ? x.delivered : null, x.status === 'rendida' ? x.failed : null, x.collected, x.courierPay, x.shouldBring, x.brought, x.diff]),
          total: ['Total', '', '', '', g.stops, g.delivered, g.failed, g.collected, g.courierPay, null, null, g.diff] })) : null,
        open && g.rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'rutas-table' },
          h('thead', null, h('tr', null, h('th', null, 'Hoja'), h('th', null, 'Fecha'), h('th', null, 'Mensajero'), h('th', null, 'Estado'), h('th', { class: 'r' }, 'Paradas'), h('th', { class: 'r' }, 'Cobrado'), h('th', { class: 'r' }, 'Pagado'), h('th', { class: 'r' }, 'Diferencia'))),
          h('tbody', null, g.rows.map(x => h('tr', null, h('td', { class: 'mc-t' }, x.number), h('td', null, fmtDate(x.date)), h('td', null, x.courier),
            h('td', null, h('span', { class: 'pill ' + (x.status === 'rendida' ? 'pill-ok' : 'pill-warn') }, st[x.status] || x.status)),
            h('td', { class: 'r num' }, x.status === 'rendida' ? x.delivered + ' de ' + x.stops : String(x.stops)), h('td', { class: 'r' }, money(x.collected)), h('td', { class: 'r' }, money(x.courierPay)), h('td', { class: 'r' }, signedMoney(x.diff))))))) : null));
  }

  // Reporte de Control: lo que salió de la operatoria normal. Arriba «Para atender» (cuántos casos hay de cada cosa);
  // cada renglón abre su lista con «Ocultar» y se descarga en Excel, PDF o imagen.
  function controlSections(q) {
    const dep = C.has(state, 'deposito'), stk = C.has(state, 'stock');
    const yes = b => (b ? 'Sí' : 'No');
    const signed = v => v; // los importes ya vienen con signo
    return [
      { key: 'anulados', src: q.anulados, title: 'Remitos anulados', n: q.anulados.length, amount: q.anuladosTotal,
        groups: q.anuladosPorMotivo, cols: [['Número', 'text'], ['Cliente', 'text'], ['Fecha del remito', 'text'], ['Anulado el', 'text'], ['Motivo', 'text'], ['Importe', 'money'], ['Unidades', 'num'], ['Tenía pagos', 'money'], ['Volvió al stock', 'text'], ['Origen', 'text']],
        rows: q.anulados.map(x => [x.number, x.client, fmtDate(x.date), fmtDate(x.annulDate), x.reason, x.total, x.units, x.paid || null, stk ? yes(x.backToStock) : '—', x.origin]),
        note: 'Si tenía pagos, esa plata quedó a favor del cliente.' },
      { key: 'modificados', src: q.modificados, title: 'Remitos modificados', n: q.modificados.length, amount: q.modificadosDiff, amountLabel: 'diferencia',
        cols: [['Número', 'text'], ['Cliente', 'text'], ['Cambiado el', 'text'], ['Motivo', 'text'], ['Antes', 'money'], ['Después', 'money'], ['Diferencia', 'money'], ['Unidades', 'text'], ['Qué cambió', 'text']],
        rows: q.modificados.map(x => [x.number, x.client, fmtDate(x.date), x.what, x.fromTotal, x.toTotal, signed(x.diff), (x.fromUnits == null ? '—' : x.fromUnits) + ' → ' + (x.toUnits == null ? '—' : x.toUnits), x.fromDesc || x.toDesc ? (x.fromDesc || '—') + ' → ' + (x.toDesc || '—') : '']) },
      { key: 'ajustes', src: q.ajustes, title: 'Ajustes de caja', n: q.ajustes.length, amount: C.round2(q.sobrantesCaja - q.faltantes), amountLabel: 'faltó ' + C.formatMoney(q.faltantes) + ' · sobró ' + C.formatMoney(q.sobrantesCaja),
        groups: q.ajustesPorCuenta, cols: [['Fecha', 'text'], ['Cuenta', 'text'], ['De dónde', 'text'], ['Decía Cadelo', 'money'], ['Se contó', 'money'], ['Diferencia', 'money'], ['Nota', 'text']],
        rows: q.ajustes.map(x => [fmtDate(x.date), x.account, x.origen, x.expected, x.counted, x.amount, x.notes]),
        note: 'Diferencia negativa: faltó plata. Positiva: sobró.' },
      { key: 'borrados', src: q.borrados, title: 'Movimientos de caja borrados', n: q.borrados.length, amount: C.round2(q.borrados.reduce((t2, x) => t2 + x.amount, 0)),
        cols: [['Borrado el', 'text'], ['Qué era', 'text'], ['Fecha del movimiento', 'text'], ['Cuenta', 'text'], ['Detalle', 'text'], ['Importe', 'money']],
        rows: q.borrados.map(x => [fmtDate(x.at), x.what, x.date ? fmtDate(x.date) : '—', x.account || '—', x.full ? (x.detail || '') : 'Borrado antes del 17/12/2026: sin detalle', x.amount]) },
      stk ? { key: 'bajas', src: q.bajas, title: 'Bajas de mercadería', n: q.bajas.length, amount: q.bajasValor, amountLabel: 'a costo',
        groups: q.bajasPorMotivo, groups2: q.bajasPorRubro, cols: [['Fecha', 'text'], ['Artículo', 'text'], ['Código', 'text'], ['Cantidad', 'num'], ['Motivo', 'text'], ['Cómo', 'text'], ['Costo unitario', 'money'], ['Se perdió a costo', 'money']],
        rows: q.bajas.map(x => [fmtDate(x.date), x.article, x.code, Math.abs(x.qty), x.reason, x.how, x.cost, x.value]),
        note: q.sobrantes.length ? 'En los conteos también sobraron ' + qtyTxt(q.sobrantes.reduce((t2, x) => t2 + x.qty, 0)) + ' unidades (' + plural(q.sobrantes.length, 'artículo', 'artículos') + ').' : '' } : null,
      { key: 'saldos', src: [...q.saldosBaja, ...q.devPlata], title: 'Saldos a favor dados de baja y plata devuelta', n: q.saldosBaja.length + q.devPlata.length, amount: C.round2(q.saldosBajaTotal + q.devPlataTotal),
        cols: [['Fecha', 'text'], ['Cliente', 'text'], ['Qué', 'text'], ['Cuenta', 'text'], ['Importe', 'money']],
        rows: [...q.saldosBaja.map(x => [fmtDate(x.date), x.client, 'Saldo a favor dado de baja', '—', x.amount]), ...q.devPlata.map(x => [fmtDate(x.date), x.client, 'Devolución de plata', x.account, x.amount])] },
      stk ? { key: 'devoluciones', src: [...q.devMerc, ...q.cambios], title: 'Devoluciones y cambios de mercadería', n: q.devMerc.length + q.cambios.length, amount: q.devMercTotal,
        cols: [['Fecha', 'text'], ['Cliente', 'text'], ['Tipo', 'text'], ['Qué', 'text'], ['Remito', 'text'], ['Importe', 'money']],
        rows: [...q.devMerc.map(x => [fmtDate(x.date), x.client, 'Devolución', x.items, x.remito, x.amount]), ...q.cambios.map(x => [fmtDate(x.date), x.client, 'Cambio', x.note, '', x.diff || null])] } : null,
      { key: 'tarde', src: q.late, title: 'Cargado con fecha vieja', n: q.late.length, amount: null,
        cols: [['Qué', 'text'], ['Fecha que dice', 'text'], ['Cargado el', 'text'], ['Días después', 'num'], ['Importe', 'money']],
        rows: q.late.map(x => [x.what, fmtDate(x.date), fmtDate(x.loadedOn), x.days, x.amount]),
        note: 'Cosas cargadas más de ' + q.lateDays + ' días después de la fecha que dicen. No cuenta lo que vino de las planillas.' },
      dep ? { key: 'cancelados', src: q.cancelados, title: 'Envíos cancelados', n: q.cancelados.length, amount: null,
        cols: [['Envío', 'text'], ['Cliente', 'text'], ['Remitos', 'text'], ['Cancelado el', 'text'], ['Motivo', 'text']],
        rows: q.cancelados.map(x => [x.number, x.client, x.remitos, x.date ? fmtDate(x.date) : 'Sin fecha (antes del 17/12/2026)', x.reason]) } : null,
      dep ? { key: 'rendiciones', src: q.rendiciones, title: 'Rendiciones del mensajero con diferencia', n: q.rendiciones.length, amount: q.rendicionesDiff,
        cols: [['Hoja de ruta', 'text'], ['Mensajero', 'text'], ['Fecha', 'text'], ['Tenía que traer', 'money'], ['Trajo', 'money'], ['Diferencia', 'money']],
        rows: q.rendiciones.map(x => [x.number, x.courier, fmtDate(x.date), x.shouldBring, x.brought, x.diff]) } : null,
      { key: 'cero', src: q.enCero, title: 'Remitos en $ 0', n: q.enCero.length, amount: null,
        cols: [['Número', 'text'], ['Cliente', 'text'], ['Fecha', 'text'], ['Unidades', 'num'], ['Origen', 'text']],
        rows: q.enCero.map(x => [x.number, x.client, fmtDate(x.date), x.units, x.origin]), note: 'Completalos con «Corregir» en el remito.' },
      dep || stk ? { key: 'descuentos', src: q.bajoLista, title: 'Descuentos', n: q.bajoLista.length, amount: q.bajoListaTotal, amountLabel: 'de descuento',
        cols: [['Número', 'text'], ['Cliente', 'text'], ['Fecha', 'text'], ['Importe', 'money'], ['Descuento', 'money'], ['En los artículos', 'text'], ['Al total', 'text'], ['Motivo', 'text']],
        rows: q.bajoLista.map(x => [x.number, x.client, fmtDate(x.date), x.total, x.discount, x.lines || '—', x.totalDisc ? C.formatMoney(x.totalDisc) + (x.totalPct ? ' (' + String(x.totalPct).replace('.', ',') + ' %)' : '') : '—', x.reason || (x.totalDisc ? 'Sin motivo (de antes)' : '—')]),
        note: 'Descuentos en % por artículo, precios puestos a mano por debajo de la lista y descuentos al total con su motivo.' } : null,
      stk ? { key: 'precios', src: q.precios, title: 'Cambios de costo y de precio', n: q.precios.length, amount: null,
        cols: [['Fecha', 'text'], ['Artículo', 'text'], ['De dónde', 'text'], ['Costo antes', 'money'], ['Costo después', 'money'], ['Precio antes', 'money'], ['Precio después', 'money']],
        rows: q.precios.map(x => [fmtDate(x.date), x.article, x.source, x.fromCost, x.toCost, x.fromPrice, x.toPrice]), note: 'Se registran desde el 17/12/2026.' } : null,
    ].filter(Boolean).map(x => {
      // Quién lo hizo: aparece cuando la cuenta tiene usuarios (lo de antes queda sin nombre).
      if (!(state.users || []).length) return x;
      return { ...x, cols: [...x.cols, ['Quién', 'text']], rows: x.rows.map((r, i) => [...r, (x.src[i] && x.src[i].by) || '']) };
    });
  }
  function reportControl(back) {
    const [f, to] = periodRange(period);
    const q = Q.report(state, f, to);
    const area = repUI.area ? U.REPORT_AREAS.find(a => a.id === repUI.area) : null;
    const secs = controlSections(q).filter(x => !area || area.control.includes(x.key));
    const open = repUI.open || null;
    const toggle = k => { repUI = { view: 'control', area: repUI.area || null, open: open === k ? null : k, fromRemito: repUI.fromRemito }; render(); };
    const sub = (period ? '' : '') + fmtDate(f) + ' al ' + fmtDate(to);
    const withCases = secs.filter(x => x.n), without = secs.filter(x => !x.n);
    const amountTxt = x => x.amount == null || (!x.amount && !x.amountLabel) ? '' : x.amountLabel && /faltó/.test(x.amountLabel) ? x.amountLabel : C.formatMoney(x.amount) + (x.amountLabel ? ' ' + x.amountLabel : '');
    const only = repUI.remito || null;
    let sec = secs.find(x => x.key === open && x.n);
    if (sec && only) { const idx = sec.src.map((y, i) => (y.id === only ? i : -1)).filter(i => i >= 0); if (idx.length) sec = { ...sec, rows: idx.map(i => sec.rows[i]), src: idx.map(i => sec.src[i]), single: sec.src[idx[0]].number }; }
    const showAll = () => { repUI = { ...repUI, remito: null }; render(); };
    const cell = (v, kind) => v == null || v === '' ? h('span', { class: 'muted' }, '—') : kind === 'money' ? (v < 0 ? h('span', { class: 'neg' }, '−', money(-v)) : money(v)) : kind === 'num' ? qtyTxt(v) : String(v);
    const table = x => h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'ctl-table' },
      h('thead', null, h('tr', null, x.cols.map(([l, k]) => h('th', { class: k === 'money' || k === 'num' ? 'r' : null }, l)))),
      h('tbody', null, x.rows.map(r => h('tr', null, r.map((v, i) => h('td', { class: (x.cols[i][1] === 'money' || x.cols[i][1] === 'num' ? 'r' : '') + (i === 0 && x.key === 'tarde' ? ' mc-t' : '') }, cell(v, x.cols[i][1]))))))));
    const groupList = (title, g, isMoney) => g && g.length ? h('div', { class: 'stack', style: 'gap:4px' }, h('strong', { class: 'small' }, title),
      h('div', { class: 'chips' }, g.map(y => h('span', { class: 'chip', style: 'padding:5px 12px' }, y.key + ': ' + y.count + (isMoney && y.amount ? ' · ' + C.formatMoney(y.amount) : ''))))) : null;
    const exportAll = async () => {
      const XL = window.XLSX; if (!XL) { toast('No se pudo preparar el Excel: revisá la conexión.'); return; }
      if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
      const wb = XL.utils.book_new();
      XL.utils.book_append_sheet(wb, XL.utils.aoa_to_sheet([[state.business.name || ''], [(area ? 'Control · ' + area.label : 'Control completo') + ' · ' + sub], ['Descargado el ' + fmtDate(today())], [], ['Qué', 'Casos', 'Importe'], ...secs.map(x => [x.title, x.n, x.amount == null ? '' : x.amount])]), 'Resumen');
      for (const x of secs) if (x.n) XL.utils.book_append_sheet(wb, XL.utils.aoa_to_sheet([x.cols.map(c => c[0]), ...x.rows.map(r => r.map(v => v == null ? '' : v))]), x.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
      try { await downloads.save({ filename: (C.normalizeText(state.business.name).replace(/ /g, '-') || 'negocio') + '-control' + (area ? '-' + area.id : '') + '-' + today() + '.xlsx', data: new Blob([XL.write(wb, { bookType: 'xlsx', type: 'array' })]) }); toast('Excel descargado'); }
      catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar.'); }
    };
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, area ? 'Control · ' + area.label : 'Control completo'))),
      h('section', { class: 'card' }, h('p', { class: 'small muted' }, (area ? 'Lo que salió de lo normal en ' + area.label + ' en el período' : 'Todo lo que salió de lo normal en el período, de todas las áreas') + ': qué pasó, cuándo, por qué y quién lo hizo.'),
        periodPicker(render),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, h('button', { type: 'button', id: 'ctl-xlsx-all', onclick: exportAll }, 'Todo en Excel'))),
      h('section', { class: 'card', id: 'ctl-alerts' }, h('h3', null, 'Para atender'),
        withCases.length ? h('div', { class: 'alert-list' }, withCases.map(x => alertRow('al-ctl-' + x.key, 'warn', plural(x.n, 'caso', 'casos') + ' · ' + x.title, amountTxt(x), () => toggle(x.key), open === x.key))) : h('p', { class: 'muted' }, 'Nada fuera de lo normal en este período.'),
        without.length ? h('p', { class: 'small muted', id: 'ctl-sin' }, 'Sin novedades: ' + without.map(x => x.title).join(' · ') + '.') : null),
      sec ? h('section', { class: 'card', id: 'ctl-open' }, h('div', { class: 'row between' }, h('h3', null, sec.title), h('button', { type: 'button', id: 'ctl-hide', onclick: () => toggle(sec.key) }, 'Ocultar')),
        sec.single ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap', id: 'ctl-solo' }, h('span', { class: 'chip', style: 'padding:5px 12px' }, 'Solo el remito ' + sec.single), h('button', { type: 'button', class: 'linkish', id: 'ctl-ver-todos', onclick: showAll }, 'Ver todos')) : null,
        sec.note ? h('p', { class: 'small muted' }, sec.note) : null,
        groupList(sec.key === 'ajustes' ? 'Por cuenta' : 'Por motivo', sec.groups, true), groupList('Por rubro', sec.groups2, true),
        exportBar('ctl-' + sec.key, () => ({ file: 'control-' + sec.key, title: sec.title, subtitle: sub, cols: sec.cols, rows: sec.rows })),
        table(sec)) : null);
  }

  function reportRentabilidad(back) {
    const [f, to] = periodRange(period);
    const g = P.grossProfit(state, f, to);
    const sm = S.summary(state);
    const still = P.stillArticles(state, f, to, S.stockMap(state));
    const by = repUI.by || 'article';
    const rows = { article: g.byArticle, rubro: g.byRubro, supplier: g.bySupplier, client: g.byClient }[by];
    const head = { article: 'Artículo', rubro: 'Rubro', supplier: 'Proveedor', client: 'Cliente' }[by];
    const showQty = by !== 'client';
    const nw = 'white-space:nowrap';
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, 'Rentabilidad bruta'))),
      h('section', { class: 'card' }, periodPicker(render),
        h('div', { class: 'stats' }, statMoney('Vendido' + ivaNote(), g.revenue), statMoney('Costo de lo vendido', g.cost), statMoney('Ganancia bruta', g.gain), stat('Margen bruto', pct(g.margin))),
        g.discounts ? h('p', { class: 'small muted', id: 'rent-disc' }, 'Descuentos dados en el período: ' + C.formatMoney(g.discounts) + ' (ya restados de lo vendido; el detalle por remito está en Reportes → Control → Descuentos).') : null,
        g.labor ? h('p', { class: 'small muted' }, 'Incluye ' + C.formatMoney(g.labor) + ' de mano de obra (no tiene costo de mercadería).') : null,
        g.returned ? h('p', { class: 'small muted', id: 'rent-returns' }, 'Ya restadas las devoluciones del período: ' + C.formatMoney(g.returned) + ' (lo que volvió también devuelve su costo).') : null,
        h('p', { class: 'small muted' }, 'Ganancia bruta: lo que vendiste menos lo que te costó la mercadería que vendiste, con el costo del día de la venta. Bruto: antes de gastos fijos, sueldos, envíos e impuestos.'),
        g.unmeasured > 0 ? h('div', { class: 'msg warn', id: 'rent-unmeasured' }, h('strong', null, C.formatMoney(g.unmeasured) + ' de ventas sin costo conocido'), ' (' + (100 - (g.coverage || 0)) + '% de lo vendido): son remitos sin detalle, renglones escritos a mano o artículos sin costo cargado. No entran en la cuenta de arriba.') : null),
      h('section', { class: 'card' }, h('h3', null, 'Dónde ganás más'),
        h('div', { class: 'chips' }, [['article', 'Por artículo'], ['rubro', 'Por rubro'], ['supplier', 'Por proveedor'], ['client', 'Por cliente']].map(([k, l]) => h('button', { type: 'button', class: 'chip toggle', id: 'rent-by-' + k, 'aria-pressed': String(by === k), onclick: () => { repUI = { view: 'rentabilidad', by: k }; render(); } }, l))),
        rows.length ? exportBar('rentabilidad', () => ({ file: 'rentabilidad', title: 'Rentabilidad bruta por ' + head.toLowerCase(), subtitle: fmtDate(periodRange(period)[0]) + ' al ' + fmtDate(periodRange(period)[1]),
          cols: [[head, 'text'], ['Ganancia bruta', 'money'], ['Margen bruto', 'pct'], ['Vendido', 'money'], ['Costo', 'money'], ...(g.discounts ? [['Descuentos dados', 'money']] : []), ...(showQty ? [['Cant.', 'num']] : [])],
          rows: rows.map(x => [x.name, x.gain, x.margin, x.revenue, x.cost, ...(g.discounts ? [x.disc || 0] : []), ...(showQty ? [x.qty] : [])]),
          total: ['Total', g.gain, g.margin, g.revenue, g.cost, ...(g.discounts ? [g.discounts] : []), ...(showQty ? [null] : [])] })) : null,
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, head), h('th', { class: 'r' }, 'Ganancia bruta'), h('th', { class: 'r' }, 'Margen bruto'), h('th', { class: 'r' }, 'Vendido'), h('th', { class: 'r' }, 'Costo'), g.discounts ? h('th', { class: 'r' }, 'Descuentos dados') : null, showQty ? h('th', { class: 'r' }, 'Cant.') : null)),
          h('tbody', null, rows.slice(0, 100).map(x => h('tr', null, h('td', { style: 'min-width:120px' }, x.name),
            h('td', { class: 'r', style: nw }, h('strong', { class: x.gain < 0 ? 'neg' : '' }, money(x.gain))), h('td', { class: 'r num', style: nw }, h('span', { class: x.margin != null && x.margin < 0 ? 'neg' : '' }, pct(x.margin))),
            h('td', { class: 'r', style: nw }, money(x.revenue)), h('td', { class: 'r', style: nw }, money(x.cost)), g.discounts ? h('td', { class: 'r', style: nw }, x.disc ? money(x.disc) : '—') : null, showQty ? h('td', { class: 'r num' }, qtyTxt(x.qty)) : null)))))
          : h('p', { class: 'muted' }, 'No hubo ventas de artículos del stock en el período. Para medir la ganancia, armá los remitos con artículos (escaneando o buscando).')),
      h('section', { class: 'card' }, h('h3', null, 'Tu mercadería hoy'),
        h('div', { class: 'stats' }, statMoney('Valor a costo' + ivaNote(), sm.atCost), statMoney('Valor a precio de venta', sm.atPrice), statMoney('Ganancia bruta si se vende todo', sm.potentialGain)),
        sm.noCost ? h('p', { class: 'small muted' }, plural(sm.noCost, 'artículo no tiene', 'artículos no tienen') + ' costo cargado y no entra en estos valores.') : null,
        still.length ? [h('h4', null, 'Sin ventas en el período'), h('p', { class: 'small muted' }, 'Mercadería con stock que no se movió: plata quieta.'),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Stock'), h('th', { class: 'r' }, 'Valor a costo'))),
            h('tbody', null, still.slice(0, 20).map(x => h('tr', null, h('td', null, x.article.name), h('td', { class: 'r num' }, qtyTxt(x.qty)), h('td', { class: 'r' }, money(x.value)))))))] : null));
  }

  function repRubroChips(onlyWith) {
    const rs = (state.rubros || []).filter(r => (state.articles || []).some(a => a.rubroId === r.id));
    if (!rs.length) return null;
    const pickR = id => { repUI = { ...repUI, rubro: id }; render(); };
    return h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Rubro'),
      h('div', { class: 'chips' }, h('button', { type: 'button', id: 'rr-all', class: 'chip toggle', 'aria-pressed': String(!repUI.rubro), onclick: () => pickR(null) }, 'Todos'),
        rs.map(r => h('button', { type: 'button', id: 'rr-' + r.id, class: 'chip toggle', 'aria-pressed': String(repUI.rubro === r.id), onclick: () => pickR(r.id) }, r.name))));
  }

  function reportRanking(back) {
    const [f, to] = periodRange(period);
    const tp = P.topArticles(state, f, to, { rubroId: repUI.rubro || null });
    const by = repUI.rk || 'units';
    const sold = by === 'units' ? tp.byUnits : tp.byRevenue;
    const sub = fmtDate(f) + ' al ' + fmtDate(to) + (repUI.rubro ? ' · ' + rubroName(repUI.rubro) : '');
    const nw = 'white-space:nowrap';
    const empty = h('p', { class: 'muted' }, 'No hubo ventas de artículos del stock en el período. Se llena con los remitos armados con artículos (escaneando o buscando).');
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, 'Más vendidos'))),
      h('section', { class: 'card' }, periodPicker(render), repRubroChips()),
      h('section', { class: 'card', id: 'rk-sold' }, h('h3', null, 'Los 10 más vendidos'),
        h('div', { class: 'chips' }, [['units', 'Por unidades'], ['revenue', 'Por pesos vendidos']].map(([k, l]) => h('button', { type: 'button', id: 'rk-by-' + k, class: 'chip toggle', 'aria-pressed': String(by === k), onclick: () => { repUI = { ...repUI, rk: k }; render(); } }, l))),
        sold.length ? [exportBar('masvendidos', () => ({ file: 'mas-vendidos', title: 'Los 10 más vendidos (' + (by === 'units' ? 'por unidades' : 'por pesos') + ')', subtitle: sub,
            cols: [['#', 'num'], ['Código', 'text'], ['Artículo', 'text'], ['Unidades', 'num'], ['Vendido', 'money']], rows: sold.map((x, i) => [i + 1, x.code, x.name, x.qty, x.revenue]) })),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Unidades'), h('th', { class: 'r' }, 'Vendido'))),
            h('tbody', null, sold.map((x, i) => h('tr', null, h('td', { class: 'num' }, String(i + 1)), h('td', null, h('strong', null, x.name), x.code ? h('div', { class: 'small muted' }, x.code) : null),
              h('td', { class: 'r num' + (by === 'units' ? '' : ' muted') }, qtyTxt(x.qty)), h('td', { class: 'r', style: nw }, money(x.revenue)))))))] : empty),
      myReportAreas().includes('stock') ? h('p', { class: 'small muted', id: 'rk-gain-link' }, 'Qué artículos dejan más ganancia: ', h('button', { type: 'button', class: 'linkish', onclick: () => { repUI = { view: 'rentabilidad' }; render(); } }, 'Rentabilidad bruta → por artículo'), '.') : null);
  }

  function reportReposicion(back) {
    const rp = S.reposicion(state, { rubroId: repUI.rubro || null });
    const withMin = (state.articles || []).filter(a => a.active && a.minStock != null).length;
    return h('div', { class: 'page' }, back,
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes'), h('h1', null, 'Reposición'))),
      h('section', { class: 'card' }, repRubroChips(),
        h('div', { class: 'stats' }, stat('Artículos para reponer', String(rp.rows.length)), statMoney('Costo de reponer' + ivaNote(), rp.costo)),
        h('p', { class: 'small muted' }, 'Entran los artículos que tienen el stock en el mínimo o menos. «A pedir» es lo que falta para llegar al máximo, y el costo es a precio de costo de hoy.'),
        !withMin ? h('div', { class: 'msg info' }, 'Todavía no cargaste mínimos. Ponelos en Stock → «Poner mínimo y máximo a muchos artículos», o en la ficha de cada artículo.') : null,
        rp.rows.length ? exportBar('reposicion', () => ({ file: 'reposicion', title: 'Reposición', subtitle: fmtDate(today()) + (repUI.rubro ? ' · ' + rubroName(repUI.rubro) : ''),
          cols: [['Proveedor', 'text'], ['Código', 'text'], ['Artículo', 'text'], ['Stock', 'num'], ['Mín.', 'num'], ['Máx.', 'num'], ['A pedir', 'num'], ['Costo', 'money']],
          rows: rp.rows.map(x => [x.supplier, x.article.barcode || x.article.code, x.article.name, x.qty, x.min, x.max, x.pedir, x.costo]),
          total: ['Total', '', '', null, null, null, rp.rows.reduce((t2, x) => t2 + (x.pedir || 0), 0), rp.costo] })) : null),
      rp.groups.map(g => h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, g.supplier), h('strong', null, money(g.costo))),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Stock'), h('th', { class: 'r', style: 'white-space:nowrap' }, 'Mín./Máx.'), h('th', { class: 'r' }, 'Pedir'), h('th', { class: 'r' }, 'Costo'))),
          h('tbody', null, g.rows.map(x => h('tr', null, h('td', null, h('strong', null, x.article.name), h('div', { class: 'small muted' }, x.article.barcode || x.article.code)),
            h('td', { class: 'r num' }, h('span', { class: x.qty <= 0 ? 'neg' : '' }, qtyTxt(x.qty))), h('td', { class: 'r num small', style: 'white-space:nowrap' }, qtyTxt(x.min) + ' / ' + (x.max == null ? '—' : qtyTxt(x.max))),
            h('td', { class: 'r num' }, x.pedir == null ? h('span', { class: 'muted small' }, 'Falta el máx.') : h('strong', null, qtyTxt(x.pedir))), h('td', { class: 'r', style: 'white-space:nowrap' }, x.costo == null ? h('span', { class: 'muted' }, '—') : money(x.costo))))))))),
      withMin && !rp.rows.length ? h('section', { class: 'card' }, h('p', { class: 'muted' }, 'No hay nada para reponer: todo está por encima del mínimo.')) : null);
  }

  // Ventas: «Por semana» (cuánto se vendió) y «Por cliente» (quién compró más y compras fuera de lo habitual).
  function reportVentas(back) {
    const [f, to] = periodRange(period);
    const tab = repUI.tab === 'cliente' ? 'cliente' : 'semana';
    const tabs = h('div', { class: 'chips' }, [['semana', 'Por semana'], ['cliente', 'Por cliente']].map(([k, l]) => h('button', { type: 'button', id: 'ven-tab-' + k, class: 'chip toggle', 'aria-pressed': String(tab === k), onclick: () => { repUI = { view: 'ventas', tab: k }; render(); } }, l)));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Reportes · Ventas y clientes'), h('h1', null, 'Ventas')));
    if (tab === 'cliente') return h('div', { class: 'page' }, back, head, h('section', { class: 'card' }, tabs, periodPicker(render)), ...clientesBody(f, to));
    const v = P.sales(state, f, to);
    const weeks = X.weeks(f, to).map(w => { const a = w.from < f ? f : w.from, b = w.to > to ? to : w.to; return { ...w, v: P.sales(state, a, b) }; });
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, tabs, periodPicker(render),
        h('div', { class: 'stats' }, statMoney(v.returns ? 'Vendido (menos devoluciones)' : 'Vendido', v.total), v.returns ? statMoney('Devoluciones', -v.returns) : null, stat(C.has(state, 'deposito') ? 'Remitos' : 'Ventas', v.count), C.has(state, 'deposito') ? stat('Unidades', v.units) : null, stat('Clientes que compraron', v.clients), statMoney('Ticket promedio', v.ticket),
          h('div', { class: 'stat' }, h('span', { class: 'stat-v num ' + (v.change == null ? '' : v.change >= 0 ? 'pos' : 'neg') }, v.change == null ? '—' : (v.change > 0 ? '+' : '') + v.change + '%'), h('span', { class: 'stat-l' }, 'Contra el período anterior (' + C.formatMoney(v.prev) + ')')))),
      h('section', { class: 'card' }, h('h3', null, 'Por semana'),
        exportBar('ventas', () => ({ file: 'ventas', title: 'Ventas por semana', subtitle: fmtDate(periodRange(period)[0]) + ' al ' + fmtDate(periodRange(period)[1]),
          cols: [['Semana', 'text'], ['Vendido', 'money'], [C.has(state, 'deposito') ? 'Remitos' : 'Ventas', 'num'], ...(C.has(state, 'deposito') ? [['Unidades', 'num']] : [])],
          rows: weeks.map(w => [fmtDate(w.from) + ' – ' + fmtDate(w.to), w.v.total, w.v.count, ...(C.has(state, 'deposito') ? [w.v.units] : [])]),
          total: ['Total', v.total, v.count, ...(C.has(state, 'deposito') ? [weeks.reduce((t2, w) => t2 + (w.v.units || 0), 0)] : [])] })),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Semana'), h('th', { class: 'r' }, 'Vendido'), h('th', { class: 'r' }, C.has(state, 'deposito') ? 'Remitos' : 'Ventas'), C.has(state, 'deposito') ? h('th', { class: 'r' }, 'Unidades') : null)),
        h('tbody', null, weeks.map(w => h('tr', null, h('td', { class: 'num small' }, fmtDate(w.from) + ' – ' + fmtDate(w.to)), h('td', { class: 'r' }, money(w.v.total)), h('td', { class: 'r num' }, String(w.v.count)), C.has(state, 'deposito') ? h('td', { class: 'r num' }, String(w.v.units)) : null)))))));
  }

  // Por cliente: arriba las compras fuera de lo habitual; el ranking muestra los 10 primeros y el resto con «Ver todos».
  function clientesBody(f, to) {
    const rk = P.clientRanking(state, f, to);
    const al = P.unusualPurchases(state, today());
    const all = !!repUI.all;
    const open = id => { clientUI = { mode: 'ficha', id }; location.hash = '#clientes'; };
    const shown = all ? rk.slice(0, 500) : rk.slice(0, 10);
    return [
      h('section', { class: 'card', id: 'cli-alerts' }, h('h3', null, 'Para atender'),
        al.length ? h('div', { class: 'stack', style: 'gap:8px' }, h('p', { class: 'small muted' }, 'Compras fuera de lo habitual (últimos 7 días):'),
          al.map(u => h('div', { class: 'msg info' }, h('strong', null, u.name), ' compró ' + C.formatMoney(u.week) + (u.reason === 'limite' ? ', más que su límite de ' + C.formatMoney(u.limit) + ' por semana.' : ', cuando lo habitual es ' + C.formatMoney(u.usual) + ' por semana.'))))
          : h('p', { class: 'muted' }, 'Ninguna compra fuera de lo habitual en los últimos 7 días.')),
      h('section', { class: 'card', id: 'cli-rank' }, h('div', { class: 'row between' }, h('h3', null, all ? 'Todos los clientes que compraron' : 'Los 10 que más compraron'),
          rk.length > 10 ? h('button', { type: 'button', id: 'cli-todos', onclick: () => { repUI = { view: 'ventas', tab: 'cliente', all: !all }; render(); } }, all ? 'Ocultar' : 'Ver todos (' + rk.length + ')') : null),
        rk.length ? exportBar('clientes', () => ({ file: 'clientes', title: 'Ranking de clientes', subtitle: fmtDate(f) + ' al ' + fmtDate(to),
          cols: [['#', 'num'], ['Cliente', 'text'], ['Compró', 'money'], ['Remitos', 'num'], ['Unidades', 'num'], ['% del total', 'pct'], ['Contra el anterior', 'text']],
          rows: rk.map((x, i) => [i + 1, x.name, x.total, x.count, x.units, Math.round(x.share * 1000) / 10, x.change == null ? 'Nuevo' : (x.change > 0 ? '+' : '') + x.change + '%']),
          total: ['', 'Total (' + plural(rk.length, 'cliente', 'clientes') + ')', C.round2(rk.reduce((t2, x) => t2 + x.total, 0)), rk.reduce((t2, x) => t2 + x.count, 0), rk.reduce((t2, x) => t2 + x.units, 0), 100, ''] })) : null,
        rk.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable', id: 'cli-table' },
          h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Compró'), h('th', { class: 'r' }, 'Remitos'), h('th', { class: 'r' }, 'Unidades'), h('th', { class: 'r' }, '% del total'), h('th', { class: 'r' }, 'Contra el anterior'))),
          h('tbody', null, shown.map((x, i) => h('tr', { tabindex: '0', onclick: () => open(x.clientId), onkeydown: e => { if (e.key === 'Enter') open(x.clientId); } },
            h('td', { class: 'num' }, String(i + 1)), h('td', null, x.name), h('td', { class: 'r' }, money(x.total)), h('td', { class: 'r num' }, String(x.count)), h('td', { class: 'r num' }, String(x.units)),
            h('td', { class: 'r num' }, (x.share * 100).toFixed(1).replace('.', ',') + '%'), h('td', { class: 'r num ' + (x.change == null ? '' : x.change >= 0 ? 'pos' : 'neg') }, x.change == null ? 'Nuevo' : (x.change > 0 ? '+' : '') + x.change + '%'))))))
          : h('p', { class: 'muted' }, 'No hubo ventas en el período.'),
        h('p', { class: 'small muted' }, 'Para ponerle a un cliente un límite de aviso, entrá a su ficha. Si no tiene límite, Cadelo mide lo habitual de sus primeras 2 semanas.')),
    ];
  }

  function refreshNav() { const el = document.getElementById('nav-name'); if (el) el.textContent = state.business.name || 'Tu negocio'; }

  function greeting() {
    const hr = new Date().getHours();
    return hr < 6 ? 'Buenas noches' : hr < 13 ? 'Buen día' : hr < 20 ? 'Buenas tardes' : 'Buenas noches';
  }
  function longDate() {
    try { return new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return C.isoDate(new Date()); }
  }

  function viewHome() {
    const b = state.business;
    const dep = C.has(state, 'deposito');
    const actions = [
      !canArea('clientes') ? null : ['Buscar un cliente', state.clients.length + ' clientes cargados', () => { clientUI = { mode: 'list' }; focusPickerSoon = true; location.hash = '#clientes'; }],
      !dep || !canArea('remitos', 'mod') ? null : ['Generar remito', 'Con tu logo y número automático', () => { draft = newDraft(); remitoUI = { mode: 'nuevo' }; location.hash = '#remitos'; render(); focusLater('rem-client'); }],
      dep || !canArea('caja', 'mod') ? null : ['Registrar una venta', 'Lo que cobraste, con cliente o sin', () => { cobroForm = newCobro(); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-client'); }],
      !dep || !canArea('caja', 'mod') ? null : ['Cargar un cobro', 'Reparte solo entre sus remitos', () => { cobroForm = newCobro(); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-client'); }],
      !canArea('caja', 'mod') ? null : ['Cargar un gasto', 'Compras, pagos, retiros', () => { movForm = newMov(); cajaUI = { tab: 'movimiento' }; location.hash = '#caja'; render(); }],
      !dep || !canArea('deposito', 'mod') ? null : ['Armar envíos del día', 'Pedidos pendientes y hoja de ruta', () => { depUI = { open: 'pend' }; location.hash = '#deposito'; render(); }],
    ];
    return h('div', { class: 'page' },
      h('div', { class: 'hello' }, logoBox('logo'),
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'muted', style: 'text-transform:capitalize' }, longDate()), h('h1', null, greeting() + ', ' + (b.name || 'bienvenido') + '.'))),
      h('p', { class: 'muted', style: 'max-width:60ch' }, 'Esta es la pantalla de bienvenida: no muestra números, por si alguien está mirando. Los números están en el Tablero.'),
      (() => { // Aparatos que piden entrar: solo para los dueños que aprueban.
        const ap = window.Nube && window.Nube.aparatos && window.Nube.aparatos.info(); if (!ap || (!ap.pending && !ap.expiring)) return null;
        return h('section', { class: 'card', id: 'home-aparatos' }, h('h3', null, 'Para atender'),
          h('div', { class: 'row between', style: 'gap:10px;align-items:center' }, h('span', null, [ap.pending ? plural(ap.pending, 'aparato pide entrar', 'aparatos piden entrar') : null, ap.expiring ? plural(ap.expiring, 'aparato vence', 'aparatos vencen') + ' en los próximos 3 días' : null].filter(Boolean).join(' · ')),
            h('button', { type: 'button', class: 'primary', id: 'home-aparatos-ver', onclick: () => window.Nube.aparatos.open() }, 'Ver'))); })(),
      !canArea('reportes') ? null : h('div', { class: 'row' }, h('a', { class: 'btn', href: '#reportes', onclick: () => { repUI = { view: null }; }, style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Ver reportes →')),
      (() => { // Cargas abiertas: a la vista apenas se entra. Sin importes, como todo Inicio (están en el Tablero y en Remitos).
        if (!dep || !canArea('remitos')) return null; const l = G.listOpen(state, today()); if (!l.length) return null; const ov = l.filter(x => x.overdue).length;
        return h('section', { class: 'card cargas-box' + (ov ? ' warn' : ''), id: 'home-cargas' }, h('div', { class: 'row between', style: 'gap:10px;align-items:center' },
          h('div', { class: 'stack', style: 'gap:2px' }, h('h3', { style: 'margin:0' }, 'Cargas abiertas'),
            h('div', { class: 'cargas-big' }, plural(l.length, 'carga para cerrar', 'cargas para cerrar')),
            h('span', { class: 'small ' + (ov ? 'warn-text' : 'muted') }, ov ? plural(ov, 'pasó los días de aviso', 'pasaron los días de aviso') + '. Generá los remitos.' : 'Cuando terminen, generá los remitos.')),
          h('button', { type: 'button', class: 'primary', id: 'home-cargas-ver', onclick: () => { remitoUI = { mode: 'list', cargasOpen: true }; location.hash = '#remitos'; render(); } }, 'Ver cargas'))); })(),
      !state.clients.length && !state.remitos.length && canArea('clientes', 'mod') ? h('section', { class: 'card' }, h('h2', null, 'Traé tus datos'),
        h('p', { class: 'muted' }, 'Si ya venías trabajando con otro sistema o con planillas, empezá por acá. Si no, saltealo: ' + (dep ? 'los clientes y remitos se van creando' : 'los clientes se van creando') + ' a medida que cargás.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'primary', id: 'home-imp-cli', onclick: () => { clientUI = { mode: 'importar', step: 'archivo' }; location.hash = '#clientes'; render(); } }, '1. Importar clientes'),
          !dep || !canArea('remitos', 'mod') ? null : h('button', { type: 'button', id: 'home-imp-rem', onclick: () => { remitoUI = { mode: 'importar', step: 'archivo' }; location.hash = '#remitos'; render(); } }, '2. Importar remitos'))) : null,
      !actions.filter(Boolean).length ? null : h('section', { class: 'stack' }, h('h2', null, 'Accesos rápidos'),
        h('div', { class: 'quick' }, actions.filter(Boolean).map(([a, s, fn]) => h('button', { type: 'button', disabled: !fn, onclick: fn || null }, a, h('span', null, s))))),
      window.Nube ? null : h('div', { class: 'msg info' }, 'Versión demo: los datos se guardan en este navegador. Descargá un respaldo cada tanto desde Configuración.'),
      h('p', { class: 'small muted' }, 'Tenés ' + C.PLANS[C.planOf(state)].label + '. ', h('a', { href: '#habilitacion', id: 'go-habilitacion', style: 'color:inherit' }, 'Habilitación (solo Cadelo)')));
  }

  function viewBoard() {
    const hidden = state.ui.hideAmounts;
    const td = C.isoDate(new Date());
    const b = X.balances(state);
    const d = X.debtors(state, td);
    const credit = X.creditors(state).reduce((s2, x) => s2 + x.credit, 0);
    const t0 = new Date(td + 'T12:00:00');
    const mFrom = C.isoDate(new Date(t0.getFullYear(), t0.getMonth(), 1, 12));
    const sum = X.periodSummary(state, mFrom, td);
    const gaps = R.missingNumbers(state, { own: true });
    const late = d.list.filter(x => x.bucket !== 'al dia');
    const dowT = (t0.getDay() + 6) % 7; const lastSun = new Date(t0); lastSun.setDate(t0.getDate() - dowT - 1);
    const alerts = [
      storagePct() >= 70 ? ['warn', 'Se está llenando el espacio para guardar en este navegador (usado ' + storagePct() + ' %). Descargá un respaldo.', '#configuracion', () => {}] : null,
      late.length ? ['warn', late.length + (late.length === 1 ? ' cliente debe' : ' clientes deben') + ' hace más de ' + d.overdueDays + ' días.', '#caja', () => { cajaUI = { tab: 'deudores' }; }] : null,
      ...(() => { if (!credit) return []; const st = X.creditors(state).map(x => X.creditStatus(state, x.clientId, td)); const exp = st.reduce((t, x) => t + x.expired, 0), soon = st.reduce((t, x) => t + x.soon, 0); const go = () => { cajaUI = { tab: 'deudores' }; };
        return [['info', 'Les debés ' + C.formatMoney(credit) + ' en mercadería a clientes (saldos a favor).', '#caja', go],
          soon ? ['warn', 'En los próximos 5 días vencen ' + C.formatMoney(soon) + ' de saldos a favor.', '#caja', go] : null,
          exp ? ['warn', 'Hay ' + C.formatMoney(exp) + ' de saldos a favor vencidos: dalos de baja o respetalos.', '#caja', go] : null]; })(),
      b.pending ? ['info', 'Hay ' + C.formatMoney(b.pending) + ' cobrados que todavía no se acreditaron.', '#caja', () => { cajaUI = { tab: 'movimientos' }; }] : null,
      gaps.length ? ['warn', 'Faltan números de remito en la secuencia.', '#remitos', () => { remitoUI = { mode: 'list' }; }] : null,
      R.notSent(state).length ? ['warn', plural(R.notSent(state).length, 'remito hecho en Cadelo sin enviar', 'remitos hechos en Cadelo sin enviar') + ' (no se descargaron ni se mandaron).', '#remitos', () => { remitoUI = { mode: 'mandar' }; }] : null,
      ...(() => { const l = G.listOpen(state, td); if (!l.length) return []; const ov = l.filter(x => x.overdue), tot = C.round2(l.reduce((t2, x) => t2 + x.total, 0));
        return [[ov.length ? 'warn' : 'info', 'Cargas abiertas: ' + plural(l.length, 'carga', 'cargas') + ' por ' + C.formatMoney(tot) + (ov.length ? ' · ' + (ov.length === 1 ? 'la de ' + ov[0].name + ' lleva ' + ov[0].days + ' días' : plural(ov.length, 'pasó', 'pasaron') + ' los días de aviso') : '') + '. Generá los remitos.', '#remitos', () => { remitoUI = { mode: 'list', cargasOpen: true }; }]]; })(),
      state.remitos.length && (!state.closedUntil || state.closedUntil < C.isoDate(lastSun)) ? ['info', 'La semana pasada todavía no está cerrada.', '#caja', () => { cajaUI = { tab: 'arqueo' }; }] : null,
      D.pendingDeliveries(state, td).some(p => p.days > ((state.alerts && state.alerts.storedOrderDays) || 30)) ? ['warn', 'Hay pedidos guardados hace más de ' + ((state.alerts && state.alerts.storedOrderDays) || 30) + ' días.', '#deposito', () => { depUI = { open: 'pend' }; }] : null,
      (state.routes || []).some(r => r.status === 'en_calle') ? ['info', 'Hay hojas de ruta sin rendir.', '#logistica', () => { logUI = { open: 'en_calle' }; }] : null,
      state.accounts.some(a => a.opening == null) ? ['warn', 'Hay cuentas sin saldo inicial.', '#configuracion', null] : null,
      ...(() => { const ym = td.slice(0, 7), prev = W.monthStatus(state, W.addMonths(ym, -1)).filter(x => x.pending), cur = W.monthStatus(state, ym).filter(x => x.pending);
        const goPay = () => { movForm = { ...newMov(), kind: 'pago', family: 'sueldos' }; cajaUI = { tab: 'movimiento' }; };
        return [prev.length && Number(td.slice(8, 10)) > 5 ? ['warn', 'Falta pagar sueldos de ' + W.monthName(W.addMonths(ym, -1)) + ': ' + prev.map(x => x.name).join(', ') + ' (' + C.formatMoney(prev.reduce((t, x) => t + x.due, 0)) + ').', '#caja', goPay] : null,
          cur.length && Number(td.slice(8, 10)) >= 25 ? ['info', 'Se vienen los sueldos de ' + W.monthName(ym) + ': ' + C.formatMoney(cur.reduce((t, x) => t + x.due, 0)) + '.', '#caja', goPay] : null]; })(),
      ...(() => { const py = PV.payables(state, td); return [
        py.overdue.length ? ['warn', 'Tenés ' + plural(py.overdue.length, 'factura vencida', 'facturas vencidas') + ' de proveedores: ' + C.formatMoney(py.overdue.reduce((t, x) => t + x.due, 0)) + '.', '#reportes', () => { repUI = { view: 'proveedores' }; }] : null,
        py.soon.length ? ['info', 'Esta semana vencen ' + C.formatMoney(py.soon.reduce((t, x) => t + x.due, 0)) + ' a proveedores.', '#reportes', () => { repUI = { view: 'proveedores' }; }] : null]; })(),
      ...P.unusualPurchases(state, td).slice(0, 3).map(u => ['info', u.name + ' compró ' + C.formatMoney(u.week) + ' en los últimos 7 días' + (u.reason === 'limite' ? ', más que su límite de ' + C.formatMoney(u.limit) + '.' : ', más de lo habitual (' + C.formatMoney(u.usual) + ' por semana).'), '#reportes', () => { repUI = { view: 'clientes' }; }]),
      ...F.alertasMonotributo(state, td).map(a => [a.nivel === 'atencion' ? 'warn' : 'info', state.business.language === 'tecnico' ? a.tecnico : a.sencillo, '#caja', () => { cajaUI = { tab: 'impuestos' }; }]),
    ].filter(Boolean);
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Tablero'), h('h1', null, 'Cómo está el negocio hoy')),
        h('button', { type: 'button', id: 'eye', 'aria-pressed': String(hidden), onclick: () => set({ ...state, ui: { ...state.ui, hideAmounts: !hidden } }) }, hidden ? 'Mostrar montos' : 'Ocultar montos')),
      alerts.length ? h('section', { class: 'stack', style: 'gap:8px' }, alerts.map(([k, txt, href, fn]) => h('a', { class: 'msg ' + k + ' alert-link', href, onclick: () => { if (fn) fn(); } }, txt, h('span', { 'aria-hidden': 'true' }, ' →')))) : h('div', { class: 'msg info' }, 'Sin alertas. Todo en orden.'),
      h('div', { class: 'stats' }, statMoney('Plata en cuentas', b.total), statMoney(t('receivables'), d.total), statMoney(state.business.language === 'tecnico' ? 'Saldos acreedores de clientes' : 'Saldos a favor de clientes', C.round2(credit)), statMoney('Ventas del mes', sum.ventas), statMoney('Cobrado del mes', sum.cobrado), statMoney('Egresos del mes', sum.egresos)),
      h('section', { class: 'card' }, h('h3', null, t('accounts')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', null, 'Tipo'), h('th', { class: 'r' }, 'Saldo'), h('th', { class: 'r' }, 'A acreditar'))),
          h('tbody', null, b.list.map(x => h('tr', null, h('td', null, h('strong', null, x.account.name)), h('td', { class: 'muted small' }, C.ACCOUNT_TYPES[x.account.type].label),
            h('td', { class: 'r' }, money(x.balance)), h('td', { class: 'r' }, x.pending ? money(x.pending) : h('span', { class: 'muted' }, '—'))))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, ''), h('td', { class: 'r' }, money(b.total)), h('td', { class: 'r' }, b.pending ? money(b.pending) : '')))))),
      h('p', { class: 'muted small' }, 'Saldo inicial cargado el ' + fmtDate(state.openingDate) + '. Desde ahí, todo se calcula solo con cobros, gastos, retiros y pases.'));
  }

  function viewSoon(m) {
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Etapa ' + m.stage), h('h1', null, m.label))),
      h('div', { class: 'soon-box' }, h('h3', null, 'Esta sección llega en la etapa ' + m.stage), h('p', { class: 'muted' }, 'Lo que vas a poder hacer:'), h('ul', null, (SOON[m.id] || []).map(x => h('li', null, x)))));
  }

  // Cuánto espacio del navegador se usa, con aviso desde el 70 %.
  function spaceSection() {
    const p = storagePct(), lvl = p >= 90 ? 'bad' : p >= 70 ? 'warn' : 'ok';
    return h('section', { class: 'card', id: 'cfg-espacio' }, h('h2', null, 'Espacio para guardar'),
      h('p', null, h('strong', { id: 'space-pct' }, 'Usás el ' + p + ' %'), ' del espacio de este navegador (' + mb(storedChars) + ' MB de unos ' + mb(STORE_LIMIT) + ' MB).'),
      h('div', { class: 'meter meter-' + lvl, role: 'img', 'aria-label': 'Espacio usado: ' + p + ' %' }, h('span', { style: 'width:' + Math.max(p, 1) + '%' })),
      lvl === 'ok' ? h('p', { class: 'muted small' }, 'Todo se guarda en este navegador: artículos, remitos, clientes, caja y movimientos. Cuando pase el 70 %, Cadelo te avisa acá, en el Tablero y en el menú.')
        : h('div', { class: 'msg warn', id: 'space-warn' }, p >= 90 ? 'Queda muy poco espacio. Descargá un respaldo ya: si se llena, Cadelo deja de guardar. La solución es pasar a la versión en la nube.' : 'Se está llenando el espacio. Descargá un respaldo y conviene ir pasando a la versión en la nube, que no tiene este límite.'));
  }

  /* ----- Usuarios de la cuenta (versión en la nube) ----- */
  let usrUI = { mode: null, name: '', perms: null, edit: null, editPerms: null, confirm: null };
  // Cuadro de permisos: una línea por área con «No ve · Ve · Modifica». Con todo en «Modifica», una pregunta más: Configuración.
  function permsGrid(p, onChange) {
    const areas = U.areasFor(state);
    const all = areas.every(a => p[a.id] === 'mod');
    return h('div', { class: 'perm-grid', id: 'perm-grid' },
      areas.map(a => h('div', { class: 'perm-row', id: 'perm-' + a.id },
        h('span', { class: 'perm-lbl' }, a.label),
        h('div', { class: 'chips' }, Object.keys(U.LEVELS).map(l => h('button', { type: 'button', class: 'chip toggle', id: 'perm-' + a.id + '-' + l, 'aria-pressed': String(p[a.id] === l),
          onclick: () => { const np = { ...p, [a.id]: l }; if (l !== 'mod') np.config = false; onChange(np); } }, U.LEVELS[l]))))),
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-top:6px' },
        h('button', { type: 'button', id: 'perm-todo', onclick: () => onChange({ ...U.full(), config: !!p.config && all }) }, 'Todo en «Modifica»'),
        h('button', { type: 'button', id: 'perm-nada', onclick: () => onChange(U.blank()) }, 'Nada')),
      all ? h('div', { class: 'perm-row', id: 'perm-config' }, h('span', { class: 'perm-lbl' }, '¿Puede entrar a Configuración?'),
        h('div', { class: 'chips' },
          h('button', { type: 'button', class: 'chip toggle', id: 'perm-cfg-si', 'aria-pressed': String(!!p.config), onclick: () => onChange({ ...p, config: true }) }, 'Sí'),
          h('button', { type: 'button', class: 'chip toggle', id: 'perm-cfg-no', 'aria-pressed': String(!p.config), onclick: () => onChange({ ...p, config: false }) }, 'No')),
        h('span', { class: 'small muted', style: 'flex-basis:100%' }, 'Configuración incluye crear usuarios y darles permisos.')) : null);
  }
  function permsText(u) {
    if (u.role === 'dueno') return 'Todo';
    const p = U.permsOf(state, u.id), areas = U.areasFor(state);
    if (areas.every(a => p[a.id] === 'mod')) return p.config ? 'Todo, con Configuración' : 'Todo, sin Configuración';
    const parts = areas.filter(a => p[a.id] !== 'no').map(a => a.label + ': ' + U.LEVELS[p[a.id]]);
    return parts.length ? parts.join(' · ') : 'No ve nada';
  }
  function usersSection() {
    const me = curUser();
    const manage = U.canManage(state, me.id);
    const act = U.active(state);
    const add = () => {
      const r = U.addUser(state, { name: usrUI.name, today: today(), perms: usrUI.perms });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); goConfig('cfg-usuarios'); return; }
      flash = null; usrUI = { mode: null, name: '', perms: null, edit: null, confirm: null }; set(r.state); toast('Usuario «' + r.user.name + '» creado');
    };
    const savePerms = u => {
      const r = U.setPerms(state, u.id, usrUI.editPerms, { byId: me.id });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; usrUI = { ...usrUI, edit: null, editPerms: null }; set(r.state); toast('Permisos de «' + u.name + '» guardados');
    };
    const editing = usrUI.edit && act.find(u => u.id === usrUI.edit);
    return h('section', { class: 'card', id: 'cfg-usuarios' }, h('h2', null, 'Usuarios'),
      h('p', { class: 'muted small' }, 'Cada persona entra con el mail y la clave del negocio y su usuario, y ve y hace solo lo que le habilitaste. Lo que carga cada una queda firmado con su nombre (se ve en Reportes → Control). Hasta ' + U.MAX_USERS + ' usuarios.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'usr-table' },
        h('thead', null, h('tr', null, h('th', null, 'Usuario'), h('th', null, 'Qué es'), h('th', null, 'Puede'), h('th', null, 'Desde'), manage ? h('th', null, '') : null)),
        h('tbody', null, act.map(u => h('tr', { id: 'usr-' + U.key(u.name) },
          h('td', null, h('strong', null, u.name), u.id === me.id ? h('span', { class: 'pill pill-info', style: 'margin-left:6px' }, 'Vos') : null,
            usrUI.sign === u.id ? h('div', { class: 'row', style: 'gap:6px;margin-top:6px;flex-wrap:wrap' },
                h('input', { id: 'usr-sign-in', type: 'text', value: usrUI.signVal != null ? usrUI.signVal : (u.signName || ''), placeholder: RC.signerName({ name: u.name }), style: 'width:150px', 'aria-label': 'Nombre con el que firma', oninput: e => { usrUI.signVal = e.target.value; } }),
                h('button', { type: 'button', class: 'primary', id: 'usr-sign-save', onclick: () => { const r = U.setSignName(state, u.id, usrUI.signVal != null ? usrUI.signVal : (u.signName || '')); if (!r.ok) { toast(r.error); return; } usrUI = { ...usrUI, sign: null, signVal: null }; set(r.state); toast('Firma guardada'); } }, 'Guardar'),
                h('button', { type: 'button', id: 'usr-sign-cancel', onclick: () => { usrUI = { ...usrUI, sign: null, signVal: null }; render(); } }, 'Cancelar'))
              : h('div', { class: 'small muted' }, 'Firma los reclamos como «' + RC.signerName(u) + '» ', manage || u.id === me.id ? h('button', { type: 'button', class: 'linkish', id: 'usr-sign-' + U.key(u.name), onclick: () => { usrUI = { ...usrUI, sign: u.id, signVal: null }; render(); focusLater('usr-sign-in'); } }, 'Cambiar') : null)),
          h('td', null, U.ROLES[u.role] || 'Usuario'), h('td', { class: 'small' }, permsText(u)), h('td', { class: 'num small' }, u.createdAt ? fmtDate(u.createdAt) : '—'),
          manage ? h('td', { class: 'r' }, u.id === me.id || u.role === 'dueno' ? null
            : usrUI.confirm === u.id ? h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { type: 'button', class: 'danger solid', id: 'usr-del-yes', onclick: () => { const r = U.removeUser(state, u.id, { byId: me.id, today: today() }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } usrUI.confirm = null; flash = null; set(r.state); toast('«' + u.name + '» ya no puede entrar'); } }, 'Sí, dar de baja'), h('button', { type: 'button', id: 'usr-del-no', onclick: () => { usrUI.confirm = null; render(); } }, 'Cancelar'))
            : h('div', { class: 'row', style: 'justify-content:flex-end;gap:8px' },
                h('button', { type: 'button', id: 'usr-perm-' + U.key(u.name), onclick: () => { usrUI = { ...usrUI, mode: null, edit: u.id, editPerms: U.permsOf(state, u.id), confirm: null }; render(); goConfig('usr-edit'); } }, 'Permisos'),
                h('button', { type: 'button', class: 'danger', id: 'usr-del-' + U.key(u.name), onclick: () => { usrUI.confirm = u.id; render(); } }, 'Dar de baja'))) : null))))),
      manage && editing ? h('div', { class: 'card inset', id: 'usr-edit' },
        h('h3', null, 'Permisos de ' + editing.name),
        permsGrid(usrUI.editPerms, np => { usrUI.editPerms = np; render(); }),
        h('div', { class: 'row', style: 'gap:8px;margin-top:10px' },
          h('button', { type: 'button', class: 'primary', id: 'usr-edit-save', onclick: () => savePerms(editing) }, 'Guardar permisos'),
          h('button', { type: 'button', id: 'usr-edit-cancel', onclick: () => { usrUI = { ...usrUI, edit: null, editPerms: null }; render(); } }, 'Cancelar'))) : null,
      !manage ? h('p', { class: 'small muted' }, 'Los usuarios y sus permisos los maneja el dueño de la cuenta.')
      : act.length >= U.MAX_USERS ? h('p', { class: 'small muted' }, 'Ya hay ' + U.MAX_USERS + ' usuarios: es el máximo por ahora.')
      : usrUI.mode === 'new' ? h('div', { class: 'card inset', id: 'usr-new-box' },
          h('h3', null, 'Nuevo usuario'),
          h('label', { class: 'field' }, h('span', null, 'Nombre de usuario'), h('input', { id: 'usr-new', type: 'text', value: usrUI.name, placeholder: 'Por ejemplo: carolina', autocomplete: 'off', oninput: e => { usrUI.name = e.target.value; } })),
          h('p', { class: 'small muted', style: 'margin:8px 0 4px' }, 'Qué puede hacer en cada parte:'),
          permsGrid(usrUI.perms, np => { usrUI.perms = np; render(); }),
          h('div', { class: 'row', style: 'gap:8px;margin-top:10px' },
            h('button', { type: 'button', class: 'primary', id: 'usr-add', onclick: add }, 'Crear usuario'),
            h('button', { type: 'button', id: 'usr-new-cancel', onclick: () => { usrUI = { ...usrUI, mode: null, name: '', perms: null }; flash = null; render(); } }, 'Cancelar')))
      : h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'usr-new-open', onclick: () => { usrUI = { ...usrUI, mode: 'new', name: '', perms: U.blank(), edit: null, confirm: null }; render(); goConfig('usr-new-box'); focusLater('usr-new'); } }, 'Nuevo usuario')),
      h('p', { class: 'small muted' }, 'Dar de baja no borra nada: lo que hizo esa persona sigue firmado con su nombre.'),
      manage ? lockBox() : null);
  }
  // Cuánto tiempo sin usar espera Cadelo antes de pedir de nuevo la clave y el usuario.
  function lockBox() {
    const txt = m => m >= 60 && m % 60 === 0 ? (m === 60 ? '1 hora' : m / 60 + ' horas') : m + ' min';
    const pick = (kind, m) => { const r = U.setLockMinutes(state, kind, m); if (!r.ok) { toast(r.error); return; } set(r.state); toast(U.LOCK_KINDS[kind] + ': pide la clave después de ' + txt(m) + ' sin usar'); };
    return h('div', { class: 'card inset', id: 'cfg-bloqueo' },
      h('h3', null, 'Pedir de nuevo la clave'),
      h('p', { class: 'small muted' }, 'Si nadie toca Cadelo durante este tiempo, pide de nuevo la clave del negocio y el usuario. Lo que se estaba cargando no se pierde. Vale para todos los usuarios de la cuenta.'),
      Object.entries(U.LOCK_KINDS).map(([k, l]) => { const cur = U.lockMinutes(state, k); return h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, l),
        h('div', { class: 'row' }, U.LOCK_OPTIONS[k].map(m => h('button', { type: 'button', class: 'chip toggle', id: 'lock-' + k + '-' + m, 'aria-pressed': String(cur === m), onclick: () => pick(k, m) }, txt(m))),
          U.LOCK_OPTIONS[k].includes(cur) ? null : h('span', { class: 'chip', style: 'padding:5px 12px' }, txt(cur)))); }),
      h('p', { class: 'small muted' }, 'El cambio se aplica la próxima vez que se abre Cadelo en cada aparato.'));
  }
  function viewConfig() {
    const sections = C.stepsFor(state).map(s => h('section', { class: 'card', id: 'cfg-' + s.id }, h('h2', null, s.title), h('p', { class: 'muted small' }, LEADS[s.id]), blocks[s.id]()));
    const pol = (state.policy && state.policy.refunds) || 'saldo';
    if (C.has(state, 'stock')) sections.push(h('section', { class: 'card', id: 'cfg-servicios' }, h('h2', null, 'Trabajos y servicios'),
      h('p', { class: 'muted small' }, '¿Hacés trabajos para tus clientes (reparaciones, instalaciones, service)? Se suma la sección «Trabajos» con órdenes de trabajo: presupuesto, materiales que salen del stock y remito al terminar.'),
      h('div', { class: 'chips' },
        h('button', { type: 'button', id: 'svc-si', class: 'chip toggle', 'aria-pressed': String(!!state.business.services), onclick: () => set({ ...state, business: { ...state.business, services: true } }) }, 'Sí, hago trabajos'),
        h('button', { type: 'button', id: 'svc-no', class: 'chip toggle', 'aria-pressed': String(!state.business.services), onclick: () => set({ ...state, business: { ...state.business, services: false } }) }, 'No, solo vendo'))));
    if (curUser()) sections.unshift(usersSection());
    sections.push(colorsSection());
    sections.push(salarySection());
    sections.push(h('section', { class: 'card', id: 'cfg-clave' }, h('h2', null, 'Clave para ver los números'),
      h('p', { class: 'muted small' }, 'Protegé los Reportes, el Tablero y el Resumen de caja con una clave de 4 a 6 números, para que no los vea cualquiera que use la compu. En la versión en línea esto pasa a ser por usuario y permisos.'),
      locked() ? viewLock('o quitar la clave', true)
      : state.security && state.security.pinHash
        ? h('div', { class: 'row' }, h('span', { class: 'pill pill-ok' }, 'Clave activada'), h('button', { type: 'button', class: 'danger', id: 'pin-off', onclick: () => { set({ ...state, security: { pinHash: null } }); unlocked = false; toast('Clave desactivada'); } }, 'Quitar clave'))
        : h('div', { class: 'inline-add' }, h('input', { id: 'pin-new', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', placeholder: '4 a 6 números', 'aria-label': 'Nueva clave' }),
            h('button', { type: 'button', class: 'primary', id: 'pin-set', onclick: async () => { const v = document.getElementById('pin-new').value.trim(); if (!/^\d{4,6}$/.test(v)) { flash = { kind: 'error', text: 'La clave tiene que ser de 4 a 6 números.' }; render(); return; } const hsh = await pinHash(v); flash = null; unlocked = true; set({ ...state, security: { pinHash: hsh } }); toast('Clave activada'); } }, 'Activar clave'))));
    sections.push(h('section', { class: 'card', id: 'cfg-devoluciones' }, h('h2', null, 'Devoluciones'), h('p', { class: 'muted small' }, 'Cuando un cliente devuelve mercadería, ¿qué hace tu negocio?'),
      h('div', { class: 'choice-grid' }, [['saldo', 'Queda saldo a favor', 'No se devuelve plata: se usa en la próxima compra.'], ['dinero', 'Se devuelve la plata', 'Sale de la cuenta que elijas.'], ['ambas', 'Depende del caso', 'Se elige en cada devolución.']].map(([k, l, d]) =>
        h('button', { type: 'button', class: 'choice', 'aria-pressed': String(pol === k), onclick: () => set({ ...state, policy: { ...state.policy, refunds: k } }) }, h('strong', null, l), h('span', null, d)))),
      h('span', { style: 'font-weight:600' }, '¿Cuánto tiempo tiene el cliente para usar su saldo a favor?'),
      h('div', { class: 'chips' }, [[null, 'No vence'], [30, '30 días'], [60, '60 días'], [90, '90 días']].map(([k, l]) => h('button', { type: 'button', id: 'cdays-' + (k || 'no'), class: 'chip toggle', 'aria-pressed': String(((state.policy && state.policy.creditDays) || null) === k), onclick: () => set({ ...state, policy: { ...state.policy, creditDays: k } }) }, l))),
      h('p', { class: 'small muted' }, 'Si vence, Cadelo avisa 5 días antes y, una vez vencido, lo podés dar de baja o respetarlo igual.')));
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Configuración'), h('h1', null, 'Tu negocio'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      sections,
      planillasSection(),
      spaceSection(),
      h('section', { class: 'card', id: 'cfg-respaldo' }, h('h2', null, 'Respaldo'),
        h('p', { class: 'muted small' }, window.Nube ? 'Tus datos están guardados en la nube. El respaldo es una copia extra, por las dudas.' : 'Tus datos están guardados solo en este navegador. Si se borra el historial o cambiás de compu, se pierden: descargá un respaldo cada tanto.'),
        bkSection(),
        h('div', { class: 'row' },
          downloads ? h('button', { type: 'button', class: 'primary', onclick: downloadBackup }, 'Descargar respaldo') : h('span', { class: 'muted small' }, 'La descarga no está disponible en esta vista.'),
          h('span', { class: 'btn file-btn' }, 'Restaurar respaldo', restoreInput()))),
      h('section', { class: 'card', id: 'cfg-borrar' }, h('h2', null, 'Empezar de cero'),
        confirming === 'wipe'
          ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar todos los datos de este navegador?'), h('span', { class: 'small' }, 'No se puede deshacer. Si querés conservarlos, descargá un respaldo antes.'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; set(C.emptyState()); location.hash = '#inicio'; } }, 'Sí, borrar todo'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'wipe'; render(); } }, 'Borrar todos los datos'))));
  }

  /* ----- Traer las planillas de Excel (caja y despacho) ----- */
  let plUI = { caja: null, desp: null, cajaName: '', despName: '', map: null, result: null, busy: '' };

  async function readBook(file) {
    if (!window.XLSX) throw new Error('No se pudo cargar el lector de Excel. Revisá la conexión y recargá la página.');
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    const out = {};
    for (const n of wb.SheetNames) out[n] = window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: true });
    return out;
  }

  function planillaInput(kind) {
    return h('input', {
      type: 'file', id: 'pl-' + kind, accept: '.xlsx,.xls,.xlsm', 'aria-label': kind === 'caja' ? 'Elegir planilla de caja' : 'Elegir planilla de despacho',
      onchange: async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        plUI = { ...plUI, busy: 'Leyendo ' + f.name + '…', result: null }; flash = null; render();
        await new Promise(r => setTimeout(r, 30));
        try {
          const book = await readBook(f);
          const r = kind === 'caja' ? PL.readCaja(book) : PL.readDespachos(book);
          if (!r.ok) { plUI = { ...plUI, busy: '' }; flash = { kind: 'error', text: r.error }; render(); return; }
          if (kind === 'caja') plUI = { ...plUI, caja: r, cajaName: f.name, map: PL.suggestAccounts(state, PL.planillaAccounts(r)), busy: '' };
          else plUI = { ...plUI, desp: r, despName: f.name, busy: '' };
        } catch (e) { plUI = { ...plUI, busy: '' }; flash = { kind: 'error', text: 'No pude leer ' + f.name + ': ' + e.message }; }
        render();
      },
    });
  }

  function planillasSection() {
    const u = plUI;
    const names = u.caja ? PL.planillaAccounts(u.caja) : [];
    const setMap = (n, v) => { plUI = { ...plUI, map: { ...plUI.map, [n]: v }, result: null }; render(); };
    const accRow = (n, i) => {
      const m = (u.map && u.map[n]) || { newName: n };
      return h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, '«' + n + '» de la planilla va a:'),
        h('div', { class: 'chips' },
          state.accounts.map(a => h('button', { type: 'button', id: 'pl-acc-' + i + '-' + a.id, class: 'chip toggle', 'aria-pressed': String(m.accountId === a.id), onclick: () => setMap(n, { accountId: a.id }) }, a.name)),
          h('button', { type: 'button', id: 'pl-accnew-' + i, class: 'chip toggle', 'aria-pressed': String(!m.accountId), onclick: () => setMap(n, { newName: m.newName || n }) }, 'Cuenta nueva')),
        !m.accountId ? h('label', { class: 'field', for: 'pl-name-' + i, style: 'max-width:320px' }, 'Nombre de la cuenta nueva',
          h('input', { id: 'pl-name-' + i, type: 'text', value: m.newName || n, onchange: e => setMap(n, { newName: C.cleanName(e.target.value) || n }) })) : null);
    };
    const preview = () => {
      const r = PL.importPlanillas(state, u.caja, u.desp, { accounts: u.map, today: today() });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      plUI = { ...plUI, result: r }; flash = null; render();
      focusLater('pl-report');
    };
    const save = () => {
      const r = plUI.result; if (!r) return;
      const c = r.report.counts;
      set(r.state);
      plUI = { caja: null, desp: null, cajaName: '', despName: '', map: null, result: null, busy: '' };
      toast('Listo: ' + c.remitos + ' remitos, ' + c.cobros + ' cobros y ' + c.otros + ' movimientos');
    };
    const rep = u.result && u.result.report;
    const n0 = v => v.toLocaleString('es-AR');
    return h('section', { class: 'card', id: 'cfg-planillas' }, h('h2', null, 'Traer mis planillas de Excel'),
      h('p', { class: 'muted small' }, 'Si venías trabajando con la planilla de caja y cobranzas y la de despacho, subilas acá. Se unen por el número de remito. No toca socios, impuestos ni logo. Si más adelante las volvés a subir, solo se suma lo nuevo.'),
      h('div', { class: 'stack', style: 'gap:10px' },
        h('div', { class: 'row' }, h('span', { class: 'btn file-btn' + (u.caja ? '' : ' primary') }, '1. Planilla de caja y cobranzas', planillaInput('caja')), u.caja ? h('span', { class: 'pill pill-ok', id: 'pl-caja-ok', style: 'max-width:100%;white-space:normal;overflow-wrap:anywhere' }, '✓ ' + u.cajaName) : null),
        h('div', { class: 'row' }, h('span', { class: 'btn file-btn' }, '2. Planilla de despacho (opcional)', planillaInput('desp')), u.desp ? h('span', { class: 'pill pill-ok', id: 'pl-desp-ok', style: 'max-width:100%;white-space:normal;overflow-wrap:anywhere' }, '✓ ' + u.despName) : null),
        u.busy ? h('p', { class: 'small', role: 'status' }, u.busy) : null),
      u.caja ? h('div', { class: 'stack', style: 'gap:12px; margin-top:12px' },
        h('p', { class: 'small' }, 'Encontré ' + n0(u.caja.remitos.length) + ' remitos, ' + n0(u.caja.pagos.length) + ' cobros, ' + n0(u.caja.otros.length) + ' movimientos de otros caja y ' + n0(u.caja.anulaciones.length) + ' anulaciones' +
          (u.desp ? '; en la de despacho, ' + n0(u.desp.remitos.length) + ' remitos y ' + n0(u.desp.historial.length) + ' salidas.' : '.')),
        h('h3', null, 'Cuentas'),
        names.map(accRow),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'pl-preview', onclick: preview }, 'Ver cómo queda'))) : null,
      rep ? h('div', { class: 'stack', id: 'pl-report', tabindex: '-1', style: 'gap:12px; margin-top:16px' },
        h('h3', null, 'Así queda (todavía no se guardó)'),
        h('ul', { class: 'small' },
          h('li', null, n0(rep.counts.remitos) + ' remitos nuevos' + (rep.counts.remitosYa ? ' (' + n0(rep.counts.remitosYa) + ' ya estaban)' : '') + ', ' + n0(rep.counts.clientes) + ' clientes nuevos'),
          h('li', null, n0(rep.counts.cobros) + ' cobros y ' + n0(rep.counts.otros) + ' movimientos de otros caja'),
          h('li', null, n0(rep.counts.anulados) + ' remitos anulados'),
          u.desp ? h('li', null, n0(rep.counts.envios) + ' envíos que ya salieron; ' + n0(rep.counts.prepagos) + ' remitos cobrados antes de la planilla de caja') : null),
        rep.check.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list', id: 'pl-check' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', { class: 'r' }, 'Resumen de la planilla'), h('th', { class: 'r' }, 'Sumando movimientos'), h('th', { class: 'r' }, 'Ajuste'))),
          h('tbody', null, rep.check.map(c => h('tr', null, h('td', null, c.account + (N0(c.planilla) !== N0(c.account) ? ' (' + c.planilla + ')' : '')), h('td', { class: 'r' }, money(c.expected)), h('td', { class: 'r' }, money(c.computed)),
            h('td', { class: 'r' }, c.adjust ? h('strong', null, money(c.adjust)) : '—')))))) : null,
        rep.adjustments.length ? h('div', { class: 'stack', style: 'gap:4px' }, h('strong', null, 'Ajustes para igualar con la planilla'),
          h('ul', { class: 'small', id: 'pl-adjust' }, rep.adjustments.map(a => h('li', null, fmtDate(a.date) + ' · ' + a.account + ': ' + C.formatMoney(a.amount) + ' (' + a.why + ')'))),
          h('p', { class: 'small muted' }, 'Son diferencias entre lo que suman los movimientos de la planilla y el saldo real que anotaste. Quedan como «Ajuste» en Caja, a la vista.')) : null,
        rep.debtors.expectedCount != null ? h('p', { class: 'small', id: 'pl-debt' }, 'Deudores: ', h('strong', null, n0(rep.debtors.count) + ' remitos, ' + C.formatMoney(rep.debtors.total)),
          ' (la planilla de caja dice ' + n0(rep.debtors.expectedCount) + ' remitos, ' + C.formatMoney(rep.debtors.expectedTotal) + ')') : null,
        rep.fixedDates.length ? h('div', { class: 'stack', style: 'gap:4px' }, h('strong', null, 'Fechas corregidas'),
          h('ul', { class: 'small' }, rep.fixedDates.map(f => h('li', null, f.what + ': ' + fmtDate(f.from) + ' → ' + fmtDate(f.to))))) : null,
        rep.issues.length ? h('div', { class: 'stack', style: 'gap:4px' }, h('strong', null, 'Para revisar'),
          h('ul', { class: 'small', id: 'pl-issues' }, rep.issues.map(i => h('li', null, h('strong', null, i.what + ': '), i.detail)))) : null,
        h('div', { class: 'msg info' }, 'Antes de guardar, conviene descargar un respaldo (más abajo, en Respaldo).'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'pl-save', onclick: save }, 'Confirmar y guardar'),
          h('button', { type: 'button', onclick: () => { plUI = { ...plUI, result: null }; render(); } }, 'Cancelar'))) : null);
  }
  const N0 = s => C.normalizeText(s);

  /* ---------- Clientes ---------- */
  let clientUI = { mode: 'list' }; // list | ficha | nueva | importar | repetidas
  let focusPickerSoon = false;
  let listLimit = 60;

  // Buscador reutilizable: escribís unas letras y aparecen los clientes. Maneja su propio DOM
  // para no perder lo que se está escribiendo.
  function clientPicker({ id, placeholder, onPick, allowCreate = true, autofocus = false }) {
    const wrap = h('div', { class: 'picker' });
    const input = h('input', { id, type: 'search', autocomplete: 'off', placeholder: placeholder || 'Buscar cliente: nombre, código o teléfono', 'aria-label': 'Buscar cliente', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id + '-list' });
    const list = h('ul', { class: 'picker-list', id: id + '-list', role: 'listbox', hidden: true });
    const note = h('div', { class: 'picker-note', hidden: true });
    let items = []; let hi = 0;
    function statusOf(c) { return [c.code, c.locality].filter(Boolean).join(' · '); }
    function paint() {
      const q = input.value;
      const res = K.search(state.clients, q, { recent: state.recentClients || [] });
      items = res.map(c => ({ kind: 'client', c }));
      const name = C.cleanName(q);
      if (allowCreate && name && !res.some(c => C.normalizeText(c.name) === C.normalizeText(name))) items.push({ kind: 'create', name });
      hi = Math.min(hi, Math.max(items.length - 1, 0));
      list.replaceChildren(...[
        !q && items.length ? h('li', { class: 'picker-head', role: 'presentation' }, 'Usadas hace poco') : null,
        items.map((it, i) => h('li', { role: 'option', 'aria-selected': String(i === hi), class: 'picker-item' + (it.kind === 'create' ? ' create' : ''),
          onmousedown: e => { e.preventDefault(); choose(i); }, onmousemove: () => { if (hi !== i) { hi = i; paint(); } } },
          it.kind === 'client' ? [h('span', { class: 'pi-name' }, it.c.name), h('span', { class: 'pi-meta' }, statusOf(it.c))] : [h('span', { class: 'pi-name' }, '＋ Crear «' + it.name + '» como cliente nuevo')])),
        q && !items.length ? h('li', { class: 'picker-empty', role: 'presentation' }, 'No hay clientes con ese nombre.') : null].flat(Infinity).filter(Boolean));
      const open = items.length > 0 || !!q;
      list.hidden = !open; input.setAttribute('aria-expanded', String(open));
    }
    function choose(i) {
      const it = items[i]; if (!it) return;
      if (it.kind === 'client') { close(); input.value = ''; onPick(it.c); return; }
      const r = K.addClient(state, { name: it.name });
      if (r.ok) { close(); input.value = ''; state = K.touchRecent(r.state, r.client.id); save(); toast('Cliente creado'); onPick(r.client, true); return; }
      if (r.needsConfirm) {
        note.hidden = false; list.hidden = true;
        note.replaceChildren(h('strong', null, '¿No será alguno de estos?'),
          h('div', { class: 'chips' }, r.similar.slice(0, 4).map(sm => h('button', { type: 'button', class: 'chip toggle', onclick: () => { note.hidden = true; input.value = ''; onPick(sm.client); } }, 'Sí, es ' + sm.client.name))),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => {
            const r2 = K.addClient(state, { name: it.name }, { force: true });
            if (r2.ok) { note.hidden = true; input.value = ''; state = K.touchRecent(r2.state, r2.client.id); save(); toast('Cliente creado'); onPick(r2.client, true); }
          } }, 'No, crear «' + it.name + '»'), h('button', { type: 'button', class: 'ghost', onclick: () => { note.hidden = true; input.focus(); } }, 'Cancelar')));
        return;
      }
      flash = { kind: 'error', text: r.error }; render();
    }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    input.addEventListener('input', () => { hi = 0; note.hidden = true; paint(); });
    input.addEventListener('focus', paint);
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) paint(); hi = Math.min(hi + 1, items.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(hi - 1, 0); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(hi); }
      else if (e.key === 'Escape') { close(); }
    });
    wrap.append(input, list, note);
    if (autofocus) setTimeout(() => input.focus(), 0);
    return wrap;
  }

  function openClient(c) { state = K.touchRecent(state, c.id); save(); clientUI = { mode: 'ficha', id: c.id }; flash = null; render(); scrollTop(); }

  function viewClients() {
    const m = clientUI.mode;
    if (m === 'ficha') return viewClientCard();
    if (m === 'importar') return viewClientImport();
    if (m === 'repetidas') return viewDuplicates();
    if (m === 'devol') return viewDevolCambio();
    const dups = K.findDuplicates(state.clients, state.notDuplicates);
    const sorted = state.clients.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Clientes'), h('h1', null, state.clients.length ? state.clients.length + ' clientes' : 'Tus clientes')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'btn-import', onclick: () => { clientUI = { mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', class: 'primary', id: 'btn-new', onclick: () => { focusLater('client-search'); toast('Escribí el nombre y elegí «Crear»'); } }, 'Nuevo cliente'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('div', { class: 'card' },
        h('label', { class: 'field', for: 'client-search' }, 'Buscar o crear', h('span', { class: 'hint' }, 'Escribí unas letras del nombre, en cualquier orden. También busca por código o teléfono.')),
        clientPicker({ id: 'client-search', onPick: (c, created) => created ? openClient(c) : openClient(c) })),
      dups.length ? h('div', { class: 'msg warn row between' }, h('span', null, h('strong', null, dups.length + (dups.length === 1 ? ' posible repetido' : ' posibles repetidos')), ' · Clientes que parecen ser la misma persona.'),
        h('button', { type: 'button', id: 'btn-dups', onclick: () => { clientUI = { mode: 'repetidas', i: 0 }; render(); } }, 'Revisar')) : null,
      state.clients.length && !clientUI.showAll ? h('div', { class: 'card row between', id: 'cli-hidden' }, h('span', { class: 'small muted' }, 'Buscá un cliente arriba, o mirá la lista completa.'), h('button', { type: 'button', id: 'cli-all', onclick: () => { clientUI = { ...clientUI, showAll: true }; render(); } }, 'Ver todos (' + state.clients.length + ')'))
      : state.clients.length === 0
        ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no tenés clientes'),
            h('p', null, 'Importalas desde un Excel de tu sistema, o creá la primera escribiendo su nombre en el buscador. También se van a crear solas cuando generes remitos.'))
        : h('div', { class: 'card', style: 'padding:8px 12px' },
          h('div', { class: 'row between', style: 'padding:4px 4px 8px' }, h('span', { class: 'small muted' }, 'Lista completa: ' + plural(sorted.length, 'cliente', 'clientes')), h('button', { type: 'button', id: 'cli-hide', onclick: () => { clientUI = { ...clientUI, showAll: false }; render(); } }, 'Ocultar la lista')),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
            h('thead', null, h('tr', null, h('th', null, 'Nombre'), h('th', null, 'Código'), h('th', null, 'Teléfono'), h('th', null, 'Zona'))),
            h('tbody', null, sorted.slice(0, listLimit).map(c => h('tr', { tabindex: '0', onclick: () => openClient(c), onkeydown: e => { if (e.key === 'Enter') openClient(c); } },
              h('td', null, h('strong', null, c.name)), h('td', { class: 'num small muted' }, [c.code, ...c.codes].filter(Boolean).join(' · ') || '—'), h('td', { class: 'small' }, c.phone || h('span', { class: 'muted' }, '—')), h('td', { class: 'small' }, c.locality || h('span', { class: 'muted' }, '—'))))))),
          sorted.length > listLimit ? h('div', { class: 'row', style: 'padding:8px' }, h('button', { type: 'button', class: 'ghost', onclick: () => { listLimit += 100; render(); } }, 'Mostrar más (' + (sorted.length - listLimit) + ' restantes)')) : null,
          null));
  }

  function viewClientCard() {
    const c = state.clients.find(x => x.id === clientUI.id);
    if (!c) { clientUI = { mode: 'list' }; return viewClients(); }
    if (!clientUI.edit) return viewClientRead(c);
    // Los cambios se guardan con el botón "Guardar cambios", no solos.
    if (!clientUI.draft || clientUI.draftFor !== c.id) clientUI = { ...clientUI, draftFor: c.id, dirty: false, draft: { ...Object.fromEntries(K.FIELDS.map(f => [f, c[f] || ''])), alertLimit: c.alertLimit ? C.formatMoney(c.alertLimit).replace('$ ', '') : '', aliasAccId: c.aliasAccId || null, cargaDays: c.cargaDays ? String(c.cargaDays) : '' } };
    const d = clientUI.draft;
    const field = (f, label, hint, attrs) => h('label', { class: 'field', for: 'cli-' + f }, label, hint ? h('span', { class: 'hint' }, hint) : null,
      h('input', { id: 'cli-' + f, type: 'text', value: d[f] || '', ...(attrs || {}), oninput: e => { d[f] = e.target.value; if (!clientUI.dirty) { clientUI.dirty = true; render(); } } }));
    const touch = () => { if (!clientUI.dirty) { clientUI.dirty = true; render(); } };
    const saveDraft = () => {
      let r = K.updateClient(state, c.id, Object.fromEntries(K.FIELDS.map(f => [f, d[f]])));
      if (r.ok) r = P.setAlertLimit(r.state, c.id, d.alertLimit);
      if (r.ok && C.has(state, 'deposito')) r = G.setClientDays(r.state, c.id, d.cargaDays);
      if (r.ok) r = { ok: true, state: { ...r.state, clients: r.state.clients.map(x => x.id === c.id ? { ...x, aliasAccId: d.aliasAccId || null } : x) } }; if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return false; } flash = null; clientUI = { ...clientUI, edit: false, dirty: false, draft: null, leaving: false }; set(r.state); toast('Cambios guardados'); return true; };
    const discard = () => { clientUI = { ...clientUI, edit: false, dirty: false, draft: null, leaving: false }; flash = null; render(); };
    const goBack = () => { if (clientUI.dirty) { clientUI = { ...clientUI, leaving: true }; render(); return; } discard(); };
    const saveBar = h('div', { class: 'savebar', id: 'cli-editbar' }, h('span', null, clientUI.leaving ? 'Tenés cambios sin guardar. ¿Qué hacemos?' : clientUI.dirty ? 'Tenés cambios sin guardar.' : 'Estás modificando el cliente.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cli-save', onclick: saveDraft }, 'Guardar cambios'),
        h('button', { type: 'button', id: 'cli-cancel', onclick: discard }, clientUI.leaving ? 'Salir sin guardar' : 'Cancelar')));
    const addCode = () => {
      const inp = document.getElementById('cli-newcode'); const v = inp.value.trim(); if (!v) return;
      if (apply(K.updateClient(state, c.id, { codes: [...c.codes, v] }))) focusLater('cli-newcode');
    };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'cli-back', onclick: goBack }, '← Volver a la ficha')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Modificar cliente · ' + (c.code || '')), h('h1', null, c.name))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      saveBar,
      h('section', { class: 'card' }, h('h3', null, 'Datos'),
        h('div', { class: 'grid2' }, field('name', 'Nombre'), field('phone', 'Teléfono', 'Para WhatsApp', { inputmode: 'tel' }), field('email', 'Email', null, { inputmode: 'email' }))),
      h('section', { class: 'card' }, h('h3', null, 'Entrega'),
        h('div', { class: 'grid2' }, field('address', 'Dirección', 'Calle, número, piso'), field('locality', 'Localidad o zona', 'Sirve para la tarifa del mensajero')),
        field('schedule', 'Horarios e indicaciones', 'Por ejemplo: de 14 a 18, tocar timbre B')),
      h('section', { class: 'card' }, h('h3', null, 'Códigos de cliente'),
        h('p', null, 'Código en Cadelo: ', h('strong', { class: 'num' }, c.code || '—')),
        h('p', { class: 'muted small' }, 'Códigos de otros sistemas (por ejemplo, el de tu sistema de remitos). Si lo unís con un repetido, quedan todos.'),
        c.codes.length ? h('div', { class: 'chips' }, c.codes.map(k => h('span', { class: 'chip num' }, k,
          h('button', { type: 'button', 'aria-label': 'Quitar código ' + k, onclick: () => apply(K.updateClient(state, c.id, { codes: c.codes.filter(x => x !== k) })) }, '×')))) : h('p', { class: 'muted small' }, 'Sin código.'),
        h('div', { class: 'inline-add' }, h('input', { id: 'cli-newcode', type: 'text', placeholder: 'Agregar código', 'aria-label': 'Agregar código', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addCode(); } } }), h('button', { type: 'button', onclick: addCode }, 'Agregar'))),
      h('section', { class: 'card' }, h('h3', null, 'Notas'), field('notes', 'Notas internas', 'Solo las ven ustedes')),
      h('section', { class: 'card' }, h('h3', null, 'Aviso de compras'),
        h('label', { class: 'field', for: 'cli-limit', style: 'max-width:320px' }, 'Avisarme si compra más de… por semana', h('span', { class: 'hint' }, 'Opcional. Si lo dejás vacío, Cadelo mide lo habitual de las primeras 2 semanas y te avisa cuando compra mucho más.'),
          h('input', { id: 'cli-limit', type: 'text', inputmode: 'decimal', class: 'money', placeholder: '$ 0', value: d.alertLimit, oninput: e => { d.alertLimit = e.target.value; touch(); } }))),
      C.has(state, 'deposito') ? clientAliasCard(c, d, touch) : null,
      C.has(state, 'deposito') ? clientCargaDaysCard(c, d, touch) : null,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cli-save-b', onclick: saveDraft }, 'Guardar cambios'), h('button', { type: 'button', id: 'cli-cancel-b', onclick: discard }, 'Cancelar')));
  }

  // Atajos: cada acción vive en su área; desde acá se va con el cliente ya elegido.
  function clientShortcuts(c) {
    const dep = C.has(state, 'deposito');
    const cg = dep ? G.openFor(state, c.id) : null;
    const sc = (id, label, where, fn) => h('button', { type: 'button', class: 'shortcut', id, onclick: fn }, h('span', null, label), h('span', { class: 'small muted' }, 'va a ' + where));
    return h('section', { class: 'card', id: 'cli-atajos' }, h('h3', null, 'Hacer algo con este cliente'),
      h('div', { class: 'shortcuts' },
        sc('cli-go-cobrar', 'Cobrar', 'Caja', () => { cobroForm = newCobro(c.id); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-amount'); }),
        dep ? sc('cli-go-remito', 'Generar remito', 'Facturación', () => { draft = newDraft(); draft.clientId = c.id; presetAlias(draft, c); remitoUI = { mode: 'nuevo' }; flash = null; location.hash = '#remitos'; render(); scrollTop(); }) : null,
        dep ? sc('cli-go-carga', cg ? 'Seguir la carga' : 'Empezar carga', 'Facturación', () => startCarga(c.id)) : null,
        sc('cli-go-devol', 'Devolución o cambio', dep ? 'Facturación' : 'Clientes', () => openDevol(c.id, c.id))));
  }

  // Ficha para mirar: arriba lo que más se consulta (cuenta, carga, compras); abajo los datos.
  function viewClientRead(c) {
    const acc = (state.accounts || []).find(a => a.id === c.aliasAccId && a.alias);
    const val = v => v ? v : h('span', { class: 'muted' }, '—');
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; flash = null; confirming = null; render(); } }, '← Volver a clientes')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Ficha del cliente · ' + (c.code || '')), h('h1', null, c.name)),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cli-edit', onclick: () => { clientUI = { ...clientUI, edit: true, draft: null, draftFor: null, dirty: false, leaving: false }; flash = null; render(); scrollTop(); } }, 'Modificar datos'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      clientShortcuts(c),
      clientAccountCard(c),
      C.has(state, 'deposito') ? clientCargaCard(c) : null,
      clientPurchases(c),
      h('section', { class: 'card', id: 'cli-read-datos' }, h('h3', null, 'Datos'),
        h('dl', { class: 'kv' },
          h('dt', null, 'Teléfono'), h('dd', null, val(c.phone)),
          h('dt', null, 'Email'), h('dd', null, val(c.email)),
          h('dt', null, 'Dirección'), h('dd', null, val(c.address)),
          h('dt', null, 'Localidad o zona'), h('dd', null, val(c.locality)),
          h('dt', null, 'Horarios'), h('dd', null, val(c.schedule)),
          h('dt', null, 'Código en Cadelo'), h('dd', { class: 'num' }, val(c.code)),
          h('dt', null, 'Otros códigos'), h('dd', { class: 'num' }, val(c.codes.join(' · '))),
          C.has(state, 'deposito') ? [h('dt', null, 'Alias fijo'), h('dd', null, acc ? acc.alias + ' · ' + acc.name : 'Sin alias fijo')] : null,
          h('dt', null, 'Aviso de compras'), h('dd', null, c.alertLimit ? 'Más de ' + C.formatMoney(c.alertLimit) + ' por semana' : 'Automático (según lo habitual)'),
          h('dt', null, 'Notas'), h('dd', null, val(c.notes)))),
      h('section', { class: 'card' },
        confirming === 'del-' + c.id
          ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar a ' + c.name + '?'), h('span', { class: 'small' }, 'No se puede deshacer.'),
              h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; if (R.clientRemitos(state, c.id).length) { flash = { kind: 'error', text: 'No se puede borrar: tiene remitos. Si está repetido, unila con la otra desde «Posibles repetidos».' }; render(); return; } if (apply(K.removeClient(state, c.id))) { clientUI = { mode: 'list' }; render(); toast('Cliente borrado'); } } }, 'Sí, borrar'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'del-' + c.id; render(); } }, 'Borrar cliente'))));
  }

  /* ----- Importar desde Excel ----- */
  async function readSheet(file) {
    if (!window.XLSX) throw new Error('No se pudo cargar el lector de Excel. Revisá la conexión y recargá la página.');
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: 'array', cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
  }

  function viewClientImport() {
    const u = clientUI;
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a clientes'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Importar clientes'), h('h1', null, 'Desde un Excel')));
    const err = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    if (u.step === 'archivo') {
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' },
          h('p', null, 'Subí la planilla de clientes tal cual la baja tu sistema: .xls, .xlsx o .csv. No hace falta acomodarla: Cadelo encuentra los títulos y saltea encabezados, filas vacías y totales.'),
          h('div', { class: 'row' }, h('span', { class: 'btn file-btn primary', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Elegir archivo',
            h('input', { id: 'import-file', type: 'file', accept: '.xls,.xlsx,.csv,.ods', 'aria-label': 'Elegir archivo de clientes', onchange: async e => {
              const f = e.target.files && e.target.files[0]; if (!f) return;
              try {
                const rows = await readSheet(f);
                const det = detectImport(rows, 'clientes', K.IMPORT_FIELDS, K.detectClientColumns);
                if (!det.ok) { flash = { kind: 'error', text: det.error }; render(); return; }
                flash = null; clientUI = { mode: 'importar', step: 'columnas', file: f.name, rows, headerRow: det.headerRow, columns: { ...det.columns }, headers: det.headers, modelo: !!det.modelo }; render();
              } catch (ex) { flash = { kind: 'error', text: ex.message || 'No pude leer el archivo.' }; render(); }
            } }))),
          h('p', { class: 'muted small' }, 'El archivo se lee en tu navegador y no se sube a ningún lado.')),
        modeloCard('clientes', K.IMPORT_FIELDS));
    }
    if (u.step === 'columnas') {
      const plan = K.planClientImport(state, u.rows, u.headerRow, u.columns);
      const fieldRow = (f, spec) => h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, spec.label, spec.required ? ' *' : h('span', { class: 'muted small', style: 'font-weight:450' }, ' (opcional)')),
        h('div', { class: 'chips' },
          u.headers.map(hd => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] === hd.index), onclick: () => {
            const cols = { ...u.columns };
            for (const k of Object.keys(cols)) if (cols[k] === hd.index) delete cols[k];
            cols[f] = hd.index; clientUI = { ...u, columns: cols }; render();
          } }, hd.label)),
          spec.required ? null : h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] == null), onclick: () => { const cols = { ...u.columns }; delete cols[f]; clientUI = { ...u, columns: cols }; render(); } }, 'No tiene')));
      return h('div', { class: 'page' }, back, head, err,
        columnsCard(u, x => { clientUI = x; }, K.IMPORT_FIELDS, fieldRow),
        plan.ok ? h('section', { class: 'card' }, h('h3', null, 'Así van a quedar'),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Nombre'), h('th', null, 'Código'), h('th', null, 'Teléfono'), h('th', null, 'Email'))),
            h('tbody', null, plan.items.slice(0, 6).map(it => h('tr', null, h('td', null, it.name), h('td', { class: 'num small' }, it.code || '—'), h('td', { class: 'small' }, it.phone || '—'), h('td', { class: 'small' }, it.email || '—')))))),
          h('div', { class: 'msg info' }, h('strong', null, plan.summary.total + ' clientes encontrados. '),
            plan.summary.added + ' nuevos', plan.summary.updated ? ' · ' + plan.summary.updated + ' ya estaban y se completan sus datos' : '', plan.summary.same ? ' · ' + plan.summary.same + ' ya estaban iguales' : '', plan.summary.ignored ? ' · ' + plan.summary.ignored + ' filas sin nombre se ignoran' : '', '.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'do-import', disabled: !plan.summary.added && !plan.summary.updated, onclick: () => {
            const r = K.applyClientImport(state, plan); set(r.state);
            const d = K.findDuplicates(state.clients, state.notDuplicates).length;
            clientUI = { mode: 'importar', step: 'listo', summary: plan.summary, dups: d }; render(); scrollTop();
          } }, 'Importar ' + (plan.summary.added + plan.summary.updated) + ' clientes'))) : h('div', { class: 'msg error' }, plan.error));
    }
    // listo
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, h('h3', null, '¡Importación lista!'),
        h('p', null, u.summary.added + ' clientes nuevos' + (u.summary.updated ? ', ' + u.summary.updated + ' actualizados' : '') + '.'),
        u.dups ? h('div', { class: 'msg warn' }, 'Encontramos ' + u.dups + ' posibles repetidos: clientes que parecen ser la misma persona cargada dos veces.') : null,
        h('div', { class: 'row' },
          u.dups ? h('button', { type: 'button', class: 'primary', id: 'go-dups', onclick: () => { clientUI = { mode: 'repetidas', i: 0 }; render(); } }, 'Revisar repetidas') : null,
          h('button', { type: 'button', onclick: () => { clientUI = { mode: 'list' }; render(); } }, 'Ver clientes'))));
  }

  /* ----- Repetidas ----- */
  function viewDuplicates() {
    const dups = K.findDuplicates(state.clients, state.notDuplicates);
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; render(); } }, '← Volver a clientes'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Posibles repetidos'), h('h1', null, '¿Son el mismo cliente?')));
    if (!dups.length) return h('div', { class: 'page' }, back, head, h('div', { class: 'empty' }, h('h3', null, 'No quedan repetidos para revisar'), h('p', null, 'Todos tus clientes son distintos. Si aparece alguna nueva, te avisamos acá.')));
    const i = Math.min(clientUI.i || 0, dups.length - 1);
    const d = dups[i];
    const card = c => h('div', { class: 'card dup-card' },
      h('strong', { style: 'font-size:1.05rem' }, c.name),
      h('dl', { class: 'kv' },
        h('dt', null, 'Código'), h('dd', { class: 'num' }, c.codes.join(' · ') || '—'),
        h('dt', null, 'Teléfono'), h('dd', null, c.phone || '—'),
        h('dt', null, 'Email'), h('dd', null, c.email || '—'),
        h('dt', null, 'Zona'), h('dd', null, c.locality || '—')));
    const merge = (keep, drop) => { const res = K.mergeClients(state, keep.id, drop.id); if (res.ok) res.state = R.reassignClient(res.state, drop.id, keep.id); if (apply(res)) toast('Unidos: quedó «' + keep.name + '» con los dos códigos'); };
    return h('div', { class: 'page' }, back, head,
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, (i + 1) + ' de ' + dups.length), h('span', { class: 'tag' }, d.reason)),
      h('div', { class: 'grid2' }, card(d.a), card(d.b)),
      h('section', { class: 'card' },
        h('h3', null, d.a.name === d.b.name ? 'Sí, es el mismo' : 'Sí, es el mismo. ¿Con qué nombre se queda?'),
        d.a.name === d.b.name
          ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'keep-a', onclick: () => merge(d.a, d.b) }, 'Sí, unirlas'))
          : h('div', { class: 'row' },
              h('button', { type: 'button', class: 'primary', id: 'keep-a', onclick: () => merge(d.a, d.b) }, d.a.name),
              h('button', { type: 'button', class: 'primary', id: 'keep-b', onclick: () => merge(d.b, d.a) }, d.b.name)),
        h('div', { class: 'inline-add' },
          h('input', { id: 'dup-name', type: 'text', placeholder: 'O escribí el nombre correcto', 'aria-label': 'Nombre correcto', value: clientUI.dupName || '', oninput: e => { clientUI.dupName = e.target.value; } }),
          h('button', { type: 'button', id: 'dup-merge-name', onclick: () => { const nm = C.cleanName(clientUI.dupName); if (!nm) { flash = { kind: 'error', text: 'Escribí el nombre.' }; render(); return; } const res = K.mergeClients(state, d.a.id, d.b.id, { name: nm }); if (res.ok) res.state = R.reassignClient(res.state, d.b.id, d.a.id); clientUI.dupName = ''; if (apply(res)) toast('Unidos con el nombre «' + nm + '»'); } }, 'Unir con este nombre')),
        h('div', { class: 'row', style: 'border-top:1px solid var(--line);padding-top:12px' },
          h('button', { type: 'button', id: 'not-dup', onclick: () => { set(K.markNotDuplicate(state, d.a.id, d.b.id).state); } }, 'No, son distintas'),
          h('button', { type: 'button', class: 'ghost', id: 'skip-dup', onclick: () => { clientUI = { mode: 'repetidas', i: (i + 1) % dups.length }; render(); } }, 'Saltear por ahora'))));
  }

  /* ---------- Remitos ---------- */
  let remitoUI = { mode: 'list' }; // list | nuevo | importar | detalle
  let remFilter = { q: '', status: 'todos' };
  const SENT_SHORT = { descarga: 'Descargado', whatsapp: 'WhatsApp', compartido: 'Compartido', manual: 'De otra forma' };
  let remLimit = 80;
  let draft = null;

  const clientById = id => state.clients.find(c => c.id === id);
  const clientNameOf = r => { const c = clientById(r.clientId); return c ? c.name : r.clientName; };
  const fmtDate = iso => iso ? iso.split('-').reverse().join('/') : '—';
  const statusPill = r => h('span', { class: 'pill ' + (r.status === 'anulado' ? 'pill-bad' : 'pill-ok') }, r.status === 'anulado' ? 'Anulado' : 'Vigente');

  function newDraft() { const st = C.has(state, 'stock') && (state.articles || []).length; return { clientId: null, date: C.isoDate(new Date()), mode: st ? 'detalle' : 'rapido', units: '', total: '', lines: st ? [] : [{ desc: '', qty: '', price: '' }], notes: '' }; }

  // Renglón de alerta: punto de color, texto y (si corresponde) tocar para ver.
  function alertRow(id, kind, text, sub, onClick, on) {
    const body = [h('span', { class: 'al-dot al-' + kind }), h('span', { class: 'al-txt' }, h('strong', null, text), sub ? h('span', { class: 'small muted' }, sub) : null), onClick ? h('span', { class: 'al-go' }, on ? 'Ocultar' : 'Ver') : null];
    return onClick ? h('button', { type: 'button', class: 'al-row', id, 'aria-pressed': String(!!on), onclick: onClick }, body) : h('div', { class: 'al-row', id }, body);
  }

  // En el remito corregido o anulado: qué pasó, cuándo y quién, con acceso directo al reporte de Control.
  function remitoControlNote(r) {
    const mods = (r.history || []).filter(x => x.from && x.to);
    if (!mods.length && r.status !== 'anulado') return null;
    const last = mods[mods.length - 1];
    const key = r.status === 'anulado' ? 'anulados' : 'modificados';
    const date = r.status === 'anulado' ? r.annulment.date : last.date;
    const txt = r.status === 'anulado' ? 'Anulado el ' + fmtDate(r.annulment.date) + ((r.annulment.by || r.updatedBy) ? ' por ' + (r.annulment.by || r.updatedBy) : '') + ' · ' + r.annulment.reason
      : (mods.length > 1 ? 'Corregido ' + mods.length + ' veces · la última' : 'Corregido') + ' el ' + fmtDate(last.date) + (last.by ? ' por ' + last.by : '') + ' · de ' + C.formatMoney(last.from.total || 0) + ' a ' + C.formatMoney(last.to.total || 0);
    const can = myReportAreas().some(a => a === 'ventas' || a === 'general') && canArea('reportes');
    const go = () => {
      const [f, to] = periodRange(period);
      if (date < f || date > to) period = { preset: 'custom', from: date, to: today() };
      repUI = { view: 'control', area: myReportAreas().includes('ventas') ? 'ventas' : null, open: key, remito: r.id, fromRemito: true };
      location.hash = '#reportes';
    };
    return h('div', { class: 'msg info row between', id: 'rem-control' }, h('span', null, txt),
      can ? h('button', { type: 'button', id: 'rem-ver-control', onclick: go }, 'Ver en Control') : null);
  }

  function viewRemitos() {
    const m = remitoUI.mode;
    if (m === 'nuevo') return viewRemitoNew();
    if (m === 'importar') return viewRemitoImport();
    if (m === 'detalle') return viewRemitoDetail();
    if (m === 'mandar') return viewRemitoMandar();
    if (m === 'devol') return viewDevolCambio();
    const ns = R.notSent(state), zero = R.zeroAmount(state), hoy = R.madeOn(state, today());
    const cargas = G.listOpen(state, today()), cOver = cargas.filter(x => x.overdue).length;
    const VIEWS = { sindesc: ['Sin enviar', ns], cero: ['En $ 0', zero], hoy: ['Hechos hoy', hoy.list] };
    const view = remFilter.view && VIEWS[remFilter.view] ? remFilter.view : null;
    // Enviados: por el día en que se mandaron (hoy, esta semana, este mes o todos).
    const sentOn = remFilter.status === 'enviado';
    const sentRange = w => w === 'hoy' ? [today(), today()] : w === 'semana' || w === 'mes' ? periodRange({ preset: w }) : [null, null];
    const [sF, sT] = sentOn ? sentRange(remFilter.sentWhen || 'hoy') : [null, null];
    const base = R.filterRemitos(state, { ...remFilter, sentFrom: sF, sentTo: sT });
    const list = view ? (() => { const ids = new Set(VIEWS[view][1].map(r => r.id)); return base.filter(r => ids.has(r.id)); })() : base;
    const showList = !!(view || sentOn || C.cleanName(remFilter.q || '') || remitoUI.showAll);
    const tot = R.totals(list);
    const gaps = R.missingNumbers(state, { own: true });
    const goView = v => { remFilter = { ...remFilter, view: remFilter.view === v ? null : v }; render(); };
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Facturación'), h('h1', null, state.remitos.length ? state.remitos.length + ' remitos' : 'Tus remitos')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'rem-import', onclick: () => { remitoUI = { mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', id: 'rem-devol', onclick: () => openDevol(null, null) }, 'Devolución o cambio'),
          h('button', { type: 'button', id: 'rem-carga', onclick: () => { startCarga(null); } }, 'Cargar'),
          h('button', { type: 'button', class: 'primary', id: 'rem-new', onclick: () => { draft = newDraft(); remitoUI = { mode: 'nuevo' }; flash = null; render(); focusLater('rem-client'); } }, 'Generar remito'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      // Recién guardada una carga: el número queda a la vista (para el despacho y la bolsa) hasta ocultarlo.
      remitoUI.saved ? h('section', { class: 'card carga-saved', id: 'carga-guardada' },
        h('div', { class: 'row between', style: 'align-items:flex-start;gap:10px' },
          h('div', { class: 'stack', style: 'gap:2px' }, h('span', { class: 'small muted' }, 'Carga guardada · ' + remitoUI.saved.name),
            h('span', { class: 'small muted' }, 'Remito N° (va en la bolsa y en el despacho)'),
            h('strong', { class: 'num carga-big-num', id: 'carga-guardada-num' }, remitoUI.saved.label)),
          h('button', { type: 'button', class: 'ghost', id: 'carga-guardada-ocultar', onclick: () => { remitoUI = { ...remitoUI, saved: null }; render(); } }, 'Ocultar')),
        remitoUI.saved.number ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, cargaNumButtons('carga-guardada', remitoUI.saved.number, remitoUI.saved.name)) : null) : null,
      // El buscador va arriba de todo (pedido de Mariano, 18/12): así no hay que bajar.
      state.remitos.length === 0
        ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no hay remitos'),
            h('p', null, 'Importalos desde el Excel de tu sistema, o generá el primero con tu logo y numeración automática.'))
        : h('div', { class: 'card', style: 'padding:14px' },
            h('div', { class: 'row', style: 'gap:8px' },
              h('input', { id: 'rem-q', type: 'search', placeholder: cargas.length ? 'Buscar remitos y cargas: número, cliente o código' : 'Buscar por número, cliente o código', value: remFilter.q, style: 'flex:1 1 220px;width:auto', 'aria-label': 'Buscar remitos y cargas',
                oninput: e => { remFilter = { ...remFilter, q: e.target.value }; render(); } }),
              ['todos', 'vigente', 'anulado', 'enviado'].map(st => h('button', { type: 'button', id: 'rem-st-' + st, class: 'chip toggle', 'aria-pressed': String(remFilter.status === st), onclick: () => { remFilter = { ...remFilter, status: st }; render(); } }, st === 'todos' ? 'Todos' : st === 'vigente' ? 'Vigentes' : st === 'anulado' ? 'Anulados' : 'Enviados'))),
            sentOn ? h('div', { class: 'row', style: 'gap:8px', id: 'rem-sent-when' }, h('span', { class: 'small muted' }, 'Mandados:'),
              [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['todos', 'Todos']].map(([k, l]) => { const [a, b] = sentRange(k); const n = R.filterRemitos(state, { status: 'enviado', sentFrom: a, sentTo: b }).length;
                return h('button', { type: 'button', id: 'rem-sent-' + k, class: 'chip toggle', 'aria-pressed': String((remFilter.sentWhen || 'hoy') === k), onclick: () => { remFilter = { ...remFilter, sentWhen: k }; render(); } }, l + ' (' + n + ')'); }),
              h('button', { type: 'button', class: 'ghost', id: 'rem-sent-off', style: 'margin-left:auto', onclick: () => { remFilter = { ...remFilter, status: 'todos' }; render(); } }, 'Ocultar')) : null,
            h('div', { class: 'row', style: 'gap:8px' }, h('span', { class: 'small muted' }, 'Origen:'),
              [['todos', 'Todos'], ['propio', 'Hechos en Cadelo'], ['importado', 'Importados']].map(([k, l]) => h('button', { type: 'button', id: 'rem-orig-' + k, class: 'chip toggle', 'aria-pressed': String((remFilter.origin || 'todos') === k), onclick: () => { remFilter = { ...remFilter, origin: k }; render(); } }, l)),
              h('button', { type: 'button', id: 'rem-bulk', style: 'margin-left:auto', onclick: () => { remitoUI = { ...remitoUI, mode: 'list', bulk: remitoUI.bulk ? null : { from: C.isoDate(new Date()), to: C.isoDate(new Date()) } }; render(); } }, remitoUI.bulk ? 'Cerrar descarga' : 'Descargar varios')),
            remitoUI.bulk ? bulkPanel() : null,
            (() => { const qq = C.cleanName(remFilter.q || ''); if (!qq || !cargas.length) return null; const hit = G.search(cargas, qq, state); if (!hit.length) return null;
              return h('div', { class: 'stack', id: 'rem-q-cargas', style: 'gap:6px' },
                h('span', { class: 'small muted' }, plural(hit.length, 'carga abierta coincide', 'cargas abiertas coinciden') + ' (todavía no son remitos):'),
                h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
                  h('tbody', null, hit.map(x => h('tr', { tabindex: '0', 'data-carga': x.carga.id, onclick: () => startCarga(x.carga.clientId), onkeydown: e => { if (e.key === 'Enter') startCarga(x.carga.clientId); } },
                    h('td', null, h('span', { class: 'pill pill-info' }, 'Carga')),
                    h('td', null, h('strong', null, x.name), h('div', { class: 'small muted num' }, cargaNum(x.carga) + ' · desde el ' + fmtDate(x.carga.startDate))),
                    h('td', { class: 'r num' }, qtyTxt(x.units)), h('td', { class: 'r', style: 'white-space:nowrap' }, money(x.total))))))));
            })(),
            view ? h('div', { class: 'row between', id: 'rem-view' }, h('span', { class: 'pill pill-warn' }, VIEWS[view][0]), h('button', { type: 'button', class: 'ghost', onclick: () => goView(view) }, 'Quitar filtro')) : null,
            !showList ? h('div', { class: 'row between' }, h('span', { class: 'small muted' }, 'Buscá un remito arriba, o mirá la lista completa.'), h('button', { type: 'button', id: 'rem-all', onclick: () => { remitoUI = { ...remitoUI, showAll: true }; render(); } }, 'Ver todos (' + state.remitos.length + ')')) : [
            remitoUI.showAll && !view && !C.cleanName(remFilter.q || '') ? h('div', { class: 'row between' }, h('span', { class: 'small muted' }, 'Lista completa'), h('button', { type: 'button', id: 'rem-hide', onclick: () => { remitoUI = { ...remitoUI, showAll: false }; render(); } }, 'Ocultar la lista')) : null,
            h('div', { class: 'row between small muted' }, h('span', null, plural(list.length, 'remito', 'remitos') + ' · ' + plural(tot.units, 'unidad', 'unidades')), h('span', null, 'Total vigente: ', money(tot.total))),
            h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
              h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'), h('th', null, sentOn ? 'Enviado' : 'Origen'), h('th', null, 'Estado'))),
              h('tbody', null, list.slice(0, remLimit).map(r => h('tr', { tabindex: '0', onclick: () => openRemito(r.id), onkeydown: e => { if (e.key === 'Enter') openRemito(r.id); } },
                h('td', { class: 'num small' }, fmtDate(r.date)), h('td', { class: 'num small' }, r.number), h('td', null, clientNameOf(r)),
                h('td', { class: 'r num' }, r.units == null ? '—' : String(r.units)), h('td', { class: 'r' }, money(r.total)), sentOn ? h('td', { class: 'small', style: 'white-space:nowrap' }, fmtDate(r.sent.date), h('div', { class: 'muted' }, SENT_SHORT[r.sent.how] || '', R.sentBy(r) ? ' · ' + R.sentBy(r) : '')) : h('td', null, h('span', { class: 'pill ' + (r.source === 'propio' ? 'pill-info' : 'pill-plain') }, r.source === 'propio' ? 'Cadelo' : 'Importado')), h('td', null, statusPill(r), numPending(r) ? h('span', { class: 'pill pill-warn', style: 'margin-left:4px' }, 'Número a confirmar') : r.source === 'propio' && r.status === 'vigente' && !r.sent ? h('span', { class: 'pill pill-warn', style: 'margin-left:4px' }, 'Sin enviar') : null)))))),
            list.length > remLimit ? h('button', { type: 'button', class: 'ghost', onclick: () => { remLimit += 200; render(); } }, 'Mostrar más (' + (list.length - remLimit) + ' restantes)') : null]),
      cargas.length ? cargasBox(cargas) : null,
      state.remitos.length ? h('section', { class: 'card', id: 'rem-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-sindesc', ns.length ? 'warn' : 'ok', ns.length ? plural(ns.length, 'remito sin enviar', 'remitos sin enviar') : 'Todos los remitos hechos en Cadelo se enviaron', ns.length ? 'Si no se descargó ni se mandó, se entiende que no se envió.' : '', ns.length ? () => goView('sindesc') : null, view === 'sindesc'),
          ns.length ? h('div', { class: 'row', style: 'padding:2px 0 6px 22px' }, h('button', { type: 'button', class: 'primary', id: 'rem-mandar', onclick: () => { remitoUI = { mode: 'mandar' }; flash = null; render(); } }, 'Mandarlos uno por uno')) : null,
          alertRow('al-gaps', gaps.length ? 'warn' : 'ok', gaps.length ? 'Faltan ' + plural(gaps.reduce((t2, g) => t2 + g.count, 0), 'número de remito', 'números de remito') + ' en la serie' : 'No faltan números de remito', gaps.length ? 'Puede ser un remito anulado en tu sistema o uno que no se exportó.' : '', gaps.length ? () => { remitoUI = { ...remitoUI, gapsOpen: !remitoUI.gapsOpen }; render(); } : null, !!remitoUI.gapsOpen),
          gaps.length && remitoUI.gapsOpen ? h('p', { class: 'small', id: 'al-gaps-detail' }, gaps.map(g => g.series + ': ' + g.numbers.slice(0, 40).join(', ') + (g.count > 40 ? ' y ' + (g.count - 40) + ' más' : '')).join(' · ')) : null,
          alertRow('al-cero', zero.length ? 'warn' : 'ok', zero.length ? plural(zero.length, 'remito en $ 0', 'remitos en $ 0') : 'Ningún remito en $ 0', zero.length ? 'Completales el importe con «Corregir».' : '', zero.length ? () => goView('cero') : null, view === 'cero'),
          (() => { if (!C.has(state, 'stock')) return null; const neg = [...S.stockMap(state)].filter(([, q]) => q < 0).length; return neg ? alertRow('al-negativo', 'warn', plural(neg, 'artículo quedó', 'artículos quedaron') + ' con stock en negativo', 'Pasa si se vendió lo mismo a la vez desde dos aparatos o sin internet. Corregí el remito o cargá la mercadería que entró.', () => { stockUI = { tab: 'articulos', mode: 'list', est: 'sin' }; location.hash = '#stock'; }, false) : null; })(),
          alertRow('al-hoy', 'info', 'Hoy: ' + plural(hoy.count, 'remito', 'remitos') + ' por ' + C.formatMoney(hoy.total), '', hoy.count ? () => goView('hoy') : null, view === 'hoy'))) : null);
  }

  // Remitos sin mandar, uno debajo del otro, para mandarlos de a uno con un toque.
  function viewRemitoMandar() {
    const list = R.notSent(state).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.number).localeCompare(String(b.number)));
    const share = canShareFiles();
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'mandar-back', onclick: () => { remitoUI = { mode: 'list' }; render(); } }, '← Volver a remitos')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Remitos para mandar'), h('h1', null, list.length ? plural(list.length, 'remito sin mandar', 'remitos sin mandar') : 'No queda ninguno'))),
      list.length ? h('p', { class: 'small muted' }, share ? 'Tocá «Compartir» en cada uno: se abre WhatsApp con la imagen adjunta, elegís el contacto y enviás. Cuando lo mandás, sale de esta lista.' : 'En cada uno: «Descargar imagen» y después «WhatsApp» (adjuntá la imagen). Cuando lo mandás, sale de esta lista.') : null,
      list.length ? h('div', { class: 'stack', id: 'mandar-list' }, list.map(r => { const cli = clientById(r.clientId); const link = cli && cli.phone ? R.whatsappLink(cli.phone, remitoMessage(r)) : null;
        return h('section', { class: 'card', style: 'padding:14px', 'data-rem': r.id },
          h('div', { class: 'row between' }, h('strong', null, clientNameOf(r)), h('span', null, money(r.total))),
          h('span', { class: 'small muted' }, r.number + ' · ' + fmtDate(r.date) + (cli && !cli.phone ? ' · sin celular en la ficha' : '')),
          h('div', { class: 'row' },
            share ? h('button', { type: 'button', class: 'primary', id: 'mandar-share-' + r.id, onclick: () => shareRemito(r) }, 'Compartir (WhatsApp)')
              : [downloads ? h('button', { type: 'button', id: 'mandar-png-' + r.id, onclick: () => downloadRemito(r) }, 'Descargar imagen') : null,
                 link ? h('a', { class: 'btn', id: 'mandar-wa-' + r.id, href: link, target: '_blank', rel: 'noopener', onclick: () => setTimeout(() => markSentNow(r.id, 'whatsapp'), 0) }, 'WhatsApp') : null],
            h('button', { type: 'button', class: 'ghost', id: 'mandar-ok-' + r.id, onclick: () => markSentNow(r.id, 'manual') }, 'Ya lo mandé'),
            h('button', { type: 'button', class: 'ghost', onclick: () => openRemito(r.id) }, 'Ver')));
      })) : h('div', { class: 'empty' }, h('h3', null, 'Listo'), h('p', null, 'Todos los remitos hechos en Cadelo se enviaron.')));
  }

  // Descarga en masa: todos los remitos de un rango de fechas, en un ZIP con una imagen por remito.
  function bulkPanel() {
    const b = remitoUI.bulk;
    const sel = R.filterRemitos(state, { ...remFilter, from: b.from, to: b.to });
    return h('div', { class: 'card flat', style: 'background:var(--surface-2)' },
      h('strong', null, 'Descargar varios remitos'),
      h('div', { class: 'row' },
        h('label', { class: 'field', for: 'bulk-from' }, 'Desde', h('input', { id: 'bulk-from', type: 'date', value: b.from, onchange: e => { b.from = e.target.value; render(); } })),
        h('label', { class: 'field', for: 'bulk-to' }, 'Hasta', h('input', { id: 'bulk-to', type: 'date', value: b.to, onchange: e => { b.to = e.target.value; render(); } }))),
      h('p', { class: 'small' }, plural(sel.length, 'remito', 'remitos') + ' en ese rango (con los filtros de arriba). Se descargan juntos en un archivo comprimido (ZIP), una imagen por remito.'),
      b.progress ? h('p', { class: 'small' }, 'Preparando ' + b.progress + '…') : null,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'bulk-go', disabled: !sel.length || !!b.progress, onclick: () => downloadBulk(sel) }, 'Descargar ' + plural(sel.length, 'remito', 'remitos')),
        h('button', { type: 'button', id: 'bulk-cancel', onclick: () => { b.cancel = true; remitoUI = { ...remitoUI, bulk: null }; render(); } }, 'Cancelar')));
  }

  async function downloadBulk(list) {
    if (!window.JSZip) { toast('No se pudo cargar el compresor. Recargá la página.'); return; }
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    const zip = new window.JSZip();
    const b = remitoUI.bulk;
    try {
      list = list.filter(r => !numPending(r));
      for (let i = 0; i < list.length; i++) {
        if (b.cancel) return;
        b.progress = (i + 1) + ' de ' + list.length; if (i % 10 === 0) render();
        const cv = await remitoCanvas(list[i]);
        const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
        zip.file('remito-' + list[i].number.replace(/[^\dA-Za-z-]+/g, '-').replace(/^-+|-+$/g, '') + '.png', blob);
      }
      const out = await zip.generateAsync({ type: 'blob' });
      if (b.cancel) return;
      b.progress = null; render();
      await downloads.save({ filename: 'remitos-' + b.from + '-a-' + b.to + '.zip', data: out });
      let s2 = state; for (const r of list) if (r.source === 'propio' && !r.sent) { const res = R.markSent(s2, r.id, { how: 'descarga', date: today() }); if (res.ok) s2 = res.state; }
      set(s2); toast('Remitos descargados');
    } catch (e) { b.progress = null; render(); if (!(e && e.code === 'declined')) toast('No se pudo descargar. Probá de nuevo o con menos remitos.'); }
  }

  function openRemito(id) { remitoUI = { mode: 'detalle', id }; flash = null; confirming = null; render(); scrollTop(); }

  /* ----- Cargas por ciclo ----- */
  // Abre la pantalla de carga; si el cliente ya tiene una carga abierta, se sigue sumando ahí.
  function startCarga(clientId) {
    draft = { ...newDraft(), mode: 'detalle', lines: [], carga: true };
    if (clientId) { loadCarga(draft, clientId); presetAlias(draft, clientById(clientId)); }
    remitoUI = { mode: 'nuevo' }; flash = null; confirming = null;
    if (location.hash !== '#remitos') location.hash = '#remitos';
    render(); scrollTop(); focusLater(clientId ? 'rem-scan' : 'rem-client');
  }
  function presetAlias(d, c) { if (c && c.aliasAccId && state.accounts.some(a => a.id === c.aliasAccId && a.alias)) d.aliasAcc = c.aliasAccId; }
  function loadCarga(d, clientId) {
    d.clientId = clientId;
    const cg = G.openFor(state, clientId);
    d.cargaId = cg ? cg.id : null;
    d.lines = cg ? cg.lines.map(l => { const a = l.articleId ? articleById(l.articleId) : null; return { ...l, qty: String(l.qty).replace('.', ','), price: C.formatMoney(l.gross != null ? l.gross : l.price).replace('$ ', ''), disc: l.disc ? String(l.disc).replace('.', ',') : '', decimal: !!(a && a.unit && a.unit !== 'unidad') }; }) : [];
  }
  // Cuadro de cargas abiertas, arriba de todo en Remitos: de acá salen los remitos y después la cobranza.
  function cargasBox(l) {
    const total = C.round2(l.reduce((t, x) => t + x.total, 0)), over = l.filter(x => x.overdue).length, open = !!remitoUI.cargasOpen;
    const toggle = () => { remitoUI = { ...remitoUI, cargasOpen: !open }; render(); };
    return h('section', { class: 'card cargas-box' + (over ? ' warn' : ''), id: 'rem-cargas' },
      h('div', { class: 'row between', style: 'gap:10px;align-items:center' },
        h('div', { class: 'stack', style: 'gap:2px' },
          h('h3', { style: 'margin:0' }, 'Cargas abiertas'),
          h('div', { class: 'cargas-big', id: 'rem-cargas-sum' }, plural(l.length, 'carga', 'cargas') + ' · ' + C.formatMoney(total)),
          h('span', { class: 'small ' + (over ? 'warn-text' : 'muted') }, over ? plural(over, 'pasó los días de aviso', 'pasaron los días de aviso') + '. Todavía no son remitos ni deuda.' : 'Todavía no son remitos ni deuda.')),
        h('button', { type: 'button', class: open ? '' : 'primary', id: 'rem-cargas-ver', 'aria-expanded': String(open), onclick: toggle }, open ? 'Ocultar' : 'Ver cargas')),
      open ? openCargasDetail(l) : null);
  }
  const DOW = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const dayName = d => DOW[new Date(d + 'T12:00:00').getDay()] + ' ' + fmtDate(d);
  // Detalle de las cargas abiertas: se abre desde el cuadro «Cargas abiertas».
  function openCargasDetail(all) {
    const days = G.byDay(state);
    const cq = remitoUI.cargasQ || '', l = G.search(all, cq, state);
    return h('div', { class: 'stack', id: 'cargas-open', style: 'gap:8px;padding:10px 0 2px' },
      h('p', { class: 'small muted' }, 'Tocá una para seguir cargando o generar el remito.'),
      h('input', { id: 'cargas-q', type: 'search', placeholder: 'Buscar carga: cliente, número o código', value: cq, 'aria-label': 'Buscar cargas',
        oninput: e => { remitoUI = { ...remitoUI, cargasQ: e.target.value }; render(); } }),
      cq.trim() ? h('div', { class: 'row between small muted', id: 'cargas-q-res' }, h('span', null, l.length ? plural(l.length, 'carga encontrada', 'cargas encontradas') + ' de ' + all.length : 'Ninguna carga coincide con «' + cq.trim() + '».'),
        h('button', { type: 'button', class: 'ghost', id: 'cargas-q-off', onclick: () => { remitoUI = { ...remitoUI, cargasQ: '' }; render(); } }, 'Ver todas')) : null,
      exportBar('cargas', () => ({ file: 'cargas-abiertas', title: 'Cargas abiertas', subtitle: 'al ' + fmtDate(today()),
        cols: [['Remito N°', 'text'], ['Cliente', 'text'], ['Desde', 'text'], ['Días', 'num'], ['Unidades', 'num'], ['Total', 'money'], ['Estado', 'text']],
        rows: l.map(x => [x.carga.number ? cargaNum(x.carga) : '', x.name, fmtDate(x.carga.startDate), x.days, x.units, x.total, x.overdue ? 'Pasó los ' + x.limit + ' días' : 'En término']),
        total: ['Total (' + plural(l.length, 'carga', 'cargas') + ')', '', '', null, C.round2(l.reduce((t2, x) => t2 + x.units, 0)), C.round2(l.reduce((t2, x) => t2 + x.total, 0)), ''] })),
      h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
        h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', null, 'Desde'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'))),
        h('tbody', null, l.map(x => h('tr', { tabindex: '0', onclick: () => startCarga(x.carga.clientId), onkeydown: e => { if (e.key === 'Enter') startCarga(x.carga.clientId); } },
          h('td', null, h('strong', null, x.name), h('div', { class: 'small muted num' }, x.carga.number ? cargaNum(x.carga) : 'Sin número (se numera al guardar)'), h('div', null, h('span', { class: 'pill ' + (x.overdue ? 'pill-warn' : 'pill-plain'), style: 'white-space:nowrap' }, x.overdue ? 'Pasó ' + x.days + ' días' : x.days ? plural(x.days, 'día', 'días') : 'Hoy'))),
          h('td', { class: 'num small', style: 'white-space:nowrap' }, fmtDate(x.carga.startDate)),
          h('td', { class: 'r num' }, qtyTxt(x.units)), h('td', { class: 'r', style: 'white-space:nowrap' }, money(x.total))))))),
      days.length ? h('div', { class: 'stack', id: 'cargas-dias', style: 'gap:6px;margin-top:6px' },
        h('h4', { style: 'margin:0' }, 'Cargado por día'),
        h('p', { class: 'small muted', style: 'margin:0' }, 'Suma de todos los clientes, según el día en que se cargó cada artículo.'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Día'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'))),
          h('tbody', null, days.map(x => h('tr', null, h('td', { style: 'white-space:nowrap' }, dayName(x.date)), h('td', { class: 'r num' }, qtyTxt(x.units)), h('td', { class: 'r', style: 'white-space:nowrap' }, money(x.total)))))))) : null,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'cargas-ocultar', onclick: () => { remitoUI = { ...remitoUI, cargasOpen: false }; render(); } }, 'Ocultar')));
  }

  /* ----- Descuentos del remito ----- */
  // Precio final de un renglón con su % de descuento.
  const lineDisc = l => { const v = Number(String(l.disc == null ? '' : l.disc).replace('%', '').replace(',', '.').trim()); return Number.isFinite(v) && v > 0 && v <= 100 ? v : 0; };
  const lineFinal = l => { const p = C.parseMoney(l.price) || 0, dv = lineDisc(l); return dv ? C.round2(p * (1 - dv / 100)) : p; };
  const draftTotals = lines => R.lineTotals(lines.map(l => ({ qty: Number(String(l.qty).replace(',', '.')) || 0, price: lineFinal(l) })));
  const newDsc = () => ({ kind: 'monto', value: '', reason: '', otherOn: false, other: '' });
  const dscArg = dd => (dd && String(dd.value || '').trim() ? { kind: dd.kind, value: dd.value, reason: dd.otherOn ? dd.other : dd.reason } : null);
  const dscAmount = (subtotal, dd) => { const x = dd && String(dd.value || '').trim() ? R.discountOf(subtotal, { ...dscArg(dd), reason: 'x' }) : null; return x && x.ok && x.info ? x.info.amount : 0; };
  function dscFrom(r) {
    if (!r.discount) return newDsc();
    const known = R.DISCOUNT_REASONS.includes(r.discount.reason);
    return { kind: r.discount.kind, value: r.discount.kind === 'pct' ? String(r.discount.value).replace('.', ',') : C.formatMoney(r.discount.value).replace('$ ', ''), reason: known ? r.discount.reason : '', otherOn: !known, other: known ? '' : r.discount.reason };
  }
  // Descuento al total: por importe o por %, con motivo obligatorio.
  function discountBox(dd, subtotal, px) {
    const has = !!String(dd.value || '').trim();
    const amount = dscAmount(subtotal, dd);
    const bad = has && !amount ? (R.discountOf(subtotal, { ...dscArg(dd), reason: 'x' }).error || '') : '';
    return h('div', { class: 'stack dsc-box', id: px + '-dsc', style: 'gap:8px' },
      h('span', { style: 'font-weight:600' }, 'Descuento al total ', h('span', { class: 'small muted', style: 'font-weight:400' }, '(opcional)')),
      h('div', { class: 'row', style: 'gap:8px;align-items:center;flex-wrap:wrap' },
        h('div', { class: 'chips' },
          h('button', { type: 'button', class: 'chip toggle', id: px + '-dk-monto', 'aria-pressed': String(dd.kind !== 'pct'), onclick: () => { dd.kind = 'monto'; render(); } }, '$ Importe'),
          h('button', { type: 'button', class: 'chip toggle', id: px + '-dk-pct', 'aria-pressed': String(dd.kind === 'pct'), onclick: () => { dd.kind = 'pct'; render(); } }, '% Porcentaje')),
        h('input', { id: px + '-dv', type: 'text', inputmode: 'decimal', class: 'money', style: 'max-width:150px', value: dd.value, placeholder: dd.kind === 'pct' ? 'Ej.: 10' : '$ 0', 'aria-label': 'Descuento al total', onchange: e => { dd.value = e.target.value; render(); } })),
      bad ? h('p', { class: 'small neg' }, bad) : null,
      has ? h('span', { class: 'small', style: 'font-weight:600' }, 'Motivo del descuento') : null,
      has ? h('div', { class: 'chips' }, R.DISCOUNT_REASONS.map((m, i) => h('button', { type: 'button', class: 'chip toggle', id: px + '-dr-' + i, 'aria-pressed': String(!dd.otherOn && dd.reason === m), onclick: () => { dd.reason = m; dd.otherOn = false; render(); } }, m)),
        h('button', { type: 'button', class: 'chip toggle', id: px + '-dr-otro', 'aria-pressed': String(!!dd.otherOn), onclick: () => { dd.otherOn = true; render(); focusLater(px + '-dr-txt'); } }, 'Otro')) : null,
      has && dd.otherOn ? h('input', { id: px + '-dr-txt', type: 'text', value: dd.other || '', placeholder: 'Escribí el motivo', 'aria-label': 'Motivo del descuento', oninput: e => { dd.other = e.target.value; } }) : null,
      amount ? h('table', { class: 'list', id: px + '-dsc-sum' }, h('tbody', null,
        h('tr', null, h('td', null, 'Subtotal'), h('td', { class: 'r' }, money(subtotal))),
        h('tr', null, h('td', null, 'Descuento' + (dd.kind === 'pct' ? ' (' + String(dd.value).trim() + ' %)' : '')), h('td', { class: 'r' }, money(-amount))),
        h('tr', null, h('td', null, h('strong', null, 'Total')), h('td', { class: 'r' }, h('strong', null, money(C.round2(subtotal - amount))))))) : null);
  }

  /* ----- Generar remito ----- */
  function viewRemitoNew() {
    const d = draft || (draft = newDraft());
    const cli = d.clientId ? clientById(d.clientId) : null;
    const n = state.remitoNumbering;
    if (!d.dsc) d.dsc = newDsc();
    const lt = d.mode === 'detalle' ? draftTotals(d.lines) : null;
    const credit = cli ? X.clientAccount(state, cli.id).credit : 0;
    const subTotal = d.mode === 'detalle' ? lt.total : (C.parseMoney(d.total) || 0);
    const remTotal = C.round2(subTotal - dscAmount(subTotal, d.dsc));
    const applyNow = credit > 0;
    const noStock = () => { if (!C.has(state, 'stock') || d.mode !== 'detalle') return false; const sh = S.shortages(state, d.lines, { cargaId: d.cargaId }); if (!sh.length) return false; flash = { kind: 'error', text: S.shortageText(sh) }; render(); return true; };
    const submit = () => {
      if (noStock()) return;
      const fromCarga = !!(d.cargaId && G.byId(state, d.cargaId));
      const cgNow = fromCarga ? G.byId(state, d.cargaId) : null;
      // Sale con el número que reservó la carga (si la nube ya lo confirmó).
      const keepNum = cgNow && cgNow.number && !cargaPending(cgNow) ? cgNow.number : null;
      const base = d.cargaId && G.byId(state, d.cargaId) ? G.closeCarga(state, d.cargaId) : state;
      const r = R.createRemito(base, { date: d.date, clientId: d.clientId, units: d.mode === 'rapido' ? (d.units === '' ? null : Number(d.units)) : null, total: d.total, lines: d.mode === 'detalle' ? d.lines : [], notes: d.notes, aliasAccountId: d.aliasAcc || null, discount: dscArg(d.dsc), number: keepNum });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; draft = null; state = K.touchRecent(r.state, d.clientId); state = { ...state, ui: { ...state.ui, lastAlias: d.aliasAcc || null } };
      if (C.has(state, 'stock')) state = S.applyRemito(state, r.remito);
      let usedCredit = 0;
      if (credit > 0) { const ap = X.applyCredit(state, { date: d.date, clientId: d.clientId, remitoId: r.remito.id }); if (ap.ok) { state = ap.state; usedCredit = (ap.movement.allocations.find(a => a.remitoId === r.remito.id) || {}).amount || 0; } }
      save();
      remitoUI = { mode: 'detalle', id: r.remito.id, justCreated: true, fromCarga }; render(); scrollTop(); toast((numPending(r.remito) ? 'Remito generado' : 'Remito ' + r.remito.number + ' generado') + (usedCredit ? ' con ' + C.formatMoney(usedCredit) + ' de saldo a favor aplicado' : ''));
    };
    const addArt = a => { const ex = d.lines.find(x => x.articleId === a.id && !lineDisc(x)); /* un renglón con descuento no suma unidades nuevas: van aparte */ if (ex) ex.qty = String((Number(String(ex.qty).replace(',', '.')) || 0) + 1); else { d.lines = d.lines.filter(x => x.articleId || C.cleanName(x.desc) || x.qty || x.price); const ln = S.lineFromArticle(a, 1); d.lines.push({ ...ln, qty: '1', price: ln.price === '' ? '' : C.formatMoney(ln.price).replace('$ ', ''), addedOn: today() }); } render(); focusLater('rem-scan'); };
    const saveC = () => { if (noStock()) return;
      if (dscArg(d.dsc)) { flash = { kind: 'error', text: 'El descuento al total se aplica solo al generar el remito: la carga no lo guarda. Sacalo con «Ocultar y sacar el descuento» o tocá «Generar remito».' }; render(); scrollTop(); return; } const r = G.saveCarga(state, { clientId: d.clientId, lines: d.lines, today: today(), withStock: C.has(state, 'stock') });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      const nm = (clientById(d.clientId) || {}).name || ''; flash = null; draft = null; remitoUI = { mode: 'list', saved: { name: nm, number: r.carga.number || '', label: cargaNum(r.carga) } }; set(K.touchRecent(r.state, d.clientId)); scrollTop(); };
    const delC = () => { const delCg = G.byId(state, d.cargaId) || {}, delNum = cargaPending(delCg) ? null : delCg.number; const r = G.deleteCarga(state, d.cargaId, { today: today(), keepNumber: !!delNum }); if (!r.ok) return; confirming = null; draft = null; remitoUI = { mode: 'list' }; set(r.state); toast('Carga borrada: lo apartado volvió al stock' + (delNum ? '. El ' + delNum + ' queda como remito anulado' : '')); };
    const openC = cli && G.openFor(state, cli.id);
    const lineRow = (l, i) => h('tr', null,
      l.articleId ? h('td', null, h('strong', null, l.desc), (() => { const a = articleById(l.articleId); const q = a ? C.round2(S.stockOf(state, a.id) + (d.cargaId ? G.reservedIn(state, d.cargaId, a.id) : 0)) : 0; const want = C.round2(d.lines.filter(x => x.articleId === l.articleId).reduce((t, x) => t + (Number(String(x.qty).replace(',', '.')) || 0), 0));
        return h('div', { class: 'small ' + (want > q ? 'neg' : 'muted') }, (lineCode(l) ? 'Código ' + lineCode(l) + ' · ' : '') + 'Stock: ' + qtyTxt(q) + (want > q ? ' (no alcanza: sacá unidades)' : '') + (d.carga && l.addedOn ? ' · Cargado el ' + fmtDate(l.addedOn) : '')); })()) :
      h('td', null, h('input', { id: 'ln-desc-' + i, type: 'text', value: l.desc, placeholder: 'Descripción', 'aria-label': 'Descripción línea ' + (i + 1), oninput: e => { l.desc = e.target.value; } })),
      h('td', { style: 'width:90px', 'data-l': 'Cant.' }, h('input', { id: 'ln-qty-' + i, type: 'text', inputmode: 'numeric', value: l.qty, placeholder: 'Cant.', class: 'money', 'aria-label': 'Cantidad línea ' + (i + 1), onchange: e => { l.qty = e.target.value; render(); } })),
      h('td', { style: 'width:140px', 'data-l': 'Precio' }, h('input', { id: 'ln-price-' + i, type: 'text', inputmode: 'decimal', value: l.price, placeholder: 'Precio', class: 'money', 'aria-label': 'Precio línea ' + (i + 1), onchange: e => { l.price = e.target.value; render(); } }),
        lineDisc(l) ? h('div', { class: 'small muted r', id: 'ln-final-' + i }, 'Queda ' + C.formatMoney(lineFinal(l))) : null),
      h('td', { style: 'width:80px', 'data-l': '% desc.' }, h('input', { id: 'ln-disc-' + i, type: 'text', inputmode: 'decimal', value: l.disc || '', placeholder: '%', class: 'money', 'aria-label': 'Descuento % línea ' + (i + 1), onchange: e => { l.disc = e.target.value; render(); } })),
      h('td', { class: 'r', style: 'width:44px' }, d.lines.length > 1 || l.articleId ? h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar línea', onclick: () => { d.lines.splice(i, 1); render(); } }, '×') : null));
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { remitoUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a remitos')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, d.carga ? 'Carga' : 'Generar remito'), d.carga ? h('h1', null, cli ? cli.name : 'Nueva carga') : h('h1', { class: 'num' }, C.formatRemitoNumber(n.prefix, n.next)),
        d.carga && cli ? (() => { const cg = d.cargaId && G.byId(state, d.cargaId); return h('div', { class: 'carga-num', id: 'carga-num' }, h('span', { class: 'small muted' }, 'Remito N° (va en la bolsa y en el despacho)'), h('strong', { class: 'num carga-big-num' }, cg ? cargaNum(cg) : 'Se numera al guardar la carga'),
          cg && cg.number ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-top:6px' }, cargaNumButtons('carga-num', cg.number, cli.name)) : null); })() : null)),
      d.carga ? h('div', { class: 'msg info' + (cli ? (d.cargaId && G.byId(state, d.cargaId) ? ' m-compact' : ' m-hide') : ''), id: 'carga-info' }, d.cargaId && G.byId(state, d.cargaId) ? (() => { const cg = G.byId(state, d.cargaId); const t = G.totals(cg); return ['Carga abierta desde el ', h('strong', null, fmtDate(cg.startDate)), ': ' + plural(t.units, 'unidad', 'unidades') + ', ' + C.formatMoney(t.total) + '. Seguís sumando.']; })()
        : 'Sumá artículos y guardá la carga. Podés volver otro día a seguir cargando; cuando termina el ciclo, generás el remito con todo junto.') : null,
      !d.carga && openC ? h('div', { class: 'msg warn row between', id: 'rem-has-carga' }, h('span', null, cli.name + ' tiene una carga abierta desde el ' + fmtDate(openC.startDate) + '.'), h('button', { type: 'button', id: 'rem-go-carga', onclick: () => startCarga(cli.id) }, 'Abrir la carga')) : null,
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card' + (cli ? ' m-client-set' : '') }, h('h3', null, 'Cliente'),
        cli ? h('div', { class: 'row between' }, h('div', null, h('strong', null, cli.name), h('div', { class: 'muted small m-hide' }, [cli.codes.join(' · '), cli.locality, cli.phone].filter(Boolean).join(' · ') || 'Sin datos de entrega')),
                h('button', { type: 'button', onclick: () => { d.clientId = null; if (d.carga) { d.cargaId = null; d.lines = []; } render(); focusLater('rem-client'); } }, 'Cambiar'))
            : clientPicker({ id: 'rem-client', placeholder: 'Escribí el nombre del cliente', onPick: c => { if (d.carga) loadCarga(d, c.id); else d.clientId = c.id; presetAlias(d, c); render(); focusLater(d.mode === 'rapido' ? 'rem-total' : C.has(state, 'stock') ? 'rem-scan' : 'ln-desc-0'); } })),
      h('section', { class: 'card' }, h('h3', null, 'Remito'),
        h('label', { class: 'field', for: 'rem-date', style: 'max-width:220px' }, d.carga ? 'Fecha del remito' : 'Fecha', d.carga ? h('span', { class: 'hint m-hide' }, 'La que va a tener cuando lo generes') : null, h('input', { id: 'rem-date', type: 'date', value: d.date, onchange: e => { d.date = e.target.value; } })),
        d.carga ? null : h('div', { class: 'row', role: 'group', 'aria-label': 'Forma de carga' },
          h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(d.mode === 'rapido'), onclick: () => { d.mode = 'rapido'; render(); } }, 'Rápido: unidades y total'),
          h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(d.mode === 'detalle'), onclick: () => { d.mode = 'detalle'; render(); } }, 'Con detalle de artículos')),
        d.mode === 'rapido'
          ? h('div', { class: 'grid2' },
              h('label', { class: 'field', for: 'rem-units' }, 'Unidades', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'rem-units', type: 'text', inputmode: 'numeric', class: 'money', value: d.units, oninput: e => { d.units = e.target.value.replace(/\D/g, ''); } })),
              h('label', { class: 'field', for: 'rem-total' }, 'Importe total', h('span', { class: 'hint' }, String(d.dsc.value || '').trim() ? 'Antes del descuento' : 'Lo que paga el cliente'), h('input', { id: 'rem-total', type: 'text', inputmode: 'decimal', class: 'money', value: d.total, placeholder: '$ 0', oninput: e => { d.total = e.target.value; }, onchange: () => { if (String(d.dsc.value || '').trim()) render(); }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } })))
          : h('div', { class: 'stack' },
              d.lines.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list rem-lines' }, h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', { class: 'r' }, '% desc.'), h('th', null, ''))), h('tbody', null, d.lines.map(lineRow)))) : h('p', { class: 'muted small' }, 'Escaneá o buscá los artículos. También podés agregar una línea libre (por ejemplo, un servicio o una bolsa).'),
              C.has(state, 'stock') ? h('div', { class: 'row between', id: 'rem-llevas' }, h('span', { class: 'small muted' }, d.lines.some(l => l.articleId || C.cleanName(l.desc)) ? 'Pasá o buscá el próximo artículo' : 'Pasá o buscá el primer artículo'), h('strong', null, 'Llevás ' + plural(lt.units, 'artículo', 'artículos') + ' · ' + C.formatMoney(lt.total))) : null,
              C.has(state, 'stock') ? scanBox({ id: 'rem-scan', placeholder: 'Escaneá o buscá el artículo (cada pasada suma 1)', type: 'producto', onArticle: addArt, onUnknown: null }) : null,
              h('div', { class: 'row between' }, h('button', { type: 'button', onclick: () => { d.lines.push({ desc: '', qty: '', price: '' }); render(); focusLater('ln-desc-' + (d.lines.length - 1)); } }, '+ Agregar línea'),
                h('span', null, lt.units + ' unidades · ', h('strong', null, C.formatMoney(lt.total))))),
        !d.carga ? discountBox(d.dsc, subTotal, 'rem')
          : d.dscOpen ? h('div', { class: 'stack', style: 'gap:6px' }, discountBox(d.dsc, subTotal, 'rem'),
              h('p', { class: 'small muted' }, 'Se aplica al tocar «Generar remito». La carga no lo guarda.'),
              h('div', { class: 'row' }, h('button', { type: 'button', id: 'rem-dsc-close', onclick: () => { d.dscOpen = false; d.dsc = newDsc(); render(); } }, 'Ocultar y sacar el descuento')))
          : h('div', { class: 'row' }, h('button', { type: 'button', id: 'rem-dsc-open', onclick: () => { d.dscOpen = true; render(); focusLater('rem-dv'); } }, 'Descuento al total (al generar el remito)')),
        (() => { const withAlias = state.accounts.filter(a => a.alias);
          if (d.aliasAcc === undefined) d.aliasAcc = withAlias.some(a => a.id === state.ui.lastAlias) ? state.ui.lastAlias : (withAlias[0] ? withAlias[0].id : null);
          return h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿A qué alias te transfieren?'),
            withAlias.length ? h('div', { class: 'chips' }, withAlias.map(a => h('button', { type: 'button', id: 'rem-alias-' + a.id, class: 'chip toggle', 'aria-pressed': String(d.aliasAcc === a.id), onclick: () => { d.aliasAcc = a.id; render(); } }, a.alias + ' · ' + a.name)),
              h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!d.aliasAcc), onclick: () => { d.aliasAcc = null; render(); } }, 'Sin alias'))
              : h('p', { class: 'small muted' }, 'Todavía no cargaste alias. Agregalo en Configuración → Dónde tenés la plata → Editar, y va a salir grande en el remito.')); })(),
        h('label', { class: 'field', for: 'rem-notes' }, 'Nota en el remito', h('span', { class: 'hint' }, 'Opcional. Por ejemplo: incluye envío'), h('input', { id: 'rem-notes', type: 'text', value: d.notes, oninput: e => { d.notes = e.target.value; } }))),
      credit > 0 ? h('section', { class: 'card', id: 'rem-credit' }, h('h3', null, 'Saldo a favor'),
        (() => { const cs = X.creditStatus(state, cli.id, today()); const use = Math.min(credit, remTotal);
          return [h('p', null, cli.name + ' tiene ', h('strong', null, C.formatMoney(credit)), ' a favor' + (cs.expired ? ' (' + C.formatMoney(cs.expired) + ' vencido)' : '') + '.'),
            applyNow ? h('table', { class: 'list' }, h('tbody', null,
              h('tr', null, h('td', null, 'Total del remito'), h('td', { class: 'r' }, money(remTotal))),
              h('tr', null, h('td', null, 'Saldo a favor aplicado'), h('td', { class: 'r' }, money(-use))),
              h('tr', null, h('td', null, h('strong', null, 'A pagar')), h('td', { class: 'r', id: 'rem-topay' }, h('strong', null, money(C.round2(remTotal - use))))))) : null,
            applyNow && credit > remTotal && remTotal > 0 ? h('p', { class: 'small muted' }, 'Le van a quedar ' + C.formatMoney(C.round2(credit - remTotal)) + ' a favor.') : null,
            h('p', { class: 'small muted' }, 'El saldo a favor se descuenta solo: un cliente nunca debe y tiene a favor a la vez.')]; })()) : null,
      d.carga ? h('section', { class: 'card' }, h('h3', null, '¿Terminaste de cargar?'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'carga-save', onclick: saveC }, 'Guardar carga'),
          h('button', { type: 'button', id: 'rem-create', onclick: submit }, applyNow ? 'Aceptar y generar remito' : 'Generar remito')),
        h('p', { class: 'small muted' }, '«Guardar carga» la deja abierta para seguir otro día (el stock ya queda apartado, todavía no es deuda). «Generar remito» la cierra y pasa a la cuenta del cliente.'),
        d.cargaId && G.byId(state, d.cargaId) ? (confirming === 'carga-del'
          ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'carga-del-yes', onclick: delC }, 'Sí, borrar la carga'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar'))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', id: 'carga-del', onclick: () => { confirming = 'carga-del'; render(); } }, 'Borrar la carga'))) : null)
      : h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rem-create', onclick: submit }, applyNow ? 'Aceptar y generar remito' : 'Generar remito')));
  }

  /* ----- Corregir remito (propios e importados) ----- */
  function fixForm(r) {
    const f = remitoUI.fix;
    const detailed = (r.items || []).length > 0;
    if (!f.dsc) f.dsc = dscFrom(r);
    const lt = detailed ? draftTotals(f.lines) : null;
    const fixSub = detailed ? lt.total : (C.parseMoney(f.total) || 0);
    const fixTotal = C.round2(fixSub - dscAmount(fixSub, f.dsc));
    const go = () => {
      if (detailed && C.has(state, 'stock') && r.status === 'vigente') {
        const plus = {}; for (const l of r.items || []) if (l.articleId) plus[l.articleId] = (plus[l.articleId] || 0) + (Number(l.qty) || 0);
        const sh = S.shortages(state, f.lines, { plus });
        if (sh.length) { flash = { kind: 'error', text: S.shortageText(sh) }; render(); return; }
      }
      const res = V.correctRemito(state, r.id, detailed ? { lines: f.lines, date: today(), reason: f.reason, discount: dscArg(f.dsc) } : { total: f.total, units: f.units, date: today(), reason: f.reason, discount: dscArg(f.dsc) });
      if (!res.ok) { flash = { kind: 'error', text: res.error }; render(); return; }
      const before = r.total;
      flash = null; remitoUI = { mode: 'detalle', id: r.id }; set(res.state);
      const cr = X.clientAccount(res.state, r.clientId).credit;
      toast('Remito corregido: de ' + C.formatMoney(before) + ' a ' + C.formatMoney(res.remito.total) + (detailed && C.has(state, 'stock') ? '. Lo que sacaste volvió al stock' : '') + (cr > 0 && X.remitoBalance(res.state, res.remito).paid > res.remito.total ? '. Lo pagado de más queda a favor' : ''));
    };
    const addArt = a => { const ex = f.lines.find(x => x.articleId === a.id && !lineDisc(x)); if (ex) ex.qty = String((Number(String(ex.qty).replace(',', '.')) || 0) + 1); else { const ln = S.lineFromArticle(a, 1); f.lines.push({ ...ln, qty: '1', price: ln.price === '' ? '' : C.formatMoney(ln.price).replace('$ ', '') }); } render(); focusLater('fix-scan'); };
    return h('div', { class: 'confirm', id: 'fix-form' }, h('strong', null, 'Corregir el remito ' + r.number),
      h('span', { class: 'small' }, 'Mantiene el número. ' + (detailed ? 'Cambiá cantidades o sacá renglones: lo que sacás vuelve al stock. ' : 'Corregí el total y las unidades. ') + 'La cuenta del cliente se ajusta sola y queda en el historial.' + (r.source !== 'propio' ? ' Si después se vuelve a importar, se respeta esta corrección.' : '')),
      detailed ? [C.has(state, 'stock') ? scanBox({ id: 'fix-scan', placeholder: 'Escaneá o buscá para agregar un artículo', type: 'producto', onArticle: addArt, onUnknown: null }) : null,
        h('div', { class: 'table-wrap' }, h('table', { class: 'list rem-lines' }, h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', { class: 'r' }, '% desc.'), h('th', null, ''))),
          h('tbody', null, f.lines.map((l, i) => h('tr', null, h('td', null, l.desc),
            h('td', { style: 'width:90px', 'data-l': 'Cant.' }, h('input', { id: 'fix-qty-' + i, type: 'text', inputmode: 'numeric', class: 'money', value: l.qty, 'aria-label': 'Cantidad', onchange: e => { l.qty = e.target.value; render(); } })),
            h('td', { style: 'width:140px', 'data-l': 'Precio' }, h('input', { id: 'fix-price-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: l.price, 'aria-label': 'Precio', onchange: e => { l.price = e.target.value; render(); } }),
              lineDisc(l) ? h('div', { class: 'small muted r' }, 'Queda ' + C.formatMoney(lineFinal(l))) : null),
            h('td', { style: 'width:80px', 'data-l': '% desc.' }, h('input', { id: 'fix-disc-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: l.disc || '', placeholder: '%', 'aria-label': 'Descuento %', onchange: e => { l.disc = e.target.value; render(); } })),
            h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', id: 'fix-del-' + i, 'aria-label': 'Sacar', onclick: () => { f.lines.splice(i, 1); render(); } }, '×'))))))),
        discountBox(f.dsc, fixSub, 'fix'),
        h('p', { class: 'small' }, 'Antes: ' + C.formatMoney(r.total) + ' · Ahora: ', h('strong', { id: 'fix-new-total' }, C.formatMoney(fixTotal)), ' (' + lt.units + ' unidades)')]
      : h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'fix-units' }, 'Unidades', h('input', { id: 'fix-units', type: 'text', inputmode: 'numeric', class: 'money', value: f.units, oninput: e => {
            f.units = e.target.value.replace(/\D/g, '');
            // Remito sin artículos: si cambian las unidades, el importe se recalcula al mismo precio por unidad (se puede cambiar a mano).
            const u0 = Number(r.units) || 0, u1 = Number(f.units) || 0, base = r.subtotal != null ? r.subtotal : r.total;
            if (u0 > 0 && u1 > 0 && !f.totalTouched) {
              f.total = C.formatMoney(C.round2(base / u0 * u1)).replace('$ ', '');
              const ti = document.getElementById('fix-total'); if (ti) ti.value = f.total;
              const hi = document.getElementById('fix-recalc'); if (hi) hi.textContent = u1 === u0 ? '' : 'Recalculado a ' + C.formatMoney(C.round2(base / u0)) + ' por unidad. Si no es así, cambialo.';
            } } })),
          h('label', { class: 'field', for: 'fix-total' }, 'Importe total', f.dsc && String(f.dsc.value || '').trim() ? h('span', { class: 'hint' }, 'Antes del descuento') : null, h('input', { id: 'fix-total', type: 'text', inputmode: 'decimal', class: 'money', value: f.total, oninput: e => { f.total = e.target.value; f.totalTouched = true; }, onchange: e => { f.total = e.target.value; f.totalTouched = true; render(); } }),
            h('span', { class: 'hint', id: 'fix-recalc', style: 'color:var(--warn)' }, ''))),
      detailed ? null : discountBox(f.dsc, fixSub, 'fix'),
      h('label', { class: 'field', for: 'fix-reason' }, 'Motivo', h('span', { class: 'hint' }, 'Opcional. Por ejemplo: la cliente sacó una prenda'), h('input', { id: 'fix-reason', type: 'text', value: f.reason, oninput: e => { f.reason = e.target.value; } })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'fix-save', onclick: go }, 'Guardar corrección'), h('button', { type: 'button', onclick: () => { remitoUI = { mode: 'detalle', id: r.id }; flash = null; render(); } }, 'Cancelar')));
  }

  /* ----- Detalle, imagen y anulación ----- */
  function viewRemitoDetail() {
    const r = state.remitos.find(x => x.id === remitoUI.id);
    if (!r) { remitoUI = { mode: 'list' }; return viewRemitos(); }
    const cli = clientById(r.clientId);
    const img = h('img', { class: 'remito-img', alt: 'Vista del remito ' + r.number });
    remitoCanvas(r).then(cv => { img.src = cv.toDataURL('image/png'); }).catch(() => {});
    const annulForm = () => {
      const st = remitoUI.annul || { date: C.isoDate(new Date()), reason: '' };
      const go = () => {
        const res = R.annulRemito(state, r.id, { date: st.date, reason: st.reason });
        if (!res.ok) { flash = { kind: 'error', text: res.error }; render(); return; }
        flash = null; remitoUI = { mode: 'detalle', id: r.id }; set(C.has(state, 'stock') ? S.revertRemito(res.state, r, st.date) : res.state); toast((r.items || []).some(x => x.articleId) ? 'Remito anulado: la mercadería volvió al stock' : 'Remito anulado');
      };
      return h('div', { class: 'confirm' }, h('strong', null, 'Anular el remito ' + r.number),
        h('span', { class: 'small' }, 'Impacta en todo: deja de contar en ventas y deudas, y no sale del depósito. Si ya tenía pagos, esa plata queda a favor del cliente. Queda registrado cuándo y por qué.'),
        h('div', { class: 'chips' }, R.ANNUL_REASONS.map(m => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(st.reason === m), onclick: () => { remitoUI = { ...remitoUI, annul: { ...st, reason: m } }; render(); } }, m))),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'an-reason' }, 'Motivo', h('input', { id: 'an-reason', type: 'text', value: st.reason, oninput: e => { st.reason = e.target.value; remitoUI.annul = st; } })),
          h('label', { class: 'field', for: 'an-date' }, 'Fecha', h('input', { id: 'an-date', type: 'date', value: st.date, onchange: e => { st.date = e.target.value; remitoUI.annul = st; } }))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'an-go', onclick: go }, 'Anular remito'), h('button', { type: 'button', onclick: () => { remitoUI = { mode: 'detalle', id: r.id }; render(); } }, 'Cancelar')));
    };
    // Si el remito salió de una carga y quedan otras, al salir vuelve a la lista de cargas para seguir con la próxima.
    const toCargas = !!remitoUI.fromCarga && G.listOpen(state, today()).length > 0;
    const exitList = () => toCargas ? { mode: 'list', cargasOpen: true } : { mode: 'list' };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'rem-back', onclick: () => { remitoUI = exitList(); flash = null; render(); scrollTop(); } }, toCargas ? '← Volver a las cargas' : '← Volver a remitos')),
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, r.source === 'propio' ? 'Remito hecho en Cadelo' : 'Remito importado' + (r.sourceName ? ' · ' + r.sourceName : ' de otro sistema')), h('h1', { class: 'num' }, r.number, numPending(r) ? h('span', { class: 'pill pill-warn', style: 'margin-left:8px;font-size:14px;vertical-align:middle', id: 'rem-provisorio' }, 'provisorio') : null,
          R.updatedOn(r) && r.status !== 'anulado' ? h('span', { class: 'upd-badge', style: 'margin-left:8px;font-size:14px;vertical-align:middle;background:' + updColor(), id: 'rem-actualizado' }, 'Actualizado el ' + fmtDate(R.updatedOn(r))) : null)),
        statusPill(r)),
      remitoControlNote(r),
      numPending(r) ? h('div', { class: 'msg warn', id: 'rem-numpend' }, h('strong', null, 'Número a confirmar. '), pendingMsg(), ' Hasta entonces no se puede descargar ni mandar.') : null,
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      remitoUI.justCreated ? h('div', { class: 'msg info row between' }, h('span', null, h('strong', null, 'Remito guardado. '), numPending(r) ? 'Cuando tenga el número confirmado lo podés descargar o mandar; el pago lo podés asentar ya.' : 'Lo podés descargar, mandar o asentar el pago ahora o cuando quieras desde Remitos.'), h('button', { type: 'button', class: 'primary', id: 'rem-done', onclick: () => { if (!r.sent && !numPending(r) && confirming !== 'rem-done-' + r.id) { confirming = 'rem-done-' + r.id; render(); return; } confirming = null; remitoUI = exitList(); render(); scrollTop(); toast('Remito guardado'); } }, toCargas ? 'Guardar y seguir con las cargas' : 'Guardar y salir')) : null,
      remitoUI.justCreated && !r.sent && confirming === 'rem-done-' + r.id ? h('div', { class: 'msg warn row between', id: 'rem-done-warn' }, h('span', null, h('strong', null, 'Ojo: '), 'este remito todavía no se envió. ¿Lo descargás ahora?'),
        h('div', { class: 'row' }, downloads ? h('button', { type: 'button', class: 'primary', onclick: () => { confirming = null; downloadRemito(r); } }, 'Descargar') : null, h('button', { type: 'button', id: 'rem-done-anyway', onclick: () => { confirming = null; remitoUI = exitList(); render(); scrollTop(); toast('Remito guardado sin enviar'); } }, 'Salir igual'))) : null,
      h('div', { class: 'remito-layout' },
        h('section', { class: 'card' },
          h('dl', { class: 'kv' },
            h('dt', null, 'Fecha'), h('dd', null, fmtDate(r.date)),
            h('dt', null, 'Cliente'), h('dd', null, cli ? h('a', { href: '#clientes', onclick: () => { clientUI = { mode: 'ficha', id: cli.id }; } }, cli.name) : r.clientName),
            h('dt', null, 'Unidades'), h('dd', { class: 'num' }, r.units == null ? '—' : String(r.units)),
            r.discount ? [h('dt', null, 'Subtotal'), h('dd', null, money(r.subtotal)),
              h('dt', null, 'Descuento'), h('dd', { id: 'rem-dsc' }, money(-r.discount.amount), h('span', { class: 'small muted' }, (r.discount.kind === 'pct' ? ' (' + String(r.discount.value).replace('.', ',') + ' %)' : '') + ' · ' + r.discount.reason))] : null,
            h('dt', null, 'Total'), h('dd', null, money(r.total)),
            r.prepaid ? [h('dt', null, 'Cobrado antes de Cadelo'), h('dd', null, money(r.prepaid))] : null,
            creditApplied(r) > 0 ? [h('dt', null, 'Saldo a favor aplicado'), h('dd', null, money(-creditApplied(r)))] : null,
            r.status === 'vigente' ? (() => { const b = X.remitoBalance(state, r); return [h('dt', null, 'Pagado'), h('dd', null, money(b.paid)), h('dt', null, 'Falta'), h('dd', null, b.due ? h('strong', null, money(b.due)) : h('span', { class: 'pill pill-ok' }, !(r.total > 0) && R.isFullDiscount(r) ? 'Sin cargo (promo)' : 'Pago'))]; })() : null,
            usesIvaNow() ? [h('dt', null, 'Neto'), h('dd', null, money(r.neto)), h('dt', null, 'IVA'), h('dd', null, money(r.iva))] : null,
            r.payTo ? [h('dt', null, 'Alias'), h('dd', null, r.payTo.alias + ' · ' + r.payTo.account)] : null,
            r.notes ? [h('dt', null, 'Nota'), h('dd', null, r.notes)] : null,
            r.annulment ? [h('dt', null, 'Anulación'), h('dd', null, fmtDate(r.annulment.date) + ' · ' + r.annulment.reason)] : null),
          r.items && r.items.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, r.items.some(lineCode) ? h('th', null, 'Código') : null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', { class: 'r' }, 'Subtotal'))),
            h('tbody', null, r.items.map(l => h('tr', null, r.items.some(lineCode) ? h('td', { class: 'num small' }, lineCode(l) || '—') : null, h('td', null, l.desc), h('td', { class: 'r num' }, String(l.qty)), h('td', { class: 'r' }, money(l.price), l.disc ? h('div', { class: 'small muted' }, C.formatMoney(l.gross) + ' −' + String(l.disc).replace('.', ',') + ' %') : null), h('td', { class: 'r' }, money(l.qty * l.price))))))) : null,
          r.history && r.history.length ? h('div', { class: 'stack small muted' }, h('strong', null, 'Historial'), r.history.map(x => h('span', null, fmtDate(x.date) + ' · ' + x.what + (x.from ? ' · de ' + C.formatMoney(x.from.total) + (x.from.desc ? ' (' + x.from.desc + ')' : x.from.units != null ? ' (' + x.from.units + ' u.)' : '') + ' a ' + C.formatMoney(x.to.total) + (x.to.desc ? ' (' + x.to.desc + ')' : x.to.units != null ? ' (' + x.to.units + ' u.)' : '') : '')))) : null,
          h('div', { class: 'row' },
            numPending(r) ? null : downloads ? h('button', { type: 'button', class: 'primary', id: 'rem-png', onclick: () => downloadRemito(r) }, 'Descargar imagen') : h('span', { class: 'muted small' }, 'La descarga funciona al abrir Cadelo en claude.ai.'),
            r.status === 'vigente' && X.remitoBalance(state, r).due > 0 && canArea('caja', 'mod') ? h('button', { type: 'button', id: 'rem-cobrar', onclick: () => { cobroForm = newCobro(r.clientId); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-amount'); } }, 'Asentar pago') : null,
            canShareFiles() && !numPending(r) ? h('button', { type: 'button', class: 'primary', id: 'rem-share', onclick: () => shareRemito(r) }, 'Compartir (WhatsApp)') : null,
            numPending(r) ? null : (() => { const link = cli && cli.phone ? R.whatsappLink(cli.phone, remitoMessage(r)) : null;
              return link ? h('a', { class: 'btn', id: 'rem-wa', href: link, target: '_blank', rel: 'noopener', onclick: () => setTimeout(() => markSentNow(r.id, 'whatsapp'), 0) }, 'Enviar por WhatsApp') : h('span', { class: 'small muted' }, cli ? 'Para enviarlo por WhatsApp, cargá el celular en la ficha del cliente.' : ''); })(),
            r.status === 'vigente' && !remitoUI.annul && !remitoUI.fix ? h('button', { type: 'button', id: 'rem-fix', onclick: () => { const ok = V.canCorrect(state, r); if (!ok.ok) { flash = { kind: 'error', text: ok.error }; render(); return; }
              remitoUI = { ...remitoUI, fix: { lines: (r.items || []).map(l => ({ ...l, qty: String(l.qty).replace('.', ','), price: C.formatMoney(l.gross != null ? l.gross : l.price).replace('$ ', ''), disc: l.disc ? String(l.disc).replace('.', ',') : '' })), total: C.formatMoney(r.subtotal != null ? r.subtotal : r.total).replace('$ ', ''), units: r.units == null ? '' : String(r.units), reason: '', dsc: dscFrom(r) } }; flash = null; render(); } }, 'Corregir') : null,
            r.status === 'vigente' && !remitoUI.annul && !remitoUI.fix ? h('button', { type: 'button', class: 'danger', id: 'rem-annul', onclick: () => { remitoUI = { ...remitoUI, annul: { date: C.isoDate(new Date()), reason: '' } }; render(); } }, 'Anular') : null),
          h('p', { class: 'small muted' }, canShareFiles() ? '«Compartir» abre WhatsApp con la imagen del remito ya adjunta: elegí el contacto y enviá.' : 'WhatsApp abre el chat con el mensaje escrito: adjuntá la imagen descargada y enviá.'),
          r.source === 'propio' && r.status === 'vigente' && !numPending(r) ? (r.sent ? h('p', { class: 'small', id: 'rem-sent' }, h('span', { class: 'pill pill-ok' }, R.SENT_HOW[r.sent.how]), ' el ' + fmtDate(r.sent.date))
            : h('div', { class: 'msg warn row between', id: 'rem-notsent' }, h('span', null, 'Este remito todavía no se envió (no se descargó ni se mandó).'), h('button', { type: 'button', id: 'rem-sent-manual', onclick: () => markSentNow(r.id, 'manual') }, 'Ya lo mandé de otra forma'))) : null,
          remitoUI.annul && r.status === 'vigente' ? annulForm() : null,
          remitoUI.fix && r.status === 'vigente' ? fixForm(r) : null),
        h('section', { class: 'card remito-preview' }, h('span', { class: 'small muted' }, 'Así se ve el remito'), img)));
  }

  const usesIvaNow = () => C.usesIva(state.business.fiscal);
  // Saldo a favor usado para pagar un remito.
  const creditApplied = r => C.round2((state.movements || []).filter(m => m.type === 'aplicacion').reduce((t, m) => t + (m.allocations || []).filter(a => a.remitoId === r.id).reduce((u, a) => u + a.amount, 0), 0));

  function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

  // Dibuja el remito como imagen, en colores fijos (no dependen del tema).
  // Código que se muestra en un renglón: el guardado o, si no, el del artículo (el de la pistola primero).
  function lineCode(l) { if (!l) return ''; if (l.code) return l.code; const a = l.articleId ? articleById(l.articleId) : null; return a ? a.barcode || a.code || '' : ''; }

  async function remitoCanvas(r) {
    const b = state.business; const cli = clientById(r.clientId);
    const W = 1080, pad = 64;
    const lines = r.items && r.items.length ? r.items : [{ desc: 'Mercadería', qty: r.units, price: null }];
    const H = 760 + lines.length * 56 + lines.filter(l => l.disc).length * 32 + (r.discount ? 112 : 0) + (creditApplied(r) > 0 ? 112 : 0) + (r.notes ? 60 : 0) + (cli && (cli.address || cli.locality) ? 40 : 0) + (r.payTo ? 170 : 0);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const F = (w, s) => w + ' ' + s + 'px "Figtree", "Segoe UI", Arial, sans-serif';
    const M = (w, s) => w + ' ' + s + 'px "IBM Plex Mono", Menlo, monospace';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = BRAND(); g.fillRect(0, 0, W, 12);
    let y = 64;
    let x = pad;
    if (b.logo) { try { const im = await loadImage(b.logo); const s = 110 / Math.max(im.width, im.height); g.drawImage(im, x, y, im.width * s, im.height * s); x += im.width * s + 28; } catch (e) { /* sin logo */ } }
    g.fillStyle = '#142624'; g.font = F('700', 44); g.fillText(b.name || 'Mi negocio', x, y + 50);
    g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText(C.FISCAL[b.fiscal] && b.fiscal !== 'nose' ? C.FISCAL[b.fiscal].label : '', x, y + 88);
    g.textAlign = 'right'; g.fillStyle = BRAND(); g.font = F('800', 30); g.fillText('REMITO', W - pad, y + 30);
    g.fillStyle = '#142624'; g.font = M('600', 28); g.fillText(r.number, W - pad, y + 70);
    g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText('Fecha: ' + fmtDate(r.date), W - pad, y + 106);
    // Remito modificado: leyenda para diferenciarlo del que se mandó antes.
    const upd = R.updatedOn(r); if (upd && r.status !== 'anulado') {
      const txt = 'ACTUALIZADO EL ' + fmtDate(upd); g.font = F('800', 24); const tw = g.measureText(txt).width;
      g.fillStyle = updColor(); g.beginPath(); if (g.roundRect) g.roundRect(W - pad - tw - 28, y + 118, tw + 28, 38, 8); else g.rect(W - pad - tw - 28, y + 118, tw + 28, 38); g.fill();
      g.fillStyle = '#ffffff'; g.fillText(txt, W - pad - 14, y + 146);
    }
    g.textAlign = 'left';
    y = 230; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y, W - pad * 2, 2);
    y += 52; g.fillStyle = '#566a67'; g.font = F('600', 22); g.fillText('CLIENTE', pad, y);
    y += 42; g.fillStyle = '#142624'; g.font = F('700', 34); g.fillText(cli ? cli.name : r.clientName, pad, y);
    if (cli && (cli.address || cli.locality)) { y += 40; g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText([cli.address, cli.locality].filter(Boolean).join(' · '), pad, y); }
    y += 60; g.fillStyle = '#eaf0ee'; g.fillRect(pad, y, W - pad * 2, 52);
    g.fillStyle = '#566a67'; g.font = F('700', 20);
    g.fillText('ARTÍCULO', pad + 18, y + 33); g.textAlign = 'right'; g.fillText('CANT.', W - pad - 300, y + 33); g.fillText('SUBTOTAL', W - pad - 18, y + 33); g.textAlign = 'left';
    y += 52;
    for (const l of lines) {
      y += 42; g.fillStyle = '#142624'; g.font = F('500', 26);
      // Código del artículo (el de la pistola) adelante, en gris.
      const lc = lineCode(l); let dx = pad + 18;
      if (lc) { g.fillStyle = '#566a67'; g.font = M('500', 22); g.fillText(lc, dx, y); dx += g.measureText(lc).width + 18; g.fillStyle = '#142624'; g.font = F('500', 26); }
      let desc = l.desc; while (g.measureText(desc).width > W - pad - 420 - dx && desc.length > 4) desc = desc.slice(0, -2);
      if (desc !== l.desc) desc += '…';
      g.fillText(desc, dx, y);
      g.textAlign = 'right'; g.font = M('500', 26); g.fillText(l.qty == null ? '—' : String(l.qty), W - pad - 300, y);
      g.fillText(l.price == null ? '' : C.formatMoney(l.qty * l.price), W - pad - 18, y); g.textAlign = 'left';
      // Descuento del renglón: precio de lista, % y precio final.
      if (l.disc) { y += 32; g.fillStyle = '#566a67'; g.font = F('500', 21); g.fillText(Number(l.disc) >= 100 ? C.formatMoney(l.gross) + ' − 100 % de descuento: sin cargo' : C.formatMoney(l.gross) + ' − ' + String(l.disc).replace('.', ',') + ' % = ' + C.formatMoney(l.price) + ' c/u', dx, y); }
      y += 14; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y, W - pad * 2, 1);
    }
    if (r.discount) {
      y += 56; g.textAlign = 'right'; g.fillStyle = '#566a67'; g.font = F('600', 24); g.fillText('SUBTOTAL', W - pad - 300, y);
      g.fillStyle = '#142624'; g.font = M('500', 30); g.fillText(C.formatMoney(r.subtotal), W - pad - 18, y);
      y += 56; g.fillStyle = '#566a67'; g.font = F('600', 24); g.fillText('DESCUENTO' + (r.discount.amount >= r.subtotal ? ' 100 %' + (r.discount.reason ? ' · ' + r.discount.reason.toUpperCase() : '') : r.discount.kind === 'pct' ? ' ' + String(r.discount.value).replace('.', ',') + ' %' : ''), W - pad - 300, y);
      g.fillStyle = '#142624'; g.font = M('500', 30); g.fillText('−' + C.formatMoney(r.discount.amount), W - pad - 18, y); g.textAlign = 'left';
    }
    y += 70; g.textAlign = 'right'; g.fillStyle = '#566a67'; g.font = F('600', 26); g.fillText('TOTAL', W - pad - 300, y);
    g.fillStyle = '#142624'; g.font = M('600', 44); g.fillText(C.formatMoney(r.total), W - pad - 18, y + 4); g.textAlign = 'left';
    if (r.units != null) { g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText(plural(r.units, 'unidad', 'unidades'), pad + 18, y); }
    const cr = creditApplied(r);
    if (cr > 0) {
      y += 56; g.textAlign = 'right'; g.fillStyle = '#566a67'; g.font = F('600', 24); g.fillText('SALDO A FAVOR APLICADO', W - pad - 300, y);
      g.fillStyle = '#142624'; g.font = M('500', 32); g.fillText('−' + C.formatMoney(cr), W - pad - 18, y);
      y += 56; g.fillStyle = BRAND(); g.font = F('700', 26); g.fillText('A PAGAR', W - pad - 300, y);
      g.fillStyle = '#142624'; g.font = M('600', 44); g.fillText(C.formatMoney(Math.max(r.total - cr, 0)), W - pad - 18, y + 4); g.textAlign = 'left';
    }
    if (r.payTo) {
      y += 50; g.fillStyle = '#dcefeb'; g.fillRect(pad, y, W - pad * 2, 130);
      g.fillStyle = BRAND(); g.font = F('700', 26); g.fillText('TRANSFERÍ A ESTE ALIAS', pad + 24, y + 42);
      g.fillStyle = '#142624'; g.font = M('600', 46); g.fillText(r.payTo.alias, pad + 24, y + 100);
      g.textAlign = 'right'; g.fillStyle = '#566a67'; g.font = F('500', 22); g.fillText(r.payTo.account, W - pad - 24, y + 42); g.textAlign = 'left';
      y += 130;
    }
    if (r.notes) { y += 64; g.fillStyle = '#142624'; g.font = F('500', 24); g.fillText('Nota: ' + r.notes, pad, y); }
    if (r.status === 'anulado') {
      g.save(); g.translate(W / 2, H / 2); g.rotate(-0.35); g.textAlign = 'center'; g.fillStyle = 'rgba(180,35,24,0.25)'; g.font = F('800', 150); g.fillText('ANULADO', 0, 40); g.restore();
    }
    g.fillStyle = '#566a67'; g.font = F('500', 20); g.textAlign = 'left';
    g.fillText('Documento no válido como factura.', pad, H - 44);
    g.textAlign = 'right'; g.fillText('Hecho con Cadelo', W - pad, H - 44);
    return cv;
  }

  /* ---------- Descargar una tabla: Excel o imagen (JPG), lo elige el usuario ---------- */
  // t: { file, title, subtitle, cols: [[título, tipo]], rows: [[valores]], total: [valores] | null }; tipo: text | money | num | pct
  function cellTxt(v, kind) {
    if (v == null || v === '') return kind === 'text' ? '' : '—';
    if (kind === 'money') return C.formatMoney(v);
    if (kind === 'num') return qtyTxt(v);
    if (kind === 'pct') return pct(v);
    return String(v);
  }
  function exportBar(key, getTable) {
    return h('div', { class: 'row', style: 'gap:8px;align-items:center;flex-wrap:wrap' }, h('span', { class: 'small muted' }, 'Descargar:'),
      h('button', { type: 'button', class: 'small', id: 'dl-' + key + '-xlsx', onclick: () => exportTable(getTable(), 'xlsx') }, 'Excel'),
      h('button', { type: 'button', class: 'small', id: 'dl-' + key + '-pdf', onclick: () => exportTable(getTable(), 'pdf') }, 'PDF'),
      h('button', { type: 'button', class: 'small', id: 'dl-' + key + '-jpg', onclick: () => exportTable(getTable(), 'jpg') }, 'Imagen (JPG)'));
  }
  async function exportTable(t, fmt) {
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    const base = (C.normalizeText(state.business.name).replace(/ /g, '-') || 'negocio') + '-' + t.file + '-' + today();
    try {
      if (fmt === 'xlsx') {
        const XL = window.XLSX; if (!XL) { toast('No se pudo preparar el Excel: revisá la conexión.'); return; }
        const conv = (v, i) => (v == null ? '' : t.cols[i][1] === 'pct' && typeof v === 'number' ? v / 100 : v);
        const aoa = [[state.business.name || ''], [t.title + (t.subtitle ? ' · ' + t.subtitle : '')], ['Descargado el ' + fmtDate(today())], [], t.cols.map(c => c[0]),
          ...t.rows.map(r => r.map(conv)), ...(t.total ? [t.total.map(conv)] : [])];
        const ws = XL.utils.aoa_to_sheet(aoa);
        ws['!cols'] = t.cols.map(c => ({ wch: c[1] === 'text' ? 30 : 15 }));
        for (let r = 5; r < aoa.length; r++) t.cols.forEach((c, i) => { const cell = ws[XL.utils.encode_cell({ r, c: i })]; if (cell && typeof cell.v === 'number') { if (c[1] === 'money') cell.z = '"$" #,##0.00'; else if (c[1] === 'pct') cell.z = '0.0%'; } });
        const wb = XL.utils.book_new(); XL.utils.book_append_sheet(wb, ws, t.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
        await downloads.save({ filename: base + '.xlsx', data: new Blob([XL.write(wb, { bookType: 'xlsx', type: 'array' })]) });
        toast('Excel descargado');
      } else if (fmt === 'pdf') {
        const cv = await tableCanvas(t);
        await downloads.save({ filename: base + '.pdf', data: await canvasToPdf(cv, { firstRow: 276, rowH: 46 }) });
        toast('PDF descargado');
      } else {
        const cv = await tableCanvas(t);
        const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
        await downloads.save({ filename: base + '.jpg', data: blob });
        toast('Imagen descargada');
      }
    } catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar.'); }
  }
  // PDF tamaño A4 armado con la imagen de la tabla, cortada en hojas sin partir renglones.
  async function canvasToPdf(cv, { firstRow = 0, rowH = 0 } = {}) {
    const PW = 595.28, PH = 841.89, M = 28;
    const sc = (PW - 2 * M) / cv.width;
    const maxPx = Math.floor((PH - 2 * M) / sc);
    const cuts = []; let y = 0;
    while (y < cv.height) {
      let end = Math.min(cv.height, y + maxPx);
      if (end < cv.height && rowH) { const k = Math.floor((end - Math.max(firstRow, y)) / rowH); const e2 = Math.max(firstRow, y) + k * rowH; if (e2 > y + rowH) end = e2; }
      cuts.push([y, end]); y = end;
    }
    const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
    const push = b => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); len += u.length; };
    const obj = (n, body) => { offs[n] = len; push(n + ' 0 obj\n'); for (const b of body) push(b); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = cuts.length; const kids = cuts.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, ['<< /Type /Pages /Kids [' + kids + '] /Count ' + n + ' >>']);
    for (let i = 0; i < n; i++) {
      const [a, b] = cuts[i]; const hpx = b - a;
      const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = hpx;
      const g = c2.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c2.width, hpx); g.drawImage(cv, 0, a, cv.width, hpx, 0, 0, cv.width, hpx);
      const jpg = new Uint8Array(await (await new Promise(res => c2.toBlob(res, 'image/jpeg', 0.9))).arrayBuffer());
      const w = (cv.width * sc).toFixed(2), hh = (hpx * sc).toFixed(2), yy = (PH - M - hpx * sc).toFixed(2);
      const pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
      obj(pg, ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im' + i + ' ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>']);
      const cs = 'q ' + w + ' 0 0 ' + hh + ' ' + M + ' ' + yy + ' cm /Im' + i + ' Do Q';
      obj(ct, ['<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream']);
      obj(im, ['<< /Type /XObject /Subtype /Image /Width ' + c2.width + ' /Height ' + hpx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n', jpg, '\nendstream']);
    }
    const total = 3 + n * 3; const xref = len;
    let x = 'xref\n0 ' + total + '\n0000000000 65535 f \n'; for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function tableCanvas(t) {
    const MAXR = 300; const rows = t.rows.slice(0, MAXR); const more = t.rows.length - rows.length;
    const pad = 48, rowH = 46;
    const F = (w, s) => w + ' ' + s + 'px "Figtree", "Segoe UI", Arial, sans-serif';
    const M = (w, s) => w + ' ' + s + 'px "IBM Plex Mono", Menlo, monospace';
    const isText = i => t.cols[i][1] === 'text';
    const cells = rows.map(r => r.map((v, i) => cellTxt(v, t.cols[i][1])));
    const tot = t.total ? t.total.map((v, i) => (v == null || v === '' ? '' : cellTxt(v, t.cols[i][1]))) : null;
    const g0 = document.createElement('canvas').getContext('2d');
    const widths = t.cols.map((c, i) => { g0.font = F('700', 18); let w = g0.measureText(c[0].toUpperCase()).width;
      g0.font = isText(i) ? F('500', 22) : M('500', 22); for (const r of tot ? [...cells, tot] : cells) w = Math.max(w, g0.measureText(r[i]).width);
      return Math.min(w, isText(i) ? 380 : 240) + 36; });
    const W = Math.max(960, pad * 2 + widths.reduce((a, b) => a + b, 0));
    const H = 230 + rowH + (cells.length + (tot ? 1 : 0)) * rowH + (more ? 60 : 0) + 90;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); const b = state.business;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = BRAND(); g.fillRect(0, 0, W, 12);
    let x = pad; const y0 = 56;
    if (b.logo) { try { const im = await loadImage(b.logo); const sc = 90 / Math.max(im.width, im.height); g.drawImage(im, x, y0, im.width * sc, im.height * sc); x += im.width * sc + 24; } catch (e) { /* sin logo */ } }
    g.fillStyle = '#142624'; g.font = F('700', 38); g.fillText(b.name || 'Mi negocio', x, y0 + 40);
    g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText(t.title + (t.subtitle ? ' · ' + t.subtitle : ''), x, y0 + 78);
    g.textAlign = 'right'; g.font = F('500', 20); g.fillText('Al ' + fmtDate(today()), W - pad, y0 + 40); g.textAlign = 'left';
    let y = 190;
    const colX = []; { let cx = pad; for (const w of widths) { colX.push(cx); cx += w; } }
    const put = (txt, i, yy, font) => { g.font = font; let s2 = txt; const maxW = widths[i] - 28; while (g.measureText(s2).width > maxW && s2.length > 3) s2 = s2.slice(0, -2); if (s2 !== txt) s2 += '…';
      if (isText(i)) { g.textAlign = 'left'; g.fillText(s2, colX[i] + 14, yy); } else { g.textAlign = 'right'; g.fillText(s2, colX[i] + widths[i] - 14, yy); } g.textAlign = 'left'; };
    g.fillStyle = '#eaf0ee'; g.fillRect(pad, y, W - pad * 2, rowH);
    g.fillStyle = '#566a67'; t.cols.forEach((c, i) => put(c[0].toUpperCase(), i, y + 30, F('700', 18)));
    y += rowH;
    cells.forEach(r => { g.fillStyle = '#142624'; r.forEach((v, i) => put(v, i, y + 31, isText(i) ? F('500', 22) : M('500', 22))); y += rowH; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y - 1, W - pad * 2, 1); });
    if (tot) { g.fillStyle = '#eaf0ee'; g.fillRect(pad, y, W - pad * 2, rowH); g.fillStyle = '#142624'; tot.forEach((v, i) => put(v, i, y + 31, isText(i) ? F('700', 22) : M('700', 22))); y += rowH; }
    if (more) { y += 44; g.fillStyle = '#566a67'; g.font = F('500', 22); g.fillText('Y ' + more + ' renglones más: descargá el Excel para verlos todos.', pad, y); }
    g.fillStyle = '#566a67'; g.font = F('500', 18); g.textAlign = 'right'; g.fillText('Hecho con Cadelo', W - pad, H - 36); g.textAlign = 'left';
    return cv;
  }

  // Anota que el remito se descargó o se mandó (si todavía no lo estaba).
  function markSentNow(id, how) { const r = state.remitos.find(x => x.id === id); if (!canArea('remitos', 'mod') || !r || r.sent || r.source !== 'propio' || numPending(r)) return; const res = R.markSent(state, id, { how, date: today() }); if (res.ok) { state = res.state; save(); render(); } }
  // Texto que acompaña al remito cuando se manda.
  function remitoMessage(r) {
    const cli = clientById(r.clientId);
    return 'Hola ' + (cli ? cli.name : r.clientName || '') + ', te mando el remito ' + r.number + (R.updatedOn(r) ? ' actualizado (reemplaza al anterior)' : '') + ' por ' + C.formatMoney(r.total) + (creditApplied(r) > 0 ? '. Saldo a favor aplicado: −' + C.formatMoney(creditApplied(r)) + '. A pagar: ' + C.formatMoney(X.remitoBalance(state, r).due) : '') + (r.payTo ? '. Podés transferir al alias ' + r.payTo.alias : '') + '.';
  }
  const remitoFileName = r => 'remito-' + r.number.replace(/[^\dA-Za-z-]+/g, '-').replace(/^-+|-+$/g, '') + '.png';
  // ¿El teléfono deja compartir una imagen (y elegir WhatsApp)?
  function canShareFiles() {
    try { return !!(navigator.share && navigator.canShare && typeof File === 'function' && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch (e) { return false; }
  }
  // Abre el menú de compartir del teléfono con la imagen del remito y el texto.
  async function shareRemito(r) {
    if (numPending(r)) { toast(pendingMsg()); return false; }
    try {
      const cv = await remitoCanvas(r);
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      const file = new File([blob], remitoFileName(r), { type: 'image/png' });
      await navigator.share({ files: [file], text: remitoMessage(r) });
      markSentNow(r.id, 'compartido');
      toast('Remito compartido');
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false; // lo cerró sin mandar
      toast('El teléfono no dejó compartir desde acá. Usá «Descargar imagen» y después WhatsApp.');
      return false;
    }
  }
  async function downloadRemito(r) {
    if (numPending(r)) { toast(pendingMsg()); return; }
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    try {
      const cv = await remitoCanvas(r);
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      await downloads.save({ filename: remitoFileName(r), data: blob });
      markSentNow(r.id, 'descarga');
      toast('Imagen descargada');
    } catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar la imagen.'); }
  }

  /* ----- Importar remitos ----- */
  function viewRemitoImport() {
    const u = remitoUI;
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { remitoUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a remitos'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Importar remitos'), h('h1', null, 'Desde un Excel')));
    const err = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    if (u.step === 'archivo') {
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' },
          h('p', null, 'Subí el listado de remitos tal cual lo baja tu sistema (.xls, .xlsx o .csv). Hace falta que tenga fecha, número, cliente e importe total; si trae unidades y código de cliente, mejor.'),
          h('p', { class: 'muted small' }, 'Los remitos que ya estaban no se duplican. Los clientes se unen por código; si alguna no existe, se crea sola.'),
          h('div', { class: 'row' }, h('span', { class: 'btn file-btn', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Elegir archivo',
            h('input', { id: 'rem-file', type: 'file', accept: '.xls,.xlsx,.csv,.ods', 'aria-label': 'Elegir archivo de remitos', onchange: async e => {
              const f = e.target.files && e.target.files[0]; if (!f) return;
              try {
                const rows = await readSheet(f);
                const det = detectImport(rows, 'remitos', R.IMPORT_FIELDS, R.detectRemitoColumns);
                if (!det.ok) { flash = { kind: 'error', text: det.error }; render(); return; }
                flash = null; remitoUI = { mode: 'importar', step: 'columnas', file: f.name, rows, headerRow: det.headerRow, columns: { ...det.columns }, headers: det.headers, modelo: !!det.modelo }; render();
              } catch (ex) { flash = { kind: 'error', text: ex.message || 'No pude leer el archivo.' }; render(); }
            } })))),
        modeloCard('remitos', R.IMPORT_FIELDS));
    }
    if (u.step === 'columnas') {
      const plan = R.planRemitoImport(state, u.rows, u.headerRow, u.columns);
      const fieldRow = (f, spec) => h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, spec.label, spec.required ? ' *' : h('span', { class: 'muted small', style: 'font-weight:450' }, ' (opcional)')),
        h('div', { class: 'chips' },
          u.headers.map(hd => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] === hd.index), onclick: () => {
            const cols = { ...u.columns }; for (const k of Object.keys(cols)) if (cols[k] === hd.index) delete cols[k];
            cols[f] = hd.index; remitoUI = { ...u, columns: cols }; render();
          } }, hd.label)),
          spec.required ? null : h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] == null), onclick: () => { const cols = { ...u.columns }; delete cols[f]; remitoUI = { ...u, columns: cols }; render(); } }, 'No tiene')));
      const nuevos = plan.ok ? plan.items.filter(i => i.status === 'nuevo') : [];
      const cambios = plan.ok ? plan.items.filter(i => i.status === 'cambio') : [];
      return h('div', { class: 'page' }, back, head, err,
        columnsCard(u, x => { remitoUI = x; }, R.IMPORT_FIELDS, fieldRow),
        plan.ok ? h('section', { class: 'card' }, h('h3', null, 'Resumen'),
          h('div', { class: 'stats' },
            stat('Nuevos', plan.summary.added), stat('Ya estaban', plan.summary.existing), stat('Con cambios', plan.summary.changed), plan.summary.corrected ? stat('Corregidos en Cadelo', plan.summary.corrected) : null, stat('Clientes nuevos', plan.summary.newClients), stat('Filas ignoradas', plan.summary.ignored)),
          nuevos.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'))),
            h('tbody', null, nuevos.slice(0, 6).map(it => h('tr', null, h('td', { class: 'num small' }, fmtDate(it.date)), h('td', { class: 'num small' }, it.number), h('td', null, it.clientName || it.clientCode), h('td', { class: 'r num' }, it.units == null ? '—' : String(it.units)), h('td', { class: 'r' }, money(it.total))))))) : null,
          nuevos.length > 6 ? h('p', { class: 'muted small' }, '… y ' + (nuevos.length - 6) + ' más. Total de los nuevos: ' + C.formatMoney(plan.summary.totalNew) + '.') : null,
          cambios.length ? h('div', { class: 'msg warn' }, h('strong', null, cambios.length + ' remitos ya cargados vienen con otro importe o unidades. '), 'Se actualizan y queda el historial del cambio. Por ejemplo: ' + cambios.slice(0, 3).map(c => c.number + ' (' + C.formatMoney(c.prevTotal) + ' → ' + C.formatMoney(c.total) + ')').join(', ') + '.') : null,
          plan.items.some(i => i.status === 'corregido') ? h('div', { class: 'msg info', id: 'imp-corrected' }, h('strong', null, 'No se tocan: '), plan.items.filter(i => i.status === 'corregido').slice(0, 5).map(i => i.number + ' (corregido en Cadelo: ' + C.formatMoney(i.prevTotal) + '; el archivo dice ' + C.formatMoney(i.total) + ')').join(', ') + '. Manda lo que se corrigió en Cadelo.') : null,
          plan.ignored.length ? h('details', { class: 'small' }, h('summary', null, 'Ver filas ignoradas'), h('ul', null, plan.ignored.slice(0, 30).map(x => h('li', null, 'Fila ' + x.row + (x.number ? ' (' + x.number + ')' : '') + ': ' + x.reason)))) : null,
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rem-do-import', disabled: !plan.summary.added && !plan.summary.changed, onclick: () => {
            const res = R.applyRemitoImport(state, plan, { sourceName: u.file }); set(res.state);
            remitoUI = { mode: 'importar', step: 'listo', summary: plan.summary, created: res.createdClients }; render(); scrollTop();
          } }, plan.summary.added ? 'Importar ' + plan.summary.added + ' remitos' : 'Actualizar ' + plan.summary.changed + ' remitos'))) : h('div', { class: 'msg error' }, plan.error));
    }
    const gaps = R.missingNumbers(state);
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, h('h3', null, '¡Importación lista!'),
        h('p', null, u.summary.added + ' remitos nuevos' + (u.summary.changed ? ', ' + u.summary.changed + ' actualizados' : '') + (u.created ? ', ' + u.created + ' clientes creados' : '') + '.'),
        gaps.length ? h('div', { class: 'msg warn' }, 'Faltan números de remito en la secuencia. Los vas a ver en el listado.') : h('div', { class: 'msg info' }, 'La numeración está completa: no falta ningún remito.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => { remitoUI = { mode: 'list' }; render(); } }, 'Ver remitos'))));
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function stat(label, value) { return h('div', { class: 'stat' }, h('span', { class: 'stat-v num' }, String(value)), h('span', { class: 'stat-l' }, label)); }

  function clientPurchases(c) {
    const mesOk = clientUI.mes && X.clientPurchasesByMonth(state, c.id).months.some(m => m.ym === clientUI.mes) ? clientUI.mes : null;
    const list = R.clientRemitos(state, c.id).filter(r => !mesOk || String(r.date || '').startsWith(mesOk));
    const t = R.totals(list);
    const pm = X.paidByRemito(state);
    const bal = r => X.remitoBalance(state, r, pm);
    // Estado de la plata de cada remito: pagado, debe todo, falta una parte o anulado.
    const payPill = r => { if (r.status === 'anulado') return h('span', { class: 'pill' }, 'Anulado');
      const b = bal(r); if (b.due <= 0) return h('span', { class: 'pill pill-ok' }, 'Pagado');
      return b.paid > 0 ? h('span', { class: 'pill pill-warn' }, 'Falta ' + C.formatMoney(b.due)) : h('span', { class: 'pill pill-bad' }, 'Debe ' + C.formatMoney(b.due)); };
    const f = clientUI.remF || 'todos';
    const shown = list.filter(r => f === 'todos' || (r.status === 'vigente' && (f === 'deuda' ? bal(r).due > 0 : bal(r).due <= 0)));
    const lim = clientUI.remAll ? shown.length : 30;
    const chipF = (k, l) => h('button', { type: 'button', class: 'chip toggle', id: 'cli-rem-' + k, 'aria-pressed': String(f === k), onclick: () => { clientUI = { ...clientUI, remF: k, remAll: false }; render(); } }, l);
    return h('section', { class: 'card', id: 'cli-compras' }, h('div', { class: 'row between' }, h('h3', null, mesOk ? 'Compras de ' + monthLong(mesOk) : 'Compras'), list.length ? h('span', { class: 'small muted' }, plural(t.vigentes, 'remito', 'remitos') + ' · ' + plural(t.units, 'unidad', 'unidades') + ' · ', money(t.total)) : null),
      list.length ? h('div', { class: 'chips' }, chipF('todos', 'Todos'), chipF('deuda', 'Con deuda'), chipF('pagos', 'Pagados')) : null,
      shown.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable', id: 'cli-remitos' },
        h('thead', null, h('tr', null, h('th', null, 'Remito'), h('th', { class: 'r' }, 'Total'), h('th', null, 'Estado'), h('th', { class: 'r' }, 'Pagado'), h('th', { class: 'r' }, 'Unid.'))),
        h('tbody', null, shown.slice(0, lim).map(r => h('tr', { tabindex: '0', onclick: () => { remitoUI = { mode: 'detalle', id: r.id }; location.hash = '#remitos'; render(); } },
          h('td', { class: 'num small', style: 'white-space:nowrap' }, fmtDate(r.date), h('div', { class: 'muted' }, r.number.replace(/^\D+\s*/, ''))), h('td', { class: 'r', style: 'white-space:nowrap' }, money(r.total)),
          h('td', { style: 'white-space:nowrap' }, payPill(r)), h('td', { class: 'r', style: 'white-space:nowrap' }, r.status === 'anulado' ? '—' : money(bal(r).paid)), h('td', { class: 'r num' }, r.units == null ? '—' : String(r.units))))))) 
        : list.length ? h('p', { class: 'muted small' }, f === 'deuda' ? 'No debe ningún remito.' : 'Todavía no tiene remitos pagados.') : h('p', { class: 'muted small' }, 'Todavía no tiene remitos.'),
      shown.length > lim ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'cli-rem-all', onclick: () => { clientUI = { ...clientUI, remAll: true }; render(); } }, 'Ver los ' + shown.length + ' remitos')) : null);
  }

  /* ---------- Caja ---------- */
  let cajaUI = { tab: 'resumen' };
  let period = { preset: 'mes' };
  let cobroForm = null;
  let movForm = null;

  const today = () => C.isoDate(new Date());
  function periodRange(p) {
    const t = new Date(today() + 'T12:00:00');
    if (p.preset === 'semana') { const dow = (t.getDay() + 6) % 7; const f = new Date(t); f.setDate(t.getDate() - dow); const e = new Date(f); e.setDate(f.getDate() + 6); return [C.isoDate(f), C.isoDate(e)]; }
    if (p.preset === 'mes') return [C.isoDate(new Date(t.getFullYear(), t.getMonth(), 1, 12)), C.isoDate(new Date(t.getFullYear(), t.getMonth() + 1, 0, 12))];
    if (p.preset === 'mes_ant') return [C.isoDate(new Date(t.getFullYear(), t.getMonth() - 1, 1, 12)), C.isoDate(new Date(t.getFullYear(), t.getMonth(), 0, 12))];
    return [p.from || today(), p.to || today()];
  }
  function periodPicker(onChange) {
    const [f, t] = periodRange(period);
    return h('div', { class: 'row', style: 'gap:8px' },
      [['semana', 'Esta semana'], ['mes', 'Este mes'], ['mes_ant', 'Mes anterior'], ['custom', 'Elegir fechas']].map(([k, l]) =>
        h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(period.preset === k), onclick: () => { period = k === 'custom' ? { preset: 'custom', from: f, to: t } : { preset: k }; onChange(); } }, l)),
      period.preset === 'custom' ? [
        h('input', { id: 'per-from', type: 'date', value: f, style: 'width:auto', 'aria-label': 'Desde', onchange: e => { period = { ...period, from: e.target.value }; onChange(); } }),
        h('input', { id: 'per-to', type: 'date', value: t, style: 'width:auto', 'aria-label': 'Hasta', onchange: e => { period = { ...period, to: e.target.value }; onChange(); } })] : null,
      h('span', { class: 'small muted' }, fmtDate(f) + ' al ' + fmtDate(t)));
  }

  const accName = id => { const a = state.accounts.find(x => x.id === id); return a ? a.name : '—'; };
  function accountChips(sel, onPick, idPrefix) {
    return h('div', { class: 'chips', role: 'group', 'aria-label': 'Cuenta' }, state.accounts.map(a =>
      h('button', { type: 'button', id: idPrefix ? idPrefix + '-' + a.id : null, class: 'chip toggle', 'aria-pressed': String(sel === a.id), onclick: () => onPick(a.id) }, a.name)));
  }

  function cajaTabs() {
    const dep = C.has(state, 'deposito');
    const tabs = [['resumen', 'Resumen'], ['cobrar', dep ? 'Cobrar' : 'Registrar venta'], ['movimiento', 'Gasto u otro movimiento'], ['movimientos', 'Movimientos'], dep ? ['deudores', t('receivables')] : null, ['impuestos', 'Impuestos'], ['arqueo', 'Arqueo y cierre']].filter(Boolean);
    return h('div', { class: 'tabs caja-tabs', role: 'tablist' }, tabs.map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', id: 'tab-' + k, 'aria-selected': String(cajaUI.tab === k), onclick: () => { cajaUI = { tab: k }; flash = null; confirming = null; if (k === 'cobrar' && !cobroForm) cobroForm = newCobro(); if (k === 'movimiento' && !movForm) movForm = newMov(); render(); } }, l)));
  }

  function viewCaja() {
    const body = { resumen: cajaResumen, cobrar: cajaCobrar, movimiento: cajaMovimiento, movimientos: cajaMovimientos, deudores: cajaDeudores, impuestos: cajaImpuestos, arqueo: cajaArqueo }[cajaUI.tab] || cajaResumen;
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Caja'), h('h1', null, t('cashflow'))),
        state.closedUntil ? h('span', { class: 'pill pill-warn' }, 'Cerrado hasta el ' + fmtDate(state.closedUntil)) : null),
      cajaTabs(),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      body());
  }

  /* ----- Resumen ----- */
  function cajaResumen() {
    if (locked()) return viewLock('el resumen de caja', true);
    const [f, to] = periodRange(period);
    const b = X.balances(state);
    const s = X.periodSummary(state, f, to);
    const cuts = X.weeklyCuts(state, f, to);
    const row = (label, v, opts = {}) => h('tr', null, h('td', null, label), h('td', { class: 'r' }, opts.neg && v ? h('span', null, '−', money(v)) : money(v)));
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, t('accounts')), h('span', { class: 'small muted' }, 'Hoy')),
        h('div', { class: 'big-total' }, money(b.total)),
        exportBar('caja', () => { const fl = X.accountFlows(state); const sum = k => C.round2(fl.reduce((t2, x) => t2 + (x[k] || 0), 0));
          return { file: 'caja', title: 'Dónde tenés la plata', subtitle: 'hoy',
            cols: [['Cuenta', 'text'], ['Arrancó', 'money'], ['Entró', 'money'], ['Salió', 'money'], ['Hoy', 'money'], ['A acreditar', 'money']],
            rows: fl.map(x => [x.account.name, x.opening, x.in, x.out, x.balance, x.pending || null]),
            total: ['Total', sum('opening'), sum('in'), sum('out'), sum('balance'), sum('pending') || null] }; }),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'res-cuentas' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', { class: 'r' }, 'Arrancó'), h('th', { class: 'r' }, 'Entró'), h('th', { class: 'r' }, 'Salió'), h('th', { class: 'r' }, 'Hoy'), h('th', { class: 'r' }, 'A acreditar'))),
          h('tbody', null, X.accountFlows(state).map(x => h('tr', { tabindex: '0', class: 'clickrow', title: 'Ver movimientos de ' + x.account.name, onclick: () => { cajaUI = { tab: 'movimientos', acc: x.account.id }; render(); }, onkeydown: e => { if (e.key === 'Enter') { cajaUI = { tab: 'movimientos', acc: x.account.id }; render(); } } },
            h('td', null, h('strong', null, x.account.name)), h('td', { class: 'r' }, money(x.opening)), h('td', { class: 'r pos' }, x.in ? money(x.in) : '—'), h('td', { class: 'r neg' }, x.out ? money(x.out) : '—'), h('td', { class: 'r' }, h('strong', null, money(x.balance))), h('td', { class: 'r' }, x.pending ? money(x.pending) : h('span', { class: 'muted' }, '—'))))))),
        h('p', { class: 'small muted' }, 'Tocá una cuenta para ver sus movimientos.')),
      h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, 'Período'), h('button', { type: 'button', id: 'export-xlsx', onclick: exportExcel }, 'Exportar a Excel para el contador')), periodPicker(render),
        h('div', { class: 'stats' }, C.has(state, 'deposito') ? [statMoney('Ventas (remitos)', s.ventas), statMoney('Cobrado', s.cobrado), h('div', { class: 'stat' }, h('span', { class: 'stat-v num' }, s.porcentajeCobrado == null ? '—' : s.porcentajeCobrado + '%'), h('span', { class: 'stat-l' }, 'Cobrado sobre ventas'))] : statMoney('Ventas cobradas', s.cobrado), statMoney('Egresos', s.egresos), statMoney('Retiros de ganancias', s.retiros), statMoney('Neto de caja', s.neto)),
        h('div', { class: 'grid2' },
          h('div', { class: 'stack' }, h('strong', null, 'En qué se fue la plata'), h('table', { class: 'list' }, h('tbody', null,
            Object.entries(X.FAMILIES).map(([k, v]) => row(v.label, s.byFamily[k])),
            row('Retiros de ganancias', s.retiros),
            s.devoluciones ? row('Devoluciones de dinero', s.devoluciones) : null,
            s.comisiones ? row('Comisiones de cobro', s.comisiones) : null))),
          h('div', { class: 'stack' }, Object.keys(s.byRubro || {}).length ? [h('strong', null, 'Compras de mercadería por rubro'), h('table', { class: 'list', id: 'caja-by-rubro' }, h('tbody', null, Object.entries(s.byRubro).sort((a, b) => b[1] - a[1]).map(([k, v]) => row(k, v))))] : null,
            h('strong', null, 'Compras por proveedor'),
            Object.keys(s.bySupplier).length ? h('table', { class: 'list' }, h('tbody', null, Object.entries(s.bySupplier).sort((a, b) => b[1] - a[1]).map(([k, v]) => row(k, v)))) : h('p', { class: 'muted small' }, 'Sin compras en el período.'),
            C.has(state, 'deposito') ? [h('strong', null, 'Resultado de envíos'), h('table', { class: 'list' }, h('tbody', null, row('Envíos cobrados a clientes', s.envios.cobrado), row('Pagado a mensajería', s.envios.pagado),
              h('tr', null, h('td', null, h('strong', null, 'Resultado')), h('td', { class: 'r' }, h('strong', { class: s.envios.resultado < 0 ? 'neg' : '' }, money(s.envios.resultado))))))] : null))),
      h('section', { class: 'card' }, h('h3', null, 'Cortes semanales (lunes a domingo)'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'res-cortes' },
          h('thead', null, h('tr', null, h('th', null, 'Semana'), h('th', { class: 'r' }, 'Cobrado'), h('th', { class: 'r' }, 'Egresos'), h('th', { class: 'r' }, 'Retiros'), h('th', { class: 'r' }, 'Neto'))),
          h('tbody', null, cuts.map(c => h('tr', null, h('td', { class: 'num small' }, fmtDate(c.from) + ' – ' + fmtDate(c.to)), h('td', { class: 'r' }, money(c.cobrado)), h('td', { class: 'r' }, money(c.egresos)), h('td', { class: 'r' }, money(c.retiros)), h('td', { class: 'r' }, money(c.neto)))))))));
  }
  // Planilla para el contador: movimientos, ventas, deudores, saldos y clientes del período.
  async function exportExcel() {
    if (!window.XLSX) { toast('No se pudo cargar el generador de Excel. Recargá la página.'); return; }
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    const [f, to] = periodRange(period);
    const XL = window.XLSX;
    const wb = XL.utils.book_new();
    const add = (name, rows) => XL.utils.book_append_sheet(wb, XL.utils.json_to_sheet(rows.length ? rows : [{ Sin: 'datos' }]), name);
    const mv = (state.movements || []).filter(m => m.date >= f && m.date <= to).sort((a, b) => a.date.localeCompare(b.date));
    add('Movimientos', mv.map(m => ({ Fecha: fmtDate(m.date), Tipo: X.TYPES[m.type] || m.type, Detalle: describe(m), Rubro: m.type === 'egreso' && m.family === 'compra' ? (rubroLabel(m.rubroId) || 'Sin rubro') : '', Cuenta: m.type === 'transferencia' ? accName(m.fromAccountId) + ' → ' + accName(m.toAccountId) : m.accountId ? accName(m.accountId) : '', Importe: signedAmount(m) || m.amount, Comision: m.fee || 0, Acreditado: m.type === 'cobro' ? (m.settled ? 'Sí' : 'No, el ' + fmtDate(m.settleDate)) : '' })));
    const rems = state.remitos.filter(r => r.date >= f && r.date <= to).sort((a, b) => a.date.localeCompare(b.date));
    add('Remitos', rems.map(r => { const b = X.remitoBalance(state, r); return { Fecha: fmtDate(r.date), Numero: r.number, Cliente: clientNameOf(r), Unidades: r.units, Total: r.total, Neto: r.neto, IVA: r.iva, Pagado: b.paid, Falta: b.due, Estado: r.status === 'anulado' ? 'Anulado' : 'Vigente' }; }));
    const d = X.debtors(state, today());
    add('Deudores', d.list.map(x => ({ Cliente: (clientById(x.clientId) || {}).name || '', Debe: x.debt, Remitos: x.remitos, Dias: x.days })));
    const s2 = X.periodSummary(state, f, to);
    add('Resumen', [
      { Concepto: 'Período', Valor: fmtDate(f) + ' al ' + fmtDate(to) }, { Concepto: 'Ventas (remitos vigentes)', Valor: s2.ventas }, { Concepto: 'Cobrado', Valor: s2.cobrado },
      ...Object.entries(X.FAMILIES).map(([k, v]) => ({ Concepto: v.label, Valor: s2.byFamily[k] })),
      ...Object.entries(s2.byRubro || {}).map(([k, v]) => ({ Concepto: 'Compra de mercadería · ' + k, Valor: v })),
      { Concepto: 'Retiros de socios', Valor: s2.retiros }, { Concepto: 'Aportes de socios', Valor: s2.aportes }, { Concepto: 'Comisiones', Valor: s2.comisiones }, { Concepto: 'Neto de caja', Valor: s2.neto },
      ...X.balances(state).list.map(x => ({ Concepto: 'Saldo hoy: ' + x.account.name, Valor: x.balance }))]);
    add('Clientes', state.clients.map(c => ({ Nombre: c.name, Codigos: c.codes.join(' / '), Telefono: c.phone, Email: c.email, Direccion: c.address, Zona: c.locality })));
    const out = XL.write(wb, { bookType: 'xlsx', type: 'array' });
    try { await downloads.save({ filename: 'cadelo-' + (C.normalizeText(state.business.name).replace(/ /g, '-') || 'negocio') + '-' + f + '-a-' + to + '.xlsx', data: new Blob([out]) }); toast('Excel descargado'); }
    catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar el Excel.'); }
  }

  function statMoney(label, v) { return h('div', { class: 'stat' }, h('span', { class: 'stat-v' }, money(v)), h('span', { class: 'stat-l' }, label)); }

  /* ----- Cobrar ----- */
  function newCobro(clientId) { return { clientId: clientId || null, date: today(), accountId: null, amount: '', hasShipping: false, shipping: '', pending: false, settleDate: '', fee: '', notes: '' }; }

  // Cadelo Caja sola: no hay remitos; cada cobro es una venta, con cliente opcional.
  function cajaVenta() {
    const f = cobroForm || (cobroForm = newCobro());
    const cli = f.clientId ? clientById(f.clientId) : null;
    const submit = () => {
      const r = X.registerCobro(state, { asSale: true, date: f.date, clientId: f.clientId, accountId: f.accountId, amount: f.amount, pending: f.pending, settleDate: f.settleDate, fee: f.fee, notes: f.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; cobroForm = newCobro(); state = r.movement.clientId ? K.touchRecent(r.state, r.movement.clientId) : r.state; save(); render(); scrollTop();
      toast('Venta registrada: ' + C.formatMoney(r.movement.amount));
    };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, 'Venta'),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Cliente ', h('span', { class: 'hint' }, '(opcional)')),
          cli ? h('div', { class: 'row' }, h('strong', null, cli.name), h('button', { type: 'button', onclick: () => { f.clientId = null; render(); } }, 'Quitar'))
            : clientPicker({ id: 'cob-client', placeholder: 'Escribí el nombre, o dejalo vacío', allowCreate: false, onPick: c => { f.clientId = c.id; render(); focusLater('cob-amount'); } })),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'cob-amount' }, 'Importe que cobraste', h('input', { id: 'cob-amount', type: 'text', inputmode: 'decimal', class: 'money', value: f.amount, placeholder: '$ 0', oninput: e => { f.amount = e.target.value; } })),
          h('label', { class: 'field', for: 'cob-date' }, 'Fecha', h('input', { id: 'cob-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿A qué cuenta entró?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'cob-acc')),
        h('div', { class: 'stack', style: 'gap:6px' },
          h('button', { type: 'button', class: 'chip toggle', id: 'cob-pending', 'aria-pressed': String(f.pending), onclick: () => { f.pending = !f.pending; render(); } }, 'Se acredita después (tarjeta, Mercado Pago a plazo)'),
          f.pending ? h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'cob-settle' }, 'Fecha en que se acredita', h('input', { id: 'cob-settle', type: 'date', value: f.settleDate, onchange: e => { f.settleDate = e.target.value; } })),
            h('label', { class: 'field', for: 'cob-fee' }, 'Comisión o retención', h('span', { class: 'hint' }, 'Lo que te descuentan'), h('input', { id: 'cob-fee', type: 'text', inputmode: 'decimal', class: 'money', value: f.fee, oninput: e => { f.fee = e.target.value; } }))) : null),
        h('label', { class: 'field', for: 'cob-notes' }, 'Qué vendiste', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cob-notes', type: 'text', value: f.notes, oninput: e => { f.notes = e.target.value; } })),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cob-save', onclick: submit }, 'Registrar venta'))));
  }

  function cajaCobrar() {
    if (!C.has(state, 'deposito')) return cajaVenta();
    const f = cobroForm || (cobroForm = newCobro());
    const cli = f.clientId ? clientById(f.clientId) : null;
    const ca = cli ? X.clientAccount(state, cli.id) : null;
    const unpaid = cli ? X.unpaidRemitos(state, cli.id) : [];
    const total = C.parseMoney(f.amount) || 0;
    const ship = f.hasShipping ? (C.parseMoney(f.shipping) || 0) : 0;
    const inside = f.hasShipping && f.shipInside;
    const preview = cli ? X.autoAllocate(state, cli.id, Math.max(inside ? total : total - ship, 0)) : null;
    if (cajaUI.after) return cobroAfter();
    const submit = () => {
      const r = X.registerCobro(state, { date: f.date, clientId: f.clientId, accountId: f.accountId, amount: f.amount, shipping: f.hasShipping ? f.shipping : 0, shippingInside: !!inside, pending: f.pending, settleDate: f.settleDate, fee: f.fee, notes: f.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; const mv = r.movement; cobroForm = newCobro(); state = K.touchRecent(r.state, mv.clientId); save();
      // La gestión sigue: con envío, se arma el envío; sin envío, se pregunta cómo lo entrega.
      const hasPending = D.unshippedRemitos(state, mv.clientId).length > 0;
      cajaUI = { tab: 'cobrar', after: hasPending ? { clientId: mv.clientId, withShipping: f.hasShipping, shipAmount: mv.shipping || 0, method: null, charge: f.hasShipping ? 'incluido' : null, date: today() } : null };
      render(); scrollTop();
      toast('Cobro registrado: ' + C.formatMoney(mv.amount) + (mv.toCredit ? ' (' + C.formatMoney(mv.toCredit) + ' quedan a favor)' : ''));
    };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, 'Cliente'),
        cli ? h('div', { class: 'row between' }, h('div', null, h('strong', null, cli.name),
                h('div', { class: 'small' }, 'Debe ', money(ca.debt))),
              h('button', { type: 'button', onclick: () => { f.clientId = null; render(); focusLater('cob-client'); } }, 'Cambiar'))
          : clientPicker({ id: 'cob-client', placeholder: 'Escribí el nombre del cliente', allowCreate: false, onPick: c => { f.clientId = c.id; render(); focusLater('cob-amount'); } }),
        cli && unpaid.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Remito'), h('th', null, 'Fecha'), h('th', { class: 'r' }, 'Falta'), h('th', { class: 'r' }, 'Con este pago'))),
          h('tbody', null, unpaid.map(u => { const al = preview.allocations.find(a => a.remitoId === u.remito.id);
            return h('tr', null, h('td', { class: 'num small' }, u.remito.number), h('td', { class: 'num small' }, fmtDate(u.remito.date)), h('td', { class: 'r' }, money(u.due)),
              h('td', { class: 'r' }, al ? h('span', { class: 'pill ' + (al.amount >= u.due ? 'pill-ok' : 'pill-warn') }, al.amount >= u.due ? 'Queda pago' : 'Paga ' + C.formatMoney(al.amount)) : h('span', { class: 'muted small' }, '—'))); })))) : null,
        cli && !unpaid.length ? h('p', { class: 'muted small' }, 'No tiene remitos pendientes: lo que pague queda como ' + t('credit').toLowerCase() + ' (por ejemplo, una seña).') : null,
        cli && ca.credit && unpaid.length ? h('div', { class: 'msg info row between' }, h('span', null, 'Tiene ', money(ca.credit), ' a favor.'), h('button', { type: 'button', id: 'apply-credit', onclick: () => { const r = X.applyCredit(state, { date: f.date, clientId: cli.id }); if (apply(r)) toast('Saldo a favor aplicado a sus remitos'); } }, 'Usarlo para pagar sus remitos')) : null),
      cli ? h('section', { class: 'card' }, h('h3', null, 'Pago'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'cob-amount' }, 'Importe que pagó', h('input', { id: 'cob-amount', type: 'text', inputmode: 'decimal', class: 'money', value: f.amount, placeholder: '$ 0', oninput: e => { f.amount = e.target.value; }, onchange: () => render() })),
          h('label', { class: 'field', for: 'cob-date' }, 'Fecha', h('input', { id: 'cob-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿A qué cuenta entró?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'cob-acc')),
        true ? h('div', { class: 'stack', style: 'gap:6px' },
          h('button', { type: 'button', class: 'chip toggle', id: 'cob-ship-toggle', 'aria-pressed': String(f.hasShipping), onclick: () => { f.hasShipping = !f.hasShipping; render(); if (f.hasShipping) focusLater('cob-ship'); } }, 'Incluye envío'),
          f.hasShipping ? h('div', { class: 'chips' },
            h('button', { type: 'button', id: 'cob-ship-aparte', class: 'chip toggle', 'aria-pressed': String(!f.shipInside), onclick: () => { f.shipInside = false; render(); } }, 'El envío va aparte del remito'),
            h('button', { type: 'button', id: 'cob-ship-dentro', class: 'chip toggle', 'aria-pressed': String(!!f.shipInside), onclick: () => { f.shipInside = true; render(); } }, 'El envío ya está dentro del remito')) : null,
          f.hasShipping ? h('label', { class: 'field', for: 'cob-ship', style: 'max-width:260px' }, 'Cuánto es del envío', h('input', { id: 'cob-ship', type: 'text', inputmode: 'decimal', class: 'money', value: f.shipping, placeholder: '$ 0', oninput: e => { f.shipping = e.target.value; }, onchange: () => render() })) : null) : null,
        h('div', { class: 'stack', style: 'gap:6px' },
          h('button', { type: 'button', class: 'chip toggle', id: 'cob-pending', 'aria-pressed': String(f.pending), onclick: () => { f.pending = !f.pending; render(); } }, 'Se acredita después (tarjeta, Mercado Pago a plazo)'),
          f.pending ? h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'cob-settle' }, 'Fecha en que se acredita', h('input', { id: 'cob-settle', type: 'date', value: f.settleDate, onchange: e => { f.settleDate = e.target.value; } })),
            h('label', { class: 'field', for: 'cob-fee' }, 'Comisión o retención', h('span', { class: 'hint' }, 'Lo que te descuentan'), h('input', { id: 'cob-fee', type: 'text', inputmode: 'decimal', class: 'money', value: f.fee, oninput: e => { f.fee = e.target.value; } }))) : null),
        h('label', { class: 'field', for: 'cob-notes' }, 'Nota', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cob-notes', type: 'text', value: f.notes, oninput: e => { f.notes = e.target.value; } })),
        total > 0 ? h('div', { class: 'msg info' }, 'De lo que pagó, ', h('strong', null, C.formatMoney(Math.max(inside ? total : total - ship, 0) - preview.leftover)), ' van a sus remitos',
          ship ? (inside ? ' (de eso, ' + C.formatMoney(ship) + ' son del envío, que ya estaba en el remito)' : ' y ' + C.formatMoney(ship) + ' son lo que pagó por el envío') : '',
          preview.leftover > 0 ? [', y ', h('strong', null, C.formatMoney(preview.leftover)), ' quedan a favor del cliente'] : '', f.pending ? '. La plata entra a la cuenta cuando se acredite.' : '.') : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cob-save', onclick: submit }, 'Registrar cobro'))) : null);
  }

  // Después del cobro: se termina la gestión en el momento.
  function cobroAfter() {
    const a = cajaUI.after;
    const cli = clientById(a.clientId);
    const pend = D.unshippedRemitos(state, a.clientId);
    const methods = [...(state.shipping || []).map(x => x.name).filter(n => !/retiro/i.test(n))];
    if (!methods.length) methods.push('Moto', 'Correo Argentino');
    const goDeposit = sh => { state = { ...state, pendingFlow: { shipmentId: sh.id } }; save(); cajaUI = { tab: 'cobrar' }; depUI = { shipId: sh.id }; location.hash = '#deposito'; render(); scrollTop(); };
    if (a.withShipping) {
      return h('section', { class: 'card' }, h('span', { class: 'eyebrow' }, 'Cobro registrado · seguimos con el envío'), h('h3', null, 'Envío de ' + (cli ? cli.name : '')),
        h('p', { class: 'small muted' }, plural(pend.length, 'pedido', 'pedidos') + ' para enviar: ' + pend.map(r => r.number).join(', ') + '.'),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '1. ¿Por dónde sale?'),
          h('div', { class: 'chips' }, methods.map(m => h('button', { type: 'button', id: 'af-m-' + C.normalizeText(m).replace(/ /g, '-'), class: 'chip toggle', 'aria-pressed': String(a.method === m), onclick: () => { a.method = m; render(); } }, m)))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '2. ¿El envío está pago?'),
          h('div', { class: 'chips' }, [['incluido', 'Sí, lo pagó con la transferencia'], ['destino', 'Se cobra en destino'], ['bonificado', 'Bonificado (lo pagamos nosotros)']].map(([k, l]) => h('button', { type: 'button', id: 'af-c-' + k, class: 'chip toggle', 'aria-pressed': String(a.charge === k), onclick: () => { a.charge = k; render(); } }, l)))),
        h('label', { class: 'field', for: 'af-date', style: 'max-width:240px' }, '3. Fecha de entrega', h('input', { id: 'af-date', type: 'date', value: a.date, onchange: e => { a.date = e.target.value; } })),
        h('p', { class: 'small muted' }, 'Dirección, zona y horarios se toman de la ficha del cliente' + (cli && !cli.address ? ' (todavía no tiene dirección cargada: la podés completar después)' : '') + '.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'af-go', onclick: () => {
          const r = D.shipmentFromCobro(state, { clientId: a.clientId, method: a.method, shipCharge: a.charge, shipAmount: a.charge === 'destino' ? (a.shipAmount || 0) : a.shipAmount, deliveryDate: a.date });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; state = r.state; save(); goDeposit(r.shipment);
        } }, 'Continuar con depósito →')),
        h('div', { class: 'stack', id: 'af-exit', style: 'gap:6px;border-top:1px solid var(--line, #ddd);padding-top:12px' }, h('span', { class: 'small muted' }, '¿No lo mandás ahora? El cobro ya quedó registrado.'),
          h('div', { class: 'row' },
            h('button', { type: 'button', id: 'af-ship-later', onclick: () => { cajaUI = { tab: 'cobrar' }; flash = null; render(); toast('Cobro registrado. ' + (pend.length === 1 ? 'El pedido queda' : 'Los pedidos quedan') + ' en Depósito sin enviar: armás el envío cuando quieras.'); } }, 'Armar el envío después'),
            h('button', { type: 'button', id: 'af-ship-now', onclick: () => { const r = D.deliverNow(state, { clientId: a.clientId, date: today() }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; cajaUI = { tab: 'cobrar' }; set(r.state); toast('Entregado. Gestión terminada.'); } }, 'Se lo lleva ahora'))));
    }
    return h('section', { class: 'card' }, h('span', { class: 'eyebrow' }, 'Cobro registrado'), h('h3', null, '¿Cómo lo entrega?'),
      h('p', { class: 'small muted' }, plural(pend.length, 'pedido', 'pedidos') + ' de ' + (cli ? cli.name : '') + ' sin entregar: ' + pend.map(r => r.number).join(', ') + '.'),
      h('div', { class: 'choice-grid' },
        h('button', { type: 'button', class: 'choice', id: 'af-now', onclick: () => { const r = D.deliverNow(state, { clientId: a.clientId, date: today() }); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } flash = null; cajaUI = { tab: 'cobrar' }; set(r.state); toast('Entregado. Gestión terminada.'); } }, h('strong', null, 'Se lo lleva ahora'), h('span', null, 'Queda entregado en el momento.')),
        h('button', { type: 'button', class: 'choice', id: 'af-keep', onclick: () => { cajaUI = { tab: 'cobrar' }; render(); toast('Queda guardado en el depósito. Gestión terminada.'); } }, h('strong', null, 'Queda guardado'), h('span', null, 'Pasa a pendientes de entrega, con aviso de días.')),
        h('button', { type: 'button', class: 'choice', id: 'af-later', onclick: () => { cajaUI = { tab: 'cobrar', after: { ...a, withShipping: true, charge: 'sin_cargo' } }; render(); } }, h('strong', null, 'Se envía'), h('span', null, 'Armamos el envío ahora.'))));
  }

  /* ----- Gasto u otro movimiento ----- */
  function newMov() { return { kind: 'pago', family: 'variables', detail: '', supplierId: null, personId: null, payeeId: null, salaryKind: 'sueldo', salaryMonth: null, partnerId: null, accountId: null, toAccountId: null, amount: '', date: today(), notes: '' }; }

  // Sueldos: se elige la persona y trae lo que falta pagar del mes (sueldo menos adelantos y pagos).
  function choosePayee(f, id) {
    f.payeeId = id; f.personId = null;
    if (!f.salaryKind) f.salaryKind = 'sueldo';
    f.salaryMonth = W.suggestedMonth(state, id, f.date || today());
    fillSalary(f);
  }
  function fillSalary(f) {
    f.amount = '';
    if (f.salaryKind !== 'sueldo' || !f.payeeId) return;
    const st = W.monthStatus(state, f.salaryMonth).find(x => x.id === f.payeeId);
    if (st && st.due > 0) f.amount = C.formatMoney(st.due).replace('$ ', '');
  }
  function salaryPicker(f) {
    const all = W.payees(state);
    if (!all.length) return h('p', { class: 'muted small' }, 'Cargá las personas que trabajan en Configuración.');
    const ym = (f.date || today()).slice(0, 7);
    const st = W.monthStatus(state, ym);
    const prevPend = W.monthStatus(state, W.addMonths(ym, -1)).filter(x => x.pending);
    const p = f.payeeId ? W.payee(state, f.payeeId) : null;
    const cur = p ? W.monthStatus(state, f.salaryMonth).find(x => x.id === p.id) : null;
    const months = [W.addMonths(ym, -1), ym];
    return h('div', { class: 'stack', style: 'gap:8px' },
      h('span', { style: 'font-weight:600' }, '¿A quién le pagás?'),
      h('div', { class: 'chips' }, all.map(x => { const s1 = st.find(y => y.id === x.id); return h('button', { type: 'button', id: 'pay-to-' + x.id, class: 'chip toggle', 'aria-pressed': String(f.payeeId === x.id), onclick: () => { choosePayee(f, x.id); render(); focusLater('mov-amount'); } }, (s1 && !s1.pending && s1.salary ? '✓ ' : '') + x.name + (x.socio ? ' (socio)' : '')); })),
      p ? h('div', { class: 'chips' }, Object.entries(W.KINDS).map(([k, l]) => h('button', { type: 'button', id: 'sk-' + k, class: 'chip toggle', 'aria-pressed': String(f.salaryKind === k), onclick: () => { f.salaryKind = k; f.salaryMonth = k === 'adelanto' ? ym : W.suggestedMonth(state, p.id, f.date || today()); fillSalary(f); render(); focusLater('mov-amount'); } }, k === 'sueldo' ? 'Pago sueldo' : 'Adelanto de sueldo'))) : null,
      p && f.salaryKind === 'sueldo' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { class: 'small', style: 'font-weight:600' }, '¿De qué mes es el sueldo?'),
        h('div', { class: 'chips' }, months.map(m => h('button', { type: 'button', id: 'sm-' + m, class: 'chip toggle', 'aria-pressed': String(f.salaryMonth === m), onclick: () => { f.salaryMonth = m; fillSalary(f); render(); } }, W.monthName(m))))) : null,
      p && f.salaryKind === 'sueldo' ? h('p', { class: 'small', id: 'salary-hint' }, cur && cur.salary ? ['Sueldo de ' + W.monthName(f.salaryMonth) + ': ', money(cur.salary), cur.advances ? [' · adelantos ', money(-cur.advances)] : null, cur.paid ? [' · ya pagado ', money(-cur.paid)] : null, ' · ', h('strong', null, cur.due ? 'falta pagar ' + C.formatMoney(cur.due) + '. Ya está cargado en el importe; si pagás otro importe, corregilo.' : 'ya está pagado entero.')]
        : 'No tiene sueldo cargado para ' + W.monthName(f.salaryMonth) + '. Lo podés cargar en Configuración → Sueldos; por ahora escribí el importe.') : null,
      p && f.salaryKind === 'adelanto' ? h('p', { class: 'small muted' }, 'El adelanto se descuenta solo del sueldo de ' + W.monthName(ym) + '.') : null,
      !p && (prevPend.length || st.some(x => x.pending)) ? h('p', { class: 'small muted', id: 'salary-pending' }, [prevPend.length ? 'Falta pagar de ' + W.monthName(W.addMonths(ym, -1)) + ': ' + prevPend.map(x => x.name + ' (' + C.formatMoney(x.due) + ')').join(', ') + '. ' : '', st.some(x => x.pending) ? 'De ' + W.monthName(ym) + ': ' + st.filter(x => x.pending).map(x => x.name + ' (' + C.formatMoney(x.due) + ')').join(', ') + '.' : ''].join('')) : null);
  }

  function cajaMovimiento() {
    const f = movForm || (movForm = newMov());
    const kinds = [['proveedor', 'Pago a proveedor'], ['compra', 'Compra de mercadería'], ['pago', 'Pago de gastos'], ['retiro', t('ownerDraw')], ['aporte', 'Aporte de socio'], ['transferencia', t('transfer')]];
    const submit = () => {
      let r;
      if (f.kind === 'proveedor') r = PV.registerPayment(state, { date: f.date, supplierId: f.supplierId, accountId: f.accountId, amount: f.amount, notes: f.notes });
      else if (f.kind === 'compra' && f.supplierId && supplierById(f.supplierId) && C.normalizeText(supplierById(f.supplierId).name) === C.normalizeText(f.detail)) {
        r = X.registerEgreso(state, { date: f.date, family: 'compra', detail: f.detail, accountId: f.accountId, amount: f.amount, notes: f.notes, rubroId: f.rubroId, requireRubro: true });
        if (r.ok) { const mv = { ...r.movement, supplierId: f.supplierId, onAccount: false }; r = { ...r, state: { ...r.state, movements: r.state.movements.map(m => m.id === mv.id ? mv : m) } }; }
      }
      else if (f.kind === 'pago' && f.family === 'sueldos' && f.payeeId) r = W.registerPayment(state, { date: f.date, payeeId: f.payeeId, kind: f.salaryKind, month: f.salaryMonth, accountId: f.accountId, amount: f.amount, notes: f.notes });
      else if (f.kind === 'compra' || f.kind === 'pago') { const socT = f.family === 'impuestos' && f.taxSocio && state.partners.length > 1 ? state.partners.find(x => x.id === f.taxSocio) : null; r = X.registerEgreso(state, { date: f.date, family: f.kind === 'compra' ? 'compra' : f.family, detail: socT ? f.detail + ' · ' + socT.name : f.detail, accountId: f.accountId, amount: f.amount, personId: f.personId, notes: f.notes, rubroId: f.kind === 'compra' ? f.rubroId : null, requireRubro: f.kind === 'compra' }); }
      else if (f.kind === 'retiro' || f.kind === 'aporte') r = X.registerPartner(state, { type: f.kind, date: f.date, partnerId: f.partnerId, accountId: f.accountId, amount: f.amount, notes: f.notes });
      else r = X.registerTransfer(state, { date: f.date, fromAccountId: f.accountId, toAccountId: f.toAccountId, amount: f.amount, notes: f.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; movForm = { ...newMov(), kind: f.kind, family: f.family, accountId: f.accountId, date: f.date, supplierId: f.kind === 'proveedor' ? f.supplierId : null }; set(r.state); toast(f.kind === 'proveedor' ? 'Pago registrado' : 'Movimiento registrado'); focusLater('mov-amount');
    };
    const pick = (list, sel, onPick, emptyMsg) => list.length ? h('div', { class: 'chips' }, list.map(x => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(sel === x.id), onclick: () => onPick(x) }, x.name))) : h('p', { class: 'muted small' }, emptyMsg);
    return h('section', { class: 'card' },
      h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿Qué querés registrar?'),
        h('div', { class: 'chips' }, kinds.map(([k, l]) => h('button', { type: 'button', id: 'mk-' + k, class: 'chip toggle', 'aria-pressed': String(f.kind === k), onclick: () => { f.kind = k; f.detail = ''; f.supplierId = null; f.payeeId = null; render(); } }, l)))),
      f.kind === 'proveedor' ? (() => { const sp = f.supplierId ? supplierById(f.supplierId) : null;
        if (!sp) return h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Proveedor'), supplierPicker('mov-supplier', x => { f.supplierId = x.id; render(); focusLater('mov-amount'); }));
        const a = PV.supplierAccount(state, sp.id, today()); const un = PV.unpaidBills(state, sp.id);
        return h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Proveedor'),
          h('div', { class: 'row between' }, h('div', null, h('strong', null, sp.name), h('div', { class: 'small' }, sp.ctaCte ? ['Le debés ', money(a.debt), a.overdue ? [' · vencido ', money(a.overdue)] : null, a.credit ? [' · a tu favor ', money(a.credit)] : null] : 'Le pagás al contado', sp.alias ? ' · Alias: ' + sp.alias : '')),
            h('button', { type: 'button', onclick: () => { f.supplierId = null; render(); focusLater('mov-supplier'); } }, 'Cambiar')),
          un.length ? h('div', { class: 'chips' }, un.slice(0, 6).map(u => h('button', { type: 'button', class: 'chip', onclick: () => { f.amount = C.formatMoney(u.due).replace('$ ', ''); render(); focusLater('mov-amount'); } }, (u.bill.number || 'Factura') + ' · vence ' + fmtDate(u.bill.dueDate) + ' · ' + C.formatMoney(u.due)))) : null,
          un.length ? h('p', { class: 'small muted' }, 'Tocá una factura para cargar su importe. El pago se aplica solo a la que vence primero.') : null); })() : null,
      f.kind === 'compra' && C.has(state, 'stock') ? h('div', { class: 'msg info row between' }, h('span', null, 'Para que la compra sume al stock, cargala artículo por artículo en Stock → Compras.'), h('button', { type: 'button', id: 'go-compras', onclick: () => { stockUI = { tab: 'compras', mode: 'list', sub: 'nueva', cp: newPurchaseDraft() }; location.hash = '#stock'; render(); } }, 'Ir a Compras')) : null,
      f.kind === 'compra' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Proveedor o marca'),
        pick(state.suppliers, f.supplierId, x => { f.detail = x.name; f.supplierId = x.id; render(); }, 'Todavía no cargaste proveedores. Escribilo abajo.'),
        h('input', { id: 'mov-detail', type: 'text', value: f.detail, placeholder: 'Proveedor', 'aria-label': 'Proveedor', oninput: e => { f.detail = e.target.value; } })) : null,
      f.kind === 'compra' ? (() => { const rs = state.rubros || [];
        const addNew = () => { const r = S.addRubro(state, f.newRubro); if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; } f.rubroId = r.rubro.id; f.newRubro = ''; flash = null; if (r.existed) render(); else set(r.state); };
        return h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿De qué rubro?'),
          rs.length ? h('div', { class: 'chips' }, rs.map(x => h('button', { type: 'button', id: 'mov-rub-' + x.id, class: 'chip toggle', 'aria-pressed': String(f.rubroId === x.id), onclick: () => { f.rubroId = x.id; render(); } }, x.name))) : h('p', { class: 'muted small' }, 'Todavía no hay rubros. Escribí uno abajo.'),
          h('div', { class: 'row' }, h('input', { id: 'mov-rub-new', type: 'text', value: f.newRubro || '', placeholder: 'Rubro nuevo', 'aria-label': 'Rubro nuevo', style: 'flex:1;min-width:0', oninput: e => { f.newRubro = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addNew(); } } }),
            h('button', { type: 'button', id: 'mov-rub-add', onclick: addNew }, 'Agregar')),
          h('p', { class: 'small muted' }, 'Son los mismos rubros de Stock.')); })() : null,
      f.kind === 'pago' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Tipo de gasto'),
        h('div', { class: 'chips' }, Object.entries(X.FAMILIES).filter(([k]) => k !== 'compra').map(([k, v]) => h('button', { type: 'button', id: 'fam-' + k, class: 'chip toggle', 'aria-pressed': String(f.family === k), onclick: () => { f.family = k; render(); } }, v.label))),
        f.family === 'fijos' && (state.fixedCosts || []).length ? (() => { const st = X.fixedCostsStatus(state, (f.date || today()).slice(0, 7)); const falta = st.filter(x => x.pending);
          return h('div', { class: 'stack', style: 'gap:6px' }, h('div', { class: 'chips' }, st.map(x => h('button', { type: 'button', id: 'gf-pay-' + x.id, class: 'chip toggle', 'aria-pressed': String(f.detail === x.name), onclick: () => { f.detail = x.name; if (x.amount != null) f.amount = C.formatMoney(x.amount).replace('$ ', ''); render(); focusLater('mov-amount'); } }, (x.pending ? '' : '✓ ') + x.name))),
            falta.length ? h('p', { class: 'small muted' }, 'Falta pagar este mes: ' + falta.map(x => x.name + (x.amount ? ' (' + C.formatMoney(x.amount) + ')' : '')).join(', ') + '.') : h('p', { class: 'small muted' }, 'Ya pagaste todos los gastos fijos de este mes.')); })() : null,
        f.family === 'sueldos' ? salaryPicker(f) : null,
        f.family === 'envios' && state.shipping.length ? pick(state.shipping, null, x => { f.detail = x.name; render(); }, '') : null,
        f.family === 'impuestos' ? h('div', { class: 'chips' }, [...F.taxOptions(state), 'SIRCREB (retención del banco)'].map(x => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(f.detail === x), onclick: () => { f.detail = x; autoTax(f); render(); } }, x))) : null,
        f.family === 'impuestos' && (f.detail === 'Monotributo' || f.detail === 'Ingresos Brutos') && state.partners.length > 1 ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿De qué socio?'),
          h('div', { class: 'chips' }, state.partners.map(x => h('button', { type: 'button', id: 'tax-soc-' + x.id, class: 'chip toggle', 'aria-pressed': String(f.taxSocio === x.id), onclick: () => { f.taxSocio = x.id; autoTax(f); render(); } }, x.name)))) : null,
        f.taxHint ? h('p', { class: 'small' }, f.taxHint) : null,
        f.family === 'impuestos' && f.detail && f.detail.startsWith('SIRCREB') ? h('p', { class: 'small muted' }, 'El SIRCREB no es un gasto: es un pago a cuenta del Ingresos Brutos del titular de la cuenta.') : null,
        f.family === 'sueldos' && f.payeeId ? null : h('label', { class: 'field', for: 'mov-detail' }, 'Detalle', h('input', { id: 'mov-detail', type: 'text', value: f.detail, placeholder: { fijos: 'Alquiler, luz, internet…', variables: 'Taxi, papelería, comida…', sueldos: 'Sueldo, adelanto…', envios: 'Moto, correo…', impuestos: 'Monotributo, IIBB…' }[f.family], oninput: e => { f.detail = e.target.value; } }))) : null,
      (f.kind === 'retiro' || f.kind === 'aporte') ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Socio'), pick(state.partners, f.partnerId, x => { f.partnerId = x.id; render(); }, 'Cargá los socios en Configuración → Quiénes trabajan.')) : null,
      f.kind === 'retiro' ? h('div', { class: 'msg info', id: 'retiro-hint' }, h('span', null, 'Es plata de las ganancias, no el sueldo: escribí cuánto sacó. ', h('span', { class: 'muted' }, '(Nombre técnico: distribución de utilidades o retiro a cuenta de utilidades.)')),
        f.partnerId && W.salaryFor(W.payee(state, f.partnerId), (f.date || today()).slice(0, 7)) ? h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { type: 'button', id: 'retiro-to-sueldo', onclick: () => { const id = f.partnerId; f.kind = 'pago'; f.family = 'sueldos'; f.partnerId = null; choosePayee(f, id); render(); } }, 'Es su sueldo: Pago sueldo')) : null) : null,
      h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, f.kind === 'transferencia' ? 'Sale de' : f.kind === 'aporte' ? '¿A qué cuenta entra?' : '¿De qué cuenta sale?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'mov-acc')),
      f.kind === 'transferencia' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Entra a'), accountChips(f.toAccountId, id => { f.toAccountId = id; render(); }, 'mov-to')) : null,
      h('div', { class: 'grid2' },
        h('label', { class: 'field', for: 'mov-amount' }, 'Importe', h('input', { id: 'mov-amount', type: 'text', inputmode: 'decimal', class: 'money', value: f.amount, placeholder: '$ 0', oninput: e => { f.amount = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } })),
        h('label', { class: 'field', for: 'mov-date' }, 'Fecha', h('input', { id: 'mov-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
      h('label', { class: 'field', for: 'mov-notes' }, 'Nota', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'mov-notes', type: 'text', value: f.notes, oninput: e => { f.notes = e.target.value; } })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'mov-save', onclick: submit }, 'Registrar')));
  }

  // Al elegir Monotributo o Ingresos Brutos, el importe sale solo de la categoría y la provincia del socio.
  function autoTax(f) {
    f.taxHint = null;
    if (f.detail !== 'Monotributo' && f.detail !== 'Ingresos Brutos') return;
    const soc = state.partners.length === 1 ? state.partners[0] : state.partners.find(x => x.id === f.taxSocio);
    if (!soc) { f.taxHint = 'Elegí el socio y el importe se completa solo.'; return; }
    const d = f.date || today();
    let v = null, why = '';
    if (f.detail === 'Monotributo') {
      v = F.pagoMensualMonotributo(soc, d, state);
      why = soc.regimenIIBB === 'unificado' ? 'Cuota de la categoría ' + soc.categoria + ' + Ingresos Brutos unificado' : 'Cuota de la categoría ' + soc.categoria;
      if (v == null) { f.taxHint = soc.categoria ? 'Falta el Ingresos Brutos de la provincia: cargalo en Configuración y se completa solo.' : 'Cargá la categoría de ' + soc.name + ' en Configuración y el importe se completa solo.'; return; }
    } else {
      v = F.cuotaIIBB(soc, d, state);
      why = 'Ingresos Brutos de la categoría ' + soc.categoria;
      if (soc.regimenIIBB === 'unificado') { f.taxHint = 'Con el monotributo unificado, Ingresos Brutos se paga junto con el monotributo: elegí «Monotributo».'; return; }
      if (v == null) { f.taxHint = soc.regimenIIBB === 'local' || soc.regimenIIBB === 'convenio' ? 'Ingresos Brutos por porcentaje: depende de lo que vendiste, escribí el importe de la boleta.' : 'Escribí el importe de la boleta.'; return; }
    }
    f.amount = C.formatMoney(v).replace('$ ', '');
    f.taxHint = why + ' de ' + soc.name + ': ' + C.formatMoney(v) + '. Ya está cargado en el importe.';
  }

  /* ----- Movimientos ----- */
  function rubroLabel(id) { const r = (state.rubros || []).find(x => x.id === id); return r ? r.name : ''; }
  function describe(mv) {
    const cl = mv.clientId ? clientById(mv.clientId) : null;
    switch (mv.type) {
      case 'cobro': return 'Cobro · ' + (cl ? cl.name : '') + (mv.shipping ? ' (incluye envío ' + C.formatMoney(mv.shipping) + ')' : '') + (mv.toCredit ? ' · ' + C.formatMoney(mv.toCredit) + ' a favor' : '') + (!mv.settled ? ' · se acredita el ' + fmtDate(mv.settleDate) : '');
      case 'egreso': return X.FAMILIES[mv.family].label + (mv.rubroId && rubroLabel(mv.rubroId) ? ' · ' + rubroLabel(mv.rubroId) : '') + ' · ' + mv.detail;
      case 'retiro': case 'aporte': { const p = (state.partners || []).find(x => x.id === mv.partnerId); return X.TYPES[mv.type] + ' · ' + (p ? p.name : (mv.notes || '')); }
      case 'transferencia': return 'De ' + accName(mv.fromAccountId) + ' a ' + accName(mv.toAccountId);
      case 'credito': return 'Saldo a favor · ' + (cl ? cl.name : '') + ' · ' + (mv.notes || '');
      case 'aplicacion': return 'Uso de saldo a favor · ' + (cl ? cl.name : '');
      case 'vencimiento': return 'Saldo a favor vencido, dado de baja · ' + (cl ? cl.name : '');
      case 'devolucion': return 'Devolución de dinero · ' + (cl ? cl.name : '');
      case 'ajuste': return mv.notes || 'Ajuste de arqueo';
      default: return mv.type;
    }
  }
  function signedAmount(mv) {
    if (mv.type === 'cobro' || mv.type === 'aporte') return mv.amount;
    if (mv.type === 'ajuste') return mv.amount;
    if (mv.type === 'transferencia' || mv.type === 'credito' || mv.type === 'aplicacion' || mv.type === 'vencimiento') return 0;
    return -mv.amount;
  }

  // Movimientos: arriba «Para atender» y cómo vino el período; la lista se abre al buscar, filtrar o tocar «Ver».
  // Los usos de saldo a favor no mueven plata: van aparte.
  const MV_OPEN = [['entradas', 'Entradas'], ['salidas', 'Salidas'], ['pases', 'Pases entre cuentas'], ['sinplata', 'Saldo a favor (no mueve plata)']];
  const movesCash = m => m.type === 'transferencia' || !!m.accountId;
  function cajaMovimientos() {
    const [f, to] = periodRange(period);
    const accF = cajaUI.acc;
    const byAcc = m => !accF || m.accountId === accF || m.fromAccountId === accF || m.toAccountId === accF;
    const all = (state.movements || []).filter(m => m.date >= f && m.date <= to && byAcc(m)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    const cash = all.filter(movesCash), noCash = all.filter(m => !movesCash(m));
    const pendAcr = (state.movements || []).filter(m => m.type === 'cobro' && !m.settled && byAcc(m)).sort((a, b) => b.date.localeCompare(a.date));
    const inSum = C.round2(cash.reduce((t2, m) => t2 + Math.max(0, signedAmount(m)), 0));
    const outSum = C.round2(cash.reduce((t2, m) => t2 + Math.max(0, -signedAmount(m)), 0));
    const q = cajaUI.q || '';
    const open = cajaUI.open || (accF ? 'todos' : null);
    const set = patch => { cajaUI = { tab: 'movimientos', acc: cajaUI.acc, q: cajaUI.q, open: cajaUI.open, ...patch }; confirming = null; render(); };
    const toggle = k => set({ open: open === k ? null : k, lim: null });
    const n = C.normalizeText(q.trim());
    const match = m => !n || C.normalizeText([describe(m), m.notes, accName(m.accountId), String(m.amount), C.formatMoney(m.amount)].filter(Boolean).join(' ')).includes(n);
    let rows = null, title = '';
    if (n) { rows = all.filter(match); title = 'Lo que coincide con «' + q.trim() + '»'; }
    else if (open === 'acreditar') { rows = pendAcr; title = 'Cobros por acreditar'; }
    else if (open === 'todos') { rows = cash; title = accF ? 'Movimientos de ' + accName(accF) : 'Todos los movimientos de plata'; }
    else if (open === 'entradas') { rows = cash.filter(m => m.type !== 'transferencia' && signedAmount(m) > 0); title = 'Entradas'; }
    else if (open === 'salidas') { rows = cash.filter(m => m.type !== 'transferencia' && signedAmount(m) < 0); title = 'Salidas'; }
    else if (open === 'pases') { rows = cash.filter(m => m.type === 'transferencia'); title = 'Pases entre cuentas'; }
    else if (open === 'sinplata') { rows = noCash; title = 'Saldo a favor (no mueve plata)'; }
    const lim = cajaUI.lim || 100;
    const hide = () => set({ open: null, q: '', lim: null, acc: null });
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card', id: 'mv-periodo' },
        h('input', { id: 'mv-q', type: 'search', placeholder: 'Buscar: cliente, detalle o importe', value: q, 'aria-label': 'Buscar movimientos', oninput: e => set({ q: e.target.value, lim: null }) }),
        periodPicker(render),
        accF ? h('div', { class: 'row' }, h('span', { class: 'pill pill-info' }, 'Cuenta: ' + accName(accF)), h('button', { type: 'button', class: 'ghost', id: 'mv-all-acc', onclick: () => set({ acc: null, open: null }) }, 'Todas las cuentas')) : null,
        h('p', { class: 'small', id: 'mv-sum' }, plural(cash.length, 'movimiento de plata', 'movimientos de plata'), ' · entró ', h('strong', { class: 'pos' }, money(inSum)), ' · salió ', h('strong', { class: 'neg' }, money(outSum))),
        h('div', { class: 'chips', id: 'mv-filtros' },
          h('button', { type: 'button', class: 'chip toggle', id: 'mv-ver', 'aria-pressed': String(open === 'todos' && !n), onclick: () => toggle('todos') }, 'Ver todos (' + cash.length + ')'),
          MV_OPEN.map(([k, l]) => (k === 'sinplata' && !noCash.length) ? null : h('button', { type: 'button', class: 'chip toggle', id: 'mv-f-' + k, 'aria-pressed': String(open === k && !n), onclick: () => toggle(k) }, l)))),
      rows ? h('section', { class: 'card', id: 'mv-open' }, h('div', { class: 'row between' }, h('h3', null, title), h('button', { type: 'button', id: 'mv-hide', onclick: hide }, 'Ocultar')),
        open === 'sinplata' && !n ? h('p', { class: 'small muted' }, 'Son pagos hechos con plata que el cliente ya tenía a favor, o saldos a favor dados de baja. No entran ni salen de ninguna cuenta.') : null,
        rows.length ? movTable(rows.slice(0, lim)) : h('div', { class: 'empty' }, h('p', null, n ? 'No hay movimientos que coincidan en este período.' : 'No hay movimientos.')),
        rows.length > lim ? h('button', { type: 'button', id: 'mv-mas', onclick: () => set({ lim: lim + 100 }) }, 'Ver ' + Math.min(100, rows.length - lim) + ' más (son ' + rows.length + ')') : null) : null,
      h('section', { class: 'card', id: 'mv-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-mv-acreditar', pendAcr.length ? 'warn' : 'ok', pendAcr.length ? plural(pendAcr.length, 'cobro por acreditar', 'cobros por acreditar') + ' · ' + C.formatMoney(C.round2(pendAcr.reduce((t2, m) => t2 + m.amount, 0))) : 'No hay cobros esperando acreditarse', pendAcr.length ? 'Marcalos cuando la plata llegue a la cuenta.' : '', pendAcr.length ? () => toggle('acreditar') : null, open === 'acreditar' && !n))));
  }
  function movTable(list) {
    return h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'mv-table' },
      h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Movimiento'), h('th', null, 'Cuenta'), h('th', { class: 'r' }, 'Importe'), h('th', null, ''))),
      h('tbody', null, list.map(mv => {
        const sa = signedAmount(mv);
        const closed = X.isClosed(state, mv.date);
        return h('tr', null, h('td', { class: 'num small' }, fmtDate(mv.date)), h('td', { class: 'mc-t' }, describe(mv)),
          h('td', { class: 'small' }, mv.type === 'transferencia' ? accName(mv.fromAccountId) + ' → ' + accName(mv.toAccountId) : mv.accountId ? accName(mv.accountId) : '—'),
          h('td', { class: 'r' }, sa === 0 ? money(mv.amount) : h('span', { class: sa < 0 ? 'neg' : 'pos' }, sa < 0 ? '−' : '+', money(Math.abs(sa)))),
          h('td', { class: 'r' },
            mv.type === 'cobro' && !mv.settled ? h('button', { type: 'button', class: 'icon', onclick: () => { if (apply(X.settleCobro(state, mv.id, today()))) toast('Marcado como acreditado'); } }, 'Acreditado') : null,
            closed ? h('span', { class: 'tag' }, 'Cerrado') : confirming === 'mv-' + mv.id
              ? h('span', { class: 'row', style: 'gap:4px;justify-content:flex-end' }, h('button', { type: 'button', class: 'icon danger solid', onclick: () => { confirming = null; if (apply(X.deleteMovement(state, mv.id))) toast('Movimiento borrado'); } }, 'Borrar'), h('button', { type: 'button', class: 'icon', onclick: () => { confirming = null; render(); } }, 'No'))
              : h('button', { type: 'button', class: 'icon', 'aria-label': 'Borrar movimiento', onclick: () => { confirming = 'mv-' + mv.id; render(); } }, '×')));
      }))));
  }

  /* ----- Deudores y saldo a favor ----- */
  // Deudores: los recuadros de arriba abren la lista ya filtrada (con «Ocultar»); también se abre al buscar.
  /* ----- Reclamos de pago: «Para avisar» y «En seguimiento» ----- */
  function reclamosCard() {
    const td = today();
    const L = RC.lists(state, td);
    const rc = cajaUI.rc || {};
    const canSend = canArea('caja', 'mod');
    const setRc = patch => { cajaUI = { ...cajaUI, tab: 'deudores', rc: { ...rc, ...patch } }; render(); };
    const me = curUser();
    const signer = me ? RC.signerName(U.byId(state, me.id) || me) : '';
    const daysTxt = n => n + (n === 1 ? ' día' : ' días');
    const ddmm = iso => fmtDate(iso).slice(0, 5);
    // Armado del mensaje para una clienta.
    const composer = x => {
      const c = clientById(x.clientId);
      const tone = rc.tone || x.suggest;
      const msgs = RC.MESSAGES.filter(m => m.tone === tone);
      const m = RC.message(rc.msg) && RC.message(rc.msg).tone === tone ? RC.message(rc.msg) : msgs[0];
      const deadline = rc.deadline || C.isoDate(new Date(new Date(td + 'T12:00:00').getTime() + 5 * 86400000));
      const text = RC.noticeText(state, x.clientId, td, { messageId: m.id, signer, alias: aliasForStatement() || '', deadline });
      const register = () => {
        const r = RC.registerNotice(state, { clientId: x.clientId, date: td, by: me ? me.name : '', messageId: m.id, amount: x.debt });
        if (!r.ok) { toast(r.error); return; }
        cajaUI = { ...cajaUI, rc: { list: 'seguimiento' } };
        set(r.state); toast((c ? c.name : 'La clienta') + ' quedó en seguimiento');
      };
      const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Mensaje copiado'); } catch (e) { toast('No se pudo copiar'); } };
      return h('div', { class: 'card inset', id: 'rc-composer' },
        h('div', { class: 'row between' }, h('h3', null, 'Reclamo a ' + (c ? c.name : '—')), h('button', { type: 'button', id: 'rc-close', onclick: () => setRc({ client: null, tone: null, msg: null, deadline: null }) }, 'Ocultar')),
        h('p', { class: 'small muted' }, 'Debe ' + C.formatMoney(x.debt) + ' hace ' + daysTxt(x.days) + '.' + (x.suggest === 'firme' ? ' Te sugerimos un mensaje firme.' : '')),
        h('div', { class: 'chips', id: 'rc-tones' }, Object.entries(RC.TONES).map(([k, l]) => h('button', { type: 'button', class: 'chip toggle', id: 'rc-tone-' + k, 'aria-pressed': String(tone === k), onclick: () => setRc({ tone: k, msg: null }) }, l + (k === x.suggest ? ' · sugerido' : '')))),
        h('div', { class: 'chips', id: 'rc-msgs' }, msgs.map(mm => h('button', { type: 'button', class: 'chip toggle', id: 'rc-msg-' + mm.id, 'aria-pressed': String(mm.id === m.id), onclick: () => setRc({ tone, msg: mm.id }) }, mm.id + '. ' + mm.title))),
        m.deadline ? h('label', { class: 'field', for: 'rc-deadline', style: 'max-width:220px' }, 'Fecha límite', h('input', { id: 'rc-deadline', type: 'date', value: deadline, onchange: e => setRc({ deadline: e.target.value }) })) : null,
        h('pre', { class: 'rc-preview', id: 'rc-preview' }, text),
        !signer ? null : h('p', { class: 'small muted' }, 'Firmás como «' + signer + '». Se cambia en Configuración → Usuarios.'),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          c && c.phone ? h('a', { class: 'btn primary', id: 'rc-send', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)', href: R.whatsappLink(c.phone, text), target: '_blank', rel: 'noopener', onclick: () => setTimeout(register, 0) }, 'Mandar por WhatsApp')
            : h('span', { class: 'small muted' }, 'No tiene celular cargado: copiá el mensaje y mandalo, o cargá el celular en su ficha.'),
          h('button', { type: 'button', id: 'rc-copy', onclick: copy }, 'Copiar mensaje'),
          c && c.phone ? null : h('button', { type: 'button', id: 'rc-mark', onclick: register }, 'Ya lo mandé: pasar a seguimiento')));
    };
    // Anular por falta de pago (con confirmación): solo los remitos sin ningún pago.
    const annulBox = x => {
      const a = RC.annullable(state, x.clientId);
      const c = clientById(x.clientId);
      const go = () => {
        const res = RC.annulForNonPayment(state, x.clientId, { date: td, today: td });
        if (!res.ok) { toast(res.error); return; }
        let s2 = res.state;
        if (C.has(state, 'stock')) for (const r of res.annulled) s2 = S.revertRemito(s2, r, td);
        cajaUI = { ...cajaUI, rc: { list: rc.list } };
        set(s2); toast(plural(res.annulled.length, 'remito anulado', 'remitos anulados') + ' por falta de pago');
      };
      return h('div', { class: 'confirm', id: 'rc-annul-box' }, h('strong', null, 'Anular por falta de pago · ' + (c ? c.name : '')),
        a.can.length ? h('span', { class: 'small' }, 'Se anulan ' + a.can.map(r => r.number + ' (' + C.formatMoney(r.total) + ')').join(', ') + '. Dejan de contar como venta y deuda' + (C.has(state, 'stock') ? ', la mercadería vuelve al stock' : '') + ' y queda en Reportes → Control con el motivo «Falta de pago».')
          : h('span', { class: 'small' }, 'No hay remitos para anular: todos tienen algún pago.'),
        a.partial.length ? h('span', { class: 'small muted' }, 'No se anulan los que tienen pagos: ' + a.partial.map(r => r.number).join(', ') + '.') : null,
        h('div', { class: 'row' }, a.can.length ? h('button', { type: 'button', class: 'danger solid', id: 'rc-annul-yes', onclick: go }, 'Anular') : null, h('button', { type: 'button', id: 'rc-annul-no', onclick: () => setRc({ annul: null }) }, 'Cancelar')));
    };
    const listOpen = rc.list || null;
    const rows = listOpen === 'avisar' ? L.paraAvisar : listOpen === 'seguimiento' ? L.seguimiento : null;
    const sel = rc.client ? [...L.paraAvisar, ...L.seguimiento].find(x => x.clientId === rc.client) : null;
    return h('section', { class: 'card', id: 'rc-card' }, h('h3', null, 'Reclamos de pago'),
      h('div', { class: 'alert-list' },
        alertRow('al-rc-avisar', L.paraAvisar.length ? 'warn' : 'ok', L.paraAvisar.length ? 'Para avisar: ' + plural(L.paraAvisar.length, 'clienta', 'clientas') + ' · ' + C.formatMoney(L.totalAvisar) : 'Nadie para avisar',
          'Deben hace más de ' + daysTxt(L.overdueDays) + ' y todavía no se les reclamó.', L.paraAvisar.length ? () => setRc({ list: listOpen === 'avisar' ? null : 'avisar', client: null, annul: null }) : null, listOpen === 'avisar'),
        alertRow('al-rc-seg', L.seguimiento.length ? (L.toRemind ? 'warn' : 'info') : 'ok', L.seguimiento.length ? 'En seguimiento: ' + plural(L.seguimiento.length, 'clienta', 'clientas') + ' · ' + C.formatMoney(L.totalSeguimiento) : 'Nadie en seguimiento',
          L.seguimiento.length ? (L.toRemind ? plural(L.toRemind, 'se puede', 'se pueden') + ' volver a avisar.' : 'Se puede volver a avisar a los ' + daysTxt(L.remindDays) + ' del último aviso.') + ' Sale de acá cuando paga todo o se anula por falta de pago.' : null,
          L.seguimiento.length ? () => setRc({ list: listOpen === 'seguimiento' ? null : 'seguimiento', client: null, annul: null }) : null, listOpen === 'seguimiento')),
      !canSend ? h('p', { class: 'small muted' }, 'Los reclamos los manda quien tiene Caja en «Modifica».') : null,
      rows ? h('div', { class: 'stack', style: 'gap:8px;margin-top:10px', id: 'rc-list' },
        h('div', { class: 'row between' }, h('strong', null, listOpen === 'avisar' ? 'Para avisar' : 'En seguimiento'), h('button', { type: 'button', id: 'rc-hide', onclick: () => setRc({ list: null, client: null, annul: null }) }, 'Ocultar')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'rc-table' },
          h('thead', null, h('tr', null, h('th', null, 'Clienta'), h('th', { class: 'r' }, 'Debe'), h('th', { class: 'r' }, 'Hace'), listOpen === 'seguimiento' ? h('th', null, 'Avisos') : null, h('th', null, ''))),
          h('tbody', null, rows.map(x => { const c = clientById(x.clientId); return h('tr', { id: 'rc-row-' + x.clientId },
            h('td', { class: 'mc-t' }, c ? c.name : '—', c && !c.phone ? h('div', { class: 'small muted' }, 'Sin celular') : null),
            h('td', { class: 'r' }, money(x.debt), x.paidSince ? h('div', { class: 'small muted' }, 'pagó ' + C.formatMoney(x.paidSince) + ' desde el aviso') : null),
            h('td', { class: 'r num' }, daysTxt(x.days)),
            listOpen === 'seguimiento' ? h('td', { class: 'small' }, plural(x.count, 'aviso', 'avisos') + ' · último el ' + ddmm(x.last.date) + (x.last.by ? ' por ' + x.last.by : '') + ' (' + (RC.TONES[x.last.tone] || '').toLowerCase() + ')',
              x.canRemind ? null : h('div', { class: 'muted' }, 'Volver a avisar desde el ' + ddmm(x.remindOn))) : null,
            h('td', { class: 'r' }, !canSend ? null : h('div', { class: 'row', style: 'gap:6px;justify-content:flex-end;flex-wrap:wrap' },
              listOpen === 'avisar' || x.canRemind ? h('button', { type: 'button', class: listOpen === 'avisar' ? 'primary' : '', id: 'rc-go-' + x.clientId, onclick: () => setRc({ client: x.clientId, tone: null, msg: null, deadline: null, annul: null }) }, listOpen === 'avisar' ? 'Reclamar' : 'Volver a avisar') : null,
              listOpen === 'seguimiento' ? h('button', { type: 'button', class: 'danger', id: 'rc-annul-' + x.clientId, onclick: () => setRc({ annul: x.clientId, client: null }) }, 'Anular por falta de pago') : null))); })))),
        rc.annul && rows.some(x => x.clientId === rc.annul) ? annulBox(rows.find(x => x.clientId === rc.annul)) : null,
        sel && canSend ? composer(sel) : null) : null);
  }

  function cajaDeudores() {
    const d = X.debtors(state, today());
    const cr = X.creditors(state);
    const bucketPill = b => h('span', { class: 'pill ' + (b === 'al dia' ? 'pill-ok' : b === 'atrasada' ? 'pill-warn' : 'pill-bad') }, b === 'al dia' ? 'Al día' : b === 'atrasada' ? t('overdue') : 'Muy atrasado');
    const go = id => { clientUI = { mode: 'ficha', id }; location.hash = '#clientes'; };
    const q = cajaUI.q || '', n = C.normalizeText(q.trim());
    const open = cajaUI.open || null;
    const set = patch => { cajaUI = { tab: 'deudores', q: cajaUI.q, open: cajaUI.open, cr: cajaUI.cr, rc: cajaUI.rc, ...patch }; render(); };
    const toggle = k => set({ open: open === k ? null : k });
    const statBtn = (k, label, v, count) => h('button', { type: 'button', class: 'stat stat-btn', id: 'deu-' + k.replace(' ', '_'), 'aria-pressed': String(open === k && !n), disabled: !count, onclick: () => toggle(k) },
      h('span', { class: 'stat-v' }, money(v)), h('span', { class: 'stat-l' }, label + (count ? ' · ' + plural(count, 'cliente', 'clientes') : '')));
    const cnt = k => d.list.filter(x => k === 'todos' || x.bucket === k).length;
    const muy = d.list.filter(x => x.bucket === 'muy atrasada');
    let rows = null, title = '';
    if (n) { rows = d.list.filter(x => C.normalizeText((clientById(x.clientId) || {}).name || '').includes(n)); title = 'Lo que coincide con «' + q.trim() + '»'; }
    else if (open) { rows = d.list.filter(x => open === 'todos' || x.bucket === open); title = open === 'todos' ? 'Todos los que deben' : open === 'al dia' ? 'Deben hasta ' + d.overdueDays + ' días' : open === 'atrasada' ? 'Deben de ' + (d.overdueDays + 1) + ' a ' + d.overdueDays * 2 + ' días' : 'Deben hace más de ' + d.overdueDays * 2 + ' días'; }
    const crOpen = !!cajaUI.cr;
    const crTotal = C.round2(cr.reduce((t2, x) => t2 + x.credit, 0));
    return h('div', { class: 'stack', style: 'gap:16px' },
      // Buscador arriba de todo; lo que encuentra aparece justo debajo.
      d.list.length ? h('section', { class: 'card', style: 'padding:14px' }, h('input', { id: 'deu-q', type: 'search', placeholder: 'Buscar cliente', value: q, 'aria-label': 'Buscar deudor', oninput: e => set({ q: e.target.value }) })) : null,
      rows && C.cleanName(q) ? h('section', { class: 'card', id: 'deu-open' }, h('div', { class: 'row between' }, h('h3', null, title), h('button', { type: 'button', id: 'deu-hide', onclick: () => set({ open: null, q: '' }) }, 'Ocultar')),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable m-cards', id: 'deu-table' },
          h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Debe'), h('th', { class: 'r' }, 'Remitos'), h('th', { class: 'r' }, 'Días'), h('th', null, 'Estado'), h('th', null, 'Resumen'))),
          h('tbody', null, rows.map(x => { const c = clientById(x.clientId); return h('tr', { tabindex: '0', onclick: () => go(x.clientId), onkeydown: e => { if (e.key === 'Enter') go(x.clientId); } },
            h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, money(x.debt)), h('td', { class: 'r num' }, String(x.remitos)), h('td', { class: 'r num' }, String(x.days)), h('td', null, bucketPill(x.bucket)),
            h('td', null, c && c.phone ? h('a', { class: 'btn small', id: 'deu-wa-' + c.id, href: statementLink(c), target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, x.bucket === 'al dia' ? 'Mandar' : 'Mandar resumen') : h('span', { class: 'small muted' }, 'Sin celular'))); })))) : h('p', { class: 'muted' }, 'Ningún deudor coincide.')) : null,
      h('section', { class: 'card', id: 'deu-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-deu-muy', muy.length ? 'warn' : 'ok', muy.length ? plural(muy.length, 'cliente debe', 'clientes deben') + ' hace más de ' + d.overdueDays * 2 + ' días · ' + C.formatMoney(d.buckets['muy atrasada']) : 'Nadie debe hace más de ' + d.overdueDays * 2 + ' días', muy.length ? 'Mandales el resumen por WhatsApp.' : '', muy.length ? () => toggle('muy atrasada') : null, open === 'muy atrasada' && !n))),
      reclamosCard(),
      h('section', { class: 'card' }, h('h3', null, t('receivables')),
        h('div', { class: 'stats' }, statBtn('todos', 'Total', d.total, cnt('todos')), statBtn('al dia', 'Hasta ' + d.overdueDays + ' días', d.buckets['al dia'], cnt('al dia')), statBtn('atrasada', 'De ' + (d.overdueDays + 1) + ' a ' + d.overdueDays * 2 + ' días', d.buckets.atrasada, cnt('atrasada')), statBtn('muy atrasada', 'Más de ' + d.overdueDays * 2 + ' días', d.buckets['muy atrasada'], cnt('muy atrasada'))),
        d.list.length ? h('p', { class: 'small muted' }, 'Tocá un recuadro para ver quiénes son, o buscá un cliente arriba.') : h('p', { class: 'muted' }, 'Nadie te debe plata.'),
        d.list.length ? exportBar('deudores', () => ({ file: 'deudores', title: 'Deudores', subtitle: 'hoy',
          cols: [['Cliente', 'text'], ['Debe', 'money'], ['Remitos', 'num'], ['Días', 'num'], ['Estado', 'text']],
          rows: d.list.map(x => [(clientById(x.clientId) || {}).name || '—', x.debt, x.remitos, x.days, x.bucket === 'al dia' ? 'Al día' : x.bucket === 'atrasada' ? 'Atrasado' : 'Muy atrasado']),
          total: ['Total (' + plural(d.list.length, 'cliente', 'clientes') + ')', d.total, d.list.reduce((t2, x) => t2 + x.remitos, 0), null, ''] })) : null),
      rows && !C.cleanName(q) ? h('section', { class: 'card', id: 'deu-open' }, h('div', { class: 'row between' }, h('h3', null, title), h('button', { type: 'button', id: 'deu-hide', onclick: () => set({ open: null, q: '' }) }, 'Ocultar')),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable m-cards', id: 'deu-table' },
          h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Debe'), h('th', { class: 'r' }, 'Remitos'), h('th', { class: 'r' }, 'Días'), h('th', null, 'Estado'), h('th', null, 'Resumen'))),
          h('tbody', null, rows.map(x => { const c = clientById(x.clientId); return h('tr', { tabindex: '0', onclick: () => go(x.clientId), onkeydown: e => { if (e.key === 'Enter') go(x.clientId); } },
            h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, money(x.debt)), h('td', { class: 'r num' }, String(x.remitos)), h('td', { class: 'r num' }, String(x.days)), h('td', null, bucketPill(x.bucket)),
            h('td', null, c && c.phone ? h('a', { class: 'btn small', id: 'deu-wa-' + c.id, href: statementLink(c), target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, x.bucket === 'al dia' ? 'Mandar' : 'Mandar resumen') : h('span', { class: 'small muted' }, 'Sin celular'))); })))) : h('p', { class: 'muted' }, 'Ningún deudor coincide.')) : null,
      h('section', { class: 'card', id: 'deu-credito' }, h('div', { class: 'row between' }, h('h3', null, t('credit')), cr.length ? h('button', { type: 'button', id: 'deu-cr-toggle', onclick: () => set({ cr: !crOpen }) }, crOpen ? 'Ocultar' : 'Ver') : null),
        cr.length ? h('p', { class: 'small' }, plural(cr.length, 'cliente tiene', 'clientes tienen'), ' saldo a favor · ', h('strong', null, money(crTotal))) : h('p', { class: 'muted' }, 'Ningún cliente tiene saldo a favor.'),
        cr.length && crOpen ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable m-cards', id: 'deu-cr-table' },
          h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'A favor'), (state.policy && state.policy.creditDays) ? h('th', null, 'Vence') : null)),
          h('tbody', null, cr.map(x => { const c = clientById(x.clientId); const cs = X.creditStatus(state, x.clientId, today()); const next = cs.lots.find(l => l.expires);
            return h('tr', { tabindex: '0', onclick: () => go(x.clientId) }, h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, money(x.credit)),
              (state.policy && state.policy.creditDays) ? h('td', { class: 'small' }, cs.expired ? h('span', { class: 'neg' }, C.formatMoney(cs.expired) + ' vencido') : next ? fmtDate(next.expires) : '—') : null); })))) : null,
        cr.length ? h('p', { class: 'small muted' }, 'Es mercadería que les debés a tus clientes: ya está cobrada y se descuenta del próximo remito.') : null));
  }


  /* ----- Impuestos ----- */
  function cajaImpuestos() {
    const td = today();
    const reg = state.business.fiscal;
    const [f, to] = periodRange(period);
    const paid = {};
    for (const m of state.movements || []) if (m.type === 'egreso' && m.family === 'impuestos' && m.date >= f && m.date <= to) paid[m.detail] = C.round2((paid[m.detail] || 0) + m.amount);
    const ivaVentas = C.round2(state.remitos.filter(r => r.status === 'vigente' && r.date >= f && r.date <= to).reduce((t2, r) => t2 + (r.iva || 0), 0));
    const fac = reg === 'monotributo' ? F.facturacion12m(state, td) : null;
    const al = F.alertasMonotributo(state, td);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'msg info' }, 'Cadelo no liquida impuestos: registra lo que pagaste y te avisa de los topes. Los cálculos de impuestos a pagar están en Rentabilidad Real. Verificá siempre con tu contador.'),
      al.map(a => h('div', { class: 'msg ' + (a.nivel === 'atencion' ? 'warn' : 'info') }, state.business.language === 'tecnico' ? a.tecnico : a.sencillo,
        a.codigo === 'cuentas_sin_titular' ? h('div', { style: 'margin-top:8px' }, h('button', { type: 'button', id: 'imp-asignar', onclick: () => goConfig('cfg-cuentas') }, 'Decir de quién es cada cuenta')) : null)),
      fac ? h('section', { class: 'card' }, h('h3', null, 'Tope de monotributo: últimos 12 meses'),
        h('p', { class: 'muted small' }, state.business.socios === 'socios' ? 'Lo que entró a las cuentas de cada socio, más lo que facturó antes de empezar a usar Cadelo.' : 'Todo lo que entró a tus cuentas, más lo que facturaste antes de empezar a usar Cadelo.'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list m-cards', id: 'imp-tope' },
          h('thead', null, h('tr', null, h('th', null, 'Socio'), h('th', null, 'Categoría'), h('th', { class: 'r' }, 'Cuota'), h('th', { class: 'r' }, 'Ingresos Brutos'), h('th', { class: 'r' }, 'Facturado 12 meses'), h('th', { class: 'r' }, 'Tope'), h('th', { class: 'r' }, 'Uso'))),
          h('tbody', null, fac.socios.map(x => { const p = state.partners.find(y => y.id === x.socioId); const cuota = p ? F.cuotaMonotributo(p, td, state) : null;
            return h('tr', null, h('td', null, x.nombre, x.completo ? null : h('div', { class: 'small muted' }, 'Falta lo facturado antes de empezar')), h('td', null, x.categoria || h('span', { class: 'muted' }, 'Sin cargar')),
              h('td', { class: 'r' }, cuota == null ? '—' : money(cuota)), h('td', { class: 'r' }, (() => { const ib = p ? F.cuotaIIBB(p, td, state) : null; return ib == null ? (p && (p.regimenIIBB === 'local' || p.regimenIIBB === 'convenio') ? (p.alicuotaIIBB == null ? '—' : String(Math.round(p.alicuotaIIBB * 10000) / 100).replace('.', ',') + '%') : '—') : money(ib); })()), h('td', { class: 'r' }, money(x.total)), h('td', { class: 'r' }, x.tope == null ? '—' : money(x.tope)),
              h('td', { class: 'r' }, x.usoTope == null ? '—' : h('span', { class: 'pill ' + (x.usoTope > 1 ? 'pill-bad' : x.usoTope >= 0.9 ? 'pill-warn' : 'pill-ok') }, Math.round(x.usoTope * 100) + '%'))); })))),
        fac.unassigned ? h('p', { class: 'small muted' }, C.formatMoney(fac.unassigned) + ' entraron a cuentas sin socio titular y no se cuentan. ', h('button', { type: 'button', class: 'linkish', id: 'imp-asignar-2', onclick: () => goConfig('cfg-cuentas') }, 'Asignalas en Configuración → Dónde tenés la plata')) : null,
        (() => { const ts = F.tablesStatus(state, td); return h('p', { class: 'small muted' }, 'Valores de ARCA: versión ' + ts.version + ' · ' + ts.fuente + (ts.vigenteHasta ? ' · vigentes hasta el ' + fmtDate(ts.vigenteHasta) : '') + '. En la versión en línea se actualizan solos, con su fecha de corte.'); })()) : null,
      h('section', { class: 'card' }, h('h3', null, 'Impuestos pagados en el período'), periodPicker(render),
        Object.keys(paid).length ? h('table', { class: 'list' }, h('tbody', null, Object.entries(paid).map(([k, v]) => h('tr', null, h('td', null, k), h('td', { class: 'r' }, money(v)))))) : h('p', { class: 'muted small' }, 'No cargaste pagos de impuestos en el período. Se cargan en «Gasto u otro movimiento» → Pago de gastos → Impuestos.'),
        F.usesIva(state) ? h('p', { class: 'small' }, 'IVA incluido en las ventas del período (remitos): ', h('strong', null, money(ivaVentas)), h('span', { class: 'muted' }, '. Es de referencia: el saldo de IVA lo calcula Rentabilidad Real o tu contador.')) : null));
  }

  /* ----- Arqueo y cierre ----- */
  function cajaArqueo() {
    const u = cajaUI;
    const accId = u.arqAcc || 'acc_efectivo';
    const d = u.arqDate || today();
    const expected = X.balances(state, d).list.find(x => x.account.id === accId);
    const counted = C.parseMoney(u.arqCounted);
    const diff = counted == null || !expected ? null : C.round2(counted - expected.balance);
    // Último domingo cumplido
    const t0 = new Date(today() + 'T12:00:00'); const dow = (t0.getDay() + 6) % 7; const lastSun = new Date(t0); lastSun.setDate(t0.getDate() - dow - 1);
    const sunIso = C.isoDate(lastSun);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, t('cashCount')),
        h('p', { class: 'muted small' }, 'Contá la plata y cargá cuánto hay. Si no coincide, la diferencia queda registrada como ajuste.'),
        accountChips(accId, id => { cajaUI = { ...u, arqAcc: id }; render(); }, 'arq-acc'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'arq-date' }, 'Fecha', h('input', { id: 'arq-date', type: 'date', value: d, onchange: e => { cajaUI = { ...u, arqDate: e.target.value }; render(); } })),
          h('label', { class: 'field', for: 'arq-counted' }, 'Cuánto contaste', h('input', { id: 'arq-counted', type: 'text', inputmode: 'decimal', class: 'money', value: u.arqCounted || '', placeholder: '$ 0', oninput: e => { u.arqCounted = e.target.value; }, onchange: () => { cajaUI = { ...u }; render(); } }))),
        h('table', { class: 'list' }, h('tbody', null,
          h('tr', null, h('td', null, 'Debería haber'), h('td', { class: 'r' }, money(expected ? expected.balance : 0))),
          h('tr', null, h('td', null, 'Contaste'), h('td', { class: 'r' }, counted == null ? '—' : money(counted))),
          h('tr', null, h('td', null, h('strong', null, 'Diferencia')), h('td', { class: 'r' }, diff == null ? '—' : h('strong', { class: diff < 0 ? 'neg' : diff > 0 ? 'pos' : '' }, diff === 0 ? 'Coincide' : (diff > 0 ? 'Sobran ' : 'Faltan ') + C.formatMoney(Math.abs(diff))))))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'arq-save', onclick: () => {
          const r = X.cashCount(state, { date: d, accountId: accId, counted: u.arqCounted });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; cajaUI = { tab: 'arqueo', arqAcc: accId }; set(r.state); toast(r.diff === 0 ? 'Arqueo registrado: coincide' : 'Arqueo registrado con diferencia de ' + C.formatMoney(r.diff));
        } }, 'Registrar arqueo')),
        (state.cashCounts || []).length ? h('details', { class: 'small' }, h('summary', null, 'Arqueos anteriores'), h('table', { class: 'list' }, h('tbody', null, state.cashCounts.slice().reverse().slice(0, 20).map(a => h('tr', null, h('td', { class: 'num' }, fmtDate(a.date)), h('td', null, accName(a.accountId)), h('td', { class: 'r' }, money(a.counted)), h('td', { class: 'r' }, a.diff === 0 ? 'Coincide' : C.formatMoney(a.diff))))))) : null),
      h('section', { class: 'card' }, h('h3', null, 'Cierre de semana'),
        h('p', { class: 'muted small' }, 'Cerrá la semana cuando ya la controlaste. Lo cerrado no se puede cargar, cambiar ni borrar sin reabrirlo.'),
        h('p', null, state.closedUntil ? ['Cerrado hasta el ', h('strong', null, fmtDate(state.closedUntil)), '.'] : 'Todavía no cerraste ninguna semana.'),
        h('div', { class: 'row' },
          !state.closedUntil || state.closedUntil < sunIso ? h('button', { type: 'button', class: 'primary', id: 'close-week', onclick: () => { if (apply(X.closeUntil(state, sunIso))) toast('Cerrado hasta el ' + fmtDate(sunIso)); } }, 'Cerrar hasta el domingo ' + fmtDate(sunIso)) : null,
          state.closedUntil ? (confirming === 'reopen'
            ? h('div', { class: 'confirm' }, h('strong', null, '¿Reabrir la última semana cerrada?'), h('span', { class: 'small' }, 'Queda registrado. En la versión en línea esto le avisa al dueño.'),
                h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; const d0 = new Date(state.closedUntil + 'T12:00:00'); d0.setDate(d0.getDate() - 6); if (apply(X.reopenFrom(state, C.isoDate(d0)))) toast('Semana reabierta'); } }, 'Sí, reabrir'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
            : h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'reopen'; render(); } }, 'Reabrir la última semana')) : null)));
  }

  /* ----- Resumen de cuenta ----- */
  const aliasForStatement = () => { const a = state.accounts.find(x => x.alias && x.id === state.ui.lastAlias) || state.accounts.find(x => x.alias); return a ? a.alias : null; };
  const statementLink = c => c.phone ? R.whatsappLink(c.phone, X.statementText(state, c.id, today(), { alias: aliasForStatement() })) : null;
  function statementBox(c) {
    const st = X.accountStatement(state, c.id, today());
    const link = statementLink(c);
    return h('div', { class: 'card flat', id: 'statement-box', style: 'background:var(--surface-2)' }, h('strong', null, 'Resumen de cuenta al ' + fmtDate(today())),
      st.unpaid.length ? h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Remito'), h('th', { class: 'r' }, 'Falta'))),
        h('tbody', null, st.unpaid.map(x => h('tr', null,
          h('td', null, h('span', { class: 'num', style: 'white-space:nowrap' }, x.remito.number), h('div', { class: 'small muted' }, fmtDate(x.remito.date) + ' · hace ' + plural(x.days, 'día', 'días') + ' · total ' + C.formatMoney(x.remito.total) + (x.paid ? ' · descontado ' + C.formatMoney(x.paid) : ''))),
          h('td', { class: 'r', style: 'white-space:nowrap' }, h('strong', null, money(x.due)))))))
        : h('p', null, 'Está al día: no debe ningún remito.'),
      st.events.filter(e => e.kind !== 'remito').length ? [h('span', { class: 'small', style: 'font-weight:600' }, 'Movimientos'), h('table', { class: 'list' }, h('tbody', null, st.events.filter(e => e.kind !== 'remito').map(e => h('tr', null, h('td', null, e.text, h('div', { class: 'small muted num' }, fmtDate(e.date))), h('td', { class: 'r', style: 'white-space:nowrap' }, money(e.amount))))))] : null,
      h('div', { class: 'stats' }, st.debt > 0 ? statMoney('Debe', st.debt) : st.credit > 0 ? statMoney('A favor', st.credit) : statMoney('Debe', 0)),
      h('div', { class: 'row' }, link ? h('a', { class: 'btn primary', id: 'stmt-wa', href: link, target: '_blank', rel: 'noopener' }, 'Mandar por WhatsApp') : h('span', { class: 'small muted' }, 'Cargá el celular en la ficha para mandarlo por WhatsApp.'),
        h('button', { type: 'button', onclick: () => { clientUI = { ...clientUI, stmt: false }; render(); } }, 'Cerrar')));
  }

  /* ----- Cambio de mercadería ----- */
  function exchangeBox(c, ex, done) {
    const add = side => a => { const l = ex[side]; const x = l.find(y => y.articleId === a.id); if (x) x.qty++; else l.push({ articleId: a.id, qty: 1 }); render(); focusLater(side === 'in' ? 'ex-in' : 'ex-out'); };
    const valIn = ex.in.reduce((t, x) => t + x.qty * V.salePrice(state, c.id, x.articleId).price, 0);
    const valOut = ex.out.reduce((t, x) => t + x.qty * ((articleById(x.articleId) || {}).price || 0), 0);
    const same = ex.in.length && ex.out.length && ex.in.map(x => x.articleId + ':' + x.qty).sort().join('|') === ex.out.map(x => x.articleId + ':' + x.qty).sort().join('|');
    const diff = C.round2(valOut - valIn);
    const list = (side, val) => ex[side].length ? h('div', { class: 'chips' }, ex[side].map((x, i) => h('span', { class: 'chip' }, x.qty + ' × ' + ((articleById(x.articleId) || {}).name || ''), h('button', { type: 'button', 'aria-label': 'Quitar', onclick: () => { ex[side].splice(i, 1); render(); } }, '×'))), h('span', { class: 'small muted', style: 'align-self:center' }, C.formatMoney(val))) : null;
    const go = () => {
      const r = V.exchange(state, { date: ex.date, clientId: c.id, inItems: ex.in, outItems: ex.out });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; set(r.state); done(true);
      toast(r.kind === 'mismo' ? 'Cambio anotado: mismo artículo, el stock no cambia' : r.diff > 0 ? 'Cambio hecho: remito ' + r.remito.number + ', falta pagar ' + C.formatMoney(r.diff) : r.diff < 0 ? 'Cambio hecho: le quedan ' + C.formatMoney(-r.diff) + ' a favor' : 'Cambio hecho: no hay diferencia de plata');
    };
    return h('div', { class: 'card flat', id: 'exchange-box', style: 'background:var(--surface-2)' }, h('strong', null, 'Cambio de mercadería'),
      h('span', { class: 'small', style: 'font-weight:600' }, '1. ¿Qué devuelve?'),
      scanBox({ id: 'ex-in', placeholder: 'Escaneá o buscá lo que trae', type: 'producto', onArticle: add('in'), onUnknown: null }), list('in', valIn),
      h('span', { class: 'small', style: 'font-weight:600' }, '2. ¿Qué se lleva?'),
      scanBox({ id: 'ex-out', placeholder: 'Escaneá o buscá lo que se lleva', type: 'producto', onArticle: add('out'), onUnknown: null }), list('out', valOut),
      ex.in.length && ex.out.length ? h('div', { class: 'msg info', id: 'ex-summary' }, same ? 'Es el mismo artículo (por ejemplo, otro talle con el mismo código): el stock no cambia y no hay plata. Queda anotado en la ficha.'
        : diff > 0 ? ['Lo nuevo sale ', h('strong', null, C.formatMoney(diff)), ' más. Se arma un remito y queda esa diferencia para pagar.']
        : diff < 0 ? ['Lo nuevo sale ', h('strong', null, C.formatMoney(-diff)), ' menos. Esa diferencia le queda a favor.'] : 'Mismo precio: entra uno al stock y sale el otro. No hay plata.') : null,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ex-save', onclick: go }, 'Hacer el cambio'), h('button', { type: 'button', onclick: () => { flash = null; done(false); } }, 'Cancelar')));
  }

  /* ----- Cuenta corriente en la ficha del cliente ----- */
  // Alias fijo del cliente: viene marcado al generar su remito (se puede cambiar ahí).
  function clientAliasCard(c, d, touch) {
    const ws = state.accounts.filter(a => a.alias);
    const pick = id => { d.aliasAccId = id; clientUI.dirty = true; render(); };
    return h('section', { class: 'card', id: 'cli-alias' }, h('h3', null, '¿A qué alias te transfiere?'),
      ws.length ? [h('div', { class: 'chips' }, ws.map(a => h('button', { type: 'button', id: 'cli-alias-' + a.id, class: 'chip toggle', 'aria-pressed': String(d.aliasAccId === a.id), onclick: () => pick(a.id) }, a.alias + ' · ' + a.name)),
          h('button', { type: 'button', id: 'cli-alias-none', class: 'chip toggle', 'aria-pressed': String(!d.aliasAccId || !ws.some(a => a.id === d.aliasAccId)), onclick: () => pick(null) }, 'Sin alias fijo')),
        h('p', { class: 'small muted' }, 'Viene marcado al generar sus remitos; lo podés cambiar en cada remito. Sin alias fijo, se usa el último que elegiste.')]
        : h('p', { class: 'small muted' }, 'Todavía no cargaste alias. Agregalos en Configuración → Dónde tenés la plata → ✎.'));
  }

  function clientCargaDaysCard(c, d, touch) {
    const lim = G.daysFor(state, c.id);
    return h('section', { class: 'card', id: 'cli-carga-dias' }, h('h3', null, 'Aviso de carga abierta'),
      h('label', { class: 'field', for: 'cli-carga-days', style: 'max-width:340px' }, 'Avisarme si la carga lleva más de… días', h('span', { class: 'hint' }, 'Opcional. Vacío: usa el general de Configuración (' + ((state.alerts && state.alerts.cargaDays) || G.DEFAULT_DAYS) + ' días). Ahora: ' + lim + ' días.'),
        h('input', { id: 'cli-carga-days', type: 'text', inputmode: 'numeric', style: 'max-width:120px', value: d.cargaDays, oninput: e => { d.cargaDays = e.target.value; touch(); } })));
  }

  function clientCargaCard(c) {
    const cg = G.openFor(state, c.id);
    const t = cg ? G.totals(cg) : null;
    const lim = G.daysFor(state, c.id);
    return h('section', { class: 'card', id: 'cli-carga' }, h('h3', null, 'Carga'),
      cg ? h('div', { class: 'msg ' + (G.listOpen(state, today()).find(x => x.carga.id === cg.id).overdue ? 'warn' : 'info') + ' row between' }, h('span', null, 'Carga ', h('strong', { class: 'num' }, cargaNum(cg)), ', abierta desde el ', h('strong', null, fmtDate(cg.startDate)), ': ' + plural(t.units, 'unidad', 'unidades') + ', ' + C.formatMoney(t.total) + '. Todavía no es deuda.'),
          null)
        : h('p', { class: 'muted small' }, 'No tiene una carga abierta.'),
      h('p', { class: 'small muted' }, 'Avisa si la carga lleva más de ' + plural(lim, 'día', 'días') + (c.cargaDays ? ' (propio de este cliente).' : ' (el general de Configuración).') + ' Se cambia en «Modificar datos».'));
  }

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const monthLong = ym => MESES[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
  const monthShort = ym => { const n = MESES[Number(ym.slice(5, 7)) - 1]; return n.charAt(0).toUpperCase() + n.slice(1, 3) + ' ' + ym.slice(0, 4); };
  function clientAccountCard(c) {
    const ca = X.clientAccount(state, c.id);
    const cs = X.creditStatus(state, c.id, today());
    const pm = X.clientPurchasesByMonth(state, c.id);
    const mes = clientUI.mes && pm.months.find(m => m.ym === clientUI.mes) ? pm.months.find(m => m.ym === clientUI.mes) : null;
    const shownMonths = clientUI.mesMas ? pm.months : pm.months.slice(0, 12);
    const pickMes = ym => { clientUI = { ...clientUI, mes: ym, remAll: false }; render(); };
    return h('section', { class: 'card' }, h('h3', null, 'Cuenta corriente'),
      pm.months.length ? h('div', { class: 'chips', id: 'cli-meses' }, h('button', { type: 'button', id: 'cli-mes-total', class: 'chip toggle', 'aria-pressed': String(!mes), onclick: () => pickMes(null) }, 'Total'),
        shownMonths.map(m => h('button', { type: 'button', id: 'cli-mes-' + m.ym, class: 'chip toggle', 'aria-pressed': String(!!mes && mes.ym === m.ym), onclick: () => pickMes(m.ym) }, monthShort(m.ym))),
        pm.months.length > 12 && !clientUI.mesMas ? h('button', { type: 'button', id: 'cli-mes-mas', class: 'chip', onclick: () => { clientUI = { ...clientUI, mesMas: true }; render(); } }, 'Más meses') : null) : null,
      h('div', { class: 'stats', id: 'cli-status' }, mes ? statMoney('Compró en ' + monthLong(mes.ym) + ' · ' + plural(mes.count, 'remito', 'remitos'), mes.total) : statMoney('Compró en total' + (pm.first ? ' · desde el ' + fmtDate(pm.first) : ''), ca.purchased), ca.debt > 0 ? statMoney('Debe', ca.debt) : ca.credit > 0 ? statMoney('A favor', ca.credit) : h('div', { class: 'stat' }, h('span', { class: 'stat-v' }, 'Al día'), h('span', { class: 'stat-l' }, 'Cuenta'))),
      cs.total > 0 && cs.lots.some(l => l.expires) ? h('div', { class: 'msg ' + (cs.expired ? 'warn' : 'info'), id: 'credit-status' }, cs.lots.map(l => h('div', null, C.formatMoney(l.left) + ' · ' + l.origin + ' · ' + (l.daysLeft < 0 ? h('strong', null, 'vencido el ' + fmtDate(l.expires)) : 'vence el ' + fmtDate(l.expires)))),
        cs.expired ? h('div', { class: 'row', style: 'margin-top:6px' }, confirming === 'wo-' + c.id ? [h('span', { class: 'small' }, 'Se da de baja ' + C.formatMoney(cs.expired) + ' vencido. No mueve plata.'), h('button', { type: 'button', class: 'danger solid', id: 'credit-wo-yes', onclick: () => { confirming = null; if (apply(X.writeOffCredit(state, { date: today(), clientId: c.id }))) toast('Saldo vencido dado de baja'); } }, 'Sí, dar de baja'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'No')]
          : h('button', { type: 'button', id: 'credit-wo', onclick: () => { confirming = 'wo-' + c.id; render(); } }, 'Dar de baja lo vencido')) : null) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', id: 'cli-resumen', 'aria-pressed': String(!!clientUI.stmt), onclick: () => { clientUI = { ...clientUI, stmt: !clientUI.stmt }; render(); } }, 'Resumen de cuenta'),
        null),
      clientUI.stmt ? statementBox(c) : null,
      (state.exchanges || []).some(x => x.clientId === c.id) ? h('details', { class: 'small' }, h('summary', null, 'Cambios'), h('ul', { style: 'margin:0;padding-left:20px' }, state.exchanges.filter(x => x.clientId === c.id).slice().reverse().map(x => h('li', null, fmtDate(x.date) + ' · ' + x.note)))) : null,
      null);
  }

  // Devolución de mercadería de un cliente (vive en Remitos → Devolución o cambio).
  function returnBox(c, u, done) {
    const ca = X.clientAccount(state, c.id);
    const policy = (state.policy && state.policy.refunds) || 'saldo';
    return h('div', { class: 'card flat', style: 'background:var(--surface-2)' }, h('strong', null, 'Devolución de mercadería'),
        ca.debt > 0 && !u.refund ? h('p', { class: 'small', id: 'ret-debt-note' }, 'Debe ' + C.formatMoney(ca.debt) + ': la devolución se descuenta de su deuda, empezando por el remito más viejo. Si sobra, queda a favor.') : null,
        h('p', { class: 'small muted' }, policy === 'saldo' ? 'Tu negocio no devuelve dinero: el importe queda como saldo a favor para la próxima compra.' : policy === 'dinero' ? 'Tu negocio devuelve el dinero.' : 'Elegí si queda a favor o se devuelve la plata.'),
        C.has(state, 'stock') && (state.articles || []).length ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { class: 'small', style: 'font-weight:600' }, '¿Qué devolvió? (vuelve al stock)'),
          scanBox({ id: 'ret-scan', placeholder: 'Escaneá o buscá el artículo', type: 'producto', onArticle: a => { u.items = u.items || []; const ex = u.items.find(x => x.articleId === a.id); if (ex) ex.qty++; else u.items.push({ articleId: a.id, qty: 1 }); render(); focusLater('ret-scan'); } }),
          (u.items || []).length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' }, h('tbody', null, u.items.map((x, i) => { const sp = V.salePrice(state, c.id, x.articleId);
            return h('tr', null, h('td', null, (articleById(x.articleId) || {}).name || '', h('div', { class: 'small muted' }, sp.fromRemito ? 'Precio al que se lo vendiste (remito ' + sp.remitoNumber + ')' : 'No encontré la venta: precio de lista')),
              h('td', { class: 'r num' }, String(x.qty)), h('td', { class: 'r' }, money(x.qty * sp.price)),
              h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar', onclick: () => { u.items.splice(i, 1); render(); } }, '×'))); })))) : null) : null,
        h('div', { class: 'grid2' },
          (u.items || []).length ? h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'small', style: 'font-weight:600' }, 'Importe de lo devuelto'), h('strong', { id: 'ret-total' }, C.formatMoney(u.items.reduce((t, x) => t + x.qty * V.salePrice(state, c.id, x.articleId).price, 0))))
            : h('label', { class: 'field', for: 'ret-amount' }, 'Importe de lo devuelto', h('input', { id: 'ret-amount', type: 'text', inputmode: 'decimal', class: 'money', value: u.amount, oninput: e => { u.amount = e.target.value; } })),
          h('label', { class: 'field', for: 'ret-reason' }, 'Motivo', h('input', { id: 'ret-reason', type: 'text', value: u.reason, placeholder: 'Talle, color, falla…', oninput: e => { u.reason = e.target.value; } }))),
        policy === 'ambas' ? h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!u.refund), onclick: () => { u.refund = false; render(); } }, 'Queda a favor'), h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.refund), onclick: () => { u.refund = true; render(); } }, 'Devolver la plata')) : null,
        u.refund ? [h('span', { class: 'small', style: 'font-weight:600' }, '¿De qué cuenta sale?'), accountChips(u.accountId, id => { u.accountId = id; render(); }, 'ret-acc')] : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ret-save', onclick: () => {
          const withItems = (u.items || []).length;
          const r = withItems ? V.returnGoods(state, { date: u.date, clientId: c.id, items: u.items, reason: C.cleanName(u.reason) ? 'Devolución: ' + u.reason : null, refund: u.refund, accountId: u.accountId })
            : X.registerReturn(state, { date: u.date, clientId: c.id, amount: u.amount, reason: u.reason, refund: u.refund, accountId: u.accountId });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; set(r.state); done(true);
          const amt = withItems ? r.amount : C.parseMoney(u.amount);
          toast((u.refund ? 'Devolución registrada' : r.applied ? 'Se descontaron ' + C.formatMoney(r.applied) + ' de su deuda' + (amt > r.applied ? ' y quedan ' + C.formatMoney(C.round2(amt - r.applied)) + ' a favor' : '') : 'Saldo a favor registrado') + (withItems ? '. Volvió al stock.' : ''));
        } }, 'Registrar'), h('button', { type: 'button', onclick: () => { flash = null; done(false); } }, 'Cancelar')));
  }

  // Devolución o cambio: un solo lugar (Remitos; si no usa remitos, desde Clientes).
  let devUI = { clientId: null, kind: null, from: null };
  function openDevol(clientId, from) {
    devUI = { clientId: clientId || null, kind: null, from: from || null };
    flash = null;
    if (C.has(state, 'deposito')) { remitoUI = { mode: 'devol' }; location.hash = '#remitos'; }
    else { clientUI = { mode: 'devol' }; location.hash = '#clientes'; }
    render(); scrollTop();
  }
  function viewDevolCambio() {
    const fromFicha = devUI.from && state.clients.some(x => x.id === devUI.from);
    const leave = () => { const f = devUI.from; devUI = { clientId: null, kind: null, from: null }; flash = null;
      if (remitoUI.mode === 'devol') remitoUI = { mode: 'list' }; if (clientUI.mode === 'devol') clientUI = { mode: 'list' };
      if (f && state.clients.some(x => x.id === f)) { clientUI = { mode: 'ficha', id: f }; location.hash = '#clientes'; }
      else if (C.has(state, 'deposito')) remitoUI = { mode: 'list' }; else clientUI = { mode: 'list' };
      render(); scrollTop(); };
    const c = devUI.clientId ? clientById(devUI.clientId) : null;
    const ca = c ? X.clientAccount(state, c.id) : null;
    const canCambio = C.has(state, 'stock') && (state.articles || []).length;
    const policy = (state.policy && state.policy.refunds) || 'saldo';
    const pickKind = k => { devUI = { ...devUI, kind: k, ret: k === 'devol' ? { amount: '', reason: '', refund: policy === 'dinero', accountId: null, date: today() } : null, exch: k === 'cambio' ? { in: [], out: [], date: today() } : null }; flash = null; render(); if (k === 'cambio') focusLater('ex-in'); };
    const done = ok => { if (ok) { devUI = { ...devUI, kind: null, ret: null, exch: null }; if (devUI.from) { leave(); return; } render(); } else { devUI = { ...devUI, kind: null, ret: null, exch: null }; render(); } };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'devol-back', onclick: leave }, fromFicha ? '← Volver a la ficha del cliente' : C.has(state, 'deposito') ? '← Volver a remitos' : '← Volver a clientes')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Devolución o cambio'), h('h1', null, c ? c.name : '¿De qué cliente?'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card' }, h('h3', null, 'Cliente'),
        c ? h('div', { class: 'row between', id: 'devol-cli' }, h('div', null, h('strong', null, c.name), h('div', { class: 'small muted' }, ca.debt > 0 ? 'Debe ' + C.formatMoney(ca.debt) : ca.credit > 0 ? 'Tiene ' + C.formatMoney(ca.credit) + ' a favor' : 'Al día')),
            !devUI.kind ? h('button', { type: 'button', id: 'devol-cambiar-cli', onclick: () => { devUI = { ...devUI, clientId: null }; render(); focusLater('devol-client'); } }, 'Cambiar') : null)
          : clientPicker({ id: 'devol-client', placeholder: 'Escribí el nombre del cliente', allowCreate: false, onPick: x => { devUI = { ...devUI, clientId: x.id }; render(); } })),
      c ? h('section', { class: 'card' }, h('h3', null, '¿Qué hace?'),
        h('div', { class: 'chips' },
          h('button', { type: 'button', id: 'devol-k-devol', class: 'chip toggle', 'aria-pressed': String(devUI.kind === 'devol'), onclick: () => pickKind('devol') }, 'Devuelve mercadería'),
          canCambio ? h('button', { type: 'button', id: 'devol-k-cambio', class: 'chip toggle', 'aria-pressed': String(devUI.kind === 'cambio'), onclick: () => pickKind('cambio') }, 'Cambia un artículo por otro') : null),
        devUI.kind === 'devol' && devUI.ret ? returnBox(c, devUI.ret, done) : null,
        devUI.kind === 'cambio' && devUI.exch ? exchangeBox(c, devUI.exch, done) : null,
        (state.exchanges || []).some(x => x.clientId === c.id) ? h('details', { class: 'small' }, h('summary', null, 'Cambios anteriores'), h('ul', { style: 'margin:0;padding-left:20px' }, state.exchanges.filter(x => x.clientId === c.id).slice().reverse().map(x => h('li', null, fmtDate(x.date) + ' · ' + x.note)))) : null) : null);
  }

  /* ---------- Depósito ---------- */
  let depUI = {};
  const shipById = id => (state.shipments || []).find(s => s.id === id);
  const shipPill = sh => h('span', { class: 'pill ' + ({ armando: 'pill-warn', listo: 'pill-ok', en_camino: 'pill-info', entregado: 'pill-ok', cancelado: 'pill-bad' }[sh.status]) }, D.STATUS[sh.status]);
  const personName = id => { const p = (state.people || []).find(x => x.id === id); return p ? p.name : '—'; };

  // Depósito: arriba «Para atender»; cada renglón abre su lista (con «Ocultar»). El buscador siempre a mano.
  const DEP_ST = [['armando', 'envío armándose', 'envíos armándose', 'warn'], ['listo', 'envío listo para salir', 'envíos listos para salir', 'info'], ['en_camino', 'envío en camino', 'envíos en camino', 'info'], ['entregado', 'envío entregado', 'envíos entregados', 'ok']];
  function viewDeposito() {
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Depósito'), h('h1', null, depUI.shipId ? 'Envío ' + (shipById(depUI.shipId) || {}).number : 'Pedidos y envíos')));
    if (depUI.shipId) return h('div', { class: 'page' }, head, flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null, depShipment());
    const pend = D.pendingDeliveries(state);
    const lim = (state.alerts && state.alerts.storedOrderDays) || 30;
    const old = pend.filter(p => p.days > lim).length;
    const ships = (state.shipments || []).filter(x => x.status !== 'cancelado');
    const byStatus = k => ships.filter(x => x.status === k);
    const recib = C.has(state, 'stock') ? CP.pending(state) : [];
    const open = depUI.open || null;
    const toggle = k => { depUI = { open: depUI.open === k ? null : k, q: depUI.q }; flash = null; render(); };
    const q = depUI.q || '';
    const listCard = (title, body) => h('section', { class: 'card', id: 'dep-open' }, h('div', { class: 'row between' }, h('h3', null, title), h('button', { type: 'button', id: 'dep-hide', onclick: () => { depUI = { q: depUI.q }; render(); } }, 'Ocultar')), body);
    const openTitle = open === 'pend' ? 'Pedidos sin entregar' : open === 'recibir' ? 'Compras por recibir' : open ? (DEP_ST.find(x => x[0] === open) || [, '', ''])[2].replace(/^./, c => c.toUpperCase()) : '';
    return h('div', { class: 'page' }, head,
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card', style: 'padding:14px' },
        h('input', { id: 'dep-q', type: 'search', placeholder: 'Buscar cliente, remito o envío', value: q, 'aria-label': 'Buscar en el depósito', oninput: e => { depUI = { ...depUI, q: e.target.value }; render(); } }),
        C.cleanName(q) ? depSearch(q) : null),
      h('section', { class: 'card', id: 'dep-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-dep-pend', old ? 'warn' : pend.length ? 'info' : 'ok', pend.length ? plural(pend.length, 'pedido sin entregar', 'pedidos sin entregar') + (old ? ' · ' + old + ' hace más de ' + lim + ' días' : '') : 'No hay pedidos sin entregar', old ? 'Conviene contactar a esos clientes.' : '', pend.length ? () => toggle('pend') : null, open === 'pend'),
          DEP_ST.map(([k, one, many, kind]) => { const n = byStatus(k).length; return k === 'entregado' ? (n ? alertRow('al-dep-' + k, 'ok', plural(n, one, many), 'Historial', () => toggle(k), open === k) : null)
            : alertRow('al-dep-' + k, n ? kind : 'ok', n ? plural(n, one, many) : 'Ningún ' + one, '', n ? () => toggle(k) : null, open === k); }),
          C.has(state, 'stock') ? alertRow('al-dep-recibir', recib.length ? 'info' : 'ok', recib.length ? plural(recib.length, 'compra por recibir', 'compras por recibir') : 'No hay compras esperando', '', recib.length ? () => toggle('recibir') : null, open === 'recibir') : null)),
      open === 'pend' ? listCard(openTitle, depPending(pend, lim)) : null,
      open && open !== 'pend' && open !== 'recibir' ? listCard(openTitle, depShipments(byStatus(open))) : null,
      open === 'recibir' ? listCard(openTitle, depRecibir()) : null);
  }

  // Resultados del buscador: pedidos y envíos que coinciden.
  function depSearch(q) {
    const n = C.normalizeText(q);
    const pend = D.pendingDeliveries(state).filter(p => C.normalizeText(clientNameOf(p.remito) + ' ' + p.remito.number).includes(n));
    const ships = (state.shipments || []).filter(x => x.status !== 'cancelado').filter(sh => { const c = clientById(sh.clientId); return C.normalizeText((c ? c.name + ' ' + (c.code || '') : '') + ' ' + sh.number + ' ' + sh.remitoIds.map(id => (state.remitos.find(r => r.id === id) || {}).number || '').join(' ')).includes(n); });
    if (!pend.length && !ships.length) return h('p', { class: 'muted small', id: 'dep-q-none' }, 'No encontré pedidos ni envíos con «' + q + '».');
    return h('div', { class: 'stack', id: 'dep-q-res', style: 'gap:10px' },
      pend.length ? [h('strong', { class: 'small' }, 'Pedidos sin entregar'), depPending(pend, (state.alerts && state.alerts.storedOrderDays) || 30)] : null,
      ships.length ? [h('strong', { class: 'small' }, 'Envíos'), depShipments(ships)] : null);
  }

  function startShipment(clientId) {
    const pend = D.pendingDeliveries(state).filter(p => p.remito.clientId === clientId && !p.shipment).map(p => p.remito.id);
    const r = D.createShipment(state, { clientId, remitoIds: pend });
    if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
    flash = null; depUI = { shipId: r.shipment.id, back: { open: depUI.open || null, q: depUI.q || '' } }; set(r.state); scrollTop(); toast('Envío ' + r.shipment.number + ' creado');
  }

  function depPending(list, lim) {
    return list.length ? h('div', { class: 'stack', style: 'gap:6px' }, h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
      h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', null, 'Remito'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Días'), h('th', null, 'Pago'), h('th', null, 'Envío'))),
      h('tbody', null, list.slice(0, 200).map(p => h('tr', null,
        h('td', null, clientNameOf(p.remito)), h('td', { class: 'num small' }, p.remito.number), h('td', { class: 'r num' }, p.remito.units == null ? '—' : String(p.remito.units)),
        h('td', { class: 'r' }, h('span', { class: p.days > lim ? 'pill pill-bad' : 'num' }, String(p.days))),
        h('td', null, p.due > 0 ? h('span', { class: 'pill pill-warn' }, 'Debe ' + C.formatMoney(p.due)) : h('span', { class: 'pill pill-ok' }, 'Pago')),
        h('td', null, p.shipment ? h('button', { type: 'button', class: 'icon', onclick: () => openShipment(p.shipment.id) }, p.shipment.number + ' · ' + D.STATUS[p.shipment.status])
          : h('button', { type: 'button', class: 'icon primary', onclick: () => startShipment(p.remito.clientId) }, 'Armar envío'))))))),
      list.length > 200 ? h('p', { class: 'small muted' }, 'Se muestran 200 de ' + list.length + '. Usá el buscador para encontrar los demás.') : null) : h('p', { class: 'muted small' }, 'No hay pedidos pendientes de entrega.');
  }

  // Abre un envío y recuerda qué lista estaba abierta para volver.
  function openShipment(id) { depUI = { shipId: id, back: { open: depUI.open || null, q: depUI.q || '' } }; flash = null; render(); scrollTop(); }

  function depShipments(list) {
    const ord = ['armando', 'listo', 'en_camino', 'entregado'];
    const shown = list.slice().sort((a, b) => ord.indexOf(a.status) - ord.indexOf(b.status) || b.number.localeCompare(a.number));
    return shown.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
      h('thead', null, h('tr', null, h('th', null, 'Envío'), h('th', null, 'Cliente'), h('th', null, 'Cómo sale'), h('th', { class: 'r' }, 'Remitos'), h('th', null, 'Estado'))),
      h('tbody', null, shown.slice(0, 200).map(sh => { const c = clientById(sh.clientId); return h('tr', { tabindex: '0', onclick: () => openShipment(sh.id), onkeydown: e => { if (e.key === 'Enter') openShipment(sh.id); } },
        h('td', { class: 'num small' }, sh.number), h('td', null, c ? c.name : '—'), h('td', { class: 'small' }, sh.method || h('span', { class: 'muted' }, 'Sin definir')), h('td', { class: 'r num' }, String(sh.remitoIds.length)), h('td', null, shipPill(sh))); })))) : h('p', { class: 'muted small' }, 'No hay envíos.');
  }

  function depShipment() {
    const sh = shipById(depUI.shipId);
    if (!sh) { depUI = {}; return h('p', { class: 'muted' }, 'Ese envío ya no está.'); }
    const c = clientById(sh.clientId);
    const inf = D.shipmentInfo(state, sh);
    const bl = D.blockers(state, sh);
    const editable = sh.status === 'armando' || sh.status === 'listo';
    const up = patch => apply(D.updateShipment(state, sh.id, patch));
    const others = D.pendingDeliveries(state).filter(p => p.remito.clientId === sh.clientId && !p.shipment);
    const methods = [...(state.shipping || []).map(x => x.name), ...(state.pickupPoints || []).map(x => 'Retiro: ' + x.name)];
    if (!methods.some(m => /retiro/i.test(m))) methods.push('Retiro en el local');
    const pick = (list, sel, on) => list.length ? h('div', { class: 'chips' }, list.map(x => h('button', { type: 'button', class: 'chip toggle', disabled: !editable, 'aria-pressed': String(sel === x.id), onclick: () => on(x.id) }, x.name))) : h('p', { class: 'muted small' }, 'Cargá las personas en Configuración → Quiénes trabajan.');
    const pickup = D.isPickup(state, sh.method);
    const onRoute = sh.method && /moto|cadete|mensaj/i.test(sh.method);
    const disp = depUI.disp || { cost: '', accountId: 'acc_efectivo' };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'sh-back', onclick: () => { depUI = { ...(depUI.back || {}) }; flash = null; render(); scrollTop(); } }, '← Volver al depósito'), shipPill(sh)),
      h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, c ? c.name : '—'), h('span', { class: 'small muted' }, [c && c.locality, c && c.address].filter(Boolean).join(' · ') || 'Sin dirección cargada')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Remito'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'), h('th', null, 'Pago'), h('th', null, ''))),
          h('tbody', null, inf.remitos.map(r => { const b = X.remitoBalance(state, r); return h('tr', null, h('td', { class: 'num small' }, r.number), h('td', { class: 'r num' }, r.units == null ? '—' : String(r.units)), h('td', { class: 'r' }, money(r.total)),
            h('td', null, r.status === 'anulado' ? h('span', { class: 'pill pill-bad' }, 'Anulado') : b.due ? h('span', { class: 'pill pill-warn' }, 'Debe ' + C.formatMoney(b.due)) : h('span', { class: 'pill pill-ok' }, 'Pago')),
            h('td', { class: 'r' }, editable && sh.remitoIds.length > 1 ? h('button', { type: 'button', class: 'icon', onclick: () => up({ remitoIds: sh.remitoIds.filter(x => x !== r.id) }) }, 'Sacar') : null)); })))),
        editable && others.length ? h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Otros pedidos del cliente:'), others.map(p => h('button', { type: 'button', class: 'chip toggle', onclick: () => up({ remitoIds: [...sh.remitoIds, p.remito.id] }) }, '+ ' + p.remito.number))) : null),
      state.pendingFlow && state.pendingFlow.shipmentId === sh.id && sh.status === 'armando' ? h('div', { class: 'msg info row between', id: 'sh-pf' }, h('span', null, h('strong', null, 'Para terminar la gestión: '), 'completá quién preparó, quién controló, bolsas, unidades y control físico, y tocá «Marcar listo para salir».'),
        h('button', { type: 'button', id: 'sh-pf-later', onclick: () => { depUI = { ...(depUI.back || {}) }; set({ ...state, pendingFlow: null }); toast('Queda como «envío armándose»: lo retomás cuando quieras.'); } }, 'Dejarlo para después')) : null,
      h('section', { class: 'card' }, h('h3', null, 'Fecha de entrega'), h('input', { id: 'sh-date', type: 'date', style: 'max-width:220px', disabled: !editable, value: sh.deliveryDate || '', onchange: e => up({ deliveryDate: e.target.value || null }) })),
      h('section', { class: 'card' }, h('h3', null, 'Cómo sale'),
        h('div', { class: 'chips' }, methods.map(m => h('button', { type: 'button', class: 'chip toggle', disabled: !editable, 'aria-pressed': String(sh.method === m), onclick: () => up({ method: m }) }, m)))),
      h('section', { class: 'card' }, h('h3', null, 'Preparación y control'),
        h('div', { class: 'grid2' },
          h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Preparó'), !sh.preparedBy && sh.preparedByName && !editable ? h('p', null, sh.preparedByName) : pick(state.people || [], sh.preparedBy, id => up({ preparedBy: id }))),
          h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Controló'), !sh.checkedBy && sh.checkedByName && !editable ? h('p', null, sh.checkedByName) : pick(state.people || [], sh.checkedBy, id => up({ checkedBy: id })))),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'sh-bags' }, 'Bolsas', h('input', { id: 'sh-bags', type: 'text', inputmode: 'numeric', class: 'money', disabled: !editable, value: sh.bags == null ? '' : String(sh.bags), onchange: e => up({ bags: e.target.value }) })),
          h('label', { class: 'field', for: 'sh-units' }, 'Unidades contadas', h('span', { class: 'hint' }, inf.expectedUnits == null ? 'Sin dato en los remitos' : 'Según remitos: ' + inf.expectedUnits),
            h('input', { id: 'sh-units', type: 'text', inputmode: 'numeric', class: 'money', disabled: !editable, value: sh.unitsCounted == null ? '' : String(sh.unitsCounted), onchange: e => up({ unitsCounted: e.target.value }) }))),
        h('button', { type: 'button', id: 'sh-physical', class: 'chip toggle', disabled: !editable, 'aria-pressed': String(!!sh.physicalOk), onclick: () => up({ physicalOk: !sh.physicalOk }) }, sh.physicalOk ? '✓ Control físico hecho' : 'Control físico hecho')),
      h('section', { class: 'card' }, h('h3', null, 'Cobro y envío'),
        inf.due > 0 ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', null, 'Falta pagar ', h('strong', null, C.formatMoney(inf.due)), '.'),
          h('div', { class: 'row' }, h('button', { type: 'button', id: 'sh-collect', class: 'chip toggle', disabled: !editable, 'aria-pressed': String(!!sh.collect), onclick: () => up({ collect: !sh.collect }) }, 'Cobra en destino'),
            h('button', { type: 'button', onclick: () => { cobroForm = newCobro(sh.clientId); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); } }, 'Registrar el pago en Caja'))) : h('p', null, h('span', { class: 'pill pill-ok' }, 'Pagado'), ' Puede salir.'),
        pickup ? null : h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Costo del envío para el cliente'),
          h('div', { class: 'chips' }, [['sin_cargo', 'No se cobra'], ['incluido', 'Ya lo pagó con la transferencia'], ['bonificado', 'Bonificado'], ['destino', 'Cobrar en destino']].map(([k, l]) =>
            h('button', { type: 'button', class: 'chip toggle', disabled: !editable, 'aria-pressed': String(sh.shipCharge === k), onclick: () => up({ shipCharge: k }) }, l))),
          sh.shipCharge === 'destino' ? h('label', { class: 'field', for: 'sh-shipamt', style: 'max-width:240px' }, 'Importe del envío', h('input', { id: 'sh-shipamt', type: 'text', inputmode: 'decimal', class: 'money', disabled: !editable, value: sh.shipAmount ? C.formatMoney(sh.shipAmount).replace('$ ', '') : '', onchange: e => up({ shipAmount: e.target.value }) })) : null),
        sh.extraCharge ? h('div', { class: 'msg warn' }, 'Por una entrega fallida, el cliente tiene que pagar ' + C.formatMoney(sh.extraCharge) + ' más.') : null,
        inf.toCollect > 0 ? h('div', { class: 'msg info' }, 'El mensajero tiene que cobrar ', h('strong', null, C.formatMoney(inf.toCollect)), ' en destino.') : null),
      sh.attempts.length ? h('section', { class: 'card' }, h('h3', null, 'Intentos de entrega'), sh.attempts.map(a => h('div', { class: 'small' }, fmtDate(a.date) + ' · ' + (a.result === 'entregado' ? 'Entregado' : 'No entregado: ' + a.reason + (a.chargeClient ? ' (lo paga el cliente)' : ''))))) : null,
      sh.status === 'armando' ? h('section', { class: 'card' },
        bl.length ? h('div', { class: 'msg warn' }, h('strong', null, 'Todavía no puede salir:'), h('ul', { style: 'margin:6px 0 0;padding-left:18px' }, bl.map(x => h('li', null, x)))) : h('div', { class: 'msg info' }, 'Todo controlado.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sh-ready', disabled: bl.length > 0, onclick: () => { const r = D.markReady(state, sh.id); if (r.ok && state.pendingFlow && state.pendingFlow.shipmentId === sh.id) r.state = { ...r.state, pendingFlow: null }; if (apply(r)) toast(onRoute ? 'Listo para salir. Gestión terminada: queda para la hoja de ruta.' : 'Listo para salir. Gestión terminada.'); } }, 'Marcar listo para salir'),
          confirming === 'shc-' + sh.id ? null : h('button', { type: 'button', class: 'danger', id: 'sh-cancel', onclick: () => { confirming = 'shc-' + sh.id; shCancelWhy = ''; render(); } }, 'Cancelar envío')),
        confirming === 'shc-' + sh.id ? h('div', { class: 'confirm', id: 'sh-cancel-box' }, h('strong', null, '¿Por qué se cancela?'),
          h('div', { class: 'chips' }, ['El cliente ya no lo quiere', 'Lo retira en persona', 'Error de carga', 'Falta mercadería'].map(m => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(shCancelWhy === m), onclick: () => { shCancelWhy = m; render(); } }, m))),
          h('input', { id: 'sh-cancel-why', type: 'text', placeholder: 'U otro motivo (opcional)', value: shCancelWhy, 'aria-label': 'Motivo', oninput: e => { shCancelWhy = e.target.value; } }),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'sh-cancel-yes', onclick: () => { confirming = null; const r = D.cancelShipment(state, sh.id, { reason: shCancelWhy }); if (r.ok && state.pendingFlow && state.pendingFlow.shipmentId === sh.id) r.state = { ...r.state, pendingFlow: null }; if (apply(r)) { depUI = { ...(depUI.back || {}) }; render(); toast('Envío cancelado'); } } }, 'Sí, cancelar el envío'),
            h('button', { type: 'button', id: 'sh-cancel-no', onclick: () => { confirming = null; render(); } }, 'No'))) : null) : null,
      sh.status === 'listo' ? h('section', { class: 'card' },
        pickup ? [h('p', null, 'Cuando el cliente lo retire, marcalo como entregado.'), inf.toCollect ? h('p', { class: 'small muted' }, 'Si paga al retirar, registrá el cobro en Caja.') : null,
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sh-pickup', onclick: () => { if (apply(D.dispatch(state, sh.id, { date: today(), delivered: true }))) toast('Entregado'); } }, 'Entregado en el local'))]
          : sh.routeId && routeById(sh.routeId) ? [h('p', { id: 'sh-in-route' }, 'Está en la ', h('strong', null, routeLabel(routeById(sh.routeId))), '.'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sh-go-route', onclick: () => { logUI = { routeId: sh.routeId }; location.hash = '#logistica'; } }, 'Ver la hoja'),
              h('button', { type: 'button', id: 'sh-out-route', onclick: () => { if (apply(D.removeFromRoute(state, sh.routeId, sh.id))) toast('Sacado de la hoja'); } }, 'Sacar de la hoja'))]
          : onRoute || (state.routes || []).some(r => r.status === 'armando') ? [h('p', null, 'Sale en moto o con mensajero: sumalo a una hoja de ruta.'),
            h('div', { class: 'stack', style: 'gap:8px' }, (state.routes || []).filter(r => r.status === 'armando').map(rt => h('button', { type: 'button', class: 'primary', id: 'sh-add-' + rt.id, onclick: () => { if (apply(D.addToRoute(state, rt.id, [sh.id]))) toast('Sumado a la ' + rt.number); } }, 'Sumar a la ' + routeLabel(rt))),
              h('div', { class: 'row' }, h('button', { type: 'button', id: 'sh-new-route', onclick: () => { logUI = {}; location.hash = '#logistica'; } }, (state.routes || []).some(r => r.status === 'armando') ? 'Armar otra hoja en Logística' : 'Armar la hoja de ruta en Logística'))),
            onRoute ? null : h('p', { class: 'small muted' }, 'Si sale por correo o transporte, confirmá la salida abajo.')]
          : null,
        pickup || sh.routeId || onRoute ? null : [h('p', null, 'Confirmá la salida. Si el envío tiene costo, pasa a Caja como gasto de envío.'),
            h('div', { class: 'grid2' }, h('label', { class: 'field', for: 'sh-cost' }, 'Costo del envío', h('span', { class: 'hint' }, 'Lo que pagás al correo o transporte'), h('input', { id: 'sh-cost', type: 'text', inputmode: 'decimal', class: 'money', value: disp.cost, oninput: e => { disp.cost = e.target.value; depUI.disp = disp; } }))),
            h('span', { class: 'small', style: 'font-weight:600' }, '¿De qué cuenta sale?'), accountChips(disp.accountId, id => { depUI = { ...depUI, disp: { ...disp, accountId: id } }; render(); }, 'sh-acc'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sh-dispatch', onclick: () => { if (apply(D.dispatch(state, sh.id, { date: today(), cost: disp.cost, accountId: disp.accountId }))) toast('Salida confirmada'); } }, 'Confirmar salida'))]) : null,
      sh.status === 'en_camino' && !sh.routeId ? h('section', { class: 'card' }, h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'sh-delivered', onclick: () => { if (apply(D.markDelivered(state, sh.id, today()))) toast('Entregado'); } }, 'Marcar entregado'))) : null,
      sh.status === 'en_camino' && sh.routeId ? h('div', { class: 'msg info' }, 'Está en la ' + (routeById(sh.routeId) || {}).number + ', en la calle. Se marca entregado al rendir la hoja en Logística.') : null);
  }

  /* ---------- Logística ---------- */
  let logUI = {};
  const courierById = id => (state.couriers || []).find(c => c.id === id);
  const routeById = id => (state.routes || []).find(r => r.id === id);
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const saleTxt = d => d === today() ? 'hoy' : 'el ' + DIAS[new Date(d + 'T12:00:00').getDay()] + ' ' + fmtDate(d);
  const routeLabel = rt => rt.number + ' de ' + ((courierById(rt.courierId) || {}).name || 'sin mensajero') + ' (sale ' + saleTxt(rt.date) + ')';
  const ROUTE_ST = { armando: ['Armándose', 'pill-warn'], en_calle: ['En la calle', 'pill-info'], rendida: ['Rendida', 'pill-ok'] };
  const routePill = rt => { const st = ROUTE_ST[rt.status] || ['—', '']; return h('span', { class: 'pill ' + st[1] }, st[0]); };

  function viewLogistica() {
    const u = logUI;
    const head = (title, extra) => h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Logística'), h('h1', null, title)), extra || null);
    const fl = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    const back = (id, label) => h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id, onclick: () => { logUI = { ...(u.back || {}) }; flash = null; render(); scrollTop(); } }, label));
    if (u.view === 'mensajeros') return h('div', { class: 'page' }, head('Mensajeros y tarifas'), back('cour-back', '← Volver a logística'), fl, logCouriers());
    if (u.routeId && routeById(u.routeId)) return h('div', { class: 'page' }, head('Hoja de ruta ' + routeById(u.routeId).number), back('rt-back', '← Volver a logística'), fl, logRouteView(routeById(u.routeId)));
    const couriers = state.couriers || [];
    const courBtn = h('button', { type: 'button', id: 'log-cour', onclick: () => { logUI = { view: 'mensajeros', back: { open: u.open } }; flash = null; render(); scrollTop(); } }, 'Mensajeros y tarifas');
    if (!couriers.length) return h('div', { class: 'page' }, head('Mensajeros y rutas', courBtn), fl,
      h('div', { class: 'empty' }, h('h3', null, 'Primero cargá un mensajero'), h('p', null, 'Con su tarifario por zona, Cadelo calcula cuánto le pagás en cada hoja de ruta.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => { logUI = { view: 'mensajeros' }; render(); } }, 'Cargar mensajero'))));
    const routes = (state.routes || []).slice().reverse();
    const byRt = k => routes.filter(r => r.status === k);
    const listos = D.readyWithoutRoute(state);
    const open = u.open || null;
    const toggle = k => { logUI = { ...u, open: open === k ? null : k }; flash = null; render(); };
    const listCard = (title, body) => h('section', { class: 'card', id: 'log-open' }, h('div', { class: 'row between' }, h('h3', null, title), h('button', { type: 'button', id: 'log-hide', onclick: () => { logUI = { ...u, open: null }; render(); } }, 'Ocultar')), body);
    const arm = byRt('armando'), calle = byRt('en_calle'), hist = byRt('rendida');
    const titles = { listos: 'Envíos listos sin hoja', armando: 'Hojas armándose', en_calle: 'Hojas en la calle', rendida: 'Hojas rendidas' };
    return h('div', { class: 'page' }, head('Mensajeros y rutas', courBtn), fl,
      h('section', { class: 'card', id: 'log-alerts' }, h('h3', null, 'Para atender'),
        h('div', { class: 'alert-list' },
          alertRow('al-log-listos', listos.length ? 'warn' : 'ok', listos.length ? plural(listos.length, 'envío listo sin hoja', 'envíos listos sin hoja') : 'No hay envíos listos esperando', listos.length ? 'Sumalos a una hoja de ruta.' : '', listos.length ? () => toggle('listos') : null, open === 'listos'),
          alertRow('al-log-armando', arm.length ? 'info' : 'ok', arm.length ? plural(arm.length, 'hoja armándose', 'hojas armándose') : 'Ninguna hoja armándose', '', arm.length ? () => toggle('armando') : null, open === 'armando'),
          alertRow('al-log-en_calle', calle.length ? 'warn' : 'ok', calle.length ? plural(calle.length, 'hoja en la calle', 'hojas en la calle') : 'Ninguna hoja en la calle', calle.length ? 'Falta rendirlas.' : '', calle.length ? () => toggle('en_calle') : null, open === 'en_calle'),
          hist.length ? alertRow('al-log-rendida', 'ok', plural(hist.length, 'hoja rendida', 'hojas rendidas'), 'Historial', () => toggle('rendida'), open === 'rendida') : null)),
      logNewRoute(couriers),
      open === 'listos' ? listCard(titles.listos, logListos(listos, arm)) : null,
      open && open !== 'listos' ? listCard(titles[open], logRouteList(byRt(open))) : null);
  }

  // Abrir hoja: una sola por mensajero y día de salida.
  function logNewRoute(couriers) {
    const u = logUI;
    const courierId = (u.nr && u.nr.courierId) || couriers[0].id;
    const date = (u.nr && u.nr.date) || today();
    const exist = (state.routes || []).find(r => r.status === 'armando' && r.courierId === courierId && r.date === date);
    const setNr = patch => { logUI = { ...u, nr: { courierId, date, ...patch } }; render(); };
    return h('section', { class: 'card', id: 'log-new' }, h('h3', null, 'Armar hoja de ruta'),
      h('p', { class: 'small muted' }, 'Elegí el mensajero y el día que sale. Después le vas sumando envíos, aunque los prepares en días distintos.'),
      h('div', { class: 'chips' }, couriers.map(c => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(c.id === courierId), onclick: () => setNr({ courierId: c.id }) }, c.name))),
      h('label', { class: 'field', for: 'rt-date', style: 'max-width:220px' }, 'Sale el', h('input', { id: 'rt-date', type: 'date', value: date, onchange: e => setNr({ date: e.target.value || today() }) })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rt-open', onclick: () => {
        const r = D.openRoute(state, { date, courierId });
        if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
        flash = null; logUI = { routeId: r.route.id, back: { open: u.open } };
        if (r.existed) { render(); toast('Ya estaba abierta: ' + r.route.number); } else { set(r.state); toast('Hoja ' + r.route.number + ' abierta'); }
        scrollTop();
      } }, exist ? 'Ir a la ' + exist.number + ' (ya está abierta)' : 'Abrir hoja de ruta')));
  }

  function logListos(listos, arm) {
    const add = (rtId, shId) => { if (apply(D.addToRoute(state, rtId, [shId]))) toast('Sumado a la ' + routeById(rtId).number); };
    return h('div', { class: 'stack', style: 'gap:10px' },
      arm.length ? null : h('p', { class: 'small muted' }, 'No hay hojas armándose: abrí una arriba y sumalos.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Cobrar'), h('th', null, ''))),
        h('tbody', null, listos.map(sh => { const c = clientById(sh.clientId); const inf = D.shipmentInfo(state, sh);
          return h('tr', null,
            h('td', null, h('strong', null, c ? c.name : '—'), h('div', { class: 'small muted' }, [sh.number, c && c.locality, sh.method].filter(Boolean).join(' · '))),
            h('td', { class: 'r' }, inf.toCollect ? money(inf.toCollect) : h('span', { class: 'pill pill-ok' }, 'Pago')),
            h('td', { class: 'r' }, arm.map(rt => h('button', { type: 'button', class: 'icon', id: 'ls-add-' + sh.id + '-' + rt.id, onclick: () => add(rt.id, sh.id) }, '+ ' + rt.number + ' ' + ((courierById(rt.courierId) || {}).name || ''))))); })))));
  }

  function logRouteList(list) {
    const go = rt => { logUI = { routeId: rt.id, back: { open: logUI.open } }; flash = null; render(); scrollTop(); };
    return h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
      h('thead', null, h('tr', null, h('th', null, 'Hoja'), h('th', null, 'Sale'), h('th', null, 'Mensajero'), h('th', { class: 'r' }, 'Entregas'), h('th', null, 'Estado'), h('th', null, ''))),
      h('tbody', null, list.slice(0, 60).map(rt => h('tr', null,
        h('td', { class: 'num small', style: 'white-space:nowrap' }, rt.number), h('td', { class: 'num small', style: 'white-space:nowrap' }, fmtDate(rt.date)), h('td', null, (courierById(rt.courierId) || {}).name || '—'),
        h('td', { class: 'r num' }, String(rt.shipmentIds.length)), h('td', null, routePill(rt)),
        h('td', { class: 'r', style: 'white-space:nowrap' }, h('button', { type: 'button', class: 'icon primary', id: 'rt-ver-' + rt.id, onclick: () => go(rt) }, rt.status === 'en_calle' ? 'Ver y rendir' : 'Ver')))))));
  }

  function logRouteView(rt) {
    const cour = courierById(rt.courierId);
    const sum = D.routeSummary(state, rt);
    const head = h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', { style: 'white-space:nowrap' }, rt.number), routePill(rt)),
      h('p', null, (cour ? cour.name : 'Sin mensajero') + ' · sale ' + saleTxt(rt.date)));
    const shipRows = (removable) => sum.shipments.map(sh => { const c = clientById(sh.clientId); const inf = D.shipmentInfo(state, sh);
      const price = sh.courierCost != null ? sh.courierCost : D.rateFor(cour, c && c.locality);
      return h('tr', null,
        h('td', null, h('strong', null, c ? c.name : '—'), h('div', { class: 'small muted' }, [c && c.address, c && c.locality].filter(Boolean).join(' · ') || 'Sin dirección')),
        h('td', { class: 'r num' }, String(sh.bags || '—')),
        h('td', { class: 'r' }, inf.toCollect ? money(inf.toCollect) : h('span', { class: 'pill pill-ok' }, 'Pago')),
        h('td', { class: 'r' }, price == null ? h('span', { class: 'pill pill-warn' }, 'Sin tarifa') : money(price)),
        removable ? h('td', { class: 'r' }, h('button', { type: 'button', class: 'icon', id: 'rt-rm-' + sh.id, onclick: () => { if (apply(D.removeFromRoute(state, rt.id, sh.id))) toast('Sacado de la hoja'); } }, 'Sacar')) : null); });
    let pay = 0; for (const sh of sum.shipments) { const c = clientById(sh.clientId); const p = sh.courierCost != null ? sh.courierCost : D.rateFor(cour, c && c.locality); pay += p || 0; }
    pay = C.round2(pay);
    const table = (removable) => sum.shipments.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
      h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Bolsas'), h('th', { class: 'r' }, 'Cobrar'), h('th', { class: 'r' }, 'Pago al mensajero'), removable ? h('th', null, '') : null)),
      h('tbody', null, shipRows(removable)),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, ''), h('td', { class: 'r' }, money(sum.toCollect)), h('td', { class: 'r' }, money(pay)), removable ? h('td', null, '') : null)))) : h('p', { class: 'muted', id: 'rt-empty' }, 'Todavía no tiene envíos.');
    const bring = sum.shipments.length ? h('div', { class: 'msg info' }, 'El mensajero cobra ', h('strong', null, C.formatMoney(sum.toCollect)), ', se queda con su pago de ', h('strong', null, C.formatMoney(pay)), C.round2(sum.toCollect - pay) >= 0 ? ' y trae ' : ' y a la vuelta le pagás ', h('strong', null, C.formatMoney(Math.abs(C.round2(sum.toCollect - pay)))), '.') : null;

    if (rt.status === 'armando') {
      const listos = D.readyWithoutRoute(state);
      const sel = (logUI.sel && logUI.selFor === rt.id) ? logUI.sel : [];
      return h('div', { class: 'stack', style: 'gap:16px' }, head,
        h('section', { class: 'card', id: 'rt-ships' }, h('h3', null, 'Envíos en la hoja'), table(true), bring),
        h('section', { class: 'card', id: 'rt-sumar' }, h('h3', null, 'Sumar envíos listos'),
          listos.length ? [h('div', { class: 'stack', style: 'gap:6px' }, listos.map(sh => { const c = clientById(sh.clientId); const on = sel.includes(sh.id);
              return h('label', { class: 'row', style: 'gap:10px;align-items:center' }, h('input', { type: 'checkbox', id: 'rt-sel-' + sh.id, checked: on, style: 'width:auto', onchange: e => { logUI = { ...logUI, selFor: rt.id, sel: e.target.checked ? [...sel, sh.id] : sel.filter(x => x !== sh.id) }; render(); } }),
                h('span', null, h('strong', null, c ? c.name : '—'), h('span', { class: 'small muted' }, ' · ' + [sh.number, c && c.locality].filter(Boolean).join(' · ')))); })),
            h('div', { class: 'row' }, h('button', { type: 'button', id: 'rt-sel-all', onclick: () => { logUI = { ...logUI, selFor: rt.id, sel: listos.map(x => x.id) }; render(); } }, 'Marcar todos'),
              h('button', { type: 'button', class: 'primary', id: 'rt-add', disabled: !sel.length, onclick: () => { if (apply(D.addToRoute(state, rt.id, sel))) { logUI = { ...logUI, sel: [] }; render(); toast(plural(sel.length, 'envío sumado', 'envíos sumados')); } } }, 'Sumar a la hoja'))]
            : h('p', { class: 'muted small' }, 'No hay envíos listos sin hoja. Cuando marques uno como listo en Depósito, te ofrece sumarlo acá.')),
        h('section', { class: 'card' }, h('h3', null, '¿Ya sale?'),
          h('p', { class: 'small muted' }, 'Al tocar «Salió», los envíos pasan a «En camino» y la hoja queda en la calle para descargar la imagen y después rendir.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rt-depart', disabled: !sum.shipments.length, onclick: () => {
              const r = D.departRoute(state, rt.id, rt.date < today() ? today() : rt.date);
              if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
              flash = null; set(r.state); toast(rt.number + ' en la calle'); } }, 'Salió'),
            confirming === 'rt-' + rt.id ? null : h('button', { type: 'button', class: 'danger', id: 'rt-del', onclick: () => { confirming = 'rt-' + rt.id; render(); } }, 'Borrar hoja')),
          confirming === 'rt-' + rt.id ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar la ' + rt.number + '?'), h('span', { class: 'small' }, 'Los envíos vuelven a «listos sin hoja».'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'rt-del-yes', onclick: () => { confirming = null; const r = D.deleteRoute(state, rt.id); if (r.ok) { logUI = { ...(logUI.back || {}) }; set(r.state); toast('Hoja borrada'); } else { flash = { kind: 'error', text: r.error }; render(); } } }, 'Sí, borrar'),
              h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar'))) : null));
    }
    if (rt.status === 'en_calle') {
      return h('div', { class: 'stack', style: 'gap:16px' }, head,
        h('section', { class: 'card' }, h('h3', null, 'Envíos'), table(false), bring,
          h('div', { class: 'row' }, logUI.settle ? null : h('button', { type: 'button', class: 'primary', id: 'rt-settle', onclick: () => { logUI = { ...logUI, settle: true }; render(); } }, 'Rendir'))),
        logUI.settle ? null : routeSendCard(rt),
        logUI.settle ? logSettle(rt) : routePreview(rt));
    }
    const st = rt.settlement;
    return h('div', { class: 'stack', style: 'gap:16px' }, head,
      h('section', { class: 'card' }, h('h3', null, 'Envíos'), table(false)),
      st ? h('section', { class: 'card', id: 'rt-rendida' }, h('h3', null, 'Rendición del ' + fmtDate(st.date)), h('table', { class: 'list' }, h('tbody', null,
        h('tr', null, h('td', null, 'Cobró'), h('td', { class: 'r' }, money(st.collected))),
        h('tr', null, h('td', null, 'Su pago'), h('td', { class: 'r' }, money(st.courierPay))),
        h('tr', null, h('td', null, 'Tenía que traer'), h('td', { class: 'r' }, money(st.shouldBring))),
        h('tr', null, h('td', null, 'Trajo'), h('td', { class: 'r' }, money(st.brought))),
        h('tr', null, h('td', null, 'Diferencia'), h('td', { class: 'r' }, st.diff === 0 ? 'Coincide' : h('span', { class: st.diff < 0 ? 'neg' : 'pos' }, C.formatMoney(st.diff))))))) : null,
      routePreview(rt));
  }

  function logCouriers() {
    const add = () => {
      const n = document.getElementById('cour-name').value, p = document.getElementById('cour-price').value, ph = document.getElementById('cour-phone').value;
      if (ph.trim() && !R.whatsappLink(ph, 'x')) { flash = { kind: 'error', text: 'Revisá el celular: con característica, por ejemplo 11 2345-6789.' }; render(); return; }
      if (apply(D.addCourier(state, { name: n, defaultPrice: p, phone: ph }))) toast('Mensajero agregado');
    };
    return h('div', { class: 'stack', style: 'gap:16px' },
      (state.couriers || []).map(c => {
        const draftRates = (logUI.rates && logUI.rates[c.id]) || c.rates.map(r => ({ zone: r.zone, price: C.formatMoney(r.price).replace('$ ', '') }));
        const setDraft = rates => { logUI = { ...logUI, rates: { ...(logUI.rates || {}), [c.id]: rates } }; };
        return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, c.name), h('span', { class: 'small muted' }, plural(c.rates.length, 'zona', 'zonas'))),
          h('label', { class: 'field', for: 'cph-' + c.id, style: 'max-width:280px' }, 'Celular (WhatsApp)', h('span', { class: 'hint' }, 'Para mandarle la hoja de ruta directo a su chat'),
            h('input', { id: 'cph-' + c.id, type: 'tel', inputmode: 'tel', value: c.phone || '', placeholder: '11 2345-6789', onchange: e => {
              const v = e.target.value; if (v.trim() && !R.whatsappLink(v, 'x')) { flash = { kind: 'error', text: 'Revisá el celular: con característica, por ejemplo 11 2345-6789.' }; render(); return; }
              if (apply(D.setCourier(state, c.id, { phone: v }))) toast(v.trim() ? 'Celular guardado' : 'Celular borrado'); } })),
          h('label', { class: 'field', for: 'cp-' + c.id, style: 'max-width:280px' }, 'Precio general por entrega', h('span', { class: 'hint' }, 'Si la zona no está en el tarifario. Vacío = preguntar'),
            h('input', { id: 'cp-' + c.id, type: 'text', inputmode: 'decimal', class: 'money', value: c.defaultPrice == null ? '' : C.formatMoney(c.defaultPrice).replace('$ ', ''), onchange: e => { if (apply(D.setCourier(state, c.id, { defaultPrice: e.target.value }))) toast('Guardado'); } })),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' }, h('thead', null, h('tr', null, h('th', null, 'Zona o localidad'), h('th', { class: 'r' }, 'Precio por entrega'), h('th', null, ''))),
            h('tbody', null, draftRates.map((r, i) => h('tr', null,
              h('td', null, h('input', { id: 'rz-' + c.id + '-' + i, type: 'text', value: r.zone, placeholder: 'Caballito, CABA, Zona Sur…', 'aria-label': 'Zona', oninput: e => { r.zone = e.target.value; setDraft(draftRates); } })),
              h('td', { style: 'width:180px' }, h('input', { id: 'rp-' + c.id + '-' + i, type: 'text', inputmode: 'decimal', class: 'money', value: r.price, 'aria-label': 'Precio', oninput: e => { r.price = e.target.value; setDraft(draftRates); } })),
              h('td', { class: 'r', style: 'width:44px' }, h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar zona', onclick: () => { setDraft(draftRates.filter((_, j) => j !== i)); render(); } }, '×'))))))),
          h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { setDraft([...draftRates, { zone: '', price: '' }]); render(); focusLater('rz-' + c.id + '-' + draftRates.length); } }, '+ Agregar zona'),
            h('button', { type: 'button', class: 'primary', id: 'save-rates-' + c.id, onclick: () => { if (apply(D.setCourier(state, c.id, { rates: draftRates }))) { const r2_ = { ...(logUI.rates || {}) }; delete r2_[c.id]; logUI = { ...logUI, rates: r2_ }; render(); toast('Tarifario guardado'); } } }, 'Guardar tarifario')),
          h('p', { class: 'muted small' }, 'Los precios cambian con la inflación: actualizalos acá cuando el mensajero te pase el aumento.'));
      }),
      h('section', { class: 'card' }, h('h3', null, 'Agregar mensajero'),
        h('div', { class: 'grid2' }, h('label', { class: 'field', for: 'cour-name' }, 'Nombre', h('input', { id: 'cour-name', type: 'text', placeholder: 'Por ejemplo: Moto Juan' })),
          h('label', { class: 'field', for: 'cour-price' }, 'Precio general por entrega', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cour-price', type: 'text', inputmode: 'decimal', class: 'money', placeholder: '$ 8.000' })),
          h('label', { class: 'field', for: 'cour-phone' }, 'Celular (WhatsApp)', h('span', { class: 'hint' }, 'Opcional: para mandarle la hoja de ruta'), h('input', { id: 'cour-phone', type: 'tel', inputmode: 'tel', placeholder: '11 2345-6789' }))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cour-add', onclick: add }, 'Agregar'))));
  }

  // Mandar la hoja al mensajero: en texto (abre su chat) o como imagen (compartir en el celu; en la compu se descarga y se abre su chat).
  function routeSendCard(rt) {
    const cour = courierById(rt.courierId);
    const who = cour ? cour.name : 'el mensajero';
    const wa = cour && cour.phone ? R.whatsappLink(cour.phone, D.routeText(state, rt)) : null;
    const share = canShareFiles();
    const sent = rt.sent;
    return h('section', { class: 'card', id: 'rt-send' }, h('h3', null, 'Mandar la hoja a ' + who),
      sent ? h('div', { class: 'msg info', id: 'rt-sent' }, 'Enviada el ' + fmtDate(sent.date) + ' · ' + (D.ROUTE_HOW[sent.how] || sent.how) + (sent.by ? ' · ' + sent.by : '')) : null,
      h('div', { class: 'row' },
        h('a', { class: 'btn' + (wa ? ' primary' : ''), id: 'rt-wa-text', href: wa || waNoPhone(D.routeText(state, rt)), target: '_blank', rel: 'noopener', onclick: () => setTimeout(() => markRouteNow(rt, 'texto'), 0) }, 'WhatsApp en texto'),
        share ? h('button', { type: 'button', id: 'rt-share', onclick: () => shareRoute(rt) }, 'Compartir imagen')
          : downloads ? h('button', { type: 'button', id: 'rt-img-wa', onclick: () => imageToCourier(rt) }, 'Imagen por WhatsApp') : null,
        downloads ? h('button', { type: 'button', class: 'ghost', id: 'rt-png', onclick: () => downloadRoute(rt) }, 'Descargar imagen') : null),
      h('p', { class: 'small muted', id: 'rt-send-help' }, !wa ? 'Para que WhatsApp abra directo el chat de ' + who + ', cargá su celular en Logística → Mensajeros y tarifas. Mientras tanto, elegís el contacto en WhatsApp.'
        : share ? '«WhatsApp en texto» abre el chat de ' + who + ' con la hoja escrita. «Compartir imagen» adjunta la imagen: elegí a ' + who + ' y enviá.'
          : '«WhatsApp en texto» abre el chat de ' + who + ' con la hoja escrita. «Imagen por WhatsApp» descarga la imagen y abre su chat para que la adjuntes.'));
  }
  const waNoPhone = text => 'https://wa.me/?text=' + encodeURIComponent(text);
  function markRouteNow(rt, how) {
    const me = curUser();
    const r = D.markRouteSent(state, rt.id, { how, date: today(), by: me ? me.name : undefined });
    if (r.ok) { state = r.state; save(); render(); }
  }
  async function routeFile(rt) {
    const cv = await routeCanvas(rt);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    return new File([blob], 'hoja-de-ruta-' + rt.number + '-' + rt.date + '.png', { type: 'image/png' });
  }
  async function shareRoute(rt) {
    try {
      await navigator.share({ files: [await routeFile(rt)], text: 'Hoja de ruta ' + rt.number });
      markRouteNow(rt, 'imagen'); toast('Hoja de ruta compartida');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('El teléfono no dejó compartir desde acá. Usá «Descargar imagen» y después WhatsApp.');
    }
  }
  async function imageToCourier(rt) {
    const cour = courierById(rt.courierId);
    try {
      await downloads.save({ filename: 'hoja-de-ruta-' + rt.number + '-' + rt.date + '.png', data: await routeFile(rt) });
    } catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar la imagen.'); return; }
    const msg = 'Hola' + (cour ? ' ' + cour.name : '') + ', te mando la hoja de ruta ' + rt.number + ' del ' + fmtDate(rt.date) + ' (va la imagen).';
    const link = cour && cour.phone ? R.whatsappLink(cour.phone, msg) : waNoPhone(msg);
    try { window.open(link, '_blank', 'noopener'); } catch (e) { /* nada */ }
    markRouteNow(rt, 'descarga'); toast('Imagen descargada: adjuntala en el chat de WhatsApp');
  }

  function routePreview(rt) {
    if (!rt) return null;
    const img = h('img', { class: 'remito-img', alt: 'Hoja de ruta ' + rt.number });
    routeCanvas(rt).then(cv => { img.src = cv.toDataURL('image/png'); }).catch(e => console.error('hoja de ruta', e));
    return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, 'Hoja de ruta ' + rt.number),
      rt.status === 'en_calle' ? null : downloads ? h('button', { type: 'button', class: 'primary', id: 'rt-png', onclick: () => downloadRoute(rt) }, 'Descargar imagen') : null), img);
  }

  // Imagen grande y clara para leer en el celular del mensajero.
  async function routeCanvas(rt) {
    const b = state.business; const cour = courierById(rt.courierId);
    const sum = D.routeSummary(state, rt);
    const W = 1080, pad = 56, rowH = 210;
    const H = 330 + sum.shipments.length * rowH + 240;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const F = (w, s) => w + ' ' + s + 'px "Figtree", "Segoe UI", Arial, sans-serif';
    const M = (w, s) => w + ' ' + s + 'px "IBM Plex Mono", Menlo, monospace';
    const fit = (txt, max) => { let s = txt || ''; while (g.measureText(s).width > max && s.length > 3) s = s.slice(0, -2); return s === (txt || '') ? s : s + '…'; };
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = BRAND(); g.fillRect(0, 0, W, 150);
    let x = pad;
    if (b.logo) { try { const im = await loadImage(b.logo); const s = 90 / Math.max(im.width, im.height); g.drawImage(im, x, 30, im.width * s, im.height * s); x += im.width * s + 24; } catch (e) { /* sin logo */ } }
    g.fillStyle = '#ffffff'; g.font = F('800', 44); g.fillText('Hoja de ruta', x, 74);
    g.font = F('600', 28); g.fillText((b.name || '') + ' · ' + fmtDate(rt.date) + ' · ' + (cour ? cour.name : ''), x, 118);
    g.textAlign = 'right'; g.font = M('600', 28); g.fillText(rt.number, W - pad, 74); g.textAlign = 'left';
    let y = 200;
    sum.shipments.forEach((sh, i) => {
      const c = clientById(sh.clientId); const inf = D.shipmentInfo(state, sh);
      g.fillStyle = i % 2 ? '#ffffff' : '#f3f6f5'; g.fillRect(0, y - 20, W, rowH);
      g.fillStyle = BRAND(); g.font = F('800', 52); g.fillText(String(i + 1), pad, y + 46);
      const tx = pad + 80, maxW = W - tx - pad - 260;
      g.fillStyle = '#142624'; g.font = F('700', 38); g.fillText(fit(c ? c.name : '—', maxW), tx, y + 36);
      g.font = F('500', 30); g.fillStyle = '#142624'; g.fillText(fit([c && c.address, c && c.locality].filter(Boolean).join(' · ') || 'Sin dirección', maxW), tx, y + 82);
      g.fillStyle = '#566a67'; g.font = F('500', 26); g.fillText(fit([c && c.schedule, c && c.phone ? 'Tel. ' + c.phone : ''].filter(Boolean).join(' · ') || ' ', maxW), tx, y + 122);
      g.fillText(plural(sh.bags || 0, 'bolsa', 'bolsas'), tx, y + 160);
      g.textAlign = 'right';
      if (inf.toCollect > 0) { g.fillStyle = '#b42318'; g.font = F('800', 26); g.fillText('COBRAR', W - pad, y + 34); g.font = M('600', 40); g.fillText(C.formatMoney(inf.toCollect), W - pad, y + 84); }
      else { g.fillStyle = '#1d7448'; g.font = F('800', 32); g.fillText('PAGADO', W - pad, y + 60); }
      g.textAlign = 'left';
      y += rowH;
    });
    y += 40; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y, W - pad * 2, 2);
    const line = (label, v, bold) => { y += 56; g.fillStyle = '#142624'; g.font = F(bold ? '800' : '500', 32); g.fillText(label, pad, y); g.textAlign = 'right'; g.font = M('600', 34); g.fillText(C.formatMoney(v), W - pad, y); g.textAlign = 'left'; };
    line('Total a cobrar', sum.toCollect); line('Tu pago', sum.courierPay); line('A rendir', sum.toBring, true);
    return cv;
  }

  async function downloadRoute(rt) {
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    try { const cv = await routeCanvas(rt); const blob = await new Promise(res => cv.toBlob(res, 'image/png')); await downloads.save({ filename: 'hoja-de-ruta-' + rt.number + '-' + rt.date + '.png', data: blob }); toast('Imagen descargada'); }
    catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar la imagen.'); }
  }

  function logSettle(rt) {
    const res = logUI.results || {};
    const setRes = (id, v) => { logUI = { ...logUI, results: { ...res, [id]: { ...(res[id] || { result: 'entregado' }), ...v } } }; render(); };
    const sum = D.routeSummary(state, rt);
    let collect = 0;
    for (const sh of sum.shipments) if ((res[sh.id] || { result: 'entregado' }).result === 'entregado') collect += D.shipmentInfo(state, sh).toCollect;
    const should = C.round2(collect - sum.courierPay);
    const brought = C.parseMoney(logUI.brought);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card', id: 'rt-settle-card' }, h('div', { class: 'row between' }, h('h3', null, 'Rendición'), h('button', { type: 'button', id: 'st-cancel', onclick: () => { logUI = { routeId: rt.id, back: logUI.back }; render(); } }, 'Ocultar')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'r' }, 'Cobrar'), h('th', null, 'Resultado'))),
          h('tbody', null, sum.shipments.map(sh => { const c = clientById(sh.clientId); const rr = res[sh.id] || { result: 'entregado' }; const inf = D.shipmentInfo(state, sh);
            return h('tr', null, h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, inf.toCollect ? money(inf.toCollect) : '—'),
              h('td', null, h('div', { class: 'chips' },
                h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(rr.result === 'entregado'), onclick: () => setRes(sh.id, { result: 'entregado' }) }, 'Entregado'),
                h('button', { type: 'button', class: 'chip toggle', id: 'fail-' + sh.id, 'aria-pressed': String(rr.result === 'fallido'), onclick: () => setRes(sh.id, { result: 'fallido' }) }, 'No se entregó')),
                rr.result === 'fallido' ? h('div', { class: 'row', style: 'margin-top:6px' },
                  h('input', { type: 'text', placeholder: 'Motivo', value: rr.reason || '', 'aria-label': 'Motivo', style: 'flex:1 1 160px;width:auto', onchange: e => setRes(sh.id, { reason: e.target.value }) }),
                  h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!!rr.chargeClient), onclick: () => setRes(sh.id, { chargeClient: !rr.chargeClient }) }, 'El costo lo paga el cliente')) : null)); })))),
        h('table', { class: 'list' }, h('tbody', null,
          h('tr', null, h('td', null, 'Cobró en destino'), h('td', { class: 'r' }, money(C.round2(collect)))),
          h('tr', null, h('td', null, 'Su pago (se lo queda)'), h('td', { class: 'r' }, money(sum.courierPay))),
          h('tr', null, h('td', null, h('strong', null, 'Tiene que traer')), h('td', { class: 'r' }, h('strong', null, money(should)))))),
        h('label', { class: 'field', for: 'st-brought', style: 'max-width:260px' }, 'Cuánto trajo', h('input', { id: 'st-brought', type: 'text', inputmode: 'decimal', class: 'money', value: logUI.brought || '', placeholder: '$ 0', oninput: e => { logUI.brought = e.target.value; }, onchange: () => render() })),
        brought != null ? h('div', { class: 'msg ' + (C.round2(brought - should) === 0 ? 'info' : 'warn') }, C.round2(brought - should) === 0 ? 'Coincide.' : (brought > should ? 'Sobran ' : 'Faltan ') + C.formatMoney(Math.abs(C.round2(brought - should))) + '. Queda registrado como diferencia.') : null,
        h('p', { class: 'small muted' }, 'Al registrar: los cobros pasan a Caja (cuenta Efectivo) y se imputan a los remitos, el pago al mensajero queda como gasto de envío y los pedidos no entregados vuelven a «Listo para salir».'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'st-save', onclick: () => {
          const r = D.settleRoute(state, rt.id, { date: today(), results: res, broughtCash: logUI.brought });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; logUI = { routeId: rt.id, back: logUI.back }; set(r.state); toast('Rendición registrada');
        } }, 'Registrar rendición'))));
  }

  /* ---------- Render ---------- */
  // Si el dedo o el mouse está apretado (por ejemplo, al salir de un campo tocando un botón),
  // se espera a que se suelte: así el toque no se pierde cuando la pantalla se redibuja.
  let pointerDown = false, pendingRender = false;
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  const release = () => { pointerDown = false; if (pendingRender) setTimeout(() => { if (pendingRender) { pendingRender = false; render(); } }, 0); };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  /* ---------- Colores elegidos en Configuración ---------- */
  let themeKey = '', themeForcedDark = false;
  function applyTheme() {
    const th = (state.ui && state.ui.theme) || null;
    const key = JSON.stringify(th);
    if (key === themeKey) return;
    themeKey = key;
    const t = C.themeColors(th);
    const v = c => '--accent:' + c.accent + ';--accent-ink:' + c.ink + ';--accent-soft:' + c.soft + ';';
    let el = document.getElementById('cadelo-theme');
    if (!el) { el = document.createElement('style'); el.id = 'cadelo-theme'; document.body.append(el); }
    el.textContent = ':root{' + v(t.light) + '}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){' + v(t.dark) + '}}:root[data-theme="dark"]{' + v(t.dark) + '}';
    if (t.forceDark) { document.documentElement.setAttribute('data-theme', 'dark'); themeForcedDark = true; }
    else if (themeForcedDark) { document.documentElement.removeAttribute('data-theme'); themeForcedDark = false; }
  }
  const BRAND = () => C.themeColors((state.ui && state.ui.theme) || null).light.accent;
  // Color de la leyenda «Actualizado» (lo elige el negocio en Configuración → Remitos). Rojo de entrada, para que resalte.
  const UPD_COLORS = { rojo: ['Rojo', '#c62828'], naranja: ['Naranja', '#e65100'], azul: ['Azul', '#1565c0'], violeta: ['Violeta', '#6a1b9a'], negro: ['Negro', '#142624'], marca: ['El de tu app', null] };
  const updKey = () => (state.business && UPD_COLORS[state.business.updatedColor] ? state.business.updatedColor : 'rojo');
  const updColor = () => UPD_COLORS[updKey()][1] || BRAND();
  // Color principal del logo: el más vivo que no sea casi blanco.
  function logoColor(src) {
    return loadImage(src).then(im => {
      const k = 48, cv = document.createElement('canvas'); cv.width = k; cv.height = k;
      const g = cv.getContext('2d'); g.drawImage(im, 0, 0, k, k);
      const d = g.getImageData(0, 0, k, k).data; let best = null, score = -1;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), sat = mx ? (mx - mn) / mx : 0, l = mx / 255;
        if (l > 0.15 && sat * l > score) { score = sat * l; best = [d[i], d[i + 1], d[i + 2]]; }
      }
      if (!best || score < 0.12) { // logo sin color vivo (blanco y negro, o un solo tono apagado): se usa el tono medio más oscuro
        let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; const l = Math.max(d[i], d[i + 1], d[i + 2]) / 255; if (l < 0.85) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; } }
        if (!n) return null; best = [r / n, gg / n, b / n];
      }
      return '#' + best.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
    }).catch(() => null);
  }
  function colorsSection() {
    const th = (state.ui && state.ui.theme) || { id: 'cadelo' };
    const pick = theme => set({ ...state, ui: { ...state.ui, theme } });
    const chip = (id, label, sw, on, onclick) => h('button', { type: 'button', class: 'chip toggle color-chip', id: 'col-' + id, 'aria-pressed': String(on), onclick },
      h('span', { class: 'swatch', style: 'background:' + sw }), label);
    return h('section', { class: 'card', id: 'cfg-colores' }, h('h2', null, 'Colores'),
      h('p', { class: 'muted small' }, 'Elegí los colores de Cadelo, o que tome los de tu logo. Se ven en botones, menú y remitos.'),
      h('div', { class: 'chips' },
        C.PALETTES.map(p => chip(p.id, p.name, p.forceDark ? 'linear-gradient(135deg,' + p.swatch + ' 50%,#111 50%)' : p.swatch, th.id === p.id, () => pick({ id: p.id }))),
        state.business.logo ? chip('logo', 'Los de mi logo', th.id === 'logo' && th.logoColor ? th.logoColor : 'conic-gradient(#ff6b1a,#2f6fe4,#1f9d6b,#ff6b1a)', th.id === 'logo', () => {
          logoColor(state.business.logo).then(c => { if (!c) { flash = { kind: 'error', text: 'No pude sacar un color de ese logo. Elegí una paleta.' }; render(); return; } pick({ id: 'logo', logoColor: c }); toast('Listo: colores tomados del logo'); });
        }) : null),
      state.business.logo ? null : h('p', { class: 'small muted' }, 'Para usar los colores de tu logo, primero cargalo en los datos del negocio.'));
  }

  /* ---------- Ayuda: preguntas por área, con pasos, foto del aparato y «Llevame ahí» ---------- */
  const AY = window.CadeloAyuda;
  let ayUI = null; // { sec, q, art, admin, sentMsg }
  const isPhone = () => { try { return window.matchMedia('(max-width: 640px)').matches; } catch (e) { return false; } };
  const ayDevice = () => isPhone() ? 'celu' : 'compu';
  const ayCan = area => area === 'config' ? (!myPerms() || U.can(myPerms(), 'config')) : canArea(area);
  const ayRead = (k, d) => { try { const t = localStorage.getItem(k); return t ? JSON.parse(t) : d; } catch (e) { return d; } };
  const ayWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } };
  const ayCloud = () => window.Nube && window.Nube.rest;
  // «Llevame ahí»: deja la app en esa pantalla (lo usan también las fotos automáticas).
  const AY_GO = {
    'rem-list': () => { remitoUI = { mode: 'list' }; return '#remitos'; },
    'rem-nuevo': () => { draft = newDraft(); remitoUI = { mode: 'nuevo' }; return '#remitos'; },
    'rem-detalle': () => { const r = (state.remitos || []).filter(x => x.status === 'vigente').slice(-1)[0]; remitoUI = r ? { mode: 'detalle', id: r.id } : { mode: 'list' }; return '#remitos'; },
    'rem-carga': () => { startCarga(null); return '#remitos'; },
    'rem-import': () => { remitoUI = { mode: 'importar', step: 'archivo' }; return '#remitos'; },
    'rem-devol': () => { remitoUI = { mode: 'list' }; setTimeout(() => openDevol(null, null), 0); return '#remitos'; },
    'caja-cobrar': () => { cobroForm = newCobro(); cajaUI = { tab: 'cobrar' }; return '#caja'; },
    'caja-mov': () => { movForm = newMov(); cajaUI = { tab: 'movimiento' }; return '#caja'; },
    'caja-deu': () => { cajaUI = { tab: 'deudores' }; return '#caja'; },
    'caja-arq': () => { cajaUI = { tab: 'arqueo' }; return '#caja'; },
    'caja-movs': () => { cajaUI = { tab: 'movimientos' }; return '#caja'; },
    'dep': () => { depUI = {}; return '#deposito'; },
    'dep-pend': () => { depUI = { open: 'pend' }; return '#deposito'; },
    'log': () => { logUI = {}; return '#logistica'; },
    'log-cour': () => { logUI = { view: 'mensajeros', back: {} }; return '#logistica'; },
    'clientes': () => { clientUI = { mode: 'list' }; return '#clientes'; },
    'cfg-negocio': () => '#configuracion|cfg-negocio',
    'cfg-usuarios': () => '#configuracion|cfg-usuarios',
  };
  function ayGo(key) {
    const f = AY_GO[key]; if (!f) return false;
    flash = null; confirming = null; fromReports = false;
    const [hash, sec] = f().split('|');
    ayUI = null;
    if (sec) { goConfig(sec); return true; }
    if (location.hash !== hash) location.hash = hash; else { render(); scrollTop(); }
    return true;
  }
  window.CadeloAyudaGo = ayGo;
  const ayShotSrc = (id, dev) => 'ayuda/' + id + '-' + dev + '.webp';
  // Baja las fotos de lo que puede ver, para que la ayuda ande sin señal (las guarda el acceso directo).
  let ayPrefetched = false;
  function ayPrefetch() {
    if (ayPrefetched || !window.Nube) return; ayPrefetched = true;
    const ids = new Set(); AY.visible(ayCan).forEach(a => AY.shotsOf(a).forEach(s => ids.add(s)));
    setTimeout(() => ids.forEach(id => { const i = new Image(); i.src = ayShotSrc(id, ayDevice()); }), 300);
  }
  // Preguntas sin respuesta: se anotan en la nube (o quedan en cola sin señal).
  const AY_COLA = 'cadelo.ayuda.cola';
  async function ayFlush() {
    if (!ayCloud()) return;
    const cola = ayRead(AY_COLA, []); if (!cola.length) return;
    try { const r = await window.Nube.rest('help_questions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cola) }); if (r.ok) ayWrite(AY_COLA, []); } catch (e) { /* sin señal: queda en cola */ }
  }
  function ayRecord(text) {
    const q = AY.question(text, { route: currentRoute(), device: ayDevice(), user: curUser() ? curUser().name : null });
    if (!q) return false;
    if (window.Nube && window.Nube.email) q.account = window.Nube.email();
    ayWrite(AY_COLA, [...ayRead(AY_COLA, []), q]); ayFlush(); return true;
  }
  // Número de WhatsApp de soporte: vive en la nube (no en el código público). Se guarda para usarlo sin señal.
  let ayWa = ayRead('cadelo.ayuda.wa', null), ayAdmin = false, ayConfLoaded = false;
  async function ayLoadConf() {
    if (ayConfLoaded || !ayCloud()) return; ayConfLoaded = true;
    try { const r = await window.Nube.rest('app_config?key=eq.soporte_whatsapp&select=value'); if (r.ok && r.body && r.body[0]) { ayWa = String(r.body[0].value).replace(/\D/g, ''); ayWrite('cadelo.ayuda.wa', ayWa); } } catch (e) { /* nada */ }
    try { const r = await window.Nube.rest('rpc/help_is_admin', { method: 'POST', body: '{}' }); ayAdmin = r.ok && r.body === true; } catch (e) { /* nada */ }
    if (ayUI) render();
  }
  function openAyuda(sec) {
    ayUI = { sec: sec || AY.sectionFor(currentRoute()) || 'primeros', q: '', art: null };
    if (!AY.sections(ayCan).some(s => s.id === ayUI.sec)) ayUI.sec = 'primeros';
    render(); ayPrefetch(); ayLoadConf(); ayFlush();
    setTimeout(() => { const o = document.getElementById('ayuda'); if (o) o.scrollTop = 0; }, 0);
  }
  function ayContact(text) {
    const t = String(text || '').trim();
    const sent = h('div', { class: 'msg ok', id: 'ay-sent' }, ayUI.sentMsg || '');
    return h('div', { class: 'card ay-contact', id: 'ay-contact' },
      h('strong', null, '¿No encontraste la respuesta?'),
      h('p', { class: 'small muted', style: 'margin:0' }, 'Escribí tu duda arriba y mandánosla. Queda anotada para mejorar esta ayuda.'),
      h('div', { class: 'row' },
        ayWa ? h('a', { class: 'btn primary', id: 'ay-wa', target: '_blank', rel: 'noopener', href: 'https://wa.me/' + ayWa + '?text=' + encodeURIComponent(AY.waText(t || '(contame tu duda)', { business: state.business && state.business.name, user: curUser() && curUser().name })), onclick: () => { if (t) ayRecord(t); } }, 'Escribinos por WhatsApp') : null,
        h('button', { type: 'button', id: 'ay-send', disabled: t.length < 3, onclick: () => { if (ayRecord(t)) { ayUI.sentMsg = 'Listo, tu pregunta quedó anotada. ¡Gracias!'; render(); } } }, 'Mandar mi pregunta')),
      ayUI.sentMsg ? sent : null);
  }
  function ayList(list) {
    return h('div', { class: 'stack ay-list', style: 'gap:6px' }, list.map(a => h('button', { type: 'button', class: 'ay-item', id: 'ay-a-' + a.id, onclick: () => { ayUI = { ...ayUI, art: a.id, sentMsg: null }; render(); const o = document.getElementById('ayuda'); if (o) o.scrollTop = 0; } }, h('span', null, a.title), h('span', { 'aria-hidden': 'true', class: 'muted' }, '›'))));
  }
  function ayResults() {
    const vis = AY.visible(ayCan);
    const q = ayUI.q.trim();
    if (q) {
      const res = AY.search(q, vis);
      return h('div', { class: 'stack', style: 'gap:12px', id: 'ay-res' },
        res.length ? [h('span', { class: 'small muted' }, plural(res.length, 'respuesta', 'respuestas')), ayList(res.slice(0, 8))] : (() => { const hid = AY.hiddenMatch(q, ayCan); return h('div', { class: 'msg info', id: 'ay-none' }, hid ? 'Eso es de ' + hid + ', que tu usuario no tiene habilitado. Pedile acceso a quien maneja la cuenta.' : 'No encontramos una respuesta para eso.'); })(),
        ayContact(q));
    }
    const secs = AY.sections(ayCan);
    return h('div', { class: 'stack', style: 'gap:12px', id: 'ay-res' },
      h('div', { class: 'chips', id: 'ay-secs' }, secs.map(s => h('button', { type: 'button', class: 'chip toggle', id: 'ay-sec-' + s.id, 'aria-pressed': String(ayUI.sec === s.id), onclick: () => { ayUI = { ...ayUI, sec: s.id }; render(); } }, s.label))),
      ayList(vis.filter(a => a.sec === ayUI.sec)),
      ayContact(''));
  }
  function ayArticle(a) {
    const dev = ayDevice();
    return h('div', { class: 'stack', style: 'gap:14px', id: 'ay-art' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'ay-back', onclick: () => { ayUI = { ...ayUI, art: null }; render(); } }, '← Volver')),
      h('h2', { style: 'margin:0' }, a.title),
      h('ol', { class: 'ay-steps' }, a.steps.map((s, i) => h('li', null, h('span', null, s.t),
        s.shot ? h('picture', { class: 'ay-shot' }, h('source', { media: '(max-width: 640px)', srcset: ayShotSrc(s.shot, 'celu') }), h('img', { src: ayShotSrc(s.shot, 'compu'), alt: 'Foto: ' + s.t, loading: 'lazy', id: 'ay-img-' + i, 'data-dev': dev, onerror: e => { const p = e.target.closest('picture'); if (p) p.remove(); } })) : null))),
      a.go ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ay-go', onclick: () => ayGo(a.go) }, 'Llevame ahí')) : null,
      ayContact(''));
  }
  function ayAdminView() {
    const rows = ayUI.adminRows;
    if (!rows) {
      window.Nube.rest('help_questions?select=question,route,device,user_name,account,created_at&order=created_at.desc&limit=300').then(r => { if (ayUI && ayUI.admin) { ayUI.adminRows = r.ok ? r.body : []; render(); } }).catch(() => { if (ayUI) { ayUI.adminRows = []; render(); } });
    }
    const shown = rows ? (ayUI.adminAll ? rows : rows.slice(0, 20)) : [];
    return h('div', { class: 'stack', style: 'gap:12px', id: 'ay-admin-view' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'ay-admin-back', onclick: () => { ayUI = { ...ayUI, admin: false, adminRows: null, adminAll: false }; render(); } }, '← Volver')),
      h('h2', { style: 'margin:0' }, 'Preguntas de los usuarios'),
      !rows ? h('p', { class: 'muted' }, 'Cargando…') : !rows.length ? h('p', { class: 'muted' }, 'Todavía no hay preguntas.') :
        [h('div', { class: 'table-wrap' }, h('table', { class: 'list', id: 'ay-admin-table' },
          h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Pregunta'), h('th', null, 'Cuenta'), h('th', null, 'Usuario'), h('th', null, 'Pantalla'), h('th', null, 'Aparato'))),
          h('tbody', null, shown.map(x => h('tr', null, h('td', { class: 'small' }, fmtDate(String(x.created_at).slice(0, 10))), h('td', null, x.question), h('td', { class: 'small' }, x.account || '—'), h('td', { class: 'small' }, x.user_name || '—'), h('td', { class: 'small' }, x.route || '—'), h('td', { class: 'small' }, x.device || '—')))))),
        rows.length > 20 && !ayUI.adminAll ? h('div', { class: 'row' }, h('button', { type: 'button', id: 'ay-admin-all', onclick: () => { ayUI = { ...ayUI, adminAll: true }; render(); } }, 'Ver todas (' + rows.length + ')')) : null]);
  }
  function ayudaDialog() {
    const close = () => { ayUI = null; render(); };
    const a = ayUI.art ? AY.byId(ayUI.art) : null;
    const body = ayUI.admin ? ayAdminView() : a ? ayArticle(a) : [
      h('input', { id: 'ay-q', type: 'search', placeholder: 'Escribí tu duda con tus palabras', 'aria-label': 'Buscar en la ayuda', value: ayUI.q, autocomplete: 'off',
        oninput: e => { ayUI.q = e.target.value; ayUI.sentMsg = null; const old = document.getElementById('ay-res'); if (old) old.replaceWith(ayResults()); } }),
      ayResults(),
      ayAdmin ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', id: 'ay-admin', onclick: () => { ayUI = { ...ayUI, admin: true, adminRows: null }; render(); } }, 'Ver preguntas de los usuarios')) : null];
    return h('div', { class: 'lbl-overlay ay-overlay', id: 'ayuda', role: 'dialog', 'aria-label': 'Ayuda', onclick: e => { if (e.target.id === 'ayuda') close(); } },
      h('div', { class: 'card stack', style: 'gap:14px' },
        h('div', { class: 'row between' }, h('h3', { style: 'margin:0' }, 'Ayuda'), h('button', { type: 'button', id: 'ay-close', onclick: close }, 'Ocultar')),
        body));
  }
  const ayButton = () => h('button', { type: 'button', class: 'ay-fab', id: 'ayuda-q', title: 'Ayuda de esta pantalla', onclick: () => openAyuda() }, h('span', { class: 'ay-q', 'aria-hidden': 'true' }, '?'), h('span', null, 'Ayuda'));

  function render() {
    applyTheme();
    if (pointerDown) { pendingRender = true; return; }
    pendingRender = false;
    const active = document.activeElement;
    const focusId = active && active.id;
    const sel = focusId && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
    let view;
    if (!state.setupDone) view = state.setupStep > 0 ? viewSetup() : viewWelcome();
    else view = viewShell();
    root.replaceChildren(...[view, state.setupDone && !lblUI ? ayButton() : null, ayUI && state.setupDone ? ayudaDialog() : null, lblUI && state.setupDone ? labelDialog() : null].filter(Boolean));
    cardLabels(root);
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* nada */ } }
    }
  }
  window.addEventListener('hashchange', () => { flash = null; confirming = null; render(); scrollTop(); if (focusPickerSoon) { focusPickerSoon = false; focusLater('client-search'); } });
  render();
})();
