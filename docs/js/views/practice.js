// Solo practice: the packet reads itself, you buzz and type, and it keeps score.

import { checkAnswer } from '../answer.js';
import { wordDelay, words } from '../text.js';
import { act, count, data, h, refPath, rich, store, typing } from '../ui.js';

// buzzSum adds up, for each correct buzz, how much of the question had been read (0 to 1); buzzN counts them.
const blank = () => ({ tossups: 0, right: 0, negs: 0, parts: 0, partsRight: 0, buzzSum: 0, buzzN: 0 });
const percent = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const addTo = (total, r) => { for (const k of Object.keys(total)) total[k] += r[k] ?? 0; return total; };

function resultsTable(record) {
  const rows = Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
  const all = rows.reduce((t, [, r]) => addTo(t, r), blank());
  const cells = (r) => [`${r.right} of ${r.tossups}`, percent(r.right, r.tossups), String(r.negs), percent(r.buzzSum ?? 0, r.buzzN ?? 0), `${r.partsRight} of ${r.parts}`, percent(r.partsRight, r.parts)].map((v) => h('td', v));
  const head = (t) => (t === 'Buzz'
    ? h('th', { scope: 'col', title: 'On correct tossups, how much of the question you had heard on average. Lower means earlier.' }, 'Avg. buzz')
    : h('th', { scope: 'col' }, t));
  return h('div.scroll', h('table.record',
    h('thead', h('tr', ['Category', 'Tossups', 'Rate', 'Negs', 'Buzz', 'Bonus parts', 'Rate'].map(head))),
    h('tbody', rows.map(([name, r]) => h('tr', h('th', { scope: 'row' }, name), cells(r)))),
    h('tfoot', h('tr', h('th', { scope: 'row' }, 'Everything'), cells(all)))));
}

export async function progressView(page) {
  const record = store.get('record', {});
  const clear = h('button.quiet.danger', {
    onclick: () => { if (window.confirm('Clear your practice results? This can’t be undone.')) { store.remove('record'); progressView(page); } },
  }, 'Clear results');
  page.replaceChildren(
    h('div.title-row', h('div', h('h1', 'Progress'), h('p.meta', 'Everything you have answered in solo practice on this browser. “Avg. buzz” is how far into the question your correct buzzes came: the lower, the earlier.'))),
    Object.keys(record).length
      ? h('div', resultsTable(record), clear)
      : h('div.blank', h('p', 'No results yet. Open a packet and choose “Practice alone”, and your results by category will show up here.'), h('a.button', { href: '#/' }, 'Go to the archive')),
  );
}

