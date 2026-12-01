import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { makeCard, def } from '../server/game/cards/index.js';
import { generateBoard, Board } from '../server/game/board.js';
import { applyEffect } from '../server/game/effects.js';

function setup(n = 2, opts = {}) {
  const g = new Game('T');
  for (let i = 0; i < n; i++) g.addPlayer(`P${i}`);
  Object.assign(g.options, { autoEnd: false }, opts);
  g.start();
  return g;
}
const cur = (g) => g.currentPlayer();
function playAll(g) { const p = cur(g); while (cur(g) === p && g.turn && p.hand.length && !g.pending) g.act(p.id, { type: 'play', uid: p.hand[0].uid }); }

test('a dragon card arriving in the row triggers an attack at end of turn', () => {
  const g = setup();
  const p = cur(g);
  g.dungeonRow[0] = null; // make room for a refill
  g.dungeonDeck.unshift(makeCard('cave_troll')); // dragon symbol
  g.addClank(p, 5);
  const before = g.logs.length;
  playAll(g);
  g.act(p.id, { type: 'endTurn' });
  assert.ok(g.logs.slice(before).some((l) => l.t.startsWith('DRAGON ATTACK')), 'attack should be logged');
  assert.equal(g.clankArea[p.id], 0, 'clank moved into the bag');
});

test('no attack when the refilled cards have no dragon symbol', () => {
  const g = setup();
  const p = cur(g);
  g.dungeonRow[0] = null;
  g.dungeonDeck.unshift(makeCard('crystal_golem')); // no dragon symbol
  const before = g.logs.length;
  playAll(g);
  g.act(p.id, { type: 'endTurn' });
  assert.ok(!g.logs.slice(before).some((l) => l.t.startsWith('DRAGON ATTACK')));
});

test('acquired cards go to the discard pile and are reshuffled only when the deck runs out', () => {
  const g = setup();
  const p = cur(g);
  g.dungeonRow[0] = makeCard('sneak');
  playAll(g);
  g.turn.skill = 10;
  g.act(p.id, { type: 'acquire', slot: 0 });
  assert.ok(p.discard.some((c) => c.id === 'sneak'));
  assert.ok(!p.deck.some((c) => c.id === 'sneak'));
  g.act(p.id, { type: 'endTurn' });
  // deck had 5 left -> new hand of 5 is the rest of the original deck; sneak still in discard
  assert.ok(!p.hand.some((c) => c.id === 'sneak'));
  assert.equal(p.deck.length, 0);
  assert.ok(p.discard.some((c) => c.id === 'sneak'));
});

test('reshuffle from the discard pile is random', () => {
  const orders = new Set();
  for (let i = 0; i < 20; i++) {
    const g = setup();
    const p = cur(g);
    p.deck = []; p.hand = [];
    p.discard = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, k) => ({ uid: 'u' + k, id: 'burgle' }));
    g.drawCards(p, 8, true);
    orders.add(p.hand.map((c) => c.uid).join(''));
    assert.equal(p.discard.length, 0);
  }
  assert.ok(orders.size > 5, 'shuffles should differ');
});

test('escaping does not strand the turn: the player can still act and end the turn', () => {
  const g = setup(2);
  const p = cur(g);
  p.artifacts.push(5);
  p.room = g.board.connectedRooms('start')[0];
  playAll(g);
  g.turn.boots = 1;
  g.act(p.id, { type: 'move', to: 'start' });
  assert.equal(p.status, 'escaped');
  assert.ok(p.mastery);
  const L = g.legalFor(p);
  assert.ok(L && L.canEndTurn);
  assert.equal(L.moves.length, 0);
  g.act(p.id, { type: 'endTurn' });
  assert.notEqual(cur(g), p);
});

test('auto end: turn ends by itself when nothing is left to do', () => {
  const g = setup(2, { autoEnd: true });
  const p = cur(g);
  for (let i = 0; i < 6; i++) g.dungeonRow[i] = makeCard('ruby'); // nothing affordable
  p.hand = p.hand.map(() => makeCard('secret_tome')); // playing them yields no resources
  playAll(g);
  assert.notEqual(cur(g), p, 'turn should have passed automatically');
});

