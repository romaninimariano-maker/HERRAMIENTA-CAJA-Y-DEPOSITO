const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/logic/core.js');

test('colores: cada paleta se lee bien en claro y en oscuro', () => {
  for (const p of C.PALETTES) {
    const t = C.themeColors({ id: p.id });
    assert.ok(C.contrast(t.light.accent, '#ffffff') >= 4.5, p.id + ' claro');
    assert.ok(C.contrast(t.dark.accent, '#15201e') >= 4.5, p.id + ' oscuro');
    assert.ok(C.contrast(t.light.ink, t.light.accent) >= 3, p.id + ' texto sobre botón');
  }
  assert.equal(C.themeColors({ id: 'noche' }).forceDark, true);
  assert.equal(C.themeColors(null).id, 'cadelo', 'sin elegir: naranja Cadelo');
});

test('colores del logo: un amarillo claro se oscurece hasta leerse', () => {
  const t = C.themeColors({ id: 'logo', logoColor: '#ffe14d' });
  assert.equal(t.id, 'logo');
  assert.ok(C.contrast(t.light.accent, '#ffffff') >= 4.5);
  assert.ok(C.contrast(t.dark.accent, '#15201e') >= 4.5);
  assert.equal(C.themeColors({ id: 'logo', logoColor: 'xx' }).id, 'cadelo', 'logo sin color válido: vuelve al naranja');
});
