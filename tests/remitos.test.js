const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');

function base(fiscal = 'monotributo') {
  const s = C.emptyState('2026-12-01');
  return { ...s, setupDone: true, business: { ...s.business, name: 'Prueba', fiscal }, remitoNumbering: { prefix: '0001', next: 100 } };
}

// Como lo exporta un sistema de gestión: encabezado, fila vacía entre datos, totales y pie.
const SHEET = [
  ['MI NEGOCIO'], ['Sucursal'], [], [null, null, 'Comprobantes Remito de venta'], [],
  [null, null, 'Fecha'], ['Desde', null, '24/11/26'], [],
  ['Fecha', null, 'Remito', null, 'Cliente', 'Descripción Cliente', 'Cantidad', 'Tot. sin Imp.', 'Impuestos', 'Total'],
  [],
  [46350, null, 'RMV X 0001-00002734', null, '0000000195', 'Ana Pérez', 1, 8264.46, 1735.54, 10000],
  [],
  [46353, null, 'RMV X 0001-00002735', null, '0000000232', 'Lucía Gómez', 2, 14876.03, 3123.97, 18000],
  [],
  [46353, null, 'RMV X 0001-00002737', null, '0000000195', 'Ana Pérez', 6, 56198.35, 11801.65, 68000],
  [],
  ['27/11/26', null, 'RMV X 0001-00002738', null, '', 'Carla Nueva', 2, null, null, '24.800'],
  [],
  [46353, null, 'RMV X 0001-00002739', null, '0000000300', 'Sin Importe', 2, null, null, 0],
  [],
  ['Totales', null, null, null, null, null, 13, null, null, 120800],
  ['Cantidad de registros', null, 5],
];

test('números de remito: serie y número, y números faltantes', () => {
  assert.deepEqual(R.parseNumber('RMV X 0001-00002734'), { series: 'RMV X 0001', pv: '0001', n: 2734 });
  assert.equal(R.parseNumber('R 0001-00000100').n, 100);
  assert.ok(R.sameNumber('RMV X 0001-00002734', 'RMV X 0001-2734'));
  assert.ok(!R.sameNumber('RMV X 0001-00002734', 'RMV X 0002-00002734'));
});

test('importar remitos: detecta columnas, saltea vacías, totales y filas inválidas', () => {
  let s = base();
  s = K.addClient(s, { name: 'Ana Pérez', codes: ['0000000195'] }).state;
  const det = R.detectRemitoColumns(SHEET);
  assert.ok(det.ok);
  assert.equal(det.headerRow, 8);
  assert.deepEqual(det.columns, { date: 0, number: 2, clientName: 5, clientCode: 4, units: 6, total: 9 });
  const plan = R.planRemitoImport(s, SHEET, det.headerRow, det.columns);
  assert.ok(plan.ok);
  assert.equal(plan.summary.added, 4);
  assert.equal(plan.summary.ignored, 1);
  assert.equal(plan.ignored[0].reason, 'Importe vacío o en cero');
  assert.equal(plan.summary.newClients, 2, 'Lucía y Carla no existen');
  assert.equal(plan.summary.totalNew, 120800);
  const r = R.applyRemitoImport(s, plan, { today: '2026-12-01' });
  s = r.state;
  assert.equal(r.createdClients, 2);
  assert.equal(s.remitos.length, 4);
  const ana = K.clientByCode(s, '0000000195');
  assert.equal(R.clientRemitos(s, ana.id).length, 2);
  const carla = s.remitos.find(x => x.number.endsWith('2738'));
  assert.equal(carla.date, '2026-11-27');
  assert.equal(carla.total, 24800);
  assert.equal(carla.iva, 0, 'monotributo: sin IVA');
  // Falta el 2736
  assert.deepEqual(R.missingNumbers(s), [{ series: 'RMV X 0001', count: 1, numbers: [2736] }]);
  // Reimportar: nada nuevo
  const plan2 = R.planRemitoImport(s, SHEET, det.headerRow, det.columns);
  assert.equal(plan2.summary.added, 0);
  assert.equal(plan2.summary.existing, 4);
});

