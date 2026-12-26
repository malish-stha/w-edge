import type { SkillFxKind } from "@worlds-edge/shared";
import { hz, type Synth } from "./synth.ts";

/** See audio.ts: `s` is the synth, `o` where it goes, `t` when, `p` an optional strength or variant. */
type Voice = (s: Synth, o: AudioNode, t: number, p: number) => void;
const vary = (k: number) => 1 + (Math.random() - 0.5) * 2 * k, rnd = (a: number, b: number) => a + Math.random() * (b - a);

// --- What the powers are made of ---------------------------------------------------------------------
//
// Every blow has the same bones: a snap you hear at once, a hole of near silence
// while the world stands still, then weight, then a tail that says what it was.

/** Seconds from contact until the weight arrives, about as long as an impact frame holds. */
const HOLD = 0.085;

/** The snap at the front of a blow. `f` sets how bright. */
function snap(s: Synth, o: AudioNode, t: number, f: number, gain: number) {
  s.noise(o, t, 0.035, { type: "highpass", f0: f * vary(0.06), gain, attack: 0.0006 });
  s.tone(o, t, 0.05, { type: "square", f0: f * 0.45, f1: f * 0.06, gain: gain * 0.28, attack: 0.0006 });
}
/** Weight. `size` 0–1: a fist to a mountain. Driven a little, so small speakers have something to play. */
function boom(s: Synth, o: AudioNode, t: number, size: number, gain = 1) {
  const hot = s.drive(o, 2.2 + size * 1.6), long = 0.45 + size * 1.1;
  s.drop(hot, t, long, 210 - size * 70, 46 - size * 15, 0.62 * gain);
  s.noise(hot, t, 0.12 + size * 0.12, { type: "lowpass", f0: 2600, f1: 160, gain: 0.5 * gain, attack: 0.001, pink: true });
  s.noise(o, t + 0.02, long * 1.3, { type: "lowpass", f0: 620 + size * 300, f1: 55, gain: 0.55 * gain, attack: 0.015, pink: true });
}
/** Air drawn in, stopping dead at `t`. */
function gasp(s: Synth, o: AudioNode, t: number, dur: number, f: number, gain: number) { s.noise(o, t - dur, dur + 0.012, { f0: f * 0.25, f1: f, q: 1.4, gain, attack: dur * 0.94 }); }
/** Something passing, from one ear to the other. */
function pass(s: Synth, o: AudioNode, t: number, dur: number, f: number, gain: number, from = -0.7, to = 0.7) {
  const side = s.sweep(o, t, dur, from, to);
  s.noise(side, t, dur * 0.55, { f0: f * 0.45, f1: f, q: 1.7, gain, attack: dur * 0.42 }); s.noise(side, t + dur * 0.45, dur * 0.6, { f0: f, f1: f * 0.35, q: 1.4, gain: gain * 0.9, attack: 0.02 });
}
/** Steel: the edge, then the ring of it. */
function steel(s: Synth, o: AudioNode, t: number, f: number, gain: number, dur = 0.9) {
  s.noise(o, t, 0.2, { f0: 7600, f1: 2200, q: 1.5, gain: gain * 2.4, attack: 0.006 }); s.noise(o, t, 0.06, { type: "highpass", f0: 8200, gain: gain * 1.6, attack: 0.001 });
  s.metal(o, t + 0.006, dur, f * vary(0.03), gain); s.tone(o, t + 0.01, dur * 1.1, { f0: f * 2.02, f1: f * 1.99, gain: gain * 0.3, attack: 0.002 }); s.tone(o, t + 0.01, dur * 1.1, { f0: f * 2.045, gain: gain * 0.26, attack: 0.002 });
}
/** Water on the move: the body of it, the foam, and bubbles. `size` 0–1. */
function water(s: Synth, o: AudioNode, t: number, dur: number, size: number, gain = 1) {
  const l = s.pan(o, -0.55), r = s.pan(o, 0.55);
  s.noise(o, t, dur, { type: "lowpass", f0: 420, f1: 1500 - size * 700, gain: 0.55 * gain, attack: dur * 0.18, pink: true });
  s.noise(l, t, dur * 0.8, { f0: 2600, f1: 620, q: 0.7, gain: 0.3 * gain, attack: 0.03 }); s.noise(r, t + 0.04, dur * 0.9, { f0: 1900, f1: 480, q: 0.7, gain: 0.3 * gain, attack: 0.05 });
  s.noise(o, t + 0.05, dur * 0.7, { type: "highpass", f0: 4600, gain: 0.1 * gain, attack: 0.08 });
  for (let i = 0; i < 5 + size * 5; i++) { const f = rnd(260, 900 - size * 300), at = t + dur * 0.15 + Math.random() * dur * 0.75; s.tone(i % 2 ? l : r, at, rnd(0.05, 0.1), { f0: f, f1: f * rnd(1.6, 2.3), gain: 0.085 * gain, attack: 0.004 }); }
}
/** Lightning: a torn snap, a buzz with the current in it, and sparks dying away. */
function zap(s: Synth, o: AudioNode, t: number, dur: number, gain = 1) {
  const hot = s.drive(o, 5);
  s.noise(o, t, 0.03, { type: "highpass", f0: 2200, gain: 0.8 * gain, attack: 0.0005 }); s.noise(o, t + 0.011, 0.05, { f0: 3400 * vary(0.2), q: 0.8, gain: 0.7 * gain, attack: 0.0005 });
  s.tone(hot, t, dur * 0.6, { type: "sawtooth", f0: 2300 * vary(0.1), f1: 62, gain: 0.1 * gain, attack: 0.001 }); s.tone(hot, t, dur, { type: "square", f0: 100, f1: 58, gain: 0.05 * gain, attack: 0.002 });
  s.grains(o, t + 0.02, dur * 1.4, { count: 14 + dur * 14, f0: 1800, f1: 7000, q: 1.1, gain: 0.42 * gain, each: 0.014, bunch: 1.9, wide: 0.8 });
}
/** Thunder rolling away: several blows of it, each further off. */
function roll(s: Synth, o: AudioNode, t: number, dur: number, gain = 1) { for (let i = 0; i < 4; i++) { const k = i / 4; s.noise(s.pan(o, i % 2 ? 0.5 : -0.5), t + dur * k * 0.7 * vary(0.2), dur * 0.5, { type: "lowpass", f0: 380 - k * 190, f1: 48, gain: gain * (0.8 - k * 0.5), attack: 0.04 + k * 0.08, pink: true }); } }
/** Stone breaking and coming down again. `size` 0–1. */
function stone(s: Synth, o: AudioNode, t: number, dur: number, size: number, gain = 1) {
  const rock = s.body(o, [180 - size * 60, 410 - size * 120, 960 - size * 300], 5, 1.5);
  s.grains(rock, t, dur * 0.35, { count: 9 + size * 7, f0: 260, f1: 2400, q: 0.8, gain: 0.75 * gain, each: 0.03, bunch: 1.6, wide: 0 });
  s.grains(rock, t + dur * 0.25, dur, { count: 9 + size * 9, f0: 200, f1: 1700, q: 1.2, gain: 0.5 * gain, each: 0.045, bunch: 1, wide: 0 });
  s.noise(o, t, dur * 0.9, { type: "lowpass", f0: 900, f1: 90, gain: 0.35 * gain, attack: 0.01, pink: true });
}
/** Fire: a breath of it, then its crackle. */
function fire(s: Synth, o: AudioNode, t: number, dur: number, gain = 1) {
  s.noise(o, t, dur, { type: "lowpass", f0: 2400, f1: 180, gain: 0.7 * gain, attack: 0.03, pink: true }); s.noise(s.pan(o, -0.5), t, dur * 0.8, { f0: 700, f1: 260, q: 0.8, gain: 0.35 * gain, attack: 0.06 }); s.noise(s.pan(o, 0.5), t + 0.07, dur * 0.8, { f0: 1050, f1: 330, q: 0.8, gain: 0.3 * gain, attack: 0.08 });
  s.grains(o, t + 0.1, dur, { count: 18, f0: 900, f1: 5200, q: 1.5, gain: 0.32 * gain, each: 0.012, bunch: 1.2, wide: 0.7 });
}
/** Splinters of glass or ice. */
function glass(s: Synth, o: AudioNode, t: number, dur: number, count: number, gain: number, low = 1900, high = 6800) { for (let i = 0; i < count; i++) { const at = t + Math.random() ** 1.7 * dur, f = rnd(low, high); s.tone(i % 3 ? o : s.pan(o, rnd(-0.8, 0.8)), at, rnd(0.08, 0.32), { f0: f, f1: f * 0.985, gain: gain * rnd(0.4, 1), attack: 0.001 }); } }
/** Voices without words, holding a chord. `dark` 0–1 closes their mouths. */
function choir(s: Synth, o: AudioNode, t: number, dur: number, notes: number[], gain: number, dark = 0) {
  const mouth = s.body(o, dark > 0.5 ? [360, 740, 2300] : [650, 1080, 2650], 4.5, 1.3);
  for (const n of notes) for (const d of [-9, 7]) s.tone(mouth, t, dur, { type: "sawtooth", f0: hz(n), gain, detune: d, attack: Math.min(0.25, dur * 0.3) });
}
/** A throat big enough to stand in. */
function growl(s: Synth, o: AudioNode, t: number, dur: number, f0: number, f1: number, gain: number) {
  const throat = s.body(s.drive(o, 3), [f0 * 5.2, f0 * 9.5, f0 * 21], 3.2, 1);
  for (const [k, d] of [[1, 0], [1.006, 14], [0.5, -8]]) s.rough(throat, t, dur, f0 * k, f1 * k, gain, 23 + d, 0.55);
  s.noise(throat, t, dur, { f0: f0 * 12, f1: f1 * 8, q: 0.8, gain: gain * 1.4, attack: dur * 0.25, pink: true });
}
/** One hit on a very large drum. */
function drum(s: Synth, o: AudioNode, t: number, f: number, gain: number) { s.drop(o, t, 0.5, f * 2.4, f, gain); s.noise(o, t, 0.05, { f0: f * 14, q: 0.9, gain: gain * 0.6, attack: 0.001 }); s.tone(o, t, 0.3, { type: "triangle", f0: f * 2.7, f1: f * 2.4, gain: gain * 0.2, attack: 0.001 }); }
/** The chord under an ultimate: low fifths, driven. */
function chord(s: Synth, o: AudioNode, t: number, dur: number, notes: number[], gain: number) { const hot = s.drive(o, 1.6); for (const n of notes) for (const d of [-7, 7]) s.tone(hot, t, dur, { type: "sawtooth", f0: hz(n), gain, detune: d, attack: 0.012 }); }

