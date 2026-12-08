// One hosted game, following the ACF gameplay rules:
// 20 tossups, +10 correct, -5 for the first wrong interruption, 3-part bonuses worth 30,
// no powers, and sudden-death tossups without bonuses if the score is tied.
// ACF games have two teams. With more, every other team may answer after a miss, and
// only the teams tied for first play sudden death.

import { normalizePacket, wordDelay, words } from './text.js';

export const REGULATION = 20;
export const MAX_TEAMS = 6;
const UNDO_STEPS = 120;

/** Something the host tried that the rules or the moment don't allow. */
export class GameError extends Error {}

const need = (ok, message) => { if (!ok) throw new GameError(message); };
const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
const copy = (v) => JSON.parse(JSON.stringify(v));

const newState = () => ({
  phase: 'lobby', // lobby, ready, reading, finished, buzzed, bonus, done, over
  index: 0, bonusIndex: 0, word: 0,
  buzz: null, lockedOut: [], attempts: [], bonus: null,
  results: [],
});

export class Game {
  constructor({ id, packet, mode = 'aloud', wpm = 190, tossupsOnly = false }) {
    need(packet?.tossups?.length, 'That packet has no tossups yet. Add at least one before hosting.');
    Object.assign(this, { id, mode, wpm, tossupsOnly: Boolean(tossupsOnly) });
    this.packet = { ...normalizePacket(packet), set: packet.set, number: packet.number };
    this.regulation = Math.min(REGULATION, this.packet.tossups.length);
    this.split = this.packet.tossups.map((t) => words(t.question));
    this.teams = [{ name: 'Team A' }, { name: 'Team B' }];
    this.players = [];
    this.nextPlayer = 1;
    this.state = newState();
    this.history = [];
  }

  // ---- Saving

  toJSON() {
    const { id, mode, wpm, tossupsOnly, packet, teams, players, nextPlayer, state, history } = this;
    return copy({ id, mode, wpm, tossupsOnly, packet, teams, players, nextPlayer, state, history });
  }

  static restore(saved) {
    const game = new Game(saved);
    const { teams, players, nextPlayer, state, history } = copy(saved);
    return Object.assign(game, { teams, players, nextPlayer, state, history });
  }

  /** Start from another game's teams and settings, for the next packet. */
  copyTeams(other) {
    this.teams = copy(other.teams);
    this.players = copy(other.players.filter((p) => p.active));
    this.nextPlayer = other.nextPlayer;
    this.mode = other.mode;
    this.wpm = other.wpm;
    this.tossupsOnly = other.tossupsOnly;
  }

  // ---- Teams

  addPlayer(name, team) {
    const clean = cleanName(name);
    need(clean, 'Type a name first.');
    need(this.teams[team], 'That team is not in this game.');
    need(this.players.filter((p) => p.active).length < 40, 'That is too many players.');
    const player = { id: this.nextPlayer++, name: clean, team, active: true };
    this.players.push(player);
    return player;
  }

  player(id) {
    const found = this.players.find((p) => p.id === id && p.active);
    need(found, 'That player is not in this game.');
    return found;
  }

  removePlayer(id) {
    const player = this.player(id);
    const left = this.players.filter((p) => p.active && p.team === player.team).length;
    need(this.state.phase === 'lobby' || left > 1, 'A team needs at least one player. Add the new player first.');
    player.active = false;
  }

  addTeam() {
    need(this.state.phase === 'lobby', 'Teams can only be added before the game starts.');
    need(this.teams.length < MAX_TEAMS, `A game can have up to ${MAX_TEAMS} teams.`);
    const free = [...'ABCDEF'].map((x) => `Team ${x}`).find((name) => !this.teams.some((t) => t.name === name));
    this.teams.push({ name: free ?? `Team ${this.teams.length + 1}` });
  }

  removeTeam(team) {
    need(this.state.phase === 'lobby', 'Teams can only be removed before the game starts.');
    need(this.teams[team], 'That team is not in this game.');
    need(this.teams.length > 2, 'A game needs at least two teams.');
    this.teams.splice(team, 1);
    this.players = this.players.filter((p) => p.team !== team);
    for (const p of this.players) if (p.team > team) p.team--;
  }

