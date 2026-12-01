// Computer-controlled thief. `nextAction(game, p)` looks at the game and returns ONE action
// (the same shape a browser sends), or null when it is not this bot's move. The server calls it
// repeatedly with a short delay so humans can watch the bot play.
//
// It is a hand-written heuristic player, not a trained network: it values cards by what they
// produce, plans a route to the artifact that is worth the most for the risk, and heads home
// once it has loot or is getting hurt.
//
// Two independent knobs shape a bot:
//   style  (per bot, rolled when it joins): how it likes to play — see STYLES
//   level  (game option botLevel): how well it plays — see LEVELS
//   pace   (game option botPace): which styles are dealt and how fast they push — see PACES
import { def, CARD_DEFS } from './cards/index.js';
import { SECRET_DEFS } from './secrets.js';
import { HEALTH_MAX, MARKET_PRICE, CART_CLANK } from './board.js';
import { rand } from './util.js';

// at most 20 characters, no quotes or apostrophes (player names are cleaned of them)
export const BOT_NAMES = [
  'Sir Pilfer', 'Mags the Quiet', 'Old Rattlebag', 'Wren Lightfoot', 'Brother Snatch', 'Lady Gloves', 'Tobin Twelvetoes', 'Nix',
  'Sneaky Pete', 'Clanky McClankface', 'Lord Butterfingers', 'Grabby Abby', 'Pockets Malone', 'Shifty Steve',
  'Baron von Yoink', 'Tiptoe Tess', 'Loud Larry', 'Duchess Dropsalot', 'Count Coinpurse', 'Fumbles',
  'Greasy Gerald', 'Ned the Nimble', 'Madam Mayhem', 'Squeaky Boots', 'Uncle Swipes', 'Dame Fingerwiggle',
  'Barnaby Bigbag', 'Clatterjack', 'Gutsy Gwen', 'Professor Plunder', 'Mister Sticky', 'Hasty Hilda',
  'Wobbly Bob', 'The Great Grabbo', 'Rusty Lockpick', 'Kevin', 'Snorri Snoreless', 'Lucky Lou',
];
export const BOT_FIRST_NAMES = ['Sir', 'Old', 'Lady', 'Brother', 'Mags', 'Wren', 'Tobin', 'Nix', 'Thorin', 'Fiona', 'Garrick', 'Lydia', 'Roderick', 'Selene', 'Vex', 'Zara', 'Bram', 'Cora', 'Dorian', 'Elara', 'Finn', 'Gideon', 'Harlow', 'Isolde', 'Jasper', 'Kael', 'Lyra', 'Milo', 'Niamh', 'Orin', 'Peregrine', 'Quinn', 'Rhiannon', 'Soren', 'Tamsin', 'Ulric', 'Vesper', 'Wrenna', 'Xander', 'Yara', 'Zephyr'];

// haste: >1 grabs the nearest artifact and runs; <1 walks further for a bigger one
// risk: random per-bot spread on top of haste
// cardW: how much it wants to buy cards; bootW: how much it values movement; points: extra love for point cards
// buildRounds: rounds spent near the entrance building a deck before delving
// homeAt: damage at which it heads for the exit if it holds an artifact
// about: plain description shown on the player sheet
// backpack: plans a market trip to buy one, then fills it; goldW: how much it wants gold (for that backpack)
// greed: ignores the usual reasons to turn back (rage, a rival escaping) until it is badly hurt
export const STYLES = {
    raider: { label: 'Reckless raider', about: 'Grabs the nearest decent artifact and sprints for the exit. Prefers movement to buying cards and shrugs off Clank!, so it is usually first out, with a smaller haul.', grab: 10, haste: 1.6, risk: [0.9, 1.2], cardW: 0.6, bootW: 1.9, clankW: 0.5, buildRounds: [0, 0], homeAt: 8 },
    builder: { label: 'Patient deck-builder', about: 'Spends the first rounds near the entrance buying cards, especially ones worth points, then delves with a stronger deck. Slow to start, dangerous late.', haste: 0.8, risk: [0.9, 1.2], cardW: 1.4, bootW: 1, clankW: 1, points: 0.4, buildRounds: [1, 2], homeAt: 6 },
    balanced: { label: 'Steady thief', about: 'Weighs each artifact against how far and how dangerous it is to reach. No strong habits, just sensible choices.', haste: 1, risk: [0.75, 1.35], cardW: 1, bootW: 1.2, clankW: 1, buildRounds: [0, 0], homeAt: 6 },
    greedy: { label: 'Greedy delver', about: 'Hoards gold for a backpack, then goes deep to fill it with two of the biggest artifacts. Ignores the angry dragon and rivals escaping until it is badly hurt, so it comes back rich or not at all.', haste: 0.35, risk: [0.9, 1.2], cardW: 0.9, bootW: 1.4, clankW: 0.8, goldW: 3, buildRounds: [0, 1], homeAt: 9, backpack: true, greed: true },
};

// noise: random error added to every judgement; slip: chance of skipping a good buy or fight;
// careless: misjudges wounds, grabs the first artifact it finds, sometimes picks prompts at random.
// detour: takes slightly longer routes past secrets, idols and markets;
// rivals: skips artifacts another thief will reach first; tune: multipliers on the value weights.
// (Tuned by simulation: a planned knapsack buy and pickier buying both made bots weaker.)
export const LEVELS = {
    easy: { label: 'Easy', noise: 2.5, slip: 0.35, potions: false, careless: true },
    medium: { label: 'Medium', noise: 0, slip: 0, potions: true, careless: false },
    hard: { label: 'Hard', noise: 0, slip: 0, potions: true, careless: false, detour: true, rivals: true, tune: { haste: 0.7 } },
};

