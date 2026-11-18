// Tutorial games: one player against a single easy, patient bot, with the lesson's modifier (and its
// add-on) switched on, and a gentle opening hand so the first turns can teach skill, boots and Clank!.
import { BUILTIN_BY_ID } from './cards/decks.js';
import { GameError } from './engine.js';

export const LESSONS = {
  basics: {},
  dragonPresence: { presence: true, addon: 'dragon-presence' },
  caveIns: { mod: 'caveIns', addon: 'cave-ins' },
  flooding: { mod: 'flooding', addon: 'sunken-treasures' },
  mineCarts: { mod: 'mineCarts', addon: 'mine-carts' },
  darkness: { mod: 'darkness', addon: 'darkness' },
};

// The first two hands: Scramble, 3 Burgle and a Stumble (4 Skill, 1 Boot, 1 Clank!), then Sidestep,
// 3 Burgle and the other Stumble (3 Skill, 1 Boot, 1 Clank!). After that the deck shuffles as usual.
const OPENING = [['scramble', 'burgle', 'burgle', 'burgle', 'stumble'], ['sidestep', 'burgle', 'burgle', 'burgle', 'stumble']];

// `game` is a lobby game holding just the learner. Adds the bot, sets the lesson up and starts it.
export function startTutorial(game, lesson, botName) {
  const L = LESSONS[lesson];
  if (!L) throw new GameError('No such tutorial');
  game.options.tutorial = lesson;
  game.addPlayer(botName, { bot: true });
  game.setOption('botLevel', 'easy');
  game.setOption('botPace', 'patient');
  if (L.addon) game.chooseAddons([BUILTIN_BY_ID[L.addon]]);
  if (L.presence) { game.setOption('dragonPresence', true); game.setOption('dragonAwareness', 'slumbering'); }
  if (L.mod) game.setOption(L.mod, true);
  game.start();
  const p = game.players.find((x) => !x.bot);
  const cards = [...p.hand, ...p.deck];
  const take = (ids) => ids.map((id) => cards.splice(cards.findIndex((c) => c.id === id), 1)[0]);
  const [first, second] = OPENING.map(take);
  p.hand = first;
  p.deck = [...second, ...cards];
  return p;
}
