// Middle-earth: a full dungeon deck themed on The Hobbit and The Lord of the Rings. Original cards for this port.
// 25 monsters, 12 devices, 10 gems, 25 items (5 One Rings), 20 actions and 38 companions: 130 cards (the base deck has 106).
//
// The dungeon's own dragon plays Smaug, so he is not a card; Bard, the Black Arrow, the Arkenstone and
// Smaug's Hoard refer to him. Many cards work together:
//   Elrond reforges the Shards of Narsil into Andúril; Strider is stronger with Andúril.
//   Defeating the Balrog collapses a tunnel and brings Gandalf the Grey back as Gandalf the White.
//   The One Ring helps Frodo, Gollum and Riddles in the Dark; destroying it at the Cracks of Doom is worth 15 points.
//   Sam follows Frodo, Legolas and Gimli egg each other on, Boromir blows the Horn of Gondor, Faramir follows Boromir,
//   Bard looses the Black Arrow, Thorin covets the Arkenstone, Orcrist answers to Thorin, Arwen to Strider.
//   The Nazgûl and the Witch-king are Undying (back into the dungeon deck) unless Éowyn or Glorfindel is in play;
//   the Witch-king leaves a Morgul Wound that Athelas or Strider can trash. Treebeard topples Saruman, Thorin avenges himself on Azog,
//   Théoden casts out Wormtongue and rides with Éowyn, Tauriel follows Legolas, Thranduil counts Elves. Fellowship and Thorin's Company count cards by trait.
// Andúril, Gandalf the White and the Morgul Wound are not in the dungeon deck (see FORGED): only those cards hand them out.
const set = 'middleEarth';
const companion = (o) => ({ kind: 'companion', tags: ['companion'], set, ...o });
const item = (o) => ({ kind: 'companion', tags: ['equipment'], set, ...o });
const action = (o) => ({ kind: 'companion', tags: ['action'], set, ...o });
const monster = (o) => ({ kind: 'monster', set, ...o });
const device = (o) => ({ kind: 'device', set, ...o });
const gem = (id, name, qty, cost, extra = {}) => ({
  id, name, kind: 'companion', tags: ['gem'], set, qty, cost, points: cost, dragon: true,
  text: 'Draw a card. Acquire: +2 Clank!', play: [{ draw: 1 }], acquire: [{ clank: 2 }], ...extra,
});
const fellowship = { when: { otherCompanion: true }, effects: [{ draw: 1 }] }; // Thorin's company: stronger together

