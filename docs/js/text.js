// Text handling shared by the browser and the server.
//
// Questions are stored as HTML limited to a few inline tags. In an answerline,
// <b><u>...</u></b> marks the part a player must say. The editor shows the same
// thing as light markup: _required_ and *italic*.

export const CATEGORIES = [
  'Literature', 'History', 'Science', 'Fine Arts', 'Religion', 'Mythology',
  'Philosophy', 'Social Science', 'Geography', 'Current Events', 'Pop Culture', 'Other Academic',
];

// Target for an edited 20/20 ACF packet: tossups (and the same number of bonuses) per group.
export const DISTRIBUTION = [
  { label: 'Literature', cats: ['Literature'], target: 4 },
  { label: 'History', cats: ['History'], target: 4 },
  { label: 'Science', cats: ['Science'], target: 4 },
  { label: 'Fine arts', cats: ['Fine Arts'], target: 3 },
  { label: 'Religion and myth', cats: ['Religion', 'Mythology'], target: 2 },
  { label: 'Philosophy and social science', cats: ['Philosophy', 'Social Science'], target: 2 },
  { label: 'Other', cats: ['Geography', 'Current Events', 'Pop Culture', 'Other Academic'], target: 1 },
];

const TAGS = 'b|u|i|em|strong|sub|sup';

