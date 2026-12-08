// Your packets: the list, the editor and importing.

import { CATEGORIES, DISTRIBUTION, fromMarkup, parsePacketText, toMarkup } from '../text.js';
import { act, count, data, download, h, hostGame, rich, store, toast } from '../ui.js';

// ---- Backups. Everything lives in this browser, so the page keeps track of what isn't saved elsewhere.

async function saveBackup() {
  download(`Funes backup ${new Date().toLocaleDateString('en-CA')}`, await data.backup(store.get('record', {})));
  store.set('lastBackup', Date.now());
}

async function openFile(file) {
  const before = (await data.packets.list()).length;
  const result = await data.importFile(await file.text());
  if (result.kind === 'packet') { location.hash = `#/packet/${result.id}`; return; }
  const hasProgress = Object.keys(store.get('record', {})).length > 0;
  if (!hasProgress && result.progress && typeof result.progress === 'object') store.set('record', result.progress);
  // On a fresh browser, everything just restored is already in that backup.
  if (!before) store.set('lastBackup', result.saved);
  toast(`Restored ${count(result.packets, 'packet')} and ${count(result.games, 'game')}.${result.kept ? ` Kept ${result.kept} that were already here and just as new.` : ''}`);
}

export async function packetsView(page) {
  const list = await data.packets.list();
  const lastBackup = store.get('lastBackup', 0);
  const unsaved = list.filter((p) => (p.tossups || p.bonuses) && p.updated > lastBackup).length;
  const redraw = () => packetsView(page);

  const create = act(async () => {
    const made = await data.packets.create({});
    navigator.storage?.persist?.().catch(() => {});
    location.hash = `#/packet/${made.id}/edit`;
  });
  const file = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true, onchange: act(async () => {
      const [picked] = file.files;
      file.value = '';
      if (!picked) return;
      await openFile(picked);
      if (location.hash === '#/packets') await redraw();
    }),
  });

  page.replaceChildren(
    h('div.title-row', h('h1', 'My packets'),
      h('div.actions', h('button.primary', { onclick: create }, 'New packet'), h('button', { onclick: () => file.click() }, 'Open a file'), file)),
    list.length
      ? h('ul.packet-list', list.map((p) => h('li',
        h('a.grow', { href: `#/packet/${p.id}` }, p.title),
        h('span.meta', `${count(p.tossups, 'tossup')}, ${count(p.bonuses, 'bonus', 'bonuses')}`),
        h('a.quiet', { href: `#/packet/${p.id}/edit`, 'aria-label': `Edit ${p.title}` }, 'Edit'),
        h('button.quiet', { disabled: !p.tossups, onclick: act(() => hostGame({ id: p.id })), 'aria-label': `Host ${p.title}` }, 'Host'))))
      : h('div.blank', h('p', 'Nothing here yet. Write a packet from scratch, paste one from Google Docs or Word, or open an archive packet and add questions you like. If someone sent you a packet file, choose “Open a file”.')),
    h('section.backup', { class: unsaved ? 'due' : '' },
      h('div', h('h2', 'Backup'),
        h('p', unsaved ? `${count(unsaved, 'packet')} ${unsaved === 1 ? 'is' : 'are'} saved only in this browser. Clearing your browser data would delete ${unsaved === 1 ? 'it' : 'them'}.`
          : 'Packets, games and practice results are saved in this browser only. A backup file lets you restore them or move to another computer.'),
        lastBackup ? h('p.meta', `Last backup: ${new Date(lastBackup).toLocaleDateString(undefined, { dateStyle: 'long' })}`) : null),
      h('button', { class: unsaved ? 'primary' : '', onclick: act(async () => { await saveBackup(); await redraw(); toast('Backup saved to your downloads. Use “Open a file” to restore it.'); }) }, 'Save a backup')),
  );
}

// ---- Pasting from a document keeps underlining and italics as markup.

