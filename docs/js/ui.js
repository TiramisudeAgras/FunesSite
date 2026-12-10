// Small helpers: building elements, messages, small settings, and shared actions.

import { createData } from './data.js';
import { db } from './db.js';
import { sanitize } from './text.js';

export const data = createData(db);

/** h('button.primary', { onclick }, 'Label') */
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.classList.add(...v.split(' ').filter(Boolean));
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on') || k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** An element holding question text, limited to simple formatting tags. */
export function rich(spec, html) {
  const el = h(spec);
  el.innerHTML = sanitize(html);
  return el;
}

/** Redraw an element only when the values it depends on change, so clicks are never lost mid-press. */
export function section(el, build) {
  let last;
  return (...inputs) => {
    const key = JSON.stringify(inputs);
    if (key === last) return;
    last = key;
    el.replaceChildren(...[build(...inputs)].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  };
}

/** Small settings and practice results. Packets and games live in the database. */
export const store = {
  get(key, fallback = null) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast('This browser is not saving data, so progress will be lost when you leave.'); } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* nothing saved */ } },
};

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 4500);
}

/** Wrap an async click handler: disable the button meanwhile, show any error. */
export const act = (fn) => async (event) => {
  event?.preventDefault?.();
  const button = event?.currentTarget instanceof HTMLButtonElement ? event.currentTarget : event?.submitter;
  if (button) button.disabled = true;
  try { await fn(event); } catch (e) { toast(e.message); } finally { if (button) button.disabled = false; }
};

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// A packet is referred to either by archive set and number, or by its own id.
export const refPath = (ref) => (ref.id ? `packet/${ref.id}` : `set/${encodeURIComponent(ref.set)}/${ref.number}`);

export async function hostGame(ref, previous) {
  const game = await data.games.create(ref, previous);
  // Ask the browser not to clear this site's data when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  location.hash = `#/game/${game.id}`;
}

/** Hand the person a file to save. */
export function saveFile(name, text, ext = 'json', type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: `${name.replace(/[^\p{L}\p{N} ,()-]+/gu, '').trim() || 'funes'}.${ext}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const download = (name, content) => saveFile(name || 'packet', JSON.stringify(content));

/** A spreadsheet file. The byte-order mark makes Excel read accents correctly. */
export function saveCSV(name, rows) {
  const cell = (v) => {
    if (typeof v === 'number') return String(v);
    let text = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // never let a spreadsheet run a name as a formula
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  saveFile(name, `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`, 'csv', 'text/csv;charset=utf-8');
}

export async function copyText(text, done = 'Copied. Paste it wherever you like.') {
  try {
    await navigator.clipboard.writeText(text);
    return toast(done);
  } catch { /* not allowed, or the page isn't on https: try the older way */ }
  const box = h('textarea', { readonly: true, style: 'position:fixed;top:0;left:0;opacity:0' }, text);
  document.body.append(box);
  box.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* nothing more to try */ }
  box.remove();
  toast(copied ? done : 'This browser would not copy. Try “Save as spreadsheet” instead.');
}

/** Keep the screen on while a game is open, so a laptop or tablet doesn't dim mid-tossup. */
export function keepAwake() {
  let lock = null, stopped = false;
  const ask = async () => {
    if (stopped || lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try {
      const got = await navigator.wakeLock.request('screen');
      if (stopped) { got.release().catch(() => {}); return; }
      lock = got;
      lock.addEventListener('release', () => { lock = null; });
    } catch { /* low battery, or not allowed: the screen just behaves as usual */ }
  };
  document.addEventListener('visibilitychange', ask);
  ask();
  return () => { stopped = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
}

/** True while the person is typing, so single-key shortcuts stay out of the way. */
export const typing = (e) => e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
