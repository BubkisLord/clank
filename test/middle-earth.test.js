// The Middle-earth deck: reforging, cards that need each other, and whole games with it.
import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { makeCard, publicDef, CARD_DEFS, def } from '../server/game/cards/index.js';
import { endScore } from '../server/game/engine.js';
import { BUILTIN_BY_ID, cleanCard, cleanDeck, registerDeck, DeckError } from '../server/game/cards/decks.js';
import { nextAction } from '../server/game/ai.js';

const ME = BUILTIN_BY_ID['middle-earth'];
const copy = (x) => JSON.parse(JSON.stringify(x));

function setup() {
  const g = new Game('ME');
  g.addPlayer('A'); g.addPlayer('B');
  g.chooseDeck(ME);
  Object.assign(g.options, { autoEnd: false });
  g.start();
  return g;
}
const play = (g, p, card) => { p.hand.push(card); g.act(p.id, { type: 'play', uid: card.uid }); };
const ids = (zone) => zone.map((c) => c.id);

test('the Middle-earth deck is a full built-in deck of known cards that survives a clone', () => {
  assert.equal(ME.type, 'deck');
  assert.equal(ME.cards.reduce((s, c) => s + c.qty, 0), 130);
  assert.deepEqual(registerDeck(ME).custom, []);
  assert.deepEqual(registerDeck(cleanDeck(copy(ME))).custom, []);
  // the forged cards are known to the game but never shuffled into the dungeon
  assert.ok(!ME.cards.some((c) => c.id === 'anduril' || c.id === 'gandalf_the_white'));
  const g = setup();
  assert.equal(g.deckCounts.anduril, undefined);
  assert.equal(publicDef(CARD_DEFS.anduril).forged, true);
});

test('Elrond reforges the Shards of Narsil in the discard pile into Andúril', () => {
  const g = setup();
  const p = g.currentPlayer();
  const shards = makeCard('shards_of_narsil');
  p.discard.push(shards);
  play(g, p, makeCard('elrond'));
  assert.equal(shards.id, 'anduril');
  assert.ok(ids(p.discard).includes('anduril'));
  assert.ok(!ids(p.discard).includes('shards_of_narsil'));
  assert.ok(g.logs.some((l) => /Shards of Narsil becomes Andúril/.test(l.t)));
});

test('Elrond with no shards about does nothing but give skill', () => {
  const g = setup();
  const p = g.currentPlayer();
  const before = g.turn.skill;
  play(g, p, makeCard('elrond'));
  assert.equal(g.turn.skill, before + 3);
  assert.ok(g.logs.some((l) => /has no Shards of Narsil/.test(l.t)));
});

test('Samwise gets his bonus whether Frodo is played before or after him', () => {
  for (const order of [['frodo', 'samwise'], ['samwise', 'frodo']]) {
    const g = setup();
    const p = g.currentPlayer();
    p.hand = []; p.deck = [makeCard('burgle'), makeCard('burgle'), makeCard('burgle')];
    p.damage = 2;
    for (const id of order) play(g, p, makeCard(id));
    assert.equal(p.damage, 1, `${order.join(' then ')}: Sam heals 1`);
    assert.equal(p.hand.length, 1, 'Sam draws a card');
  }
});

test('Samwise alone gets no bonus, and a card never counts itself', () => {
  const g = setup();
  const p = g.currentPlayer();
  p.damage = 2;
  const hand = p.hand.length;
  play(g, p, makeCard('samwise'));
  assert.equal(p.damage, 2);
  assert.equal(p.hand.length, hand);
  // Legolas looks for Gimli, not for another Legolas
  let swords = g.turn.swords;
  play(g, p, makeCard('legolas'));
  play(g, p, makeCard('legolas'));
  assert.equal(g.turn.swords, swords + 4);
  // Legolas and Gimli together: +2 Swords each
  swords = g.turn.swords;
  play(g, p, makeCard('gimli'));
  assert.equal(g.turn.swords, swords + 2 + 2 + 2 + 2); // Gimli's own 2, his bonus, and both Legolas' bonuses
});

