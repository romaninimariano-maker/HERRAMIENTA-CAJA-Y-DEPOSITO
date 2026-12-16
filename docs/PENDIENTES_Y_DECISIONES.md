# Pendientes y decisiones

## 🚧 Avance de la Demo Cadelo

Link: https://claude.ai/artifact/UexyeCsiJkiigbfHheBxxH (privado)

| Etapa | Contenido | Estado |
|---|---|---|
| 1 | Bienvenida, configuración inicial, cuentas, saldos, respaldo | ✅ Lista |
| 2 | Clientas: importar desde Excel, repetidas, ficha, buscador | ✅ Lista |
| 3 | Remitos: importar, generar propios, anular | ✅ Lista |
| 4 | Caja: cobros, gastos, retiros, pases, saldo a favor, deudores, arqueo, cierre | ✅ Lista |
| 5 | Depósito y Logística: envíos con control y bloqueos, mensajeros y tarifario, hoja de ruta, rendición de la moto | ✅ Lista |
| 6 | Tablero con alertas y exportar a Excel para el contador | ✅ Lista |
| 7 | Correcciones de la prueba del 05/12 (áreas A a G de `docs/NOTAS_PRUEBA_05-12-2026.md`), con menú Reportes y clave para ver los números | ✅ Lista |

| 8 | Escalones (Caja / + Depósito y Logística / + Stock) con pantalla escondida de habilitación y aviso "¿Querés sumar…?" | ✅ Lista |
| 9 | Proveedores: ficha, cuenta corriente con vencimientos, pagos, importar | ✅ Lista |
| 10 | Stock: rubros, artículos con costo y precio de venta, pistola de código, conteo, importar | ✅ Lista |
| 11 | Compras por artículo: pago contado o a cuenta, recepción en el depósito, aviso de costo cambiado | ✅ Lista |
| 12 | Remitos con artículos (descuentan stock; anular y devolver lo reponen) | ✅ Lista |
| 13 | Órdenes de trabajo: presupuesto por WhatsApp, materiales que salen del stock, remito al terminar; insumos chicos | ✅ Lista |
| 14 | Reporte de rentabilidad bruta (por artículo, rubro, proveedor y cliente) y valor de la mercadería | ✅ Lista |
| 15 | Sueldos precargados con "desde qué mes", adelantos descontados, sueldos que faltan pagar; socios: Pago sueldo o Retiro de ganancias | ✅ Lista |
| 16 | Corregir remitos (propios e importados), devoluciones que restan ventas (si debe, se descuentan de lo más viejo), resumen de cuenta por WhatsApp, saldo a favor aplicado solo en el remito nuevo y con vencimiento, cambios, talle y color | ✅ Lista |
| 17 | Traer las planillas de Excel de caja y de despacho (Configuración → Traer mis planillas): remitos, cobros, otros caja, anulaciones, envíos que ya salieron, saldos iniciales por mes y saldo de hoy igual al resumen (con ajuste a la vista si no da); fechas mal tipeadas corregidas; volver a subirlas solo suma lo nuevo | ✅ Lista |

**Próximo paso:** que Mariano y Carolina prueben las etapas 8 a 16 en el teléfono. Después, lo que quedó para más adelante de la prueba: pedidos → factura (la parte de remito ya está: ver 9y), arranque guiado con importación (nota 8), permisos por usuario (nota 15, versión en línea), envío automático de remitos (nota 25, versión en línea).

_Última actualización: 14/12/2026_

## ⏳ Pendientes

