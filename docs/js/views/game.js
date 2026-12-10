// Hosting: the list of games, and the console the host reads and scores from.

import { MAX_TEAMS } from '../game.js';
import { act, copyText, count, data, h, hostGame, keepAwake, rich, saveCSV, section, store, toast, typing } from '../ui.js';
import { asPercent, countdown, headline, listed, per20, playerLine, playerStats, scoresheet, sheetCSV, summaryText, winner } from './scoring.js';

/** Every named player across the games saved here, matched by name as typed. */
function clubStats(list) {
  const rows = new Map();
  for (const g of list) {
    if (!g.heard) continue;
    for (const p of g.players) {
      const key = p.name.toLowerCase();
      const r = rows.get(key) ?? { name: p.name, games: 0, heard: 0, tens: 0, negs: 0, buzzSum: 0, buzzN: 0 };
      r.games++; r.heard += p.heard ?? 0; r.tens += p.tens; r.negs += p.negs; r.buzzSum += p.buzzSum ?? 0; r.buzzN += p.buzzN ?? 0;
      rows.set(key, r);
    }
  }
  return [...rows.values()].map((r) => ({ ...r, points: r.tens * 10 - r.negs * 5, pp20: per20(r.tens * 10 - r.negs * 5, r.heard), buzz: r.buzzN ? r.buzzSum / r.buzzN : null }))
    .sort((a, b) => (b.pp20 ?? -Infinity) - (a.pp20 ?? -Infinity) || b.tens - a.tens || a.name.localeCompare(b.name));
}

