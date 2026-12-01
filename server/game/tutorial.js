// Tutorial games: one player against a single easy, patient bot, with the lesson's modifier (and its
// add-on) switched on, and a gentle opening hand so the first turns can teach skill, boots and Clank!.
// Modifier lessons also stock the dungeon so the add-on's cards can be tried at once: the opening
// Dungeon Row is a showcase of them, and the rest come up every other card from the top of the deck.
import { BUILTIN_BY_ID } from './cards/decks.js';
import { def } from './cards/index.js';
import { GameError } from './engine.js';
import { shuffle } from './util.js';

// row: the opening Dungeon Row (cheap, no dragon symbol, no Arrive effect, so the game starts quietly).
// rubble: tunnels already collapsed when the game starts, so there is something to dig out.
export const LESSONS = {
  basics: {},
  dragonPresence: { presence: true, addon: 'dragon-presence', row: ['hush_powder', 'dragon_spotter', 'dragon_bell', 'scale_cloak', 'hush_powder', 'wyrm_cultist'] },
  caveIns: { mod: 'caveIns', addon: 'cave-ins', rubble: 2, row: ['rubble_pick', 'explosives', 'shoring_crew', 'enrage', 'support_beams', 'rubble_pick'] },
  flooding: { mod: 'flooding', addon: 'sunken-treasures', row: ['mermaid', 'merling', 'shrine_of_the_mermaid', 'short_cut', 'climbing_gear', 'mermaid'] },
  mineCarts: { mod: 'mineCarts', addon: 'mine-carts', row: ['axle_grease', 'brakeman', 'mine_lift', 'axle_grease', 'brakeman'] },
  darkness: { mod: 'darkness', addon: 'darkness', row: ['torch', 'pedlar', 'vault_chart', 'wandering_cleric', 'monkey_tracks', 'lantern_bearer'] },
};

// The first two hands: Scramble, 3 Burgle and a Stumble (4 Skill, 1 Boot, 1 Clank!), then Sidestep,
// 3 Burgle and the other Stumble (3 Skill, 1 Boot, 1 Clank!). After that the deck shuffles as usual.
const OPENING = [['scramble', 'burgle', 'burgle', 'burgle', 'stumble'], ['sidestep', 'burgle', 'burgle', 'burgle', 'stumble']];

// Puts the showcase cards in the row (any slots left over are filled from the deck, skipping dragon
// symbols) and deals the add-on's other cards in every other card at the top of the dungeon deck.
function stockDungeon(game, ids, rowIds) {
  const all = [...game.dungeonRow.filter(Boolean), ...game.dungeonDeck];
  const pull = (pred) => { const i = all.findIndex(pred); return i < 0 ? null : all.splice(i, 1)[0]; };
  const row = rowIds.map((id) => pull((c) => c.id === id)).filter(Boolean);
  const quiet = (c) => !ids.has(c.id) && !def(c).dragon && !def(c).arrive;
  while (row.length < 6) row.push(pull((c) => quiet(c) && (def(c).cost ?? 9) <= 3) || pull(quiet) || all.shift()); // something cheap
  const extras = shuffle(all.filter((c) => ids.has(c.id)));
  const base = shuffle(all.filter((c) => !ids.has(c.id)));
  const deck = extras.flatMap((c) => [c, ...base.splice(0, 1)]).concat(base);
  game.dungeonRow = row;
  game.dungeonDeck = deck;
}

// `game` is a lobby game holding just the learner. Adds the bot, sets the lesson up and starts it.
export function startTutorial(game, lesson, botName) {
  const L = LESSONS[lesson];
  if (!L) throw new GameError('No such tutorial');
  game.options.tutorial = lesson;
  game.addPlayer(botName, { bot: true });
  game.setOption('botLevel', 'easy');
  game.setOption('botPace', 'patient');
  if (L.addon) {
    const pack = BUILTIN_BY_ID[L.addon];
    game.chooseAddons([pack]);
    const ids = new Set(pack.cards.map((c) => c.id));
    game.options.tutorialCards = [...ids]; // the client points these out
    game.stackDungeon = (g) => stockDungeon(g, ids, L.row || []);
  }
  if (L.presence) { game.setOption('dragonPresence', true); game.setOption('dragonAwareness', 'slumbering'); }
  if (L.mod) game.setOption(L.mod, true);
  game.start();
  delete game.stackDungeon;
  for (let i = 0; i < (L.rubble || 0); i++) game.caveIn(null);
  const p = game.players.find((x) => !x.bot);
  const cards = [...p.hand, ...p.deck];
  const take = (ids) => ids.map((id) => cards.splice(cards.findIndex((c) => c.id === id), 1)[0]);
  const [first, second] = OPENING.map(take);
  p.hand = first;
  p.deck = [...second, ...cards];
  return p;
}
