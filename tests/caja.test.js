const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');

// Negocio de prueba: Efectivo 100.000 y Banco 500.000; Ana con tres remitos.
function setup() {
  let s = C.emptyState('2026-11-01');
  s = { ...s, setupDone: true, business: { ...s.business, name: 'Prueba', fiscal: 'monotributo' }, openingDate: '2026-11-01' };
  s = C.addAccount(s, { type: 'banco', name: 'Banco' }).state;
  s = C.addAccount(s, { type: 'billetera', name: 'MP' }).state;
  s = C.setOpening(s, 'acc_efectivo', 100000).state;
  s = C.setOpening(s, s.accounts[1].id, 500000).state;
  s = { ...s, partners: [{ id: 'p1', name: 'Socia 1' }, { id: 'p2', name: 'Socio 2' }] };
  s = K.addClient(s, { name: 'Ana Pérez' }).state;
  s = K.addClient(s, { name: 'Lucía Gómez' }).state;
  const ana = s.clients[0].id, lu = s.clients[1].id;
  for (const [d, t, c] of [['2026-11-02', 30000, ana], ['2026-11-05', 50000, ana], ['2026-11-10', 20000, ana], ['2026-11-06', 40000, lu]]) {
    s = R.createRemito(s, { date: d, clientId: c, total: t }).state;
  }
  return { s, ana, lu, efe: 'acc_efectivo', banco: s.accounts[1].id, mp: s.accounts[2].id };
}

test('un pago reparte del remito más viejo al más nuevo y el último queda con lo pendiente', () => {
  const { s: s0, ana, banco } = setup();
  const r = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: banco, amount: '60.000' });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.movement.allocations.map(a => a.amount), [30000, 30000]);
  const s = r.state;
  const un = X.unpaidRemitos(s, ana);
  assert.deepEqual(un.map(u => u.due), [20000, 20000]);
  assert.deepEqual(X.clientAccount(s, ana), { purchased: 100000, debt: 40000, credit: 0 });
  assert.equal(X.balances(s).list.find(b => b.account.id === banco).balance, 560000);
});

test('pago con envío incluido: se separa y no se imputa al remito', () => {
  const { s: s0, lu, banco } = setup();
  const r = X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: banco, amount: 48000, shipping: '8.000' });
  assert.ok(r.ok);
  assert.equal(X.clientAccount(r.state, lu).debt, 0);
  assert.equal(r.movement.toCredit, 0);
  const sum = X.periodSummary(r.state, '2026-11-01', '2026-11-30');
  assert.equal(sum.envios.cobrado, 8000);
  assert.equal(X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: banco, amount: 5000, shipping: 8000 }).ok, false);
});

test('seña o pago de más: queda saldo a favor y después se aplica', () => {
  const { s: s0, ana, lu, efe } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: efe, amount: 55000 }).state;
  assert.deepEqual(X.clientAccount(s, lu), { purchased: 40000, debt: 0, credit: 15000 });
  s = R.createRemito(s, { date: '2026-11-15', clientId: lu, total: 10000 }).state;
  assert.equal(X.clientAccount(s, lu).debt, 10000);
  const r = X.applyCredit(s, { date: '2026-11-15', clientId: lu });
  assert.ok(r.ok);
  assert.deepEqual(X.clientAccount(r.state, lu), { purchased: 50000, debt: 0, credit: 5000 });
  assert.equal(X.applyCredit(s0, { date: '2026-11-15', clientId: ana }).ok, false);
  // La seña no cambia el saldo de efectivo dos veces
  assert.equal(X.balances(r.state).list.find(b => b.account.id === efe).balance, 155000);
});

test('cobro a acreditar: el cliente queda pagada pero la plata entra cuando se acredita', () => {
  const { s: s0, lu, mp } = setup();
  const r = X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: mp, amount: 40000, fee: 2400, pending: true, settleDate: '2026-12-12' });
  assert.ok(r.ok);
  let s = r.state;
  assert.equal(X.clientAccount(s, lu).debt, 0);
  let b = X.balances(s);
  assert.equal(b.list.find(x => x.account.id === mp).balance, 0);
  assert.equal(b.pending, 37600);
  s = X.settleCobro(s, r.movement.id, '2026-12-12').state;
  b = X.balances(s);
  assert.equal(b.list.find(x => x.account.id === mp).balance, 37600);
  assert.equal(b.pending, 0);
  assert.equal(X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: mp, amount: 1, pending: true }).ok, false);
});

