/*
 * Cadelo — reportes: ventas por período y consumo por cliente, con ranking y avisos
 * de compras fuera de lo habitual. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloReportes = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const r2 = C.round2;
  // Ventas: los remitos vigentes; en Cadelo Caja sola (sin remitos), las ventas cobradas.
  // Las devoluciones de mercadería restan (en la fecha de la devolución).
  const returnsList = state => (state.movements || []).filter(m => m.type === 'credito').map(m => ({ date: m.date, total: -m.amount, units: -(m.returnItems || []).reduce((t, i) => t + i.qty, 0), clientId: m.clientId, isReturn: true, mv: m }));
  const salesList = state => C.has(state, 'deposito') ? [...state.remitos.filter(r => r.status === 'vigente'), ...returnsList(state)]
    : (state.movements || []).filter(m => m.type === 'cobro' && m.sale).map(m => ({ date: m.date, total: m.amount, units: 0, clientId: m.clientId }));
  const vig = (state, from, to) => salesList(state).filter(r => r.date >= from && r.date <= to);
  const addDays = (iso, k) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + k); return C.isoDate(d); };
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000) + 1;

  // Período anterior de la misma duración, para comparar.
  function previousRange(from, to) { const n = days(from, to); return [addDays(from, -n), addDays(from, -1)]; }

  function sales(state, from, to) {
    const list = vig(state, from, to);
    const total = r2(list.reduce((t, r) => t + r.total, 0));
    const units = list.reduce((t, r) => t + (r.units || 0), 0);
    const returns = r2(-list.filter(r => r.isReturn).reduce((t, r) => t + r.total, 0));
    const [pf, pt] = previousRange(from, to);
    const prev = r2(vig(state, pf, pt).reduce((t, r) => t + r.total, 0));
    const sold = list.filter(r => !r.isReturn);
    const clients = new Set(sold.map(r => r.clientId).filter(Boolean)).size;
    return { total, returns, count: sold.length, units, clients, ticket: sold.length ? r2(total / sold.length) : 0, prev, change: prev ? Math.round((total - prev) / prev * 100) : null };
  }

  // Ranking de clientes por lo que compraron en el período, con su participación y la comparación con el período anterior.
  function clientRanking(state, from, to) {
    const [pf, pt] = previousRange(from, to);
    const cur = new Map(), prev = new Map();
    for (const r of vig(state, from, to)) { const x = cur.get(r.clientId) || { total: 0, count: 0, units: 0 }; x.total = r2(x.total + r.total); if (!r.isReturn) x.count++; x.units += r.units || 0; cur.set(r.clientId, x); }
    for (const r of vig(state, pf, pt)) prev.set(r.clientId, r2((prev.get(r.clientId) || 0) + r.total));
    const sum = [...cur.values()].reduce((t, x) => t + x.total, 0);
    return [...cur.entries()].map(([clientId, x]) => {
      const c = state.clients.find(k => k.id === clientId);
      const p = prev.get(clientId) || 0;
      return { clientId, name: c ? c.name : 'Sin cliente', ...x, share: sum ? x.total / sum : 0, prev: p, change: p ? Math.round((x.total - p) / p * 100) : null };
    }).sort((a, b) => b.total - a.total);
  }

  /*
   * Avisos de compras fuera de lo habitual, mirando los últimos 7 días:
   * - si el cliente tiene un límite cargado (por semana), cuando lo supera;
   * - si no, con lo habitual medido: el promedio semanal de las semanas anteriores
   *   (hace falta al menos 2 semanas de historia); avisa si compra 1,5 veces más.
   */
  function unusualPurchases(state, today = C.isoDate(new Date()), { factor = 1.5, minWeeks = 2 } = {}) {
    const from = addDays(today, -6);
    const out = [];
    const first = state.remitos.reduce((m, r) => (!m || r.date < m ? r.date : m), null);
    for (const c of state.clients) {
      const week = r2(vig(state, from, today).filter(r => r.clientId === c.id).reduce((t, r) => t + r.total, 0));
      if (!week) continue;
      if (c.alertLimit) {
        if (week > c.alertLimit) out.push({ clientId: c.id, name: c.name, week, limit: c.alertLimit, reason: 'limite' });
        continue;
      }
      const mine = state.remitos.filter(r => r.clientId === c.id && r.status === 'vigente' && r.date < from);
      if (!mine.length || !first) continue;
      const start = mine.reduce((m, r) => (r.date < m ? r.date : m), mine[0].date);
      const weeks = Math.floor(days(start, addDays(from, -1)) / 7);
      if (weeks < minWeeks) continue;
      const avg = r2(mine.filter(r => r.date >= addDays(from, -weeks * 7)).reduce((t, r) => t + r.total, 0) / weeks);
      if (avg > 0 && week > avg * factor) out.push({ clientId: c.id, name: c.name, week, usual: avg, reason: 'habitual' });
    }
    return out.sort((a, b) => b.week - a.week);
  }

  function setAlertLimit(state, clientId, value) {
    const v = value === '' || value == null ? null : C.parseMoney(value);
    if (value !== '' && value != null && (v == null || v <= 0)) return { ok: false, error: 'El límite no se entiende.' };
    return { ok: true, state: { ...state, clients: state.clients.map(c => c.id === clientId ? { ...c, alertLimit: v } : c) } };
  }

  /*
   * Rentabilidad bruta: lo vendido menos lo que costó lo vendido (costo de la mercadería vendida).
   * Usa el costo guardado en cada renglón del remito el día de la venta. Si el negocio discrimina IVA,
   * se toma el importe sin IVA. Lo vendido sin costo conocido (remitos sin detalle, líneas libres o
   * artículos sin costo) se informa aparte, para saber qué parte de las ventas está medida.
   */
  function grossProfit(state, from, to) {
    const rems = state.remitos.filter(r => r.status === 'vigente' && r.date >= from && r.date <= to);
    const arts = new Map((state.articles || []).map(a => [a.id, a]));
    const rub = new Map((state.rubros || []).map(r => [r.id, r.name]));
    const sup = new Map((state.suppliers || []).map(p => [p.id, p.name]));
    const groups = { article: new Map(), rubro: new Map(), supplier: new Map(), client: new Map() };
    const add = (g, key, name, rev, cost, qty, disc = 0) => { const x = groups[g].get(key) || { key, name, revenue: 0, cost: 0, qty: 0, disc: 0 }; x.revenue = r2(x.revenue + rev); x.cost = r2(x.cost + cost); x.qty = r2(x.qty + qty); x.disc = r2(x.disc + disc); groups[g].set(key, x); };
    let revenue = 0, cost = 0, unmeasured = 0, total = 0, labor = 0, returned = 0, discounts = 0;
    for (const r of rems) {
      const f = r.total ? (r.neto != null ? r.neto : r.total) / r.total : 1;
      total += r.neto != null ? r.neto : r.total;
      const items = r.items || [];
      const itemsSum = items.reduce((t, it) => t + it.qty * it.price, 0);
      if (!items.length) { unmeasured += r.total * f; continue; }
      // Si el total del remito no coincide con la suma de renglones (descuento), se prorratea.
      const k = itemsSum ? r.total / itemsSum : 1;
      for (const it of items) {
        const rev = r2(it.qty * it.price * k * f);
        const c = state.clients.find(x => x.id === r.clientId);
        if (it.labor) {
          revenue += rev; labor += rev;
          add('client', r.clientId, c ? c.name : r.clientName || '—', rev, 0, 0);
          continue;
        }
        if (!it.articleId || it.cost == null) { unmeasured += rev; continue; }
        const cst = r2(it.qty * it.cost);
        const a = arts.get(it.articleId);
        // Descuentos dados: el % del renglón y la parte del descuento al total que le toca.
        const dsc = Math.max(r2((it.qty * (it.gross != null ? it.gross : it.price) - it.qty * it.price * k) * f), 0);
        revenue += rev; cost += cst; discounts += dsc;
        add('article', it.articleId, a ? a.name : it.desc, rev, cst, it.qty, dsc);
        add('rubro', a && a.rubroId ? a.rubroId : '-', a && a.rubroId ? rub.get(a.rubroId) || '—' : 'Sin rubro', rev, cst, it.qty, dsc);
        add('supplier', a && a.supplierId ? a.supplierId : '-', a && a.supplierId ? sup.get(a.supplierId) || '—' : 'Sin proveedor', rev, cst, it.qty, dsc);
        add('client', r.clientId, c ? c.name : r.clientName || '—', rev, cst, it.qty, dsc);
      }
    }
    // Devoluciones del período: restan lo vendido y el costo de lo que volvió.
    const ivaF = C.usesIva && C.usesIva(state.business.fiscal) ? C.splitIva(1000000, state.business.fiscal).neto / 1000000 : 1;
    for (const mv of (state.movements || []).filter(m => m.type === 'credito' && m.date >= from && m.date <= to)) {
      const remF = (() => { const r = mv.remitoId && state.remitos.find(x => x.id === mv.remitoId); return r && r.total ? (r.neto != null ? r.neto : r.total) / r.total : ivaF; })();
      total -= mv.amount * remF; returned += mv.amount * remF;
      const items = mv.returnItems || [];
      if (!items.length) { unmeasured -= mv.amount * remF; continue; }
      const c = state.clients.find(x => x.id === mv.clientId);
      for (const it of items) {
        const rev = r2(it.qty * it.price * remF);
        if (it.cost == null) { unmeasured -= rev; continue; }
        const cst = r2(it.qty * it.cost);
        const a = arts.get(it.articleId);
        revenue -= rev; cost -= cst;
        add('article', it.articleId, a ? a.name : it.desc, -rev, -cst, -it.qty);
        add('rubro', a && a.rubroId ? a.rubroId : '-', a && a.rubroId ? rub.get(a.rubroId) || '—' : 'Sin rubro', -rev, -cst, -it.qty);
        add('supplier', a && a.supplierId ? a.supplierId : '-', a && a.supplierId ? sup.get(a.supplierId) || '—' : 'Sin proveedor', -rev, -cst, -it.qty);
        add('client', mv.clientId, c ? c.name : '—', -rev, -cst, -it.qty);
      }
    }
    const fin = m => [...m.values()].map(x => ({ ...x, gain: r2(x.revenue - x.cost), margin: x.revenue ? Math.round((x.revenue - x.cost) / x.revenue * 1000) / 10 : null })).sort((a, b) => b.gain - a.gain);
    revenue = r2(revenue); cost = r2(cost);
    return {
      revenue, cost, gain: r2(revenue - cost), margin: revenue ? Math.round((revenue - cost) / revenue * 1000) / 10 : null,
      unmeasured: r2(Math.max(unmeasured, 0)), total: r2(total), discounts: r2(discounts), labor: r2(labor), returned: r2(returned), coverage: total ? Math.round(revenue / total * 100) : null,
      byArticle: fin(groups.article), byRubro: fin(groups.rubro), bySupplier: fin(groups.supplier), byClient: fin(groups.client),
    };
  }

  // Ranking de artículos vendidos en el período: por unidades, por pesos y por ganancia bruta.
  // La ganancia solo cuenta lo que tiene costo cargado. Las devoluciones restan.
  function topArticles(state, from, to, { rubroId = null, limit = 10 } = {}) {
    const arts = new Map((state.articles || []).map(a => [a.id, a]));
    const m = new Map();
    const add = (it, rev, sign) => {
      const a = arts.get(it.articleId);
      if (rubroId && (!a || a.rubroId !== rubroId)) return;
      const x = m.get(it.articleId) || { key: it.articleId, name: a ? a.name : it.desc, code: a ? (a.barcode || a.code || '') : (it.code || ''), qty: 0, revenue: 0, costRevenue: 0, cost: 0 };
      x.qty = r2(x.qty + sign * it.qty); x.revenue = r2(x.revenue + sign * rev);
      if (it.cost != null) { x.costRevenue = r2(x.costRevenue + sign * rev); x.cost = r2(x.cost + sign * it.qty * it.cost); }
      m.set(it.articleId, x);
    };
    for (const r of state.remitos) {
      if (r.status !== 'vigente' || r.date < from || r.date > to) continue;
      const items = (r.items || []);
      const f = r.total ? (r.neto != null ? r.neto : r.total) / r.total : 1;
      const itemsSum = items.reduce((t, it) => t + it.qty * it.price, 0);
      const k = itemsSum ? r.total / itemsSum : 1;
      for (const it of items) if (it.articleId && !it.labor) add(it, r2(it.qty * it.price * k * f), 1);
    }
    for (const mv of (state.movements || []).filter(x => x.type === 'credito' && x.date >= from && x.date <= to)) {
      const rem = mv.remitoId && state.remitos.find(x => x.id === mv.remitoId);
      const f = rem && rem.total ? (rem.neto != null ? rem.neto : rem.total) / rem.total : 1;
      for (const it of mv.returnItems || []) if (it.articleId) add(it, r2(it.qty * it.price * f), -1);
    }
    const list = [...m.values()].filter(x => x.qty > 0).map(x => ({ ...x, gain: x.costRevenue ? r2(x.costRevenue - x.cost) : null, margin: x.costRevenue ? Math.round((x.costRevenue - x.cost) / x.costRevenue * 1000) / 10 : null }));
    const byName = (a, b) => a.name.localeCompare(b.name, 'es');
    return {
      byUnits: list.slice().sort((a, b) => b.qty - a.qty || b.revenue - a.revenue || byName(a, b)).slice(0, limit),
      byRevenue: list.slice().sort((a, b) => b.revenue - a.revenue || b.qty - a.qty || byName(a, b)).slice(0, limit),
      byGain: list.filter(x => x.gain != null).sort((a, b) => b.gain - a.gain || byName(a, b)).slice(0, limit),
      noCost: list.filter(x => x.gain == null).length,
    };
  }

  // Artículos con stock que no se vendieron en el período (mercadería quieta).
  function stillArticles(state, from, to, stockMap) {
    const sold = new Set();
    for (const r of state.remitos) if (r.status === 'vigente' && r.date >= from && r.date <= to) for (const it of r.items || []) if (it.articleId) sold.add(it.articleId);
    return (state.articles || []).filter(a => a.active && a.type === 'producto' && (stockMap.get(a.id) || 0) > 0 && !sold.has(a.id))
      .map(a => ({ article: a, qty: stockMap.get(a.id), value: r2((stockMap.get(a.id) || 0) * (a.cost || 0)) })).sort((x, y) => y.value - x.value);
  }

  return { previousRange, sales, clientRanking, unusualPurchases, setAlertLimit, grossProfit, stillArticles, topArticles };
});
