import { tr } from './i18n';
// Projekty: uložení do tiskárny (sdílené) + do prohlížeče, otevření, šablony, export/import
import { Job, Obj, Project, STRIP_PX, defaultText, mm2px, newProject, uid } from './model';
import { store, loadProject, idbGet, idbSet, pruneAssets, emit } from './store';
import { PrjMeta, prjAvailable, prjDel, prjGet, prjList, prjPut, prjThumbUrl } from './printer';
import { thumbnail, testPatternProject } from './render';
import { h, modal, toast, confirmBox, download } from './ui';

export interface LocalEntry { id: string; name: string; mtime: number; thumb?: string }

export async function localIndex(): Promise<LocalEntry[]> {
  return (await idbGet<LocalEntry[]>('index')) ?? [];
}

export async function saveLocal(p: Project, thumb?: string) {
  await idbSet('prj:' + p.id, JSON.stringify(p));
  const idx = (await localIndex()).filter(e => e.id !== p.id);
  idx.unshift({ id: p.id, name: p.name, mtime: p.updated, thumb });
  await idbSet('index', idx.slice(0, 200));
}

export function bytesToDataUrl(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return 'data:image/png;base64,' + btoa(s);
}

export async function saveProject(silent = false): Promise<void> {
  const p = store.project;
  pruneAssets(p);
  p.updated = Date.now();
  const json = JSON.stringify(p);
  const png = await thumbnail(p).catch(() => null);
  await saveLocal(p, png ? bytesToDataUrl(png) : undefined);
  let where = tr('v tomto zařízení');
  if (await prjAvailable()) {
    try {
      await prjPut({ id: p.id, name: p.name, mtime: p.updated }, json, png);
      where = tr('v tiskárně');
      store.savedTo = 'printer';
    } catch (e: any) {
      toast(tr('Do tiskárny se uložit nepodařilo: ') + e.message + tr(' (uloženo v prohlížeči)'), 'err', 5000);
      store.savedTo = 'local';
      return;
    }
  } else store.savedTo = 'local';
  store.dirty = false;
  emit('dirty');
  if (!silent) toast(tr('Uloženo {0}: {1}', where, p.name), 'ok');
}

export function normalize(p: any): Project {
  const d = newProject();
  const out: Project = { ...d, ...p, series: { ...d.series, ...(p.series || {}) }, print: { ...d.print, ...(p.print || {}) }, assets: p.assets || {} };
  if (!Array.isArray(out.jobs) || !out.jobs.length) out.jobs = d.jobs;
  return out;
}

export async function importProjectJson(text: string, asNew = true) {
  const p = normalize(JSON.parse(text));
  if (asNew) p.id = uid('p');
  loadProject(p);
  toast(tr('Projekt načten: ') + p.name, 'ok');
}

export async function restoreLast(): Promise<boolean> {
  const s = await idbGet<string>('current').catch(() => undefined);
  if (!s) return false;
  try { loadProject(normalize(JSON.parse(s))); return true; } catch { return false; }
}

// ---------- šablony ----------

function t(text: string, extra: Partial<Obj> = {}): Obj {
  return { id: uid('o'), x: mm2px(0.8), y: 0, ...defaultText(text), ...extra } as Obj;
}

function proj(name: string, objects: Obj[], mod: (p: Project) => void = () => {}): Project {
  const p = newProject(name);
  p.jobs[0].objects = objects;
  p.jobs[0].name = name;
  mod(p);
  return p;
}

export const TEMPLATES: { name: string; desc: string; make: () => Project }[] = [
  { name: tr('Prázdný'), desc: tr('Čistý pás'), make: () => newProject() },
  {
    name: tr('Jmenovka'), desc: tr('Jméno přes celou výšku'), make: () => proj(tr('Jmenovka'), [
      t(tr('Jan Novák'), { size: STRIP_PX * 0.78, y: STRIP_PX * 0.1, font: 'Montserrat' } as any)]),
  },
  {
    name: tr('Datum výroby'), desc: tr('Vyrobeno + spotřebujte do'), make: () => proj(tr('Datum výroby'), [
      t(tr('Vyrobeno: {datum}\nSpotřebujte do: {datum+30}'), { size: STRIP_PX * 0.4, y: STRIP_PX * 0.08, bold: false, lineHeight: 1.05, font: 'Roboto Condensed' } as any)]),
  },
  {
    name: tr('Číslování'), desc: tr('Č. 0001, 0002… (série)'), make: () => proj(tr('Číslování'), [
      t(tr('Č. {n}'), { size: STRIP_PX * 0.7, y: STRIP_PX * 0.14, font: 'Roboto Condensed' } as any)],
      p => { p.series = { on: true, start: 1, step: 1, count: 10, pad: 4 }; p.print.combine = false; }),
  },
  {
    name: tr('Štítek krabice'), desc: tr('Rámeček + text + číslo'), make: () => proj(tr('Štítek krabice'), [
      { id: uid('o'), type: 'rect', x: mm2px(0.3), y: 6, rotation: 0, w: mm2px(40), h: STRIP_PX - 12, fill: '', stroke: '#000000', strokeWidth: 10, radius: mm2px(1.2) },
      t('KRABICE {n}', { x: mm2px(2), size: STRIP_PX * 0.62, y: STRIP_PX * 0.17, font: 'Bebas Neue', bold: false, letterSpacing: 10 } as any),
    ], p => { p.series = { on: true, start: 1, step: 1, count: 5, pad: 0 }; p.jobs[0].lengthMm = 41; }),
  },
  {
    name: 'QR + text', desc: tr('Kód s popiskem'), make: () => proj('QR + text', [
      { id: uid('o'), type: 'qr', x: mm2px(0.5), y: 0, rotation: 0, text: 'https://example.com', size: STRIP_PX, ecc: 'M', margin: 0, fill: '#000000', bg: true },
      t(tr('Naskenuj mě'), { x: STRIP_PX + mm2px(1.5), size: STRIP_PX * 0.42, y: STRIP_PX * 0.27 } as any),
    ]),
  },
  {
    name: tr('Čárový kód'), desc: tr('EAN-13 s číslem'), make: () => proj(tr('Čárový kód'), [
      { id: uid('o'), type: 'barcode', x: mm2px(0.5), y: 0, rotation: 0, value: '859012345678', format: 'EAN13', w: mm2px(32), h: STRIP_PX, showText: true, fill: '#000000', bg: true },
    ]),
  },
  { name: tr('Testovací obrazec'), desc: tr('Kontrola trysek a posunu barev'), make: () => testPatternProject() },
];

