import { tr } from './i18n';
// Akce nad objekty: přidání, import obrázků, mazání, duplikace, zarovnání, pořadí
import { BarcodeObj, ImageObj, Obj, QrObj, STRIP_PX, ShapeObj, TextObj, defaultText, mm2px, uid } from './model';
import { store, job, commit, emit, select, selectedObjs } from './store';
import type { Editor } from './editor';
import { importProjectJson } from './projects';
import { loadAsset, processImage } from './nodes';

let editor: Editor;
export function initActions(e: Editor) { editor = e; }

export function add(o: Obj, edit = false) {
  job().objects.push(o);
  commit();
  emit('objects');
  select([o.id]);
  editor.fitIfOverflow();
  editor.reveal(o.id);
  if (edit && o.type === 'text') editor.editText(o.id);
}

export function addText(text = 'Text') {
  const t: TextObj = { id: uid('o'), x: editor.nextX(), y: 0, ...defaultText(text) };
  // svisle na střed pásu (výška textu ≈ size × 1.0)
  t.y = Math.round((STRIP_PX - t.size * t.lineHeight) / 2);
  add(t, true);
}

export function addQr(text = 'https://') {
  const size = STRIP_PX;
  const q: QrObj = { id: uid('o'), type: 'qr', x: editor.nextX(), y: 0, rotation: 0, text, size, ecc: 'M', margin: 0, fill: '#000000', bg: true };
  add(q);
}

export function addBarcode() {
  const b: BarcodeObj = {
    id: uid('o'), type: 'barcode', x: editor.nextX(), y: 0, rotation: 0, value: '123456789', format: 'CODE128',
    w: mm2px(30), h: STRIP_PX, showText: true, fill: '#000000', bg: true,
  };
  add(b);
}

export function addShape(kind: 'rect' | 'ellipse' | 'line') {
  const s: ShapeObj = kind === 'line'
    ? { id: uid('o'), type: 'rect', x: editor.nextX(), y: STRIP_PX / 2 - 8, rotation: 0, w: mm2px(15), h: 16, fill: '#000000', stroke: '', strokeWidth: 0, radius: 0 }
    : { id: uid('o'), type: kind, x: editor.nextX(), y: STRIP_PX * 0.1, rotation: 0, w: STRIP_PX * 0.8, h: STRIP_PX * 0.8, fill: '', stroke: '#000000', strokeWidth: Math.round(mm2px(0.4)), radius: 0 };
  add(s);
}

// ---------- obrázky ----------

const MAX_DIM = 2400;

function readAsDataURL(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(tr('Tento formát obrázku prohlížeč neumí otevřít')));
    im.src = src;
  });
}

/** Zmenší a normalizuje obrázek, vrátí dataURL + rozměry. */
async function normalizeImage(file: Blob): Promise<{ data: string; w: number; h: number; alpha: boolean }> {
  const src = await readAsDataURL(file);
  const im = await loadImg(src);
  const isSvg = file.type.includes('svg');
  let w = im.naturalWidth || 1000, h = im.naturalHeight || 1000;
  // SVG vykreslit v dostatečném rozlišení (výška ~1400 px)
  const target = isSvg ? Math.max(1400 / h, 1) : 1;
  let scale = Math.min(target * Math.max(w, h), MAX_DIM) / Math.max(w, h);
  if (!isSvg) scale = Math.min(1, scale);
  const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(im, 0, 0, cw, ch);
  // má průhlednost?
  let alpha = false;
  if (/png|gif|webp|svg/.test(file.type)) {
    const d = g.getImageData(0, 0, cw, ch).data;
    for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) { alpha = true; break; }
  }
  const data = alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
  return { data, w: cw, h: ch, alpha };
}

/** Odhad, zda je obrázek „logo" s bílým pozadím (rohy skoro bílé). */
function looksLikeLogoOnWhite(data: string): Promise<boolean> {
  return loadImg(data).then(im => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(im, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data;
    const corners = [0, 63, 63 * 64, 64 * 64 - 1].map(i => d.slice(i * 4, i * 4 + 4));
    return corners.every(p => p[0] > 235 && p[1] > 235 && p[2] > 235 && p[3] > 200);
  }).catch(() => false);
}

