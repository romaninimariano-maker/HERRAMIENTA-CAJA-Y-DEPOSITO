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
  function addUser(state, { name, today = C.isoDate(new Date()) }) {
    const v = validName(name); if (!v.ok) return v;
    if (findByName(state, v.name)) return { ok: false, error: 'Ya hay un usuario con ese nombre.' };
    if (active(state).length >= MAX_USERS) return { ok: false, error: 'Ya hay ' + MAX_USERS + ' usuarios: es el máximo por ahora. Dá de baja uno para sumar otro.' };
    const old = list(state).find(u => u.active === false && key(u.name) === key(v.name));
    if (old) {
      const u = { ...old, active: true, removedAt: null };
      return { ok: true, user: u, state: { ...state, users: list(state).map(x => x.id === old.id ? u : x) } };
    }
    const u = { id: C.uid('usr'), name: v.name, role: active(state).length ? 'usuario' : 'dueno', active: true, createdAt: today };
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

  return { MAX_USERS, ROLES, active, findByName, byId, validName, addUser, removeUser, stamp, key };
});
