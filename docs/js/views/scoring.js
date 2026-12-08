// Pieces shared by the host's console and the audience window.

import { h } from '../ui.js';

export const byId = (s, id) => s.players.find((p) => p.id === id);
export const bonusPoints = (b) => (b ? b.parts.filter(Boolean).length * 10 : 0);
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const headline = (s) => (s.overtime ? `Sudden death, tossup ${s.index + 1}` : `Tossup ${s.index + 1} of ${s.regulation}`);
export const countdown = () => h('div.countdown', { style: '--time:5s', 'aria-hidden': 'true' });

/** "A", "A and B", "A, B and C" */
export const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function winner({ score, teams, leaders }) {
  const ranked = [...score].sort((a, b) => b - a);
  if (leaders.length > 1) return `${listed(leaders.map((k) => teams[k].name))} tied at ${ranked[0]}`;
  return `${teams[leaders[0]].name} wins${ranked.length === 2 ? `, ${ranked.join(' to ')}` : ` with ${ranked[0]}`}`;
}

export function playerLine(results, id) {
  const tries = results.flatMap((r) => r.attempts).filter((a) => a.player === id);
  return { tens: tries.filter((a) => a.points === 10).length, negs: tries.filter((a) => a.points < 0).length };
}

export function scoresheet(s) {
  if (!s.results.length) return h('p.meta', 'The scoresheet fills in as you play.');
  const running = s.teams.map(() => 0);
  const columns = s.tossupsOnly ? ['Tossup', 'Total'] : ['Tossup', 'Bonus', 'Total'];
  const names = (r, k) => r.attempts.filter((a) => a.team === k && a.points).map((a) => `${byId(s, a.player)?.name ?? 'Player'} ${signed(a.points)}`).join(', ');
  return h('div.scroll', h('table.sheet',
    h('thead',
      h('tr', h('td'), s.teams.map((t, k) => h('th', { scope: 'colgroup', colspan: columns.length, class: `team-${k} start` }, t.name))),
      h('tr', h('th', { scope: 'col' }, '#'), s.teams.map(() => columns.map((x, i) => h('th', { scope: 'col', class: i ? '' : 'start' }, x))))),
    h('tbody', s.results.map((r) => h('tr', h('th', { scope: 'row' }, String(r.index + 1)), s.teams.map((_, k) => {
      const b = r.bonus?.team === k ? bonusPoints(r.bonus) : null;
      const before = running[k];
      running[k] += r.attempts.filter((a) => a.team === k).reduce((n, a) => n + a.points, 0) + (b ?? 0);
      return [h('td.start', names(r, k)), s.tossupsOnly ? null : h('td', b === null ? '' : String(b)), h('td.total', running[k] === before && b === null ? '' : String(running[k]))];
    }))))));
}

export function playerStats(s) {
  const bonuses = s.teams.map((_, k) => s.results.filter((r) => r.bonus?.team === k).map((r) => bonusPoints(r.bonus)));
  const line = (p) => playerLine(s.results, p.id);
  const order = s.teams.map((_, k) => k).sort((a, b) => s.score[b] - s.score[a]);
  return h('div.final-stats', order.map((k) => h('div', { class: `team-${k}` },
    h('h3', `${s.teams[k].name}, ${s.score[k]}`),
    s.tossupsOnly ? null : h('p.meta', bonuses[k].length ? `${(bonuses[k].reduce((a, b) => a + b, 0) / bonuses[k].length).toFixed(1)} points per bonus` : 'No bonuses heard'),
    h('ul', s.players.filter((p) => p.team === k && (p.active || line(p).tens || line(p).negs)).map((p) => {
      const { tens, negs } = line(p);
      return h('li', `${p.name}: ${tens} correct, ${negs === 1 ? '1 neg' : `${negs} negs`}`);
    })))));
}
