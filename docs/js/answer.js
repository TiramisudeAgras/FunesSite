// Checks a typed answer against an ACF-style answerline such as
//   <b><u>Black</u></b>ness [accept <b><u>Negritude</u></b>; prompt on <u>race</u>; reject "x"]
// It is deliberately simple. Solo practice always lets the player overrule it.

import { runs } from './text.js';

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'de', 'la', 'le', 'el', 'on', 'for']);
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const canon = (t) => (t in ROMAN ? String(ROMAN[t]) : t);
const tokens = (s) => fold(s).replace(/['’‘ʻ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(canon);

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

function same(given, wanted) {
  if (given === wanted) return true;
  if (/\d/.test(given + wanted)) return false;
  // Short words must match exactly: Monet is not Manet.
  const slack = wanted.length < 6 ? 0 : wanted.length < 10 ? 1 : 2;
  return slack > 0 && Math.abs(given.length - wanted.length) <= slack && distance(given, wanted) <= slack;
}

// ---- Reading the answerline. Text is kept as [{c, u}] so underlining survives splitting.

const textOf = (chars) => chars.map((x) => x.c).join('');

function splitOutsideUnderline(chars, re) {
  const out = [];
  let from = 0;
  for (const m of textOf(chars).matchAll(re)) {
    if (chars.slice(m.index, m.index + m[0].length).some((x) => x.u)) continue;
    out.push(chars.slice(from, m.index));
    from = m.index + m[0].length;
  }
  out.push(chars.slice(from));
  return out;
}

function toWords(chars) {
  const out = [];
  let full = '', core = '';
  const push = () => {
    if (full) out.push({ full: canon(fold(full)), core: core ? canon(fold(core)) : '' });
    full = core = '';
  };
  for (const { c, u } of chars) {
    if (/['’‘ʻ]/.test(c)) continue;
    if (!/[\p{L}\p{N}\p{M}]/u.test(c)) { push(); continue; }
    full += c;
    if (u) core += c;
  }
  push();
  return out;
}

function required(chars, underlined) {
  let list = toWords(chars);
  if (underlined) list = list.filter((w) => w.core);
  else list = list.map((w) => ({ full: w.full, core: w.full }));
  const strong = list.filter((w) => !STOP.has(w.full));
  return strong.length ? strong : list;
}

const PREFIX = /^\s*(?:but\s+)?(?:do not (?:accept|prompt)(?: on)?|reject|(?:anti-?)?prompt(?: on)?|also accept|accept|or)\b\s*/i;

export function parseAnswerline(html) {
  // [...text] would split surrogate pairs correctly but break regex indexes, so split by code unit.
  let chars = runs(html).flatMap((r) => r.text.split('').map((c) => ({ c, u: r.u })));
  const underlined = chars.some((x) => x.u);
  const text = textOf(chars);

  // Directions live in [brackets]; some older sets use (accept ...) instead.
  const notes = [];
  const spans = [...text.matchAll(/\[[^\]]*\]?|\((?=\s*(?:accept|or|prompt|do not|reject)\b)[^)]*\)?/gi)];
  for (const m of spans) notes.push(chars.slice(m.index + 1, m.index + m[0].replace(/[\])]$/, '').length));
  let main = spans.length ? chars.slice(0, spans[0].index) : chars;
  main = splitOutsideUnderline(main, /\([^)]*\)?/g).flat();

  const result = { accept: [], prompt: [], reject: [] };
  const alternatives = (part) => splitOutsideUnderline(part, underlined ? /,?\s+or\s+|,\s*|\s*\/\s*/gi : /,?\s+or\s+/gi);

  for (const alt of alternatives(main)) {
    const need = required(alt, underlined);
    if (need.length) result.accept.push({ need, text: textOf(alt).trim() });
  }

  for (const note of notes) {
    let kind = 'accept';
    const clauses = splitOutsideUnderline(note, /;\s*|,?\s+(?=(?:but\s+)?(?:prompt on|reject|do not accept|do not prompt|accept)\b)/gi);
    for (let clause of clauses) {
      const raw = textOf(clause);
      if (/^\s*(?:but\s+)?(?:do not|reject)/i.test(raw)) kind = 'reject';
      else if (/^\s*(?:but\s+)?(?:anti-?)?prompt/i.test(raw)) kind = 'prompt';
      else if (/^\s*(?:also |but )?(?:accept|or)\b/i.test(raw)) kind = 'accept';

      const ask = /by asking\s*["“](.+?)["”]/i.exec(raw)?.[1];
      clause = clause.slice(PREFIX.exec(raw)?.[0].length ?? 0);
      clause = splitOutsideUnderline(clause, /\s+(?:until|before|after|by asking)\b/gi)[0];

      if (kind === 'reject') {
        const quoted = [...textOf(clause).matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]);
        for (const t of quoted.length ? quoted : alternatives(clause).map(textOf)) result.reject.push(tokens(t).join(' '));
        continue;
      }
      const clauseUnderlined = clause.some((x) => x.u);
      if (kind === 'accept' && underlined && !clauseUnderlined) continue; // e.g. "accept equivalents"
      for (const alt of alternatives(clause)) {
        const need = required(alt, clauseUnderlined);
        if (need.length) result[kind].push({ need, text: textOf(alt).trim(), ask });
      }
    }
  }
  return result;
}

function satisfies(given, need) {
  const hit = (w) => given.some((t) => same(t, w.core) || same(t, w.full) || (w.core.length >= 4 && t.startsWith(w.core)));
  return need.every(hit) || same(given.join(''), need.map((w) => w.core).join(''));
}

/** @returns {{verdict: 'accept'|'prompt'|'reject', ask?: string}} */
export function checkAnswer(typed, html) {
  const given = tokens(typed);
  if (!given.length) return { verdict: 'reject' };
  const line = parseAnswerline(html);
  if (line.reject.includes(given.join(' '))) return { verdict: 'reject' };
  if (line.accept.some((a) => satisfies(given, a.need))) return { verdict: 'accept' };
  const prompt = line.prompt.find((a) => satisfies(given, a.need));
  if (prompt) return { verdict: 'prompt', ask: prompt.ask };
  // Part of a longer required answer ("York" for "New York") earns another try.
  const partial = line.accept.some((a) => a.need.length > 1
    && a.need.some((w) => w.core.length >= 4 && given.some((t) => same(t, w.core))));
  return { verdict: partial ? 'prompt' : 'reject' };
}