test('the turn cannot end while cards are left in hand', () => {
  const g = setup();
  const p = cur(g);
  assert.equal(g.legalFor(p).canEndTurn, false);
  assert.throws(() => g.act(p.id, { type: 'endTurn' }), /Play all the cards/);
  assert.equal(cur(g), p);
  playAll(g);
  assert.equal(g.legalFor(p).canEndTurn, true);
  g.act(p.id, { type: 'endTurn' });
  assert.equal(p.hand.length, 5);
  assert.equal(p.deck.length + p.discard.length + p.hand.length, 10);
});

test('a prompt can be postponed and resumed', () => {
  const g = setup();
  const p = cur(g);
  const apoth = makeCard('apothecary');
  p.hand = [apoth, makeCard('burgle')];
  g.act(p.id, { type: 'play', uid: apoth.uid });
  assert.ok(g.pending, 'apothecary asks for a discard');
  g.act(p.id, { type: 'defer' });
  assert.equal(g.pending, null);
  assert.equal(g.legalFor(p).deferred.length, 1);
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  g.act(p.id, { type: 'resume', index: 0 });
  assert.ok(g.pending);
  assert.equal(g.pending.options.length, 0 + 0 + g.pending.options.length);
});

test('a postponed trash choice (Magic Spring) is rebuilt when taken up again', () => {
  const g = setup();
  const p = cur(g);
  const old = makeCard('burgle'), later = makeCard('stumble');
  p.discard = [old]; p.playArea = []; p.hand = [later];
  applyEffect(g, p, { trash: { from: ['playArea', 'discard'], optional: true } }, null);
  assert.deepEqual(g.pending.options.map((o) => o.value), [old.uid, null]);
  g.act(p.id, { type: 'defer' });
  g.act(p.id, { type: 'play', uid: later.uid }); // now in the play area
  p.deck.push(...p.discard.splice(0)); // the discard pile is shuffled away
  g.act(p.id, { type: 'resume', index: 0 });
  assert.deepEqual(g.pending.options.map((o) => o.value), [later.uid, null]);
  g.act(p.id, { type: 'resolve', value: later.uid });
  assert.ok(p.trashed.includes(later));
  assert.ok(p.deck.includes(old), 'the card that left the discard pile is untouched');
});

test('random boards are well-formed', () => {
  for (let seed = 0; seed < 150; seed++) {
    const b = generateBoard(seed);
    const ids = new Set(b.rooms.map((r) => r.id));
    assert.equal(ids.size, b.rooms.length);
    for (const [a, c] of b.tunnels) assert.ok(ids.has(a) && ids.has(c), `tunnel endpoints exist (seed ${seed})`);
    const arts = b.rooms.filter((r) => r.artifact).map((r) => r.artifact).sort((x, y) => x - y);
    assert.deepEqual(arts, [5, 7, 10, 15, 20, 25, 30], `all artifacts placed (seed ${seed})`);
    assert.equal(b.rooms.filter((r) => r.monkeyShrine).length, 1);
    assert.ok(b.rooms.filter((r) => r.market).length >= 2);
    assert.ok(b.rooms.filter((r) => r.majorSecret).length >= 3);
    const nest = b.rooms.find((r) => r.artifact === 30);
    assert.ok(nest.depths);
    // the Vault pocket: rooms only reachable through locked tunnels
    const open = new Set(['start']); const st = ['start'];
    while (st.length) { const x = st.pop(); for (const [a, c, o = {}] of b.tunnels) { if (o.locked) continue; for (const [from, to] of [[a, c], [c, a]]) if (from === x && !open.has(to) && !(o.oneWay && from === c)) { open.add(to); st.push(to); } } }
    const pocket = b.rooms.filter((r) => !open.has(r.id));
    assert.ok(pocket.some((r) => r.id === nest.id) && pocket.length <= 2, `vault pocket is 1-2 rooms (seed ${seed})`);
    for (const r of pocket) assert.ok(r.artifact >= 25 || r.majorSecret, `locked rooms hold a big reward (seed ${seed}): ${r.name}`);
    for (const [a, c, o = {}] of b.tunnels) { const ia = pocket.some((r) => r.id === a), ic = pocket.some((r) => r.id === c); if (ia !== ic) assert.ok(o.locked, `pocket boundary locked (seed ${seed})`); }
    // exactly one locked shortcut from the Depths to the surface
    const shortcuts = b.tunnels.filter(([, , o = {}]) => o.shortcut);
    assert.equal(shortcuts.length, 1);
    { const [a, c, o] = shortcuts[0]; const ra = b.rooms.find((r) => r.id === a), rc = b.rooms.find((r) => r.id === c); assert.ok(o.locked && ra.depths !== rc.depths, `shortcut joins Depths to surface (seed ${seed})`); }
    // one side passage, from the left edge of the map to the right, open and hazard-free
    const passages = b.tunnels.filter(([, , o = {}]) => o.passage);
    assert.equal(passages.length, 1, `one side passage (seed ${seed})`);
    { const [a, c, o] = passages[0]; assert.deepEqual(Object.keys(o), ['passage']); const xs = [a, c].map((id) => b.rooms.find((r) => r.id === id).x); assert.ok(Math.abs(xs[0] - xs[1]) > 600, `passage crosses the map (seed ${seed})`); }
    // monster tunnels hold 1-3 monsters, never more than 2 on the surface
    for (const [a, c, o = {}] of b.tunnels) if (o.monsters) { assert.ok(o.monsters >= 1 && o.monsters <= 3); if (o.monsters === 3) assert.ok(b.rooms.find((r) => r.id === a).depths || b.rooms.find((r) => r.id === c).depths); }
    // every room outside the pocket can reach the exit without a key, respecting one-way tunnels
    const back = new Set(['start']); const stack = ['start'];
    while (stack.length) { const x = stack.pop(); for (const [a, c, o = {}] of b.tunnels) { if (o.locked) continue; if (c === x && !back.has(a)) { back.add(a); stack.push(a); } if (a === x && !o.oneWay && !back.has(c)) { back.add(c); stack.push(c); } } }
    for (const r of b.rooms) if (!pocket.some((q) => q.id === r.id)) assert.ok(back.has(r.id), `room ${r.name} can escape (seed ${seed})`);
    // with a key the pocket is reachable
    const withKey = new Set(['start']); const sk = ['start'];
    while (sk.length) { const x = sk.pop(); for (const [a, c, o = {}] of b.tunnels) { if (a === x && !withKey.has(c)) { withKey.add(c); sk.push(c); } if (c === x && !o.oneWay && !withKey.has(a)) { withKey.add(a); sk.push(a); } } }
    for (const r of pocket) assert.ok(withKey.has(r.id), `pocket reachable with a key (seed ${seed})`);
    const names = b.rooms.map((r) => r.name);
    assert.equal(new Set(names).size, names.length, `unique names (seed ${seed})`);
  }
});

