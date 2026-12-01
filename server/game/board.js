import { makeRng, rand } from './util.js';
// Board definitions: a rule-based random dungeon generator. Coordinates are in the board's geometry
// space (width x height) used by the client to draw the map.
// Room features: start, crystal, market, fountain, monkeyShrine, artifact (value),
//                majorSecret (true), minorSecrets (count), depths (bool), flooded (bool, Sunken Treasures)
// Tunnels: [from, to, opts]  opts: { boots: 2 (footprints), monsters: n, locked: true, oneWay: true (from -> to),
//                                   collapsed: true (Cave-ins: impassable rubble), cart: true (Mine carts),
//                                   shortcut: side (locked, down one side), passage: label (off the left edge, back in on the right) }

export const RAGE_TRACK = [2, 2, 3, 3, 4, 4, 5];
// 4-6 players: one more 3 on the track. Five or six thieves take more artifacts (each one angers the
// dragon), and on the base track the marker would reach the top in most games; bot sims put the
// marker's final place and the dragon damage per thief back in line with a 4-player base game.
export const RAGE_TRACK_LARGE = [2, 2, 3, 3, 3, 4, 4, 5];
export const RAGE_START = { 2: 2, 3: 1, 4: 0, 5: 0, 6: 0 }; // index by player count (1-player uses 2-player start)
export const HEALTH_MAX = 10;
export const CLANK_SUPPLY = 30;
// Cave-ins: dragon attacks keep at most this many tunnels collapsed (4-6 players map in brackets). Cards
// can bring more down; each later attack then clears two old ones until the dungeon is back at the cap.
export const RUBBLE_MAX = 6, RUBBLE_MAX_LARGE = 7;
export const DRAGON_CUBES = 24;
// 4-6 players: with the longer rage track the base 24 black cubes keep the dragon's bite per thief where
// it is in a 4-player game; six thieves add the most cubes to the bag, so their game gets three more black.
export const dragonCubesLarge = (thieves) => (thieves >= 6 ? 27 : 24);
export const MASTERY_POINTS = 20;
export const MARKET_PRICE = 7;
export const ARTIFACTS = [5, 7, 10, 15, 20, 25, 30];
// The 4-6 players map (wider: 5-6 rooms a row) holds three more artifacts: a second 10, 15 and 20.
export const LARGE_ARTIFACTS = [5, 7, 10, 10, 15, 15, 20, 20, 25, 30];


export class Board {
  constructor({ rooms, tunnels, name, geometry }) {
    this.name = name;
    this.rooms = rooms;
    this.tunnels = tunnels; // [from, to, opts]
    this.geometry = geometry; // { width, height, roomW, roomH, depthsY }
    this.byId = Object.fromEntries(rooms.map((r) => [r.id, r]));
  }
  room(id) { return this.byId[id]; }
  tunnelsFrom(roomId) {
    const out = [];
    for (const [a, b, opts = {}] of this.tunnels) {
      if (opts.collapsed) continue;
      if (a === roomId) out.push({ to: b, ...opts });
      else if (b === roomId && !opts.oneWay) out.push({ to: a, ...opts });
    }
    return out;
  }
  // Rooms next to this one. A mine cart track does not make its far end adjacent: teleports, adjacent
  // secrets and the dragon only follow ordinary tunnels.
  // Rooms one ordinary tunnel away. `rubble`: count collapsed tunnels too (a teleport goes straight through the rubble).
  connectedRooms(roomId, { rubble = false } = {}) {
    const out = new Set();
    for (const [a, b, o = {}] of this.tunnels) { if ((o.collapsed && !rubble) || o.cart) continue; if (a === roomId) out.add(b); if (b === roomId) out.add(a); }
    return [...out];
  }
  toJSON() { return { name: this.name, geometry: this.geometry, rooms: this.rooms, tunnels: this.tunnels.map(([a, b, o = {}]) => ({ from: a, to: b, ...o })) }; }
}

// centre-to-centre: roomW 180 plus 60 of tunnel, room for a two-icon label
const MIN_ROOM_GAP_X = 240;
const RANDOM_GEOMETRY = { width: 1500, height: 1000, roomW: 180, roomH: 78, depthsY: 500 };
const LARGE_GEOMETRY = { width: 1900, height: 1000, roomW: 180, roomH: 78, depthsY: 500 };