  renameTeam(team, name) {
    const clean = cleanName(name);
    if (!this.teams[team] || !clean) return;
    // A team without named players is listed under its own name.
    for (const p of this.players) if (p.team === team && p.name === this.teams[team].name) p.name = clean;
    this.teams[team].name = clean;
  }

  // ---- Scoring

  score() {
    const g = this.state;
    const totals = this.teams.map(() => 0);
    const add = (r) => {
      for (const a of r.attempts) totals[a.team] += a.points;
      if (r.bonus) totals[r.bonus.team] += r.bonus.parts.filter(Boolean).length * 10;
    };
    g.results.forEach(add);
    if (g.phase !== 'done' && g.phase !== 'over') add(g);
    return totals;
  }

  /** The teams in first place: one, or several when tied. */
  leaders() {
    const score = this.score();
    const best = Math.max(...score);
    return score.flatMap((n, k) => (n === best ? [k] : []));
  }

  get overtime() { return this.state.index >= this.regulation; }

  // ---- Play

  /** Everything the host can do. A refused action changes nothing. */
  act(action, data = {}) {
    const g = this.state;
    const setup = {
      undo: () => { need(this.history.length, 'Nothing to undo.'); this.state = JSON.parse(this.history.pop()); },
      addPlayer: () => this.addPlayer(data.name, data.team),
      removePlayer: () => this.removePlayer(data.player),
      addTeam: () => this.addTeam(),
      removeTeam: () => this.removeTeam(data.team),
      movePlayer: () => {
        need(g.phase === 'lobby', 'Players can only change teams before the game starts.');
        const p = this.player(data.player);
        need(this.teams[data.team], 'That team is not in this game.');
        p.team = data.team;
      },
      renameTeam: () => this.renameTeam(data.team, data.name),
      settings: () => {
        if (['aloud', 'screen'].includes(data.mode) && ['lobby', 'ready', 'done'].includes(g.phase)) this.mode = data.mode;
        if (typeof data.tossupsOnly === 'boolean' && g.phase === 'lobby') this.tossupsOnly = data.tossupsOnly;
        if (Number.isFinite(data.wpm)) this.wpm = Math.min(400, Math.max(80, data.wpm));
      },
    }[action];
    if (setup) { setup(); return; }

    const play = {
      start: () => {
        need(g.phase === 'lobby', 'The game has already started.');
        // With no names entered, the host clicks the team itself.
        this.teams.forEach((t, k) => { if (!this.players.some((p) => p.active && p.team === k)) this.addPlayer(t.name, k); });
        g.phase = 'ready';
      },
      read: () => { need(g.phase === 'ready', 'This tossup has already been started.'); g.phase = 'reading'; },
      finish: () => { need(g.phase === 'reading', 'Nothing is being read.'); g.word = this.split[g.index].length; g.phase = 'finished'; },
      buzz: () => {
        const player = this.player(data.player);
        need(['reading', 'finished'].includes(g.phase), 'There is no live tossup.');
        need(!g.lockedOut.includes(player.team), 'That team cannot answer this tossup.');
        g.buzz = { player: player.id, team: player.team, interrupt: g.phase === 'reading' };
        g.phase = 'buzzed';
      },
      judge: () => this.judge(Boolean(data.correct)),
      dead: () => { need(['reading', 'finished'].includes(g.phase), 'There is no live tossup.'); this.close(); },
      part: () => {
        need(g.phase === 'bonus', 'There is no live bonus.');
        g.bonus.parts[g.bonus.parts.indexOf(null)] = Boolean(data.correct);
        if (!g.bonus.parts.includes(null)) this.close();
      },
      next: () => {
        need(g.phase === 'done', 'Finish this tossup first.');
        const tied = this.leaders();
        Object.assign(g, { index: g.index + 1, word: 0, buzz: null, lockedOut: [], attempts: [], bonus: null, phase: 'ready' });
        // Sudden death is only between the teams tied for first.
        if (this.overtime) g.lockedOut = this.teams.map((_, k) => k).filter((k) => !tied.includes(k));
      },
      end: () => { need(!['lobby', 'over'].includes(g.phase), 'There is no game to end.'); if (g.phase !== 'done') this.record(); g.phase = 'over'; },
    }[action];
    need(play, 'Unknown action.');
    const before = JSON.stringify(g);
    play();
    this.history.push(before);
    if (this.history.length > UNDO_STEPS) this.history.shift();
  }

