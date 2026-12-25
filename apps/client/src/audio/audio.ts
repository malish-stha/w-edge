import { Music, type Mood } from "./music.ts";
import { POWERS, POWER_LEVEL } from "./powers.ts";
import { Synth, hz } from "./synth.ts";

export interface Volumes { master: number; music: number; effects: number; ambience: number }
type At = { x: number; y: number; z: number };

/** What the world around the listener is like right now, for the background layers. */
export interface Surroundings {
  /** Metres per second. */
  speed: number;
  /** Height above the sea. */
  altitude: number;
  /** Distance to the edge of the world. */
  toRim: number;
  /** 0 by day, 1 at night. */
  night: number;
  place: "world" | "dungeon" | "menu";
  diving: boolean;
}

/** Shortest time between two of the same sound, in seconds, so crowds don't turn to mush. */
const REST: Record<string, number> = { hit: 0.035, step: 0.09, kill: 0.05, shot: 0.04, shock: 0.06, swing: 0.05, bolt: 0.08, skim: 0.12, hover: 0.04, hurt: 0.08 };

/** One spoken sound: `s` is the synth, `o` where it goes, `t` when, `p` an optional strength or variant. */
type Voice = (s: Synth, o: AudioNode, t: number, p: number) => void;
const vary = (k: number) => 1 + (Math.random() - 0.5) * 2 * k;

/** A string plucked: the body of the note, and the nail on it. */
const pluck = (s: Synth, o: AudioNode, t: number, n: number, gain: number) => {
  s.tone(o, t, 0.5, { type: "triangle", f0: hz(n), gain, attack: 0.002 });
  s.tone(o, t, 0.16, { f0: hz(n + 12), gain: gain * 0.4, attack: 0.001 });
};
/** Seconds between the notes, then the notes: wave, dance (the jig has its own), laugh, sit, bow, taunt, cheer, point. */
const EMOTE_NOTES = [[0.11, 74, 78, 81], [0.1, 74], [0.1, 86, 83, 81, 86, 83, 81, 78], [0.2, 69, 66, 62], [0.24, 62, 69, 74, 69], [0.14, 62, 62, 65, 68], [0.12, 74, 78, 81, 86, 86], [0.12, 74, 81]];
const JIG = [[74, 78, 81, 78], [76, 79, 83, 79], [81, 86, 83, 81], [78, 76, 74, 0]];

