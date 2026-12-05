# Prompt para Rentabilidad Real: Ingresos Brutos por provincia

_Armado el 05/12/2026 desde la conversación de Cadelo. Copiar el texto del bloque y pegarlo en la conversación de Rentabilidad Real._

```
Hola. Te paso un cambio que ya se hizo en Cadelo (Caja, Depósito y Logística) para que se haga igual acá. Antes de empezar, dame tu devolución y una propuesta; no arranques hasta que te diga "arrancá".

EL PROBLEMA
Hoy, cuando un monotributista elige Ingresos Brutos "Unificado con el monotributo" o "Cuota fija", la app le pide que escriba el monto. Eso tiene que ser automático: con la categoría y la provincia, el sistema ya tiene que saber cuánto paga. El campo para escribir el monto tiene que desaparecer (salvo que la provincia todavía no tenga tabla).

QUÉ HACE FALTA
1. En los datos de cada socio, agregar la provincia (campo "provincia", código de jurisdicción).
2. Lista de las 24 jurisdicciones, marcando las 14 adheridas al Monotributo Unificado: Buenos Aires, CABA, Catamarca, Chaco, Córdoba, Entre Ríos, Jujuy, Mendoza, Neuquén, Río Negro, Salta, San Juan, Santa Cruz y Tierra del Fuego. Las que no están adheridas (por ejemplo Santa Fe, Tucumán, Misiones) no pueden elegirse en "Unificado".
3. En el paso de impuestos, cuando el socio elige "Unificado" o "Cuota fija": aparece "¿En qué provincia?" con botones (sin listas desplegables). En "Unificado" solo se muestran las 14 adheridas.
   - Si la provincia tiene tabla: se muestra "Ingresos Brutos de la categoría X: $Y por mes" y, si es unificado, "Pagás en total $Z por mes en ARCA (monotributo + Ingresos Brutos)". No aparece ningún campo para escribir.
   - Si la provincia todavía no tiene tabla: aviso "Todavía no tenemos la tabla de <provincia>. Mientras tanto, escribí el monto de Ingresos Brutos que figura en tu boleta. Cuando llegue la tabla, se completa solo." y el campo para escribir.
4. Tablas de Ingresos Brutos simplificado por provincia y categoría, con columna servicios y columna venta de bienes, y con vigencia (vigenteDesde / vigenteHasta), dentro de las mismas tablas fiscales que se actualizan con el paquete con fecha de corte. El paquete suma una parte nueva:
   iibb: [{ provincia: "BA", filas: [{ categoria, servicios, productos }] }]   // A a K, en orden
   Validar: provincia conocida, categorías A a K en orden, valores numéricos.
5. El cálculo semanal usa el importe de la tabla cuando existe; si no, el que escribió el usuario.

VALORES CARGADOS EN CADELO (desde el 01/08/2026 hasta el 31/01/2027; fuentes secundarias que coinciden entre sí, A VERIFICAR)
Buenos Aires (ARBA), servicios / venta de bienes:
A 11.505 / 10.010 · B 18.720 / 16.275 · C 29.260 / 25.450 · D 40.685 / 35.380 · E 53.850 / 46.820 · F 76.250 / 66.300 · G 103.490 / 90.000 · H 179.010 / 155.660 · I 229.420 / 199.505 · J 302.140 / 262.730 · K 420.750 / 365.870
CABA (AGIP, Resolución 285/2026), mismo importe para servicios y bienes:
A 30.025 · B 43.990 · C 61.675 · D 76.570 · E 90.070 · F 112.880 · G 134.990 · H 204.810 · I 229.250 · J 262.530 · K 316.525
Córdoba: las fuentes no coinciden; falta la tabla oficial completa de la Resolución Normativa 36/2026. No se cargó.
Las demás provincias: sin tabla confiable todavía; se carga el monto a mano.

PRUEBAS QUE TIENEN QUE PASAR
- Categoría A, venta de bienes, unificado en Buenos Aires: Ingresos Brutos 10.010; total en ARCA = cuota de la categoría A + 10.010.
- Categoría A, servicios, CABA: 30.025.
- Santa Fe no se puede elegir en "Unificado".
- Mendoza sin tabla: pide el monto; cuando llega un paquete con la tabla de Mendoza, desde su fecha se usa la tabla.
- Las pruebas que ya existen siguen pasando y npx tsc --noEmit da bien.

REFERENCIA
En Cadelo está en src/logic/fiscal.js (PROVINCIAS, IIBB_SIMPLIFICADO, iibbTabla, cuotaIIBB, pagoMensualMonotributo) y en las pruebas tests/fiscal.test.js, repositorio herramienta-caja-y-deposito, rama definicion-inicial.

Al terminar: probarlo en el teléfono simulado, publicar, guardar en GitHub, actualizar la skill impuestos-argentina (tabla "Dónde están las tablas" y pendientes) y docs/PENDIENTES.md (que falta completar las tablas de las demás provincias).
```
