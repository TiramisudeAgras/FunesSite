// "How to host", written for someone running their first game.

import { h } from '../ui.js';

const step = (title, ...body) => h('li', h('h2', title), body.map((p) => h('p', p)));

export async function guideView(page) {
  page.replaceChildren(h('article.guide',
    h('h1', 'How to host a game'),
    h('p.lead', 'You read the questions and click who buzzed. Funes does the scoring. A full game takes about 40 minutes.'),
    h('ol.steps',
      step('Choose how people will buzz', 'Use a buzzer set, a buzzer app, raised hands, or have people say “buzz”. If it’s close, you decide who was first.'),
      step('Pick a packet', ['In the ', h('a', { href: '#/' }, 'archive'), ', ACF Fall is the easiest set and Nationals is the hardest. Open a packet and choose “Host a game”.']),
      step('Add the players', 'Type names under each team, then start. In a hurry? Skip the names and click the team that buzzes.', 'Playing with more than two teams? Click “Add a team”. You can have up to six.'),
      step('Read the tossup', 'Click “Start reading” and read aloud. Anyone can buzz at any moment, so stop as soon as someone does, and click their name.', 'If nobody buzzes before the end, click “Finished reading” and give them five seconds.'),
      step('Judge the answer', 'The answer is under the question. The underlined words are the part they must say. If the answer says “prompt on” what they said, ask them to be more specific.', 'Click “Correct” or “Wrong”. After a wrong answer, keep reading from where you stopped so the other team can try. With more than two teams, each of them gets one try.'),
      step('Read the bonus', 'The team that got the tossup gets three more questions, worth 10 points each. They can talk it over. Only that team answers.', 'Want a faster game? Check “Only do tossups” before you start, and there are no bonuses.'),
      step('Repeat for 20 tossups', 'Clicked the wrong thing? “Undo” takes you back one step, as many times as you need. The game is saved after every click, so you can close the page and continue from Games.'),
      step('Share the result', 'When the game ends, “Copy result” gives you the score and who scored, ready to paste in a team chat. “Save as spreadsheet” makes a scoresheet file that opens in Excel or Google Sheets.', 'Substituting? Use “Edit players” at halftime. Each player’s stats count only the tossups they were in for. With “Show the words as we go”, Funes also notes how far into each question the correct buzzes came.',
        ['Games keeps every game, and its “Player stats” add up each player across all of them, including points per 20 tossups heard. Type names the same way each time so they match. ', h('a', { href: '#/games' }, 'See your games'), '.'])),
    h('h2', 'Scoring'),
    h('ul.plain',
      h('li', 'A correct tossup is worth 10 points.'),
      h('li', 'Interrupting the question with a wrong answer costs 5 points. Only the first team to do it loses points.'),
      h('li', 'A wrong answer after the question is finished costs nothing.'),
      h('li', 'A tie after 20 tossups goes to sudden death if the packet has extra tossups. With more than two teams, only those tied for first play it.')),
    h('h2', 'When something goes wrong'),
    h('ul.plain',
      h('li', 'Misread a question, or found a mistake in it? Click “Throw out tossup” or “Throw out bonus”. The next one in the packet replaces it, and anything answered on the thrown-out tossup no longer counts. Packets usually have spare tossups at the end for this.'),
      h('li', 'Reading from a laptop across the table, or from a tablet? “Question text” in the side column makes the question larger or smaller.'),
      h('li', 'While a game is open, Funes asks the screen to stay on, so it doesn’t dim halfway through a tossup.')),
    h('h2', 'Showing the game on a big screen'),
    h('p', 'During a game, click “Open audience window” and put that window on the projector, or share only that window in a call. It shows the score, and the question if you chose “Show the words as we go”. Keep your own window private, because it shows the answers. Press F in that window to make it fill the screen.'),
    h('h2', 'Keyboard shortcuts'),
    h('table.keys-table', h('tbody', [
      ['Space', 'Start reading, finish reading, next tossup'], ['1 to 9', 'The player with that number buzzed'],
      ['C', 'Correct'], ['X', 'Wrong'], ['D', 'Nobody has it'], ['U', 'Undo'],
    ].map(([k, what]) => h('tr', h('th', { scope: 'row' }, k), h('td', what))))),
    h('div.actions', h('a.button.primary', { href: '#/' }, 'Pick a packet'))));
}
