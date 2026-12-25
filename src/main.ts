import './style.css';
import { tr, lang, setLang } from './i18n';
import { Editor } from './editor';
import { isCropping, startCrop } from './crop';
import { openHand } from './hand';
import { openEmoji } from './emoji';
import { openGallery } from './gallery';
import { idbSet, store, on, emit, job, select, undo, redo, canUndo, canRedo, commit, commitSoon, resetHistory } from './store';
import { initInspector, ICONS } from './inspector';
import {
  initActions, addText, addQr, addBarcode, addShape, importFiles, deleteSelected, duplicateSelected, nudge, selectAll,
} from './actions';
import { addJob, openProjectsDialog, restoreLast, saveProject } from './projects';
import { openSettings, refreshConf, appConf, stretchFactor, studioConf } from './settings';
import { remoteArm, remoteDisarm, remoteStatus } from './printer';
import { getInfo, DevInfo } from './printer';
import { preloadConverter } from './convert';
import { buildUnits, sendProject } from './render';
import { h, toast, confirmBox } from './ui';
import { mm2px } from './model';

const $ = (id: string) => document.getElementById(id)!;

const TOOL_ICONS: Record<string, string> = {
  text: '<svg viewBox="0 0 24 24"><path d="M5 5h14M12 5v14M9 19h6"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/></svg>',
  qr: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/></svg>',
  barcode: '<svg viewBox="0 0 24 24"><path d="M3 5v14M6 5v14M8 5v14M11 5v14M14 5v14M15.5 5v14M18 5v14M21 5v14"/></svg>',
  rect: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="1.5"/></svg>',
  ellipse: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="9" ry="6.5"/></svg>',
  line: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/></svg>',
  emoji: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/></svg>',
  shapes: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="10" height="10" rx="1.5"/><circle cx="16" cy="16" r="5"/></svg>',
  gallery: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M6 7h6M6 17h9"/></svg>',
  hand: '<svg viewBox="0 0 24 24"><path d="M3 21c3-1 4.5-2.5 6-5l9.5-9.5a2.1 2.1 0 0 0-3-3L6 13c-2.5 1.5-4 3-5 6"/><path d="M14 5l3 3"/><path d="M13 21h8"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
};

