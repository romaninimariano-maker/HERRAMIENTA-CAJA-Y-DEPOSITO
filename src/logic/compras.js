/*
 * Cadelo — Compras por artículo: se carga la compra (pagada en el momento o a cuenta del
 * proveedor), se recibe en el depósito y recién ahí suma al stock. Si el costo cambió,
 * avisa y propone actualizar el precio de venta. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloCaja || req('./caja.js'), root.CadeloProveedores || req('./proveedores.js'), root.CadeloStock || req('./stock.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloCompras = api;
})(typeof self !== 'undefined' ? self : this, function (C, X, PV, S) {
  'use strict';
  const r2 = C.round2;
  const STATUS = { por_recibir: 'Por recibir', recibida: 'Recibida', con_diferencia: 'Recibida con diferencia', anulada: 'Anulada' };
  const purchases = s => s.purchases || [];
  const qtyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const moneyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : C.parseMoney(v); return n == null ? null : r2(n); };

  function cleanLines(state, lines) {
    const out = [];
    for (const l of lines || []) {
      const a = (state.articles || []).find(x => x.id === l.articleId);
      if (!a) return { error: 'Hay un renglón con un artículo que no existe.' };
      const qty = qtyOf(l.qty), cost = moneyOf(l.cost);
      if (qty == null || qty <= 0) return { error: 'Poné la cantidad de ' + a.name + '.' };
      if (cost == null || cost < 0) return { error: 'Poné el costo de ' + a.name + '.' };
      out.push({ articleId: a.id, qty, cost, subtotal: r2(qty * cost) });
    }
    if (!out.length) return { error: 'Agregá al menos un artículo.' };
    return { lines: out };
  }

  // pay: 'contado' (sale plata de una cuenta) o 'cuenta' (queda como factura a pagar al proveedor).
  function createPurchase(state, { date, supplierId, docNumber, lines, iva, pay, accountId, dueDate, notes }) {
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    const sp = supplierId ? (state.suppliers || []).find(p => p.id === supplierId) : null;
    if (supplierId && !sp) return { ok: false, error: 'Ese proveedor no existe.' };
    const cl = cleanLines(state, lines); if (cl.error) return { ok: false, error: cl.error };
    const neto = r2(cl.lines.reduce((t, l) => t + l.subtotal, 0));
    const ivaAmt = moneyOf(iva) || 0;
    if (ivaAmt < 0) return { ok: false, error: 'El IVA no se entiende.' };
    const total = r2(neto + ivaAmt);
    const seq = (state.purchaseSeq || 0) + 1;
    const p = { id: C.uid('cmp'), number: 'CP-' + String(seq).padStart(4, '0'), date, supplierId: sp ? sp.id : null, docNumber: C.cleanName(docNumber || ''), lines: cl.lines, neto, iva: ivaAmt, total, pay: pay === 'cuenta' ? 'cuenta' : 'contado', status: 'por_recibir', notes: C.cleanName(notes || ''), movementId: null, billId: null };
    let s = { ...state, purchaseSeq: seq };
    if (p.pay === 'cuenta') {
      if (!sp) return { ok: false, error: 'Para dejarla a cuenta, elegí el proveedor.' };
      if (!sp.ctaCte) s = PV.updateSupplier(s, sp.id, { ctaCte: true }).state;
      const r = PV.addBill(s, { supplierId: sp.id, date, number: p.docNumber || p.number, amount: total, dueDate, notes: 'Compra ' + p.number, purchaseId: p.id });
      if (!r.ok) return r;
      s = r.state; p.billId = r.bill.id;
    } else {
      let r;
      if (sp) {
        r = X.registerEgreso(s, { date, family: 'compra', detail: sp.name, accountId, amount: total, notes: 'Compra ' + p.number + (p.docNumber ? ' · ' + p.docNumber : '') });
        if (r.ok) { const mv = { ...r.movement, supplierId: sp.id, onAccount: false, purchaseId: p.id }; r = { ...r, movement: mv, state: { ...r.state, movements: r.state.movements.map(m => m.id === mv.id ? mv : m) } }; }
      } else {
        r = X.registerEgreso(s, { date, family: 'compra', detail: 'Compra ' + p.number + (p.docNumber ? ' · ' + p.docNumber : ''), accountId, amount: total });
        if (r.ok) { const mv = { ...r.movement, purchaseId: p.id }; r = { ...r, movement: mv, state: { ...r.state, movements: r.state.movements.map(m => m.id === mv.id ? mv : m) } }; }
      }
      if (!r.ok) return r;
      s = r.state; p.movementId = r.movement.id;
    }
    return { ok: true, purchase: p, state: { ...s, purchases: [...purchases(s), p] } };
  }

  // Recepción en el depósito: lo que llegó suma al stock con su costo.
  function receivePurchase(state, id, { date, received }) {
    const p = purchases(state).find(x => x.id === id);
    if (!p) return { ok: false, error: 'No encontré esa compra.' };
    if (p.status !== 'por_recibir') return { ok: false, error: 'Esa compra ya se recibió o está anulada.' };
    let s = state; let diff = false;
    const rec = [];
    for (const l of p.lines) {
      const q = received && received[l.articleId] != null && received[l.articleId] !== '' ? qtyOf(received[l.articleId]) : l.qty;
      if (q == null || q < 0) return { ok: false, error: 'Revisá las cantidades recibidas.' };
      if (q !== l.qty) diff = true;
      rec.push({ articleId: l.articleId, qty: q });
      if (q > 0) s = S.addMove(s, { articleId: l.articleId, date: date || C.isoDate(new Date()), qty: q, kind: 'compra', refId: p.id, note: p.number, cost: l.cost }).state;
      // Insumos chicos (cinta, teflón, grasa): se dan por usados al comprarlos.
      const art = (s.articles || []).find(x => x.id === l.articleId);
      if (q > 0 && art && art.consumable) s = S.addMove(s, { articleId: l.articleId, date: date || C.isoDate(new Date()), qty: -q, kind: 'orden', refId: p.id, note: 'Insumo: se da por usado al comprarlo' }).state;
    }
    const np = { ...p, status: diff ? 'con_diferencia' : 'recibida', received: rec, receivedDate: date || C.isoDate(new Date()) };
    return { ok: true, purchase: np, costChanges: costChanges(s, np), state: { ...s, purchases: purchases(s).map(x => x.id === id ? np : x) } };
  }

  // Artículos cuyo costo en la compra es distinto del de su ficha.
  function costChanges(state, p) {
    const out = [];
    for (const l of p.lines) {
      const a = (state.articles || []).find(x => x.id === l.articleId);
      if (a && a.cost !== l.cost) {
        const keepMarkup = a.cost ? S.margin(a.cost, a.price).markup : a.markup;
        out.push({ article: a, oldCost: a.cost, newCost: l.cost, oldPrice: a.price, newPrice: keepMarkup == null ? a.price : S.priceFromMarkup(l.cost, keepMarkup), markup: keepMarkup });
      }
    }
    return out;
  }
  // Actualiza el costo; si se pide, mantiene el mismo recargo y cambia el precio de venta.
  function applyCostUpdate(state, articleId, newCost, { keepMarkup = true } = {}) {
    const a = (state.articles || []).find(x => x.id === articleId);
    if (!a) return { ok: false, error: 'No encontré ese artículo.' };
    if (!keepMarkup) return S.updateArticle(state, articleId, { cost: newCost, priceMode: 'precio', price: a.price }, { source: 'compra' });
    const mk = a.priceMode === 'recargo' && a.markup != null ? a.markup : (a.cost ? S.margin(a.cost, a.price).markup : null);
    if (mk == null) return S.updateArticle(state, articleId, { cost: newCost }, { source: 'compra' });
    return S.updateArticle(state, articleId, { cost: newCost, priceMode: 'recargo', markup: mk }, { source: 'compra' });
  }

  // Anular: solo si todavía no se recibió. Se borra el pago o se anula la factura a pagar.
  function annulPurchase(state, id) {
    const p = purchases(state).find(x => x.id === id);
    if (!p) return { ok: false, error: 'No encontré esa compra.' };
    if (p.status !== 'por_recibir') return { ok: false, error: 'Ya se recibió: para corregir el stock, usá el conteo.' };
    let s = state;
    if (p.movementId) { const r = X.deleteMovement(s, p.movementId); if (!r.ok) return r; s = r.state; }
    if (p.billId) { const r = PV.annulBill(s, p.billId); if (!r.ok) return r; s = r.state; }
    return { ok: true, state: { ...s, purchases: purchases(s).map(x => x.id === id ? { ...x, status: 'anulada' } : x) } };
  }

  function pending(state) { return purchases(state).filter(p => p.status === 'por_recibir').sort((a, b) => a.date.localeCompare(b.date)); }

  return { STATUS, createPurchase, receivePurchase, costChanges, applyCostUpdate, annulPurchase, pending };
});
