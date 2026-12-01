// The dragon deck: cards for the player who plays the dragon (Dragon Presence: Playable dragon).
// Original cards for this port. They never go into the dungeon deck: the dragon starts with just the two
// STARTER cards and builds its deck in the first rounds, picking one of five cards drawn from the DRAFT pool
// at the start of each turn. Few cards give extra Moves: the dragon mostly gets about by its plain 1 Move.
// `dragonPlay` holds what playing the card does (see Game.playDragonCard):
//   moves: extra rooms it may move this turn          scent: rounds added to the scent it has
//   sense: see thieves within this many rooms this turn  roar: each thief in the Depths makes this much Clank!
//   roarNear: each thief in its room or next to it makes this much Clank!
//   breath: damage to each thief in its room          sweep: damage to each thief in its room or next to it
//   fly: fly to a Depths room at most this many rooms away   rage: the rage marker moves up
//   attack: a dragon attack at once
const kind = 'dragon', set = 'dragonDeck';
export const STARTER = [
  { id: 'dd_prowl', name: 'Prowl', kind, set, qty: 1, text: '+1 Move.', dragonPlay: { moves: 1 } },
  { id: 'dd_sniff', name: 'Sniff the Air', kind, set, qty: 1, text: 'See every thief within 2 rooms of you this turn.', dragonPlay: { sense: 2 } },
];
export const DRAFT = [
  { id: 'dd_prowl_d', name: 'Prowl', kind, set, qty: 1, text: '+1 Move.', dragonPlay: { moves: 1 } },
  { id: 'dd_charge', name: 'Charge', kind, set, qty: 1, text: '+2 Moves.', dragonPlay: { moves: 2 } },
  { id: 'dd_smoulder', name: 'Smoulder', kind, set, qty: 2, text: 'Your scent lasts 1 more round. See every thief within 1 room of you this turn.', dragonPlay: { scent: 1, sense: 1 } },
  { id: 'dd_roar', name: 'Thunderous Roar', kind, set, qty: 2, text: 'Each thief in the Depths makes 1 Clank!.', dragonPlay: { roar: 1 } },
  { id: 'dd_dread', name: 'Dreadful Presence', kind, set, qty: 2, text: 'Each thief in your room or a room next to it makes 2 Clank!.', dragonPlay: { roarNear: 2 } },
  { id: 'dd_breath', name: 'Fire Breath', kind, set, qty: 2, text: 'Each thief in your room takes 2 damage.', dragonPlay: { breath: 2 } },
  { id: 'dd_sweep', name: 'Tail Sweep', kind, set, qty: 2, text: 'Each thief in your room or a room next to it takes 1 damage.', dragonPlay: { sweep: 1 } },
  { id: 'dd_wingbeat', name: 'Wingbeat', kind, set, qty: 1, text: 'Fly to any Depths room up to 3 rooms away. If thieves are there, you find them.', dragonPlay: { fly: 3 } },
  { id: 'dd_tracker', name: "Tracker's Nose", kind, set, qty: 2, text: 'Your scent lasts 2 more rounds. See every thief within 2 rooms of you this turn.', dragonPlay: { scent: 2, sense: 2 } },
  { id: 'dd_echo', name: 'Echoing Halls', kind, set, qty: 2, text: 'See every thief within 3 rooms of you this turn.', dragonPlay: { sense: 3 } },
  { id: 'dd_fury', name: 'Hoard Fury', kind, set, qty: 2, text: 'The dragon\'s rage rises by 1.', dragonPlay: { rage: 1 } },
  { id: 'dd_quake', name: 'Quake', kind, set, qty: 1, text: 'The dragon attacks: draw cubes from the bag as usual.', dragonPlay: { attack: true } },
];
export default [...STARTER, ...DRAFT];