/** Escape everything except a short list of bare inline tags. */
export function sanitize(html) {
  return String(html ?? '')
    .replace(/&(?!(?:amp|lt|gt|quot|nbsp|#39);)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(new RegExp(`&lt;(/?)(${TAGS})&gt;`, 'gi'), (_, slash, tag) => `<${slash}${tag.toLowerCase()}>`);
}

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Split HTML into runs of text with underline and italic flags. */
export function runs(html) {
  const out = [];
  let u = 0, i = 0;
  for (const piece of sanitize(html).split(/(<[^>]+>)/)) {
    if (!piece) continue;
    const tag = /^<(\/?)(\w+)>$/.exec(piece);
    if (!tag) { out.push({ text: decode(piece), u: u > 0, i: i > 0 }); continue; }
    const step = tag[1] ? -1 : 1;
    if (tag[2] === 'u') u = Math.max(0, u + step);
    if (tag[2] === 'i' || tag[2] === 'em') i = Math.max(0, i + step);
  }
  return out;
}

export const plain = (html) => runs(html).map((r) => r.text).join('');

export function toMarkup(html) {
  // Whitespace at the edge of a marked run moves outside it, so `_word _` never appears.
  const chars = runs(html).flatMap((r) => [...r.text].map((c) => ({ c, u: r.u, i: r.i })));
  for (const flag of ['u', 'i']) {
    for (let k = 0; k < chars.length; k++) {
      if (!chars[k][flag]) continue;
      let end = k;
      while (end + 1 < chars.length && chars[end + 1][flag]) end++;
      let a = k, b = end;
      while (a <= b && /\s/.test(chars[a].c)) chars[a++][flag] = false;
      while (b >= a && /\s/.test(chars[b].c)) chars[b--][flag] = false;
      k = end;
    }
  }
  let out = '', u = false, i = false;
  for (const ch of [...chars, { c: '', u: false, i: false }]) {
    if (ch.i !== i) {
      if (u) { out += '_'; u = false; }
      out += '*';
      i = ch.i;
    }
    if (ch.u !== u) { out += '_'; u = ch.u; }
    out += ch.c;
  }
  return out.trim();
}

export function fromMarkup(text) {
  return encode(String(text ?? '').replace(/\s*\(\*\)/g, ''))
    .replace(/_([^_]+)_/g, '<b><u>$1</u></b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .trim();
}

/** Split HTML into words, each one a self-contained HTML fragment. Power marks are dropped. */
export function words(html) {
  const out = [];
  let open = [];
  let current = '';
  const flush = () => {
    if (current.replace(/<[^>]+>/g, '').trim()) out.push(current + open.map((t) => `</${t}>`).reverse().join(''));
    current = open.map((t) => `<${t}>`).join('');
  };
  for (const piece of sanitize(html).replace(/\(\*\)/g, '').split(/(<[^>]+>|\s+)/)) {
    if (!piece) continue;
    const tag = /^<(\/?)(\w+)>$/.exec(piece);
    if (tag) {
      if (tag[1]) { const at = open.lastIndexOf(tag[2]); if (at < 0) continue; open.splice(at, 1); } else open.push(tag[2]);
      current += piece;
    } else if (/^\s+$/.test(piece)) flush();
    else current += piece;
  }
  flush();
  return out;
}

/** Milliseconds to hold a word on screen, so long words and sentence ends breathe. */
export function wordDelay(word, wpm) {
  const text = plain(word);
  const pause = /[.!?]["”’)]*$/.test(text) ? 0.9 : /[,;:]$/.test(text) ? 0.35 : 0;
  return (60000 / wpm) * (0.55 + Math.min(text.length, 14) / 13 + pause);
}

export function matchCategory(tag) {
  const t = tag.toLowerCase();
  const exact = CATEGORIES.find((c) => t.includes(c.toLowerCase()));
  if (exact) return exact;
  const rules = [
    [/\blit\b|poetry|drama|novel|fiction/, 'Literature'],
    [/hist/, 'History'],
    [/bio|chem|phys|math|astro|computer|earth/, 'Science'],
    [/paint|sculpt|music|opera|film|dance|architect|\barts?\b/, 'Fine Arts'],
    [/relig/, 'Religion'], [/myth|legend/, 'Mythology'], [/phil/, 'Philosophy'],
    [/econ|psych|socio|anthro|linguist|poli|social/, 'Social Science'],
    [/geo/, 'Geography'], [/current/, 'Current Events'], [/pop|trash|sport/, 'Pop Culture'], [/other/, 'Other Academic'],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? '';
}

/**
 * Read a packet from pasted text. Numbering and headings are optional: a question
 * ends at its ANSWER line, and anything with [10] parts is a bonus.
 */
export function parsePacketText(text) {
  const tossups = [], bonuses = [];
  let q = null, gap = true;
  const fresh = () => ({ body: '', parts: [], answers: [], field: 'body', category: '' });
  const finish = () => {
    if (q?.answers.length) {
      if (q.parts.length) {
        bonuses.push({
          leadin: fromMarkup(q.body), parts: q.parts.map(fromMarkup),
          answers: q.parts.map((_, k) => fromMarkup(q.answers[k] ?? '')), category: q.category, subcategory: '',
        });
      } else {
        tossups.push({ question: fromMarkup(q.body), answer: fromMarkup(q.answers[0]), category: q.category, subcategory: '' });
      }
    }
    q = null;
  };
  const join = (a, b) => (a ? `${a} ${b}` : b);

  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/ /g, ' ').trim();
    if (!line) { gap = true; continue; }
    const bare = line.replace(/[_*]/g, '').trim();
    const wasGap = gap;
    gap = false;

    if (/^(toss-?ups?|bonus(es)?)\s*:?$/i.test(bare)) { finish(); continue; }

    const answer = /^[_*\s]*answers?[_*\s]*:[_*]*\s*(.*)$/i.exec(line);
    if (answer && q) { q.answers.push(answer[1]); q.field = 'answer'; continue; }

    const tag = /^<([^>]+)>$/.exec(bare);
    if (tag) { if (q) q.category = matchCategory(tag[1]); if (q?.answers.length) q.field = 'done'; continue; }

    const part = /^[_*]*\[(?:\d+)?\s*[emh]?\][_*]*\s*(.*)$/i.exec(line);
    if (part && q) { q.parts.push(part[1]); q.field = 'part'; continue; }

    const numbered = /^[_*]*(?:\d{1,2}|TB)[.)][_*]*\s+(.*)$/i.exec(line);
    const answered = q && (q.field === 'answer' || q.field === 'done');
    if (numbered && (!q || answered || !q.parts.length)) {
      // A number before any answer means the text so far was a heading.
      finish();
      q = { ...fresh(), body: numbered[1] };
      continue;
    }
    if (!q || q.field === 'done' || (answered && wasGap)) { finish(); q = { ...fresh(), body: line }; continue; }

    if (q.field === 'answer') q.answers.push(join(q.answers.pop(), line));
    else if (q.field === 'part') q.parts.push(join(q.parts.pop(), line));
    else q.body = join(q.body, line);
  }
  finish();
  return { tossups, bonuses };
}

/** Force any packet-shaped input into the shape the rest of the app relies on. */
export function normalizePacket(p = {}) {
  const str = (v, max = 6000) => sanitize(String(v ?? '').slice(0, max));
  const name = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const list = (v) => (Array.isArray(v) ? v.slice(0, 60) : []);
  return {
    title: name(p.title) || 'Untitled packet',
    author: name(p.author),
    tossups: list(p.tossups).map((t) => ({
      question: str(t?.question), answer: str(t?.answer), category: name(t?.category, 40), subcategory: name(t?.subcategory, 60),
    })),
    bonuses: list(p.bonuses).map((b) => {
      const parts = list(b?.parts).slice(0, 6).map((x) => str(x));
      return {
        leadin: str(b?.leadin), parts, answers: parts.map((_, k) => str(b?.answers?.[k])),
        category: name(b?.category, 40), subcategory: name(b?.subcategory, 60),
      };
    }),
  };
}
