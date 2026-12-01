/* Clank! browser client */
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let STATIC = null;       // cards, secrets, board
let ws = null;
let state = null;
let me = null;           // my player id
let teleportMode = false;
let serverBuild = null; // the server start this page was loaded under (see 'build' messages)
const COLOR = { red: '#e74c3c', blue: '#3498db', green: '#2ecc71', yellow: '#f1c40f', purple: '#9b59b6', pink: '#ff79c6', orange: '#e67e22' };
// Background art per room type (public/assets/tiles) and per card kind (public/assets/cards)
// A flooded room keeps its own art with water over it, except plain rooms, which get the flooded hall.
function tileFor(r) {
  if (r.start) return 'start';
  if (r.flooded && !r.market && !r.fountain && !r.monkeyShrine && !r.artifact) return 'flooded';
  if (r.crystal) return 'crystal';
  if (r.market) return 'market';
  if (r.fountain) return 'fountain';
  if (r.monkeyShrine) return 'monkey';
  if (r.artifact >= 30) return 'nest';
  if (r.artifact) return 'artifact';
  return r.depths ? 'depths' : 'room';
}
// Each room type has a few paintings; artifact rooms have one per artifact (Armory, Golem Workshop, ...).
// Rooms of one type are dealt different paintings, shuffled per game so maps don't repeat.
const TILE_VARIANTS = { room: 8, depths: 8, crystal: 5, market: 5, fountain: 4, monkey: 3, nest: 2, start: 2, flooded: 4 };
const ARTIFACT_TILES = new Set([5, 7, 10, 15, 20, 25]);
const hashStr = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
function tileArt(rooms, seed) {
  // each room's place in a per-game shuffle of all rooms, so a room keeps its painting when it is revealed or flooded
  const rank = new Map([...rooms].sort((a, b) => hashStr(seed + a.id) - hashStr(seed + b.id)).map((r, i) => [r.id, i]));
  const art = new Map();
  for (const r of rooms) {
    const t = tileFor(r);
    if (t === 'artifact') art.set(r.id, /antechamber/i.test(r.name) ? 'artifact-ante' : `artifact-${ARTIFACT_TILES.has(r.artifact) ? r.artifact : 10}`);
    else art.set(r.id, `${t}-${((rank.get(r.id) + hashStr(seed + t)) % TILE_VARIANTS[t]) + 1}`);
  }
  return art;
}
const artFor = (def) => def.reserve ? 'reserve' : (def.tags || []).includes('gem') ? 'gem' : def.kind;

// ---------- connection ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => {
    window.Sound?.setOnline(true);
    const params = new URLSearchParams(location.search);
    const code = (params.get('g') || '').toUpperCase();
    if (code) {
      $('code').value = code;
      const session = JSON.parse(sessionStorage.getItem('clank:' + code) || 'null');
      const seats = savedSeats(code);
      if (session?.spectate) send({ type: 'join', code, spectate: true });
      else if (session) send({ type: 'join', code, name: session.name, token: session.token });
      else if (seats.length) {
        $('rejoin').innerHTML = seats.map((s, i) => `<button class="primary" data-seat="${i}">Rejoin game ${code} as ${esc(s.name)}</button>`).join('');
        $('rejoin').classList.remove('hidden');
        $('rejoin').querySelectorAll('button').forEach((b) => { b.onclick = () => { const s = seats[Number(b.dataset.seat)]; send({ type: 'join', code, name: s.name, token: s.token }); }; });
      }
    }
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'build') { // the server was restarted (maybe updated) since this page loaded: load the new client
      if (serverBuild && serverBuild !== msg.id) location.reload();
      serverBuild = msg.id;
      return;
    }
    if (msg.type === 'joined') {
      me = msg.playerId;
      if (msg.spectator) { // watching: nothing to rejoin later, but a reload keeps watching
        sessionStorage.setItem('clank:' + msg.code, JSON.stringify({ spectate: true }));
        history.replaceState(null, '', `?g=${msg.code}${location.hash}`);
        return;
      }
      const rec = { token: msg.token, name: $('name').value || 'Thief', at: Date.now() };
      sessionStorage.setItem('clank:' + msg.code, JSON.stringify(rec));
      const seats = savedSeats(msg.code).filter((s) => s.token !== rec.token);
      localStorage.setItem('clank:' + msg.code, JSON.stringify([...seats, rec]));
      history.replaceState(null, '', `?g=${msg.code}${location.hash}`);
    } else if (msg.type === 'state') {
      if (msg.state.phase === 'ended' && state?.phase !== 'ended') forgetProfiles(); // the game was just recorded
      state = msg.state;
      me = state.me;
      if (state.customCards) Object.assign(STATIC.cards, state.customCards); // cards from a custom deck
      dragonWalk();
      window.Sound?.onState(state);
      const wait = holdUntil - Date.now();
      clearTimeout(holdTimer);
      if (wait > 0) holdTimer = setTimeout(render, wait); else render();
    } else if (msg.type === 'kicked') {
      sessionStorage.removeItem('clank:' + msg.code);
      localStorage.removeItem('clank:' + msg.code);
      state = null; me = null;
      $('waiting').classList.add('hidden'); $('game').classList.add('hidden'); $('lobby').classList.remove('hidden');
      history.replaceState(null, '', location.pathname);
      $('lobbyError').textContent = 'The host removed you from the heist.';
      toast('You were removed from the game');
    } else if (msg.type === 'closed') { // every player left: the game is gone
      sessionStorage.removeItem('clank:' + msg.code);
      localStorage.removeItem('clank:' + msg.code);
      if (state?.code !== msg.code) return;
      leaveGame();
      $('lobbyError').textContent = 'Every player left, so the game was closed.';
      toast('The game was closed: every player left');
    } else if (msg.type === 'error') {
      if (msg.gone) forgetGame(msg.gone); // a saved seat in a game that no longer has us: stop offering to rejoin it
      toast(msg.message);
      if (leaving.size) { leaving.clear(); if (state) render(); }
      $('lobbyError').textContent = msg.message;
    }
  };
  ws.onclose = () => { window.Sound?.setOnline(false); toast('Disconnected — reconnecting…'); setTimeout(connect, 1500); };
}
function savedSeats(code) {
  const v = JSON.parse(localStorage.getItem('clank:' + code) || '[]');
  return Array.isArray(v) ? v : [v];
}
function forgetGame(code) {
  sessionStorage.removeItem('clank:' + code);
  localStorage.removeItem('clank:' + code);
  if ((new URLSearchParams(location.search).get('g') || '').toUpperCase() === code) $('rejoin').classList.add('hidden');
}
// Saved seats outlive their games (finished, purged while idle, or lost when the server restarted),
// so forget any not rejoined for a day. Game codes are 4 characters; other clank: keys are settings.
const SEAT_TTL = 24 * 3600 * 1000;
function pruneSeats() {
  for (const key of Object.keys(localStorage)) {
    if (!/^clank:[A-Z0-9]{4}$/.test(key)) continue;
    let seats;
    try { seats = JSON.parse(localStorage.getItem(key)); } catch { seats = null; }
    const fresh = (Array.isArray(seats) ? seats : [seats]).filter((s) => s?.token && Date.now() - (s.at || 0) < SEAT_TTL);
    if (fresh.length) localStorage.setItem(key, JSON.stringify(fresh)); else localStorage.removeItem(key);
  }
}
pruneSeats();
function send(m) {
  if (m.type === 'create' || m.type === 'join') m = { ...m, profile: profileKey() }; // career stats (profile.js)
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
}
function act(action) { send({ type: 'action', action }); }
// while an animation is running, incoming updates wait until it finishes
let holdUntil = 0, holdTimer = null;
const holdFor = (ms) => { holdUntil = Math.max(holdUntil, Date.now() + ms); };

// In-page yes/no dialog (the browser's confirm() is blocked in some embedded browsers). Resolves true or false.
let confirmDone = null;
function askConfirm(message, { ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  if (confirmDone) confirmDone(false);
  $('confirmText').textContent = message;
  $('confirmYes').textContent = ok; $('confirmNo').textContent = cancel;
  $('confirmYes').classList.toggle('danger', danger); $('confirmYes').classList.toggle('primary', !danger);
  $('confirm').classList.remove('hidden');
  $('confirmYes').focus();
  return new Promise((resolve) => { confirmDone = (v) => { confirmDone = null; $('confirm').classList.add('hidden'); resolve(v); }; });
}
$('confirmYes').onclick = () => confirmDone?.(true);
$('confirmNo').onclick = () => confirmDone?.(false);
$('confirm').addEventListener('click', (e) => { if (e.target === $('confirm')) confirmDone?.(false); });
document.addEventListener('keydown', (e) => { if (confirmDone && e.key === 'Escape') { e.stopImmediatePropagation(); confirmDone(false); } }, true);

let toastTimer;
function toast(t, kind = '') { const el = $('toast'); el.textContent = t; el.className = kind; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 3000); }

// ---------- mobile tabs ----------
document.body.dataset.tab = 'map';
document.querySelectorAll('#tabbar button').forEach((b) => { b.onclick = () => { document.body.dataset.tab = b.dataset.tab; document.querySelectorAll('#tabbar button').forEach((x) => x.classList.toggle('on', x === b)); }; });
function showTab(t) { const b = document.querySelector(`#tabbar [data-tab="${t}"]`); if (b && window.innerWidth <= 900) b.click(); }

// ---------- lobby ----------
$('createBtn').onclick = () => send({ type: 'create', name: $('name').value || 'Thief' });
// joining: typing (or pasting) a full 4-letter code joins at once; Enter tries again
const joinCode = () => { const code = $('code').value.trim().toUpperCase(); if (code.length === 4) send({ type: 'join', code, name: $('name').value || 'Thief' }); };
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); joinCode(); });
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(); });
$('startBtn').onclick = () => send({ type: 'start' });
$('waitLeave').onclick = async () => {
  const host = state?.players?.[0]?.id === me, others = (state?.players || []).filter((p) => !p.bot && p.id !== me).length;
  if (host && others && !await askConfirm('Leave this heist? The next player in the list becomes the host.', { ok: 'Leave' })) return;
  leaveGame();
};
$('shareLink').onclick = async () => {
  const text = $('shareLink').textContent;
  try { await navigator.clipboard.writeText(text); }
  catch { // plain-http LAN addresses have no clipboard API: fall back to a hidden textarea
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  $('shareLink').classList.add('copied'); setTimeout(() => $('shareLink').classList.remove('copied'), 1200);
  toast('Link copied to clipboard');
};

// ---------- leaving / dialogs ----------
function leaveGame() {
  const code = state?.code;
  window.tutorialEnd?.();
  send({ type: 'leave' });
  if (code) { sessionStorage.removeItem('clank:' + code); localStorage.removeItem('clank:' + code); }
  state = null; me = null; resultsDismissed = false; viewOwn = false;
  ['waiting', 'game', 'prompt', 'results', 'viewer'].forEach((id) => $(id).classList.add('hidden'));
  $('lobby').classList.remove('hidden');
  $('code').value = ''; $('rejoin').classList.add('hidden'); $('lobbyError').textContent = '';
  history.replaceState(null, '', location.pathname);
  document.title = 'Clank!';
  refreshOpenGames();
}
let resultsDismissed = false;
function closeModal(id) {
  if (id === 'profileModal') $('profileModal').classList.add('hidden');
  else if (id === 'viewer') $('viewer').classList.add('hidden');
  else if (id === 'pileView') { $('pileView').classList.add('hidden'); pileOpen = null; }
  else if (id === 'prompt') { if (isMyTurn() && state.pending) act({ type: 'defer' }); }
  else if (id === 'results') { resultsDismissed = true; $('results').classList.add('hidden'); }
}
for (const id of ['profileModal', 'viewer', 'pileView', 'prompt', 'results']) $(id).addEventListener('click', (e) => { if (e.target === $(id)) closeModal(id); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of ['profileModal', 'pileView', 'viewer', 'results', 'prompt']) if (!$(id).classList.contains('hidden')) return closeModal(id);
});
$('leaveBtn').onclick = leaveGame;
$('recordBtn').onclick = () => showProfile('mine');
$('resultsClose').onclick = () => closeModal('results');
$('name').value = localStorage.getItem('clank:name') || '';
$('name').onchange = () => localStorage.setItem('clank:name', $('name').value);

// decks and add-ons the host can pick in the waiting room
// Map modifiers: the host switches them on in the lobby (a deck or add-on can switch them on by default)
const MODIFIERS = [
  ['caveIns', 'Cave-ins', 'Dragon attacks collapse Depths tunnels. The way out never fully closes.'],
  ['flooding', 'Flooded rooms', 'Part of the Depths floods: swimming costs +1 Boot; end your turn dry or take 1 damage.'],
  ['mineCarts', 'Mine carts', 'Cart tracks link distant rooms: 1 Boot a ride, 2 Clank!.'],
  ['darkness', 'Darkness', 'You only see your room and its neighbours, and remember what you saw.'],
  ['largeParty', '4-6 players', 'Up to six seats, a wider dungeon with three more artifacts, more secrets, a bigger market, a longer rage track and more Boots in the dungeon deck.'],
]
const EXTRA_SECRETS = 'Shuffles more tokens in with the rulebook\'s: Jeweled Idols, an Elixir of Might, a Scroll of Recall and a Hoard Pile (Major); Scrolls of Blinking, Muffling Draughts, Silver Rings and Lucky Charms (Minor).';
// Modifiers and Dragon Presence bring secrets of their own: say which are in this game's pool
function secretPoolNote(o) {
  const m = o.modifiers || {};
  const on = [['flooding', 'Flooded rooms'], ['caveIns', 'Cave-ins'], ['mineCarts', 'Mine carts'], ['darkness', 'Darkness']].filter(([k]) => m[k]).map(([, l]) => l);
  if (o.dragonPresence) on.push('Dragon Presence');
  return on.length ? `Plus ${on.join(', ')} secrets.` : 'Modifiers add their own secrets.';
}
let deckList = null;
// the lobby's add-on dropdown stays open across re-renders until you click elsewhere or press Escape
let addonMenuOpen = false;
function setAddonMenu(open) {
  addonMenuOpen = open;
  $('addonDD')?.classList.toggle('open', open);
  $('addonBtn')?.setAttribute('aria-expanded', open);
}
document.addEventListener('mousedown', (e) => { if (addonMenuOpen && !e.target.closest('#addonDD')) setAddonMenu(false); });
document.addEventListener('keydown', (e) => { if (addonMenuOpen && e.key === 'Escape') { setAddonMenu(false); $('addonBtn')?.focus(); } });
async function loadDeckList() {
  try { deckList = await (await fetch('/api/decks')).json(); if (state?.phase === 'lobby') render(); } catch { /* keep the current one */ }
}

async function refreshOpenGames() {
  try {
    const list = await (await fetch('/api/games')).json();
    const open = list.filter((g) => g.phase === 'lobby'), live = list.filter((g) => g.phase === 'playing');
    const btn = (g, watch) => `<button data-code="${g.code}" ${watch ? 'data-watch="1"' : ''}>${watch ? '👁 ' : ''}${g.code} — ${esc(g.players.join(', '))}</button>`;
    $('openGames').innerHTML = (open.length ? '<div class="muted">Open games:</div>' + open.map((g) => btn(g, false)).join('') : '')
      + (live.length ? '<div class="muted">Games under way (watch):</div>' + live.map((g) => btn(g, true)).join('') : '');
    $('openGames').querySelectorAll('button').forEach((b) => { b.onclick = () => send({ type: 'join', code: b.dataset.code, name: $('name').value || 'Thief', ...(b.dataset.watch ? { spectate: true } : {}) }); });
  } catch { /* ignore */ }
}
setInterval(() => { if (!state) refreshOpenGames(); }, 4000);

