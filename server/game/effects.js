// Effect interpreter. Every card/secret effect is a plain object; this file knows how to apply them.
// Effects that need a decision set `game.pending` and are continued by Game.resolvePending().
import { def, makeCard, publicDef } from './cards/index.js';
import { rand } from './util.js';
import starting from './cards/starting.js';

const STARTING = new Set(starting.map((d) => d.id)); // the cards every thief starts with

export function evalCondition(game, p, cond, card) {
  if (!cond) return true;
  if (cond.has === 'crown') return p.items.crowns.length > 0;
  if (cond.has === 'artifact') return p.artifacts.length > 0;
  if (cond.has === 'monkeyIdol') return p.monkeyIdols > 0;
  if (cond.has === 'chalice') return p.secrets.some((s) => s.id === 'chalice');
  if (cond.inPlay) return p.playArea.some((c) => c.uid !== card?.uid && c.id === cond.inPlay);
  if (cond.inPlayOrDiscard) return [...p.playArea, ...p.discard].some((c) => c.id === cond.inPlayOrDiscard);
  if (cond.inDepths) return !!game.board.room(p.room)?.depths;
  if (cond.inFlooded) return !!game.board.room(p.room)?.flooded;
  if (cond.otherCompanion) return p.playArea.some((c) => c.uid !== card?.uid && (def(c).tags || []).includes('companion'));
  if (typeof cond.fn === 'function') return !!cond.fn(game, p, card);
  return false;
}

