const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');
const D = require('../src/logic/deposito.js');

function setup() {
  let s = C.emptyState('2026-11-01');
  s = { ...s, setupDone: true, business: { ...s.business, name: 'Prueba', fiscal: 'monotributo', ships: true }, openingDate: '2026-11-01' };
  s = C.setOpening(s, 'acc_efectivo', 100000).state;
  s = { ...s, people: [{ id: 'u1', name: 'Prepara' }, { id: 'u2', name: 'Controla' }] };
  s = K.addClient(s, { name: 'Ana Pérez' }).state;
  s = K.updateClient(s, s.clients[0].id, { locality: 'Caballito' }).state;
  s = K.addClient(s, { name: 'Lucía Gómez' }).state;
  s = K.updateClient(s, s.clients[1].id, { locality: 'Quilmes' }).state;
  const ana = s.clients[0].id, lu = s.clients[1].id;
  s = R.createRemito(s, { date: '2026-11-10', clientId: ana, units: 2, total: 30000 }).state;
  s = R.createRemito(s, { date: '2026-11-11', clientId: ana, units: 3, total: 20000 }).state;
  s = R.createRemito(s, { date: '2026-11-11', clientId: lu, units: 1, total: 10000 }).state;
  const [r1, r2, r3] = s.remitos.map(r => r.id);
  return { s, ana, lu, r1, r2, r3 };
}

function ready(s, id, patch = {}) {
  let r = D.updateShipment(s, id, { method: 'Moto', preparedBy: 'u1', checkedBy: 'u2', bags: 1, unitsCounted: 5, physicalOk: true, ...patch });
  assert.ok(r.ok, r.error);
  return r.state;
}

test('armar envío: misma cliente, sin remitos repetidos ni anulados', () => {
  const { s, ana, r1, r2, r3 } = setup();
  assert.equal(D.createShipment(s, { clientId: ana, remitoIds: [r1, r3] }).ok, false);
  const r = D.createShipment(s, { clientId: ana, remitoIds: [r1, r2] });
  assert.ok(r.ok);
  assert.equal(r.shipment.number, 'E-00001');
  assert.equal(D.createShipment(r.state, { clientId: ana, remitoIds: [r2] }).ok, false);
  const s2 = R.annulRemito(s, r1, { date: '2026-11-12', reason: 'x' }).state;
  assert.equal(D.createShipment(s2, { clientId: ana, remitoIds: [r1] }).ok, false);
});

test('bloqueos: sin pago, unidades distintas, falta control', () => {
  const { s: s0, ana, r1, r2 } = setup();
  let { state: s, shipment } = D.createShipment(s0, { clientId: ana, remitoIds: [r1, r2] });
  let b = D.blockers(s, shipment);
  assert.ok(b.some(x => x.startsWith('Falta pagar $ 50.000')));
  assert.ok(b.some(x => x.includes('preparó')));
  s = ready(s, shipment.id, { unitsCounted: 4 });
  b = D.blockers(s, s.shipments[0]);
  assert.ok(b.some(x => x.includes('no coinciden')));
  assert.equal(D.markReady(s, shipment.id).ok, false);
  // Pagado en Caja: se destraba
  s = X.registerCobro(s, { date: '2026-11-12', clientId: ana, accountId: 'acc_efectivo', amount: 50000 }).state;
  s = ready(s, shipment.id);
  assert.deepEqual(D.blockers(s, s.shipments[0]), []);
  assert.ok(D.markReady(s, shipment.id).ok);
});

test('cobra en destino destraba el pago', () => {
  const { s: s0, lu, r3 } = setup();
  let { state: s, shipment } = D.createShipment(s0, { clientId: lu, remitoIds: [r3] });
  s = ready(s, shipment.id, { unitsCounted: 1, collect: true, shipCharge: 'destino', shipAmount: '8.000' });
  assert.deepEqual(D.blockers(s, s.shipments[0]), []);
  assert.equal(D.shipmentInfo(s, s.shipments[0]).toCollect, 18000);
});

