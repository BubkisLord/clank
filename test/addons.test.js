// Add-ons: extra card packs shuffled into a deck, switching their modifiers on; and the add-on cards' effects.
import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Game } from '../server/game/engine.js';
import { BASE_DECK, BUILTIN_BY_ID, cleanDeck, DeckError } from '../server/game/cards/decks.js';
import { EXPANSIONS } from '../server/game/cards/index.js';
import { caveInCandidates, collapseTunnel } from '../server/game/board.js';
import { makeCard } from '../server/game/cards/index.js';
import { applyEffect } from '../server/game/effects.js';

process.env.CLANK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'clank-addons-'));
const store = await import('../server/decks-store.js');

const copy = (x) => JSON.parse(JSON.stringify(x));
const ST = BUILTIN_BY_ID['sunken-treasures'], DP = BUILTIN_BY_ID['dragon-presence'];
const MC = BUILTIN_BY_ID['mine-carts'], CI = BUILTIN_BY_ID['cave-ins'];
const lobby = () => { const g = new Game('ADD'); g.addPlayer('A'); g.addPlayer('B'); return g; };
const total = (counts) => Object.values(counts).reduce((s, n) => s + n, 0);

test('add-ons shuffle their cards into the deck', () => {
  const g = lobby();
  g.chooseAddons([ST]);
  assert.deepEqual(g.options.addons, ['sunken-treasures']);
  assert.deepEqual(g.options.addonNames, ['Sunken Treasures']);
  g.start();
  assert.equal(total(g.deckCounts), 141);
  for (const c of EXPANSIONS.sunken) assert.equal(g.deckCounts[c.id], c.qty, c.id);
  for (const id of ['siren', 'wishing_well']) assert.equal(g.deckCounts[id], 1, `${id} (promo) is in the base deck`);
  assert.ok(g.logs.some((l) => /with Sunken Treasures shuffled in/.test(l.t)));
});

test('a card in both the deck and an add-on adds up its copies', () => {
  const extra = { ...cleanDeck({ name: 'More goblins', type: 'addon', cards: [BASE_DECK.cards.find((c) => c.id === 'ladder')] }), id: 'more' };
  const g = lobby();
  g.chooseAddons([extra]);
  g.start();
  assert.equal(g.deckCounts.ladder, 4);
  assert.equal(total(g.deckCounts), 108);
});

test('ticking an add-on switches on its settings; unticking switches off only what only it asked for', () => {
  const g = lobby();
  g.chooseAddons([DP]);
  assert.equal(g.options.dragonPresence, true);
  g.chooseAddons([DP, MC, CI]);
  assert.deepEqual(g.options.modifiers, { caveIns: true, flooding: false, mineCarts: true, darkness: false, largeParty: false });
  g.setOption('darkness', true); // the host's own choice
  g.setOption('caveIns', false);
  g.chooseAddons([DP, CI]); // untick Mine Carts
  assert.deepEqual(g.options.modifiers, { caveIns: false, flooding: false, mineCarts: false, darkness: true, largeParty: false }, 'the host turned cave-ins off by hand: unticking another add-on leaves it');
  g.chooseAddons([DP]);
  assert.equal(g.options.modifiers.darkness, true);
  // a deck asking for the same thing keeps it on when the add-on goes
  const dragonDeck = { ...cleanDeck({ ...copy(BASE_DECK), settings: { dragonPresence: true } }), id: 'dd' };
  g.chooseDeck(dragonDeck);
  g.chooseAddons([]);
  assert.equal(g.options.dragonPresence, true);
  // picking a deck keeps the add-ons and their defaults
  const h = lobby();
  h.chooseAddons([ST]);
  h.chooseDeck(BASE_DECK);
  assert.deepEqual(h.options.addons, ['sunken-treasures']);
  assert.equal(h.options.modifiers.flooding, true);
});

test('only add-ons can be added, and the whole dungeon deck stays under the cap', () => {
  const g = lobby();
  assert.throws(() => g.chooseAddons([BASE_DECK]), /deck, not an add-on/);
  let room = 90; // 106 base cards + 90 fits under 200; adding Sunken Treasures does not
  const bigCards = copy(BASE_DECK.cards).filter((c) => (room -= c.qty) >= 0);
  const big = { ...cleanDeck({ name: 'Big', type: 'addon', cards: bigCards }), id: 'big' };
  g.chooseAddons([big]);
  assert.throws(() => g.chooseAddons([big, ST]), /at most 200/);
  assert.deepEqual(g.options.addons, ['big'], 'a refused choice changes nothing');
});

