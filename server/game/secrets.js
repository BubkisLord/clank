// Secret tokens. The base set is straight from the rulebook's Field Reference Guide; the rest are this port's own.
// use: 'immediate' = resolved when picked up; 'held' = kept and used on your turn; 'keep' = kept for points/gold.
// pool: which games the token is shuffled into —
//   'base' (default): every game
//   'extra': only when the host ticks Extra secrets in the lobby
//   a modifier ('flooding', 'caveIns', 'mineCarts', 'darkness') or 'dragonPresence': whenever that is switched on
export const MAJOR_SECRETS = [
  { id: 'potion_of_greater_healing', name: 'Potion of Greater Healing', qty: 2, use: 'held', text: 'Use during your turn to heal 2 damage.', effects: [{ heal: 2 }] },
  { id: 'greater_skill_boost', name: 'Greater Skill Boost', qty: 2, use: 'immediate', text: 'Immediately gain 5 Skill.', effects: [{ skill: 5 }] },
  { id: 'greater_treasure', name: 'Greater Treasure', qty: 2, use: 'immediate', text: 'Immediately gain 5 Gold.', effects: [{ gold: 5 }] },
  { id: 'flash_of_brilliance', name: 'Flash of Brilliance', qty: 2, use: 'immediate', text: 'Immediately draw three cards.', effects: [{ draw: 3 }] },
  { id: 'chalice', name: 'Chalice', qty: 3, use: 'keep', points: 7, text: 'Worth 7 points at the end of the game.' },
  // extra
  { id: 'jeweled_idol', name: 'Jeweled Idol', qty: 2, pool: 'extra', use: 'keep', points: 5, text: 'Worth 5 points at the end of the game.' },
  { id: 'elixir_of_might', name: 'Elixir of Might', qty: 1, pool: 'extra', use: 'held', text: 'Use during your turn to gain 3 Swords and 1 Boot.', effects: [{ swords: 3, boots: 1 }] },
  { id: 'scroll_of_recall', name: 'Scroll of Recall', qty: 1, pool: 'extra', use: 'held', text: 'Use during your turn to Teleport twice.', effects: [{ teleport: 2 }] },
  { id: 'hoard_pile', name: 'Hoard Pile', qty: 1, pool: 'extra', use: 'immediate', text: 'Immediately gain 8 Gold, but the coins spill: +2 Clank!.', effects: [{ gold: 8 }, { clank: 2 }] },
  // modifiers
  { id: 'sunken_crown', name: 'Sunken Crown', qty: 1, pool: 'flooding', use: 'keep', points: 6, text: 'Worth 6 points at the end of the game.' },
  { id: 'gills_draught', name: 'Draught of Gills', qty: 1, pool: 'flooding', use: 'held', text: 'Use during your turn: +2 Boots, and you take no damage for being out of air this turn.', effects: [{ boots: 2 }, { flag: 'waterBreathing' }] },
  { id: 'blasting_powder', name: 'Blasting Powder', qty: 1, pool: 'caveIns', use: 'held', text: 'Use during your turn to bring down a tunnel anywhere in the Depths (one that could cave in).', effects: [{ collapseAnywhere: true }] },
  { id: 'old_track_map', name: 'Old Track Map', qty: 1, pool: 'mineCarts', use: 'held', text: 'Use during your turn: +2 Boots, and mine cart rides make no Clank! this turn.', effects: [{ boots: 2 }, { flag: 'quietCarts' }] },
  { id: 'cartographers_map', name: 'Cartographer’s Map', qty: 1, pool: 'darkness', use: 'immediate', text: 'Immediately learn where an unexplored artifact lies in the Depths (or gain 3 Gold if none is left).', effects: [{ reveal: 'artifact', orGold: 3 }] },
  { id: 'dragon_scale', name: 'Dragon Scale', qty: 1, pool: 'dragonPresence', use: 'keep', points: 5, text: 'Worth 5 points at the end of the game.' },
];

