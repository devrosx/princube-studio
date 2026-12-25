// Vygeneruje public/emoji/*.json z Twemoji SVG (@twemoji/svg, grafika CC-BY 4.0)
// + skupiny z emojibase-data + české názvy z CLDR (+ anglické z emojibase). Spouštět jen při aktualizaci sady.
import fs from 'node:fs';
const data = JSON.parse(fs.readFileSync('node_modules/emojibase-data/en/data.json', 'utf8'));
const cs = JSON.parse(fs.readFileSync('node_modules/cldr-annotations-modern/annotations/cs/annotations.json', 'utf8')).annotations.annotations;
let csd = {};
try { csd = JSON.parse(fs.readFileSync('node_modules/cldr-annotations-derived-modern/annotationsDerived/cs/annotations.json', 'utf8')).annotationsDerived.annotations; } catch { }
const DIR = 'node_modules/@twemoji/svg/';
const GROUPS = [
  [0, 'Smajlíci', '😀', 'Smileys'], [1, 'Lidé a gesta', '👋', 'People & gestures'], [3, 'Zvířata a příroda', '🐶', 'Animals & nature'],
  [4, 'Jídlo a pití', '🍎', 'Food & drink'], [5, 'Cestování a místa', '🚗', 'Travel & places'], [6, 'Aktivity a oslavy', '🎉', 'Activities'],
  [7, 'Předměty', '💡', 'Objects'], [8, 'Symboly', '❤️', 'Symbols'], [9, 'Vlajky', '🏁', 'Flags'],
];
const svgFor = hex => {
  const h = hex.toLowerCase();
  for (const c of [h, h.replace(/-fe0f/g, ''), h.replace(/^([0-9a-f]+)-fe0f$/, '$1')]) {
    if (fs.existsSync(DIR + c + '.svg')) return fs.readFileSync(DIR + c + '.svg', 'utf8').trim();
  }
  return null;
};
const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
fs.mkdirSync('public/emoji', { recursive: true });
const index = [];
const searchIdx = [];
let total = 0, missing = 0;
for (const [g, name, icon, nameEn] of GROUPS) {
  const items = [];
  for (const d of data.filter(x => x.group === g).sort((a, b) => a.order - b.order)) {
    const svg = svgFor(d.hexcode);
    if (!svg) { missing++; continue; }
    const a = cs[d.emoji] || cs[d.emoji.replace(/\uFE0F/g, '')] || csd[d.emoji] || csd[d.emoji.replace(/\uFE0F/g, '')];
    const n = a?.tts?.[0] || d.label;
    const k = strip([...(a?.default || []), n, d.label, ...(d.tags || [])].join(' '));
    searchIdx.push([g, items.length, n, k, d.emoji, d.label]);
    items.push({ e: d.emoji, n, k, s: svg });
  }
  const file = `g${g}.json`;
  const json = JSON.stringify(items);
  fs.writeFileSync('public/emoji/' + file, json);
  total += json.length;
  index.push({ id: g, name, nameEn, icon, file, count: items.length });
}
fs.writeFileSync('public/emoji/index.json', JSON.stringify(index));
fs.writeFileSync('public/emoji/search.json', JSON.stringify(searchIdx));
fs.writeFileSync('public/emoji/LICENSE.txt', 'Emoji grafika: Twemoji (c) Twitter, Inc. a další přispěvatelé, licence CC-BY 4.0 https://creativecommons.org/licenses/by/4.0/\nNázvy: Unicode CLDR, emojibase.\n');
console.log('groups', index.map(i => `${i.name}:${i.count}`).join(', '), 'missing', missing, 'bytes', total);
