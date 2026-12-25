import { tr } from './i18n';
// Vytváření Konva uzlů z modelu (sdílené editorem i exportem pro tisk)
import Konva from 'konva';
import qrcode from 'qrcode-generator';
import JsBarcode from 'jsbarcode';
import { Obj, ImageObj, QrObj, BarcodeObj, Project, VarCtx, substitute } from './model';

// ---------- assety ----------

const imgCache = new Map<string, Promise<HTMLImageElement>>();
const imgReady = new Map<string, HTMLImageElement>();

export function loadAsset(p: Project, id: string): Promise<HTMLImageElement> {
  const a = p.assets[id];
  const key = id + ':' + (a ? a.data.length : 0);
  let pr = imgCache.get(key);
  if (!pr) {
    pr = new Promise((resolve, reject) => {
      if (!a) { reject(new Error(tr('Chybí obrázek ') + id)); return; }
      const im = new Image();
      im.onload = () => { imgReady.set(key, im); resolve(im); };
      im.onerror = () => reject(new Error(tr('Obrázek nejde načíst')));
      im.src = a.data;
    });
    imgCache.set(key, pr);
  }
  return pr;
}

function readyAsset(p: Project, id: string): HTMLImageElement | undefined {
  const a = p.assets[id];
  return imgReady.get(id + ':' + (a ? a.data.length : 0));
}

function hexToRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

const procCache = new Map<string, HTMLCanvasElement>();

function procKey(o: ImageObj, dataLen: number) {
  return [o.asset, dataLen, o.flipX, o.flipY, o.brightness, o.contrast, o.saturation, o.removeBg, o.bgColor, o.bgTol,
    o.mono, o.monoColor, o.monoThreshold, o.monoShade, o.invert, o.crop.l, o.crop.t, o.crop.r, o.crop.b].join('|');
}

/** Aplikuje úpravy obrázku (ořez, převrácení, jas/kontrast/sytost, odstranění pozadí, 1 barva, invert). */
export function processImage(im: HTMLImageElement, o: ImageObj, dataLen: number): HTMLCanvasElement {
  const key = procKey(o, dataLen);
  const hit = procCache.get(key);
  if (hit) return hit;
  const sw = im.naturalWidth, sh = im.naturalHeight;
  const cx = Math.round(sw * o.crop.l), cy = Math.round(sh * o.crop.t);
  const cw = Math.max(1, Math.round(sw * (1 - o.crop.l - o.crop.r)));
  const ch = Math.max(1, Math.round(sh * (1 - o.crop.t - o.crop.b)));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.save();
  g.translate(o.flipX ? cw : 0, o.flipY ? ch : 0);
  g.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
  g.drawImage(im, cx, cy, cw, ch, 0, 0, cw, ch);
  g.restore();

  const needPix = o.brightness || o.contrast || o.saturation || o.removeBg || o.mono || o.invert;
  if (needPix) {
    const id = g.getImageData(0, 0, cw, ch);
    const d = id.data;
    const [br, bgc, bb] = hexToRgb(o.bgColor);
    const tol = (o.bgTol / 100) * 441.7; // max vzdálenost v RGB
    const soft = Math.max(8, tol * 0.25);
    const [mr, mg, mb] = hexToRgb(o.monoColor);
    const bF = o.brightness * 2.55;
    const cF = (259 * (o.contrast * 2.55 + 255)) / (255 * (259 - o.contrast * 2.55));
    const sF = 1 + o.saturation / 100;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], gg = d[i + 1], b = d[i + 2], a = d[i + 3];
      if (o.removeBg && a > 0) {
        const dist = Math.sqrt((r - br) ** 2 + (gg - bgc) ** 2 + (b - bb) ** 2);
        if (dist <= tol) a = 0;
        else if (dist < tol + soft) a = Math.round(a * (dist - tol) / soft);
      }
      if (o.brightness) { r += bF; gg += bF; b += bF; }
      if (o.contrast) { r = cF * (r - 128) + 128; gg = cF * (gg - 128) + 128; b = cF * (b - 128) + 128; }
      if (o.saturation) {
        const l = 0.299 * r + 0.587 * gg + 0.114 * b;
        r = l + (r - l) * sF; gg = l + (gg - l) * sF; b = l + (b - l) * sF;
      }
      if (o.invert) { r = 255 - r; gg = 255 - gg; b = 255 - b; }
      if (o.mono) {
        const l = 0.299 * r + 0.587 * gg + 0.114 * b;
        if (o.monoShade) {
          const t = (255 - l) / 255;
          a = Math.round(a * Math.min(1, 0.12 + 1.3 * Math.pow(t, 1.3)));
          r = mr; gg = mg; b = mb;
        } else if (l < o.monoThreshold) { r = mr; gg = mg; b = mb; } else { a = 0; }
      }
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = a;
    }
    g.putImageData(id, 0, 0);
  }
  if (procCache.size > 60) procCache.clear();
  procCache.set(key, c);
  return c;
}

// ---------- QR a čárové kódy ----------

export function qrCanvas(o: QrObj, ctx: VarCtx): HTMLCanvasElement {
  const text = substitute(o.text || ' ', ctx);
  const c = document.createElement('canvas');
  try {
    const q = qrcode(0, o.ecc);
    q.addData(unescape(encodeURIComponent(text)), 'Byte');
    q.make();
    const n = q.getModuleCount();
    const m = Math.max(0, Math.round(o.margin));
    const cell = 1; // 1 px na modul – zvětšuje se bez vyhlazování (ostré hrany)
    c.width = c.height = (n + 2 * m) * cell;
    const g = c.getContext('2d')!;
    if (o.bg) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    g.fillStyle = o.fill;
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++)
      if (q.isDark(r, col)) g.fillRect((col + m) * cell, (r + m) * cell, cell, cell);
  } catch {
    errorPlaceholder(c, tr('Text je na QR moc dlouhý'));
  }
  return c;
}

