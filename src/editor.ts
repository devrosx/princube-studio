import { tr } from './i18n';
// Editor plátna: tiskový pás, výběr, přesun s přichytáváním, transformace, zoom/posun, úprava textu
import Konva from 'konva';
import { Obj, STRIP_PX, PX_PER_MM, TextObj, previewCtx, mm2px, px2mm } from './model';
import { createNode } from './nodes';
import { abortCrop, startCrop } from './crop';
import { openHand } from './hand';
import { jobLengthPx, contentRight } from './render';
import { store, job, on, emit, commit, select, findObj } from './store';

Konva.dragButtons = [0];

export class Editor {
  stage: Konva.Stage;
  bg = new Konva.Layer({ listening: false });
  content = new Konva.Layer();
  ui = new Konva.Layer();
  tr: Konva.Transformer;
  guides = new Konva.Group({ listening: false });
  dim = new Konva.Group({ listening: false });
  lengthPx = 600;
  private editing: HTMLTextAreaElement | null = null;
  private pinch: { dist: number; center: { x: number; y: number }; scale: number; pos: { x: number; y: number } } | null = null;
  onViewChange?: () => void;

  constructor(private el: HTMLElement) {
    this.stage = new Konva.Stage({ container: el as HTMLDivElement, width: el.clientWidth || 800, height: el.clientHeight || 400, draggable: true });
    this.stage.add(this.bg, this.content, this.ui);
    this.tr = new Konva.Transformer({
      rotateAnchorOffset: 26,
      anchorSize: 11,
      anchorCornerRadius: 3,
      borderStroke: '#2f7cf6',
      anchorStroke: '#2f7cf6',
      keepRatio: true,
      rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315],
      rotationSnapTolerance: 6,
      ignoreStroke: true,
      flipEnabled: false,
    });
    this.ui.add(this.dim, this.guides, this.tr);

