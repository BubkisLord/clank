// Custom decks: validation, registering their cards, playing a game with one, and saving them to disk.
import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Game } from '../server/game/engine.js';
import { CARD_DEFS, def } from '../server/game/cards/index.js';
import { BASE_DECK, BASE_CARDS, BUILTIN_DECKS, cleanDeck, cleanCard, registerDeck, DeckError } from '../server/game/cards/decks.js';
import { nextAction } from '../server/game/ai.js';

process.env.CLANK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'clank-decks-'));
const store = await import('../server/decks-store.js');

const copy = (x) => JSON.parse(JSON.stringify(x));
const deckWith = (edit) => { const d = copy(BASE_DECK); edit(d.cards); return { ...cleanDeck(d), id: 'test', name: 'Test' }; };

test('the base deck survives the round trip and keeps its card ids', () => {
  assert.equal(BASE_DECK.cards.length, BASE_CARDS.length);
  assert.equal(BASE_DECK.cards.reduce((s, c) => s + c.qty, 0), 106);
  const { list, custom } = registerDeck(BASE_DECK);
  assert.deepEqual(custom, []);
  assert.deepEqual(list.map((x) => x.id).sort(), BASE_CARDS.map((d) => d.id).sort());
  // a cloned, unedited deck (as saved JSON) is still the base game
  assert.deepEqual(registerDeck(cleanDeck(copy(BASE_DECK))).custom, []);
});

test('effects written in several objects or one compare the same', () => {
  const a = cleanCard({ id: 'a', name: 'A', kind: 'companion', cost: 1, play: [{ skill: 2, draw: 1 }] });
  const b = cleanCard({ id: 'a', name: 'A', kind: 'companion', cost: 1, play: [{ skill: 2 }, { draw: 1 }] });
  assert.deepEqual(a, b);
});

test('validation rejects code, unknown effects and impossible cards', () => {
  const card = (o) => ({ id: 'x', name: 'X', kind: 'companion', qty: 1, cost: 1, ...o });
  const bad = [
    card({ play: [{ fn: 'process.exit()' }] }),
    card({ play: [{ explode: 3 }] }),
    card({ kind: 'wizard' }),
    card({ kind: 'monster', swords: 2, play: [{ skill: 1 }] }),
    card({ play: [{ skill: 99 }] }),
    card({ qty: 0 }),
    card({ play: [{ choose: [{ label: 'only one', effects: [] }] }] }),
    card({ play: [{ when: { fn: 1 }, effects: [] }] }),
    card({ play: [{ trash: { from: ['bank'] } }] }),
    card({ play: [{ discardThen: [{ discardThen: [{ discardThen: [{ discardThen: [{ discardThen: [{ discardThen: [{ draw: 1 }] }] }] }] }] }] }] }),
    card({ id: '../etc' }),
    card({ name: '' }),
  ];
  for (const c of bad) assert.throws(() => cleanCard(c), DeckError, JSON.stringify(c));
  assert.throws(() => cleanDeck({ name: 'Tiny', cards: [card({ qty: 5 })] }), /at least 20/);
  assert.throws(() => cleanDeck({ name: 'Twins', cards: [card({ qty: 10 }), card({ qty: 10 })] }), /share the id/);
  assert.throws(() => cleanDeck({ name: '', cards: [card({ qty: 10 })] }), /Deck name/);
});

test('edited and new cards get stable content ids and their own definitions', () => {
  const deck = deckWith((cards) => {
    cards.find((c) => c.id === 'kobold').swords = 4;
    cards.push({ id: 'card_new', name: 'Lucky Coin', kind: 'companion', tags: ['equipment'], qty: 2, cost: 2, points: 1, text: 'Choose one.',
      play: [{ choose: [{ label: '+2 Gold', effects: [{ gold: 2 }] }, { label: 'Draw', effects: [{ draw: 1 }] }] }, { when: { has: 'artifact' }, effects: [{ skill: 1 }] }] });
  });
  const a = registerDeck(deck), b = registerDeck(copy(deck));
  assert.equal(a.custom.length, 2);
  assert.deepEqual(a.custom, b.custom, 'same content, same ids');
  const kobold = CARD_DEFS[a.custom.find((id) => CARD_DEFS[id].name === 'Kobold')];
  assert.equal(kobold.swords, 4);
  assert.equal(CARD_DEFS.kobold.swords, 1, 'the base Kobold is untouched');
  assert.ok(a.list.some((x) => x.id === 'goblin') === false);
});

test('end-game bonuses and room limits are plain data that survive editing', () => {
  const deck = deckWith((cards) => { cards.find((c) => c.id === 'dwarven_peddler').cost = 2; cards.find((c) => c.id === 'cave_troll').swords = 5; });
  const { custom } = registerDeck(deck);
  assert.equal(custom.length, 2);
  const peddler = CARD_DEFS[custom.find((id) => CARD_DEFS[id].name === 'Dwarven Peddler')];
  assert.deepEqual(peddler.endScore, { treasures: 2, points: 4 });
  assert.equal(CARD_DEFS[custom.find((id) => CARD_DEFS[id].name === 'Cave Troll')].where, 'depths');
  assert.throws(() => cleanCard({ id: 'x', name: 'X', kind: 'companion', endScore: { fn: 1, points: 2 } }), DeckError);
  assert.throws(() => cleanCard({ id: 'x', name: 'X', kind: 'monster', swords: 1, where: 'moon' }), DeckError);
});

