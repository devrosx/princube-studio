import { tr, num } from './i18n';
// Režim „Psaní": souvislý delší text psacím písmem (Školáček), modrý inkoust,
// výška písma automaticky na celý pás, volitelně rozdělení do více řádků.
import Konva from 'konva';
import { FONTS, HandOpts, STRIP_PX, TextObj, defaultText, px2mm, uid } from './model';
import { store, job, commit, emit, select } from './store';
import { h, modal, toast } from './ui';
import type { Editor } from './editor';

export const HAND_FONT = 'Školáček';
export const INKS: [string, string][] = [
  ['#1f4fc6', tr('Modrý inkoust')], ['#16307a', tr('Tmavě modrý')], ['#000000', tr('Černý')],
  ['#6b21a8', tr('Fialový')], ['#047857', tr('Zelený')], ['#b91c1c', tr('Červený')],
];
const DEF: HandOpts = { src: '', lines: 1, fill: 94, spacing: 0 };
const LS = 'princube-hand-last';

interface Look { font: string; color: string; opts: HandOpts }

function lastLook(): Look {
  try { const l = JSON.parse(localStorage.getItem(LS) || ''); if (l?.font) return { ...l, opts: { ...DEF, ...l.opts, src: '' } }; } catch { /* */ }
  return { font: HAND_FONT, color: INKS[0][0], opts: { ...DEF } };
}

// ---------- měření ----------

let mStage: Konva.Stage | null = null;
/** Svislý rozsah inkoustu jednoho řádku (relativně k y uzlu), při velikosti S0. */
function inkExtent(font: string, sample: string, lineHeight: number, S0 = 200): { top: number; bottom: number } {
  if (!mStage) mStage = new Konva.Stage({ container: document.createElement('div'), width: 10, height: 10 });
  const layer = new Konva.Layer();
  mStage.add(layer);
  const t = new Konva.Text({ text: sample || 'Ápjý', fontFamily: `"${font}"`, fontSize: S0, lineHeight, x: S0, y: S0, fill: '#000' });
  layer.add(t);
  const W = Math.ceil(t.width() + 2 * S0), H = Math.ceil(t.height() + 2 * S0);
  mStage.size({ width: W, height: H });
  const c = layer.toCanvas({ x: 0, y: 0, width: W, height: H, pixelRatio: 1 }) as HTMLCanvasElement;
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  let top = -1, bottom = -1;
  for (let y = 0; y < H && top < 0; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 20) { top = y; break; }
  for (let y = H - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 20) { bottom = y + 1; break; }
  layer.destroy();
  if (top < 0) return { top: 0, bottom: S0 * lineHeight };
  return { top: top - S0, bottom: bottom - S0 };
}

let mctx: CanvasRenderingContext2D | null = null;
function textWidth(font: string, size: number, spacingPx: number, s: string) {
  if (!mctx) mctx = document.createElement('canvas').getContext('2d')!;
  mctx.font = `${size}px "${font}"`;
  return mctx.measureText(s).width + spacingPx * [...s].length;
}

/** Rozdělí text do n řádků co nejvyrovnaněji (podle šířky). */
export function balanceLines(text: string, n: number, font: string, spacing: number): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  if (n <= 1 || words.length <= 1) return words.join(' ');
  const S = 100, sp = spacing / 100 * S;
  const total = textWidth(font, S, sp, words.join(' '));
  // dynamické programování: minimalizuj součet čtverců odchylek od cílové šířky
  const target = total / n;
  const W = words.length;
  const width = (i: number, j: number) => textWidth(font, S, sp, words.slice(i, j).join(' '));
  const INF = 1e18;
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array(W + 1).fill(INF));
  const from: number[][] = Array.from({ length: n + 1 }, () => new Array(W + 1).fill(0));
  cost[0][0] = 0;
  for (let k = 1; k <= n; k++)
    for (let j = 1; j <= W; j++)
      for (let i = k - 1; i < j; i++) {
        if (cost[k - 1][i] >= INF) continue;
        const w = width(i, j);
        const c = cost[k - 1][i] + (w - target) ** 2 + (w > target ? (w - target) ** 2 : 0);
        if (c < cost[k][j]) { cost[k][j] = c; from[k][j] = i; }
      }
  const lines: string[] = [];
  let j = W, k = Math.min(n, W);
  if (cost[k][j] >= INF) return words.join(' ');
  while (k > 0) { const i = from[k][j]; lines.unshift(words.slice(i, j).join(' ')); j = i; k--; }
  return lines.join('\n');
}

