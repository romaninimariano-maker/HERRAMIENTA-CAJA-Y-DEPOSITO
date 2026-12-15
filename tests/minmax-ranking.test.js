// Mínimo/máximo, reposición y ranking de más vendidos. Datos inventados.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const S = require('../src/logic/stock.js');
const P = require('../src/logic/reportes.js');
const PV = require('../src/logic/proveedores.js');

function base() {
  let s = C.emptyState('2026-12-01');
  s = { ...s, business: { ...s.business, fiscal: 'monotributo' } };
  const ro = S.addRubro(s, 'Ropa'); s = ro.state;
  const ac = S.addRubro(s, 'Accesorios'); s = ac.state;
  s = PV.addSupplier(s, { name: 'Proveedor Uno' }).state;
  const pv = s.suppliers[0].id;
  s = S.addArticle(s, { name: 'Remera', rubroId: ro.rubro.id, supplierId: pv, cost: 5000, priceMode: 'precio', price: 10000, initialQty: 10 }).state;
  s = S.addArticle(s, { name: 'Buzo', rubroId: ro.rubro.id, cost: 12000, priceMode: 'precio', price: 25000, initialQty: 5 }).state;
  s = S.addArticle(s, { name: 'Aros', rubroId: ac.rubro.id, priceMode: 'precio', price: 3000, initialQty: 20 }).state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  return { s, ro: ro.rubro.id, ac: ac.rubro.id };
}
const art = (s, n) => s.articles.find(a => a.name === n);
const sale = (s, date, lines) => { const r = R.createRemito(s, { date, clientId: s.clients[0].id, lines }); return S.applyRemito(r.state, r.remito); };

test('mínimo y máximo: de a muchos por rubro, estado y validación', () => {
  let { s, ro } = base();
  assert.strictEqual(S.setLimitsBulk(s, { rubroId: ro, min: '5', max: '2' }).ok, false);
  assert.strictEqual(S.setLimitsBulk(s, { rubroId: ro }).ok, false);
  const r = S.setLimitsBulk(s, { rubroId: ro, min: '6', max: '12' }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(r.count, 2);
  assert.deepStrictEqual([art(s, 'Remera').minStock, art(s, 'Remera').maxStock, art(s, 'Aros').minStock], [6, 12, null]);
  assert.strictEqual(S.stockStatus(art(s, 'Remera'), 10), 'ok');
  assert.strictEqual(S.stockStatus(art(s, 'Buzo'), 5), 'bajo');
  assert.strictEqual(S.stockStatus(art(s, 'Remera'), 13), 'sobre');
  assert.strictEqual(S.stockStatus(art(s, 'Remera'), 0), 'sin');
  assert.strictEqual(S.updateArticle(s, art(s, 'Remera').id, { maxStock: '3' }).ok, false);
  // Solo el máximo: el mínimo queda como estaba.
  s = S.setLimitsBulk(s, { rubroId: ro, max: '20' }).state;
  assert.deepStrictEqual([art(s, 'Buzo').minStock, art(s, 'Buzo').maxStock], [6, 20]);
});

test('reposición: lo que está en el mínimo o menos, cuánto pedir y costo, por proveedor', () => {
  let { s, ro } = base();
  s = S.setLimitsBulk(s, { rubroId: ro, min: '5', max: '12' }).state;
  s = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 7)]);
  const rp = S.reposicion(s);
  assert.deepStrictEqual(rp.rows.map(x => [x.article.name, x.qty, x.pedir, x.costo, x.supplier]), [['Remera', 3, 9, 45000, 'Proveedor Uno'], ['Buzo', 5, 7, 84000, 'Sin proveedor']]);
  assert.strictEqual(rp.costo, 129000);
  assert.deepStrictEqual(rp.groups.map(g => g.supplier), ['Proveedor Uno', 'Sin proveedor']);
});

test('importar con columnas de mínimo y máximo', () => {
  const rows = [['Código', 'Descripción', 'Cantidad', 'Stock mínimo', 'Stock máximo'], ['X1', 'Pollera', 4, 2, 8]];
  const d = S.detectColumns(rows);
  assert.deepStrictEqual([d.columns.qty, d.columns.minStock, d.columns.maxStock], [2, 3, 4]);
  const st = C.emptyState('2026-12-01');
  const s = S.applyImport(st, S.planImport(st, rows, d.headerRow, d.columns), { date: '2026-12-01' }).state;
  assert.deepStrictEqual([s.articles[0].minStock, s.articles[0].maxStock], [2, 8]);
});

test('ranking: más vendidos por unidades y por pesos, y los que más ganancia dejan', () => {
  let { s, ac } = base();
  s = sale(s, '2026-12-02', [S.lineFromArticle(art(s, 'Remera'), 3), S.lineFromArticle(art(s, 'Aros'), 8)]);
  s = sale(s, '2026-12-03', [S.lineFromArticle(art(s, 'Buzo'), 2), S.lineFromArticle(art(s, 'Remera'), 1)]);
  const tp = P.topArticles(s, '2026-12-01', '2026-12-31');
  assert.deepStrictEqual(tp.byUnits.map(x => [x.name, x.qty]), [['Aros', 8], ['Remera', 4], ['Buzo', 2]]);
  assert.deepStrictEqual(tp.byRevenue.map(x => x.name), ['Buzo', 'Remera', 'Aros']);
  assert.deepStrictEqual(tp.byGain.map(x => [x.name, x.gain, x.margin]), [['Buzo', 26000, 52], ['Remera', 20000, 50]]);
  assert.strictEqual(tp.noCost, 1);
  assert.deepStrictEqual(P.topArticles(s, '2026-12-01', '2026-12-31', { rubroId: ac }).byUnits.map(x => x.name), ['Aros']);
  assert.strictEqual(P.topArticles(s, '2026-11-01', '2026-11-30').byUnits.length, 0);
});
