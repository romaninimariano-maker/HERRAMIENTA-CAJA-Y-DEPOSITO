/*
 * Cadelo — Traer las planillas de Excel con las que el negocio venía trabajando:
 *  - Planilla de caja y cobranzas: REMITOS, PAGOS, OTROS_CAJA, ANULACIONES, INICIO (saldos
 *    iniciales por mes) y RESUMEN (saldo de hoy de cada cuenta).
 *  - Planilla de despacho (opcional): artículos de cada remito, remitos que no están en la de
 *    caja, salidas (fecha, medio, quién preparó y controló) y anulaciones.
 * Se une todo por el número de remito. No toca la configuración del negocio (socios, impuestos,
 * logo). Cada cuenta termina con el saldo del resumen: si no da, queda un ajuste a la vista.
 * Se puede volver a traer: lo que ya está no se duplica. Funciones puras, sin pantallas.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'),
    root.CadeloRemitos || req('./remitos.js'), root.CadeloClients || req('./clients.js'), root.CadeloCaja || req('./caja.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloPlanillas = api;
})(typeof self !== 'undefined' ? self : this, function (C, T, R, K, X) {
  'use strict';
  const r2 = C.round2;
  const N = s => C.normalizeText(s);

  /* ---------- Lectura ---------- */

  function sheet(book, ...names) {
    const keys = Object.keys(book || {});
    for (const n of names) {
      const k = keys.find(x => N(x).replace(/ /g, '') === N(n).replace(/ /g, ''));
      if (k) return book[k];
    }
    return null;
  }

  // Tabla con títulos: devuelve filas como objetos con los campos pedidos.
  function table(rows, fields, need) {
    if (!rows) return null;
    const d = T.detectHeader(rows, fields);
    if (!d.ok) return null;
    for (const f of need) if (d.columns[f] == null) return null;
    const out = [];
    for (let i = d.headerRow + 1; i < rows.length; i++) {
      const r = rows[i];
      if (T.isEmptyRow(r)) continue;
      const o = { row: i + 1 };
      for (const [f, c] of Object.entries(d.columns)) o[f] = r[c];
      out.push(o);
    }
    return out;
  }

  const numKey = n => { const p = R.parseNumber(n); return p ? p.series.replace(/\s+/g, '') + '#' + p.n : N(n); };
  const txt = v => T.cellText(v);
  const num = v => { const n = T.cellNumber(v); return n == null || !Number.isFinite(n) ? null : r2(n); };
  const looksHeader = v => /fecha|remito|cuenta|concepto/i.test(String(v || ''));

  // Busca un rótulo en la hoja y devuelve el primer valor que tiene a la derecha.
  function labelValue(rows, label) {
    const L = N(label);
    for (const r of rows || []) {
      if (!r) continue;
      for (let i = 0; i < r.length; i++) {
        if (N(r[i]) === L) { for (let j = i + 1; j < r.length; j++) if (r[j] != null && String(r[j]).trim() !== '') return r[j]; }
      }
    }
    return null;
  }

  function readCaja(book) {
    const issues = [];
    const remitos = table(sheet(book, 'REMITOS'), {
      date: { exact: ['fecha remito', 'fecha'], contains: ['fecha'] },
      number: { exact: ['n remito', 'nº remito', 'numero remito', 'nro remito'], contains: ['remito'] },
      client: { exact: ['cliente', 'clienta'], contains: ['cliente', 'clienta'], exclude: ['codigo'] },
      total: { exact: ['importe total', 'importe'], contains: ['importe'] },
    }, ['number', 'total']);
    if (!remitos) return { ok: false, error: 'No encontré la hoja REMITOS (con Fecha, Nº remito, Cliente e Importe). ¿Es la planilla de caja y cobranzas?' };
    const pagos = table(sheet(book, 'PAGOS'), {
      id: { exact: ['id automatico', 'id'], contains: ['id '] },
      date: { exact: ['fecha cobro', 'fecha'], contains: ['fecha'] },
      number: { exact: ['n remito', 'nº remito', 'numero remito'], contains: ['remito'] },
      client: { contains: ['cliente', 'clienta'] },
      amount: { exact: ['importe cobrado', 'importe'], contains: ['importe'] },
      account: { exact: ['cuenta destino', 'cuenta'], contains: ['cuenta'] },
    }, ['date', 'amount', 'account']) || [];
    const otros = table(sheet(book, 'OTROS_CAJA', 'OTROS CAJA'), {
      date: { exact: ['fecha'], contains: ['fecha'] },
      account: { exact: ['cuenta'], contains: ['cuenta'] },
      concept: { contains: ['concepto', 'detalle'] },
      in: { exact: ['ingreso', 'ingresos'] },
      out: { exact: ['egreso', 'egresos'] },
    }, ['date', 'account', 'in', 'out']) || [];
    const anul = table(sheet(book, 'ANULACIONES'), {
      date: { exact: ['fecha anulacion'], contains: ['fecha'] },
      number: { exact: ['n remito', 'nº remito', 'numero remito'], contains: ['remito'] },
      reason: { contains: ['motivo'] },
    }, ['date', 'number']) || [];

    // Saldos de apertura: tabla principal (con su fecha) y una fila por mes en "OTROS MESES".
    const ini = sheet(book, 'INICIO') || [];
    const openings = [];
    // Si hay "fecha de corte", el saldo es el del arranque de ese día (la planilla suma desde ahí); si no, el del día de apertura.
    const cutDate = T.cellDate(labelValue(ini, 'FECHA DE CORTE DEL SALDO'));
    const mainDate = cutDate || T.cellDate(labelValue(ini, 'APERTURA CARGADA')) || T.cellDate(labelValue(ini, 'Mes de consulta'));
    const hi = ini.findIndex(r => r && N(r[0]) === 'cuenta' && N(r[1]).includes('saldo'));
    if (hi >= 0 && mainDate) {
      const values = {};
      for (let i = hi + 1; i < ini.length; i++) {
        const r = ini[i]; if (!r) continue;
        const name = txt(r[0]), v = num(r[1]);
        if (!name || v == null || typeof r[1] === 'string' && !/\d/.test(r[1])) break;
        values[name] = v;
      }
      if (Object.keys(values).length) openings.push({ date: mainDate, endOfDay: false, values });
    }
    const mi = ini.findIndex(r => r && N(r[0]) === 'mes');
    if (mi >= 0) {
      const head = ini[mi].map(txt);
      for (let i = mi + 1; i < ini.length; i++) {
        const r = ini[i]; if (!r) continue;
        const d = T.cellDate(r[0]); if (!d) break;
        const values = {};
        head.forEach((h, j) => { if (j > 0 && h && num(r[j]) != null) values[h] = num(r[j]); });
        const date = d.slice(0, 8) + '01';
        if (Object.keys(values).length && !openings.some(o => o.date.slice(0, 7) === date.slice(0, 7))) openings.push({ date, endOfDay: false, values });
      }
    }
    openings.sort((a, b) => a.date.localeCompare(b.date));

    // Saldo de hoy según el RESUMEN.
    const res = sheet(book, 'RESUMEN') || [];
    let final = null;
    const ri = res.findIndex(r => r && N(r[0]) === 'cuenta');
    if (ri >= 0) {
      const col = res[ri].findIndex(v => /saldo (actualizado|desde)/.test(N(v)));
      if (col >= 0) {
        const values = {};
        for (let i = ri + 1; i < res.length; i++) {
          const r = res[i]; if (!r) continue;
          const name = txt(r[0]);
          if (!name || N(name) === 'total') break;
          if (num(r[col]) != null) values[name] = num(r[col]);
        }
        const month = T.cellDate(labelValue(res, 'Mes elegido:')) || T.cellDate(labelValue(res, 'Mes elegido'));
        if (Object.keys(values).length) final = { month: month ? month.slice(0, 7) : null, values };
      }
    }
    const deu = sheet(book, 'DEUDORES') || [];
    const debtors = { count: num(labelValue(deu, 'REMITOS PENDIENTES')), total: num(labelValue(deu, 'TOTAL POR COBRAR')) };

    return {
      ok: true, issues, openings, final, debtors,
      remitos: remitos.filter(r => r.number && !looksHeader(r.number)).map(r => ({ row: r.row, number: txt(r.number), date: T.cellDate(r.date), client: C.cleanName(txt(r.client)), total: num(r.total) }))
        .concat(remitos.filter(r => !r.number && num(r.total) > 0).map(r => ({ row: r.row, number: '', date: T.cellDate(r.date), client: C.cleanName(txt(r.client)), total: num(r.total) }))),
      pagos: pagos.filter(p => num(p.amount) > 0).map(p => ({ row: p.row, id: txt(p.id), date: T.cellDate(p.date), number: txt(p.number), client: C.cleanName(txt(p.client)), amount: num(p.amount), account: txt(p.account) })),
      otros: otros.filter(o => (num(o.in) > 0 || num(o.out) > 0) && T.cellDate(o.date)).map(o => ({ row: o.row, date: T.cellDate(o.date), account: txt(o.account), concept: C.cleanName(txt(o.concept)), in: num(o.in) || 0, out: num(o.out) || 0 })),
      anulaciones: anul.filter(a => a.number && !looksHeader(a.number) && T.cellDate(a.date)).map(a => ({ row: a.row, date: T.cellDate(a.date), number: txt(a.number), reason: C.cleanName(txt(a.reason)) })),
    };
  }

  function readDespachos(book) {
    const remitos = table(sheet(book, 'REMITOS'), {
      date: { exact: ['fecha remito', 'fecha'], contains: ['fecha'] },
      number: { exact: ['numero remito', 'n remito', 'nº remito'], contains: ['numero remito'] },
      client: { exact: ['clienta', 'cliente'] },
      units: { exact: ['articulos'] },
      total: { exact: ['importe'] },
      unitsLive: { exact: ['articulos vigentes'] },
      paidOk: { exact: ['ok pago'] },
      status: { exact: ['estado remito'] },
    }, ['number', 'units']);
    if (!remitos) return { ok: false, error: 'No encontré la hoja REMITOS de la planilla de despacho (con Número remito, Clienta y Artículos).' };
    const salidas = table(sheet(book, 'DESPACHOS'), {
      ref: { contains: ['remito referencia'] },
      date: { exact: ['fecha salida'], contains: ['fecha'] },
      method: { exact: ['medio'] },
      prep: { contains: ['preparado'] },
      ctrl: { contains: ['controlado'] },
      bags: { contains: ['bolsas'] },
      units: { contains: ['articulos contados'] },
    }, ['ref']) || [];
    const hist = table(sheet(book, 'HISTORIAL DESPACHADOS', 'HISTORIAL'), {
      number: { exact: ['numero remito'] },
      ref: { contains: ['remito referencia'] },
      date: { exact: ['fecha salida'], contains: ['fecha'] },
      method: { exact: ['medio'] },
      units: { contains: ['articulos despachado'] },
    }, ['number', 'date']) || [];
    const anul = table(sheet(book, 'ANULACIONES'), {
      date: { exact: ['fecha anulacion'], contains: ['fecha'] },
      number: { exact: ['numero remito'], contains: ['remito'] },
      type: { exact: ['tipo'] },
      reason: { exact: ['motivo'] },
    }, ['number', 'date']) || [];
    return {
      ok: true,
      remitos: remitos.filter(r => r.number && !looksHeader(r.number)).map(r => ({ row: r.row, number: txt(r.number), date: T.cellDate(r.date), client: C.cleanName(txt(r.client)),
        units: num(r.unitsLive) != null ? num(r.unitsLive) : num(r.units), total: num(r.total), paidOk: N(r.paidOk) === 'si', status: txt(r.status) })),
      salidas: salidas.filter(s => s.ref && !looksHeader(s.ref)).map(s => ({ ref: txt(s.ref), date: T.cellDate(s.date), method: C.cleanName(txt(s.method)), prep: C.cleanName(txt(s.prep)), ctrl: C.cleanName(txt(s.ctrl)), bags: num(s.bags), units: num(s.units) })),
      historial: hist.filter(x => x.number && !looksHeader(x.number) && T.cellDate(x.date)).map(x => ({ number: txt(x.number), ref: txt(x.ref) || txt(x.number), date: T.cellDate(x.date), method: C.cleanName(txt(x.method)), units: num(x.units) })),
      anulaciones: anul.filter(a => a.number && !looksHeader(a.number) && T.cellDate(a.date)).map(a => ({ date: T.cellDate(a.date), number: txt(a.number), type: N(a.type), reason: C.cleanName(txt(a.reason)) })),
    };
  }

  /* ---------- Gastos de "otros caja" ---------- */

  const FIJOS = ['alquiler', 'expensas', 'agua', 'edesur', 'edenor', 'luz', 'gas', 'telecentro', 'internet', 'celu', 'baulera', 'sistema', 'sitema', 'chat gpt', 'facebook', 'contador', 'mantenimiento cuenta', 'seguro'];
  const ENVIOS = ['correo', 'mensajeria', 'envio', 'moto', 'via cargo', 'andreani', 'oca'];
  const IMPUESTOS = ['monotributo', 'iibb', 'ingresos brutos', 'afip', 'arca', 'arba', 'agip'];
  const has = (n, list) => list.some(w => n.includes(w));

  // Qué es cada renglón de "otros caja", según sus palabras.
  function classify(state, o) {
    const n = N(o.concept).replace(/^pago ?/, '').trim();
    const pase = /(para|a) caja|paso a caja|ingreso a caja|ingreso para caja|retiro para caja|diferencia de inicio|sobrante/.test(n);
    if (pase || o.in > 0) return { type: 'ajuste', notes: o.concept || (o.in > 0 ? 'Ingreso' : 'Egreso') };
    if (/^compra\b/.test(n)) {
      const who = C.cleanName(o.concept.replace(/^\s*compra\s*/i, '')) || 'Compra';
      return { type: 'egreso', family: 'compra', detail: who.charAt(0).toUpperCase() + who.slice(1) };
    }
    if (/\bretiro\b/.test(n)) {
      const name = n.replace(/retiro|societario|de ganancias/g, ' ').trim();
      const p = name ? (state.partners || []).find(x => N(x.name).split(' ').some(w => w && (w === name || name.split(' ').includes(w)))) : null;
      return { type: 'retiro', partnerId: p ? p.id : null, notes: o.concept };
    }
    if (/sueldo|adelanto|aguinaldo/.test(n)) return { type: 'egreso', family: 'sueldos', detail: o.concept };
    if (has(n, IMPUESTOS)) return { type: 'egreso', family: 'impuestos', detail: o.concept };
    if (has(n, ENVIOS)) return { type: 'egreso', family: 'envios', detail: o.concept };
    if (has(n, FIJOS)) return { type: 'egreso', family: 'fijos', detail: o.concept };
    return { type: 'egreso', family: 'variables', detail: o.concept || 'Gasto' };
  }

  /* ---------- Cuentas ---------- */

  // Nombres de cuenta de la planilla y con qué cuenta de Cadelo se unen (por nombre parecido).
  function planillaAccounts(caja) {
    const set = new Map();
    const add = n => { const t = C.cleanName(n); if (t && !looksHeader(t) && !set.has(N(t))) set.set(N(t), t); };
    for (const o of caja.openings) Object.keys(o.values).forEach(add);
    if (caja.final) Object.keys(caja.final.values).forEach(add);
    caja.pagos.forEach(p => add(p.account));
    caja.otros.forEach(o => add(o.account));
    return [...set.values()];
  }

  function suggestAccounts(state, names) {
    const out = {};
    for (const n of names) {
      const a = state.accounts.find(x => N(x.name) === N(n)) || (N(n) === 'efectivo' ? state.accounts.find(x => x.type === 'efectivo') : null);
      out[n] = a ? { accountId: a.id } : { newName: n };
    }
    return out;
  }

  /* ---------- Fechas mal tipeadas ---------- */

  // Si la fecha cae antes de lo posible (por ejemplo, un cobro anterior a su remito), se toma el
  // mismo día del mes más reciente que entre en el rango. 13/01 -> 13/12; 17/01 -> 17/11 si el 17/12 todavía no llegó.
  function fixDate(date, min, max) {
    if (!date) return { date: null, fixed: false };
    if ((!min || date >= min) && (!max || date <= max)) return { date, fixed: false };
    const day = date.slice(8, 10);
    let y = Number(max.slice(0, 4)), m = Number(max.slice(5, 7));
    for (let k = 0; k < 24; k++) {
      const cand = y + '-' + String(m).padStart(2, '0') + '-' + day;
      if (!isNaN(new Date(cand + 'T12:00:00')) && new Date(cand + 'T12:00:00').getDate() === Number(day) && cand <= max && (!min || cand >= min)) return { date: cand, fixed: true, from: date };
      if (min && cand < min) break;
      m--; if (m === 0) { m = 12; y--; }
    }
    return { date: min || date, fixed: true, from: date };
  }

  /* ---------- Importar ---------- */

  function importPlanillas(state, caja, desp, { accounts: accMap, today = C.isoDate(new Date()) } = {}) {
    if (!caja || !caja.ok) return { ok: false, error: (caja && caja.error) || 'Falta la planilla de caja.' };
    const issues = [];
    const note = (what, detail) => issues.push({ what, detail });
    let s = {
      ...state, remitos: state.remitos.slice(), clients: state.clients.slice(), accounts: state.accounts.map(a => ({ ...a })),
      movements: (state.movements || []).filter(m => !m.importAdjust), shipments: (state.shipments || []).slice(),
    };
    const fiscal = s.business && s.business.fiscal;
    const doneKeys = new Set(s.movements.map(m => m.importKey).filter(Boolean));
    const counts = { remitos: 0, remitosYa: 0, clientes: 0, cobros: 0, otros: 0, anulados: 0, envios: 0, prepagos: 0, fechas: 0 };

    // Fecha de corte: lo último que figura en las planillas, sin pasar de hoy.
    const allDates = [...caja.remitos.map(r => r.date), ...caja.pagos.map(p => p.date), ...caja.otros.map(o => o.date)].filter(d => d && d <= today);
    const cut = allDates.reduce((a, b) => (b > a ? b : a), '0000-00-00');

    // Cuentas.
    const names = planillaAccounts(caja);
    const map = { ...suggestAccounts(s, names), ...(accMap || {}) };
    const accOf = {};
    for (const n of names) {
      const m = map[n] || { newName: n };
      let a = m.accountId ? s.accounts.find(x => x.id === m.accountId) : null;
      if (!a) {
        const nn = C.cleanName(m.newName || n);
        a = s.accounts.find(x => N(x.name) === N(nn));
        if (!a) { a = { id: C.uid('acc'), type: N(nn) === 'efectivo' ? 'efectivo' : 'banco', name: nn, fixed: false, opening: null }; s.accounts.push(a); }
      }
      accOf[N(n)] = a;
    }
    const accFor = n => accOf[N(n)] || null;

    // Clientes, por nombre (sin importar el orden: "Díaz, Romina" = "Romina Díaz").
    const ck = n => N(n).split(' ').filter(Boolean).sort().join(' ');
    const byName = new Map();
    for (const c of s.clients) byName.set(ck(c.name), c);
    function client(name) {
      const nm = C.cleanName(name) || 'Sin nombre';
      const hit = byName.get(ck(nm));
      if (hit) return hit;
      const r = K.addClient(s, { name: nm }, { force: true });
      s = { ...s, clients: r.state.clients, clientSeq: r.state.clientSeq };
      byName.set(ck(nm), r.client); counts.clientes++;
      return r.client;
    }

    // Remitos: la planilla de caja manda en el importe; la de despacho completa artículos y los que faltan.
    const dRem = new Map(); if (desp && desp.ok) for (const r of desp.remitos) dRem.set(numKey(r.number), r);
    const byNum = new Map(); for (const r of s.remitos) byNum.set(numKey(r.number), r);
    const seen = new Set();
    function addRemito(src, d, from) {
      const key = numKey(src.number);
      if (seen.has(key)) return; seen.add(key);
      if (byNum.has(key)) { counts.remitosYa++; return; }
      const date = src.date || (d && d.date);
      const total = src.total != null ? src.total : d && d.total;
      const name = src.client || (d && d.client);
      if (!date) { note('Remito sin fecha', src.number + ' no entró.'); return; }
      const cli = client(name);
      const a = C.splitIva(total || 0, fiscal);
      const rem = { id: C.uid('rem'), number: src.number, source: 'importado', sourceName: from, date, clientId: cli.id, clientName: cli.name,
        units: d && d.units != null ? Math.round(d.units) : null, total: a.total, neto: a.neto, iva: a.iva, items: [], notes: '', status: 'vigente', annulment: null, history: [], createdAt: today };
      if (!total) note('Remito sin importe', src.number + ' (' + cli.name + ') entró en $ 0: completalo con «Corregir».');
      if (d && src.total != null && d.total != null && d.total !== src.total) rem.history.push({ date: today, what: 'En la planilla de despacho figuraba ' + C.formatMoney(d.total) + '; se tomó el de caja.' });
      s.remitos.push(rem); byNum.set(key, rem); counts.remitos++;
    }
    // Filas con importe pero sin número: entran igual, para revisar, con la fecha de la fila anterior.
    let lastDate = null;
    const byRow = caja.remitos.slice().sort((a, b) => a.row - b.row);
    for (const r of byRow) {
      if (r.date) lastDate = r.date;
      if (!r.number) {
        const number = 'SIN NÚMERO (fila ' + r.row + ')';
        addRemito({ ...r, number, date: r.date || lastDate, client: r.client || 'Sin identificar' }, null, 'Planilla de caja');
        const rem = byNum.get(numKey(number));
        if (rem) rem.notes = 'En la planilla figuraba sin número' + (r.date ? '' : ', sin fecha') + (r.client ? '' : ' y sin cliente') + ': revisar.';
        note('Remito sin número', 'Fila ' + r.row + ' de REMITOS (' + C.formatMoney(r.total) + (r.client ? ', ' + r.client : '') + ') entró como «' + number + '»' + (r.client ? '' : ', a nombre de «Sin identificar»') + ': revisalo.');
        continue;
      }
      addRemito(r, dRem.get(numKey(r.number)), 'Planilla de caja');
    }
    const onlyDesp = [];
    if (desp && desp.ok) for (const d of desp.remitos) if (!seen.has(numKey(d.number))) { onlyDesp.push(d); addRemito({ number: d.number }, d, 'Planilla de despacho'); }

    // Cobros.
    const paid = X.paidByRemito(s);
    const fixed = [];
    for (const p of caja.pagos) {
      const key = 'pago:' + (p.id || [p.date, p.number, p.amount, p.account, p.row].join('|'));
      if (doneKeys.has(key)) continue;
      const acc = accFor(p.account);
      if (!acc) { note('Cobro sin cuenta', (p.id || 'Fila ' + p.row) + ' no entró.'); continue; }
      const rem = p.number ? byNum.get(numKey(p.number)) : null;
      const fd = fixDate(p.date, rem ? rem.date : null, cut);
      if (!fd.date) { note('Cobro sin fecha', (p.id || 'Fila ' + p.row) + ' no entró.'); continue; }
      if (fd.fixed) { counts.fechas++; fixed.push({ what: 'Cobro ' + (p.id || '') + ' del remito ' + p.number, from: fd.from, to: fd.date }); }
      const mv = { id: C.uid('mov'), createdAt: today, type: 'cobro', sale: false, date: fd.date, accountId: acc.id, amount: p.amount, shipping: 0, shippingInside: false, fee: 0,
        settled: true, settleDate: fd.date, allocations: [], toCredit: 0, notes: '', importKey: key };
      if (rem) {
        const due = X.remitoBalance(s, rem, paid).due;
        const take = rem.status === 'vigente' ? r2(Math.min(due, p.amount)) : 0;
        mv.clientId = rem.clientId;
        if (take > 0) { mv.allocations = [{ remitoId: rem.id, amount: take }]; paid.set(rem.id, r2((paid.get(rem.id) || 0) + take)); }
        mv.toCredit = r2(p.amount - take);
      } else {
        mv.clientId = p.client ? client(p.client).id : null;
        if (!mv.clientId) { mv.sale = true; mv.notes = 'Cobro sin remito' + (p.number ? ' (' + p.number + ')' : ''); }
        else mv.toCredit = p.amount;
        note('Cobro sin remito', (p.id || 'Fila ' + p.row) + ': ' + C.formatMoney(p.amount) + (p.number ? ' del ' + p.number + ', que no está en las planillas' : ''));
      }
      s.movements.push(mv); counts.cobros++;
    }

    // Remitos que la planilla de despacho da por pagos pero que no tienen cobros en la de caja
    // (se cobraron antes de empezar con la planilla de caja): quedan pagos, sin mover plata.
    for (const d of onlyDesp) {
      const rem = byNum.get(numKey(d.number));
      if (!rem || !d.paidOk || rem.prepaid) continue;
      const due = X.remitoBalance(s, rem, paid).due;
      if (due > 0) { const i = s.remitos.indexOf(rem); s.remitos[i] = { ...rem, prepaid: due }; byNum.set(numKey(d.number), s.remitos[i]); paid.set(rem.id, r2((paid.get(rem.id) || 0) + due)); counts.prepagos++; }
    }

    // Anulaciones (de las dos planillas, sin repetir).
    const anns = [...caja.anulaciones, ...((desp && desp.ok ? desp.anulaciones : []).filter(a => !a.type || a.type === 'total'))];
    if (desp && desp.ok) for (const a of desp.anulaciones) if (a.type && a.type !== 'total') note('Anulación parcial', a.number + ': revisala y corregí el remito con «Corregir».');
    for (const a of anns) {
      const rem = byNum.get(numKey(a.number));
      if (!rem) { note('Anulación de un remito que no está', a.number); continue; }
      if (rem.status === 'anulado') continue;
      const fd = fixDate(a.date, rem.date, cut);
      if (fd.fixed) { counts.fechas++; fixed.push({ what: 'Anulación del remito ' + a.number, from: fd.from, to: fd.date }); }
      const i = s.remitos.indexOf(rem);
      const upd = { ...rem, status: 'anulado', annulment: { date: fd.date, reason: a.reason || 'Anulado en la planilla' }, history: [...(rem.history || []), { date: today, what: 'Anulado: ' + (a.reason || 'en la planilla') }] };
      s.remitos[i] = upd; byNum.set(numKey(a.number), upd); counts.anulados++;
    }

    // Otros movimientos de caja.
    const repeat = new Map();
    for (const o of caja.otros) {
      const base = ['otro', o.date, N(o.account), N(o.concept), o.in, o.out].join('|');
      const nth = (repeat.get(base) || 0) + 1; repeat.set(base, nth);
      const key = base + '|' + nth;
      if (doneKeys.has(key)) continue;
      const acc = accFor(o.account);
      if (!acc) { note('Movimiento sin cuenta', 'Fila ' + o.row + ' de OTROS_CAJA (' + o.concept + ') no entró.'); continue; }
      const k = classify(s, o);
      const amount = o.in > 0 ? o.in : o.out;
      const mv = { id: C.uid('mov'), createdAt: today, date: o.date, accountId: acc.id, importKey: key };
      if (k.type === 'ajuste') Object.assign(mv, { type: 'ajuste', amount: r2(o.in - o.out), notes: 'Planilla: ' + k.notes });
      else if (k.type === 'retiro') Object.assign(mv, { type: 'retiro', partnerId: k.partnerId, amount, notes: k.notes });
      else Object.assign(mv, { type: 'egreso', family: k.family, detail: k.detail, amount, personId: null, notes: '' });
      s.movements.push(mv); counts.otros++;
    }

    // Envíos que ya salieron.
    if (desp && desp.ok) {
      const inShip = new Set(); for (const sh of s.shipments) if (sh.status !== 'cancelado') sh.remitoIds.forEach(id => inShip.add(id));
      const person = name => { const n = N(name); if (!n) return null; const p = (s.people || []).find(x => N(x.name) === n || N(x.name).split(' ')[0] === n.split(' ')[0]); return p ? p.id : null; };
      const groups = new Map();
      for (const h of desp.historial) {
        const rem = byNum.get(numKey(h.number));
        if (!rem || rem.status !== 'vigente' || inShip.has(rem.id)) continue;
        const g = [numKey(h.ref), h.date, N(h.method), rem.clientId].join('|');
        if (!groups.has(g)) groups.set(g, { ref: h.ref, date: h.date, method: h.method, clientId: rem.clientId, remitoIds: [] });
        if (!groups.get(g).remitoIds.includes(rem.id)) groups.get(g).remitoIds.push(rem.id);
        inShip.add(rem.id);
      }
      let seq = s.shipSeq || 0;
      for (const g of groups.values()) {
        const sal = desp.salidas.find(x => numKey(x.ref) === numKey(g.ref) && x.date === g.date) || desp.salidas.find(x => numKey(x.ref) === numKey(g.ref) && !x.date);
        seq++;
        s.shipments.push({
          id: C.uid('env'), number: 'E-' + String(seq).padStart(5, '0'), clientId: g.clientId, remitoIds: g.remitoIds, createdAt: g.date, status: 'entregado',
          method: g.method || (sal && sal.method) || null, preparedBy: sal ? person(sal.prep) : null, checkedBy: sal ? person(sal.ctrl) : null,
          preparedByName: sal && sal.prep ? sal.prep : null, checkedByName: sal && sal.ctrl ? sal.ctrl : null,
          bags: sal && sal.bags != null ? Math.round(sal.bags) : null, unitsCounted: sal && sal.units != null ? Math.round(sal.units) : null, physicalOk: true,
          collect: false, shipCharge: 'sin_cargo', shipAmount: 0, deliveryDate: g.date, courierId: null, courierCost: null, routeId: null, attempts: [], extraCharge: 0,
          dispatchedAt: g.date, deliveredAt: g.date, source: 'planilla',
        });
        counts.envios++;
      }
      s.shipSeq = seq;
      const noDate = desp.remitos.filter(d => /despachado/i.test(d.status) && !desp.historial.some(h => numKey(h.number) === numKey(d.number)));
      if (noDate.length) note('Despachados sin fecha de salida', (noDate.length === 1 ? 'El remito ' + noDate[0].number + ' figura despachado' : noDate.length + ' remitos figuran despachados') + ' pero no está en el historial: queda como pendiente de entrega.');
    }

    // Saldos: arranque con el primer mes de INICIO; ajustes para igualar los otros meses y el saldo de hoy.
    const check = [];
    const sumBefore = (accId, date) => { let t = 0; for (const mv of s.movements) for (const [id, amt, d] of X.effectsOf(mv)) if (id === accId && d < date) t += amt; return r2(t); };
    const sumUpTo = (accId, date) => { let t = 0; for (const mv of s.movements) for (const [id, amt, d] of X.effectsOf(mv)) if (id === accId && d <= date) t += amt; return r2(t); };
    const adjust = (acc, date, diff, why) => {
      if (Math.abs(diff) < 0.5) return 0;
      s.movements.push({ id: C.uid('mov'), createdAt: today, type: 'ajuste', date, accountId: acc.id, amount: r2(diff), notes: 'Ajuste para igualar con la planilla · ' + why, importAdjust: true });
      return r2(diff);
    };
    const first = caja.openings[0];
    if (first) {
      s.openingDate = first.date;
      for (const [n, v] of Object.entries(first.values)) {
        const acc = accFor(n); if (!acc) continue;
        acc.opening = r2(v - (first.endOfDay ? sumUpTo(acc.id, first.date) : sumBefore(acc.id, first.date)));
      }
    }
    const monthLabel = d => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4);
    for (const o of caja.openings.slice(1)) {
      if (o.date > cut) continue;
      for (const [n, v] of Object.entries(o.values)) {
        const acc = accFor(n); if (!acc) continue;
        const computed = r2((acc.opening || 0) + (o.endOfDay ? sumUpTo(acc.id, o.date) : sumBefore(acc.id, o.date)));
        adjust(acc, o.date, r2(v - computed), (o.date.slice(8) === '01' ? 'saldo inicial de ' + monthLabel(o.date) : 'saldo real al ' + o.date.split('-').reverse().join('/')));
      }
    }
    let finalDate = cut;
    if (caja.final) {
      if (caja.final.month && caja.final.month < cut.slice(0, 7)) {
        const ds = allDates.filter(d => d.slice(0, 7) === caja.final.month);
        finalDate = ds.reduce((a, b) => (b > a ? b : a), caja.final.month + '-01');
      }
      for (const [n, v] of Object.entries(caja.final.values)) {
        const acc = accFor(n); if (!acc) continue;
        const computed = r2((acc.opening || 0) + sumUpTo(acc.id, finalDate));
        const adj = adjust(acc, finalDate, r2(v - computed), 'saldo del resumen');
        check.push({ planilla: n, account: acc.name, expected: v, computed, adjust: adj });
      }
    }
    const allAdjust = s.movements.filter(m => m.importAdjust).map(m => ({ account: (s.accounts.find(a => a.id === m.accountId) || {}).name, date: m.date, amount: m.amount, why: m.notes.split(' · ')[1] }));

    // Deudores, para comparar con la planilla.
    const deb = X.debtors(s, today);
    const debtCount = deb.list.reduce((t, d) => t + d.remitos, 0);
    const debtTotal = deb.total;
    const debtorsCheck = { expectedCount: caja.debtors.count, expectedTotal: caja.debtors.total, count: debtCount, total: debtTotal };
    const extraDebt = onlyDesp.map(d => byNum.get(numKey(d.number))).filter(r => r && r.status === 'vigente' && !r.prepaid && X.remitoBalance(s, r, paid).due > 0);
    if (extraDebt.length) note('Deudas que solo están en la planilla de despacho', extraDebt.length + ' remitos (' + C.formatMoney(r2(extraDebt.reduce((t, r) => t + X.remitoBalance(s, r, paid).due, 0))) + ') figuran sin pagar en despachos y no están en la de caja: ' + extraDebt.map(r => r.number.replace(/^.*-0*/, '')).join(', ') + '.');

    s.log = [...(state.log || []), { at: new Date().toISOString(), what: 'Planillas traídas: ' + counts.remitos + ' remitos, ' + counts.cobros + ' cobros, ' + counts.otros + ' movimientos' }];
    return { ok: true, state: s, report: { counts, check, adjustments: allAdjust, debtors: debtorsCheck, issues, fixedDates: fixed, cut, finalDate, accounts: names.map(n => ({ planilla: n, account: accFor(n) && accFor(n).name })) } };
  }

  return { readCaja, readDespachos, classify, planillaAccounts, suggestAccounts, fixDate, importPlanillas };
});
