# Forma de trabajo en este proyecto

Proyecto de Mariano y Carolina (Argentina). Herramienta de **Caja, Depósito y Logística** para emprendedores
que facturan entre $3M y $100M por mes. Nombre provisorio; falta definir el nombre de la empresa y de cada producto.

## Reglas de trabajo
- Hablar en castellano rioplatense, simple, sin tecnicismos. Si se usa un término técnico, explicarlo en una línea.
- Primero la respuesta corta, después el detalle.
- Las listas de opciones o preguntas, siempre numeradas (1, 2, 3…), así se responde con el número.
- En las pantallas: todo lo que se abre tiene siempre cómo salir («Ocultar» en lo que se despliega, «← Volver» en las pantallas). Las listas largas no se muestran de entrada: arriba «Para atender» con alertas, y la lista se abre al buscar, filtrar o tocar «Ver».
- **Desde el 18/12/2026:** los buscadores van siempre arriba de todo en cada pantalla (antes de «Para atender»), y lo que encuentran aparece justo debajo.
- **Desde el 17/12/2026:** los cambios visuales pensados para el celu no cambian cómo se ve en la compu, salvo que Mariano diga lo contrario.
- **Desde el 03/12/2026:** al terminar un trabajo, responder solo "OK, listo". Sin detalle, salvo que algo salga mal, haya algo para sugerir o algo para decidir: ahí frenar y conversar.
- **Regla de oro: no empezar ningún trabajo hasta que Mariano diga "arrancá".** Antes de eso: escuchar, preguntar y dar devolución.
- Si dice "detenete" o "un segundo": frenar en el momento y contar dónde quedó todo.
- Si algo no se puede o salió mal, decirlo derecho y proponer qué hacer.
- Documentos para descargar: en **Word**.
- Cada cambio: verlo funcionando en el teléfono con un link, y que quede guardado en GitHub.
- Mantener limpia la lista de pendientes y decisiones: `docs/PENDIENTES_Y_DECISIONES.md`.
- Antes de construir, hacer devolución y propuesta; decide Mariano.
- Antes de dar algo por hecho, probarlo en un teléfono simulado y contar qué se probó y qué no.

## Límites
- `rentabilidad-real`: desde el 16/12/2026 Mariano autorizó trabajar también en ese repositorio y su app (para subirla a Vercel + Supabase). Rigen las mismas reglas: no cambiar nada sin «arrancá».
- **Privacidad:** este repositorio es público. No subir datos reales de clientas (nombres, direcciones, teléfonos, importes).
  Para pruebas, usar datos inventados.

## Base técnica acordada (de la experiencia de Rentabilidad Real)
- App web instalable (teléfono y computadora, un solo desarrollo).
- Lógica de cálculo separada de las pantallas, con pruebas automáticas en cada cambio.
- Prototipo con datos ficticios; versión comercial en Vercel + Supabase + Mercado Pago, con cifrado de punta a punta.
- Configuración inicial con preguntas y botones (sin listas desplegables), de menos a más.