test('perTag counts the other cards of a kind in play: Fellowship, and gold for each Dwarf', () => {
  const g = setup();
  const p = g.currentPlayer();
  for (const id of ['frodo', 'gimli', 'balin', 'shards_of_narsil']) p.playArea.push(makeCard(id));
  const skill = g.turn.skill, gold = p.gold;
  play(g, p, makeCard('fellowship_of_the_ring'));
  assert.equal(g.turn.skill, skill + 3); // three companions; the sword is not one
  play(g, p, makeCard('thorins_company'));
  assert.equal(p.gold, gold + 2); // Gimli and Balin
});

test('withCard scores only when you own the named card', () => {
  const g = setup();
  const p = g.currentPlayer();
  const ark = def('arkenstone');
  assert.equal(endScore(ark, p, { gold: 0 }), 0);
  p.discard.push(makeCard('thorin'));
  assert.equal(endScore(ark, p, { gold: 0 }), 5);
});

test('the Witch-king leaves a Morgul Wound and comes back; Éowyn slays him for good; Athelas trashes the wound', () => {
  const g = setup();
  const p = g.currentPlayer();
  const wk = makeCard('witch_king');
  g.dungeonRow[0] = wk;
  g.turn.swords = 10;
  const deckSize = g.dungeonDeck.length;
  g.act(p.id, { type: 'fight', slot: 0 });
  assert.ok(ids(p.discard).includes('morgul_wound'));
  assert.ok(g.dungeonDeck.includes(wk), 'undying: back in the dungeon deck');
  assert.equal(g.dungeonDeck.length, deckSize + 1);
  assert.ok(!g.dungeonDiscard.includes(wk));
  // with Éowyn in play, the next one stays dead
  play(g, p, makeCard('eowyn'));
  const wk2 = makeCard('witch_king');
  g.dungeonRow[1] = wk2;
  g.act(p.id, { type: 'fight', slot: 1 });
  assert.ok(g.dungeonDiscard.includes(wk2));
  assert.ok(!g.dungeonDeck.includes(wk2));
  // Athelas: +2 Skill, trash a wound
  const skillBefore = g.turn.skill;
  play(g, p, makeCard('athelas'));
  const wound = g.pending.options.find((o) => o.card?.id === 'morgul_wound');
  g.act(p.id, { type: 'resolve', value: wound.value });
  assert.equal(ids(p.discard).filter((x) => x === 'morgul_wound').length, 1);
  assert.equal(g.turn.skill, skillBefore + 2);
});

test('the Palantír brings one of the top dungeon cards into the row and sends the rest to the bottom', () => {
  const g = setup();
  const p = g.currentPlayer();
  const top = g.dungeonDeck.slice(0, 4);
  const old = g.dungeonRow[2];
  g.gainCard(p, makeCard('palantir'));
  g.process();
  assert.match(g.pending.title, /top 4 dungeon cards/);
  g.act(p.id, { type: 'resolve', value: top[1].uid });
  g.act(p.id, { type: 'resolve', value: 2 });
  assert.equal(g.dungeonRow[2], top[1]);
  assert.ok(g.dungeonDiscard.includes(old));
  assert.deepEqual(g.dungeonDeck.slice(-3), [top[0], top[2], top[3]]);
});

test('Shadowfax puts a discarded card back on top of your deck', () => {
  const g = setup();
  const p = g.currentPlayer();
  const want = makeCard('anduril');
  p.discard.push(want);
  play(g, p, makeCard('shadowfax'));
  g.act(p.id, { type: 'resolve', value: want.uid });
  assert.equal(p.deck[0], want);
  assert.ok(!p.discard.includes(want));
});

