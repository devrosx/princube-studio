import { tr } from './i18n';
// Panel vlastností vybraného objektu / úlohy / tisku
import { BarcodeFormat, BarcodeObj, COLORS, FONTS, ImageObj, Obj, QrObj, ShapeObj, TextObj, VAR_HELP, mm2px, px2mm, hasVars, STRIP_PX } from './model';
import { store, job, on, emit, commit, commitSoon, selectedObjs } from './store';
import { align, deleteSelected, duplicateSelected, toggleLock, zorder, trimImage } from './actions';
import { toast } from './ui';
import { startCrop } from './crop';
import { openHand } from './hand';
import { studioConf, stretchFactor } from './settings';
import { barcodeCanvas } from './nodes';
import { buildUnits } from './render';
import type { Editor } from './editor';

let root: HTMLElement;
let editor: Editor;
let internal = false;

const h = (tag: string, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c != null) el.append(c);
  return el;
};

/** Změna z inspektoru: překreslí plátno, ale ne inspektor (zachová fokus). */
function changed(soon = true) {
  internal = true;
  emit('objects');
  internal = false;
  soon ? commitSoon() : commit();
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function row(label: string, ...kids: (Node | string)[]) {
  return h('div', { class: 'row' }, h('label', {}, label), h('div', { class: 'ctl' }, ...kids));
}

function num(label: string, get: () => number, set: (v: number) => void, o: { min?: number; max?: number; step?: number; unit?: string; slider?: boolean } = {}) {
  const inp = h('input', { type: 'number', value: r1(get()), step: o.step ?? 0.1, min: o.min, max: o.max, inputmode: 'decimal' }) as HTMLInputElement;
  let sl: HTMLInputElement | null = null;
  const apply = (v: number) => {
    if (isNaN(v)) return;
    if (o.min !== undefined) v = Math.max(o.min, v);
    if (o.max !== undefined) v = Math.min(o.max, v);
    set(v);
    changed();
  };
  inp.addEventListener('input', () => { apply(parseFloat(inp.value.replace(',', '.'))); if (sl) sl.value = inp.value; });
  const kids: Node[] = [];
  if (o.slider) {
    sl = h('input', { type: 'range', min: o.min ?? 0, max: o.max ?? 100, step: o.step ?? 1, value: get() }) as HTMLInputElement;
    sl.addEventListener('input', () => { inp.value = sl!.value; apply(parseFloat(sl!.value)); });
    kids.push(sl);
  }
  kids.push(h('span', { class: 'numwrap' }, inp, o.unit ? h('span', { class: 'unit' }, o.unit) : null));
  return row(label, ...kids);
}

function toggle(label: string, get: () => boolean, set: (v: boolean) => void, rebuild = false) {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.checked = get();
  inp.addEventListener('change', () => { set(inp.checked); changed(false); if (rebuild) render(); });
  return h('label', { class: 'toggle' }, inp, h('span', { class: 'sw' }), label);
}

function select(label: string, opts: [string, string][], get: () => string, set: (v: string) => void, rebuild = false) {
  const s = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;
  s.value = get();
  s.addEventListener('change', () => { set(s.value); changed(false); if (rebuild) render(); });
  return row(label, s);
}

function textInput(label: string, get: () => string, set: (v: string) => void, multiline = false, placeholder = '') {
  const el = (multiline ? h('textarea', { rows: 3, placeholder }) : h('input', { type: 'text', placeholder })) as HTMLInputElement;
  el.value = get();
  el.addEventListener('input', () => { set(el.value); changed(); });
  return label ? row(label, el) : el;
}

function colorPicker(label: string, get: () => string, set: (v: string) => void, allowNone = false) {
  const wrap = h('div', { class: 'swatches' });
  const custom = h('input', { type: 'color', value: get() || '#000000', title: tr('Vlastní barva') }) as HTMLInputElement;
  const mark = () => wrap.querySelectorAll('.sw-c').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.c === get()));
  if (allowNone) {
    const b = h('button', { class: 'sw-c none', 'data-c': '', title: tr('Žádná'), onclick: () => { set(''); changed(false); mark(); } });
    wrap.append(b);
  }
  for (const c of COLORS) {
    wrap.append(h('button', { class: 'sw-c', 'data-c': c, style: `background:${c}`, title: c, onclick: () => { set(c); custom.value = c; changed(false); mark(); } }));
  }
  custom.addEventListener('input', () => { set(custom.value); changed(); mark(); });
  wrap.append(custom);
  mark();
  return row(label, wrap);
}

