import type { Scene } from "@babylonjs/core/scene.js";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { ART, ECHOES, GATES, LEVIATHAN, VOLLEY, type ClassArtKind, type Fx } from "@worlds-edge/shared";
import type { Arts, At } from "./arts.ts";
import type { Effects } from "./effects.ts";
import { Quiver, Serpent, Spirit, along, loadSpirits, type Hues, type Models } from "./spirits.ts";

type Cast = Extract<Fx, { t: "skill" }>;
type Climax = Extract<Fx, { t: "climax" }>;

export const CLASS_ART_HEX: Record<ClassArtKind, string> = { echoes: "#ff5d8f", volley: "#c8ff5a", gates: "#ffd98a", leviathan: "#2fe6b0" };
const HUES: Record<"leviathan" | "gates" | "volley", Hues> = {
  leviathan: { hide: "#0c4a47", bone: "#dfe6c8", glow: "#3affc0" },
  gates: { hide: "#5a3a20", bone: "#5d6470", glow: "#ffd070" },
  volley: { hide: "#5f7a2a", bone: "#eef6d8", glow: "#d2ff66" },
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out = (t: number) => 1 - (1 - clamp(t)) ** 3;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const spring = (t: number) => { const k = clamp(t); return 1 - Math.cos(k * Math.PI * 2.5) * (1 - k) ** 2.2; };

/** A copy of a fighter as they stand this instant, sent somewhere of its own. */
export interface Echo {
  from: Vector3; to: Vector3; facing: number; scale: number;
  /** Seconds to get there, and to live. */
  dash: number; life: number; hex: string;
}

/**
 * The four arts that belong to a weapon: Five Echoes, Falling Sky, Closing
 * Gates and Old Leviathan. The same three beats as the forbidden arts, whose
 * tools they borrow (see arts.ts).
 */
export class ClassArts {
  private models: Models | null = null;
  private gates = new Map<string, [Spirit, Spirit]>();
  /** Copies of the caster, drawn by whoever owns the rigs. */
  onEcho: ((id: string, echo: Echo) => void) | null = null;

  constructor(private arts: Arts, private fx: Effects, private scene: Scene, private graded: boolean, private plenty: number) {
    void loadSpirits().then((m) => { this.models = m; this.spare(m); }).catch((err) => console.warn("What the class arts call up couldn't be loaded:", err));
  }

  /** Draw one of each out of sight, so the first real one doesn't stutter. */
  private spare(m: Models) {
    const low = new Vector3(0, -500, 0), quiver = new Quiver(this.scene, m, 4, HUES.volley, this.graded), gate = new Spirit(this.scene, m, "gate", HUES.gates, this.graded), arrow = new Spirit(this.scene, m, "arrow", HUES.volley, this.graded);
    const snake = new Serpent(this.scene, m, [0, 6, 12, 18].map((x) => new Vector3(x, -500 + x, 0)), 1, HUES.leviathan, this.graded);
    gate.root.position.copyFrom(low); arrow.root.position.copyFrom(low);
    for (let i = 0; i < 4; i++) quiver.put(i, i, -500, 0, Quaternion.Identity(), 1);
    quiver.draw();
    let frames = 0;
    this.arts.act("", "gates", () => ++frames < 40, () => {
      gate.dispose(); snake.dispose();
      // These two stay, unseen: when the last thing using a shader goes, the shader goes with it.
      quiver.mesh.setEnabled(false); arrow.root.setEnabled(false);
    });
  }

  windUp(id: string, skill: ClassArtKind, s: number, at: At) {
    const fx = this.fx, p = at()!, hex = CLASS_ART_HEX[skill];
    if (skill === "echoes") {
      // They peel away from you, two to a side and one behind, and stand waiting.
      for (let i = 0; i < 4; i++) fx.later(s * (0.3 + i * 0.12), () => {
        const n = at(); if (!n) return;
        const side = (i % 2 ? 1 : -1) * (1.2 + 0.5 * i), here = new Vector3(n.x, n.y, n.z), c = Math.cos(n.facing), si = Math.sin(n.facing);
        this.onEcho?.(id, { from: here, to: here.add(new Vector3(c * side - si * 0.7, 0, -si * side - c * 0.7)), facing: n.facing, scale: 1, dash: 0.12, life: 0.55, hex });
      });
      fx.later(s * 0.55, () => { const n = at(); if (n) this.glint(n.x + Math.sin(n.facing) * 0.9, n.y + 1.75, n.z + Math.cos(n.facing) * 0.9, 2.4); });
    } else if (skill === "volley") {
      let acc = 0;
      this.arts.act(id, skill, (t, dt) => {
        const n = at(); if (!n) return false;
        // Light runs up into the arrowhead.
        const u = clamp(t / s), x = n.x + Math.sin(n.facing) * 0.6, z = n.z + Math.cos(n.facing) * 0.6, y = n.y + 2.4;
        for (acc += dt * 90 * this.plenty; acc > 1; acc--) { const a = Math.random() * 6.283, d = 2.6 * (1 - u * 0.5); fx.particles.line(x + Math.cos(a) * d * 0.4, mix(n.y, y, 0.5), z + Math.sin(a) * d * 0.4, x + Math.cos(a) * d, n.y + Math.random() * 0.6, z + Math.sin(a) * d, Math.random() < 0.3 ? "#ffffff" : hex, 0.05, 0.12, 0.8); }
        return t < s;
      });
      fx.later(s * 0.82, () => { const n = at(); if (n) this.glint(n.x + Math.sin(n.facing) * 0.6, n.y + 2.7, n.z + Math.cos(n.facing) * 0.6, 2.8); });
    } else if (skill === "gates") {
      fx.crack(p.x, p.y, p.z, 2.6, hex, 1.4);
      this.arts.act(id, skill, (t, dt) => { const n = at(); if (n && Math.random() < dt * 26) fx.rubble(n.x, n.y, n.z, 1, { radius: 2.2, speed: 3, size: 0.2, gravity: -6, out: 0, life: 0.5 }); return t < s; });
    } else {
      // Water gathers round the point of the spear and runs in circles at their feet.
      fx.shapes.spawn("vortex", p.x, p.y + 0.14, p.z, { hex, life: s + 0.4, step: undefined }).mesh.scaling.set(3.6, 1, 3.6);
      let acc = 0;
      this.arts.act(id, skill, (t, dt) => {
        const n = at(); if (!n) return false;
        for (acc += dt * 70 * this.plenty; acc > 1; acc--) { const a = Math.random() * 6.283, d = 3.4 - 2.2 * clamp(t / s); fx.particles.burst({ x: n.x + Math.cos(a) * d, y: n.y + 0.15, z: n.z + Math.sin(a) * d, count: 1, hex, hex2: "#dffff2", dir: [-Math.sin(a), 0.7, Math.cos(a)], spread: 0.15, speed: 6, size: 0.17, life: 0.5, gravity: 7 }); }
        return t < s;
      });
    }
  }

  cast(ev: Cast, to: Vector3) {
    const skill = ev.skill as ClassArtKind;
    if (skill === "echoes") this.dance(ev, to);
    else if (skill === "volley") this.rain(ev, to);
    else if (skill === "gates") this.raise(ev, to);
    else this.call(ev, to);
  }

  climax(ev: Climax) {
    if (ev.skill === "echoes") this.last(ev);
    else if (ev.skill === "volley") this.mast(ev);
    else if (ev.skill === "gates") this.slam(ev);
    else this.bite(ev);
  }

  private glint(x: number, y: number, z: number, size: number, hex = "#ffffff") { this.fx.particles.burst({ x, y, z, count: 1, hex, shape: "glint", speed: 0, size, life: 0.2 }); }

  /** A long thin cut through a point, seen from wherever you stand: `lean` turns it on the screen. */
  private line(x: number, y: number, z: number, lean: number, half: number, wide: number, life: number, hex: string) {
    const eye = this.fx.eye, f = this.fx.shapes.spawn("cut", x, y, z, { hex, life, power: life / 0.05 });
    f.mesh.rotation.set(0, Math.atan2(x - eye.x, z - eye.z), lean);
    f.step = (k) => f.mesh.scaling.set(half * (0.75 + 0.25 * out(k * 4)), wide * (1 - k) ** 1.6 + 0.03, 1);
    f.step(0, 0);
  }

  // --- Five Echoes ------------------------------------------------------------------------------------

  private dance(ev: Cast, to: Vector3) {
    const fx = this.fx, hex = CLASS_ART_HEX.echoes, home = Math.atan2(ev.x - to.x, ev.z - to.z), leans = [0.35, -0.5, 0.95, 0.02, -1.15];
    this.arts.rune(to.x, to.y + 0.13, to.z, ev.r, hex, 2, ART.echoes.lead + 0.1);
    ECHOES.cuts.forEach((when, i) => {
      const dash = 0.13, from = home + i * 2.513 + 0.4, dx = Math.sin(from), dz = Math.cos(from);
      fx.later(Math.max(0, when - dash * 0.55), () => {
        const a = new Vector3(to.x + dx * 6.4, to.y, to.z + dz * 6.4), b = new Vector3(to.x - dx * 4.6, to.y, to.z - dz * 4.6);
        this.onEcho?.(ev.id, { from: a, to: b, facing: Math.atan2(-dx, -dz), scale: 1.12, dash, life: 0.62, hex: i % 2 ? "#ffd0dc" : hex });
        for (let n = 0; n < 5; n++) { const s = (n - 2) * 0.3; fx.particles.line(a.x + dz * s, to.y + 0.5 + n * 0.32, a.z - dx * s, b.x + dz * s, to.y + 0.5 + n * 0.32, b.z - dx * s, n % 2 ? "#ffffff" : hex, 0.07, 0.2, 0.8); }
        fx.debris(a.x, to.y, a.z, 0.8, 4);
      });
      fx.later(when, () => {
        this.line(to.x, to.y + 1.5, to.z, leans[i], 5.2 + i * 0.5, 1.3, 0.34, i % 2 ? "#ffffff" : hex);
        const arc = fx.shapes.spawn("slash", to.x, to.y + 1.2 + (i % 3) * 0.3, to.z, { hex, life: 0.24, power: 2 });
        arc.mesh.rotation.set(0, from + Math.PI, leans[i]); arc.mesh.scaling.set(i % 2 ? -3.4 : 3.4, 3.4, 3.4);
        fx.particles.burst({ x: to.x, y: to.y + 1.4, z: to.z, count: 12, hex, hex2: "#ffffff", shape: "streak", dir: [-dx, 0.35, -dz], spread: 0.3, speed: 20, size: 0.07, life: 0.32 });
        this.arts.onBeat?.("echoes", ev.id, to.x, to.y + 1.2, to.z, 0.16 + i * 0.05);
      });
    });
    // Everything stops; petals of light hang in the air; and you are over them.
    fx.later(0.78, () => fx.particles.burst({ x: to.x, y: to.y + 1.8, z: to.z, count: 46 * this.plenty, hex, hex2: "#ffe3ea", shape: "glint", radius: 3, speed: 0.8, size: 0.3, life: 0.9, drag: 1, gravity: 0.6 }));
    const lead = ART.echoes.lead, side = new Vector3(Math.sin(home), 0, Math.cos(home));
    fx.later(lead - 0.42, () => this.onEcho?.(ev.id, { from: to.add(new Vector3(side.x * 1.2, 2.2, side.z * 1.2)), to: to.add(new Vector3(side.x * 0.6, 3.7, side.z * 0.6)), facing: home + Math.PI, scale: 2.1, dash: 0.34, life: 0.36, hex }));
    fx.later(lead - 0.09, () => { for (let n = -2; n <= 2; n++) fx.particles.line(to.x + side.x * 3.6 + n * 0.5, to.y + 9, to.z + side.z * 3.6, to.x + side.x * 1.6 + n * 0.5, to.y + 1, to.z + side.z * 1.6, n % 2 ? hex : "#ffffff", 0.22, 0.16); });
  }

  private last({ id, x, y, z, r }: Climax) {
    const fx = this.fx, hex = CLASS_ART_HEX.echoes, eye = fx.eye, yaw = Math.atan2(x - eye.x, z - eye.z), dx = Math.sin(yaw), dz = Math.cos(yaw), at = new Vector3(x - dx * 2.6, y, z - dz * 2.6);
    this.onEcho?.(id, { from: at, to: at, facing: yaw, scale: 2.1, dash: 0.01, life: 0.8, hex });
    this.line(x, y + 3, z, Math.PI / 2 - 0.06, 14, 3.4, 0.6, "#ffffff");
    // Every cut opens again at once.
    [0.35, -0.5, 0.95, 0.02, -1.15].forEach((lean, i) => fx.later(0.07 + i * 0.028, () => this.line(x, y + 1.6, z, lean, 7 + i, 1.7, 0.4, i % 2 ? "#ffd0dc" : hex)));
    const split = fx.shapes.spawn("scar", x, y + 0.09, z, { hex, life: 9, power: Math.random() * 40 }); split.mesh.rotation.y = yaw; split.mesh.scaling.set(0.8, 1, r * 1.7);
    // The ground parts to either side of the blade.
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const k = i - 1.5; fx.later(i * 0.018, () => { fx.debris(x + dx * k * 1.5 + dz * s * 0.5, y, z + dz * k * 1.5 - dx * s * 0.5, 0.8, 4); fx.particles.burst({ x: x + dx * k * 1.5, y: y + 0.3, z: z + dz * k * 1.5, count: 8 * this.plenty, hex, hex2: "#ffffff", shape: "streak", dir: [dz * s * 0.75, 0.75, -dx * s * 0.75], spread: 0.22, speed: 21, size: 0.09, life: 0.5, gravity: 16 }); }); }
    fx.wave(x, y, z, r * 1.5, hex, 0.6); fx.later(0.08, () => fx.wave(x, y, z, r * 1.9, "#ffffff", 0.6));
    fx.rubble(x, y, z, 24, { radius: r * 0.4, speed: 14, size: 0.5, life: 1.6 }); fx.crack(x, y, z, r * 1.1, hex, 3);
    fx.dome(x, y + 1.4, z, r * 0.7, hex, 0.34, 0.8); fx.star(x, y + 2, z, 3.4, hex, 0.2);
    fx.particles.burst({ x, y: y + 2, z, count: 60 * this.plenty, hex, hex2: "#ffe3ea", shape: "glint", speed: 9, size: 0.36, life: 1.1, drag: 2, gravity: 1.5 });
  }

  // --- Falling Sky ------------------------------------------------------------------------------------------

  private rain(ev: Cast, to: Vector3) {
    const fx = this.fx, hex = CLASS_ART_HEX.volley, lead = ART.volley.lead, dx = Math.sin(ev.facing), dz = Math.cos(ev.facing), top = 12.5, sky = new Vector3(to.x, to.y + top, to.z);
    // One arrow, almost straight up.
    const bow = new Vector3(ev.x + dx * 0.7, ev.y + 2.5, ev.z + dz * 0.7), high = new Vector3(mix(ev.x, to.x, 0.55), to.y + top + 12, mix(ev.z, to.z, 0.55));
    fx.particles.line(bow.x, bow.y, bow.z, high.x, high.y, high.z, hex, 0.5, 0.4); fx.particles.line(bow.x, bow.y, bow.z, high.x, high.y, high.z, "#ffffff", 0.16, 0.5);
    fx.star(bow.x, bow.y, bow.z, 1.7, hex, 0.16); fx.wave(ev.x, ev.y, ev.z, 4.5, hex, 0.5); fx.debris(ev.x, ev.y, ev.z, 1.6, 10);
    fx.particles.burst({ x: bow.x, y: bow.y, z: bow.z, count: 16, hex, hex2: "#ffffff", shape: "streak", dir: [dx * 0.3, 1, dz * 0.3], spread: 0.35, speed: 22, size: 0.07, life: 0.3 });
    // The clouds open.
    fx.later(0.34, () => {
      fx.star(sky.x, sky.y, sky.z, 3.6, hex, 0.22);
      for (const [r, d, sign] of [[1.35, 0, 1], [0.85, 0.08, 3], [0.45, 0.16, 2]] as const) fx.later(d, () => this.arts.rune(sky.x, sky.y - d * 14, sky.z, ev.r * r, d ? "#eaffb8" : hex, sign, lead - 0.3 - d));
    });
    this.arts.rune(to.x, to.y + 0.13, to.z, ev.r, hex, 1, lead + 0.1);
    if (!this.models) return;
    const count = Math.round(64 * Math.min(1, this.plenty)), quiver = new Quiver(this.scene, this.models, count, HUES.volley, this.graded), fly = 0.17;
    const arrows = Array.from({ length: count }, (_, i) => {
      const a = i * 2.4 + Math.random() * 0.6, d = ev.r * Math.sqrt((i * 0.618) % 1), x = to.x + Math.cos(a) * d, z = to.z + Math.sin(a) * d, y = this.arts.groundAt(x, to.y + 3, z);
      const from = new Vector3(sky.x + (x - sky.x) * 0.55 - dx * 3, sky.y, sky.z + (z - sky.z) * 0.55 - dz * 3), end = new Vector3(x, y - 0.25, z), dir = end.subtract(from).normalize();
      return { from, end, dir, turn: along(dir), start: VOLLEY.first - fly + (VOLLEY.until - VOLLEY.first) * (i / count) ** 0.85, long: 1.9 + Math.random() * 0.9, down: false };
    });
    const great = new Spirit(this.scene, this.models, "arrow", HUES.volley, this.graded), slant = new Vector3(dx * 0.22, -1, dz * 0.22).normalize();
    great.root.rotationQuaternion = along(slant); great.root.scaling.setAll(0.01);
    let beat = 0;
    this.arts.act(`${ev.id}!`, "volley", (t) => {
      quiver.paint.light(fx.eye, this.arts.sun, this.arts.time); great.paint.light(fx.eye, this.arts.sun, this.arts.time);
      const leave = clamp((t - lead - 0.02) / 0.35);
      quiver.paint.set(leave, 0.25 * clamp(1 - Math.abs(t - 1.3)));
      arrows.forEach((a, i) => {
        const k = (t - a.start) / fly;
        if (k <= 0) { quiver.hide(i); return; }
        const u = Math.min(1, k), p = Vector3.Lerp(a.from, a.end, u);
        // They quiver where they stand.
        quiver.put(i, p.x, p.y, p.z, k > 1 && k < 4 ? a.turn.multiply(Quaternion.RotationAxis(Vector3.RightReadOnly, 0.09 * Math.sin(t * 90 + i) * Math.exp(-(k - 1) * 1.4))) : a.turn, a.long);
        if (u < 1 || a.down) return;
        a.down = true;
        const b = a.end.subtract(a.dir.scale(11));
        fx.particles.line(b.x, b.y, b.z, a.end.x, a.end.y, a.end.z, i % 3 ? hex : "#ffffff", 0.14, 0.16);
        if (i % 2) fx.debris(a.end.x, a.end.y + 0.25, a.end.z, 0.5, 2); else fx.particles.burst({ x: a.end.x, y: a.end.y + 0.4, z: a.end.z, count: 4, hex, hex2: "#ffffff", shape: "streak", dir: [0, 1, 0], spread: 0.5, speed: 8, size: 0.06, life: 0.25 });
        if (i % 9 === 0) fx.wave(a.end.x, a.end.y + 0.25, a.end.z, 1.8, hex, 0.3);
      });
      quiver.draw();
      if (t > VOLLEY.first && t < VOLLEY.until && t > beat) { beat = Math.max(t, VOLLEY.first) + 0.15; this.arts.onBeat?.("volley", ev.id, to.x, to.y, to.z, 0.13); }
      // The last one leans out of the clouds, stops, and drops.
      const peep = clamp((t - lead + 0.75) / 0.45), fall = clamp((t - lead + 0.13) / 0.13), from = to.subtract(slant.scale(top + 9)), hang = Vector3.Lerp(from, to.subtract(slant.scale(top - 2.5)), spring(peep)), tip = Vector3.Lerp(hang, to.add(slant.scale(1.6)), fall ** 1.7);
      great.root.scaling.setAll(Math.max(0.01, 15 * out(peep * 2)));
      great.root.position.copyFrom(tip);
      if (t > lead) great.root.rotationQuaternion!.copyFrom(along(slant)).multiplyInPlace(Quaternion.RotationAxis(Vector3.RightReadOnly, 0.045 * Math.sin((t - lead) * 62) * Math.exp(-(t - lead) * 6)));
      great.paint.set(clamp((t - lead - 0.7) / 0.5), t > lead ? 0.9 * Math.exp(-(t - lead) * 5) : 0.35 * peep);
      return t < lead + 1.2;
    }, () => { quiver.dispose(); great.dispose(); });
  }

  private mast({ x, y, z, r }: Climax) {
    const fx = this.fx, hex = CLASS_ART_HEX.volley;
    fx.pillar(x, y, z, r * 0.36, 30, hex, 0.55); fx.pillar(x, y, z, r * 0.14, 34, "#ffffff", 0.32);
    fx.dome(x, y + 0.6, z, r * 0.95, hex, 0.45, 0.6); fx.star(x, y + 1.4, z, 4, hex, 0.22);
    for (let i = 0; i < 3; i++) fx.later(i * 0.08, () => fx.wave(x, y, z, r * (1.05 + i * 0.4), i % 2 ? "#ffffff" : hex, 0.7));
    // The clouds are blown out in a ring, and everything standing in the ground is thrown clear.
    fx.later(0.05, () => { const f = fx.shapes.spawn("wave", x, y + 12.5, z, { hex: "#f4ffd8", life: 0.8 }); f.mesh.scaling.set(r * 2.4, 1, r * 2.4); });
    fx.particles.burst({ x, y: y + 0.4, z, count: 80 * this.plenty, hex, hex2: "#ffffff", shape: "streak", flat: true, speed: 30, size: 0.1, life: 0.5, drag: 1.6 });
    fx.particles.burst({ x, y: y + 0.5, z, count: 50 * this.plenty, hex, hex2: "#f4ffd8", shape: "glint", dir: [0, 1, 0], spread: 0.5, speed: 17, size: 0.32, life: 1, gravity: 14 });
    fx.spikes(x, y, z, r * 0.55, 11, 1.15, 1.1); fx.later(0.07, () => fx.spikes(x, y, z, r * 0.95, 14, 0.9, 0.9));
    fx.rubble(x, y, z, 32, { radius: r * 0.5, speed: 17, size: 0.55, life: 1.7 }); fx.debris(x, y, z, r, 34);
    fx.crack(x, y, z, r * 1.4, hex, 4); this.arts.scar(x, y, z, r * 0.9, hex, 10);
  }

  // --- Closing Gates -----------------------------------------------------------------------------------------------

  private raise(ev: Cast, to: Vector3) {
    const fx = this.fx, hex = CLASS_ART_HEX.gates, lead = ART.gates.lead, facing = Math.atan2(to.x - ev.x, to.z - ev.z), rx = Math.cos(facing), rz = -Math.sin(facing), scale = 1.12, wide = 3.55 * scale;
    this.arts.rune(to.x, to.y + 0.13, to.z, ev.r, hex, 3, lead + 0.1);
    for (const s of [-1, 1]) {
      const x = to.x + rx * wide * s, z = to.z + rz * wide * s;
      fx.crack(x, to.y, z, 3.6, hex, 3); fx.rubble(x, to.y, z, 13, { radius: 1.6, speed: 12, size: 0.5, life: 1.3 }); fx.debris(x, to.y, z, 2.4, 14); fx.wave(x, to.y, z, 4.5, hex, 0.45);
    }
    this.arts.onBeat?.("gates", ev.id, to.x, to.y, to.z, 0.45);
    if (!this.models) return;
    const pair = [-1, 1].map((s) => { const g = new Spirit(this.scene, this.models!, "gate", HUES.gates, this.graded); g.root.scaling.set(scale * s, scale, scale); return g; }) as [Spirit, Spirit];
    this.gates.set(ev.id, pair);
    let acc = 0, shut = false;
    this.arts.act(`${ev.id}!`, "gates", (t, dt) => {
      const up = spring(t / GATES.rise), strain = clamp((t - GATES.rise) / (lead - GATES.rise - 0.1)), swing = clamp((t - lead + 0.12) / 0.12) ** 2.6, after = t - lead;
      // Wide open; forced wider, shaking; and home, with one hard bounce.
      const open = mix(1.12 + 0.3 * strain ** 0.6 + 0.012 * Math.sin(t * 88) * strain, 0, swing) + (after > 0 ? 0.1 * Math.abs(Math.sin(after * 17)) * Math.exp(-after * 9) : 0), leave = clamp((after - 0.55) / 0.55);
      pair.forEach((g, i) => {
        const s = i ? 1 : -1, post = wide, a = open * s;
        // They turn about the post at the back; the model hangs from its front edge.
        const px = to.x + rx * post * s, pz = to.z + rz * post * s, ex = -s * post;
        const yaw = facing + a, ox = Math.cos(yaw) * ex, oz = -Math.sin(yaw) * ex;
        g.root.position.set(px + ox, to.y - 9.4 * (1 - up) - 1.5 * leave, pz + oz);
        g.root.rotation.y = yaw;
        g.paint.light(fx.eye, this.arts.sun, this.arts.time);
        g.paint.set(leave, after > 0 ? 0.85 * Math.exp(-after * 6) : 0.12 * strain);
      });
      if (t < lead - 0.1) for (acc += dt * (26 + 60 * strain) * this.plenty; acc > 1; acc--) {
        // What's between them is dragged to the middle.
        const s = Math.random() < 0.5 ? -1 : 1, d = 1.5 + Math.random() * 4, h = Math.random() * 3.4;
        fx.particles.line(to.x + rx * s * d * 0.45, to.y + h, to.z + rz * s * d * 0.45, to.x + rx * s * d, to.y + h, to.z + rz * s * d, Math.random() < 0.3 ? "#ffffff" : hex, 0.05, 0.12, 0.7);
        if (Math.random() < 0.2) fx.debris(to.x + rx * s * wide, to.y, to.z + rz * s * wide, 1.2, 1);
      }
      if (!shut && swing > 0.2) { shut = true; for (const s of [-1, 1]) for (let n = 0; n < 5; n++) fx.particles.line(to.x + rx * s * 5, to.y + 0.8 + n * 1.3, to.z + rz * s * 5, to.x + rx * s * 0.5, to.y + 0.8 + n * 1.3, to.z + rz * s * 0.5, "#fff1c9", 0.16, 0.12); }
      return t < lead + 1.12;
    }, () => { pair.forEach((g) => g.dispose()); if (this.gates.get(ev.id) === pair) this.gates.delete(ev.id); });
  }

  private slam({ x, y, z, r }: Climax) {
    const fx = this.fx, hex = CLASS_ART_HEX.gates, eye = fx.eye, yaw = Math.atan2(x - eye.x, z - eye.z), rx = Math.cos(yaw), rz = -Math.sin(yaw), fxx = Math.sin(yaw), fz = Math.cos(yaw);
    // Light and air are squeezed out through the crack, up it and both ways along it.
    this.line(x - fxx * 0.7, y + 4, z - fz * 0.7, Math.PI / 2, 7.5, 2.6, 0.5, "#fff6dc");
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) fx.particles.burst({ x, y: y + 0.6 + i * 0.85, z, count: 6 * this.plenty, hex: i % 2 ? hex : "#ffffff", hex2: "#fff1c9", shape: "streak", dir: [-fxx * 0.9 + rx * s * 0.4, 0.2, -fz * 0.9 + rz * s * 0.4], spread: 0.22, speed: 24, size: 0.09, life: 0.42 });
    const ring = this.arts.rune(x - fxx * 0.8, y + 4.8, z - fz * 0.8, 3.2, hex, 2, 0.42); ring.mesh.rotation.set(Math.PI / 2, yaw, 0); ring.step = (k) => { const w = 1.6 + 1.5 * out(k * 2); ring.mesh.scaling.set(w, 1, w); };
    for (let i = 0; i < 3; i++) fx.later(i * 0.08, () => fx.wave(x, y, z, r * (1.15 + i * 0.45), i % 2 ? "#ffffff" : hex, 0.7));
    fx.dome(x, y + 1.5, z, r * 0.9, hex, 0.4, 0.8); fx.star(x - fxx, y + 3, z - fz, 3.8, hex, 0.22);
    fx.crack(x, y, z, r * 1.45, hex, 4); this.arts.scar(x, y, z, r * 0.8, hex, 9);
    fx.rubble(x, y, z, 30, { radius: r * 0.5, speed: 16, size: 0.6, life: 1.7 }); fx.debris(x, y, z, r, 40);
    for (const s of [-1, 1]) fx.later(0.05, () => { fx.spikes(x + rx * s * 3.8, y, z + rz * s * 3.8, 1.6, 6, 1.1, 1); });
  }

  // --- Old Leviathan ----------------------------------------------------------------------------------------------------

  private call(ev: Cast, to: Vector3) {
    const fx = this.fx, hex = CLASS_ART_HEX.leviathan, lead = ART.leviathan.lead, facing = Math.atan2(to.x - ev.x, to.z - ev.z), dx = Math.sin(facing), dz = Math.cos(facing), rx = dz, rz = -dx, far = Math.hypot(to.x - ev.x, to.z - ev.z);
    // Out of the ground beside them, up across the view, over the top, and straight down on the target.
    const at = (along_: number, side: number, up: number) => new Vector3(ev.x + dx * along_ + rx * side, to.y + up, ev.z + dz * along_ + rz * side), near = Math.max(far, 9);
    const mouth = at(1.5, 3.4, 0), floor = this.arts.groundAt(mouth.x, ev.y + 3, mouth.z);
    const bends = [new Vector3(mouth.x - dx * 1.5, floor - 7, mouth.z - dz * 1.5), new Vector3(mouth.x, floor - 1, mouth.z), new Vector3(...at(near * 0.3, 4.6, 5.6).asArray() as [number, number, number]), at(near * 0.72, 1.4, 9.7), at(near + 3.6, -3.4, 11.2), at(near + 3.2, -3.2, 9.6)];
    bends[5] = new Vector3(mix(bends[4].x, to.x, 0.72), to.y + 9.8, mix(bends[4].z, to.z, 0.72));
    bends.push(to.add(new Vector3(0, 5.5, 0)), to.add(new Vector3(0, -2, 0)), to.add(new Vector3(-dx * 1.5, -16, -dz * 1.5)), to.add(new Vector3(-dx * 3, -34, -dz * 3)));
    this.burstOut(mouth.x, floor, mouth.z, 3.6, hex);
    this.arts.rune(to.x, to.y + 0.13, to.z, ev.r, hex, 2, lead + 0.1); this.arts.rune(mouth.x, floor + 0.14, mouth.z, 4, hex, 2, 1.1);
    this.arts.onBeat?.("leviathan", ev.id, mouth.x, floor, mouth.z, 0.5);
    if (!this.models) return;
    const size = 1.25, snake = new Serpent(this.scene, this.models, bends, size, HUES.leviathan, this.graded);
    const bite = snake.nearest(to) - 1.6 * size, begin = 5.5; let acc = 0, was = begin;
    this.arts.act(`${ev.id}!`, "leviathan", (t, dt) => {
      // Fast out of the ground, slower and slower to the top, a look down, and then all of it at once.
      const u = t / lead, h = u < 0.66 ? 0.7 * out(u / 0.66) ** 0.86 : u < 0.8 ? 0.7 + 0.045 * ((u - 0.66) / 0.14) : u < 1 ? 0.745 + 0.255 * ((u - 0.8) / 0.2) ** 2.3 : 1;
      const s = u < 1 ? begin + (bite - begin) * h : bite + (t - lead) * 44, open = u < 0.6 ? 0.18 + 0.1 * Math.sin(t * 9) : u < 1 ? mix(0.2, 0.95, out((u - 0.6) / 0.25)) : 0.05;
      snake.pose(Math.min(s, snake.length - 0.5), open, t);
      snake.paint.light(fx.eye, this.arts.sun, this.arts.time);
      snake.paint.set(clamp((t - lead - LEVIATHAN.through) / 0.3), u > 0.8 && u < 1 ? 0.3 * (u - 0.8) * 5 : u >= 1 ? 0.4 * Math.exp(-(t - lead) * 5) : 0.3 * Math.exp(-t * 6));
      const q = snake.head;
      for (acc += dt * (40 + Math.min(60, Math.abs(s - was) * 60)) * this.plenty; acc > 1; acc--) {
        // Water streams off it all along its length.
        const [p, d] = snake.spot(Math.max(0.5, s - Math.random() * 18)), a = Math.random() * 6.283;
        if (p.y > to.y - 0.5) fx.particles.burst({ x: p.x + Math.cos(a) * size, y: p.y + Math.sin(a) * size, z: p.z + Math.sin(a) * size, count: 1, hex, hex2: "#e6fff6", dir: [-d.x, -0.2, -d.z], spread: 0.4, speed: 3, size: 0.2, life: 0.7, gravity: 12 });
      }
      if (u > 0.8 && u < 1) for (let i = 0; i < 3; i++) fx.particles.line(q.x + (Math.random() - 0.5) * 3, q.y + 1, q.z + (Math.random() - 0.5) * 3, q.x + (Math.random() - 0.5) * 3, q.y + 6, q.z + (Math.random() - 0.5) * 3, i ? hex : "#ffffff", 0.08, 0.14, 0.8);
      was = s;
      return t < lead + LEVIATHAN.through + 0.34;
    }, () => snake.dispose());
  }

  /** Water and stone thrown up where something that size goes through the ground. */
  private burstOut(x: number, y: number, z: number, r: number, hex: string) {
    const fx = this.fx;
    fx.splash(x, y, z, r); fx.wave(x, y, z, r * 1.7, hex, 0.55); fx.crack(x, y, z, r * 1.2, hex, 3);
    fx.rubble(x, y, z, 14, { radius: r * 0.5, speed: 13, size: 0.5, life: 1.4 }); fx.debris(x, y, z, r, 14);
    fx.particles.burst({ x, y: y + 0.3, z, count: 60 * this.plenty, hex, hex2: "#e6fff6", dir: [0, 1, 0], spread: 0.32, speed: 17, size: 0.3, radius: r * 0.4, life: 0.9, gravity: 20 });
  }

  private bite({ x, y, z, r }: Climax) {
    const fx = this.fx, hex = CLASS_ART_HEX.leviathan;
    this.burstOut(x, y, z, r * 0.8, hex);
    // A crown of water stands up round it and falls.
    fx.pillar(x, y, z, r * 0.62, 11, hex, 0.8); fx.pillar(x, y, z, r * 0.36, 16, "#dffff2", 0.5);
    for (let i = 0; i < 9; i++) { const a = i * 0.698; fx.later(0.02 + (i % 3) * 0.03, () => fx.particles.burst({ x: x + Math.cos(a) * r * 0.5, y: y + 0.2, z: z + Math.sin(a) * r * 0.5, count: 12 * this.plenty, hex: i % 2 ? "#dffff2" : hex, hex2: "#ffffff", shape: "streak", dir: [Math.cos(a) * 0.55, 0.85, Math.sin(a) * 0.55], spread: 0.13, speed: 23, size: 0.13, life: 0.75, gravity: 24 })); }
    for (let i = 0; i < 3; i++) fx.later(i * 0.09, () => fx.wave(x, y, z, r * (1.15 + i * 0.45), i % 2 ? "#ffffff" : hex, 0.8));
    // And its whole length goes on pouring in after its head.
    for (let i = 1; i < 5; i++) fx.later(i * 0.12, () => { fx.splash(x, y, z, r * 0.45); fx.particles.burst({ x, y: y + 0.4, z, count: 18 * this.plenty, hex, hex2: "#e6fff6", dir: [0, 1, 0], spread: 0.45, speed: 13, size: 0.26, life: 0.7, gravity: 20 }); });
    fx.shapes.spawn("vortex", x, y + 0.15, z, { hex, life: 1.5 }).mesh.scaling.set(r, 1, r);
    fx.dome(x, y + 1, z, r * 0.9, hex, 0.42, 0.7); fx.star(x, y + 2, z, 4, hex, 0.22);
    fx.crack(x, y, z, r * 1.4, hex, 4); this.arts.scar(x, y, z, r, hex, 11);
    fx.rubble(x, y, z, 28, { radius: r * 0.6, speed: 17, size: 0.6, life: 1.8 }); fx.debris(x, y, z, r, 30);
  }

  clear() { this.gates.clear(); }
}
