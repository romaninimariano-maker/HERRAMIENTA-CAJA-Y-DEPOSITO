/*
 * Cadelo — Proveedores: ficha, código automático, cuenta corriente opcional
 * (facturas a pagar con vencimiento), pagos imputados y avisos. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'), root.CadeloCaja || req('./caja.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloProveedores = api;
})(typeof self !== 'undefined' ? self : this, function (C, T, X) {
  'use strict';
  const r2 = C.round2;
  const KINDS = { mercaderia: 'Mercadería', servicio: 'Servicio' };
  const FIELDS = ['phone', 'email', 'cuit', 'alias', 'cbu', 'contact', 'address', 'notes'];
  const list = s => s.suppliers || [];
  const bills = s => s.supplierBills || [];
  const money = v => { const n = C.parseMoney(v); return n == null ? null : r2(n); };
  const addDays = (iso, k) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + k); return C.isoDate(d); };
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

  /* ---------- Ficha ---------- */
  function formatCode(n) { return 'P-' + String(n).padStart(4, '0'); }
  function blank(data) {
    const b = { id: C.uid('prov'), name: C.cleanName(data.name), kind: KINDS[data.kind] ? data.kind : 'mercaderia', ctaCte: !!data.ctaCte, termDays: data.termDays == null ? 30 : data.termDays, extCode: C.cleanName(data.extCode || '') };
    for (const f of FIELDS) b[f] = C.cleanName(data[f] || '');
    return b;
  }
  // Proveedores viejos (solo nombre) quedan con todos los campos y su código.
  function ensureSuppliers(state) {
    let seq = state.supplierSeq || 0;
    let changed = false;
    const out = list(state).map(p => {
      let n = p;
      if (!p.code || p.kind == null) {
        changed = true;
        n = { ...blank({ name: p.name }), ...p };
        if (!n.code) n.code = formatCode(++seq);
      }
      return n;
    });
    return changed ? { ...state, suppliers: out, supplierSeq: seq } : state;
  }
  const sameName = (a, b) => C.normalizeText(a) === C.normalizeText(b);

  function addSupplier(state, data) {
    const s = ensureSuppliers(state);
    const name = C.cleanName(data.name);
    if (!name) return { ok: false, error: 'Escribí el nombre del proveedor.' };
    if (list(s).some(p => sameName(p.name, name))) return { ok: false, error: 'Ya hay un proveedor con ese nombre.' };
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return { ok: false, error: 'El mail no parece válido.' };
    const seq = (s.supplierSeq || 0) + 1;
    const p = { ...blank({ ...data, name }), code: formatCode(seq) };
    return { ok: true, supplier: p, state: { ...s, suppliers: [...list(s), p], supplierSeq: seq } };
  }

  function updateSupplier(state, id, patch) {
    const cur = list(state).find(p => p.id === id);
    if (!cur) return { ok: false, error: 'No encontré ese proveedor.' };
    const next = { ...cur, ...patch };
    next.name = C.cleanName(next.name);
    if (!next.name) return { ok: false, error: 'El nombre no puede quedar vacío.' };
    if (list(state).some(p => p.id !== id && sameName(p.name, next.name))) return { ok: false, error: 'Ya hay otro proveedor con ese nombre.' };
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) return { ok: false, error: 'El mail no parece válido.' };
    const t = Number(next.termDays);
    if (!Number.isFinite(t) || t < 0 || t > 365) return { ok: false, error: 'El plazo de pago tiene que ser de 0 a 365 días.' };
    next.termDays = Math.round(t);
    if (!KINDS[next.kind]) next.kind = 'mercaderia';
    return { ok: true, state: { ...state, suppliers: list(state).map(p => p.id === id ? next : p) } };
  }

  function supplierInUse(state, id) {
    return bills(state).some(b => b.supplierId === id) || (state.movements || []).some(m => m.supplierId === id) || (state.articles || []).some(a => a.supplierId === id) || (state.purchases || []).some(p => p.supplierId === id);
  }
  function removeSupplier(state, id) {
    if (!list(state).some(p => p.id === id)) return { ok: false, error: 'No encontré ese proveedor.' };
    if (supplierInUse(state, id)) return { ok: false, error: 'Tiene compras, pagos o artículos cargados: no se puede borrar.' };
    return { ok: true, state: { ...state, suppliers: list(state).filter(p => p.id !== id) } };
  }

  function search(state, q, limit = 8) {
    const n = C.normalizeText(q);
    const all = list(state);
    if (!n) return all.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).slice(0, limit);
    const toks = n.split(' ');
    return all.map(p => {
      const name = C.normalizeText(p.name);
      const hay = name + ' ' + C.normalizeText(p.code || '') + ' ' + C.normalizeText(p.extCode || '') + ' ' + C.normalizeText(p.cuit || '');
      if (!toks.every(t => hay.includes(t))) return null;
      return { p, score: name.startsWith(n) ? 3 : name.split(' ').some(w => w.startsWith(toks[0])) ? 2 : 1 };
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name, 'es')).slice(0, limit).map(x => x.p);
  }

  /* ---------- Cuenta corriente: facturas a pagar ---------- */
  function addBill(state, { supplierId, date, number, amount, dueDate, notes, purchaseId }) {
    const p = list(state).find(x => x.id === supplierId);
    if (!p) return { ok: false, error: 'Elegí el proveedor.' };
    if (!date) return { ok: false, error: 'Poné la fecha.' };
    const a = money(amount);
    if (a == null || a <= 0) return { ok: false, error: 'Poné el importe.' };
    const due = dueDate || addDays(date, p.termDays || 0);
    if (due < date) return { ok: false, error: 'El vencimiento no puede ser antes de la fecha.' };
    const b = { id: C.uid('fac'), supplierId, date, number: C.cleanName(number || ''), amount: a, dueDate: due, notes: C.cleanName(notes || ''), status: 'vigente', purchaseId: purchaseId || null };
    return { ok: true, bill: b, state: { ...state, supplierBills: [...bills(state), b] } };
  }

  // Pagos a cuenta del proveedor (hechos con cuenta corriente activa). Se aplican solos a las facturas,
  // de la que vence primero a la última; si sobra, queda a favor (anticipo) para las próximas.
  const onAccount = (state, supplierId) => (state.movements || []).filter(m => m.type === 'egreso' && m.supplierId === supplierId && m.onAccount);
  function allocation(state, supplierId) {
    let pool = r2(onAccount(state, supplierId).reduce((t, m) => t + m.amount, 0));
    const vig = bills(state).filter(b => b.supplierId === supplierId && b.status === 'vigente')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.date.localeCompare(b.date));
    const rows = vig.map(b => { const paid = r2(Math.min(pool, b.amount)); pool = r2(pool - paid); return { bill: b, paid, due: r2(b.amount - paid) }; });
    return { rows, credit: pool };
  }
  function unpaidBills(state, supplierId) { return allocation(state, supplierId).rows.filter(x => x.due > 0); }
  function annulBill(state, id) {
    const b = bills(state).find(x => x.id === id);
    if (!b) return { ok: false, error: 'No encontré esa factura.' };
    return { ok: true, state: { ...state, supplierBills: bills(state).map(x => x.id === id ? { ...x, status: 'anulada' } : x) } };
  }

  function supplierAccount(state, supplierId, today = C.isoDate(new Date())) {
    const al = allocation(state, supplierId);
    const billed = r2(al.rows.reduce((t, x) => t + x.bill.amount, 0));
    const un = al.rows.filter(x => x.due > 0);
    const debt = r2(un.reduce((t, x) => t + x.due, 0));
    const overdue = r2(un.filter(x => x.bill.dueDate < today).reduce((t, x) => t + x.due, 0));
    const paid = r2((state.movements || []).filter(m => m.type === 'egreso' && m.supplierId === supplierId).reduce((t, m) => t + m.amount, 0));
    return { billed, debt, overdue, paid, credit: al.credit, nextDue: un.length ? un[0].bill.dueDate : null };
  }

  // Pago a proveedor: sale plata de una cuenta y queda unido al proveedor.
  function registerPayment(state, { date, supplierId, accountId, amount, notes, family }) {
    const p = list(state).find(x => x.id === supplierId);
    if (!p) return { ok: false, error: 'Elegí el proveedor.' };
    const fam = family || (p.kind === 'servicio' ? 'variables' : 'compra');
    const r = X.registerEgreso(state, { date, family: fam, detail: p.name, accountId, amount, notes });
    if (!r.ok) return r;
    const mv = { ...r.movement, supplierId, onAccount: !!p.ctaCte };
    return { ok: true, movement: mv, state: { ...r.state, movements: r.state.movements.map(m => m.id === mv.id ? mv : m) } };
  }

  // Facturas a pagar de todos los proveedores: vencidas y las que vencen en los próximos días.
  function payables(state, today = C.isoDate(new Date()), horizon = 7) {
    const out = [];
    for (const p of list(state)) {
      if (!p.ctaCte) continue;
      for (const u of unpaidBills(state, p.id)) out.push({ supplier: p, bill: u.bill, due: u.due, days: days(today, u.bill.dueDate) });
    }
    out.sort((a, b) => a.bill.dueDate.localeCompare(b.bill.dueDate));
    return {
      overdue: out.filter(x => x.days < 0),
      soon: out.filter(x => x.days >= 0 && x.days <= horizon),
      all: out,
      total: r2(out.reduce((t, x) => t + x.due, 0)),
    };
  }

  // Lo que se le pagó a cada proveedor en el período (para Reportes).
  function paymentsBySupplier(state, from, to) {
    const m = new Map();
    for (const mv of state.movements || []) {
      if (mv.type !== 'egreso' || mv.date < from || mv.date > to) continue;
      const p = mv.supplierId ? list(state).find(x => x.id === mv.supplierId) : list(state).find(x => sameName(x.name, mv.detail));
      if (!p && mv.family !== 'compra') continue;
      const key = p ? p.id : 'txt:' + C.normalizeText(mv.detail);
      const x = m.get(key) || { supplierId: p ? p.id : null, name: p ? p.name : mv.detail, paid: 0, count: 0 };
      x.paid = r2(x.paid + mv.amount); x.count++;
      m.set(key, x);
    }
    const billed = new Map();
    for (const b of bills(state)) if (b.status === 'vigente' && b.date >= from && b.date <= to) billed.set(b.supplierId, r2((billed.get(b.supplierId) || 0) + b.amount));
    for (const [sid, amt] of billed) { if (!m.has(sid)) { const p = list(state).find(x => x.id === sid); m.set(sid, { supplierId: sid, name: p ? p.name : '—', paid: 0, count: 0 }); } m.get(sid).billed = amt; }
    return [...m.values()].map(x => ({ billed: 0, ...x })).sort((a, b) => (b.paid + b.billed) - (a.paid + a.billed));
  }

  /* ---------- Importar desde Excel ---------- */
  const IMPORT_FIELDS = {
    name: { label: 'Nombre', required: true, exact: ['nombre', 'proveedor', 'razon social', 'denominacion', 'marca'], contains: ['razon social', 'proveedor', 'nombre', 'denominacion'] },
    extCode: { label: 'Código', exact: ['codigo', 'cod', 'id', 'nro', 'numero'], contains: ['codigo', 'nro proveedor', 'id proveedor'], exclude: ['postal', 'area'] },
    cuit: { label: 'CUIT', exact: ['cuit', 'cuil', 'cuit cuil'], contains: ['cuit'] },
    phone: { label: 'Teléfono', exact: ['tel', 'cel'], contains: ['telefono', 'celular', 'whatsapp', 'movil'] },
    email: { label: 'Email', exact: ['mail', 'email', 'e mail', 'correo'], contains: ['email', 'e mail', 'correo', 'mail'] },
    alias: { label: 'Alias', exact: ['alias'], contains: ['alias'] },
    cbu: { label: 'CBU o CVU', exact: ['cbu', 'cvu'], contains: ['cbu', 'cvu'] },
    contact: { label: 'Contacto', exact: ['contacto', 'vendedor', 'responsable'], contains: ['contacto', 'vendedor'] },
    address: { label: 'Dirección', contains: ['direccion', 'domicilio', 'calle'] },
  };
  function detectColumns(rows) { return T.detectHeader(rows, IMPORT_FIELDS); }
  function planImport(state, rows, headerRow, columns) {
    if (columns.name == null) return { ok: false, error: 'Elegí cuál columna tiene el nombre.' };
    const items = [], ignored = [];
    const seen = new Set();
    for (const r of T.dataRows(rows, headerRow, columns.name)) {
      const get = f => (columns[f] == null ? '' : T.cellText(r.cells[columns[f]]));
      const name = C.cleanName(get('name'));
      if (!name) { ignored.push({ row: r.rowNumber, reason: 'Sin nombre' }); continue; }
      const k = C.normalizeText(name);
      if (seen.has(k)) { ignored.push({ row: r.rowNumber, reason: 'Repetido en la planilla' }); continue; }
      seen.add(k);
      let email = get('email');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) email = '';
      const it = { row: r.rowNumber, name, email };
      for (const f of ['extCode', 'cuit', 'phone', 'alias', 'cbu', 'contact', 'address']) it[f] = get(f);
      items.push(it);
    }
    let added = 0, updated = 0;
    for (const it of items) list(state).some(p => sameName(p.name, it.name)) ? updated++ : added++;
    return { ok: true, items, ignored, summary: { total: items.length, added, updated, ignored: ignored.length } };
  }
  function applyImport(state, plan) {
    let s = ensureSuppliers(state);
    for (const it of plan.items) {
      const cur = list(s).find(p => sameName(p.name, it.name));
      if (cur) {
        const patch = {};
        for (const f of ['extCode', 'cuit', 'phone', 'email', 'alias', 'cbu', 'contact', 'address']) if (it[f] && !cur[f]) patch[f] = it[f];
        s = { ...s, suppliers: list(s).map(p => p.id === cur.id ? { ...p, ...patch } : p) };
      } else {
        const r = addSupplier(s, it);
        if (r.ok) s = r.state;
      }
    }
    return { ok: true, state: s };
  }

  return {
    KINDS, formatCode, ensureSuppliers, addSupplier, updateSupplier, removeSupplier, supplierInUse, search,
    addBill, annulBill, unpaidBills, supplierAccount, registerPayment, payables, paymentsBySupplier,
    IMPORT_FIELDS, detectColumns, planImport, applyImport,
  };
});