test('add-ons need only one card; decks still need twenty; the store keeps the type', () => {
  const one = { name: 'Tiny', type: 'addon', cards: [copy(BASE_DECK.cards[0])] };
  one.cards[0].qty = 1;
  assert.equal(cleanDeck(one).type, 'addon');
  assert.throws(() => cleanDeck({ ...one, type: 'deck' }), DeckError);
  const saved = store.saveDeck(one);
  assert.equal(store.getDeck(saved.id).type, 'addon');
  assert.equal(store.listDecks().find((d) => d.id === saved.id).type, 'addon');
  store.deleteDeck(saved.id);
});

test('Mine Carts add-on: with quiet carts a ride makes no Clank!', () => {
  for (let tries = 0; tries < 20; tries++) {
    const g = lobby();
    g.chooseAddons([MC]);
    g.start();
    const track = g.board.tunnels.find(([, , o]) => o?.cart);
    if (!track) continue;
    const p = g.currentPlayer();
    p.room = track[0]; p.hand = [makeCard('axle_grease')];
    g.act(p.id, { type: 'play', uid: p.hand[0].uid });
    g.turn.boots = 1;
    const ride = g.legalFor(p).moves.find((m) => m.to === track[1] && m.cart);
    assert.equal(ride.clank, 0);
    const before = g.clankArea[p.id];
    g.act(p.id, { type: 'move', to: track[1] });
    assert.equal(p.room, track[1]);
    assert.equal(g.clankArea[p.id], before);
    return;
  }
  assert.fail('no board had a cart track');
});