test('defeating the Balrog caves in a tunnel and brings back Gandalf the White', () => {
  const g = setup();
  const p = g.currentPlayer();
  const grey = makeCard('gandalf_the_grey');
  p.discard.push(grey);
  p.room = g.board.rooms.find((r) => r.depths).id;
  g.dungeonRow[0] = makeCard('balrog');
  g.turn.swords = 5;
  const collapsed = () => g.board.tunnels.filter(([, , o = {}]) => o.collapsed).length;
  const before = collapsed();
  g.act(p.id, { type: 'fight', slot: 0 });
  assert.equal(grey.id, 'gandalf_the_white');
  assert.equal(collapsed(), before + 1);
});

test('the Cracks of Doom unmake the One Ring for 15 points', () => {
  const g = setup();
  const p = g.currentPlayer();
  const ring = makeCard('one_ring');
  p.discard.push(ring);
  p.room = g.board.rooms.find((r) => r.depths).id;
  const gold = p.gold, before = g.score(p, true).total;
  g.gainCard(p, makeCard('cracks_of_doom'));
  g.process?.();
  while (g.pending) g.act(g.pending.pid, { type: 'resolve', value: g.pending.options[0].value });
  assert.ok(!ids(p.discard).includes('one_ring'));
  assert.ok(p.trashed.includes(ring));
  assert.equal(p.gold, gold + 1);
  assert.equal(g.score(p, true).total, before + 1 + 15); // the gold, and the deed
});

test('transform, gainCard and perTag are validated: only into a card that ships with the game, never into itself', () => {
  const card = (transform) => ({ id: 'x', name: 'X', kind: 'companion', cost: 1, play: [{ transform }] });
  assert.deepEqual(cleanCard(card({ from: 'burgle', to: 'anduril' })).play, [{ transform: { from: 'burgle', to: 'anduril' } }]);
  assert.deepEqual(cleanCard(card({ from: 'burgle', to: 'anduril', zones: ['discard'] })).play[0].transform.zones, ['discard']);
  assert.throws(() => cleanCard(card({ from: 'burgle', to: 'anduril', zones: [] })), DeckError);
  assert.throws(() => cleanCard({ id: 'z', name: 'Z', kind: 'companion', cost: 1, play: [{ gainCard: 'nope' }] }), DeckError);
  assert.throws(() => cleanCard({ id: 'z', name: 'Z', kind: 'companion', cost: 1, play: [{ perTag: { tag: 'orc', effects: [] } }] }), DeckError);
  assert.deepEqual(cleanCard({ id: 'z', name: 'Z', kind: 'companion', tags: ['dwarf', 'companion'], cost: 1 }).tags, ['companion', 'dwarf']);
  assert.throws(() => cleanCard(card({ from: 'burgle', to: 'no_such_card' })), DeckError);
  assert.throws(() => cleanCard(card({ from: 'anduril', to: 'anduril' })), DeckError);
  assert.throws(() => cleanCard(card({ from: 'Bad Id', to: 'anduril' })), DeckError);
  assert.deepEqual(cleanCard({ id: 'y', name: 'Y', kind: 'companion', cost: 1, play: [{ when: { inPlay: 'frodo' }, effects: [{ draw: 1 }] }] }).play[0].when, { inPlay: 'frodo' });
});

test('bots play games with the Middle-earth deck to the end', () => {
  for (let run = 0; run < 4; run++) {
    const g = new Game('MEB');
    for (let i = 0; i < 3; i++) g.addPlayer(`B${i}`, { bot: true });
    g.players.forEach((p) => { p.bot ||= { style: 'balanced' }; });
    g.chooseDeck(ME);
    g.start();
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 20000) {
      const actor = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
      const a = nextAction(g, actor) || { type: 'endTurn' };
      try { g.act(actor.id, a); }
      catch (e) {
        if (e.constructor.name !== 'GameError') throw e;
        if (g.pending) g.act(g.pending.pid, { type: 'resolve', value: g.pending.options[0].value }); else g.act(actor.id, { type: 'endTurn' });
      }
    }
    assert.equal(g.phase, 'ended', `game ${run} should end`);
  }
});