// ---------- helpers ----------
// Resource icons (inline SVG, so they sit centred whatever the platform's emoji font)
const RES_ICON = {
  skill: '<svg viewBox="0 0 24 24"><path d="M12 6.4C9.8 4.8 6.4 4.4 2.8 5v13.2c3.6-.6 7 0 9.2 1.6 2.2-1.6 5.6-2.2 9.2-1.6V5c-3.6-.6-7-.2-9.2 1.4z" fill="#3f86d8" stroke="#0d0a10" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 7.2c-1.9-1.2-4.6-1.5-7.4-1.1v10.6c2.8-.3 5.5.1 7.4 1.3 1.9-1.2 4.6-1.6 7.4-1.3V6.1c-2.8-.4-5.5-.1-7.4 1.1z" fill="#f3e8cf" stroke="#0d0a10" stroke-width=".8" stroke-linejoin="round"/><path d="M12 7.2V18" stroke="#0d0a10" stroke-width=".9"/><path d="M6.4 9.2c1.4-.1 2.8.1 4 .6M6.4 11.6c1.4-.1 2.8.1 4 .6M13.6 9.8c1.2-.5 2.6-.7 4-.6M13.6 12.2c1.2-.5 2.6-.7 4-.6" stroke="#6d8fb8" stroke-width=".9" stroke-linecap="round" fill="none"/></svg>',
  swords: '<svg viewBox="0 0 24 24"><g id="resSword"><path d="M3 3l3.2 1 10 10-2.2 2.2-10-10z" fill="#e9eef5" stroke="#0d0a10" stroke-width=".8" stroke-linejoin="round"/><path d="M11.6 17.8l6.2-6.2" stroke="#e3a83a" stroke-width="2.2" stroke-linecap="round"/><path d="M16 16l3.6 3.6" stroke="#9a6236" stroke-width="2.4" stroke-linecap="round"/></g><use href="#resSword" transform="translate(24 0) scale(-1 1)"/></svg>',
  boots: '<svg viewBox="0 0 24 24"><path d="M7.2 6c-.2 3 .2 6-.2 9.5-.2 1.5-1.6 2.3-1.6 3.7v1.2h14.4c1.2 0 1.8-.8 1.3-1.7-.8-1.4-2.8-2.2-5.3-2.8-1.2-.3-1.8-1.1-1.8-2.3l.2-7.6z" fill="#a8642e" stroke="#0d0a10" stroke-width="1.1" stroke-linejoin="round"/><path d="M6.2 6.6 6 3.6c2.8-1 5.8-1 8.8-.2l-.2 3.2c-2.8-.7-5.6-.7-8.4 0z" fill="#6e3d1c" stroke="#0d0a10" stroke-width="1.1" stroke-linejoin="round"/><path d="M5 20.4h15.9c.3 1-.4 1.6-1.2 1.6h-8.1l-.6-.8H9.2l-.3 1.1H5.2z" fill="#3a2412" stroke="#0d0a10" stroke-width=".9" stroke-linejoin="round"/><path d="M11.9 8.4l2.3.6M11.9 10.6l2.3.6M11.9 12.8l2.3.6" stroke="#f0c48c" stroke-width="1.1" stroke-linecap="round"/><path d="M8.6 7.4c-.1 2.4.1 4.8-.2 7.2M16.4 17.4c1.5.4 2.8 1 3.4 1.8" stroke="#e0a167" stroke-width="1" stroke-linecap="round" fill="none" opacity=".7"/></svg>',
  gold: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#e9b53c" stroke="#0d0a10" stroke-width="1.2"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#a8721c" stroke-width="1.3"/><path d="M8.6 8.4a5 5 0 0 1 4.4-1.8" stroke="#fff3c4" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>',
  teleport: '<svg viewBox="0 0 24 24"><path d="M12 12.2a1.5 1.5 0 1 1 1.6-1.9 3.3 3.3 0 1 1-4.7 3.8 5.2 5.2 0 1 1 9.4-4.6A7.2 7.2 0 1 1 5.2 15" fill="none" stroke="#5fd6e6" stroke-width="2" stroke-linecap="round"/><circle cx="19.4" cy="4.6" r="1.3" fill="#c9f6fb"/><circle cx="4.4" cy="6" r=".9" fill="#c9f6fb"/></svg>',
  health: '<svg viewBox="0 0 24 24"><path d="M12 21s-8.5-5.2-8.5-11A4.8 4.8 0 0 1 12 6.6 4.8 4.8 0 0 1 20.5 10c0 5.8-8.5 11-8.5 11z" fill="#d8443a" stroke="#0d0a10" stroke-width="1.2" stroke-linejoin="round"/><path d="M6.6 9.2a2.4 2.4 0 0 1 2.2-1.9" stroke="#ffb3a8" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>',
  clank: '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="#c85a2e" stroke="#0d0a10" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 7.5 12 12l8-4.5M12 12v9" fill="none" stroke="#f3a07a" stroke-width="1"/></svg>',
  crystal: '<svg viewBox="0 0 24 24"><path d="M8 3h8l4 6-8 12L4 9z" fill="#49b3d8" stroke="#0d0a10" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 9h16M8 3l4 18 4-18" fill="none" stroke="#c9eefc" stroke-width=".9"/></svg>',
};
// Resource pills: their tooltip, floated above the pill (the panel around them clips overflow)
{
  const tip = document.createElement('div');
  tip.id = 'resTip'; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  let timer = null;
  const show = (pill) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      tip.innerHTML = pill.querySelector('.res-tip')?.innerHTML || '';
      const r = pill.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      const x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
      tip.style.left = `${x}px`; tip.style.top = `${Math.max(8, r.top - h - 10)}px`;
      tip.style.setProperty('--arrow', `${Math.max(10, Math.min(w - 22, r.left + r.width / 2 - x - 6))}px`);
      tip.classList.add('on');
    }, 150);
  };
  const hide = () => { clearTimeout(timer); tip.classList.remove('on'); };
  const res = document.getElementById('resources');
  res.addEventListener('mouseover', (e) => { const p = e.target.closest('.res'); if (p) show(p); });
  res.addEventListener('mouseleave', hide);
  res.addEventListener('focusin', (e) => { const p = e.target.closest('.res'); if (p) show(p); });
  res.addEventListener('focusout', hide);
}
// Footprints tunnels (+1 Boot): two bootprints
const FOOT_ICON_INNER = '<g fill="#f2c48e" stroke="#0d0a10" stroke-width="1.2" stroke-linejoin="round"><g transform="translate(6.6 14.6) rotate(-18)"><path d="M0-7C3-7 4-4 3.8-1 3.6 1.5 2.4 2.6 2.2 4h-4.6C-2.6 2.4-3.6 1-3.6-1.2-3.6-4.4-2.6-7 0-7z"/><path d="M-2.5 5.2h4.8v2.2a2.4 2.1 0 0 1-4.8 0z"/></g><g transform="translate(17.4 8.4) rotate(18) scale(-1 1)"><path d="M0-7C3-7 4-4 3.8-1 3.6 1.5 2.4 2.6 2.2 4h-4.6C-2.6 2.4-3.6 1-3.6-1.2-3.6-4.4-2.6-7 0-7z"/><path d="M-2.5 5.2h4.8v2.2a2.4 2.1 0 0 1-4.8 0z"/></g></g>';
const FOOT_ICON = `<svg class="ic-inline" viewBox="0 0 24 24" aria-label="footprints (+1 Boot)">${FOOT_ICON_INNER}</svg>`;
const cdef = (c) => STATIC.cards[typeof c === 'string' ? c : c.id];
const sdef = (id) => STATIC.secrets[id];
// One icon per secret token, used everywhere a secret is shown (player strip, Loot, the loot table)
const SECRET_ICONS = {
  chalice: '🏆', jeweled_idol: '💎', sunken_crown: '👑', dragon_scale: '🐉', dragon_egg: '🥚', silver_ring: '💍',
  treasure: '💰', greater_treasure: '💰', hoard_pile: '💰', pearl: '🦪', gold_vein: '🪙',
  skill_boost: '✨', greater_skill_boost: '✨', flash_of_brilliance: '💡', lucky_charm: '🍀', magic_spring: '⛲',
  scroll_of_recall: '📜', scroll_of_blinking: '📜', old_track_map: '🗺️', cartographers_map: '🗺️',
  blasting_powder: '🧨', miners_pick: '⛏️', cart_oil: '🛢️', glowstone: '🔦', air_bladder: '🎈', scrying_shard: '🔮',
};
const secretIcon = (id) => SECRET_ICONS[id] || '🧪'; // potions, draughts, salves and the like
const room = (id) => (state?.board?.rooms || []).find((r) => r.id === id) || { id, name: id };
const myPlayer = () => state.players.find((p) => p.id === me);
const isMyTurn = () => state.currentPlayer === me && !!state.turn;
// Dragon Presence: Playable dragon. Am I the dragon? Is this a game with one?
const isDragonP = (p) => p?.role === 'dragon';
const iAmDragon = () => isDragonP(myPlayer());
const playableOn = (o) => !!(o?.dragonPresence && o.dragonAwareness === 'playable');
const seatsFor = (o) => (o?.modifiers?.largeParty ? 6 : 4) + (playableOn(o) ? 1 : 0);
function hearts(dmg) { return '♥'.repeat(10 - dmg) + '<span style="opacity:.3">♥</span>'.repeat(dmg); }

// Card text with its keywords coloured: "+2 Skill", "Draw a card", "+1 Clank!" and so on.
const KEYWORDS = [
  ['skill', 'Skill'], ['swords', 'Swords?'], ['boots', 'Boots?'], ['gold', 'Gold'], ['clank', 'Clank!?'],
  ['draw', String.raw`[Dd]raws?(?:\s+(?:a|one|two|three|\d+)\s+cards?)?`], ['heal', String.raw`[Hh]eal(?:\s+\d+)?`], ['teleport', 'Teleport'], ['trash', 'Trash'],
  ['danger', 'Dragon Attack|Danger'], ['points', 'points?|pts'],
];
const KW_RE = new RegExp(String.raw`([+−-]?\d+\s+)?\b(${KEYWORDS.map(([, re]) => `(${re})`).join('|')})(?!\w)`, 'g');
// Card names mentioned in card text ("Andúril", "a Morgul Wound"): matched longest first, so they can be hovered to read that card
// Rules words that are explained on hover, like card names
const GLOSSARY = {
  undying: ['Undying', 'When you defeat this monster, it is shuffled back into the dungeon deck at a random place instead of being discarded.'],
};
const GLOSS_RE = new RegExp(`\\b(?:${Object.values(GLOSSARY).map(([w]) => w).join('|')})\\b`, 'g');
let cardRefCache = { n: -1, re: null, byName: null };
function cardRefRe() {
  const cards = STATIC?.cards || {};
  const n = Object.keys(cards).length;
  if (cardRefCache.n !== n) {
    const byName = new Map();
    for (const [id, d] of Object.entries(cards)) if (d?.name && d.name.length >= 4 && !byName.has(esc(d.name).toLowerCase())) byName.set(esc(d.name).toLowerCase(), id);
    const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    cardRefCache = { n, byName, re: names.length ? new RegExp(`(?<![\\w\u00C0-\u024F])(?:${names.join('|')})(?![\\w\u00C0-\u024F])`, 'gi') : null };
  }
  return cardRefCache;
}
function richText(text, selfId, noGloss) {
  const refs = [];
  const { re, byName } = cardRefRe();
  let html = esc(text);
  if (re) html = html.replace(re, (m) => {
    const id = byName.get(m.toLowerCase());
    if (id === selfId) return m;
    refs.push(`<span class="cardref" data-card="${esc(id)}" title="">${m}</span>`);
    return `\u0001${refs.length - 1}\u0002`;
  });
  if (!noGloss) html = html.replace(GLOSS_RE, (m) => {
    refs.push(`<span class="cardref glossref" data-gloss="${m.toLowerCase()}" title="">${m}</span>`);
    return `\u0001${refs.length - 1}\u0002`;
  });
  return html
    .replace(KW_RE, (m, num, word, ...groups) => {
      const i = groups.slice(0, KEYWORDS.length).findIndex((g) => g !== undefined);
      return `<b class="kw kw-${KEYWORDS[i][0]}">${m}</b>`;
    })
    .replace(/\b(Defeat|Arrive|Acquire):/g, '<b class="kw-when">$1:</b>')
    .replace(/\u0001(\d+)\u0002/g, (_, i) => refs[i]);
}
// Hovering a card name in card text shows that card below and to the right of the cursor. The popup can be
// moused into (it stays open), and a card named inside it opens another popup on top, as deep as you like.
{
  const tips = []; // open popups, outermost first: { el, ref }
  let openTimer = null, trimTimer = null, mx = 0, my = 0;
  const close = (t) => {
    t.el.classList.remove('on');
    setTimeout(() => t.el.remove(), 160);
  };
  const trim = (keep) => { while (tips.length > keep) close(tips.pop()); };
  const open = (ref, depth) => {
    const d = STATIC?.cards?.[ref.dataset.card], g = GLOSSARY[ref.dataset.gloss];
    if (!d && !g) return;
    trim(depth);
    const el = document.createElement('div');
    el.className = 'cardtip'; el.setAttribute('role', 'tooltip');
    el.style.zIndex = 80 + depth;
    el.innerHTML = d ? cardHTML(d) : `<div class="gloss"><b>${esc(g[0])}</b>${richText(g[1], null, true)}</div>`;
    el.querySelector('.card')?.removeAttribute('title');
    document.body.appendChild(el);
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = mx + 14, y = my + 18;
    if (x + w > innerWidth - 8) x = Math.max(8, mx - w - 14);
    if (y + h > innerHeight - 8) y = Math.max(8, my - h - 12);
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    tips.push({ el, ref });
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  };
  document.addEventListener('mousemove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
  document.addEventListener('mouseover', (e) => {
    const inTip = e.target.closest?.('.cardtip');
    const level = inTip ? tips.findIndex((t) => t.el === inTip) : -1;
    const depth = level + 1; // popups to keep: the one under the cursor and those beneath it
    const ref = e.target.closest?.('.cardref');
    clearTimeout(trimTimer);
    if (!ref || tips[depth]?.ref !== ref) clearTimeout(openTimer);
    if (ref && tips[depth]?.ref !== ref) {
      openTimer = setTimeout(() => open(ref, depth), 180);
      return;
    }
    // leaving a name for its popup crosses a small gap: wait a moment before closing anything
    const keep = ref ? depth + 1 : depth;
    if (tips.length > keep) trimTimer = setTimeout(() => trim(keep), 300);
  });
  document.addEventListener('scroll', (e) => { if (!e.target.closest?.('.cardtip')) { clearTimeout(openTimer); trim(0); } }, true);
}

const TRAIT_NAMES = { hobbit: 'Hobbit', dwarf: 'Dwarf', elf: 'Elf', ring: 'Ring' }; // Middle-earth card traits
function cardHTML(def, { cost, count, buttons = '', playable = false, small = false, cls = '', attrs = '' } = {}) {
  const kind = def.reserve ? 'reserve ' + def.kind : def.kind;
  const c = cost ?? def.cost;
  const costLabel = def.kind === 'monster' ? `⚔ ${def.swords}` : (c > 0 || def.reserve ? `${c}` : '');
  const badges = (def.dragon ? '<span class="badge dragon-ic" title="Dragon Attack: the dragon attacks when this card enters the Dungeon Row"><img src="assets/dragon.svg" alt="Dragon"></span>' : '')
    + (def.danger ? '<span class="badge danger-ic" title="Danger: each dragon attack draws 1 extra cube while this is in the row">☠</span>' : '');
  const art = artFor(def);
  const subtype = def.kind === 'monster' ? 'Monster' : def.kind === 'device' ? 'Device' : def.tags.includes('gem') ? 'Gem' : def.tags.includes('companion') ? 'Companion' : def.tags.includes('equipment') ? 'Item' : '';
  const traits = (def.tags || []).filter((t) => TRAIT_NAMES[t]).map((t) => TRAIT_NAMES[t]);
  const subline = [subtype, ...traits].filter(Boolean).join(' · ');
  return `<div class="card ${kind} ${art} ${playable ? 'playable' : ''} ${cls}" title="${esc(def.text)}" ${attrs}>
    <div class="banner"><span>${esc(def.name)}</span><span>${count != null ? `<span class="count">×${count}</span>` : ''}</span></div>
    ${subline ? `<div class="subtype">${subline}</div>` : ''}
    <div class="body">${richText(def.text, def.id)}</div>
    ${buttons ? `<div class="act">${buttons}</div>` : ''}
    <div class="foot"><span class="pts">${def.points ? def.points + ' pts' : ''}</span><span class="fr">${badges}${costLabel ? `<span class="cost">${costLabel}</span>` : ''}</span></div>
  </div>`;
}

// ---------- dungeon deck viewer: which cards are left (counts only; the order stays secret) ----------
let dlQuery = '', dlGone = false;
const dlOpen = new Set(); // rows expanded to show their text
const DL_GROUPS = [['monster', 'Monsters'], ['device', 'Devices'], ['companion', 'Companions & items'], ['gem', 'Gems']];
const dlKind = (d) => (d.kind === 'companion' && (d.tags || []).includes('gem') ? 'gem' : d.kind);
function renderDeckList() {
  if (!$('dlSheet').classList.contains('open') || !state?.dungeonStart) return;
  const left = state.dungeonLeft || {}, start = state.dungeonStart;
  const n = (id) => left[id] || 0;
  const ids = [...new Set([...Object.keys(start), ...Object.keys(left)])].filter((id) => STATIC.cards[id]); // cards can change in the deck (Lure of the Ring)
  const sum = (f) => ids.reduce((s, id) => s + (f(STATIC.cards[id]) ? n(id) : 0), 0);
  $('dlSummary').innerHTML = `<span><b>${state.dungeonDeckCount}</b> left</span><span title="Cards with a dragon symbol: the dragon attacks when one enters the row"><img src="assets/dragon.svg" alt="Dragon symbols"> <b>${sum((d) => d.dragon)}</b></span><span title="Danger cards: each makes dragon attacks draw an extra cube">☠ <b>${sum((d) => d.danger)}</b></span>`;
  const match = (id) => { const d = STATIC.cards[id]; return (dlGone || n(id)) && (!dlQuery || `${d.name} ${d.text}`.toLowerCase().includes(dlQuery)); };
  const row = (id) => {
    const d = STATIC.cards[id], open = dlOpen.has(id);
    const cost = d.kind === 'monster' ? `⚔ ${d.swords}` : `${d.cost}`;
    return `<button class="dl-row ${n(id) ? '' : 'gone'} ${open ? 'open' : ''}" data-id="${esc(id)}" aria-expanded="${open}">
      <span class="dl-n">${n(id)}${start[id] != null ? `<small>/${start[id]}</small>` : ''}</span>
      <span class="dl-name">${esc(d.name)}${open ? `<span class="dl-text">${richText(d.text, d.id)}</span>` : ''}</span>
      <span class="dl-ic">${d.dragon ? '<img src="assets/dragon.svg" alt="Dragon" title="Dragon symbol">' : ''}${d.danger ? '<i title="Danger">☠</i>' : ''}<span class="dl-cost ${d.kind}" title="${d.kind === 'monster' ? 'Swords to defeat' : 'Skill cost'}">${cost}</span></span>
    </button>`;
  };
  const html = DL_GROUPS.map(([k, label]) => {
    const list = ids.filter((id) => dlKind(STATIC.cards[id]) === k && match(id)).sort((a, b) => STATIC.cards[a].name.localeCompare(STATIC.cards[b].name));
    if (!list.length) return '';
    const total = list.reduce((s, id) => s + n(id), 0);
    return `<section class="dl-group"><h4>${label} <span class="muted">${total}</span></h4><div class="dl-rows">${list.map(row).join('')}</div></section>`;
  }).join('');
  $('dlList').innerHTML = html || '<p class="muted dl-empty">No cards match.</p>';
}
function openDeckList(open) {
  $('dlSheet').classList.toggle('open', open);
  document.body.classList.toggle('dl-open', open);
  if (open) renderDeckList();
}
$('deckInfo').onclick = () => openDeckList(true);
$('dlClose').onclick = $('dlBackdrop').onclick = () => openDeckList(false);
$('dlList').onclick = (e) => { const r = e.target.closest('[data-id]'); if (!r) return; const id = r.dataset.id; if (dlOpen.has(id)) dlOpen.delete(id); else dlOpen.add(id); renderDeckList(); };
$('dlSearch').oninput = (e) => { dlQuery = e.target.value.trim().toLowerCase(); renderDeckList(); };
$('dlGone').onchange = (e) => { dlGone = e.target.checked; renderDeckList(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('dlSheet').classList.contains('open') && !confirmDone) { e.stopPropagation(); openDeckList(false); } });