test('Cave-ins add-on: clearing rubble reopens the collapsed tunnels next to your room', () => {
  const g = lobby();
  g.chooseAddons([CI]);
  g.start();
  const [a, b] = collapseTunnel(g.board);
  const p = g.currentPlayer();
  p.room = a;
  assert.ok(!g.board.tunnelsFrom(a).some((t) => t.to === b));
  p.hand = [makeCard('shoring_crew')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  assert.ok(g.board.tunnelsFrom(a).some((t) => t.to === b) || g.board.tunnelsFrom(b).some((t) => t.to === a));
  assert.ok(!g.board.tunnels.some(([x, y, o]) => o?.collapsed && (x === a || y === a)));
  assert.ok(caveInCandidates(g.board).length > 0, 'the tunnel can collapse again later');
});

test('Cave-ins add-on: Explosives let you pick a tunnel from your room to bring down', () => {
  for (let tries = 0; tries < 20; tries++) {
    const g = lobby();
    g.start();
    const cands = caveInCandidates(g.board);
    const here = g.board.rooms.find((r) => cands.filter((i) => g.board.tunnels[i].slice(0, 2).includes(r.id)).length >= 2);
    if (!here) continue;
    const p = g.currentPlayer();
    p.room = here.id;
    g.dungeonRow[0] = makeCard('explosives');
    g.turn.skill = 3;
    const gold = p.gold;
    g.act(p.id, { type: 'acquire', slot: 0 });
    assert.equal(g.pending?.kind, 'blast');
    const opt = g.pending.options[1];
    g.act(p.id, { type: 'resolve', value: opt.value });
    const down = g.board.tunnels.filter(([, , o]) => o?.collapsed);
    assert.equal(down.length, 1);
    assert.deepEqual(new Set(down[0].slice(0, 2)), new Set([here.id, opt.room]), 'the tunnel the player picked');
    assert.equal(p.gold, gold + 3);
    // on the surface it cannot even be bought
    const q = g.currentPlayer();
    q.room = 'start';
    g.dungeonRow[1] = makeCard('explosives');
    g.turn.skill = 3;
    assert.throws(() => g.act(q.id, { type: 'acquire', slot: 1 }), /only be acquired in the Depths/);
    assert.equal(g.board.tunnels.filter(([, , o]) => o?.collapsed).length, 1);
    return;
  }
  assert.fail('no board had a room with two tunnels that could cave in');
});

test('Cave-ins add-on: Enrage makes Clank!, angers the dragon and brings down two tunnels', () => {
  const g = lobby();
  g.start();
  const p = g.currentPlayer();
  const rage = g.rage, clank = g.clankArea[p.id];
  g.dungeonRow[0] = makeCard('enrage');
  g.turn.skill = 2;
  g.act(p.id, { type: 'acquire', slot: 0 });
  assert.equal(g.rage, rage + 1);
  assert.equal(g.clankArea[p.id], clank + 2);
  assert.equal(g.board.tunnels.filter(([, , o]) => o?.collapsed).length, 2);
});

test('Cave-ins add-on: Tremor brings down a tunnel when it arrives instead of a dragon attack', () => {
  const g = lobby();
  g.start();
  const attacks = g.attackSeq;
  for (const e of BUILTIN_BY_ID['cave-ins'].cards.find((c) => c.id === 'tremor').arrive) applyEffect(g, g.currentPlayer(), e, null);
  assert.equal(g.board.tunnels.filter(([, , o]) => o?.collapsed).length, 1);
  assert.equal(g.attackSeq, attacks, 'no dragon attack');
});

// a Darkness game with the current player in a Depths room that has at least two neighbours
function darkGame() {
  for (let i = 0; i < 30; i++) {
    const g = lobby();
    g.chooseAddons([BUILTIN_BY_ID.darkness]);
    g.start();
    const p = g.currentPlayer();
    const near = (id) => g.board.connectedRooms(id);
    const room = g.board.rooms.find((r) => r.depths && near(r.id).length >= 2
      && near(r.id).some((n) => near(n).some((m) => m !== r.id && g.board.room(m).depths && !near(r.id).includes(m))));
    if (!room) continue;
    p.room = room.id;
    g.see(p);
    return { g, p };
  }
  assert.fail('no suitable board');
}
const known = (g, p) => new Set(Object.keys(g.memory[p.id] || {}));

test('Darkness add-on: Light lets you pick a room next to you and see the rooms around it', () => {
  const { g, p } = darkGame();
  assert.equal(g.options.modifiers.darkness, true);
  const before = known(g, p);
  p.hand = [makeCard('torch')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  assert.equal(g.pending?.kind, 'light');
  // pick the neighbour that shows something new
  const opt = g.pending.options.find((o) => [...g.board.connectedRooms(o.room)].some((m) => g.board.room(m).depths && !before.has(m)));
  g.act(p.id, { type: 'resolve', value: opt.value });
  const after = known(g, p);
  for (const m of g.board.connectedRooms(opt.room)) if (g.board.room(m).depths) assert.ok(after.has(m), `${m} is remembered`);
  assert.ok(after.size > before.size);
});

test('Darkness add-on: Reveal shows one unexplored room of its kind; nothing without darkness', () => {
  const { g, p } = darkGame();
  const before = known(g, p);
  const unexplored = (is) => g.board.rooms.filter((r) => r.depths && is(r) && !before.has(r.id)).map((r) => r.id);
  const shrines = unexplored((r) => r.monkeyShrine);
  g.dungeonRow[0] = makeCard('monkey_tracks');
  g.turn.skill = 2;
  g.act(p.id, { type: 'acquire', slot: 0 });
  const gained = [...known(g, p)].filter((id) => !before.has(id));
  assert.deepEqual(gained, shrines.slice(0, 1), 'the shrine, and nothing else');
  // a room with an artifact still in it
  const mid = known(g, p);
  p.hand = [makeCard('vault_chart')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  const found = [...known(g, p)].filter((id) => !mid.has(id));
  assert.equal(found.length, 1);
  assert.ok(g.rooms[found[0]].artifact);
  // without darkness: no prompt, nothing remembered
  const h = lobby(); h.start();
  const q = h.currentPlayer();
  q.hand = [makeCard('torch'), makeCard('wandering_cleric')];
  h.act(q.id, { type: 'play', uid: q.hand[0].uid });
  h.act(q.id, { type: 'play', uid: q.hand[0].uid });
  assert.equal(h.pending, null);
  assert.equal(Object.keys(h.memory?.[q.id] || {}).length, 0);
});