### ⭐ Importantes
00000. **Guardar los datos de la demo en la nube** (13/12/2026): hoy los datos quedan solo en el navegador donde se cargan; si se cambia de navegador o de aparato, se usa una ventana de incógnito o se borra el historial, se pierden (pasó con lo cargado de El Baúl). Mientras tanto: cargar siempre en la misma compu y navegador, en ventana normal, y bajar el respaldo (Configuración → Respaldo) cada vez que se carga bastante. Ver opciones para guardarlo en la nube ya en la demo, teniendo en cuenta que van a ser datos reales de El Baúl (privacidad; sin cifrado de punta a punta, decisión 37). Proponer antes de construir.
0000a. **Revisar lo que marca la importación de las planillas** (14/12/2026): al subirlas, Cadelo muestra en «Para revisar» los remitos de octubre que figuran sin pagar solo en la planilla de despacho (quedan como deuda), los remitos sin importe (entran en $ 0, completarlos con «Corregir») y los ajustes para igualar los saldos con la planilla (ver si falta cargar algo de ese mes, y confirmar el cobro con fecha mal tipeada). El detalle con números queda solo en la pantalla, no en este archivo (repositorio público).
0000b. **Revisar los pagos «cobro excedido» de la planilla** (14/12/2026): hay pagos anotados de más a remitos ya cobrados (la planilla los marca «COBRO EXCEDIDO»). En Cadelo quedan como saldo a favor y se descuentan de la deuda. Mariano los revisa contra el banco; si fue un error de carga, se corrige el pago.
0000c. **Revisión de diferencias de las planillas: 16/12/2026 con Mariano.** El detalle con nombres e importes está en el Word «Diferencias planillas El Baúl» (privado, no se sube acá). Son 7 puntos: pagos anotados de más, clientas con saldo descontado de la deuda, remitos de octubre impagos solo en despacho, remitos sin importe, un despachado sin fecha, dos fechas corregidas y los ajustes de saldo al 02/12.
0000e. **Envío automático de remitos por WhatsApp** (16/12/2026): que se manden solos al generarse. Necesita la versión en la nube (Vercel + Supabase), cuenta de WhatsApp Business API de Meta con número verificado, un mensaje modelo aprobado por Meta y tiene costo por mensaje. Idea: que no salgan en el acto sino con un botón «Mandar todos» después de revisar. Mariano: se usa más desde la compu; se ve cuando esté la nube. Mientras tanto quedó propuesto (no hecho) «Copiar y abrir WhatsApp»: copia la imagen y abre el chat, se pega con Ctrl+V.
0000f. **Varias personas cargando a la vez en la misma cuenta** (16/12/2026): hoy una cuenta se puede abrir en todos los aparatos que se quiera (compu, celu, tablet) y todos ven lo mismo. Pero si dos aparatos cargan al mismo tiempo, el segundo que guarda ve «Cambios desde otro aparato» y tiene que elegir con cuáles datos seguir: los otros se pierden, no se mezclan solos. Para que varias personas carguen a la vez sin pisarse (por ejemplo, una en el depósito y otra en caja), hay que guardar cada cosa por separado (cada remito, cobro, envío) en lugar de todo junto. Va con la versión comercial y con «Usuarios y permisos» (punto 6). Proponer antes de construir.
000. **Pasarle a Rentabilidad Real el upgrade de Ingresos Brutos por provincia** (05/12/2026): elegir provincia (con botones; en "Unificado" solo las 14 adheridas), importe de Ingresos Brutos automático por categoría y provincia, total mensual a pagar en ARCA (monotributo + Ingresos Brutos), tablas con vigencia dentro del mismo paquete de actualización (`iibb: [{ provincia, filas }]`), y el campo para escribir el monto solo cuando la provincia todavía no tiene tabla. En Cadelo: `src/logic/fiscal.js` (`PROVINCIAS`, `iibbTabla`, `cuotaIIBB`, `pagoMensualMonotributo`).
0000. **Completar las tablas de Ingresos Brutos simplificado de las demás provincias.** Hoy están Buenos Aires (ARBA) y CABA (AGIP Res. 285/2026), relevadas de fuentes secundarias y a verificar. Córdoba: las fuentes no coinciden (falta la tabla oficial completa de la Res. Normativa 36/2026). Faltan Catamarca, Chaco, Entre Ríos, Jujuy, Mendoza, Neuquén, Río Negro, Salta, San Juan, Santa Cruz y Tierra del Fuego (unificado) y las provincias con cuota fija propia. Mientras no estén, se carga el monto a mano.
00. **Módulo Sueldos: cómo tiene que funcionar** (definido el 05/12/2026; ✅ hecho en la demo, etapa 15):
   - **Diferencia de fondo con Rentabilidad Real:** RR trabaja con totales (se carga un resumen del período); es un producto aparte para quien ya tiene su sistema y está conforme. Cadelo trabaja el detalle: cada operación se imputa en su momento y trae lo precargado. Por eso Cadelo puede armar solo lo que necesita RR.
   - **Sueldos de empleados y de socios, precargados**, igual que los gastos fijos: en Caja, "Pago sueldo" → se elige la persona → trae el sueldo precargado (se puede corregir) → entra a la caja. Cuenta solo lo pagado de verdad y se ve qué sueldos faltan pagar en el mes. Si un sueldo cambia, se carga "desde qué mes" sin tocar los meses anteriores (como RR: `sueldosAnteriores: [{ hasta: "AAAA-MM", sueldo }]`, ver `src/motor/semana.ts`).
   - **Socios:** al tocar a la persona, Cadelo ya sabe que es dueño, qué porcentaje tiene y qué sueldo tiene. Dos opciones: **Pago sueldo** (trae el sueldo precargado) o **Retiro de ganancias** (se escribe a mano cuánto sacó).
   - **Retiro de ganancias** — palabra sencilla; técnica: **distribución de utilidades** (en una sociedad anónima se llaman **dividendos**; si se retira antes de cerrar el balance anual es un **anticipo** o **retiro a cuenta de utilidades**). No se precarga: depende del mes y de cómo vienen las ganancias. Se puede hacer mensual, cada dos meses o cuando se decida.
   - Se mantienen los adelantos de sueldo por persona, descontados al pagar el sueldo (decisión 14).
0. **Valores de ARCA actualizados solos** (escala de monotributo, autónomos y demás tablas fiscales), compartidos por Cadelo y Rentabilidad Real:
   - El sistema revisa las fuentes oficiales y, cuando hay un cambio, carga los montos nuevos **con su fecha de vigencia** (corte): lo anterior a esa fecha sigue calculando con los valores viejos y lo posterior con los nuevos.
   - Una sola fuente de datos para las dos herramientas, así no hay que actualizarlas por separado.
   - Aviso a los usuarios cuando cambian los valores, y aviso interno si una tabla vence sin actualizarse (hoy la escala vence el 31/01/2027).
   - Para la versión en línea: necesita servidor (no se puede hacer desde la demo). Definir si se revisa ARCA automáticamente o si se carga a mano con aviso; ARCA no ofrece estos valores de forma oficial para sistemas, así que habría que leer sus páginas y validar cada cambio antes de aplicarlo.
   - **Ya anotado en los pendientes de Rentabilidad Real** (03/12/2026).
   - **Preparado en Cadelo:** las tablas (monotributo y autónomos) tienen fecha de vigencia y aceptan un "paquete de actualización" que se valida y se agrega con su fecha de corte, sin cambiar los cálculos de fechas anteriores (`src/logic/fiscal.js`: `applyTablesUpdate`, `tablesStatus`). Falta el servidor que revise ARCA y mande ese paquete.