// ---------- render ----------
// Dragon attacks are numbered by the server; every one newer than the last we saw gets a banner,
// queued so two attacks in one update both show.
let seenAttack, seenCode, wasMyTurn = false, bannerBusy = false;
// Personal warnings (e.g. the dragon has found you) pop up until dismissed.
let seenAlert = 0, seenAlertCode;
const alertQueue = [];
// Still your turn: if the player whose turn it is does nothing for a while (people miss that a potion or
// a postponed choice is keeping their turn open), a banner says what is left and a knock-and-chime sounds,
// heard even from another tab. It repeats, less often, until they act.
const NUDGE_FIRST_MS = 25000, NUDGE_AGAIN_MS = 45000;
const nudge = { since: Date.now(), count: 0, key: null, flash: null };
const nudgeReset = () => { nudge.since = Date.now(); nudge.count = 0; hideNudge(); };
addEventListener('pointerdown', nudgeReset, { capture: true });
addEventListener('keydown', nudgeReset, { capture: true });
function waitingOnMe() {
  // only in a game under way that is on screen, while connected (a lost connection or a game that is gone
  // can leave an old state behind under the lobby)
  if (!state || state.phase !== 'playing' || state.spectator || ws?.readyState !== 1) return false;
  if ($('game').classList.contains('hidden') || !$('lobby').classList.contains('hidden')) return false;
  return state.pending ? state.pending.pid === me && !state.pending.spectating : isMyTurn();
}
function nudgeCheck() {
  const key = waitingOnMe() ? `${state.code}:${state.turnNumber}:${state.pending ? 'p' : 't'}` : null;
  if (key !== nudge.key) { nudge.key = key; nudge.since = Date.now(); nudge.count = 0; hideNudge(); } // a new turn or prompt
  if (!key || window.tutorialActive?.()) return;
  if (Date.now() - nudge.since < (nudge.count ? NUDGE_AGAIN_MS : NUDGE_FIRST_MS)) return;
  nudge.since = Date.now(); nudge.count++;
  showNudge();
}
setInterval(nudgeCheck, 1000);
function nudgeText() {
  if (state.pending) return ['A choice is waiting for you', esc(state.pending.title || 'Pick an option to carry on.')];
  const p = myPlayer(), L = state.legal || {};
  if (p?.hand?.length) return ['It is still your turn', `You have ${plural(p.hand.length, 'card')} left to play.`];
  const potions = (L.usefulSecrets || []).map((u) => p.secrets.find((sx) => sx.uid === u)).filter(Boolean).map((sx) => esc(sdef(sx.id).name));
  if (potions.length) return ['It is still your turn', `You can still use ${potions.join(', ')}. Use ${potions.length > 1 ? 'them' : 'it'}, or press End turn.`];
  if (L.deferred?.length) return ['It is still your turn', `You postponed a choice: ${esc(L.deferred[0].title)}. Take it up, or press End turn.`];
  return ['It is still your turn', 'You can still move, buy or fight. Press End turn when you are done.'];
}
// what you could still do this turn: the End turn button's tooltip lists all of it, and pressing End turn asks
// first when something worth not wasting is left (a potion that would help, a postponed choice, Boots for an
// open tunnel, an Artifact to take)
function endTurnLeft(p, t, L) {
  const left = [];
  if (!L) return left;
  const add = (text, warn = false) => left.push({ text, warn });
  const moves = (L.moves || []).filter((m) => m.ok).length;
  if (moves) add(`Move: ${plural(moves, 'tunnel')} open${t?.boots ? ` (${plural(t.boots, 'Boot')})` : ''}`, !!t?.boots);
  if (L.teleports?.length) add(`Teleport to ${plural(L.teleports.length, 'room')}`, true);
  if (L.canTakeArtifact) add('Take the Artifact here', true);
  const buys = (L.acquirable?.length || 0) + (L.reserveBuy?.length || 0);
  if (buys) add(`Buy: ${plural(buys, 'card')} affordable (${t?.skill ?? 0} Skill)`);
  if (L.canBuy?.length) add(`Market: buy ${L.canBuy.map((k) => ({ masterKey: 'a Master Key', backpack: 'a Backpack', crown: 'a Crown' })[k] || k).join(' or ')} (${p.gold} Gold)`);
  if (L.fightable?.length) add(`Fight: ${plural(L.fightable.length, 'monster')} (${t?.swords ?? 0} Swords)`);
  else if (L.canFightGoblin) add(`Fight the Goblin (${t?.swords ?? 0} Swords)`);
  const potions = (L.usefulSecrets || []).map((u) => p.secrets.find((sx) => sx.uid === u)).filter(Boolean).map((sx) => sdef(sx.id).name);
  if (potions.length) add(`Use ${potions.join(', ')}`, true);
  for (const d of L.deferred || []) add(`Postponed: ${d.title} (lapses if you end now)`, true);
  return left;
}
const endTurnTip = (left) => left.length ? 'You can still:\n• ' + left.map((x) => x.text).join('\n• ') : 'Nothing left to do — end your turn';
function showNudge() {
  const [title, text] = nudgeText();
  const el = $('nudgeNote');
  el.innerHTML = `<span class="ni">⏳</span><div><b>${title}</b><span>${text}</span></div>`;
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  window.Sound?.alert('nudge');
  // flash the tab title so a player in another tab notices
  clearInterval(nudge.flash);
  let on = false;
  nudge.flash = setInterval(() => { on = !on; document.title = on ? '⏳ Your turn!' : 'Clank!'; }, 900);
}
function hideNudge() {
  $('nudgeNote')?.classList.add('hidden');
  if (nudge.flash) { clearInterval(nudge.flash); nudge.flash = null; if (state) document.title = (isMyTurn() ? '● ' : '') + 'Clank!'; }
}

