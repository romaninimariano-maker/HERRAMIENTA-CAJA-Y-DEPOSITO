# Prompt para Rentabilidad Real: tablas fiscales que se actualizan solas

_Armado el 03/12/2026 desde la conversación de Cadelo. Copiar el texto del bloque y pegarlo en la conversación de Rentabilidad Real._

```
Hola. Te paso un trabajo que ya se hizo en Cadelo (la herramienta de Caja, Depósito y Logística) y que necesito que se haga igual acá, para que las dos herramientas compartan la misma forma de actualizar los valores de ARCA. Antes de empezar, dame tu devolución y una propuesta; no arranques hasta que te diga "arrancá".

QUÉ SE BUSCA
Que la escala de monotributo, los autónomos y el resto de las tablas fiscales puedan actualizarse solos cuando estemos en línea. El servidor (que todavía no existe) va a revisar ARCA y mandar un "paquete de actualización" con los valores nuevos y la fecha desde la que rigen. La herramienta tiene que quedar PREPARADA desde ahora para recibir ese paquete. Ya está anotado como IMPORTANTE en docs/PENDIENTES.md ("Valores de ARCA actualizados solos").

REGLA CLAVE: LA FECHA DE CORTE
Lo anterior a la fecha de corte sigue calculando con los valores viejos y lo posterior con los nuevos. Una actualización nunca cambia los números de semanas o meses ya pasados.

QUÉ HACE FALTA EN EL MOTOR (src/motor/)
1. Que todas las tablas fiscales tengan vigencia (vigenteDesde / vigenteHasta), como ya la tiene la escala de monotributo en escala.ts. Los autónomos (AUTONOMOS_NOV_2026 en general.ts) hoy no la tienen: agregarla (desde el 15/11/2026, sin fecha de fin).
2. Una función que valide el paquete antes de aplicarlo. Formato del paquete, el mismo que usa Cadelo:
   {
     version: "2027-02",
     fuente: "ARCA, consultado el dd/mm/aaaa",
     vigenteDesde: "AAAA-MM-DD",
     monotributo: [{ categoria, tope12m, cuotaServicios, cuotaProductos }],   // opcional
     autonomos:   [{ categoria, mensual }]                                     // opcional
   }
   Rechazarlo si: falta la fecha o la fuente; no trae valores; la escala no tiene las categorías A a K en orden; algún valor no es un número mayor a cero; los topes no van de menor a mayor.
3. Una función que aplique el paquete: a lo que seguía vigente en la fecha de corte le pone como fin el día anterior, y agrega los valores nuevos desde esa fecha (si ya había valores desde esa misma fecha, se reemplazan). Las tablas actualizadas se guardan con los datos del negocio y quedan registradas (cuándo, desde qué fecha rigen y de qué fuente).
4. Que todos los cálculos que usan la escala o los autónomos tomen las tablas actualizadas del negocio si existen, y si no, las que vienen por defecto.
5. Un "estado de las tablas": versión, fuente, hasta cuándo valen, si están por vencer (30 días o menos) y si ya vencieron sin actualizarse. Hoy la escala vence el 31/01/2027.

QUÉ HACE FALTA EN LAS PANTALLAS
- En la tarjeta o el paso de impuestos, mostrar "Valores de ARCA: versión X · fuente · vigentes hasta el dd/mm/aaaa", y que en la versión en línea se actualizan solos.
- Aviso cuando la escala está por vencer o venció sin actualizarse, con los textos en lenguaje sencillo y técnico, como los demás avisos.
- Por ahora no hace falta una pantalla para subir el paquete a mano: es lo que va a hacer el servidor.

PRUEBAS QUE TIENEN QUE PASAR
- Con una actualización que rige desde febrero de 2027: la cuota de una categoría en diciembre de 2026 y en enero de 2027 sigue siendo la vieja, y desde febrero de 2027 es la nueva.
- Un paquete inválido se rechaza con un mensaje claro y no cambia nada.
- Sin actualizar, el estado dice "vencida" después del 31/01/2027 y "por vencer" en enero de 2027.
- Las pruebas que ya existen siguen pasando, y npx tsc --noEmit da bien.

PARA TENER EN CUENTA
- Usá la skill impuestos-argentina: actualizá su sección "Cómo actualizar una tabla sin romper nada" para que explique el paquete de actualización.
- Mantené los mismos códigos y la misma escala que comparte con Cadelo. En Cadelo esto está en src/logic/fiscal.js (funciones validateUpdate, applyTablesUpdate y tablesStatus), en el repositorio herramienta-caja-y-deposito, rama definicion-inicial, por si querés mirarlo como referencia.
- Al terminar: probarlo en el teléfono simulado, contarme qué probaste y qué no, publicar la versión nueva, guardar en GitHub y actualizar docs/PENDIENTES.md diciendo que en Rentabilidad Real ya quedó preparado y que falta el servidor.
```
