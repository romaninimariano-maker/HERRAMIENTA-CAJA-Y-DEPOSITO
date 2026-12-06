const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const S = require('../src/logic/stock.js');
const X = require('../src/logic/caja.js');
const D = require('../src/logic/deposito.js');
const V = require('../src/logic/devoluciones.js');
const P = require('../src/logic/reportes.js');

function base() {
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  s = C.setOpening(s, 'acc_efectivo', 0).state;
  s = S.addArticle(s, { name: 'Remera', cost: 5000, priceMode: 'precio', price: 10000, initialQty: 10 }).state;
  s = S.addArticle(s, { name: 'Buzo', cost: 12000, priceMode: 'precio', price: 25000, initialQty: 5 }).state;
  s = S.addArticle(s, { name: 'Gorra', cost: 2000, priceMode: 'precio', price: 5000, initialQty: 5 }).state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  return s;
}
const art = (s, n) => s.articles.find(a => a.name === n);
const sale = (s, date, lines) => { const r = R.createRemito(s, { date, clientId: s.clients[0].id, lines }); return { remito: r.remito, state: S.applyRemito(r.state, r.remito) }; };

test('corregir remito con detalle: mismo número, vuelve al stock, la deuda baja, queda historia', () => {
  let s = base();
  let x = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 3)]); s = x.state;
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 7);
  const r = V.correctRemito(s, x.remito.id, { lines: [S.lineFromArticle(art(s, 'Remera'), 2)], date: '2026-12-03', reason: 'La cliente pidió sacar una' });
  assert.ok(r.ok, r.error); s = r.state;
  assert.deepStrictEqual([r.remito.number, r.remito.total, r.remito.units], [x.remito.number, 20000, 2]);
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 8);
  assert.strictEqual(X.clientAccount(s, s.clients[0].id).debt, 20000);
  const h = r.remito.history[r.remito.history.length - 1];
  assert.deepStrictEqual([h.from.total, h.to.total], [30000, 20000]);
});

test('corregir: si ya pagó de más, la diferencia queda a favor; no se corrige si ya salió', () => {
  let s = base();
  let x = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 3)]); s = x.state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: s.clients[0].id, accountId: 'acc_efectivo', amount: '30.000' }).state;
  s = V.correctRemito(s, x.remito.id, { lines: [S.lineFromArticle(art(s, 'Remera'), 2)], date: '2026-12-03' }).state;
  assert.strictEqual(X.clientAccount(s, s.clients[0].id).credit, 10000);
  const sh = D.createShipment(s, { clientId: s.clients[0].id, remitoIds: [x.remito.id], date: '2026-12-03' }); s = sh.state;
  s = { ...s, shipments: s.shipments.map(z => ({ ...z, status: 'en_camino' })) };
  assert.strictEqual(V.correctRemito(s, x.remito.id, { lines: [S.lineFromArticle(art(s, 'Remera'), 1)] }).ok, false);
});

test('remito importado sin detalle: se corrige total y unidades; la reimportación no lo pisa', () => {
  let s = base();
  s = { ...s, remitos: [...s.remitos, { id: 'ri', number: '0001-00000123', source: 'importado', date: '2026-12-02', clientId: s.clients[0].id, clientName: 'Ana Inventada', units: 3, total: 30000, neto: 30000, iva: 0, items: [], status: 'vigente', history: [] }] };
  const r = V.correctRemito(s, 'ri', { total: '20.000', units: 2, date: '2026-12-03' }); assert.ok(r.ok, r.error); s = r.state;
  assert.deepStrictEqual([r.remito.total, r.remito.units, r.remito.corrected], [20000, 2, true]);
  const plan = R.planRemitoImport(s, [['Fecha', 'Remito', 'Cliente', 'Importe', 'Unidades'], ['02/12/2026', '0001-00000123', 'Ana Inventada', '30000', '3']], 0, { date: 0, number: 1, clientName: 2, total: 3, units: 4 });
  assert.strictEqual(plan.summary.corrected, 1);
  s = R.applyRemitoImport(s, plan).state;
  assert.strictEqual(s.remitos.find(x => x.id === 'ri').total, 20000);
});

test('devolución: precio del remito, entra al stock, saldo a favor; resta ventas y rentabilidad; se usa en el próximo remito', () => {
  let s = base();
  const id = s.clients[0].id;
  let x = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 3), S.lineFromArticle(art(s, 'Buzo'), 1)]); s = x.state; // 55.000
  s = X.registerCobro(s, { date: '2026-12-02', clientId: id, accountId: 'acc_efectivo', amount: '55.000' }).state;
  const d = V.returnGoods(s, { date: '2026-12-04', clientId: id, items: [{ articleId: art(s, 'Remera').id, qty: 2 }] });
  assert.ok(d.ok, d.error); s = d.state;
  assert.strictEqual(d.amount, 20000);
  assert.strictEqual(S.stockOf(s, art(s, 'Remera').id), 9);
  assert.strictEqual(X.clientAccount(s, id).credit, 20000);
  // Próximo remito de 35.000: el saldo se aplica a ese remito; a Caja entran 15.000
  x = sale(s, '2026-12-05', [S.lineFromArticle(art(s, 'Buzo'), 1), S.lineFromArticle(art(s, 'Remera'), 1)]); s = x.state;
  s = X.applyCredit(s, { date: '2026-12-05', clientId: id, remitoId: x.remito.id }).state;
  assert.strictEqual(X.remitoBalance(s, x.remito).due, 15000);
  s = X.registerCobro(s, { date: '2026-12-05', clientId: id, accountId: 'acc_efectivo', amount: '15.000' }).state;
  const v = P.sales(s, '2026-12-01', '2026-12-31');
  assert.deepStrictEqual([v.total, v.returns, v.count], [70000, 20000, 2]);
  const g = P.grossProfit(s, '2026-12-01', '2026-12-31');
  // Vendido neto: 55.000 + 35.000 − 20.000 = 70.000; costo: 3·5.000+12.000+12.000+5.000 − 2·5.000 = 34.000
  assert.deepStrictEqual([g.revenue, g.cost, g.gain], [70000, 34000, 36000]);
});