/** Every sound effect. `p` is explained where it's used. */
export const SOUNDS = {
  ...POWERS,
  // --- Weapons ---
  /** p: 1–3, the step in the combo. */
  swing: (s, o, t, p) => {
    const big = p >= 3, k = vary(0.08);
    s.noise(o, t, big ? 0.34 : 0.22, { f0: 700 * k, f1: (big ? 3600 : 2800) * k, q: 1.6, gain: big ? 0.5 : 0.36, attack: 0.07 });
    s.noise(o, t + 0.05, 0.16, { type: "highpass", f0: 5200, gain: 0.09, attack: 0.05 });
  },
  thrust: (s, o, t) => { s.noise(o, t, 0.2, { f0: 1500 * vary(0.08), f1: 4200, q: 2.2, gain: 0.42, attack: 0.045 }); },
  bash: (s, o, t) => { s.noise(o, t, 0.24, { type: "lowpass", f0: 1400, f1: 260, gain: 0.5, attack: 0.03 }); s.metal(o, t + 0.05, 0.3, 310 * vary(0.05), 0.07); },
  shot: (s, o, t) => {
    s.tone(o, t, 0.13, { type: "triangle", f0: 330 * vary(0.05), f1: 130, gain: 0.35, attack: 0.001 });
    s.noise(o, t, 0.28, { f0: 3200, f1: 1100, q: 1.4, gain: 0.3, attack: 0.008 });
  },
  /** p: 0 normal, 1 heavy. */
  hit: (s, o, t, p) => {
    const k = vary(0.12);
    s.tone(o, t, 0.15 + p * 0.12, { f0: (p ? 150 : 190) * k, f1: 52, gain: 0.62 + p * 0.25, attack: 0.001 });
    s.noise(o, t, 0.09 + p * 0.06, { type: "lowpass", f0: 5200 * k, f1: 500, gain: 0.62, attack: 0.001 });
    s.noise(o, t + 0.004, 0.05, { f0: 2600 * k, q: 2.4, gain: 0.4, attack: 0.001 });
    if (p) { s.metal(o, t, 0.5, 720 * k, 0.07); s.noise(o, t + 0.03, 0.4, { type: "lowpass", f0: 700, f1: 90, gain: 0.3, attack: 0.004 }); }
  },
  blocked: (s, o, t) => { s.metal(o, t, 0.42, 540 * vary(0.1), 0.17); s.noise(o, t, 0.05, { type: "highpass", f0: 3400, gain: 0.34, attack: 0.001 }); },
  guardBreak: (s, o, t) => {
    s.metal(o, t, 1, 392, 0.22);
    for (let i = 0; i < 8; i++) s.bell(o, t + i * 0.028 + Math.random() * 0.02, 0.4, 1700 + Math.random() * 2400, 0.06, 1, 2.76);
    s.tone(o, t, 0.5, { f0: 130, f1: 38, gain: 0.75, attack: 0.001 });
    s.noise(o, t, 0.4, { type: "highpass", f0: 4200, f1: 1800, gain: 0.3, attack: 0.001 });
  },
  parry: (s, o, t) => {
    s.metal(o, t, 1.3, 880, 0.24); s.bell(o, t, 1.4, hz(86), 0.16, 1.2, 2);
    s.noise(o, t, 0.07, { type: "highpass", f0: 5000, gain: 0.45, attack: 0.001 }); s.tone(o, t, 0.24, { f0: 210, f1: 70, gain: 0.45, attack: 0.001 });
  },
  hurt: (s, o, t) => { s.tone(o, t, 0.24, { type: "triangle", f0: 170, f1: 58, gain: 0.62, attack: 0.001 }); s.noise(o, t, 0.16, { type: "lowpass", f0: 1700, f1: 280, gain: 0.55, attack: 0.001 }); },
  down: (s, o, t) => { for (const [i, n] of [62, 58, 53, 46].entries()) s.tone(o, t + i * 0.17, 0.9, { type: "triangle", f0: hz(n), gain: 0.2, attack: 0.02 }); s.tone(o, t, 1.2, { f0: 90, f1: 30, gain: 0.5 }); },
  kill: (s, o, t) => {
    s.noise(o, t, 0.4, { type: "lowpass", f0: 2600, f1: 180, gain: 0.5, attack: 0.002 }); s.tone(o, t, 0.34, { f0: 160, f1: 40, gain: 0.5, attack: 0.001 });
    for (let i = 0; i < 4; i++) s.bell(o, t + 0.12 + i * 0.055, 0.7, hz(81 + [0, 5, 7, 12][i]), 0.055, 0.7, 2);
  },

  // --- Mantles ---
  cast: (s, o, t) => { s.noise(o, t, 0.3, { f0: 600, f1: 2600, q: 2, gain: 0.22, attack: 0.08 }); s.tone(o, t, 0.3, { type: "triangle", f0: 220, f1: 660, gain: 0.12, attack: 0.05 }); },
  bolt: (s, o, t) => {
    for (let i = 0; i < 5; i++) s.noise(o, t + i * 0.034 * vary(0.4), 0.045, { type: "highpass", f0: 1700 + Math.random() * 2600, gain: 0.55, attack: 0.001 });
    s.tone(o, t, 0.26, { type: "sawtooth", f0: 1500, f1: 85, gain: 0.17, attack: 0.001 }); s.noise(o, t + 0.05, 0.7, { type: "lowpass", f0: 900, f1: 80, gain: 0.42, attack: 0.02 });
  },
  tide: (s, o, t) => {
    s.noise(o, t, 0.95, { type: "lowpass", f0: 300, f1: 2400, gain: 0.5, attack: 0.3, pink: true }); s.noise(o, t + 0.25, 0.8, { f0: 1600, f1: 420, q: 0.8, gain: 0.35, attack: 0.05 });
    for (let i = 0; i < 6; i++) { const f = 380 + Math.random() * 500; s.tone(o, t + 0.1 + Math.random() * 0.6, 0.09, { f0: f, f1: f * 1.9, gain: 0.07 }); }
  },
  /** Stone and earth. p: 0–1, how large. */
  slam: (s, o, t, p) => {
    s.tone(o, t, 0.7 + p * 0.6, { f0: 118 - p * 34, f1: 26, gain: 0.95, attack: 0.002 });
    s.noise(o, t, 0.5 + p * 0.5, { type: "lowpass", f0: 1500, f1: 70, gain: 0.85, attack: 0.002, pink: true });
    for (let i = 0; i < 6 + p * 6; i++) s.noise(o, t + 0.08 + Math.random() * 0.6, 0.06, { f0: 350 + Math.random() * 1100, q: 3, gain: 0.16 });
  },
  hurl: (s, o, t) => { s.noise(o, t, 0.4, { type: "lowpass", f0: 300, f1: 1500, gain: 0.5, attack: 0.16, pink: true }); s.tone(o, t, 0.3, { f0: 80, f1: 160, gain: 0.4, attack: 0.1 }); },
  updraft: (s, o, t) => { s.noise(o, t, 1.2, { f0: 260, f1: 2300, q: 1.1, gain: 0.6, attack: 0.3 }); s.noise(o, t + 0.1, 1, { type: "highpass", f0: 3500, gain: 0.08, attack: 0.4 }); },
  surge: (s, o, t) => { s.noise(o, t, 0.5, { f0: 2500, f1: 420, q: 0.9, gain: 0.55, attack: 0.02 }); s.tone(o, t, 0.4, { type: "triangle", f0: 520, f1: 130, gain: 0.24, attack: 0.01 }); },
  /** A great power swelling overhead for as long as it can be gathered. p: 1 storm, 2 tide, 3 titan. */
  gather: (s, o, t, p) => {
    const d = 1.5, low = p === 3 ? 41 : p === 2 ? 55 : 65;
    s.tone(o, t, d + 0.5, { type: "sawtooth", f0: low, f1: low * 2, gain: 0.13, attack: d * 0.8 });
    s.tone(o, t, d + 0.5, { type: "triangle", f0: low * 3, f1: low * 6.02, gain: 0.08, attack: d * 0.9 });
    s.noise(o, t, d + 0.4, { type: "lowpass", f0: 160, f1: p === 1 ? 4200 : 1500, gain: p === 3 ? 0.6 : 0.4, attack: d * 0.8, pink: true });
    if (p === 1) for (let i = 0; i < 16; i++) s.noise(o, t + 0.1 + (i / 16) ** 0.7 * d, 0.03, { type: "highpass", f0: 2200 + Math.random() * 3000, gain: 0.12 + i * 0.014, attack: 0.001 });
    if (p === 3) for (let i = 0; i < 7; i++) s.noise(o, t + 0.15 + Math.random() * d, 0.16, { type: "lowpass", f0: 700, f1: 90, gain: 0.4, attack: 0.002, pink: true });
  },
  /** It can't get any stronger: let go. */
  full: (s, o, t) => { s.metal(o, t, 1.1, 880, 0.12); for (const n of [69, 76, 81]) s.bell(o, t, 1.1, hz(n), 0.07, 1, 2); s.tone(o, t, 0.4, { f0: 140, f1: 46, gain: 0.5, attack: 0.002 }); },
  /** Power being gathered, breaking off at the moment it's let go. p: seconds until then. */
  charge: (s, o, t, p) => {
    const d = Math.max(0.12, p), big = d > 0.5;
    s.noise(o, t, d + 0.03, { f0: 260, f1: big ? 5200 : 2600, q: 1.5, gain: big ? 0.5 : 0.34, attack: d * 0.92 });
    s.tone(o, t, d + 0.03, { type: "sawtooth", f0: big ? 73 : 110, f1: big ? 294 : 330, gain: big ? 0.16 : 0.08, attack: d * 0.92 });
    if (!big) return;
    s.metal(o, t, 0.9, 1175, 0.1); // the glint as the name flashes up
    s.noise(o, t, 0.12, { type: "highpass", f0: 5000, gain: 0.3, attack: 0.001 });
    for (const n of [74, 81]) s.tone(o, t, d + 0.03, { type: "triangle", f0: hz(n - 12), f1: hz(n), gain: 0.07, attack: d * 0.9 });
  },
  /** The gathered power let go. */
  ultimate: (s, o, t) => {
    for (const n of [50, 57, 62, 69, 74]) s.tone(o, t, 2.2, { type: "sawtooth", f0: hz(n), gain: 0.05, attack: 0.03 });
    s.tone(o, t, 1.6, { f0: 92, f1: 24, gain: 1, attack: 0.002 }); s.noise(o, t, 1.5, { type: "lowpass", f0: 2600, f1: 60, gain: 0.75, attack: 0.002, pink: true }); s.metal(o, t, 1.8, 294, 0.1);
  },
  /** An impact frame: a crack, a breath of nothing, then the weight of it. p: 1–3, how big. Under a power, whose own voice carries the weight, only the crack (p below 0). */
  smash: (s, o, t, p) => {
    const k = vary(0.06), gap = 0.03 + p * 0.03;
    if (p < 0) { s.noise(o, t, 0.03, { type: "highpass", f0: 3400 * k, gain: 0.5, attack: 0.0006 }); s.metal(o, t, 0.3 - p * 0.15, 1240 * k, 0.07); return; }
    s.noise(o, t, 0.05, { type: "highpass", f0: 2400 * k, gain: 0.6, attack: 0.001 });
    s.tone(o, t, 0.06, { type: "square", f0: 900 * k, f1: 180, gain: 0.16, attack: 0.001 });
    s.metal(o, t, 0.4 + p * 0.25, 980 * k, 0.09);
    s.tone(o, t + gap, 0.35 + p * 0.22, { f0: 165 - p * 22, f1: 30, gain: 0.7 + p * 0.1, attack: 0.002 });
    s.noise(o, t + gap, 0.25 + p * 0.2, { type: "lowpass", f0: 3400, f1: 90, gain: 0.55 + p * 0.1, attack: 0.002, pink: true });
  },
  /** A finishing cut. */
  slice: (s, o, t) => {
    const k = vary(0.06);
    s.noise(o, t, 0.3, { f0: 6500 * k, f1: 900, q: 1.3, gain: 0.55, attack: 0.012 });
    s.noise(o, t, 0.13, { type: "highpass", f0: 5600, gain: 0.26, attack: 0.004 });
    s.metal(o, t + 0.01, 0.55, 1480 * k, 0.07);
  },
  /** Two stars meeting: a rising whine, a gulp of silence, and something very heavy that wasn't there before. */
  merge: (s, o, t) => {
    s.tone(o, t, 0.16, { type: "sawtooth", f0: 420, f1: 2400, gain: 0.12, attack: 0.12 }); s.metal(o, t + 0.17, 1.2, 415, 0.13);
    s.tone(o, t + 0.17, 1.5, { f0: 74, f1: 31, gain: 0.8, attack: 0.004 }); s.tone(o, t + 0.17, 1.3, { type: "sawtooth", f0: 55, f1: 52, gain: 0.12, attack: 0.02 });
    for (let i = 0; i < 9; i++) s.noise(o, t + 0.2 + Math.random() * 0.9, 0.04, { type: "highpass", f0: 2500 + Math.random() * 3500, gain: 0.16, attack: 0.001 });
  },
  /** One bell of a verdict. p: 0–4, each closer to the last word. */
  toll: (s, o, t, p) => { const n = [38, 45, 50, 53, 57][Math.min(4, p)]; s.bell(o, t, 2.4, hz(n + 12), 0.2, 2, 1.41); s.metal(o, t, 1.4, hz(n + 24), 0.1); s.tone(o, t, 0.7, { f0: hz(n), f1: hz(n) * 0.97, gain: 0.45, attack: 0.002 }); },
  /** Glass giving, a little at a time. p: 0–1, how near it is to going. */
  rift: (s, o, t, p) => {
    s.noise(o, t, 0.05, { type: "highpass", f0: 3800, gain: 0.5, attack: 0.001 }); s.tone(o, t, 0.12, { type: "square", f0: 1700 - p * 500, f1: 300, gain: 0.08, attack: 0.001 });
    for (let i = 0; i < 8 + p * 14; i++) { const at = t + 0.02 + (Math.random() ** 2) * (0.35 + p * 0.3); s.noise(o, at, 0.025, { f0: 3000 + Math.random() * 5000, q: 5, gain: 0.35, attack: 0.001 }); if (i % 3 === 0) s.tone(o, at, 0.18, { f0: 2400 + Math.random() * 3200, gain: 0.05, attack: 0.001 }); }
    s.tone(o, t, 0.6 + p * 0.4, { f0: 62, f1: 48, gain: 0.35 + p * 0.3, attack: 0.02 });
  },
  shatter: (s, o, t) => {
    s.noise(o, t, 0.5, { type: "highpass", f0: 2600, gain: 0.7, attack: 0.001 }); s.noise(o, t, 0.9, { f0: 5200, f1: 1800, q: 0.8, gain: 0.4, attack: 0.001 });
    for (let i = 0; i < 26; i++) { const at = t + 0.03 + (Math.random() ** 1.6) * 1.5; s.tone(o, at, 0.16 + Math.random() * 0.3, { f0: 1900 + Math.random() * 4600, gain: 0.055, attack: 0.001 }); }
    s.tone(o, t, 0.9, { f0: 120, f1: 28, gain: 0.9, attack: 0.002 }); s.noise(o, t, 0.8, { type: "lowpass", f0: 900, f1: 80, gain: 0.6, attack: 0.002, pink: true });
  },
  /** A sun being raised. p: seconds. */
  roar: (s, o, t, p) => { s.noise(o, t, p + 0.4, { type: "lowpass", f0: 130, f1: 1300, gain: 0.75, attack: p * 0.85, pink: true }); s.tone(o, t, p + 0.4, { type: "sawtooth", f0: 41, f1: 82, gain: 0.16, attack: p * 0.8 }); for (let i = 0; i < 14; i++) s.noise(o, t + 0.2 + Math.random() * p, 0.09, { f0: 500 + Math.random() * 1600, q: 2, gain: 0.2, attack: 0.002, pink: true }); },
  /** Fire let loose all at once. */
  inferno: (s, o, t) => { s.tone(o, t, 1.7, { f0: 105, f1: 22, gain: 1, attack: 0.002 }); s.noise(o, t, 2.6, { type: "lowpass", f0: 3200, f1: 130, gain: 0.95, attack: 0.004, pink: true }); s.noise(o, t + 0.05, 1.4, { f0: 900, f1: 260, q: 0.7, gain: 0.45, attack: 0.03 }); for (let i = 0; i < 16; i++) s.noise(o, t + 0.5 + Math.random() * 2, 0.05, { f0: 900 + Math.random() * 2600, q: 3, gain: 0.13, attack: 0.001 }); },
  /** A line drawn across the world: hardly more than a breath and a long ringing. */
  line: (s, o, t) => { s.noise(o, t, 0.16, { type: "highpass", f0: 5200, gain: 0.42, attack: 0.004 }); s.noise(o, t, 0.3, { f0: 7800, f1: 2600, q: 2, gain: 0.35, attack: 0.01 }); s.metal(o, t + 0.02, 1.5, 1865, 0.1); s.tone(o, t + 0.02, 1.3, { f0: hz(93), gain: 0.045, attack: 0.01 }); },
  /** A giant getting up. */
  wake: (s, o, t) => { s.tone(o, t, 1.6, { type: "sawtooth", f0: 48, f1: 88, gain: 0.3, attack: 0.35 }); s.tone(o, t + 0.45, 1.3, { type: "sawtooth", f0: 96, f1: 58, gain: 0.26, attack: 0.12, detune: 18 }); s.noise(o, t, 1.4, { type: "lowpass", f0: 240, f1: 900, gain: 0.8, attack: 0.3, pink: true }); for (let i = 0; i < 12; i++) s.noise(o, t + Math.random() * 0.8, 0.12, { type: "lowpass", f0: 900, f1: 120, gain: 0.4, attack: 0.002, pink: true }); },
  thunder: (s, o, t) => { s.noise(o, t, 0.14, { type: "highpass", f0: 1200, gain: 0.3, attack: 0.002 }); s.noise(o, t + 0.05, 3.4, { type: "lowpass", f0: 420, f1: 45, gain: 0.9, attack: 0.05, pink: true }); },
  blink: (s, o, t) => { s.tone(o, t, 0.2, { f0: 1500, f1: 240, gain: 0.2, attack: 0.002 }); s.noise(o, t, 0.24, { f0: 5200, f1: 700, q: 2, gain: 0.32, attack: 0.01 }); s.bell(o, t + 0.1, 0.6, hz(83), 0.09, 1, 2); },
  /** A shockwave along the ground. p: radius in metres. */
  shock: (s, o, t, p) => { const k = Math.min(1, p / 12); s.tone(o, t, 0.35 + k * 0.5, { f0: 130 - k * 45, f1: 32, gain: 0.45 + k * 0.4, attack: 0.002 }); s.noise(o, t, 0.4 + k * 0.4, { type: "lowpass", f0: 1100, f1: 100, gain: 0.35 + k * 0.3, attack: 0.004, pink: true }); },
  /** An attack is coming. p: radius; bigger is lower. */
  warn: (s, o, t, p) => { const f = p > 8 ? 98 : 196; for (const at of [0, 0.16]) { s.tone(o, t + at, 0.22, { type: "sawtooth", f0: f, f1: f * 1.12, gain: 0.13, attack: 0.02 }); s.tone(o, t + at, 0.22, { f0: f * 2.99, gain: 0.05, attack: 0.02 }); } },

  // --- Movement ---
  /** p: 0–1, how fast. */
  step: (s, o, t, p) => { const k = vary(0.18); s.noise(o, t, 0.07, { type: "lowpass", f0: 900 * k, f1: 220, gain: 0.2 + p * 0.2, attack: 0.002 }); s.noise(o, t + 0.018, 0.05, { f0: 2600 * k, q: 1, gain: 0.04 + p * 0.06 }); },
  jump: (s, o, t) => { s.noise(o, t, 0.16, { f0: 420, f1: 1300, q: 1.2, gain: 0.2, attack: 0.03 }); },
  takeoff: (s, o, t) => { s.noise(o, t, 0.6, { f0: 240, f1: 1700, q: 0.8, gain: 0.6, attack: 0.09 }); s.tone(o, t, 0.3, { f0: 95, f1: 48, gain: 0.45, attack: 0.004 }); },
  /** p: 0–1, how hard. */
  land: (s, o, t, p) => { s.tone(o, t, 0.16 + p * 0.3, { f0: 120 - p * 35, f1: 36, gain: 0.32 + p * 0.55, attack: 0.001 }); s.noise(o, t, 0.12 + p * 0.3, { type: "lowpass", f0: 900, f1: 130, gain: 0.32 + p * 0.4, attack: 0.002 }); },
  dodge: (s, o, t) => { s.noise(o, t, 0.24, { f0: 900, f1: 3000, q: 1.2, gain: 0.42, attack: 0.05 }); },
  skim: (s, o, t) => { s.noise(o, t, 0.3, { type: "highpass", f0: 1700, gain: 0.13, attack: 0.06 }); },

  // --- Milestones ---
  level: (s, o, t) => {
    for (const [i, n] of [62, 66, 69, 74, 78, 81].entries()) { s.bell(o, t + i * 0.085, 1.8, hz(n + 12), 0.1, 0.8, 2); s.tone(o, t + i * 0.085, 1.4, { type: "triangle", f0: hz(n), gain: 0.12, attack: 0.01 }); }
    for (const n of [50, 57, 62, 66]) s.tone(o, t + 0.5, 2.2, { type: "sawtooth", f0: hz(n), gain: 0.035, attack: 0.08 });
    s.noise(o, t + 0.45, 1.8, { type: "highpass", f0: 6000, gain: 0.07, attack: 0.02 });
  },
  awaken: (s, o, t) => {
    s.noise(o, t, 1.6, { f0: 200, f1: 3800, q: 0.9, gain: 0.35, attack: 1 });
    for (const [i, n] of [50, 57, 62, 64, 69, 74].entries()) s.tone(o, t + 0.2 + i * 0.12, 3 - i * 0.12, { type: "triangle", f0: hz(n), gain: 0.12, attack: 0.3 });
    for (let i = 0; i < 9; i++) s.bell(o, t + 0.8 + i * 0.09, 1.6, hz(74 + [0, 4, 7, 11, 12, 16, 19, 23, 24][i]), 0.06, 0.8, 2);
  },
  quest: (s, o, t) => { for (const [i, n] of [69, 74, 78, 81].entries()) { s.bell(o, t + i * 0.13, 1.5, hz(n + 12), 0.11, 0.7, 2); s.tone(o, t + i * 0.13, 0.9, { type: "triangle", f0: hz(n), gain: 0.1, attack: 0.01 }); } },
  victory: (s, o, t) => {
    const line: Array<[number, number]> = [[0, 62], [0.2, 66], [0.4, 69], [0.6, 74], [1.05, 73], [1.25, 74], [1.45, 78]];
    for (const [at, n] of line) for (const d of [-6, 6]) s.tone(o, t + at, at > 1.4 ? 2.6 : 0.6, { type: "sawtooth", f0: hz(n), gain: 0.055, detune: d, attack: 0.02 });
    for (const n of [38, 50, 57, 62, 66]) s.tone(o, t + 1.45, 3, { type: "sawtooth", f0: hz(n), gain: 0.04, attack: 0.05 });
    for (const at of [0, 0.6, 1.45]) s.tone(o, t + at, 0.8, { f0: 100, f1: 36, gain: 0.6, attack: 0.002 });
    s.noise(o, t + 1.45, 2.8, { type: "highpass", f0: 5000, gain: 0.12, attack: 0.004 });
  },
  discover: (s, o, t) => { for (const [i, n] of [62, 69, 74, 76].entries()) s.tone(o, t + i * 0.22, 2.6, { type: "triangle", f0: hz(n), gain: 0.085, attack: 0.18 }); s.bell(o, t + 0.7, 2.6, hz(86), 0.05, 0.6, 2); },
  revive: (s, o, t) => { for (const [i, n] of [57, 62, 66, 69].entries()) s.tone(o, t + i * 0.1, 1.4, { type: "triangle", f0: hz(n), gain: 0.13, attack: 0.05 }); s.bell(o, t + 0.4, 1.4, hz(81), 0.09, 0.7, 2); },
  ready: (s, o, t) => { s.bell(o, t, 1.6, hz(74), 0.13, 1, 2); s.bell(o, t + 0.1, 1.6, hz(81), 0.13, 1, 2); s.noise(o, t, 0.5, { type: "highpass", f0: 5000, gain: 0.06, attack: 0.2 }); },
  /** A heartbeat when you're nearly down. */
  pulse: (s, o, t) => { s.tone(o, t, 0.16, { f0: 70, f1: 42, gain: 0.6, attack: 0.008 }); s.tone(o, t + 0.2, 0.18, { f0: 62, f1: 38, gain: 0.45, attack: 0.008 }); },

  /** Something worth keeping. p: 0 plain to 3 drowned. */
  loot: (s, o, t, p) => {
    s.noise(o, t, 0.35, { f0: 900, f1: 4200, q: 1.4, gain: 0.16, attack: 0.1 });
    const line = [74, 78, 81, 86, 90].slice(0, 2 + Math.round(p));
    for (const [i, n] of line.entries()) { s.bell(o, t + 0.05 + i * 0.09, 1.2 + p * 0.3, hz(n), 0.11, 0.8, 2); s.tone(o, t + 0.05 + i * 0.09, 0.7, { type: "triangle", f0: hz(n - 12), gain: 0.08, attack: 0.008 }); }
    if (p >= 2) for (const n of [50, 57, 62]) s.tone(o, t + 0.3, 1.8, { type: "triangle", f0: hz(n), gain: 0.07, attack: 0.12 });
  },
  /** Hammer, anvil, and a hiss of steam. */
  forge: (s, o, t) => {
    for (const [i, at] of [0, 0.2, 0.46].entries()) { s.metal(o, t + at, 0.7 + i * 0.25, 620 + i * 34, 0.16); s.tone(o, t + at, 0.12, { f0: 240, f1: 80, gain: 0.4, attack: 0.001 }); s.noise(o, t + at, 0.04, { type: "highpass", f0: 3800, gain: 0.3, attack: 0.001 }); }
    s.noise(o, t + 0.62, 0.9, { type: "highpass", f0: 5200, f1: 2600, gain: 0.12, attack: 0.05 });
  },

  // --- Interface ---
  hover: (s, o, t) => { s.tone(o, t, 0.05, { f0: 1250, gain: 0.05, attack: 0.002 }); },
  click: (s, o, t) => { s.tone(o, t, 0.09, { type: "triangle", f0: 620, f1: 880, gain: 0.16, attack: 0.001 }); s.noise(o, t, 0.02, { type: "highpass", f0: 4000, gain: 0.12, attack: 0.001 }); },
  open: (s, o, t) => { s.noise(o, t, 0.18, { f0: 700, f1: 2400, q: 1.5, gain: 0.12, attack: 0.05 }); s.tone(o, t, 0.16, { type: "triangle", f0: 440, f1: 660, gain: 0.09, attack: 0.01 }); },
  close: (s, o, t) => { s.noise(o, t, 0.16, { f0: 2200, f1: 600, q: 1.5, gain: 0.11, attack: 0.02 }); s.tone(o, t, 0.14, { type: "triangle", f0: 620, f1: 400, gain: 0.08, attack: 0.005 }); },
  notice: (s, o, t) => { s.bell(o, t, 0.7, hz(81), 0.08, 0.8, 2); s.bell(o, t + 0.09, 0.8, hz(86), 0.06, 0.8, 2); },
  ping: (s, o, t) => { s.bell(o, t, 0.6, hz(86), 0.13, 1, 2); s.bell(o, t + 0.12, 0.8, hz(93), 0.1, 1, 2); },
  /** A few plucked notes for each emote, by its place on the wheel. */
  emote: (s, o, t, p) => {
    const [gap, ...notes] = EMOTE_NOTES[p] ?? EMOTE_NOTES[0];
    for (const [i, n] of notes.entries()) pluck(s, o, t + 0.12 + i * gap, n, 0.2);
  },
  /** One bar of a jig (p: 0 to 3), at 150 beats to the minute. */
  jig: (s, o, t, p) => {
    for (const [i, n] of JIG[p % 4].entries()) if (n) pluck(s, o, t + i * 0.2, n, i ? 0.15 : 0.2);
    for (const [i, n] of [38, p === 2 ? 43 : 45].entries()) { s.tone(o, t + i * 0.4, 0.3, { type: "triangle", f0: hz(n + 12), gain: 0.22, attack: 0.004 }); s.noise(o, t + i * 0.4 + 0.2, 0.05, { type: "highpass", f0: 5200, gain: 0.05, attack: 0.002 }); }
    // The two claps in the steps.
    if (p === 2) for (const at of [0.4]) s.noise(o, t + at, 0.09, { f0: 1500, q: 0.9, gain: 0.5, attack: 0.001 });
    if (p === 3) s.noise(o, t, 0.09, { f0: 1500, q: 0.9, gain: 0.5, attack: 0.001 });
  },
  /** A blow you landed. p: 0 normal, 1 weak point. */
  tick: (s, o, t, p) => { s.tone(o, t, 0.05, { type: "square", f0: p ? 2100 : 1500, gain: p ? 0.06 : 0.035, attack: 0.001 }); },
} satisfies Record<string, Voice>;
export type SoundName = keyof typeof SOUNDS;
/** Heard the same wherever you stand, and without the outdoors' echo. */
const FLAT = new Set<SoundName>(["forge", "hover", "click", "open", "close", "notice", "tick", "pulse"]);