// "The dragon heard you": a short warning that does not block play
let heardTimer;
function showHeard(a) {
  const el = $('heardNote');
  el.innerHTML = `<img src="assets/dragon.svg" alt=""><div><b>${esc(a.title)}</b><span>${esc(a.text)}</span></div>`;
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(heardTimer); heardTimer = setTimeout(() => el.classList.add('hidden'), 6000);
}
function showNextAlert() {
  const el = $('huntAlert');
  if (!el.classList.contains('hidden') || !alertQueue.length) return;
  const a = alertQueue.shift();
  el.innerHTML = `<img src="assets/dragon.svg" alt=""><div><b>${esc(a.title)}</b><p>${esc(a.text)}</p><button class="primary" id="huntOk">Got it</button></div>`;
  el.classList.remove('hidden');
  $('huntOk').onclick = () => { el.classList.add('hidden'); showNextAlert(); };
  $('huntOk').focus({ preventScroll: true });
}
const bannerQueue = [];
function showNextBanner() {
  if (bannerBusy || !bannerQueue.length) return;
  bannerBusy = true;
  const a = bannerQueue.shift();
  const name = (pid) => esc(state.players.find((p) => p.id === pid)?.name ?? '?');
  const hits = a.hits?.length ? a.hits.map((h) => `${h.pid === me ? '<em>You</em>' : name(h.pid)} take${h.pid === me ? '' : 's'} ${h.dmg} damage${h.doubled ? ' (doubled: the dragon is in the room)' : ''}`).join(' · ') : 'Nobody was hurt';
  const el = $('banner');
  el.innerHTML = `<img src="assets/dragon.svg" alt=""><div><b>The dragon attacks!</b><span>${a.n} cube${a.n === 1 ? '' : 's'} drawn: ${a.drawn.map((c) => `<i style="background:${COLOR[c] || '#111'}"></i>`).join('') || 'the bag was empty'}</span><span class="hits">${hits}</span>${a.collapsed ? `<span class="cavein">A tunnel collapses between ${esc(room(a.collapsed.from)?.name ?? '?')} and ${esc(room(a.collapsed.to)?.name ?? '?')}</span>` : ''}</div>`;
  el.classList.toggle('hurt', !!a.hits?.some((h) => h.pid === me));
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  const fl = $('flash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
  document.body.classList.add('shake'); setTimeout(() => document.body.classList.remove('shake'), 600);
  setTimeout(() => { el.classList.add('hidden'); bannerBusy = false; showNextBanner(); }, 4200);
}
function announce() {
  if (seenCode !== state.code) { seenCode = state.code; seenAttack = state.attackSeq ?? 0; } // do not replay old attacks on join
  for (const a of state.attacks || []) if (a.seq > seenAttack) bannerQueue.push(a);
  if (seenAlertCode !== state.code) { seenAlertCode = state.code; seenAlert = state.alertSeq ?? 0; }
  for (const a of state.alerts || []) if (a.seq > seenAlert) { if (a.kind === 'heard') showHeard(a); else alertQueue.push(a); }
  seenAlert = Math.max(seenAlert, state.alertSeq ?? 0);
  showNextAlert();
  seenAttack = Math.max(seenAttack, state.attackSeq ?? 0);
  showNextBanner();
  const mine = isMyTurn();
  if (mine && !wasMyTurn && state.phase === 'playing') { toast('Your turn!', 'gold'); window.Sound?.play('turn'); }
  wasMyTurn = mine;
  if (!nudge.flash) document.title = (mine ? '● ' : '') + 'Clank!';
}
// Dragon Presence: walk the token through the rooms it moved through, one step at a time, instead of
// letting it jump straight to where the server says it ended up.
const DRAGON_STEP_MS = 650;
const walk = { game: null, seen: 0, queue: [], room: undefined, timer: null };
function dragonWalk() {
  const dt = state?.dragonToken;
  if (!dt || walk.game !== state.code) { // a new game (or none): start from where it is, nothing to replay
    clearTimeout(walk.timer);
    Object.assign(walk, { game: state?.code ?? null, seen: dt?.moves?.at(-1)?.seq || 0, queue: [], room: undefined, timer: null });
    return;
  }
  for (const m of dt.moves || []) if (m.seq > walk.seen) walk.queue.push(m);
  walk.seen = Math.max(walk.seen, dt.moves?.at(-1)?.seq || 0);
  if (walk.room === undefined && walk.queue.length) { // start a walk from the first step's room
    walk.room = walk.queue[0].from;
    walk.timer = setTimeout(dragonStepShown, DRAGON_STEP_MS / 2);
  }
  dt.serverRoom = dt.room; dt.serverHidden = dt.hidden;
  if (walk.room !== undefined) { dt.room = walk.room; dt.hidden = walk.room == null || undefined; }
}
function dragonStepShown() {
  const m = walk.queue.shift();
  walk.stepAt = Date.now();
  walk.room = walk.queue.length ? m.to : undefined; // after the last step, the server's room stands
  if (walk.queue.length) walk.timer = setTimeout(dragonStepShown, DRAGON_STEP_MS);
  const dt = state?.dragonToken;
  if (!dt) return;
  if (walk.room === undefined) { dt.room = dt.serverRoom; dt.hidden = dt.serverHidden; }
  else { dt.room = walk.room; dt.hidden = walk.room == null || undefined; }
  render();
}
// A panel whose content just changed (a row of options appearing, a player joining) grows or shrinks
// smoothly from its old height instead of jumping.
function animateHeight(el, from) {
  // while it runs the panel has the class 'animating': its content is clipped and its footer rides the moving bottom edge
  clearTimeout(el.hTimer);
  el.style.transition = ''; el.style.height = ''; el.classList.remove('animating');
  const to = el.offsetHeight;
  if (Math.abs(to - from) < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.add('animating'); el.style.height = `${from}px`;
  void el.offsetHeight; // start from the old height
  el.style.transition = 'height .28s ease'; el.style.height = `${to}px`;
  el.hTimer = setTimeout(() => { el.style.transition = ''; el.style.height = ''; el.classList.remove('animating'); }, 300);
}
// Where each row of the waiting room sits, relative to the panel: option rows by their label, seats by player.
// The panel is centred on the page, so its own top moves as it grows; only movement inside it counts.
function waitRowPositions() {
  const top = $('waitPanel').getBoundingClientRect().top, out = new Map();
  let label = '', i = 0;
  for (const el of $('options').children) {
    if (el.classList.contains('opt-l')) { label = el.textContent; i = 0; }
    out.set(`o:${label}:${i++}`, { el, top: el.getBoundingClientRect().top - top });
  }
  for (const li of $('waitPlayers').children) out.set(`p:${li.querySelector('[data-profile]')?.dataset.profile || li.className}`, { el: li, top: li.getBoundingClientRect().top - top });
  return out;
}
// After a render: rows that moved slide from where they were, and rows that just appeared fade in once the
// panel has opened up for them, so nothing jumps or shows up cut off by the panel's growing edge.
function settleWaitRows(before) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const [key, { el, top }] of waitRowPositions()) {
    const was = before.get(key);
    if (!was) { el.classList.add('enter'); continue; }
    const d = was.top - top;
    if (Math.abs(d) > 1) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 280, easing: 'ease' });
  }
}
function render() {
  if (!state) return;
  $('lobby').classList.add('hidden');
  if (state.phase === 'lobby') {
    const panel = $('waitPanel'), shown = !$('waiting').classList.contains('hidden'), h0 = shown ? panel.offsetHeight : 0, rowsBefore = shown ? waitRowPositions() : null;
    $('waiting').classList.remove('hidden'); $('game').classList.add('hidden');
    $('waitCode').textContent = state.code;
    $('shareLink').textContent = `${location.origin}/?g=${state.code}`;
    const host = state.players[0].id === me;
    $('waitPlayers').innerHTML = state.players.map((p, i) => `<li style="border-color:${COLOR[p.color]}"><span class="who" data-profile="${p.id}" title="${p.bot ? 'A computer player' : `See ${esc(p.name)}'s record`}">${esc(p.name)}${i === 0 ? ' <em>host</em>' : ''}${p.id === me ? ' <em>you</em>' : ''}${p.bot ? ` <em>${esc(p.botStyle || 'computer')}</em>` : ''}</span>${host && i > 0 ? `<button class="kick" data-kick="${p.id}" title="Remove ${esc(p.name)} from the game">${p.bot ? 'Remove' : 'Kick'}</button>` : ''}</li>`).join('')
      + (host && state.players.length < seatsFor(state.options) ? `<li class="addbot"><button id="addBot" title="Add a computer-controlled player">＋ Add a bot player</button></li>` : '');
    if ($('addBot')) $('addBot').onclick = () => send({ type: 'addBot' });
    $('waitPlayers').querySelectorAll('[data-profile]').forEach((el) => { el.onclick = () => { const p = state.players.find((x) => x.id === el.dataset.profile); if (p) showProfile(p); }; });
    $('seatHint').textContent = (state.options?.modifiers?.largeParty ? 'Seats up to 6 (4-6 players).' : '2–4 players recommended (tick 4-6 players for more).')
      + (playableOn(state.options) ? ` Playable dragon: one more seat, at least 3 players, and one of you plays the dragon.` : '');
    $('waitPlayers').querySelectorAll('[data-kick]').forEach((b) => { b.onclick = () => { if (state.players.find((x) => x.id === b.dataset.kick)?.bot) return send({ type: 'kick', playerId: b.dataset.kick }); askConfirm(`Remove ${b.title.replace('Remove ', '').replace(' from the game', '')} from the game?`, { ok: 'Kick', danger: true }).then((yes) => { if (yes) send({ type: 'kick', playerId: b.dataset.kick }); }); }; });
    $('startBtn').disabled = !host;
    const o = state.options || {};
    const dis = host ? '' : 'disabled';
    const seg = (key, cur, items, cls = '') => `<div class="seg ${cls}">${items.map(([v, l, tip]) => `<button data-opt="${key}" data-val="${v}" class="${cur === v ? 'on' : ''}" title="${tip}" ${dis}>${l}</button>`).join('')}</div>`;
    const chosen = new Set(o.addons || []);
    const addonList = (deckList || []).filter((d) => d.type === 'addon');
    const turnsOn = (s) => [...MODIFIERS.filter(([id]) => s?.[id]).map(([, l]) => l), ...(s?.dragonPresence ? ['Dragon Presence'] : [])];
    const addonTip = (d) => `${d.total} cards shuffled into the deck${turnsOn(d.settings).length ? ` · turns on ${turnsOn(d.settings).join(', ')}` : ''}`;
    $('options').innerHTML = `<span class="opt-l">Deck</span><div class="deck-pick">${host
        ? `<select id="deckSel" title="Which cards stock the dungeon deck">${(deckList ? deckList.filter((d) => d.type !== 'addon') : [{ id: o.deck, name: o.deckName }]).map((d) => `<option value="${esc(d.id)}" ${d.id === o.deck ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`
        : `<b>${esc(o.deckName || 'Base game')}</b>`}</div>`
      + `<span class="opt-l">Add-ons</span><div class="addon-pick">${host
        ? `<div id="addonDD" class="dd ${addonMenuOpen ? 'open' : ''}"><button id="addonBtn" class="dd-btn" aria-haspopup="true" aria-expanded="${addonMenuOpen}" title="Extra card sets to shuffle into the deck"><span class="dd-sum">${(o.addonNames || []).length ? esc(o.addonNames.join(', ')) : 'None'}</span><span class="dd-n">${chosen.size ? chosen.size : ''}</span></button>
            <div class="dd-menu" role="menu">${addonList.length ? addonList.map((d) => `<label class="dd-item" role="menuitemcheckbox" aria-checked="${chosen.has(d.id)}"><input type="checkbox" data-addon="${esc(d.id)}" ${chosen.has(d.id) ? 'checked' : ''}><span><b>${esc(d.name)}</b><small>${esc(addonTip(d))}</small></span></label>`).join('') : '<p class="muted">No add-ons yet: make one in the Deck Workshop.</p>'}</div></div>`
        : `<b class="addon-names">${(o.addonNames || []).length ? esc(o.addonNames.join(', ')) : 'None'}</b>`}</div>`
      + `<span class="opt-l">Dragon</span>`
      + seg('dragonPresence', o.dragonPresence ? '1' : '0', [['0', 'Classic', 'The dragon only attacks from its lair, as in the board game'], ['1', 'Dragon Presence', 'A dragon token prowls the Depths, hunting by sound: Clank! you make down there draws it to you. When it finds a thief it bites for 1 damage, and its attacks deal double damage to anyone in its room. Start your turn in its room and you get +1 Boot to flee.']], 'wide')
      + (o.dragonPresence ? `<span class="opt-l">Awareness</span>` + seg('dragonAwareness', o.dragonAwareness || 'stirring', [
        ['slumbering', 'Slumbering', 'Drowsy: moves 1 room a round, only hears Clank! within 3 rooms, forgets fast, and loses a thief\'s scent after 1 round'],
        ['stirring', 'Stirring', 'Restless: moves 1 room a round (2 once someone escapes), hears the whole Depths, and follows a found thief\'s scent for 2 rounds'],
        ['awake', 'Wide awake', 'Ravenous: moves 2 rooms a round (3 once someone escapes), remembers noise longer, and follows a found thief\'s scent for 3 rounds'],
        ['playable', 'Playable dragon', 'One player is the dragon (one extra seat, 3+ players, Darkness on). Each turn it drafts one of five cards into its dragon deck, plays one card and moves 1 room (2 once someone escapes). It knows the map but only sees changes in the Depths near it, never sees the surface, sees thieves only in its own room, hears where Clank! is made, and sees the tunnels of a thief whose scent it has. It wins (alongside the best thief) if the thieves average under 30 points, a lost thief scoring 0.']], 'wide')
        + (playableOn(o) ? `<span class="opt-l">The dragon</span><div class="deck-pick">${host ? `<select id="dragonSeatSel" title="Who plays the dragon">${[['randomHuman', 'Random person (no bots)'], ['random', 'Random player (bots too)'], ...state.players.map((p) => [p.id, p.name])].map(([v, l]) => `<option value="${esc(v)}" ${(o.dragonSeat || 'random') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>` : `<b>${esc(state.players.find((p) => p.id === o.dragonSeat)?.name || (o.dragonSeat === 'randomHuman' ? 'Random person (no bots)' : 'Random player (bots too)'))}</b>`}</div>` : '') : '')
      + (state.players.some((p) => p.bot) ? `<span class="opt-l">Bots</span>`
        + seg('botLevel', o.botLevel || 'medium', [['easy', 'Easy', 'Sloppy: misjudges cards, wounds and prompts'], ['medium', 'Medium', 'Solid, straightforward play'], ['hard', 'Hard', 'Plans detours and races rivals to artifacts']])
        + seg('botPace', o.botPace || 'mixed', [['reckless', 'Reckless', 'Bots grab the nearest artifact and run: shorter games'], ['mixed', 'Mixed', 'A mix of fast and slow bots'], ['patient', 'Patient', 'Bots build their decks and delve deep: longer games']]) : '');
    if ($('deckSel')) { $('deckSel').onchange = (e) => send({ type: 'option', key: 'deck', value: e.target.value }); if (!deckList) loadDeckList(); }
    if ($('addonBtn')) $('addonBtn').onclick = () => setAddonMenu(!addonMenuOpen);
    if ($('dragonSeatSel')) $('dragonSeatSel').onchange = (e) => send({ type: 'option', key: 'dragonSeat', value: e.target.value });
    $('options').querySelectorAll('[data-addon]').forEach((b) => { b.onchange = () => { const next = new Set(chosen); if (b.checked) next.add(b.dataset.addon); else next.delete(b.dataset.addon); send({ type: 'option', key: 'addons', value: [...next] }); }; });
    const mods = o.modifiers || {};
    $('modifiers').innerHTML = `<h3 class="wait-h">Modifiers</h3>` + MODIFIERS.map(([id, label, about]) => `<label class="mod ${mods[id] ? 'on' : ''} ${id === 'largeParty' ? 'wide' : ''}" title="${esc(about)}"><input type="checkbox" data-mod="${id}" ${mods[id] ? 'checked' : ''} ${id === 'darkness' && playableOn(o) ? 'disabled title="A playable dragon needs Darkness"' : dis}><span><b>${label}</b><small>${esc(about)}</small></span></label>`).join('')
      + (host ? '<p class="muted">Picking a deck or add-on switches on what it asks for.</p>' : '')
      + `<h3 class="wait-h">Secrets</h3><label class="mod wide ${o.extraSecrets ? 'on' : ''}" title="${esc(EXTRA_SECRETS)}"><input type="checkbox" data-opt-check="extraSecrets" ${o.extraSecrets ? 'checked' : ''} ${dis}><span><b>Extra secrets</b><small>More secret tokens, mixed in with the rulebook's.</small></span></label>`
      + `<p class="muted">${esc(secretPoolNote(o))}</p>`;
    $('modifiers').querySelectorAll('[data-opt-check]').forEach((el) => { el.onchange = () => send({ type: 'option', key: el.dataset.optCheck, value: el.checked }); });
    $('modifiers').querySelectorAll('[data-mod]').forEach((el) => { el.onchange = () => send({ type: 'option', key: el.dataset.mod, value: el.checked }); });
    $('options').querySelectorAll('[data-opt]').forEach((b) => { b.onclick = () => send({ type: 'option', key: b.dataset.opt, value: b.dataset.opt === 'dragonPresence' ? b.dataset.val === '1' : b.dataset.val }); });
    if (shown) { settleWaitRows(rowsBefore); animateHeight(panel, h0); }
    return;
  }
  $('waiting').classList.add('hidden'); $('game').classList.remove('hidden');
  renderPlayers(); renderDragon(); renderBoard(); renderRow(); renderReserve(); renderMarket(); renderLog(); renderMe(); renderPrompt(); renderResults(); renderEndVote(); announce();
  window.tutorialTick?.(); // the tutorial (tutorial.js) follows the game after every update
  if (pileOpen) { const pp = state.players.find((x) => x.id === pileOpen.pid); if (pp) showPile(pp, pileOpen.which); }
  if (!$('viewer').classList.contains('hidden')) { // keep an open player sheet live
    const box = $('viewer').querySelector('.modal-box'), y = box.scrollTop;
    const vp = state.players.find((x) => x.id === $('viewer').dataset.pid);
    if (vp) { showCards(vp); box.scrollTop = y; }
  }
}

function renderPlayers() {
  $('players').classList.toggle('many', state.players.length > 4);
  $('players').innerHTML = state.players.map((p) => {
    if (isDragonP(p)) return `<div class="pl dragon-pl ${p.id === state.currentPlayer ? 'current' : ''}" title="${esc(p.name)} plays the dragon${p.connected ? '' : ' · disconnected'}">
      <div class="av" style="background:#2a0b07"><img src="assets/dragon.svg" alt=""></div>
      <div style="min-width:0;flex:1"><div class="nm"><span>${esc(p.name)}${p.id === me ? ' ✦' : ''}${p.connected ? '' : ' ⚠'}</span><span class="g">🐉 Dragon</span></div>
      <div class="r3"><div class="st">Hunting the Depths · deck ${p.deckCount + p.discard.length + (p.handCount || 0) + p.playArea.length} cards</div></div></div></div>`;
    const st = p.status === 'in' ? (p.room == null ? 'Somewhere in the dark' : room(p.room).name) : p.status === 'escaped' ? 'Escaped the dungeon' : p.koRescued ? 'Knocked out · rescued' : 'Knocked out · lost';
    const secretIcons = p.secrets.map((sx) => secretIcon(sx.id)).join('');
    const loot = [...p.artifacts.map((a) => `🏺${a}`), p.monkeyIdols ? `🐒${p.monkeyIdols}` : '', p.items.masterKey ? '🔑' : '', p.items.backpack ? '🎒' : '', ...p.items.crowns.map((c) => `👑${c}`), p.mastery ? '🏅' : '', secretIcons].filter(Boolean).join(' ');
    const hp = Array.from({ length: 10 }, (_, i) => `<i class="${i < 10 - p.damage ? '' : 'off'}"></i>`).join('');
    const cubes = Array.from({ length: Math.min(p.clankArea, 8) }, () => `<i style="background:${COLOR[p.color]}"></i>`).join('') + (p.clankArea > 8 ? `<b>+${p.clankArea - 8}</b>` : '');
    const title = `${esc(p.name)}: ${10 - p.damage}/10 health · ${p.clankArea} Clank in the area, ${p.inBag} in the bag, ${p.supply} in supply · deck ${p.deckCount}, hand ${p.handCount}, discard ${p.discard.length}${p.connected ? '' : ' · disconnected'}`;
    return `<div class="pl ${p.id === state.currentPlayer ? 'current' : ''} ${p.status !== 'in' ? 'out' : ''}" title="${title} — click to inspect their cards" data-inspect="${p.id}">
      <div class="av" style="background:${COLOR[p.color]}">${esc(p.name[0].toUpperCase())}</div>
      <div style="min-width:0;flex:1">
        <div class="nm"><span>${esc(p.name)}${p.id === me ? ' ✦' : ''}${p.connected ? '' : ' ⚠'}</span><span class="g" title="Points if they made it out now">${p.score ?? 0} pts · ${p.gold}g</span></div>
        <div class="r2"><div class="hp" title="Health ${10 - p.damage}/10">${hp}</div><div class="loot">${loot}</div></div>
        <div class="r3"><div class="st">${st}${p.onCountdown ? ' · countdown' : ''}</div><div class="cubes" title="${p.clankArea} Clank! in the area">${cubes}</div></div>
      </div>
    </div>`;
  }).join('');
  $('players').querySelectorAll('[data-inspect]').forEach((el) => { el.onclick = () => showCards(state.players.find((x) => x.id === el.dataset.inspect)); });
}

// ---------- card viewer (deck is alphabetical; discard in play order, newest first) ----------
// one pile in a small dialog: deck (alphabetical), discard (newest first), trashed, or this turn's play area
let pileOpen = null;
function showPile(p, which) {
  const whose = p.id === me ? 'Your' : `${esc(p.name)}'s`;
  const P = {
    deck: ['deck', p.deck, true, 'shown alphabetically, not in draw order'],
    discard: ['discard pile', [...p.discard].reverse(), false, 'newest first'],
    trashed: ['trashed cards', p.trashed, true, 'removed from the game'],
    played: ['play area', p.playArea, false, 'played this turn, in order'],
  }[which];
  const [name, cards, grouped, note] = P;
  const box = $('pileView').querySelector('.modal-box'), y = box.scrollTop;
  $('pileTitle').innerHTML = `<span>${whose} ${name} <small>${plural(cards.length, 'card')} · ${note}</small></span><button id="pileClose" class="defer">✕ Close</button>`;
  $('pileBody').innerHTML = cards.length
    ? `<div class="cards">${grouped ? groupCards(cards).map((g) => cardHTML(g.def, { count: g.n > 1 ? g.n : undefined })).join('') : cards.map((c) => cardHTML(cdef(c))).join('')}</div>`
    : '<p class="muted">No cards here.</p>';
  $('pileClose').onclick = () => closeModal('pileView');
  const reopen = pileOpen && pileOpen.pid === p.id && pileOpen.which === which;
  pileOpen = { pid: p.id, which };
  $('pileView').classList.remove('hidden');
  box.scrollTop = reopen ? y : 0;
}

function groupCards(cards) {
  const m = new Map();
  for (const c of cards) { const d = cdef(c); const g = m.get(d.id) || { def: d, n: 0 }; g.n++; m.set(d.id, g); }
  return [...m.values()].sort((x, y) => x.def.name.localeCompare(y.def.name));
}
function showCards(p, focus) {
  p = state.players.find((x) => x.id === p.id) || p; // always the freshest copy
  const handNote = p.hand ? (p.id === me ? '' : 'visible while it is their turn') : `${plural(p.handCount, 'card')}, hidden until their turn`;
  const sections = [
    ['Hand', p.hand || [], handNote, false],
    ['Play area', p.playArea, '', false],
    ['Deck', p.deck, `${plural(p.deckCount, 'card')}, shown alphabetically`, true],
    ['Discard pile', [...p.discard].reverse(), `${plural(p.discard.length, 'card')}, newest first`, false],
    ['Trashed', p.trashed, 'removed from the game', true],
  ];
  const st = p.status === 'in' ? `In ${esc(room(p.room).name)}` : p.status === 'escaped' ? 'Escaped the dungeon' : p.koRescued ? 'Knocked out · rescued' : 'Knocked out · lost';
  const stat = (k, v, sub = '') => `<div class="ps"><small>${k}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const stats = [
    stat('Points', p.score ?? '—', state.phase === 'playing' ? 'if they escaped now' : ''),
    stat('Gold', p.gold),
    stat('Health', `${10 - p.damage}/10`, p.damage ? `${p.damage} damage` : 'unhurt'),
    stat('Clank!', p.clankArea, `in the area · ${p.inBag} in the bag · ${p.supply} in supply`),
    stat('Cards', p.deckCount + p.handCount + p.discard.length + p.playArea.length, `deck ${p.deckCount} · hand ${p.handCount} · discard ${p.discard.length}`),
  ].join('');
  const loot = [];
  for (const v of p.artifacts) loot.push(`🏺 Artifact <b>${v}</b>`);
  for (const sx of p.secrets) { const d = sdef(sx.id); loot.push(`${secretIcon(sx.id)} ${esc(d.name)}${d.points ? ` <b>${d.points}</b>` : ''}`); }
  if (p.monkeyIdols) loot.push(`🐒 Monkey Idol ×${p.monkeyIdols} <b>${p.monkeyIdols * 5}</b>`);
  if (p.items.masterKey) loot.push(`🔑 Master Key <b>5</b>`);
  if (p.items.backpack) loot.push(`🎒 Backpack <b>5</b>`);
  for (const c of p.items.crowns) loot.push(`👑 Crown <b>${c}</b>`);
  if (p.mastery) loot.push(`🏅 Mastery <b>20</b>`);
  const b = p.scoreBreakdown;
  const bd = b ? `<div class="breakdown">${[['Artifacts', b.artifacts], ['Secrets', b.secrets], ['Idols', b.monkeyIdols], ['Items', b.items], ['Gold', b.gold], ['Cards', b.cards + b.bonus], ['Mastery', b.mastery]].map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')}</div>` : '';
  $('viewerTitle').innerHTML = `<span class="vt"><i class="av" style="background:${COLOR[p.color]}">${esc(p.name[0].toUpperCase())}</i>${esc(p.name)}${p.id === me ? ' <em>(you)</em>' : ''}${p.bot ? ` <em>${esc(p.botStyle || 'computer')} · ${esc(state.options?.botLevel || 'medium')}</em>` : ''}<small>${st}${p.onCountdown ? ' · on countdown' : ''}${p.connected ? '' : ' · disconnected'}</small></span><button id="viewerClose" class="defer">✕ Close</button>`;
  const career = p.bot || !p.profileId ? careerHTML(null, { bot: p.bot })
    : careerHTML(cachedProfile(p.profileId), { mine: p.id === me, loading: !profileCache.has(p.profileId) });
  if (!p.bot && p.profileId && !profileFresh(p.profileId)) loadProfile(p.profileId).then(() => {
    if (!$('viewer').classList.contains('hidden') && $('viewer').dataset.pid === p.id) { const box = $('viewer').querySelector('.modal-box'), y = box.scrollTop; showCards(p); box.scrollTop = y; }
  });
  const backs = (n) => Array.from({ length: n }, () => '<div class="card back"><img src="assets/dragon.svg" alt=""></div>').join('');
  $('viewerBody').innerHTML = (p.bot && p.botAbout ? `<p class="botabout"><b>${esc(p.botStyle)}</b> ${esc(p.botAbout)}</p>` : '') + `<div class="pstats">${stats}</div>${bd}<div class="vsec"><h4>Loot</h4><div class="lootlist">${loot.length ? loot.map((x) => `<span>${x}</span>`).join('') : '<span class="muted">nothing yet</span>'}</div></div>` + career + deckGlanceHTML(p)
    + sections.map(([title, cards, note, grouped]) => `<div class="vsec"><h4>${title} <span class="muted">${note}</span></h4><div class="cards small">${title === 'Hand' && !p.hand && p.handCount ? backs(p.handCount) : cards.length ? (grouped ? groupCards(cards).map((g) => cardHTML(g.def, { count: g.n > 1 ? g.n : undefined })).join('') : cards.map((c) => cardHTML(cdef(c))).join('')) : '<span class="muted">empty</span>'}</div></div>`).join('');
  $('viewer').dataset.pid = p.id;
  const wasOpen = !$('viewer').classList.contains('hidden');
  $('viewer').classList.remove('hidden');
  $('viewerClose').onclick = () => closeModal('viewer');
  if (focus && !wasOpen) [...$('viewerBody').querySelectorAll('.vsec h4')].find((h) => h.textContent.startsWith(focus))?.scrollIntoView({ block: 'start' });
}
// The dragon bag, left of the rage track: hover it for the cubes of each colour inside.
const BAG_ICON = `<svg class="bagsvg" viewBox="0 0 32 32" aria-hidden="true">
  <path class="flap" d="M12.5 10 L10 4.5 L14 6.5 L16 3.5 L18 6.5 L22 4.5 L19.5 10 Z"/>
  <path class="body" d="M12 10.5 C6 14 4 20 5.5 24.5 C7 28.5 11 29.5 16 29.5 C21 29.5 25 28.5 26.5 24.5 C28 20 26 14 20 10.5 Z"/>
  <path class="shine" d="M9 19 C9 16.5 10.5 14.5 12.5 13"/>
  <rect class="tie" x="11" y="9" width="10" height="3" rx="1.5"/>
  <path class="cord" d="M21 10.5 C24 11.5 24.5 14 23 16"/>
</svg>`;
function renderBag() {
  const el = $('dragonBag');
  if (!state.bag) { el.innerHTML = ''; return; }
  const total = state.bag.total;
  const rows = [{ name: 'Dragon', color: '#151515', n: state.bag.black, black: true },
    ...state.players.filter((p) => !isDragonP(p)).map((p) => ({ name: p.id === me ? `${p.name} (you)` : p.name, color: COLOR[p.color], n: p.inBag }))];
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  const draws = Math.min(state.rageValue + state.danger, total);
  const split = rows.filter((r) => r.n).map((r) => `<i class="${r.black ? 'blk' : ''}" style="background:${r.color};flex:${r.n}" title="${esc(r.name)}: ${r.n}"></i>`).join('');
  const cube = (r) => `<i class="cube${r.black ? ' blk' : ''}" style="--c:${r.color}"></i>`;
  const body = rows.map((r) => `<div class="bagrow${r.n ? '' : ' none'}">
      <div class="bh"><i class="cube${r.black ? ' blk' : ''}" style="--c:${r.color}"></i><span class="bn">${esc(r.name)}</span><b>${r.n}</b><span class="bp">${pct(r.n)}%</span></div>
      ${r.n ? `<div class="bc">${Array.from({ length: r.n }, () => cube(r)).join('')}</div>` : ''}</div>`).join('');
  el.innerHTML = `<button id="bagBtn" class="bagbtn" title="The dragon bag (${total} cubes): hover to see inside">${BAG_ICON}<span class="bagn">${total}</span></button>
    <div class="bagpop" role="tooltip">
      <div class="bagtop"><span>Dragon bag</span><b>${total} cube${total === 1 ? '' : 's'}</b></div>
      <div class="bagsplit">${split}</div>
      ${body}
      <p class="bagfoot">Next attack draws <b>${draws}</b>${state.setAside ? ` · <b>${state.setAside}</b> black set aside` : ''}<br>A thief's own cubes hurt them when drawn; black ones miss.</p>
    </div>`;
}
function renderDragon() {
  const track = (state.rageTrack || STATIC.rules.rageTrack).map((v, i) => `<b class="${i === state.rage ? 'on' : i < state.rage ? 'past' : ''}">${v}</b>`).join('');
  const cd = state.countdown ? `<div class="dm">⏳ ${esc(state.players.find((p) => p.id === state.countdown.pid).name)} on countdown space <b>${state.countdown.pos + 1}/5</b></div>` : '';
  $('dragon').innerHTML = `<div class="rt"><img src="assets/dragon.svg" alt="">Rage <span class="rage">${track}</span>${state.danger ? `<span title="Danger cards in the row">+${state.danger}☠</span>` : ''}</div>
    <div class="dm">Next attack draws <b>${state.rageValue + state.danger}</b> · bag <b>${state.bag.total}</b> (${state.bag.black} black) · deck <b>${state.dungeonDeckCount}</b></div>${cd}`;
  renderBag();
}

// ---------- map zoom (scroll wheel) and pan (right-drag); scale 1 is exactly the whole board ----------
const mapView = { key: null, G: null, scale: 1, x: 0, y: 0 };
const MAP_ZOOM_MAX = 4;
function applyMapView() {
  const { G, scale } = mapView;
  if (!G) return;
  const w = G.width / scale, h = G.height / scale;
  mapView.x = Math.max(0, Math.min(G.width - w, mapView.x));
  mapView.y = Math.max(0, Math.min(G.height - h, mapView.y));
  $('board').setAttribute('viewBox', scale === 1 ? `0 0 ${G.width} ${G.height}` : `${mapView.x} ${mapView.y} ${w} ${h}`);
  $('board').classList.toggle('zoomed', scale > 1);
}
function boardPoint(e) { // client pixel -> board units
  const svg = $('board'), m = svg.getScreenCTM();
  if (!m) return null;
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return { x: pt.x, y: pt.y };
}
$('board').addEventListener('wheel', (e) => {
  if (!mapView.G) return;
  e.preventDefault();
  const at = boardPoint(e);
  if (!at) return;
  const old = mapView.scale;
  let scale = Math.min(MAP_ZOOM_MAX, Math.max(1, old * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015))));
  if (scale < 1.02) scale = 1; // snap back to the untouched view
  if (scale === old) return;
  // keep the board point under the cursor where it is
  const k = old / scale;
  mapView.x = at.x - (at.x - (old === 1 ? 0 : mapView.x)) * k;
  mapView.y = at.y - (at.y - (old === 1 ? 0 : mapView.y)) * k;
  mapView.scale = scale;
  applyMapView();
}, { passive: false });
// left-drag pans; a press that barely moves is still a normal click on a room
let mapDrag = null, mapDragged = false;
const PAN_SLOP = 4; // pixels before a press counts as a drag
$('board').addEventListener('mousedown', (e) => {
  if (e.button !== 0 || mapView.scale === 1) return;
  e.preventDefault(); // no text selection while dragging
  mapDrag = { cx: e.clientX, cy: e.clientY, x: mapView.x, y: mapView.y, perPx: 1 / ($('board').getScreenCTM()?.a || 1), moving: false };
});
window.addEventListener('mousemove', (e) => {
  if (!mapDrag) return;
  const dx = e.clientX - mapDrag.cx, dy = e.clientY - mapDrag.cy;
  if (!mapDrag.moving && Math.hypot(dx, dy) < PAN_SLOP) return;
  if (!mapDrag.moving) { mapDrag.moving = true; $('board').classList.add('panning'); }
  mapView.x = mapDrag.x - dx * mapDrag.perPx;
  mapView.y = mapDrag.y - dy * mapDrag.perPx;
  applyMapView();
});
window.addEventListener('mouseup', (e) => {
  if (!mapDrag || e.button !== 0) return;
  mapDragged = mapDrag.moving;
  if (mapDragged) setTimeout(() => { mapDragged = false; }); // the click (if any) fires before this
  mapDrag = null;
  $('board').classList.remove('panning');
});
// swallow the click that ends a drag so panning never moves your thief
$('board').addEventListener('click', (e) => { if (mapDragged) { e.stopPropagation(); e.preventDefault(); } mapDragged = false; }, true);

// The deck's map background (a name from a fixed list; see BACKGROUNDS in server/game/cards/decks.js)
function applyMapBackground() {
  const b = STATIC?.backgrounds?.[state?.options?.deckSettings?.background];
  const el = $('boardWrap');
  if (!el) return;
  el.style.setProperty('--map-bg', b ? `url(${b.url})` : '');
  el.style.setProperty('--map-bg-opacity', b ? '.35' : '');
}

function renderBoard() {
  applyMapBackground();
  const b = state.board;
  const G = b.geometry || { width: 1000, height: 1000, roomW: 176, roomH: 80, depthsY: 430 };
  const mp = myPlayer();
  const legal = state.legal;
  const moves = new Map((legal?.moves || []).map((m) => [m.to, m]));
  const tele = new Set(legal?.teleports || []);
  const W = G.roomW, H = G.roomH;
  const svg = $('board');
  const boardKey = `${state.code}|${G.width}x${G.height}|${b.rooms.slice(0, 4).map((r) => `${r.x},${r.y}`).join(';')}`;
  if (mapView.key !== boardKey) Object.assign(mapView, { key: boardKey, scale: 1, x: 0, y: 0 }); // new map: start fully zoomed out
  mapView.G = G;
  applyMapView();
  // point on the border of a room's box, on the line towards another point
  const edgePoint = (from, to, pad = 2) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (!dx && !dy) return { x: from.x, y: from.y };
    const t = Math.min((W / 2 + pad) / Math.abs(dx || 1e-9), (H / 2 + pad) / Math.abs(dy || 1e-9));
    return { x: from.x + dx * t, y: from.y + dy * t };
  };
  const art = tileArt(b.rooms, state.code || '');
  let s = `<defs>
    <linearGradient id="roomShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0a10" stop-opacity=".15"/><stop offset=".45" stop-color="#0d0a10" stop-opacity=".55"/><stop offset="1" stop-color="#0d0a10" stop-opacity=".9"/></linearGradient>
    <linearGradient id="floodShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03141a" stop-opacity=".15"/><stop offset=".45" stop-color="#03141a" stop-opacity=".3"/><stop offset="1" stop-color="#03141a" stop-opacity=".65"/></linearGradient>
    <symbol id="ic-swords" viewBox="0 0 24 24"><g id="ic-sword1">
      <polygon points="2,2 5.2,3 15.6,13.4 13.4,15.6 3,5.2" fill="#eef1f6" stroke="#0d0a10" stroke-width=".6" stroke-linejoin="round"/>
      <line x1="11.2" y1="17.6" x2="17.6" y2="11.2" stroke="#f0b04a" stroke-width="2" stroke-linecap="round"/>
      <line x1="15.6" y1="15.6" x2="19.4" y2="19.4" stroke="#a8673a" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="20.5" cy="20.5" r="1.4" fill="#f0b04a"/></g>
      <use href="#ic-sword1" transform="translate(24 0) scale(-1 1)"/></symbol>
    <symbol id="ic-foot" viewBox="0 0 24 24">${FOOT_ICON_INNER}</symbol>
    <radialGradient id="lightPool"><stop offset="0" stop-color="#ffd877" stop-opacity=".55"/><stop offset=".55" stop-color="#ffb84a" stop-opacity=".22"/><stop offset="1" stop-color="#ff9a2a" stop-opacity="0"/></radialGradient>
    <marker id="scentArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ff8a4a"/></marker>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#e3d4ad"/></marker>
  </defs>
  <rect x="0" y="${G.depthsY - 2}" width="${G.width}" height="4" fill="#0d0a10"/><rect x="0" y="${G.depthsY + 2}" width="${G.width}" height="1" fill="#6a5a46" opacity=".6"/>
  <text x="22" y="${G.depthsY + 32}" class="depths-label">✦ THE DEPTHS ✦</text>`;
  const labels = [];
  for (const t of b.tunnels) {
    const a = room(t.from), c = room(t.to);
    if (t.collapsed) { // Cave-ins: rubble, impassable for everyone
      const p1 = edgePoint(a, c), p2 = edgePoint(c, a), mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
      s += `<g class="tunnel-collapsed"><title>Collapsed tunnel between ${a.name} and ${c.name}</title><line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" class="rubble-line"/>`
        + `<circle cx="${mx}" cy="${my}" r="13" class="rubble-bg"/><path d="M${mx - 6},${my - 6} L${mx + 6},${my + 6} M${mx + 6},${my - 6} L${mx - 6},${my + 6}" class="rubble-x"/></g>`;
      continue;
    }
    if (t.cart) {
      // a mine cart track: two rails on wooden ties, drawn under the rooms like a tunnel
      const p1 = edgePoint(a, c, -4), p2 = edgePoint(c, a, -4);
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, nx = (-(p2.y - p1.y) / len) * 4, ny = ((p2.x - p1.x) / len) * 4;
      const ln = (o, cls) => `<line x1="${p1.x + nx * o}" y1="${p1.y + ny * o}" x2="${p2.x + nx * o}" y2="${p2.y + ny * o}" class="${cls}"/>`;
      s += `<g class="cart-track"><title>Mine cart track: 1 Boot, makes 2 Clank! (${esc(a.name)} ↔ ${esc(c.name)})</title>${ln(0, 'cart-bed')}${ln(0, 'cart-ties')}${ln(-1, 'cart-rail')}${ln(1, 'cart-rail')}</g>`;
      labels.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, icons: ['🛤'], w: 30, cls: 'cart' });
      continue;
    }
    const swim = !t.shortcut && a.flooded && c.flooded; // Flooded rooms: swimming costs 1 extra Boot
    const cls = ['tunnel', t.locked ? 'locked' : '', t.boots ? 'footprints' : '', t.monsters ? 'monsters' : '', t.shortcut ? 'shortcut' : '', swim ? 'swim' : ''].join(' ');
    const label = [t.locked ? '🔒' : '', t.boots ? ' footprints (+1 Boot)' : '', t.monsters ? '⚔'.repeat(t.monsters) : '', swim ? ' — underwater: swimming costs 1 extra Boot' : ''].join('');
    const icons = [t.locked ? '🔒' : null, t.boots ? 'foot' : null, ...Array(t.monsters || 0).fill('swords'), swim ? '🌊' : null].filter(Boolean);
    if (t.shortcut) {
      // routed along the side of the map so it never runs under other rooms
      const laneX = t.shortcut === 'left' ? 28 : G.width - 28;
      const pa = { x: a.x + (laneX > a.x ? W / 2 : -W / 2), y: a.y }, pc = { x: c.x + (laneX > c.x ? W / 2 : -W / 2), y: c.y };
      const d = `M${pa.x},${pa.y} L${laneX},${pa.y} L${laneX},${pc.y} L${pc.x},${pc.y}`;
      s += `<path d="${d}" class="tunnel-bg"/><path d="${d}" class="${cls}"><title>Locked shortcut between ${a.name} and ${c.name} — Master Key needed</title></path>`;
      labels.push({ x: laneX, y: (pa.y + pc.y) / 2, icons: ['🔒', '⤴'], w: 48 });
      continue;
    }
    if (t.passage) {
      // a side passage: off the left edge of the map, back in on the right. Each end is a short tunnel
      // to the map's edge, where a portal mark with the passage's letter shows where it comes out.
      const [lo, hi] = a.x < c.x ? [a, c] : [c, a];
      const ends = [[lo, lo.x - W / 2, 52], [hi, hi.x + W / 2, G.width - 52]];
      const title = `<title>Side passage ${esc(t.passage)}: ${esc(lo.name)} ↔ ${esc(hi.name)}, round the edge of the map${t.unknown ? ' (unexplored)' : ''}</title>`;
      for (const [r, x1, x2] of ends) {
        s += `<g class="passage${t.unknown ? ' unknown' : ''}">${title}<line x1="${x1}" y1="${r.y}" x2="${x2}" y2="${r.y}" class="tunnel-bg"/><line x1="${x1}" y1="${r.y}" x2="${x2}" y2="${r.y}" class="tunnel passage"/>`
          + `<circle cx="${x2}" cy="${r.y}" r="14" class="portal"/><text x="${x2}" y="${r.y + 5}" class="portal-label">${esc(t.passage)}</text></g>`;
      }
      continue;
    }
    const p1 = edgePoint(a, c), p2 = edgePoint(c, a);
    s += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" class="tunnel-bg${t.unknown ? ' unknown' : ''}${swim ? ' swim' : ''}"/><line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" class="${cls}${t.unknown ? ' unknown' : ''}" ${t.oneWay ? 'marker-end="url(#arrow)"' : ''}><title>${t.unknown ? 'An unexplored tunnel in the dark' : `${a.name} ↔ ${c.name}`}${t.oneWay ? ' (one way)' : ''}${label ? ' ' + label : ''}</title></line>`;
    // the label's border takes the tunnel's colour
    if (icons.length) labels.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, icons, w: 12 + 18 * icons.length + (icons.includes('foot') ? 6 : 0), cls: t.unknown ? '' : cls.replace('tunnel', '') });
  }
  for (const r of b.rooms) {
    const rs = state.rooms[r.id] || { minorSecrets: [] }; // Darkness: a room never seen has no tokens to show
    const cls = ['room', r.start ? 'start' : ''];
    const m = moves.get(r.id);
    let click = '';
    const pick = mapPick();
    if (pick) {
      const i = pick.findIndex((o) => o.room === r.id);
      if (i >= 0) { cls.push('can-pick', `pick-${pickKind()}`); click = `data-pick="${i}"`; }
    } else if (isMyTurn() && !state.pending) {
      if (teleportMode && tele.has(r.id)) { cls.push('can-teleport'); click = `data-tp="${r.id}"`; }
      else if (!teleportMode && m && m.ok) { cls.push('can-move'); click = `data-mv="${r.id}"`; }
      else if (!teleportMode && tele.has(r.id) && !(m && m.ok)) { cls.push('can-teleport'); click = `data-tp="${r.id}"`; }
    }
    if (mp && mp.room === r.id && mp.status === 'in') cls.push('here');
    const dt = state.dragonToken;
    if (dt?.room === r.id) cls.push('dragon-here');
    else if (dt?.target === r.id) cls.push('dragon-target');
    const info = [];
    if (rs.artifact) info.push(`🏺 ${rs.artifact}`);
    if (rs.majorSecret) info.push('★ Major Secret');
    if (rs.minorSecrets.length) info.push(`×${rs.minorSecrets.length} Minor Secret${rs.minorSecrets.length > 1 ? 's' : ''}`);
    if (rs.monkeyIdols) info.push(`×${rs.monkeyIdols} Idols Left`);
    if (r.crystal) info.push('Crystal Cave');
    if (r.market) info.push('Market');
    if (r.fountain) info.push('Healing Fountain');
    if (r.flooded) info.push('🌊 Flooded');
    if (r.start) info.push('Exit');
    let title = r.unknown ? 'Unexplored: you have not seen this part of the Depths' : r.remembered ? `Last seen: ${r.name} (it may have changed since)` : r.name;
    if (m?.cart) title += m.ok ? ` — ride the mine cart (1 boot, +${m.clank} Clank!)` : ` — ${m.reason}`;
    else if (m) title += m.ok ? ` — move (${m.cost} boot${m.cost > 1 ? 's' : ''}${m.monsters ? `, ${m.swordsUsed} sword(s) used, ${m.damage} damage` : ''})` : ` — ${m.reason}`;
    const rx = r.x - W / 2, ry = r.y - H / 2;
    // a room you can pick for a card (Light, Explosives, a secret next door) looks unlike a move: its own colour,
    // a badge saying what picking it does, and for Light a pool of lantern light around it
    const picking = click.startsWith('data-pick');
    if (picking) title += ` — ${PICK_LOOK[pickKind()].verb}`;
    if (picking && pickKind() === 'light') s += `<ellipse cx="${r.x}" cy="${r.y}" rx="${W * 0.85}" ry="${H * 1.25}" fill="url(#lightPool)" class="light-pool"/>`;
    // Darkness: a room never seen is a dark tile; a remembered one is dimmed, showing what was there when last seen
    if (r.unknown) s += `<g ${click} data-room="${r.id}" class="unexplored"><title>${title}</title><rect x="${rx}" y="${ry}" width="${W}" height="${H}" rx="12" class="${cls.join(' ')} unknown"/><text x="${r.x}" y="${r.y + 12}" class="rname unknown">?</text></g>`;
    else s += `<g ${click} data-room="${r.id}"${r.remembered ? ' class="remembered"' : ''}><title>${title}</title><clipPath id="clip-${r.id}"><rect x="${rx}" y="${ry}" width="${W}" height="${H}" rx="12"/></clipPath>
      <image href="assets/tiles/${art.get(r.id)}.jpg" x="${rx}" y="${ry}" width="${W}" height="${H}" preserveAspectRatio="xMid${tileFor(r) === 'flooded' ? 'YMax' : 'YMid'} slice" clip-path="url(#clip-${r.id})"/>
      ${r.flooded && tileFor(r) !== 'flooded' ? `<image href="assets/tiles/flood-overlay.png" x="${rx}" y="${ry}" width="${W}" height="${H}" preserveAspectRatio="xMidYMax slice" clip-path="url(#clip-${r.id})"/>` : ''}
      <rect x="${rx}" y="${ry}" width="${W}" height="${H}" rx="12" class="${cls.join(' ')}${r.flooded ? ' flooded' : ''}"/>
      <text x="${r.x}" y="${r.y + 6}" class="rname">${esc(r.name)}</text><text x="${r.x}" y="${r.y + 26}" class="rinfo">${info.join('   ')}</text></g>`;
    if (picking) s += `<g class="pick-badge pick-${pickKind()}" pointer-events="none"><circle cx="${r.x}" cy="${ry}" r="15"/>${PICK_LOOK[pickKind()].icon(r.x, ry)}</g>`;
    if (state.dragonToken?.room === r.id) s += `<g class="dragon-token${Date.now() - (walk.stepAt || 0) < 300 ? ' step' : ''}"><title>The dragon is here. It bites thieves it finds for 1 damage, and its attacks hit anyone in this room for double damage.</title><circle cx="${rx + W - 14}" cy="${ry + 4}" r="19"/><image href="assets/dragon.svg" x="${rx + W - 30}" y="${ry - 12}" width="32" height="32"/></g>`;
    const step = state.dragonToken?.path?.indexOf(r.id) ?? -1; // foreseen: a dashed ring on each room of its route
    if (step >= 0) s += `<rect x="${rx - 5}" y="${ry - 5}" width="${W + 10}" height="${H + 10}" rx="16" class="dragon-path${step === 0 ? ' first' : ''}" pointer-events="none"><title>The dragon's path: step ${step + 1} of ${state.dragonToken.path.length}</title></rect>`;
    if (state.dragonToken?.room !== r.id && state.dragonToken?.target === r.id) s += `<g class="dragon-ear"><title>${esc(dragonGoalWhy(state.dragonToken))}: it is heading this way</title><text x="${rx + W - 14}" y="${ry + 10}">👂</text></g>`;
    // playing the dragon: where Clank! was made since your last turn (not by whom)
    const heard = state.dragonToken?.heard?.[r.id];
    if (heard) s += `<g class="dragon-heard" pointer-events="none"><title>You heard ${heard} Clank! here</title><circle cx="${rx + W - 14}" cy="${ry + H - 4}" r="14"/><text x="${rx + W - 14}" y="${ry + H + 1}">🔊${heard}</text></g>`;
    const here = state.players.filter((p) => p.room === r.id && p.status === 'in');
    here.forEach((p, i) => { const cx = rx + 16 + i * 24, cy = ry + 2; const cur = p.id === state.currentPlayer; s += `<g class="pawn-g">${cur ? `<circle cx="${cx}" cy="${cy}" r="11" class="pawn-ring" fill="none" stroke="${COLOR[p.color]}"/>` : ''}<circle cx="${cx}" cy="${cy}" r="11" class="pawn" fill="${COLOR[p.color]}"><title>${esc(p.name)}${cur ? ' (taking their turn)' : ''}</title></circle><text x="${cx}" y="${cy + 4}" class="pawn-l">${esc(p.name[0].toUpperCase())}</text></g>`; });
  }
  // playing the dragon with a scent: the tunnels the thief took, newest brightest, with an arrow to where they went
  const trail = state.dragonToken?.trail || [];
  trail.forEach((tr, i) => {
    const a = room(tr.from), c = room(tr.to);
    if (a?.x == null || c?.x == null) return;
    const p1 = edgePoint(a, c, 4), p2 = edgePoint(c, a, 4), last = i === trail.length - 1;
    s += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" class="scent-trail${last ? ' last' : ''}" marker-end="url(#scentArrow)" style="opacity:${(0.45 + 0.55 * (i + 1) / trail.length).toFixed(2)}" pointer-events="none"><title>The scent leads from ${esc(a.name)} to ${esc(c.name)}</title></line>`;
  });
  // hazard labels last so they sit on top of everything
  for (const l of labels) {
    s += `<rect x="${l.x - l.w / 2}" y="${l.y - 12}" width="${l.w}" height="24" rx="7" class="tlabel-bg ${l.cls || ''}"/>`;
    l.icons.forEach((ic, i) => {
      const cx = l.x + (i - (l.icons.length - 1) / 2) * 18;
      s += ic === 'swords' || ic === 'foot' ? (ic === 'foot' ? `<use href="#ic-foot" x="${cx - 11.5}" y="${l.y - 11.5}" width="23" height="23"/>` : `<use href="#ic-swords" x="${cx - 9}" y="${l.y - 9}" width="18" height="18"/>`) : `<text x="${cx}" y="${l.y + 5}" class="tlabel">${ic}</text>`;
    });
  }
  svg.innerHTML = s;
  svg.classList.toggle('picking', !!mapPick());
  svg.querySelectorAll('[data-mv]').forEach((g) => { g.onclick = () => act({ type: 'move', to: g.dataset.mv }); });
  svg.querySelectorAll('[data-pick]').forEach((g) => { g.onclick = () => { const o = mapPick()?.[Number(g.dataset.pick)]; if (o) act({ type: 'resolve', value: o.value }); }; });
  svg.querySelectorAll('[data-tp]').forEach((g) => { g.onclick = () => { teleportMode = false; act({ type: 'teleport', to: g.dataset.tp }); }; });
  renderHud(moves, tele);
}

