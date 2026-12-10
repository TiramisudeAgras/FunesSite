// Pieces shared by the host's console and the audience window.

import { buzzPoints, tossupsHeard } from '../game.js';
import { h } from '../ui.js';

export const byId = (s, id) => s.players.find((p) => p.id === id);
export const bonusPoints = (b) => (b ? b.parts.filter(Boolean).length * 10 : 0);
const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
export const asPercent = (x) => (x === null ? '' : `${Math.round(x * 100)}%`);
/** Points per 20 tossups heard, the usual quiz bowl measure for comparing players. */
export const per20 = (points, heard) => (heard ? Number(((points * 20) / heard).toFixed(1)) : null);
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const headline = (s) => (s.overtime ? `Sudden death, tossup ${s.gameIndex + 1}` : `Tossup ${s.gameIndex + 1} of ${s.regulation}`);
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

/** The scoresheet as data: per tossup and team, who scored, the bonus and the running total. */
export function sheetRows(s) {
  const running = s.teams.map(() => 0);
  return s.results.map((r) => s.teams.map((_, k) => {
    const bonus = r.bonus?.team === k ? bonusPoints(r.bonus) : null;
    const before = running[k];
    running[k] += r.attempts.filter((a) => a.team === k).reduce((n, a) => n + a.points, 0) + (bonus ?? 0);
    const names = r.attempts.filter((a) => a.team === k && a.points).map((a) => `${byId(s, a.player)?.name ?? 'Player'} ${signed(a.points)}`).join(', ');
    return { names, bonus, running: running[k], total: running[k] === before && bonus === null ? null : running[k] };
  }));
}

export function scoresheet(s) {
  if (!s.results.length) return h('p.meta', 'The scoresheet fills in as you play.');
  const columns = s.tossupsOnly ? ['Tossup', 'Total'] : ['Tossup', 'Bonus', 'Total'];
  return h('div.scroll', h('table.sheet',
    h('thead',
      h('tr', h('td'), s.teams.map((t, k) => h('th', { scope: 'colgroup', colspan: columns.length, class: `team-${k} start` }, t.name))),
      h('tr', h('th', { scope: 'col' }, '#'), s.teams.map(() => columns.map((x, i) => h('th', { scope: 'col', class: i ? '' : 'start' }, x))))),
    h('tbody', sheetRows(s).map((row, n) => h('tr', h('th', { scope: 'row' }, String(n + 1)), row.map((c) => [
      h('td.start', c.names), s.tossupsOnly ? null : h('td', c.bonus === null ? '' : String(c.bonus)), h('td.total', c.total === null ? '' : String(c.total))]))))));
}

/** Per player: tossups heard, correct answers, negs, tossup points and average buzz point. */
export function playerTable(s) {
  return s.players.flatMap((p) => {
    const { tens, negs } = playerLine(s.results, p.id);
    if (!p.active && !tens && !negs) return [];
    return [{ name: p.name, k: p.team, team: s.teams[p.team]?.name ?? '', heard: tossupsHeard(s.results, p), tens, negs, points: tens * 10 - negs * 5, buzz: average(buzzPoints(s.results, p.id)) }];
  });
}

const perBonus = (s, k) => {
  const heard = s.results.filter((r) => r.bonus?.team === k);
  return heard.length ? heard.reduce((n, r) => n + bonusPoints(r.bonus), 0) / heard.length : null;
};

/** A spreadsheet of the game: the scoresheet, then each player's line. */
export function sheetCSV(s, title) {
  const cols = s.tossupsOnly ? ['tossup', 'total'] : ['tossup', 'bonus', 'total'];
  const rows = [[title], [], ['#', ...s.teams.flatMap((t) => cols.map((c) => `${t.name} ${c}`))]];
  sheetRows(s).forEach((row, n) => rows.push([n + 1, ...row.flatMap((c) => (s.tossupsOnly ? [c.names, c.running] : [c.names, c.bonus ?? '', c.running]))]));
  rows.push(['Final', ...s.teams.flatMap((_, k) => (s.tossupsOnly ? ['', s.score[k]] : ['', '', s.score[k]]))]);
  rows.push([], ['Player', 'Team', 'Tossups heard', 'Correct', 'Negs', 'Tossup points', 'Points per 20 heard', 'Average buzz']);
  for (const p of playerTable(s)) rows.push([p.name, p.team, p.heard, p.tens, p.negs, p.points, per20(p.points, p.heard) ?? '', asPercent(p.buzz)]);
  if (!s.tossupsOnly) {
    rows.push([], ['Team', 'Bonuses heard', 'Points per bonus']);
    s.teams.forEach((t, k) => { const ppb = perBonus(s, k); rows.push([t.name, s.results.filter((r) => r.bonus?.team === k).length, ppb === null ? '' : Number(ppb.toFixed(2))]); });
  }
  return rows;
}

/** A few lines to paste in a group chat. */
export function summaryText(s, title) {
  const done = s.phase === 'over';
  const order = s.teams.map((_, k) => k).sort((a, b) => s.score[b] - s.score[a]);
  const players = playerTable(s);
  const lines = [
    done ? winner(s) : `${order.map((k) => `${s.teams[k].name} ${s.score[k]}`).join(', ')} after ${s.results.length} tossups`,
    title,
    '',
    ...order.map((k) => {
      const mine = players.filter((p) => p.k === k && p.name !== s.teams[k].name && (p.tens || p.negs));
      const ppb = s.tossupsOnly ? null : perBonus(s, k);
      const who = mine.map((p) => [p.tens ? `${p.name} ${p.tens} correct` : p.name, p.negs ? `${p.negs} neg${p.negs > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')).join('; ');
      return `${s.teams[k].name} ${s.score[k]}${who ? `: ${who}` : ''}${ppb === null ? '' : `. ${ppb.toFixed(1)} points per bonus`}`;
    }),
  ];
  return lines.join('\n');
}

export function playerStats(s) {
  const players = playerTable(s);
  const order = s.teams.map((_, k) => k).sort((a, b) => s.score[b] - s.score[a]);
  return h('div.final-stats', order.map((k) => {
    const ppb = perBonus(s, k);
    return h('div', { class: `team-${k}` },
      h('h3', `${s.teams[k].name}, ${s.score[k]}`),
      s.tossupsOnly ? null : h('p.meta', ppb === null ? 'No bonuses heard' : `${ppb.toFixed(1)} points per bonus`),
      h('ul', players.filter((p) => p.k === k).map((p) => {
        // Tossups heard only matter when someone sat out part of the game.
        const extra = [p.heard < s.results.length ? `heard ${p.heard} of ${s.results.length}` : '', p.buzz === null ? '' : `buzzed at ${asPercent(p.buzz)}`].filter(Boolean).join(', ');
        return h('li', `${p.name}: ${p.tens} correct, ${p.negs === 1 ? '1 neg' : `${p.negs} negs`}`, extra ? h('span.meta', ` (${extra})`) : null);
      })));
  }));
}