1. **Estructura comercial:** ¿dos productos (Rentabilidad Real + Caja, Depósito y Logística) más un combo, o un solo sistema con módulos? Ver `docs/comercial/Estrategia_comercial_y_precios.docx`.
2. **Rentabilidad Real:** ¿pago único ($59.900 propuesto) o suscripción baja ($9.900 por mes)?
3. **Precios de los planes:** propuesta de $19.900 / $29.900 / $59.900 / $109.900 por mes.
4. **Ofertas de lanzamiento:** sugerencia de socios fundadores + prueba de 30 días + pago anual.
5. **Nombre de la empresa** y nombre de cada producto.
6. **Usuarios y permisos:** cuántas personas por negocio, qué roles y qué ve cada uno.
7. ~~**Cifrado de punta a punta, detalle**~~ — ya no aplica: se decidió no cifrar de punta a punta (decisión 37, 13/12/2026). Queda pendiente: cómo funciona sin señal.
7a. **Para más adelante en Stock:** escanear el código con la cámara del teléfono (hoy funciona con pistola) e imprimir etiquetas con código de barras. Y en el escalón 2 (sin stock), la "lista simple de productos" para elegir renglones del remito (todavía no está hecha).
7b. ✅ (hecho: órdenes de trabajo, etapa 13) **Stock para servicios** (mecánico, gasista, reparación de equipos): ver cómo funciona un stock de repuestos y materiales que se usan en cada trabajo (no se revenden en un remito). Diseñarlo junto con el stock de productos, para tener los dos tipos desde el arranque.
7c. **Control de envío de productos digitales** (para Cadelo Caja sola, emprendedores digitales que no despachan): ver si hace falta algo para controlar la entrega de lo digital.
7d. **Resultado bruto y neto en el Resumen** (05/12/2026): sumar al Resumen el resultado bruto y el neto del período. Neto: a la ganancia bruta (ventas menos costo de lo vendido) restarle lo que salió de Caja en gastos fijos, sueldos, envíos e impuestos. Es lo que calcula Rentabilidad Real, pero armado solo con el detalle de Cadelo, sin cargar totales a mano. **Decidido:** los retiros de ganancias (dividendos) **no se restan** de la rentabilidad: se retiró porque hubo ganancia. El Resumen muestra el resultado neto completo y, aparte, "de esa ganancia, los socios retiraron $X; quedó en el negocio $Y". Los retiros sí impactan en la plata de Caja. El sueldo de un socio sí es gasto (se resta). Falta definir el período.
8. **Stock semanal:** queda cubierto por el conteo de stock del escalón Stock (se cuenta, se ve la diferencia y se ajusta con motivo).

### Para consultar afuera
9. **Contador:** categoría fiscal propia (monotributo, responsable inscripto o sociedad) según la facturación esperada; Ingresos Brutos.
10. **Abogado:** términos y condiciones, política de privacidad, Ley 25.326 de Protección de Datos Personales.

### Para mandar o completar
11. **Excel original de Zoologic**, sin retocar, para armar la importación automática.
12. **Ideas nuevas de Mariano**, para tenerlas en cuenta antes de diseñar la base.
13. **Verificar precios** de la competencia y de los servicios en las páginas oficiales antes de publicar.
14. **Repositorio público:** evaluar pasarlo a privado.

### Próximo paso propuesto
15. Propuesta de **primera versión (prototipo)**: qué incluye, en qué orden y qué queda para después. Recién con el "arrancá" se empieza a construir.

---

## ✅ Decisiones tomadas

### Producto
1. La herramienta es de **Caja, Depósito y Logística**, apoyada sobre una **base común**: clientas, remitos, cuentas, configuración y alertas.
2. **Carga madre única de remitos:** fecha, número, clienta, unidades e importe. Se carga una sola vez y la usan todos los sectores. Puede importarse de Zoologic o de otro Excel, o cargarse a mano. Cualquier frecuencia de carga (diaria, por ciclos, semanal).
3. **Remitos manuales** generados por la app, con la marca (logo y nombre) del negocio.
4. **Anulación única:** se anula una vez sobre el remito, impacta en todo el sistema y queda registrada en cada sector.
5. **Cuenta corriente de cada clienta:** concentra deuda, pagos y saldo a favor.
   - Un pago puede cubrir varios remitos: se imputa del más viejo al más nuevo y el último queda con el saldo pendiente.
   - Señas: cobro sin remito, queda como saldo a favor y se aplica sola al remito nuevo.
