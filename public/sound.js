// Spooky, grimy dungeon sound effects, synthesized with Web Audio (no sound files): low detuned drones,
// dull metal, wet stone and tolling bells, run through a little distortion and a long cavern reverb.
// Sounds are picked from new chronicle entries, so every client hears what happened, bots included.
(() => {
  let ctx = null, bus = null, master = null; // master: the bus the sound being made goes to
  let muted = localStorage.getItem('clank.muted') === '1';

  // The effects every sound goes through. Two inputs: `grimy` (distorted and muffled, most sounds)
  // and `clean` (bright, for metal that should glint); both echo in the same cavern.
  function buildChain(c) {
    const input = c.createGain();
    input.gain.value = 0.3;
    const clean = c.createGain();
    clean.gain.value = 0.3;
    // grime: soft-clipping distortion, then muffle the top end
    const grit = c.createWaveShaper();
    const curve = new Float32Array(1025); // odd length, so silence maps exactly to 0
    for (let i = 0; i < curve.length; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.2); }
    grit.curve = curve;
    const muffle = c.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 2400;
    // cavern: a long reverb from decaying noise, darker as it fades
    const len = Math.floor(c.sampleRate * 2.8);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) { const k = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * k); d[i] = lp * Math.pow(1 - k, 2.4); }
    }
    const cave = c.createConvolver(); cave.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.5;
    // a soft ceiling at the end: untouched below 0.7, rounded off above, so loud moments (the dragon) never clip
    const limit = c.createWaveShaper();
    const ceil = new Float32Array(2049);
    for (let i = 0; i < ceil.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); ceil[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)); }
    limit.curve = ceil;
    limit.connect(c.destination);
    input.connect(grit); grit.connect(muffle);
    muffle.connect(limit);
    muffle.connect(cave); cave.connect(wet); wet.connect(limit);
    clean.connect(limit); clean.connect(cave);
    return { grimy: input, clean };
  }
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      bus = buildChain(ctx); master = bus.grimy;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // browsers only allow audio after a user gesture
  const unlock = () => { if (!muted) audio(); };
  addEventListener('pointerdown', unlock, { capture: true });
  addEventListener('keydown', unlock, { capture: true });

  // every note and filter of the sound being played is shifted by this, so repeated sounds vary a little
  let pitch = 1;
  const env = (g, t, vol, attack, dur) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  };
  // a note, optionally doubled slightly out of tune, with pitch slide, wobble (vibrato) and a filter
  function tone(freq, { at = 0, dur = 0.3, type = 'sawtooth', vol = 0.3, slide = 0, attack = 0.01, detune = 0, wobble = 0, rate = 5, cutoff = 0 } = {}) {
    const t = ctx.currentTime + at;
    freq *= pitch;
    const g = ctx.createGain(); env(g, t, vol, attack, dur);
    let out = g;
    if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 3; f.connect(g); out = f; }
    g.connect(master);
    (detune ? [-detune, detune] : [0]).forEach((dt) => {
      const o = ctx.createOscillator();
      o.type = type; o.detune.value = dt;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
      if (wobble) {
        const l = ctx.createOscillator(), lg = ctx.createGain();
        l.frequency.value = rate; lg.gain.value = freq * wobble;
        l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05);
      }
      o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    });
  }
  let noiseBuf = null;
  function makeNoise() {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function noise({ at = 0, dur = 0.1, vol = 0.4, freq = 1200, q = 1, type = 'bandpass', sweep = 0, attack = 0.003 } = {}) {
    const t = ctx.currentTime + at;
    freq *= pitch;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf || makeNoise();
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
    const g = ctx.createGain(); env(g, t, vol, attack, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // a struck bell or piece of dull metal: sine partials at out-of-tune ratios, the high ones dying first
  function bell(freq, { at = 0, dur = 2.5, vol = 0.25, ratios = [0.5, 1, 1.19, 1.56, 2.0, 2.74, 3.76] } = {}) {
    ratios.forEach((r, i) => tone(freq * r, { at, dur: dur / (1 + i * 0.45), vol: vol / (1 + i * 0.6), type: 'sine', attack: 0.002 }));
  }
  const clink = (at, f, vol = 0.12) => bell(f, { at, dur: 0.35, vol, ratios: [1, 1.47, 2.31, 3.1] });
  const thud = (at = 0, vol = 0.6, f = 80) => { tone(f, { at, dur: 0.25, vol, type: 'sine', slide: 0.5, attack: 0.004 }); noise({ at, dur: 0.08, freq: 220, type: 'lowpass', vol: vol * 0.6 }); };
  const rand = (a, b) => a + Math.random() * (b - a);
  // A beast's roar, built from breath rather than a buzzing tone: noise through two throat-like resonances
  // that open up and close again, roughened by fast, uneven pulsing (the rasp of vocal fry), over a
  // falling chest rumble.
  function growl(f0, { at = 0, dur = 2, vol = 0.4 } = {}) {
    const t = ctx.currentTime + at, end = t + dur;
    const c = (f0 * pitch) / 110; // where the throat sits: f0 110 is a big beast
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vol, t + 0.3);
    out.gain.setValueAtTime(vol, t + dur * 0.5);
    out.gain.exponentialRampToValueAtTime(0.0001, end);
    out.connect(master);
    // rasp: the sound is pulsed by two fast, mismatched wobbles
    const rasp = ctx.createGain(); rasp.gain.value = 0.55; rasp.connect(out);
    [[rand(31, 37), 0.3], [rand(47, 58), 0.2]].forEach(([hz, depth]) => {
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.type = 'triangle'; l.frequency.setValueAtTime(hz, t); l.frequency.linearRampToValueAtTime(hz * 0.7, end);
      lg.gain.value = depth; l.connect(lg); lg.connect(rasp.gain);
      l.start(t); l.stop(end + 0.05);
    });
    // breath through the throat
    const src = ctx.createBufferSource(); src.buffer = noiseBuf || makeNoise(); src.loop = true;
    [[480, 2.5, 1.0], [1150, 4, 0.45]].forEach(([f, q, lvl]) => {
      const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = q;
      b.frequency.setValueAtTime(f * c * 0.55, t);
      b.frequency.exponentialRampToValueAtTime(f * c * 1.2, t + dur * 0.3);
      b.frequency.exponentialRampToValueAtTime(f * c * 0.45, end);
      const g = ctx.createGain(); g.gain.value = lvl * 3.5;
      src.connect(b); b.connect(g); g.connect(rasp);
    });
    src.start(t, Math.random()); src.stop(end + 0.05);
    // chest: a low sine that sags as the roar runs out
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine'; og.gain.value = 0.35;
    o.frequency.setValueAtTime(f0 * pitch * 0.6, t);
    o.frequency.exponentialRampToValueAtTime(f0 * pitch * 0.75, t + dur * 0.3);
    o.frequency.exponentialRampToValueAtTime(f0 * pitch * 0.4, end);
    o.connect(og); og.connect(rasp); o.start(t); o.stop(end + 0.05);
  }

  // footsteps: a scuff, a heel on stone and a little loose grit
  function footstep(at, vol = 1) {
    noise({ at, dur: 0.09, freq: 1100, q: 0.9, vol: 0.3 * vol, sweep: 0.45, attack: 0.008 });
    thud(at + 0.01, 0.35 * vol, 90);
    for (let i = 0; i < 3; i++) noise({ at: at + rand(0.02, 0.1), dur: 0.015, freq: rand(2000, 3600), q: 2, vol: 0.12 * vol });
  }

  const SFX = {
    // dry parchment dragged across stone
    play: () => { noise({ dur: 0.16, freq: 1600, q: 0.6, vol: 0.18, sweep: 0.45, attack: 0.02 }); thud(0.02, 0.18, 110); },
    // coins dropped into a grubby pouch
    buy: () => { clink(0, 1830); clink(0.07, 2140); clink(0.13, 1690); thud(0.16, 0.35, 95); },
    // coins: a few bright pings as they land on one another
    gold: () => { const n = 3 + Math.floor(Math.random() * 2); for (let i = 0; i < n; i++) bell(rand(2600, 3600), { at: i * rand(0.05, 0.09), dur: 0.5, vol: 0.28, ratios: [1, 2.41, 3.9] }); },
    // footsteps on stone and grit
    step: () => { footstep(0); footstep(rand(0.2, 0.26), 0.85); },
    // rattling chains
    clank: () => { for (let i = 0; i < 5; i++) clink(i * rand(0.04, 0.08), rand(900, 1500), 0.055); noise({ dur: 0.3, freq: 3000, q: 2, vol: 0.045 }); },
    // a heavy, ugly blow
    hit: () => { noise({ dur: 0.2, freq: 900, q: 0.7, vol: 0.7, sweep: 0.2 }); thud(0, 0.7, 60); tone(140, { dur: 0.15, vol: 0.3, type: 'square', slide: 0.4 }); },
    // a blow lands: a crunch and a sour, falling sting
    hurt: () => { noise({ dur: 0.2, freq: 2400, q: 0.8, vol: 0.5, sweep: 0.25 }); thud(0, 0.6, 95); tone(587, { at: 0.02, dur: 0.4, vol: 0.1, type: 'triangle', slide: 0.75 }); tone(622, { at: 0.02, dur: 0.4, vol: 0.1, type: 'triangle', slide: 0.75 }); },
    // an eerie, cold glow
    heal: () => { [440, 523, 659].forEach((f, i) => tone(f, { at: i * 0.08, dur: 1.1, vol: 0.09, type: 'sine', attack: 0.25, detune: 7, wobble: 0.006 })); },
    // a hidden cache found: a breath of cold air and a faint, glassy two-note chime
    secret: () => { noise({ dur: 0.7, freq: 3200, q: 4, vol: 0.08, sweep: 0.6, attack: 0.2 }); bell(740, { at: 0.08, dur: 1.4, vol: 0.1, ratios: [1, 2.76, 5.4] }); bell(1047, { at: 0.26, dur: 1.6, vol: 0.09, ratios: [1, 2.76, 5.4] }); },
    // something stirs: a deep gong, a dissonant swell and a distant growl as the dragon notices
    artifact: () => { bell(55, { dur: 4.5, vol: 0.45, ratios: [1, 1.48, 2.0, 2.39, 3.17] }); [82, 87, 116].forEach((f) => tone(f, { dur: 3.2, vol: 0.11, type: 'triangle', attack: 1.2, detune: 9 })); noise({ dur: 3.2, freq: 110, type: 'lowpass', vol: 0.45, attack: 1.4 }); growl(70, { at: 1.5, dur: 1.9, vol: 0.22 }); },
    // the dragon: a slam, then a full-throated roar over a ground-shaking rumble
    roar: () => { thud(0, 0.9, 42); noise({ dur: 0.25, freq: 900, q: 0.7, vol: 0.5, sweep: 0.3 }); growl(165, { at: 0.05, dur: 2.2, vol: 0.8 }); growl(110, { at: 0.05, dur: 2.3, vol: 0.6 }); noise({ dur: 2.6, freq: 70, type: 'lowpass', vol: 0.9, attack: 0.15 }); tone(41, { dur: 2.4, vol: 0.35, type: 'sine', attack: 0.1 }); },
    // something enormous shifting far below
    dragonMove: () => { noise({ dur: 1.0, freq: 90, type: 'lowpass', vol: 0.6, attack: 0.25 }); thud(0.1, 0.4, 40); thud(0.55, 0.35, 38); },
    // a heartbeat quickens
    rage: () => { [0, 0.18, 0.55, 0.73].forEach((t, i) => thud(t, i % 2 ? 0.4 : 0.6, 55)); },
    // knocked out: a crushing blow, a falling wail, and the death knell tolls twice
    death: () => { thud(0, 0.9, 55); noise({ dur: 0.35, freq: 1300, q: 0.7, vol: 0.7, sweep: 0.2 }); [440, 466, 622].forEach((f) => tone(f, { at: 0.05, dur: 1.4, vol: 0.13, type: 'triangle', slide: 0.45, attack: 0.01 })); bell(196, { at: 0.6, dur: 4, vol: 0.45 }); bell(147, { at: 1.8, dur: 5, vol: 0.5 }); noise({ at: 0.6, dur: 3.5, freq: 90, type: 'lowpass', vol: 0.5, attack: 0.6 }); },
    // daylight: a far-off bell rising out of the dark
    escape: () => { bell(196, { dur: 2.5, vol: 0.2 }); bell(294, { at: 0.35, dur: 3, vol: 0.2 }); },
    // a single toll calls you
    turn: () => bell(262, { dur: 1.8, vol: 0.16 }),
    // still your turn: two raps on a wooden door, then a bright rising chime (nothing else sounds like it)
    nudge: () => { thud(0, 0.5, 170); noise({ dur: 0.05, freq: 1400, q: 1.5, vol: 0.25 }); thud(0.16, 0.5, 170); noise({ at: 0.16, dur: 0.05, freq: 1400, q: 1.5, vol: 0.25 });
      [523, 659, 784, 1047].forEach((f, i) => bell(f, { at: 0.42 + i * 0.11, dur: 1.2, vol: 0.13, ratios: [1, 2.0, 3.01] })); },
    // the bell tolls three times
    gameOver: () => { bell(110, { dur: 3.5, vol: 0.3 }); bell(110, { at: 1.1, dur: 3.5, vol: 0.28 }); bell(82, { at: 2.2, dur: 4.5, vol: 0.32 }); },
    // ambience (not tied to the chronicle): water dripping somewhere, the mountain settling, a draught
    drip: () => { const f = rand(1100, 1900); tone(f, { dur: 0.09, vol: 0.22, type: 'sine', slide: 2.4, attack: 0.002 }); if (Math.random() < 0.5) tone(f * 1.1, { at: rand(0.25, 0.5), dur: 0.08, vol: 0.14, type: 'sine', slide: 2.4, attack: 0.002 }); },
    rumble: () => noise({ dur: 2.5, freq: 120, type: 'lowpass', vol: 0.9, attack: 1 }),
    draught: () => noise({ dur: 3, freq: rand(400, 700), q: 9, vol: 1.1, sweep: 1.4, attack: 1.4 }),
  };
  // how far (up or down, as a fraction) each everyday sound may be pitched at random
  const CLEAN = new Set(['gold', 'drip']);
  const VARY = { drip: 0.15, draught: 0.2, play: 0.12, buy: 0.1, gold: 0.12, step: 0.12, clank: 0.1, hit: 0.1, hurt: 0.08, heal: 0.05, secret: 0.08, turn: 0.04 };
  // Nothing plays while the page is hidden (another tab, a closed pane) or cut off from the server
  let online = true;
  const quiet = () => muted || document.hidden || !online;
  function hush() { queue.length = 0; clearTimeout(pumping); pumping = null; }
  function setOnline(on) { online = on; if (!on) hush(); }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hush(); if (ctx?.state === 'running') ctx.suspend(); }
    else if (!muted && ctx) ctx.resume();
  });
  function fire(kind, force = false) {
    if (force ? muted : quiet()) return;
    const v = VARY[kind] || 0;
    pitch = 1 + (Math.random() * 2 - 1) * v;
    master = CLEAN.has(kind) ? bus.clean : bus.grimy;
    try { SFX[kind](); } finally { pitch = 1; master = bus.grimy; }
  }
  // most important first: when the queue backs up, sounds from the end of this list are dropped
  const PRIORITY = ['gameOver', 'death', 'escape', 'artifact', 'roar', 'hurt', 'hit', 'heal', 'turn', 'secret', 'buy', 'rage', 'clank', 'dragonMove', 'step', 'gold', 'play'];

  function classify(t) {
    if (t.startsWith('Game over!') || t.startsWith('The Dungeon Deck has run out')) return 'gameOver';
    if (t.startsWith('DRAGON ATTACK')) return 'roar';
    if (/ is knocked out| knocks out everyone/.test(t)) return 'death';
    if (/ escapes the dungeon/.test(t)) return 'escape';
    if (/-point Artifact!| takes a Monkey Idol/.test(t)) return 'artifact';
    if (/ takes \d+ damage| never came up for air/.test(t)) return 'hurt';
    if (/ defeats /.test(t)) return 'hit';
    if (/ heals \d/.test(t)) return 'heal';
    if (/ finds a (Major|Minor) Secret/.test(t)) return 'secret';
    if (/ acquires | buys a /.test(t)) return 'buy';
    if (/ makes \d+ Clank!/.test(t)) return 'clank';
    if (/^The dragon (marker moves up|'s rage increases)/.test(t)) return 'rage';
    if (/^The dragon /.test(t) && !/loses/.test(t)) return 'dragonMove';
    if (/ (moves to|teleports|comes up for air)/.test(t)) return 'step';
    if (/ gains \d+ gold/.test(t)) return 'gold';
    if (/ plays | uses /.test(t)) return 'play';
    return null;
  }

  // Quiet cave ambience every few seconds while a game is on screen
  let ambientTimer = null, ambientOn = false;
  function ambience(on) {
    if (on === ambientOn) return;
    ambientOn = on; clearTimeout(ambientTimer);
    if (on) nextAmbient();
  }
  function nextAmbient() {
    ambientTimer = setTimeout(() => {
      const onScreen = !document.getElementById('game')?.classList.contains('hidden');
      if (!quiet() && onScreen && ctx?.state === 'running') { const r = Math.random(); fire(r < 0.6 ? 'drip' : r < 0.85 ? 'draught' : 'rumble'); }
      nextAmbient();
    }, rand(6000, 15000));
  }

  let lastSeen = null, lastCode = null;
  function onState(state) {
    ambience(state.phase === 'playing');
    const logs = state.logs || [];
    const top = logs.length ? logs[logs.length - 1].n : -1;
    // first state of a game (page load, rejoin): catch up silently
    if (state.code !== lastCode || lastSeen === null || top < lastSeen) { lastCode = state.code; lastSeen = top; return; }
    const fresh = logs.filter((l) => l.n > lastSeen);
    lastSeen = top;
    if (quiet() || !fresh.length || !audio() || ctx.state !== 'running') return;
    // queue them in the order they happened; a run of the same sound (Play all cards) plays at most 3 times
    let run = 0, prev = null;
    for (const l of fresh) {
      const k = classify(l.t);
      if (!k) continue;
      run = k === prev ? run + 1 : 1; prev = k;
      if (run <= 3) enqueue(k);
    }
  }

  // Sounds play one after another, each given a moment before the next starts, so a card being
  // played and the Clank! it makes are heard as two things. A long backlog drops its least important sounds.
  const GAP = { play: 0.16, gold: 0.16, buy: 0.26, step: 0.32, clank: 0.28, hit: 0.28, hurt: 0.4, heal: 0.35, secret: 0.45,
    rage: 0.5, dragonMove: 0.55, turn: 0.3, nudge: 1.2, artifact: 1.6, roar: 1.8, escape: 0.9, death: 2.4, gameOver: 0 };
  const MAX_QUEUE = 6;
  const queue = [];
  let nextAt = 0, pumping = null;
  function enqueue(kind) {
    queue.push(kind);
    while (queue.length > MAX_QUEUE) {
      let worst = 0;
      queue.forEach((k, i) => { if (PRIORITY.indexOf(k) >= PRIORITY.indexOf(queue[worst])) worst = i; });
      queue.splice(worst, 1);
    }
    pump();
  }
  function pump() {
    if (pumping) return;
    const wait = nextAt - performance.now();
    if (wait > 0) { pumping = setTimeout(() => { pumping = null; pump(); }, wait); return; }
    const k = queue.shift();
    if (!k) return;
    fire(k);
    nextAt = performance.now() + (GAP[k] ?? 0.3) * 1000;
    if (queue.length) pump();
  }
  function play(kind) { if (!quiet() && audio() && SFX[kind]) enqueue(kind); }
  // a sound that must be heard even from another tab (it is still your turn): plays at once, unless muted
  function alert(kind) {
    if (muted || !online || !SFX[kind] || !audio()) return;
    if (ctx.state !== 'running') ctx.resume().then(() => fire(kind, true)).catch(() => {}); else fire(kind, true);
  }

  function setMuted(m) {
    muted = m;
    localStorage.setItem('clank.muted', m ? '1' : '0');
    document.querySelectorAll('[data-sound-toggle]').forEach((b) => { b.textContent = m ? '🔇' : '🔊'; b.title = m ? 'Turn sound effects on' : 'Turn sound effects off'; });
  }
  document.querySelectorAll('[data-sound-toggle]').forEach((b) => { b.onclick = () => { setMuted(!muted); play('gold'); }; });
  setMuted(muted);

  // Render one sound, effects included, to an AudioBuffer without playing it (for listening to sounds one by one).
  async function render(kind, seconds = 5, rate = 44100) {
    const live = [ctx, bus, master, noiseBuf];
    const off = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
    ctx = off; bus = buildChain(off); master = bus.grimy; noiseBuf = null;
    try { fire(kind); } finally { [ctx, bus, master, noiseBuf] = live; }
    return off.startRendering();
  }

  window.Sound = { onState, play, alert, setOnline, render, kinds: Object.keys(SFX) };
})();