document.querySelector('#app')!.innerHTML = `
<header id="top">
  <div class="brand"><span class="dot c"></span><span class="dot m"></span><span class="dot y"></span><b>PrinCube</b>&nbsp;Studio</div>
  <input id="pname" class="pname" spellcheck="false" title="${tr('Název projektu')}">
  <span id="dirty" class="dirty" title="${tr('Neuložené změny')}">●</span>
  <div class="tb">
    <button id="undo" class="ib" title="${tr('Zpět (⌘Z)')}">${TOOL_ICONS.undo}</button>
    <button id="redo" class="ib" title="${tr('Znovu (⌘⇧Z)')}">${TOOL_ICONS.redo}</button>
  </div>
  <div class="tb zoom">
    <button id="zout" class="ib" title="${tr('Oddálit (⌘−)')}">${TOOL_ICONS.minus}</button>
    <button id="zfit" class="zlabel" title="${tr('Přizpůsobit (⌘0)')}">100 %</button>
    <button id="zin" class="ib" title="${tr('Přiblížit (⌘+)')}">${TOOL_ICONS.plus}</button>
  </div>
  <div class="spacer"></div>
  <button id="blang" class="tbtn lang" title="Jazyk / Language">${lang === 'cs' ? 'EN' : 'CZ'}</button>
  <button id="bprj" class="tbtn" title="${tr('Projekty a šablony')}">${TOOL_ICONS.folder}<span>${tr('Projekty')}</span></button>
  <button id="bsave" class="tbtn" title="${tr('Uložit (⌘S)')}">${TOOL_ICONS.save}<span>${tr('Uložit')}</span></button>
  <button id="bset" class="tbtn" title="${tr('Nastavení tiskárny')}">${TOOL_ICONS.gear}<span>${tr('Tiskárna')}</span></button>
  <div id="status" class="status off" title="${tr('Stav tiskárny')}"><span class="led"></span><span id="stxt">…</span></div>
  <button id="barm" class="arm" title="${tr('Spustit tisk bez tlačítka (tiskárna čeká na pohyb)')}" style="display:none">▶<span id="arml"></span></button>
  <button id="send" class="send" title="${tr('Odeslat do tiskárny (⌘P)')}">${TOOL_ICONS.print}<span id="sendl">${tr('Odeslat do tiskárny')}</span></button>
</header>
<nav id="jobs"></nav>
<main id="main">
  <aside id="tools">
    <button data-t="text" title="${tr('Text (T)')}">${TOOL_ICONS.text}<span>${tr('Text')}</span></button>
    <button data-t="hand" title="${tr('Psaní – delší text psacím písmem')}">${TOOL_ICONS.hand}<span>${tr('Psaní')}</span></button>
    <button data-t="emoji" title="${tr('Emoji')}">${TOOL_ICONS.emoji}<span>${tr('Emoji')}</span></button>
    <button data-t="image" title="${tr('Obrázek / logo / fotka')}">${TOOL_ICONS.image}<span>${tr('Obrázek')}</span></button>
    <button data-t="qr" title="${tr('QR kód')}">${TOOL_ICONS.qr}<span>QR</span></button>
    <button data-t="barcode" title="${tr('Čárový kód')}">${TOOL_ICONS.barcode}<span>${tr('Kód')}</span></button>
    <button data-t="shapes" title="${tr('Tvary – rámeček, elipsa, čára')}">${TOOL_ICONS.shapes}<span>${tr('Tvary')}</span></button>
    <button data-t="gallery" title="${tr('Galerie uložených úloh')}">${TOOL_ICONS.gallery}<span>${tr('Galerie')}</span></button>
  </aside>
  <section id="stagewrap">
    <div id="stage"></div>
    <div id="drophint">${tr('Pusť obrázek sem')}</div>
  </section>
  <aside id="insp-wrap">
    <div id="sheet-handle"><span></span></div>
    <div id="inspector"></div>
  </aside>
</main>
<input id="imgfile" type="file" accept="image/*,.svg,.heic" multiple hidden>
`;

// ---------- editor ----------
const editor = new Editor($('stage'));
initActions(editor);
initInspector($('inspector'), editor);
editor.onViewChange = () => { $('zfit').textContent = editor.zoomPercent() + ' %'; };

// ---------- nástroje ----------
const fileIn = $('imgfile') as HTMLInputElement;
fileIn.addEventListener('change', async () => {
  if (fileIn.files?.length) await importFiles(fileIn.files).catch(e => toast(e.message, 'err'));
  fileIn.value = '';
  fileIn.blur();
});
function shapeMenu(anchor: HTMLElement) {
  document.querySelector('.popmenu')?.remove();
  const items: [string, string, () => void][] = [
    [TOOL_ICONS.rect, tr('Rámeček'), () => addShape('rect')],
    [TOOL_ICONS.ellipse, tr('Elipsa / kruh'), () => addShape('ellipse')],
    [TOOL_ICONS.line, tr('Čára'), () => addShape('line')],
  ];
  const m = document.createElement('div');
  m.className = 'popmenu';
  for (const [ic, label, fn] of items) {
    const b = document.createElement('button');
    b.innerHTML = `${ic}<span>${label}</span>`;
    b.onclick = () => { m.remove(); fn(); openSheet(true); };
    m.append(b);
  }
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const mobile = window.innerWidth <= 860;
  if (mobile) { m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.left + r.width / 2 - m.offsetWidth / 2)) + 'px'; m.style.bottom = (window.innerHeight - r.top + 6) + 'px'; }
  else { m.style.left = (r.right + 6) + 'px'; m.style.top = r.top + 'px'; }
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!m.contains(ev.target as Node)) { m.remove(); document.removeEventListener('pointerdown', off); } }), 0);
}