function btns(...items: [string, string, () => void, boolean?][]) {
  return h('div', { class: 'btnrow' }, ...items.map(([icon, title, fn, on]) =>
    h('button', { class: 'ib' + (on ? ' on' : ''), title, onclick: fn, html: icon })));
}

function section(title: string, ...kids: (Node | null)[]) {
  return h('div', { class: 'sec' }, h('div', { class: 'sec-t' }, title), ...kids);
}

// ---------- ikony (inline SVG) ----------
const I = {
  alL: '<svg viewBox="0 0 24 24"><path d="M4 3v18M8 7h10v4H8zM8 13h6v4H8z"/></svg>',
  alC: '<svg viewBox="0 0 24 24"><path d="M12 3v18M6 7h12v4H6zM8 13h8v4H8z"/></svg>',
  alR: '<svg viewBox="0 0 24 24"><path d="M20 3v18M6 7h10v4H6zM10 13h6v4h-6z"/></svg>',
  alT: '<svg viewBox="0 0 24 24"><path d="M3 4h18M7 8v10h4V8zM13 8v6h4V8z"/></svg>',
  alM: '<svg viewBox="0 0 24 24"><path d="M3 12h18M7 6v12h4V6zM13 8v8h4V8z"/></svg>',
  alB: '<svg viewBox="0 0 24 24"><path d="M3 20h18M7 6v10h4V6zM13 10v6h4v-6z"/></svg>',
  fill: '<svg viewBox="0 0 24 24"><path d="M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  flipH: '<svg viewBox="0 0 24 24"><path d="M12 3v18M9 7 4 12l5 5V7zM15 7l5 5-5 5V7z"/></svg>',
  flipV: '<svg viewBox="0 0 24 24"><path d="M3 12h18M7 9l5-5 5 5H7zM7 15l5 5 5-5H7z"/></svg>',
  tL: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 10h10M4 14h16M4 18h10"/></svg>',
  tC: '<svg viewBox="0 0 24 24"><path d="M4 6h16M7 10h10M4 14h16M7 18h10"/></svg>',
  tR: '<svg viewBox="0 0 24 24"><path d="M4 6h16M10 10h10M4 14h16M10 18h10"/></svg>',
};
export { I as ICONS };

// ---------- části panelu ----------

function geometry(o: Obj) {
  const box = editor.objBox(o.id);
  return section(tr('Poloha'),
    h('div', { class: 'grid2' },
      num('X', () => px2mm(o.x), v => (o.x = mm2px(v)), { unit: 'mm' }),
      num('Y', () => px2mm(o.y), v => (o.y = mm2px(v)), { unit: 'mm' }),
    ),
    num(tr('Otočení'), () => o.rotation, v => (o.rotation = v), { unit: '°', step: 1, min: -360, max: 360 }),
    num(tr('Krytí'), () => (o.opacity ?? 1) * 100, v => (o.opacity = v / 100), { unit: '%', step: 5, min: 5, max: 100, slider: true }),
    box ? h('div', { class: 'hint' }, tr('Velikost {0} × {1} mm', r1(px2mm(box.width)), r1(px2mm(box.height)))) : null,
  );
}

function arrange() {
  const objs = selectedObjs();
  const locked = objs.length > 0 && objs.every(o => o.locked);
  return section(objs.length > 1 ? tr('Vybráno {0} objektů', objs.length) : tr('Zarovnání'),
    btns(
      [I.alL, tr('Vlevo'), () => align('left')], [I.alC, tr('Na střed vodorovně'), () => align('hcenter')], [I.alR, tr('Vpravo'), () => align('right')],
      [I.alT, tr('Nahoru'), () => align('top')], [I.alM, tr('Na střed svisle'), () => align('vcenter')], [I.alB, tr('Dolů'), () => align('bottom')],
    ),
    btns(
      [I.fill, tr('Na celou výšku pásu'), () => align('fillh')],
      [I.up, tr('Dopředu'), () => zorder('up')], [I.down, tr('Dozadu'), () => zorder('down')],
      [I.dup, tr('Duplikovat (⌘D)'), duplicateSelected], [I.lock, locked ? tr('Odemknout') : tr('Zamknout'), () => { toggleLock(); render(); }, locked],
      [I.del, tr('Smazat (Delete)'), deleteSelected],
    ),
  );
}