// Game length. reckless: only fast styles, pushed harder, so games end sooner;
// patient: only slow styles that build a deck first, so games run longer.
// styles: the pool bots are dealt from; haste: multiplier on the style's haste; build: extra build rounds;
// grab: take any artifact at least this valuable on the way, instead of walking on to the planned one;
// explore: detours past secrets, idols and markets on the way down (like Hard bots);
// linger: until this round, a thief holding an artifact keeps looting nearby rooms (the depths first) while it is
//   safe: under 5 damage, nobody out, and the dragon's rage below calm (default 5).
export const PACES = {
    reckless: { label: 'Reckless', styles: ['raider', 'balanced', 'greedy'], haste: 2, build: 0, grab: 8 },
    mixed: { label: 'Mixed', styles: Object.keys(STYLES), haste: 1, build: 0 },
    patient: { label: 'Patient', styles: ['builder', 'balanced', 'greedy'], haste: 0.25, build: 0, explore: true, linger: 16, calm: 7 },
};

const between = ([a, b]) => a + rand() * (b - a);

// The per-bot profile stored on the player. Styles are dealt from the pace's pool so a table gets a mix.
export function makeBotProfile(existingStyles = [], pace = 'mixed') {
    const P = PACES[pace] || PACES.mixed;
    const all = P.styles;
    const fresh = all.filter((s) => !existingStyles.includes(s));
    const pool = fresh.length ? fresh : all;
    const style = pool[Math.floor(rand() * pool.length)];
    const S = STYLES[style];
    return { style, risk: between(S.risk), buildRounds: Math.round(between(S.buildRounds)) + P.build };
}

const styleOf = (p) => STYLES[p.bot?.style] || STYLES.balanced;
const paceOf = (game) => PACES[game.options?.botPace] || PACES.mixed;
const levelOf = (game, p) => LEVELS[p?.bot?.level || game.options?.botLevel] || LEVELS.medium;
const jitter = (game, p) => (rand() - 0.5) * levelOf(game, p).noise;

// ---------------- valuing cards ----------------
function effectValue(list, ctx) {
    let v = 0;
    for (const e of list || []) {
        if (typeof e === 'function' || e.fn) { v += 1; continue; }
        v += (e.skill || 0) * 1 + (e.swords || 0) * 0.85 + (e.boots || 0) * ctx.bootW + (e.gold || 0) * (ctx.goldW ?? 0.6)
            + (e.draw || 0) * ctx.drawW - (e.clank || 0) * ctx.clankW + (e.heal || 0) * ctx.healW + (e.teleport || 0) * 1.5;
        if (e.choose) v += e.choose.map((o) => effectValue(o.effects, ctx)).sort((a, b) => b - a).slice(0, e.pick || 1).reduce((s, x) => s + x, 0);
        if (e.when) v += 0.5 * effectValue(e.effects, ctx);
        if (e.if) v += 0.5 * effectValue(e.then, ctx) + 0.5 * effectValue(e.else, ctx);
        if (e.score) v += e.score * ctx.pointW;
        if (e.replaceWith) v -= 1.5;
        if (e.stealCard) v += ctx.canSteal?.(e.stealCard) ? 4 : -1; // only worth buying with a holder in reach // loses one of your bought cards
        if (e.discardThen) v += effectValue(e.discardThen, ctx) - 0.9;
        if (e.trash) v += 0.6;
        if (e.flag) v += 0.5;
        if (e.othersClank) v += 0.5;
        if (e.allClank) v -= 0.3;
        if (e.dragonAttack) v -= 1.5;
        if (e.caveIn) v -= 0.3; // a random tunnel: as likely to block your own way home
        if (e.blastTunnel) v += 0.2;
        if (e.collapseAnywhere) v += 0.3;
        if (e.clearRubble) v += 0.2;
        if (e.reopenRubble) v += 0.3;
        if (e.goldPerRubble) v += 1.2; // about two collapsed tunnels' worth of gold
        if (e.light) v += 0.3;
        if (e.reveal) v += e.reveal === 'artifact' ? 0.6 : 0.3;
        if (e.buyTomes) v += 2;
        if (e.skillPerClank) v += 1.5;
        if (e.replaceRow) v += 0.3;
        if (e.takeAdjacentSecret) v += 1;
        if (e.gemDiscount) v += 0.3;
        if (e.goldBonus) v += 0.8;
        if (e.freeAcquire) v += 1.5;
        if (e.rage) v -= 0.3 * e.rage;
        if (e.transform) v += ctx.owns?.(e.transform.from) ? 2.5 : 0.2; // worth a lot once you hold the card it turns into something better
        if (e.gainCard) v -= 1; // the only card gained this way so far is a curse (Morgul Wound)
        if (e.perTag) v += 1.2 * effectValue(e.perTag.effects, ctx); // about one matching card in play
        if (e.topOfDeck) v += 0.6;
        if (e.scryDungeon) v += 0.5;
    }
    return v;
}

