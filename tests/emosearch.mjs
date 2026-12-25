import { chromium } from 'playwright';
import { exe, OUT, PRINTER_APP } from './_env.mjs';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ locale: process.env.LANG_UI || 'cs-CZ', viewport: { width: 1440, height: 900 } });
await page.goto(PRINTER_APP);
await page.waitForTimeout(1500);
await page.click('#tools button[data-t=emoji]');
await page.waitForSelector('.emo-grid .emo');
for (const q of ['srdce', 'pes', 'dort', 'slunce', 'vánoce', 'kočka']) {
  const t0 = Date.now();
  await page.fill('.emo-search', q);
  await page.waitForFunction(q => document.querySelector('.emo-title')?.textContent?.includes(q), q, { timeout: 20000 });
  const names = await page.$$eval('.emo-grid .emo', b => b.slice(0, 5).map(x => x.title));
  console.log(q, Date.now() - t0, 'ms', await page.locator('.emo-grid .emo').count(), names.join(' | '));
}
await browser.close();
