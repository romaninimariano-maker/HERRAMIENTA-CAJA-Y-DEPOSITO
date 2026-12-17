/*
 * Cadelo — Planillas modelo para importar (artículos, clientes, proveedores, remitos).
 * Arma un Excel con el logo y los colores de Cadelo, las columnas en el orden que Cadelo
 * lee y una hoja «Cómo completarla». Al importar, reconoce la planilla modelo y toma las
 * columnas directo, sin preguntar. Las celdas vacías no molestan: se carga lo que hay.
 * El armado del Excel recibe la biblioteca ExcelJS desde afuera (en la página se baja al usarla).
 */
(function (root, factory) {
  const req = n => (typeof require === 'function' ? require(n) : null);
  const api = factory(root.CadeloCore || req('./core.js'), root.CadeloTabular || req('./tabular.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CadeloModelos = api;
})(typeof self !== 'undefined' ? self : this, function (C, T) {
  'use strict';

  const NEGRO = 'FF000000', NARANJA = 'FFFF6B1A', BLANCO = 'FFFFFFFF', GRIS = 'FFF4F1EC', TINTA = 'FF160A02';
  const MARCA = 'Planilla modelo Cadelo';
  const PRIMERA_FILA = 5; // donde se pegan los datos

  // Cada columna: título (igual al que Cadelo busca), ancho, formato, qué poner y ejemplo.
  const KINDS = {
    articulos: {
      title: 'Artículos', file: 'Cadelo - planilla modelo de artículos.xlsx',
      cols: [
        { f: 'code', label: 'Código', w: 14, fmt: '@', help: 'Tu código interno del artículo. Si se repite, se completa el que ya está.', ex: 'TZ-001' },
        { f: 'name', label: 'Descripción', w: 34, help: 'Nombre del artículo, como lo querés ver en los remitos.', ex: 'Taza de cerámica blanca' },
        { f: 'barcode', label: 'Código de barras', w: 18, fmt: '@', help: 'El número del código de barras (EAN). Sirve para la pistola.', ex: '7790000000017' },
        { f: 'rubro', label: 'Rubro', w: 16, help: 'Categoría o familia. Si no existe, se crea.', ex: 'Bazar' },
        { f: 'supplier', label: 'Proveedor', w: 20, help: 'A quién se lo comprás. Si no existe, se crea.', ex: 'Cerámicas Ejemplo' },
        { f: 'size', label: 'Talle', w: 9, fmt: '@', help: 'Si corresponde (ropa, calzado).', ex: '' },
        { f: 'color', label: 'Color', w: 11, help: 'Si corresponde.', ex: 'Blanco' },
        { f: 'minStock', label: 'Stock mínimo', w: 13, fmt: '#,##0', help: 'Por debajo de esto, Cadelo te avisa.', ex: 5 },
        { f: 'maxStock', label: 'Stock máximo', w: 13, fmt: '#,##0', help: 'Lo máximo que querés tener.', ex: 40 },
        { f: 'qty', label: 'Cantidad en stock', w: 15, fmt: '#,##0', help: 'Cuántas unidades tenés hoy.', ex: 12 },
        { f: 'cost', label: 'Precio de costo', w: 15, fmt: '#,##0.00', help: 'Lo que te cuesta cada unidad. Solo el número, sin $.', ex: 1800 },
        { f: 'price', label: 'Precio de venta', w: 15, fmt: '#,##0.00', help: 'A cuánto la vendés. Solo el número, sin $.', ex: 3500 },
      ],
    },
    clientes: {
      title: 'Clientes', file: 'Cadelo - planilla modelo de clientes.xlsx',
      cols: [
        { f: 'code', label: 'Código', w: 12, fmt: '@', help: 'Tu número o código de cliente. Sirve para unir los remitos.', ex: 'C-104' },
        { f: 'name', label: 'Nombre', w: 30, help: 'Nombre y apellido o razón social.', ex: 'Lucía Inventada' },
        { f: 'phone', label: 'Teléfono', w: 16, fmt: '@', help: 'Con característica, sin 0 ni 15. Sirve para mandar por WhatsApp.', ex: '1100000000' },
        { f: 'email', label: 'Email', w: 26, help: 'Correo electrónico.', ex: 'lucia@ejemplo.com' },
        { f: 'address', label: 'Dirección', w: 30, help: 'Calle y número, para los envíos.', ex: 'Calle Falsa 123' },
        { f: 'locality', label: 'Localidad o zona', w: 20, help: 'Barrio, localidad o zona de reparto.', ex: 'Ciudad Ejemplo' },
      ],
    },
    proveedores: {
      title: 'Proveedores', file: 'Cadelo - planilla modelo de proveedores.xlsx',
      cols: [
        { f: 'extCode', label: 'Código', w: 12, fmt: '@', help: 'Tu código del proveedor, si usás uno.', ex: 'P-07' },
        { f: 'name', label: 'Nombre', w: 28, help: 'Nombre o razón social.', ex: 'Cerámicas Ejemplo' },
        { f: 'cuit', label: 'CUIT', w: 15, fmt: '@', help: 'Con o sin guiones.', ex: '30-00000000-0' },
        { f: 'phone', label: 'Teléfono', w: 16, fmt: '@', help: 'Con característica.', ex: '1100000000' },
        { f: 'email', label: 'Email', w: 26, help: 'Correo electrónico.', ex: 'ventas@ejemplo.com' },
        { f: 'alias', label: 'Alias', w: 18, help: 'Alias para transferirle.', ex: 'ceramicas.ejemplo' },
        { f: 'cbu', label: 'CBU o CVU', w: 24, fmt: '@', help: 'Los 22 números. Como texto, para que no se pierdan ceros.', ex: '0000000000000000000000' },
        { f: 'contact', label: 'Contacto', w: 18, help: 'Con quién hablás.', ex: 'Pedro Ficticio' },
        { f: 'address', label: 'Dirección', w: 28, help: 'Dónde queda.', ex: 'Av. Siempreviva 742' },
      ],
    },
    remitos: {
      title: 'Remitos', file: 'Cadelo - planilla modelo de remitos.xlsx',
      cols: [
        { f: 'date', label: 'Fecha', w: 12, fmt: 'dd/mm/yyyy', help: 'Día del remito (dd/mm/aaaa).', ex: '15/12/2026' },
        { f: 'number', label: 'Número de remito', w: 18, fmt: '@', help: 'El número del remito. Si ya está cargado, no se duplica.', ex: '0001-00000001' },
        { f: 'clientName', label: 'Nombre del cliente', w: 28, help: 'A quién se le hizo. Si no existe, se crea.', ex: 'Lucía Inventada' },
        { f: 'clientCode', label: 'Código de cliente', w: 16, fmt: '@', help: 'Si lo tenés, se une por código (más seguro que por nombre).', ex: 'C-104' },
        { f: 'units', label: 'Unidades', w: 11, fmt: '#,##0', help: 'Cantidad total de artículos del remito.', ex: 3 },
        { f: 'total', label: 'Importe total', w: 15, fmt: '#,##0.00', help: 'Importe final del remito. Solo el número, sin $.', ex: 10500 },
      ],
    },
  };

  // Columnas de cada planilla, con "obligatoria" según lo que pide cada importación.
  function columns(kind, fields) {
    const k = KINDS[kind]; if (!k) return [];
    return k.cols.map(c => ({ ...c, required: !!(fields && fields[c.f] && fields[c.f].required) }));
  }

  /* ---------- Reconocer la planilla modelo al importar ---------- */
  // Si la planilla es la modelo (lleva la marca arriba y los títulos tal cual), devuelve
  // las columnas directo. Si no, devuelve null y se usa la detección de siempre.
  function recognize(rows, kind, fields) {
    const N = s => C.normalizeText(s == null ? '' : String(s));
    const k = KINDS[kind]; if (!k || !rows) return null;
    const top = rows.slice(0, 4);
    if (!top.some(r => (r || []).some(v => N(v).includes(N(MARCA))))) return null;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const r = rows[i] || [];
      const cols = {};
      for (const c of k.cols) {
        const ci = r.findIndex(v => N(v) === N(c.label));
        if (ci >= 0) cols[c.f] = ci;
      }
      const need = Object.entries(fields || {}).filter(([, s]) => s.required).map(([f]) => f);
      if (Object.keys(cols).length >= 2 && need.every(f => cols[f] != null)) {
        const headers = r.map((v, idx) => ({ index: idx, label: v == null ? '' : String(v).trim() })).filter(h => h.label);
        return { ok: true, headerRow: i, columns: cols, headers, modelo: true };
      }
    }
    return null;
  }

  /* ---------- Armar el Excel (con ExcelJS) ---------- */
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const FONT = 'Calibri';

  function logoRow(ws, last, subtitle) {
    const r1 = ws.getRow(1); r1.height = 46;
    for (let c = 1; c <= last; c++) ws.getCell(1, c).fill = fill(NEGRO);
    const logo = ws.getCell(1, 1);
    logo.value = { richText: [
      { text: 'Ca', font: { name: FONT, size: 26, bold: true, color: { argb: BLANCO } } },
      { text: 'de', font: { name: FONT, size: 26, bold: true, color: { argb: NARANJA } } },
      { text: 'lo', font: { name: FONT, size: 26, bold: true, color: { argb: BLANCO } } },
    ] };
    logo.alignment = { vertical: 'middle', indent: 1 };
    if (last >= 3) ws.mergeCells(1, 1, 1, 2);
    const from = last >= 3 ? 3 : 2;
    const sub = ws.getCell(1, from);
    sub.value = MARCA + ' · ' + subtitle;
    sub.font = { name: FONT, size: 13, bold: true, color: { argb: NARANJA } };
    sub.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
    if (last > from) ws.mergeCells(1, from, 1, last);
    const r2 = ws.getRow(2); r2.height = 6;
    for (let c = 1; c <= last; c++) ws.getCell(2, c).fill = fill(NARANJA);
  }

  async function build(ExcelJS, kind, fields) {
    const k = KINDS[kind]; if (!k) throw new Error('No hay planilla modelo para «' + kind + '».');
    const cols = columns(kind, fields);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Cadelo'; wb.title = MARCA + ' · ' + k.title;
    const n = cols.length;

    /* Hoja 1: para pegar los datos */
    const ws = wb.addWorksheet(k.title, { views: [{ state: 'frozen', ySplit: PRIMERA_FILA - 1, showGridLines: true }], properties: { tabColor: { argb: NARANJA } }, pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    cols.forEach((c, i) => { const col = ws.getColumn(i + 1); col.width = c.w; if (c.fmt) col.numFmt = c.fmt; });
    logoRow(ws, n, k.title);
    const req = cols.filter(c => c.required).map(c => c.label);
    const tip = ws.getCell(3, 1);
    tip.value = 'Pegá tus datos desde la fila ' + PRIMERA_FILA + '. Obligatorio: ' + (req.join(', ') || '—') +
      ' (títulos en naranja). Lo que no tengas, dejalo vacío: Cadelo carga lo que esté completo. No cambies los títulos.';
    tip.font = { name: FONT, size: 10, italic: true, color: { argb: 'FF5A4A3A' } };
    tip.alignment = { vertical: 'middle', wrapText: true };
    ws.mergeCells(3, 1, 3, n);
    ws.getRow(3).height = 32;
    const head = ws.getRow(PRIMERA_FILA - 1); head.height = 24;
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      cell.value = c.label;
      cell.fill = fill(c.required ? NARANJA : NEGRO);
      cell.font = { name: FONT, size: 11, bold: true, color: { argb: c.required ? TINTA : BLANCO } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'medium', color: { argb: NARANJA } } };
      cell.note = (c.required ? 'Obligatoria. ' : 'Opcional. ') + c.help;
    });
    ws.autoFilter = { from: { row: PRIMERA_FILA - 1, column: 1 }, to: { row: PRIMERA_FILA - 1, column: n } };

    /* Hoja 2: cómo completarla */
    const hw = wb.addWorksheet('Cómo completarla', { views: [{ showGridLines: false }], properties: { tabColor: { argb: NEGRO } }, pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    [24, 14, 60, 26].forEach((w, i) => { hw.getColumn(i + 1).width = w; });
    logoRow(hw, 4, k.title);
    const pasos = [
      'Cómo completarla',
      '1. En la hoja «' + k.title + '», pegá tus datos desde la fila ' + PRIMERA_FILA + ' (una fila por ' + (kind === 'remitos' ? 'remito' : kind === 'articulos' ? 'artículo' : kind === 'clientes' ? 'cliente' : 'proveedor') + ').',
      '2. Respetá el orden de las columnas y no cambies los títulos. Si te falta un dato, dejá la celda vacía.',
      '3. Los importes van como número, sin $ ni puntos de miles escritos a mano (ej.: 3500 o 3500,50).',
      '4. Guardá el archivo y en Cadelo tocá «Elegir archivo» en la misma pantalla de importar.',
      '5. Cadelo reconoce esta planilla, te muestra cómo van a quedar y recién ahí importás.',
    ];
    pasos.forEach((t, i) => {
      const cell = hw.getCell(4 + i, 1); cell.value = t;
      cell.font = i === 0 ? { name: FONT, size: 15, bold: true, color: { argb: NEGRO } } : { name: FONT, size: 11 };
      hw.mergeCells(4 + i, 1, 4 + i, 4);
    });
    const t0 = 4 + pasos.length + 1;
    const th = hw.getRow(t0); th.height = 22;
    ['Columna', '¿Obligatoria?', 'Qué poner', 'Ejemplo'].forEach((t, i) => {
      const cell = th.getCell(i + 1); cell.value = t;
      cell.fill = fill(NEGRO); cell.font = { name: FONT, bold: true, color: { argb: NARANJA } };
      cell.alignment = { vertical: 'middle' };
    });
    cols.forEach((c, i) => {
      const row = hw.getRow(t0 + 1 + i);
      row.values = [c.label, c.required ? 'Sí' : 'No', c.help, c.ex === '' || c.ex == null ? '—' : c.ex];
      row.getCell(1).font = { name: FONT, bold: true };
      row.getCell(2).font = { name: FONT, bold: c.required, color: { argb: c.required ? 'FFC2410C' : 'FF6B6B6B' } };
      row.getCell(3).alignment = { wrapText: true, vertical: 'top' };
      if (typeof c.ex === 'number') row.getCell(4).numFmt = c.fmt || '#,##0';
      row.getCell(4).alignment = { horizontal: 'left' };
      if (i % 2 === 0) for (let j = 1; j <= 4; j++) row.getCell(j).fill = fill(GRIS);
    });
    const foot = hw.getCell(t0 + cols.length + 2, 1);
    foot.value = 'Los ejemplos son inventados. Esta hoja no se importa.';
    foot.font = { name: FONT, size: 10, italic: true, color: { argb: 'FF6B6B6B' } };
    hw.mergeCells(t0 + cols.length + 2, 1, t0 + cols.length + 2, 4);

    const buf = await wb.xlsx.writeBuffer();
    return { buffer: buf, file: k.file };
  }

  return { KINDS, MARCA, PRIMERA_FILA, columns, recognize, build };
});
