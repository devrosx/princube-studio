import { tr } from './i18n';
// Export projektu → PNG pásy výšky 684 px → .mbd → nahrání do tiskárny
import Konva from 'konva';
import { Job, Project, STRIP_PX, VarCtx, mm2px, previewCtx } from './model';
import { createNode, preloadAssets, preloadFonts } from './nodes';
import { convert } from './convert';
import { AppConf, rmUpload, sync, upload } from './printer';

/** Max. plocha obrázku pro převodník (originál: 1600×1600) → max. šířka segmentu při výšce 684. */
const MAX_AREA = 1600 * 1600;
const MAX_SEG_W = Math.floor(MAX_AREA / STRIP_PX); // 3742 px ≈ 78 mm
const COL_BYTES = 272 * 1.5;                       // bajty na sloupec v .mbd (originál)
const HEADER = 16;

export const MIN_AUTO_MM = 3;
export const AUTO_MARGIN_PX = Math.round(mm2px(0.6));

function offscreenStage(width: number) {
  const div = document.createElement('div');
  const stage = new Konva.Stage({ container: div, width: Math.max(1, Math.ceil(width)), height: STRIP_PX });
  const layer = new Konva.Layer({ imageSmoothingEnabled: true });
  stage.add(layer);
  return { stage, layer };
}

/** Pravý okraj obsahu úlohy v px (s rotací). */
export function contentRight(job: Job, p: Project, ctx: VarCtx): number {
  if (!job.objects.length) return 0;
  const { stage, layer } = offscreenStage(10);
  let right = 0;
  for (const o of job.objects) {
    if (o.hidden) continue;
    const n = createNode(o, p, ctx);
    layer.add(n);
    const r = n.getClientRect({ skipShadow: true });
    right = Math.max(right, r.x + r.width);
  }
  stage.destroy();
  return right;
}

export function jobLengthPx(job: Job, p: Project, ctx: VarCtx): number {
  if (job.lengthMm && job.lengthMm > 0) return Math.round(mm2px(job.lengthMm));
  if (!job.objects.length) return Math.round(mm2px(30));
  const r = contentRight(job, p, ctx);
  return Math.max(Math.round(mm2px(MIN_AUTO_MM)), Math.ceil(r + AUTO_MARGIN_PX));
}

/** Vykreslí celou úlohu na offscreen stage (bílé pozadí všude). Vrací funkci pro výřez regionu. */
async function renderJob(job: Job, p: Project, ctx: VarCtx, stretch = 1) {
  const L0 = jobLengthPx(job, p, ctx);
  const L = Math.round(L0 * stretch);
  const { stage, layer } = offscreenStage(L);
  layer.scaleX(stretch); // kompenzace délky: natažení ve směru tisku
  layer.add(new Konva.Rect({ x: -20000, y: -2000, width: L + 40000, height: STRIP_PX + 4000, fill: '#ffffff' }));
  for (const o of job.objects) if (!o.hidden) layer.add(createNode(o, p, ctx));
  layer.draw();
  return {
    length: L,
    region(x: number, w: number): HTMLCanvasElement {
      const c = layer.toCanvas({ x, y: 0, width: Math.round(w), height: STRIP_PX, pixelRatio: 1 }) as HTMLCanvasElement;
      // pojistka: plné bílé pozadí (pro oblasti mimo vykreslené)
      const out = document.createElement('canvas');
      out.width = c.width; out.height = c.height;
      const g = out.getContext('2d')!;
      g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
      g.drawImage(c, 0, 0);
      return out;
    },
    destroy: () => stage.destroy(),
  };
}

