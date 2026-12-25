import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const D = OUT;
const mobile = !!process.env.MOBILE;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage(mobile ? { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true } : { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(process.env.URL || 'http://localhost:5199/');
await page.waitForTimeout(1500);
await page.evaluate(() => { const s = window.__studio; s.store.project.jobs[0].objects = []; s.emit('project'); });
await page.setInputFiles('#imgfile', [`${D}/photo.jpg`]);
await page.waitForTimeout(1200);
const get = () => page.evaluate(() => { const o = window.__studio.store.project.jobs[0].objects[0]; return { x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h), crop: Object.fromEntries(Object.entries(o.crop).map(([k, v]) => [k, +v.toFixed(3)])) }; });
console.log('start ', JSON.stringify(await get()));
if (mobile) await page.click('#sheet-handle');
await page.click('text=✂ Oříznout…');
await page.waitForTimeout(600);
await page.screenshot({ path: `${D}/40_crop_open${mobile ? '_m' : ''}.png` });
// táhni pravý dolní roh výřezu doleva nahoru
const a = await page.evaluate(() => {
  const st = window.__studio.editor.stage; const r = st.findOne('.croprect'); const b = r.getClientRect();
  const c = st.container().getBoundingClientRect();
  return { x: c.left + b.x + b.width, y: c.top + b.y + b.height, mx: c.left + b.x + b.width / 2, my: c.top + b.y + b.height / 2, bw: b.width, bh: b.height };
});
await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x - a.bw * 0.4, a.y - a.bh * 0.3, { steps: 10 }); await page.mouse.up();
// posuň výřez doprava
await page.mouse.move(a.mx - a.bw * 0.2, a.my - a.bh * 0.15); await page.mouse.down(); await page.mouse.move(a.mx, a.my - a.bh * 0.1, { steps: 10 }); await page.mouse.up();
await page.waitForTimeout(300);
await page.screenshot({ path: `${D}/41_crop_drag${mobile ? '_m' : ''}.png` });
await page.click('.cropbar [data-a=applyfill]');
await page.waitForTimeout(600);
console.log('after ', JSON.stringify(await get()));
await page.screenshot({ path: `${D}/42_crop_done${mobile ? '_m' : ''}.png` });
// znovu otevřít a Esc
await page.keyboard.press('c');
await page.waitForTimeout(500);
const open = await page.evaluate(() => !!document.querySelector('.cropbar'));
await page.keyboard.press('Escape');
const closed = await page.evaluate(() => !document.querySelector('.cropbar'));
console.log('reopen', open, 'esc closed', closed, JSON.stringify(await get()));
await page.keyboard.press('Control+z');
console.log('undo  ', JSON.stringify(await get()));
console.log('errors', errors);
await browser.close();
