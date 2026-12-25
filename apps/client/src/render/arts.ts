import type { Scene } from "@babylonjs/core/scene.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { ART, KING, SEVER, SUNFALL, TWIN, WINDUP, type ArtKind, type ClassArtKind, type Fx } from "@worlds-edge/shared";
import { CLASS_ART_HEX, ClassArts } from "./class-arts.ts";
import type { Effects } from "./effects.ts";
import { EmberKing, loadKing } from "./ember-king.ts";
import type { ShapeFx } from "./fx-shapes.ts";

export type At = () => { x: number; y: number; z: number; facing: number } | undefined;
type Cast = Extract<Fx, { t: "skill" }>;
type Climax = Extract<Fx, { t: "climax" }>;

/** Each art's own colour. */
export const ART_HEX: Record<ArtKind, string> = { twin: "#b45cff", verdict: "#ff4a26", sever: "#7fdcff", mirror: "#cfefff", sunfall: "#ffa01e", king: "#ff7a1e", ...CLASS_ART_HEX };
/** The two cuts, as angles on the screen. */
export const CUTS: [number, number] = [0.44, -0.62];
/** The colour each one turns the sky. */
const GLOOM: Record<ArtKind, string> = { twin: "#180a34", verdict: "#4a0709", sever: "#0c1836", mirror: "#17303f", sunfall: "#4a2206", king: "#331006", echoes: "#2a0a1c", volley: "#16240e", gates: "#2b2010", leviathan: "#04221f" };
const SIGN: Record<ArtKind, number> = { twin: 1, verdict: 1, sever: 2, mirror: 2, sunfall: 3, king: 3, echoes: 2, volley: 1, gates: 3, leviathan: 2 };
const OWN: ReadonlySet<string> = new Set(Object.keys(CLASS_ART_HEX));
const isOwn = (skill: ArtKind): skill is ClassArtKind => OWN.has(skill);

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out = (t: number) => 1 - (1 - clamp(t)) ** 3;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Past its mark, then back to it. */
const spring = (t: number) => { const k = clamp(t); return 1 - Math.cos(k * Math.PI * 2.5) * (1 - k) ** 2.2; };

/** Something under way: gets the seconds it has run and the seconds since last time, and says whether it goes on. */
interface Act { id: string; skill: ArtKind; t: number; run: (t: number, dt: number) => boolean; end: () => void }

/**
 * The forbidden arts. Each is a scene in three beats, on the server's clock:
 * `windUp` while the caster calls it, `cast` when it's let go, and `climax` for
 * the last blow. Every shape is pooled and nothing here decides who is hurt.
 */
export class Arts {
  private acts: Act[] = [];
  private kings: EmberKing[] = [];
  time = 0;
  /** The four that belong to a weapon rather than a mantle. */
  readonly own: ClassArts;
  /** Darken the world around a point. */
  onGloom: ((amount: number, hex: string, seconds: number, x: number, z: number) => void) | null = null;
  /** Space cracking, giving way, and being cut in two (see fracture.ts). */
  onCrack: ((id: string, x: number, y: number, z: number, lead: number) => void) | null = null;
  onShatter: ((id: string) => void) | null = null;
  onPart: ((id: string, x: number, y: number, z: number, angles: [number, number]) => void) | null = null;
  /** A blow along the way that isn't the last. */
  onBeat: ((skill: ArtKind, id: string, x: number, y: number, z: number, strength: number) => void) | null = null;
  groundAt: (x: number, y: number, z: number) => number = (_x, y) => y;
  readonly sun = new Vector3(0.4, 0.8, 0.4);

  /** How many of the many small things to draw: fewer on Low. */
  private readonly plenty: number;
  constructor(private fx: Effects, private scene: Scene, quality: "low" | "medium" | "high") {
    this.plenty = quality === "low" ? 0.5 : quality === "medium" ? 1 : 1.3;
    this.graded = quality !== "low";
    this.own = new ClassArts(this, fx, scene, this.graded, this.plenty);
    void loadKing().then((king) => { this.spare(king); }).catch((err) => console.warn("The Ember King couldn't be loaded:", err));
  }
  private graded: boolean;

  /** Draw him once, out of sight, so his first appearance doesn't stutter. */
  private spare(king: Awaited<ReturnType<typeof loadKing>>) {
    const k = new EmberKing(this.scene, king, 0, -500, 0, 0, 0.1, this.graded);
    let frames = 0;
    this.act("", "king", () => { k.light(this.fx.eye, this.sun, 0); return ++frames < 40; }, () => k.dispose());
  }

  act(id: string, skill: ArtKind, run: Act["run"], end: Act["end"] = () => { }) { this.acts.push({ id, skill, t: 0, run, end }); }

