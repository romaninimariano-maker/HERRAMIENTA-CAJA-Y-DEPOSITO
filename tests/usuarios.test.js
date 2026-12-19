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

test('permisos por área: no ve, ve, modifica y Configuración solo con todo', () => {
  let s = C.emptyState('2026-12-01');
  let r = U.addUser(s, { name: 'Mariano', today: '2026-12-17' }); s = r.state; const dueno = r.user;
  assert.equal(dueno.role, 'dueno'); assert.equal(dueno.perms, undefined);
  r = U.addUser(s, { name: 'carolina', today: '2026-12-17', perms: { stock: 'mod', reportes: 'ver', caja: 'ver', config: true } }); s = r.state; const caro = r.user;
  const p = U.permsOf(s, caro.id);
  assert.equal(p.stock, 'mod'); assert.equal(p.reportes, 'ver'); assert.equal(p.caja, 'ver'); assert.equal(p.remitos, 'no');
  assert.equal(p.config, false, 'Configuración solo si tiene todo en Modifica');
  assert.ok(U.can(p, 'stock', 'mod')); assert.ok(U.can(p, 'caja', 'ver')); assert.ok(!U.can(p, 'caja', 'mod')); assert.ok(!U.can(p, 'remitos'));
  assert.ok(U.can(p, null)); assert.ok(!U.can(p, 'config'));
  assert.equal(U.routeArea('trabajos'), 'stock'); assert.equal(U.routeArea('tablero'), 'reportes'); assert.equal(U.routeArea('inicio'), null);
  // El dueño tiene todo.
  const pd = U.permsOf(s, dueno.id); assert.ok(U.can(pd, 'config')); assert.ok(U.can(pd, 'remitos', 'mod'));
  // Con todo en Modifica puede tener Configuración.
  const todo = U.full();
  r = U.setPerms(s, caro.id, todo, { byId: dueno.id }); assert.ok(r.ok); s = r.state;
  assert.ok(U.canManage(s, caro.id));
  // No se puede tocar al dueño ni a uno mismo.
  assert.ok(!U.setPerms(s, dueno.id, U.blank(), { byId: caro.id }).ok);
  assert.ok(!U.setPerms(s, caro.id, U.blank(), { byId: caro.id }).ok);
  // Usuarios de antes (sin permisos): todo menos Configuración.
  s = { ...s, users: s.users.map(u => u.id === caro.id ? { ...u, perms: undefined } : u) };
  const pv = U.permsOf(s, caro.id); assert.equal(pv.caja, 'mod'); assert.equal(pv.config, false);
  // Usuario nuevo sin elegir nada: no ve nada.
  r = U.addUser(s, { name: 'pedro' }); assert.ok(Object.values(U.permsOf(r.state, r.user.id)).every(v => v === 'no' || v === false));
});

test('reportes por área: cada uno ve los de sus áreas; General solo con todo habilitado', () => {
  let s = C.emptyState('2026-12-01');
  let r = U.addUser(s, { name: 'Mariano', today: '2026-12-17' }); s = r.state; const dueno = r.user;
  r = U.addUser(s, { name: 'carolina', today: '2026-12-17', perms: { stock: 'mod', reportes: 'ver', caja: 'ver' } }); s = r.state; const caro = r.user;
  assert.deepEqual(U.reportAreas(s, U.permsOf(s, dueno.id)), ['general', 'caja', 'ventas', 'stock', 'logistica', 'proveedores']);
  assert.deepEqual(U.reportAreas(s, U.permsOf(s, caro.id)), ['caja', 'stock']);
  assert.deepEqual(U.reportAreas(s, null), ['general', 'caja', 'ventas', 'stock', 'logistica', 'proveedores']);
  // Ventas con solo Clientes; Depósito y Logística con solo Logística.
  r = U.addUser(s, { name: 'luz', today: '2026-12-17', perms: { clientes: 'ver', logistica: 'mod', reportes: 'ver' } }); s = r.state;
  assert.deepEqual(U.reportAreas(s, U.permsOf(s, r.user.id)), ['ventas', 'logistica']);
  // Todas las áreas en «Ve» alcanza para General.
  const todoVer = U.blank(); for (const a of U.AREAS) todoVer[a.id] = 'ver';
  r = U.addUser(s, { name: 'ana', today: '2026-12-17', perms: todoVer }); s = r.state;
  assert.ok(U.reportAreas(s, U.permsOf(s, r.user.id)).includes('general'));
  // Sin Stock ni Depósito contratados, esas áreas no aparecen.
  s = C.setPlan(s, 'caja').state;
  assert.deepEqual(U.reportAreas(s, U.permsOf(s, dueno.id)), ['general', 'caja', 'ventas', 'proveedores']);
  // Control: cada parte va a un área y «Cargado con fecha vieja» queda solo en General.
  const keys = U.REPORT_AREAS.flatMap(a => a.control || []);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!keys.includes('tarde'));
});