test('saldo a favor: vence según la configuración, aviso y baja', () => {
  let s = base();
  const id = s.clients[0].id;
  s = { ...s, policy: { ...(s.policy || {}), refunds: 'saldo', creditDays: 30 } };
  s = X.registerReturn(s, { date: '2026-11-01', clientId: id, amount: '20.000', reason: 'Devolución' }).state;
  let st = X.creditStatus(s, id, '2026-11-28');
  assert.deepStrictEqual([st.total, st.soon, st.expired], [20000, 20000, 0]);
  st = X.creditStatus(s, id, '2026-12-05');
  assert.strictEqual(st.expired, 20000);
  s = X.writeOffCredit(s, { date: '2026-12-05', clientId: id }).state;
  assert.strictEqual(X.clientAccount(s, id).credit, 0);
});

test('cambio: mismo código no mueve nada; otro artículo: devolución + remito pagado con el saldo', () => {
  let s = base();
  const id = s.clients[0].id;
  let x = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 1)]); s = x.state;
  s = X.registerCobro(s, { date: '2026-12-02', clientId: id, accountId: 'acc_efectivo', amount: '10.000' }).state;
  let r = V.exchange(s, { date: '2026-12-03', clientId: id, inItems: [{ articleId: art(s, 'Remera').id, qty: 1 }], outItems: [{ articleId: art(s, 'Remera').id, qty: 1 }] });
  assert.strictEqual(r.kind, 'mismo'); assert.strictEqual(r.state.remitos.length, 1); assert.strictEqual(S.stockOf(r.state, art(s, 'Remera').id), 9);
  // Remera (10.000) por Gorra (5.000): queda 5.000 a favor
  r = V.exchange(s, { date: '2026-12-03', clientId: id, inItems: [{ articleId: art(s, 'Remera').id, qty: 1 }], outItems: [{ articleId: art(s, 'Gorra').id, qty: 1 }] });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.diff, -5000);
  assert.strictEqual(X.clientAccount(r.state, id).credit, 5000);
  assert.strictEqual(X.clientAccount(r.state, id).debt, 0);
  assert.deepStrictEqual([S.stockOf(r.state, art(s, 'Remera').id), S.stockOf(r.state, art(s, 'Gorra').id)], [10, 4]);
  // Remera por Buzo (25.000): debe 15.000
  r = V.exchange(s, { date: '2026-12-03', clientId: id, inItems: [{ articleId: art(s, 'Remera').id, qty: 1 }], outItems: [{ articleId: art(s, 'Buzo').id, qty: 1 }] });
  assert.strictEqual(X.clientAccount(r.state, id).debt, 15000);
});

test('devolución con deuda: se descuenta de lo más viejo; resumen de cuenta', () => {
  let s = base();
  const id = s.clients[0].id;
  s = { ...s, business: { ...s.business, name: 'Tienda Inventada' } };
  let a = sale(s, '2026-11-20', [S.lineFromArticle(art(s, 'Buzo'), 1)]); s = a.state;          // 25.000 (viejo)
  let b = sale(s, '2026-12-01', [S.lineFromArticle(art(s, 'Remera'), 2)]); s = b.state;        // 20.000 (nuevo)
  const d = V.returnGoods(s, { date: '2026-12-03', clientId: id, items: [{ articleId: art(s, 'Remera').id, qty: 1 }] });
  s = d.state;
  assert.strictEqual(d.applied, 10000);
  assert.deepStrictEqual([X.remitoBalance(s, a.remito).due, X.remitoBalance(s, b.remito).due], [15000, 20000]);
  assert.deepStrictEqual([X.clientAccount(s, id).debt, X.clientAccount(s, id).credit], [35000, 0]);
  s = X.registerCobro(s, { date: '2026-12-05', clientId: id, accountId: 'acc_efectivo', amount: '15.000' }).state;
  const st = X.accountStatement(s, id, '2026-12-06');
  assert.deepStrictEqual(st.unpaid.map(u => u.due), [20000]);
  assert.strictEqual(st.debt, 20000);
  const txt = X.statementText(s, id, '2026-12-06', { alias: 'tienda.inventada' });
  assert.match(txt, /Devolución: Remera: −\$ 10\.000/);
  assert.match(txt, /Pago: −\$ 15\.000/);
  assert.match(txt, /Total que debés: \$ 20\.000/);
  assert.match(txt, /alias tienda\.inventada/);
  // Devuelve más de lo que debe: cubre la deuda y el resto queda a favor
  const e = V.returnGoods(s, { date: '2026-12-06', clientId: id, items: [{ articleId: art(s, 'Remera').id, qty: 2 }, { articleId: art(s, 'Buzo').id, qty: 1 }] });
  assert.deepStrictEqual([X.clientAccount(e.state, id).debt, X.clientAccount(e.state, id).credit], [0, 25000]);
  assert.match(X.statementText(e.state, id, '2026-12-06'), /al día[\s\S]*25\.000 a favor/);
});
