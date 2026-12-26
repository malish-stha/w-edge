import "@babylonjs/loaders/glTF/index.js";
import type { Scene } from "@babylonjs/core/scene.js";
import type { AssetContainer } from "@babylonjs/core/assetContainer.js";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import "@babylonjs/core/Rendering/outlineRenderer.js";
import { ENEMY_KINDS, ENEMY_SIZE, EnemyState, MONSTER_MODELS } from "@worlds-edge/shared";
import type { EnemyView } from "../session.ts";
import { mat } from "./character.ts";
import { Sculpt } from "./sculpt.ts";

import { GAITS } from "./gaits.ts";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const damp = (c: number, t: number, rate: number, dt: number) => c + (t - c) * (1 - Math.exp(-rate * dt));
function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const sceneCache = new WeakMap<Scene, Map<string, Promise<AssetContainer | null>>>();

function loadMonsterContainer(scene: Scene, modelId: string): Promise<AssetContainer | null> {
  let cache = sceneCache.get(scene);
  if (!cache) {
    cache = new Map();
    sceneCache.set(scene, cache);
  }
  let p = cache.get(modelId);
  if (!p) {
    p = LoadAssetContainerAsync(`${import.meta.env.BASE_URL}monsters/${modelId}.glb`, scene).catch((err) => {
      console.warn(`Couldn't load monster ${modelId}:`, err);
      return null;
    });
    cache.set(modelId, p);
  }
  return p;
}

/** Seconds of warning before each kind strikes (see the brains in apps/server/src/enemies.ts). */
const WINDUP = { wretch: 0.7, flyer: 0.7, sea: 0.7, hullbreaker: 1 } as const;
/** Shares of an attack clip spent winding up, and how fast the rest snaps through. */
const COIL = 0.62, SNAP = 1.35;

const IDLE_ANIMS = ["Idle", "idle_loop", "Flying_Idle", "clip"];
const MOVE_ANIMS = ["Run", "Walk", "walk_loop", "Fast_Flying", "fly_loop", "Idle", "idle_loop", "Flying_Idle", "clip"];
const RUNS = /Run|Walk|walk_loop/;
const FLIES = /Fast_Flying|Flying_Idle|fly_loop/;
const TELEGRAPH_ANIMS = ["Roar", "roar", "Duck", "Idle", "idle_loop", "Flying_Idle", "clip"];
const ATTACK_ANIMS = ["Attack", "Punch", "Headbutt", "Bite_Front", "bite", "Run", "Walk"];
const STAGGER_ANIMS = ["HitReact", "HitRecieve", "Duck", "Idle", "idle_loop", "Flying_Idle"];
const DEAD_ANIMS = ["Death", "Dead"];
const FLASH = new Color3(1, 0.97, 0.88);

/**
 * Renders every enemy: GLB monster packs (for all monsters including wretch
 * and hullbreaker) and procedural props for training dummies, anchors, and
 * the Colossus's heart.
 */
export class EnemyRig {
  readonly root: TransformNode;
  private body: TransformNode;
  private parts: Record<string, TransformNode | Mesh> = {};
  private meshes: Mesh[] = [];
  private nodes: TransformNode[] = [];
  private animGroups: AnimationGroup[] = [];
  private currentAnim: AnimationGroup | null = null;
  /** The clip being left behind, which the new one grows over. */
  private fading: AnimationGroup | null = null;
  private fade = 1;
  private fadeSeconds = 0.16;
  /** How fast the clip should run, before a blow freezes it. */
  private tempo = 1;
  private lastState: number = -1;
  private stateFor = 0;
  private from = { x: 0, z: 0, facing: 0, set: false };
  private speed = 0;
  private turning = 0;
  private bank = 0;
  /** Stubby legs can't run that fast: it bounds along instead. How high, and where in the bound it is. */
  private bound = 0;
  private bounding = 0;
  private leap = 0;
  private scale = 1;
  private modelId: string | undefined;
  private modelStarted = false;
  private disposed = false;
  private facing = 0;
  private t = 0;
  private lean = 0;
  private sink = 0;
  private skins: Mesh[] = [];
  /** The last blow: a white flash, a shove backward and a moment frozen in place. */
  private lastHp = -1;
  private flash = 0;
  private recoil = 0;
  private stall = 0;
  private wasDead = false;
  private deadFor = 0;
  private grow = 1;