test('the Black Arrow is a device: it lowers the Dragon marker, and once more with Bard in play (before or after)', () => {
  for (const bardFirst of [true, false]) {
    const g = setup();
    const p = g.currentPlayer();
    g.rage = 4;
    if (bardFirst) play(g, p, makeCard('bard'));
    const arrow = makeCard('black_arrow');
    g.gainCard(p, arrow);
    g.process();
    assert.ok(g.dungeonDiscard.includes(arrow), 'used at once, not kept');
    if (!bardFirst) { assert.equal(g.rage, 3); play(g, p, makeCard('bard')); }
    assert.equal(g.rage, 2, bardFirst ? 'Bard first' : 'Bard after');
  }
});

test('the One Ring: +3 Boots in the Depths, -1 elsewhere; -3 Clank!; turns another bought card into a Burgle', () => {
  for (const deep of [true, false]) {
    const g = setup();
    const p = g.currentPlayer();
    p.room = deep ? g.board.rooms.find((r) => r.depths).id : 'start';
    const boots = g.turn.boots;
    g.addClank(p, 4);
    const clank = g.clankArea[p.id];
    const sting = makeCard('sting'), burgle = makeCard('burgle');
    p.discard.push(sting, burgle);
    const ring = makeCard('one_ring');
    play(g, p, ring);
    assert.equal(g.turn.boots, boots + (deep ? 3 : -1), deep ? 'in the Depths' : 'outside the Depths');
    assert.equal(g.clankArea[p.id], clank - 3);
    assert.ok(g.turn.flags.ignoreMonsterTunnels);
    // the choice offers neither starting cards nor the Ring itself
    const offered = g.pending.options.map((o) => o.card.id);
    assert.ok(offered.includes('sting'));
    assert.ok(!offered.includes('burgle') && !offered.includes('one_ring'));
    g.act(p.id, { type: 'resolve', value: sting.uid });
    assert.equal(sting.id, 'burgle');
    assert.equal(ring.id, 'one_ring');
  }
});

test('acquiring the One Ring moves the Dragon marker up 1; with nothing to corrupt it asks nothing', () => {
  const g = setup();
  const p = g.currentPlayer();
  g.rage = 2;
  g.gainCard(p, makeCard('one_ring'));
  g.process();
  assert.equal(g.rage, 3);
  p.hand = []; p.discard = []; p.playArea = [];
  play(g, p, makeCard('one_ring'));
  assert.equal(g.pending, null);
});

test('"if" is decided once, when the card is played; "when" can still fire later', () => {
  const c = cleanCard({ id: 'q', name: 'Q', kind: 'companion', cost: 1, play: [{ if: { inDepths: true }, then: [{ boots: 3 }], else: [{ boots: -1 }] }] });
  assert.deepEqual(c.play, [{ if: { inDepths: true }, then: [{ boots: 3 }], else: [{ boots: -1 }] }]);
  assert.throws(() => cleanCard({ id: 'q', name: 'Q', kind: 'companion', cost: 1, play: [{ if: { nowhere: true }, then: [] }] }), DeckError);
  assert.throws(() => cleanCard({ id: 'q', name: 'Q', kind: 'companion', cost: 1, play: [{ replaceWith: 'nope' }] }), DeckError);
});

test('a deck can set the map background from a fixed list; Middle-earth uses the valley', () => {
  const g = setup();
  assert.equal(g.options.deckSettings.background, 'valley');
  assert.equal(cleanDeck({ ...copy(ME), settings: { background: 'https://evil.example/x.png' } }).settings.background, undefined);
  assert.equal(cleanDeck({ ...copy(ME), settings: { background: 'map' } }).settings.background, undefined);
});

test('when a One Ring arrives, the other Rings in the dungeon become Lure of the Ring', () => {
  const g = setup();
  const all = () => [...g.dungeonDeck, ...g.dungeonRow, ...g.dungeonDiscard].filter(Boolean);
  // put the three Rings back where we want them: one on top of the deck, one deeper, one in the discard
  for (const c of all()) if (c.id === 'one_ring' || c.id === 'lure_of_the_ring') c.id = 'mithril';
  const first = makeCard('one_ring'), deep = makeCard('one_ring'), gone = makeCard('one_ring');
  g.dungeonDeck.unshift(first); g.dungeonDeck.push(deep); g.dungeonDiscard.push(gone);
  g.dungeonRow[0] = null;
  g.fillRowSlot(0);
  g.process();
  assert.equal(first.id, 'one_ring');
  assert.equal(deep.id, 'lure_of_the_ring');
  assert.equal(gone.id, 'lure_of_the_ring');
});