  judge(correct) {
    const g = this.state;
    need(g.phase === 'buzzed', 'Nobody has buzzed.');
    const { player, team, interrupt } = g.buzz;
    const negged = g.attempts.some((a) => a.points < 0);
    const points = correct ? 10 : interrupt && !negged ? -5 : 0;
    g.attempts.push({ player, team, points });
    g.buzz = null;

    if (correct) {
      const bonus = this.overtime || this.tossupsOnly ? null : this.packet.bonuses[g.bonusIndex];
      if (!bonus?.parts.length) { this.close(); return; }
      g.bonus = { team, index: g.bonusIndex++, parts: bonus.parts.map(() => null) };
      g.phase = 'bonus';
      return;
    }
    g.lockedOut.push(team);
    // In overtime a neg can also leave one team alone in front, which ends the game.
    if (g.lockedOut.length === this.teams.length || (this.overtime && this.leaders().length === 1)) { this.close(); return; }
    g.phase = interrupt ? 'reading' : 'finished';
  }

  record() {
    const g = this.state;
    g.results.push({ index: g.index, attempts: g.attempts, bonus: g.bonus });
  }

  close() {
    const g = this.state;
    this.record();
    g.phase = 'done';
    const played = g.index + 1;
    if ((played >= this.regulation && this.leaders().length === 1) || played >= this.packet.tossups.length) g.phase = 'over';
  }

  /** Reveal one more word. Returns the delay before the next, or null when nothing is left. */
  tick() {
    const g = this.state;
    if (this.mode !== 'screen' || g.phase !== 'reading') return null;
    const list = this.split[g.index];
    if (g.word < list.length) g.word++;
    if (g.word >= list.length) { g.phase = 'finished'; return null; }
    return wordDelay(list[g.word - 1], this.wpm);
  }

  // ---- What each window shows. The audience never gets unread text or a live answer.

  view({ host = false } = {}) {
    const g = this.state;
    const settled = g.phase === 'done' || g.phase === 'over';
    const started = g.phase !== 'lobby';
    const tossup = this.packet.tossups[g.index];
    const bonus = g.bonus && this.packet.bonuses[g.bonus.index];
    const base = copy({
      mode: this.mode, wpm: this.wpm, tossupsOnly: this.tossupsOnly, teams: this.teams, players: this.players, score: this.score(), leaders: this.leaders(),
      regulation: this.regulation, overtime: started && this.overtime,
      phase: g.phase, index: g.index, buzz: g.buzz, lockedOut: g.lockedOut, attempts: g.attempts, results: g.results,
      halftime: g.phase === 'done' && this.regulation === REGULATION && g.index === REGULATION / 2 - 1,
    });
    if (host) {
      return {
        ...base, title: this.packet.title, set: this.packet.set, number: this.packet.number, word: g.word, canUndo: this.history.length > 0,
        tossup: started ? { ...tossup, words: this.split[g.index] } : null,
        bonus: bonus ? { team: g.bonus.team, marks: [...g.bonus.parts], leadin: bonus.leadin, parts: bonus.parts, answers: bonus.answers } : null,
      };
    }
    const onScreen = this.mode === 'screen';
    const answered = settled || g.phase === 'bonus';
    const live = bonus ? g.bonus.parts.indexOf(null) : -1;
    return {
      ...base,
      // The packet's name would let players look it up, so it waits for the end.
      title: g.phase === 'over' ? this.packet.title : '',
      tossup: started ? {
        words: answered ? this.split[g.index] : onScreen ? this.split[g.index].slice(0, g.word) : [],
        answer: answered ? tossup.answer : null,
      } : null,
      bonus: bonus ? {
        team: g.bonus.team, marks: [...g.bonus.parts], leadin: onScreen || settled ? bonus.leadin : '',
        parts: bonus.parts.map((p, k) => (settled || (onScreen && (live < 0 || k <= live)) ? p : null)),
        answers: bonus.answers.map((a, k) => (g.bonus.parts[k] === null ? null : a)),
      } : null,
    };
  }
}