// why the dragon is heading for its target room, naming whose noise (or scent) it follows
function dragonGoalWhy(dt) {
  const who = dt.targetBy && state.players.find((x) => x.id === dt.targetBy);
  const name = who ? (who.id === me ? 'your' : `${who.name}'s`) : '';
  if (dt.why === 'scent') return who ? `The dragon follows ${name} scent here` : 'The dragon follows a scent here';
  return who ? `The dragon heard ${name} Clank! in this room` : 'The dragon heard Clank! in this room';
}
// the foreseen route in words (the map rings each of its rooms)
function dragonPathText(dt) {
  if (!dt.path.length) return 'The dragon stays put.';
  return `The dragon's path: ${dt.path.map((id) => esc(room(id)?.name || '?')).join(' → ')}${dt.target && dt.path.at(-1) === dt.target ? '' : ' (then wherever it wanders)'}.`;
}
function renderHud(moves, tele) {
  const mp = myPlayer();
  if (!mp) { // spectating: where everyone is, and where the dragon is going
    const dt = state.dragonToken, cur = state.players.find((x) => x.id === state.currentPlayer);
    const goes = dt?.path && dt.room ? `<div class="m">${dragonPathText(dt)}</div>` : '';
    $('boardHud').innerHTML = `<div class="hud"><div class="k">Spectating</div><div class="v">${cur ? `${esc(cur.name)}'s turn` : 'The heist'}</div>${state.options?.modifiers?.darkness ? '<div class="m">🔦 You see the whole map, dark Depths and all.</div>' : ''}${goes}</div>`;
    return;
  }
  const r = room(mp.room);
  const t = state.turn;
  let h = '';
  if (isDragonP(mp)) {
    const dt = state.dragonToken || {};
    const heard = Object.entries(dt.heard || {});
    const scent = dt.scent ? `<div class="m hunt">👃 You have ${esc(dt.scentName || 'a thief')}'s scent for ${plural(dt.scent.rounds, 'more round')}: the glowing tunnels show where they went.</div>` : '<div class="m">👃 No scent: find a thief to pick one up.</div>';
    const noise = heard.length ? `<div class="m">🔊 Clank! heard in ${heard.map(([id, n]) => `${esc(room(id).name)} (${n})`).join(', ')}</div>` : '<div class="m">🔊 No Clank! heard since your last turn.</div>';
    const sense = dt.sense ? `<div class="m">👁 You sense every thief within ${plural(dt.sense, 'room')} this turn.</div>` : '';
    const lunge = dt.lunges ? `<div class="m">⚡ +${dt.lunges} Move banked for your next turn (dragon attacks).</div>` : '';
    const fury = state.legal?.canFury ? '<div class="m hunt">🔥 No thief is left in the Depths: instead of a card you can breathe fire into a room above (2 damage to each thief there).</div>' : '';
    h += `<div class="hud"><div class="k">You are the dragon in</div><div class="v">${esc(room(dt.room).name || '?')}</div>${scent}${noise}${sense}${lunge}${fury}<div class="m muted">You see the Depths rooms next to you, but thieves only in your own room. The surface is hidden from you: it shows as it was at the start.</div></div>`;
    if (isMyTurn() && !state.pending && t?.dragon) {
      const rows = [...moves.values()].map((m) => `<div class="r ${m.ok ? '' : 'dim'}"><b>${esc(room(m.to).name)}</b><span>${m.ok ? '1 Move' : m.reason}</span></div>`).join('');
      h += `<div class="hud tunnels"><div class="k">${t.moves ? `${plural(t.moves, 'Move')} left` : 'No Moves left'}${t.played ? '' : ' · play a card'}</div>${rows}</div>`;
    } else if (state.pending && state.pending.pid !== me) h += `<div class="hud"><div class="m">${esc(state.players.find((p) => p.id === state.pending.pid)?.name)} is deciding…</div></div>`;
    $('boardHud').innerHTML = h;
    return;
  }
  if (mp.status === 'in') {
    const feats = [r.crystal ? '💎 Crystal cave' : '', r.market ? '🛒 Market' : '', r.fountain ? '⛲ Fountain' : '', r.flooded ? '🌊 Flooded' : '', r.depths ? 'in the Depths' : '', r.start ? 'outside the dungeon' : ''].filter(Boolean).join(' · ');
    const dt = state.dragonToken;
    const scent = dt?.scent?.pid === me && dt.room !== mp.room ? `<div class="m hunt">🐉 The dragon has your scent: it can follow you for ${plural(dt.scent.rounds, 'more round')} even if you stay quiet. The surface is safe.</div>` : '';
    const coming = dt && dt.room !== mp.room && dt.target === mp.room ? `<div class="m hunt">🐉 ${esc(dragonGoalWhy(dt))}: it is heading here.</div>` : '';
    const seen = dt?.path ? `<div class="m">${dragonPathText(dt)}</div>` : '';
    const hunt = !dt ? '' : dt.room === mp.room ? `<div class="m hunt">🐉 The dragon is in this room: its attacks hit you for double damage. Get away!${isMyTurn() && t?.fleeBoots ? ` (+${t.fleeBoots} Boot this turn to flee)` : ''}</div>`
      : (b => b.tunnels.some((tn) => !tn.collapsed && !tn.cart && ((tn.from === mp.room && tn.to === dt.room) || (tn.to === mp.room && tn.from === dt.room))))(state.board) ? '<div class="m hunt near">🐉 The dragon is in the next room. Keep quiet.</div>' : '';
    const air = isMyTurn() && t?.noAir ? `<div class="m air">🫧 Out of air: reach a dry room this turn${t.flags.waterBreathing ? ' (or not: you can breathe underwater)' : ' or take 1 damage'}</div>` : '';
    h += `<div class="hud"><div class="k">You are in</div><div class="v">${esc(r.name)}</div>${feats ? `<div class="m">${feats}</div>` : ''}${hunt}${coming}${scent}${seen}${air}</div>`;
  }
  if (isMyTurn() && !state.pending) {
    const exhausted = t.enteredCrystalCave && !t.flags.ignoreCrystalCaves;
    const rows = [...moves.values()].map((m) => `<div class="r ${m.ok ? '' : 'dim'}"><b>${m.shortcut ? '⤴ ' : ''}${m.passage ? '🌀 ' : ''}${m.dig !== undefined ? '⛏ ' : ''}${m.cart ? '🛤 ' : ''}${m.swim ? '🌊 ' : ''}${state.dragonToken?.room === m.to ? '🐉 ' : ''}${room(m.to).name}</b><span>${m.ok ? `${m.cost}👢${m.damage ? ` ${m.damage}💔` : ''}${m.monsters && !m.damage ? ' ⚔' : ''}${m.shortcut ? ' shortcut' : ''}${m.passage ? ' side passage' : ''}${m.dig !== undefined ? ' dig' : ''}${m.cart ? ` cart · +${m.clank} Clank!` : ''}${m.swim ? ' swim' : ''}` : exhausted ? '' : `${m.reason}${m.swim ? ' (swim)' : ''}`}</span></div>`).join('');
    const tp = tele.size ? `<div class="m">✨ ${tele.size} room${tele.size > 1 ? 's' : ''} by teleport</div>` : '';
    h += `<div class="hud tunnels"><div class="k">${exhausted ? 'Exhausted — no more boots' : 'Tunnels from here'}</div>${rows}${tp}</div>`;
  } else if (state.pending && state.pending.pid !== me) {
    h += `<div class="hud"><div class="m">${esc(state.players.find((p) => p.id === state.pending.pid)?.name)} is deciding…</div></div>`;
  }
  $('boardHud').innerHTML = h;
}

