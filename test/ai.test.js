import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction, STYLES, LEVELS, PACES } from '../server/game/ai.js';

function botGame(n, level = 'medium') {
  const g = new Game('AI');
  for (let i = 0; i < n; i++) g.addPlayer(`Bot ${i}`, { bot: true });
  g.setOption('botLevel', level);
  g.start();
  let steps = 0;
  while (g.phase === 'playing' && steps++ < 20000) {
    const actor = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
    const a = nextAction(g, actor);
    assert.ok(a, 'bot must always have a move when it is its turn');
    g.act(actor.id, a); // throws on an illegal action
  }
  return g;
}

for (const n of [2, 3, 4]) {
  test(`${n} computer players finish a game with only legal actions`, () => {
    for (let i = 0; i < 8; i++) {
      const g = botGame(n);
      assert.equal(g.phase, 'ended');
    }
  });
}

test('computer players usually escape with an artifact', () => {
  let out = 0, total = 0;
  for (let i = 0; i < 20; i++) for (const p of botGame(3).players) { total++; if (p.status === 'escaped') out++; }
  assert.ok(out / total > 0.6, `only ${out}/${total} escaped`);
});

test('the host seat stays human when the host leaves a lobby with bots', () => {
  const g = new Game('H');
  const host = g.addPlayer('Host');
  g.addPlayer('Bot', { bot: true });
  const guest = g.addPlayer('Guest');
  g.removePlayer(host.id);
  assert.equal(g.players[0].id, guest.id);
});

for (const level of Object.keys(LEVELS)) {
  test(`${level} bots finish games with only legal actions`, () => {
    for (let i = 0; i < 6; i++) assert.equal(botGame(4, level).phase, 'ended');
  });
}

test('a table of bots is dealt a mix of play styles', () => {
  const g = new Game('MIX');
  g.addPlayer('Host');
  for (let i = 0; i < 3; i++) g.addPlayer(`Bot ${i}`, { bot: true });
  const styles = g.players.filter((p) => p.bot).map((p) => p.bot.style);
  assert.equal(new Set(styles).size, 3);
  for (const s of styles) assert.ok(STYLES[s]);
  assert.ok(g.stateFor(g.players[0].id).players[1].botStyle);
});

test('every bot style has a player-sheet description', () => {
  for (const S of Object.values(STYLES)) assert.ok(S.about && S.about.length > 20);
});

test('bot pace deals styles from its pool and re-deals seated bots', () => {
  const g = new Game('AI');
  g.addPlayer('Host');
  for (let i = 0; i < 3; i++) g.addPlayer(`Bot ${i}`, { bot: true });
  g.setOption('botPace', 'patient');
  assert.ok(g.players.filter((p) => p.bot).every((p) => PACES.patient.styles.includes(p.bot.style)));
  g.setOption('botPace', 'reckless');
  assert.ok(g.players.filter((p) => p.bot).every((p) => PACES.reckless.styles.includes(p.bot.style)));
  assert.throws(() => g.setOption('botPace', 'sideways'));
});

test('reckless bots finish games sooner than patient ones', () => {
  const rounds = (pace) => {
    let total = 0;
    for (let i = 0; i < 16; i++) {
      const g = new Game('AI');
      g.setOption('botPace', pace);
      for (let k = 0; k < 3; k++) g.addPlayer(`Bot ${k}`, { bot: true });
      g.start();
      let steps = 0;
      while (g.phase === 'playing' && steps++ < 30000) { const a = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer(); g.act(a.id, nextAction(g, a)); }
      assert.equal(g.phase, 'ended');
      total += g.turnNumber;
    }
    return total;
  };
  assert.ok(rounds('reckless') < rounds('patient'));
});

test('bots take their turns after every human player', () => {
  for (let i = 0; i < 20; i++) {
    const g = new Game('AI');
    g.addPlayer('Host');
    g.addPlayer('Bot A', { bot: true });
    g.addPlayer('Guest');
    g.addPlayer('Bot B', { bot: true });
    g.start();
    assert.deepEqual(g.players.map((p) => !!p.bot), [false, false, true, true]);
    assert.ok(!g.currentPlayer().bot);
  }
});

test('a badly hurt bot still walks home through harmless tunnels instead of freezing', () => {
  // a room two harmless steps from the exit: b -> a -> start
  const safe = (g, from, to) => g.board.tunnelsFrom(from).some((t) => t.to === to && !t.monsters && !t.locked);
  let tried = 0;
  for (let i = 0; i < 20; i++) {
    const g = new Game('HURT');
    g.addPlayer('Bot', { bot: true }); g.addPlayer('Other', { bot: true });
    g.start();
    const p = g.currentPlayer();
    const pair = g.board.rooms.flatMap((ra) => g.board.rooms.map((rb) => [ra.id, rb.id]))
      .find(([a, b]) => a !== 'start' && b !== 'start' && a !== b && safe(g, a, 'start') && safe(g, b, a));
    if (!pair) continue;
    tried++;
    const [a, b] = pair;
    p.room = b; p.damage = 8; p.artifacts = [10]; p.hand = [];
    g.turn.boots = 4;
    const act = nextAction(g, p);
    assert.equal(act.type, 'move', `stuck at 8 damage in ${b} (next to ${a}): ${JSON.stringify(act)}`);
  }
  assert.ok(tried >= 10, `only ${tried} boards had a suitable room`);
});
