const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const X = require('../src/logic/caja.js');
const PV = require('../src/logic/proveedores.js');

const base = () => C.emptyState('2026-12-01');

test('proveedor: código automático, nombre único, viejos se completan', () => {
  let s = { ...base(), suppliers: [{ id: 'v1', name: 'Marca Vieja' }] };
  let r = PV.addSupplier(s, { name: 'Textil Inventada', phone: '11 0000 0000' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.supplier.code, 'P-0002');
  s = r.state;
  assert.strictEqual(s.suppliers[0].code, 'P-0001');
  assert.strictEqual(s.suppliers[0].kind, 'mercaderia');
  assert.strictEqual(PV.addSupplier(s, { name: 'textil  inventada' }).ok, false);
  assert.strictEqual(PV.updateSupplier(s, r.supplier.id, { termDays: 400 }).ok, false);
  assert.strictEqual(PV.search(s, 'p-0002')[0].name, 'Textil Inventada');
});

test('sin cuenta corriente: el pago sale de la caja y queda unido al proveedor', () => {
  let s = C.setOpening(base(), 'acc_efectivo', 100000).state;
  const a = PV.addSupplier(s, { name: 'Imprenta Inventada', kind: 'servicio' }); s = a.state;
  const r = PV.registerPayment(s, { date: '2026-12-02', supplierId: a.supplier.id, accountId: 'acc_efectivo', amount: '20.000' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.movement.family, 'variables');
  assert.strictEqual(r.movement.onAccount, false);
  assert.strictEqual(X.balances(r.state).total, 80000);
  assert.strictEqual(PV.supplierAccount(r.state, a.supplier.id).paid, 20000);
});

test('cuenta corriente: facturas con vencimiento, pagos de la que vence primero y anticipo', () => {
  let s = C.setOpening(base(), 'acc_efectivo', 500000).state;
  const a = PV.addSupplier(s, { name: 'Textil Inventada', ctaCte: true, termDays: 30 }); s = a.state; const id = a.supplier.id;
  let r = PV.addBill(s, { supplierId: id, date: '2026-11-01', number: 'A-1', amount: '100.000' }); s = r.state;
  assert.strictEqual(r.bill.dueDate, '2026-12-01');
  s = PV.addBill(s, { supplierId: id, date: '2026-11-20', number: 'A-2', amount: '50.000' }).state;
  let acc = PV.supplierAccount(s, id, '2026-12-05');
  assert.deepStrictEqual([acc.debt, acc.overdue], [150000, 100000]);
  const pay = PV.registerPayment(s, { date: '2026-12-05', supplierId: id, accountId: 'acc_efectivo', amount: '120.000' });
  s = pay.state;
  const un = PV.unpaidBills(s, id);
  assert.strictEqual(un.length, 1);
  assert.strictEqual(un[0].bill.number, 'A-2');
  assert.strictEqual(un[0].due, 30000);
  s = PV.registerPayment(s, { date: '2026-12-06', supplierId: id, accountId: 'acc_efectivo', amount: '40.000' }).state;
  acc = PV.supplierAccount(s, id, '2026-12-06');
  assert.deepStrictEqual([acc.debt, acc.credit], [0, 10000]);
  // El anticipo se aplica solo a la próxima factura
  s = PV.addBill(s, { supplierId: id, date: '2026-12-07', amount: '25.000' }).state;
  assert.strictEqual(PV.supplierAccount(s, id, '2026-12-07').debt, 15000);
  // Borrar un pago devuelve la deuda
  s = X.deleteMovement(s, pay.movement.id).state;
  assert.strictEqual(PV.supplierAccount(s, id, '2026-12-07').debt, 135000);
  assert.strictEqual(PV.removeSupplier(s, id).ok, false);
});

test('a pagar: vencidas y próximas', () => {
  let s = base();
  const a = PV.addSupplier(s, { name: 'Textil Inventada', ctaCte: true }); s = a.state;
  s = PV.addBill(s, { supplierId: a.supplier.id, date: '2026-11-01', amount: '10.000', dueDate: '2026-11-30' }).state;
  s = PV.addBill(s, { supplierId: a.supplier.id, date: '2026-12-01', amount: '20.000', dueDate: '2026-12-08' }).state;
  s = PV.addBill(s, { supplierId: a.supplier.id, date: '2026-12-01', amount: '30.000', dueDate: '2027-01-30' }).state;
  const p = PV.payables(s, '2026-12-05');
  assert.deepStrictEqual([p.overdue.length, p.soon.length, p.total], [1, 1, 60000]);
});

test('importar proveedores desde Excel', () => {
  const rows = [['Listado'], ['Código', 'Razón social', 'CUIT', 'Teléfono', 'Alias'], ['10', 'Textil Inventada', '20-00000000-0', '11 1111', 'textil.inv'], ['11', 'Botones Inventados', '', '', ''], ['12', 'Textil Inventada', '', '', '']];
  const d = PV.detectColumns(rows);
  assert.ok(d.ok);
  const plan = PV.planImport(base(), rows, d.headerRow, d.columns);
  assert.deepStrictEqual([plan.summary.added, plan.summary.ignored], [2, 1]);
  const s = PV.applyImport(base(), plan).state;
  assert.strictEqual(s.suppliers.length, 2);
  assert.strictEqual(s.suppliers[0].alias, 'textil.inv');
  assert.strictEqual(s.suppliers[0].extCode, '10');
});