function renderRow() {
  const L = state.legal;
  $('deckInfo').textContent = `(${state.dungeonDeckCount} in deck)`;
  renderDeckList();
  $('dungeonRow').innerHTML = state.dungeonRow.map((c, i) => {
    if (!c) return '<div class="card empty"></div>';
    const d = cdef(c);
    const disc = (state.turn?.gemDiscount && d.tags.includes('gem')) ? Math.max(0, d.cost - state.turn.gemDiscount) : undefined;
    return cardHTML(d, { cost: disc, ...cardAction(d, i, L) });
  }).join('');
  wireButtons($('dungeonRow'));
}

function renderReserve() {
  const L = state.legal;
  const ids = ['mercenary', 'explore', 'secret_tome', 'goblin'];
  $('reserve').innerHTML = ids.map((id) => {
    const d = cdef(id);
    const count = id === 'goblin' ? null : state.reserve[id];
    return cardHTML(d, { count, ...cardAction(d, id, L) });
  }).join('');
  wireButtons($('reserve'));
}

// What clicking a Dungeon Row / Reserve card does on your turn: buy it, use it (devices) or fight it.
// The card gets a highlighted border instead of a button.
function cardAction(d, slot, L) {
  if (!isMyTurn() || state.pending || !L) return {};
  const fight = slot === 'goblin' ? L.canFightGoblin : d.kind === 'monster' && L.fightable.includes(slot);
  if (fight) return { cls: 'can-fight', attrs: `data-fight="${slot}"` };
  const buy = typeof slot === 'number' ? d.kind !== 'monster' && L.acquirable.includes(slot) : L.reserveBuy.includes(slot);
  if (buy) return { cls: d.kind === 'device' ? 'can-use' : 'can-buy', attrs: `data-acq="${slot}"` };
  return {};
}
function wireButtons(root) {
  root.querySelectorAll('[data-fight]').forEach((el) => { el.onclick = () => { cardFx(el, 'slain'); act({ type: 'fight', slot: el.dataset.fight === 'goblin' ? 'goblin' : Number(el.dataset.fight) }); }; });
  root.querySelectorAll('[data-acq]').forEach((el) => {
    el.onclick = () => {
      if (el.classList.contains('can-use')) cardFx(el, 'used'); else flyToDiscard(el);
      act({ type: 'acquire', slot: /^\d+$/.test(el.dataset.acq) ? Number(el.dataset.acq) : el.dataset.acq });
    };
  });
}