export async function importImageFile(file: Blob, at?: { x: number; y: number }) {
  const n = await normalizeImage(file);
  const id = uid('a');
  store.project.assets[id] = { data: n.data, w: n.w, h: n.h };
  const h = STRIP_PX;
  const w = h * n.w / n.h;
  const logo = !n.alpha && await looksLikeLogoOnWhite(n.data);
  const o: ImageObj = {
    id: uid('o'), type: 'image', asset: id, x: at ? Math.max(0, at.x - w / 2) : editor.nextX(), y: 0, rotation: 0, w, h,
    flipX: false, flipY: false, brightness: 0, contrast: 0, saturation: 0,
    removeBg: logo, bgColor: '#ffffff', bgTol: 12, mono: false, monoColor: '#000000', monoThreshold: 160, invert: false,
    crop: { l: 0, t: 0, r: 0, b: 0 },
  };
  add(o);
}

export async function importFiles(files: FileList | File[], at?: { x: number; y: number }) {
  for (const f of Array.from(files)) {
    if (f.type.startsWith('image/') || /\.(heic|heif|svg)$/i.test(f.name)) await importImageFile(f, at);
    else if (/\.json$/i.test(f.name) || f.type === 'application/json') {
      await importProjectJson(await f.text());
    }
  }
}

// ---------- úpravy výběru ----------

export function deleteSelected() {
  const ids = new Set(store.selected);
  if (!ids.size) return;
  const j = job();
  j.objects = j.objects.filter(o => !ids.has(o.id) || o.locked);
  select([]);
  commit();
  emit('objects');
}

export function duplicateSelected() {
  const objs = selectedObjs();
  if (!objs.length) return;
  const j = job();
  const ids: string[] = [];
  const dx = mm2px(1);
  for (const o of objs) {
    const c = JSON.parse(JSON.stringify(o)) as Obj;
    c.id = uid('o');
    c.x += dx;
    c.locked = false;
    j.objects.push(c);
    ids.push(c.id);
  }
  commit();
  emit('objects');
  select(ids);
}

export function nudge(dx: number, dy: number) {
  const objs = selectedObjs().filter(o => !o.locked);
  if (!objs.length) return;
  for (const o of objs) { o.x += dx; o.y += dy; }
  emit('objects');
  commitDebounced();
}

let nudgeTimer = 0;
function commitDebounced() { clearTimeout(nudgeTimer); nudgeTimer = window.setTimeout(commit, 350); }

export type AlignKind = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'fillh';

/** Zarovnání k pásu (1 objekt) nebo k sobě navzájem (více objektů). Svisle vždy k pásu. */
export function align(kind: AlignKind) {
  const objs = selectedObjs().filter(o => !o.locked);
  if (!objs.length) return;
  const boxes = objs.map(o => ({ o, b: editor.objBox(o.id)! })).filter(x => x.b);
  const multi = boxes.length > 1;
  const minX = multi ? Math.min(...boxes.map(x => x.b.x)) : 0;
  const maxX = multi ? Math.max(...boxes.map(x => x.b.x + x.b.width)) : editor.lengthPx;
  for (const { o, b } of boxes) {
    switch (kind) {
      case 'left': o.x += minX - b.x; break;
      case 'right': o.x += maxX - (b.x + b.width); break;
      case 'hcenter': o.x += (minX + maxX) / 2 - (b.x + b.width / 2); break;
      case 'top': o.y += 0 - b.y; break;
      case 'bottom': o.y += STRIP_PX - (b.y + b.height); break;
      case 'vcenter': o.y += STRIP_PX / 2 - (b.y + b.height / 2); break;
      case 'fillh': fitHeight(o, b); break;
    }
  }
  commit();
  emit('objects');
}

