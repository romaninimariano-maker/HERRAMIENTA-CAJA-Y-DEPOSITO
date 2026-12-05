const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const P = require('../src/logic/reportes.js');

function setup() {
  let s = C.emptyState('2026-11-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  s = K.addClient(s, { name: 'Ana' }).state;
  s = K.addClient(s, { name: 'Bea' }).state;
  const [a, b] = s.clients.map(c => c.id);
  // Ana compra 10.000 por semana durante 4 semanas; Bea compra una vez
  for (const d of ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']) s = R.createRemito(s, { date: d, clientId: a, units: 1, total: 10000 }).state;
  s = R.createRemito(s, { date: '2026-11-20', clientId: b, units: 3, total: 30000 }).state;
  return { s, a, b };
}

test('ventas del período y comparación con el anterior', () => {
  const { s } = setup();
  const v = P.sales(s, '2026-11-16', '2026-11-29');
  assert.equal(v.total, 50000);
  assert.equal(v.count, 3);
  assert.equal(v.clients, 2);
  assert.equal(v.prev, 20000);
  assert.equal(v.change, 150);
});

test('ranking de clientes con participación', () => {
  const { s } = setup();
  const r = P.clientRanking(s, '2026-11-01', '2026-11-30');
  assert.deepEqual(r.map(x => [x.name, x.total, x.count]), [['Ana', 40000, 4], ['Bea', 30000, 1]]);
  assert.equal(Math.round(r[0].share * 100), 57);
});

test('aviso de compra fuera de lo habitual: medido o con límite', () => {
  let { s, a, b } = setup();
  assert.deepEqual(P.unusualPurchases(s, '2026-11-29'), [], 'lo habitual de Ana');
  s = R.createRemito(s, { date: '2026-11-27', clientId: a, total: 25000 }).state;
  const al = P.unusualPurchases(s, '2026-11-29');
  assert.equal(al.length, 1);
  assert.equal(al[0].reason, 'habitual');
  assert.equal(al[0].week, 35000, 'últimos 7 días: 10.000 + 25.000');
  assert.equal(al[0].usual, 10000);
  // Bea no tiene 2 semanas de historia: sin aviso medido; con límite, sí
  s = R.createRemito(s, { date: '2026-11-28', clientId: b, total: 90000 }).state;
  assert.ok(!P.unusualPurchases(s, '2026-11-29').some(x => x.clientId === b));
  s = P.setAlertLimit(s, b, '50.000').state;
  assert.equal(P.unusualPurchases(s, '2026-11-29').find(x => x.clientId === b).reason, 'limite');
});

test('rentabilidad bruta: usa el costo del día de la venta, agrupa y separa lo no medido', () => {
  const C = require('../src/logic/core.js');
  const K = require('../src/logic/clients.js');
  const R = require('../src/logic/remitos.js');
  const S = require('../src/logic/stock.js');
  const P = require('../src/logic/reportes.js');
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  const rb = S.addRubro(s, 'Remeras'); s = rb.state;
  const a = S.addArticle(s, { name: 'Remera', rubroId: rb.rubro.id, cost: 10000, markup: 80, initialQty: 10 }); s = a.state;
  const b = S.addArticle(s, { name: 'Buzo', priceMode: 'precio', price: 30000, initialQty: 5 }); s = b.state; // sin costo
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  let r = R.createRemito(s, { date: '2026-12-02', clientId: s.clients[0].id, lines: [S.lineFromArticle(s.articles[0], 2), S.lineFromArticle(s.articles[1], 1)] }); s = S.applyRemito(r.state, r.remito);
  // El costo cambia después: la venta vieja no cambia
  s = S.updateArticle(s, a.article.id, { cost: 12000 }).state;
  r = R.createRemito(s, { date: '2026-12-03', clientId: s.clients[0].id, total: '5.000' }); s = r.state; // sin detalle
  const g = P.grossProfit(s, '2026-12-01', '2026-12-31');
  assert.deepStrictEqual([g.revenue, g.cost, g.gain, g.margin], [36000, 20000, 16000, 44.4]);
  assert.strictEqual(g.unmeasured, 35000);
  assert.strictEqual(g.coverage, 51);
  assert.strictEqual(g.byRubro[0].name, 'Remeras');
  assert.strictEqual(g.bySupplier[0].name, 'Sin proveedor');
  const still = P.stillArticles(s, '2026-12-03', '2026-12-31', S.stockMap(s));
  assert.strictEqual(still.length, 2);
});

test('rentabilidad bruta: la mano de obra de una orden cuenta como ganancia completa', () => {
  const C = require('../src/logic/core.js');
  const K = require('../src/logic/clients.js');
  const S = require('../src/logic/stock.js');
  const TR = require('../src/logic/trabajos.js');
  const P = require('../src/logic/reportes.js');
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  s = S.addArticle(s, { name: 'Válvula', type: 'material', cost: 4000, priceMode: 'precio', price: 6000, initialQty: 3 }).state;
  s = K.addClient(s, { name: 'Beto Inventado' }).state;
  let o = TR.createOrder(s, { clientId: s.clients[0].id, date: '2026-12-02', equipment: 'Calefón' }); s = o.state;
  s = TR.setLabor(s, o.order.id, [{ desc: 'Cambio de válvula', amount: '20.000' }]).state;
  s = TR.addPart(s, o.order.id, { articleId: s.articles[0].id, qty: 1 }).state;
  for (let i = 0; i < 3; i++) s = TR.advance(s, o.order.id, { date: '2026-12-03' }).state;
  const g = P.grossProfit(s, '2026-12-01', '2026-12-31');
  assert.deepStrictEqual([g.revenue, g.cost, g.gain, g.labor, g.unmeasured, g.coverage], [26000, 4000, 22000, 20000, 0, 100]);
});