  constructor(scene: Scene, readonly kind: string) {
    this.root = new TransformNode(`enemy-${kind}`, scene);
    this.body = this.node("body", this.root, 0, 0, 0);
    const add = (name: string, s: Sculpt, material?: ReturnType<typeof mat>) => {
      const mesh = s.build(name, scene, this.body, material);
      this.meshes.push(mesh);
      return mesh;
    };

    const modelId = ENEMY_KINDS[kind]?.model;
    this.modelId = modelId;
    if (modelId) {
      if (kind === "hullbreaker") {
        // Weak point on its back that glows when exposed or staggered.
        const core = new Sculpt();
        core.ball(0, 1.5, -0.95, 0.42, 0.42, 0.22, "#ffb347", 8);
        for (let i = 0; i < 6; i++) core.at(0, 1.5, -1, 0, 0, (i / 6) * Math.PI * 2, () => core.spike(0, 0.34, 0, -0.5, 0, 0, 0.4, 0.1, "#ffe2a0"));
        this.parts.coreLit = add("coreLit", core, mat(scene, "#ffb347", { glow: 1 }));
        (this.parts.coreLit as Mesh).setEnabled(false);
      }
    } else if (kind === "anchor") {
      // An iron mooring as tall as a mast, wrapped in rusted bands and barnacled at the foot.
      const s = new Sculpt(), iron = "#4c545c", rust = "#96603c";
      s.loft([{ y: 0, rx: 1.5, rz: 1.5 }, { y: 0.35, rx: 1.45, rz: 1.45 }, { y: 0.7, rx: 0.9, rz: 0.9 }], iron, { sides: 8 });
      s.loft([{ y: 0.6, rx: 0.72, rz: 0.72 }, { y: 1.6, rx: 0.5, rz: 0.5 }, { y: 3.4, rx: 0.46, rz: 0.46 }, { y: 3.9, rx: 0.66, rz: 0.66 }], iron, { sides: 8 });
      for (const y of [1.3, 2.1, 2.9]) s.loft([{ y, rx: 0.68, rz: 0.68 }, { y: y + 0.12, rx: 0.74, rz: 0.74 }, { y: y + 0.24, rx: 0.68, rz: 0.68 }], rust, { sides: 8 });
      s.ball(0, 4.15, 0, 0.62, 0.42, 0.62, rust, 8);
      for (let i = 0; i < 4; i++) {
        const q = (i / 4) * Math.PI * 2 + 0.4;
        s.spike(Math.sin(q) * 0.5, 3.75, Math.cos(q) * 0.5, Math.cos(q) * 1.25, 0, -Math.sin(q) * 1.25, 1.1, 0.2, iron, 0.2);
        s.ball(Math.sin(q + 0.5) * 1.35, 0.4, Math.cos(q + 0.5) * 1.35, 0.26, 0.2, 0.26, "#b7c2a8", 6);
      }
      add("anchor", s);
    } else if (kind === "heart") {
      // A burning crystal caged in broken stone.
      const core = new Sculpt();
      for (let i = 0; i < 9; i++) {
        const y = 1 - (2 * (i + 0.5)) / 9, q = i * 2.4, w = Math.sqrt(1 - y * y);
        core.spike(Math.cos(q) * w * 0.35, 4 + y * 0.45, Math.sin(q) * w * 0.35, Math.sin(q) * w * 1.4, 0, -Math.cos(q) * w * 1.4 + (y < 0 ? Math.PI * 0.35 : 0), 1.15, 0.36, "#ff8a4d");
      }
      core.ball(0, 4, 0, 0.8, 0.95, 0.8, "#ffb27a", 7);
      this.parts.core = add("heart", core, mat(scene, "#ff6a3d", { glow: 1 }));
      const cage = new Sculpt();
      for (let i = 0; i < 5; i++) {
        const q = (i / 5) * Math.PI * 2;
        cage.spike(Math.cos(q) * 1.25, 2.75, Math.sin(q) * 1.25, -Math.sin(q) * 0.25, 0, Math.cos(q) * 0.25, 2.7, 0.3, i % 2 ? "#6b4a42" : "#7f5a4d", 0.25);
      }
      add("cage", cage);
    } else {
      // Training dummy: a stitched straw figure on a post, with a painted target.
      const s = new Sculpt(), wood = "#8b6a4a", straw = "#dcc684", dark = "#b79a55", cloth = "#b8443a";
      s.loft([{ y: 0, rx: 0.32, rz: 0.32 }, { y: 0.1, rx: 0.3, rz: 0.3 }, { y: 0.16, rx: 0.09, rz: 0.09 }, { y: 1.9, rx: 0.07, rz: 0.07 }], wood, { sides: 7 });
      s.at(0, 1.42, 0, 0, 0, Math.PI / 2, () => s.loft([{ y: -0.68, rx: 0.05, rz: 0.05 }, { y: 0.68, rx: 0.05, rz: 0.05 }], wood, { sides: 6 }));
      s.loft([{ y: 0.72, rx: 0.2, rz: 0.17 }, { y: 0.86, rx: 0.33, rz: 0.25 }, { y: 1.15, rx: 0.3, rz: 0.23 }, { y: 1.42, rx: 0.37, rz: 0.26 }, { y: 1.56, rx: 0.16, rz: 0.14 }], straw, { sides: 9 });
      s.loft([{ y: 1.0, rx: 0.33, rz: 0.26 }, { y: 1.08, rx: 0.33, rz: 0.26 }], wood, { sides: 9 });
      for (const q of [-1, 1]) {
        s.at(q * 0.5, 1.42, 0, 0, 0, Math.PI / 2, () => s.loft([{ y: -0.16, rx: 0.13, rz: 0.13 }, { y: 0.16, rx: 0.12, rz: 0.12 }], straw, { sides: 7 }));
        for (let i = 0; i < 5; i++) s.spike(q * 0.64, 1.42, 0, i * 1.25, 0, -q * 1.35, 0.2, 0.035, dark);
      }
      for (let i = 0; i < 7; i++) s.spike(Math.sin(i * 0.9) * 0.16, 0.78, Math.cos(i * 0.9) * 0.13, Math.cos(i * 0.9) * -0.35 + Math.PI, 0, Math.sin(i * 0.9) * 0.35, 0.24, 0.05, dark);
      s.ball(0, 1.8, 0, 0.21, 0.23, 0.2, straw, 9);
      s.loft([{ y: 1.86, rx: 0.36, rz: 0.36 }, { y: 1.9, rx: 0.2, rz: 0.2 }, { y: 2.08, rx: 0.13, rz: 0.13 }], cloth, { sides: 9 });
      s.at(0, 1.24, 0.235, Math.PI / 2, 0, 0, () => {
        s.loft([{ y: 0, rx: 0.17, rz: 0.17 }, { y: 0.03, rx: 0.16, rz: 0.16 }], "#f4ead6", { sides: 12 });
        s.loft([{ y: 0.02, rx: 0.11, rz: 0.11 }, { y: 0.045, rx: 0.1, rz: 0.1 }], cloth, { sides: 12 });
        s.loft([{ y: 0.03, rx: 0.045, rz: 0.045 }, { y: 0.06, rx: 0.04, rz: 0.04 }], "#ffd36b", { sides: 8 });
      });
      add("dummy", s);
    }
  }

