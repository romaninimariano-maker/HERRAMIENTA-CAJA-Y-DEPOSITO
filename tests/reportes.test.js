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
