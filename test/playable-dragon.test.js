import './seed.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game/engine.js';
import { nextAction } from '../server/game/ai.js';
import { DRAGON_WIN_AVG } from '../server/game/dragon-player.js';
import { def } from '../server/game/cards/index.js';

function lobby(n = 3) {
  const g = new Game('PD');
  g.addPlayer('P0');
  g.setOption('dragonPresence', true);
  g.setOption('dragonAwareness', 'playable');
  for (let i = 1; i < n; i++) g.addPlayer(`P${i}`);
  g.options.autoEnd = false;
  return g;
}
// Start with P0 as the dragon, and play the thieves' turns away until the dragon's turn (its draft waiting).
function started(n = 3) {
  const g = lobby(n);
  g.setOption('dragonSeat', g.players[0].id);
  g.start();
  return g;
}
function toDragonTurn(g) {
  let guard = 0;
  while (g.currentPlayer().role !== 'dragon' && guard++ < 20) { const p = g.currentPlayer(); p.hand = []; g.act(p.id, { type: 'endTurn' }); }
  return g.dragonPlayer();
}
const depthsRooms = (g) => g.board.rooms.filter((r) => r.depths);
// two Depths rooms next to each other, and a third Depths room far from both
function spots(g) {
  for (const r of depthsRooms(g)) {
    const next = g.board.connectedRooms(r.id).find((id) => g.board.room(id)?.depths);
    if (!next) continue;
    const dist = g.dragonDistances(r.id);
    const far = depthsRooms(g).find((o) => (dist[o.id] ?? 0) >= 3);
    if (far) return { a: r.id, b: next, far: far.id };
  }
  throw new Error('no spots');
}

test('a playable dragon takes an extra seat, needs three players and turns Darkness on', () => {
  const g = lobby(2);
  assert.equal(g.maxPlayers(), 5);
  assert.equal(g.options.modifiers.darkness, true);
  assert.throws(() => g.setOption('darkness', false), /needs Darkness/);
  assert.throws(() => g.start(), /at least 3/);
  for (let i = 2; i < 5; i++) g.addPlayer(`P${i}`);
  assert.throws(() => g.addPlayer('P5'), /full/);
  assert.throws(() => g.setOption('dragonAwareness', 'stirring'), /Remove players/);
  assert.throws(() => g.setOption('dragonPresence', false), /Remove players/);
});

test('the chosen player is the dragon, in the last seat; the thieves set up as a game of their own size', () => {
  const g = lobby(4);
  const pick = g.players[2];
  g.setOption('dragonSeat', pick.id);
  g.start();
  const dp = g.dragonPlayer();
  assert.equal(dp, pick);
  assert.equal(g.players.at(-1), dp);
  assert.equal(dp.status, 'dragon');
  assert.equal(g.activePlayers().length, 3);
  assert.equal(g.masteryTokens, 3);
  assert.equal(dp.hand.length, 2); // a small starting deck: it builds the rest in the first rounds
  assert.ok(dp.hand.every((c) => def(c).kind === 'dragon'));
  assert.equal(g.clankArea[dp.id], 0);
  // it knows every room from the start, the surface included
  assert.equal(Object.keys(g.memory[dp.id]).length, g.board.rooms.length);
});

test('the dragon drafts one of five cards, plays one card and moves a room per Move', () => {
  const g = started();
  const dp = toDragonTurn(g);
  assert.equal(g.pending?.kind, 'dragonDraft');
  assert.equal(g.pending.options.filter((o) => o.card).length, 5);
  const pick = g.pending.options[0];
  g.act(dp.id, { type: 'resolve', value: pick.value });
  assert.equal(def(dp.discard.at(-1)).name, pick.card.name);
  // play a Prowl if dealt one, else whatever is in hand
  const c = dp.hand.find((x) => x.id === 'dd_prowl') || dp.hand[0];
  const movesBefore = g.turn.moves;
  g.act(dp.id, { type: 'play', uid: c.uid });
  if (c.id === 'dd_prowl') assert.equal(g.turn.moves, movesBefore + 1);
  assert.throws(() => g.act(dp.id, { type: 'play', uid: dp.hand[0].uid }), /already played/);
  const L = g.legalFor(dp);
  const step = L.moves.find((m) => m.ok);
  if (step && !g.pending) {
    const was = g.dragonToken.room;
    g.act(dp.id, { type: 'move', to: step.to });
    assert.notEqual(g.dragonToken.room, was);
  }
  g.act(dp.id, { type: 'endTurn' });
  assert.equal(dp.hand.length, 3);
  assert.notEqual(g.currentPlayer(), dp);
});