  private async attachModel(scene: Scene, modelId: string) {
    const container = await loadMonsterContainer(scene, modelId);
    if (!container || this.disposed) return;

    const inst = container.instantiateModelsToScene((name) => `${this.root.name}:${name}`, false, { doNotInstantiate: true });
    const holder = new TransformNode(`model-${modelId}`, scene);
    holder.parent = this.body;

    const info = MONSTER_MODELS[modelId];
    const targetH = ENEMY_SIZE[this.kind]?.height ?? 1.4;
    if (info) {
      const rawH = Math.max(0.01, info.max[1] - info.min[1]);
      const scale = targetH / rawH;
      this.scale = scale;
      holder.scaling.set(scale, scale, scale);
      holder.position.y = -info.min[1] * scale;
    }

    for (const rootNode of inst.rootNodes) {
      rootNode.parent = holder;
      for (const m of rootNode.getChildMeshes(false)) {
        m.isPickable = false;
        if (m instanceof Mesh && m.getTotalVertices() > 0) this.skins.push(m);
      }
      this.nodes.push(rootNode as TransformNode);
    }
    this.nodes.push(holder);
    this.animGroups = inst.animationGroups;
    for (const g of this.animGroups) g.stop();
    this.lastState = -1; // trigger initial animation
  }

  private find(candidates: string[]): AnimationGroup | undefined {
    for (const name of candidates) {
      const found = this.animGroups.find((g) => g.name.endsWith(name) || g.name.includes(`:${name}`) || g.name === name);
      if (found) return found;
    }
    return undefined;
  }

