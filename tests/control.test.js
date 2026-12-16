const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const S = require('../src/logic/stock.js');
const X = require('../src/logic/caja.js');
const D = require('../src/logic/deposito.js');
const V = require('../src/logic/devoluciones.js');
const CP = require('../src/logic/compras.js');
const Q = require('../src/logic/control.js');

// Datos inventados.
function base() {
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo', ships: true } };
  s = C.setOpening(s, 'acc_efectivo', 100000).state;
  s = S.addArticle(s, { name: 'Remera', cost: 5000, priceMode: 'precio', price: 10000, initialQty: 10 }).state;
  s = S.addArticle(s, { name: 'Buzo', cost: 12000, priceMode: 'precio', price: 25000, initialQty: 5 }).state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  return s;
}
const art = (s, n) => s.articles.find(a => a.name === n);
const sale = (s, date, lines, today) => { const r = R.createRemito(s, { date, clientId: s.clients[0].id, lines, today }); return { remito: r.remito, state: S.applyRemito(r.state, r.remito) }; };

test('control: anulados con motivo, pagos y vuelta al stock; modificados con antes y después', () => {
  let s = base();
  let a = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 2)]); s = a.state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: s.clients[0].id, accountId: 'acc_efectivo', amount: 5000 }).state;
  let r = R.annulRemito(s, a.remito.id, { date: '2026-12-05', reason: 'Error de carga' }); assert.ok(r.ok, r.error);
  s = S.revertRemito(r.state, a.remito, '2026-12-05');
  let b = sale(s, '2026-12-03', [S.lineFromArticle(art(s, 'Remera'), 3)]); s = b.state;
  r = V.correctRemito(s, b.remito.id, { lines: [S.lineFromArticle(art(s, 'Remera'), 2)], date: '2026-12-04', reason: 'Sacó una' }); assert.ok(r.ok, r.error); s = r.state;
  const q = Q.report(s, '2026-12-01', '2026-12-31');
  assert.strictEqual(q.anulados.length, 1);
  assert.strictEqual(q.anulados[0].reason, 'Error de carga');
  assert.strictEqual(q.anulados[0].paid, 5000);
  assert.strictEqual(q.anulados[0].backToStock, true);
  assert.deepStrictEqual(q.anuladosPorMotivo.map(x => [x.key, x.count, x.amount]), [['Error de carga', 1, 20000]]);
  assert.strictEqual(q.modificados.length, 1);
  assert.strictEqual(q.modificados[0].fromTotal, 30000);
  assert.strictEqual(q.modificados[0].toTotal, 20000);
  assert.strictEqual(q.modificados[0].diff, -10000);
  // Fuera del período no aparecen
  assert.strictEqual(Q.report(s, '2026-11-01', '2026-11-30').anulados.length, 0);
});

test('control: ajustes de arqueo con lo esperado y lo contado; borrados con su detalle', () => {
  let s = base();
  let r = X.cashCount(s, { date: '2026-12-06', accountId: 'acc_efectivo', counted: 95000 }); assert.ok(r.ok, r.error); s = r.state;
  r = X.registerEgreso(s, { date: '2026-12-06', family: 'variables', detail: 'Taxi', accountId: 'acc_efectivo', amount: 3000 }); assert.ok(r.ok, r.error); s = r.state;
  const id = s.movements[s.movements.length - 1].id;
  s = X.deleteMovement(s, id).state;
  const today = C.isoDate(new Date());
  const q = Q.report(s, '2026-12-01', today > '2026-12-31' ? today : '2026-12-31');
  assert.strictEqual(q.ajustes.length, 1);
  assert.strictEqual(q.ajustes[0].origen, 'Arqueo');
  assert.strictEqual(q.ajustes[0].expected, 100000);
  assert.strictEqual(q.ajustes[0].counted, 95000);
  assert.strictEqual(q.faltantes, 5000);
  assert.strictEqual(q.borrados.length, 1);
  assert.strictEqual(q.borrados[0].detail, 'Taxi');
  assert.strictEqual(q.borrados[0].date, '2026-12-06');
  assert.strictEqual(q.borrados[0].full, true);
});

