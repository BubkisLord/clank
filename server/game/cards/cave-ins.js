// Cave-ins add-on: cards for a dungeon whose tunnels collapse. Original cards for this port.
// The add-on switches the Cave-ins modifier on by default.
const set = 'caveIns';
export default [
  // --- Monsters ---
  { id: 'rock_grub', name: 'Rock Grub', kind: 'monster', set, qty: 2, swords: 2, dragon: true,
    text: 'Defeat: +2 Gold', defeat: [{ gold: 2 }] },
  { id: 'tremor', name: 'Tremor', kind: 'monster', set, qty: 1, swords: 3,
    text: 'Arrive: the dragon attacks. Defeat: +3 Gold.', arrive: [{ dragonAttack: true }], defeat: [{ gold: 3 }] },

  // --- Devices ---
  { id: 'support_beams', name: 'Support Beams', kind: 'device', set, qty: 1, cost: 2,
    text: 'Use: clear the rubble from collapsed tunnels next to your room. +1 Gold.', use: [{ gold: 1 }, { clearRubble: true }] },

  // --- Companions and items ---
  { id: 'shoring_crew', name: 'Shoring Crew', kind: 'companion', tags: ['companion'], set, qty: 2, cost: 3, points: 1,
    text: '+1 Skill. +1 Boot. Clear the rubble from collapsed tunnels next to your room.', play: [{ skill: 1, boots: 1 }, { clearRubble: true }] },
  { id: 'rubble_pick', name: 'Rubble Pick', kind: 'companion', tags: ['equipment'], set, qty: 2, cost: 2, points: 0,
    text: '+2 Swords. Clear the rubble from collapsed tunnels next to your room.', play: [{ swords: 2 }, { clearRubble: true }] },
];
