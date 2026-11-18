// Bot-vs-bot simulation: plays many games across settings and prints a balance report.
//   node scripts/simulate.mjs [gamesPerConfig=40] [seed] [--json out.json]
// Every game is seeded (seed + game index), so any odd game can be replayed exactly.
import { writeFileSync } from 'node:fs';
import { seedRandom } from '../server/game/util.js';
import { Game } from '../server/game/engine.js';
import { nextAction } from '../server/game/ai.js';
import { def } from '../server/game/cards/index.js';
import { BUILTIN_BY_ID } from '../server/game/cards/decks.js';

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : null;
const PER = Number(args[0] || 40);
const BASE_SEED = Number(args[1] || 1);

// ---- instrumentation: record events on game._sim ----
const P = Game.prototype;
const wrap = (name, fn) => { const orig = P[name]; P[name] = function (...a) { if (this._sim) fn.call(this, this._sim, ...a); return orig.apply(this, a); }; };
wrap('dealDamage', function (s, p, n, source) {
  if (p.status !== 'in' || n <= 0) return;
  const k = /dragon/.test(source) ? 'dragon' : /air/.test(source) ? 'drowning' : 'other';
  s.dmg[k] = (s.dmg[k] || 0) + Math.min(n, 10 - p.damage);
});
wrap('dragonAttack', function (s) { s.attacks++; });
wrap('knockOut', function (s, p) { if (p.status === 'in') s.out[p.id] = { turn: this.turnNumber, depths: !!this.board.room(p.room)?.depths, arts: p.artifacts.length }; });
wrap('escape', function (s, p) { s.out[p.id] = { turn: this.turnNumber, escaped: true }; });
wrap('dungeonExhausted', function (s) { if (this.phase === 'playing') s.end = 'deck ran out'; });
wrap('countdownStep', function (s) { if (this.countdown.pos + 1 >= 4) s.end = s.end || 'countdown'; });
wrap('gainCard', function (s, p, card) { const d = def(card); if (d.kind !== 'device') (s.bought[p.id] ||= []).push(d.id); });

function play({ n, level, pace, addons = [], presence, mods = [] }, seed) {
  seedRandom(seed);
  const g = new Game('SIM');
  g.setOption('botPace', pace);
  for (let i = 0; i < n; i++) g.addPlayer(`Bot${i}`, { bot: true });
  g.setOption('botLevel', level);
  if (presence) g.setOption('dragonPresence', true);
  if (addons.length) g.chooseAddons(addons.map((id) => BUILTIN_BY_ID[id])); // switches on what each add-on asks for
  for (const m of mods) g.setOption(m, true);
  g._sim = { dmg: {}, attacks: 0, out: {}, bought: {}, end: null };
  g.start();
  const order = g.players.map((p) => p.id); // start() puts players in turn order
  let steps = 0, error = null;
  try {
    while (g.phase === 'playing' && steps++ < 40000) {
      const a = g.pending ? g.playerById(g.pending.pid) : g.currentPlayer();
      g.act(a.id, nextAction(g, a));
    }
  } catch (e) { error = e.message; }
  const s = g._sim;
  const res = Object.fromEntries((g.results || []).map((r, i) => [r.pid, { ...r, rank: i }]));
  return {
    seed, n, level, pace, addons, presence, mods, error, stalled: g.phase === 'playing',
    turns: g.turnNumber, rounds: g.turnNumber / n, attacks: s.attacks, dmg: s.dmg, end: s.end || 'all out',
    nobodyEscaped: !!g.results && g.results[0]?.total == null,
    players: g.players.map((p) => ({
      seat: order.indexOf(p.id), style: p.bot.style, status: p.status, rescued: p.koRescued,
      total: res[p.id]?.total ?? null, rank: res[p.id]?.rank, breakdown: res[p.id]?.breakdown,
      artifacts: p.artifacts, damage: p.damage, out: s.out[p.id] || null, bought: s.bought[p.id] || [],
      won: !!g.results && g.results[0].pid === p.id && g.results[0].total != null,
    })),
  };
}

// ---- configs ----
const configs = [];
for (const n of [2, 3, 4]) for (const level of ['easy', 'medium', 'hard']) configs.push({ n, level, pace: 'mixed', presence: false });
for (const pace of ['reckless', 'patient']) configs.push({ n: 3, level: 'medium', pace, presence: false });
for (const addons of [['sunken-treasures'], ['promos'], ['sunken-treasures', 'promos'], ['dragon-presence'], ['mine-carts'], ['cave-ins'], ['darkness'], ['sunken-treasures', 'promos', 'dragon-presence', 'mine-carts', 'cave-ins', 'darkness']]) configs.push({ n: 3, level: 'medium', pace: 'mixed', addons, presence: false });
configs.push({ n: 3, level: 'medium', pace: 'mixed', presence: true });
for (const m of ['caveIns', 'flooding', 'mineCarts', 'darkness']) configs.push({ n: 3, level: 'medium', pace: 'mixed', presence: false, mods: [m] });

const games = [];
let k = 0;
const t0 = Date.now();
for (const c of configs) for (let i = 0; i < PER; i++) games.push(play(c, BASE_SEED * 100000 + k++));
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(games));

// ---- report ----
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—');
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (x) => x.toFixed(1);
const by = (xs, key) => xs.reduce((m, x) => ((m[key(x)] ||= []).push(x), m), {});
const table = (head, rows) => { const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length))); const line = (r) => r.map((c, i) => String(c).padEnd(w[i])).join('  '); console.log(line(head)); console.log(w.map((x) => '-'.repeat(x)).join('  ')); rows.forEach((r) => console.log(line(r))); console.log(); };

