import { tr } from './i18n';
// Nastavení tiskárny (parametry převodu a hlavy)
import { AppConf, DevConf, DEF_APP_CONF, getAppConf, getDevConf, setAppConf, setDevConf, StudioConf, DEF_STUDIO_CONF, getStudioConf, setStudioConf } from './printer';
import { h, modal, toast } from './ui';
import { sendProject } from './render';
import { testPatternProject, rulerProject } from './render';
import type { Project } from './model';

export let appConf: AppConf = { ...DEF_APP_CONF };

export let studioConf: StudioConf = { ...DEF_STUDIO_CONF };
/** Faktor natažení délky tisku z kompenzace v %. */
export const stretchFactor = () => 1 + (studioConf.lengthComp || 0) / 100;

export async function refreshConf() {
  [appConf, studioConf] = await Promise.all([getAppConf(), getStudioConf()]);
  return appConf;
}

async function sendTest(p: Project, msg: string) {
  const btn = document.getElementById('send') as HTMLButtonElement | null;
  try {
    await sendProject(p, appConf, s => { if (btn) btn.dataset.p = s.phase; }, stretchFactor());
    toast(msg, 'ok', 7000);
  } catch (e: any) { toast(e.message, 'err', 6000); }
}

function field(label: string, hint: string, input: HTMLElement) {
  return h('div', { class: 'set-row' }, h('div', {}, h('div', { class: 'set-l' }, label), h('div', { class: 'set-h' }, hint)), input);
}

function numIn(v: number, min: number, max: number, step = 1) {
  return h('input', { type: 'number', value: v, min, max, step, inputmode: 'numeric' }) as HTMLInputElement;
}

function sel(v: number, opts: [number, string][]) {
  const s = h('select', {}, ...opts.map(([k, t]) => h('option', { value: k }, t))) as HTMLSelectElement;
  s.value = String(v);
  return s;
}

