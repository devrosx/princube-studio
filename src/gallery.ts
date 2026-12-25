import { tr, locale } from './i18n';
// Galerie: úlohy z uložených projektů (tiskárna + prohlížeč) → vložit do otevřeného projektu
import { Job, Obj, Project, uid } from './model';
import { store, job, commit, emit, select } from './store';
import { prjAvailable, prjGet, prjList, prjPut, prjThumbUrl } from './printer';
import { jobThumb, thumbnail } from './render';
import { localIndex, normalize, saveLocal, bytesToDataUrl } from './projects';
import { idbGet } from './store';
import { h, modal, toast } from './ui';
import type { Editor } from './editor';

interface Src { key: string; name: string; mtime: number; thumb?: string; where: 'printer' | 'local'; load: () => Promise<Project> }

const cache = new Map<string, Project>();

/** Zkopíruje úlohu z jiného projektu i s obrázky (nová id). */
function cloneJob(from: Project, j: Job): { job: Job; assets: Project['assets'] } {
  const nj: Job = JSON.parse(JSON.stringify(j));
  const assets: Project['assets'] = {};
  const remap = new Map<string, string>();
  nj.id = uid('j');
  for (const o of nj.objects) {
    o.id = uid('o');
    if (o.type === 'image') {
      const a = from.assets[o.asset];
      if (!a) continue;
      // stejný obrázek už v projektu? použij ho
      const same = Object.entries(store.project.assets).find(([, v]) => v.data === a.data)?.[0];
      if (same) { o.asset = same; continue; }
      if (!remap.has(o.asset)) { const nid = uid('a'); remap.set(o.asset, nid); assets[nid] = a; }
      o.asset = remap.get(o.asset)!;
    }
  }
  return { job: nj, assets };
}

export function insertAsJob(from: Project, j: Job) {
  const { job: nj, assets } = cloneJob(from, j);
  Object.assign(store.project.assets, assets);
  store.project.jobs.push(nj);
  store.jobId = nj.id;
  commit();
  emit('job');
  toast(tr('Přidána úloha „{0}"', nj.name), 'ok');
}

export function insertIntoCurrent(ed: Editor, from: Project, j: Job) {
  const { job: nj, assets } = cloneJob(from, j);
  Object.assign(store.project.assets, assets);
  if (!nj.objects.length) return;
  // prázdná úloha: zachovat polohy; jinak obsah navázat za stávající (s mezerou 1 mm)
  if (job().objects.length) {
    const minX = Math.min(...nj.objects.map(o => o.x));
    const shift = ed.nextX() - minX;
    for (const o of nj.objects as Obj[]) o.x += shift;
  }
  job().objects.push(...nj.objects);
  commit();
  emit('objects');
  select(nj.objects.map(o => o.id));
  ed.fitIfOverflow();
  toast(tr('Vloženo z „{0}"', j.name), 'ok');
}

/** Uloží aktuální úlohu jako samostatnou položku galerie (projekt s jednou úlohou). */
async function saveCurrentJob() {
  const j = job();
  const used = new Set(j.objects.filter(o => o.type === 'image').map(o => (o as any).asset as string));
  const p: Project = {
    ...JSON.parse(JSON.stringify({ ...store.project, assets: {} })),
    id: uid('p'), name: j.name || tr('Úloha'), jobs: [JSON.parse(JSON.stringify(j))], updated: Date.now(),
    series: { on: false, start: 1, step: 1, count: 1, pad: 0 },
  };
  for (const k of used) if (store.project.assets[k]) p.assets[k] = store.project.assets[k];
  const png = await thumbnail(p).catch(() => null);
  await saveLocal(p, png ? bytesToDataUrl(png) : undefined);
  if (await prjAvailable()) {
    await prjPut({ id: p.id, name: p.name, mtime: p.updated }, JSON.stringify(p), png);
    toast(tr('Úloha „{0}" uložena do galerie (v tiskárně)', p.name), 'ok');
  } else toast(tr('Úloha „{0}" uložena do galerie (v prohlížeči)', p.name), 'ok');
}

