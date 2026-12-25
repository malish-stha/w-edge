import type { Scene } from "@babylonjs/core/scene.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder.js";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder.js";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { ANCHORS, BossPhase, COLOSSUS, COLOSSUS_BODY, colossusPlacement, kd, kh, type ColossusBone } from "@worlds-edge/shared";
import type { Dressing } from "./dressing.ts";
import type { BossView, EnemyView } from "../session.ts";
import type { Daylight } from "./daylight.ts";
import type { Effects } from "./effects.ts";
import { Breaker, type BreakerQuality } from "./breaker.ts";

const damp = (c: number, t: number, rate: number, dt: number) => c + (t - c) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type MoveName = "idle" | "slam" | "sweep" | "call" | "flinch" | "break" | "exposed" | "fall";
interface Move { length: number; loop: boolean; hit: number | null; frames: number[][] }
/** Written by scripts/blender/colossus.py. */
interface Moves { fps: number; joints: Record<ColossusBone, [number, number, number]>; shoulder: Record<"L" | "R", [number, number, number]>; moves: Record<MoveName, Move> }
/** Numbers in a frame: hips move 0–2, hips/chest/head turns 3–14, left elbow and hand 15–20, right 21–26, aim 27. */
const FRAME = 28;
const TURNS = [3, 7, 11];

let loading: Promise<Moves> | null = null;
const loadMoves = () => (loading ??= fetch(`${import.meta.env.BASE_URL}anim/colossus.json`).then((r) => {
  if (!r.ok) throw new Error(`colossus.json: ${r.status}`);
  return r.json() as Promise<Moves>;
}).catch((err) => { loading = null; throw err; }));

/** The boulders of an arm, shoulder to fist: [how far along it, model, length, width]. */
const ARM_STONES: Array<[number, string, number, number]> = [
  [0.13, kh("mountain_B"), 4.2, 4.4], [0.33, kh("mountain_C"), 4, 3.7], [0.52, kh("mountain_B"), 3.8, 3.9], [0.7, kh("mountain_C"), 3.8, 3.5], [0.85, kh("mountain_B"), 3, 3.9], [1, kh("mountain_A"), 6.4, 7.6],
];
const LINKS = 14;

interface Stone { bone: ColossusBone | null; local: Matrix; arm: number; along: number; length: number; size: Vector3; mid: Vector3; twist: number }
interface Batch { stones: Stone[]; mesh: Mesh; matrices: Float32Array }
export interface ColossusStage {
  scene: Scene; dressing: Dressing; effects: Effects; day: Daylight; quality: BreakerQuality;
  /** Something heavy landed: shake the camera and sound it. */
  thud(x: number, y: number, z: number, strength: number, range: number): void;
}

/**
 * The Drowned Colossus: stones from the packs, moved by animations made in
 * Blender. The body leans and turns on three joints; each arm is a string of
 * boulders held together by tide-light, so a fist can fly out to a platform and
 * be hauled back. The server decides when a blow lands; the moves are timed so
 * the fist is down on that very frame. It also draws the chest plate, the eyes,
 * the anchor chains and the wave.
 */
export class ColossusRig {
  private scene: Scene;
  private bones = {} as Record<ColossusBone, TransformNode>;
  private batches: Batch[] = [];
  private links: Mesh;
  private linkMatrices = new Float32Array(LINKS * 2 * 16);
  private plate: TransformNode;
  private meshes: Mesh[] = [];
  private eyes: Mesh[] = [];
  private glow: StandardMaterial;
  private linkGlow: StandardMaterial;
  private chains: LinesMesh[] = [];
  private breaker: Breaker;
  private moves: Moves | null = null;
  private move: MoveName = "idle";
  private at = 0;
  /** The pose shown, and the one a new move blends from. */
  private pose = new Float32Array(FRAME);
  private from = new Float32Array(FRAME);
  private blend = 1;
  /** Which way the blow goes (radians from straight ahead), and whether the left arm throws it. */
  private aim = 0;
  private lefty = false;
  private heat = 0;
  private watch = 0;
  private last: { phase: number; anchors: number; exposed: number; slam: number; sweep: number; wave: number } | null = null;
  private calls = -1;
  private arms = [0, 1].map(() => ({ shoulder: new Vector3(), elbow: new Vector3(), hand: new Vector3(), was: new Vector3(), speed: 0 }));
  private t = 0;
  private disposed = false;