/** Spočítá text, velikost, řádkování a y tak, aby inkoust vyplnil `fill` % výšky pásu. */
export function layoutHand(font: string, o: HandOpts) {
  const lines = Math.max(1, Math.min(4, o.lines));
  const text = balanceLines(o.src, lines, font, o.spacing);
  const sample = [...new Set([...text.replace(/\s/g, '')])].join('') || 'Ápjý';
  const S0 = 200;
  const one = inkExtent(font, sample, 1, S0);
  const inkR = (one.bottom - one.top) / S0;            // výška inkoustu řádku / velikost
  const lineHeight = lines > 1 ? Math.max(0.6, inkR * 1.06) : 1;
  const e = lines > 1 ? inkExtent(font, sample, lineHeight, S0) : one;
  const H = STRIP_PX * Math.max(0.3, Math.min(1, o.fill / 100));
  const size = H / ((lines - 1) * lineHeight + (e.bottom - e.top) / S0);
  const y = (STRIP_PX - H) / 2 - e.top / S0 * size;
  const letterSpacing = o.spacing / 100 * size;
  const width = Math.max(...text.split('\n').map(l => textWidth(font, size, letterSpacing, l)));
  return { text, size, lineHeight, y, letterSpacing, width };
}

export function applyHand(t: TextObj, font: string, color: string, o: HandOpts) {
  const L = layoutHand(font, o);
  Object.assign(t, {
    text: L.text, font, fill: color, size: L.size, lineHeight: L.lineHeight, y: L.y, letterSpacing: L.letterSpacing,
    bold: false, italic: false, underline: false, stroke: '', strokeWidth: 0, stretch: 1, width: null, rotation: 0,
    align: 'left', hand: { ...o },
  });
  return L;
}

// ---------- okno Psaní ----------

