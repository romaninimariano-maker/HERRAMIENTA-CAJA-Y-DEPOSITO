const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/logic/modelos.js');
const S = require('../src/logic/stock.js');
const K = require('../src/logic/clients.js');
const P = require('../src/logic/proveedores.js');
const R = require('../src/logic/remitos.js');

const FIELDS = { articulos: S.IMPORT_FIELDS, clientes: K.IMPORT_FIELDS, proveedores: P.IMPORT_FIELDS, remitos: R.IMPORT_FIELDS };
// Filas como las lee Cadelo de la planilla modelo: logo, franja, ayuda, títulos y datos.
const rowsOf = kind => {
  const cols = M.columns(kind, FIELDS[kind]);
  return [['Cadelo', null, M.MARCA + ' · ' + M.KINDS[kind].title], [], ['Pegá tus datos…'], cols.map(c => c.label), cols.map(c => (c.ex === '' ? null : c.ex)), [], cols.map(() => null)];
};

test('las planillas modelo usan los mismos títulos que busca cada importación', () => {
  for (const [kind, fields] of Object.entries(FIELDS)) {
    const cols = M.columns(kind, fields);
    assert.deepStrictEqual(cols.map(c => c.f).sort(), Object.keys(fields).sort(), kind);
    for (const c of cols) assert.strictEqual(c.label, fields[c.f].label, kind + ' ' + c.f);
  }
});

test('la planilla modelo se reconoce y ubica todas las columnas sin preguntar', () => {
  for (const kind of Object.keys(FIELDS)) {
    const r = M.recognize(rowsOf(kind), kind, FIELDS[kind]);
    assert.ok(r && r.ok && r.modelo, kind);
    assert.strictEqual(r.headerRow, 3);
    assert.strictEqual(Object.keys(r.columns).length, M.KINDS[kind].cols.length, kind);
  }
  // Otra planilla cualquiera no se toma como modelo.
  assert.strictEqual(M.recognize([['Código', 'Descripción'], ['1', 'Taza']], 'articulos', S.IMPORT_FIELDS), null);
});

test('celdas vacías: se carga lo que está completo', () => {
  const rows = rowsOf('articulos');
  rows.push([null, 'Plato Inventado', null, null, null, null, null, null, null, null, null, null]);
  const r = M.recognize(rows, 'articulos', S.IMPORT_FIELDS);
  const plan = S.planImport({ articles: [] }, rows, r.headerRow, r.columns);
  assert.ok(plan.ok);
  assert.deepStrictEqual(plan.items.map(i => i.name), ['Taza de cerámica blanca', 'Plato Inventado']);
  assert.strictEqual(plan.items[1].price, null);
  const rr = rowsOf('remitos');
  rr.push(['16/12/2026', '0001-00000002', 'Otro Inventado', null, null, 2000]);
  const rec = M.recognize(rr, 'remitos', R.IMPORT_FIELDS);
  const pr = R.planRemitoImport({ clients: [], remitos: [] }, rr, rec.headerRow, rec.columns);
  assert.ok(pr.ok, pr.error);
  assert.strictEqual(pr.items.length, 2);
});
