/**
 * A small synthesiser: every sound in the game is made from these pieces at
 * run time, so there are no audio files to load or license. Works on a live
 * AudioContext or an OfflineAudioContext (for level checks).
 */
export interface NoiseOptions { type?: BiquadFilterType; f0: number; f1?: number; q?: number; gain: number; attack?: number; pink?: boolean }
export interface ToneOptions { type?: OscillatorType; f0: number; f1?: number; gain: number; attack?: number; detune?: number }

const FLOOR = 0.0001;

export class Synth {
  private white: AudioBuffer;
  private pink: AudioBuffer;

  constructor(readonly ctx: BaseAudioContext) {
    this.white = this.makeNoise(false);
    this.pink = this.makeNoise(true);
  }

  private makeNoise(pink: boolean): AudioBuffer {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(1, sampleRate * 3, sampleRate), d = buffer.getChannelData(0);
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      a = 0.997 * a + 0.03 * w; b = 0.963 * b + 0.075 * w; c = 0.57 * c + 0.3 * w;
      d[i] = (a + b + c + w * 0.1) * 0.9;
    }
    // Blend the ends so it loops without a click.
    const n = Math.floor(sampleRate * 0.05);
    for (let i = 0; i < n; i++) d[i] = d[i] * (i / n) + d[d.length - n + i] * (1 - i / n);
    return buffer;
  }

  /** Looping noise, for wind and water. Starts at once and runs until stopped. */
  loop(pink = true): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = pink ? this.pink : this.white;
    s.loop = true;
    s.loopEnd = s.buffer.duration - 0.05;
    s.start(this.ctx.currentTime, Math.random() * 2);
    return s;
  }

  private envelope(t: number, dur: number, gain: number, attack: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(FLOOR, t);
    g.gain.exponentialRampToValueAtTime(Math.max(FLOOR * 2, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + Math.max(attack + 0.01, dur));
    return g;
  }

  /** A burst of filtered noise: whooshes, thumps, splashes, breath. */
  noise(out: AudioNode, t: number, dur: number, o: NoiseOptions) {
    const s = this.ctx.createBufferSource();
    s.buffer = o.pink ? this.pink : this.white;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = o.type ?? "bandpass";
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    const g = this.envelope(t, dur, o.gain, o.attack ?? 0.004);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.02);
  }

  /** A pitched note that can slide from one frequency to another. */
  tone(out: AudioNode, t: number, dur: number, o: ToneOptions) {
    const s = this.ctx.createOscillator();
    s.type = o.type ?? "sine";
    s.frequency.setValueAtTime(o.f0, t);
    if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    if (o.detune) s.detune.value = o.detune;
    const g = this.envelope(t, dur, o.gain, o.attack ?? 0.004);
    s.connect(g).connect(out);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  /** Struck metal: partials that don't line up, each dying at its own rate. */
  metal(out: AudioNode, t: number, dur: number, base: number, gain: number) {
    for (const [ratio, level, length] of [[1, 1, 1], [1.483, 0.7, 0.8], [2.12, 0.55, 0.6], [2.76, 0.5, 0.45], [4.07, 0.35, 0.3], [5.4, 0.25, 0.2]]) {
      this.tone(out, t, dur * length, { f0: base * ratio * (0.99 + Math.random() * 0.02), gain: gain * level * 0.5, attack: 0.001 });
    }
  }

  /** Frequency-modulated bell. */
  bell(out: AudioNode, t: number, dur: number, f: number, gain: number, bright = 1.5, ratio = 3.5) {
    const c = this.ctx.createOscillator(), m = this.ctx.createOscillator(), depth = this.ctx.createGain();
    c.frequency.value = f;
    m.frequency.value = f * ratio;
    depth.gain.setValueAtTime(f * bright, t);
    depth.gain.exponentialRampToValueAtTime(f * 0.01 + 0.01, t + dur * 0.5);
    m.connect(depth).connect(c.frequency);
    const g = this.envelope(t, dur, gain, 0.003);
    c.connect(g).connect(out);
    c.start(t); m.start(t); c.stop(t + dur + 0.02); m.stop(t + dur + 0.02);
  }

  /** Somewhere between the ears: -1 left, 1 right. */
  pan(out: AudioNode, at: number): AudioNode { const p = this.ctx.createStereoPanner(); p.pan.value = at; p.connect(out); return p; }

  /** The same, crossing over as it plays. */
  sweep(out: AudioNode, t: number, dur: number, from: number, to: number): AudioNode {
    const p = this.ctx.createStereoPanner();
    p.pan.setValueAtTime(from, t); p.pan.linearRampToValueAtTime(to, t + dur);
    p.connect(out);
    return p;
  }

  private curves = new Map<number, Float32Array<ArrayBuffer>>();
  /** Pushed hard, so it saturates: low notes gain the overtones small speakers need, and blows sound struck rather than played. */
  drive(out: AudioNode, amount: number): AudioNode {
    const key = Math.round(amount * 4) / 4;
    let curve = this.curves.get(key);
    if (!curve) {
      curve = new Float32Array(1025);
      for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * key + 0.12 * key * x * x) / Math.tanh(key); }
      this.curves.set(key, curve);
    }
    const w = this.ctx.createWaveShaper();
    w.curve = curve;
    w.connect(out);
    return w;
  }

  /** Something hollow that rings at these pitches: stone, wood, a throat. Play noise into it. */
  body(out: AudioNode, pitches: number[], q: number, gain: number): AudioNode {
    const into = this.ctx.createGain();
    for (const [i, f] of pitches.entries()) {
      const r = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      r.type = "bandpass"; r.frequency.value = f; r.Q.value = q;
      g.gain.value = gain * (1 - i * 0.2);
      into.connect(r).connect(g).connect(out);
    }
    return into;
  }

  /** A pitch that falls fast and then settles, the way struck things do. */
  drop(out: AudioNode, t: number, dur: number, from: number, to: number, gain: number) {
    const s = this.ctx.createOscillator();
    s.frequency.setValueAtTime(from, t);
    s.frequency.exponentialRampToValueAtTime(to * 1.35, t + dur * 0.12);
    s.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.envelope(t, dur, gain, 0.0015);
    s.connect(g).connect(out);
    s.start(t); s.stop(t + dur + 0.02);
  }

  /** A low note that flutters `rate` times a second: engines, throats, stone on stone. */
  rough(out: AudioNode, t: number, dur: number, f0: number, f1: number, gain: number, rate: number, depth: number) {
    const s = this.ctx.createOscillator(), m = this.ctx.createOscillator(), k = this.ctx.createGain(), am = this.ctx.createGain();
    s.type = "sawtooth";
    s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + dur);
    m.type = "triangle"; m.frequency.setValueAtTime(rate, t); m.frequency.linearRampToValueAtTime(rate * 0.7, t + dur);
    am.gain.value = 1 - depth / 2; k.gain.value = depth / 2;
    m.connect(k).connect(am.gain);
    const g = this.envelope(t, dur, gain, dur * 0.12);
    s.connect(am).connect(g).connect(out);
    s.start(t); m.start(t); s.stop(t + dur + 0.02); m.stop(t + dur + 0.02);
  }

  /**
   * A scatter of tiny sounds: sparks, embers, gravel, splinters. They are painted
   * into one stretch of sound rather than made one by one, so a hundred cost no
   * more than three. `bunch` over 1 crowds them toward the start, under 1 toward
   * the end; `each` is how long one lasts.
   */
  grains(out: AudioNode, t: number, dur: number, o: { count: number; f0: number; f1: number; q: number; gain: number; each: number; bunch: number; wide: number }) {
    const { sampleRate } = this.ctx, n = Math.ceil(sampleRate * (dur + o.each)), buffer = this.ctx.createBuffer(o.wide ? 2 : 1, n, sampleRate), L = buffer.getChannelData(0), R = o.wide ? buffer.getChannelData(1) : L;
    const each = Math.ceil(o.each * sampleRate);
    for (let g = 0; g < o.count; g++) {
      const at = Math.floor(Math.random() ** o.bunch * dur * sampleRate), len = Math.floor(each * (0.5 + Math.random())), w = Math.PI * 2 * (o.f0 * (o.f1 / o.f0) ** Math.random()) / sampleRate, loud = 0.25 + 0.75 * Math.random() ** 2, side = o.wide * (Math.random() * 2 - 1);
      // A little ringing noise: one resonance, struck once.
      const r = Math.exp(-w / (2 * o.q)), c = 2 * r * Math.cos(w); let y1 = 0, y2 = 0;
      for (let i = 0; i < len && at + i < n; i++) {
        const y = (Math.random() * 2 - 1) * (1 - r) * 2 * (1 - i / len) + c * y1 - r * r * y2; y2 = y1; y1 = y;
        const v = y * loud * Math.exp((-4 * i) / len);
        L[at + i] += v * (1 - Math.max(0, side)); if (R !== L) R[at + i] += v * (1 + Math.min(0, side));
      }
    }
    const s = this.ctx.createBufferSource(), k = this.ctx.createGain();
    s.buffer = buffer; k.gain.value = o.gain;
    s.connect(k).connect(out);
    s.start(t);
  }

  /** The sound of a large open space, `seconds` long. */
  reverb(seconds: number, damp = 2.6): ConvolverNode {
    const { sampleRate } = this.ctx;
    const n = Math.floor(sampleRate * seconds), buffer = this.ctx.createBuffer(2, n, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        // Highs die first, as they do in real air.
        low += ((Math.random() * 2 - 1) - low) * (0.75 - 0.6 * k);
        d[i] = low * (1 - k) ** damp * Math.min(1, i / (sampleRate * 0.012));
      }
    }
    const c = this.ctx.createConvolver();
    c.buffer = buffer;
    return c;
  }
}

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