6. **Devoluciones configurables:** solo saldo a favor, solo devolución de dinero, o las dos. Plazos (cambios y pedidos guardados) configurables. Si el remito de Zoologic ya trae el descuento por devolución, la app solo marca el saldo a favor como usado.
7. **Continuidad:** el saldo inicial se carga una sola vez; no se "reinicia" cada mes.
8. **Todo configurable:** cuentas (solo Efectivo tiene nombre fijo), responsables, medios de envío, puntos de retiro, rubros, tarifas y alertas.
9. **Condición fiscal** del negocio (monotributo, responsable inscripto, sociedad), cargada al inicio. **Define cómo se trata el IVA:** si es monotributista, el IVA no impacta y se usa el total; si es responsable inscripto, se guarda el importe sin IVA y el IVA por separado.
9a. **Datos fiscales iguales a Rentabilidad Real** (mismos códigos y misma escala de monotributo): inscripción Monotributo / Responsable Inscripto / Sociedad / No sé; solo o con socios; por socio monotributista: categoría, actividad, Ingresos Brutos y lo facturado en los 12 meses previos (opcional).
9a2. **Cuentas:** en Responsable Inscripto y Sociedad son de la empresa (sin titular). En monotributo con socios, cada cuenta tiene un socio titular: lo que entra ahí cuenta como facturación de ese socio, para conciliar y para el aviso de tope de categoría.
9a3. **Cadelo no liquida impuestos:** registra lo pagado (con botones por tipo según el régimen, y SIRCREB aparte) y avisa topes de monotributo. Las estimaciones (Ganancias, saldo de IVA) quedan en Rentabilidad Real.
9b. **"Importar desde Excel", nunca "desde Zoologic":** cada cliente usa su propio sistema. La importación acepta cualquier formato de Excel (.xls viejo o .xlsx, con encabezados, filas vacías, totales y columnas en cualquier orden), reconoce las columnas por nombre y, si no, pregunta con botones.
9c. **Pensada primero para la computadora:** el uso principal va a ser desde la compu, sin dejar de funcionar bien en el celular.
9e. **Buscador de clientas automático** en toda la app: se escriben unas letras y aparecen las coincidencias (nombre en cualquier orden, sin importar mayúsculas ni acentos, también por código o teléfono). Si no existe, se crea en el momento; antes avisa si hay una parecida para no duplicar. Pensado para quien carga todo a mano.
9d. **Lenguaje a elección: sencillo o técnico.** Cada usuario elige cómo se le muestran los textos (por ejemplo, "plata que te deben" o "cuentas por cobrar"). Cambia solo las palabras y las explicaciones, nunca los cálculos. Se puede cambiar en cualquier momento.

9f. **Cadelo en escalones que se suman** (05/12/2026), un solo desarrollo:
   - **1. Caja** (sola): cuentas, cobros, pagos, gastos fijos, sueldos, socios, proveedores, clientes y cuenta corriente. Alcanza, por ejemplo, para un emprendedor digital sin depósito, sin stock y sin despachos.
   - **2. Caja + Depósito y Logística:** suma remitos (importados o creados), preparación, control, envíos, mensajeros y hoja de ruta. Los renglones del remito pueden ir sin detalle (solo total y unidades) o libres (descripción, cantidad y precio, o elegidos de una lista simple de productos), sin contar stock.
   - **3. + Stock:** el stock es la madre. Artículo por artículo: a quién se le compra, cantidades, precio de costo y ahí mismo se arma el precio de venta; de ahí sale la rentabilidad bruta. Compras suman, remitos restan, conteo de stock con ajuste y motivo.
   - **Depósito y Logística no se vende solo:** siempre se suma a Caja.
   - El remito es siempre el mismo; solo cambia de dónde salen los renglones. Sumar Stock más adelante no rompe los remitos viejos.
9g. **Lo habilitamos nosotros según el contrato,** no lo elige el usuario: si compró Cadelo Caja, solo le aparece Caja. Lo no contratado se puede ver bloqueado y, al tocarlo, aparece "¿Querés sumar Stock? Contactate con…". Se puede ir habilitando más después.

