import { makeBotProfile, STYLES, LEVELS, PACES } from './ai.js';
import { uid, shuffle, rand } from './util.js';
import { def, makeCard, publicDef, buildDungeonDeck, buildStartingDeck, buildReserve, allPublicDefs, CARD_DEFS, largePartyExtras } from './cards/index.js';
import { RAGE_TRACK, RAGE_TRACK_LARGE, RAGE_START, HEALTH_MAX, CLANK_SUPPLY, DRAGON_CUBES, dragonCubesLarge, MASTERY_POINTS, MARKET_PRICE, generateBoard, floodBoard, collapseTunnelAt, caveInCandidates, RUBBLE_MAX, RUBBLE_MAX_LARGE, addMineCarts, CART_CLANK, publicRules } from './board.js';
import { MAJOR_SECRETS, MINOR_SECRETS, SECRET_DEFS, buildSecretStack, publicSecretDefs, activePools, secretsIn } from './secrets.js';
import { applyEffect, evalCondition } from './effects.js';
import { dragonPlayerMethods, PLAYABLE_SENSE } from './dragon-player.js';
import { BACKGROUNDS, BASE_DECK, DECK_SETTINGS, MODIFIERS, LIMITS as DECK_LIMITS, cleanSettings, registerDeck } from './cards/decks.js';

const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'pink', 'orange']; // the seventh seat: six thieves and a playable dragon
const MAX_PLAYERS = 4, MAX_LARGE = 6; // the 4-6 players modifier (options.modifiers.largeParty) seats six
// starting Clank! by seat: later seats move later, so they start with less
const START_CLANK = { 5: [3, 2, 1, 1, 0], 6: [3, 2, 2, 1, 1, 0] };

