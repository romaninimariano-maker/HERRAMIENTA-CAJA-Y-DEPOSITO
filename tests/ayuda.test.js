const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/logic/ayuda.js');

test('ayuda: el buscador entiende las palabras de la gente', () => {
  const top = q => (A.search(q)[0] || {}).id;
  assert.equal(top('como mando un remito por wsp'), 'rem-whatsapp');
  assert.equal(top('quiero borrar una factura'), 'rem-anular');
  assert.equal(top('cómo cobro a una clienta'), 'caja-cobro');
  assert.equal(top('rendir la moto'), 'log-rendir');
  assert.equal(top('no me deja marcar listo el envío'), 'dep-control');
  assert.equal(top('arqueo'), 'caja-arqueo');
  assert.deepEqual(A.search('zzzz qqqq'), []);
  assert.deepEqual(A.search(''), []);
});

test('ayuda: cada usuario ve solo las áreas que tiene permitidas', () => {
  const soloCaja = area => area === 'caja';
  const v = A.visible(soloCaja);
  assert.ok(v.every(a => a.sec === 'caja' || (a.sec === 'primeros' && (!a.area || a.area === 'caja'))));
  assert.ok(v.some(a => a.id === 'pp-cobro'));
  assert.ok(!v.some(a => a.id === 'pp-usuarios'));
  assert.deepEqual(A.sections(soloCaja).map(s => s.id), ['primeros', 'caja']);
  assert.equal(A.search('remito', v).filter(a => a.sec === 'remitos').length, 0);
});

test('ayuda: contenido prolijo, fotos definidas y preguntas sin datos de clientes', () => {
  const ids = new Set();
  for (const a of A.ARTICLES) {
    assert.ok(!ids.has(a.id), 'repetido ' + a.id); ids.add(a.id);
    assert.ok(A.SECTIONS.some(s => s.id === a.sec), a.id);
    assert.ok(a.steps.length >= 1 && a.go, a.id);
    for (const s of A.shotsOf(a)) assert.ok(A.SHOTS[s], 'falta foto ' + s);
  }
  assert.equal(A.sectionFor('caja'), 'caja');
  assert.equal(A.question('ab'), null);
  const q = A.question('  ¿Cómo hago un cambio de talle? ', { route: 'remitos', device: 'celu', user: 'NANO' });
  assert.deepEqual(Object.keys(q).sort(), ['at', 'device', 'question', 'route', 'user_name']);
  assert.equal(q.question, '¿Cómo hago un cambio de talle?');
  assert.match(A.waText('duda', { business: 'Tienda', user: 'Ana' }), /^Hola, soy Ana de Tienda\. Tengo una duda con Cadelo: duda$/);
});

test('ayuda: si busca algo de un área que no tiene, le dice cuál', () => {
  const soloCaja = area => area === 'caja';
  assert.deepEqual(A.search('anular remito', A.visible(soloCaja)), []);
  assert.equal(A.hiddenMatch('anular remito', soloCaja), 'Facturación');
  assert.equal(A.hiddenMatch('sumar usuarios', soloCaja), 'Configuración');
  assert.equal(A.hiddenMatch('arqueo', soloCaja), null);
});