  constructor(private stage: ColossusStage) {
    const { scene, dressing } = stage;
    this.scene = scene;
    const node = (name: string, parent: TransformNode | null) => {
      const n = new TransformNode(`colossus-${name}`, scene);
      n.parent = parent;
      n.rotationQuaternion = Quaternion.Identity();
      return n;
    };
    const root = node("root", null), hips = node("hips", root), chest = node("chest", hips), head = node("head", chest);
    this.bones = { root, hips, chest, head };
    this.plate = node("plate", chest);
    this.plate.rotationQuaternion = null;

    this.glow = this.lit("eyes");
    this.linkGlow = this.lit("links");
    for (const side of [-1, 1]) {
      const eye = CreateSphere(`eye${side}`, { diameterX: 1.25, diameterY: 0.62, diameterZ: 0.5, segments: 6 }, scene);
      eye.parent = head; eye.material = this.glow; eye.isPickable = false;
      eye.metadata = side;
      this.meshes.push(eye); this.eyes.push(eye);
    }
    // Cords of tide-light between the boulders: every piece of both arms in one draw.
    this.links = CreateCylinder("colossus-links", { height: 1, diameter: 1, tessellation: 6, cap: 0 }, scene);
    this.links.material = this.linkGlow;
    this.links.thinInstanceSetBuffer("matrix", this.linkMatrices, 16, false);
    this.links.isPickable = false; this.links.alwaysSelectAsActiveMesh = true;
    this.meshes.push(this.links);

    for (const [i, a] of ANCHORS.entries()) {
      const line = CreateLines(`chain${i}`, { points: this.chainPoints(a, new Vector3(0, 0, 0)), updatable: true }, scene);
      line.color = new Color3(0.25, 0.22, 0.2);
      line.isPickable = false;
      this.chains.push(line);
    }
    this.breaker = new Breaker(scene, stage.day, stage.effects.particles, stage.quality);
    void loadMoves().then((m) => { if (!this.disposed) this.assemble(m, dressing); }, (err) => console.warn("The Colossus can't move:", err));
  }

  private lit(name: string) {
    const m = new StandardMaterial(`colossus-${name}`, this.scene);
    m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(0.5, 0.91, 1);
    return m;
  }

