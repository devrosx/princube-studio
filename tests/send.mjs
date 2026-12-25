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
  const M = await import('/src/model.ts');
  const P = await import('/src/printer.ts');
  const conf = await P.getAppConf();
  // podvrhnout síť: zaznamenat nahrávání
  const log = []; const files = {};
  const realFetch = window.fetch;
  window.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('rm_upload') || u.includes('cmd=sync')) { log.push(u); return new Response('{"status": "ok"}'); }
    if (u.includes('/cgi-bin/upload')) {
      const fd = init.body; const f = fd.get('file'); const pos = +fd.get('pos');
      files[f.name] = Math.max(files[f.name] || 0, pos + f.size); log.push(`upload ${f.name} pos=${pos} size=${f.size}`);
      return new Response('{"status": "ok"}');
    }
    return realFetch(url, init);
  };
  const out = {};
  // 1) dlouhý pás 200 mm (segmenty)
  const p = M.newProject('long');
  p.jobs[0].lengthMm = 200;
  p.jobs[0].objects.push({ id: 'a', x: 20, y: 60, ...M.defaultText('Dlouhý pás přes 200 mm — segmenty se musí navazovat') });
  let t0 = performance.now();
  out.longFiles = await R.sendProject(p, conf, () => {});
  out.long = { ms: Math.round(performance.now() - t0), files: { ...files }, log: log.slice() };
  // 2) série 3 ks, každá úloha zvlášť
  for (const k in files) delete files[k]; log.length = 0;
  const s = M.newProject('serie');
  s.series = { on: true, start: 7, step: 1, count: 3, pad: 3 };
  s.jobs[0].objects.push({ id: 'b', x: 10, y: 60, ...M.defaultText('Č. {n}') });
  t0 = performance.now();
  out.serieFiles = await R.sendProject(s, conf, () => {});
  out.serie = { ms: Math.round(performance.now() - t0), files: { ...files }, units: R.buildUnits(s).map(u => u.name) };
  window.fetch = realFetch;
  return out;
});
console.log(JSON.stringify(res, null, 1));
console.log('errors', errors);
await browser.close();
