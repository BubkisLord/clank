// Controller support: move a highlight between everything you can click with the D-pad or
// left stick, press A to click it. Works on every screen (lobby, workshop, game, dialogs).
//
//   D-pad / left stick   move the highlight      A      click / pick
//   B                    back / close (Esc)      X      play all cards
//   Y                    show the card's text    Start  end turn
//   LB / RB              previous / next area    Back   Dungeon Deck list
//   LT / RT              zoom the map out / in   right stick  pan the map
(() => {
  const CLICKABLE = [
    'button', 'a[href]', 'select', 'textarea', 'input:not([type=hidden])', 'label.mod', 'label.ws-chk',
    '[data-mv]', '[data-pick]', '[data-tp]', '[data-fight]', '[data-acq]', '[data-play]', '[data-inspect]',
    '[data-buy]', '[data-deck]', '[data-card]', '[data-filter]', '.share', '.ws-tile', '.dd-item', '.dl-row',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  const NATIVE = 'button, a[href], select, textarea, input';
  const SIG_ATTRS = ['id', 'data-mv', 'data-pick', 'data-tp', 'data-fight', 'data-acq', 'data-play', 'data-inspect', 'data-buy',
    'data-deck', 'data-card', 'data-filter', 'data-opt', 'data-val', 'data-mod', 'data-resume', 'data-use', 'data-tab', 'data-lesson', 'data-kick', 'data-seat', 'data-code', 'data-ev', 'data-id'];
  const AREAS = ['#topbar', '#boardWrap', '#side', '#me', '#tutPanel'];

  let active = false;     // the controller is being used (show the highlight)
  let cur = null, curSig = null, lastCenter = null;
  const prev = [];        // buttons held last frame
  const repeat = {};      // direction -> next auto-repeat time
  let tipOn = false;

  // ---------- highlight ring + tip ----------
  const ring = document.createElement('div');
  ring.id = 'padRing';
  ring.className = 'hidden';
  const tip = document.createElement('div');
  tip.id = 'padTip';
  tip.className = 'hidden';
  document.body.append(ring, tip);

  // ---------- what can be reached ----------
  const shown = (el) => !el.closest('.hidden, [hidden]') && el.getClientRects().length > 0;
  function layer() { // the topmost open dialog, else the whole page
    if (!$('confirm').classList.contains('hidden')) return $('confirm');
    const hunt = $('huntAlert');
    if (hunt && !hunt.classList.contains('hidden') && hunt.querySelector('button')) return hunt;
    if ($('dlSheet').classList.contains('open')) return $('dlSheet');
    const modals = [...document.querySelectorAll('.modal:not(.hidden)')].filter(shown);
    if (modals.length) return modals.sort((a, b) => (Number(getComputedStyle(b).zIndex) || 0) - (Number(getComputedStyle(a).zIndex) || 0))[0];
    return document.body;
  }
  function candidates(root = layer()) {
    const out = [];
    for (const el of root.querySelectorAll(CLICKABLE)) {
      if (el.disabled || el.id === 'padRing' || el.type === 'file') continue;
      if (el.matches('input') && el.closest('label.mod, label.ws-chk')) continue; // the label is the target
      const outer = el.parentElement?.closest(CLICKABLE);
      if (!el.matches(NATIVE) && outer && root.contains(outer) && outer !== root) continue; // a clickable inside another clickable
      if (!shown(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (el instanceof SVGElement) { // rooms scrolled out of the zoomed map are out of reach
        const b = el.ownerSVGElement?.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (b && (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom)) continue;
      }
      out.push(el);
    }
    return out;
  }
  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  function signature(el) {
    const parts = SIG_ATTRS.filter((a) => el.hasAttribute(a)).map((a) => `[${a}="${CSS.escape(el.getAttribute(a))}"]`);
    return parts.length ? el.tagName.toLowerCase() + parts.join('') : null;
  }

  function setCur(el, { scroll = true } = {}) {
    cur = el;
    curSig = el ? signature(el) : null;
    hideTip();
    if (!el) return;
    if (scroll) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (el.matches(NATIVE) || el.hasAttribute('tabindex')) el.focus({ preventScroll: true });
    else if (document.activeElement && document.activeElement !== document.body && !document.activeElement.matches('input[type=text], input:not([type]), textarea')) document.activeElement.blur();
    lastCenter = center(el.getBoundingClientRect());
  }

  // the page re-renders often: find the same thing again, or the nearest thing to where it was
  function ensureCur() {
    const list = candidates();
    if (cur && cur.isConnected && list.includes(cur)) return list;
    let found = null;
    if (curSig) found = list.find((el) => el.matches(curSig)) || null;
    if (!found && list.length) {
      const pref = preferred(list);
      if (lastCenter && layer() === document.body) {
        let best = Infinity;
        for (const el of list) { const c = center(el.getBoundingClientRect()); const d = Math.hypot(c.x - lastCenter.x, c.y - lastCenter.y); if (d < best) { best = d; found = el; } }
      } else found = pref;
    }
    if (found) { const sig = curSig; setCur(found, { scroll: false }); if (!signature(found)) curSig = sig; } else cur = null;
    return list;
  }

  // where the highlight lands when something new comes up: the cards first
  const PREFER = ['#promptOptions [data-opt]', '[data-pick]', '#hand .playable', '.primary'];
  const preferred = (list) => PREFER.map((sel) => list.find((el) => el.matches(sel))).find(Boolean) || list[0];

  // pull the highlight to cards as they come up: a dialog opening, or a fresh hand being dealt
  let seenLayer = null, seenHand = new Set(), wasMyTurn = false;
  function followNewCards() {
    const L = layer();
    if (L !== seenLayer) {
      seenLayer = L;
      if (L !== document.body) { const list = candidates(L); if (list.length) setCur(preferred(list)); return; }
    }
    const hand = [...document.querySelectorAll('#hand [data-play]')];
    const ids = new Set(hand.map((el) => el.dataset.play));
    const mine = typeof me !== 'undefined' && $('hand').dataset.viewing === me;
    let fresh = mine ? hand.filter((el) => !seenHand.has(el.dataset.play)) : [];
    seenHand = ids;
    const myTurn = typeof isMyTurn === 'function' && !!state && isMyTurn();
    if (myTurn && !wasMyTurn && mine && hand.length && !(cur && $('hand').contains(cur))) fresh = hand; // your turn begins
    wasMyTurn = myTurn;
    if (!fresh.length || L !== document.body || document.activeElement?.matches('input, textarea')) return;
    const tabbar = $('tabbar');
    if (tabbar && getComputedStyle(tabbar).display !== 'none' && document.body.dataset.tab !== 'hand') tabbar.querySelector('[data-tab="hand"]')?.click();
    const want = fresh[0].dataset.play;
    let tries = 0;
    const pull = () => { // the hand may still be dealing in; try for up to a second
      const c = candidates().find((el) => el.matches(`#hand [data-play="${CSS.escape(want)}"]`));
      if (c) setCur(c); else if (++tries < 30) setTimeout(pull, 35);
    };
    setTimeout(pull, 30);
  }

  function move(dx, dy) {
    const list = ensureCur();
    if (!cur) return;
    const a = cur.getBoundingClientRect(), ca = center(a);
    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect(), cb = center(b);
      const main = dx ? (cb.x - ca.x) * dx : (cb.y - ca.y) * dy;
      if (main <= 4) continue;
      // overlap on the other axis counts as lined up
      const gap = dx ? Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) : Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
      const lined = gap === 0 && (dx ? !(b.bottom <= a.top || b.top >= a.bottom) : !(b.right <= a.left || b.left >= a.right));
      const edge = dx ? (dx > 0 ? b.left - a.right : a.left - b.right) : (dy > 0 ? b.top - a.bottom : a.top - b.bottom);
      const perp = dx ? Math.abs(cb.y - ca.y) : Math.abs(cb.x - ca.x);
      const score = Math.max(0, edge) + main * 0.1 + (lined ? perp * 0.3 : 600 + perp * 2);
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) setCur(best);
    else scrollInside(cur, dx, dy);
  }
  function scrollInside(el, dx, dy) { // at an edge: scroll the panel (the Chronicle, a long dialog)
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (dy && /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) { p.scrollBy({ top: dy * 120, behavior: 'smooth' }); return; }
      if (dx && /(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth) { p.scrollBy({ left: dx * 160, behavior: 'smooth' }); return; }
    }
  }

  function activate() {
    ensureCur();
    if (!cur) return;
    const el = cur;
    if (el.matches('select')) { // cycle its options
      const opts = [...el.options].filter((o) => !o.disabled);
      if (opts.length) { const i = opts.indexOf(el.selectedOptions[0]); el.value = opts[(i + 1) % opts.length].value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (el.matches('textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])')) { el.focus(); el.select?.(); return; }
    if (el instanceof SVGElement || !el.click) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    else el.click();
  }

  function key(k) {
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true }));
  }
  function back() {
    if (document.activeElement?.matches('input, textarea')) { document.activeElement.blur(); return; }
    const ws = $('workshop');
    if (layer() === document.body && !ws.classList.contains('hidden') && !$('wsEditor').classList.contains('open')) { $('wsBack').click(); return; }
    key('Escape');
  }
  const press = (id) => { const el = $(id); if (el && !el.disabled && shown(el) && layer() === document.body) { el.click(); return true; } return false; };

  function area(step) {
    if (layer() !== document.body || $('game').classList.contains('hidden')) return;
    const tabbar = $('tabbar');
    if (tabbar && shown(tabbar) && getComputedStyle(tabbar).display !== 'none') { // phone layout: switch tabs
      const tabs = [...tabbar.querySelectorAll('button')];
      const i = tabs.findIndex((b) => b.classList.contains('on'));
      tabs[(i + step + tabs.length) % tabs.length].click();
      cur = null; curSig = null; lastCenter = null;
      setTimeout(() => { const t = document.querySelector(`.tab-${document.body.dataset.tab}`); const c = t && candidates().find((el) => t.contains(el)); if (c) setCur(c); }, 30);
      return;
    }
    const list = ensureCur();
    const zones = AREAS.map((s) => document.querySelector(s)).filter((z) => z && shown(z) && list.some((el) => z.contains(el)));
    if (!zones.length) return;
    const i = zones.findIndex((z) => cur && z.contains(cur));
    const z = zones[(i + step + zones.length) % zones.length];
    const inZone = list.filter((el) => z.contains(el));
    const pick = ['.can-pick, [data-pick]', '.playable', '[data-mv]', '.can-buy, .can-fight, .can-use', '.primary'];
    setCur(pick.map((s) => inZone.find((el) => el.matches(s) || el.querySelector(s))).find(Boolean) || inZone[0]);
  }

  function showTip() {
    if (!cur) return;
    const holder = cur.closest('[title]') || cur.querySelector('[title]');
    const svgTitle = cur instanceof SVGElement ? [...cur.querySelectorAll('title')].map((t) => t.textContent.trim()).filter(Boolean).join('\n') : '';
    const text = svgTitle || holder?.getAttribute('title') || cur.getAttribute('aria-label') || cur.textContent.trim();
    if (!text) return;
    tip.textContent = text;
    tip.classList.remove('hidden');
    tipOn = true;
    placeTip();
  }
  function hideTip() { tipOn = false; tip.classList.add('hidden'); }
  function placeTip() {
    const r = cur.getBoundingClientRect(), t = tip.getBoundingClientRect();
    let top = r.top - t.height - 10;
    if (top < 6) top = r.bottom + 10;
    const left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2));
    tip.style.transform = `translate(${left}px, ${top}px)`;
  }

  // ---------- the map ----------
  const onMap = () => typeof mapView !== 'undefined' && mapView.G && !$('game').classList.contains('hidden') && layer() === document.body;
  function zoomMap(f) {
    if (!onMap()) return;
    const G = mapView.G, old = mapView.scale;
    let scale = Math.min(typeof MAP_ZOOM_MAX === 'number' ? MAP_ZOOM_MAX : 4, Math.max(1, old * f));
    if (scale < 1.02) scale = 1;
    if (scale === old) return;
    // zoom around the highlighted room if it is on the map, else the middle of the view
    let at = { x: (old === 1 ? 0 : mapView.x) + G.width / old / 2, y: (old === 1 ? 0 : mapView.y) + G.height / old / 2 };
    if (cur instanceof SVGElement && cur.ownerSVGElement?.id === 'board') {
      const r = cur.getBoundingClientRect(), m = $('board').getScreenCTM();
      if (m) { const p = new DOMPoint(r.left + r.width / 2, r.top + r.height / 2).matrixTransform(m.inverse()); at = { x: p.x, y: p.y }; }
    }
    const k = old / scale;
    mapView.x = at.x - (at.x - (old === 1 ? 0 : mapView.x)) * k;
    mapView.y = at.y - (at.y - (old === 1 ? 0 : mapView.y)) * k;
    mapView.scale = scale;
    applyMapView();
  }
  function panMap(x, y, dt) {
    if (!onMap() || mapView.scale === 1) return;
    const perPx = 1 / ($('board').getScreenCTM()?.a || 1);
    mapView.x += x * dt * 0.9 * perPx;
    mapView.y += y * dt * 0.9 * perPx;
    applyMapView();
  }

  // ---------- polling ----------
  const DEAD = 0.5, FIRST = 380, NEXT = 120;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  let lastT = performance.now();

  function wake() {
    if (!active) { active = true; document.body.classList.add('pad-on'); }
  }
  function sleep() {
    if (!active) return;
    active = false; document.body.classList.remove('pad-on');
    ring.classList.add('hidden'); hideTip();
  }

  function frame() {
    const t = performance.now();
    const dt = Math.min(50, t - lastT); lastT = t;
    const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
    if (pad) {
      const btn = (i) => !!pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5);
      const ax = (i) => pad.axes[i] || 0;
      const held = pad.buttons.map((_, i) => btn(i));
      const down = (i) => held[i] && !prev[i];
      const any = held.some(Boolean) || pad.axes.some((v) => Math.abs(v) > DEAD);

      if (any && !active) { // the first press only shows the highlight
        wake(); ensureCur();
        for (const i of held.keys()) prev[i] = held[i];
        for (const d in DIRS) repeat[d] = t + FIRST;
      } else if (active) {
        const dir = {
          up: btn(12) || ax(1) < -DEAD, down: btn(13) || ax(1) > DEAD,
          left: btn(14) || ax(0) < -DEAD, right: btn(15) || ax(0) > DEAD,
        };
        for (const d in DIRS) {
          if (!dir[d]) { repeat[d] = 0; continue; }
          if (!repeat[d]) { repeat[d] = t + FIRST; move(...DIRS[d]); } else if (t >= repeat[d]) { repeat[d] = t + NEXT; move(...DIRS[d]); }
        }
        if (down(0)) activate();
        if (down(1)) back();
        if (down(2)) press('playAll');
        if (down(3)) { if (tipOn) hideTip(); else showTip(); }
        if (down(4)) area(-1);
        if (down(5)) area(1);
        if (down(8)) { if ($('dlSheet').classList.contains('open')) key('Escape'); else press('deckInfo'); }
        if (down(9)) press('endTurn');
        if (held[6]) zoomMap(Math.exp(-dt * 0.0013 * (pad.buttons[6].value || 1)));
        if (held[7]) zoomMap(Math.exp(dt * 0.0013 * (pad.buttons[7].value || 1)));
        const rx = ax(2), ry = ax(3);
        if (Math.abs(rx) > 0.2 || Math.abs(ry) > 0.2) panMap(Math.abs(rx) > 0.2 ? rx : 0, Math.abs(ry) > 0.2 ? ry : 0, dt);
        for (const i of held.keys()) prev[i] = held[i];
      }
    }
    if (active) {
      followNewCards();
      ensureCur();
      if (cur) {
        const r = cur.getBoundingClientRect();
        ring.classList.remove('hidden');
        ring.style.transform = `translate(${r.left - 4}px, ${r.top - 4}px)`;
        ring.style.width = `${r.width + 8}px`;
        ring.style.height = `${r.height + 8}px`;
        lastCenter = center(r);
        if (tipOn) placeTip();
      } else ring.classList.add('hidden');
    }
  }
  window.padFocus = () => cur; // for debugging
  setInterval(frame, 16); // a timer, not animation frames: it keeps polling even where frames are throttled

  // the mouse takes over again as soon as it moves
  let mx = null, my = null;
  addEventListener('mousemove', (e) => {
    if (mx !== null && Math.hypot(e.clientX - mx, e.clientY - my) > 6) sleep();
    mx = e.clientX; my = e.clientY;
  }, { passive: true });
  addEventListener('mousedown', sleep, { passive: true });
  addEventListener('touchstart', sleep, { passive: true });

  addEventListener('gamepadconnected', (e) => {
    if (typeof toast === 'function') toast(`🎮 Controller connected — D-pad to move, A to pick, B to go back`);
    console.info('Gamepad connected:', e.gamepad.id);
  });
  addEventListener('gamepaddisconnected', () => { sleep(); if (typeof toast === 'function') toast('🎮 Controller disconnected'); });
})();