  /** The joints are known once the moves have loaded; then the stones can hang from them. */
  private assemble(moves: Moves, dressing: Dressing) {
    const joint = (b: ColossusBone) => Vector3.FromArray(moves.joints[b]);
    this.bones.root.position.copyFrom(joint("root"));
    this.bones.hips.position.copyFrom(joint("hips").subtract(joint("root")));
    this.bones.chest.position.copyFrom(joint("chest").subtract(joint("hips")));
    this.bones.head.position.copyFrom(joint("head").subtract(joint("chest")));
    this.plate.position.copyFrom(new Vector3(0, 11, 4.9).subtract(joint("chest")));
    for (const eye of this.eyes) eye.position.copyFrom(new Vector3(eye.metadata * 1.15, 25.7, 2.15).subtract(joint("head")));
    this.moves = moves;
    this.sample("idle", 0, this.pose);

    const wanted = new Map<string, Stone[]>();
    const add = (model: string, stone: Partial<Stone>) => {
      const list = wanted.get(model) ?? [];
      list.push({ bone: null, local: Matrix.Identity(), arm: 0, along: 0, length: 0, size: Vector3.One(), mid: Vector3.Zero(), twist: 0, ...stone });
      wanted.set(model, list);
    };
    for (const part of COLOSSUS_BODY) {
      const p = colossusPlacement(part);
      if (!p) continue;
      const j = joint(part.bone);
      add(part.model, { bone: part.bone, local: Matrix.Compose(new Vector3(p.sx, p.sy, p.sz), Quaternion.Identity(), new Vector3(p.x - j.x, p.y - j.y, p.z - j.z)) });
    }
    for (const arm of [0, 1]) for (const [i, [along, model, length, width]] of ARM_STONES.entries()) add(model, { arm, along, length, size: new Vector3(width, length, width), twist: i * 1.9 + arm });

    for (const [model, stones] of wanted) {
      void dressing.instance(model).then((mesh) => {
        if (!mesh || this.disposed) { mesh?.dispose(); return; }
        mesh.makeGeometryUnique();
        const box = mesh.getBoundingInfo().boundingBox, size = box.maximum.subtract(box.minimum), mid = box.maximum.add(box.minimum).scale(0.5);
        for (const s of stones) if (!s.bone) { s.size.divideInPlace(size); s.mid.copyFrom(mid); }
        const matrices = new Float32Array(stones.length * 16), colours = new Float32Array(stones.length * 4);
        for (let i = 0; i < stones.length; i++) { const b = 0.93 + ((i * 0.618) % 1) * 0.16; colours.set([b, b, b * 1.03, 1], i * 4); }
        mesh.thinInstanceSetBuffer("matrix", matrices, 16, false);
        mesh.thinInstanceSetBuffer("color", colours, 4, true);
        mesh.alwaysSelectAsActiveMesh = true;
        this.meshes.push(mesh);
        this.batches.push({ stones, mesh, matrices });
      });
    }
    void dressing.instance(kd("wall_cracked")).then((m) => {
      if (!m || this.disposed) { m?.dispose(); return; }
      const b = m.getBoundingInfo().boundingBox, size = b.maximum.subtract(b.minimum), mid = b.maximum.add(b.minimum).scale(0.5);
      m.parent = this.plate;
      m.scaling.set(8.5 / size.x, 9 / size.y, 0.8 / size.z);
      m.position.set(-mid.x * m.scaling.x, 4.5 - mid.y * m.scaling.y, -mid.z * m.scaling.z);
      this.meshes.push(m);
    });
  }

  // --- Choosing and reading moves --------------------------------------------------------------

  private play(move: MoveName, at = 0, seconds = 0.25) {
    if (!this.moves) return;
    this.from.set(this.pose);
    this.blend = 0;
    this.blendRate = 1 / seconds;
    this.move = move;
    this.at = at;
  }
  private blendRate = 4;

  /** A move's pose at `t` seconds, mirrored when the left arm leads. */
  private sample(name: MoveName, t: number, out: Float32Array) {
    const { fps, moves } = this.moves!, m = moves[name], last = m.frames.length - 1;
    const f = m.loop ? (t * fps) % last : clamp(t * fps, 0, last), i = Math.min(last - 1, Math.floor(f)), k = f - i;
    const a = m.frames[i], b = m.frames[i + 1];
    for (let n = 0; n < FRAME; n++) out[n] = a[n] + (b[n] - a[n]) * k;
    if (!this.lefty || (name !== "slam")) return;
    out[0] = -out[0];
    for (const q of TURNS) { out[q + 1] = -out[q + 1]; out[q + 2] = -out[q + 2]; }
    for (let n = 15; n < 21; n++) { const l = out[n]; out[n] = out[n + 6]; out[n + 6] = l; }
    for (const n of [15, 18, 21, 24]) out[n] = -out[n];
  }

