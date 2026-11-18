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
      text: `Each turn you draw 5 cards from your own deck. Cards give you ${ic('🧠 Skill')} to buy new cards, ${ic('👢 Boots')} to move and ${ic('⚔ Swords')} to fight. Some make ${ic('Clank!')}: noise that wakes the dragon.` },
    { id: 'play', target: ['#hand', '#playAll'], tab: 'hand', title: 'Play your cards', hint: 'Play every card in your hand',
      text: 'Click each card to play it, or press <b>Play all cards</b>. Playing a card is free: what it gives you is added up for this turn.',
      done: () => !P().hand.length || !myTurn() },
    { id: 'resources', block: true, target: '#resources', tab: 'hand', title: 'What you have to spend',
      text: () => { const t = state.turn || {}; return `This turn you have ${ic(`🧠 ${t.skill} Skill`)} and ${ic(`👢 ${t.boots} Boot${t.boots === 1 ? '' : 's'}`)}. They only last this turn: whatever you don't spend is lost when your turn ends.`; } },
    { id: 'clank', block: true, target: () => [`[data-inspect="${me}"]`], title: 'Clank!',
      text: 'Your <b>Stumble</b> made 1 Clank!: one of your cubes went into the Clank! area (the coloured squares by your name). When the dragon attacks, every cube in the area goes into the dragon\'s bag and some are drawn out. Each of yours that comes out is 1 damage.<p>Quiet thieves live longer.</p>' },
    { id: 'dragon', block: true, target: '#dragon', title: 'The dragon',
      text: 'This is the dragon\'s <b>Rage</b>. An attack draws that many cubes from the bag, plus 1 for each Danger card ☠ in the Dungeon Row. The bag starts with black cubes, which miss. Rage climbs as artifacts and dragon eggs are taken, so attacks get worse as the game goes on.' },
    { id: 'buy', target: ['#reserve', '#dungeonRow'], tab: 'dungeon', title: 'Buy a card', hint: 'Buy a card with your Skill',
      text: 'Spend Skill on a card from the <b>Dungeon Row</b> or the <b>Reserve</b>. Cards you can afford glow. A new card goes to your discard pile, and later into your deck. <b>Explore</b> (+2 Skill, +1 Boot) is a good first buy.',
      start: (c) => { c.cards = owned(P()); },
      done: (c) => owned(P()) > c.cards || !myTurn() || !canBuy() },
    { id: 'move', target: () => ['[data-mv]'], tab: 'map', title: 'Into the dungeon', hint: 'Click a glowing room to move there',
      text: 'Now spend your Boot: click a glowing room to sneak in. Footprints 👣 on a tunnel cost an extra Boot. Red tunnels hide monsters that hurt you unless you have Swords.',
      done: () => P().room !== 'start' || !myTurn() || !okMoves().length },
    { id: 'end', target: '#endTurn', title: 'Ending your turn', hint: 'Press End turn when you are done', skip: () => !myTurn(),
      text: 'When you have nothing left to do, your turn ends on its own. You can also press <b>End turn</b>. Any cards you have not played are discarded, and you draw a new hand of 5.',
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

  const lessonIntro = (id, steps) => [
    { id: `${id}-hi`, block: true, when: myTurn, title: LESSON[id].name,
      text: () => `A practice game against ${botName()} (an easy bot) with <b>${LESSON[id].name}</b> switched on, and its add-on cards shuffled into the deck. New to Clank!? Try <b>How to Play</b> first.` },
    ...steps,
    { id: `${id}-free`, block: true, title: 'Over to you', last: true,
      text: 'Play on. Tips will pop up when something new happens. You can hide them with <b>Hide tips</b>, or leave with ✕.' },
  ];
  const SCRIPTS = {
    basics: OPENING,
    dragonPresence: lessonIntro('dragonPresence', [
      { id: 'dp-token', block: true, target: () => ['.dragon-token'], tab: 'map', title: 'The dragon is loose',
        text: 'The dragon starts in its nest, deep in the Depths, and moves through the Depths every round. It cannot see you: it <b>hears</b> you. Every Clank! made down there tells it where to go, and 👂 marks the room it is heading for.' },
      { id: 'dp-bite', block: true, title: 'If it finds you',
        text: 'When the dragon finds you it <b>bites for 2 damage</b>. While you share its room, its attacks hit you for <b>double damage</b>. Start your turn in its room and you get +1 Boot to flee.<p>It follows your scent for a while after finding you. Getting back to the surface shakes it off.</p>' },
      { id: 'dp-cards', block: true, target: '#side', tab: 'dungeon', title: 'Cards for the hunt',
        text: 'This game\'s deck includes the Dragon Presence add-on. <b>Smoke Bomb</b> and <b>Scale Cloak</b> make it lose your scent, <b>Dragon Spotter</b> shows where it will move next, and <b>Dragon Bell</b> makes your rival noisy instead.' },
    ]),
    caveIns: lessonIntro('caveIns', [
      { id: 'ci-rule', block: true, target: '#boardWrap', tab: 'map', title: 'The ceiling is unstable',
        text: 'Every dragon attack brings down one tunnel in the Depths. Rubble blocks it for everyone. A tunnel only falls if every room can still reach the exit, so you can never be trapped completely, but your way home may get longer.' },
      { id: 'ci-cards', block: true, target: '#side', tab: 'dungeon', title: 'Blast and dig',
        text: '<b>Explosives</b> let you choose a tunnel from your room to bring down: handy to slow a rival following you. <b>Enrage</b> angers the dragon and collapses two tunnels. <b>Shoring Crew</b>, <b>Rubble Pick</b> and <b>Support Beams</b> clear rubble next to you.' },
    ]),
    flooding: lessonIntro('flooding', [
      { id: 'fl-rooms', block: true, target: () => roomsWhere((r) => r.flooded), tab: 'map', title: 'Under water',
        text: 'About a third of the Depths is underwater: the rooms with water in them. Swimming from one flooded room to another costs <b>1 extra Boot</b>.' },
      { id: 'fl-air', block: true, title: 'Holding your breath',
        text: 'If you <b>start your turn</b> in a flooded room you are out of air: reach a dry room that turn, or take 1 damage. A <b>Mermaid</b> lets you breathe underwater for a turn. The rest of the Sunken Treasures cards are shuffled in too.' },
    ]),
    mineCarts: lessonIntro('mineCarts', [
      { id: 'mc-tracks', block: true, target: () => ['.cart-track'], tab: 'map', title: 'Mine cart tracks',
        text: 'Rails link a few rooms that are far apart. A ride costs just <b>1 Boot</b>, however long the track and whatever monsters or footprints lie between. But the rattle makes <b>2 Clank!</b>.' },
      { id: 'mc-cards', block: true, target: '#side', tab: 'dungeon', title: 'Greased wheels',
        text: '<b>Brakeman</b> and <b>Axle Grease</b> make cart rides silent for a turn. <b>Mine Lift</b> teleports you, and watch out for the <b>Runaway Cart</b>.' },
    ]),
    darkness: lessonIntro('darkness', [
      { id: 'dk-dark', block: true, target: () => roomsWhere((r) => r.unknown), tab: 'map', title: 'The Depths are dark',
        text: 'Down here you only see the room you are in and the rooms next to it. Rooms you have never seen show a <b>?</b>. Rooms you have seen stay on your map, dimmed, as they were when you last saw them. Things may have changed since.' },
      { id: 'dk-cards', block: true, target: '#side', tab: 'dungeon', title: 'Light and maps',
        text: '<b>Torch</b>, <b>Lantern Bearer</b> and <b>Glowworm Swarm</b> give Light: pick a room next to you and see the rooms around it. Reveal cards show where something lies: <b>Vault Chart</b> an artifact, <b>Wandering Cleric</b> a fountain, <b>Pedlar</b> a market, and <b>Monkey Tracks</b> the Monkey Shrine.' },
    ]),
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
    { id: 'dpNear', live: () => state.dragonToken?.room && P()?.status === 'in' && here()?.depths && near(P().room, state.dragonToken.room), target: () => ['.dragon-token'], tab: 'map', title: 'The dragon is next door',
      text: 'Keep quiet: Clank! you make now tells it exactly where you are. Move away, or play cards that make no noise.' },
    { id: 'dpFound', live: () => state.dragonToken?.room && state.dragonToken.room === P()?.room, target: () => ['.dragon-token'], tab: 'map', title: 'It found you',
      text: 'While you share its room its attacks hit you for double. Start your turn here and you get +1 Boot to flee: use it.' },
    { id: 'collapse', event: (a, b) => b.collapsed > a.collapsed, target: () => ['.tunnel-collapsed'], tab: 'map', title: 'A tunnel collapsed!',
      text: 'Rubble ✕ now blocks that tunnel for everyone. Find another way round, or clear it with a Shoring Crew, Rubble Pick or Support Beams.' },
    { id: 'noAir', live: () => free() && state.turn?.noAir, target: () => [`[data-room="${P().room}"]`], tab: 'map', title: 'Out of air!',
      text: 'You started your turn underwater. Reach a dry room this turn, or take 1 damage when it ends.' },
    { id: 'cart', live: () => free() && okMoves().some((m) => m.cart), target: () => okMoves().filter((m) => m.cart).map((m) => `[data-room="${m.to}"]`), tab: 'map', title: 'All aboard',
      text: 'You are at a mine cart. Riding to the glowing room costs 1 Boot but makes 2 Clank!.' },
    { id: 'light', live: () => state.pending?.pid === me && /^Light/.test(state.pending.title || ''), target: '#prompt .modal-box', title: 'Light',
      text: 'Pick a room next to you. You will see the rooms around it as if you stood there, and they stay on your map.' },
    { id: 'blast', live: () => state.pending?.pid === me && /^Explosives/.test(state.pending.title || ''), target: '#prompt .modal-box', title: 'Explosives',
      text: 'Choose the tunnel to bring down. Only tunnels that cut nobody off from the exit can be blasted.' },
  ];
  const TIP = Object.fromEntries(TIPS.map((t) => [t.id, t]));

  // ---------- progress (survives a page reload) ----------
  let T = null; // { code, lesson, i, seen, queue, off, tip, ctx, prev, holding, key }
  const KEY = (code) => `clank:tut:${code}`;
  function load() {
    const saved = JSON.parse(sessionStorage.getItem(KEY(state.code)) || 'null') || {};
    T = { code: state.code, lesson: state.options.tutorial, i: saved.i || 0, seen: new Set(saved.seen || []), queue: saved.queue || [], off: !!saved.off, tip: saved.tip || null, ctx: saved.ctx || {}, prev: null, holding: false, key: '' };
  }
  const save = () => sessionStorage.setItem(KEY(T.code), JSON.stringify({ i: T.i, seen: [...T.seen], queue: T.queue, off: T.off, tip: T.tip, ctx: T.ctx }));
  const done = () => JSON.parse(localStorage.getItem('clank:tutDone') || '[]');
  const markDone = () => { const d = new Set(done()); d.add(T.lesson); localStorage.setItem('clank:tutDone', JSON.stringify([...d])); };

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
      const tip = TIP[T.tip];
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
    while (T.queue.length) { const id = T.queue.shift(); if (!T.seen.has(id) && TIP[id]) { T.tip = id; save(); return { tip: TIP[id] }; } }
    const live = TIPS.find((t) => t.live && !T.seen.has(t.id) && t.live());
    if (live) { T.tip = live.id; save(); return { tip: live }; }
    if (ready) { T.ctx.shown = true; return { step: s }; }
    return null;
  }

  // ---------- the panel ----------
  function tick() {
    if (!state || !state.options?.tutorial || state.phase === 'lobby') return;
    if (!T || T.code !== state.code) load();
    const snap = snapshot();
    if (T.prev) for (const t of TIPS) if (t.event && !T.seen.has(t.id) && !T.queue.includes(t.id) && t.event(T.prev, snap)) T.queue.push(t.id);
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
          ? `<button class="tut-hide defer" title="Play on without tips">Hide tips</button><button class="primary tut-next">${step.last ? 'Start playing' : 'Next'}</button>`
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
      panel.querySelector('.tut-skip')?.addEventListener('click', () => { T.i++; T.ctx = {}; save(); tick(); });
      panel.querySelector('.tut-hide')?.addEventListener('click', () => { T.off = true; if (tip) { T.seen.add(tip.id); T.tip = null; } save(); tick(); });
      panel.querySelector('.tut-x').addEventListener('click', leave);
      panel.classList.remove('hidden', 'tut-in'); void panel.offsetWidth; panel.classList.add('tut-in');
      if (item.tab) showTab(item.tab);
      if (block) panel.querySelector('.tut-next')?.focus({ preventScroll: true });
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
  window.tutorialEnd = () => { if (!T) return; sessionStorage.removeItem(KEY(T.code)); hide(); $('tutResume').classList.add('hidden'); T = null; };
  $('tutResume').onclick = () => { if (!T) return; T.off = false; save(); tick(); };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !T || $('tutPanel').classList.contains('hidden') || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName)) return;
    $('tutPanel').querySelector('.tut-next')?.click();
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
