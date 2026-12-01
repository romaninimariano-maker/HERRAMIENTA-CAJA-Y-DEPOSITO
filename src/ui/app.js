/* Cadelo — pantallas. Toda la lógica de cálculo vive en CadeloCore (src/logic). */
(function () {
  'use strict';
  const C = window.CadeloCore;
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
    { id: 'clientas', label: 'Clientas', stage: 2 },
    { id: 'remitos', label: 'Remitos', stage: 3 },
    { id: 'caja', label: 'Caja', stage: 4 },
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
      h('a', { href: '#' + m.id, 'aria-current': route === m.id ? 'page' : null, class: m.stage ? 'soon' : null },
        h('span', null, m.label), m.stage ? h('span', { class: 'tag' }, 'Etapa ' + m.stage) : null));
    const views = { inicio: viewHome, tablero: viewBoard, configuracion: viewConfig };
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
      ['Generar remito', 'Llega en la etapa 3'],
      ['Cargar un cobro', 'Llega en la etapa 4'],
      ['Buscar una clienta', 'Llega en la etapa 2'],
      b.ships !== false ? ['Armar envíos del día', 'Llega en la etapa 5'] : ['Cargar un gasto', 'Llega en la etapa 4'],
    ];
    return h('div', { class: 'page' },
      h('div', { class: 'hello' }, logoBox('logo'),
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'muted', style: 'text-transform:capitalize' }, longDate()), h('h1', null, greeting() + ', ' + (b.name || 'bienvenido') + '.'))),
      h('p', { class: 'muted', style: 'max-width:60ch' }, 'Esta es la pantalla de bienvenida: no muestra números, por si alguien está mirando. Los números están en el Tablero.'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#tablero', style: 'background:var(--accent);color:var(--accent-ink);border-color:var(--accent)' }, 'Ver tablero →')),
      h('section', { class: 'stack' }, h('h2', null, 'Accesos rápidos'),
        h('div', { class: 'quick' }, actions.map(([a, s]) => h('button', { type: 'button', disabled: true }, a, h('span', null, s))))),
      h('div', { class: 'msg info' }, 'Demo en construcción. Esta es la etapa 1: configuración del negocio, cuentas y saldos. Las demás secciones se van habilitando por etapas.'));
  }

  function viewBoard() {
    const hidden = state.ui.hideAmounts;
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Tablero'), h('h1', null, t('accounts'))),
        h('button', { type: 'button', id: 'eye', 'aria-pressed': String(hidden), onclick: () => set({ ...state, ui: { ...state.ui, hideAmounts: !hidden } }) }, hidden ? 'Mostrar montos' : 'Ocultar montos')),
      h('section', { class: 'card' },
        h('div', { class: 'row between' }, h('span', { class: 'muted' }, 'Total en todas las cuentas'), h('span', { class: 'small muted' }, 'Desde el ' + state.openingDate.split('-').reverse().join('/'))),
        h('div', { class: 'big-total' }, money(C.totalOpening(state))),
        h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
          h('thead', null, h('tr', null, h('th', null, 'Cuenta'), h('th', null, 'Tipo'), h('th', { class: 'r' }, 'Saldo'))),
          h('tbody', null, state.accounts.map(a => h('tr', null, h('td', null, h('strong', null, a.name)), h('td', { class: 'muted' }, C.ACCOUNT_TYPES[a.type].label),
            h('td', { class: 'r' }, a.opening == null ? h('span', { class: 'muted small' }, 'Sin cargar') : money(a.opening)))))))),
      state.accounts.some(a => a.opening == null) ? h('div', { class: 'msg warn' }, 'Hay cuentas sin saldo inicial. ', h('a', { href: '#configuracion' }, 'Completalas en Configuración'), '.') : null,
      h('p', { class: 'muted small' }, 'Por ahora el tablero muestra los saldos iniciales. Con Caja (etapa 4) se suman cobros, gastos, deudores y alertas.'));
  }

  function viewSoon(m) {
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'eyebrow' }, 'Etapa ' + m.stage), h('h1', null, m.label))),
      h('div', { class: 'soon-box' }, h('h3', null, 'Esta sección llega en la etapa ' + m.stage), h('p', { class: 'muted' }, 'Lo que vas a poder hacer:'), h('ul', null, (SOON[m.id] || []).map(x => h('li', null, x)))));
  }

  function viewConfig() {
    const sections = C.stepsFor(state).map(s => h('section', { class: 'card', id: 'cfg-' + s.id }, h('h2', null, s.title), h('p', { class: 'muted small' }, LEADS[s.id]), blocks[s.id]()));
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
  window.addEventListener('hashchange', () => { flash = null; confirming = null; render(); scrollTop(); });
  render();
})();
