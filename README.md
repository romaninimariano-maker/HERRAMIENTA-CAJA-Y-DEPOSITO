# Herramienta de Caja, Depósito y Logística

_Nombre provisorio._ Herramienta para emprendedores que facturan entre $3M y $100M por mes: ordena la caja, el depósito
y la logística de entregas sobre una sola carga de remitos y clientas.

**Estado:** Demo Cadelo en construcción por etapas ([ver avance](docs/PENDIENTES_Y_DECISIONES.md)).

## Cómo se arma
- `src/logic/`: cálculos, sin pantallas. Pruebas en `tests/` (`npm test`).
- `src/ui/`: pantallas y estilos.
- `npm run build` arma `dist/cadelo.html` (la página que se publica) y `dist/preview.html` (para probar localmente).

## Documentos
- [Forma de trabajo](CLAUDE.md)
- [Pendientes y decisiones](docs/PENDIENTES_Y_DECISIONES.md)
- [Análisis de las planillas actuales](docs/definicion/analisis_planillas_actuales.md)
- [Estrategia comercial y precios (Word)](docs/comercial/Estrategia_comercial_y_precios.docx)
