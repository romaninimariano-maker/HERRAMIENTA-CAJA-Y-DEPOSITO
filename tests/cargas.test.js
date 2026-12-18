// Cargas por ciclo: se acumula y al final se genera el remito. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const S = require('../src/logic/stock.js');
const X = require('../src/logic/caja.js');
const G = require('../src/logic/cargas.js');

function base() {
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  s = S.addArticle(s, { name: 'Remera', cost: 5000, priceMode: 'precio', price: 10000, initialQty: 10 }).state;
  s = S.addArticle(s, { name: 'Buzo', cost: 12000, priceMode: 'precio', price: 25000, initialQty: 5 }).state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  s = K.addClient(s, { name: 'Bea Inventada' }).state;
  return s;
}
const art = (s, n) => s.articles.find(a => a.name === n);
const ln = (s, n, q, day) => ({ ...S.lineFromArticle(art(s, n), q), addedOn: day });

test('la carga aparta stock, se suma en otro día y no es deuda', () => {
  let s = base(); const ana = s.clients[0].id;
  let r = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 3)], today: '2026-12-02' }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 7);
  const c1 = G.openFor(s, ana);
  // Otro día: se abre la misma carga y se suma un buzo.
  r = G.saveCarga(s, { clientId: ana, lines: [...c1.lines, ln(s, 'Buzo', 2)], today: '2026-12-05' }); s = r.state;
  assert.strictEqual(s.cargas.length, 1);
  const c2 = G.openFor(s, ana);
  assert.deepStrictEqual(c2.lines.map(l => [l.desc, l.addedOn]), [['Remera', '2026-12-02'], ['Buzo', '2026-12-05']]);
  assert.strictEqual(c2.startDate, '2026-12-02');
  assert.deepStrictEqual(G.totals(c2), { units: 5, total: 80000 });
  assert.strictEqual(S.stockOf(s, art(s, 'Buzo').id), 3);
  assert.strictEqual(G.reservedIn(s, c2.id, art(s, 'Remera').id), 3);
  assert.strictEqual(X.clientAccount(s, ana).debt, 0);
  // Sacar un renglón devuelve el stock.
  s = G.saveCarga(s, { clientId: ana, lines: [c2.lines[1]], today: '2026-12-06' }).state;
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 10);
  assert.strictEqual(G.saveCarga(s, { clientId: ana, lines: [], today: '2026-12-06' }).ok, false);
});

test('generar el remito: cierra la carga, el stock queda bien una sola vez y pasa a deuda', () => {
  let s = base(); const ana = s.clients[0].id;
  s = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 3), ln(s, 'Buzo', 1)], today: '2026-12-02' }).state;
  const cg = G.openFor(s, ana);
  s = G.closeCarga(s, cg.id);
  const r = R.createRemito(s, { date: '2026-12-10', clientId: ana, lines: cg.lines }); assert.ok(r.ok);
  s = S.applyRemito(r.state, r.remito);
  assert.strictEqual(G.openFor(s, ana), null);
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 7);
  assert.strictEqual(S.stockOf(s, art(s, 'Buzo').id), 4);
  assert.strictEqual(X.clientAccount(s, ana).debt, 55000);
});

test('borrar la carga devuelve el stock; aviso por días general y del cliente', () => {
  let s = base(); const [ana, bea] = s.clients.map(c => c.id);
  s = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 2)], today: '2026-12-01' }).state;
  s = G.saveCarga(s, { clientId: bea, lines: [ln(s, 'Buzo', 1)], today: '2026-12-10' }).state;
  let l = G.listOpen(s, '2026-12-20');
  assert.deepStrictEqual(l.map(x => [x.name, x.days, x.limit, x.overdue]), [['Ana Inventada', 19, 15, true], ['Bea Inventada', 10, 15, false]]);
  s = G.setClientDays(s, bea, '7').state;
  s = C.setAlert(s, 'cargaDays', 30).state;
  l = G.listOpen(s, '2026-12-20');
  // las que pasaron los días van primero
  assert.deepStrictEqual(l.map(x => [x.name, x.limit, x.overdue]), [['Bea Inventada', 7, true], ['Ana Inventada', 30, false]]);
  assert.strictEqual(G.setClientDays(s, bea, '0').ok, false);
  s = G.deleteCarga(s, G.openFor(s, ana).id).state;
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 10);
  assert.strictEqual(s.cargas.length, 1);
});