test('reimportar con importe cambiado: se actualiza y queda el historial', () => {
  let s = base();
  const det = R.detectRemitoColumns(SHEET);
  s = R.applyRemitoImport(s, R.planRemitoImport(s, SHEET, det.headerRow, det.columns)).state;
  const changed = SHEET.map(r => r.slice());
  changed[10][9] = 9000; changed[10][6] = 1;
  const plan = R.planRemitoImport(s, changed, det.headerRow, det.columns);
  assert.equal(plan.summary.changed, 1);
  s = R.applyRemitoImport(s, plan, { today: '2026-12-02' }).state;
  const r = s.remitos.find(x => x.number.endsWith('2734'));
  assert.equal(r.total, 9000);
  assert.equal(r.history[0].from.total, 10000);
});

test('responsable inscripto: se guarda neto e IVA', () => {
  let s = base('ri');
  const det = R.detectRemitoColumns(SHEET);
  s = R.applyRemitoImport(s, R.planRemitoImport(s, SHEET, det.headerRow, det.columns)).state;
  const r = s.remitos.find(x => x.number.endsWith('2734'));
  assert.equal(r.neto, 8264.46);
  assert.equal(r.iva, 1735.54);
});

test('generar remito propio: número correlativo, con o sin detalle', () => {
  let s = base();
  s = K.addClient(s, { name: 'Ana Pérez' }).state;
  const id = s.clients[0].id;
  assert.equal(R.createRemito(s, { date: '2026-12-01', clientId: 'x', total: 100 }).ok, false);
  assert.equal(R.createRemito(s, { date: '2026-12-01', clientId: id, total: '' }).ok, false);
  let r = R.createRemito(s, { date: '2026-12-01', clientId: id, units: 3, total: '45.000' });
  assert.ok(r.ok);
  assert.equal(r.remito.number, 'R 0001-00000100');
  assert.equal(r.remito.total, 45000);
  s = r.state;
  assert.equal(s.remitoNumbering.next, 101);
  r = R.createRemito(s, { date: '2026-12-01', clientId: id, lines: [{ desc: 'Remera', qty: 2, price: '8.000' }, { desc: 'Jean', qty: 1, price: '25000' }, { desc: '', qty: '', price: '' }] });
  assert.ok(r.ok);
  assert.equal(r.remito.number, 'R 0001-00000101');
  assert.equal(r.remito.units, 3);
  assert.equal(r.remito.total, 41000);
  assert.equal(r.remito.items.length, 2);
  assert.equal(R.createRemito(s, { date: '2026-12-01', clientId: id, lines: [{ desc: 'Remera', qty: 1.5, price: 1 }] }).ok, false);
});

test('anular: motivo obligatorio, una sola vez, no antes del remito', () => {
  let s = base();
  s = K.addClient(s, { name: 'Ana' }).state;
  s = R.createRemito(s, { date: '2026-12-01', clientId: s.clients[0].id, total: 1000 }).state;
  const id = s.remitos[0].id;
  assert.equal(R.annulRemito(s, id, { date: '2026-12-01', reason: '' }).ok, false);
  assert.equal(R.annulRemito(s, id, { date: '2026-11-30', reason: 'Error' }).ok, false);
  const r = R.annulRemito(s, id, { date: '2026-12-02', reason: 'Error de carga' });
  assert.ok(r.ok);
  assert.equal(r.state.remitos[0].status, 'anulado');
  assert.equal(R.annulRemito(r.state, id, { date: '2026-12-02', reason: 'x' }).ok, false);
  assert.equal(R.totals(r.state.remitos).total, 0);
});