function varChips(target: () => HTMLTextAreaElement | HTMLInputElement | null, insert: (s: string) => void) {
  return h('div', { class: 'chips' }, ...VAR_HELP.map(([v, t]) => h('button', {
    class: 'chip', title: t, onclick: () => {
      const el = target();
      const s = v.split(' ')[0];
      if (el) {
        const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
        el.value = el.value.slice(0, a) + s + el.value.slice(b);
        el.setSelectionRange(a + s.length, a + s.length);
        el.focus();
      }
      insert(el ? el.value : s);
    },
  }, v.split(' ')[0])));
}

function textPanel(o: TextObj) {
  const ta = textInput('', () => o.text, v => (o.text = v), true, tr('Text…')) as HTMLTextAreaElement;
  const fontSel = h('select', { class: 'fontsel' }, ...FONTS.map(f => h('option', { value: f, style: `font-family:"${f}"` + (f === 'Školáček' ? ';font-size:20px' : '') }, f))) as HTMLSelectElement;
  fontSel.value = o.font;
  const selFace = () => { fontSel.style.fontFamily = `"${o.font}"`; fontSel.style.fontSize = o.font === 'Školáček' ? '20px' : ''; };
  selFace();
  fontSel.addEventListener('change', async () => {
    o.font = fontSel.value; selFace();
    if (o.font === 'Školáček') o.bold = false; // písmo má jen jeden řez, umělé tučné ho rozmaže
    await document.fonts.load(`${o.bold ? 'bold' : 'normal'} 40px "${o.font}"`).catch(() => null);
    changed(false);
  });
  const style = btns(
    ['<b>B</b>', tr('Tučně'), () => { o.bold = !o.bold; changed(false); render(); }, o.bold],
    ['<i>I</i>', tr('Kurzíva'), () => { o.italic = !o.italic; changed(false); render(); }, o.italic],
    ['<u>U</u>', tr('Podtržení'), () => { o.underline = !o.underline; changed(false); render(); }, o.underline],
    [I.tL, tr('Zarovnat vlevo'), () => { o.align = 'left'; changed(false); render(); }, o.align === 'left'],
    [I.tC, tr('Na střed'), () => { o.align = 'center'; changed(false); render(); }, o.align === 'center'],
    [I.tR, tr('Vpravo'), () => { o.align = 'right'; changed(false); render(); }, o.align === 'right'],
  );
  return [
    o.hand ? section(tr('Psaní'), h('button', { class: 'wide primary', onclick: () => openHand(editor, o.id) }, tr('✎ Upravit v režimu Psaní')),
      h('div', { class: 'hint' }, tr('Text se znovu rozdělí do řádků a přizpůsobí výšce pásu. Dvojklik na text dělá totéž.'))) : null,
    section('Text', ta, varChips(() => ta, v => { o.text = v; changed(); }),
      h('div', { class: 'hint' }, tr('Dvojklik na text na plátně = úprava přímo. Proměnné se doplní při tisku.'))),
    section(tr('Písmo'), row('Font', fontSel), style,
      num(tr('Velikost'), () => px2mm(o.size), v => (o.size = mm2px(v)), { unit: 'mm', step: 0.1, min: 0.5, max: 60 }),
      h('button', { class: 'wide', onclick: () => align('fillh') }, tr('↕ Přizpůsobit výšce pásu')),
      num(tr('Roztažení'), () => o.stretch * 100, v => (o.stretch = v / 100), { unit: '%', step: 5, min: 20, max: 300, slider: true }),
      num(tr('Prostrkání'), () => o.letterSpacing / o.size * 100, v => (o.letterSpacing = v / 100 * o.size), { unit: '%', step: 1, min: -20, max: 100 }),
      num(tr('Řádkování'), () => o.lineHeight * 100, v => (o.lineHeight = v / 100), { unit: '%', step: 5, min: 50, max: 300 }),
    ),
    section(tr('Barva'), colorPicker(tr('Výplň'), () => o.fill, v => (o.fill = v)),
      colorPicker(tr('Obrys'), () => o.stroke, v => { o.stroke = v; if (v && !o.strokeWidth) o.strokeWidth = 8; }, true),
      o.stroke ? num(tr('Tloušťka obrysu'), () => px2mm(o.strokeWidth), v => (o.strokeWidth = mm2px(v)), { unit: 'mm', step: 0.05, min: 0, max: 3 }) : null as any,
    ),
  ];
}