// ---------- dialog ----------

export async function openProjectsDialog() {
  const body = h('div', { class: 'prj' });
  const close = modal(tr('Projekty'), body, { wide: true });

  const open = (p: Project) => { loadProject(p); close(); toast(tr('Otevřeno: ') + p.name, 'ok'); };

  const tpl = h('div', { class: 'cards' }, ...TEMPLATES.map(tp => h('button', {
    class: 'card tpl', onclick: () => { const p = tp.make(); p.id = uid('p'); open(p); },
  }, h('div', { class: 'card-n' }, tp.name), h('div', { class: 'card-d' }, tp.desc))));

  const printerBox = h('div', { class: 'cards' }, h('div', { class: 'hint' }, tr('Načítám z tiskárny…')));
  const localBox = h('div', { class: 'cards' });

  const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' }) as HTMLInputElement;
  fileIn.addEventListener('change', async () => { if (fileIn.files?.[0]) { await importProjectJson(await fileIn.files[0].text()); close(); } });

  body.append(
    h('div', { class: 'prj-actions' },
      h('button', { class: 'primary', onclick: async () => { await saveProject(); close(); } }, tr('Uložit aktuální')),
      h('button', { onclick: () => { const p = store.project; download(JSON.stringify(p), `${p.name.replace(/[^\w\-áčďéěíňóřšťúůýž ]/gi, '_')}.json`, 'application/json'); } }, tr('Exportovat .json')),
      h('button', { onclick: () => fileIn.click() }, tr('Importovat .json')), fileIn),
    h('h3', {}, tr('Nový ze šablony')), tpl,
    h('h3', {}, tr('Uložené v tiskárně '), h('small', {}, tr('(sdílené mezi Macem a mobilem)'))), printerBox,
    h('h3', {}, tr('Uložené v tomto prohlížeči')), localBox,
  );

  // lokální
  const loc = await localIndex();
  localBox.innerHTML = '';
  if (!loc.length) localBox.append(h('div', { class: 'hint' }, tr('Zatím nic.')));
  for (const e of loc) {
    localBox.append(card(e.name, e.mtime, e.thumb, async () => {
      const s = await idbGet<string>('prj:' + e.id);
      if (s) open(normalize(JSON.parse(s)));
    }, async () => {
      if (!(await confirmBox(tr('Smazat „{0}" z prohlížeče?', e.name), tr('Smazat')))) return;
      await idbSet('index', (await localIndex()).filter(x => x.id !== e.id));
      await idbSet('prj:' + e.id, undefined);
      close(); openProjectsDialog();
    }));
  }

  // tiskárna
  let list: PrjMeta[] = [];
  try {
    if (!(await prjAvailable())) throw new Error(tr('Úložiště v tiskárně není nainstalované'));
    list = await prjList();
    printerBox.innerHTML = '';
    if (!list.length) printerBox.append(h('div', { class: 'hint' }, tr('Zatím nic – ulož projekt tlačítkem „Uložit aktuální".')));
    for (const m of list) {
      printerBox.append(card(m.name, m.mtime, prjThumbUrl(m.id, m.mtime), async () => {
        try { open(normalize(JSON.parse(await prjGet(m.id)))); } catch (e: any) { toast(e.message, 'err'); }
      }, async () => {
        if (!(await confirmBox(tr('Smazat „{0}" z tiskárny?', m.name), tr('Smazat')))) return;
        await prjDel(m.id).catch(e => toast(e.message, 'err'));
        close(); openProjectsDialog();
      }));
    }
  } catch (e: any) {
    printerBox.innerHTML = '';
    printerBox.append(h('div', { class: 'hint bad' }, tr('Tiskárna nedostupná: ') + e.message));
  }
}

function card(name: string, mtime: number, thumb: string | undefined, onOpen: () => void, onDel: () => void) {
  const d = new Date(mtime);
  return h('div', { class: 'card' },
    h('button', { class: 'card-open', onclick: onOpen },
      thumb ? h('img', { src: thumb, alt: '' }) : h('div', { class: 'noimg' }),
      h('div', { class: 'card-n' }, name),
      h('div', { class: 'card-d' }, `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`)),
    h('button', { class: 'card-del', title: tr('Smazat'), onclick: onDel }, '×'));
}

// ---------- úlohy ----------

export function addJob(copyFrom?: Job) {
  const p = store.project;
  const j: Job = copyFrom ? JSON.parse(JSON.stringify(copyFrom)) : { id: '', name: '', lengthMm: null, objects: [] };
  j.id = uid('j');
  j.name = copyFrom ? copyFrom.name + tr(' (kopie)') : tr('Úloha {0}', p.jobs.length + 1);
  j.objects.forEach(o => (o.id = uid('o')));
  p.jobs.push(j);
  return j;
}