export async function openHand(ed: Editor, editId?: string) {
  const existing = editId ? job().objects.find(x => x.id === editId) as TextObj | undefined : undefined;
  const look: Look = existing?.hand
    ? { font: existing.font, color: existing.fill, opts: { ...existing.hand } }
    : lastLook();
  await document.fonts.load(`40px "${look.font}"`).catch(() => null);

  const ta = h('textarea', { class: 'hand-ta', rows: 6, placeholder: tr('Sem napiš text… (může být i dlouhý, vytiskne se jako souvislý psaný řádek)') }) as HTMLTextAreaElement;
  ta.value = look.opts.src;
  const info = h('div', { class: 'hand-info' });
  const prev = h('canvas', { class: 'hand-prev' }) as HTMLCanvasElement;

  const fontSel = h('select', {}, ...FONTS.map(f => h('option', { value: f }, f))) as HTMLSelectElement;
  fontSel.value = look.font;
  const inkBox = h('div', { class: 'hand-inks' });
  const colorIn = h('input', { type: 'color', value: look.color, title: tr('Vlastní barva') }) as HTMLInputElement;
  const drawInks = () => {
    inkBox.innerHTML = '';
    for (const [c, name] of INKS) inkBox.append(h('button', {
      class: 'ink' + (c.toLowerCase() === look.color.toLowerCase() ? ' on' : ''), title: name, style: `background:${c}`,
      onclick: () => { look.color = c; colorIn.value = c; drawInks(); upd(); },
    }));
    inkBox.append(colorIn);
  };
  colorIn.addEventListener('input', () => { look.color = colorIn.value; drawInks(); upd(); });
  const linesBox = h('div', { class: 'seg' });
  const drawLines = () => {
    linesBox.innerHTML = '';
    for (const n of [1, 2, 3]) linesBox.append(h('button', {
      class: look.opts.lines === n ? 'on' : '', onclick: () => { look.opts.lines = n; drawLines(); upd(); },
    }, n === 1 ? tr('1 řádek') : tr('{0} řádky', n)));
  };
  const slider = (min: number, max: number, get: () => number, set: (v: number) => void, unit: string) => {
    const r = h('input', { type: 'range', min, max, step: 1, value: get() }) as HTMLInputElement;
    const v = h('span', { class: 'hand-v' }, `${get()} ${unit}`);
    r.addEventListener('input', () => { set(+r.value); v.textContent = `${r.value} ${unit}`; upd(); });
    return h('div', { class: 'hand-sl' }, r, v);
  };
  const row = (label: string, el: Node) => h('div', { class: 'hand-row' }, h('label', {}, label), el);
  const newJob = h('input', { type: 'checkbox' }) as HTMLInputElement;
  newJob.checked = !existing && job().objects.length > 0;

  let timer = 0;
  const upd = () => {
    ta.style.fontFamily = `"${look.font}"`; ta.style.color = look.color;
    clearTimeout(timer);
    timer = window.setTimeout(render, 120);
  };
  const render = () => {
    look.opts.src = ta.value;
    if (!ta.value.trim()) { info.textContent = tr('Napiš text.'); prev.width = 0; return; }
    const L = layoutHand(look.font, look.opts);
    info.innerHTML = tr('Délka tisku <b>{0} cm</b> · výška písma {1} mm', num(px2mm(L.width) / 10), num(px2mm(L.size)));
    // náhled pásu
    const box = prev.parentElement!.clientWidth || 600;
    const k = Math.min(box / (L.width + 40), 90 / STRIP_PX);
    prev.width = Math.ceil((L.width + 40) * k); prev.height = Math.ceil(STRIP_PX * k);
    const g = prev.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, prev.width, prev.height);
    const st = new Konva.Stage({ container: document.createElement('div'), width: prev.width, height: prev.height });
    const ly = new Konva.Layer(); st.add(ly);
    ly.add(new Konva.Text({ x: 20 * k, y: L.y * k, text: L.text, fontFamily: `"${look.font}"`, fontSize: L.size * k, lineHeight: L.lineHeight, letterSpacing: L.letterSpacing * k, fill: look.color }));
    g.drawImage(ly.toCanvas({ pixelRatio: 1 }) as HTMLCanvasElement, 0, 0);
    st.destroy();
  };
  fontSel.addEventListener('change', async () => { look.font = fontSel.value; await document.fonts.load(`40px "${look.font}"`).catch(() => null); upd(); });
  ta.addEventListener('input', upd);

  const commitHand = () => {
    look.opts.src = ta.value;
    if (!ta.value.trim()) { toast(tr('Napiš nějaký text'), 'err'); return; }
    localStorage.setItem(LS, JSON.stringify({ font: look.font, color: look.color, opts: { ...look.opts, src: '' } }));
    if (existing) {
      applyHand(existing, look.font, look.color, look.opts);
      commit(); emit('objects'); select([existing.id]);
    } else {
      if (newJob.checked) {
        const j = { id: uid('j'), name: tr('Psaní'), lengthMm: null, objects: [] as any[] };
        store.project.jobs.push(j);
        store.jobId = j.id;
        emit('job');
      }
      const t: TextObj = { id: uid('o'), x: ed.nextX(), y: 0, ...defaultText('') };
      applyHand(t, look.font, look.color, look.opts);
      job().objects.push(t);
      commit(); emit('objects'); select([t.id]);
      ed.fitIfOverflow(); ed.reveal(t.id);
    }
    close();
  };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commitHand(); } });

  drawInks(); drawLines();
  const body = h('div', { class: 'hand' },
    ta,
    h('div', { class: 'hand-prevwrap' }, prev),
    info,
    h('div', { class: 'hand-grid' },
      row(tr('Barva'), inkBox),
      row(tr('Řádky'), linesBox),
      row(tr('Písmo'), fontSel),
      row(tr('Výška písma'), slider(50, 100, () => look.opts.fill, v => (look.opts.fill = v), '%')),
      row(tr('Prostrkání'), slider(-5, 40, () => look.opts.spacing, v => (look.opts.spacing = v), '%')),
      existing ? null : row('', h('label', { class: 'chk' }, newJob, tr(' Vložit jako novou úlohu'))),
    ),
    h('div', { class: 'modal-actions' },
      h('button', { onclick: () => close() }, tr('Zrušit')),
      h('button', { class: 'primary', onclick: commitHand, title: '⌘Enter' }, existing ? tr('Uložit') : tr('Vložit na pás')),
    ),
  );
  const close = modal(existing ? tr('Upravit psaní') : tr('Psaní'), body, { wide: true });
  upd();
  setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); render(); }, 50);
}