test('anular un remito ya pagado: lo pagado pasa a saldo a favor', () => {
  const { s: s0, lu, efe } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: efe, amount: 40000 }).state;
  const rem = s.remitos.find(r => r.clientId === lu);
  s = R.annulRemito(s, rem.id, { date: '2026-11-13', reason: 'No lo quiso' }).state;
  assert.deepEqual(X.clientAccount(s, lu), { purchased: 0, debt: 0, credit: 40000 });
});

test('devolución: saldo a favor o plata según la política del negocio', () => {
  const { s: s0, ana, efe } = setup();
  let r = X.registerReturn(s0, { date: '2026-11-20', clientId: ana, amount: 10000, reason: 'Talle' });
  assert.ok(r.ok);
  // Ana debe: la devolución se descuenta de su deuda (de lo más viejo), no queda a favor.
  const before = X.clientAccount(s0, ana).debt;
  assert.ok(before >= 10000);
  assert.equal(r.applied, 10000);
  assert.deepEqual([X.clientAccount(r.state, ana).debt, X.clientAccount(r.state, ana).credit], [before - 10000, 0]);
  assert.equal(X.registerReturn(s0, { date: '2026-11-20', clientId: ana, amount: 10000, refund: true, accountId: efe }).ok, false);
  const s1 = { ...s0, policy: { refunds: 'ambas' } };
  r = X.registerReturn(s1, { date: '2026-11-20', clientId: ana, amount: 10000, refund: true, accountId: efe });
  assert.ok(r.ok);
  assert.equal(X.clientAccount(r.state, ana).credit, 0);
  assert.equal(X.balances(r.state).list.find(b => b.account.id === efe).balance, 90000);
});

test('egresos por familia, retiros, aportes y pases entre cuentas', () => {
  const { s: s0, efe, banco } = setup();
  let s = s0;
  s = X.registerEgreso(s, { date: '2026-11-03', family: 'compra', detail: 'Proveedor A', accountId: banco, amount: 200000 }).state;
  s = X.registerEgreso(s, { date: '2026-11-04', family: 'envios', detail: 'Moto', accountId: efe, amount: 16000 }).state;
  s = X.registerEgreso(s, { date: '2026-11-10', family: 'fijos', detail: 'Alquiler', accountId: banco, amount: 150000 }).state;
  s = X.registerPartner(s, { type: 'retiro', date: '2026-11-11', partnerId: 'p1', accountId: banco, amount: 50000 }).state;
  s = X.registerPartner(s, { type: 'aporte', date: '2026-11-11', partnerId: 'p2', accountId: efe, amount: 20000 }).state;
  s = X.registerTransfer(s, { date: '2026-11-12', fromAccountId: banco, toAccountId: efe, amount: 30000 }).state;
  assert.equal(X.registerTransfer(s, { date: '2026-11-12', fromAccountId: banco, toAccountId: banco, amount: 1 }).ok, false);
  assert.equal(X.registerEgreso(s, { date: '2026-11-12', family: 'variables', detail: '', accountId: efe, amount: 1 }).ok, false);
  const b = X.balances(s);
  assert.equal(b.list.find(x => x.account.id === efe).balance, 100000 - 16000 + 20000 + 30000);
  assert.equal(b.list.find(x => x.account.id === banco).balance, 500000 - 200000 - 150000 - 50000 - 30000);
  assert.equal(b.total, 600000 - 366000 - 50000 + 20000);
  const sum = X.periodSummary(s, '2026-11-01', '2026-11-30');
  assert.equal(sum.egresos, 366000);
  assert.equal(sum.byFamily.compra, 200000);
  assert.deepEqual(sum.bySupplier, { 'Proveedor A': 200000 });
  assert.equal(sum.retiros, 50000);
  assert.equal(sum.ventas, 140000);
  assert.equal(sum.envios.resultado, -16000, 'la pase entre cuentas no cuenta como ingreso ni gasto');
});

test('cortes semanales de lunes a domingo', () => {
  const w = X.weeks('2026-11-01', '2026-11-30');
  assert.equal(w[0].from, '2026-10-26');
  assert.equal(w[0].to, '2026-11-01');
  assert.equal(w[w.length - 1].to, '2026-12-06');
  const { s: s0, ana, banco } = setup();
  const s = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: banco, amount: 10000 }).state;
  const cuts = X.weeklyCuts(s, '2026-11-01', '2026-11-30');
  assert.equal(cuts.reduce((t, c) => t + c.cobrado, 0), 10000);
});

