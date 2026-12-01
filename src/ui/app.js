/* Cadelo — pantallas. Toda la lógica de cálculo vive en CadeloCore (src/logic). */
(function () {
  'use strict';
  const C = window.CadeloCore;
  const K = window.CadeloClients;
  const T = window.CadeloTabular;
  const R = window.CadeloRemitos;
  const X = window.CadeloCaja;
  const STORE_KEY = 'cadelo.state.v1';
  const root = document.getElementById('app');
  try { document.documentElement.lang = 'es-AR'; } catch (e) { /* nada */ }

  /* ---------- Estado y guardado ---------- */
  let state = load();
  let storageOk = true;
  let downloads = null;
  let flash = null; // { kind, text } mensaje de error del paso
  let confirming = null;
  let pendingAcctType = 'banco';

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) { const r = C.parseBackup(raw); if (r.ok) return r.state; }
    } catch (e) { /* sin almacenamiento */ }
    return C.emptyState();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, C.serialize(state)); storageOk = true; }
    catch (e) { storageOk = false; }
  }
  function set(next) { state = next; save(); render(); }
  function apply(result) {
    if (!result.ok) { flash = { kind: 'error', text: result.error }; render(); return false; }
    flash = null; set(result.state); return true;
  }

  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then(d => { downloads = d; render(); }).catch(() => {});
  }

  /* ---------- Ayudas para armar el DOM (sin innerHTML con datos) ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  const t = key => C.term(key, state.business.language);
  const money = n => state.ui.hideAmounts ? h('span', { class: 'amount hidden-amount', 'aria-label': 'Monto oculto' }, '$ •••••') : h('span', { class: 'amount' }, C.formatMoney(n));

  function toast(text) {
    document.querySelectorAll('.toast').forEach(x => x.remove());
    const el = h('div', { class: 'toast', role: 'status' }, text);
    document.body.append(el);
    setTimeout(() => el.remove(), 2600);
  }

  function initials(name) {
    const w = C.cleanName(name).split(' ').filter(Boolean);
    return ((w[0] || 'C')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  }
  function logoBox(cls) {
    const b = state.business;
    return h('div', { class: cls }, b.logo ? h('img', { src: b.logo, alt: 'Logo de ' + (b.name || 'tu negocio') }) : initials(b.name || 'Cadelo'));
  }

  /* ---------- Respaldo ---------- */
  async function downloadBackup() {
    if (!downloads) { toast('Esta vista no permite descargar archivos.'); return; }
    try {
      await downloads.save({ filename: C.backupFileName(state), data: C.serialize(state) });
      toast('Respaldo descargado');
    } catch (e) {
      if (e && e.code === 'declined') return;
      toast('No se pudo descargar el respaldo.');
    }
  }
  function restoreInput(onDone) {
    return h('input', {
      type: 'file', accept: '.json,application/json', 'aria-label': 'Elegir archivo de respaldo',
      onchange: async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const r = C.parseBackup(await f.text());
        if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
        flash = null; set(r.state); toast('Respaldo restaurado'); if (onDone) onDone();
      },
    });
  }

  /* ---------- Logo ---------- */
  function pickLogo(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { flash = { kind: 'error', text: 'El logo tiene que ser una imagen (PNG, JPG…).' }; render(); return; }
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => {
      const max = 256, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      set({ ...state, business: { ...state.business, logo: c.toDataURL('image/png') } });
    };
    img.onerror = () => { flash = { kind: 'error', text: 'No pude abrir esa imagen.' }; render(); };
    img.src = url;
  }

  /* ---------- Bloques de configuración (se usan en el asistente y en Configuración) ---------- */
  const blocks = {
    negocio() {
      const b = state.business;
      return h('div', { class: 'stack' },
        h('label', { class: 'field', for: 'biz-name' }, 'Nombre del negocio',
          h('input', { id: 'biz-name', type: 'text', value: b.name, placeholder: 'Por ejemplo: El Baúl', autocomplete: 'organization',
            oninput: e => { state = { ...state, business: { ...state.business, name: e.target.value } }; save(); refreshNav(); const nb = document.getElementById('next'); if (nb) nb.disabled = !C.stepComplete(state, 'negocio'); } })),
        h('div', { class: 'field' }, h('span', null, 'Logo ', h('span', { class: 'hint' }, '(opcional: va en los remitos y en la hoja de ruta)')),
          h('div', { class: 'logo-pick' },
            h('div', { class: 'logo-preview' }, b.logo ? h('img', { src: b.logo, alt: 'Logo cargado' }) : 'Sin logo'),
            h('span', { class: 'btn file-btn' }, b.logo ? 'Cambiar logo' : 'Subir logo', h('input', { id: 'biz-logo', type: 'file', accept: 'image/*', onchange: pickLogo, 'aria-label': 'Subir logo' })),
            b.logo ? h('button', { class: 'ghost', type: 'button', onclick: () => set({ ...state, business: { ...state.business, logo: null } }) }, 'Quitar') : null)));
    },
    fiscal() {
      const cur = state.business.fiscal;
      const info = {
        monotributo: 'No discriminás IVA. Los importes se toman tal cual.',
        responsable_inscripto: 'Se guarda el importe sin IVA y el IVA por separado.',
        sociedad: 'Igual que responsable inscripto: neto e IVA por separado.',
        exento: 'No discriminás IVA.',
      };
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' }, Object.entries(C.FISCAL).map(([k, v]) =>
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === k), onclick: () => set({ ...state, business: { ...state.business, fiscal: k } }) },
            h('strong', null, v.label), h('span', null, info[k])))),
        h('p', { class: 'muted small' }, 'Es informativo y define cómo se trata el IVA. Lo podés cambiar después en Configuración.'));
    },
    lenguaje() {
      const cur = state.business.language;
      const rows = ['receivables', 'cashCount', 'credit', 'ownerDraw'];
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' },
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === 'sencillo'), onclick: () => set({ ...state, business: { ...state.business, language: 'sencillo' } }) },
            h('strong', null, 'Sencillo'), h('span', null, 'Palabras de todos los días, con ayudas cortas.')),
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === 'tecnico'), onclick: () => set({ ...state, business: { ...state.business, language: 'tecnico' } }) },
            h('strong', null, 'Técnico'), h('span', null, 'Términos de administración y contabilidad.'))),
        h('div', { class: 'compare', role: 'table', 'aria-label': 'Ejemplos de lenguaje' },
          h('div', { class: 'h', role: 'columnheader' }, 'Sencillo'), h('div', { class: 'h', role: 'columnheader' }, 'Técnico'),
          rows.map(k => [h('div', { role: 'cell' }, C.TERMS[k].sencillo), h('div', { role: 'cell' }, C.TERMS[k].tecnico)])),
        h('p', { class: 'muted small' }, 'Cambia solo las palabras, nunca los números. Lo podés cambiar cuando quieras.'));
    },
    despacho() {
      const cur = state.business.ships;
      return h('div', { class: 'stack' },
        h('div', { class: 'choice-grid' },
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === true), onclick: () => set({ ...state, business: { ...state.business, ships: true } }) },
            h('strong', null, 'Sí, preparo y entrego pedidos'), h('span', null, 'Moto, correo, retiro en el local. Se activan Depósito y Logística.')),
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(cur === false), onclick: () => set({ ...state, business: { ...state.business, ships: false } }) },
            h('strong', null, 'No, vendo y entrego en el momento'), h('span', null, 'Solo Caja. Depósito y Logística quedan apagados.'))),
        h('p', { class: 'muted small' }, 'Lo podés cambiar después.'));
    },
    cuentas() {
      const typeBtns = Object.entries(C.ACCOUNT_TYPES).filter(([k]) => k !== 'efectivo').map(([k, v]) =>
        h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(pendingAcctType === k), onclick: () => { pendingAcctType = k; render(); } }, v.label));
      const add = () => {
        const inp = document.getElementById('acc-name');
        if (apply(C.addAccount(state, { type: pendingAcctType, name: inp.value }))) { toast('Cuenta agregada'); focusLater('acc-name'); }
      };
      return h('div', { class: 'stack' },
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', null, 'Tipo'), h('th', { class: 'r' }, ''))),
          h('tbody', null, state.accounts.map(a => h('tr', null,
            h('td', null, h('strong', null, a.name)),
            h('td', { class: 'muted' }, C.ACCOUNT_TYPES[a.type] ? C.ACCOUNT_TYPES[a.type].label : a.type),
            h('td', { class: 'r' }, a.fixed ? h('span', { class: 'tag' }, 'Fija') :
              h('button', { type: 'button', class: 'icon danger', 'aria-label': 'Quitar ' + a.name, onclick: () => apply(C.removeAccount(state, a.id)) }, 'Quitar'))))))),
        h('div', { class: 'stack' },
          h('span', { class: 'small', style: 'font-weight:600' }, 'Agregar una cuenta: ¿de qué tipo es?'),
          h('div', { class: 'chips' }, typeBtns),
          h('div', { class: 'inline-add' },
            h('input', { id: 'acc-name', type: 'text', placeholder: C.ACCOUNT_TYPES[pendingAcctType].hint.startsWith('Mercado') ? 'Por ejemplo: Mercado Pago' : 'Por ejemplo: Banco Galicia, Cuenta de Dami…', 'aria-label': 'Nombre de la cuenta',
              onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }),
            h('button', { type: 'button', class: 'primary', onclick: add }, 'Agregar'))),
        h('p', { class: 'muted small' }, 'Ponele el nombre que quieras: el del banco, el de la persona, el que te sirva. Efectivo viene siempre.'));
    },
    saldos() {
      const rows = state.accounts.map(a => h('tr', null,
        h('td', null, h('strong', null, a.name), h('div', { class: 'muted small' }, C.ACCOUNT_TYPES[a.type] ? C.ACCOUNT_TYPES[a.type].label : '')),
        h('td', { class: 'r', style: 'width: 46%' },
          h('input', { id: 'open-' + a.id, class: 'money', type: 'text', inputmode: 'decimal', placeholder: '$ 0', 'aria-label': 'Saldo inicial de ' + a.name,
            value: a.opening == null ? '' : C.formatMoney(a.opening).replace('$ ', ''),
            onchange: e => apply(C.setOpening(state, a.id, e.target.value)) }))));
      return h('div', { class: 'stack' },
        h('label', { class: 'field', for: 'open-date', style: 'max-width:260px' }, 'Fecha de arranque',
          h('input', { id: 'open-date', type: 'date', value: state.openingDate, onchange: e => set({ ...state, openingDate: e.target.value || state.openingDate }) })),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', { class: 'r' }, t('openingBalance')))),
          h('tbody', null, rows),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', { class: 'r' }, h('span', { class: 'amount' }, C.formatMoney(C.totalOpening(state)))))))),
        h('p', { class: 'muted small' }, 'Se carga una sola vez. Después cada mes arranca con lo que quedó del anterior. Podés escribir 150.000, 150000 o 150 mil.'));
    },
    equipo() {
      return h('div', { class: 'stack' },
        listEditor('people', 'Personas que trabajan', 'Por ejemplo: Damián, Lalo', 'Preparan pedidos, controlan, cobran.'),
        listEditor('partners', 'Socios', 'Por ejemplo: Mariano, Carolina', 'Para registrar retiros y aportes de cada socio.'));
    },
    envios() {
      return h('div', { class: 'stack' },
        h('div', { class: 'stack' },
          h('span', { style: 'font-weight:600' }, 'Medios de envío que usás'),
          h('div', { class: 'chips' }, C.SUGGESTED_SHIPPING.map(name => {
            const on = state.shipping.some(x => C.normalizeText(x.name) === C.normalizeText(name));
            return h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(on), onclick: () => set({ ...state, shipping: C.toggleInList(state.shipping, name) }) }, name);
          })),
          listEditor('shipping', null, 'Otro medio: Uber Flash, cadete…', null, true)),
        listEditor('pickupPoints', 'Puntos de retiro', 'Por ejemplo: Local Caballito, Flores', 'Lugares donde las clientas pueden retirar.'));
    },
    proveedores() {
      return listEditor('suppliers', 'Proveedores y marcas de mercadería', 'Por ejemplo: Indu, Billú, Skin', 'Sirve para ver en qué se va la plata de las compras.');
    },
    remitos() {
      const n = state.remitoNumbering;
      return h('div', { class: 'stack' },
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'rem-prefix' }, 'Punto de venta', h('span', { class: 'hint' }, 'Hasta 5 números'),
            h('input', { id: 'rem-prefix', type: 'text', inputmode: 'numeric', value: n.prefix, onchange: e => apply(C.setNumbering(state, { prefix: e.target.value })) })),
          h('label', { class: 'field', for: 'rem-next' }, 'Próximo número', h('span', { class: 'hint' }, 'Si venías numerando en otro sistema, seguí desde ahí'),
            h('input', { id: 'rem-next', type: 'text', inputmode: 'numeric', value: String(n.next), onchange: e => apply(C.setNumbering(state, { next: e.target.value })) }))),
        h('div', { class: 'msg info' }, 'Tu próximo remito va a salir con el número ', h('strong', { class: 'num' }, C.formatRemitoNumber(n.prefix, n.next)), '. Los números siguen solos, uno tras otro.'));
    },
    alertas() {
      const rows = [
        ['overdueDays', 'Avisarme cuando una clienta está ' + t('overdue').toLowerCase() + ' después de', [7, 15, 30]],
        ['storedOrderDays', 'Pedidos guardados sin retirar: avisarme a los', [15, 30, 45]],
        ['exchangeDays', 'Cambios pendientes de resolver: avisarme a los', [3, 7, 15]],
      ];
      return h('div', { class: 'stack' }, rows.map(([key, label, presets]) =>
        h('div', { class: 'stack', style: 'gap:6px' },
          h('span', { style: 'font-weight:600' }, label),
          h('div', { class: 'row' },
            presets.map(d => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(state.alerts[key] === d), onclick: () => apply(C.setAlert(state, key, d)) }, d + ' días')),
            h('label', { class: 'row small muted', style: 'gap:6px' }, 'Otro:',
              h('input', { type: 'text', inputmode: 'numeric', style: 'width:80px', value: presets.includes(state.alerts[key]) ? '' : String(state.alerts[key]), 'aria-label': 'Otra cantidad de días',
                onchange: e => { if (e.target.value) apply(C.setAlert(state, key, e.target.value)); } }))))),
        h('p', { class: 'muted small' }, 'En la versión en línea estos avisos llegan al celular de quien elijas.'));
    },
  };

  function listEditor(key, title, placeholder, hint, compact) {
    const id = 'add-' + key;
    const add = () => {
      const inp = document.getElementById(id);
      const r = C.addToList(state[key], inp.value);
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; set({ ...state, [key]: r.list }); focusLater(id);
    };
    const custom = compact ? state[key].filter(x => !C.SUGGESTED_SHIPPING.some(s => C.normalizeText(s) === C.normalizeText(x.name))) : state[key];
    return h('div', { class: 'stack' },
      title ? h('span', { style: 'font-weight:600' }, title, hint ? h('span', { class: 'muted small', style: 'font-weight:450' }, ' · ' + hint) : null) : null,
      custom.length ? h('div', { class: 'chips' }, custom.map(x => h('span', { class: 'chip' }, x.name,
        h('button', { type: 'button', 'aria-label': 'Quitar ' + x.name, onclick: () => set({ ...state, [key]: C.removeFromList(state[key], x.id) }) }, '×')))) : null,
      h('div', { class: 'inline-add' },
        h('input', { id, type: 'text', placeholder, 'aria-label': title || placeholder, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }),
        h('button', { type: 'button', onclick: add }, 'Agregar')));
  }

  function focusLater(id) { setTimeout(() => { const el = document.getElementById(id); if (el) el.focus(); }, 0); }

  const LEADS = {
    negocio: 'Empecemos por lo básico. Con el nombre alcanza; el logo lo podés subir ahora o después.',
    fiscal: '¿Cómo está inscripto tu negocio en ARCA? Define si se separa el IVA.',
    lenguaje: '¿Cómo preferís que te hable Cadelo?',
    despacho: '¿Preparás pedidos para entregar después, o vendés y entregás en el momento?',
    cuentas: 'Cargá todas las cuentas donde entra o sale plata. Efectivo ya está.',
    saldos: '¿Con cuánta plata arranca cada cuenta hoy? Si no lo sabés ahora, lo completás después.',
    equipo: '¿Quiénes trabajan con vos? Sirve para saber quién preparó, controló o cobró.',
    envios: '¿Cómo entregás y dónde pueden retirar?',
    proveedores: '¿A quién le comprás mercadería?',
    remitos: 'Cadelo genera tus remitos con número automático y correlativo.',
    alertas: '¿Cuándo querés que te avisemos? Cada negocio pone sus tiempos.',
  };

  /* ---------- Pantallas ---------- */
  function viewWelcome() {
    return h('div', { class: 'welcome' }, h('div', { class: 'welcome-box' },
      h('div', { class: 'welcome-logo', 'aria-label': 'Cadelo' }, 'Ca', h('span', null, 'de'), 'lo'),
      h('div', { class: 'spell' }, h('span', null, h('b', null, 'Ca'), 'ja'), h('span', null, h('b', null, 'De'), 'pósito'), h('span', null, h('b', null, 'Lo'), 'gística')),
      h('h1', null, 'Tu negocio ordenado, de la venta a la entrega.'),
      h('p', { class: 'muted' }, 'Vamos a configurar tu negocio en unos minutos, con preguntas cortas. Lo obligatorio son 5 pasos; el resto lo podés completar después.'),
      flash ? h('div', { class: 'msg ' + flash.kind }, flash.text) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', id: 'start', onclick: () => set({ ...state, setupStep: 1 }) }, 'Empezar'),
        h('span', { class: 'btn file-btn' }, 'Restaurar un respaldo', restoreInput())),
      h('p', { class: 'muted small' }, 'Versión demo. Tus datos se guardan solo en este navegador: no viajan a ningún servidor. Descargá un respaldo de vez en cuando.')));
  }

  function viewSetup() {
    const steps = C.stepsFor(state);
    let idx = Math.min(Math.max(state.setupStep - 1, 0), steps.length - 1);
    const step = steps[idx];
    const done = C.stepComplete(state, step.id);
    const go = i => { flash = null; set({ ...state, setupStep: i + 1 }); scrollTop(); };
    const isLast = idx === steps.length - 1;
    const finish = () => {
      const r = C.finishSetup(state);
      if (!r.ok) {
        const missing = steps.filter(s => s.required && !C.stepComplete(state, s.id));
        flash = { kind: 'error', text: 'Falta completar: ' + missing.map(s => s.title).join(', ') + '.' };
        render(); return;
      }
      flash = null; set({ ...r.state }); location.hash = '#inicio'; toast('¡Listo! Tu negocio está configurado');
    };
    const pct = Math.round(((idx + 1) / steps.length) * 100);
    return h('div', { class: 'setup' },
      h('aside', { class: 'setup-side' },
        h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, 'C'), h('div', null, h('div', { class: 'brand-name' }, 'Cadelo'), h('div', { class: 'brand-sub' }, 'Configuración inicial'))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { class: 'small muted' }, 'Paso ' + (idx + 1) + ' de ' + steps.length), h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { style: 'width:' + pct + '%' }))),
        h('ol', { class: 'steps' }, steps.map((s, i) => h('li', { class: (i === idx ? 'current ' : '') + (i !== idx && C.stepComplete(state, s.id) && (s.required || i < idx) ? 'done' : '') },
          h('button', { type: 'button', onclick: () => go(i), 'aria-label': 'Ir a ' + s.title },
            h('span', { class: 'dot' }, i !== idx && C.stepComplete(state, s.id) && (s.required || i < idx) ? '✓' : String(i + 1)), h('span', null, s.title), s.required ? null : h('span', { class: 'opt' }, 'opcional')))))),
      h('main', { class: 'setup-main' }, h('div', { class: 'setup-card' },
        h('div', { class: 'stack', style: 'gap:8px' },
          h('span', { class: 'small', style: 'color:var(--accent);font-weight:700;letter-spacing:.05em;text-transform:uppercase' }, step.required ? 'Paso ' + (idx + 1) : 'Paso ' + (idx + 1) + ' · opcional'),
          h('h1', null, step.title), h('p', { class: 'lead' }, LEADS[step.id])),
        flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
        blocks[step.id](),
        h('div', { class: 'setup-foot' },
          h('div', { class: 'row' }, idx > 0 ? h('button', { type: 'button', onclick: () => go(idx - 1) }, '← Atrás') : h('button', { type: 'button', onclick: () => set({ ...state, setupStep: 0 }) }, '← Inicio')),
          h('div', { class: 'row' },
            !step.required && !isLast ? h('button', { type: 'button', class: 'ghost', onclick: () => go(idx + 1) }, 'Lo hago después') : null,
            isLast ? h('button', { type: 'button', class: 'primary', id: 'finish', onclick: finish }, 'Terminar configuración')
              : h('button', { type: 'button', class: 'primary', id: 'next', disabled: step.required && !done, onclick: () => go(idx + 1) }, 'Siguiente →'))),
        idx >= 4 && C.canFinishSetup(state) && !isLast ? h('p', { class: 'small muted' }, 'Ya completaste lo obligatorio. ', h('button', { type: 'button', class: 'ghost', style: 'min-height:auto;padding:0 4px', onclick: finish }, 'Terminar ahora'), ' y seguir después desde Configuración.') : null)));
  }

  function scrollTop() { try { window.scrollTo({ top: 0 }); } catch (e) { /* nada */ } }

  const MODULES = [
    { id: 'inicio', label: 'Inicio' },
    { id: 'tablero', label: 'Tablero' },
    { id: 'clientas', label: 'Clientas' },
    { id: 'remitos', label: 'Remitos' },
    { id: 'caja', label: 'Caja' },
    { id: 'deposito', label: 'Depósito', stage: 5, ships: true },
    { id: 'logistica', label: 'Logística', stage: 5, ships: true },
    { id: 'configuracion', label: 'Configuración' },
  ];
  const SOON = {
    clientas: ['Importar clientas desde cualquier Excel', 'Detectar clientas repetidas y unirlas', 'Ficha con dirección, teléfono y horarios', 'Buscador automático: escribís unas letras y aparece'],
    remitos: ['Importar remitos desde cualquier Excel, sin duplicar', 'Aviso si falta un número', 'Generar remitos propios con tu logo, numeración automática', 'Anular un remito y que impacte en todo'],
    caja: ['Cobros: un pago para varios remitos, señas, separar el envío', 'Compras, pagos, retiros de socios, pasar plata entre cuentas', t('cashCount') + ' y cierre de semana', t('receivables') + ' por clienta y antigüedad'],
    deposito: ['Armar envíos con pasos de control', 'Bloqueo si no está pago o no coinciden las unidades', 'Pedidos pendientes con aviso de días'],
    logistica: ['Hoja de ruta para mandar por WhatsApp', 'Mensajeros con tarifario por zona', 'Liquidación de la moto, que pasa sola a Caja'],
  };

  function currentRoute() {
    const r = (location.hash || '#inicio').slice(1);
    const m = MODULES.find(x => x.id === r);
    if (!m || (m.ships && state.business.ships === false)) return 'inicio';
    return r;
  }

  function viewShell() {
    const route = currentRoute();
    const nav = MODULES.filter(m => !(m.ships && state.business.ships === false)).map(m =>
      h('a', { href: '#' + m.id, 'aria-current': route === m.id ? 'page' : null, class: m.stage ? 'soon' : null, onclick: () => resetModule(m.id) },
        h('span', null, m.label), m.stage ? h('span', { class: 'tag' }, 'Etapa ' + m.stage) : null));
    const views = { inicio: viewHome, tablero: viewBoard, configuracion: viewConfig, clientas: viewClients, remitos: viewRemitos, caja: viewCaja };
    const body = views[route] ? views[route]() : viewSoon(MODULES.find(m => m.id === route));
    return h('div', { class: 'shell' },
      h('aside', { class: 'side' },
        h('div', { class: 'brand' }, logoBox('brand-mark'), h('div', { style: 'min-width:0' }, h('div', { class: 'brand-name', id: 'nav-name' }, state.business.name || 'Tu negocio'), h('div', { class: 'brand-sub' }, 'Cadelo · demo'))),
        h('nav', { class: 'nav', 'aria-label': 'Secciones' }, nav),
        h('div', { class: 'side-foot' },
          !storageOk ? h('div', { class: 'msg warn' }, 'Este navegador no deja guardar. Descargá un respaldo.') : null,
          h('span', null, 'Datos guardados en este navegador.'),
          downloads ? h('button', { type: 'button', class: 'icon', onclick: downloadBackup }, 'Descargar respaldo') : null)),
      h('main', { class: 'main' }, body));
  }

  // Al entrar a una sección desde el menú, vuelve a su pantalla principal.
  function resetModule(id) {
    if (id === 'clientas') clientUI = { mode: 'list' };
    if (id === 'remitos') remitoUI = { mode: 'list' };
    if (id === 'caja') cajaUI = { tab: 'resumen' };
    flash = null; confirming = null;
    if (currentRoute() === id) render();
  }

  function refreshNav() { const el = document.getElementById('nav-name'); if (el) el.textContent = state.business.name || 'Tu negocio'; }

  function greeting() {
    const hr = new Date().getHours();
    return hr < 6 ? 'Buenas noches' : hr < 13 ? 'Buen día' : hr < 20 ? 'Buenas tardes' : 'Buenas noches';
  }
  function longDate() {
    try { return new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return C.isoDate(new Date()); }
  }

  function viewHome() {
    const b = state.business;
    const actions = [
      ['Buscar una clienta', state.clients.length + ' clientas cargadas', () => { clientUI = { mode: 'list' }; focusPickerSoon = true; location.hash = '#clientas'; }],
      ['Generar remito', 'Con tu logo y número automático', () => { draft = newDraft(); remitoUI = { mode: 'nuevo' }; location.hash = '#remitos'; render(); focusLater('rem-client'); }],
      ['Cargar un cobro', 'Reparte solo entre sus remitos', () => { cobroForm = newCobro(); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-client'); }],
      ['Cargar un gasto', 'Compras, pagos, retiros', () => { movForm = newMov(); cajaUI = { tab: 'movimiento' }; location.hash = '#caja'; render(); }],
      b.ships !== false ? ['Armar envíos del día', 'Llega en la etapa 5'] : null,
    ];
    return h('div', { class: 'page' },
      h('div', { class: 'hello' }, logoBox('logo'),
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'muted', style: 'text-transform:capitalize' }, longDate()), h('h1', null, greeting() + ', ' + (b.name || 'bienvenido') + '.'))),
      h('p', { class: 'muted', style: 'max-width:60ch' }, 'Esta es la pantalla de bienvenida: no muestra números, por si alguien está mirando. Los números están en el Tablero.'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#tablero', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Ver tablero →')),
      h('section', { class: 'stack' }, h('h2', null, 'Accesos rápidos'),
        h('div', { class: 'quick' }, actions.filter(Boolean).map(([a, s, fn]) => h('button', { type: 'button', disabled: !fn, onclick: fn || null }, a, h('span', null, s))))),
      h('div', { class: 'msg info' }, 'Demo en construcción: ya están la configuración, Clientas, Remitos y Caja. Depósito y Logística llegan en la etapa 5.'));
  }

  function viewBoard() {
    const hidden = state.ui.hideAmounts;
    const td = C.isoDate(new Date());
    const b = X.balances(state);
    const d = X.debtors(state, td);
    const credit = X.creditors(state).reduce((s2, x) => s2 + x.credit, 0);
    const t0 = new Date(td + 'T12:00:00');
    const mFrom = C.isoDate(new Date(t0.getFullYear(), t0.getMonth(), 1, 12));
    const sum = X.periodSummary(state, mFrom, td);
    const gaps = R.missingNumbers(state);
    const late = d.list.filter(x => x.bucket !== 'al dia');
    const dowT = (t0.getDay() + 6) % 7; const lastSun = new Date(t0); lastSun.setDate(t0.getDate() - dowT - 1);
    const alerts = [
      late.length ? ['warn', late.length + (late.length === 1 ? ' clienta debe' : ' clientas deben') + ' hace más de ' + d.overdueDays + ' días.', '#caja', () => { cajaUI = { tab: 'deudores' }; }] : null,
      b.pending ? ['info', 'Hay ' + C.formatMoney(b.pending) + ' cobrados que todavía no se acreditaron.', '#caja', () => { cajaUI = { tab: 'movimientos' }; }] : null,
      gaps.length ? ['warn', 'Faltan números de remito en la secuencia.', '#remitos', () => { remitoUI = { mode: 'list' }; }] : null,
      state.remitos.length && (!state.closedUntil || state.closedUntil < C.isoDate(lastSun)) ? ['info', 'La semana pasada todavía no está cerrada.', '#caja', () => { cajaUI = { tab: 'arqueo' }; }] : null,
      state.accounts.some(a => a.opening == null) ? ['warn', 'Hay cuentas sin saldo inicial.', '#configuracion', null] : null,
    ].filter(Boolean);
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Tablero'), h('h1', null, 'Cómo está el negocio hoy')),
        h('button', { type: 'button', id: 'eye', 'aria-pressed': String(hidden), onclick: () => set({ ...state, ui: { ...state.ui, hideAmounts: !hidden } }) }, hidden ? 'Mostrar montos' : 'Ocultar montos')),
      alerts.length ? h('section', { class: 'stack', style: 'gap:8px' }, alerts.map(([k, txt, href, fn]) => h('a', { class: 'msg ' + k + ' alert-link', href, onclick: () => { if (fn) fn(); } }, txt, h('span', { 'aria-hidden': 'true' }, ' →')))) : h('div', { class: 'msg info' }, 'Sin alertas. Todo en orden.'),
      h('div', { class: 'stats' }, statMoney('Plata en cuentas', b.total), statMoney(t('receivables'), d.total), statMoney(state.business.language === 'tecnico' ? 'Saldos acreedores de clientas' : 'Saldos a favor de clientas', C.round2(credit)), statMoney('Ventas del mes', sum.ventas), statMoney('Cobrado del mes', sum.cobrado), statMoney('Egresos del mes', sum.egresos)),
      h('section', { class: 'card' }, h('h3', null, t('accounts')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', null, 'Tipo'), h('th', { class: 'r' }, 'Saldo'), h('th', { class: 'r' }, 'A acreditar'))),
          h('tbody', null, b.list.map(x => h('tr', null, h('td', null, h('strong', null, x.account.name)), h('td', { class: 'muted small' }, C.ACCOUNT_TYPES[x.account.type].label),
            h('td', { class: 'r' }, money(x.balance)), h('td', { class: 'r' }, x.pending ? money(x.pending) : h('span', { class: 'muted' }, '—'))))),
          h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, ''), h('td', { class: 'r' }, money(b.total)), h('td', { class: 'r' }, b.pending ? money(b.pending) : '')))))),
      h('p', { class: 'muted small' }, 'Saldo inicial cargado el ' + fmtDate(state.openingDate) + '. Desde ahí, todo se calcula solo con cobros, gastos, retiros y pases.'));
  }

  function viewSoon(m) {
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Etapa ' + m.stage), h('h1', null, m.label))),
      h('div', { class: 'soon-box' }, h('h3', null, 'Esta sección llega en la etapa ' + m.stage), h('p', { class: 'muted' }, 'Lo que vas a poder hacer:'), h('ul', null, (SOON[m.id] || []).map(x => h('li', null, x)))));
  }

  function viewConfig() {
    const sections = C.stepsFor(state).map(s => h('section', { class: 'card', id: 'cfg-' + s.id }, h('h2', null, s.title), h('p', { class: 'muted small' }, LEADS[s.id]), blocks[s.id]()));
    const pol = (state.policy && state.policy.refunds) || 'saldo';
    sections.push(h('section', { class: 'card', id: 'cfg-devoluciones' }, h('h2', null, 'Devoluciones'), h('p', { class: 'muted small' }, 'Cuando una clienta devuelve mercadería, ¿qué hace tu negocio?'),
      h('div', { class: 'choice-grid' }, [['saldo', 'Queda saldo a favor', 'No se devuelve plata: se usa en la próxima compra.'], ['dinero', 'Se devuelve la plata', 'Sale de la cuenta que elijas.'], ['ambas', 'Depende del caso', 'Se elige en cada devolución.']].map(([k, l, d]) =>
        h('button', { type: 'button', class: 'choice', 'aria-pressed': String(pol === k), onclick: () => set({ ...state, policy: { ...state.policy, refunds: k } }) }, h('strong', null, l), h('span', null, d))))));
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Configuración'), h('h1', null, 'Tu negocio'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      sections,
      h('section', { class: 'card', id: 'cfg-respaldo' }, h('h2', null, 'Respaldo'),
        h('p', { class: 'muted small' }, 'Tus datos están guardados solo en este navegador. Si se borra el historial o cambiás de compu, se pierden: descargá un respaldo cada tanto.'),
        h('div', { class: 'row' },
          downloads ? h('button', { type: 'button', class: 'primary', onclick: downloadBackup }, 'Descargar respaldo') : h('span', { class: 'muted small' }, 'La descarga no está disponible en esta vista.'),
          h('span', { class: 'btn file-btn' }, 'Restaurar respaldo', restoreInput()))),
      h('section', { class: 'card', id: 'cfg-borrar' }, h('h2', null, 'Empezar de cero'),
        confirming === 'wipe'
          ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar todos los datos de este navegador?'), h('span', { class: 'small' }, 'No se puede deshacer. Si querés conservarlos, descargá un respaldo antes.'),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; set(C.emptyState()); location.hash = '#inicio'; } }, 'Sí, borrar todo'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'wipe'; render(); } }, 'Borrar todos los datos'))));
  }

  /* ---------- Clientas ---------- */
  let clientUI = { mode: 'list' }; // list | ficha | nueva | importar | repetidas
  let focusPickerSoon = false;
  let listLimit = 60;

  // Buscador reutilizable: escribís unas letras y aparecen las clientas. Maneja su propio DOM
  // para no perder lo que se está escribiendo.
  function clientPicker({ id, placeholder, onPick, allowCreate = true, autofocus = false }) {
    const wrap = h('div', { class: 'picker' });
    const input = h('input', { id, type: 'search', autocomplete: 'off', placeholder: placeholder || 'Buscar clienta: nombre, código o teléfono', 'aria-label': 'Buscar clienta', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id + '-list' });
    const list = h('ul', { class: 'picker-list', id: id + '-list', role: 'listbox', hidden: true });
    const note = h('div', { class: 'picker-note', hidden: true });
    let items = []; let hi = 0;
    function statusOf(c) { return c.codes.length ? 'Cód. ' + c.codes.join(' · ') : (c.locality || c.phone || ''); }
    function paint() {
      const q = input.value;
      const res = K.search(state.clients, q, { recent: state.recentClients || [] });
      items = res.map(c => ({ kind: 'client', c }));
      const name = C.cleanName(q);
      if (allowCreate && name && !res.some(c => C.normalizeText(c.name) === C.normalizeText(name))) items.push({ kind: 'create', name });
      hi = Math.min(hi, Math.max(items.length - 1, 0));
      list.replaceChildren(...[
        !q && items.length ? h('li', { class: 'picker-head', role: 'presentation' }, 'Usadas hace poco') : null,
        items.map((it, i) => h('li', { role: 'option', 'aria-selected': String(i === hi), class: 'picker-item' + (it.kind === 'create' ? ' create' : ''),
          onmousedown: e => { e.preventDefault(); choose(i); }, onmousemove: () => { if (hi !== i) { hi = i; paint(); } } },
          it.kind === 'client' ? [h('span', { class: 'pi-name' }, it.c.name), h('span', { class: 'pi-meta' }, statusOf(it.c))] : [h('span', { class: 'pi-name' }, '＋ Crear «' + it.name + '» como clienta nueva')])),
        q && !items.length ? h('li', { class: 'picker-empty', role: 'presentation' }, 'No hay clientas con ese nombre.') : null].flat(Infinity).filter(Boolean));
      const open = items.length > 0 || !!q;
      list.hidden = !open; input.setAttribute('aria-expanded', String(open));
    }
    function choose(i) {
      const it = items[i]; if (!it) return;
      if (it.kind === 'client') { close(); input.value = ''; onPick(it.c); return; }
      const r = K.addClient(state, { name: it.name });
      if (r.ok) { close(); input.value = ''; state = K.touchRecent(r.state, r.client.id); save(); toast('Clienta creada'); onPick(r.client, true); return; }
      if (r.needsConfirm) {
        note.hidden = false; list.hidden = true;
        note.replaceChildren(h('strong', null, '¿No será alguna de estas?'),
          h('div', { class: 'chips' }, r.similar.slice(0, 4).map(sm => h('button', { type: 'button', class: 'chip toggle', onclick: () => { note.hidden = true; input.value = ''; onPick(sm.client); } }, 'Sí, es ' + sm.client.name))),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => {
            const r2 = K.addClient(state, { name: it.name }, { force: true });
            if (r2.ok) { note.hidden = true; input.value = ''; state = K.touchRecent(r2.state, r2.client.id); save(); toast('Clienta creada'); onPick(r2.client, true); }
          } }, 'No, crear «' + it.name + '»'), h('button', { type: 'button', class: 'ghost', onclick: () => { note.hidden = true; input.focus(); } }, 'Cancelar')));
        return;
      }
      flash = { kind: 'error', text: r.error }; render();
    }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    input.addEventListener('input', () => { hi = 0; note.hidden = true; paint(); });
    input.addEventListener('focus', paint);
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) paint(); hi = Math.min(hi + 1, items.length - 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(hi - 1, 0); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(hi); }
      else if (e.key === 'Escape') { close(); }
    });
    wrap.append(input, list, note);
    if (autofocus) setTimeout(() => input.focus(), 0);
    return wrap;
  }

  function openClient(c) { state = K.touchRecent(state, c.id); save(); clientUI = { mode: 'ficha', id: c.id }; flash = null; render(); scrollTop(); }

  function viewClients() {
    const m = clientUI.mode;
    if (m === 'ficha') return viewClientCard();
    if (m === 'importar') return viewClientImport();
    if (m === 'repetidas') return viewDuplicates();
    const dups = K.findDuplicates(state.clients, state.notDuplicates);
    const sorted = state.clients.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Clientas'), h('h1', null, state.clients.length ? state.clients.length + ' clientas' : 'Tus clientas')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'btn-import', onclick: () => { clientUI = { mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', class: 'primary', id: 'btn-new', onclick: () => { focusLater('client-search'); toast('Escribí el nombre y elegí «Crear»'); } }, 'Nueva clienta'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('div', { class: 'card' },
        h('label', { class: 'field', for: 'client-search' }, 'Buscar o crear', h('span', { class: 'hint' }, 'Escribí unas letras del nombre, en cualquier orden. También busca por código o teléfono.')),
        clientPicker({ id: 'client-search', onPick: (c, created) => created ? openClient(c) : openClient(c) })),
      dups.length ? h('div', { class: 'msg warn row between' }, h('span', null, h('strong', null, dups.length + (dups.length === 1 ? ' posible repetida' : ' posibles repetidas')), ' · Clientas que parecen ser la misma persona.'),
        h('button', { type: 'button', id: 'btn-dups', onclick: () => { clientUI = { mode: 'repetidas', i: 0 }; render(); } }, 'Revisar')) : null,
      state.clients.length === 0
        ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no tenés clientas'),
            h('p', null, 'Importalas desde un Excel de tu sistema, o creá la primera escribiendo su nombre en el buscador. También se van a crear solas cuando generes remitos.'))
        : h('div', { class: 'card', style: 'padding:8px 12px' }, h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
            h('thead', null, h('tr', null, h('th', null, 'Nombre'), h('th', null, 'Código'), h('th', null, 'Teléfono'), h('th', null, 'Zona'))),
            h('tbody', null, sorted.slice(0, listLimit).map(c => h('tr', { tabindex: '0', onclick: () => openClient(c), onkeydown: e => { if (e.key === 'Enter') openClient(c); } },
              h('td', null, h('strong', null, c.name)), h('td', { class: 'num small muted' }, c.codes.join(' · ') || '—'), h('td', { class: 'small' }, c.phone || h('span', { class: 'muted' }, '—')), h('td', { class: 'small' }, c.locality || h('span', { class: 'muted' }, '—'))))))),
          sorted.length > listLimit ? h('div', { class: 'row', style: 'padding:8px' }, h('button', { type: 'button', class: 'ghost', onclick: () => { listLimit += 100; render(); } }, 'Mostrar más (' + (sorted.length - listLimit) + ' restantes)')) : null));
  }

  function viewClientCard() {
    const c = state.clients.find(x => x.id === clientUI.id);
    if (!c) { clientUI = { mode: 'list' }; return viewClients(); }
    const field = (f, label, hint, attrs) => h('label', { class: 'field', for: 'cli-' + f }, label, hint ? h('span', { class: 'hint' }, hint) : null,
      h('input', { id: 'cli-' + f, type: 'text', value: c[f] || '', ...(attrs || {}), onchange: e => { if (apply(K.updateClient(state, c.id, { [f]: e.target.value }))) toast('Guardado'); } }));
    const addCode = () => {
      const inp = document.getElementById('cli-newcode'); const v = inp.value.trim(); if (!v) return;
      if (apply(K.updateClient(state, c.id, { codes: [...c.codes, v] }))) focusLater('cli-newcode');
    };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; flash = null; confirming = null; render(); } }, '← Volver a clientas')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Ficha de la clienta'), h('h1', null, c.name))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card' }, h('h3', null, 'Datos'),
        h('div', { class: 'grid2' }, field('name', 'Nombre'), field('phone', 'Teléfono', 'Para WhatsApp', { inputmode: 'tel' }), field('email', 'Email', null, { inputmode: 'email' }))),
      h('section', { class: 'card' }, h('h3', null, 'Entrega'),
        h('div', { class: 'grid2' }, field('address', 'Dirección', 'Calle, número, piso'), field('locality', 'Localidad o zona', 'Sirve para la tarifa del mensajero')),
        field('schedule', 'Horarios e indicaciones', 'Por ejemplo: de 14 a 18, tocar timbre B')),
      h('section', { class: 'card' }, h('h3', null, 'Códigos de cliente'),
        h('p', { class: 'muted small' }, 'El número con que figura en tu sistema de remitos. Si la unís con una repetida, quedan los dos.'),
        c.codes.length ? h('div', { class: 'chips' }, c.codes.map(k => h('span', { class: 'chip num' }, k,
          h('button', { type: 'button', 'aria-label': 'Quitar código ' + k, onclick: () => apply(K.updateClient(state, c.id, { codes: c.codes.filter(x => x !== k) })) }, '×')))) : h('p', { class: 'muted small' }, 'Sin código.'),
        h('div', { class: 'inline-add' }, h('input', { id: 'cli-newcode', type: 'text', placeholder: 'Agregar código', 'aria-label': 'Agregar código', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addCode(); } } }), h('button', { type: 'button', onclick: addCode }, 'Agregar'))),
      h('section', { class: 'card' }, h('h3', null, 'Notas'), field('notes', 'Notas internas', 'Solo las ven ustedes')),
      clientAccountCard(c),
      clientPurchases(c),
      h('section', { class: 'card' },
        confirming === 'del-' + c.id
          ? h('div', { class: 'confirm' }, h('strong', null, '¿Borrar a ' + c.name + '?'), h('span', { class: 'small' }, 'No se puede deshacer.'),
              h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; if (R.clientRemitos(state, c.id).length) { flash = { kind: 'error', text: 'No se puede borrar: tiene remitos. Si está repetida, unila con la otra desde «Posibles repetidas».' }; render(); return; } if (apply(K.removeClient(state, c.id))) { clientUI = { mode: 'list' }; render(); toast('Clienta borrada'); } } }, 'Sí, borrar'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
          : h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'del-' + c.id; render(); } }, 'Borrar clienta'))));
  }

  /* ----- Importar desde Excel ----- */
  async function readSheet(file) {
    if (!window.XLSX) throw new Error('No se pudo cargar el lector de Excel. Revisá la conexión y recargá la página.');
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: 'array', cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
  }

  function viewClientImport() {
    const u = clientUI;
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a clientas'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Importar clientas'), h('h1', null, 'Desde un Excel')));
    const err = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    if (u.step === 'archivo') {
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' },
          h('p', null, 'Subí la planilla de clientes tal cual la baja tu sistema: .xls, .xlsx o .csv. No hace falta acomodarla: Cadelo encuentra los títulos y saltea encabezados, filas vacías y totales.'),
          h('div', { class: 'row' }, h('span', { class: 'btn file-btn primary', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Elegir archivo',
            h('input', { id: 'import-file', type: 'file', accept: '.xls,.xlsx,.csv,.ods', 'aria-label': 'Elegir archivo de clientas', onchange: async e => {
              const f = e.target.files && e.target.files[0]; if (!f) return;
              try {
                const rows = await readSheet(f);
                const det = K.detectClientColumns(rows);
                if (!det.ok) { flash = { kind: 'error', text: det.error }; render(); return; }
                flash = null; clientUI = { mode: 'importar', step: 'columnas', file: f.name, rows, headerRow: det.headerRow, columns: { ...det.columns }, headers: det.headers }; render();
              } catch (ex) { flash = { kind: 'error', text: ex.message || 'No pude leer el archivo.' }; render(); }
            } }))),
          h('p', { class: 'muted small' }, 'El archivo se lee en tu navegador y no se sube a ningún lado.')));
    }
    if (u.step === 'columnas') {
      const plan = K.planClientImport(state, u.rows, u.headerRow, u.columns);
      const fieldRow = (f, spec) => h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, spec.label, spec.required ? ' *' : h('span', { class: 'muted small', style: 'font-weight:450' }, ' (opcional)')),
        h('div', { class: 'chips' },
          u.headers.map(hd => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] === hd.index), onclick: () => {
            const cols = { ...u.columns };
            for (const k of Object.keys(cols)) if (cols[k] === hd.index) delete cols[k];
            cols[f] = hd.index; clientUI = { ...u, columns: cols }; render();
          } }, hd.label)),
          spec.required ? null : h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] == null), onclick: () => { const cols = { ...u.columns }; delete cols[f]; clientUI = { ...u, columns: cols }; render(); } }, 'No tiene')));
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' }, h('h3', null, '¿Qué hay en cada columna?'),
          h('p', { class: 'muted small' }, 'Archivo: ' + u.file + '. Ya marqué lo que reconocí; corregilo si algo no está bien.'),
          Object.entries(K.IMPORT_FIELDS).map(([f, spec]) => fieldRow(f, spec))),
        plan.ok ? h('section', { class: 'card' }, h('h3', null, 'Así van a quedar'),
          h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Nombre'), h('th', null, 'Código'), h('th', null, 'Teléfono'), h('th', null, 'Email'))),
            h('tbody', null, plan.items.slice(0, 6).map(it => h('tr', null, h('td', null, it.name), h('td', { class: 'num small' }, it.code || '—'), h('td', { class: 'small' }, it.phone || '—'), h('td', { class: 'small' }, it.email || '—')))))),
          h('div', { class: 'msg info' }, h('strong', null, plan.summary.total + ' clientas encontradas. '),
            plan.summary.added + ' nuevas', plan.summary.updated ? ' · ' + plan.summary.updated + ' ya estaban y se completan sus datos' : '', plan.summary.same ? ' · ' + plan.summary.same + ' ya estaban iguales' : '', plan.summary.ignored ? ' · ' + plan.summary.ignored + ' filas sin nombre se ignoran' : '', '.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'do-import', disabled: !plan.summary.added && !plan.summary.updated, onclick: () => {
            const r = K.applyClientImport(state, plan); set(r.state);
            const d = K.findDuplicates(state.clients, state.notDuplicates).length;
            clientUI = { mode: 'importar', step: 'listo', summary: plan.summary, dups: d }; render(); scrollTop();
          } }, 'Importar ' + (plan.summary.added + plan.summary.updated) + ' clientas'))) : h('div', { class: 'msg error' }, plan.error));
    }
    // listo
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, h('h3', null, '¡Importación lista!'),
        h('p', null, u.summary.added + ' clientas nuevas' + (u.summary.updated ? ', ' + u.summary.updated + ' actualizadas' : '') + '.'),
        u.dups ? h('div', { class: 'msg warn' }, 'Encontramos ' + u.dups + ' posibles repetidas: clientas que parecen ser la misma persona cargada dos veces.') : null,
        h('div', { class: 'row' },
          u.dups ? h('button', { type: 'button', class: 'primary', id: 'go-dups', onclick: () => { clientUI = { mode: 'repetidas', i: 0 }; render(); } }, 'Revisar repetidas') : null,
          h('button', { type: 'button', onclick: () => { clientUI = { mode: 'list' }; render(); } }, 'Ver clientas'))));
  }

  /* ----- Repetidas ----- */
  function viewDuplicates() {
    const dups = K.findDuplicates(state.clients, state.notDuplicates);
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { clientUI = { mode: 'list' }; render(); } }, '← Volver a clientas'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Posibles repetidas'), h('h1', null, '¿Son la misma clienta?')));
    if (!dups.length) return h('div', { class: 'page' }, back, head, h('div', { class: 'empty' }, h('h3', null, 'No quedan repetidas para revisar'), h('p', null, 'Todas tus clientas son distintas. Si aparece alguna nueva, te avisamos acá.')));
    const i = Math.min(clientUI.i || 0, dups.length - 1);
    const d = dups[i];
    const card = c => h('div', { class: 'card dup-card' },
      h('strong', { style: 'font-size:1.05rem' }, c.name),
      h('dl', { class: 'kv' },
        h('dt', null, 'Código'), h('dd', { class: 'num' }, c.codes.join(' · ') || '—'),
        h('dt', null, 'Teléfono'), h('dd', null, c.phone || '—'),
        h('dt', null, 'Email'), h('dd', null, c.email || '—'),
        h('dt', null, 'Zona'), h('dd', null, c.locality || '—')));
    const merge = (keep, drop) => { const res = K.mergeClients(state, keep.id, drop.id); if (res.ok) res.state = R.reassignClient(res.state, drop.id, keep.id); if (apply(res)) toast('Unidas: quedó «' + keep.name + '» con los dos códigos'); };
    return h('div', { class: 'page' }, back, head,
      h('div', { class: 'row between' }, h('span', { class: 'muted' }, (i + 1) + ' de ' + dups.length), h('span', { class: 'tag' }, d.reason)),
      h('div', { class: 'grid2' }, card(d.a), card(d.b)),
      h('section', { class: 'card' },
        h('h3', null, d.a.name === d.b.name ? 'Sí, es la misma' : 'Sí, es la misma. ¿Con qué nombre se queda?'),
        d.a.name === d.b.name
          ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'keep-a', onclick: () => merge(d.a, d.b) }, 'Sí, unirlas'))
          : h('div', { class: 'row' },
              h('button', { type: 'button', class: 'primary', id: 'keep-a', onclick: () => merge(d.a, d.b) }, d.a.name),
              h('button', { type: 'button', class: 'primary', id: 'keep-b', onclick: () => merge(d.b, d.a) }, d.b.name)),
        h('div', { class: 'row', style: 'border-top:1px solid var(--line);padding-top:12px' },
          h('button', { type: 'button', id: 'not-dup', onclick: () => { set(K.markNotDuplicate(state, d.a.id, d.b.id).state); } }, 'No, son distintas'),
          h('button', { type: 'button', class: 'ghost', id: 'skip-dup', onclick: () => { clientUI = { mode: 'repetidas', i: (i + 1) % dups.length }; render(); } }, 'Saltear por ahora'))));
  }

  /* ---------- Remitos ---------- */
  let remitoUI = { mode: 'list' }; // list | nuevo | importar | detalle
  let remFilter = { q: '', status: 'todos' };
  let remLimit = 80;
  let draft = null;

  const clientById = id => state.clients.find(c => c.id === id);
  const clientNameOf = r => { const c = clientById(r.clientId); return c ? c.name : r.clientName; };
  const fmtDate = iso => iso ? iso.split('-').reverse().join('/') : '—';
  const statusPill = r => h('span', { class: 'pill ' + (r.status === 'anulado' ? 'pill-bad' : 'pill-ok') }, r.status === 'anulado' ? 'Anulado' : 'Vigente');

  function newDraft() { return { clientId: null, date: C.isoDate(new Date()), mode: 'rapido', units: '', total: '', lines: [{ desc: '', qty: '', price: '' }], notes: '' }; }

  function viewRemitos() {
    const m = remitoUI.mode;
    if (m === 'nuevo') return viewRemitoNew();
    if (m === 'importar') return viewRemitoImport();
    if (m === 'detalle') return viewRemitoDetail();
    const list = R.filterRemitos(state, remFilter);
    const tot = R.totals(list);
    const gaps = R.missingNumbers(state);
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Remitos'), h('h1', null, state.remitos.length ? state.remitos.length + ' remitos' : 'Tus remitos')),
        h('div', { class: 'row' },
          h('button', { type: 'button', id: 'rem-import', onclick: () => { remitoUI = { mode: 'importar', step: 'archivo' }; flash = null; render(); } }, 'Importar desde Excel'),
          h('button', { type: 'button', class: 'primary', id: 'rem-new', onclick: () => { draft = newDraft(); remitoUI = { mode: 'nuevo' }; flash = null; render(); focusLater('rem-client'); } }, 'Generar remito'))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      gaps.length ? h('div', { class: 'msg warn' }, h('strong', null, 'Faltan números de remito. '),
        gaps.map(g => g.series + ': ' + g.numbers.slice(0, 12).join(', ') + (g.count > 12 ? ' y ' + (g.count - 12) + ' más' : '')).join(' · '),
        '. Puede ser un remito anulado en tu sistema o uno que no se exportó.') : null,
      state.remitos.length === 0
        ? h('div', { class: 'empty' }, h('h3', null, 'Todavía no hay remitos'),
            h('p', null, 'Importalos desde el Excel de tu sistema, o generá el primero con tu logo y numeración automática.'))
        : h('div', { class: 'card', style: 'padding:14px' },
            h('div', { class: 'row', style: 'gap:8px' },
              h('input', { id: 'rem-q', type: 'search', placeholder: 'Buscar por número o clienta', value: remFilter.q, style: 'flex:1 1 220px;width:auto', 'aria-label': 'Buscar remitos',
                oninput: e => { remFilter = { ...remFilter, q: e.target.value }; render(); } }),
              ['todos', 'vigente', 'anulado'].map(st => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(remFilter.status === st), onclick: () => { remFilter = { ...remFilter, status: st }; render(); } }, st === 'todos' ? 'Todos' : st === 'vigente' ? 'Vigentes' : 'Anulados'))),
            h('div', { class: 'row between small muted' }, h('span', null, plural(list.length, 'remito', 'remitos') + ' · ' + plural(tot.units, 'unidad', 'unidades')), h('span', null, 'Total vigente: ', money(tot.total))),
            h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
              h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', null, 'Clienta'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'), h('th', null, 'Estado'))),
              h('tbody', null, list.slice(0, remLimit).map(r => h('tr', { tabindex: '0', onclick: () => openRemito(r.id), onkeydown: e => { if (e.key === 'Enter') openRemito(r.id); } },
                h('td', { class: 'num small' }, fmtDate(r.date)), h('td', { class: 'num small' }, r.number), h('td', null, clientNameOf(r)),
                h('td', { class: 'r num' }, r.units == null ? '—' : String(r.units)), h('td', { class: 'r' }, money(r.total)), h('td', null, statusPill(r))))))),
            list.length > remLimit ? h('button', { type: 'button', class: 'ghost', onclick: () => { remLimit += 200; render(); } }, 'Mostrar más (' + (list.length - remLimit) + ' restantes)') : null));
  }

  function openRemito(id) { remitoUI = { mode: 'detalle', id }; flash = null; confirming = null; render(); scrollTop(); }

  /* ----- Generar remito ----- */
  function viewRemitoNew() {
    const d = draft || (draft = newDraft());
    const cli = d.clientId ? clientById(d.clientId) : null;
    const n = state.remitoNumbering;
    const lt = d.mode === 'detalle' ? R.lineTotals(d.lines.map(l => ({ qty: Number(l.qty) || 0, price: C.parseMoney(l.price) || 0 }))) : null;
    const submit = () => {
      const r = R.createRemito(state, { date: d.date, clientId: d.clientId, units: d.mode === 'rapido' ? (d.units === '' ? null : Number(d.units)) : null, total: d.total, lines: d.mode === 'detalle' ? d.lines : [], notes: d.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; draft = null; state = K.touchRecent(r.state, d.clientId); save();
      remitoUI = { mode: 'detalle', id: r.remito.id, justCreated: true }; render(); scrollTop(); toast('Remito ' + r.remito.number + ' generado');
    };
    const lineRow = (l, i) => h('tr', null,
      h('td', null, h('input', { id: 'ln-desc-' + i, type: 'text', value: l.desc, placeholder: 'Descripción', 'aria-label': 'Descripción línea ' + (i + 1), oninput: e => { l.desc = e.target.value; } })),
      h('td', { style: 'width:90px' }, h('input', { id: 'ln-qty-' + i, type: 'text', inputmode: 'numeric', value: l.qty, placeholder: 'Cant.', class: 'money', 'aria-label': 'Cantidad línea ' + (i + 1), onchange: e => { l.qty = e.target.value; render(); } })),
      h('td', { style: 'width:140px' }, h('input', { id: 'ln-price-' + i, type: 'text', inputmode: 'decimal', value: l.price, placeholder: 'Precio', class: 'money', 'aria-label': 'Precio línea ' + (i + 1), onchange: e => { l.price = e.target.value; render(); } })),
      h('td', { class: 'r', style: 'width:44px' }, d.lines.length > 1 ? h('button', { type: 'button', class: 'icon', 'aria-label': 'Quitar línea', onclick: () => { d.lines.splice(i, 1); render(); } }, '×') : null));
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { remitoUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a remitos')),
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Generar remito'), h('h1', { class: 'num' }, C.formatRemitoNumber(n.prefix, n.next)))),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      h('section', { class: 'card' }, h('h3', null, 'Clienta'),
        cli ? h('div', { class: 'row between' }, h('div', null, h('strong', null, cli.name), h('div', { class: 'muted small' }, [cli.codes.join(' · '), cli.locality, cli.phone].filter(Boolean).join(' · ') || 'Sin datos de entrega')),
                h('button', { type: 'button', onclick: () => { d.clientId = null; render(); focusLater('rem-client'); } }, 'Cambiar'))
            : clientPicker({ id: 'rem-client', placeholder: 'Escribí el nombre de la clienta', onPick: c => { d.clientId = c.id; render(); focusLater(d.mode === 'rapido' ? 'rem-total' : 'ln-desc-0'); } })),
      h('section', { class: 'card' }, h('h3', null, 'Remito'),
        h('label', { class: 'field', for: 'rem-date', style: 'max-width:220px' }, 'Fecha', h('input', { id: 'rem-date', type: 'date', value: d.date, onchange: e => { d.date = e.target.value; } })),
        h('div', { class: 'row', role: 'group', 'aria-label': 'Forma de carga' },
          h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(d.mode === 'rapido'), onclick: () => { d.mode = 'rapido'; render(); } }, 'Rápido: unidades y total'),
          h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(d.mode === 'detalle'), onclick: () => { d.mode = 'detalle'; render(); } }, 'Con detalle de artículos')),
        d.mode === 'rapido'
          ? h('div', { class: 'grid2' },
              h('label', { class: 'field', for: 'rem-units' }, 'Unidades', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'rem-units', type: 'text', inputmode: 'numeric', class: 'money', value: d.units, oninput: e => { d.units = e.target.value.replace(/\D/g, ''); } })),
              h('label', { class: 'field', for: 'rem-total' }, 'Importe total', h('span', { class: 'hint' }, 'Lo que paga la clienta'), h('input', { id: 'rem-total', type: 'text', inputmode: 'decimal', class: 'money', value: d.total, placeholder: '$ 0', oninput: e => { d.total = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } })))
          : h('div', { class: 'stack' },
              h('div', { class: 'table-wrap' }, h('table', { class: 'list' }, h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', null, ''))), h('tbody', null, d.lines.map(lineRow)))),
              h('div', { class: 'row between' }, h('button', { type: 'button', onclick: () => { d.lines.push({ desc: '', qty: '', price: '' }); render(); focusLater('ln-desc-' + (d.lines.length - 1)); } }, '+ Agregar línea'),
                h('span', null, lt.units + ' unidades · ', h('strong', null, C.formatMoney(lt.total))))),
        h('label', { class: 'field', for: 'rem-notes' }, 'Nota en el remito', h('span', { class: 'hint' }, 'Opcional. Por ejemplo: incluye envío'), h('input', { id: 'rem-notes', type: 'text', value: d.notes, oninput: e => { d.notes = e.target.value; } }))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rem-create', onclick: submit }, 'Generar remito')));
  }

  /* ----- Detalle, imagen y anulación ----- */
  function viewRemitoDetail() {
    const r = state.remitos.find(x => x.id === remitoUI.id);
    if (!r) { remitoUI = { mode: 'list' }; return viewRemitos(); }
    const cli = clientById(r.clientId);
    const img = h('img', { class: 'remito-img', alt: 'Vista del remito ' + r.number });
    remitoCanvas(r).then(cv => { img.src = cv.toDataURL('image/png'); }).catch(() => {});
    const annulForm = () => {
      const st = remitoUI.annul || { date: C.isoDate(new Date()), reason: '' };
      const go = () => {
        const res = R.annulRemito(state, r.id, { date: st.date, reason: st.reason });
        if (!res.ok) { flash = { kind: 'error', text: res.error }; render(); return; }
        flash = null; remitoUI = { mode: 'detalle', id: r.id }; set(res.state); toast('Remito anulado');
      };
      return h('div', { class: 'confirm' }, h('strong', null, 'Anular el remito ' + r.number),
        h('span', { class: 'small' }, 'Impacta en todo: deja de contar en ventas y deudas, y no sale del depósito. Si ya tenía pagos, esa plata queda a favor de la clienta. Queda registrado cuándo y por qué.'),
        h('div', { class: 'chips' }, R.ANNUL_REASONS.map(m => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(st.reason === m), onclick: () => { remitoUI = { ...remitoUI, annul: { ...st, reason: m } }; render(); } }, m))),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'an-reason' }, 'Motivo', h('input', { id: 'an-reason', type: 'text', value: st.reason, oninput: e => { st.reason = e.target.value; remitoUI.annul = st; } })),
          h('label', { class: 'field', for: 'an-date' }, 'Fecha', h('input', { id: 'an-date', type: 'date', value: st.date, onchange: e => { st.date = e.target.value; remitoUI.annul = st; } }))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', id: 'an-go', onclick: go }, 'Anular remito'), h('button', { type: 'button', onclick: () => { remitoUI = { mode: 'detalle', id: r.id }; render(); } }, 'Cancelar')));
    };
    return h('div', { class: 'page' },
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { remitoUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a remitos')),
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, r.source === 'propio' ? 'Remito generado en Cadelo' : 'Remito importado'), h('h1', { class: 'num' }, r.number)),
        statusPill(r)),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      remitoUI.justCreated ? h('div', { class: 'msg info' }, 'Listo. Descargá la imagen para mandarla por WhatsApp.') : null,
      h('div', { class: 'remito-layout' },
        h('section', { class: 'card' },
          h('dl', { class: 'kv' },
            h('dt', null, 'Fecha'), h('dd', null, fmtDate(r.date)),
            h('dt', null, 'Clienta'), h('dd', null, cli ? h('a', { href: '#clientas', onclick: () => { clientUI = { mode: 'ficha', id: cli.id }; } }, cli.name) : r.clientName),
            h('dt', null, 'Unidades'), h('dd', { class: 'num' }, r.units == null ? '—' : String(r.units)),
            h('dt', null, 'Total'), h('dd', null, money(r.total)),
            r.status === 'vigente' ? (() => { const b = X.remitoBalance(state, r); return [h('dt', null, 'Pagado'), h('dd', null, money(b.paid)), h('dt', null, 'Falta'), h('dd', null, b.due ? h('strong', null, money(b.due)) : h('span', { class: 'pill pill-ok' }, 'Pago'))]; })() : null,
            usesIvaNow() ? [h('dt', null, 'Neto'), h('dd', null, money(r.neto)), h('dt', null, 'IVA'), h('dd', null, money(r.iva))] : null,
            r.notes ? [h('dt', null, 'Nota'), h('dd', null, r.notes)] : null,
            r.annulment ? [h('dt', null, 'Anulación'), h('dd', null, fmtDate(r.annulment.date) + ' · ' + r.annulment.reason)] : null),
          r.items && r.items.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'r' }, 'Cant.'), h('th', { class: 'r' }, 'Precio'), h('th', { class: 'r' }, 'Subtotal'))),
            h('tbody', null, r.items.map(l => h('tr', null, h('td', null, l.desc), h('td', { class: 'r num' }, String(l.qty)), h('td', { class: 'r' }, money(l.price)), h('td', { class: 'r' }, money(l.qty * l.price))))))) : null,
          r.history && r.history.length ? h('div', { class: 'stack small muted' }, h('strong', null, 'Historial'), r.history.map(x => h('span', null, fmtDate(x.date) + ' · ' + x.what + (x.from ? ': de ' + C.formatMoney(x.from.total) + ' a ' + C.formatMoney(x.to.total) : '')))) : null,
          h('div', { class: 'row' },
            downloads ? h('button', { type: 'button', class: 'primary', id: 'rem-png', onclick: () => downloadRemito(r) }, 'Descargar imagen') : h('span', { class: 'muted small' }, 'La descarga funciona al abrir Cadelo en claude.ai.'),
            r.status === 'vigente' && X.remitoBalance(state, r).due > 0 ? h('button', { type: 'button', id: 'rem-cobrar', onclick: () => { cobroForm = newCobro(r.clientId); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; render(); focusLater('cob-amount'); } }, 'Cobrar') : null,
            r.status === 'vigente' && !remitoUI.annul ? h('button', { type: 'button', class: 'danger', id: 'rem-annul', onclick: () => { remitoUI = { ...remitoUI, annul: { date: C.isoDate(new Date()), reason: '' } }; render(); } }, 'Anular') : null),
          remitoUI.annul && r.status === 'vigente' ? annulForm() : null),
        h('section', { class: 'card remito-preview' }, h('span', { class: 'small muted' }, 'Así se ve el remito'), img)));
  }

  const usesIvaNow = () => C.usesIva(state.business.fiscal);

  function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

  // Dibuja el remito como imagen, en colores fijos (no dependen del tema).
  async function remitoCanvas(r) {
    const b = state.business; const cli = clientById(r.clientId);
    const W = 1080, pad = 64;
    const lines = r.items && r.items.length ? r.items : [{ desc: 'Mercadería', qty: r.units, price: null }];
    const H = 760 + lines.length * 56 + (r.notes ? 60 : 0) + (cli && (cli.address || cli.locality) ? 40 : 0);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const F = (w, s) => w + ' ' + s + 'px "Figtree", "Segoe UI", Arial, sans-serif';
    const M = (w, s) => w + ' ' + s + 'px "IBM Plex Mono", Menlo, monospace';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#0d7468'; g.fillRect(0, 0, W, 12);
    let y = 64;
    let x = pad;
    if (b.logo) { try { const im = await loadImage(b.logo); const s = 110 / Math.max(im.width, im.height); g.drawImage(im, x, y, im.width * s, im.height * s); x += im.width * s + 28; } catch (e) { /* sin logo */ } }
    g.fillStyle = '#142624'; g.font = F('700', 44); g.fillText(b.name || 'Mi negocio', x, y + 50);
    g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText(C.FISCAL[b.fiscal] ? C.FISCAL[b.fiscal].label : '', x, y + 88);
    g.textAlign = 'right'; g.fillStyle = '#0d7468'; g.font = F('800', 30); g.fillText('REMITO', W - pad, y + 30);
    g.fillStyle = '#142624'; g.font = M('600', 28); g.fillText(r.number, W - pad, y + 70);
    g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText('Fecha: ' + fmtDate(r.date), W - pad, y + 106);
    g.textAlign = 'left';
    y = 230; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y, W - pad * 2, 2);
    y += 52; g.fillStyle = '#566a67'; g.font = F('600', 22); g.fillText('CLIENTA', pad, y);
    y += 42; g.fillStyle = '#142624'; g.font = F('700', 34); g.fillText(cli ? cli.name : r.clientName, pad, y);
    if (cli && (cli.address || cli.locality)) { y += 40; g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText([cli.address, cli.locality].filter(Boolean).join(' · '), pad, y); }
    y += 60; g.fillStyle = '#eaf0ee'; g.fillRect(pad, y, W - pad * 2, 52);
    g.fillStyle = '#566a67'; g.font = F('700', 20);
    g.fillText('ARTÍCULO', pad + 18, y + 33); g.textAlign = 'right'; g.fillText('CANT.', W - pad - 300, y + 33); g.fillText('SUBTOTAL', W - pad - 18, y + 33); g.textAlign = 'left';
    y += 52;
    for (const l of lines) {
      y += 42; g.fillStyle = '#142624'; g.font = F('500', 26);
      let desc = l.desc; while (g.measureText(desc).width > W - pad * 2 - 420 && desc.length > 4) desc = desc.slice(0, -2);
      if (desc !== l.desc) desc += '…';
      g.fillText(desc, pad + 18, y);
      g.textAlign = 'right'; g.font = M('500', 26); g.fillText(l.qty == null ? '—' : String(l.qty), W - pad - 300, y);
      g.fillText(l.price == null ? '' : C.formatMoney(l.qty * l.price), W - pad - 18, y); g.textAlign = 'left';
      y += 14; g.fillStyle = '#d5dfdc'; g.fillRect(pad, y, W - pad * 2, 1);
    }
    y += 70; g.textAlign = 'right'; g.fillStyle = '#566a67'; g.font = F('600', 26); g.fillText('TOTAL', W - pad - 300, y);
    g.fillStyle = '#142624'; g.font = M('600', 44); g.fillText(C.formatMoney(r.total), W - pad - 18, y + 4); g.textAlign = 'left';
    if (r.units != null) { g.fillStyle = '#566a67'; g.font = F('500', 24); g.fillText(r.units + ' unidades', pad + 18, y); }
    if (r.notes) { y += 64; g.fillStyle = '#142624'; g.font = F('500', 24); g.fillText('Nota: ' + r.notes, pad, y); }
    if (r.status === 'anulado') {
      g.save(); g.translate(W / 2, H / 2); g.rotate(-0.35); g.textAlign = 'center'; g.fillStyle = 'rgba(180,35,24,0.25)'; g.font = F('800', 150); g.fillText('ANULADO', 0, 40); g.restore();
    }
    g.fillStyle = '#566a67'; g.font = F('500', 20); g.textAlign = 'left';
    g.fillText('Documento no válido como factura.', pad, H - 44);
    g.textAlign = 'right'; g.fillText('Hecho con Cadelo', W - pad, H - 44);
    return cv;
  }

  async function downloadRemito(r) {
    if (!downloads) { toast('La descarga funciona al abrir Cadelo en claude.ai.'); return; }
    try {
      const cv = await remitoCanvas(r);
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      await downloads.save({ filename: 'remito-' + r.number.replace(/[^\dA-Za-z-]+/g, '-').replace(/^-+|-+$/g, '') + '.png', data: blob });
      toast('Imagen descargada');
    } catch (e) { if (!(e && e.code === 'declined')) toast('No se pudo descargar la imagen.'); }
  }

  /* ----- Importar remitos ----- */
  function viewRemitoImport() {
    const u = remitoUI;
    const back = h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => { remitoUI = { mode: 'list' }; flash = null; render(); } }, '← Volver a remitos'));
    const head = h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Importar remitos'), h('h1', null, 'Desde un Excel')));
    const err = flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null;
    if (u.step === 'archivo') {
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' },
          h('p', null, 'Subí el listado de remitos tal cual lo baja tu sistema (.xls, .xlsx o .csv). Hace falta que tenga fecha, número, clienta e importe total; si trae unidades y código de clienta, mejor.'),
          h('p', { class: 'muted small' }, 'Los remitos que ya estaban no se duplican. Las clientas se unen por código; si alguna no existe, se crea sola.'),
          h('div', { class: 'row' }, h('span', { class: 'btn file-btn', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Elegir archivo',
            h('input', { id: 'rem-file', type: 'file', accept: '.xls,.xlsx,.csv,.ods', 'aria-label': 'Elegir archivo de remitos', onchange: async e => {
              const f = e.target.files && e.target.files[0]; if (!f) return;
              try {
                const rows = await readSheet(f);
                const det = R.detectRemitoColumns(rows);
                if (!det.ok) { flash = { kind: 'error', text: det.error }; render(); return; }
                flash = null; remitoUI = { mode: 'importar', step: 'columnas', file: f.name, rows, headerRow: det.headerRow, columns: { ...det.columns }, headers: det.headers }; render();
              } catch (ex) { flash = { kind: 'error', text: ex.message || 'No pude leer el archivo.' }; render(); }
            } })))));
    }
    if (u.step === 'columnas') {
      const plan = R.planRemitoImport(state, u.rows, u.headerRow, u.columns);
      const fieldRow = (f, spec) => h('div', { class: 'stack', style: 'gap:6px' },
        h('span', { style: 'font-weight:600' }, spec.label, spec.required ? ' *' : h('span', { class: 'muted small', style: 'font-weight:450' }, ' (opcional)')),
        h('div', { class: 'chips' },
          u.headers.map(hd => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] === hd.index), onclick: () => {
            const cols = { ...u.columns }; for (const k of Object.keys(cols)) if (cols[k] === hd.index) delete cols[k];
            cols[f] = hd.index; remitoUI = { ...u, columns: cols }; render();
          } }, hd.label)),
          spec.required ? null : h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.columns[f] == null), onclick: () => { const cols = { ...u.columns }; delete cols[f]; remitoUI = { ...u, columns: cols }; render(); } }, 'No tiene')));
      const nuevos = plan.ok ? plan.items.filter(i => i.status === 'nuevo') : [];
      const cambios = plan.ok ? plan.items.filter(i => i.status === 'cambio') : [];
      return h('div', { class: 'page' }, back, head, err,
        h('section', { class: 'card' }, h('h3', null, '¿Qué hay en cada columna?'),
          h('p', { class: 'muted small' }, 'Archivo: ' + u.file + '. Ya marqué lo que reconocí; corregilo si algo no está bien.'),
          Object.entries(R.IMPORT_FIELDS).map(([f, spec]) => fieldRow(f, spec))),
        plan.ok ? h('section', { class: 'card' }, h('h3', null, 'Resumen'),
          h('div', { class: 'stats' },
            stat('Nuevos', plan.summary.added), stat('Ya estaban', plan.summary.existing), stat('Con cambios', plan.summary.changed), stat('Clientas nuevas', plan.summary.newClients), stat('Filas ignoradas', plan.summary.ignored)),
          nuevos.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
            h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', null, 'Clienta'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'))),
            h('tbody', null, nuevos.slice(0, 6).map(it => h('tr', null, h('td', { class: 'num small' }, fmtDate(it.date)), h('td', { class: 'num small' }, it.number), h('td', null, it.clientName || it.clientCode), h('td', { class: 'r num' }, it.units == null ? '—' : String(it.units)), h('td', { class: 'r' }, money(it.total))))))) : null,
          nuevos.length > 6 ? h('p', { class: 'muted small' }, '… y ' + (nuevos.length - 6) + ' más. Total de los nuevos: ' + C.formatMoney(plan.summary.totalNew) + '.') : null,
          cambios.length ? h('div', { class: 'msg warn' }, h('strong', null, cambios.length + ' remitos ya cargados vienen con otro importe o unidades. '), 'Se actualizan y queda el historial del cambio. Por ejemplo: ' + cambios.slice(0, 3).map(c => c.number + ' (' + C.formatMoney(c.prevTotal) + ' → ' + C.formatMoney(c.total) + ')').join(', ') + '.') : null,
          plan.ignored.length ? h('details', { class: 'small' }, h('summary', null, 'Ver filas ignoradas'), h('ul', null, plan.ignored.slice(0, 30).map(x => h('li', null, 'Fila ' + x.row + (x.number ? ' (' + x.number + ')' : '') + ': ' + x.reason)))) : null,
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'rem-do-import', disabled: !plan.summary.added && !plan.summary.changed, onclick: () => {
            const res = R.applyRemitoImport(state, plan); set(res.state);
            remitoUI = { mode: 'importar', step: 'listo', summary: plan.summary, created: res.createdClients }; render(); scrollTop();
          } }, plan.summary.added ? 'Importar ' + plan.summary.added + ' remitos' : 'Actualizar ' + plan.summary.changed + ' remitos'))) : h('div', { class: 'msg error' }, plan.error));
    }
    const gaps = R.missingNumbers(state);
    return h('div', { class: 'page' }, back, head,
      h('section', { class: 'card' }, h('h3', null, '¡Importación lista!'),
        h('p', null, u.summary.added + ' remitos nuevos' + (u.summary.changed ? ', ' + u.summary.changed + ' actualizados' : '') + (u.created ? ', ' + u.created + ' clientas creadas' : '') + '.'),
        gaps.length ? h('div', { class: 'msg warn' }, 'Faltan números de remito en la secuencia. Los vas a ver en el listado.') : h('div', { class: 'msg info' }, 'La numeración está completa: no falta ningún remito.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => { remitoUI = { mode: 'list' }; render(); } }, 'Ver remitos'))));
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function stat(label, value) { return h('div', { class: 'stat' }, h('span', { class: 'stat-v num' }, String(value)), h('span', { class: 'stat-l' }, label)); }

  function clientPurchases(c) {
    const list = R.clientRemitos(state, c.id);
    const t = R.totals(list);
    return h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, 'Compras'), list.length ? h('span', { class: 'small muted' }, plural(t.vigentes, 'remito', 'remitos') + ' · ' + plural(t.units, 'unidad', 'unidades') + ' · ', money(t.total)) : null),
      list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
        h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Número'), h('th', { class: 'r' }, 'Unid.'), h('th', { class: 'r' }, 'Total'), h('th', null, 'Estado'))),
        h('tbody', null, list.slice(0, 30).map(r => h('tr', { tabindex: '0', onclick: () => { remitoUI = { mode: 'detalle', id: r.id }; location.hash = '#remitos'; render(); } },
          h('td', { class: 'num small' }, fmtDate(r.date)), h('td', { class: 'num small' }, r.number), h('td', { class: 'r num' }, r.units == null ? '—' : String(r.units)), h('td', { class: 'r' }, money(r.total)), h('td', null, statusPill(r))))))) : h('p', { class: 'muted small' }, 'Todavía no tiene remitos.'),
      null);
  }

  /* ---------- Caja ---------- */
  let cajaUI = { tab: 'resumen' };
  let period = { preset: 'mes' };
  let cobroForm = null;
  let movForm = null;

  const today = () => C.isoDate(new Date());
  function periodRange(p) {
    const t = new Date(today() + 'T12:00:00');
    if (p.preset === 'semana') { const dow = (t.getDay() + 6) % 7; const f = new Date(t); f.setDate(t.getDate() - dow); const e = new Date(f); e.setDate(f.getDate() + 6); return [C.isoDate(f), C.isoDate(e)]; }
    if (p.preset === 'mes') return [C.isoDate(new Date(t.getFullYear(), t.getMonth(), 1, 12)), C.isoDate(new Date(t.getFullYear(), t.getMonth() + 1, 0, 12))];
    if (p.preset === 'mes_ant') return [C.isoDate(new Date(t.getFullYear(), t.getMonth() - 1, 1, 12)), C.isoDate(new Date(t.getFullYear(), t.getMonth(), 0, 12))];
    return [p.from || today(), p.to || today()];
  }
  function periodPicker(onChange) {
    const [f, t] = periodRange(period);
    return h('div', { class: 'row', style: 'gap:8px' },
      [['semana', 'Esta semana'], ['mes', 'Este mes'], ['mes_ant', 'Mes anterior'], ['custom', 'Elegir fechas']].map(([k, l]) =>
        h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(period.preset === k), onclick: () => { period = k === 'custom' ? { preset: 'custom', from: f, to: t } : { preset: k }; onChange(); } }, l)),
      period.preset === 'custom' ? [
        h('input', { id: 'per-from', type: 'date', value: f, style: 'width:auto', 'aria-label': 'Desde', onchange: e => { period = { ...period, from: e.target.value }; onChange(); } }),
        h('input', { id: 'per-to', type: 'date', value: t, style: 'width:auto', 'aria-label': 'Hasta', onchange: e => { period = { ...period, to: e.target.value }; onChange(); } })] : null,
      h('span', { class: 'small muted' }, fmtDate(f) + ' al ' + fmtDate(t)));
  }

  const accName = id => { const a = state.accounts.find(x => x.id === id); return a ? a.name : '—'; };
  function accountChips(sel, onPick, idPrefix) {
    return h('div', { class: 'chips', role: 'group', 'aria-label': 'Cuenta' }, state.accounts.map(a =>
      h('button', { type: 'button', id: idPrefix ? idPrefix + '-' + a.id : null, class: 'chip toggle', 'aria-pressed': String(sel === a.id), onclick: () => onPick(a.id) }, a.name)));
  }

  function cajaTabs() {
    const tabs = [['resumen', 'Resumen'], ['cobrar', 'Cobrar'], ['movimiento', 'Gasto u otro movimiento'], ['movimientos', 'Movimientos'], ['deudores', t('receivables')], ['arqueo', 'Arqueo y cierre']];
    return h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', id: 'tab-' + k, 'aria-selected': String(cajaUI.tab === k), onclick: () => { cajaUI = { tab: k }; flash = null; confirming = null; if (k === 'cobrar' && !cobroForm) cobroForm = newCobro(); if (k === 'movimiento' && !movForm) movForm = newMov(); render(); } }, l)));
  }

  function viewCaja() {
    const body = { resumen: cajaResumen, cobrar: cajaCobrar, movimiento: cajaMovimiento, movimientos: cajaMovimientos, deudores: cajaDeudores, arqueo: cajaArqueo }[cajaUI.tab] || cajaResumen;
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Caja'), h('h1', null, t('cashflow'))),
        state.closedUntil ? h('span', { class: 'pill pill-warn' }, 'Cerrado hasta el ' + fmtDate(state.closedUntil)) : null),
      cajaTabs(),
      flash ? h('div', { class: 'msg ' + flash.kind, role: 'alert' }, flash.text) : null,
      body());
  }

  /* ----- Resumen ----- */
  function cajaResumen() {
    const [f, to] = periodRange(period);
    const b = X.balances(state);
    const s = X.periodSummary(state, f, to);
    const cuts = X.weeklyCuts(state, f, to);
    const row = (label, v, opts = {}) => h('tr', null, h('td', null, label), h('td', { class: 'r' }, opts.neg && v ? h('span', null, '−', money(v)) : money(v)));
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h3', null, t('accounts')), h('span', { class: 'small muted' }, 'Hoy')),
        h('div', { class: 'big-total' }, money(b.total)),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', { class: 'r' }, 'Saldo'), h('th', { class: 'r' }, 'A acreditar'))),
          h('tbody', null, b.list.map(x => h('tr', null, h('td', null, h('strong', null, x.account.name)), h('td', { class: 'r' }, money(x.balance)), h('td', { class: 'r' }, x.pending ? money(x.pending) : h('span', { class: 'muted' }, '—')))))))),
      h('section', { class: 'card' }, h('h3', null, 'Período'), periodPicker(render),
        h('div', { class: 'stats' }, statMoney('Ventas (remitos)', s.ventas), statMoney('Cobrado', s.cobrado), h('div', { class: 'stat' }, h('span', { class: 'stat-v num' }, s.porcentajeCobrado == null ? '—' : s.porcentajeCobrado + '%'), h('span', { class: 'stat-l' }, 'Cobrado sobre ventas')), statMoney('Egresos', s.egresos), statMoney(t('ownerDraw') === 'Retiro de socio' ? 'Retiros de socios' : 'Lo que se llevaron los socios', s.retiros), statMoney('Neto de caja', s.neto)),
        h('div', { class: 'grid2' },
          h('div', { class: 'stack' }, h('strong', null, 'En qué se fue la plata'), h('table', { class: 'list' }, h('tbody', null,
            Object.entries(X.FAMILIES).map(([k, v]) => row(v.label, s.byFamily[k])),
            row(t('ownerDraw') === 'Retiro de socio' ? 'Retiros de socios' : 'Retiros de socios', s.retiros),
            s.devoluciones ? row('Devoluciones de dinero', s.devoluciones) : null,
            s.comisiones ? row('Comisiones de cobro', s.comisiones) : null))),
          h('div', { class: 'stack' }, h('strong', null, 'Compras por proveedor'),
            Object.keys(s.bySupplier).length ? h('table', { class: 'list' }, h('tbody', null, Object.entries(s.bySupplier).sort((a, b) => b[1] - a[1]).map(([k, v]) => row(k, v)))) : h('p', { class: 'muted small' }, 'Sin compras en el período.'),
            state.business.ships !== false ? [h('strong', null, 'Resultado de envíos'), h('table', { class: 'list' }, h('tbody', null, row('Envíos cobrados a clientas', s.envios.cobrado), row('Pagado a mensajería', s.envios.pagado),
              h('tr', null, h('td', null, h('strong', null, 'Resultado')), h('td', { class: 'r' }, h('strong', { class: s.envios.resultado < 0 ? 'neg' : '' }, money(s.envios.resultado))))))] : null))),
      h('section', { class: 'card' }, h('h3', null, 'Cortes semanales (lunes a domingo)'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Semana'), h('th', { class: 'r' }, 'Cobrado'), h('th', { class: 'r' }, 'Egresos'), h('th', { class: 'r' }, 'Retiros'), h('th', { class: 'r' }, 'Neto'))),
          h('tbody', null, cuts.map(c => h('tr', null, h('td', { class: 'num small' }, fmtDate(c.from) + ' – ' + fmtDate(c.to)), h('td', { class: 'r' }, money(c.cobrado)), h('td', { class: 'r' }, money(c.egresos)), h('td', { class: 'r' }, money(c.retiros)), h('td', { class: 'r' }, money(c.neto)))))))));
  }
  function statMoney(label, v) { return h('div', { class: 'stat' }, h('span', { class: 'stat-v' }, money(v)), h('span', { class: 'stat-l' }, label)); }

  /* ----- Cobrar ----- */
  function newCobro(clientId) { return { clientId: clientId || null, date: today(), accountId: null, amount: '', hasShipping: false, shipping: '', pending: false, settleDate: '', fee: '', notes: '' }; }

  function cajaCobrar() {
    const f = cobroForm || (cobroForm = newCobro());
    const cli = f.clientId ? clientById(f.clientId) : null;
    const ca = cli ? X.clientAccount(state, cli.id) : null;
    const unpaid = cli ? X.unpaidRemitos(state, cli.id) : [];
    const total = C.parseMoney(f.amount) || 0;
    const ship = f.hasShipping ? (C.parseMoney(f.shipping) || 0) : 0;
    const preview = cli ? X.autoAllocate(state, cli.id, Math.max(total - ship, 0)) : null;
    const submit = () => {
      const r = X.registerCobro(state, { date: f.date, clientId: f.clientId, accountId: f.accountId, amount: f.amount, shipping: f.hasShipping ? f.shipping : 0, pending: f.pending, settleDate: f.settleDate, fee: f.fee, notes: f.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; const mv = r.movement; cobroForm = newCobro(); state = K.touchRecent(r.state, mv.clientId); save(); render();
      toast('Cobro registrado: ' + C.formatMoney(mv.amount) + (mv.toCredit ? ' (' + C.formatMoney(mv.toCredit) + ' quedan a favor)' : ''));
    };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, 'Clienta'),
        cli ? h('div', { class: 'row between' }, h('div', null, h('strong', null, cli.name),
                h('div', { class: 'small' }, 'Debe ', money(ca.debt), ca.credit ? [' · A favor ', money(ca.credit)] : null)),
              h('button', { type: 'button', onclick: () => { f.clientId = null; render(); focusLater('cob-client'); } }, 'Cambiar'))
          : clientPicker({ id: 'cob-client', placeholder: 'Escribí el nombre de la clienta', allowCreate: false, onPick: c => { f.clientId = c.id; render(); focusLater('cob-amount'); } }),
        cli && unpaid.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Remito'), h('th', null, 'Fecha'), h('th', { class: 'r' }, 'Falta'), h('th', { class: 'r' }, 'Con este pago'))),
          h('tbody', null, unpaid.map(u => { const al = preview.allocations.find(a => a.remitoId === u.remito.id);
            return h('tr', null, h('td', { class: 'num small' }, u.remito.number), h('td', { class: 'num small' }, fmtDate(u.remito.date)), h('td', { class: 'r' }, money(u.due)),
              h('td', { class: 'r' }, al ? h('span', { class: 'pill ' + (al.amount >= u.due ? 'pill-ok' : 'pill-warn') }, al.amount >= u.due ? 'Queda pago' : 'Paga ' + C.formatMoney(al.amount)) : h('span', { class: 'muted small' }, '—'))); })))) : null,
        cli && !unpaid.length ? h('p', { class: 'muted small' }, 'No tiene remitos pendientes: lo que pague queda como ' + t('credit').toLowerCase() + ' (por ejemplo, una seña).') : null,
        cli && ca.credit && unpaid.length ? h('div', { class: 'msg info row between' }, h('span', null, 'Tiene ', money(ca.credit), ' a favor.'), h('button', { type: 'button', id: 'apply-credit', onclick: () => { const r = X.applyCredit(state, { date: f.date, clientId: cli.id }); if (apply(r)) toast('Saldo a favor aplicado a sus remitos'); } }, 'Usarlo para pagar sus remitos')) : null),
      cli ? h('section', { class: 'card' }, h('h3', null, 'Pago'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'cob-amount' }, 'Importe que pagó', h('input', { id: 'cob-amount', type: 'text', inputmode: 'decimal', class: 'money', value: f.amount, placeholder: '$ 0', oninput: e => { f.amount = e.target.value; }, onchange: () => render() })),
          h('label', { class: 'field', for: 'cob-date' }, 'Fecha', h('input', { id: 'cob-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
        h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿A qué cuenta entró?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'cob-acc')),
        state.business.ships !== false ? h('div', { class: 'stack', style: 'gap:6px' },
          h('button', { type: 'button', class: 'chip toggle', id: 'cob-ship-toggle', 'aria-pressed': String(f.hasShipping), onclick: () => { f.hasShipping = !f.hasShipping; render(); if (f.hasShipping) focusLater('cob-ship'); } }, 'Incluye envío'),
          f.hasShipping ? h('label', { class: 'field', for: 'cob-ship', style: 'max-width:260px' }, 'Parte del envío', h('input', { id: 'cob-ship', type: 'text', inputmode: 'decimal', class: 'money', value: f.shipping, placeholder: '$ 8.000', oninput: e => { f.shipping = e.target.value; }, onchange: () => render() })) : null) : null,
        h('div', { class: 'stack', style: 'gap:6px' },
          h('button', { type: 'button', class: 'chip toggle', id: 'cob-pending', 'aria-pressed': String(f.pending), onclick: () => { f.pending = !f.pending; render(); } }, 'Se acredita después (tarjeta, Mercado Pago a plazo)'),
          f.pending ? h('div', { class: 'grid2' },
            h('label', { class: 'field', for: 'cob-settle' }, 'Fecha en que se acredita', h('input', { id: 'cob-settle', type: 'date', value: f.settleDate, onchange: e => { f.settleDate = e.target.value; } })),
            h('label', { class: 'field', for: 'cob-fee' }, 'Comisión o retención', h('span', { class: 'hint' }, 'Lo que te descuentan'), h('input', { id: 'cob-fee', type: 'text', inputmode: 'decimal', class: 'money', value: f.fee, oninput: e => { f.fee = e.target.value; } }))) : null),
        h('label', { class: 'field', for: 'cob-notes' }, 'Nota', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'cob-notes', type: 'text', value: f.notes, oninput: e => { f.notes = e.target.value; } })),
        total > 0 ? h('div', { class: 'msg info' }, 'Se imputan ', h('strong', null, C.formatMoney(Math.max(total - ship, 0) - preview.leftover)), ' a remitos', ship ? ', ' + C.formatMoney(ship) + ' al envío' : '', preview.leftover > 0 ? [' y ', h('strong', null, C.formatMoney(preview.leftover)), ' quedan a favor de la clienta'] : '', f.pending ? '. La plata entra a la cuenta cuando se acredite.' : '.') : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'cob-save', onclick: submit }, 'Registrar cobro'))) : null);
  }

  /* ----- Gasto u otro movimiento ----- */
  function newMov() { return { kind: 'pago', family: 'variables', detail: '', personId: null, partnerId: null, accountId: null, toAccountId: null, amount: '', date: today(), notes: '' }; }

  function cajaMovimiento() {
    const f = movForm || (movForm = newMov());
    const kinds = [['compra', 'Compra de mercadería'], ['pago', 'Pago de gastos'], ['retiro', t('ownerDraw')], ['aporte', 'Aporte de socio'], ['transferencia', t('transfer')]];
    const submit = () => {
      let r;
      if (f.kind === 'compra' || f.kind === 'pago') r = X.registerEgreso(state, { date: f.date, family: f.kind === 'compra' ? 'compra' : f.family, detail: f.detail, accountId: f.accountId, amount: f.amount, personId: f.personId, notes: f.notes });
      else if (f.kind === 'retiro' || f.kind === 'aporte') r = X.registerPartner(state, { type: f.kind, date: f.date, partnerId: f.partnerId, accountId: f.accountId, amount: f.amount, notes: f.notes });
      else r = X.registerTransfer(state, { date: f.date, fromAccountId: f.accountId, toAccountId: f.toAccountId, amount: f.amount, notes: f.notes });
      if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
      flash = null; movForm = { ...newMov(), kind: f.kind, family: f.family, accountId: f.accountId, date: f.date }; set(r.state); toast('Movimiento registrado'); focusLater('mov-amount');
    };
    const pick = (list, sel, onPick, emptyMsg) => list.length ? h('div', { class: 'chips' }, list.map(x => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(sel === x.id), onclick: () => onPick(x) }, x.name))) : h('p', { class: 'muted small' }, emptyMsg);
    return h('section', { class: 'card' },
      h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, '¿Qué querés registrar?'),
        h('div', { class: 'chips' }, kinds.map(([k, l]) => h('button', { type: 'button', id: 'mk-' + k, class: 'chip toggle', 'aria-pressed': String(f.kind === k), onclick: () => { f.kind = k; f.detail = ''; render(); } }, l)))),
      f.kind === 'compra' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Proveedor o marca'),
        pick(state.suppliers, null, x => { f.detail = x.name; render(); }, 'Todavía no cargaste proveedores. Escribilo abajo.'),
        h('input', { id: 'mov-detail', type: 'text', value: f.detail, placeholder: 'Proveedor', 'aria-label': 'Proveedor', oninput: e => { f.detail = e.target.value; } })) : null,
      f.kind === 'pago' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Tipo de gasto'),
        h('div', { class: 'chips' }, Object.entries(X.FAMILIES).filter(([k]) => k !== 'compra').map(([k, v]) => h('button', { type: 'button', id: 'fam-' + k, class: 'chip toggle', 'aria-pressed': String(f.family === k), onclick: () => { f.family = k; render(); } }, v.label))),
        f.family === 'sueldos' ? pick(state.people, f.personId, x => { f.personId = x.id; f.detail = (f.detail || 'Sueldo') ; f.detail = 'Sueldo ' + x.name; render(); }, 'Cargá las personas que trabajan en Configuración.') : null,
        f.family === 'envios' && state.shipping.length ? pick(state.shipping, null, x => { f.detail = x.name; render(); }, '') : null,
        h('label', { class: 'field', for: 'mov-detail' }, 'Detalle', h('input', { id: 'mov-detail', type: 'text', value: f.detail, placeholder: { fijos: 'Alquiler, luz, internet…', variables: 'Taxi, papelería, comida…', sueldos: 'Sueldo, adelanto…', envios: 'Moto, correo…', impuestos: 'Monotributo, IIBB…' }[f.family], oninput: e => { f.detail = e.target.value; } }))) : null,
      (f.kind === 'retiro' || f.kind === 'aporte') ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Socio'), pick(state.partners, f.partnerId, x => { f.partnerId = x.id; render(); }, 'Cargá los socios en Configuración → Quiénes trabajan.')) : null,
      h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, f.kind === 'transferencia' ? 'Sale de' : f.kind === 'aporte' ? '¿A qué cuenta entra?' : '¿De qué cuenta sale?'), accountChips(f.accountId, id => { f.accountId = id; render(); }, 'mov-acc')),
      f.kind === 'transferencia' ? h('div', { class: 'stack', style: 'gap:6px' }, h('span', { style: 'font-weight:600' }, 'Entra a'), accountChips(f.toAccountId, id => { f.toAccountId = id; render(); }, 'mov-to')) : null,
      h('div', { class: 'grid2' },
        h('label', { class: 'field', for: 'mov-amount' }, 'Importe', h('input', { id: 'mov-amount', type: 'text', inputmode: 'decimal', class: 'money', value: f.amount, placeholder: '$ 0', oninput: e => { f.amount = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } })),
        h('label', { class: 'field', for: 'mov-date' }, 'Fecha', h('input', { id: 'mov-date', type: 'date', value: f.date, onchange: e => { f.date = e.target.value; } }))),
      h('label', { class: 'field', for: 'mov-notes' }, 'Nota', h('span', { class: 'hint' }, 'Opcional'), h('input', { id: 'mov-notes', type: 'text', value: f.notes, oninput: e => { f.notes = e.target.value; } })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'mov-save', onclick: submit }, 'Registrar')));
  }

  /* ----- Movimientos ----- */
  function describe(mv) {
    const cl = mv.clientId ? clientById(mv.clientId) : null;
    switch (mv.type) {
      case 'cobro': return 'Cobro · ' + (cl ? cl.name : '') + (mv.shipping ? ' (incluye envío ' + C.formatMoney(mv.shipping) + ')' : '') + (mv.toCredit ? ' · ' + C.formatMoney(mv.toCredit) + ' a favor' : '') + (!mv.settled ? ' · se acredita el ' + fmtDate(mv.settleDate) : '');
      case 'egreso': return X.FAMILIES[mv.family].label + ' · ' + mv.detail;
      case 'retiro': case 'aporte': { const p = (state.partners || []).find(x => x.id === mv.partnerId); return X.TYPES[mv.type] + ' · ' + (p ? p.name : ''); }
      case 'transferencia': return 'De ' + accName(mv.fromAccountId) + ' a ' + accName(mv.toAccountId);
      case 'credito': return 'Saldo a favor · ' + (cl ? cl.name : '') + ' · ' + (mv.notes || '');
      case 'aplicacion': return 'Uso de saldo a favor · ' + (cl ? cl.name : '');
      case 'devolucion': return 'Devolución de dinero · ' + (cl ? cl.name : '');
      case 'ajuste': return mv.notes || 'Ajuste de arqueo';
      default: return mv.type;
    }
  }
  function signedAmount(mv) {
    if (mv.type === 'cobro' || mv.type === 'aporte') return mv.amount;
    if (mv.type === 'ajuste') return mv.amount;
    if (mv.type === 'transferencia' || mv.type === 'credito' || mv.type === 'aplicacion') return 0;
    return -mv.amount;
  }

  function cajaMovimientos() {
    const [f, to] = periodRange(period);
    const list = (state.movements || []).filter(m => m.date >= f && m.date <= to).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    return h('section', { class: 'card' }, periodPicker(render),
      list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Movimiento'), h('th', null, 'Cuenta'), h('th', { class: 'r' }, 'Importe'), h('th', null, ''))),
        h('tbody', null, list.map(mv => {
          const sa = signedAmount(mv);
          const closed = X.isClosed(state, mv.date);
          return h('tr', null, h('td', { class: 'num small' }, fmtDate(mv.date)), h('td', null, describe(mv)),
            h('td', { class: 'small' }, mv.type === 'transferencia' ? '—' : mv.accountId ? accName(mv.accountId) : '—'),
            h('td', { class: 'r' }, sa === 0 ? money(mv.amount) : h('span', { class: sa < 0 ? 'neg' : 'pos' }, sa < 0 ? '−' : '+', money(Math.abs(sa)))),
            h('td', { class: 'r' },
              mv.type === 'cobro' && !mv.settled ? h('button', { type: 'button', class: 'icon', onclick: () => { if (apply(X.settleCobro(state, mv.id, today()))) toast('Marcado como acreditado'); } }, 'Acreditado') : null,
              closed ? h('span', { class: 'tag' }, 'Cerrado') : confirming === 'mv-' + mv.id
                ? h('span', { class: 'row', style: 'gap:4px;justify-content:flex-end' }, h('button', { type: 'button', class: 'icon danger solid', onclick: () => { confirming = null; if (apply(X.deleteMovement(state, mv.id))) toast('Movimiento borrado'); } }, 'Borrar'), h('button', { type: 'button', class: 'icon', onclick: () => { confirming = null; render(); } }, 'No'))
                : h('button', { type: 'button', class: 'icon', 'aria-label': 'Borrar movimiento', onclick: () => { confirming = 'mv-' + mv.id; render(); } }, '×')));
        })))) : h('div', { class: 'empty' }, h('p', null, 'No hay movimientos en este período.')));
  }

  /* ----- Deudores y saldo a favor ----- */
  function cajaDeudores() {
    const d = X.debtors(state, today());
    const cr = X.creditors(state);
    const bucketPill = b => h('span', { class: 'pill ' + (b === 'al dia' ? 'pill-ok' : b === 'atrasada' ? 'pill-warn' : 'pill-bad') }, b === 'al dia' ? 'Al día' : b === 'atrasada' ? t('overdue') : 'Muy atrasada');
    const go = id => { clientUI = { mode: 'ficha', id }; location.hash = '#clientas'; };
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, t('receivables')),
        h('div', { class: 'stats' }, statMoney('Total', d.total), statMoney('Hasta ' + d.overdueDays + ' días', d.buckets['al dia']), statMoney('De ' + (d.overdueDays + 1) + ' a ' + d.overdueDays * 2 + ' días', d.buckets.atrasada), statMoney('Más de ' + d.overdueDays * 2 + ' días', d.buckets['muy atrasada'])),
        d.list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
          h('thead', null, h('tr', null, h('th', null, 'Clienta'), h('th', { class: 'r' }, 'Debe'), h('th', { class: 'r' }, 'Remitos'), h('th', { class: 'r' }, 'Días'), h('th', null, 'Estado'))),
          h('tbody', null, d.list.map(x => { const c = clientById(x.clientId); return h('tr', { tabindex: '0', onclick: () => go(x.clientId), onkeydown: e => { if (e.key === 'Enter') go(x.clientId); } },
            h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, money(x.debt)), h('td', { class: 'r num' }, String(x.remitos)), h('td', { class: 'r num' }, String(x.days)), h('td', null, bucketPill(x.bucket))); })))) : h('p', { class: 'muted' }, 'Nadie te debe plata.')),
      h('section', { class: 'card' }, h('h3', null, t('credit')),
        cr.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'list clickable' },
          h('thead', null, h('tr', null, h('th', null, 'Clienta'), h('th', { class: 'r' }, 'A favor'))),
          h('tbody', null, cr.map(x => { const c = clientById(x.clientId); return h('tr', { tabindex: '0', onclick: () => go(x.clientId) }, h('td', null, c ? c.name : '—'), h('td', { class: 'r' }, money(x.credit))); })))) : h('p', { class: 'muted' }, 'Ninguna clienta tiene saldo a favor.')));
  }

  /* ----- Arqueo y cierre ----- */
  function cajaArqueo() {
    const u = cajaUI;
    const accId = u.arqAcc || 'acc_efectivo';
    const d = u.arqDate || today();
    const expected = X.balances(state, d).list.find(x => x.account.id === accId);
    const counted = C.parseMoney(u.arqCounted);
    const diff = counted == null || !expected ? null : C.round2(counted - expected.balance);
    // Último domingo cumplido
    const t0 = new Date(today() + 'T12:00:00'); const dow = (t0.getDay() + 6) % 7; const lastSun = new Date(t0); lastSun.setDate(t0.getDate() - dow - 1);
    const sunIso = C.isoDate(lastSun);
    return h('div', { class: 'stack', style: 'gap:16px' },
      h('section', { class: 'card' }, h('h3', null, t('cashCount')),
        h('p', { class: 'muted small' }, 'Contá la plata y cargá cuánto hay. Si no coincide, la diferencia queda registrada como ajuste.'),
        accountChips(accId, id => { cajaUI = { ...u, arqAcc: id }; render(); }, 'arq-acc'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'arq-date' }, 'Fecha', h('input', { id: 'arq-date', type: 'date', value: d, onchange: e => { cajaUI = { ...u, arqDate: e.target.value }; render(); } })),
          h('label', { class: 'field', for: 'arq-counted' }, 'Cuánto contaste', h('input', { id: 'arq-counted', type: 'text', inputmode: 'decimal', class: 'money', value: u.arqCounted || '', placeholder: '$ 0', oninput: e => { u.arqCounted = e.target.value; }, onchange: () => { cajaUI = { ...u }; render(); } }))),
        h('table', { class: 'list' }, h('tbody', null,
          h('tr', null, h('td', null, 'Debería haber'), h('td', { class: 'r' }, money(expected ? expected.balance : 0))),
          h('tr', null, h('td', null, 'Contaste'), h('td', { class: 'r' }, counted == null ? '—' : money(counted))),
          h('tr', null, h('td', null, h('strong', null, 'Diferencia')), h('td', { class: 'r' }, diff == null ? '—' : h('strong', { class: diff < 0 ? 'neg' : diff > 0 ? 'pos' : '' }, diff === 0 ? 'Coincide' : (diff > 0 ? 'Sobran ' : 'Faltan ') + C.formatMoney(Math.abs(diff))))))),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'arq-save', onclick: () => {
          const r = X.cashCount(state, { date: d, accountId: accId, counted: u.arqCounted });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; cajaUI = { tab: 'arqueo', arqAcc: accId }; set(r.state); toast(r.diff === 0 ? 'Arqueo registrado: coincide' : 'Arqueo registrado con diferencia de ' + C.formatMoney(r.diff));
        } }, 'Registrar arqueo')),
        (state.cashCounts || []).length ? h('details', { class: 'small' }, h('summary', null, 'Arqueos anteriores'), h('table', { class: 'list' }, h('tbody', null, state.cashCounts.slice().reverse().slice(0, 20).map(a => h('tr', null, h('td', { class: 'num' }, fmtDate(a.date)), h('td', null, accName(a.accountId)), h('td', { class: 'r' }, money(a.counted)), h('td', { class: 'r' }, a.diff === 0 ? 'Coincide' : C.formatMoney(a.diff))))))) : null),
      h('section', { class: 'card' }, h('h3', null, 'Cierre de semana'),
        h('p', { class: 'muted small' }, 'Cerrá la semana cuando ya la controlaste. Lo cerrado no se puede cargar, cambiar ni borrar sin reabrirlo.'),
        h('p', null, state.closedUntil ? ['Cerrado hasta el ', h('strong', null, fmtDate(state.closedUntil)), '.'] : 'Todavía no cerraste ninguna semana.'),
        h('div', { class: 'row' },
          !state.closedUntil || state.closedUntil < sunIso ? h('button', { type: 'button', class: 'primary', id: 'close-week', onclick: () => { if (apply(X.closeUntil(state, sunIso))) toast('Cerrado hasta el ' + fmtDate(sunIso)); } }, 'Cerrar hasta el domingo ' + fmtDate(sunIso)) : null,
          state.closedUntil ? (confirming === 'reopen'
            ? h('div', { class: 'confirm' }, h('strong', null, '¿Reabrir la última semana cerrada?'), h('span', { class: 'small' }, 'Queda registrado. En la versión en línea esto le avisa al dueño.'),
                h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger solid', onclick: () => { confirming = null; const d0 = new Date(state.closedUntil + 'T12:00:00'); d0.setDate(d0.getDate() - 6); if (apply(X.reopenFrom(state, C.isoDate(d0)))) toast('Semana reabierta'); } }, 'Sí, reabrir'), h('button', { type: 'button', onclick: () => { confirming = null; render(); } }, 'Cancelar')))
            : h('button', { type: 'button', class: 'danger', onclick: () => { confirming = 'reopen'; render(); } }, 'Reabrir la última semana')) : null)));
  }

  /* ----- Cuenta corriente en la ficha de la clienta ----- */
  function clientAccountCard(c) {
    const ca = X.clientAccount(state, c.id);
    const u = clientUI.ret;
    const policy = (state.policy && state.policy.refunds) || 'saldo';
    return h('section', { class: 'card' }, h('h3', null, 'Cuenta corriente'),
      h('div', { class: 'stats' }, statMoney('Compró', ca.purchased), statMoney('Debe', ca.debt), statMoney('A favor', ca.credit)),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', id: 'cli-cobrar', onclick: () => { cobroForm = newCobro(c.id); cajaUI = { tab: 'cobrar' }; location.hash = '#caja'; focusLater('cob-amount'); } }, 'Registrar un cobro'),
        ca.credit && ca.debt ? h('button', { type: 'button', onclick: () => { if (apply(X.applyCredit(state, { date: today(), clientId: c.id }))) toast('Saldo a favor aplicado'); } }, 'Usar saldo a favor') : null,
        !u ? h('button', { type: 'button', id: 'cli-devol', onclick: () => { clientUI = { ...clientUI, ret: { amount: '', reason: '', refund: policy === 'dinero', accountId: null, date: today() } }; render(); } }, 'Registrar devolución') : null),
      u ? h('div', { class: 'card flat', style: 'background:var(--surface-2)' }, h('strong', null, 'Devolución de mercadería'),
        h('p', { class: 'small muted' }, policy === 'saldo' ? 'Tu negocio no devuelve dinero: el importe queda como saldo a favor para la próxima compra.' : policy === 'dinero' ? 'Tu negocio devuelve el dinero.' : 'Elegí si queda a favor o se devuelve la plata.'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field', for: 'ret-amount' }, 'Importe de lo devuelto', h('input', { id: 'ret-amount', type: 'text', inputmode: 'decimal', class: 'money', value: u.amount, oninput: e => { u.amount = e.target.value; } })),
          h('label', { class: 'field', for: 'ret-reason' }, 'Motivo', h('input', { id: 'ret-reason', type: 'text', value: u.reason, placeholder: 'Talle, color, falla…', oninput: e => { u.reason = e.target.value; } }))),
        policy === 'ambas' ? h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(!u.refund), onclick: () => { u.refund = false; render(); } }, 'Queda a favor'), h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(u.refund), onclick: () => { u.refund = true; render(); } }, 'Devolver la plata')) : null,
        u.refund ? [h('span', { class: 'small', style: 'font-weight:600' }, '¿De qué cuenta sale?'), accountChips(u.accountId, id => { u.accountId = id; render(); }, 'ret-acc')] : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', id: 'ret-save', onclick: () => {
          const r = X.registerReturn(state, { date: u.date, clientId: c.id, amount: u.amount, reason: u.reason, refund: u.refund, accountId: u.accountId });
          if (!r.ok) { flash = { kind: 'error', text: r.error }; render(); return; }
          flash = null; clientUI = { mode: 'ficha', id: c.id }; set(r.state); toast(u.refund ? 'Devolución registrada' : 'Saldo a favor registrado');
        } }, 'Registrar'), h('button', { type: 'button', onclick: () => { clientUI = { mode: 'ficha', id: c.id }; render(); } }, 'Cancelar'))) : null);
  }

  /* ---------- Render ---------- */
  function render() {
    const active = document.activeElement;
    const focusId = active && active.id;
    const sel = focusId && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
    let view;
    if (!state.setupDone) view = state.setupStep > 0 ? viewSetup() : viewWelcome();
    else view = viewShell();
    root.replaceChildren(view);
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* nada */ } }
    }
  }
  window.addEventListener('hashchange', () => { flash = null; confirming = null; render(); scrollTop(); if (focusPickerSoon) { focusPickerSoon = false; focusLater('client-search'); } });
  render();
})();
