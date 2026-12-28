/* =====================================================================
   WRATH OF OLYMPUS — Painted-Style Articulated 2D Canvas Renderer
   Shaded anatomy, rim lighting, sculpted armor, sleek fiery chained
   blades, feathered wings, 5 detailed enemies, 6 towering God Bosses.
   ===================================================================== */
class MythicRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.images = {};
    this.weatherParts = [];
    this.lightningBolts = [];
    this.initWeather('rain');
  }

  preloadImages(list, onDone) {
    let left = list.length;
    if (!left) { onDone && onDone(); return; }
    list.forEach((src) => {
      if (this.images[src]) {
        if (--left === 0 && onDone) onDone();
        return;
      }
      const img = new Image();
      img.onload = img.onerror = () => {
        this.images[src] = img.naturalWidth ? img : null;
        if (--left === 0 && onDone) onDone();
      };
      img.src = src;
    });
  }

  initWeather(kind) {
    this.weatherKind = kind;
    this.weatherParts = [];
    const count = kind === 'rain' || kind === 'storm' ? 75 : kind === 'wind' ? 42 : 48;
    for (let i = 0; i < count; i++) {
      this.weatherParts.push({
        x: Math.random(),
        y: Math.random(),
        s: 0.4 + Math.random() * 1.1,
        p: Math.random() * Math.PI * 2,
      });
    }
  }

  triggerLightning(xNorm = 0.25 + Math.random() * 0.5, color = '#ffeeb8') {
    const pts = [];
    let x = xNorm;
    let y = 0;
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      pts.push({ x, y });
      x += (Math.random() - 0.5) * 0.055;
      y = (i + 1) / segs * 0.86;
    }
    this.lightningBolts.push({ pts, life: 0.28, maxLife: 0.28, color });
  }

  render(state, W, H, dt) {
    const ctx = this.ctx;
    ctx.save();

    const zoom = state.camZoom || 1;
    const shakeX = (Math.random() - 0.5) * 2 * (state.shake || 0);
    const shakeY = (Math.random() - 0.5) * 2 * (state.shake || 0);
    const focusX = state.camFocusX ?? W * 0.5;
    const focusY = state.camFocusY ?? H * 0.55;

    ctx.translate(W * 0.5 + shakeX, H * 0.5 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-focusX, -focusY);

    // 1. Background
    this._drawBackground(ctx, state, W, H);
    // 2. Sky Lightning
    this._drawSkyLightning(ctx, W, H, dt);
    // 3. Back weather
    this._drawWeather(ctx, W, H, state.time, dt, true);
    // 4. Floor danger telegraphs
    this._drawTelegraphs(ctx, state);
    // 5. Ground atmosphere fog + aura
    this._drawGroundAtmosphere(ctx, state, W, state.groundY);
    // 6. Orbs
    this._drawOrbs(ctx, state.orbs, state.time);
    // 7. Afterimage ghosts
    this._drawGhosts(ctx, state.ghosts);

    // 8. Enemies
    for (const e of state.enemies) {
      if (e.dead && e.deathAlpha <= 0) continue;
      this._drawShadow(ctx, e.x, state.groundY, e.isBoss ? 66 : (e.type === 'centaur' ? 48 : 30), e.y, state.groundY);
      if (e.isBoss) this._drawBoss(ctx, e, state.time);
      else this._drawEnemy(ctx, e, state.time);
      if (e.canFinish && !e.dead) this._drawOmegaMarker(ctx, e.x, e.y - e.h * 1.18 - 32, state.time);
    }

    // 9. Hero (Spartan Warrior — bold 1.18x heroic scale!)
    const p = state.player;
    this._drawShadow(ctx, p.x, state.groundY, 34, p.y, state.groundY);
    this._drawPlayer(ctx, p, state.time, state.relics);

    // 10. Projectiles
    this._drawProjectiles(ctx, state.projectiles, state.time);
    // 11. Slash Arcs & Shockwave Rings
    this._drawSlashes(ctx, state.slashes);
    this._drawRings(ctx, state.rings);
    // 12. Particles
    this._drawParticles(ctx, state.particles);
    // 13. Floating Damage Popups (LTR so -12 renders cleanly!)
    this._drawTexts(ctx, state.popups);
    // 14. Front weather
    this._drawWeather(ctx, W, H, state.time, dt, false);

    ctx.restore();

    // 15. Screen-space flash & vignette
    this._drawScreenFX(ctx, state, W, H);
  }

  _drawBackground(ctx, state, W, H) {
    const ch = state.chapter;
    const img = ch ? this.images[ch.bg] : null;
    const parallax = ((state.player.x / W) - 0.5) * -28;

    ctx.fillStyle = '#090504';
    ctx.fillRect(-60, -60, W + 120, H + 120);

    if (img) {
      const pad = 46;
      const scale = Math.max((W + pad * 2) / img.naturalWidth, (H + pad * 2) / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (W - dw) * 0.5 + parallax;
      const dy = (H - dh) * 0.5;
      ctx.drawImage(img, dx, dy, dw, dh);
    }

    if (ch && ch.tint) {
      ctx.fillStyle = ch.tint;
      ctx.fillRect(-40, -40, W + 80, H + 80);
    }

    // Subtle atmospheric contrast band behind characters so they read effortlessly
    const g = ctx.createLinearGradient(0, state.groundY - 230, 0, H);
    g.addColorStop(0, 'rgba(6, 4, 3, 0)');
    g.addColorStop(0.58, 'rgba(8, 5, 4, 0.24)');
    g.addColorStop(1, 'rgba(4, 2, 2, 0.68)');
    ctx.fillStyle = g;
    ctx.fillRect(-40, state.groundY - 230, W + 80, H - state.groundY + 280);
  }

  _drawGroundAtmosphere(ctx, state, W, groundY) {
    // Low rolling mist along the bridge edge
    const mist = ctx.createLinearGradient(0, groundY - 48, 0, groundY + 12);
    mist.addColorStop(0, 'rgba(0,0,0,0)');
    mist.addColorStop(0.7, state.chapter && state.chapter.weather === 'souls'
      ? 'rgba(42, 180, 145, 0.12)' : 'rgba(205, 165, 120, 0.08)');
    mist.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mist;
    ctx.fillRect(-20, groundY - 48, W + 40, 60);

    // Warm molten light cast on the stone floor under the warrior's fiery blades
    const p = state.player;
    const rad = p.rageActive ? 175 : 105;
    const fg = ctx.createRadialGradient(p.x + p.dir * 24, groundY, 6, p.x + p.dir * 24, groundY, rad);
    fg.addColorStop(0, p.rageActive ? 'rgba(255, 62, 24, 0.42)' : 'rgba(255, 128, 38, 0.22)');
    fg.addColorStop(1, 'rgba(255, 90, 20, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(p.x - rad - 30, groundY - 30, rad * 2 + 60, 60);
  }

  _drawSkyLightning(ctx, W, H, dt) {
    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      const b = this.lightningBolts[i];
      b.life -= dt;
      if (b.life <= 0) { this.lightningBolts.splice(i, 1); continue; }
      const a = b.life / b.maxLife;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 24;
      ctx.lineWidth = 4 * a + 1.5;
      ctx.beginPath();
      b.pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x * W, pt.y * H);
        else ctx.lineTo(pt.x * W, pt.y * H);
      });
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawWeather(ctx, W, H, t, dt, back) {
    const kind = this.weatherKind;
    ctx.save();
    for (const p of this.weatherParts) {
      if (back && p.s > 0.85) continue;
      if (!back && p.s <= 0.85) continue;
      if (kind === 'rain' || kind === 'storm') {
        p.x -= dt * 0.22 * p.s;
        p.y += dt * 1.45 * p.s;
        if (p.y > 1.05 || p.x < -0.05) { p.y = -0.05; p.x = Math.random() * 1.25; }
        ctx.strokeStyle = kind === 'storm' ? 'rgba(205, 228, 255, 0.32)' : 'rgba(165, 215, 235, 0.26)';
        ctx.lineWidth = 1.2 * p.s;
        ctx.beginPath();
        ctx.moveTo(p.x * W, p.y * H);
        ctx.lineTo(p.x * W - 10 * p.s, p.y * H + 28 * p.s);
        ctx.stroke();
      } else if (kind === 'souls') {
        p.y -= dt * 0.14 * p.s;
        p.x += Math.sin(t * 2 + p.p) * dt * 0.03;
        if (p.y < -0.05) { p.y = 1.02; p.x = Math.random(); }
        ctx.fillStyle = p.p > 3 ? 'rgba(72, 245, 200, 0.48)' : 'rgba(255, 118, 52, 0.48)';
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 2.5 * p.s, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'eclipse' || kind === 'embers') {
        p.y -= dt * (0.09 + p.s * 0.1);
        p.x += Math.sin(t * 1.8 + p.p) * dt * 0.035;
        if (p.y < -0.05) { p.y = 1.03; p.x = Math.random(); }
        ctx.fillStyle = kind === 'eclipse' ? 'rgba(255, 194, 86, 0.65)' : 'rgba(255, 112, 32, 0.72)';
        ctx.shadowColor = '#ff7b24';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 2.2 * p.s, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'wind') {
        p.x -= dt * 0.9 * p.s;
        p.y += Math.sin(t * 3 + p.p) * dt * 0.04;
        if (p.x < -0.15) { p.x = 1.1; p.y = Math.random(); }
        ctx.strokeStyle = 'rgba(244, 234, 196, 0.22)';
        ctx.lineWidth = 1.3 * p.s;
        ctx.beginPath();
        ctx.moveTo(p.x * W, p.y * H);
        ctx.lineTo(p.x * W + 44 * p.s, p.y * H + 3);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawTelegraphs(ctx, state) {
    for (const tg of state.telegraphs) {
      const pct = 1 - tg.life / tg.maxLife;
      ctx.save();
      if (tg.kind === 'pillar') {
        const g = ctx.createLinearGradient(tg.x, 0, tg.x, state.groundY);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, tg.color);
        ctx.globalAlpha = 0.16 + pct * 0.42;
        ctx.fillStyle = g;
        ctx.fillRect(tg.x - tg.w * 0.5, 0, tg.w, state.groundY);
        ctx.strokeStyle = tg.color;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.ellipse(tg.x, state.groundY - 2, tg.w * 0.55 * (1 - pct * 0.22), 11, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tg.kind === 'ring') {
        ctx.strokeStyle = tg.color;
        ctx.globalAlpha = 0.7 * (1 - pct * 0.28);
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.ellipse(tg.x, state.groundY - 2, tg.r * pct, 15, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawShadow(ctx, x, groundY, baseR, y, gY) {
    const air = Math.max(0, gY - y);
    const s = Math.max(0.32, 1 - air / 260);
    ctx.save();
    const sg = ctx.createRadialGradient(x, groundY + 2, 2, x, groundY + 2, baseR * s);
    sg.addColorStop(0, 'rgba(0,0,0,0.68)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2, baseR * s, 11 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawOrbs(ctx, orbs, t) {
    for (const o of orbs) {
      const col = o.kind === 'green' ? '#36f58f' : o.kind === 'blue' ? '#4bb4ff' : '#ff3c26';
      const core = o.kind === 'green' ? '#d8ffea' : o.kind === 'blue' ? '#d6efff' : '#ffd0a8';
      const pulse = 1 + Math.sin(t * 10 + o.phase) * 0.16;
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(o.x - o.r * 0.2, o.y - o.r * 0.2, o.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawGhosts(ctx, ghosts) {
    for (const g of ghosts) {
      ctx.save();
      ctx.globalAlpha = g.alpha;
      ctx.translate(g.x, g.y);
      ctx.scale(g.dir, 1);
      ctx.fillStyle = g.color || 'rgba(255, 86, 40, 0.5)';
      ctx.beginPath();
      ctx.moveTo(-18, -96); ctx.lineTo(18, -96); ctx.lineTo(14, -4); ctx.lineTo(-14, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Helper: metallic bronze / ash skin linear gradients for sculpted look
  _skinGrad(ctx, x1, x2, lit = '#dfd6ca', mid = '#aba296', dark = '#5a534c') {
    const g = ctx.createLinearGradient(x1, 0, x2, 0);
    g.addColorStop(0, dark);
    g.addColorStop(0.42, mid);
    g.addColorStop(0.82, lit);
    g.addColorStop(1, '#ffcf9e'); // warm ember rim light
    return g;
  }

  _bronzeGrad(ctx, x1, x2) {
    const g = ctx.createLinearGradient(x1, 0, x2, 0);
    g.addColorStop(0, '#3e2712');
    g.addColorStop(0.4, '#a67432');
    g.addColorStop(0.78, '#f0be6a');
    g.addColorStop(1, '#784e1d');
    return g;
  }

  /* ===================================================================
     PLAYER: Sculpted Ash-Skinned Spartan Warrior + Damascus Fire Blades
     =================================================================== */
  _drawPlayer(ctx, p, t, relics) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.dir * 1.15, 1.15); // heroic presence on the bridge!

    if (p.invuln > 0 && p.state === 'dodge') ctx.globalAlpha = 0.72;
    const isHurt = p.hurtTimer > 0;

    // Rage fiery aura behind warrior
    if (p.rageActive) {
      ctx.save();
      const rg = ctx.createRadialGradient(0, -52, 8, 0, -52, 82);
      rg.addColorStop(0, 'rgba(255, 110, 28, 0.72)');
      rg.addColorStop(0.55, 'rgba(200, 24, 12, 0.30)');
      rg.addColorStop(1, 'rgba(200, 24, 12, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, -52, 82 + Math.sin(t * 24) * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    let lean = 0.05;
    let bob = Math.sin(t * 4.5) * 1.8;
    let legSwing = 0;
    let armAngle = 0.22;
    let chainExtend = 24;

    if (p.state === 'run') {
      lean = 0.2;
      bob = Math.abs(Math.sin(t * 14)) * -3.5;
      legSwing = Math.sin(t * 14) * 0.58;
      armAngle = -0.2 + Math.cos(t * 14) * 0.32;
    } else if (p.state === 'jump') {
      lean = 0.14;
      legSwing = 0.42;
      bob = 0;
    } else if (p.state === 'dodge') {
      lean = 0.5;
      bob = 12;
      legSwing = 0.72;
    } else if (p.state === 'attack') {
      const k = p.attackProg;
      lean = 0.28;
      armAngle = -1.65 + k * 3.15;
      chainExtend = 26 + Math.sin(k * Math.PI) * (p.attackKind === 'heavy' ? 104 : 76);
    } else if (p.state === 'parry') {
      lean = -0.06;
      armAngle = -0.7;
    }

    // Icarus Wings on Double Jump!
    if (p.wingTimer > 0) this._drawIcarusWings(ctx, Math.min(1, p.wingTimer / 0.28), t);

    ctx.translate(0, bob);
    ctx.rotate(lean);

    // Flowing tattered crimson Spartan cape/sash trailing behind
    const sway = Math.sin(t * 10) * 6 + (p.state === 'run' ? -18 : -4);
    const capeG = ctx.createLinearGradient(-32 + sway, -20, -4, -68);
    capeG.addColorStop(0, '#360705');
    capeG.addColorStop(0.5, '#8c1612');
    capeG.addColorStop(1, '#c4291d');
    ctx.fillStyle = capeG;
    ctx.strokeStyle = '#240504';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-12, -46);
    ctx.quadraticCurveTo(-24 + sway * 0.5, -24, -36 + sway, -5);
    ctx.lineTo(-22 + sway * 0.7, -9);
    ctx.lineTo(-14 + sway * 0.4, -2);
    ctx.lineTo(-4, -14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sculpted Muscular Legs + Leather Wraps + Bronze Greaves
    const drawLeg = (hipX, swing, isBack) => {
      ctx.save();
      ctx.translate(hipX, -36);
      ctx.rotate(swing);
      // Muscular Thigh
      ctx.fillStyle = isBack ? '#8a8278' : this._skinGrad(ctx, -8, 8);
      ctx.strokeStyle = '#261b16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.quadraticCurveTo(9, 6, 7, 19);
      ctx.lineTo(-6, 19);
      ctx.quadraticCurveTo(-9, 9, -7, 0);
      ctx.fill(); ctx.stroke();
      // Bronze Sculpted Greave
      ctx.fillStyle = this._bronzeGrad(ctx, -6, 8);
      ctx.beginPath();
      ctx.moveTo(-6, 16);
      ctx.lineTo(7, 16);
      ctx.lineTo(5, 33);
      ctx.lineTo(-6, 33);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Sandal / Hermes Winged Boot
      ctx.fillStyle = relics && relics.hermes_boots ? '#39e39d' : '#3a2214';
      ctx.beginPath();
      ctx.roundRect(-7, 30, 17, 7, 2);
      ctx.fill(); ctx.stroke();
      if (relics && relics.hermes_boots) {
        ctx.fillStyle = '#ffe58c';
        ctx.beginPath();
        ctx.moveTo(-6, 30); ctx.lineTo(-16, 22); ctx.lineTo(-5, 25); ctx.fill();
      }
      ctx.restore();
    };
    drawLeg(-7, -legSwing, true);
    drawLeg(6, legSwing, false);

    // Off-hand chained blade (curved back arc)
    this._drawChainedBlade(ctx, -12, -58, p.state === 'attack' ? chainExtend * 0.6 : 20, armAngle - 0.85, p.rageActive, true);

    // Spartan Battle Skirt (Leather Strips + Gold Meander Trim)
    ctx.fillStyle = '#6e110d';
    ctx.strokeStyle = '#210604';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-14, -44); ctx.lineTo(14, -44); ctx.lineTo(19, -24); ctx.lineTo(-17, -24);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Gold skirt slats
    ctx.fillStyle = '#c8923e';
    for (let sx = -12; sx <= 10; sx += 7) {
      ctx.fillRect(sx, -42, 4, 15);
    }
    // Ornate Spartan Belt
    ctx.fillStyle = this._bronzeGrad(ctx, -16, 16);
    ctx.fillRect(-15, -47, 30, 7);
    ctx.strokeRect(-15, -47, 30, 7);
    ctx.fillStyle = '#ffdf86';
    ctx.beginPath(); ctx.arc(0, -43.5, 4.5, 0, Math.PI * 2); ctx.fill();

    // Sculpted V-Taper Muscular Torso
    ctx.fillStyle = this._skinGrad(ctx, -20, 20);
    ctx.strokeStyle = '#2a1d17';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-20, -78);
    ctx.quadraticCurveTo(0, -83, 21, -77);
    ctx.lineTo(14, -45);
    ctx.lineTo(-13, -45);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Defined chest & obliques shading
    ctx.strokeStyle = 'rgba(58, 42, 34, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(2, -76); ctx.lineTo(2, -49);
    ctx.moveTo(-12, -63); ctx.quadraticCurveTo(2, -59, 14, -63);
    ctx.moveTo(-7, -55); ctx.lineTo(9, -55);
    ctx.stroke();

    // Iconic Crimson War Tattoo Stripe!
    ctx.fillStyle = p.rageActive ? '#ff2a12' : '#ab1812';
    ctx.beginPath();
    ctx.moveTo(-18, -77);
    ctx.lineTo(-7, -77);
    ctx.lineTo(4, -56);
    ctx.lineTo(-2, -45);
    ctx.lineTo(-12, -54);
    ctx.closePath();
    ctx.fill();

    // Crossed leather strap & sculpted Golden Fleece Shoulder Pauldron
    ctx.fillStyle = '#4e2b16';
    ctx.beginPath();
    ctx.moveTo(-19, -76); ctx.lineTo(15, -46); ctx.lineTo(10, -43); ctx.lineTo(-20, -69);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = this._bronzeGrad(ctx, -22, -4);
    ctx.strokeStyle = '#2a1608';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-22, -74);
    ctx.quadraticCurveTo(-14, -84, -4, -75);
    ctx.quadraticCurveTo(-12, -65, -22, -69);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Sculpted Fierce Head with brow, scar, dark beard & glowing eyes
    ctx.fillStyle = this._skinGrad(ctx, -10, 12, '#e6ddd1', '#b4aaa0', '#696158');
    ctx.strokeStyle = '#291c16';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-9, -82);
    ctx.lineTo(-10, -96);
    ctx.quadraticCurveTo(0, -104, 10, -96);
    ctx.lineTo(11, -85);
    ctx.quadraticCurveTo(6, -77, 0, -78);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Head red war tattoo
    ctx.fillStyle = p.rageActive ? '#ff2a12' : '#ab1812';
    ctx.fillRect(-7, -97, 5, 16);
    // Dark fierce goatee & brow shadow
    ctx.fillStyle = '#1b1412';
    ctx.beginPath();
    ctx.moveTo(1, -85); ctx.lineTo(11, -84); ctx.lineTo(8, -77); ctx.lineTo(1, -78);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(2, -94, 8, 2.2);
    // Intense glowing eyes
    ctx.fillStyle = p.rageActive ? '#ffee58' : '#fff5de';
    ctx.shadowColor = p.rageActive ? '#ff3c14' : '#ffffff';
    ctx.shadowBlur = p.rageActive ? 12 : 5;
    ctx.fillRect(4, -91.5, 5, 2.6);
    ctx.shadowBlur = 0;

    // Front Muscular Arm + Golden Fleece Gauntlet (or Nemean Cestus!)
    const useCestus = relics && relics.cestus && p.state === 'attack' && p.attackKind === 'heavy';
    ctx.save();
    ctx.translate(10, -70);
    ctx.rotate(armAngle);
    ctx.fillStyle = this._skinGrad(ctx, -6, 7);
    ctx.strokeStyle = '#281c16';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-5, -5, 12, 24, 5);
    ctx.fill(); ctx.stroke();
    // Golden Fleece armored bracer & chain wraps
    ctx.fillStyle = p.state === 'parry' ? '#ffe078' : this._bronzeGrad(ctx, -6, 8);
    ctx.beginPath();
    ctx.roundRect(-6, 11, 14, 15, 3);
    ctx.fill(); ctx.stroke();
    if (useCestus) {
      ctx.fillStyle = this._bronzeGrad(ctx, -14, 22);
      ctx.strokeStyle = '#ff6a22';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = '#ff8c24'; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.arc(4, 28, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#401806'; ctx.fillRect(-3, 24, 14, 6);
      ctx.shadowBlur = 0;
    }
    ctx.restore();

    if (!useCestus) {
      this._drawChainedBlade(ctx, 13, -60, p.state === 'attack' ? chainExtend : 24, armAngle, p.rageActive, false);
    }

    // Hurt Crimson Rim Glow (NEVER blanks warrior out into white block!)
    if (isHurt) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 58, 32, 0.85)';
      ctx.shadowColor = '#ff2a14';
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(-22, -100, 44, 98, 12);
      ctx.stroke();
      ctx.restore();
    }

    // Golden Fleece Parry Shield Bubble
    if (p.state === 'parry') {
      ctx.save();
      ctx.strokeStyle = p.parryWindow > 0 ? '#fff09c' : '#e0a94c';
      ctx.shadowColor = '#ffbe40';
      ctx.shadowBlur = 22;
      ctx.lineWidth = p.parryWindow > 0 ? 5 : 3;
      ctx.beginPath();
      ctx.arc(22, -54, 44, -1.25, 1.25);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 210, 100, 0.14)';
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawIcarusWings(ctx, a, t) {
    ctx.save();
    ctx.globalAlpha = a * 0.94;
    ctx.translate(-8, -70);
    const flap = Math.sin(t * 28) * 0.25;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.rotate(-0.45 + flap);
      for (let i = 0; i < 6; i++) {
        const fg = ctx.createLinearGradient(-56, 0, -4, 0);
        fg.addColorStop(0, '#fff2c2');
        fg.addColorStop(0.55, i % 2 === 0 ? '#e3b052' : '#9c6322');
        fg.addColorStop(1, '#3d220a');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.ellipse(-28 - i * 7, -12 + i * 7, 30 - i * 2.5, 6, -0.22 + i * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _drawChainedBlade(ctx, ox, oy, extend, angle, rage, isBack) {
    ctx.save();
    const len = Math.max(16, extend);
    const tipX = ox + Math.cos(angle) * len;
    const tipY = oy + Math.sin(angle) * len;
    const midX = (ox + tipX) * 0.5 + (isBack ? -12 : 10);
    const midY = (oy + tipY) * 0.5 + 15;

    // Sleek dark-iron molten glowing chain links
    const links = Math.max(5, Math.floor(len / 9));
    ctx.lineWidth = 2.0;
    for (let i = 0; i <= links; i++) {
      const u = i / links;
      const mu = 1 - u;
      const lx = mu * mu * ox + 2 * mu * u * midX + u * u * tipX;
      const ly = mu * mu * oy + 2 * mu * u * midY + u * u * tipY;
      ctx.strokeStyle = i % 2 === 0 ? '#5c4b3c' : (rage ? '#ff4a20' : '#d1984a');
      ctx.beginPath();
      ctx.ellipse(lx, ly, 3.6, 2.0, angle + (i % 2 ? 0.35 : -0.35), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Tapered Damascus-Steel Molten Curved Blade of Chaos!
    ctx.translate(tipX, tipY);
    ctx.rotate(angle);
    ctx.shadowColor = rage ? '#ff2a0c' : '#ff8c24';
    ctx.shadowBlur = rage ? 16 : 10;

    // Crossguard & leather hilt
    ctx.fillStyle = '#3d2415';
    ctx.fillRect(-10, -2.5, 11, 5);
    ctx.fillStyle = '#cfa04c';
    ctx.beginPath();
    ctx.moveTo(1, -9); ctx.lineTo(5, 0); ctx.lineTo(1, 9); ctx.lineTo(-1, 0);
    ctx.closePath(); ctx.fill();

    // Swept jagged saber blade
    const bg = ctx.createLinearGradient(2, 0, 44, 0);
    bg.addColorStop(0, '#361a10');
    bg.addColorStop(0.32, '#823418');
    bg.addColorStop(0.68, rage ? '#ff3a18' : '#ff8a24');
    bg.addColorStop(1, '#fff6c4');
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#fff0b2';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(3, -3.5);
    ctx.lineTo(16, -8);
    ctx.lineTo(22, -4.5);
    ctx.lineTo(35, -9.5);
    ctx.quadraticCurveTo(44, -3, 46, 2);
    ctx.quadraticCurveTo(32, 8.5, 16, 4.5);
    ctx.lineTo(3, 3.5);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Inner glowing ember crack line
    ctx.strokeStyle = '#ffe59c';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(7, 0); ctx.lineTo(22, -1); ctx.lineTo(38, -2);
    ctx.stroke();
    ctx.restore();
  }

  /* ===================================================================
     REGULAR ENEMIES: Painted Shading, Sculpted Armor, Layered Wings
     =================================================================== */
  _drawEnemy(ctx, e, t) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.dead) {
      ctx.globalAlpha = Math.max(0, e.deathAlpha);
      ctx.translate(0, (1 - e.deathAlpha) * 26);
    }
    const flash = e.hitFlash > 0;
    ctx.scale(e.dir * 1.12, 1.12);

    if (e.type === 'undead') {
      const bob = Math.sin(t * 7 + e.id) * 2;
      ctx.translate(0, bob);
      // Tattered dark cloak
      ctx.fillStyle = '#291c18';
      ctx.beginPath();
      ctx.moveTo(-12, -58); ctx.lineTo(-22, -14); ctx.lineTo(-4, -18); ctx.closePath(); ctx.fill();
      // Armored greaves & legs
      ctx.fillStyle = this._bronzeGrad(ctx, -10, 10);
      ctx.strokeStyle = '#1f1612'; ctx.lineWidth = 1.4;
      ctx.fillRect(-10, -32, 8, 32); ctx.strokeRect(-10, -32, 8, 32);
      ctx.fillRect(2, -32, 8, 32); ctx.strokeRect(2, -32, 8, 32);
      // Weathered bronze breastplate
      const cg = ctx.createLinearGradient(-16, -68, 16, -30);
      cg.addColorStop(0, '#2e251e'); cg.addColorStop(0.55, '#6e5232'); cg.addColorStop(1, '#3d2c1c');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(-16, -69); ctx.lineTo(16, -69); ctx.lineTo(12, -32); ctx.lineTo(-12, -32);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Ribbed leather belt & pauldrons
      ctx.fillStyle = this._bronzeGrad(ctx, -20, -6);
      ctx.beginPath(); ctx.arc(-14, -65, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(14, -65, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Corinthian Bronze Helm with glowing spectral eyes
      const hg = ctx.createLinearGradient(-12, -88, 12, -70);
      hg.addColorStop(0, '#4f3c26'); hg.addColorStop(0.6, '#b88f4c'); hg.addColorStop(1, '#5e4220');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.roundRect(-11, -90, 22, 24, 9);
      ctx.fill(); ctx.stroke();
      // Cheek visor slit
      ctx.fillStyle = '#14100d';
      ctx.fillRect(0, -82, 10, 8);
      ctx.fillStyle = '#4ef5b8';
      ctx.shadowColor = '#4ef5b8'; ctx.shadowBlur = 9;
      ctx.fillRect(3, -80.5, 5, 3);
      ctx.shadowBlur = 0;
      // Curved crimson Spartan horsehair plume
      ctx.fillStyle = '#9e1c16';
      ctx.beginPath();
      ctx.moveTo(-16, -86);
      ctx.quadraticCurveTo(-2, -110, 12, -90);
      ctx.quadraticCurveTo(0, -96, -14, -84);
      ctx.fill();
      // Broadsword
      const swing = e.attacking ? Math.sin(e.attackProg * Math.PI) * 1.45 : 0;
      ctx.save();
      ctx.translate(14, -56);
      ctx.rotate(-0.45 + swing);
      ctx.fillStyle = '#3d2817'; ctx.fillRect(-6, -2.5, 9, 5);
      ctx.fillStyle = '#cfa04c'; ctx.fillRect(1, -8, 4, 16);
      const sg = ctx.createLinearGradient(5, -3, 44, 3);
      sg.addColorStop(0, '#6a747d'); sg.addColorStop(0.7, '#d8e2e8'); sg.addColorStop(1, '#ffffff');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.moveTo(5, -3.5); ctx.lineTo(38, -2.5); ctx.lineTo(44, 0); ctx.lineTo(38, 2.5); ctx.lineTo(5, 3.5);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (e.type === 'hound') {
      const run = Math.sin(t * 15 + e.id) * 6;
      const bg = ctx.createLinearGradient(-28, -46, 26, -18);
      bg.addColorStop(0, '#210c09'); bg.addColorStop(0.6, '#521e14'); bg.addColorStop(1, '#2b0f0a');
      ctx.fillStyle = bg; ctx.strokeStyle = '#140604'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-28, -42, 54, 24, 11); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff6d1f'; ctx.shadowColor = '#ff3812'; ctx.shadowBlur = 14;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(6 - i * 9, -42 - Math.sin(t * 18 + i) * 4, 8 - i * 0.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#3d1610';
      ctx.fillRect(-22 + run * 0.5, -20, 8, 20); ctx.fillRect(14 - run * 0.5, -20, 8, 20);
      ctx.beginPath(); ctx.roundRect(18, -50, 23, 21, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffea60'; ctx.fillRect(29, -44, 6, 3.5);
    } else if (e.type === 'guard') {
      ctx.fillStyle = '#4f3b26'; ctx.strokeStyle = '#1c120b'; ctx.lineWidth = 1.5;
      ctx.fillRect(-16, -34, 12, 34); ctx.strokeRect(-16, -34, 12, 34);
      ctx.fillRect(4, -34, 12, 34); ctx.strokeRect(4, -34, 12, 34);
      ctx.fillStyle = this._bronzeGrad(ctx, -22, 22);
      ctx.beginPath(); ctx.roundRect(-22, -82, 44, 52, 8); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(-13, -104, 26, 26, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff4a2a'; ctx.fillRect(-3, -93, 14, 4);
      if (!e.guardBroken) {
        ctx.fillStyle = this._bronzeGrad(ctx, 12, 34);
        ctx.strokeStyle = '#ffe59c'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.roundRect(13, -84, 19, 66, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#8c1610'; ctx.beginPath(); ctx.arc(22, -52, 7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#d9dee2'; ctx.fillRect(0, -64, 54, 5);
    } else if (e.type === 'centaur') {
      const gallop = Math.sin(t * 14 + e.id) * 6;
      ctx.fillStyle = '#522c18'; ctx.strokeStyle = '#1f0e06'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-38, -56, 66, 30, 12); ctx.fill(); ctx.stroke();
      ctx.fillRect(-32 + gallop * 0.6, -28, 9, 28); ctx.fillRect(14 - gallop * 0.6, -28, 9, 28);
      ctx.fillStyle = this._bronzeGrad(ctx, 0, 28);
      ctx.beginPath(); ctx.roundRect(0, -96, 28, 44, 6); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(14, -108, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c82018';
      ctx.beginPath(); ctx.moveTo(4, -118); ctx.quadraticCurveTo(18, -138, 28, -112); ctx.fill();
      ctx.fillStyle = '#e8ecf0'; ctx.fillRect(8, -82, 74, 5.5);
      ctx.fillStyle = '#ff6a22';
      ctx.beginPath(); ctx.moveTo(82, -88); ctx.lineTo(100, -79); ctx.lineTo(82, -70); ctx.fill();
    } else if (e.type === 'harpy') {
      // Detailed Layered Feathered Storm Harpy!
      const flap = Math.sin(t * 18 + e.id) * 0.42;
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(0, -34);
        ctx.scale(s, 1);
        ctx.rotate(-0.32 + flap);
        for (let i = 0; i < 5; i++) {
          const wg = ctx.createLinearGradient(0, 0, -48, 12);
          wg.addColorStop(0, '#5a2d3a'); wg.addColorStop(0.6, '#362333'); wg.addColorStop(1, '#1a111a');
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.ellipse(-20 - i * 6, -4 + i * 5, 24 - i * 2, 5.5, -0.18 + i * 0.16, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      // Sculpted torso
      const tg = ctx.createLinearGradient(-12, -52, 12, -16);
      tg.addColorStop(0, '#3a2230'); tg.addColorStop(0.6, '#7a4b5a'); tg.addColorStop(1, '#b88b7d');
      ctx.fillStyle = tg; ctx.strokeStyle = '#1f1018'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-10, -48); ctx.quadraticCurveTo(0, -56, 12, -46);
      ctx.lineTo(9, -16); ctx.lineTo(-9, -16); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Glowing eyes & feathered crest
      ctx.fillStyle = '#381e2c';
      ctx.beginPath(); ctx.moveTo(-10, -52); ctx.lineTo(-18, -64); ctx.lineTo(-2, -55); ctx.fill();
      ctx.fillStyle = '#ffdf5e';
      ctx.shadowColor = '#ffaa22'; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(6, -47, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      // Sharp bronze talons
      ctx.strokeStyle = '#e0a44c'; ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-5, -16); ctx.lineTo(-9, -2); ctx.moveTo(5, -16); ctx.lineTo(10, -2);
      ctx.stroke();
    }

    if (flash) {
      ctx.strokeStyle = 'rgba(255, 232, 175, 0.9)';
      ctx.shadowColor = '#ff8c24';
      ctx.shadowBlur = 16;
      ctx.lineWidth = 3;
      ctx.strokeRect(-18, -e.h * 0.9, 36, e.h * 0.85);
    }

    ctx.restore();

    if (!e.dead && e.hp < e.maxHp) {
      const bw = 48;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(e.x - bw * 0.5, e.y - e.h * 1.12 - 14, bw, 5);
      ctx.fillStyle = e.canFinish ? '#ffdf4d' : '#ff3d28';
      ctx.fillRect(e.x - bw * 0.5 + 1, e.y - e.h * 1.12 - 13, (bw - 2) * Math.max(0, e.hp / e.maxHp), 3);
    }
  }

  /* ===================================================================
     6 TOWERING GOD BOSSES (Rich gradients & iconic mythic silhouettes)
     =================================================================== */
  _drawBoss(ctx, b, t) {
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.dead) {
      ctx.globalAlpha = Math.max(0, b.deathAlpha);
      ctx.translate(0, (1 - b.deathAlpha) * 32);
    }
    const hover = Math.sin(t * 3.5) * 6;
    const swing = b.attacking ? Math.sin(b.attackProg * Math.PI) : 0;

    if (b.windup > 0) {
      ctx.save();
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 26;
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.arc(0, -86, 78 + Math.sin(t * 32) * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.scale(b.dir, 1);

    if (b.id === 'poseidon') {
      const wg = ctx.createLinearGradient(0, -80, 0, 0);
      wg.addColorStop(0, 'rgba(65, 215, 255, 0.72)');
      wg.addColorStop(1, 'rgba(12, 85, 118, 0.25)');
      ctx.fillStyle = wg; ctx.shadowColor = '#2dd4ff'; ctx.shadowBlur = 22;
      ctx.beginPath(); ctx.moveTo(-54, 0); ctx.quadraticCurveTo(-24, -48, -18, -78 + hover);
      ctx.lineTo(18, -78 + hover); ctx.quadraticCurveTo(28, -48, 56, 0); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.translate(0, hover);
      ctx.fillStyle = '#125c75'; ctx.strokeStyle = '#6ce8ff'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.roundRect(-28, -140, 56, 74, 12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = this._bronzeGrad(ctx, -50, 50);
      ctx.beginPath(); ctx.moveTo(-30, -138); ctx.lineTo(-56, -162); ctx.lineTo(-26, -110); ctx.fill();
      ctx.beginPath(); ctx.moveTo(30, -138); ctx.lineTo(56, -162); ctx.lineTo(26, -110); ctx.fill();
      ctx.fillStyle = '#b4d6e0'; ctx.beginPath(); ctx.arc(0, -158, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f8d26e';
      ctx.beginPath(); ctx.moveTo(-18, -170); ctx.lineTo(-10, -200); ctx.lineTo(0, -178); ctx.lineTo(10, -200); ctx.lineTo(18, -170); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9bf6ff'; ctx.shadowColor = '#2dd4ff'; ctx.shadowBlur = 12; ctx.fillRect(4, -162, 10, 4); ctx.shadowBlur = 0;
      ctx.save(); ctx.translate(22, -114); ctx.rotate(-0.4 + swing * 1.45);
      ctx.strokeStyle = '#ffd268'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(88, 0); ctx.stroke();
      ctx.strokeStyle = '#70f2ff'; ctx.shadowColor = '#2dd4ff'; ctx.shadowBlur = 18; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(78, -22); ctx.lineTo(106, -16); ctx.moveTo(78, 0); ctx.lineTo(118, 0); ctx.moveTo(78, 22); ctx.lineTo(106, 16); ctx.moveTo(78, -22); ctx.lineTo(78, 22); ctx.stroke();
      ctx.restore();
    } else if (b.id === 'hades') {
      ctx.fillStyle = '#241916'; ctx.fillRect(-28, -58, 22, 58); ctx.fillRect(6, -58, 22, 58);
      ctx.fillStyle = '#361f1a'; ctx.strokeStyle = '#e06d38'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.roundRect(-40, -144, 80, 92, 14); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#ff5a22'; ctx.shadowColor = '#ff3812'; ctx.shadowBlur = 22;
        ctx.beginPath(); ctx.arc(s * 42, -138, 18 + Math.sin(t * 14 + s) * 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#211816'; ctx.beginPath(); ctx.roundRect(-22, -178, 44, 40, 12); ctx.fill();
      ctx.strokeStyle = '#a87846'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-18, -174); ctx.quadraticCurveTo(-48, -200, -28, -216);
      ctx.moveTo(18, -174); ctx.quadraticCurveTo(48, -200, 28, -216); ctx.stroke();
      ctx.fillStyle = '#ff7b24'; ctx.shadowColor = '#ff4411'; ctx.shadowBlur = 12; ctx.fillRect(2, -164, 12, 5); ctx.shadowBlur = 0;
      ctx.save(); ctx.translate(28, -108); ctx.rotate(-0.3 + swing * 1.4);
      ctx.strokeStyle = '#e0894a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(68 + swing * 52, 0); ctx.stroke();
      ctx.strokeStyle = '#4ef5c8'; ctx.shadowColor = '#4ef5c8'; ctx.shadowBlur = 14; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(76 + swing * 52, 0, 16, -1.3, 1.3); ctx.stroke(); ctx.restore();
    } else if (b.id === 'helios') {
      ctx.translate(0, hover - 20);
      ctx.save(); ctx.translate(0, -132); ctx.rotate(t * 0.9);
      ctx.strokeStyle = '#ffb838'; ctx.shadowColor = '#ff7b1c'; ctx.shadowBlur = 24; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 56, Math.sin(a) * 56); ctx.lineTo(Math.cos(a) * 78, Math.sin(a) * 78); ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = this._bronzeGrad(ctx, -24, 24);
      ctx.beginPath(); ctx.roundRect(-24, -124, 48, 66, 10); ctx.fill();
      ctx.fillStyle = '#fff3b8'; ctx.fillRect(-16, -110, 32, 8);
      ctx.fillStyle = 'rgba(255, 200, 74, 0.8)';
      ctx.beginPath(); ctx.ellipse(-44, -116, 36, 12, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe394'; ctx.beginPath(); ctx.arc(0, -142, 18, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(20, -100); ctx.rotate(-0.3 + swing * 1.3);
      ctx.fillStyle = '#fff3b8'; ctx.shadowColor = '#ff8c20'; ctx.shadowBlur = 16; ctx.fillRect(-10, -4, 96, 8); ctx.restore();
    } else if (b.id === 'hermes') {
      ctx.fillStyle = '#1b7a58'; ctx.fillRect(-16, -48, 12, 48); ctx.fillRect(4, -48, 12, 48);
      ctx.fillStyle = '#ffd86b';
      ctx.beginPath(); ctx.moveTo(-16, -12); ctx.lineTo(-34, -28); ctx.lineTo(-10, -24); ctx.fill();
      ctx.beginPath(); ctx.moveTo(16, -12); ctx.lineTo(36, -28); ctx.lineTo(12, -24); ctx.fill();
      ctx.fillStyle = '#259e72'; ctx.strokeStyle = '#ffd978'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.roundRect(-22, -118, 44, 72, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e6b84c'; ctx.beginPath(); ctx.arc(0, -134, 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff2be'; ctx.beginPath(); ctx.moveTo(-16, -138); ctx.lineTo(-42, -162); ctx.lineTo(-10, -148); ctx.fill();
      ctx.strokeStyle = '#ffd45c'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-14, -112); ctx.quadraticCurveTo(-50, -104 + Math.sin(t * 20) * 14, -76, -88); ctx.stroke();
      ctx.save(); ctx.translate(18, -88); ctx.rotate(-0.2 + swing * 1.6);
      ctx.fillStyle = '#70ffd0'; ctx.shadowColor = '#34e39b'; ctx.shadowBlur = 16;
      ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(66, -10); ctx.lineTo(80, 0); ctx.lineTo(62, 10); ctx.lineTo(0, 5); ctx.fill(); ctx.restore();
    } else if (b.id === 'hercules') {
      ctx.fillStyle = '#825836'; ctx.fillRect(-30, -56, 24, 56); ctx.fillRect(6, -56, 24, 56);
      ctx.fillStyle = '#c9976c'; ctx.beginPath(); ctx.roundRect(-42, -146, 84, 96, 16); ctx.fill();
      ctx.fillStyle = '#7d4d24';
      ctx.beginPath(); ctx.moveTo(-40, -146); ctx.lineTo(40, -68); ctx.lineTo(24, -58); ctx.lineTo(-42, -116); ctx.closePath(); ctx.fill();
      ctx.fillStyle = this._bronzeGrad(ctx, -22, 22);
      ctx.beginPath(); ctx.arc(0, -162, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5c3416'; ctx.fillRect(-10, -158, 22, 14);
      ctx.fillStyle = '#ffdf78'; ctx.fillRect(4, -168, 8, 4);
      const punch = swing * 48;
      ctx.fillStyle = this._bronzeGrad(ctx, 18 + punch, 70 + punch);
      ctx.strokeStyle = '#ff6a22'; ctx.lineWidth = 3;
      ctx.shadowColor = '#ff8024'; ctx.shadowBlur = swing > 0.2 ? 22 : 6;
      ctx.beginPath(); ctx.arc(42 + punch, -98, 28, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#4a1d06'; ctx.fillRect(36 + punch, -106, 22, 9); ctx.shadowBlur = 0;
    } else if (b.id === 'zeus') {
      const p2 = b.phase === 2;
      ctx.translate(0, hover - (p2 ? 12 : 0));
      if (p2) {
        const sg = ctx.createRadialGradient(0, -100, 12, 0, -100, 120);
        sg.addColorStop(0, 'rgba(84, 184, 255, 0.58)');
        sg.addColorStop(0.55, 'rgba(255, 220, 95, 0.2)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, -100, 120, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = p2 ? '#2c3348' : '#e6dcc5';
      ctx.beginPath(); ctx.moveTo(-26, -138); ctx.lineTo(26, -138); ctx.lineTo(44, 0); ctx.lineTo(-44, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f2c866'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = this._bronzeGrad(ctx, -34, 34);
      ctx.beginPath(); ctx.roundRect(-34, -148, 68, 56, 10); ctx.fill();
      ctx.fillStyle = '#e8d8c2'; ctx.beginPath(); ctx.arc(0, -166, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4f6fa';
      ctx.beginPath(); ctx.moveTo(-18, -162); ctx.lineTo(18, -162); ctx.lineTo(8, -124); ctx.lineTo(-8, -124); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffe57a'; ctx.shadowColor = '#ffe073'; ctx.shadowBlur = 18; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.ellipse(0, -196, 30, 7, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#9ee2ff'; ctx.fillRect(4, -170, 9, 4); ctx.shadowBlur = 0;
      ctx.save(); ctx.translate(28, -116); ctx.rotate(-0.55 + swing * 1.55);
      ctx.fillStyle = '#dff2ff'; ctx.shadowColor = p2 ? '#54b8ff' : '#ffe073'; ctx.shadowBlur = 24;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(118, -12); ctx.lineTo(136, 0); ctx.lineTo(118, 12); ctx.lineTo(0, 6); ctx.fill();
      ctx.fillStyle = '#f2c866'; ctx.fillRect(-6, -20, 12, 40); ctx.restore();
    }

    if (b.hitFlash > 0) {
      ctx.strokeStyle = 'rgba(255, 232, 165, 0.9)';
      ctx.shadowColor = '#ff8c24';
      ctx.shadowBlur = 20;
      ctx.lineWidth = 3.5;
      ctx.strokeRect(-44, -178, 88, 174);
    }

    ctx.restore();
  }

  _drawOmegaMarker(ctx, x, y, t) {
    const bob = Math.sin(t * 14) * 5;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.fillStyle = '#ff2e1a';
    ctx.shadowColor = '#ff381c';
    ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffde8a'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 21px serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Ω', 0, 1);
    ctx.restore();
  }

  _drawProjectiles(ctx, projs, t) {
    for (const pr of projs) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.shadowColor = pr.color;
      ctx.shadowBlur = 18;
      if (pr.kind === 'wave') {
        ctx.fillStyle = pr.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, pr.r * 1.1, pr.r * 1.7, 0, Math.PI * 0.5, Math.PI * 1.5, pr.vx > 0);
        ctx.fill();
        ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 3; ctx.stroke();
      } else if (pr.kind === 'soul') {
        ctx.fillStyle = pr.color;
        ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(Math.sign(pr.vx) * 4, -3, 3.5, 0, Math.PI * 2); ctx.fill();
      } else if (pr.kind === 'cyclone') {
        ctx.strokeStyle = pr.color; ctx.lineWidth = 4; ctx.rotate(t * 16);
        ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, Math.PI * 1.4); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, pr.r * 0.6, Math.PI, Math.PI * 2.4); ctx.stroke();
      } else {
        ctx.fillStyle = pr.color;
        ctx.beginPath(); ctx.arc(0, 0, pr.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(0, 0, pr.r * 0.45, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawSlashes(ctx, slashes) {
    for (const s of slashes) {
      const a = s.life / s.maxLife;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(s.dir, 1);
      ctx.rotate(s.angle);
      ctx.globalAlpha = a;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 22;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.thick * a;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.r, -s.arc * 0.5, s.arc * 0.5);
      ctx.stroke();
      ctx.strokeStyle = '#fff8dc';
      ctx.lineWidth = Math.max(2, s.thick * 0.34 * a);
      ctx.beginPath();
      ctx.arc(0, 0, s.r * 1.01, -s.arc * 0.42, s.arc * 0.42);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRings(ctx, rings) {
    for (const r of rings) {
      const a = r.life / r.maxLife;
      const rad = r.r + (1 - a) * r.grow;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = r.color;
      ctx.shadowColor = r.color;
      ctx.shadowBlur = 16;
      ctx.lineWidth = r.thick * a;
      ctx.beginPath();
      if (r.flat) ctx.ellipse(r.x, r.y, rad, rad * 0.24, 0, 0, Math.PI * 2);
      else ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (const p of particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.glow) { ctx.shadowColor = p.color; ctx.shadowBlur = 8; }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (p.shrink ? a : 1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawTexts(ctx, popups) {
    for (const p of popups) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      // Use LTR for numeric strings so "-12" never reverses into "12-"!
      ctx.direction = /^[+-]?\d+$/.test(String(p.text)) ? 'ltr' : 'rtl';
      ctx.font = `900 ${p.size || 20}px 'Noto Sans Arabic', sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(p.text, p.x + 1.5, p.y + 1.5);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }

  _drawScreenFX(ctx, state, W, H) {
    const v = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.35, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, state.player.rageActive ? 'rgba(130, 14, 6, 0.42)' : 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    if (state.flashAlpha > 0.01) {
      ctx.fillStyle = state.flashColor || '#ffffff';
      ctx.globalAlpha = state.flashAlpha;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    const hpPct = state.player.hp / state.player.maxHp;
    if (hpPct < 0.3 && state.mode === 'combat') {
      const pulse = 0.14 + Math.abs(Math.sin(state.time * 5)) * 0.22;
      ctx.strokeStyle = `rgba(220, 24, 16, ${pulse})`;
      ctx.lineWidth = 26;
      ctx.strokeRect(0, 0, W, H);
    }
  }
}

window.MythicRenderer = MythicRenderer;