export function applyEffect(game, p, e, card) {
  if (typeof e === 'function') return e(game, p, card);
  if (e.fn) return e.fn(game, p, card);

  // --- resource gains ---
  const t = game.turn;
  const mine = t && game.currentPlayer() === p;
  if (e.skill) { if (mine) t.skill += e.skill; }
  if (e.swords) { if (mine) t.swords += e.swords; }
  if (e.boots) { if (mine) t.boots += e.boots; } // may go below 0 (the One Ring outside the Depths): later boots pay it back
  if (e.gold) {
    const n = e.gold + (mine ? t.goldBonus : 0); // Search: +1 gold each time you gain gold this turn
    p.gold += n; game.log(`${p.name} gains ${n} gold`);
  }
  if (e.heal) game.heal(p, e.heal);
  if (e.score) { p.deeds = (p.deeds || 0) + e.score; game.log(`${p.name} earns ${e.score} point${e.score === 1 ? '' : 's'}`); }
  if (e.clank) game.addClank(p, e.clank);
  if (e.draw) game.drawCards(p, e.draw);

  if (e.teleport) { if (mine) { t.teleports += e.teleport; game.log(`${p.name} may teleport`); } }
  if (e.dragonAttack) game.dragonAttack(0, 'card effect');
  if (e.othersClank) for (const o of game.players) if (o !== p && o.status === 'in') game.addClank(o, e.othersClank);
  if (e.allClank) for (const o of game.players) if (o.status === 'in') game.addClank(o, e.allClank);
  if (e.flag) { if (mine) t.flags[e.flag] = true; }
  if (e.clearScent) game.clearScent(p);
  if (e.clearRubble) game.clearRubble(p);
  if (e.reopenRubble) game.reopenOldestRubble(p);
  if (e.goldPerRubble) { const n = game.collapsedTunnels().length; if (n || e.orGold) applyEffect(game, p, { gold: n || e.orGold }, card); else game.log(`${p.name} finds no rubble to pick through`); }
  if (e.reveal) { if (!game.reveal(p, e.reveal) && e.orGold) applyEffect(game, p, { gold: e.orGold }, card); } // nothing left to find: gold instead
  if (e.light) game.light(p);
  if (e.caveIn) game.caveIn(null);
  if (e.collapseAnywhere) game.collapseAnywhere(p); // pick two neighbouring rooms anywhere: their tunnel caves in
  if (e.blastTunnel) game.blastTunnel(p); // a card brings the ceiling down, cave-ins modifier or not
  if (e.gemDiscount) { if (mine) t.gemDiscount += e.gemDiscount; }
  if (e.goldBonus) { if (mine) t.goldBonus += e.goldBonus; }
  if (e.returnDragonCubes) {
    const n = Math.min(game.setAside.black, e.returnDragonCubes === true ? Infinity : e.returnDragonCubes);
    game.bag.black += n; game.setAside.black -= n;
    if (n) game.log(`${n} set-aside dragon cube${n === 1 ? '' : 's'} return${n === 1 ? 's' : ''} to the bag`);
  }
  if (e.skillPerClank && mine) { t.skillPerClank += 1; t.skill += t.clankMade; }

  if (e.buyTomes) {
    const avail = game.reserve.secret_tome || 0;
    if (p.gold >= e.buyTomes.gold && avail > 0) {
      p.gold -= e.buyTomes.gold;
      const n = Math.min(e.buyTomes.count, avail);
      for (let i = 0; i < n; i++) { game.reserve.secret_tome--; p.discard.push(makeCard('secret_tome')); }
      game.log(`${p.name} pays ${e.buyTomes.gold} gold for ${n} Secret Tome(s)`);
    }
  }

  if (e.when) {
    if (evalCondition(game, p, e.when, card)) game.queueFront(p, e.effects, card);
    else if (mine) t.conditionals.push({ pid: p.id, cond: e.when, effects: e.effects, card });
  }

  if (e.if) game.queueFront(p, (evalCondition(game, p, e.if, card) ? e.then : e.else) || [], card); // decided now, unlike when

  if (e.choose) {
    const flooded = !!game.board.room(p.room)?.flooded;
    const opts = e.choose.filter((o) => !o.requires || ((o.requires.gold == null || p.gold >= o.requires.gold) && (!o.requires.flooded || flooded)));
    for (const o of e.choose) if (!opts.includes(o)) game.log(o.requires.flooded && !flooded ? `"${o.label}" needs a flooded room` : `${p.name} cannot afford "${o.label}" (${p.gold}/${o.requires.gold} gold)`);
    if (opts.length === 0) return;
    const pick = e.pick || 1;
    if (opts.length <= pick) return game.queueFront(p, opts.flatMap((o) => o.effects), card); // nothing to choose: take them all
    // choose N: after each pick, the rest of the options come back with one fewer to pick
    const then = (v) => game.queueFront(p, [...opts[v].effects, ...(pick > 1 ? [{ choose: opts.filter((_, i) => i !== v), pick: pick - 1 }] : [])], card);
    if (opts.length === 1) return then(0);
    game.prompt(p, {
      title: `${card ? def(card).name : 'Choose'}: ${pick > 1 ? `choose ${pick} more` : 'choose one'}`,
      options: opts.map((o, i) => ({ label: o.label, value: i })),
      // some options depend on the room (flooded): a postponed choice is rebuilt where you are when you come back to it
      ...(e.choose.some((o) => o.requires?.flooded) ? { fresh: () => applyEffect(game, p, e, card) } : {}),
    }, then);
  }

  if (e.discardThen) {
    if (p.hand.length === 0) return game.log(`${p.name} has no card to discard`);
    game.prompt(p, {
      title: `${card ? def(card).name : ''}: discard a card`,
      options: p.hand.map((c) => ({ label: def(c).name, value: c.uid, card: publicDef(def(c)) })),
    }, (uidv) => {
      const i = p.hand.findIndex((c) => c.uid === uidv);
      if (i < 0) return;
      const [c] = p.hand.splice(i, 1);
      p.discard.push(c);
      game.log(`${p.name} discards ${def(c).name}`);
      game.queueFront(p, e.discardThen, card);
      if (def(c).discard?.length) game.queueFront(p, def(c).discard, c); // "when you discard this" (Sunken Treasures)
    });
  }

  if (e.trash) {
    // Built afresh when a postponed choice is taken up again: cards played since then can be trashed, and a
    // card that has left its pile (a discard pile shuffled into the deck) is no longer offered.
    const ask = () => {
      const zones = e.trash.from || ['playArea', 'discard'];
      const cands = [];
      for (const z of zones) for (const c of p[z]) if (!e.trash.match || c.id === e.trash.match) cands.push({ zone: z, c });
      if (cands.length === 0) return game.log(`${p.name} has nothing to trash`);
      const options = cands.map((x) => ({ label: `${def(x.c).name} (${zoneName(x.zone)})`, value: x.c.uid, card: publicDef(def(x.c)) }));
      if (e.trash.optional) options.push({ label: 'Do not trash anything', value: null });
      game.prompt(p, { title: `${card ? def(card).name : 'Trash'}: trash a card`, options, fresh: ask }, (uidv) => {
        if (uidv == null) return;
        const x = cands.find((y) => y.c.uid === uidv);
        if (!x) return;
        const arr = p[x.zone];
        const i = arr.findIndex((c) => c.uid === uidv);
        if (i < 0) return game.log(`${def(x.c).name} is no longer there to trash`);
        arr.splice(i, 1);
        p.trashed.push(x.c);
        game.log(`${p.name} trashes ${def(x.c).name}`);
      });
    };
    ask();
  }

  if (e.replaceRow) {
    const options = game.dungeonRow.map((c, i) => c ? { label: def(c).name, value: i, card: publicDef(def(c)) } : null).filter(Boolean);
    if (options.length === 0) return;
    game.prompt(p, { title: 'Replace a card in the Dungeon Row', options }, (i) => {
      const old = game.dungeonRow[i];
      if (!old) return;
      game.dungeonDiscard.push(old);
      game.dungeonRow[i] = null;
      game.log(`${p.name} replaces ${def(old).name} in the Dungeon Row`);
      game.fillRowSlot(i, { ignoreDragon: true });
    });
  }

  if (e.rage) game.moveRage(e.rage);

  if (e.returnToHand && card) {
    const i = p.discard.findIndex((c) => c.uid === card.uid);
    if (i >= 0) { p.hand.push(...p.discard.splice(i, 1)); game.log(`${def(card).name} returns to ${p.name}'s hand`); }
  }

  if (e.transform) transform(game, p, e.transform);
  if (e.replaceWith) {
    const into = def(e.replaceWith);
    const ask = () => {
      const cands = ['hand', 'playArea', 'discard'].flatMap((z) => p[z].filter((c) => c.uid !== card?.uid && !STARTING.has(c.id) && c.id !== into.id).map((c) => ({ z, c })));
      if (!cands.length) return game.log(`${p.name} has no card for ${card ? def(card).name : 'it'} to take`);
      game.prompt(p, { title: `${card ? def(card).name : ''}: replace one of your cards with a ${into.name}`, fresh: ask,
        options: cands.map(({ z, c }) => ({ label: `${def(c).name} (${zoneName(z)})`, value: c.uid, card: publicDef(def(c)) })) }, (uidv) => {
        const x = cands.find(({ c }) => c.uid === uidv);
        if (!x || !p[x.z].includes(x.c)) return;
        const was = def(x.c).name;
        x.c.id = into.id;
        game.log(`${p.name}'s ${was} becomes a ${into.name}`);
      });
    };
    if (into) ask();
  }
  if (e.gainCard) { const d = def(e.gainCard); if (d) { p.discard.push(makeCard(d.id)); game.log(`${p.name} gains ${d.name}`); } }
  if (e.perTag) {
    const n = p.playArea.filter((c) => c.uid !== card?.uid && (def(c).tags || []).includes(e.perTag.tag)).length;
    game.log(`${p.name} has ${n} other ${e.perTag.tag} card${n === 1 ? '' : 's'} in play`);
    if (n) game.queueFront(p, Array.from({ length: n }, () => e.perTag.effects).flat(), card);
  }
  if (e.undying && card) { // a defeated monster goes back into the dungeon deck, unless something lets you slay it for good
    const i = game.dungeonDiscard.findIndex((c) => c.uid === card.uid);
    if (i >= 0 && !(mine && t.flags.slayUndying)) {
      const [c] = game.dungeonDiscard.splice(i, 1);
      game.dungeonDeck.splice(Math.floor(rand() * (game.dungeonDeck.length + 1)), 0, c);
      game.log(`${def(c).name} is not slain for good: it returns to the dungeon deck`);
    } else if (i >= 0) game.log(`${def(card).name} is slain for good`);
  }
  if (e.topOfDeck) {
    const ask = () => {
      if (!p.discard.length) return game.log(`${p.name} has no discarded card to put back`);
      const options = p.discard.map((c) => ({ label: def(c).name, value: c.uid, card: publicDef(def(c)) }));
      options.push({ label: 'Leave them', value: null });
      game.prompt(p, { title: `${card ? def(card).name : ''}: put a discarded card on top of your deck`, options, fresh: ask }, (uidv) => {
        const i = uidv == null ? -1 : p.discard.findIndex((c) => c.uid === uidv);
        if (i < 0) return;
        const [c] = p.discard.splice(i, 1);
        p.deck.unshift(c);
        game.log(`${p.name} puts ${def(c).name} on top of their deck`);
      });
    };
    ask();
  }
  if (e.scryDungeon) scryDungeon(game, p, e.scryDungeon, card);
  if (e.transformDungeon) {
    const { from, to } = e.transformDungeon;
    // a card that has itself been turned into something else since (two Rings arriving together) changes nothing
    if (!card || card.id === from) {
      const others = [...game.dungeonDeck, ...game.dungeonRow, ...game.dungeonDiscard].filter((c) => c && c.id === from && c.uid !== card?.uid);
      for (const c of others) c.id = to;
      if (others.length) game.log(`${others.length} other ${def(from).name}${others.length === 1 ? '' : 's'} in the dungeon become${others.length === 1 ? 's' : ''} ${def(to).name}`);
    }
  }
  if (e.stealCard) stealCard(game, p, e.stealCard, card);

  if (e.freeAcquire) {
    const { max, tag } = e.freeAcquire;
    const options = game.dungeonRow.map((c, i) => {
      if (!c) return null;
      const d = def(c);
      if (d.kind === 'monster' || (d.cost || 0) > max || (tag && !(d.tags || []).includes(tag)) || (e.freeAcquire.match && d.id !== e.freeAcquire.match) || !game.inPlace(p, d)) return null;
      return { label: d.name, value: i, card: publicDef(d) };
    }).filter(Boolean);
    if (options.length === 0) return game.log('No card in the Dungeon Row can be taken');
    options.push({ label: 'Take nothing', value: null });
    game.prompt(p, { title: `${card ? def(card).name : 'Acquire'}: take a card for free`, options }, (i) => {
      const c = i == null ? null : game.dungeonRow[i];
      if (!c) return;
      game.dungeonRow[i] = null;
      game.gainCard(p, c);
    });
  }

  if (e.takeAdjacentSecret) {
    const options = [];
    for (const rid of game.board.connectedRooms(p.room)) {
      const rs = game.rooms[rid];
      if (rs && (rs.majorSecret || rs.minorSecrets.length)) options.push({ label: game.board.room(rid).name, value: rid, room: rid });
    }
    if (options.length === 0) return game.log('No secrets in adjacent rooms');
    game.prompt(p, { title: 'Take a Secret from an adjacent room', kind: 'room', options, fresh: () => applyEffect(game, p, e, card) }, (rid) => game.takeRoomSecret(p, rid));
  }
}

