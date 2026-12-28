/* =====================================================================
   WRATH OF OLYMPUS — Core 60fps Game Engine, Combat AI & UI Controller
   ===================================================================== */
(function () {
  'use strict';

  const SAVE_KEY = 'wrath_of_olympus_save_v1';
  const GRAVITY = 1680;
  const MOVE_BASE = 345;
  const JUMP_VEL = 660;
  const RANK_STEPS = [
    { min: 30, rank: 'Ω', label: 'غضب أوليمبوس' },
    { min: 20, rank: 'S', label: 'إلهي' },
    { min: 14, rank: 'A', label: 'أسطوري' },
    { min: 9, rank: 'B', label: 'قاتل' },
    { min: 5, rank: 'C', label: 'شرس' },
    { min: 1, rank: 'D', label: 'وحشي' },
  ];

  // ---------- Save / Load ----------
  function defaultSave() {
    return {
      orbs: 100,
      unlocked: 0, // highest unlocked chapter index (0..5)
      completed: [],
      bestCombo: 0,
      relics: {},
      upgrades: { blades: 1, health: 1, magic: 1, rage: 1 },
    };
  }
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return defaultSave();
      const d = JSON.parse(raw);
      return Object.assign(defaultSave(), d, {
        upgrades: Object.assign(defaultSave().upgrades, d.upgrades || {}),
        relics: Object.assign({}, d.relics || {}),
      });
    } catch { return defaultSave(); }
  }
  function persistSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {}
  }
  let save = loadSave();

  // ---------- DOM Refs ----------
  const $ = (id) => document.getElementById(id);
  const canvas = $('game-canvas');
  const renderer = new MythicRenderer(canvas);
  const titleEmbersCanvas = $('title-embers');
  const titleScreen = $('title-screen');
  const storyScreen = $('story-screen');
  const epilogueScreen = $('epilogue-screen');
  const hud = $('hud');
  const bannerOverlay = $('banner-overlay');

  // Preload all backdrops once
  const allBgs = GAME_STORY.chapters.map((c) => c.bg).concat(['assets/title_olympus.jpg', 'assets/bg_epilogue.jpg']);
  renderer.preloadImages(allBgs);

  // ---------- Viewport Resize ----------
  let W = 1280, H = 720, groundY = 605;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(320, window.innerWidth);
    H = Math.max(240, window.innerHeight);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    renderer.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Align fighter feet cleanly on the painted stone walkway (~84% height)
    groundY = Math.round(H * 0.845);
    if (state.player) {
      state.player.y = Math.min(state.player.y, groundY);
      state.player.x = Math.max(40, Math.min(W - 40, state.player.x));
    }
    state.groundY = groundY;

    // Title embers resize
    titleEmbersCanvas.width = W;
    titleEmbersCanvas.height = H;

    // Rotate hint for very narrow portrait phones
    const rh = $('rotate-hint');
    if (window.innerHeight > window.innerWidth * 1.15 && window.innerWidth < 520 && state.mode === 'combat') {
      rh.classList.add('show-hint');
    } else {
      rh.classList.remove('show-hint');
    }
  }
  window.addEventListener('resize', resize);

  // ---------- Game State ----------
  const state = {
    mode: 'title', // title | story | combat | paused | victory | defeat | epilogue
    chapterIdx: 0,
    chapter: GAME_STORY.chapters[0],
    waveIdx: 0,
    bossSpawned: false,
    time: 0,
    runTime: 0,
    runOrbs: 0,
    runBestCombo: 0,
    groundY: 605,
    hitstop: 0,
    shake: 0,
    camZoom: 1,
    camFocusX: null,
    camFocusY: null,
    flashAlpha: 0,
    flashColor: '#fff',
    lightningTimer: 2.5,
    combo: 0,
    comboTimer: 0,
    clashActive: false,
    clashVal: 22,
    clashTimer: 0,
    clashTarget: null,
    player: null,
    enemies: [],
    projectiles: [],
    telegraphs: [],
    slashes: [],
    rings: [],
    particles: [],
    popups: [],
    orbs: [],
    ghosts: [],
    relics: save.relics,
  };

  let nextEntityId = 1;
  let lastFrame = performance.now();
  let bannerTimer = null;
  let storyBeat = 0;
  let storyTypeTimer = null;
  let storyFullText = '';
  let storyDoneTyping = false;

  // ---------- Input Manager (Keyboard + Multi-Touch) ----------
  const input = { left: false, right: false, jump: false, parry: false };
  const padState = { activeId: null, startX: 0 };

  function pressAction(act) {
    audioFX.unlock();
    if (state.mode !== 'combat') return;
    if (act === 'left') input.left = true;
    else if (act === 'right') input.right = true;
    else if (act === 'jump') { input.jump = true; doJump(); }
    else if (act === 'light') doAttack('light');
    else if (act === 'heavy') doAttack('heavy');
    else if (act === 'dodge') doDodge();
    else if (act === 'parry') { input.parry = true; startParry(); }
    else if (act === 'rage') doRage();
    else if (act === 'finisher') tryFinisher();
  }
  function releaseAction(act) {
    if (act === 'left') input.left = false;
    else if (act === 'right') input.right = false;
    else if (act === 'jump') input.jump = false;
    else if (act === 'parry') {
      input.parry = false;
      if (state.player && state.player.state === 'parry') state.player.state = 'idle';
    }
  }

  // Keyboard bindings
  const keyMap = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
    KeyJ: 'light', KeyZ: 'light',
    KeyK: 'heavy', KeyX: 'heavy',
    KeyL: 'parry', KeyC: 'parry',
    ShiftLeft: 'dodge', ShiftRight: 'dodge',
    KeyU: 'rage', KeyV: 'rage',
    KeyF: 'finisher', KeyE: 'finisher',
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state.mode === 'combat') togglePause(true);
      else if (state.mode === 'paused') togglePause(false);
      return;
    }
    if (state.clashActive && (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyF')) {
      tapClash();
      return;
    }
    if (state.mode === 'story' && (e.code === 'Space' || e.code === 'Enter')) {
      advanceStory();
      return;
    }
    const act = keyMap[e.code];
    if (!act) return;
    if (e.repeat && (act === 'jump' || act === 'dodge' || act === 'light' || act === 'heavy' || act === 'rage' || act === 'finisher')) return;
    e.preventDefault();
    pressAction(act);
  });
  window.addEventListener('keyup', (e) => {
    const act = keyMap[e.code];
    if (act) releaseAction(act);
  });

  // Bind mobile touch action buttons with Pointer Events (full multi-touch!)
  document.querySelectorAll('.act-btn').forEach((btn) => {
    const act = btn.dataset.key;
    const down = (e) => {
      e.preventDefault();
      btn.classList.add('active');
      if (state.clashActive && (act === 'light' || act === 'heavy')) tapClash();
      else pressAction(act);
    };
    const up = (e) => {
      e.preventDefault();
      btn.classList.remove('active');
      releaseAction(act);
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  });

  // Smooth hybrid virtual D-Pad / joystick
  const movePad = $('move-pad');
  const padKnob = $('pad-knob');
  const btnLeft = $('btn-left');
  const btnRight = $('btn-right');

  function updatePad(clientX) {
    const rect = movePad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const dx = clientX - cx;
    const maxR = rect.width * 0.36;
    const clamped = Math.max(-maxR, Math.min(maxR, dx));
    padKnob.style.transform = `translate(calc(-50% + ${clamped}px), -50%)`;
    input.left = dx < -10;
    input.right = dx > 10;
    btnLeft.classList.toggle('active', input.left);
    btnRight.classList.toggle('active', input.right);
  }
  function resetPad() {
    padState.activeId = null;
    padKnob.style.transform = 'translate(-50%, -50%)';
    input.left = false;
    input.right = false;
    btnLeft.classList.remove('active');
    btnRight.classList.remove('active');
  }
  movePad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audioFX.unlock();
    padState.activeId = e.pointerId;
    movePad.setPointerCapture(e.pointerId);
    updatePad(e.clientX);
  });
  movePad.addEventListener('pointermove', (e) => {
    if (e.pointerId === padState.activeId) { e.preventDefault(); updatePad(e.clientX); }
  });
  movePad.addEventListener('pointerup', (e) => { if (e.pointerId === padState.activeId) resetPad(); });
  movePad.addEventListener('pointercancel', (e) => { if (e.pointerId === padState.activeId) resetPad(); });

  // ---------- Helpers ----------
  function showBanner(eyebrow, title, sub, ms = 1900, cb) {
    $('banner-eyebrow').textContent = eyebrow;
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub || '';
    bannerOverlay.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      bannerOverlay.classList.add('hidden');
      if (cb) cb();
    }, ms);
  }

  function addPopup(x, y, text, color = '#fff', size = 20) {
    state.popups.push({ x, y, text, color, size, vy: -78, life: 0.78, maxLife: 0.78 });
  }

  function burstParticles(x, y, count, color, speed = 260, size = 4, glow = true) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.85) * speed;
      state.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 90,
        size: size * (0.6 + Math.random() * 0.8),
        color,
        life: 0.3 + Math.random() * 0.45,
        maxLife: 0.75,
        glow,
        shrink: true,
        grav: 460,
      });
    }
  }

  function spawnOrbs(x, y, redCount, greenCount = 0, blueCount = 0) {
    const push = (kind, n) => {
      for (let i = 0; i < n; i++) {
        state.orbs.push({
          kind,
          x: x + (Math.random() - 0.5) * 30,
          y: y - 28,
          vx: (Math.random() - 0.5) * 260,
          vy: -240 - Math.random() * 200,
          r: kind === 'red' ? 6.5 : 8,
          phase: Math.random() * Math.PI * 2,
          val: kind === 'red' ? 12 : kind === 'green' ? 22 : 24,
        });
      }
    };
    push('red', redCount);
    push('green', greenCount);
    push('blue', blueCount);
  }

  function addCombo(hits = 1) {
    state.combo += hits;
    state.comboTimer = 3.2;
    if (state.combo > state.runBestCombo) state.runBestCombo = state.combo;
    if (state.combo > save.bestCombo) { save.bestCombo = state.combo; persistSave(); }
    const w = $('combo-widget');
    w.classList.remove('pop');
    void w.offsetWidth;
    w.classList.add('pop');
  }

  function calcMaxHp() { return 120 + (save.upgrades.health - 1) * 35; }
  function calcDmgMult() { return 1 + (save.upgrades.blades - 1) * 0.2; }
  function calcMagicMult() { return 1 + (save.upgrades.magic - 1) * 0.22; }
  function calcRageMult() { return 1 + (save.upgrades.rage - 1) * 0.18; }

  // ---------- Player Factory & Actions ----------
  function makePlayer() {
    const maxHp = calcMaxHp();
    return {
      x: W * 0.28,
      y: groundY,
      vx: 0,
      vy: 0,
      dir: 1,
      w: 44,
      h: 96,
      hp: maxHp,
      maxHp,
      magic: 100,
      maxMagic: 100,
      rage: 35,
      maxRage: 100,
      rageActive: false,
      rageTime: 0,
      state: 'idle',
      jumpsLeft: 2,
      wingTimer: 0,
      dodgeTimer: 0,
      dodgeCd: 0,
      invuln: 0,
      hurtTimer: 0,
      parryWindow: 0,
      comboStep: 0,
      comboWindow: 0,
      attackKind: 'light',
      attackTimer: 0,
      attackDur: 0.26,
      attackProg: 0,
      attackHitIds: new Set(),
      queuedAttack: null,
    };
  }

  function doJump() {
    const p = state.player;
    if (!p || p.state === 'dodge' || state.clashActive) return;
    if (p.jumpsLeft > 0) {
      const isDouble = p.jumpsLeft === 1;
      p.vy = isDouble ? -JUMP_VEL * 0.92 : -JUMP_VEL;
      p.jumpsLeft--;
      p.state = 'jump';
      if (isDouble) {
        p.wingTimer = 0.42;
        burstParticles(p.x, p.y - 36, 12, '#f5d282', 190, 4);
      } else {
        burstParticles(p.x, groundY, 8, '#c2b39c', 110, 3.5, false);
      }
      audioFX.jump(isDouble);
    }
  }

  function doDodge() {
    const p = state.player;
    if (!p || p.dodgeCd > 0 || state.clashActive) return;
    const boots = !!save.relics.hermes_boots;
    p.state = 'dodge';
    p.dodgeTimer = boots ? 0.26 : 0.22;
    p.dodgeCd = boots ? 0.42 : 0.56;
    p.invuln = p.dodgeTimer + 0.08;
    const moveDir = input.right ? 1 : input.left ? -1 : p.dir;
    p.dir = moveDir;
    p.vx = moveDir * (boots ? 760 : 610);
    p.vy = Math.min(0, p.vy);
    p.attackTimer = 0;
    audioFX.dodge();
    burstParticles(p.x, p.y - 32, 10, boots ? '#46f5a4' : '#e6d5b8', 180, 3.5);
  }

  function startParry() {
    const p = state.player;
    if (!p || p.state === 'dodge' || state.clashActive) return;
    p.state = 'parry';
    p.parryWindow = 0.24; // generous crisp perfect-parry window!
    p.attackTimer = 0;
    p.vx *= 0.25;
  }

  function doAttack(kind) {
    const p = state.player;
    if (!p || state.clashActive) return;
    if (p.state === 'attack') {
      if (p.attackProg > 0.36) p.queuedAttack = kind;
      return;
    }
    if (p.state === 'dodge') return;

    p.attackKind = kind;
    p.state = 'attack';
    p.attackHitIds.clear();

    if (kind === 'heavy') {
      p.comboStep = 0;
      p.attackDur = 0.36;
      p.attackTimer = p.attackDur;
      p.attackProg = 0;
      p.vx = p.dir * 220;
      audioFX.heavySlash();
      const cestus = !!save.relics.cestus;
      state.slashes.push({
        x: p.x + p.dir * 44, y: p.y - 54, dir: p.dir,
        r: cestus ? 96 : 80, arc: 2.35, angle: -0.2,
        color: cestus ? '#ffd24d' : (p.rageActive ? '#ff2a14' : '#ff7b1e'),
        thick: cestus ? 24 : 18, life: 0.24, maxLife: 0.24,
      });
      if (cestus) {
        state.rings.push({ x: p.x + p.dir * 70, y: groundY - 4, r: 22, grow: 145, color: '#ffae38', thick: 8, life: 0.32, maxLife: 0.32, flat: true });
        state.shake = Math.max(state.shake, 9);
      }
    } else {
      if (p.comboWindow <= 0) p.comboStep = 0;
      const step = p.comboStep % 4;
      p.comboStep++;
      p.comboWindow = 0.62;
      p.attackDur = step === 3 ? 0.30 : 0.21;
      p.attackTimer = p.attackDur;
      p.attackProg = 0;
      p.vx = p.dir * (step === 3 ? 250 : 145);
      audioFX.chainSlash(step);
      state.slashes.push({
        x: p.x + p.dir * (38 + step * 8), y: p.y - 56, dir: p.dir,
        r: step === 3 ? 98 : 74, arc: step === 3 ? 2.6 : 1.85,
        angle: [-0.35, 0.3, -0.15, 0.0][step],
        color: p.rageActive ? '#ff2610' : (step === 3 ? '#ffcf54' : '#ff7f24'),
        thick: step === 3 ? 20 : 13, life: 0.19, maxLife: 0.19,
      });
    }
  }

  function doRage() {
    const p = state.player;
    if (!p || p.rageActive || p.rage < 100 || state.clashActive) return;
    p.rageActive = true;
    p.rageTime = 7.5 * calcRageMult();
    p.rage = 0;
    p.invuln = 0.7;
    state.flashColor = '#ff3a1a';
    state.flashAlpha = 0.42;
    state.shake = 14;
    state.hitstop = 0.07;
    audioFX.rageRoar();
    addPopup(p.x, p.y - 126, 'غضب إسبرطة!', '#ffdf78', 26);
    state.rings.push({ x: p.x, y: p.y - 52, r: 24, grow: 280, color: '#ff4522', thick: 12, life: 0.42, maxLife: 0.42 });
    burstParticles(p.x, p.y - 52, 34, '#ff6526', 380, 5.5);

    // Damage & knock nearby foes immediately!
    const mMult = calcMagicMult();
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.abs(e.x - p.x) < 280) {
        damageEnemy(e, Math.round(52 * mMult), true, '#ff6024');
      }
    }

    // Hades Relic: unleash spectral soul missiles!
    if (save.relics.hades_claws) {
      const t = findClosestEnemy();
      const dir = t ? Math.sign(t.x - p.x) || 1 : p.dir;
      for (let i = 0; i < 3; i++) {
        state.projectiles.push({
          fromPlayer: true, kind: 'soul',
          x: p.x + dir * 24, y: p.y - 60 - i * 18,
          vx: dir * (480 + i * 70), vy: (i - 1) * 35,
          r: 13, dmg: Math.round(45 * mMult), color: '#45f5c6', life: 2.2,
        });
      }
    }

    // Helios Relic: blinding solar stun burst!
    if (save.relics.helios_head) {
      state.flashColor = '#ffe998';
      state.flashAlpha = 0.55;
      addPopup(p.x, p.y - 156, '☀ وهج هيليوس!', '#ffe378', 20);
      for (const e of state.enemies) {
        if (!e.dead && Math.abs(e.x - p.x) < 420) {
          e.stunTimer = Math.max(e.stunTimer || 0, 2.1);
          damageEnemy(e, Math.round(38 * mMult), false, '#ffcf54');
        }
      }
    }
  }

  function findClosestEnemy() {
    let best = null, bestD = Infinity;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = Math.abs(e.x - state.player.x);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function findFinishableEnemy() {
    let best = null, bestD = 260;
    for (const e of state.enemies) {
      if (e.dead || !e.canFinish) continue;
      const d = Math.abs(e.x - state.player.x);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function tryFinisher() {
    const target = findFinishableEnemy();
    if (!target || state.clashActive) return;

    // Final Zeus Clash Interactive QTE!
    if (target.isBoss && target.id === 'zeus' && !target.clashedOnce) {
      target.clashedOnce = true;
      state.clashActive = true;
      state.clashVal = 24;
      state.clashTimer = 0;
      state.clashTarget = target;
      $('clash-hud').classList.remove('hidden');
      $('btn-finisher').classList.add('hidden');
      state.camZoom = 1.24;
      audioFX.thunder();
      return;
    }

    // Dramatic Cinematic QTE Finisher!
    const p = state.player;
    p.x = target.x - Math.sign(target.x - p.x || 1) * 58;
    p.dir = target.x >= p.x ? 1 : -1;
    p.invuln = 0.9;
    state.hitstop = 0.11;
    state.shake = 22;
    state.flashColor = '#ffde8a';
    state.flashAlpha = 0.55;
    state.camZoom = 1.22;
    audioFX.finisherBoom();
    burstParticles(target.x, target.y - target.h * 0.55, 42, '#ff5422', 420, 6);
    state.rings.push({ x: target.x, y: target.y - target.h * 0.55, r: 20, grow: 260, color: '#ffdf78', thick: 12, life: 0.45, maxLife: 0.45 });
    addPopup(target.x, target.y - target.h - 24, 'إعدام إسبرطي!', '#ffdf78', 28);
    addCombo(5);
    target.canFinish = false;
    damageEnemy(target, 9999, true, '#ffea80');
    spawnOrbs(target.x, target.y, target.isBoss ? 12 : 4, target.isBoss ? 4 : 2, 1);
  }

  function tapClash() {
    if (!state.clashActive) return;
    state.clashVal = Math.min(100, state.clashVal + 13);
    $('clash-fill').style.width = state.clashVal + '%';
    audioFX.hitImpact(true);
    state.shake = 11;
    const t = state.clashTarget;
    if (t) burstParticles(t.x, t.y - 100, 12, '#ffe073', 320, 5);
    if (state.clashVal >= 100) {
      state.clashActive = false;
      $('clash-hud').classList.add('hidden');
      state.camZoom = 1;
      if (t) {
        t.canFinish = false;
        audioFX.finisherBoom();
        state.flashColor = '#fff6cf';
        state.flashAlpha = 0.82;
        state.shake = 26;
        addPopup(t.x, t.y - 160, 'سقط ملك الآلهة!', '#ffe37a', 30);
        damageEnemy(t, 9999, true, '#ffe37a');
      }
    }
  }

  // ---------- Enemy & Boss Spawning ----------
  function spawnEnemy(type, xNorm) {
    const specs = {
      undead: { hp: 82 + state.chapterIdx * 18, w: 40, h: 86, speed: 125, dmg: 12, range: 64, cd: 1.55, orbs: 3 },
      hound: { hp: 64 + state.chapterIdx * 14, w: 56, h: 52, speed: 225, dmg: 14, range: 66, cd: 1.25, orbs: 3 },
      guard: { hp: 135 + state.chapterIdx * 24, w: 48, h: 100, speed: 95, dmg: 18, range: 76, cd: 1.85, orbs: 4, shield: true },
      centaur: { hp: 165 + state.chapterIdx * 28, w: 74, h: 112, speed: 165, dmg: 22, range: 108, cd: 2.0, orbs: 5 },
      harpy: { hp: 62 + state.chapterIdx * 14, w: 44, h: 66, speed: 195, dmg: 13, range: 58, cd: 1.75, orbs: 3, flying: true },
    };
    const s = specs[type] || specs.undead;
    const x = Math.max(80, Math.min(W - 80, xNorm * W));
    const y = s.flying ? groundY - 115 : groundY;
    state.enemies.push({
      id: nextEntityId++,
      isBoss: false,
      type,
      x, y, vx: 0, vy: 0,
      dir: x > state.player.x ? -1 : 1,
      w: s.w, h: s.h,
      hp: s.hp, maxHp: s.hp,
      speed: s.speed,
      dmg: s.dmg + state.chapterIdx * 2,
      range: s.range,
      cd: s.cd,
      atkCd: 0.7 + Math.random() * 0.8,
      orbs: s.orbs,
      shield: !!s.shield,
      guardBroken: false,
      flying: !!s.flying,
      hitFlash: 0,
      stunTimer: 0,
      attacking: false,
      attackTimer: 0,
      attackProg: 0,
      attackDealt: false,
      canFinish: false,
      dead: false,
      deathAlpha: 1,
    });
    burstParticles(x, y - 35, 16, '#ff8a36', 200, 4);
  }

  function spawnBoss() {
    state.bossSpawned = true;
    const bData = state.chapter.boss;
    const x = state.player.x < W * 0.5 ? W * 0.78 : W * 0.22;
    const boss = {
      id: bData.id,
      name: bData.name,
      title: bData.title,
      color: bData.color,
      accent: bData.accent,
      isBoss: true,
      x, y: groundY, vx: 0, vy: 0,
      dir: x > state.player.x ? -1 : 1,
      w: 84, h: 162,
      hp: bData.hp, maxHp: bData.hp,
      orbReward: bData.orbReward,
      phase: 1,
      twoPhase: !!bData.twoPhase,
      patternIdx: 0,
      actionCd: 1.4,
      windup: 0,
      pendingMove: null,
      attacking: false,
      attackTimer: 0,
      attackDur: 0.45,
      attackProg: 0,
      attackDealt: false,
      hitFlash: 0,
      stunTimer: 0,
      canFinish: false,
      clashedOnce: false,
      dead: false,
      deathAlpha: 1,
    };
    state.enemies.push(boss);
    $('boss-name').textContent = bData.name;
    $('boss-subtitle').textContent = bData.title;
    $('boss-hud').classList.remove('hidden');
    $('wave-badge').classList.add('hidden');
    renderer.triggerLightning(boss.x / W, bData.color);
    audioFX.thunder();
    audioFX.warHorn();
    audioFX.setCombatIntensity(true, true);
    state.shake = 15;
    showBanner('مواجهة إلهية', bData.name, bData.title, 1800);
  }

  function damageEnemy(e, rawDmg, heavy, col = '#fff2c4') {
    if (e.dead) return;
    // Heavy shield bearer blocks light attacks from the front
    if (e.shield && !e.guardBroken && !heavy) {
      e.guardBroken = false;
      const blocked = Math.max(4, Math.round(rawDmg * 0.25));
      e.hp -= blocked;
      e.hitFlash = 0.08;
      addPopup(e.x, e.y - e.h - 10, 'درع! استخدم الثقيل', '#ffd268', 13);
      audioFX.parryClang(false);
      burstParticles(e.x + e.dir * 20, e.y - 52, 8, '#ffd268', 170, 3);
      return;
    }
    if (e.shield && heavy && !e.guardBroken) {
      e.guardBroken = true;
      e.stunTimer = 1.4;
      addPopup(e.x, e.y - e.h - 22, 'تحطم الدرع!', '#ffaa38', 18);
      audioFX.parryClang(true);
    }

    const dmg = Math.round(rawDmg);
    e.hp -= dmg;
    e.hitFlash = 0.11;
    if (!e.isBoss || heavy) e.vx = (state.player.x < e.x ? 1 : -1) * (heavy ? 240 : 120);
    burstParticles(e.x, e.y - e.h * 0.55, heavy ? 18 : 10, heavy ? '#ff992e' : '#ff4b2b', heavy ? 300 : 210, heavy ? 4.5 : 3.5);
    addPopup(e.x + (Math.random() - 0.5) * 24, e.y - e.h - 6, String(dmg), col, heavy ? 24 : 18);
    audioFX.hitImpact(heavy);

    // Health siphon during Spartan Rage!
    if (state.player.rageActive && rawDmg < 5000) {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + (heavy ? 6 : 3));
    }

    // Charge Rage meter
    if (!state.player.rageActive && rawDmg < 5000) {
      state.player.rage = Math.min(100, state.player.rage + (heavy ? 7.5 : 4.2) * calcRageMult());
    }

    // Finisher threshold!
    if (e.isBoss && e.hp > 0 && e.hp <= e.maxHp * 0.14 && !e.canFinish) {
      e.canFinish = true;
      e.stunTimer = Math.max(e.stunTimer, 4.5);
      addPopup(e.x, e.y - e.h - 32, 'Ω إعدام!', '#ffdf5e', 24);
    } else if (!e.isBoss && e.hp > 0 && e.hp <= e.maxHp * 0.28) {
      e.canFinish = true;
    }

    // Boss Phase 2 Shift at 50% HP
    if (e.isBoss && e.phase === 1 && e.hp > 0 && e.hp <= e.maxHp * 0.5) {
      e.phase = 2;
      e.stunTimer = 0;
      e.actionCd = 0.8;
      state.shake = 18;
      state.flashColor = e.color;
      state.flashAlpha = 0.36;
      renderer.triggerLightning(e.x / W, e.color);
      audioFX.thunder();
      addPopup(e.x, e.y - e.h - 30, 'الطور الثاني: غضب مضاعف!', e.color, 22);
      state.rings.push({ x: e.x, y: e.y - 80, r: 24, grow: 260, color: e.color, thick: 10, life: 0.45, maxLife: 0.45 });
    }

    if (e.hp <= 0) {
      e.hp = 0;
      e.dead = true;
      e.canFinish = false;
      e.deathAlpha = 1;
      if (e.isBoss) {
        onBossDefeated(e);
      } else {
        burstParticles(e.x, e.y - 45, 22, '#ff6228', 290, 4.5);
        spawnOrbs(e.x, e.y, e.orbs, Math.random() < 0.42 ? 1 : 0, Math.random() < 0.35 ? 1 : 0);
      }
    }
  }

  function damagePlayer(amount, srcX) {
    const p = state.player;
    if (!p || p.invuln > 0 || state.mode !== 'combat' || state.clashActive) return;

    // Check Parry / Block!
    if (p.state === 'parry') {
      if (p.parryWindow > 0) {
        // PERFECT PARRY!
        audioFX.parryClang(true);
        state.hitstop = 0.08;
        state.shake = 12;
        state.flashColor = '#ffe48a';
        state.flashAlpha = 0.3;
        p.rage = Math.min(100, p.rage + 24 * calcRageMult());
        p.magic = Math.min(100, p.magic + 15);
        addPopup(p.x, p.y - 118, 'صدٌ مثالي!', '#ffe57a', 22);
        state.rings.push({ x: p.x + p.dir * 26, y: p.y - 54, r: 16, grow: 140, color: '#ffe57a', thick: 8, life: 0.28, maxLife: 0.28 });
        // Stun nearby attacker
        for (const e of state.enemies) {
          if (!e.dead && Math.abs(e.x - p.x) < 190) {
            e.stunTimer = Math.max(e.stunTimer, e.isBoss ? 1.8 : 2.2);
            e.attacking = false;
            e.windup = 0;
          }
        }
        return;
      } else {
        // Normal block reduces damage by 70%
        amount = Math.round(amount * 0.3);
        audioFX.parryClang(false);
        addPopup(p.x, p.y - 106, `صد -${amount}`, '#f0c878', 15);
      }
    } else {
      audioFX.playerHurt();
      addPopup(p.x, p.y - 106, `-${amount}`, '#ff4e3b', 18);
      p.vx = (p.x >= srcX ? 1 : -1) * 180;
    }

    p.hp = Math.max(0, p.hp - amount);
    p.hurtTimer = 0.28;
    p.invuln = 0.42;
    state.shake = Math.max(state.shake, 10);
    if (p.state !== 'parry') state.combo = 0;
    burstParticles(p.x, p.y - 54, 14, '#ff331f', 220, 4);

    if (p.hp <= 0) {
      onPlayerDefeat();
    }
  }

  // ---------- Boss AI Pattern Engine ----------
  function updateBossAI(b, dt) {
    if (b.stunTimer > 0) { b.stunTimer -= dt; b.vx *= 0.85; return; }
    const p = state.player;
    const dx = p.x - b.x;
    const dist = Math.abs(dx);
    if (!b.attacking && b.windup <= 0) b.dir = dx >= 0 ? 1 : -1;

    // Handle active windup telegraph -> execute
    if (b.windup > 0) {
      b.windup -= dt;
      if (b.windup <= 0 && b.pendingMove) {
        executeBossMove(b, b.pendingMove);
        b.pendingMove = null;
      }
      return;
    }

    // Active attack animation
    if (b.attacking) {
      b.attackTimer -= dt;
      b.attackProg = 1 - Math.max(0, b.attackTimer / b.attackDur);
      if (!b.attackDealt && b.attackProg > 0.42) {
        b.attackDealt = true;
        if (Math.abs(p.x - b.x) < 128 && Math.abs(p.y - b.y) < 110) {
          damagePlayer(b.phase === 2 ? 22 : 16, b.x);
        }
      }
      if (b.attackTimer <= 0) { b.attacking = false; b.attackProg = 0; }
      return;
    }

    // Move smoothly toward ideal combat spacing
    const moveSpd = (b.id === 'hermes' ? 230 : b.id === 'hercules' ? 120 : 145) * (b.phase === 2 ? 1.25 : 1);
    const ideal = b.id === 'helios' ? 280 : b.id === 'poseidon' ? 210 : 145;
    if (dist > ideal) b.vx = b.dir * moveSpd;
    else if (dist < 78) b.vx = -b.dir * moveSpd * 0.5;
    else b.vx *= 0.82;

    b.actionCd -= dt * (b.phase === 2 ? 1.32 : 1);
    if (b.actionCd <= 0) {
      const patterns = ['melee', 'special', 'ranged'];
      const move = patterns[b.patternIdx % patterns.length];
      b.patternIdx++;
      b.windup = b.id === 'hermes' ? 0.34 : 0.48;
      b.pendingMove = move;
      b.actionCd = b.phase === 2 ? 1.55 : 2.15;
    }
  }

  function executeBossMove(b, move) {
    const p = state.player;
    const d = b.dir;

    if (move === 'melee') {
      b.attacking = true;
      b.attackDur = b.id === 'hermes' ? 0.32 : 0.46;
      b.attackTimer = b.attackDur;
      b.attackDealt = false;
      b.vx = d * (b.id === 'hermes' ? 540 : b.id === 'hercules' ? 390 : 310);
      audioFX.heavySlash();
      state.slashes.push({
        x: b.x + d * 68, y: b.y - 84, dir: d,
        r: 96, arc: 2.0, angle: 0.1, color: b.color, thick: 18, life: 0.24, maxLife: 0.24,
      });
    } else if (move === 'ranged') {
      const kind = b.id === 'poseidon' ? 'wave' : b.id === 'hades' ? 'soul' : b.id === 'hermes' ? 'cyclone' : 'orb';
      const count = b.phase === 2 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        state.projectiles.push({
          fromPlayer: false, kind,
          x: b.x + d * 56,
          y: kind === 'wave' ? groundY - 38 : (groundY - 62 - i * 48),
          vx: d * ((b.id === 'hermes' ? 460 : 350) + i * 70),
          vy: 0,
          r: kind === 'wave' ? 28 : 16,
          dmg: b.phase === 2 ? 20 : 15,
          color: b.color,
          life: 3.2,
        });
      }
      audioFX.chainSlash(2);
    } else {
      // Signature telegraphed Arena Pillar / Lightning / Slam!
      const strikes = b.phase === 2 ? 3 : 2;
      for (let i = 0; i < strikes; i++) {
        const tx = Math.max(70, Math.min(W - 70, p.x + (i === 0 ? 0 : (i === 1 ? 150 : -150))));
        state.telegraphs.push({
          kind: b.id === 'hercules' ? 'ring' : 'pillar',
          x: tx, w: 66, r: 105,
          color: b.color,
          dmg: b.phase === 2 ? 24 : 18,
          life: 0.72 + i * 0.12,
          maxLife: 0.72 + i * 0.12,
        });
      }
      if (b.id === 'hercules') {
        state.shake = 14;
        burstParticles(b.x, groundY, 20, '#ff9c36', 280, 5);
      }
      audioFX.thunder();
    }
  }

  // ---------- Regular Enemy AI ----------
  function updateEnemyAI(e, dt) {
    if (e.stunTimer > 0) { e.stunTimer -= dt; e.vx *= 0.85; return; }
    const p = state.player;
    const dx = p.x - e.x;
    const dist = Math.abs(dx);
    if (!e.attacking) e.dir = dx >= 0 ? 1 : -1;

    if (e.flying) {
      const targetY = groundY - 125 + Math.sin(state.time * 3 + e.id) * 28;
      e.y += (targetY - e.y) * Math.min(1, dt * 3);
    }

    if (e.attacking) {
      e.attackTimer -= dt;
      e.attackProg = 1 - Math.max(0, e.attackTimer / 0.36);
      if (!e.attackDealt && e.attackProg > 0.5) {
        e.attackDealt = true;
        if (Math.abs(p.x - e.x) < e.range + 16 && Math.abs(p.y - e.y) < 92) {
          damagePlayer(e.dmg, e.x);
        }
      }
      if (e.attackTimer <= 0) { e.attacking = false; e.atkCd = e.cd; }
      return;
    }

    if (dist > e.range * 0.85) {
      e.vx = e.dir * e.speed;
    } else {
      e.vx *= 0.78;
      e.atkCd -= dt;
      if (e.atkCd <= 0) {
        e.attacking = true;
        e.attackTimer = 0.36;
        e.attackDealt = false;
        if (e.type === 'hound' || e.type === 'centaur') e.vx = e.dir * 320;
      }
    }
  }

  // ---------- Victory / Defeat / Progression ----------
  function onBossDefeated(boss) {
    audioFX.bossDefeat();
    audioFX.setCombatIntensity(false, false);
    state.flashColor = '#fff4d4';
    state.flashAlpha = 0.75;
    state.shake = 24;
    state.hitstop = 0.14;
    state.camZoom = 1.15;
    spawnOrbs(boss.x, boss.y - 60, 14, 4, 2);

    const reward = boss.orbReward;
    save.orbs += reward;
    state.runOrbs += reward;
    if (!save.completed.includes(state.chapterIdx)) save.completed.push(state.chapterIdx);
    if (state.chapterIdx + 1 > save.unlocked && state.chapterIdx + 1 < GAME_STORY.chapters.length) {
      save.unlocked = state.chapterIdx + 1;
    }

    // Relic unlock!
    const relic = state.chapter.relic;
    if (relic) {
      save.relics[relic.id] = true;
      state.relics = save.relics;
    }
    persistSave();

    // Epic World Consequence banner -> Victory modal (or Epilogue after Ch 6!)
    setTimeout(() => {
      state.camZoom = 1;
      showBanner('سقوط إله', boss.name + ' هُزم!', state.chapter.consequence, 2700, () => {
        if (state.chapterIdx >= GAME_STORY.chapters.length - 1) {
          showEpilogue();
        } else {
          showVictoryModal(boss, relic);
        }
      });
    }, 650);
  }

  function showVictoryModal(boss, relic) {
    state.mode = 'victory';
    $('victory-title').textContent = `سقط ${boss.name}!`;
    $('victory-consequence').textContent = state.chapter.consequence;
    const relBox = $('victory-relic');
    if (relic) {
      relBox.classList.remove('hidden');
      relBox.textContent = `أثر إلهي جديد: ${relic.icon} ${relic.name} — ${relic.desc}`;
    } else {
      relBox.classList.add('hidden');
    }
    $('vic-combo').textContent = String(state.runBestCombo);
    $('vic-orbs').textContent = String(state.runOrbs);
    const m = Math.floor(state.runTime / 60);
    const s = Math.floor(state.runTime % 60).toString().padStart(2, '0');
    $('vic-time').textContent = `${m}:${s}`;
    $('victory-modal').classList.remove('hidden');
    hud.classList.add('hidden');
  }

  function showEpilogue() {
    state.mode = 'epilogue';
    hud.classList.add('hidden');
    $('epi-combo').textContent = String(save.bestCombo);
    $('epi-orbs').textContent = String(save.orbs);
    epilogueScreen.classList.add('active');
    audioFX.warHorn();
  }

  function onPlayerDefeat() {
    state.mode = 'defeat';
    audioFX.setCombatIntensity(false, false);
    audioFX.thunder();
    $('defeat-modal').classList.remove('hidden');
    hud.classList.add('hidden');
    $('btn-finisher').classList.add('hidden');
    $('clash-hud').classList.add('hidden');
    state.clashActive = false;
  }

  // ---------- Main Update Loop ----------
  function update(dt) {
    state.time += dt;

    // Gentle lightning ambience on rain/storm chapters
    if (state.mode === 'combat' && (state.chapter.weather === 'rain' || state.chapter.weather === 'storm')) {
      state.lightningTimer -= dt;
      if (state.lightningTimer <= 0) {
        state.lightningTimer = 4.2 + Math.random() * 5.2;
        renderer.triggerLightning(0.15 + Math.random() * 0.7, state.chapter.weather === 'storm' ? '#ffe599' : '#d2f6ff');
        state.flashColor = '#ffffff';
        state.flashAlpha = 0.12;
      }
    }

    // Decay screen FX smoothly
    state.shake = Math.max(0, state.shake - dt * 48);
    state.flashAlpha = Math.max(0, state.flashAlpha - dt * 2.2);
    if (!state.clashActive && state.camZoom !== 1) {
      state.camZoom += (1 - state.camZoom) * Math.min(1, dt * 6);
    }

    if (state.mode !== 'combat') return;

    // Clash mini-game decay & camera lock
    if (state.clashActive) {
      state.clashTimer += dt;
      state.clashVal = Math.max(4, state.clashVal - dt * 15);
      $('clash-fill').style.width = state.clashVal + '%';
      if (state.clashTarget) {
        state.camFocusX = (state.player.x + state.clashTarget.x) * 0.5;
        state.camFocusY = groundY - 90;
      }
      return;
    }

    // Hitstop freeze frames for juicy impacts!
    if (state.hitstop > 0) { state.hitstop -= dt; return; }

    state.runTime += dt;
    const p = state.player;
    state.camFocusX = W * 0.5 + (p.x - W * 0.5) * 0.18;
    state.camFocusY = H * 0.5;

    // Player timers
    p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtTimer = Math.max(0, p.hurtTimer - dt);
    p.wingTimer = Math.max(0, p.wingTimer - dt);
    p.comboWindow = Math.max(0, p.comboWindow - dt);
    if (p.parryWindow > 0) p.parryWindow -= dt;

    if (p.rageActive) {
      p.rageTime -= dt;
      if (Math.random() < 0.45) {
        state.particles.push({
          x: p.x + (Math.random() - 0.5) * 44, y: p.y - 10 - Math.random() * 76,
          vx: (Math.random() - 0.5) * 40, vy: -120 - Math.random() * 80,
          size: 3.5 + Math.random() * 3, color: '#ff5222', life: 0.35, maxLife: 0.35, glow: true, shrink: true, grav: -60,
        });
      }
      if (p.rageTime <= 0) { p.rageActive = false; }
    }

    // Combo decay
    if (state.combo > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 0;
    }

    // Player state updates
    const speedBoost = p.rageActive ? 1.24 : 1;
    if (p.state === 'dodge') {
      p.dodgeTimer -= dt;
      state.ghosts.push({
        x: p.x, y: p.y, dir: p.dir, alpha: 0.36,
        color: save.relics.hermes_boots ? 'rgba(68, 245, 168, 0.55)' : 'rgba(255, 120, 48, 0.45)',
      });
      if (p.dodgeTimer <= 0) { p.state = 'idle'; p.vx *= 0.35; }
    } else if (p.state === 'attack') {
      p.attackTimer -= dt;
      p.attackProg = 1 - Math.max(0, p.attackTimer / p.attackDur);
      p.vx *= 0.84;

      // Active hit detection arc!
      if (p.attackProg >= 0.18 && p.attackProg <= 0.78) {
        const reach = p.attackKind === 'heavy' ? (save.relics.cestus ? 158 : 138) : 126;
        const baseDmg = p.attackKind === 'heavy' ? (save.relics.cestus ? 52 : 36) : (p.comboStep % 4 === 0 ? 30 : 20);
        const dmg = baseDmg * calcDmgMult() * (p.rageActive ? 1.48 : 1);

        for (const e of state.enemies) {
          if (e.dead || p.attackHitIds.has(e.id)) continue;
          const dx = e.x - p.x;
          const inFront = Math.sign(dx) === p.dir || Math.abs(dx) < 42;
          if (inFront && Math.abs(dx) <= reach + e.w * 0.4 && Math.abs(e.y - p.y) < 118) {
            p.attackHitIds.add(e.id);
            const heavy = p.attackKind === 'heavy' || p.comboStep % 4 === 0;
            damageEnemy(e, dmg, heavy, p.rageActive ? '#ff5422' : (heavy ? '#ffda6b' : '#fff2d0'));
            addCombo(1);
            state.hitstop = heavy ? 0.052 : 0.024;
            state.shake = Math.max(state.shake, heavy ? 8.5 : 3.5);
          }
        }
      }

      if (p.attackTimer <= 0) {
        const queued = p.queuedAttack;
        p.queuedAttack = null;
        p.state = p.y < groundY ? 'jump' : 'idle';
        if (queued) doAttack(queued);
      }
    } else if (p.state === 'parry') {
      p.vx *= 0.8;
    } else {
      const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      p.vx = move * MOVE_BASE * speedBoost;
      if (move !== 0) p.dir = move;
      if (p.y >= groundY - 1) p.state = move !== 0 ? 'run' : 'idle';
    }

    // Physics
    p.vy += GRAVITY * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y >= groundY) {
      p.y = groundY;
      p.vy = 0;
      p.jumpsLeft = 2;
      if (p.state === 'jump') p.state = 'idle';
    }
    p.x = Math.max(38, Math.min(W - 38, p.x));

    // Update enemies
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (e.dead) {
        e.deathAlpha -= dt * 1.6;
        if (e.deathAlpha <= 0) state.enemies.splice(i, 1);
        continue;
      }
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.isBoss) updateBossAI(e, dt);
      else updateEnemyAI(e, dt);

      e.x += e.vx * dt;
      e.x = Math.max(52, Math.min(W - 52, e.x));
      if (!e.flying) e.y = groundY;

      // Soft body separation so fighters clash tightly instead of ghosting through!
      if (!e.flying && p.state !== 'dodge' && Math.abs(p.y - e.y) < 60) {
        const minGap = e.isBoss ? 58 : 38;
        const dx = p.x - e.x;
        if (Math.abs(dx) < minGap) {
          const pushDir = dx >= 0 ? 1 : -1;
          const overlap = minGap - Math.abs(dx);
          p.x = Math.max(38, Math.min(W - 38, p.x + pushDir * overlap * 0.65));
          e.x = Math.max(52, Math.min(W - 52, e.x - pushDir * overlap * 0.35));
        }
      }
    }

    // Wave progression -> Spawn Boss!
    const aliveCount = state.enemies.filter((e) => !e.dead).length;
    if (!state.bossSpawned && aliveCount === 0) {
      if (state.waveIdx < state.chapter.waves.length) {
        const w = state.chapter.waves[state.waveIdx];
        w.forEach((item) => spawnEnemy(item.type, item.x));
        state.waveIdx++;
        $('wave-badge').classList.remove('hidden');
        $('wave-label').textContent = `الموجة ${state.waveIdx}/${state.chapter.waves.length}`;
      } else {
        spawnBoss();
      }
    }

    // Projectiles
    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const pr = state.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      if (pr.life <= 0 || pr.x < -80 || pr.x > W + 80) { state.projectiles.splice(i, 1); continue; }
      if (pr.fromPlayer) {
        for (const e of state.enemies) {
          if (e.dead) continue;
          if (Math.abs(pr.x - e.x) < e.w * 0.55 + pr.r && Math.abs(pr.y - (e.y - e.h * 0.5)) < e.h * 0.6) {
            damageEnemy(e, pr.dmg, true, pr.color);
            addCombo(1);
            state.projectiles.splice(i, 1);
            break;
          }
        }
      } else {
        if (Math.abs(pr.x - p.x) < 24 + pr.r && Math.abs(pr.y - (p.y - 46)) < 46 + pr.r * 0.5) {
          // Parry reflects enemy projectiles!
          if (p.state === 'parry' && p.parryWindow > 0) {
            pr.fromPlayer = true;
            pr.vx = -pr.vx * 1.45;
            pr.dmg = 65;
            audioFX.parryClang(true);
            addPopup(p.x, p.y - 115, 'عكس الضربة!', '#ffe378', 20);
          } else {
            damagePlayer(pr.dmg, pr.x);
            state.projectiles.splice(i, 1);
          }
        }
      }
    }

    // Telegraphed Pillars / Shockwaves
    for (let i = state.telegraphs.length - 1; i >= 0; i--) {
      const tg = state.telegraphs[i];
      tg.life -= dt;
      if (tg.life <= 0) {
        // Strike!
        const rad = tg.kind === 'ring' ? tg.r : tg.w * 0.62;
        renderer.triggerLightning(tg.x / W, tg.color);
        burstParticles(tg.x, groundY - 24, 24, tg.color, 340, 5);
        state.rings.push({ x: tg.x, y: groundY - 6, r: 18, grow: rad * 1.2, color: tg.color, thick: 9, life: 0.34, maxLife: 0.34, flat: true });
        state.shake = Math.max(state.shake, 11);
        if (Math.abs(p.x - tg.x) < rad && p.y > groundY - 68) {
          damagePlayer(tg.dmg, tg.x);
        }
        state.telegraphs.splice(i, 1);
      }
    }

    // Orbs (auto-magnetize toward player!)
    for (let i = state.orbs.length - 1; i >= 0; i--) {
      const o = state.orbs[i];
      o.vy += 900 * dt;
      const dx = p.x - o.x;
      const dy = (p.y - 46) - o.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 180) {
        o.vx += (dx / dist) * 1400 * dt;
        o.vy += (dy / dist) * 1400 * dt;
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.y > groundY - 8) { o.y = groundY - 8; o.vy *= -0.35; o.vx *= 0.7; }
      if (dist < 36) {
        audioFX.orbPickup(o.kind);
        if (o.kind === 'red') { save.orbs += o.val; state.runOrbs += o.val; }
        else if (o.kind === 'green') { p.hp = Math.min(p.maxHp, p.hp + o.val); }
        else { p.magic = Math.min(100, p.magic + o.val); p.rage = Math.min(100, p.rage + 10); }
        state.orbs.splice(i, 1);
      }
    }

    // FX Lifetimes
    const tickList = (arr, fn) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].life -= dt;
        if (fn) fn(arr[i]);
        if (arr[i].life <= 0) arr.splice(i, 1);
      }
    };
    tickList(state.slashes);
    tickList(state.rings);
    tickList(state.particles, (pt) => { pt.vy += (pt.grav || 0) * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; });
    tickList(state.popups, (pp) => { pp.y += pp.vy * dt; pp.vy *= 0.94; });
    for (let i = state.ghosts.length - 1; i >= 0; i--) {
      state.ghosts[i].alpha -= dt * 2.2;
      if (state.ghosts[i].alpha <= 0) state.ghosts.splice(i, 1);
    }

    updateHUD();
  }

  function updateHUD() {
    const p = state.player;
    if (!p) return;
    const hpPct = Math.max(0, (p.hp / p.maxHp) * 100);
    $('hp-fill').style.width = hpPct + '%';
    $('hp-trail').style.width = hpPct + '%';
    $('hp-text').textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    $('hp-fill').parentElement.classList.toggle('low', hpPct < 30);

    $('magic-fill').style.width = (p.magic / p.maxMagic * 100) + '%';
    $('rage-fill').style.width = (p.rageActive ? (p.rageTime / (7.5 * calcRageMult())) * 100 : p.rage) + '%';
    const rageReady = p.rage >= 100 && !p.rageActive;
    $('hud-rage-ring').classList.toggle('ready', rageReady || p.rageActive);
    $('act-rage').classList.toggle('ready', rageReady);

    $('hud-orbs').textContent = String(save.orbs);
    $('hud-chapter-label').textContent = state.chapter.num;
    const rIcons = Object.keys(save.relics).map((k) => {
      const ch = GAME_STORY.chapters.find((c) => c.relic && c.relic.id === k);
      return ch ? ch.relic.icon : '';
    }).join(' ');
    $('hud-relics').textContent = rIcons;

    // Boss bar
    const boss = state.enemies.find((e) => e.isBoss && !e.dead);
    if (boss) {
      const bp = Math.max(0, (boss.hp / boss.maxHp) * 100);
      $('boss-hp-fill').style.width = bp + '%';
      $('boss-hp-trail').style.width = bp + '%';
    } else if (!state.bossSpawned) {
      const left = state.enemies.filter((e) => !e.dead).length;
      $('wave-count').textContent = `باقي: ${left}`;
    }

    // Combo widget
    const cw = $('combo-widget');
    if (state.combo >= 1) {
      cw.classList.remove('hidden');
      const r = RANK_STEPS.find((s) => state.combo >= s.min) || RANK_STEPS[RANK_STEPS.length - 1];
      $('combo-rank').textContent = r.rank;
      $('combo-hits').textContent = String(state.combo);
      $('combo-label').textContent = r.label;
      $('combo-decay-fill').style.width = Math.max(0, (state.comboTimer / 3.2) * 100) + '%';
    } else {
      cw.classList.add('hidden');
    }

    // Contextual Finisher Button
    const fin = findFinishableEnemy();
    const finBtn = $('btn-finisher');
    if (fin && !state.clashActive) {
      finBtn.classList.remove('hidden');
      $('finisher-label').textContent = fin.isBoss && fin.id === 'zeus' && !fin.clashedOnce ? 'اصطدام نهائي!' : 'إعدام!';
    } else {
      finBtn.classList.add('hidden');
    }
  }

  // ---------- Title Screen Floating Embers ----------
  const titleEmbers = Array.from({ length: 42 }, () => ({
    x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.8,
    sp: 0.04 + Math.random() * 0.1, sway: Math.random() * Math.PI * 2,
  }));
  function drawTitleEmbers(dt) {
    if (state.mode !== 'title') return;
    const ctx = titleEmbersCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    for (const e of titleEmbers) {
      e.y -= dt * e.sp;
      e.x += Math.sin(state.time * 1.4 + e.sway) * dt * 0.018;
      if (e.y < -0.05) { e.y = 1.05; e.x = Math.random(); }
      ctx.fillStyle = 'rgba(255, 136, 42, 0.72)';
      ctx.shadowColor = '#ff541a';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(e.x * W, e.y * H, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- Main RAF Loop ----------
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    update(dt);
    if (state.mode === 'combat' || state.mode === 'paused' || state.mode === 'victory' || state.mode === 'defeat') {
      renderer.render(state, W, H, state.mode === 'combat' ? dt : 0);
    } else if (state.mode === 'title') {
      drawTitleEmbers(dt);
    }
    requestAnimationFrame(loop);
  }

  // ---------- Story & Chapter Flow ----------
  function hideAllScreens() {
    titleScreen.classList.remove('active');
    storyScreen.classList.remove('active');
    epilogueScreen.classList.remove('active');
    hud.classList.add('hidden');
    ['chapters-modal', 'shrine-modal', 'controls-modal', 'pause-modal', 'victory-modal', 'defeat-modal', 'clash-hud', 'btn-finisher'].forEach((id) => {
      $(id).classList.add('hidden');
    });
    audioFX.setCombatIntensity(false, false);
  }

  function startChapter(idx, skipStory = false) {
    hideAllScreens();
    state.chapterIdx = idx;
    state.chapter = GAME_STORY.chapters[idx];
    renderer.initWeather(state.chapter.weather);
    state.relics = save.relics;
    state.enemies = [];
    state.projectiles = [];
    state.telegraphs = [];
    state.slashes = [];
    state.rings = [];
    state.particles = [];
    state.popups = [];
    state.orbs = [];
    state.ghosts = [];
    state.waveIdx = 0;
    state.bossSpawned = false;
    state.combo = 0;
    state.runBestCombo = 0;
    state.runOrbs = 0;
    state.runTime = 0;
    state.clashActive = false;
    state.camZoom = 1;
    state.player = makePlayer();
    resetPad();

    if (skipStory) {
      beginCombat();
    } else {
      state.mode = 'story';
      storyBeat = 0;
      $('story-bg').style.backgroundImage = `url('${state.chapter.bg}')`;
      $('story-chapter-tag').textContent = `${state.chapter.num}: ${state.chapter.title}`;
      storyScreen.classList.add('active');
      audioFX.warHorn();
      renderStoryBeat();
    }
  }

  function renderStoryBeat() {
    const beats = state.chapter.story;
    const b = beats[storyBeat];
    $('story-speaker').textContent = b.speaker;
    $('story-speaker-crest').textContent = b.crest;
    storyFullText = b.text;
    storyDoneTyping = false;
    const txtEl = $('story-text');
    txtEl.textContent = '';

    // Pips
    const pips = $('story-pips');
    pips.innerHTML = '';
    beats.forEach((_, i) => {
      const d = document.createElement('div');
      d.className = 'story-pip' + (i === storyBeat ? ' active' : '');
      pips.appendChild(d);
    });
    $('btn-story-next').textContent = storyBeat === beats.length - 1 ? 'إلى المعركة ⚔' : 'متابعة ◄';

    clearInterval(storyTypeTimer);
    let idx = 0;
    storyTypeTimer = setInterval(() => {
      idx += 2;
      if (idx >= storyFullText.length) {
        txtEl.textContent = storyFullText;
        storyDoneTyping = true;
        clearInterval(storyTypeTimer);
      } else {
        txtEl.textContent = storyFullText.slice(0, idx);
      }
    }, 24);
  }

  function advanceStory() {
    audioFX.uiClick();
    if (!storyDoneTyping) {
      clearInterval(storyTypeTimer);
      $('story-text').textContent = storyFullText;
      storyDoneTyping = true;
      return;
    }
    if (storyBeat < state.chapter.story.length - 1) {
      storyBeat++;
      renderStoryBeat();
    } else {
      beginCombat();
    }
  }

  function beginCombat() {
    clearInterval(storyTypeTimer);
    storyScreen.classList.remove('active');
    hud.classList.remove('hidden');
    $('boss-hud').classList.add('hidden');
    state.mode = 'combat';
    audioFX.setCombatIntensity(true, false);
    showBanner(state.chapter.num, state.chapter.title, state.chapter.subtitle, 1500);
  }

  function togglePause(pause) {
    if (pause && state.mode === 'combat') {
      state.mode = 'paused';
      $('pause-modal').classList.remove('hidden');
      audioFX.setCombatIntensity(false, false);
    } else if (!pause && state.mode === 'paused') {
      state.mode = 'combat';
      $('pause-modal').classList.add('hidden');
      audioFX.setCombatIntensity(true, state.bossSpawned);
    }
  }

  function goTitle() {
    hideAllScreens();
    state.mode = 'title';
    titleScreen.classList.add('active');
    $('title-orb-count').textContent = String(save.orbs);
    $('btn-play-label').textContent = save.unlocked > 0 ? `متابعة (${GAME_STORY.chapters[save.unlocked].num})` : 'ابدأ الملحمة';
  }

  // ---------- Modals: Chapters & Upgrade Shrine ----------
  function openChapters() {
    audioFX.uiClick();
    const grid = $('chapters-grid');
    grid.innerHTML = '';
    GAME_STORY.chapters.forEach((ch, idx) => {
      const locked = idx > save.unlocked;
      const done = save.completed.includes(idx);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'chapter-card' + (locked ? ' locked' : '');
      card.innerHTML = `
        <div class="ch-bg" style="background-image:url('${ch.bg}')"></div>
        <div class="ch-shade"></div>
        ${done ? '<span class="ch-done">✓ مكتمل</span>' : ''}
        <div class="ch-meta">
          <div class="ch-num">${ch.num} ${locked ? '🔒' : ''}</div>
          <div class="ch-name">${ch.title}</div>
          <div class="ch-boss">الزعيم: ${ch.boss.name}</div>
        </div>`;
      if (!locked) {
        card.addEventListener('click', () => startChapter(idx, false));
      }
      grid.appendChild(card);
    });
    $('chapters-modal').classList.remove('hidden');
  }

  function openShrine() {
    audioFX.uiClick();
    $('shrine-orb-val').textContent = String(save.orbs);
    const list = $('upgrades-list');
    list.innerHTML = '';
    GAME_STORY.upgrades.forEach((u) => {
      const lv = save.upgrades[u.id] || 1;
      const maxed = lv >= u.maxLv;
      const cost = u.baseCost + (lv - 1) * u.stepCost;
      const canBuy = !maxed && save.orbs >= cost;
      const pips = Array.from({ length: u.maxLv }, (_, i) => `<span class="upg-pip ${i < lv ? 'filled' : ''}"></span>`).join('');
      const card = document.createElement('div');
      card.className = 'upgrade-card';
      card.innerHTML = `
        <div class="upg-top">
          <span class="upg-name">${u.name}</span>
          <span class="upg-lv">المستوى ${lv}/${u.maxLv} • ${u.bonus(lv)}</span>
        </div>
        <p class="upg-desc">${u.desc}</p>
        <div class="upg-pips">${pips}</div>
        <button class="btn-forged ${canBuy ? 'btn-primary' : 'btn-secondary'} btn-compact" ${canBuy ? '' : 'disabled style="opacity:0.55;cursor:not-allowed"'}>
          ${maxed ? 'الحد الأقصى ✓' : `ترقية (${cost} روح)`}
        </button>`;
      if (canBuy) {
        card.querySelector('button').addEventListener('click', () => {
          save.orbs -= cost;
          save.upgrades[u.id] = lv + 1;
          persistSave();
          audioFX.parryClang(true);
          if (state.player) {
            state.player.maxHp = calcMaxHp();
            state.player.hp = state.player.maxHp;
          }
          $('title-orb-count').textContent = String(save.orbs);
          openShrine();
        });
      }
      list.appendChild(card);
    });
    $('shrine-modal').classList.remove('hidden');
  }

  // ---------- Wire UI Events ----------
  $('btn-play').addEventListener('click', () => { audioFX.uiClick(); startChapter(save.unlocked, false); });
  $('btn-chapters').addEventListener('click', openChapters);
  $('btn-shrine').addEventListener('click', openShrine);
  $('btn-controls-info').addEventListener('click', () => { audioFX.uiClick(); $('controls-modal').classList.remove('hidden'); });
  $('btn-close-chapters').addEventListener('click', () => $('chapters-modal').classList.add('hidden'));
  $('btn-close-shrine').addEventListener('click', () => $('shrine-modal').classList.add('hidden'));
  $('btn-close-controls').addEventListener('click', () => $('controls-modal').classList.add('hidden'));

  const syncAudioBtns = () => {
    const m = audioFX.muted;
    $('btn-title-audio').textContent = m ? 'الصوت: مكتوم' : 'الصوت: مفعل';
    $('btn-hud-audio').textContent = m ? '🔇' : '🔊';
  };
  $('btn-title-audio').addEventListener('click', () => { audioFX.toggleMute(); syncAudioBtns(); });
  $('btn-hud-audio').addEventListener('click', () => { audioFX.toggleMute(); syncAudioBtns(); });

  $('btn-story-next').addEventListener('click', advanceStory);
  $('btn-story-skip').addEventListener('click', () => { audioFX.uiClick(); beginCombat(); });
  $('story-screen').addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    advanceStory();
  });

  $('btn-finisher').addEventListener('click', tryFinisher);
  $('btn-clash-tap').addEventListener('click', tapClash);
  $('btn-hud-pause').addEventListener('click', () => togglePause(true));
  $('btn-resume').addEventListener('click', () => togglePause(false));
  $('btn-restart-ch').addEventListener('click', () => startChapter(state.chapterIdx, true));
  $('btn-pause-shrine').addEventListener('click', openShrine);
  $('btn-pause-chapters').addEventListener('click', openChapters);
  $('btn-pause-home').addEventListener('click', goTitle);

  $('btn-next-chapter').addEventListener('click', () => startChapter(state.chapterIdx + 1, false));
  $('btn-vic-shrine').addEventListener('click', openShrine);
  $('btn-vic-home').addEventListener('click', goTitle);
  $('btn-retry').addEventListener('click', () => startChapter(state.chapterIdx, true));
  $('btn-def-shrine').addEventListener('click', openShrine);
  $('btn-def-home').addEventListener('click', goTitle);
  $('btn-epi-chapters').addEventListener('click', openChapters);
  $('btn-epi-home').addEventListener('click', goTitle);

  // Boot!
  resize();
  goTitle();
  syncAudioBtns();
  requestAnimationFrame(loop);
})();
