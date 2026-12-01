// Player profiles: career stats kept by the server (server/profiles-store.js), shown on a player's
// sheet, in the waiting room and from the tavern; plus a summary of what a deck gives per hand.
// Uses app.js globals ($, esc, plural, state, me, cdef, COLOR) at call time.

// The secret key that ties this browser to its profile. Others only ever see a hash of it.
function profileKey() {
  let k = localStorage.getItem('clank:profileKey');
  if (!k || !/^[A-Za-z0-9_-]{16,64}$/.test(k)) {
    const b = crypto.getRandomValues(new Uint8Array(18));
    k = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem('clank:profileKey', k);
  }
  return k;
}

const profileCache = new Map(); // id -> { data, at } (data null: no record yet)
const profileLoads = new Map(); // id -> the fetch under way
const PROFILE_TTL = 60000;
function forgetProfiles() { profileCache.clear(); }
// The profile with this id, from the cache if fresh. 'mine' asks by key, so it works before any game.
function loadProfile(id) {
  const hit = profileCache.get(id);
  if (hit && Date.now() - hit.at < PROFILE_TTL) return Promise.resolve(hit.data);
  if (!profileLoads.has(id)) profileLoads.set(id, fetchProfile(id).finally(() => profileLoads.delete(id)));
  return profileLoads.get(id);
}
const profileFresh = (id) => { const hit = profileCache.get(id); return !!hit && Date.now() - hit.at < PROFILE_TTL; };
async function fetchProfile(id) {
  let data = null;
  try {
    const r = id === 'mine'
      ? await fetch('/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: profileKey() }) })
      : await fetch(`/api/profile/${encodeURIComponent(id)}`);
    if (r.ok) data = await r.json();
  } catch { /* offline: show nothing */ }
  profileCache.set(id, { data, at: Date.now() });
  return data;
}
const cachedProfile = (id) => profileCache.get(id)?.data;

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '—');
const avg = (n, d, dp = 1) => (d ? (Math.round((n / d) * 10 ** dp) / 10 ** dp).toString() : '—');
const ordinal = (n) => { const v = n % 100; return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); };
function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

