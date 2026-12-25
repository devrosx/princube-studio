// Ruční ořez obrázku přímo na plátně (jako ve Photoshopu):
// celý obrázek se ukáže ztlumeně, výřez se tahá / mění úchyty, Enter = použít, Esc = zrušit.
import { tr as T } from './i18n';
import Konva from 'konva';
import { ImageObj, STRIP_PX } from './model';
import { store, job, commit, emit, select } from './store';
import { loadAsset, processImage } from './nodes';
import type { Editor } from './editor';

interface CropSession {
  id: string;
  group: Konva.Group;
  rect: Konva.Rect;
  tr: Konva.Transformer;
  bar: HTMLElement;
  full: { x: number; y: number; w: number; h: number };
  origX: number;
  ratio: number | null;
  keyHandler: (e: KeyboardEvent) => void;
}

let cur: CropSession | null = null;

export const isCropping = () => !!cur;

export async function startCrop(ed: Editor, id: string) {
  if (cur) finishCrop(ed, false);
  const o = job().objects.find(x => x.id === id) as ImageObj | undefined;
  if (!o || o.type !== 'image' || o.locked) return;
  const asset = store.project.assets[o.asset];
  if (!asset) return;
  ed.finishEdit();
  if (o.rotation) { o.rotation = 0; commit(); emit('objects'); }

  const im = await loadAsset(store.project, o.asset);
  const fullCanvas = processImage(im, { ...o, crop: { l: 0, t: 0, r: 0, b: 0 } }, asset.data.length);

  // měřítko: world px na zdrojový px (podle současného výřezu)
  const c = o.crop;
  const srcW = asset.w * (1 - c.l - c.r), srcH = asset.h * (1 - c.t - c.b);
  const sx = o.w / srcW, sy = o.h / srcH;
  const fw = asset.w * sx, fh = asset.h * sy;
  // ořez ve zobrazených souřadnicích (po převrácení)
  const dl = o.flipX ? c.r : c.l, dt = o.flipY ? c.b : c.t;
  const full = { x: o.x - dl * fw, y: o.y - dt * fh, w: fw, h: fh };

  const node = ed.content.findOne('#' + id);
  node?.visible(false);
  select([]);
  ed.content.batchDraw();

  const s = ed.stage.scaleX();
  const group = new Konva.Group();
  // ztlumený celý obrázek + tmavý závoj
  group.add(new Konva.Image({ image: fullCanvas, ...xywh(full), opacity: 0.45, listening: false }));
  group.add(new Konva.Rect({ ...xywh(full), fill: 'rgba(15,23,42,0.35)', listening: false }));
  // ostrá část = výřez
  const sharp = new Konva.Group({ listening: false });
  sharp.add(new Konva.Image({ image: fullCanvas, ...xywh(full) }));
  group.add(sharp);
  const thirds = new Konva.Group({ listening: false });
  group.add(thirds);
  group.add(new Konva.Rect({ ...xywh(full), stroke: '#94a3b8', strokeWidth: 1 / s, dash: [4 / s, 4 / s], listening: false }));

  const rect = new Konva.Rect({ x: o.x, y: o.y, width: o.w, height: o.h, fill: 'rgba(0,0,0,0.001)', draggable: true, name: 'croprect' });
  group.add(rect);
  const tr = new Konva.Transformer({
    nodes: [rect], rotateEnabled: false, keepRatio: false, flipEnabled: false, ignoreStroke: true,
    anchorSize: 14, anchorCornerRadius: 2, anchorStroke: '#fff', anchorFill: '#2f7cf6', borderStroke: '#fff', borderStrokeWidth: 1.5,
    boundBoxFunc: (oldB, nb) => {
      // drž výřez uvnitř obrázku (v souřadnicích obrazovky)
      const st = ed.stage, k = st.scaleX();
      const L = full.x * k + st.x(), T = full.y * k + st.y(), R = L + full.w * k, B = T + full.h * k;
      if (nb.width < 8 || nb.height < 8) return oldB;
      if (nb.x < L - 0.5 || nb.y < T - 0.5 || nb.x + nb.width > R + 0.5 || nb.y + nb.height > B + 0.5) return oldB;
      return nb;
    },
  });
  group.add(tr);

  const clamp = () => {
    const w = Math.min(rect.width() * rect.scaleX(), full.w), h = Math.min(rect.height() * rect.scaleY(), full.h);
    rect.setAttrs({ width: w, height: h, scaleX: 1, scaleY: 1 });
    rect.x(Math.max(full.x, Math.min(full.x + full.w - w, rect.x())));
    rect.y(Math.max(full.y, Math.min(full.y + full.h - h, rect.y())));
  };
  const update = () => {
    const r = { x: rect.x(), y: rect.y(), w: rect.width() * rect.scaleX(), h: rect.height() * rect.scaleY() };
    sharp.clipFunc(ctx => { ctx.rect(r.x, r.y, r.w, r.h); });
    thirds.destroyChildren();
    const k = ed.stage.scaleX();
    for (let i = 1; i < 3; i++) {
      thirds.add(new Konva.Line({ points: [r.x + r.w * i / 3, r.y, r.x + r.w * i / 3, r.y + r.h], stroke: 'rgba(255,255,255,.7)', strokeWidth: 1 / k }));
      thirds.add(new Konva.Line({ points: [r.x, r.y + r.h * i / 3, r.x + r.w, r.y + r.h * i / 3], stroke: 'rgba(255,255,255,.7)', strokeWidth: 1 / k }));
    }
    const info = bar.querySelector('.cinfo');
    if (info) info.textContent = `${Math.round(asset.w * r.w / fw)} × ${Math.round(asset.h * r.h / fh)} px`;
    ed.ui.batchDraw();
  };
  rect.on('dragmove', () => { clamp(); update(); });
  rect.on('transform', () => {
    if (cur?.ratio) {
      // pevný poměr: dopočítej výšku z šířky
      const w = rect.width() * rect.scaleX();
      rect.scaleY((w / cur.ratio) / rect.height());
    }
    update();
  });
  rect.on('transformend', () => { clamp(); update(); });
  rect.on('dblclick dbltap', () => finishCrop(ed, true, true));

  // lišta s tlačítky
  const bar = document.createElement('div');
  bar.className = 'cropbar';
  bar.innerHTML = `
    <span class="ctitle">${T('Ořez')}</span>
    <select class="cratio" title="${T('Poměr stran')}">
      <option value="">${T('Volně')}</option>
      <option value="orig">${T('Původní')}</option>
      <option value="1">1 : 1</option>
      <option value="2">2 : 1</option>
      <option value="3">3 : 1</option>
      <option value="5">5 : 1</option>
    </select>
    <span class="cinfo"></span>
    <button class="cbtn" data-a="reset" title="${T('Celý obrázek')}">${T('Celý')}</button>
    <button class="cbtn" data-a="cancel">${T('Zrušit')}</button>
    <button class="cbtn" data-a="apply" title="Enter">${T('Oříznout')}</button>
    <button class="cbtn primary" data-a="applyfill" title="${T('⇧Enter / dvojklik')}">${T('Oříznout na výšku pásu')}</button>`;
  ed.stage.container().parentElement!.appendChild(bar);
  bar.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a;
    if (a === 'cancel') finishCrop(ed, false);
    if (a === 'apply') finishCrop(ed, true, false);
    if (a === 'applyfill') finishCrop(ed, true, true);
    if (a === 'reset') { rect.setAttrs({ ...xywh(full), scaleX: 1, scaleY: 1 }); applyRatio(); update(); }
  });
  const sel = bar.querySelector('.cratio') as HTMLSelectElement;
  const applyRatio = () => {
    if (!cur) return;
    const v = sel.value;
    cur.ratio = v === '' ? null : v === 'orig' ? fw / fh : +v;
    if (!cur.ratio) return;
    // vepiš poměr do současného výřezu, se středem na místě
    let w = rect.width() * rect.scaleX(), h = rect.height() * rect.scaleY();
    const cx = rect.x() + w / 2, cy = rect.y() + h / 2;
    if (w / h > cur.ratio) w = h * cur.ratio; else h = w / cur.ratio;
    if (w > full.w) { w = full.w; h = w / cur.ratio; }
    if (h > full.h) { h = full.h; w = h * cur.ratio; }
    rect.setAttrs({ width: w, height: h, scaleX: 1, scaleY: 1, x: cx - w / 2, y: cy - h / 2 });
    clamp();
    tr.keepRatio(true);
    tr.enabledAnchors(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
  };
  sel.addEventListener('change', () => {
    applyRatio();
    if (!cur?.ratio) { tr.keepRatio(false); tr.enabledAnchors(['top-left', 'top-center', 'top-right', 'middle-right', 'middle-left', 'bottom-left', 'bottom-center', 'bottom-right']); }
    update();
    sel.blur();
  });

  const keyHandler = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'SELECT') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finishCrop(ed, false); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); finishCrop(ed, true, e.shiftKey); }
    else if (e.key === 'Delete' || e.key === 'Backspace' || (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  document.addEventListener('keydown', keyHandler, true);

  ed.ui.add(group);
  cur = { id, group, rect, tr, bar, full, origX: o.x, ratio: null, keyHandler };
  update();
  // ukaž celý obrázek
  ed.revealRect(full);
}

/** Ukončí ořez. apply = zapsat výřez, fill = zvětšit na výšku pásu. */
export function finishCrop(ed: Editor, apply: boolean, fill = false) {
  const c = cur;
  if (!c) return;
  cur = null;
  document.removeEventListener('keydown', c.keyHandler, true);
  c.bar.remove();
  c.group.destroy();
  ed.ui.batchDraw();
  const o = job().objects.find(x => x.id === c.id) as ImageObj | undefined;
  if (o && apply) {
    const r = { x: c.rect.x(), y: c.rect.y(), w: c.rect.width() * c.rect.scaleX(), h: c.rect.height() * c.rect.scaleY() };
    const f = c.full;
    let l = (r.x - f.x) / f.w, t = (r.y - f.y) / f.h;
    let rr = 1 - l - r.w / f.w, b = 1 - t - r.h / f.h;
    const cl = (v: number) => Math.max(0, Math.min(0.99, v));
    l = cl(l); t = cl(t); rr = cl(rr); b = cl(b);
    if (o.flipX) [l, rr] = [rr, l];
    if (o.flipY) [t, b] = [b, t];
    o.crop = { l, t, r: rr, b };
    o.x = r.x; o.y = r.y; o.w = r.w; o.h = r.h;
    if (fill) {
      const k = STRIP_PX / r.h;
      o.w = r.w * k; o.h = STRIP_PX; o.y = 0; o.x = c.origX;
    }
    commit();
  }
  emit('objects');
  select([c.id]);
  if (o && apply && fill) ed.fitIfOverflow();
}

function xywh(r: { x: number; y: number; w: number; h: number }) {
  return { x: r.x, y: r.y, width: r.w, height: r.h };
}

/** Tiché zrušení (při překreslení plátna, změně úlohy apod.). */
export function abortCrop() {
  const c = cur;
  if (!c) return;
  cur = null;
  document.removeEventListener('keydown', c.keyHandler, true);
  c.bar.remove();
  c.group.destroy();
}
