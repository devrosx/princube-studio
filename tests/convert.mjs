import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto('http://localhost:5199/');
await page.waitForTimeout(1200);
const res = await page.evaluate(async () => {
  const R = await import('/src/render.ts');
  const C = await import('/src/convert.ts');
  const M = await import('/src/model.ts');
  const P = await import('/src/printer.ts');
  const conf = await P.getAppConf();
  const out = { conf };
  // krátký pás: 30 mm text
  const p = M.newProject('t');
  p.jobs[0].objects.push({ id: 'a', x: 20, y: 60, ...M.defaultText('Test 123 ěščř') });
  const L = R.jobLengthPx(p.jobs[0], p, M.previewCtx(p));
  out.shortLenMm = M.px2mm(L);
  // vlastní převod jednoho PNG
  const t0 = performance.now();
  const c = document.createElement('canvas'); c.width = 1000; c.height = 684;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 684); g.fillStyle = '#000'; g.fillRect(100, 100, 300, 300);
  const png = await R.canvasToPng(c);
  const dat = await C.convert(png, { brightness: 100, saturation: 100, density: 80 }, conf);
  out.single = { ms: Math.round(performance.now() - t0), len: dat.length, header: Array.from(dat.slice(0, 16)), colsGuess: (dat.length - 16) / 408 };
  return out;
});
console.log(JSON.stringify(res, null, 1));
console.log('errors', errors);
await browser.close();
