/**
 * Procedural sound effects via the Web Audio API — no audio files needed.
 * The context is created lazily on the first user gesture (autoplay policy).
 */

const MUTE_KEY = 'superball.muted';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private lastPlay = new Map<string, number>();
  private listeners = new Set<(m: boolean) => void>();
  muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  volume = 0.7;

  /** Call from a user gesture (click / keydown). Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.comp).connect(this.ctx.destination);
      // 1 s of white noise reused by every noise-based sound.
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02);
    this.listeners.forEach((l) => l(m));
  }

  toggleMute(): void {
    this.setMuted(!this.muted);
  }

  onMuteChange(fn: (m: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private ready(key: string, minGapMs: number): AudioContext | null {
    if (!this.ctx || !this.master || this.muted) return null;
    const now = performance.now();
    if (now - (this.lastPlay.get(key) ?? 0) < minGapMs) return null;
    this.lastPlay.set(key, now);
    return this.ctx;
  }

  private noise(ctx: AudioContext, t: number, dur: number, filter: BiquadFilterType, freq: number, q: number, gain: number, pan = 0): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g);
    this.out(ctx, g, pan);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private out(ctx: AudioContext, node: AudioNode, pan: number): void {
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p).connect(this.master!);
    } else {
      node.connect(this.master!);
    }
  }

  private tone(ctx: AudioContext, t: number, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, pan = 0, attack = 0.003): void {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    this.out(ctx, g, pan);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Soft, punchy kick: pitch-dropping sine thump + short filtered click. */
  kick(power: number, pan = 0): void {
    const ctx = this.ready('kick', 25);
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = Math.min(1, power / 8);
    this.tone(ctx, t, 'sine', 210 + p * 60, 52, 0.13, 0.55 + p * 0.35, pan);
    this.tone(ctx, t, 'triangle', 420, 120, 0.05, 0.18, pan);
    this.noise(ctx, t, 0.045, 'bandpass', 2400, 1.2, 0.25 + p * 0.2, pan);
  }

  /** Light touch / dribble. */
  touch(speed: number, pan = 0): void {
    const ctx = this.ready('touch', 60);
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = Math.min(1, speed / 5);
    this.tone(ctx, t, 'sine', 160, 70, 0.07, 0.12 + v * 0.22, pan);
  }

  /** Metallic clang: inharmonic partials with long decays. */
  post(speed: number, pan = 0): void {
    const ctx = this.ready('post', 70);
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = Math.min(1, speed / 6) * 0.9 + 0.1;
    const partials: Array<[number, number, number]> = [
      [523, 0.9, 0.9],
      [1347, 0.5, 0.55],
      [2213, 0.35, 0.4],
      [3089, 0.22, 0.25],
      [4410, 0.12, 0.15],
    ];
    for (const [f, g, d] of partials) this.tone(ctx, t, 'sine', f, f * 0.995, d, g * 0.22 * v, pan, 0.001);
    this.noise(ctx, t, 0.03, 'highpass', 5000, 0.7, 0.2 * v, pan);
  }

  /** Dull board thud. */
  wall(speed: number, pan = 0): void {
    const ctx = this.ready('wall', 50);
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = Math.min(1, speed / 6);
    this.noise(ctx, t, 0.12, 'lowpass', 380, 1, 0.35 + v * 0.4, pan);
    this.tone(ctx, t, 'sine', 95, 55, 0.12, 0.2 + v * 0.3, pan);
  }

  net(speed: number, pan = 0): void {
    const ctx = this.ready('net', 80);
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = Math.min(1, speed / 6);
    this.noise(ctx, t, 0.22, 'bandpass', 900, 0.6, 0.18 + v * 0.25, pan);
  }

  bump(speed: number, pan = 0): void {
    const ctx = this.ready('bump', 90);
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 'sine', 120, 60, 0.08, Math.min(0.25, speed * 0.06), pan);
  }

  /** Referee whistle — FM-trilled high sine. `blasts` = 1 short, 3 for full time. */
  whistle(blasts = 1, long = false): void {
    const ctx = this.ready('whistle', 300);
    if (!ctx) return;
    let t = ctx.currentTime + 0.02;
    for (let i = 0; i < blasts; i++) {
      const dur = long || i === blasts - 1 ? 0.55 : 0.2;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = 2650;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 34;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.setValueAtTime(0.16, t + dur - 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      this.out(ctx, g, 0);
      o.start(t);
      lfo.start(t);
      o.stop(t + dur + 0.02);
      lfo.stop(t + dur + 0.02);
      this.noise(ctx, t, dur, 'bandpass', 2600, 4, 0.05);
      t += dur + 0.12;
    }
  }

  /** Goal: rising synth arpeggio into a warm major chord + crowd swell. */
  goal(isGood: boolean): void {
    const ctx = this.ready('goal', 500);
    if (!ctx) return;
    const t = ctx.currentTime;
    const root = isGood ? 261.63 : 220;
    const intervals = isGood ? [1, 1.25, 1.5, 2] : [1, 1.189, 1.5, 2];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, t);
    filter.frequency.exponentialRampToValueAtTime(4200, t + 0.5);
    filter.Q.value = 2;
    this.out(ctx, filter, 0);
    intervals.forEach((m, i) => {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = root * m;
        o.detune.value = det;
        const g = ctx.createGain();
        const st = t + i * 0.07;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.exponentialRampToValueAtTime(0.05, st + 0.03);
        g.gain.setValueAtTime(0.05, st + 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
        o.connect(g).connect(filter);
        o.start(st);
        o.stop(t + 1.85);
      }
    });
    this.tone(ctx, t, 'sine', root / 2, root / 2, 1.2, 0.25, 0, 0.02);
    // Crowd roar: band-limited noise swelling and decaying.
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    src.connect(bp).connect(g);
    this.out(ctx, g, 0);
    src.start(t);
    src.stop(t + 2.5);
  }

  /** Short UI blip for menus. */
  ui(): void {
    const ctx = this.ready('ui', 40);
    if (!ctx) return;
    this.tone(ctx, ctx.currentTime, 'sine', 880, 1320, 0.06, 0.08);
  }

  /** Crisp 2-note chime when picking up a superpower orb. */
  powerPickup(pan = 0): void {
    const ctx = this.ready('pickup', 50);
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 'sine', 660, 880, 0.11, 0.16, pan);
    this.tone(ctx, t + 0.055, 'triangle', 990, 1320, 0.14, 0.15, pan);
  }

  /** Distinct procedural sound for activating each of the 6 superpowers. */
  powerUse(power: string, pan = 0): void {
    const ctx = this.ready(`puse-${power}`, 60);
    if (!ctx) return;
    const t = ctx.currentTime;
    switch (power) {
      case 'dash':
        this.noise(ctx, t, 0.14, 'bandpass', 1800, 1.4, 0.28, pan);
        this.tone(ctx, t, 'triangle', 320, 110, 0.12, 0.22, pan);
        break;
      case 'overcharge':
        this.tone(ctx, t, 'sawtooth', 220, 660, 0.22, 0.14, pan, 0.01);
        this.tone(ctx, t, 'sine', 440, 880, 0.22, 0.16, pan, 0.01);
        break;
      case 'freeze':
        this.tone(ctx, t, 'sine', 1568, 1318, 0.28, 0.16, pan, 0.002);
        this.tone(ctx, t + 0.03, 'triangle', 2093, 1760, 0.25, 0.13, pan, 0.002);
        this.noise(ctx, t, 0.09, 'highpass', 4500, 1.8, 0.18, pan);
        break;
      case 'phase':
        this.tone(ctx, t, 'sine', 520, 390, 0.26, 0.16, pan, 0.02);
        this.noise(ctx, t, 0.2, 'bandpass', 1200, 2.5, 0.12, pan);
        break;
      case 'curve':
        this.tone(ctx, t, 'triangle', 360, 740, 0.2, 0.16, pan, 0.01);
        break;
      case 'turbo':
        this.tone(ctx, t, 'sawtooth', 180, 540, 0.24, 0.12, pan, 0.015);
        this.noise(ctx, t, 0.16, 'bandpass', 1500, 1.2, 0.15, pan);
        break;
    }
  }

  /** Heavy resonant impact when an Overcharge or Curve shot connects. */
  powerKick(power: 'overcharge' | 'curve', pan = 0): void {
    const ctx = this.ready('pkick', 40);
    if (!ctx) return;
    const t = ctx.currentTime;
    if (power === 'overcharge') {
      this.tone(ctx, t, 'sine', 280, 42, 0.22, 0.55, pan);
      this.tone(ctx, t, 'sawtooth', 520, 110, 0.11, 0.2, pan);
      this.noise(ctx, t, 0.08, 'bandpass', 2200, 1.1, 0.32, pan);
    } else {
      this.tone(ctx, t, 'triangle', 480, 920, 0.15, 0.2, pan);
    }
  }

  /** Soft dry click when Freeze is pressed while the ball is out of range. */
  freezeMiss(pan = 0): void {
    const ctx = this.ready('fmiss', 120);
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 'sine', 240, 160, 0.07, 0.12, pan);
  }
}

export const audio = new AudioEngine();
