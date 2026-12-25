import { tr } from './i18n';
// Datový model projektu. Jednotky: 1 = 1 tiskový pixel, výška pásu = 684 px = 14,2875 mm.

export const STRIP_PX = 684;
export const STRIP_MM = 14.2875;
export const PX_PER_MM = STRIP_PX / STRIP_MM; // ≈ 47,87
export const mm2px = (mm: number) => mm * PX_PER_MM;
export const px2mm = (px: number) => px / PX_PER_MM;

export type ObjType = 'text' | 'image' | 'qr' | 'barcode' | 'rect' | 'ellipse';

export interface BaseObj {
  id: string;
  type: ObjType;
  x: number;
  y: number;
  rotation: number;
  locked?: boolean;
  hidden?: boolean;
  opacity?: number;
}

export interface TextObj extends BaseObj {
  type: 'text';
  text: string;
  font: string;
  size: number;          // velikost písma v px
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fill: string;
  stroke: string;
  strokeWidth: number;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  stretch: number;       // vodorovné roztažení (scaleX)
  width: number | null;  // šířka zalamování, null = bez zalamování
  hand?: HandOpts;       // vytvořeno v režimu Psaní (dvojklik otevře znovu okno Psaní)
}

export interface HandOpts {
  src: string;           // původní text, jak ho uživatel napsal
  lines: number;         // počet řádků (text se rozdělí automaticky)
  fill: number;          // výška písma v % výšky pásu
  spacing: number;       // prostrkání v % velikosti
}

export interface ImageObj extends BaseObj {
  type: 'image';
  asset: string;
  w: number;
  h: number;
  flipX: boolean;
  flipY: boolean;
  brightness: number;    // -100..100
  contrast: number;      // -100..100
  saturation: number;    // -100..100
  removeBg: boolean;
  bgColor: string;       // barva pozadí k odstranění (#rrggbb)
  bgTol: number;         // 0..100
  mono: boolean;         // převést na jednu barvu
  monoColor: string;
  monoThreshold: number; // 0..255
  monoShade?: boolean;   // 1 barva v odstínech (tmavé = plná barva, světlé = jemný tón) místo prahu
  invert: boolean;
  crop: { l: number; t: number; r: number; b: number }; // ořez v podílech 0..1
}

export interface QrObj extends BaseObj {
  type: 'qr';
  text: string;
  size: number;
  ecc: 'L' | 'M' | 'Q' | 'H';
  margin: number;        // tichá zóna v modulech
  fill: string;
  bg: boolean;
}

export type BarcodeFormat = 'CODE128' | 'EAN13' | 'EAN8' | 'CODE39' | 'UPC' | 'ITF14';

export interface BarcodeObj extends BaseObj {
  type: 'barcode';
  value: string;
  format: BarcodeFormat;
  w: number;
  h: number;
  showText: boolean;
  fill: string;
  bg: boolean;
}

export interface ShapeObj extends BaseObj {
  type: 'rect' | 'ellipse';
  w: number;
  h: number;
  fill: string;          // '' = bez výplně
  stroke: string;        // '' = bez obrysu
  strokeWidth: number;
  radius: number;
}

export type Obj = TextObj | ImageObj | QrObj | BarcodeObj | ShapeObj;

export interface Job {
  id: string;
  name: string;
  lengthMm: number | null; // null = automaticky podle obsahu
  objects: Obj[];
}

export interface Asset { data: string; w: number; h: number }

export interface Project {
  version: 1;
  id: string;
  name: string;
  jobs: Job[];
  assets: Record<string, Asset>;
  series: { on: boolean; start: number; step: number; count: number; pad: number };
  print: { density: number; brightness: number; saturation: number; combine: boolean };
  updated: number;
}

export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function newJob(name = tr('Úloha 1')): Job {
  return { id: uid('j'), name, lengthMm: null, objects: [] };
}

export function newProject(name = tr('Nový projekt')): Project {
  return {
    version: 1, id: uid('p'), name, jobs: [newJob()], assets: {},
    series: { on: false, start: 1, step: 1, count: 10, pad: 0 },
    print: { density: 100, brightness: 100, saturation: 100, combine: false },
    updated: Date.now(),
  };
}

export const COLORS = ['#000000', '#00a0e9', '#e4007f', '#ffe100', '#e60012', '#009944', '#1d2088', '#8f5a2b', '#888888', '#ffffff'];

export const FONTS = [
  'Inter', 'Roboto Condensed', 'Montserrat', 'Bebas Neue', 'Oswald', 'Roboto Slab',
  'Courier Prime', 'Caveat', 'Pacifico', 'Školáček', 'Arial', 'Georgia', 'Times New Roman',
];

export function defaultText(text = 'Text'): Omit<TextObj, 'id' | 'x' | 'y'> {
  return {
    type: 'text', rotation: 0, text, font: 'Inter', size: Math.round(STRIP_PX * 0.55), bold: true, italic: false,
    underline: false, fill: '#000000', stroke: '', strokeWidth: 0, align: 'left', lineHeight: 1.0, letterSpacing: 0,
    stretch: 1, width: null,
  };
}

// ---------- proměnné v textu ----------

export interface VarCtx { n: number; pad: number; date: Date }

export const VAR_HELP = [
  ['{n}', tr('pořadové číslo série')],
  ['{datum}', tr('dnešní datum 23.12.2026')],
  ['{datum+30}', tr('datum za 30 dní (i -N)')],
  ['{den} {mesic} {rok}', tr('části data')],
  ['{cas}', tr('aktuální čas 14:05')],
];

const two = (v: number) => String(v).padStart(2, '0');

export function substitute(s: string, ctx: VarCtx): string {
  return s.replace(/\{(n|datum|cas|čas|den|mesic|měsíc|rok)([+-]\d+)?\}/gi, (_m, name: string, off?: string) => {
    const k = name.toLowerCase();
    if (k === 'n') {
      const v = ctx.n + (off ? Number(off) : 0);
      return ctx.pad > 0 ? String(v).padStart(ctx.pad, '0') : String(v);
    }
    const d = new Date(ctx.date.getTime());
    if (off) d.setDate(d.getDate() + Number(off));
    switch (k) {
      case 'datum': return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
      case 'den': return String(d.getDate());
      case 'mesic': case 'měsíc': return String(d.getMonth() + 1);
      case 'rok': return String(d.getFullYear());
      default: return `${d.getHours()}:${two(d.getMinutes())}`;
    }
  });
}

export function hasVars(p: Project): boolean {
  const re = /\{(n)([+-]\d+)?\}/i;
  return p.jobs.some(j => j.objects.some(o =>
    (o.type === 'text' && re.test(o.text)) || (o.type === 'qr' && re.test(o.text)) || (o.type === 'barcode' && re.test(o.value))));
}

export function previewCtx(p: Project): VarCtx {
  return { n: p.series.start, pad: p.series.pad, date: new Date() };
}

/** Bounding box objektu (bez rotace – pro automatickou délku pásu stačí). */
export function objRight(o: Obj, measuredW?: number): number {
  switch (o.type) {
    case 'text': return o.x + (measuredW ?? 0);
    case 'qr': return o.x + o.size;
    default: return o.x + o.w;
  }
}

export function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p));
}
