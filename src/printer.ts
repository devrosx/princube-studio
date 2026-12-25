import { tr } from './i18n';
// Komunikace s tiskárnou PrinCube (stock CGI /cgi-bin/cmd a /cgi-bin/upload + vlastní /cgi-bin/prj)

export interface DevInfo {
  id: string;
  printing: boolean;   // st == 1
  job: number;         // i – právě tištěná úloha
  bat: number;         // %
  charging: boolean;   // dc == 1
  iqc: number;
  ver: string;
  raw: string;
}

export interface AppConf {
  density: number;     // globální hustota 1–100
  c_cali: number; m_cali: number; y_cali: number; // 0–255
  invert: number;      // 0/1
  c_order: number;     // 0 = CMY, 1 = CYM
  c_width: number;     // 0 = nový čip 4,4 mm, 1 = starý 4,9 mm
  dpi_step: number;    // 1 = 1200, 2 = 600, 4 = 300 dpi
}

export interface DevConf {
  space: number;
  pos_cali: number;
  buzzer: number;
  strength: number;
}

export const DEF_APP_CONF: AppConf = { density: 80, c_cali: 255, m_cali: 255, y_cali: 255, invert: 0, c_order: 0, c_width: 0, dpi_step: 2 };
export const DEF_DEV_CONF: DevConf = { space: -20, pos_cali: 0, buzzer: 1, strength: 20 };

async function fetchTimeout(url: string, init: RequestInit = {}, ms = 4000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' });
  } finally {
    clearTimeout(t);
  }
}

async function cmd(name: string, extra: Record<string, string> = {}, body?: Record<string, string>, ms = 4000): Promise<any> {
  const q = new URLSearchParams({ cmd: name, ...extra });
  const init: RequestInit = {};
  if (body) {
    init.method = 'POST';
    init.body = new URLSearchParams(body).toString();
    init.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  }
  const r = await fetchTimeout(`/cgi-bin/cmd?${q}`, init, ms);
  return r.json();
}

function parseKV(s: string, sepPair: string, sepKV: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const part of s.split(sepPair)) {
    const i = part.indexOf(sepKV);
    if (i > 0) o[part.slice(0, i).trim()] = part.slice(i + sepKV.length).trim();
  }
  return o;
}

export async function getInfo(): Promise<DevInfo | null> {
  try {
    const r = await cmd('get_info', {}, undefined, 2500);
    if (!r || typeof r.info !== 'string' || !r.info.startsWith('mb: ')) return null;
    const o = parseKV(r.info, ', ', ': ');
    return {
      id: o.mb, printing: o.st === '1', job: Number(o.i), bat: Number(o.bat),
      charging: o.dc === '1', iqc: Number(o.iqc), ver: o.v, raw: r.info,
    };
  } catch {
    return null;
  }
}

function toNumObj<T>(s: string, def: T): T {
  const o = parseKV(s, '&', '=');
  const res: any = { ...def };
  for (const k of Object.keys(def as any)) if (o[k] !== undefined && o[k] !== '' && !isNaN(Number(o[k]))) res[k] = Number(o[k]);
  return res;
}

export async function getAppConf(): Promise<AppConf> {
  try {
    const r = await cmd('get_app_conf');
    if (r && r.app_conf) return toNumObj(r.app_conf, DEF_APP_CONF);
  } catch { /* fallthrough */ }
  return { ...DEF_APP_CONF };
}

export async function getDevConf(): Promise<DevConf> {
  try {
    const r = await cmd('get_conf');
    if (r && r.conf) return toNumObj(r.conf, DEF_DEV_CONF);
  } catch { /* fallthrough */ }
  return { ...DEF_DEV_CONF };
}

export async function setAppConf(c: AppConf): Promise<boolean> {
  const v = `density=${c.density}&c_cali=${c.c_cali}&m_cali=${c.m_cali}&y_cali=${c.y_cali}&invert=${c.invert}&c_order=${c.c_order}&c_width=${c.c_width}&dpi_step=${c.dpi_step}`;
  const r = await cmd('set_app_conf', {}, { app_conf: v });
  return r && r.status === 'ok';
}

export async function setDevConf(c: DevConf): Promise<boolean> {
  const v = `space=${c.space}&pos_cali=${c.pos_cali}&buzzer=${c.buzzer}&strength=${c.strength}`;
  const r = await cmd('set_conf', {}, { conf: v });
  return r && r.status === 'ok';
}

export async function rmUpload(): Promise<boolean> {
  const r = await cmd('rm_upload');
  return r && r.status === 'ok';
}

export async function sync(): Promise<boolean> {
  const r = await cmd('sync');
  return r && r.status === 'ok';
}

const CHUNK = 128 * 1024;

/** Nahraje data do /root/mb_ser/upload/<name> po 128 KB (stejně jako původní appka). */
export async function upload(data: Uint8Array, name: string, onProgress?: (frac: number) => void, offset = 0): Promise<void> {
  for (let i = 0; i < data.length || (i === 0 && data.length === 0); i += CHUNK) {
    const chunk = data.slice(i, i + CHUNK);
    let ok = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt++) {
      const fd = new FormData();
      fd.append('pos', String(i + offset));
      fd.append('file', new Blob([chunk]), name);
      try {
        const r = await fetchTimeout('/cgi-bin/upload', { method: 'POST', body: fd }, 8000);
        const j = await r.json();
        if (j && j.status === 'err: write error 28') throw new Error(tr('V tiskárně došlo místo'));
        ok = j && j.status === 'ok';
      } catch (e: any) {
        if (e?.message === tr('V tiskárně došlo místo')) throw e;
      }
    }
    if (!ok) throw new Error(tr('Nahrání {0} selhalo', name));
    onProgress?.(Math.min(1, (i + chunk.length) / Math.max(1, data.length)));
    if (data.length === 0) break;
  }
}

