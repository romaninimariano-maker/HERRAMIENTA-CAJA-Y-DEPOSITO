const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const U = require('../src/logic/usuarios.js');

test('usuarios: el primero es dueño, hasta 8, sin repetir, dar de baja', () => {
  let s = C.emptyState('2026-12-01');
  let r = U.addUser(s, { name: 'Mariano' }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(r.user.role, 'dueno');
  r = U.addUser(s, { name: 'Carolina' }); s = r.state; assert.strictEqual(r.user.role, 'usuario');
  assert.strictEqual(U.addUser(s, { name: 'mariano ' }).ok, false);
  assert.strictEqual(U.findByName(s, 'CAROLINA').name, 'Carolina');
  for (let i = 3; i <= 8; i++) { r = U.addUser(s, { name: 'Persona ' + i }); assert.ok(r.ok, r.error); s = r.state; }
  assert.match(U.addUser(s, { name: 'Nueve' }).error, /máximo/);
  const mar = U.findByName(s, 'mariano'), car = U.findByName(s, 'carolina');
  assert.strictEqual(U.removeUser(s, mar.id, { byId: mar.id }).ok, false); // a sí mismo no
  assert.strictEqual(U.removeUser(s, mar.id, { byId: car.id }).ok, false); // queda al menos un dueño
  r = U.removeUser(s, car.id, { byId: mar.id }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(U.findByName(s, 'carolina'), null);
  assert.strictEqual(U.active(s).length, 7);
  // Volver a sumarla la reactiva (misma persona, misma firma).
  r = U.addUser(s, { name: 'Carolina' }); assert.ok(r.ok); assert.strictEqual(r.user.id, car.id);
});

test('firma: lo nuevo y lo cambiado queda con el usuario; lo que no cambió, no', () => {
  const prev = { remitos: [{ id: 'r1', total: 10, history: [{ what: 'Alta' }] }, { id: 'r2', total: 20 }], movements: [], log: [{ at: '1', what: 'x' }] };
  const next = { ...prev,
    remitos: [{ ...prev.remitos[0], status: 'anulado', annulment: { date: 'd', reason: 'Error' }, history: [...prev.remitos[0].history, { what: 'Anulado' }] }, prev.remitos[1]],
    movements: [{ id: 'm1', amount: 5 }],
    log: [...prev.log, { at: '2', what: 'Baja: Cobro' }] };
  const s = U.stamp(prev, next, 'Carolina', 'T');
  assert.strictEqual(s.remitos[0].updatedBy, 'Carolina');
  assert.strictEqual(s.remitos[0].annulment.by, 'Carolina');
  assert.strictEqual(s.remitos[0].history[0].by, undefined);
  assert.strictEqual(s.remitos[0].history[1].by, 'Carolina');
  assert.strictEqual(s.remitos[1], prev.remitos[1]);
  assert.strictEqual(s.movements[0].createdBy, 'Carolina');
  assert.strictEqual(s.log[0].by, undefined);
  assert.strictEqual(s.log[1].by, 'Carolina');
  // Sin usuario no firma nada.
  assert.strictEqual(U.stamp(prev, next, null), next);
});
