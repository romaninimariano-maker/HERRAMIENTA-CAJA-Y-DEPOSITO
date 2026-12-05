/*
 * Cadelo — Sueldos: cada persona (empleado o socio) tiene su sueldo cargado de antemano, con
 * historia por mes ("desde qué mes"). Al pagar, Caja trae lo que falta del mes: sueldo menos
 * adelantos y pagos ya hechos. Los socios, además, pueden hacer un Retiro de ganancias
 * (distribución de utilidades), que no se precarga. Funciones puras.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloCaja || req('./caja.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloSueldos = api;
})(typeof self !== 'undefined' ? self : this, function (C, X) {
  'use strict';
  const r2 = C.round2;
  const KINDS = { sueldo: 'Sueldo', adelanto: 'Adelanto' };
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const monthName = ym => ym ? MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4) : '';
  const addMonths = (ym, n) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const moneyOf = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : C.parseMoney(v); return n == null ? null : r2(n); };

  // Todas las personas que cobran sueldo: empleados (people) y socios (partners).
  function payees(state) {
    return [...(state.people || []).map(p => ({ id: p.id, name: p.name, socio: false, salaries: p.salaries || [] })),
      ...(state.partners || []).map(p => ({ id: p.id, name: p.name, socio: true, salaries: p.salaries || [], share: p.participacion }))];
  }
  const payee = (state, id) => payees(state).find(p => p.id === id);

  // Sueldo vigente en un mes: el último cargado "desde" ese mes o antes.
  function salaryFor(p, ym) {
    const list = (p.salaries || []).filter(x => x.from <= ym).sort((a, b) => a.from.localeCompare(b.from));
    return list.length ? list[list.length - 1].amount : null;
  }

  // Carga o cambia el sueldo desde un mes; los meses anteriores no cambian. Importe vacío o 0: deja de cobrar sueldo desde ese mes.
  function setSalary(state, id, { amount, from }) {
    if (!/^\d{4}-\d{2}$/.test(from || '')) return { ok: false, error: 'Elegí desde qué mes.' };
    const a = amount === '' || amount == null ? 0 : moneyOf(amount);
    if (a == null || a < 0) return { ok: false, error: 'El sueldo no se entiende.' };
    const upd = list => list.map(p => p.id === id ? { ...p, salaries: [...(p.salaries || []).filter(x => x.from !== from), { from, amount: a }].sort((x, y) => x.from.localeCompare(y.from)) } : p);
    if ((state.people || []).some(p => p.id === id)) return { ok: true, state: { ...state, people: upd(state.people) } };
    if ((state.partners || []).some(p => p.id === id)) return { ok: true, state: { ...state, partners: upd(state.partners) } };
    return { ok: false, error: 'No encontré a esa persona.' };
  }

  const salaryMoves = (state, id) => (state.movements || []).filter(m => m.type === 'egreso' && m.family === 'sueldos' && (m.personId === id || m.partnerId === id));

  // Cuánto corresponde, cuánto se dio de adelanto y cuánto falta pagar en un mes.
  function monthStatus(state, ym) {
    return payees(state).map(p => {
      const salary = salaryFor(p, ym);
      const mv = salaryMoves(state, p.id).filter(m => (m.salaryMonth || m.date.slice(0, 7)) === ym);
      const advances = r2(mv.filter(m => m.salaryKind === 'adelanto').reduce((t, m) => t + m.amount, 0));
      const paid = r2(mv.filter(m => m.salaryKind !== 'adelanto').reduce((t, m) => t + m.amount, 0));
      const due = salary ? r2(Math.max(salary - advances - paid, 0)) : 0;
      return { ...p, salary, advances, paid, due, pending: due > 0 };
    }).filter(x => x.salary || x.advances || x.paid);
  }

  // Mes que corresponde a un pago de sueldo hecho en una fecha: en los primeros 10 días,
  // si el mes anterior quedó sin pagar, es el sueldo del mes anterior.
  function suggestedMonth(state, id, date) {
    const ym = date.slice(0, 7), prev = addMonths(ym, -1);
    if (Number(date.slice(8, 10)) <= 10) { const st = monthStatus(state, prev).find(x => x.id === id); if (st && st.pending) return prev; }
    return ym;
  }

  function registerPayment(state, { date, payeeId, kind, month, accountId, amount, notes }) {
    const p = payee(state, payeeId); if (!p) return { ok: false, error: 'Elegí a quién le pagás.' };
    if (!KINDS[kind]) return { ok: false, error: 'Elegí si es sueldo o adelanto.' };
    const ym = month || (date || '').slice(0, 7);
    const detail = KINDS[kind] + ' ' + p.name + (kind === 'sueldo' ? ' · ' + monthName(ym) : '');
    let r = X.registerEgreso(state, { date, family: 'sueldos', detail, accountId, amount, personId: p.socio ? null : p.id, notes });
    if (!r.ok) return r;
    const mv = { ...r.movement, salaryKind: kind, salaryMonth: ym, partnerId: p.socio ? p.id : undefined };
    return { ok: true, movement: mv, state: { ...r.state, movements: r.state.movements.map(m => m.id === mv.id ? mv : m) } };
  }

  // Historia de una persona: sueldo, adelantos y pagos de los últimos meses.
  function history(state, id, toYm, n = 6) {
    const out = [];
    for (let i = 0; i < n; i++) { const ym = addMonths(toYm, -i); const st = monthStatus(state, ym).find(x => x.id === id); out.push({ month: ym, salary: st ? st.salary : null, advances: st ? st.advances : 0, paid: st ? st.paid : 0, due: st ? st.due : 0 }); }
    return out;
  }

  return { KINDS, monthName, addMonths, payees, payee, salaryFor, setSalary, monthStatus, suggestedMonth, registerPayment, history };
});
