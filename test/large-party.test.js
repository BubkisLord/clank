import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction } from '../server/game/ai.js';
import { generateBoard, LARGE_ARTIFACTS } from '../server/game/board.js';

const lobby = (n, large = true) => {
  const g = new Game('LRG');
  if (large) g.setOption('largeParty', true);
  for (let i = 0; i < n; i++) g.addPlayer(`B${i}`, { bot: true });
  return g;
};
const playOut = (g) => { let steps = 0; while (g.phase === 'playing' && steps++ < 60000) { const a = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer(); g.act(a.id, nextAction(g, a)); } };

test('without 4-6 players a game seats four; with it, six', () => {
  const g = lobby(4, false);
  assert.throws(() => g.addPlayer('E', { bot: true }), /full/);
  const h = lobby(6);
  assert.equal(h.players.length, 6);
  assert.throws(() => h.addPlayer('G', { bot: true }), /full/);
  assert.deepEqual(h.players.map((p) => p.color), ['red', 'blue', 'green', 'yellow', 'purple', 'pink']);
  assert.throws(() => h.setOption('largeParty', false), /Remove players/);
});

test('the big map is wider (not deeper) and holds every big-map artifact', () => {
  for (let s = 1; s <= 40; s++) {
    const small = generateBoard(s), big = generateBoard(s, { large: true });
    assert.ok(big.geometry.width > small.geometry.width && big.geometry.height === small.geometry.height);
    assert.ok(big.rooms.length >= small.rooms.length + 5, `seed ${s}: ${big.rooms.length} rooms`);
    const deepest = (b) => Math.max(...b.rooms.map((r) => r.y));
    assert.ok(Math.abs(deepest(big) - deepest(small)) <= 10, `seed ${s}: as deep as a normal map`);
    assert.deepEqual(big.rooms.filter((r) => r.artifact).map((r) => r.artifact).sort((a, b) => a - b), LARGE_ARTIFACTS);
    for (const r of big.rooms) {
      assert.ok(r.x - 90 >= 0 && r.x + 90 <= big.geometry.width && r.y + 39 <= big.geometry.height, `seed ${s}: ${r.id} off the map`);
    }
  }
});

test('six players: start Clank! by seat, bigger market, and the game plays out', () => {
  const g = lobby(6);
  g.start();
  const clank = g.players.map((p) => g.clankArea[p.id]); // relative: an Arrive card in the opening row may add to everyone
  assert.deepEqual(clank.map((c) => c - clank[5]), [3, 2, 2, 1, 1, 0]);
  assert.deepEqual(g.market, { masterKey: 3, backpack: 3, crowns: [10, 9, 8, 7] });
  assert.equal(g.bag.black, 27);
  assert.deepEqual(g.rageTrack, [2, 2, 3, 3, 3, 4, 4, 5]);
  assert.equal(Object.values(g.rooms).filter((r) => r.artifact).length, LARGE_ARTIFACTS.length);
  playOut(g);
  assert.equal(g.phase, 'ended');
});

test('fewer players on the big map remove artifacts room by room (duplicates count once each)', () => {
  const g = lobby(2);
  g.start();
  assert.equal(Object.values(g.rooms).filter((r) => r.artifact).length, LARGE_ARTIFACTS.length - 3);
});

test('the big map has no more footprint tunnels than a normal one', () => {
  const count = (large) => { let n = 0; for (let s = 1; s <= 100; s++) n += generateBoard(s, { large }).tunnels.filter(([, , o]) => o?.boots === 2).length; return n / 100; };
  assert.ok(count(true) <= count(false) * 1.05, `${count(true)} vs ${count(false)}`);
});

test('4-6 players: a longer rage track, 24 black cubes below six thieves, and six more Boots cards in the deck', () => {
  const g = lobby(5);
  g.start();
  const base = lobby(4, false);
  base.start();
  assert.equal(g.bag.black, 24);
  assert.equal(g.rageTrack.length, 8);
  assert.deepEqual(base.rageTrack, [2, 2, 3, 3, 4, 4, 5]);
  assert.equal(g.rageLevel(), 0);
  g.rage = 7; assert.equal(g.rageValue(), 5); assert.equal(g.rageLevel(), 6); // the top of either track
  const total = (x) => Object.values(x.deckCounts).reduce((a, b) => a + b, 0);
  assert.equal(total(g), total(base) + 6);
  for (const id of ['boots_of_swiftness', 'dead_run', 'move_silently', 'rebel_scout']) assert.equal(g.deckCounts[id], base.deckCounts[id] + 1, id);
  assert.deepEqual(g.stateFor(g.players[0].id).rageTrack, g.rageTrack);
});