export default [
  // --- Monsters ---
  monster({ id: 'misty_goblin', name: 'Goblin of the Misty Mountains', qty: 3, swords: 1, dragon: true, danger: true, text: 'Danger. Defeat: +1 Skill', defeat: [{ skill: 1 }] }),
  monster({ id: 'crebain', name: 'Crebain', qty: 2, swords: 1, text: 'Arrive: each player adds 1 Clank!. Defeat: +1 Boot', arrive: [{ allClank: 1 }], defeat: [{ boots: 1 }] }),
  monster({ id: 'moria_orc', name: 'Orc of Moria', qty: 3, swords: 2, dragon: true, text: 'Defeat: +3 Gold', defeat: [{ gold: 3 }] }),
  monster({ id: 'warg', name: 'Warg', qty: 2, swords: 2, dragon: true, text: 'Defeat: +2 Gold. +1 Boot', defeat: [{ gold: 2, boots: 1 }] }),
  monster({ id: 'mirkwood_spider', name: 'Spider of Mirkwood', qty: 2, swords: 2, danger: true, text: 'Danger. Defeat: +1 Gold. Draw a card', defeat: [{ gold: 1, draw: 1 }] }),
  monster({ id: 'uruk_hai', name: 'Uruk-hai', qty: 2, swords: 3, dragon: true, text: 'Defeat: +4 Gold', defeat: [{ gold: 4 }] }),
  monster({ id: 'stone_trolls', name: 'Bert, Tom and William', qty: 1, swords: 3, dragon: true, text: 'Defeat: +5 Gold', defeat: [{ gold: 5 }] }),
  monster({ id: 'watcher_in_the_water', name: 'Watcher in the Water', qty: 1, swords: 3,
    text: 'Arrive: each player adds 2 Clank!. Defeat: +2 Skill. +2 Gold', arrive: [{ allClank: 2 }], defeat: [{ skill: 2, gold: 2 }] }),
  monster({ id: 'nazgul', name: 'Nazgûl', qty: 3, swords: 4, danger: true,
    text: 'Danger. Arrive: each player adds 1 Clank!. Defeat: +4 Gold. Undying.', arrive: [{ allClank: 1 }], defeat: [{ gold: 4 }, { undying: true }] }),
  monster({ id: 'witch_king', name: 'The Witch-king of Angmar', qty: 1, swords: 5, danger: true,
    text: 'Danger. Arrive: each player adds 2 Clank!. Defeat: +6 Gold. You gain a Morgul Wound. Undying.',
    arrive: [{ allClank: 2 }], defeat: [{ gold: 6 }, { gainCard: 'morgul_wound' }, { undying: true }] }),
  monster({ id: 'mouth_of_sauron', name: 'The Mouth of Sauron', qty: 1, swords: 3,
    text: 'Arrive: each player adds 1 Clank!. Defeat: +3 Gold. -2 Clank!', arrive: [{ allClank: 1 }], defeat: [{ gold: 3, clank: -2 }] }),
  monster({ id: 'azog', name: 'Azog the Defiler', qty: 1, swords: 4, dragon: true,
    text: 'Defeat: +4 Gold. If Thorin Oakenshield is in your play area, +3 points.',
    defeat: [{ gold: 4 }, { when: { inPlay: 'thorin' }, effects: [{ score: 3 }] }] }),
  monster({ id: 'saruman', name: 'Saruman of Many Colours', qty: 1, swords: 5, danger: true,
    text: 'Danger. Arrive: each player adds 2 Clank!. Defeat: +4 Gold. +2 Skill. If Treebeard is in your play area, +5 points.',
    arrive: [{ allClank: 2 }], defeat: [{ gold: 4, skill: 2 }, { when: { inPlay: 'treebeard' }, effects: [{ score: 5 }] }] }),
  monster({ id: 'shelob', name: 'Shelob', qty: 1, swords: 4, dragon: true, where: 'depths',
    text: 'Fight only in the Depths. Defeat: +3 Gold. Draw 2 cards', defeat: [{ gold: 3, draw: 2 }] }),
  monster({ id: 'balrog', name: 'The Balrog', qty: 1, swords: 5, dragon: true, danger: true, where: 'depths',
    text: 'Danger. Fight only in the Depths. Defeat: +5 Gold. Draw a card. A tunnel in the Depths caves in. If Gandalf the Grey is in your play area or discard pile, he returns as Gandalf the White.',
    defeat: [{ gold: 5, draw: 1 }, { caveIn: true }, { transform: { from: 'gandalf_the_grey', to: 'gandalf_the_white', zones: ['playArea', 'discard'] } }] }),

  // --- Devices ---
  device({ id: 'great_eagles', name: 'The Great Eagles', qty: 2, cost: 4, text: 'Use: Teleport.', use: [{ teleport: 1 }] }),
  device({ id: 'prancing_pony', name: 'The Prancing Pony', qty: 2, cost: 2,
    text: 'Arrive: return up to 3 set-aside dragon cubes to the bag. Use: +1 Gold or heal 1.', arrive: [{ returnDragonCubes: 3 }],
    use: [{ choose: [{ label: '+1 Gold', effects: [{ gold: 1 }] }, { label: 'Heal 1', effects: [{ heal: 1 }] }] }] }),
  device({ id: 'ponies_of_bree', name: 'Ponies of Bree', qty: 2, cost: 3, text: 'Use: +2 Boots.', use: [{ boots: 2 }] }),
  device({ id: 'mirror_of_galadriel', name: 'Mirror of Galadriel', qty: 1, cost: 4, text: 'Use: draw a card. Look at the top 3 dungeon cards: one replaces a Dungeon Row card, the rest go to the bottom.', use: [{ draw: 1 }, { scryDungeon: 3 }] }),
  device({ id: 'palantir', name: 'Palantír', qty: 1, cost: 3, dragon: true, text: 'Use: +2 Clank!. Look at the top 4 dungeon cards: one replaces a Dungeon Row card, the rest go to the bottom.', use: [{ clank: 2 }, { scryDungeon: 4 }] }),
  device({ id: 'smaugs_hoard', name: "Smaug's Hoard", qty: 1, cost: 3, dragon: true, where: 'depths', text: 'Use only in the Depths. Use: +5 Gold. +3 Clank!', use: [{ gold: 5, clank: 3 }] }),
  device({ id: 'cracks_of_doom', name: 'The Cracks of Doom', qty: 1, cost: 3, where: 'depths',
    text: 'Use only in the Depths. Use: +1 Gold. If The One Ring is in your play area or discard pile, destroy it (trash it) for +15 points.',
    use: [{ gold: 1 }, { when: { inPlayOrDiscard: 'one_ring' }, effects: [{ trash: { from: ['playArea', 'discard'], match: 'one_ring' } }, { score: 15 }] }] }),
  device({ id: 'black_arrow', name: 'The Black Arrow', qty: 1, cost: 3,
    text: 'Use: +2 Swords. Move the Dragon marker down 1. If Bard the Bowman is in your play area this turn, move it down 1 more.',
    use: [{ swords: 2, rage: -1 }, { when: { inPlay: 'bard' }, effects: [{ rage: -1 }] }] }),
  device({ id: 'beacons_of_gondor', name: 'The Beacons of Gondor', qty: 1, cost: 2, text: 'Use: each other player adds 2 Clank!.', use: [{ othersClank: 2 }] }),

  // --- Gems ---
  gem('mithril', 'Mithril', 3, 4),
  gem('gems_of_lasgalen', 'White Gems of Lasgalen', 2, 5),
  gem('elfstone', 'Elfstone', 2, 6),
  gem('evenstar', 'Evenstar', 1, 5, { points: 4, text: 'Draw a card. Acquire: +2 Clank!. Heal 1.', acquire: [{ clank: 2, heal: 1 }] }),
  gem('arkenstone', 'The Arkenstone', 1, 8, { text: 'Draw a card. Acquire: +2 Clank!. Move the Dragon marker up 1. At game end: +5 points if you have Thorin Oakenshield.', acquire: [{ clank: 2, rage: 1 }], endScore: { withCard: 'thorin', points: 5 } }),
  gem('necklace_of_girion', 'Necklace of Girion', 1, 5, { points: 0, where: 'depths', endScore: { mastery: true, points: 10 },
    text: 'Acquire only in the Depths. Draw a card. Acquire: +2 Clank!. At game end: +10 points if you have a Mastery token.' }),

  // --- Items ---
  item({ id: 'shards_of_narsil', name: 'Shards of Narsil', qty: 1, cost: 2, points: 1, text: '+1 Skill. +1 Sword. (Elrond can reforge this blade.)', play: [{ skill: 1, swords: 1 }] }),
  item({ id: 'sting', name: 'Sting', qty: 1, cost: 3, points: 2, text: '+1 Skill. +2 Swords', play: [{ skill: 1, swords: 2 }] }),
  item({ id: 'glamdring', name: 'Glamdring', qty: 1, cost: 5, points: 2, text: '+1 Skill. +3 Swords', play: [{ skill: 1, swords: 3 }] }),
  item({ id: 'orcrist', name: 'Orcrist', qty: 1, cost: 4, points: 2, text: '+1 Skill. +2 Swords. If Thorin Oakenshield is in your play area, +2 Swords.',
    play: [{ skill: 1, swords: 2 }, { when: { inPlay: 'thorin' }, effects: [{ swords: 2 }] }] }),
  item({ id: 'mithril_shirt', name: 'Mithril Shirt', qty: 1, cost: 5, points: 3, text: '+1 Skill. +1 Sword. Acquire: heal 2. At game end: +3 points if you have Bilbo Baggins.', play: [{ skill: 1, swords: 1 }], acquire: [{ heal: 2 }], endScore: { withCard: 'bilbo', points: 3 } }),
  item({ id: 'one_ring', tags: ['equipment', 'ring'], name: 'The One Ring', qty: 5, cost: 5, points: 0, arrive: [{ transformDungeon: { from: 'one_ring', to: 'lure_of_the_ring' } }],
    text: 'In the Depths +3 Boots, else -1 Boot. -3 Clank!. Ignore tunnel monsters this turn. One of your other non-starting cards becomes a Burgle. Acquire: Dragon marker up 1. Arrive: other Rings in the dungeon become Lures.',
    play: [{ if: { inDepths: true }, then: [{ boots: 3 }], else: [{ boots: -1 }] }, { clank: -3 }, { flag: 'ignoreMonsterTunnels' }, { replaceWith: 'burgle' }], acquire: [{ rage: 1 }] }),
  item({ id: 'lorien_cloak', name: 'Cloak of Lórien', qty: 2, cost: 4, points: 1, text: '+1 Skill. +1 Boot. -2 Clank!. Draw a card.', play: [{ skill: 1, boots: 1, clank: -2, draw: 1 }] }),
  item({ id: 'lembas', name: 'Lembas', qty: 2, cost: 3, points: 0, text: '+2 Boots. Discard a card to heal 1.', play: [{ boots: 2 }, { discardThen: [{ heal: 1 }] }] }),
  item({ id: 'phial_of_galadriel', name: 'Phial of Galadriel', qty: 1, cost: 4, points: 2, text: '+2 Skill. -2 Clank!. Ignore monsters in tunnels this turn.',
    play: [{ skill: 2, clank: -2 }, { flag: 'ignoreMonsterTunnels' }] }),
  item({ id: 'galadhrim_bow', name: 'Bow of the Galadhrim', qty: 1, cost: 4, points: 2, text: '+2 Swords. Draw a card.', play: [{ swords: 2, draw: 1 }] }),
  item({ id: 'pipe_weed', name: 'Longbottom Leaf', qty: 2, cost: 2, points: 0, text: '+1 Skill. -1 Clank!. Draw a card.', play: [{ skill: 1, clank: -1, draw: 1 }] }),
  item({ id: 'horn_of_gondor', name: 'Horn of Gondor', qty: 1, cost: 3, points: 1, text: '+2 Swords. +2 Clank!. If you have another companion in your play area, draw a card.',
    play: [{ swords: 2, clank: 2 }, fellowship] }),
  item({ id: 'thrors_map', name: "Thrór's Map", qty: 1, cost: 5, points: 1, text: '+3 Gold. If you have an Artifact, Teleport.',
    play: [{ gold: 3 }, { when: { has: 'artifact' }, effects: [{ teleport: 1 }] }] }),
  item({ id: 'elven_rope', name: 'Elven Rope', qty: 2, cost: 2, points: 1, text: '+1 Skill. +1 Boot', play: [{ skill: 1, boots: 1 }] }),
  item({ id: 'athelas', name: 'Athelas', qty: 1, cost: 3, points: 0, text: '+2 Skill. You may trash a Morgul Wound.',
    play: [{ skill: 2 }, { trash: { from: ['hand', 'playArea', 'discard'], match: 'morgul_wound', optional: true } }] }),
  item({ id: 'barrow_blade', name: 'Barrow-blade', qty: 2, cost: 2, points: 1, text: '+2 Swords', play: [{ swords: 2 }] }),

  // --- Actions ---
  action({ id: 'fly_you_fools', name: 'Fly, You Fools!', qty: 2, cost: 3, points: 0, text: '+2 Boots. +2 Clank!. Put a card from your discard pile on top of your deck.',
    play: [{ boots: 2, clank: 2 }, { topOfDeck: true }] }),
  action({ id: 'second_breakfast', name: 'Second Breakfast', qty: 2, cost: 2, points: 0, text: '+1 Skill. Discard a card to draw two cards.', play: [{ skill: 1 }, { discardThen: [{ draw: 2 }] }] }),
  action({ id: 'riddles_in_the_dark', name: 'Riddles in the Dark', qty: 1, cost: 2, points: 0, text: '+1 Skill. Draw a card. If The One Ring is in your play area or discard pile, +2 Skill.',
    play: [{ skill: 1, draw: 1 }, { when: { inPlayOrDiscard: 'one_ring' }, effects: [{ skill: 2 }] }] }),
  action({ id: 'lore_of_rivendell', name: 'Lore of Rivendell', qty: 2, cost: 3, points: 0, text: '+2 Skill. -1 Clank!', play: [{ skill: 2, clank: -1 }] }),
  action({ id: 'get_off_the_road', name: 'Get Off the Road!', qty: 2, cost: 3, points: 0, text: '+2 Boots. -2 Clank!', play: [{ boots: 2, clank: -2 }] }),
  action({ id: 'speak_friend', name: 'Speak, Friend, and Enter', qty: 1, cost: 2, points: 0, text: '+1 Skill. +1 Boot. Ignore monsters in tunnels this turn.',
    play: [{ skill: 1, boots: 1 }, { flag: 'ignoreMonsterTunnels' }] }),
  action({ id: 'council_of_elrond', name: 'The Council of Elrond', qty: 1, cost: 5, points: 0, text: '+1 Skill. Acquire a Companion costing 5 or less from the Dungeon Row for free.',
    play: [{ skill: 1 }, { freeAcquire: { max: 5, tag: 'companion' } }] }),
  action({ id: 'ride_of_the_rohirrim', name: 'Ride of the Rohirrim', qty: 1, cost: 5, points: 0, text: '+2 Swords. +2 Boots. If you have another companion in your play area, draw a card.',
    play: [{ swords: 2, boots: 2 }, fellowship] }),
  action({ id: 'fellowship_of_the_ring', name: 'The Fellowship of the Ring', qty: 1, cost: 3, points: 0, text: '+1 Skill for each companion in your play area.',
    play: [{ perTag: { tag: 'companion', effects: [{ skill: 1 }] } }] }),
  action({ id: 'thorins_company', name: "Thorin's Company", qty: 1, cost: 3, points: 0, text: '+1 Skill. +1 Gold for each Dwarf in your play area.',
    play: [{ skill: 1 }, { perTag: { tag: 'dwarf', effects: [{ gold: 1 }] } }] }),
  action({ id: 'misty_mountains_song', name: 'Far Over the Misty Mountains', qty: 2, cost: 2, points: 0, text: '+1 Boot. For each Clank! you make this turn (including before playing this), +1 Skill.',
    play: [{ boots: 1 }, { skillPerClank: true }] }),
  action({ id: 'barrels_out_of_bond', name: 'Barrels Out of Bond', qty: 2, cost: 2, points: 0, text: '+1 Skill. +1 Boot. -2 Clank!', play: [{ skill: 1, boots: 1, clank: -2 }] }),
  action({ id: 'durins_day', name: "Durin's Day", qty: 1, cost: 4, points: 0, text: '+1 Skill. Take a Secret from an adjacent room.', play: [{ skill: 1 }, { takeAdjacentSecret: true }] }),
  action({ id: 'you_shall_not_pass', name: 'You Shall Not Pass!', qty: 1, cost: 4, points: 0, text: '+3 Swords. If Gandalf the Grey is in your play area, +2 Swords.',
    play: [{ swords: 3 }, { when: { inPlay: 'gandalf_the_grey' }, effects: [{ swords: 2 }] }] }),

  // --- Companions: the Fellowship ---
  companion({ id: 'frodo', tags: ['companion', 'hobbit'], name: 'Frodo Baggins', qty: 1, cost: 4, points: 2, text: '+1 Skill. +1 Boot. -1 Clank!. If The One Ring is in your play area, draw 2 cards.',
    play: [{ skill: 1, boots: 1, clank: -1 }, { when: { inPlay: 'one_ring' }, effects: [{ draw: 2 }] }] }),
  companion({ id: 'samwise', tags: ['companion', 'hobbit'], name: 'Samwise Gamgee', qty: 1, cost: 3, points: 2, text: '+1 Skill. +1 Sword. If Frodo Baggins is in your play area, heal 1 and draw a card.',
    play: [{ skill: 1, swords: 1 }, { when: { inPlay: 'frodo' }, effects: [{ heal: 1, draw: 1 }] }] }),
  companion({ id: 'shire_hobbits', tags: ['companion', 'hobbit'], name: 'Hobbits of the Shire', qty: 2, cost: 2, points: 1, text: '+1 Skill. +1 Skill for each other Hobbit in your play area.',
    play: [{ skill: 1 }, { perTag: { tag: 'hobbit', effects: [{ skill: 1 }] } }] }),
  companion({ id: 'merry', tags: ['companion', 'hobbit'], name: 'Merry Brandybuck', qty: 1, cost: 2, points: 1, text: '+1 Skill. +1 Gold. If Pippin is in your play area, draw a card.',
    play: [{ skill: 1, gold: 1 }, { when: { inPlay: 'pippin' }, effects: [{ draw: 1 }] }] }),
  companion({ id: 'pippin', tags: ['companion', 'hobbit'], name: 'Pippin Took', qty: 1, cost: 2, points: 1, text: '+1 Skill. +1 Boot. If Merry is in your play area, draw a card.',
    play: [{ skill: 1, boots: 1 }, { when: { inPlay: 'merry' }, effects: [{ draw: 1 }] }] }),
  companion({ id: 'gandalf_the_grey', name: 'Gandalf the Grey', qty: 1, cost: 6, points: 2, text: '+2 Skill. +1 Sword. Choose one: Teleport, or draw a card.',
    play: [{ skill: 2, swords: 1 }, { choose: [{ label: 'Teleport', effects: [{ teleport: 1 }] }, { label: 'Draw a card', effects: [{ draw: 1 }] }] }] }),
  companion({ id: 'strider', name: 'Strider', qty: 1, cost: 5, points: 2, text: '+2 Skill. +2 Swords. You may trash a Morgul Wound. If Andúril or the Shards of Narsil are in your play area, +1 Boot and draw 2 cards.',
    play: [{ skill: 2, swords: 2 }, { trash: { from: ['hand', 'playArea', 'discard'], match: 'morgul_wound', optional: true } }, { if: { inPlay: 'anduril' }, then: [{ boots: 1, draw: 2 }], else: [{ when: { inPlay: 'shards_of_narsil' }, effects: [{ boots: 1, draw: 2 }] }] }] }),
  companion({ id: 'legolas', tags: ['companion', 'elf'], name: 'Legolas', qty: 1, cost: 4, points: 2, text: '+2 Swords. +1 Boot. If Gimli is in your play area, +2 Swords.',
    play: [{ swords: 2, boots: 1 }, { when: { inPlay: 'gimli' }, effects: [{ swords: 2 }] }] }),
  companion({ id: 'gimli', tags: ['companion', 'dwarf'], name: 'Gimli', qty: 1, cost: 4, points: 2, text: '+1 Skill. +2 Swords. If Legolas is in your play area, +2 Swords.',
    play: [{ skill: 1, swords: 2 }, { when: { inPlay: 'legolas' }, effects: [{ swords: 2 }] }] }),
  companion({ id: 'boromir', name: 'Boromir', qty: 1, cost: 4, points: 1, text: '+3 Swords. +1 Clank!. If the Horn of Gondor is in your play area, draw a card.',
    play: [{ swords: 3, clank: 1 }, { when: { inPlay: 'horn_of_gondor' }, effects: [{ draw: 1 }] }] }),

  // --- Companions: There and Back Again ---
  companion({ id: 'bilbo', tags: ['companion', 'hobbit'], name: 'Bilbo Baggins', qty: 1, cost: 3, points: 2, text: '+2 Skill. -1 Clank!. You may trash a Burgle.',
    play: [{ skill: 2, clank: -1 }, { trash: { from: ['hand', 'playArea', 'discard'], match: 'burgle', optional: true } }] }),
  companion({ id: 'thorin', tags: ['companion', 'dwarf'], name: 'Thorin Oakenshield', qty: 1, cost: 6, points: 3, text: '+2 Skill. +2 Swords. If The Arkenstone is in your play area or discard pile, +3 Gold.',
    play: [{ skill: 2, swords: 2 }, { when: { inPlayOrDiscard: 'arkenstone' }, effects: [{ gold: 3 }] }] }),
  companion({ id: 'balin', tags: ['companion', 'dwarf'], name: 'Balin', qty: 1, cost: 3, points: 1, text: '+2 Skill. If you have another companion in your play area, draw a card.', play: [{ skill: 2 }, fellowship] }),
  companion({ id: 'dwalin', tags: ['companion', 'dwarf'], name: 'Dwalin', qty: 1, cost: 2, points: 1, text: '+2 Swords. If you have another companion in your play area, draw a card.', play: [{ swords: 2 }, fellowship] }),
  companion({ id: 'fili_and_kili', tags: ['companion', 'dwarf'], name: 'Fíli and Kíli', qty: 1, cost: 3, points: 1, text: '+1 Skill. +2 Boots. If you have another companion in your play area, draw a card.', play: [{ skill: 1, boots: 2 }, fellowship] }),
  companion({ id: 'bofur', tags: ['companion', 'dwarf'], name: 'Bofur', qty: 1, cost: 2, points: 1, text: '+2 Gold. If you have another companion in your play area, draw a card.', play: [{ gold: 2 }, fellowship] }),
  companion({ id: 'bombur', tags: ['companion', 'dwarf'], name: 'Bombur', qty: 1, cost: 1, points: 1, text: '+2 Swords. +1 Clank!. If you have another companion in your play area, draw a card.', play: [{ swords: 2, clank: 1 }, fellowship] }),
  companion({ id: 'oin', tags: ['companion', 'dwarf'], name: 'Óin', qty: 1, cost: 2, points: 1, text: '+1 Skill. Discard a card to heal 1.', play: [{ skill: 1 }, { discardThen: [{ heal: 1 }] }] }),
  companion({ id: 'beorn', name: 'Beorn', qty: 1, cost: 5, points: 2, text: '+1 Skill. Choose one: +4 Swords, or +2 Boots.',
    play: [{ skill: 1 }, { choose: [{ label: '+4 Swords', effects: [{ swords: 4 }] }, { label: '+2 Boots', effects: [{ boots: 2 }] }] }] }),
  companion({ id: 'bard', name: 'Bard the Bowman', qty: 1, cost: 4, points: 2, text: '+2 Skill. +2 Swords. (The Black Arrow flies truer with him in play.)',
    play: [{ skill: 2, swords: 2 }] }),
  companion({ id: 'radagast', name: 'Radagast the Brown', qty: 1, cost: 3, points: 1, text: '+2 Skill. Replace a card in the Dungeon Row.', play: [{ skill: 2 }, { replaceRow: true }] }),

  // --- Companions: the wise, and the not so wise ---
  companion({ id: 'elrond', tags: ['companion', 'elf'], name: 'Elrond', qty: 1, cost: 5, points: 2, text: '+3 Skill. The Shards of Narsil (hand, play area or discard pile) are reforged into Andúril.',
    play: [{ skill: 3 }, { transform: { from: 'shards_of_narsil', to: 'anduril' } }] }),
  companion({ id: 'galadriel', tags: ['companion', 'elf'], name: 'Galadriel', qty: 1, cost: 6, points: 3, text: '+3 Skill. Choose one: heal 1, or draw a card.',
    play: [{ skill: 3 }, { choose: [{ label: 'Heal 1', effects: [{ heal: 1 }] }, { label: 'Draw a card', effects: [{ draw: 1 }] }] }] }),
  companion({ id: 'arwen', tags: ['companion', 'elf'], name: 'Arwen', qty: 1, cost: 4, points: 2, text: '+2 Skill. +1 Boot. If Strider is in your play area, heal 1.',
    play: [{ skill: 2, boots: 1 }, { when: { inPlay: 'strider' }, effects: [{ heal: 1 }] }] }),
  companion({ id: 'eowyn', name: 'Éowyn', qty: 1, cost: 4, points: 1, text: '+2 Swords. +1 Boot. Undying monsters you defeat this turn are slain for good.',
    play: [{ swords: 2, boots: 1 }, { flag: 'slayUndying' }] }),
  companion({ id: 'glorfindel', tags: ['companion', 'elf'], name: 'Glorfindel', qty: 1, cost: 5, points: 2, text: '+2 Skill. +2 Swords. Undying monsters you defeat this turn are slain for good.',
    play: [{ skill: 2, swords: 2 }, { flag: 'slayUndying' }] }),
  companion({ id: 'shadowfax', name: 'Shadowfax', qty: 1, cost: 4, points: 1, text: '+2 Boots. Put a card from your discard pile on top of your deck.',
    play: [{ boots: 2 }, { topOfDeck: true }] }),
  companion({ id: 'faramir', name: 'Faramir', qty: 1, cost: 3, points: 1, text: '+1 Skill. +2 Swords. If Boromir is in your play area, draw a card.',
    play: [{ skill: 1, swords: 2 }, { when: { inPlay: 'boromir' }, effects: [{ draw: 1 }] }] }),
  companion({ id: 'treebeard', name: 'Treebeard', qty: 1, cost: 5, points: 2, text: '+1 Skill. +2 Swords. Clear the rubble from collapsed tunnels next to your room.',
    play: [{ skill: 1, swords: 2 }, { clearRubble: true }] }),
  companion({ id: 'tom_bombadil', name: 'Tom Bombadil', qty: 1, cost: 4, points: 2, text: '+2 Skill. -2 Clank!. Return up to 3 set-aside dragon cubes to the bag.',
    play: [{ skill: 2, clank: -2 }, { returnDragonCubes: 3 }] }),
  companion({ id: 'gollum', name: 'Gollum', qty: 1, cost: 2, points: 0, text: '+1 Boot. +1 Clank!. Acquire a Lure of the Ring from the Dungeon Row for free. If The One Ring is in your play area or discard pile, Teleport.',
    play: [{ boots: 1, clank: 1 }, { freeAcquire: { max: 20, match: 'lure_of_the_ring' } }, { when: { inPlayOrDiscard: 'one_ring' }, effects: [{ teleport: 1 }] }] }),
  companion({ id: 'theoden', name: 'Théoden', qty: 1, cost: 5, points: 2, text: '+2 Skill. +2 Swords. You may trash a Gríma Wormtongue. If Éowyn is in your play area, draw a card.',
    play: [{ skill: 2, swords: 2 }, { trash: { from: ['hand', 'playArea', 'discard'], match: 'wormtongue', optional: true } }, { when: { inPlay: 'eowyn' }, effects: [{ draw: 1 }] }] }),
  companion({ id: 'eomer', name: 'Éomer', qty: 1, cost: 4, points: 1, text: '+2 Swords. +2 Boots.', play: [{ swords: 2, boots: 2 }] }),
  companion({ id: 'denethor', name: 'Denethor', qty: 1, cost: 3, points: 0, text: '+3 Gold. +2 Clank!', play: [{ gold: 3, clank: 2 }] }),
  companion({ id: 'thranduil', tags: ['companion', 'elf'], name: 'Thranduil', qty: 1, cost: 4, points: 1, text: '+2 Gold. +1 Gold for each other Elf in your play area.',
    play: [{ gold: 2 }, { perTag: { tag: 'elf', effects: [{ gold: 1 }] } }] }),
  companion({ id: 'tauriel', tags: ['companion', 'elf'], name: 'Tauriel', qty: 1, cost: 3, points: 1, text: '+2 Swords. +1 Boot. If Legolas is in your play area, draw a card.',
    play: [{ swords: 2, boots: 1 }, { when: { inPlay: 'legolas' }, effects: [{ draw: 1 }] }] }),
  companion({ id: 'wormtongue', name: 'Gríma Wormtongue', qty: 1, cost: 3, points: 0, text: '+2 Skill. Each other player adds 1 Clank!.', play: [{ skill: 2 }, { othersClank: 1 }] }),
];

// Cards that never sit in the dungeon deck: other cards turn into them, or give them to you (see the transform and gainCard effects).
export const FORGED = [
  device({ id: 'lure_of_the_ring', name: 'Lure of the Ring', qty: 1, cost: 4, forged: true,
    text: 'Use: steal The One Ring from a thief in your room or a room next to it.', use: [{ stealCard: 'one_ring' }] }),
  { id: 'morgul_wound', name: 'Morgul Wound', kind: 'companion', tags: [], set, qty: 1, cost: 0, points: -1, forged: true, text: '+1 Clank!', play: [{ clank: 1 }] },
  item({ id: 'anduril', name: 'Andúril', qty: 1, cost: 7, points: 4, forged: true, text: '+2 Skill. +3 Swords. Draw a card.', play: [{ skill: 2, swords: 3, draw: 1 }] }),
  companion({ id: 'gandalf_the_white', name: 'Gandalf the White', qty: 1, cost: 8, points: 4, forged: true, text: '+3 Skill. +2 Swords. Teleport. Draw a card.',
    play: [{ skill: 3, swords: 2, teleport: 1, draw: 1 }] }),
];
