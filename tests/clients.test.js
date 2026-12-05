const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const T = require('../src/logic/tabular.js');

function withClients(names) {
  let s = C.emptyState('2026-12-01');
  for (const n of names) {
    const [name, code] = Array.isArray(n) ? n : [n];
    const r = K.addClient(s, { name, codes: code ? [code] : [] }, { force: true });
    assert.ok(r.ok, r.error); s = r.state;
  }
  return s;
}

test('alta de cliente: nombre obligatorio, código único, aviso de parecidas', () => {
  let s = withClients([['Pérez, Ana', '001']]);
  assert.equal(K.addClient(s, { name: '  ' }).ok, false);
  assert.equal(K.addClient(s, { name: 'Otra', codes: ['001'] }).ok, false);
  const r = K.addClient(s, { name: 'ANA PEREZ' });
  assert.equal(r.ok, false);
  assert.equal(r.needsConfirm, true);
  assert.equal(r.similar[0].client.name, 'Pérez, Ana');
  assert.ok(K.addClient(s, { name: 'ANA PEREZ' }, { force: true }).ok);
  assert.ok(K.addClient(s, { name: 'Lucía Gómez' }).ok);
});

test('parecidos: mismo nombre en otro orden, uno contiene al otro, una letra de diferencia', () => {
  assert.equal(K.similarity('Ibarra Julia Andrea', 'Julia Andrea Ibarra').level, 'alta');
  assert.equal(K.similarity('Quiroga, Noelia', 'quiroga noelia').level, 'alta');
  assert.equal(K.similarity('Rosa Toledo', 'TOLEDO, ROSA').level, 'alta');
  assert.ok(K.similarity('Maria Paula Bianchi', 'Paula Bianchi'));
  assert.ok(K.similarity('Valeria Gonzalez', 'Valeria Gonzales'));
  assert.equal(K.similarity('Ana Pérez', 'Ana Gómez'), null);
  assert.equal(K.similarity('Sol', 'Sol'.split('').reverse().join('')), null);
});

test('buscar duplicados y recordar los "no son la misma"', () => {
  let s = withClients(['Pérez, Ana', 'ANA PEREZ', 'Lucía Gómez', 'Gomez Lucia', 'Carla Ruiz']);
  let d = K.findDuplicates(s.clients, s.notDuplicates);
  assert.equal(d.length, 2);
  s = K.markNotDuplicate(s, d[0].a.id, d[0].b.id).state;
  d = K.findDuplicates(s.clients, s.notDuplicates);
  assert.equal(d.length, 1);
});

test('unir clientes: quedan los dos códigos y se completan datos', () => {
  let s = withClients([['Pérez, Ana', '001'], ['ANA PEREZ', '077']]);
  const [a, b] = s.clients;
  s = K.updateClient(s, b.id, { phone: '11 5555-0000', email: 'ana@ejemplo.com' }).state;
  const r = K.mergeClients(s, a.id, b.id, { name: 'Ana Pérez' });
  assert.ok(r.ok);
  assert.equal(r.state.clients.length, 1);
  const m = r.state.clients[0];
  assert.deepEqual(m.codes, ['001', '077']);
  assert.equal(m.phone, '11 5555-0000');
  assert.equal(m.name, 'Ana Pérez');
  assert.equal(r.state.mergedClients[b.id], a.id);
  assert.equal(K.clientByCode(r.state, '077').id, a.id);
});

test('editar: valida mail y códigos repetidos', () => {
  let s = withClients([['Ana', '1'], ['Bea', '2']]);
  assert.equal(K.updateClient(s, s.clients[0].id, { email: 'mal' }).ok, false);
  assert.equal(K.updateClient(s, s.clients[0].id, { codes: ['2'] }).ok, false);
  assert.equal(K.updateClient(s, s.clients[0].id, { name: '' }).ok, false);
  const r = K.updateClient(s, s.clients[0].id, { address: 'Av. Siempre Viva 742', locality: 'Caballito' });
  assert.equal(r.state.clients[0].locality, 'Caballito');
});

test('buscador: cualquier orden, sin acentos, por código y teléfono, recientes primero', () => {
  let s = withClients([['Pérez, Ana', '0000000195'], 'Pereyra Sofía', 'Ana Peralta', 'Lucía Gómez']);
  s = K.updateClient(s, s.clients[3].id, { phone: '11 4567-8910' }).state;
  assert.deepEqual(K.search(s.clients, 'ana per').map(c => c.name).sort(), ['Ana Peralta', 'Pérez, Ana']);
  assert.deepEqual(K.search(s.clients, 'perez').map(c => c.name), ['Pérez, Ana']);
  assert.equal(K.search(s.clients, 'PEREYRA')[0].name, 'Pereyra Sofía');
  assert.equal(K.search(s.clients, '195')[0].name, 'Pérez, Ana');
  assert.equal(K.search(s.clients, '4567')[0].name, 'Lucía Gómez');
  assert.deepEqual(K.search(s.clients, 'zzz'), []);
  const recent = [s.clients[2].id, s.clients[0].id];
  assert.deepEqual(K.search(s.clients, '', { recent }).map(c => c.name), ['Ana Peralta', 'Pérez, Ana']);
  assert.equal(K.search(s.clients, 'pe', { recent: [s.clients[1].id] })[0].name, 'Pereyra Sofía', 'a igual parecido, gana la usada hace poco');
});

