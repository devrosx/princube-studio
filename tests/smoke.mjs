// Kouřový test v Chromiu: načtení, přidání objektů, screenshot, převod přes wasm worker (bez odeslání)
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:5199/';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const browser = await chromium.launch({ executablePath: exe });
const mobile = process.env.MOBILE === '1';
const page = await browser.newPage(mobile ? { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(URL);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/01_empty${mobile ? '_m' : ''}.png` });
// přidat text, QR, kód
await page.click('#tools button[data-t=text]');
await page.keyboard.type('Ahoj světe č. {n}');
await page.keyboard.press('Escape');
if (mobile) await page.click('#sheet-handle');
await page.click('#tools button[data-t=qr]');
await page.click('#tools button[data-t=barcode]');
await page.click('#tools button[data-t=shapes]'); await page.click('.popmenu button:has-text("Rámeček")');
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/02_objects${mobile ? '_m' : ''}.png` });
// vybrat text → inspektor
const st = await page.evaluate(() => { const s = window.__studio.store; return { n: s.project.jobs[0].objects.length, types: s.project.jobs[0].objects.map(o => o.type), text: s.project.jobs[0].objects[0].text }; });
console.log('model', JSON.stringify(st));
await page.evaluate(() => { const s = window.__studio; s.store.selected = [s.store.project.jobs[0].objects[0].id]; s.emit('selection'); });
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/03_textsel${mobile ? '_m' : ''}.png` });
console.log('errors', JSON.stringify(errors, null, 1));
await browser.close();
