const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const F = require('../src/logic/fiscal.js');
const X = require('../src/logic/caja.js');
const K = require('../src/logic/clients.js');

function base(fiscal, socios) {
  let s = C.emptyState('2026-06-01');
  s = { ...s, setupDone: true, openingDate: '2026-06-01', business: { ...s.business, name: 'Prueba', fiscal, socios } };
  s = C.addAccount(s, { type: 'banco', name: 'Banco A' }).state;
  s = C.addAccount(s, { type: 'billetera', name: 'Billetera B' }).state;
  const p = socios === 'socios' ? [F.blankSocio('Socia Uno'), F.blankSocio('Socio Dos')] : [F.blankSocio('Yo')];
  s = { ...s, partners: p };
  s = K.addClient(s, { name: 'Cliente' }).state;
  return s;
}
const cobro = (s, acc, amount, date) => X.registerCobro(s, { date, clientId: s.clients[0].id, accountId: acc, amount }).state;

test('mismos regímenes que Rentabilidad Real y el IVA según cada uno', () => {
  assert.deepEqual(Object.keys(F.REGIMENES), ['monotributo', 'ri', 'sociedad', 'nose']);
  assert.equal(F.usesIva(base('ri', 'solo')), true);
  assert.equal(F.usesIva(base('sociedad', 'socios')), true);
  assert.equal(F.usesIva(base('monotributo', 'socios')), false);
});

test('las cuentas tienen socio titular solo en monotributo con socios', () => {
  assert.equal(F.accountsHaveOwner(base('monotributo', 'socios')), true);
  assert.equal(F.accountsHaveOwner(base('monotributo', 'solo')), false);
  assert.equal(F.accountsHaveOwner(base('sociedad', 'socios')), false);
  assert.equal(F.accountsHaveOwner(base('ri', 'solo')), false);
});

test('datos del socio: categoría, actividad, Ingresos Brutos, participación y facturación previa', () => {
  let s = base('monotributo', 'socios');
  const id = s.partners[0].id;
  s = F.setSocio(s, id, { categoria: 'C', actividadFiscal: 'servicios', regimenIIBB: 'local', alicuotaIIBB: '3,5', participacion: '50', facturacion12m: '12.000.000' }).state;
  const p = s.partners[0];
  assert.equal(p.categoria, 'C');
  assert.equal(p.alicuotaIIBB, 0.035);
  assert.equal(p.participacion, 0.5);
  assert.equal(p.facturacionPrevia.length, 12);
  assert.equal(p.facturacionPrevia[0], 1000000);
  assert.equal(F.cuotaMonotributo(p, '2026-12-01'), 66020.12);
  assert.equal(F.setSocio(s, id, { categoria: 'Z' }).ok, false);
  assert.equal(F.setSocio(s, id, { alicuotaIIBB: '50' }).ok, false);
  assert.match(F.participationIssue(s), /Completá/);
  s = F.setSocio(s, s.partners[1].id, { participacion: '40' }).state;
  assert.match(F.participationIssue(s), /90%/);
  s = F.setSocio(s, s.partners[1].id, { participacion: '50' }).state;
  assert.equal(F.participationIssue(s), null);
});

test('facturación 12 meses por titular de la cuenta y alertas de tope', () => {
  let s = base('monotributo', 'socios');
  const [a, b] = s.partners.map(p => p.id);
  const [, bancoA, billeB] = s.accounts.map(x => x.id);
  s = F.setAccountOwner(s, bancoA, a).state;
  s = F.setAccountOwner(s, billeB, b).state;
  s = F.setSocio(s, a, { categoria: 'A', facturacion12m: '6.000.000' }).state; // tope A: 12.009.410,45
  s = F.setSocio(s, b, { categoria: 'K' }).state;
  s = cobro(s, bancoA, 5000000, '2026-11-10');
  s = cobro(s, billeB, 1000000, '2026-11-10');
  s = cobro(s, 'acc_efectivo', 300000, '2026-11-10'); // efectivo sin titular
  const f = F.facturacion12m(s, '2026-12-01');
  // Ventana enero a diciembre de 2026; arranque en junio: entran 5 meses de la facturación previa (2.500.000)
  assert.equal(f.socios[0].total, 7500000);
  assert.equal(f.socios[1].total, 1000000);
  assert.equal(f.socios[1].completo, false, 'el socio 2 no cargó facturación previa');
  assert.equal(f.unassigned, 300000);
  let al = F.alertasMonotributo(s, '2026-12-01');
  assert.deepEqual(al.map(x => x.codigo), ['cuentas_sin_titular']);
  s = cobro(s, bancoA, 3400000, '2026-11-20'); // 10.900.000: 90,8% del tope A
  al = F.alertasMonotributo(s, '2026-12-01');
  assert.equal(al[0].codigo, 'monotributo_cerca_tope');
  s = cobro(s, bancoA, 2000000, '2026-11-25');
  al = F.alertasMonotributo(s, '2026-12-01');
  assert.equal(al[0].codigo, 'monotributo_recategorizar');
  assert.match(al[0].sencillo, /Socia Uno facturó más de lo que permite su categoría A/);
});

test('monotributo solo: todo lo que entra cuenta para la única persona', () => {
  let s = base('monotributo', 'solo');
  s = F.setSocio(s, s.partners[0].id, { categoria: 'B' }).state;
  s = cobro(s, 'acc_efectivo', 1000, '2026-11-10');
  s = cobro(s, s.accounts[1].id, 2000, '2026-11-10');
  assert.equal(F.facturacion12m(s, '2026-12-01').socios[0].total, 3000);
});