test('deudores con antigüedad según los días configurados', () => {
  const { s: s0, ana } = setup();
  const d = X.debtors(s0, '2026-11-30');
  assert.equal(d.total, 140000);
  const a = d.list.find(x => x.clientId === ana);
  assert.equal(a.days, 28);
  assert.equal(a.bucket, 'atrasada');
  assert.equal(X.debtors(s0, '2026-12-20').list[0].bucket, 'muy atrasada');
});

test('arqueo: registra la diferencia como ajuste', () => {
  const { s: s0, efe } = setup();
  const r = X.cashCount(s0, { date: '2026-11-15', accountId: efe, counted: '98.500' });
  assert.ok(r.ok);
  assert.equal(r.expected, 100000);
  assert.equal(r.diff, -1500);
  assert.equal(X.balances(r.state).list.find(x => x.account.id === efe).balance, 98500);
  const r2 = X.cashCount(r.state, { date: '2026-11-16', accountId: efe, counted: 98500 });
  assert.equal(r2.diff, 0);
  assert.equal(r2.state.movements.filter(m => m.type === 'ajuste').length, 1);
});

test('semana cerrada: no se puede cargar ni borrar hasta reabrir', () => {
  const { s: s0, ana, banco } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: banco, amount: 10000 }).state;
  const id = s.movements[0].id;
  s = X.closeUntil(s, '2026-11-15').state;
  assert.equal(X.registerCobro(s, { date: '2026-11-14', clientId: ana, accountId: banco, amount: 1 }).ok, false);
  assert.equal(X.deleteMovement(s, id).ok, false);
  assert.ok(X.registerCobro(s, { date: '2026-11-16', clientId: ana, accountId: banco, amount: 1 }).ok);
  s = X.reopenFrom(s, '2026-11-09').state;
  assert.equal(s.closedUntil, '2026-11-08');
  assert.ok(X.deleteMovement(s, id).ok);
});

test('gastos fijos del mes: pagados y pendientes', () => {
  let { s, banco } = setup();
  s = C.addFixedCost(s, { name: 'Alquiler', amount: 150000 }).state;
  s = C.addFixedCost(s, { name: 'Luz', amount: 20000 }).state;
  s = X.registerEgreso(s, { date: '2026-11-10', family: 'fijos', detail: 'Alquiler', accountId: banco, amount: 150000 }).state;
  const st = X.fixedCostsStatus(s, '2026-11');
  assert.deepEqual(st.map(x => [x.name, x.paid, x.pending]), [['Alquiler', 150000, false], ['Luz', 0, true]]);
  assert.equal(X.fixedCostsStatus(s, '2026-12')[0].pending, true);
});

test('envío dentro del remito: todo va a remitos y el envío queda anotado', () => {
  const { s: s0, lu, banco } = setup();
  const r = X.registerCobro(s0, { date: '2026-11-12', clientId: lu, accountId: banco, amount: 40000, shipping: 8000, shippingInside: true });
  assert.ok(r.ok);
  assert.equal(X.clientAccount(r.state, lu).debt, 0, 'el remito de 40.000 (con el envío adentro) queda pago');
  assert.equal(X.periodSummary(r.state, '2026-11-01', '2026-11-30').envios.cobrado, 8000);
});

test('flujo por cuenta: arrancó, entró, salió y hoy', () => {
  const { s: s0, ana, banco } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-12', clientId: ana, accountId: banco, amount: 59000 }).state;
  s = X.registerEgreso(s, { date: '2026-11-12', family: 'sueldos', detail: 'Adelanto', accountId: banco, amount: 50000 }).state;
  const f = X.accountFlows(s).find(x => x.account.id === banco);
  assert.deepEqual([f.opening, f.in, f.out, f.balance], [500000, 59000, 50000, 509000]);
});

test('compras del cliente por mes', () => {
  let { s, ana } = setup();
  s = R.createRemito(s, { date: '2026-12-03', clientId: ana, total: 15000 }).state;
  const pm = X.clientPurchasesByMonth(s, ana);
  assert.deepEqual(pm.months.map(m => [m.ym, m.total, m.count]), [['2026-12', 15000, 1], ['2026-11', 100000, 3]]);
  assert.equal(pm.first, '2026-11-02');
  assert.equal(pm.months.reduce((t, m) => t + m.total, 0), X.clientAccount(s, ana).purchased);
  assert.deepEqual(X.clientPurchasesByMonth(s, 'nadie').months, []);
});
