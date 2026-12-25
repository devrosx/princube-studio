// Jednoduchá lokalizace: klíčem je český text, překlady v ./locales/*.ts.
// tr('Odesláno {0} úloh', n) – {0}, {1}… se nahradí argumenty.
import { EN } from './locales/en';

export type Lang = 'cs' | 'en';
const LS = 'princube-lang';

function detect(): Lang {
  try {
    const s = localStorage.getItem(LS);
    if (s === 'cs' || s === 'en') return s;
  } catch { /* */ }
  const n = (navigator.languages?.[0] || navigator.language || 'en').toLowerCase();
  return n.startsWith('cs') || n.startsWith('sk') ? 'cs' : 'en';
}

export const lang: Lang = detect();
export const locale = lang === 'cs' ? 'cs-CZ' : 'en-GB';
document.documentElement.lang = lang;

const missing = new Set<string>();
export function tr(s: string, ...args: (string | number)[]): string {
  let r = s;
  if (lang === 'en') {
    const e = EN[s];
    if (e !== undefined) r = e;
    else if (!missing.has(s)) { missing.add(s); (window as any).__i18nMissing = [...missing]; }
  }
  for (let i = 0; i < args.length; i++) r = r.split(`{${i}}`).join(String(args[i]));
  return r;
}

/** Desetinné číslo podle jazyka (čárka / tečka). */
export const num = (v: number, d = 1) => (lang === 'cs' ? v.toFixed(d).replace('.', ',') : v.toFixed(d));

export function setLang(l: Lang) {
  try { localStorage.setItem(LS, l); } catch { /* */ }
  location.reload();
}