function context(game, p) {
    const late = lateness(game, p);
    const S = styleOf(p), T = levelOf(game, p).tune || {};
    return {
        late,
        building: !p.artifacts.length && Math.floor(game.turnNumber / game.players.length) < (p.bot?.buildRounds || 0),
        cardW: S.cardW * (T.card || 1),
        bootW: p.status === 'in' ? S.bootW * (T.boot || 1) : 0,
        drawW: 1.4 * (T.draw || 1),
        clankW: (0.35 + game.rageLevel() * 0.08 + p.damage * 0.05) * S.clankW * (T.clank || 1),
        healW: p.damage > 0 ? 0.9 : 0.1,
        goldW: S.backpack && !p.items.backpack ? 0.6 * (S.goldW || 1) : 0.6,
        pointW: 0.3 + 0.7 * late + (T.points || 0) + (S.points || 0),
        owns: (id) => [p.deck, p.hand, p.discard, p.playArea].some((z) => z.some((c) => c.id === id)),
        canSteal: (id) => { const near = new Set([p.room, ...game.board.connectedRooms(p.room)]); return game.players.some((o) => o !== p && o.status === 'in' && near.has(o.room) && [o.deck, o.hand, o.discard, o.playArea].some((z) => z.some((c) => c.id === id))); },
    };
}

// 0 at the start of the game, 1 when the end is close
function lateness(game, p) {
    let l = Math.min(1, game.turnNumber / (game.players.length * 14));
    if (p.artifacts.length) l = Math.max(l, 0.6);
    if (game.players.some((x) => x.status !== 'in')) l = 1;
    if (p.status !== 'in') l = 1;
    return Math.max(l, game.rageLevel() / 6);
}

function cardValue(game, p, d, ctx = context(game, p)) {
    const points = (d.points || 0) * ctx.pointW;
    if (d.kind === 'device') return effectValue(d.use, ctx) + (d.arrive ? 0.2 : 0) + rivalsBehind(game, p, d.use);
    if (d.kind === 'monster') return effectValue(d.defeat, ctx);
    // a card bought now gets played about once per pass through the deck for the rest of the game
    const plays = Math.max(0.3, 2.2 * (1 - ctx.late)) * (ctx.building ? 1.6 : 1);
    return (effectValue(d.play, ctx) * plays - 0.8) * ctx.cardW + points + effectValue(d.acquire, ctx); // -0.8: it dilutes the deck
}

// Enrage-style cards (anger the dragon, bring tunnels down): worth it once you hold an artifact and are out
// of the Depths, while rivals are still down there to suffer the attacks and the rubble.
function rivalsBehind(game, p, effects) {
    const angers = (effects || []).some((e) => e.rage > 0) && (effects || []).some((e) => e.caveIn);
    if (!angers || !p.artifacts.length || game.board.room(p.room)?.depths) return 0;
    const behind = game.players.filter((o) => o !== p && o.status === 'in' && game.board.room(o.room)?.depths).length;
    return behind ? 2 + behind : 0;
}

// ---------------- routing ----------------
// Dijkstra over tunnels. Cost ~ boots, plus a penalty for monsters, crystal caves and locks.
// A mine cart track costs 1 boot plus the price of its Clank! (see cartCost).
// reverse: costs of getting FROM every room TO `from`.
function routeCosts(game, p, from, { reverse = false } = {}) {
    const dist = { [from]: 0 }, prev = {};
    const todo = new Set(game.board.rooms.map((r) => r.id));
    const edges = (id) => {
        if (!reverse) return game.board.tunnelsFrom(id);
        const out = [];
        for (const [a, b, o = {}] of game.board.tunnels) { if (o.collapsed) continue; if (b === id) out.push({ to: a, ...o }); else if (a === id && !o.oneWay) out.push({ to: b, ...o }); }
        return out;
    };
    const risk = dragonRisk(game, p);
    // badly hurt: a monster tunnel could knock this thief out, so route around it when there is another way
    const monsterCost = p.damage >= HEALTH_MAX - 3 ? 40 : 1.3;
    while (todo.size) {
        let u = null;
        for (const id of todo) if (dist[id] !== undefined && (u === null || dist[id] < dist[u])) u = id;
        if (u === null) break;
        todo.delete(u);
        for (const t of edges(u)) {
            if (t.locked && !p.items.masterKey) continue;
            const room = game.board.room(reverse ? u : t.to);
            const swim = room.flooded && game.board.room(reverse ? t.to : u)?.flooded;
            const c = (t.cart ? 1 + cartCost(game, p, room.id, risk) : (t.boots || 1) + (swim ? 1 : 0) + (t.monsters || 0) * monsterCost) + (room.crystal ? 1.2 : 0) + (room.flooded ? 0.4 : 0)
                + dragonCost(game, p, room.id, risk); // keep clear of the hunting dragon
            if (dist[u] + c < (dist[t.to] ?? Infinity)) { dist[t.to] = dist[u] + c; prev[t.to] = u; }
        }
    }
    return { dist, prev };
}

function firstStep(prev, from, to) {
    let cur = to, guard = 0;
    while (prev[cur] !== undefined && prev[cur] !== from && guard++ < 100) cur = prev[cur];
    return prev[cur] === from ? cur : null;
}

// What is lying around in a room for the taking? (as far as this thief knows: see Darkness in engine.js)
function roomLoot(game, p, rid) {
    const r = game.board.room(rid), rs = game.knownRoomState(p, rid);
    if (!rs) return 0;
    let v = 0;
    if (rs.majorSecret) v += 3;
    if (rs.minorSecrets?.length) v += 1.5;
    if (r.monkeyShrine && rs.monkeyIdols > 0) v += 4;
    if (r.market && p.gold >= MARKET_PRICE && game.market.crowns.length) v += 3;
    if (r.fountain && p.damage > 0) v += 1;
    return v;
}