  rune(x: number, y: number, z: number, r: number, hex: string, sign: number, life: number): ShapeFx {
    const f = this.fx.shapes.spawn("rune", x, y, z, { hex, life, power: sign + 0.9 * clamp((r - 2.5) / 6) });
    f.mesh.scaling.set(r, 1, r);
    return f;
  }
  private orb(shape: "star" | "sun" | "corona" | "blast", x: number, y: number, z: number, size: number, hex: string, life: number, power = 1): ShapeFx {
    const f = this.fx.shapes.spawn(shape, x, y, z, { hex, life, power });
    f.mesh.scaling.setAll(Math.max(0.01, size));
    return f;
  }
  /** Painted fire, swelling fast and then tearing open. */
  private blast(x: number, y: number, z: number, r: number, hex: string, life: number, squash = 0.85) {
    const f = this.orb("blast", x, y, z, 0.1, hex, life, Math.random() * 20);
    f.step = (k) => { const s = r * (0.3 + 0.7 * out(k * 2.6)) * (1 + 0.12 * k); f.mesh.scaling.set(s, s * squash, s); f.mesh.position.y = y + k * r * 0.35; };
    f.step(0, 0);
  }
  /** A ring of standing flames. */
  private flames(x: number, y: number, z: number, r: number, count: number, tall: number, hex: string, life: number) {
    const n = Math.max(4, Math.round(count * this.plenty));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.5, d = r * Math.sqrt(0.18 + 0.82 * Math.random()), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, h = tall * (0.6 + 0.8 * Math.random());
      this.fx.later(0.02 * d + Math.random() * 0.12, () => { this.fx.shapes.spawn("flame", px, this.groundAt(px, y + 1, pz) - 0.05, pz, { hex, life: life * (0.55 + 0.45 * Math.random()), power: Math.random() * 40 }).mesh.scaling.set(h * 0.6, h * 1.35, 1); });
    }
  }
  private embers(x: number, y: number, z: number, r: number, count: number, hex = "#ff8a2b") {
    this.fx.particles.burst({ x, y, z, count: count * this.plenty, hex, hex2: "#ffe0a0", radius: r, flat: true, dir: [0, 1, 0], spread: 0.4, speed: 5, size: 0.13, grow: 0.5, life: 1.4, gravity: -1.5, drag: 0.8 });
  }
  scar(x: number, y: number, z: number, r: number, hex: string, life: number) { this.fx.scar(x, y, z, r, hex, life); }

  /** Someone begins one; it is let go in `s` seconds. */
  windUp(id: string, skill: ArtKind, s: number, at: At) {
    const p = at();
    if (!p) return;
    this.onGloom?.(isOwn(skill) ? 0.62 : skill === "sever" || skill === "mirror" ? 0.5 : skill === "sunfall" ? 0.55 : 0.92, GLOOM[skill], s + ART[skill].lead, p.x, p.z);
    const hex = ART_HEX[skill], feet = this.rune(p.x, p.y + 0.12, p.z, 1, hex, SIGN[skill], s + 0.7), wide = skill === "sunfall" ? 8 : skill === "twin" ? 4 : 2.8;
    feet.step = () => { const n = at(); if (n) feet.mesh.position.set(n.x, n.y + 0.12, n.z); const r = wide * (skill === "sunfall" ? 0.25 + 0.75 * clamp(feet.t / s) : 0.7 + 0.3 * out(feet.t * 4)); feet.mesh.scaling.set(r, 1, r); };
    if (isOwn(skill)) this.own.windUp(id, skill, s, at);
    else if (skill === "twin") this.twinRise(id, s, at);
    else if (skill === "sunfall") this.sunRise(id, s, at);
    else if (skill === "verdict") this.fx.wave(p.x, p.y, p.z, 5, hex, 0.5);
    else if (skill === "sever") {
      const glint = () => { const n = at(); if (n) this.fx.particles.burst({ x: n.x + Math.cos(n.facing) * -0.8, y: n.y + 1, z: n.z + Math.sin(n.facing) * 0.8, count: 1, hex: "#ffffff", shape: "glint", speed: 0, size: 2.2, life: 0.22 }); };
      this.fx.later(s * 0.45, glint);
    } else if (skill === "king") {
      this.fx.crack(p.x, p.y, p.z, 3, hex, 1.6);
      this.act(id, skill, (t, dt) => { const n = at(); if (n && Math.random() < dt * 30) this.fx.rubble(n.x, n.y, n.z, 1, { radius: 2.4, speed: 3, size: 0.2, gravity: -6, out: 0, life: 0.6 }); return t < s; });
    }
  }

  /** They fell before letting go: whatever was called comes apart. */
  drop(id: string) { for (const a of this.acts) if (a.id === id && a.t >= 0) { a.end(); a.end = () => { }; a.run = () => false; } }

  cast(ev: Cast) {
    const to = new Vector3(ev.tx, ev.ty, ev.tz), skill = ev.skill as ArtKind;
    this.onGloom?.(skill === "sever" || isOwn(skill) ? 0.72 : skill === "mirror" ? 0.55 : skill === "sunfall" ? 0.6 : 0.94, GLOOM[skill], ART[skill].lead + 0.25, to.x, to.z);
    if (isOwn(skill)) this.own.cast(ev, to);
    else if (skill === "twin") this.twinThrow(ev, to);
    else if (skill === "verdict") this.bells(ev, to);
    else if (skill === "sever") this.lines(ev, to);
    else if (skill === "mirror") this.crackAir(ev, to);
    else if (skill === "sunfall") this.sunDrop(ev, to);
    else this.wake(ev, to);
  }

  climax(ev: Climax) {
    const skill = ev.skill as ArtKind;
    // The day stays away until it is over.
    this.onGloom?.(skill === "twin" ? 0.94 : skill === "verdict" ? 0.8 : 0.6, GLOOM[skill], skill === "twin" ? 1.05 : 0.75, ev.x, ev.z);
    if (isOwn(skill)) this.own.climax(ev);
    else if (skill === "twin") this.swallow(ev);
    else if (skill === "verdict") this.column(ev);
    else if (skill === "sever") this.fallApart(ev);
    else if (skill === "mirror") this.shatter(ev);
    else if (skill === "sunfall") this.dusk(ev);
    else this.hammer(ev);
  }

  // --- Twin Eclipse: red and blue go round each other, meet, and leave a hole -------------------

  private void_ = new Map<string, ShapeFx>();

  private twinRise(id: string, s: number, at: At) {
    const p = at()!, fx = this.fx, stars = [this.orb("star", p.x, p.y, p.z, 0.05, "#ff2f45", s + 1), this.orb("star", p.x, p.y, p.z, 0.05, "#2f8bff", s + 1)];
    let hole: ShapeFx | null = null, acc = 0;
    const meet = 0.7 * s;
    this.act(id, "twin", (t, dt) => {
      const n = at();
      if (!n) return false;
      const c = Math.cos(n.facing), si = Math.sin(n.facing), hy = n.y + 4.3;
      if (t < meet) {
        // They come in slowly from either side, and are going round faster and faster by the end.
        const u = t / meet, wide = 4.6 * (1 - u ** 2.6) + 0.35, spin = 7.5 * u ** 3.2;
        stars.forEach((star, i) => {
          const a = spin + i * Math.PI, side = Math.cos(a) * wide, deep = Math.sin(a) * wide * 0.7, was = star.mesh.position.clone(), size = 0.75 * spring(t / 0.45 - i * 0.25) * (1 - 0.25 * u ** 4);
          star.mesh.position.set(n.x + c * -side + si * deep, hy + (i ? 0.9 : -0.9) * (1 - u) + Math.sin(a * 1.5) * 0.4, n.z + si * side + c * deep);
          star.mesh.scaling.setAll(Math.max(0.01, size));
          const q = star.mesh.position;
          if (t > dt * 2) fx.particles.line(was.x, was.y, was.z, q.x, q.y, q.z, i ? "#2f8bff" : "#ff2f45", 0.85 * size, 0.34, 0.5);
        });
        acc += dt * (4 + 44 * u * u);
        for (; acc > 1; acc--) { const a = stars[0].mesh.position, b = stars[1].mesh.position; fx.strike([a.x, a.y, a.z, b.x, b.y, b.z], Math.random() < 0.5 ? "#ff5a7a" : "#6ab0ff"); }
        return true;
      }
      if (!hole) {
        for (const star of stars) fx.shapes.stop(star);
        hole = this.orb("star", n.x, hy, n.z, 0.1, "#a33bff", 12);
        this.void_.set(id, hole);
        fx.star(n.x, hy, n.z, 2.6, "#c06bff", 0.2);
        fx.wave(n.x, n.y, n.z, 7, "#c06bff", 0.5);
        fx.dome(n.x, hy, n.z, 3.4, "#c06bff", 0.35, 1);
        this.onBeat?.("twin", id, n.x, hy, n.z, 0.6);
      }
      const v = t - meet;
      hole.mesh.position.set(n.x, hy + Math.sin(t * 40) * 0.03, n.z);
      hole.mesh.scaling.setAll(0.85 * spring(v / 0.35) * (1 + 0.06 * Math.sin(t * 34)));
      acc += dt * 38;
      for (; acc > 1; acc--) this.tendril(n.x, hy, n.z, 0.6, 2.2 + 2.6 * Math.random(), n.y);
      return t < s + 0.5;
    }, () => { for (const star of stars) fx.shapes.stop(star); if (hole && this.void_.get(id) === hole) { fx.shapes.stop(hole); this.void_.delete(id); } });
  }

  /** A thread of violet lightning feeling its way out from a point. */
  private tendril(x: number, y: number, z: number, from: number, reach: number, floor: number) {
    const a = Math.random() * 6.283, u = Math.random() * 1.7 - 0.9, q = Math.sqrt(Math.max(0, 1 - u * u)), dx = Math.cos(a) * q, dz = Math.sin(a) * q;
    this.fx.strike([x + dx * from, y + u * from, z + dz * from, x + dx * reach, Math.max(floor + 0.1, y + u * reach), z + dz * reach], Math.random() < 0.7 ? "#b45cff" : "#ff7ae0");
  }

  private twinThrow(ev: Cast, to: Vector3) {
    const fx = this.fx, hole = this.void_.get(ev.id) ?? this.orb("star", ev.x, ev.y + 4.3, ev.z, 0.85, "#a33bff", 12), from = hole.mesh.position.clone(), end = to.add(new Vector3(0, 1.8, 0)), lead = ART.twin.lead;
    // Out of the caster's hands, so that falling now changes nothing.
    this.void_.delete(ev.id);
    for (const a of this.acts) if (a.id === ev.id && a.skill === "twin") { a.end = () => { }; a.run = () => false; }
    const key = `${ev.id}!`;
    this.void_.set(key, hole);
    let acc = 0, last = 0, arrived = false;
    this.act(key, "twin", (t, dt) => {
      const u = clamp(t / TWIN.flight), k = u ** 1.5, was = hole.mesh.position.clone(), at = Vector3.Lerp(from, end, k);
      at.y += Math.sin(k * Math.PI) * 0.8;
      hole.mesh.position.copyFrom(at);
      if (u < 1) {
        hole.mesh.scaling.setAll(mix(0.85, 1.7, u));
        fx.particles.line(was.x, was.y, was.z, at.x, at.y, at.z, "#b45cff", 1.5, 0.35, 0.55);
        fx.particles.line(was.x, was.y, was.z, at.x, at.y, at.z, "#ffffff", 0.4, 0.2);
        // The ground is torn up behind it.
        if (k * Vector3.Distance(from, end) - last > 2.2) {
          last = k * Vector3.Distance(from, end);
          const g = this.groundAt(at.x, at.y + 1, at.z);
          fx.crack(at.x, g, at.z, 2.4, "#c06bff", 2.4);
          fx.rubble(at.x, g, at.z, 5, { radius: 1.4, speed: 5, size: 0.34, gravity: -3, out: 0.2, life: 1 });
        }
      } else {
        if (!arrived) { arrived = true; fx.star(at.x, at.y, at.z, 2, "#c06bff", 0.16); this.rune(to.x, to.y + 0.13, to.z, ev.r, "#c06bff", 1, 0.9); fx.shapes.spawn("vortex", to.x, to.y + 0.16, to.z, { hex: "#8a2be0", life: 0.6 }).mesh.scaling.set(ev.r, 1, ev.r); }
        // It clenches: everything loose is dragged toward it and it draws itself in for the blow.
        const v = clamp((t - TWIN.flight) / (lead - TWIN.flight));
        hole.mesh.scaling.setAll(mix(1.7, 0.45, v * v) * (1 + 0.1 * Math.sin(t * 70)));
        for (let i = 0; i < dt * 130 * this.plenty; i++) {
          const a = Math.random() * 6.283, d = ev.r * (0.5 + Math.random() * 0.6), h = Math.random() * 5 - 1;
          fx.particles.line(at.x + Math.cos(a) * d * 0.55, at.y + h * 0.55, at.z + Math.sin(a) * d * 0.55, at.x + Math.cos(a) * d, at.y + h, at.z + Math.sin(a) * d, Math.random() < 0.3 ? "#ffffff" : "#c06bff", 0.05, 0.12, 0.8);
        }
      }
      acc += dt * 36;
      for (; acc > 1; acc--) this.tendril(at.x, at.y, at.z, 0.8, 2.5 + 4 * u * Math.random(), to.y);
      return t < lead + 0.6;
    }, () => { if (this.void_.get(key) === hole) { fx.shapes.stop(hole); this.void_.delete(key); } });
  }

  private swallow({ id, x, y, z, r }: Climax) {
    const fx = this.fx, hole = this.void_.get(`${id}!`) ?? this.orb("star", x, y + 1.8, z, 0.5, "#a33bff", 2), hy = y + 1.8;
    this.void_.delete(`${id}!`);
    for (const a of this.acts) if (a.id === `${id}!`) { a.end = () => { }; a.run = () => false; }
    // Open in a blink, hang there, and close on itself.
    hole.t = 0; hole.life = 1.05; hole.material.setFloat("power", 2);
    hole.step = () => {
      const t = hole.t, s = t < 0.1 ? mix(0.6, r * 0.82, out(t / 0.1)) : t < 0.62 ? r * (0.82 + 0.05 * Math.sin(t * 50)) : r * 0.86 * (1 - clamp((t - 0.62) / 0.36) ** 2.4);
      hole.mesh.scaling.setAll(Math.max(0.01, s));
      hole.mesh.position.set(x, hy, z);
      if (t < 0.7) for (let i = 0; i < 2; i++) this.tendril(x, hy, z, s * 0.9, r * (1.1 + 0.9 * Math.random()), y);
    };
    fx.crack(x, y, z, r * 1.5, "#c06bff", 4); this.scar(x, y, z, r * 1.05, "#a33bff", 12);
    for (let i = 0; i < 3; i++) fx.later(i * 0.1, () => fx.wave(x, y, z, r * (1.1 + i * 0.35), i % 2 ? "#ffffff" : "#c06bff", 0.7));
    // The ground comes up in pieces and hangs in the air until it's over.
    fx.rubble(x, y, z, 30, { radius: r, speed: 7, size: 0.6, gravity: -2, out: 0.1, life: 1.5 });
    fx.later(0.95, () => {
      fx.star(x, hy, z, 2.2, "#c06bff", 0.18); fx.dome(x, hy, z, r * 1.2, "#c06bff", 0.5, 1);
      fx.particles.burst({ x, y: hy, z, count: 70, hex: "#c06bff", hex2: "#ffffff", shape: "streak", speed: 30, size: 0.1, life: 0.6, drag: 1.4 });
      fx.debris(x, y, z, r, 24);
    });
    fx.star(x, hy, z, 4, "#c06bff", 0.22);
  }

  // --- Red Verdict: bells of light stack over the target, then the column falls ------------------

  private bells(ev: Cast, to: Vector3) {
    const fx = this.fx, r = ev.r, lead = ART.verdict.lead, floor = to.y;
    const levels: Array<[number, number, number]> = [[1.05, 0.4, 5.4], [0.62, 5.2, 3.6], [0.9, 8.6, 3], [0.46, 11.8, 4], [0.78, 15.6, 3.4]];
    levels.forEach(([wide, up, tall], i) => {
      const born = 0.05 + i * 0.21;
      fx.later(born, () => {
        const life = lead - born + 0.12, bell = fx.shapes.spawn("bell", to.x, floor + up, to.z, { hex: i % 2 ? "#ff7a3a" : "#ff3a26", life, power: i % 2 ? 1.5 : 0.5 });
        const plate = this.rune(to.x, floor + up, to.z, r * wide, i % 2 ? "#ffb08a" : "#ff4a26", 1, life);
        bell.step = () => {
          // Each drops into its place and rings; at the end they all come down together.
          const settle = spring(bell.t / 0.4), close = clamp((bell.t - (life - 0.3)) / 0.2) ** 3, w = r * wide * (0.4 + 0.6 * settle) * (1 - 0.35 * close), y = floor + mix(up + (1 - settle) * 5, 0.2 + i * 0.35, close);
          bell.mesh.scaling.set(w, tall * (1 - 0.8 * close), w); bell.mesh.position.y = y;
          bell.mesh.rotation.y = bell.t * (i % 2 ? -1 : 1) * (0.5 + 2.4 * close);
          plate.mesh.position.y = y; plate.mesh.scaling.set(w * 1.12, 1, w * 1.12);
        };
        bell.step(0, 0);
        fx.wave(to.x, floor, to.z, r * (0.5 + i * 0.12), "#ff4a26", 0.45);
        this.onBeat?.("verdict", ev.id, to.x, floor + up, to.z, 0.12 + i * 0.03);
      });
    });
    this.rune(to.x, floor + 0.13, to.z, r * 1.2, "#ff4a26", 1, lead + 0.1);
    this.flames(to.x, floor, to.z, r * 1.1, 14, 1.3, "#ff5a1e", lead + 0.5);
    let acc = 0;
    this.act(`${ev.id}!`, "verdict", (t, dt) => {
      acc += dt * (30 + 90 * t) * this.plenty;
      for (; acc > 1; acc--) {
        const a = Math.random() * 6.283, d = r * Math.sqrt(Math.random()), x = to.x + Math.cos(a) * d, z = to.z + Math.sin(a) * d;
        fx.particles.line(x, floor, z, x, floor + 2 + Math.random() * 14 * clamp(t), z, Math.random() < 0.3 ? "#ffd0a0" : "#ff4a26", 0.045, 0.2, 0.7);
        if (Math.random() < 0.3) this.embers(x, floor + 0.2, z, 0.3, 1);
      }
      return t < lead - 0.1;
    });
  }

  private column({ x, y, z, r }: Climax) {
    const fx = this.fx;
    const tower = (wide: number, tall: number, hex: string, life: number, delay: number) => fx.later(delay, () => {
      const f = fx.shapes.spawn("column", x, y - 0.4, z, { hex, life, power: Math.random() * 20 });
      // Down from the sky in three frames, then it swells.
      f.step = (k) => { const down = clamp(f.t / 0.07), w = wide * (0.35 + 0.65 * out(f.t / 0.22)) * (1 + 0.25 * k); f.mesh.scaling.set(w, tall, w); f.mesh.position.y = y - 0.4 + (1 - down) * tall; };
      f.step(0, 0);
    });
    tower(r * 0.95, 46, "#ff7a14", 1.25, 0);
    tower(r * 0.5, 50, "#ffd24a", 0.7, 0);
    this.blast(x, y + 0.5, z, r * 1.02, "#ff6a14", 1.05, 0.62);
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.4; fx.later(0.06 + i * 0.05, () => this.blast(x + Math.cos(a) * r * 0.95, y + 0.4, z + Math.sin(a) * r * 0.95, r * (0.34 + 0.2 * Math.random()), i % 2 ? "#ffa01e" : "#ff5a14", 0.8)); }
    for (let i = 0; i < 3; i++) fx.later(i * 0.09, () => fx.wave(x, y, z, r * (1.2 + i * 0.5), i % 2 ? "#ffe0a0" : "#ff5a1e", 0.8));
    fx.crack(x, y, z, r * 1.5, "#ff6a1e", 4); this.scar(x, y, z, r * 1.2, "#ff5a1e", 13);
    fx.rubble(x, y, z, 34, { radius: r * 0.7, speed: 19, size: 0.6, life: 1.8 });
    fx.debris(x, y, z, r, 40);
    this.flames(x, y, z, r * 1.25, 18, 2.4, "#ff6a14", 3);
    this.embers(x, y + 0.5, z, r * 1.3, 60);
    fx.star(x, y + 2, z, 4.2, "#ff6a1e", 0.24);
  }

  // --- Horizon Cut: two lines, a breath, and the world slides apart ---------------------------------

  private lines(ev: Cast, to: Vector3) {
    const fx = this.fx, lead = ART.sever.lead, eye = fx.eye, yaw = Math.atan2(to.x - eye.x, to.z - eye.z), away = Math.min(1, 7 / (Math.hypot(ev.x - to.x, ev.z - to.z) || 1));
    // Nearer than the target, so nothing but the caster stands in front of it.
    const c = new Vector3(mix(to.x, ev.x, away * 0.5), to.y + 2.2, mix(to.z, ev.z, away * 0.5));
    CUTS.forEach((angle, i) => fx.later(i * SEVER.second, () => {
      const life = lead - i * SEVER.second + 0.06, half = 17, cut = fx.shapes.spawn("cut", c.x, c.y, c.z, { hex: "#ffe9b8", life, power: life / 0.1 });
      cut.mesh.rotation.set(0, yaw, angle);
      cut.mesh.scaling.set(half, 1.5, 1);
      // It thins to a hair in the stillness, then flares just before it gives.
      cut.step = () => { const left = life - cut.t; cut.mesh.scaling.y = left < 0.12 ? mix(2.6, 0.8, left / 0.12) : 0.8 + 1.2 * Math.max(0, 1 - cut.t / 0.25); };
      const dx = Math.cos(yaw) * Math.cos(angle), dz = -Math.sin(yaw) * Math.cos(angle), dy = Math.sin(angle);
      for (let n = 0; n < 34 * this.plenty; n++) { const s = (Math.random() * 2 - 1) * half * 0.8; fx.particles.burst({ x: c.x + dx * s, y: c.y + dy * s, z: c.z + dz * s, count: 1, hex: "#fff1c9", hex2: "#9fe4ff", shape: "glint", speed: 0.5, size: 0.34, life: 0.5 + Math.random() * 0.5, gravity: 1 }); }
      // The glints run out to both ends as the breath runs out.
      fx.later(life - 0.16, () => { for (const s of [-1, 1]) fx.particles.burst({ x: c.x + dx * s * 9, y: c.y + dy * s * 9, z: c.z + dz * s * 9, count: 1, hex: "#ffffff", shape: "glint", speed: 0, size: 3, life: 0.18 }); });
      this.onBeat?.("sever", ev.id, c.x, c.y, c.z, 0.35);
    }));
  }

  private fallApart({ id, x, y, z, r }: Climax) {
    const fx = this.fx, eye = fx.eye, yaw = Math.atan2(x - eye.x, z - eye.z), dx = Math.sin(yaw), dz = Math.cos(yaw);
    this.onPart?.(id, x, y + 1.6, z, CUTS);
    CUTS.forEach((angle, i) => {
      // The cut goes on through whatever stood there: the air behind it opens, and the sea comes in.
      const px = Math.cos(yaw) * Math.cos(angle), pz = -Math.sin(yaw) * Math.cos(angle), py = Math.sin(angle);
      for (let n = -5; n <= 5; n++) fx.particles.burst({ x: x + px * n * 1.5, y: Math.max(y + 0.2, y + 2 + py * n * 1.5), z: z + pz * n * 1.5, count: 7 * this.plenty, hex: i ? "#7fdcff" : "#ffffff", hex2: "#bfeaff", shape: "streak", dir: [dx * 0.4 - px * py * (n < 0 ? 1 : -1), Math.cos(angle), dz * 0.4], spread: 0.35, speed: 20, size: 0.08, life: 0.6, gravity: 14 });
      const s = fx.shapes.spawn("cut", x, y + 2, z, { hex: "#7fdcff", life: 0.4, power: 40 });
      s.mesh.rotation.set(0, yaw, angle); s.step = (k) => { s.mesh.scaling.set(16 * (1 + k * 0.3), 5 * (1 - k) ** 2 + 0.1, 1); };
    });
    // And then every cut you didn't see.
    for (let i = 0; i < 20 * this.plenty; i++) fx.later(0.1 + i * 0.026, () => {
      const far = Math.random() * 2.6, side = Math.random() * 6.283, c = fx.shapes.spawn("cut", x + Math.cos(yaw) * Math.cos(side) * far, y + 1.8 + Math.sin(side) * far * 0.7, z - Math.sin(yaw) * Math.cos(side) * far, { hex: i % 3 ? "#7fdcff" : "#ffffff", life: 0.26, power: 30 });
      const long = 3.5 + Math.random() * 6;
      c.mesh.rotation.set(0, yaw + (Math.random() - 0.5) * 0.9, Math.random() * 3.14); c.step = (k) => c.mesh.scaling.set(long, 0.9 * (1 - k) + 0.05, 1); c.step(0, 0);
    });
    for (const [a, len] of [[yaw + 0.35, 1.7], [yaw - 0.5, 1.4]] as const) { const g = fx.shapes.spawn("scar", x, y + 0.09, z, { hex: "#7fdcff", life: 9, power: Math.random() * 40 }); g.mesh.rotation.y = a; g.mesh.scaling.set(0.9, 1, r * len); }
    fx.wave(x, y, z, r * 1.6, "#bfeaff", 0.7); fx.splash(x, y, z, r * 0.8);
    fx.dome(x, y + 1.6, z, r * 0.8, "#7fdcff", 0.4, 0.8);
    fx.rubble(x, y, z, 26, { radius: r * 0.5, speed: 13, size: 0.55, life: 1.7 });
    fx.debris(x, y, z, r * 0.8, 24);
  }

  // --- Broken Mirror: the air is taken hold of, pulled, and breaks -------------------------------------

  private crackAir(ev: Cast, to: Vector3) {
    const fx = this.fx, lead = ART.mirror.lead, dx = Math.sin(ev.facing), dz = Math.cos(ev.facing), x = ev.x + dx * 2.6, y = ev.y + 1.9, z = ev.z + dz * 2.6;
    this.onCrack?.(ev.id, x, y, z, lead);
    // The same break hanging in the world, for anyone who sees it from the side.
    for (const [r, delay] of [[2.6, 0], [4.8, 0.42], [7.5, 0.95]] as const) fx.later(delay, () => {
      const c = fx.shapes.spawn("crack", x + dx * delay, y, z + dz * delay, { hex: "#dff6ff", life: (lead - delay) * 3.2, power: Math.random() * 40 });
      c.mesh.rotation.set(Math.PI / 2, ev.facing, 0); c.mesh.scaling.set(r, 1, r);
      c.step = () => { if (c.t > lead - delay) fx.shapes.stop(c); };
      fx.star(x, y, z, 0.8 + delay, "#dff6ff", 0.14);
      this.onBeat?.("mirror", ev.id, x, y, z, 0.25 + delay * 0.25);
    });
    let acc = 0;
    this.act(`${ev.id}!`, "mirror", (t, dt) => {
      const u = t / lead, open = 0.5 + 1.1 * u;
      acc += dt * (30 + 70 * u) * this.plenty;
      for (; acc > 1; acc--) {
        // Light bleeds out of both hands' ends of it, and what lies beyond leans in.
        const s = Math.random() < 0.5 ? -1 : 1, hx = x + dz * open * s, hz = z - dx * open * s, a = Math.random() * 6.283, l = 0.6 + 2.4 * u * Math.random();
        fx.particles.line(hx, y - 0.4, hz, hx + (Math.cos(a) * dz) * l, y - 0.4 + Math.sin(a) * l, hz - (Math.cos(a) * dx) * l, "#ffffff", 0.03, 0.09, 0.9);
        const b = Math.random() * 6.283, d = ev.r * (0.5 + 0.5 * Math.random());
        fx.particles.burst({ x: to.x + Math.cos(b) * d, y: to.y + Math.random() * 3, z: to.z + Math.sin(b) * d, count: 1, hex: "#cfefff", shape: "glint", dir: [-Math.cos(b), 0.2, -Math.sin(b)], spread: 0.1, speed: 6 * u + 1, size: 0.24, life: 0.6 });
      }
      return t < lead;
    });
    this.rune(to.x, to.y + 0.13, to.z, ev.r, "#bfeaff", 2, lead + 0.15);
  }

  private shatter({ id, x, y, z, r }: Climax) {
    const fx = this.fx, eye = fx.eye;
    this.onShatter?.(id);
    // Splinters go everywhere, some of them past your ears.
    for (let i = 0; i < 26 * this.plenty; i++) {
      const a = Math.random() * 6.283, u = Math.random() * 1.2 - 0.2, near = i % 3 === 0, v = near ? 15 : 9 + Math.random() * 10, size = 0.4 + Math.random() * (near ? 0.6 : 1.3);
      const pane = fx.shapes.spawn("pane", x + Math.cos(a) * 1.5, y + 2 + u * 2, z + Math.sin(a) * 1.5, { hex: i % 2 ? "#bfeaff" : "#7fdcff", life: 0.7 + Math.random() * 0.6 });
      const home = new Vector3(eye.x - x, 0, eye.z - z).normalize(), vx = near ? home.x * v + (Math.random() - 0.5) * 14 : Math.cos(a) * v, vz = near ? home.z * v + (Math.random() - 0.5) * 14 : Math.sin(a) * v, spin = 4 + Math.random() * 9;
      let vy = 4 + u * 9;
      pane.mesh.scaling.setAll(size);
      pane.step = (_k, dt) => { vy -= 16 * dt; const q = pane.mesh.position; q.x += vx * dt; q.y = Math.max(y + 0.1, q.y + vy * dt); q.z += vz * dt; pane.mesh.rotation.set(pane.t * spin, a + pane.t * spin * 0.7, a); };
      pane.step(0, 0);
    }
    fx.dome(x, y + 1, z, r * 1.05, "#dff6ff", 0.5, 0.8); fx.dome(x, y + 1, z, r * 0.6, "#ffffff", 0.3, 0.9);
    for (let i = 0; i < 3; i++) fx.later(i * 0.08, () => fx.wave(x, y, z, r * (0.9 + i * 0.35), i % 2 ? "#ffffff" : "#9fdcff", 0.7));
    fx.pillar(x, y, z, r * 0.4, 16, "#dff6ff", 0.6);
    fx.particles.burst({ x, y: y + 1.6, z, count: 110 * this.plenty, hex: "#dff6ff", hex2: "#ffffff", shape: "glint", speed: 18, size: 0.5, life: 0.9, gravity: 10, drag: 1.1 });
    // The ground under it is let go of too.
    fx.rubble(x, y, z, 34, { radius: r * 0.7, speed: 11, size: 0.7, gravity: 9, out: 0.3, life: 1.9 });
    fx.crack(x, y, z, r * 1.2, "#dff6ff", 3); fx.debris(x, y, z, r, 34);
    this.scar(x, y, z, r * 0.85, "#9fdcff", 9);
    fx.star(x, y + 2, z, 3.8, "#9fdcff", 0.24);
  }

  // --- Day's End: a sun is raised, and dropped ----------------------------------------------------------

  private suns = new Map<string, [ShapeFx, ShapeFx]>();

  private place([sun, corona]: [ShapeFx, ShapeFx], x: number, y: number, z: number, size: number) {
    sun.mesh.position.set(x, y, z); sun.mesh.scaling.setAll(Math.max(0.01, size));
    corona.mesh.position.set(x, y, z); corona.mesh.scaling.setAll(Math.max(0.01, size * 2.05));
  }

  private sunRise(id: string, s: number, at: At) {
    const p = at()!, fx = this.fx, pair: [ShapeFx, ShapeFx] = [this.orb("sun", p.x, p.y, p.z, 0.05, "#ff8a14", 14, 0), this.orb("corona", p.x, p.y, p.z, 0.05, "#ff7a14", 14)];
    this.suns.set(id, pair);
    let acc = 0;
    this.act(id, "sunfall", (t, dt) => {
      const n = at();
      if (!n) return false;
      // A spark in the hands, a breath, then it goes up and up.
      const u = clamp(t / s), size = 0.3 * spring(t / 0.35) + 2.5 * clamp((u - 0.2) / 0.75) ** 1.6, y = n.y + 2.8 + size * 1.55 + 1.2 * u;
      this.place(pair, n.x, y + Math.sin(t * 2.2) * 0.1, n.z, size * (1 + 0.025 * Math.sin(t * 19)));
      acc += dt * (20 + 75 * u) * this.plenty;
      for (; acc > 1; acc--) {
        const a = Math.random() * 6.283, d = 2 + 6 * u * Math.random();
        if (Math.random() < 0.5) this.embers(n.x + Math.cos(a) * d, n.y + 0.2, n.z + Math.sin(a) * d, 0.2, 1);
        else fx.particles.burst({ x: n.x + Math.cos(a) * size * 1.6, y: y + (Math.random() - 0.5) * size * 2, z: n.z + Math.sin(a) * size * 1.6, count: 1, hex: "#ffb04a", hex2: "#fff1c9", shape: "streak", dir: [-Math.cos(a) * 0.5 - Math.sin(a) * 0.8, 0.1, -Math.sin(a) * 0.5 + Math.cos(a) * 0.8], spread: 0.1, speed: 7, size: 0.08, life: 0.4 });
      }
      return t < s + 0.5;
    }, () => { if (this.suns.get(id) === pair) { fx.shapes.stop(pair[0]); fx.shapes.stop(pair[1]); this.suns.delete(id); } });
  }

  private sunDrop(ev: Cast, to: Vector3) {
    const fx = this.fx, lead = ART.sunfall.lead, key = `${ev.id}!`;
    const pair: [ShapeFx, ShapeFx] = this.suns.get(ev.id) ?? [this.orb("sun", ev.x, ev.y + 8, ev.z, 2.7, "#ff8a14", 14, 0), this.orb("corona", ev.x, ev.y + 8, ev.z, 5, "#ff7a14", 14)];
    this.suns.delete(ev.id);
    for (const a of this.acts) if (a.id === ev.id && a.skill === "sunfall") { a.end = () => { }; a.run = () => false; }
    this.suns.set(key, pair);
    const from = pair[0].mesh.position.clone(), size = pair[0].mesh.scaling.x, top = Math.max(from.y, to.y + 9) + 5;
    this.rune(to.x, to.y + 0.13, to.z, ev.r, "#ffb01e", 3, lead + 0.1); this.rune(to.x, to.y + 0.16, to.z, ev.r * 0.6, "#fff1c9", 3, lead + 0.1);
    fx.star(from.x, from.y, from.z, 2.6, "#ffb01e", 0.18);
    let acc = 0;
    this.act(key, "sunfall", (t, dt) => {
      // Up out of reach and small and white with heat; it hangs a moment; then it falls, growing all the way.
      const u = clamp(t / lead), up = out(u / 0.42), fall = clamp((u - 0.5) / 0.5) ** 2.6, across = clamp(u / 0.62), ease = across * across * (3 - 2 * across);
      const y = mix(mix(from.y, top, up), to.y + 1.4, fall), x = mix(from.x, to.x, ease), z = mix(from.z, to.z, ease), s = mix(mix(size, 1.3, out(u / 0.4)), size * 1.25, fall);
      const was = pair[0].mesh.position.clone();
      this.place(pair, x, y, z, s);
      if (fall > 0.01) {
        acc += dt * 140 * this.plenty;
        for (; acc > 1; acc--) { const a = Math.random() * 6.283; fx.particles.line(x + Math.cos(a) * s, y, z + Math.sin(a) * s, x + Math.cos(a) * s * 0.7, y + 3 + Math.random() * 7, z + Math.sin(a) * s * 0.7, Math.random() < 0.4 ? "#fff1c9" : "#ff8a14", 0.12, 0.2, 0.7); }
      } else fx.particles.line(was.x, was.y, was.z, x, y, z, "#ffb04a", s * 0.8, 0.25, 0.4);
      return t < lead + 0.6;
    }, () => { if (this.suns.get(key) === pair) { fx.shapes.stop(pair[0]); fx.shapes.stop(pair[1]); this.suns.delete(key); } });
  }

  private dusk({ id, x, y, z, r }: Climax) {
    const fx = this.fx, pair = this.suns.get(`${id}!`);
    this.suns.delete(`${id}!`);
    for (const a of this.acts) if (a.id === `${id}!`) { a.end = () => { }; a.run = () => false; }
    this.blast(x, y + 1, z, r * 0.86, "#ff7a14", 1.15, 0.85);
    fx.later(0.05, () => this.blast(x, y + 2.5, z, r * 0.62, "#ffc21e", 1, 1.15));
    for (let i = 0; i < 6; i++) { const a = i * 1.047; fx.later(0.08 + i * 0.03, () => this.blast(x + Math.cos(a) * r * 0.7, y + 0.6, z + Math.sin(a) * r * 0.7, r * (0.26 + 0.14 * Math.random()), i % 2 ? "#ffa01e" : "#ff5a14", 0.9)); }
    for (let i = 0; i < 3; i++) fx.later(i * 0.1, () => fx.wave(x, y, z, r * (1.1 + i * 0.5), i % 2 ? "#fff1c9" : "#ffa01e", 0.85));
    fx.crack(x, y, z, r * 1.4, "#ff8a1e", 5); this.scar(x, y, z, r * 1.25, "#ff6a14", 14);
    fx.rubble(x, y, z, 30, { radius: r * 0.6, speed: 18, size: 0.55, life: 1.8 }); fx.debris(x, y, z, r, 36);
    this.embers(x, y + 0.5, z, r * 1.2, 70);
    // Burning ground, for as long as it hurts to stand on it.
    this.flames(x, y, z, SUNFALL.radius, 24, 1.9, "#ff7a14", SUNFALL.burn);
    fx.later(SUNFALL.burn * 0.42, () => this.flames(x, y, z, SUNFALL.radius * 0.9, 14, 1.4, "#ff6a14", SUNFALL.burn * 0.58));
    fx.star(x, y + 2, z, 4.4, "#ffa01e", 0.24);
    if (!pair) return;
    // What's left of it lies in the crater, crusts over and goes out.
    const [sun, corona] = pair;
    fx.shapes.stop(corona);
    sun.t = 0; sun.life = SUNFALL.burn + 1.2;
    const size = 2.3;
    sun.step = (k) => { const gone = clamp((k - 0.86) / 0.14); sun.mesh.position.set(x, y + size * (0.1 - 1.5 * gone * gone), z); sun.mesh.scaling.setAll(size); sun.material.setFloat("power", clamp((k - 0.12) * 1.25)); };
    sun.step(0, 0);
  }

  // --- Ember King -----------------------------------------------------------------------------------------

  private wake(ev: Cast, to: Vector3) {
    const fx = this.fx, dx = Math.sin(ev.facing), dz = Math.cos(ev.facing), scale = 1.32;
    // Beside the target and a little beyond it, turned to it: seen from the side, so every pose reads.
    const x = to.x - dz * 5.7 * scale + dx * 3.1 * scale, z = to.z + dx * 5.7 * scale + dz * 3.1 * scale, y = this.groundAt(x, to.y + 3, z), facing = Math.atan2(to.x - x, to.z - z);
    fx.crack(x, y, z, 6, "#ff8a1e", 5); this.scar(x, y, z, 5, "#ff6a14", 6);
    fx.rubble(x, y, z, 24, { radius: 2.5, speed: 13, size: 0.6, life: 1.5 }); fx.debris(x, y, z, 4, 20);
    this.rune(x, y + 0.14, z, 6.5, "#ff7a1e", 3, 1.2);
    // He stays waist-deep in what he broke.
    fx.later(0.08, () => fx.spikes(x, y - 0.2, z, 3.1, 13, 1.25, ART.king.lead + 0.9)); fx.later(0.14, () => fx.spikes(x, y - 0.2, z, 4.4, 11, 0.8, ART.king.lead + 0.7));
    this.flames(x, y, z, 4.6, 9, 1.3, "#ff6a14", ART.king.lead + 1);
    // The ground breaks open all the way there.
    const run = Math.hypot(x - ev.x, z - ev.z);
    for (let i = 1; i < Math.min(11, run / 2); i++) { const k = (i * 2) / run; fx.later(i * 0.014, () => { const px = mix(ev.x, x, k), pz = mix(ev.z, z, k); fx.crack(px, this.groundAt(px, ev.y + 3, pz), pz, 1.6, "#ff8a1e", 1.6); }); }
    void loadKing().then((data) => {
      if (this.kings.length > 3) return;
      const king = new EmberKing(this.scene, data, x, y, z, facing, scale, this.graded), hair = this.orb("corona", x, y, z, 1, "#ff7a14", 6), glow = this.orb("star", x, y, z, 0.5, "#ff9a2a", 6);
      this.kings.push(king);
      let first = false, acc = 0;
      this.act(`${ev.id}!`, "king", (t, dt) => {
        const leave = clamp((t - ART.king.lead - 0.45) / 0.7), near = Math.max(0, 1 - Math.abs(t - KING.first) / 0.3, 1 - Math.abs(t - ART.king.lead) / 0.35);
        king.pose(t, Math.max(1 - out(t / 0.5), leave), near);
        king.light(fx.eye, this.sun, this.time);
        const s = 1.75 * scale * (1 + 0.5 * near) * (1 - leave) * out(t / 0.5);
        hair.mesh.position.copyFrom(king.head); hair.mesh.position.y += 0.45 * scale; hair.mesh.scaling.setAll(Math.max(0.01, s * 1.25));
        glow.mesh.position.copyFrom(king.head); glow.mesh.scaling.setAll(Math.max(0.01, 0.66 * scale * (1 - leave)));
        acc += dt * 60 * this.plenty;
        for (; acc > 1; acc--) {
          const f = Math.random() < 0.5 ? king.fists.L : king.fists.R;
          fx.particles.burst({ x: f.x, y: f.y, z: f.z, count: 1, hex: "#ff8a1e", hex2: "#ffe0a0", radius: 1.3, speed: 1.5, size: 0.24, grow: 0.4, life: 0.5, gravity: -3 });
          if (leave > 0 && Math.random() < 0.5) fx.debris(king.head.x, king.head.y - 3, king.head.z, 2, 2);
        }
        if (!first && t >= KING.first) {
          first = true;
          this.blast(to.x, to.y + 0.6, to.z, 4, "#ff7a14", 0.7, 0.7);
          fx.crack(to.x, to.y, to.z, 5.5, "#ff8a1e", 2.4); fx.spikes(to.x, to.y, to.z, 3.6, 8, 1, 0.9);
          fx.rubble(to.x, to.y, to.z, 18, { radius: 1.6, speed: 13, size: 0.42 }); fx.wave(to.x, to.y, to.z, 7, "#ffb01e", 0.55); fx.debris(to.x, to.y, to.z, 4, 16);
          this.onBeat?.("king", ev.id, to.x, to.y, to.z, 1);
        }
        return t < king.length - 0.02;
      }, () => { king.dispose(); this.kings = this.kings.filter((k) => k !== king); fx.shapes.stop(hair); fx.shapes.stop(glow); });
      // It may have taken a moment to load.
    }).catch(() => { });
  }

  private hammer({ x, y, z, r }: Climax) {
    const fx = this.fx;
    this.blast(x, y + 0.8, z, r * 0.95, "#ff6a14", 1.1, 0.72);
    fx.later(0.05, () => this.blast(x, y + 2, z, r * 0.55, "#ffc21e", 0.8, 1.2));
    fx.crack(x, y, z, r * 1.6, "#ff8a1e", 5); this.scar(x, y, z, r * 1.2, "#ff6a14", 12);
    fx.spikes(x, y, z, r * 0.85, 12, 1.7, 1.5);
    fx.later(0.09, () => fx.spikes(x, y, z, r * 1.35, 15, 1.5, 1.3));
    for (let i = 0; i < 3; i++) fx.later(i * 0.09, () => fx.wave(x, y, z, r * (1.1 + i * 0.45), i % 2 ? "#ffe0a0" : "#ff7a1e", 0.8));
    fx.rubble(x, y, z, 40, { radius: r * 0.6, speed: 19, size: 0.72, life: 1.9 }); fx.debris(x, y, z, r, 44);
    this.flames(x, y, z, r, 14, 1.9, "#ff6a14", 2.6); this.embers(x, y + 0.5, z, r, 50);
    fx.star(x, y + 2, z, 4, "#ff7a1e", 0.24);
  }

  // --- Frame ------------------------------------------------------------------------------------------------

  /** Time lost to a blow that held the fight still. The server's clock never stopped, so it is made up after. */
  private debt = 0;
  update(dt: number, real = dt) {
    if (!this.acts.length) this.debt = 0;
    this.debt += real - dt;
    const extra = Math.min(this.debt, dt * 0.6);
    this.debt -= extra; dt += extra;
    if (dt <= 0) return;
    this.time += dt;
    const over: Act[] = [];
    for (const a of [...this.acts]) { a.t += dt; if (!a.run(a.t, dt)) over.push(a); }
    if (!over.length) return;
    this.acts = this.acts.filter((a) => !over.includes(a));
    for (const a of over) a.end();
  }

  clear() { const all = this.acts; this.acts = []; for (const a of all) a.end(); this.void_.clear(); this.suns.clear(); this.own.clear(); }
}

/** Seconds from the first word of an art to its last blow. */
export const artLasts = (skill: ArtKind) => (WINDUP[skill] ?? 0) + ART[skill].lead;
