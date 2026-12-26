/* Fully synthesized soundscape — no external audio assets required. */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.started = false;
    this.nearness = 0;
    this.chase = 0;
    this.heartTimer = 0;
    this.creakTimer = 6;
    this.stepAlternate = 0;
    this.enraged = 0;
  }

  init() {
    if (this.ctx) {
      this.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.master.gain.exponentialRampToValueAtTime(0.72, ctx.currentTime + 2.0);

    // reusable noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099;
      b1 = 0.963 * b1 + white * 0.2965;
      b2 = 0.57 * b2 + white * 1.0526;
      d[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    }
    this._buildAmbient();
    this._buildMonsterBed();
    this._buildChaseBed();
    this.started = true;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  setMuted(m) {
    this.muted = m;
    if (!this.master || !this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(m ? 0.0001 : 0.72, this.ctx.currentTime, 0.08);
  }

  _noiseSource(loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    return s;
  }

  _buildAmbient() {
    const ctx = this.ctx;
    this.ambient = ctx.createGain();
    this.ambient.gain.value = 0.9;
    this.ambient.connect(this.master);

    // deep air rumble
    const air = this._noiseSource(true);
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 260;
    airFilter.Q.value = 0.4;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.5;
    air.connect(airFilter).connect(airGain).connect(this.ambient);
    air.start();

    // high thin draft
    const draft = this._noiseSource(true);
    const draftFilter = ctx.createBiquadFilter();
    draftFilter.type = 'bandpass';
    draftFilter.frequency.value = 1100;
    draftFilter.Q.value = 0.6;
    const draftGain = ctx.createGain();
    draftGain.gain.value = 0.035;
    const draftLfo = ctx.createOscillator();
    draftLfo.frequency.value = 0.09;
    const draftLfoGain = ctx.createGain();
    draftLfoGain.gain.value = 0.02;
    draftLfo.connect(draftLfoGain).connect(draftGain.gain);
    draftLfo.start();
    draft.connect(draftFilter).connect(draftGain).connect(this.ambient);
    draft.start();

    // oppressive sub drone
    for (const [freq, vol, detune] of [
      [41.2, 0.1, 0],
      [61.74, 0.045, 7],
      [82.4, 0.022, -5],
    ]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = vol;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05 + Math.random() * 0.07;
      const lg = ctx.createGain();
      lg.gain.value = vol * 0.45;
      lfo.connect(lg).connect(g.gain);
      lfo.start();
      o.connect(g).connect(this.ambient);
      o.start();
    }

    // distant music bleed: barely-there detuned pad
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 520;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.02;
    [220, 261.63, 329.63, 392].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = (i - 1.5) * 9;
      const g = ctx.createGain();
      g.gain.value = 0.25;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.03 + i * 0.017;
      const lg = ctx.createGain();
      lg.gain.value = 0.18;
      lfo.connect(lg).connect(g.gain);
      lfo.start();
      o.connect(g).connect(padFilter);
      o.start();
    });
    padFilter.connect(padGain).connect(this.ambient);
  }

  _buildMonsterBed() {
    const ctx = this.ctx;
    this.monsterGain = ctx.createGain();
    this.monsterGain.gain.value = 0;
    this.monsterGain.connect(this.master);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    filter.Q.value = 2.5;
    filter.connect(this.monsterGain);

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 43;
    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = 46.5;
    const g1 = ctx.createGain();
    g1.gain.value = 0.35;
    o1.connect(g1).connect(filter);
    o2.connect(g1);
    o1.start();
    o2.start();

    // wet breathing texture
    const breath = this._noiseSource(true);
    const bf = ctx.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = 360;
    bf.Q.value = 1.1;
    const bg = ctx.createGain();
    bg.gain.value = 0.35;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.42;
    const lg = ctx.createGain();
    lg.gain.value = 0.3;
    lfo.connect(lg).connect(bg.gain);
    lfo.start();
    breath.connect(bf).connect(bg).connect(this.monsterGain);
    breath.start();
  }

  _buildChaseBed() {
    const ctx = this.ctx;
    this.chaseGain = ctx.createGain();
    this.chaseGain.gain.value = 0;
    this.chaseGain.connect(this.master);

    // pulsing saw bass
    const bass = ctx.createOscillator();
    bass.type = 'sawtooth';
    bass.frequency.value = 36.7;
    const bf = ctx.createBiquadFilter();
    bf.type = 'lowpass';
    bf.frequency.value = 190;
    bf.Q.value = 5;
    const bg = ctx.createGain();
    bg.gain.value = 0.3;
    const pulse = ctx.createOscillator();
    pulse.type = 'square';
    pulse.frequency.value = 3.4;
    const pg = ctx.createGain();
    pg.gain.value = 0.16;
    pulse.connect(pg).connect(bg.gain);
    pulse.start();
    bass.connect(bf).connect(bg).connect(this.chaseGain);
    bass.start();

    // dissonant string cluster
    const clusterFilter = ctx.createBiquadFilter();
    clusterFilter.type = 'highpass';
    clusterFilter.frequency.value = 380;
    const clusterGain = ctx.createGain();
    clusterGain.gain.value = 0.075;
    [466.16, 493.88, 554.37, 739.99].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const det = ctx.createOscillator();
      det.frequency.value = 4 + i * 1.3;
      const dg = ctx.createGain();
      dg.gain.value = 5;
      det.connect(dg).connect(o.detune);
      det.start();
      const g = ctx.createGain();
      g.gain.value = 0.14;
      o.connect(g).connect(clusterFilter);
      o.start();
    });
    clusterFilter.connect(clusterGain).connect(this.chaseGain);
  }

  _noiseBurst({ dur = 0.15, gain = 0.3, type = 'lowpass', freq = 800, freqEnd = null, q = 1, delay = 0, attack = 0.005 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = this._noiseSource();
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.05);
  }

  _tone({ freq = 440, freqEnd = null, type = 'sine', dur = 0.2, gain = 0.2, delay = 0, attack = 0.005, curve = 'exp' }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(10, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    else g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  footstep(speed = 1, crouched = false, hidden = false) {
    if (!this.ctx) return;
    if (hidden) return;
    const s = crouched ? 0.45 : Math.min(1.25, 0.7 + speed * 0.1);
    this.stepAlternate = 1 - this.stepAlternate;
    const pitch = this.stepAlternate ? 1 : 0.88;
    this._noiseBurst({ dur: crouched ? 0.07 : 0.11, gain: 0.19 * s, type: 'lowpass', freq: 480 * pitch, freqEnd: 150, q: 0.8 });
    this._tone({ freq: 68 * pitch, freqEnd: 42, type: 'sine', dur: 0.11, gain: 0.2 * s });
    if (!crouched) {
      this._noiseBurst({ dur: 0.035, gain: 0.055 * s, type: 'highpass', freq: 2600, delay: 0.01 });
    }
  }

  jump() {
    this._noiseBurst({ dur: 0.14, gain: 0.15, type: 'lowpass', freq: 600, freqEnd: 250 });
    this._tone({ freq: 120, freqEnd: 70, dur: 0.12, gain: 0.12 });
  }

  land() {
    this._noiseBurst({ dur: 0.17, gain: 0.32, type: 'lowpass', freq: 300, freqEnd: 90, q: 0.8 });
    this._tone({ freq: 75, freqEnd: 38, dur: 0.18, gain: 0.34 });
  }

  flashlightClick() {
    this._noiseBurst({ dur: 0.025, gain: 0.16, type: 'bandpass', freq: 3100, q: 5 });
    this._noiseBurst({ dur: 0.018, gain: 0.11, type: 'bandpass', freq: 1900, q: 5, delay: 0.045 });
  }

  keyRattle() {
    for (let i = 0; i < 4; i++) {
      this._noiseBurst({ dur: 0.045, gain: 0.14, type: 'bandpass', freq: 1500 + i * 380, q: 4, delay: i * 0.075 });
      this._tone({ freq: 240 + i * 40, freqEnd: 150, type: 'triangle', dur: 0.06, gain: 0.06, delay: i * 0.075 });
    }
  }

  unlock() {
    this._noiseBurst({ dur: 0.06, gain: 0.28, type: 'bandpass', freq: 1300, q: 3 });
    this._tone({ freq: 180, freqEnd: 60, type: 'square', dur: 0.16, gain: 0.1, delay: 0.09 });
    this._noiseBurst({ dur: 0.3, gain: 0.14, type: 'lowpass', freq: 420, freqEnd: 130, delay: 0.15 });
  }

  pickup(kind = 'item') {
    if (kind === 'key') {
      [660, 880, 1320].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.55, gain: 0.13, delay: i * 0.075 }));
      [1320, 1760].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.7, gain: 0.04, delay: 0.12 + i * 0.06 }));
      this._noiseBurst({ dur: 0.06, gain: 0.09, type: 'highpass', freq: 5600, delay: 0.03 });
    } else {
      [330, 494, 660].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.35, gain: 0.12, delay: i * 0.06 }));
    }
  }

  keycard() {
    this._tone({ freq: 880, type: 'square', dur: 0.09, gain: 0.09 });
    this._tone({ freq: 1175, type: 'square', dur: 0.12, gain: 0.09, delay: 0.11 });
    this._noiseBurst({ dur: 0.06, gain: 0.1, type: 'bandpass', freq: 2200, q: 2, delay: 0.02 });
  }

  fuseInstall() {
    this._noiseBurst({ dur: 0.08, gain: 0.3, type: 'bandpass', freq: 900, q: 2 });
    this._tone({ freq: 110, type: 'sawtooth', dur: 0.36, gain: 0.16, delay: 0.08, freqEnd: 440 });
    this._noiseBurst({ dur: 0.5, gain: 0.22, type: 'highpass', freq: 3200, delay: 0.12 });
    this._noiseBurst({ dur: 0.35, gain: 0.3, type: 'lowpass', freq: 200, freqEnd: 60, delay: 0.25 });
  }

  powerOn() {
    this._tone({ freq: 55, type: 'sawtooth', dur: 2.2, gain: 0.14, freqEnd: 110, attack: 0.3 });
    this._noiseBurst({ dur: 2.4, gain: 0.26, type: 'bandpass', freq: 1200, freqEnd: 2800, q: 0.7, attack: 0.4 });
    // fluorescent ballast plinks
    for (let i = 0; i < 6; i++) {
      this._noiseBurst({ dur: 0.03, gain: 0.14, type: 'bandpass', freq: 2400 + i * 200, q: 6, delay: 0.4 + i * 0.22 });
    }
  }

  gateMotor(duration = 2.2) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(52, t);
    o.frequency.linearRampToValueAtTime(74, t + duration);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.12);
    g.gain.setValueAtTime(0.2, t + duration - 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + duration);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + duration + 0.05);
    // ratchet clicks
    const clicks = Math.floor(duration / 0.14);
    for (let i = 0; i < clicks; i++) {
      this._noiseBurst({ dur: 0.025, gain: 0.11, type: 'bandpass', freq: 1700 + Math.random() * 700, q: 4, delay: i * 0.14 });
    }
  }

  metalSlam() {
    this._noiseBurst({ dur: 0.35, gain: 0.48, type: 'lowpass', freq: 520, freqEnd: 90, q: 1.4 });
    this._tone({ freq: 88, freqEnd: 42, type: 'triangle', dur: 0.44, gain: 0.32 });
    this._noiseBurst({ dur: 0.14, gain: 0.18, type: 'bandpass', freq: 2400, q: 3, delay: 0.01 });
  }

  hideEnter() {
    this.metalSlam();
    this._tone({ freq: 210, freqEnd: 190, type: 'triangle', dur: 0.2, gain: 0.07, delay: 0.1 });
  }

  hideExit() {
    this.keyRattle();
    this._noiseBurst({ dur: 0.25, gain: 0.22, type: 'lowpass', freq: 400, freqEnd: 120, delay: 0.05 });
  }

  growl(intensity = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const base = 60 + Math.random() * 20;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 0.65, t + 1.1);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.linearRampToValueAtTime(160, t + 1.1);
    f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * intensity, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 1.35);
    this._noiseBurst({ dur: 1.1, gain: 0.17 * intensity, type: 'bandpass', freq: 420, freqEnd: 190, q: 2.2, attack: 0.2 });
  }

  howl() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [58, 87, 131].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 1.45, t + 0.5);
      o.frequency.linearRampToValueAtTime(f * 0.72, t + 2.4);
      const ff = ctx.createBiquadFilter();
      ff.type = 'lowpass';
      ff.frequency.setValueAtTime(220, t);
      ff.frequency.linearRampToValueAtTime(980, t + 0.8);
      ff.frequency.linearRampToValueAtTime(180, t + 2.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2 - i * 0.035, t + 0.3);
      g.gain.setValueAtTime(0.2 - i * 0.035, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(ff).connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 2.7);
    });
    this._noiseBurst({ dur: 2.2, gain: 0.28, type: 'bandpass', freq: 500, freqEnd: 240, q: 1.6, attack: 0.45 });
  }

  alarm() {
    for (let i = 0; i < 3; i++) {
      this._tone({ freq: 620, freqEnd: 840, type: 'square', dur: 0.26, gain: 0.06, delay: i * 0.6, attack: 0.02 });
      this._tone({ freq: 840, freqEnd: 620, type: 'square', dur: 0.26, gain: 0.06, delay: i * 0.6 + 0.26, attack: 0.02 });
    }
  }

  creak() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 1.2 + Math.random() * 1.4;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = 70 + Math.random() * 90;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (0.7 + Math.random() * 0.7), t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 480 + Math.random() * 700;
    f.Q.value = 9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  distantThud() {
    this._noiseBurst({ dur: 0.5, gain: 0.09, type: 'lowpass', freq: 130, freqEnd: 55, q: 1.2 });
    this._tone({ freq: 52, freqEnd: 34, type: 'sine', dur: 0.55, gain: 0.1 });
  }

  heartbeat(strength = 1) {
    this._tone({ freq: 62, freqEnd: 38, type: 'sine', dur: 0.15, gain: 0.28 * strength });
    this._tone({ freq: 54, freqEnd: 34, type: 'sine', dur: 0.18, gain: 0.2 * strength, delay: 0.17 });
  }

  jumpscare() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // sub impact
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 1.5);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.95, t + 0.015);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    sub.connect(sg).connect(this.master);
    sub.start(t);
    sub.stop(t + 1.9);

    // shredded noise scream
    this._noiseBurst({ dur: 1.35, gain: 0.8, type: 'bandpass', freq: 2600, freqEnd: 620, q: 1.5, attack: 0.01 });
    this._noiseBurst({ dur: 0.5, gain: 0.65, type: 'highpass', freq: 1600, q: 0.7, attack: 0.005 });

    // metallic shriek cluster
    const shaper = ctx.createWaveShaper();
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 5);
    }
    shaper.curve = curve;
    const sg2 = ctx.createGain();
    sg2.gain.setValueAtTime(0.0001, t);
    sg2.gain.exponentialRampToValueAtTime(0.48, t + 0.02);
    sg2.gain.setValueAtTime(0.48, t + 0.78);
    sg2.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
    shaper.connect(sg2).connect(this.master);
    [
      [1240, 840, 220],
      [1480, 930, 305],
      [980, 510, 170],
      [1860, 1200, 410],
    ].forEach(([f0, f1, f2], i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'sawtooth' : 'square';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.24);
      o.frequency.exponentialRampToValueAtTime(f2, t + 1.25);
      const g = ctx.createGain();
      g.gain.value = 0.22;
      o.connect(g).connect(shaper);
      o.start(t);
      o.stop(t + 1.5);
    });
  }

  win() {
    if (!this.ctx) return;
    const notes = [146.83, 220, 293.66, 369.99, 440];
    notes.forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', dur: 3.4, gain: 0.08, delay: i * 0.17, attack: 0.25, curve: 'linear' });
      this._tone({ freq: f * 2, type: 'sine', dur: 2.6, gain: 0.028, delay: i * 0.17 + 0.08, attack: 0.3, curve: 'linear' });
    });
    this._noiseBurst({ dur: 2.8, gain: 0.1, type: 'bandpass', freq: 1800, q: 0.5, attack: 1.0 });
  }

  /** Called every frame with the monster's proximity and state. */
  update(dt, { nearness = 0, chasing = false, hidden = false, enraged = false }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.nearness += (nearness - this.nearness) * Math.min(1, dt * 3.5);
    const chaseTarget = chasing ? 1 : 0;
    this.chase += (chaseTarget - this.chase) * Math.min(1, dt * (chasing ? 4 : 0.8));
    this.enraged += ((enraged ? 1 : 0) - this.enraged) * Math.min(1, dt * 1.5);

    this.monsterGain.gain.setTargetAtTime(Math.min(0.62, this.nearness * 0.62), now, 0.18);
    this.chaseGain.gain.setTargetAtTime(this.chase * 0.56, now, 0.25);
    this.ambient.gain.setTargetAtTime(0.9 - this.chase * 0.32 - this.enraged * 0.1, now, 0.3);

    // heartbeat
    const beatNeed = Math.min(1, Math.max(0, (this.nearness - 0.25) * 1.6 + (chasing ? 0.35 : 0) + (enraged && this.nearness > 0.1 ? 0.3 : 0)));
    if (beatNeed > 0.02) {
      const bpm = 60 + beatNeed * 78 + (chasing ? 22 : 0);
      this.heartTimer -= dt;
      if (this.heartTimer <= 0) {
        this.heartbeat(Math.min(1, 0.35 + beatNeed * 0.8));
        this.heartTimer = 60 / bpm;
      }
    } else {
      this.heartTimer = 0.15;
    }

    // random creaks / distant thuds
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      if (Math.random() < 0.35) this.distantThud();
      else this.creak();
      this.creakTimer = 7 + Math.random() * 13;
    }
  }
}