// --- geometry helpers for the generator ---
function segIntersectsRect(p, q, cx, cy, hw, hh) {
  // Liang–Barsky clip of segment p->q against the rect centred on (cx, cy)
  let t0 = 0, t1 = 1; const dx = q.x - p.x, dy = q.y - p.y;
  const checks = [[-dx, p.x - (cx - hw)], [dx, (cx + hw) - p.x], [-dy, p.y - (cy - hh)], [dy, (cy + hh) - p.y]];
  for (const [pk, qk] of checks) {
    if (pk === 0) { if (qk < 0) return false; continue; }
    const r = qk / pk;
    if (pk < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b) && o(a, b, c) !== 0 && o(c, d, a) !== 0;
}

// ---------------------------------------------------------------------------
// Random map generator. Rules:
//  - 7 rows of rooms below the start: 3 surface rows, 4 Depths rows.
//  - Every room in a row links to its nearest room in the row above (so everything is reachable),
//    plus optional second links and horizontal links to neighbours.
//  - Tunnel hazards are rolled per tunnel (footprints / monsters / one-way); one-way tunnels are
//    only kept if every room can still get back to the entrance.
//  - Master Keys matter in exactly two ways:
//      * the Vault: the 30-point artifact sits in a bottom-row room, sometimes with a locked
//        antechamber holding the 25-point artifact or a Major Secret; every way in is locked.
//      * the Shortcut: one extra locked passage joins a deep room straight to a surface room,
//        a fast way down early or a fast way out with the loot.
//  - Side passages (one, or two on the big map) join the left edge of the map to the right edge.
//  - Features are dealt from a surface pool and a Depths pool with artifact depth constraints.
// ---------------------------------------------------------------------------
const NAMES = {
  plain: ['Guard Post', 'Barracks', 'Entrance Hall', 'Store Room', 'Lookout', 'Lower Cells', 'Ossuary', 'Rat Warren', 'Collapsed Stair', 'Old Cistern', 'Hall of Statues', 'Spider Gallery', 'Broken Bridge', 'Echoing Vault', 'Dusty Archive', 'Torture Chamber', 'Wine Cellar', 'Dripping Passage', 'Kobold Den', 'Forgotten Shrine', 'Mushroom Grove', 'Bat Roost', 'Flooded Stair', 'Old Forge', 'Hall of Mirrors', 'Sunken Cellar', 'Rope Bridge', 'Chasm Ledge'],
  crystal: ['Glittering Cave', 'Crystal Grotto', 'Crystal Maze', 'Crystal Abyss', 'Shard Hollow', 'Prism Cavern'],
  market: ['Trading Post', 'Deep Market', 'Black Market', 'Smugglers’ Den', 'Goblin Bazaar'],
  fountain: ['Fountain Court', 'Healing Spring', 'Sacred Pool', 'Moss Well'],
  monkey: ['Monkey Shrine'],
  major: ['Chapel', 'Shrine of Secrets', 'Sunken Library', 'Ancient Altar', 'Sealed Reliquary', 'Oracle’s Cell'],
  minor: ['Guard Post', 'Store Room', 'Lookout', 'Lower Cells', 'Ossuary', 'Thieves’ Cache', 'Abandoned Camp', 'Crypt Niche', 'Hidden Alcove'],
  artifact: { 5: 'Armory', 7: 'Treasury Vault', 10: 'Forgotten Vault', 15: 'Dragon Hoard', 20: 'Golem Workshop', 25: 'Troll Den', 30: "Dragon’s Nest" },
};

// large: the 4-6 players map — wider rows (5-6 rooms) and three more artifacts. It is wider, not deeper:
// a fifth Depths row (tried) lengthens every trip out, and bot sims lost twice as many thieves to the
// countdown in the Depths as a 4-player base game does.
export function generateBoard(seed = Math.floor(rand() * 2 ** 31), { large = false } = {}) {
  const rnd = makeRng(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const take = (arr) => arr.splice(Math.floor(rnd() * arr.length), 1)[0];
  const shuf = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  // --- rooms on a jittered grid (wide canvas, generous row spacing) ---
  const G = large ? LARGE_GEOMETRY : RANDOM_GEOMETRY;
  const rowSpec = large ? [
    { y: 175, n: 5, depths: false }, { y: 305, n: 6, depths: false }, { y: 435, n: 6, depths: false },
    { y: 565, n: 6, depths: true }, { y: 695, n: 6, depths: true }, { y: 825, n: 6, depths: true }, { y: 950, n: 5 + (rnd() < 0.5 ? 1 : 0), depths: true },
  ] : [
    { y: 175, n: 4, depths: false }, { y: 305, n: 5, depths: false }, { y: 435, n: 5, depths: false },
    { y: 565, n: 5, depths: true }, { y: 695, n: 5, depths: true }, { y: 825, n: 5, depths: true }, { y: 950, n: 4 + (rnd() < 0.5 ? 1 : 0), depths: true },
  ];
  const last = rowSpec.length; // index of the bottom row in rows (rows[0] is the entrance)
  const rooms = [{ id: 'start', name: 'Outside the Dungeon', x: G.width / 2, y: 45, start: true, row: 0 }];
  const rows = [[rooms[0]]];
  const xMin = 160, xMax = G.width - 160;
  rowSpec.forEach((spec, ri) => {
    const row = [];
    for (let i = 0; i < spec.n; i++) {
      const x = Math.round(Math.min(xMax, Math.max(xMin, xMin + ((xMax - xMin) * (i + 0.5)) / spec.n + (rnd() - 0.5) * 80)));
      const y = Math.round(spec.y + (rnd() - 0.5) * 10);
      const r = { id: `r${ri + 1}_${i}`, name: '', x, y, depths: spec.depths, row: ri + 1 };
      row.push(r); rooms.push(r);
    }
    // keep neighbours far enough apart that the tunnel between them (and its hazard label) shows:
    // rows are 130 apart, so with roomH 78 and ±5 jitter at least ~42 of every vertical tunnel is visible
    for (let i = 1; i < row.length; i++) row[i].x = Math.max(row[i].x, row[i - 1].x + MIN_ROOM_GAP_X);
    for (let i = row.length - 1; i >= 0; i--) row[i].x = Math.min(row[i].x, i + 1 < row.length ? row[i + 1].x - MIN_ROOM_GAP_X : xMax);
    rows.push(row);
  });

  // --- tunnels ---
  const edges = new Map(); // key -> [a, b, opts]
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const link = (a, b, opts = {}) => { const k = key(a.id, b.id); if (!edges.has(k)) edges.set(k, [a.id, b.id, opts]); return edges.get(k); };
  const dist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * 0.6);
  // A tunnel is "blocked" if it would pass through a third room or cross an existing tunnel.
  const hw = G.roomW / 2 + 14, hh = G.roomH / 2 + 14;
  const blocked = (a, b) => {
    for (const r of rooms) if (r !== a && r !== b && segIntersectsRect(a, b, r.x, r.y, hw, hh)) return true;
    for (const [ia, ib] of edges.values()) {
      if (ia === a.id || ia === b.id || ib === a.id || ib === b.id) continue;
      const ra = rooms.find((r) => r.id === ia), rb = rooms.find((r) => r.id === ib);
      if (segmentsCross(a, b, ra, rb)) return true;
    }
    return false;
  };
  const linkClean = (cands, r, force) => { for (const c of cands) if (!blocked(c, r)) { link(c, r); return true; } if (force && cands[0]) { link(cands[0], r); return true; } return false; };
  // start -> middle of row 1
  const r1 = [...rows[1]].sort((a, b) => Math.abs(a.x - G.width / 2) - Math.abs(b.x - G.width / 2));
  link(rooms[0], r1[0]);
  if (rnd() < 0.5 && !blocked(rooms[0], r1[1])) link(rooms[0], r1[1]);
  for (let ri = 1; ri < rows.length; ri++) {
    const row = rows[ri];
    // horizontal links between neighbours
    for (let i = 0; i + 1 < row.length; i++) if (ri === 1 || rnd() < 0.72) link(row[i], row[i + 1]);
    // vertical links to the previous row: nearest first, then optional second links that stay clean
    if (ri >= 2) {
      const above = rows[ri - 1];
      for (const r of row) linkClean([...above].sort((a, b) => dist(a, r) - dist(b, r)), r, true);
      for (const r of row) {
        const sorted = [...above].sort((a, b) => dist(a, r) - dist(b, r)).filter((a) => !edges.has(key(a.id, r.id)));
        if (sorted[0] && rnd() < 0.42 && Math.abs(sorted[0].x - r.x) < 380 && !blocked(sorted[0], r)) link(sorted[0], r);
      }
    }
  }
  const tunnels = [...edges.values()];
  const byId = Object.fromEntries(rooms.map((r) => [r.id, r]));

  // --- helpers over the current tunnel list ---
  const reachable = (from, { respectOneWay = true, skipLocked = false, reverse = false } = {}) => {
    const seen = new Set([from]); const stack = [from];
    while (stack.length) {
      const cur = stack.pop();
      for (const [a, b, o = {}] of tunnels) {
        if (skipLocked && o.locked) continue;
        let nexts = [];
        const fwd = !respectOneWay || !o.oneWay;
        if (!reverse) { if (a === cur) nexts.push(b); if (b === cur && fwd) nexts.push(a); }
        else { if (b === cur) nexts.push(a); if (a === cur && fwd) nexts.push(b); }
        for (const n of nexts) if (!seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    return seen;
  };
  // connectivity guard
  let reach = reachable('start', { respectOneWay: false });
  for (const r of rooms) if (!reach.has(r.id)) {
    const cands = rooms.filter((o) => reach.has(o.id) && o.row === r.row - 1).sort((a, b) => dist(a, r) - dist(b, r));
    const c = cands.find((o) => !blocked(o, r)) || cands[0];
    tunnels.push([c.id, r.id, {}]); edges.set(key(c.id, r.id), tunnels[tunnels.length - 1]);
    reach = reachable('start', { respectOneWay: false });
  }

  // --- features ---
  const surface = rooms.filter((r) => r.row >= 1 && r.row <= 3);
  const depths = rooms.filter((r) => r.row >= 4);
  const assign = (room, f) => Object.assign(room, f);
  const freeIn = (list) => list.filter((r) => !r.feature);
  const placeArtifact = (value, candidates) => { const r = take(shuf(freeIn(candidates))); assign(r, { feature: 'artifact', artifact: value, name: NAMES.artifact[value] }); return r; };
  // the 30 goes in a bottom-row room with the fewest tunnels
  const bottom = rows[rows.length - 1];
  const degree = (r) => tunnels.filter(([a, b]) => a === r.id || b === r.id).length;
  const nest = [...bottom].sort((a, b) => degree(a) - degree(b) || rnd() - 0.5)[0];
  assign(nest, { feature: 'artifact', artifact: 30, name: NAMES.artifact[30] });
  // the Vault pocket: the nest plus, often, one locked antechamber next to it
  const pocket = [nest];
  const adjacent = (r) => rooms.filter((o) => o !== r && tunnels.some(([a, b]) => (a === r.id && b === o.id) || (b === r.id && a === o.id)));
  const anteCands = adjacent(nest).filter((o) => o.row >= last - 1 && degree(o) <= 3);
  let anteHas25 = false;
  if (anteCands.length && rnd() < 0.65) {
    const ante = anteCands[Math.floor(rnd() * anteCands.length)];
    pocket.push(ante);
    if (rnd() < 0.5) { assign(ante, { feature: 'artifact', artifact: 25, name: 'Treasure Antechamber' }); anteHas25 = true; }
    else assign(ante, { feature: 'major', majorSecret: true, name: 'Sealed Reliquary' });
  }
  if (large) {
    placeArtifact(5, rows[2]);
    placeArtifact(7, rows[3]);
    placeArtifact(10, rows[4]);
    placeArtifact(10, [...rows[4], ...rows[5]]);
    placeArtifact(15, rows[5]);
    placeArtifact(15, [...rows[5], ...rows[6]]);
    placeArtifact(20, rows[6]);
    placeArtifact(20, [...rows[6], ...rows[7]]);
    if (!anteHas25) placeArtifact(25, [...rows[6], ...rows[7]]);
  } else {
    placeArtifact(5, rows[2]);
    placeArtifact(7, rows[3]);
    placeArtifact(10, [...rows[4]]);
    placeArtifact(15, [...rows[4], ...rows[5]]);
    placeArtifact(20, [...rows[5], ...rows[6]]);
    if (!anteHas25) placeArtifact(25, [...rows[6], ...rows[7]]);
  }
  const dealt = (pool, list) => { const free = shuf(freeIn(list)); for (const f of pool) { const r = free.pop(); if (!r) break; assign(r, f); } };
  const featureDefs = {
    market: () => ({ feature: 'market', market: true }), crystal: () => ({ feature: 'crystal', crystal: true }), fountain: () => ({ feature: 'fountain', fountain: true }),
    monkey: () => ({ feature: 'monkey', monkeyShrine: true }), major: () => ({ feature: 'major', majorSecret: true }), minor: () => ({ feature: 'minor', minorSecrets: 2 }), plain: () => ({ feature: 'plain' }),
  };
  const surfaceKinds = ['market', 'crystal', 'fountain', 'major', 'minor', 'minor', 'minor', 'minor', 'plain', 'plain', 'plain', 'plain'];
  const depthsKinds = ['market', 'market', 'crystal', 'crystal', 'crystal', 'fountain', 'fountain', 'monkey', 'major', 'major', 'major', 'minor', 'minor', 'minor', 'minor', 'plain', 'plain', 'plain'];
  // the big map: more of everything for more thieves (a second surface market and crystal cave, and so on).
  // Its extra Depths rooms mostly hold the extra artifacts, so the Depths extras show only in spare rooms.
  if (large) { surfaceKinds.push('market', 'crystal', 'minor', 'minor'); depthsKinds.push('market', 'crystal', 'fountain', 'major', 'major', 'minor', 'minor', 'minor'); }
  const surfacePool = surfaceKinds.map((k) => featureDefs[k]());
  const depthsPool = depthsKinds.map((k) => featureDefs[k]());
  // never a crystal cave directly off the entrance row
  dealt(surfacePool, surface.filter((r) => r.row !== 1 || true));
  dealt(depthsPool, depths);
  for (const r of rooms) if (!r.feature && !r.start) assign(r, featureDefs.plain());
  // names
  const pools = Object.fromEntries(Object.entries(NAMES).filter(([k]) => k !== 'artifact').map(([k, v]) => [k, shuf([...v])]));
  const used = new Set(rooms.map((r) => r.name).filter(Boolean));
  for (const r of rooms) {
    if (r.name) continue;
    const pool = pools[r.feature] || pools.plain;
    let n = pool.length ? pool.pop() : null;
    while (n && used.has(n)) n = pool.length ? pool.pop() : null;
    if (!n) { n = pools.plain.pop(); while (n && used.has(n)) n = pools.plain.pop(); }
    r.name = n || `Chamber ${r.id.slice(1)}`;
    used.add(r.name);
  }

  // --- hazards ---
  // the big map has ~25% more tunnels: footprints are rarer there, so a map holds about as many as a normal one
  // (about 8) and the extra size is real distance, not more double-Boot tunnels
  const footprints = large ? 0.10 : 0.14;
  const monsterTunnels = 0.12;
  for (const t of tunnels) {
    const [a, b] = t; const o = t[2] = t[2] || {};
    if (a === 'start' || b === 'start') continue;
    const deep = byId[a].depths || byId[b].depths;
    const roll = rnd();
    if (roll < footprints) o.boots = 2;
    // monster tunnels (12%) hit hard (1-3 swords, as on the printed boards):
    // up to 2 on the surface, up to 3 in the Depths
    else if (roll < footprints + monsterTunnels) { const m = rnd(); o.monsters = deep ? (m < 0.3 ? 1 : m < 0.7 ? 2 : 3) : (m < 0.55 ? 1 : 2); }
    else if (roll < footprints + monsterTunnels + 0.08) o.oneWay = true;
  }
  // locks: every tunnel crossing the Vault pocket boundary is locked and otherwise plain;
  // tunnels inside the pocket are plain
  const inPocket = (id) => pocket.some((r) => r.id === id);
  for (const t of tunnels) {
    const a = inPocket(t[0]), b = inPocket(t[1]);
    if (a && b) t[2] = {};
    else if (a || b) t[2] = { locked: true };
  }
  // the Shortcut: a locked passage from deep in the Depths up to the surface, routed along one
  // side of the map so it never passes under other rooms
  const side = rnd() < 0.5 ? 'left' : 'right';
  const edgeDist = (r) => (side === 'left' ? r.x : G.width - r.x);
  const deepRooms = rooms.filter((r) => r.row >= last - 2 && !inPocket(r.id)).sort((a, b) => edgeDist(a) - edgeDist(b));
  const highRooms = rooms.filter((r) => r.row >= 1 && r.row <= 2).sort((a, b) => edgeDist(a) - edgeDist(b));
  const shortcutEnds = new Set();
  if (deepRooms[0] && highRooms[0]) { tunnels.push([highRooms[0].id, deepRooms[0].id, { locked: true, shortcut: side }]); shortcutEnds.add(highRooms[0].id).add(deepRooms[0].id); }
  // Side passages: a room on the left edge joined straight to one on the right edge, the tunnel running
  // off one side of the map and coming back in on the other. One on the normal map, two on the big one;
  // each joins the leftmost room of a row to the rightmost room of the same row or the next, and no
  // room holds two of them (or the Shortcut too). Ordinary 1-Boot tunnels with no hazards.
  const passageRows = shuf(rows.slice(2, last).map((_, i) => i + 2)); // never the entrance row or the bottom row
  let label = 0;
  for (const ri of passageRows) {
    if (label >= (large ? 2 : 1)) break;
    const lo = [...rows[ri]].sort((p, q) => p.x - q.x)[0];
    const hiRow = rows[Math.min(last, ri + (rnd() < 0.5 ? 0 : 1))];
    const hi = [...hiRow].sort((p, q) => q.x - p.x)[0];
    const used = (r) => shortcutEnds.has(r.id) || inPocket(r.id) || tunnels.some(([a, b, o]) => o.passage && (a === r.id || b === r.id));
    if (!lo || !hi || lo === hi || used(lo) || used(hi)) continue;
    if (tunnels.some(([a, b]) => (a === lo.id && b === hi.id) || (a === hi.id && b === lo.id))) continue;
    tunnels.push([lo.id, hi.id, { passage: String.fromCharCode(65 + label++) }]); // 'A', 'B': the matching marks at either end
  }
  // orient one-way tunnels: prefer pointing away from the entrance, then validate escape routes
  for (const t of tunnels) if (t[2].oneWay) { if (byId[t[0]].row > byId[t[1]].row) [t[0], t[1]] = [t[1], t[0]]; }
  const everyoneCanEscape = () => { const back = reachable('start', { respectOneWay: true, skipLocked: true, reverse: true }); return rooms.every((r) => inPocket(r.id) || back.has(r.id)); };
  const everythingReachable = () => { const fwd = reachable('start', { respectOneWay: true, skipLocked: true }); return rooms.every((r) => inPocket(r.id) || fwd.has(r.id)); };
  for (const t of tunnels) {
    if (t[2].oneWay && !(everyoneCanEscape() && everythingReachable())) { delete t[2].oneWay; }
  }
  // the pocket must be reachable (with a key): drop one-ways that would seal it, then confirm
  for (const r of pocket) if (!reachable('start', { respectOneWay: true }).has(r.id)) { for (const t of tunnels) if (t[2].oneWay) delete t[2].oneWay; }

  const cleanRooms = rooms.map(({ feature, row, ...r }) => r);
  const cleanTunnels = tunnels.map(([a, b, o]) => [a, b, Object.keys(o).length ? o : undefined]).map(([a, b, o]) => (o ? [a, b, o] : [a, b]));
  return new Board({ rooms: cleanRooms, tunnels: cleanTunnels, name: `random-${seed}`, geometry: G });
}

// Sunken Treasures: flood a few rooms in the Depths, in two or three small connected pools.
// Returns a new Board; the original is never changed in place.
// Crystal Caves, Markets and the start never flood.
export function floodBoard(board, rnd = rand) {
  const rooms = board.rooms.map((r) => ({ ...r }));
  const byId = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const ok = (r) => r && r.depths && !r.start && !r.crystal && !r.market && !r.flooded;
  const target = Math.max(5, Math.round(rooms.filter((r) => r.depths).length * 0.3));
  let flooded = 0, tries = 0;
  while (flooded < target && tries++ < 50) {
    const seeds = rooms.filter(ok);
    if (!seeds.length) break;
    let r = seeds[Math.floor(rnd() * seeds.length)];
    const size = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < size && r && flooded < target; k++) {
      r.flooded = true; flooded++;
      const next = board.connectedRooms(r.id).map((id) => byId[id]).filter(ok);
      r = next[Math.floor(rnd() * next.length)];
    }
  }
  return new Board({ rooms, tunnels: board.tunnels, name: board.name, geometry: board.geometry });
}

// Cave-ins: rooms you can walk to from `from` (reverse: rooms that can walk to `from`), by the movement
// rules: one-way tunnels only go one way, collapsed tunnels are impassable, locked ones are passable
// (as with a Master Key) unless skipLocked. `without` is a tunnel index to treat as collapsed too.
export function reachableRooms(board, from, { reverse = false, skipLocked = false, without = -1 } = {}) {
  const seen = new Set([from]), stack = [from];
  while (stack.length) {
    const cur = stack.pop();
    board.tunnels.forEach(([a, b, o = {}], i) => {
      if (i === without || o.collapsed || (skipLocked && o.locked)) return;
      const [here, there] = reverse ? [b, a] : [a, b];
      const next = here === cur ? there : there === cur && !o.oneWay ? here : null;
      if (next != null && !seen.has(next)) { seen.add(next); stack.push(next); }
    });
  }
  return seen;
}

// Cave-ins: the tunnels that could collapse now. Only plain Depths tunnels (never locked or the
// Shortcut), and only if the dungeon stays whole: every room that could get back to the exit still
// can, and every room that could be reached from it still can. That is checked both with a Master
// Key and without one, so nobody is ever left needing a key they do not have to get home.
// anywhere: surface tunnels may come down too (a card aimed anywhere on the map); the rest still holds.
export function caveInCandidates(board, { anywhere = false } = {}) {
  const views = [{}, { skipLocked: true }];
  const before = views.map((v) => [reachableRooms(board, 'start', { ...v, reverse: true }), reachableRooms(board, 'start', v)]);
  const out = [];
  board.tunnels.forEach(([a, b, o = {}], i) => {
    if (o.collapsed || o.cart || o.locked || o.shortcut || o.passage) return; // cart rails never collapse
    if (!anywhere && (!board.room(a)?.depths || !board.room(b)?.depths)) return;
    const whole = views.every((v, k) => {
      const back = reachableRooms(board, 'start', { ...v, reverse: true, without: i });
      const fwd = reachableRooms(board, 'start', { ...v, without: i });
      return [...before[k][0]].every((id) => back.has(id)) && [...before[k][1]].every((id) => fwd.has(id));
    });
    if (whole) out.push(i);
  });
  return out;
}

// Cave-ins: bring down one eligible tunnel, picked at random. The tunnel list and the tunnel's opts
// are replaced, never changed in place. Returns [from, to] of the collapsed tunnel, or null.
export function collapseTunnel(board, rnd = rand) {
  const cands = caveInCandidates(board);
  if (!cands.length) return null;
  return collapseTunnelAt(board, cands[Math.floor(rnd() * cands.length)]);
}
// Bring down tunnel i (the caller has checked it is a candidate). Returns [from, to].
export function collapseTunnelAt(board, i) {
  const [a, b, o = {}] = board.tunnels[i];
  board.tunnels = board.tunnels.map((t, k) => (k === i ? [a, b, { ...o, collapsed: true }] : t));
  return [a, b];
}

// Mine carts: a few cart tracks, each a straight two-way line between two rooms that are far apart
// by tunnel. Riding one always costs 1 Boot and makes CART_CLANK Clank! (see Game#legalFor).
// A track is an ordinary tunnel tuple [a, b, { cart: true }]. Returns a new Board.
// Rules: ends 3 to CART_MAX_TUNNELS tunnels apart and at most CART_MAX_ROWS rows apart (so a ride saves
// a few Boots but never drops you from the top of the map to the bottom of the Depths), not already linked, never the entrance or the locked
// Vault pocket, ends never shared between tracks, the line never runs through another room's box or
// over another track, and at least one track joins the surface to the Depths. Longer rides win,
// then lines that cross fewer tunnels and keep clear of rooms. When no pair fits, the board gets fewer tracks.
export const CART_CLANK = 2;
export const CART_MAX_TUNNELS = 4, CART_MAX_ROWS = 2;
export function addMineCarts(board, rnd = rand) {
  const G = board.geometry || RANDOM_GEOMETRY;
  const rooms = board.rooms.filter((r) => !r.start);
  const want = rooms.length >= 34 ? 3 : 2; // the bigger dungeons (five rooms on the bottom row) get three
  const pos = (id) => board.room(id);
  // rows of the map (generated boards don't keep them): rooms whose y is within 40 share a row
  const ys = [...new Set(board.rooms.map((r) => r.y))].sort((p, q) => p - q);
  const rowOfY = {}; let row = 0;
  ys.forEach((y, i) => { if (i && y - ys[i - 1] > 40) row++; rowOfY[y] = row; });
  const rowOf = (r) => rowOfY[r.y];
  // tunnel distance between rooms, ignoring locks and one-way arrows
  const adj = {};
  for (const [a, b] of board.tunnels) { (adj[a] ||= new Set()).add(b); (adj[b] ||= new Set()).add(a); }
  const bfs = (from, skip = () => false) => {
    const d = { [from]: 0 }, q = [from];
    while (q.length) { const u = q.shift(); for (const v of adj[u] || []) if (d[v] == null && !skip(u, v)) { d[v] = d[u] + 1; q.push(v); } }
    return d;
  };
  // the Vault pocket: rooms that can only be reached through a locked tunnel
  const locked = new Set(board.tunnels.filter(([, , o]) => o?.locked).map(([a, b]) => `${a}|${b}`));
  const open = bfs('start', (u, v) => locked.has(`${u}|${v}`) || locked.has(`${v}|${u}`));
  const ok = rooms.filter((r) => open[r.id] != null);
  // clearance: the widest gap (from CLEARANCES) the line keeps from every other room's box; the rail is
  // drawn under the rooms, so a narrow gap still reads, but roomier lines are preferred
  const CLEARANCES = [12, 8, 5, 2], MIN_SHOWN = 110;
  const clearance = (a, b) => CLEARANCES.find((m) => !board.rooms.some((r) => r !== a && r !== b && segIntersectsRect(a, b, r.x, r.y, G.roomW / 2 + m, G.roomH / 2 + m)));
  const straight = board.tunnels.filter(([, , o]) => !o?.shortcut && !o?.cart && !o?.passage);
  const cands = [];
  for (let i = 0; i < ok.length; i++) {
    const a = ok[i], d = bfs(a.id);
    for (let j = i + 1; j < ok.length; j++) {
      const b = ok[j];
      if (d[b.id] == null || d[b.id] < 3) continue; // also rules out rooms already linked
      // a shortcut, not an express lift: at most CART_MAX_TUNNELS tunnels' worth and CART_MAX_ROWS rows of depth
      if (d[b.id] > CART_MAX_TUNNELS || Math.abs(rowOf(a) - rowOf(b)) > CART_MAX_ROWS) continue;
      // how much track shows between the two room boxes: a stub between neighbours is a poor ride
      const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y), len = Math.hypot(dx, dy);
      const shown = len * Math.max(0, 1 - 2 * Math.min(G.roomW / 2 / (dx || 1e-9), G.roomH / 2 / (dy || 1e-9)));
      const clear = clearance(a, b);
      if (clear == null) continue;
      const crossings = straight.filter(([x, y]) => x !== a.id && x !== b.id && y !== a.id && y !== b.id && segmentsCross(a, b, pos(x), pos(y))).length;
      cands.push({ a, b, down: !a.depths !== !b.depths, score: crossings * 0.6 + (12 - clear) * 0.15 - Math.min(d[b.id], 6) * 1.4 - len / 150 + (shown < MIN_SHOWN ? 3 : 0) + rnd() * 1.5 });
    }
  }
  cands.sort((x, y) => x.score - y.score);
  const tracks = [], used = new Set();
  const fits = (c) => !used.has(c.a.id) && !used.has(c.b.id) && !tracks.some(([x, y]) => segmentsCross(c.a, c.b, pos(x), pos(y)));
  const lay = (c) => { tracks.push([c.a.id, c.b.id, { cart: true }]); used.add(c.a.id); used.add(c.b.id); };
  const first = cands.find((c) => c.down); // a fast way down to the Depths and back up
  if (first) lay(first);
  for (const c of cands) if (tracks.length < want && fits(c)) lay(c);
  return new Board({ rooms: board.rooms, tunnels: [...board.tunnels, ...tracks], name: board.name, geometry: board.geometry });
}

export function publicRules() {
  return { rageTrack: RAGE_TRACK, rageTrackLarge: RAGE_TRACK_LARGE };
}
