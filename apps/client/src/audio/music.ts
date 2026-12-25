import { hz, type Synth } from "./synth.ts";

export type Mood = "title" | "explore" | "night" | "combat" | "boss" | "silence";
/** [midi note (0 = rest), beats] */
type Line = Array<[number, number]>;
type Instrument = "flute" | "horn" | "bell" | "strings";

interface Piece {
  bpm: number;
  /** One chord a bar, low to high. */
  chords: number[][];
  melody: Line;
  /** Which layers play in each pass through the chords; the list repeats. */
  passes: Array<{ pad?: number; harp?: number; bass?: number; lead?: Instrument; echo?: Instrument; drums?: "march" | "battle" | "boss"; pulse?: number }>;
}

/** The main theme, "The Bright Horizon": rises a step further each phrase, then rests on the fifth. */
const THEME: Line = [
  [69, 1], [74, 1], [76, 0.5], [78, 1.5], [76, 1.5], [73, 0.5], [69, 2],
  [71, 1], [74, 1], [78, 1], [81, 1], [79, 1.5], [78, 0.5], [74, 2],
  [78, 1], [81, 1], [83, 0.5], [81, 1.5], [79, 1], [78, 0.5], [76, 0.5], [74, 2],
  [76, 1.5], [78, 0.5], [79, 1], [76, 1], [81, 3], [0, 1],
];
const THEME_CHORDS = [[50, 57, 62, 66], [49, 57, 61, 64], [47, 54, 62, 66], [43, 55, 59, 62], [42, 57, 62, 66], [43, 55, 59, 64], [45, 57, 62, 64], [45, 57, 61, 64]];

const PIECES: Record<Exclude<Mood, "silence">, Piece> = {
  title: {
    bpm: 76, chords: THEME_CHORDS, melody: THEME,
    passes: [
      { pad: 1, harp: 1 },
      { pad: 1, harp: 1, lead: "flute", bass: 0.7 },
      { pad: 1, harp: 0.8, lead: "horn", echo: "strings", bass: 1, drums: "march" },
      { pad: 0.8, harp: 0.7 },
    ],
  },
  // Wandering music leaves room: the theme passes through, then the wind has the stage for a while.
  explore: {
    bpm: 84, chords: THEME_CHORDS, melody: THEME,
    passes: [
      { pad: 0.7, harp: 0.8 },
      { pad: 0.7, harp: 0.8, lead: "flute" },
      { pad: 0.55 },
      { pad: 0.7, harp: 0.7, lead: "bell", bass: 0.6 },
      { pad: 0.8, harp: 0.9, lead: "flute", echo: "strings", bass: 0.7 },
      {},
    ],
  },
  night: {
    bpm: 60,
    chords: [[47, 54, 59, 62], [43, 55, 59, 62], [50, 57, 62, 66], [45, 57, 61, 64], [40, 55, 59, 64], [43, 55, 59, 62], [42, 54, 57, 61], [42, 54, 58, 61]],
    melody: [
      [78, 1.5], [76, 0.5], [74, 2], [71, 3], [0, 1], [69, 1], [74, 1], [78, 2], [76, 3], [0, 1],
      [79, 1.5], [78, 0.5], [76, 2], [74, 2], [71, 2], [73, 3], [0, 1], [70, 2], [73, 2],
    ],
    passes: [{ pad: 0.8 }, { pad: 0.8, lead: "bell" }, { pad: 0.6, harp: 0.35 }, { pad: 0.8, harp: 0.3, lead: "bell", echo: "strings" }, {}],
  },
  combat: {
    bpm: 128,
    chords: [[47, 54, 59, 62], [47, 54, 59, 62], [43, 55, 59, 62], [45, 57, 61, 64], [47, 54, 59, 62], [50, 57, 62, 66], [40, 55, 59, 64], [42, 54, 58, 61]],
    melody: [
      [71, 1.5], [74, 0.5], [78, 2], [76, 1], [74, 1], [73, 1], [71, 1], [74, 1.5], [76, 0.5], [79, 2], [76, 1.5], [73, 0.5], [69, 2],
      [71, 1.5], [74, 0.5], [78, 2], [81, 1.5], [78, 0.5], [74, 2], [79, 1], [78, 1], [76, 1], [74, 1], [73, 2], [70, 2],
    ],
    passes: [
      { pad: 0.4, pulse: 1, bass: 1, drums: "battle" },
      { pad: 0.5, pulse: 1, bass: 1, drums: "battle", lead: "horn" },
      { pad: 0.5, pulse: 0.8, bass: 1, drums: "battle", lead: "strings", harp: 0.5 },
    ],
  },
  boss: {
    bpm: 138,
    chords: [[38, 50, 57, 62, 65], [38, 50, 57, 62, 65], [34, 50, 58, 62, 65], [34, 50, 58, 62, 65], [43, 55, 58, 62], [43, 55, 58, 62], [45, 57, 61, 64], [45, 57, 61, 67]],
    melody: [
      [62, 3], [65, 1], [69, 2], [68, 1], [69, 1], [70, 3], [69, 1], [65, 2], [62, 2],
      [67, 2], [70, 1], [74, 1], [73, 2], [70, 2], [69, 3], [67, 1], [64, 2], [61, 2],
    ],
    passes: [
      { pad: 0.7, pulse: 1, bass: 1, drums: "boss" },
      { pad: 0.7, pulse: 1, bass: 1, drums: "boss", lead: "horn" },
      { pad: 0.9, bass: 1, drums: "march", lead: "strings", harp: 0.6 },
      { pad: 0.7, pulse: 1, bass: 1, drums: "boss", lead: "horn", echo: "strings" },
    ],
  },
};

