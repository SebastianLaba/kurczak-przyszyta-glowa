'use strict';

/**
 * Kurczak z Przyszyta Głową — gra zręcznościowa.
 *
 * Kurczak z krzywo przyszyta głową biega po polu z nożem do masła
 * i kraje spadające pieczywo oraz masło, zanim uderzą o ziemię.
 * Każdy nieupilnowany upadek zrywa jeden z trzech szwów trzymających
 * głowę, a zgniłe jajko kusi, żeby je przeciąć (to też zrywa szew).
 * Gdy szwy puszczą — głowa odpada i koniec gry.
 */
(() => {
  /* ----------------------------- Konfiguracja ----------------------------- */

  const BEST_KEY = 'kurczak-przyszyta-glowa:best';

  const SZWY_START = 3;        // ile szwów trzyma głowę na starcie
  const LEVEL_TIME = 16;       // sekundy na kolejny poziom
  const LEVEL_MAX = 8;
  const FALL_BASE = 150;       // px/s przy polu o wysokości ~620 px
  const FALL_PER_LEVEL = 24;   // dodatkowe px/s za każdy poziom
  const SPAWN_START = 1.2;     // przerwa między spadkami na starcie (s)
  const SPAWN_MIN = 0.42;
  const SPAWN_PER_LEVEL = 0.095;
  const COMBO_WINDOW = 1.6;    // ile sekund podtrzymuje serię
  const COMBO_BONUS = 5;       // punkty za każdy stopień serii
  const SWING_TIME = 0.36;     // pełny zamach nożem (s)
  const SWING_STRIKE = 0.22;   // faza cięcia w zamachu
  const SWING_HIT_FROM = 0.03; // okno rażenia: początek...
  const SWING_HIT_TO = 0.2;    // ...i koniec (s od startu zamachu)
  const KNIFE_REST = 18;       // kąt noża w spoczynku (stopnie)
  const KNIFE_MAX = 118;       // kąt noża w końcu zamachu
  const HEAD_TILT = -6;        // krzywo przyszyta głowa
  const GROUND_H = 58;         // linia gruntu liczona od dołu pola

  const ITEMS = {
    bread: { size: 62, points: 10, weight: 62 },
    butter: { size: 56, points: 15, weight: 26 },
    egg: { size: 54, points: 0, weight: 12, bad: true },
  };
  const ITEM_ORDER = ['bread', 'butter', 'egg'];

  // Kształt strefy cięcia we współrzędnych sprite'a (viewBox 320×400).
  // Środek wypada tuż przed kurczakiem (w stronę noża), ale promień obejmuje
  // też rzeczy spadające prosto na niego — żeby machnięcie „pod siebie" działało.
  const SPRITE_W = 320;
  const SPRITE_H = 400;
  const HIT_X = 222;
  const HIT_Y = 250;
  const HIT_R = 130;
  const HEAD_PIVOT = '160 172';
  const KNIFE_PIVOT = '258 262';

  /* --------------------------------- DOM ---------------------------------- */

  const el = {
    app: document.querySelector('.app'),
    field: document.getElementById('field'),
    player: document.getElementById('player'),
    glowa: document.getElementById('glowa'),
    noz: document.getElementById('noz'),
    overlay: document.getElementById('overlay'),
    overlayTitle: document.getElementById('overlayTitle'),
    overlayText: document.getElementById('overlayText'),
    overlayBtn: document.getElementById('overlayBtn'),
    score: document.getElementById('score'),
    combo: document.getElementById('combo'),
    best: document.getElementById('best'),
    szwy: document.getElementById('szwy'),
    soundBtn: document.getElementById('soundBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    resetBtn: document.getElementById('resetBtn'),
  };

  /* -------------------------------- STAN ---------------------------------- */

  const state = {
    phase: 'start', // 'start' | 'running' | 'paused' | 'over'
    time: 0,        // czas trwania rundy (s)
    score: 0,
    combo: 0,
    comboTtl: 0,
    szwy: SZWY_START,
    best: 0,
    spawnIn: 0,
    playerX: 0,     // środek kurczaka na polu (px)
    targetX: 0,
    facing: 1,      // 1 = w prawo, -1 = w lewo
    swingT: -1,     // czas od startu zamachu, -1 = brak
    headJolt: 0,    // dodatkowe przechylenie głowy po utracie szwu
    headDead: false,
    headRest: false,
    headBounces: 0,
    headDX: 0,
    headDY: 0,
    headVX: 0,
    headVY: 0,
    headRot: HEAD_TILT,
    headRotV: 0,
    animT: 0,       // zegar animacji (tyka też poza rozgrywką)
    width: 0,
    height: 0,
    halfW: 60,
  };

  const keys = { left: false, right: false };
  let items = [];   // spadające przedmioty
  let pieces = [];  // połówki po przecięciu
  let floats = [];  // unoszące się napisy
  let splats = [];  // plamy na trawie
  let lastTs = 0;

  /* -------------------------------- DŹWIĘK -------------------------------- */

  let audio = null;
  let soundOn = true;

  function ensureAudio() {
    try {
      if (!audio) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audio = new Ctx();
      }
      if (audio && audio.state === 'suspended') {
        const p = audio.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch {
      /* brak dźwięku to nie koniec świata */
    }
  }

  function tone(freq, to, dur, type = 'triangle', vol = 0.14, when = 0) {
    if (!soundOn || !audio) return;
    const t0 = audio.currentTime + when;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to && to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  const sfx = {
    slice(combo) {
      tone(520 + Math.min(combo, 8) * 55, 260, 0.09, 'square', 0.06);
    },
    butter(combo) {
      tone(660 + Math.min(combo, 8) * 40, 990, 0.1, 'triangle', 0.11);
    },
    whiff() {
      tone(420, 760, 0.08, 'sine', 0.045);
    },
    hurt() {
      tone(220, 60, 0.32, 'sawtooth', 0.17);
    },
    splat() {
      tone(150, 52, 0.2, 'square', 0.13);
    },
    start() {
      tone(392, 392, 0.09, 'triangle', 0.1);
      tone(523, 523, 0.1, 'triangle', 0.1, 0.09);
      tone(659, 659, 0.16, 'triangle', 0.11, 0.19);
    },
    over() {
      [330, 262, 196, 130].forEach((f, i) => tone(f, f * 0.82, 0.24, 'sawtooth', 0.12, i * 0.17));
    },
  };

  /* ------------------------------- POMOCNICZE ------------------------------ */

  const rand = (a, b) => a + Math.random() * (b - a);
  const clampVal = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function loadBest() {
    try {
      const v = Number(localStorage.getItem(BEST_KEY));
      return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    } catch {
      return 0;
    }
  }

  function saveBest() {
    try {
      localStorage.setItem(BEST_KEY, String(state.best));
    } catch {
      /* prywatny tryb? trudno */
    }
  }

  function showOverlay(title, html, btnText) {
    el.overlayTitle.textContent = title;
    el.overlayText.innerHTML = html;
    el.overlayBtn.textContent = btnText;
    el.overlay.classList.remove('overlay--hidden');
  }

  function hideOverlay() {
    el.overlay.classList.add('overlay--hidden');
  }

  const COPY = {
    startTitle: 'Kurczak z Przyszyta Głową',
    startHtml:
      '<p>Głowa kiedyś odpadła, ale jest <b>przyszyta na trzy szwy</b>. W skrzydle ściskasz nóż do masła: ' +
      'kraj spadające <b>pieczywo</b> i <b>masło</b>, zanim uderzą o ziemię. Każdy upadek zrywa szew, ' +
      'a gdy szwów zabraknie — głowa odpada.</p>' +
      '<p>Zgniłe jajko? Lepiej go nie tykać.</p>' +
      '<p class="keys">Mysz lub <kbd>A</kbd> <kbd>D</kbd> / <kbd>←</kbd> <kbd>→</kbd> — ruch &nbsp;·&nbsp; ' +
      '<kbd>Spacja</kbd> lub klik — cięcie &nbsp;·&nbsp; <kbd>P</kbd> — pauza</p>',
    startBtn: 'Zaczynamy',
    pauseTitle: 'Pauza',
    pauseHtml:
      '<p>Kurczak łapie oddech. Głowa (jeszcze) się trzyma.</p>' +
      '<p class="keys"><kbd>P</kbd>, <kbd>Esc</kbd> albo przycisk — powrót do gry</p>',
    pauseBtn: 'Wracam do gry',
  };

  /* ------------------------------- UKŁAD POLA ------------------------------ */

  function fieldRect() {
    return el.field.getBoundingClientRect();
  }

  function measure() {
    const r = fieldRect();
    state.width = r.width;
    state.height = r.height;
    const pr = el.player.getBoundingClientRect();
    state.halfW = pr.width / 2 || 60;
    if (!state.playerX) {
      state.playerX = state.width / 2;
      state.targetX = state.playerX;
    }
    clampTarget();
    el.player.style.left = state.playerX + 'px';
  }

  function centerPlayer() {
    state.playerX = state.width / 2;
    state.targetX = state.playerX;
  }

  function clampTarget() {
    const lo = state.halfW;
    const hi = Math.max(lo, state.width - state.halfW);
    state.targetX = clampVal(state.targetX, lo, hi);
    state.playerX = clampVal(state.playerX, lo, hi);
  }

  /* ------------------------------ SPADAJĄCE RZECZY ------------------------- */

  const ITEM_SVG = {
    bread:
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<path d="M12 56 L12 30 Q12 10 32 10 Q52 10 52 30 L52 56 Q52 60 48 60 L16 60 Q12 60 12 56 Z" fill="#f3c98a" stroke="#7a4a21" stroke-width="4"/>' +
      '<path d="M19 51 L19 31 Q19 17 32 17 Q45 17 45 31 L45 51 Q45 54 42 54 L22 54 Q19 54 19 51 Z" fill="#f9e0ad"/>' +
      '<circle cx="27" cy="34" r="2.4" fill="#e7c283"/><circle cx="37" cy="42" r="2.2" fill="#e7c283"/><circle cx="30" cy="45" r="2" fill="#e7c283"/>' +
      '</svg>',
    butter:
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<path d="M10 34 L32 20 L54 34 L32 48 Z" fill="#ffe89a" stroke="#8a6a1f" stroke-width="3.5"/>' +
      '<path d="M10 34 L32 48 L32 58 L10 44 Z" fill="#ffd75e" stroke="#8a6a1f" stroke-width="3.5"/>' +
      '<path d="M54 34 L32 48 L32 58 L54 44 Z" fill="#f2bd3e" stroke="#8a6a1f" stroke-width="3.5"/>' +
      '</svg>',
    egg:
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<path d="M24 12 q4 -3 0 -7 M33 12 q-4 -3 0 -7 M41 12 q4 -3 0 -7" fill="none" stroke="#8fdc7a" stroke-width="3" stroke-linecap="round"/>' +
      '<ellipse cx="32" cy="38" rx="17" ry="21" fill="#b9c96a" stroke="#49561f" stroke-width="4"/>' +
      '<circle cx="26" cy="38" r="2.6" fill="#8a9a3f"/><circle cx="35" cy="45" r="2.2" fill="#8a9a3f"/><circle cx="37" cy="31" r="1.8" fill="#8a9a3f"/>' +
      '</svg>',
  };

  function levelNow() {
    return Math.min(LEVEL_MAX, 1 + Math.floor(state.time / LEVEL_TIME));
  }

  function pickType() {
    const total = ITEM_ORDER.reduce((sum, k) => sum + ITEMS[k].weight, 0);
    let roll = Math.random() * total;
    for (const k of ITEM_ORDER) {
      roll -= ITEMS[k].weight;
      if (roll <= 0) return k;
    }
    return 'bread';
  }

  function spawnItem() {
    const type = pickType();
    const cfg = ITEMS[type];
    const level = levelNow();
    const hScale = state.height / 620;
    const size = cfg.size;
    const node = document.createElement('div');
    node.className = 'item item--' + type;
    node.style.width = size + 'px';
    node.style.height = size + 'px';
    node.innerHTML = ITEM_SVG[type];
    el.field.appendChild(node);
    const item = {
      type,
      size,
      node,
      x: rand(34, Math.max(44, state.width - 34)),
      y: -size * 0.6,
      vy: (FALL_BASE + FALL_PER_LEVEL * (level - 1)) * hScale * rand(0.88, 1.12),
      rot: rand(-14, 14),
      rotV: rand(-30, 30),
      dead: false,
    };
    node.style.transform =
      'translate(' + (item.x - size / 2) + 'px,' + (item.y - size / 2) + 'px) rotate(' + item.rot + 'deg)';
    items.push(item);
  }

  function clearField() {
    for (const it of items) it.node.remove();
    items = [];
    for (const p of pieces) p.node.remove();
    pieces = [];
    for (const f of floats) f.node.remove();
    floats = [];
    for (const s of splats) s.node.remove();
    splats = [];
  }

  /* ------------------------------- PRZEBIEG GRY ---------------------------- */

  function resetHead() {
    state.headDead = false;
    state.headRest = false;
    state.headBounces = 0;
    state.headDX = 0;
    state.headDY = 0;
    state.headVX = 0;
    state.headVY = 0;
    state.headRot = HEAD_TILT;
    state.headRotV = 0;
    state.headJolt = 0;
    el.glowa.setAttribute('transform', 'rotate(' + HEAD_TILT + ' ' + HEAD_PIVOT + ')');
    el.noz.setAttribute('transform', 'translate(' + KNIFE_PIVOT + ') rotate(' + KNIFE_REST + ')');
  }

  function renderHud() {
    el.score.textContent = state.score;
    el.combo.textContent = state.combo;
    el.best.textContent = state.best;
    const szwy = el.szwy.children;
    for (let i = 0; i < szwy.length; i += 1) {
      szwy[i].classList.toggle('szew--zerwany', i >= state.szwy);
    }
  }

  function startGame() {
    ensureAudio();
    clearField();
    state.phase = 'running';
    state.time = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTtl = 0;
    state.szwy = SZWY_START;
    state.spawnIn = 0.7;
    state.swingT = -1;
    resetHead();
    el.app.classList.remove('is-paused');
    hideOverlay();
    renderHud();
    sfx.start();
  }

  function togglePause() {
    if (state.phase === 'running') {
      state.phase = 'paused';
      el.app.classList.add('is-paused');
      showOverlay(COPY.pauseTitle, COPY.pauseHtml, COPY.pauseBtn);
    } else if (state.phase === 'paused') {
      resume();
    }
  }

  function resume() {
    if (state.phase !== 'paused') return;
    state.phase = 'running';
    el.app.classList.remove('is-paused');
    hideOverlay();
  }

  function resetToStart() {
    clearField();
    state.phase = 'start';
    state.score = 0;
    state.combo = 0;
    state.comboTtl = 0;
    state.szwy = SZWY_START;
    state.time = 0;
    state.swingT = -1;
    resetHead();
    el.app.classList.remove('is-paused');
    renderHud();
    centerPlayer();
    clampTarget();
    el.player.style.left = state.playerX + 'px';
    showOverlay(COPY.startTitle, COPY.startHtml, COPY.startBtn);
  }

  function gameOver() {
    if (state.phase === 'over') return;
    state.phase = 'over';
    state.combo = 0;
    renderHud();
    // szwy puściły — głowa odpada
    state.headDead = true;
    state.headRest = false;
    state.headBounces = 0;
    state.headDX = 0;
    state.headDY = 0;
    state.headVX = -state.facing * rand(90, 150);
    state.headVY = -170;
    state.headRot = HEAD_TILT + state.headJolt;
    state.headRotV = -state.facing * rand(260, 380);
    sfx.over();

    const prevBest = state.best;
    if (state.score > state.best) {
      state.best = state.score;
      saveBest();
      renderHud();
    }
    const isNew = state.score > prevBest;

    setTimeout(() => {
      if (state.phase !== 'over') return;
      showOverlay(
        'Głowa odpadła!',
        '<p>Szwy puściły. Wynik: <b>' + state.score + '</b> pkt' +
          (isNew ? ' — <b>nowy rekord!</b>' : ' · rekord: <b>' + state.best + '</b>') +
          '</p><p class="keys">Kliknij albo wciśnij <kbd>Enter</kbd>, żeby zszyć głowę na nowo</p>',
        'Zagraj jeszcze raz'
      );
    }, 900);
  }

  function overlayAction() {
    if (state.phase === 'start' || state.phase === 'over') startGame();
    else if (state.phase === 'paused') resume();
  }

  /* ------------------------------- ROZGRYWKA ------------------------------- */

  function swing() {
    if (state.phase !== 'running') return;
    if (state.swingT >= 0) return;
    ensureAudio();
    state.swingT = 0;
    sfx.whiff();
  }

  function shakeField() {
    el.field.classList.remove('field--shake');
    void el.field.offsetWidth; // restart animacji
    el.field.classList.add('field--shake');
  }

  function updateRunning(dt) {
    state.time += dt;
    const level = levelNow();

    // spawnowanie
    state.spawnIn -= dt;
    if (state.spawnIn <= 0) {
      spawnItem();
      const base = Math.max(SPAWN_MIN, SPAWN_START - SPAWN_PER_LEVEL * (level - 1));
      state.spawnIn = base * rand(0.8, 1.25);
    }

    // ruch kurczaka
    const speed = 540;
    if (keys.left) state.targetX -= speed * dt;
    if (keys.right) state.targetX += speed * dt;
    clampTarget();
    state.playerX += (state.targetX - state.playerX) * Math.min(1, dt * 12);
    if (state.targetX < state.playerX - 10) state.facing = -1;
    else if (state.targetX > state.playerX + 10) state.facing = 1;

    // zamach
    if (state.swingT >= 0) {
      state.swingT += dt;
      if (state.swingT > SWING_TIME) state.swingT = -1;
    }

    // seria wygasa
    if (state.combo > 0) {
      state.comboTtl -= dt;
      if (state.comboTtl <= 0) {
        state.combo = 0;
        renderHud();
      }
    }

    // spadanie
    const groundY = state.height - GROUND_H;
    for (const item of items) {
      if (item.dead) continue;
      item.y += item.vy * dt;
      item.rot += item.rotV * dt;
      item.node.style.transform =
        'translate(' + (item.x - item.size / 2).toFixed(1) + 'px,' + (item.y - item.size / 2).toFixed(1) +
        'px) rotate(' + item.rot.toFixed(1) + 'deg)';
      if (item.y + item.size * 0.28 >= groundY) {
        item.dead = true;
        item.node.remove();
        onItemLanded(item);
      }
    }
    items = items.filter((i) => !i.dead);

    // cięcie w oknie rażenia
    if (state.swingT >= SWING_HIT_FROM && state.swingT <= SWING_HIT_TO) {
      trySlice();
    }
  }

  function trySlice() {
    const fr = fieldRect();
    const pr = el.player.getBoundingClientRect();
    const scale = pr.height / SPRITE_H;
    const cx = pr.left - fr.left + pr.width / 2;
    const hitX = cx + state.facing * (HIT_X - SPRITE_W / 2) * scale;
    const hitY = pr.top - fr.top + HIT_Y * scale;
    const r = HIT_R * scale;

    for (const item of items) {
      if (item.dead) continue;
      const dx = item.x - hitX;
      const dy = item.y - hitY;
      const reach = r + item.size * 0.25;
      if (dx * dx + dy * dy <= reach * reach) {
        item.dead = true;
        item.node.remove();
        onItemSliced(item);
      }
    }
    items = items.filter((i) => !i.dead);
  }

  function onItemSliced(item) {
    const cfg = ITEMS[item.type];
    splitItem(item);
    if (cfg.bad) {
      addFloat(item.x, item.y, 'Fuj!', 'bad');
      loseStitch();
      return;
    }
    state.combo += 1;
    state.comboTtl = COMBO_WINDOW;
    const gain = cfg.points + COMBO_BONUS * (state.combo - 1);
    state.score += gain;
    addFloat(item.x, item.y, '+' + gain, state.combo >= 2 ? 'combo' : 'plus');
    if (item.type === 'butter') sfx.butter(state.combo);
    else sfx.slice(state.combo);
    renderHud();
  }

  function onItemLanded(item) {
    addSplat(item.x, item.type);
    sfx.splat();
    if (!ITEMS[item.type].bad) loseStitch();
  }

  function loseStitch() {
    if (state.szwy <= 0) return;
    state.szwy -= 1;
    state.headJolt += 18;
    state.combo = 0;
    state.comboTtl = 0;
    sfx.hurt();
    shakeField();
    renderHud();
    if (state.szwy <= 0) gameOver();
  }

  /* --------------------------------- EFEKTY -------------------------------- */

  function splitItem(item) {
    const s = item.size;
    for (const side of [-1, 1]) {
      const node = document.createElement('div');
      node.className = 'piece piece--' + item.type + (side < 0 ? ' piece--top' : ' piece--bottom');
      node.style.width = s + 'px';
      node.style.height = s + 'px';
      node.innerHTML = ITEM_SVG[item.type];
      el.field.appendChild(node);
      pieces.push({
        node,
        size: s,
        x: item.x,
        y: item.y,
        vx: side * rand(60, 115),
        vy: rand(-150, -85),
        rot: item.rot,
        rotV: side * rand(120, 230),
        life: 0.75,
        maxLife: 0.75,
      });
    }
  }

  function addSplat(x, type) {
    const node = document.createElement('div');
    node.className = 'splat splat--' + type;
    el.field.appendChild(node);
    splats.push({ node, x, y: state.height - GROUND_H + 8, w: rand(42, 64), life: 0.7, maxLife: 0.7 });
  }

  function addFloat(x, y, text, cls) {
    const node = document.createElement('div');
    node.className = 'float float--' + cls;
    node.textContent = text;
    el.field.appendChild(node);
    floats.push({ node, x, y, life: 0.85, maxLife: 0.85 });
  }

  function updateFx(dt) {
    for (const p of pieces) {
      p.vy += 980 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotV * dt;
      p.life -= dt;
      p.node.style.opacity = Math.max(0, p.life / p.maxLife).toFixed(3);
      p.node.style.transform =
        'translate(' + (p.x - p.size / 2) + 'px,' + (p.y - p.size / 2) + 'px) rotate(' + p.rot + 'deg)';
      if (p.life <= 0) p.node.remove();
    }
    pieces = pieces.filter((p) => p.life > 0);

    for (const f of floats) {
      f.life -= dt;
      const prog = 1 - f.life / f.maxLife;
      const y = f.y - 46 * prog;
      f.node.style.opacity = Math.max(0, Math.min(1, f.life / (f.maxLife * 0.55))).toFixed(3);
      f.node.style.transform = 'translate(' + f.x + 'px,' + y + 'px) translate(-50%,-50%)';
      if (f.life <= 0) f.node.remove();
    }
    floats = floats.filter((f) => f.life > 0);

    for (const s of splats) {
      s.life -= dt;
      const a = Math.max(0, s.life / s.maxLife);
      s.node.style.opacity = (a * 0.85).toFixed(3);
      s.node.style.width = (s.w * (0.6 + 0.4 * (1 - a))).toFixed(0) + 'px';
      s.node.style.transform = 'translate(' + s.x + 'px,' + s.y + 'px) translate(-50%,-50%)';
      if (s.life <= 0) s.node.remove();
    }
    splats = splats.filter((s) => s.life > 0);
  }

  /* --------------------------- KURCZAK NA EKRANIE -------------------------- */

  function updateChicken(dt) {
    el.player.style.left = state.playerX + 'px';
    el.player.style.transform = 'translateX(-50%) scaleX(' + state.facing + ')';

    // nóż — zamach i powrót
    let deg = KNIFE_REST;
    if (state.swingT >= 0) {
      if (state.swingT <= SWING_STRIKE) {
        const k = state.swingT / SWING_STRIKE;
        deg = KNIFE_REST + (KNIFE_MAX - KNIFE_REST) * (1 - Math.pow(1 - k, 3));
      } else {
        const k = (state.swingT - SWING_STRIKE) / (SWING_TIME - SWING_STRIKE);
        deg = KNIFE_MAX - (KNIFE_MAX - KNIFE_REST) * (k * k * (3 - 2 * k));
      }
    }
    el.noz.setAttribute('transform', 'translate(' + KNIFE_PIVOT + ') rotate(' + deg.toFixed(2) + ')');

    // głowa — kołysanie albo (po zerwaniu szwów) upadek
    if (state.headDead) {
      if (!state.headRest) {
        state.headVY += 1500 * dt;
        state.headDX += state.headVX * dt;
        state.headDY += state.headVY * dt;
        state.headRot += state.headRotV * dt;
        if (state.headDY >= 250 && state.headVY > 0) {
          state.headDY = 250;
          state.headBounces += 1;
          if (state.headBounces >= 3 || Math.abs(state.headVY) < 160) {
            state.headRest = true;
            state.headVY = 0;
            state.headVX = 0;
            state.headRotV = 0;
          } else {
            state.headVY = -state.headVY * 0.42;
            state.headVX *= 0.55;
            state.headRotV *= 0.6;
          }
        }
      }
      el.glowa.setAttribute(
        'transform',
        'translate(' + state.headDX.toFixed(1) + ' ' + state.headDY.toFixed(1) + ') rotate(' +
          state.headRot.toFixed(1) + ' ' + HEAD_PIVOT + ')'
      );
    } else {
      state.headJolt += (0 - state.headJolt) * Math.min(1, dt * 9);
      const wob = Math.sin(state.animT * 2.2) * 2.4 + state.headJolt;
      el.glowa.setAttribute('transform', 'rotate(' + (HEAD_TILT + wob).toFixed(2) + ' ' + HEAD_PIVOT + ')');
    }
  }

  /* ------------------------------- PĘTLA GRY ------------------------------- */

  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000 || 0));
    lastTs = ts;
    state.animT += dt;

    if (state.phase === 'running') updateRunning(dt);
    if (state.phase !== 'paused') updateFx(dt);
    updateChicken(dt);

    requestAnimationFrame(frame);
  }

  /* ------------------------------- ZDARZENIA -------------------------------- */

  el.field.addEventListener('pointermove', (e) => {
    if (state.phase !== 'running') return;
    const r = fieldRect();
    state.targetX = e.clientX - r.left;
  });

  el.field.addEventListener('pointerdown', (e) => {
    if (state.phase !== 'running') return;
    const r = fieldRect();
    state.targetX = e.clientX - r.left;
    e.preventDefault();
    swing();
  });

  el.overlayBtn.addEventListener('click', overlayAction);

  el.resetBtn.addEventListener('click', resetToStart);

  el.pauseBtn.addEventListener('click', togglePause);

  el.soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    el.soundBtn.setAttribute('aria-pressed', String(soundOn));
    if (soundOn) ensureAudio();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keys.left = true;
      if (state.phase === 'running') e.preventDefault();
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keys.right = true;
      if (state.phase === 'running') e.preventDefault();
    } else if (e.code === 'Space') {
      if (state.phase === 'running') {
        e.preventDefault();
        if (!e.repeat) swing();
      } else if (state.phase === 'start' || state.phase === 'over' || state.phase === 'paused') {
        e.preventDefault();
        if (!e.repeat) overlayAction();
      }
    } else if (e.code === 'Enter') {
      if (state.phase === 'start' || state.phase === 'over' || state.phase === 'paused') {
        e.preventDefault();
        if (!e.repeat) overlayAction();
      }
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state.phase === 'running' || state.phase === 'paused') {
        e.preventDefault();
        togglePause();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });

  window.addEventListener('resize', measure);

  /* --------------------------------- START ---------------------------------- */

  state.best = loadBest();
  measure();
  resetToStart();
  lastTs = performance.now();
  requestAnimationFrame(frame);

  // Ułatwienia do testów: ?auto=play | slice | dead oraz &ff=<sekundy>
  // (synchroniczne przewinięcie symulacji przed pierwszym renderem).
  const params = new URLSearchParams(location.search);
  const auto = params.get('auto');

  function fastForward(seconds) {
    const step = 1 / 60;
    const steps = Math.max(0, Math.round(seconds / step));
    for (let i = 0; i < steps; i += 1) {
      state.animT += step;
      if (state.phase === 'running') {
        if (auto === 'slice') {
          // bot testowy: biega za najniżej spadającą rzeczą i macha nożem
          let target = null;
          for (const it of items) {
            if (!it.dead && (!target || it.y > target.y)) target = it;
          }
          if (target) state.targetX = target.x;
          const slicing = Math.floor((i * step) / 0.42) !== Math.floor(((i + 1) * step) / 0.42);
          if (slicing) swing();
        }
        updateRunning(step);
        updateFx(step);
      }
      updateChicken(step);
    }
  }

  if (auto === 'play') {
    startGame();
    fastForward(Number(params.get('ff')) || 4.5);
  } else if (auto === 'slice') {
    startGame();
    fastForward(Number(params.get('ff')) || 6);
  } else if (auto === 'dead') {
    startGame();
    state.score = 120;
    renderHud();
    state.szwy = 1;
    loseStitch();
    fastForward(Number(params.get('ff')) || 0.55);
  }

})();