export async function openGallery(ed: Editor) {
  const body = h('div', { class: 'gal' });
  const close = modal(tr('Galerie'), body, { wide: true });
  const search = h('input', { type: 'search', class: 'emo-search', placeholder: tr('Hledat podle názvu…') }) as HTMLInputElement;
  const list = h('div', { class: 'gal-list' }, h('div', { class: 'hint' }, tr('Načítám…')));
  body.append(
    h('div', { class: 'gal-top' }, search,
      h('button', { onclick: async () => { try { await saveCurrentJob(); close(); openGallery(ed); } catch (e: any) { toast(e.message, 'err'); } } }, tr('＋ Uložit aktuální úlohu do galerie'))),
    list,
    h('div', { class: 'hint' }, tr('Klikni na projekt, zobrazí se jeho úlohy. Úlohu přidáš jako novou záložku, nebo vložíš její obsah na konec aktuální úlohy.')),
  );

  // zdroje: tiskárna + prohlížeč (bez duplicit podle id)
  const srcs: Src[] = [];
  const seen = new Set<string>();
  try {
    if (await prjAvailable()) for (const m of await prjList()) {
      seen.add(m.id);
      srcs.push({ key: 'p:' + m.id, name: m.name, mtime: m.mtime, thumb: prjThumbUrl(m.id, m.mtime), where: 'printer', load: async () => normalize(JSON.parse(await prjGet(m.id))) });
    }
  } catch { /* tiskárna nedostupná */ }
  for (const e of await localIndex()) {
    if (seen.has(e.id)) continue;
    srcs.push({ key: 'l:' + e.id, name: e.name, mtime: e.mtime, thumb: e.thumb, where: 'local', load: async () => normalize(JSON.parse((await idbGet<string>('prj:' + e.id)) || '{}')) });
  }
  srcs.sort((a, b) => b.mtime - a.mtime);

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    list.innerHTML = '';
    const items = srcs.filter(s => !q || s.name.toLowerCase().includes(q));
    if (!items.length) { list.append(h('div', { class: 'hint' }, srcs.length ? tr('Nic nenalezeno.') : tr('Zatím žádné uložené projekty. Ulož projekt nebo úlohu.'))); return; }
    for (const s of items) {
      const jobsBox = h('div', { class: 'gal-jobs' });
      let open = false;
      const head = h('button', { class: 'gal-head' },
        s.thumb ? h('img', { src: s.thumb, alt: '' }) : h('div', { class: 'noimg' }),
        h('div', { class: 'gal-n' }, h('b', {}, s.name), h('small', {}, `${new Date(s.mtime).toLocaleDateString(locale)} · ${s.where === 'printer' ? tr('tiskárna') : tr('prohlížeč')}`)),
        h('span', { class: 'gal-arrow' }, '▸'));
      head.addEventListener('click', async () => {
        open = !open;
        head.classList.toggle('open', open);
        jobsBox.innerHTML = '';
        if (!open) return;
        jobsBox.append(h('div', { class: 'hint' }, tr('Načítám úlohy…')));
        try {
          let p = cache.get(s.key);
          if (!p) { p = await s.load(); cache.set(s.key, p); }
          jobsBox.innerHTML = '';
          for (const j of p.jobs) {
            const img = h('img', { alt: '' }) as HTMLImageElement;
            jobsBox.append(h('div', { class: 'gal-job' },
              h('div', { class: 'gal-jimg' }, img),
              h('div', { class: 'gal-jn' }, j.name, h('small', {}, ` · ${j.objects.length} obj.`)),
              h('div', { class: 'gal-jb' },
                h('button', { onclick: () => { insertAsJob(p!, j); close(); } }, tr('＋ Jako úloha')),
                h('button', { class: 'primary', onclick: () => { insertIntoCurrent(ed, p!, j); close(); } }, tr('Vložit na pás')))));
            jobThumb(p, j).then(u => (img.src = u)).catch(() => null);
          }
        } catch (e: any) {
          jobsBox.innerHTML = '';
          jobsBox.append(h('div', { class: 'hint bad' }, tr('Nepodařilo se načíst: ') + e.message));
        }
      });
      list.append(h('div', { class: 'gal-item' }, head, jobsBox));
    }
  };
  search.addEventListener('input', draw);
  draw();
}
