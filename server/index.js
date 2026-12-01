import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game, GameError } from './game/engine.js';
import { randomCode } from './game/util.js';
import { nextAction, BOT_NAMES } from './game/ai.js';
import { listDecks, getDeck, saveDeck, deleteDeck } from './decks-store.js';
import { DeckError } from './game/cards/decks.js';
import { startTutorial } from './game/tutorial.js';
import { profileIdFor, publicProfile, recordGame } from './profiles-store.js';

const BOT_DELAY = Number(process.env.BOT_DELAY || 850); // ms between bot actions, so people can follow along
// once no person is connected the game closes (spectators are sent away); this short wait only lets a page reload rejoin
const CLOSE_GRACE = Number(process.env.CLOSE_GRACE ?? 3000);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');
// Changes every time the server starts: a page loaded from an older server reloads itself on reconnecting,
// so nobody plays with an out-of-date client (e.g. one that does not know a new rule).
const BUILD = Date.now().toString(36);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

const STATIC_DATA = JSON.stringify(Game.staticData());
const games = new Map(); // code -> { game, sockets: Map<playerId, Set<ws>> }

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new DeckError('Deck is too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch { reject(new DeckError('Body is not valid JSON')); } });
    req.on('error', reject);
  });
}

// Deck workshop API: GET /api/decks, GET/PUT/DELETE /api/decks/:id, POST /api/decks (create)
async function decksApi(req, res, url) {
  const id = decodeURIComponent(url.pathname.slice('/api/decks/'.length) || '') || null;
  try {
    if (req.method === 'GET' && !id) return json(res, 200, listDecks());
    if (req.method === 'GET') { const d = getDeck(id); return d ? json(res, 200, d) : json(res, 404, { error: 'No such deck' }); }
    if (req.method === 'POST' && !id) return json(res, 201, saveDeck(await readBody(req)));
    if (req.method === 'PUT' && id) return json(res, 200, saveDeck(await readBody(req), id));
    if (req.method === 'DELETE' && id) { deleteDeck(id); return json(res, 200, { ok: true }); }
    return json(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    if (e instanceof DeckError) return json(res, 400, { error: e.message });
    console.error(e);
    return json(res, 500, { error: 'Server error' });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/decks' || url.pathname.startsWith('/api/decks/')) return decksApi(req, res, url);
  if (url.pathname.startsWith('/api/profile/')) { // career stats for the player sheet
    const prof = req.method === 'GET' ? publicProfile(decodeURIComponent(url.pathname.slice('/api/profile/'.length))) : null;
    return prof ? json(res, 200, prof) : json(res, 404, { error: 'No such profile' });
  }
  if (url.pathname === '/api/profile' && req.method === 'POST') { // your own record, by your secret key (sent in the body, not the URL)
    readBody(req, 1024).then((body) => {
      const id = profileIdFor(body?.key);
      if (!id) return json(res, 400, { error: 'Bad profile key' });
      json(res, 200, publicProfile(id) || { id, games: 0 });
    }, () => json(res, 400, { error: 'Bad request' }));
    return;
  }
  if (url.pathname === '/api/static') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' });
    return res.end(STATIC_DATA);
  }
  if (url.pathname === '/api/games') {
    // open lobbies to join, and games under way to watch
    const list = [...games.values()].filter((g) => g.game.phase !== 'ended' && !g.tutorial && anyoneHere(g)).map((g) => ({ code: g.game.code, phase: g.game.phase, players: g.game.players.map((p) => p.name) }));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(list));
  }
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    // no-cache: the browser checks for a newer copy instead of reusing an old script after an update
    res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

function send(ws, msg) { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); }

const isSpectator = (id) => String(id).startsWith('spec_');
function broadcast(entry) {
  const { game, sockets } = entry;
  if (game.phase === 'ended' && !entry.tutorial) recordGame(game); // once per game: career stats
  let watched = null; // every spectator sees the same thing: build it once
  for (const [pid, set] of sockets) {
    const state = isSpectator(pid) ? (watched ||= game.stateFor(pid, { spectator: true })) : game.stateFor(pid);
    for (const ws of set) send(ws, { type: 'state', state });
  }
  scheduleBots(entry);
}

