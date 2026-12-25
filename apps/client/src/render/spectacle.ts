import type { Scene } from "@babylonjs/core/scene.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { CUTTER, CYCLONE, GRASP, GREAT, GREAT_FLIGHT, GREAT_LINGER, type Fx, type SkillFxKind } from "@worlds-edge/shared";
import type { ShapeFx } from "./fx-shapes.ts";
import { SKILL_HEX, type Effects } from "./effects.ts";
import { Sculpt } from "./sculpt.ts";

type At = () => { x: number; y: number; z: number; facing: number } | undefined;
export type GreatKind = "spear" | "moon" | "peak";
export const isGreat = (s: SkillFxKind): s is GreatKind => s === "spear" || s === "moon" || s === "peak";

/** Which signs a power's circles are written in: 1 storm, 2 tide, 3 titan. */
const SIGNS: Partial<Record<SkillFxKind, number>> = {
  chain: 1, static: 1, tempest: 1, cyclone: 1, spear: 1,
  undertow: 2, surge: 2, riptide: 2, cutter: 2, moon: 2,
  slam: 3, hurl: 3, colossal: 3, grasp: 3, peak: 3,
};
const GLOOM: Record<number, string> = { 1: "#0b1030", 2: "#04202e", 3: "#200f0a" };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out = (t: number) => 1 - (1 - clamp(t)) ** 3;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** What a great power is while it's held, in the air, and where it fell. */
interface Body { skill: GreatKind; shape: ShapeFx | null; rock: Mesh | null; size: number }
interface Held extends Body { id: string; at: At; t: number; opened: number; runes: ShapeFx[]; acc: number }
interface Flight extends Body { from: Vector3; to: Vector3; t: number; r: number; k: number; landed: boolean; acc: number }
interface Hand { root: TransformNode; fingers: Array<[TransformNode, TransformNode]>; t: number; closed: number; x: number; y: number; z: number; id: string }
interface Tornado { funnel: ShapeFx; x: number; y: number; z: number; dx: number; dz: number; t: number; acc: number }

/**
 * The powers that take their time: circles of signs that open as a move
 * gathers, the great powers held overhead and thrown, the walking tornado, the
 * hand of stone. Built from the same light, dust and rock as every other effect.
 */
export class Spectacle {
  private held = new Map<string, Held>();
  private flights: Flight[] = [];
  private hands: Hand[] = [];
  private tornadoes: Tornado[] = [];
  private fallen: Array<{ rock: Mesh; t: number; y: number; size: number }> = [];
  private mountain: Mesh;
  private palm: Mesh; private joint: Mesh;
  /** Darken the world around a point. */
  onGloom: ((amount: number, hex: string, seconds: number, x: number, z: number) => void) | null = null;
  /** A great power you or someone else is holding has reached full strength. */
  onFull: ((id: string, x: number, y: number, z: number) => void) | null = null;
  /** Height of the ground (or sea) under a point. */
  groundAt: (x: number, y: number, z: number) => number = (_x, y) => y;

  constructor(private fx: Effects, private scene: Scene) {
    const s = new Sculpt();
    s.ball(0, 0, 0, 0.95, 0.5, 0.9, "#6f5e50", 9, [0.62, 1.12]);
    s.ball(0.35, -0.3, 0.2, 0.55, 0.5, 0.5, "#5d4e43", 7, [0.6, 1.05]);
    s.ball(-0.4, -0.28, -0.15, 0.5, 0.55, 0.52, "#665649", 7, [0.6, 1.05]);
    // Torn roots of rock below, peaks above with snow still on them.
    for (let i = 0; i < 9; i++) { const a = i * 2.4, d = 0.16 + 0.5 * ((i * 7) % 9) / 9; s.spike(Math.cos(a) * d, -0.3, Math.sin(a) * d, Math.PI + Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35, 1.25 - d, 0.3 - d * 0.18, i % 2 ? "#574a40" : "#705f50"); }
    for (const [x, z, h, r] of [[0, 0, 1.45, 0.72], [0.48, 0.2, 0.95, 0.46], [-0.46, 0.26, 0.82, 0.46], [-0.18, -0.5, 1, 0.46], [0.42, -0.4, 0.66, 0.4]]) {
      s.loft([{ y: 0.05, rx: r, rz: r * 0.92, x, z }, { y: 0.1 + h * 0.34, rx: r * 0.66, rz: r * 0.56, x: x * 1.06, z }, { y: 0.1 + h * 0.62, rx: r * 0.34, rz: r * 0.36, x, z }], "#83715f", { sides: 6, tone: [0.62, 1.1] });
      s.loft([{ y: 0.08 + h * 0.56, rx: r * 0.44, rz: r * 0.46, x, z }, { y: 0.1 + h * 0.74, rx: r * 0.24, rz: r * 0.22, x: x * 1.04, z }, { y: 0.1 + h, rx: 0.02, rz: 0.02, x, z }], "#eaf1f6", { sides: 6, tone: [0.86, 1.06] });
    }
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3; s.ball(Math.cos(a) * 0.72, 0.26, Math.sin(a) * 0.68, 0.2, 0.11, 0.2, i % 2 ? "#6f8b55" : "#5c7a4b", 6); }
    this.mountain = this.template(s, "fx-mountain");

