// Stav aplikace + historie (zpět/znovu) + automatické ukládání do IndexedDB
import { Job, Obj, Project, newProject } from './model';

type Kind = 'project' | 'job' | 'objects' | 'selection' | 'dirty' | 'meta';
type Listener = (k: Kind) => void;

export const store = {
  project: newProject() as Project,
  jobId: '' as string,
  selected: [] as string[],
  dirty: false,
  savedTo: '' as '' | 'printer' | 'local',
};
store.jobId = store.project.jobs[0].id;

const listeners: Listener[] = [];
export function on(fn: Listener) { listeners.push(fn); }
export function emit(k: Kind) { for (const l of listeners) l(k); }

export function job(): Job {
  let j = store.project.jobs.find(j => j.id === store.jobId);
  if (!j) { j = store.project.jobs[0]; store.jobId = j.id; }
  return j;
}

export function findObj(id: string): Obj | undefined {
  return job().objects.find(o => o.id === id);
}

export function selectedObjs(): Obj[] {
  const j = job();
  return store.selected.map(id => j.objects.find(o => o.id === id)).filter(Boolean) as Obj[];
}

export function select(ids: string[]) {
  store.selected = ids;
  emit('selection');
}

// ---------- historie ----------
const undoStack: string[] = [];
const redoStack: string[] = [];
const MAX_HIST = 120;

function snapshot(): string {
  const { assets, updated, ...rest } = store.project;
  return JSON.stringify({ p: rest, jobId: store.jobId });
}

let lastSnap = '';
export function resetHistory() {
  undoStack.length = 0; redoStack.length = 0;
  lastSnap = snapshot();
}

/** Zapíše aktuální stav do historie (volat po každé změně modelu). */
export function commit() {
  const s = snapshot();
  if (s === lastSnap) return;
  undoStack.push(lastSnap);
  if (undoStack.length > MAX_HIST) undoStack.shift();
  redoStack.length = 0;
  lastSnap = s;
  store.project.updated = Date.now();
  store.dirty = true;
  emit('dirty');
  scheduleAutosave();
}

let commitTimer = 0;
/** Zpožděný commit (pro posuvníky a psaní). */
export function commitSoon(ms = 400) {
  clearTimeout(commitTimer);
  commitTimer = window.setTimeout(commit, ms);
}

function restore(s: string) {
  const { p, jobId } = JSON.parse(s);
  store.project = { ...p, assets: store.project.assets, updated: Date.now() };
  store.jobId = jobId;
  store.selected = store.selected.filter(id => job().objects.some(o => o.id === id));
  lastSnap = s;
  emit('project');
  scheduleAutosave();
}

export function undo() {
  clearTimeout(commitTimer); commit();
  const s = undoStack.pop();
  if (!s) return;
  redoStack.push(lastSnap);
  restore(s);
}

export function redo() {
  const s = redoStack.pop();
  if (!s) return;
  undoStack.push(lastSnap);
  restore(s);
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// ---------- IndexedDB ----------
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('princube-studio', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv').objectStore('kv').get(key);
    t.onsuccess = () => res(t.result as T);
    t.onerror = () => rej(t.error);
  });
}

export async function idbSet(key: string, val: unknown): Promise<void> {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(val, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

let autosaveTimer = 0;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    idbSet('current', JSON.stringify(store.project)).catch(() => { /* plné úložiště apod. */ });
  }, 800);
}

/** Odstraní assety, které už žádný objekt nepoužívá. */
export function pruneAssets(p: Project) {
  const used = new Set<string>();
  for (const j of p.jobs) for (const o of j.objects) if (o.type === 'image') used.add(o.asset);
  for (const k of Object.keys(p.assets)) if (!used.has(k)) delete p.assets[k];
}

export function loadProject(p: Project) {
  store.project = p;
  store.jobId = p.jobs[0]?.id ?? '';
  store.selected = [];
  store.dirty = false;
  resetHistory();
  emit('project');
  scheduleAutosave();
}

resetHistory();