  /** One of their gestures, played once: false if they haven't it. */
  private gesture(names: string[]) {
    const known = names.filter((n) => this.animGroups.some((g) => g.name.endsWith(n)));
    if (!known.length) return false;
    const found = this.find([known[Math.floor(Math.random() * known.length)]])!;
    this.playAnim([found.name], false, 0.2);
    this.antic = (found.to - found.from) / (found.targetedAnimations[0]?.animation.framePerSecond || 60) - 0.1;
    return true;
  }
  /** Seconds left of the gesture they are making, and until they feel like the next. */
  private antic = 0;
  private bored = 3 + Math.random() * 9;
  private gloating = 0;
  /** Seconds since they caught sight of someone. */
  private startled = 9;

  /** They have just seen a hero go down. */
  gloat() { this.gloating = 6; }

  /** Move into a clip over `seconds`, rather than snapping to its first pose. */
  private playAnim(candidates: string[], loop: boolean, seconds = 0.16) {
    if (!this.animGroups.length) return;
    const found = this.find(candidates) ?? this.animGroups[0];
    if (found === this.currentAnim) return;
    if (this.fading && this.fading !== found) this.fading.stop();
    this.fading = this.currentAnim;
    this.currentAnim = found;
    this.fadeSeconds = seconds;
    this.fade = this.fading ? 0 : 1;
    this.tempo = 1;
    found.stop();
    found.start(loop, 1);
    found.setWeightForAllAnimatables(this.fading ? 0 : 1);
  }

  /** For checking feet against the ground: the clip, how fast it runs, how fast that carries it, and how fast it's really going. */
  gait() {
    const clip = this.currentAnim?.name.split(":").pop() ?? "", g = this.modelId ? GAITS[this.modelId] : undefined;
    const natural = /Run/.test(clip) ? g?.Run : /walk_loop/.test(clip) ? g?.walk_loop : /Walk/.test(clip) ? g?.Walk : undefined;
    return { clip, tempo: this.tempo, feet: natural ? natural * this.scale * this.tempo : null, speed: this.speed, natural: natural ? natural * this.scale : null };
  }

  private crossFade(dt: number) {
    if (this.fade >= 1) return;
    this.fade = Math.min(1, this.fade + dt / this.fadeSeconds);
    const k = this.fade * this.fade * (3 - 2 * this.fade);
    this.currentAnim?.setWeightForAllAnimatables(k);
    this.fading?.setWeightForAllAnimatables(1 - k);
    if (this.fade >= 1) { this.fading?.stop(); this.fading = null; }
  }

  /** How fast it's really covering ground and turning, whatever the server says it's doing. */
  private measure(e: EnemyView, dt: number) {
    if (this.from.set && dt > 0) {
      const v = Math.hypot(e.x - this.from.x, e.z - this.from.z) / dt;
      if (v < 40) this.speed = damp(this.speed, v, 9, dt);
      this.turning = damp(this.turning, shortestAngle(this.from.facing, this.facing) / dt, 7, dt);
    }
    this.from.x = e.x; this.from.z = e.z; this.from.facing = this.facing; this.from.set = true;
  }

  /** Walking, running or flying at the pace it's going, so its feet hold the ground. */
  private travel(dt = 0) {
    this.bounding = 0;
    this.antic -= dt; this.gloating -= dt;
    if (this.speed < 0.35) {
      if (this.antic > 0) return;
      if (this.gloating > 0 && dt > 0) { this.gloating = 0; if (this.gesture(["Dance", "Wave", "Yes", "roar"])) return; }
      this.bored -= dt;
      if (this.bored <= 0) { this.bored = 7 + Math.random() * 10; if (this.gesture(["Yes", "No", "Wave", "Jump", "roar"])) return; }
    } else this.antic = 0;
    if (this.speed < 0.35) { this.playAnim(IDLE_ANIMS, true, 0.22); return; }
    const gait = this.modelId ? GAITS[this.modelId] : undefined, pace = this.speed / Math.max(0.01, this.scale);
    // A run once a walk would have to hurry.
    const walk = gait?.Walk, run = gait?.Run;
    this.playAnim(walk && (!run || pace < Math.sqrt(walk * run)) ? ["Walk", ...MOVE_ANIMS] : MOVE_ANIMS, true, 0.2);
    const name = this.currentAnim?.name ?? "";
    if (RUNS.test(name)) {
      const natural = /Run/.test(name) ? run : /walk_loop/.test(name) ? gait?.walk_loop : walk;
      this.tempo = natural ? clamp(pace / natural, 0.45, 2.3) : clamp(this.speed / 4, 0.7, 1.8);
      const short = natural ? pace / natural / 2.3 : 1;
      if (short > 1.1) { this.bounding = Math.min(1, (short - 1) * 1.2); this.tempo = 1.7; }
    } else if (FLIES.test(name)) this.tempo = clamp(0.75 + this.speed * 0.09, 0.8, 1.7);
  }

