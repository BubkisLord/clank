import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction, chooseTarget } from '../server/game/ai.js';

function setup({ n = 2, darkness = true, presence = false, flooding = false, bots = false } = {}) {
  const g = new Game('D');
  for (let i = 0; i < n; i++) g.addPlayer(`P${i}`, { bot: bots });
  g.setOption('darkness', darkness);
  if (presence) g.setOption('dragonPresence', true);
  if (flooding) g.setOption('flooding', true);
  g.options.autoEnd = false;
  g.start();
  return g;
}
const viewRoom = (s, id) => s.board.rooms.find((r) => r.id === id);
const viewTunnel = (s, a, b) => s.board.tunnels.find((t) => (t.from === a && t.to === b) || (t.from === b && t.to === a));

// A Depths room holding an artifact, a room next to it, and a surface room out of its sight.
function artifactSpot(g) {
  for (const r of g.board.rooms) {
    if (!r.depths || !g.rooms[r.id].artifact) continue;
    const near = g.board.connectedRooms(r.id);
    const next = near.find((id) => id !== 'start');
    const away = g.board.rooms.find((o) => !o.depths && !o.start && o.id !== r.id && !near.includes(o.id));
    if (next && away) return { a: r.id, next, away: away.id, value: g.rooms[r.id].artifact };
  }
  throw new Error('no artifact room found');
}

test('darkness hides an unseen artifact, shows it up close, and remembers it after you leave', () => {
  const g = setup();
  const [p, q] = g.players;
  const { a, next, away, value } = artifactSpot(g);
  const boardBefore = JSON.stringify(g.board.toJSON()), roomsBefore = JSON.stringify(g.rooms);

  // at the entrance: the Depths room is unknown, with nothing to give it away
  let s = g.stateFor(p.id);
  assert.deepEqual(Object.keys(viewRoom(s, a)).sort(), ['depths', 'id', 'name', 'unknown', 'x', 'y']);
  assert.equal(viewRoom(s, a).name, 'Unexplored');
  assert.equal(s.rooms[a], undefined, 'no token state for an unseen room');
  for (const t of s.board.tunnels) {
    const unseen = (id) => viewRoom(s, id).unknown;
    if (unseen(t.from) && unseen(t.to)) assert.deepEqual(Object.keys(t).sort(), ['from', 'to', 'unknown'], 'a tunnel between unseen rooms shows no hazards');
  }
  // building the view changed nothing shared
  assert.equal(JSON.stringify(g.board.toJSON()), boardBefore);
  assert.equal(JSON.stringify(g.rooms), roomsBefore);

  // standing next to it: live
  g.enterRoom(p, next);
  s = g.stateFor(p.id);
  assert.equal(viewRoom(s, a).name, g.board.room(a).name);
  assert.equal(viewRoom(s, a).unknown, undefined);
  assert.equal(viewRoom(s, a).remembered, undefined);
  assert.equal(s.rooms[a].artifact, value);
  const [, , opts = {}] = g.board.tunnels.find(([x, y]) => (x === a && y === next) || (x === next && y === a));
  assert.equal(viewTunnel(s, a, next).unknown, undefined);
  for (const k of ['boots', 'monsters', 'locked', 'oneWay']) assert.equal(viewTunnel(s, a, next)[k], opts[k], `tunnel ${k} visible next to you`);

  // walk away: remembered, even after a rival carries the artifact off out of sight
  g.enterRoom(p, away);
  g.enterRoom(q, a);
  q.artifacts.push(g.rooms[a].artifact); g.rooms[a].artifact = null;
  s = g.stateFor(p.id);
  assert.equal(viewRoom(s, a).remembered, true);
  assert.equal(viewRoom(s, a).name, g.board.room(a).name);
  assert.equal(s.rooms[a].artifact, value, 'still shows the artifact as last seen');
  // the rival, standing there, sees it is gone
  assert.equal(g.stateFor(q.id).rooms[a].artifact, null);

  // come back: up to date again
  g.enterRoom(p, next);
  s = g.stateFor(p.id);
  assert.equal(viewRoom(s, a).remembered, undefined);
  assert.equal(s.rooms[a].artifact, null);
});