test('control: baja directa de mercadería con motivo y costo; conteo; por motivo', () => {
  let s = base();
  assert.strictEqual(S.writeOff(s, { articleId: art(s, 'Buzo').id, qty: 1, date: '2026-12-07' }).ok, false);
  assert.strictEqual(S.writeOff(s, { articleId: art(s, 'Buzo').id, qty: 0, date: '2026-12-07', reason: 'Rotura' }).ok, false);
  let r = S.writeOff(s, { articleId: art(s, 'Buzo').id, qty: 2, date: '2026-12-07', reason: 'Rotura' }); assert.ok(r.ok, r.error); s = r.state;
  assert.strictEqual(S.stockOf(s, art(s, 'Buzo').id), 3);
  r = S.applyCount(s, { date: '2026-12-08', counts: { [art(s, 'Remera').id]: 9 }, reason: 'Pérdida o robo' }); assert.ok(r.ok, r.error); s = r.state;
  const q = Q.report(s, '2026-12-01', '2026-12-31');
  assert.strictEqual(q.bajas.length, 2);
  assert.strictEqual(q.bajasValor, 24000 + 5000);
  assert.deepStrictEqual(q.bajasPorMotivo.map(x => x.key).sort(), ['Pérdida o robo', 'Rotura']);
  assert.strictEqual(q.bajas.find(x => x.reason === 'Rotura').how, 'Baja directa');
});

test('control: precio de lista guardado en el renglón; descuentos; remitos en cero; cambios de costo', () => {
  let s = base();
  const ln = S.lineFromArticle(art(s, 'Remera'), 2);
  assert.strictEqual(ln.listPrice, 10000);
  let x = sale(s, '2026-12-09', [{ ...ln, price: 8000 }]); s = x.state;
  assert.strictEqual(s.remitos[0].items[0].listPrice, 10000);
  // Un remito importado sin importe
  s = { ...s, remitos: [...s.remitos, { id: 'rem_x', number: 'R-9', source: 'importado', date: '2026-12-09', clientId: s.clients[0].id, units: 1, total: 0, items: [], status: 'vigente', history: [] }] };
  let r = CP.applyCostUpdate(s, art(s, 'Buzo').id, 14000); assert.ok(r.ok, r.error); s = r.state;
  const q = Q.report(s, '2026-12-01', '2099-12-31');
  assert.strictEqual(q.bajoLista.length, 1);
  assert.strictEqual(q.bajoLista[0].discount, 4000);
  assert.strictEqual(q.enCero.length, 1);
  assert.strictEqual(q.precios.length, 1);
  assert.strictEqual(q.precios[0].fromCost, 12000);
  assert.strictEqual(q.precios[0].toCost, 14000);
  assert.strictEqual(q.precios[0].source, 'Compra');
});

test('control: envíos cancelados con fecha y cargas con fecha vieja', () => {
  let s = base();
  let x = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 1)], '2026-12-02'); s = x.state;
  let r = D.createShipment(s, { clientId: s.clients[0].id, remitoIds: [x.remito.id], date: '2026-12-02' });
  assert.ok(r.ok, r.error);
  {
    s = r.state;
    const sh = s.shipments[0];
    r = D.cancelShipment(s, sh.id, { date: '2026-12-03', reason: 'La cliente no lo quiere' }); assert.ok(r.ok, r.error); s = r.state;
    const q = Q.report(s, '2026-12-01', '2026-12-31');
    assert.strictEqual(q.cancelados.length, 1);
    assert.strictEqual(q.cancelados[0].reason, 'La cliente no lo quiere');
  }
  // Remito hecho el 10 con fecha del 2: aparece como cargado tarde
  s = R.createRemito(s, { date: '2026-12-02', clientId: s.clients[0].id, units: 1, total: 1000, today: '2026-12-10' }).state;
  const q2 = Q.report(s, '2026-12-01', '2026-12-31');
  assert.ok(q2.late.some(l => l.days === 8 && /^Remito/.test(l.what)));
});
