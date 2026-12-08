// Routes the address to a view. A view fills `main` and may return a cleanup function.

import { h } from './ui.js';
import { aboutView } from './views/about.js';
import { archiveView, setView } from './views/archive.js';
import { audienceView } from './views/audience.js';
import { editorView, packetsView } from './views/editor.js';
import { gamesView, hostView } from './views/game.js';
import { guideView } from './views/guide.js';
import { packetView } from './views/packet.js';
import { practiceView, progressView } from './views/practice.js';

const routes = [
  [/^$/, archiveView, 'archive', 'Archive'],
  [/^set\/([^/]+)$/, (m, set) => setView(m, set), 'archive'],
  [/^set\/([^/]+)\/(\d+)$/, (m, set, n) => packetView(m, { set, number: Number(n) }), 'archive'],
  [/^set\/([^/]+)\/(\d+)\/practice$/, (m, set, n) => practiceView(m, { set, number: Number(n) }), 'archive'],
  [/^packets$/, packetsView, 'packets', 'My packets'],
  [/^packet\/(\w+)$/, (m, id) => packetView(m, { id }), 'packets'],
  [/^packet\/(\w+)\/edit$/, (m, id) => editorView(m, id), 'packets'],
  [/^packet\/(\w+)\/practice$/, (m, id) => practiceView(m, { id }), 'packets'],
  [/^games$/, gamesView, 'games', 'Games'],
  [/^game\/(\w+)$/, (m, id) => hostView(m, id), 'games'],
  [/^game\/(\w+)\/audience$/, (m, id) => audienceView(m, id), 'audience'],
  [/^progress$/, progressView, 'progress', 'Progress'],
  [/^how-to-host$/, guideView, 'guide', 'How to host'],
  [/^about$/, aboutView, 'about', 'About Funes'],
];

const main = document.getElementById('main');
let cleanup = null;
let visit = 0;

async function navigate() {
  const path = location.hash.replace(/^#\/?/, '');
  const mine = ++visit;
  cleanup?.();
  cleanup = null;

  // Each visit draws into its own element, so a slow earlier page cannot overwrite a later one.
  const page = h('div.page', h('p.loading', 'Loading…'));
  main.replaceChildren(page);
  window.scrollTo(0, 0);

  const match = routes.map((r) => [r, r[0].exec(path)]).find(([, m]) => m);
  const [route, params] = match ?? [];
  document.body.dataset.section = route?.[2] ?? '';
  for (const a of document.querySelectorAll('[data-nav]')) {
    if (a.dataset.nav === route?.[2]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.title = route?.[3] ? `${route[3]} | Funes` : 'Funes';

  try {
    if (!route) throw new Error('There is no page at this address.');
    const done = await route[1](page, ...params.slice(1).map(decodeURIComponent));
    if (mine === visit) cleanup = done ?? null; else done?.();
  } catch (e) {
    if (mine !== visit) return;
    page.replaceChildren(h('div.problem', h('h1', 'That didn’t load'), h('p', e.message),
      h('div.actions', h('button', { onclick: navigate }, 'Try again'), h('a.button', { href: '#/' }, 'Go to the archive'))));
  }
}

window.addEventListener('hashchange', navigate);
navigate();

// Keeps the site working without internet once it has been opened.
navigator.serviceWorker?.register('sw.js').catch(() => {});