test('monto cargado por día, sumando todos los clientes', () => {
  let s = base(); const [ana, bea] = s.clients.map(c => c.id);
  s = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 2)], today: '2026-12-15' }).state;
  s = G.saveCarga(s, { clientId: bea, lines: [ln(s, 'Buzo', 1)], today: '2026-12-15' }).state;
  const cg = G.openFor(s, ana);
  s = G.saveCarga(s, { clientId: ana, lines: [...cg.lines, { ...ln(s, 'Remera', 1), disc: '20' }], today: '2026-12-16' }).state;
  const d = G.byDay(s);
  const rem = art(s, 'Remera').price, buzo = art(s, 'Buzo').price;
  assert.deepStrictEqual(d.map(x => x.date), ['2026-12-16', '2026-12-15']);
  assert.strictEqual(d[0].total, rem * 0.8);
  assert.strictEqual(d[1].total, rem * 2 + buzo);
  assert.strictEqual(d[1].units, 3);
});

test('la carga reserva su número de remito desde el primer día', () => {
  let s = base(); const [ana, bea] = s.clients.map(c => c.id);
  s = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 1)], today: '2026-12-01' }).state;
  const n1 = G.openFor(s, ana).number;
  assert.strictEqual(n1, 'R 0001-00000001');
  // Un remito común que sale mientras tanto toma el siguiente.
  let r = R.createRemito(s, { date: '2026-12-02', clientId: bea, total: '5000' }); s = r.state;
  assert.strictEqual(r.remito.number, 'R 0001-00000002');
  // Sumar a la carga otro día no cambia el número.
  s = G.saveCarga(s, { clientId: ana, lines: [...G.openFor(s, ana).lines, ln(s, 'Buzo', 1)], today: '2026-12-03' }).state;
  assert.strictEqual(G.openFor(s, ana).number, n1);
  assert.deepStrictEqual(R.missingNumbers(s), []);
  // Al generar el remito, sale con el número de la carga y la numeración no se mueve.
  const cg = G.openFor(s, ana); s = G.closeCarga(s, cg.id);
  r = R.createRemito(s, { date: '2026-12-05', clientId: ana, lines: cg.lines, number: cg.number }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(r.remito.number, n1); assert.strictEqual(r.remito.cargaNumber, n1);
  assert.strictEqual(s.remitoNumbering.next, 3);
  // Una carga que se borra deja su número como remito anulado: no queda un hueco.
  s = G.saveCarga(s, { clientId: bea, lines: [ln(s, 'Remera', 1)], today: '2026-12-06' }).state;
  const n3 = G.openFor(s, bea).number; assert.strictEqual(n3, 'R 0001-00000003');
  s = R.createRemito(s, { date: '2026-12-06', clientId: ana, total: '1000' }).state; // el 4
  s = G.deleteCarga(s, G.openFor(s, bea).id, { today: '2026-12-07' }).state;
  const anul = R.findByNumber(s, n3);
  assert.strictEqual(anul.status, 'anulado'); assert.strictEqual(anul.total, 0);
  assert.deepStrictEqual(R.missingNumbers(s), []);
  assert.strictEqual(X.clientAccount(s, bea).debt, 5000);
});

test('buscar una carga por cliente, sin tildes, por número o por código', () => {
  let s = base(); const [ana, bea] = s.clients.map(c => c.id);
  s = G.saveCarga(s, { clientId: ana, lines: [ln(s, 'Remera', 2)], today: '2026-12-01' }).state;
  s = G.saveCarga(s, { clientId: bea, lines: [ln(s, 'Buzo', 1)], today: '2026-12-02' }).state;
  const l = G.listOpen(s, '2026-12-05');
  const names = q => G.search(l, q, s).map(x => x.name);
  assert.deepStrictEqual(names(''), ['Ana Inventada', 'Bea Inventada']);
  assert.deepStrictEqual(names('bea'), ['Bea Inventada']);
  assert.deepStrictEqual(names('ÁNA inv'), ['Ana Inventada']);
  assert.deepStrictEqual(names('buzo'), ['Bea Inventada']);
  assert.deepStrictEqual(names('nadie'), []);
  const nb = G.openFor(s, bea).number;
  if (nb) {
    assert.deepStrictEqual(names(nb), ['Bea Inventada']);
    const last = Number(String(nb).match(/(\d+)\D*$/)[1]);
    assert.ok(names(String(last)).includes('Bea Inventada'));
  }
});
