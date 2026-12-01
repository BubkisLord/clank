import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { MAJOR_SECRETS, MINOR_SECRETS, SECRET_DEFS, activePools, secretsIn } from '../server/game/secrets.js';

const MODS = ['flooding', 'caveIns', 'mineCarts', 'darkness'];
function setup(set = {}) {
  const g = new Game('T');
  g.addPlayer('P0'); g.addPlayer('P1');
  g.options.autoEnd = false;
  for (const [k, v] of Object.entries(set)) g.setOption(k, v);
  g.start();
  return g;
}
const tokens = (g) => Object.values(g.rooms).flatMap((rs) => [rs.majorSecret, ...rs.minorSecrets]).filter(Boolean).map((s) => SECRET_DEFS[s.id]);

test('every secret has a known pool, and every pool has Major and Minor tokens', () => {
  const all = [...MAJOR_SECRETS, ...MINOR_SECRETS];
  for (const pool of ['base', 'extra', ...MODS, 'dragonPresence']) {
    assert.ok(MAJOR_SECRETS.some((s) => (s.pool || 'base') === pool), `major ${pool}`);
    assert.ok(MINOR_SECRETS.some((s) => (s.pool || 'base') === pool), `minor ${pool}`);
  }
  for (const s of all) assert.ok(['base', 'extra', ...MODS, 'dragonPresence'].includes(s.pool || 'base'), s.id);
  assert.ok(MAJOR_SECRETS.every((s) => s.major) && MINOR_SECRETS.every((s) => !s.major));
});

test('a plain game only deals the rulebook tokens', () => {
  for (let i = 0; i < 5; i++) assert.ok(tokens(setup()).every((d) => !d.pool));
});

test('Extra secrets is off by default and adds the generic tokens when ticked', () => {
  assert.equal(new Game('T').options.extraSecrets, false);
  assert.deepEqual([...activePools({ extraSecrets: true })].sort(), ['base', 'extra']);
  let seen = false;
  for (let i = 0; i < 10 && !seen; i++) seen = tokens(setup({ extraSecrets: true })).some((d) => d.pool === 'extra');
  assert.ok(seen);
});

test('a modifier or Dragon Presence adds its own secrets automatically', () => {
  for (const k of [...MODS, 'dragonPresence']) {
    const pools = activePools(k === 'dragonPresence' ? { dragonPresence: true } : { modifiers: { [k]: true } });
    assert.ok(pools.has(k) && !pools.has('extra'), k);
    assert.ok(secretsIn([...MAJOR_SECRETS, ...MINOR_SECRETS], pools).some((s) => s.pool === k), k);
    let seen = false;
    for (let i = 0; i < 15 && !seen; i++) seen = tokens(setup({ [k]: true })).some((d) => d.pool === k);
    assert.ok(seen, `${k} tokens show up`);
  }
});

test('new held tokens work: Muffling Draught removes Clank!, Scroll of Blinking teleports', () => {
  const g = setup({ extraSecrets: true });
  const p = g.currentPlayer();
  g.addClank(p, 3);
  const before = g.clankArea[p.id];
  g.takeSecret(p, { id: 'muffling_draught', major: false });
  const bomb = p.secrets.find((s) => s.id === 'muffling_draught');
  assert.ok(g.legalFor(p).usefulSecrets.includes(bomb.uid));
  g.act(p.id, { type: 'useSecret', uid: bomb.uid });
  assert.equal(g.clankArea[p.id], before - 2);
  g.takeSecret(p, { id: 'scroll_of_blinking', major: false });
  g.act(p.id, { type: 'useSecret', uid: p.secrets.find((s) => s.id === 'scroll_of_blinking').uid });
  assert.equal(g.turn.teleports, 1);
});

test('keep tokens score their points', () => {
  const g = setup({ extraSecrets: true });
  const p = g.currentPlayer();
  g.takeSecret(p, { id: 'jeweled_idol', major: true });
  g.takeSecret(p, { id: 'silver_ring', major: false });
  assert.equal(g.score(p, true).breakdown.secrets, 7);
});

test('Gold Vein pays at least 1 gold with no rubble', () => {
  const g = setup({ caveIns: true });
  const p = g.currentPlayer();
  const before = p.gold;
  g.takeSecret(p, { id: 'gold_vein', major: false });
  g.process();
  assert.equal(p.gold, before + Math.max(1, g.collapsedTunnels().length));
});
