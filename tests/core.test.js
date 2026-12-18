const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');

test('parseMoney entiende cómo se escriben los importes en Argentina', () => {
  assert.equal(C.parseMoney('1.234,50'), 1234.5);
  assert.equal(C.parseMoney('150.000'), 150000);
  assert.equal(C.parseMoney('1.234.567'), 1234567);
  assert.equal(C.parseMoney('150000'), 150000);
  assert.equal(C.parseMoney('$ 60.000'), 60000);
  assert.equal(C.parseMoney('60 mil'), 60000);
  assert.equal(C.parseMoney('60k'), 60000);
  assert.equal(C.parseMoney('2,5 millones'), 2500000);
  assert.equal(C.parseMoney('12,5'), 12.5);
  assert.equal(C.parseMoney('12.50'), 12.5);
  assert.equal(C.parseMoney('1,234.50'), 1234.5);
  assert.equal(C.parseMoney('-500'), -500);
  assert.equal(C.parseMoney(''), null);
  assert.equal(C.parseMoney('hola'), null);
  assert.equal(C.parseMoney(42), 42);
});

test('formatMoney muestra pesos con punto de miles y coma decimal', () => {
  assert.equal(C.formatMoney(150000), '$ 150.000');
  assert.equal(C.formatMoney(1234.5), '$ 1.234,50');
  assert.equal(C.formatMoney(-500), '−$ 500');
  assert.equal(C.formatMoney(0), '$ 0');
  assert.equal(C.formatMoney(null), '—');
});

test('IVA: el monotributista no discrimina, el responsable inscripto sí', () => {
  assert.deepEqual(C.splitIva(12100, 'monotributo'), { total: 12100, neto: 12100, iva: 0 });
  assert.deepEqual(C.splitIva(12100, 'ri'), { total: 12100, neto: 10000, iva: 2100 });
  assert.deepEqual(C.splitIva(10000, 'sociedad'), { total: 10000, neto: 8264.46, iva: 1735.54 });
  assert.equal(C.usesIva('nose'), false);
});

test('lenguaje sencillo o técnico', () => {
  assert.equal(C.term('receivables', 'sencillo'), 'Plata que te deben');
  assert.equal(C.term('receivables', 'tecnico'), 'Cuentas por cobrar');
  assert.equal(C.term('receivables', null), 'Plata que te deben');
});

test('Efectivo viene fija y no se puede borrar ni renombrar', () => {
  const s = C.emptyState('2026-12-01');
  assert.equal(s.accounts.length, 1);
  assert.equal(s.accounts[0].name, 'Efectivo');
  assert.equal(C.removeAccount(s, 'acc_efectivo').ok, false);
  assert.equal(C.renameAccount(s, 'acc_efectivo', 'Caja').ok, false);
});

test('agregar cuentas con cualquier nombre, sin repetir', () => {
  let s = C.emptyState('2026-12-01');
  let r = C.addAccount(s, { type: 'banco', name: '  Banco  Galicia ' });
  assert.ok(r.ok); s = r.state;
  assert.equal(s.accounts[1].name, 'Banco Galicia');
  assert.equal(C.addAccount(s, { type: 'billetera', name: 'banco galicia' }).ok, false);
  assert.equal(C.addAccount(s, { type: 'banco', name: '' }).ok, false);
  assert.equal(C.addAccount(s, { type: 'efectivo', name: 'Otra caja' }).ok, false);
  r = C.addAccount(s, { type: 'billetera', name: 'Mercado Pago' }); s = r.state;
  r = C.renameAccount(s, s.accounts[2].id, 'MP Nano'); assert.ok(r.ok); s = r.state;
  assert.equal(s.accounts[2].name, 'MP Nano');
  r = C.removeAccount(s, s.accounts[1].id); assert.ok(r.ok);
  assert.equal(r.state.accounts.length, 2);
});

