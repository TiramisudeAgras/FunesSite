// Reading a packet: every question, with ways to play it or borrow from it.

import { act, count, data, download, h, hostGame, refPath, rich, toast } from '../ui.js';

const category = (q) => [...new Set([q.category, q.subcategory])].filter(Boolean).join(', ');

export async function packetView(page, ref) {
  const [packet, mine] = await Promise.all([data.packet(ref), data.packets.list()]);
  document.title = `${packet.title} | Funes`;
  const targets = mine.filter((p) => p.id !== ref.id);

  // Collecting questions: pick one of your packets, then add to it question by question.
  const target = h('select', { id: 'collect' },
    h('option', { value: '' }, 'A new packet'), targets.map((p) => h('option', { value: p.id }, p.title)));
  async function collect(kind, question) {
    if (!target.value) {
      const made = await data.packets.create({ title: 'Collected questions', [kind]: [question] });
      target.append(h('option', { value: made.id }, made.title));
      target.value = made.id;
      toast('Added to a new packet called “Collected questions”.');
      return;
    }
    const current = await data.packets.get(target.value);
    if (current[kind].length >= 60) throw new Error('That packet is full. A packet holds up to 60 of each question type.');
    current[kind].push(question);
    await data.packets.update(target.value, current);
    toast(`Added to “${current.title}”.`);
  }
  // One at a time: each addition reads the packet, then saves it.
  let queue = Promise.resolve();
  const enqueue = (kind, q) => { const job = queue.then(() => collect(kind, q)); queue = job.catch(() => {}); return job; };
  const add = (kind, q) => h('button.quiet.add', {
    onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await enqueue(kind, q); b.textContent = 'Added'; } catch (err) { b.disabled = false; toast(err.message); }
    },
  }, 'Add to packet');

  const tossups = packet.tossups.map((t, k) => h('li.q', h('span.num', String(k + 1)), h('div',
    rich('p.question', t.question), h('p.answer', h('span.label', 'Answer: '), rich('span.line', t.answer)),
    h('p.q-foot', h('span.meta', category(t)), add('tossups', t)))));
  const bonuses = packet.bonuses.map((b, k) => h('li.q', h('span.num', String(k + 1)), h('div',
    rich('p.question', b.leadin),
    b.parts.map((part, i) => h('div.part', h('p.question', h('span.label', '[10] '), rich('span', part)),
      h('p.answer', h('span.label', 'Answer: '), rich('span.line', b.answers[i])))),
    h('p.q-foot', h('span.meta', category(b)), add('bonuses', b)))));

  const body = h('div.packet-body',
    h('section', h('h2', 'Tossups'), tossups.length ? h('ol', tossups) : h('p.empty', 'No tossups yet.')),
    h('section', h('h2', 'Bonuses'), bonuses.length ? h('ol', bonuses) : h('p.empty', 'No bonuses yet.')));
  const hide = h('input', { type: 'checkbox', checked: true, onchange: () => body.classList.toggle('answers-hidden', hide.checked) });
  body.classList.add('answers-hidden');

  const copy = act(async () => {
    const made = await data.packets.create({ ...packet, title: `${packet.title} (copy)` });
    location.hash = `#/packet/${made.id}/edit`;
  });

  page.replaceChildren(
    ref.set ? h('a.back', { href: `#/set/${encodeURIComponent(ref.set)}` }, ref.set) : h('a.back', { href: '#/packets' }, 'My packets'),
    h('div.title-row',
      h('div', h('h1', packet.title),
        h('p.meta', [packet.label ?? packet.author, count(packet.tossups.length, 'tossup'), count(packet.bonuses.length, 'bonus', 'bonuses')].filter(Boolean).join(', '))),
      h('div.actions',
        h('button.primary', { disabled: !packet.tossups.length, onclick: act(() => hostGame(ref)) }, 'Host a game'),
        h('a.button', { href: `#/${refPath(ref)}/practice` }, 'Practice alone'),
        ref.id ? h('a.button', { href: `#/packet/${ref.id}/edit` }, 'Edit') : h('button', { onclick: copy }, 'Copy and edit'))),
    h('div.toolbar',
      h('label.check', hide, ' Hide answers'),
      h('label', { for: 'collect' }, 'Add questions to ', target),
      h('span', h('button.quiet', { onclick: () => download(packet.title, data.packetFile(packet)) }, 'Save as file'), h('button.quiet', { onclick: () => window.print() }, 'Print'))),
    body,
  );
}