    new ResizeObserver(() => this.resize()).observe(el);
    this.bindStage();
    on(k => {
      if (k === 'project' || k === 'job') { this.render(); this.fit(); }
      else if (k === 'objects') this.render();
      else if (k === 'selection') this.syncSelection();
    });
    this.render();
    this.fit();
  }

  // ---------- kreslení ----------

  render() {
    this.finishEdit();
    abortCrop();
    const p = store.project;
    const j = job();
    const ctx = previewCtx(p);
    this.content.destroyChildren();
    for (const o of j.objects) {
      const n = createNode(o, p, ctx, () => this.content.batchDraw());
      n.draggable(!o.locked);
      this.bindNode(n);
      this.content.add(n);
    }
    this.lengthPx = jobLengthPx(j, p, ctx);
    this.drawStrip();
    this.syncSelection();
    this.content.batchDraw();
  }

  /** Pozadí, pás, pravítko a ztmavení oblasti mimo tisk. */
  drawStrip() {
    const L = this.lengthPx;
    const s = this.stage.scaleX();
    this.bg.destroyChildren();
    this.dim.destroyChildren();
    const fixed = !!job().lengthMm;
    this.bg.add(new Konva.Rect({ x: 0, y: 0, width: L, height: STRIP_PX, fill: '#ffffff', shadowColor: '#000', shadowBlur: 14 / s, shadowOpacity: 0.18 }));
    if (!job().objects.length) {
      const t = new Konva.Text({
        x: 0, y: STRIP_PX / 2 - 30 / s, width: L, text: tr('Přidej text, obrázek, QR nebo kód'),
        fontSize: Math.min(26 / s, STRIP_PX / 8), fill: '#9aa3af', fontFamily: 'Inter', align: 'center',
      });
      this.bg.add(t);
    }
    // pravítko v mm
    const pxPerMmScreen = PX_PER_MM * s;
    const minor = pxPerMmScreen >= 6 ? 1 : pxPerMmScreen >= 2.5 ? 2 : 5;
    const label = minor === 1 ? 5 : minor === 2 ? 10 : 20;
    const total = px2mm(Math.max(L, this.visibleWorldRight()));
    for (let mm = 0; mm <= total + 0.001; mm += minor) {
      const x = mm2px(mm);
      const major = Math.abs(mm % label) < 0.001;
      this.bg.add(new Konva.Line({ points: [x, -2 / s, x, -(major ? 12 : 6) / s], stroke: '#9aa3af', strokeWidth: 1 / s }));
      if (major) this.bg.add(new Konva.Text({ x: x + 2 / s, y: -26 / s, text: `${mm}`, fontSize: 11 / s, fill: '#6b7280', fontFamily: 'Inter' }));
    }
    // výška pásu vpravo
    this.bg.add(new Konva.Text({ x: -46 / s, y: STRIP_PX / 2 - 7 / s, text: '14,3', fontSize: 11 / s, fill: '#6b7280', fontFamily: 'Inter' }));
    // ztmavení mimo pás (co je tam, netiskne se)
    const big = 1e6;
    const dimFill = 'rgba(30,34,42,0.55)';
    this.dim.add(new Konva.Rect({ x: -big, y: -big, width: 2 * big, height: big, fill: dimFill }));
    this.dim.add(new Konva.Rect({ x: -big, y: STRIP_PX, width: 2 * big, height: big, fill: dimFill }));
    this.dim.add(new Konva.Rect({ x: -big, y: 0, width: big, height: STRIP_PX, fill: dimFill }));
    this.dim.add(new Konva.Rect({ x: L, y: 0, width: big, height: STRIP_PX, fill: dimFill }));
    this.dim.add(new Konva.Rect({ x: 0, y: 0, width: L, height: STRIP_PX, stroke: fixed ? '#2f7cf6' : '#94a3b8', strokeWidth: 1 / s, dash: fixed ? undefined : [6 / s, 4 / s] }));
    // středová vodítka (slabě)
    this.dim.add(new Konva.Line({ points: [0, STRIP_PX / 2, L, STRIP_PX / 2], stroke: 'rgba(47,124,246,0.18)', strokeWidth: 1 / s, dash: [4 / s, 4 / s] }));
    this.bg.batchDraw();
    this.ui.batchDraw();
  }

  private visibleWorldRight() {
    return (this.stage.width() - this.stage.x()) / this.stage.scaleX();
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const oldH = this.stage.height();
    this.stage.size({ width: w, height: h });
    const s = this.stage.scaleX();
    if (STRIP_PX * s > h - 40) { this.fit(); return; }
    // zachovat svislé vystředění pásu
    if (oldH !== h) this.stage.y((h - STRIP_PX * s) / 2 + 8);
    this.drawStrip();
    this.updateTextarea();
  }

  fit() {
    const w = this.stage.width(), h = this.stage.height();
    const L = Math.max(this.lengthPx, mm2px(20));
    const s = Math.max(0.03, Math.min((w - 90) / L, (h - 80) / STRIP_PX, 3));
    this.stage.scale({ x: s, y: s });
    this.stage.position({ x: Math.max(50, (w - this.lengthPx * s) / 2), y: (h - STRIP_PX * s) / 2 + 8 });
    this.drawStrip();
    this.updateTextarea();
    this.onViewChange?.();
  }

  zoomAt(factor: number, center?: { x: number; y: number }) {
    const old = this.stage.scaleX();
    const s = Math.max(0.02, Math.min(8, old * factor));
    const c = center ?? { x: this.stage.width() / 2, y: this.stage.height() / 2 };
    const world = { x: (c.x - this.stage.x()) / old, y: (c.y - this.stage.y()) / old };
    this.stage.scale({ x: s, y: s });
    this.stage.position({ x: c.x - world.x * s, y: c.y - world.y * s });
    this.drawStrip();
    this.updateTextarea();
    this.onViewChange?.();
  }

  zoomPercent() {
    return Math.round(this.stage.scaleX() * 100);
  }

  /** Když pás přesáhne viditelnou plochu, oddálí (nikdy nepřibližuje). */
  fitIfOverflow() {
    const s = this.stage.scaleX();
    const right = this.stage.x() + this.lengthPx * s;
    if (right > this.stage.width() - 20 || this.stage.x() < 0) {
      const ns = Math.min(s, (this.stage.width() - 90) / Math.max(this.lengthPx, 1));
      if (ns < s) { this.fit(); }
      else { this.stage.x(Math.max(50, (this.stage.width() - this.lengthPx * s) / 2)); this.drawStrip(); }
    }
  }

  // ---------- události ----------

  private bindStage() {
    const st = this.stage;
    st.on('wheel', e => {
      e.evt.preventDefault();
      const ev = e.evt as WheelEvent;
      if (ev.ctrlKey || ev.metaKey) {
        this.zoomAt(Math.exp(-ev.deltaY * 0.01), st.getPointerPosition() ?? undefined);
      } else {
        const dx = ev.shiftKey ? ev.deltaY : ev.deltaX;
        const dy = ev.shiftKey ? 0 : ev.deltaY;
        // svislé kolečko posouvá pás vodorovně (pás je dlouhý a nízký)
        st.position({ x: st.x() - dx - (Math.abs(dx) < 1 ? dy : 0), y: st.y() - (Math.abs(dx) >= 1 ? dy : 0) });
        this.drawStrip();
        this.updateTextarea();
      }
    });
    st.on('dragmove', e => { if (e.target === st) { this.drawStrip(); this.updateTextarea(); } });
    st.on('click tap', e => {
      if (e.target === st || e.target.getLayer() === this.bg) {
        if (store.selected.length) select([]);
      }
    });
    // pinch zoom na dotyku
    st.on('touchmove', e => {
      const t = (e.evt as TouchEvent).touches;
      if (t.length !== 2) return;
      e.evt.preventDefault();
      if (st.isDragging()) st.stopDrag();
      const rect = this.el.getBoundingClientRect();
      const p1 = { x: t[0].clientX - rect.left, y: t[0].clientY - rect.top };
      const p2 = { x: t[1].clientX - rect.left, y: t[1].clientY - rect.top };
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      if (!this.pinch) { this.pinch = { dist, center, scale: st.scaleX(), pos: st.position() }; return; }
      const s = Math.max(0.02, Math.min(8, this.pinch.scale * dist / this.pinch.dist));
      const world = { x: (this.pinch.center.x - this.pinch.pos.x) / this.pinch.scale, y: (this.pinch.center.y - this.pinch.pos.y) / this.pinch.scale };
      st.scale({ x: s, y: s });
      st.position({ x: center.x - world.x * s, y: center.y - world.y * s });
      this.drawStrip();
      this.onViewChange?.();
    });
    st.on('touchend', () => { this.pinch = null; });
  }

  private bindNode(n: Konva.Node) {
    n.on('mousedown touchstart', e => {
      const id = n.id();
      const shift = (e.evt as MouseEvent).shiftKey || (e.evt as MouseEvent).metaKey;
      if (shift) {
        e.cancelBubble = true;
        const sel = store.selected.includes(id) ? store.selected.filter(x => x !== id) : [...store.selected, id];
        select(sel);
      } else if (!store.selected.includes(id)) {
        select([id]);
      }
    });
    n.on('dragmove', () => this.snap(n));
    n.on('dragend', () => {
      this.guides.destroyChildren(); this.ui.batchDraw();
      for (const node of this.tr.nodes().length ? this.tr.nodes() : [n]) this.writeBack(node);
      commit();
      emit('objects');
    });
    n.on('transformend', () => {
      for (const node of this.tr.nodes()) this.writeBack(node, true);
      commit();
      emit('objects');
    });
    n.on('dblclick dbltap', () => {
      const o = findObj(n.id());
      if (o?.type === 'text') { if (o.hand) openHand(this, o.id); else this.editText(o.id); }
      else if (o?.type === 'image') startCrop(this, o.id);
    });
  }

  /** Přepíše polohu/velikost z Konva uzlu zpět do modelu. */
  private writeBack(n: Konva.Node, transformed = false) {
    const o = findObj(n.id());
    if (!o) return;
    o.x = n.x(); o.y = n.y(); o.rotation = n.rotation();
    if (!transformed) return;
    const sx = n.scaleX(), sy = n.scaleY();
    switch (o.type) {
      case 'text':
        o.size = Math.max(4, o.size * sy);
        o.stretch = Math.max(0.1, Math.min(5, sx / sy));
        if (o.width) o.width = o.width * sy;
        break;
      case 'qr': o.size = Math.max(10, o.size * Math.max(sx, sy)); break;
      default:
        o.w = Math.max(2, o.w * sx); o.h = Math.max(2, o.h * sy);
    }
  }

  private syncSelection() {
    const nodes = store.selected.map(id => this.content.findOne('#' + id)).filter(Boolean) as Konva.Node[];
    const objs = store.selected.map(findObj).filter(Boolean) as Obj[];
    const locked = objs.some(o => o.locked);
    this.tr.nodes(locked ? [] : nodes);
    const onlyQr = objs.length === 1 && objs[0].type === 'qr';
    this.tr.enabledAnchors(onlyQr ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
      : ['top-left', 'top-center', 'top-right', 'middle-right', 'middle-left', 'bottom-left', 'bottom-center', 'bottom-right']);
    // zámek: tenký rámeček bez úchytů
    this.ui.find('.lockmark').forEach(x => x.destroy());
    if (locked) for (const n of nodes) {
      const r = n.getClientRect({ relativeTo: this.content });
      this.ui.add(new Konva.Rect({ name: 'lockmark', ...r, stroke: '#f59e0b', strokeWidth: 1 / this.stage.scaleX(), dash: [4 / this.stage.scaleX(), 3 / this.stage.scaleX()], listening: false }));
    }
    this.ui.batchDraw();
  }

  // ---------- přichytávání ----------

  private snap(n: Konva.Node) {
    if (this.tr.nodes().length > 1) return;
    const s = this.stage.scaleX();
    const tol = 7 / s;
    const box = n.getClientRect({ relativeTo: this.content });
    const vx = [0, this.lengthPx / 2];
    if (job().lengthMm) vx.push(this.lengthPx);
    const hy = [0, STRIP_PX / 2, STRIP_PX];
    for (const other of this.content.getChildren()) {
      if (other === n || !other.visible()) continue;
      const r = other.getClientRect({ relativeTo: this.content });
      vx.push(r.x, r.x + r.width / 2, r.x + r.width);
      hy.push(r.y, r.y + r.height / 2, r.y + r.height);
    }
    const edgesX = [box.x, box.x + box.width / 2, box.x + box.width];
    const edgesY = [box.y, box.y + box.height / 2, box.y + box.height];
    let bx: { d: number; to: number; at: number } | null = null;
    let by: { d: number; to: number; at: number } | null = null;
    for (const g of vx) edgesX.forEach(e => { const d = Math.abs(g - e); if (d < tol && (!bx || d < bx.d)) bx = { d, to: g - e, at: g }; });
    for (const g of hy) edgesY.forEach(e => { const d = Math.abs(g - e); if (d < tol && (!by || d < by.d)) by = { d, to: g - e, at: g }; });
    this.guides.destroyChildren();
    if (bx) { n.x(n.x() + (bx as any).to); this.guides.add(new Konva.Line({ points: [(bx as any).at, -1e4, (bx as any).at, 1e4], stroke: '#f43f5e', strokeWidth: 1 / s, dash: [4 / s, 3 / s] })); }
    if (by) { n.y(n.y() + (by as any).to); this.guides.add(new Konva.Line({ points: [-1e5, (by as any).at, 1e5, (by as any).at], stroke: '#f43f5e', strokeWidth: 1 / s, dash: [4 / s, 3 / s] })); }
    this.ui.batchDraw();
  }

  // ---------- úprava textu na plátně ----------

  editText(id: string) {
    const o = findObj(id) as TextObj | undefined;
    const n = this.content.findOne('#' + id) as Konva.Text | undefined;
    if (!o || !n || o.locked) return;
    this.finishEdit();
    select([id]);
    const ta = document.createElement('textarea');
    ta.className = 'canvas-textedit';
    ta.value = o.text;
    ta.spellcheck = false;
    this.el.appendChild(ta);
    this.editing = ta;
    (ta as any)._objId = id;
    n.opacity(0.15);
    this.tr.nodes([]);
    this.content.batchDraw();
    this.updateTextarea();
    ta.focus();
    ta.select();
    ta.addEventListener('input', () => {
      o.text = ta.value;
      n.text(ta.value);
      this.updateTextarea();
      this.content.batchDraw();
    });
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); this.finishEdit(); }
    });
    ta.addEventListener('blur', () => this.finishEdit());
  }

  /** Probíhá úprava textu přímo na plátně? */
  get editingId(): string | null {
    return this.editing ? (this.editing as any)._objId : null;
  }

  private updateTextarea() {
    const ta = this.editing;
    if (!ta) return;
    const o = findObj((ta as any)._objId) as TextObj | undefined;
    const n = this.content.findOne('#' + (ta as any)._objId) as Konva.Text | undefined;
    if (!o || !n) return;
    const s = this.stage.scaleX();
    const abs = n.getAbsolutePosition();
    ta.style.left = `${abs.x}px`;
    ta.style.top = `${abs.y}px`;
    ta.style.fontSize = `${o.size * s}px`;
    ta.style.fontFamily = `"${o.font}"`;
    ta.style.fontWeight = o.bold ? '700' : '400';
    ta.style.fontStyle = o.italic ? 'italic' : 'normal';
    ta.style.lineHeight = String(o.lineHeight);
    ta.style.letterSpacing = `${o.letterSpacing * s}px`;
    ta.style.color = o.fill;
    ta.style.textAlign = o.align;
    ta.style.transform = `rotate(${o.rotation}deg) scaleX(${o.stretch})`;
    ta.style.width = `${Math.max(n.width() * s + 30, 80)}px`;
    ta.style.height = `${n.height() * s + 8}px`;
  }

  finishEdit() {
    const ta = this.editing;
    if (!ta) return;
    this.editing = null;
    ta.remove();
    commit();
    emit('objects');
  }

  isEditing() { return !!this.editing; }

  /** Kam umístit nový objekt: za konec obsahu (pás roste doprava). */
  nextX(): number {
    const p = store.project;
    const r = contentRight(job(), p, previewCtx(p));
    return r > 0 ? r + mm2px(1) : mm2px(0.6);
  }

  /** Převod souřadnic obrazovky (relativně ke kontejneru) na svět. */
  toWorld(pt: { x: number; y: number }) {
    const s = this.stage.scaleX();
    return { x: (pt.x - this.stage.x()) / s, y: (pt.y - this.stage.y()) / s };
  }

  /** Aktuální rozměry objektu na plátně (s rotací) – pro inspektor. */
  objBox(id: string) {
    const n = this.content.findOne('#' + id);
    return n ? n.getClientRect({ relativeTo: this.content }) : null;
  }

  /** Přizpůsobí pohled, aby byl celý obdélník (world) vidět – nahoře nechá místo na lištu. */
  revealRect(r: { x: number; y: number; w: number; h: number }) {
    const W = this.stage.width(), H = this.stage.height();
    const top = 64, pad = 30;
    const s = Math.max(0.02, Math.min(3, (W - 2 * pad) / r.w, (H - top - pad) / r.h));
    this.stage.scale({ x: s, y: s });
    this.stage.position({ x: (W - r.w * s) / 2 - r.x * s, y: top + (H - top - pad - r.h * s) / 2 - r.y * s });
    this.drawStrip();
    this.onViewChange?.();
  }

  /** Posune pohled tak, aby byl objekt vidět. */
  reveal(id: string) {
    const b = this.objBox(id);
    if (!b) return;
    const s = this.stage.scaleX();
    const sx = b.x * s + this.stage.x();
    if (sx < 20 || sx + b.width * s > this.stage.width() - 20) {
      this.stage.x(this.stage.width() / 2 - (b.x + b.width / 2) * s);
      this.drawStrip();
    }
  }
}
