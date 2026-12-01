/*
 * Cadelo — lectura de planillas de cualquier sistema.
 * Recibe las filas tal cual salen del Excel (lista de listas) y encuentra
 * la fila de títulos, las columnas y las filas con datos. Sin pantallas.
 */
(function (root, factory) {
  const api = factory(root.CadeloCore || (typeof require === 'function' ? require('./core.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloTabular = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const norm = s => C.normalizeText(s);

  // Cada campo tiene palabras con las que suele aparecer como título de columna.
  // "exact": el título tiene que ser exactamente eso; "contains": alcanza con que lo contenga.
  function scoreHeader(label, spec) {
    const n = norm(label);
    if (!n) return 0;
    if (spec.exclude && spec.exclude.some(x => n.includes(x))) return 0;
    if (spec.exact && spec.exact.includes(n)) return 3;
    if (spec.contains && spec.contains.some(x => n.includes(x))) return 2;
    return 0;
  }

  function isEmptyRow(r) { return !r || r.every(v => v == null || String(v).trim() === ''); }

  // Busca entre las primeras filas la que más títulos conocidos tiene.
  function detectHeader(rows, fields, maxScan = 40) {
    let best = null;
    for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
      const r = rows[i] || [];
      const cols = {};
      let score = 0;
      for (const [field, spec] of Object.entries(fields)) {
        let bestCol = -1, bestScore = 0;
        r.forEach((v, ci) => {
          if (Object.values(cols).includes(ci)) return;
          const s = scoreHeader(v, spec);
          if (s > bestScore) { bestScore = s; bestCol = ci; }
        });
        if (bestCol >= 0) { cols[field] = bestCol; score += bestScore; }
      }
      const found = Object.keys(cols).length;
      if (found >= 2 && (!best || score > best.score)) best = { headerRow: i, columns: cols, score };
    }
    if (!best) return { ok: false, error: 'No encontré la fila de títulos. Revisá que la planilla tenga una fila con los nombres de las columnas.' };
    const headers = (rows[best.headerRow] || []).map((v, i) => ({ index: i, label: v == null ? '' : String(v).trim() })).filter(h => h.label);
    return { ok: true, headerRow: best.headerRow, columns: best.columns, headers };
  }

  const FOOTER_WORDS = ['total', 'totales', 'cantidad de registros', 'pagina', 'usuario', 'subtotal'];

  // Filas con datos después de los títulos: sin vacías ni pie de informe.
  function dataRows(rows, headerRow, requiredCol) {
    const out = [];
    for (let i = headerRow + 1; i < rows.length; i++) {
      const r = rows[i];
      if (isEmptyRow(r)) continue;
      const first = norm(r.find(v => v != null && String(v).trim() !== ''));
      if (FOOTER_WORDS.some(w => first === w || first.startsWith(w + ' '))) continue;
      if (requiredCol != null && (r[requiredCol] == null || String(r[requiredCol]).trim() === '')) continue;
      out.push({ rowNumber: i + 1, cells: r });
    }
    return out;
  }

  function cellText(v) {
    if (v == null) return '';
    return String(v).replace(/\s+/g, ' ').trim();
  }

  // Fechas: número de serie de Excel, texto dd/mm/aa(aa) o Date.
  function cellDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return C.isoDate(v);
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400000);
      return new Date(ms).toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (m) {
      let y = Number(m[3]); if (y < 100) y += 2000;
      const d = Number(m[1]), mo = Number(m[2]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      return null;
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return null;
  }

  function cellNumber(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    return C.parseMoney(v);
  }

  return { detectHeader, dataRows, cellText, cellDate, cellNumber, isEmptyRow, scoreHeader };
});
