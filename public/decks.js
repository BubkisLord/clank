/* Deck Workshop: browse decks, clone them, edit and invent cards. Uses helpers from app.js ($, esc, cardHTML, toast). */
(() => {
  // ---------- effect catalogue (mirrors server/game/cards/decks.js) ----------
  const NUM = { skill: [0, 10, 2], swords: [0, 10, 2], boots: [-10, 10, 1], gold: [0, 10, 2], heal: [0, 10, 1], clank: [-10, 10, 1], draw: [0, 5, 1], teleport: [1, 3, 1], othersClank: [0, 5, 1], allClank: [0, 5, 1], gemDiscount: [0, 5, 2], goldBonus: [1, 5, 1], returnDragonCubes: [1, 10, 3], rage: [-3, 3, 1], scryDungeon: [1, 5, 3], score: [1, 30, 5] };
  const TYPES = [
    ['Gain', [['skill', '+ Skill'], ['swords', '+ Swords'], ['boots', 'Boots (negative takes away)'], ['gold', '+ Gold'], ['heal', 'Heal'], ['score', 'Points (kept for game end)'], ['draw', 'Draw cards'], ['clank', 'Clank! (negative removes)']]],
    ['Move', [['teleport', 'Teleport'], ['flag:ignoreMonsterTunnels', 'Ignore monsters in tunnels'], ['flag:ignoreCrystalCaves', 'No stopping in Crystal Caves'], ['flag:waterBreathing', 'Breathe underwater this turn']]],
    ['Dragon Presence', [['flag:foreseeDragon', "See the dragon's path this turn"], ['clearScent', 'Cover your tracks (dragon loses your scent)']]],
    ['Map modifiers', [['flag:quietCarts', 'Mine cart rides make no Clank! this turn'], ['clearRubble', 'Clear rubble from collapsed tunnels here'], ['reopenRubble', 'Reopen the oldest collapsed tunnel anywhere'], ['goldPerRubble', '+1 Gold per collapsed tunnel'], ['flag:digThrough', 'Dig through collapsed tunnels this turn'], ['caveIn', 'A Depths tunnel caves in'], ['blastTunnel', 'Pick a tunnel from your room to cave in'], ['collapseAnywhere', 'Pick any tunnel on the map to cave in'], ['light', 'Light: see around a room next to you'], ['reveal', 'Reveal an unexplored room']]],
    ['Others & dragon', [['othersClank', 'Each other player adds Clank!'], ['allClank', 'Every player adds Clank!'], ['dragonAttack', 'Dragon attack'], ['returnDragonCubes', 'Return set-aside dragon cubes (up to)'], ['rage', 'Move the Dragon marker (negative moves down)']]],
    ['Cards', [['trash', 'Trash a card'], ['discardThen', 'Discard a card, then…'], ['replaceRow', 'Replace a Dungeon Row card'], ['gemDiscount', 'Gems cost less this turn'], ['goldBonus', 'Extra gold each time you gain gold'], ['buyTomes', 'Pay gold for Secret Tomes'], ['takeAdjacentSecret', 'Take a secret from an adjacent room'], ['freeAcquire', 'Acquire a row card for free'], ['returnToHand', 'Return this card to your hand'], ['transform', 'Turn one of your cards into another'], ['gainCard', 'Gain a card (into your discard pile)'], ['topOfDeck', 'Put a discarded card on top of your deck'], ['scryDungeon', 'Look at the top dungeon cards, bring one into the row'], ['undying', 'Undying: this monster goes back into the dungeon deck'], ['flag:slayUndying', 'Undying monsters stay dead this turn'], ['replaceWith', 'Replace one of your cards with…'], ['transformDungeon', 'Other copies in the dungeon become…'], ['stealCard', 'Steal a card from a thief next to you']]],
    ['Logic', [['choose', 'Choose…'], ['when', 'If… (now or later this turn), then'], ['if', 'If… (only when played), then… otherwise'], ['perTag', 'For each card of a type in play…'], ['skillPerClank', '+1 Skill per Clank! this turn']]],
  ];
  const TYPE_LABEL = Object.fromEntries(TYPES.flatMap(([, l]) => l));
  const ORDER = ['skill', 'swords', 'boots', 'gold', 'heal', 'score', 'clank', 'draw', 'teleport', 'dragonAttack', 'othersClank', 'allClank', 'flag', 'gemDiscount', 'goldBonus', 'returnDragonCubes', 'rage', 'skillPerClank', 'buyTomes', 'freeAcquire', 'when', 'if', 'choose', 'discardThen', 'trash', 'replaceRow', 'takeAdjacentSecret', 'returnToHand', 'clearScent', 'clearRubble', 'reopenRubble', 'goldPerRubble', 'caveIn', 'blastTunnel', 'collapseAnywhere', 'light', 'reveal', 'transform', 'gainCard', 'perTag', 'topOfDeck', 'scryDungeon', 'undying', 'replaceWith', 'transformDungeon', 'stealCard'];
  const CONDS = [['monkeyIdol', 'you have a Monkey Idol'], ['artifact', 'you have an Artifact'], ['crown', 'you have a Crown'], ['chalice', 'you have the Chalice'], ['otherCompanion', 'another Companion is in play'], ['inDepths', 'you are in the Depths'], ['inPlay', 'a card is in your play area'], ['inPlayOrDiscard', 'a card is in your play area or discard pile'], ['inFlooded', 'you are in a flooded room']];
  const condKey = (w) => (w.otherCompanion ? 'otherCompanion' : w.inFlooded ? 'inFlooded' : w.inDepths ? 'inDepths' : w.inPlay ? 'inPlay' : w.inPlayOrDiscard ? 'inPlayOrDiscard' : w.has);
  const CARD_CONDS = ['inPlay', 'inPlayOrDiscard']; // conditions that name a card
  const REVEALS = [['artifact', 'a room with an artifact'], ['fountain', 'a Healing Fountain'], ['monkeyShrine', 'the Monkey Shrine'], ['market', 'a Market'], ['crystal', 'a Crystal Cave'], ['secret', 'a room with secrets']];
  const ZONES = [['hand', 'hand'], ['playArea', 'play area'], ['discard', 'discard pile']];
  const SLOTS = { companion: [['play', 'When played'], ['acquire', 'When acquired'], ['discard', 'When you discard it'], ['arrive', 'When it arrives in the row']], device: [['use', 'When acquired (used at once)'], ['arrive', 'When it arrives in the row']], monster: [['defeat', 'When defeated'], ['arrive', 'When it arrives in the row']] };
  const SUBTYPES = [['companion', 'Companion'], ['equipment', 'Item'], ['action', 'Action'], ['gem', 'Gem']];
  const TRAITS = [['hobbit', 'Hobbit'], ['dwarf', 'Dwarf'], ['elf', 'Elf'], ['ring', 'Ring']]; // extra tags besides the subtype
  const tagName = (k) => [...SUBTYPES, ...TRAITS].find(([x]) => x === k)?.[1] || k;
  const KIND_ORDER = { monster: 0, device: 1, companion: 2 };
  const FILTERS = [['all', 'All'], ['monster', 'Monsters'], ['device', 'Devices'], ['companion', 'Companions'], ['gem', 'Gems'], ['dragon', 'Dragon']];
  const LIMIT = { minTotal: 20, addonMinTotal: 1, maxTotal: 200 };
  const minTotal = () => (draft?.type === 'addon' ? LIMIT.addonMinTotal : LIMIT.minTotal);
  const packWord = () => (draft?.type === 'addon' ? 'add-on' : 'deck');

  const typeOf = (e) => { const k = ORDER.find((x) => x in e); return k === 'flag' ? `flag:${e.flag}` : k; };
  const fresh = (t) => {
    if (t.startsWith('flag:')) return { flag: t.slice(5) };
    if (NUM[t]) return { [t]: NUM[t][2] };
    if (t === 'trash') return { trash: { from: ['hand', 'playArea', 'discard'], optional: true } };
    if (t === 'discardThen') return { discardThen: [{ draw: 1 }] };
    if (t === 'choose') return { choose: [{ label: '+2 Gold', effects: [{ gold: 2 }] }, { label: 'Heal 1', effects: [{ heal: 1 }] }] };
    if (t === 'when') return { when: { has: 'artifact' }, effects: [{ skill: 2 }] };
    if (t === 'buyTomes') return { buyTomes: { gold: 7, count: 2 } };
    if (t === 'freeAcquire') return { freeAcquire: { max: 3 } };
    if (t === 'reveal') return { reveal: 'artifact' };
    if (t === 'transform') return { transform: { from: draft?.cards[0]?.id || 'burgle', to: forgedIds()[0] || 'secret_tome' } };
    if (t === 'if') return { if: { inDepths: true }, then: [{ boots: 1 }], else: [] };
    if (t === 'replaceWith') return { replaceWith: 'burgle' };
    if (t === 'transformDungeon') return { transformDungeon: { from: draft?.cards[0]?.id || 'burgle', to: forgedIds()[0] || 'secret_tome' } };
    if (t === 'stealCard') return { stealCard: draft?.cards[0]?.id || 'secret_tome' };
    if (t === 'gainCard') return { gainCard: forgedIds()[0] || 'secret_tome' };
    if (t === 'perTag') return { perTag: { tag: 'companion', effects: [{ skill: 1 }] } };
    return { [t]: true };
  };
  // cards that no deck holds, made only by reforging (Andúril, Gandalf the White)
  const forgedIds = () => Object.values(STATIC?.cards || {}).filter((d) => d.forged).map((d) => d.id);
  // split { skill: 2, draw: 1 } into [{ skill: 2 }, { draw: 1 }] so every row edits one effect
  function atoms(list) {
    const out = [];
    for (const e of list || []) for (const k of ORDER) {
      if (!(k in e)) continue;
      if (k === 'when') out.push({ when: e.when, effects: atoms(e.effects) });
      else if (k === 'choose') out.push({ choose: e.choose.map((o) => ({ ...o, effects: atoms(o.effects) })), ...(e.pick > 1 ? { pick: e.pick } : {}) });
      else if (k === 'discardThen') out.push({ discardThen: atoms(e.discardThen) });
      else if (k === 'if') out.push({ if: e.if, then: atoms(e.then), else: atoms(e.else) });
      else if (k === 'perTag') out.push({ perTag: { tag: e.perTag.tag, effects: atoms(e.perTag.effects) } });
      else out.push({ [k]: e[k] });
    }
    return out;
  }

  // ---------- auto-written card text ----------
  const cardName = (id) => STATIC?.cards?.[id]?.name || draft?.cards.find((c) => c.id === id)?.name || id;
  // Terse wording, used when the full card text would run long (see writeText)
  let terse = false;
  const s1 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function sayShort(e, t, n) {
    switch (t) {
      case 'draw': return `Draw ${n}`;
      case 'teleport': return n === 1 ? 'Teleport' : `Teleport ×${n}`;
      case 'othersClank': return `Others +${n} Clank!`;
      case 'allClank': return `All +${n} Clank!`;
      case 'gemDiscount': return `Gems cost ${n} less`;
      case 'replaceRow': return 'Replace a Row card';
      case 'takeAdjacentSecret': return 'Take an adjacent Secret';
      case 'skillPerClank': return '+1 Skill per Clank!';
      case 'returnDragonCubes': return `Return ${s1(n, 'dragon cube')}`;
      case 'rage': return `Dragon marker ${n < 0 ? '' : '+'}${n}`;
      case 'returnToHand': return 'Return to hand';
      case 'replaceWith': return `A card becomes ${cardName(e.replaceWith)}`;
      case 'transformDungeon': return `Other ${cardName(e.transformDungeon.from)}s become ${cardName(e.transformDungeon.to)}`;
      case 'stealCard': return `Steal ${cardName(e.stealCard)} nearby`;
      case 'transform': return `${cardName(e.transform.from)} becomes ${cardName(e.transform.to)}`;
      case 'gainCard': return `Gain ${cardName(e.gainCard)}`;
      case 'topOfDeck': return 'Discard to deck top';
      case 'scryDungeon': return `Scry ${n} dungeon cards`;
      case 'undying': return 'Undying';
      case 'flag:slayUndying': return 'Slay Undying';
      case 'perTag': return `Per ${tagName(e.perTag.tag)} in play: ${phrase(e.perTag.effects)}`;
      case 'freeAcquire': return `Free ${e.freeAcquire.tag ? SUBTYPES.find(([k]) => k === e.freeAcquire.tag)?.[1] || 'card' : 'card'}${e.freeAcquire.max < 20 ? ` (cost ≤${e.freeAcquire.max})` : ''}`;
      case 'goldBonus': return `+${n} per Gold gain`;
      case 'flag:ignoreMonsterTunnels': return 'Ignore tunnel monsters';
      case 'flag:ignoreCrystalCaves': return 'Ignore Crystal Caves';
      case 'flag:foreseeDragon': return "See the dragon's path";
      case 'clearScent': return 'Lose the dragon';
      case 'flag:waterBreathing': return 'Breathe underwater';
      case 'flag:quietCarts': return 'Silent cart rides';
      case 'clearRubble': return 'Clear adjacent rubble';
      case 'reopenRubble': return 'Reopen oldest rubble';
      case 'goldPerRubble': return '+1 Gold per rubble';
      case 'flag:digThrough': return 'Dig through rubble';
      case 'caveIn': return 'Cave-in';
      case 'blastTunnel': return 'Collapse a tunnel here';
      case 'collapseAnywhere': return 'Collapse any tunnel';
      case 'light': return 'Light';
      case 'reveal': return `Reveal ${REVEALS.find(([k]) => k === e.reveal)?.[1] || 'a room'}${e.orGold ? ` (or +${e.orGold} Gold)` : ''}`;
      case 'buyTomes': return `${e.buyTomes.gold} Gold: ${s1(e.buyTomes.count, 'Tome')}`;
      case 'trash': return `${e.trash.optional ? 'May trash' : 'Trash'} ${e.trash.match ? cardName(e.trash.match) : 'a card'}`;
      case 'discardThen': return `Discard a card: ${phrase(e.discardThen)}`;
      case 'choose': return `Choose${e.pick > 1 ? ` ${e.pick}` : ''}: ${e.choose.map((o) => o.label).join(' / ')}`;
      default: return null;
    }
  }
  function say(e) {
    const t = typeOf(e);
    const n = e[t];
    if (terse) { const x = sayShort(e, t, n); if (x != null) return x; }
    switch (t) {
      case 'skill': return `+${n} Skill`;
      case 'swords': return `+${n} Sword${n === 1 ? '' : 's'}`;
      case 'boots': return `${n < 0 ? '-' : '+'}${Math.abs(n)} Boot${Math.abs(n) === 1 ? '' : 's'}`;
      case 'gold': return `+${n} Gold`;
      case 'heal': return `Heal ${n}`;
      case 'score': return `+${n} point${n === 1 ? '' : 's'}`;
      case 'clank': return n < 0 ? `-${-n} Clank!` : `+${n} Clank!`;
      case 'draw': return n === 1 ? 'Draw a card' : `Draw ${n} cards`;
      case 'teleport': return n === 1 ? 'Teleport' : `Teleport ${n} times`;
      case 'othersClank': return `Each other player adds ${n} Clank!`;
      case 'allClank': return `Each player adds ${n} Clank!`;
      case 'gemDiscount': return `Gems cost ${n} less this turn`;
      case 'dragonAttack': return 'Dragon Attack';
      case 'replaceRow': return 'Replace a card in the Dungeon Row';
      case 'takeAdjacentSecret': return 'Take a Secret from an adjacent room';
      case 'skillPerClank': return '+1 Skill for each Clank! you make this turn';
      case 'returnDragonCubes': return `Return up to ${n} set-aside dragon cube${n === 1 ? '' : 's'} to the bag`;
      case 'rage': return n < 0 ? `Move the Dragon marker down ${-n}` : `Move the Dragon marker up ${n}`;
      case 'returnToHand': return 'Return this card to your hand';
      case 'transform': return `If ${cardName(e.transform.from)} is in your ${(e.transform.zones || ZONES.map(([z]) => z)).map((z) => ZONES.find(([k]) => k === z)[1]).join(' or ')}, it becomes ${cardName(e.transform.to)}`;
      case 'gainCard': return `You gain a ${cardName(e.gainCard)}`;
      case 'topOfDeck': return 'Put a card from your discard pile on top of your deck';
      case 'scryDungeon': return `Look at the top ${n} dungeon cards: one replaces a Dungeon Row card, the rest go to the bottom`;
      case 'undying': return 'Undying';
      case 'flag:slayUndying': return 'Undying monsters you defeat this turn are slain for good';
      case 'perTag': return `For each other ${tagName(e.perTag.tag)} in your play area: ${phrase(e.perTag.effects)}`;
      case 'freeAcquire': return `Acquire ${e.freeAcquire.tag ? `a ${SUBTYPES.find(([k]) => k === e.freeAcquire.tag)?.[1] || 'card'}` : 'a card'}${e.freeAcquire.max < 20 ? ` costing ${e.freeAcquire.max} or less` : ''} from the Dungeon Row for free`.replace('a card', e.freeAcquire.match ? `a ${cardName(e.freeAcquire.match)}` : 'a card');
      case 'goldBonus': return `Each time you gain Gold this turn, gain ${n} more`;
      case 'flag:ignoreMonsterTunnels': return 'Ignore monsters in tunnels this turn';
      case 'flag:ignoreCrystalCaves': return 'You do not have to stop in Crystal Caves this turn';
      case 'flag:foreseeDragon': return "You can see the dragon's path this turn";
      case 'clearScent': return 'The dragon loses your scent and forgets the noise you made';
      case 'flag:waterBreathing': return 'You take no damage for being out of air this turn';
      case 'flag:quietCarts': return 'Mine cart rides make no Clank! this turn';
      case 'clearRubble': return 'Clear the rubble from collapsed tunnels next to your room';
      case 'reopenRubble': return 'The oldest collapsed tunnel in the dungeon opens again';
      case 'goldPerRubble': return '+1 Gold for each collapsed tunnel in the dungeon';
      case 'flag:digThrough': return 'This turn you may dig through collapsed tunnels (1 extra Boot each, and the tunnel is cleared)';
      case 'caveIn': return 'A tunnel in the Depths caves in';
      case 'blastTunnel': return 'Pick a Depths tunnel from your room: it caves in';
      case 'collapseAnywhere': return 'Pick two neighbouring rooms anywhere: the tunnel between them caves in';
      case 'light': return 'Light: pick a room next to you and see the rooms around it';
      case 'reveal': return `Reveal ${REVEALS.find(([k]) => k === e.reveal)?.[1] || 'a room'}${e.orGold ? ` (+${e.orGold} Gold if none is left)` : ''}`;
      case 'buyTomes': return `Pay ${e.buyTomes.gold} Gold to gain ${e.buyTomes.count === 1 ? 'a Secret Tome' : `${e.buyTomes.count} Secret Tomes`}`;
      case 'trash': return `${e.trash.optional ? 'You may trash' : 'Trash'} ${e.trash.match ? `a ${cardName(e.trash.match)}` : 'a card'}`;
      case 'discardThen': return `Discard a card to: ${phrase(e.discardThen)}`;
      case 'choose': return `Choose ${e.pick > 1 ? `${NUMBER[e.pick]} different` : 'one'}: ${e.choose.map((o) => o.label + (o.requires?.flooded ? ' (in a flooded room)' : '')).join(', or ')}`;
      case 'when': return `If ${condText(e.when)}, ${phrase(e.effects)}`;
      case 'if': return `If ${condText(e.if)}: ${phrase(e.then)}${e.else?.length ? `. Otherwise: ${phrase(e.else)}` : ''}`;
      case 'replaceWith': return `Replace one of your other non-starting cards with a ${cardName(e.replaceWith)}`;
      case 'transformDungeon': return `Every other ${cardName(e.transformDungeon.from)} in the dungeon becomes ${cardName(e.transformDungeon.to)}`;
      case 'stealCard': return `Steal ${cardName(e.stealCard)} from a thief in your room or a room next to it`;
      default: return '';
    }
  }
  function condText(w) {
    const c = condKey(w);
    return c === 'inPlayOrDiscard' ? `a ${cardName(w.inPlayOrDiscard)} is in your play area or discard pile` : c === 'inPlay' ? `${cardName(w.inPlay)} is in your play area` : CONDS.find(([k]) => k === c)?.[1] || '…';
  }
  const NUMBER = { 1: 'one', 2: 'two', 3: 'three' };
  // "+2 Clank!" ends its own sentence: no full stop after the "!"
  const joinSay = (list) => (list || []).map(say).filter(Boolean).map((x, i, a) => (i < a.length - 1 && !x.endsWith('!') ? x + '.' : x)).join(' ');
  const phrase = (list) => joinSay(list) || 'nothing';
  const sentence = (list) => { const p = joinSay(list); return p ? (p.endsWith('!') ? p : p + '.') : ''; };
  const PLACES = [['', 'Anywhere'], ['depths', 'Only in the Depths'], ['crystal', 'Only in a Crystal Cave']];
  const BONUSES = [['', 'None'], ['withCard', 'Points if you own a card'], ['perCard', 'Points per card you own'], ['perGold', 'Points per Gold'], ['mastery', 'Points with a Mastery token'], ['treasures', 'Points for different treasures'], ['marketItems', 'Points for Market items']];
  const bonusKind = (es) => (es ? BONUSES.find(([k]) => k && es[k] != null)?.[0] || '' : '');
  function bonusText(es) {
    const k = bonusKind(es);
    if (k === 'withCard') return `+${es.points} point${es.points === 1 ? '' : 's'} if you have ${cardName(es.withCard)}`;
    if (k === 'perCard') return `+${es.points} point${es.points === 1 ? '' : 's'} for each ${cardName(es.perCard)} you have`;
    if (k === 'perGold') return `+${es.points} point${es.points === 1 ? '' : 's'} for every ${es.perGold} Gold you have`;
    if (k === 'mastery') return `+${es.points} points if you have a Mastery token`;
    if (k === 'treasures') return `+${es.points} points if you have ${es.treasures === 1 ? 'any' : es.treasures === 3 ? 'all three' : 'two different'} of: Chalice, Monkey Idol, Dragon Egg`;
    if (k === 'marketItems') return `+${es.points} points if you have at least ${es.marketItems} Market item${es.marketItems === 1 ? '' : 's'}`;
    return '';
  }
  // The full wording, or the terse one when that would run past a card's worth of text
  const LONG_TEXT = 110;
  function writeText(c) {
    terse = false;
    const full = writeParts(c);
    if (full.length <= LONG_TEXT) return full;
    terse = true;
    const short = writeParts(c);
    terse = false;
    return clip(short, 240);
  }
  const clip = (t, n) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n - 1)) + '…');
  function writeParts(c) {
    const parts = [];
    if (c.where) parts.push(terse ? `${c.where === 'depths' ? 'Depths' : 'Crystal Cave'} only.` : `${{ monster: 'Fight', device: 'Use' }[c.kind] || 'Acquire'} only in ${c.where === 'depths' ? 'the Depths' : 'a Crystal Cave'}.`);
    if (c.danger) parts.push('Danger.');
    const main = SLOTS[c.kind][0][0];
    const lead = { defeat: 'Defeat: ', use: 'Use: ' }[main] || '';
    if (c.arrive?.length) parts.push(`Arrive: ${sentence(c.arrive)}`);
    if (c[main]?.length) parts.push(lead + sentence(c[main]));
    if (c.acquire?.length) parts.push(`Acquire: ${sentence(c.acquire)}`);
    if (c.discard?.length) parts.push(`${terse ? 'Discarded' : 'When you discard this'}: ${sentence(c.discard)}`);
    if (c.endScore) parts.push(`${terse ? 'End' : 'At game end'}: ${bonusText(c.endScore)}.`);
    return parts.join(' ');
  }

  // ---------- state ----------
  let decks = [];          // summaries
  let draft = null;        // the deck being edited (full)
  let savedJSON = '';      // what is on the server, to tell if there are unsaved changes
  let sel = null;          // index of the selected card
  let filter = 'all', query = '';
  let refs = [];           // effect-editor handles, rebuilt on every editor render
  const autoText = new WeakSet(); // cards whose text follows their effects (new cards, until text is typed)

  const readOnly = () => !!draft?.builtin;
  const dirty = () => !!draft && !draft.builtin && JSON.stringify(strip(draft)) !== savedJSON;
  const strip = (d) => ({ name: d.name, type: d.type, settings: d.settings, cards: d.cards });
  const uidCard = () => 'card_' + Math.random().toString(36).slice(2, 8);
  const preview = (c) => ({ id: c.id, name: c.name || 'Unnamed', kind: c.kind, tags: c.tags || [], cost: c.cost ?? 0, swords: c.swords ?? 0, points: c.points || 0, dragon: !!c.dragon, danger: !!c.danger, text: c.text || '', reserve: false });

  async function api(method, path, body) {
    const r = await fetch(`/api/decks${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }

  // ---------- open / close ----------
  async function open() {
    $('lobby').classList.add('hidden');
    $('workshop').classList.remove('hidden');
    document.title = 'Deck Workshop — Clank!';
    await loadList();
    const want = localStorage.getItem('clank:deck');
    await selectDeck(decks.some((d) => d.id === want) ? want : 'base', { force: true });
  }
  async function close() {
    if (dirty() && !await askConfirm('You have unsaved changes. Leave without saving?', { ok: 'Leave', danger: true })) return;
    $('workshop').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    closeSheet();
    document.title = 'Clank!';
    deckList = null; // the waiting room re-reads the deck list
  }

  async function loadList() {
    try { decks = await api('GET', ''); } catch (e) { toast(e.message); }
    renderList();
  }

  async function selectDeck(id, { force = false } = {}) {
    if (!force && draft?.id === id) return;
    if (!force && dirty() && !await askConfirm('You have unsaved changes. Switch decks and lose them?', { ok: 'Switch', danger: true })) { renderList(); return; }
    try {
      const d = await api('GET', `/${encodeURIComponent(id)}`);
      draft = { id: d.id, name: d.name, type: d.type === 'addon' ? 'addon' : 'deck', builtin: !!d.builtin, settings: { ...Object.fromEntries([...MODIFIERS.map(([id]) => id), 'dragonPresence'].map((k) => [k, !!d.settings?.[k]])), ...(d.settings?.background ? { background: d.settings.background } : {}) }, cards: d.cards.map((c) => ({ ...c, ...slotAtoms(c) })) };
      savedJSON = JSON.stringify(strip(draft));
      sel = null; closeSheet();
      localStorage.setItem('clank:deck', id);
      renderAll();
    } catch (e) { toast(e.message); }
  }
  const slotAtoms = (c) => Object.fromEntries(['play', 'use', 'defeat', 'acquire', 'arrive', 'discard'].filter((s) => c[s]).map((s) => [s, atoms(c[s])]));

  // ---------- deck actions ----------
  async function save() {
    if (!draft || readOnly()) return;
    try {
      const saved = await api('PUT', `/${encodeURIComponent(draft.id)}`, strip(draft));
      savedJSON = JSON.stringify(strip(draft));
      draft.name = saved.name;
      toast(draft.type === 'addon' ? 'Add-on saved' : 'Deck saved');
      await loadList(); renderBar();
    } catch (e) { toast(e.message); showNotice(e.message, true); }
  }
  async function create(body, msg) {
    try {
      const saved = await api('POST', '', body);
      await loadList();
      await selectDeck(saved.id, { force: true });
      toast(msg);
    } catch (e) { toast(e.message); }
  }
  async function cloneDeck() {
    if (!draft) return;
    if (dirty() && !await askConfirm('Clone the deck as it is now, including unsaved changes?', { ok: 'Clone' })) return;
    create({ name: `${draft.name} (copy)`.slice(0, 40), type: draft.type, settings: draft.settings, cards: draft.cards }, 'Cloned: you are now editing the copy');
  }
  async function deleteDeck() {
    if (!draft || readOnly()) return;
    if (!await askConfirm(`Delete the ${packWord()} "${draft.name}"? This cannot be undone.`, { ok: `Delete ${packWord()}`, danger: true })) return;
    try { await api('DELETE', `/${encodeURIComponent(draft.id)}`); savedJSON = JSON.stringify(strip(draft)); toast(draft.type === 'addon' ? 'Add-on deleted' : 'Deck deleted'); await loadList(); await selectDeck('base', { force: true }); }
    catch (e) { toast(e.message); }
  }
  function exportDeck() {
    if (!draft) return;
    const blob = new Blob([JSON.stringify({ name: draft.name, type: draft.type, settings: draft.settings, cards: draft.cards }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deck'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importDeck(file) {
    try {
      const data = JSON.parse(await file.text());
      await create({ name: data.name || file.name.replace(/\.json$/i, ''), type: data.type, settings: data.settings, cards: data.cards }, data.type === 'addon' ? 'Add-on imported' : 'Deck imported');
    } catch (e) { toast(e instanceof SyntaxError ? 'That file is not valid JSON' : e.message); }
  }

  // ---------- card actions ----------
  function addCard() {
    if (readOnly()) return;
    const c = { id: uidCard(), name: 'New card', kind: 'companion', tags: ['companion'], qty: 1, cost: 3, points: 0, text: '', play: [{ skill: 2 }] };
    c.text = writeText(c);
    autoText.add(c);
    draft.cards.push(c);
    selectCard(draft.cards.length - 1);
  }
  function duplicateCard() {
    if (readOnly() || sel == null) return;
    const src = draft.cards[sel];
    const c = JSON.parse(JSON.stringify(src));
    c.id = uidCard(); delete c.baseId; c.name = `${src.name} II`.slice(0, 32);
    draft.cards.splice(sel + 1, 0, c);
    selectCard(sel + 1);
  }
  async function removeCard() {
    if (readOnly() || sel == null) return;
    const c = draft.cards[sel];
    if (!await askConfirm(`Remove "${c.name}" (${c.qty} ${c.qty === 1 ? 'copy' : 'copies'}) from this ${packWord()}?`, { ok: 'Remove', danger: true })) return;
    draft.cards.splice(sel, 1);
    sel = null; closeSheet();
    renderAll();
  }
  function selectCard(i) {
    sel = i;
    renderGrid(); renderEditor(); renderStats();
    $('wsEditor').classList.add('open'); document.body.classList.add('ws-sheet');
    $('wsEditor').scrollTop = 0;
  }
  function closeSheet() { $('wsEditor').classList.remove('open'); document.body.classList.remove('ws-sheet'); }
  // close the editor; its contents stay until the slide-out finishes
  function closeEditor() { if (sel == null) return; closeSheet(); sel = null; renderGrid(); }

  // called after any edit to the selected card
  function changed({ editor = false } = {}) {
    const c = draft.cards[sel];
    if (c && autoText.has(c)) { c.text = writeText(c); const t = $('wsEditor').querySelector('[data-f="text"]'); if (t) t.value = c.text; }
    if (editor) renderEditor(); else renderPreview();
    renderGrid(); renderStats(); renderBar();
  }

  // ---------- rendering ----------
  function renderAll() { renderList(); renderBar(); renderStats(); renderFilters(); renderGrid(); renderEditor(); }

  function renderList() {
    const cur = draft?.id;
    const groups = [['Decks', decks.filter((d) => d.type !== 'addon')], ['Add-ons', decks.filter((d) => d.type === 'addon')]];
    const item = (d) => `<button class="ws-deck ${d.id === cur ? 'on' : ''}" data-deck="${esc(d.id)}">
      <span class="nm">${esc(d.name)}${d.builtin ? ' <em>built-in</em>' : ''}${d.id === cur && dirty() ? ' <em class="dot">unsaved</em>' : ''}</span>
      <span class="muted">${d.total} cards · ${d.kinds} kinds</span></button>`;
    $('wsDeckList').innerHTML = groups.map(([label, list]) => `<h4 class="ws-group">${label}</h4>${list.length ? list.map(item).join('') : '<p class="muted ws-empty">None yet</p>'}`).join('');
    $('wsDeckSel').innerHTML = groups.map(([label, list]) => `<optgroup label="${label}">${list.map((d) => `<option value="${esc(d.id)}" ${d.id === cur ? 'selected' : ''}>${esc(d.name)}${d.builtin ? ' (built-in)' : ''}</option>`).join('')}</optgroup>`).join('');
  }

  function renderBar() {
    if (!draft) return;
    const ro = readOnly();
    const n = $('wsName');
    if (document.activeElement !== n) n.value = draft.name;
    n.disabled = ro;
    $('wsSave').disabled = ro || !dirty();
    $('wsSave').textContent = dirty() ? 'Save' : 'Saved';
    $('wsDelete').disabled = ro;
    renderList();
    n.placeholder = draft.type === 'addon' ? 'Add-on name' : 'Deck name';
    if (ro) showNotice(`This is a built-in ${packWord()}, so it is read-only. <button id="wsCloneInline" class="primary">Clone it</button> to make a version you can edit.`);
    else hideNotice();
    const b = $('wsCloneInline'); if (b) b.onclick = cloneDeck;
  }
  function showNotice(html, isError = false) { const el = $('wsNotice'); el.innerHTML = isError ? esc(html) : html; el.classList.toggle('err', isError); el.classList.remove('hidden'); }
  function hideNotice() { $('wsNotice').classList.add('hidden'); }

  function renderStats() {
    if (!draft) return;
    const sum = (f) => draft.cards.filter(f).reduce((s, c) => s + c.qty, 0);
    const total = sum(() => true);
    const bits = [
      `<b class="${total < minTotal() || total > LIMIT.maxTotal ? 'bad' : ''}">${total} cards</b>`,
      `${sum((c) => c.kind === 'monster')} monsters`, `${sum((c) => c.kind === 'device')} devices`,
      `${sum((c) => c.kind === 'companion' && !(c.tags || []).includes('gem'))} companions`, `${sum((c) => (c.tags || []).includes('gem'))} gems`,
      `${sum((c) => c.dragon)} with dragon`,
    ];
    renderSettings();
    $('wsStats').innerHTML = bits.join(' · ') + (total < minTotal() ? ` <span class="bad">— needs at least ${minTotal()}</span>` : total > LIMIT.maxTotal ? ` <span class="bad">— at most ${LIMIT.maxTotal}</span>` : '');
  }

  // Deck settings: how the deck shapes the dungeon (saved with the deck)
  const usesWater = (cards) => /waterBreathing|inFlooded|"flooded":true/.test(JSON.stringify(cards));
  function renderSettings() {
    const s = draft.settings, dis = readOnly() ? 'disabled' : '';
    const dry = !s.flooding && usesWater(draft.cards);
    const typeSeg = `<span class="ws-settings-l" title="A deck is a full dungeon deck: a game uses one. An add-on is a set of extra cards: a game can shuffle in any number of them on top of its deck.">Type</span>
      <div class="seg ws-type">${[['deck', 'Deck'], ['addon', 'Add-on']].map(([v, l]) => `<button data-type="${v}" class="${draft.type === v ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div>`;
    $('wsSettings').innerHTML = `${typeSeg}<span class="ws-settings-l" title="Switched on when the host picks this ${packWord()}; the host can still change them">On by default</span>
      ${MODIFIERS.map(([id, label, about]) => `<label class="ws-chk" title="${esc(about)}"><input type="checkbox" data-set="${id}" ${s[id] ? 'checked' : ''} ${dis}> ${label}</label>`).join('')}
      <label class="ws-chk" title="Dragon Presence starts switched on when the host picks this deck: a dragon token prowls the Depths, hunting by sound. The host can still turn it off."><input type="checkbox" data-set="dragonPresence" ${s.dragonPresence ? 'checked' : ''} ${dis}> Dragon Presence Default</label>
      ${draft.type === 'deck' ? `<label class="ws-chk" title="The picture behind the dungeon map in games with this deck">Map background <select id="wsBg" ${dis}>${Object.entries(STATIC?.backgrounds || { map: { name: 'Dungeon map' } }).map(([k, b]) => `<option value="${esc(k)}" ${(s.background || 'map') === k ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>` : ''}
      ${dry ? '<span class="warn">Some cards here only work in flooded rooms: turn flooding on, or they will do little.</span>' : ''}`;
    $('wsSettings').querySelectorAll('[data-set]').forEach((el) => { el.onchange = () => { if (readOnly()) return; draft.settings[el.dataset.set] = el.checked; changed(); }; });
    if ($('wsBg')) $('wsBg').onchange = (e) => { if (readOnly()) return; if (e.target.value === 'map') delete draft.settings.background; else draft.settings.background = e.target.value; changed(); };
    $('wsSettings').querySelectorAll('[data-type]').forEach((el) => { el.onclick = () => { if (readOnly() || draft.type === el.dataset.type) return; draft.type = el.dataset.type; renderAll(); }; });
  }

  function renderFilters() {
    $('wsKinds').innerHTML = FILTERS.map(([k, l]) => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('');
  }

  const matches = (c) => {
    const tags = c.tags || [];
    if (filter === 'gem' && !tags.includes('gem')) return false;
    if (filter === 'companion' && (c.kind !== 'companion' || tags.includes('gem'))) return false;
    if ((filter === 'monster' || filter === 'device') && c.kind !== filter) return false;
    if (filter === 'dragon' && !c.dragon) return false;
    if (query && !`${c.name} ${c.text}`.toLowerCase().includes(query)) return false;
    return true;
  };
  function renderGrid() {
    if (!draft) return;
    const rows = draft.cards.map((c, i) => ({ c, i })).filter(({ c }) => matches(c))
      .sort((a, b) => KIND_ORDER[a.c.kind] - KIND_ORDER[b.c.kind] || (a.c.cost ?? a.c.swords) - (b.c.cost ?? b.c.swords) || a.c.name.localeCompare(b.c.name));
    $('wsGrid').innerHTML = rows.map(({ c, i }) => `<div class="ws-tile ${i === sel ? 'sel' : ''}" data-card="${i}" tabindex="0" role="button" aria-label="${esc(c.name)}, ${c.qty} copies">${cardHTML(preview(c), { count: c.qty, playable: i === sel })}</div>`).join('')
      + (readOnly() ? '' : `<button class="ws-add" id="wsAdd" title="Create a new card in this deck"><span>＋</span>New card</button>`)
      + (!rows.length && readOnly() ? '<p class="muted">No cards match.</p>' : '');
    const add = $('wsAdd'); if (add) add.onclick = addCard;
  }

  function renderPreview() {
    const c = draft?.cards[sel];
    const el = $('wsEditor').querySelector('.ws-preview');
    if (c && el) el.innerHTML = cardHTML(preview(c), { count: c.qty });
  }

  // number stepper
  const stepper = (f, v, lo, hi, dis) => `<span class="ws-step"><button data-step="${f}" data-d="-1" ${dis} aria-label="less">−</button><input type="number" data-f="${f}" value="${v ?? 0}" min="${lo}" max="${hi}" ${dis}><button data-step="${f}" data-d="1" ${dis} aria-label="more">＋</button></span>`;

  function renderEditor() {
    const box = $('wsEditor');
    const y = box.scrollTop;
    refs = [];
    const c = draft?.cards[sel];
    if (!c) {
      box.innerHTML = `<div class="ws-empty"><p>Select a card to ${readOnly() ? 'see its details' : 'edit it'}.</p>${readOnly() ? '' : '<p class="muted">Or add a new one with the ＋ tile.</p>'}</div>`;
      return;
    }
    const dis = readOnly() ? 'disabled' : '';
    const sub = (c.tags || [])[0] || 'companion';
    const slots = SLOTS[c.kind];
    box.innerHTML = `
      <div class="ws-edhead"><h3>${readOnly() ? 'Card' : 'Edit card'}</h3><button class="defer" id="wsSheetClose" title="Close the editor (Esc)">✕ Close</button></div>
      <div class="ws-edbody"><div class="ws-edside">
      <div class="ws-preview"></div>
      <label class="ws-f"><span>Name</span><input data-f="name" maxlength="32" value="${esc(c.name)}" ${dis}></label>
      <div class="ws-f"><span>Type</span><div class="seg">${[['monster', 'Monster'], ['device', 'Device'], ['companion', 'Companion / item']].map(([k, l]) => `<button data-kind="${k}" class="${c.kind === k ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div></div>
      ${c.kind === 'companion' ? `<div class="ws-f"><span>Subtype</span><div class="seg">${SUBTYPES.map(([k, l]) => `<button data-sub="${k}" class="${sub === k ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div></div>
      <div class="ws-f"><span>Traits</span><div>${TRAITS.map(([k, l]) => `<label class="ws-chk"><input type="checkbox" data-f="trait" data-trait="${k}" ${(c.tags || []).includes(k) ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}</div></div>` : ''}
      <div class="ws-grid2">
        <label class="ws-f"><span>Copies</span>${stepper('qty', c.qty, 1, 10, dis)}</label>
        ${c.kind === 'monster' ? `<label class="ws-f"><span>Swords to defeat</span>${stepper('swords', c.swords, 0, 20, dis)}</label>` : `<label class="ws-f"><span>Skill cost</span>${stepper('cost', c.cost, 0, 20, dis)}</label>`}
        <label class="ws-f"><span>Points</span>${stepper('points', c.points, -5, 20, dis)}</label>
        <div class="ws-f"><span>Symbols</span><label class="ws-chk"><input type="checkbox" data-f="dragon" ${c.dragon ? 'checked' : ''} ${dis}> Dragon attack</label><label class="ws-chk"><input type="checkbox" data-f="danger" ${c.danger ? 'checked' : ''} ${dis}> Danger</label></div>
      </div>
      </div><div class="ws-edmain">
      ${slots.map(([s, l]) => `<div class="ws-slot"><h4>${l}</h4>${effectList(c[s] || (c[s] = []), dis)}</div>`).join('')}
      <div class="ws-slot"><h4>Special rules</h4>
        <div class="ws-fxrow"><label>${{ monster: 'Can be fought', device: 'Can be used' }[c.kind] || 'Can be acquired'} <select data-f="where" ${dis}>${PLACES.map(([k, l]) => `<option value="${k}" ${(c.where || '') === k ? 'selected' : ''}>${l.toLowerCase()}</option>`).join('')}</select></label></div>
        ${c.kind === 'companion' ? `<div class="ws-fxrow"><label>End-game bonus <select data-f="esKind" ${dis}>${BONUSES.map(([k, l]) => `<option value="${k}" ${bonusKind(c.endScore) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${endScoreParams(c, dis)}</div>` : ''}
      </div>
      <label class="ws-f"><span>Card text <button class="defer ws-auto" id="wsAutoText" ${dis} title="Write the text from the effects above">Write from effects</button></span><textarea data-f="text" rows="3" maxlength="240" ${dis}>${esc(c.text)}</textarea>
        <small class="muted">${autoText.has(c) ? 'Follows the effects as you edit them; type here to write your own.' : 'Shown to players. The effects above are what the game actually does.'}</small></label>
      ${c.baseId && STATIC?.cards?.[c.baseId] && /At game end/i.test(STATIC.cards[c.baseId].text) ? '<p class="muted">This card keeps its special end-of-game scoring from the base game.</p>' : ''}
      ${readOnly() ? '' : `<div class="ws-cardbtns"><button id="wsDup">Duplicate</button><button id="wsRemove" class="danger">Remove from deck</button></div>`}
      </div></div>`;
    renderPreview();
    box.scrollTop = y;
    const on = (id, f) => { const el = $(id); if (el) el.onclick = f; };
    on('wsSheetClose', closeEditor);
    on('wsDup', duplicateCard); on('wsRemove', removeCard);
    on('wsAutoText', () => { c.text = writeText(c); autoText.add(c); changed({ editor: true }); });
  }

  function effectList(list, dis) {
    const r = refs.push({ list }) - 1;
    const rows = list.map((e, i) => effectRow(list, i, dis)).join('');
    return `<div class="ws-effects">${rows || '<div class="muted ws-none">Nothing.</div>'}${dis ? '' : `<button class="ws-addfx" data-ref="${r}" data-act="add">＋ Add effect</button>`}</div>`;
  }

  function typeSelect(r, cur, dis) {
    return `<select data-ref="${r}" data-act="type" ${dis} aria-label="Effect">${TYPES.map(([g, l]) => `<optgroup label="${g}">${l.map(([k, n]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${n}</option>`).join('')}</optgroup>`).join('')}</select>`;
  }

  const cardSelect = (r, act, cur, dis) => {
    const ids = [...new Set([cur, 'secret_tome', 'burgle', ...draft.cards.map((c) => c.id), ...forgedIds()].filter(Boolean))];
    return `<select data-ref="${r}" data-act="${act}" ${dis} aria-label="Card">${ids.map((id) => `<option value="${esc(id)}" ${cur === id ? 'selected' : ''}>${esc(cardName(id))}</option>`).join('')}</select>`;
  };

  function effectRow(list, i, dis) {
    const e = list[i];
    const t = typeOf(e);
    const r = refs.push({ list, i }) - 1;
    let params = '', nested = '';
    if (NUM[t]) params = `<input type="number" data-ref="${r}" data-act="num" value="${e[t]}" min="${NUM[t][0]}" max="${NUM[t][1]}" ${dis} aria-label="Amount">`;
    else if (t === 'buyTomes') params = `<label>gold <input type="number" data-ref="${r}" data-act="tomeGold" value="${e.buyTomes.gold}" min="0" max="20" ${dis}></label><label>tomes <input type="number" data-ref="${r}" data-act="tomeCount" value="${e.buyTomes.count}" min="1" max="3" ${dis}></label>`;
    else if (t === 'freeAcquire') params = `<label>costing up to <input type="number" data-ref="${r}" data-act="freeMax" value="${e.freeAcquire.max}" min="0" max="20" ${dis}></label>
      <select data-ref="${r}" data-act="freeTag" ${dis} aria-label="Card type"><option value="">any card</option>${SUBTYPES.map(([k, l]) => `<option value="${k}" ${e.freeAcquire.tag === k ? 'selected' : ''}>${l.toLowerCase()}s only</option>`).join('')}</select>`;
    else if (t === 'reveal') params = `<select data-ref="${r}" data-act="revealKind" ${dis} aria-label="Room to reveal">${REVEALS.map(([k, l]) => `<option value="${k}" ${e.reveal === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    else if (t === 'trash') {
      const ids = [...new Set(['burgle', 'stumble', 'sidestep', 'scramble', ...draft.cards.map((c) => c.id)])];
      params = `<div class="ws-trash">from ${ZONES.map(([z, l]) => `<label class="ws-chk"><input type="checkbox" data-ref="${r}" data-act="zone" data-zone="${z}" ${e.trash.from.includes(z) ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}
        <label>card <select data-ref="${r}" data-act="match" ${dis}><option value="">any card</option>${ids.map((id) => `<option value="${esc(id)}" ${e.trash.match === id ? 'selected' : ''}>${esc(cardName(id))}</option>`).join('')}</select></label>
        <label class="ws-chk"><input type="checkbox" data-ref="${r}" data-act="optional" ${e.trash.optional ? 'checked' : ''} ${dis}> optional</label></div>`;
    } else if (t === 'transform' || t === 'gainCard') {
      const sel = (act, ids, cur) => `<select data-ref="${r}" data-act="${act}" ${dis} aria-label="Card">${[...new Set([cur, ...ids])].map((id) => `<option value="${esc(id)}" ${cur === id ? 'selected' : ''}>${esc(cardName(id))}</option>`).join('')}</select>`;
      const deckIds = draft.cards.map((c) => c.id);
      if (t === 'gainCard') params = sel('gainCard', [...forgedIds(), 'secret_tome', ...deckIds], e.gainCard);
      else {
        const zones = e.transform.zones || ZONES.map(([z]) => z);
        params = `<label>card ${sel('transformFrom', deckIds, e.transform.from)}</label><label>becomes ${sel('transformTo', [...forgedIds(), ...deckIds], e.transform.to)}</label>
          <div class="ws-trash">in ${ZONES.map(([z, l]) => `<label class="ws-chk"><input type="checkbox" data-ref="${r}" data-act="tzone" data-zone="${z}" ${zones.includes(z) ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}</div>`;
      }
    } else if (t === 'perTag') {
      params = `<select data-ref="${r}" data-act="perTagTag" ${dis} aria-label="Card type">${[...SUBTYPES, ...TRAITS].map(([k, l]) => `<option value="${k}" ${e.perTag.tag === k ? 'selected' : ''}>for each other ${l.toLowerCase()} in play</option>`).join('')}</select>`;
      nested = `<div class="ws-nest"><span class="ws-nl">each time</span>${effectList(e.perTag.effects, dis)}</div>`;
    } else if (t === 'when' || t === 'if') {
      const w = e[t], c = condKey(w);
      params = `<select data-ref="${r}" data-act="cond" ${dis} aria-label="Condition">${CONDS.map(([k, l]) => `<option value="${k}" ${k === c ? 'selected' : ''}>if ${l}</option>`).join('')}</select>`;
      if (CARD_CONDS.includes(c)) params += cardSelect(r, 'condCard', w[c], dis);
      nested = t === 'when' ? `<div class="ws-nest"><span class="ws-nl">then</span>${effectList(e.effects, dis)}</div>`
        : `<div class="ws-nest"><span class="ws-nl">then</span>${effectList(e.then, dis)}<span class="ws-nl">otherwise</span>${effectList(e.else || (e.else = []), dis)}</div>`;
    } else if (t === 'replaceWith') {
      params = cardSelect(r, 'replaceWith', e.replaceWith, dis);
    } else if (t === 'stealCard') {
      params = cardSelect(r, 'stealCard', e.stealCard, dis);
    } else if (t === 'transformDungeon') {
      params = `<label>card ${cardSelect(r, 'tdFrom', e.transformDungeon.from, dis)}</label><label>becomes ${cardSelect(r, 'tdTo', e.transformDungeon.to, dis)}</label>`;
    } else if (t === 'discardThen') nested = `<div class="ws-nest"><span class="ws-nl">after discarding</span>${effectList(e.discardThen, dis)}</div>`;
    else if (t === 'choose') {
      const most = Math.min(3, e.choose.length - 1);
      params = `<label title="How many different options the player picks">pick <select data-ref="${r}" data-act="pick" ${dis}>${[1, 2, 3].filter((n) => n <= most).map((n) => `<option value="${n}" ${(e.pick || 1) === n ? 'selected' : ''}>${NUMBER[n]}</option>`).join('')}</select> of these</label>`;
      nested = `<div class="ws-nest">${e.choose.map((o, j) => {
        const or = refs.push({ list, i, j }) - 1;
        return `<div class="ws-opt"><div class="ws-optrow"><span class="ws-nl">option ${j + 1}</span><input data-ref="${or}" data-act="label" maxlength="40" value="${esc(o.label)}" ${dis} aria-label="Option label">
          <label title="Only offered if the player has this much gold">needs gold <input type="number" data-ref="${or}" data-act="needGold" value="${o.requires?.gold || 0}" min="0" max="20" ${dis}></label>
          <label class="ws-chk" title="Only offered in a flooded room"><input type="checkbox" data-ref="${or}" data-act="needWater" ${o.requires?.flooded ? 'checked' : ''} ${dis}> flooded only</label>
          ${dis || e.choose.length <= 2 ? '' : `<button class="ws-x" data-ref="${or}" data-act="delOpt" title="Remove this option">✕</button>`}</div>${effectList(o.effects, dis)}</div>`;
      }).join('')}${dis || e.choose.length >= 4 ? '' : `<button class="ws-addfx" data-ref="${r}" data-act="addOpt">＋ Add option</button>`}</div>`;
    }
    const tools = dis ? '' : `<span class="ws-tools"><button data-ref="${r}" data-act="up" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button><button data-ref="${r}" data-act="down" ${i === list.length - 1 ? 'disabled' : ''} title="Move down">↓</button><button class="ws-x" data-ref="${r}" data-act="del" title="Remove effect">✕</button></span>`;
    return `<div class="ws-fx"><div class="ws-fxrow">${typeSelect(r, t, dis)}${params}${tools}</div>${nested}</div>`;
  }

  // ---------- editor events ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
  const RANGE = { qty: [1, 10], cost: [0, 20], swords: [0, 20], points: [-5, 20] };
  const BONUS_DEFAULT = { withCard: { withCard: 'secret_tome', points: 3 }, perCard: { perCard: 'secret_tome', points: 2 }, perGold: { perGold: 5, points: 1 }, mastery: { mastery: true, points: 10 }, treasures: { treasures: 2, points: 4 }, marketItems: { marketItems: 3, points: 7 } };
  function endScoreParams(c, dis) {
    const es = c.endScore, k = bonusKind(es);
    if (!k) return '';
    const pts = `<label>points <input type="number" data-f="esPoints" value="${es.points}" min="1" max="20" ${dis}></label>`;
    if (k === 'perCard' || k === 'withCard') {
      const ids = [...new Set([es[k], 'secret_tome', 'burgle', ...draft.cards.map((x) => x.id), ...forgedIds()])];
      return `<label>${k === 'perCard' ? 'per' : 'with'} <select data-f="esArg" ${dis}>${ids.map((id) => `<option value="${esc(id)}" ${es[k] === id ? 'selected' : ''}>${esc(cardName(id))}</option>`).join('')}</select></label>${pts}`;
    }
    if (k === 'perGold') return `${pts}<label>per <input type="number" data-f="esArg" value="${es.perGold}" min="1" max="20" ${dis}> gold</label>`;
    if (k === 'treasures') return `${pts}<label>needs <input type="number" data-f="esArg" value="${es.treasures}" min="1" max="3" ${dis}> different</label>`;
    if (k === 'marketItems') return `${pts}<label>needs <input type="number" data-f="esArg" value="${es.marketItems}" min="1" max="6" ${dis}> items</label>`;
    return pts;
  }

  function onField(el) {
    const c = draft.cards[sel];
    const f = el.dataset.f;
    if (f === 'name') { c.name = el.value.slice(0, 32); return changed(); }
    if (f === 'text') { c.text = el.value.slice(0, 240); autoText.delete(c); return changed(); }
    if (f === 'where') { if (el.value) c.where = el.value; else delete c.where; return changed(); }
    if (f === 'esKind') { if (el.value) c.endScore = { ...BONUS_DEFAULT[el.value] }; else delete c.endScore; return changed({ editor: true }); }
    if (f === 'esPoints') { if (el.value === '') return; c.endScore.points = clamp(el.value, 1, 20); return changed(); }
    if (f === 'esArg') {
      const k = bonusKind(c.endScore);
      if (k === 'perCard' || k === 'withCard') c.endScore[k] = el.value;
      else if (el.value === '') return;
      else if (k === 'perGold') c.endScore.perGold = clamp(el.value, 1, 20);
      else if (k === 'treasures') c.endScore.treasures = clamp(el.value, 1, 3);
      else if (k === 'marketItems') c.endScore.marketItems = clamp(el.value, 1, 6);
      return changed();
    }
    if (f === 'trait') {
      const k = el.dataset.trait, rest = (c.tags || []).filter((x) => x !== k);
      c.tags = el.checked ? [...rest, k] : rest;
      c.tags = [...SUBTYPES, ...TRAITS].map(([x]) => x).filter((x) => c.tags.includes(x)); // subtype first
      return changed();
    }
    if (f === 'dragon' || f === 'danger') { if (el.checked) c[f] = true; else delete c[f]; return changed(); }
    if (RANGE[f]) { if (el.value === '' || el.value === '-') return; c[f] = clamp(el.value, ...RANGE[f]); return changed(); }
  }

  function setKind(kind) {
    const c = draft.cards[sel];
    if (c.kind === kind) return;
    const oldMain = SLOTS[c.kind][0][0], newMain = SLOTS[kind][0][0];
    const main = c[oldMain] || [];
    delete c[oldMain];
    for (const s of ['play', 'use', 'defeat', 'acquire', 'discard']) if (!SLOTS[kind].some(([k]) => k === s)) delete c[s];
    c[newMain] = main;
    if (kind === 'monster') { c.swords = c.cost ?? 2; delete c.cost; delete c.tags; }
    else { if (c.cost == null) c.cost = c.swords ?? 3; delete c.swords; }
    if (kind === 'companion') c.tags = c.tags?.length ? c.tags : ['companion']; else delete c.tags;
    c.kind = kind;
    changed({ editor: true });
  }

  function onEffect(el, ev) {
    const h = refs[Number(el.dataset.ref)];
    if (!h) return;
    const act = el.dataset.act;
    const e = h.i != null ? h.list[h.i] : null;
    const num = (v, lo, hi) => clamp(v, lo, hi);
    let structural = true;
    switch (act) {
      case 'add': h.list.push({ skill: 1 }); break;
      case 'del': h.list.splice(h.i, 1); break;
      case 'up': [h.list[h.i - 1], h.list[h.i]] = [h.list[h.i], h.list[h.i - 1]]; break;
      case 'down': [h.list[h.i + 1], h.list[h.i]] = [h.list[h.i], h.list[h.i + 1]]; break;
      case 'type': h.list[h.i] = fresh(el.value); break;
      case 'num': { if (el.value === '' || el.value === '-') return; const t = typeOf(e); e[t] = num(el.value, NUM[t][0], NUM[t][1]); structural = false; break; }
      case 'tomeGold': e.buyTomes.gold = num(el.value, 0, 20); structural = false; break;
      case 'tomeCount': e.buyTomes.count = num(el.value, 1, 3); structural = false; break;
      case 'zone': {
        const z = el.dataset.zone;
        const from = new Set(e.trash.from);
        if (el.checked) from.add(z); else if (from.size > 1) from.delete(z); else { el.checked = true; return toast('Pick at least one place to trash from'); }
        e.trash.from = ZONES.map(([k]) => k).filter((k) => from.has(k));
        structural = false; break;
      }
      case 'match': if (el.value) e.trash.match = el.value; else delete e.trash.match; structural = false; break;
      case 'optional': if (el.checked) e.trash.optional = true; else delete e.trash.optional; structural = false; break;
      case 'cond': e['if' in e ? 'if' : 'when'] = el.value === 'otherCompanion' ? { otherCompanion: true } : el.value === 'inFlooded' ? { inFlooded: true } : el.value === 'inDepths' ? { inDepths: true } : el.value === 'inPlayOrDiscard' ? { inPlayOrDiscard: 'secret_tome' } : el.value === 'inPlay' ? { inPlay: draft.cards[0]?.id || 'secret_tome' } : { has: el.value }; break;
      case 'condCard': { const key = 'if' in e ? 'if' : 'when'; e[key] = { [condKey(e[key])]: el.value }; structural = false; break; }
      case 'replaceWith': e.replaceWith = el.value; structural = false; break;
      case 'stealCard': e.stealCard = el.value; structural = false; break;
      case 'tdFrom': e.transformDungeon.from = el.value; structural = false; break;
      case 'tdTo': e.transformDungeon.to = el.value; structural = false; break;
      case 'transformFrom': e.transform.from = el.value; structural = false; break;
      case 'transformTo': e.transform.to = el.value; structural = false; break;
      case 'tzone': {
        const all = ZONES.map(([k]) => k), z = el.dataset.zone;
        const from = new Set(e.transform.zones || all);
        if (el.checked) from.add(z); else if (from.size > 1) from.delete(z); else { el.checked = true; return toast('Pick at least one place to look'); }
        if (from.size === all.length) delete e.transform.zones; else e.transform.zones = all.filter((k) => from.has(k));
        structural = false; break;
      }
      case 'gainCard': e.gainCard = el.value; structural = false; break;
      case 'perTagTag': e.perTag.tag = el.value; structural = false; break;
      case 'freeMax': if (el.value === '') return; e.freeAcquire.max = num(el.value, 0, 20); structural = false; break;
      case 'revealKind': e.reveal = el.value; structural = false; break;
      case 'freeTag': if (el.value) e.freeAcquire.tag = el.value; else delete e.freeAcquire.tag; structural = false; break;
      case 'addOpt': e.choose.push({ label: 'Draw a card', effects: [{ draw: 1 }] }); break;
      case 'delOpt': e.choose.splice(h.j, 1); if (e.pick >= e.choose.length) { if (e.choose.length > 2) e.pick = e.choose.length - 1; else delete e.pick; } break;
      case 'pick': { const n = num(el.value, 1, 3); if (n > 1) e.pick = n; else delete e.pick; break; }
      case 'label': e.choose[h.j].label = el.value.slice(0, 40); structural = false; break;
      case 'needGold': case 'needWater': {
        const o = e.choose[h.j];
        const req = { ...o.requires };
        if (act === 'needGold') { const g = num(el.value, 0, 20); if (g) req.gold = g; else delete req.gold; }
        else if (el.checked) req.flooded = true; else delete req.flooded;
        if (Object.keys(req).length) o.requires = req; else delete o.requires;
        structural = false; break;
      }
      default: return;
    }
    if (ev?.type === 'input' && structural) return; // structural changes come from clicks/changes only
    changed({ editor: structural });
  }

  // ---------- wiring ----------
  $('workshopBtn').onclick = open;
  $('wsBack').onclick = close;
  // a new deck starts as a copy of the base game's cards
  $('wsNew').onclick = async () => {
    if (dirty() && !await askConfirm('You have unsaved changes. Start a new deck and lose them?', { ok: 'New deck', danger: true })) return;
    try { const base = await api('GET', '/base'); create({ name: 'My deck', type: 'deck', cards: base.cards }, 'New deck created from the base game\'s cards'); } catch (e) { toast(e.message); }
  };
  $('wsNewAddon').onclick = async () => {
    if (dirty() && !await askConfirm('You have unsaved changes. Start a new add-on and lose them?', { ok: 'New add-on', danger: true })) return;
    const c = { id: uidCard(), name: 'New card', kind: 'companion', tags: ['companion'], qty: 1, cost: 3, points: 0, text: '', play: [{ skill: 2 }] };
    c.text = writeText(c);
    create({ name: 'My add-on', type: 'addon', cards: [c] }, 'New add-on created: add cards to shuffle into any deck');
  };
  $('wsImport').onclick = () => $('wsFile').click();
  $('wsFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importDeck(f); };
  $('wsClone').onclick = cloneDeck;
  $('wsDelete').onclick = deleteDeck;
  $('wsExport').onclick = exportDeck;
  $('wsSave').onclick = save;
  $('wsName').oninput = (e) => { if (!readOnly()) { draft.name = e.target.value; renderBar(); } };
  $('wsDeckList').onclick = (e) => { const b = e.target.closest('[data-deck]'); if (b) selectDeck(b.dataset.deck); };
  $('wsDeckSel').onchange = (e) => selectDeck(e.target.value);
  $('wsKinds').onclick = (e) => { const b = e.target.closest('[data-filter]'); if (b) { filter = b.dataset.filter; renderFilters(); renderGrid(); } };
  $('wsSearch').oninput = (e) => { query = e.target.value.trim().toLowerCase(); renderGrid(); };
  $('wsGrid').onclick = (e) => { const t = e.target.closest('[data-card]'); if (t) selectCard(Number(t.dataset.card)); };
  $('wsGrid').onkeydown = (e) => { const t = e.target.closest('[data-card]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectCard(Number(t.dataset.card)); } };

  const ed = $('wsEditor');
  ed.addEventListener('input', (e) => {
    if (readOnly()) return;
    if (e.target.dataset.f && e.target.tagName !== 'SELECT' && e.target.type !== 'checkbox') onField(e.target);
    else if (e.target.dataset.ref != null && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') onEffect(e.target, e);
  });
  ed.addEventListener('change', (e) => {
    if (readOnly()) return;
    const t = e.target;
    if (t.dataset.f && (t.type === 'checkbox' || t.tagName === 'SELECT')) onField(t);
    else if (t.dataset.f && t.type === 'number') { const c = draft.cards[sel]; const v = RANGE[t.dataset.f] ? c[t.dataset.f] : t.dataset.f === 'esPoints' ? c.endScore?.points : c.endScore?.[bonusKind(c.endScore)]; if (v != null) t.value = v; } // show the clamped value
    else if (t.dataset.ref != null && (t.tagName === 'SELECT' || t.type === 'checkbox')) onEffect(t, e);
    else if (t.dataset.ref != null && t.type === 'number') t.value = clamp(t.value, Number(t.min), Number(t.max)); // show the clamped value
  });
  ed.addEventListener('click', (e) => {
    if (readOnly()) return;
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const c = draft.cards[sel];
    if (b.dataset.kind) setKind(b.dataset.kind);
    else if (b.dataset.sub) { c.tags = [b.dataset.sub, ...(c.tags || []).filter((x) => TRAITS.some(([k]) => k === x))]; changed({ editor: true }); }
    else if (b.dataset.step) { const f = b.dataset.step; c[f] = clamp((c[f] ?? 0) + Number(b.dataset.d), ...RANGE[f]); changed({ editor: true }); }
    else if (b.dataset.ref != null) onEffect(b, e);
  });

  document.addEventListener('keydown', (e) => {
    if ($('workshop').classList.contains('hidden')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    else if (e.key === 'Escape' && sel != null && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) closeEditor();
  });
  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  $('wsBackdrop').onclick = closeEditor;
})();