test('sin alertas de monotributo para Responsable Inscripto o Sociedad; botones de impuestos por régimen', () => {
  assert.deepEqual(F.alertasMonotributo(base('ri', 'solo')), []);
  assert.deepEqual(F.taxOptions(base('monotributo', 'solo')), ['Monotributo', 'Ingresos Brutos']);
  assert.ok(F.taxOptions(base('ri', 'solo')).includes('Autónomos'));
  assert.ok(!F.taxOptions(base('sociedad', 'socios')).includes('Autónomos'));
});

test('tablas fiscales: una actualización con fecha de corte no cambia el pasado', () => {
  let s = base('monotributo', 'solo');
  s = F.setSocio(s, s.partners[0].id, { categoria: 'A' }).state;
  const p = () => s.partners[0];
  assert.equal(F.cuotaMonotributo(p(), '2026-12-01', s), 49527.18);
  const nueva = F.ESCALA.map(r => ({ categoria: r.categoria, tope12m: r.tope12m * 1.2, cuotaServicios: r.cuotaServicios * 1.2, cuotaProductos: r.cuotaProductos * 1.2 }));
  assert.match(F.validateUpdate({ vigenteDesde: '2027-02-01', fuente: 'ARCA' }), /no trae valores/);
  assert.match(F.validateUpdate({ vigenteDesde: '2027-02-01', fuente: 'ARCA', monotributo: nueva.slice(1) }), /A a K/);
  const r = F.applyTablesUpdate(s, { version: '2027-02', vigenteDesde: '2027-02-01', fuente: 'ARCA, consultado el 25/01/2027', monotributo: nueva });
  assert.ok(r.ok, r.error);
  s = r.state;
  assert.equal(F.cuotaMonotributo(p(), '2026-12-01', s), 49527.18, 'diciembre sigue con la escala vieja');
  assert.equal(F.cuotaMonotributo(p(), '2027-01-31', s), 49527.18);
  assert.equal(Math.round(F.cuotaMonotributo(p(), '2027-02-15', s)), Math.round(49527.18 * 1.2), 'desde febrero, la nueva');
  assert.equal(F.tablesStatus(s, '2027-03-01').vigenteHasta, null);
  assert.equal(F.tablesStatus(s, '2027-03-01').vencida, false);
  // Sin actualizar: la escala por defecto vence el 31/01/2027
  const st = F.tablesStatus(base('monotributo', 'solo'), '2027-02-10');
  assert.equal(st.vencida, true);
  assert.equal(F.tablesStatus(base('monotributo', 'solo'), '2027-01-10').porVencer, true);
  assert.ok(s.log.some(x => x.what.includes('rigen desde 2027-02-01')));
});

test('estado de las tablas: sigue la cadena si ya llegó la actualización; fechas anteriores usan la tabla más vieja', () => {
  let s = base('monotributo', 'solo');
  const nueva = F.ESCALA.map(r => ({ categoria: r.categoria, tope12m: r.tope12m * 1.2, cuotaServicios: r.cuotaServicios * 1.2, cuotaProductos: r.cuotaProductos * 1.2 }));
  s = F.applyTablesUpdate(s, { vigenteDesde: '2027-02-01', fuente: 'ARCA', monotributo: nueva }).state;
  const st = F.tablesStatus(s, '2027-01-10');
  assert.equal(st.porVencer, false);
  assert.equal(st.vigenteHasta, null);
  const viejo = F.escalaVigente('2026-01-15', s);
  assert.equal(viejo.vencida, false);
  assert.equal(viejo.filas[0].vigenteDesde, '2026-08-01');
  assert.equal(F.escalaVigente('2027-03-01', base('monotributo', 'solo')).vencida, true);
});

test('Ingresos Brutos unificado por provincia: sale solo de la tabla; sin tabla, se carga a mano', () => {
  let s = base('monotributo', 'solo');
  const id = s.partners[0].id;
  s = F.setSocio(s, id, { categoria: 'A', regimenIIBB: 'unificado', provincia: 'BA' }).state;
  const p = () => s.partners[0];
  assert.equal(F.cuotaIIBB(p(), '2026-12-01', s), 10010, 'venta de bienes en Buenos Aires');
  assert.equal(F.pagoMensualMonotributo(p(), '2026-12-01', s), 49527.18 + 10010);
  s = F.setSocio(s, id, { actividadFiscal: 'servicios', provincia: 'CABA' }).state;
  assert.equal(F.cuotaIIBB(p(), '2026-12-01', s), 30025);
  assert.equal(F.setSocio(s, id, { provincia: 'SF' }).ok, false, 'Santa Fe no tiene unificado');
  s = F.setSocio(s, id, { provincia: 'MZA' }).state;
  assert.equal(F.hasIibbTable('MZA', s), false);
  assert.equal(F.cuotaIIBB(p(), '2026-12-01', s), null);
  s = F.setSocio(s, id, { cuotaIIBBMensual: '15.000' }).state;
  assert.equal(F.cuotaIIBB(p(), '2026-12-01', s), 15000);
  // Llega la tabla de Mendoza por actualización: se usa sola desde su fecha
  const filas = 'ABCDEFGHIJK'.split('').map((c, i) => ({ categoria: c, servicios: 10000 + i * 1000, productos: 9000 + i * 1000 }));
  const r = F.applyTablesUpdate(s, { vigenteDesde: '2027-02-01', fuente: 'ATM Mendoza', iibb: [{ provincia: 'MZA', filas }] });
  assert.ok(r.ok, r.error);
  assert.equal(F.cuotaIIBB(r.state.partners[0], '2027-03-01', r.state), 10000);
  assert.match(F.validateUpdate({ vigenteDesde: '2027-02-01', fuente: 'x', iibb: [{ provincia: 'XX', filas }] }), /desconocida/);
});
