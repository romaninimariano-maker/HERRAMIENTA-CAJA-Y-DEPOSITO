const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const X = require('../src/logic/caja.js');
const P = require('../src/logic/reportes.js');

test('escalones: por defecto completo; caja sola no tiene depósito ni stock', () => {
  let s = C.emptyState();
  assert.strictEqual(C.planOf(s), 'completo');
  assert.ok(C.has(s, 'deposito') && C.has(s, 'stock'));
  s = C.setPlan(s, 'caja').state;
  assert.ok(!C.has(s, 'deposito') && !C.has(s, 'stock'));
  s = C.setPlan(s, 'deposito').state;
  assert.ok(C.has(s, 'deposito') && !C.has(s, 'stock'));
  assert.strictEqual(C.setPlan(s, 'otro').ok, false);
  const old = { ...s }; delete old.plan;
  assert.strictEqual(C.planOf(old), 'completo');
});

test('caja sola: sin pasos de despacho, envíos ni numeración de remitos', () => {
  const s = C.setPlan(C.emptyState(), 'caja').state;
  const ids = C.stepsFor(s).map(x => x.id);
  assert.ok(!ids.includes('despacho') && !ids.includes('envios') && !ids.includes('remitos'));
  assert.ok(ids.includes('cuentas') && ids.includes('gastos'));
});

test('caja sola: la venta no pide cliente, no deja saldo a favor y cuenta en el reporte de ventas', () => {
  let s = C.setPlan(C.emptyState('2026-12-01'), 'caja').state;
  let r = X.registerCobro(s, { asSale: true, date: '2026-12-02', accountId: 'acc_efectivo', amount: '15.000' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.movement.toCredit, 0);
  assert.strictEqual(r.movement.sale, true);
  s = r.state;
  assert.strictEqual(X.balances(s).total, 15000);
  const v = P.sales(s, '2026-12-01', '2026-12-31');
  assert.strictEqual(v.total, 15000);
  assert.strictEqual(v.count, 1);
  assert.strictEqual(P.clientRanking(s, '2026-12-01', '2026-12-31')[0].name, 'Sin cliente');
  assert.strictEqual(X.registerCobro(s, { date: '2026-12-02', accountId: 'acc_efectivo', amount: '1' }).ok, false);
});