// --- Winding up --------------------------------------------------------------------------------------------

type Element = "tide" | "storm" | "titan" | "steel" | "fire" | "void";
const ELEMENT: Record<SkillFxKind, Element> = {
  undertow: "tide", surge: "tide", surface: "tide", riptide: "tide", cutter: "tide", moon: "tide", leviathan: "tide", breakwater: "tide",
  chain: "storm", static: "storm", updraft: "storm", tempest: "storm", cyclone: "storm", spear: "storm",
  slam: "titan", hurl: "titan", leap: "titan", colossal: "titan", grasp: "titan", peak: "titan", gates: "titan",
  riposte: "steel", sever: "steel", echoes: "steel", volley: "steel", sunfall: "fire", king: "fire", verdict: "fire", twin: "void", mirror: "void",
};
/** Each draws breath for `p` seconds and breaks off as the blow lets go. */
const WIND: Record<Element, Voice> = {
  tide: (s, o, t, d) => { s.noise(o, t, d + 0.02, { type: "lowpass", f0: 180, f1: 2600, gain: 0.6, attack: d * 0.92, pink: true }); s.tone(o, t, d + 0.02, { type: "triangle", f0: 74, f1: 220, gain: 0.16, attack: d * 0.9 }); for (let i = 0; i < 4 + d * 8; i++) { const f = rnd(240, 620); s.tone(s.pan(o, rnd(-0.7, 0.7)), t + Math.random() ** 0.7 * d, 0.07, { f0: f, f1: f * 2, gain: 0.1, attack: 0.004 }); } },
  storm: (s, o, t, d) => { const hot = s.drive(o, 3); s.tone(hot, t, d + 0.02, { type: "sawtooth", f0: 58, f1: 232, gain: 0.07, attack: d * 0.9 }); s.tone(o, t, d + 0.02, { f0: 900, f1: 5200, gain: 0.05, attack: d * 0.92 }); s.noise(o, t, d + 0.02, { type: "highpass", f0: 1200, f1: 5200, gain: 0.2, attack: d * 0.92 }); s.grains(o, t, d, { count: 7 + d * 22, f0: 2400, f1: 7600, q: 1.4, gain: 0.4, each: 0.01, bunch: 0.55, wide: 0.8 }); },
  titan: (s, o, t, d) => { const rock = s.body(o, [120, 290, 640], 4, 1.4); s.noise(rock, t, d + 0.02, { type: "lowpass", f0: 200, f1: 900, gain: 0.7, attack: d * 0.9, pink: true }); s.rough(rock, t, d + 0.02, 38, 66, 0.35, 17, 0.7); s.grains(rock, t, d, { count: 7 + d * 12, f0: 240, f1: 1700, q: 1, gain: 0.7, each: 0.035, bunch: 0.7, wide: 0 }); },
  steel: (s, o, t, d) => { s.noise(o, t, d + 0.02, { f0: 1400, f1: 6800, q: 3, gain: 0.34, attack: d * 0.9 }); s.tone(o, t, d + 0.02, { f0: hz(74), f1: hz(86), gain: 0.06, attack: d * 0.94 }); s.metal(o, t, 0.7, 1660, 0.09); s.tone(o, t, d + 0.02, { type: "sawtooth", f0: 73, f1: 147, gain: 0.07, attack: d * 0.9 }); },
  fire: (s, o, t, d) => { s.noise(o, t, d + 0.02, { type: "lowpass", f0: 150, f1: 2200, gain: 0.8, attack: d * 0.92, pink: true }); s.rough(s.drive(o, 2), t, d + 0.02, 41, 87, 0.14, 11, 0.6); s.grains(o, t, d, { count: 8 + d * 14, f0: 800, f1: 4600, q: 1.4, gain: 0.34, each: 0.013, bunch: 0.6, wide: 0.7 }); },
  void: (s, o, t, d) => { for (const [f, k] of [[110, 2.01], [111.4, 1.98], [164, 2.52]]) s.tone(o, t, d + 0.02, { f0: f * 2, f1: f * 2 * k, gain: 0.09, attack: d * 0.93 }); s.noise(o, t, d + 0.02, { f0: 5200, f1: 380, q: 3.2, gain: 0.3, attack: d * 0.93 }); s.rough(o, t, d + 0.02, 55, 54, 0.12, 6, 0.8); },
};