console.log(`\n${games.length} games (${PER} per config, base seed ${BASE_SEED}) in ${secs}s`);
const bad = games.filter((g) => g.error || g.stalled);
console.log(`errors/stalls: ${bad.length}${bad.length ? ' — seeds ' + bad.slice(0, 10).map((g) => `${g.seed} (${g.error || 'stalled'})`).join(', ') : ''}\n`);
const ok = games.filter((g) => !g.error && !g.stalled);

const cfgName = (g) => `${g.n}p ${g.level} ${g.pace} base${g.addons.map((a) => ' +' + a).join('')}${g.presence ? ' +presence' : ''}${(g.mods || []).map((m) => ' +' + m).join('')}`;
console.log('== Per configuration ==');
table(['config', 'rounds', 'escaped', 'KO rescued', 'lost', 'nobody wins', 'win score', 'attacks', 'dmg dragon/other/air', 'deck out'],
  Object.entries(by(ok, cfgName)).map(([name, gs]) => {
    const ps = gs.flatMap((g) => g.players);
    return [name, f1(avg(gs.map((g) => g.rounds))), pct(ps.filter((p) => p.status === 'escaped').length, ps.length),
      pct(ps.filter((p) => p.status === 'ko' && p.rescued).length, ps.length), pct(ps.filter((p) => p.status === 'ko' && !p.rescued).length, ps.length),
      pct(gs.filter((g) => g.nobodyEscaped).length, gs.length), Math.round(avg(gs.flatMap((g) => g.players.filter((p) => p.won).map((p) => p.total)))),
      f1(avg(gs.map((g) => g.attacks))), ['dragon', 'other', 'drowning'].map((k) => f1(avg(gs.map((g) => (g.dmg[k] || 0) / g.n)))).join('/'),
      pct(gs.filter((g) => g.end === 'deck ran out').length, gs.length)];
  }));

const plain = (g) => !g.addons.length && !g.mods.length;
const mixedBase = ok.filter((g) => g.pace === 'mixed' && plain(g) && !g.presence);
console.log('== Seat (turn order) win rate, base mixed games ==');
table(['players', ...[0, 1, 2, 3].map((s) => `seat ${s + 1}`), 'fair share'],
  Object.entries(by(mixedBase, (g) => g.n)).map(([n, gs]) => [n, ...[0, 1, 2, 3].map((s) => (s < n ? pct(gs.filter((g) => g.players.find((p) => p.seat === s)?.won).length, gs.length) : '')), pct(1, Number(n))]));

console.log('== Bot style, all base-deck games ==');
const baseP = ok.filter(plain).flatMap((g) => g.players.map((p) => ({ ...p, n: g.n })));
table(['style', 'seats', 'win %', 'escape %', 'lost %', 'avg score (survivors)', 'avg artifact', 'cards bought'],
  Object.entries(by(baseP, (p) => p.style)).map(([st, ps]) => [st, ps.length, pct(ps.filter((p) => p.won).length, ps.length), pct(ps.filter((p) => p.status === 'escaped').length, ps.length),
    pct(ps.filter((p) => p.status === 'ko' && !p.rescued).length, ps.length), Math.round(avg(ps.filter((p) => p.total != null).map((p) => p.total))),
    f1(avg(ps.filter((p) => p.artifacts.length).map((p) => Math.max(...p.artifacts)))), f1(avg(ps.map((p) => p.bought.length)))]));

console.log('== Where winning points come from (winners, base deck) ==');
const winners = ok.filter(plain).flatMap((g) => g.players.filter((p) => p.won));
const keys = ['artifacts', 'mastery', 'cards', 'bonus', 'secrets', 'gold', 'items', 'monkeyIdols'];
table(['source', ...keys], [['avg pts', ...keys.map((k) => f1(avg(winners.map((p) => p.breakdown[k] || 0))))], ['share', ...keys.map((k) => pct(avg(winners.map((p) => p.breakdown[k] || 0)), avg(winners.map((p) => p.total))))]]);

console.log('== Artifact taken (all survivors and losers, base deck) ==');
const arts = by(baseP.flatMap((p) => p.artifacts.map((v) => ({ v, won: p.won, lost: p.status === 'ko' && !p.rescued }))), (a) => a.v);
table(['value', 'taken', 'holder won', 'holder lost in depths'], Object.entries(arts).sort((a, b) => a[0] - b[0]).map(([v, xs]) => [v, xs.length, pct(xs.filter((x) => x.won).length, xs.length), pct(xs.filter((x) => x.lost).length, xs.length)]));

console.log('== Cards: how often bought, and win rate of buyers vs everyone (base deck) ==');
const all = baseP.length, allWin = baseP.filter((p) => p.won).length / all;
const cards = {};
for (const p of baseP) for (const id of new Set(p.bought)) (cards[id] ||= []).push(p);
const rows = Object.entries(cards).filter(([, ps]) => ps.length >= 15).map(([id, ps]) => { const w = ps.filter((p) => p.won).length / ps.length; return [def(id).name, def(id).cost ?? '', ps.length, pct(ps.length, all), `${Math.round(w * 100)}%`, (w - allWin >= 0 ? '+' : '') + Math.round((w - allWin) * 100)]; });
rows.sort((a, b) => Number(b[5]) - Number(a[5]));
table(['card', 'cost', 'buyers', 'of seats', 'buyer win', 'vs avg'], rows);
console.log(`(baseline win rate per seat: ${Math.round(allWin * 100)}%; "vs avg" is correlation, not cause — strong decks buy more.)`);