$('tools').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  switch (b.dataset.t) {
    case 'text': addText(); break;
    case 'hand': openHand(editor); break;
    case 'emoji': openEmoji(editor); break;
    case 'image': fileIn.click(); break;
    case 'qr': addQr(); break;
    case 'barcode': addBarcode(); break;
    case 'shapes': shapeMenu(b); return;
    case 'gallery': openGallery(editor); return;
  }
  openSheet(true);
});

// ---------- horní lišta ----------
const pname = $('pname') as HTMLInputElement;
pname.addEventListener('input', () => { store.project.name = pname.value || tr(tr('Bez názvu')); commitSoon(); });
$('undo').onclick = () => undo();
$('redo').onclick = () => redo();
$('zin').onclick = () => editor.zoomAt(1.25);
$('zout').onclick = () => editor.zoomAt(0.8);
$('zfit').onclick = () => editor.fit();
$('bprj').onclick = () => openProjectsDialog();
$('bsave').onclick = () => saveProject().catch(e => toast(e.message, 'err'));
$('bset').onclick = () => openSettings();
$('blang').onclick = async () => { await idbSet('current', JSON.stringify(store.project)).catch(() => null); setLang(lang === 'cs' ? 'en' : 'cs'); };

function refreshTop() {
  if (document.activeElement !== pname) pname.value = store.project.name;
  ($('undo') as HTMLButtonElement).disabled = !canUndo();
  ($('redo') as HTMLButtonElement).disabled = !canRedo();
  $('dirty').style.visibility = store.dirty ? 'visible' : 'hidden';
  const n = buildUnits(store.project).length;
  $('sendl').textContent = sending ? $('sendl').textContent : (n > 1 ? tr('Odeslat {0} úloh', n) : tr('Odeslat do tiskárny'));
}

// ---------- úlohy (taby) ----------
function renderJobs() {
  const nav = $('jobs');
  nav.innerHTML = '';
  const p = store.project;
  p.jobs.forEach((j, i) => {
    const active = j.id === store.jobId;
    const tab = h('div', { class: 'tab' + (active ? ' on' : ''), title: tr('Dvojklik = přejmenovat') },
      h('span', { class: 'tnum' }, `#${i + 1}`), h('span', { class: 'tname' }, j.name));
    tab.addEventListener('click', () => {
      if (store.jobId === j.id) return;
      editor.finishEdit();
      store.jobId = j.id; store.selected = [];
      emit('job'); renderJobs();
    });
    tab.addEventListener('dblclick', () => {
      const inp = h('input', { class: 'tabedit', value: j.name }) as HTMLInputElement;
      tab.querySelector('.tname')!.replaceWith(inp);
      inp.focus(); inp.select();
      const done = () => { j.name = inp.value.trim() || j.name; commit(); renderJobs(); emit('meta'); };
      inp.addEventListener('blur', done);
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = j.name; inp.blur(); } });
    });
    if (active) {
      tab.append(h('button', { class: 'tact', title: tr('Duplikovat úlohu'), onclick: (e: Event) => { e.stopPropagation(); const nj = addJob(j); store.jobId = nj.id; commit(); emit('job'); renderJobs(); } }, '⧉'));
      if (p.jobs.length > 1) tab.append(h('button', {
        class: 'tact', title: tr('Smazat úlohu'), onclick: async (e: Event) => {
          e.stopPropagation();
          if (j.objects.length && !(await confirmBox(tr('Smazat úlohu „{0}"?', j.name), tr('Smazat')))) return;
          p.jobs = p.jobs.filter(x => x.id !== j.id);
          store.jobId = p.jobs[Math.max(0, i - 1)].id; store.selected = [];
          commit(); emit('job'); renderJobs();
        },
      }, '×'));
    }
    nav.append(tab);
  });
  nav.append(h('button', { class: 'tab add', title: tr('Nová úloha (další tisk – na tiskárně se přepíná tlačítkem)'), onclick: () => { const nj = addJob(); store.jobId = nj.id; store.selected = []; commit(); emit('job'); renderJobs(); } }, tr('+ Úloha')));
}