export async function canvasToPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob: Blob = await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('PNG export selhal'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export interface Unit { name: string; items: { job: Job; ctx: VarCtx }[] }

/** Rozpis tiskových výstupů (souborů N.mbd) podle série a volby „spojit". */
export function buildUnits(p: Project): Unit[] {
  const base = previewCtx(p);
  const ctxs: VarCtx[] = [];
  if (p.series.on) {
    for (let i = 0; i < Math.max(1, Math.min(500, p.series.count)); i++)
      ctxs.push({ ...base, n: p.series.start + i * p.series.step });
  } else ctxs.push(base);
  const items: Unit['items'] = [];
  for (const ctx of ctxs) for (const job of p.jobs) items.push({ job, ctx });
  if (p.print.combine) return [{ name: tr('vše spojeně'), items }];
  return items.map(it => ({ name: p.series.on ? `${it.job.name} #${it.ctx.n}` : it.job.name, items: [it] }));
}

export interface SendStatus { phase: string; frac: number }

/** Převede a nahraje celý projekt do tiskárny. Vrací počet souborů (tiskových úloh). */
export async function sendProject(p: Project, conf: AppConf, onStatus: (s: SendStatus) => void, stretch = 1): Promise<number> {
  stretch = Math.max(0.5, Math.min(1.5, stretch || 1));
  onStatus({ phase: tr('Připravuji…'), frac: 0 });
  await preloadAssets(p);
  await preloadFonts(p);
  const units = buildUnits(p);
  if (units.length > 100) throw new Error(tr('Moc tiskových úloh najednou (max. 100) – zapni „Spojit do jednoho tisku" nebo zmenši sérii.'));
  const padPx = conf.c_width == 0 ? 134 : 150;
  const padBytes = Math.trunc(padPx / conf.dpi_step) * COL_BYTES;
  const density = Math.max(1, Math.min(100, Math.round(p.print.density * conf.density / 100)));
  const segMax = MAX_SEG_W - 2 * padPx;

  // pieces: pro každý unit seznam výřezů
  type Piece = { r: Awaited<ReturnType<typeof renderJob>>; x0: number; x1: number };
  const total = units.reduce((a, u) => a + u.items.length, 0);
  let doneItems = 0;

  const outputs: Uint8Array[] = [];
  for (let ui = 0; ui < units.length; ui++) {
    const u = units[ui];
    const pieces: Piece[] = [];
    const rendered: Awaited<ReturnType<typeof renderJob>>[] = [];
    for (const it of u.items) {
      const r = await renderJob(it.job, p, it.ctx, stretch);
      rendered.push(r);
      const k = Math.max(1, Math.ceil(r.length / segMax));
      const step = r.length / k;
      for (let s = 0; s < k; s++) pieces.push({ r, x0: Math.round(s * step), x1: Math.round((s + 1) * step) });
    }
    const parts: Uint8Array[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      const padBegin = i > 0, padEnd = i < pieces.length - 1;
      const x = pc.x0 - (padBegin ? padPx : 0);
      const w = (pc.x1 - pc.x0) + (padBegin ? padPx : 0) + (padEnd ? padPx : 0);
      const png = await canvasToPng(pc.r.region(x, w));
      const label = units.length > 1 ? tr('Převádím {0}/{1}', ui + 1, units.length) : (pieces.length > 1 ? tr('Převádím díl {0}/{1}', i + 1, pieces.length) : tr('Převádím'));
      let dat = await convert(png, { brightness: p.print.brightness, saturation: p.print.saturation, density }, conf,
        f => onStatus({ phase: label, frac: 0.75 * (doneItems + (i + f) / pieces.length * u.items.length) / total }));
      if (i > 0) dat = dat.slice(HEADER);
      if (padBegin) dat = dat.slice(padBytes);
      if (padEnd) dat = dat.slice(0, dat.length - padBytes);
      parts.push(dat);
    }
    rendered.forEach(r => r.destroy());
    doneItems += u.items.length;
    const len = parts.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(len);
    let off = 0;
    for (const pt of parts) { out.set(pt, off); off += pt.length; }
    outputs.push(out);
  }

  onStatus({ phase: tr('Odesílám'), frac: 0.75 });
  if (!(await rmUpload())) throw new Error(tr('Tiskárna neodpověděla (příprava nahrávání)'));
  const totalBytes = outputs.reduce((a, b) => a + b.length, 0);
  let sent = 0;
  for (let i = 0; i < outputs.length; i++) {
    await upload(outputs[i], `${i}.mbd`, f => onStatus({ phase: outputs.length > 1 ? tr('Odesílám {0}/{1}', i + 1, outputs.length) : tr('Odesílám'), frac: 0.75 + 0.25 * (sent + f * outputs[i].length) / totalBytes }));
    sent += outputs[i].length;
  }
  if (!(await sync())) throw new Error(tr('Nahráno, ale tiskárna nepotvrdila uložení (sync)'));
  onStatus({ phase: tr('Hotovo'), frac: 1 });
  return outputs.length;
}

/** Náhledový obrázek úlohy (pro seznam projektů). */
export async function thumbnail(p: Project, maxW = 480): Promise<Uint8Array | null> {
  const job = p.jobs[0];
  if (!job) return null;
  await preloadAssets(p);
  await preloadFonts(p);
  const r = await renderJob(job, p, previewCtx(p));
  const c = r.region(0, r.length);
  r.destroy();
  const s = Math.min(1, maxW / c.width, 160 / c.height);
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(c.width * s)); t.height = Math.max(1, Math.round(c.height * s));
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return canvasToPng(t);
}