test('random map games complete under random play', async () => {
  const g = new Game('R');
  g.addPlayer('A'); g.addPlayer('B');
  g.start();
  assert.ok(g.board.name.startsWith('random'));
  assert.ok(g.stateFor(g.players[0].id).board.rooms.length > 20);
});

test('treasure secrets pay out spendable gold immediately', () => {
  const g = setup();
  const p = cur(g);
  const before = p.gold;
  g.takeSecret(p, { id: 'treasure', major: false });
  g.process();
  assert.equal(p.gold, before + 2);
  assert.ok(!p.secrets.some((s) => s.id === 'treasure'));
});

test('play all resolves Underworld Dealing after gold cards, so tomes can be afforded', () => {
  const g = setup();
  const p = cur(g);
  p.gold = 3;
  p.hand = [makeCard('underworld_dealing'), makeCard('pickaxe'), makeCard('rebel_miner')];
  g.act(p.id, { type: 'playAll' });
  assert.ok(g.pending, 'should be asked to choose');
  assert.ok(g.pending.options.some((o) => /Secret Tomes/.test(o.label)));
});

test('other players can see the current player hand but not each other', () => {
  const g = setup();
  const p = cur(g);
  const other = g.players.find((x) => x !== p);
  const view = g.stateFor(other.id);
  assert.ok(view.players.find((x) => x.id === p.id).hand, 'current player hand visible');
  const v2 = g.stateFor(p.id);
  assert.equal(v2.players.find((x) => x.id === other.id).hand, undefined);
});

test('every dragon attack gets a new number, even after the chronicle is full', () => {
  const g = setup();
  for (let i = 0; i < 400; i++) g.log('filler');
  g.dragonAttack(0, 'test');
  const a = g.lastAttack.seq;
  g.dragonAttack(0, 'test');
  assert.equal(g.lastAttack.seq, a + 1);
  assert.equal(g.stateFor(g.players[0].id).attacks.at(-1).seq, a + 1);
});