9h. **Stock: rubros, proveedores y artículos** (05/12/2026): se cargan rubros; en cada rubro, sus proveedores y artículos. El proveedor es opcional en el artículo (no impide la carga); si se carga, se elige con el buscador o se crea en el momento con todos sus datos.
9j. **Todo se trabaja desde Cadelo** (05/12/2026): una vez que un remito está en Cadelo (propio o importado), se corrige en Cadelo. "Corregir remito" mantiene el número, se puede hasta que la mercadería sale (después es devolución), devuelve al stock lo que se saca, ajusta la cuenta del cliente (lo pagado de más queda a favor) y deja la historia. Si se reimporta, no pisa lo corregido y lo informa.
9k. **Devoluciones y saldo a favor** (05/12/2026): lo devuelto entra al stock al precio al que se vendió (del remito) y queda a favor; resta de las ventas y de la rentabilidad (en la fecha de la devolución). En Caja no entra ni sale plata. En el remito nuevo el saldo viene aplicado solo, con "Aceptar" para revisar (o "No aplicar"); se usa solo para ese remito y lo que sobra sigue a favor. Remito, imagen y WhatsApp muestran "Saldo a favor aplicado" y "A pagar". Vencimiento a elección del negocio (no vence / 30 / 60 / 90 días): aviso 5 días antes; vencido se puede dar de baja o respetar. Tablero: "Les debés $X en mercadería a clientes".
9m. **Devolución cuando el cliente debe** (06/12/2026): si debe, la devolución se descuenta de su deuda, empezando por el remito más viejo (igual que los pagos: así no queda colgado lo viejo). Solo si no debe (o si sobra) queda saldo a favor, que se descuenta solo del próximo remito. En Caja no se mueve plata. **Resumen de cuenta** para mandar por WhatsApp (ficha del cliente y Caja → Deudores): remitos que debe con fecha, total, lo descontado, lo que falta y los días; pagos y devoluciones; total que debe y alias. Si está al día, lo dice.
9n. **Nunca debe y tiene a favor a la vez** (14/12/2026): si un cliente tiene las dos cosas, Cadelo descuenta solo el saldo a favor de la deuda, empezando por el remito más viejo, cada vez que algo cambia y al abrir. La ficha muestra una sola cosa: Debe, A favor o Al día. Se sacaron "No aplicar en este remito" y "Usar saldo a favor". No mueve plata de las cuentas.
9o. **Pistola y stock en cero** (14/12/2026): la pistola elige el artículo apenas el código coincide, termine con Enter, con Tab o sin nada, y sin importar mayúsculas, puntos o guiones; si el código no está cargado, lo avisa. En Stock → Artículos, abajo, «Empezar el stock de cero» borra artículos, rubros, movimientos, conteos y compras (con su pago o deuda al proveedor), con confirmación; no toca remitos ni clientes.
9p. **Código en el remito** (15/12/2026): cada renglón con artículo lleva su código (el de la pistola; si no tiene, el de Cadelo), en la carga, en el remito y en la imagen. En Remitos se busca también por código.
9q. **Totales en Stock** (15/12/2026): la lista de artículos muestra el código cargado (pistola o a mano; si no hay, el de Cadelo), el total a costo y el total a venta de cada artículo (stock × precio) y una fila de totales de lo que se está viendo (sirve por rubro).
9r. **Descargar en Excel o imagen** (15/12/2026): en Stock y en los reportes (Ventas, Clientes, Rentabilidad bruta, Proveedores, Caja «Dónde tenés la plata» y Deudores) hay «Descargar: Excel / Imagen (JPG)». Baja lo que se está viendo (período y filtros), con fila de totales; la imagen lleva logo, nombre y fecha (hasta 300 renglones; para más, el Excel).
9s. **Remitos en la ficha del cliente con su estado de pago** (15/12/2026): Pagado (verde), Debe $X (rojo, no pagó nada), Falta $X (naranja, pagó una parte) o Anulado; columna Pagado y filtro Todos / Con deuda / Pagados. Primero fecha y número, total y estado, para que en el celu se vea sin deslizar.
9t. **Se ve en qué Cadelo estás** (15/12/2026): la versión con datos reales dice «Cadelo Baúl · datos reales» con franja verde arriba; la de prueba dice «Cadelo de prueba · no cargues datos reales» con franja naranja. La de datos reales se arma con `--edition "Cadelo Baúl"` (además de `--seed` y `--patches`).
9u. **Rubro en la compra de mercadería desde Caja** (15/12/2026): en Caja → Gasto u otro movimiento → «Compra de mercadería» el rubro es obligatorio (mismos rubros de Stock; se puede crear uno nuevo ahí). Solo en esa opción por ahora. Se ve en Movimientos, en el Resumen («Compras de mercadería por rubro») y en el Excel para el contador. Las compras viejas quedan como «Sin rubro».
9v. **Rubro para toda la planilla al importar artículos** (15/12/2026): en Stock → Importar desde Excel aparece «¿De qué rubro son todos?» con botones de los rubros cargados (y «Rubro nuevo»). El que se toca se aplica a todos los artículos del archivo. Si no se elige, se usa la columna de rubro de la planilla, si la tiene.
9w. **Números de arriba en Stock según el filtro** (15/12/2026): al tocar un rubro (o proveedor) las unidades, valor a costo, valor a venta y ganancia bruta muestran solo eso, con el cartel «Rubro: X». Con «Todos» vuelve al total. Los avisos de stock bajo siguen siendo de todo el stock.
9x. **Stock mínimo y máximo, Reposición y Más vendidos** (15/12/2026): cada artículo tiene mínimo y máximo (en la ficha, de a muchos por rubro en Stock, o desde columnas «Stock mínimo»/«Stock máximo» del Excel). En Stock: columna Estado (Sin stock rojo, Bajo el mínimo naranja, Bien, Sobre el máximo azul) y botones para filtrar. Reporte «Reposición»: lo que está en el mínimo o menos, cuánto pedir para llegar al máximo y su costo, por proveedor. Reporte «Más vendidos»: los 10 más vendidos (por unidades o por pesos) y los 10 que más ganancia bruta en pesos dejan, con margen; por período y rubro. Solo cuenta remitos hechos con artículos. Todo con Excel y JPG.
9y. **Cargas por ciclo** (15/12/2026): en Remitos → «Cargar» se van sumando artículos a un cliente en varios días (una sola carga abierta por cliente; cada renglón guarda su día). Al terminar: «Guardar carga» o «Generar remito». El stock baja al cargar (queda apartado); no es deuda hasta generar el remito. Lista «Cargas abiertas» en Remitos, aviso en la ficha del cliente y en el Tablero cuando pasa los días (general en Configuración → avisos, 15 por defecto; o propio de cada cliente en su ficha). Si se intenta un remito común a un cliente con carga abierta, avisa.
9z. **Reportes agrupados** (16/12/2026): Cómo está el negocio (Tablero) · Plata (Resumen de caja, Deudores, Impuestos) · Ventas y clientes (Ventas, Clientes, Más vendidos) · Ganancia (Rentabilidad bruta) · Mercadería (Reposición, Proveedores) · Entregas (Envíos). Deudores se sumó como reporte.
10a. **Remitos más simples** (16/12/2026): la lista no se muestra de entrada (solo al buscar, filtrar o «Ver todos»); arriba, alertas: cargas abiertas y pasadas de días, remitos sin descargar, números faltantes, remitos en $ 0 y remitos de hoy. Cada remito hecho en Cadelo anota si se descargó, se mandó por WhatsApp o «Ya lo mandé de otra forma»; si no, queda «Sin descargar», avisa al tocar «Listo» y en el Tablero. «Descargar varios» tiene «Cancelar» y no se traba si falla. Alias fijo en la ficha del cliente (viene marcado al hacer el remito). Listado de cargas abiertas para bajar. Todas las descargas en Excel, PDF o JPG (elige el usuario); el remito suelto sigue en imagen.
10b. **Mandar remitos con un toque** (16/12/2026): botón «Compartir (WhatsApp)» en el remito y en la pantalla «Mandarlos uno por uno» (desde la alerta de remitos sin descargar o el Tablero): en el celular abre WhatsApp con la imagen ya adjunta y el mensaje escrito; se elige el contacto y se envía. Queda marcado «Compartido desde el celular». Si el teléfono no deja compartir, se usa «Descargar imagen» + WhatsApp como antes.
10c. **Stock más simple** (16/12/2026): en Artículos la lista no se muestra de entrada; aparece al tocar un filtro (tipo, rubro, proveedor, estado) o «Ver todos». El buscador muestra lo que coincide y abre la ficha. La ficha se abre para mirar (stock, estado, mínimo/máximo, precio, datos, movimientos) y se cambia solo con «Modificar datos» → «Guardar cambios» o «Cancelar»; si se sale con cambios sin guardar, avisa. La cantidad en stock no se toca desde la ficha (compras, remitos y conteo).
10d. **Medidor de espacio** (16/12/2026): mientras los datos viven en el navegador (unos 5 MB por página; El Baúl usa hoy ~0,9 MB; cada artículo ~0,5 KB), Configuración → «Espacio para guardar» muestra el % usado con una barra. Desde el 70 % avisa ahí, en el Tablero y en el menú; desde el 90 %, aviso fuerte. Con la nube no hay límite práctico.
10e. **Clientes más simple** (16/12/2026): la lista no se muestra de entrada (buscador + «Ver todos»). La ficha se abre para mirar, con arriba lo más consultado (cuenta corriente, carga, compras) y abajo los datos. Se cambia con «Modificar datos» → «Guardar cambios» o «Cancelar» (datos, entrega, códigos, notas, aviso de compras, alias fijo, días de aviso de carga). Todo, incluidos aviso de compras, alias y días de carga, se guarda recién con «Guardar cambios». En Clientes, Stock y Remitos, al tocar «Ver todos» aparece arriba «Ocultar la lista».
10f. **Compras del cliente por mes** (16/12/2026): en la ficha, arriba de «Compró», botones «Total» (por defecto, con «desde el …» del primer remito) y los meses en que compró (últimos 12 + «Más meses»). Al tocar un mes cambia el número y la tabla de Compras muestra solo ese mes. «Debe» y «A favor» siempre son el total.
10g. **Cada acción en un solo lugar** (16/12/2026): Devolución y Cambio pasan a Remitos → «Devolución o cambio» (se elige el cliente; si el negocio no usa remitos, queda en Clientes). La ficha del cliente ya no tiene formularios: arriba una fila de atajos «Hacer algo con este cliente» que dicen a dónde van — Cobrar (Caja), Generar remito, Empezar/Seguir carga y Devolución o cambio (Remitos) — con el cliente ya elegido. Al terminar desde un atajo, vuelve a la ficha.
10h. **Cargas abiertas como alerta** (16/12/2026): en Remitos → «Para atender», primer renglón «N cargas abiertas · N pasadas de días» (naranja si hay pasadas). La lista de clientes y las descargas (Excel, PDF, JPG) se ven solo al tocar «Ver».
10i. **Remito y carga: que no se tape lo cargado** (16/12/2026): los renglones van arriba y el buscador de artículos abajo, con una línea fija «Llevás N artículos · $ X»; la lista de sugerencias muestra 5 opciones (se baja para ver más) y se cierra al elegir. En el celular, con el cliente elegido, la parte de arriba se achica (cliente en una línea, sin cartel de ayuda; si la carga ya existía, el cartel queda chico).
10j. **Depósito más simple** (16/12/2026): sin pestañas. Arriba «Para atender»: pedidos sin entregar (y cuántos pasan los días de aviso), envíos armándose, listos para salir, en camino, entregados (historial) y compras por recibir. Cada renglón abre su lista con «Ocultar». Buscador único por cliente, remito o envío. Dentro de un envío, «← Volver al depósito» vuelve a la lista que estaba abierta. Regla general sumada a CLAUDE.md: todo lo que se abre tiene cómo salir.
10k. **Logística: hoja de ruta que se arma en varios días** (16/12/2026): la hoja se abre con mensajero y día de salida y queda «Armándose»; se le suman envíos listos en distintos días (desde Logística o desde el envío en Depósito: «Sumar a la HR-000X de … (sale …)»). Una sola hoja abierta por mensajero y día. «Salió» la pone «En la calle»; ahí se descarga la imagen y se rinde desde la misma hoja (sin pestaña Rendición). Arriba «Para atender»: listos sin hoja, armándose, en la calle e historial, cada uno con Ver/Ocultar. «Mensajeros y tarifas» es un botón aparte con «← Volver».
10l. **Versión en la nube** (16/12/2026): Cadelo y Rentabilidad Real publicadas en Vercel (cadelo.vercel.app y rentabilidad-real.vercel.app) con entrada por mail y clave, y datos guardados por cuenta en Supabase (un proyecto por app, reglas para que cada cuenta vea solo lo suyo, registro libre apagado: solo entran las cuentas que crea Claude por pedido de Mariano). Los datos siguen también en el navegador y se suben solos; si dos aparatos cambian a la vez, avisa y se elige. Las descargas andan en cualquier navegador. La cuenta «Cadelo Baúl» tiene los datos de El Baúl. Cadelo Baúl y Cadelo de prueba en claude.ai siguen igual. Pendiente para la versión comercial: cifrado de punta a punta, pantalla de administrador de cuentas y región San Pablo.
10m. **Subida automática** (16/12/2026): Vercel está conectado a GitHub. Cada cambio guardado en la rama «definicion-inicial» (Cadelo) o «nube-vercel» (Rentabilidad Real) se publica solo en su link. Otras ramas generan solo versiones de prueba privadas.
10n. **Nueva imagen de Cadelo** (16/12/2026): al abrir, fondo negro con franja naranja que baja por la izquierda y corre por abajo, «Cadelo» al centro y la frase «Por emprendedores, para emprendedores»; después, usuario y contraseña con el mismo estilo (una vez por apertura; tocando se saltea). Configuración → «Colores»: Naranja Cadelo (el de siempre desde ahora), Verde, Azul, Bordó, Violeta, Noche (siempre oscuro) o «Los de mi logo», que toma el color del logo. Los colores se ajustan solos para que se lean bien y se usan también en remitos y hojas de ruta.
10o. **Rentabilidad Real con la misma imagen** (16/12/2026): la entrada negra y naranja con la frase y el usuario y contraseña es igual en las dos apps y no cambia nunca (colores institucionales). Adentro de Rentabilidad Real: Más → «Colores» con las mismas paletas (Naranja por defecto) y «Los de mi logo» (se sube una imagen del logo). El color elegido se guarda en la cuenta y se ve igual en compu y celu. El cartelito «Guardado en la nube» quedó arriba de la barra de abajo para no tapar botones.
10p. **Acceso directo** (16/12/2026): Cadelo y Rentabilidad Real se pueden poner en la pantalla de inicio del teléfono o de la compu, con ícono propio (negro y naranja) y se abren a pantalla completa, como una app; abren aunque no haya señal (los cambios se suben cuando vuelve). Al entrar aparece una vez el aviso «Poné … en tu pantalla de inicio» (en Android y compu con botón «Agregar»; en iPhone, los pasos con Compartir) con «Ocultar»; después se vuelve a abrir desde el cartelito de la nube → «Acceso directo».
10q. **Revisión de Caja, 7 cambios** (17/12/2026): (1) Movimientos: arriba «Para atender» (cobros por acreditar) y cuánto entró y salió en el período; la lista se abre al buscar (cliente, detalle o importe), con los filtros Entradas, Salidas, Pases entre cuentas o con «Ver todos», de a 100, con «Ocultar». (2) Deudores: «Para atender» con los que deben hace más de 14 días; los recuadros (total, hasta 7, de 8 a 14, más de 14 días) se tocan y abren la lista filtrada; buscador; el saldo a favor muestra cuántos y cuánto, y la lista con «Ver». (3) En el celu las tablas de Caja se ven como tarjetas (una por cuenta, cliente o movimiento). (4) Se sacó el recuadro naranja vacío de «Cobrar». (5) Los usos de saldo a favor (no mueven plata) van aparte, en su filtro. (6) En el celu, «Cobrar» y «Gasto u otro movimiento» son dos botones grandes y el resto botones chicos abajo. (7) En Impuestos, botón «Decir de quién es cada cuenta» que lleva a Configuración → Dónde tenés la plata. Regla nueva: lo visual del celu no cambia la compu.
9l. **Cambios y talles** (05/12/2026): talle y color son datos optativos del artículo. Botón "Cambio" en la ficha del cliente: mismo código y cantidad → no mueve nada (queda anotado); otro artículo → devolución + remito nuevo pagado con ese saldo (si sale más, queda la diferencia a pagar; si sale menos, a favor).
9i. **Dos tipos de stock con la misma ficha de artículo:** productos (reventa, salen en el remito) y materiales para servicios (salen en la orden de trabajo: presupuesto → aprobado → en curso → terminado → pasa a Caja; insumos chicos se descuentan por compra). Proveedores van en el escalón Caja y en Stock se unen a los artículos. En la demo, una pantalla escondida para prender cada escalón como si fuera el contrato.

