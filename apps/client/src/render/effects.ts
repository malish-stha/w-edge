import type { Scene } from "@babylonjs/core/scene.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh.js";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { COLOSSUS, boulderFlight, isArt, type Fx, type PingKind, type SkillFxKind } from "@worlds-edge/shared";
import { mat, type FlightFxEvent, type SwingEvent } from "./character.ts";
import { Particles } from "./particles.ts";
import { ShapePool, type ShapeFx } from "./fx-shapes.ts";
import { Sculpt } from "./sculpt.ts";
import { Spectacle, isGreat } from "./spectacle.ts";
import { ART_HEX, Arts } from "./arts.ts";

export type RingKind = Extract<Fx, { t: "ring" }>["kind"];
const RING_COLORS: Record<RingKind, string> = {
  impact: "#fff1d8", tide: "#5cc8ff", titan: "#ff9b3d", shrine: "#ffd36b", telegraph: "#ff4a36", revive: "#9fe8a8",
};
const PING_COLORS: Record<PingKind, string> = {
  ping: "#7fe8ff", weak: "#ffd36b", revive: "#9fe8a8", target: "#ff7a6b", rally: "#ffd36b",
};
const MANTLE_HEX: Record<string, string> = { storm: "#9fe4ff", tide: "#5cc8ff", titan: "#ffb347" };
const DUST = "#c9b79a", DUST_DARK = "#8f8068", SPRAY = "#eefaff";

/** How long each attack's warning lasts before the blow, by the size of its ring. */
function warningTime(r: number) {
  if (r === COLOSSUS.slam.radius) return COLOSSUS.slam.telegraph;
  if (r === COLOSSUS.sweep.radius) return COLOSSUS.sweep.telegraph;
  return r >= 3.5 ? 1.0 : 0.7;
}

interface Marker { node: TransformNode; t: number; life: number; spin: boolean }
interface Projectile {
  node: TransformNode;
  from: Vector3; to: Vector3;
  t: number; life: number; arc: number;
  spin: boolean;
  /** Leaves this trail behind. */
  trail: (x: number, y: number, z: number, px: number, py: number, pz: number) => void;
  onArrive?: () => void;
}
interface Rocks { node: TransformNode; t: number; life: number }
/** A lump of ground in the air. */
interface Chunk { mesh: InstancedMesh; vx: number; vy: number; vz: number; g: number; floor: number; size: number; t: number; life: number }
/** A power move winding up, following whoever is making it. */
interface Charge { skill: SkillFxKind | "finisher"; t: number; s: number; at: () => { x: number; y: number; z: number; facing: number } | undefined; acc: number }
export const SKILL_HEX: Record<SkillFxKind, string> = {
  undertow: "#5cc8ff", riptide: "#5cc8ff", surge: "#7fe8ff", surface: "#7fe8ff",
  chain: "#8fdcff", static: "#9fe4ff", tempest: "#a9d8ff", updraft: "#dff6ff",
  cutter: "#5cc8ff", moon: "#5cc8ff", cyclone: "#bfe6ff", spear: "#7fc4ff", grasp: "#ff9b3d", peak: "#ff9b3d",
  slam: "#ff9b3d", hurl: "#ff9b3d", leap: "#ffb347", colossal: "#ff8a2b",
  riposte: "#ffd36b", breakwater: "#7fe8ff",
  ...ART_HEX,
};

/**
 * Everything that flashes, flies or bursts: weapon crescents, hits, shockwaves,
 * mantle skills, arrows, dust and spray. Light and dust come from one particle
 * mesh (particles.ts); the big shapes are pooled shader meshes (fx-shapes.ts).
 */
export class Effects {
  readonly particles: Particles;
  shapes: ShapePool;
  /** Circles of signs, and the powers that take their time. */
  readonly spectacle: Spectacle;
  /** The forbidden arts. */
  readonly arts: Arts;
  private markers: Marker[] = [];
  private projectiles: Projectile[] = [];
  private rocks: Rocks[] = [];
  private chunks: Chunk[] = [];
  private idleChunks: InstancedMesh[] = [];
  private chunkShape: Mesh;
  private charges: Charge[] = [];
  /** The sea each riptide has raised so far, by who raised it. */
  private swells = new Map<string, ShapeFx>();
  private rally: { x: number; y: number; z: number; halo: ShapeFx } | null = null;
  /** Lightning that keeps re-striking for a moment. */
  bolts: Array<{ pts: number[]; t: number; next: number; hex: string }> = [];
  private beams: Array<{ x: number; y: number; z: number; h: number; hex: string; t: number }> = [];

  constructor(private scene: Scene, private camera: TargetCamera, quality: "low" | "medium" | "high") {
    const graded = quality !== "low";
    this.particles = new Particles(scene, quality === "low" ? 420 : quality === "medium" ? 1000 : 1700, quality === "low" ? 0.5 : quality === "medium" ? 1 : 1.35, graded);
    this.shapes = new ShapePool(scene, graded);
    this.shapes.warm();
    this.chunkShape = this.lump();
    this.spectacle = new Spectacle(this, scene);
    this.spectacle.warm();
    this.arts = new Arts(this, scene, quality);
    this.rubble(0, -500, 0, 2, { radius: 0, speed: 0, size: 0.1, life: 0.5 }); // ready the shader, as above
    for (const c of this.chunks) c.mesh.alwaysSelectAsActiveMesh = true;
    this.spikes(0, -500, 0, 1, 1, 0.1, 0.5);
    this.rocks[0].node.scaling.y = 0.5;
    for (const m of this.rocks[0].node.getChildMeshes()) m.alwaysSelectAsActiveMesh = true;
  }

  // --- Building blocks ------------------------------------------------------

  /** Where the camera is. */
  get eye(): Vector3 { return this.camera.position; }

  wave(x: number, y: number, z: number, r: number, hex: string, life: number) {
    this.shapes.spawn("wave", x, y + 0.14, z, { hex, life }).mesh.scaling.set(r, 1, r);
  }

  dome(x: number, y: number, z: number, r: number, hex: string, life: number, squash = 0.7) {
    const fx: ShapeFx = this.shapes.spawn("dome", x, y, z, { hex, life });
    fx.step = (k) => { const s = r * (0.25 + 0.75 * (1 - (1 - k) ** 3)); fx.mesh.scaling.set(s, s * squash, s); };
    fx.step(0, 0);
  }

  pillar(x: number, y: number, z: number, r: number, height: number, hex: string, life: number) {
    const fx: ShapeFx = this.shapes.spawn("pillar", x, y, z, { hex, life });
    fx.step = (k) => {
      const h = height * Math.min(1, 0.25 + k * 4), w = r * (0.8 + k * 0.5);
      fx.mesh.scaling.set(w, h, w);
      fx.mesh.position.y = y + h / 2;
    };
    fx.step(0, 0);
  }

  /** A ring of motes whirling in (or up and out) around a point. */
  private whirl(x: number, y: number, z: number, r: number, hex: string, count: number, lift: number, inward: boolean) {
    for (let i = 0; i < count * this.particles.density; i++) {
      const a = Math.random() * 6.28, d = r * (0.5 + Math.random() * 0.5), ca = Math.cos(a), sa = Math.sin(a);
      const spin = 8 + r, pull = inward ? -d * 1.9 : d * 0.5;
      this.particles.burst({
        x: x + ca * d, y: y + Math.random() * 1.6, z: z + sa * d, count: 1 / this.particles.density, hex, hex2: "#ffffff", shape: "streak",
        dir: norm(-sa * spin + ca * pull, lift * (0.6 + Math.random() * 0.8), ca * spin + sa * pull), spread: 0.05,
        speed: Math.hypot(spin, pull, lift), size: 0.09, life: 0.6, drag: 1.4, stretch: 0.05,
      });
    }
  }

