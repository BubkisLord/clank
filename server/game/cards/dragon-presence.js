// Dragon Presence add-on: cards for a game where a dragon token hunts the Depths by sound.
// Original cards for this port. The add-on switches Dragon Presence on by default.
const set = 'dragonPresence';
export default [
  // --- Monsters ---
  { id: 'dragon_whelp', name: 'Dragon Whelp', kind: 'monster', set, qty: 2, swords: 2, dragon: true,
    text: 'Defeat: +2 Gold. -1 Clank!', defeat: [{ gold: 2, clank: -1 }] },
  { id: 'wyrm_cultist', name: 'Wyrm Cultist', kind: 'monster', set, qty: 1, swords: 3, danger: true,
    text: 'Danger. Arrive: each player adds 1 Clank!. Defeat: +3 Gold.', arrive: [{ allClank: 1 }], defeat: [{ gold: 3 }] },

  // --- Devices ---
  { id: 'dragon_bell', name: 'Dragon Bell', kind: 'device', set, qty: 1, cost: 2,
    text: 'Use: each other player adds 2 Clank!.', use: [{ othersClank: 2 }] },

  // --- Companions, items and actions ---
  { id: 'smoke_bomb', name: 'Smoke Bomb', kind: 'companion', tags: ['action'], set, qty: 2, cost: 2, points: 0,
    text: '+1 Boot. -1 Clank!. The dragon loses your scent.', play: [{ boots: 1, clank: -1 }, { clearScent: true }] },
  { id: 'dragon_spotter', name: 'Dragon Spotter', kind: 'companion', tags: ['companion'], set, qty: 1, cost: 3, points: 1,
    text: "+1 Skill. +1 Boot. See the dragon's next move this turn.", play: [{ skill: 1, boots: 1 }, { flag: 'foreseeDragon' }] },
  { id: 'scale_cloak', name: 'Scale Cloak', kind: 'companion', tags: ['equipment'], set, qty: 1, cost: 5, points: 2,
    text: '+1 Boot. -2 Clank!. The dragon loses your scent.', play: [{ boots: 1, clank: -2 }, { clearScent: true }] },
];
