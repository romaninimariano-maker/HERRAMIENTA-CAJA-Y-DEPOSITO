/*
 * Cadelo — Reporte de Control: todo lo que sale de la operatoria normal, para revisar qué pasó,
 * cuándo y por qué. Funciones puras: reciben el estado y un período (desde, hasta) y devuelven listas.
 * Quién lo hizo: sale de la firma del usuario (desde el ingreso con usuario); lo de antes queda sin nombre.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloControl = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const r2 = C.round2;
  const day = v => String(v || '').slice(0, 10);
  const inRange = (d, f, t) => { const x = day(d); return !!x && x >= f && x <= t; };
  const daysBetween = (a, b) => Math.round((Date.parse(day(b) + 'T00:00:00Z') - Date.parse(day(a) + 'T00:00:00Z')) / 86400000);
  const sumBy = (list, k) => r2(list.reduce((t, x) => t + (Number(x[k]) || 0), 0));
  const groupTotals = (list, keyOf, amountOf) => {
    const m = new Map();
    for (const x of list) { const k = keyOf(x) || 'Sin motivo'; const g = m.get(k) || { key: k, count: 0, amount: 0 }; g.count++; g.amount = r2(g.amount + (amountOf(x) || 0)); m.set(k, g); }
    return [...m.values()].sort((a, b) => b.count - a.count || b.amount - a.amount);
  };
  const LATE_DAYS = 3;

  function report(state, from, to, { lateDays = LATE_DAYS } = {}) {
    const clients = new Map((state.clients || []).map(c => [c.id, c.name]));
    const accounts = new Map((state.accounts || []).map(a => [a.id, a.name]));
    const articles = new Map((state.articles || []).map(a => [a.id, a]));
    const cli = id => clients.get(id) || '—';
    const accName = id => accounts.get(id) || '—';
    const remitos = state.remitos || [];
    const movs = state.movements || [];
    const sm = state.stockMoves || [];
    const remById = new Map(remitos.map(r => [r.id, r]));

    // 1. Remitos anulados
    const paidTo = new Map();
    for (const mv of movs) if (mv.type === 'cobro' && mv.allocations) for (const al of mv.allocations) paidTo.set(al.remitoId, r2((paidTo.get(al.remitoId) || 0) + al.amount));
    const anulados = remitos.filter(r => r.status === 'anulado' && r.annulment && inRange(r.annulment.date, from, to)).map(r => ({
      id: r.id, number: r.number, client: r.clientName || cli(r.clientId), date: r.date, annulDate: r.annulment.date, reason: r.annulment.reason,
      total: r.total || 0, units: r.units, paid: paidTo.get(r.id) || 0, backToStock: sm.some(m => m.kind === 'anulacion' && m.refId === r.id),
      origin: r.source === 'propio' ? 'Hecho en Cadelo' : 'Importado', by: r.annulment.by || r.updatedBy || '',
    })).sort((a, b) => b.annulDate.localeCompare(a.annulDate));

    // 2. Remitos modificados (corregidos en Cadelo o cambiados al volver a importar)
    const modificados = [];
    for (const r of remitos) for (const hst of r.history || []) {
      if (!hst.from || !hst.to || !inRange(hst.date, from, to)) continue;
      modificados.push({ id: r.id, number: r.number, client: r.clientName || cli(r.clientId), date: hst.date, what: hst.what,
        fromTotal: hst.from.total || 0, toTotal: hst.to.total || 0, diff: r2((hst.to.total || 0) - (hst.from.total || 0)),
        fromUnits: hst.from.units, toUnits: hst.to.units, fromDesc: hst.from.desc || '', toDesc: hst.to.desc || '', by: hst.by || '' });
    }
    modificados.sort((a, b) => b.date.localeCompare(a.date));

    // 3. Ajustes de caja (arqueo, rendición de la moto, planilla) y movimientos borrados
    const counts = state.cashCounts || [];
    const ajustes = movs.filter(m => m.type === 'ajuste' && inRange(m.date, from, to)).map(m => {
      const n = m.notes || '';
      const origen = /^Diferencia de arqueo/.test(n) ? 'Arqueo' : /^Diferencia en la rendición/.test(n) ? 'Rendición del mensajero' : (m.importAdjust || /^Planilla/.test(n)) ? 'Planilla' : 'Otro';
      const cc = origen === 'Arqueo' ? counts.find(c => c.date === m.date && c.accountId === m.accountId && r2(c.diff) === r2(m.amount)) : null;
      return { id: m.id, date: m.date, account: accName(m.accountId), origen, amount: m.amount, notes: n, expected: cc ? cc.expected : null, counted: cc ? cc.counted : null, by: m.createdBy || '' };
    }).sort((a, b) => b.date.localeCompare(a.date));
    const ajustesPorCuenta = groupTotals(ajustes, x => x.account, x => x.amount);
    const borrados = (state.log || []).filter(l => /^Baja: /.test(l.what || '') && inRange(l.at, from, to)).map(l => ({
      at: day(l.at), what: l.what.replace(/^Baja: /, ''), amount: l.amount || 0,
      date: l.mv ? l.mv.date : null, account: l.mv ? (l.mv.type === 'transferencia' ? accName(l.mv.fromAccountId) + ' → ' + accName(l.mv.toAccountId) : accName(l.mv.accountId)) : null,
      detail: l.mv ? (l.mv.detail || l.mv.notes || (l.mv.clientId ? cli(l.mv.clientId) : '')) : null, full: !!l.mv, by: l.by || '',
    })).sort((a, b) => b.at.localeCompare(a.at));

    // 4. Bajas de stock (conteo y bajas directas), valorizadas a costo
    const stockMoves = sm.filter(m => (m.kind === 'ajuste' || m.kind === 'baja') && inRange(m.date, from, to)).map(m => {
      const a = articles.get(m.articleId) || {};
      const cost = m.cost != null ? m.cost : a.cost;
      return { id: m.id, date: m.date, article: a.name || '—', code: a.barcode || a.code || '', rubroId: a.rubroId || null, qty: m.qty,
        reason: m.note || (m.kind === 'baja' ? 'Baja' : 'Conteo'), how: m.kind === 'baja' ? 'Baja directa' : 'Conteo', cost: cost == null ? null : cost, value: cost == null ? null : r2(Math.abs(m.qty) * cost), by: m.createdBy || '' };
    }).sort((a, b) => b.date.localeCompare(a.date));
    const bajas = stockMoves.filter(x => x.qty < 0), sobrantes = stockMoves.filter(x => x.qty > 0);
    const rubros = new Map((state.rubros || []).map(r => [r.id, r.name]));
    const bajasPorMotivo = groupTotals(bajas, x => x.reason, x => x.value);
    const bajasPorRubro = groupTotals(bajas, x => rubros.get(x.rubroId) || 'Sin rubro', x => x.value);

    // 5. Saldos a favor dados de baja y devoluciones de plata
    const saldosBaja = movs.filter(m => m.type === 'vencimiento' && inRange(m.date, from, to)).map(m => ({ id: m.id, date: m.date, client: cli(m.clientId), amount: m.amount, notes: m.notes || '', by: m.createdBy || '' }));
    const devPlata = movs.filter(m => m.type === 'devolucion' && inRange(m.date, from, to)).map(m => ({ id: m.id, date: m.date, client: cli(m.clientId), account: accName(m.accountId), amount: m.amount, by: m.createdBy || '' }));

    // 6. Devoluciones y cambios de mercadería
    const devMerc = movs.filter(m => m.type === 'credito' && m.returnItems && m.returnItems.length && inRange(m.date, from, to)).map(m => ({
      id: m.id, date: m.date, client: cli(m.clientId), amount: m.amount, reason: m.notes || '',
      items: m.returnItems.map(i => i.desc + (i.qty !== 1 ? ' x' + i.qty : '')).join(', '), remito: m.remitoId && remById.get(m.remitoId) ? remById.get(m.remitoId).number : '', by: m.createdBy || '' }));
    const cambios = (state.exchanges || []).filter(e => inRange(e.date, from, to)).map(e => ({ date: e.date, client: cli(e.clientId), note: e.note || '', diff: e.diff || 0, kind: e.kind, by: e.createdBy || '' }));

    // 7. Cargas con fecha vieja: entradas cargadas en el período con fecha de varios días antes
    const late = [];
    for (const m of movs) {
      if (!m.createdAt || m.importKey || m.importAdjust || !inRange(m.createdAt, from, to)) continue;
      const d = daysBetween(m.date, m.createdAt);
      if (d > lateDays) late.push({ what: (({ cobro: 'Cobro', egreso: 'Gasto', retiro: 'Retiro', aporte: 'Aporte', transferencia: 'Pase entre cuentas', ajuste: 'Ajuste', credito: 'Saldo a favor', aplicacion: 'Uso de saldo a favor', devolucion: 'Devolución de dinero', vencimiento: 'Saldo a favor dado de baja' })[m.type] || m.type) + (m.clientId ? ' · ' + cli(m.clientId) : m.detail ? ' · ' + m.detail : ''),
        date: m.date, loadedOn: day(m.createdAt), days: d, amount: m.amount, by: m.createdBy || '' });
    }
    for (const r of remitos) {
      if (r.source !== 'propio' || !r.createdAt || !inRange(r.createdAt, from, to)) continue;
      const d = daysBetween(r.date, r.createdAt);
      if (d > lateDays) late.push({ what: 'Remito ' + r.number + ' · ' + (r.clientName || cli(r.clientId)), date: r.date, loadedOn: day(r.createdAt), days: d, amount: r.total || 0, by: r.createdBy || '' });
    }
    late.sort((a, b) => b.days - a.days);

    // 8. Envíos cancelados y rendiciones con diferencia
    const cancelados = (state.shipments || []).filter(s => s.status === 'cancelado' && inRange(s.cancelledAt || s.createdAt, from, to)).map(s => ({
      id: s.id, number: s.number, client: cli(s.clientId), date: s.cancelledAt || null, created: day(s.createdAt), reason: s.cancelReason || '',
      remitos: (s.remitoIds || []).map(id => (remById.get(id) || {}).number).filter(Boolean).join(', '), by: s.updatedBy || '' }));
    const couriers = new Map((state.couriers || []).map(c => [c.id, c.name]));
    const rendiciones = (state.routes || []).filter(r => r.status === 'rendida' && r.settlement && r.settlement.diff && inRange(r.settlement.date, from, to)).map(r => ({
      id: r.id, number: r.number, courier: couriers.get(r.courierId) || '—', date: r.settlement.date, shouldBring: r.settlement.shouldBring, brought: r.settlement.brought, diff: r.settlement.diff, by: r.settlement.by || r.updatedBy || '' }));

    // 9. Remitos en $ 0 y vendidos por debajo del precio de lista
    const enCero = remitos.filter(r => r.status === 'vigente' && !(r.total > 0) && inRange(r.date, from, to)).map(r => ({ id: r.id, number: r.number, client: r.clientName || cli(r.clientId), date: r.date, units: r.units, origin: r.source === 'propio' ? 'Hecho en Cadelo' : 'Importado', by: r.createdBy || '' }));
    // Descuentos: % en un renglón, precio puesto a mano por debajo de la lista y descuento al total (con su motivo).
    const bajoLista = [];
    for (const r of remitos) {
      if (r.status !== 'vigente' || !inRange(r.date, from, to)) continue;
      const items = r.items || [];
      const pct = items.filter(i => i.disc > 0);
      const lines = items.filter(i => !(i.disc > 0) && i.listPrice != null && i.price < i.listPrice);
      const itemsSum = r2(items.reduce((t, i) => t + i.qty * i.price, 0));
      const totalDisc = r.discount ? r.discount.amount : itemsSum > 0 && r.total < itemsSum ? r2(itemsSum - r.total) : 0;
      if (!lines.length && !pct.length && !totalDisc) continue;
      const lineDisc = r2(lines.reduce((t, i) => t + i.qty * (i.listPrice - i.price), 0) + pct.reduce((t, i) => t + i.qty * (i.gross - i.price), 0));
      const txt = [
        ...pct.map(i => i.desc + ': −' + String(i.disc).replace('.', ',') + ' % (' + C.formatMoney(i.gross) + ' → ' + C.formatMoney(i.price) + ')' + (i.qty !== 1 ? ' x' + i.qty : '')),
        ...lines.map(i => i.desc + ': ' + C.formatMoney(i.price) + ' (lista ' + C.formatMoney(i.listPrice) + ')' + (i.qty !== 1 ? ' x' + i.qty : '')),
      ].join(' · ');
      bajoLista.push({ id: r.id, number: r.number, client: r.clientName || cli(r.clientId), date: r.date, total: r.total, lines: txt,
        discount: r2(lineDisc + totalDisc), totalDisc, totalPct: r.discount && r.discount.kind === 'pct' ? r.discount.value : null, reason: r.discount ? r.discount.reason : '',
        by: (r.discount && r.updatedBy) || r.createdBy || '' });
    }
    bajoLista.sort((a, b) => b.date.localeCompare(a.date));

    // 10. Cambios de costo y de precio de los artículos
    const precios = (state.priceLog || []).filter(p => inRange(p.date, from, to)).map(p => {
      const a = articles.get(p.articleId) || {};
      return { id: p.id, date: p.date, article: a.name || '—', source: p.source === 'compra' ? 'Compra' : p.source === 'importación' ? 'Importación' : 'Ficha del artículo',
        fromCost: p.from.cost, toCost: p.to.cost, fromPrice: p.from.price, toPrice: p.to.price, by: p.createdBy || '' };
    }).sort((a, b) => b.date.localeCompare(a.date));

    return {
      from, to, lateDays,
      anulados, anuladosPorMotivo: groupTotals(anulados, x => x.reason, x => x.total), anuladosTotal: sumBy(anulados, 'total'),
      modificados, modificadosDiff: sumBy(modificados, 'diff'),
      ajustes, ajustesPorCuenta, faltantes: r2(ajustes.filter(x => x.amount < 0).reduce((t, x) => t - x.amount, 0)), sobrantesCaja: sumBy(ajustes.filter(x => x.amount > 0), 'amount'), borrados,
      bajas, sobrantes, bajasPorMotivo, bajasPorRubro, bajasValor: sumBy(bajas, 'value'),
      saldosBaja, saldosBajaTotal: sumBy(saldosBaja, 'amount'), devPlata, devPlataTotal: sumBy(devPlata, 'amount'),
      devMerc, devMercTotal: sumBy(devMerc, 'amount'), cambios,
      late, cancelados, rendiciones, rendicionesDiff: sumBy(rendiciones, 'diff'),
      enCero, bajoLista, bajoListaTotal: sumBy(bajoLista, 'discount'), precios,
    };
  }

  return { report, LATE_DAYS };
});
