import starting from './starting.js';
import reserve from './reserve.js';
import monsters from './monsters.js';
import devices from './devices.js';
import gems from './gems.js';
import companions from './companions.js';
import { uid, shuffle } from '../util.js';

import sunken from './sunken-treasures.js';
import promos from './promos.js';
import dragonPresence from './dragon-presence.js';
import mineCarts from './mine-carts.js';
import caveIns from './cave-ins.js';
import darkness from './darkness.js';
import middleEarth, { FORGED } from './middle-earth.js';
import dragonDeck from './dragon-deck.js';

// To add a new set of cards: create a file exporting an array and add it here.
const DUNGEON_SETS = [monsters, devices, gems, companions, promos];
// Expansion cards are known to the game (so custom and built-in decks can use them) but are not in the base deck.
export const EXPANSIONS = { sunken, dragonPresence, mineCarts, caveIns, darkness, middleEarth };
// Cards no deck holds: other cards turn into them (the reforge effect). Known to the game like any other.
export { FORGED };

export const CARD_DEFS = {};
// the dragon deck (Playable dragon) is known to the game but is never part of the dungeon deck
for (const set of [starting, reserve, ...DUNGEON_SETS, ...Object.values(EXPANSIONS), FORGED, dragonDeck]) {
  for (const def of set) {
    if (CARD_DEFS[def.id]) throw new Error(`Duplicate card id: ${def.id}`);
    CARD_DEFS[def.id] = def;
  }
}

export function makeCard(defId) {
  const def = CARD_DEFS[defId];
  if (!def) throw new Error(`Unknown card: ${defId}`);
  return { uid: uid('k'), id: def.id };
}

export function def(card) {
  return CARD_DEFS[typeof card === 'string' ? card : card.id];
}

// Boots a card's play gives (choices count their best option: a card that may give Boots gives them).
export function bootsOf(d) {
  const walk = (es) => (es || []).reduce((s, e) => s + (e.boots > 0 ? e.boots : 0) + walk(e.effects) + (e.choose ? Math.max(0, ...e.choose.map((c) => walk(c.effects))) : 0), 0);
  return walk(d.play);
}

// 4-6 players: one more copy of each of the deck's `n` best Boots cards (most Boots, then cheapest).
// The bigger dungeon is more walking; bot sims with these in the deck escaped about as often as in a
// 4-player base game. Swords or Skill copies instead changed little. Returns [{ id, qty: 1 }].
export function largePartyExtras(list, n = 6) {
  const seen = new Set();
  return list.map((x) => CARD_DEFS[x.id]).filter((d) => d && d.kind === 'companion' && bootsOf(d) > 0 && !seen.has(d.id) && seen.add(d.id))
    .sort((a, b) => bootsOf(b) - bootsOf(a) || (a.cost ?? 0) - (b.cost ?? 0) || a.id.localeCompare(b.id))
    .slice(0, n).map((d) => ({ id: d.id, qty: 1 }));
}

// `list` is [{ id, qty }] from a custom deck (see decks.js); the base game's cards by default.
export function buildDungeonDeck(list = DUNGEON_SETS.flat()) {
  const deck = [];
  for (const d of list) for (let i = 0; i < d.qty; i++) deck.push(makeCard(d.id));
  return shuffle(deck);
}

export function buildStartingDeck() {
  const deck = [];
  for (const d of starting) for (let i = 0; i < d.qty; i++) deck.push(makeCard(d.id));
  return shuffle(deck);
}

export function buildReserve() {
  const r = {};
  for (const d of reserve) if (!d.persistent) r[d.id] = d.qty;
  return r; // counts remaining per reserve card id
}

// Public (client-safe) view of a definition
export function publicDef(d) {
  return {
    id: d.id, name: d.name, kind: d.kind, tags: d.tags || [], cost: d.cost ?? null, swords: d.swords ?? null,
    points: d.points ?? 0, dragon: !!d.dragon, danger: !!d.danger, text: d.text || '', reserve: !!d.reserve, persistent: !!d.persistent,
    where: d.where || null, endScore: d.endScore || null, forged: !!d.forged, gives: givesOf(d),
  };
}

// What a card gives every time it is played, for the deck summary on a player's sheet: the plain
// amounts only. Effects behind a condition, a choice or a discard are not counted; `more` marks them.
const GIVES = ['skill', 'boots', 'swords', 'gold', 'clank', 'draw', 'heal'];
export function givesOf(d) {
  const out = {};
  let more = false;
  for (const e of d.play || []) {
    if (!e || typeof e !== 'object') continue;
    for (const k of GIVES) if (typeof e[k] === 'number') out[k] = (out[k] || 0) + e[k];
    if (e.when || e.if || e.choose || e.discardThen || e.effects) more = true;
  }
  if (more) out.more = true;
  return Object.keys(out).length ? out : null;
}

export function allPublicDefs() {
  const out = {};
  for (const [id, d] of Object.entries(CARD_DEFS)) out[id] = publicDef(d);
  return out;
}