function imagePanel(o: ImageObj) {
  const asset = store.project.assets[o.asset];
  return [
    section(tr('Obrázek'),
      h('button', {
        class: 'wide primary', title: tr('Ruční ořez na plátně (také dvojklik na obrázek nebo klávesa C)'),
        onclick: () => startCrop(editor, o.id),
      }, tr('✂ Oříznout…')),
      h('button', {
        class: 'wide', title: tr('Najde obsah obrázku, ořízne prázdné okraje a zvětší na celou výšku pásu'),
        onclick: async () => { if (!(await trimImage(o.id))) toast(tr('Na obrázku jsem nenašel žádný obsah'), 'err'); else toast(tr('Oříznuto a zvětšeno na výšku pásu'), 'ok'); },
      }, tr('Automaticky oříznout okraje')),
      btns([I.flipH, tr('Převrátit vodorovně'), () => { o.flipX = !o.flipX; changed(false); }], [I.flipV, tr('Převrátit svisle'), () => { o.flipY = !o.flipY; changed(false); }],
        [I.fill, tr('Na celou výšku pásu'), () => align('fillh')]),
      h('button', {
        class: 'wide', onclick: () => {
          if (!asset) return;
          const cw = asset.w * (1 - o.crop.l - o.crop.r), ch = asset.h * (1 - o.crop.t - o.crop.b);
          o.w = o.h * cw / ch; changed(false); render();
        },
      }, tr('Obnovit poměr stran')),
      num(tr('Jas'), () => o.brightness, v => (o.brightness = v), { min: -100, max: 100, step: 1, slider: true }),
      num(tr('Kontrast'), () => o.contrast, v => (o.contrast = v), { min: -100, max: 100, step: 1, slider: true }),
      num(tr('Sytost'), () => o.saturation, v => (o.saturation = v), { min: -100, max: 100, step: 1, slider: true }),
      toggle(tr('Negativ'), () => o.invert, v => (o.invert = v)),
    ),
    section(tr('Ořez'),
      h('div', { class: 'grid2' },
        num(tr('Vlevo'), () => o.crop.l * 100, v => cropSet(o, 'l', v), { unit: '%', step: 1, min: 0, max: 95 }),
        num(tr('Vpravo'), () => o.crop.r * 100, v => cropSet(o, 'r', v), { unit: '%', step: 1, min: 0, max: 95 }),
        num(tr('Nahoře'), () => o.crop.t * 100, v => cropSet(o, 't', v), { unit: '%', step: 1, min: 0, max: 95 }),
        num(tr('Dole'), () => o.crop.b * 100, v => cropSet(o, 'b', v), { unit: '%', step: 1, min: 0, max: 95 }),
      ),
      h('button', {
        class: 'wide', onclick: () => {
          if (!asset) return;
          const oh = o.h;
          o.crop = { l: 0, t: 0, r: 0, b: 0 };
          o.h = oh; o.w = oh * asset.w / asset.h;
          changed(false); render();
        },
      }, tr('Zrušit ořez')),
      h('div', { class: 'hint' }, tr('Tip: co přečnívá mimo pás, se netiskne – fotku stačí posunout.')),
    ),
    section(tr('Pozadí'),
      toggle(tr('Odstranit pozadí'), () => o.removeBg, v => (o.removeBg = v), true),
      o.removeBg ? colorPicker(tr('Barva pozadí'), () => o.bgColor, v => (o.bgColor = v)) : null,
      o.removeBg ? h('button', { class: 'wide', onclick: () => pickCorner(o) }, tr('Vzít barvu z rohu obrázku')) : null,
      o.removeBg ? num('Tolerance', () => o.bgTol, v => (o.bgTol = v), { min: 0, max: 60, step: 1, slider: true }) : null,
    ),
    section(tr('Jednobarevně'),
      toggle(tr('Převést na 1 barvu (logo)'), () => o.mono, v => (o.mono = v), true),
      o.mono ? colorPicker(tr('Barva'), () => o.monoColor, v => (o.monoColor = v)) : null,
      o.mono ? toggle(tr('Odstíny (stínování)'), () => !!o.monoShade, v => (o.monoShade = v), true) : null,
      o.mono && !o.monoShade ? num(tr('Práh'), () => o.monoThreshold, v => (o.monoThreshold = v), { min: 10, max: 250, step: 1, slider: true }) : null,
    ),
  ];
}

