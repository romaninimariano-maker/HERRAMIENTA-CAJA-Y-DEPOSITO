/*
 * Cadelo — usuarios de la cuenta (sin pantallas).
 * Se entra con el mail y la clave del negocio y el nombre de usuario: el usuario dice quién es.
 * Cada cosa que se carga queda firmada con el usuario (createdBy / updatedBy / by).
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloUsuarios = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const MAX_USERS = 8;
  const ROLES = { dueno: 'Dueño', usuario: 'Usuario' };
  const list = s => s.users || [];
  const key = n => C.normalizeText(n).replace(/ /g, '');
  const active = s => list(s).filter(u => u.active !== false);
  const findByName = (s, name) => active(s).find(u => key(u.name) === key(name)) || null;
  const byId = (s, id) => list(s).find(u => u.id === id) || null;

  function validName(name) {
    const n = C.cleanName(name);
    if (!n) return { ok: false, error: 'Escribí el nombre de usuario.' };
    if (n.length > 30) return { ok: false, error: 'El usuario puede tener hasta 30 letras.' };
    if (!key(n)) return { ok: false, error: 'El usuario tiene que tener letras o números.' };
    return { ok: true, name: n };
  }
  // El primero que entra queda como dueño de la cuenta.
  function addUser(state, { name, today = C.isoDate(new Date()), perms = null }) {
    const v = validName(name); if (!v.ok) return v;
    if (findByName(state, v.name)) return { ok: false, error: 'Ya hay un usuario con ese nombre.' };
    if (active(state).length >= MAX_USERS) return { ok: false, error: 'Ya hay ' + MAX_USERS + ' usuarios: es el máximo por ahora. Dá de baja uno para sumar otro.' };
    const old = list(state).find(u => u.active === false && key(u.name) === key(v.name));
    if (old) {
      const u = { ...old, active: true, removedAt: null, ...(perms ? { perms: cleanPerms(state, perms) } : {}) };
      return { ok: true, user: u, state: { ...state, users: list(state).map(x => x.id === old.id ? u : x) } };
    }
    const first = !active(state).length;
    const u = { id: C.uid('usr'), name: v.name, role: first ? 'dueno' : 'usuario', active: true, createdAt: today, ...(first ? {} : { perms: cleanPerms(state, perms || blank()) }) };
    return { ok: true, user: u, state: { ...state, users: [...list(state), u] } };
  }
  // Dar de baja no borra: lo que hizo sigue firmado con su nombre.
  function removeUser(state, id, { byId: who, today = C.isoDate(new Date()) } = {}) {
    const u = byId(state, id);
    if (!u || u.active === false) return { ok: false, error: 'No encontré ese usuario.' };
    if (id === who) return { ok: false, error: 'No te podés dar de baja a vos mismo.' };
    if (u.role === 'dueno' && active(state).filter(x => x.role === 'dueno').length <= 1) return { ok: false, error: 'Tiene que quedar al menos un dueño.' };
    return { ok: true, state: { ...state, users: list(state).map(x => x.id === id ? { ...x, active: false, removedAt: today } : x) } };
  }

  /* ---------- Firma: quién hizo cada cosa ---------- */
  // Compara el estado de antes y el de ahora (las cosas que no cambiaron son el mismo objeto)
  // y firma lo nuevo y lo cambiado. Devuelve el estado firmado.
  const COLLS = ['remitos', 'movements', 'clients', 'articles', 'stockMoves', 'stockCounts', 'shipments', 'routes', 'purchases', 'supplierBills',
    'workOrders', 'exchanges', 'priceLog', 'cargas', 'cashCounts', 'suppliers', 'accounts', 'couriers', 'rubros', 'users', 'fixedCosts'];
  const NESTED_OBJ = ['annulment', 'settlement'];
  const NESTED_LIST = ['history'];
  function stamp(prev, next, who, at = new Date().toISOString()) {
    if (!who || !prev || prev === next) return next;
    let out = next;
    const put = (k, v) => { if (out === next) out = { ...next }; out[k] = v; };
    for (const k of COLLS) {
      const a = next[k], b = prev[k];
      if (!Array.isArray(a) || a === b) continue;
      const before = new Map((Array.isArray(b) ? b : []).map(x => [x && x.id, x]));
      let changed = false;
      const arr = a.map(x => {
        if (!x || typeof x !== 'object' || !x.id) return x;
        const p = before.get(x.id);
        if (p === x) return x;
        let y = p ? { ...x, updatedBy: who, updatedAt: at } : (x.createdBy ? x : { ...x, createdBy: who });
        for (const f of NESTED_OBJ) if (y[f] && typeof y[f] === 'object' && !y[f].by && (!p || p[f] !== y[f])) y = { ...y, [f]: { ...y[f], by: who } };
        for (const f of NESTED_LIST) {
          if (!Array.isArray(y[f]) || (p && p[f] === y[f])) continue;
          const old = new Set(p && Array.isArray(p[f]) ? p[f] : []);
          if (y[f].some(e => e && typeof e === 'object' && !old.has(e) && !e.by)) y = { ...y, [f]: y[f].map(e => (e && typeof e === 'object' && !old.has(e) && !e.by ? { ...e, by: who } : e)) };
        }
        changed = true; return y;
      });
      if (changed) put(k, arr);
    }
    // Registro de cambios (sin id): lo nuevo lleva la firma.
    if (Array.isArray(next.log) && next.log !== prev.log) {
      const old = new Set(Array.isArray(prev.log) ? prev.log : []);
      if (next.log.some(e => !old.has(e) && e && !e.by)) put('log', next.log.map(e => (!old.has(e) && e && typeof e === 'object' && !e.by ? { ...e, by: who } : e)));
    }
    return out;
  }

  /* ---------- Permisos por área ---------- */
  // Cada área: «No ve», «Ve» o «Modifica». Quien tiene todo en «Modifica» tiene una pregunta más:
  // ¿puede entrar a Configuración (incluye Usuarios)? El dueño tiene todo siempre.
  const AREAS = [
    { id: 'clientes', label: 'Clientes' },
    { id: 'proveedores', label: 'Proveedores' },
    { id: 'stock', label: 'Stock', needs: 'stock' },
    { id: 'remitos', label: 'Facturación', needs: 'deposito' },
    { id: 'caja', label: 'Caja' },
    { id: 'deposito', label: 'Depósito', needs: 'deposito' },
    { id: 'logistica', label: 'Logística', needs: 'deposito' },
    { id: 'reportes', label: 'Reportes' },
  ];
  const LEVELS = { no: 'No ve', ver: 'Ve', mod: 'Modifica' };
  const RANK = { no: 0, ver: 1, mod: 2 };
  // Qué área es cada pantalla (las que no están acá las ve todo el mundo: Inicio).
  const ROUTE_AREA = { clientes: 'clientes', proveedores: 'proveedores', stock: 'stock', trabajos: 'stock', remitos: 'remitos', caja: 'caja',
    deposito: 'deposito', logistica: 'logistica', reportes: 'reportes', tablero: 'reportes', configuracion: 'config', sumar: 'config', habilitacion: 'config' };
  const areasFor = state => AREAS.filter(a => !a.needs || !C.has || C.has(state, a.needs));
  const full = () => { const o = { config: true }; for (const a of AREAS) o[a.id] = 'mod'; return o; };
  const blank = () => { const o = { config: false }; for (const a of AREAS) o[a.id] = 'no'; return o; };
  // Permisos de un usuario. Los usuarios creados antes de los permisos tienen todo menos Configuración.
  function permsOf(state, userId) {
    const u = byId(state, userId);
    if (!u || u.role === 'dueno') return full();
    if (!u.perms) { const o = full(); o.config = false; return o; }
    const o = blank();
    for (const a of AREAS) if (LEVELS[u.perms[a.id]]) o[a.id] = u.perms[a.id];
    o.config = !!u.perms.config && allMod(state, o);
    return o;
  }
  const allMod = (state, p) => areasFor(state).every(a => p[a.id] === 'mod');
  // ¿Puede «ver» o «mod» la pantalla/área? config: sí o no.
  function can(perms, area, level = 'ver') {
    if (!area) return true;
    if (area === 'config') return !!perms.config;
    return RANK[perms[area] || 'no'] >= RANK[level];
  }
  const routeArea = route => ROUTE_AREA[route] || null;
  // Deja los permisos prolijos: Configuración solo si tiene todo en «Modifica».
  function cleanPerms(state, perms) {
    const o = blank();
    for (const a of AREAS) if (LEVELS[perms && perms[a.id]]) o[a.id] = perms[a.id];
    o.config = !!(perms && perms.config) && allMod(state, o);
    return o;
  }
  function setPerms(state, id, perms, { byId: who } = {}) {
    const u = byId(state, id);
    if (!u || u.active === false) return { ok: false, error: 'No encontré ese usuario.' };
    if (u.role === 'dueno') return { ok: false, error: 'El dueño tiene todo siempre.' };
    if (id === who) return { ok: false, error: 'No podés cambiar tus propios permisos.' };
    const nu = { ...u, perms: cleanPerms(state, perms) };
    return { ok: true, user: nu, state: { ...state, users: list(state).map(x => x.id === id ? nu : x) } };
  }
  // Nombre con el que firma los mensajes a las clientas (vacío: se usa el usuario acomodado).
  function setSignName(state, id, signName) {
    const u = byId(state, id);
    if (!u || u.active === false) return { ok: false, error: 'No encontré ese usuario.' };
    const v = C.cleanName(signName || '');
    if (v.length > 30) return { ok: false, error: 'Poné un nombre más corto (hasta 30 letras).' };
    const nu = { ...u, signName: v || null };
    return { ok: true, user: nu, state: { ...state, users: list(state).map(x => x.id === id ? nu : x) } };
  }
  // Cuántos minutos sin usar Cadelo espera antes de pedir de nuevo la clave y el usuario, en celu y en compu.
  const LOCK_KINDS = { celu: 'En el celular', compu: 'En la computadora' };
  const LOCK_OPTIONS = { celu: [5, 15, 30, 60], compu: [15, 30, 60, 120] };
  const LOCK_DEFAULT = 15;
  function lockMinutes(state, kind) {
    const v = state && state.security && state.security.lock && state.security.lock[kind];
    return Number.isInteger(v) && v >= 1 && v <= 480 ? v : LOCK_DEFAULT;
  }
  function setLockMinutes(state, kind, minutes) {
    if (!LOCK_KINDS[kind]) return { ok: false, error: 'Elegí celular o computadora.' };
    const n = Number(String(minutes).replace(/\D/g, ''));
    if (!Number.isInteger(n) || n < 1 || n > 480) return { ok: false, error: 'Poné entre 1 y 480 minutos.' };
    const sec = state.security || {};
    return { ok: true, state: { ...state, security: { ...sec, lock: { ...(sec.lock || {}), [kind]: n } } } };
  }
  // Quién puede manejar usuarios: el dueño o quien tiene Configuración.
  const canManage = (state, userId) => can(permsOf(state, userId), 'config');

  // Reportes por área: cada usuario ve los de las áreas que tiene habilitadas («Ve» o «Modifica»).
  // General (Tablero y Control completo): solo el dueño o quien tiene todas las áreas habilitadas.
  // control: qué partes del reporte de Control van en cada área («tarde» queda solo en General).
  const REPORT_AREAS = [
    { id: 'general', label: 'General', areas: null, control: null },
    { id: 'caja', label: 'Caja', areas: ['caja'], control: ['ajustes', 'borrados', 'saldos'] },
    { id: 'ventas', label: 'Ventas y clientes', areas: ['remitos', 'clientes'], control: ['anulados', 'modificados', 'descuentos', 'cero'] },
    { id: 'stock', label: 'Stock', areas: ['stock'], needs: 'stock', control: ['bajas', 'devoluciones', 'precios'] },
    { id: 'logistica', label: 'Depósito y Logística', areas: ['deposito', 'logistica'], needs: 'deposito', control: ['cancelados', 'rendiciones'] },
    { id: 'proveedores', label: 'Proveedores', areas: ['proveedores'], control: [] },
  ];
  // perms null = sin usuarios (versión de prueba): ve todo.
  function reportAreas(state, perms) {
    const avail = new Set(areasFor(state).map(a => a.id));
    return REPORT_AREAS.filter(r => {
      if (r.needs && C.has && !C.has(state, r.needs)) return false;
      if (!perms) return true;
      if (r.id === 'general') return areasFor(state).every(a => can(perms, a.id));
      return r.areas.some(a => avail.has(a) && can(perms, a));
    }).map(r => r.id);
  }


  /* ---------- Aparatos: aprobación con tiempo ---------- */
  // Días de 1 a 31, semanas de 1 a 3 (4 ya es un mes), meses de 1 a 12, o siempre. Se cuenta desde el momento de aprobar.
  const PLAZOS = {
    dias: { label: 'Días', max: 31, one: 'día', many: 'días', over: 'Para más de 31 días elegí Semanas o Meses.' },
    semanas: { label: 'Semanas', max: 3, one: 'semana', many: 'semanas', over: 'Para más de 3 semanas elegí Meses.' },
    meses: { label: 'Meses', max: 12, one: 'mes', many: 'meses', over: 'El máximo es 12 meses. Para más, elegí Siempre.' },
    siempre: { label: 'Siempre' },
  };
  function plazo(unit, count, now = new Date()) {
    if (unit === 'siempre') return { ok: true, unit, count: null, until: null, text: 'Sin vencimiento' };
    const p = PLAZOS[unit];
    if (!p) return { ok: false, error: 'Elegí por cuánto tiempo: Días, Semanas, Meses o Siempre.' };
    const s = String(count == null ? '' : count).trim();
    if (!/^\d+$/.test(s) || +s < 1) return { ok: false, error: 'Escribí cuántos ' + p.many + ' (de 1 a ' + p.max + ').' };
    const n = +s;
    if (n > p.max) return { ok: false, error: p.over };
    const d = new Date(now.getTime());
    if (unit === 'meses') {
      const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    } else d.setDate(d.getDate() + n * (unit === 'semanas' ? 7 : 1));
    return { ok: true, unit, count: n, until: d, text: n + ' ' + (n === 1 ? p.one : p.many) };
  }
  // «Vence el 26/12/2026 a las 10:30» (o «Sin vencimiento»).
  function venceTxt(until) {
    if (!until) return 'Sin vencimiento';
    const d = until instanceof Date ? until : new Date(until);
    if (isNaN(d)) return 'Sin vencimiento';
    const z = n => String(n).padStart(2, '0');
    return 'Vence el ' + z(d.getDate()) + '/' + z(d.getMonth() + 1) + '/' + d.getFullYear() + ' a las ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }
  // ¿Vence en los próximos días (por defecto 3)?
  function vencePronto(until, now = new Date(), days = 3) {
    if (!until) return false;
    const t = new Date(until).getTime();
    return t > now.getTime() && t <= now.getTime() + days * 86400000;
  }
  return { MAX_USERS, ROLES, active, findByName, byId, validName, addUser, removeUser, stamp, key,
    AREAS, LEVELS, areasFor, permsOf, can, routeArea, cleanPerms, setPerms, canManage, blank, full, REPORT_AREAS, reportAreas, setSignName, LOCK_KINDS, LOCK_OPTIONS, LOCK_DEFAULT, lockMinutes, setLockMinutes,
    PLAZOS, plazo, venceTxt, vencePronto };
});
