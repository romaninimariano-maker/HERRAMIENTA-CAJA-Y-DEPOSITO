/*
 * Cadelo — Órdenes de trabajo (servicios: mecánico, gasista, técnico):
 * presupuesto → aprobado → en curso → terminado. Los materiales usados salen del stock
 * cuando se cargan; al terminar se genera el remito (mano de obra + materiales) y pasa
 * a la cuenta del cliente y a Caja. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloRemitos || req('./remitos.js'), root.CadeloStock || req('./stock.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloTrabajos = api;
})(typeof self !== 'undefined' ? self : this, function (C, R, S) {
  'use strict';
  const r2 = C.round2;
  const STATUS = { presupuesto: 'Presupuesto', aprobado: 'Aprobado', en_curso: 'En curso', terminado: 'Terminado', anulado: 'Anulado' };
  const NEXT = { presupuesto: 'aprobado', aprobado: 'en_curso', en_curso: 'terminado' };
  const orders = s => s.workOrders || [];
  const moneyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : C.parseMoney(v); return n == null ? null : r2(n); };
  const qtyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const find = (s, id) => orders(s).find(o => o.id === id);
  const put = (s, o) => ({ ...s, workOrders: orders(s).map(x => x.id === o.id ? o : x) });
  const log = (o, what, date) => ({ ...o, history: [...(o.history || []), { date: date || C.isoDate(new Date()), what }] });

  function createOrder(state, { clientId, date, equipment, problem }) {
    if (!state.clients.some(c => c.id === clientId)) return { ok: false, error: 'Elegí el cliente.' };
    if (!C.cleanName(equipment || '') && !C.cleanName(problem || '')) return { ok: false, error: 'Escribí qué hay que arreglar.' };
    const seq = (state.workOrderSeq || 0) + 1;
    const o = { id: C.uid('ot'), number: 'OT-' + String(seq).padStart(4, '0'), clientId, date: date || C.isoDate(new Date()), equipment: C.cleanName(equipment || ''), problem: C.cleanName(problem || ''),
      status: 'presupuesto', labor: [], parts: [], remitoId: null, history: [{ date: date || C.isoDate(new Date()), what: 'Abierta' }] };
    return { ok: true, order: o, state: { ...state, workOrders: [...orders(state), o], workOrderSeq: seq } };
  }

  function setLabor(state, id, labor) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    if (o.status === 'terminado' || o.status === 'anulado') return { ok: false, error: 'La orden ya está cerrada.' };
    const out = [];
    for (const l of labor || []) {
      const desc = C.cleanName(l.desc || ''), amount = moneyOf(l.amount);
      if (amount == null) continue;
      if (!desc) return { ok: false, error: 'Falta la descripción de la mano de obra.' };
      if (amount == null || amount < 0) return { ok: false, error: 'Falta el importe de «' + desc + '».' };
      out.push({ desc, amount });
    }
    return { ok: true, state: put(state, { ...o, labor: out }) };
  }

  // Materiales: en presupuesto o aprobado son estimados; con la orden en curso, salen del stock al cargarlos.
  function addPart(state, id, { articleId, qty, date }) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    if (o.status === 'terminado' || o.status === 'anulado') return { ok: false, error: 'La orden ya está cerrada.' };
    const a = (state.articles || []).find(x => x.id === articleId); if (!a) return { ok: false, error: 'No encontré ese artículo.' };
    const q = qtyOf(qty == null ? 1 : qty); if (q == null || q <= 0) return { ok: false, error: 'Poné la cantidad.' };
    const used = o.status === 'en_curso';
    const parts = o.parts.slice();
    const ex = parts.find(p => p.articleId === articleId && p.used === used);
    if (ex) Object.assign(ex, { qty: r2(ex.qty + q) }); else parts.push({ articleId, desc: a.name, qty: q, price: a.price == null ? 0 : a.price, cost: a.cost, used });
    let s = put(state, { ...o, parts: parts.map(p => ({ ...p })) });
    if (used) s = S.addMove(s, { articleId, date: date || C.isoDate(new Date()), qty: -q, kind: 'orden', refId: o.id, note: o.number }).state;
    return { ok: true, state: s };
  }
  function removePart(state, id, index, date) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    if (o.status === 'terminado' || o.status === 'anulado') return { ok: false, error: 'La orden ya está cerrada.' };
    const p = o.parts[index]; if (!p) return { ok: false, error: 'No encontré ese material.' };
    let s = put(state, { ...o, parts: o.parts.filter((_, i) => i !== index) });
    if (p.used) s = S.addMove(s, { articleId: p.articleId, date: date || C.isoDate(new Date()), qty: p.qty, kind: 'orden', refId: o.id, note: 'Devuelto de ' + o.number }).state;
    return { ok: true, state: s };
  }
  function setPartPrice(state, id, index, price) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    const v = moneyOf(price); if (v == null || v < 0) return { ok: false, error: 'El precio no se entiende.' };
    return { ok: true, state: put(state, { ...o, parts: o.parts.map((p, i) => i === index ? { ...p, price: v } : p) }) };
  }

  function totals(o) {
    const parts = o.status === 'presupuesto' || o.status === 'aprobado' ? o.parts : o.parts.filter(p => p.used);
    const labor = r2(o.labor.reduce((t, l) => t + l.amount, 0));
    const partsPrice = r2(parts.reduce((t, p) => t + p.qty * p.price, 0));
    const partsCost = r2(parts.reduce((t, p) => t + p.qty * (p.cost || 0), 0));
    return { labor, partsPrice, partsCost, total: r2(labor + partsPrice), gain: r2(labor + partsPrice - partsCost), gainParts: r2(partsPrice - partsCost) };
  }

  // Avanza de estado. Al pasar a "en curso", los materiales estimados pasan a usados y salen del stock.
  // Al terminar, se genera el remito y queda en la cuenta del cliente.
  function advance(state, id, { date, aliasAccountId } = {}) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    const to = NEXT[o.status]; if (!to) return { ok: false, error: 'La orden ya está cerrada.' };
    const d = date || C.isoDate(new Date());
    let s = state;
    let n = { ...o, status: to };
    if (to === 'en_curso') {
      n.parts = o.parts.map(p => ({ ...p, used: true }));
      for (const p of o.parts) if (!p.used) s = S.addMove(s, { articleId: p.articleId, date: d, qty: -p.qty, kind: 'orden', refId: o.id, note: o.number }).state;
    }
    if (to === 'terminado') {
      const t = totals(n);
      if (t.total <= 0) return { ok: false, error: 'Cargá la mano de obra o los materiales antes de terminar.' };
      const lines = [...n.labor.map(l => ({ desc: l.desc, qty: 1, price: l.amount, labor: true })),
        ...n.parts.filter(p => p.used).map(p => ({ desc: p.desc, qty: p.qty, price: p.price, articleId: p.articleId, cost: p.cost, decimal: true, fromOrder: true }))];
      const r = R.createRemito(s, { date: d, clientId: o.clientId, lines, notes: o.number + (o.equipment ? ' · ' + o.equipment : ''), aliasAccountId });
      if (!r.ok) return r;
      s = r.state; n.remitoId = r.remito.id;
    }
    n = log(n, STATUS[to], d);
    return { ok: true, order: n, state: put(s, n) };
  }

  function annulOrder(state, id, date) {
    const o = find(state, id); if (!o) return { ok: false, error: 'No encontré esa orden.' };
    if (o.status === 'terminado') return { ok: false, error: 'Ya está terminada: anulá su remito.' };
    if (o.status === 'anulado') return { ok: false, error: 'Ya está anulada.' };
    let s = state;
    for (const p of o.parts) if (p.used) s = S.addMove(s, { articleId: p.articleId, date: date || C.isoDate(new Date()), qty: p.qty, kind: 'orden', refId: o.id, note: 'Anulada ' + o.number }).state;
    return { ok: true, state: put(s, log({ ...o, status: 'anulado' }, 'Anulada', date)) };
  }

  // Texto del presupuesto para mandar por WhatsApp.
  function budgetText(state, o) {
    const c = state.clients.find(x => x.id === o.clientId);
    const t = totals(o);
    const lines = [...o.labor.map(l => '• ' + l.desc + ': ' + C.formatMoney(l.amount)), ...o.parts.map(p => '• ' + p.desc + (p.qty !== 1 ? ' x' + String(p.qty).replace('.', ',') : '') + ': ' + C.formatMoney(r2(p.qty * p.price)))];
    return 'Hola' + (c ? ' ' + c.name.split(' ')[0] : '') + ', te paso el presupuesto ' + o.number + (o.equipment ? ' (' + o.equipment + ')' : '') + ':\n' + lines.join('\n') + '\nTotal: ' + C.formatMoney(t.total) + (state.business.name ? '\n' + state.business.name : '');
  }

  return { STATUS, NEXT, createOrder, setLabor, addPart, removePart, setPartPrice, totals, advance, annulOrder, budgetText };
});
