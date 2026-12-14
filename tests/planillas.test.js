// Traer planillas de caja y despacho. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const X = require('../src/logic/caja.js');
const PL = require('../src/logic/planillas.js');

const caja = () => ({
  INICIO: [
    ['NEGOCIO DE PRUEBA'],
    ['CUENTA', 'SALDO INICIAL REAL', 'NOTA'],
    ['Banco Uno', 1000, ''],
    ['Efectivo', 500, ''],
    ['Pepe', 200, ''],
    ['IMPORTANTE', 'texto'],
    ['FECHA DE CORTE DEL SALDO', '2026-12-02'],
    ['MES', 'Banco Uno', 'Efectivo', 'Pepe'],
    ['2026-11-01', 800, 400, 0],
  ],
  REMITOS: [
    ['NEGOCIO | REMITOS'],
    ['Fecha remito', 'Nº remito', 'Cliente', 'Importe total', 'Observaciones'],
    ['2026-11-03', 'RMV X 0001-00000010', 'Pérez, Ana', 300, null],
    ['2026-11-04', 'RMV X 0001-00000011', 'Ana Pérez', 200, null],
    ['2026-11-05', 'RMV X 0001-00000012', 'Gómez, Luz', 100, null],
    ['2026-11-06', 'RMV X 0001-00000013', 'Gómez, Luz', 50, null],
    [null, null, null, 70, null],
  ],
  PAGOS: [
    ['ID automático', 'Fecha cobro', 'Nº remito', 'Cliente automático', 'Importe cobrado', 'Cuenta destino'],
    ['P-1', '2026-11-03', 'RMV X 0001-00000010', 'Pérez, Ana', 300, 'Banco Uno'],
    ['P-2', '2026-01-10', 'RMV X 0001-00000012', 'Gómez, Luz', 120, 'Efectivo'],
    ['P-3', '2026-12-03', 'RMV X 0001-00000011', 'Ana Pérez', 50, 'Pepe'],
  ],
  OTROS_CAJA: [
    ['Fecha', 'Cuenta', 'Concepto / detalle', 'Ingreso', 'Egreso'],
    ['2026-11-07', 'Banco Uno', 'Compra Proveedor Uno', null, 100],
    ['2026-11-08', 'Efectivo', 'Pago taxi', null, 10],
    ['2026-11-08', 'Efectivo', 'Pago alquiler', null, 30],
    ['2026-11-09', 'Banco Uno', 'Pago SUELDO Juan', null, 40],
    ['2026-11-09', 'Efectivo', 'Pago ingreso para caja eft', 25, null],
    ['Fecha', 'Cuenta', 'Concepto / detalle', 'Ingreso', 'Egreso'],
    ['2026-12-05', 'Banco Uno', 'Pago correo', null, 5],
  ],
  ANULACIONES: [
    ['FECHA ANULACIÓN', 'Nº REMITO', 'MOTIVO'],
    ['2026-01-20', 'RMV X 0001-00000013', 'cancelado'],
  ],
  RESUMEN: [
    ['Mes elegido:', '2026-12-01'],
    ['Cuenta', 'Cobrado mes', 'Otros ingresos mes', 'Egresos mes', 'Neto mes', 'Saldo actualizado'],
    ['Banco Uno', 0, 0, 5, -5, 995],
    ['Efectivo', 0, 0, 0, 0, 500],
    ['Pepe', 50, 0, 0, 50, 250],
    ['TOTAL', 0, 0, 0, 0, 0],
  ],
  DEUDORES: [['REMITOS PENDIENTES', 1, null, 'TOTAL POR COBRAR', 150]],
});

