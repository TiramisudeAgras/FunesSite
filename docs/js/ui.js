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

export function download(name, content) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(content)], { type: 'application/json' }));
  h('a', { href: url, download: `${name.replace(/[^\p{L}\p{N} ,()-]+/gu, '').trim() || 'packet'}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** True while the person is typing, so single-key shortcuts stay out of the way. */
export const typing = (e) => e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
