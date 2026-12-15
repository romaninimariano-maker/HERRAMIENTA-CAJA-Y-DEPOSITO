// Rubro obligatorio en la compra de mercadería que se carga desde Caja. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const S = require('../src/logic/stock.js');
const X = require('../src/logic/caja.js');

function base() {
  let s = C.emptyState('2026-12-14'); s.setupDone = true;
  s = S.addRubro(s, 'Ropa').state;
  s = S.addRubro(s, 'Accesorios').state;
  return s;
}

test('desde Caja, la compra de mercadería pide el rubro y lo guarda', () => {
  let s = base();
  const acc = s.accounts[0].id;
  const [ropa, acc2] = s.rubros;
  const sin = X.registerEgreso(s, { date: '2026-12-10', family: 'compra', detail: 'Proveedor Uno', accountId: acc, amount: '1000', requireRubro: true });
  assert.strictEqual(sin.ok, false);
  assert.strictEqual(sin.error, 'Elegí el rubro.');
  let r = X.registerEgreso(s, { date: '2026-12-10', family: 'compra', detail: 'Proveedor Uno', accountId: acc, amount: '1000', rubroId: ropa.id, requireRubro: true });
  assert.ok(r.ok); s = r.state;
  assert.strictEqual(r.movement.rubroId, ropa.id);
  s = X.registerEgreso(s, { date: '2026-12-11', family: 'compra', detail: 'Proveedor Dos', accountId: acc, amount: '500', rubroId: acc2.id, requireRubro: true }).state;
  s = X.registerEgreso(s, { date: '2026-12-12', family: 'compra', detail: 'Proveedor Uno', accountId: acc, amount: '250', rubroId: ropa.id, requireRubro: true }).state;
  const sum = X.periodSummary(s, '2026-12-01', '2026-12-31');
  assert.deepStrictEqual(sum.byRubro, { Ropa: 1250, Accesorios: 500 });
  assert.strictEqual(sum.byFamily.compra, 1750);
});

test('otros gastos y compras cargadas por otro camino no piden rubro', () => {
  const s = base();
  const acc = s.accounts[0].id;
  assert.ok(X.registerEgreso(s, { date: '2026-12-10', family: 'variables', detail: 'Taxi', accountId: acc, amount: '100', requireRubro: true }).ok);
  const r = X.registerEgreso(s, { date: '2026-12-10', family: 'compra', detail: 'Proveedor Uno', accountId: acc, amount: '100' });
  assert.ok(r.ok);
  assert.strictEqual(r.movement.rubroId, undefined);
  assert.deepStrictEqual(X.periodSummary(r.state, '2026-12-01', '2026-12-31').byRubro, { 'Sin rubro': 100 });
});