// Mine carts: what the ride's Clank! is worth in boots. Noise matters more as the dragon gets angry and
// the thief gets hurt (like card Clank!, scaled by the style's clankW), and far more when the dragon
// is hunting the Depths by sound and the cart arrives down there.
function cartCost(game, p, rid, risk = dragonRisk(game, p)) {
    if (game.turn?.flags.quietCarts && game.currentPlayer() === p) return 0; // greased wheels: no rattle this turn
    const per = (0.35 + game.rageLevel() * 0.08 + p.damage * 0.05) * styleOf(p).clankW * (levelOf(game, p).tune?.clank || 1);
    const hunted = game.dragonToken && game.board.room(rid)?.depths ? 0.4 + 1.5 * risk : 0;
    return CART_CLANK * (per + hunted);
}

// Dragon Presence: how badly would sharing a room with the dragon hurt this thief?
// Its attacks hit double there, so the danger is the expected number of this thief's cubes drawn per
// attack (their share of the bag and Clank! area, times cubes drawn), worse when already wounded.
// Being found also adds Clank! and lets it follow you, so even a quiet thief keeps some distance.
function dragonRisk(game, p) {
    if (!game.dragonToken) return 0;
    const mine = (game.bag[p.id] || 0) + (game.clankArea[p.id] || 0);
    const total = Object.values(game.bag).reduce((s, v) => s + v, 0) + Object.values(game.clankArea).reduce((s, v) => s + v, 0);
    const draws = game.rageValue() + game.dangerCount();
    const wounds = 1 + 2 * (p.damage / HEALTH_MAX);
    const careless = levelOf(game, p).careless ? 0.4 : 1; // easy bots shrug it off
    return (total ? draws * mine / total : 0) * wounds * careless;
}
// Extra route cost for entering a room, given that risk.
function dragonCost(game, p, rid, risk) {
    const d = game.dragonToken;
    if (!d) return 0;
    if (rid === d.room) return 3.5 + 6 * risk; // it bites when it finds you, on top of double damage
    if (rid === d.target) return 0.5 + 2 * risk; // it is heading there
    if (game.board.connectedRooms(rid).includes(d.room)) return 0.3 + 1.5 * risk;
    return 0;
}

// Where should this thief be heading?
export function chooseTarget(game, p) {
    if (p.status !== 'in') return null;
    const S = styleOf(p), lvl = levelOf(game, p);
    const capacity = 1 + p.items.backpack;
    const home = routeCosts(game, p, 'start', { reverse: true }).dist; // cost from room -> start
    const here = routeCosts(game, p, p.room);
    const someoneOut = game.players.some((x) => x !== p && x.status !== 'in');
    const hurt = lvl.careless ? p.damage * 0.15 : p.damage * 0.5; // easy bots underrate their wounds
    const haste = (S.haste || 1) * (lvl.tune?.haste || 1) * paceOf(game).haste; // >1 prefers near artifacts and a quick exit
    // a greedy thief keeps going when a rival escapes or the dragon is angry, until it is badly hurt
    const greed = S.greed && p.damage < 6;
    const turnCost = haste * (1 + game.rageLevel() * 0.5 + hurt + (someoneOut ? (greed ? 3 : 8) : 0)) / (p.bot?.risk ?? 1);
    const homeAt = lvl.careless ? 8 : S.homeAt;
    // wants a backpack, and can afford one: plan a trip to the nearest market before (or after) the first artifact
    const packTrip = S.backpack && !p.items.backpack && game.market.backpack > 0 && p.gold >= MARKET_PRICE && p.damage < homeAt - 2;
    const market = packTrip ? game.board.rooms.filter((r) => r.market && here.dist[r.id] !== undefined).sort((a, b) => here.dist[a.id] - here.dist[b.id])[0] : null;
    const full = p.artifacts.length >= capacity && !market;
    const goHome = full || (p.artifacts.length && (p.damage >= homeAt || (someoneOut && !greed) || game.rageLevel() >= (greed ? 8 : 5)));
    const P = paceOf(game), round = Math.floor(game.turnNumber / game.players.length);
    // patient thieves keep looting before heading out, while nobody has left and it is safe
    if (goHome && P.linger && round < P.linger && p.damage < 5 && game.rageLevel() < (P.calm ?? 5) && !someoneOut) {
        const worth = (r) => roomLoot(game, p, r.id) + (r.depths ? 2 : 0) - here.dist[r.id] * 0.5;
        const loot = game.board.rooms.filter((r) => r.id !== p.room && here.dist[r.id] !== undefined && here.dist[r.id] <= 8 && roomLoot(game, p, r.id) > 0)
            .sort((a, b) => worth(b) - worth(a))[0];
        if (loot) return { room: loot.id, why: 'looting' };
    }
    if (goHome) return { room: 'start', why: 'escape' };
    if (market) return { room: market.id, why: 'backpack' };

    // deck-builders loiter near the entrance first, picking up secrets on the surface
    if (!p.artifacts.length && round < (p.bot?.buildRounds || 0) && game.rageLevel() < 4) {
        const near = game.board.rooms.filter((r) => !r.depths && !r.start && here.dist[r.id] !== undefined && here.dist[r.id] <= 4 && roomLoot(game, p, r.id) > 0)
            .sort((a, b) => here.dist[a.id] - here.dist[b.id])[0];
        return near ? { room: near.id, why: 'building' } : null;
    }

    let best = null;
    // Darkness: only artifacts this thief has seen, and not since carried off (taken artifacts are on show).
    // Known simplifications: routes still use the true tunnel costs, even through unexplored rooms, and the
    // bot still knows where the dragon token is (Dragon Presence) when a person in its place would not.
    const vis = game.visibleRooms(p), held = new Set(game.players.flatMap((x) => x.artifacts));
    for (const r of game.board.rooms) {
        const value = game.knownRoomState(p, r.id, vis)?.artifact;
        if (!value || (vis && held.has(value)) || here.dist[r.id] === undefined || home[r.id] === undefined) continue;
        const turns = (here.dist[r.id] + home[r.id]) / 2.6;
        let score = value - turns * turnCost + jitter(game, p) * 3;
        if (lvl.rivals) {
            for (const o of game.players) {
                if (o === p || o.status !== 'in' || o.artifacts.length >= 1 + o.items.backpack) continue;
                const theirs = routeCosts(game, o, o.room).dist[r.id];
                if (theirs !== undefined && theirs + 1 < here.dist[r.id]) { score -= value * 0.4; break; }
            }
        }
        if (!best || score > best.score) best = { room: r.id, score, why: `artifact ${value}` };
    }
    const explore = vis && exploreTarget(game, p, vis, here.dist, home, turnCost);
    if (explore && (!best || explore.score > best.score)) return explore;
    if (best) return best;
    return p.artifacts.length ? { room: 'start', why: 'escape' } : null;
}