const desp = () => ({
  REMITOS: [
    ['Fecha remito', 'Numero remito', 'Clienta', 'Articulos', 'Importe', 'OK pago', 'Remito referencia en', 'Estado remito', 'Articulos vigentes'],
    ['2026-10-02', 'RMV X 0001-00000005', 'Ríos, Eva', 2, 80, 'SI', null, 'DESPACHADO', 2],
    ['2026-10-02', 'RMV X 0001-00000006', 'Ríos, Eva', 1, 40, null, null, 'PENDIENTE PAGO', 1],
    ['2026-11-03', 'RMV X 0001-00000010', 'Pérez, Ana', 3, 300, 'SI', null, 'DESPACHADO', 3],
  ],
  DESPACHOS: [
    ['Remito referencia en', 'Clienta', 'Fecha salida', 'Medio', 'Preparado por', 'Controlado por', 'Bolsas contadas', 'Articulos contados'],
    ['RMV X 0001-00000010', 'Pérez, Ana', '2026-11-10', 'Moto', 'Pedro', 'Juana', 1, 3],
  ],
  'HISTORIAL DESPACHADOS': [
    ['Clienta', 'Numero remito', 'Remito referencia en', 'Fecha salida', 'Medio', 'Articulos despachados'],
    ['Pérez, Ana', 'RMV X 0001-00000010', 'RMV X 0001-00000010', '2026-11-10', 'Moto', 3],
    ['Ríos, Eva', 'RMV X 0001-00000005', 'RMV X 0001-00000005', '2026-11-02', 'Correo Argentino', 2],
  ],
  ANULACIONES: [['Fecha anulacion', 'Numero remito', 'Tipo', 'Motivo']],
});

function base() { const s = C.emptyState('2026-12-14'); s.setupDone = true; return s; }

test('lee la planilla de caja: saldos por mes, resumen y deudores', () => {
  const c = PL.readCaja(caja());
  assert.ok(c.ok);
  assert.strictEqual(c.remitos.filter(r => r.number).length, 4);
  assert.strictEqual(c.pagos.length, 3);
  assert.strictEqual(c.otros.length, 6, 'saltea la fila de títulos repetida');
  assert.deepStrictEqual(c.openings.map(o => o.date), ['2026-11-01', '2026-12-02']);
  assert.strictEqual(c.final.values['Pepe'], 250);
  assert.deepStrictEqual(c.debtors, { count: 1, total: 150 });
  assert.deepStrictEqual(PL.planillaAccounts(c), ['Banco Uno', 'Efectivo', 'Pepe']);
});

test('clasifica los movimientos de otros caja', () => {
  const s = base();
  assert.strictEqual(PL.classify(s, { concept: 'Compra Marca Uno', in: 0, out: 5 }).family, 'compra');
  assert.strictEqual(PL.classify(s, { concept: 'Compra Marca Uno', in: 0, out: 5 }).detail, 'Marca Uno');
  assert.strictEqual(PL.classify(s, { concept: 'Pago ADELANTO SUELDO PEPE', in: 0, out: 5 }).family, 'sueldos');
  assert.strictEqual(PL.classify(s, { concept: 'Pago monotributo pepe', in: 0, out: 5 }).family, 'impuestos');
  assert.strictEqual(PL.classify(s, { concept: 'Pago correo', in: 0, out: 5 }).family, 'envios');
  assert.strictEqual(PL.classify(s, { concept: 'Pago alquiler', in: 0, out: 5 }).family, 'fijos');
  assert.strictEqual(PL.classify(s, { concept: 'Pago taxi', in: 0, out: 5 }).family, 'variables');
  assert.strictEqual(PL.classify(s, { concept: 'Pago retiro para caja eft', in: 0, out: 5 }).type, 'ajuste');
  assert.strictEqual(PL.classify(s, { concept: 'Pago retiro societario pepe', in: 0, out: 5 }).type, 'retiro');
});

test('corrige fechas mal tipeadas al mes más reciente posible', () => {
  assert.deepStrictEqual(PL.fixDate('2026-01-13', '2026-11-06', '2026-12-14'), { date: '2026-12-13', fixed: true, from: '2026-01-13' });
  assert.deepStrictEqual(PL.fixDate('2026-01-17', '2026-11-08', '2026-12-14'), { date: '2026-11-17', fixed: true, from: '2026-01-17' });
  assert.strictEqual(PL.fixDate('2026-11-20', '2026-11-08', '2026-12-14').fixed, false);
});