/** Roztáhne objekt na celou výšku pásu (zachová poměr stran). */
function fitHeight(o: Obj, b: { x: number; y: number; width: number; height: number }) {
  const k = STRIP_PX / b.height;
  switch (o.type) {
    case 'text': o.size *= k; if (o.width) o.width *= k; break;
    case 'qr': o.size *= k; break;
    default: o.w *= k; o.h *= k;
  }
  // po změně velikosti posunout nahoru (bez rotace přesně, s rotací přibližně)
  o.y = (o.y - b.y) * k;
  o.x = b.x + (o.x - b.x) * k;
}

export function zorder(dir: 'up' | 'down' | 'top' | 'bottom') {
  const j = job();
  const ids = new Set(store.selected);
  if (!ids.size) return;
  const sel = j.objects.filter(o => ids.has(o.id));
  const rest = j.objects.filter(o => !ids.has(o.id));
  if (dir === 'top') j.objects = [...rest, ...sel];
  else if (dir === 'bottom') j.objects = [...sel, ...rest];
  else {
    const arr = j.objects.slice();
    const idxs = arr.map((o, i) => (ids.has(o.id) ? i : -1)).filter(i => i >= 0);
    if (dir === 'up') for (let k = idxs.length - 1; k >= 0; k--) { const i = idxs[k]; if (i < arr.length - 1 && !ids.has(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; }
    else for (const i of idxs) if (i > 0 && !ids.has(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
    j.objects = arr;
  }
  commit();
  emit('objects');
}

export function toggleLock() {
  const objs = selectedObjs();
  if (!objs.length) return;
  const v = !objs.every(o => o.locked);
  objs.forEach(o => (o.locked = v));
  commit();
  emit('objects');
  emit('selection');
}

export function selectAll() {
  select(job().objects.filter(o => !o.locked).map(o => o.id));
}

// ---------- ořez obrázku na obsah ----------

/**
 * Ořízne obrázek na jeho skutečný obsah (bez průhledných / jednobarevných okrajů)
 * a zvětší ho na celou výšku tiskového pásu. Vrací false, když nic nenašel.
 */
export async function trimImage(id: string, toStripHeight = true): Promise<boolean> {
  const o = job().objects.find(x => x.id === id) as ImageObj | undefined;
  if (!o || o.type !== 'image') return false;
  const asset = store.project.assets[o.asset];
  if (!asset) return false;
  const im = await loadAsset(store.project, o.asset);
  // zpracovaný obrázek bez ořezu (s převrácením a úpravami, jak se tiskne)
  const full = processImage(im, { ...o, crop: { l: 0, t: 0, r: 0, b: 0 } }, asset.data.length);
  const W = full.width, H = full.height;
  const d = full.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  // barva pozadí = převládající barva rohů (pro obrázky bez průhlednosti)
  const corner = (x: number, y: number) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const cs = [corner(0, 0), corner(W - 1, 0), corner(0, H - 1), corner(W - 1, H - 1)];
  const bg = cs.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]))[2]; // světlejší medián
  const empty = (i: number) => {
    if (d[i + 3] < 24) return true;
    const dist = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
    return bg[3] > 200 && dist < 60;
  };
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    let row = y * W * 4;
    for (let x = 0; x < W; x++, row += 4) {
      if (!empty(row)) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return false;
  // malá rezerva 0,5 % aby se neusekly hrany
  const pad = Math.round(Math.max(W, H) * 0.005);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  // souřadnice zpracovaného obrázku → ořez ve zdrojovém (před převrácením)
  let l = x0 / W, r = (W - 1 - x1) / W, t = y0 / H, b = (H - 1 - y1) / H;
  if (o.flipX) [l, r] = [r, l];
  if (o.flipY) [t, b] = [b, t];
  o.crop = { l, t, r, b };
  const cw = asset.w * (1 - l - r), ch = asset.h * (1 - t - b);
  const aspect = cw / ch;
  if (toStripHeight) {
    o.h = STRIP_PX;
    o.w = STRIP_PX * aspect;
    o.y = 0;
    o.rotation = 0;
  } else {
    o.w = o.h * aspect;
  }
  commit();
  emit('objects');
  emit('selection');
  return true;
}
