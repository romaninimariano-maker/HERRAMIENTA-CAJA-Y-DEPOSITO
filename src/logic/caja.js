/*
 * Cadelo — Caja: cobros, egresos, retiros y aportes, pases entre cuentas,
 * saldo a favor, deudores, arqueo y cierre de semana. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloCaja = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const r2 = C.round2;
  const FAMILIES = {
    compra: { label: 'Compra de mercadería', kind: 'compra' },
    fijos: { label: 'Gastos fijos', kind: 'pago' },
    variables: { label: 'Gastos variables', kind: 'pago' },
    sueldos: { label: 'Sueldos y adelantos', kind: 'pago' },
    envios: { label: 'Envíos y mensajería', kind: 'pago' },
    impuestos: { label: 'Impuestos', kind: 'pago' },
  };
  const TYPES = {
    cobro: 'Cobro', egreso: 'Egreso', retiro: 'Retiro de ganancias', aporte: 'Aporte de socio',
    transferencia: 'Pase entre cuentas', ajuste: 'Ajuste de arqueo', credito: 'Saldo a favor', aplicacion: 'Uso de saldo a favor', devolucion: 'Devolución de dinero', vencimiento: 'Saldo a favor dado de baja',
  };

  const movs = s => s.movements || [];
  const acc = (s, id) => s.accounts.find(a => a.id === id);

  /* ---------- Semana cerrada ---------- */
  function isClosed(state, date) { return !!(state.closedUntil && date <= state.closedUntil); }
  function guardOpen(state, date) {
    if (isClosed(state, date)) return { ok: false, error: 'La semana del ' + fmt(date) + ' está cerrada. Para cargar o cambiar algo ahí, primero reabrila.' };
    return null;
  }
  const fmt = iso => iso ? iso.split('-').reverse().join('/') : '';

  /* ---------- Remitos: cuánto se pagó y cuánto falta ---------- */
  function paidByRemito(state) {
    const m = new Map();
    // Remitos que se cobraron antes de empezar a usar Cadelo (traídos de una planilla).
    for (const r of state.remitos || []) if (r.prepaid) m.set(r.id, r2(r.prepaid));
    for (const mv of movs(state)) {
      if (!mv.allocations) continue;
      for (const al of mv.allocations) m.set(al.remitoId, r2((m.get(al.remitoId) || 0) + al.amount));
    }
    return m;
  }

  function remitoBalance(state, remito, paidMap = paidByRemito(state)) {
    const paid = paidMap.get(remito.id) || 0;
    if (remito.status === 'anulado') return { paid, due: 0 };
    return { paid, due: r2(Math.max(remito.total - paid, 0)) };
  }

  // Remitos con saldo de un cliente, del más viejo al más nuevo.
  function unpaidRemitos(state, clientId, paidMap = paidByRemito(state)) {
    return state.remitos.filter(r => r.clientId === clientId && r.status === 'vigente')
      .map(r => ({ remito: r, ...remitoBalance(state, r, paidMap) }))
      .filter(x => x.due > 0)
      .sort((a, b) => a.remito.date.localeCompare(b.remito.date) || a.remito.number.localeCompare(b.remito.number));
  }

  // Reparte un importe entre los remitos impagos, del más viejo al más nuevo. Lo que sobra queda a favor.
  function autoAllocate(state, clientId, amount) {
    let left = r2(amount);
    const allocations = [];
    for (const u of unpaidRemitos(state, clientId)) {
      if (left <= 0) break;
      const a = r2(Math.min(u.due, left));
      allocations.push({ remitoId: u.remito.id, amount: a });
      left = r2(left - a);
    }
    return { allocations, leftover: left };
  }

  /* ---------- Cuenta corriente del cliente ---------- */
  // Lo que compró un cliente mes por mes (remitos vigentes menos lo devuelto), del más nuevo al más viejo.
  function clientPurchasesByMonth(state, clientId) {
    const m = new Map(); let first = null;
    const add = (date, amount, count) => { const ym = String(date || '').slice(0, 7); if (!ym) return; const x = m.get(ym) || { ym, total: 0, count: 0 }; x.total += amount; x.count += count; m.set(ym, x); };
    for (const r of state.remitos) if (r.clientId === clientId && r.status === 'vigente') { add(r.date, r.total || 0, 1); if (!first || r.date < first) first = r.date; }
    for (const mv of movs(state)) if (mv.clientId === clientId && mv.type === 'credito') add(mv.date, -mv.amount, 0);
    const months = [...m.values()].filter(x => x.count > 0).map(x => ({ ...x, total: r2(Math.max(x.total, 0)) })).sort((a, b) => b.ym.localeCompare(a.ym));
    return { months, first };
  }

  function clientAccount(state, clientId) {
    const paidMap = paidByRemito(state);
    const rems = state.remitos.filter(r => r.clientId === clientId);
    let purchased = 0, debt = 0;
    for (const r of rems) {
      const b = remitoBalance(state, r, paidMap);
      if (r.status === 'vigente') { purchased += r.total; debt += b.due; }
    }
    // Lo devuelto resta de lo que compró.
    for (const mv of movs(state)) if (mv.clientId === clientId && mv.type === 'credito') purchased -= mv.amount;
    const lots = creditLots(state, clientId, paidMap);
    return { purchased: r2(Math.max(purchased, 0)), debt: r2(debt), credit: r2(lots.reduce((t, l) => t + l.left, 0)) };
  }

  /*
   * Saldo a favor por partes, cada una con su fecha de origen (para el vencimiento). Se usa
   * primero lo más viejo. Entra: lo pagado de más, lo pagado a remitos anulados, lo pagado de
   * más en un remito corregido y las devoluciones de mercadería. Sale: el uso en remitos, la
   * devolución de plata y la baja de un saldo vencido.
   */
  function creditLots(state, clientId, paidMap = paidByRemito(state)) {
    const ins = [], outs = [];
    for (const r of state.remitos) {
      if (r.clientId !== clientId) continue;
      const paid = paidMap.get(r.id) || 0;
      if (r.status !== 'vigente' && paid > 0) ins.push({ date: (r.annulment && r.annulment.date) || r.date, amount: paid, origin: 'Pago de remito anulado ' + r.number });
      else if (r.status === 'vigente' && paid > r.total) ins.push({ date: r.correctedAt || r.date, amount: r2(paid - r.total), origin: 'Pagado de más en el remito ' + r.number });
    }
    for (const mv of movs(state)) {
      if (mv.clientId !== clientId) continue;
      if (mv.type === 'cobro' && mv.toCredit) ins.push({ date: mv.date, amount: mv.toCredit, origin: 'Pagó de más' });
      if (mv.type === 'credito') ins.push({ date: mv.date, amount: mv.amount, origin: mv.notes || 'Devolución de mercadería', id: mv.id });
      if (mv.type === 'aplicacion' || mv.type === 'devolucion' || mv.type === 'vencimiento') outs.push(mv.amount);
    }
    ins.sort((a, b) => a.date.localeCompare(b.date));
    let used = r2(outs.reduce((t, x) => t + x, 0));
    return ins.map(l => { const take = Math.min(l.amount, used); used = r2(used - take); return { ...l, left: r2(l.amount - take) }; }).filter(l => l.left > 0);
  }

  // Estado del saldo a favor según los días que el negocio da para usarlo (null: no vence).
  function creditStatus(state, clientId, today = C.isoDate(new Date())) {
    const days = state.policy && state.policy.creditDays;
    const lots = creditLots(state, clientId).map(l => {
      if (!days) return { ...l, expires: null, daysLeft: null };
      const d = new Date(l.date + 'T12:00:00'); d.setDate(d.getDate() + days);
      const expires = C.isoDate(d);
      return { ...l, expires, daysLeft: daysBetween(today, expires) };
    });
    const sum = f => r2(lots.filter(f).reduce((t, l) => t + l.left, 0));
    return { lots, total: sum(() => true), expired: sum(l => l.daysLeft != null && l.daysLeft < 0), soon: sum(l => l.daysLeft != null && l.daysLeft >= 0 && l.daysLeft <= 5) };
  }

  // Dar de baja el saldo a favor vencido (no mueve plata).
  function writeOffCredit(state, { date, clientId }) {
    const st = creditStatus(state, clientId, date);
    if (st.expired <= 0) return { ok: false, error: 'No tiene saldo a favor vencido.' };
    return addMovement(state, { type: 'vencimiento', date, clientId, amount: st.expired, notes: 'Saldo a favor vencido, dado de baja' });
  }

  /* ---------- Cargar movimientos ---------- */
  function money(v) { const n = C.parseMoney(v); return n == null ? null : r2(n); }

  function addMovement(state, mv) {
    const g = guardOpen(state, mv.date); if (g) return g;
    const full = { id: C.uid('mov'), createdAt: C.isoDate(new Date()), ...mv };
    return { ok: true, movement: full, state: { ...state, movements: [...movs(state), full], log: [...(state.log || []), { at: new Date().toISOString(), what: 'Alta: ' + TYPES[mv.type], amount: mv.amount }] } };
  }

  // Cobro: entra plata a una cuenta y se reparte entre remitos; puede incluir envío y dejar saldo a favor.
  function registerCobro(state, { date, clientId, accountId, amount, shipping, shippingInside, pending, settleDate, fee, notes, allocations, asSale }) {
    const cli = state.clients.find(c => c.id === clientId);
    if (!cli && !(asSale && !clientId)) return { ok: false, error: 'Elegí el cliente.' };
    if (!acc(state, accountId)) return { ok: false, error: 'Elegí la cuenta donde entró la plata.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    const total = money(amount);
    if (total == null || total <= 0) return { ok: false, error: 'Poné el importe que pagó.' };
    const ship = shipping === '' || shipping == null ? 0 : money(shipping);
    if (ship == null || ship < 0) return { ok: false, error: 'El importe del envío no se entiende.' };
    if (ship > total) return { ok: false, error: 'El envío no puede ser mayor que lo que pagó.' };
    // Si el envío ya está dentro del remito, todo lo pagado va a remitos; el envío queda anotado para el resultado de envíos.
    const f = fee === '' || fee == null ? 0 : money(fee);
    if (f == null || f < 0 || f >= total) return { ok: false, error: 'La comisión no se entiende.' };
    if (pending && (!settleDate || settleDate < date)) return { ok: false, error: 'Poné la fecha en que se acredita (igual o posterior al cobro).' };
    const forGoods = shippingInside ? total : r2(total - ship);
    let alloc;
    // Venta directa (Cadelo Caja sola, sin remitos): no se reparte ni queda saldo a favor.
    if (asSale) alloc = { allocations: [], leftover: 0 };
    else if (allocations) {
      const sum = r2(allocations.reduce((s, a) => s + a.amount, 0));
      if (sum > forGoods) return { ok: false, error: 'Lo repartido entre remitos supera lo que pagó.' };
      alloc = { allocations: allocations.filter(a => a.amount > 0), leftover: r2(forGoods - sum) };
    } else alloc = autoAllocate(state, clientId, forGoods);
    return addMovement(state, {
      type: 'cobro', sale: !!asSale, date, clientId: clientId || null, accountId, amount: total, shipping: ship, shippingInside: !!shippingInside, fee: f,
      settled: !pending, settleDate: pending ? settleDate : date,
      allocations: alloc.allocations, toCredit: alloc.leftover, notes: C.cleanName(notes),
    });
  }

  function settleCobro(state, id, date) {
    const mv = movs(state).find(m => m.id === id);
    if (!mv || mv.type !== 'cobro') return { ok: false, error: 'No encontré ese cobro.' };
    if (mv.settled) return { ok: false, error: 'Ya estaba acreditado.' };
    const d = date || mv.settleDate;
    const g = guardOpen(state, d); if (g) return g;
    return { ok: true, state: { ...state, movements: movs(state).map(m => m.id === id ? { ...m, settled: true, settleDate: d } : m) } };
  }

  // Usar el saldo a favor para pagar remitos (no mueve plata).
  // Con remitoId, se usa solo para ese remito (el nuevo); lo que sobra sigue a favor.
  function applyCredit(state, { date, clientId, remitoId }) {
    const ca = clientAccount(state, clientId);
    if (ca.credit <= 0) return { ok: false, error: 'El cliente no tiene saldo a favor.' };
    let al = autoAllocate(state, clientId, ca.credit);
    if (remitoId) {
      const u = unpaidRemitos(state, clientId).find(x => x.remito.id === remitoId);
      if (u) {
        const first = r2(Math.min(u.due, ca.credit));
        al = { allocations: [{ remitoId, amount: first }], leftover: r2(ca.credit - first) };
      } else return { ok: false, error: 'Ese remito ya está pagado.' };
    }
    const used = r2(ca.credit - al.leftover);
    if (used <= 0) return { ok: false, error: 'El cliente no tiene remitos pendientes.' };
    return addMovement(state, { type: 'aplicacion', date, clientId, amount: used, allocations: al.allocations, notes: 'Uso de saldo a favor' });
  }

  /*
   * Regla: un cliente nunca debe y tiene saldo a favor a la vez. Si tiene las dos cosas,
   * el saldo a favor se descuenta solo de la deuda, empezando por el remito más viejo.
   */
  function settleCredits(state, date) {
    let s = state; const settled = [];
    for (const d of debtors(s, date).list) {
      if (clientAccount(s, d.clientId).credit <= 0) continue;
      const ap = applyCredit(s, { date, clientId: d.clientId });
      if (ap.ok) { s = ap.state; settled.push({ clientId: d.clientId, amount: ap.movement.amount }); }
    }
    return { state: s, settled };
  }

  // Devolución de mercadería: genera saldo a favor (o devuelve plata si la política lo permite).
  function registerReturn(state, { date, clientId, amount, reason, remitoId, refund, accountId, items, forExchange }) {
    const cli = state.clients.find(c => c.id === clientId);
    if (!cli) return { ok: false, error: 'Elegí el cliente.' };
    const a = money(amount);
    if (a == null || a <= 0) return { ok: false, error: 'Poné el importe de lo que devolvió.' };
    const policy = (state.policy && state.policy.refunds) || 'saldo';
    if (refund && policy === 'saldo') return { ok: false, error: 'Tu negocio no devuelve dinero: queda como saldo a favor. Lo podés cambiar en Configuración.' };
    if (!refund && policy === 'dinero' && !forExchange) return { ok: false, error: 'Tu negocio devuelve el dinero. Lo podés cambiar en Configuración.' };
    let s = state;
    const r1 = addMovement(s, { type: 'credito', date, clientId, amount: a, remitoId: remitoId || null, notes: C.cleanName(reason) || 'Devolución de mercadería', returnItems: items && items.length ? items : undefined });
    if (!r1.ok) return r1;
    s = r1.state;
    // Si debe, la devolución se descuenta de la deuda, empezando por lo más viejo. Lo que sobra queda a favor.
    let applied = 0;
    if (!refund && !forExchange && unpaidRemitos(s, clientId).length) {
      const ap = applyCredit(s, { date, clientId });
      if (ap.ok) { s = ap.state; applied = ap.movement.amount; }
    }
    if (refund) {
      if (!acc(s, accountId)) return { ok: false, error: 'Elegí de qué cuenta sale la plata.' };
      const r3 = addMovement(s, { type: 'devolucion', date, clientId, accountId, amount: a, notes: 'Devolución de dinero' });
      if (!r3.ok) return r3;
      s = r3.state;
    }
    return { ok: true, movement: r1.movement, applied: r2(applied), state: s };
  }

  function registerEgreso(state, { date, family, detail, accountId, amount, personId, notes, rubroId, requireRubro }) {
    if (!FAMILIES[family]) return { ok: false, error: 'Elegí qué tipo de gasto es.' };
    if (!acc(state, accountId)) return { ok: false, error: 'Elegí de qué cuenta salió la plata.' };
    const a = money(amount);
    if (a == null || a <= 0) return { ok: false, error: 'Poné el importe.' };
    const d = C.cleanName(detail);
    if (!d) return { ok: false, error: family === 'compra' ? 'Elegí o escribí el proveedor.' : 'Escribí el detalle (por ejemplo: alquiler, taxi, correo).' };
    const rub = rubroId ? (state.rubros || []).find(r => r.id === rubroId) : null;
    if (family === 'compra' && requireRubro && !rub) return { ok: false, error: 'Elegí el rubro.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    const mv = { type: 'egreso', date, family, detail: d, accountId, amount: a, personId: personId || null, notes: C.cleanName(notes) };
    if (family === 'compra' && rub) mv.rubroId = rub.id;
    return addMovement(state, mv);
  }

  function registerPartner(state, { type, date, partnerId, accountId, amount, notes }) {
    if (type !== 'retiro' && type !== 'aporte') return { ok: false, error: 'Tipo inválido.' };
    if (!(state.partners || []).some(p => p.id === partnerId)) return { ok: false, error: 'Elegí el socio.' };
    if (!acc(state, accountId)) return { ok: false, error: 'Elegí la cuenta.' };
    const a = money(amount);
    if (a == null || a <= 0) return { ok: false, error: 'Poné el importe.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    return addMovement(state, { type, date, partnerId, accountId, amount: a, notes: C.cleanName(notes) });
  }

  function registerTransfer(state, { date, fromAccountId, toAccountId, amount, notes }) {
    if (!acc(state, fromAccountId) || !acc(state, toAccountId)) return { ok: false, error: 'Elegí las dos cuentas.' };
    if (fromAccountId === toAccountId) return { ok: false, error: 'Elegí dos cuentas distintas.' };
    const a = money(amount);
    if (a == null || a <= 0) return { ok: false, error: 'Poné el importe.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    return addMovement(state, { type: 'transferencia', date, fromAccountId, toAccountId, amount: a, notes: C.cleanName(notes) });
  }

  function deleteMovement(state, id) {
    const mv = movs(state).find(m => m.id === id);
    if (!mv) return { ok: false, error: 'No encontré ese movimiento.' };
    const g = guardOpen(state, mv.date); if (g) return g;
    return { ok: true, state: { ...state, movements: movs(state).filter(m => m.id !== id), log: [...(state.log || []), { at: new Date().toISOString(), what: 'Baja: ' + TYPES[mv.type], amount: mv.amount, mv }] } };
  }

  /* ---------- Saldos de cuentas ---------- */
  function effects(mv) {
    switch (mv.type) {
      case 'cobro': return mv.settled ? [[mv.accountId, r2(mv.amount - (mv.fee || 0)), mv.settleDate]] : [];
      case 'egreso': case 'retiro': case 'devolucion': return [[mv.accountId, -mv.amount, mv.date]];
      case 'aporte': return [[mv.accountId, mv.amount, mv.date]];
      case 'transferencia': return [[mv.fromAccountId, -mv.amount, mv.date], [mv.toAccountId, mv.amount, mv.date]];
      case 'ajuste': return [[mv.accountId, mv.amount, mv.date]];
      default: return [];
    }
  }

  function balances(state, upTo = null) {
    const out = new Map(state.accounts.map(a => [a.id, { account: a, balance: a.opening || 0, pending: 0 }]));
    for (const mv of movs(state)) {
      for (const [id, amt, d] of effects(mv)) {
        if (upTo && d > upTo) continue;
        const b = out.get(id); if (b) b.balance = r2(b.balance + amt);
      }
      if (mv.type === 'cobro' && !mv.settled) { const b = out.get(mv.accountId); if (b) b.pending = r2(b.pending + mv.amount - (mv.fee || 0)); }
    }
    const list = [...out.values()];
    return { list, total: r2(list.reduce((s, x) => s + x.balance, 0)), pending: r2(list.reduce((s, x) => s + x.pending, 0)) };
  }

  /* ---------- Resumen de un período ---------- */
  function inRange(d, from, to) { return (!from || d >= from) && (!to || d <= to); }

  function periodSummary(state, from, to) {
    const ventasR = state.remitos.filter(r => r.status === 'vigente' && inRange(r.date, from, to));
    const ventas = r2(ventasR.reduce((s, r) => s + r.total, 0));
    let cobrado = 0, envioCobrado = 0, comisiones = 0, aportes = 0, retiros = 0, egresos = 0, ajustes = 0, devoluciones = 0;
    const byFamily = Object.fromEntries(Object.keys(FAMILIES).map(k => [k, 0]));
    const bySupplier = {}, byRubro = {};
    const rubName = id => { const r = id && (state.rubros || []).find(x => x.id === id); return r ? r.name : 'Sin rubro'; };
    for (const mv of movs(state)) {
      if (!inRange(mv.date, from, to)) continue;
      if (mv.type === 'cobro') { cobrado += mv.amount; envioCobrado += mv.shipping || 0; comisiones += mv.fee || 0; }
      if (mv.type === 'aporte') aportes += mv.amount;
      if (mv.type === 'retiro') retiros += mv.amount;
      if (mv.type === 'devolucion') devoluciones += mv.amount;
      if (mv.type === 'ajuste') ajustes += mv.amount;
      if (mv.type === 'egreso') {
        egresos += mv.amount; byFamily[mv.family] = r2(byFamily[mv.family] + mv.amount);
        if (mv.family === 'compra') { bySupplier[mv.detail] = r2((bySupplier[mv.detail] || 0) + mv.amount); const rn = rubName(mv.rubroId); byRubro[rn] = r2((byRubro[rn] || 0) + mv.amount); }
      }
    }
    const envioPagado = byFamily.envios;
    return {
      ventas, cantidadRemitos: ventasR.length, cobrado: r2(cobrado), porcentajeCobrado: ventas ? Math.round(cobrado / ventas * 100) : null,
      egresos: r2(egresos), byFamily, bySupplier, byRubro, retiros: r2(retiros), aportes: r2(aportes), ajustes: r2(ajustes), comisiones: r2(comisiones), devoluciones: r2(devoluciones),
      neto: r2(cobrado - comisiones + aportes - egresos - retiros - devoluciones + ajustes),
      envios: { cobrado: r2(envioCobrado), pagado: r2(envioPagado), resultado: r2(envioCobrado - envioPagado) },
    };
  }

  // Semanas de lunes a domingo que tocan el período.
  function weeks(from, to) {
    const out = [];
    const d0 = new Date(from + 'T12:00:00');
    const dow = (d0.getDay() + 6) % 7;
    let start = new Date(d0); start.setDate(d0.getDate() - dow);
    const end = new Date(to + 'T12:00:00');
    while (start <= end) {
      const e = new Date(start); e.setDate(start.getDate() + 6);
      out.push({ from: C.isoDate(start), to: C.isoDate(e) });
      start = new Date(start); start.setDate(start.getDate() + 7);
    }
    return out;
  }

  function weeklyCuts(state, from, to) {
    return weeks(from, to).map(w => {
      const f = w.from < from ? from : w.from, t = w.to > to ? to : w.to;
      const s = periodSummary(state, f, t);
      return { ...w, cobrado: s.cobrado, egresos: s.egresos, retiros: s.retiros, neto: s.neto };
    });
  }

  /* ---------- Deudores ---------- */
  function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000); }

  function debtors(state, today = C.isoDate(new Date())) {
    const od = (state.alerts && state.alerts.overdueDays) || 15;
    const paidMap = paidByRemito(state);
    const byClient = new Map();
    for (const r of state.remitos) {
      if (r.status !== 'vigente') continue;
      const b = remitoBalance(state, r, paidMap);
      if (b.due <= 0) continue;
      if (!byClient.has(r.clientId)) byClient.set(r.clientId, { clientId: r.clientId, debt: 0, remitos: 0, oldest: r.date });
      const x = byClient.get(r.clientId);
      x.debt = r2(x.debt + b.due); x.remitos++; if (r.date < x.oldest) x.oldest = r.date;
    }
    const list = [...byClient.values()].map(x => {
      const days = daysBetween(x.oldest, today);
      const bucket = days <= od ? 'al dia' : days <= od * 2 ? 'atrasada' : 'muy atrasada';
      return { ...x, days, bucket };
    }).sort((a, b) => b.days - a.days || b.debt - a.debt);
    const sum = k => r2(list.filter(x => x.bucket === k).reduce((s, x) => s + x.debt, 0));
    return { list, total: r2(list.reduce((s, x) => s + x.debt, 0)), buckets: { 'al dia': sum('al dia'), atrasada: sum('atrasada'), 'muy atrasada': sum('muy atrasada') }, overdueDays: od };
  }

  /*
   * Resumen de cuenta para mandarle al cliente: los remitos que debe (con fecha, lo pagado, lo
   * que falta y los días) y los movimientos desde el remito impago más viejo (o los últimos 30 días).
   */
  function accountStatement(state, clientId, today = C.isoDate(new Date())) {
    const paidMap = paidByRemito(state);
    const unpaid = unpaidRemitos(state, clientId, paidMap).map(u => ({ ...u, days: daysBetween(u.remito.date, today) }));
    const d30 = (() => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - 30); return C.isoDate(d); })();
    const since = unpaid.length && unpaid[0].remito.date < d30 ? unpaid[0].remito.date : d30;
    const events = [];
    for (const r of state.remitos) if (r.clientId === clientId && r.status === 'vigente' && r.date >= since && !unpaid.some(u => u.remito.id === r.id)) events.push({ date: r.date, kind: 'remito', text: 'Remito ' + r.number, amount: r.total });
    for (const mv of movs(state)) {
      if (mv.clientId !== clientId || mv.date < since) continue;
      if (mv.type === 'cobro') events.push({ date: mv.date, kind: 'pago', text: 'Pago', amount: -mv.amount });
      if (mv.type === 'credito') events.push({ date: mv.date, kind: 'devolucion', text: (mv.notes || 'Devolución').replace(/^Devolución:?\s*/i, 'Devolución: ').replace(/: $/, ''), amount: -mv.amount });
      if (mv.type === 'devolucion') events.push({ date: mv.date, kind: 'reintegro', text: 'Te devolvimos la plata', amount: mv.amount });
    }
    events.sort((a, b) => a.date.localeCompare(b.date));
    const ca = clientAccount(state, clientId);
    return { unpaid, events, since, debt: ca.debt, credit: ca.credit, oldestDays: unpaid.length ? unpaid[0].days : 0 };
  }

  function statementText(state, clientId, today = C.isoDate(new Date()), { alias } = {}) {
    const c = state.clients.find(x => x.id === clientId);
    const st = accountStatement(state, clientId, today);
    const f = iso => iso.split('-').reverse().slice(0, 2).join('/');
    const out = ['Hola' + (c ? ' ' + c.name.split(' ')[0] : '') + ', te paso el resumen de tu cuenta al ' + fmt(today) + ':'];
    if (st.unpaid.length) {
      out.push('', 'Remitos pendientes:');
      for (const u of st.unpaid) out.push('• ' + u.remito.number + ' del ' + f(u.remito.date) + ': ' + C.formatMoney(u.remito.total) + (u.paid ? ', ya descontado ' + C.formatMoney(u.paid) : '') + ', falta ' + C.formatMoney(u.due) + ' (hace ' + u.days + (u.days === 1 ? ' día)' : ' días)'));
    }
    const ev = st.events.filter(e => e.kind !== 'remito');
    if (ev.length) { out.push('', 'Movimientos:'); for (const e of ev) out.push('• ' + f(e.date) + ' ' + e.text + ': ' + (e.amount < 0 ? '−' : '') + C.formatMoney(Math.abs(e.amount))); }
    out.push('');
    if (st.debt > 0) out.push('Total que debés: ' + C.formatMoney(st.debt) + (alias ? '\nPodés transferir al alias ' + alias + '.' : ''));
    else out.push('Tu cuenta está al día.' + (st.events.some(e => e.kind === 'devolucion') ? ' Las devoluciones ya están descontadas.' : ''));
    if (st.credit > 0) out.push('Tenés ' + C.formatMoney(st.credit) + ' a favor: se descuenta de tu próxima compra.');
    if (state.business.name) out.push('', state.business.name);
    return out.join('\n');
  }

  function creditors(state) {
    return state.clients.map(c => ({ clientId: c.id, credit: clientAccount(state, c.id).credit })).filter(x => x.credit > 0).sort((a, b) => b.credit - a.credit);
  }

  /* ---------- Arqueo y cierre ---------- */
  function cashCount(state, { date, accountId, counted, notes }) {
    const a = acc(state, accountId);
    if (!a) return { ok: false, error: 'Elegí la cuenta.' };
    const c = money(counted);
    if (c == null || c < 0) return { ok: false, error: 'Poné cuánto contaste.' };
    const g = guardOpen(state, date); if (g) return g;
    const expected = balances(state, date).list.find(x => x.account.id === accountId).balance;
    const diff = r2(c - expected);
    let s = { ...state, cashCounts: [...(state.cashCounts || []), { id: C.uid('arq'), date, accountId, expected, counted: c, diff, notes: C.cleanName(notes) }] };
    if (diff !== 0) s = addMovement(s, { type: 'ajuste', date, accountId, amount: diff, notes: 'Diferencia de arqueo' + (notes ? ': ' + C.cleanName(notes) : '') }).state;
    return { ok: true, state: s, expected, diff };
  }

  function closeUntil(state, date) {
    if (!date) return { ok: false, error: 'Elegí hasta qué día cerrar.' };
    if (state.closedUntil && date <= state.closedUntil) return { ok: false, error: 'Eso ya estaba cerrado.' };
    return { ok: true, state: { ...state, closedUntil: date, log: [...(state.log || []), { at: new Date().toISOString(), what: 'Cierre hasta ' + date }] } };
  }

  function reopenFrom(state, date) {
    if (!state.closedUntil) return { ok: false, error: 'No hay semanas cerradas.' };
    const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() - 1);
    const until = C.isoDate(d);
    return { ok: true, state: { ...state, closedUntil: until < (state.openingDate || '') ? null : until, log: [...(state.log || []), { at: new Date().toISOString(), what: 'Reapertura desde ' + date }] } };
  }

  // Por cuenta: con cuánto arrancó, cuánto entró, cuánto salió y cuánto hay hoy.
  function accountFlows(state) {
    const out = new Map(state.accounts.map(a => [a.id, { account: a, opening: a.opening || 0, in: 0, out: 0, balance: a.opening || 0, pending: 0 }]));
    for (const mv of movs(state)) {
      for (const [id, amt] of effects(mv)) {
        const b = out.get(id); if (!b) continue;
        if (amt >= 0) b.in = r2(b.in + amt); else b.out = r2(b.out - amt);
        b.balance = r2(b.balance + amt);
      }
      if (mv.type === 'cobro' && !mv.settled) { const b = out.get(mv.accountId); if (b) b.pending = r2(b.pending + mv.amount - (mv.fee || 0)); }
    }
    return [...out.values()];
  }

  // Gastos fijos del mes: cuánto se pagó de cada uno (por nombre) y cuáles faltan.
  function fixedCostsStatus(state, month) {
    return (state.fixedCosts || []).map(f => {
      const paid = r2(movs(state).filter(m => m.type === 'egreso' && m.family === 'fijos' && m.date.slice(0, 7) === month && C.normalizeText(m.detail) === C.normalizeText(f.name)).reduce((t, m) => t + m.amount, 0));
      return { ...f, paid, pending: paid === 0 };
    });
  }

  return {
    fixedCostsStatus, accountFlows,
    FAMILIES, TYPES, isClosed, paidByRemito, remitoBalance, unpaidRemitos, autoAllocate, clientAccount, clientPurchasesByMonth,
    registerCobro, settleCobro, applyCredit, settleCredits, registerReturn, creditLots, creditStatus, writeOffCredit, registerEgreso, registerPartner, registerTransfer, deleteMovement,
    balances, effectsOf: effects, periodSummary, weeks, weeklyCuts, debtors, creditors, accountStatement, statementText, cashCount, closeUntil, reopenFrom, daysBetween,
  };
});
