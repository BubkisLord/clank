import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction } from '../server/game/ai.js';
import { generateBoard, addMineCarts, Board, CART_CLANK, CART_MAX_TUNNELS, CART_MAX_ROWS } from '../server/game/board.js';
import { makeRng } from '../server/game/util.js';

const carts = (b) => b.tunnels.filter(([, , o]) => o?.cart);
const crossesDepths = (b, [x, y]) => !b.room(x).depths !== !b.room(y).depths;

// tunnel distances, ignoring locks, one-way arrows and cart tracks
function distances(b, from) {
  const d = { [from]: 0 }, q = [from];
  while (q.length) {
    const u = q.shift();
    for (const [x, y, o] of b.tunnels) {
      if (o?.cart) continue;
      const v = x === u ? y : y === u ? x : null;
      if (v != null && d[v] == null) { d[v] = d[u] + 1; q.push(v); }
    }
  }
  return d;
}
// does the line between two room centres pass through a third room's box (grown by margin)?
function throughRoom(b, a, c, margin = 0) {
  const hw = b.geometry.roomW / 2 + margin, hh = b.geometry.roomH / 2 + margin;
  return b.rooms.some((r) => {
    if (r === a || r === c) return false;
    // clip the segment against the box, one axis at a time
    let lo = 0, hi = 1;
    for (const [p0, d, min, max] of [[a.x, c.x - a.x, r.x - hw, r.x + hw], [a.y, c.y - a.y, r.y - hh, r.y + hh]]) {
      if (d === 0) { if (p0 < min || p0 > max) return false; continue; }
      let t0 = (min - p0) / d, t1 = (max - p0) / d;
      if (t0 > t1) [t0, t1] = [t1, t0];
      lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    }
    return lo <= hi;
  });
}
const cross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
// rooms reachable from the entrance without a Master Key
function open(b) {
  const seen = new Set(['start']), q = ['start'];
  while (q.length) { const u = q.shift(); for (const [x, y, o] of b.tunnels) { if (o?.locked || o?.cart) continue; const v = x === u ? y : y === u ? x : null; if (v && !seen.has(v)) { seen.add(v); q.push(v); } } }
  return seen;
}

// map rows: rooms whose y is within 40 share a row (as addMineCarts reckons them)
function rowsOf(b) {
  const ys = [...new Set(b.rooms.map((r) => r.y))].sort((p, q) => p - q), m = {}; let row = 0;
  ys.forEach((y, i) => { if (i && y - ys[i - 1] > 40) row++; m[y] = row; });
  return (r) => m[r.y];
}

