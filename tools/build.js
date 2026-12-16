// Arma dist/cadelo.html en un solo archivo, juntando lógica, pantallas y estilos.
const fs = require('fs');
const path = require('path');
const r = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const html = r('src/index.html')
  .replace('/*STYLES*/', () => r('src/ui/styles.css'))
  .replace('/*CORE*/', () => r('src/logic/core.js'))
  .replace('/*FISCAL*/', () => r('src/logic/fiscal.js'))
  .replace('/*TABULAR*/', () => r('src/logic/tabular.js'))
  .replace('/*CLIENTS*/', () => r('src/logic/clients.js'))
  .replace('/*REMITOS*/', () => r('src/logic/remitos.js'))
  .replace('/*CAJA*/', () => r('src/logic/caja.js'))
  .replace('/*DEPOSITO*/', () => r('src/logic/deposito.js'))
  .replace('/*PROVEEDORES*/', () => r('src/logic/proveedores.js'))
  .replace('/*STOCK*/', () => r('src/logic/stock.js'))
  .replace('/*COMPRAS*/', () => r('src/logic/compras.js'))
  .replace('/*TRABAJOS*/', () => r('src/logic/trabajos.js'))
  .replace('/*SUELDOS*/', () => r('src/logic/sueldos.js'))
  .replace('/*DEVOLUCIONES*/', () => r('src/logic/devoluciones.js'))
  .replace('/*CARGAS*/', () => r('src/logic/cargas.js'))
  .replace('/*REPORTES*/', () => r('src/logic/reportes.js'))
  .replace('/*PLANILLAS*/', () => r('src/logic/planillas.js'))
  .replace('/*APP*/', () => r('src/ui/app.js'));
// Con --seed datos.json --out archivo.html arma una versión que arranca con esos datos (solo si el navegador no tiene nada guardado).
// Esa versión lleva datos del negocio: se guarda fuera del repositorio.
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
if (arg('--seed')) {
  const seed = fs.readFileSync(arg('--seed'), 'utf8').replace(/</g, '\\u003c');
  const patches = arg('--patches') ? fs.readFileSync(arg('--patches'), 'utf8').replace(/</g, '\\u003c') : '[]';
  // --edition "Cadelo Baúl": nombre de la versión con datos reales (se ve arriba, con franja verde).
  const edition = JSON.stringify({ name: arg('--edition') || 'Datos reales', real: true }).replace(/</g, '\\u003c');
  const out = html.replace('<script>', () => '<script>window.CADELO_SEED = ' + seed + ';\nwindow.CADELO_PATCHES = ' + patches + ';\nwindow.CADELO_EDITION = ' + edition + ';</script>\n<script>');
  fs.writeFileSync(arg('--out'), out);
  console.log(arg('--out'), (out.length / 1024).toFixed(1) + ' KB');
  process.exit(0);
}
// Con --cloud arma la versión para Vercel: entrada con mail y clave, y datos guardados en la cuenta (Supabase).
if (process.argv.includes('--cloud')) {
  const conf = JSON.parse(r('cloud.config.json'));
  const app = r('src/ui/app.js').replace(/<\/script/gi, '<\\/script');
  const cloud = html
    .replace('<title>Cadelo</title>', '<title>Cadelo</title>\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<meta name="theme-color" content="#0d7468">')
    .replace('<script>\n' + r('src/ui/app.js'), () => '<script>\n' + r('src/cloud/nube.js') + '\n</script>\n<script>\nwindow.CADELO_EDITION = { name: "Cadelo", cloud: true };\nwindow.CadeloArrancar = function () {\n' + app + '\n};\nNube.start({ url: ' + JSON.stringify(conf.url) + ', key: ' + JSON.stringify(conf.key) + ', app: "cadelo", storeKey: "cadelo.state.v1", title: "Cadelo", look: "cadelo", onReady: window.CadeloArrancar });');
  if (cloud === html) throw new Error('No encontré dónde enganchar la nube');
  const doc = '<!doctype html><html lang="es-AR"><head><meta charset="utf-8"></head><body>' + cloud + '</body></html>';
  fs.mkdirSync(path.join(__dirname, '..', 'web'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'web', 'index.html'), doc);
  console.log('web/index.html', (doc.length / 1024).toFixed(1) + ' KB');
  process.exit(0);
}
fs.mkdirSync(path.join(__dirname, '..', 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'cadelo.html'), html);
// Copia para probar localmente con el mismo envoltorio que agrega claude.ai al publicar.
const preview = '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>' + html + '</body></html>';
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'preview.html'), preview);
console.log('dist/cadelo.html', (html.length / 1024).toFixed(1) + ' KB');
