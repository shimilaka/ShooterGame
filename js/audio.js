'use strict';
/* ==================================================================
   NEON ROGUE — procedural horror audio (Web Audio, no assets)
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
    this.master.gain.value = 0.38;
    this.master.connect(this.ctx.destination);
    this.noiseBuf = this._makeNoise();
  }
  _makeNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.82 + white * 0.18;
      d[i] = white * 0.65 + last * 0.35;
    }
    return buf;
  }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.38;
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
    const g = this._env(o, t0, 0.008, dur, peak);
    g.connect(dest || this.master);
    o.start(t0); o.stop(t0 + dur + 0.08);
  }
  _noise(t0, dur, peak, filterType, f0, f1, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType || 'lowpass';
    f.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    if (q) f.Q.value = q;
    const g = this._env(f, t0, 0.006, dur, peak);
    src.connect(f);
    g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.08);
  }
  now() { return this.ctx ? this.ctx.currentTime : 0; }
  _ok() { return this.ctx && !this.muted; }

  shoot() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.075, 0.30, 'highpass', 2400, 900);
    this._osc('sine', 155, 42, t, 0.14, 0.34);
    this._noise(t + 0.035, 0.16, 0.09, 'bandpass', 1100, 260, 0.8);
    this._noise(t + 0.09, 0.035, 0.05, 'highpass', 3500, 2500);
  }
  enemyShoot() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.20, 0.13, 'bandpass', 850, 180, 1.8);
    this._osc('sawtooth', 170, 62, t, 0.18, 0.07);
  }
  hit() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.075, 0.17, 'bandpass', 620, 180, 1.2);
    this._osc('sine', 95, 38, t, 0.09, 0.13);
  }
  crit() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.045, 0.22, 'highpass', 2800, 1400);
    this._noise(t + 0.025, 0.11, 0.15, 'bandpass', 480, 160, 1.4);
    this._osc('sine', 80, 32, t, 0.13, 0.18);
  }
  explode(big) {
    if (!this._ok()) return;
    const t = this.now();
    const d = big ? 0.75 : 0.38;
    this._noise(t, d, big ? 0.55 : 0.34, 'lowpass', big ? 950 : 1400, 45);
    this._osc('sine', big ? 95 : 130, 24, t, d, big ? 0.48 : 0.26);
  }
  hurt() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sine', 85, 32, t, 0.28, 0.32);
    this._noise(t, 0.22, 0.18, 'lowpass', 620, 120);
    this._osc('sawtooth', 190, 75, t + 0.04, 0.32, 0.055);
  }
  dash() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.16, 0.10, 'bandpass', 420, 1300, 0.7);
    this._noise(t + 0.08, 0.08, 0.07, 'lowpass', 300, 180);
  }
  pickup() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sine', 620, 600, t, 0.12, 0.07);
    this._osc('sine', 933, 910, t + 0.07, 0.16, 0.045);
  }
  upgrade() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sine', 48, 42, t, 0.8, 0.11);
    [392, 466, 587].forEach((f, i) => this._osc('triangle', f, f * 0.995, t + 0.12 + i * 0.11, 0.35, 0.055));
    this._noise(t, 0.65, 0.035, 'bandpass', 900, 1400, 3);
  }
  waveStart(n) {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sawtooth', 92, 78, t, 0.85, 0.055);
    this._osc('sawtooth', 97, 82, t, 0.85, 0.045);
    this._noise(t + 0.15, 0.35, 0.07, 'bandpass', 1200, 350, 4);
    if (n % 5 === 0) {
      this._osc('sawtooth', 622, 610, t + 0.35, 0.8, 0.075);
      this._osc('sawtooth', 635, 620, t + 0.35, 0.8, 0.065);
      this._osc('sine', 62, 25, t + 0.35, 1.1, 0.28);
    }
  }
  gameOver() {
    if (!this._ok()) return;
    const t = this.now();
    this._osc('sawtooth', 72, 24, t, 1.8, 0.18);
    this._noise(t, 1.4, 0.12, 'lowpass', 500, 60);
    this._osc('sine', 960, 955, t + 0.65, 1.4, 0.035);
  }
  bossDie() {
    if (!this._ok()) return;
    this.growl(1);
    this.explode(true);
  }

  bodyFall() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.20, 0.13, 'lowpass', 520, 90);
    this._osc('sine', 72, 32, t, 0.18, 0.13);
  }
  footstep(side) {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.085, 0.065, 'lowpass', side ? 520 : 430, 130);
    this._osc('sine', side ? 78 : 70, 42, t, 0.075, 0.045);
  }
  heartbeat(intensity) {
    if (!this._ok()) return;
    const t = this.now();
    const peak = 0.10 + intensity * 0.17;
    this._osc('sine', 58, 34, t, 0.13, peak);
    this._osc('sine', 52, 30, t + 0.17, 0.15, peak * 0.72);
  }
  whisper() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 1.25, 0.032, 'bandpass', 1500, 650, 5);
    this._noise(t + 0.35, 0.8, 0.022, 'bandpass', 2300, 900, 6);
    this._osc('sine', 175, 128, t + 0.15, 0.85, 0.012);
  }
  growl(intensity) {
    if (!this._ok()) return;
    const t = this.now();
    const amount = intensity === undefined ? 0.5 : intensity;
    this._osc('sawtooth', 78, 30, t, 0.72, 0.07 + amount * 0.11);
    this._osc('sawtooth', 83, 34, t + 0.03, 0.66, 0.04 + amount * 0.07);
    this._noise(t, 0.58, 0.05 + amount * 0.07, 'lowpass', 360, 90);
  }
  portal() {
    if (!this._ok()) return;
    const t = this.now();
    this._noise(t, 0.85, 0.065, 'bandpass', 180, 1700, 2.5);
    this._osc('sine', 42, 82, t, 0.8, 0.07);
    this._osc('triangle', 210, 105, t + 0.4, 0.5, 0.025);
  }
  ambientEvent(intensity) {
    if (!this._ok()) return;
    const t = this.now();
    const event = Math.floor(Math.random() * 4);
    if (event === 0) {
      this._osc('square', 330, 105, t, 0.5, 0.025);
      this._noise(t, 0.7, 0.035, 'bandpass', 1400, 300, 5);
    } else if (event === 1) {
      this.whisper();
    } else if (event === 2) {
      this._osc('sine', 38, 34, t, 2.4, 0.05 + intensity * 0.025);
      this._noise(t, 2.1, 0.025, 'lowpass', 240, 90);
    } else {
      this._noise(t, 0.12, 0.045, 'lowpass', 380, 100);
      this._noise(t + 0.42, 0.12, 0.035, 'lowpass', 340, 90);
    }
  }

  /* Low facility drone and unpredictable distant sounds. */
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    this.musicStep = 0;
    const tick = () => {
      if (!this.ctx) return;
      if (!this.muted) {
        const t = this.now();
        this._osc('sine', 41, 40, t, 2.3, 0.045 + this.intensity * 0.022);
        this._osc('sine', 55, 54, t, 2.1, 0.022 + this.intensity * 0.012);
        this._noise(t, 2.0, 0.014, 'lowpass', 260, 75);
        if (this.musicStep % 3 === 2) this.ambientEvent(this.intensity);
      }
      this.musicStep++;
      this.musicTimer = setTimeout(tick, 1900 + Math.random() * 1100);
    };
    tick();
  }
  stopMusic() {
    if (this.musicTimer) { clearTimeout(this.musicTimer); this.musicTimer = null; }
  }
}

const Audio = new AudioEngine();