// One of your cards becomes another. The card keeps its place, so one
// in play stays played: its new self's play effects do not happen now.
function transform(game, p, { from, to, zones = ['hand', 'playArea', 'discard'] }) {
  const target = def(to);
  if (!target) return game.log(`Nothing can become "${to}"`);
  for (const z of zones) {
    const c = p[z].find((x) => x.id === from);
    if (!c) continue;
    const was = def(c).name;
    c.id = target.id;
    game.log(`${p.name}'s ${was} becomes ${target.name}`);
    return;
  }
  game.log(`${p.name} has no ${def(from)?.name || from} to change`);
}

// Look at the top n dungeon cards: one stays on top, the rest go to the bottom; then it may replace a Dungeon Row card.
// The chosen card waits on top of the deck, so a postponed (or lapsed) second choice loses nothing: it simply arrives next.
function scryDungeon(game, p, n, card) {
  const top = game.dungeonDeck.slice(0, n);
  if (!top.length) return game.log('The dungeon deck is empty');
  const name = card ? def(card).name : 'Foresight';
  game.prompt(p, {
    title: `${name}: the top ${top.length} dungeon cards. Pick one to bring into the Dungeon Row (the others go to the bottom)`,
    options: [...top.map((c) => ({ label: def(c).name, value: c.uid, card: publicDef(def(c)) })), { label: 'Leave them as they are', value: null }],
  }, (uidv) => {
    const pick = uidv != null && top.find((c) => c.uid === uidv && game.dungeonDeck.includes(c));
    if (!pick) return;
    const rest = top.filter((c) => c !== pick && game.dungeonDeck.includes(c));
    game.dungeonDeck = [pick, ...game.dungeonDeck.filter((c) => c !== pick && !rest.includes(c)), ...rest];
    game.log(`${p.name} looks into the dungeon and sends ${rest.length} card${rest.length === 1 ? '' : 's'} to the bottom`);
    const slots = () => game.dungeonRow.map((c, i) => ({ label: c ? def(c).name : 'Empty space', value: i, ...(c ? { card: publicDef(def(c)) } : {}) }));
    const ask = () => game.prompt(p, { title: `${name}: ${def(pick).name} replaces which Dungeon Row card?`, options: slots(), fresh: ask }, (i) => {
      if (game.dungeonDeck[0] !== pick) return; // it has arrived some other way since
      const old = game.dungeonRow[i];
      if (old) { game.dungeonDiscard.push(old); game.log(`${p.name} replaces ${def(old).name} in the Dungeon Row`); }
      game.dungeonRow[i] = null;
      game.fillRowSlot(i, { ignoreDragon: true });
    });
    ask();
  });
}

