// Mine Carts add-on: cards for a dungeon with mine cart tracks. Original cards for this port.
// The add-on switches the Mine carts modifier on by default.
const set = 'mineCarts';
export default [
  // --- Monsters ---
  { id: 'runaway_cart', name: 'Runaway Cart', kind: 'monster', set, qty: 1, swords: 2,
    text: 'Arrive: each player adds 1 Clank!. Defeat: +1 Boot. +1 Gold.', arrive: [{ allClank: 1 }], defeat: [{ boots: 1, gold: 1 }] },

  // --- Devices ---
  { id: 'mine_lift', name: 'Mine Lift', kind: 'device', set, qty: 1, cost: 4,
    text: 'Use: Teleport. +2 Clank!', use: [{ teleport: 1, clank: 2 }] },

  // --- Companions, items, actions and gems ---
  { id: 'brakeman', name: 'Brakeman', kind: 'companion', tags: ['companion'], set, qty: 2, cost: 3, points: 1,
    text: '+1 Skill. +1 Boot. Mine cart rides make no Clank! this turn.', play: [{ skill: 1, boots: 1 }, { flag: 'quietCarts' }] },
  { id: 'axle_grease', name: 'Axle Grease', kind: 'companion', tags: ['action'], set, qty: 2, cost: 1, points: 0,
    text: '+1 Boot. Mine cart rides make no Clank! this turn.', play: [{ boots: 1 }, { flag: 'quietCarts' }] },
  { id: 'raw_ore', name: 'Raw Ore', kind: 'companion', tags: ['gem'], set, qty: 2, cost: 3, points: 2, dragon: true,
    text: '+1 Gold. Acquire: +2 Clank!', play: [{ gold: 1 }], acquire: [{ clank: 2 }] },
];
