/*
 * Cadelo — datos fiscales del negocio y de los socios, igual que en Rentabilidad Real
 * (mismos nombres y misma escala), para que en el combo se carguen una sola vez.
 *
 * Cadelo no estima impuestos: registra lo que se paga de verdad. Lo que sí hace es
 * usar lo que entra a las cuentas para avisar cuándo un socio monotributista se
 * acerca al tope de su categoría. Es una estimación de gestión, a verificar con el contador.
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloFiscal = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  // Mismas opciones y mismos códigos que Rentabilidad Real.
  const REGIMENES = {
    monotributo: { label: 'Monotributo', hint: 'Pago una cuota fija por mes', usesIva: false },
    ri: { label: 'Responsable Inscripto', hint: 'Facturo con IVA, a mi nombre', usesIva: true },
    sociedad: { label: 'Sociedad', hint: 'SRL, SA o SAS: facturo con IVA', usesIva: true },
    nose: { label: 'No sé', hint: 'Lo podés completar más adelante', usesIva: false },
  };

  const IIBB = {
    local: 'Porcentaje de lo que vendo',
    convenio: 'Convenio Multilateral',
    unificado: 'Unificado con el monotributo',
    fijo: 'Cuota fija',
    exento: 'Exento',
  };

  // Escala de monotributo copiada de Rentabilidad Real (src/motor/escala.ts).
  // ATENCIÓN: valores del Excel V03 del proyecto ("ARCA categorías vigentes, verificado
  // el 24/11/2026"). A verificar en https://www.arca.gob.ar/monotributo/categorias.asp
  const ESCALA_FUENTE = 'Excel V03 del proyecto, a verificar con ARCA';
  const ESCALA = [
    ['A', 12009410.45, 49527.18, 49527.18], ['B', 17595182.74, 56379.08, 56379.08], ['C', 24670494.31, 66020.12, 64530.58],
    ['D', 30628651.43, 84612.93, 82564.81], ['E', 36028231.33, 119811.45, 108267.51], ['F', 45151659.41, 150784.21, 129930.65],
    ['G', 53995798.87, 230312.94, 158815.05], ['H', 81924660.37, 522706.68, 317895.01], ['I', 91699761.9, 963747.86, 474992.78],
    ['J', 105012519.2, 1167299.76, 580793.69], ['K', 126610838.75, 1614446.04, 702103.24],
  ].map(([categoria, tope12m, cuotaServicios, cuotaProductos]) => ({ categoria, vigenteDesde: '2026-08-01', vigenteHasta: '2027-01-31', tope12m, cuotaServicios, cuotaProductos }));

  // Autónomos por categoría (copiado de Rentabilidad Real, src/motor/general.ts). A verificar con ARCA.
  const AUTONOMOS = [['I', 79782.2], ['II', 111693.38], ['III', 159563.0], ['IV', 255300.69], ['V', 351037.07]]
    .map(([categoria, mensual]) => ({ categoria, mensual, vigenteDesde: '2026-11-15', vigenteHasta: null }));

  /* ---------- Tablas fiscales con vigencia, listas para actualizarse solas ----------
   * En la versión en línea, el servidor revisa ARCA y manda un "paquete de actualización".
   * Cadelo lo valida y lo agrega con su fecha de corte: lo anterior sigue calculando con
   * los valores viejos y lo posterior con los nuevos. Misma estructura que Rentabilidad Real.
   */
  // Jurisdicciones. "unificado": adherida al Monotributo Unificado (se paga junto con la cuota de ARCA).
  const PROVINCIAS = [
    ['BA', 'Buenos Aires', true], ['CABA', 'CABA', true], ['CAT', 'Catamarca', true], ['CHA', 'Chaco', true], ['CHU', 'Chubut', false],
    ['COR', 'Córdoba', true], ['CRR', 'Corrientes', false], ['ER', 'Entre Ríos', true], ['FOR', 'Formosa', false], ['JUJ', 'Jujuy', true],
    ['LP', 'La Pampa', false], ['LR', 'La Rioja', false], ['MZA', 'Mendoza', true], ['MIS', 'Misiones', false], ['NQN', 'Neuquén', true],
    ['RN', 'Río Negro', true], ['SAL', 'Salta', true], ['SJ', 'San Juan', true], ['SL', 'San Luis', false], ['SC', 'Santa Cruz', true],
    ['SF', 'Santa Fe', false], ['SE', 'Santiago del Estero', false], ['TDF', 'Tierra del Fuego', true], ['TUC', 'Tucumán', false],
  ].map(([codigo, nombre, unificado]) => ({ codigo, nombre, unificado }));

  // Ingresos Brutos del régimen simplificado, importe mensual por categoría (servicios / venta de bienes).
  // Relevado el 05/12/2026 de fuentes secundarias que coinciden entre sí — A VERIFICAR en cada organismo.
  // Buenos Aires: tabla de ARBA desde agosto 2026. CABA: Resolución AGIP 285/2026 (igual importe para servicios y bienes).
  // Otras provincias: todavía sin tabla confiable; el monto se carga a mano hasta que llegue por actualización.
  const IIBB_FUENTE = 'ARBA y AGIP (Res. 285/2026), relevado el 05/12/2026, a verificar';
  const iibbRows = (prov, filas) => filas.map(([categoria, servicios, productos]) => ({ provincia: prov, categoria, servicios, productos: productos == null ? servicios : productos, vigenteDesde: '2026-08-01', vigenteHasta: '2027-01-31' }));
  const IIBB_SIMPLIFICADO = [
    ...iibbRows('BA', [['A', 11505, 10010], ['B', 18720, 16275], ['C', 29260, 25450], ['D', 40685, 35380], ['E', 53850, 46820], ['F', 76250, 66300], ['G', 103490, 90000], ['H', 179010, 155660], ['I', 229420, 199505], ['J', 302140, 262730], ['K', 420750, 365870]]),
    ...iibbRows('CABA', [['A', 30025], ['B', 43990], ['C', 61675], ['D', 76570], ['E', 90070], ['F', 112880], ['G', 134990], ['H', 204810], ['I', 229250], ['J', 262530], ['K', 316525]]),
  ];

  const DEFAULT_TABLES = { version: '2026-11-24', fuente: ESCALA_FUENTE, monotributo: ESCALA, autonomos: AUTONOMOS, iibb: IIBB_SIMPLIFICADO, iibbFuente: IIBB_FUENTE };
  function tablesOf(state) { const t = state && state.fiscalTables; return t ? { ...DEFAULT_TABLES, ...t, iibb: t.iibb || DEFAULT_TABLES.iibb, iibbFuente: t.iibbFuente || DEFAULT_TABLES.iibbFuente } : DEFAULT_TABLES; }

  const isIso = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  function dayBefore(iso) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - 1); return C.isoDate(d); }

  // Valida un paquete: { version, fuente, vigenteDesde, monotributo?: [{categoria, tope12m, cuotaServicios, cuotaProductos}], autonomos?: [{categoria, mensual}] }
  function validateUpdate(u) {
    if (!u || typeof u !== 'object') return 'El paquete está vacío.';
    if (!isIso(u.vigenteDesde)) return 'Falta la fecha desde la que rige.';
    if (!u.fuente) return 'Falta la fuente de los valores.';
    if (!u.monotributo && !u.autonomos && !u.iibb) return 'El paquete no trae valores.';
    if (u.monotributo) {
      const cats = u.monotributo.map(r => r.categoria);
      if (cats.join('') !== 'ABCDEFGHIJK') return 'La escala de monotributo tiene que traer las categorías A a K en orden.';
      for (const r of u.monotributo) for (const k of ['tope12m', 'cuotaServicios', 'cuotaProductos']) if (!(typeof r[k] === 'number' && r[k] > 0)) return 'Valor inválido en la categoría ' + r.categoria + '.';
      for (let i = 1; i < u.monotributo.length; i++) if (u.monotributo[i].tope12m <= u.monotributo[i - 1].tope12m) return 'Los topes tienen que ir de menor a mayor.';
    }
    if (u.autonomos) for (const r of u.autonomos) if (!r.categoria || !(typeof r.mensual === 'number' && r.mensual > 0)) return 'Valor inválido en autónomos.';
    if (u.iibb) for (const t of u.iibb) {
      if (!PROVINCIAS.some(p => p.codigo === t.provincia)) return 'Provincia desconocida en Ingresos Brutos: ' + t.provincia + '.';
      if ((t.filas || []).map(r => r.categoria).join('') !== 'ABCDEFGHIJK') return 'Ingresos Brutos de ' + t.provincia + ': tienen que venir las categorías A a K en orden.';
      for (const r of t.filas) if (!(typeof r.servicios === 'number' && r.servicios >= 0) || !(typeof (r.productos == null ? r.servicios : r.productos) === 'number')) return 'Valor inválido en Ingresos Brutos de ' + t.provincia + ', categoría ' + r.categoria + '.';
    }
    return null;
  }

  function mergeRows(rows, nuevos, desde) {
    // Cierra lo que seguía vigente en la fecha de corte y agrega lo nuevo; lo que ya existía desde esa misma fecha se reemplaza.
    const kept = rows.filter(r => r.vigenteDesde < desde).map(r => (r.vigenteHasta === null || r.vigenteHasta >= desde) ? { ...r, vigenteHasta: dayBefore(desde) } : r);
    return [...kept, ...nuevos.map(r => ({ ...r, vigenteDesde: desde, vigenteHasta: null }))];
  }

  function applyTablesUpdate(state, u, { now = new Date().toISOString() } = {}) {
    const err = validateUpdate(u);
    if (err) return { ok: false, error: err };
    const cur = tablesOf(state);
    const next = {
      version: u.version || u.vigenteDesde, fuente: u.fuente,
      monotributo: u.monotributo ? mergeRows(cur.monotributo, u.monotributo, u.vigenteDesde) : cur.monotributo,
      autonomos: u.autonomos ? mergeRows(cur.autonomos, u.autonomos, u.vigenteDesde) : cur.autonomos,
      iibb: cur.iibb || [], iibbFuente: u.iibb ? u.fuente : cur.iibbFuente,
    };
    for (const t of u.iibb || []) {
      const otras = next.iibb.filter(r => r.provincia !== t.provincia);
      const deEsta = next.iibb.filter(r => r.provincia === t.provincia);
      next.iibb = [...otras, ...mergeRows(deEsta, t.filas.map(r => ({ provincia: t.provincia, categoria: r.categoria, servicios: r.servicios, productos: r.productos == null ? r.servicios : r.productos })), u.vigenteDesde)];
    }
    return { ok: true, state: { ...state, fiscalTables: next, log: [...(state.log || []), { at: now, what: 'Valores fiscales actualizados: rigen desde ' + u.vigenteDesde + ' (' + u.fuente + ')' }] } };
  }

  // Estado de las tablas para mostrar y avisar: versión, fuente y hasta cuándo valen.
  function tablesStatus(state, today = C.isoDate(new Date())) {
    const t = tablesOf(state);
    const rows = t.monotributo;
    const dayAfter = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 1); return C.isoDate(d); };
    const vig = rows.filter(r => r.vigenteDesde <= today && (r.vigenteHasta === null || r.vigenteHasta >= today));
    let until;
    if (vig.length) {
      // Sigue la cadena de vigencias: si ya llegó una actualización que empieza al día siguiente, la vigencia continúa.
      until = vig.some(r => r.vigenteHasta === null) ? null : vig.map(r => r.vigenteHasta).sort().pop();
      while (until) {
        const next = rows.filter(r => r.vigenteDesde === dayAfter(until));
        if (!next.length) break;
        until = next.some(r => r.vigenteHasta === null) ? null : next.map(r => r.vigenteHasta).sort().pop();
      }
    } else {
      const primera = rows.reduce((m, e) => (!m || e.vigenteDesde < m ? e.vigenteDesde : m), '');
      until = today < primera ? null : rows.reduce((m, e) => (e.vigenteHasta > m ? e.vigenteHasta : m), '') || null;
    }
    const days = until ? (new Date(until + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000 : null;
    return { version: t.version, fuente: t.fuente, vigenteHasta: until, vencida: !!until && until < today, porVencer: !!until && days >= 0 && days <= 30 };
  }

  function regimenDe(state) { return (state.business && state.business.fiscal) || null; }
  function usesIva(state) { const r = REGIMENES[regimenDe(state)]; return !!(r && r.usesIva); }
  function isMonotributo(state) { return regimenDe(state) === 'monotributo'; }
  // Cuentas con socio titular: solo monotributo con socios (cada uno factura con su monotributo).
  function accountsHaveOwner(state) { return isMonotributo(state) && state.business.socios === 'socios'; }

  // La escala vigente a una fecha; si no hay ninguna vigente, la última conocida (y se avisa).
  function escalaVigente(fecha, state) {
    const rows = tablesOf(state).monotributo;
    const v = rows.filter(e => e.vigenteDesde <= fecha && (e.vigenteHasta === null || e.vigenteHasta >= fecha));
    if (v.length) return { filas: v, vencida: false };
    // Antes de la primera tabla conocida: la más vieja, sin marcarla vencida.
    const primera = rows.reduce((m, e) => (!m || e.vigenteDesde < m ? e.vigenteDesde : m), '');
    if (fecha < primera) return { filas: rows.filter(e => e.vigenteDesde === primera), vencida: false };
    // Después de todo lo conocido: la última, marcada vencida (nunca da cero).
    const ultima = rows.reduce((m, e) => (e.vigenteHasta > m ? e.vigenteHasta : m), '');
    return { filas: rows.filter(e => e.vigenteHasta === ultima), vencida: true };
  }
  function categoria(cat, fecha, state) { return escalaVigente(fecha, state).filas.find(e => e.categoria === cat) || null; }
  function cuotaMonotributo(socio, fecha, state) {
    const c = categoria(socio.categoria, fecha, state);
    if (!c) return null;
    return socio.actividadFiscal === 'servicios' ? c.cuotaServicios : c.cuotaProductos;
  }

  // Ingresos Brutos simplificado de la tabla de la provincia, o null si no hay tabla para esa fecha.
  function iibbTabla(socio, fecha, state) {
    if (!socio || !socio.provincia || !socio.categoria) return null;
    const rows = (tablesOf(state).iibb || []).filter(r => r.provincia === socio.provincia && r.categoria === socio.categoria);
    if (!rows.length) return null;
    let r = rows.find(x => x.vigenteDesde <= fecha && (x.vigenteHasta === null || x.vigenteHasta >= fecha));
    if (!r) {
      const prim = rows.reduce((m, x) => (!m || x.vigenteDesde < m.vigenteDesde ? x : m), null);
      r = fecha < prim.vigenteDesde ? prim : rows.reduce((m, x) => (!m || x.vigenteHasta > m.vigenteHasta ? x : m), null);
    }
    return socio.actividadFiscal === 'servicios' ? r.servicios : r.productos;
  }
  function hasIibbTable(provincia, state) { return (tablesOf(state).iibb || []).some(r => r.provincia === provincia); }

  // Ingresos Brutos mensual fijo del socio: de la tabla si existe; si no, lo que cargó a mano.
  function cuotaIIBB(socio, fecha, state) {
    if (!socio || !['unificado', 'fijo'].includes(socio.regimenIIBB)) return null;
    const t = iibbTabla(socio, fecha, state);
    return t != null ? t : (socio.cuotaIIBBMensual == null ? null : socio.cuotaIIBBMensual);
  }

  // Lo que se paga por mes de monotributo: cuota nacional + Ingresos Brutos si está unificado (se paga junto, en ARCA).
  function pagoMensualMonotributo(socio, fecha, state) {
    const c = cuotaMonotributo(socio, fecha, state);
    if (c == null) return null;
    if (socio.regimenIIBB === 'unificado') { const ib = cuotaIIBB(socio, fecha, state); return ib == null ? null : C.round2(c + ib); }
    return c;
  }

  /* ---------- Socios ---------- */
  function blankSocio(name) {
    return { id: C.uid('soc'), name: C.cleanName(name), participacion: null, categoria: null, actividadFiscal: 'productos', regimenIIBB: 'local', provincia: null, alicuotaIIBB: null, cuotaIIBBMensual: null, facturacionPrevia: [] };
  }

  function normalizeSocio(p) { return { ...blankSocio(p.name), ...p }; }

  function setSocio(state, id, patch) {
    const s = (state.partners || []).find(x => x.id === id);
    if (!s) return { ok: false, error: 'No encontré ese socio.' };
    const n = { ...normalizeSocio(s) };
    if (patch.name != null) { const nm = C.cleanName(patch.name); if (!nm) return { ok: false, error: 'El nombre no puede quedar vacío.' }; n.name = nm; }
    if ('categoria' in patch) { if (patch.categoria && !ESCALA.some(e => e.categoria === patch.categoria)) return { ok: false, error: 'Categoría desconocida.' }; n.categoria = patch.categoria || null; }
    if (patch.actividadFiscal) n.actividadFiscal = patch.actividadFiscal === 'servicios' ? 'servicios' : 'productos';
    if (patch.regimenIIBB) { if (!IIBB[patch.regimenIIBB]) return { ok: false, error: 'Régimen de Ingresos Brutos desconocido.' }; n.regimenIIBB = patch.regimenIIBB; }
    if ('provincia' in patch) {
      const pr = PROVINCIAS.find(x => x.codigo === patch.provincia);
      if (patch.provincia && !pr) return { ok: false, error: 'Provincia desconocida.' };
      if (pr && n.regimenIIBB === 'unificado' && !pr.unificado) return { ok: false, error: pr.nombre + ' no tiene Monotributo Unificado: elegí «Cuota fija» o «Porcentaje».' };
      n.provincia = patch.provincia || null;
    }
    if ('alicuotaIIBB' in patch) {
      if (patch.alicuotaIIBB === '' || patch.alicuotaIIBB == null) n.alicuotaIIBB = null;
      else { const v = Number(String(patch.alicuotaIIBB).replace('%', '').replace(',', '.')); if (!Number.isFinite(v) || v < 0 || v > 20) return { ok: false, error: 'El porcentaje de Ingresos Brutos tiene que estar entre 0 y 20.' }; n.alicuotaIIBB = v / 100; }
    }
    if ('cuotaIIBBMensual' in patch) { const v = patch.cuotaIIBBMensual === '' ? null : C.parseMoney(patch.cuotaIIBBMensual); if (patch.cuotaIIBBMensual !== '' && v == null) return { ok: false, error: 'La cuota de Ingresos Brutos no se entiende.' }; n.cuotaIIBBMensual = v; }
    if ('participacion' in patch) {
      if (patch.participacion === '' || patch.participacion == null) n.participacion = null;
      else { const v = Number(String(patch.participacion).replace('%', '').replace(',', '.')); if (!Number.isFinite(v) || v <= 0 || v > 100) return { ok: false, error: 'La participación tiene que estar entre 1 y 100%.' }; n.participacion = v / 100; }
    }
    if ('facturacion12m' in patch) {
      // Como en Rentabilidad Real: se carga el total de los 12 meses y se reparte en partes iguales.
      if (patch.facturacion12m === '' || patch.facturacion12m == null) n.facturacionPrevia = [];
      else { const v = C.parseMoney(patch.facturacion12m); if (v == null || v < 0) return { ok: false, error: 'La facturación de 12 meses no se entiende.' }; n.facturacionPrevia = Array(12).fill(C.round2(v / 12)); }
    }
    return { ok: true, state: { ...state, partners: state.partners.map(x => x.id === id ? n : x) } };
  }

  function participationIssue(state) {
    const ps = state.partners || [];
    if (ps.length < 2 || ps.every(p => p.participacion == null)) return null;
    if (ps.some(p => p.participacion == null)) return 'Completá la participación de todos los socios, o dejala vacía en todos.';
    const sum = Math.round(ps.reduce((t, p) => t + p.participacion, 0) * 1000) / 10;
    return sum === 100 ? null : 'Las participaciones suman ' + String(sum).replace('.', ',') + '%: tienen que sumar 100%.';
  }

  function setAccountOwner(state, accountId, socioId) {
    if (socioId && !(state.partners || []).some(p => p.id === socioId)) return { ok: false, error: 'No encontré ese socio.' };
    return { ok: true, state: { ...state, accounts: state.accounts.map(a => a.id === accountId ? { ...a, titularId: socioId || null } : a) } };
  }

  /* ---------- Lo que entró a nombre de cada socio ---------- */
  function monthKey(d) { return d.slice(0, 7); }
  function addMonths(ym, k) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

  // Socio al que se le cuenta un cobro: solo -> el único socio; con socios -> titular de la cuenta.
  function socioOfAccount(state, accountId) {
    const ps = state.partners || [];
    if (state.business.socios !== 'socios') return ps[0] ? ps[0].id : null;
    const a = state.accounts.find(x => x.id === accountId);
    return a && a.titularId ? a.titularId : null;
  }

  // Facturación de los últimos 12 meses (incluido el mes de "today") por socio, según lo que entró a sus cuentas.
  function facturacion12m(state, today = C.isoDate(new Date())) {
    const ps = state.partners || [];
    const last = monthKey(today), first = addMonths(last, -11);
    const opening = monthKey(state.openingDate || today);
    const byS = new Map(ps.map(p => [p.id, 0]));
    let unassigned = 0;
    for (const mv of state.movements || []) {
      if (mv.type !== 'cobro') continue;
      const m = monthKey(mv.date);
      if (m < first || m > last) continue;
      const sid = socioOfAccount(state, mv.accountId);
      if (sid && byS.has(sid)) byS.set(sid, byS.get(sid) + mv.amount); else unassigned += mv.amount;
    }
    // Meses anteriores al arranque que todavía caen en la ventana de 12 meses: se toman de la facturación previa.
    let prevMonths = 0;
    for (let k = 0; k < 12; k++) if (addMonths(first, k) < opening) prevMonths++;
    return {
      unassigned: C.round2(unassigned),
      socios: ps.map(p => {
        const prev = (p.facturacionPrevia || []).slice(-prevMonths);
        const prevTotal = prevMonths ? prev.reduce((a, b) => a + b, 0) : 0;
        const missingPrev = prevMonths > 0 && prev.length < prevMonths;
        const cat = categoria(p.categoria, today, state);
        const total = C.round2(byS.get(p.id) + prevTotal);
        return { socioId: p.id, nombre: p.name, categoria: p.categoria, total, tope: cat ? cat.tope12m : null, usoTope: cat ? total / cat.tope12m : null, completo: !missingPrev };
      }),
    };
  }

  // Mismos avisos que Rentabilidad Real (sencillo y técnico).
  function alertasMonotributo(state, today = C.isoDate(new Date())) {
    if (!isMonotributo(state)) return [];
    const out = [];
    const esc = escalaVigente(today, state);
    const maximo = Math.max(...esc.filas.map(e => e.tope12m));
    const f = facturacion12m(state, today);
    for (const s of f.socios) {
      if (s.tope == null) continue;
      if (s.total > maximo) out.push({ nivel: 'atencion', codigo: 'monotributo_exclusion', sencillo: s.nombre + ' facturó en 12 meses más que el máximo permitido por el monotributo. Consultá con tu contador.', tecnico: s.nombre + ': facturación 12m ' + C.formatMoney(s.total) + ' supera el tope máximo de la escala (' + C.formatMoney(maximo) + '). Posible exclusión.' });
      else if (s.total > s.tope) out.push({ nivel: 'atencion', codigo: 'monotributo_recategorizar', sencillo: s.nombre + ' facturó más de lo que permite su categoría ' + s.categoria + '. Le corresponde recategorizarse.', tecnico: s.nombre + ': facturación 12m ' + C.formatMoney(s.total) + ' supera el tope de la categoría ' + s.categoria + ' (' + C.formatMoney(s.tope) + ').' });
      else if (s.usoTope >= 0.9) out.push({ nivel: 'observacion', codigo: 'monotributo_cerca_tope', sencillo: s.nombre + ' está cerca del límite de su categoría ' + s.categoria + ' (' + Math.round(s.usoTope * 100) + '%).', tecnico: s.nombre + ': uso del tope de categoría ' + s.categoria + ' al ' + (s.usoTope * 100).toFixed(1).replace('.', ',') + '%.' });
    }
    if (accountsHaveOwner(state) && f.unassigned > 0) out.push({ nivel: 'observacion', codigo: 'cuentas_sin_titular', sencillo: 'Entraron ' + C.formatMoney(f.unassigned) + ' en cuentas sin socio titular: no se cuentan para el tope de nadie.', tecnico: 'Cobros por ' + C.formatMoney(f.unassigned) + ' en cuentas sin titular: excluidos del cálculo de facturación 12m por socio.' });
    if (esc.vencida) out.push({ nivel: 'observacion', codigo: 'escala_vencida', sencillo: 'La escala de monotributo cargada ya no está vigente. Hay que actualizarla.', tecnico: 'Escala de monotributo vencida: se usa la última conocida.' });
    return out;
  }

  /* ---------- Detalle de impuestos para cargar pagos ---------- */
  // Botones de "qué impuesto pagaste", según cómo está inscripto (igual criterio que Rentabilidad Real).
  function taxOptions(state) {
    const r = regimenDe(state);
    if (r === 'monotributo') return ['Monotributo', 'Ingresos Brutos'];
    if (r === 'ri') return ['IVA', 'Ingresos Brutos', 'Ganancias', 'Autónomos', 'Impuesto al cheque'];
    if (r === 'sociedad') return ['IVA', 'Ingresos Brutos', 'Ganancias', 'Impuesto al cheque'];
    return ['Monotributo', 'IVA', 'Ingresos Brutos', 'Ganancias', 'Autónomos', 'Impuesto al cheque'];
  }

  return { PROVINCIAS, IIBB_FUENTE, iibbTabla, hasIibbTable, cuotaIIBB, pagoMensualMonotributo, REGIMENES, IIBB, ESCALA, ESCALA_FUENTE, AUTONOMOS, DEFAULT_TABLES, tablesOf, validateUpdate, applyTablesUpdate, tablesStatus, regimenDe, usesIva, isMonotributo, accountsHaveOwner, escalaVigente, categoria, cuotaMonotributo,
    blankSocio, normalizeSocio, setSocio, participationIssue, setAccountOwner, socioOfAccount, facturacion12m, alertasMonotributo, taxOptions };
});
