// Tutorial games: one easy bot, a stacked opening hand, and each lesson's add-on and modifier switched on.
import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { LESSONS, startTutorial } from '../server/game/tutorial.js';
import { def } from '../server/game/cards/index.js';

const tutorial = (lesson) => { const g = new Game('TUT'); g.addPlayer('Learner'); const p = startTutorial(g, lesson, 'Bot'); return { g, p }; };

test('a tutorial starts at once with the learner first, against one easy, patient bot', () => {
  const { g, p } = tutorial('basics');
  assert.equal(g.phase, 'playing');
  assert.equal(g.options.tutorial, 'basics');
  assert.equal(g.players.length, 2);
  assert.equal(g.currentPlayer(), p);
  const bot = g.players.find((x) => x.bot);
  assert.ok(bot);
  assert.equal(g.options.botLevel, 'easy');
  assert.equal(g.options.botPace, 'patient');
  assert.deepEqual(g.options.addons, []);
});

test('the opening hands are stacked: 4 Skill then 3 Skill, a Boot and one Clank! each', () => {
  const { p } = tutorial('basics');
  assert.deepEqual(p.hand.map((c) => c.id).sort(), ['burgle', 'burgle', 'burgle', 'scramble', 'stumble']);
  assert.deepEqual(p.deck.slice(0, 5).map((c) => c.id).sort(), ['burgle', 'burgle', 'burgle', 'sidestep', 'stumble']);
  assert.equal(p.hand.length + p.deck.length, 10);
});

test('each modifier lesson switches on its add-on and rule', () => {
  for (const [lesson, L] of Object.entries(LESSONS)) {
    if (lesson === 'basics') continue;
    const { g } = tutorial(lesson);
    if (L.addon) assert.ok(g.options.addons.includes(L.addon), lesson);
    if (L.mod) assert.equal(g.options.modifiers[L.mod], true, lesson);
    if (L.presence) assert.ok(g.dragonToken, lesson);
  }
  assert.throws(() => tutorial('nope'), /No such tutorial/);
});

test('modifier lessons open with the add-on in the Dungeon Row and deal the rest in every other card', () => {
  for (const [lesson, L] of Object.entries(LESSONS)) {
    if (!L.addon) continue;
    const { g } = tutorial(lesson);
    const ids = new Set(g.options.tutorialCards);
    assert.ok(ids.size > 0, lesson);
    assert.deepEqual(g.dungeonRow.slice(0, L.row.length).map((c) => c.id), L.row, lesson);
    assert.equal(g.dungeonRow.filter(Boolean).length, 6, lesson);
    // nothing in the opening row makes the dragon attack, and no card went missing
    assert.ok(g.dungeonRow.every((c) => !def(c).dragon), lesson);
    assert.equal(g.dungeonRow.length + g.dungeonDeck.length, Object.values(g.deckCounts).reduce((s, n) => s + n, 0), lesson);
    const left = g.dungeonDeck.filter((c) => ids.has(c.id)).length;
    const top = g.dungeonDeck.slice(0, 2 * left);
    assert.equal(top.filter((c) => ids.has(c.id)).length, left, `${lesson}: add-on cards come up every other card`);
  }
});

test('the Cave-ins lesson starts with rubble to dig out', () => {
  const { g } = tutorial('caveIns');
  assert.equal(g.board.tunnels.filter(([, , o]) => o?.collapsed).length, 2);
});

test('the basics lesson leaves the dungeon deck alone', () => {
  const { g } = tutorial('basics');
  assert.equal(g.options.tutorialCards, undefined);
  assert.equal(g.stackDungeon, undefined);
});