  /** What the fight says it should be doing. */
  private direct(boss: BossView, dt: number) {
    const was = this.last ?? { phase: boss.phase, anchors: boss.anchorsLeft, exposed: boss.exposed, slam: -1, sweep: -1, wave: boss.wave };
    const moves = this.moves!.moves, before = this.at;
    this.at += dt;
    const slumped = boss.exposed > 0 || boss.phase === BossPhase.Flight;
    if (boss.phase === BossPhase.Cleared) {
      if (this.move !== "fall") this.play("fall", this.last ? 0 : moves.fall.length, 0.3);
    } else if (slumped) {
      if (this.move !== "break" && this.move !== "exposed") this.play(this.last ? "break" : "exposed", 0, 0.12);
    } else if (boss.slamT >= 0 && was.slam < 0) {
      this.aim = Math.atan2(boss.slamX, boss.slamZ);
      this.lefty = this.aim < 0;
      this.play("slam", COLOSSUS.slam.telegraph - boss.slamT);
    } else if (boss.sweepT >= 0 && was.sweep < 0) {
      this.play("sweep", COLOSSUS.sweep.telegraph - boss.sweepT);
    } else if (boss.phase === BossPhase.Wave && boss.wave < 0 && (was.phase !== boss.phase || was.wave >= 0)) {
      this.calls = was.phase !== boss.phase ? 0 : 0.5; // it draws breath between waves
    } else if (boss.anchorsLeft < was.anchors && boss.slamT < 0) this.play("flinch", 0, 0.07);
    // The plate has closed again, or the party fell and the fight began afresh.
    if (!slumped && boss.phase !== BossPhase.Cleared && (this.move === "exposed" || this.move === "break" || this.move === "fall")) this.play("idle", 0, 0.6);
    if (this.calls >= 0 && boss.phase === BossPhase.Wave) {
      this.calls -= dt;
      if (this.calls < 0) this.play("call");
    }
    // The server's clock rules: nudge ours so the fist and the hit land together.
    const due = this.move === "slam" && boss.slamT >= 0 ? COLOSSUS.slam.telegraph - boss.slamT : this.move === "sweep" && boss.sweepT >= 0 ? COLOSSUS.sweep.telegraph - boss.sweepT : null;
    if (due !== null) this.at += clamp(due - this.at, -0.5, 0.5) * Math.min(1, dt * 12);
    const m = moves[this.move];
    if (m.hit && this.at >= m.hit && before < m.hit && this.at - before < 0.5) this.landed();
    if (!m.loop && this.at >= m.length && this.move !== "fall") this.play(slumped ? "exposed" : "idle", 0, 0.35);
    this.last = { phase: boss.phase, anchors: boss.anchorsLeft, exposed: boss.exposed, slam: boss.slamT, sweep: boss.sweepT, wave: boss.wave };
  }

  /** The blow arrives. The server's own ring draws the damage; this is the weight behind it. */
  private landed() {
    const { effects, thud } = this.stage;
    if (this.move === "slam") {
      const x = Math.sin(this.aim) * 42, z = Math.cos(this.aim) * 42;
      effects.crack(x, 8, z, 8.5, "#7fe8ff", 2.4);
      effects.rubble(x, 8, z, 22, { radius: 3.4, speed: 17, size: 0.95, life: 1.7 });
      effects.star(x, 11, z, 4.5, "#d8fbff", 0.2);
      effects.wave(x, 8.1, z, 13, "#d8fbff", 0.6);
      effects.splash(x * 1.24, 0, z * 1.24, 7);
      thud(x, 8, z, 0.55, 60);
    } else if (this.move === "sweep") {
      effects.wave(0, 9.5, 0, COLOSSUS.sweep.radius + 2, "#d8fbff", 0.55);
      thud(0, 9, 0, 0.3, 60);
    } else if (this.move === "call") {
      for (const arm of this.arms) {
        effects.splash(arm.hand.x, 0, arm.hand.z, 9);
        effects.wave(arm.hand.x, 0.4, arm.hand.z, 22, "#c5eef5", 1.2);
      }
      thud(0, 4, 14, 0.4, 110);
    }
  }

