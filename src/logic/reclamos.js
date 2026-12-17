/*
 * Cadelo — Reclamos de pago (avisos de deuda a las clientes).
 * Dos listados: «Para avisar» (deben hace más de los días elegidos y no se las contactó) y
 * «En seguimiento» (ya avisadas: se puede volver a avisar pasados los días de Configuración).
 * Se sale del seguimiento al pagar todo o con «Anular por falta de pago».
 * Diez mensajes: cinco amables y cinco firmes. Cada uno lleva quién lo manda, el detalle de cada
 * remito, el total y el alias. WhatsApp pide tocar «Enviar» en cada uno.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloCaja || req('./caja.js'), root.CadeloRemitos || req('./remitos.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloReclamos = api;
})(typeof self !== 'undefined' ? self : this, function (C, X, R) {
  'use strict';

  const TONES = { amable: 'Amable', firme: 'Firme' };
  const FIRM_AFTER = 30; // a partir de estos días se sugiere un mensaje firme
  const REMIND_DEFAULT = 7;
  const ANNUL_REASON = 'Falta de pago';

  // {cliente} primer nombre · {firma} quién lo manda · {negocio} «, de *Negocio*» · {fecha} fecha límite.
  const MESSAGES = [
    { id: 1, tone: 'amable', title: 'Simple y cálido', open: '¡Hola {cliente}! ¿Cómo estás? 😊 Soy {firma}{negocio}. Te escribo para recordarte que quedó pendiente este saldo:', close: 'Cuando puedas, me mandás el comprobante por acá. ¡Gracias!' },
    { id: 2, tone: 'amable', title: 'Pensando que se le pasó', open: '¡Hola {cliente}! Soy {firma}{negocio}. Seguro se te pasó, así que te dejo el resumen de lo que quedó pendiente:', close: 'Cualquier duda me decís. ¡Abrazo!' },
    { id: 3, tone: 'amable', title: 'Ofreciendo ayuda', open: 'Hola {cliente}, ¿todo bien? Soy {firma}{negocio}. Te paso el estado de tu cuenta:', close: 'Si necesitás pagarlo en partes o tenés alguna duda con algún remito, avisame y lo vemos.' },
    { id: 4, tone: 'amable', title: 'Corto y directo', open: '¡Hola {cliente}! Soy {firma}{negocio}. Te recuerdo el saldo pendiente:', close: '¡Gracias! 🙌' },
    { id: 5, tone: 'amable', title: 'Agradeciendo la compra', open: '¡Hola {cliente}! Soy {firma}{negocio}. Gracias por seguir eligiéndonos 💛 Te paso lo que quedó pendiente de tus últimas compras:', close: 'Cuando hagas la transferencia, mandame el comprobante así lo cargo.' },
    { id: 6, tone: 'firme', title: 'Serio pero respetuoso', open: 'Hola {cliente}. Soy {firma}{negocio}. Te escribo porque tenés un saldo vencido hace {dias} días:', close: 'Te pido que lo regularices esta semana y me mandes el comprobante. Gracias.' },
    { id: 7, tone: 'firme', title: 'Con fecha límite', open: 'Hola {cliente}. Soy {firma}{negocio}. Seguimos sin registrar el pago de estos remitos:', close: 'Necesitamos que lo abones antes del *{fecha}*. Si ya pagaste, mandanos el comprobante.', deadline: true },
    { id: 8, tone: 'firme', title: 'Avisando que frena nuevos pedidos', open: 'Hola {cliente}. Soy {firma}{negocio}. Tenés una deuda pendiente con nosotros:', close: 'Hasta que se regularice no podemos tomar pedidos nuevos. Quedo atento al comprobante.' },
    { id: 9, tone: 'firme', title: 'Pidiendo una respuesta', open: 'Hola {cliente}. Soy {firma}{negocio}. Ya te avisamos de este saldo y todavía figura pendiente:', close: 'Por favor respondé este mensaje con la fecha en que vas a pagar.' },
    { id: 10, tone: 'firme', title: 'Último aviso', open: 'Hola {cliente}. Soy {firma}{negocio}. Este es un último aviso por el saldo vencido:', close: 'Si no lo regularizás en los próximos días, vamos a tener que anular los pedidos pendientes.' },
  ];
  const message = id => MESSAGES.find(m => m.id === Number(id)) || null;

  const r2 = v => Math.round(v * 100) / 100;
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return C.isoDate(d); };
  const ddmm = iso => iso.split('-').reverse().slice(0, 2).join('/');
  const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const longDate = iso => DOW[new Date(iso + 'T12:00:00').getDay()] + ' ' + ddmm(iso);
  const cap = s => String(s || '').trim().toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase());

  const remindDays = state => (state.alerts && state.alerts.remindDays) || REMIND_DEFAULT;
  const notices = state => Array.isArray(state.debtNotices) ? state.debtNotices : [];
  // Con qué nombre firma: el que cargó en Configuración → Usuarios, o su usuario acomodado («NANO» → «Nano»).
  const signerName = user => (user && (C.cleanName(user.signName || '') || cap(user.name))) || '';

  // Avisos del episodio actual: los hechos desde el remito impago más viejo (si pagó todo y volvió a deber, arranca de cero).
  function episode(state, clientId, oldest) {
    return notices(state).filter(n => n.clientId === clientId && n.date >= oldest).sort((a, b) => a.date.localeCompare(b.date) || (a.at || '').localeCompare(b.at || ''));
  }

  function lists(state, today = C.isoDate(new Date())) {
    const d = X.debtors(state, today);
    const remind = remindDays(state);
    const paraAvisar = [], seguimiento = [];
    for (const x of d.list) {
      const ns = episode(state, x.clientId, x.oldest);
      if (ns.length) {
        const last = ns[ns.length - 1], first = ns[0];
        const since = X.daysBetween(last.date, today);
        seguimiento.push({ ...x, count: ns.length, first, last, sinceLast: since, canRemind: since >= remind, remindOn: addDays(last.date, remind),
          paidSince: r2(Math.max((first.amount || 0) - x.debt, 0)), suggest: x.days > FIRM_AFTER || ns.length >= 2 ? 'firme' : 'amable' });
      } else if (x.days > d.overdueDays) paraAvisar.push({ ...x, suggest: x.days > FIRM_AFTER ? 'firme' : 'amable' });
    }
    seguimiento.sort((a, b) => Number(b.canRemind) - Number(a.canRemind) || b.days - a.days);
    const sum = l => r2(l.reduce((t, x) => t + x.debt, 0));
    return { paraAvisar, seguimiento, totalAvisar: sum(paraAvisar), totalSeguimiento: sum(seguimiento), overdueDays: d.overdueDays, remindDays: remind,
      toRemind: seguimiento.filter(x => x.canRemind).length };
  }

  function noticeText(state, clientId, today = C.isoDate(new Date()), { messageId = 1, signer = '', alias = '', deadline = null } = {}) {
    const m = message(messageId) || MESSAGES[0];
    const c = (state.clients || []).find(x => x.id === clientId);
    const unpaid = X.unpaidRemitos(state, clientId);
    const total = r2(unpaid.reduce((t, u) => t + u.due, 0));
    const oldest = unpaid.length ? X.daysBetween(unpaid[0].remito.date, today) : 0;
    const biz = C.cleanName((state.business && state.business.name) || '');
    const fill = s => (signer ? s : s.replace('Soy {firma}{negocio}.', biz ? 'Te escribimos de *' + biz + '*.' : '')).replace('{cliente}', c ? c.name.trim().split(/\s+/)[0] : '')
      .replace('{firma}', signer).replace('{negocio}', biz ? ', de *' + biz + '*' : '')
      .replace('{dias}', String(oldest)).replace('{fecha}', longDate(deadline || addDays(today, 5)))
      .replace('¡Hola !', '¡Hola!').replace('Hola .', 'Hola.').replace('Hola ,', 'Hola,').replace(/ {2,}/g, ' ');
    const out = [fill(m.open), ''];
    for (const u of unpaid) out.push('Remito ' + u.remito.number + ' del ' + ddmm(u.remito.date) + ' · falta ' + C.formatMoney(u.due) + ' · hace ' + X.daysBetween(u.remito.date, today) + (X.daysBetween(u.remito.date, today) === 1 ? ' día' : ' días'));
    out.push('*Total: ' + C.formatMoney(total) + '*');
    if (alias) out.push('Alias: *' + alias + '*');
    out.push('', fill(m.close));
    return out.join('\n');
  }

  function registerNotice(state, { clientId, date, by = '', messageId, amount, at = new Date().toISOString() }) {
    const m = message(messageId);
    if (!m) return { ok: false, error: 'Elegí el mensaje.' };
    if (!(state.clients || []).some(c => c.id === clientId)) return { ok: false, error: 'No encontré esa clienta.' };
    if (!date) return { ok: false, error: 'Falta la fecha.' };
    const n = { id: C.uid('avi'), clientId, date, at, by, messageId: m.id, tone: m.tone, amount: r2(amount || 0) };
    return { ok: true, notice: n, state: { ...state, debtNotices: [...notices(state), n] } };
  }

  // Remitos que se pueden anular por falta de pago: los impagos que no tienen ningún pago.
  function annullable(state, clientId) {
    const u = X.unpaidRemitos(state, clientId);
    return { can: u.filter(x => !x.paid && !x.remito.prepaid).map(x => x.remito), partial: u.filter(x => x.paid || x.remito.prepaid).map(x => x.remito) };
  }
  function annulForNonPayment(state, clientId, { date, today = C.isoDate(new Date()) } = {}) {
    const a = annullable(state, clientId);
    if (!a.can.length) return { ok: false, error: a.partial.length ? 'Sus remitos tienen pagos: no se pueden anular por falta de pago.' : 'No tiene remitos impagos.' };
    let s = state;
    for (const r of a.can) {
      const res = R.annulRemito(s, r.id, { date: date < r.date ? r.date : date, reason: ANNUL_REASON, today });
      if (!res.ok) return res;
      s = res.state;
    }
    return { ok: true, state: s, annulled: a.can, kept: a.partial };
  }

  return { TONES, MESSAGES, FIRM_AFTER, REMIND_DEFAULT, ANNUL_REASON, message, signerName, remindDays, lists, noticeText, registerNotice, annullable, annulForNonPayment };
});