/** Testovací obrazec: pruhy C/M/Y/K, mřížka a text pro kontrolu posunu barev. */
export function testPatternProject(): Project {
  const lengthMm = 40;
  const objs: any[] = [];
  const colors = ['#00ffff', '#ff00ff', '#ffff00', '#000000'];
  const wmm = 6;
  colors.forEach((c, i) => objs.push({ id: 'tp' + i, type: 'rect', x: mm2px(1 + i * (wmm + 0.5)), y: 0, rotation: 0, w: mm2px(wmm), h: STRIP_PX / 2, fill: c, stroke: '', strokeWidth: 0, radius: 0 }));
  for (let i = 0; i <= 12; i++)
    objs.push({ id: 'tl' + i, type: 'rect', x: mm2px(1 + i * 2), y: STRIP_PX / 2 + 10, rotation: 0, w: 3, h: STRIP_PX / 2 - 20, fill: '#000000', stroke: '', strokeWidth: 0, radius: 0 });
  objs.push({ id: 'tt', type: 'text', x: mm2px(27), y: STRIP_PX * 0.2, rotation: 0, text: 'Test\nCMYK', font: 'Inter', size: 220, bold: true, italic: false, underline: false, fill: '#000000', stroke: '', strokeWidth: 0, align: 'left', lineHeight: 1, letterSpacing: 0, stretch: 1, width: null });
  return {
    version: 1, id: 'testpattern', name: tr('Testovací obrazec'),
    jobs: [{ id: 'tj', name: 'Test', lengthMm, objects: objs }], assets: {},
    series: { on: false, start: 1, step: 1, count: 1, pad: 0 },
    print: { density: 100, brightness: 100, saturation: 100, combine: false }, updated: Date.now(),
  };
}

/** Měřicí pás: značky 0–100 mm (každý mm, 5 a 10 mm delší, čísla po 10 mm). */
export function rulerProject(): Project {
  const objs: any[] = [];
  const x0 = 2;
  for (let i = 0; i <= 100; i++) {
    const big = i % 10 === 0, mid = i % 5 === 0;
    const hgt = big ? STRIP_PX : mid ? STRIP_PX * 0.55 : STRIP_PX * 0.32;
    const w = big ? 4 : 3;
    objs.push({ id: 'r' + i, type: 'rect', x: mm2px(x0 + i) - w / 2, y: STRIP_PX - hgt, rotation: 0, w, h: hgt, fill: '#000000', stroke: '', strokeWidth: 0, radius: 0 });
    if (big && i < 100) objs.push({ id: 'n' + i, type: 'text', x: mm2px(x0 + i) + 12, y: 6, rotation: 0, text: String(i), font: 'Inter', size: 150, bold: true, italic: false, underline: false, fill: '#000000', stroke: '', strokeWidth: 0, align: 'left', lineHeight: 1, letterSpacing: 0, stretch: 1, width: null });
  }
  return {
    version: 1, id: 'ruler', name: tr('Měřicí pás 100 mm'),
    jobs: [{ id: 'rj', name: tr('Měřítko'), lengthMm: 106, objects: objs }], assets: {},
    series: { on: false, start: 1, step: 1, count: 1, pad: 0 },
    print: { density: 100, brightness: 100, saturation: 100, combine: false }, updated: Date.now(),
  };
}

/** Náhled jedné úlohy jako dataURL (pro galerii). */
export async function jobThumb(p: Project, job: Job, maxW = 360, maxH = 80): Promise<string> {
  await preloadAssets(p);
  await preloadFonts(p);
  const r = await renderJob(job, p, previewCtx(p));
  const c = r.region(0, r.length);
  r.destroy();
  const s = Math.min(1, maxW / c.width, maxH / c.height);
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(c.width * s)); t.height = Math.max(1, Math.round(c.height * s));
  const g = t.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/png');
}
