import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const D = OUT;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(process.env.URL || 'http://localhost:5199/');
await page.waitForTimeout(1500);
await page.evaluate(() => { const s = window.__studio; s.store.project.jobs[0].objects = []; s.emit('project'); });
await page.click('#tools button[data-t=hand]');
await page.waitForSelector('.hand-ta');
await page.waitForTimeout(300);
await page.keyboard.type('Milá babičko, posílám ti srdečné pozdravy z hor. Máme se krásně, sníh je až po kolena!');
await page.waitForTimeout(600);
await page.screenshot({ path: `${D}/70_hand_modal.png` });
await page.click('.hand .seg button:nth-child(2)');
await page.waitForTimeout(500);
await page.screenshot({ path: `${D}/71_hand_2lines.png` });
await page.click('.hand .seg button:nth-child(1)');
await page.click('text=Vložit na pás');
await page.waitForTimeout(800);
const o = await page.evaluate(() => { const o = window.__studio.store.project.jobs.at(-1).objects[0]; return { n: window.__studio.store.project.jobs.length, font: o.font, fill: o.fill, size: Math.round(o.size), y: Math.round(o.y), text: o.text.slice(0, 30), hand: o.hand }; });
console.log(JSON.stringify(o));
// skutečný rozsah inkoustu v tisku
const ink = await page.evaluate(async () => {
  const R = await import('/src/render.ts'); const p = window.__studio.store.project;
  const c = (await (async () => { const S = await import('/src/model.ts'); return null; })());
  const st = window.__studio.editor.content; const n = st.getChildren()[0];
  const cv = n.toCanvas({ pixelRatio: 1 }); return null;
});
await page.screenshot({ path: `${D}/72_hand_canvas.png` });
// znovu otevřít dvojklikem přes Enter
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
console.log('reopen title', await page.textContent('.modal-h span'));
console.log('errors', errors);
await browser.close();