// Darkness: the artifacts nobody has found yet are somewhere in the unexplored Depths. Which values are
// still in the dungeon is public (removed ones are announced, taken ones are on show); where they are is not,
// though the bigger ones lie deeper. Head for a promising unexplored room: standing there lights up the room
// and its neighbours, so it is worth the chance that one of the hidden artifacts is among them, less the walk.
//   worth: how much a chance at an artifact counts against a sure thing; spread: how loosely value follows depth
//   late: how much less it explores as the game gets late (see lateness); held: the same once it carries an artifact
// (Tuned by simulation so dark games run about as long, and are only a little deadlier, than lit ones.)
export const EXPLORE = { worth: 1, spread: 0.35, late: 0.5, held: 0.6 };
function exploreTarget(game, p, vis, here, home, turnCost) {
    const known = new Set();
    for (const r of game.board.rooms) { const v = game.knownRoomState(p, r.id, vis)?.artifact; if (v) known.add(v); }
    const hidden = Object.values(game.rooms).map((rs) => rs.artifact).filter((v) => v && !known.has(v));
    const depths = game.board.rooms.filter((r) => r.depths);
    const dark = depths.filter((r) => !game.explored(p, r.id, vis));
    const unexplored = dark.filter((r) => here[r.id] !== undefined && home[r.id] !== undefined);
    if (!hidden.length || !unexplored.length) return null;
    const top = Math.min(...depths.map((r) => r.y)), span = Math.max(...depths.map((r) => r.y)) - top || 1;
    // how likely each hidden artifact is to lie in each unexplored room: 10s near the top of the Depths, 30s at the bottom
    const fit = (v, r) => Math.exp(-((((r.y - top) / span - Math.min(1, Math.max(0, (v - 10) / 20))) / EXPLORE.spread) ** 2));
    const odds = {};
    for (const v of hidden) {
        const total = dark.reduce((s, r) => s + fit(v, r), 0) || 1;
        for (const r of dark) (odds[r.id] ||= {})[v] = fit(v, r) / total;
    }
    const top1 = Math.max(...hidden);
    const worth = EXPLORE.worth * (1 - EXPLORE.late * lateness(game, p)) * (p.artifacts.length ? EXPLORE.held : 1);
    let best = null;
    for (const r of unexplored) {
        const lit = [r.id, ...game.board.connectedRooms(r.id).filter((id) => odds[id] && id !== r.id)];
        const expect = Math.min(top1, hidden.reduce((s, v) => s + v * Math.min(1, lit.reduce((q, id) => q + odds[id][v], 0)), 0));
        const score = expect * worth - ((here[r.id] + home[r.id]) / 2.6) * turnCost + jitter(game, p) * 3;
        if (!best || score > best.score) best = { room: r.id, score, why: 'explore' };
    }
    return best;
}

// A move is safe if it costs no health, or leaves the thief out of knock-out range.
// (Harmless moves must always be allowed, or a badly hurt thief freezes in place.)
const safeMove = (p, m) => !m.damage || p.damage + m.damage < HEALTH_MAX - 2;

// Pick the next room to walk into, or null.
function chooseStep(game, p, L, target) {
    const lvl = levelOf(game, p), explore = paceOf(game).explore;
    const ok = L.moves.filter((m) => m.ok && safeMove(p, m));
    if (!ok.length) return null;
    const toTarget = routeCosts(game, p, target.room, { reverse: true }).dist;
    const base = toTarget[p.room] ?? Infinity;
    if (!lvl.detour && !explore) {
        const { prev } = routeCosts(game, p, p.room);
        const step = firstStep(prev, p.room, target.room);
        return ok.find((m) => m.to === step)?.to ?? null;
    }
    // hard: take a slightly longer way if it passes secrets, idols or a market
    let best = null;
    for (const m of ok) {
        const after = toTarget[m.to];
        if (after === undefined) continue;
        const extra = m.cost + (m.cart ? cartCost(game, p, m.to) : 0) + (m.monsters ? m.damage * 1.5 : 0) + after - base; // 0 or less = on the shortest path
        if (extra > (explore ? 3.5 : 2.5)) continue;
        const score = roomLoot(game, p, m.to) * 0.6 - Math.max(0, extra) * 1.2 - after * 0.05;
        if (!best || score > best.score) best = { to: m.to, score };
    }
    return best?.to ?? null;
}