test('a saved deck that names a base card which no longer exists still loads', () => {
  const d = cleanDeck({ name: 'Old', cards: [{ id: 'magic_spring', baseId: 'magic_spring', name: 'Magic Spring', kind: 'device', qty: 10, cost: 3, use: [{ trash: { from: ['hand'] } }] }, { id: 'b', name: 'B', kind: 'monster', qty: 10, swords: 1 }] });
  assert.equal(d.cards[0].baseId, undefined);
});

test('a game plays to the end with a custom deck, and clients get the custom cards', () => {
  const deck = deckWith((cards) => {
    for (const c of cards) if (c.kind !== 'monster') c.cost = Math.max(1, (c.cost || 0) - 1); // a cheap dungeon
    cards.push({ id: 'card_x', name: 'Rummage', kind: 'companion', tags: ['action'], qty: 6, cost: 2, points: 0, text: 'Discard a card to draw two.', play: [{ discardThen: [{ draw: 2 }] }, { trash: { from: ['discard'], match: 'stumble', optional: true } }] });
  });
  for (let run = 0; run < 5; run++) {
    const g = new Game('DECK');
    g.addPlayer('Host');
    g.addPlayer('Bot', { bot: true });
    g.players.forEach((p) => { p.bot ||= { style: 'balanced' }; });
    g.setDeck(deck);
    g.start();
    assert.equal(g.dungeonDeck.length + g.dungeonRow.filter(Boolean).length, 112);
    const s = g.stateFor(g.players[0].id);
    assert.ok(Object.keys(s.customCards).length > 40);
    for (const id of Object.keys(s.customCards)) assert.ok(id.startsWith('x_'));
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
    assert.equal(g.phase, 'ended', 'game should end');
    for (const p of g.players) for (const c of [...p.deck, ...p.hand, ...p.discard, ...p.playArea]) assert.ok(def(c), `unknown card ${c.id}`);
  }
});

test('built-in add-ons hold the right cards, keep their ids and play to the end with the base deck', () => {
  const totals = Object.fromEntries(BUILTIN_DECKS.map((d) => [d.id, d.cards.reduce((s, c) => s + c.qty, 0)]));
  assert.deepEqual(totals, { base: 106, 'middle-earth': 130, 'sunken-treasures': 35, 'dragon-presence': 8, 'mine-carts': 8, 'cave-ins': 22, darkness: 10 });
  assert.deepEqual(BUILTIN_DECKS.map((d) => d.type), ['deck', 'deck', 'addon', 'addon', 'addon', 'addon', 'addon']);
  for (const deck of BUILTIN_DECKS) {
    assert.deepEqual(registerDeck(deck).custom, [], `${deck.id}: every card is a known card`);
    assert.deepEqual(registerDeck(cleanDeck(copy(deck))).custom, [], `${deck.id}: survives a clone`);
  }
  const addons = BUILTIN_DECKS.filter((d) => d.type === 'addon');
  for (const set of [...addons.map((a) => [a]), addons]) for (let run = 0; run < 3; run++) {
    const g = new Game('EXP');
    g.addPlayer('A', { bot: true }); g.addPlayer('B', { bot: true });
    g.players.forEach((p) => { p.bot ||= { style: 'balanced' }; });
    g.chooseAddons(set); // with the modifiers each add-on switches on
    g.start();
    const deck = { id: set.map((a) => a.id).join('+') };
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
    assert.equal(g.phase, 'ended', `${deck.id} game should end`);
  }
});

test('the deck store saves, lists, loads and deletes decks; the base deck is read-only', () => {
  assert.equal(store.listDecks()[0].id, 'base');
  const saved = store.saveDeck({ name: 'My Heist', cards: BASE_DECK.cards });
  assert.match(saved.id, /^my-heist-[0-9a-f]{6}$/);
  assert.ok(store.listDecks().some((d) => d.id === saved.id && d.total === 106));
  const loaded = store.getDeck(saved.id);
  assert.equal(loaded.name, 'My Heist');
  const edited = copy(loaded); edited.name = 'Renamed'; edited.cards[0].qty = 5;
  store.saveDeck(edited, saved.id);
  assert.equal(store.getDeck(saved.id).cards[0].qty, 5);
  assert.throws(() => store.saveDeck(edited, 'base'), /read-only/);
  assert.throws(() => store.deleteDeck('base'), DeckError);
  assert.throws(() => store.saveDeck(edited, 'sunken-treasures'), /read-only/);
  assert.throws(() => store.deleteDeck('cave-ins'), DeckError);
  assert.deepEqual(store.listDecks().filter((d) => d.builtin).map((d) => d.id), ['base', 'middle-earth', 'sunken-treasures', 'dragon-presence', 'mine-carts', 'cave-ins', 'darkness']);
  assert.equal(store.getDeck('promos'), null, 'the promos are in the base deck now');
  assert.equal(store.listDecks().find((d) => d.id === saved.id).type, 'deck', 'decks saved before add-ons are decks');
  assert.throws(() => store.saveDeck(edited, '../../etc/passwd'), /No such deck/);
  assert.equal(store.getDeck('../x'), null);
  store.deleteDeck(saved.id);
  assert.equal(store.getDeck(saved.id), null);
});