// ---------- úložiště projektů v tiskárně (vlastní CGI /cgi-bin/prj) ----------

export interface PrjMeta { id: string; name: string; mtime: number }

export async function prjAvailable(): Promise<boolean> {
  try {
    const r = await fetchTimeout('/cgi-bin/prj?cmd=ping', {}, 2500);
    const j = await r.json();
    return j && j.status === 'ok';
  } catch {
    return false;
  }
}

export async function prjList(): Promise<PrjMeta[]> {
  const r = await fetchTimeout('/cgi-bin/prj?cmd=list', {}, 5000);
  const j = await r.json();
  return (j.list || []).filter((x: any) => x && x.id).sort((a: PrjMeta, b: PrjMeta) => b.mtime - a.mtime);
}

export async function prjPutKind(id: string, kind: 'json' | 'meta' | 'png', data: Uint8Array, onProgress?: (f: number) => void) {
  if (data.length === 0) data = new Uint8Array([0x20]);
  for (let i = 0; i < data.length; i += CHUNK) {
    const chunk = data.slice(i, i + CHUNK);
    const last = i + CHUNK >= data.length ? 1 : 0;
    const r = await fetchTimeout(`/cgi-bin/prj?cmd=put&id=${encodeURIComponent(id)}&kind=${kind}&pos=${i}&last=${last}`, {
      method: 'POST', body: chunk, headers: { 'Content-Type': 'application/octet-stream' },
    }, 10000);
    const j = await r.json();
    if (!j || j.status !== 'ok') throw new Error(tr('Uložení do tiskárny selhalo ({0})', j?.status ?? tr('bez odpovědi')));
    onProgress?.(Math.min(1, (i + chunk.length) / data.length));
  }
}

export async function prjPut(meta: PrjMeta, json: string, png: Uint8Array | null, onProgress?: (f: number) => void) {
  const enc = new TextEncoder();
  await prjPutKind(meta.id, 'json', enc.encode(json), onProgress);
  if (png) await prjPutKind(meta.id, 'png', png);
  await prjPutKind(meta.id, 'meta', enc.encode(JSON.stringify(meta)));
}

export async function prjGet(id: string): Promise<string> {
  const r = await fetchTimeout(`/prj/${encodeURIComponent(id)}.json?t=${Date.now()}`, {}, 20000);
  if (!r.ok) throw new Error(tr('Projekt v tiskárně nenalezen'));
  return r.text();
}

export function prjThumbUrl(id: string, mtime: number) {
  return `/prj/${encodeURIComponent(id)}.png?t=${mtime}`;
}

export async function prjDel(id: string) {
  const r = await fetchTimeout(`/cgi-bin/prj?cmd=del&id=${encodeURIComponent(id)}`, {}, 5000);
  const j = await r.json();
  if (!j || j.status !== 'ok') throw new Error(tr('Smazání selhalo'));
}

// ---------- nastavení appky uložené v tiskárně (/prj/_studio.json), záloha v localStorage ----------
export interface StudioConf {
  lengthComp: number;                    // kompenzace délky tisku v % (+ = natáhnout)
  remote: 'off' | 'once' | 'loop';       // vzdálené spuštění tisku bez tlačítka
  remoteT: number;                       // jak dlouho čekat na pohyb (s)
}
export const DEF_STUDIO_CONF: StudioConf = { lengthComp: 0, remote: 'off', remoteT: 60 };
const LS_KEY = 'princube-studio-conf';

export async function getStudioConf(): Promise<StudioConf> {
  let local: Partial<StudioConf> = {};
  try { local = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { /* */ }
  try {
    const r = await fetchTimeout(`/prj/_studio.json?t=${Date.now()}`, {}, 3000);
    if (r.ok) {
      const c = { ...DEF_STUDIO_CONF, ...(await r.json()) };
      localStorage.setItem(LS_KEY, JSON.stringify(c));
      return c;
    }
  } catch { /* offline / bez CGI */ }
  return { ...DEF_STUDIO_CONF, ...local };
}

export async function setStudioConf(c: StudioConf): Promise<void> {
  localStorage.setItem(LS_KEY, JSON.stringify(c));
  await prjPutKind('_studio', 'json', new TextEncoder().encode(JSON.stringify(c)));
}

// ---------- vzdálené spuštění tisku (vlastní CGI /cgi-bin/remote) ----------
export interface RemoteStatus { armed: boolean; left: number; prints: number }
export async function remoteArm(mode: 'once' | 'loop', t: number): Promise<RemoteStatus | null> {
  try { return await (await fetchTimeout(`/cgi-bin/remote?cmd=arm&mode=${mode}&t=${Math.round(t)}`, {}, 4000)).json(); } catch { return null; }
}
export async function remoteDisarm(): Promise<RemoteStatus | null> {
  try { return await (await fetchTimeout('/cgi-bin/remote?cmd=disarm', {}, 4000)).json(); } catch { return null; }
}
export async function remoteStatus(): Promise<RemoteStatus | null> {
  try { return await (await fetchTimeout('/cgi-bin/remote?cmd=status', {}, 3000)).json(); } catch { return null; }
}
