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

test('dragon attacks keep at most 6 tunnels collapsed (7 on the big map): one more reopens the oldest', () => {
  for (const [large, max] of [[false, 6], [true, 7]]) {
    const g = new Game('CAP');
    g.addPlayer('A'); g.addPlayer('B');
    g.setOption('caveIns', true); if (large) g.setOption('largeParty', true);
    g.start();
    const first = [];
    for (let i = 0; i < max + 3; i++) {
      g.caveIn({});
      if (i === 0) first.push(...g.rubble);
      assert.ok(collapsed(g.board).length <= max, `never more than ${max} (large: ${large})`);
      if (i === max) assert.ok(!g.board.tunnels[first[0]][2]?.collapsed, 'the first collapse has reopened');
    }
    assert.equal(collapsed(g.board).length, max);
    assert.ok(g.logs.some((l) => /The rubble shifts/.test(l.t)));
  }
});

test('cards cave tunnels in past the cap without reopening any; later attacks clear two at a time back to it', () => {
  const g = new Game('CAP2');
  g.addPlayer('A'); g.addPlayer('B');
  g.setOption('caveIns', true);
  g.start();
  const max = 6;
  for (let i = 0; i < max; i++) g.caveIn({});
  assert.equal(collapsed(g.board).length, max);
  const before = collapsed(g.board).length;
  let extra = 0;
  for (let i = 0; i < 4 && caveInCandidates(g.board).length; i++, extra++) g.caveIn(null);
  assert.ok(extra >= 2, 'the test map has room for card cave-ins');
  assert.equal(collapsed(g.board).length, before + extra, 'a card cave-in reopens nothing');
  assert.ok(!g.logs.some((l) => /The rubble shifts/.test(l.t)));
  for (let i = 0; i < 6; i++) {
    const n = collapsed(g.board).length;
    if (!caveInCandidates(g.board).length) break;
    g.caveIn({});
    assert.equal(collapsed(g.board).length, n + 1 > max ? Math.max(max, n - 1) : n + 1, 'one comes down, up to two old ones open');
  }
  assert.equal(collapsed(g.board).length, max, 'back at the cap');
});

test('countdown attacks bring nothing down; other attacks still do', () => {
  const g = newGame(2);
  g.dragonAttack(1, 'countdown');
  assert.equal(collapsed(g.board).length, 0);
  g.dragonAttack(0, 'dungeon row');
  assert.equal(collapsed(g.board).length, 1);
});

test('new Cave-ins cards: Mole Gloves dig through rubble, Salvager pays for it, Tunnel Wyrm clears the oldest', () => {
  const g = newGame(2);
  const p = g.currentPlayer();
  g.caveIn(null); g.caveIn(null);
  const [oldest, newer] = g.collapsedTunnels();
  const [a, b] = g.board.tunnels[oldest];
  p.room = a;
  assert.ok(!g.legalFor(p).moves.some((m) => m.to === b), 'rubble blocks the way');
  // Mole Gloves: +1 Boot, then dig through for 2 Boots in all
  p.hand.push({ uid: 'mg', id: 'mole_gloves' });
  const settle = () => { while (g.pending) g.act(g.pending.pid, { type: 'resolve', value: g.pending.options[0].value }); };
  g.turn.boots = 5;
  g.act(p.id, { type: 'play', uid: 'mg' });
  const dig = g.legalFor(p).moves.find((m) => m.dig === oldest);
  const [x, y, o = {}] = g.board.tunnels[oldest];
  assert.ok(dig && dig.ok && dig.to === b && dig.cost === (o.boots || 1) + 1 + (g.board.room(a).flooded && g.board.room(b).flooded ? 1 : 0), 'a dig move costing 1 extra Boot');
  if (!g.legalFor(p).moves.some((m) => m.to === b && m.dig === undefined)) { g.act(p.id, { type: 'move', to: b }); settle(); assert.equal(p.room, b); }
  else g.reopen(oldest); // an open tunnel also leads there: the move would take that one
  assert.ok(!g.board.tunnels[oldest][2]?.collapsed, 'digging clears the tunnel');
  // Salvager: +1 Gold per collapsed tunnel (one left)
  const gold = p.gold;
  p.hand.push({ uid: 'sv', id: 'salvager' });
  g.act(p.id, { type: 'play', uid: 'sv' }); settle();
  assert.equal(p.gold, gold + 1);
  // Tunnel Wyrm's defeat reopens the oldest rubble anywhere
  g.dungeonRow[0] = { uid: 'tw', id: 'tunnel_wyrm' };
  g.turn.swords = 3;
  g.act(p.id, { type: 'fight', slot: 0 }); settle();
  assert.ok(!g.board.tunnels[newer][2]?.collapsed);
  assert.equal(collapsed(g.board).length, 0);
});

test('Demolition Charge: pick a room, then a room next to it, and that tunnel caves in', () => {
  const g = newGame(2);
  const p = g.currentPlayer();
  const before = collapsed(g.board).length;
  g.queueFront(p, [{ collapseAnywhere: true }], null); g.process();
  assert.equal(g.pending.kind, 'blastFrom');
  const firsts = g.pending.options;
  assert.ok(firsts.some((o) => !g.board.room(o.room).depths), 'surface rooms can be picked too');
  const a = firsts[0].room;
  g.act(p.id, { type: 'resolve', value: firsts[0].value });
  assert.equal(g.pending.kind, 'blast');
  const seconds = g.pending.options;
  for (const o of seconds) assert.ok(g.board.connectedRooms(a).includes(o.room) || g.board.tunnels.some(([x, y]) => (x === a && y === o.room) || (y === a && x === o.room)), 'only rooms next to the first');
  const b = seconds[0].room;
  g.act(p.id, { type: 'resolve', value: seconds[0].value });
  assert.equal(collapsed(g.board).length, before + 1);
  assert.ok(g.board.tunnels.some(([x, y, o]) => o?.collapsed && ((x === a && y === b) || (x === b && y === a))), 'the tunnel between the two rooms is down');
  assert.ok(g.logs.at(-1).t.includes('caves in'));
});


test('a teleport goes through a collapsed tunnel; walking does not', () => {
  const g = newGame(2);
  g.dragonAttack(0, 'test');
  const [[a, b]] = collapsed(g.board);
  const p = g.currentPlayer();
  p.room = a;
  g.rooms[b] = { artifact: null, majorSecret: null, minorSecrets: [], monkeyIdols: 0 };
  p.hand = []; g.turn.teleports = 1;
  const L = g.legalFor(p);
  assert.ok(!L.moves.some((m) => m.to === b), 'no walking through rubble');
  assert.ok(L.teleports.includes(b), 'teleport target');
  g.act(p.id, { type: 'teleport', to: b });
  assert.equal(p.room, b);
});