export const MINOR_SECRETS = [
  { id: 'potion_of_healing', name: 'Potion of Healing', qty: 2, use: 'held', text: 'Use during your turn to heal 1 damage.', effects: [{ heal: 1 }] },
  { id: 'potion_of_swiftness', name: 'Potion of Swiftness', qty: 2, use: 'held', text: 'Use during your turn to gain 1 Boot.', effects: [{ boots: 1 }] },
  { id: 'potion_of_strength', name: 'Potion of Strength', qty: 2, use: 'held', text: 'Use during your turn to gain 2 Swords.', effects: [{ swords: 2 }] },
  { id: 'skill_boost', name: 'Skill Boost', qty: 3, use: 'immediate', text: 'Immediately gain 2 Skill.', effects: [{ skill: 2 }] },
  { id: 'treasure', name: 'Treasure', qty: 3, use: 'immediate', text: 'Immediately gain 2 Gold.', effects: [{ gold: 2 }] },
  { id: 'magic_spring', name: 'Magic Spring', qty: 3, use: 'immediate', text: 'Trash a card from your discard pile or play area.', effects: [{ trash: { from: ['playArea', 'discard'], optional: true } }] },
  { id: 'dragon_egg', name: 'Dragon Egg', qty: 3, use: 'keep', points: 3, text: 'Worth 3 points. Advance the Dragon marker one space.', onPickup: 'rage' },
  // extra
  { id: 'scroll_of_blinking', name: 'Scroll of Blinking', qty: 2, pool: 'extra', use: 'held', text: 'Use during your turn to Teleport.', effects: [{ teleport: 1 }] },
  { id: 'muffling_draught', name: 'Muffling Draught', qty: 2, pool: 'extra', use: 'held', text: 'Use during your turn to remove 2 of your Clank! from the Clank! area.', effects: [{ clank: -2 }] },
  { id: 'silver_ring', name: 'Silver Ring', qty: 2, pool: 'extra', use: 'keep', points: 2, text: 'Worth 2 points at the end of the game.' },
  { id: 'lucky_charm', name: 'Lucky Charm', qty: 2, pool: 'extra', use: 'immediate', text: 'Immediately draw a card and gain 1 Gold.', effects: [{ draw: 1 }, { gold: 1 }] },
  // modifiers
  { id: 'pearl', name: 'Pearl', qty: 2, pool: 'flooding', use: 'immediate', text: 'Immediately gain 3 Gold.', effects: [{ gold: 3 }] },
  { id: 'air_bladder', name: 'Air Bladder', qty: 2, pool: 'flooding', use: 'held', text: 'Use during your turn: you take no damage for being out of air this turn.', effects: [{ flag: 'waterBreathing' }] },
  { id: 'miners_pick', name: 'Miner’s Pick', qty: 2, pool: 'caveIns', use: 'held', text: 'Use during your turn to clear every collapsed tunnel next to your room.', effects: [{ clearRubble: true }] },
  { id: 'gold_vein', name: 'Gold Vein', qty: 2, pool: 'caveIns', use: 'immediate', text: 'Immediately gain 1 Gold for each collapsed tunnel in the dungeon (at least 1).', effects: [{ goldPerRubble: true, orGold: 1 }] },
  { id: 'cart_oil', name: 'Cart Oil', qty: 2, pool: 'mineCarts', use: 'held', text: 'Use during your turn: mine cart rides make no Clank! this turn.', effects: [{ flag: 'quietCarts' }] },
  { id: 'glowstone', name: 'Glowstone', qty: 3, pool: 'darkness', use: 'held', text: 'Use during your turn: choose a room next to you and see the rooms around it.', effects: [{ light: true }] },
  { id: 'scent_masking_salve', name: 'Scent-Masking Salve', qty: 2, pool: 'dragonPresence', use: 'held', text: 'Use during your turn: the dragon loses your trail and forgets the noise you made.', effects: [{ clearScent: true }] },
  { id: 'scrying_shard', name: 'Scrying Shard', qty: 2, pool: 'dragonPresence', use: 'held', text: 'Use during your turn: +1 Boot, and see the dragon’s path this turn.', effects: [{ boots: 1 }, { flag: 'foreseeDragon' }] },
];

for (const s of MAJOR_SECRETS) s.major = true;
export const SECRET_DEFS = Object.fromEntries([...MAJOR_SECRETS, ...MINOR_SECRETS].map((s) => [s.id, s]));
export const SECRET_POOLS = ['base', 'extra', 'flooding', 'caveIns', 'mineCarts', 'darkness', 'dragonPresence'];

// Which pools a game's options switch on.
export function activePools(options = {}) {
  const m = options.modifiers || {};
  return new Set(['base', ...(options.extraSecrets ? ['extra'] : []), ...['flooding', 'caveIns', 'mineCarts', 'darkness'].filter((k) => m[k]), ...(options.dragonPresence ? ['dragonPresence'] : [])]);
}

export function secretsIn(list, pools = new Set(['base'])) {
  return list.filter((s) => pools.has(s.pool || 'base'));
}

export function buildSecretStack(list) {
  const out = [];
  for (const s of list) for (let i = 0; i < s.qty; i++) out.push({ id: s.id, major: !!s.major });
  return out;
}

export function publicSecretDefs() {
  const o = {};
  for (const [id, s] of Object.entries(SECRET_DEFS)) o[id] = { id, name: s.name, text: s.text, use: s.use, points: s.points || 0, gold: s.gold || 0, major: !!s.major, pool: s.pool || 'base' };
  return o;
}
