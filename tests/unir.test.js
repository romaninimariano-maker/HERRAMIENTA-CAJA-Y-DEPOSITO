// Unir clientes repetidas: pasan remitos, cobros y envíos. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');

function base() {
  let s = C.emptyState('2026-12-14'); s.setupDone = true;
  s = K.addClient(s, { name: 'Pérez, Ana', codes: ['001'] }, { force: true }).state;
  s = K.addClient(s, { name: 'PEREZ, ANITA', codes: ['002'] }, { force: true }).state;
  return s;
}

test('al reasignar una cliente pasan también los cobros y los envíos', () => {
  let s = base();
  const [a, b] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: '100' }).state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: b.id, accountId: 'acc_efectivo', amount: '100' }).state;
  s = { ...s, shipments: [{ id: 'e1', clientId: b.id, remitoIds: [], status: 'armando' }] };
  s = R.reassignClient(s, b.id, a.id);
  assert.ok(s.movements.every(m => m.clientId === a.id));
  assert.strictEqual(s.shipments[0].clientId, a.id);
});

test('unir pares: queda la que tiene más movimiento, con sus remitos, cobros y los dos códigos', () => {
  let s = base();
  const [a, b] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: b.id, total: '100' }).state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: a.id, accountId: 'acc_efectivo', amount: '100' }).state;
  s = R.createRemito(s, { date: '2026-12-03', clientId: b.id, total: '50' }).state;
  const r = R.mergePairs(s, [[a.id, b.id], ['no-existe', a.id]]);
  assert.strictEqual(r.merged, 1);
  const st = r.state;
  assert.strictEqual(st.clients.length, 1);
  const c = st.clients[0];
  assert.strictEqual(c.id, b.id);
  assert.deepStrictEqual(c.codes.sort(), ['001', '002']);
  assert.ok(st.remitos.every(x => x.clientId === b.id));
  assert.ok(st.movements.every(m => m.clientId === b.id));
  // El cobro que había quedado a favor (la otra ficha no tenía remitos) sigue a favor de la que quedó.
  assert.deepStrictEqual(X.clientAccount(st, b.id), { purchased: 150, debt: 150, credit: 100 });
});

test('arreglo: lo que quedó suelto de una unión vieja pasa a la que quedó', () => {
  let s = base();
  const [a, b] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: '100' }).state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: b.id, accountId: 'acc_efectivo', amount: '40' }).state;
  // Unión como la hacían las versiones anteriores: solo remitos.
  s = K.mergeClients(s, a.id, b.id).state;
  s = { ...s, remitos: s.remitos.map(r => r.clientId === b.id ? { ...r, clientId: a.id } : r) };
  assert.strictEqual(s.movements[0].clientId, b.id);
  const r = R.repairMerged(s);
  assert.strictEqual(r.moved, 1);
  assert.strictEqual(r.state.movements[0].clientId, a.id);
  assert.strictEqual(X.clientAccount(r.state, a.id).credit, 40);
  assert.strictEqual(R.repairMerged(r.state).moved, 0);
});