test('correo con costo: pasa a Caja como gasto de envío; retiro en local se entrega en el momento', () => {
  const { s: s0, ana, r1, r2 } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: 'acc_efectivo', amount: 50000 }).state;
  const c = D.createShipment(s, { clientId: ana, remitoIds: [r1, r2] }); s = c.state;
  s = ready(s, c.shipment.id, { method: 'Correo Argentino' });
  assert.equal(D.dispatch(s, c.shipment.id, { date: '2026-11-13' }).ok, false, 'primero listo');
  s = D.markReady(s, c.shipment.id).state;
  const r = D.dispatch(s, c.shipment.id, { date: '2026-11-13', cost: '9.500', accountId: 'acc_efectivo' });
  assert.ok(r.ok);
  assert.equal(r.state.shipments[0].status, 'en_camino');
  assert.equal(X.periodSummary(r.state, '2026-11-01', '2026-11-30').envios.pagado, 9500);
  assert.ok(D.markDelivered(r.state, c.shipment.id, '2026-11-15').ok);
  assert.equal(D.pendingDeliveries(D.markDelivered(r.state, c.shipment.id, '2026-11-15').state, '2026-11-15').length, 1, 'queda el de Lucía');
});

test('tarifario por zona', () => {
  let { s } = setup();
  const a = D.addCourier(s, { name: 'Moto Uno', defaultPrice: '' }); s = a.state;
  s = D.setCourier(s, a.courier.id, { rates: [{ zone: 'Caballito', price: '8.000' }, { zone: 'Quilmes', price: 14000 }, { zone: '', price: '' }] }).state;
  const c = s.couriers[0];
  assert.equal(D.rateFor(c, 'caballito'), 8000);
  assert.equal(D.rateFor(c, 'Quilmes'), 14000);
  assert.equal(D.rateFor(c, 'Palermo'), null);
  assert.equal(D.setCourier(s, c.id, { rates: [{ zone: 'X', price: 1 }, { zone: 'x', price: 2 }] }).ok, false);
});

test('hoja de ruta y rendición de la moto: cobra, se queda su pago y trae el resto', () => {
  const { s: s0, ana, lu, r1, r2, r3 } = setup();
  let s = s0;
  const cour = D.addCourier(s, { name: 'Moto Uno' }); s = cour.state;
  s = D.setCourier(s, cour.courier.id, { rates: [{ zone: 'Caballito', price: 8000 }, { zone: 'Quilmes', price: 14000 }] }).state;
  // Ana paga en destino 50.000 + envío 8.000; Lucía paga en destino 10.000 (envío bonificado)
  let e1 = D.createShipment(s, { clientId: ana, remitoIds: [r1, r2] }); s = e1.state;
  s = ready(s, e1.shipment.id, { collect: true, shipCharge: 'destino', shipAmount: 8000 });
  s = D.markReady(s, e1.shipment.id).state;
  let e2 = D.createShipment(s, { clientId: lu, remitoIds: [r3] }); s = e2.state;
  s = ready(s, e2.shipment.id, { unitsCounted: 1, collect: true, shipCharge: 'bonificado' });
  s = D.markReady(s, e2.shipment.id).state;
  const rr = D.createRoute(s, { date: '2026-11-14', courierId: cour.courier.id, shipmentIds: [e1.shipment.id, e2.shipment.id] });
  assert.ok(rr.ok, rr.error);
  s = rr.state;
  const sum = D.routeSummary(s, rr.route);
  assert.equal(sum.toCollect, 68000);
  assert.equal(sum.courierPay, 22000);
  assert.equal(sum.toBring, 46000);
  // Texto para WhatsApp: cada parada, cuánto cobrar y el total a rendir
  const txt = D.routeText(s, rr.route);
  assert.ok(txt.startsWith('*Hoja de ruta ' + rr.route.number + '* · 14/11/2026'));
  assert.ok(txt.includes('*1. '));
  assert.ok(txt.includes('COBRAR $'));
  assert.ok(/\*A rendir: \$ ?46\.000\*/.test(txt), txt);
  // Teléfono del mensajero y registro del envío
  s = D.setCourier(s, cour.courier.id, { phone: '11 0000-0000' }).state;
  assert.equal(s.couriers[0].phone, '11 0000-0000');
  const ms = D.markRouteSent(s, rr.route.id, { how: 'texto', date: '2026-11-14', by: 'NANO' });
  assert.ok(ms.ok);
  assert.deepEqual(ms.state.routes[0].sent, { how: 'texto', date: '2026-11-14', by: 'NANO' });
  assert.equal(D.markRouteSent(s, rr.route.id, { how: 'paloma', date: '2026-11-14' }).ok, false);
  // Lucía no estaba: se reprograma y el costo lo paga ella la próxima
  const st = D.settleRoute(s, rr.route.id, { date: '2026-11-14', broughtCash: '45.000', results: { [e2.shipment.id]: { result: 'fallido', reason: 'No estaba', chargeClient: true } } });
  assert.ok(st.ok, st.error);
  s = st.state;
  assert.deepEqual(st.settlement, { date: '2026-11-14', collected: 58000, courierPay: 22000, shouldBring: 36000, brought: 45000, diff: 9000 });
  assert.equal(X.clientAccount(s, ana).debt, 0);
  assert.equal(s.shipments.find(x => x.id === e2.shipment.id).status, 'listo');
  assert.equal(s.shipments.find(x => x.id === e2.shipment.id).extraCharge, 14000);
  // Efectivo: 100.000 + 58.000 cobrado − 22.000 moto + 9.000 diferencia = 145.000
  assert.equal(X.balances(s).list.find(b => b.account.id === 'acc_efectivo').balance, 145000);
  const env = X.periodSummary(s, '2026-11-01', '2026-11-30').envios;
  assert.deepEqual(env, { cobrado: 8000, pagado: 22000, resultado: -14000 });
  assert.equal(D.settleRoute(s, rr.route.id, { date: '2026-11-14', broughtCash: 0, results: {} }).ok, false);
  // Reporte de hojas de ruta: paradas, entregadas, fallidas y lo que rindió.
  const hr = D.routesReport(s, '2026-11-01', '2026-11-30');
  assert.equal(hr.routes, 1); assert.equal(hr.stops, 2); assert.equal(hr.delivered, 1); assert.equal(hr.failed, 1);
  assert.equal(hr.rows[0].courier, 'Moto Uno'); assert.equal(hr.rows[0].status, 'rendida');
  assert.equal(hr.collected, 58000); assert.equal(hr.courierPay, 22000); assert.equal(hr.diff, 9000);
  assert.deepEqual(hr.byCourier, [{ courier: 'Moto Uno', routes: 1, stops: 2, courierPay: 22000, diff: 9000 }]);
  assert.equal(D.routesReport(s, '2026-12-01', '2026-12-31').routes, 0);
});

