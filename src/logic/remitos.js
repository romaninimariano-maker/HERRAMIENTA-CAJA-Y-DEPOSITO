/*
 * Cadelo — remitos: la carga madre. Importar desde cualquier Excel, generar
 * remitos propios con numeración correlativa, anular y detectar números faltantes.
 * Funciones puras. Sin pantallas.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'), root.CadeloClients || req('./clients.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloRemitos = api;
})(typeof self !== 'undefined' ? self : this, function (C, T, K) {
  'use strict';

  const ANNUL_REASONS = ['Cancelado por el cliente', 'Error de carga', 'Sin stock', 'El cliente no lo quiso al recibirlo'];

  /* ---------- Números de remito ---------- */

  // "RMV X 0001-00002734" -> { pv: "0001", n: 2734, series: "RMV X 0001" }
  function parseNumber(num) {
    const s = String(num || '').trim();
    const m = s.match(/^(.*?)(\d{1,5})\s*-\s*(\d{1,10})$/);
    if (m) return { series: (m[1].trim() + ' ' + m[2].padStart(4, '0')).trim(), pv: m[2].padStart(4, '0'), n: Number(m[3]) };
    const m2 = s.match(/^(.*?)(\d+)$/);
    if (m2) return { series: m2[1].trim() || '—', pv: '', n: Number(m2[2]) };
    return null;
  }

  function sameNumber(a, b) {
    const pa = parseNumber(a), pb = parseNumber(b);
    if (pa && pb) return pa.series.replace(/\s+/g, '') === pb.series.replace(/\s+/g, '') && pa.n === pb.n;
    return C.normalizeText(a) === C.normalizeText(b);
  }

  function findByNumber(state, number) {
    return state.remitos.find(r => sameNumber(r.number, number)) || null;
  }

  // Números que faltan dentro de cada serie, entre el más chico y el más grande cargados.
  // own: true → solo los remitos hechos en Cadelo (los importados de planillas suelen venir salteados).
  function missingNumbers(state, { maxList = 50, own = false } = {}) {
    const bySeries = new Map();
    // Los números que tienen reservados las cargas abiertas no cuentan como faltantes.
    for (const r of [...state.remitos.filter(x => !own || x.source === 'propio'), ...(state.cargas || []).filter(c => c.number)]) {
      const p = parseNumber(r.number);
      if (!p) continue;
      if (!bySeries.has(p.series)) bySeries.set(p.series, new Set());
      bySeries.get(p.series).add(p.n);
    }
    const out = [];
    for (const [series, set] of bySeries) {
      const nums = [...set].sort((a, b) => a - b);
      const gaps = [];
      for (let i = 1; i < nums.length; i++) {
        for (let k = nums[i - 1] + 1; k < nums[i]; k++) { gaps.push(k); if (gaps.length > 5000) break; }
      }
      if (gaps.length) out.push({ series, count: gaps.length, numbers: gaps.slice(0, maxList) });
    }
    return out;
  }

  /* ---------- Importes ---------- */

  function amounts(total, fiscal) { return C.splitIva(total, fiscal); }

  /* ---------- Importar desde Excel ---------- */

  const IMPORT_FIELDS = {
    date: { label: 'Fecha', required: true, exact: ['fecha', 'fecha remito', 'fecha comprobante', 'fecha de emision'], contains: ['fecha'] },
    number: { label: 'Número de remito', required: true, exact: ['remito', 'numero', 'nro', 'comprobante', 'numero remito', 'nro remito', 'numero de remito', 'n remito'], contains: ['remito', 'comprobante', 'numero'], exclude: ['cliente'] },
    clientName: { label: 'Nombre del cliente', required: true, exact: ['descripcion cliente', 'clienta', 'nombre', 'razon social', 'nombre cliente', 'denominacion'], contains: ['descripcion cliente', 'razon social', 'nombre cliente', 'clienta', 'nombre', 'denominacion'] },
    clientCode: { label: 'Código de cliente', exact: ['cliente', 'cod cliente', 'codigo cliente', 'codigo', 'nro cliente'], contains: ['codigo cliente', 'codigo de cliente', 'cod cliente', 'nro cliente'] },
    units: { label: 'Unidades', exact: ['cantidad', 'unidades', 'cant', 'articulos', 'prendas'], contains: ['cantidad', 'unidades', 'articulos'] },
    total: { label: 'Importe total', required: true, exact: ['total', 'importe', 'importe total', 'monto', 'total final'], contains: ['total', 'importe', 'monto'], exclude: ['sin imp', 'sin iva', 'neto', 'impuesto'] },
  };

  function detectRemitoColumns(rows) { return T.detectHeader(rows, IMPORT_FIELDS); }

  function planRemitoImport(state, rows, headerRow, columns) {
    for (const [f, spec] of Object.entries(IMPORT_FIELDS)) if (spec.required && columns[f] == null) return { ok: false, error: 'Elegí la columna de: ' + spec.label + '.' };
    const data = T.dataRows(rows, headerRow, columns.number);
    const items = []; const ignored = [];
    const seenInFile = new Set();
    for (const r of data) {
      const cell = f => (columns[f] == null ? null : r.cells[columns[f]]);
      const number = T.cellText(cell('number'));
      const date = T.cellDate(cell('date'));
      const total = T.cellNumber(cell('total'));
      const unitsRaw = T.cellNumber(cell('units'));
      const clientName = C.cleanName(T.cellText(cell('clientName')));
      const clientCode = T.cellText(cell('clientCode'));
      if (!number) { ignored.push({ row: r.rowNumber, reason: 'Sin número' }); continue; }
      if (!date) { ignored.push({ row: r.rowNumber, number, reason: 'Fecha que no se entiende' }); continue; }
      if (total == null || total <= 0) { ignored.push({ row: r.rowNumber, number, reason: 'Importe vacío o en cero' }); continue; }
      if (!clientName && !clientCode) { ignored.push({ row: r.rowNumber, number, reason: 'Sin cliente' }); continue; }
      const key = C.normalizeText(number);
      if (seenInFile.has(key)) { ignored.push({ row: r.rowNumber, number, reason: 'Repetido dentro del archivo' }); continue; }
      seenInFile.add(key);
      items.push({ row: r.rowNumber, number, date, total: C.round2(total), units: unitsRaw == null ? null : Math.round(unitsRaw), clientName, clientCode });
    }
    // Clasificar contra lo ya cargado.
    const newClients = new Map();
    let added = 0, existing = 0, changed = 0, corrected = 0;
    for (const it of items) {
      const prev = findByNumber(state, it.number);
      if (!prev) {
        added++; it.status = 'nuevo';
        const cli = resolveClient(state, it);
        if (!cli) newClients.set((it.clientCode || '') + '|' + C.normalizeText(it.clientName), it.clientName || it.clientCode);
      } else if (prev.corrected) {
        // Ya se corrigió en Cadelo: manda Cadelo, la importación no lo pisa.
        if (prev.total !== it.total || (it.units != null && prev.units !== it.units)) { corrected++; it.status = 'corregido'; it.prevTotal = prev.total; it.prevUnits = prev.units; }
        else { existing++; it.status = 'igual'; }
      } else if (prev.total !== it.total || (it.units != null && prev.units !== it.units)) {
        changed++; it.status = 'cambio'; it.prevTotal = prev.total; it.prevUnits = prev.units;
      } else { existing++; it.status = 'igual'; }
    }
    const totalNew = C.round2(items.filter(i => i.status === 'nuevo').reduce((s, i) => s + i.total, 0));
    return { ok: true, items, ignored, summary: { total: items.length, added, existing, changed, corrected, ignored: ignored.length, newClients: newClients.size, totalNew } };
  }

  function resolveClient(state, it) {
    if (it.clientCode) { const c = K.clientByCode(state, it.clientCode); if (c) return c; }
    if (it.clientName) {
      const key = C.normalizeText(it.clientName).split(' ').sort().join(' ');
      const c = state.clients.find(x => C.normalizeText(x.name).split(' ').sort().join(' ') === key);
      if (c) return c;
    }
    return null;
  }

  function applyRemitoImport(state, plan, { today = C.isoDate(new Date()), applyChanges = true, sourceName = null } = {}) {
    let s = { ...state, remitos: state.remitos.slice(), clients: state.clients.slice() };
    let createdClients = 0;
    for (const it of plan.items) {
      if (it.status === 'nuevo') {
        let cli = resolveClient(s, it);
        if (!cli) {
          const r = K.addClient(s, { name: it.clientName || ('Cliente ' + it.clientCode), codes: it.clientCode ? [it.clientCode] : [] }, { force: true });
          s = r.state; cli = r.client; createdClients++;
        } else if (it.clientCode && !cli.codes.includes(it.clientCode)) {
          s = { ...s, clients: s.clients.map(c => c.id === cli.id ? { ...c, codes: [...c.codes, it.clientCode] } : c) };
        }
        const a = amounts(it.total, s.business.fiscal);
        s.remitos.push({
          id: C.uid('rem'), number: it.number, source: 'importado', sourceName: sourceName || null, date: it.date, clientId: cli.id, clientName: cli.name,
          units: it.units, total: a.total, neto: a.neto, iva: a.iva, items: [], notes: '', status: 'vigente', annulment: null, history: [], createdAt: today,
        });
      } else if (it.status === 'cambio' && applyChanges) {
        s.remitos = s.remitos.map(r => {
          if (!sameNumber(r.number, it.number)) return r;
          const a = amounts(it.total, s.business.fiscal);
          return { ...r, total: a.total, neto: a.neto, iva: a.iva, units: it.units == null ? r.units : it.units,
            history: [...(r.history || []), { date: today, what: 'Cambió en la importación', from: { total: r.total, units: r.units }, to: { total: a.total, units: it.units } }] };
        });
      }
    }
    return { ok: true, state: s, createdClients };
  }

  /* ---------- Generar remito propio ---------- */

  function lineTotals(lines) {
    let units = 0, total = 0;
    for (const l of lines) { units += l.qty; total += l.qty * l.price; }
    return { units, total: C.round2(total) };
  }

  function cleanLines(lines) {
    const out = [];
    for (const l of lines || []) {
      const desc = C.cleanName(l.desc);
      const qty = Number(String(l.qty == null ? '' : l.qty).replace(',', '.'));
      const price = C.parseMoney(l.price);
      if (!desc && !l.qty && (l.price == null || l.price === '')) continue;
      if (!desc) return { ok: false, error: 'Falta la descripción en una línea del detalle.' };
      if (!Number.isFinite(qty) || qty <= 0 || (!l.decimal && !Number.isInteger(qty))) return { ok: false, error: 'La cantidad de «' + desc + '» tiene que ser un número entero.' };
      if (price == null || price < 0) return { ok: false, error: 'Falta el precio de «' + desc + '».' };
      // Descuento en % del renglón: el precio queda rebajado y se guarda el de antes (para Control y rentabilidad).
      const dv = l.disc == null || l.disc === '' ? null : Number(String(l.disc).replace('%', '').replace(',', '.').trim());
      if (dv != null && (!Number.isFinite(dv) || dv < 0 || dv > 100)) return { ok: false, error: 'El descuento de «' + desc + '» tiene que ser un porcentaje entre 0 y 100.' };
      const it = dv ? { desc, qty, price: C.round2(price * (1 - dv / 100)), gross: price, disc: dv } : { desc, qty, price };
      const code = C.cleanName(l.code || '');
      if (code) it.code = code;
      // Renglón del stock: queda unido al artículo, con su costo de ese día (para la rentabilidad bruta).
      if (l.articleId) { it.articleId = l.articleId; it.cost = l.cost == null || l.cost === '' ? null : Number(l.cost); if (l.fromOrder) it.fromOrder = true; if (l.listPrice != null && l.listPrice !== '' && Number.isFinite(Number(l.listPrice))) it.listPrice = Number(l.listPrice); }
      // Mano de obra de una orden de trabajo: no lleva mercadería, su costo es cero.
      else if (l.labor) { it.labor = true; it.cost = 0; }
      out.push(it);
    }
    return { ok: true, lines: out };
  }

  /* ---------- Descuento al total ---------- */
  const DISCOUNT_REASONS = ['Promoción', 'Cliente frecuente', 'Pago en efectivo', 'Mercadería con falla'];
  // discount: { kind: 'monto' | 'pct', value, reason }. Sin valor, no hay descuento. El motivo es obligatorio.
  function discountOf(subtotal, discount) {
    if (!discount) return { ok: true, info: null };
    const raw = discount.value;
    if (raw == null || String(raw).trim() === '') return { ok: true, info: null };
    const kind = discount.kind === 'pct' ? 'pct' : 'monto';
    let value, amount;
    if (kind === 'pct') {
      value = Number(String(raw).replace('%', '').replace(',', '.').trim());
      if (!Number.isFinite(value) || value <= 0 || value > 100) return { ok: false, error: 'El descuento al total tiene que ser un porcentaje entre 1 y 100.' };
      amount = C.round2(subtotal * value / 100);
    } else {
      value = C.parseMoney(raw);
      if (value == null || value <= 0) return { ok: false, error: 'El descuento al total no se entiende.' };
      amount = C.round2(value);
    }
    if (!amount) return { ok: true, info: null };
    if (amount > subtotal) return { ok: false, error: 'El descuento no puede ser mayor que el total del remito.' };
    const reason = C.cleanName(discount.reason || '');
    if (!reason) return { ok: false, error: 'Elegí o escribí el motivo del descuento.' };
    return { ok: true, info: { kind, value, amount, reason } };
  }

  function createRemito(state, { date, clientId, units, total, lines, notes, aliasAccountId, discount, number: fixedNumber, today = C.isoDate(new Date()) }) {
    const cli = state.clients.find(c => c.id === clientId);
    if (!cli) return { ok: false, error: 'Elegí el cliente.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    const cl = cleanLines(lines);
    if (!cl.ok) return cl;
    let u, t;
    if (cl.lines.length) { const lt = lineTotals(cl.lines); u = lt.units; t = lt.total; }
    else {
      t = C.parseMoney(total);
      u = units === '' || units == null ? null : Number(units);
      if (t == null || t <= 0) return { ok: false, error: 'Poné el importe total.' };
      if (u != null && (!Number.isInteger(u) || u < 0)) return { ok: false, error: 'Las unidades tienen que ser un número entero.' };
    }
    const dsc = discountOf(t, discount); if (!dsc.ok) return dsc;
    const subtotal = t;
    if (dsc.info) t = C.round2(t - dsc.info.amount);
    // Si viene de una carga con número reservado, usa ese número y no mueve la numeración.
    const keep = !!fixedNumber && !findByNumber(state, fixedNumber);
    const nx = keep ? null : nextNumber(state);
    const number = keep ? fixedNumber : nx.number;
    const a = amounts(t, state.business.fiscal);
    const acc = aliasAccountId ? state.accounts.find(x => x.id === aliasAccountId && x.alias) : null;
    if (aliasAccountId && !acc) return { ok: false, error: 'Esa cuenta no tiene alias cargado.' };
    const rem = { id: C.uid('rem'), number, source: 'propio', date, clientId: cli.id, clientName: cli.name, units: u, total: a.total, neto: a.neto, iva: a.iva,
      items: cl.lines, notes: C.cleanName(notes), payTo: acc ? { alias: acc.alias, account: acc.name } : null, status: 'vigente', annulment: null, history: [], createdAt: today };
    if (dsc.info) { rem.subtotal = subtotal; rem.discount = dsc.info; }
    if (keep) rem.cargaNumber = fixedNumber;
    return { ok: true, remito: rem, state: { ...state, remitos: [...state.remitos, rem], remitoNumbering: keep ? state.remitoNumbering : nx.numbering } };
  }

  // Próximo número de remito libre (saltea los usados por remitos y los reservados por cargas).
  function nextNumber(state) {
    const { prefix, next } = state.remitoNumbering;
    let n = next, number = C.formatRemitoNumber(prefix, n);
    while (findByNumber(state, number) || (state.cargas || []).some(c => c.number === number)) { n++; number = C.formatRemitoNumber(prefix, n); }
    return { number, numbering: { prefix, next: n + 1 } };
  }

  /* ---------- Enviado / descargado ---------- */
  // Un remito hecho en Cadelo que nunca se descargó ni se mandó se entiende que no llegó al cliente.
  const HOW = { descarga: 'Descargado', whatsapp: 'Enviado por WhatsApp', compartido: 'Compartido desde el celular', manual: 'Mandado de otra forma' };
  function markSent(state, id, { how = 'descarga', date = C.isoDate(new Date()) } = {}) {
    const r = state.remitos.find(x => x.id === id);
    if (!r) return { ok: false, error: 'No encontré ese remito.' };
    if (!HOW[how]) return { ok: false, error: 'Forma de envío inválida.' };
    const upd = { ...r, sent: { how, date }, history: [...(r.history || []), { date, what: HOW[how] }] };
    return { ok: true, state: { ...state, remitos: state.remitos.map(x => x.id === id ? upd : x) } };
  }
  function notSent(state) { return state.remitos.filter(r => r.source === 'propio' && r.status === 'vigente' && !r.sent); }
  // En $ 0 por una promo (100 % de descuento al total o en todos los renglones sin precio): no es un error.
  function isFullDiscount(r) {
    if (r.discount && r.subtotal > 0 && r.discount.amount >= r.subtotal) return true;
    const items = r.items || [];
    return items.length > 0 && items.some(i => Number(i.disc) >= 100) && items.every(i => (Number(i.price) || 0) > 0 || Number(i.disc) >= 100);
  }
  function zeroAmount(state) { return state.remitos.filter(r => r.status === 'vigente' && !(r.total > 0) && !isFullDiscount(r)); }
  function madeOn(state, date) { const l = state.remitos.filter(r => r.status === 'vigente' && (r.createdAt || r.date) === date && r.source === 'propio'); return { list: l, count: l.length, total: C.round2(l.reduce((t, r) => t + (r.total || 0), 0)) }; }

  /* ---------- Anular ---------- */

  function annulRemito(state, id, { date, reason, today = C.isoDate(new Date()) }) {
    const r = state.remitos.find(x => x.id === id);
    if (!r) return { ok: false, error: 'No encontré ese remito.' };
    if (r.status === 'anulado') return { ok: false, error: 'Ese remito ya está anulado.' };
    const why = C.cleanName(reason);
    if (!why) return { ok: false, error: 'Elegí o escribí el motivo.' };
    if (!date) return { ok: false, error: 'Poné la fecha de anulación.' };
    if (date < r.date) return { ok: false, error: 'La anulación no puede ser anterior al remito.' };
    const upd = { ...r, status: 'anulado', annulment: { date, reason: why }, history: [...(r.history || []), { date: today, what: 'Anulado: ' + why }] };
    return { ok: true, state: { ...state, remitos: state.remitos.map(x => x.id === id ? upd : x) } };
  }

  /* ---------- Consultas ---------- */

  function clientRemitos(state, clientId) {
    return state.remitos.filter(r => r.clientId === clientId).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  }

  // status 'enviado': los que se mandaron (descargados, por WhatsApp, compartidos o de otra forma); sentFrom/sentTo filtran por el día en que se mandaron.
  function filterRemitos(state, { q = '', status = 'todos', origin = 'todos', from = null, to = null, sentFrom = null, sentTo = null } = {}) {
    const nq = C.normalizeText(q);
    const out = state.remitos.filter(r => {
      if (status === 'enviado') {
        if (!r.sent) return false;
        if (sentFrom && r.sent.date < sentFrom) return false;
        if (sentTo && r.sent.date > sentTo) return false;
      } else if (status !== 'todos' && r.status !== status) return false;
      if (origin !== 'todos' && r.source !== origin) return false;
      if (from && r.date < from) return false;
      if (to && r.date > to) return false;
      if (nq) {
        // También por código de artículo (el de la pistola o el de Cadelo).
        const codes = (r.items || []).map(it => { const a = it.articleId ? (state.articles || []).find(x => x.id === it.articleId) : null; return [it.code, a && a.barcode, a && a.code].filter(Boolean).join(' '); }).join(' ');
        const hay = C.normalizeText(r.number + ' ' + r.clientName + ' ' + codes);
        if (!nq.split(' ').every(t => hay.includes(t))) return false;
      }
      return true;
    });
    if (status === 'enviado') return out.sort((a, b) => b.sent.date.localeCompare(a.sent.date) || b.number.localeCompare(a.number));
    return out.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  }
  // Si el remito se modificó DESPUÉS de habérselo mandado a la clienta, el día del último cambio:
  // el remito nuevo sale con la leyenda «Actualizado» para diferenciarlo del que ya tiene.
  function updatedOn(r) {
    const hs = (r && r.history) || [], sentTxt = new Set(Object.values(HOW));
    for (let k = hs.length - 1; k >= 0; k--) {
      if (!(hs[k].from && hs[k].to)) continue;
      return hs.slice(0, k).some(x => sentTxt.has(x.what)) ? hs[k].date : null;
    }
    return null;
  }
  // Quién lo mandó: el que firmó esa anotación en el historial.
  function sentBy(r) {
    if (!r || !r.sent) return '';
    if (r.sent.by) return r.sent.by;
    const hs = (r.history || []).filter(x => x.what === HOW[r.sent.how] && x.date === r.sent.date);
    return (hs[0] && hs[0].by) || '';
  }

  function totals(remitos) {
    const v = remitos.filter(r => r.status === 'vigente');
    return { count: remitos.length, vigentes: v.length, units: v.reduce((s, r) => s + (r.units || 0), 0), total: C.round2(v.reduce((s, r) => s + r.total, 0)) };
  }

  // Si se unen dos clientes, sus remitos pasan a la que queda.
  function reassignClient(state, fromId, toId) {
    const to = state.clients.find(c => c.id === toId);
    if (!to) return state;
    // Todo lo que nombra a la cliente pasa a la que queda: remitos, cobros, envíos, órdenes, cambios.
    const out = { ...state };
    for (const [k, v] of Object.entries(state)) {
      if (!Array.isArray(v) || k === 'clients' || !v.some(x => x && x.clientId === fromId)) continue;
      out[k] = v.map(x => (x && x.clientId === fromId ? { ...x, clientId: toId, ...('clientName' in x ? { clientName: to.name } : {}) } : x));
    }
    if (Array.isArray(state.recentClients)) out.recentClients = state.recentClients.map(x => (x === fromId ? toId : x)).filter((x, i, a) => a.indexOf(x) === i);
    return out;
  }

  // Une pares de clientes repetidas. Queda la que tiene más movimiento (remitos y cobros), con su nombre;
  // de la otra se suman los códigos y los datos que falten. Los pares que ya no están se saltean.
  function mergePairs(state, pairs) {
    let s = state, merged = 0;
    const activity = id => s.remitos.filter(r => r.clientId === id).length + (s.movements || []).filter(m => m.clientId === id).length;
    for (const [a, b] of pairs) {
      if (!s.clients.some(c => c.id === a) || !s.clients.some(c => c.id === b) || a === b) continue;
      const [keep, drop] = activity(b) > activity(a) ? [b, a] : [a, b];
      const r = K.mergeClients(s, keep, drop);
      if (!r.ok) continue;
      s = reassignClient(r.state, drop, keep); merged++;
    }
    return { ok: true, state: s, merged };
  }

  // Arreglo: uniones hechas con versiones anteriores solo pasaban los remitos. Lo que quedó a nombre de
  // una cliente que ya no existe (cobros, envíos…) pasa a la que quedó, según el registro de uniones.
  function repairMerged(state) {
    const map = state.mergedClients || {};
    const alive = new Set(state.clients.map(c => c.id));
    const target = id => { let t = map[id], n = 0; while (t && !alive.has(t) && map[t] && n++ < 20) t = map[t]; return t && alive.has(t) ? t : null; };
    let s = state, moved = 0;
    for (const [k, v] of Object.entries(state)) {
      if (!Array.isArray(v) || k === 'clients') continue;
      for (const x of v) if (x && x.clientId && !alive.has(x.clientId) && target(x.clientId)) moved++;
    }
    if (!moved) return { ok: true, state, moved: 0 };
    const drops = new Set();
    for (const [k, v] of Object.entries(state)) if (Array.isArray(v) && k !== 'clients') for (const x of v) if (x && x.clientId && !alive.has(x.clientId) && target(x.clientId)) drops.add(x.clientId);
    for (const d of drops) s = reassignClient(s, d, target(d));
    return { ok: true, state: s, moved };
  }

  // Link de WhatsApp para mandar el remito (el archivo se adjunta a mano). Celulares de Argentina.
  function whatsappLink(phone, text) {
    let d = String(phone || '').replace(/\D/g, '');
    if (!d) return null;
    if (d.startsWith('0')) d = d.slice(1);
    if (d.startsWith('54')) { if (!d.startsWith('549')) d = '549' + d.slice(2); }
    else { d = d.replace(/^(\d{2,4})15/, '$1'); d = '549' + d; }
    if (d.length < 12 || d.length > 13) return null;
    return 'https://wa.me/' + d + '?text=' + encodeURIComponent(text);
  }

  return {
    whatsappLink,
    ANNUL_REASONS, IMPORT_FIELDS,
    parseNumber, sameNumber, findByNumber, missingNumbers,
    detectRemitoColumns, planRemitoImport, applyRemitoImport,
    cleanLines, lineTotals, createRemito, nextNumber, DISCOUNT_REASONS, discountOf, annulRemito, markSent, sentBy, updatedOn, notSent, zeroAmount, isFullDiscount, madeOn, SENT_HOW: HOW,
    clientRemitos, filterRemitos, totals, reassignClient, mergePairs, repairMerged,
  };
});