// The career section. prof: a public profile (or null/undefined while loading); who: the player, if any.
function careerHTML(prof, { bot = false, mine = false, loading = false } = {}) {
  const head = '<h4>Career <span class="muted">every finished heist on this server</span></h4>';
  if (bot) return `<div class="vsec career">${head}<p class="muted">A computer player keeps no record.</p></div>`;
  if (loading) return `<div class="vsec career">${head}<p class="muted">Looking up the record…</p></div>`;
  if (!prof || !prof.games) return `<div class="vsec career">${head}<p class="muted">${mine ? 'No finished heists yet. Your record starts with your first game played to the end.' : 'No finished heists yet.'}</p></div>`;
  const g = prof.games, thief = g - (prof.dragonGames || 0);
  const stat = (k, v, sub = '') => `<div class="ps"><small>${k}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const tiles = [
    stat('Win rate', pct(prof.wins, g), `${plural(prof.wins, 'win')} in ${plural(g, 'game')}`),
    stat('Games played', g, prof.endedEarly ? `${prof.endedEarly} ended early by vote` : (prof.updatedAt ? `last ${ago(prof.updatedAt)}` : '')),
    thief ? stat('Escape rate', pct(prof.escaped + prof.rescued, thief), `${prof.escaped} escaped · ${prof.rescued} rescued · ${prof.lost} lost`) : '',
    prof.scored ? stat('Average score', avg(prof.scoreSum, prof.scored, 0), `best ${prof.best} · when they got out`) : '',
    thief ? stat('Average place', avg(prof.placeSum, thief), `against ${avg(prof.rivalsSum, thief)} rivals on average`) : '',
    stat('Artifacts', prof.artifacts, prof.artifacts ? `worth ${avg(prof.artifactPoints, prof.artifacts)} on average · best ${prof.bestArtifact}` : 'none taken yet'),
    stat('Monsters defeated', prof.monsters, `${avg(prof.monsters, g)} a game`),
    stat('Cards acquired', prof.acquired, `${avg(prof.acquired, g)} a game`),
    stat('Damage taken', prof.damage, `${avg(prof.damage, g)} a game`),
    prof.dragonGames ? stat('As the dragon', `${prof.dragonWins}/${prof.dragonGames}`, 'games won') : '',
  ].join('');
  const favs = (prof.favourites || []).filter((f) => cdef(f.card));
  const favHTML = favs.length ? `<div class="favs"><small>Most acquired</small>${favs.map((f) => `<span>${esc(cdef(f.card).name)} <b>×${f.n}</b></span>`).join('')}</div>` : '';
  const recent = (prof.recent || []).slice(0, 8).map((r) => {
    const what = r.dragon ? (r.won ? '🐉 Won as the dragon' : '🐉 Lost as the dragon')
      : r.won ? `🏆 1st of ${r.of} · ${r.total} pts`
      : r.total == null ? `💀 Lost in the depths${r.of > 1 ? ` · ${ordinal(r.place)} of ${r.of}` : ''}`
      : `${ordinal(r.place)} of ${r.of} · ${r.total} pts`;
    const tip = `${r.players} players${r.bots ? ` (${plural(r.bots, 'bot')})` : ''}${r.called ? ' · ended early by vote' : ''} · ${ago(r.at)}`;
    return `<span class="${r.won ? 'won' : r.total == null && !r.dragon ? 'lost' : ''}" title="${esc(tip)}">${what}</span>`;
  }).join('');
  return `<div class="vsec career">${head}<div class="pstats">${tiles}</div>${favHTML}${recent ? `<div class="recent"><small>Recent heists</small>${recent}</div>` : ''}</div>`;
}

// What a deck gives per hand of five, from each card's plain effects (see givesOf in server/game/cards/index.js).
const GLANCE = [
  ['skill', 'Skill', 'buys cards'], ['boots', 'Boots', 'moves you'], ['swords', 'Swords', 'fights monsters'],
  ['gold', 'Gold', ''], ['draw', 'Draw', 'extra cards'], ['clank', 'Clank!', ''],
];
function deckGlanceHTML(p) {
  if (p.role === 'dragon') return '';
  const cards = [...(p.hand || []), ...p.playArea, ...p.deck, ...p.discard].map(cdef).filter(Boolean);
  if (!cards.length) return '';
  const hidden = p.hand ? 0 : p.handCount;
  const sum = {}; let more = 0, points = 0;
  for (const d of cards) {
    const g = d.gives || {};
    for (const [k] of GLANCE) sum[k] = (sum[k] || 0) + (g[k] || 0);
    if (g.more) more++;
    points += d.points || 0;
  }
  const per = (k) => (sum[k] / cards.length) * 5;
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const rows = GLANCE.map(([k, label, what]) => {
    const v = per(k);
    if (!sum[k] && (k === 'gold' || k === 'draw')) return '';
    const width = Math.min(100, (Math.abs(v) / 6) * 100);
    return `<div class="gl" data-k="${k}"><span class="gk">${label}</span><span class="gbar"><i style="width:${width}%"></i></span><b>${k === 'clank' && v > 0 ? '+' : ''}${fmt(v)}</b><span class="gs">${what ? `${what} · ` : ''}${sum[k] > 0 && k === 'clank' ? '+' : ''}${sum[k]} in all</span></div>`;
  }).join('');
  const notes = [
    `${plural(cards.length, 'card')}${points ? ` · ${points} points on cards` : ''}.`,
    more ? `${plural(more, 'card')} can give more, depending on a condition or a choice (not counted).` : '',
    hidden ? `${plural(hidden, 'card')} in their hand ${hidden === 1 ? 'is' : 'are'} hidden and not counted.` : '',
  ].filter(Boolean);
  return `<div class="vsec glance"><h4>Deck at a glance <span class="muted">average per hand of 5, from every card ${p.id === me ? 'you own' : 'they own'}</span></h4><div class="glance-rows">${rows}</div><p class="muted gnote">${notes.join(' ')}</p></div>`;
}

// A standalone profile dialog (the tavern and the waiting room, where the game's player sheet is not shown).
// who: { name, color, profileId, bot } or 'mine'.
async function showProfile(who) {
  const mine = who === 'mine' || (who.profileId && state?.players?.find((x) => x.id === me)?.profileId === who.profileId);
  const name = who === 'mine' ? ($('name').value || 'Thief') : who.name;
  const color = who === 'mine' ? '#7a5200' : COLOR[who.color];
  const id = who === 'mine' ? 'mine' : who.profileId;
  $('profileTitle').innerHTML = `<span class="vt"><i class="av" style="background:${color}">${esc(name[0].toUpperCase())}</i>${esc(name)}${mine ? ' <em>(you)</em>' : ''}</span><button id="profileClose" class="defer">✕ Close</button>`;
  $('profileClose').onclick = () => $('profileModal').classList.add('hidden');
  const fill = (prof, loading) => { $('profileBody').innerHTML = careerHTML(prof, { bot: who.bot, mine, loading }) + (mine && !loading ? '<p class="muted pnote">Your record is kept by this browser: clearing its site data starts a new one.</p>' : ''); };
  $('profileModal').classList.remove('hidden');
  if (who.bot || !id) return fill(null, false);
  fill(null, !profileCache.has(id));
  fill(await loadProfile(id), false);
}