// --- The powers: as each is let go, and (with a "!") its last blow ---------------------------------------------------

const LET_GO: Record<SkillFxKind, Voice> = {
  undertow: (s, o, t) => { gasp(s, o, t + 0.16, 0.16, 1500, 0.5); water(s, o, t + 0.05, 0.9, 0.4); s.tone(o, t + 0.05, 0.6, { f0: 190, f1: 62, gain: 0.5, attack: 0.05 }); boom(s, o, t + 0.3, 0.2, 0.5); },
  surge: (s, o, t) => { snap(s, o, t, 2600, 0.35); pass(s, o, t, 0.5, 2100, 0.5, -0.3, 0.5); water(s, o, t + 0.04, 0.8, 0.6, 1.1); boom(s, o, t + 0.02, 0.35, 0.65); },
  surface: (s, o, t) => { boom(s, o, t, 0.2, 0.45); water(s, o, t, 0.7, 0.2, 1); s.noise(o, t + 0.04, 0.55, { f0: 420, f1: 3200, q: 1.2, gain: 0.4, attack: 0.2 }); glass(s, o, t + 0.2, 0.5, 6, 0.035, 1200, 3400); },
  riptide: (s, o, t) => { snap(s, o, t, 2200, 0.6); chord(s, o, t + HOLD, 1.9, [38, 45, 50, 57], 0.035); boom(s, o, t + HOLD, 0.9, 1); water(s, o, t + HOLD, 2.1, 1, 1.35); s.noise(o, t + 0.5, 1.7, { f0: 900, f1: 240, q: 1.8, gain: 0.35, attack: 0.4 }); },
  cutter: (s, o, t) => { steel(s, o, t, 1320, 0.09, 0.5); s.noise(o, t, 0.7, { type: "highpass", f0: 5200, f1: 2600, gain: 0.35, attack: 0.01 }); pass(s, o, t, 0.6, 3600, 0.45, -0.6, 0.6); water(s, o, t + 0.12, 0.7, 0.2, 0.6); },
  moon: (s, o, t) => { s.noise(o, t, 0.75, { type: "lowpass", f0: 260, f1: 900, gain: 0.6, attack: 0.3, pink: true }); s.tone(o, t, 0.6, { f0: 330, f1: 82, gain: 0.3, attack: 0.05 }); s.bell(o, t, 1, hz(62), 0.1, 0.8, 1.41); water(s, o, t, 0.6, 0.8, 0.5); },
  chain: (s, o, t) => { zap(s, o, t, 0.4, 0.9); for (let i = 1; i < 4; i++) zap(s, s.pan(o, i % 2 ? 0.6 : -0.6), t + i * 0.075, 0.14, 0.42); boom(s, o, t + 0.01, 0.1, 0.4); },
  static: (s, o, t) => { gasp(s, o, t + 0.05, 0.05, 5200, 0.3); zap(s, o, t + 0.05, 0.6, 1); s.noise(o, t + 0.05, 0.5, { f0: 900, f1: 3200, q: 1.6, gain: 0.35, attack: 0.02 }); boom(s, o, t + 0.05, 0.3, 0.6); },
  updraft: (s, o, t) => { s.noise(s.sweep(o, t, 1.2, -0.7, 0.7), t, 1.2, { f0: 240, f1: 2400, q: 1.6, gain: 0.7, attack: 0.28 }); s.noise(s.sweep(o, t, 1.2, 0.7, -0.7), t + 0.06, 1.1, { f0: 420, f1: 3600, q: 2.6, gain: 0.35, attack: 0.35 }); s.tone(o, t, 0.8, { f0: 98, f1: 294, gain: 0.16, attack: 0.2 }); s.drop(o, t, 0.35, 150, 50, 0.4); },
  tempest: (s, o, t) => { snap(s, o, t, 3400, 0.7); zap(s, o, t + HOLD, 0.9, 1.1); chord(s, o, t + HOLD, 1.8, [38, 45, 53, 57], 0.035); boom(s, o, t + HOLD, 0.85, 1); for (let i = 0; i < 4; i++) zap(s, s.pan(o, i % 2 ? 0.75 : -0.75), t + 0.35 + i * 0.17 * vary(0.3), 0.16, 0.4); roll(s, o, t + 0.25, 2.8, 0.9); },
  cyclone: (s, o, t) => { for (const [a, b, f] of [[-0.8, 0.8, 380], [0.8, -0.8, 620], [-0.5, 0.5, 980]]) s.noise(s.sweep(o, t, 1.9, a, b), t + f / 6000, 1.9, { f0: f, f1: f * 2.6, q: 2.4, gain: 0.34, attack: 0.55 }); s.rough(o, t, 1.8, 52, 74, 0.12, 9, 0.8); s.grains(o, t + 0.3, 1.4, { count: 12, f0: 2600, f1: 7000, q: 1.3, gain: 0.28, each: 0.012, bunch: 1, wide: 0.9 }); s.drop(o, t, 0.4, 150, 48, 0.45); },
  spear: (s, o, t) => { snap(s, o, t, 5200, 0.5); s.tone(o, t, 0.3, { type: "sawtooth", f0: 3600, f1: 420, gain: 0.1, attack: 0.001 }); pass(s, o, t, 0.34, 5200, 0.45, -0.2, 0.2); s.grains(o, t, 0.4, { count: 14, f0: 2600, f1: 8200, q: 1, gain: 0.4, each: 0.01, bunch: 1.3, wide: 0.6 }); s.drop(o, t, 0.25, 190, 60, 0.4); },
  slam: (s, o, t) => { snap(s, o, t, 1500, 0.55); boom(s, o, t + HOLD * 0.6, 0.6, 1); stone(s, o, t + HOLD * 0.6, 0.9, 0.5, 1); },
  hurl: (s, o, t) => { stone(s, o, t, 0.4, 0.4, 0.8); s.noise(o, t + 0.05, 0.5, { type: "lowpass", f0: 240, f1: 1300, gain: 0.55, attack: 0.2, pink: true }); s.rough(o, t, 0.3, 52, 88, 0.25, 15, 0.6); },
  leap: (s, o, t) => { boom(s, o, t, 0.4, 0.8); stone(s, o, t, 0.5, 0.3, 0.8); s.noise(o, t + 0.03, 0.7, { f0: 300, f1: 1900, q: 1, gain: 0.55, attack: 0.18 }); },
  colossal: (s, o, t) => { snap(s, o, t, 1300, 0.75); chord(s, o, t + HOLD, 2, [33, 38, 45, 50], 0.045); boom(s, o, t + HOLD, 1, 1.15); stone(s, o, t + HOLD, 1.7, 1, 1.25); drum(s, o, t + 0.42, 46, 0.55); drum(s, o, t + 0.66, 41, 0.5); },
  grasp: (s, o, t) => { stone(s, o, t, 0.8, 0.8, 1.1); s.rough(s.body(o, [130, 310, 720], 4, 1.2), t, 0.75, 44, 72, 0.5, 21, 0.7); boom(s, o, t, 0.5, 0.7); },
  peak: (s, o, t) => { s.rough(o, t, 0.7, 46, 38, 0.3, 13, 0.6); s.noise(o, t, 0.8, { type: "lowpass", f0: 200, f1: 1100, gain: 0.8, attack: 0.4, pink: true }); stone(s, o, t, 0.6, 0.8, 0.8); },
  riposte: (s, o, t) => { steel(s, o, t, 1108, 0.15, 1.3); s.bell(o, t, 1.2, hz(86), 0.1, 1.4, 2); steel(s, o, t + 0.09, 1480, 0.09, 0.7); boom(s, o, t + 0.07, 0.25, 0.7); },
  breakwater: (s, o, t) => { s.metal(o, t, 0.9, 233, 0.22); snap(s, o, t, 1800, 0.45); boom(s, o, t + 0.04, 0.6, 0.95); water(s, o, t + 0.05, 1.3, 0.8, 1.15); },
  // Two that don't belong together, thrown.
  twin: (s, o, t) => { pass(s, o, t, 0.6, 900, 0.5, -0.9, 0); pass(s, o, t, 0.6, 1900, 0.45, 0.9, 0); for (const [f, x] of [[147, -0.6], [208, 0.6]]) s.tone(s.pan(o, x), t, 0.9, { type: "sawtooth", f0: f, f1: f * 1.4, gain: 0.08, attack: 0.3 }); boom(s, o, t, 0.2, 0.45); },
  verdict: (s, o, t) => { choir(s, o, t, 1.8, [38, 45, 50, 53], 0.05, 1); drum(s, o, t, 41, 0.6); s.noise(o, t, 0.8, { type: "highpass", f0: 4800, gain: 0.08, attack: 0.3 }); },
  sever: (s, o, t) => { gasp(s, o, t + 0.1, 0.1, 6800, 0.45); steel(s, o, t + 0.1, 2093, 0.08, 1.5); s.tone(o, t + 0.1, 1.4, { f0: hz(98), gain: 0.02, attack: 0.3 }); },
  mirror: (s, o, t) => { s.noise(o, t, 0.5, { f0: 3800, f1: 420, q: 3, gain: 0.4, attack: 0.02 }); glass(s, o, t, 0.6, 8, 0.05, 2200, 5200); for (const n of [81, 82]) s.tone(o, t, 0.9, { f0: hz(n), gain: 0.05, attack: 0.15 }); s.drop(o, t, 0.3, 140, 48, 0.4); },
  sunfall: (s, o, t) => { fire(s, o, t, 1.5, 0.9); s.tone(o, t, 1.4, { type: "sawtooth", f0: 196, f1: 55, gain: 0.1, attack: 0.25 }); choir(s, o, t, 1.4, [50, 57, 62], 0.035); },
  king: (s, o, t) => { growl(s, o, t, 1.6, 62, 44, 0.2); boom(s, o, t, 0.8, 0.8); stone(s, o, t, 1.4, 1, 0.9); fire(s, o, t + 0.1, 1.2, 0.6); },
  // Steel that sings, and four breaths beside yours.
  echoes: (s, o, t) => { for (let i = 0; i < 4; i++) { s.noise(s.pan(o, i % 2 ? 0.75 : -0.75), t + i * 0.035, 0.22, { f0: 1700 + i * 500, f1: 5200, q: 2.4, gain: 0.3, attack: 0.05 }); s.tone(s.pan(o, i % 2 ? 0.6 : -0.6), t + i * 0.035, 0.5, { f0: hz(74 + [0, 3, 7, 10][i]), gain: 0.05, attack: 0.01 }); } steel(s, o, t, 1174, 0.07, 0.6); },
  // A string as thick as a rope, and something leaving very fast.
  volley: (s, o, t) => { s.tone(o, t, 0.32, { type: "triangle", f0: 196, f1: 73, gain: 0.5, attack: 0.001 }); s.rough(o, t, 0.3, 98, 92, 0.2, 41, 0.7); snap(s, o, t, 2600, 0.4); s.noise(o, t, 0.9, { f0: 1400, f1: 6400, q: 3, gain: 0.4, attack: 0.03 }); s.tone(o, t + 0.02, 1, { f0: 740, f1: 2960, gain: 0.05, attack: 0.1 }); },
  gates: (s, o, t) => { s.rough(s.body(o, [140, 330, 810], 5, 1.4), t, 1.05, 36, 58, 0.55, 27, 0.85); boom(s, o, t, 0.6, 0.8); stone(s, o, t, 0.8, 0.8, 0.8); for (let i = 0; i < 9; i++) s.metal(s.pan(o, i % 2 ? 0.5 : -0.5), t + 0.38 + i * 0.075, 0.12, rnd(210, 340), 0.09); },
  leviathan: (s, o, t) => { boom(s, o, t, 0.8, 0.8); water(s, o, t, 1.4, 1, 1.1); growl(s, o, t + 0.12, 1.15, 92, 58, 0.2); s.tone(o, t + 0.25, 0.9, { f0: 420, f1: 690, gain: 0.05, attack: 0.3 }); },
};
const LAST: Partial<Record<SkillFxKind, Voice>> = {
  cutter: (s, o, t) => { steel(s, o, t, 1500, 0.1, 0.6); water(s, o, t + 0.04, 0.8, 0.4, 0.9); boom(s, o, t + 0.05, 0.3, 0.6); },
  cyclone: (s, o, t) => { zap(s, o, t, 0.4, 0.7); s.noise(o, t, 0.9, { f0: 1800, f1: 260, q: 1, gain: 0.5, attack: 0.03 }); boom(s, o, t, 0.4, 0.6); },
  grasp: (s, o, t) => { snap(s, o, t, 1200, 0.6); boom(s, o, t + HOLD * 0.7, 0.75, 1.05); stone(s, o, t + HOLD * 0.7, 1.2, 0.9, 1.2); },
  hurl: (s, o, t) => { snap(s, o, t, 1300, 0.6); boom(s, o, t + 0.05, 0.5, 0.95); stone(s, o, t + 0.05, 0.9, 0.7, 1.1); },
  moon: (s, o, t) => { snap(s, o, t, 2000, 0.6); s.bell(o, t, 2.6, hz(50), 0.16, 1.4, 1.41); boom(s, o, t + HOLD, 1, 1.1); water(s, o, t + HOLD, 2.4, 1, 1.5); chord(s, o, t + HOLD, 1.8, [38, 45, 52, 57], 0.03); },
  spear: (s, o, t) => { snap(s, o, t, 4200, 0.9); zap(s, o, t, 0.25, 0.8); zap(s, o, t + HOLD, 1, 1.15); boom(s, o, t + HOLD, 0.9, 1.05); roll(s, o, t + 0.3, 3.2, 1); s.metal(o, t + HOLD, 1.4, 587, 0.09); },
  peak: (s, o, t) => { snap(s, o, t, 1100, 0.8); boom(s, o, t + HOLD, 1, 1.2); stone(s, o, t + HOLD, 2, 1, 1.4); drum(s, o, t + 0.5, 38, 0.6); drum(s, o, t + 0.82, 34, 0.5); chord(s, o, t + HOLD, 1.8, [31, 38, 43, 50], 0.04); },
  // Sound itself goes in, and comes back wrong.
  twin: (s, o, t) => { gasp(s, o, t + HOLD, HOLD, 2600, 0.6); for (const [a, b] of [[880, 55], [933, 52]]) s.tone(o, t, 0.4, { type: "sawtooth", f0: a, f1: b, gain: 0.1, attack: 0.001 }); boom(s, o, t + HOLD * 1.4, 1, 1.2); s.rough(s.drive(o, 3), t + HOLD * 1.4, 2, 55, 34, 0.2, 7, 0.9); zap(s, o, t + HOLD * 1.4, 0.8, 0.6); choir(s, o, t + 0.3, 1.8, [45, 46, 51], 0.035, 1); },
  verdict: (s, o, t) => { s.bell(o, t, 3.2, hz(38), 0.3, 2.2, 1.41); snap(s, o, t, 1800, 0.6); boom(s, o, t + HOLD, 0.95, 1.05); fire(s, o, t + HOLD, 2.2, 1.15); choir(s, o, t + HOLD, 2.3, [38, 50, 57, 62, 65], 0.045); },
  // The cut is silent. What it cut is not.
  sever: (s, o, t) => { steel(s, o, t, 1865, 0.13, 2); s.noise(o, t + 0.02, 0.5, { type: "highpass", f0: 7200, gain: 0.25, attack: 0.002 }); boom(s, o, t + 0.17, 0.85, 1.05); s.noise(s.pan(o, -0.8), t + 0.17, 1.4, { f0: 1500, f1: 160, q: 0.8, gain: 0.5, attack: 0.02 }); s.noise(s.pan(o, 0.8), t + 0.17, 1.4, { f0: 1800, f1: 190, q: 0.8, gain: 0.5, attack: 0.02 }); water(s, o, t + 0.25, 1.4, 0.9, 0.7); },
  mirror: (s, o, t) => { snap(s, o, t, 5200, 0.8); s.noise(o, t, 0.4, { type: "highpass", f0: 3200, gain: 0.6, attack: 0.001 }); glass(s, o, t, 0.3, 16, 0.085); boom(s, o, t + HOLD, 0.7, 1); glass(s, o, t + HOLD, 1.8, 26, 0.06, 1500, 7400); s.grains(o, t + HOLD, 1.5, { count: 20, f0: 3000, f1: 9000, q: 3, gain: 0.4, each: 0.016, bunch: 1.5, wide: 0.9 }); for (const n of [81, 82, 88]) s.tone(o, t + HOLD, 1.8, { f0: hz(n), f1: hz(n - 2), gain: 0.035, attack: 0.01 }); },
  sunfall: (s, o, t) => { snap(s, o, t, 1500, 0.8); boom(s, o, t + HOLD, 1, 1.25); fire(s, o, t + HOLD, 3, 1.35); chord(s, o, t + HOLD, 2.4, [38, 45, 50, 54, 57], 0.035); choir(s, o, t + HOLD, 2.4, [62, 66, 69], 0.03); },
  king: (s, o, t) => { snap(s, o, t, 1200, 0.8); s.metal(o, t, 1.4, 196, 0.2); boom(s, o, t + HOLD, 1, 1.25); stone(s, o, t + HOLD, 1.8, 1, 1.1); fire(s, o, t + HOLD, 2.2, 1); growl(s, o, t + 0.25, 1.4, 52, 36, 0.16); },
  // All five, again, inside the sixth.
  echoes: (s, o, t) => { steel(s, o, t, 988, 0.16, 1.9); for (let i = 0; i < 5; i++) steel(s, s.pan(o, [-0.8, 0.8, -0.4, 0.4, 0][i]), t + 0.07 + i * 0.028, 1174 * 2 ** ([0, 3, 7, 10, 12][i] / 12), 0.045, 0.8); boom(s, o, t + HOLD * 1.5, 0.75, 1.05); choir(s, o, t + HOLD, 1.5, [50, 57, 65], 0.03); },
  volley: (s, o, t) => { s.noise(o, t, 0.09, { f0: 3800, f1: 900, q: 1, gain: 0.8, attack: 0.001 }); snap(s, o, t, 1700, 0.6); const mast = s.body(o, [92, 236, 540], 9, 1.6); s.noise(mast, t + HOLD, 0.05, { type: "lowpass", f0: 3000, gain: 1.2, attack: 0.001 }); s.rough(mast, t + HOLD, 0.9, 62, 54, 0.4, 24, 0.95); boom(s, o, t + HOLD, 0.9, 1.1); stone(s, o, t + HOLD, 1.1, 0.7, 0.8); glass(s, o, t + 0.2, 1.4, 10, 0.03, 1400, 4200); },
  // Two tons of iron meeting two tons of iron.
  gates: (s, o, t) => { snap(s, o, t, 1400, 0.8); s.metal(o, t, 2.8, 98, 0.34); s.metal(o, t + 0.012, 2.2, 147, 0.24); s.bell(o, t, 3, hz(38), 0.2, 1.8, 1.41); boom(s, o, t + HOLD, 0.95, 1.15); s.metal(o, t + 0.24, 0.8, 196, 0.12); stone(s, o, t + HOLD, 1.2, 0.8, 0.8); s.noise(o, t + HOLD, 0.7, { f0: 700, f1: 3800, q: 1.2, gain: 0.35, attack: 0.03 }); },
  leviathan: (s, o, t) => { snap(s, o, t, 1500, 0.8); for (const x of [-0.5, 0.5]) s.metal(s.pan(o, x), t, 0.35, 520 + x * 90, 0.14); boom(s, o, t + HOLD, 1, 1.15); water(s, o, t + HOLD, 2.4, 1, 1.5); growl(s, o, t + HOLD, 1.5, 84, 38, 0.22); for (let i = 1; i < 4; i++) s.drop(o, t + HOLD + i * 0.14, 0.3, 120, 44, 0.35); },
};

