// Career stats: what a finished game records for each person (server/profiles-store.js).
import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CLANK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'clank-profiles-'));
const { Game } = await import('../server/game/engine.js');
const { givesOf, CARD_DEFS } = await import('../server/game/cards/index.js');
const { profileIdFor, outcomesOf, recordGame, publicProfile } = await import('../server/profiles-store.js');

const KEY_A = 'aaaaaaaaaaaaaaaaaaaaaaaa', KEY_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

function finished() {
  const g = new Game('T');
  const a = g.addPlayer('Ann'), b = g.addPlayer('Bo'), bot = g.addPlayer('Rob', { bot: true });
  a.profileId = profileIdFor(KEY_A); b.profileId = profileIdFor(KEY_B);
  g.options.autoEnd = false;
  g.start();
  a.status = 'escaped'; a.artifacts = [20]; a.tally.monsters = 2; a.tally.acquired = 3; a.tally.cards = { burgle: 1 };
  b.status = 'ko'; b.koRescued = false; b.tally.damage = 10;
  bot.status = 'escaped'; bot.artifacts = [5];
  g.endGame();
  return { g, a, b };
}

test('a profile id is a stable hash of the key, and malformed keys get none', () => {
  assert.match(profileIdFor(KEY_A), /^[a-f0-9]{16}$/);
  assert.equal(profileIdFor(KEY_A), profileIdFor(KEY_A));
  assert.notEqual(profileIdFor(KEY_A), profileIdFor(KEY_B));
  for (const bad of [undefined, '', 'short', 'x'.repeat(80), 'has spaces in it here!!']) assert.equal(profileIdFor(bad), null);
});

test('a finished game gives each person a place, a fate and their tallies; bots are left out', () => {
  const { g } = finished();
  const out = outcomesOf(g);
  assert.equal(out.length, 2);
  const ann = out.find((o) => o.name === 'Ann'), bo = out.find((o) => o.name === 'Bo');
  assert.equal(ann.won, true); assert.equal(ann.place, 1); assert.equal(ann.of, 3); assert.equal(ann.fate, 'escaped');
  assert.equal(bo.won, false); assert.equal(bo.fate, 'lost'); assert.equal(bo.total, null); assert.equal(bo.place, 3);
});

test('recording a game updates the saved profile once', () => {
  const { g } = finished();
  recordGame(g);
  recordGame(g); // a second broadcast of the ended game must not count it twice
  const ann = publicProfile(profileIdFor(KEY_A)), bo = publicProfile(profileIdFor(KEY_B));
  assert.equal(ann.games, 1); assert.equal(ann.wins, 1); assert.equal(ann.escaped, 1);
  assert.equal(ann.artifacts, 1); assert.equal(ann.bestArtifact, 20); assert.equal(ann.monsters, 2); assert.equal(ann.acquired, 3);
  assert.deepEqual(ann.favourites, [{ card: 'burgle', n: 1 }]);
  assert.equal(ann.recent.length, 1); assert.equal(ann.recent[0].won, true);
  assert.equal(bo.games, 1); assert.equal(bo.wins, 0); assert.equal(bo.lost, 1); assert.equal(bo.damage, 10); assert.equal(bo.scored, 0);
  recordGame(finished().g);
  assert.equal(publicProfile(profileIdFor(KEY_A)).games, 2);
});

test('a game ended by vote counts, but thieves still inside are neither escaped nor lost', () => {
  const g = new Game('V');
  const a = g.addPlayer('Ann'); g.addPlayer('Bo');
  a.profileId = profileIdFor('vvvvvvvvvvvvvvvvvvvvvvvv');
  g.options.autoEnd = false;
  g.start();
  g.endGame({ called: true });
  assert.deepEqual(outcomesOf(g), [], 'abandoned before anyone held an Artifact: not recorded');
  g.phase = 'playing'; a.artifacts = [10];
  g.endGame({ called: true });
  const [o] = outcomesOf(g);
  assert.equal(o.called, true); assert.equal(o.fate, 'inside'); assert.notEqual(o.total, null);
});

test('engine tallies monsters, cards acquired and damage', () => {
  const g = new Game('D');
  const p = g.addPlayer('Ann'); g.addPlayer('Bo');
  g.options.autoEnd = false;
  g.start();
  g.dealDamage(p, 3, 'test');
  g.gainCard(p, { uid: 'x1', id: 'burgle' });
  assert.equal(p.tally.damage, 3);
  assert.equal(p.tally.acquired, 1);
  assert.equal(p.tally.cards.burgle, 1);
});

test('card yields count plain effects and flag conditional ones', () => {
  assert.deepEqual(givesOf(CARD_DEFS.scramble), { skill: 1, boots: 1 });
  assert.deepEqual(givesOf(CARD_DEFS.stumble), { clank: 1 });
  const cond = Object.values(CARD_DEFS).find((d) => (d.play || []).some((e) => e.when));
  assert.equal(givesOf(cond).more, true);
});