function cropSet(o: ImageObj, k: 'l' | 'r' | 't' | 'b', v: number) {
  const old = { ...o.crop };
  o.crop[k] = Math.max(0, Math.min(0.95, v / 100));
  if (o.crop.l + o.crop.r > 0.95 || o.crop.t + o.crop.b > 0.95) { o.crop = old; return; }
  // zachovat měřítko obrázku: změnit rozměr objektu úměrně ořezu
  const ow = 1 - old.l - old.r, nw = 1 - o.crop.l - o.crop.r;
  const oh = 1 - old.t - old.b, nh = 1 - o.crop.t - o.crop.b;
  if (k === 'l') o.x += o.w * (o.crop.l - old.l) / ow;
  if (k === 't') o.y += o.h * (o.crop.t - old.t) / oh;
  o.w = o.w * nw / ow; o.h = o.h * nh / oh;
}

function pickCorner(o: ImageObj) {
  const a = store.project.assets[o.asset];
  if (!a) return;
  const im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d')!;
    g.drawImage(im, 0, 0, 1, 1, 0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    o.bgColor = '#' + [r, gg, b].map(x => x.toString(16).padStart(2, '0')).join('');
    changed(false); render();
  };
  im.src = a.data;
}

function qrPanel(o: QrObj) {
  const kind = (o as any).kind ?? 'text';
  const f = ((o as any).fields ??= {}) as Record<string, string>;
  const build = () => {
    switch ((o as any).kind) {
      case 'wifi': o.text = `WIFI:T:${f.sec || 'WPA'};S:${esc(f.ssid)};P:${esc(f.pass)};;`; break;
      case 'tel': o.text = `tel:${(f.tel || '').replace(/\s/g, '')}`; break;
      case 'mail': o.text = `mailto:${f.mail || ''}`; break;
      case 'sms': o.text = `SMSTO:${(f.tel || '').replace(/\s/g, '')}:${f.msg || ''}`; break;
    }
  };
  const fld = (label: string, k: string, ph = '') => textInput(label, () => f[k] || '', v => { f[k] = v; build(); }, false, ph);
  const kids: (Node | null)[] = [
    select(tr('Obsah'), [['text', tr('Text / odkaz')], ['wifi', 'Wi-Fi'], ['tel', tr('Telefon')], ['mail', 'E-mail'], ['sms', 'SMS']], () => kind, v => { (o as any).kind = v; build(); }, true),
  ];
  if (kind === 'text') {
    const ta = textInput('', () => o.text, v => (o.text = v), true, 'https://…') as HTMLTextAreaElement;
    kids.push(ta, varChips(() => ta, v => { o.text = v; changed(); }));
  } else if (kind === 'wifi') {
    kids.push(fld(tr('Síť (SSID)'), 'ssid'), fld(tr('Heslo'), 'pass'),
      select(tr('Zabezpečení'), [['WPA', 'WPA/WPA2'], ['WEP', 'WEP'], ['nopass', tr('Bez hesla')]], () => f.sec || 'WPA', v => { f.sec = v; build(); }));
  } else if (kind === 'tel') kids.push(fld(tr('Telefon'), 'tel', '+420 …'));
  else if (kind === 'mail') kids.push(fld('E-mail', 'mail'));
  else if (kind === 'sms') kids.push(fld(tr('Telefon'), 'tel'), fld(tr('Zpráva'), 'msg'));
  return [
    section(tr('QR kód'), ...kids),
    section(tr('Vzhled'),
      select(tr('Odolnost'), [['L', tr('Nízká (7 %)')], ['M', tr('Střední (15 %)')], ['Q', tr('Vyšší (25 %)')], ['H', tr('Vysoká (30 %)')]], () => o.ecc, v => (o.ecc = v as any)),
      num(tr('Velikost'), () => px2mm(o.size), v => (o.size = mm2px(v)), { unit: 'mm', step: 0.5, min: 3, max: 200 }),
      num(tr('Okraj'), () => o.margin, v => (o.margin = Math.round(v)), { unit: 'mod.', step: 1, min: 0, max: 4 }),
      colorPicker(tr('Barva'), () => o.fill, v => (o.fill = v)),
      toggle(tr('Bílé pozadí'), () => o.bg, v => (o.bg = v)),
      h('div', { class: 'hint' }, tr('Pás má jen 14,3 mm – pro spolehlivé načtení drž QR krátké (krátký odkaz).')),
    ),
  ];
}