  /** The strike itself: drawn back through the warning, let go as the blow comes. */
  private windUp(ai: keyof typeof WINDUP) {
    const attack = this.find(ATTACK_ANIMS), hit = this.modelId ? GAITS[this.modelId]?.hit : undefined;
    if (!attack || !hit || !this.find(["Attack", "Punch", "Headbutt", "Bite_Front", "bite"])) { this.playAnim(TELEGRAPH_ANIMS, true); return; }
    this.playAnim(ATTACK_ANIMS, false, 0.12);
    // Quick to draw back, then slower and slower until it hangs there.
    const left = 1 - this.stateFor / WINDUP[ai];
    this.tempo = Math.max(0.03, ((2 * hit * COIL) / WINDUP[ai]) * left);
  }

  private node(name: string, parent: TransformNode, x: number, y: number, z: number) {
    const n = new TransformNode(name, this.root.getScene());
    n.parent = parent;
    n.position.set(x, y, z);
    this.nodes.push(n);
    return n;
  }

  /** Where a heavy blow is throwing the body, and how fast it tumbles. */
  private struck = { x: 0, z: 0, t: 9 };
  private flight: { vx: number; vy: number; vz: number; x: number; y: number; z: number; spin: number } | null = null;

  /** A heavy blow from (fromX, fromZ). If it kills, the body is thrown. */
  strike(fromX: number, fromZ: number) {
    const dx = this.root.position.x - fromX, dz = this.root.position.z - fromZ, l = Math.hypot(dx, dz) || 1;
    this.struck = { x: dx / l, z: dz / l, t: 0 };
    this.flash = 1;
    this.jolt(dx, dz);
    this.recoil = Math.max(this.recoil, 1.5); this.recoilV = 0;
  }

  /** An ordinary blow pushing along (x, z), a direction in the world. */
  jolt(x: number, z: number) {
    const l = Math.hypot(x, z) || 1, s = Math.sin(this.facing), c = Math.cos(this.facing);
    this.push = { x: (x * c - z * s) / l, z: (x * s + z * c) / l };
    this.pushed = 0;
  }
  /** Which way the last blow shoved, as seen by the one it hit, and how long ago. */
  private push = { x: 0, z: -1 };
  private pushed = 9;
  private recoilV = 0;

