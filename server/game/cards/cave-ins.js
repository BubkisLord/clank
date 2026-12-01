// Cave-ins add-on: cards for a dungeon whose tunnels collapse. Original cards for this port.
// The add-on switches the Cave-ins modifier on by default.
const set = 'caveIns';
export default [
  // --- Monsters ---
  { id: 'rock_grub', name: 'Rock Grub', kind: 'monster', set, qty: 2, swords: 2, dragon: true,
    text: 'Defeat: +2 Gold', defeat: [{ gold: 2 }] },
  { id: 'tunnel_wyrm', name: 'Tunnel Wyrm', kind: 'monster', set, qty: 2, swords: 3, dragon: true,
    text: 'Defeat: +2 Gold. The oldest collapsed tunnel in the dungeon opens again.', defeat: [{ gold: 2 }, { reopenRubble: true }] },
  { id: 'tremor', name: 'Tremor', kind: 'monster', set, qty: 1, swords: 3,
    text: 'Arrive: a tunnel in the Depths caves in. Defeat: +3 Gold.', arrive: [{ caveIn: true }], defeat: [{ gold: 3 }] },

  // --- Devices ---
  { id: 'explosives', name: 'Explosives', kind: 'device', set, qty: 2, cost: 3, where: 'depths',
    text: 'Use only in the Depths. Use: +3 Gold. +2 Clank!. Pick a Depths tunnel from your room: it caves in.', use: [{ gold: 3, clank: 2 }, { blastTunnel: true }] },
  { id: 'demolition_charge', name: 'Demolition Charge', kind: 'device', set, qty: 1, cost: 4,
    text: 'Use: +2 Clank!. Pick two neighbouring rooms anywhere: the tunnel between them caves in.', use: [{ clank: 2 }, { collapseAnywhere: true }] },
  { id: 'enrage', name: 'Enrage', kind: 'device', set, qty: 1, cost: 2,
    text: 'Use: +2 Clank!. Move the Dragon marker up 1. Two tunnels in the Depths cave in.', use: [{ clank: 2, rage: 1 }, { caveIn: true }, { caveIn: true }] },
  { id: 'hidden_crawlway', name: 'Hidden Crawlway', kind: 'device', set, qty: 1, cost: 3, where: 'depths',
    text: 'Use only in the Depths. Use: clear the rubble from collapsed tunnels next to your room. Teleport.', use: [{ clearRubble: true }, { teleport: 1 }] },
  { id: 'support_beams', name: 'Support Beams', kind: 'device', set, qty: 1, cost: 2,
    text: 'Use: clear the rubble from collapsed tunnels next to your room. +1 Gold.', use: [{ gold: 1 }, { clearRubble: true }] },

  // --- Companions and items ---
  { id: 'shoring_crew', name: 'Shoring Crew', kind: 'companion', tags: ['companion'], set, qty: 2, cost: 3, points: 1,
    text: '+1 Skill. +1 Boot. Clear the rubble from collapsed tunnels next to your room.', play: [{ skill: 1, boots: 1 }, { clearRubble: true }] },
  { id: 'salvager', name: 'Salvager', kind: 'companion', tags: ['companion'], set, qty: 2, cost: 3, points: 1,
    text: '+1 Skill. +1 Gold for each collapsed tunnel in the dungeon.', play: [{ skill: 1 }, { goldPerRubble: true }] },
  { id: 'sapper', name: 'Sapper', kind: 'companion', tags: ['companion'], set, qty: 1, cost: 5, points: 2,
    text: '+2 Swords. Choose one: pick a Depths tunnel from your room to cave in and +2 Gold, or clear the rubble from collapsed tunnels next to your room and +1 Boot.',
    play: [{ swords: 2 }, { choose: [{ label: 'Cave in a tunnel from here, +2 Gold', effects: [{ blastTunnel: true }, { gold: 2 }] }, { label: 'Clear the rubble here, +1 Boot', effects: [{ clearRubble: true }, { boots: 1 }] }] }] },
  { id: 'mole_gloves', name: 'Mole Gloves', kind: 'companion', tags: ['equipment'], set, qty: 2, cost: 4, points: 1,
    text: '+1 Boot. This turn you may dig through collapsed tunnels: 1 extra Boot each, and the tunnel is cleared.', play: [{ boots: 1 }, { flag: 'digThrough' }] },
  { id: 'canary_cage', name: 'Canary in a Cage', kind: 'companion', tags: ['equipment'], set, qty: 2, cost: 2, points: 0,
    text: '+1 Skill. Choose one: -1 Clank!, or clear the rubble from collapsed tunnels next to your room.',
    play: [{ skill: 1 }, { choose: [{ label: '-1 Clank!', effects: [{ clank: -1 }] }, { label: 'Clear the rubble here', effects: [{ clearRubble: true }] }] }] },
  { id: 'rubble_pick', name: 'Rubble Pick', kind: 'companion', tags: ['equipment'], set, qty: 2, cost: 2, points: 0,
    text: '+2 Swords. Clear the rubble from collapsed tunnels next to your room.', play: [{ swords: 2 }, { clearRubble: true }] },
];
