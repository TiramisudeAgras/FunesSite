import { act, count, data, h, toast } from '../ui.js';

const TOURNAMENTS = ['Fall', 'Winter', 'Regionals', 'Nationals'];
const LEVELS = {
  1: 'Middle school', 2: 'Easy high school', 3: 'Regular high school', 4: 'Hard high school', 5: 'National high school',
  6: 'Easy college', 7: 'Medium college', 8: 'Regionals college', 9: 'Nationals college', 10: 'Open',
};
const setLink = (name) => `#/set/${encodeURIComponent(name)}`;

export async function archiveView(page) {
  const sets = await data.sets();
  const acf = new Map(sets.map((s) => [s.name, s]));
  const years = [...new Set(sets.filter((s) => /^\d{4} ACF (Fall|Winter|Regionals|Nationals)$/.test(s.name)).map((s) => s.year))].sort((a, b) => b - a);

  const grid = h('table.seasons',
    h('thead', h('tr', h('th', { scope: 'col' }, 'Year'), TOURNAMENTS.map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', years.map((year) => h('tr', h('th', { scope: 'row' }, String(year)), TOURNAMENTS.map((t) => {
      const set = acf.get(`${year} ACF ${t}`);
      return h('td', set
        ? h('a', { href: setLink(set.name), 'aria-label': `${set.name}, ${count(set.packets, 'packet')}` }, h('span.n', String(set.packets)), h('span.unit', ' packets'))
        : h('span.none', { 'aria-label': 'Not in the archive' }, '–'));
    })))));

  const others = sets.filter((s) => !TOURNAMENTS.some((t) => s.name === `${s.year} ACF ${t}`));
  const results = h('div');
  const search = h('input', { type: 'search', id: 'set-search', placeholder: 'Penn Bowl, 2024, PACE…', oninput: draw });
  function draw() {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = others.filter((s) => terms.every((t) => s.name.toLowerCase().includes(t)));
    const shown = found.slice(0, terms.length ? 60 : 12);
    results.replaceChildren(
      found.length
        ? h('ul.set-list', shown.map((s) => h('li', h('a', { href: setLink(s.name) }, s.name),
          h('span.meta', [LEVELS[s.difficulty], count(s.packets, 'packet')].filter(Boolean).join(', ')))))
        : h('p.empty', 'No set matches that. Try the tournament’s name or a year.'),
      found.length > shown.length ? h('p.meta', `Showing ${shown.length} of ${found.length}. Search to narrow the list.`) : '',
    );
  }
  draw();

  page.replaceChildren(
    h('div.intro',
      h('h1', 'Pick a packet, then play it'),
      h('p', 'Open any ACF set to practice alone or host a game. Funes keeps score and remembers every packet you open.')),
    h('section', { 'aria-labelledby': 'acf-h' }, h('h2', { id: 'acf-h' }, 'ACF tournaments'), h('div.scroll', grid)),
    h('section', { 'aria-labelledby': 'other-h' },
      h('div.section-head', h('h2', { id: 'other-h' }, 'Other sets'), h('label.search', { for: 'set-search' }, 'Search ', search)),
      results),
  );
}

export async function setView(page, name) {
  const set = await data.set(name);
  document.title = `${set.name} | Funes`;
  const rows = h('ol.packet-list');
  const status = h('span.meta', { role: 'status' });
  let stopped = false;

  const draw = () => rows.replaceChildren(...Array.from({ length: set.packets }, (_, k) => {
    const n = k + 1;
    return h('li', h('span.num', String(n)),
      h('a.grow', { href: `${setLink(set.name)}/${n}` }, set.saved[n] ?? `Packet ${n}`),
      h('a.quiet', { href: `${setLink(set.name)}/${n}/practice`, 'aria-label': `Practice packet ${n}` }, 'Practice'));
  }));
  draw();

  const savedCount = () => Object.keys(set.saved).length;
  const saveAll = h('button', {
    onclick: act(async () => {
      for (let n = 1; n <= set.packets && !stopped; n++) {
        if (set.saved[n]) continue;
        status.textContent = `Saving ${n} of ${set.packets}…`;
        const p = await data.archivePacket(set.name, n).catch((e) => { status.textContent = ''; throw e; });
        set.saved[n] = p.label;
        draw();
      }
      if (stopped) return;
      status.textContent = '';
      saveAll.hidden = true;
      toast('Every packet in this set is saved and works offline.');
    }),
  }, 'Save whole set');
  saveAll.hidden = savedCount() >= set.packets;

  page.replaceChildren(
    h('a.back', { href: '#/' }, 'Archive'),
    h('div.title-row', h('div', h('h1', set.name),
      h('p.meta', [LEVELS[set.difficulty], count(set.packets, 'packet'), count(set.tossups, 'tossup'), count(set.bonuses, 'bonus', 'bonuses')].filter(Boolean).join(', '))),
    h('div.actions', status, saveAll)),
    rows,
  );
  return () => { stopped = true; };
}
