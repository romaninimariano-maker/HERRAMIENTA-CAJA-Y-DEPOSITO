const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const S = require('../src/logic/stock.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');
const T = require('../src/logic/trabajos.js');
const CP = require('../src/logic/compras.js');

function setup() {
  let s = C.emptyState('2026-12-01');
  s = K.addClient(s, { name: 'Ana Inventada', phone: '11 5555 0000' }).state;
  const v = S.addArticle(s, { type: 'material', name: 'Válvula de calefón', cost: 15000, markup: 60, initialQty: 4 }); s = v.state;
  return { s, v: v.article };
}

test('orden de trabajo: presupuesto → en curso descuenta materiales → terminado genera el remito', () => {
  let { s, v } = setup();
  let r = T.createOrder(s, { clientId: s.clients[0].id, equipment: 'Calefón', problem: 'No enciende' });
  assert.ok(r.ok); const id = r.order.id; s = r.state;
  assert.strictEqual(r.order.number, 'OT-0001');
  s = T.setLabor(s, id, [{ desc: 'Mano de obra', amount: '30.000' }]).state;
  s = T.addPart(s, id, { articleId: v.id, qty: 1 }).state;
  let o = s.workOrders[0];
  assert.deepStrictEqual(T.totals(o), { labor: 30000, partsPrice: 24000, partsCost: 15000, total: 54000, gain: 39000, gainParts: 9000 });
  assert.strictEqual(S.stockOf(s, v.id), 4);
  assert.ok(T.budgetText(s, o).includes('Total: $ 54.000'));
  s = T.advance(s, id).state; // aprobado
  s = T.advance(s, id, { date: '2026-12-02' }).state; // en curso
  assert.strictEqual(S.stockOf(s, v.id), 3);
  s = T.addPart(s, id, { articleId: v.id, qty: 1 }).state; // usó otra
  assert.strictEqual(S.stockOf(s, v.id), 2);
  r = T.advance(s, id, { date: '2026-12-03' });
  assert.ok(r.ok, r.error); s = r.state;
  const rem = s.remitos[0];
  assert.strictEqual(rem.total, 78000);
  assert.strictEqual(X.clientAccount(s, s.clients[0].id).debt, 78000);
  // El remito de la orden no vuelve a descontar stock
  assert.strictEqual(S.stockOf(S.applyRemito(s, rem), v.id), 2);
  assert.strictEqual(T.advance(s, id).ok, false);
});

test('anular una orden en curso devuelve los materiales; quitar un material usado también', () => {
  let { s, v } = setup();
  const id = (s = T.createOrder(s, { clientId: s.clients[0].id, problem: 'Pérdida de gas' }).state).workOrders[0].id;
  s = T.advance(T.advance(s, id).state, id).state;
  s = T.addPart(s, id, { articleId: v.id, qty: 2 }).state;
  assert.strictEqual(S.stockOf(s, v.id), 2);
  s = T.removePart(s, id, 0).state;
  assert.strictEqual(S.stockOf(s, v.id), 4);
  s = T.addPart(s, id, { articleId: v.id, qty: 1 }).state;
  s = T.annulOrder(s, id).state;
  assert.strictEqual(S.stockOf(s, v.id), 4);
  assert.strictEqual(T.advance(s, id).ok, false);
});

test('insumo chico: se da por usado al recibir la compra', () => {
  let { s } = setup();
  s = C.setOpening(s, 'acc_efectivo', 100000).state;
  const t = S.addArticle(s, { type: 'material', name: 'Teflón', cost: 500, consumable: true }); s = t.state;
  const p = CP.createPurchase(s, { date: '2026-12-02', pay: 'contado', accountId: 'acc_efectivo', lines: [{ articleId: t.article.id, qty: 10, cost: 500 }] });
  s = CP.receivePurchase(p.state, p.purchase.id, { date: '2026-12-02' }).state;
  assert.strictEqual(S.stockOf(s, t.article.id), 0);
  assert.strictEqual(S.articleMoves(s, t.article.id).length, 2);
});