// ---------- card animations ----------
// a copy of the card lifted off the page, so the animation survives the re-render that follows
function ghost(el) {
  const r = el.getBoundingClientRect(), g = el.cloneNode(true);
  g.classList.remove('can-buy', 'can-use', 'can-fight');
  g.removeAttribute('title');
  Object.assign(g.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: 0, zIndex: 80, pointerEvents: 'none' });
  document.body.append(g);
  return { g, r };
}
// bought cards fly into your discard pile (played cards into the play pile), which bumps when they land
let flying = 0;
const lastPlayCount = { pid: null, n: 0 };
const flyToDiscard = (el) => flyTo(el, 'pileDiscard', 650);
function flyTo(el, targetId, ms, delay = 0, hold = true) {
  const target = $(targetId);
  if (!el || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { g, r } = ghost(el), t = target.getBoundingClientRect();
  if (hold) holdFor(ms + delay);
  flying++;
  const dx = t.left + t.width / 2 - (r.left + r.width / 2), dy = t.top + t.height / 2 - (r.top + r.height / 2), sc = t.width / r.width;
  g.animate([
    { transform: 'none', offset: 0 },
    { transform: 'translate(0, -18px) scale(1.06) rotate(-2deg)', offset: 0.18 },
    { transform: `translate(${dx}px, ${dy}px) scale(${sc}) rotate(8deg)`, opacity: 0.9, offset: 1 },
  ], { duration: ms, delay, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'backwards' }).onfinish = () => {
    g.remove(); flying--;
    setTimeout(() => $(targetId)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }), 30);
  };
}
// playing a card: it leaves your hand at once (the rest close up) while a copy flies to the play pile.
// Updates are not held back for this, so quick plays in a row stay snappy; cards on their way out
// are left out of the hand until the server confirms (or 3s pass, e.g. if the play was refused).
const leaving = new Map(); // uid -> time it left the hand
function playOut(wrap, delay = 0, close = true) {
  const card = wrap.querySelector('.card');
  leaving.set(wrap.dataset.uid, Date.now());
  flyTo(card, 'pilePlay', 420, delay, false);
  wrap.style.visibility = 'hidden';
  wrap.style.pointerEvents = 'none';
  if (!close || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const w = wrap.getBoundingClientRect().width, gap = parseFloat(getComputedStyle(wrap.parentElement).columnGap) || 0;
  wrap.animate([{ width: `${w}px`, marginRight: '0px' }, { width: '0px', marginRight: `${-gap}px` }], { duration: 220, easing: 'ease-in-out', fill: 'forwards' });
}
// reshuffle: a few cards lift off the discard pile, flip face down and drop onto the deck, which then riffles
function reshuffleFx() {
  const from = $('pileDiscard')?.getBoundingClientRect(), to = $('pileDeck')?.getBoundingClientRect();
  if (!from || !to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  holdFor(900);
  const dx = to.left - from.left, dy = to.top - from.top;
  for (let i = 0; i < 5; i++) {
    const g = document.createElement('span');
    g.className = 'pcard back';
    g.innerHTML = '<img src="assets/dragon.svg" alt="">';
    Object.assign(g.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, zIndex: 80, pointerEvents: 'none' });
    document.body.append(g);
    g.animate([
      { transform: 'translate(0,0) rotateY(180deg)', opacity: 0 },
      { transform: 'translate(0,-22px) rotateY(90deg)', opacity: 1, offset: 0.3 },
      { transform: `translate(${dx}px, ${dy - 10}px) rotateY(0deg) rotate(${(i - 2) * 6}deg)`, offset: 0.8 },
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 1 },
    ], { duration: 620, delay: i * 70, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'backwards' }).onfinish = () => g.remove();
  }
  setTimeout(() => $('pileDeck')?.querySelector('.pcard')?.animate([
    { transform: 'none' }, { transform: 'translateX(-4px) rotate(-4deg)' }, { transform: 'translateX(4px) rotate(4deg)' }, { transform: 'translateX(-2px) rotate(-2deg)' }, { transform: 'none' },
  ], { duration: 360, easing: 'ease-in-out' }), 620 + 4 * 70);
}

// fights: a red flash and the card drops away; devices: a purple flare
function cardFx(el, kind) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { g } = ghost(el);
  g.classList.add(`fx-${kind}`);
  const frames = kind === 'slain'
    ? [{ transform: 'none', filter: 'none' }, { transform: 'translateX(-5px) rotate(-2deg)', filter: 'brightness(1.6) saturate(2) hue-rotate(-20deg)', offset: 0.2 }, { transform: 'translateX(5px) rotate(2deg)', offset: 0.35 }, { transform: 'translateY(30px) scale(.85) rotate(6deg)', opacity: 0 }]
    : [{ transform: 'none', filter: 'none' }, { transform: 'scale(1.08)', filter: 'brightness(1.5) drop-shadow(0 0 14px #b07cf0)', offset: 0.3 }, { transform: 'scale(1.15)', opacity: 0 }];
  g.animate(frames, { duration: 600, easing: 'ease-out' }).onfinish = () => g.remove();
}

function renderMarket() {
  const L = state.legal;
  const m = state.market;
  const items = [
    ['masterKey', '🔑 Master Key', `${m.masterKey} left · 5 pts · opens locks`],
    ['backpack', '🎒 Backpack', `${m.backpack} left · 5 pts · carry +1 artifact`],
    ['crown', '👑 Crown', m.crowns.length ? `next: ${m.crowns[0]} pts (${m.crowns.join('/')})` : 'none left'],
  ];
  $('market').innerHTML = items.map(([k, n, d]) => `<div class="mk"><b>${n}</b><span class="muted">${d}</span>${isMyTurn() && L?.canBuy.includes(k) ? `<button data-buy="${k}">Buy (7g)</button>` : ''}</div>`).join('');
  $('market').querySelectorAll('[data-buy]').forEach((b) => { b.onclick = () => act({ type: 'buy', item: b.dataset.buy }); });
}

function renderLog() {
  const el = $('log');
  // follow new entries only when already at (or near) the bottom, so reading back is not interrupted
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  el.innerHTML = state.logs.map((l) => `<div class="${l.t.startsWith('DRAGON ATTACK') ? 'attack' : l.t.startsWith('—') ? 'turn' : ''}">${esc(l.t)}</div>`).join('');
  if (atBottom) el.scrollTop = el.scrollHeight;
}