// ---------------- computer players ----------------
// One bot action (with a fallback if the bot's choice turns out illegal).
function botStep(entry, bot) {
  const { game } = entry;
  const key = `${game.turnNumber}:${bot.id}`;
  if (entry.botTurn !== key) { entry.botTurn = key; entry.botSteps = 0; }
  let action = nextAction(game, bot);
  if (action && ++entry.botSteps > 80 && !game.pending) action = bot.hand.length ? { type: 'playAll' } : { type: 'endTurn' }; // never loop forever
  if (!action) return false;
  try { game.act(bot.id, action); }
  catch (e) {
    console.warn(`bot ${bot.name} tried ${JSON.stringify(action)}: ${e.message}`);
    try { if (game.pending?.pid === bot.id) game.act(bot.id, { type: 'resolve', value: game.pending.options[0].value }); else if (bot.hand.length) game.act(bot.id, { type: 'playAll' }); else game.act(bot.id, { type: 'endTurn' }); }
    catch (e2) { console.error('bot recovery failed', e2); return false; }
  }
  return true;
}

const actor = (game) => game.playerById(game.pending ? game.pending.pid : game.currentPlayer()?.id);

// Once every person is out of the dungeon (escaped or knocked out), nobody is left to watch the bots
// play: the rest of the game runs at simulation speed and everyone gets the final result.
function onlyBotsLeft(game) {
  return game.players.some((p) => !p.bot) && game.players.every((p) => p.bot || (p.status !== 'in' && p.role !== 'dragon')); // a person playing the dragon still plays
}
function fastForward(entry) {
  const { game } = entry;
  game.log('Every thief left in the dungeon is a bot: playing out the rest at full speed…');
  let steps = 0;
  while (game.phase === 'playing' && steps++ < 50000) {
    const bot = actor(game);
    if (!bot?.bot || !botStep(entry, bot)) break;
  }
  entry.lastActivity = Date.now();
}

function scheduleBots(entry) {
  const { game } = entry;
  if (entry.botTimer || game.phase !== 'playing' || entry.sockets.size === 0 || entry.hold) return; // pause when nobody is watching (or a tutorial is explaining)
  const bot = actor(game);
  if (!bot?.bot) return;
  if (onlyBotsLeft(game) && !entry.tutorial) {
    // after a short pause, so the last thing that happened to the people can still be seen
    entry.botTimer = setTimeout(() => {
      entry.botTimer = null;
      if (games.get(game.code) !== entry || game.phase !== 'playing') return;
      fastForward(entry);
      broadcast(entry);
    }, BOT_DELAY);
    return;
  }
  entry.botTimer = setTimeout(() => {
    entry.botTimer = null;
    if (games.get(game.code) !== entry || game.phase !== 'playing') return;
    if (botStep(entry, bot)) entry.lastActivity = Date.now();
    broadcast(entry);
  }, (game.pending ? BOT_DELAY * 1.2 : BOT_DELAY) * (entry.tutorial ? 1.25 : 1));
}

function attach(ws, entry, player) {
  if (ws.gameCode) detach(ws); // a socket holds one seat at a time
  ws.gameCode = entry.game.code;
  ws.playerId = player.id;
  if (!entry.sockets.has(player.id)) entry.sockets.set(player.id, new Set());
  entry.sockets.get(player.id).add(ws);
  player.connected = true;
  clearTimeout(entry.closeTimer); entry.closeTimer = null; // back in time (a page reload)
  send(ws, { type: 'joined', code: entry.game.code, playerId: player.id, token: player.token });
  broadcast(entry);
}

// Spectators watch a game under way without a seat: no token, nothing to rejoin, no actions.
function attachSpectator(ws, entry) {
  if (ws.gameCode) detach(ws);
  const id = `spec_${Math.random().toString(36).slice(2, 10)}`;
  ws.gameCode = entry.game.code;
  ws.playerId = id;
  entry.sockets.set(id, new Set([ws]));
  send(ws, { type: 'joined', code: entry.game.code, playerId: id, spectator: true });
  broadcast(entry);
}

const anyoneHere = (entry) => entry.game.players.some((p) => !p.bot && p.connected);