const esc = (s = '') => s.replace(/([\\;,:"])/g, '\\$1');

function barcodePanel(o: BarcodeObj) {
  const fm: [BarcodeFormat, string][] = [['CODE128', tr('CODE 128 (text i čísla)')], ['EAN13', 'EAN-13'], ['EAN8', 'EAN-8'], ['UPC', 'UPC-A'], ['CODE39', 'CODE 39'], ['ITF14', 'ITF-14']];
  const status = h('div', { class: 'hint' });
  const upd = () => {
    const ok = barcodeCanvas(o, { n: store.project.series.start, pad: store.project.series.pad, date: new Date() }).ok;
    status.textContent = ok ? tr('✓ Platný kód') : tr('✗ Neplatná hodnota pro tento formát (EAN-13 = 12–13 číslic)');
    status.className = 'hint ' + (ok ? 'ok' : 'bad');
  };
  upd();
  const ta = textInput(tr('Hodnota'), () => o.value, v => { o.value = v; upd(); }) as HTMLElement;
  return [
    section(tr('Čárový kód'), ta, varChips(() => ta.querySelector('input'), v => { o.value = v; upd(); changed(); }),
      select(tr('Formát'), fm, () => o.format, v => { o.format = v as BarcodeFormat; upd(); }), status,
      toggle(tr('Zobrazit číslo pod kódem'), () => o.showText, v => (o.showText = v)),
      colorPicker(tr('Barva'), () => o.fill, v => (o.fill = v)),
      toggle(tr('Bílé pozadí'), () => o.bg, v => (o.bg = v)),
      h('div', { class: 'hint' }, tr('Kód se dá roztáhnout do šířky úchyty; čím širší, tím lépe se čte.')),
    ),
  ];
}

function shapePanel(o: ShapeObj) {
  return [
    section(o.type === 'rect' ? tr('Obdélník') : tr('Elipsa'),
      h('div', { class: 'grid2' },
        num(tr('Šířka'), () => px2mm(o.w), v => (o.w = mm2px(v)), { unit: 'mm', min: 0.1 }),
        num(tr('Výška'), () => px2mm(o.h), v => (o.h = mm2px(v)), { unit: 'mm', min: 0.1 }),
      ),
      colorPicker(tr('Výplň'), () => o.fill, v => (o.fill = v), true),
      colorPicker(tr('Obrys'), () => o.stroke, v => { o.stroke = v; if (v && !o.strokeWidth) o.strokeWidth = Math.round(mm2px(0.4)); }, true),
      o.stroke ? num(tr('Tloušťka obrysu'), () => px2mm(o.strokeWidth), v => (o.strokeWidth = mm2px(v)), { unit: 'mm', step: 0.05, min: 0.02, max: 5 }) : null,
      o.type === 'rect' ? num(tr('Zaoblení'), () => px2mm(o.radius), v => (o.radius = mm2px(v)), { unit: 'mm', step: 0.1, min: 0, max: 7 }) : null,
    ),
  ];
}

function jobPanel() {
  const j = job();
  const p = store.project;
  const units = buildUnits(p).length;
  const vars = hasVars(p);
  return [
    section(tr('Úloha'),
      textInput(tr('Název'), () => j.name, v => { j.name = v; emit('meta'); }),
      select(tr('Délka pásu'), [['auto', tr('Automaticky podle obsahu')], ['fixed', tr('Pevná délka')]], () => (j.lengthMm ? 'fixed' : 'auto'), v => {
        j.lengthMm = v === 'fixed' ? Math.round(px2mm(editor.lengthPx) * 10) / 10 : null;
      }, true),
      j.lengthMm ? num(tr('Délka'), () => j.lengthMm!, v => (j.lengthMm = v), { unit: 'mm', step: 0.5, min: 2, max: 2000 }) : null,
      h('div', { class: 'hint' }, tr('Aktuální délka {0} mm × výška 14,3 mm', r1(px2mm(editor.lengthPx))) + (studioConf.lengthComp ? tr(' · vytiskne se {0} mm (kompenzace {1} %)', r1(px2mm(editor.lengthPx) * stretchFactor()), (studioConf.lengthComp > 0 ? '+' : '') + studioConf.lengthComp) : '')),
    ),
    section(tr('Číselná řada'),
      toggle(tr('Tisknout sérii'), () => p.series.on, v => (p.series.on = v), true),
      p.series.on ? h('div', { class: 'grid2' },
        num('Od', () => p.series.start, v => (p.series.start = Math.round(v)), { step: 1 }),
        num(tr('Krok'), () => p.series.step, v => (p.series.step = Math.round(v) || 1), { step: 1 }),
        num(tr('Počet'), () => p.series.count, v => (p.series.count = Math.round(v)), { step: 1, min: 1, max: 500 }),
        num(tr('Číslic'), () => p.series.pad, v => (p.series.pad = Math.round(v)), { step: 1, min: 0, max: 10 }),
      ) : null,
      h('div', { class: 'hint' + (p.series.on && !vars ? ' bad' : '') }, p.series.on
        ? (vars ? tr('Do textu/QR/kódu vlož {n} – při tisku se doplní 1, 2, 3…') : tr('Žádný objekt neobsahuje {n} – vlož ho do textu.'))
        : tr('Série vytiskne stejný návrh vícekrát s rostoucím číslem {n}.')),
    ),
    section(tr('Tisk'),
      num(tr('Sytost inkoustu'), () => p.print.density, v => (p.print.density = v), { unit: '%', min: 10, max: 100, step: 1, slider: true }),
      num(tr('Jas'), () => p.print.brightness, v => (p.print.brightness = v), { unit: '%', min: 0, max: 200, step: 1, slider: true }),
      num(tr('Sytost barev'), () => p.print.saturation, v => (p.print.saturation = v), { unit: '%', min: 0, max: 300, step: 1, slider: true }),
      toggle(tr('Spojit vše do jednoho tisku'), () => p.print.combine, v => (p.print.combine = v), true),
      h('div', { class: 'hint' }, units === 1 ? tr('Odešle se 1 tisková úloha.') :
        tr('Odešle se {0} tiskových úloh – na tiskárně se mezi nimi přepíná tlačítkem (pořadí #1, #2…).', units)),
    ),
  ];
}

export function render() {
  if (!root) return;
  const objs = selectedObjs();
  root.innerHTML = '';
  root.classList.toggle('has-sel', objs.length > 0);
  if (objs.length === 0) {
    root.append(h('div', { class: 'insp-title' }, tr('Nastavení úlohy')), ...jobPanel().filter(Boolean) as Node[]);
    return;
  }
  if (objs.length > 1) {
    root.append(arrange());
    return;
  }
  const o = objs[0];
  const titles: Record<string, string> = { text: 'Text', image: tr('Obrázek'), qr: tr('QR kód'), barcode: tr('Čárový kód'), rect: tr('Obdélník'), ellipse: tr('Elipsa') };
  root.append(h('div', { class: 'insp-title' }, titles[o.type] + (o.locked ? ' 🔒' : '')));
  if (o.locked) {
    root.append(h('div', { class: 'hint' }, tr('Objekt je zamčený – odemkni ho pro úpravy.')), arrange());
    return;
  }
  let parts: (Node | null)[] = [];
  if (o.type === 'text') parts = textPanel(o);
  else if (o.type === 'image') parts = imagePanel(o);
  else if (o.type === 'qr') parts = qrPanel(o);
  else if (o.type === 'barcode') parts = barcodePanel(o);
  else parts = shapePanel(o);
  root.append(arrange(), ...(parts.filter(Boolean) as Node[]), geometry(o));
}

export function initInspector(el: HTMLElement, e: Editor) {
  root = el;
  editor = e;
  on(k => {
    if (internal) return;
    if (k === 'selection' || k === 'project' || k === 'job') render();
    else if (k === 'objects') {
      // nepřekreslovat, když uživatel zrovna píše v panelu
      if (!root.contains(document.activeElement) || document.activeElement === document.body) render();
    }
  });
  render();
}

export { STRIP_PX };
