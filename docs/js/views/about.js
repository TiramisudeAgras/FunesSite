// "About Funes": what the site does, where work is kept, and where the name comes from.

import { h } from '../ui.js';

const link = (href, text) => h('a', { href }, text);
const item = (title, ...text) => h('li', h('strong', title), ' ', text);

export async function aboutView(page) {
  page.replaceChildren(h('article.guide',
    h('h1', 'About Funes'),
    h('p.lead', 'Funes is a free place to find, write and play ACF-style quiz bowl packets. There is nothing to install and no account to create.'),

    h('h2', 'What you can do'),
    h('ul.plain',
      item('Explore.', 'The ', link('#/', 'archive'), ' has ACF Fall, Winter, Regionals and Nationals, plus hundreds of other sets. Packets you have opened also work without internet.'),
      item('Write.', 'Make your own in ', link('#/packets', 'My packets'), ', paste one from Google Docs or Word, or collect questions from the archive. “Save as file” lets you send a packet to a friend.'),
      item('Host.', 'Read aloud and click whoever buzzes. Funes keeps score for two to six teams, with or without bonuses. New to it? See ', link('#/how-to-host', 'How to host'), '.'),
      item('Practice.', 'Play alone at your own reading speed, and see how you do in each category under ', link('#/progress', 'Progress'), '.')),

    h('h2', 'Where your work is saved'),
    h('p', 'Your packets, games and results stay in this browser, on this device. They aren’t uploaded anywhere, but clearing your browser data deletes them. To keep them safe or move to another computer, use “Save a backup” in ', link('#/packets', 'My packets'), '. “Open a file” brings everything back.'),

    h('h2', 'Using the packets'),
    h('p', 'Archive packets belong to the people who wrote them and are shared for study and practice. Please don’t use them for tournaments or anything involving money without the authors’ permission.'),

    h('h2', 'The name'),
    h('p', 'The name Funes (pronounced FOOH-NESS) is inspired by ', h('i', { lang: 'es' }, 'Funes el memorioso'), ', a ',
      h('a', { href: 'https://en.wikipedia.org/wiki/Funes_the_Memorious', target: '_blank', rel: 'noopener' }, 'short story'),
      ' by Jorge Luis Borges.'),
    h('p', 'In it, Ireneo Funes falls from a horse and can no longer forget anything: every page he reads, every cloud he has ever seen. It sounds like a gift, until he tries to remember a single day and it takes him a whole day to do it.'),

    h('figure.epigraph',
      h('blockquote', '“What is kindness but the performance of an act … beneficial to another and unrequired?”'),
      h('figcaption', 'Amor Towles, ', h('cite', 'The Lincoln Highway')))));
}