test('saldos iniciales y total', () => {
  let s = C.emptyState('2026-12-01');
  s = C.addAccount(s, { type: 'banco', name: 'Banco' }).state;
  s = C.setOpening(s, 'acc_efectivo', '454.900').state;
  s = C.setOpening(s, s.accounts[1].id, '2,5 millones').state;
  assert.equal(C.totalOpening(s), 2954900);
  assert.equal(C.setOpening(s, 'acc_efectivo', 'abc').ok, false);
  s = C.setOpening(s, 'acc_efectivo', '').state;
  assert.equal(s.accounts[0].opening, null);
});

test('listas sin repetidos y con tildar/destildar', () => {
  let r = C.addToList([], 'Lalo'); assert.ok(r.ok);
  assert.equal(C.addToList(r.list, 'LALO').ok, false);
  let l = C.toggleInList([], 'Moto');
  assert.equal(l.length, 1);
  l = C.toggleInList(l, 'moto');
  assert.equal(l.length, 0);
});

test('numeración de remitos', () => {
  let s = C.emptyState('2026-12-01');
  const r = C.setNumbering(s, { prefix: '1', next: '2825' });
  assert.ok(r.ok);
  assert.deepEqual(r.state.remitoNumbering, { prefix: '0001', next: 2825 });
  assert.equal(C.formatRemitoNumber('0001', 2825), 'R 0001-00002825');
  assert.equal(C.setNumbering(s, { prefix: '1', next: '0' }).ok, false);
});

test('alertas configurables', () => {
  const s = C.emptyState('2026-12-01');
  assert.equal(C.setAlert(s, 'overdueDays', '20').state.alerts.overdueDays, 20);
  assert.equal(C.setAlert(s, 'overdueDays', '0').ok, false);
  assert.equal(C.setAlert(s, 'otra', '5').ok, false);
});

test('pasos: envíos siempre presente; obligatorios antes de terminar', () => {
  let s = C.emptyState('2026-12-01');
  assert.ok(C.stepsFor(s).some(x => x.id === 'envios'));
  s = { ...s, business: { ...s.business, ships: false } };
  assert.ok(C.stepsFor(s).some(x => x.id === 'envios'), 'aunque entregue en el momento, igual tiene envíos y retiros');
  assert.equal(C.canFinishSetup(s), false);
  s = { ...s, business: { name: 'El Baúl', fiscal: 'monotributo', socios: 'solo', language: 'sencillo', ships: true, logo: null } };
  assert.equal(C.canFinishSetup(s), false, 'falta el socio');
  s = { ...s, partners: [{ id: 'p1', name: 'Yo' }] };
  assert.equal(C.canFinishSetup(s), true);
  assert.equal(C.finishSetup(s).state.setupDone, true);
});

test('respaldo: ida y vuelta, y rechaza archivos ajenos', () => {
  let s = C.emptyState('2026-12-01');
  s = C.addAccount(s, { type: 'banco', name: 'Banco' }).state;
  s = { ...s, business: { ...s.business, name: 'El Baúl' } };
  const back = C.parseBackup(C.serialize(s));
  assert.ok(back.ok);
  assert.equal(back.state.accounts.length, 2);
  assert.equal(back.state.business.name, 'El Baúl');
  assert.equal(C.parseBackup('{"app":"otra"}').ok, false);
  assert.equal(C.parseBackup('no es json').ok, false);
  assert.equal(C.parseBackup(JSON.stringify({ app: 'cadelo', schema: 99 })).ok, false);
  assert.match(C.backupFileName(s, new Date('2026-12-01T12:00:00')), /^cadelo-respaldo-el-baul-2026-12-01\.json$/);
  // Respaldo de una versión anterior: se actualizan los códigos
  const old = C.parseBackup(JSON.stringify({ ...s, setupDone: true, business: { ...s.business, fiscal: 'responsable_inscripto' }, partners: [] }));
  assert.equal(old.state.business.fiscal, 'ri');
  assert.equal(old.state.business.socios, 'solo');
  assert.equal(old.state.partners.length, 1);
});