test('mine carts: 2-3 tracks between distant rooms, never the entrance, with a way down to the Depths', () => {
  let withDown = 0, two = 0;
  const N = 300;
  for (let seed = 1; seed <= N; seed++) {
    const plain = generateBoard(seed);
    assert.equal(carts(plain).length, 0);
    const b = addMineCarts(plain, makeRng(seed));
    assert.equal(b.tunnels.length, plain.tunnels.length + carts(b).length, 'only adds tracks');
    assert.equal(carts(plain).length, 0, 'the original board is unchanged');
    const ts = carts(b), reach = open(b), ends = new Set(), rowOf = rowsOf(b);
    assert.ok(ts.length <= 3, `seed ${seed}: ${ts.length} tracks`);
    if (ts.length >= 2) two++;
    for (const t of ts) {
      const [x, y] = t;
      const a = b.room(x), c = b.room(y);
      assert.ok(!a.start && !c.start, `seed ${seed}: a track at the entrance`);
      assert.ok(reach.has(x) && reach.has(y), `seed ${seed}: a track into the locked Vault`);
      assert.ok(distances(b, x)[y] >= 3, `seed ${seed}: ${x}-${y} only ${distances(b, x)[y]} tunnels apart`);
      assert.ok(distances(b, x)[y] <= CART_MAX_TUNNELS, `seed ${seed}: ${x}-${y} is ${distances(b, x)[y]} tunnels long`);
      assert.ok(Math.abs(rowOf(a) - rowOf(c)) <= CART_MAX_ROWS, `seed ${seed}: ${x}-${y} spans rows ${rowOf(a)}-${rowOf(c)}`);
      assert.ok(!throughRoom(b, a, c), `seed ${seed}: ${x}-${y} runs through a room`);
      assert.ok(!ends.has(x) && !ends.has(y), `seed ${seed}: two tracks share a room`);
      ends.add(x); ends.add(y);
      for (const u of ts) if (u !== t) assert.ok(!cross(a, c, b.room(u[0]), b.room(u[1])), `seed ${seed}: tracks cross`);
    }
    if (ts.some((t) => crossesDepths(b, t))) withDown++;
    else if (ts.length) {
      // no way down was laid: then no surface-Depths pair could take a track at all
      const rooms = b.rooms.filter((r) => reach.has(r.id) && r.id !== 'start');
      for (const a of rooms) {
        const d = distances(b, a.id);
        for (const c of rooms) if (!a.depths && c.depths && d[c.id] >= 3 && d[c.id] <= CART_MAX_TUNNELS && Math.abs(rowOf(a) - rowOf(c)) <= CART_MAX_ROWS) assert.ok(throughRoom(b, a, c, 2), `seed ${seed}: missed ${a.id}-${c.id}`);
      }
    }
  }
  assert.ok(two >= N * 0.95, `${two}/${N} boards with at least two tracks`);
  assert.ok(withDown >= N * 0.6, `${withDown}/${N} boards with a track down to the Depths`); // short tracks only: the rest have no clear line down
});

function setup(n = 2, mods = {}, opts = {}) {
  const g = new Game('MC');
  for (let i = 0; i < n; i++) g.addPlayer(`P${i}`);
  Object.assign(g.options, { autoEnd: false }, opts);
  for (const [k, v] of Object.entries(mods)) g.setOption(k, v);
  g.start();
  return g;
}
// a game whose dungeon got at least one track (a very few dungeons have no room for one)
function withTracks(...args) {
  for (let i = 0; i < 20; i++) { const g = setup(...args); if (carts(g.board).length) return g; }
  assert.fail('no dungeon with a cart track');
}

test('mine carts switched off: no tracks; switched on: tracks and a log line', () => {
  for (let i = 0; i < 5; i++) assert.equal(carts(setup().board).length, 0);
  const g = withTracks(2, { mineCarts: true });
  assert.ok(g.logs.some((l) => /mine cart tracks/i.test(l.t)));
  assert.ok(g.stateFor(g.players[0].id).board.tunnels.some((t) => t.cart), 'the client sees the tracks');
  // with flooding too, the flooded rooms survive the tracks
  const w = withTracks(2, { mineCarts: true, flooding: true });
  assert.ok(w.board.rooms.some((r) => r.flooded) && carts(w.board).length >= 1);
});

test('riding a cart costs 1 boot whatever the hazards, makes 2 Clank!, and the far end is not adjacent', () => {
  const g = withTracks(2, { mineCarts: true });
  const p = g.currentPlayer();
  const ob = g.board;
  const [a, b] = carts(ob)[0];
  // flood both ends and pile hazards on the track itself: none of it applies to a cart
  const rooms = ob.rooms.map((r) => (r.id === a || r.id === b ? { ...r, flooded: true, crystal: false } : r));
  const tunnels = ob.tunnels.map((t) => (t[0] === a && t[1] === b ? [a, b, { cart: true, boots: 2, monsters: 2 }] : t));
  g.board = new Board({ rooms, tunnels, name: ob.name, geometry: ob.geometry });
  for (const id of [a, b]) g.rooms[id] = { artifact: null, majorSecret: null, minorSecrets: [], monkeyIdols: 0 }; // no secret prompts
  p.room = a;
  g.turn.boots = 1;
  const m = g.legalFor(p).moves.find((x) => x.to === b);
  assert.ok(m && m.cart && m.ok, 'the ride is offered');
  assert.equal(m.cost, 1);
  assert.equal(m.damage, 0);
  assert.equal(m.clank, CART_CLANK);
  assert.ok(!g.board.connectedRooms(a).includes(b), 'a track does not make the far end adjacent (no teleport along it)');
  const clank = g.clankArea[p.id], hp = p.damage;
  g.act(p.id, { type: 'move', to: b });
  assert.equal(p.room, b);
  assert.equal(g.turn.boots, 0);
  assert.equal(p.damage, hp);
  assert.equal(g.clankArea[p.id], clank + 2);
  assert.ok(g.logs.some((l) => l.t.includes('rides a mine cart to')));
  // and back again (tracks run both ways)
  g.turn.boots = 1;
  g.act(p.id, { type: 'move', to: a });
  assert.equal(p.room, a);
  assert.equal(g.clankArea[p.id], clank + 4);
});

