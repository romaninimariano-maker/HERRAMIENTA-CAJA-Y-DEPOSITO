const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const X = require('../src/logic/caja.js');
const RC = require('../src/logic/reclamos.js');

// Negocio inventado: Ana debe dos remitos (02/11 y 05/11), Lucía uno (06/11), Marta uno reciente (14/11).
function setup() {
  let s = C.emptyState('2026-11-01');
  s = { ...s, setupDone: true, business: { ...s.business, name: 'Tienda Prueba' }, openingDate: '2026-11-01', alerts: { ...s.alerts, overdueDays: 5, remindDays: 7 } };
  s = C.addAccount(s, { type: 'banco', name: 'Banco' }).state;
  for (const n of ['Ana Pérez', 'Lucía Gómez', 'Marta Ruiz']) s = K.addClient(s, { name: n }).state;
  const [ana, lu, ma] = s.clients.map(c => c.id);
  for (const [d, t, c] of [['2026-11-02', 30000, ana], ['2026-11-05', 50000, ana], ['2026-11-06', 40000, lu], ['2026-11-14', 10000, ma]]) s = R.createRemito(s, { date: d, clientId: c, total: t }).state;
  return { s, ana, lu, ma, banco: s.accounts[1].id };
}

test('reclamos: 10 mensajes, 5 amables y 5 firmes; firma con el nombre cargado o el usuario acomodado', () => {
  assert.equal(RC.MESSAGES.length, 10);
  assert.equal(RC.MESSAGES.filter(m => m.tone === 'amable').length, 5);
  assert.deepEqual(RC.MESSAGES.filter(m => m.tone === 'firme').map(m => m.id), [6, 7, 8, 9, 10]);
  assert.equal(RC.signerName({ name: 'NANO' }), 'Nano');
  assert.equal(RC.signerName({ name: 'NANO', signName: 'Marian' }), 'Marian');
});

test('reclamos: para avisar después de 5 días, texto con detalle, total, alias y firma', () => {
  const { s, ana, lu, ma } = setup();
  const l = RC.lists(s, '2026-11-16');
  assert.deepEqual(l.paraAvisar.map(x => x.clientId), [ana, lu]); // Marta debe hace 2 días: todavía no
  assert.equal(l.totalAvisar, 120000);
  assert.equal(l.seguimiento.length, 0);
  const txt = RC.noticeText(s, ana, '2026-11-16', { messageId: 2, signer: 'Marian', alias: 'tienda.prueba' });
  assert.ok(txt.startsWith('¡Hola Ana! Soy Marian, de *Tienda Prueba*. Seguro se te pasó'), txt);
  assert.ok(/Remito R 0001-00000001 del 02\/11 · falta \$ ?30\.000 · hace 14 días/.test(txt), txt);
  assert.ok(/\*Total: \$ ?80\.000\*/.test(txt));
  assert.ok(txt.includes('Alias: *tienda.prueba*'));
  assert.ok(txt.endsWith('Cualquier duda me decís. ¡Abrazo!'));
  // Con fecha límite: la que se elige, con el día de la semana.
  const t7 = RC.noticeText(s, ana, '2026-11-16', { messageId: 7, signer: 'Marian', deadline: '2026-11-20' });
  assert.ok(t7.includes('antes del *viernes 20/11*'), t7);
  assert.ok(RC.noticeText(s, ana, '2026-11-16', { messageId: 6, signer: 'Marian' }).includes('vencido hace 14 días'));
  // Sugiere firme después de 30 días.
  assert.equal(RC.lists(s, '2026-12-10').paraAvisar.find(x => x.clientId === ana).suggest, 'firme');
  assert.equal(l.paraAvisar[0].suggest, 'amable');
});

test('reclamos: seguimiento, volver a avisar, pago parcial sigue, pago total sale', () => {
  const { s: s0, ana, lu, banco } = setup();
  let r = RC.registerNotice(s0, { clientId: ana, date: '2026-11-16', by: 'NANO', messageId: 2, amount: 80000 });
  assert.ok(r.ok); let s = r.state;
  assert.equal(r.notice.tone, 'amable');
  assert.equal(RC.registerNotice(s, { clientId: ana, date: '2026-11-16', messageId: 99 }).ok, false);
  let l = RC.lists(s, '2026-11-18');
  assert.deepEqual(l.paraAvisar.map(x => x.clientId), [lu]);
  assert.equal(l.seguimiento.length, 1);
  assert.equal(l.seguimiento[0].canRemind, false); assert.equal(l.seguimiento[0].remindOn, '2026-11-23');
  assert.equal(RC.lists(s, '2026-11-23').seguimiento[0].canRemind, true);
  // Paga una parte: sigue en seguimiento.
  s = X.registerCobro(s, { date: '2026-11-20', clientId: ana, accountId: banco, amount: 30000 }).state;
  l = RC.lists(s, '2026-11-24');
  assert.equal(l.seguimiento[0].debt, 50000); assert.equal(l.seguimiento[0].paidSince, 30000);
  // Segundo aviso: sugiere firme.
  s = RC.registerNotice(s, { clientId: ana, date: '2026-11-24', by: 'NANO', messageId: 6, amount: 50000 }).state;
  l = RC.lists(s, '2026-11-25');
  assert.equal(l.seguimiento[0].count, 2); assert.equal(l.seguimiento[0].suggest, 'firme');
  // Paga todo: sale de los dos listados.
  s = X.registerCobro(s, { date: '2026-11-26', clientId: ana, accountId: banco, amount: 50000 }).state;
  l = RC.lists(s, '2026-11-27');
  assert.ok(!l.seguimiento.some(x => x.clientId === ana) && !l.paraAvisar.some(x => x.clientId === ana));
  // Si vuelve a deber, arranca de cero (los avisos viejos no cuentan).
  s = R.createRemito(s, { date: '2026-11-28', clientId: ana, total: 5000 }).state;
  l = RC.lists(s, '2026-12-10');
  assert.ok(l.paraAvisar.some(x => x.clientId === ana));
});

test('reclamos: anular por falta de pago solo los remitos sin pagos', () => {
  const { s: s0, ana, lu, banco } = setup();
  let s = X.registerCobro(s0, { date: '2026-11-10', clientId: ana, accountId: banco, amount: 10000 }).state; // pago parcial al primero
  const a = RC.annullable(s, ana);
  assert.equal(a.can.length, 1); assert.equal(a.partial.length, 1);
  const r = RC.annulForNonPayment(s, ana, { date: '2026-11-20', today: '2026-11-20' });
  assert.ok(r.ok, r.error); s = r.state;
  const an = s.remitos.find(x => x.id === a.can[0].id);
  assert.equal(an.status, 'anulado'); assert.equal(an.annulment.reason, 'Falta de pago');
  assert.equal(X.clientAccount(s, ana).debt, 20000); // queda el que tenía pago
  assert.equal(RC.annulForNonPayment(s, ana, { date: '2026-11-20' }).ok, false);
  // Lucía no tiene pagos: se anula todo y sale de los listados.
  s = RC.annulForNonPayment(s, lu, { date: '2026-11-20', today: '2026-11-20' }).state;
  assert.ok(!RC.lists(s, '2026-11-21').paraAvisar.some(x => x.clientId === lu));
});

test('reclamos: sin usuario que firme, habla el negocio', () => {
  const { s, ana } = setup();
  assert.ok(RC.noticeText(s, ana, '2026-11-16', { messageId: 4 }).startsWith('¡Hola Ana! Te escribimos de *Tienda Prueba*. Te recuerdo'));
});