// Take a copy of a card from a thief in your room or a room next to it, into your discard pile.
function stealCard(game, p, id, card) {
  const what = def(id)?.name || id;
  const near = new Set([p.room, ...game.board.connectedRooms(p.room)]);
  const zones = ['hand', 'deck', 'discard', 'playArea'];
  const targets = game.players.filter((o) => o !== p && o.status === 'in' && near.has(o.room) && zones.some((z) => o[z].some((c) => c.id === id)));
  if (!targets.length) return game.log(`No thief next to ${p.name} has ${what}`);
  const ask = () => {
    const now = targets.filter((o) => near.has(o.room) && zones.some((z) => o[z].some((c) => c.id === id)));
    if (!now.length) return game.log(`No thief next to ${p.name} has ${what} any more`);
    game.prompt(p, { title: `${card ? def(card).name : 'Steal'}: take ${what} from whom?`, fresh: ask,
      options: now.map((o) => ({ label: `${o.name} (${game.board.room(o.room)?.name || 'nearby'})`, value: o.id })) }, (oid) => {
      const o = game.playerById(oid);
      const z = o && zones.find((x) => o[x].some((c) => c.id === id));
      if (!z) return;
      const [c] = o[z].splice(o[z].findIndex((x) => x.id === id), 1);
      p.discard.push(c);
      game.log(`${p.name} steals ${what} from ${o.name}!`);
    });
  };
  ask();
}

function zoneName(z) {
  return { hand: 'hand', playArea: 'play area', discard: 'discard pile' }[z] || z;
}
