const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const X = require('../src/logic/caja.js');
const W = require('../src/logic/sueldos.js');

function base() {
  let s = C.emptyState('2026-10-01');
  s = { ...s, people: [{ id: 'e1', name: 'Damián' }], partners: [{ id: 's1', name: 'Yo', participacion: 100 }] };
  s = C.setOpening(s, 'acc_efectivo', 0).state;
  return s;
}

test('sueldos: precargado con historia por mes, adelantos descontados y lo que falta', () => {
  let s = base();
  s = W.setSalary(s, 'e1', { amount: '500.000', from: '2026-10' }).state;
  s = W.setSalary(s, 'e1', { amount: '600.000', from: '2026-12' }).state; // aumento: no toca octubre ni noviembre
  s = W.setSalary(s, 's1', { amount: '800.000', from: '2026-11' }).state;
  const e = W.payee(s, 'e1');
  assert.deepStrictEqual([W.salaryFor(e, '2026-09'), W.salaryFor(e, '2026-11'), W.salaryFor(e, '2027-01')], [null, 500000, 600000]);
  s = W.registerPayment(s, { date: '2026-12-10', payeeId: 'e1', kind: 'adelanto', accountId: 'acc_efectivo', amount: '100.000' }).state;
  let st = W.monthStatus(s, '2026-12');
  const d = st.find(x => x.id === 'e1');
  assert.deepStrictEqual([d.salary, d.advances, d.due], [600000, 100000, 500000]);
  s = W.registerPayment(s, { date: '2026-12-30', payeeId: 'e1', kind: 'sueldo', month: '2026-12', accountId: 'acc_efectivo', amount: '500.000' }).state;
  st = W.monthStatus(s, '2026-12');
  assert.strictEqual(st.find(x => x.id === 'e1').pending, false);
  assert.strictEqual(st.find(x => x.id === 's1').due, 800000);
  // El pago del socio queda como sueldo (gasto), con su socio
  s = W.registerPayment(s, { date: '2027-01-05', payeeId: 's1', kind: 'sueldo', month: W.suggestedMonth(s, 's1', '2027-01-05'), accountId: 'acc_efectivo', amount: '800.000' }).state;
  const mv = s.movements[s.movements.length - 1];
  assert.deepStrictEqual([mv.family, mv.partnerId, mv.salaryMonth, mv.detail], ['sueldos', 's1', '2026-12', 'Sueldo Yo · diciembre 2026']);
  assert.strictEqual(W.monthStatus(s, '2026-12').some(x => x.pending), false);
});

test('sueldos: sin sueldo cargado no aparece como pendiente; validaciones', () => {
  let s = base();
  assert.strictEqual(W.monthStatus(s, '2026-12').length, 0);
  assert.strictEqual(W.setSalary(s, 'e1', { amount: '1', from: '' }).ok, false);
  assert.strictEqual(W.registerPayment(s, { date: '2026-12-01', payeeId: 'x', kind: 'sueldo', accountId: 'acc_efectivo', amount: '1' }).ok, false);
});