test('memory follows what the player can see when the state is built', () => {
  const g = setup();
  const [p] = g.players;
  const { a, next, away, value } = artifactSpot(g);
  g.enterRoom(p, next); // seen (memory updated on entering)
  g.rooms[a].artifact = null; // changes while still in sight
  g.stateFor(p.id); // refreshes memory of the visible rooms
  p.room = away; // leave without enterRoom: memory must already hold the latest sight
  assert.equal(g.stateFor(p.id).rooms[a].artifact, null);
  assert.notEqual(value, null);
});

test('surface rooms are always visible; out players and finished games see everything; no darkness hides nothing', () => {
  const g = setup();
  const [p, q] = g.players;
  const deep = g.board.rooms.filter((r) => r.depths).at(-1).id;
  g.enterRoom(p, deep);
  let s = g.stateFor(p.id);
  for (const r of g.board.rooms.filter((x) => !x.depths)) {
    assert.ok(!viewRoom(s, r.id).unknown && !viewRoom(s, r.id).remembered, `${r.id} visible`);
    assert.deepEqual(s.rooms[r.id], g.rooms[r.id]);
  }
  assert.ok(s.board.rooms.some((r) => r.unknown), 'some of the Depths are dark');
  // escaped: everything
  q.status = 'escaped';
  s = g.stateFor(q.id);
  assert.ok(!s.board.rooms.some((r) => r.unknown || r.remembered));
  assert.ok(!s.board.tunnels.some((t) => t.unknown));
  assert.deepEqual(s.rooms, g.rooms);
  // game over: everything, for everyone
  g.endGame();
  s = g.stateFor(p.id);
  assert.ok(!s.board.rooms.some((r) => r.unknown || r.remembered));
  assert.deepEqual(s.rooms, g.rooms);

  const lit = setup({ darkness: false });
  const s2 = lit.stateFor(lit.players[0].id);
  assert.ok(!s2.board.rooms.some((r) => r.unknown || r.remembered));
  assert.ok(!s2.board.tunnels.some((t) => t.unknown));
  assert.deepEqual(s2.rooms, lit.rooms);
  assert.deepEqual(s2.board, lit.board.toJSON());
});

test('rubble in the dark is unknown until seen, then remembered', () => {
  const g = setup();
  const [p] = g.players;
  const tn = g.board.tunnels.find(([a, b]) => g.board.room(a).depths && g.board.room(b).depths);
  if (!tn[2]) tn[2] = {};
  Object.assign(tn[2], { collapsed: true, boots: 2, cart: true });
  assert.deepEqual(viewTunnel(g.stateFor(p.id), tn[0], tn[1]), { from: tn[0], to: tn[1], unknown: true });
  // walk up to it: the rubble is seen
  const at = p.room;
  p.room = tn[0];
  assert.equal(viewTunnel(g.stateFor(p.id), tn[0], tn[1]).collapsed, true);
  // and remembered once out of sight again
  p.room = at;
  assert.equal(viewTunnel(g.stateFor(p.id), tn[0], tn[1]).collapsed, true);
});

test('the dragon token is hidden unless its room is in sight', () => {
  const g = setup({ presence: true });
  const [p] = g.players;
  const d = g.dragonToken;
  let s = g.stateFor(p.id);
  assert.equal(s.dragonToken.room, null);
  assert.equal(s.dragonToken.hidden, true);
  // a target in the dark is hidden too
  const darkRoom = g.board.rooms.find((r) => r.depths && r.id !== d.room && viewRoom(s, r.id).unknown).id;
  d.target = darkRoom;
  assert.equal(g.stateFor(p.id).dragonToken.target, null);
  // stand next to it: there it is
  g.enterRoom(p, g.board.connectedRooms(d.room).find((id) => id !== 'start'));
  s = g.stateFor(p.id);
  assert.equal(s.dragonToken.room, d.room);
  assert.ok(!s.dragonToken.hidden);
  // out of the dungeon: everything
  p.status = 'escaped';
  assert.equal(g.stateFor(p.id).dragonToken.room, d.room);
  assert.equal(g.stateFor(p.id).dragonToken.target, darkRoom);
});

test('bots only head for artifacts they have seen, and explore when there are none', () => {
  const g = setup({ bots: true, n: 2 });
  const p = g.players[0];
  p.bot = { ...p.bot, style: 'balanced', buildRounds: 0 }; // no loitering near the entrance first
  const t = chooseTarget(g, p);
  if (t?.why?.startsWith('artifact')) assert.ok(g.explored(p, t.room), 'targets a seen artifact');
  // take every artifact out of sight away from the surface: a bot that knows of none explores
  for (const r of g.board.rooms) if (!r.depths) g.rooms[r.id].artifact = null;
  const t2 = chooseTarget(g, p);
  assert.equal(t2.why, 'explore');
  assert.ok(g.board.room(t2.room).depths && !g.explored(p, t2.room));
});