test('Dragon Presence hears a cart arriving in the Depths', () => {
  for (let tries = 0; tries < 20; tries++) {
    const g = setup(2, { mineCarts: true }, { dragonPresence: true });
    const t = carts(g.board).find((x) => crossesDepths(g.board, x));
    if (!t) continue;
    const [up, down] = g.board.room(t[0]).depths ? [t[1], t[0]] : [t[0], t[1]];
    g.dragonSense = { ...g.dragonSense, range: 99 };
    const p = g.currentPlayer();
    p.room = up; g.turn.boots = 1;
    g.act(p.id, { type: 'move', to: down });
    if (g.pending) continue; // a secret prompt: try another dungeon
    assert.ok(g.dragonToken.leads[down]?.strength >= 2 || g.dragonToken.room === down, 'the dragon heard the rattle');
    return;
  }
  assert.fail('no dungeon with a track down to the Depths');
});

test('bot games with mine carts finish with legal actions only, and bots ride the carts', () => {
  let rides = 0;
  const configs = [
    { n: 2, mods: { mineCarts: true } },
    { n: 3, mods: { mineCarts: true, flooding: true } },
    { n: 4, mods: { mineCarts: true }, presence: true },
    { n: 3, mods: { mineCarts: true, flooding: true }, presence: true },
  ];
  for (const c of configs) for (let i = 0; i < 4; i++) {
    const g = new Game('B');
    for (let k = 0; k < c.n; k++) g.addPlayer(`Bot${k}`, { bot: true });
    for (const [k, v] of Object.entries(c.mods)) g.setOption(k, v);
    if (c.presence) g.setOption('dragonPresence', true);
    g.start();
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 40000) {
      const a = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
      const act = nextAction(g, a);
      if (act?.type === 'move' && g.legalFor(a).moves.find((m) => m.to === act.to)?.cart) rides++;
      g.act(a.id, act); // throws on an illegal action
    }
    assert.equal(g.phase, 'ended', `${c.n} players: game did not finish`);
  }
  assert.ok(rides > 0, 'bots never rode a cart');
});

test('cart tracks favour longer rides: a good share skip the most tunnels allowed', () => {
  let far = 0, total = 0;
  for (let i = 0; i < 200; i++) {
    const b = addMineCarts(generateBoard(5000 + i), makeRng(9000 + i));
    const adj = {};
    for (const [x, y, o] of b.tunnels) { if (o?.cart) continue; (adj[x] ||= []).push(y); (adj[y] ||= []).push(x); }
    for (const [a, c] of carts(b)) {
      const d = { [a]: 0 }, q = [a];
      while (q.length) { const u = q.shift(); for (const v of adj[u] || []) if (d[v] == null) { d[v] = d[u] + 1; q.push(v); } }
      total++; if (d[c] >= CART_MAX_TUNNELS) far++;
    }
  }
  assert.ok(far / total >= 0.15, `only ${far}/${total} tracks skip ${CART_MAX_TUNNELS} tunnels`);
});