on(k => {
  if (k === 'project' || k === 'job' || k === 'meta') renderJobs();
  refreshTop();
});

// ---------- mobilní spodní panel ----------
function openSheet(v?: boolean) {
  const w = $('insp-wrap');
  w.classList.toggle('open', v ?? !w.classList.contains('open'));
}
$('sheet-handle').onclick = () => openSheet();
on(k => { if (k === 'selection' && store.selected.length) openSheet(true); });

// ---------- stav tiskárny ----------
let info: DevInfo | null = null;
let offlineCount = 0;
async function poll() {
  const r = await getInfo();
  if (r) { info = r; offlineCount = 0; } else offlineCount++;
  const st = $('status');
  if (!r && offlineCount >= 2) {
    st.className = 'status off';
    $('stxt').textContent = tr('Nedostupná');
    st.title = tr('Tiskárna neodpovídá – je zapnutá a na stejné síti?');
  } else if (info) {
    st.className = 'status on' + (info.printing ? ' printing' : '') + (info.bat < 20 ? ' low' : '');
    $('stxt').textContent = info.printing ? tr('Tiskne #{0}', info.job + 1) : `${info.bat} %${info.charging ? ' ⚡' : ''}`;
    st.title = tr('Baterie {0} %', info.bat) + (info.charging ? tr(', nabíjí se') : '') + ` · firmware ${info.ver} · ${location.host}`;
  }
  setTimeout(poll, info?.printing ? 1000 : 3000);
}
poll();

// ---------- odeslání ----------
let sending = false;
async function send() {
  if (sending) return;
  editor.finishEdit();
  if (!store.project.jobs.some(j => j.objects.length)) { toast(tr('Pás je prázdný – přidej text nebo obrázek'), 'err'); return; }
  sending = true;
  const btn = $('send') as HTMLButtonElement;
  btn.classList.add('busy');
  const lbl = $('sendl');
  try {
    await refreshConf();
    const n = await sendProject(store.project, appConf, s => {
      lbl.textContent = `${s.phase} ${Math.round(s.frac * 100)} %`;
      btn.style.setProperty('--p', `${s.frac * 100}%`);
    }, stretchFactor());
    if (studioConf.remote && studioConf.remote !== 'off') {
      await arm();
      toast(n > 1 ? tr('Odesláno {0} úloh ✓ Tiskárna je připravená – táhni (další úloha se připraví sama).', n) : tr('Odesláno ✓ Tiskárna je připravená – jen táhni po povrchu, tlačítko netřeba.'), 'ok', 6000);
    } else
    toast(n > 1 ? tr('Odesláno {0} úloh ✓ Na tiskárně stiskni tlačítko a táhni; další úloha = další stisk.', n) : tr('Odesláno ✓ Stiskni tlačítko na tiskárně a táhni po povrchu.'), 'ok', 6000);
  } catch (e: any) {
    toast(tr('Tisk se nepovedl: ') + (e?.message || e), 'err', 7000);
  } finally {
    sending = false;
    btn.classList.remove('busy');
    btn.style.removeProperty('--p');
    refreshTop();
  }
}
$('send').onclick = send;

// ---------- vzdálené spuštění (bez tlačítka) ----------
let armTimer = 0;
let armPrints = 0;
function showArm(st: { armed: boolean; left: number; prints: number } | null) {
  const b = $('barm');
  const on = studioConf.remote && studioConf.remote !== 'off';
  b.style.display = on ? '' : 'none';
  b.classList.toggle('armed', !!st?.armed);
  $('arml').textContent = st?.armed ? ' ' + tr('Táhni… {0} s', st.left) : '';
  b.title = st?.armed ? tr('Tiskárna čeká na pohyb – klikni pro zrušení') : tr('Spustit tisk bez tlačítka (tiskárna čeká na pohyb)');
  if (st && st.prints > armPrints) { armPrints = st.prints; toast(tr('Vytištěno ✓') + (studioConf.remote === 'loop' ? tr(' – připraveno na další') : ''), 'ok', 2500); }
}
async function armPoll() {
  clearTimeout(armTimer);
  const st = await remoteStatus();
  showArm(st);
  if (st?.armed) armTimer = window.setTimeout(armPoll, 1000);
}
async function arm() {
  armPrints = 0;
  const st = await remoteArm(studioConf.remote === 'loop' ? 'loop' : 'once', studioConf.remoteT || 60);
  if (!st) { toast(tr('Vzdálené spuštění není v tiskárně nainstalované (spusť deploy.sh)'), 'err'); return; }
  showArm(st);
  armTimer = window.setTimeout(armPoll, 1000);
}
$('barm').onclick = async () => {
  if ($('barm').classList.contains('armed')) { clearTimeout(armTimer); showArm(await remoteDisarm()); }
  else await arm();
};
window.addEventListener('studioconf', () => armPoll());