/** Things that happen on the way. */
const EXTRA = {
  /** One cut of the Five Echoes. p: 0–4, each a step higher and quicker to die. */
  "cut": ((s, o, t, p) => { const side = s.pan(o, p % 2 ? 0.55 : -0.55); steel(s, side, t, 1174 * 2 ** ([0, 3, 5, 7, 10][Math.min(4, p)] / 12), 0.11, 0.6 - p * 0.06); pass(s, o, t, 0.16, 4200, 0.4, p % 2 ? -0.8 : 0.8, p % 2 ? 0.8 : -0.8); s.drop(o, t, 0.14, 230, 80, 0.4); }) as Voice,
  /** Arrows coming down: a few whistles, a few thuds. */
  "rain": ((s, o, t) => { for (let i = 0; i < 4; i++) { const at = t + i * 0.034 * vary(0.5), side = s.pan(o, rnd(-0.8, 0.8)); s.noise(side, at, 0.11, { f0: rnd(5200, 6800), f1: 1700, q: 4, gain: 0.3, attack: 0.05 }); s.drop(side, at + 0.1, 0.1, rnd(320, 420), 110, 0.35); s.noise(side, at + 0.1, 0.03, { f0: rnd(1600, 2600), q: 2, gain: 0.35, attack: 0.001 }); } }) as Voice,
  /** The gates breaking ground. */
  "rise": ((s, o, t) => { for (const x of [-0.6, 0.6]) stone(s, s.pan(o, x), t + (x > 0 ? 0.03 : 0), 0.6, 0.7, 0.7); drum(s, o, t, 49, 0.7); }) as Voice,
  /** Something breaking the surface. */
  "breach": ((s, o, t) => { drum(s, o, t, 44, 0.7); water(s, o, t, 0.9, 0.9, 0.9); }) as Voice,
  "crossfire": ((s, o, t) => { for (const x of [-0.6, 0.6]) { s.tone(s.pan(o, x), t, 0.16, { type: "triangle", f0: 390, f1: 140, gain: 0.35, attack: 0.001 }); s.noise(s.pan(o, x), t, 0.35, { f0: 4200, f1: 1300, q: 1.6, gain: 0.35, attack: 0.006 }); } zap(s, o, t + 0.09, 0.3, 0.6); boom(s, o, t + 0.09, 0.2, 0.5); }) as Voice,
};

