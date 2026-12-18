const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');
const K = require('../src/logic/clients.js');
const R = require('../src/logic/remitos.js');
const S = require('../src/logic/stock.js');
const P = require('../src/logic/reportes.js');
const Q = require('../src/logic/control.js');
const V = require('../src/logic/devoluciones.js');

function base() {
  let s = C.emptyState('2026-12-01');
  s = { ...s, plan: 'completo', business: { ...s.business, fiscal: 'monotributo' } };
  s = S.addArticle(s, { name: 'Remera Inventada', cost: 5000, priceMode: 'precio', price: 10000, initialQty: 20 }).state;
  s = S.addArticle(s, { name: 'Buzo Inventado', cost: 10000, priceMode: 'precio', price: 30000, initialQty: 20 }).state;
  s = K.addClient(s, { name: 'Ana Inventada' }).state;
  return s;
}
const line = (s, i, qty, extra = {}) => ({ ...S.lineFromArticle(s.articles[i], qty), ...extra });

test('descuento en % por artículo: baja el precio y queda el de antes', () => {
  let s = base();
  const r = R.createRemito(s, { date: '2026-12-10', clientId: s.clients[0].id, lines: [line(s, 0, 2, { disc: '20' }), line(s, 1, 1)] });
  assert.ok(r.ok, r.error);
  const it = r.remito.items[0];
  assert.deepEqual([it.price, it.gross, it.disc], [8000, 10000, 20]);
  assert.equal(r.remito.total, 46000);
  assert.equal(r.remito.discount, undefined);
  assert.equal(R.createRemito(s, { date: '2026-12-10', clientId: s.clients[0].id, lines: [line(s, 0, 1, { disc: '120' })] }).ok, false);
});

test('descuento al total: por importe o por %, con motivo obligatorio', () => {
  let s = base();
  const c = s.clients[0].id;
  const sinMotivo = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 2)], discount: { kind: 'monto', value: '10.000' } });
  assert.equal(sinMotivo.ok, false); assert.match(sinMotivo.error, /motivo/);
  let r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 2)], discount: { kind: 'monto', value: '10.000', reason: 'Cliente frecuente' } });
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.remito.subtotal, r.remito.total, r.remito.discount.amount, r.remito.discount.reason], [60000, 50000, 10000, 'Cliente frecuente']);
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, total: '50.000', discount: { kind: 'pct', value: '10', reason: 'Pago en efectivo' } });
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.remito.subtotal, r.remito.total, r.remito.discount.amount], [50000, 45000, 5000]);
  assert.equal(R.createRemito(s, { date: '2026-12-10', clientId: c, total: '5.000', discount: { kind: 'monto', value: '5.001', reason: 'x' } }).ok, false);
  // Sin valor no hay descuento
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, total: '5.000', discount: { kind: 'monto', value: '' } });
  assert.ok(r.ok); assert.equal(r.remito.discount, undefined);
});

test('descuentos en rentabilidad y en Control; se pueden corregir', () => {
  let s = base();
  const c = s.clients[0].id;
  let r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 0, 2, { disc: '20' }), line(s, 1, 1)], discount: { kind: 'monto', value: '4.600', reason: 'Promoción' } });
  s = S.applyRemito(r.state, r.remito);
  const rem = r.remito;
  assert.equal(rem.total, 41400); // 46.000 − 4.600 (10 %)
  const g = P.grossProfit(s, '2026-12-01', '2026-12-31');
  const remera = g.byArticle.find(x => x.name === 'Remera Inventada'), buzo = g.byArticle.find(x => x.name === 'Buzo Inventado');
  // Remera: 4.000 del 20 % + 10 % de 16.000 = 1.600 → 5.600. Buzo: 10 % de 30.000 = 3.000.
  assert.equal(remera.disc, 5600); assert.equal(buzo.disc, 3000); assert.equal(g.discounts, 8600);
  assert.equal(g.revenue, 41400);
  const q = Q.report(s, '2026-12-01', '2099-12-31');
  assert.equal(q.bajoLista.length, 1);
  assert.equal(q.bajoLista[0].discount, 8600);
  assert.equal(q.bajoLista[0].reason, 'Promoción');
  assert.match(q.bajoLista[0].lines, /Remera Inventada: −20 %/);
  // Corregir: sacar el descuento al total y cambiar el % del renglón
  const lines = rem.items.map(it => ({ ...it, price: it.gross != null ? it.gross : it.price, disc: it.disc || '' }));
  lines[0].disc = '10';
  const cr = V.correctRemito(s, rem.id, { lines, date: '2026-12-11', reason: 'Se equivocó el %', discount: null });
  assert.ok(cr.ok, cr.error);
  assert.equal(cr.remito.total, 48000); assert.equal(cr.remito.discount, undefined); assert.equal(cr.remito.items[0].price, 9000);
  assert.match(cr.remito.history.at(-1).to.desc, /−10 %/);
  // Corregir sin tocar el descuento lo mantiene
  const cr2 = V.correctRemito(s, rem.id, { lines: lines.map((l, i) => i === 1 ? { ...l, qty: 2 } : l), date: '2026-12-11' });
  assert.ok(cr2.ok, cr2.error); assert.equal(cr2.remito.discount.amount, 4600);
});

test('promo al 100 %: por renglón y al total; el remito en $ 0 no se marca como error', () => {
  let s = base();
  const c = s.clients[0].id;
  // Renglón al 100 %: sale sin cargo, el resto se cobra.
  let r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 0, 1, { disc: '100' }), line(s, 1, 1)] });
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.remito.items[0].price, r.remito.items[0].disc, r.remito.total], [0, 100, 30000]);
  assert.equal(R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 0, 1, { disc: '101' })] }).ok, false);
  // Todos los renglones al 100 %: remito en $ 0 por promo.
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 0, 2, { disc: '100' })] });
  assert.ok(r.ok, r.error); assert.equal(r.remito.total, 0);
  assert.equal(R.isFullDiscount(r.remito), true);
  assert.deepEqual(R.zeroAmount(r.state), []);
  // Descuento al total del 100 % (con motivo) y por el importe completo.
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 2)], discount: { kind: 'pct', value: '100', reason: 'Promoción' } });
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.remito.subtotal, r.remito.discount.amount, r.remito.total], [60000, 60000, 0]);
  assert.deepEqual(R.zeroAmount(r.state), []);
  assert.equal(R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 1)], discount: { kind: 'pct', value: '100' } }).ok, false); // sin motivo
  assert.equal(R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 1)], discount: { kind: 'pct', value: '101', reason: 'x' } }).ok, false);
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [line(s, 1, 1)], discount: { kind: 'monto', value: '30.000', reason: 'Sorteo' } });
  assert.ok(r.ok, r.error); assert.equal(r.remito.total, 0);
  // Un remito importado en $ 0 sigue marcándose para completar.
  r = R.createRemito(s, { date: '2026-12-10', clientId: c, lines: [{ desc: 'Algo', qty: '1', price: '0' }] });
  if (r.ok) assert.equal(R.zeroAmount(r.state).length, 1);
});
