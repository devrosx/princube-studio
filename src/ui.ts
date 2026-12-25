import { tr } from './i18n';
// Drobné UI prvky: dialog, toast
export const h = (tag: string, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
};

export function modal(title: string, body: Node, opts: { wide?: boolean; onClose?: () => void } = {}) {
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); opts.onClose?.(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'modal-back', onclick: (e: Event) => { if (e.target === back) close(); } },
    h('div', { class: 'modal' + (opts.wide ? ' wide' : '') },
      h('div', { class: 'modal-h' }, h('span', {}, title), h('button', { class: 'x', onclick: close, title: tr('Zavřít') }, '×')),
      h('div', { class: 'modal-b' }, body)));
  document.body.append(back);
  document.addEventListener('keydown', onKey);
  return close;
}

let toastTimer = 0;
export function toast(msg: string, kind: '' | 'ok' | 'err' = '', ms = 3200) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast' }); document.body.append(t); }
  t.textContent = msg;
  t.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t!.className = ''), ms);
}

export function confirmBox(msg: string, okText = 'OK'): Promise<boolean> {
  return new Promise(res => {
    let done = false;
    const finish = (v: boolean) => { if (done) return; done = true; close(); res(v); };
    const close = modal(tr('Potvrzení'), h('div', {},
      h('p', {}, msg),
      h('div', { class: 'modal-actions' },
        h('button', { onclick: () => finish(false) }, tr('Zrušit')),
        h('button', { class: 'primary', onclick: () => finish(true) }, okText))), { onClose: () => { if (!done) { done = true; res(false); } } });
  });
}

export function download(data: BlobPart, name: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name }) as HTMLAnchorElement;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
