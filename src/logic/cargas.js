/*
 * Cadelo — Cargas: para los negocios que trabajan por ciclos. Se van sumando artículos a un
 * cliente durante varios días y al final se genera el remito con todo junto.
 *  - Una sola carga abierta por cliente. Cada renglón guarda el día en que se cargó.
 *  - El stock baja al cargar (queda apartado para ese cliente); si se saca un renglón, vuelve.
 *  - No es deuda hasta generar el remito.
 *  - Aviso cuando una carga pasa de los días configurados (general o del cliente).
 * Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloRemitos || req('./remitos.js'), root.CadeloStock || req('./stock.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloCargas = api;
})(typeof self !== 'undefined' ? self : this, function (C, R, S) {
  'use strict';

  const r2 = C.round2;
  const cargas = s => s.cargas || [];
  const DEFAULT_DAYS = 15;

  function openFor(state, clientId) { return cargas(state).find(c => c.clientId === clientId) || null; }
  function byId(state, id) { return cargas(state).find(c => c.id === id) || null; }

  function totals(carga) {
    const lt = R.lineTotals(carga.lines || []);
    return { units: lt.units, total: lt.total };
  }

  // Saca el apartado de stock de una carga.
  function releaseStock(state, cargaId) {
    return { ...state, stockMoves: (state.stockMoves || []).filter(m => !(m.kind === 'carga' && m.refId === cargaId)) };
  }
  // Aparta en el stock los artículos de la carga (de cero, según los renglones de ahora).
  function reserveStock(state, carga) {
    let s = releaseStock(state, carga.id);
    for (const it of carga.lines) {
      if (!it.articleId) continue;
      const r = S.addMove(s, { articleId: it.articleId, date: it.addedOn || carga.startDate, qty: -it.qty, kind: 'carga', refId: carga.id, note: 'Carga de ' + (carga.clientName || '') });
      if (r.ok) s = r.state;
    }
    return s;
  }
  // Lo apartado en esta carga para un artículo (para mostrar el stock como si no estuviera apartado).
  function reservedIn(state, cargaId, articleId) {
    return r2(-(state.stockMoves || []).filter(m => m.kind === 'carga' && m.refId === cargaId && m.articleId === articleId).reduce((t, m) => t + m.qty, 0));
  }

  // Guarda la carga del cliente: crea una nueva o reemplaza los renglones de la abierta.
  function saveCarga(state, { clientId, lines, today = C.isoDate(new Date()), withStock = true }) {
    const cli = state.clients.find(c => c.id === clientId);
    if (!cli) return { ok: false, error: 'Elegí el cliente.' };
    const cl = R.cleanLines(lines);
    if (!cl.ok) return cl;
    if (!cl.lines.length) return { ok: false, error: 'La carga está vacía: agregá al menos un artículo.' };
    // cleanLines no conserva el día de carga: se lo devolvemos renglón por renglón.
    const src = (lines || []).filter(l => C.cleanName(l.desc) || l.qty || !(l.price == null || l.price === ''));
    const out = cl.lines.map((it, i) => ({ ...it, addedOn: (src[i] && src[i].addedOn) || today }));
    const cur = openFor(state, clientId);
    let carga = cur ? { ...cur, lines: out, clientName: cli.name, updatedAt: today } : { id: C.uid('cga'), clientId, clientName: cli.name, startDate: today, updatedAt: today, lines: out };
    // La carga reserva su número de remito desde el primer día: va en la bolsa y es el del remito final.
    let numbering = state.remitoNumbering;
    if (!carga.number) { const nx = R.nextNumber(state); carga = { ...carga, number: nx.number }; numbering = nx.numbering; }
    let s = { ...state, remitoNumbering: numbering, cargas: cur ? cargas(state).map(c => c.id === cur.id ? carga : c) : [...cargas(state), carga] };
    if (withStock) s = reserveStock(s, carga);
    return { ok: true, carga, state: s };
  }

  // Borra la carga entera: lo apartado vuelve al stock.
  // Si ya tenía número de remito, ese número queda como remito anulado para que no falte en la serie.
  function deleteCarga(state, id, { today = C.isoDate(new Date()), keepNumber = true } = {}) {
    const cg = byId(state, id);
    if (!cg) return { ok: false, error: 'No encontré esa carga.' };
    let s = releaseStock({ ...state, cargas: cargas(state).filter(c => c.id !== id) }, id);
    if (keepNumber && cg.number && !R.findByNumber(s, cg.number)) {
      const why = 'Carga borrada (tenía este número reservado)';
      const rem = { id: C.uid('rem'), number: cg.number, cargaNumber: cg.number, source: 'propio', date: cg.startDate, clientId: cg.clientId, clientName: cg.clientName,
        units: 0, total: 0, neto: 0, iva: 0, items: [], notes: '', payTo: null, status: 'anulado', annulment: { date: today < cg.startDate ? cg.startDate : today, reason: why },
        history: [{ date: today, what: 'Anulado: ' + why }], createdAt: today };
      s = { ...s, remitos: [...s.remitos, rem] };
    }
    return { ok: true, state: s };
  }

  // Cierra la carga para generar el remito: saca el apartado (el remito descuenta el stock) y la borra.
  function closeCarga(state, id) {
    return releaseStock({ ...state, cargas: cargas(state).filter(c => c.id !== id) }, id);
  }

  function daysFor(state, clientId) {
    const c = state.clients.find(x => x.id === clientId);
    return (c && c.cargaDays) || (state.alerts && state.alerts.cargaDays) || DEFAULT_DAYS;
  }
  function setClientDays(state, clientId, days) {
    const v = days === '' || days == null ? null : Number(String(days).replace(/\D/g, ''));
    if (v != null && (!Number.isInteger(v) || v < 1 || v > 365)) return { ok: false, error: 'Poné una cantidad de días entre 1 y 365, o dejalo vacío para usar el general.' };
    return { ok: true, state: { ...state, clients: state.clients.map(c => c.id === clientId ? { ...c, cargaDays: v } : c) } };
  }

  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

  // Cargas abiertas con sus totales, días abierta y si pasó el límite.
  // Primero las que pasaron los días; después, de la más vieja a la más nueva.
  function listOpen(state, today = C.isoDate(new Date())) {
    return cargas(state).map(c => {
      const t = totals(c); const days = daysBetween(c.startDate, today); const limit = daysFor(state, c.clientId);
      const cli = state.clients.find(x => x.id === c.clientId);
      return { carga: c, name: cli ? cli.name : c.clientName, units: t.units, total: t.total, days, limit, overdue: days > limit };
    }).sort((a, b) => (b.overdue - a.overdue) || a.carga.startDate.localeCompare(b.carga.startDate));
  }

  // Busca entre las cargas abiertas (lo que devuelve listOpen) por cliente, número de referencia
  // o código de artículo. Con solo números («1», «00000001») también encuentra por el número de la carga.
  function search(list, q, state = null) {
    const nq = C.normalizeText(q || '');
    if (!nq) return list;
    const digits = /^\d+$/.test(nq.replace(/\s/g, '')) ? Number(nq.replace(/\s/g, '')) : null;
    const arts = state && state.articles || [];
    return list.filter(x => {
      const c = x.carga;
      const codes = (c.lines || []).map(l => { const a = l.articleId ? arts.find(y => y.id === l.articleId) : null; return [l.code, l.desc, a && a.barcode, a && a.code].filter(Boolean).join(' '); }).join(' ');
      const hay = C.normalizeText([x.name, c.clientName, c.number, codes].filter(Boolean).join(' '));
      if (nq.split(' ').every(t => hay.includes(t))) return true;
      if (digits != null && c.number) { const m = String(c.number).match(/(\d+)\D*$/); if (m && Number(m[1]) === digits) return true; }
      return false;
    });
  }

  // Cuánto se cargó cada día, sumando las cargas abiertas de todos los clientes. El día más nuevo primero.
  function byDay(state) {
    const m = new Map();
    for (const c of cargas(state)) for (const l of c.lines || []) {
      const d = l.addedOn || c.startDate; const q = Number(l.qty) || 0;
      const x = m.get(d) || { date: d, units: 0, total: 0 };
      x.units = r2(x.units + q); x.total = r2(x.total + q * (Number(l.price) || 0)); m.set(d, x);
    }
    return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
  }

  return { openFor, byId, totals, saveCarga, deleteCarga, closeCarga, reservedIn, daysFor, setClientDays, listOpen, search, byDay, DEFAULT_DAYS };
});
