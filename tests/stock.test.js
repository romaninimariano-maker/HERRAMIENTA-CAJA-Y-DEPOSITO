const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const S = require('../src/logic/stock.js');
const PV = require('../src/logic/proveedores.js');

const base = () => C.emptyState('2026-12-01');

test('precio de venta armado con recargo y rentabilidad bruta', () => {
  assert.strictEqual(S.priceFromMarkup(10000, 80), 18000);
  assert.deepStrictEqual(S.margin(10000, 18000), { gain: 8000, markup: 80, margin: 44.4 });
  assert.deepStrictEqual(S.margin(null, 18000), { gain: null, markup: null, margin: null });
});

test('artículo: código automático, rubro y proveedor opcionales, stock inicial', () => {
  let s = base();
  const rb = S.addRubro(s, 'Remeras'); s = rb.state;
  assert.strictEqual(S.addRubro(s, 'remeras').existed, true);
  let r = S.addArticle(s, { name: 'Remera lisa negra M', rubroId: rb.rubro.id, cost: '10.000', markup: 80, barcode: '7790000000017', initialQty: 12 }, '2026-12-01');
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.article.code, 'A-0001');
  assert.strictEqual(r.article.price, 18000);
  assert.strictEqual(r.article.supplierId, null);
  s = r.state;
  assert.strictEqual(S.stockOf(s, r.article.id), 12);
  assert.strictEqual(S.findByCode(s, '7790000000017').id, r.article.id);
  assert.strictEqual(S.findByCode(s, 'a-0001').id, r.article.id);
  assert.strictEqual(S.addArticle(s, { name: 'Otra', barcode: '7790000000017' }).ok, false);
  assert.strictEqual(S.addArticle(s, { name: '' }).ok, false);
  // Precio puesto a mano
  r = S.updateArticle(s, r.article.id, { priceMode: 'precio', price: '20.000' });
  assert.strictEqual(r.state.articles[0].price, 20000);
  // Con proveedor
  const p = PV.addSupplier(s, { name: 'Textil Inventada' }); s = p.state;
  r = S.addArticle(s, { name: 'Buzo', supplierId: p.supplier.id, cost: 20000, priceMode: 'precio', price: 35000 });
  assert.ok(r.ok); assert.strictEqual(r.article.code, 'A-0002');
  assert.strictEqual(S.removeRubro(s, rb.rubro.id).ok, false);
});

test('conteo de stock: diferencia y ajuste con motivo; resumen y stock bajo', () => {
  let s = base();
  let a = S.addArticle(s, { name: 'Remera', cost: 10000, priceMode: 'precio', price: 18000, initialQty: 10, minStock: 3 }); s = a.state;
  let b = S.addArticle(s, { name: 'Pantalón', cost: 20000, priceMode: 'precio', price: 30000, initialQty: 2, minStock: 3 }); s = b.state;
  s = S.addMove(s, { articleId: a.article.id, qty: -4, kind: 'venta' }).state;
  assert.strictEqual(S.stockOf(s, a.article.id), 6);
  const counts = { [a.article.id]: 5, [b.article.id]: 2 };
  assert.deepStrictEqual(S.countDiff(s, counts).map(x => x.diff), [-1, 0]);
  assert.strictEqual(S.applyCount(s, { date: '2026-12-05', counts }).ok, false);
  const r = S.applyCount(s, { date: '2026-12-05', counts, reason: 'Pérdida o robo' });
  assert.ok(r.ok); assert.strictEqual(r.adjusted, 1);
  s = r.state;
  assert.strictEqual(S.stockOf(s, a.article.id), 5);
  const sm = S.summary(s);
  assert.deepStrictEqual([sm.units, sm.atCost, sm.atPrice, sm.potentialGain], [7, 90000, 150000, 60000]);
  assert.strictEqual(sm.low.length, 1);
  assert.strictEqual(S.removeArticle(s, a.article.id).ok, false);
  assert.strictEqual(S.search(s, 'rem')[0].name, 'Remera');
});