export async function practiceView(page, ref) {
  const packet = await data.packet(ref);
  document.title = `Practice ${packet.title} | Funes`;
  const settings = { mode: 'game', wpm: 220, timers: true, ...store.get('practice', {}) };
  let game = null;

  const back = () => h('a.back', { href: `#/${refPath(ref)}` }, packet.title);

  function setup() {
    const cats = [...new Set([...packet.tossups, ...packet.bonuses].map((q) => q.category || 'No category'))].sort();
    const chosen = new Set(cats);
    const start = h('button.primary', { type: 'submit' }, 'Start');
    const note = h('p.meta', { role: 'status' });
    const pick = () => {
      const keep = (q) => chosen.has(q.category || 'No category');
      return {
        tossups: settings.mode === 'bonuses' ? [] : packet.tossups.filter(keep),
        bonuses: settings.mode === 'tossups' ? [] : packet.bonuses.filter(keep),
      };
    };
    const update = () => {
      const { tossups, bonuses } = pick();
      start.disabled = !(tossups.length || (settings.mode === 'bonuses' && bonuses.length));
      note.textContent = start.disabled ? 'No questions match these choices.'
        : settings.mode === 'bonuses' ? `${count(bonuses.length, 'bonus', 'bonuses')} to play.` : `${count(tossups.length, 'tossup')} to play.`;
    };
    const mode = (value, label, detail) => h('label.choice',
      h('input', { type: 'radio', name: 'mode', value, checked: settings.mode === value, onchange: () => { settings.mode = value; update(); } }),
      h('span', h('strong', label), h('span.meta', detail)));
    const speedLabel = h('output', `${settings.wpm} words a minute`);

    page.replaceChildren(back(), h('h1', 'Practice alone'),
      h('form.setup', { onsubmit: (e) => { e.preventDefault(); store.set('practice', settings); play(pick()); } },
        h('fieldset', h('legend', 'What to play'),
          mode('game', 'Full game', 'A bonus follows each tossup you get'),
          mode('tossups', 'Tossups only', 'Work on buzzing early'),
          mode('bonuses', 'Bonuses only', 'Work on depth')),
        cats.length > 1 ? h('fieldset', h('legend', 'Categories'), h('div.checks', cats.map((c) => h('label.check',
          h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) chosen.add(c); else chosen.delete(c); update(); } }), ` ${c}`)))) : null,
        h('label.field', h('span.field-name', 'Reading speed'),
          h('input', { type: 'range', min: 120, max: 400, step: 10, value: settings.wpm, oninput: (e) => { settings.wpm = Number(e.target.value); speedLabel.textContent = `${settings.wpm} words a minute`; } }), speedLabel),
        h('label.check', h('input', { type: 'checkbox', checked: settings.timers, onchange: (e) => { settings.timers = e.target.checked; } }), ' Use time limits (5 seconds to buzz after the question ends, 10 to type an answer)'),
        h('div.actions', start, note)));
    update();
  }

  function play({ tossups, bonuses }) {
    const only = settings.mode === 'bonuses';
    const total = only ? bonuses.length : tossups.length;
    const session = {};
    const log = []; // every question played, for the review at the end
    let at = -1, bonusAt = 0, points = 0;
    let current = null; // what the question on screen is worth, kept open until the player moves on
    let timer = null, clock = null;
    let onSpace = null;

    const progress = h('span'), score = h('strong');
    const question = h('div.reading'), panel = h('div.panel', { 'aria-live': 'polite' }), bonusBox = h('div.bonus');
    const stop = () => { clearTimeout(timer); clearTimeout(clock); };
    const showScore = () => { score.textContent = String(points + worth()); };
    const worth = () => (!current ? 0 : (current.tossup?.points ?? 0) + current.parts.filter((p) => p.right).length * 10);
    const countdown = (seconds, done) => {
      clearTimeout(clock);
      if (!settings.timers) return null;
      clock = setTimeout(done, seconds * 1000);
      return h('div.countdown', { style: `--time:${seconds}s`, 'aria-hidden': 'true' });
    };

    function commit() {
      if (!current) return;
      points += worth();
      const saved = store.get('record', {});
      const add = (cat, r) => { for (const rec of [session, saved]) rec[cat] = addTo({ ...blank(), ...rec[cat] }, r); };
      const t = current.tossup;
      if (t?.settled) {
        const right = t.points === 10;
        const timed = right && t.buzz !== null;
        add(t.category, { tossups: 1, right: right ? 1 : 0, negs: t.points < 0 ? 1 : 0, buzzSum: timed ? t.buzz : 0, buzzN: timed ? 1 : 0 });
      }
      log.push({ t: current.t, tossup: t && { ...t }, b: current.b, parts: current.parts.map((x) => ({ ...x })) });
      const parts = current.parts.filter((p) => p.settled);
      if (parts.length) add(current.bonusCategory, { parts: parts.length, partsRight: parts.filter((p) => p.right).length });
      store.set('record', saved);
      current = null;
    }

    function next() {
      stop();
      commit();
      at++;
      onSpace = null;
      bonusBox.replaceChildren();
      panel.replaceChildren();
      question.replaceChildren();
      if (at >= total) return finish();
      progress.textContent = `${only ? 'Bonus' : 'Tossup'} ${at + 1} of ${total}`;
      current = { tossup: null, parts: [], bonusCategory: '', t: null, b: null };
      showScore();
      if (only) return bonus(bonuses[at]);
      return tossup(tossups[at]);
    }

    function tossup(t) {
      const list = words(t.question);
      let shown = 0, buzzedAt = null;
      const state = { category: t.category || 'No category', points: 0, settled: false, buzz: null, typed: '' };
      current.tossup = state;
      current.t = t;
      const spans = list.map((w) => { const s = rich('span.word', w); s.hidden = true; return s; });
      question.replaceChildren(h('p', spans.flatMap((s) => [s, ' '])));

      const reveal = () => {
        if (shown < list.length) spans[shown++].hidden = false;
        if (shown < list.length) timer = setTimeout(reveal, wordDelay(list[shown - 1], settings.wpm));
        else panel.append(countdown(5, () => settle(0, 'Time. Nobody buzzed.')) ?? '');
      };
      const buzz = () => {
        if (buzzedAt !== null || state.settled) return;
        stop();
        buzzedAt = shown;
        state.buzz = Math.min(1, shown / list.length);
        onSpace = null;
        spans[Math.max(0, shown - 1)].classList.add('buzz-mark');
        answerForm('Your answer', (typed, final) => {
          const { verdict, ask } = checkAnswer(typed, t.answer);
          return verdict === 'prompt' && !final ? { ask: ask ?? 'Can you be more specific?' } : judged(verdict === 'accept', typed);
        }, panel);
      };
      const judged = (right, typed) => {
        state.typed = typed;
        const early = buzzedAt < list.length;
        settle(right ? 10 : early ? -5 : 0, right ? 'Correct, 10 points.' : `${typed ? `“${typed}” is not right` : 'No answer'}${early ? ', minus 5.' : '.'}`);
      };
      function settle(pts, message) {
        stop();
        state.points = pts;
        state.settled = true;
        onSpace = null;
        for (const s of spans) s.hidden = false;
        showScore();
        const overrule = buzzedAt === null ? null : h('button.quiet', {
          onclick: () => {
            const right = state.points !== 10;
            bonusBox.replaceChildren();
            current.parts = [];
            settle(right ? 10 : buzzedAt < list.length ? -5 : 0, right ? 'Counted as correct.' : 'Counted as wrong.');
          },
        }, pts === 10 ? 'Count as wrong' : 'I was right');
        const b = settings.mode === 'game' && pts === 10 ? bonuses[bonusAt] : null;
        const proceed = h('button.primary', { onclick: () => { if (b) { bonusAt++; proceed.remove(); overrule?.remove(); bonus(b); } else next(); } }, b ? 'Go to bonus' : at + 1 < total ? 'Next tossup' : 'See results');
        panel.replaceChildren(
          h('p.verdict', { class: pts > 0 ? 'right' : pts < 0 ? 'wrong' : '' }, message),
          h('p.answer', h('span.label', 'Answer: '), rich('span.line', t.answer)),
          h('p.meta', state.category),
          h('div.actions', proceed, overrule));
        proceed.focus();
      }
      panel.replaceChildren(h('div.actions',
        h('button.buzz', { onclick: buzz }, 'Buzz'), h('span.meta.keys', 'or press Space'),
        h('button.quiet', { onclick: () => settle(0, 'Skipped.') }, 'Skip')));
      onSpace = buzz;
      timer = setTimeout(reveal, 500);
    }

    /** A text box that submits once, or again after a prompt. */
    function answerForm(label, check, into) {
      let prompted = false;
      const input = h('input', { autocomplete: 'off', spellcheck: false, 'aria-label': label, placeholder: label });
      const hint = h('p.meta', { role: 'status' });
      const bar = h('div');
      const submit = () => {
        clearTimeout(clock);
        const result = check(input.value.trim(), prompted);
        if (!result?.ask) return;
        prompted = true; // one prompt per answer
        hint.textContent = `Prompt: ${result.ask}`;
        input.select();
        restart();
      };
      const restart = () => bar.replaceChildren(countdown(10, submit) ?? '');
      into.replaceChildren(h('form.answer-form', { onsubmit: (e) => { e.preventDefault(); submit(); } }, input, h('button.primary', 'Answer')), hint, bar);
      restart();
      input.focus();
    }

    function bonus(b) {
      current.bonusCategory = b.category || 'No category';
      current.b = b;
      current.parts = b.parts.map(() => ({ right: false, settled: false }));
      const states = current.parts;
      const list = h('div');
      bonusBox.replaceChildren(h('h2', 'Bonus'), rich('p.leadin', b.leadin), list);
      const ask = (k) => {
        if (k >= b.parts.length) {
          const go = h('button.primary', { onclick: next }, at + 1 < total ? (only ? 'Next bonus' : 'Next tossup') : 'See results');
          bonusBox.append(h('div.actions', go));
          go.focus();
          return;
        }
        const box = h('div');
        const part = h('div.part', h('p.question', h('span.label', '[10] '), rich('span', b.parts[k])), box);
        list.append(part);
        const done = (right, typed) => {
          Object.assign(states[k], { right, settled: true, typed });
          draw(typed);
          ask(k + 1);
        };
        const draw = (typed) => {
          showScore();
          const { right } = states[k];
          box.replaceChildren(
            h('p.answer', h('span.label', 'Answer: '), rich('span.line', b.answers[k])),
            h('p.verdict', { class: right ? 'right' : 'wrong' }, right ? 'Correct. ' : typed ? `You said “${typed}”. ` : 'No answer. ',
              h('button.quiet', { onclick: () => { states[k].right = !right; draw(typed); } }, right ? 'Count as wrong' : 'I was right')));
        };
        answerForm(`Answer to part ${k + 1}`, (typed, final) => {
          const { verdict, ask: prompt } = checkAnswer(typed, b.answers[k]);
          if (verdict === 'prompt' && !final) return { ask: prompt ?? 'Can you be more specific?' };
          return done(verdict === 'accept', typed);
        }, box);
        part.scrollIntoView({ block: 'nearest' });
      };
      ask(0);
    }

    /** The questions you missed, with answers, and a way to keep them for later. */
    function review(entries) {
      const missedT = entries.filter((e) => e.t && e.tossup?.settled && e.tossup.points !== 10);
      const missedB = entries.filter((e) => e.b && e.parts.some((x) => x.settled && !x.right));
      if (!missedT.length && !missedB.length) return h('p.verdict.right', 'Nothing missed. Well played.');
      const said = (typed, fallback) => (typed ? `You said “${typed}”` : fallback);
      const keep = h('button', {
        onclick: act(async () => {
          const made = await data.packets.create({
            title: `Missed in ${packet.title}`.slice(0, 200),
            tossups: missedT.map((e) => e.t), bonuses: missedB.map((e) => e.b),
          });
          keep.replaceWith(h('a.button', { href: `#/packet/${made.id}` }, `Open “${made.title}”`));
        }),
      }, 'Save these to a new packet');
      return h('section.review', { 'aria-labelledby': 'review-h' },
        h('div.section-head', h('h2', { id: 'review-h' }, `To review: ${count(missedT.length + missedB.length, 'question')}`), keep),
        h('p.meta', 'Keep them in My packets to practice again later, or to use in a game.'),
        h('ol', [
          ...missedT.map((e) => h('li.q', h('div',
            rich('p.question', e.t.question),
            h('p.answer', h('span.label', 'Answer: '), rich('span.line', e.t.answer)),
            h('p.verdict.wrong', e.tossup.buzz === null ? 'Skipped or no buzz' : `${said(e.tossup.typed, 'No answer')}${e.tossup.points < 0 ? ', minus 5' : ''}`),
            h('p.meta', e.tossup.category)))),
          ...missedB.map((e) => h('li.q', h('div',
            rich('p.question', e.b.leadin),
            e.b.parts.map((part, k) => h('div.part',
              h('p.question', h('span.label', '[10] '), rich('span', part)),
              h('p.answer', h('span.label', 'Answer: '), rich('span.line', e.b.answers[k])),
              e.parts[k]?.settled ? h('p.verdict', { class: e.parts[k].right ? 'right' : 'wrong' }, e.parts[k].right ? 'Correct' : said(e.parts[k].typed, 'No answer')) : null)),
            h('p.meta', e.b.category || 'No category')))),
        ]));
    }

    async function finish() {
      game = null;
      document.removeEventListener('keydown', keys);
      const all = Object.values(session).reduce(addTo, blank());
      const again = h('button', { onclick: setup }, 'Play again');
      const actions = h('div.actions', again);
      page.replaceChildren(back(), h('h1', count(points, 'point')),
        h('p.meta', [
          only ? null : `${all.right} of ${count(total, 'tossup')} correct, ${count(all.negs, 'neg')}`,
          all.buzzN ? `Correct buzzes came ${percent(all.buzzSum, all.buzzN)} of the way into the question` : null,
          all.parts ? `${((all.partsRight * 10) / (all.parts / 3)).toFixed(1)} points per bonus` : null,
        ].filter(Boolean).join('. ')),
        Object.keys(session).length ? resultsTable(session) : '', actions, review(log));
      if (!ref.set) return;
      const set = await data.set(ref.set).catch(() => null);
      if (set && ref.number < set.packets) actions.prepend(h('a.button.primary', { href: `#/${refPath({ ...ref, number: ref.number + 1 })}/practice` }, 'Next packet'));
    }

    function keys(e) {
      if (e.code !== 'Space' || typing(e) || e.repeat || !onSpace) return;
      e.preventDefault();
      onSpace();
    }
    document.addEventListener('keydown', keys);
    game = { close: () => { stop(); commit(); document.removeEventListener('keydown', keys); } };

    page.replaceChildren(
      h('div.play-head', back(), h('span.meta', progress), h('span', 'Score ', score)),
      question, panel, bonusBox);
    next();
  }

  setup();
  return () => game?.close();
}
