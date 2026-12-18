/*
 * Cadelo — Stock: rubros, artículos (productos para vender y materiales para servicios),
 * precio de costo y de venta, rentabilidad bruta, código de barras, movimientos de stock
 * y conteo. El stock de cada artículo es la suma de sus movimientos. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'), root.CadeloProveedores || req('./proveedores.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloStock = api;
})(typeof self !== 'undefined' ? self : this, function (C, T, PV) {
  'use strict';
  const r2 = C.round2;
  const TYPES = { producto: 'Para vender', material: 'Material para servicios' };
  const MOVE_KINDS = { inicial: 'Stock inicial', compra: 'Compra', venta: 'Venta', devolucion: 'Devolución', ajuste: 'Ajuste por conteo', baja: 'Baja de mercadería', orden: 'Usado en un trabajo', anulacion: 'Anulación', correccion: 'Corrección de remito', carga: 'Apartado en una carga', ingreso: 'Ingreso por planilla' };
  const REASONS = ['Rotura', 'Pérdida o robo', 'Error de carga', 'Vencimiento', 'Uso interno', 'Sobrante'];
  const WRITE_OFF_REASONS = ['Rotura', 'Falla', 'Pérdida o robo', 'Regalo o muestra', 'Uso interno', 'Vencimiento'];
  const arts = s => s.articles || [];
  const moves = s => s.stockMoves || [];
  const rubros = s => s.rubros || [];
  const num = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : C.parseMoney(v); return n == null ? null : n; };
  const qtyOf = v => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const sameName = (a, b) => C.normalizeText(a) === C.normalizeText(b);

  /* ---------- Rubros ---------- */
  function addRubro(state, name) {
    const n = C.cleanName(name);
    if (!n) return { ok: false, error: 'Escribí el nombre del rubro.' };
    const found = rubros(state).find(r => sameName(r.name, n));
    if (found) return { ok: true, rubro: found, state, existed: true };
    const r = { id: C.uid('rub'), name: n };
    return { ok: true, rubro: r, state: { ...state, rubros: [...rubros(state), r] } };
  }
  function renameRubro(state, id, name) {
    const n = C.cleanName(name);
    if (!n) return { ok: false, error: 'El nombre no puede quedar vacío.' };
    if (rubros(state).some(r => r.id !== id && sameName(r.name, n))) return { ok: false, error: 'Ya hay un rubro con ese nombre.' };
    return { ok: true, state: { ...state, rubros: rubros(state).map(r => r.id === id ? { ...r, name: n } : r) } };
  }
  function removeRubro(state, id) {
    if (arts(state).some(a => a.rubroId === id)) return { ok: false, error: 'El rubro tiene artículos: pasalos a otro rubro antes de borrarlo.' };
    return { ok: true, state: { ...state, rubros: rubros(state).filter(r => r.id !== id) } };
  }

  /* ---------- Precio y rentabilidad bruta ---------- */
  // Recargo sobre el costo → precio de venta; o precio de venta → cuánto se gana.
  function priceFromMarkup(cost, markup) { return cost == null || markup == null ? null : Math.round(cost * (1 + markup / 100)); }
  function margin(cost, price) {
    if (cost == null || price == null || price <= 0) return { gain: null, markup: null, margin: null };
    const gain = r2(price - cost);
    return { gain, markup: cost > 0 ? Math.round(gain / cost * 1000) / 10 : null, margin: Math.round(gain / price * 1000) / 10 };
  }

  /* ---------- Artículos ---------- */
  function formatCode(n) { return 'A-' + String(n).padStart(4, '0'); }
  function validate(state, a, id) {
    if (!a.name) return 'Escribí la descripción del artículo.';
    if (a.code && arts(state).some(x => x.id !== id && x.code === a.code)) return 'Ya hay un artículo con el código ' + a.code + '.';
    if (a.barcode && arts(state).some(x => x.id !== id && x.barcode && codeKey(x.barcode) === codeKey(a.barcode))) return 'Ese código de barras ya es de otro artículo.';
    if (a.cost != null && a.cost < 0) return 'El costo no puede ser negativo.';
    if (a.price != null && a.price < 0) return 'El precio no puede ser negativo.';
    if (a.minStock != null && a.maxStock != null && a.maxStock < a.minStock) return 'El máximo no puede ser menor que el mínimo.';
    if (a.rubroId && !rubros(state).some(r => r.id === a.rubroId)) return 'Ese rubro no existe.';
    if (a.supplierId && !(state.suppliers || []).some(p => p.id === a.supplierId)) return 'Ese proveedor no existe.';
    return null;
  }
  function normalize(data) {
    const a = {
      name: C.cleanName(data.name || ''), code: C.cleanName(data.code || ''), barcode: String(data.barcode || '').trim(),
      // Talle y color: optativos (como en otros sistemas, se completan o no).
      size: C.cleanName(data.size || ''), color: C.cleanName(data.color || ''),
      type: TYPES[data.type] ? data.type : 'producto', rubroId: data.rubroId || null, supplierId: data.supplierId || null,
      cost: num(data.cost), priceMode: data.priceMode === 'precio' ? 'precio' : 'recargo', markup: data.markup === '' || data.markup == null ? null : qtyOf(data.markup),
      price: num(data.price), consumable: !!data.consumable, minStock: data.minStock === '' || data.minStock == null ? null : qtyOf(data.minStock), maxStock: data.maxStock === '' || data.maxStock == null ? null : qtyOf(data.maxStock), unit: C.cleanName(data.unit || '') || 'unidad', active: data.active !== false,
    };
    if (a.priceMode === 'recargo' && a.markup != null && a.cost != null) a.price = priceFromMarkup(a.cost, a.markup);
    return a;
  }
  function addArticle(state, data, today = C.isoDate(new Date())) {
    const a = normalize(data);
    const seq = (state.articleSeq || 0) + 1;
    if (!a.code) a.code = formatCode(seq);
    const err = validate(state, a, null); if (err) return { ok: false, error: err };
    const art = { id: C.uid('art'), ...a, createdAt: today };
    let s = { ...state, articles: [...arts(state), art], articleSeq: seq };
    const q = qtyOf(data.initialQty);
    if (q) s = addMove(s, { articleId: art.id, date: data.date || today, qty: q, kind: 'inicial', cost: art.cost }).state;
    return { ok: true, article: art, state: s };
  }
  function updateArticle(state, id, patch, opts = {}) {
    const cur = arts(state).find(a => a.id === id);
    if (!cur) return { ok: false, error: 'No encontré ese artículo.' };
    const a = { ...cur, ...normalize({ ...cur, ...patch }) };
    if (!a.code) a.code = cur.code;
    const err = validate(state, a, id); if (err) return { ok: false, error: err };
    let s = { ...state, articles: arts(state).map(x => x.id === id ? a : x) };
    // Historial de costo y precio (para el reporte de Control).
    if (cur.cost !== a.cost || cur.price !== a.price) s = { ...s, priceLog: [...(state.priceLog || []), { id: C.uid('prc'), date: opts.date || C.isoDate(new Date()), articleId: id, source: opts.source || 'ficha', from: { cost: cur.cost, price: cur.price }, to: { cost: a.cost, price: a.price } }] };
    return { ok: true, state: s };
  }
  function removeArticle(state, id) {
    if (moves(state).some(m => m.articleId === id && m.kind !== 'inicial')) return { ok: false, error: 'Tiene movimientos: no se puede borrar. Podés darlo de baja para que no aparezca.' };
    return { ok: true, state: { ...state, articles: arts(state).filter(a => a.id !== id), stockMoves: moves(state).filter(m => m.articleId !== id) } };
  }

  // Búsqueda: código de barras o código exacto primero; después por palabras.
  // Código comparable: sin mayúsculas, espacios, puntos ni guiones (las pistolas a veces cambian mayúsculas).
  const codeKey = v => String(v || '').toLowerCase().replace(/[^a-z0-9ñ]/g, '');
  function findByCode(state, code) {
    const k = codeKey(code);
    if (!k) return null;
    return arts(state).find(a => a.barcode && codeKey(a.barcode) === k) || arts(state).find(a => codeKey(a.code) === k) || null;
  }
  function search(state, q, { limit = 10, type = null, rubroId = null, supplierId = null, includeInactive = false } = {}) {
    let list = arts(state).filter(a => (includeInactive || a.active) && (!type || a.type === type) && (!rubroId || a.rubroId === rubroId) && (!supplierId || a.supplierId === supplierId));
    const n = C.normalizeText(q);
    if (!n) return list.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).slice(0, limit);
    const exact = findByCode({ articles: list }, q);
    const toks = n.split(' ');
    const res = list.map(a => {
      const hay = C.normalizeText(a.name) + ' ' + C.normalizeText(a.code) + ' ' + C.normalizeText(a.barcode) + ' ' + C.normalizeText((a.size || '') + ' ' + (a.color || ''));
      const ck = codeKey(q);
      if (!toks.every(t => hay.includes(t)) && !(ck && (codeKey(a.barcode).includes(ck) || codeKey(a.code).includes(ck)))) return null;
      return { a, score: a === exact ? 9 : C.normalizeText(a.name).startsWith(n) ? 3 : 1 };
    }).filter(Boolean).sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name, 'es'));
    return res.slice(0, limit).map(x => x.a);
  }

  // Empezar el stock de cero: borra artículos, rubros, movimientos de stock, conteos y compras
  // (con su pago o su factura a pagar al proveedor). Los remitos quedan como están.
  function resetStock(state) {
    const ps = state.purchases || [];
    const pid = new Set(ps.map(p => p.id));
    const out = { ...state, articles: [], rubros: [], stockMoves: [], stockCounts: [], purchases: [], articleSeq: 0, purchaseSeq: 0,
      movements: (state.movements || []).filter(m => !(m.purchaseId && pid.has(m.purchaseId))),
      supplierBills: (state.supplierBills || []).filter(b => !(b.purchaseId && pid.has(b.purchaseId))) };
    return { ok: true, state: out, removed: { articles: arts(state).length, rubros: rubros(state).length, purchases: ps.length } };
  }

  /* ---------- Movimientos de stock ---------- */
  function addMove(state, { articleId, date, qty, kind, refId, note, cost }) {
    if (!arts(state).some(a => a.id === articleId)) return { ok: false, error: 'No encontré ese artículo.' };
    const q = qtyOf(qty);
    if (q == null || q === 0) return { ok: false, error: 'Poné la cantidad.' };
    if (!MOVE_KINDS[kind]) return { ok: false, error: 'Tipo de movimiento inválido.' };
    const m = { id: C.uid('stk'), articleId, date: date || C.isoDate(new Date()), qty: q, kind, refId: refId || null, note: C.cleanName(note || ''), cost: cost == null ? null : cost };
    return { ok: true, move: m, state: { ...state, stockMoves: [...moves(state), m] } };
  }
  function stockOf(state, articleId, upTo = null) {
    return r2(moves(state).filter(m => m.articleId === articleId && (!upTo || m.date <= upTo)).reduce((t, m) => t + m.qty, 0));
  }
  // Sin stock no se carga: qué artículos de estos renglones no alcanzan.
  // cargaId: lo apartado en esa carga cuenta como disponible. plus: unidades que ya tomó el remito que se corrige.
  function shortages(state, lines, { cargaId = null, plus = {} } = {}) {
    const want = new Map();
    for (const l of lines || []) {
      if (!l || !l.articleId) continue;
      const q = typeof l.qty === 'number' ? l.qty : Number(String(l.qty == null ? '' : l.qty).replace(',', '.')) || 0;
      want.set(l.articleId, r2((want.get(l.articleId) || 0) + q));
    }
    const out = [];
    for (const [articleId, w] of want) {
      if (w <= 0) continue;
      const a = arts(state).find(x => x.id === articleId);
      const reserved = cargaId ? -moves(state).filter(m => m.kind === 'carga' && m.refId === cargaId && m.articleId === articleId).reduce((t, m) => t + m.qty, 0) : 0;
      const have = r2(stockOf(state, articleId) + reserved + (plus[articleId] || 0));
      if (w > have) out.push({ articleId, name: a ? a.name : 'Artículo', want: w, have });
    }
    return out;
  }
  function shortageText(list) {
    const fmt = n => String(n).replace('.', ',');
    return 'No hay stock suficiente: ' + list.map(x => x.name + ' (hay ' + fmt(Math.max(0, x.have)) + ', querés ' + fmt(x.want) + ')').join('; ') + '. Sacá unidades o cargá primero la mercadería que entró.';
  }
  function stockMap(state) {
    const m = new Map();
    for (const x of moves(state)) m.set(x.articleId, r2((m.get(x.articleId) || 0) + x.qty));
    return m;
  }
  function articleMoves(state, articleId) { return moves(state).filter(m => m.articleId === articleId).sort((a, b) => b.date.localeCompare(a.date)); }

  /* ---------- Ventas y devoluciones ---------- */
  // El remito con artículos descuenta stock; anularlo lo devuelve.
  function applyRemito(state, remito) {
    let s = state;
    for (const it of remito.items || []) if (it.articleId && !it.fromOrder) s = addMove(s, { articleId: it.articleId, date: remito.date, qty: -it.qty, kind: 'venta', refId: remito.id, note: 'Remito ' + remito.number }).state;
    return s;
  }
  function revertRemito(state, remito, date) {
    let s = state;
    for (const it of remito.items || []) if (it.articleId && !it.fromOrder) s = addMove(s, { articleId: it.articleId, date: date || remito.date, qty: it.qty, kind: 'anulacion', refId: remito.id, note: 'Anulación remito ' + remito.number }).state;
    return s;
  }
  function returnArticles(state, { date, items, note, refId }) {
    let s = state;
    for (const it of items || []) {
      const q = qtyOf(it.qty);
      if (!q || q <= 0) continue;
      const r = addMove(s, { articleId: it.articleId, date, qty: q, kind: 'devolucion', refId, note });
      if (r.ok) s = r.state;
    }
    return s;
  }
  // Renglón de remito armado desde un artículo (precio de venta y costo del momento).
  function lineFromArticle(a, qty = 1) { return { desc: a.name, code: a.barcode || a.code || '', qty, price: a.price == null ? '' : a.price, listPrice: a.price == null ? null : a.price, articleId: a.id, cost: a.cost, decimal: a.unit && a.unit !== 'unidad' }; }
  // Baja de mercadería (rotura, robo, regalo…): sale del stock en el momento, con su motivo y su costo.
  function writeOff(state, { articleId, qty, date, reason }) {
    const a = arts(state).find(x => x.id === articleId);
    if (!a) return { ok: false, error: 'No encontré ese artículo.' };
    const q = qtyOf(qty);
    if (q == null || q <= 0) return { ok: false, error: 'Poné cuántas unidades salen.' };
    const why = C.cleanName(reason || '');
    if (!why) return { ok: false, error: 'Elegí o escribí el motivo.' };
    return addMove(state, { articleId, date: date || C.isoDate(new Date()), qty: -q, kind: 'baja', note: why, cost: a.cost == null ? null : a.cost });
  }

  /* ---------- Conteo de stock ---------- */
  // Se cuenta lo que hay; la diferencia se ajusta con un motivo.
  function countDiff(state, counts) {
    const st = stockMap(state);
    return Object.entries(counts).map(([articleId, counted]) => {
      const c = qtyOf(counted);
      if (c == null) return null;
      const sys = st.get(articleId) || 0;
      return { articleId, system: sys, counted: c, diff: r2(c - sys) };
    }).filter(Boolean);
  }
  function applyCount(state, { date, counts, reason }) {
    const rows = countDiff(state, counts).filter(x => x.diff !== 0);
    if (!rows.length) return { ok: false, error: 'No hay diferencias para ajustar.' };
    if (!C.cleanName(reason || '')) return { ok: false, error: 'Elegí o escribí el motivo de la diferencia.' };
    let s = state;
    for (const x of rows) s = addMove(s, { articleId: x.articleId, date, qty: x.diff, kind: 'ajuste', note: reason }).state;
    return { ok: true, adjusted: rows.length, state: { ...s, stockCounts: [...(state.stockCounts || []), { id: C.uid('cnt'), date, reason: C.cleanName(reason), rows }] } };
  }

  /* ---------- Mínimo y máximo ---------- */
  // Estado a simple vista: sin stock, bajo el mínimo, bien o sobre el máximo.
  function stockStatus(a, q) {
    if (q <= 0) return 'sin';
    if (a.minStock != null && q <= a.minStock) return 'bajo';
    if (a.maxStock != null && q > a.maxStock) return 'sobre';
    return 'ok';
  }
  // Pone el mismo mínimo y máximo a todos los artículos de un rubro (o a todos). Lo vacío no se toca.
  function setLimitsBulk(state, { rubroId = null, min = '', max = '' } = {}) {
    const has = v => !(v === '' || v == null);
    if (!has(min) && !has(max)) return { ok: false, error: 'Poné el mínimo, el máximo o los dos.' };
    const mn = has(min) ? qtyOf(min) : null, mx = has(max) ? qtyOf(max) : null;
    if ((has(min) && (mn == null || mn < 0)) || (has(max) && (mx == null || mx < 0))) return { ok: false, error: 'Poné números de 0 para arriba.' };
    if (mn != null && mx != null && mx < mn) return { ok: false, error: 'El máximo no puede ser menor que el mínimo.' };
    let n = 0;
    const articles = arts(state).map(a => {
      if (!a.active || (rubroId && a.rubroId !== rubroId)) return a;
      const b = { ...a };
      if (mn != null) b.minStock = mn;
      if (mx != null) b.maxStock = mx;
      if (b.minStock != null && b.maxStock != null && b.maxStock < b.minStock) { if (mn != null) b.maxStock = null; else b.minStock = null; }
      n++; return b;
    });
    if (!n) return { ok: false, error: 'No hay artículos en ese rubro.' };
    return { ok: true, count: n, state: { ...state, articles } };
  }
  // Qué reponer: artículos en o bajo el mínimo, y cuánto pedir para llegar al máximo. Agrupado por proveedor.
  function reposicion(state, { rubroId = null } = {}) {
    const st = stockMap(state);
    const sup = new Map((state.suppliers || []).map(p => [p.id, p.name]));
    const rows = [];
    for (const a of arts(state)) {
      if (!a.active || a.type !== 'producto' || a.minStock == null || (rubroId && a.rubroId !== rubroId)) continue;
      const q = st.get(a.id) || 0;
      if (q > a.minStock) continue;
      const pedir = a.maxStock != null ? r2(a.maxStock - q) : null;
      rows.push({ article: a, qty: q, min: a.minStock, max: a.maxStock, pedir, costo: pedir != null && a.cost != null ? r2(pedir * a.cost) : null, supplier: a.supplierId ? sup.get(a.supplierId) || '—' : 'Sin proveedor' });
    }
    rows.sort((x, y) => x.supplier.localeCompare(y.supplier, 'es') || x.article.name.localeCompare(y.article.name, 'es'));
    const groups = [];
    for (const r of rows) { let g = groups.find(x => x.supplier === r.supplier); if (!g) groups.push(g = { supplier: r.supplier, rows: [], costo: 0 }); g.rows.push(r); g.costo = r2(g.costo + (r.costo || 0)); }
    return { rows, groups, costo: r2(rows.reduce((t, r) => t + (r.costo || 0), 0)) };
  }

  /* ---------- Resúmenes ---------- */
  function summary(state, { type = null, rubroId = null, supplierId = null } = {}) {
    const st = stockMap(state);
    let units = 0, atCost = 0, atPrice = 0, low = [], negative = [], noCost = 0;
    for (const a of arts(state)) {
      if (!a.active || (type && a.type !== type) || (rubroId && a.rubroId !== rubroId) || (supplierId && a.supplierId !== supplierId)) continue;
      const q = st.get(a.id) || 0;
      if (q > 0) { units += q; atCost += q * (a.cost || 0); atPrice += q * (a.price || 0); }
      if (q > 0 && a.cost == null) noCost++;
      if (q < 0) negative.push({ article: a, qty: q });
      else if (a.minStock != null && q <= a.minStock) low.push({ article: a, qty: q });
    }
    return { units: r2(units), atCost: r2(atCost), atPrice: r2(atPrice), potentialGain: r2(atPrice - atCost), low, negative, noCost };
  }

  /* ---------- Importar artículos desde Excel ---------- */
  const IMPORT_FIELDS = {
    name: { label: 'Descripción', required: true, exact: ['descripcion', 'articulo', 'producto', 'nombre', 'detalle'], contains: ['descripcion', 'articulo', 'producto', 'nombre'] },
    code: { label: 'Código', exact: ['codigo', 'cod', 'sku', 'id', 'cod articulo', 'codigo articulo'], contains: ['codigo', 'sku'], exclude: ['barra', 'ean', 'proveedor', 'postal'] },
    barcode: { label: 'Código de barras', exact: ['ean', 'barras', 'codigo de barras', 'cod barras', 'upc'], contains: ['barra', 'ean', 'upc'] },
    rubro: { label: 'Rubro', exact: ['rubro', 'categoria', 'familia', 'linea', 'seccion'], contains: ['rubro', 'categoria', 'familia'] },
    supplier: { label: 'Proveedor', exact: ['proveedor', 'marca'], contains: ['proveedor', 'marca'] },
    size: { label: 'Talle', exact: ['talle', 'talla', 'medida'], contains: ['talle', 'talla'] },
    color: { label: 'Color', exact: ['color', 'colores'], contains: ['color'] },
    minStock: { label: 'Stock mínimo', exact: ['minimo', 'stock minimo', 'min', 'cant minima', 'cantidad minima'], contains: ['minimo', 'minima'] },
    maxStock: { label: 'Stock máximo', exact: ['maximo', 'stock maximo', 'max', 'cant maxima', 'cantidad maxima'], contains: ['maximo', 'maxima'] },
    qty: { label: 'Cantidad en stock', exact: ['stock', 'cantidad', 'existencia', 'cant', 'unidades'], contains: ['stock', 'existencia', 'cantidad'], exclude: ['minim', 'maxim'] },
    cost: { label: 'Precio de costo', exact: ['costo', 'precio costo', 'precio de costo', 'p costo'], contains: ['costo'] },
    price: { label: 'Precio de venta', exact: ['precio', 'venta', 'precio venta', 'precio de venta', 'pvp', 'p venta', 'lista'], contains: ['venta', 'pvp', 'precio'] },
  };
  function detectColumns(rows) { return T.detectHeader(rows, IMPORT_FIELDS); }
  function planImport(state, rows, headerRow, columns) {
    if (columns.name == null) return { ok: false, error: 'Elegí cuál columna tiene la descripción.' };
    const items = [], ignored = [];
    const seen = new Set();
    for (const r of T.dataRows(rows, headerRow, columns.name)) {
      const raw = f => (columns[f] == null ? null : r.cells[columns[f]]);
      const txt = f => (columns[f] == null ? '' : T.cellText(raw(f)));
      const name = C.cleanName(txt('name'));
      if (!name) { ignored.push({ row: r.rowNumber, reason: 'Sin descripción' }); continue; }
      const code = txt('code'), barcode = txt('barcode');
      const key = code || barcode || C.normalizeText(name);
      if (seen.has(key)) { ignored.push({ row: r.rowNumber, reason: 'Repetido en la planilla' }); continue; }
      seen.add(key);
      const n = f => { const v = raw(f); if (v == null || v === '') return null; const x = T.cellNumber(v); return x == null ? null : x; };
      items.push({ row: r.rowNumber, name, code, barcode, rubro: C.cleanName(txt('rubro')), supplier: C.cleanName(txt('supplier')), size: C.cleanName(txt('size')), color: C.cleanName(txt('color')), qty: n('qty'), cost: n('cost'), price: n('price'), minStock: n('minStock'), maxStock: n('maxStock') });
    }
    // Los que ya están cargados: por código, por código de barras o por descripción (con el mismo talle y color).
    const st = stockMap(state);
    let added = 0, updated = 0;
    for (const it of items) {
      const m = matchExisting(state, it);
      if (!m) { added++; continue; }
      updated++;
      const a = m.article;
      it.match = { id: a.id, by: m.by, name: a.name, code: a.code || '', qtyNow: st.get(a.id) || 0, changes: importChanges(a, it) };
    }
    return { ok: true, items, ignored, summary: { total: items.length, added, updated, ignored: ignored.length } };
  }
  const sameVariant = (a, it) => C.normalizeText(a.size || '') === C.normalizeText(it.size || '') && C.normalizeText(a.color || '') === C.normalizeText(it.color || '');
  function matchExisting(state, it) {
    const list = arts(state);
    let a = it.code && list.find(x => x.code === it.code); if (a) return { article: a, by: 'código' };
    a = it.barcode && list.find(x => x.barcode === it.barcode); if (a) return { article: a, by: 'código de barras' };
    a = list.find(x => sameName(x.name, it.name) && sameVariant(x, it)); if (a) return { article: a, by: 'descripción' };
    return null;
  }
  // Qué cambiaría en un artículo ya cargado (para mostrarlo antes de importar).
  function importChanges(a, it) {
    const out = [];
    const ch = (label, from, to) => { if (to != null && to !== '' && from !== to) out.push({ label, from: from == null || from === '' ? null : from, to }); };
    ch('Costo', a.cost, it.cost); ch('Precio de venta', a.price, it.price);
    ch('Stock mínimo', a.minStock, it.minStock); ch('Stock máximo', a.maxStock, it.maxStock);
    if (it.barcode && !a.barcode) ch('Código de barras', null, it.barcode);
    if (it.size && !a.size) ch('Talle', null, it.size);
    if (it.color && !a.color) ch('Color', null, it.color);
    return out;
  }
  // qtyMode para los que ya estaban: 'no' (no se toca el stock), 'sumar' (entró mercadería) o 'reemplazar' (es un conteo).
  // skip: filas (número de fila de la planilla) de artículos ya cargados que NO se actualizan.
  function applyImport(state, plan, { date = C.isoDate(new Date()), type = 'producto', qtyMode = 'no', skip = [] } = {}) {
    let s = state;
    const skipped = new Set(skip);
    let qtyMoves = 0;
    for (const it of plan.items) {
      if (it.match && skipped.has(it.row)) continue;
      let rubroId = null, supplierId = null;
      if (it.rubro) { const r = addRubro(s, it.rubro); s = r.state; rubroId = r.rubro.id; }
      if (it.supplier) {
        const found = (s.suppliers || []).find(p => sameName(p.name, it.supplier));
        if (found) supplierId = found.id; else { const r = PV.addSupplier(s, { name: it.supplier }); if (r.ok) { s = r.state; supplierId = r.supplier.id; } }
      }
      const mm = it.match ? { article: arts(s).find(a => a.id === it.match.id) } : matchExisting(s, it);
      const cur = mm && mm.article;
      if (cur) {
        if (it.qty != null && qtyMode !== 'no') {
          const now = stockOf(s, cur.id);
          const q = qtyMode === 'sumar' ? it.qty : r2(it.qty - now);
          if (q) { const mv = addMove(s, { articleId: cur.id, date, qty: q, kind: qtyMode === 'sumar' ? 'ingreso' : 'ajuste', note: qtyMode === 'sumar' ? 'Entró mercadería (planilla)' : 'Conteo por planilla' }); if (mv.ok) { s = mv.state; qtyMoves++; } }
        }
        const patch = {};
        if (it.cost != null) patch.cost = it.cost;
        if (it.price != null) { patch.price = it.price; patch.priceMode = 'precio'; }
        if (rubroId && !cur.rubroId) patch.rubroId = rubroId;
        if (supplierId && !cur.supplierId) patch.supplierId = supplierId;
        if (it.barcode && !cur.barcode) patch.barcode = it.barcode;
        if (it.size && !cur.size) patch.size = it.size;
        if (it.color && !cur.color) patch.color = it.color;
        if (it.minStock != null) patch.minStock = it.minStock;
        if (it.maxStock != null) patch.maxStock = it.maxStock;
        const r = updateArticle(s, cur.id, patch, { source: 'importación' }); if (r.ok) s = r.state;
      } else {
        const r = addArticle(s, { name: it.name, code: it.code, barcode: it.barcode, size: it.size, color: it.color, rubroId, supplierId, cost: it.cost, price: it.price, priceMode: 'precio', type, initialQty: it.qty, minStock: it.minStock, maxStock: it.maxStock, date }, date);
        if (r.ok) s = r.state;
      }
    }
    return { ok: true, state: s, qtyMoves };
  }

  return {
    TYPES, MOVE_KINDS, REASONS, addRubro, renameRubro, removeRubro,
    priceFromMarkup, margin, formatCode, addArticle, updateArticle, removeArticle, findByCode, search, resetStock,
    applyRemito, revertRemito, returnArticles, lineFromArticle, writeOff, WRITE_OFF_REASONS,
    addMove, stockOf, stockMap, articleMoves, shortages, shortageText, countDiff, applyCount, summary,
    IMPORT_FIELDS, detectColumns, planImport, applyImport, matchExisting, stockStatus, setLimitsBulk, reposicion,
  };
});