// Cards whose uid we have not drawn before get an entrance animation.
const seenUids = { hand: new Set(), playArea: new Set() };
function animateNew(container, key) {
  const fresh = [...container.querySelectorAll('[data-uid]')].filter((el) => !seenUids[key].has(el.dataset.uid));
  fresh.forEach((el, i) => { el.classList.add(key === 'hand' ? 'deal' : 'slam'); el.style.animationDelay = `${i * 70}ms`; });
  seenUids[key] = new Set([...container.querySelectorAll('[data-uid]')].map((el) => el.dataset.uid));
}
let viewOwn = false, lastCurrent = null, lingerUntil = 0;
const lastShuffles = {};
function renderMe() {
  const p = myPlayer();
  const t = state.turn;
  const mine = isMyTurn();
  const cur = state.players.find((x) => x.id === state.currentPlayer);
  if (state.currentPlayer !== lastCurrent) {
    // your turn just ended: keep your own cards on screen briefly (new hand, any reshuffle) before following the next player
    if (lastCurrent === me && state.phase === 'playing') { lingerUntil = Date.now() + 1600; setTimeout(() => { if (state) render(); }, 1650); }
    viewOwn = false; lastCurrent = state.currentPlayer;
  }
  const lingering = Date.now() < lingerUntil;
  // not your turn: spectate whoever is playing (toggle back to your own hand any time)
  const spectator = !!state.spectator;
  const watching = spectator ? !!cur && state.phase === 'playing' : !mine && state.phase === 'playing' && cur && cur.id !== me && !viewOwn && !lingering;
  const v = watching ? cur : p || cur || state.players[0];
  let status;
  const dragonMe = isDragonP(p);
  if (spectator) status = state.phase === 'ended' ? 'The heist is over.' : `Spectating · ${cur?.name ?? '…'}'s turn${state.pending ? ` — deciding: ${state.pending.title}` : ''}`;
  else if (dragonMe && mine) status = state.pending ? 'Make your choice…' : state.legal?.canFury ? 'Nobody left in the Depths — breathe fire into the keep, or play a card' : !t.played && p.hand.length ? 'Your turn, dragon — play a card and hunt' : t.moves ? `Move through the Depths (${plural(t.moves, 'Move')} left)` : 'End your turn';
  else if (dragonMe && state.phase === 'ended') status = 'The heist is over.';
  else if (dragonMe && state.phase === 'playing' && !watching) status = `You are the dragon · ${cur?.name ?? '…'} is playing`;
  else if (watching) status = `Watching ${cur.name}${state.pending ? ` — deciding: ${state.pending.title}` : ''}`;
  else if (p.status === 'escaped' && mine) status = `You escaped${p.mastery ? ' with a Mastery token' : ''}! Spend what you have left, then end your turn.`;
  else if (p.status !== 'in') status = p.status === 'escaped' ? `You escaped${p.mastery ? ' with a Mastery token' : ''}! Waiting for the others…` : p.koRescued ? 'You were knocked out but rescued — your loot counts.' : 'You were knocked out in the dungeon. Better luck next heist.';
  else if (mine) status = state.pending ? 'Make your choice…' : p.hand.length ? 'Your turn — play your cards' : 'Spend your skill, swords and boots';
  else if (state.phase === 'ended') status = 'The heist is over.';
  else status = `Your next hand · ${cur?.name ?? '…'} is playing`;
  $('status').textContent = status;
  $('status').className = mine ? 'yours' : watching ? 'watching' : '';
  $('me').classList.toggle('spectating', !!watching);
  $('me').style.setProperty('--who', COLOR[v.color]);
  const res = (mine || watching) && t ? t : { skill: 0, swords: 0, boots: 0, teleports: 0 };
  const dragonView = isDragonP(v);
  // what you have this turn (gone when it ends), then what you keep: a divider between the two
  const pill = (key, val, name, tip, extra = '') => `<div class="res res-${key} ${val === 0 ? 'zero' : ''} ${extra}" tabindex="0" aria-label="${name} ${val}. ${esc(tip.replace(/<[^>]+>/g, ''))}"><span class="res-ic">${RES_ICON[key]}</span><b>${val}</b><small>${name}</small><span class="res-tip" role="tooltip"><b>${name}</b>${tip}</span></div>`;
  const TURN = '<em>Resets to 0 when your turn ends.</em>';
  if (dragonView) $('resources').innerHTML = pill('boots', (mine || watching) && t?.dragon ? t.moves : 0, 'Moves', 'Each Move takes the dragon through one tunnel in the Depths. Finding a thief ends your movement. <em>Resets when your turn ends.</em>')
    + pill('skill', (mine || watching) && t?.dragon ? (t.played ? 0 : 1) : 1, 'Card', 'You may play one card from your hand each turn. The rest are discarded at the end of your turn, and you draw 3.');
  else $('resources').innerHTML = pill('skill', res.skill, 'Skill', `Buy cards from the Dungeon Row and the Reserve. ${TURN}`)
    + pill('swords', res.swords, 'Swords', `Fight monsters in the Dungeon Row, and get past monsters in tunnels unhurt (1 Sword each). ${TURN}`)
    + pill('boots', res.boots, 'Boots', `Move through tunnels: 1 Boot each, 1 more for footprints ${FOOT_ICON} or a swim 🌊. ${TURN}`)
    + ((res.teleports || 0) ? pill('teleport', res.teleports, 'Teleport', `Jump to a room next to yours, ignoring what is in the tunnel. ${TURN}`) : '')
    + ((mine || watching) && t?.negativeClank ? pill('clank', -t.negativeClank, 'Clank!', `Cancels Clank! you would make later this turn. ${TURN}`) : '')
    + ((mine || watching) && t?.enteredCrystalCave && !t.flags.ignoreCrystalCaves ? pill('crystal', '✕', 'Exhausted', 'You entered a Crystal Cave, so you cannot move again this turn.') : '')
    + '<span class="res-sep" aria-hidden="true"></span>'
    + pill('gold', v.gold, 'Gold', '<em>Kept all game.</em> Spend 7 at a Market for a Master Key, Backpack or Crown. Each Gold you hold is 1 point at the end.')
    + pill('health', 10 - v.damage, 'Health', `<em>Kept all game.</em> Each damage takes 1 away. At 0 you are knocked out. Fountains, potions and some cards heal.`, v.damage >= 7 ? 'low' : '');
  let a = '';
  if (mine && !state.pending && dragonMe) {
    for (const d of state.legal?.deferred || []) a += `<button class="resume" data-resume="${d.i}" title="Return to this postponed choice">↩ ${esc(d.title)}</button>`;
    if (state.legal?.canFury) a += `<button id="furyBtn" class="primary" title="No thief is left in the Depths. Instead of playing a card, breathe fire up into a surface room you pick: each thief there takes 2 damage. You cannot see who is up there.">🔥 Fury: breathe fire</button>`;
    a += `<button id="endTurn" class="${state.legal?.hasAction ? '' : 'primary'}">End turn</button>`;
  } else if (mine && !state.pending) {
    const L = state.legal;
    if (p.hand.length) a += `<button id="playAll" class="primary">Play all cards</button>`;
    if (L?.canTakeArtifact) a += `<button id="takeArt" class="primary">Take Artifact (${state.rooms[p.room].artifact})</button>`;
    if (t.teleports > 0 && p.status === 'in') a += `<button id="tpMode" ${teleportMode ? 'class="primary"' : ''}>${teleportMode ? 'Cancel teleport' : `Teleport (${t.teleports})`}</button>`;
    for (const d of L?.deferred || []) a += `<button class="resume" data-resume="${d.i}" title="Return to this postponed choice">↩ ${esc(d.title)}</button>`;
    a += `<button id="endTurn" class="${!p.hand.length && !L?.hasAction ? 'primary' : ''}" ${p.hand.length ? `disabled title="Play every card in your hand before ending your turn"` : `title="${esc(endTurnTip(endTurnLeft(p, t, L)))}"`}>End turn${p.hand.length ? ` (play ${p.hand.length} more)` : ''}</button>`;
  } else if (!mine && state.phase === 'playing' && cur && cur.id !== me) {
    a += `<button id="viewToggle">${watching ? '✋ Show my hand' : `👁 Watch ${esc(cur.name)}`}</button>`;
  }
  // top bar: the host can call a vote to end the game early; spectators can stop watching
  $('callEnd').classList.toggle('hidden', !(state.phase === 'playing' && !spectator && state.host === me && !state.endVote));
  $('leaveWatch').classList.toggle('hidden', !(spectator && state.phase === 'playing'));
  if (state.phase === 'ended') a += `<button id="showResults" class="primary">📜 Results</button><button id="leaveEnded">Back to the tavern</button>`;
  $('actions').innerHTML = a;
  $('actions').querySelectorAll('[data-resume]').forEach((b) => { b.onclick = () => act({ type: 'resume', index: Number(b.dataset.resume) }); });
  if ($('playAll')) $('playAll').onclick = () => { [...$('hand').querySelectorAll('[data-play]')].forEach((d, i) => playOut(d, i * 70, false)); act({ type: 'playAll' }); };
  if ($('furyBtn')) $('furyBtn').onclick = () => act({ type: 'fury' });
  if ($('takeArt')) $('takeArt').onclick = () => act({ type: 'takeArtifact' });
  if ($('tpMode')) $('tpMode').onclick = () => { teleportMode = !teleportMode; render(); };
  if ($('viewToggle')) $('viewToggle').onclick = () => { viewOwn = !viewOwn; render(); };
  if ($('showResults')) $('showResults').onclick = () => { resultsDismissed = false; render(); };
  if ($('leaveEnded')) $('leaveEnded').onclick = leaveGame;
  $('leaveWatch').onclick = leaveGame;
  $('callEnd').onclick = async () => {
    const people = state.players.filter((x) => !x.bot && x.connected).length;
    if (!await askConfirm(people > 1 ? 'Call a vote to end the game now? It ends if more than half of the players agree. Thieves still in the dungeon score as if they got out now.' : 'End the game now? Thieves still in the dungeon score as if they got out now.', { ok: people > 1 ? 'Call the vote' : 'End the game', danger: true })) return;
    send({ type: 'endVote', vote: 'call' });
  };
  if ($('endTurn')) $('endTurn').onclick = async () => {
    if (dragonMe) { if (state.legal?.hasAction && !await askConfirm(t?.played ? 'End your turn with Moves left?' : 'End your turn without playing a card?', { ok: 'End turn' })) return; return act({ type: 'endTurn' }); }
    if (p.hand.length) return;
    const warn = endTurnLeft(p, state.turn, state.legal).filter((x) => x.warn);
    if (warn.length && !await askConfirm('End your turn now? You can still:\n• ' + warn.map((x) => x.text).join('\n• '), { ok: 'End turn', cancel: 'Keep playing' })) return;
    act({ type: 'endTurn' });
  };
  const who = watching ? `${esc(cur.name)}'s` : 'Your';
  document.querySelector('.hand-zone h4').innerHTML = `${who} hand`;
  document.querySelector('.loot-zone h4').innerHTML = dragonView ? 'The hunt' : `${who} loot`;
  document.querySelector('.pile-zone h4').innerHTML = `${who} cards`;
  // switching between your hand and someone else's should deal the new hand in
  if ($('hand').dataset.viewing !== v.id) { seenUids.hand = new Set(); seenUids.playArea = new Set(); $('hand').dataset.viewing = v.id; }
  const now = Date.now();
  for (const [uid, t] of leaving) if (now - t > 3000 || !(v.hand || []).some((c) => c.uid === uid)) leaving.delete(uid);
  const hand = (v.hand || []).filter((c) => !(mine && leaving.has(c.uid)));
  const canPlay = mine && !state.pending && !(dragonMe && t?.played);
  $('hand').innerHTML = hand.map((c) => `<div data-play="${c.uid}" data-uid="${c.uid}">${cardHTML(cdef(c), { playable: canPlay })}</div>`).join('')
    || `<span class="muted">${watching && isDragonP(cur) ? 'The dragon keeps its cards hidden.' : mine ? 'All cards played — spend your resources, then end your turn.' : watching ? `${esc(cur.name)} has played every card.` : 'Waiting for your next hand.'}</span>`;
  if (canPlay) $('hand').querySelectorAll('[data-play]').forEach((d) => { d.onclick = () => { if (state.pending || leaving.has(d.dataset.uid)) return; playOut(d); act({ type: 'play', uid: d.dataset.play }); }; });
  animateNew($('hand'), 'hand');
  // loot: one row per thing held, with its points, then gold, card points and the total
  const rows = [];
  const row = (name, pts, extra = '', title = '') => rows.push(`<tr${title ? ` title="${esc(title)}"` : ''}><td>${name}${extra}</td><td>${pts}</td></tr>`);
  for (const x of v.artifacts) row('🏺 Artifact', x);
  for (const s of v.secrets) { const d = sdef(s.id); row(`${secretIcon(s.id)} ${esc(d.name)}`, d.points || (d.gold ? `${d.gold}<small>g</small>` : '—'), d.use === 'held' && mine && !state.pending ? ` <button data-use="${s.uid}">Use</button>` : '', d.text); }
  if (v.monkeyIdols) row(`🐒 Monkey Idol <small>×${v.monkeyIdols}</small>`, v.monkeyIdols * 5);
  if (v.items.masterKey) row(`🔑 Master Key${v.items.masterKey > 1 ? ` <small>×${v.items.masterKey}</small>` : ''}`, v.items.masterKey * 5);
  if (v.items.backpack) row(`🎒 Backpack${v.items.backpack > 1 ? ` <small>×${v.items.backpack}</small>` : ''}`, v.items.backpack * 5);
  for (const c of v.items.crowns) row('👑 Crown', c);
  if (v.mastery) row('🏅 Mastery', 20);
  const b = v.scoreBreakdown;
  const extras = b ? `<tr class="ls"><td>Gold</td><td>${v.gold}</td></tr><tr class="ls"><td>Card points</td><td>${b.cards + b.bonus}</td></tr>` : '';
  const total = v.score != null ? `<tfoot><tr><td>Total <small>if out now</small></td><td>${v.score}</td></tr></tfoot>` : '';
  if (dragonView) { // the dragon carries no loot: what it is up to instead
    const thieves = state.players.filter((x) => !isDragonP(x));
    const lost = thieves.filter((x) => x.status === 'ko' && !x.koRescued).length, out = thieves.filter((x) => x.status === 'escaped' || x.koRescued).length;
    $('tokens').innerHTML = `<table class="lootsheet"><tbody><tr><td>🐉 Thieves lost</td><td>${lost}</td></tr><tr><td>🏃 Thieves out</td><td>${out}</td></tr><tr><td>Still inside</td><td>${thieves.length - lost - out}</td></tr></tbody><tfoot><tr><td>To win: lose</td><td>${Math.ceil(thieves.length / 2)}</td></tr></tfoot></table>`;
  } else $('tokens').innerHTML = `<table class="lootsheet"><tbody>${rows.join('') || '<tr class="none"><td colspan="2">No loot yet</td></tr>'}${extras}</tbody>${total}</table>`;
  const top = v.discard.length ? cdef(v.discard[v.discard.length - 1]) : null;
  const lastPlayed = v.playArea.length ? cdef(v.playArea[v.playArea.length - 1]) : null;
  const faceCls = (d) => `face ${d.reserve ? 'reserve' : d.kind}${d.tags.includes('gem') ? ' gem' : ''}`;
  const piles = `<div class="piles">
    <button class="pile" id="pilePlay" title="Play area: ${plural(v.playArea.length, 'card')} played this turn. Click to see them."><span class="pcard ${lastPlayed ? faceCls(lastPlayed) : 'empty'}">${lastPlayed ? `<i>${esc(lastPlayed.name)}</i>` : ''}</span><span class="pl-l">Played <b>${v.playArea.length}</b></span></button>
    <button class="pile" id="pileDeck" title="Deck: ${plural(v.deckCount, 'card')}. Click to see them (alphabetical)."><span class="pcard back"><img src="assets/dragon.svg" alt=""></span><span class="pl-l">Deck <b>${v.deckCount}</b></span></button>
    <button class="pile" id="pileDiscard" title="Discard pile: ${plural(v.discard.length, 'card')}. Click to see them (newest first)."><span class="pcard ${top ? `face ${top.reserve ? 'reserve' : top.kind}${top.tags.includes('gem') ? ' gem' : ''}` : 'empty'}">${top ? `<i>${esc(top.name)}</i>` : ''}</span><span class="pl-l">Discard <b>${v.discard.length}</b></span></button>
    ${v.trashedCount ? `<button class="pile trash" id="pileTrash" title="${plural(v.trashedCount, 'card')} trashed (removed from the game). Click to see them."><span>Trashed <b>${v.trashedCount}</b></span></button>` : ''}
  </div>`;
  $('piles').innerHTML = piles;
  $('pilePlay').onclick = () => showPile(v, 'played');
  $('pileDeck').onclick = () => showPile(v, 'deck');
  $('pileDiscard').onclick = () => showPile(v, 'discard');
  if ($('pileTrash')) $('pileTrash').onclick = () => showPile(v, 'trashed');
  // someone else's card landed in the play area while we watch: bump the pile
  if (lastPlayCount.pid === v.id && v.playArea.length > lastPlayCount.n && !(mine && flying)) $('pilePlay').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
  lastPlayCount.pid = v.id; lastPlayCount.n = v.playArea.length;
  // the discard pile was shuffled into the deck since we last looked: animate it
  if (lastShuffles[v.id] !== undefined && v.shuffles > lastShuffles[v.id]) reshuffleFx();
  for (const x of state.players) lastShuffles[x.id] = x.shuffles;
  $('tokens').querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => act({ type: 'useSecret', uid: b.dataset.use }); });
}
// how each kind of room pick looks on the map: a badge icon (drawn centred on x, y) and what a click does
const PICK_LOOK = {
  light: { verb: 'shine your light here', icon: (x, y) => `<path d="M${x},${y - 9} C${x + 6},${y - 2} ${x + 6},${y + 3} ${x + 3},${y + 7} C${x + 1},${y + 9} ${x - 1},${y + 9} ${x - 3},${y + 7} C${x - 6},${y + 3} ${x - 5},${y - 2} ${x},${y - 9} Z" fill="#ffcf5a"/><path d="M${x},${y - 1} C${x + 3},${y + 2} ${x + 2},${y + 6} ${x},${y + 7} C${x - 2},${y + 6} ${x - 3},${y + 2} ${x},${y - 1} Z" fill="#fff6d2"/>` },
  blastFrom: { verb: 'pick this room: then a room next to it, and the tunnel between them caves in', icon: (x, y) => PICK_LOOK.blast.icon(x, y) },
  blast: { verb: 'bring down the tunnel to here', icon: (x, y) => `<polygon points="${Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8, d = i % 2 ? 4.5 : 10; return `${(x + d * Math.sin(a)).toFixed(1)},${(y - d * Math.cos(a)).toFixed(1)}`; }).join(' ')}" fill="#ff8a3c" stroke="#ffe08a" stroke-width="1"/>` },
  fire: { verb: 'breathe fire here', icon: (x, y) => `<text x="${x}" y="${y + 6}" text-anchor="middle" font-size="16">🔥</text>` },
  fly: { verb: 'fly here', icon: (x, y) => `<text x="${x}" y="${y + 6}" text-anchor="middle" font-size="16">🪽</text>` },
  room: { verb: 'take a secret from here', icon: (x, y) => `<polygon points="${Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5, d = i % 2 ? 4 : 9.5; return `${(x + d * Math.sin(a)).toFixed(1)},${(y - d * Math.cos(a)).toFixed(1)}`; }).join(' ')}" fill="#d6b4ff"/>` },
};
function pickKind() { return PICK_LOOK[state?.pending?.kind] ? state.pending.kind : 'room'; }
// A choice of rooms (Light, Explosives, a secret next door): picked by clicking the map, not from a list.
function mapPick() {
  const pr = state?.pending;
  return pr && pr.pid === me && pr.options?.length && pr.options.every((o) => o.room) ? pr.options : null;
}
function renderPrompt() {
  const pr = state.pending;
  if (!pr || pr.pid !== me || !pr.options) { $('prompt').classList.add('hidden'); $('prompt').classList.remove('mappick'); return; }
  $('prompt').classList.remove('hidden');
  const onMap = !!mapPick();
  $('prompt').classList.toggle('mappick', onMap);
  if (onMap) {
    $('promptTitle').innerHTML = `<span>${pr.title}</span>${isMyTurn() ? '<button id="deferBtn" class="defer" title="Close this and come back to it later this turn">✕ Decide later</button>' : ''}`;
    $('promptOptions').innerHTML = '<p class="pick-hint">Click a glowing room on the map.</p>';
    if ($('deferBtn')) $('deferBtn').onclick = () => act({ type: 'defer' });
    if (!renderPrompt.shownMap) showTab('map');
    renderPrompt.shownMap = true;
    return;
  }
  renderPrompt.shownMap = false;
  $('promptTitle').innerHTML = `<span>${pr.title}</span>${isMyTurn() ? '<button id="deferBtn" class="defer" title="Close this and come back to it later this turn">✕ Decide later</button>' : ''}`;
  $('promptOptions').innerHTML = pr.options.map((o, i) => o.card ? `<div data-opt="${i}">${cardHTML(o.card, { playable: true })}</div>` : `<button class="opt" data-opt="${i}">${esc(o.label)}</button>`).join('');
  $('promptOptions').querySelectorAll('[data-opt]').forEach((el) => { el.onclick = () => act({ type: 'resolve', value: pr.options[Number(el.dataset.opt)].value }); });
  if ($('deferBtn')) $('deferBtn').onclick = () => act({ type: 'defer' });
}

// the vote to end the game early: a ballot for each voter, the tally for everyone else
function renderEndVote() {
  const v = state.phase === 'playing' ? state.endVote : null;
  const el = $('endVote');
  if (!v) { el.classList.add('hidden'); return; }
  const name = (id) => esc(state.players.find((p) => p.id === id)?.name ?? '?');
  const need = Math.floor(v.voters.length / 2) + 1;
  const mine = v.yes.includes(me) ? 'yes' : v.no.includes(me) ? 'no' : null;
  const canVote = v.voters.includes(me);
  el.innerHTML = `<b>${v.by === me ? 'You call' : `${name(v.by)} calls`} a vote to end the game now</b>
    <p>It ends if ${need} of ${v.voters.length} agree. Thieves still in the dungeon would score as if they got out now.</p>
    <p class="tally">✔ ${v.yes.map(name).join(', ') || '—'} &nbsp;·&nbsp; ✘ ${v.no.map(name).join(', ') || '—'}</p>
    <div class="ev-btns">${canVote ? `<button class="${mine === 'yes' ? 'primary' : ''}" data-ev="yes">End it</button><button class="${mine === 'no' ? 'primary' : ''}" data-ev="no">Keep playing</button>` : ''}${v.by === me ? '<button data-ev="cancel">Withdraw</button>' : ''}</div>`;
  el.classList.remove('hidden');
  el.querySelectorAll('[data-ev]').forEach((b) => { b.onclick = () => send({ type: 'endVote', vote: b.dataset.ev }); });
}

function renderResults() {
  if (state.phase !== 'ended' || !state.results || resultsDismissed) { $('results').classList.add('hidden'); return; }
  $('results').classList.remove('hidden');
  const rows = state.results.map((r, i) => {
    if (r.dragon) return `<tr class="dragon-row"><td style="color:${COLOR[r.color]}">${r.won ? '🏆 ' : ''}🐉 ${esc(r.name)}</td><td colspan="7">${r.won ? 'The dragon wins' : 'The dragon loses'}: the thieves averaged ${r.avg} points (it needed under ${r.need}); ${r.lost} of ${r.of} lost</td><th>${r.won ? 'Won' : '—'}</th></tr>`;
    const b = r.breakdown;
    return `<tr><td style="color:${COLOR[r.color]}">${i === 0 && r.total != null ? '🏆 ' : ''}${esc(r.name)}</td><td>${r.survived ? '' : 'lost'}</td><td>${b.artifacts}</td><td>${b.secrets + b.monkeyIdols}</td><td>${b.items}</td><td>${b.gold}</td><td>${b.cards + b.bonus}</td><td>${b.mastery}</td><th>${r.total ?? '—'}</th></tr>`;
  }).join('');
  $('resultsBody').innerHTML = `<table class="score"><tr><th>Player</th><th></th><th>Artifact</th><th>Secrets/Idols</th><th>Items</th><th>Gold</th><th>Cards</th><th>Mastery</th><th>Total</th></tr>${rows}</table>`;
}

// ---------- boot ----------
(async () => {
  STATIC = await (await fetch('/api/static')).json();
  refreshOpenGames();
  connect();
})();

// ---------- theme: dark by default, parchment (light) on request; remembered per browser ----------
function syncThemeButtons() {
  const dark = document.documentElement.classList.contains('dark');
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => { b.textContent = dark ? '☀' : '☾'; b.title = dark ? 'Switch to the light parchment theme' : 'Switch to the dark theme'; });
}
document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
  b.onclick = () => {
    const dark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('clank.theme', dark ? 'dark' : 'light');
    syncThemeButtons();
  };
});
syncThemeButtons();
