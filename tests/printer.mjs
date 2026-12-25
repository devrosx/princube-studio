import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(PRINTER_APP);
await page.waitForTimeout(2500);
// šablona QR + text přes dialog
await page.click('#bprj');
await page.waitForTimeout(800);
await page.click('text=QR + text');
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/10_printer_tpl.png` });
// uložit do tiskárny
await page.fill('#pname', 'Test uložení Claude');
await page.click('#bsave');
await page.waitForTimeout(3000);
const toastTxt = await page.textContent('#toast');
console.log('toast:', toastTxt);
// seznam v tiskárně
await page.click('#bprj');
await page.waitForTimeout(5000);
await page.screenshot({ path: `${OUT}/11_printer_list.png` });
const list = await page.evaluate(async () => (await fetch('/cgi-bin/prj?cmd=list')).json());
console.log('list:', JSON.stringify(list));
const id = list.list.find(x => x.name === 'Test uložení Claude')?.id;
const got = await page.evaluate(async id => { const t = await (await fetch(`/prj/${id}.json`)).text(); return { len: t.length, name: JSON.parse(t).name, objs: JSON.parse(t).jobs[0].objects.length }; }, id);
console.log('get:', JSON.stringify(got));
const del = await page.evaluate(async id => (await fetch(`/cgi-bin/prj?cmd=del&id=${id}`)).json(), id);
console.log('del:', JSON.stringify(del));
console.log('errors', JSON.stringify(errors, null, 1));
await browser.close();