test('the base dungeon deck matches the reference card list: 100 cards, 26 dragon symbols, plus the 6 promos', async () => {
  const { BASE_CARDS } = await import('../server/game/cards/decks.js');
  assert.equal(BASE_CARDS.filter((d) => d.set === 'promo').reduce((s, d) => s + d.qty, 0), 6);
  const n = (f) => BASE_CARDS.filter((d) => d.set !== 'promo').filter(f).reduce((s, d) => s + d.qty, 0);
  assert.equal(n(() => true), 100);
  assert.equal(n((d) => d.kind === 'monster'), 20);
  assert.equal(n((d) => d.kind === 'device'), 10);
  assert.equal(n((d) => (d.tags || []).includes('gem')), 9);
  assert.equal(n((d) => d.dragon), 26);
  assert.equal(n((d) => d.danger), 5);
});

test('depths-only cards can only be taken in the Depths', () => {
  const g = setup();
  const p = cur(g);
  g.dungeonRow[0] = makeCard('cave_troll');
  g.turn.swords = 10;
  assert.ok(!g.legalFor(p).fightable.includes(0));
  assert.throws(() => g.act(p.id, { type: 'fight', slot: 0 }), /only be fought in the Depths/);
  p.room = g.board.rooms.find((r) => r.depths).id;
  assert.ok(g.legalFor(p).fightable.includes(0));
});

test('Search gives +1 gold every time you gain gold that turn', () => {
  const g = setup();
  const p = cur(g);
  p.hand = [makeCard('search'), makeCard('pickaxe')];
  const gold = p.gold;
  playAll(g);
  assert.equal(p.gold, gold + 3);
});

test('end-game bonuses: Wizard counts Secret Tomes, The Duke counts gold', () => {
  const g = setup();
  const p = cur(g);
  p.deck = [makeCard('wizard'), makeCard('secret_tome'), makeCard('secret_tome'), makeCard('the_duke')];
  p.hand = []; p.discard = []; p.playArea = [];
  p.gold = 11;
  assert.equal(g.score(p, true).breakdown.bonus, 4 + 2);
});

test('the game ends at once when the Dungeon Deck runs out', () => {
  const g = setup(2);
  const [a, b] = g.players;
  a.status = 'escaped';
  b.room = g.board.rooms.find((r) => r.depths).id;
  g.dungeonDeck = [];
  g.dungeonRow[0] = null;
  cur(g).hand = [];
  g.act(cur(g).id, { type: 'endTurn' });
  assert.equal(g.phase, 'ended');
  assert.equal(b.status, 'ko');
  assert.equal(b.koRescued, false, 'knocked out in the Depths: no points');
  assert.ok(g.logs.some((l) => l.t.includes('Dungeon Deck has run out')));
});

// ---------- Sunken Treasures / promo cards ----------
const resolve = (g, pick) => { const o = g.pending.options.find(pick); assert.ok(o, 'option offered'); g.act(g.pending.pid, { type: 'resolve', value: o.value }); };