// ---------------- prompts ----------------
function scoreLabel(game, p, label) {
    const L = label.toLowerCase();
    const t = game.turn;
    if (L.includes('secret tome')) return 10;
    if (L.includes('dragon attack')) return -3;
    if (L.includes('-2 clank')) return 1.2 + game.clankArea[p.id] * 0.3;
    if (L.includes('heal')) return p.damage * 0.5;
    if (L.includes('swords')) {
        const fightable = game.dungeonRow.some((c) => c && def(c).kind === 'monster' && def(c).swords <= (t?.swords || 0) + 3);
        return fightable ? 2.5 : 0.8;
    }
    if (L.includes('trash')) return trashCandidates(p).length ? 1.6 : 0.2;
    if (L.includes('teleport')) return 1.2;
    if (L.includes('secret')) return 1.6;
    const gold = L.match(/\+(\d+) gold/);
    if (gold) return Number(gold[1]) * 0.6;
    return 0;
}

const trashCandidates = (p) => [...p.hand, ...p.playArea, ...p.discard].filter((c) => c.id === 'stumble' || c.id === 'burgle' || c.id === 'morgul_wound');

function resolvePrompt(game, p, pending) {
    const opts = pending.options;
    if (levelOf(game, p).careless && rand() < 0.3) return { type: 'resolve', value: opts[Math.floor(rand() * opts.length)].value };
    const title = (pending.title || '').toLowerCase();
    const ctx = context(game, p);
    const valueOf = (o) => (o.card ? cardValue(game, p, CARD_DEFS[o.card.id], ctx) : 0);
    let pick;
    if (pending.kind === 'light') { // Darkness: light up the room with the most unexplored Depths rooms around it
        const vis = game.visibleRooms(p);
        const gain = (o) => [...game.board.connectedRooms(o.room)].filter((id) => game.board.room(id)?.depths && !game.explored(p, id, vis)).length;
        return { type: 'resolve', value: [...opts].sort((a, b) => gain(b) - gain(a))[0].value };
    }
    if (pending.kind === 'blastFrom') { // Cave-ins anywhere: start next to whoever is furthest ahead (deepest)
      const lead = game.activePlayers().filter((o) => o !== p).sort((a, b) => (game.board.room(b.room)?.y ?? 0) - (game.board.room(a.room)?.y ?? 0))[0];
      const near = lead && opts.find((o) => o.room === lead.room || game.board.connectedRooms(lead.room).includes(o.room));
      return { type: 'resolve', value: (near || [...opts].sort((a, b) => (game.board.room(b.room)?.y ?? 0) - (game.board.room(a.room)?.y ?? 0))[0]).value };
    }
    if (pending.kind === 'blast') { // Cave-ins: bring down the tunnel to the deepest room, to slow whoever follows
        const depth = (rid) => game.board.room(rid)?.y ?? 0;
        return { type: 'resolve', value: [...opts].sort((a, b) => depth(b.room) - depth(a.room))[0].value };
    }
    if (title.includes('trash')) {
        const order = (o) => (o.value == null ? 0 : o.card?.id === 'morgul_wound' ? 4 : o.card?.id === 'stumble' ? 3 : o.card?.id === 'burgle' ? 2 : -1);
        pick = [...opts].sort((a, b) => order(b) - order(a))[0];
    } else if (title.includes('on top of your deck') || title.includes('bring into the dungeon row')) { // the best card, or none
        const best = [...opts].filter((o) => o.card).sort((a, b) => valueOf(b) - valueOf(a))[0];
        pick = best && valueOf(best) > 0 ? best : opts.find((o) => o.value == null) || opts[0];
    } else if (title.includes('discard') || title.includes('replace')) {
        pick = [...opts].sort((a, b) => valueOf(a) - valueOf(b))[0];
    } else if (opts.every((o) => !o.card)) {
        pick = [...opts].sort((a, b) => scoreLabel(game, p, b.label) - scoreLabel(game, p, a.label))[0];
    } else {
        pick = opts[0];
    }
    return { type: 'resolve', value: pick.value };
}

// ---------------- spending skill ----------------
function buyOptions(game, p, L, ctx) {
    return [
        ...L.acquirable.map((i) => ({ slot: i, d: def(game.dungeonRow[i]) })),
        ...L.reserveBuy.map((id) => ({ slot: id, d: CARD_DEFS[id] })),
    ].map((x) => ({ ...x, cost: game.cardCost(x.d), v: cardValue(game, p, x.d, ctx) + (x.d.id === 'secret_tome' ? 7 * ctx.pointW : 0) + jitter(game, p) }))
        .filter((x) => x.v > (levelOf(game, p).buyMin ?? 0.4));
}

