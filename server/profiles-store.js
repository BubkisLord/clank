// Career stats: one JSON file per person in data/profiles (or $CLANK_DATA/profiles).
// There are no accounts. Each browser keeps a random secret key (localStorage) and sends it when it
// joins; the profile id is a hash of that key, so the id can be shown to everyone without letting
// anyone else write to the record. Clearing the browser's storage starts a new profile.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.CLANK_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DIR = path.join(ROOT, 'profiles');
const ID_RE = /^[a-f0-9]{16}$/;
const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const RECENT = 12;

const file = (id) => path.join(DIR, `${id}.json`);

// the public id for a secret key, or null if the key is malformed
export function profileIdFor(key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return null;
  return crypto.createHash('sha256').update('clank-profile:' + key).digest('hex').slice(0, 16);
}

const blank = (id) => ({
  id, name: null, createdAt: new Date().toISOString(), updatedAt: null,
  games: 0, wins: 0, escaped: 0, rescued: 0, lost: 0, endedEarly: 0,
  scored: 0, scoreSum: 0, best: null, placeSum: 0, rivalsSum: 0,
  artifacts: 0, artifactPoints: 0, bestArtifact: 0, monsters: 0, acquired: 0, damage: 0,
  dragonGames: 0, dragonWins: 0, cards: {}, recent: [],
});

export function readProfile(id) {
  if (!ID_RE.test(id || '')) return null;
  try { return { ...blank(id), ...JSON.parse(fs.readFileSync(file(id), 'utf8')), id }; } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`profile ${id} could not be read: ${e.message}`);
    return null;
  }
}

function writeProfile(prof) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${file(prof.id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(prof));
  fs.renameSync(tmp, file(prof.id));
}

// What a finished game means for each person with a profile (bots have none). Pure, for tests.
// called: the game was ended early by a vote.
export function outcomesOf(game) {
  if (game.phase !== 'ended' || !game.results) return [];
  // ended by a vote before any thief held an Artifact: an abandoned game, not a result (and no free wins against bots)
  if (game.endedEarly && !game.players.some((p) => p.artifacts.length)) return [];
  const thieves = game.results.filter((r) => !r.dragon);
  const out = [];
  for (const p of game.players) {
    if (!p.profileId || p.bot) continue;
    const t = p.tally || { monsters: 0, acquired: 0, damage: 0, cards: {} };
    const base = { profileId: p.profileId, name: p.name, players: game.players.length, bots: game.players.filter((x) => x.bot).length, called: !!game.endedEarly, tally: t };
    if (p.role === 'dragon') {
      const row = game.results.find((r) => r.pid === p.id);
      out.push({ ...base, dragon: true, won: !!row?.won, place: null, of: thieves.length, total: null, survived: null, artifacts: [] });
      continue;
    }
    const i = thieves.findIndex((r) => r.pid === p.id);
    const r = thieves[i];
    if (!r) continue;
    out.push({
      ...base, dragon: false, won: i === 0 && r.total != null, place: i + 1, of: thieves.length,
      total: r.total, survived: r.survived, artifacts: [...p.artifacts],
      // inside: still in the dungeon when a vote ended the game (scored as if out, but neither escaped nor lost)
      fate: p.status === 'escaped' ? 'escaped' : p.status === 'ko' ? (p.koRescued ? 'rescued' : 'lost') : 'inside',
    });
  }
  return out;
}

export function applyOutcome(prof, o, at = new Date().toISOString()) {
  prof.name = o.name;
  prof.updatedAt = at;
  prof.games++;
  if (o.won) prof.wins++;
  if (o.called) prof.endedEarly++;
  prof.monsters += o.tally.monsters;
  prof.acquired += o.tally.acquired;
  prof.damage += o.tally.damage;
  for (const [id, n] of Object.entries(o.tally.cards || {})) prof.cards[id] = (prof.cards[id] || 0) + n;
  if (o.dragon) { prof.dragonGames++; if (o.won) prof.dragonWins++; } else {
    if (o.fate === 'escaped' || o.fate === 'rescued' || o.fate === 'lost') prof[o.fate]++;
    if (o.total != null) { prof.scored++; prof.scoreSum += o.total; prof.best = Math.max(prof.best ?? 0, o.total); }
    prof.placeSum += o.place;
    prof.rivalsSum += o.of - 1;
    prof.artifacts += o.artifacts.length;
    prof.artifactPoints += o.artifacts.reduce((s, v) => s + v, 0);
    prof.bestArtifact = Math.max(prof.bestArtifact, ...o.artifacts, 0);
  }
  prof.recent = [{ at, won: o.won, dragon: o.dragon, place: o.place, of: o.of, total: o.total, fate: o.fate ?? null, players: o.players, bots: o.bots, called: o.called }, ...prof.recent].slice(0, RECENT);
  return prof;
}

// Record a finished game for everyone in it who has a profile. Safe to call more than once per game.
export function recordGame(game) {
  if (game.statsRecorded) return;
  game.statsRecorded = true;
  for (const o of outcomesOf(game)) {
    try { writeProfile(applyOutcome(readProfile(o.profileId) || blank(o.profileId), o)); } catch (e) { console.warn(`could not save stats for ${o.name}: ${e.message}`); }
  }
}

// What anyone may see of a profile: the record without the per-card counts (just the favourites)
export function publicProfile(id) {
  const p = readProfile(id);
  if (!p) return null;
  const { cards, ...rest } = p;
  const favourites = Object.entries(cards).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([card, n]) => ({ card, n }));
  return { ...rest, favourites };
}
