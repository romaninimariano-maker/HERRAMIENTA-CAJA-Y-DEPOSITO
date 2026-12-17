/*
 * Cadelo — Depósito y Logística: envíos (armado, control, bloqueos, salida),
 * mensajeros con tarifario por zona, hoja de ruta, entregas fallidas y
 * rendición de la moto, que pasa sola a Caja. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloCaja || req('./caja.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloDeposito = api;
})(typeof self !== 'undefined' ? self : this, function (C, X) {
  'use strict';
  const r2 = C.round2;
  const ships = s => s.shipments || [];
  const STATUS = { armando: 'Armando', listo: 'Listo para salir', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' };
  const isPickup = (state, method) => /retiro/i.test(method || '') || (state.pickupPoints || []).some(p => C.normalizeText(p.name) === C.normalizeText(method));

  /* ---------- Envíos ---------- */
  function nextShipNumber(state) { return 'E-' + String((state.shipSeq || 0) + 1).padStart(5, '0'); }

  function activeShipmentOf(state, remitoId) {
    return ships(state).find(s => s.remitoIds.includes(remitoId) && s.status !== 'cancelado') || null;
  }

  // Remitos que todavía no se entregaron (sin envío, o con envío no entregado).
  function pendingDeliveries(state, today = C.isoDate(new Date())) {
    const paid = X.paidByRemito(state);
    return state.remitos.filter(r => r.status === 'vigente').map(r => {
      const sh = activeShipmentOf(state, r.id);
      if (sh && sh.status === 'entregado') return null;
      const b = X.remitoBalance(state, r, paid);
      return { remito: r, shipment: sh, due: b.due, days: X.daysBetween(r.date, today) };
    }).filter(Boolean).sort((a, b) => b.days - a.days);
  }

  function createShipment(state, { clientId, remitoIds, date = C.isoDate(new Date()) }) {
    if (!remitoIds || !remitoIds.length) return { ok: false, error: 'Elegí al menos un remito.' };
    const rems = remitoIds.map(id => state.remitos.find(r => r.id === id));
    if (rems.some(r => !r)) return { ok: false, error: 'No encontré alguno de los remitos.' };
    if (rems.some(r => r.clientId !== clientId)) return { ok: false, error: 'Todos los remitos del envío tienen que ser de la misma cliente.' };
    if (rems.some(r => r.status !== 'vigente')) return { ok: false, error: 'Hay un remito anulado: no puede salir.' };
    const busy = rems.find(r => activeShipmentOf(state, r.id));
    if (busy) return { ok: false, error: 'El remito ' + busy.number + ' ya está en otro envío.' };
    const sh = {
      id: C.uid('env'), number: nextShipNumber(state), clientId, remitoIds: remitoIds.slice(), createdAt: date, status: 'armando',
      method: null, preparedBy: null, checkedBy: null, bags: null, unitsCounted: null, physicalOk: false,
      collect: false, shipCharge: 'sin_cargo', shipAmount: 0, deliveryDate: null, courierId: null, courierCost: null, routeId: null, attempts: [], extraCharge: 0, dispatchedAt: null, deliveredAt: null,
    };
    return { ok: true, shipment: sh, state: { ...state, shipments: [...ships(state), sh], shipSeq: (state.shipSeq || 0) + 1 } };
  }

  function updateShipment(state, id, patch) {
    const sh = ships(state).find(s => s.id === id);
    if (!sh) return { ok: false, error: 'No encontré ese envío.' };
    if (sh.status === 'entregado' || sh.status === 'cancelado') return { ok: false, error: 'Ese envío ya está cerrado.' };
    const next = { ...sh, ...patch };
    if (patch.bags != null && patch.bags !== '' ) { const n = Number(patch.bags); if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'Las bolsas tienen que ser un número entero.' }; next.bags = n; }
    if (patch.unitsCounted != null && patch.unitsCounted !== '') { const n = Number(patch.unitsCounted); if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'Las unidades contadas tienen que ser un número entero.' }; next.unitsCounted = n; }
    if (patch.shipAmount != null) { const a = C.parseMoney(patch.shipAmount); next.shipAmount = a == null ? 0 : a; }
    if (patch.courierCost != null && patch.courierCost !== '') { const a = C.parseMoney(patch.courierCost); if (a == null || a < 0) return { ok: false, error: 'El costo del envío no se entiende.' }; next.courierCost = a; }
    if (patch.remitoIds) {
      const rems = patch.remitoIds.map(rid => state.remitos.find(r => r.id === rid));
      if (!rems.length || rems.some(r => !r || r.clientId !== sh.clientId)) return { ok: false, error: 'Los remitos tienen que ser de la misma cliente.' };
      const busy = rems.find(r => { const o = activeShipmentOf(state, r.id); return o && o.id !== id; });
      if (busy) return { ok: false, error: 'El remito ' + busy.number + ' ya está en otro envío.' };
    }
    if (next.status === 'listo' || next.status === 'en_camino') {
      // Si se cambia algo del control, vuelve a armado y hay que revisarlo de nuevo.
      const ctrl = ['bags', 'unitsCounted', 'physicalOk', 'remitoIds', 'preparedBy', 'checkedBy', 'collect'];
      if (next.status === 'listo' && ctrl.some(k => k in patch)) next.status = 'armando';
    }
    return { ok: true, state: { ...state, shipments: ships(state).map(s => s.id === id ? next : s) } };
  }

  function shipmentInfo(state, sh) {
    const paid = X.paidByRemito(state);
    const rems = sh.remitoIds.map(id => state.remitos.find(r => r.id === id)).filter(Boolean);
    const expectedUnits = rems.every(r => r.units != null) ? rems.reduce((s, r) => s + r.units, 0) : null;
    const due = r2(rems.reduce((s, r) => s + X.remitoBalance(state, r, paid).due, 0));
    const total = r2(rems.reduce((s, r) => s + (r.status === 'vigente' ? r.total : 0), 0));
    const toCollect = sh.collect ? r2(due + (sh.shipCharge === 'destino' ? sh.shipAmount : 0) + (sh.extraCharge || 0)) : r2((sh.shipCharge === 'destino' ? sh.shipAmount : 0) + (sh.extraCharge || 0));
    return { remitos: rems, expectedUnits, due, total, toCollect };
  }

  // Motivos que frenan la salida. Lista vacía = puede salir.
  function blockers(state, sh) {
    const inf = shipmentInfo(state, sh);
    const out = [];
    if (inf.remitos.some(r => r.status !== 'vigente')) out.push('Hay un remito anulado en el envío.');
    if (inf.remitos.some(r => r.clientId !== sh.clientId)) out.push('Hay remitos de otra cliente.');
    if (inf.due > 0 && !sh.collect) out.push('Falta pagar ' + C.formatMoney(inf.due) + '. Cobralo en Caja o marcá «Cobra en destino».');
    if (!sh.method) out.push('Elegí cómo sale (medio de envío o retiro).');
    if (!sh.preparedBy) out.push('Falta quién lo preparó.');
    if (!sh.checkedBy) out.push('Falta quién lo controló.');
    if (!sh.bags) out.push('Cargá cuántas bolsas son.');
    if (sh.unitsCounted == null) out.push('Contá las unidades.');
    else if (inf.expectedUnits != null && sh.unitsCounted !== inf.expectedUnits) out.push('Las unidades contadas (' + sh.unitsCounted + ') no coinciden con los remitos (' + inf.expectedUnits + ').');
    if (!sh.physicalOk) out.push('Falta tildar el control físico.');
    return out;
  }

  function markReady(state, id) {
    const sh = ships(state).find(s => s.id === id);
    if (!sh) return { ok: false, error: 'No encontré ese envío.' };
    const b = blockers(state, sh);
    if (b.length) return { ok: false, error: b[0], blockers: b };
    return { ok: true, state: { ...state, shipments: ships(state).map(s => s.id === id ? { ...s, status: 'listo' } : s) } };
  }

  // Salida sin hoja de ruta (correo, Vía Cargo) o entrega en el local.
  function dispatch(state, id, { date, cost, accountId, delivered }) {
    const sh = ships(state).find(s => s.id === id);
    if (!sh) return { ok: false, error: 'No encontré ese envío.' };
    if (sh.status !== 'listo') return { ok: false, error: 'Primero marcalo como listo para salir.' };
    let s = state;
    const c = cost === '' || cost == null ? 0 : C.parseMoney(cost);
    if (c == null || c < 0) return { ok: false, error: 'El costo del envío no se entiende.' };
    if (c > 0) {
      const r = X.registerEgreso(s, { date, family: 'envios', detail: sh.method + ' · ' + sh.number, accountId, amount: c });
      if (!r.ok) return r;
      s = r.state;
    }
    const upd = { ...sh, status: delivered ? 'entregado' : 'en_camino', dispatchedAt: date, deliveredAt: delivered ? date : null, courierCost: c || sh.courierCost };
    return { ok: true, state: { ...s, shipments: ships(s).map(x => x.id === id ? upd : x) } };
  }

  function markDelivered(state, id, date) {
    const sh = ships(state).find(s => s.id === id);
    if (!sh || sh.status !== 'en_camino') return { ok: false, error: 'Ese envío no está en camino.' };
    return { ok: true, state: { ...state, shipments: ships(state).map(s => s.id === id ? { ...s, status: 'entregado', deliveredAt: date, attempts: [...s.attempts, { date, result: 'entregado' }] } : s) } };
  }

  // Remitos del cliente que todavía no están en ningún envío.
  function unshippedRemitos(state, clientId) {
    return state.remitos.filter(r => r.clientId === clientId && r.status === 'vigente' && !activeShipmentOf(state, r.id));
  }

  // Envío armado a partir de un cobro: con medio, cargo del envío y fecha de entrega.
  function shipmentFromCobro(state, { clientId, method, shipCharge, shipAmount, deliveryDate, date = C.isoDate(new Date()) }) {
    if (!method) return { ok: false, error: 'Elegí por dónde sale.' };
    if (!deliveryDate) return { ok: false, error: 'Poné la fecha de entrega.' };
    const rems = unshippedRemitos(state, clientId);
    if (!rems.length) return { ok: false, error: 'El cliente no tiene pedidos para enviar (todos ya están en un envío).' };
    const c = createShipment(state, { clientId, remitoIds: rems.map(r => r.id), date });
    if (!c.ok) return c;
    const u = updateShipment(c.state, c.shipment.id, { method, shipCharge: shipCharge || 'sin_cargo', shipAmount: shipAmount == null ? 0 : shipAmount, deliveryDate, collect: shipCharge === 'destino' });
    if (!u.ok) return u;
    return { ok: true, state: u.state, shipment: u.state.shipments.find(s => s.id === c.shipment.id) };
  }

  // El cliente se lo lleva en el momento: queda entregado (retiro en el local), sin pasos de preparación.
  function deliverNow(state, { clientId, date = C.isoDate(new Date()) }) {
    const rems = unshippedRemitos(state, clientId);
    if (!rems.length) return { ok: false, error: 'No hay pedidos pendientes de entregar para este cliente.' };
    const paid = X.paidByRemito(state);
    if (rems.some(r => X.remitoBalance(state, r, paid).due > 0)) return { ok: false, error: 'Todavía debe parte de lo que se lleva: registrá el pago primero.' };
    const c = createShipment(state, { clientId, remitoIds: rems.map(r => r.id), date });
    if (!c.ok) return c;
    const sh = { ...c.shipment, method: 'Retiro en el local', status: 'entregado', dispatchedAt: date, deliveredAt: date, deliveryDate: date, attempts: [{ date, result: 'entregado' }] };
    return { ok: true, state: { ...c.state, shipments: c.state.shipments.map(s => s.id === sh.id ? sh : s) }, shipment: sh };
  }

  function cancelShipment(state, id, { date, reason } = {}) {
    const sh = ships(state).find(s => s.id === id);
    if (!sh) return { ok: false, error: 'No encontré ese envío.' };
    if (sh.status === 'entregado' || sh.status === 'en_camino') return { ok: false, error: 'Ya salió: no se puede deshacer.' };
    const routes = (state.routes || []).map(r => r.status === 'armando' && r.shipmentIds.includes(id) ? { ...r, shipmentIds: r.shipmentIds.filter(x => x !== id) } : r);
    return { ok: true, state: { ...state, routes, shipments: ships(state).map(s => s.id === id ? { ...s, status: 'cancelado', routeId: null, cancelledAt: date || C.isoDate(new Date()), cancelReason: C.cleanName(reason || '') || null } : s) } };
  }

  /* ---------- Mensajeros y tarifario ---------- */
  function addCourier(state, { name, defaultPrice, phone }) {
    const n = C.cleanName(name);
    if (!n) return { ok: false, error: 'Escribí el nombre del mensajero.' };
    if ((state.couriers || []).some(c => C.normalizeText(c.name) === C.normalizeText(n))) return { ok: false, error: 'Ya hay un mensajero con ese nombre.' };
    const p = defaultPrice === '' || defaultPrice == null ? null : C.parseMoney(defaultPrice);
    const ph = C.cleanName(phone || '');
    const c = { id: C.uid('msj'), name: n, defaultPrice: p, rates: [], ...(ph ? { phone: ph } : {}) };
    return { ok: true, courier: c, state: { ...state, couriers: [...(state.couriers || []), c] } };
  }

  function setCourier(state, id, patch) {
    const c = (state.couriers || []).find(x => x.id === id);
    if (!c) return { ok: false, error: 'No encontré ese mensajero.' };
    const next = { ...c };
    if (patch.phone != null) next.phone = C.cleanName(patch.phone) || null;
    if (patch.defaultPrice != null) { const p = patch.defaultPrice === '' ? null : C.parseMoney(patch.defaultPrice); if (patch.defaultPrice !== '' && p == null) return { ok: false, error: 'El precio no se entiende.' }; next.defaultPrice = p; }
    if (patch.rates) {
      const rates = [];
      for (const r of patch.rates) {
        const z = C.cleanName(r.zone); const p = C.parseMoney(r.price);
        if (!z && (r.price === '' || r.price == null)) continue;
        if (!z) return { ok: false, error: 'Falta el nombre de una zona.' };
        if (p == null || p < 0) return { ok: false, error: 'Falta el precio de la zona ' + z + '.' };
        if (rates.some(x => C.normalizeText(x.zone) === C.normalizeText(z))) return { ok: false, error: 'La zona ' + z + ' está repetido.' };
        rates.push({ zone: z, price: p });
      }
      next.rates = rates;
    }
    return { ok: true, state: { ...state, couriers: state.couriers.map(x => x.id === id ? next : x) } };
  }

  // Precio según la zona del cliente; si no está en el tarifario, el precio general o null (preguntar).
  function rateFor(courier, locality) {
    if (!courier) return null;
    const z = C.normalizeText(locality);
    if (z) { const hit = courier.rates.find(r => C.normalizeText(r.zone) === z || z.includes(C.normalizeText(r.zone))); if (hit) return hit.price; }
    return courier.defaultPrice;
  }

  /* ---------- Hoja de ruta ---------- */
  function createRoute(state, { date, courierId, shipmentIds }) {
    const cour = (state.couriers || []).find(c => c.id === courierId);
    if (!cour) return { ok: false, error: 'Elegí el mensajero.' };
    if (!shipmentIds || !shipmentIds.length) return { ok: false, error: 'Elegí al menos un envío.' };
    const list = shipmentIds.map(id => ships(state).find(s => s.id === id));
    if (list.some(s => !s || s.status !== 'listo')) return { ok: false, error: 'Solo pueden ir envíos listos para salir.' };
    const missing = [];
    let shipments = ships(state);
    for (const sh of list) {
      const cli = state.clients.find(c => c.id === sh.clientId);
      const price = sh.courierCost != null ? sh.courierCost : rateFor(cour, cli && cli.locality);
      if (price == null) missing.push(cli ? cli.name : sh.number);
      shipments = shipments.map(s => s.id === sh.id ? { ...s, courierCost: price } : s);
    }
    if (missing.length) return { ok: false, error: 'Falta la tarifa para: ' + missing.join(', ') + '. Cargá la zona en el tarifario o el costo en el envío.', missingRate: missing };
    const route = { id: C.uid('ruta'), number: 'HR-' + String((state.routeSeq || 0) + 1).padStart(4, '0'), date, courierId, shipmentIds: shipmentIds.slice(), status: 'en_calle', settlement: null };
    shipments = shipments.map(s => shipmentIds.includes(s.id) ? { ...s, status: 'en_camino', routeId: route.id, courierId, dispatchedAt: date } : s);
    return { ok: true, route, state: { ...state, shipments, routes: [...(state.routes || []), route], routeSeq: (state.routeSeq || 0) + 1 } };
  }

  // Hoja que se va armando en distintos días y sale toda junta.
  function openRoute(state, { date, courierId }) {
    const cour = (state.couriers || []).find(c => c.id === courierId);
    if (!cour) return { ok: false, error: 'Elegí el mensajero.' };
    if (!date) return { ok: false, error: 'Poné el día que sale.' };
    const found = (state.routes || []).find(r => r.status === 'armando' && r.courierId === courierId && r.date === date);
    if (found) return { ok: true, route: found, existed: true, state };
    const route = { id: C.uid('ruta'), number: 'HR-' + String((state.routeSeq || 0) + 1).padStart(4, '0'), date, courierId, shipmentIds: [], status: 'armando', settlement: null };
    return { ok: true, route, existed: false, state: { ...state, routes: [...(state.routes || []), route], routeSeq: (state.routeSeq || 0) + 1 } };
  }

  function addToRoute(state, routeId, shipmentIds) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route || route.status !== 'armando') return { ok: false, error: 'Esa hoja ya salió o no existe.' };
    if (!shipmentIds || !shipmentIds.length) return { ok: false, error: 'Elegí al menos un envío.' };
    const list = shipmentIds.map(id => ships(state).find(s => s.id === id));
    if (list.some(s => !s || s.status !== 'listo' || isPickup(state, s.method))) return { ok: false, error: 'Solo pueden ir envíos listos para salir.' };
    if (list.some(s => s.routeId && s.routeId !== routeId)) return { ok: false, error: 'Algún envío ya está en otra hoja.' };
    const ids = [...route.shipmentIds, ...shipmentIds.filter(id => !route.shipmentIds.includes(id))];
    return { ok: true, state: { ...state,
      routes: state.routes.map(r => r.id === routeId ? { ...r, shipmentIds: ids } : r),
      shipments: ships(state).map(s => shipmentIds.includes(s.id) ? { ...s, routeId, courierId: route.courierId } : s) } };
  }

  function removeFromRoute(state, routeId, shipmentId) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route || route.status !== 'armando') return { ok: false, error: 'Esa hoja ya salió: no se puede sacar.' };
    return { ok: true, state: { ...state,
      routes: state.routes.map(r => r.id === routeId ? { ...r, shipmentIds: r.shipmentIds.filter(id => id !== shipmentId) } : r),
      shipments: ships(state).map(s => s.id === shipmentId ? { ...s, routeId: null } : s) } };
  }

  function deleteRoute(state, routeId) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route || route.status !== 'armando') return { ok: false, error: 'Solo se puede borrar una hoja que no salió.' };
    return { ok: true, state: { ...state,
      routes: state.routes.filter(r => r.id !== routeId),
      shipments: ships(state).map(s => s.routeId === routeId ? { ...s, routeId: null } : s) } };
  }

  function departRoute(state, routeId, date) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route || route.status !== 'armando') return { ok: false, error: 'Esa hoja ya salió o no existe.' };
    if (!route.shipmentIds.length) return { ok: false, error: 'La hoja no tiene envíos.' };
    const cour = (state.couriers || []).find(c => c.id === route.courierId);
    if (!cour) return { ok: false, error: 'Falta el mensajero.' };
    const missing = [];
    let shipments = ships(state);
    for (const id of route.shipmentIds) {
      const sh = shipments.find(s => s.id === id);
      if (!sh || sh.status !== 'listo') return { ok: false, error: 'Hay envíos que ya no están listos.' };
      const cli = state.clients.find(c => c.id === sh.clientId);
      const price = sh.courierCost != null ? sh.courierCost : rateFor(cour, cli && cli.locality);
      if (price == null) missing.push(cli ? cli.name : sh.number);
      shipments = shipments.map(s => s.id === id ? { ...s, courierCost: price } : s);
    }
    if (missing.length) return { ok: false, error: 'Falta la tarifa para: ' + missing.join(', ') + '. Cargá la zona en el tarifario o el costo en el envío.', missingRate: missing };
    const d = date || route.date;
    shipments = shipments.map(s => route.shipmentIds.includes(s.id) ? { ...s, status: 'en_camino', routeId, courierId: route.courierId, dispatchedAt: d } : s);
    return { ok: true, state: { ...state, shipments, routes: state.routes.map(r => r.id === routeId ? { ...r, status: 'en_calle', date: d } : r) } };
  }

  function readyWithoutRoute(state) {
    return ships(state).filter(s => s.status === 'listo' && !s.routeId && !isPickup(state, s.method));
  }

  // Hoja de ruta en texto, para mandarla por WhatsApp al mensajero.
  function routeText(state, route) {
    const sum = routeSummary(state, route);
    const cour = (state.couriers || []).find(c => c.id === route.courierId);
    const b = state.business || {};
    const [y, m, d] = String(route.date || '').split('-');
    const out = ['*Hoja de ruta ' + route.number + '*' + (d ? ' · ' + d + '/' + m + '/' + y : ''), (b.name ? b.name : '') + (cour ? ' · ' + cour.name : ''), ''];
    sum.shipments.forEach((sh, i) => {
      const c = (state.clients || []).find(x => x.id === sh.clientId);
      const inf = shipmentInfo(state, sh);
      out.push('*' + (i + 1) + '. ' + (c ? c.name : '—') + '*');
      out.push([c && c.address, c && c.locality].filter(Boolean).join(' · ') || 'Sin dirección');
      const extra = [c && c.schedule, c && c.phone ? 'Tel. ' + c.phone : '', (sh.bags || 0) + ' ' + ((sh.bags || 0) === 1 ? 'bolsa' : 'bolsas')].filter(Boolean).join(' · ');
      if (extra) out.push(extra);
      out.push(inf.toCollect > 0 ? 'COBRAR ' + C.formatMoney(inf.toCollect) : 'PAGADO');
      out.push('');
    });
    out.push('Total a cobrar: ' + C.formatMoney(sum.toCollect));
    out.push('Tu pago: ' + C.formatMoney(sum.courierPay));
    out.push('*A rendir: ' + C.formatMoney(sum.toBring) + '*');
    return out.join('\n');
  }

  // Registro de cuándo y cómo se le mandó la hoja al mensajero.
  const ROUTE_HOW = { texto: 'Texto por WhatsApp', imagen: 'Imagen compartida', descarga: 'Imagen descargada' };
  function markRouteSent(state, routeId, { how, date, by }) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route) return { ok: false, error: 'No encontré esa hoja de ruta.' };
    if (!ROUTE_HOW[how]) return { ok: false, error: 'Forma de envío inválida.' };
    const e = { how, date, ...(by ? { by } : {}) };
    const upd = { ...route, sent: e, sentLog: [...(route.sentLog || []), e] };
    return { ok: true, state: { ...state, routes: state.routes.map(r => r.id === routeId ? upd : r) } };
  }

  function routeSummary(state, route) {
    const list = route.shipmentIds.map(id => ships(state).find(s => s.id === id)).filter(Boolean);
    const toCollect = r2(list.reduce((s, sh) => s + shipmentInfo(state, sh).toCollect, 0));
    const courierPay = r2(list.reduce((s, sh) => s + (sh.courierCost || 0), 0));
    return { shipments: list, toCollect, courierPay, toBring: r2(toCollect - courierPay) };
  }

  // Rendición: resultados de cada entrega + efectivo que trajo. Genera los movimientos de Caja.
  function settleRoute(state, routeId, { date, results, broughtCash, accountId = 'acc_efectivo' }) {
    const route = (state.routes || []).find(r => r.id === routeId);
    if (!route) return { ok: false, error: 'No encontré esa hoja de ruta.' };
    if (route.status === 'rendida') return { ok: false, error: 'Esa hoja de ruta ya se rindió.' };
    const brought = C.parseMoney(broughtCash);
    if (brought == null || brought < 0) return { ok: false, error: 'Poné cuánta plata trajo el mensajero.' };
    let s = state;
    const cour = (s.couriers || []).find(c => c.id === route.courierId);
    let expected = 0, pay = 0;
    for (const id of route.shipmentIds) {
      const sh = ships(s).find(x => x.id === id);
      const res = results[id] || { result: 'entregado' };
      pay = r2(pay + (sh.courierCost || 0));
      if (res.result === 'entregado') {
        const inf = shipmentInfo(s, sh);
        if (inf.toCollect > 0) {
          const shipPart = r2((sh.shipCharge === 'destino' ? sh.shipAmount : 0) + (sh.extraCharge || 0));
          const r = X.registerCobro(s, { date, clientId: sh.clientId, accountId, amount: inf.toCollect, shipping: shipPart, notes: 'Cobrado en destino · ' + route.number });
          if (!r.ok) return r;
          s = r.state; expected = r2(expected + inf.toCollect);
        }
        s = { ...s, shipments: ships(s).map(x => x.id === id ? { ...x, status: 'entregado', deliveredAt: date, attempts: [...x.attempts, { date, result: 'entregado', routeId }] } : x) };
      } else {
        const extra = res.chargeClient ? (sh.courierCost || 0) : 0;
        s = { ...s, shipments: ships(s).map(x => x.id === id ? { ...x, status: 'listo', routeId: null, courierCost: null, extraCharge: r2((x.extraCharge || 0) + extra),
          attempts: [...x.attempts, { date, result: 'fallido', reason: C.cleanName(res.reason) || 'No se pudo entregar', chargeClient: !!res.chargeClient, routeId }] } : x) };
      }
    }
    if (pay > 0) {
      const r = X.registerEgreso(s, { date, family: 'envios', detail: (cour ? cour.name : 'Mensajero') + ' · ' + route.number, accountId, amount: pay });
      if (!r.ok) return r;
      s = r.state;
    }
    const shouldBring = r2(expected - pay);
    const diff = r2(brought - shouldBring);
    if (diff !== 0) {
      s = { ...s, movements: [...s.movements, { id: C.uid('mov'), createdAt: C.isoDate(new Date()), type: 'ajuste', date, accountId, amount: diff, notes: 'Diferencia en la rendición ' + route.number }] };
    }
    const settlement = { date, collected: expected, courierPay: pay, shouldBring, brought, diff };
    s = { ...s, routes: s.routes.map(r => r.id === routeId ? { ...r, status: 'rendida', settlement } : r) };
    return { ok: true, state: s, settlement };
  }

  // Reporte de hojas de ruta del período: quién llevó, cuántas paradas, entregadas, fallidas y cuánto rindió.
  function routesReport(state, from, to) {
    const rows = (state.routes || []).filter(r => r.status !== 'armando' && r.date >= from && r.date <= to).map(r => {
      const cour = (state.couriers || []).find(c => c.id === r.courierId);
      let delivered = 0, failed = 0;
      for (const id of r.shipmentIds) {
        const sh = ships(state).find(x => x.id === id);
        const at = sh && (sh.attempts || []).filter(a => a.routeId === r.id).pop();
        if (r.status === 'rendida') { if (at && at.result === 'fallido') failed++; else delivered++; }
      }
      const st = r.settlement;
      const sum = st ? null : routeSummary(state, r);
      return { id: r.id, number: r.number, date: r.date, courier: cour ? cour.name : 'Mensajero', status: r.status, stops: r.shipmentIds.length, delivered, failed,
        collected: st ? st.collected : sum.toCollect, courierPay: st ? st.courierPay : sum.courierPay, shouldBring: st ? st.shouldBring : sum.toBring,
        brought: st ? st.brought : null, diff: st ? st.diff : null };
    }).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    const tot = k => r2(rows.reduce((t, x) => t + (x[k] || 0), 0));
    const byCourier = {};
    for (const x of rows) { const c = byCourier[x.courier] || (byCourier[x.courier] = { courier: x.courier, routes: 0, stops: 0, courierPay: 0, diff: 0 }); c.routes++; c.stops += x.stops; c.courierPay = r2(c.courierPay + x.courierPay); c.diff = r2(c.diff + (x.diff || 0)); }
    return { rows, routes: rows.length, onStreet: rows.filter(x => x.status === 'en_calle').length, stops: rows.reduce((t, x) => t + x.stops, 0),
      delivered: rows.reduce((t, x) => t + x.delivered, 0), failed: rows.reduce((t, x) => t + x.failed, 0),
      collected: tot('collected'), courierPay: tot('courierPay'), diff: tot('diff'), byCourier: Object.values(byCourier).sort((a, b) => b.stops - a.stops) };
  }

  return { unshippedRemitos, shipmentFromCobro, deliverNow, STATUS, isPickup, activeShipmentOf, pendingDeliveries, createShipment, updateShipment, shipmentInfo, blockers, markReady, dispatch, markDelivered, cancelShipment,
    addCourier, setCourier, rateFor, createRoute, openRoute, addToRoute, removeFromRoute, deleteRoute, departRoute, readyWithoutRoute, routeSummary, settleRoute, routeText, markRouteSent, ROUTE_HOW, routesReport };
});
