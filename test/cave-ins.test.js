import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction } from '../server/game/ai.js';
import { generateBoard, reachableRooms, caveInCandidates, collapseTunnel } from '../server/game/board.js';
import { rand } from '../server/game/util.js';

const collapsed = (board) => board.tunnels.filter(([, , o = {}]) => o.collapsed);

function newGame(n, { caveIns = true, dragonPresence = false, bots = false } = {}) {
  const g = new Game('CAVE');
  for (let i = 0; i < n; i++) g.addPlayer(`P${i}`, bots ? { bot: true } : {});
  if (caveIns) g.setOption('caveIns', true);
  if (dragonPresence) g.setOption('dragonPresence', true);
  g.start();
  return g;
}

test('a dragon attack with cave-ins on brings down one Depths tunnel', () => {
  const g = newGame(2);
  assert.equal(collapsed(g.board).length, 0);
  g.dragonAttack(0, 'test');
  const down = collapsed(g.board);
  assert.equal(down.length, 1);
  const [a, b] = down[0];
  assert.ok(g.board.room(a).depths && g.board.room(b).depths);
  assert.deepEqual(g.lastAttack.collapsed, { from: a, to: b });
  assert.ok(g.logs.some((l) => /The ceiling gives way: the tunnel between .+ and .+ collapses!/.test(l.t)));
  // the flag reaches the clients
  const json = g.stateFor(g.players[0].id).board.tunnels;
  assert.equal(json.filter((t) => t.collapsed).length, 1);
  g.dragonAttack(0, 'test');
  assert.equal(collapsed(g.board).length, 2);
});

test('with cave-ins off a dragon attack collapses nothing', () => {
  const g = newGame(2, { caveIns: false });
  for (let i = 0; i < 5; i++) g.dragonAttack(0, 'test');
  assert.equal(collapsed(g.board).length, 0);
  assert.equal(g.lastAttack.collapsed, undefined);
});

test('collapses never cut the dungeon apart, and spare locked, shortcut and surface tunnels', () => {
  for (let k = 0; k < 60; k++) {
    const board = generateBoard(Math.floor(rand() * 2 ** 31));
    const before = { back: reachableRooms(board, 'start', { reverse: true }), fwd: reachableRooms(board, 'start') };
    const keyless = { back: reachableRooms(board, 'start', { reverse: true, skipLocked: true }), fwd: reachableRooms(board, 'start', { skipLocked: true }) };
    let n = 0;
    while (collapseTunnel(board, rand)) n++;
    assert.equal(caveInCandidates(board).length, 0);
    assert.ok(n > 0, 'some tunnel should be able to collapse');
    const back = reachableRooms(board, 'start', { reverse: true }), fwd = reachableRooms(board, 'start');
    for (const id of before.back) assert.ok(back.has(id), `${id} can no longer reach the exit (board ${board.name})`);
    for (const id of before.fwd) assert.ok(fwd.has(id), `${id} can no longer be reached (board ${board.name})`);
    const kBack = reachableRooms(board, 'start', { reverse: true, skipLocked: true }), kFwd = reachableRooms(board, 'start', { skipLocked: true });
    for (const id of keyless.back) assert.ok(kBack.has(id), `${id} now needs a key to get out (board ${board.name})`);
    for (const id of keyless.fwd) assert.ok(kFwd.has(id), `${id} now needs a key to reach (board ${board.name})`);
    for (const [a, b, o] of collapsed(board)) {
      assert.ok(!o.locked && !o.shortcut, 'locked tunnels and the shortcut never collapse');
      assert.ok(board.room(a).depths && board.room(b).depths, 'only Depths tunnels collapse');
    }
  }
});

test('a collapsed tunnel is not a move, an adjacency or a dragon path', () => {
  const g = newGame(2);
  const p = g.currentPlayer();
  const i = caveInCandidates(g.board)[0];
  const [a, b] = g.board.tunnels[i];
  p.room = a;
  g.turn.boots = 10;
  assert.ok(g.legalFor(p).moves.some((m) => m.to === b));
  assert.ok(g.board.connectedRooms(a).includes(b));
  const opts = g.board.tunnels[i][2];
  g.board.tunnels = g.board.tunnels.map((t, k) => (k === i ? [a, b, { ...(opts || {}), collapsed: true }] : t));
  assert.ok(!g.legalFor(p).moves.some((m) => m.to === b));
  assert.ok(!g.board.connectedRooms(a).includes(b));
  assert.ok(!g.board.tunnelsFrom(b).some((t) => t.to === a));
  assert.throws(() => g.act(p.id, { type: 'move', to: b }), /No tunnel there/);
});

test('bot games with cave-ins (some with Dragon Presence) finish with only legal actions', () => {
  let downs = 0;
  for (const n of [2, 3, 4]) for (const dragonPresence of [false, true]) for (let run = 0; run < 3; run++) {
    const g = newGame(n, { bots: true, dragonPresence });
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 20000) {
      const actor = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
      const a = nextAction(g, actor);
      assert.ok(a, 'bot must always have a move when it is its turn');
      g.act(actor.id, a); // throws on an illegal action
    }
    assert.equal(g.phase, 'ended');
    downs += collapsed(g.board).length;
    if (g.dragonToken) assert.ok(g.board.room(g.dragonToken.room).depths);
  }
  assert.ok(downs > 0, 'some tunnels should have collapsed');
});

test('in Darkness a cave-in out of sight goes unmentioned: no log line, no banner line, no rubble on the map', () => {
  const g = new Game('CAVE');
  g.addPlayer('A'); g.addPlayer('B');
  g.setOption('caveIns', true); g.setOption('darkness', true);
  g.start();
  const [a, b] = g.players;
  // A stands in the Depths (they may or may not see the tunnel that falls); B stays outside, seeing only the surface
  a.room = g.board.tunnels[caveInCandidates(g.board)[0]][0];
  g.caveIn(g.lastAttack = { seq: 99, n: 0, drawn: [], hits: [] });
  const [cx, cy] = collapsed(g.board)[0];
  const sees = g.witnesses(cx, cy);
  const sa = g.stateFor(a.id), sb = g.stateFor(b.id);
  const line = (s) => s.logs.some((l) => /ceiling gives way/.test(l.t));
  const rubble = (s) => s.board.tunnels.some((t) => t.collapsed);
  for (const [p, s] of [[a, sa], [b, sb]]) {
    const saw = sees.includes(p.id);
    assert.equal(line(s), saw, `${p.name}: log`);
    assert.equal(!!s.lastAttack.collapsed, saw, `${p.name}: banner`);
    assert.equal(rubble(s), saw, `${p.name}: map`);
  }
  assert.ok(!sees.includes(b.id), 'B, outside, cannot see the Depths');
});

test('Explosives can only be acquired (and so used) in the Depths', () => {
  const g = newGame(2);
  const p = g.currentPlayer();
  g.dungeonRow[0] = { uid: 'x1', id: 'explosives' };
  g.turn.skill = 10;
  assert.ok(!g.legalFor(p).acquirable.includes(0), 'not on the surface');
  assert.throws(() => g.act(p.id, { type: 'acquire', slot: 0 }), /only be acquired in the Depths/);
  p.room = g.board.rooms.find((r) => r.depths).id;
  assert.ok(g.legalFor(p).acquirable.includes(0), 'fine in the Depths');
});
