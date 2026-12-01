// Darkness add-on: cards for a dungeon where you only see the rooms next to you. Original cards for this port.
// Light: pick a room next to you and see the rooms around it, as if you stood there.
// Reveal: learn where one unexplored Depths room of a kind is (and what it holds right now).
// The add-on switches the Darkness modifier on by default; without darkness these effects do nothing.
const set = 'darkness';
const LIGHT = 'Light: pick a room next to you and see the rooms around it.';
export default [
  // --- Monsters ---
  { id: 'glowworm_swarm', name: 'Glowworm Swarm', kind: 'monster', set, qty: 2, swords: 1, dragon: true,
    text: `Defeat: +1 Gold. ${LIGHT}`, defeat: [{ gold: 1 }, { light: true }] },
  { id: 'shadow_stalker', name: 'Shadow Stalker', kind: 'monster', set, qty: 1, swords: 3,
    text: 'Arrive: each player adds 1 Clank!. Defeat: +3 Gold.', arrive: [{ allClank: 1 }], defeat: [{ gold: 3 }] },

  // --- Devices ---
  { id: 'monkey_tracks', name: 'Monkey Tracks', kind: 'device', set, qty: 1, cost: 2,
    text: 'Use: +1 Gold. Reveal the Monkey Shrine.', use: [{ gold: 1 }, { reveal: 'monkeyShrine' }] },

  // --- Companions and items ---
  { id: 'torch', name: 'Torch', kind: 'companion', tags: ['equipment'], set, qty: 2, cost: 2, points: 0,
    text: `+1 Boot. ${LIGHT}`, play: [{ boots: 1 }, { light: true }] },
  { id: 'lantern_bearer', name: 'Lantern Bearer', kind: 'companion', tags: ['companion'], set, qty: 1, cost: 4, points: 1,
    text: `+1 Skill. +1 Boot. ${LIGHT}`, play: [{ skill: 1, boots: 1 }, { light: true }] },
  { id: 'vault_chart', name: 'Vault Chart', kind: 'companion', tags: ['equipment'], set, qty: 1, cost: 3, points: 1,
    text: 'Draw a card. Reveal a room with an artifact.', play: [{ draw: 1 }, { reveal: 'artifact' }] },
  { id: 'wandering_cleric', name: 'Wandering Cleric', kind: 'companion', tags: ['companion'], set, qty: 1, cost: 3, points: 1,
    text: '+2 Skill. Reveal a Healing Fountain.', play: [{ skill: 2 }, { reveal: 'fountain' }] },
  { id: 'pedlar', name: 'Pedlar', kind: 'companion', tags: ['companion'], set, qty: 1, cost: 2, points: 1,
    text: '+1 Skill. +1 Gold. Reveal a Market, or +2 Gold if you know them all.', play: [{ skill: 1, gold: 1 }, { reveal: 'market', orGold: 2 }] },
];
