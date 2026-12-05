const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const X = require('../src/logic/caja.js');
const PV = require('../src/logic/proveedores.js');
const S = require('../src/logic/stock.js');
const CP = require('../src/logic/compras.js');

function setup() {
  let s = C.setOpening(C.emptyState('2026-12-01'), 'acc_efectivo', 1000000).state;
  const p = PV.addSupplier(s, { name: 'Textil Inventada', termDays: 30 }); s = p.state;
  const a = S.addArticle(s, { name: 'Remera', cost: 10000, markup: 80, initialQty: 2 }); s = a.state;
  const b = S.addArticle(s, { name: 'Buzo', cost: 20000, priceMode: 'precio', price: 35000 }); s = b.state;
  return { s, sp: p.supplier, a: a.article, b: b.article };
}

test('compra pagada en el momento: sale de la caja; el stock suma recién al recibir', () => {
  let { s, sp, a, b } = setup();
  const r = CP.createPurchase(s, { date: '2026-12-02', supplierId: sp.id, docNumber: 'A-0001-123', pay: 'contado', accountId: 'acc_efectivo', lines: [{ articleId: a.id, qty: 10, cost: '10.000' }, { articleId: b.id, qty: '5', cost: 20000 }] });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.purchase.total, 200000);
  assert.strictEqual(r.purchase.number, 'CP-0001');
  s = r.state;
  assert.strictEqual(X.balances(s).total, 800000);
  assert.strictEqual(S.stockOf(s, a.id), 2);
  assert.strictEqual(CP.pending(s).length, 1);
  const rc = CP.receivePurchase(s, r.purchase.id, { date: '2026-12-03', received: { [b.id]: 4 } });
  assert.ok(rc.ok, rc.error);
  assert.strictEqual(rc.purchase.status, 'con_diferencia');
  s = rc.state;
  assert.strictEqual(S.stockOf(s, a.id), 12);
  assert.strictEqual(S.stockOf(s, b.id), 4);
  assert.strictEqual(rc.costChanges.length, 0);
  assert.strictEqual(CP.annulPurchase(s, r.purchase.id).ok, false);
  assert.strictEqual(PV.supplierAccount(s, sp.id).paid, 200000);
});

test('compra a cuenta: queda como factura del proveedor; anular la saca', () => {
  let { s, sp, a } = setup();
  const r = CP.createPurchase(s, { date: '2026-12-02', supplierId: sp.id, pay: 'cuenta', lines: [{ articleId: a.id, qty: 3, cost: 10000 }], iva: '6.300' });
  assert.ok(r.ok, r.error);
  s = r.state;
  assert.strictEqual(s.suppliers[0].ctaCte, true);
  assert.strictEqual(PV.supplierAccount(s, sp.id).debt, 36300);
  assert.strictEqual(X.balances(s).total, 1000000);
  s = CP.annulPurchase(s, r.purchase.id).state;
  assert.strictEqual(PV.supplierAccount(s, sp.id).debt, 0);
  assert.strictEqual(s.purchases[0].status, 'anulada');
  assert.strictEqual(CP.createPurchase(s, { date: '2026-12-02', pay: 'cuenta', lines: [{ articleId: a.id, qty: 1, cost: 1 }] }).ok, false);
  assert.strictEqual(CP.createPurchase(s, { date: '2026-12-02', pay: 'contado', accountId: 'acc_efectivo', lines: [] }).ok, false);
});

test('costo cambiado: avisa y actualiza manteniendo el recargo', () => {
  let { s, a, b } = setup();
  const r = CP.createPurchase(s, { date: '2026-12-02', pay: 'contado', accountId: 'acc_efectivo', lines: [{ articleId: a.id, qty: 1, cost: 12000 }, { articleId: b.id, qty: 1, cost: 25000 }] });
  const rc = CP.receivePurchase(r.state, r.purchase.id, { date: '2026-12-02' });
  assert.strictEqual(rc.costChanges.length, 2);
  const ca = rc.costChanges.find(x => x.article.id === a.id);
  assert.deepStrictEqual([ca.oldCost, ca.newCost, ca.newPrice], [10000, 12000, 21600]);
  s = CP.applyCostUpdate(rc.state, a.id, 12000).state;
  assert.strictEqual(s.articles.find(x => x.id === a.id).price, 21600);
  s = CP.applyCostUpdate(s, b.id, 25000).state;
  assert.strictEqual(s.articles.find(x => x.id === b.id).price, 43750);
  s = CP.applyCostUpdate(s, b.id, 26000, { keepMarkup: false }).state;
  assert.strictEqual(s.articles.find(x => x.id === b.id).price, 43750);
  assert.strictEqual(s.articles.find(x => x.id === b.id).cost, 26000);
});