test('"choose N" is validated: fewer picks than options, at most three', () => {
  const opts = (n) => Array.from({ length: n }, (_, i) => ({ label: `O${i}`, effects: [{ gold: 1 }] }));
  const card = (choose, pick) => ({ id: 'x', name: 'X', kind: 'companion', cost: 1, play: [{ choose, pick }] });
  assert.deepEqual(cleanCard(card(opts(4), 2)).play[0].pick, 2);
  assert.equal(cleanCard(card(opts(3), 1)).play[0].pick, undefined);
  assert.throws(() => cleanCard(card(opts(2), 2)), DeckError);
  assert.throws(() => cleanCard(card(opts(4), 4)), DeckError);
});

test('deck settings: flooding is a deck setting, not inferred from the cards', () => {
  const ST = BUILTIN_DECKS.find((d) => d.id === 'sunken-treasures');
  assert.equal(BASE_DECK.settings.flooding, false);
  assert.equal(ST.settings.flooding, true);
  const flooded = (pack) => { const g = new Game('F'); g.addPlayer('A'); g.addPlayer('B'); if (pack.type === 'addon') g.chooseAddons([pack]); else g.chooseDeck(pack); g.start(); return g.board.rooms.some((r) => r.flooded); };
  assert.equal(flooded(ST), true);
  // water cards with flooding switched off: a dry dungeon
  const dry = { ...cleanDeck({ ...copy(ST), settings: { flooding: false } }), id: 'dry' };
  assert.equal(dry.settings.flooding, false);
  assert.equal(flooded(dry), false);
  // base cards with flooding switched on: a flooded dungeon
  const wet = { ...cleanDeck({ ...copy(BASE_DECK), settings: { flooding: true } }), id: 'wet' };
  assert.equal(flooded(wet), true);
  // decks saved before settings existed keep flooding if a card mentions water
  const { settings, ...old } = copy(ST);
  assert.equal(cleanDeck(old).settings.flooding, true);
  assert.equal(cleanDeck({ name: 'Old base', cards: copy(BASE_DECK.cards) }).settings.flooding, false);
  // the store keeps settings, and lists them for the lobby
  const saved = store.saveDeck({ name: 'Wet', settings: { flooding: true }, cards: BASE_DECK.cards });
  assert.equal(store.getDeck(saved.id).settings.flooding, true);
  assert.equal(store.listDecks().find((d) => d.id === saved.id).settings.flooding, true);
  store.deleteDeck(saved.id);
});

test('deck settings: a deck can switch Dragon Presence on by default; the host can still turn it off', () => {
  const dragonDeck = { ...cleanDeck({ ...copy(BASE_DECK), settings: { dragonPresence: true } }), id: 'dragon' };
  assert.equal(dragonDeck.settings.dragonPresence, true);
  assert.equal(BASE_DECK.settings.dragonPresence, false);
  const g = new Game('DP'); g.addPlayer('A'); g.addPlayer('B');
  g.chooseDeck(dragonDeck);
  assert.equal(g.options.dragonPresence, true, 'picking the deck turns it on');
  g.setOption('dragonPresence', false);
  g.setDeck(dragonDeck); // the server re-reads the deck at start: the host's choice stands
  g.start();
  assert.equal(g.dragonToken, null);
  const h = new Game('DP2'); h.addPlayer('A'); h.addPlayer('B');
  h.chooseDeck(dragonDeck); h.chooseDeck(BASE_DECK);
  assert.equal(h.options.dragonPresence, false, 'picking a deck without it switches it back off');
});

test('map modifiers: the host toggles them; picking a deck applies its defaults', () => {
  const g = new Game('M'); g.addPlayer('A'); g.addPlayer('B');
  assert.deepEqual(g.options.modifiers, { caveIns: false, flooding: false, mineCarts: false, darkness: false, largeParty: false });
  const deck = { ...cleanDeck({ ...copy(BASE_DECK), settings: { caveIns: true, darkness: true } }), id: 'mods' };
  g.chooseDeck(deck);
  assert.deepEqual(g.options.modifiers, { caveIns: true, flooding: false, mineCarts: false, darkness: true, largeParty: false });
  g.setOption('darkness', false); g.setOption('flooding', true);
  assert.deepEqual(g.options.modifiers, { caveIns: true, flooding: true, mineCarts: false, darkness: false, largeParty: false });
  g.setDeck(deck); // re-read at start: the host's choices stand
  g.start();
  assert.ok(g.board.rooms.some((r) => r.flooded));
});