// close the game and send any spectators back to the tavern
function closeGame(entry) {
  clearTimeout(entry.botTimer); clearTimeout(entry.closeTimer);
  if (games.get(entry.game.code) !== entry) return;
  games.delete(entry.game.code);
  for (const [, set] of entry.sockets) for (const sock of set) { send(sock, { type: 'closed', code: entry.game.code }); sock.gameCode = null; sock.playerId = null; }
  entry.sockets.clear();
}
function closeIfEmpty(entry) {
  if (anyoneHere(entry) || entry.closeTimer) return;
  if (CLOSE_GRACE <= 0) return closeGame(entry);
  entry.closeTimer = setTimeout(() => { entry.closeTimer = null; if (!anyoneHere(entry)) closeGame(entry); }, CLOSE_GRACE);
}

function detach(ws) {
  const entry = games.get(ws.gameCode);
  if (!entry) return;
  const set = entry.sockets.get(ws.playerId);
  if (isSpectator(ws.playerId)) { entry.sockets.delete(ws.playerId); return; }
  if (set) { set.delete(ws); if (set.size === 0) { entry.sockets.delete(ws.playerId); const p = entry.game.playerById(ws.playerId); if (p) p.connected = false; } }
  if (entry.game.phase === 'lobby' && !entry.sockets.has(ws.playerId)) entry.game.removePlayer(ws.playerId);
  if (entry.game.players.every((p) => p.bot)) { closeGame(entry); return; } // only bots left
  entry.lastActivity = Date.now();
  broadcast(entry);
  closeIfEmpty(entry); // every person has gone: nobody is left to play, so there is nothing to watch
}

