# Análisis de las planillas actuales

Resumen del análisis de las dos planillas de Excel con las que se trabaja hoy. Los archivos originales **no se suben**
al repositorio porque tienen datos reales de clientas.

## 1. Cobranzas y Caja

**Hojas:** Inicio, Remitos, Pagos, Otros caja, Caja, Resumen, Deudores, Anulaciones, Resumen de compras.

**Cómo funciona:**
1. Se pegan los remitos exportados de Zoologic (fecha, número, clienta, importe).
2. Cada cobro se carga contra su remito y contra la cuenta que recibió la plata.
3. Los otros ingresos y egresos se cargan aparte (compras por marca y pagos).
4. La planilla arma sola la caja, los saldos por cuenta, los deudores (atrasada a los 15 días), los cortes semanales,
   las anulaciones y las compras por marca y semana.

**Problemas encontrados en los datos:**
- Un remito cargado dos veces hizo que $116.000 cobrados quedaran fuera de los saldos, sin aviso visible.
- Un cobro superior al importe del remito.
- Gastos con detalle en texto libre, difíciles de sumar por rubro.
- Movimientos entre cuentas cargados como gasto e ingreso, que inflan los totales.
- Ajustes de caja cargados como pagos.
- Hay que cambiar el mes y cargar saldos iniciales: no hay continuidad.

## 2. Despacho y Logística

**Hojas:** Inicio, Remitos, Despachos, Anulaciones, Pendientes de entrega, Historial de despachados, Consulta clienta,
Resumen mensual, Listas.

**Cómo funciona:**
1. Se carga el remito con su marca de pago (Sí / No / Pago en destino).
2. Varios remitos de una clienta se agrupan en un envío, usando el número de uno de ellos como referencia.
3. En el despacho se registra quién preparó y controló, bolsas, unidades contadas, control físico y salida.
4. La planilla bloquea la salida si no está pago, si hay remitos de otra clienta o si las unidades no coinciden.
5. Anulaciones totales o parciales, solo antes de la salida.

**Problemas encontrados en los datos:**
- Una fecha mal escrita que Excel no toma como fecha.
- Remitos repetidos.
- Fecha de inicio fija dentro de una fórmula.
- Muchos remitos sin "OK pago" cargado.

## 3. Cruce entre las dos planillas

- La mayoría de los remitos están cargados dos veces, a mano, en cada planilla.
- Remitos cobrados completos en Caja que en Depósito siguen sin "OK pago" (figurarían bloqueados por pago).
- Importes distintos para el mismo remito entre una planilla y la otra.
- La misma clienta escrita de formas distintas.

**Conclusión:** la app tiene que tener una sola carga de remitos y clientas, y el estado de pago de Depósito tiene que
salir solo de Caja.

## 4. Exportaciones de Zoologic (sin retocar)

Los archivos originales no se suben (tienen datos reales). Resumen del formato:

**Remitos ("Comprobantes Remito de venta"):**
- Archivo `.xls` viejo, generado por un informe (Crystal Reports).
- 12 filas de encabezado (nombre del local, teléfono, período, fecha de emisión, página, ordenamiento).
- Columnas: Fecha · Remito · Cliente (código) · Descripción cliente (nombre) · Cantidad · Total sin impuestos · Impuestos · Total.
- Los datos van **una fila sí y una no** (fila vacía entre remitos), con cientos de celdas combinadas y columnas salteadas.
- Al final: fila de totales, cantidad de registros y pie del sistema.
- Total = sin impuestos + 21%. El importe que paga la clienta es el **Total**.
- Ejemplo analizado: un ciclo de 8 días, 91 remitos correlativos sin saltos de numeración.

**Qué usa hoy cada planilla:**

| Dato de Zoologic | Caja | Depósito |
|---|---|---|
| Fecha | Sí | Sí |
| Número de remito | Sí | Sí |
| Código de cliente | No | No |
| Nombre de cliente | Sí | Sí |
| Cantidad | No | Sí |
| Total sin impuestos / Impuestos | No | No |
| Total | Sí | Sí |

**Clientes:**
- Mismo formato de informe. Columnas: Código · Nombre o razón social · Teléfono · Email · Clasificación.
- No trae dirección. Casi ningún cliente tiene teléfono; alrededor de un tercio tiene email; la clasificación está vacía.
- El código es único y coincide siempre entre clientes y remitos: es la mejor llave para unir datos.
- Hay clientas cargadas más de una vez en Zoologic con códigos distintos (mismo nombre escrito en otro orden o con otras mayúsculas).
  De ahí vienen las diferencias de nombres entre Caja y Depósito.

**Qué tiene que hacer la importación de la app:**
- Leer `.xls` viejo y `.xlsx`, detectar sola la fila de títulos y saltear encabezados, filas vacías, totales y pie.
- Reconocer las columnas por su nombre y, si no las reconoce, preguntar con botones.
- Tomar todo (incluida la cantidad y el código), aunque cada sector use solo una parte.
- No duplicar remitos ya cargados y **avisar si falta un número** en la secuencia.
- Unir por código de cliente, y permitir que una clienta tenga varios códigos de Zoologic (para las repetidas).