test('trae todo, une por número de remito y las cuentas terminan con el saldo del resumen', () => {
  const s = base();
  const c = PL.readCaja(caja()), d = PL.readDespachos(desp());
  const r = PL.importPlanillas(s, c, d, { accounts: { Pepe: { newName: 'Carolina' } }, today: '2026-12-14' });
  assert.ok(r.ok, r.error);
  const st = r.state;
  // Clientes: "Pérez, Ana" y "Ana Pérez" son la misma.
  assert.strictEqual(st.clients.filter(x => /ana/i.test(x.name)).length, 1);
  // Remitos: 4 de caja + 2 solo de despacho + el sin número, que entra para revisar.
  assert.strictEqual(st.remitos.length, 7);
  assert.ok(st.remitos.some(x => /^SIN N/.test(x.number) && x.total === 70 && x.date === '2026-11-06'));
  assert.ok(r.report.issues.some(i => i.what === 'Remito sin número'));
  // Artículos desde la planilla de despacho.
  assert.strictEqual(st.remitos.find(x => x.number.endsWith('10')).units, 3);
  // Anulación con fecha corregida (17/01 no puede ser: el remito es de noviembre).
  const a = st.remitos.find(x => x.number.endsWith('13'));
  assert.strictEqual(a.status, 'anulado');
  assert.strictEqual(a.annulment.date, '2026-11-20');
  // Cobro con fecha corregida; lo pagado de más queda a favor.
  const p2 = st.movements.find(m => m.importKey === 'pago:P-2');
  assert.strictEqual(p2.date, '2026-11-10');
  assert.strictEqual(p2.toCredit, 20);
  // Remito de octubre pagado antes de la planilla de caja: pago sin mover plata.
  const pre = st.remitos.find(x => x.number.endsWith('05'));
  assert.strictEqual(X.remitoBalance(st, pre).due, 0);
  // El de octubre sin pagar queda como deuda y se avisa.
  assert.ok(r.report.issues.some(i => /solo est/.test(i.what)));
  // Cuentas: Pepe entra como Carolina, cuenta nueva.
  assert.ok(st.accounts.some(x => x.name === 'Carolina'));
  // Saldos finales = resumen.
  const b = X.balances(st);
  const bal = n => b.list.find(x => x.account.name === n).balance;
  assert.strictEqual(bal('Banco Uno'), 995);
  assert.strictEqual(bal('Efectivo'), 500);
  assert.strictEqual(bal('Carolina'), 250);
  assert.ok(r.report.check.every(x => x.expected === x.computed + x.adjust));
  // Gastos clasificados.
  assert.strictEqual(st.movements.find(m => m.detail === 'Proveedor Uno').family, 'compra');
  // Envío que ya salió, con quién preparó.
  const sh = st.shipments.find(x => x.remitoIds.includes(st.remitos.find(y => y.number.endsWith('10')).id));
  assert.strictEqual(sh.status, 'entregado');
  assert.strictEqual(sh.preparedByName, 'Pedro');
  assert.strictEqual(sh.deliveredAt, '2026-11-10');
  // No toca socios ni impuestos.
  assert.deepStrictEqual(st.partners, s.partners);
  assert.deepStrictEqual(st.business, s.business);
});

test('volver a traer las planillas no duplica nada', () => {
  const s = base();
  const c = PL.readCaja(caja()), d = PL.readDespachos(desp());
  const opts = { accounts: { Pepe: { newName: 'Carolina' } }, today: '2026-12-14' };
  const r1 = PL.importPlanillas(s, c, d, opts);
  const r2 = PL.importPlanillas(r1.state, c, d, opts);
  assert.strictEqual(r2.state.remitos.length, r1.state.remitos.length);
  assert.strictEqual(r2.state.movements.length, r1.state.movements.length);
  assert.strictEqual(r2.state.shipments.length, r1.state.shipments.length);
  assert.strictEqual(r2.state.accounts.length, r1.state.accounts.length);
  assert.strictEqual(X.balances(r2.state).total, X.balances(r1.state).total);
});

test('usa una cuenta que ya existe en Cadelo', () => {
  let s = base();
  s = C.addAccount(s, { type: 'banco', name: 'Banco de Carolina' }).state;
  const id = s.accounts.find(a => a.name === 'Banco de Carolina').id;
  const r = PL.importPlanillas(s, PL.readCaja(caja()), null, { accounts: { Pepe: { accountId: id } }, today: '2026-12-14' });
  assert.ok(r.ok);
  assert.strictEqual(r.state.accounts.length, 3);
  assert.strictEqual(X.balances(r.state).list.find(x => x.account.id === id).balance, 250);
});

test('sin la hoja de remitos avisa', () => {
  const r = PL.readCaja({ Hoja1: [['a', 'b']] });
  assert.strictEqual(r.ok, false);
});