test('firma de los mensajes: se guarda, se limpia y vuelve al usuario', () => {
  let s = C.emptyState('2026-12-01');
  let r = U.addUser(s, { name: 'NANO', today: '2026-12-17' }); s = r.state; const id = r.user.id;
  r = U.setSignName(s, id, '  Marian '); assert.ok(r.ok); s = r.state;
  assert.equal(U.byId(s, id).signName, 'Marian');
  s = U.setSignName(s, id, '').state; assert.equal(U.byId(s, id).signName, null);
  assert.equal(U.setSignName(s, 'nadie', 'x').ok, false);
  assert.equal(C.setAlert(C.emptyState('2026-12-01'), 'remindDays', 10).state.alerts.remindDays, 10);
});

test('tiempo para pedir de nuevo la clave: celu y compu por separado, 15 por defecto', () => {
  let s = C.emptyState('2026-12-01');
  assert.equal(U.lockMinutes(s, 'celu'), 15);
  assert.equal(U.lockMinutes(s, 'compu'), 15);
  s = U.setLockMinutes(s, 'compu', 60).state;
  assert.equal(U.lockMinutes(s, 'compu'), 60);
  assert.equal(U.lockMinutes(s, 'celu'), 15);
  s = U.setLockMinutes(s, 'celu', 5).state;
  assert.equal(U.lockMinutes(s, 'celu'), 5);
  assert.equal(U.setLockMinutes(s, 'tablet', 5).ok, false);
  assert.equal(U.setLockMinutes(s, 'celu', 0).ok, false);
  assert.equal(U.setLockMinutes(s, 'celu', 999).ok, false);
});

test('aparatos: aprobación con tiempo (días, semanas, meses o siempre)', () => {
  const now = new Date(2026, 11, 19, 10, 30);
  const d = U.plazo('dias', '25', now);
  assert.equal(d.ok, true); assert.equal(U.venceTxt(d.until), 'Vence el 13/01/2027 a las 10:30');
  assert.equal(U.plazo('dias', '31', now).ok, true);
  assert.equal(U.plazo('dias', '32', now).error, 'Para más de 31 días elegí Semanas o Meses.');
  assert.equal(U.venceTxt(U.plazo('semanas', '3', now).until), 'Vence el 09/01/2027 a las 10:30');
  assert.equal(U.plazo('semanas', '4', now).error, 'Para más de 3 semanas elegí Meses.');
  assert.equal(U.venceTxt(U.plazo('meses', '12', now).until), 'Vence el 19/12/2027 a las 10:30');
  assert.equal(U.plazo('meses', '13', now).ok, false);
  assert.equal(U.venceTxt(U.plazo('meses', '1', new Date(2027, 0, 31, 9, 0)).until), 'Vence el 28/02/2027 a las 09:00');
  assert.equal(U.plazo('dias', '', now).ok, false);
  assert.equal(U.plazo('dias', '0', now).ok, false);
  assert.equal(U.plazo('dias', '2,5', now).ok, false);
  assert.equal(U.plazo('nada', '2', now).ok, false);
  const s = U.plazo('siempre', null, now);
  assert.equal(s.ok, true); assert.equal(s.until, null); assert.equal(U.venceTxt(null), 'Sin vencimiento');
  assert.equal(U.plazo('dias', '1', now).text, '1 día');
  assert.equal(U.plazo('meses', '2', now).text, '2 meses');
  assert.equal(U.vencePronto(new Date(2026, 11, 21), now), true);
  assert.equal(U.vencePronto(new Date(2026, 11, 25), now), false);
  assert.equal(U.vencePronto(null, now), false);
});