/** Balance, set by measuring each sound: soft whooshes up, big impacts down. */
export const LEVEL: Partial<Record<SoundName, number>> = {
  ...POWER_LEVEL,
  swing: 2, thrust: 2, bash: 1.4, warn: 2.4, dodge: 1.8, cast: 2, updraft: 1.8, skim: 1.3, jump: 2, blink: 1.4, tick: 1.4,
  merge: 0.9, inferno: 0.75, shatter: 0.8, roar: 1.2, line: 1.3,
  hit: 0.7, slam: 0.75, ultimate: 0.75, land: 0.65, guardBreak: 0.8, parry: 0.85, hurt: 0.8,
};

interface Layer { gain: GainNode; filter: BiquadFilterNode }

/**
 * The game's ears and voice: effects placed around the listener, layers of
 * wind, surf and falls that follow where you are, and the score. The browser
 * only allows sound after a click or key press, so it starts on the first one.
 */
export class Audio {
  private ctx: AudioContext | null = null;
  private synth!: Synth;
  private music!: Music;
  private master!: GainNode;
  private buses!: Record<"music" | "effects" | "ambience", GainNode>;
  private echo!: GainNode;
  /** Music and the world's own noise, which drop away for an impact. */
  private bed!: GainNode;
  private layers!: Record<"surf" | "wind" | "rush" | "falls" | "deep", Layer>;
  private lastPlayed = new Map<string, number>();
  private ear = { x: 0, y: 0, z: 0, yaw: 0 };
  private mood: Mood = "silence";
  private nextCall = 0;
  private active = true;