// ---------------- the turn ----------------
export function nextAction(game, p) {
    if (game.phase !== 'playing') return null;
    if (p.role === 'dragon') return dragonAction(game, p);
    if (game.pending) return game.pending.pid === p.id ? resolvePrompt(game, p, game.pending) : null;
    if (game.currentPlayer() !== p || !game.turn) return null;
    const t = game.turn;
    if (t.deferred.length) return { type: 'resume', index: 0 };
    const L = game.legalFor(p);
    if (!L) return null;
    const ctx = context(game, p);
    const S = styleOf(p), lvl = levelOf(game, p);

    // 1. potions
    for (const s of p.secrets) {
        const d = SECRET_DEFS[s.id];
        if (d.use !== 'held') continue;
        const heal = d.effects[0].heal;
        if (heal && p.damage >= (lvl.potions ? heal + 2 : 7)) return { type: 'useSecret', uid: s.uid };
        if (!heal && lvl.potions && L.usefulSecrets.includes(s.uid)) return { type: 'useSecret', uid: s.uid };
    }

    // 2. play the whole hand
    if (p.hand.length) return { type: 'playAll' };

    let target = chooseTarget(game, p);
    // underwater since the start of the turn: surface first (nearest dry room), or take a damage at the end of the turn
    if (game.turn?.noAir && !game.turn.flags.waterBreathing && game.board.room(p.room)?.flooded) {
        const dist = routeCosts(game, p, p.room).dist;
        const dry = Object.keys(dist).filter((id) => { const r = game.board.room(id); return r && !r.flooded && !r.start; }).sort((a, b) => dist[a] - dist[b])[0];
        if (dry && game.board.room(target?.room)?.flooded !== false) target = { room: dry, why: 'air' };
        else if (dry && dist[target.room] > dist[dry] + 2) target = { room: dry, why: 'air' };
    }

    // 3. loot in this room
    if (L.canTakeArtifact && (target?.room === p.room || (!p.artifacts.length && (p.damage >= 5 || lvl.careless || ((S.grab || paceOf(game).grab) && game.rooms[p.room].artifact >= Math.min(S.grab || 99, paceOf(game).grab || 99)))))) return { type: 'takeArtifact' };
    if (L.canBuy.length) {
        const lockedArtifact = !p.items.masterKey && game.board.tunnels.some(([a, b, o = {}]) => o.locked && (game.knownRoomState(p, a)?.artifact || game.knownRoomState(p, b)?.artifact));
        if (L.canBuy.includes('backpack') && S.backpack && !p.items.backpack && p.damage < 7) return { type: 'buy', item: 'backpack' };
        if (L.canBuy.includes('masterKey') && lockedArtifact && !p.artifacts.length && p.damage < 5 && !(S.backpack && !p.items.backpack)) return { type: 'buy', item: 'masterKey' };
        if (L.canBuy.includes('crown')) return { type: 'buy', item: 'crown' };
        if (L.canBuy.includes('backpack') && p.artifacts.length && p.damage < 4 && !p.items.backpack && p.gold >= MARKET_PRICE + 3) return { type: 'buy', item: 'backpack' };
    }

    // 4. walk one step toward the target (swords go to tunnel monsters first)
    if (target && p.status === 'in' && target.room !== p.room) {
        const step = chooseStep(game, p, L, target);
        // grab-and-run only: do not walk into the dragon's room unless there are boots (or a teleport) left to get out again
        const d = game.dragonToken, mv = L.moves.find((m) => m.to === step);
        const trapped = d && step === d.room && mv && game.turn.boots - mv.cost < 1 && game.turn.teleports < 1 && dragonRisk(game, p) > 0.25;
        if (step && !trapped) return { type: 'move', to: step };
        if (L.teleports.length) {
            const distT = routeCosts(game, p, target.room, { reverse: true }).dist;
            const d = (rid) => distT[rid] ?? Infinity;
            const best = [...L.teleports].sort((a, b) => d(a) - d(b))[0];
            if (d(best) < d(p.room)) return { type: 'teleport', to: best };
        }
    }

    // 5. fight what is worth fighting
    const fights = L.fightable.map((i) => ({ i, v: cardValue(game, p, def(game.dungeonRow[i]), ctx) + jitter(game, p) })).sort((a, b) => b.v - a.v);
    if (fights.length && fights[0].v > 0.5 && rand() >= lvl.slip) return { type: 'fight', slot: fights[0].i };

    // 6. spend skill
    const buys = buyOptions(game, p, L, ctx);
    if (buys.length && rand() >= lvl.slip) {
        const pick = buys.sort((a, b) => b.v - a.v || (b.d.cost || 0) - (a.d.cost || 0))[0];
        if (pick) return { type: 'acquire', slot: pick.slot };
    }

    // 7. leftover swords: the goblin pays a gold
    if (L.canFightGoblin) return { type: 'fight', slot: 'goblin' };

    // 8. never end the turn in the dragon's room if there is a way out, nor (when loud) where it is heading
    const risk8 = dragonRisk(game, p);
    if (p.status === 'in' && (game.dragonToken?.room === p.room || (game.dragonToken?.target === p.room && risk8 > 0.4))) {
        const risk = risk8;
        const toT = target ? routeCosts(game, p, target.room, { reverse: true }).dist : {};
        const out = L.moves.filter((m) => m.ok && safeMove(p, m))
            .map((m) => ({ to: m.to, c: dragonCost(game, p, m.to, risk) + (toT[m.to] ?? 5) * 0.3 + m.damage * 2 }))
            .sort((a, b) => a.c - b.c)[0];
        if (out) return { type: 'move', to: out.to };
        const tp = L.teleports.filter((id) => id !== 'start' || p.artifacts.length).sort((a, b) => dragonCost(game, p, a, risk) - dragonCost(game, p, b, risk))[0];
        if (tp) return { type: 'teleport', to: tp };
    }

    return { type: 'endTurn' };
}