test('two Rings arriving together leave exactly one Ring', () => {
  const g = setup();
  for (const c of [...g.dungeonDeck, ...g.dungeonRow, ...g.dungeonDiscard].filter(Boolean)) if (c.id === 'one_ring' || c.id === 'lure_of_the_ring') c.id = 'mithril';
  const a = makeCard('one_ring'), b = makeCard('one_ring');
  g.dungeonDeck.unshift(a, b);
  g.dungeonRow[0] = null; g.dungeonRow[1] = null;
  g.fillRowSlot(0); g.fillRowSlot(1);
  g.process();
  assert.deepEqual([a.id, b.id].sort(), ['lure_of_the_ring', 'one_ring']);
});

test('Lure of the Ring steals the Ring from a thief next to you, never from one far away', () => {
  const g = setup();
  const [p, o] = g.players;
  const ring = makeCard('one_ring');
  o.deck.push(ring);
  const here = g.board.rooms.find((r) => r.depths && g.board.connectedRooms(r.id).length);
  p.room = here.id;
  o.room = g.board.rooms.find((r) => r.id !== here.id && !g.board.connectedRooms(here.id).includes(r.id)).id; // far away
  g.gainCard(p, makeCard('lure_of_the_ring'));
  g.process();
  assert.equal(g.pending, null);
  assert.ok(o.deck.includes(ring), 'too far: nothing stolen');
  o.room = g.board.connectedRooms(here.id)[0]; // next door
  o.status = 'in';
  g.gainCard(p, makeCard('lure_of_the_ring'));
  g.process();
  g.act(p.id, { type: 'resolve', value: o.id });
  assert.ok(p.discard.includes(ring));
  assert.ok(!o.deck.includes(ring));
});

test('Gollum takes a Lure of the Ring from the Dungeon Row for free', () => {
  const g = setup();
  const p = g.currentPlayer();
  const lure = makeCard('lure_of_the_ring');
  g.dungeonRow[3] = lure;
  play(g, p, makeCard('gollum'));
  const opt = g.pending.options.find((x) => x.card?.id === 'lure_of_the_ring');
  assert.ok(opt);
  assert.ok(g.pending.options.every((x) => x.value == null || x.card?.id === 'lure_of_the_ring'), 'only Lures are offered');
  g.act(p.id, { type: 'resolve', value: opt.value });
  assert.equal(g.dungeonRow[3], null);
  assert.ok(g.dungeonDiscard.includes(lure), 'used at once, like any device');
});

test('Treebeard topples Saruman for 5 points; Théoden casts out Wormtongue and rides with Éowyn', () => {
  const g = setup();
  const p = g.currentPlayer();
  play(g, p, makeCard('treebeard'));
  g.dungeonRow[0] = makeCard('saruman');
  g.turn.swords = 10;
  const gold = p.gold, deeds = p.deeds || 0;
  g.act(p.id, { type: 'fight', slot: 0 });
  assert.equal(p.gold, gold + 4);
  assert.equal((p.deeds || 0) - deeds, 5);
  // Théoden: trash Wormtongue, then draw with Éowyn in play
  play(g, p, makeCard('eowyn'));
  p.discard.push(makeCard('wormtongue'));
  const hand = p.hand.length;
  play(g, p, makeCard('theoden'));
  const grima = g.pending.options.find((o) => o.card?.id === 'wormtongue');
  g.act(p.id, { type: 'resolve', value: grima.value });
  assert.ok(!ids(p.discard).includes('wormtongue'));
  assert.equal(p.hand.length, hand + 1);
});