### Caja
10. **Medios de cobro:** banco, billeteras (Mercado Pago, etc.), efectivo, tarjetas, cheques y eCheq.
11. **Acreditación diferida:** la clienta queda como pagada en el momento, pero la plata entra a la caja recién cuando se acredita ("a acreditar").
12. **Cobro separable:** un mismo pago se divide entre mercadería y envío.
13. **Egresos:** COMPRA (mercadería, por proveedor o marca) y PAGO (gastos fijos, gastos variables, sueldos y adelantos, envíos y mensajería, impuestos). Además: retiros y aportes de socios (por socio), movimientos entre cuentas y ajustes de arqueo.
14. **Adelantos de sueldo** por persona, descontados al pagar el sueldo.
15. **Gastos fijos previstos:** lista del mes con monto estimado y sin fecha; se tildan al pagarlos.
16. **Cuentas por pagar a proveedores:** opcional.
17. **Dólares:** cuenta aparte; el cambio se registra como movimiento entre cuentas con su cotización.
18. **Arqueo** de efectivo y **control semanal** de bancos.
19. **Bloqueo de semanas** controladas; reabrirlas requiere permiso del dueño.
20. **Importar resumen del banco** para emparejar movimientos.
21b. **Cadelo Baúl** (14/12/2026): además del Cadelo de prueba, hay un segundo Cadelo fijado, «Cadelo Baúl», que arranca con los datos del negocio (respaldo + clientes del sistema + planillas, clientes numerados en orden alfabético). Guarda sus datos aparte del Cadelo de prueba y se trabaja desde la misma compu. Los datos van solo en esa página privada de claude.ai, nunca en este repositorio: se arma con `node tools/build.js --seed <datos.json> --out <archivo.html>` y, cada vez que se mejora Cadelo, se vuelven a publicar los dos (lo que ya se cargó en el navegador no se pisa).
21a. **Arranque desde las planillas de Excel** (14/12/2026): cada cuenta de la planilla se une con una cuenta de Cadelo (con botones) o se crea con el nombre que se elija (por ejemplo, una cuenta de la planilla puede pasar a llamarse con el nombre de la socia). Los saldos iniciales se toman de la hoja INICIO (uno por mes) y el saldo final de cada cuenta tiene que dar igual al RESUMEN del día; si no da, la diferencia queda como «Ajuste para igualar con la planilla», con fecha. Fechas imposibles (anteriores al remito) se pasan al mes más reciente posible. Remitos que la planilla de despacho da por pagos y no tienen cobro en la de caja quedan como «Cobrado antes de Cadelo», sin mover plata.
21. **Indicadores:** se quedan los saldos por cuenta, deudores, cortes semanales, anulaciones y compras; se mejoran con período libre, deudores por clienta y por antigüedad, y ventas contra cobranzas; se suman resultado de envíos, arqueo, control de bancos y saldo a favor. Desaparecen los controles que existían solo por cómo funciona Excel.

