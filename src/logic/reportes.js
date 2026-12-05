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
  const salesList = state => C.has(state, 'deposito') ? state.remitos.filter(r => r.status === 'vigente')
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
    const [pf, pt] = previousRange(from, to);
    const prev = r2(vig(state, pf, pt).reduce((t, r) => t + r.total, 0));
    const clients = new Set(list.map(r => r.clientId).filter(Boolean)).size;
    return { total, count: list.length, units, clients, ticket: list.length ? r2(total / list.length) : 0, prev, change: prev ? Math.round((total - prev) / prev * 100) : null };
  }

  // Ranking de clientes por lo que compraron en el período, con su participación y la comparación con el período anterior.
  function clientRanking(state, from, to) {
    const [pf, pt] = previousRange(from, to);
    const cur = new Map(), prev = new Map();
    for (const r of vig(state, from, to)) { const x = cur.get(r.clientId) || { total: 0, count: 0, units: 0 }; x.total = r2(x.total + r.total); x.count++; x.units += r.units || 0; cur.set(r.clientId, x); }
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

  return { previousRange, sales, clientRanking, unusualPurchases, setAlertLimit };
});
