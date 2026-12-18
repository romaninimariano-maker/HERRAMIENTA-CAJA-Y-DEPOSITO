const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/logic/core.js');
const S = require('../src/logic/stock.js');
const L = require('../src/logic/etiquetas.js');

const toBits = m => m.map((w, i) => (i % 2 ? '0' : '1').repeat(w)).join('');

test('Code 128: números de a pares y texto, con el patrón correcto', () => {
  // 20000001 en Code 128 C (verificado contra otra librería).
  assert.equal(toBits(L.code128('20000001')), '1101001110011001001110110110011001101100110011001101100111001001101100011101011');
  const t = L.code128('ABC-12x');
  assert.equal(t.reduce((a, b) => a + b, 0), 11 * 9 + 13); // inicio + 7 + control = 9 símbolos de 11, más el final de 13
  assert.equal(L.code128('ñandú'), null);
  assert.equal(L.code128(''), null);
  const b = L.bars('20000001');
  assert.equal(b.width, 79);
  assert.ok(b.bars.every(x => x.w >= 1 && x.w <= 4));
});

test('código propio: 8 números con 2 adelante, sin repetir', () => {
  let s = C.emptyState('2026-12-01');
  assert.equal(L.nextBarcode(s), '20000001');
  s = S.addArticle(s, { name: 'Remera lisa', price: 15000, color: 'Negro', size: 'M' }, '2026-12-01').state;
  s = S.addArticle(s, { name: 'Jean mom', barcode: '7791234567890' }, '2026-12-01').state;
  s = S.addArticle(s, { name: 'Buzo', barcode: '20000002' }, '2026-12-01').state;
  const [rem, jean, buzo] = s.articles;
  const r = L.ensureBarcodes(s, [rem.id, jean.id, buzo.id]);
  assert.equal(r.made.length, 1);
  const nuevo = r.state.articles.find(a => a.id === rem.id).barcode;
  assert.equal(nuevo, '20000003');
  assert.equal(r.state.articles.find(a => a.id === jean.id).barcode, '7791234567890');
  assert.equal(L.nextBarcode(r.state), '20000004');
  // La pistola lo encuentra.
  assert.equal(S.findByCode(r.state, '20000003') && S.findByCode(r.state, '20000003').id, rem.id);
  const lab = L.labelOf(r.state.articles.find(a => a.id === rem.id));
  assert.equal(lab.name, 'Remera lisa · Negro · M');
  assert.equal(lab.price, '$ 15.000');
  assert.equal(lab.code, '20000003');
});

test('cantidad sugerida de etiquetas', () => {
  assert.equal(L.suggestQty('3'), 3);
  assert.equal(L.suggestQty('2,5'), 3);
  assert.equal(L.suggestQty('4', 'kg'), 1);
  assert.equal(L.suggestQty(''), 1);
  assert.equal(L.suggestQty(9999), L.MAX_LABELS);
  assert.equal(L.cleanQty('x'), 0);
  assert.equal(L.cleanQty('7'), 7);
});

test('etiqueta para la bolsa: número, barras y clienta', () => {
  const l = L.bagLabelOf(' R 0001-00000021 ', 'Lucía Inventada');
  assert.deepStrictEqual(l, { number: 'R 0001-00000021', code: 'R 0001-00000021', name: 'Lucía Inventada' });
  assert.ok(L.bars(l.code));
  assert.strictEqual(L.bagLabelOf('', 'X').code, '');
});
