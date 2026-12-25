import { tr } from './i18n';
// Obal nad původním převodníkem PrinCube (wasm worker v tiskárně: /js/workers/mbc/mbc-m.js).
// Logika převzata z původního js/workers/mbc.js (get_mt, parametry), aby výstup .mbd byl totožný.

import type { AppConf } from './printer';

// 8×1 BMP s paletou barev, kalibrace C/M/Y se zapisuje do bajtů (stejně jako originál)
const MT = new Uint8Array([
  0x42, 0x4d, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x00,
  0x00, 0x00, 0x28, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00,
  0x00, 0x00, 0x01, 0x00, 0x18, 0x00, 0x00, 0x00, 0x00, 0x00, 0x18, 0x00,
  0x00, 0x00, 0x23, 0x2e, 0x00, 0x00, 0x23, 0x2e, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0xff, 0x00, 0xff,
  0x00, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0x00, 0xff, 0x00,
  0x00, 0x00, 0x00, 0xff, 0xff, 0xff,
]);

function getMt(c: number, m: number, y: number) {
  const t = new Uint8Array(MT);
  t[0x38] = t[0x41] = t[0x47] = t[0x4a] = 0xff - c;
  t[0x3a] = t[0x40] = t[0x43] = t[0x49] = 0xff - m;
  t[0x3c] = t[0x42] = t[0x45] = t[0x48] = 0xff - y;
  return t;
}

export const WORKER_URL = '/js/workers/mbc/mbc-m.js';

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let busy: Promise<unknown> = Promise.resolve();

function ensureWorker(): Promise<void> {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    try {
      worker = new Worker(WORKER_URL);
    } catch (e) {
      reject(e);
      return;
    }
    const t = setTimeout(() => reject(new Error(tr('Převodník tiskárny se nenačetl (je tiskárna dostupná?)'))), 60000);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.str === 'mbc:ready') {
        clearTimeout(t);
        worker!.removeEventListener('message', onMsg);
        resolve();
      }
    };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', (e) => { clearTimeout(t); reject(new Error(tr('Převodník: ') + (e.message || tr('chyba načtení')))); });
  });
  ready.catch(() => { ready = null; worker = null; });
  return ready;
}

/** Spustí načítání převodníku dopředu (3,4 MB wasm). */
export function preloadConverter() {
  ensureWorker().catch(() => { /* zkusí se znovu při tisku */ });
}

export interface ConvParams {
  brightness: number;   // 0–200 (100 = beze změny)
  saturation: number;   // 0–500 (100 = beze změny)
  density: number;      // 1–100 výsledná (už vynásobená globální hustotou)
}

/** PNG (výška 684 px) → data .mbd. Volání jsou serializovaná (jeden worker). */
export function convert(png: Uint8Array, p: ConvParams, conf: AppConf, onProgress?: (f: number) => void): Promise<Uint8Array> {
  const run = async () => {
    await ensureWorker();
    const w = worker!;
    return new Promise<Uint8Array>((resolve, reject) => {
      const onMsg = (ev: MessageEvent) => {
        const s: string = ev.data?.str ?? '';
        if (s === 'mbc:done' || s.startsWith('mbc:done')) {
          w.removeEventListener('message', onMsg);
          onProgress?.(1);
          resolve(ev.data.mb_dat as Uint8Array);
        } else if (s === 'mbc:err') {
          w.removeEventListener('message', onMsg);
          reject(new Error(tr('Převod obrázku selhal')));
        } else if (s === 'mbc:p0' || s === 'mbc:p1') onProgress?.(0.2);
        else if (s === 'mbc:p2') onProgress?.(0.4);
        else if (s === 'mbc:p3') onProgress?.(0.6);
        else if (s === 'mbc:p4') onProgress?.(0.8);
      };
      w.addEventListener('message', onMsg);
      w.postMessage({
        mt: getMt(conf.c_cali, conf.m_cali, conf.y_cali),
        img: png,
        brightness: String(p.brightness),
        saturation: String(p.saturation),
        density_n: String(Math.max(100 - p.density, 1)),
        invert: conf.invert, c_order: conf.c_order, c_width: conf.c_width, dpi_step: conf.dpi_step,
      });
    });
  };
  const next = busy.then(run, run);
  busy = next.catch(() => undefined);
  return next;
}