// ---------------- a bot playing the dragon (Dragon Presence: Playable dragon) ----------------
// It goes by what the dragon is told: the thief whose scent it has (it sees their tunnels), thieves it can
// see, then the loudest Clank! it heard; with nothing to go on it patrols towards the richest room it knows.
const DRAFT_ORDER = ['dd_charge', 'dd_wingbeat', 'dd_prowl_d', 'dd_tracker', 'dd_echo', 'dd_dread', 'dd_breath', 'dd_sweep', 'dd_roar', 'dd_smoulder', 'dd_fury', 'dd_quake'];
function dragonGoal(game, p) {
    const d = game.dragonToken, dist = game.dragonDistances(d.room);
    const q = d.scent && game.playerById(d.scent.pid);
    if (q?.status === 'in' && dist[q.room] != null) return q.room;
    const seen = game.activePlayers().filter((o) => dist[o.room] != null && game.dragonSeesThievesIn(o.room)).sort((a, b) => dist[a.room] - dist[b.room])[0];
    if (seen) return seen.room;
    const heard = Object.entries(d.heard || {}).filter(([rid]) => dist[rid] != null).sort((a, b) => (b[1] - dist[b[0]] * 0.3) - (a[1] - dist[a[0]] * 0.3))[0];
    if (heard) return heard[0];
    const rich = game.board.rooms.filter((r) => r.depths && dist[r.id] != null && game.knownRoomState(p, r.id)?.artifact)
        .sort((a, b) => game.knownRoomState(p, b.id).artifact - game.knownRoomState(p, a.id).artifact)[0];
    return rich?.id ?? null;
}
function dragonCardScore(game, p, e, goal) {
    const d = game.dragonToken, t = game.turn, dist = game.dragonDistances(d.room);
    const near = new Set([d.room, ...game.board.connectedRooms(d.room)]);
    const thieves = game.activePlayers();
    const far = goal ? (dist[goal] ?? 9) : 0;
    let v = 0;
    if (e.breath) v += 6 * thieves.filter((q) => q.room === d.room).length;
    if (e.sweep) v += 3 * thieves.filter((q) => near.has(q.room) && game.board.room(q.room)?.depths).length;
    if (e.moves) v += far > t.moves ? 2 + Math.min(e.moves, far - t.moves) : 0.5;
    if (e.fly) v += far >= 2 && far <= e.fly ? 7 : 0;
    if (e.sense) v += goal && !d.heard?.[goal] && !d.scent ? 2 : !goal ? 4 : 0.5;
    if (e.roar) v += !goal || (!d.scent && !Object.keys(d.heard || {}).length) ? 4 : 1;
    if (e.roarNear) v += 1.5;
    if (e.scent) v += d.scent ? (d.scent.rounds <= 1 ? 4 : 1) : 0;
    if (e.rage) v += 1.5;
    if (e.attack) v += 3;
    return v;
}
function dragonAction(game, p) {
    const pr = game.pending;
    if (pr) {
        if (pr.pid !== p.id) return null;
        if (pr.kind === 'dragonDraft') {
            const rank = (o) => (o.card ? DRAFT_ORDER.indexOf(o.card.id) : 99);
            const best = [...pr.options].filter((o) => o.card).sort((a, b) => rank(a) - rank(b))[0];
            return { type: 'resolve', value: best ? best.value : pr.options[0].value };
        }
        if (pr.kind === 'fire') { // blind: the rooms next to the exit are where every thief must pass
            const nearExit = pr.options.filter((o) => game.board.connectedRooms('start').includes(o.room));
            const pool = nearExit.length ? nearExit : pr.options;
            return { type: 'resolve', value: pool[Math.floor(rand() * pool.length)].value };
        }
        if (pr.kind === 'fly') {
            const goal = dragonGoal(game, p);
            const back = goal ? game.dragonDistances(goal) : {};
            const best = [...pr.options].sort((a, b) => (back[a.room] ?? 99) - (back[b.room] ?? 99))[0];
            return { type: 'resolve', value: best.value };
        }
        return { type: 'resolve', value: pr.options[0].value };
    }
    if (game.currentPlayer() !== p || !game.turn?.dragon) return null;
    const t = game.turn, d = game.dragonToken;
    if (game.dragonCanFury()) return { type: 'fury' }; // nobody left to hunt: rage at the keep
    const goal = dragonGoal(game, p);
    if (!t.played && p.hand.length) {
        const best = p.hand.map((c) => ({ c, v: dragonCardScore(game, p, def(c).dragonPlay || {}, goal) })).sort((a, b) => b.v - a.v)[0];
        if (best && best.v > 0) return { type: 'play', uid: best.c.uid };
    }
    if (t.moves > 0) {
        const near = game.board.connectedRooms(d.room).filter((id) => game.board.room(id)?.depths);
        if (goal && goal !== d.room) {
            const back = game.dragonDistances(goal);
            const step = near.filter((id) => back[id] != null).sort((a, b) => back[a] - back[b])[0];
            if (step) return { type: 'move', to: step };
        } else if (!goal && near.length) {
            return { type: 'move', to: near[Math.floor(rand() * near.length)] };
        }
    }
    return { type: 'endTurn' };
}