  /** React to losing health since the last frame. */
  private react(e: EnemyView, dt: number) {
    if (this.lastHp >= 0 && e.hp < this.lastHp && e.state !== EnemyState.Dead) {
      const share = Math.min(1, ((this.lastHp - e.hp) / Math.max(1, e.maxHp)) * 4);
      this.flash = 1;
      this.recoil = Math.max(this.recoil, 0.75 + share * 0.45); this.recoilV = 0;
      if (this.pushed > 0.15) this.push = { x: 0, z: -1 };
      this.stall = 0.06 + share * 0.05;
    }
    this.lastHp = e.hp;
    const lit = this.flash > 0.02;
    this.flash *= Math.exp(-14 * dt);
    // Knocked off balance, back past upright, and still: a spring, not a slide.
    this.pushed += dt;
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.recoilV += (-230 * this.recoil - 15 * this.recoilV) * h;
      this.recoil += this.recoilV * h;
    }
    // For its first moments the flash is on but unseen, so its shader is ready before the first blow.
    if (lit || this.overlaid || this.t < 2) {
      const on = this.flash > 0.02 || this.t < 2;
      this.overlaid = on;
      for (const m of this.skins.length ? this.skins : this.meshes) {
        m.renderOverlay = on;
        m.overlayColor = FLASH;
        m.overlayAlpha = this.flash * 0.75;
      }
    }
    const frozen = this.stall > 0;
    this.stall -= dt;
    const tempo = frozen ? 0.02 : this.tempo;
    if (this.currentAnim && Math.abs(this.currentAnim.speedRatio - tempo) > 0.01) this.currentAnim.speedRatio = tempo;
    // Size of the target decides how far it's shoved: a boss barely moves.
    const heavy = (ENEMY_SIZE[this.kind]?.radius ?? 1) > 1.6 ? 0.35 : 1;
    this.body.position.z = this.push.z * this.recoil * 0.38 * heavy;
    const squash = Math.max(0.002, this.flash * 0.1 * heavy); // never quite even, as in CharacterRig
    if (this.kind !== "heart") this.body.scaling.set(1 + squash, 1 - squash, 1 + squash);
    return heavy;
  }
  private overlaid = false;

  /** `tremble`: 0–1 while time stands still for a blow, so the struck shake in place. */
  update(e: EnemyView, dt: number, camDist = 0, tremble = 0) {
    this.t += dt;
    const heavy = this.react(e, dt);
    this.root.position.set(e.x, e.y - this.sink, e.z);
    this.facing += shortestAngle(this.facing, e.facing) * (1 - Math.exp(-10 * dt));
    this.root.rotation.y = this.facing;

    if (this.modelId && !this.modelStarted && camDist < 170) {
      this.modelStarted = true;
      void this.attachModel(this.root.getScene(), this.modelId);
    }

    const dead = e.state === EnemyState.Dead;
    // Fall first, then sink out of sight. A monster that returns grows out of the ground.
    this.deadFor = dead ? this.deadFor + dt : 0;
    if (this.wasDead && !dead) this.grow = 0;
    this.wasDead = dead;
    this.grow = Math.min(1, this.grow + dt * 2.5);
    const g = 1 - (1 - this.grow) ** 3;
    this.root.scaling.set(g, g, g);
    this.sink = dead ? Math.min(3, Math.max(0, this.deadFor - 0.7) * 2.2) : 0;
    const far = this.modelId ? camDist > 240 : false;
    this.root.setEnabled(!far && !(dead && this.sink >= 3));
    if (far) return;

    this.measure(e, dt);
    const ai = ENEMY_KINDS[this.kind]?.ai;
    // Caught sight of someone: they start, and come down ready for a fight.
    this.startled = e.state === EnemyState.Chase && this.lastState === EnemyState.Idle && this.speed < 1.5 ? 0 : this.startled + dt;
    this.stateFor = e.state === this.lastState ? this.stateFor + dt : 0;
    if (this.animGroups.length) {
      const fresh = e.state !== this.lastState;
      this.lastState = e.state;
      switch (e.state) {
        case EnemyState.Idle: this.travel(dt); break; // strolling home, or standing
        case EnemyState.Chase: this.antic = 0; this.travel(); break;
        case EnemyState.Telegraph: this.windUp(ai ?? "wretch"); break;
        case EnemyState.Attack:
          // A charge is run, not punched; everything else lets its blow go.
          if (ai === "hullbreaker" && this.stateFor < 0.9) this.travel();
          else if (fresh || ai === "hullbreaker") { this.playAnim(ATTACK_ANIMS, false, 0.08); this.tempo = SNAP; }
          break;
        case EnemyState.Stagger:
        case EnemyState.Exposed: if (fresh) this.playAnim(STAGGER_ANIMS, true, 0.1); break;
        case EnemyState.Dead: if (fresh) this.playAnim(DEAD_ANIMS, false, 0.1); break;
      }
      this.crossFade(dt);
    } else this.lastState = e.state;

    let lean = 0, wobble = 0;
    if (this.kind === "hullbreaker" || ai === "hullbreaker") {
      const exposed = e.state === EnemyState.Exposed || e.state === EnemyState.Stagger;
      lean = e.state === EnemyState.Telegraph ? -0.15 : e.state === EnemyState.Attack ? 0.35 : exposed ? 0.3 : 0;
      if (this.parts.coreLit) (this.parts.coreLit as Mesh).setEnabled(exposed && Math.sin(this.t * 10) > -0.6);
      if (e.state === EnemyState.Telegraph) wobble = Math.sin(this.t * 30) * 0.03;
    } else if (ai === "wretch" || ai === "flyer" || ai === "sea") {
      lean = e.state === EnemyState.Telegraph ? -0.35 : e.state === EnemyState.Attack ? 0.25 : 0;
      if (e.state === EnemyState.Telegraph) wobble = Math.sin(this.t * 40) * 0.04;
    }

    if (this.kind === "heart") {
      const pulse = 1 + Math.sin(this.t * (e.state === EnemyState.Exposed ? 9 : 3)) * 0.08;
      this.body.scaling.set(pulse, pulse, pulse);
      this.body.rotation.y += dt * 0.8;
    }
    if (e.state === EnemyState.Stagger) { lean = -0.25; wobble = Math.sin(this.t * 12) * 0.12; }
    this.lean = damp(this.lean, lean, 10, dt);
    this.body.rotation.x = this.lean + this.push.z * this.recoil * 0.42 * heavy;
    // Wings and fins bank into a turn; feet lean into it a little. Fliers pitch forward as they speed up.
    const airborne = ai === "flyer" || ai === "sea";
    this.bank = damp(this.bank, dead ? 0 : clamp(-this.turning * (airborne ? 0.22 : 0.07) * Math.min(1, this.speed / 3), airborne ? -0.6 : -0.18, airborne ? 0.6 : 0.18), 6, dt);
    if (airborne && !dead && e.state === EnemyState.Chase) this.body.rotation.x += Math.min(0.28, this.speed * 0.035);
    this.body.rotation.z = wobble + this.bank - this.push.x * this.recoil * 0.42 * heavy;
    if (e.state !== EnemyState.Chase && e.state !== EnemyState.Idle) this.bounding = 0;
    this.bound = damp(this.bound, this.bounding, 9, dt);
    if (this.bound > 0.02) {
      // Up and over, a crouch as it lands, nose down as it falls.
      this.leap = (this.leap + dt * 2.9) % 1;
      const up = 4 * this.leap * (1 - this.leap), landing = Math.max(0, 1 - up * 4), size = ENEMY_SIZE[this.kind]?.height ?? 1.4;
      this.body.position.y = up * this.bound * size * 0.3;
      this.body.rotation.x += (this.leap - 0.5) * 0.5 * this.bound;
      const squat = landing * 0.14 * this.bound;
      this.body.scaling.x *= 1 + squat; this.body.scaling.z *= 1 + squat; this.body.scaling.y *= 1 - squat;
    } else this.body.position.y = 0;
    if (this.startled < 0.42 && !dead && this.kind !== "heart") {
      const u = this.startled / 0.42, hop = u < 0.25 ? 0 : Math.sin(((u - 0.25) / 0.75) * Math.PI), dipped = u < 0.25 ? Math.sin((u / 0.25) * Math.PI) : 0;
      this.body.position.y += hop * 0.32 * heavy * (ENEMY_SIZE[this.kind]?.height ?? 1.4);
      const tall = 1 + hop * 0.1 - dipped * 0.16, wide = 1 / Math.sqrt(tall);
      this.body.scaling.x *= wide; this.body.scaling.z *= wide; this.body.scaling.y *= tall;
      this.body.rotation.x -= hop * 0.18;
    }
    // Struck hard: shiver through the freeze, then fly if that was the end of it.
    this.struck.t += dt;
    const shiver = tremble && this.struck.t < 0.05 ? (Math.random() - 0.5) * 0.2 * tremble * heavy : 0;
    this.body.position.x = shiver + this.push.x * this.recoil * 0.3 * heavy;
    if (dead && !this.flight && this.struck.t < 0.4 && heavy === 1 && this.kind !== "heart" && this.kind !== "dummy") {
      this.flight = { vx: this.struck.x * 13, vy: 8, vz: this.struck.z * 13, x: 0, y: 0, z: 0, spin: 0 };
    }
    if (!dead) this.flight = null;
    const f = this.flight;
    if (f) {
      if (f.y >= 0) { f.vy -= 24 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.spin += dt * 9; }
      this.root.position.x += f.x; this.root.position.y += Math.max(0, f.y); this.root.position.z += f.z;
      this.body.rotation.x -= Math.min(Math.PI * 2, f.spin);
    }
  }

  dispose() {
    this.disposed = true;
    for (const g of this.animGroups) g.dispose();
    for (const m of this.meshes) m.dispose();
    for (const n of this.nodes) if (!n.isDisposed()) n.dispose();
    this.root.dispose();
  }
}