    const h = new Sculpt();
    h.loft([{ y: -1.6, rx: 1, rz: 0.85 }, { y: 0.2, rx: 0.62, rz: 0.52 }, { y: 1.1, rx: 0.6, rz: 0.46 }, { y: 1.7, rx: 0.95, rz: 0.46 }, { y: 2.5, rx: 1.02, rz: 0.42 }, { y: 2.75, rx: 0.9, rz: 0.34 }], "#a08a74", { sides: 9, power: 3, tone: [0.6, 1.1] });
    for (let i = 0; i < 4; i++) h.ball(-0.66 + i * 0.44, 2.68, -0.05, 0.25, 0.24, 0.3, "#b09a82", 6);
    h.spike(0.5, 0.4, -0.3, -0.6, 0, -0.5, 0.8, 0.2, "#6a594b").spike(-0.45, 0.7, -0.35, -0.7, 0, 0.5, 0.7, 0.18, "#6a594b");
    this.palm = this.template(h, "fx-palm");
    const j = new Sculpt();
    j.loft([{ y: -0.08, rx: 0.17, rz: 0.17 }, { y: 0.12, rx: 0.24, rz: 0.23 }, { y: 0.6, rx: 0.19, rz: 0.19 }, { y: 0.84, rx: 0.21, rz: 0.2 }, { y: 0.95, rx: 0.12, rz: 0.12 }], "#ab957d", { sides: 7, tone: [0.66, 1.12] });
    this.joint = this.template(j, "fx-joint");
  }

  private template(s: Sculpt, name: string): Mesh {
    const m = s.build(name, this.scene, null);
    m.isPickable = false;
    m.setEnabled(false);
    return m;
  }

  private copy(m: Mesh, parent: TransformNode | null = null): Mesh {
    const c = m.clone(m.name, parent, true)!;
    c.setEnabled(true);
    return c;
  }

  // --- Circles of signs ------------------------------------------------------------

  private rune(x: number, y: number, z: number, r: number, hex: string, sign: number, life: number): ShapeFx {
    // The bigger the circle, the finer its lines.
    const f = this.fx.shapes.spawn("rune", x, y, z, { hex, life, power: sign + 0.9 * clamp((r - 2.5) / 6) });
    f.mesh.scaling.set(r, 1, r);
    return f;
  }

  /** A circle standing upright, facing along `facing`. */
  private standing(x: number, y: number, z: number, r: number, facing: number, hex: string, sign: number, life: number): ShapeFx {
    const f = this.rune(x, y, z, r, hex, sign, life);
    f.mesh.rotation.set(Math.PI / 2, facing, 0);
    return f;
  }

  /** Let a circle go out instead of vanishing. */
  private close(f: ShapeFx) { f.life = 1.4; f.t = 1.13; }

  /** Every mantle power opens a circle under its maker, some one at the hand, and an ultimate a whole stack. */
  open(skill: SkillFxKind, s: number, at: At) {
    const p = at(), sign = SIGNS[skill];
    if (!p || !sign || isGreat(skill)) return;
    const hex = SKILL_HEX[skill], life = s + 0.5, ult = skill === "riptide" || skill === "tempest" || skill === "colossal";
    const feet = this.rune(p.x, p.y + 0.12, p.z, 1, hex, sign, life);
    feet.step = (k) => { const n = at(); if (n) feet.mesh.position.set(n.x, n.y + 0.12, n.z); const r = (ult ? 4.6 : 2) * (0.7 + 0.3 * out(k * 3)); feet.mesh.scaling.set(r, 1, r); };
    if (skill === "chain" || skill === "surge" || skill === "cutter" || skill === "hurl") {
      const reach = skill === "chain" ? 1.3 : 1.6, r = skill === "chain" ? 0.85 : 1.35;
      for (let i = 0; i < 2; i++) {
        const f = this.standing(p.x, p.y + 1.2, p.z, r * (1 - i * 0.35), p.facing, hex, sign, life - 0.1);
        f.step = () => { const n = at(); if (!n) return; const d = reach + i * 0.55; f.mesh.position.set(n.x + Math.sin(n.facing) * d, n.y + 1.2, n.z + Math.cos(n.facing) * d); f.mesh.rotation.y = n.facing; };
      }
    }
    if (!ult) return;
    this.onGloom?.(0.8, GLOOM[sign], s + 1.1, p.x, p.z);
    if (skill === "tempest") for (let i = 0; i < 3; i++) this.fx.later(0.1 + i * 0.13, () => this.rune(p.x, p.y + 11 + i * 6, p.z, 5 + i * 3.4, hex, sign, s + 0.9 - i * 0.1));
    if (skill === "colossal") for (let i = 0; i < 3; i++) this.fx.later(0.08 + i * 0.13, () => this.rune(p.x, p.y + 1.6 + i * 2, p.z, 3.4 - i * 0.55, hex, sign, s + 0.35 - i * 0.12));
    if (skill === "riptide") {
      const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
      this.standing(p.x - fx * 6.5, p.y + 4.5, p.z - fz * 6.5, 6.5, p.facing, hex, sign, s + 0.7);
      this.fx.later(0.16, () => this.standing(p.x - fx * 5, p.y + 4.5, p.z - fz * 5, 4, p.facing, "#bfeeff", sign, s + 0.45));
    }
  }

  // --- Great powers: gather ----------------------------------------------------------

  private body(skill: GreatKind): Body {
    if (skill === "peak") { const rock = this.copy(this.mountain); rock.scaling.setAll(0.01); return { skill, rock, shape: null, size: 0.1 }; }
    const shape = this.fx.shapes.spawn(skill === "spear" ? "spear" : "orb", 0, -500, 0, { hex: skill === "spear" ? "#6fc4ff" : "#4fc0f5", life: 12 });
    return { skill, shape, rock: null, size: 0.1 };
  }

  gather(id: string, skill: GreatKind, at: At) {
    this.drop(id);
    this.held.set(id, { ...this.body(skill), id, at, t: 0, opened: 0, runes: [], acc: 0 });
  }

  /** Lost hold of it: it comes apart in the hands. */
  drop(id: string) {
    const h = this.held.get(id);
    if (!h) return;
    this.held.delete(id);
    const p = h.at();
    if (p) this.fx.particles.burst({ x: p.x, y: p.y + 3, z: p.z, count: 26, hex: SKILL_HEX[h.skill], shape: "puff", speed: 4, size: 0.5, life: 0.8, gravity: 6, alpha: 0.5 });
    this.end(h);
    for (const r of h.runes) this.close(r);
  }

  private end(b: Body) {
    if (b.shape) this.fx.shapes.stop(b.shape);
    b.rock?.dispose();
    b.shape = null; b.rock = null;
  }

  private place(b: Body, pos: Vector3, size: number) {
    b.size = size;
    const n = b.shape?.mesh ?? b.rock;
    if (!n) return;
    n.position.copyFrom(pos);
    if (b.skill === "spear") n.scaling.set(size * 2.4, size * 2.4, size);
    else n.scaling.setAll(size);
  }

  /** Where a held power hangs, `g` of the way to full. */
  private hang(skill: GreatKind, p: { x: number; y: number; z: number; facing: number }, g: number, t: number): [Vector3, number] {
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing), swell = 1 + 0.03 * Math.sin(t * 9);
    if (skill === "spear") { const l = (1.8 + 4.6 * g) * swell; return [new Vector3(p.x + fz * 0.45 + fx * l * 0.2, p.y + 2.5 + l * 0.24, p.z - fx * 0.45 + fz * l * 0.2), l]; }
    const size = (skill === "moon" ? 0.4 + 1.5 * g : 0.5 + 1.45 * g) * swell;
    return [new Vector3(p.x, p.y + 2.9 + size * (skill === "moon" ? 1 : 1.2) + Math.sin(t * 2.4) * 0.08, p.z), size];
  }

  private hold(h: Held, dt: number) {
    const p = h.at();
    h.t += dt;
    if (!p || h.t > GREAT.hold + 1.5) { this.drop(h.id); return; }
    const g = out(h.t / GREAT.gather * 0.55) / out(0.55), full = Math.min(1, g), hex = SKILL_HEX[h.skill], sign = SIGNS[h.skill]!, fx = this.fx;
    const [pos, size] = this.hang(h.skill, p, full, h.t);
    this.place(h, pos, size);
    if (h.skill === "spear") h.shape!.mesh.rotation.set(-0.82 + Math.sin(h.t * 31) * 0.008 * full, p.facing - 0.35, h.t * 5);
    if (h.rock) h.rock.rotation.set(Math.sin(h.t * 0.9) * 0.08, h.t * 0.35, Math.cos(h.t * 1.1) * 0.06);
    // Circles open one after another, marking how far it's come.
    const due = 1 + Math.floor(Math.min(1, h.t / GREAT.gather) * 3 + 1e-6);
    while (h.opened < due) {
      const i = h.opened++;
      h.runes.push(this.rune(p.x, p.y + 0.12, p.z, 1, i % 2 ? "#ffffff" : hex, sign, GREAT.hold + 3));
      this.onGloom?.(0.3 + 0.16 * i, GLOOM[sign], GREAT.hold, p.x, p.z);
      if (i === 3) {
        fx.dome(pos.x, pos.y, pos.z, h.skill === "spear" ? 1.6 : size + 0.5, hex, 0.35, 1);
        fx.wave(p.x, p.y, p.z, 5, hex, 0.5);
        this.onFull?.(h.id, p.x, p.y + 2, p.z);
      }
    }
    h.runes.forEach((r, i) => {
      // One at the feet, one round the power itself, wider ones on the ground once it's strong.
      const wide = [2.2, h.skill === "spear" ? 1.3 : size * 1.75, 3.6, 5.2][i] * (0.8 + 0.2 * out(r.t * 2.5));
      r.mesh.scaling.set(wide, 1, wide);
      if (i !== 1) { r.mesh.position.set(p.x, p.y + 0.12 + i * 0.02, p.z); return; }
      r.mesh.position.set(pos.x, h.skill === "spear" ? pos.y : pos.y - size * (h.skill === "moon" ? 0.2 : 0.5), pos.z);
      if (h.skill === "spear") r.mesh.rotation.set(Math.PI / 2 - 0.82, p.facing - 0.35, 0);
    });
    h.acc += dt * (40 + 50 * full);
    for (; h.acc > 1; h.acc--) this.feed(h, p, pos, size, full, hex);
  }

  /** What streams into a power while it's held. */
  private feed(h: Held, p: { x: number; y: number; z: number; facing: number }, pos: Vector3, size: number, g: number, hex: string) {
    const fx = this.fx, a = Math.random() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    if (h.skill === "spear") {
      const s = (Math.random() - 0.5) * size, x = pos.x + Math.sin(p.facing) * s, z = pos.z + Math.cos(p.facing) * s, y = pos.y + 0.1 * s;
      if (Math.random() < 0.3) { const l = 0.5 + 1.6 * g; fx.strike([x, y, z, x + ca * l, y + (Math.random() - 0.4) * l * 1.4, z + sa * l], hex); }
      else fx.particles.line(x + ca * 0.5, y + (Math.random() - 0.5), z + sa * 0.5, x + ca * (1.6 + g), y + (Math.random() - 0.2) * 3, z + sa * (1.6 + g), Math.random() < 0.4 ? "#ffffff" : hex, 0.035, 0.1, 0.7);
      if (g > 0.7 && Math.random() < 0.02) fx.skyStrike(p.x + ca * 7, p.y, p.z + sa * 7, hex);
    } else if (h.skill === "moon") {
      // Threads of water climb from the ground and wind onto it.
      const r = 2.2 + Math.random() * 2.4;
      fx.particles.burst({ x: p.x + ca * r, y: p.y + 0.2, z: p.z + sa * r, count: 1, hex: "#bfeaff", hex2: "#4fc0f5", shape: "streak", dir: norm(-ca * 0.55 - sa * 0.8, 1.25, -sa * 0.55 + ca * 0.8), spread: 0.06, speed: 9 + 3 * g, size: 0.07, life: 0.42, drag: 0.6, stretch: 0.05 });
      if (Math.random() < 0.2) fx.particles.burst({ x: pos.x + ca * size, y: pos.y - size * 0.4, z: pos.z + sa * size, count: 1, hex: "#dff6ff", speed: 0.6, size: 0.11, life: 0.7, gravity: 12 });
    } else {
      if (Math.random() < 0.16) fx.rubble(p.x, p.y, p.z, 1, { radius: 3 + 2 * g, speed: 4.5, size: 0.24, gravity: -5, out: -0.35, life: 0.8 });
      if (Math.random() < 0.3) fx.particles.burst({ x: pos.x + ca * size * 0.7, y: pos.y - size * 0.7, z: pos.z + sa * size * 0.7, count: 1, hex: "#c9b79a", shape: "puff", dir: [0, -1, 0], spread: 0.3, speed: 1.5, size: 0.35, life: 0.8, gravity: 3, alpha: 0.4 });
      if (Math.random() < 0.35) fx.particles.burst({ x: p.x + ca * 2.4, y: p.y + 0.1, z: p.z + sa * 2.4, count: 1, hex: "#ff9b3d", hex2: "#ffe0a0", shape: "streak", dir: [0, 1, 0], spread: 0.08, speed: 11, size: 0.06, life: 0.4, drag: 0.5, stretch: 0.06 });
    }
  }

  // --- Great powers: throw ------------------------------------------------------------

  private throwIt(ev: Extract<Fx, { t: "skill" }>) {
    const skill = ev.skill as GreatKind, k = ev.k ?? 1, h = this.held.get(ev.id);
    const p = { x: ev.x, y: ev.y, z: ev.z, facing: ev.facing };
    const g = clamp((k - GREAT.least) / (1 - GREAT.least)), [from, size] = this.hang(skill, p, g, 0);
    const body: Body = h ?? { ...this.body(skill), size };
    if (h) { this.held.delete(ev.id); for (const r of h.runes) this.close(r); } else this.place(body, from, size);
    const node = body.shape?.mesh ?? body.rock!;
    if (h) from.copyFrom(node.position);
    const to = new Vector3(ev.tx, ev.ty, ev.tz);
    this.flights.push({ skill, shape: body.shape, rock: body.rock, size: h ? h.size : size, from, to, t: 0, r: ev.r, k, landed: false, acc: 0 });
    const hex = SKILL_HEX[skill], sign = SIGNS[skill]!, flight = GREAT_FLIGHT[skill], linger = GREAT_LINGER[skill];
    this.onGloom?.(0.45 + 0.35 * k, GLOOM[sign], flight + linger + 0.35, to.x, to.z);
    this.fx.wave(ev.x, ev.y, ev.z, 3 + 2 * k, hex, 0.4);
    this.fx.star(from.x, from.y, from.z, 0.9 + k, hex, 0.14);
    // Where it's going to land.
    if (skill === "peak") for (let i = 0; i < 2; i++) this.rune(to.x, to.y + 0.13 + i * 0.03, to.z, ev.r * (i ? 0.6 : 1), i ? "#ffffff" : hex, sign, flight + 0.35);
  }

  private fly(f: Flight, dt: number): boolean {
    f.t += dt;
    const dur = GREAT_FLIGHT[f.skill], linger = GREAT_LINGER[f.skill], u = clamp(f.t / dur), fx = this.fx, hex = SKILL_HEX[f.skill];
    const node = f.shape?.mesh ?? f.rock;
    if (!node || f.t > dur + linger + 1) { this.end(f); return false; }
    if (f.skill === "spear") {
      const run = Vector3.Distance(f.from, f.to) || 1;
      if (u < 1) {
        const was = node.position.clone();
        node.position.copyFrom(Vector3.Lerp(f.from, f.to, u * u * 0.4 + u * 0.6));
        node.lookAt(f.to); node.rotation.z = f.t * 30;
        fx.particles.line(was.x, was.y, was.z, node.position.x, node.position.y, node.position.z, hex, 0.5 * f.k + 0.15, 0.3, 0.7);
        fx.particles.line(was.x, was.y, was.z, node.position.x, node.position.y, node.position.z, "#ffffff", 0.16, 0.22);
        return true;
      }
      if (!f.landed) {
        // It stands in the ground where it struck, and the sky starts to answer.
        f.landed = true;
        const d = f.to.subtract(f.from).scale(1 / run), lean = Math.hypot(d.x, d.z) || 1, steep = Math.max(0.9, -d.y * 1.4), tip = f.size * 0.36;
        const dir = new Vector3((d.x / lean) * 0.5, -steep, (d.z / lean) * 0.5).normalize();
        node.position.set(f.to.x - dir.x * tip, f.to.y - dir.y * tip, f.to.z - dir.z * tip);
        node.lookAt(node.position.add(dir));
        fx.crack(f.to.x, f.to.y, f.to.z, 2.6, hex, 1.4);
        fx.star(f.to.x, f.to.y + 0.8, f.to.z, 1.6, hex, 0.18);
        fx.rubble(f.to.x, f.to.y, f.to.z, 7, { radius: 0.6, speed: 8, size: 0.22 });
        fx.wave(f.to.x, f.to.y, f.to.z, 4, hex, 0.45);
        this.rune(f.to.x, f.to.y + 0.13, f.to.z, f.r, hex, 1, linger + 0.3);
        for (let i = 0; i < 4; i++) fx.later(i * 0.12, () => this.rune(f.to.x, f.to.y + 9 + i * 5.5, f.to.z, f.r * (0.45 + i * 0.22), i % 2 ? "#ffffff" : hex, 1, linger - i * 0.12 + 0.35));
      }
      node.rotation.z += dt * 9;
      f.acc += dt * 34;
      for (; f.acc > 1; f.acc--) {
        const a = Math.random() * 6.28, r = Math.random() * f.r * 0.7;
        if (Math.random() < 0.5) fx.strike([node.position.x, node.position.y + f.size * 0.3, node.position.z, f.to.x + Math.cos(a) * r, f.to.y + 0.1, f.to.z + Math.sin(a) * r], hex);
        else fx.particles.line(f.to.x + Math.cos(a) * r, f.to.y, f.to.z + Math.sin(a) * r, f.to.x + Math.cos(a) * r, f.to.y + 4 + Math.random() * 9, f.to.z + Math.sin(a) * r, hex, 0.04, 0.22, 0.6);
      }
      return true;
    }
    if (f.skill === "moon") {
      const home = f.to.add(new Vector3(0, 1.3 + f.r * 0.3, 0));
      if (u < 1) {
        node.position.copyFrom(Vector3.Lerp(f.from, home, u));
        node.position.y += Math.sin(u * Math.PI) * 2.2;
        if (Math.random() < dt * 60) fx.particles.burst({ x: node.position.x, y: node.position.y, z: node.position.z, count: 3, hex: "#bfeaff", shape: "puff", speed: 2, radius: f.size * 0.6, size: 0.4, life: 0.6, gravity: 8, alpha: 0.5 });
        return true;
      }
      const v = clamp((f.t - dur) / linger), hold = f.r * 0.28;
      if (!f.landed) {
        f.landed = true;
        fx.splash(f.to.x, f.to.y, f.to.z, f.r * 0.5);
        fx.shapes.spawn("vortex", f.to.x, f.to.y + 0.18, f.to.z, { hex: "#4fc0f5", life: linger + 0.2 }).mesh.scaling.set(f.r, 1, f.r);
        this.rune(f.to.x, f.to.y + 0.3, f.to.z, f.r * 1.05, "#8fdcff", 2, 1.3);
        const belt = this.rune(home.x, home.y, home.z, 1, hex, 2, linger + 0.2);
        belt.step = () => { const s = node.scaling.x * 1.8; belt.mesh.scaling.set(s, 1, s); belt.mesh.rotation.set(0.35, 0, 0.2); };
      }
      // It swells as it drinks, then clenches just before it bursts.
      const s = mix(f.size, hold, out(v * 2.2)) * (v > 0.88 ? 1 - (v - 0.88) * 4.6 : 1 + 0.035 * Math.sin(f.t * 14));
      node.position.copyFrom(home); node.position.y += Math.sin(f.t * 3) * 0.12;
      node.scaling.setAll(Math.max(0.1, s));
      f.acc += dt * 95;
      for (; f.acc > 1; f.acc--) {
        const a = Math.random() * 6.28, d = f.r * (0.55 + Math.random() * 0.45), ca = Math.cos(a), sa = Math.sin(a);
        fx.particles.burst({ x: f.to.x + ca * d, y: f.to.y + 0.3 + Math.random() * 0.8, z: f.to.z + sa * d, count: 1, hex: "#bfeaff", hex2: "#ffffff", shape: "streak", dir: norm(-ca - sa * 0.9, 0.42, -sa + ca * 0.9), spread: 0.05, speed: f.r * 1.9, size: 0.08, life: 0.5, drag: 0.4, stretch: 0.05 });
      }
      return true;
    }
    // The mountaintop goes up out of reach, turns over, and comes down like a door slamming.
    const top = new Vector3(mix(f.from.x, f.to.x, 0.55), Math.max(f.from.y, f.to.y) + 11, mix(f.from.z, f.to.z, 0.55));
    const w = u < 0.45 ? out(u / 0.45) * 0.5 : 0.5 + 0.5 * ((u - 0.45) / 0.55) ** 2.4;
    const grown = f.size * mix(1, 1.35 + 0.25 * f.k, w), q = 1 - w, end = new Vector3(f.to.x, f.to.y + grown * 0.35, f.to.z);
    if (u >= 1) { // lands at `climax`; until that arrives it simply stands there
      node.position.copyFrom(end); node.scaling.setAll(grown);
      return true;
    }
    node.position.set(q * q * f.from.x + 2 * q * w * top.x + w * w * end.x, q * q * f.from.y + 2 * q * w * top.y + w * w * end.y, q * q * f.from.z + 2 * q * w * top.z + w * w * end.z);
    node.scaling.setAll(grown);
    node.rotation.x = 0.5 * Math.sin(w * Math.PI); node.rotation.z = 0.35 * Math.sin(w * Math.PI);
    if (u > 0.45) {
      f.acc += dt * 130;
      for (; f.acc > 1; f.acc--) {
        const a = Math.random() * 6.28, x = node.position.x + Math.cos(a) * grown * 0.9, z = node.position.z + Math.sin(a) * grown * 0.9, y = node.position.y - grown * 0.3;
        fx.particles.line(x, y, z, x, y + 4 + Math.random() * 4, z, Math.random() < 0.4 ? "#ffe0a0" : hex, 0.09, 0.2, 0.75);
        if (Math.random() < 0.3) fx.particles.burst({ x, y, z, count: 1, hex: "#ff9b3d", hex2: "#ff6a1f", speed: 2, size: 0.9, life: 0.3, alpha: 0.7 });
      }
    }
    return true;
  }

  // --- Powers on one key press ----------------------------------------------------------

  cast(ev: Extract<Fx, { t: "skill" }>) {
    const { x, y, z, facing } = ev, fx = this.fx, dx = Math.sin(facing), dz = Math.cos(facing);
    if (isGreat(ev.skill)) { this.throwIt(ev); return; }
    if (ev.skill === "cutter") {
      // A blade of sea, with the water it tears up standing behind it.
      const life = CUTTER.reach / CUTTER.speed, blades: ShapeFx[] = [];
      for (const [hex, size, back, power] of [["#3fb4f2", 6.6, 0, 2], ["#e9fbff", 7.1, -0.5, 1], ["#1f86c9", 5.8, 1, 2]] as const) {
        const f = fx.shapes.spawn("slash", x, y, z, { hex, life: life + 0.22, power });
        f.mesh.rotation.set(-0.3 - back * 0.06, facing, 0.07 * (back + 0.6)); // leaning back, so it shows its face to whoever threw it
        f.mesh.scaling.set(size, size, size);
        f.step = () => { const d = Math.min(CUTTER.reach, f.t * CUTTER.speed) - size - back + 1.4; f.mesh.position.set(x + dx * d, y - 0.7 - back * 0.25, z + dz * d); f.mesh.scaling.setAll(size * (0.75 + 0.25 * out(f.t * 5))); };
        f.step(0, 0);
        blades.push(f);
      }
      const wall = fx.shapes.spawn("swell", x, y - 1.1, z, { hex: "#4fc0f5", life: life + 0.25 });
      wall.mesh.rotation.y = facing;
      wall.step = (k, dt) => {
        const d = Math.min(CUTTER.reach, wall.t * CUTTER.speed) - 1.2;
        wall.mesh.position.set(x + dx * d, y - 1.1, z + dz * d);
        wall.mesh.scaling.set(6, 3 * Math.sin(Math.min(1, k * 1.15) * Math.PI) + 0.05, 2.4);
        for (let i = 0; i < dt * 130; i++) {
          const s = (Math.random() - 0.5) * 11;
          fx.particles.burst({ x: x + dx * d + dz * s, y: y - 0.8, z: z + dz * d - dx * s, count: 1, hex: "#eefaff", hex2: "#bfeaff", shape: Math.random() < 0.5 ? "puff" : "streak", dir: norm(dx * 0.6, 1, dz * 0.6), spread: 0.4, speed: 8, size: 0.24, grow: 2, life: 0.55, gravity: 15, alpha: 0.6 });
        }
      };
      const mid = CUTTER.reach * 0.52, gash = fx.shapes.spawn("scar", x + dx * mid, y - 0.9, z + dz * mid, { hex: "#5cc8ff", life: 6, power: Math.random() * 40 });
      gash.mesh.rotation.y = facing; gash.mesh.scaling.set(1.1, 1, CUTTER.reach * 0.55);
      fx.star(x + dx * 1.8, y, z + dz * 1.8, 1.5, "#5cc8ff", 0.16);
      this.onGloom?.(0.35, GLOOM[2], 0.5, x, z);
    } else if (ev.skill === "cyclone") {
      const funnel = fx.shapes.spawn("funnel", x, y, z, { hex: "#bfe6ff", life: CYCLONE.life + 0.2 });
      this.tornadoes.push({ funnel, x, y, z, dx, dz, t: 0, acc: 0 });
      this.rune(x, y + 0.13, z, 4.4, "#9fe4ff", 1, 1.1);
      fx.wave(x, y, z, 6, "#dff6ff", 0.5);
      fx.debris(x, y, z, 3, 18);
      this.onGloom?.(0.42, GLOOM[1], CYCLONE.life, x, z);
    } else if (ev.skill === "grasp") {
      const tx = ev.tx!, ty = ev.ty!, tz = ev.tz!, l = Math.hypot(tx - x, tz - z), nx = l > 0.5 ? (tx - x) / l : dx, nz = l > 0.5 ? (tz - z) / l : dz;
      const root = new TransformNode("fx-hand", this.scene);
      root.scaling.setAll(1.45);
      root.position.set(tx + nx * 1.5, ty - 8, tz + nz * 1.5);
      root.rotation.y = Math.atan2(-nx, -nz);
      this.copy(this.palm, root);
      const fingers: Hand["fingers"] = [[-0.68, 2.72, 1], [-0.24, 2.84, 1.12], [0.22, 2.82, 1.08], [0.66, 2.66, 0.92], [1.05, 1.75, 0.95]].map(([fx0, fy, len], i) => {
        const a = new TransformNode("fx-finger", this.scene), b = new TransformNode("fx-finger", this.scene);
        a.parent = root; a.position.set(fx0, fy, 0.05); a.scaling.setAll(len);
        if (i === 4) a.rotation.z = -0.95;
        this.copy(this.joint, a);
        b.parent = a; b.position.y = 0.85; b.scaling.setAll(0.86);
        this.copy(this.joint, b);
        return [a, b];
      });
      this.hands.push({ root, fingers, t: 0, closed: -1, x: tx, y: ty, z: tz, id: ev.id });
      this.rune(tx, ty + 0.13, tz, GRASP.radius * 1.15, "#ff9b3d", 3, GRASP.hold + 0.35);
      fx.crack(tx, ty, tz, 3.4, "#ff8a2b", 2.4);
      fx.rubble(tx, ty, tz, 18, { radius: 1.6, speed: 11, size: 0.34 });
      fx.debris(tx, ty, tz, 2.4, 8);
      // The ground heaves along the way there.
      for (let i = 1; i < Math.min(9, l / 2); i++) fx.later(0, () => fx.rubble(x + nx * i * 2, y, z + nz * i * 2, 2, { radius: 0.5, speed: 5, size: 0.2 }));
      this.onGloom?.(0.35, GLOOM[3], GRASP.hold, tx, tz);
    }
  }

  // --- The last blow --------------------------------------------------------------------

  climax(ev: Extract<Fx, { t: "climax" }>) {
    const { x, y, z, r, k, skill } = ev, fx = this.fx, hex = SKILL_HEX[skill];
    const scar = (size: number, tint: string, life: number) => fx.shapes.spawn("scar", x, y + 0.09, z, { hex: tint, life, power: Math.random() * 40 }).mesh.scaling.set(size, 1, size);
    const near = (f: Flight) => f.skill === skill && Math.hypot(f.to.x - x, f.to.z - z) < 1;
    if (skill === "spear") {
      for (const f of this.flights.filter(near)) this.end(f);
      this.flights = this.flights.filter((f) => !near(f));
      for (let i = 0; i < 7; i++) { const a = i * 0.9; fx.bolts.push({ pts: [x + Math.cos(a) * 5, y + 42, z + Math.sin(a) * 5, x + Math.cos(a) * 0.9, y + 14, z + Math.sin(a) * 0.9, x, y, z], t: 0.42, next: i * 0.012, hex: i % 3 ? "#8fc4ff" : "#ffffff" }); }
      fx.pillar(x, y, z, r * 0.34, 44, "#8fc4ff", 0.6);
      fx.pillar(x, y, z, r * 0.16, 44, "#ffffff", 0.42);
      fx.dome(x, y, z, r, "#8fc4ff", 0.55, 0.8);
      fx.wave(x, y, z, r * 1.5, "#bfe6ff", 0.8);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28 + 0.2, d = r * 0.8; fx.later(0.07 + i * 0.022, () => fx.skyStrike(x + Math.cos(a) * d, y, z + Math.sin(a) * d, "#a9d8ff")); }
      fx.crack(x, y, z, r * 1.05, hex, 3);
      scar(r * 0.95, "#7fc4ff", 11);
      fx.rubble(x, y, z, 14 + 20 * k, { radius: 1.6, speed: 15, size: 0.4 });
      fx.debris(x, y, z, r * 0.7, 26);
      fx.star(x, y + 1.4, z, 2 + 1.4 * k, "#7fc8ff", 0.24);
    } else if (skill === "moon") {
      const at = this.flights.find(near), c = at?.shape ? at.shape.mesh.position.clone() : new Vector3(x, y + 3, z);
      for (const f of this.flights.filter(near)) this.end(f);
      this.flights = this.flights.filter((f) => !near(f));
      fx.dome(c.x, c.y, c.z, r * 0.85, "#7fe8ff", 0.5, 1);
      fx.dome(x, y, z, r * 1.1, "#5cc8ff", 0.65, 0.55);
      for (let i = 0; i < 3; i++) fx.later(i * 0.11, () => fx.wave(x, y + i * 0.03, z, r * (0.9 + i * 0.35), i % 2 ? "#ffffff" : "#5cc8ff", 0.75));
      fx.pillar(x, y, z, r * 0.3, 15, "#9fe0ff", 0.75);
      fx.splash(x, y, z, r); fx.splash(x, y + 1, z, r * 0.6);
      fx.particles.burst({ x: c.x, y: c.y, z: c.z, count: 90, hex: "#bfeaff", hex2: "#ffffff", shape: "streak", speed: 27, size: 0.11, life: 0.75, gravity: 20, drag: 1 });
      fx.particles.burst({ x: c.x, y: c.y, z: c.z, count: 40, hex: "#eefaff", shape: "puff", speed: 13, size: 0.9, grow: 2, life: 0.9, gravity: 10, alpha: 0.6 });
      // What falls back is gentle: it mends whoever stands in it.
      fx.later(0.35, () => fx.particles.burst({ x, y: y + 5, z, count: 50, hex: "#9ff0d8", hex2: "#e8fff6", shape: "glint", flat: true, radius: r * 0.8, speed: 1, size: 0.24, life: 1.5, gravity: 4 }));
      scar(r * 0.9, "#5cc8ff", 9);
      fx.star(c.x, c.y, c.z, 1.8 + 1.2 * k, "#5cc8ff", 0.22);
    } else if (skill === "peak") {
      const f = this.flights.find(near);
      if (f?.rock) {
        // It stays where it fell for a while, then sinks away.
        const size = f.size * (1.35 + 0.25 * k);
        f.rock.position.set(x, y + size * 0.3, z); f.rock.scaling.setAll(size); f.rock.rotation.set(0.12, f.rock.rotation.y, -0.09);
        this.fallen.push({ rock: f.rock, t: 0, y: f.rock.position.y, size });
        f.rock = null;
        this.flights = this.flights.filter((o) => o !== f);
      }
      fx.crack(x, y, z, r * 1.35, "#ff8a2b", 4);
      scar(r * 1.15, "#ff7a2a", 12);
      fx.dome(x, y, z, r * 1.05, "#ff7b29", 0.5, 0.6);
      for (let i = 0; i < 3; i++) fx.later(i * 0.09, () => fx.wave(x, y, z, r * (0.9 + i * 0.4), i % 2 ? "#ffe0a0" : "#ff9b3d", 0.75));
      fx.spikes(x, y, z, r * 0.95, 11, 1 + 0.8 * k, 1.6);
      fx.later(0.09, () => fx.spikes(x, y, z, r * 1.5, 13, 0.9 + 0.6 * k, 1.4));
      fx.rubble(x, y, z, 22 + 26 * k, { radius: r * 0.6, speed: 18, size: 0.65, life: 1.9 });
      fx.debris(x, y, z, r, 46);
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28; fx.debris(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 1.8, 5); }
      fx.particles.burst({ x, y: y + 1, z, count: 60, hex: "#ff9b3d", hex2: "#ffe0a0", shape: "streak", dir: [0, 1, 0], spread: 0.75, radius: r * 0.5, speed: 24, size: 0.12, life: 0.8, gravity: 20 });
      fx.star(x, y + 1.6, z, 2.2 + 1.6 * k, "#ff9b3d", 0.24);
    } else if (skill === "grasp") {
      const h = this.hands.find((q) => q.closed < 0 && Math.hypot(q.x - x, q.z - z) < 1);
      if (h) h.closed = 0;
      fx.star(x, y + 2.6, z, 1.7, "#ff9b3d", 0.16);
      fx.dome(x, y + 1.2, z, 4, "#ff9b3d", 0.35, 0.9);
      fx.wave(x, y, z, r * 1.5, "#ff9b3d", 0.55);
      fx.rubble(x, y + 2, z, 18, { radius: 0.8, speed: 9, size: 0.32 });
      fx.debris(x, y, z, 3.4, 10);
      scar(r * 0.9, "#ff8a2b", 7);
    }
  }

  // --- Frame ------------------------------------------------------------------------------

  update(dt: number) {
    if (dt <= 0) return;
    for (const h of [...this.held.values()]) this.hold(h, dt);
    this.flights = this.flights.filter((f) => this.fly(f, dt));
    this.tornadoes = this.tornadoes.filter((c) => this.spin(c, dt));
    this.hands = this.hands.filter((h) => this.grip(h, dt));
    this.fallen = this.fallen.filter((f) => {
      f.t += dt;
      const go = clamp((f.t - 1.5) / 0.8);
      if (go >= 1) { f.rock.dispose(); return false; }
      f.rock.position.y = f.y - f.size * 1.9 * go * go + (f.t < 0.12 ? Math.sin(f.t * 60) * 0.08 : 0);
      if (go > 0 && Math.random() < dt * 14) this.fx.debris(f.rock.position.x + (Math.random() - 0.5) * f.size * 2, f.y - f.size * 0.3, f.rock.position.z + (Math.random() - 0.5) * f.size * 2, 1.4, 3);
      return true;
    });
  }

  private spin(c: Tornado, dt: number): boolean {
    c.t += dt;
    const k = c.t / CYCLONE.life, fx = this.fx;
    if (k >= 1) return false;
    const far = c.t * CYCLONE.speed, x = c.x + c.dx * far, z = c.z + c.dz * far;
    c.y += (this.groundAt(x, c.y + 3, z) - c.y) * (1 - Math.exp(-14 * dt));
    const grow = out(c.t * 2.4) * (k > 0.86 ? 1 - (k - 0.86) * 4 : 1), wide = 4 * grow;
    c.funnel.mesh.position.set(x, c.y - 0.1, z);
    c.funnel.mesh.scaling.set(wide, 8 * grow, wide);
    c.acc += dt * 95;
    for (; c.acc > 1; c.acc--) {
      const up = Math.random(), a = Math.random() * 6.28, d = wide * (0.3 + 0.8 * up ** 1.5), ca = Math.cos(a), sa = Math.sin(a), kind = Math.random();
      if (kind < 0.45) fx.particles.burst({ x: x + ca * d, y: c.y + up * 7.5 * grow, z: z + sa * d, count: 1, hex: "#dff6ff", hex2: "#9fc8e6", shape: "streak", dir: norm(-sa * 14 + c.dx * 5, 4, ca * 14 + c.dz * 5), spread: 0.04, speed: 15, size: 0.09, life: 0.3, drag: 0.4, stretch: 0.06 });
      else if (kind < 0.8) fx.particles.burst({ x: x + ca * wide * 0.5, y: c.y + 0.2, z: z + sa * wide * 0.5, count: 1, hex: "#c9b79a", hex2: "#8f8068", shape: "puff", dir: norm(-sa * 6 + ca * 2, 2.6, ca * 6 + sa * 2), spread: 0.15, speed: 7, size: 0.65, grow: 2, life: 0.8, drag: 1.4, alpha: 0.45 });
      else if (kind < 0.87) fx.rubble(x, c.y, z, 1, { radius: wide * 0.6, speed: 9, size: 0.24, gravity: 6, out: 0.2, life: 0.9 });
      else if (kind < 0.95) fx.strike([x, c.y + 7 * grow, z, x + ca * wide * 0.7, c.y + 0.2, z + sa * wide * 0.7], "#9fe4ff");
    }
    return true;
  }

  private grip(h: Hand, dt: number): boolean {
    h.t += dt;
    if (h.closed >= 0) h.closed += dt;
    else if (h.t > GRASP.hold + 0.5) h.closed = 0; // word of the crush never came
    const rise = out(h.t / 0.2), shut = h.closed < 0 ? 0 : clamp(h.closed / 0.07), go = clamp((h.closed - 0.5) / 0.55);
    if (go >= 1) { h.root.dispose(false); return false; }
    const over = 1 + 0.12 * Math.sin(clamp(h.t / 0.34) * Math.PI);
    h.root.position.y = h.y - 0.7 - 6.8 * (1 - rise * over) - 7.5 * go * go + (h.closed < 0 ? 0 : -0.5 * shut);
    // Open as it breaks through, closing round the prey, then a fist.
    const curl = h.closed < 0 ? mix(-0.45, 0.62, clamp((h.t - 0.14) / 0.45)) + Math.sin(h.t * 60) * 0.018 : mix(0.62, 1.42, shut);
    h.fingers.forEach(([a, b], i) => {
      const c = curl * (i === 4 ? 0.8 : 1) + (i === 4 ? 0 : (i - 1.5) * 0.03);
      a.rotation.x = c; b.rotation.x = c * 1.15 + 0.12;
      if (i === 4) a.rotation.z = -0.95 + 0.75 * clamp(curl);
    });
    if (Math.random() < dt * 26) this.fx.rubble(h.x, h.y + 2 * rise, h.z, 1, { radius: 1.3, speed: 2, size: 0.18 });
    if (go > 0 && Math.random() < dt * 20) this.fx.debris(h.root.position.x, h.y, h.root.position.z, 1.6, 4);
    return true;
  }

  /** Draw one of everything out of sight (see ShapePool.warm). */
  warm() {
    for (const m of [this.mountain, this.palm, this.joint]) {
      const c = this.copy(m);
      c.position.y = -500; c.alwaysSelectAsActiveMesh = true;
      this.fallen.push({ rock: c, t: 2.1, y: -500, size: 0.1 });
    }
  }

  clear() {
    for (const h of this.held.values()) this.end(h);
    for (const f of this.flights) this.end(f);
    for (const h of this.hands) h.root.dispose(false);
    for (const f of this.fallen) f.rock.dispose();
    this.held.clear(); this.flights = []; this.hands = []; this.fallen = []; this.tornadoes = [];
  }
}

function norm(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
