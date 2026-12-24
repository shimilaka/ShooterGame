'use strict';
/* ==================================================================
   NEON ROGUE — Audio Engine (procedural Web Audio, no assets)
   ================================================================== */

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.intensity = 0;
  }
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;
    this.master.connect(this.ctx.destination);
    this.noiseBuf = this._makeNoise();
  }
  _makeNoise() {
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.35;
  }
  _env(node, t0, a, d, peak) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    node.connect(g);
    return g;
  }
  _osc(type, f0, f1, t0, dur, peak, dest) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = this._env(o, t0, 0.005, dur, peak);
    g.connect(dest || this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  _noise(t0, dur, peak, filterType, f0, f1, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType || 'lowpass';
    f.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    if (q) f.Q.value = q;
    const g = this._env(f, t0, 0.005, dur, peak);
    src.connect(f);
    g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }
  now() { return this.ctx ? this.ctx.currentTime : 0; }
  _ok() { return this.ctx && !this.muted; }

  shoot() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('square', 700 + Math.random() * 200, 180, t, 0.07, 0.12);
    this._noise(t, 0.04, 0.06, 'highpass', 3000, 3000);
  }
  enemyShoot() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sawtooth', 300, 120, t, 0.12, 0.07);
  }
  hit() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.05, 0.12, 'bandpass', 1500 + Math.random() * 1000, 800, 1.5);
  }
  crit() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('square', 1600, 2400, t, 0.06, 0.1);
    this._osc('square', 2400, 3200, t + 0.03, 0.05, 0.08);
  }
  explode(big) {
    if (!this._ok()) return;
    const t = this.now();
    const d = big ? 0.5 : 0.25;
    this._noise(t, d, big ? 0.5 : 0.3, 'lowpass', big ? 1200 : 2000, 60);
    this._osc('sine', big ? 120 : 200, 30, t, d, big ? 0.4 : 0.2);
  }
  hurt() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sawtooth', 200, 50, t, 0.25, 0.25);
    this._noise(t, 0.15, 0.15, 'lowpass', 800, 200);
  }
  dash() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.18, 0.15, 'bandpass', 400, 3000, 2);
  }
  pickup() {
    if (!this._ok()) return;
    const t = this.now();
    [523, 659, 784, 1047].forEach((f, i) => this._osc('sine', f, f, t + i * 0.06, 0.12, 0.12));
  }
  upgrade() {
    if (!this._ok()) return;
    const t = this.now();
    [392, 523, 659, 784, 1047].forEach((f, i) => {
      this._osc('triangle', f, f, t + i * 0.08, 0.2, 0.14);
      this._osc('sine', f * 2, f * 2, t + i * 0.08, 0.15, 0.05);
    });
  }
  waveStart(n) {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sawtooth', 220, 220, t, 0.15, 0.12);
    this._osc('sawtooth', 330, 330, t + 0.18, 0.25, 0.12);
    if (n % 5 === 0) {
      this._osc('sawtooth', 110, 55, t + 0.5, 0.8, 0.2);
      this._osc('sawtooth', 113, 57, t + 0.5, 0.8, 0.2);
    }
  }
  gameOver() {
    if (!this._ok()) return;
    const t = this.now();
    [330, 262, 196, 131].forEach((f, i) => this._osc('sawtooth', f, f * 0.98, t + i * 0.22, 0.3, 0.18));
  }
  bossDie() {
    if (!this._ok()) return;
    const t = this.now();
    this.explode(true);
    [262, 330, 392, 523, 659, 784].forEach((f, i) => this._osc('triangle', f, f, t + 0.3 + i * 0.09, 0.25, 0.15));
  }

  /* Procedural dark-synthwave loop */
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    this.musicStep = 0;
    const bassSeq = [55, 55, 65.4, 55, 49, 49, 58.3, 49];
    const arpSeq  = [220, 261.6, 329.6, 261.6, 196, 246.9, 293.7, 246.9];
    const tick = () => {
      if (!this.ctx) return;
      if (this.muted) { this.musicTimer = setTimeout(tick, 240); return; }
      const t = this.now();
      const s = this.musicStep % 8;
      this._osc('sawtooth', bassSeq[s], bassSeq[s], t, 0.22, 0.08 + this.intensity * 0.04);
      if (this.intensity > 0.3 && this.musicStep % 2 === 0) {
        this._osc('square', arpSeq[s] * 2, arpSeq[s] * 2, t, 0.1, 0.03 + this.intensity * 0.02);
      }
      if (this.musicStep % 2 === 1) this._noise(t, 0.03, 0.025, 'highpass', 8000, 8000);
      if (this.musicStep % 4 === 0) this._osc('sine', 120, 40, t, 0.12, 0.2);
      this.musicStep++;
      this.musicTimer = setTimeout(tick, 240 - this.intensity * 60);
    };
    tick();
  }
  stopMusic() {
    if (this.musicTimer) { clearTimeout(this.musicTimer); this.musicTimer = null; }
  }
}

const Audio = new AudioEngine();