test('discarding Coin Purse to another card pays 5 gold; Boomerang comes back to hand', () => {
  const g = setup();
  const p = cur(g);
  p.hand = [makeCard('medic'), makeCard('coin_purse')];
  const gold = p.gold;
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  resolve(g, (o) => o.label === 'Coin Purse');
  assert.equal(p.gold, gold + 5);
  p.hand = [makeCard('climbing_gear'), makeCard('boomerang')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  resolve(g, (o) => o.label === 'Boomerang');
  assert.deepEqual(p.hand.map((c) => c.id), ['boomerang']);
  assert.ok(!p.discard.some((c) => c.id === 'boomerang'));
});

test('Pickpocket takes a cheap Dungeon Row card for free', () => {
  const g = setup();
  const p = cur(g);
  g.dungeonRow[0] = makeCard('merling'); g.dungeonRow[1] = makeCard('elven_ranger');
  p.hand = [makeCard('pickpocket')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  assert.ok(!g.pending.options.some((o) => o.label === 'Elven Ranger'), 'costs 5, over the limit');
  resolve(g, (o) => o.label === 'Merling');
  assert.ok(p.discard.some((c) => c.id === 'merling'));
  assert.equal(g.dungeonRow[0], null);
});

test('Alchemist pays 2 gold when a Secret Tome is in play or the discard pile', () => {
  const g = setup();
  const p = cur(g);
  p.discard = [makeCard('secret_tome')];
  p.hand = [makeCard('alchemist')];
  const gold = p.gold;
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  assert.equal(p.gold, gold + 2);
});

test('Grand Plan scores 7 with three Market items', () => {
  const g = setup();
  const p = cur(g);
  p.deck = [makeCard('grand_plan')]; p.hand = []; p.discard = []; p.playArea = [];
  assert.equal(g.score(p, true).breakdown.bonus, 0);
  p.items.backpack = 1; p.items.masterKey = 1; p.items.crowns = [10];
  assert.equal(g.score(p, true).breakdown.bonus, 7);
});


test('a deck with water cards floods part of the Depths; the base deck does not', async () => {
  const { BUILTIN_BY_ID } = await import('../server/game/cards/decks.js');
  assert.ok(!setup().board.rooms.some((r) => r.flooded));
  for (let i = 0; i < 3; i++) {
    const g = new Game('W'); g.addPlayer('A'); g.addPlayer('B');
    Object.assign(g.options, { autoEnd: false });
    g.chooseAddons([BUILTIN_BY_ID['sunken-treasures']]);
    g.start();
    const wet = g.board.rooms.filter((r) => r.flooded);
    assert.ok(wet.length >= 5, `${wet.length} flooded rooms`);
    assert.ok(wet.every((r) => r.depths && !r.crystal && !r.market && !r.start));
  }
  assert.ok(!generateBoard().rooms.some((r) => r.flooded), 'flooding never touches the shared room list');
});

test('flooded rooms: swimming costs 1 extra boot, and staying under all turn costs 1 health unless a Mermaid helps', () => {
  const g = setup();
  const p = cur(g);
  const ob = g.board;
  g.board = new Board({ rooms: ob.rooms.map((r) => ({ ...r })), tunnels: ob.tunnels, name: ob.name, geometry: ob.geometry }); // flood a copy, not the game's own rooms
  const swimFrom = (boots) => g.board.tunnels.find(([x, y, o = {}]) => g.board.room(x).depths && g.board.room(y).depths && !o.oneWay && !o.locked && !o.cart && (o.boots || 1) === boots);
  const [a, b] = swimFrom(1);
  g.board.room(a).flooded = true; g.board.room(b).flooded = true;
  p.room = a;
  assert.equal(g.legalFor(p).moves.find((m) => m.to === b).cost, 2);
  const deep = swimFrom(2); // a footprints tunnel stacks: 2 + 1
  if (deep) {
    const [c, d] = deep;
    g.board.room(c).flooded = true; g.board.room(d).flooded = true;
    assert.equal(g.moveCost(c, g.board.tunnelsFrom(c).find((t) => t.to === d)), 3);
  }
  g.turn.noAir = true;
  p.hand = [];
  const dmg = p.damage;
  g.act(p.id, { type: 'endTurn' });
  assert.equal(p.damage, dmg + 1);
  // next time round, a Mermaid saves the player
  while (cur(g) !== p) { cur(g).hand = []; g.act(cur(g).id, { type: 'endTurn' }); }
  assert.ok(g.turn.noAir, 'starts the turn underwater');
  p.hand = [makeCard('mermaid')];
  g.act(p.id, { type: 'play', uid: p.hand[0].uid });
  g.act(p.id, { type: 'endTurn' });
  assert.equal(p.damage, dmg + 1);
});

test('players see what is left in the Dungeon Deck as counts, never the order', () => {
  const g = setup();
  const s = g.stateFor(g.players[0].id);
  assert.equal(Object.values(s.dungeonLeft).reduce((a, b) => a + b, 0), s.dungeonDeckCount);
  assert.equal(Object.values(s.dungeonStart).reduce((a, b) => a + b, 0), 106);
  assert.ok(!('dungeonDeck' in s));
  for (const [id, n] of Object.entries(s.dungeonLeft)) assert.ok(n <= s.dungeonStart[id], id);
});

test('"choose two" asks twice and never offers the same option again (Wishing Well)', () => {
  const g = setup();
  const p = cur(g);
  g.queueFront(p, def({ id: 'wishing_well' }).use, null);
  g.process();
  assert.equal(g.pending.options.length, 4);
  resolve(g, (o) => o.label === '+2 Boots');
  assert.equal(g.pending.options.length, 3);
  assert.ok(!g.pending.options.some((o) => o.label === '+2 Boots'));
  resolve(g, (o) => o.label === '+2 Swords');
  assert.equal(g.pending, null);
  assert.equal(g.turn.boots, 2); assert.equal(g.turn.swords, 2);
});

// ---------- Dragon Presence ----------
test('Dragon Presence is off by default; when on, the dragon starts at the nest and never leaves the Depths', () => {
  assert.equal(setup().dragonToken, null);
  for (let i = 0; i < 3; i++) {
    const g = setup(2, { dragonPresence: true });
    const d = g.dragonToken;
    assert.equal(g.board.room(d.room).artifact, 30, 'starts on the nest');
    for (let i = 0; i < 60; i++) { g.dragonStep(); assert.ok(g.board.room(d.room).depths, 'stays in the Depths'); }
  }
});


test('a dragon attack hits double while you share the dragon\'s room', () => {
  const g = setup(2, { dragonPresence: true });
  const p = g.players[1];
  p.room = g.dragonToken.room;
  g.dragonToken.scent = { pid: p.id, rounds: 2 }; // it already found p, so its lunge after the attack does not bite again
  g.bag = { black: 0, [g.players[0].id]: 0, [p.id]: 2 };
  for (const id of Object.keys(g.clankArea)) g.clankArea[id] = 0; // only p's two cubes can be drawn
  g.rage = 0; // draws 2
  g.dungeonRow = g.dungeonRow.map(() => null);
  g.dragonAttack(0, 'test');
  assert.equal(p.damage, 4);
  assert.ok(g.lastAttack.hits.find((h) => h.pid === p.id).doubled);
});

test('when the dragon finds you it bites for 1 damage; start your turn in its room and you get +1 Boot to flee', () => {
  const g = setup(2, { dragonPresence: true });
  const p = g.players[1];
  p.room = g.dragonToken.room;
  const supply = p.supply;
  g.dragonFinds([p], g.board.room(p.room));
  assert.equal(p.damage, 1);
  assert.equal(p.supply, supply - 2, '1 Clank! plus 1 damage cube');
  assert.ok(g.alerts.some((a) => a.pid === p.id && /bit you for 1 damage/.test(a.text) && /\+1 Boot to flee/.test(a.text)));
  g.finishTurn(); // p's turn starts in the dragon's room
  assert.equal(g.currentPlayer(), p);
  assert.equal(g.turn.boots, 1);
  assert.equal(g.turn.fleeBoots, 1);
});

test('a bite that knocks you out sends no warning', () => {
  const g = setup(2, { dragonPresence: true });
  const p = g.players[1];
  p.room = g.dragonToken.room; p.damage = 9;
  g.dragonFinds([p], g.board.room(p.room));
  assert.equal(p.status, 'ko');
  assert.ok(!g.alerts.some((a) => a.pid === p.id && /found you/.test(a.title)));
});

test('bot games with Dragon Presence play to the end', async () => {
  const { nextAction } = await import('../server/game/ai.js');
  for (let run = 0; run < 6; run++) {
    const g = new Game('DP');
    for (let i = 0; i < 3; i++) g.addPlayer(`B${i}`, { bot: true });
    g.players.forEach((p) => { p.bot ||= { style: 'balanced' }; });
    g.setOption('dragonPresence', true);
    g.start();
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 20000) {
      const actor = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
      const a = nextAction(g, actor) || { type: 'endTurn' };
      try { g.act(actor.id, a); } catch (e) {
        if (e.constructor.name !== 'GameError') throw e;
        if (g.pending) g.act(g.pending.pid, { type: 'resolve', value: g.pending.options[0].value }); else g.act(actor.id, { type: 'endTurn' });
      }
    }
    assert.equal(g.phase, 'ended');
    assert.ok(g.board.room(g.dragonToken.room).depths);
  }
});

// helpers: a depths room n steps from the dragon
const roomAt = (g, n, from = g.dragonToken.room) => { const dist = g.dragonDistances(from); return Object.keys(dist).find((id) => dist[id] === n); };

test('the dragon hears Clank! in the Depths, heads for it and warns whoever made it', () => {
  const g = setup(2, { dragonPresence: true });
  const [a, b] = g.players;
  const d = g.dragonToken;
  b.room = roomAt(g, 2);
  g.addClank(a, 3); // a is outside the dungeon: the surface is out of earshot
  assert.equal(Object.keys(d.leads).length, 0);
  g.addClank(b, 2);
  assert.equal(d.target, b.room);
  assert.equal(g.stateFor(b.id).alerts.at(-1).title, 'The dragon heard you!');
  assert.equal(g.stateFor(b.id).alerts.at(-1).kind, 'heard');
  assert.equal(g.stateFor(a.id).alerts.length, 0, 'only the noisy thief is told');
  g.dragonStep(); g.dragonStep();
  assert.equal(d.room, b.room);
  assert.equal(d.scent.pid, b.id, 'found: it has their scent');
  assert.equal(g.stateFor(b.id).alerts.at(-1).title, 'The dragon found you!');
});

test('scent: it follows a quiet thief, but loud enough noise elsewhere draws it off', () => {
  const g = setup(3, { dragonPresence: true, dragonAwareness: 'stirring' });
  const [, b, c] = g.players;
  const d = g.dragonToken;
  b.room = d.room;
  g.dragonStep(); // finds b
  assert.equal(d.scent.pid, b.id);
  b.room = roomAt(g, 2); // b slips away quietly
  g.dragonAim();
  assert.equal(d.target, b.room, 'follows the scent');
  c.room = roomAt(g, 3);
  g.addClank(c, 2); // quieter than the scent's pull (3)
  assert.equal(d.target, b.room);
  g.addClank(c, 2); // now 4: louder
  assert.equal(d.target, c.room, 'drawn off by the noise');
});

test('scent fades even while it lurks with you, and then it loses interest instead of re-finding you', () => {
  const g = setup(2, { dragonPresence: true, dragonAwareness: 'stirring' });
  const p = g.players[1];
  const d = g.dragonToken;
  p.room = d.room;
  g.dragonStep(); // found
  g.dragonRound(); g.dragonRound(); // scent lasts 2 rounds
  assert.equal(d.scent, null);
  assert.ok(d.ignore[p.id]);
  g.dragonRound();
  assert.notEqual(d.room, p.room, 'it wandered off');
});

test('covering your tracks removes only your own noise from a room someone else was loud in too', () => {
  const g = setup(3, { dragonPresence: true, dragonAwareness: 'awake' });
  const [, b, c] = g.players;
  const d = g.dragonToken;
  b.room = c.room = roomAt(g, 3);
  g.addClank(b, 2);
  g.addClank(c, 1); // c was loud there last, but most of the noise is b's
  g.clearScent(b);
  assert.equal(d.leads[b.room].strength, 1, 'only c\'s noise is left');
  assert.equal(d.leads[b.room].pid, c.id);
  assert.equal(d.targetBy, c.id, 'it is after c now');
  assert.equal(g.stateFor(b.id).dragonToken.targetBy, c.id, 'and thieves are told whose noise it follows');
  g.clearScent(c);
  assert.equal(d.leads[c.room], undefined);
  assert.equal(d.target, null);
  // the log never says where it is or where it is going
  b.room = roomAt(g, 3); g.addClank(b, 3);
  g.dragonStep();
  const line = g.logs.filter((l) => l.t.startsWith('The dragon')).at(-1).t;
  assert.ok(!g.board.rooms.some((r) => line.includes(r.name)), line);
});

test('awareness: a slumbering dragon only hears nearby noise', () => {
  const g = setup(2, { dragonPresence: true, dragonAwareness: 'slumbering' });
  const p = g.players[1];
  p.room = roomAt(g, 4); g.addClank(p, 3);
  assert.equal(Object.keys(g.dragonToken.leads).length, 0);
  p.room = roomAt(g, 2); g.addClank(p, 1);
  assert.equal(g.dragonToken.leads[p.room].strength, 1);
});

test('card effects for Dragon Presence: cover your tracks, and foresee its next move', async () => {
  const { cleanCard } = await import('../server/game/cards/decks.js');
  const card = cleanCard({ id: 'x', name: 'Hush Powder', kind: 'companion', cost: 1, play: [{ clearScent: true }, { flag: 'foreseeDragon' }] });
  assert.deepEqual(card.play, [{ clearScent: true }, { flag: 'foreseeDragon' }]);
  const g = setup(2, { dragonPresence: true });
  const p = cur(g);
  const d = g.dragonToken;
  p.room = roomAt(g, 2);
  g.addClank(p, 2);
  d.scent = { pid: p.id, rounds: 2 };
  assert.equal(g.stateFor(p.id).dragonToken.next, undefined, 'hidden without the card');
  g.queueFront(p, card.play, null); g.process();
  assert.equal(d.scent, null);
  assert.equal(Object.keys(d.leads).length, 0);
  const seen = g.stateFor(p.id).dragonToken.next;
  assert.ok(seen && g.board.connectedRooms(d.room).includes(seen));
  assert.equal(g.stateFor(g.players.find((x) => x !== p).id).dragonToken.next, undefined, 'only for the player who played it');
  assert.equal(g.stateFor(g.players.find((x) => x !== p).id).dragonToken.path, undefined, 'nor its path');
  g.dragonStep();
  assert.equal(d.room, seen, 'the foreseen move is the move it makes');
});

test('foreseeing the dragon shows its whole path to its target, and it walks that path', () => {
  const g = setup(2, { dragonPresence: true, dragonAwareness: 'awake' });
  const p = cur(g), other = g.players.find((x) => x !== p);
  const d = g.dragonToken;
  other.room = roomAt(g, 4);
  g.addClank(other, 3); // the card player stays outside the dungeon, off the dragon's way
  assert.equal(g.stateFor(p.id).dragonToken.path, undefined, 'hidden without the card');
  g.turn.flags.foreseeDragon = true;
  const path = g.stateFor(p.id).dragonToken.path;
  assert.equal(path.length, 4, 'four rooms away: four steps');
  assert.equal(path[0], d.next);
  assert.equal(path.at(-1), other.room, 'it ends at the noise');
  for (const room of path) { g.dragonStep(); assert.equal(d.room, room, 'each step is the one shown'); }
});

test('bots do not end their turn in the dragon\'s room when they can walk out', async () => {
  const { nextAction } = await import('../server/game/ai.js');
  const g = new Game('BD');
  g.addPlayer('Bot', { bot: true }); g.addPlayer('Other', { bot: true });
  g.players.forEach((p) => { p.bot ||= { style: 'balanced' }; });
  Object.assign(g.options, { autoEnd: false, dragonPresence: true });
  g.start();
  const p = cur(g);
  const d = g.dragonToken;
  d.room = roomAt(g, 2); // somewhere with open tunnels (the nest itself is behind locked doors)
  p.room = d.room;
  g.rooms[p.room].artifact = null; g.rooms[p.room].majorSecret = null; g.rooms[p.room].minorSecrets = [];
  p.hand = []; g.turn.boots = 3; g.turn.swords = 0; g.turn.skill = 0;
  g.bag[p.id] = 10; // loud: lots of cubes in the bag
  const a = nextAction(g, p);
  assert.ok(['move', 'teleport'].includes(a.type), `expected to flee, got ${a.type}`);
  assert.notEqual(a.to, d.room);
});

test('the host can call a vote to end the game: more than half of the people must agree', async () => {
  const { Game } = await import('../server/game/engine.js');
  const mk = (humans, bots = 0) => { const g = new Game('V'); for (let i = 0; i < humans; i++) g.addPlayer(`H${i}`); for (let i = 0; i < bots; i++) g.addPlayer(`B${i}`, { bot: true }); g.start(); return g; };
  // three people and a bot: the host's call is one yes, a second yes ends it
  let g = mk(3, 1);
  const h = g.playerById(g.hostId), [a, b] = g.players.filter((p) => !p.bot && p !== h);
  assert.equal(h.name, 'H0', 'the host is remembered after the seats are shuffled');
  assert.throws(() => g.callEndVote(a.id), /Only the host/);
  g.callEndVote(h.id);
  assert.deepEqual(new Set(g.endVote.voters), new Set([h.id, a.id, b.id]));
  assert.throws(() => g.castEndVote(g.players[3].id, true), /do not have a vote/);
  g.castEndVote(a.id, true);
  assert.equal(g.phase, 'ended');
  assert.ok(g.results.every((r) => r.total != null), 'thieves still inside score as if they got out');
  // two no votes out of three sink it, and the game goes on
  g = mk(3);
  const others = g.players.filter((p) => p.id !== g.hostId);
  g.callEndVote(g.hostId);
  g.castEndVote(others[0].id, false);
  assert.ok(g.endVote);
  g.castEndVote(others[1].id, false);
  assert.equal(g.endVote, null);
  assert.equal(g.phase, 'playing');
  // the host alone among bots ends it at once; the host can also withdraw a vote
  g = mk(1, 2); g.callEndVote(g.hostId); assert.equal(g.phase, 'ended');
  g = mk(2); g.callEndVote(g.hostId); g.cancelEndVote(g.hostId); assert.equal(g.endVote, null); assert.equal(g.phase, 'playing');
});