export function barcodeCanvas(o: BarcodeObj, ctx: VarCtx): { canvas: HTMLCanvasElement; ok: boolean } {
  const value = substitute(o.value || '', ctx);
  const c = document.createElement('canvas');
  let ok = true;
  try {
    JsBarcode(c, value, {
      format: o.format, width: 4, height: 240, margin: 0, displayValue: o.showText,
      fontSize: 44, textMargin: 4, font: 'Inter', lineColor: o.fill,
      background: o.bg ? '#ffffff' : 'rgba(0,0,0,0)',
      valid: (v: boolean) => { ok = v; },
    });
  } catch {
    ok = false;
  }
  if (!ok || !c.width) errorPlaceholder(c, tr('Neplatný kód'));
  return { canvas: c, ok };
}

function errorPlaceholder(c: HTMLCanvasElement, msg: string) {
  c.width = 600; c.height = 240;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fde8e8'; g.fillRect(0, 0, 600, 240);
  g.strokeStyle = '#d33'; g.lineWidth = 8; g.strokeRect(4, 4, 592, 232);
  g.fillStyle = '#d33'; g.font = 'bold 56px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(msg, 300, 120);
}

// ---------- uzly ----------

/** Obrázek kreslený bez vyhlazování (ostré hrany QR a čárových kódů v každém měřítku). */
function pixelImage(common: Record<string, any>, img: HTMLCanvasElement, w: number, hh: number): Konva.Shape {
  return new Konva.Shape({
    ...common,
    width: w,
    height: hh,
    sceneFunc(ctx, shape) {
      const c = ctx._context;
      const prev = c.imageSmoothingEnabled;
      c.imageSmoothingEnabled = false;
      c.drawImage(img, 0, 0, shape.width(), shape.height());
      c.imageSmoothingEnabled = prev;
    },
    hitFunc(ctx, shape) {
      ctx.beginPath();
      ctx.rect(0, 0, shape.width(), shape.height());
      ctx.closePath();
      ctx.fillStrokeShape(shape);
    },
  });
}

export function fontStyle(bold: boolean, italic: boolean) {
  return `${italic ? 'italic ' : ''}${bold ? 'bold' : 'normal'}`;
}

/**
 * Vytvoří Konva uzel z objektu. Pro obrázky, které se ještě načítají, zavolá onLoad po načtení.
 */
export function createNode(o: Obj, p: Project, ctx: VarCtx, onLoad?: () => void): Konva.Shape {
  const common = { id: o.id, name: 'obj', x: o.x, y: o.y, rotation: o.rotation, opacity: o.opacity ?? 1, visible: !o.hidden };
  switch (o.type) {
    case 'text': {
      return new Konva.Text({
        ...common,
        text: substitute(o.text, ctx),
        fontFamily: `"${o.font}"`,
        fontSize: o.size,
        fontStyle: fontStyle(o.bold, o.italic),
        textDecoration: o.underline ? 'underline' : '',
        fill: o.fill,
        stroke: o.stroke || undefined,
        strokeWidth: o.stroke ? o.strokeWidth : 0,
        fillAfterStrokeEnabled: true,
        align: o.align,
        lineHeight: o.lineHeight,
        letterSpacing: o.letterSpacing,
        scaleX: o.stretch,
        width: o.width ?? undefined,
        wrap: o.width ? 'word' : 'none',
      });
    }
    case 'image': {
      const node = new Konva.Image({ ...common, image: undefined, width: o.w, height: o.h });
      const dataLen = p.assets[o.asset]?.data.length ?? 0;
      const ready = readyAsset(p, o.asset);
      if (ready) node.image(processImage(ready, o, dataLen));
      else loadAsset(p, o.asset).then(im => { node.image(processImage(im, o, dataLen)); onLoad?.(); }).catch(() => { /* chybějící asset */ });
      return node;
    }
    case 'qr':
      return pixelImage(common, qrCanvas(o, ctx), o.size, o.size);
    case 'barcode':
      return pixelImage(common, barcodeCanvas(o, ctx).canvas, o.w, o.h);
    case 'rect': {
      return new Konva.Rect({
        ...common, width: o.w, height: o.h, cornerRadius: o.radius,
        fill: o.fill || undefined, stroke: o.stroke || undefined, strokeWidth: o.stroke ? o.strokeWidth : 0,
      });
    }
    case 'ellipse': {
      return new Konva.Ellipse({
        ...common, radiusX: o.w / 2, radiusY: o.h / 2, offsetX: -o.w / 2, offsetY: -o.h / 2,
        fill: o.fill || undefined, stroke: o.stroke || undefined, strokeWidth: o.stroke ? o.strokeWidth : 0,
      });
    }
  }
}

/** Počká na načtení všech obrázků projektu (před exportem). */
export async function preloadAssets(p: Project) {
  const ids = new Set<string>();
  for (const j of p.jobs) for (const o of j.objects) if (o.type === 'image') ids.add(o.asset);
  await Promise.all([...ids].map(id => loadAsset(p, id).catch(() => null)));
}

/** Počká na webfonty použité v projektu. */
export async function preloadFonts(p: Project) {
  const want = new Set<string>();
  for (const j of p.jobs) for (const o of j.objects) if (o.type === 'text') want.add(`${fontStyle(o.bold, o.italic)} 40px "${o.font}"`);
  await Promise.all([...want].map(f => document.fonts.load(f).catch(() => null)));
}
