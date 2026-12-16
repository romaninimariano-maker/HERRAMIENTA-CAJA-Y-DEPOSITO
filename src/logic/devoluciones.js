/*
 * Cadelo — Correcciones, devoluciones y cambios. Todo se trabaja desde Cadelo, también los
 * remitos importados. Funciones puras.
 *  - Corregir remito: mientras la mercadería no salió. Mismo número; lo que se saca vuelve al
 *    stock; si ya estaba pagado de más, la diferencia queda a favor; queda la historia.
 *  - Devolución: lo que vuelve entra al stock y queda saldo a favor (o se devuelve la plata),
 *    al precio al que se vendió. Resta de las ventas y de la rentabilidad.
 *  - Cambio: mismo código (otro talle sin diferenciar) no mueve nada; si no, es una devolución
 *    más un remito nuevo pagado con ese saldo a favor.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloCaja || req('./caja.js'), root.CadeloRemitos || req('./remitos.js'),
    root.CadeloStock || req('./stock.js'), root.CadeloDeposito || req('./deposito.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloDevoluciones = api;
})(typeof self !== 'undefined' ? self : this, function (C, X, R, S, D) {
  'use strict';
  const r2 = C.round2;
  const qtyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

  // ¿La mercadería del remito ya salió? (envío en camino o entregado)
  function hasLeft(state, remito) {
    if (!D || !C.has(state, 'deposito')) return false;
    const sh = D.activeShipmentOf(state, remito.id);
    return !!(sh && (sh.status === 'en_camino' || sh.status === 'entregado'));
  }
  function canCorrect(state, remito) {
    if (!remito || remito.status !== 'vigente') return { ok: false, error: 'Solo se corrige un remito vigente.' };
    if (hasLeft(state, remito)) return { ok: false, error: 'La mercadería ya salió: si te devuelven algo, cargalo como devolución en la ficha del cliente.' };
    return { ok: true };
  }
  const descOf = r => (r.items || []).length ? r.items.map(i => i.desc + (i.qty !== 1 ? ' x' + String(i.qty).replace('.', ',') : '') + (i.disc ? ' −' + String(i.disc).replace('.', ',') + ' %' : '')).join(', ') : null;

  // Con detalle: lines (como en createRemito). Sin detalle: total y unidades.
  function correctRemito(state, id, { lines, total, units, date, reason, discount }) {
    const r = state.remitos.find(x => x.id === id);
    const ok = canCorrect(state, r); if (!ok.ok) return ok;
    const d = date || C.isoDate(new Date());
    let n;
    if ((r.items || []).length || (lines && lines.length)) {
      const cl = R.cleanLines(lines); if (!cl.ok) return cl;
      if (!cl.lines.length) return { ok: false, error: 'El remito tiene que tener al menos un renglón. Si no lleva nada, anulalo.' };
      const lt = R.lineTotals(cl.lines);
      n = { items: cl.lines, units: lt.units, total: lt.total };
    } else {
      const t = C.parseMoney(total);
      if (t == null || t <= 0) return { ok: false, error: 'Poné el importe total.' };
      const u = units === '' || units == null ? null : Number(units);
      if (u != null && (!Number.isInteger(u) || u < 0)) return { ok: false, error: 'Las unidades tienen que ser un número entero.' };
      n = { items: [], units: u, total: r2(t) };
    }
    // Descuento al total (si no se manda, queda el que tenía).
    const dsc = R.discountOf(n.total, discount === undefined ? r.discount && { kind: r.discount.kind, value: r.discount.value, reason: r.discount.reason } : discount); if (!dsc.ok) return dsc;
    const subtotal = n.total;
    if (dsc.info) n.total = r2(n.total - dsc.info.amount);
    if (n.total === r.total && n.units === r.units && JSON.stringify(n.items) === JSON.stringify(r.items || []) && JSON.stringify(dsc.info) === JSON.stringify(r.discount || null)) return { ok: false, error: 'No cambiaste nada.' };
    const a = C.splitIva(n.total, state.business.fiscal);
    const upd = { ...r, items: n.items, units: n.units, total: a.total, neto: a.neto, iva: a.iva, corrected: true, correctedAt: d,
      history: [...(r.history || []), { date: d, what: 'Corregido en Cadelo' + (C.cleanName(reason || '') ? ': ' + C.cleanName(reason) : ''), from: { total: r.total, units: r.units, desc: descOf(r) }, to: { total: a.total, units: n.units, desc: descOf(n) } }] };
    if (dsc.info) { upd.subtotal = subtotal; upd.discount = dsc.info; } else { delete upd.subtotal; delete upd.discount; }
    let s = { ...state, remitos: state.remitos.map(x => x.id === id ? upd : x) };
    // Stock: solo la diferencia por artículo.
    const diff = new Map();
    for (const it of r.items || []) if (it.articleId && !it.fromOrder) diff.set(it.articleId, (diff.get(it.articleId) || 0) + it.qty);
    for (const it of n.items) if (it.articleId && !it.fromOrder) diff.set(it.articleId, (diff.get(it.articleId) || 0) - it.qty);
    for (const [articleId, q] of diff) if (q) s = S.addMove(s, { articleId, date: d, qty: q, kind: 'correccion', refId: r.id, note: 'Corrección remito ' + r.number }).state;
    return { ok: true, remito: upd, state: s };
  }

  // Precio al que se le vendió el artículo al cliente (último remito vigente que lo tiene), ya con descuentos.
  function salePrice(state, clientId, articleId) {
    const rems = state.remitos.filter(r => r.clientId === clientId && r.status === 'vigente' && (r.items || []).some(i => i.articleId === articleId))
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    const a = (state.articles || []).find(x => x.id === articleId);
    if (!rems.length) return { price: a && a.price != null ? a.price : 0, cost: a ? a.cost : null, remitoId: null, fromRemito: false };
    const r = rems[0];
    const itemsSum = r.items.reduce((t, i) => t + i.qty * i.price, 0);
    const k = itemsSum ? r.total / itemsSum : 1;
    const it = r.items.find(i => i.articleId === articleId);
    return { price: r2(it.price * k), cost: it.cost, remitoId: r.id, remitoNumber: r.number, fromRemito: true };
  }

  // Devolución con artículos: entran al stock y queda saldo a favor (o se devuelve la plata).
  function returnGoods(state, { date, clientId, items, refund, accountId, reason, forExchange }) {
    const d = date || C.isoDate(new Date());
    const list = [];
    for (const it of items || []) {
      const q = qtyOf(it.qty); if (!q || q <= 0) continue;
      const sp = salePrice(state, clientId, it.articleId);
      const price = it.price != null && it.price !== '' ? (typeof it.price === 'number' ? it.price : C.parseMoney(it.price)) : sp.price;
      if (price == null || price < 0) return { ok: false, error: 'Revisá el precio de lo devuelto.' };
      const a = (state.articles || []).find(x => x.id === it.articleId);
      if (!a) return { ok: false, error: 'No encontré ese artículo.' };
      list.push({ articleId: a.id, desc: a.name, qty: q, price: r2(price), cost: sp.cost != null ? sp.cost : a.cost, remitoId: sp.remitoId });
    }
    if (!list.length) return { ok: false, error: 'Escaneá o buscá lo que devuelve.' };
    const amount = r2(list.reduce((t, i) => t + i.qty * i.price, 0));
    const r = X.registerReturn(state, { date: d, clientId, amount, reason: reason || 'Devolución: ' + list.map(i => i.desc + (i.qty !== 1 ? ' x' + i.qty : '')).join(', '), refund, accountId, items: list, remitoId: list[0].remitoId, forExchange });
    if (!r.ok) return r;
    const s = S.returnArticles(r.state, { date: d, items: list, note: 'Devolución', refId: r.movement.id });
    return { ok: true, amount, applied: r.applied || 0, movement: r.movement, state: s };
  }

  /*
   * Cambio: inItems vuelve, outItems se lleva. Si es el mismo código y la misma cantidad, no mueve
   * nada (queda anotado). Si no: devolución (saldo a favor) + remito nuevo con lo que se lleva,
   * pagado con ese saldo. Si lo nuevo sale más, queda la diferencia a pagar; si sale menos, a favor.
   */
  function exchange(state, { date, clientId, inItems, outItems }) {
    const d = date || C.isoDate(new Date());
    const cli = state.clients.find(c => c.id === clientId); if (!cli) return { ok: false, error: 'Elegí el cliente.' };
    const norm = l => (l || []).map(x => ({ articleId: x.articleId, qty: qtyOf(x.qty) })).filter(x => x.qty > 0);
    const ins = norm(inItems), outs = norm(outItems);
    if (!ins.length) return { ok: false, error: 'Escaneá lo que devuelve.' };
    if (!outs.length) return { ok: false, error: 'Escaneá lo que se lleva.' };
    const key = l => l.map(x => x.articleId + ':' + x.qty).sort().join('|');
    const name = id => { const a = (state.articles || []).find(x => x.id === id); return a ? a.name : '—'; };
    const txt = l => l.map(x => name(x.articleId) + (x.qty !== 1 ? ' x' + x.qty : '')).join(', ');
    const rec = { id: C.uid('cmb'), date: d, clientId, in: ins, out: outs };
    if (key(ins) === key(outs)) {
      return { ok: true, kind: 'mismo', exchange: { ...rec, kind: 'mismo', diff: 0 }, state: { ...state, exchanges: [...(state.exchanges || []), { ...rec, kind: 'mismo', diff: 0, note: 'Cambio de ' + txt(ins) + ' (mismo artículo, sin movimientos)' }] } };
    }
    const ret = returnGoods(state, { date: d, clientId, items: ins, reason: 'Cambio: devolvió ' + txt(ins), forExchange: true });
    if (!ret.ok) return ret;
    let s = ret.state;
    const lines = outs.map(x => S.lineFromArticle((s.articles || []).find(a => a.id === x.articleId), x.qty));
    const rm = R.createRemito(s, { date: d, clientId, lines, notes: 'Cambio: se lleva ' + txt(outs) });
    if (!rm.ok) return rm;
    s = S.applyRemito(rm.state, rm.remito);
    const ap = X.applyCredit(s, { date: d, clientId, remitoId: rm.remito.id });
    if (ap.ok) s = ap.state;
    const diff = r2(rm.remito.total - ret.amount);
    const ex = { ...rec, kind: 'cambio', diff, remitoId: rm.remito.id, returnId: ret.movement.id, note: 'Cambio: devolvió ' + txt(ins) + ', se lleva ' + txt(outs) };
    return { ok: true, kind: 'cambio', diff, remito: rm.remito, exchange: ex, state: { ...s, exchanges: [...(s.exchanges || []), ex] } };
  }

  return { hasLeft, canCorrect, correctRemito, salePrice, returnGoods, exchange };
});
