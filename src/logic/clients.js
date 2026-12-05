/*
 * Cadelo — clientes: alta, edición, búsqueda, repetidas, unión e importación.
 * Funciones puras. Sin pantallas.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloClients = api;
})(typeof self !== 'undefined' ? self : this, function (C, T) {
  'use strict';

  const FIELDS = ['name', 'phone', 'email', 'address', 'locality', 'schedule', 'notes'];

  // Código propio de Cadelo, correlativo (C-0001). Los códigos de sistemas externos van en "codes".
  function formatCode(n) { return 'C-' + String(n).padStart(4, '0'); }
  function withCode(state, client) {
    const n = (state.clientSeq || 0) + 1;
    return { state: { ...state, clientSeq: n }, client: { ...client, code: formatCode(n) } };
  }
  // A los clientes que todavía no tienen código propio (datos de antes) se les asigna uno, en orden de alta.
  function ensureCodes(state) {
    const missing = state.clients.filter(c => !c.code);
    if (!missing.length) return state;
    let seq = state.clientSeq || state.clients.reduce((m, c) => Math.max(m, c.code ? Number(c.code.slice(2)) || 0 : 0), 0);
    const ids = new Map();
    for (const c of missing) { seq++; ids.set(c.id, formatCode(seq)); }
    return { ...state, clientSeq: seq, clients: state.clients.map(c => ids.has(c.id) ? { ...c, code: ids.get(c.id) } : c) };
  }

  function blankClient(data, today) {
    const c = { id: C.uid('cli'), code: null, name: '', codes: [], phone: '', email: '', address: '', locality: '', schedule: '', notes: '', createdAt: today || C.isoDate(new Date()) };
    for (const f of FIELDS) if (data && data[f] != null) c[f] = f === 'name' ? C.cleanName(data[f]) : String(data[f]).trim();
    if (data && data.codes) c.codes = uniqCodes(data.codes);
    return c;
  }

  function uniqCodes(codes) {
    const out = [];
    for (const k of codes) { const s = String(k == null ? '' : k).trim(); if (s && !out.includes(s)) out.push(s); }
    return out;
  }

  /* ---------- Comparar nombres ---------- */

  function tokens(name) { return C.normalizeText(name).split(' ').filter(t => t.length > 0); }
  function sortedKey(name) { return tokens(name).sort().join(' '); }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }

  // ¿Qué tan parecidos son dos nombres? Devuelve un motivo o null.
  function similarity(a, b) {
    const ka = sortedKey(a), kb = sortedKey(b);
    if (!ka || !kb) return null;
    if (ka === kb) return { level: 'alta', reason: 'Mismo nombre escrito distinto' };
    const ta = tokens(a), tb = tokens(b);
    const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
    const strong = small.filter(t => t.length >= 3);
    if (strong.length >= 2 && strong.every(t => big.includes(t))) return { level: 'media', reason: 'Un nombre contiene al otro' };
    if (ka.length >= 8) {
      const d = lev(ka, kb);
      if (d <= (ka.length >= 14 ? 2 : 1)) return { level: 'media', reason: 'Diferencia de una o dos letras' };
    }
    return null;
  }

  function pairKey(a, b) { return [a, b].sort().join('|'); }

  // Grupos de posibles repetidos, sin las que el usuario ya marcó como distintas.
  function findDuplicates(clients, notDuplicates = []) {
    const skip = new Set(notDuplicates);
    const out = [];
    const byKey = new Map();
    // Primero, rápido: mismo nombre ordenado.
    for (const c of clients) {
      const k = sortedKey(c.name);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(c);
    }
    const seen = new Set();
    for (const list of byKey.values()) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const key = pairKey(list[i].id, list[j].id);
        if (skip.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push({ a: list[i], b: list[j], key, level: 'alta', reason: 'Mismo nombre escrito distinto' });
      }
    }
    // Mismo mail o mismo teléfono: casi seguro es la misma persona.
    const byContact = new Map();
    for (const c of clients) {
      const keys = [];
      if (c.email) keys.push('m:' + c.email.toLowerCase().trim());
      const ph = (c.phone || '').replace(/\D/g, '');
      if (ph.length >= 8) keys.push('t:' + ph.slice(-8));
      for (const k of keys) { if (!byContact.has(k)) byContact.set(k, []); byContact.get(k).push(c); }
    }
    for (const [k, list] of byContact) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const key = pairKey(list[i].id, list[j].id);
        if (skip.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push({ a: list[i], b: list[j], key, level: 'alta', reason: k.startsWith('m:') ? 'Mismo mail' : 'Mismo teléfono' });
      }
    }
    // Después, parecidos (comparando solo los que comparten alguna palabra).
    const byToken = new Map();
    clients.forEach(c => { for (const t of new Set(tokens(c.name))) { if (t.length < 3) continue; if (!byToken.has(t)) byToken.set(t, []); byToken.get(t).push(c); } });
    for (const list of byToken.values()) {
      if (list.length > 60) continue; // palabra demasiado común (por ejemplo "maria")
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const key = pairKey(list[i].id, list[j].id);
        if (skip.has(key) || seen.has(key)) continue;
        const s = similarity(list[i].name, list[j].name);
        if (s) { seen.add(key); out.push({ a: list[i], b: list[j], key, level: s.level, reason: s.reason }); }
      }
    }
    return out.sort((x, y) => (x.level === y.level ? 0 : x.level === 'alta' ? -1 : 1));
  }

  // Clientes parecidas a un nombre que se quiere crear.
  function similarTo(clients, name) {
    const out = [];
    for (const c of clients) { const s = similarity(c.name, name); if (s) out.push({ client: c, ...s }); }
    return out;
  }

  /* ---------- Alta, edición, baja, unión ---------- */

  function addClient(state, data, { force = false } = {}) {
    const name = C.cleanName(data && data.name);
    if (!name) return { ok: false, error: 'Escribí el nombre del cliente.' };
    const codes = uniqCodes((data && data.codes) || []);
    const clash = codes.find(k => state.clients.some(c => c.codes.includes(k)));
    if (clash) return { ok: false, error: 'Ya hay un cliente con el código ' + clash + '.' };
    if (!force) {
      const sim = similarTo(state.clients, name);
      if (sim.length) return { ok: false, needsConfirm: true, similar: sim, error: 'Hay clientes con un nombre parecido.' };
    }
    const w = withCode(state, blankClient({ ...data, name, codes }));
    return { ok: true, state: { ...w.state, clients: [...w.state.clients, w.client] }, client: w.client };
  }

  function updateClient(state, id, patch) {
    const cur = state.clients.find(c => c.id === id);
    if (!cur) return { ok: false, error: 'No encontré esa cliente.' };
    const next = { ...cur };
    for (const f of FIELDS) if (patch[f] != null) next[f] = f === 'name' ? C.cleanName(patch[f]) : String(patch[f]).trim();
    if (!next.name) return { ok: false, error: 'El nombre no puede quedar vacío.' };
    if (patch.codes) {
      next.codes = uniqCodes(patch.codes);
      const clash = next.codes.find(k => state.clients.some(c => c.id !== id && c.codes.includes(k)));
      if (clash) return { ok: false, error: 'El código ' + clash + ' ya es de otra cliente.' };
    }
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) return { ok: false, error: 'El mail no parece válido.' };
    return { ok: true, state: { ...state, clients: state.clients.map(c => c.id === id ? next : c) } };
  }

  function removeClient(state, id) {
    if (!state.clients.some(c => c.id === id)) return { ok: false, error: 'No encontré esa cliente.' };
    return { ok: true, state: { ...state, clients: state.clients.filter(c => c.id !== id), recentClients: (state.recentClients || []).filter(x => x !== id) } };
  }

  // Une dos clientes: queda "keep" con los códigos de las dos y completa lo que le falte.
  function mergeClients(state, keepId, dropId, { name } = {}) {
    const keep = state.clients.find(c => c.id === keepId);
    const drop = state.clients.find(c => c.id === dropId);
    if (!keep || !drop || keepId === dropId) return { ok: false, error: 'No encontré esas clientes.' };
    const merged = { ...keep, codes: uniqCodes([...keep.codes, ...drop.codes]) };
    for (const f of FIELDS) if (!merged[f] && drop[f]) merged[f] = drop[f];
    if (keep.notes && drop.notes && keep.notes !== drop.notes) merged.notes = keep.notes + ' · ' + drop.notes;
    if (name) merged.name = C.cleanName(name);
    const mergedFrom = { ...(state.mergedClients || {}), [dropId]: keepId };
    for (const [k, v] of Object.entries(mergedFrom)) if (v === dropId) mergedFrom[k] = keepId;
    return {
      ok: true,
      state: {
        ...state,
        clients: state.clients.filter(c => c.id !== dropId).map(c => c.id === keepId ? merged : c),
        mergedClients: mergedFrom,
        recentClients: (state.recentClients || []).map(x => x === dropId ? keepId : x).filter((x, i, a) => a.indexOf(x) === i),
      },
    };
  }

  function markNotDuplicate(state, aId, bId) {
    const key = pairKey(aId, bId);
    const list = state.notDuplicates || [];
    return { ok: true, state: { ...state, notDuplicates: list.includes(key) ? list : [...list, key] } };
  }

  function touchRecent(state, id) {
    const list = [id, ...(state.recentClients || []).filter(x => x !== id)].slice(0, 8);
    return { ...state, recentClients: list };
  }

  /* ---------- Buscador ---------- */

  // Escribís unas letras y aparecen: nombre en cualquier orden, sin acentos; también código o teléfono.
  function search(clients, query, { limit = 8, recent = [] } = {}) {
    const q = C.normalizeText(query);
    if (!q) {
      const byId = new Map(clients.map(c => [c.id, c]));
      return recent.map(id => byId.get(id)).filter(Boolean).slice(0, limit);
    }
    const qt = q.split(' ');
    const qDigits = String(query).replace(/\D/g, '');
    const scored = [];
    for (const c of clients) {
      const words = tokens(c.name);
      let score = 0;
      const allMatch = qt.every(t => words.some(w => w.startsWith(t)) || (t.length >= 3 && words.some(w => w.includes(t))));
      if (allMatch) {
        score = 10;
        if (words[0] && words[0].startsWith(qt[0])) score += 3;
        if (C.normalizeText(c.name).startsWith(q)) score += 4;
        if (qt.every(t => words.includes(t))) score += 2;
      }
      if (qDigits.length >= 3) {
        if ([...c.codes, c.code || ''].some(k => k && (k.replace(/\D/g, '').replace(/^0+/, '').startsWith(qDigits.replace(/^0+/, '')) || k.toLowerCase() === query.trim().toLowerCase()))) score = Math.max(score, 12);
        if (c.phone && c.phone.replace(/\D/g, '').includes(qDigits)) score = Math.max(score, 11);
      }
      if (score) {
        const ri = recent.indexOf(c.id);
        if (ri >= 0) score += 1 + (8 - ri) * 0.1;
        scored.push({ c, score });
      }
    }
    return scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name, 'es')).slice(0, limit).map(x => x.c);
  }

  /* ---------- Importar desde Excel ---------- */

  const IMPORT_FIELDS = {
    name: { label: 'Nombre', required: true, exact: ['nombre', 'clienta', 'razon social', 'denominacion', 'apellido y nombre', 'nombre y apellido', 'descripcion cliente'], contains: ['razon social', 'denominacion', 'nombre', 'descripcion cliente'] },
    code: { label: 'Código', exact: ['codigo', 'cod', 'id', 'nro', 'numero', 'nro cliente', 'codigo cliente', 'cliente'], contains: ['codigo', 'nro cliente', 'numero de cliente', 'id cliente'], exclude: ['postal', 'area'] },
    phone: { label: 'Teléfono', exact: ['tel', 'cel'], contains: ['telefono', 'celular', 'whatsapp', 'movil'] },
    email: { label: 'Email', exact: ['mail', 'email', 'e mail', 'correo'], contains: ['email', 'e mail', 'correo', 'mail'] },
    address: { label: 'Dirección', contains: ['direccion', 'domicilio', 'calle'] },
    locality: { label: 'Localidad o zona', exact: ['zona', 'barrio', 'ciudad'], contains: ['localidad', 'partido', 'barrio'] },
  };

  function detectClientColumns(rows) { return T.detectHeader(rows, IMPORT_FIELDS); }

  // Arma la vista previa y el resultado de la importación sin tocar el estado.
  function planClientImport(state, rows, headerRow, columns) {
    if (columns.name == null) return { ok: false, error: 'Elegí cuál columna tiene el nombre.' };
    const rowsData = T.dataRows(rows, headerRow, columns.name);
    const items = [];
    const ignored = [];
    for (const r of rowsData) {
      const get = f => (columns[f] == null ? '' : T.cellText(r.cells[columns[f]]));
      const name = C.cleanName(get('name'));
      if (!name) { ignored.push({ row: r.rowNumber, reason: 'Sin nombre' }); continue; }
      let email = get('email');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) email = '';
      items.push({ row: r.rowNumber, name, code: get('code'), phone: get('phone'), email, address: get('address'), locality: get('locality') });
    }
    let added = 0, updated = 0, same = 0;
    const byCode = new Map();
    state.clients.forEach(c => c.codes.forEach(k => byCode.set(k, c)));
    const byKey = new Map(state.clients.map(c => [sortedKey(c.name), c]));
    for (const it of items) {
      const existing = (it.code && byCode.get(it.code)) || (!it.code && byKey.get(sortedKey(it.name)));
      if (!existing) added++;
      else if (FIELDS.some(f => it[f] && !existing[f])) updated++;
      else same++;
    }
    return { ok: true, items, ignored, summary: { total: items.length, added, updated, same, ignored: ignored.length } };
  }

  function applyClientImport(state, plan) {
    let clients = state.clients.slice();
    let seq = state.clientSeq || 0;
    const byCode = new Map();
    clients.forEach(c => c.codes.forEach(k => byCode.set(k, c.id)));
    const byKey = new Map(clients.map(c => [sortedKey(c.name), c.id]));
    for (const it of plan.items) {
      const id = (it.code && byCode.get(it.code)) || (!it.code && byKey.get(sortedKey(it.name)));
      if (id) {
        clients = clients.map(c => {
          if (c.id !== id) return c;
          const n = { ...c };
          for (const f of ['phone', 'email', 'address', 'locality']) if (it[f] && !n[f]) n[f] = it[f];
          return n;
        });
      } else {
        const w = withCode({ clientSeq: seq }, blankClient({ name: it.name, codes: it.code ? [it.code] : [], phone: it.phone, email: it.email, address: it.address, locality: it.locality }));
        seq = w.state.clientSeq; const c = w.client;
        clients.push(c);
        if (it.code) byCode.set(it.code, c.id);
        byKey.set(sortedKey(c.name), c.id);
      }
    }
    return { ok: true, state: { ...state, clients, clientSeq: seq } };
  }

  function clientByCode(state, code) {
    const k = String(code || '').trim();
    return k ? state.clients.find(c => c.codes.includes(k)) || null : null;
  }

  return {
    FIELDS, IMPORT_FIELDS, formatCode, ensureCodes,
    similarity, findDuplicates, similarTo, pairKey,
    addClient, updateClient, removeClient, mergeClients, markNotDuplicate, touchRecent,
    search, detectClientColumns, planClientImport, applyClientImport, clientByCode,
  };
});