test('filtrar y unir clientes reasigna remitos', () => {
  let s = base();
  s = K.addClient(s, { name: 'Ana Pérez', codes: ['1'] }).state;
  s = K.addClient(s, { name: 'PEREZ ANA', codes: ['2'] }, { force: true }).state;
  const [a, b] = s.clients;
  s = R.createRemito(s, { date: '2026-12-01', clientId: a.id, total: 1000 }).state;
  s = R.createRemito(s, { date: '2026-12-02', clientId: b.id, total: 2000 }).state;
  assert.equal(R.filterRemitos(s, { q: 'perez' }).length, 2);
  assert.equal(R.filterRemitos(s, { from: '2026-12-02' }).length, 1);
  s = K.mergeClients(s, a.id, b.id).state;
  s = R.reassignClient(s, b.id, a.id);
  assert.equal(R.clientRemitos(s, a.id).length, 2);
});

test('remito con alias, origen y link de WhatsApp', () => {
  let s = base();
  s = K.addClient(s, { name: 'Ana' }).state;
  s = C.addAccount(s, { type: 'billetera', name: 'MP' }).state;
  const mp = s.accounts[1].id;
  assert.equal(R.createRemito(s, { date: '2026-12-01', clientId: s.clients[0].id, total: 1000, aliasAccountId: mp }).ok, false, 'sin alias cargado');
  s = C.setAccountAlias(s, mp, 'mi.negocio.mp').state;
  const r = R.createRemito(s, { date: '2026-12-01', clientId: s.clients[0].id, total: 1000, aliasAccountId: mp });
  assert.deepEqual(r.remito.payTo, { alias: 'mi.negocio.mp', account: 'MP' });
  s = r.state;
  const det = R.detectRemitoColumns(SHEET);
  s = R.applyRemitoImport(s, R.planRemitoImport(s, SHEET, det.headerRow, det.columns), { sourceName: 'remitos.xls' }).state;
  assert.equal(R.filterRemitos(s, { origin: 'propio' }).length, 1);
  assert.equal(R.filterRemitos(s, { origin: 'importado' }).length, 4);
  assert.equal(s.remitos[1].sourceName, 'remitos.xls');
  assert.equal(R.whatsappLink('11 5555-0000', 'hola'), 'https://wa.me/5491155550000?text=hola');
  assert.equal(R.whatsappLink('011 15 5555-0000', 'x'), 'https://wa.me/5491155550000?text=x');
  assert.equal(R.whatsappLink('+54 9 351 555 0000', 'x'), 'https://wa.me/5493515550000?text=x');
  assert.equal(R.whatsappLink('123', 'x'), null);
});

test('el renglón del remito guarda el código del artículo y se busca por código', () => {
  const C2 = require('../src/logic/core.js');
  const K2 = require('../src/logic/clients.js');
  const R2 = require('../src/logic/remitos.js');
  const S2 = require('../src/logic/stock.js');
  let s = C2.emptyState('2026-12-15'); s.setupDone = true;
  s = K2.addClient(s, { name: 'Prueba, Clara', codes: ['001'] }, { force: true }).state;
  s = S2.addArticle(s, { name: 'Collar prueba', barcode: 'ALG24.1', price: '2500' }).state;
  const ln = S2.lineFromArticle(s.articles[0], 2);
  const r = R2.createRemito(s, { date: '2026-12-15', clientId: s.clients[0].id, lines: [ln] });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.remito.items[0].code, 'ALG24.1');
  assert.strictEqual(R2.filterRemitos(r.state, { q: 'alg24.1' }).length, 1);
  assert.strictEqual(R2.filterRemitos(r.state, { q: 'zzz' }).length, 0);
});