function htmlToMarkup(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let out = '';
  const walk = (node, style) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.data.replace(/\s+/g, ' ');
      const [, before, core, after] = /^(\s*)(.*?)(\s*)$/s.exec(text);
      if (!core) { out += text; return; }
      let marked = core;
      if (style.u) marked = `_${marked}_`;
      if (style.i) marked = `*${marked}*`;
      out += before + marked + after;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || /^(STYLE|SCRIPT|TITLE|META)$/.test(node.tagName)) return;
    if (node.tagName === 'BR') { out += '\n'; return; }
    const css = node.getAttribute('style') ?? '';
    const next = {
      u: style.u || node.tagName === 'U' || /text-decoration[^;]*underline/i.test(css),
      i: style.i || /^(I|EM)$/.test(node.tagName) || /font-style:\s*italic/i.test(css),
    };
    if (node.tagName === 'A') next.u = style.u;
    const block = /^(P|DIV|LI|H[1-6]|TR)$/.test(node.tagName);
    if (block) out += '\n';
    for (const child of node.childNodes) walk(child, next);
    if (block) out += '\n';
  };
  walk(doc.body, { u: false, i: false });
  // Word and Docs split one underlined phrase into many pieces; join them again.
  return out.replace(/_( ?)_/g, '$1').replace(/\*( ?)\*/g, '$1').replace(/_( ?)_/g, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function importDialog(onImport) {
  const found = h('p.meta', { role: 'status' }, 'Nothing pasted yet.');
  const go = h('button.primary', { type: 'submit', disabled: true }, 'Add questions');
  let parsed = null;
  const check = () => {
    parsed = parsePacketText(box.value);
    const n = parsed.tossups.length + parsed.bonuses.length;
    found.textContent = !box.value.trim() ? 'Nothing pasted yet.' : n
      ? `Found ${count(parsed.tossups.length, 'tossup')} and ${count(parsed.bonuses.length, 'bonus', 'bonuses')}.`
      : 'No questions found. Each question needs a line that starts with ANSWER:';
    go.disabled = !n;
  };
  const box = h('textarea', {
    rows: 14, id: 'import-box', oninput: check,
    placeholder: '1. This author… For 10 points, name this author of Robinson Crusoe.\nANSWER: Daniel _Defoe_\n<Literature>\n\n1. Lead-in. For 10 points each:\n[10] First part.\nANSWER: _answer_',
    onpaste: (e) => {
      const html = e.clipboardData.getData('text/html');
      if (!html) return;
      e.preventDefault();
      box.setRangeText(htmlToMarkup(html), box.selectionStart, box.selectionEnd, 'end');
      check();
    },
  });
  const dialog = h('dialog', { 'aria-labelledby': 'import-h', onclose: () => dialog.remove() },
    h('form', { method: 'dialog', onsubmit: () => onImport(parsed) },
      h('h2', { id: 'import-h' }, 'Paste questions'),
      h('label', { for: 'import-box' }, 'Copy a packet from Google Docs, Word or a PDF. Underlined answers stay marked when you copy from Docs or Word.'),
      box, found,
      h('div.actions', go, h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
  document.body.append(dialog);
  dialog.showModal();
  box.focus();
}

// ---- The editor

const emptyTossup = () => ({ question: '', answer: '', category: '', subcategory: '' });
const emptyBonus = () => ({ leadin: '', parts: ['', '', ''], answers: ['', '', ''], category: '', subcategory: '' });

export async function editorView(page, id) {
  const packet = await data.packets.get(id);
  document.title = `Editing ${packet.title} | Funes`;

  // ---- Saving happens on its own, one request at a time.
  const status = h('span.meta', { role: 'status' }, 'Saved');
  let timer = null, dirty = false, saving = null;
  function changed() {
    dirty = true;
    status.textContent = 'Saving…';
    clearTimeout(timer);
    timer = setTimeout(save, 700);
    drawBalance();
  }
  async function save() {
    clearTimeout(timer);
    if (saving) await saving;
    if (!dirty) return;
    dirty = false;
    saving = data.packets.update(id, packet)
      .then(() => { if (!dirty) status.textContent = 'Saved'; })
      .catch((e) => { dirty = true; status.textContent = 'Not saved'; toast(`Your last change is not saved. ${e.message}`); timer = setTimeout(save, 5000); })
      .finally(() => { saving = null; });
    await saving;
  }
  const leave = (e) => { if (dirty || saving) { save(); e.preventDefault(); } };
  window.addEventListener('beforeunload', leave);

  // ---- Fields
  function field(label, obj, key, { rows = 2, answer = false } = {}) {
    const preview = answer ? h('span.preview') : null;
    const show = () => { if (preview) preview.replaceChildren(...rich('span', obj[key]).childNodes); };
    const box = h('textarea', { rows, value: toMarkup(obj[key]), oninput: () => { obj[key] = fromMarkup(box.value); show(); fit(); changed(); } });
    const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };
    requestAnimationFrame(fit);
    show();
    return h('label.field', h('span.field-name', label), box, preview);
  }
  const categoryField = (q) => h('label.field.short', h('span.field-name', 'Category'),
    h('select', { onchange: (e) => { q.category = e.target.value; q.subcategory = ''; changed(); } },
      h('option', { value: '' }, 'Not set'),
      (q.category && !CATEGORIES.includes(q.category) ? [q.category, ...CATEGORIES] : CATEGORIES)
        .map((c) => h('option', { value: c, selected: c === q.category }, c))));

  // ---- One question is open at a time; the outline on the left moves between them.
  let kind = 'tossups', at = 0;
  const outline = h('nav.outline', { 'aria-label': 'Questions' });
  const form = h('div.question-form');
  const balance = h('div.balance');
  const summary = (q) => toMarkup(kindOf(q) === 'tossups' ? q.answer : q.answers.filter(Boolean).join(' / ')).replace(/[_*]/g, '').replace(/\s*\[.*?\]/g, '').trim();
  const kindOf = (q) => ('question' in q ? 'tossups' : 'bonuses');

  function open(k, i) { kind = k; at = Math.max(0, Math.min(i, packet[k].length - 1)); drawOutline(); drawForm(); }
  function addQuestion(k) {
    if (packet[k].length >= 60) { toast('A packet holds up to 60 of each question type.'); return; }
    packet[k].push(k === 'tossups' ? emptyTossup() : emptyBonus());
    changed();
    open(k, packet[k].length - 1);
    form.querySelector('textarea')?.focus();
  }
  function drawOutline() {
    outline.replaceChildren(...[['tossups', 'Tossups', 'Add tossup'], ['bonuses', 'Bonuses', 'Add bonus']].map(([k, title, label]) => h('section',
      h('h2', title, h('span.meta', ` ${packet[k].length}`)),
      h('ol', packet[k].map((q, i) => h('li', h('button', {
        'aria-current': k === kind && i === at ? 'true' : null, onclick: () => open(k, i),
      }, h('span.num', String(i + 1)), h('span.clip', summary(q) || 'No answer yet'))))),
      h('button.quiet', { onclick: () => addQuestion(k) }, label))));
  }
  function move(step) {
    const list = packet[kind];
    const to = at + step;
    if (to < 0 || to >= list.length) return;
    [list[at], list[to]] = [list[to], list[at]];
    changed();
    open(kind, to);
  }
  function removeQuestion() {
    const k = kind, i = at;
    const [gone] = packet[k].splice(i, 1);
    changed();
    open(k, i);
    const undo = h('button.quiet', { onclick: () => { packet[k].splice(i, 0, gone); changed(); open(k, i); note.remove(); } }, 'Undo');
    const note = h('p.undo-note', { role: 'status' }, 'Question deleted. ', undo);
    form.prepend(note);
  }
  function drawForm() {
    const q = packet[kind][at];
    if (!q) {
      form.replaceChildren(h('div.blank', h('p', kind === 'tossups' ? 'Start with a tossup: clues from hardest to easiest, ending with “For 10 points, name…”' : 'A bonus has a lead-in and three parts worth 10 points each: one easy, one medium, one hard.'),
        h('div.actions', h('button.primary', { onclick: () => addQuestion('tossups') }, 'Add tossup'), h('button', { onclick: () => addQuestion('bonuses') }, 'Add bonus'), h('button', { onclick: paste }, 'Paste questions'))));
      return;
    }
    const label = kind === 'tossups' ? 'Tossup' : 'Bonus';
    form.replaceChildren(
      h('div.form-head', h('h2', `${label} ${at + 1}`),
        h('div.actions',
          h('button.quiet', { disabled: at === 0, onclick: () => move(-1) }, 'Move up'),
          h('button.quiet', { disabled: at === packet[kind].length - 1, onclick: () => move(1) }, 'Move down'),
          h('button.quiet.danger', { onclick: removeQuestion }, 'Delete'))),
      ...(kind === 'tossups'
        ? [field('Question', q, 'question', { rows: 8 }), field('Answer', q, 'answer', { answer: true })]
        : [field('Lead-in', q, 'leadin'), ...q.parts.map((_, i) => h('fieldset', h('legend', `Part ${i + 1}, 10 points`),
          field('Question', q.parts, i), field('Answer', q.answers, i, { answer: true })))]),
      categoryField(q),
      h('p.hint', 'Write _Defoe_ to mark the part players must say, and *Moby-Dick* for italics. Put other answers in brackets: Daniel _Defoe_ [accept _Foe_; prompt on _Daniel_].'),
    );
  }
  form.addEventListener('focusout', drawOutlineSoon);
  let outlineTimer;
  function drawOutlineSoon() { clearTimeout(outlineTimer); outlineTimer = setTimeout(() => { if (!outline.contains(document.activeElement)) drawOutline(); }, 150); }

  function drawBalance() {
    const tally = (k, cats) => packet[k].filter((q) => cats.includes(q.category)).length;
    balance.replaceChildren(h('table',
      h('caption', 'Compared with a 20/20 ACF packet'),
      h('thead', h('tr', h('th', { scope: 'col' }, 'Category'), h('th', { scope: 'col' }, 'Tossups'), h('th', { scope: 'col' }, 'Bonuses'))),
      h('tbody', DISTRIBUTION.map(({ label, cats, target }) => h('tr', h('th', { scope: 'row' }, label),
        ['tossups', 'bonuses'].map((k) => {
          const n = tally(k, cats);
          return h('td', { class: n === target ? 'met' : n > target ? 'over' : '' }, `${n} of ${target}`);
        }))))));
  }

  const paste = () => importDialog((parsed) => {
    const room = (k) => parsed[k].slice(0, 60 - packet[k].length);
    const tossups = room('tossups'), bonuses = room('bonuses');
    packet.tossups.push(...tossups);
    packet.bonuses.push(...bonuses);
    changed();
    open(tossups.length ? 'tossups' : 'bonuses', tossups.length ? packet.tossups.length - tossups.length : packet.bonuses.length - bonuses.length);
    toast(`Added ${count(tossups.length, 'tossup')} and ${count(bonuses.length, 'bonus', 'bonuses')}.`);
  });

  const remove = act(async () => {
    if (!window.confirm(`Delete “${packet.title}”? This can’t be undone.`)) return;
    clearTimeout(timer);
    if (saving) await saving;
    await data.packets.remove(id);
    dirty = false;
    location.hash = '#/packets';
  });

  page.classList.add('wide');
  page.replaceChildren(
    h('a.back', { href: '#/packets' }, 'My packets'),
    h('div.editor-head',
      h('label.field', h('span.field-name', 'Packet title'), h('input.title-input', { value: packet.title, maxlength: 200, oninput: (e) => { packet.title = e.target.value; changed(); } })),
      h('label.field', h('span.field-name', 'Written by'), h('input', { value: packet.author, maxlength: 200, oninput: (e) => { packet.author = e.target.value; changed(); } })),
      h('div.actions', status,
        h('button', { onclick: paste }, 'Paste questions'),
        h('button', { onclick: () => download(packet.title, data.packetFile(packet)) }, 'Save as file'),
        h('a.button.primary', { href: `#/packet/${id}`, onclick: async (e) => { e.preventDefault(); await save(); if (!dirty) location.hash = `#/packet/${id}`; } }, 'Done'))),
    h('div.editor', outline, form, h('aside', balance, h('button.quiet.danger', { onclick: remove }, 'Delete packet'))),
  );
  open('tossups', 0);
  drawBalance();

  return () => { window.removeEventListener('beforeunload', leave); clearTimeout(outlineTimer); if (dirty) save(); };
}
