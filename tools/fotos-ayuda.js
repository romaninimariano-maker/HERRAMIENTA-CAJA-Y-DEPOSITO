// Saca las fotos de la Ayuda (celu y compu) entrando a una cuenta de prueba con datos inventados.
// Uso: CUENTA_MAIL=... CUENTA_CLAVE=... CUENTA_USUARIO=... [URL=http://localhost:8123/] node tools/fotos-ayuda.js
// Las guarda en ayuda-fotos/<foto>-celu.webp y <foto>-compu.webp. Nunca usar una cuenta con datos reales.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const AY = require('../src/logic/ayuda.js');
const OUT = path.join(__dirname, '..', 'ayuda-fotos');
const URL = process.env.URL || 'http://localhost:8123/';
const only = process.env.SOLO ? process.env.SOLO.split(',') : null;
const DEVICES = {
  celu: { viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, crop: 560, width: 390 },
  compu: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, crop: 420, width: 720 },
};
(async () => {
  if (!process.env.CUENTA_MAIL) throw new Error('Falta CUENTA_MAIL (cuenta de prueba)');
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  for (const [dev, cfg] of Object.entries(DEVICES).filter(([d]) => !process.env.APARATO || d === process.env.APARATO)) {
    const ctx = await b.newContext({ viewport: cfg.viewport, deviceScaleFactor: cfg.deviceScaleFactor, isMobile: !!cfg.isMobile, hasTouch: !!cfg.hasTouch });
    await ctx.route('**cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, body: '' }));
    const p = await ctx.newPage();
    await p.goto(URL); await p.waitForTimeout(800); await p.click('#nube-splash').catch(() => {});
    await p.fill('#nube-email', process.env.CUENTA_MAIL); await p.fill('#nube-pass', process.env.CUENTA_CLAVE); await p.fill('#nube-usuario', process.env.CUENTA_USUARIO || ''); await p.click('#nube-entrar');
    await p.waitForSelector('#user-name', { state: 'attached', timeout: 60000 }); await p.waitForTimeout(2500); await p.click('#nube-instalar-no').catch(() => {});
    await p.addStyleTag({ content: '#nube-pill,#nube-panel,#ayuda-q,.toast{display:none!important}' });
    for (const [id, s] of Object.entries(AY.SHOTS)) {
      if (only && !only.includes(id)) continue;
      await p.evaluate(go => window.CadeloAyudaGo(go), s.go); await p.waitForTimeout(700);
      for (const [k, sel, val] of s.prep || []) { if (k === 'fill') await p.fill(sel, val); else if (k === 'press') await p.keyboard.press(sel); else await p.click(sel); await p.waitForTimeout(500); }
      const box = await p.evaluate(({ sel, crop }) => {
        document.querySelectorAll('.ay-mark').forEach(x => x.remove());
        const el = document.querySelector(sel); if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        let r = el.getBoundingClientRect();
        // Si es más alto que la foto, se lo sube para que se vea su parte de arriba (debajo del menú fijo del celu).
        if (r.height > crop - 80) { const side = document.querySelector('.side'); const top = side && getComputedStyle(side).position === 'sticky' && side.getBoundingClientRect().bottom < innerHeight / 2 ? side.getBoundingClientRect().bottom : 0; window.scrollBy(0, r.top - top - 40); r = el.getBoundingClientRect(); }
        // Si el elemento es muy alto, se marca solo la parte de arriba.
        const hgt = Math.min(r.height, crop - 80);
        const m = document.createElement('div'); m.className = 'ay-mark';
        m.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;border:3px solid #ff6b1a;border-radius:12px;box-shadow:0 0 0 4000px rgba(0,0,0,.28);left:' + (r.left - 6) + 'px;top:' + (r.top - 6) + 'px;width:' + (r.width + 12) + 'px;height:' + (hgt + 12) + 'px';
        document.body.append(m);
        return { top: r.top, height: hgt, cx: r.left + r.width / 2, w: r.width };
      }, { sel: s.mark, crop: cfg.crop });
      if (!box) { console.log('FALTA', dev, id, s.mark); continue; }
      await p.waitForTimeout(250);
      const y = Math.max(0, Math.min(cfg.viewport.height - cfg.crop, Math.round(box.top + box.height / 2 - cfg.crop / 2)));
      // En la compu la foto se agranda si lo marcado es ancho, para que se vea entero.
      const w = cfg.isMobile ? cfg.width : Math.min(cfg.viewport.width - 200, Math.max(cfg.width, Math.round(box.w + 80)));
      const x = Math.max(0, Math.min(cfg.viewport.width - w, Math.round(box.cx - w / 2)));
      const png = await p.screenshot({ clip: { x, y, width: w, height: cfg.crop } });
      // Pasa a WebP con el mismo navegador (más liviano para el celu y para usar sin señal).
      const webp = await p.evaluate(async b64 => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); const k = Math.min(1, 1080 / i.width); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.78).split(',')[1]; }, png.toString('base64'));
      fs.writeFileSync(path.join(OUT, id + '-' + dev + '.webp'), Buffer.from(webp, 'base64'));
      await p.evaluate(() => document.querySelectorAll('.ay-mark').forEach(x => x.remove()));
    }
    console.log(dev, 'listo');
    await ctx.close();
  }
  await b.close();
})();