test('hoja de ruta: avisa si falta la tarifa de una zona', () => {
  const { s: s0, lu, r3 } = setup();
  let s = s0;
  const cour = D.addCourier(s, { name: 'Moto Uno' }); s = cour.state;
  const e = D.createShipment(s, { clientId: lu, remitoIds: [r3] }); s = e.state;
  s = ready(s, e.shipment.id, { unitsCounted: 1, collect: true });
  s = D.markReady(s, e.shipment.id).state;
  const r = D.createRoute(s, { date: '2026-11-14', courierId: cour.courier.id, shipmentIds: [e.shipment.id] });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missingRate, ['Lucía Gómez']);
});

test('envío armado desde el cobro y entrega en el momento', () => {
  const { s: s0, ana, lu } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: 'acc_efectivo', amount: 58000, shipping: 8000 }).state;
  assert.equal(D.shipmentFromCobro(s, { clientId: ana, method: 'Moto', shipCharge: 'incluido', shipAmount: 8000 }).ok, false, 'falta la fecha');
  const r = D.shipmentFromCobro(s, { clientId: ana, method: 'Moto', shipCharge: 'incluido', shipAmount: 8000, deliveryDate: '2026-11-14' });
  assert.ok(r.ok, r.error);
  assert.equal(r.shipment.remitoIds.length, 2);
  assert.equal(r.shipment.deliveryDate, '2026-11-14');
  assert.equal(r.shipment.method, 'Moto');
  assert.equal(D.shipmentFromCobro(r.state, { clientId: ana, method: 'Moto', deliveryDate: '2026-11-14' }).ok, false, 'ya no quedan pedidos');
  // Lucía debe: no se lo puede llevar sin pagar
  assert.equal(D.deliverNow(s, { clientId: lu }).ok, false);
  s = X.registerCobro(s, { date: '2026-11-12', clientId: lu, accountId: 'acc_efectivo', amount: 10000 }).state;
  const d = D.deliverNow(s, { clientId: lu, date: '2026-11-12' });
  assert.ok(d.ok);
  assert.equal(d.shipment.status, 'entregado');
  assert.equal(D.pendingDeliveries(d.state, '2026-11-12').filter(p => p.remito.clientId === lu).length, 0);
});

