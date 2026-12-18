/*
 * Cadelo — Etiquetas con código de barras (rollo Brother DK-11204, 17 × 54 mm).
 * Para la mercadería que entra sin código: Cadelo le arma uno (8 números que empiezan con 2,
 * el rango que se usa para códigos propios de cada negocio) y dibuja las barras en Code 128,
 * que leen todas las pistolas.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloEtiquetas = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const SIZE = { w: 54, h: 17 }; // milímetros
  const MAX_LABELS = 500;
  const PREFIX = '2';
  const LEN = 8;

  // Anchos de barra y espacio de cada símbolo Code 128 (0 a 106; el 106 es el final).
  const P = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
    + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
    + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
    + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
    + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
    + '114131 311141 411131 211412 211214 211232 2331112').split(' ');

  // Devuelve los símbolos (números) del código; null si tiene caracteres que no se pueden poner.
  function symbols(text) {
    const t = String(text == null ? '' : text);
    if (!t || t.length > 40) return null;
    if (/^\d+$/.test(t) && t.length % 2 === 0) {
      const s = [105];
      for (let i = 0; i < t.length; i += 2) s.push(Number(t.slice(i, i + 2)));
      return s;
    }
    const s = [104];
    for (const ch of t) { const c = ch.charCodeAt(0); if (c < 32 || c > 126) return null; s.push(c - 32); }
    return s;
  }
  // Anchos (en módulos) alternando barra, espacio, barra…, con el control y el final.
  function code128(text) {
    const s = symbols(text);
    if (!s) return null;
    let check = s[0];
    for (let i = 1; i < s.length; i++) check += s[i] * i;
    const all = [...s, check % 103, 106];
    return all.map(v => P[v]).join('').split('').map(Number);
  }
  // Rectángulos de las barras: [{x, w}] y el ancho total, en módulos.
  function bars(text) {
    const m = code128(text);
    if (!m) return null;
    const out = []; let x = 0;
    m.forEach((w, i) => { if (i % 2 === 0) out.push({ x, w }); x += w; });
    return { bars: out, width: x };
  }

  const key = s => String(s || '').toUpperCase().replace(/[\s.\-]/g, '');
  const arts = state => state.articles || [];

  // Próximo código libre: 2 + 7 números (20000001, 20000002…), sin repetir ninguno que ya exista.
  function nextBarcode(state) {
    const used = new Set();
    let max = 0;
    for (const a of arts(state)) for (const v of [a.barcode, a.code]) {
      const k = key(v); if (!k) continue; used.add(k);
      if (k.length === LEN && k[0] === PREFIX && /^\d+$/.test(k)) max = Math.max(max, Number(k.slice(1)));
    }
    let n = max + 1, c;
    do { c = PREFIX + String(n).padStart(LEN - 1, '0'); n++; } while (used.has(c));
    return c;
  }

  // Si el artículo no tiene código de barras, se lo arma. Devuelve el estado nuevo y qué artículos recibieron código.
  function ensureBarcodes(state, ids) {
    let s = state; const made = [];
    for (const id of ids) {
      const a = arts(s).find(x => x.id === id);
      if (!a || a.barcode) continue;
      const code = nextBarcode(s);
      s = { ...s, articles: arts(s).map(x => x.id === id ? { ...x, barcode: code } : x) };
      made.push({ id, name: a.name, code });
    }
    return { ok: true, state: s, made };
  }

  // Qué lleva la etiqueta.
  function labelOf(a) {
    const name = [a.name, a.color, a.size].map(x => String(x || '').trim()).filter(Boolean).join(' · ');
    return { name, price: a.price == null ? '' : C.formatMoney(a.price), code: a.barcode || '' };
  }

  // Etiqueta para la bolsa de una carga: el número de remito grande, sus barras y el nombre de la clienta.
  function bagLabelOf(number, clientName) {
    const n = String(number || '').trim();
    return { number: n, code: symbols(n) ? n : '', name: String(clientName || '').trim() };
  }

  // Cantidad sugerida: lo que entró (redondeado para arriba); 1 si no se sabe o es por peso o metro.
  function suggestQty(qty, unit) {
    const n = Number(String(qty == null ? '' : qty).replace(',', '.'));
    if (unit && unit !== 'unidad') return 1;
    return Number.isFinite(n) && n > 0 ? Math.min(MAX_LABELS, Math.ceil(n)) : 1;
  }
  // Limpia la lista para imprimir: cantidades enteras de 0 a 500 en total.
  function cleanQty(v) { const n = Math.floor(Number(String(v == null ? '' : v).replace(',', '.'))); return Number.isFinite(n) && n > 0 ? Math.min(MAX_LABELS, n) : 0; }

  return { SIZE, MAX_LABELS, code128, bars, nextBarcode, ensureBarcodes, labelOf, bagLabelOf, suggestQty, cleanQty };
});