  // --- Drawing ---------------------------------------------------------------------------------

  update(boss: BossView, enemies: EnemyView[], player: { x: number; z: number } | null, camera: Vector3, dt: number) {
    this.t += dt;
    this.breaker.update(boss.wave, boss.waveDirX, boss.waveDirZ, camera, dt);
    for (const [i, line] of this.chains.entries()) {
      const anchor = enemies.find((e) => e.id === `anchor${i}`);
      line.setEnabled(!!anchor && anchor.state !== 6);
    }
    this.plate.rotation.x = damp(this.plate.rotation.x, boss.exposed > 0 ? 1.5 : 0, 6, dt);
    this.plate.setEnabled(boss.phase < BossPhase.Flight);
    if (!this.moves) return;

    this.direct(boss, dt);
    this.sample(this.move, this.at, this.pose);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * this.blendRate);
      const k = this.blend * this.blend * (3 - 2 * this.blend);
      for (const q of TURNS) {
        // The short way round.
        let dot = 0;
        for (let n = q; n < q + 4; n++) dot += this.from[n] * this.pose[n];
        if (dot < 0) for (let n = q; n < q + 4; n++) this.from[n] = -this.from[n];
      }
      for (let n = 0; n < FRAME; n++) this.pose[n] = this.from[n] + (this.pose[n] - this.from[n]) * k;
    }
    this.stand(boss, player, dt);
    this.reach(dt);
    this.shine(boss, dt);
  }

  /** How far the chest has carried the heart from where the server keeps it. */
  heartShift(out: Vector3): Vector3 {
    if (!this.moves) return out.setAll(0);
    const h = COLOSSUS.heart, j = this.moves.joints.chest;
    Vector3.TransformCoordinatesFromFloatsToRef(h.x - j[0], h.y - j[1], h.z - j[2], this.bones.chest.getWorldMatrix(), out);
    return out.subtractFromFloatsToRef(h.x, h.y, h.z, out);
  }

  private stand(boss: BossView, player: { x: number; z: number } | null, dt: number) {
    const p = this.pose, j = this.moves!.joints, aim = p[27];
    this.bones.hips.position.set(j.hips[0] - j.root[0] + p[0], j.hips[1] - j.root[1] + p[1], j.hips[2] - j.root[2] + p[2]);
    // Between blows it watches you; as it strikes, it looks where it's striking.
    const see = player && boss.phase < BossPhase.Flight && boss.exposed <= 0 ? clamp(Math.atan2(player.x, player.z), -0.75, 0.75) : 0;
    this.watch = damp(this.watch, see, 1.6, dt);
    const twist = [0.1, 0.38].map((k) => clamp(this.aim, -1.6, 1.6) * k * aim);
    const look = this.watch * (1 - aim) * 0.8 + clamp(this.aim, -1.4, 1.4) * 0.35 * aim;
    for (const [i, name] of (["hips", "chest", "head"] as const).entries()) {
      const q = this.bones[name].rotationQuaternion!, o = TURNS[i];
      q.set(p[o], p[o + 1], p[o + 2], p[o + 3]).normalize();
      Quaternion.RotationAxisToRef(Vector3.UpReadOnly, i === 2 ? look : twist[i], this.spare);
      this.spare.multiplyToRef(q, q);
    }
    for (const b of ["root", "hips", "chest", "head"] as const) this.bones[b].computeWorldMatrix(true);
    for (const [i, a] of ANCHORS.entries()) if (this.chains[i].isEnabled()) {
      CreateLines(`chain${i}`, { points: this.chainPoints(a, Vector3.TransformCoordinates(this.tmp.set((Math.sign(a.x) * 5 || 0), 1.5, a.z > 0 ? 3.5 : -3), this.bones.chest.getWorldMatrix())), instance: this.chains[i] });
    }
  }
  private spare = new Quaternion();
  private tmp = new Vector3();

  private chainPoints(a: { x: number; y: number; z: number }, end: Vector3) {
    // A heavy chain sags, and sways a little.
    return Array.from({ length: 9 }, (_, i) => {
      const k = i / 8, sag = Math.sin(k * Math.PI);
      return new Vector3(a.x + (end.x - a.x) * k + Math.sin(this.t * 1.1 + a.x) * 0.2 * sag, a.y + 2.5 + (end.y - a.y - 2.5) * k - sag * 1.8, a.z + (end.z - a.z) * k);
    });
  }

  /** Hang each arm's boulders along a curve through shoulder, elbow and fist. */
  private reach(dt: number) {
    const p = this.pose, turn = this.aim * p[27], c = Math.cos(turn), s = Math.sin(turn);
    const chest = this.bones.chest.getWorldMatrix(), cj = this.moves!.joints.chest;
    const point = (o: number, out: Vector3) => out.set(p[o] * c + p[o + 2] * s, p[o + 1], p[o + 2] * c - p[o] * s);
    const { particles } = this.stage.effects;
    for (const [i, arm] of this.arms.entries()) {
      // During a slam only the arm throwing it swings round to the target; the other stays home.
      const free = this.move === "slam" && (i === 0) !== this.lefty;
      const o = i === 0 ? 15 : 21, sh = this.moves!.shoulder[i === 0 ? "L" : "R"];
      if (free) { arm.elbow.set(p[o], p[o + 1], p[o + 2]); arm.was.copyFrom(arm.hand); arm.hand.set(p[o + 3], p[o + 4], p[o + 5]); }
      else { point(o, arm.elbow); arm.was.copyFrom(arm.hand); point(o + 3, arm.hand); }
      Vector3.TransformCoordinatesFromFloatsToRef(sh[0] - cj[0], sh[1] - cj[1], sh[2] - cj[2], chest, arm.shoulder);
      arm.speed = dt > 0 ? Vector3.Distance(arm.hand, arm.was) / dt : 0;
      // A fast fist tears the air behind it.
      if (arm.speed > 90 && this.t > 1) {
        const h = arm.hand, w = arm.was;
        for (const [up, width, alpha] of [[0, 2.6, 0.5], [1.7, 0.7, 0.7], [-1.7, 0.7, 0.7]]) {
          // Each streak starts well back in the last one, so they join up.
          const x = w.x - (h.x - w.x) * 0.8, y = w.y - (h.y - w.y) * 0.8 + up, z = w.z - (h.z - w.z) * 0.8;
          particles.line(x, y, z, h.x, h.y + up, h.z, up ? "#f2fbff" : "#7fe8ff", width, 0.26, alpha * 0.7);
        }
      }
    }
    const spots = this.spots, m = this.matrix;
    for (const batch of this.batches) {
      for (const [n, st] of batch.stones.entries()) {
        if (st.bone) st.local.multiplyToRef(this.bones[st.bone].getWorldMatrix(), m);
        else {
          const arm = this.arms[st.arm], reach = Vector3.Distance(arm.shoulder, arm.elbow) + Vector3.Distance(arm.elbow, arm.hand);
          this.curve(arm, st.along, spots[0]);
          this.curve(arm, Math.max(0, st.along - 0.06), spots[1]);
          this.curve(arm, Math.min(1, st.along + 0.06), spots[2]);
          spots[1].subtractInPlace(spots[2]).normalize(); // up the arm, toward the shoulder
          this.orient(spots[1], st.twist);
          // Hauled out straight, the stones stretch a little; the light fills the rest.
          const long = clamp(reach / 19, 0.92, 1.3);
          this.scale.set(st.size.x, st.size.y * (st.along === 1 ? 1 : long), st.size.z);
          Matrix.ComposeToRef(this.scale, this.spare, Vector3.ZeroReadOnly, m);
          Vector3.TransformNormalToRef(st.mid, m, spots[2]);
          m.setTranslationFromFloats(spots[0].x - spots[2].x, spots[0].y - spots[2].y, spots[0].z - spots[2].z);
        }
        m.copyToArray(batch.matrices, n * 16);
      }
      batch.mesh.thinInstanceBufferUpdated("matrix");
    }
    for (const [i, arm] of this.arms.entries()) for (let n = 0; n < LINKS; n++) {
      this.curve(arm, n / LINKS, spots[0]); this.curve(arm, (n + 1) / LINKS, spots[1]);
      const len = Vector3.Distance(spots[0], spots[1]), w = 0.75 + Math.sin(this.t * 5 + n * 1.7 + i) * 0.14 + this.heat * 0.45;
      spots[2].copyFrom(spots[1]).subtractInPlace(spots[0]).normalize();
      this.orient(spots[2], 0);
      spots[0].addInPlace(spots[1]).scaleInPlace(0.5);
      Matrix.ComposeToRef(this.scale.set(w, len * 1.05, w), this.spare, spots[0], m);
      m.copyToArray(this.linkMatrices, (i * LINKS + n) * 16);
    }
    this.links.thinInstanceBufferUpdated("matrix");
  }
  private spots = [new Vector3(), new Vector3(), new Vector3()];
  private matrix = new Matrix();
  private scale = new Vector3();

  /** Into `spare`: the turn that stands y along `up`, spun by `twist`. */
  private orient(up: Vector3, twist: number) {
    Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, up, this.spare);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, twist, this.spin);
    this.spare.multiplyToRef(this.spin, this.spare);
  }
  private spin = new Quaternion();

  /** A point `k` along the arm: a smooth curve that passes through the elbow. */
  private curve(arm: { shoulder: Vector3; elbow: Vector3; hand: Vector3 }, k: number, out: Vector3) {
    const a = (1 - k) * (1 - 2 * k), b = 4 * k * (1 - k), c = k * (2 * k - 1), { shoulder: s, elbow: e, hand: h } = arm;
    out.set(s.x * a + e.x * b + h.x * c, s.y * a + e.y * b + h.y * c, s.z * a + e.z * b + h.z * c);
  }

  /** Tide-light in its eyes and joints burns amber as a blow comes, and dies with it. */
  private shine(boss: BossView, dt: number) {
    const m = this.moves!.moves[this.move];
    const winding = m.hit && this.at < m.hit + 0.15 ? Math.min(1, this.at / (m.hit * 0.6)) : 0;
    this.heat = damp(this.heat, winding, winding > this.heat ? 6 : 3, dt);
    const dead = boss.phase === BossPhase.Cleared, life = dead ? Math.max(0, 1 - this.at / 2.4) : boss.phase === BossPhase.Flight ? 0.35 : boss.exposed > 0 ? 0.4 + Math.sin(this.t * 13) * 0.12 : 1;
    const h = this.heat, beat = 0.86 + Math.sin(this.t * 2.2) * 0.14;
    this.glow.emissiveColor.set((0.5 + 0.5 * h) * life, (0.91 - 0.36 * h) * life, (1 - 0.8 * h) * life);
    this.linkGlow.emissiveColor.set((0.12 + 0.88 * h) * life * beat, (0.6 - 0.12 * h) * life * beat, (0.72 - 0.58 * h) * life * beat);
    for (const eye of this.eyes) { eye.setEnabled(life > 0.02); eye.scaling.setAll(1 + h * 0.35); }
    this.links.setEnabled(life > 0.02);
  }

  dispose() {
    this.disposed = true;
    for (const m of this.meshes) m.dispose();
    for (const l of this.chains) l.dispose();
    this.breaker.dispose();
    this.glow.dispose(); this.linkGlow.dispose();
    this.bones.root.dispose();
  }
}
