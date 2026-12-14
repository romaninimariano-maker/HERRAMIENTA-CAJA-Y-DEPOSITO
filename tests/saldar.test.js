// Regla: una cliente nunca debe y tiene saldo a favor a la vez. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');

function base() {
  let s = C.emptyState('2026-12-14'); s.setupDone = true;
  s = K.addClient(s, { name: 'Gómez, Rita', codes: ['001'] }, { force: true }).state;
  s = K.addClient(s, { name: 'Sosa, Elsa', codes: ['002'] }, { force: true }).state;
  return s;
}

test('si debe y tiene a favor, se descuenta solo, empezando por el remito más viejo', () => {
  let s = base();
  const [a] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: '100' }).state;
  s = R.createRemito(s, { date: '2026-12-05', clientId: a.id, total: '80' }).state;
  // Un pago anotado a un remito anulado deja saldo a favor mientras sigue debiendo.
  const third = R.createRemito(s, { date: '2026-12-06', clientId: a.id, total: '120' });
  s = third.state;
  s = X.registerCobro(s, { date: '2026-12-07', clientId: a.id, accountId: 'acc_efectivo', amount: '120', allocations: [{ remitoId: third.remito.id, amount: 120 }] }).state;
  s = { ...s, remitos: s.remitos.map(r => (r.id === third.remito.id ? { ...r, status: 'anulado' } : r)) };
  const before = X.clientAccount(s, a.id);
  assert.ok(before.debt > 0 && before.credit > 0);
  const r = X.settleCredits(s, '2026-12-14');
  assert.strictEqual(r.settled.length, 1);
  const after = X.clientAccount(r.state, a.id);
  assert.deepStrictEqual([after.debt, after.credit], [60, 0]);
  const first = r.state.remitos.find(x => x.date === '2026-12-01');
  assert.strictEqual(X.remitoBalance(r.state, first).due, 0);
});

test('si el saldo a favor es más grande que la deuda, queda solo a favor', () => {
  let s = base();
  const [a] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: '50' }).state;
  s = { ...s, movements: [...s.movements, { id: 'm1', type: 'credito', date: '2026-12-02', clientId: a.id, amount: 200 }] };
  const after = X.clientAccount(X.settleCredits(s, '2026-12-14').state, a.id);
  assert.deepStrictEqual([after.debt, after.credit], [0, 150]);
});

test('sin las dos cosas juntas no cambia nada, y repetir no hace nada', () => {
  let s = base();
  const [a, b] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: '50' }).state;
  s = { ...s, movements: [...s.movements, { id: 'm1', type: 'credito', date: '2026-12-02', clientId: b.id, amount: 30 }] };
  const r = X.settleCredits(s, '2026-12-14');
  assert.strictEqual(r.settled.length, 0);
  assert.strictEqual(r.state, s);
});
