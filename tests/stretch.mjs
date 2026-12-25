import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const D = OUT;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto('http://localhost:5199/');
await page.waitForTimeout(1500);
const r = await page.evaluate(async () => {
  const R = await import('/src/render.ts');
  const { appConf } = await import('/src/settings.ts');
  const real = window.fetch; const sizes = [];
  let cur = 0;
  window.fetch = async (u, init) => {
    const url = String(u);
    if (url.includes('/cgi-bin/upload')) { cur += init.body.get('file').size; return new Response('{"status": "ok"}'); }
    if (url.includes('cmd=sync') || url.includes('rm_upload')) return new Response('{"status": "ok"}');
    return real(u, init);
  };
  const out = {};
  for (const f of [1, 1.05]) { cur = 0; await R.sendProject(R.rulerProject(), appConf, () => {}, f); out[f] = cur; }
  window.fetch = real;
  return out;
});
console.log('mbd bytes', JSON.stringify(r), 'ratio', (r['1.05'] / r['1']).toFixed(4));
await page.click('#bset');
await page.waitForTimeout(1500);
await page.fill('.settings input[placeholder^="např"]', '96.5');
await page.waitForTimeout(200);
await page.screenshot({ path: `${D}/50_settings.png` });
console.log('comp value', await page.evaluate(() => document.querySelectorAll('.settings .unitin input')[0].value));
console.log('errors', errors);
await browser.close();
