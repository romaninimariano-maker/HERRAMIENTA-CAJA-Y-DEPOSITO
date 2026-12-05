# Notas de la prueba de Mariano (05/12/2026), por área

Notas tomadas durante la prueba completa de la demo. Para revisar área por área y decidir qué se corrige.

**Estado (05/12/2026):** áreas A a G corregidas y publicadas. Quedan para más adelante: la nota 23 (pedidos → remito o factura), la parte guiada de la nota 8 (hoy solo está el atajo "Traé tus datos"), la nota 15 con usuarios reales (hoy es una clave en el aparato), el envío automático de la nota 25 (versión en línea) y los módulos nuevos del área H.

## A. Toda la app
- **1.** El texto de ayuda de los campos desaparece apenas se toca el campo (en todos los campos).
- **4.** La tecla Tab sigue el orden natural de carga (hoy en "Con cuánto arrancás" salta primero a la fecha). Revisar todas las pantallas.
- **12.** Al editar una ficha, botón "Guardar cambios" / "Cancelar", en vez de guardarse solo al salir del campo (clientes, y ver cuentas, socios, proveedores, mensajeros).
- **22.** Premisa: todo funciona como si ya estuviera en la web; lo que no se puede aplicar hoy (facturación) queda preparado.
- **24.** Premisa: "clientes", no "clientas", en toda la app y los documentos.

## B. Configuración inicial
- **2.** "Cómo entregás": quien entrega en el momento igual tiene movimiento de depósito y logística. Revisar qué queda activo.
- **3.** Poder editar una cuenta (nombre, tipo, titular) sin borrarla.
- **8.** Importar datos como parte del arranque, guiado según el perfil (solo Cadelo, solo Caja, sistema externo + Cadelo). Contemplar a quien arranca sin control de stock.
- **13.** Paso de gastos fijos de la empresa (lista precargada, igual que Rentabilidad Real). Al pagar en Caja: botones con los gastos fijos e importe precargado editable; solo cuenta lo pagado de verdad; ver qué falta pagar del mes.
- **17.** Alias de transferencia precargados (cada uno con su cuenta).

## C. Clientes
- **10.** Código de cliente automático (C-0001…) cuando no trae; se conserva el código del sistema externo.
- **11.** En "Posibles repetidas", poder escribir el nombre correcto al unir.

## D. Remitos y facturación
- **6.** Diferenciar claramente remitos de Cadelo y de sistemas externos (numeración propia, a la vista, filtro por origen).
- **16.** Remito recién generado: mensaje "Remito guardado…", botón "Guardar y salir", "Cobrar" pasa a "Asentar pago".
- **17.** Elegir el alias al hacer el remito y mostrarlo grande: "Transferí a este alias: …".
- **23.** Pedidos acumulados pendientes de facturar → al facturar se elige qué incluir → Remito (factura pendiente) o Factura (genera también el remito, siempre unidos). Factura con ARCA en la versión en línea.
- **25.** Remitos en masa: descarga por rango de fechas (ZIP o PDF), envío asistido por WhatsApp, envío automático en la versión en línea (plataforma de WhatsApp para empresas, mail). Pedir el celular al cargar clientes.

## E. Caja
- **19.** Cobro con envío, gestión completa sin cortes: elegir por dónde sale → si el envío está pago → pasa solo a Depósito con todo cargado → solo se pone la fecha → sigue su camino. Botones "Continuar con depósito/logística"; no se puede dejar a medias (a charlar: qué pasa si no se puede preparar en el momento).
- **19b.** El texto "se imputan X al envío" confunde; preguntar si el envío ya está dentro del remito.
- **20.** Saldo de cada cuenta explicado: arrancó, entró, salió, hoy; tocar la cuenta para ver sus movimientos.
- **21.** Cobro sin envío: preguntar "¿Cómo lo entrega?" (retira ahora / queda guardado / se envía después).

## F. Depósito y Logística
- **26.** Buscar un cliente en Envíos y Pendientes deja solo ese cliente (y en todas las listas con búsqueda).

## G. Reportes y permisos
- **7.** Reportes de ventas y consumo por cliente, ranking, alerta de compra fuera de lo habitual (límite cargado o medido en 2 semanas).
- **15.** Resumen de Caja y Tablero solo con permiso (usuario).
- **18.** Apartado "Reportes" que junte todos los resúmenes.

## H. Módulos nuevos (después de las correcciones)
- **5.** Proveedores: ficha, pagos imputados, cuenta corriente opcional.
- **9.** Compras y Stock.
- **14.** Sueldos de empleados (y relación con el sueldo de los socios, ya en pendientes importantes).

## ✅ Lo que funciona bien (probado por Mariano)
- Importación de clientes y de remitos desde Excel.
- Emparejamiento de clientes y limpieza de repetidos.
- Imagen del remito: se descarga, se envía y se lee perfecto.
- Despacho con deuda: frena, muestra cuánto falta y ofrece cargar el pago.