### Depósito y Logística
22. **Bloqueos de salida** (sin pago, otra clienta, unidades que no coinciden). El "OK pago" sale solo de Caja.
23. **Envío agrupado** con número propio; pasos de preparación y control con botones.
24. **Ficha de clientas** con dirección, horarios e indicaciones. Unificación de clientas repetidas (usando el código de cliente de Zoologic cuando existe).
25. **Hoja de ruta** en PDF o imagen para WhatsApp, clara en el celular. El link para el mensajero queda como opción futura.
26. **Varios mensajeros**, cada uno con su tarifario por zona, editable (inflación).
27. **Liquidación de la moto:** cobró en destino − su pago = lo que tiene que traer. Pasa sola a Caja.
28. **Correo y Vía Cargo:** el costo se imputa al despachar, por clienta, con bonificación total o parcial.
29. **Entrega fallida:** se marca, se reprograma y el costo extra se imputa a la clienta o al negocio.
30. **Varios puntos de retiro.**
31. **Funciona sin señal** y sincroniza al volver la conexión.

### Base, seguridad y alertas
32. **Foto inicial:** asistente para cargar la situación de arranque, en modo simple (totales) o detallado (importar Excel).
33. **Pantalla de bienvenida sin datos**; el tablero va en una segunda pantalla, según permisos, con botón para ocultar montos.
34. **Alertas al celular** por persona e importancia, y "trampas" del dueño: él elige qué cambios le avisan y a quién.
35. **Exportar para el contador** (Excel o PDF).
36. **Seguridad desde el diseño:** cada negocio ve solo lo suyo, permisos por persona, registro de cambios y copias de seguridad.
37. **Sin cifrado de punta a punta** (cambió el 13/12/2026; antes: "ni nosotros podemos ver los datos"): nosotros podemos ver los datos para dar soporte, recuperar la cuenta si se olvida la clave y armar lo que necesite Rentabilidad Real. Igual van protegidos: viajan cifrados, la base guarda cifrado, cada negocio ve solo lo suyo y solo nosotros (los administradores) podemos entrar a todo. Falta: política de privacidad y términos de uso según la ley de datos personales (Ley 25.326), y avisarle claramente al cliente que podemos acceder para soporte.
38. **Facturación electrónica ARCA:** prevista, apagada por defecto y sin contacto con ARCA mientras esté apagada. Primera etapa: link a ARCA. Después, intermediario o conexión directa.

### Etapas y voz
38b. **Etapas:** primero la **Demo** (se arma en Claude, con datos ficticios, cuando llegue el Excel de Zoologic); después la **versión en línea**.
38a. **Nombre de la Demo: Cadelo** (Caja, Depósito, Logística).
38c. **La Demo no tiene voz.**
38c2. **La Demo arranca vacía:** se recorren todos los pasos como un negocio nuevo (configuración inicial, importar clientes, importar remitos). Los datos reales los sube el usuario en su navegador; nunca van al código ni a GitHub.
38d. **Versión en línea: preguntas por voz solo para consultas** ("¿cuánto me debe Gómez?"), no para cargar. Opcional: cada usuario elige con voz o sin voz. La IA solo traduce la pregunta y la app busca en el equipo, sin enviar datos. Sumar su costo por consulta al cálculo de costos.
38e. **Carga por voz:** se evalúa más adelante.

### Para más adelante (previsto, no ahora)
39. ✅ Módulo de Stock: ahora es el escalón 3 (decisión 9f). Hecho en la demo (etapas 10 a 14).
40. Unión con Rentabilidad Real.
41. IVA y facturación completa.
42. Link para que el mensajero marque entregas.
