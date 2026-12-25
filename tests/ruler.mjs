import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const D = OUT;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 600 } });
await page.goto('http://localhost:5199/');
await page.waitForTimeout(1200);
const r = await page.evaluate(async () => {
  const R = await import('/src/render.ts'); const { appConf } = await import('/src/settings.ts');
  const real = window.fetch; const files = [];
  window.fetch = async (u, i) => { const s = String(u); if (s.includes('/upload')) { files.push(i.body.get('file').size); return new Response('{"status": "ok"}'); } if (s.includes('sync') || s.includes('rm_upload')) return new Response('{"status": "ok"}'); return real(u, i); };
  try { await R.sendProject(R.rulerProject(), appConf, () => {}, 1); } finally { window.fetch = real; }
  const u = await R.jobThumb(R.rulerProject(), R.rulerProject().jobs[0], 1400, 200);
  return { files, u };
});
console.log('upload chunks', r.files.join(','), 'total', r.files.reduce((a, b) => a + b, 0));
await page.setContent(`<img src="${r.u}" style="background:#fff">`);
await page.screenshot({ path: `${D}/ruler.png` });
await browser.close();