test('the dragon sees rooms next to it, but not the thieves in them; far away it sees neither', () => {
  const g = started();
  const dp = g.dragonPlayer();
  const [p, q] = g.activePlayers();
  const { a, b, far } = spots(g);
  g.dragonToken.room = a;
  g.rooms[b].artifact = 12; g.rooms[far].artifact = 13;
  g.remember(dp, [far]); // as it was at the start
  g.see(dp);
  p.room = b; q.room = far;
  let s = g.stateFor(dp.id);
  const view = (id) => s.players.find((x) => x.id === id);
  assert.equal(view(p.id).room, null);
  assert.equal(view(q.id).room, null);
  // a thief takes an artifact next door: the dragon sees it gone, but not who; far away it never hears of it
  g.rooms[b].artifact = null;
  g.rooms[far].artifact = null;
  s = g.stateFor(dp.id);
  assert.equal(s.rooms[b].artifact, null);
  assert.equal(s.rooms[far].artifact, 13);
  // in its own room it sees them
  p.room = a;
  s = g.stateFor(dp.id);
  assert.equal(view(p.id).room, a);
  // thieves do not see the dragon far off
  q.room = far;
  const ts = g.stateFor(q.id);
  assert.equal(ts.dragonToken.room, null);
});

test('the dragon never sees the surface: not the thieves there, nor what changes there', () => {
  const g = started();
  const dp = g.dragonPlayer();
  const p = g.activePlayers()[0];
  const top = g.board.rooms.find((r) => !r.depths && !r.start && g.board.connectedRooms(r.id).some((id) => g.board.room(id)?.depths));
  const below = g.board.connectedRooms(top.id).find((id) => g.board.room(id)?.depths);
  g.dragonToken.room = below; // even right below it
  g.see(dp);
  g.enterRoom(p, top.id);
  const s = g.stateFor(dp.id);
  assert.equal(s.players.find((x) => x.id === p.id).room, null);
  assert.ok(!s.logs.some((l) => l.t === `${p.name} moves to ${top.name}`));
  assert.equal(s.board.rooms.find((r) => r.id === top.id).remembered, true); // shown as it was at the start
  assert.ok(!g.visibleRooms(dp).has(top.id));
});

test('moves into rooms out of the dragon\'s sight are kept out of its chronicle', () => {
  const g = started();
  const dp = g.dragonPlayer();
  const p = g.activePlayers()[0];
  const { a, b, far } = spots(g);
  g.dragonToken.room = far;
  g.enterRoom(p, a);
  const line = `${p.name} moves to ${g.board.room(a).name}`;
  assert.ok(!g.stateFor(dp.id).logs.some((l) => l.t === line));
  assert.ok(g.stateFor(p.id).logs.some((l) => l.t === line));
  g.dragonToken.room = b;
  g.enterRoom(p, b);
  assert.ok(g.stateFor(dp.id).logs.some((l) => l.t === `${p.name} moves to ${g.board.room(b).name}`));
});

test('Clank! made in the Depths shows the dragon where; its scent shows the tunnel the thief took', () => {
  const g = started();
  const dp = g.dragonPlayer();
  const p = g.activePlayers()[0];
  const { a, b, far } = spots(g);
  g.dragonToken.room = far;
  p.room = a;
  g.addClank(p, 2);
  assert.equal(g.stateFor(dp.id).dragonToken.heard[a], 2);
  assert.equal(g.stateFor(p.id).dragonToken.heard, undefined);
  // found: the dragon has the scent and sees each tunnel taken
  g.dragonFinds([p], g.board.room(a));
  assert.equal(g.dragonToken.scent.pid, p.id);
  g.enterRoom(p, b);
  const s = g.stateFor(dp.id);
  assert.deepEqual(s.dragonToken.trail.map((x) => [x.from, x.to]), [[a, b]]);
  assert.equal(s.players.find((x) => x.id === p.id).room, null); // the trail, not the thief
  // out of the Depths the scent is lost
  g.enterRoom(p, g.board.rooms.find((r) => !r.depths && !r.start).id);
  assert.equal(g.dragonToken.scent, null);
});

