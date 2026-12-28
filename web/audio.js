/* =====================================================================
   WRATH OF OLYMPUS — Synthesized Web Audio SFX & Mythic Percussion
   Zero external audio files — 100% offline procedural audio.
   ===================================================================== */
class MythicAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuf = null;
    this.drumTimer = null;
    this.drumStep = 0;
    this.inBoss = false;
    this.ambientOn = false;
    this.ambientGain = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(this.ctx.destination);
      this._makeNoiseBuffer();
      this._startAmbientWind();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  _makeNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  _startAmbientWind() {
    if (this.ambientOn || !this.noiseBuf) return;
    this.ambientOn = true;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.045;
    this.ambientGain = gain;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  setCombatIntensity(active, isBoss) {
    this.inBoss = !!(active && isBoss);
    if (active && !this.drumTimer) {
      this.drumStep = 0;
      this.drumTimer = setInterval(() => this._tickWarDrums(), 210);
    } else if (!active && this.drumTimer) {
      clearInterval(this.drumTimer);
      this.drumTimer = null;
    }
  }

  _tickWarDrums() {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const pattern = this.inBoss
      ? [1, 0, 0.5, 0, 0.85, 0, 0.4, 0.65, 1, 0, 0.5, 0.55, 0.9, 0.45, 0, 0.6]
      : [0.65, 0, 0, 0, 0.4, 0, 0, 0.3, 0.6, 0, 0, 0, 0.4, 0, 0.25, 0];
    const hit = pattern[this.drumStep % pattern.length];
    this.drumStep++;
    if (hit <= 0) return;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = this.inBoss ? 68 : 54;
    osc.frequency.setValueAtTime(base * (hit > 0.8 ? 1.18 : 1), t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.16);
    g.gain.setValueAtTime(hit * (this.inBoss ? 0.16 : 0.08), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.23);

    // Subtle metallic anvil accent on strong boss beat
    if (this.inBoss && this.drumStep % 8 === 1) {
      const o2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(110, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      g2.gain.setValueAtTime(0.045, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o2.connect(lp);
      lp.connect(g2);
      g2.connect(this.master);
      o2.start(t);
      o2.stop(t + 0.36);
    }
  }

  _noiseBurst(dur, freq, q, vol, endFreq) {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(freq, t);
    if (endFreq) filt.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  _tone(type, f1, f2, dur, vol) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  chainSlash(comboStep = 0) {
    this.unlock();
    const pitch = 900 + comboStep * 180;
    this._noiseBurst(0.14, pitch, 1.8, 0.28, 300);
    this._tone('sawtooth', 320 + comboStep * 40, 120, 0.09, 0.08);
  }

  heavySlash() {
    this.unlock();
    this._noiseBurst(0.28, 520, 0.9, 0.42, 120);
    this._tone('sawtooth', 160, 42, 0.24, 0.22);
    this._tone('triangle', 92, 34, 0.28, 0.26);
  }

  hitImpact(heavy = false) {
    this.unlock();
    this._tone('triangle', heavy ? 120 : 175, 36, heavy ? 0.19 : 0.11, heavy ? 0.38 : 0.24);
    this._noiseBurst(heavy ? 0.15 : 0.07, heavy ? 1400 : 2100, 1.2, heavy ? 0.32 : 0.2, 420);
  }

  playerHurt() {
    this.unlock();
    this._tone('sawtooth', 140, 52, 0.2, 0.26);
    this._noiseBurst(0.18, 600, 0.8, 0.28, 180);
  }

  parryClang(perfect = false) {
    this.unlock();
    if (perfect) {
      this._tone('triangle', 1080, 620, 0.42, 0.34);
      this._tone('sine', 1620, 980, 0.5, 0.22);
      this._tone('square', 220, 90, 0.22, 0.14);
    } else {
      this._tone('square', 640, 280, 0.14, 0.18);
    }
  }

  dodge() {
    this.unlock();
    this._noiseBurst(0.16, 1200, 0.9, 0.18, 280);
  }

  jump(double = false) {
    this.unlock();
    if (double) {
      this._noiseBurst(0.22, 1600, 1.1, 0.22, 480);
      this._tone('sine', 240, 480, 0.16, 0.1);
    } else {
      this._tone('triangle', 140, 290, 0.11, 0.12);
    }
  }

  rageRoar() {
    this.unlock();
    this._tone('sawtooth', 110, 48, 0.65, 0.28);
    this._tone('sawtooth', 165, 62, 0.6, 0.18);
    this._noiseBurst(0.55, 780, 0.7, 0.34, 150);
  }

  thunder() {
    this.unlock();
    this._noiseBurst(0.55, 320, 0.5, 0.34, 65);
    this._tone('sawtooth', 75, 28, 0.45, 0.24);
  }

  warHorn() {
    this.unlock();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [73.42, 110, 146.83].forEach((freq, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const lp = this.ctx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420 + idx * 140, t);
      lp.frequency.exponentialRampToValueAtTime(220, t + 1.4);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 1.55);
    });
  }

  orbPickup(kind = 'red') {
    if (!this.ctx || this.muted) return;
    if (kind === 'green') this._tone('sine', 520, 860, 0.14, 0.12);
    else if (kind === 'blue') this._tone('sine', 640, 1080, 0.14, 0.11);
    else this._tone('triangle', 420, 620, 0.08, 0.06);
  }

  finisherBoom() {
    this.unlock();
    this._tone('sawtooth', 95, 24, 0.72, 0.36);
    this._noiseBurst(0.45, 1600, 0.6, 0.38, 120);
    this._tone('triangle', 540, 180, 0.4, 0.2);
  }

  bossDefeat() {
    this.unlock();
    this.thunder();
    setTimeout(() => this.warHorn(), 260);
  }

  uiClick() {
    this.unlock();
    this._tone('triangle', 320, 210, 0.06, 0.1);
  }
}

window.audioFX = new MythicAudio();