  constructor(private volumes: Volumes) {
    const wake = () => { this.start(); if (this.ctx?.state === "suspended" && this.active) void this.ctx.resume(); };
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, wake, { capture: true });
    // Quiet while the tab is in the background.
    document.addEventListener("visibilitychange", () => {
      this.active = !document.hidden;
      if (this.active) void this.ctx?.resume(); else void this.ctx?.suspend();
    });
  }

  get currentMood() { return this.mood; }
  /** How often each sound has played (for tests). */
  readonly heard: Record<string, number> = {};
  get running() { return this.ctx?.state === "running"; }

  private start() {
    if (this.ctx) return;
    let ctx: AudioContext;
    try { ctx = new AudioContext({ latencyHint: "interactive" }); } catch { return; }
    this.ctx = ctx;
    this.synth = new Synth(ctx);
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12; limit.knee.value = 10; limit.ratio.value = 6; limit.attack.value = 0.003; limit.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.connect(limit).connect(ctx.destination);
    this.bed = ctx.createGain();
    this.bed.connect(this.master);
    const bus = (into: GainNode) => { const g = ctx.createGain(); g.connect(into); return g; };
    this.buses = { music: bus(this.bed), effects: bus(this.master), ambience: bus(this.bed) };
    const hall = this.synth.reverb(2.8), open = this.synth.reverb(1.5, 3.2);
    hall.connect(this.buses.music);
    this.echo = ctx.createGain();
    this.echo.gain.value = 0.22;
    this.echo.connect(open).connect(this.buses.effects);
    this.music = new Music(this.synth, this.buses.music, hall);
    const layer = (type: BiquadFilterType, f: number, q = 0.7): Layer => {
      const gain = ctx.createGain(), filter = ctx.createBiquadFilter();
      gain.gain.value = 0; filter.type = type; filter.frequency.value = f; filter.Q.value = q;
      this.synth.loop().connect(filter).connect(gain).connect(this.buses.ambience);
      return { gain, filter };
    };
    this.layers = { surf: layer("lowpass", 620), wind: layer("bandpass", 420, 0.9), rush: layer("highpass", 1500, 0.5), falls: layer("lowpass", 340), deep: layer("lowpass", 120, 2) };
    this.setVolumes(this.volumes);
    this.music.setMood(this.mood);
    window.setInterval(() => { if (ctx.state === "running") this.music.tick(); }, 150);
  }

  setVolumes(v: Volumes) {
    this.volumes = v;
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (g: GainNode, k: number) => g.gain.setTargetAtTime(k * k, t, 0.05);
    set(this.master, v.master); set(this.buses.music, v.music); set(this.buses.effects, v.effects); set(this.buses.ambience, v.ambience);
  }

  setMood(mood: Mood) {
    this.mood = mood;
    if (this.ctx) this.music.setMood(mood);
  }

  /** Everything but the blow goes quiet, then swells back. */
  hush(seconds: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = this.bed.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.12, t, 0.012);
    g.setTargetAtTime(1, t + seconds, 0.22);
  }

  listen(x: number, y: number, z: number, yaw: number) { this.ear = { x, y, z, yaw }; }

  /** Play a sound, placed in the world when `at` is given. */
  play(name: SoundName, at: At | null = null, p = 0, volume = 1) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -9) < (REST[name] ?? 0.03)) return;
    let gain = volume * (LEVEL[name] ?? 1), pan = 0, far = 0;
    if (at) {
      const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z, d = Math.hypot(dx, dy, dz);
      if (d > 130) return;
      far = d / 130;
      gain *= (1 / (1 + (d / 13) ** 1.6)) * (1 - far);
      if (d > 1) pan = ((dx * Math.cos(this.ear.yaw) - dz * Math.sin(this.ear.yaw)) / d) * 0.75 * Math.min(1, d / 6);
    }
    if (gain < 0.012) return;
    this.lastPlayed.set(name, now);
    this.heard[name] = (this.heard[name] ?? 0) + 1;
    const g = ctx.createGain(), side = ctx.createStereoPanner(), dull = ctx.createBiquadFilter();
    g.gain.value = gain; side.pan.value = pan;
    dull.type = "lowpass"; dull.frequency.value = 18000 * (1 - far) ** 2 + 700; // distance takes the edge off
    g.connect(dull).connect(side).connect(this.buses.effects);
    if (!FLAT.has(name)) side.connect(this.echo);
    (SOUNDS[name] as Voice)(this.synth, g, now + 0.002, p);
    window.setTimeout(() => side.disconnect(), 6000);
  }

  /** Blend the background layers for where the listener is. Call every frame. */
  surroundings(s: Surroundings) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime, set = (l: Layer, gain: number, f: number) => { l.gain.gain.setTargetAtTime(gain, t, 0.25); l.filter.frequency.setTargetAtTime(f, t, 0.25); };
    const world = s.place !== "dungeon", low = Math.max(0, 1 - Math.max(0, s.altitude) / 90), k = Math.min(1, s.speed / 45);
    // Waves come and go in sets.
    const swell = 0.62 + 0.24 * Math.sin(t * 0.62) + 0.14 * Math.sin(t * 0.37 + 1);
    const beyond = s.toRim < 0;
    set(this.layers.surf, world && !beyond ? 0.3 * swell * (0.25 + 0.75 * low) : world ? 0.03 : 0.1, 420 + 420 * swell);
    const height = Math.min(1, Math.max(0, s.altitude) / 120);
    set(this.layers.wind, (0.05 + 0.08 * height + 0.6 * k ** 1.4) * (0.85 + 0.15 * Math.sin(t * 1.7)), 260 + 950 * k + 90 * Math.sin(t * 0.8));
    set(this.layers.rush, 0.16 * Math.max(0, k - 0.3) + (s.diving ? 0.1 : 0), 1500 + 1700 * k);
    set(this.layers.falls, world ? 1.1 * Math.max(0, 1 - Math.abs(s.toRim) / 420) ** 1.6 : 0, 300 + 200 * Math.max(0, 1 - Math.abs(s.toRim) / 200));
    set(this.layers.deep, world ? 0 : 1.5, 105 + 25 * Math.sin(t * 0.3));
    if (t > this.nextCall) this.creatures(s, low, t);
  }

  /** Gulls and songbirds by day, crickets by night, drips and groans below. */
  private creatures(s: Surroundings, low: number, t: number) {
    const out = this.ctx!.createStereoPanner(), g = this.ctx!.createGain();
    out.pan.value = Math.random() * 1.6 - 0.8;
    g.connect(out).connect(this.buses.ambience);
    out.connect(this.echo);
    window.setTimeout(() => out.disconnect(), 5000);
    const S = this.synth;
    if (s.place === "dungeon") {
      g.gain.value = 0.5;
      if (Math.random() < 0.7) { const f = 900 + Math.random() * 900; S.tone(g, t, 0.12, { f0: f, f1: f * 1.6, gain: 0.12 }); }
      else S.tone(g, t, 2.6, { type: "sawtooth", f0: 52, f1: 41, gain: 0.05, attack: 0.9 });
      this.nextCall = t + 1 + Math.random() * 3;
      return;
    }
    g.gain.value = 0.6 * low;
    if (low < 0.1) { this.nextCall = t + 2; return; }
    if (s.night > 0.5) {
      const f = 4100 + Math.random() * 500;
      for (let i = 0; i < 3 + Math.random() * 4; i++) S.tone(g, t + i * 0.062, 0.045, { f0: f, gain: 0.05, attack: 0.012 });
      this.nextCall = t + 0.35 + Math.random() * 1.1;
    } else if (Math.random() < 0.35) {
      for (let i = 0; i < 2 + Math.random() * 3; i++) { const f = 1050 * vary(0.08); S.tone(g, t + i * 0.36, 0.3, { type: "triangle", f0: f * 1.45, f1: f * 0.8, gain: 0.075, attack: 0.05 }); }
      this.nextCall = t + 4 + Math.random() * 7;
    } else {
      const base = 2500 + Math.random() * 1500;
      for (let i = 0; i < 3 + Math.random() * 5; i++) S.tone(g, t + i * 0.12 * vary(0.2), 0.09, { f0: base * vary(0.18), f1: base * vary(0.3), gain: 0.045, attack: 0.015 });
      this.nextCall = t + 2 + Math.random() * 5;
    }
  }
}