// ---------- drag & drop, vložení ----------
const wrap = $('stagewrap');
let dragDepth = 0;
wrap.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; wrap.classList.add('drop'); });
wrap.addEventListener('dragover', e => { e.preventDefault(); });
wrap.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; wrap.classList.remove('drop'); } });
wrap.addEventListener('drop', async e => {
  e.preventDefault();
  dragDepth = 0; wrap.classList.remove('drop');
  const rect = wrap.getBoundingClientRect();
  const at = editor.toWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  const files = e.dataTransfer?.files;
  if (files?.length) { await importFiles(files, at).catch(er => toast(er.message, 'err')); return; }
  const txt = e.dataTransfer?.getData('text/plain');
  if (txt) addText(txt.trim());
});
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());

const isTyping = () => {
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  if (a.tagName === 'INPUT') return !['file', 'checkbox', 'radio', 'range', 'color', 'button', 'submit'].includes((a as HTMLInputElement).type);
  return a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable;
};

document.addEventListener('paste', async e => {
  if (isTyping()) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  const files: File[] = [];
  for (const it of Array.from(items)) if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); }
  if (files.length) { e.preventDefault(); await importFiles(files).catch(er => toast(er.message, 'err')); return; }
  const txt = e.clipboardData?.getData('text/plain');
  if (txt) { e.preventDefault(); addText(txt.trim()); }
});

// ---------- klávesy ----------
document.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject().catch(er => toast(er.message, 'err')); return; }
  if (mod && (e.key.toLowerCase() === 'p' || e.key === 'Enter')) { e.preventDefault(); send(); return; }
  if (isTyping() || editor.isEditing() || isCropping()) return;
  const k = e.key;
  if (!mod && k.toLowerCase() === 'c' && store.selected.length === 1) {
    const o = job().objects.find(x => x.id === store.selected[0]);
    if (o?.type === 'image') { e.preventDefault(); startCrop(editor, o.id); return; }
  }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); selectAll(); return; }
  if (mod && (k === '0')) { e.preventDefault(); editor.fit(); return; }
  if (mod && (k === '=' || k === '+')) { e.preventDefault(); editor.zoomAt(1.25); return; }
  if (mod && k === '-') { e.preventDefault(); editor.zoomAt(0.8); return; }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
  if (k === 'Escape') { select([]); return; }
  if (k === 'Enter' && store.selected.length === 1) {
    const o = job().objects.find(x => x.id === store.selected[0]);
    if (o?.type === 'text') { e.preventDefault(); if (o.hand) openHand(editor, o.id); else editor.editText(o.id); }
    return;
  }
  if (!mod && k.toLowerCase() === 't') { e.preventDefault(); addText(); return; }
  const step = e.shiftKey ? mm2px(1) : mm2px(0.1);
  if (k === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
  if (k === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
  if (k === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
  if (k === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
});

// ---------- start ----------
(async () => {
  await document.fonts.load('bold 20px "Inter"').catch(() => null);
  const restored = await restoreLast();
  if (!restored) { resetHistory(); emit('project'); }
  renderJobs();
  refreshTop();
  preloadConverter();
  refreshConf().then(() => armPoll()).catch(() => null);
})();

(window as any).__studio = { store, editor, emit };
void ICONS;