test('importar artículos: crea rubros y proveedores, actualiza por código', () => {
  const rows = [['Lista de precios'], ['Código', 'Descripción', 'Rubro', 'Proveedor', 'Stock', 'Costo', 'Precio venta', 'EAN'],
    ['R1', 'Remera lisa', 'Remeras', 'Textil Inventada', 10, 10000, 18000, '7790000000017'],
    ['B1', 'Buzo frisa', 'Buzos', '', 4, '20.000', '35.000', ''],
    ['R1', 'Remera repetida', 'Remeras', '', 1, 1, 1, '']];
  const d = S.detectColumns(rows);
  assert.ok(d.ok);
  let plan = S.planImport(base(), rows, d.headerRow, d.columns);
  assert.deepStrictEqual([plan.summary.added, plan.summary.ignored], [2, 1]);
  let s = S.applyImport(base(), plan, { date: '2026-12-01' }).state;
  assert.strictEqual(s.articles.length, 2);
  assert.strictEqual(s.rubros.length, 2);
  assert.strictEqual(s.suppliers.length, 1);
  assert.strictEqual(s.articles[1].cost, 20000);
  assert.strictEqual(S.stockOf(s, s.articles[0].id), 10);
  // Reimportar con precio nuevo actualiza sin duplicar
  rows[2][6] = 19000;
  plan = S.planImport(s, rows, d.headerRow, d.columns);
  s = S.applyImport(s, plan).state;
  assert.strictEqual(s.articles.length, 2);
  assert.strictEqual(s.articles[0].price, 19000);
});

test('remito con artículos: descuenta stock con el costo del día; anular lo devuelve; devolución suma', () => {
  const R = require('../src/logic/remitos.js');
  const K = require('../src/logic/clients.js');
  let s = base();
  const a = S.addArticle(s, { name: 'Remera', cost: 10000, markup: 80, initialQty: 10 }); s = a.state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  const line = S.lineFromArticle(s.articles[0], 3);
  const r = R.createRemito(s, { date: '2026-12-02', clientId: s.clients[0].id, lines: [line, { desc: 'Bolsa', qty: 1, price: 500 }] });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.remito.total, 54500);
  assert.strictEqual(r.remito.items[0].cost, 10000);
  assert.strictEqual(r.remito.items[1].articleId, undefined);
  s = S.applyRemito(r.state, r.remito);
  assert.strictEqual(S.stockOf(s, a.article.id), 7);
  s = S.revertRemito(s, r.remito, '2026-12-03');
  assert.strictEqual(S.stockOf(s, a.article.id), 10);
  s = S.returnArticles(s, { date: '2026-12-04', items: [{ articleId: a.article.id, qty: 1 }], note: 'Talle' });
  assert.strictEqual(S.stockOf(s, a.article.id), 11);
});

test('la pistola encuentra el código aunque cambien mayúsculas, puntos o guiones', () => {
  const S2 = require('../src/logic/stock.js');
  const C2 = require('../src/logic/core.js');
  let s = C2.emptyState('2026-12-14');
  s = S2.addArticle(s, { name: 'Remera prueba', barcode: 'ALG24.1' }).state;
  assert.ok(S2.findByCode(s, 'alg24.1'));
  assert.ok(S2.findByCode(s, 'ALG-24 1'));
  assert.strictEqual(S2.search(s, 'alg24.1')[0].name, 'Remera prueba');
  assert.strictEqual(S2.addArticle(s, { name: 'Otra', barcode: 'alg24.1' }).ok, false);
});

test('empezar el stock de cero borra artículos, rubros, movimientos y compras, no los remitos', () => {
  const S2 = require('../src/logic/stock.js');
  const C2 = require('../src/logic/core.js');
  let s = C2.emptyState('2026-12-14');
  s = S2.addRubro(s, 'Remeras').state;
  s = S2.addArticle(s, { name: 'Remera prueba', initialQty: '5' }).state;
  s = { ...s, remitos: [{ id: 'r1' }], purchases: [{ id: 'cp1' }], movements: [{ id: 'm1', purchaseId: 'cp1' }, { id: 'm2' }] };
  const r = S2.resetStock(s);
  assert.deepStrictEqual([r.state.articles.length, r.state.rubros.length, r.state.stockMoves.length, r.state.purchases.length, r.state.remitos.length], [0, 0, 0, 0, 1]);
  assert.deepStrictEqual(r.state.movements.map(m => m.id), ['m2']);
  assert.deepStrictEqual(r.removed, { articles: 1, rubros: 1, purchases: 1 });
});

test('resumen de stock filtrado por rubro y proveedor', () => {
  let s = base();
  const ro = S.addRubro(s, 'Ropa'); s = ro.state;
  const ac = S.addRubro(s, 'Accesorios'); s = ac.state;
  const pv = PV.addSupplier(s, { name: 'Proveedor Uno' }); s = pv.state;
  s = S.addArticle(s, { name: 'Pantalón', rubroId: ro.rubro.id, supplierId: pv.supplier.id, cost: '100', price: '200', initialQty: 3 }, '2026-12-01').state;
  s = S.addArticle(s, { name: 'Remera', rubroId: ro.rubro.id, cost: '50', price: '100', initialQty: 2 }, '2026-12-01').state;
  s = S.addArticle(s, { name: 'Aros', rubroId: ac.rubro.id, cost: '10', price: '30', initialQty: 5 }, '2026-12-01').state;
  const all = S.summary(s), r = S.summary(s, { rubroId: ro.rubro.id }), rp = S.summary(s, { rubroId: ro.rubro.id, supplierId: pv.supplier.id });
  assert.deepStrictEqual([all.units, all.atCost, all.atPrice], [10, 450, 950]);
  assert.deepStrictEqual([r.units, r.atCost, r.atPrice, r.potentialGain], [5, 400, 800, 400]);
  assert.deepStrictEqual([rp.units, rp.atCost, rp.atPrice], [3, 300, 600]);
});