export async function openSettings() {
  const body = h('div', { class: 'settings' }, h('div', { class: 'hint' }, tr('Načítám nastavení z tiskárny…')));
  const close = modal(tr('Nastavení tiskárny'), body, { wide: false });
  let a: AppConf, d: DevConf;
  try {
    [a, d, studioConf] = await Promise.all([getAppConf(), getDevConf(), getStudioConf()]);
  } catch {
    body.innerHTML = '';
    body.append(h('div', { class: 'hint bad' }, tr('Tiskárna neodpovídá.')));
    return;
  }
  const density = numIn(a.density, 1, 100);
  const cC = numIn(a.c_cali, 0, 255), cM = numIn(a.m_cali, 0, 255), cY = numIn(a.y_cali, 0, 255);
  const width = sel(a.c_width, [[0, tr('Nový čip 4,4 mm (kazety od 2017)')], [1, tr('Starý čip 4,9 mm')]]);
  const order = sel(a.c_order, [[0, tr('C-M-Y (běžné)')], [1, 'C-Y-M']]);
  const dpi = sel(a.dpi_step, [[1, tr('1200 dpi (nejpomalejší, nejvíc inkoustu)')], [2, tr('600 dpi (doporučeno)')], [4, tr('300 dpi (úsporné)')]]);
  const invert = sel(a.invert, [[0, tr('Ne')], [1, tr('Ano (tisk zprava doleva)')]]);
  const buzzer = sel(d.buzzer, [[1, tr('Zapnutý')], [0, tr('Vypnutý')]]);
  const pos = numIn(d.pos_cali, -100, 100);
  const space = numIn(d.space, -100, 100);
  const strength = numIn(d.strength, 1, 100);
  const comp = numIn(studioConf.lengthComp, -30, 30, 0.1);
  const remote = h('select', {}, h('option', { value: 'off' }, tr('Vypnuto (tlačítko na tiskárně)')), h('option', { value: 'once' }, tr('Zapnuto – 1 výtisk')), h('option', { value: 'loop' }, tr('Zapnuto – opakovaně (série)'))) as HTMLSelectElement;
  remote.value = studioConf.remote || 'off';
  const remoteT = numIn(studioConf.remoteT || 60, 5, 600, 5);
  const measured = h('input', { type: 'number', step: 0.5, min: 50, max: 150, placeholder: tr('např. 97'), inputmode: 'decimal' }) as HTMLInputElement;
  const calcHint = h('div', { class: 'set-h' }, tr('Vytiskni měřicí pás, změř vzdálenost značek 0 až 100 a zadej ji sem.'));
  measured.addEventListener('input', () => {
    const m = parseFloat(measured.value.replace(',', '.'));
    if (!(m > 50 && m < 150)) { calcHint.textContent = tr('Zadej naměřenou délku v mm (značky 0–100).'); return; }
    // měřítko bylo vytištěno se stávající kompenzací → nový faktor = starý × 100 / naměřeno
    const old = 1 + (+comp.value || 0) / 100;
    const nc = Math.round((old * 100 / m - 1) * 1000) / 10;
    comp.value = String(nc);
    calcHint.textContent = tr('Naměřeno {0} mm → kompenzace {1} % (ulož)', m, (nc > 0 ? '+' : '') + nc);
  });

  const save = async () => {
    const na: AppConf = {
      density: +density.value, c_cali: +cC.value, m_cali: +cM.value, y_cali: +cY.value,
      invert: +invert.value, c_order: +order.value, c_width: +width.value, dpi_step: +dpi.value,
    };
    const nd: DevConf = { buzzer: +buzzer.value, pos_cali: +pos.value, space: +space.value, strength: +strength.value };
    try {
      const ok1 = await setAppConf(na);
      const ok2 = await setDevConf(nd);
      if (!ok1 || !ok2) throw new Error(tr('tiskárna nepotvrdila'));
      appConf = na;
      const nc = Math.max(-30, Math.min(30, parseFloat(comp.value.replace(',', '.')) || 0));
      const nr = remote.value as StudioConf['remote'];
      const nt = Math.max(5, Math.min(600, Math.round(+remoteT.value || 60)));
      if (nc !== studioConf.lengthComp || nr !== studioConf.remote || nt !== studioConf.remoteT) {
        studioConf = { ...studioConf, lengthComp: nc, remote: nr, remoteT: nt };
        window.dispatchEvent(new Event('studioconf'));
        try { await setStudioConf(studioConf); } catch { toast(tr('Kompenzaci jsem uložil jen v tomto prohlížeči'), 'err'); }
      }
      toast(tr('Nastavení uloženo do tiskárny'), 'ok');
      return true;
    } catch (e: any) {
      toast(tr('Uložení selhalo: ') + e.message, 'err');
      return false;
    }
  };

  body.innerHTML = '';
  body.append(
    h('h3', {}, tr('Kazeta a barvy')),
    field(tr('Šířka čipu kazety'), tr('Špatně nastavená = barvy posunuté o ~0,5 mm'), width),
    field(tr('Pořadí barev'), tr('Prohozená purpurová a žlutá → přepni'), order),
    field(tr('Kalibrace C / M / Y'), tr('255 = plná síla, ubráním se zeslabí barva'), h('div', { class: 'cmy' }, cC, cM, cY)),
    h('h3', {}, tr('Tisk')),
    field(tr('Hustota (globální)'), tr('Násobí se sytostí v projektu, výchozí 80'), density),
    field(tr('Rozlišení'), '', dpi),
    field(tr('Zrcadlit'), tr('Pro tisk opačným směrem'), invert),
    h('h3', {}, tr('Délka tisku')),
    field(tr('Kompenzace délky'), tr('Tisk vychází kratší (rychlé tažení) → kladné %, delší → záporné. Natahuje jen ve směru tisku.'), h('div', { class: 'unitin' }, comp, h('span', {}, '%'))),
    field(tr('Naměřená délka měřítka'), '', h('div', { class: 'unitin' }, measured, h('span', {}, 'mm'))),
    calcHint,
    h('div', { class: 'modal-actions', style: 'justify-content:flex-start;margin-top:4px' },
      h('button', { onclick: async () => { if (!(await save())) return; close(); await sendTest(rulerProject(), tr('Měřicí pás je v tiskárně – vytiskni ho, změř 0–100 a zadej v Nastavení')); } }, tr('Uložit a odeslat měřicí pás 100 mm'))),
    h('h3', {}, tr('Spuštění tisku')),
    field(tr('Vzdálené spuštění'), tr('Tisk se spustí z aplikace, tlačítko na tiskárně není potřeba. Po odeslání (nebo tlačítkem ▶) tiskárna čeká na pohyb.'), remote),
    field(tr('Čekat na pohyb'), tr('Pak se připravení samo zruší'), h('div', { class: 'unitin' }, remoteT, h('span', {}, 's'))),
    h('h3', {}, tr('Hlava a pohyb')),
    field(tr('Síla výstřiku'), tr('Výchozí 20'), strength),
    field(tr('Kalibrace polohy'), tr('Posun začátku tisku, výchozí 0'), pos),
    field(tr('Mezera'), tr('Výchozí −20'), space),
    field(tr('Bzučák'), '', buzzer),
    h('div', { class: 'modal-actions' },
      h('button', {
        onclick: async () => {
          if (!(await save())) return;
          close();
          await sendTest(testPatternProject(), tr('Testovací obrazec je v tiskárně – stiskni tlačítko a táhni'));
        },
      }, tr('Uložit a odeslat test')),
      h('a', { class: 'btn', href: '/', target: '_blank' }, tr('Původní aplikace')),
      h('button', { class: 'primary', onclick: async () => { if (await save()) close(); } }, tr('Uložit')),
    ),
  );
}
