// The window for a projector or screen sharing. It mirrors the host's game in this
// browser, and is only ever sent what the audience may see.

import { h, keepAwake, rich, section, toast, typing } from '../ui.js';
import { byId, countdown, headline, listed, playerStats, scoresheet, signed, winner } from './scoring.js';

export async function audienceView(page, id) {
  document.title = 'Audience | Funes';
  let s = null;
  const scores = h('div.scores'), text = h('div.audience-text'), status = h('div.audience-status'), sheet = h('section.sheet-box');
  const waiting = h('div.blank', h('h1', 'Waiting for the host'), h('p', 'Keep the game open in the host’s window. This one follows along.'));
  // Full screen hides the browser's own bars on a projector. F does the same.
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => toast('This browser would not go full screen. Try F11.'));
  };
  const fullButton = h('button.quiet.full-screen', { onclick: (e) => { e.currentTarget.blur(); full(); } }, 'Full screen ', h('kbd', 'F'));
  const onFull = () => { fullButton.hidden = Boolean(document.fullscreenElement); };
  const keys = (e) => { if (!typing(e) && !e.repeat && e.key.toLowerCase() === 'f') { e.preventDefault(); full(); } };
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('keydown', keys);
  const screen = h('div.audience-screen', fullButton, scores, text, status, sheet);

  const drawScores = section(scores, (teams, score) => teams.map((t, k) => h('div', { class: `team-${k}` }, h('span', t.name), h('strong', String(score[k])))));
  const drawText = section(text, (phase, title, tossup, bonus, note) => {
    if (phase === 'lobby') return h('h1', 'The game is about to start');
    if (phase === 'over') return [h('h1', winner(s)), h('p.meta', s.title), playerStats(s)];
    const out = [h('p.meta', title)];
    if (tossup.words.length && phase !== 'bonus') {
      const p = h('p');
      for (const w of tossup.words) p.append(rich('span.word', w), ' ');
      out.push(h('div.reading', p));
    }
    if (tossup.answer) out.push(h('p.answer', h('span.label', 'Answer: '), rich('span.line', tossup.answer)));
    if (note) out.push(h('p.status', note));
    if (bonus) {
      out.push(h('div.bonus', { class: `team-${bonus.team}` }, h('h2', `Bonus for ${s.teams[bonus.team].name}`), bonus.leadin ? rich('p.leadin', bonus.leadin) : null,
        bonus.parts.map((p, k) => (p === null && bonus.answers[k] === null ? null : h('div.part',
          h('p.question', h('span.label', '[10] '), p === null ? `Part ${k + 1}` : rich('span', p)),
          bonus.answers[k] === null ? null : h('p.answer', h('span.label', 'Answer: '), rich('span.line', bonus.answers[k])),
          bonus.marks[k] === null ? null : h('p.verdict', { class: bonus.marks[k] ? 'right' : 'wrong' }, bonus.marks[k] ? '10 points' : 'No points'))))));
    }
    return out;
  });
  const drawStatus = section(status, (phase, who, team, locked) => {
    if (phase === 'buzzed') return h('div.buzzed-in', h('span.big', who), who === s.teams[team].name ? null : h('span', s.teams[team].name), countdown());
    if (phase === 'finished') return [h('p', 'Time to buzz'), countdown()];
    if (locked) return h('p.meta', `${locked} can still answer`);
    return null;
  });
  const drawSheet = section(sheet, (shown) => (shown ? [h('h2', 'Scoresheet'), scoresheet(s)] : null));

  const channel = new BroadcastChannel(`funes-game-${id}`);
  channel.onmessage = ({ data: next }) => {
    if (next === 'hello') return;
    if (next.next) { location.hash = `#/game/${next.next}/audience`; return; }
    if (next === 'closed') { page.replaceChildren(waiting); return; }
    s = next;
    if (!screen.isConnected) page.replaceChildren(screen);
    const last = s.phase === 'done' ? s.attempts.filter((a) => a.points).map((a) => `${byId(s, a.player)?.name ?? 'Player'} ${signed(a.points)}`).join(', ') || 'Nobody got it' : '';
    scores.dataset.teams = s.teams.length;
    drawScores(s.teams, s.score);
    drawText(['over', 'lobby', 'bonus'].includes(s.phase) ? s.phase : 'play', s.phase === 'lobby' || s.phase === 'over' ? '' : headline(s), s.phase === 'over' ? null : s.tossup, s.phase === 'over' ? null : s.bonus, s.halftime ? `${last}. Halftime.` : last);
    drawStatus(s.phase, s.buzz ? byId(s, s.buzz.player)?.name ?? 'Player' : '', s.buzz?.team ?? 0, s.phase === 'reading' && s.lockedOut.length ? listed(s.teams.filter((_, k) => !s.lockedOut.includes(k)).map((t) => t.name)) : '');
    drawSheet(s.phase === 'over' ? [s.results, s.teams] : null);
  };

  page.classList.add('wide');
  page.replaceChildren(waiting);
  channel.postMessage('hello');
  const awake = keepAwake();
  return () => {
    awake();
    channel.close();
    document.removeEventListener('fullscreenchange', onFull);
    document.removeEventListener('keydown', keys);
  };
}
