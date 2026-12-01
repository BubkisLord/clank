// Dragon Presence: Playable dragon. One player is the dragon instead of a thief (an extra seat).
// The dragon takes its turn after every thief, once a round. At the start of its turn it picks one of five
// cards from the draft pool for its dragon deck (cards/dragon-deck.js), then it may play one card from its
// hand of three and move the dragon token through the Depths, a room per Move.
//
// What the dragon knows: the whole map as it was at the start, kept up to date only for the rooms it can
// see (its own room and the rooms next to it). It never sees the surface, so it cannot watch where thieves
// come down into the Depths. It sees thieves only in its own room, or further off while a card lets it sense them. It is told where Clank! is
// made in the Depths (not by whom), and while it has a thief's scent it sees each tunnel that thief takes.
// Darkness is always on, so the thieves only see the dragon when it is near them.
//
// Fury: once no thief is left in the Depths (they are on the surface, heading out, or gone), the dragon
// cannot reach anyone. Instead of playing a card it may then breathe fire up into a surface room it picks
// (blind: it cannot see the surface) and burn every thief there for FURY_DAMAGE. It is told if it hit anyone.
//
// The dragon wins if the thieves' average score is below DRAGON_WIN_AVG (a thief lost in the Depths scores 0).
// It wins alongside the Greatest Thief, if there is one: the two are not rivals.
// These are mixed into Game (see engine.js); `this` is the game.
import { def, makeCard, publicDef } from './cards/index.js';
import { STARTER, DRAFT } from './cards/dragon-deck.js';
import { shuffle, rand } from './util.js';

