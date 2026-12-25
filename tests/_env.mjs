// Společné nastavení testů (Playwright).
//   CHROME=/cesta/k/chrome  – vlastní Chromium (jinak Playwright výchozí)
//   OUT=adresář             – snímky a pomocné soubory (výchozí test-results/)
//   PRINTER_IP=192.168.x.y  – tiskárna pro testy proti nasazené appce
import fs from 'node:fs';
export const exe = process.env.CHROME || undefined;
export const OUT = process.env.OUT || 'test-results';
fs.mkdirSync(OUT, { recursive: true });
export const PRINTER_APP = `http://${process.env.PRINTER_IP || '192.168.44.1'}/v2/`;
