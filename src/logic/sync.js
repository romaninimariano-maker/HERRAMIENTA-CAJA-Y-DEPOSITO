/*
 * Cadelo — guardado "cosa por cosa" para que varias personas carguen a la vez (sin pantallas).
 * Parte los datos en registros (cada remito, cobro, cliente… es uno; los datos sueltos son '_'),
 * ve qué cambió en este aparato, y junta lo que llega de otros aparatos campo por campo.
 * Solo hay choque cuando dos tocaron el mismo dato de la misma cosa con valores distintos.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloSync = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Listas de cosas con id: cada elemento es un registro.
  const COLLS = ['accounts', 'people', 'partners', 'shipping', 'pickupPoints', 'suppliers', 'clients', 'fixedCosts', 'remitos', 'movements',
    'cashCounts', 'shipments', 'couriers', 'routes', 'articles', 'rubros', 'stockMoves', 'stockCounts', 'purchases', 'supplierBills',
    'workOrders', 'exchanges', 'priceLog', 'cargas', 'log', 'users'];
  const COLL_SET = new Set(COLLS);
  // Contadores que maneja la nube (da los números correlativos).
  const SERVER_OWNED = new Set(['clientSeq', 'supplierSeq', 'shipSeq', 'routeSeq', 'purchaseSeq', 'workOrderSeq', 'remitoNumbering']);
  // Datos sueltos de poca importancia: si chocan, gana el último sin preguntar.
  const SOFT = new Set(['ui', 'recentClients', 'appliedPatches', 'setupStep']);
  const SKIP = new Set(['savedAt']);
  const SEP = '|';

  const key = (coll, rid) => coll + SEP + rid;
  const splitKey = k => { const i = k.indexOf(SEP); return [k.slice(0, i), k.slice(i + 1)]; };
  const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);
  const js = v => JSON.stringify(v === undefined ? null : v);
  const same = (a, b) => js(a) === js(b);
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  function isColl(name, v) {
    if (COLL_SET.has(name)) return true;
    return Array.isArray(v) && v.length > 0 && v.every(x => isObj(x) && typeof x.id === 'string') && new Set(v.map(x => x.id)).size === v.length;
  }
  // Id de un elemento de una lista: su id, o una huella del contenido si no tiene.
  function ridsOf(arr) {
    const seen = new Map();
    return arr.map(x => {
      let r = isObj(x) && typeof x.id === 'string' ? x.id : 'h' + hash(js(x));
      const n = seen.get(r) || 0; seen.set(r, n + 1);
      return n ? r + '~' + n : r;
    });
  }

  // Estado → Map(clave → texto JSON del registro).
  function toRecords(state) {
    const out = new Map();
    for (const [name, v] of Object.entries(state || {})) {
      if (SKIP.has(name) || v === undefined) continue;
      if (isColl(name, v) && Array.isArray(v)) {
        const rids = ridsOf(v);
        v.forEach((x, i) => out.set(key(name, rids[i]), js(x)));
      } else out.set(key('_', name), js(v));
    }
    return out;
  }

  // Qué cambió de base a local: [{ coll, rid, key, data, deleted }].
  function diff(baseRecs, localRecs, { skip } = {}) {
    const ch = [];
    for (const [k, t] of localRecs) {
      if (skip && skip(k)) continue;
      if (baseRecs.get(k) !== t) { const [coll, rid] = splitKey(k); ch.push({ key: k, coll, rid, data: JSON.parse(t), deleted: false }); }
    }
    for (const k of baseRecs.keys()) {
      if (skip && skip(k)) continue;
      if (!localRecs.has(k)) { const [coll, rid] = splitKey(k); ch.push({ key: k, coll, rid, data: null, deleted: true }); }
    }
    // Primero los datos sueltos, después las listas en el orden en que están.
    return ch;
  }

  /* ---------- Juntar (merge de tres) ---------- */
  const CONFLICT = { conflict: true };
  // base = como estaba, mine = lo de este aparato, theirs = lo que llegó. undefined = no existe / borrado.
  function merge3(base, mine, theirs) {
    if (same(mine, theirs)) return { value: mine };
    if (same(base, mine)) return { value: theirs };
    if (same(base, theirs)) return { value: mine };
    if (mine === undefined || theirs === undefined || mine === null || theirs === null) return CONFLICT;
    if (isObj(mine) && isObj(theirs)) {
      const b = isObj(base) ? base : {};
      const out = {};
      const keys = new Set([...Object.keys(mine), ...Object.keys(theirs), ...Object.keys(b)]);
      for (const k of keys) {
        let r = merge3(b[k], mine[k], theirs[k]);
        // Quién y cuándo tocó por última vez: si los dos tocaron, queda lo del otro (no es un choque).
        if (r.conflict && (k === 'updatedBy' || k === 'updatedAt')) r = { value: theirs[k] };
        if (r.conflict) return CONFLICT;
        if (r.value !== undefined) out[k] = r.value;
      }
      return { value: out };
    }
    if (Array.isArray(mine) && Array.isArray(theirs)) return mergeList(Array.isArray(base) ? base : [], mine, theirs);
    return CONFLICT;
  }
  function mergeList(base, mine, theirs) {
    const all = [...base, ...mine, ...theirs];
    if (all.length && all.every(x => isObj(x) && typeof x.id === 'string')) {
      const by = arr => new Map(arr.map(x => [x.id, x]));
      const B = by(base), M = by(mine), T = by(theirs);
      const out = [];
      const ids = [...mine.map(x => x.id), ...theirs.map(x => x.id).filter(id => !M.has(id))];
      for (const id of ids) {
        const r = merge3(B.get(id), M.get(id), T.get(id));
        if (r.conflict) return CONFLICT;
        if (r.value !== undefined) out.push(r.value);
      }
      return { value: out };
    }
    // Lista sin ids: se suma lo que agregó cada uno y se saca lo que sacó cada uno.
    const s = x => js(x);
    const bs = new Set(base.map(s)), ms = new Set(mine.map(s)), ts = new Set(theirs.map(s));
    const out = mine.filter(x => !(bs.has(s(x)) && !ts.has(s(x))));
    for (const x of theirs) if (!bs.has(s(x)) && !ms.has(s(x))) out.push(x);
    return { value: out };
  }

  /* ---------- Poner un registro en el estado ---------- */
  function getRec(state, coll, rid) {
    if (coll === '_') return state[rid];
    const arr = state[coll];
    if (!Array.isArray(arr)) return undefined;
    const rids = ridsOf(arr);
    const i = rids.indexOf(rid);
    return i < 0 ? undefined : arr[i];
  }
  // Devuelve un estado nuevo con el registro puesto (undefined = borrarlo).
  function putRec(state, coll, rid, value) {
    if (coll === '_') {
      if (COLL_SET.has(rid)) return state; // una lista vieja guardada entera: ya viaja cosa por cosa
      const s = { ...state };
      if (value === undefined) delete s[rid]; else s[rid] = value;
      return s;
    }
    const arr = Array.isArray(state[coll]) ? state[coll] : [];
    const rids = ridsOf(arr);
    const i = rids.indexOf(rid);
    let next;
    if (value === undefined) next = i < 0 ? arr : arr.filter((_, j) => j !== i);
    else if (i < 0) next = [...arr, value];
    else next = arr.map((x, j) => (j === i ? value : x));
    return next === arr ? state : { ...state, [coll]: next };
  }

  // Arma un estado entero a partir de los registros de la nube (aparato nuevo).
  function build(rows) {
    const s = {};
    const sorted = rows.filter(r => !r.deleted).sort((a, b) => (a.pos || 0) - (b.pos || 0));
    for (const r of sorted) {
      if (r.coll === '_') { if (!COLL_SET.has(r.rid)) s[r.rid] = r.data; }
      else (s[r.coll] = s[r.coll] || []).push(r.data);
    }
    return s;
  }

  /*
   * Aplica registros que llegan de la nube.
   * ctx = { local, base, revs }  (local y base son estados; revs: clave → revisión vista)
   * rows = [{ coll, rid, rev, data, deleted, by, device }]
   * Devuelve { local, base, revs, conflicts: [...], changed: bool }
   */
  function applyRemote(ctx, rows, { force } = {}) {
    let { local, base } = ctx;
    const revs = { ...ctx.revs };
    const conflicts = [];
    let changed = false;
    for (const r of rows) {
      const k = key(r.coll, r.rid);
      if (!force && revs[k] != null && revs[k] >= r.rev) continue;
      const theirs = r.deleted ? undefined : r.data;
      const b = getRec(base, r.coll, r.rid);
      const mine = getRec(local, r.coll, r.rid);
      revs[k] = r.rev;
      base = putRec(base, r.coll, r.rid, theirs);
      if (r.coll === '_' && SERVER_OWNED.has(r.rid)) {
        // Contador de la nube: manda la nube, salvo que acá se haya cambiado a mano la numeración.
        if (r.rid === 'remitoNumbering' && isObj(mine) && isObj(b) && mine.setAt && mine.setAt !== b.setAt && mine.setAt !== (theirs || {}).setAt) continue;
        if (!same(mine, theirs)) { local = putRec(local, r.coll, r.rid, theirs); changed = true; }
        continue;
      }
      let m = merge3(b, mine, theirs);
      if (m.conflict && r.coll === '_' && SOFT.has(r.rid)) m = { value: theirs };
      if (m.conflict) { conflicts.push({ key: k, coll: r.coll, rid: r.rid, rev: r.rev, base: b, mine, theirs, by: r.by || null, device: r.device || null }); continue; }
      if (!same(mine, m.value)) { local = putRec(local, r.coll, r.rid, m.value); changed = true; }
    }
    return { local, base, revs, conflicts, changed };
  }

  // Qué hay que subir: cambios locales menos los que están en choque y los contadores que ya maneja la nube.
  function pending(ctx, conflictKeys = new Set()) {
    const B = toRecords(ctx.base), L = toRecords(ctx.local);
    const skip = k => {
      if (conflictKeys.has(k)) return true;
      const [coll, rid] = splitKey(k);
      if (coll === '_' && COLL_SET.has(rid)) return true;
      // Los contadores (compras, clientes, hojas de ruta…) los lleva solo la nube, aunque todavía no exista:
      // si el aparato subiera el suyo, la nube le sumaría uno y el primer número saldría salteado.
      if (coll === '_' && SERVER_OWNED.has(rid) && rid !== 'remitoNumbering') return true;
      if (coll === '_' && rid === 'remitoNumbering' && ctx.revs[k] != null) {
        const l = ctx.local.remitoNumbering, b = ctx.base.remitoNumbering;
        return !(isObj(l) && l.setAt && (!isObj(b) || l.setAt !== b.setAt));
      }
      return false;
    };
    return diff(B, L, { skip }).map(c => ({ ...c, base: ctx.revs[c.key] != null ? ctx.revs[c.key] : null }));
  }

  // Resultado de subir: lo aplicado pasa a la base; lo que la nube cambió (números) o rechazó (choque) se junta.
  function afterPush(ctx, sent, res) {
    let { local, base } = ctx;
    const revs = { ...ctx.revs };
    const sentBy = new Map(sent.map(c => [c.key, c]));
    const fromServer = [];
    for (const a of res.applied || []) {
      const k = key(a.coll, a.rid);
      const c = sentBy.get(k);
      if (c && !('data' in a)) { base = putRec(base, a.coll, a.rid, c.deleted ? undefined : c.data); revs[k] = a.rev; continue; }
      if (c) { base = putRec(base, a.coll, a.rid, c.deleted ? undefined : c.data); revs[k] = a.rev - 1e-6; }
      fromServer.push({ coll: a.coll, rid: a.rid, rev: a.rev, data: a.data, deleted: false });
    }
    for (const x of res.conflicts || []) fromServer.push(x);
    const r = applyRemote({ local, base, revs }, fromServer);
    for (const k of Object.keys(r.revs)) if (r.revs[k] % 1) r.revs[k] = Math.ceil(r.revs[k]);
    return r;
  }

  // Elegir en un choque: 'mine' (queda lo de este aparato) o 'theirs' (lo que llegó).
  function resolve(ctx, conflict, choice) {
    let { local, base } = ctx;
    const revs = { ...ctx.revs, [conflict.key]: conflict.rev };
    base = putRec(base, conflict.coll, conflict.rid, conflict.theirs);
    if (choice === 'theirs') local = putRec(local, conflict.coll, conflict.rid, conflict.theirs);
    return { local, base, revs };
  }

  // Todos los registros como lote para la primera subida.
  function seedItems(state) {
    const out = [];
    for (const [k, t] of toRecords(state)) {
      const [coll, rid] = splitKey(k);
      out.push({ key: k, coll, rid, data: JSON.parse(t), deleted: false, base: null });
    }
    // Los datos sueltos primero (así los contadores quedan antes que las cosas).
    return [...out.filter(x => x.coll === '_'), ...out.filter(x => x.coll !== '_')];
  }

  // Nombre para mostrar de una cosa en un aviso de choque.
  const LABEL = { remitos: 'Remito', clients: 'Cliente', movements: 'Movimiento de caja', articles: 'Artículo', shipments: 'Envío', routes: 'Hoja de ruta',
    suppliers: 'Proveedor', purchases: 'Compra', workOrders: 'Orden de trabajo', accounts: 'Cuenta', cargas: 'Carga', stockMoves: 'Movimiento de stock' };
  function describe(c) {
    const v = c.mine || c.theirs || {};
    if (c.coll === '_') return 'Configuración (' + c.rid + ')';
    const what = LABEL[c.coll] || 'Dato';
    const name = v.number || v.name || v.code || v.clientName || v.notes || '';
    return what + (name ? ' ' + name : '');
  }

  return { COLLS, SERVER_OWNED, toRecords, diff, merge3, getRec, putRec, build, applyRemote, pending, afterPush, resolve, seedItems, describe, key, splitKey };
});
