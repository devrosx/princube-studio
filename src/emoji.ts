import { tr, lang } from './i18n';
// Režim „Emoji": paleta emoji pro tisk.
//  • Apple / systémové – vykreslí se systémovým písmem (Apple Color Emoji na Macu a iPhonu) a uloží jako obrázek
//  • Twemoji – přibalené vektory (ostré v každé velikosti, stejné všude)
import { ImageObj, STRIP_PX, uid } from './model';
import { store } from './store';
import { add } from './actions';
import { h, modal, toast } from './ui';
import type { Editor } from './editor';

interface Group { id: number; name: string; nameEn?: string; icon: string; file: string; count: number }
type SRow = [number, number, string, string, string, string?]; // [skupina, pořadí, název, klíčová slova, znak, anglický název]
interface Entry { g: number; i: number; n: string; k: string; e: string }

const BASE = './emoji/';
const RECENT = 'princube-emoji-recent2';
const OPTS = 'princube-emoji-opts';
const IS_APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
const SYS_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';

let index: Group[] | null = null;
let rows: Entry[] | null = null;
const svgs = new Map<number, { s: string }[]>();

async function getIndex() {
  if (!index) index = ((await (await fetch(BASE + 'index.json')).json()) as Group[]).map(g => (lang === 'en' && g.nameEn ? { ...g, name: g.nameEn } : g));
  return index!;
}
async function getRows() {
  if (!rows) rows = ((await (await fetch(BASE + 'search.json')).json()) as SRow[]).map(([g, i, n, k, e, ne]) => ({ g, i, n: lang === 'en' && ne ? ne : n, k, e }));
  return rows!;
}
async function getSvgs(g: Group) {
  if (!svgs.has(g.id)) svgs.set(g.id, await (await fetch(BASE + g.file)).json());
  return svgs.get(g.id)!;
}
const svgUrl = (s: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function recent(): Entry[] { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
function pushRecent(en: Entry) {
  localStorage.setItem(RECENT, JSON.stringify([en, ...recent().filter(x => x.e !== en.e)].slice(0, 32)));
}

type Style = 'system' | 'twemoji';
interface Opts { size: number; mono: boolean; color: string; style: Style }
function loadOpts(): Opts {
  const d: Opts = { size: 100, mono: false, color: '#000000', style: IS_APPLE ? 'system' : 'twemoji' };
  try { return { ...d, ...JSON.parse(localStorage.getItem(OPTS) || '{}') }; } catch { return d; }
}

/** Vykreslí emoji systémovým písmem a ořízne na obsah → PNG. */
function rasterSystem(e: string): { data: string; w: number; h: number } | null {
  const S = 512, C = 760;
  const c = document.createElement('canvas');
  c.width = C; c.height = C;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.font = `${S}px ${SYS_FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(e, C / 2, C / 2);
  const d = g.getImageData(0, 0, C, C).data;
  let x0 = C, y0 = C, x1 = -1, y1 = -1;
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) if (d[(y * C + x) * 4 + 3] > 8) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(C - 1, x1 + pad); y1 = Math.min(C - 1, y1 + pad);
  const w = x1 - x0 + 1, hh = y1 - y0 + 1;
  const o = document.createElement('canvas');
  o.width = w; o.height = hh;
  o.getContext('2d')!.drawImage(c, x0, y0, w, hh, 0, 0, w, hh);
  return { data: o.toDataURL('image/png'), w, h: hh };
}

async function insertEmoji(ed: Editor, en: Entry, o: Opts, idx: Group[]) {
  let asset: { data: string; w: number; h: number } | null = null;
  if (o.style === 'system') asset = rasterSystem(en.e);
  else {
    const g = idx.find(x => x.id === en.g);
    const s = g ? (await getSvgs(g))[en.i]?.s : null;
    if (s) asset = { data: svgUrl(s.replace('<svg ', '<svg width="800" height="800" ')), w: 800, h: 800 };
  }
  if (!asset) { toast(tr('Toto emoji se nepodařilo vykreslit'), 'err'); return; }
  const id = uid('a');
  store.project.assets[id] = asset;
  const hgt = STRIP_PX * o.size / 100;
  const w = hgt * asset.w / asset.h;
  const obj: ImageObj = {
    id: uid('o'), type: 'image', asset: id, x: ed.nextX(), y: (STRIP_PX - hgt) / 2, rotation: 0, w, h: hgt,
    flipX: false, flipY: false, brightness: 0, contrast: 0, saturation: 0,
    removeBg: false, bgColor: '#ffffff', bgTol: 12, mono: o.mono, monoShade: true, monoColor: o.color, monoThreshold: 200, invert: false,
    crop: { l: 0, t: 0, r: 0, b: 0 },
  };
  add(obj);
  pushRecent(en);
}

export async function openEmoji(ed: Editor) {
  const o = loadOpts();
  const saveOpts = () => localStorage.setItem(OPTS, JSON.stringify(o));
  let idx: Group[], all: Entry[];
  try { [idx, all] = await Promise.all([getIndex(), getRows()]); } catch { toast(tr('Sadu emoji se nepodařilo načíst'), 'err'); return; }

  const search = h('input', { type: 'search', class: 'emo-search', placeholder: tr('Hledat česky… (srdce, pes, dort, slunce)') }) as HTMLInputElement;
  const tabs = h('div', { class: 'emo-tabs' });
  const grid = h('div', { class: 'emo-grid' });
  const title = h('div', { class: 'emo-title' });
  const status = h('span', { class: 'emo-status' });
  let inserted = 0;
  let cur: number | 'recent' = recent().length ? 'recent' : idx[0].id;
  let shown: { items: Entry[]; label: string } = { items: [], label: '' };

  const cell = (en: Entry, svg?: string) => {
    const b = h('button', { class: 'emo', title: en.n },
      o.style === 'system' ? h('span', { class: 'emo-ch' }, en.e) : h('img', { src: svg ? svgUrl(svg) : '', alt: en.e, loading: 'lazy', draggable: 'false' }));
    b.addEventListener('click', async () => {
      b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 300);
      await insertEmoji(ed, en, o, idx);
      inserted++;
      status.textContent = tr('Vloženo: {0} · {1}', inserted, en.n);
    });
    return b;
  };
  const show = async (items: Entry[], label: string) => {
    shown = { items, label };
    title.textContent = label;
    grid.innerHTML = '';
    grid.scrollTop = 0;
    if (!items.length) { grid.append(h('div', { class: 'hint' }, tr('Nic nenalezeno.'))); return; }
    if (o.style === 'twemoji') {
      title.textContent = label + ' …';
      await Promise.all([...new Set(items.map(x => x.g))].map(g => getSvgs(idx.find(z => z.id === g)!)));
      if (shown.items !== items) return;
      title.textContent = label;
    }
    const frag = document.createDocumentFragment();
    for (const en of items) frag.append(cell(en, o.style === 'twemoji' ? svgs.get(en.g)?.[en.i]?.s : undefined));
    grid.append(frag);
  };
  const drawTabs = () => {
    tabs.innerHTML = '';
    const mk = (id: number | 'recent', icon: string, name: string) => tabs.append(h('button', {
      class: 'emo-tab' + (cur === id && !search.value ? ' on' : ''), title: name,
      onclick: () => { cur = id; search.value = ''; drawTabs(); openTab(); },
    }, icon));
    mk('recent', '🕘', tr('Nedávné'));
    for (const g of idx) mk(g.id, g.icon, g.name);
  };
  const openTab = () => {
    if (cur === 'recent') return show(recent(), tr('Nedávné'));
    const g = idx.find(x => x.id === cur)!;
    return show(all.filter(x => x.g === g.id), g.name);
  };
  let st = 0;
  const doSearch = () => {
    const q = strip(search.value.trim());
    drawTabs();
    if (!q) return openTab();
    const words = q.split(/\s+/);
    const score = (en: Entry) => {
      const kw = en.k.split(/\s+/), name = strip(en.n).split(/\s+/);
      let sc = 0;
      for (const w of words) {
        if (name.includes(w)) sc += 4;
        else if (kw.includes(w)) sc += 3;
        else if (kw.some(x => x.startsWith(w))) sc += 2;
        else if (en.k.includes(w)) sc += 0.5;
        else return -1;
      }
      return sc;
    };
    const hits = all.map((en, i) => ({ en, sc: score(en), i })).filter(r => r.sc >= 0).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, 300);
    return show(hits.map(r => r.en), tr('Výsledky: „{0}"', search.value.trim()));
  };
  search.addEventListener('input', () => { clearTimeout(st); st = window.setTimeout(doSearch, 150); });

  // volby
  const seg = (opts: [string, string][], get: () => string, set: (v: string) => void) => {
    const box = h('div', { class: 'seg' });
    const draw = () => {
      box.innerHTML = '';
      for (const [v, t] of opts) box.append(h('button', { class: get() === v ? 'on' : '', onclick: () => { set(v); saveOpts(); draw(); } }, t));
    };
    draw();
    return box;
  };
  const colorIn = h('input', { type: 'color', value: o.color, title: tr('Barva') }) as HTMLInputElement;
  colorIn.style.display = o.mono ? '' : 'none';
  colorIn.addEventListener('input', () => { o.color = colorIn.value; saveOpts(); });
  const styleSeg = seg([['system', IS_APPLE ? 'Apple' : tr('Systémové')], ['twemoji', 'Twemoji']], () => o.style, v => {
    o.style = v as Style;
    grid.classList.toggle('sys', o.style === 'system');
    if (search.value.trim()) doSearch(); else openTab();
  });
  const sizeSeg = seg([['100', tr('Celý pás')], ['75', '¾'], ['50', '½']], () => String(o.size), v => (o.size = +v));
  const colorSeg = seg([['0', tr('Barevně')], ['1', tr('Jednobarevně')]], () => (o.mono ? '1' : '0'), v => {
    o.mono = v === '1'; colorIn.style.display = o.mono ? '' : 'none'; grid.classList.toggle('mono', o.mono);
  });
  grid.classList.toggle('mono', o.mono);
  grid.classList.toggle('sys', o.style === 'system');

  const body = h('div', { class: 'emo-wrap' },
    search, tabs, title, grid,
    h('div', { class: 'emo-foot' },
      h('div', { class: 'emo-opt' }, h('label', {}, tr('Vzhled')), styleSeg),
      h('div', { class: 'emo-opt' }, h('label', {}, tr('Velikost')), sizeSeg),
      h('div', { class: 'emo-opt' }, h('label', {}, tr('Tisk')), colorSeg, colorIn),
      status,
      h('button', { class: 'primary', onclick: () => close() }, tr('Hotovo')),
    ),
    h('div', { class: 'emo-credit' }, tr('Twemoji: CC-BY 4.0 · Apple emoji se berou ze systému zařízení')),
  );
  const close = modal('Emoji', body, { wide: true });
  drawTabs();
  await openTab();
  if (!('ontouchstart' in window)) search.focus();
}
