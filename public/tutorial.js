/* Tutorial: a guided game against one easy bot (the server sets it up: server/game/tutorial.js).
   Scripted steps point at parts of the screen and either explain (Next) or wait for you to do something;
   tips pop up the first time something new happens. While an explanation is open the bot waits.
   Uses helpers from app.js: state, me, $, esc, send, askConfirm, leaveGame, showTab, toast. */
(() => {
  const LESSONS = [
    { id: 'basics', name: 'How to Play', about: 'A full game against an easy bot, one step at a time: playing cards, moving, buying, the dragon, artifacts and getting out alive.', time: 'About 20 minutes' },
    { id: 'dragonPresence', name: 'Dragon Presence', about: 'The dragon leaves its lair and hunts the Depths by sound.' },
    { id: 'caveIns', name: 'Cave-ins', about: 'Dragon attacks bring tunnels down. Blast them yourself, or dig them out.' },
    { id: 'flooding', name: 'Flooded rooms', about: 'Swim through the flooded Depths, and come up for air in time.' },
    { id: 'mineCarts', name: 'Mine carts', about: 'Ride rattling carts across the dungeon for a single Boot.' },
    { id: 'darkness', name: 'Darkness', about: 'Explore Depths you can only see around you, with light and maps.' },
  ];
  const LESSON = Object.fromEntries(LESSONS.map((l) => [l.id, l]));

  // ---------- reading the game ----------
  const P = () => state?.players.find((p) => p.id === me);
  const myTurn = () => state?.phase === 'playing' && state.currentPlayer === me;
  const free = () => myTurn() && !state.pending; // your turn, and no choice waiting
  const room = (id) => state.board.rooms.find((r) => r.id === id);
  const here = () => room(P()?.room);
  const botName = () => esc(state.players.find((p) => p.bot)?.name || 'your rival');
  const owned = (p) => p.deckCount + p.handCount + p.discard.length + p.playArea.length;
  const roomsWhere = (pred) => state.board.rooms.filter(pred).map((r) => `[data-room="${r.id}"]`);
  const artifactRooms = () => roomsWhere((r) => state.rooms[r.id]?.artifact);
  const okMoves = () => (state.legal?.moves || []).filter((m) => m.ok);
  const canBuy = () => !!(state.legal && (state.legal.acquirable?.length || state.legal.reserveBuy?.length));
  const near = (a, b) => state.board.tunnels.some((t) => !t.collapsed && !t.cart && ((t.from === a && t.to === b) || (t.to === a && t.from === b)));
  const dragonRoom = () => (state.dragonToken?.room ? [`[data-room="${state.dragonToken.room}"]`, '.dragon-token'] : []);
  const ic = (s) => `<b class="tut-k">${s}</b>`;

  // ---------- scripted steps ----------
  // block: an explanation with a Next button (the bot waits). Otherwise the step waits until done() is true.
  // when(): the step only shows once this is true. skip(): passed over if true when its turn comes.
  // start(ctx): runs once when the step first shows (to remember where things stood).
  const OPENING = [
    { id: 'welcome', block: true, when: myTurn, title: 'Welcome, thief',
      text: () => `You and ${botName()} are rival burglars raiding a dragon's keep. Sneak in, steal an artifact, and get back out alive. The thief with the most loot <em>who survives</em> wins.<p>This is a real game against an easy bot. Follow the glowing outline, and press <b>Next</b> when you have read each note. The bot waits while you read.</p>` },
    { id: 'map', block: true, target: '#boardWrap', tab: 'map', title: 'The dungeon',
      text: 'You start <b>Outside the Dungeon</b>, at the top. Rooms are joined by tunnels. The deeper you go, the richer the treasure. Below the dark line lie <b>the Depths</b>, where the best artifacts wait.<p>Scroll to zoom in, and drag to look around.</p>' },
    { id: 'hand', block: true, target: '#hand', tab: 'hand', title: 'Your hand',
      text: `Each turn you draw 5 cards from your own deck. Cards give you ${ic(`${RES_ICON.skill} Skill`)} to buy new cards, ${ic(`${RES_ICON.boots} Boots`)} to move and ${ic(`${RES_ICON.swords} Swords`)} to fight. Some make ${ic(`${RES_ICON.clank} Clank!`)}: noise that wakes the dragon.` },
    { id: 'play', target: ['#hand', '#playAll'], tab: 'hand', title: 'Play your cards', hint: 'Play every card in your hand',
      text: 'Click each card to play it, or press <b>Play all cards</b>. Playing a card is free: what it gives you is added up for this turn.',
      done: () => !P().hand.length || !myTurn() },
    { id: 'resources', block: true, target: '#resources', tab: 'hand', title: 'What you have to spend',
      text: () => { const t = state.turn || {}; return `This turn you have ${ic(`${RES_ICON.skill} ${t.skill} Skill`)} and ${ic(`${RES_ICON.boots} ${t.boots} Boot${t.boots === 1 ? '' : 's'}`)}. They only last this turn: whatever you don't spend is lost when your turn ends.`; } },
    { id: 'clank', block: true, target: () => [`[data-inspect="${me}"]`], title: 'Clank!',
      text: 'Your <b>Stumble</b> made 1 Clank!: one of your cubes went into the Clank! area (the coloured squares by your name). When the dragon attacks, every cube in the area goes into the dragon\'s bag and some are drawn out. Each of yours that comes out is 1 damage.<p>Quiet thieves live longer.</p>' },
    { id: 'dragon', block: true, target: '#dragon', title: 'The dragon',
      text: 'This is the dragon\'s <b>Rage</b>. An attack draws that many cubes from the bag, plus 1 for each Danger card ☠ in the Dungeon Row. The bag starts with black cubes, which miss. Rage climbs as artifacts and dragon eggs are taken, so attacks get worse as the game goes on.' },
    { id: 'buy', target: ['#reserve', '#dungeonRow'], tab: 'dungeon', title: 'Buy a card', hint: 'Buy a card with your Skill',
      text: 'Spend Skill on a card from the <b>Dungeon Row</b> or the <b>Reserve</b>. Cards you can afford glow. A new card goes to your discard pile, and later into your deck. <b>Explore</b> (+2 Skill, +1 Boot) is a good first buy.',
      start: (c) => { c.cards = owned(P()); },
      done: (c) => owned(P()) > c.cards || !myTurn() || !canBuy() },
    { id: 'move', target: () => ['[data-mv]'], tab: 'map', title: 'Into the dungeon', hint: 'Click a glowing room to move there',
      text: () => `Now spend your Boot: click a glowing room to sneak in. Footprints ${FOOT_ICON} on a tunnel cost an extra Boot. Red tunnels hide monsters that hurt you unless you have Swords.`,
      done: () => P().room !== 'start' || !myTurn() || !okMoves().length },
    { id: 'end', target: '#endTurn', title: 'Ending your turn', hint: 'Press End turn when you are done', skip: () => !myTurn(),
      text: 'When you have nothing left to do, your turn ends on its own. You can also press <b>End turn</b> once every card in your hand has been played; then you draw a new hand of 5.',
      done: () => !myTurn() },
    { id: 'botTurn', when: () => !myTurn(), target: '#log', tab: 'dungeon', title: () => `${botName()}'s turn`, hint: 'Watch, then it is your turn again',
      text: 'Your turn is over. (It ends by itself once nothing is left to do, or you can press <b>End turn</b>.) Now your rival plays. Everything that happens is written in the <b>Chronicle</b>, and you can click a player at the top of the screen to see their cards.',
      done: () => myTurn() },
    { id: 'hand2', when: myTurn, target: ['#hand', '#playAll'], tab: 'hand', title: 'Your next hand', hint: 'Play your cards',
      text: 'A fresh hand of 5. Play your cards again.',
      done: () => !P().hand.length || !myTurn() },
    { id: 'spend2', when: free, title: 'Your turn', hint: 'Buy, move, and your turn ends on its own',
      text: 'Use what you have learned: buy a card if you can, and move further in. You can do these in any order. Your turn ends by itself when nothing is left to do.',
      done: () => !myTurn() },
    { id: 'artifacts', block: true, target: artifactRooms, tab: 'map', title: 'Artifacts',
      text: 'The rooms marked 🏺 hold artifacts, and the number is what each is worth. They are what you came for: you need one to leave the dungeon with your loot. You can carry only one (a Backpack lets you carry two), and taking one angers the dragon. The deepest are worth the most, but the walk back is long.' },
    { id: 'exit', block: true, target: () => ['[data-room="start"]'], tab: 'map', title: 'Getting out',
      text: 'Bring an artifact back up here to escape. Getting out earns a 20-point <b>Mastery</b> token as well.<p>If you take 10 damage you are knocked out. Above the Depths, villagers drag you out and your loot still counts. <b>In the Depths nobody can reach you, and you score nothing.</b></p>' },
    { id: 'deck', block: true, skip: () => T.seen.has('shuffle'), target: '#piles', tab: 'hand', title: 'Your deck',
      text: 'When your deck runs out, your discard pile is shuffled into a new deck. That is when the cards you bought start turning up in your hand. Click a pile to see what is in it.' },
    { id: 'free', block: true, title: 'Over to you',
      text: 'Build up your deck, dive for an artifact and race back out before the dragon gets you. Tips will pop up as new things happen: the first dragon attack, monsters, markets, secrets and more.<p>Good luck, thief.</p>', last: true },
  ];

  // Modifier lessons: the add-on's cards (state.options.tutorialCards) fill the opening Dungeon Row
  // and come up often after that, so the lesson walks you through getting one and playing it.
  const lessonIds = () => state.options.tutorialCards || [];
  const lessonRow = () => (state.dungeonRow || []).map((c, i) => (c && lessonIds().includes(c.id) ? `#dungeonRow > :nth-child(${i + 1})` : null)).filter(Boolean);
  const reRx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // log lines since `n` where you got (acquires), used (devices) or beat (monsters) one of the lesson's cards
  function lessonDeeds(n) {
    const names = lessonIds().map((id) => cdef(id)?.name).filter(Boolean);
    if (!names.length || !P()) return [];
    const rx = new RegExp(`^${reRx(P().name)} (acquires|uses|defeats) (${names.map(reRx).join('|')})$`);
    return state.logs.filter((l) => l.n > n).map((l) => { const m = rx.exec(l.t); return m && { n: l.n, verb: m[1], id: lessonIds().find((id) => cdef(id).name === m[2]) }; }).filter(Boolean);
  }
  const lastLog = () => state.logs.at(-1)?.n ?? 0;

  // a word on each add-on card, shown the first time you draw it, use it or beat it
  const CARD_NOTES = {
    hush_powder: 'Play it when the dragon is on your trail: it loses your scent and goes back to listening for Clank!.',
    scale_cloak: 'Quiet, and the dragon loses your scent: play it when the dragon is hunting you.',
    dragon_spotter: 'While it is in play this turn, the map marks the room the dragon will move to next.',
    dragon_bell: 'Your rival adds 2 Clank!. Down in the Depths that tells the dragon where they are, not you.',
    dragon_whelp: 'A young dragon. It has a dragon symbol, so the dragon attacks when it comes into the row.',
    rubble_pick: 'Besides the Swords, it clears the rubble from every tunnel next to your room.',
    shoring_crew: 'It clears the rubble from every tunnel next to your room, so stand next to a ✕ when you play it.',
    support_beams: 'A device: used as soon as you buy it. It clears rubble next to your room, so buy it when you are standing by a ✕.',
    explosives: 'A device: used as soon as you buy it, and it can only be bought in the Depths. You pick a tunnel from your room to bring down, so buy it next to a tunnel you want closed behind you.',
    enrage: 'A device: used as soon as you buy it. The dragon gets angrier and two Depths tunnels collapse. Buy it when you are ahead and your rival still has a long way home.',
    tremor: 'When it comes into the row, a tunnel collapses.',
    rock_grub: 'It has a dragon symbol: the dragon attacks when it comes into the row, and that brings a tunnel down.',
    mermaid: 'It also lets you breathe underwater this turn: no damage for starting your turn in a flooded room.',
    shrine_of_the_mermaid: 'A device: used as soon as you buy it. +2 Gold, or teleport if you are standing in a flooded room.',
    axle_grease: 'Cart rides make no Clank! for the rest of this turn. Play it before you ride.',
    brakeman: 'Cart rides make no Clank! for the rest of this turn. Play it before you ride.',
    mine_lift: 'A device: used as soon as you buy it. Teleport to any room next to yours, whatever is in the tunnel.',
    raw_ore: 'It has a dragon symbol: the dragon attacks when it comes into the row.',
    runaway_cart: 'When it rattles into the row, everyone makes 1 Clank!.',
    torch: 'Light: choose a room next to you and you see the rooms around it, as if you stood there. They stay on your map.',
    lantern_bearer: 'Light: choose a room next to you and you see the rooms around it, as if you stood there. They stay on your map.',
    glowworm_swarm: 'Beat it and it gives Light: choose a room next to you and see the rooms around it.',
    vault_chart: 'It marks one unexplored room in the Depths that holds an artifact.',
    wandering_cleric: 'It marks one unexplored healing fountain in the Depths.',
    pedlar: 'It marks one unexplored market in the Depths.',
    monkey_tracks: 'A device: used as soon as you buy it. It marks where the Monkey Shrine is.',
  };
  function cardTip(id) {
    const d = cdef(id);
    if (!d) return null;
    const inHand = () => (P()?.hand || []).find((c) => c.id === id);
    const note = CARD_NOTES[id];
    return { id: `card:${id}`, title: `New card: ${esc(d.name)}`, tab: 'hand',
      target: () => (inHand() ? [`#hand [data-uid="${inHand().uid}"]`] : []),
      text: `<span class="tut-card-text">${esc(d.text)}</span>${note ? `<p>${note}</p>` : ''}` };
  }

  const lessonIntro = (id, rules, cards) => [
    { id: `${id}-hi`, block: true, when: myTurn, title: LESSON[id].name,
      text: () => `A practice game against ${botName()} (an easy bot) with <b>${LESSON[id].name}</b> switched on. The Dungeon Row starts full of this rule's add-on cards, so you can try them straight away. New to Clank!? Try <b>How to Play</b> first.` },
    ...rules,
    { id: `${id}-cards`, block: true, target: lessonRow, tab: 'dungeon', title: 'The new cards',
      text: `${cards}<p>The rest of the add-on comes up every other card from the dungeon deck for a while.</p>` },
    { id: `${id}-play`, when: myTurn, target: ['#hand', '#playAll'], tab: 'hand', title: 'Play your cards', hint: 'Play every card in your hand',
      text: 'Play your hand to see what you have to spend: Skill buys cards, Swords fight monsters.',
      done: () => !P().hand.length || !myTurn() },
    { id: `${id}-try`, when: free, target: () => (lessonRow().length ? lessonRow() : ['#dungeonRow']), tab: 'dungeon', title: 'Try one', hint: 'Buy or fight one of the new cards',
      text: 'Get one of the outlined cards: click it to buy it with Skill (or fight it with Swords). A card goes to your discard pile, so it reaches your hand after your next reshuffle. A device is used at once.',
      start: (c) => { c.logN = lastLog(); },
      done: (c) => lessonDeeds(c.logN).length > 0 || !myTurn() || !canBuy() && !state.legal?.fightable?.length },
    { id: `${id}-free`, block: true, title: 'That is the lesson', last: true, exit: true,
      text: () => `That is everything new in <b>${LESSON[id].name}</b>. Go back to the menu, or keep playing to try it out: a tip explains each new card the first time it turns up in your hand, and you can still leave any time with ✕.` },
  ];
  const SCRIPTS = {
    basics: OPENING,
    dragonPresence: lessonIntro('dragonPresence', [
      { id: 'dp-token', block: true, target: dragonRoom, tab: 'map', title: 'The dragon is loose',
        text: 'The dragon is <b>in the dungeon</b> now: here, in its nest at the very bottom. Each round it prowls a room or two through the Depths, and it lunges one more room after every dragon attack. It never comes above the Depths.' },
      { id: 'dp-hear', block: true, target: () => roomsWhere((r) => r.depths), tab: 'map', title: 'It hunts by sound',
        text: 'It cannot see you, but it <b>hears</b> you. Clank! you make anywhere in the Depths tells it where to go, and 👂 marks the room it is heading for. Up above the Depths it cannot hear you at all.<p>Quiet cards are your best friend down here.</p>' },
      { id: 'dp-bite', block: true, target: dragonRoom, tab: 'map', title: 'If it finds you',
        text: `It <b>bites for 1 damage</b>, and while you share its room its attacks hit you for <b>double</b>. Start your turn there and you get ${ic(`+1 ${RES_ICON.boots} Boot`)} to flee.<p>Once it has your scent it follows you for a few rounds, even if you stay quiet. Getting back above the Depths shakes it off.</p>` },
    ], '<b>Hush Powder</b> and <b>Scale Cloak</b>: the dragon loses your scent.<p><b>Dragon Spotter</b>: see its path.</p><p><b>Dragon Bell</b>: your rival makes the noise, not you.</p><p><b>Wyrm Cultist</b>: a monster, 3 Swords for Gold.</p>'),
    caveIns: lessonIntro('caveIns', [
      { id: 'ci-rule', block: true, target: () => ['.tunnel-collapsed'], tab: 'map', title: 'The ceiling is unstable',
        text: 'Every dragon attack brings down one tunnel in the Depths. Rubble ✕ blocks it for everyone. Two have fallen already. A tunnel only falls if every room can still reach the exit, so you can never be trapped completely, but your way home may get longer.' },
    ], '<b>Rubble Pick</b>, <b>Shoring Crew</b> and <b>Support Beams</b> clear rubble next to you. <b>Explosives</b> (only in the Depths) bring down a tunnel of your choice from your room: handy to slow a rival following you. <b>Enrage</b> angers the dragon and collapses two tunnels at once.'),
    flooding: lessonIntro('flooding', [
      { id: 'fl-rooms', block: true, target: () => roomsWhere((r) => r.flooded), tab: 'map', title: 'Under water',
        text: 'About a third of the Depths is underwater: the rooms with water in them. Swimming from one flooded room to another costs <b>1 extra Boot</b>.' },
      { id: 'fl-air', block: true, title: 'Holding your breath',
        text: 'If you <b>start your turn</b> in a flooded room you are out of air: reach a dry room that turn, or take 1 damage.' },
    ], 'The <b>Mermaid</b> lets you breathe underwater for a turn. The <b>Shrine of the Mermaid</b> teleports you if you stand in a flooded room. <b>Merling</b>, <b>Short Cut</b> and <b>Climbing Gear</b> help you move. The whole Sunken Treasures set is in this deck.'),
    mineCarts: lessonIntro('mineCarts', [
      { id: 'mc-tracks', block: true, target: () => ['.cart-track'], tab: 'map', title: 'Mine cart tracks',
        text: 'Rails link a few rooms that are far apart. A ride costs just <b>1 Boot</b>, however long the track and whatever monsters or footprints lie between. But the rattle makes <b>2 Clank!</b>.' },
    ], '<b>Axle Grease</b> and the <b>Brakeman</b> make cart rides silent for the rest of the turn. The <b>Mine Lift</b> teleports you to a room next to yours. Later, watch out for the <b>Runaway Cart</b>.'),
    darkness: lessonIntro('darkness', [
      { id: 'dk-dark', block: true, target: () => roomsWhere((r) => r.unknown), tab: 'map', title: 'The Depths are dark',
        text: 'Down here you only see the room you are in and the rooms next to it. Rooms you have never seen show a <b>?</b>. Rooms you have seen stay on your map, dimmed, as they were when you last saw them. Things may have changed since.' },
    ], '<b>Torch</b> and <b>Lantern Bearer</b> give Light: pick a room next to you and see the rooms around it. Reveal cards mark where something lies: <b>Vault Chart</b> an artifact, <b>Wandering Cleric</b> a fountain, <b>Pedlar</b> a market, and <b>Monkey Tracks</b> the Monkey Shrine.'),
  };

  // ---------- tips: the first time something happens ----------
  // event tips are queued when a change is seen; live tips show while their condition holds.
  const TIPS = [
    { id: 'attack', event: (a, b) => b.attackSeq > a.attackSeq, target: '#dragon', title: 'The dragon attacked!',
      text: 'A card with a dragon symbol entered the Dungeon Row, so the dragon attacked. Every Clank! cube in the area went into the bag, and cubes were drawn. Each coloured cube drawn is 1 damage to its owner. Your health is the row of hearts by your name.' },
    { id: 'monster', live: () => free() && (state.legal?.fightable?.length || state.legal?.canFightGoblin) && (state.turn?.swords || 0) > 0, target: () => ['#dungeonRow .can-fight', '#reserve .can-fight'], tab: 'dungeon', title: 'Fight!',
      text: 'You have Swords, so you can fight a monster: click a glowing one. Each gives a reward. The <b>Goblin</b> in the Reserve never leaves, so you can fight it again and again for 1 Gold.' },
    { id: 'secret', event: (a, b) => b.secrets > a.secrets, target: '#tokens', tab: 'hand', title: 'A secret!',
      text: 'Rooms marked with secrets give a token to the first thief who walks in. Some act at once (Skill, Gold, cards), some are worth points, and potions wait in your <b>Loot</b> until you click to use them. Dragon eggs are worth points but anger the dragon.' },
    { id: 'market', live: () => free() && here()?.market, target: '#market', tab: 'dungeon', title: 'A market',
      text: 'You are in a Market. For 7 Gold you can buy a <b>Master Key</b> (opens locked tunnels 🔒), a <b>Backpack</b> (carry a second artifact) or a <b>Crown</b> (points). Gold also counts as points at the end.' },
    { id: 'crystal', live: () => here()?.crystal && myTurn(), target: () => [`[data-room="${P().room}"]`], tab: 'map', title: 'A crystal cave',
      text: 'Crystal caves are exhausting: walking into one ends your movement for this turn.' },
    { id: 'fountain', live: () => here()?.fountain && myTurn(), target: () => [`[data-room="${P().room}"]`], tab: 'map', title: 'A healing fountain',
      text: 'Walking into a fountain room heals 1 damage. Worth a detour when you are hurt.' },
    { id: 'depths', live: () => here()?.depths, target: () => [`[data-room="${P().room}"]`], tab: 'map', title: 'Into the Depths',
      text: 'You are in the Depths now. The best treasure is down here, but if you are knocked out in the Depths nobody can rescue you. Keep an eye on your health and the way back.' },
    { id: 'artifact', live: () => free() && state.legal?.canTakeArtifact, target: '#takeArt', tab: 'hand', title: 'An artifact!',
      text: 'Press <b>Take Artifact</b>. The dragon\'s Rage goes up by 1. Then head for the exit at the top.' },
    { id: 'gotIt', event: (a, b) => b.artifacts > a.artifacts, target: () => ['[data-room="start"]'], tab: 'map', title: 'Now get out!',
      text: 'You have an artifact. Get back to <b>Outside the Dungeon</b> to escape with your loot and a Mastery token. Avoid making Clank! if you can.' },
    { id: 'hurt', live: () => P()?.status === 'in' && P().damage >= 6, target: () => [`[data-inspect="${me}"]`], title: 'Careful!',
      text: () => `Only ${10 - P().damage} health left. Fountains heal, and so do some cards and potions. In the Depths a knock-out means you score nothing.` },
    { id: 'shuffle', event: (a, b) => b.shuffles > a.shuffles, target: '#piles', tab: 'hand', title: 'Reshuffle',
      text: 'Your deck ran out, so your discard pile was shuffled into a new deck, including the cards you bought.' },
    { id: 'countdown', event: (a, b) => b.countdown && !a.countdown, target: '#dragon', title: 'The countdown has started',
      text: 'A thief has left the dungeon (or was knocked out). On each of their turns the countdown moves on and the dragon attacks harder. When it runs out, everyone still inside is knocked out. Hurry!' },
    { id: 'escaped', event: (a, b) => b.status === 'escaped' && a.status !== 'escaped', title: 'You escaped!',
      text: 'You are out, with your loot and a Mastery token. The others keep playing until they are out too, or the countdown ends.' },
    { id: 'ended', event: (a, b) => b.phase === 'ended' && a.phase !== 'ended', target: '#results .modal-box', title: 'The heist is over',
      text: 'Points come from artifacts, treasure and secrets, gold, the cards in your deck and the Mastery token. Only thieves who got out (or were rescued above the Depths) score.<p>Thanks for playing! Try a modifier lesson next, from <b>Learn to play</b> in the main menu.</p>', final: true },
    // modifiers
    { id: 'dpNear', lesson: 'dragonPresence', live: () => state.dragonToken?.room && P()?.status === 'in' && here()?.depths && near(P().room, state.dragonToken.room), target: () => ['.dragon-token'], tab: 'map', title: 'The dragon is next door',
      text: 'Keep quiet: Clank! you make now tells it exactly where you are. Move away, or play cards that make no noise.' },
    { id: 'dpFound', lesson: 'dragonPresence', live: () => state.dragonToken?.room && state.dragonToken.room === P()?.room, target: () => ['.dragon-token'], tab: 'map', title: 'It found you',
      text: 'While you share its room its attacks hit you for double. Start your turn here and you get +1 Boot to flee: use it.' },
    { id: 'collapse', lesson: 'caveIns', event: (a, b) => b.collapsed > a.collapsed, target: () => ['.tunnel-collapsed'], tab: 'map', title: 'A tunnel collapsed!',
      text: 'Rubble ✕ now blocks that tunnel for everyone. Find another way round, or clear it with a Shoring Crew, Rubble Pick or Support Beams.' },
    { id: 'noAir', lesson: 'flooding', live: () => free() && state.turn?.noAir, target: () => [`[data-room="${P().room}"]`], tab: 'map', title: 'Out of air!',
      text: 'You started your turn underwater. Reach a dry room this turn, or take 1 damage when it ends.' },
    { id: 'cart', lesson: 'mineCarts', live: () => free() && okMoves().some((m) => m.cart), target: () => okMoves().filter((m) => m.cart).map((m) => `[data-room="${m.to}"]`), tab: 'map', title: 'All aboard',
      text: 'You are at a mine cart. Riding to the glowing room costs 1 Boot but makes 2 Clank!.' },
    { id: 'light', lesson: 'darkness', live: () => state.pending?.pid === me && /^Light/.test(state.pending.title || ''), target: () => ['.room.can-pick'], tab: 'map', title: 'Light',
      text: 'Click one of the glowing rooms next to you. You will see the rooms around it as if you stood there, and they stay on your map. Decide later keeps the Light for after you move: it then shines from wherever you are.' },
    { id: 'blast', lesson: 'caveIns', live: () => state.pending?.pid === me && /^Explosives/.test(state.pending.title || ''), target: () => ['.room.can-pick'], tab: 'map', title: 'Explosives',
      text: 'Click a glowing room to bring down the tunnel between you and it. Only tunnels that cut nobody off from the exit can be blasted. Decide later lets you blast from the room you move to instead.' },
  ];
  const TIP = Object.fromEntries(TIPS.map((t) => [t.id, t]));
  // How to Play gets the general tips; a modifier lesson only gets its own rule's tips and card tips
  const tipHere = (t) => (t.lesson || 'basics') === T?.lesson;
  const tipFor = (id) => (TIP[id] && tipHere(TIP[id]) ? TIP[id] : null) || (id?.startsWith('card:') ? cardTip(id.slice(5)) : null);

  // ---------- progress (survives a page reload) ----------
  let T = null; // { code, lesson, i, seen, queue, off, tip, ctx, prev, holding, key }
  const KEY = (code) => `clank:tut:${code}`;
  function load() {
    const saved = JSON.parse(sessionStorage.getItem(KEY(state.code)) || 'null') || {};
    T = { code: state.code, lesson: state.options.tutorial, i: saved.i || 0, seen: new Set(saved.seen || []), queue: saved.queue || [], off: !!saved.off, tip: saved.tip || null, ctx: saved.ctx || {}, prev: null, holding: false, key: '' };
  }
  const save = () => sessionStorage.setItem(KEY(T.code), JSON.stringify({ i: T.i, seen: [...T.seen], queue: T.queue, off: T.off, tip: T.tip, ctx: T.ctx }));
  const done = () => JSON.parse(localStorage.getItem('clank:tutDone') || '[]');
  const markDone = () => { const d = new Set(done()); d.add(T.lesson); localStorage.setItem('clank:tutDone', JSON.stringify([...d])); markLearnBtn(); };
  // every lesson finished: Learn to play stays (to replay one), greyed out so it no longer calls for attention
  function markLearnBtn() {
    const d = new Set(done()), all = LESSONS.every((l) => d.has(l.id));
    $('learnBtn').classList.toggle('all-done', all);
    $('learnBtn').querySelector('.muted').textContent = all ? 'every lesson done; replay any of them' : 'a guided game, plus lessons on each modifier';
  }
  markLearnBtn();

  // what the event tips compare between updates
  function snapshot() {
    const p = P() || {};
    return { attackSeq: state.attackSeq || 0, secrets: p.secrets?.length || 0, artifacts: p.artifacts?.length || 0, shuffles: p.shuffles || 0, status: p.status, phase: state.phase,
      countdown: !!state.countdown, collapsed: (state.board?.tunnels || []).filter((t) => t.collapsed).length };
  }

  // ---------- choosing what to show ----------
  const steps = () => SCRIPTS[T.lesson] || [];
  const val = (v) => (typeof v === 'function' ? v() : v);
  function current() {
    // a tip already showing stays until dismissed (live tips also go once their moment has passed)
    if (T.tip) {
      const tip = tipFor(T.tip);
      if (tip && (!tip.live || tip.live())) return { tip };
      T.seen.add(T.tip); T.tip = null; save();
    }
    // move past finished steps
    for (;;) {
      const s = steps()[T.i];
      if (!s) break;
      if (!T.ctx.started && s.when && !s.when()) break; // when() only gates the start
      if (!T.ctx.started) { if (s.skip?.()) { T.i++; T.ctx = {}; continue; } T.ctx.started = true; s.start?.(T.ctx); save(); }
      if (s.done && s.done(T.ctx)) { T.i++; T.ctx = {}; save(); continue; }
      break;
    }
    const s = steps()[T.i];
    const ready = s && (T.ctx.started || !s.when || s.when());
    if (ready && s.block && T.ctx.shown) return { step: s }; // don't interrupt an explanation being read
    // tips: queued events first, then anything happening now
    while (T.queue.length) { const id = T.queue.shift(); if (!T.seen.has(id) && tipFor(id)) { T.tip = id; save(); return { tip: tipFor(id) }; } }
    const live = TIPS.find((t) => t.live && tipHere(t) && !T.seen.has(t.id) && t.live());
    if (live) { T.tip = live.id; save(); return { tip: live }; }
    if (ready) { T.ctx.shown = true; return { step: s }; }
    return null;
  }

  // ---------- the panel ----------
  function tick() {
    if (!state || !state.options?.tutorial || state.phase === 'lobby') return;
    if (!T || T.code !== state.code) load();
    const snap = snapshot();
    // the lesson's cards: a tip the first time one is in your hand, or you use or beat one
    if (lessonIds().length) {
      const fresh = (id) => id && !T.seen.has(`card:${id}`) && !T.queue.includes(`card:${id}`);
      if (myTurn()) for (const c of P()?.hand || []) if (lessonIds().includes(c.id) && fresh(c.id)) T.queue.push(`card:${c.id}`);
      for (const d of lessonDeeds(T.logN ?? lastLog())) if (d.verb !== 'acquires' && fresh(d.id)) T.queue.push(`card:${d.id}`);
      T.logN = lastLog();
    }
    if (T.prev) for (const t of TIPS) if (t.event && tipHere(t) && !T.seen.has(t.id) && !T.queue.includes(t.id) && t.event(T.prev, snap)) T.queue.push(t.id);
    T.prev = snap;
    if (T.off) { hide(); $('tutResume').classList.remove('hidden'); return; }
    $('tutResume').classList.add('hidden');
    const what = current();
    if (!what) return hide();
    show(what);
  }

  function show({ step, tip }) {
    const item = step || tip;
    const block = tip ? tip.block !== false && !tip.live : !!step.block;
    const list = steps();
    const n = step ? list.indexOf(step) + 1 : 0;
    const title = val(item.title), text = val(item.text);
    const key = `${item.id}|${title}|${text}`;
    const panel = $('tutPanel');
    if (key !== T.key) {
      T.key = key;
      const lesson = LESSON[T.lesson]?.name || 'Tutorial';
      const foot = tip
        ? `<button class="tut-hide defer" title="Play on without tips">Hide tips</button><button class="primary tut-next">${tip.final ? 'Finish' : 'Got it'}</button>`
        : step.block
          ? step.exit
            ? `<button class="tut-next defer" title="Stay in this game, with tips">Keep playing</button><button class="primary tut-exit">Back to menu</button>`
            : `<button class="tut-hide defer" title="Play on without tips">Hide tips</button><button class="primary tut-next">${step.last ? 'Start playing' : 'Next'}</button>`
          : `<button class="tut-skip defer" title="Skip this step">Skip</button><span class="tut-do">👉 ${esc(val(step.hint) || 'Your move')}</span>`;
      panel.innerHTML = `<div class="tut-head"><span class="tut-lesson">🎓 ${esc(lesson)}</span><span class="tut-count">${tip ? 'Tip' : `${n} / ${list.length}`}</span><button class="tut-x" title="Leave the tutorial">✕</button></div>
        ${step ? `<div class="tut-bar"><i style="width:${Math.round((100 * n) / list.length)}%"></i></div>` : ''}
        <h4 id="tutTitle">${title}</h4><div class="tut-body">${text}</div><div class="tut-foot">${foot}</div>`;
      panel.classList.toggle('tut-tip', !!tip);
      panel.querySelector('.tut-next')?.addEventListener('click', () => {
        if (tip) { T.seen.add(tip.id); T.tip = null; if (tip.final) { markDone(); T.off = true; } }
        else { if (step.last) markDone(); T.i++; T.ctx = {}; }
        save(); tick();
      });
      panel.querySelector('.tut-exit')?.addEventListener('click', () => { markDone(); leaveGame(); });
      panel.querySelector('.tut-skip')?.addEventListener('click', () => { T.i++; T.ctx = {}; save(); tick(); });
      panel.querySelector('.tut-hide')?.addEventListener('click', () => { T.off = true; if (tip) { T.seen.add(tip.id); T.tip = null; } save(); tick(); });
      panel.querySelector('.tut-x').addEventListener('click', leave);
      panel.classList.remove('hidden', 'tut-in'); void panel.offsetWidth; panel.classList.add('tut-in');
      if (item.tab) showTab(item.tab);
      if (block) panel.querySelector('.tut-foot .primary')?.focus({ preventScroll: true });
    }
    T.target = item.target; T.block = block;
    hold(block);
    place();
  }

  function hide() {
    T && (T.key = '', T.target = null);
    $('tutPanel').classList.add('hidden');
    $('tutRing').classList.add('hidden');
    if (T) hold(false);
  }
  function hold(on) { if (T && on !== T.holding) { T.holding = on; send({ type: 'tutorialHold', hold: on }); } }

  // outline the target (several elements: one box around them all) and put the panel beside it
  function place() {
    const panel = $('tutPanel'), ring = $('tutRing');
    if (panel.classList.contains('hidden')) return;
    const sels = [].concat(val(T.target) || []);
    const els = sels.flatMap((s) => [...document.querySelectorAll(s)]).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !el.closest('.hidden'); });
    const vw = innerWidth, vh = innerHeight, pw = panel.offsetWidth, ph = panel.offsetHeight, m = 14;
    let box = null;
    if (els.length) {
      const rs = els.map((el) => el.getBoundingClientRect());
      box = { l: Math.max(4, Math.min(...rs.map((r) => r.left)) - 6), t: Math.max(4, Math.min(...rs.map((r) => r.top)) - 6), r: Math.min(vw - 4, Math.max(...rs.map((r) => r.right)) + 6), b: Math.min(vh - 4, Math.max(...rs.map((r) => r.bottom)) + 6) };
    }
    ring.classList.toggle('hidden', !box && !T.block);
    ring.classList.toggle('dim', T.block);
    ring.classList.toggle('full', !box);
    if (box) Object.assign(ring.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${box.r - box.l}px`, height: `${box.b - box.t}px` });
    else Object.assign(ring.style, { left: '', top: '', width: '', height: '' });
    if (vw <= 700) { panel.style.left = panel.style.top = ''; panel.classList.add('docked'); return; }
    panel.classList.remove('docked');
    const clampX = (x) => Math.max(m, Math.min(vw - pw - m, x)), clampY = (y) => Math.max(m, Math.min(vh - ph - m, y));
    let x, y;
    if (!box && T.block) { x = (vw - pw) / 2; y = (vh - ph) / 2; }
    else if (!box) { x = m; y = vh - ph - m; } // nothing to point at: out of the way, over the played-out hand
    else if (vw - box.r >= pw + 2 * m) { x = box.r + m; y = clampY(box.t); }
    else if (box.l >= pw + 2 * m) { x = box.l - m - pw; y = clampY(box.t); }
    else if (vh - box.b >= ph + 2 * m) { x = clampX(box.l); y = box.b + m; }
    else if (box.t >= ph + 2 * m) { x = clampX(box.l); y = box.t - m - ph; }
    else { x = vw - pw - m; y = vh - ph - m; } // nowhere beside it: the corner
    panel.style.left = `${Math.round(x)}px`; panel.style.top = `${Math.round(y)}px`;
  }
  setInterval(() => { if (T && !$('tutPanel').classList.contains('hidden')) place(); }, 250);
  addEventListener('resize', () => { if (T) place(); });

  async function leave() {
    if (!await askConfirm('Leave the tutorial and go back to the main menu?', { ok: 'Leave' })) return;
    leaveGame();
  }

  // ---------- hooks for app.js ----------
  window.tutorialTick = tick;
  window.tutorialActive = () => !!T; // the still-your-turn nudge keeps quiet in the tutorial
  window.tutorialEnd = () => { if (!T) return; sessionStorage.removeItem(KEY(T.code)); hide(); $('tutResume').classList.add('hidden'); T = null; };
  $('tutResume').onclick = () => { if (!T) return; T.off = false; save(); tick(); };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !T || $('tutPanel').classList.contains('hidden') || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName)) return;
    $('tutPanel').querySelector('.tut-foot .primary')?.click();
  });

  // ---------- the lesson picker (main menu) ----------
  function openMenu() {
    const d = new Set(done());
    const [main, ...mods] = LESSONS;
    const tick = (id) => (d.has(id) ? '<span class="tut-done" title="Completed">✓</span>' : '');
    $('tutMenuBody').innerHTML = `<button class="tut-lesson-main" data-lesson="${main.id}"><span class="tut-l-name">${tick(main.id)}${main.name}</span><span class="tut-l-about">${main.about}</span><span class="tut-l-time">${main.time} · start here</span></button>
      <h4 class="tut-sub">Modifier lessons <span class="muted">— optional, each a short game with one rule switched on</span></h4>
      <div class="tut-mods">${mods.map((l) => `<button data-lesson="${l.id}"><span class="tut-l-name">${tick(l.id)}${l.name}</span><span class="tut-l-about">${l.about}</span></button>`).join('')}</div>`;
    $('tutMenuBody').querySelectorAll('[data-lesson]').forEach((b) => { b.onclick = () => { $('tutMenu').classList.add('hidden'); send({ type: 'tutorial', lesson: b.dataset.lesson, name: $('name').value || 'Thief' }); }; });
    $('tutMenu').classList.remove('hidden');
    $('tutMenuBody').querySelector('button')?.focus();
  }
  $('learnBtn').onclick = openMenu;
  $('tutMenuClose').onclick = () => $('tutMenu').classList.add('hidden');
  $('tutMenu').addEventListener('click', (e) => { if (e.target === $('tutMenu')) $('tutMenu').classList.add('hidden'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('tutMenu').classList.contains('hidden')) $('tutMenu').classList.add('hidden'); });
})();
