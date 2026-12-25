import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ' });
const net = [];
page.on('response', r => { if (r.url().includes('prj')) net.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
await page.goto(PRINTER_APP);
await page.waitForTimeout(2000);
const r = await page.evaluate(async () => {
  const P = await import('./assets/' + [...document.scripts].map(s => s.src).find(s => s.includes('index-')).split('/assets/')[1]).catch(e => null);
  return !!P;
});
await page.click('#bsave');
await page.waitForTimeout(4000);
const list = await page.evaluate(async () => (await fetch('/cgi-bin/prj?cmd=list')).json());
for (const m of list.list) {
  const info = await page.evaluate(async m => { const r = await fetch(`/prj/${m.id}.png?t=${m.mtime}`); const b = await r.arrayBuffer(); return { status: r.status, len: b.byteLength, head: Array.from(new Uint8Array(b).slice(0, 8)) }; }, m);
  console.log(m.id, JSON.stringify(info));
  await page.evaluate(async id => fetch(`/cgi-bin/prj?cmd=del&id=${id}`), m.id);
}
console.log(net.join('\n'));
await browser.close();