test('remitos sin enviar, en $ 0 y los de hoy', () => {
  let s = C.emptyState('2026-12-16');
  s = K.addClient(s, { name: 'Cliente Inventada' }, { force: true }).state;
  const cl = s.clients[0].id;
  const a = R.createRemito(s, { date: '2026-12-16', clientId: cl, total: '1000', today: '2026-12-16' }); s = a.state;
  const b = R.createRemito(s, { date: '2026-12-16', clientId: cl, total: '500', today: '2026-12-16' }); s = b.state;
  s = { ...s, remitos: [...s.remitos, { id: 'imp1', number: 'X-1', source: 'importado', date: '2026-12-01', clientId: cl, total: 0, status: 'vigente' }] };
  assert.deepStrictEqual(R.notSent(s).map(r => r.id), [a.remito.id, b.remito.id]);
  s = R.markSent(s, a.remito.id, { how: 'whatsapp', date: '2026-12-16' }).state;
  assert.deepStrictEqual(R.notSent(s).map(r => r.id), [b.remito.id]);
  assert.strictEqual(s.remitos[0].sent.how, 'whatsapp');
  assert.ok(R.SENT_HOW.compartido);
  assert.deepStrictEqual(R.zeroAmount(s).map(r => r.id), ['imp1']);
  assert.deepStrictEqual([R.madeOn(s, '2026-12-16').count, R.madeOn(s, '2026-12-16').total], [2, 1500]);
});

test('filtro de enviados: por el día en que se mandaron, y quién', () => {
  let s = C.emptyState('2026-12-01');
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  const ana = s.clients[0].id;
  let r1 = R.createRemito(s, { date: '2026-12-10', clientId: ana, total: '1000' }); s = r1.state;
  let r2 = R.createRemito(s, { date: '2026-12-11', clientId: ana, total: '2000' }); s = r2.state;
  R.createRemito(s, { date: '2026-12-12', clientId: ana, total: '3000' });
  s = R.markSent(s, r1.remito.id, { how: 'whatsapp', date: '2026-12-15' }).state;
  s = R.markSent(s, r2.remito.id, { how: 'compartido', date: '2026-12-17' }).state;
  s = { ...s, remitos: s.remitos.map(r => r.id === r2.remito.id ? { ...r, history: r.history.map(h => ({ ...h, by: 'carolina' })) } : r) };
  assert.deepStrictEqual(R.filterRemitos(s, { status: 'enviado' }).map(r => r.number), [r2.remito.number, r1.remito.number]);
  assert.deepStrictEqual(R.filterRemitos(s, { status: 'enviado', sentFrom: '2026-12-17', sentTo: '2026-12-17' }).map(r => r.number), [r2.remito.number]);
  assert.strictEqual(R.sentBy(R.findByNumber(s, r2.remito.number)), 'carolina');
  assert.strictEqual(R.sentBy(R.findByNumber(s, r1.remito.number)), '');
});

test('remito modificado: guarda el día del último cambio para la leyenda «Actualizado»', () => {
  const r = { history: [{ date: '2026-12-15', what: 'Compartido desde el celular' }, { date: '2026-12-16', what: 'Corregido en Cadelo', from: { total: 2 }, to: { total: 1 } }, { date: '2026-12-17', what: 'Corregido en Cadelo', from: { total: 1 }, to: { total: 3 } }] };
  assert.strictEqual(R.updatedOn(r), '2026-12-17');
  assert.strictEqual(R.updatedOn({ history: [{ date: '2026-12-15', what: 'Descargado' }] }), null);
  // Corregido antes de mandarlo: no lleva la leyenda.
  assert.strictEqual(R.updatedOn({ history: [{ date: '2026-12-16', what: 'Corregido en Cadelo', from: { total: 2 }, to: { total: 1 } }, { date: '2026-12-17', what: 'Descargado' }] }), null);
});

test('números faltantes: con own solo mira los remitos hechos en Cadelo', () => {
  const s = { remitos: [
    { number: 'RMV X 0001-00001657', source: 'planilla' }, { number: 'RMV X 0001-00001660', source: 'planilla' },
    { number: 'R 0001-00000001', source: 'propio' }, { number: 'R 0001-00000002', source: 'propio' },
  ], cargas: [] };
  assert.equal(R.missingNumbers(s).length, 1);
  assert.deepEqual(R.missingNumbers(s, { own: true }), []);
  s.remitos.push({ number: 'R 0001-00000004', source: 'propio' });
  assert.deepEqual(R.missingNumbers(s, { own: true }), [{ series: 'R 0001', count: 1, numbers: [3] }]);
});