type WindName = `wind:${Element}`;
export type PowerSound = `go:${SkillFxKind}` | `end:${SkillFxKind}` | WindName | `also:${keyof typeof EXTRA}`;
const named = <K extends string>(before: string, set: Partial<Record<K, Voice>>) => Object.fromEntries(Object.entries(set).map(([k, v]) => [`${before}:${k}`, v])) as Record<string, Voice>;
export const POWERS = { ...named("go", LET_GO), ...named("end", LAST), ...named("wind", WIND), ...named("also", EXTRA) } as Record<PowerSound, Voice>;
export const windOf = (skill: SkillFxKind): WindName => `wind:${ELEMENT[skill]}`;
export const hasEnd = (skill: SkillFxKind) => skill in LAST;

/** Balance, set by measuring each one: gentle ones up, last blows level with each other. */
export const POWER_LEVEL: Partial<Record<PowerSound, number>> = {
  "go:undertow": 0.9, "go:surge": 0.84, "go:surface": 0.99, "go:riptide": 0.7, "go:cutter": 1.82, "go:moon": 1.48,
  "go:chain": 1.11, "go:static": 0.7, "go:updraft": 2.04, "go:tempest": 0.64, "go:cyclone": 2.26, "go:spear": 1.44,
  "go:slam": 0.71, "go:hurl": 1.33, "go:leap": 0.72, "go:colossal": 0.67, "go:grasp": 0.7, "go:peak": 1.64,
  "go:riposte": 0.98, "go:breakwater": 0.73, "go:twin": 1.08, "go:verdict": 1.55, "go:sever": 2.57, "go:mirror": 1.93,
  "go:sunfall": 1.41, "go:king": 0.68, "go:echoes": 3.51, "go:volley": 1.28, "go:gates": 0.68, "go:leviathan": 0.69,
  "end:cutter": 0.9, "end:cyclone": 0.83, "end:grasp": 0.68, "end:hurl": 0.67, "end:moon": 0.67, "end:spear": 0.55,
  "end:peak": 0.66, "end:twin": 0.67, "end:verdict": 0.66, "end:sever": 0.66, "end:mirror": 0.79, "end:sunfall": 0.57,
  "end:king": 0.49, "end:echoes": 0.78, "end:volley": 0.73, "end:gates": 0.68, "end:leviathan": 0.69, "wind:tide": 1.53,
  "wind:storm": 1.84, "wind:titan": 0.9, "wind:steel": 3.31, "wind:fire": 1.36, "wind:void": 3.85, "also:cut": 2.3,
  "also:rain": 2.5, "also:rise": 0.93, "also:breach": 1.01, "also:crossfire": 0.7,
};
