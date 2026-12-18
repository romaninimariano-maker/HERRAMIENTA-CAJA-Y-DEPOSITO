/*
 * Cadelo — lógica central (sin pantallas).
 * Funciones puras: se usan en la página y en las pruebas automáticas.
 * Etapa 1: configuración del negocio, cuentas, lenguaje, IVA, respaldo.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const APP = 'cadelo';

  /* ---------- Plata ---------- */

  // Interpreta lo que escribe una persona en Argentina: "1.234,50", "1234.5", "$ 60 mil", "60k".
  function parseMoney(input) {
    if (typeof input === 'number') return Number.isFinite(input) ? round2(input) : null;
    if (input == null) return null;
    let s = String(input).trim().toLowerCase();
    if (!s) return null;
    let mult = 1;
    if (/\d\s*(millones|millón|millon|m)$/.test(s)) { mult = 1e6; s = s.replace(/\s*(millones|millón|millon|m)$/, ''); }
    else if (/\d\s*(mil|k)$/.test(s)) { mult = 1000; s = s.replace(/\s*(mil|k)$/, ''); }
    s = s.replace(/[$\s]/g, '');
    const neg = s.startsWith('-');
    s = s.replace(/^[-+]/, '');
    if (!/^[\d.,]+$/.test(s)) return null;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      // El separador que aparece último es el decimal.
      if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (lastComma > -1) {
      const dec = s.length - lastComma - 1;
      s = (s.split(',').length === 2 && dec <= 2) ? s.replace(',', '.') : s.replace(/,/g, '');
    } else if (lastDot > -1) {
      const parts = s.split('.');
      const dec = s.length - lastDot - 1;
      // "1.234" o "1.234.567" = miles; "12.5" o "12.50" = decimales.
      if (!(parts.length === 2 && dec <= 2)) s = s.replace(/\./g, '');
    }
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return round2((neg ? -n : n) * mult);
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function formatMoney(n, { decimals = 'auto', sign = false } = {}) {
    if (n == null || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    const hasCents = Math.round(abs * 100) % 100 !== 0;
    const d = decimals === 'auto' ? (hasCents ? 2 : 0) : decimals;
    const [int, frac] = abs.toFixed(d).split('.');
    const intFmt = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const body = '$ ' + intFmt + (frac ? ',' + frac : '');
    if (n < 0) return '−' + body;
    return (sign && n > 0 ? '+' : '') + body;
  }

  /* ---------- IVA según condición fiscal ---------- */

  const FISCAL = {
    // Mismos códigos que Rentabilidad Real.
    monotributo: { label: 'Monotributo', usesIva: false },
    ri: { label: 'Responsable Inscripto', usesIva: true },
    sociedad: { label: 'Sociedad (SRL, SA, SAS)', usesIva: true },
    nose: { label: 'No sé', usesIva: false },
  };

  function usesIva(fiscal) { return !!(FISCAL[fiscal] && FISCAL[fiscal].usesIva); }

  // Separa un importe final en neto + IVA solo si el negocio discrimina IVA.
  function splitIva(total, fiscal, rate = 0.21) {
    if (!usesIva(fiscal)) return { total: round2(total), neto: round2(total), iva: 0 };
    const neto = round2(total / (1 + rate));
    return { total: round2(total), neto, iva: round2(total - neto) };
  }

  /* ---------- Lenguaje sencillo / técnico ---------- */

  const TERMS = {
    receivables: { sencillo: 'Plata que te deben', tecnico: 'Cuentas por cobrar' },
    payables: { sencillo: 'Lo que debés a proveedores', tecnico: 'Cuentas por pagar' },
    cashflow: { sencillo: 'Plata que entró y salió', tecnico: 'Flujo de caja' },
    cashCount: { sencillo: 'Contar la plata de la caja', tecnico: 'Arqueo de caja' },
    credit: { sencillo: 'Plata a favor del cliente', tecnico: 'Saldo acreedor' },
    openingBalance: { sencillo: 'Con cuánta plata arrancás', tecnico: 'Saldo inicial' },
    accounts: { sencillo: 'Dónde tenés la plata', tecnico: 'Cuentas y cajas' },
    transfer: { sencillo: 'Pasar plata entre cuentas', tecnico: 'Transferencia entre cuentas' },
    ownerDraw: { sencillo: 'Retiro de ganancias', tecnico: 'Retiro a cuenta de utilidades' },
    overdue: { sencillo: 'Atrasado', tecnico: 'En mora' },
    deliveryNote: { sencillo: 'Remito', tecnico: 'Remito' },
    fiscal: { sencillo: 'Cómo estás inscripto en ARCA', tecnico: 'Condición fiscal' },
  };

  function term(key, mode) {
    const t = TERMS[key];
    if (!t) return key;
    return t[mode === 'tecnico' ? 'tecnico' : 'sencillo'];
  }

  /* ---------- Opciones sugeridas (todas editables) ---------- */

  const ACCOUNT_TYPES = {
    efectivo: { label: 'Efectivo', hint: 'La caja con billetes' },
    banco: { label: 'Cuenta de banco', hint: 'Transferencias, débito' },
    billetera: { label: 'Billetera virtual', hint: 'Mercado Pago, Ualá, Naranja X…' },
    tarjeta: { label: 'Tarjetas / cobro con posnet', hint: 'Se acredita después' },
    cheques: { label: 'Cheques y eCheq', hint: 'Cartera de cheques' },
  };

  const SUGGESTED_SHIPPING = ['Moto', 'Correo Argentino', 'Andreani', 'OCA', 'Vía Cargo', 'Retiro en el local'];

  const EXPENSE_FAMILIES = [
    { id: 'compra', kind: 'compra', label: 'Compra de mercadería' },
    { id: 'fijos', kind: 'pago', label: 'Gastos fijos' },
    { id: 'variables', kind: 'pago', label: 'Gastos variables' },
    { id: 'sueldos', kind: 'pago', label: 'Sueldos y adelantos' },
    { id: 'envios', kind: 'pago', label: 'Envíos y mensajería' },
    { id: 'impuestos', kind: 'pago', label: 'Impuestos' },
  ];

  /* ---------- Estado inicial ---------- */

  let idCounter = 0;
  function uid(prefix) {
    idCounter = (idCounter + 1) % 1e6;
    return prefix + '_' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function emptyState(today = isoDate(new Date())) {
    return {
      app: APP,
      schema: SCHEMA_VERSION,
      createdAt: today,
      setupDone: false,
      plan: 'completo',
      setupStep: 0,
      business: { name: '', logo: null, fiscal: null, socios: null, language: null, ships: null },
      accounts: [{ id: 'acc_efectivo', type: 'efectivo', name: 'Efectivo', fixed: true, opening: null }],
      people: [],
      partners: [],
      shipping: [],
      pickupPoints: [],
      suppliers: [],
      remitoNumbering: { prefix: '0001', next: 1 },
      alerts: { overdueDays: 15, storedOrderDays: 30, exchangeDays: 7, cargaDays: 15, remindDays: 7 },
      openingDate: today,
      ui: { hideAmounts: false },
      clients: [],
      clientSeq: 0,
      fixedCosts: [],
      recentClients: [],
      notDuplicates: [],
      mergedClients: {},
      remitos: [],
      movements: [],
      cashCounts: [],
      closedUntil: null,
      policy: { refunds: 'saldo' },
      log: [],
      shipments: [],
      shipSeq: 0,
      couriers: [],
      routes: [],
      routeSeq: 0,
    };
  }

  function isoDate(d) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }

  // Fecha para mostrar: 2026-12-18 → 18/12/2026.
  function dmy(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  // Lo que escribe la persona (día/mes/año) → 2026-12-18. Acepta 18/12/2026, 18-12-26, 18.12, 18122026.
  // Sin año: el del día de hoy. Devuelve '' si está vacío y null si no es una fecha válida.
  function parseDmy(txt, todayIso) {
    const s = String(txt == null ? '' : txt).trim();
    if (!s) return '';
    let d, mo, y;
    const m = /^(\d{1,2})\s*[\/\-.\s]\s*(\d{1,2})(?:\s*[\/\-.\s]\s*(\d{2}|\d{4}))?$/.exec(s);
    if (m) { d = +m[1]; mo = +m[2]; y = m[3]; }
    else if (/^\d{8}$/.test(s)) { d = +s.slice(0, 2); mo = +s.slice(2, 4); y = s.slice(4); }
    else if (/^\d{6}$/.test(s)) { d = +s.slice(0, 2); mo = +s.slice(2, 4); y = s.slice(4); }
    else if (/^\d{4}$/.test(s)) { d = +s.slice(0, 2); mo = +s.slice(2, 4); }
    else return null;
    const base = String(todayIso || isoDate(new Date()));
    y = y == null ? +base.slice(0, 4) : (String(y).length === 2 ? 2000 + +y : +y);
    if (mo < 1 || mo > 12 || d < 1 || y < 1900 || y > 2200) return null;
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    if (d > last) return null;
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  /* ---------- Cuentas ---------- */

  function cleanName(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function sameName(a, b) { return normalizeText(a) === normalizeText(b); }

  function normalizeText(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function addAccount(state, { type, name }) {
    const n = cleanName(name);
    if (!n) return { ok: false, error: 'Poné un nombre para la cuenta.' };
    if (!ACCOUNT_TYPES[type] || type === 'efectivo') return { ok: false, error: 'Elegí qué tipo de cuenta es.' };
    if (state.accounts.some(a => sameName(a.name, n))) return { ok: false, error: 'Ya tenés una cuenta con ese nombre.' };
    const acc = { id: uid('acc'), type, name: n, fixed: false, opening: null };
    return { ok: true, state: { ...state, accounts: [...state.accounts, acc] }, account: acc };
  }

  function renameAccount(state, id, name) {
    const n = cleanName(name);
    const acc = state.accounts.find(a => a.id === id);
    if (!acc) return { ok: false, error: 'No encontré esa cuenta.' };
    if (acc.fixed) return { ok: false, error: 'La cuenta Efectivo no se puede renombrar.' };
    if (!n) return { ok: false, error: 'Poné un nombre para la cuenta.' };
    if (state.accounts.some(a => a.id !== id && sameName(a.name, n))) return { ok: false, error: 'Ya tenés una cuenta con ese nombre.' };
    return { ok: true, state: { ...state, accounts: state.accounts.map(a => a.id === id ? { ...a, name: n } : a) } };
  }

  function setAccountType(state, id, type) {
    const acc = state.accounts.find(a => a.id === id);
    if (!acc) return { ok: false, error: 'No encontré esa cuenta.' };
    if (acc.fixed) return { ok: false, error: 'La cuenta Efectivo no se puede cambiar.' };
    if (!ACCOUNT_TYPES[type] || type === 'efectivo') return { ok: false, error: 'Elegí qué tipo de cuenta es.' };
    return { ok: true, state: { ...state, accounts: state.accounts.map(a => a.id === id ? { ...a, type } : a) } };
  }

  // Alias de transferencia de la cuenta (o CBU/CVU), para mostrarlo en los remitos.
  function setAccountAlias(state, id, alias) {
    const acc = state.accounts.find(a => a.id === id);
    if (!acc) return { ok: false, error: 'No encontré esa cuenta.' };
    const v = String(alias || '').trim();
    if (v && !/^[A-Za-z0-9.\-]{6,20}$/.test(v) && !/^\d{22}$/.test(v)) return { ok: false, error: 'El alias tiene entre 6 y 20 letras, números, puntos o guiones (o un CBU/CVU de 22 números).' };
    return { ok: true, state: { ...state, accounts: state.accounts.map(a => a.id === id ? { ...a, alias: v || null } : a) } };
  }

  /* ---------- Gastos fijos de la empresa (lista precargada, como Rentabilidad Real) ---------- */
  const FIXED_CATALOG = ['Alquiler', 'Luz', 'Gas', 'Agua', 'Internet', 'Teléfono', 'Sueldos de empleados', 'Contador', 'Sistemas', 'Publicidad', 'Packaging', 'Seguros', 'Transporte', 'Mantenimiento'];

  function addFixedCost(state, { name, amount }) {
    const n = cleanName(name);
    if (!n) return { ok: false, error: 'Escribí el nombre del gasto.' };
    if ((state.fixedCosts || []).some(f => sameName(f.name, n))) return { ok: false, error: 'Ese gasto ya está en la lista.' };
    const a = amount === '' || amount == null ? null : parseMoney(amount);
    if (amount !== '' && amount != null && (a == null || a < 0)) return { ok: false, error: 'El importe no se entiende.' };
    const fc = { id: uid('gf'), name: n, amount: a };
    return { ok: true, fixedCost: fc, state: { ...state, fixedCosts: [...(state.fixedCosts || []), fc] } };
  }
  function setFixedCost(state, id, { amount }) {
    const a = amount === '' || amount == null ? null : parseMoney(amount);
    if (amount !== '' && amount != null && (a == null || a < 0)) return { ok: false, error: 'El importe no se entiende.' };
    return { ok: true, state: { ...state, fixedCosts: (state.fixedCosts || []).map(f => f.id === id ? { ...f, amount: a } : f) } };
  }
  function removeFixedCost(state, id) { return { ok: true, state: { ...state, fixedCosts: (state.fixedCosts || []).filter(f => f.id !== id) } }; }

  function removeAccount(state, id) {
    const acc = state.accounts.find(a => a.id === id);
    if (!acc) return { ok: false, error: 'No encontré esa cuenta.' };
    if (acc.fixed) return { ok: false, error: 'La cuenta Efectivo no se puede borrar.' };
    return { ok: true, state: { ...state, accounts: state.accounts.filter(a => a.id !== id) } };
  }

  function setOpening(state, id, value) {
    const v = value === '' || value == null ? null : parseMoney(value);
    if (value !== '' && value != null && v == null) return { ok: false, error: 'No entendí el importe. Escribilo así: 150.000 o 150000.' };
    return { ok: true, state: { ...state, accounts: state.accounts.map(a => a.id === id ? { ...a, opening: v } : a) } };
  }

  function totalOpening(state) {
    return round2(state.accounts.reduce((s, a) => s + (a.opening || 0), 0));
  }

  /* ---------- Listas de nombres (personas, medios, puntos, proveedores) ---------- */

  function addToList(list, name) {
    const n = cleanName(name);
    if (!n) return { ok: false, error: 'Escribí un nombre.' };
    if (list.some(x => sameName(x.name, n))) return { ok: false, error: 'Ya está en la lista.' };
    return { ok: true, list: [...list, { id: uid('it'), name: n }] };
  }

  function removeFromList(list, id) { return list.filter(x => x.id !== id); }

  function toggleInList(list, name) {
    const found = list.find(x => sameName(x.name, name));
    if (found) return removeFromList(list, found.id);
    return [...list, { id: uid('it'), name: cleanName(name) }];
  }

  /* ---------- Numeración de remitos ---------- */

  function setNumbering(state, { prefix, next }) {
    const p = String(prefix == null ? state.remitoNumbering.prefix : prefix).replace(/\D/g, '');
    const nRaw = next == null ? state.remitoNumbering.next : String(next).replace(/\D/g, '');
    const n = Number(nRaw);
    if (!p || p.length > 5) return { ok: false, error: 'El punto de venta son hasta 5 números, por ejemplo 0001.' };
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: 'El próximo número tiene que ser 1 o más.' };
    return { ok: true, state: { ...state, remitoNumbering: { prefix: p.padStart(4, '0'), next: n } } };
  }

  function formatRemitoNumber(prefix, n) {
    return 'R ' + String(prefix).padStart(4, '0') + '-' + String(n).padStart(8, '0');
  }

  /* ---------- Alertas ---------- */

  function setAlert(state, key, days) {
    const n = Number(String(days).replace(/\D/g, ''));
    if (!(key in state.alerts) && key !== 'remindDays') return { ok: false, error: 'Alerta desconocida.' };
    if (!Number.isInteger(n) || n < 1 || n > 365) return { ok: false, error: 'Poné una cantidad de días entre 1 y 365.' };
    return { ok: true, state: { ...state, alerts: { ...state.alerts, [key]: n } } };
  }

  /* ---------- Escalones contratados ---------- */
  // Cadelo se arma en escalones que se suman. Lo habilitamos nosotros según el contrato.
  const PLANS = {
    caja: { label: 'Cadelo Caja', desc: 'Solo la caja: cobros, pagos, gastos, sueldos, socios, proveedores y clientes.', features: [] },
    deposito: { label: 'Cadelo Caja + Depósito y Logística', desc: 'Suma remitos, preparación, control, envíos y mensajeros.', features: ['deposito'] },
    completo: { label: 'Cadelo completo (con Stock)', desc: 'Suma artículos, stock, compras por artículo y rentabilidad bruta.', features: ['deposito', 'stock'] },
  };
  const FEATURE_LABEL = { deposito: 'Depósito y Logística', stock: 'Stock' };
  const planOf = state => (PLANS[state.plan] ? state.plan : 'completo');
  const has = (state, feature) => PLANS[planOf(state)].features.includes(feature);
  function setPlan(state, plan) {
    if (!PLANS[plan]) return { ok: false, error: 'Ese escalón no existe.' };
    return { ok: true, state: { ...state, plan } };
  }

  /* ---------- Pasos de la configuración inicial ---------- */

  // De menos a más: lo imprescindible primero; lo opcional se puede saltear.
  const STEPS = [
    { id: 'negocio', title: 'Tu negocio', required: true },
    { id: 'fiscal', title: 'Cómo está inscripto', required: true },
    { id: 'socios', title: 'Solo o con socios', required: true },
    { id: 'lenguaje', title: 'Cómo te hablamos', required: true },
    { id: 'despacho', title: 'Cómo entregás', required: true, needs: 'deposito' },
    { id: 'cuentas', title: 'Dónde tenés la plata', required: true },
    { id: 'saldos', title: 'Con cuánto arrancás', required: false },
    { id: 'gastos', title: 'Gastos fijos', required: false },
    { id: 'equipo', title: 'Quiénes trabajan', required: false },
    { id: 'envios', title: 'Envíos y retiros', required: false, needs: 'deposito' },
    { id: 'proveedores', title: 'Proveedores y marcas', required: false },
    { id: 'remitos', title: 'Numeración de remitos', required: false, needs: 'deposito' },
    { id: 'alertas', title: 'Avisos', required: false },
  ];

  function stepsFor(state) {
    return STEPS.filter(s => !s.needs || has(state, s.needs));
  }

  function stepComplete(state, stepId) {
    const b = state.business;
    switch (stepId) {
      case 'negocio': return cleanName(b.name).length > 0;
      case 'fiscal': return !!FISCAL[b.fiscal];
      case 'lenguaje': return b.language === 'sencillo' || b.language === 'tecnico';
      case 'despacho': return b.ships === true || b.ships === false;
      case 'socios': return b.socios === 'solo' ? (state.partners || []).length >= 1 : b.socios === 'socios' ? (state.partners || []).length >= 2 : false;
      case 'cuentas': return state.accounts.length >= 1;
      default: return true;
    }
  }

  function canFinishSetup(state) {
    return stepsFor(state).filter(s => s.required).every(s => stepComplete(state, s.id));
  }

  function finishSetup(state) {
    if (!canFinishSetup(state)) return { ok: false, error: 'Faltan datos obligatorios.' };
    return { ok: true, state: { ...state, setupDone: true } };
  }

  /* ---------- Respaldo ---------- */

  function serialize(state) {
    return JSON.stringify({ ...state, savedAt: new Date().toISOString() });
  }

  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'El archivo no es un respaldo de Cadelo.' }; }
    if (!data || data.app !== APP) return { ok: false, error: 'El archivo no es un respaldo de Cadelo.' };
    if (typeof data.schema !== 'number' || data.schema > SCHEMA_VERSION) return { ok: false, error: 'El respaldo es de una versión más nueva de Cadelo.' };
    const base = emptyState(data.createdAt);
    const merged = { ...base, ...data, business: { ...base.business, ...data.business }, alerts: { ...base.alerts, ...data.alerts }, remitoNumbering: { ...base.remitoNumbering, ...data.remitoNumbering }, ui: { ...base.ui, ...data.ui }, policy: { ...base.policy, ...data.policy } };
    // Versiones anteriores: códigos de condición fiscal y socios.
    const oldFiscal = { responsable_inscripto: 'ri', exento: 'nose' };
    if (oldFiscal[merged.business.fiscal]) merged.business.fiscal = oldFiscal[merged.business.fiscal];
    if (!merged.business.socios && merged.setupDone) {
      merged.business.socios = (merged.partners || []).length >= 2 ? 'socios' : 'solo';
      if (!(merged.partners || []).length) merged.partners = [{ id: uid('soc'), name: 'Yo' }];
    }
    if (!Array.isArray(merged.accounts) || !merged.accounts.some(a => a.type === 'efectivo')) {
      merged.accounts = [base.accounts[0], ...(Array.isArray(merged.accounts) ? merged.accounts : [])];
    }
    delete merged.savedAt;
    return { ok: true, state: merged };
  }

  function backupFileName(state, now = new Date()) {
    const slug = normalizeText(state.business.name || 'negocio').replace(/ /g, '-').slice(0, 30) || 'negocio';
    return 'cadelo-respaldo-' + slug + '-' + isoDate(now) + '.json';
  }
  // Respaldo automático en una carpeta de la compu: un archivo por negocio que se pisa cada día.
  function autoBackupName(state) {
    const n = cleanName(String((state.business && state.business.name) || 'negocio').replace(/[\\/:*?"<>|]+/g, ' ')).slice(0, 40) || 'negocio';
    return 'Respaldo Cadelo ' + n + '.json';
  }
  const autoBackupDue = (lastDay, now = new Date()) => !lastDay || lastDay < isoDate(now);

  /* ---------- Colores de la app (Configuración → Colores) ---------- */
  // Cada paleta: color principal para fondo claro y para fondo oscuro. «noche» deja la app siempre oscura.
  const PALETTES = [
    { id: 'cadelo', name: 'Naranja Cadelo', light: '#c2410c', dark: '#ff8a3d', swatch: '#ff6b1a' },
    { id: 'verde', name: 'Verde', light: '#0d7468', dark: '#3cc0ae', swatch: '#0d7468' },
    { id: 'azul', name: 'Azul', light: '#2257c9', dark: '#79a3ff', swatch: '#2f6fe4' },
    { id: 'bordo', name: 'Bordó', light: '#a3213a', dark: '#ff8097', swatch: '#b3263e' },
    { id: 'violeta', name: 'Violeta', light: '#6d3fc9', dark: '#b8a0ff', swatch: '#7a4fd6' },
    { id: 'noche', name: 'Noche', light: '#ff8a3d', dark: '#ff8a3d', swatch: '#ff6b1a', forceDark: true },
  ];
  const hexRgb = hx => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hx || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const rgbHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function luminance(hx) { const c = hexRgb(hx); if (!c) return 0; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mixHex(a, b, t) { const A = hexRgb(a), B = hexRgb(b); if (!A || !B) return a; return rgbHex(A.map((v, i) => v + (B[i] - v) * t)); }
  // Ajusta un color hasta que se lea bien sobre el fondo (oscureciendo o aclarando de a poco).
  function readableOn(hx, bg, min = 4.5) {
    let c = hexRgb(hx) ? rgbHex(hexRgb(hx)) : '#0d7468';
    const toward = luminance(bg) > 0.4 ? '#000000' : '#ffffff';
    for (let i = 0; i < 40 && contrast(c, bg) < min; i++) c = mixHex(c, toward, 0.06);
    return c;
  }
  // Colores finales: { id, light: {accent, ink, soft}, dark: {...}, forceDark }.
  function themeColors(theme) {
    const t = theme || {};
    let base = PALETTES.find(p => p.id === t.id);
    if (t.id === 'logo' && hexRgb(t.logoColor)) base = { id: 'logo', light: t.logoColor, dark: t.logoColor };
    if (!base) base = PALETTES[0];
    const mk = (hx, bg, surface) => { const accent = readableOn(hx, bg); return { accent, ink: contrast('#ffffff', accent) >= contrast('#111111', accent) ? '#ffffff' : '#111111', soft: mixHex(accent, surface, 0.84) }; };
    return { id: base.id, forceDark: !!base.forceDark, light: mk(base.light, '#ffffff', '#ffffff'), dark: mk(base.dark, '#15201e', '#15201e') };
  }

  return {
    PALETTES, themeColors, contrast, readableOn, mixHex,
    PLANS, FEATURE_LABEL, planOf, has, setPlan,
    SCHEMA_VERSION, FISCAL, TERMS, ACCOUNT_TYPES, SUGGESTED_SHIPPING, EXPENSE_FAMILIES, STEPS,
    parseMoney, formatMoney, round2, usesIva, splitIva, term,
    emptyState, isoDate, dmy, parseDmy, uid, normalizeText, cleanName,
    addAccount, renameAccount, removeAccount, setAccountType, setAccountAlias, FIXED_CATALOG, addFixedCost, setFixedCost, removeFixedCost, setOpening, totalOpening,
    addToList, removeFromList, toggleInList,
    setNumbering, formatRemitoNumber, setAlert,
    stepsFor, stepComplete, canFinishSetup, finishSetup,
    serialize, parseBackup, backupFileName, autoBackupName, autoBackupDue,
  };
});
