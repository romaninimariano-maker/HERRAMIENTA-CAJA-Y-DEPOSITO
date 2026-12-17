// Ayuda de Cadelo: preguntas frecuentes por área, con pasos cortos, foto y «Llevame ahí».
// Lógica sola (sin pantallas): el contenido, el buscador y qué ve cada usuario según sus permisos.
// Las fotos se sacan solas con tools/fotos-ayuda.js usando los «shots» de acá (datos inventados).
(function (root) {
  // Áreas de la ayuda, en el orden en que se muestran. «area» es el permiso que hace falta para verla.
  const SECTIONS = [
    { id: 'primeros', label: 'Primeros pasos', area: null },
    { id: 'remitos', label: 'Facturación', area: 'remitos' },
    { id: 'caja', label: 'Caja y cobros', area: 'caja' },
    { id: 'deposito', label: 'Depósito y envíos', area: 'deposito' },
    { id: 'logistica', label: 'Logística', area: 'logistica' },
  ];
  // Qué parte de la ayuda abre el «?» de cada pantalla.
  const ROUTE_SECTION = { remitos: 'remitos', caja: 'caja', deposito: 'deposito', logistica: 'logistica', inicio: 'primeros', configuracion: 'primeros', clientes: 'primeros' };

  // Fotos: «go» es a dónde lleva la app (mismo «Llevame ahí»), «prep» lo que escribe o toca después y «mark» lo que se resalta.
  const SHOTS = {
    'cfg-negocio': { go: 'cfg-negocio', mark: '#cfg-negocio' },
    'cfg-usuarios': { go: 'cfg-usuarios', mark: '#usr-new-open' },
    'cli-crear': { go: 'clientes', mark: '#client-search' },
    'rem-boton': { go: 'rem-list', mark: '#rem-new' },
    'rem-form': { go: 'rem-nuevo', mark: '#rem-client' },
    'rem-crear': { go: 'rem-nuevo', mark: '#rem-create' },
    'rem-sindesc': { go: 'rem-list', mark: '#al-sindesc' },
    'rem-detalle': { go: 'rem-detalle', mark: '#rem-fix' },
    'rem-anular': { go: 'rem-detalle', mark: '#rem-annul' },
    'rem-wa': { go: 'rem-detalle', mark: '#rem-wa' },
    'rem-descuento': { go: 'rem-nuevo', mark: '#rem-dk-monto' },
    'rem-carga': { go: 'rem-list', mark: '#rem-carga' },
    'rem-buscar': { go: 'rem-list', mark: '#rem-q' },
    'rem-importar': { go: 'rem-list', mark: '#rem-import' },
    'rem-devol': { go: 'rem-list', mark: '#rem-devol' },
    'caja-cobrar': { go: 'caja-cobrar', mark: '#cob-client' },
    'caja-envio': { go: 'caja-cobrar', prep: [['fill', '#cob-client', 'Prueba'], ['press', 'Enter']], mark: '#cob-ship-toggle' },
    'caja-acredita': { go: 'caja-cobrar', prep: [['fill', '#cob-client', 'Prueba'], ['press', 'Enter']], mark: '#cob-pending' },
    'caja-gasto': { go: 'caja-mov', mark: '#mk-proveedor' },
    'caja-transf': { go: 'caja-mov', mark: '#mk-transferencia' },
    'caja-deudores': { go: 'caja-deu', mark: '#tab-deudores' },
    'caja-reclamo': { go: 'caja-deu', mark: '#rc-card' },
    'caja-arqueo': { go: 'caja-arq', mark: '#arq-counted' },
    'caja-movs': { go: 'caja-movs', mark: '#tab-movimientos' },
    'dep-pend': { go: 'dep', mark: '#al-dep-pend' },
    'dep-armar': { go: 'dep-pend', mark: '#dep-open' },
    'log-nueva': { go: 'log', mark: '#log-new' },
    'log-cour': { go: 'log', mark: '#log-cour' },
  };

  // Cada pregunta: id, sección, título, palabras para encontrarla, pasos ({t: texto, shot: foto}) y «go» (Llevame ahí).
  const A = (id, sec, title, keys, steps, go, extra) => ({ id, sec, title, keys, steps: steps.map(s => typeof s === 'string' ? { t: s } : s), go: go || null, ...(extra || {}) });
  const ARTICLES = [
    // ---------- Primeros pasos ----------
    A('pp-negocio', 'primeros', 'Cargar los datos de tu negocio y tu logo', 'empezar inicio nombre logo negocio datos marca color',
      [{ t: 'Entrá a Configuración → «Tu negocio».', shot: 'cfg-negocio' }, 'Escribí el nombre y subí el logo: sale en los remitos y en la hoja de ruta.', 'Abajo elegís el color de la leyenda «Actualizado» y los días de los avisos.'],
      'cfg-negocio', { area: 'config' }),
    A('pp-cliente', 'primeros', 'Crear tu primer cliente', 'cliente clienta nuevo alta crear agregar ficha telefono direccion',
      [{ t: 'Entrá a Clientes y escribí el nombre en el buscador.', shot: 'cli-crear' }, 'Si no existe, tocá «＋ Crear …» y completá la ficha.', 'Cargá el teléfono: así los remitos y los reclamos salen directo por WhatsApp a su contacto.'],
      'clientes', { area: 'clientes' }),
    A('pp-remito', 'primeros', 'Hacer tu primer remito', 'primer remito factura venta vender',
      [{ t: 'Entrá a Facturación y tocá «Generar remito».', shot: 'rem-boton' }, 'Elegí el cliente, cargá unidades y total (o los artículos) y tocá «Generar remito».', 'Después lo mandás por WhatsApp o descargás la imagen.'],
      'rem-nuevo', { area: 'remitos' }),
    A('pp-cobro', 'primeros', 'Registrar tu primer cobro', 'primer cobro pago cobrar plata',
      [{ t: 'Entrá a Caja → «Cobrar».', shot: 'caja-cobrar' }, 'Elegí el cliente, el importe y en qué cuenta entró.', 'Tocá «Registrar cobro»: se reparte solo entre sus remitos, del más viejo al más nuevo.'],
      'caja-cobrar', { area: 'caja' }),
    A('pp-usuarios', 'primeros', 'Sumar usuarios y darles permisos', 'usuario usuarios empleado permiso permisos acceso clave equipo',
      [{ t: 'Entrá a Configuración → «Usuarios» y tocá «Nuevo usuario».', shot: 'cfg-usuarios' }, 'Poné el nombre con el que va a entrar.', 'En «Permisos» elegí para cada área: «No ve», «Ve» o «Modifica».', 'Cada uno entra con el mail del negocio, la clave y su usuario. Lo que hace queda firmado con su nombre.'],
      'cfg-usuarios', { area: 'config' }),

    // ---------- Facturación ----------
    A('rem-generar', 'remitos', 'Generar un remito', 'remito nuevo hacer crear generar factura venta numero',
      [{ t: 'En Facturación tocá «Generar remito».', shot: 'rem-boton' }, { t: 'Elegí el cliente y la fecha.', shot: 'rem-form' }, 'Elegí cómo cargarlo: «Rápido: unidades y total» o «Con detalle de artículos» (podés usar la pistola).', { t: 'Tocá «Generar remito». El número sale solo.', shot: 'rem-crear' }],
      'rem-nuevo'),
    A('rem-whatsapp', 'remitos', 'Mandar un remito por WhatsApp', 'mandar enviar whatsapp wsp wpp remito imagen clienta contacto',
      ['Abrí el remito (desde la lista o el buscador).', { t: 'Tocá «Enviar por WhatsApp»: se abre el chat de la clienta con el remito. Si no aparece el botón, falta el teléfono en su ficha.', shot: 'rem-wa' }, 'También podés «Descargar imagen» y mandarla a mano, y después tocar «Ya lo mandé de otra forma».'],
      'rem-list'),
    A('rem-sinenviar', 'remitos', 'Mandar los remitos que quedaron sin enviar', 'sin enviar pendientes mandar varios uno por uno remitos',
      [{ t: 'En Facturación, arriba en «Para atender», mirá «remitos sin enviar».', shot: 'rem-sindesc' }, 'Tocá «Mandarlos uno por uno».', 'En cada uno elegí «WhatsApp», «Descargar imagen» o «Ya lo mandé».'],
      'rem-list'),
    A('rem-corregir', 'remitos', 'Corregir un remito (también si ya lo mandaste)', 'corregir modificar cambiar editar error remito cantidad importe sacar articulo actualizado',
      ['Abrí el remito y tocá «Corregir».', { t: 'Cambiá unidades, total o artículos y poné el motivo.', shot: 'rem-detalle' }, 'Tocá «Guardar corrección». Si ya se lo habías mandado, el nuevo sale con la leyenda «Actualizado».', 'La corrección queda anotada en Reportes → Control.'],
      'rem-list'),
    A('rem-anular', 'remitos', 'Anular un remito', 'anular borrar eliminar cancelar remito baja',
      ['Abrí el remito y tocá «Anular».', { t: 'Escribí el motivo y la fecha, y tocá «Anular remito».', shot: 'rem-anular' }, 'Deja de contar en la deuda, en el stock y en las ventas. Queda anotado en Reportes → Control.'],
      'rem-list'),
    A('rem-descuento', 'remitos', 'Hacer un descuento', 'descuento rebaja porcentaje bonificar promo precio',
      ['En el remito, cada artículo tiene su % de descuento.', { t: 'Para un descuento al total, usá «Descuento»: en pesos o en %, con el motivo.', shot: 'rem-descuento' }, 'El total se recalcula solo.'],
      'rem-nuevo'),
    A('rem-cargas', 'remitos', 'Juntar pedidos en una carga antes del remito', 'carga cargas juntar acumular pedidos bolsa embolsar',
      [{ t: 'En Facturación tocá «Cargar».', shot: 'rem-carga' }, 'Elegí el cliente y sumá los artículos que va pidiendo.', '«Guardar carga» la deja abierta para seguir sumando. «Generar remito» la cierra.', 'La carga lleva número de remito desde el principio, para identificar la bolsa.'],
      'rem-carga'),
    A('rem-buscar', 'remitos', 'Buscar un remito o ver todos', 'buscar encontrar listado lista remitos todos numero cliente',
      [{ t: 'En Facturación escribí en el buscador el nombre del cliente o el número.', shot: 'rem-buscar' }, 'Con los botones de abajo filtrás por estado. «Ver todos» abre la lista completa.', '«Descargar varios» baja las imágenes de un rango de fechas.'],
      'rem-list'),
    A('rem-importar', 'remitos', 'Importar remitos desde Excel', 'importar excel planilla subir remitos',
      [{ t: 'En Facturación tocá «Importar desde Excel».', shot: 'rem-importar' }, 'Elegí el archivo. Si un remito ya estaba cargado, no se duplica.'],
      'rem-import'),
    A('rem-devolucion', 'remitos', 'Registrar una devolución o un cambio', 'devolucion devolver cambio cambiar talle saldo favor',
      [{ t: 'En Facturación tocá «Devolución o cambio».', shot: 'rem-devol' }, 'Elegí el cliente y el remito, y qué vuelve.', 'Resta de las ventas y del stock. Si queda plata a favor, se usa sola en el próximo remito.'],
      'rem-devol'),

    // ---------- Caja y cobros ----------
    A('caja-cobro', 'caja', 'Registrar un cobro', 'cobro cobrar pago pagar transferencia efectivo asentar plata entro',
      [{ t: 'En Caja tocá «Cobrar».', shot: 'caja-cobrar' }, 'Elegí el cliente, el importe, la fecha y la cuenta donde entró.', 'Tocá «Registrar cobro». Se reparte solo entre sus remitos.', 'Desde un remito también podés tocar «Asentar pago».'],
      'caja-cobrar'),
    A('caja-envio', 'caja', 'Cobro que incluye el envío', 'envio moto incluye costo envio despacho obligo cobro',
      [{ t: 'Al cobrar, tocá «Incluye envío» y poné cuánto es del envío.', shot: 'caja-envio' }, 'Después te ofrece armar el envío. Si no es el momento, tocá «Armar el envío después»: los pedidos quedan en Depósito.', 'Si te queda el aviso «Gestión sin terminar» arriba, podés tocar «Dejarlo para después».'],
      'caja-cobrar'),
    A('caja-acredita', 'caja', 'Cobro que se acredita después (tarjeta, Mercado Pago)', 'acredita despues tarjeta mercado pago comision plazo',
      [{ t: 'Al cobrar, tocá «Se acredita después».', shot: 'caja-acredita' }, 'Poné cuándo se acredita y la comisión.', 'La deuda del cliente baja en el momento; la plata entra a la cuenta el día que se acredita.'],
      'caja-cobrar'),
    A('caja-gasto', 'caja', 'Cargar un gasto o un pago a proveedor', 'gasto gastos pagar proveedor compra luz alquiler sueldo egreso salida',
      [{ t: 'En Caja tocá «Gasto u otro movimiento» y elegí el tipo.', shot: 'caja-gasto' }, 'Elegí el rubro, la cuenta de donde sale, el importe y la fecha.', 'Tocá «Registrar».'],
      'caja-mov'),
    A('caja-transferencia', 'caja', 'Pasar plata entre cuentas, retiros y aportes', 'transferencia pasar cuenta banco efectivo retiro socio aporte',
      [{ t: 'En Caja → «Gasto u otro movimiento» elegí «Transferencia», «Retiro» o «Aporte».', shot: 'caja-transf' }, 'Elegí las cuentas y el importe, y tocá «Registrar».', 'Una transferencia no es gasto: solo mueve la plata de un lado a otro.'],
      'caja-mov'),
    A('caja-deudores', 'caja', 'Ver quién te debe', 'deuda deudores deben debe cuenta corriente saldo atrasados',
      [{ t: 'En Caja tocá «Plata que te deben».', shot: 'caja-deudores' }, 'Arriba ves a los más atrasados. Con el buscador encontrás a un cliente.', 'Las cajitas separan por antigüedad.'],
      'caja-deu'),
    A('caja-reclamo', 'caja', 'Reclamar un pago por WhatsApp', 'reclamo reclamar avisar recordar mensaje deuda pago whatsapp amable firme',
      [{ t: 'En Caja → «Plata que te deben», mirá «Reclamos de pago».', shot: 'caja-reclamo' }, 'Tocá «Para avisar», elegí el tono (amable o firme) y el mensaje.', 'Tocá «Enviar»: se abre su WhatsApp. Queda en seguimiento hasta que pague o se anule el pedido.'],
      'caja-deu'),
    A('caja-arqueo', 'caja', 'Hacer el arqueo y el cierre de semana', 'arqueo contar plata cierre semana caja diferencia sobra falta',
      ['En Caja tocá «Arqueo y cierre».', { t: 'Elegí la cuenta, poné lo que contaste y tocá «Registrar arqueo». Si no coincide, te muestra la diferencia.', shot: 'caja-arqueo' }, 'Abajo podés cerrar la semana.'],
      'caja-arq'),
    A('caja-movimientos', 'caja', 'Ver los movimientos de plata', 'movimientos historial entradas salidas ver buscar',
      [{ t: 'En Caja tocá «Movimientos».', shot: 'caja-movs' }, 'Elegí el período y la cuenta. Con el buscador encontrás uno.'],
      'caja-movs'),

    // ---------- Depósito y envíos ----------
    A('dep-armar', 'deposito', 'Armar un envío', 'armar envio pedido despacho preparar paquete',
      [{ t: 'En Depósito tocá «Ver» en «pedidos sin entregar».', shot: 'dep-pend' }, { t: 'En la fila del cliente tocá «Armar envío».', shot: 'dep-armar' }, 'Elegí cómo sale (moto, correo, retira…) y la fecha.', 'Completá la preparación y el control, y tocá «Marcar listo para salir».'],
      'dep-pend'),
    A('dep-control', 'deposito', 'No me deja marcar el envío como listo', 'no deja listo bloqueado control preparo controlo bolsas unidades fisico',
      ['Arriba del botón te dice qué falta.', 'Hace falta: quién preparó, quién controló, bolsas, unidades contadas y «Control físico hecho».', 'Si falta pagar, marcá «Cobra en destino» o registrá el pago en Caja.'],
      'dep'),
    A('dep-cancelar', 'deposito', 'Cancelar un envío', 'cancelar envio anular no sale',
      ['Abrí el envío en Depósito.', 'Tocá «Cancelar envío», elegí el motivo y confirmá.', 'Los pedidos vuelven a «sin entregar».'],
      'dep'),
    A('dep-correo', 'deposito', 'Envío por correo o transporte', 'correo transporte andreani oca expreso salida costo',
      ['Con el envío listo, poné lo que pagás al correo y de qué cuenta sale.', 'Tocá «Confirmar salida»: el costo pasa a Caja como gasto de envío.', 'Cuando llegue, tocá «Marcar entregado».'],
      'dep'),
    A('dep-retira', 'deposito', 'El cliente lo retira en el local', 'retira local persona buscar entregado',
      ['Al armar el envío elegí que lo retira.', 'Cuando lo busque, tocá «Entregado en el local».', 'Si paga al retirar, registrá el cobro en Caja.'],
      'dep'),

    // ---------- Logística ----------
    A('log-hoja', 'logistica', 'Armar una hoja de ruta', 'hoja ruta moto mensajero recorrido salida',
      [{ t: 'En Logística elegí el mensajero y el día, y tocá «Abrir hoja de ruta».', shot: 'log-nueva' }, 'Marcá los envíos listos y tocá «Sumar a la hoja».', 'Cuando sale, tocá «Salió».'],
      'log'),
    A('log-mandar', 'logistica', 'Mandar la hoja al mensajero por WhatsApp', 'mandar hoja whatsapp mensajero moto imagen',
      ['Con la hoja en la calle, usá «Enviar» o «Descargar imagen».', 'Se abre el WhatsApp del mensajero si tiene el teléfono cargado.'],
      'log'),
    A('log-rendir', 'logistica', 'Rendir la hoja de la moto', 'rendir rendicion liquidar moto cobro trajo diferencia',
      ['Abrí la hoja en la calle y tocá «Rendir».', 'Marcá qué se entregó, cuánto cobró y cuánto trajo.', 'Su pago y lo cobrado pasan solos a Caja, y los envíos quedan entregados.'],
      'log'),
    A('log-mensajeros', 'logistica', 'Cargar mensajeros y tarifas', 'mensajero mensajeros tarifa precio zona moto alta',
      [{ t: 'En Logística tocá «Mensajeros y tarifas».', shot: 'log-cour' }, 'Cargá nombre, precio y teléfono, y las tarifas por zona.'],
      'log-cour'),
  ];

  // Sin tildes, minúsculas, solo letras y números.
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set('a al como con cuando de del donde el en es hago hacer hay la las lo los me mi no o para por que quiero se si su un una y yo puedo tengo'.split(' '));
  // Palabras que la gente usa distinto.
  const SYN = { wsp: 'whatsapp', wpp: 'whatsapp', whatsap: 'whatsapp', guasap: 'whatsapp', factura: 'remito', facturar: 'remito', borrar: 'anular', eliminar: 'anular', editar: 'corregir', modificar: 'corregir', pago: 'cobro', pagos: 'cobro', debe: 'deuda', deben: 'deuda', clienta: 'cliente', clientas: 'cliente', clientes: 'cliente', remitos: 'remito', envios: 'envio', despacho: 'envio', moto: 'mensajero' };
  const words = s => norm(s).split(' ').filter(w => w && !STOP.has(w)).map(w => SYN[w] || w);
  const stem = w => w.length > 4 ? w.replace(/(es|s)$/, '') : w;

  // Busca en las preguntas dadas. Devuelve las que tienen algo que ver, de más a menos.
  function search(q, list) {
    const qs = words(q).map(stem);
    if (!qs.length) return [];
    const scored = (list || ARTICLES).map(a => {
      const tw = words(a.title).map(stem), kw = words(a.keys).map(stem), sw = words(a.steps.map(s => s.t).join(' ')).map(stem);
      let score = 0, hits = 0;
      for (const w of qs) {
        const inT = tw.some(x => x === w || (w.length >= 4 && x.startsWith(w)));
        const inK = kw.some(x => x === w || (w.length >= 4 && x.startsWith(w)));
        const inS = sw.some(x => x === w || (w.length >= 4 && x.startsWith(w)));
        if (inT || inK || inS) hits++;
        score += (inT ? 3 : 0) + (inK ? 2 : 0) + (inS ? 1 : 0);
      }
      return { a, score: score + (hits === qs.length ? 5 : 0) - (a.sec === 'primeros' ? 1 : 0), hits };
    }).filter(x => x.hits > 0 && x.hits >= (qs.length <= 2 ? qs.length : Math.ceil(qs.length * 0.6)));
    return scored.sort((x, y) => y.score - x.score).map(x => x.a);
  }

  // Lo que puede ver un usuario: can(area) dice si tiene permiso (al menos «Ve»).
  function visible(can) {
    const ok = a => { const sec = SECTIONS.find(s => s.id === a.sec); const area = a.area || (sec && sec.area); return !area || can(area); };
    return ARTICLES.filter(ok);
  }
  // Si lo que busca está en un área que no tiene habilitada, dice cuál (para que pida acceso).
  function hiddenMatch(q, can) {
    const vis = new Set(visible(can).map(a => a.id));
    const a = search(q).find(x => !vis.has(x.id));
    if (!a || search(q, visible(can)).length) return null;
    const sec = SECTIONS.find(s => s.id === a.sec);
    return a.area === 'config' ? 'Configuración' : sec ? sec.label : null;
  }
  const sections = can => SECTIONS.filter(s => !s.area || can(s.area));
  const sectionFor = route => ROUTE_SECTION[route] || null;
  const byId = id => ARTICLES.find(a => a.id === id) || null;
  const shotsOf = a => a.steps.map(s => s.shot).filter(Boolean);

  // Pregunta anotada (sin datos de clientes): solo lo que escribió el usuario, dónde estaba y en qué aparato.
  function question(text, { route, device, user } = {}) {
    const t = String(text || '').trim().slice(0, 500);
    if (t.length < 3) return null;
    return { question: t, route: route || null, device: device || null, user_name: user || null, at: new Date().toISOString() };
  }
  // Mensaje armado para WhatsApp de soporte.
  const waText = (text, { business, user } = {}) => 'Hola, soy ' + (user || 'un usuario') + (business ? ' de ' + business : '') + '. Tengo una duda con Cadelo: ' + String(text || '').trim();

  const api = { SECTIONS, SHOTS, ARTICLES, norm, search, visible, hiddenMatch, sections, sectionFor, byId, shotsOf, question, waText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CadeloAyuda = api;
})(typeof window !== 'undefined' ? window : globalThis);
