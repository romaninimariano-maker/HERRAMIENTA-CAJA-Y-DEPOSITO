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