wss.on('connection', (ws) => {
  send(ws, { type: 'build', id: BUILD });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try {
      switch (msg.type) {
        case 'create': {
          let code = randomCode();
          while (games.has(code)) code = randomCode();
          const game = new Game(code);
          const entry = { game, sockets: new Map(), kicked: new Set(), lastActivity: Date.now() };
          games.set(code, entry);
          const p = game.addPlayer(msg.name);
          p.profileId = profileIdFor(msg.profile);
          attach(ws, entry, p);
          break;
        }
        case 'join': {
          const code = String(msg.code || '').toUpperCase().trim();
          const entry = games.get(code);
          if (!entry) throw Object.assign(new GameError(`No game with code ${code}`), { gone: code });
          if (entry.tutorial && !entry.game.players.some((x) => x.token && x.token === msg.token)) throw new GameError('That is someone\'s tutorial game');
          if (msg.token && entry.kicked.has(msg.token)) throw Object.assign(new GameError('You were removed from this game by the host'), { gone: code });
          let p = msg.token ? entry.game.players.find((x) => x.token === msg.token) : null;
          // a game under way has no seat to take: watch it instead
          if (!p && (msg.spectate || entry.game.phase !== 'lobby')) { if (entry.tutorial) throw new GameError('That is someone\'s tutorial game'); if (!anyoneHere(entry)) throw new GameError('Everyone has left that game'); attachSpectator(ws, entry); break; }
          if (!p) p = entry.game.addPlayer(msg.name);
          p.profileId ||= profileIdFor(msg.profile);
          attach(ws, entry, p);
          break;
        }
        case 'tutorial': { // a private practice game against one easy bot, started at once
          let code = randomCode();
          while (games.has(code)) code = randomCode();
          const game = new Game(code);
          const entry = { game, sockets: new Map(), kicked: new Set(), lastActivity: Date.now(), tutorial: true };
          const p = game.addPlayer(msg.name);
          startTutorial(game, String(msg.lesson || 'basics'), BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]);
          games.set(code, entry);
          attach(ws, entry, p);
          break;
        }
        case 'tutorialHold': { // the tutorial is showing an explanation: bots wait until it is read
          const entry = games.get(ws.gameCode);
          if (!entry?.tutorial) break;
          entry.hold = !!msg.hold;
          if (!entry.hold) scheduleBots(entry);
          break;
        }
        case 'start': {
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          if (entry.game.players[0]?.id !== ws.playerId) throw new GameError('Only the host can start');
          const { game } = entry;
          // use the deck as saved now, in case it was edited after it was picked
          const deck = getDeck(game.options.deck);
          if (!deck) game.log(`The "${game.options.deckName}" deck is gone; using the base game's cards.`);
          game.setDeck(deck);
          const addons = game.options.addons.map((id, i) => {
            const a = getDeck(id);
            if (a?.type === 'addon') return a;
            game.log(`The "${game.options.addonNames[i]}" add-on is gone; playing without it.`);
            return null;
          });
          try { game.setAddons(addons); } catch (e) { game.setAddons([]); game.log(`${e.message}: playing without add-ons.`); }
          game.start();
          broadcast(entry);
          break;
        }
        case 'option': {
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          if (entry.game.players[0]?.id !== ws.playerId) throw new GameError('Only the host can change options');
          if (msg.key === 'deck') {
            const deck = getDeck(String(msg.value || ''));
            if (!deck) throw new GameError('No such deck');
            if (deck.type === 'addon') throw new GameError('That is an add-on: tick it under Add-ons');
            entry.game.chooseDeck(deck);
          } else if (msg.key === 'addons') {
            const ids = Array.isArray(msg.value) ? [...new Set(msg.value.map(String))].slice(0, 20) : [];
            entry.game.chooseAddons(ids.map((id) => {
              const a = getDeck(id);
              if (a?.type !== 'addon') throw new GameError('No such add-on');
              return a;
            }));
          } else entry.game.setOption(msg.key, msg.value);
          broadcast(entry);
          break;
        }
        case 'addBot': {
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          const { game } = entry;
          if (game.players[0]?.id !== ws.playerId) throw new GameError('Only the host can add computer players');
          const taken = new Set(game.players.map((p) => p.name));
          const name = BOT_NAMES.filter((n) => !taken.has(n))[Math.floor(Math.random() * BOT_NAMES.filter((n) => !taken.has(n)).length)] || 'Bot';
          game.addPlayer(name, { bot: true });
          broadcast(entry);
          break;
        }
        case 'kick': {
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          const { game } = entry;
          if (game.phase !== 'lobby') throw new GameError('Players can only be kicked before the game starts');
          if (game.players[0]?.id !== ws.playerId) throw new GameError('Only the host can kick');
          const target = game.playerById(msg.playerId);
          if (!target) throw new GameError('No such player');
          if (target.id === ws.playerId) throw new GameError('You cannot kick yourself');
          entry.kicked.add(target.token);
          for (const sock of entry.sockets.get(target.id) || []) { send(sock, { type: 'kicked', code: game.code }); sock.gameCode = null; sock.playerId = null; }
          entry.sockets.delete(target.id);
          game.removePlayer(target.id, 'was kicked by the host');
          broadcast(entry);
          break;
        }
        case 'action': {
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          if (isSpectator(ws.playerId)) throw new GameError('You are watching this game');
          entry.lastActivity = Date.now();
          entry.game.act(ws.playerId, msg.action || {});
          broadcast(entry);
          break;
        }
        case 'endVote': { // the host calls (or withdraws) a vote to end the game; people vote yes or no
          const entry = games.get(ws.gameCode);
          if (!entry) throw new GameError('Not in a game');
          if (isSpectator(ws.playerId)) throw new GameError('You are watching this game');
          const { game } = entry;
          if (msg.vote === 'call') game.callEndVote(ws.playerId);
          else if (msg.vote === 'cancel') game.cancelEndVote(ws.playerId);
          else game.castEndVote(ws.playerId, msg.vote === 'yes');
          entry.lastActivity = Date.now();
          broadcast(entry);
          break;
        }
                case 'leave': {
          const entry = games.get(ws.gameCode);
          detach(ws); ws.gameCode = null;
          if (entry?.tutorial) closeGame(entry); // nobody else can join it
          break;
        }
        default: break;
      }
    } catch (e) {
      if (e instanceof GameError) send(ws, { type: 'error', message: e.message, ...(e.gone && { gone: e.gone }) });
      else { console.error(e); send(ws, { type: 'error', message: 'Server error: ' + e.message }); }
    }
  });
  ws.on('close', () => detach(ws));
});

// purge idle games
setInterval(() => {
  const cutoff = Date.now() - 6 * 3600 * 1000;
  for (const [code, e] of games) if (e.lastActivity < cutoff && e.sockets.size === 0) games.delete(code);
}, 600000).unref();

server.listen(PORT, HOST, () => {
  const ifaces = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Clank! server listening on http://localhost:${PORT}`);
  for (const ip of ifaces) console.log(`  LAN: http://${ip}:${PORT}`);
  console.log('  For play over the internet, forward TCP port', PORT, 'on your router to this machine.');
});