function botGame(opts) {
  const g = setup({ ...opts, bots: true });
  g.options.autoEnd = true;
  let steps = 0;
  while (g.phase === 'playing' && steps++ < 30000) {
    const actor = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
    const a = nextAction(g, actor);
    assert.ok(a, 'bot must always have a move when it is its turn');
    g.act(actor.id, a); // throws on an illegal action
    if (steps % 50 === 0) for (const q of g.players) g.stateFor(q.id); // views must build at any point
  }
  return g;
}

for (const n of [2, 3, 4]) {
  test(`${n} bots finish dark games with only legal actions (also with Dragon Presence and flooding)`, () => {
    for (let i = 0; i < 6; i++) assert.equal(botGame({ n, presence: i % 2 === 1, flooding: i % 3 === 2 }).phase, 'ended');
  });
}

test('a postponed Light shines from the room you are in when you take it up again', () => {
  const g = setup();
  const p = g.currentPlayer();
  // two rooms, each with 2+ neighbours, joined by a tunnel
  const many = (id) => g.board.connectedRooms(id).length >= 2;
  const from = g.board.rooms.find((r) => r.depths && many(r.id) && g.board.connectedRooms(r.id).some((o) => o !== 'start' && many(o) && g.board.connectedRooms(o).join() !== g.board.connectedRooms(r.id).join()));
  const to = g.board.connectedRooms(from.id).find((o) => o !== 'start' && many(o));
  p.room = from.id;
  g.light(p);
  assert.deepEqual(g.pending.options.map((o) => o.room).sort(), [...g.board.connectedRooms(from.id)].sort());
  g.act(p.id, { type: 'defer' });
  p.room = to; // moved since
  g.act(p.id, { type: 'resume', index: 0 });
  assert.deepEqual(g.pending.options.map((o) => o.room).sort(), [...g.board.connectedRooms(to)].sort());
  const pick = g.pending.options[0];
  g.act(p.id, { type: 'resolve', value: pick.value });
  assert.ok(g.memory[p.id][pick.room] || !g.board.room(pick.room).depths);
});

test('a spectator sees the whole dark map, every log line and where the dragon goes next, and has no moves', () => {
  const g = setup({ presence: true });
  const [p] = g.players;
  const { a } = artifactSpot(g);
  g.log('a secret only P0 knows', [p.id]);
  const s = g.stateFor('spec_x', { spectator: true });
  assert.equal(s.spectator, true);
  assert.equal(s.legal, null);
  assert.ok(!viewRoom(s, a).unknown && viewRoom(s, a).name !== 'Unexplored', 'dark rooms are shown');
  assert.ok(!s.board.tunnels.some((t) => t.unknown), 'every tunnel is shown');
  assert.deepEqual(s.rooms, g.rooms);
  assert.ok(s.logs.some((l) => l.t === 'a secret only P0 knows'));
  assert.equal(s.dragonToken.room, g.dragonToken.room);
  assert.equal(s.dragonToken.next, g.dragonToken.next);
  // a thief in the dungeon still does not see the dragon's next move
  assert.equal(g.stateFor(p.id).dragonToken.next, undefined);
});

test('the Pedlar reveals a Market, or gives 2 Gold once you know them all', () => {
  const g = new Game('PED');
  g.addPlayer('A'); g.addPlayer('B');
  g.setOption('darkness', true);
  g.start();
  const p = g.currentPlayer();
  const markets = g.board.rooms.filter((r) => r.depths && r.market);
  const play = () => { g.queueFront(p, [{ reveal: 'market', orGold: 2 }], null); g.process(); };
  const before = p.gold;
  if (markets.some((r) => !g.explored(p, r.id))) {
    play();
    assert.equal(p.gold, before, 'a Market to find: no gold');
    assert.ok(g.logs.at(-1).t.includes('learns where a Market lies'));
  }
  g.remember(p, markets.map((r) => r.id)); // now every Market is known
  play();
  assert.equal(p.gold, before + 2, 'nothing left to find: +2 Gold');
});