test('editar cuentas: tipo y alias de transferencia', () => {
  let s = C.emptyState('2026-12-01');
  s = C.addAccount(s, { type: 'banco', name: 'Banco' }).state;
  const id = s.accounts[1].id;
  s = C.setAccountType(s, id, 'billetera').state;
  assert.equal(s.accounts[1].type, 'billetera');
  assert.equal(C.setAccountType(s, 'acc_efectivo', 'banco').ok, false);
  s = C.setAccountAlias(s, id, 'mi.negocio.mp').state;
  assert.equal(s.accounts[1].alias, 'mi.negocio.mp');
  assert.equal(C.setAccountAlias(s, id, 'no vale').ok, false);
  assert.ok(C.setAccountAlias(s, id, '0000003100012345678901').ok, 'CVU de 22 números');
});

test('gastos fijos: lista sin repetidos e importe estimado', () => {
  let s = C.emptyState('2026-12-01');
  s = C.addFixedCost(s, { name: 'Alquiler', amount: '450.000' }).state;
  assert.equal(s.fixedCosts[0].amount, 450000);
  assert.equal(C.addFixedCost(s, { name: 'alquiler' }).ok, false);
  s = C.addFixedCost(s, { name: 'Luz', amount: '' }).state;
  assert.equal(s.fixedCosts[1].amount, null);
  s = C.setFixedCost(s, s.fixedCosts[1].id, { amount: '30 mil' }).state;
  assert.equal(s.fixedCosts[1].amount, 30000);
  assert.equal(C.removeFixedCost(s, s.fixedCosts[0].id).state.fixedCosts.length, 1);
});

test('respaldo automático: un archivo por negocio que se pisa, una vez por día', () => {
  const C2 = require('../src/logic/core.js');
  assert.equal(C2.autoBackupName({ business: { name: '  EL  BAUL ' } }), 'Respaldo Cadelo EL BAUL.json');
  assert.equal(C2.autoBackupName({ business: { name: 'A/B: tienda?' } }), 'Respaldo Cadelo A B tienda.json');
  assert.equal(C2.autoBackupName({ business: {} }), 'Respaldo Cadelo negocio.json');
  const d = new Date(2026, 11, 17, 10);
  assert.equal(C2.autoBackupDue(null, d), true);
  assert.equal(C2.autoBackupDue('2026-12-16', d), true);
  assert.equal(C2.autoBackupDue('2026-12-17', d), false);
});

test('fechas: siempre día/mes/año', () => {
  assert.equal(C.dmy('2026-12-18'), '18/12/2026');
  assert.equal(C.dmy(''), '');
  assert.equal(C.dmy(null), '');
  const hoy = '2026-12-18';
  assert.equal(C.parseDmy('18/12/2026', hoy), '2026-12-18');
  assert.equal(C.parseDmy('5/1/2027', hoy), '2027-01-05');
  assert.equal(C.parseDmy('05-01-27', hoy), '2027-01-05');
  assert.equal(C.parseDmy('3.2', hoy), '2026-02-03');
  assert.equal(C.parseDmy('18122026', hoy), '2026-12-18');
  assert.equal(C.parseDmy('181226', hoy), '2026-12-18');
  assert.equal(C.parseDmy('0102', hoy), '2026-02-01');
  assert.equal(C.parseDmy('', hoy), '');
  assert.equal(C.parseDmy('  ', hoy), '');
  assert.equal(C.parseDmy('31/02/2026', hoy), null);
  assert.equal(C.parseDmy('29/02/2028', hoy), '2028-02-29');
  assert.equal(C.parseDmy('13/13/2026', hoy), null);
  assert.equal(C.parseDmy('hola', hoy), null);
  assert.equal(C.parseDmy('12/18/2026', hoy), null);
});