test('hoja de ruta que se arma en varios días y sale toda junta', () => {
  const { s: s0, ana, lu, r1, r2, r3 } = setup();
  let s = s0;
  const cour = D.addCourier(s, { name: 'Moto Uno' }); s = cour.state;
  s = D.setCourier(s, cour.courier.id, { rates: [{ zone: 'Caballito', price: 8000 }, { zone: 'Quilmes', price: 14000 }] }).state;
  const o = D.openRoute(s, { date: '2026-11-20', courierId: cour.courier.id }); s = o.state;
  assert.equal(o.route.status, 'armando');
  assert.equal(o.existed, false);
  const o2 = D.openRoute(s, { date: '2026-11-20', courierId: cour.courier.id });
  assert.equal(o2.existed, true);
  assert.equal(o2.route.id, o.route.id);
  // día 1: Ana
  let e1 = D.createShipment(s, { clientId: ana, remitoIds: [r1, r2] }); s = e1.state;
  s = ready(s, e1.shipment.id, { collect: true });
  s = D.markReady(s, e1.shipment.id).state;
  assert.equal(D.readyWithoutRoute(s).length, 1);
  s = D.addToRoute(s, o.route.id, [e1.shipment.id]).state;
  assert.equal(D.readyWithoutRoute(s).length, 0);
  assert.equal(s.shipments.find(x => x.id === e1.shipment.id).status, 'listo');
  // día 2: Lucía
  let e2 = D.createShipment(s, { clientId: lu, remitoIds: [r3] }); s = e2.state;
  s = ready(s, e2.shipment.id, { unitsCounted: 1, collect: true });
  s = D.markReady(s, e2.shipment.id).state;
  s = D.addToRoute(s, o.route.id, [e2.shipment.id]).state;
  assert.equal(s.routes[0].shipmentIds.length, 2);
  // se saca y se vuelve a poner
  s = D.removeFromRoute(s, o.route.id, e2.shipment.id).state;
  assert.equal(D.readyWithoutRoute(s).length, 1);
  s = D.addToRoute(s, o.route.id, [e2.shipment.id]).state;
  const d = D.departRoute(s, o.route.id, '2026-11-20');
  assert.ok(d.ok, d.error);
  s = d.state;
  assert.equal(s.routes[0].status, 'en_calle');
  assert.ok(s.shipments.filter(x => x.routeId === o.route.id).every(x => x.status === 'en_camino'));
  assert.equal(D.routeSummary(s, s.routes[0]).courierPay, 22000);
  assert.equal(D.addToRoute(s, o.route.id, [e1.shipment.id]).ok, false);
  assert.equal(D.deleteRoute(s, o.route.id).ok, false);
});

test('borrar hoja armándose y cancelar envío la liberan', () => {
  const { s: s0, ana, lu, r1, r2, r3 } = setup();
  let s = s0;
  const cour = D.addCourier(s, { name: 'Moto Uno' }); s = cour.state;
  const o = D.openRoute(s, { date: '2026-11-20', courierId: cour.courier.id }); s = o.state;
  let e1 = D.createShipment(s, { clientId: ana, remitoIds: [r1, r2] }); s = e1.state;
  s = ready(s, e1.shipment.id, { collect: true });
  s = D.markReady(s, e1.shipment.id).state;
  s = D.addToRoute(s, o.route.id, [e1.shipment.id]).state;
  const c = D.cancelShipment(s, e1.shipment.id);
  assert.ok(c.ok);
  assert.equal(c.state.routes[0].shipmentIds.length, 0);
  const del = D.deleteRoute(s, o.route.id);
  assert.ok(del.ok);
  assert.equal(del.state.routes.length, 0);
  assert.equal(del.state.shipments.find(x => x.id === e1.shipment.id).routeId, null);
  const empty = D.openRoute(cour.state, { date: '2026-11-21', courierId: cour.courier.id });
  assert.equal(D.departRoute(empty.state, empty.route.id).ok, false, 'sin envíos no sale');
});