export const FURY_DAMAGE = 2;
export const DRAGON_WIN_AVG = 30;
export const DRAGON_HAND = 3, DRAFT_OFFER = 5, LUNGE_MAX = 2, TRAIL_MAX = 6;
// the dragon's own sense of things, in place of an awareness level's (see AWARENESS in engine.js)
export const PLAYABLE_SENSE = { label: 'Playable dragon', moves: 1, wakeMoves: 2, range: Infinity, fade: 0.6, scent: 3, scentPull: 3, playable: true };

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const dragonPlayerMethods = {
  playableDragon() { return !!(this.options.dragonPresence && this.options.dragonAwareness === 'playable'); },
  dragonPlayer() { return this.players.find((p) => p.role === 'dragon') || null; },
  isDragon(p) { return p?.role === 'dragon'; },

  // At the start of the game: seat the dragon and deal its deck. dragonSeat is a player's id (the host's pick),
  // 'random' (anyone, bots too) or 'randomHuman' (a random person, never a bot).
  setupDragonPlayer() {
    const humans = this.players.filter((p) => !p.bot);
    const pool = this.options.dragonSeat === 'randomHuman' && humans.length ? humans : this.players;
    const pick = this.players.find((p) => p.id === this.options.dragonSeat) || pool[Math.floor(rand() * pool.length)];
    pick.role = 'dragon';
    pick.status = 'dragon';
    pick.room = null;
    // its seat is the last one: it moves once every thief has had their turn
    this.players.splice(this.players.indexOf(pick), 1);
    this.players.push(pick);
    pick.deck = shuffle(STARTER.flatMap((d) => Array.from({ length: d.qty }, () => makeCard(d.id))));
    this.dragonPool = shuffle(DRAFT.flatMap((d) => Array.from({ length: d.qty }, () => makeCard(d.id))));
    Object.assign(this.dragonToken, { heard: {}, trail: [], lunges: 0, trailSeq: 0 });
    this.log(`${pick.name} plays the dragon! It moves after every thief, plays a card from its dragon deck each turn, and hunts by sound and scent. Darkness is on: thieves only see the dragon when it is close.`);
    return pick;
  },

  // Once the map is stocked: the dragon knows what every room held at the start (surface included, never updated).
  dragonStartMemory(p) {
    this.remember(p, this.board.rooms.map((r) => r.id), true);
    this.drawCards(p, DRAGON_HAND, true);
  },

  // The rooms the dragon sees: its own room and the Depths rooms next to it (never the surface).
  dragonVisible() {
    const d = this.dragonToken;
    const vis = new Set();
    if (d?.room) { vis.add(d.room); for (const id of this.board.connectedRooms(d.room)) if (this.board.room(id)?.depths) vis.add(id); }
    return vis;
  },

  // Does the dragon see the thieves in this room? Its own room; further into the Depths while sensing. Never the surface.
  dragonSeesThievesIn(rid) {
    const d = this.dragonToken, r = this.board.room(rid);
    if (!d || !r || !r.depths) return false;
    if (rid === d.room) return true;
    const sense = this.turn?.dragon ? this.turn.sense : 0;
    if (!sense) return false;
    const far = this.dragonDistances(d.room)[rid];
    return far != null && far <= sense;
  },

  // Clank! made in the Depths: the dragon is told where (adds up until its turn ends).
  dragonHearsPlayable(p, n) {
    const d = this.dragonToken;
    if (!this.board.room(p.room)?.depths) return;
    d.heard[p.room] = (d.heard[p.room] || 0) + n;
  },

  // A thief moved: if the dragon has their scent it sees the tunnel they took. Out of the Depths, it loses them.
  dragonTrail(p, from, to) {
    const d = this.dragonToken;
    if (!d?.scent || d.scent.pid !== p.id) return;
    if (!this.board.room(to)?.depths) { this.dragonLosesScent(`${p.name} reached the surface`); return; }
    d.trail.push({ seq: ++d.trailSeq, from, to });
    if (d.trail.length > TRAIL_MAX) d.trail.shift();
  },

  dragonLosesScent(why) {
    const d = this.dragonToken, q = this.playerById(d.scent?.pid);
    if (!d.scent) return;
    d.scent = null;
    d.trail = [];
    const dp = this.dragonPlayer();
    this.log(`The dragon loses ${q ? `${q.name}'s` : 'the'} scent${why ? ` (${why})` : ''}`);
    if (dp && why) this.alert(dp, 'Scent lost', `You lost ${q ? `${q.name}'s` : 'the'} scent: ${why}.`, 'heard');
  },

  // A dragon attack rouses it: an extra Move on its next turn (at most LUNGE_MAX banked).
  dragonLunge() {
    const d = this.dragonToken;
    if (d.lunges >= LUNGE_MAX || this.turn?.dragon) return; // only attacks between its turns rouse it
    d.lunges++;
    const dp = this.dragonPlayer();
    if (dp) this.alert(dp, 'The attack rouses you', `+1 Move on your next turn (${d.lunges} banked).`, 'heard');
  },

  // ---------------- the dragon's turn ----------------
  beginDragonTurn(p) {
    const d = this.dragonToken;
    this.turnNumber++;
    const moves = (this.countdown ? this.dragonSense.wakeMoves : this.dragonSense.moves) + d.lunges;
    d.lunges = 0;
    this.turn = { dragon: true, moves, played: false, sense: 0, skill: 0, swords: 0, boots: 0, clankMade: 0, negativeClank: 0, teleports: 0, flags: {}, enteredCrystalCave: false, conditionals: [], gemDiscount: 0, goldBonus: 0, skillPerClank: 0, deferred: [] };
    this.log(`— The dragon's turn (${p.name}) —`);
    // the scent fades a round; it only renews when the dragon finds the thief again
    if (d.scent && --d.scent.rounds <= 0) this.dragonLosesScent('it faded');
    // thieves who share its room: found anew (bitten) unless it already has their scent (they just make noise)
    const here = this.activePlayers().filter((q) => q.room === d.room);
    const r = this.board.room(d.room);
    for (const q of here) {
      if (d.scent?.pid === q.id) {
        this.log(`The dragon lurks with ${q.name}`);
        this.addClank(q, 1);
        d.scent.rounds = this.dragonSense.scent;
        this.alert(q, 'The dragon is still on you!', `It is lurking in ${r.name} with you: you make 1 Clank! and it keeps your scent. Its attacks hit you for double damage until you get away.`);
      }
    }
    const fresh = here.filter((q) => d.scent?.pid !== q.id);
    if (fresh.length) this.dragonFinds(fresh, r);
    this.see(p);
    this.dragonDraft(p);
  },

  // Pick one of five cards for the dragon deck (or none); the rest go back into the pool.
  dragonDraft(p) {
    const offer = this.dragonPool.splice(0, DRAFT_OFFER);
    if (!offer.length) return;
    const back = (keep) => { this.dragonPool.push(...offer.filter((c) => c !== keep)); shuffle(this.dragonPool); };
    this.prompt(p, {
      title: 'Choose a card for your dragon deck', kind: 'dragonDraft',
      options: [...offer.map((c, i) => ({ label: def(c).name, value: i, card: publicDef(def(c)) })), { label: 'Take none', value: -1 }],
    }, (v) => {
      const c = offer[v];
      back(c);
      if (c) { p.discard.push(c); this.log(`The dragon adds ${def(c).name} to its deck`, [p.id]); this.log('The dragon adds a card to its deck', this.players.filter((q) => q !== p).map((q) => q.id)); }
    });
  },

  dragonLegal(p) {
    const t = this.turn;
    const d = this.dragonToken;
    const near = t.moves > 0 ? this.board.connectedRooms(d.room).filter((id) => this.board.room(id)?.depths) : [];
    const moves = this.board.connectedRooms(d.room).filter((id) => this.board.room(id)?.depths)
      .map((to) => ({ to, cost: 1, monsters: 0, swordsUsed: 0, damage: 0, locked: false, shortcut: false, ok: near.includes(to), reason: near.includes(to) ? null : 'No Moves left', via: 'move' }));
    const canPlay = !t.played && p.hand.length > 0;
    const canFury = this.dragonCanFury();
    return { canFury, dragon: true, moves, teleports: [], canTakeArtifact: false, canBuy: [], acquirable: [], fightable: [], reserveBuy: [], canFightGoblin: false,
      canEndTurn: true, mustPlayCards: false, usefulSecrets: [], canPlay, movesLeft: t.moves, hasAction: canPlay || canFury || near.length > 0 || t.deferred.length > 0, deferred: t.deferred.map((x, i) => ({ i, title: x.title })) };
  },

  // Fury is there when no thief is left in the Depths and the dragon has not played a card this turn.
  dragonCanFury() {
    const t = this.turn;
    return !!t?.dragon && !t.played && !this.activePlayers().some((q) => this.board.room(q.room)?.depths);
  },

  dragonAct(p, a) {
    const t = this.turn;
    switch (a.type) {
      case 'play': {
        if (t.played) throw this.gameError('You have already played a card this turn');
        const i = p.hand.findIndex((c) => c.uid === a.uid);
        if (i < 0) throw this.gameError('Card not in hand');
        const [c] = p.hand.splice(i, 1);
        p.playArea.push(c);
        t.played = true;
        this.log(`The dragon plays ${def(c).name}`);
        this.playDragonCard(p, def(c).dragonPlay || {});
        break;
      }
      case 'move': {
        if (t.moves <= 0) throw this.gameError('No Moves left');
        if (!this.board.connectedRooms(this.dragonToken.room).includes(a.to) || !this.board.room(a.to)?.depths) throw this.gameError('The dragon cannot go there');
        t.moves--;
        this.dragonGoTo(a.to, 'prowls');
        break;
      }
      case 'fury': {
        if (!this.dragonCanFury()) throw this.gameError(t.played ? 'You have already played a card this turn' : 'Fury needs every thief out of the Depths');
        t.played = true;
        this.log('No thief is left in the Depths: the dragon breathes fire up into the keep!');
        this.dragonFury(p);
        break;
      }
      case 'endTurn': this.finishTurn(); break;
      case 'resume': {
        const x = t.deferred[a.index];
        if (!x) throw this.gameError('No postponed choice there');
        t.deferred.splice(a.index, 1);
        if (x.fresh) x.fresh(); else this.pending = x;
        break;
      }
      default: throw this.gameError(a.type === 'playAll' ? 'The dragon plays one card a turn' : 'The dragon cannot do that');
    }
    this.process();
  },

  // Move the token (a step, or a flight); thieves in the new room are found and its movement ends.
  dragonGoTo(rid, how) {
    const d = this.dragonToken;
    d.prev = d.room;
    d.room = rid;
    (d.moves ||= []).push({ seq: (d.moveSeq = (d.moveSeq || 0) + 1), from: d.prev, to: rid });
    if (d.moves.length > 8) d.moves.shift();
    this.log(`The dragon ${how}`);
    const prey = this.activePlayers().filter((q) => q.room === rid);
    if (prey.length) {
      this.dragonFinds(prey, this.board.room(rid));
      if (this.turn?.dragon) { this.turn.moves = 0; this.log('The dragon pounces: its movement ends'); }
    }
    const dp = this.dragonPlayer();
    if (dp) this.see(dp);
  },

  playDragonCard(p, e) {
    const t = this.turn, d = this.dragonToken;
    const thieves = this.activePlayers();
    const near = new Set([d.room, ...this.board.connectedRooms(d.room)]);
    const hurt = (q, n, why) => { const k = Math.min(n, q.supply); if (k) { q.supply -= k; this.dealDamage(q, k, why); } };
    if (e.moves) { t.moves += e.moves; this.log(`The dragon may move ${plural(e.moves, 'more room')}`, [p.id]); }
    if (e.scent) {
      if (d.scent) { d.scent.rounds += e.scent; this.log(`The dragon keeps the scent ${plural(e.scent, 'round')} longer`, [p.id]); }
    }
    if (e.sense) { t.sense = Math.max(t.sense, e.sense); this.log(`The dragon senses everything within ${plural(e.sense, 'room')}`); }
    if (e.roar) for (const q of thieves) if (this.board.room(q.room)?.depths) this.addClank(q, e.roar);
    if (e.roarNear) for (const q of thieves) if (near.has(q.room) && this.board.room(q.room)?.depths) this.addClank(q, e.roarNear);
    if (e.breath) for (const q of thieves) if (q.room === d.room) hurt(q, e.breath, 'dragon fire');
    if (e.sweep) for (const q of thieves) if (near.has(q.room) && this.board.room(q.room)?.depths) hurt(q, e.sweep, "the dragon's tail");
    if (e.rage) for (let i = 0; i < e.rage; i++) this.advanceRage();
    if (e.attack) this.queue.push({ pid: p.id, e: { dragonAttack: true } });
    if (e.fly) this.dragonFly(p, e.fly);
  },

  // Pick a surface room (not the exit) and burn every thief in it.
  dragonFury(p) {
    const rooms = this.board.rooms.filter((r) => !r.depths && !r.start).map((r) => r.id);
    this.prompt(p, { title: `Fury: breathe fire into a room above (${FURY_DAMAGE} damage to each thief there)`, kind: 'fire',
      options: rooms.map((id, i) => ({ label: this.board.room(id).name, value: i, room: id })), fresh: () => this.dragonFury(p) },
    (v) => {
      const rid = rooms[v] ?? rooms[0], r = this.board.room(rid);
      const hit = this.activePlayers().filter((q) => q.room === rid);
      this.log(`Fire roars up into ${r.name}!`);
      for (const q of hit) {
        const k = Math.min(FURY_DAMAGE, q.supply);
        if (k) { q.supply -= k; this.dealDamage(q, k, "the dragon's fire"); }
        if (q.status === 'in') this.alert(q, 'Dragon fire!', `The dragon breathed fire up into ${r.name}${k ? ` and burned you for ${k} damage` : ''}. Get out of the dungeon!`);
      }
      this.alert(p, hit.length ? 'Your fire found its mark' : 'Your fire found nobody', hit.length ? `${hit.length === 1 ? '1 thief' : `${hit.length} thieves`} burned in ${r.name}.` : `Nobody was in ${r.name}.`, 'heard');
    });
  },

  dragonFly(p, range) {
    const dist = this.dragonDistances(this.dragonToken.room);
    const rooms = Object.keys(dist).filter((id) => dist[id] > 0 && dist[id] <= range);
    if (!rooms.length) return;
    this.prompt(p, { title: `Wingbeat: fly to a room up to ${range} rooms away`, kind: 'fly',
      options: rooms.map((id, i) => ({ label: this.board.room(id).name, value: i, room: id })), fresh: () => this.dragonFly(p, range) },
    (v) => this.dragonGoTo(rooms[v] ?? rooms[0], 'takes wing'));
  },

  finishDragonTurn(p) {
    p.discard.push(...p.playArea, ...p.hand);
    p.playArea = [];
    p.hand = [];
    this.turn = null;
    this.dragonToken.heard = {};
    this.drawCards(p, DRAGON_HAND, true);
  },

  // ---------------- what the dragon is told ----------------
  // Hide from the dragon's view the thieves it cannot see, and add what only it knows.
  dragonView(out, me) {
    const d = this.dragonToken;
    const players = out.players.map((q) => (q.id === me.id || q.status !== 'in' || this.dragonSeesThievesIn(q.room) ? q : { ...q, room: null, unseen: true }));
    const dragonToken = { ...out.dragonToken, heard: { ...d.heard }, trail: d.trail, lunges: d.lunges, sense: this.turn?.dragon ? this.turn.sense : 0,
      scentName: d.scent ? this.playerById(d.scent.pid)?.name : null };
    // another player's choice can name rooms (a Light, a blast): only the chooser sees the options
    const pending = out.pending && out.pending.pid !== me.id ? { ...out.pending, options: [] } : out.pending;
    return { ...out, players, dragonToken, pending };
  },

  // scores: the thieves' rows from score() (total is null for a thief who did not get out)
  dragonResult(scores) {
    const lost = scores.filter((r) => r.total == null).length;
    const avg = scores.length ? Math.round(scores.reduce((s, r) => s + (r.total ?? 0), 0) / scores.length * 10) / 10 : 0;
    return { lost, of: scores.length, avg, need: DRAGON_WIN_AVG, won: avg < DRAGON_WIN_AVG };
  },
};