// Planilla como las que exportan los sistemas de gestión: encabezado, filas vacías, columnas salteadas y pie.
const SAMPLE = [
  ['MI NEGOCIO'], ['Sucursal'], [], [null, null, 'Clientes'], [],
  ['Código', null, null, 'Denominación o razón social', null, 'Teléfono', 'Email', 'Clasificación cliente'],
  [],
  ['0000000001', null, null, 'Ana Pérez', null, null, 'ana@ejemplo.com', null],
  [],
  ['0000000002', null, null, 'PEREZ ANA', null, '1155550000', null, null],
  [],
  ['0000000003', null, null, 'Lucía Gómez', null, null, 'no-es-mail', null],
  [],
  ['0000000004', null, null, '', null, null, null, null],
  [],
  ['Cantidad de registros', null, 4],
  ['Sistema X v1', null, 'Usuario ADMIN'],
];

test('importar clientes: detecta títulos, saltea vacías y pie', () => {
  const det = K.detectClientColumns(SAMPLE);
  assert.ok(det.ok);
  assert.equal(det.headerRow, 5);
  assert.deepEqual(det.columns, { name: 3, code: 0, phone: 5, email: 6 });
  let s = C.emptyState('2026-12-01');
  const plan = K.planClientImport(s, SAMPLE, det.headerRow, det.columns);
  assert.ok(plan.ok);
  assert.equal(plan.summary.total, 3);
  assert.equal(plan.summary.added, 3);
  assert.equal(plan.items[2].email, '', 'mail inválido se descarta');
  s = K.applyClientImport(s, plan).state;
  assert.equal(s.clients.length, 3);
  assert.equal(K.findDuplicates(s.clients).length, 1);
  // Reimportar no duplica
  const plan2 = K.planClientImport(s, SAMPLE, det.headerRow, det.columns);
  assert.equal(plan2.summary.added, 0);
  assert.equal(K.applyClientImport(s, plan2).state.clients.length, 3);
});

test('fechas de Excel y de texto', () => {
  assert.equal(T.cellDate(46350), '2026-11-24');
  assert.equal(T.cellDate('24/11/26'), '2026-11-24');
  assert.equal(T.cellDate('1/2/2026'), '2026-02-01');
  assert.equal(T.cellDate('hola'), null);
});

test('mismo mail o teléfono cuenta como posible repetido', () => {
  let s = withClients(['Ana Pérez', 'Anita P', 'Carla Ruiz', 'Carlita']);
  s = K.updateClient(s, s.clients[0].id, { email: 'ana@ejemplo.com' }).state;
  s = K.updateClient(s, s.clients[1].id, { email: 'ANA@ejemplo.com' }).state;
  s = K.updateClient(s, s.clients[2].id, { phone: '11 4444-5555' }).state;
  s = K.updateClient(s, s.clients[3].id, { phone: '+54 9 11 4444 5555' }).state;
  const d = K.findDuplicates(s.clients);
  assert.deepEqual(d.map(x => x.reason).sort(), ['Mismo mail', 'Mismo teléfono']);
});

test('código propio automático: correlativo, al crear, al importar y para los clientes de antes', () => {
  let s = C.emptyState('2026-12-01');
  s = K.addClient(s, { name: 'Ana Pérez', codes: ['0000000195'] }).state;
  s = K.addClient(s, { name: 'Lucía Gómez' }).state;
  assert.deepEqual(s.clients.map(c => c.code), ['C-0001', 'C-0002']);
  assert.deepEqual(s.clients[0].codes, ['0000000195'], 'el código del sistema externo se conserva');
  const det = K.detectClientColumns(SAMPLE);
  s = K.applyClientImport(s, K.planClientImport(s, SAMPLE, det.headerRow, det.columns)).state;
  assert.equal(s.clients[s.clients.length - 1].code, 'C-0005');
  assert.equal(K.search(s.clients, 'C-0002')[0].name, 'Lucía Gómez');
  // Datos de antes, sin código propio
  const viejo = { ...s, clientSeq: 0, clients: s.clients.map(c => ({ ...c, code: null })) };
  const nuevo = K.ensureCodes(viejo);
  assert.equal(new Set(nuevo.clients.map(c => c.code)).size, nuevo.clients.length);
  assert.equal(nuevo.clientSeq, nuevo.clients.length);
});
