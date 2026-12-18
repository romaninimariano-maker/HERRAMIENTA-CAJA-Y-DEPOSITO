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
  .replace('/*CONTROL*/', () => r('src/logic/control.js'))
  .replace('/*USUARIOS*/', () => r('src/logic/usuarios.js'))
  .replace('/*PLANILLAS*/', () => r('src/logic/planillas.js'))
  .replace('/*MODELOS*/', () => r('src/logic/modelos.js'))
  .replace('/*RECLAMOS*/', () => r('src/logic/reclamos.js'))
  .replace('/*ETIQUETAS*/', () => r('src/logic/etiquetas.js'))
  .replace('/*AYUDA*/', () => r('src/logic/ayuda.js'))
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
    .replace('<title>Cadelo</title>', '<title>Cadelo</title>\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">')
    .replace('<script>\n' + r('src/ui/app.js'), () => '<script>\n' + r('src/logic/sync.js') + '\n</script>\n<script>\n' + r('src/cloud/nube.js') + '\n</script>\n<script>\nwindow.CADELO_EDITION = { name: "Cadelo", cloud: true };\nwindow.CadeloArrancar = function () {\n' + app + '\n};\nNube.start({ url: ' + JSON.stringify(conf.url) + ', key: ' + JSON.stringify(conf.key) + ', app: "cadelo", storeKey: "cadelo.state.v1", title: "Cadelo", look: "cadelo", records: true, users: true, devices: true, onReady: window.CadeloArrancar });');
  if (cloud === html) throw new Error('No encontré dónde enganchar la nube');
  // Acceso directo: ícono, nombre y colores para la pantalla de inicio (y que abra sin señal).
  const pwa = '<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icono-192.png"><link rel="apple-touch-icon" href="icono-180.png">' +
    '<meta name="theme-color" content="#000000"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">' +
    '<meta name="apple-mobile-web-app-status-bar-style" content="black"><meta name="apple-mobile-web-app-title" content="Cadelo">';
  const doc = '<!doctype html><html lang="es-AR"><head><meta charset="utf-8">' + pwa + '</head><body>' + cloud + '</body></html>';
  const web = path.join(__dirname, '..', 'web');
  fs.mkdirSync(web, { recursive: true });
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'pwa'))) fs.copyFileSync(path.join(__dirname, '..', 'pwa', f), path.join(web, f));
  // Fotos de la Ayuda (se sacan con tools/fotos-ayuda.js, con datos inventados).
  const fotos = path.join(__dirname, '..', 'ayuda-fotos');
  if (fs.existsSync(fotos)) { fs.mkdirSync(path.join(web, 'ayuda'), { recursive: true }); for (const f of fs.readdirSync(fotos)) if (f.endsWith('.webp')) fs.copyFileSync(path.join(fotos, f), path.join(web, 'ayuda', f)); }
  fs.writeFileSync(path.join(web, 'manifest.webmanifest'), JSON.stringify({
    name: 'Cadelo', short_name: 'Cadelo', description: 'Caja, depósito y logística', lang: 'es-AR', start_url: '/', scope: '/', display: 'standalone',
    background_color: '#000000', theme_color: '#000000',
    icons: [{ src: 'icono-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icono-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  }, null, 2));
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