class GameError extends Error {}
// Player names are shown to everyone: strip markup characters, collapse whitespace, cap length.
export function cleanName(raw) {
  const n = String(raw ?? '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  return n || 'Nameless Thief';
}
const fail = (m) => { throw new GameError(m); };
const PLACE = { depths: 'the Depths', crystal: 'a Crystal Cave' };

// End-game bonus points from a card's `endScore` (see cards/README.md). `b` is the score breakdown so far.
export function endScore(d, p, b) {
  const e = d.endScore;
  if (!e) return 0;
  if (e.withCard) return [...p.deck, ...p.hand, ...p.discard, ...p.playArea].some((c) => c.id === e.withCard) ? e.points : 0;
  if (e.perCard) return e.points * [...p.deck, ...p.hand, ...p.discard, ...p.playArea].filter((c) => c.id === e.perCard).length;
  if (e.perGold) return e.points * Math.floor(b.gold / e.perGold);
  if (e.mastery) return p.mastery ? e.points : 0;
  if (e.marketItems) return p.items.masterKey + p.items.backpack + p.items.crowns.length >= e.marketItems ? e.points : 0;
  if (e.treasures) {
    const kinds = (p.secrets.some((s) => s.id === 'chalice') ? 1 : 0) + (p.secrets.some((s) => s.id === 'dragon_egg') ? 1 : 0) + (p.monkeyIdols > 0 ? 1 : 0);
    return kinds >= e.treasures ? e.points : 0;
  }
  return 0;
}

// Dragon Presence awareness levels.
//   moves / wakeMoves: rooms per round, before / after the countdown starts
//   range: how many rooms away it can hear Clank! (Infinity: anywhere in the Depths)
//   fade: how much of each lead is left after a round; scent: rounds it can follow a thief it has found, even a quiet one
//   scentPull: how loud (Clank! in one room) other noise must be to draw it off a scent
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// Dragon Presence: when the dragon finds a thief it bites for this much damage; a thief who starts
// their turn in the dragon's room gets this many extra boots to flee.
export const DRAGON_BITE = 1;
export const FLEE_BOOTS = 1;

export const AWARENESS = {
  slumbering: { label: 'Slumbering', moves: 1, wakeMoves: 1, range: 3, fade: 0.5, scent: 1, scentPull: 2 },
  stirring: { label: 'Stirring', moves: 1, wakeMoves: 2, range: Infinity, fade: 0.6, scent: 2, scentPull: 3 },
  awake: { label: 'Wide awake', moves: 2, wakeMoves: 3, range: Infinity, fade: 0.75, scent: 3, scentPull: 4.5 },
  // a player is the dragon (see dragon-player.js): an extra seat, at least 3 players, Darkness always on
  playable: PLAYABLE_SENSE,
};
export const PLAYABLE_MIN = 3;

// Darkness reveal effects: which unexplored Depths rooms each kind finds (artifact rooms only while they still hold one)
const REVEAL_KINDS = {
  artifact: { what: 'an artifact', none: 'artifact', is: (r, rs) => !!rs?.artifact },
  fountain: { what: 'a Healing Fountain', none: 'fountain', is: (r) => !!r.fountain },
  monkeyShrine: { what: 'the Monkey Shrine', none: 'Monkey Shrine', is: (r) => !!r.monkeyShrine },
  market: { what: 'a Market', none: 'Market', is: (r) => !!r.market },
  crystal: { what: 'a Crystal Cave', none: 'Crystal Cave', is: (r) => !!r.crystal },
  secret: { what: 'a room with secrets', none: 'room with secrets', is: (r, rs) => !!(rs?.majorSecret || rs?.minorSecrets?.length) },
};

export class Game {
  constructor(code) {
    this.code = code;
    this.phase = 'lobby';
    this.players = [];
    this.logs = [];
    this.logSeq = 0;
    this.attacks = []; // recent dragon attacks, numbered so clients never miss one
    this.attackSeq = 0;
    this.alerts = []; // per-player warnings shown as a popup (e.g. the dragon has found you)
    this.alertSeq = 0;
    this.dragonToken = null; // Dragon Presence: { room, prev, target, leads: { roomId: { strength, pid, by: { pid: share } } } }
    this.version = 0;
    this.createdAt = Date.now();
    this.options = { autoEnd: true, botLevel: 'medium', botPace: 'mixed', deck: 'base', deckName: BASE_DECK.name, deckSettings: { ...DECK_SETTINGS }, addons: [], addonNames: [], modifiers: { ...Object.fromEntries(MODIFIERS.map((k) => [k, false])), largeParty: false }, extraSecrets: false, dragonPresence: false, dragonAwareness: 'stirring', dragonSeat: 'random' };
    this.deck = BASE_DECK;
    this.addons = []; // add-on packs shuffled into the deck
    this.customCards = [];
  }

  setOption(key, value) {
    if (this.phase !== 'lobby') fail('Options can only be changed before the game starts');
    // the seats there would be with this change: refuse one that leaves too many players seated
    const fits = (o) => { if (this.players.length > this.maxPlayers(o)) fail(`Remove players first: that game seats ${this.maxPlayers(o)}`); };
    const opts = (patch) => ({ ...this.options, ...patch, modifiers: { ...this.options.modifiers, ...(patch.modifiers || {}) } });
    if (key === 'darkness' && !value && this.playableDragon()) fail('A playable dragon needs Darkness');
    if (MODIFIERS.includes(key)) this.options.modifiers[key] = !!value;
    else if (key === 'largeParty') {
      if (!value) fits(opts({ modifiers: { largeParty: false } }));
      this.options.modifiers.largeParty = !!value;
    }
    else if (key === 'dragonPresence') { if (!value) fits(opts({ dragonPresence: false })); this.options.dragonPresence = !!value; if (value && this.playableDragon()) this.options.modifiers.darkness = true; }
    else if (key === 'extraSecrets') this.options.extraSecrets = !!value;
    else if (key === 'dragonAwareness' && AWARENESS[value]) {
      if (value !== 'playable') fits(opts({ dragonAwareness: value }));
      this.options.dragonAwareness = value;
      if (this.playableDragon()) this.options.modifiers.darkness = true;
    }
    else if (key === 'dragonSeat') this.options.dragonSeat = this.players.some((p) => p.id === value) || value === 'randomHuman' ? value : 'random';
    else if (key === 'botLevel' && LEVELS[value]) this.options.botLevel = value;
    else if (key === 'botPace' && PACES[value]) {
      this.options.botPace = value;
      // re-deal the bots already seated so their styles fit the new pace
      const dealt = [];
      for (const p of this.players.filter((x) => x.bot)) { p.bot = makeBotProfile(dealt, value); dealt.push(p.bot.style); }
    }
    else fail('Unknown option');
  }

  // A validated deck (see cards/decks.js) to build the dungeon deck from.
  setDeck(deck) {
    if (this.phase !== 'lobby') fail('Options can only be changed before the game starts');
    this.deck = deck || BASE_DECK;
    this.options.deck = this.deck.id;
    this.options.deckName = this.deck.name;
    this.options.deckSettings = cleanSettings(this.deck.settings, this.deck.cards);
  }

  // Validated add-on packs whose cards are shuffled into the deck (any number, but the whole dungeon deck has a cap).
  setAddons(addons) {
    if (this.phase !== 'lobby') fail('Options can only be changed before the game starts');
    const list = (addons || []).filter(Boolean);
    if (list.some((a) => a.type !== 'addon')) fail('That is a deck, not an add-on');
    const total = [this.deck, ...list].reduce((s, d) => s + d.cards.reduce((n, c) => n + c.qty, 0), 0);
    if (total > DECK_LIMITS.maxTotal) fail(`Too many cards: the dungeon deck would have ${total} (at most ${DECK_LIMITS.maxTotal})`);
    this.addons = list;
    this.options.addons = list.map((a) => a.id);
    this.options.addonNames = list.map((a) => a.name);
  }

  // Lobby defaults: a setting starts on when the deck or any chosen add-on asks for it.
  packSettings(packs = [this.deck, ...this.addons]) {
    return Object.fromEntries(Object.keys(DECK_SETTINGS).map((k) => [k, packs.some((d) => cleanSettings(d.settings, d.cards)[k])]));
  }
  applySetting(k, on) {
    if (k === 'dragonPresence') this.options.dragonPresence = on;
    else if (k === 'darkness' && !on && this.playableDragon()) return; // the playable dragon keeps the dark
    else this.options.modifiers[k] = on;
    if (k === 'dragonPresence' && on && this.playableDragon()) this.options.modifiers.darkness = true;
  }

  // The host picks a deck in the lobby: as setDeck, and the defaults of the deck and add-ons apply (the host can change them after).
  chooseDeck(deck) {
    this.setDeck(deck);
    if (this.addons.length) this.setAddons(this.addons); // still fits under the cap? (throws if not)
    for (const [k, on] of Object.entries(this.packSettings())) this.applySetting(k, on);
  }

  // The host ticks or unticks add-ons: a newly ticked add-on switches its settings on; unticking one switches
  // off what only it asked for. Settings the host changed by hand are otherwise left alone.
  chooseAddons(addons) {
    const before = this.addons;
    this.setAddons(addons);
    const now = this.packSettings();
    const added = this.packSettings(this.addons.filter((a) => !before.some((b) => b.id === a.id)));
    const removed = this.packSettings(before.filter((b) => !this.addons.some((a) => a.id === b.id)));
    for (const k of Object.keys(DECK_SETTINGS)) {
      if (added[k]) this.applySetting(k, true);
      else if (removed[k] && !now[k]) this.applySetting(k, false);
    }
  }

  // ---------------- lobby ----------------
  addPlayer(name, { bot = false } = {}) {
    if (this.phase !== 'lobby') fail('Game already started');
    if (this.players.length >= this.maxPlayers()) fail('Game is full');
    const p = {
      id: uid('p'), token: uid('t') + uid('t'), name: cleanName(name),
      color: COLORS[this.players.length], connected: true,
      deck: [], hand: [], discard: [], playArea: [], trashed: [], deeds: 0, // deeds: points earned by card effects (score)
      damage: 0, supply: CLANK_SUPPLY, gold: 0, room: 'start', artifacts: [], secrets: [],
      items: { masterKey: 0, backpack: 0, crowns: [] }, monkeyIdols: 0, mastery: false,
      status: 'in', koRescued: false, onCountdown: false,
      tally: { monsters: 0, acquired: 0, damage: 0, cards: {} }, // for career stats (server/profiles-store.js)
      profileId: null, // a person's public profile id (set by the server), so others can look up their record
      // bots get a play style (see ai.js); the table is dealt a mix
      bot: bot ? makeBotProfile(this.players.filter((x) => x.bot).map((x) => x.bot.style), this.options.botPace) : null,
    };
    this.players.push(p);
    this.log(`${p.name} joined`);
    return p;
  }

  // a playable dragon takes an extra seat
  maxPlayers(o = this.options) { return (o.modifiers.largeParty ? MAX_LARGE : MAX_PLAYERS) + (o.dragonPresence && o.dragonAwareness === 'playable' ? 1 : 0); }
  gameError(m) { return new GameError(m); }

  removePlayer(pid, reason = 'left') {
    if (this.phase !== 'lobby') return;
    const i = this.players.findIndex((p) => p.id === pid);
    if (i >= 0) {
      this.log(`${this.players[i].name} ${reason}`);
      if (this.options.dragonSeat === pid) this.options.dragonSeat = 'random';
      this.players.splice(i, 1);
      // the host (seat 0) must be a person
      const human = this.players.findIndex((p) => !p.bot);
      if (human > 0) this.players.unshift(...this.players.splice(human, 1));
      this.players.forEach((p, j) => { p.color = COLORS[j]; });
    }
  }

  start() {
    if (this.phase !== 'lobby') fail('Already started');
    const playable = this.playableDragon();
    if (playable && this.players.length < PLAYABLE_MIN) fail(`A playable dragon needs at least ${PLAYABLE_MIN} players`);
    if (playable) this.options.modifiers.darkness = true;
    const n = this.players.length - (playable ? 1 : 0); // the thieves
    if (n < 1) fail('Need at least 1 player');
    this.phase = 'playing';
    const large = !!this.options.modifiers.largeParty;
    this.board = generateBoard(undefined, { large });
    if (large) this.log('4-6 players: a wider dungeon with three more artifacts, a longer rage track, more Boots in the dungeon deck and more in the market.');
    this.log('A new dungeon has been carved out for this heist.');

    // the deck and every add-on, shuffled together (a card in more than one pack adds up its copies)
    const packs = [this.deck, ...this.addons].map(registerDeck);
    const list = packs.flatMap((x) => x.list);
    if (large) list.push(...largePartyExtras(list));
    this.customCards = [...new Set(packs.flatMap((x) => x.custom))];
    if (this.options.dragonPresence) {
      const nest = this.board.rooms.find((r) => r.artifact === 30) || this.board.rooms.filter((r) => r.depths).at(-1);
      this.dragonToken = { room: nest.id, prev: null, target: null, targetBy: null, why: null, next: null, leads: {}, scent: null, ignore: {} };
      this.dragonSense = AWARENESS[this.options.dragonAwareness] || AWARENESS.stirring;
      this.hostId = this.players[0]?.id;
      if (playable) this.setupDragonPlayer();
      else {
        this.dragonAim();
        this.log(`Dragon Presence (${this.dragonSense.label}): a dragon lurks in the Depths. It hunts the Depths by sound — every Clank! you make down there tells it where to look.`);
      }
    }
    if (this.options.modifiers.flooding) { this.board = floodBoard(this.board); this.log('Water has flooded parts of the Depths. Start your turn underwater and you must reach a dry room, or take 1 damage.'); }
    if (this.options.modifiers.mineCarts) {
      this.board = addMineCarts(this.board);
      const tracks = this.board.tunnels.filter(([, , o]) => o?.cart).map(([a, b]) => `${this.board.room(a).name} ↔ ${this.board.room(b).name}`);
      this.log(tracks.length ? `Old mine cart tracks run through the dungeon (${tracks.join(', ')}). A ride costs 1 Boot whatever lies between, but the rattle makes ${CART_CLANK} Clank!.` : 'No mine cart tracks could be laid in this dungeon.');
    }
    this.dungeonDeck = buildDungeonDeck(list);
    this.deckCounts = {}; // how many of each card the dungeon deck started with (public: it is the deck list)
    for (const x of list) this.deckCounts[x.id] = (this.deckCounts[x.id] || 0) + x.qty;
    if (this.deck !== BASE_DECK || this.addons.length) this.log(`The dungeon is stocked from the "${this.deck.name}" deck${this.addons.length ? ` with ${this.addons.map((a) => a.name).join(', ')} shuffled in` : ''}.`);
    this.dungeonRow = [null, null, null, null, null, null];
    this.dungeonDiscard = [];
    this.reserve = buildReserve();
    if (large) for (const k of Object.keys(this.reserve)) this.reserve[k] = Math.ceil(this.reserve[k] * 1.5);
    this.clankArea = {};
    this.bag = { black: large ? dragonCubesLarge(n) : DRAGON_CUBES };
    this.setAside = { black: 0 };
    this.rageTrack = large ? RAGE_TRACK_LARGE : RAGE_TRACK;
    this.rage = RAGE_START[Math.max(2, n)] ?? 0;
    this.market = large ? { masterKey: 3, backpack: 3, crowns: [10, 9, 8, 7] } : { masterKey: 2, backpack: 2, crowns: [10, 9, 8] };
    this.masteryTokens = n;
    this.countdown = null;
    this.queue = [];
    this.pending = null;
    this.turnIdx = 0;
    this.turn = null;
    this.turnNumber = 0;

    // artifacts: remove some at random with fewer players (fewer than 4 on the base map, 5 on the big one)
    const full = large ? 5 : 4;
    const removeCount = Math.max(0, Math.min(full - n, large ? 3 : 2));
    const artRooms = shuffle(this.board.rooms.filter((r) => r.artifact));
    const removedRooms = new Set(artRooms.slice(0, removeCount).map((r) => r.id));
    const removed = artRooms.slice(0, removeCount).map((r) => r.artifact).sort((a, b) => a - b);
    this.rooms = {};
    // the big map has more secret rooms: two sets of tokens
    const stack = (list) => shuffle(large ? [...buildSecretStack(list), ...buildSecretStack(list)] : buildSecretStack(list));
    // the base tokens, plus Extra secrets if ticked and the tokens of every modifier in play
    const pools = activePools(this.options);
    const majors = stack(secretsIn(MAJOR_SECRETS, pools));
    const minors = stack(secretsIn(MINOR_SECRETS, pools));
    for (const r of this.board.rooms) {
      const rs = { artifact: null, majorSecret: null, minorSecrets: [], monkeyIdols: 0 };
      if (r.artifact && !removedRooms.has(r.id)) rs.artifact = r.artifact;
      if (r.majorSecret) rs.majorSecret = majors.pop() || null;
      if (r.minorSecrets) for (let i = 0; i < r.minorSecrets; i++) { const s = minors.pop(); if (s) rs.minorSecrets.push(s); }
      if (r.monkeyShrine) rs.monkeyIdols = 3;
      this.rooms[r.id] = rs;
    }
    if (removed.length) this.log(`Artifacts removed for ${n} players: ${removed.join(', ')}`);
    this.memory = {}; // Darkness: what each thief remembers of the Depths (see see())
    if (this.options.modifiers.darkness) this.log('Darkness: the Depths are dark. You see only the room you are in and the rooms next to it, and remember what you saw.');

    // players: humans in random order, then the bots (also shuffled), so people always play first.
    // The seats are reshuffled, so remember who the host was.
    // The seats are reshuffled, so remember who the host was. A playable dragon keeps the last seat.
    this.hostId = this.hostId ?? this.players[0]?.id;
    const thieves = this.players.filter((p) => p.role !== 'dragon'), dragon = this.dragonPlayer();
    const humans = shuffle(thieves.filter((p) => !p.bot)), bots = shuffle(thieves.filter((p) => p.bot));
    this.players.splice(0, this.players.length, ...humans, ...bots, ...(dragon ? [dragon] : []));
    this.players.forEach((p, i) => {
      p.color = COLORS[i];
      this.clankArea[p.id] = 0;
      this.bag[p.id] = 0;
      if (p === dragon) return this.dragonStartMemory(p);
      p.deck = buildStartingDeck();
      this.drawCards(p, 5, true);
    });
    const startClank = START_CLANK[n] || [3, 2, 1, 0];
    this.players.forEach((p, i) => { if (p !== dragon) this.addClank(p, startClank[i] || 0); });

    // dungeon row without dragon symbols
    const held = [];
    for (let i = 0; i < 6; i++) {
      let c = this.dungeonDeck.shift();
      while (c && def(c).dragon) { held.push(c); c = this.dungeonDeck.shift(); }
      this.dungeonRow[i] = c || null;
    }
    this.dungeonDeck.push(...held);
    shuffle(this.dungeonDeck);
    this.stackDungeon?.(this); // tutorials script the opening row and the top of the deck
    for (const c of this.dungeonRow) if (c && def(c).arrive) this.queueBack(this.players[0], def(c).arrive, c);
    for (const p of this.players) this.see(p);
    this.log(`Game started. ${this.players[0].name} goes first.`);
    this.beginTurn();
    this.process();
  }

  // ---------------- helpers ----------------
  // who: only these players see the line (Darkness hides what happens out of sight); omitted = everyone
  // at: a room the line gives away (where a thief is): a playable dragon that cannot see thieves there is not told
  log(t, who, at) {
    const dp = at && this.dragonToken?.heard && this.dragonPlayer();
    if (dp && !this.dragonSeesThievesIn(at)) who = (who || this.players.map((p) => p.id)).filter((id) => id !== dp.id);
    this.logs.push({ n: this.logSeq++, t, ...(who ? { who } : {}) });
    if (this.logs.length > 300) this.logs.shift();
  }

  currentPlayer() { return this.players[this.turnIdx]; }
  playerById(id) { return this.players.find((p) => p.id === id); }
  activePlayers() { return this.players.filter((p) => p.status === 'in'); }

  queueBack(p, effects, card) { for (const e of effects || []) this.queue.push({ pid: p.id, e, card }); }
  queueFront(p, effects, card) { this.queue.unshift(...(effects || []).map((e) => ({ pid: p.id, e, card }))); }

  prompt(p, spec, resolve) {
    if (this.pending) throw new Error('prompt while pending');
    // fresh: rebuilds the choice from scratch, used when a postponed choice is taken up again (the options
    // depend on where the player stands, and they may have moved since)
    this.pending = { pid: p.id, title: spec.title, options: spec.options, resolve, ...(spec.kind ? { kind: spec.kind } : {}), ...(spec.fresh ? { fresh: spec.fresh } : {}) };
  }

  process(depth = 0) {
    let guard = 0;
    while (!this.pending && this.queue.length && guard++ < 10000) {
      const { pid, e, card } = this.queue.shift();
      const p = this.playerById(pid);
      if (!p) continue;
      applyEffect(this, p, e, card);
    }
    if (!this.pending) {
      this.checkConditionals();
      if (this.queue.length) return this.process(depth);
      const turnChanged = this.afterProcess();
      if (turnChanged && this.queue.length && depth < 50) return this.process(depth + 1);
    }
    this.version++;
  }

  checkConditionals() {
    const t = this.turn;
    if (!t) return;
    const p = this.currentPlayer();
    const still = [];
    for (const c of t.conditionals) {
      if (evalCondition(this, p, c.cond, c.card)) this.queueBack(p, c.effects, c.card);
      else still.push(c);
    }
    t.conditionals = still;
  }

  afterProcess() {
    if (this.phase !== 'playing') return false;
    const p = this.currentPlayer();
    let changed = false;
    // current player knocked out mid-turn: their turn ends immediately
    if (this.turn && p.status === 'ko') { this.finishTurn(); changed = true; }
    // nothing left to do: end the turn automatically
    else if (this.turn?.dragon) { // the dragon has played its card (or has none) and has no Moves left
      const L = this.options.autoEnd && !this.pending && this.legalFor(p);
      if (L && !L.hasAction) { this.log('The dragon has nothing left to do — its turn ends'); this.finishTurn(); changed = true; }
    }
    else if (this.turn && this.options.autoEnd && p.hand.length === 0 && !this.pending) {
      const L = this.legalFor(p);
      if (L && !L.hasAction) { this.log(`${p.name} has nothing left to do — turn ends`); this.finishTurn(); changed = true; }
    }
    this.checkGameEnd();
    return changed;
  }

  drawCards(p, n, silent = false) {
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      if (p.deck.length === 0) {
        if (p.discard.length === 0) break;
        p.deck = shuffle(p.discard);
        p.discard = [];
        p.shuffles = (p.shuffles || 0) + 1; // lets the client animate the reshuffle
      }
      p.hand.push(p.deck.shift());
      drawn++;
    }
    if (!silent && drawn) this.log(`${p.name} draws ${drawn} card${drawn === 1 ? '' : 's'}`);
  }

  addClank(p, n) {
    const t = this.turn;
    const mine = t && this.currentPlayer() === p;
    if (n > 0) {
      if (p.status !== 'in') return;
      if (mine) {
        t.clankMade += n;
        t.skill += n * t.skillPerClank;
        const off = Math.min(t.negativeClank, n);
        t.negativeClank -= off;
        n -= off;
        if (off) this.log(`${p.name} avoids ${off} Clank!`);
      }
      const add = Math.min(n, p.supply);
      if (add > 0) {
        p.supply -= add;
        this.clankArea[p.id] += add;
        this.log(`${p.name} makes ${add} Clank!`);
        if (this.playableDragon() && this.dragonToken) this.dragonHearsPlayable(p, add);
        else this.dragonHears(p, add);
      }
    } else if (n < 0) {
      let r = -n;
      const rem = Math.min(r, this.clankArea[p.id]);
      this.clankArea[p.id] -= rem;
      p.supply += rem;
      r -= rem;
      if (rem) this.log(`${p.name} removes ${rem} Clank!`);
      if (mine) t.negativeClank += r;
    }
  }

  heal(p, n, at) {
    const h = Math.min(n, p.damage);
    if (h <= 0) return;
    p.damage -= h;
    p.supply += h;
    this.log(`${p.name} heals ${h}`, undefined, at); // at: a fountain, which gives away where they are
  }

  dealDamage(p, n, source) {
    if (p.status !== 'in' || n <= 0) return;
    const before = p.damage;
    p.damage = Math.min(HEALTH_MAX, p.damage + n);
    if (p.tally) p.tally.damage += p.damage - before;
    this.log(`${p.name} takes ${n} damage (${source})`);
    if (p.damage >= HEALTH_MAX) this.knockOut(p);
  }

  dangerCount() { return this.dungeonRow.filter((c) => c && def(c).danger).length; }
  get rageTrack() { return this._rageTrack || RAGE_TRACK; }
  set rageTrack(t) { this._rageTrack = t; }
  rageValue() { return this.rageTrack[Math.min(this.rage, this.rageTrack.length - 1)]; }
  // where the marker stands on the base game's track: the 4-6 players track is longer, and the bots
  // judge the danger by this (base-track spaces) rather than by the raw index
  rageLevel() { return (this.rage * (RAGE_TRACK.length - 1)) / (this.rageTrack.length - 1); }
  advanceRage() { this.rage = Math.min(this.rage + 1, this.rageTrack.length - 1); this.log(`The dragon's rage increases (now draws ${this.rageValue()} cubes)`); }

  dragonAttack(extra = 0, reason = 'dungeon row') {
    for (const p of this.players) { this.bag[p.id] += this.clankArea[p.id]; this.clankArea[p.id] = 0; }
    const n = this.rageValue() + this.dangerCount() + extra;
    const drawn = [], doubled = {};
    for (let i = 0; i < n; i++) {
      const keys = Object.keys(this.bag).filter((k) => this.bag[k] > 0);
      const total = keys.reduce((s, k) => s + this.bag[k], 0);
      if (total === 0) break;
      let r = Math.floor(rand() * total);
      let key = keys[0];
      for (const k of keys) { if (r < this.bag[k]) { key = k; break; } r -= this.bag[k]; }
      this.bag[key]--;
      if (key === 'black') { this.setAside.black++; drawn.push('black'); continue; }
      const p = this.playerById(key);
      drawn.push(p.color);
      if (p.status !== 'in') { p.supply++; continue; } // treated as black
      this.dealDamage(p, 1, 'dragon');
      // Dragon Presence: sharing a room with the dragon doubles every hit (the extra comes from your supply)
      if (this.dragonToken?.room === p.room && p.status === 'in' && p.supply > 0) { p.supply--; this.dealDamage(p, 1, 'the dragon is in the room'); doubled[p.id] = (doubled[p.id] || 0) + 1; }
    }
    this.log(`DRAGON ATTACK (${reason}): ${n} cube${n === 1 ? '' : 's'} drawn — ${drawn.length ? drawn.join(', ') : 'bag empty'}`);
    const hit = {};
    for (const c of drawn) if (c !== 'black') { const p = this.players.find((x) => x.color === c); if (p) hit[p.id] = (hit[p.id] || 0) + 1; }
    for (const [pid, x] of Object.entries(doubled)) { hit[pid] += x; this.log(`${this.playerById(pid).name} shares a room with the dragon: double damage!`); }
    this.lastAttack = { seq: ++this.attackSeq, n, drawn, reason, hits: Object.entries(hit).map(([pid, dmg]) => ({ pid, dmg, doubled: !!doubled[pid] })) };
    this.attacks.push(this.lastAttack);
    if (this.attacks.length > 6) this.attacks.shift();
    // the Countdown Track's attacks do not bring the ceiling down: escaping at the end is pressure enough
    if (this.options.modifiers.caveIns && this.phase === 'playing' && reason !== 'countdown') this.caveIn(this.lastAttack);
    if (this.dragonToken && this.phase === 'playing') { if (this.playableDragon()) this.dragonLunge(); else this.dragonStep(); } // the dragon lunges a room after every attack
  }

  // Cave-ins: every dragon attack shakes down one tunnel in the Depths, if one can go without cutting
  // anyone off from the exit (see caveInCandidates in board.js). Collapsed tunnels are impassable.
  // A card's cave-in (attack null) never clears old rubble; a dragon attack's does (see collapse).
  caveIn(attack) {
    const cands = caveInCandidates(this.board);
    if (!cands.length) return;
    const [a, b] = this.collapse(cands[Math.floor(rand() * cands.length)], (a, b) => `The ceiling gives way: the tunnel between ${this.board.room(a).name} and ${this.board.room(b).name} collapses!`, { natural: !!attack });
    const who = this.witnesses(a, b);
    if (attack) attack.collapsed = { from: a, to: b, ...(who ? { who } : {}) };
  }

  // Bring down tunnel i (a cave-in candidate), logging message(a, b). Returns [a, b].
  // A natural (dragon attack) cave-in keeps the rubble at the cap: past it, the oldest rubble shifts and
  // that tunnel opens again, up to two at a time, so rubble that cards piled on beyond the cap wears away
  // over the following attacks. Cards' cave-ins never reopen anything.
  rubbleMax() { return this.options.modifiers?.largeParty ? RUBBLE_MAX_LARGE : RUBBLE_MAX; }
  collapse(i, message, { natural = false } = {}) {
    const [a, b] = collapseTunnelAt(this.board, i);
    this.log(message(a, b), this.witnesses(a, b));
    (this.rubble ||= []).push(i);
    if (!natural) return [a, b];
    for (let k = 0; k < 2; k++) {
      const down = this.collapsedTunnels();
      if (down.length <= this.rubbleMax()) break;
      this.reopen(down[0], (x, y) => `The rubble shifts: the tunnel between ${this.board.room(x).name} and ${this.board.room(y).name} is open again`);
    }
    return [a, b];
  }
  // Open collapsed tunnel i again (logging message(a, b) if given).
  reopen(i, message) {
    const [a, b, o = {}] = this.board.tunnels[i];
    this.rubble = (this.rubble || []).filter((k) => k !== i);
    if (!o.collapsed) return;
    const { collapsed, ...rest } = o;
    this.board.tunnels = this.board.tunnels.map((t, k) => (k === i ? [a, b, rest] : t));
    if (message) this.log(message(a, b), this.witnesses(a, b));
  }
  // the collapsed tunnels, oldest first (rubble from before the list was kept comes first)
  collapsedTunnels() {
    const down = this.board.tunnels.map((t, i) => (t[2]?.collapsed ? i : -1)).filter((i) => i >= 0);
    const order = (this.rubble || []).filter((i) => down.includes(i));
    return [...down.filter((i) => !order.includes(i)), ...order];
  }

  // Darkness: the ids of the players who can see any of these rooms right now (thieves who are out see
  // everything). Null without Darkness: everyone sees everything.
  witnesses(...ids) {
    if (!this.options.modifiers?.darkness) return null;
    return this.players.filter((p) => { const vis = this.visibleRooms(p); return !vis || ids.some((id) => vis.has(id)); }).map((p) => p.id);
  }

  // ---------------- Dragon Presence ----------------
  // The dragon token prowls the Depths. It cannot see thieves: it hears Clank! made in the Depths,
  // remembers where (leads fade each round) and heads for the loudest lead. It ignores locks, one-way
  // tunnels and monsters, and never leaves the Depths.
  nextTurnIdx() {
    this.turnIdx = (this.turnIdx + 1) % this.players.length;
    if (this.turnIdx === 0 && this.dragonToken && this.phase === 'playing' && !this.playableDragon()) this.dragonRound();
  }

  // Clank! made in the Depths within earshot leaves a lead on that room, remembered with whoever made it.
  dragonHears(p, n) {
    const d = this.dragonToken;
    if (!d || !this.board.room(p.room)?.depths) return; // the surface is out of earshot
    const far = this.dragonDistances(d.room)[p.room];
    if (far == null || far > this.dragonSense.range) return; // too far away to hear
    const lead = d.leads[p.room] || { strength: 0, by: {} };
    const by = { ...(lead.by || (lead.pid ? { [lead.pid]: lead.strength } : {})) };
    by[p.id] = (by[p.id] || 0) + n;
    d.leads[p.room] = { strength: lead.strength + n, pid: p.id, by };
    this.dragonAim();
  }
  // Take one thief's share out of a lead (they covered their tracks); the rest of the noise stays,
  // credited to the loudest of the others. Returns whether they had any share in it.
  dragonForget(rid, pid) {
    const d = this.dragonToken, lead = d.leads[rid];
    const by = lead.by || { [lead.pid]: lead.strength };
    if (!by[pid]) return false;
    const rest = { ...by }; delete rest[pid];
    const strength = Object.values(rest).reduce((s, v) => s + v, 0);
    if (strength < 0.3) delete d.leads[rid];
    else d.leads[rid] = { strength, pid: Object.keys(rest).sort((a, b) => rest[b] - rest[a])[0], by: rest };
    return true;
  }

  dragonDistances(from) {
    const dist = { [from]: 0 }, todo = [from];
    while (todo.length) {
      const u = todo.shift();
      for (const v of this.board.connectedRooms(u)) if (dist[v] == null && this.board.room(v)?.depths) { dist[v] = dist[u] + 1; todo.push(v); }
    }
    return dist;
  }

  // What the dragon wants right now: the loudest lead, or the thief whose scent it has.
  // Noise louder than the scent's pull wins, so a noisy rival can draw it off a quiet one.
  dragonWant() {
    const d = this.dragonToken, sense = this.dragonSense;
    const dist = this.dragonDistances(d.room);
    let best = null;
    for (const [rid, lead] of Object.entries(d.leads)) {
      if (dist[rid] == null || rid === d.room) continue;
      const score = lead.strength - dist[rid] * 0.05; // nearer wins ties
      if (!best || score > best.score) best = { room: rid, score, pid: lead.pid, why: 'noise' };
    }
    const q = d.scent && this.playerById(d.scent.pid);
    if (d.scent && (!q || q.status !== 'in' || !this.board.room(q.room)?.depths)) {
      if (q) this.log(`The dragon loses ${q.name}'s scent`);
      d.scent = null;
    } else if (q && dist[q.room] != null && (!best || sense.scentPull >= best.score)) best = { room: q.room, score: sense.scentPull, pid: q.id, why: 'scent' };
    return best;
  }

  // Re-decide the target and the next room (the next room is fixed in advance, so it can be foreseen).
  dragonAim() {
    const d = this.dragonToken;
    const want = this.dragonWant();
    const was = d.target, wasBy = d.targetBy;
    d.target = want && want.room !== d.room ? want.room : null;
    d.targetBy = d.target ? want.pid : null;
    d.why = want?.why || null;
    const near = this.board.connectedRooms(d.room).filter((id) => this.board.room(id)?.depths);
    let next = null;
    if (want?.room === d.room) next = d.room; // stays on its prey
    else if (d.target) {
      const back = this.dragonDistances(d.target);
      next = near.filter((id) => back[id] != null).sort((a, b) => back[a] - back[b])[0] || null;
    }
    if (!next && near.length) { // wander, but keep the same random choice until something changes
      if (!near.includes(d.next) || d.next === d.room) { const fresh = near.filter((id) => id !== d.prev); const pool = fresh.length ? fresh : near; d.next = pool[Math.floor(rand() * pool.length)]; }
      next = d.next;
    }
    d.next = next;
    // tell the thief it is now coming for, when that changes because of their noise
    if (d.target && d.why === 'noise' && (d.target !== was || d.targetBy !== wasBy)) {
      const p = this.playerById(d.targetBy);
      if (p && p.room === d.target) this.alert(p, 'The dragon heard you!', `Your Clank! carried through the Depths. The dragon is heading for ${this.board.room(d.target).name}: get out of there or keep quiet.`, 'heard');
    }
  }

  // The rooms the dragon means to walk through, in order: its next room, then (if it is heading somewhere)
  // each room it would pick after that, by the same rule dragonAim uses, until it reaches its target.
  // Wandering, it only knows its next room. Empty when it stays put.
  dragonPath() {
    const d = this.dragonToken;
    if (!d.next || d.next === d.room) return [];
    const path = [d.next];
    if (!d.target) return path;
    const back = this.dragonDistances(d.target);
    let cur = d.next;
    while (cur !== d.target && path.length < 40) {
      const near = this.board.connectedRooms(cur).filter((id) => this.board.room(id)?.depths && back[id] != null);
      const step = near.sort((a, b) => back[a] - back[b])[0];
      if (!step || back[step] >= back[cur]) break;
      path.push(step);
      cur = step;
    }
    return path;
  }

  dragonRound() {
    const sense = this.dragonSense, d = this.dragonToken;
    const steps = this.countdown ? sense.wakeMoves : sense.moves; // once someone is out, the dragon wakes further
    for (let i = 0; i < steps && this.phase === 'playing'; i++) if (this.dragonStep({ sniff: true }) === 'stayed') break; // sniffs a found thief once a round
    for (const k of Object.keys(d.leads)) {
      const lead = d.leads[k];
      lead.strength *= sense.fade;
      if (lead.by) for (const id of Object.keys(lead.by)) lead.by[id] *= sense.fade;
      if (lead.strength < 0.3) delete d.leads[k];
    }
    // scent fades every round, even while it lurks with you; it only renews when it finds you again
    for (const k of Object.keys(d.ignore)) if (--d.ignore[k] <= 0) delete d.ignore[k];
    if (d.scent && --d.scent.rounds <= 0) { // it gives up on this thief for a couple of rounds, so it cannot just re-find them
      this.log(`The dragon loses ${this.playerById(d.scent.pid)?.name}'s scent and loses interest for now`);
      d.ignore[d.scent.pid] = 2;
      d.scent = null;
    }
    if (this.phase === 'playing') this.dragonAim();
  }

  dragonStep({ sniff = false } = {}) {
    const d = this.dragonToken;
    delete d.leads[d.room]; // it has searched here
    const prey = this.activePlayers().filter((p) => p.room === d.room);
    const r0 = this.board.room(d.room);
    // someone walked into its room and it has no scent yet: it finds them (as if it had just arrived)
    const fresh = prey.filter((p) => !d.ignore[p.id]);
    if (fresh.length && !d.scent) { this.dragonFinds(fresh, r0); this.dragonAim(); return 'stayed'; }
    // it stays with a thief whose scent it still has, unless louder noise calls it away
    const want = this.dragonWant();
    const stay = prey.length && d.scent && prey.some((p) => p.id === d.scent.pid) && (!want || want.room === d.room);
    if (stay) {
      d.target = null;
      if (sniff) for (const p of prey) {
        this.log(`The dragon lurks with ${p.name}`);
        this.alert(p, 'The dragon is still on you!', `It is lurking in ${r0.name} with you and sniffs you out again: you make 1 Clank!. Its attacks hit you for double damage until you get away, and you get +${FLEE_BOOTS} Boot on your turn to flee. It loses your scent in ${plural(d.scent.rounds, 'round')} unless it finds you again.`);
        this.addClank(p, 1);
      }
      this.dragonAim();
      return 'stayed';
    }
    this.dragonAim();
    const next = d.next;
    if (!next || next === d.room) return;
    const why = d.why === 'scent' ? 'follows a scent' : d.why === 'noise' ? 'follows the noise' : 'prowls';
    d.prev = d.room;
    d.room = next;
    d.next = null;
    // the last few steps, so clients can walk the token room by room instead of jumping
    (d.moves ||= []).push({ seq: (d.moveSeq = (d.moveSeq || 0) + 1), from: d.prev, to: next });
    if (d.moves.length > 8) d.moves.shift();
    const r = this.board.room(next);
    this.log(`The dragon ${why}`); // never where it is or where it is going: the map shows what thieves may know
    this.dragonFinds(this.activePlayers().filter((p) => p.room === next && !d.ignore[p.id]), r);
    this.dragonAim();
  }

  dragonFinds(prey, r) {
    const d = this.dragonToken;
    for (const p of prey) {
      this.log(`The dragon sniffs out ${p.name}!`);
      if (d.trail && d.scent?.pid !== p.id) d.trail = []; // a playable dragon follows the new scent's tunnels
      d.scent = { pid: p.id, rounds: this.dragonSense.scent };
      this.addClank(p, 1);
      const bite = Math.min(DRAGON_BITE, p.supply);
      if (bite) { p.supply -= bite; this.dealDamage(p, bite, 'dragon bite'); }
      if (p.status !== 'in') continue; // the bite knocked them out
      this.alert(p, 'The dragon found you!', `It found you in ${r.name}${bite ? ` and bit you for ${bite} damage` : ''}, and you make 1 Clank!. While you share its room, its attacks hit you for double damage. Start your turn here and you get +${FLEE_BOOTS} Boot to flee. It has your scent for ${plural(this.dragonSense.scent, 'round')} and follows you even if you stay quiet, unless someone else makes more noise. Reach the surface to shake it off.`);
    }
  }

  // Dragon Presence card effects
  clearScent(p) {
    const d = this.dragonToken;
    if (!d) return;
    let cleared = false;
    if (d.scent?.pid === p.id) { d.scent = null; if (d.trail) d.trail = []; cleared = true; }
    for (const rid of Object.keys(d.leads)) if (this.dragonForget(rid, p.id)) cleared = true;
    this.log(cleared ? `${p.name} covers their tracks: the dragon loses the trail` : `${p.name} covers their tracks`);
    if (!this.playableDragon()) this.dragonAim();
  }

  // Cave-ins card effect: the player picks a tunnel from their room to bring down. Only tunnels that could
  // cave in anyway (plain Depths tunnels whose loss cuts nobody off) can be blasted.
  blastTunnel(p) {
    const cands = caveInCandidates(this.board).filter((i) => this.board.tunnels[i][0] === p.room || this.board.tunnels[i][1] === p.room);
    if (!cands.length) return this.log(`${p.name} finds no tunnel here that can be brought down`);
    // the map picks a tunnel by the room at its far end
    const other = (i) => { const [a, b] = this.board.tunnels[i]; return a === p.room ? b : a; };
    const fire = (i) => this.collapse(i, (a, b) => `${p.name} blasts the tunnel between ${this.board.room(a).name} and ${this.board.room(b).name}: it caves in!`);
    if (cands.length === 1) return fire(cands[0]);
    this.prompt(p, { title: 'Explosives: choose a tunnel from here to bring down', kind: 'blast',
      options: cands.map((i, k) => ({ label: `Tunnel to ${this.board.room(other(i)).name}`, value: k, room: other(i) })), fresh: () => this.blastTunnel(p) }, (v) => fire(cands[v] ?? cands[0]));
  }

  // Cave-ins card effect: bring down one tunnel anywhere on the map. The player picks a room, then a room
  // next to it; the tunnel between them caves in. Only tunnels a cave-in could take (the dungeon stays whole).
  collapseAnywhere(p) {
    const cands = () => caveInCandidates(this.board, { anywhere: true });
    const ends = (i) => this.board.tunnels[i].slice(0, 2);
    const name = (rid) => this.board.room(rid).name;
    const first = () => {
      const rooms = [...new Set(cands().flatMap(ends))].filter((rid) => this.board.room(rid) && !this.board.room(rid).start);
      if (!rooms.length) return this.log(`${p.name} finds no tunnel that can be brought down`);
      this.prompt(p, { title: 'Cave-in: pick a room at one end of the tunnel', kind: 'blastFrom',
        options: rooms.map((rid, k) => ({ label: name(rid), value: k, room: rid })), fresh: first }, (v) => second(rooms[v] ?? rooms[0]));
    };
    const second = (a) => {
      const here = cands().filter((i) => ends(i).includes(a));
      if (!here.length) return first(); // its tunnels can no longer come down: pick again
      const other = (i) => { const [x, y] = ends(i); return x === a ? y : x; };
      this.prompt(p, { title: `Cave-in: pick the room on the other side of the tunnel from ${name(a)}`, kind: 'blast',
        options: here.map((i, k) => ({ label: `Tunnel to ${name(other(i))}`, value: k, room: other(i) })), fresh: () => second(a) },
      (v) => this.collapse(here[v] ?? here[0], (x, y) => `${p.name} brings down the tunnel between ${name(x)} and ${name(y)}: it caves in!`));
    };
    first();
  }

  // Cave-ins card effect: reopen every collapsed tunnel touching the player's room
  clearRubble(p) {
    const here = this.collapsedTunnels().filter((i) => this.board.tunnels[i][0] === p.room || this.board.tunnels[i][1] === p.room);
    for (const i of here) this.reopen(i);
    const n = here.length;
    this.log(n ? `${p.name} clears the rubble: ${plural(n, 'collapsed tunnel')} ${n === 1 ? 'is' : 'are'} open again` : `${p.name} finds no rubble to clear here`);
  }

  // Cave-ins card effect: the oldest collapsed tunnel anywhere in the dungeon opens again
  reopenOldestRubble(p) {
    const [i] = this.collapsedTunnels();
    if (i === undefined) return this.log(`${p.name} finds no rubble to clear`);
    this.reopen(i, (a, b) => `${p.name} clears the way: the tunnel between ${this.board.room(a).name} and ${this.board.room(b).name} is open again`);
  }

  alert(p, title, text, kind = 'popup') {
    this.alerts.push({ seq: ++this.alertSeq, pid: p.id, title, text, kind });
    if (this.alerts.length > 12) this.alerts.shift();
  }

  knockOut(p) {
    if (p.status !== 'in') return;
    p.status = 'ko';
    p.koRescued = p.artifacts.length > 0 && !this.board.room(p.room).depths;
    this.log(`${p.name} is knocked out${p.koRescued ? ' and rescued by the townsfolk' : ' and lost in the dungeon'}!`);
    this.markOut(p);
  }

  escape(p) {
    p.status = 'escaped';
    if (this.masteryTokens > 0) { this.masteryTokens--; p.mastery = true; }
    this.log(`${p.name} escapes the dungeon${p.mastery ? ` with a Mastery token (+${MASTERY_POINTS})` : ''}!`);
    this.markOut(p);
  }

  markOut(p) {
    if (!this.countdown) {
      this.countdown = { pid: p.id, pos: 0 };
      p.onCountdown = true;
      this.log(`${p.name} starts the Countdown Track`);
    }
  }

  checkGameEnd() {
    if (this.phase !== 'playing') return;
    if (this.activePlayers().length === 0) this.endGame();
  }

  // called: the game was ended early by a vote. Thieves still inside then score as if they got out now.
  endGame({ called = false } = {}) {
    this.phase = 'ended';
    this.endedEarly = called;
    this.turn = null;
    this.pending = null;
    this.queue = [];
    this.endVote = null;
    const dp = this.dragonPlayer();
    this.results = this.players.filter((p) => p !== dp).map((p) => ({ pid: p.id, name: p.name, color: p.color, ...this.score(p, called && p.status === 'in') })).sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || (b.bestArtifact - a.bestArtifact));
    const thief = this.results[0]?.total != null ? `${this.results[0].name} is the Greatest Thief in the Realm!` : 'Nobody escaped.';
    if (dp) { // a playable dragon wins if the thieves average under DRAGON_WIN_AVG points, alongside the Greatest Thief
      const r = this.dragonResult(this.results);
      const row = { pid: dp.id, name: dp.name, color: dp.color, dragon: true, ...r, survived: null, total: null, breakdown: null };
      if (!r.won) this.results.push(row);
      else this.results.splice(this.results[0]?.total != null ? 1 : 0, 0, row);
      const sum = `the thieves averaged ${r.avg} points (${r.won ? 'under' : 'not under'} ${r.need})`;
      this.log(`Game over! ${r.won ? `The dragon (${dp.name}) wins: ${sum}.` : `The dragon (${dp.name}) loses: ${sum}.`} ${thief}`);
    } else this.log('Game over! ' + thief);
  }

  // ---------------- ending the game early: the host calls a vote ----------------
  // The voters are the people (not bots) connected when the vote is called; the host's call is a yes.
  // More than half saying yes ends the game at once; once that can no longer happen the vote fails.
  host() { return this.phase === 'lobby' ? this.players[0]?.id : (this.hostId ?? this.players[0]?.id); }
  callEndVote(pid) {
    if (this.phase !== 'playing') fail('The game is not under way');
    if (this.host() !== pid) fail('Only the host can call a vote to end the game');
    if (this.endVote) fail('A vote is already under way');
    const voters = this.players.filter((p) => !p.bot && (p.connected || p.id === pid)).map((p) => p.id);
    this.endVote = { by: pid, voters, yes: [pid], no: [] };
    this.log(`${this.playerById(pid).name} calls a vote to end the game now`);
    this.tallyEndVote();
  }
  castEndVote(pid, yes) {
    const v = this.endVote;
    if (!v) fail('There is no vote to end the game');
    if (!v.voters.includes(pid)) fail('You do not have a vote');
    v.yes = v.yes.filter((id) => id !== pid); v.no = v.no.filter((id) => id !== pid);
    (yes ? v.yes : v.no).push(pid);
    this.tallyEndVote();
  }
  cancelEndVote(pid) {
    if (!this.endVote) return;
    if (this.endVote.by !== pid) fail('Only the host can withdraw the vote');
    this.endVote = null;
    this.log('The vote to end the game is withdrawn');
  }
  tallyEndVote() {
    const v = this.endVote, need = Math.floor(v.voters.length / 2) + 1;
    if (v.yes.length >= need) {
      this.log(`The vote passes (${v.yes.length} of ${v.voters.length}): the game ends here, and thieves still inside score as if they got out now.`);
      this.endGame({ called: true });
    } else if (v.voters.length - v.no.length < need) {
      this.log(`The vote fails (${v.no.length} of ${v.voters.length} against): the heist goes on.`);
      this.endVote = null;
    }
  }

  score(p, assumeSurvived = false) {
    const survived = assumeSurvived || p.status === 'escaped' || (p.status === 'ko' && p.koRescued);
    const all = [...p.deck, ...p.hand, ...p.discard, ...p.playArea];
    const b = {
      artifacts: p.artifacts.reduce((s, v) => s + v, 0),
      secrets: p.secrets.reduce((s, x) => s + (SECRET_DEFS[x.id].points || 0), 0),
      gold: p.gold + p.secrets.reduce((s, x) => s + (SECRET_DEFS[x.id].gold || 0), 0),
      monkeyIdols: p.monkeyIdols * 5,
      items: p.items.masterKey * 5 + p.items.backpack * 5 + p.items.crowns.reduce((s, v) => s + v, 0),
      mastery: p.mastery ? MASTERY_POINTS : 0,
      cards: all.reduce((s, c) => s + (def(c).points || 0), 0),
    };
    b.bonus = all.reduce((s, c) => s + endScore(def(c), p, b), 0) + (p.deeds || 0);
    const total = survived ? Object.values(b).reduce((s, v) => s + v, 0) : null;
    return { survived, breakdown: b, total, bestArtifact: Math.max(0, ...p.artifacts) };
  }

  // ---------------- turns ----------------
  beginTurn() {
    if (this.phase !== 'playing') return;
    let guard = 0;
    while (guard++ < this.players.length + 1) {
      const p = this.currentPlayer();
      if (p.role === 'dragon') { if (!this.activePlayers().length) break; return this.beginDragonTurn(p); }
      if (p.onCountdown) { this.countdownStep(p); if (this.phase !== 'playing') return; this.nextTurnIdx(); continue; }
      if (p.status !== 'in') { this.nextTurnIdx(); continue; }
      this.turnNumber++;
      this.turn = { skill: 0, swords: 0, boots: 0, clankMade: 0, negativeClank: 0, teleports: 0, flags: {}, enteredCrystalCave: false, conditionals: [], gemDiscount: 0, goldBonus: 0, skillPerClank: 0, deferred: [] };
      this.log(`— ${p.name}'s turn —`);
      if (this.dragonToken?.room === p.room) { this.turn.boots += FLEE_BOOTS; this.turn.fleeBoots = FLEE_BOOTS; this.log(`${p.name} starts in the dragon's room and gets +${FLEE_BOOTS} Boot to flee`); }
      if (p.status === 'in' && this.board.room(p.room)?.flooded) { this.turn.noAir = true; this.log(`${p.name} is underwater: reach a dry room this turn or take 1 damage`, undefined, p.room); }
      this.see(p);
      return;
    }
    this.checkGameEnd();
  }

  countdownStep(p) {
    this.countdown.pos++;
    const pos = this.countdown.pos;
    this.log(`${p.name} advances on the Countdown Track (space ${pos + 1})`);
    if (pos >= 1 && pos <= 3) this.dragonAttack(pos, 'countdown');
    if (pos >= 4) {
      this.log('The dragon knocks out everyone still in the dungeon!');
      for (const o of this.activePlayers()) this.knockOut(o);
    }
    this.checkGameEnd();
  }

  finishTurn() {
    const p = this.currentPlayer();
    if (p.role === 'dragon') {
      this.finishDragonTurn(p);
      this.refillRow();
      this.nextTurnIdx();
      return this.beginTurn();
    }
    if (this.turn?.noAir && !this.turn.flags.waterBreathing && p.status === 'in') {
      this.log(`${p.name} never came up for air`);
      if (p.supply > 0) { p.supply--; this.dealDamage(p, 1, 'out of air'); }
    }
    if (this.turn?.deferred.length) this.log(`${p.name} lets ${this.turn.deferred.length} postponed choice${this.turn.deferred.length > 1 ? 's' : ''} lapse`);
    if (p.hand.length) this.log(`${p.name} discards ${p.hand.length} unplayed card${p.hand.length > 1 ? 's' : ''}`);
    p.discard.push(...p.playArea, ...p.hand);
    p.playArea = [];
    p.hand = [];
    this.turn = null;
    this.drawCards(p, 5, true);
    this.refillRow();
    this.nextTurnIdx();
    this.beginTurn();
  }

  fillRowSlot(i, { ignoreDragon = false } = {}) {
    const c = this.dungeonDeck.shift();
    if (!c) { this.dungeonRow[i] = null; this.dungeonExhausted(); return false; }
    this.dungeonRow[i] = c;
    const d = def(c);
    this.log(`${d.name} arrives in the Dungeon Row`);
    if (d.arrive) this.queueBack(this.currentPlayer(), d.arrive, c);
    return !!d.dragon && !ignoreDragon;
  }

  // FAQ: if the Dungeon Deck runs out, the game ends at once. Everyone still inside is knocked out
  // (and scores only if rescued, i.e. not in the Depths), as though their health meter had filled.
  dungeonExhausted() {
    if (this.phase !== 'playing') return;
    this.log('The Dungeon Deck has run out! The dungeon collapses and the game ends.');
    for (const o of this.activePlayers()) this.knockOut(o);
    this.endGame();
  }

  refillRow() {
    let dragon = false;
    for (let i = 0; i < 6; i++) if (!this.dungeonRow[i]) dragon = this.fillRowSlot(i) || dragon;
    if (dragon) this.queue.push({ pid: this.currentPlayer().id, e: { dragonAttack: true } });
  }

  // ---------------- tokens ----------------
  takeSecret(p, secret) {
    const d = SECRET_DEFS[secret.id];
    this.log(`${p.name} finds a ${secret.major ? 'Major' : 'Minor'} Secret: ${d.name}`, undefined, p.room);
    if (d.onPickup === 'rage') this.advanceRage();
    if (d.use === 'immediate') this.queueFront(p, d.effects, null);
    else p.secrets.push({ uid: uid('s'), id: d.id, major: !!secret.major });
  }

  takeRoomSecret(p, rid) {
    const rs = this.rooms[rid];
    if (rs.majorSecret) { const s = rs.majorSecret; rs.majorSecret = null; this.takeSecret(p, s); return true; }
    if (rs.minorSecrets.length) { const i = Math.floor(rand() * rs.minorSecrets.length); const [s] = rs.minorSecrets.splice(i, 1); this.takeSecret(p, s); return true; }
    return false;
  }

  enterRoom(p, rid, how = 'moves to') {
    const t = this.turn;
    this.see(p); // Darkness: remember the rooms around the old room as they are when you leave them
    const from = p.room;
    p.room = rid;
    const r = this.board.room(rid);
    this.log(`${p.name} ${how} ${r.name}`, undefined, rid);
    if (this.dragonToken?.trail) this.dragonTrail(p, from, rid); // a playable dragon on their scent sees the tunnel
    if (r.start) return this.escape(p);
    if (t?.noAir && !r.flooded) { t.noAir = false; this.log(`${p.name} comes up for air`, undefined, rid); }
    if (r.crystal && !t.flags.ignoreCrystalCaves) { t.enteredCrystalCave = true; this.log(`${p.name} is exhausted by the Crystal Cave`, undefined, rid); }
    if (r.fountain) this.heal(p, 1, rid);
    const rs = this.rooms[rid];
    if (r.monkeyShrine && rs.monkeyIdols > 0) { rs.monkeyIdols--; p.monkeyIdols++; this.log(`${p.name} takes a Monkey Idol`, undefined, rid); }
    else this.takeRoomSecret(p, rid);
    this.see(p);
  }

  // Sunken Treasures: swimming from one flooded room to another costs 1 extra boot.
  // Mine carts: a ride always costs 1 boot, whatever the rooms or the track.
  moveCost(from, tn) {
    if (tn.cart) return 1;
    const base = tn.boots || 1;
    return this.board.room(from)?.flooded && this.board.room(tn.to)?.flooded ? base + 1 : base;
  }

  // ---------------- legal move computation (for the UI) ----------------
  // Would using a held token with this effect do anything now? (the Use button and the bots go by it)
  secretHelps(p, eff, moves) {
    const t = this.turn;
    const here = (i) => this.board.tunnels[i][0] === p.room || this.board.tunnels[i][1] === p.room;
    if (eff.heal) return p.damage > 0;
    if (eff.boots) return moves.some((m) => !m.ok && m.reason && m.reason.startsWith('Need') && m.cost <= t.boots + eff.boots);
    if (eff.swords) return this.dungeonRow.some((c) => c && def(c).kind === 'monster' && def(c).swords <= t.swords + eff.swords) || t.swords + eff.swords >= 2;
    if (eff.teleport) return p.status === 'in';
    if (eff.clank < 0) return (this.clankArea[p.id] || 0) > 0;
    if (eff.clearRubble) return this.collapsedTunnels().some(here);
    if (eff.collapseAnywhere) return caveInCandidates(this.board, { anywhere: true }).length > 0;
    if (eff.light) return !!this.visibleRooms(p);
    if (eff.clearScent) { const d = this.dragonToken; return !!d && (d.scent?.pid === p.id || Object.values(d.leads).some((l) => l.pid === p.id || l.by?.[p.id])); }
    if (eff.flag === 'waterBreathing') return !!t.noAir && !t.flags.waterBreathing;
    if (eff.flag === 'quietCarts') return !t.flags.quietCarts && moves.some((m) => m.cart);
    if (eff.flag) return !t.flags[eff.flag];
    return true;
  }

  legalFor(p) {
    const t = this.turn;
    if (!t || this.currentPlayer() !== p || this.pending) return null;
    if (t.dragon) return this.dragonLegal(p);
    const moves = [];
    const exhausted = t.enteredCrystalCave && !t.flags.ignoreCrystalCaves;
    const inDungeon = p.status === 'in';
    const tunnels = inDungeon ? this.board.tunnelsFrom(p.room) : [];
    // Cave-ins (Mole Gloves): this turn you may dig through rubble, for 1 extra Boot, clearing the tunnel
    if (inDungeon && t.flags.digThrough) this.board.tunnels.forEach(([a, b, o = {}], i) => {
      if (!o.collapsed) return;
      if (a === p.room || (b === p.room && !o.oneWay)) tunnels.push({ to: a === p.room ? b : a, ...o, dig: i });
    });
    for (const tn of tunnels) {
      const cost = this.moveCost(p.room, tn) + (tn.dig !== undefined ? 1 : 0);
      const monsters = t.flags.ignoreMonsterTunnels || tn.cart ? 0 : (tn.monsters || 0);
      const swordsUsed = Math.min(t.swords, monsters);
      const dmg = monsters - swordsUsed;
      let reason = null;
      if (tn.to === 'start' && p.artifacts.length === 0) reason = 'Need an Artifact to leave';
      else if (exhausted) reason = 'Exhausted (Crystal Cave)';
      else if (t.boots < cost) reason = `Need ${cost} boots`;
      else if (tn.locked && !p.items.masterKey) reason = 'Locked (Master Key needed)';
      else if (dmg > 0 && (p.supply < dmg || p.damage + dmg >= HEALTH_MAX)) reason = 'Too dangerous';
      moves.push({ to: tn.to, cost, monsters, swordsUsed, damage: dmg, locked: !!tn.locked, shortcut: !!tn.shortcut, ...(tn.passage ? { passage: true } : {}), ...(tn.dig !== undefined ? { dig: tn.dig } : {}), ...(!tn.cart && this.board.room(p.room)?.flooded && this.board.room(tn.to)?.flooded ? { swim: true } : {}), ...(tn.cart ? { cart: true, clank: t.flags.quietCarts ? 0 : CART_CLANK } : {}), ok: !reason, reason, via: 'move' });
    }
    const teleports = t.teleports > 0 && inDungeon ? this.board.connectedRooms(p.room, { rubble: true }).filter((r) => r !== 'start' || p.artifacts.length > 0) : [];
    const rs = this.rooms[p.room];
    const capacity = 1 + p.items.backpack;
    const canTakeArtifact = !!(inDungeon && rs && rs.artifact && p.artifacts.length < capacity);
    const inMarket = inDungeon && !!this.board.room(p.room).market;
    const canBuy = inMarket && p.gold >= MARKET_PRICE ? Object.entries({ masterKey: this.market.masterKey, backpack: this.market.backpack, crown: this.market.crowns.length }).filter(([, n]) => n > 0).map(([k]) => k) : [];
    const acquirable = this.dungeonRow.map((c, i) => c && def(c).kind !== 'monster' && this.cardCost(def(c)) <= t.skill && this.inPlace(p, def(c)) ? i : null).filter((x) => x !== null);
    const fightable = this.dungeonRow.map((c, i) => c && def(c).kind === 'monster' && def(c).swords <= t.swords && this.inPlace(p, def(c)) ? i : null).filter((x) => x !== null);
    const reserveBuy = Object.keys(this.reserve).filter((id) => this.reserve[id] > 0 && CARD_DEFS[id].cost <= t.skill);
    const usefulSecrets = p.secrets.filter((sx) => {
      const d = SECRET_DEFS[sx.id];
      if (d.use !== 'held') return false;
      return d.effects.some((eff) => this.secretHelps(p, eff, moves));
    }).map((sx) => sx.uid);
    const hasAction = moves.some((m) => m.ok) || teleports.length > 0 || canTakeArtifact || canBuy.length > 0 || acquirable.length > 0 || fightable.length > 0 || reserveBuy.length > 0 || t.swords >= 2 || usefulSecrets.length > 0 || t.deferred.length > 0;
    return { moves, teleports, canTakeArtifact, canBuy, acquirable, fightable, reserveBuy, canFightGoblin: t.swords >= 2, canEndTurn: p.hand.length === 0, mustPlayCards: p.hand.length > 0, usefulSecrets, hasAction, deferred: t.deferred.map((d, i) => ({ i, title: d.title })) };
  }

  // A card leaves the row or reserve for player p: devices are used at once, anything else goes to their discard pile.
  gainCard(p, card) {
    const d = def(card);
    if (d.kind === 'device') { this.dungeonDiscard.push(card); this.log(`${p.name} uses ${d.name}`); this.queueBack(p, d.use, card); }
    else {
      p.discard.push(card);
      if (p.tally) { p.tally.acquired++; p.tally.cards[d.id] = (p.tally.cards[d.id] || 0) + 1; }
      this.log(`${p.name} acquires ${d.name}`); this.queueBack(p, d.acquire, card);
    }
  }

  moveRage(n) {
    const before = this.rage;
    this.rage = Math.max(0, Math.min(this.rage + n, this.rageTrack.length - 1));
    if (this.rage !== before) this.log(`The dragon marker moves ${n > 0 ? 'up' : 'down'} (now draws ${this.rageValue()} cubes)`);
  }

  // Cards marked `where` can only be acquired / fought while you stand in such a room.
  inPlace(p, d) {
    if (!d.where) return true;
    const r = this.board.room(p.room);
    return d.where === 'depths' ? !!r.depths : d.where === 'crystal' ? !!r.crystal : true;
  }

  cardCost(d) {
    const t = this.turn;
    const disc = (d.tags || []).includes('gem') && t ? t.gemDiscount : 0;
    return Math.max(0, (d.cost || 0) - disc);
  }

  // ---------------- actions ----------------
  act(pid, a) {
    if (this.phase !== 'playing') fail('Game is not in progress');
    const p = this.playerById(pid);
    if (!p) fail('Unknown player');
    if (a.type === 'resolve') return this.resolvePending(p, a.value);
    if (a.type === 'defer') {
      if (!this.pending || this.pending.pid !== p.id) fail('Nothing to postpone');
      if (!this.turn || this.currentPlayer() !== p) fail('Not your turn');
      this.turn.deferred.push(this.pending);
      this.pending = null;
      this.log(`${p.name} postpones a choice`);
      return this.process();
    }
    if (this.pending) fail('Waiting for a decision');
    if (this.currentPlayer() !== p || !this.turn) fail('Not your turn');
    if (this.turn.dragon) return this.dragonAct(p, a);
    const t = this.turn;
    switch (a.type) {
      case 'play': {
        const i = p.hand.findIndex((c) => c.uid === a.uid);
        if (i < 0) fail('Card not in hand');
        this.playCard(p, i);
        break;
      }
      case 'playAll': {
        // cards that ask for a decision go last, so gold/skill from the others is already counted
        const asks = (c) => JSON.stringify(def(c).play || [], (k, v) => (typeof v === 'function' ? 'fn' : v)).match(/"(choose|discardThen|trash|replaceRow)"/) ? 1 : 0;
        p.hand.sort((x, y) => asks(x) - asks(y));
        while (p.hand.length && !this.pending) this.playCard(p, 0);
        break;
      }
      case 'acquire': {
        if (a.slot === undefined) fail('No card');
        let card, d;
        if (typeof a.slot === 'number') { card = this.dungeonRow[a.slot]; if (!card) fail('Empty slot'); d = def(card); }
        else { d = CARD_DEFS[a.slot]; if (!d || !d.reserve || d.kind === 'monster') fail('Not in reserve'); if (!(this.reserve[a.slot] > 0)) fail('Reserve exhausted'); }
        if (d.kind === 'monster') fail('Monsters must be fought');
        if (!this.inPlace(p, d)) fail(`${d.name} can only be acquired in ${PLACE[d.where]}`);
        const cost = this.cardCost(d);
        if (t.skill < cost) fail(`Need ${cost} skill`);
        t.skill -= cost;
        if (typeof a.slot === 'number') this.dungeonRow[a.slot] = null; else { this.reserve[a.slot]--; card = makeCard(d.id); }
        this.gainCard(p, card);
        break;
      }
      case 'fight': {
        let card, d;
        if (a.slot === 'goblin') d = CARD_DEFS.goblin;
        else { card = this.dungeonRow[a.slot]; if (!card) fail('Empty slot'); d = def(card); }
        if (d.kind !== 'monster') fail('Not a monster');
        if (!this.inPlace(p, d)) fail(`${d.name} can only be fought in ${PLACE[d.where]}`);
        if (t.swords < d.swords) fail(`Need ${d.swords} swords`);
        t.swords -= d.swords;
        if (card) { this.dungeonRow[a.slot] = null; this.dungeonDiscard.push(card); }
        if (p.tally) p.tally.monsters++;
        this.log(`${p.name} defeats ${d.name}`);
        this.queueBack(p, d.defeat, card);
        break;
      }
      case 'move': {
        const m = (this.legalFor(p) || { moves: [] }).moves.find((x) => x.to === a.to);
        if (!m) fail('No tunnel there');
        if (!m.ok) fail(m.reason);
        let swordsUsed = m.swordsUsed;
        if (a.swords !== undefined) swordsUsed = Math.max(0, Math.min(m.monsters, Math.min(t.swords, a.swords)));
        const dmg = m.monsters - swordsUsed;
        if (dmg > 0 && (p.supply < dmg || p.damage + dmg >= HEALTH_MAX)) fail('Cannot take that much damage');
        t.boots -= m.cost;
        t.swords -= swordsUsed;
        if (dmg > 0) { p.supply -= dmg; this.dealDamage(p, dmg, 'monster tunnel'); }
        if (m.dig !== undefined) this.reopen(m.dig, (x, y) => `${p.name} digs through the rubble between ${this.board.room(x).name} and ${this.board.room(y).name}`);
        if (m.cart) { // the rattle is heard where the cart arrives (Dragon Presence listens in the Depths)
          this.enterRoom(p, a.to, 'rides a mine cart to');
          if (!t.flags.quietCarts) this.addClank(p, CART_CLANK);
          break;
        }
        this.enterRoom(p, a.to);
        break;
      }
      case 'teleport': {
        if (t.teleports <= 0) fail('No teleport available');
        if (!this.board.connectedRooms(p.room, { rubble: true }).includes(a.to)) fail('Not connected');
        if (a.to === 'start' && p.artifacts.length === 0) fail('Need an Artifact to leave');
        t.teleports--;
        this.log(`${p.name} teleports`);
        this.enterRoom(p, a.to);
        break;
      }
      case 'takeArtifact': {
        const rs = this.rooms[p.room];
        if (!rs.artifact) fail('No artifact here');
        if (p.artifacts.length >= 1 + p.items.backpack) fail('You cannot carry another Artifact');
        p.artifacts.push(rs.artifact);
        this.log(`${p.name} takes the ${rs.artifact}-point Artifact!`, undefined, p.room);
        if (this.dragonToken?.heard && !this.dragonSeesThievesIn(p.room)) this.log(`A thief takes the ${rs.artifact}-point Artifact somewhere in the dark`, [this.dragonPlayer().id]);
        rs.artifact = null;
        this.advanceRage();
        break;
      }
      case 'buy': {
        if (!this.board.room(p.room).market) fail('Not in a Market room');
        if (p.gold < MARKET_PRICE) fail(`Need ${MARKET_PRICE} gold`);
        if (a.item === 'masterKey' && this.market.masterKey > 0) { this.market.masterKey--; p.items.masterKey++; }
        else if (a.item === 'backpack' && this.market.backpack > 0) { this.market.backpack--; p.items.backpack++; }
        else if (a.item === 'crown' && this.market.crowns.length) { p.items.crowns.push(this.market.crowns.shift()); }
        else fail('Item not available');
        p.gold -= MARKET_PRICE;
        this.log(`${p.name} buys a ${a.item === 'masterKey' ? 'Master Key' : a.item === 'backpack' ? 'Backpack' : 'Crown'}`, undefined, p.room);
        break;
      }
      case 'useSecret': {
        const i = p.secrets.findIndex((s) => s.uid === a.uid);
        if (i < 0) fail('No such secret');
        const d = SECRET_DEFS[p.secrets[i].id];
        if (d.use !== 'held') fail('That token cannot be used');
        p.secrets.splice(i, 1);
        this.log(`${p.name} uses ${d.name}`);
        this.queueBack(p, d.effects, null);
        break;
      }
      case 'endTurn': {
        if (p.hand.length) fail('Play all the cards in your hand first');
        this.finishTurn();
        break;
      }
      case 'defer': {
        fail('Nothing to postpone');
      }
      case 'resume': {
        const d = t.deferred[a.index];
        if (!d) fail('No postponed choice there');
        t.deferred.splice(a.index, 1);
        if (d.fresh) d.fresh();
        else this.pending = d;
        break;
      }
      default: fail(`Unknown action ${a.type}`);
    }
    this.process();
  }

  playCard(p, i) {
    const [c] = p.hand.splice(i, 1);
    p.playArea.push(c);
    const d = def(c);
    this.log(`${p.name} plays ${d.name}`);
    this.queueBack(p, d.play, c);
    this.process();
  }

  resolvePending(p, value) {
    if (!this.pending) fail('Nothing to decide');
    if (this.pending.pid !== p.id) fail('Not your decision');
    const opt = this.pending.options.find((o) => o.value === value);
    if (!opt) fail('Invalid choice');
    const { resolve } = this.pending;
    this.pending = null;
    resolve(value);
    this.process();
  }

  // ---------------- Darkness (map modifier) ----------------
  // A thief in the dungeon sees every surface room, their own room and the rooms next to it, and remembers
  // each Depths room as it was when they last saw it. Thieves who are out, and everyone once the game is
  // over, see everything. Only what players are told changes (stateFor, and the bots' knowledge): the
  // rules do not, and adjacent rooms are always visible, so every move is fully informed.
  // The rooms p can see right now, or null when p sees everything.
  visibleRooms(p) {
    if (p?.role === 'dragon' && this.phase === 'playing') return this.dragonVisible();
    if (!this.options.modifiers?.darkness || this.phase !== 'playing' || (p && p.status !== 'in')) return null;
    const vis = new Set(this.board.rooms.filter((r) => !r.depths).map((r) => r.id));
    if (p) { vis.add(p.room); for (const id of this.board.connectedRooms(p.room)) vis.add(id); }
    return vis;
  }

  // Remember the Depths rooms p can see now, as they are now (a copy: later changes are not seen).
  see(p) {
    const vis = p && this.visibleRooms(p);
    if (vis) this.remember(p, vis);
  }
  // all: surface rooms too (a playable dragon remembers the surface as it was at the start: it never sees it)
  remember(p, ids, all = false) {
    const mem = (this.memory ||= {})[p.id] ||= {};
    for (const id of ids) { const r = this.board.room(id); if (r?.depths || (all && r)) mem[id] = { room: { ...r }, rs: structuredClone(this.rooms[id]) }; }
  }

  // Darkness card effect: pick a room next to you and see the rooms around it, as if you stood there
  // (remembered as they are now). Without darkness there is nothing to light up.
  light(p) {
    if (!this.visibleRooms(p)) return;
    const near = [...this.board.connectedRooms(p.room)].map((id) => this.board.room(id)).filter(Boolean);
    const shine = (r) => {
      this.remember(p, [r.id, ...this.board.connectedRooms(r.id)]);
      this.log(`${p.name} holds up a light and sees further into the dark`);
    };
    if (near.length <= 1) return near[0] && shine(near[0]);
    this.prompt(p, { title: 'Light: choose a room next to you to see the rooms around it', kind: 'light', options: near.map((r, i) => ({ label: r.name, value: i, room: r.id })), fresh: () => this.light(p) }, (v) => shine(near[v] || near[0]));
  }

  // Darkness card effect: learn where one unexplored Depths room of a kind is, and what it holds now.
  // Returns whether a room was revealed (false when there is none left to find, or no Darkness).
  reveal(p, kind) {
    const K = REVEAL_KINDS[kind];
    const vis = this.visibleRooms(p);
    if (!K || !vis) return false;
    const dark = this.board.rooms.filter((r) => r.depths && K.is(r, this.rooms[r.id]) && !this.explored(p, r.id, vis));
    if (!dark.length) { this.log(`${p.name} finds no unexplored ${K.none} left in the Depths`); return false; }
    this.remember(p, [dark[Math.floor(rand() * dark.length)].id]);
    this.log(`${p.name} learns where ${K.what} lies`);
    return true;
  }

  // What p knows of a room's tokens: live when visible, the snapshot when remembered, null if never seen.
  knownRoomState(p, rid, vis = this.visibleRooms(p)) {
    if (!vis || vis.has(rid)) return this.rooms[rid];
    return this.memory?.[p.id]?.[rid]?.rs ?? null;
  }

  // Has p ever seen this room (or can see it now)?
  explored(p, rid, vis = this.visibleRooms(p)) { return !vis || vis.has(rid) || !!this.memory?.[p.id]?.[rid]; }

  // Hide from `out` (a state built by stateFor) what `me` cannot see. Builds new objects, never
  // touching the shared board or room state.
  darkView(out, me) {
    const vis = this.visibleRooms(me);
    if (!vis) return out;
    this.see(me);
    const mem = (me && this.memory?.[me.id]) || {};
    const known = (id) => vis.has(id) || !!mem[id];
    const rooms = {};
    const boardRooms = out.board.rooms.map((r) => {
      if (vis.has(r.id)) { rooms[r.id] = this.rooms[r.id]; return r; }
      if (mem[r.id]) { rooms[r.id] = mem[r.id].rs; return { ...mem[r.id].room, remembered: true }; }
      return { id: r.id, x: r.x, y: r.y, depths: true, name: 'Unexplored', unknown: true };
    });
    // hazards (and anything else) on a tunnel between unseen rooms stay hidden. Rubble is seen like a room:
    // a tunnel out of sight shows as collapsed or open as it was when last seen (open if never seen).
    const tm = me ? ((this.tunnelMemory ||= {})[me.id] ||= {}) : {};
    const tunnels = out.board.tunnels.map((t) => {
      const k = `${t.from}|${t.to}`;
      if (vis.has(t.from) || vis.has(t.to)) { tm[k] = !!t.collapsed; return t; }
      const { collapsed, ...rest } = t;
      const was = tm[k] ? { collapsed: true } : {};
      return known(t.from) || known(t.to) ? { ...rest, ...was } : { from: t.from, to: t.to, unknown: true, ...was };
    });
    let dragonToken = out.dragonToken;
    if (dragonToken) {
      const d = this.dragonToken, seen = vis.has(d.room) || me?.role === 'dragon';
      // its next room and route stay only when foreseen by a card (stateFor already limits that to the thief who played it)
      // its steps show only between rooms this thief can see (a step into the dark just ends the walk)
      const moves = (dragonToken.moves || []).map((m) => ({ seq: m.seq, from: vis.has(m.from) ? m.from : null, to: vis.has(m.to) ? m.to : null }));
      dragonToken = { ...dragonToken, moves, room: seen ? d.room : null, hidden: !seen || undefined, target: d.target && vis.has(d.target) ? d.target : null, ...(d.target && vis.has(d.target) ? {} : { targetBy: null, why: null }) };
    }
    const dark = { ...out, board: { ...out.board, rooms: boardRooms, tunnels }, rooms, dragonToken };
    return me?.role === 'dragon' && this.phase === 'playing' ? this.dragonView(dark, me) : dark;
  }

  // a dragon attack as one player is told it: a cave-in out of their sight goes unmentioned
  attackFor(a, pid, all = false) {
    if (!a.collapsed) return a;
    const { who, ...c } = a.collapsed;
    if (who && !who.includes(pid) && this.phase !== 'ended' && !all) { const { collapsed, ...rest } = a; return rest; }
    return { ...a, collapsed: c };
  }

  // ---------------- public state ----------------
  static staticData() {
    return { cards: allPublicDefs(), backgrounds: BACKGROUNDS, secrets: publicSecretDefs(), rules: publicRules(), marketPrice: MARKET_PRICE, healthMax: HEALTH_MAX };
  }

  // spectator: someone watching who is not playing. They see everything a thief would see and more:
  // the whole map under Darkness, every log line, and the dragon's path.
  stateFor(pid, { spectator = false } = {}) {
    const me = spectator ? null : this.playerById(pid);
    const cardView = (c) => ({ uid: c.uid, id: c.id });
    const cur = this.phase === 'playing' ? this.currentPlayer() : null;
    const players = this.players.map((p) => ({
      id: p.id, name: p.name, color: p.color, bot: !!p.bot, profileId: p.profileId || undefined, botStyle: p.bot ? STYLES[p.bot.style]?.label : undefined, botAbout: p.bot ? STYLES[p.bot.style]?.about : undefined, connected: p.connected, status: p.status, koRescued: p.koRescued, onCountdown: p.onCountdown,
      room: p.room, damage: p.damage, supply: p.supply, gold: p.gold, artifacts: p.artifacts, secrets: p.secrets.map((s) => ({ uid: s.uid, id: s.id })),
      items: p.items, monkeyIdols: p.monkeyIdols, mastery: p.mastery, clankArea: this.clankArea?.[p.id] ?? 0, inBag: this.bag?.[p.id] ?? 0,
      deckCount: p.deck.length, handCount: p.hand.length, shuffles: p.shuffles || 0, discard: p.discard.map(cardView), playArea: p.playArea.map(cardView), trashedCount: p.trashed.length,
      // deck contents are public knowledge but the order is secret: sent alphabetically
      deck: [...p.deck].map(cardView).sort((x, y) => def(x).name.localeCompare(def(y).name)), trashed: p.trashed.map(cardView),
      // your own hand, plus the hand of whoever is taking their turn (spectating)
      // (a playable dragon's hand is its secret: only spectators watch it)
      hand: p.id === pid || (p === cur && (p.role !== 'dragon' || spectator)) ? p.hand.map(cardView) : undefined,
      ...(p.role === 'dragon' ? { role: 'dragon' } : {}),
      score: this.phase === 'playing' && p.role !== 'dragon' ? this.score(p, true).total : undefined,
      scoreBreakdown: this.phase === 'playing' && p.role !== 'dragon' ? this.score(p, true).breakdown : undefined,
      allCards: this.phase === 'ended' ? [...p.deck, ...p.hand, ...p.discard, ...p.playArea].map(cardView) : undefined,
    }));
    const logs = this.logs.filter((l) => spectator || !l.who || l.who.includes(pid) || this.phase === 'ended').slice(-80).map(({ who, ...l }) => l);
    const base = { code: this.code, phase: this.phase, version: this.version, me: pid, players, logs, options: this.options, ...(spectator ? { spectator: true } : {}) };
    if (this.phase === 'lobby') return base;
    const out = {
      ...base,
      board: this.board.toJSON(),
      dungeonRow: this.dungeonRow.map((c) => (c ? cardView(c) : null)),
      dungeonDeckCount: this.dungeonDeck.length,
      // what is left in the dungeon deck, as counts only: the order stays secret
      dungeonLeft: this.dungeonDeck.reduce((m, c) => { m[c.id] = (m[c.id] || 0) + 1; return m; }, {}),
      dungeonStart: this.deckCounts,
      dungeonDiscardTop: this.dungeonDiscard.length ? cardView(this.dungeonDiscard[this.dungeonDiscard.length - 1]) : null,
      reserve: this.reserve,
      rage: this.rage, rageTrack: this.rageTrack, rageValue: this.rageValue(), danger: this.dangerCount(),
      bag: { black: this.bag.black, total: Object.values(this.bag).reduce((s, v) => s + v, 0) }, setAside: this.setAside.black,
      rooms: this.rooms, market: this.market, masteryTokens: this.masteryTokens, countdown: this.countdown,
      currentPlayer: this.currentPlayer()?.id, turn: this.turn, turnNumber: this.turnNumber,
      pending: this.pending ? { pid: this.pending.pid, title: this.pending.title, options: this.pending.options, kind: this.pending.kind, spectating: this.pending.pid !== pid } : null,
      legal: me ? this.legalFor(me) : null,
      results: this.results || null,
      endVote: this.endVote || null, host: this.host(),
      lastAttack: this.lastAttack ? this.attackFor(this.lastAttack, pid, spectator) : null,
      attacks: this.attacks.map((a) => this.attackFor(a, pid, spectator)), attackSeq: this.attackSeq,
      alerts: this.alerts.filter((a) => a.pid === pid), alertSeq: this.alertSeq,
      dragonToken: this.dragonToken ? { room: this.dragonToken.room, target: this.dragonToken.target, targetBy: this.dragonToken.target ? this.dragonToken.targetBy : null, why: this.dragonToken.target ? this.dragonToken.why : null, scent: this.dragonToken.scent, awareness: this.dragonSense.label, moves: this.dragonToken.moves || [],
        // foreseen route (its next room, then the rest of the way to its target): only for the thief who played a
        // card that reveals it, during their turn (spectators always see it)
        ...(spectator || (me && me === this.currentPlayer() && this.turn?.flags.foreseeDragon) ? { next: this.dragonToken.next, path: this.dragonPath() } : {}) } : null,
      customCards: Object.fromEntries(this.customCards.map((id) => [id, publicDef(CARD_DEFS[id])])),
    };
    return spectator ? out : this.darkView(out, me);
  }
}

export { GameError };

Object.assign(Game.prototype, dragonPlayerMethods);