interface Playing { mood: Exclude<Mood, "silence">; out: GainNode; send: GainNode; bar: number; next: number; endsAt: number }

/**
 * Plays the score live, a bar at a time. Changing the mood crossfades to the
 * new piece; combat comes in fast, and calm returns slowly.
 */
export class Music {
  mood: Mood = "silence";
  private playing: Playing[] = [];

  constructor(private synth: Synth, private dry: AudioNode, private wet: AudioNode) {}

  setMood(mood: Mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    const { ctx } = this.synth, now = ctx.currentTime;
    const urgent = mood === "combat" || mood === "boss";
    for (const p of this.playing) {
      if (p.endsAt !== Infinity) continue;
      const fade = urgent ? 0.9 : 3.5;
      for (const g of [p.out.gain, p.send.gain]) { g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + fade); }
      p.endsAt = now + fade;
    }
    if (mood === "silence") return;
    const out = ctx.createGain(), send = ctx.createGain();
    const rise = urgent ? 0.5 : 2.5;
    out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(1, now + rise);
    send.gain.setValueAtTime(0, now); send.gain.linearRampToValueAtTime(1, now + rise);
    out.connect(this.dry);
    send.connect(this.wet);
    this.playing.push({ mood, out, send, bar: 0, next: now + 0.1, endsAt: Infinity });
  }

  /** Call often: writes every bar that starts within the next `ahead` seconds. */
  tick(ahead = 0.6) {
    const now = this.synth.ctx.currentTime;
    this.playing = this.playing.filter((p) => {
      if (now < p.endsAt + 2.5) return true;
      p.out.disconnect(); p.send.disconnect();
      return false;
    });
    for (const p of this.playing) {
      const piece = PIECES[p.mood], bar = 240 / piece.bpm;
      // After the tab slept, pick up from now rather than racing through the bars it missed.
      if (p.next < now - 0.2) p.next = now + 0.05;
      while (p.next < Math.min(now + ahead, p.endsAt)) { this.bar(p, piece, p.next); p.bar++; p.next += bar; }
    }
  }

  private bar(p: Playing, piece: Piece, t: number) {
    const n = piece.chords.length, inPass = p.bar % n;
    const pass = piece.passes[Math.floor(p.bar / n) % piece.passes.length];
    const chord = piece.chords[inPass], beat = 60 / piece.bpm, bar = beat * 4;
    if (pass.pad) this.pad(p, chord, t, bar, 0.05 * pass.pad);
    if (pass.harp) {
      const up = [0, 1, 2, 3, 2, 1, 2, 3].map((i) => chord[Math.min(i, chord.length - 1)] + (i === 3 ? 12 : 0) + 12);
      for (let i = 0; i < 8; i++) this.pluck(p, up[(i + (inPass % 2) * 2) % 8], t + i * beat * 0.5 + Math.random() * 0.012, 0.075 * pass.harp * (i % 4 === 0 ? 1.25 : 0.8 + Math.random() * 0.25));
    }
    if (pass.bass) {
      const root = chord[0] < 40 ? chord[0] : chord[0] - 12;
      if (pass.pulse) for (let i = 0; i < 8; i++) this.low(p, root + (i === 6 ? 7 : 0), t + i * beat * 0.5, beat * 0.42, 0.17 * pass.bass * (i % 4 === 0 ? 1.2 : 0.85));
      else { this.low(p, root, t, beat * 2.6, 0.15 * pass.bass); this.low(p, root + 7, t + beat * 3, beat, 0.1 * pass.bass); }
    }
    if (pass.pulse) {
      // A string ostinato: the accents sit three-three-two against the beat.
      for (let i = 0; i < 16; i++) {
        const strong = i % 8 === 0 || i % 8 === 3 || i % 8 === 6;
        this.stab(p, chord[1 + (i % 8 < 3 ? 0 : i % 8 < 6 ? 1 : 2) % (chord.length - 1)], t + i * beat * 0.25, beat * 0.2, (strong ? 0.075 : 0.034) * pass.pulse);
      }
    }
    if (pass.lead || pass.echo) {
      let at = 0;
      for (const [note, len] of piece.melody) {
        if (Math.floor(at / 4) === inPass && note) {
          const when = t + (at % 4) * beat;
          if (pass.lead) this.lead(p, pass.lead, note, when, len * beat);
          if (pass.echo) this.lead(p, pass.echo, note - 12, when, len * beat, 0.6);
        }
        at += len;
      }
    }
    if (pass.drums) this.drums(p, pass.drums, t, beat, inPass);
  }

  private both(p: Playing, node: AudioNode, wet: number) {
    node.connect(p.out);
    const s = this.synth.ctx.createGain();
    s.gain.value = wet;
    node.connect(s).connect(p.send);
  }

  /** Slow, wide string chords. */
  private pad(p: Playing, chord: number[], t: number, dur: number, gain: number) {
    const { ctx } = this.synth;
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = "lowpass"; f.Q.value = 0.4;
    f.frequency.setValueAtTime(520, t); f.frequency.linearRampToValueAtTime(1250, t + dur * 0.5); f.frequency.linearRampToValueAtTime(600, t + dur + 0.8);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.9, dur * 0.4)); g.gain.setValueAtTime(gain, t + dur * 0.85); g.gain.linearRampToValueAtTime(0, t + dur + 0.9);
    f.connect(g);
    this.both(p, g, 0.7);
    for (const note of chord) for (const detune of [-7, 6]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth"; o.frequency.value = hz(note); o.detune.value = detune + Math.random() * 3;
      o.connect(f); o.start(t); o.stop(t + dur + 1);
    }
  }

  private pluck(p: Playing, note: number, t: number, gain: number) {
    const { ctx } = this.synth, g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.7);
    f.connect(g);
    g.gain.setValueAtTime(1, t);
    this.both(p, g, 0.55);
    this.synth.tone(f, t, 1.5, { type: "triangle", f0: hz(note), gain, attack: 0.003 });
    this.synth.tone(f, t, 0.5, { f0: hz(note + 12), gain: gain * 0.35, attack: 0.002 });
  }

  private low(p: Playing, note: number, t: number, dur: number, gain: number) {
    const { ctx } = this.synth, f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 340;
    this.both(p, f, 0.08);
    this.synth.tone(f, t, dur, { type: "sawtooth", f0: hz(note), gain: gain * 0.7, attack: 0.012 });
    this.synth.tone(f, t, dur, { f0: hz(note), gain, attack: 0.012 });
  }

  private stab(p: Playing, note: number, t: number, dur: number, gain: number) {
    const { ctx } = this.synth, f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(2300, t); f.frequency.exponentialRampToValueAtTime(600, t + dur);
    this.both(p, f, 0.22);
    for (const d of [-8, 8]) this.synth.tone(f, t, dur, { type: "sawtooth", f0: hz(note), gain, detune: d, attack: 0.008 });
  }

  private lead(p: Playing, kind: Instrument, note: number, t: number, dur: number, level = 1) {
    const { ctx } = this.synth, f0 = hz(note);
    if (kind === "bell") {
      const g = ctx.createGain();
      this.both(p, g, 0.9);
      this.synth.bell(g, t, Math.max(1.6, dur * 1.4), f0, 0.085 * level, 0.9, 3);
      return;
    }
    const g = ctx.createGain(), vib = ctx.createOscillator(), depth = ctx.createGain();
    const attack = kind === "flute" ? 0.07 : kind === "horn" ? 0.06 : 0.16;
    const peak = (kind === "flute" ? 0.12 : kind === "horn" ? 0.085 : 0.05) * level;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.linearRampToValueAtTime(peak * 0.78, t + Math.max(attack, dur * 0.7));
    g.gain.linearRampToValueAtTime(0, t + dur + 0.12);
    this.both(p, g, 0.6);
    // Vibrato settles in after the note has spoken.
    vib.frequency.value = 5.1 + Math.random() * 0.5;
    depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(f0 * 0.0055, t + Math.min(0.6, dur));
    vib.connect(depth);
    const end = t + dur + 0.15;
    vib.start(t); vib.stop(end);
    const add = (type: OscillatorType, mult: number, gain: number, into: AudioNode, detune = 0) => {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = type; o.frequency.value = f0 * mult; o.detune.value = detune; og.gain.value = gain;
      depth.connect(o.frequency);
      o.connect(og).connect(into); o.start(t); o.stop(end);
    };
    if (kind === "flute") {
      add("sine", 1, 0.8, g); add("triangle", 1, 0.25, g); add("sine", 2, 0.12, g);
      this.synth.noise(g, t, Math.min(dur, 0.35), { f0: f0 * 2, q: 1.5, gain: 0.16, attack: 0.03 });
    } else {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.Q.value = 0.7;
      const top = kind === "horn" ? 1500 : 2200;
      f.frequency.setValueAtTime(350, t); f.frequency.linearRampToValueAtTime(top, t + attack * 1.8); f.frequency.linearRampToValueAtTime(top * 0.6, t + dur);
      f.connect(g);
      add("sawtooth", 1, 0.5, f, -5); add("sawtooth", 1, 0.5, f, 5);
      if (kind === "horn") add("triangle", 0.5, 0.5, f);
    }
  }

  private drums(p: Playing, kind: "march" | "battle" | "boss", t: number, beat: number, bar: number) {
    const out = this.synth.ctx.createGain();
    this.both(p, out, 0.28);
    const taiko = (at: number, gain: number, f = 96) => {
      this.synth.tone(out, at, 0.5, { f0: f, f1: f * 0.45, gain, attack: 0.002 });
      this.synth.noise(out, at, 0.09, { type: "lowpass", f0: 900, f1: 200, gain: gain * 0.7, attack: 0.001 });
    };
    const tick = (at: number, gain: number) => this.synth.noise(out, at, 0.045, { type: "highpass", f0: 6500, gain, attack: 0.001 });
    const rim = (at: number, gain: number) => this.synth.noise(out, at, 0.12, { f0: 1700, f1: 900, q: 1.2, gain, attack: 0.001 });
    if (kind === "march") {
      taiko(t, 0.3); taiko(t + beat * 2, 0.2); if (bar % 2) taiko(t + beat * 3.5, 0.15, 120);
      return;
    }
    const strong = kind === "boss" ? 0.46 : 0.36;
    for (const [at, k, f] of kind === "boss"
      ? [[0, 1, 82], [0.75, 0.6, 96], [1.5, 0.85, 82], [2, 0.7, 110], [2.75, 0.6, 96], [3, 0.95, 82], [3.5, 0.6, 128]]
      : [[0, 1, 90], [1.5, 0.7, 100], [2, 0.85, 90], [3, 0.6, 118], [3.5, 0.7, 100]]) taiko(t + at * beat, strong * k, f);
    for (let i = 0; i < 16; i++) tick(t + i * beat * 0.25, i % 4 === 2 ? 0.05 : 0.02);
    rim(t + beat, 0.16); rim(t + beat * 3, 0.18);
    if (bar % 4 === 3) for (let i = 0; i < 4; i++) taiko(t + beat * (3 + i * 0.25), strong * (0.45 + i * 0.15), 130 - i * 10);
    if (bar === 0) this.synth.noise(out, t, 2.4, { type: "highpass", f0: 5200, f1: 2600, gain: 0.1, attack: 0.003 });
  }
}