test('attacks bank extra Moves for the dragon\'s next turn; the thieves never see its hand', () => {
  const g = started();
  const dp = g.dragonPlayer();
  g.dragonAttack(0, 'test');
  g.dragonAttack(0, 'test');
  g.dragonAttack(0, 'test');
  assert.equal(g.dragonToken.lunges, 2);
  toDragonTurn(g);
  assert.equal(g.turn.moves, 1 + 2);
  const thief = g.activePlayers()[0];
  assert.equal(g.stateFor(thief.id).players.find((x) => x.id === dp.id).hand, undefined);
  assert.equal(g.stateFor(dp.id).players.find((x) => x.id === dp.id).hand.length, 2); // its whole starting deck
});

test('the dragon wins when the thieves average under the threshold, alongside the best thief', () => {
  const g = started(5);
  const dp = g.dragonPlayer();
  const [a, b, c, d] = g.activePlayers();
  a.status = 'escaped'; b.status = 'escaped'; c.status = 'ko'; d.status = 'ko';
  a.gold = 50; b.gold = 10; // average well under DRAGON_WIN_AVG, lost thieves count 0
  g.endGame();
  assert.equal(g.results[0].pid, a.id); // the Greatest Thief keeps the top spot
  assert.equal(g.results[1].pid, dp.id);
  assert.equal(g.results[1].won, true);
  assert.ok(g.results[1].avg < DRAGON_WIN_AVG);
  const h = started(5);
  const t = h.activePlayers();
  t.forEach((p) => { p.status = 'escaped'; p.gold = DRAGON_WIN_AVG + 20; });
  h.endGame();
  assert.equal(h.results.at(-1).dragon, true);
  assert.equal(h.results.at(-1).won, false);
  const k = started(5); // nobody gets out: the dragon tops the table
  k.activePlayers().forEach((p) => { p.status = 'ko'; });
  k.endGame();
  assert.equal(k.results[0].dragon, true);
  assert.equal(k.results[0].won, true);
});

test('bots play whole games as the dragon and as thieves', () => {
  for (let k = 0; k < 4; k++) {
    const g = new Game('PB');
    for (let i = 0; i < 4; i++) g.addPlayer(`B${i}`, { bot: true });
    g.setOption('dragonPresence', true);
    g.setOption('dragonAwareness', 'playable');
    g.start();
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 20000) {
      const who = g.playerById(g.pending ? g.pending.pid : g.currentPlayer().id);
      const a = nextAction(g, who);
      assert.ok(a, `${who.name} (${who.role || 'thief'}) has no move`);
      g.act(who.id, a);
    }
    assert.equal(g.phase, 'ended');
    assert.ok(g.results.some((r) => r.dragon));
  }
});

test('"random person" never makes a bot the dragon; "random player" can', () => {
  let botDragon = false;
  for (let k = 0; k < 30; k++) {
    for (const seat of ['randomHuman', 'random']) {
      const g = new Game('RH');
      g.addPlayer('Host');
      g.setOption('dragonPresence', true);
      g.setOption('dragonAwareness', 'playable');
      g.setOption('dragonSeat', seat);
      for (let i = 0; i < 3; i++) g.addPlayer(`B${i}`, { bot: true });
      g.start();
      if (seat === 'randomHuman') assert.equal(g.dragonPlayer().name, 'Host');
      else if (g.dragonPlayer().bot) botDragon = true;
    }
  }
  assert.ok(botDragon);
});

test('with no thief left in the Depths the dragon can breathe fire into a surface room it picks instead of a card', () => {
  const g = started();
  const dp = toDragonTurn(g);
  g.act(dp.id, { type: 'resolve', value: -1 }); // skip the draft
  const [p, q] = g.activePlayers();
  const deep = depthsRooms(g)[0].id;
  const [top, other] = g.board.rooms.filter((r) => !r.depths && !r.start).map((r) => r.id);
  p.room = deep; q.room = other;
  assert.equal(g.legalFor(dp).canFury, false);
  assert.throws(() => g.act(dp.id, { type: 'fury' }), /out of the Depths/);
  p.room = top;
  assert.equal(g.legalFor(dp).canFury, true);
  g.act(dp.id, { type: 'fury' });
  assert.equal(g.pending.kind, 'fire');
  assert.ok(g.pending.options.every((o) => !g.board.room(o.room).depths && o.room !== 'start'));
  const before = [p.damage, q.damage];
  g.act(dp.id, { type: 'resolve', value: g.pending.options.find((o) => o.room === top).value });
  assert.equal(p.damage, before[0] + 2);
  assert.equal(q.damage, before[1]); // in another room: untouched
  assert.ok(g.alerts.some((a) => a.pid === dp.id && /found its mark/.test(a.title)));
  assert.throws(() => g.act(dp.id, { type: 'play', uid: dp.hand[0]?.uid }), /already played/);
});
