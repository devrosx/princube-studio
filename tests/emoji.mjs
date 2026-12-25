import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const D = OUT;
const mobile = !!process.env.MOBILE;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage(mobile ? { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true } : { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(process.env.URL || 'http://localhost:5199/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(1500);
await page.evaluate(() => { const s = window.__studio; s.store.project.jobs[0].objects = []; s.emit('project'); });
await page.click('#tools button[data-t=emoji]');
await page.waitForTimeout(1200);
await page.screenshot({ path: `${D}/80_emoji${mobile ? '_m' : ''}.png` });
await page.click('.emo-grid .emo:nth-child(1)');
await page.click('.emo-grid .emo:nth-child(14)');
await page.fill('.emo-search', 'srdce');
await page.waitForTimeout(1500);
console.log('search results', await page.locator('.emo-grid .emo').count());
await page.click('.emo-grid .emo:nth-child(1)');
await page.fill('.emo-search', 'vanocni');
await page.waitForTimeout(800);
console.log('vanocni', await page.locator('.emo-grid .emo').count());
await page.click('.emo-grid .emo:nth-child(1)');
await page.click('.emo-foot button:has-text("Jednobarevně")');
await page.fill('.emo-search', 'pes');
await page.waitForTimeout(800);
await page.click('.emo-grid .emo:nth-child(1)');
await page.screenshot({ path: `${D}/81_emoji_search${mobile ? '_m' : ''}.png` });
await page.click('.emo-foot button.primary');
await page.waitForTimeout(800);
const n = await page.evaluate(() => window.__studio.store.project.jobs[0].objects.length);
console.log('objects', n);
await page.keyboard.press('Escape');
await page.screenshot({ path: `${D}/82_emoji_canvas${mobile ? '_m' : ''}.png` });
if (process.env.URL) { console.log('errors', errors); await browser.close(); process.exit(0); }
// převod do tiskových dat (bez odeslání)
const r = await page.evaluate(async () => {
  const R = await import('/src/render.ts'); const { appConf } = await import('/src/settings.ts');
  const real = window.fetch; let bytes = 0;
  window.fetch = async (u, i) => { const s = String(u); if (s.includes('/upload')) { bytes += i.body.get('file').size; return new Response('{"status": "ok"}'); } if (s.includes('sync') || s.includes('rm_upload')) return new Response('{"status": "ok"}'); return real(u, i); };
  try { await R.sendProject(window.__studio.store.project, appConf, () => {}); } finally { window.fetch = real; }
  return bytes;
});
console.log('mbd bytes', r);
console.log('errors', errors);
await browser.close();