  debris(x: number, y: number, z: number, r: number, count: number, hex = DUST) {
    this.particles.burst({ x, y: y + 0.2, z, count, hex, hex2: DUST_DARK, shape: "puff", flat: true, radius: r * 0.4, speed: r * 2.2, size: 0.55 + r * 0.06, grow: 2.6, life: 0.95, drag: 3, alpha: 0.5 });
    this.particles.burst({ x, y: y + 0.3, z, count: count * 0.8, hex: DUST_DARK, hex2: "#5d5344", shape: "glow", glow: 0, dir: [0, 1, 0], spread: 0.75, radius: r * 0.4, speed: 6 + r, size: 0.14, grow: 0.7, life: 0.9, gravity: 20, drag: 0.4 });
  }

  /** Shards of rock that punch up through the ground and sink away. */
  spikes(x: number, y: number, z: number, radius: number, count: number, scale: number, life: number) {
    const node = new TransformNode("fx-rocks", this.scene);
    node.position.set(x, y, z);
    const s = new Sculpt();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5, tall = scale * (1.3 + Math.random() * 1.1);
      s.spike(Math.cos(a) * radius * 0.7, -0.3, Math.sin(a) * radius * 0.7, Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55, tall, 0.34 * scale, i % 2 ? "#8a6d54" : "#a5866a");
    }
    const mesh = s.build("fx-rocks", this.scene, node);
    mesh.isPickable = false;
    this.rocks.push({ node, t: 0, life });
  }

  private lump(): Mesh {
    const s = new Sculpt();
    s.ball(0, 0, 0, 0.5, 0.4, 0.46, "#8a6d54", 5, [0.65, 1.2]);
    s.ball(0.2, 0.12, 0.1, 0.3, 0.28, 0.3, "#a5866a", 4, [0.75, 1.1]);
    const mesh = s.build("fx-chunk", this.scene, null);
    mesh.setEnabled(false);
    return mesh;
  }

  /** Lumps of earth thrown up from (x, y, z). Negative `gravity` floats them instead. */
  rubble(x: number, y: number, z: number, count: number, o: { radius: number; speed: number; size: number; life?: number; gravity?: number; out?: number }) {
    for (let i = 0; i < count * Math.min(1, this.particles.density) && this.chunks.length < 70; i++) {
      const mesh = this.idleChunks.pop() ?? this.chunkShape.createInstance("fx-chunk");
      const a = Math.random() * 6.28, d = o.radius * (0.4 + Math.random() * 0.6), v = o.speed * (0.5 + Math.random() * 0.7), out = o.out ?? 0.55;
      mesh.isPickable = false;
      mesh.setEnabled(true);
      mesh.position.set(x + Math.cos(a) * d, y + 0.1, z + Math.sin(a) * d);
      mesh.rotation.set(a, a * 2, a * 3);
      this.chunks.push({ mesh, vx: Math.cos(a) * v * out, vy: v, vz: Math.sin(a) * v * out, g: o.gravity ?? 24, floor: y, size: o.size * (0.4 + Math.random() * 0.9), t: 0, life: (o.life ?? 1.3) * (0.7 + Math.random() * 0.5) });
    }
  }

  /** Broken ground that glows, cools and is gone. */
  crack(x: number, y: number, z: number, r: number, hex: string, life = 2.6) {
    this.shapes.spawn("crack", x, y + 0.1, z, { hex, life, power: Math.random() * 40 }).mesh.scaling.set(r, 1, r);
  }

  /** Ground that stays burnt, long after the fight has moved on. */
  scar(x: number, y: number, z: number, r: number, hex: string, life: number) {
    this.shapes.spawn("scar", x, y + 0.09, z, { hex, life, power: Math.random() * 40 }).mesh.scaling.set(r, 1, r);
  }

  /** The inked star of a heavy blow. */
  star(x: number, y: number, z: number, size: number, hex: string, life = 0.2) {
    // Toward the camera, so it clears the body it struck but not a hero standing in front.
    const c = this.camera.position, l = Math.hypot(c.x - x, c.y - y, c.z - z) || 1, near = Math.min(0.9, l * 0.2);
    this.shapes.spawn("burst", x + ((c.x - x) / l) * near, y + ((c.y - y) / l) * near, z + ((c.z - z) / l) * near, { hex, life, power: 2 + Math.floor(Math.random() * 40) }).mesh.scaling.setAll(size);
    this.particles.burst({ x, y, z, count: 10 + size * 5, hex, hex2: "#ffffff", shape: "streak", speed: 13 + size * 6, size: 0.06 + size * 0.022, life: 0.34, drag: 3, stretch: 0.05 });
  }

  skyStrike(x: number, y: number, z: number, hex: string) {
    this.bolts.push({ pts: [x + (Math.random() - 0.5) * 8, y + 30, z + (Math.random() - 0.5) * 8, x, y, z], t: 0.2, next: 0, hex });
    this.particles.burst({ x, y: y + 0.2, z, count: 12, hex, hex2: "#ffffff", shape: "streak", dir: [0, 1, 0], spread: 0.8, speed: 13, size: 0.06, life: 0.4, gravity: 14 });
    this.particles.burst({ x, y: y + 0.4, z, count: 1, hex, speed: 0, size: 2.4, life: 0.2 });
    this.crack(x, y, z, 1.7, hex, 1.4);
  }

  /** Someone gathers a power move that lands in `s` seconds. */
  charge(id: string, skill: Charge["skill"], s: number, at: Charge["at"]) {
    if (isArt(skill)) { this.arts.windUp(id, skill, s, at); return; }
    const p = at();
    this.charges.push({ skill, t: 0, s, at, acc: 0 });
    if (!p) return;
    if (skill !== "finisher") this.spectacle.open(skill, s, at);
    if (skill === "riptide") {
      const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
      const swell: ShapeFx = this.shapes.spawn("swell", p.x - fx * 5, p.y - 0.4, p.z - fz * 5, { hex: "#4fc0f5", life: s + 1.2 });
      swell.mesh.rotation.y = p.facing;
      swell.step = () => { const k = Math.min(1, swell.t / s), h = 1 - (1 - k) ** 2; swell.mesh.scaling.set(11 * (0.7 + 0.3 * h), 0.4 + 6.6 * h, 6); };
      swell.step(0, 0);
      this.swells.set(id, swell);
    }
    if (skill === "slam" || skill === "leap") this.debris(p.x, p.y, p.z, 1.6, 8);
    if (skill === "hurl" || skill === "colossal") this.debris(p.x, p.y, p.z, 2, 10);
    if (skill === "colossal") this.crack(p.x, p.y, p.z, 3.4, "#ff9b3d", 1.4);
  }

  /** What the air does while a charge builds. */
  private gather(c: Charge, dt: number) {
    const p = c.at();
    if (!p || (c.skill !== "finisher" && isGreat(c.skill))) return; // a great power has already been gathered
    const k = Math.min(1, c.t / c.s), hex = c.skill === "finisher" ? "#fff1c9" : SKILL_HEX[c.skill];
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing), sx = fz, sz = -fx;
    const big = c.skill === "tempest" || c.skill === "riptide" || c.skill === "colossal";
    // Where the power collects: the hands, wherever this move holds them.
    const [side, up, ahead] = ({
      chain: [0.55, 1.35, -0.2], surge: [0.45, 1, -0.35], slam: [0, 3.4 * Math.min(1, k * 2), 0], hurl: [0, 0.6 + 2 * k, 0.4], static: [0, 1.2, 0.3],
      cutter: [0.9, 1.2, -0.3], cyclone: [0, 1.5, 0], grasp: [0.4, 2.2 * Math.min(1, k * 2), 0.2],
      undertow: [0, 1.3, 1], tempest: [0.2, 2.2 + 1.9 * Math.min(1, k * 2.4), 0], riptide: [0, 1 + 2.2 * k, 0], colossal: [0, 1.15, 0.2], finisher: [0.75, 2.1, 0],
    } as Record<string, [number, number, number]>)[c.skill] ?? [0, 1.2, 0];
    const x = p.x + sx * side + fx * ahead, y = p.y + up, z = p.z + sz * side + fz * ahead;
    this.particles.burst({ x, y, z, count: 1, hex, speed: 0, size: (big ? 0.8 : c.skill === "finisher" ? 0.12 : 0.4) * (0.5 + k * 1.1), life: 0.06, alpha: 0.35 + 0.35 * k });
    c.acc += dt * (big ? 95 : 70) * (0.5 + k);
    for (; c.acc > 1; c.acc--) {
      // Light is drawn in from all around, straight to the point.
      const a = Math.random() * 6.28, u = Math.random() * 1.6 - 0.6, r = (big ? 4.2 : 2.3) * (0.7 + Math.random() * 0.5), q = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = Math.cos(a) * q, dz = Math.sin(a) * q;
      this.particles.line(x + dx * r * 0.45, y + u * r * 0.45, z + dz * r * 0.45, x + dx * r, y + u * r, z + dz * r, Math.random() < 0.3 ? "#ffffff" : hex, 0.045, 0.1, 0.75);
      if (c.skill === "colossal" || c.skill === "slam" || c.skill === "hurl" || c.skill === "grasp") { if (Math.random() < 0.28) this.rubble(p.x, p.y, p.z, 1, { radius: big ? 3.6 : 1.8, speed: 2.2, size: 0.16, gravity: -7, out: 0, life: 0.55 }); }
      else if ((c.skill === "tempest" || c.skill === "static" || c.skill === "chain") && Math.random() < 0.2) {
        const e = Math.random() * 6.28, l = 0.7 + Math.random() * (big ? 2.4 : 1);
        this.strike([x, y, z, x + Math.cos(e) * l, y + (Math.random() - 0.6) * l, z + Math.sin(e) * l], hex);
      }
    }
    if (c.skill === "tempest" && c.t > 0.2 && Math.random() < dt * 16) {
      const a = Math.random() * 6.28, r = 5 + Math.random() * 6;
      this.skyStrike(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r, "#8fc4ff");
    }
    if (c.skill === "colossal" && Math.random() < dt * 30) this.particles.burst({ x: p.x, y: p.y + 0.2, z: p.z, count: 2, hex: "#ff9b3d", hex2: "#ffe0a0", shape: "streak", dir: [0, 1, 0], spread: 0.12, radius: 2.2, speed: 16, size: 0.09, life: 0.4, drag: 0.5, stretch: 0.07 });
    if ((c.skill === "riptide" || c.skill === "undertow") && Math.random() < dt * 30) this.splash(p.x - fx * (big ? 4 : 0) + sx * (Math.random() - 0.5) * (big ? 14 : 2), p.y, p.z - fz * (big ? 4 : 0) + sz * (Math.random() - 0.5) * (big ? 14 : 2), big ? 1.4 : 0.6);
  }

  private beam(a: Vector3, b: Vector3, width: number, hex: string, life: number) {
    this.particles.line(a.x, a.y, a.z, b.x, b.y, b.z, hex, width, life, 0.8);
    this.particles.line(a.x, a.y, a.z, b.x, b.y, b.z, "#ffffff", width * 0.4, life * 0.8);
    const n = Math.min(26, Vector3.Distance(a, b) * 1.6);
    for (let i = 0; i < n; i++) {
      const p = Vector3.Lerp(a, b, Math.random());
      this.particles.burst({ x: p.x, y: p.y, z: p.z, count: 1, hex, hex2: "#ffffff", speed: 2.5, size: 0.12, life: 0.5 });
    }
  }

  // --- Hits -------------------------------------------------------------------

  /** A blow lands on a monster. */
  /** `cut`: the way the blade was going, when it was a blade. */
  hit(x: number, y: number, z: number, o: { weak?: boolean; blocked?: boolean; broke?: boolean; heavy?: boolean; cut?: { x: number; y: number; z: number } | null }) {
    const p = this.particles, c = o.cut;
    if (c && !o.blocked) {
      // One clean line through them, and what was knocked loose flies on the way the blade went.
      const l = o.heavy ? 2 : 1.35;
      p.line(x - c.x * l, y - c.y * l, z - c.z * l, x + c.x * l, y + c.y * l, z + c.z * l, "#ffffff", o.heavy ? 0.13 : 0.085, 0.13);
      p.burst({ x, y, z, count: 9, hex: "#fff4d6", hex2: "#ffb066", shape: "streak", dir: [c.x, c.y + 0.15, c.z], spread: 0.35, speed: 15, size: 0.07, life: 0.32, gravity: 12, drag: 2.2 });
    }
    if (o.blocked) {
      p.burst({ x, y, z, count: 9, hex: "#cfe3f2", hex2: "#ffd98a", shape: "streak", speed: 9, size: 0.05, life: 0.28, gravity: 14, drag: 2 });
      p.burst({ x, y, z, count: 1, hex: "#cfe3f2", shape: "glint", speed: 0, size: 0.9, life: 0.16 });
    } else {
      const hot = o.weak ? "#ffcf4a" : "#ffb066", big = o.weak || o.heavy;
      p.burst({ x, y, z, count: big ? 26 : c ? 8 : 15, hex: hot, hex2: "#fff4d6", shape: "streak", speed: big ? 17 : 12, size: big ? 0.085 : 0.06, life: 0.34, gravity: 16, drag: 2.4 });
      // Heavy blows get an inked star instead of a glow.
      if (!o.heavy) {
        p.burst({ x, y, z, count: 1, hex: hot, shape: "glint", speed: 0, size: big ? 2.6 : 1.7, life: 0.17 });
        p.burst({ x, y, z, count: 1, hex: hot, speed: 0, size: big ? 1.7 : 1.05, grow: 1.5, life: 0.13, alpha: 0.9 });
      }
      p.burst({ x, y, z, count: 4, hex: "#e9dccb", shape: "puff", speed: 2.6, size: 0.3, life: 0.45, alpha: 0.35 });
    }
    if (o.heavy && !o.blocked) this.star(x, y, z, o.weak || o.broke ? 1.9 : 1.35, o.weak ? "#ffc23d" : "#ff8f3d");
    if (o.broke) {
      this.dome(x, y, z, 2.6, "#7fe8ff", 0.4, 1);
      p.burst({ x, y, z, count: 30, hex: "#7fe8ff", hex2: "#ffffff", shape: "streak", speed: 20, size: 0.09, life: 0.5, gravity: 10, drag: 1.8 });
    }
  }

  /** A monster bursts, and its spirit light streams to whoever earned it. */
  kill(x: number, y: number, z: number, to: (() => Vector3 | null) | null) {
    const p = this.particles;
    p.burst({ x, y, z, count: 18, hex: "#d8cfe6", hex2: "#8d7fa8", shape: "puff", speed: 4.5, size: 0.6, life: 0.85, alpha: 0.55 });
    p.burst({ x, y, z, count: 28, hex: "#ffcf6b", hex2: "#ffffff", shape: "streak", speed: 13, size: 0.07, life: 0.5, gravity: 6 });
    this.wave(x, y - 0.6, z, 2.6, "#ffcf6b", 0.45);
    if (to) p.burst({ x, y, z, count: 12, hex: "#ffd86b", hex2: "#fff1b8", speed: 6, size: 0.17, grow: 0.7, life: 1.5, drag: 1.2, home: to });
  }

  /** Something you've found: a column of its colour, and light that follows it to you. */
  loot(x: number, y: number, z: number, hex: string, quality: number, to: () => Vector3 | null) {
    const p = this.particles;
    this.pillar(x, y - 1, z, 0.35 + quality * 0.12, 4 + quality * 2.5, hex, 1 + quality * 0.25);
    this.wave(x, y - 0.8, z, 1.6 + quality * 0.5, hex, 0.7);
    p.burst({ x, y, z, count: 1, hex, shape: "glint", speed: 0, size: 1.6 + quality * 0.7, life: 0.4 });
    p.burst({ x, y, z, count: 8 + quality * 7, hex, hex2: "#ffffff", shape: "glint", dir: [0, 1, 0], spread: 0.7, speed: 5, size: 0.28, life: 1.3, gravity: 3, drag: 1.2 });
    p.burst({ x, y, z, count: 10 + quality * 5, hex, hex2: "#ffffff", speed: 5, size: 0.2, grow: 0.7, life: 1.9, drag: 1.3, home: to });
  }

  /** A charm wakes. */
  charm(x: number, y: number, z: number, hex: string) {
    this.dome(x, y, z, 1.9, hex, 0.55, 1);
    this.particles.burst({ x, y, z, count: 22, hex, hex2: "#ffffff", shape: "glint", speed: 6, size: 0.26, life: 0.9, drag: 1.6 });
  }

  /** Someone takes a blow. */
  hurt(x: number, y: number, z: number) {
    this.particles.burst({ x, y, z, count: 13, hex: "#ff5a4a", hex2: "#ffb09a", shape: "streak", speed: 9, size: 0.06, life: 0.32, gravity: 12 });
    this.particles.burst({ x, y, z, count: 1, hex: "#ff6b57", shape: "glint", speed: 0, size: 1.4, life: 0.15 });
  }

  parry(x: number, y: number, z: number) {
    const p = this.particles;
    p.burst({ x, y, z, count: 1, hex: "#ffe39a", shape: "glint", speed: 0, size: 4, life: 0.26 });
    p.burst({ x, y, z, count: 34, hex: "#ffd36b", hex2: "#ffffff", shape: "streak", speed: 19, size: 0.07, life: 0.42, gravity: 9, drag: 2.2 });
    this.wave(x, y - 1, z, 3.2, "#ffd36b", 0.4);
  }

  levelUp(x: number, y: number, z: number) {
    this.pillar(x, y, z, 1.3, 9, "#ffd36b", 1.5);
    this.wave(x, y, z, 6, "#ffd36b", 0.9);
    this.dome(x, y + 1, z, 2.8, "#ffe9a8", 0.6, 1);
    this.whirl(x, y, z, 1.8, "#ffd36b", 34, 9, false);
    this.particles.burst({ x, y: y + 1, z, count: 40, hex: "#ffd36b", hex2: "#ffffff", shape: "glint", dir: [0, 1, 0], spread: 0.8, speed: 7, size: 0.3, life: 1.6, gravity: 2.5, drag: 1.2 });
  }

  // --- Messages from the server -------------------------------------------------

  ring(x: number, y: number, z: number, r: number, kind: RingKind) {
    const hex = RING_COLORS[kind];
    if (kind === "telegraph") {
      this.shapes.spawn("warn", x, y + 0.16, z, { hex, life: warningTime(r), power: Math.max(1, r / 4) }).mesh.scaling.set(r, 1, r);
      return;
    }
    this.wave(x, y, z, r, hex, kind === "shrine" ? 1.3 : 0.55 + Math.min(0.35, r * 0.02));
    if (kind === "impact" || kind === "titan") this.debris(x, y, z, r, Math.min(34, 8 + r * 2.2));
    if (kind === "titan") this.particles.burst({ x, y: y + 0.4, z, count: 22, hex: "#ff9b3d", hex2: "#ffd98a", shape: "streak", dir: [0, 1, 0], spread: 0.7, radius: r * 0.4, speed: 13, size: 0.09, life: 0.6, gravity: 15 });
    if (kind === "tide") this.splash(x, y, z, r);
    if (kind === "shrine") { this.pillar(x, y, z, Math.min(2.4, r * 0.4), 11, hex, 1.4); this.whirl(x, y, z, r * 0.6, hex, 30, 7, false); }
    if (kind === "revive") { this.pillar(x, y, z, 1.2, 6, hex, 1.1); this.whirl(x, y, z, 1.4, hex, 22, 6, false); }
  }

  splash(x: number, y: number, z: number, r: number) {
    this.particles.burst({ x, y: y + 0.2, z, count: 14 + r * 2, hex: SPRAY, hex2: "#bfeaff", shape: "puff", dir: [0, 1, 0], spread: 0.7, radius: r * 0.45, speed: 5 + r * 0.8, size: 0.4, grow: 2.2, life: 0.75, gravity: 11, alpha: 0.55 });
    this.particles.burst({ x, y: y + 0.2, z, count: 14, hex: "#bfeaff", hex2: "#ffffff", shape: "streak", glow: 0.6, dir: [0, 1, 0], spread: 0.6, radius: r * 0.4, speed: 9 + r, size: 0.06, life: 0.7, gravity: 18 });
  }

  ping(x: number, y: number, z: number, kind: PingKind) {
    const hex = PING_COLORS[kind] ?? "#ffd36b";
    this.shapes.spawn("halo", x, y + 0.2, z, { hex, life: 4 }).mesh.scaling.set(2.2, 1, 2.2);
    this.beams.push({ x, y, z, h: 16, hex, t: 4 });
  }

  setRally(rally: { x: number; y: number; z: number } | null) {
    if (this.rally) { this.shapes.stop(this.rally.halo); this.rally = null; }
    if (!rally) return;
    const halo = this.shapes.spawn("halo", rally.x, rally.y + 0.2, rally.z, { hex: "#ffd36b", life: Infinity });
    halo.mesh.scaling.set(2.6, 1, 2.6);
    this.rally = { ...rally, halo };
  }

  private arrow(name: string, glow: string): TransformNode {
    const node = new TransformNode(name, this.scene);
    const cyl = (h: number, top: number, bottom: number, sides: number, z: number, material: Mesh["material"]) => {
      const m = CreateCylinder(name, { height: h, diameterTop: top, diameterBottom: bottom, tessellation: sides }, this.scene);
      m.parent = node; m.rotation.x = Math.PI / 2; m.position.z = z; m.material = material; m.isPickable = false;
    };
    cyl(0.95, 0.035, 0.035, 5, 0, mat(this.scene, "#8b6a4a"));
    cyl(0.2, 0, 0.12, 4, 0.55, mat(this.scene, glow, { glow: 1 }));
    cyl(0.2, 0.03, 0.17, 3, -0.42, mat(this.scene, "#f4f0e6", { glow: 0.5 }));
    return node;
  }

  pin(x: number, y: number, z: number, kind: "arrow" | "shield") {
    const node = new TransformNode(`pin-${kind}`, this.scene);
    node.position.set(x, y, z);
    if (kind === "arrow") {
      const arrow = this.arrow("pinArrow", "#ffd36b");
      arrow.parent = node; arrow.rotation.x = Math.PI / 2; arrow.position.y = 0.5;
      this.wave(x, y, z, 1.2, "#ffd36b", 0.4);
    } else {
      const s = new Sculpt();
      s.plate([[0, 1], [0.62, 0.78], [0.7, 0], [0.42, -0.72], [0, -1], [-0.42, -0.72], [-0.7, 0], [-0.62, 0.78]], 0.16, 0.08, "#9ff0ff", 1.05);
      node.rotation.y = Math.PI / 2;
      s.build("pinShield", this.scene, node, mat(this.scene, "#7fe8ff", { glow: 0.9, alpha: 0.6, twoSided: true })).isPickable = false;
      this.dome(x, y, z, 2.4, "#7fe8ff", 0.5, 0.8);
    }
    this.markers.push({ node, t: 0, life: kind === "arrow" ? 18 : 2.5, spin: kind === "arrow" });
  }

  crossfire(pts: number[], mantle: string) {
    const hex = MANTLE_HEX[mantle] ?? "#ffd36b";
    for (let i = 0; i + 5 < pts.length; i += 6) {
      const a = new Vector3(pts[i], pts[i + 1], pts[i + 2]), b = new Vector3(pts[i + 3], pts[i + 4], pts[i + 5]);
      this.beam(a, b, 0.2, hex, 0.5);
      this.hit(b.x, b.y, b.z, { heavy: true });
    }
    for (const m of this.markers) m.t = Math.max(m.t, m.life - 0.1);
  }

  shot(from: [number, number, number], to: [number, number, number]) {
    const a = new Vector3(...from), b = new Vector3(...to);
    const dist = Vector3.Distance(a, b);
    const node = this.arrow("shot", "#ffd36b");
    node.position.copyFrom(a);
    node.lookAt(b);
    this.particles.burst({ x: a.x, y: a.y, z: a.z, count: 1, hex: "#ffe9b8", shape: "glint", speed: 0, size: 0.8, life: 0.12 });
    this.projectiles.push({
      node, from: a, to: b, t: 0, life: Math.max(0.06, Math.min(0.32, dist / 95)), arc: 0, spin: false,
      trail: (x, y, z, px, py, pz) => this.particles.line(px, py, pz, x, y, z, "#ffe2a8", 0.055, 0.26, 0.8),
      onArrive: () => this.particles.burst({ x: b.x, y: b.y, z: b.z, count: 5, hex: "#ffe2a8", shape: "streak", speed: 6, size: 0.045, life: 0.22, gravity: 12 }),
    });
  }

  boulder(from: [number, number, number], to: [number, number, number], r: number) {
    const a = new Vector3(...from), b = new Vector3(...to);
    const node = new TransformNode("boulder", this.scene);
    node.position.copyFrom(a);
    const s = new Sculpt();
    s.ball(0, 0, 0, 0.72, 0.6, 0.66, "#8a6d54", 6, [0.7, 1.15]);
    s.ball(0.28, 0.22, 0.15, 0.4, 0.38, 0.42, "#a5866a", 5, [0.75, 1.1]);
    s.build("boulder", this.scene, node).isPickable = false;
    this.projectiles.push({
      node, from: a, to: b, t: 0, life: boulderFlight(Vector3.Distance(a, b)), arc: Math.min(3.5, Vector3.Distance(a, b) * 0.12), spin: true,
      trail: (x, y, z) => {
        this.particles.burst({ x, y, z, count: 2, hex: "#ffb347", hex2: "#ff7b29", speed: 1.5, size: 0.4, life: 0.35 });
        this.particles.burst({ x, y, z, count: 1, hex: DUST, shape: "puff", speed: 1, size: 0.45, life: 0.6, alpha: 0.4 });
      },
      onArrive: () => { this.ring(to[0], to[1], to[2], r, "titan"); this.spikes(to[0], to[1], to[2], Math.min(3.5, r * 0.55), 6, 0.9, 0.7); this.star(to[0], to[1] + 0.3, to[2], 2.3, "#ff9b3d", 0.22); this.crack(to[0], to[1], to[2], r * 0.8, "#ff8a2b", 2); this.rubble(to[0], to[1], to[2], 14, { radius: 1.2, speed: 11, size: 0.4 }); },
    });
  }

  /** Lightning along a chain of points; it flickers and re-strikes for a moment. */
  bolt(pts: number[], hex = "#8fdcff") {
    this.bolts.push({ pts, t: 0.3, next: 0, hex });
    for (let i = 3; i + 2 < pts.length; i += 3) {
      this.particles.burst({ x: pts[i], y: pts[i + 1], z: pts[i + 2], count: 9, hex, hex2: "#ffffff", shape: "streak", speed: 11, size: 0.05, life: 0.35, gravity: 8 });
      this.particles.burst({ x: pts[i], y: pts[i + 1], z: pts[i + 2], count: 1, hex, speed: 0, size: 1.6, life: 0.2 });
    }
  }

  strike(pts: number[], hex: string) {
    for (let i = 0; i + 5 < pts.length; i += 3) {
      const len = Math.hypot(pts[i + 3] - pts[i], pts[i + 4] - pts[i + 1], pts[i + 5] - pts[i + 2]);
      const steps = Math.max(4, Math.min(12, Math.round(len / 1.1))), jag = Math.min(0.9, 0.2 + len * 0.05);
      let px = pts[i], py = pts[i + 1], pz = pts[i + 2];
      for (let s = 1; s <= steps; s++) {
        const k = s / steps, j = s === steps ? 0 : jag;
        const x = pts[i] + (pts[i + 3] - pts[i]) * k + (Math.random() - 0.5) * 2 * j;
        const y = pts[i + 1] + (pts[i + 4] - pts[i + 1]) * k + (Math.random() - 0.5) * 2 * j;
        const z = pts[i + 2] + (pts[i + 5] - pts[i + 2]) * k + (Math.random() - 0.5) * 2 * j;
        this.particles.line(px, py, pz, x, y, z, hex, 0.3, 0.11, 0.55);
        this.particles.line(px, py, pz, x, y, z, "#f2fbff", 0.085, 0.13);
        if (Math.random() < 0.22) this.particles.line(x, y, z, x + (Math.random() - 0.5) * 2.4, y + (Math.random() - 0.5) * 2.4, z + (Math.random() - 0.5) * 2.4, hex, 0.06, 0.1);
        px = x; py = y; pz = z;
      }
    }
  }

  /** Layered visuals for every mantle skill, exploration ability, ultimate and class counter. */
  skillFx(ev: Extract<Fx, { t: "skill" }>) {
    const { skill, x, y, z, facing, r } = ev;
    if (isArt(skill)) { this.arts.cast(ev); return; }
    const fx = Math.sin(facing), fz = Math.cos(facing);
    const tx = ev.tx ?? x + fx * r, ty = ev.ty ?? y, tz = ev.tz ?? z + fz * r;
    switch (skill) {
      case "cutter": case "cyclone": case "grasp": case "spear": case "moon": case "peak":
        this.spectacle.cast(ev);
        break;
      case "undertow":
        this.whirl(x, y + 0.2, z, r * 0.8, "#7fe8ff", 60, 1.2, true);
        for (let i = 0; i < 16; i++) {
          // The current snaps taut toward the hands.
          const a = (i / 16) * 6.28 + Math.random() * 0.3, d = r * (0.7 + Math.random() * 0.3);
          this.particles.line(x + Math.cos(a) * 1.2, y + 1.1, z + Math.sin(a) * 1.2, x + Math.cos(a) * d, y + 0.3 + Math.random() * 1.4, z + Math.sin(a) * d, i % 3 ? "#5cc8ff" : "#ffffff", 0.13, 0.3, 0.9);
        }
        this.splash(x, y, z, 2.6);
        this.wave(x, y, z, r * 0.8, "#5cc8ff", 0.6);
        break;
      case "riptide": {
        const swell = this.swells.get(ev.id ?? "");
        this.swells.delete(ev.id ?? "");
        if (swell && swell.t < swell.life) {
          // The sea goes over their head and comes down on everything in front.
          const from = swell.mesh.position.clone(), t0 = swell.t, reach = 5 + Math.hypot(tx - x, tz - z) + r * 0.35;
          swell.step = (_k, dt) => {
            const k = Math.min(1, (swell.t - t0) / 0.75), run = 1 - (1 - k) ** 2;
            swell.mesh.position.set(from.x + fx * reach * run, from.y, from.z + fz * reach * run);
            swell.mesh.scaling.set(11 + 5 * run, 7 * (1 - 0.75 * k * k), 6 + 3 * run);
            const s = (Math.random() - 0.5) * 20;
            if (k < 1 && Math.random() < dt * 45) this.splash(swell.mesh.position.x + fx * 3 + fz * s, y, swell.mesh.position.z + fz * 3 - fx * s, 2);
          };
        }
        this.wave(tx, ty, tz, r, "#7fe8ff", 0.9);
        this.whirl(tx, ty, tz, r * 0.6, "#7fe8ff", 60, 7, true);
        this.splash(tx, ty, tz, r * 0.6);
        break;
      }
      case "surge": {
        // A lance of water with rings bursting off it.
        const a = new Vector3(x, y, z), b = new Vector3(tx, ty, tz), len = Vector3.Distance(a, b);
        this.beam(a, b, 1.15, "#3aa7f0", 0.34);
        this.beam(a, b, 0.6, "#7fe8ff", 0.42);
        for (let i = 0; i < Math.min(5, 1 + len / 4); i++) {
          const at = Vector3.Lerp(a, b, (i + 0.4) / 5.5), { mesh } = this.shapes.spawn("wave", at.x, at.y, at.z, { hex: "#bfeeff", life: 0.3 + i * 0.05 });
          mesh.lookAt(b); mesh.rotate(new Vector3(1, 0, 0), Math.PI / 2);
          mesh.scaling.set(1.9 - i * 0.18, 1, 1.9 - i * 0.18);
        }
        this.particles.burst({ x, y, z, count: 26, hex: "#bfeaff", hex2: "#ffffff", shape: "streak", dir: norm(tx - x, ty - y, tz - z), spread: 0.5, speed: 24, size: 0.09, life: 0.4, drag: 2.5 });
        this.star(x + fx * 2.2, y, z + fz * 2.2, 1.3, "#5cc8ff", 0.16);
        this.dome(tx, ty, tz, 3, "#7fe8ff", 0.45, 0.8);
        this.splash(tx, ty, tz, 3.4);
        break;
      }
      case "surface":
        this.whirl(x, y + 0.2, z, 2.4, "#7fe8ff", 24, 1, false);
        this.splash(x - fx, y, z - fz, 2.4);
        this.beam(new Vector3(x - fx * 3, y + 0.5, z - fz * 3), new Vector3(x + fx * 3.5, y + 0.6, z + fz * 3.5), 0.3, "#7fe8ff", 0.35);
        break;
      case "chain":
        this.star(x + fx * 2, y + 0.2, z + fz * 2, 1, "#7fc8ff", 0.16);
        this.star(tx, ty, tz, 1.7, "#7fc8ff");
        this.skyStrike(tx, ty - 0.8, tz, "#bfe6ff");
        break;
      case "static": {
        this.dome(x, y, z, r * 0.8, "#9fe4ff", 0.5, 0.75);
        this.wave(x, y - 0.4, z, r, "#9fe4ff", 0.5);
        this.crack(x, y - 1, z, r * 0.5, "#9fe4ff", 1.6);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * 6.28 + Math.random() * 0.4;
          this.bolts.push({ pts: [x, y + 1, z, x + Math.cos(a) * r * 0.75, y + 0.2, z + Math.sin(a) * r * 0.75], t: 0.22, next: i * 0.03, hex: "#9fe4ff" });
        }
        break;
      }
      case "tempest": {
        // One bolt they pull down themselves, then a ring of them marching outward.
        for (let i = 0; i < 4; i++) this.bolts.push({ pts: [x + (i - 1.5) * 3, y + 36, z - 3, x + fx, y + 0.2, z + fz], t: 0.34, next: 0, hex: i % 2 ? "#ffffff" : "#8fc4ff" });
        this.crack(x + fx, y, z + fz, 6.5, "#8fc4ff", 2.6);
        this.scar(x + fx, y, z + fz, 6, "#7fc4ff", 10);
        this.wave(x, y, z, r, "#bfeaff", 0.8);
        this.dome(x, y, z, r * 0.8, "#6fb8ff", 0.5, 0.55);
        for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 6; i++) {
          const a = ((i + ring * 0.5) / 6) * 6.28, d = r * (ring ? 0.85 : 0.45), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
          this.later(0.09 + ring * 0.14 + i * 0.018, () => this.skyStrike(px, y, pz, "#a9d8ff"));
        }
        this.rubble(x + fx, y, z + fz, 16, { radius: 2, speed: 12, size: 0.34 });
        this.debris(x, y, z, 6, 20);
        break;
      }
      case "updraft":
        this.pillar(x, y, z, 2, 12, "#dff6ff", 0.9);
        this.whirl(x, y, z, 3, "#dff6ff", 54, 14, false);
        this.debris(x, y, z, 3, 12);
        break;
      case "slam":
        this.crack(x + fx, y, z + fz, r * 0.95, "#ff8a2b");
        this.star(x + fx * 1.8, y + 1.1, z + fz * 1.8, 1.7, "#ff9b3d", 0.2);
        this.spikes(x + fx, y, z + fz, r * 0.75, 9, 1.05, 0.95);
        this.rubble(x + fx, y, z + fz, 20, { radius: r * 0.45, speed: 13, size: 0.42 });
        this.wave(x, y, z, r * 1.2, "#ff9b3d", 0.6);
        this.scar(x + fx, y, z + fz, r * 0.8, "#ff8a2b", 7);
        // Dust rolls out around the figure, not over it.
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28; this.debris(x + Math.sin(a) * r * 0.6, y, z + Math.cos(a) * r * 0.6, 1.2, 3); }
        break;
      case "hurl":
        this.wave(x, y - 1.3, z, 3, "#ff9b3d", 0.35);
        this.rubble(x, y - 1.3, z, 8, { radius: 1, speed: 7, size: 0.22 });
        this.particles.burst({ x, y, z, count: 22, hex: "#ffd98a", hex2: "#ffffff", shape: "streak", dir: norm(tx - x, ty - y, tz - z), spread: 0.3, speed: 24, size: 0.07, life: 0.3, drag: 3 });
        break;
      case "leap":
        this.spikes(x, y, z, 2.4, 6, 0.85, 0.75);
        this.debris(x, y, z, 3.4, 26);
        this.wave(x, y, z, 4, "#ffd36b", 0.5);
        break;
      case "colossal": {
        this.crack(x, y, z, r * 1.25, "#ff8a2b", 3.6);
        this.scar(x, y, z, r, "#ff7a2a", 11);
        this.wave(x, y, z, r * 1.4, "#ff9b3d", 0.8);
        this.dome(x, y, z, r, "#ff7b29", 0.45, 0.6);
        this.rubble(x, y, z, 34, { radius: 3, speed: 17, size: 0.6, life: 1.7 });
        this.debris(x, y, z, r, 40);
        // The ground erupts outward in two steps, clear of the figure in the middle.
        this.spikes(x, y, z, r * 0.7, 10, 1.6, 1.3);
        this.later(0.1, () => this.spikes(x, y, z, r * 1.25, 14, 2.1, 1.3));
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.28;
          this.particles.line(x + Math.cos(a) * 2.6, y, z + Math.sin(a) * 2.6, x + Math.cos(a) * 3.4, y + 9 + Math.random() * 6, z + Math.sin(a) * 3.4, i % 2 ? "#ff8a2b" : "#ffc070", 0.2, 0.42, 0.55);
        }
        break;
      }
      case "riposte":
        for (const tilt of [-0.55, 0.12, 0.6]) this.slash(x + fx * 0.6, y + 0.5, z + fz * 0.6, facing, tilt, 3.9, "#ffc84a", 0.42, tilt > 0, true);
        this.star(tx, ty + 0.6, tz, 2.2, "#ffc84a", 0.24);
        this.dome(tx, ty, tz, 2.8, "#ffd36b", 0.35, 0.8);
        this.hit(tx, ty + 0.6, tz, { weak: true });
        break;
      case "breakwater": {
        for (let i = 1; i <= 5; i++) {
          const d = i * 1.15;
          this.particles.burst({ x: x + fx * d, y: y + 0.4, z: z + fz * d, count: 7, hex: "#7fe8ff", hex2: "#ffffff", shape: "streak", dir: norm(fx * 1.4, 0.8, fz * 1.4), spread: 0.55, speed: 13, size: 0.08, life: 0.45, gravity: 6 });
        }
        this.star(x + fx * 1.4, y + 1, z + fz * 1.4, 1.9, "#7fe8ff", 0.22);
        this.crack(x + fx * 2.5, y, z + fz * 2.5, 3.4, "#7fe8ff", 1.8);
        this.dome(tx, ty, tz, r * 0.7, "#7fe8ff", 0.48, 0.55);
        this.wave(tx, ty, tz, r, "#7fe8ff", 0.55);
        break;
      }
    }
  }

  /** Blink: a rift at each end and a streak of light between them. */
  teleport(from: [number, number, number], to: [number, number, number], mantle: string) {
    const hex = MANTLE_HEX[mantle] ?? "#7fe8ff";
    this.dome(from[0], from[1] + 1, from[2], 1.5, hex, 0.3, 1.2);
    this.whirl(from[0], from[1], from[2], 1.8, hex, 20, 2, true);
    this.beam(new Vector3(from[0], from[1] + 1, from[2]), new Vector3(to[0], to[1] + 1, to[2]), 0.35, hex, 0.35);
    this.dome(to[0], to[1] + 1, to[2], 2, hex, 0.4, 1.1);
    this.particles.burst({ x: to[0], y: to[1] + 1, z: to[2], count: 22, hex, hex2: "#ffffff", shape: "streak", speed: 12, size: 0.07, life: 0.4, drag: 3 });
  }

  // --- Weapons and movement ----------------------------------------------------------

  private slash(x: number, y: number, z: number, facing: number, tilt: number, reach: number, hex: string, life: number, mirrored: boolean, painted = false) {
    const { mesh } = this.shapes.spawn("slash", x, y, z, { hex, life, power: painted ? 2 : 1 });
    mesh.rotation.set(0, facing, tilt);
    mesh.scaling.set(mirrored ? -reach : reach, reach, reach);
  }

  swing(ev: SwingEvent) {
    const big = ev.combo === 3;
    if (ev.coil) { if (big) this.charge("", "finisher", ev.coil, () => ({ x: ev.x, y: ev.y - 1.15, z: ev.z, facing: ev.facing })); return; }
    if (ev.classId === "archer") {
      if (!big) return;
      const dx = Math.sin(ev.facing), dz = Math.cos(ev.facing);
      this.star(ev.x + dx * 1.1, ev.y + 0.2, ev.z + dz * 1.1, 0.9, "#ffd36b", 0.14);
      return;
    }
    // The cut itself is drawn by the blade (blade-trail.ts). Here: what it does to everything else.
    const hex = ev.charged ? (MANTLE_HEX[ev.mantle] ?? "#ffd36b") : ev.classId === "saber" ? "#a8e4ff" : ev.classId === "lancer" ? "#ffd99a" : "#ffe6b3";
    const fx = Math.sin(ev.facing), fz = Math.cos(ev.facing), grow = ev.charged ? 1.3 : 1;
    if (ev.thrust) {
      // A thrust: speed lines converge on the point.
      const reach = 3.6 * grow;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.28, s = 0.42, ox = Math.cos(a) * s, oy = Math.sin(a) * s;
        this.particles.line(ev.x + fx * 0.4 + fz * ox, ev.y + oy, ev.z + fz * 0.4 - fx * ox, ev.x + fx * reach, ev.y, ev.z + fz * reach, hex, 0.045, 0.2, 0.75);
      }
      this.particles.line(ev.x, ev.y, ev.z, ev.x + fx * (reach + 0.6), ev.y, ev.z + fz * (reach + 0.6), "#ffffff", 0.1, 0.18);
      this.particles.burst({ x: ev.x + fx * reach, y: ev.y, z: ev.z + fz * reach, count: 1, hex, shape: "glint", speed: 0, size: 1.5, life: 0.18 });
      return;
    }
    if (ev.classId === "vanguard" && ev.combo === 2) {
      this.dome(ev.x + fx * 1.4, ev.y, ev.z + fz * 1.4, 1.5 * grow, "#7fe8ff", 0.26, 1);
      this.particles.burst({ x: ev.x + fx * 1.4, y: ev.y, z: ev.z + fz * 1.4, count: 12, hex: "#7fe8ff", hex2: "#ffffff", shape: "streak", dir: [fx, 0.1, fz], spread: 0.6, speed: 12, size: 0.06, life: 0.3 });
      return;
    }
    if (!big) { this.particles.burst({ x: ev.x + fx * 0.6, y: ev.y - 1.05, z: ev.z + fz * 0.6, count: 5, hex: "#d9cbb4", shape: "puff", dir: [fx, 0.25, fz], spread: 0.7, speed: 3, size: 0.26, life: 0.4, alpha: 0.35 }); return; }
    const vivid = ev.charged ? hex : ev.classId === "saber" ? "#4fb4ff" : ev.classId === "lancer" ? "#ffb43d" : "#ff9a4a";
    if (ev.classId !== "lancer") this.later(0.045, () => { this.crack(ev.x + fx * 2.4, ev.y - 1.15, ev.z + fz * 2.4, 1.7, vivid, 1.2); this.rubble(ev.x + fx * 2.4, ev.y - 1.1, ev.z + fz * 2.4, 5, { radius: 0.5, speed: 7, size: 0.18 }); });
  }

  flightFx(ev: FlightFxEvent) {
    const hex = MANTLE_HEX[ev.mantle] ?? "#dff6ff";
    const speed = Math.hypot(ev.vx, ev.vy, ev.vz);
    const dx = speed > 0.5 ? ev.vx / speed : Math.sin(ev.facing), dy = speed > 0.5 ? ev.vy / speed : 0, dz = speed > 0.5 ? ev.vz / speed : Math.cos(ev.facing);
    const sx = Math.cos(ev.facing), sz = -Math.sin(ev.facing);
    const p = this.particles;
    switch (ev.kind) {
      case "takeoff":
        this.wave(ev.x, ev.y - 0.3, ev.z, 3.2, "#eaf7ff", 0.45);
        p.burst({ x: ev.x, y: ev.y, z: ev.z, count: 16, hex: DUST, hex2: "#efe8da", shape: "puff", flat: true, speed: 7, size: 0.5, life: 0.7, alpha: 0.4, drag: 3.5 });
        this.whirl(ev.x, ev.y, ev.z, 1, hex, 16, 9, false);
        break;
      case "dodge":
        for (let i = 0; i < 7; i++) {
          const s = (Math.random() - 0.5) * 1.3, h = (Math.random() - 0.5) * 1.6;
          p.line(ev.x + sx * s, ev.y + h, ev.z + sz * s, ev.x + sx * s - dx * 3, ev.y + h - dy * 3, ev.z + sz * s - dz * 3, hex, 0.06, 0.28, 0.8);
        }
        p.burst({ x: ev.x, y: ev.y - 0.8, z: ev.z, count: 7, hex: "#eef6fb", shape: "puff", dir: [-dx, 0.2, -dz], spread: 0.5, speed: 5, size: 0.4, life: 0.5, alpha: 0.35 });
        break;
      case "streak": {
        // Overlapping dashes from each hand read as one long ribbon.
        const back = speed * 0.09;
        for (const s of [-0.62, 0.62]) {
          const ox = ev.x + sx * s, oz = ev.z + sz * s;
          p.line(ox, ev.y, oz, ox - dx * back, ev.y - dy * back, oz - dz * back, hex, 0.055, 0.5, 0.55);
        }
        break;
      }
      case "diveRing": {
        const { mesh } = this.shapes.spawn("wave", ev.x, ev.y, ev.z, { hex: "#e6f7ff", life: 0.35 });
        mesh.lookAt(new Vector3(ev.x + dx, ev.y + dy, ev.z + dz));
        mesh.rotate(new Vector3(1, 0, 0), Math.PI / 2);
        mesh.scaling.set(2.6, 1, 2.6);
        break;
      }
      case "cast":
        p.burst({ x: ev.x, y: ev.y, z: ev.z, count: 16, hex, hex2: "#ffffff", speed: 5, size: 0.16, life: 0.5, drag: 3 });
        p.burst({ x: ev.x, y: ev.y, z: ev.z, count: 1, hex, shape: "glint", speed: 0, size: 2, life: 0.22 });
        break;
      case "crater": {
        const k = Math.min(1, Math.max(0, (speed - 14) / 26));
        this.crack(ev.x, ev.y, ev.z, 2.6 + k * 3.4, hex);
        this.star(ev.x, ev.y + 0.4, ev.z, 1.6 + k, hex, 0.2);
        this.rubble(ev.x, ev.y, ev.z, 8 + k * 16, { radius: 1.6, speed: 8 + k * 7, size: 0.26 + k * 0.2 });
        this.spikes(ev.x, ev.y, ev.z, 2.6 + k * 1.6, 9, 0.6 + k * 0.6, 0.9);
        this.flightFx({ ...ev, kind: "land" });
        break;
      }
      case "land": {
        const hard = Math.min(1, Math.max(0, (speed - 6) / 26));
        p.burst({ x: ev.x, y: ev.y + 0.15, z: ev.z, count: 8 + hard * 22, hex: DUST, hex2: "#e6dcc8", shape: "puff", flat: true, speed: 4 + hard * 8, size: 0.4 + hard * 0.35, life: 0.6 + hard * 0.3, alpha: 0.42, drag: 3.5 });
        if (hard > 0.35) this.wave(ev.x, ev.y, ev.z, 2 + hard * 3.5, "#fff1d8", 0.45);
        break;
      }
      case "step":
        p.burst({ x: ev.x, y: ev.y + 0.08, z: ev.z, count: 2, hex: DUST, hex2: "#e6dcc8", shape: "puff", dir: [-dx * 0.6, 0.5, -dz * 0.6], spread: 0.5, speed: 1.4, size: 0.2, life: 0.5, alpha: 0.3 });
        break;
    }
  }

  /** Air rushing past the camera at speed. */
  wind(speed: number, vx: number, vy: number, vz: number, dt: number) {
    if (speed < 17) return;
    const k = Math.min(1, (speed - 17) / 25), n = (6 + 42 * k) * dt * this.particles.density;
    const cam = this.camera.position, l = speed || 1, dx = vx / l, dy = vy / l, dz = vz / l;
    for (let i = Math.random() < n % 1 ? -1 : 0; i < Math.floor(n); i++) {
      const a = Math.random() * 6.28, r = 3.5 + Math.random() * 6, ahead = 14 + Math.random() * 22;
      // Any two directions square to the motion will do.
      const px = -dz, pz = dx, qx = -dy * dx, qy = dx * dx + dz * dz, qz = -dy * dz;
      const x = cam.x + dx * ahead + (px * Math.cos(a) + qx * Math.sin(a)) * r;
      const y = cam.y + dy * ahead + qy * Math.sin(a) * r;
      const z = cam.z + dz * ahead + (pz * Math.cos(a) + qz * Math.sin(a)) * r;
      const len = 1.6 + k * 3.4;
      this.particles.line(x, y, z, x - dx * len, y - dy * len, z - dz * len, "#ffffff", 0.018 + 0.012 * k, 0.3, 0.16 + 0.24 * k);
    }
  }

  /** Spray torn off the sea by someone skimming low over it. */
  skim(x: number, sea: number, z: number, vx: number, vz: number, height: number) {
    const s = Math.hypot(vx, vz) || 1, near = Math.max(0, 1 - height / 5);
    this.particles.burst({ x, y: sea + 0.15, z, count: 1 + 2 * near, hex: SPRAY, hex2: "#cfefff", shape: "puff", dir: norm(-vx / s, 0.9, -vz / s), spread: 0.45, radius: 0.5, speed: 3 + s * 0.13 * near, size: 0.32, grow: 3, life: 0.7, gravity: 7, alpha: 0.55 * near + 0.1 });
  }

  // --- Frame -----------------------------------------------------------------------------

  /** Do something in `s` seconds of effect time (which stands still during an impact). */
  later(s: number, run: () => void) { this.queue.push({ t: s, run }); }
  private queue: Array<{ t: number; run: () => void }> = [];

  /** `real` is how much time truly passed: `dt` is less while a blow holds the fight still. */
  update(dt: number, real = dt) {
    if (this.queue.length) {
      const due = this.queue.filter((q) => (q.t -= dt) <= 0);
      if (due.length) this.queue = this.queue.filter((q) => q.t > 0);
      for (const q of due) q.run();
    }
    this.spectacle.update(dt);
    this.arts.update(dt, real);
    this.charges = this.charges.filter((c) => { c.t += dt; this.gather(c, dt); return c.t < c.s; });
    this.chunks = this.chunks.filter((c) => {
      const m = c.mesh, k = (c.t += dt) / c.life;
      if (k >= 1) { m.setEnabled(false); this.idleChunks.push(m); return false; }
      c.vy -= c.g * dt;
      m.position.x += c.vx * dt; m.position.y += c.vy * dt; m.position.z += c.vz * dt;
      if (m.position.y < c.floor && c.vy < 0) { m.position.y = c.floor; c.vy *= -0.32; c.vx *= 0.5; c.vz *= 0.5; }
      m.rotation.x += (c.vx + 2) * dt; m.rotation.z += c.vz * dt;
      m.scaling.setAll(c.size * Math.min(1, k * 12) * Math.min(1, (1 - k) * 4));
      return true;
    });
    for (const b of this.bolts) {
      b.t -= dt; b.next -= dt;
      if (b.next <= 0) { this.strike(b.pts, b.hex); b.next = 0.055; }
    }
    this.bolts = this.bolts.filter((b) => b.t > 0);
    for (const b of this.beams) { b.t -= dt; this.particles.line(b.x, b.y, b.z, b.x, b.y + b.h, b.z, b.hex, 0.12, 0.05, Math.min(0.5, b.t)); }
    this.beams = this.beams.filter((b) => b.t > 0);
    if (this.rally) this.particles.line(this.rally.x, this.rally.y, this.rally.z, this.rally.x, this.rally.y + 26, this.rally.z, "#ffd36b", 0.16, 0.05, 0.4);

    this.markers = this.markers.filter((m) => {
      m.t += dt;
      if (m.t >= m.life) { m.node.dispose(false); return false; }
      if (m.spin) {
        m.node.rotation.y += dt * 2.5;
        if (Math.random() < dt * 7) this.particles.burst({ x: m.node.position.x, y: m.node.position.y + 0.2, z: m.node.position.z, count: 1, hex: "#ffd36b", dir: [0, 1, 0], spread: 0.3, radius: 0.3, speed: 1.2, size: 0.1, life: 0.8 });
      }
      return true;
    });
    this.projectiles = this.projectiles.filter((p) => {
      const { x, y, z } = p.node.position;
      p.t += dt;
      const k = Math.min(1, p.t / p.life);
      Vector3.LerpToRef(p.from, p.to, k, p.node.position);
      if (p.arc) p.node.position.y += Math.sin(k * Math.PI) * p.arc;
      if (p.spin) { p.node.rotation.x += dt * 10; p.node.rotation.z += dt * 7; }
      p.trail(p.node.position.x, p.node.position.y, p.node.position.z, x, y, z);
      if (k < 1) return true;
      p.onArrive?.();
      p.node.dispose(false);
      return false;
    });
    this.rocks = this.rocks.filter((r) => {
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) { r.node.dispose(false); return false; }
      r.node.scaling.y = Math.max(0.02, k < 0.14 ? k / 0.14 : k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      return true;
    });
    this.shapes.update(dt, this.camera.position);
    this.particles.update(dt, this.camera);
  }

  clear() {
    for (const m of [...this.markers, ...this.projectiles, ...this.rocks]) m.node.dispose(false);
    this.markers = []; this.projectiles = []; this.rocks = []; this.bolts = []; this.beams = [];
    for (const c of this.chunks) { c.mesh.setEnabled(false); this.idleChunks.push(c.mesh); }
    this.chunks = []; this.charges = []; this.queue = []; this.swells.clear();
    this.setRally(null);
    this.spectacle.clear();
    this.arts.clear();
    this.shapes.clear();
    this.particles.clear();
  }
}

function norm(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
