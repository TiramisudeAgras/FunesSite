// Everything Funes remembers: the archive, your packets, your games and backups.
// The database and fetch are passed in, so the tests can stand in for both.

import { buzzPoints, Game, tossupsHeard } from './game.js';
import { normalizePacket } from './text.js';

const API = 'https://www.qbreader.org/api';
const DAY = 24 * 60 * 60 * 1000;

export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const validId = (id) => typeof id === 'string' && /^[a-z0-9]{16}$/.test(id);
const time = (v) => (Number.isFinite(v) ? v : 0);

export function createData(db, fetcher = (...args) => fetch(...args)) {
  // ---- Archive. Each packet is requested from QB Reader once, then kept.

  const pending = new Map();
  function once(key, work) {
    if (!pending.has(key)) pending.set(key, work().finally(() => pending.delete(key)));
    return pending.get(key);
  }

  async function request(path) {
    let res;
    try {
      res = await fetcher(`${API}/${path}`, { signal: AbortSignal.timeout(20000) });
    } catch {
      throw new Error('Could not reach the packet archive. Check your internet connection and try again. Packets you have already opened still work.');
    }
    if (!res.ok) throw new Error(`The packet archive answered with an error (${res.status}). Try again in a minute.`);
    return res.json();
  }

  async function sets() {
    const saved = await db.get('misc', 'sets');
    if (saved && Date.now() - saved.at < DAY) return saved.list;
    return once('sets', async () => {
      try {
        const { setList } = await request('set-list?expand=true&includeCounts=true');
        const list = setList.filter((s) => s.packetsCount > 0).map((s) => ({
          name: String(s.setName), year: s.year, difficulty: s.difficulty, packets: s.packetsCount, tossups: s.tossupsCount, bonuses: s.bonusesCount,
        }));
        await db.put('misc', 'sets', { at: Date.now(), list });
        return list;
      } catch (e) {
        if (saved) return saved.list; // an old list beats none
        throw e;
      }
    });
  }

  async function find(name) {
    const set = (await sets()).find((s) => s.name === name);
    if (!set) throw new Error('That set is not in the archive.');
    return set;
  }

  /** A set plus the names of the packets already saved here. */
  async function set(name) {
    const found = await find(name);
    return { ...found, saved: (await db.get('misc', `labels:${name}`)) ?? {} };
  }

  async function archivePacket(name, number) {
    const key = `${name}|${number}`;
    const saved = await db.get('archive', key);
    if (saved) return saved;
    const { packets } = await find(name);
    if (!Number.isInteger(number) || number < 1 || number > packets) throw new Error('That set has no packet with this number.');
    return once(key, async () => {
      const raw = await request(`packet?setName=${encodeURIComponent(name)}&packetNumber=${number}`);
      if (!raw.tossups?.length && !raw.bonuses?.length) throw new Error('The archive has no questions for this packet.');
      const result = {
        ...normalizePacket({ ...raw, title: `${name}, packet ${number}` }),
        set: name, number, label: String(raw.packet?.name ?? `Packet ${number}`).slice(0, 200),
      };
      await db.put('archive', key, result);
      await remember(name, number, result.label);
      return result;
    });
  }

  let labels = Promise.resolve();
  function remember(name, number, label) {
    labels = labels.catch(() => {}).then(async () => {
      const known = (await db.get('misc', `labels:${name}`)) ?? {};
      await db.put('misc', `labels:${name}`, { ...known, [number]: label });
    });
    return labels;
  }

  // ---- Your packets

  const packets = {
    async list() {
      return (await db.all('packets')).sort((a, b) => b.updated - a.updated)
        .map((p) => ({ id: p.id, title: p.title, author: p.author, updated: p.updated, tossups: p.tossups.length, bonuses: p.bonuses.length }));
    },
    async get(id) {
      const found = await db.get('packets', id);
      if (!found) throw new Error('That packet is not saved in this browser. If someone shared it with you, ask them for the packet file and open it from My packets.');
      return found;
    },
    async create(input) {
      const record = { id: newId(), updated: Date.now(), ...normalizePacket(input) };
      await db.put('packets', record.id, record);
      return record;
    },
    async update(id, input) {
      await packets.get(id); // a packet deleted in another tab stays deleted
      const record = { id, updated: Date.now(), ...normalizePacket(input) };
      await db.put('packets', id, record);
      return record;
    },
    remove: (id) => db.remove('packets', id),
  };

  const packet = (ref) => (ref.id ? packets.get(ref.id) : archivePacket(ref.set, ref.number));

  // ---- Games

  const games = {
    async list() {
      return (await db.all('games')).sort((a, b) => b.updated - a.updated).map((saved) => {
        const game = Game.restore(saved);
        const { results } = game.state;
        // One line per named player who took part, for stats across games.
        const tries = results.flatMap((r) => r.attempts);
        const players = game.players
          .filter((p) => p.name !== game.teams[p.team]?.name && (p.active || tries.some((a) => a.player === p.id)))
          .map((p) => {
            const mine = tries.filter((a) => a.player === p.id);
            const buzzes = buzzPoints(results, p.id);
            return {
              name: p.name, team: game.teams[p.team]?.name ?? '', heard: tossupsHeard(results, p),
              tens: mine.filter((a) => a.points === 10).length, negs: mine.filter((a) => a.points < 0).length,
              buzzSum: buzzes.reduce((a, b) => a + b, 0), buzzN: buzzes.length,
            };
          });
        return {
          id: saved.id, updated: saved.updated, title: game.packet.title, teams: game.teams.map((t) => t.name), score: game.score(),
          phase: game.state.phase, gameIndex: game.gameIndex, heard: results.length, players,
        };
      });
    },
    async get(id) {
      const saved = await db.get('games', id);
      if (!saved) throw new Error('That game is not saved in this browser.');
      return Game.restore(saved);
    },
    async save(game) { await db.put('games', game.id, { ...game.toJSON(), updated: Date.now() }); },
    async create(ref, previous = null) {
      const game = new Game({ id: newId(), packet: await packet(ref) });
      if (previous) game.copyTeams(previous);
      await games.save(game);
      return game;
    },
    remove: (id) => db.remove('games', id),
  };

  // ---- Files: one packet to share, or everything as a backup.

  const packetFile = ({ title, author, tossups, bonuses }) => ({ app: 'funes', kind: 'packet', title, author, tossups, bonuses });

  async function backup(progress) {
    return { app: 'funes', kind: 'backup', version: 1, saved: Date.now(), packets: await db.all('packets'), games: await db.all('games'), progress };
  }

  /** Bring in a file. When both sides have the same packet or game, the one edited last wins. */
  async function importFile(text) {
    let file = null;
    try { file = JSON.parse(text); } catch { /* reported below */ }
    if (file?.kind === 'backup' && Array.isArray(file.packets)) {
      const result = { kind: 'backup', packets: 0, games: 0, kept: 0, progress: file.progress ?? null, saved: time(file.saved) };
      const bring = async (store, id, updated, record) => {
        const mine = await db.get(store, id);
        if (mine && mine.updated >= updated) { result.kept++; return; }
        await db.put(store, id, record);
        result[store]++;
      };
      for (const p of file.packets) {
        if (!p || typeof p !== 'object') continue;
        const id = validId(p.id) ? p.id : newId();
        await bring('packets', id, time(p.updated), { id, updated: time(p.updated), ...normalizePacket(p) });
      }
      for (const g of Array.isArray(file.games) ? file.games : []) {
        let game;
        try { game = Game.restore(g); game.view({ host: true }); } catch { continue; } // skip anything damaged
        if (validId(game.id)) await bring('games', game.id, time(g.updated), { ...game.toJSON(), updated: time(g.updated) });
      }
      return result;
    }
    if (!Array.isArray(file?.tossups) && !Array.isArray(file?.bonuses)) throw new Error('That file is not a Funes packet or backup.');
    const made = await packets.create(file);
    return { kind: 'packet', id: made.id, title: made.title };
  }

  return { sets, set, archivePacket, packets, packet, games, packetFile, backup, importFile };
}