function clubTable(list) {
  const rows = clubStats(list);
  if (!rows.length) return null;
  const head = ['Player', 'Games', 'Heard', 'Correct', 'Negs', 'Points', 'Per 20', 'Avg. buzz'];
  const cells = (r) => [r.games, r.heard, r.tens, r.negs, r.points, r.pp20 ?? '–', asPercent(r.buzz) || '–'];
  const csv = () => saveCSV('Funes player stats', [['Player', 'Games', 'Tossups heard', 'Correct', 'Negs', 'Tossup points', 'Points per 20 heard', 'Average buzz'],
    ...rows.map((r) => [r.name, r.games, r.heard, r.tens, r.negs, r.points, r.pp20 ?? '', asPercent(r.buzz)])]);
  return h('section.club', { 'aria-labelledby': 'club-h' },
    h('div.section-head', h('h2', { id: 'club-h' }, 'Player stats'), h('button.quiet', { onclick: csv }, 'Save as spreadsheet')),
    h('p.meta', `Every named player in the games on this browser, matched by name, so type names the same way each time. ${count(list.filter((g) => g.heard).length, 'game')} counted. “Per 20” is points per 20 tossups heard, which is fair to substitutes. “Avg. buzz” is how far into the question correct buzzes came, from games with the words on screen.`),
    h('div.scroll', h('table.record',
      h('thead', h('tr', head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', rows.map((r) => h('tr', h('th', { scope: 'row' }, r.name), cells(r).map((v) => h('td', String(v)))))))));
}

export async function gamesView(page) {
  const list = await data.games.list();
  const status = (g) => (g.phase === 'over' ? 'Finished' : g.phase === 'lobby' ? 'Not started' : `On tossup ${g.gameIndex + 1}`);
  const versus = (g) => g.teams.join(' vs. ');
  page.replaceChildren(
    h('div.title-row', h('h1', 'Games'), h('div.actions', h('a.button', { href: '#/how-to-host' }, 'How to host'))),
    list.length
      ? h('ul.packet-list.games', list.map((g) => h('li',
        h('div.grow', h('a', { href: `#/game/${g.id}` }, g.phase === 'lobby' ? versus(g) : g.teams.map((t, k) => `${t} ${g.score[k]}`).join(', ')), h('p.meta', g.title)),
        h('span.meta', `${status(g)}, ${new Date(g.updated).toLocaleDateString(undefined, { dateStyle: 'medium' })}`),
        h('button.quiet.danger', {
          'aria-label': `Delete ${versus(g)}`,
          onclick: act(async () => {
            if (!window.confirm(`Delete ${versus(g)}? Its scoresheet will be lost. This can’t be undone.`)) return;
            await data.games.remove(g.id);
            await gamesView(page);
          }),
        }, 'Delete'))))
      : h('div.blank', h('p', 'No games yet. Open any packet and choose “Host a game”. Games are saved as you play, so you can stop and come back.'),
        h('a.button.primary', { href: '#/' }, 'Pick a packet')),
    clubTable(list) ?? '', // replaceChildren would print a bare null as the word "null"
  );
}

/** Only one tab may run a game, or two copies would overwrite each other's score. */
async function claim(id) {
  if (!navigator.locks) return () => {};
  return new Promise((resolve, reject) => {
    navigator.locks.request(`funes-game-${id}`, { signal: AbortSignal.timeout(1500) }, () => new Promise((release) => { resolve(release); }))
      .catch(() => reject(new Error('This game is already open in another tab or window. Close that one, then try again.')));
  });
}

export async function hostView(page, id) {
  const release = await claim(id);
  let game;
  try { game = await data.games.get(id); } catch (e) { release(); throw e; }
  document.title = `${game.packet.title} | Funes`;

  let s = null, timer = null, editing = false, playingOn = false;
  const channel = new BroadcastChannel(`funes-game-${id}`);
  channel.onmessage = (e) => { if (e.data === 'hello') channel.postMessage(game.view()); };

  // Saves run one at a time, and a burst of clicks is written once.
  let saving = null, again = false;
  function save() {
    if (saving) { again = true; return; }
    saving = data.games.save(game)
      .catch((e) => toast(`This game is not being saved. ${e.message}`))
      .finally(() => { saving = null; if (again) { again = false; save(); } });
  }

  function pace() {
    clearTimeout(timer);
    if (game.mode !== 'screen' || game.state.phase !== 'reading') return;
    const step = () => {
      const delay = game.tick();
      show();
      if (delay === null) save(); else timer = setTimeout(step, delay);
    };
    timer = setTimeout(step, 250);
  }

  function send(action, details = {}) {
    const before = game.state.phase;
    try { game.act(action, details); } catch (e) { toast(e.message); return false; }
    if (action === 'start') document.activeElement?.blur(); // a name box would swallow the shortcuts
    if (before !== game.state.phase || action === 'undo') pace();
    show();
    save();
    return true;
  }
  const button = (spec, label, action, details, keyName) => h(spec, {
    // Drop focus after a mouse click, so Space goes back to being a shortcut.
    onclick: (e) => { if (e.detail) e.currentTarget.blur(); send(action, details); },
  }, label, keyName ? h('kbd', keyName) : null);

  // ---- Teams. The text boxes are built once, so typing survives updates.

  const teamPanel = (k) => {
    const name = h('input.team-name', { 'aria-label': `Name of team ${k + 1}`, maxlength: 30, onchange: () => send('renameTeam', { team: k, name: name.value }) });
    const add = h('input', { placeholder: 'Add a player', 'aria-label': `Add a player to team ${k + 1}`, maxlength: 30 });
    const form = h('form.add-player', { onsubmit: (e) => { e.preventDefault(); if (add.value.trim() && send('addPlayer', { name: add.value, team: k })) add.value = ''; } }, add, h('button.quiet', 'Add'));
    const list = h('ul.players');
    const score = h('output.score', '0');
    const remove = h('button.quiet', {
      onclick: () => {
        const names = s.players.filter((p) => p.team === k && p.active).map((p) => p.name);
        if (!names.length || window.confirm(`Remove ${s.teams[k].name} and its players (${listed(names)})?`)) send('removeTeam', { team: k });
      },
    }, 'Remove team');
    const mover = (p, names) => (names.length === 2
      ? h('button.quiet', { onclick: () => send('movePlayer', { player: p.id, team: 1 - k }), 'aria-label': `Move ${p.name} to the other team` }, 'Switch')
      : h('select.move', { 'aria-label': `Team for ${p.name}`, onchange: (e) => send('movePlayer', { player: p.id, team: Number(e.target.value) }) },
        names.map((n, i) => h('option', { value: i, selected: i === k }, n))));
    const draw = section(list, (players, results, names, edit, holder) => players.map((p) => {
      const { tens, negs } = playerLine(results, p.id);
      return h('li', { class: holder === p.id ? 'holding' : '' }, h('span.player', p.name),
        edit ? null : h('span.meta', [tens ? `${tens} correct` : '', negs ? `${negs} neg${negs > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')),
        names ? mover(p, names) : null,
        edit ? h('button.quiet', { onclick: () => send('removePlayer', { player: p.id }), 'aria-label': `Remove ${p.name}` }, 'Remove') : null);
    }));
    return {
      el: h('section.team', { class: `team-${k}` }, h('div.team-head', name, score, remove), list, form),
      update() {
        if (document.activeElement !== name) name.value = s.teams[k].name;
        score.textContent = s.score[k];
        const lobby = s.phase === 'lobby', edit = lobby || editing;
        if (!edit && form.contains(document.activeElement)) document.activeElement.blur(); // or it would swallow the shortcuts
        form.hidden = !edit;
        score.hidden = lobby;
        remove.hidden = !lobby || s.teams.length === 2;
        draw(s.players.filter((p) => p.team === k && p.active), [...s.results, ...(['done', 'over'].includes(s.phase) ? [] : [{ attempts: s.attempts }])], lobby ? s.teams.map((t) => t.name) : null, edit, s.buzz?.player ?? null);
      },
    };
  };
  let panels = [];
  const teamsBox = h('div.teams');
  const addTeam = h('button', { onclick: () => { if (send('addTeam')) panels.at(-1).el.querySelector('.team-name').select(); } }, 'Add a team');
  function drawTeams() {
    if (panels.length > s.teams.length) { panels = []; teamsBox.replaceChildren(); }
    while (panels.length < s.teams.length) { panels.push(teamPanel(panels.length)); teamsBox.append(panels.at(-1).el); }
    panels.forEach((p) => p.update());
    teamsBox.classList.toggle('compact', s.phase !== 'lobby' && !editing && s.teams.length > 2);
    addTeam.hidden = s.phase !== 'lobby' || s.teams.length >= MAX_TEAMS;
  }

  // Players are numbered across all teams, so the host can buzz them in from the keyboard.
  const numbered = () => s.teams.flatMap((_, k) => s.players.filter((p) => p.active && p.team === k)).map((p, i) => ({ ...p, key: i < 9 ? String(i + 1) : '' }));

  // ---- Main column

  const lobby = h('div'), over = h('div'), questionBox = h('div'), controls = h('div.controls'), bonusBox = h('div'), sheet = h('section.sheet-box');

  const drawLobby = section(lobby, (isLobby, mode, wpm, title, tossupsOnly) => {
    if (!isLobby) return null;
    const speed = h('output', `${wpm} words a minute`);
    const choice = (value, label, detail) => h('label.choice',
      h('input', { type: 'radio', name: 'read', checked: mode === value, onchange: () => send('settings', { mode: value }) }),
      h('span', h('strong', label), h('span.meta', detail)));
    return h('div.lobby', h('div', h('h1', title), h('p.lead', 'Add the players’ names, then start. You can also start without names and click the team that buzzes.')),
      h('fieldset', h('legend', 'How questions are read'),
        choice('aloud', 'I read aloud', 'In person or on a call. Only you see the question.'),
        choice('screen', 'Show the words as we go', 'Words appear one at a time, for everyone to read in the audience window.')),
      mode === 'screen' ? h('label.field', h('span.field-name', 'Reading speed'),
        h('input', { type: 'range', min: 100, max: 360, step: 10, value: wpm, oninput: (e) => { speed.textContent = `${e.target.value} words a minute`; }, onchange: (e) => send('settings', { wpm: Number(e.target.value) }) }), speed) : null,
      h('label.choice', h('input', { type: 'checkbox', checked: tossupsOnly, onchange: (e) => send('settings', { tossupsOnly: e.target.checked }) }),
        h('span', h('strong', 'Only do tossups'), h('span.meta', 'Skip the bonuses. A correct answer goes straight to the next tossup.'))),
      h('div.actions', button('button.primary', 'Start game', 'start'), h('a', { href: '#/how-to-host' }, 'How hosting works')));
  });

  // Words are kept in place and only marked as read, so a long tossup never jumps.
  let spans = [];
  const drawQuestion = section(questionBox, (title, tossup, compact) => {
    spans = [];
    if (!tossup) return null;
    spans = tossup.words.map((w) => rich('span.word', w));
    return [h('p.meta', title),
      compact ? null : h('div.reading', h('p', spans.flatMap((x) => [x, ' ']))),
      h('p.answer', h('span.label', 'Answer: '), rich('span.line', tossup.answer)),
      h('p.meta', [...new Set([tossup.category, tossup.subcategory])].filter(Boolean).join(', '))];
  });

  const whoBuzzed = (players, locked, names) => h('div.who-buzzed', { role: 'group', 'aria-label': 'Who buzzed?' }, names.map((name, k) => h('div', { class: `team-${k}` },
    h('p.team-label', name),
    locked.includes(k) ? h('p.meta', s.attempts.some((a) => a.team === k) ? 'Already answered' : 'Not in the tiebreaker')
      : h('div.actions', players.filter((p) => p.team === k).map((p) => button('button.buzz-in', p.name, 'buzz', { player: p.id }, p.key))))));

  // A misread or a flawed question is thrown out and replaced by the next one in the packet.
  const throwOut = (what, spare) => h('button.quiet', {
    disabled: !spare,
    title: spare ? `Replace this ${what} with the next one in the packet` : `This packet has no spare ${what}`,
    onclick: (e) => {
      if (e.detail) e.currentTarget.blur();
      if (send('throwOut')) toast(`${what === 'bonus' ? 'Bonus' : 'Tossup'} thrown out. Read the next one in its place. Undo brings it back.`);
    },
  }, `Throw out ${what}`);

  const drawControls = section(controls, (phase, mode, players, locked, names, buzz, negged, halftime, tied, canUndo, spareTossup, spareBonus) => {
    const undo = canUndo ? button('button.quiet', 'Undo', 'undo', {}, 'U') : null;
    const tossupOut = ['ready', 'reading', 'finished', 'buzzed'].includes(phase) ? throwOut('tossup', spareTossup) : null;
    const row = (...x) => h('div.actions', x, undo, phase === 'bonus' ? throwOut('bonus', spareBonus) : tossupOut);
    const dead = (spec) => button(spec, 'Nobody has it', 'dead', {}, 'D');
    if (phase === 'ready') return row(button('button.primary', 'Start reading', 'read', {}, 'Space'));
    if (phase === 'reading') {
      return [h('p.status', mode === 'screen' ? 'Click whoever buzzes to stop the words.' : 'Read aloud, and click whoever buzzes.'), whoBuzzed(players, locked, names),
        row(button('button', mode === 'screen' ? 'Show the rest' : 'Finished reading', 'finish', {}, 'Space'), dead('button'))];
    }
    if (phase === 'finished') {
      return [h('p.status', 'Five seconds to buzz. A wrong answer now costs nothing.'), countdown(), whoBuzzed(players, locked, names), row(dead('button'))];
    }
    if (phase === 'buzzed') {
      const who = players.find((p) => p.id === buzz.player)?.name ?? 'Player';
      return [h('p.status.buzzed', { class: `team-${buzz.team}` }, h('strong', who), who === names[buzz.team] ? ' buzzed' : ` buzzed for ${names[buzz.team]}`), countdown(),
        row(button('button.right', 'Correct', 'judge', { correct: true }, 'C'), button('button.wrong', buzz.interrupt && !negged ? 'Wrong, −5' : 'Wrong', 'judge', { correct: false }, 'X'))];
    }
    if (phase === 'bonus') return row();
    if (phase === 'done') {
      return [halftime ? h('p.status', 'Halftime. Teams may substitute players now.') : null, tied ? h('p.status', `${listed(tied)} are tied. Next is sudden death: ${s.tossupsOnly ? '' : 'no bonuses, and '}it ends when one team is ahead.${tied.length < names.length ? ' Only the tied teams play.' : ''}`) : null,
        row(button('button.primary', 'Next tossup', 'next', {}, 'Space'))];
    }
    return null;
  });

  const drawBonus = section(bonusBox, (bonus, live, team) => {
    if (!bonus) return null;
    const at = live ? bonus.marks.indexOf(null) : -1;
    return h('div.bonus', { class: `team-${bonus.team}` }, h('h2', `Bonus for ${team}`), rich('p.leadin', bonus.leadin),
      bonus.parts.map((p, k) => h('div.part', { class: k === at ? 'live' : '' },
        h('p.question', h('span.label', '[10] '), rich('span', p)),
        h('p.answer', h('span.label', 'Answer: '), rich('span.line', bonus.answers[k])),
        k === at ? h('div.actions', button('button.right', 'Correct', 'part', { correct: true }, 'C'), button('button.wrong', 'Wrong', 'part', { correct: false }, 'X'))
          : bonus.marks[k] === null ? null : h('p.verdict', { class: bonus.marks[k] ? 'right' : 'wrong' }, bonus.marks[k] ? '10 points' : 'No points'))));
  });

  const drawOver = section(over, (isOver, text, set, number) => {
    if (!isOver) return null;
    const pick = h('select', { 'aria-label': 'Packet for the next game' });
    const play = h('button.primary', { disabled: true, onclick: act(async () => {
      playingOn = true;
      try { await hostGame(pick.value ? { id: pick.value } : { set, number: number + 1 }, game); } catch (e) { playingOn = false; throw e; }
    }) }, 'Play again');
    const again = h('div.actions', pick, play);
    (async () => {
      const more = set ? await data.set(set).then((x) => number < x.packets, () => false) : false;
      const mine = await data.packets.list();
      pick.append(...(more ? [h('option', { value: '' }, `${set}, packet ${number + 1}`)] : []), ...mine.filter((p) => p.tossups).map((p) => h('option', { value: p.id }, p.title)));
      play.disabled = !pick.options.length;
      if (!pick.options.length) again.replaceChildren(h('a.button', { href: '#/' }, 'Pick another packet'));
    })().catch(() => {});
    return h('div.over', h('h1', text), playerStats(s),
      h('div.actions', h('button', { onclick: () => copyText(summaryText(s, s.title), 'Result copied. Paste it in your team chat.') }, 'Copy result'),
        h('button', { onclick: () => saveCSV(`${s.title} ${s.teams.map((t) => t.name).join(' vs ')}`, sheetCSV(s, s.title)) }, 'Save as spreadsheet')),
      again, h('p.meta', 'The next game keeps these teams. This one stays in Games.'), h('div.actions', button('button.quiet', 'Undo', 'undo', {}, 'U')));
  });

  const fileName = () => `${s.title} ${s.teams.map((t) => t.name).join(' vs ')}`;
  const exports = () => h('div.actions',
    h('button.quiet', { onclick: () => copyText(summaryText(s, s.title), 'Result copied. Paste it in your team chat.') }, 'Copy result'),
    h('button.quiet', { onclick: () => saveCSV(fileName(), sheetCSV(s, s.title)) }, 'Save as spreadsheet'));
  const drawSheet = section(sheet, (shown, any) => (shown ? [h('div.section-head', h('h2', 'Scoresheet'), any ? exports() : null), scoresheet(s)] : null));

  // ---- Side column

  const edit = h('button.quiet', { onclick: () => { editing = !editing; show(); } });
  const end = h('button.quiet.danger', { onclick: () => { if (window.confirm('End the game now? The score stands as it is.')) send('end'); } }, 'End game early');
  const audience = h('div.audience', h('button', {
    onclick: () => {
      const w = window.open(`#/game/${id}/audience`, 'funes-audience', 'popup,width=1100,height=760');
      if (w) w.focus(); else toast('Your browser blocked the window. Allow pop-ups for this site, then try again.');
    },
  }, 'Open audience window'), h('p.meta', 'For a projector or screen sharing. It shows the score and never an answer too early.'));

  // Question text size, for reading from a laptop across the table or a tablet in hand.
  const SIZES = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
  let size = SIZES.includes(store.get('read-size')) ? store.get('read-size') : 1;
  const sizeLabel = h('output');
  const resize = (step) => {
    size = SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + step))];
    store.set('read-size', size);
    page.style.setProperty('--read', size);
    sizeLabel.textContent = `${Math.round(size * 100)}%`;
    smaller.disabled = size === SIZES[0];
    larger.disabled = size === SIZES.at(-1);
  };
  // Like the other buttons, drop focus after a mouse click so Space still reads the next tossup.
  const sizer = (label, step, text) => h('button.quiet', { 'aria-label': label, onclick: (e) => { if (e.detail) e.currentTarget.blur(); resize(step); } }, text);
  const smaller = sizer('Smaller question text', -1, 'A−');
  const larger = sizer('Larger question text', 1, 'A+');
  const textSize = h('div.text-size', h('span.meta', 'Question text'), smaller, sizeLabel, larger);
  resize(0);

  page.classList.add('wide');
  page.replaceChildren(h('div.console', h('div.stage', lobby, over, questionBox, controls, bonusBox), h('aside', teamsBox, h('div.actions', addTeam, edit, end), textSize, audience), sheet));
  const awake = keepAwake();

  function show() {
    s = game.view({ host: true });
    const started = s.phase !== 'lobby', isOver = s.phase === 'over';
    drawTeams();
    drawLobby(!started, s.mode, s.wpm, s.title, s.tossupsOnly);
    drawOver(isOver, isOver ? winner(s) : '', s.set, s.number);
    drawQuestion(started ? headline(s) : '', started && !isOver ? s.tossup : null, Boolean(s.bonus));
    spans.forEach((x, k) => x.classList.toggle('unread', s.mode === 'screen' && k >= s.word && ['ready', 'reading', 'buzzed'].includes(s.phase)));
    drawControls(s.phase, s.mode, numbered(), s.lockedOut, s.teams.map((t) => t.name), s.buzz, s.attempts.some((a) => a.points < 0), s.halftime, s.phase === 'done' && s.gameIndex + 1 === s.regulation ? s.leaders.map((k) => s.teams[k].name) : null, s.canUndo, s.spareTossup, s.spareBonus);
    controls.classList.toggle('live', ['reading', 'finished', 'buzzed'].includes(s.phase));
    drawBonus(isOver ? null : s.bonus, s.phase === 'bonus', s.bonus ? s.teams[s.bonus.team].name : '');
    drawSheet(started ? [s.results, s.teams, s.players] : null, s.results.length > 0 && !isOver); // at the end, they sit under the result
    textSize.hidden = !started || isOver;
    edit.hidden = !started || isOver;
    edit.textContent = editing ? 'Done editing' : 'Edit players';
    end.hidden = !started || isOver;
    channel.postMessage(game.view());
  }

  const keys = (e) => {
    if (typing(e) || e.repeat || (e.code === 'Space' && /^(BUTTON|A)$/.test(e.target.tagName))) return;
    const k = e.code === 'Space' ? 'space' : e.key.toLowerCase();
    const live = ['reading', 'finished'].includes(s.phase);
    const judging = { buzzed: 'judge', bonus: 'part' }[s.phase];
    const player = live && /^[1-9]$/.test(k) ? numbered().find((p) => p.key === k) : null;
    const action = player ? ['buzz', { player: player.id }]
      : k === 'space' ? { ready: ['read'], reading: ['finish'], done: ['next'] }[s.phase]
        : judging && (k === 'c' || k === 'x') ? [judging, { correct: k === 'c' }]
          : live && k === 'd' ? ['dead'] : k === 'u' && s.canUndo ? ['undo'] : null;
    if (!action) return;
    e.preventDefault();
    send(...action);
  };
  document.addEventListener('keydown', keys);
  show();
  pace();

  return () => {
    awake();
    document.removeEventListener('keydown', keys);
    clearTimeout(timer);
    // After “Play again”, the audience window moves on to the new game too.
    const next = playingOn && location.hash.match(/^#\/game\/(\w+)$/);
    channel.postMessage(next ? { next: next[1] } : 'closed');
    channel.close();
    // Hold the game until the last save lands.
    (async () => { while (saving) await saving; })().finally(release);
  };
}