test('sin stock no se carga: avisa qué falta (cuenta lo apartado y lo que ya tenía el remito)', () => {
  let s = base();
  let r = S.addArticle(s, { name: 'Taza', cost: '1000', markup: 50, initialQty: 3 }, '2026-12-01'); s = r.state; const a = r.article;
  assert.deepStrictEqual(S.shortages(s, [{ articleId: a.id, qty: '3' }]), []);
  const sh = S.shortages(s, [{ articleId: a.id, qty: '2' }, { articleId: a.id, qty: '2' }]);
  assert.strictEqual(sh.length, 1); assert.strictEqual(sh[0].want, 4); assert.strictEqual(sh[0].have, 3);
  assert.match(S.shortageText(sh), /Taza \(hay 3, querés 4\)/);
  // Lo apartado en la carga propia cuenta como disponible.
  s = S.addMove(s, { articleId: a.id, qty: -2, kind: 'carga', refId: 'cga1' }).state;
  assert.strictEqual(S.shortages(s, [{ articleId: a.id, qty: 3 }], { cargaId: 'cga1' }).length, 0);
  assert.strictEqual(S.shortages(s, [{ articleId: a.id, qty: 3 }]).length, 1);
  // Al corregir un remito, lo que ya tenía vuelve a contar.
  assert.strictEqual(S.shortages(s, [{ articleId: a.id, qty: 4 }], { plus: { [a.id]: 3 } }).length, 0);
  // Renglones escritos a mano no cuentan.
  assert.deepStrictEqual(S.shortages(s, [{ desc: 'Envío', qty: 1, price: 500 }]), []);
});

test('importar: reconoce los ya cargados por descripción, muestra los cambios y la cantidad se elige', () => {
  let s = S.addArticle(base(), { name: 'Cuff Nudo', cost: 1000, priceMode: 'precio', price: 3000, initialQty: 5 }).state;
  s = S.addArticle(s, { name: 'Remera', size: 'M', cost: 5000, priceMode: 'precio', price: 9000, initialQty: 2 }).state;
  const rows = [['Descripción', 'Talle', 'Stock', 'Costo', 'Precio venta'],
    ['CUFF NUDO', '', 3, 1000, 3500],
    ['Remera', 'L', 4, 5000, 9000],
    ['Collar nuevo', '', 7, 800, 2000]];
  const d = S.detectColumns(rows); assert.ok(d.ok);
  let plan = S.planImport(s, rows, d.headerRow, d.columns);
  assert.deepStrictEqual([plan.summary.added, plan.summary.updated], [2, 1]); // la Remera L es otro talle: nueva
  const cuff = plan.items.find(it => it.match);
  assert.strictEqual(cuff.match.by, 'descripción');
  assert.strictEqual(cuff.match.qtyNow, 5);
  assert.deepStrictEqual(cuff.match.changes, [{ label: 'Precio de venta', from: 3000, to: 3500 }]);
  const id = cuff.match.id;
  // No tocar el stock (como antes)
  let r = S.applyImport(s, plan, { date: '2026-12-01' });
  assert.strictEqual(r.state.articles.length, 4);
  assert.strictEqual(S.stockOf(r.state, id), 5);
  assert.strictEqual(r.state.articles.find(a => a.id === id).price, 3500);
  // Sumar: entró mercadería
  r = S.applyImport(s, plan, { date: '2026-12-01', qtyMode: 'sumar' });
  assert.strictEqual(S.stockOf(r.state, id), 8);
  assert.ok(r.state.stockMoves.some(m => m.articleId === id && m.kind === 'ingreso' && m.qty === 3));
  // Reemplazar: es un conteo
  r = S.applyImport(s, plan, { date: '2026-12-01', qtyMode: 'reemplazar' });
  assert.strictEqual(S.stockOf(r.state, id), 3);
  assert.ok(r.state.stockMoves.some(m => m.articleId === id && m.kind === 'ajuste' && m.qty === -2));
  // Destildado: no se toca
  r = S.applyImport(s, plan, { date: '2026-12-01', qtyMode: 'sumar', skip: [cuff.row] });
  assert.strictEqual(S.stockOf(r.state, id), 5);
  assert.strictEqual(r.state.articles.find(a => a.id === id).price, 3000);
  assert.strictEqual(r.state.articles.length, 4);
});
