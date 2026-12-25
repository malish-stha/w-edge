import type { Scene } from "@babylonjs/core/scene.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder.js";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { FINISHER_WINDUP, Mode, SEA_LEVEL, WINDUP, groundHeightAt, type SkillFxKind, type World } from "@worlds-edge/shared";
import type { PlayerView } from "../session.ts";
import { PowerPose, type MoveName } from "./power-moves.ts";
import { Cape, ELBOW, KNEE, GOLD, LEATHER_DARK, STEEL, STEEL_DARK, buildHero } from "./hero.ts";
import { Sculpt } from "./sculpt.ts";

interface MatOptions { alpha?: number; glow?: number; twoSided?: boolean }

/** Shared, frozen materials: characters with the same colours reuse them. */
/** How much of the body's lean the legs take back, so planted feet stay down (as in scripts/blender/signatures.py). */
const LEAN = 0.95;
const materials = new Map<string, StandardMaterial>();
export function mat(scene: Scene, hex: string, { alpha = 1, glow = 0.25, twoSided = false }: MatOptions = {}): StandardMaterial {
  const key = `${hex}/${alpha}/${glow}/${twoSided}`;
  let m = materials.get(key);
  if (!m) {
    m = new StandardMaterial(`m${key}`, scene);
    m.diffuseColor = Color3.FromHexString(hex);
    m.specularColor = Color3.Black();
    m.emissiveColor = Color3.FromHexString(hex).scale(glow);
    m.backFaceCulling = !twoSided;
    if (alpha < 1) { m.alpha = alpha; m.disableDepthWrite = true; }
    m.freeze();
    materials.set(key, m);
  }
  return m;
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

export interface CharacterLook {
  classId: string;
  origin: string;
  skin: string;
  hair: string;
  outfit: string;
}

export function lookKey(l: CharacterLook) {
  return `${l.classId}|${l.origin}|${l.skin}|${l.hair}|${l.outfit}`;
}

export interface SwingEvent {
  classId: string;
  combo: number;
  /** A finishing blow is reported twice: as it winds up, and as it comes down. */
  coil?: number;
  x: number; y: number; z: number;
  facing: number;
  mantle: string;
  charged: boolean;
}

export interface FlightFxEvent {
  kind: "takeoff" | "dodge" | "streak" | "diveRing" | "cast" | "land" | "crater" | "step";
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  facing: number;
  mantle: string;
}

/**
 * Sculpted low-poly hero (render/hero.ts) with articulated weapons and expressive flight kinematics:
 * independent head look-ahead, turn banking, takeoff/hover/climb/soar/boost/dive
 * stances, aerial barrel-roll dodges, and aerial combat/cast poses while flying.
 */
export class CharacterRig {
  readonly root: TransformNode;
  readonly key: string;
  private body: TransformNode;
  private head: TransformNode;
  private legL: TransformNode; private legR: TransformNode;
  private armL: TransformNode; private armR: TransformNode;
  private foreL: TransformNode; private foreR: TransformNode;
  private shinL: TransformNode; private shinR: TransformNode;
  private cape: Cape;
  /** Weapon angles before the elbow bend is taken out of them. */
  private grip = { sword: 2.25, spear: 0.14, bow: -0.32 };
  private streamers: Mesh[] = [];
  private shadow: Mesh;
  private meshes: Mesh[] = [];
  private nodes: TransformNode[] = [];
  private facing = 0;
  private prevFacing = 0;
  private pitch = 0;
  private bodyYaw = 0;
  private roll = 0;
  private walkPhase = 0;
  private time = 0;
  private lastAttackTime = 0;
  private lastCombo = 0;
  private swingAnim = 0;
  private swingDur = 0.44;
  private activeCombo = 1;
  private combatHold = 0;
  private lastMode: number = Mode.Ground;
  private lastVy = 0;
  private craterRest = 0;
  private lastDodgeTime = 0;
  private lastCds: number[] = [0, 0, 0, 0];
  private takeoffTime = 0;
  private blinkTime = 0;
  private lastTeleportCd = 0;
  private castTime = 0;
  /** Finishing blows, mantle skills and ultimates take over the whole body. */
  readonly power = new PowerPose();
  /** Seconds until a finishing blow comes down. */
  private cutIn = -1;
  private tempestTime = 0;
  private giantAura: Mesh;
  private tempestCrown: Mesh;
  private streakAccum = 0;
  private diveRingAccum = 0;
  private classId: string;

  // Class weapon rigs
  private sword?: TransformNode;
  private swordGlow?: Mesh;
  private spear?: TransformNode;
  private lanceCone?: Mesh;
  private bow?: TransformNode;
  private bowLimbU?: Mesh;
  private bowLimbL?: Mesh;
  private bowStringU?: Mesh;
  private bowStringL?: Mesh;
  private nockedArrow?: TransformNode;
  private shield?: TransformNode;
  private shieldBarrier?: Mesh;
  private shieldChargeGlow?: Mesh;

  constructor(scene: Scene, look: CharacterLook) {
    this.key = lookKey(look);
    this.classId = look.classId;

    this.root = new TransformNode("player", scene);
    const node = (name: string, parent: TransformNode, x: number, y: number, z: number) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(x, y, z);
      this.nodes.push(n);
      return n;
    };
    this.body = node("body", this.root, 0, 1.0, 0);
    this.head = node("headPivot", this.body, 0, 0.48, 0);
    this.legL = node("legL", this.body, -0.13, -0.22, 0);
    this.legR = node("legR", this.body, 0.13, -0.22, 0);
    this.armL = node("armL", this.body, -0.34, 0.38, 0);
    this.armR = node("armR", this.body, 0.34, 0.38, 0);
    const hero = buildHero(scene, look, { body: this.body, head: this.head, armL: this.armL, armR: this.armR, legL: this.legL, legR: this.legR });
    this.meshes.push(...hero.meshes);
    this.nodes.push(...hero.nodes);
    this.foreL = hero.foreL; this.foreR = hero.foreR;
    this.shinL = hero.shinL; this.shinR = hero.shinR;

    /** Finish a sculpted part and hang it on a joint. */
    const add = (s: Sculpt, name: string, parent: TransformNode, material?: StandardMaterial) => {
      const mesh = s.build(name, scene, parent, material);
      this.meshes.push(mesh);
      return mesh;
    };
    const white = { tone: [1, 1] as [number, number] };
    const hand = ELBOW - 0.62; // weapons sit in the fist, below the elbow joint

    // --- Weapon by class --------------------------------------------------------------
    switch (look.classId) {
      case "saber": {
        const sword = node("sword", this.foreR, 0, hand, 0.05);
        const blade = (k: number) => [
          { y: 0.1, rx: 0.014 * k, rz: 0.055 * k }, { y: 0.55, rx: 0.014 * k, rz: 0.062 * k, z: 0.012 },
          { y: 1.0, rx: 0.012 * k, rz: 0.056 * k, z: 0.045 }, { y: 1.2, rx: 0.008 * k, rz: 0.034 * k, z: 0.08 }, { y: 1.31, rx: 0.002, rz: 0.004, z: 0.115 },
        ];
        const s = new Sculpt();
        s.loft(blade(1), "#e8eef5", { sides: 4, tone: [0.82, 1.1] });
        s.loft([{ y: 0.12, rx: 0.019, rz: 0.016 }, { y: 0.8, rx: 0.015, rz: 0.012, z: 0.02 }], STEEL_DARK, { sides: 6 });
        s.block(0, 0.09, 0, 0.07, 0.05, 0.13, GOLD);
        s.spike(0, 0.09, 0.05, 1.1, 0, 0, 0.17, 0.026, GOLD, 0.05);
        s.spike(0, 0.09, -0.05, -1.1, 0, 0, 0.17, 0.026, GOLD, -0.05);
        s.loft([{ y: -0.12, rx: 0.022, rz: 0.026 }, { y: 0.07, rx: 0.02, rz: 0.024 }], LEATHER_DARK, { sides: 8 });
        s.ball(0, -0.145, 0, 0.034, 0.034, 0.034, GOLD, 8);
        add(s, "blade", sword);
        this.swordGlow = add(new Sculpt().loft(blade(1.7), "#ffffff", { sides: 6, ...white }), "bladeGlow", sword, mat(scene, "#ffd36b", { glow: 1, alpha: 0.45 }));
        this.swordGlow.setEnabled(false);
        this.sword = sword;
        break;
      }
      case "archer": {
        // Longbow in the left hand; limbs flex, a two-segment string pulls to the cheek, arrows nock and loose.
        const bow = node("bow", this.foreL, 0.04, hand, 0.06);
        const grip = new Sculpt();
        grip.loft([{ y: -0.17, rx: 0.028, rz: 0.034 }, { y: -0.08, rx: 0.034, rz: 0.04 }, { y: 0.08, rx: 0.034, rz: 0.04 }, { y: 0.17, rx: 0.028, rz: 0.034 }], LEATHER_DARK, { sides: 8 });
        for (const y of [-0.15, 0.15]) grip.loft([{ y: y - 0.02, rx: 0.036, rz: 0.042 }, { y: y + 0.02, rx: 0.036, rz: 0.042 }], GOLD, { sides: 8 });
        add(grip, "grip", bow);
        const limb = (dir: 1 | -1) => {
          const s = new Sculpt();
          s.loft([
            { y: -dir * 0.37, rx: 0.026, rz: 0.032, z: 0.01 }, { y: 0, rx: 0.027, rz: 0.026, z: 0.05 },
            { y: dir * 0.27, rx: 0.02, rz: 0.019, z: 0.02 }, { y: dir * 0.37, rx: 0.015, rz: 0.015, z: -0.02 },
          ], "#b5793f", { sides: 8, tone: [0.85, 1.1] });
          s.spike(0, dir * 0.35, -0.01, dir > 0 ? 0.55 : Math.PI - 0.55, 0, 0, 0.14, 0.02, GOLD, 0.03);
          const m = add(s, dir > 0 ? "limbU" : "limbL", bow);
          m.position.set(0, dir * 0.45, -0.06);
          m.rotation.x = -dir * 0.24;
          return m;
        };
        this.bowLimbU = limb(1);
        this.bowLimbL = limb(-1);
        const strMat = mat(scene, "#ffffff", { glow: 0.7 });
        const string = (name: string, y: number) => {
          const m = add(new Sculpt().loft([{ y: -0.38, rx: 0.007, rz: 0.007 }, { y: 0.38, rx: 0.007, rz: 0.007 }], "#ffffff", { sides: 4, ...white }), name, bow, strMat);
          m.position.set(0, y, -0.16);
          return m;
        };
        this.bowStringU = string("stringU", 0.38);
        this.bowStringL = string("stringL", -0.38);

        const arrow = node("nockedArrow", bow, 0, 0, 0.05);
        const a = new Sculpt();
        a.at(0, 0, 0, Math.PI / 2, 0, 0, () => {
          a.loft([{ y: -0.2, rx: 0.012, rz: 0.012 }, { y: 0.95, rx: 0.012, rz: 0.012 }], "#e3c598", { sides: 6 });
          a.block(0, -0.13, 0, 0.09, 0.15, 0.008, "#ff6b57");
          a.block(0, -0.13, 0, 0.008, 0.15, 0.09, "#ffffff");
        });
        add(a, "arrowShaft", arrow);
        const tip = new Sculpt();
        tip.at(0, 0, 0.9, Math.PI / 2, 0, 0, () => { tip.loft([{ y: 0, rx: 0.045, rz: 0.014 }, { y: 0.2, rx: 0.002, rz: 0.002 }], "#ffffff", { sides: 4, ...white }); });
        add(tip, "arrowHead", arrow, mat(scene, "#ffd36b", { glow: 0.95 }));
        arrow.setEnabled(false);
        this.nockedArrow = arrow;
        this.bow = bow;
        break;
      }
      case "vanguard": {
        // Kite shield: steel rim, a face in the outfit's colour and a gold emblem.
        const shield = node("shield", this.foreL, -0.12, ELBOW - 0.4, 0.04);
        const kite: Array<[number, number]> = [[0, 0.52], [0.2, 0.49], [0.35, 0.4], [0.37, 0.16], [0.31, -0.12], [0.18, -0.38], [0, -0.6], [-0.18, -0.38], [-0.31, -0.12], [-0.37, 0.16], [-0.35, 0.4], [-0.2, 0.49]];
        const s = new Sculpt();
        s.plate(kite, 0.075, 0.05, STEEL);
        s.at(-0.03, 0.01, 0, 0, 0, 0, () => { s.plate(kite, 0.07, 0.02, look.outfit, 0.84); });
        s.at(-0.085, 0.05, 0, 0, 0, 0, () => { s.plate([[0, 0.2], [0.07, 0.05], [0.18, 0], [0.07, -0.05], [0, -0.24], [-0.07, -0.05], [-0.18, 0], [-0.07, 0.05]], 0.035, 0.03, GOLD); });
        s.ball(-0.115, 0.05, 0, 0.035, 0.05, 0.05, STEEL, 8);
        add(s, "plate", shield);
        this.shieldBarrier = CreateDisc("barrier", { radius: 1.05, tessellation: 6 }, scene);
        this.shieldBarrier.parent = shield;
        this.shieldBarrier.position.set(-0.24, 0.05, 0);
        this.shieldBarrier.rotation.y = Math.PI / 2;
        this.shieldBarrier.material = mat(scene, "#7fe8ff", { alpha: 0.3, glow: 0.85, twoSided: true });
        this.shieldBarrier.isPickable = false;
        this.shieldBarrier.setEnabled(false);
        this.meshes.push(this.shieldBarrier);
        const glow = new Sculpt();
        glow.at(-0.02, 0, 0, 0, 0, 0, () => { glow.plate(kite, 0.11, 0.09, "#ffffff", 1.06); });
        this.shieldChargeGlow = add(glow, "chargeGlow", shield, mat(scene, "#ffd36b", { alpha: 0.4, glow: 1 }));
        this.shieldChargeGlow.setEnabled(false);
        this.shield = shield;

        const sword = node("shortSword", this.foreR, 0, hand, 0.05);
        const b = new Sculpt();
        b.loft([{ y: 0.1, rx: 0.016, rz: 0.06 }, { y: 0.55, rx: 0.015, rz: 0.068 }, { y: 0.7, rx: 0.012, rz: 0.054 }, { y: 0.83, rx: 0.002, rz: 0.004 }], "#dfe6ee", { sides: 4, tone: [0.82, 1.1] });
        b.block(0, 0.09, 0, 0.06, 0.05, 0.26, GOLD);
        b.loft([{ y: -0.1, rx: 0.022, rz: 0.026 }, { y: 0.07, rx: 0.02, rz: 0.024 }], LEATHER_DARK, { sides: 8 });
        b.ball(0, -0.125, 0, 0.036, 0.036, 0.036, GOLD, 8);
        add(b, "blade", sword);
        this.sword = sword;
        break;
      }
      default: {
        // Lancer: a winged partisan with a streaming ribbon; the wind-cone shows in dives and thrusts.
        const spear = node("spear", this.foreR, 0, hand, 0.08);
        spear.rotation.x = 0.14;
        const s = new Sculpt();
        s.loft([{ y: -0.9, rx: 0.02, rz: 0.02 }, { y: 1.5, rx: 0.022, rz: 0.022 }], "#5a3b28", { sides: 8 });
        s.loft([{ y: -1.06, rx: 0.003, rz: 0.003 }, { y: -0.9, rx: 0.032, rz: 0.032 }, { y: -0.84, rx: 0.026, rz: 0.026 }], STEEL, { sides: 8 });
        for (const y of [-0.25, 0.3, 1.42]) s.loft([{ y: y - 0.035, rx: 0.03, rz: 0.03 }, { y: y + 0.035, rx: 0.03, rz: 0.03 }], GOLD, { sides: 8 });
        s.loft([{ y: 1.46, rx: 0.028, rz: 0.014 }, { y: 1.6, rx: 0.085, rz: 0.018 }, { y: 1.78, rx: 0.056, rz: 0.015 }, { y: 2.08, rx: 0.002, rz: 0.002 }], "#e8eef5", { sides: 4, tone: [0.82, 1.1] });
        for (const side of [-1, 1]) s.spike(side * 0.02, 1.48, 0, 0, 0, -side * 1.0, 0.2, 0.03, STEEL, 0, 0.5);
        s.at(0, 1.36, 0, Math.PI, 0, 0.35, () => { s.loft([{ y: 0, rx: 0.02, rz: 0.012 }, { y: 0.18, rx: 0.05, rz: 0.008, x: 0.03 }, { y: 0.42, rx: 0.035, rz: 0.005, x: -0.02 }], look.outfit, { sides: 6 }); });
        add(s, "shaft", spear);
        this.lanceCone = add(
          new Sculpt().loft([{ y: 0.6, rx: 0.42, rz: 0.42 }, { y: 1.3, rx: 0.24, rz: 0.24 }, { y: 2.15, rx: 0.01, rz: 0.01 }], "#ffffff", { sides: 14, capBottom: false, ...white }),
          "lanceCone", spear, mat(scene, "#9fe4ff", { alpha: 0.3, glow: 0.9, twoSided: true }),
        );
        this.lanceCone.setEnabled(false);
        this.spear = spear;
      }
    }

    // --- Cloth that follows the wind ---------------------------------------------------
    this.cape = new Cape(scene, this.body, look.outfit, look.classId === "archer" ? 0.8 : 1.0);
    this.meshes.push(this.cape.mesh);
    const streamer = (hex: string, x: number, y: number, len: number) => {
      const s = new Sculpt().loft([{ y: 0, rx: 0.05, rz: 0.006 }, { y: -len * 0.5, rx: 0.062, rz: 0.005, x: 0.02 }, { y: -len, rx: 0.045, rz: 0.004, x: -0.02 }], hex, { sides: 6 });
      const m = add(s, "ribbon", this.body);
      m.position.set(x, y, -0.2);
      this.streamers.push(m);
    };
    if (look.origin === "skyborn") { streamer("#9fd8ff", 0.2, 0.4, 1.15); streamer("#e6f6ff", -0.2, 0.4, 0.95); }
    else if (look.origin === "harbourfolk") streamer("#d9c27a", -0.12, 0.47, 0.62);

    this.shadow = CreateDisc("shadow", { radius: 0.42, tessellation: 18 }, scene);
    this.shadow.rotation.x = Math.PI / 2;
    this.shadow.material = mat(scene, "#000000", { alpha: 0.2, glow: 0 });
    this.shadow.isPickable = false;

    this.giantAura = CreateTorus("giantAura", { diameter: 2.0, thickness: 0.12, tessellation: 24 }, scene);
    this.giantAura.parent = this.root;
    this.giantAura.position.y = 0.14;
    this.giantAura.material = mat(scene, "#ff9b3d", { glow: 1, alpha: 0.75 });
    this.giantAura.isPickable = false;
    this.giantAura.setEnabled(false);

    this.tempestCrown = CreateTorus("tempestCrown", { diameter: 0.95, thickness: 0.05, tessellation: 24 }, scene);
    this.tempestCrown.parent = this.head;
    this.tempestCrown.position.y = 0.75;
    this.tempestCrown.material = mat(scene, "#9fe4ff", { glow: 1, alpha: 0.85 });
    this.tempestCrown.isPickable = false;
    this.tempestCrown.setEnabled(false);
  }

  /** A power move begins, to land in `s` seconds. */
  windUp(skill: SkillFxKind, s: number) { this.power.start(skill, s); }

  /** Take hold of a great power, or lose it. */
  gather(skill: SkillFxKind, on: boolean) {
    if (on) this.power.start(`gather-${skill}` as MoveName);
    else if (this.power.holding) this.power.stop();
  }

  /** A skill takes effect: strike now, or play the whole move if it needs no wind-up. */
  triggerSkill(skill: SkillFxKind) {
    if (WINDUP[skill]) this.power.land(skill);
    else this.power.start(skill, 0);
    if (skill === "tempest") this.tempestTime = 8.0;
  }

  /** Height of the hips that puts the lowest foot or knee on the ground. */
  private planted(pitch: number, stretch: number): number {
    let low = 0;
    for (const [leg, shin] of [[this.legL, this.shinL], [this.legR, this.shinR]]) {
      const a = leg.rotation.x, b = a + shin.rotation.x;
      const ky = -0.22 - KNEE * Math.cos(a), kz = -KNEE * Math.sin(a);
      const at = (y: number, z: number) => { low = Math.min(low, y * stretch * Math.cos(pitch) - z * Math.sin(pitch)); };
      at(ky - 0.07, kz);
      // Heel and toe.
      for (const z of [-0.09, 0.18]) at(ky - 0.4 * Math.cos(b) - z * Math.sin(b), kz - 0.4 * Math.sin(b) + z * Math.cos(b));
    }
    return -low;
  }

  update(p: PlayerView, dt: number, world: World, onSwing?: (ev: SwingEvent) => void, onFlight?: (ev: FlightFxEvent) => void) {
    this.time += dt;
    const safeDt = Math.max(0.001, dt);
    const hSpeed = Math.hypot(p.vx, p.vz);
    const speed = Math.hypot(p.vx, p.vy, p.vz);

    this.root.position.set(p.x, p.y, p.z);
    const targetScale = p.giant ? 1.85 : 1;
    const sc = damp(this.root.scaling.x, targetScale, 8, dt);
    this.root.scaling.set(sc, sc, sc);
    this.facing += shortestAngle(this.facing, p.facing) * (1 - Math.exp(-12 * dt));
    this.root.rotation.y = this.facing;
    const turnRate = shortestAngle(this.prevFacing, p.facing) / safeDt;
    this.prevFacing = p.facing;

    const isFlying = p.mode === Mode.Flight || p.mode === Mode.Dive;
    const wasFlying = this.lastMode === Mode.Flight || this.lastMode === Mode.Dive;
    if (isFlying && !wasFlying) {
      this.takeoffTime = 0.42;
      onFlight?.({ kind: "takeoff", x: p.x, y: p.y + 0.35 * sc, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, facing: p.facing, mantle: p.mantle });
    }
    this.takeoffTime = Math.max(0, this.takeoffTime - dt);
    // A dive that stops dead has hit the ground, whether it stays down or bounces away in a skim. The sea just parts.
    this.craterRest -= dt;
    const stopped = this.lastMode === Mode.Dive && this.lastVy < -14 && p.vy > -3 && p.downTime <= 0 && this.craterRest <= 0;
    const floor = stopped ? groundHeightAt(world, p.x, p.z, p.y + 0.5) : 0;
    const crater = stopped && floor > SEA_LEVEL + 0.1 && p.y - floor < 4;
    if (crater) { this.craterRest = 0.7; this.power.start("crater", 0); }
    if (crater || (p.mode === Mode.Ground && this.lastMode !== Mode.Ground && this.lastMode >= 0 && this.craterRest <= 0)) {
      onFlight?.({ kind: crater ? "crater" : "land", x: p.x, y: crater ? floor : p.y, z: p.z, vx: p.vx, vy: this.lastVy, vz: p.vz, facing: p.facing, mantle: p.mantle });
    }
    this.lastVy = p.vy;

    if (p.dodgeTime > 0 && this.lastDodgeTime <= 0) {
      onFlight?.({ kind: "dodge", x: p.x, y: p.y + 1.0 * sc, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, facing: p.facing, mantle: p.mantle });
    }
    this.lastDodgeTime = p.dodgeTime;

    if (p.teleportCooldown > this.lastTeleportCd + 0.5) {
      this.blinkTime = 0.28;
    }
    this.lastTeleportCd = p.teleportCooldown;
    this.blinkTime = Math.max(0, this.blinkTime - dt);

    const cds: number[] = [p.abilityCooldown, p.ability2Cooldown, p.exploreCooldown, p.ability5Cooldown];
    if (cds.some((c, i) => c > this.lastCds[i] + 0.4)) {
      this.castTime = 0.36;
      onFlight?.({ kind: "cast", x: p.x, y: p.y + 1.1 * sc, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, facing: p.facing, mantle: p.mantle });
    }
    this.lastCds = cds;
    this.castTime = Math.max(0, this.castTime - dt);
    this.tempestTime = Math.max(0, this.tempestTime - dt);
    this.lastMode = p.mode;

    // Emit crisp wingtip streaks & dive pressure rings at speed.
    if (isFlying && p.downTime <= 0 && (speed >= 17 || p.mode === Mode.Dive)) {
      this.streakAccum += dt;
      if (this.streakAccum >= (p.mode === Mode.Dive ? 0.032 : 0.048)) {
        this.streakAccum = 0;
        onFlight?.({ kind: "streak", x: p.x, y: p.y + 1.0 * sc, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, facing: this.facing, mantle: p.mantle });
      }
      if (p.mode === Mode.Dive) {
        this.diveRingAccum += dt;
        if (this.diveRingAccum >= 0.2) {
          this.diveRingAccum = 0;
          onFlight?.({ kind: "diveRing", x: p.x, y: p.y + 1.0 * sc, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, facing: this.facing, mantle: p.mantle });
        }
      }
    } else {
      this.streakAccum = 0;
      this.diveRingAccum = 0;
    }

    // Detect newly started attack swing for crisp weapon-arc VFX and full swing curve.
    if (p.attackTime > 0 && (this.lastAttackTime <= 0 || p.attackTime > this.lastAttackTime + 0.05 || p.attackCombo !== this.lastCombo)) {
      const combo = this.activeCombo = p.attackCombo || 1;
      this.swingDur = this.classId === "archer" ? (combo === 3 ? 0.5 : 0.62) : 0.46;
      this.swingAnim = this.swingDur;
      this.combatHold = 0.85;
      const coil = combo === 3 ? FINISHER_WINDUP[this.classId] ?? 0.15 : 0;
      if (this.power.active && this.power.t > 0) this.power.stop();
      if (coil && this.classId !== "archer" && !this.power.active) this.power.start(`finisher-${this.classId}` as MoveName, coil, true);
      this.cutIn = coil ? coil - 0.045 : -1;
      onSwing?.({
        classId: this.classId, combo, coil: coil || undefined, x: p.x, y: p.y + 1.15 * sc, z: p.z,
        facing: p.facing, mantle: p.mantle, charged: p.classCharge > 0 || p.giant,
      });
    }
    if (this.cutIn >= 0 && (this.cutIn -= dt) < 0 && p.downTime <= 0) {
      onSwing?.({
        classId: this.classId, combo: 3, x: p.x, y: p.y + 1.15 * sc, z: p.z,
        facing: p.facing, mantle: p.mantle, charged: p.classCharge > 0 || p.giant,
      });
    }
    this.swingAnim = Math.max(0, this.swingAnim - dt);
    this.combatHold = Math.max(0, this.combatHold - dt);
    this.lastAttackTime = p.attackTime;
    this.lastCombo = p.attackCombo;

    let bodyPitch = 0, bodyYaw = 0, bodyRoll = 0;
    let legSwing = 0, legBack = 0, legStagger = 0;
    let kneeL = 0.1, kneeR = 0.1, elbowL = -0.3, elbowR = -0.3, twist = 0;
    let armSwing = 0, armOut = 0, armForward = 0, capeLift = 0.1, bob = 0;
    switch (p.mode) {
      case Mode.Ground: {
        const stride = Math.floor(this.walkPhase / Math.PI);
        this.walkPhase += hSpeed * dt * 1.6;
        if (hSpeed > 1.5 && Math.floor(this.walkPhase / Math.PI) !== stride) {
          onFlight?.({ kind: "step", x: p.x, y: p.y, z: p.z, vx: p.vx, vy: 0, vz: p.vz, facing: p.facing, mantle: p.mantle });
        }
        const amount = Math.min(1, hSpeed / 7);
        const sprint = Math.max(0, Math.min(1, (hSpeed - 7) / 4));
        legSwing = Math.sin(this.walkPhase) * (0.78 + sprint * 0.2) * amount;
        armSwing = -legSwing * 0.85;
        bodyPitch = 0.1 * amount + sprint * 0.16;
        // Each knee folds as its leg swings forward; elbows pump at running pace.
        kneeL = 0.1 + Math.max(0, -Math.cos(this.walkPhase)) * 1.35 * amount;
        kneeR = 0.1 + Math.max(0, Math.cos(this.walkPhase)) * 1.35 * amount;
        elbowL = elbowR = -0.3 - amount * (0.75 + sprint * 0.35);
        twist = Math.sin(this.walkPhase) * 0.14 * amount;
        bodyRoll = Math.max(-0.18, Math.min(0.18, -turnRate * 0.04 * amount));
        // Breathing at rest, a springy stride when moving.
        bob = Math.abs(Math.cos(this.walkPhase)) * 0.075 * amount + Math.sin(this.time * 1.9) * 0.012 * (1 - amount) - 0.012;
        armOut = 0.13 + Math.sin(this.time * 1.9 + 0.6) * 0.02 * (1 - amount);
        capeLift = 0.1 + amount * 0.42 + sprint * 0.3;
        break;
      }
      case Mode.Air: {
        const rising = Math.max(0, Math.min(1, p.vy / 9));
        const falling = Math.max(0, Math.min(1, -p.vy / 18));
        bodyPitch = -0.1 * rising + 0.16 * falling;
        legStagger = 0.42 * rising + 0.25 * falling;
        legBack = 0.22 * falling;
        armOut = 0.38 + falling * 0.48;
        armForward = 0.55 * rising + 0.2 * falling;
        capeLift = 0.45 + falling * 0.65;
        kneeL = 0.35 + 0.9 * rising; kneeR = 0.25 + 0.35 * falling;
        elbowL = elbowR = -0.65;
        break;
      }
      case Mode.Flight: {
        const k = Math.min(1, hSpeed / 15);
        const boostK = Math.max(0, Math.min(1, (hSpeed - 17) / 14));
        const climbK = Math.max(0, Math.min(1, p.vy / 9));
        const descK = Math.max(0, Math.min(1, -p.vy / 11));
        const wingBeat = Math.sin(this.time * 8.5);
        const hoverFloat = Math.sin(this.time * 2.5);

        bodyPitch = 0.14 + k * 0.96 + boostK * 0.22 - climbK * 0.52 - descK * 0.28;
        bodyRoll = Math.max(-0.58, Math.min(0.58, -turnRate * 0.24));
        legBack = 0.16 + k * 0.24 - descK * 0.25;
        legStagger = 0.16 + k * 0.14 + climbK * 0.12;
        legSwing = (1 - k) * hoverFloat * 0.14 + k * Math.sin(this.time * (3.5 + hSpeed * 0.22)) * 0.07;

        armOut = 0.44 * (1 - k) + 0.28 * k - boostK * 0.14 + descK * 0.5 + climbK * (0.28 + wingBeat * 0.24);
        armForward = -(k * 0.58 + boostK * 0.34) + climbK * (0.22 - wingBeat * 0.42) + descK * 0.3;
        armSwing = (1 - k) * hoverFloat * 0.12;

        kneeL = 0.42 - k * 0.24 + climbK * 0.3 + Math.sin(this.time * 2.1) * 0.06;
        kneeR = 0.7 - k * 0.42 + descK * 0.35;
        elbowL = elbowR = -0.45 * (1 - k) - 0.12;
        capeLift = 0.45 + k * 0.78 + boostK * 0.22 + descK * 0.3;
        bob = (1 - k) * hoverFloat * 0.1;

        if (this.takeoffTime > 0) {
          const tk = 1 - this.takeoffTime / 0.42;
          const arc = Math.sin(tk * Math.PI);
          bodyPitch -= 0.24 * arc;
          armOut += 0.6 * arc;
          armForward -= 0.45 * arc;
          legStagger += 0.45 * arc;
          capeLift += 0.35 * arc;
        }
        break;
      }
      case Mode.Dive: {
        const down = Math.atan2(-p.vy, Math.max(0.01, hSpeed));
        bodyPitch = Math.PI / 2 + down * 0.88;
        bodyRoll = Math.max(-0.65, Math.min(0.65, -turnRate * 0.28));
        legBack = 0.24;
        legStagger = 0.14;
        armForward = -0.95;
        armOut = 0.14;
        capeLift = 1.48;
        kneeL = 0.08; kneeR = 0.2;
        elbowL = elbowR = -0.08;
        break;
      }
    }

    let armLX = armSwing - armForward * 0.65, armRX = -armSwing - armForward;
    if (p.mode === Mode.Dive && this.classId === "lancer" && p.attackTime <= 0) armRX = -0.14;
    let armLZ = -armOut, armRZ = armOut;
    let armRate = isFlying ? 10 : 12;
    let bodyY = 1.0 + bob;

    // Weapon pose defaults
    let swordRotX = this.classId === "vanguard" ? 2.1 : 2.25;
    let swordRotZ = 0;
    let spearRotX = 0.26;
    let spearY = -0.44;
    let bowRotX = -0.32;
    let bowRotZ = 0.38;
    let bowPull = 0;
    let showArrow = false;
    let shieldRotY = 0.35;

    // Aerial combat/casting lifts the torso into forward flight poise so attacks aim ahead, not into the ground.
    const airAiming = this.classId === "archer" && p.classCooldown > 0.1;
    const isAttacking = this.swingAnim > 0 || p.attackTime > 0;
    const inCombat = isAttacking || p.guarding || airAiming || this.combatHold > 0;
    const airCombat = isFlying && p.downTime <= 0 && (inCombat || this.castTime > 0);
    if (airCombat) {
      const combatPitch = (this.classId === "archer" && inCombat) ? 0.08 : p.guarding ? 0.28 : 0.36;
      bodyPitch = Math.min(bodyPitch, combatPitch);
      legBack = Math.max(legBack, 0.38);
      legStagger = Math.max(legStagger, 0.36);
      capeLift = Math.max(capeLift, 0.78);
    }

    if (this.swingAnim > 0 && p.downTime <= 0) {
      const s = Math.max(0, Math.min(1, 1 - this.swingAnim / this.swingDur));
      const combo = this.activeCombo;
      armRate = 30;
      elbowL = elbowR = 0;
      // Plant the feet and lunge into the blow.
      const lunge = Math.sin(Math.min(1, s * 1.5) * Math.PI);
      if (p.mode === Mode.Ground && hSpeed < 4) { legStagger = Math.max(legStagger, 0.75 * lunge); kneeL = 0.55 * lunge; kneeR = 0.12; bob -= 0.07 * lunge; }
      switch (this.classId) {
        case "archer": {
          // True archery: left shoulder aimed straight at target (+bodyYaw = 1.35), bow dead ahead, right hand touches string & draws straight back to jaw.
          bodyYaw = 1.35;
          armLX = -0.12;
          armLZ = -1.48;
          bowRotX = Math.PI / 2;
          bowRotZ = Math.PI / 2 - 0.16;
          if (!isFlying) { legSwing = -0.22; bob += 0.02; }
          const e = this.swingDur - this.swingAnim, draw = FINISHER_WINDUP.archer;
          const s = combo === 3 ? (e < draw ? 0.12 + 0.6 * (e / draw) : 0.72 + 0.28 * Math.min(1, (e - draw) / 0.3)) : e < 0.2 ? 0.72 + 1.4 * e : 0.2 * Math.min(1, (e - 0.2) / 0.3);
          if (combo === 3 && e < draw) bodyPitch -= 0.12;
          if (s < 0.2) {
            // Right hand reaches across chest right onto the bowstring/nock
            const t = smooth(s / 0.2);
            bowPull = 0;
            showArrow = true;
            armRX = -1.45;
            armRZ = -1.05 - t * 0.45;
          } else if (s < 0.72) {
            // Taut draw: right hand pulls string & nock straight back along arrow line to jaw anchor
            const t = smooth((s - 0.2) / 0.52);
            bowPull = t;
            showArrow = true;
            armRX = -1.45 + t * 0.48;
            armRZ = -1.5 + t * 0.34;
            armRate = 38;
          } else {
            // Arrow loosed: string twangs and draw hand snaps into follow-through
            const t = (s - 0.72) / 0.28;
            bowPull = Math.max(0, (1 - t * 3.5) * Math.cos(t * 26) * 0.42);
            showArrow = false;
            armRX = -0.97 + smooth(Math.min(1, t * 2)) * 0.35;
            armRZ = -1.16 + smooth(Math.min(1, t * 2)) * 0.42;
          }
          break;
        }
        case "saber": {
          {
            // Forehand (1) & backhand (2) diagonal cuts with blade extending forward in the slash plane
            const dir = combo === 2 ? -1 : 1;
            const coil = s < 0.22 ? smooth(s / 0.22) : 1;
            const cut = s < 0.22 ? 0 : smooth((s - 0.22) / 0.36);
            bodyYaw = dir * (0.58 * coil - 1.32 * cut);
            armRX = -1.35 - 0.25 * coil + 0.35 * cut;
            armRZ = dir * (1.18 * coil - 2.25 * cut);
            armLX = -0.55;
            armLZ = -0.45;
            elbowR = -0.7 * coil * (1 - cut);
            elbowL = -0.9;
            swordRotX = 2.75;
            swordRotZ = dir * 0.45;
            if (isFlying) bodyRoll += dir * 0.38 * Math.sin(cut * Math.PI);
          }
          break;
        }
        case "lancer": {
          {
            // Two-step chambered spear thrust at chest height: pull back -> lunge & extend dead-ahead -> recover
            const coil = s < 0.24 ? smooth(s / 0.24) : 1;
            const thrust = s < 0.24 ? 0 : s < 0.56 ? smooth((s - 0.24) / 0.32) : 1 - 0.35 * smooth((s - 0.56) / 0.44);
            bodyYaw = -0.72 * coil + 0.95 * thrust;
            bodyPitch += 0.16 * thrust;
            armRX = -0.72 - 1.05 * thrust;
            armRZ = 0.06;
            armLX = -1.15 * coil + 1.45 * thrust;
            armLZ = 0.42 * (1 - thrust);
            spearRotX = Math.PI * (0.9 + 0.04 * thrust);
            spearY = -0.25 - 1.1 * thrust;
          }
          break;
        }
        case "vanguard": {
          if (combo === 2) {
            // Heavy shield bash: draw left shoulder back -> punch flat shield face straight forward
            const coil = s < 0.24 ? smooth(s / 0.24) : 1;
            const bash = s < 0.24 ? 0 : s < 0.58 ? smooth((s - 0.24) / 0.34) : 1 - 0.3 * smooth((s - 0.58) / 0.42);
            bodyYaw = 0.35 * coil - 0.7 * bash;
            bodyPitch += 0.18 * bash;
            armLX = -0.8 - 0.85 * bash;
            armLZ = 0.25 + 0.45 * bash;
            shieldRotY = 0.7 + 0.78 * bash;
            armRX = 0.35 * bash;
            if (isFlying) bodyRoll -= 0.32 * Math.sin(bash * Math.PI);
          } else {
            // Shield-braced sword cleave
            const dir = 1;
            const coil = s < 0.22 ? smooth(s / 0.22) : 1;
            const cut = s < 0.22 ? 0 : smooth((s - 0.22) / 0.36);
            bodyYaw = dir * (0.5 * coil - 1.05 * cut);
            armRX = -2.25 * coil + 1.7 * cut;
            armRZ = dir * (0.85 * coil - 1.65 * cut);
            swordRotX = 2.65;
            armLX = -1.1;
            armLZ = 0.35;
            elbowR = -0.7 * coil * (1 - cut);
            shieldRotY = 0.85;
          }
          break;
        }
      }
    } else if (p.guarding && p.downTime <= 0) {
      elbowL = elbowR = 0;
      if (p.mode === Mode.Ground) { legStagger = Math.max(legStagger, 0.4); kneeL = 0.5; bob -= 0.06; }
      if (this.classId === "vanguard") {
        armLX = -1.3; armLZ = 0.85; shieldRotY = 1.48; bodyYaw = -0.2;
      } else if (this.classId === "saber") {
        armRX = -1.35; armRZ = -0.75; swordRotX = 2.0; swordRotZ = 0.85; bodyYaw = 0.25;
      }
    } else if ((airAiming || (this.classId === "archer" && this.combatHold > 0)) && p.downTime <= 0) {
      // Hold poised archery stance between arrows / while planting Crossfire
      elbowL = elbowR = 0;
      bodyYaw = 1.35;
      armLX = -0.12; armLZ = -1.48;
      bowRotX = Math.PI / 2; bowRotZ = Math.PI / 2 - 0.16;
      armRX = -1.3; armRZ = -1.1;
      if (!isFlying) legSwing = -0.2;
    } else if (this.combatHold > 0 && p.downTime <= 0) {
      // Keep melee ready stance smoothly between combo strikes instead of snapping arms to hips
      elbowL = elbowR = -0.25;
      if (p.mode === Mode.Ground && hSpeed < 1) { legStagger = 0.35; kneeL = 0.4; bob -= 0.04; }
      if (this.classId === "saber") {
        bodyYaw = -0.25; armRX = -0.95; armRZ = 0.3; armLX = -0.5; armLZ = -0.35; swordRotX = 2.45;
      } else if (this.classId === "lancer") {
        bodyYaw = -0.42; armRX = -0.78; armLX = -1.12; armLZ = 0.36; spearRotX = Math.PI * 0.92; spearY = -0.46;
      } else if (this.classId === "vanguard") {
        armLX = -0.75; armLZ = 0.42; shieldRotY = 0.9; armRX = -0.75; swordRotX = 2.35;
      }
    } else if (this.castTime > 0 && p.downTime <= 0) {
      // Mantle ability cast flare (works on ground and mid-flight)
      const c = Math.sin((1 - this.castTime / 0.36) * Math.PI);
      armRate = 24;
      bodyPitch -= 0.2 * c;
      armLX = -1.25 * c;
      armRX = -1.25 * c;
      armLZ = -0.75 * c;
      armRZ = 0.75 * c;
      capeLift += 0.35 * c;
    } else if (this.classId === "archer" && p.mode === Mode.Ground && hSpeed < 2) {
      // Relaxed bow-in-hand ready stance when standing, tilted diagonally clear of the ground.
      armLX = -0.68; armLZ = -0.22; bowRotX = -0.35; bowRotZ = 0.42;
    }

    // Dodge animation: aerial barrel roll in flight/air, crisp dash tilt on ground.
    if (p.dodgeTime > 0 && p.downTime <= 0) {
      const dProg = 1 - Math.max(0, Math.min(1, p.dodgeTime / 0.22));
      const dir = turnRate < -0.2 ? -1 : 1;
      if (isFlying || p.mode === Mode.Air) {
        bodyRoll = dir * dProg * Math.PI * 2;
        armLZ = Math.min(armLZ, -0.35);
        armRZ = Math.max(armRZ, 0.35);
      } else {
        bodyPitch += 0.32;
        bodyRoll += dir * 0.28;
      }
    }

    // Keep active melee thrust/guard level in aerial combat (Archer keeps upright level hover aim at 0.08).
    if (isFlying && p.downTime <= 0 && (isAttacking || p.guarding)) {
      const levelFix = Math.max(0, bodyPitch * 0.85);
      if (this.classId === "lancer") armRX -= levelFix;
      else if (this.classId === "vanguard") {
        armLX -= levelFix * 0.75;
        if (isAttacking && this.activeCombo !== 2) armRX -= levelFix * 0.55;
      } else if (this.classId === "saber") armRX -= levelFix * 0.55;
    }

    if (this.blinkTime > 0 && p.downTime <= 0) {
      const bk = Math.sin((this.blinkTime / 0.28) * Math.PI);
      bodyPitch += 0.36 * bk;
      armLX = Math.max(armLX, 0.55 * bk);
      armRX = Math.max(armRX, 0.55 * bk);
      capeLift += 0.65 * bk;
    }

    if (p.downTime > 0) {
      bodyPitch = -1.45; bodyY = 0.35; bodyRoll = 0;
      kneeL = 0.5; kneeR = 0.15; elbowL = elbowR = -0.4;
      legSwing = 0; legBack = 0; legStagger = 0; armLX = -0.2; armRX = -0.2; armLZ = -1.2; armRZ = 1.2;
    }

    // Apply body, head look-ahead & limb transforms
    const r = 10;
    this.bodyYaw = shortestAngle(0, this.bodyYaw); // after a spin
    this.pitch = damp(this.pitch, bodyPitch, r, dt);
    this.bodyYaw = damp(this.bodyYaw, bodyYaw + twist, 18, dt);
    const rollRate = p.dodgeTime > 0 ? 40 : 10;
    this.roll = damp(this.roll, bodyRoll, rollRate, dt);
    this.body.rotation.x = this.pitch;
    this.body.rotation.y = this.bodyYaw;
    this.body.rotation.z = this.roll;
    this.body.position.y = damp(this.body.position.y, bodyY, 12, dt);

    // Head sights straight down the arrow/weapon at the target even when the torso twists side-on, and looks ahead in flight.
    const headPitch = p.downTime > 0 ? 0.35 : Math.max(-0.98, Math.min(0.28, -this.pitch * 0.72));
    this.head.rotation.x = damp(this.head.rotation.x, headPitch, 14, dt);
    const yawTrack = this.classId === "archer" ? 0.88 : 0.72;
    this.head.rotation.y = damp(this.head.rotation.y, -this.bodyYaw * yawTrack - Math.max(-0.35, Math.min(0.35, this.roll * 0.4)), 18, dt);

    this.legL.rotation.x = damp(this.legL.rotation.x, legSwing + legBack - legStagger * 0.55, r, dt);
    this.legR.rotation.x = damp(this.legR.rotation.x, -legSwing + legBack + legStagger * 0.55, r, dt);
    this.armL.rotation.x = damp(this.armL.rotation.x, armLX, armRate, dt);
    this.armR.rotation.x = damp(this.armR.rotation.x, armRX, armRate, dt);
    this.armL.rotation.z = damp(this.armL.rotation.z, armLZ, armRate, dt);
    this.armR.rotation.z = damp(this.armR.rotation.z, armRZ, armRate, dt);

    this.foreL.rotation.x = damp(this.foreL.rotation.x, elbowL, armRate, dt);
    this.foreR.rotation.x = damp(this.foreR.rotation.x, elbowR, armRate, dt);
    this.shinL.rotation.x = damp(this.shinL.rotation.x, kneeL, 14, dt);
    this.shinR.rotation.x = damp(this.shinR.rotation.x, kneeR, 14, dt);

    // A power move writes its poses straight onto the joints: they're timed to the frame, so nothing smooths them.
    if (p.downTime > 0) this.power.stop();
    else if (this.power.t > 0.12 && ((p.mode === Mode.Ground && hSpeed > 5) || p.guarding)) this.power.hurry();
    const pose = this.power.sample(dt), w = pose ? this.power.weight : 0;
    this.body.position.z = damp(this.body.position.z, 0, 14, dt);
    let stretch = 1.002; // never quite even: bodies that squash need a different shader, and switching to it mid-blow would stutter
    if (pose) {
      const set = (n: TransformNode, axis: "x" | "y" | "z", v: number, by = w) => { n.rotation[axis] += (v - n.rotation[axis]) * by; };
      // Someone holding a great power can still walk (or fly) with it: their legs stay their own.
      const lean = p.mode === Mode.Ground && !this.power.filmed && pose.y <= 0.1 ? LEAN * Math.max(0, pose.pitch) : 0;
      const legs = this.power.holding && (hSpeed > 1.2 || p.mode !== Mode.Ground) ? w * 0.15 : w;
      this.pitch += (pose.pitch - this.pitch) * w;
      this.bodyYaw += ((w < 1 ? shortestAngle(0, pose.yaw) : pose.yaw) - this.bodyYaw) * w;
      if (p.dodgeTime <= 0) this.roll += (pose.roll - this.roll) * w;
      this.body.rotation.set(this.pitch, this.bodyYaw, this.roll);
      set(this.head, "x", pose.head);
      set(this.head, "y", -Math.max(-0.9, Math.min(0.9, shortestAngle(0, pose.yaw) * 0.72)));
      set(this.armL, "x", pose.aLx); set(this.armL, "z", pose.aLz); set(this.foreL, "x", pose.eL);
      set(this.armR, "x", pose.aRx); set(this.armR, "z", pose.aRz); set(this.foreR, "x", pose.eR);
      set(this.legL, "x", pose.lL - lean, legs); set(this.legR, "x", pose.lR - lean, legs);
      set(this.shinL, "x", pose.kL, legs); set(this.shinR, "x", pose.kR, legs);
      stretch = 1 + (pose.s - 1) * w;
      const grounded = p.mode === Mode.Ground;
      const y = grounded ? this.planted(this.pitch, stretch) + Math.max(0, pose.y) : 1 + pose.y;
      this.body.position.y += (y - this.body.position.y) * w;
      this.body.position.z += (pose.z - this.body.position.z) * w;
      swordRotX = this.grip.sword += (pose.grip - this.grip.sword) * w;
      spearRotX = this.grip.spear += (pose.grip - this.grip.spear) * w;
      swordRotZ = 0; spearY = -0.6; armRate = 40;
      if (pose.draw > 0.02 || this.power.name === "volley") { bowRotX = Math.PI / 2; bowPull = pose.draw; showArrow = pose.draw > 0.02; }
      if (this.power.name === "breakwater") shieldRotY = 1.48;
    }
    // Drawn out along its path for a frame or two, the way a fast blow is painted.
    const smear = pose ? 1.002 + 0.34 * this.power.smear * w : 1.002, slim = 1 / Math.sqrt(smear);
    this.armR.scaling.set(slim, smear, slim);
    this.armL.scaling.set(1 / Math.sqrt(1 + (smear - 1) * 0.5), 1 + (smear - 1) * 0.5, 1 / Math.sqrt(1 + (smear - 1) * 0.5));
    const thin = 1 / Math.sqrt(stretch);
    this.body.scaling.set(thin, stretch, thin);

    // Apply weapon articulation (the elbow bend is cancelled out, so weapons keep the angle the pose asks for)
    if (this.sword) {
      this.grip.sword = damp(this.grip.sword, swordRotX, armRate, dt);
      this.sword.rotation.x = this.grip.sword - this.foreR.rotation.x;
      this.sword.rotation.z = damp(this.sword.rotation.z, swordRotZ, armRate, dt);
      if (this.swordGlow) this.swordGlow.setEnabled(p.downTime <= 0 && (p.classCharge > 0 || p.guarding || isAttacking || this.power.active));
    }
    if (this.spear) {
      this.grip.spear = damp(this.grip.spear, spearRotX, armRate, dt);
      this.spear.rotation.x = this.grip.spear - this.foreR.rotation.x;
      this.spear.position.y = damp(this.spear.position.y, spearY + ELBOW, armRate, dt);
      if (this.lanceCone) {
        const fast = (p.mode === Mode.Dive || (p.mode === Mode.Flight && speed >= 22)) && p.downTime <= 0;
        this.lanceCone.setEnabled(fast || (this.swingAnim > 0.14 && this.activeCombo !== 3));
      }
    }
    if (this.bow) {
      this.grip.bow = damp(this.grip.bow, bowRotX, armRate, dt);
      this.bow.rotation.x = this.grip.bow - this.foreL.rotation.x;
      this.bow.rotation.z = damp(this.bow.rotation.z, bowRotZ, armRate, dt);
      if (this.bowLimbU && this.bowLimbL) {
        this.bowLimbU.rotation.x = -0.24 - bowPull * 0.28;
        this.bowLimbL.rotation.x = 0.24 + bowPull * 0.28;
      }
      if (this.bowStringU && this.bowStringL) {
        const tipY = 0.76 - bowPull * 0.08;
        const tipZ = -0.16 - bowPull * 0.14;
        const nockZ = -0.16 - bowPull * 0.44;
        const dz = tipZ - nockZ;
        const halfLen = Math.hypot(tipY, dz) / 0.76;
        const tilt = Math.atan2(dz, tipY);
        this.bowStringU.position.set(0, tipY * 0.5, (tipZ + nockZ) * 0.5);
        this.bowStringU.scaling.y = halfLen;
        this.bowStringU.rotation.x = -tilt;
        this.bowStringL.position.set(0, -tipY * 0.5, (tipZ + nockZ) * 0.5);
        this.bowStringL.scaling.y = halfLen;
        this.bowStringL.rotation.x = tilt;
      }
      if (this.nockedArrow) {
        this.nockedArrow.setEnabled(showArrow);
        this.nockedArrow.position.z = 0.05 - bowPull * 0.44;
      }
    }
    if (this.shield) {
      this.shield.rotation.y = damp(this.shield.rotation.y, shieldRotY, armRate, dt);
      this.shieldBarrier?.setEnabled(p.guarding && p.downTime <= 0);
      this.shieldChargeGlow?.setEnabled(p.classCharge > 0 && p.downTime <= 0);
    }

    // Subtract body pitch so cape and streamers trail naturally behind the torso instead of sticking straight up in horizontal flight.
    let relCape = Math.max(0.08, capeLift - Math.max(0, this.pitch * 0.88));
    if (pose) relCape += (pose.cape - relCape) * w;
    const windBank = -this.roll * 0.5 + Math.cos(this.time * (4 + speed * 0.2)) * 0.04 * Math.min(1, speed / 12);
    this.cape.update(relCape, windBank, Math.min(1, 0.12 + speed / 26), dt);
    for (const [i, s] of this.streamers.entries()) {
      const wave = Math.sin(this.time * (8 + speed * 0.4) + i * 1.7) * 0.16 * Math.min(1, speed / 6);
      s.rotation.x = damp(s.rotation.x, Math.max(0.1, relCape * 1.15) + wave, 8, dt);
      s.rotation.z = damp(s.rotation.z, windBank * 1.2, 8, dt);
    }

    this.giantAura.setEnabled(p.giant && p.downTime <= 0);
    if (p.giant) {
      this.giantAura.rotation.y += dt * 3.2;
      const gPulse = 1 + Math.sin(this.time * 8) * 0.08;
      this.giantAura.scaling.set(gPulse, 1, gPulse);
    }
    this.tempestCrown.setEnabled(this.tempestTime > 0 && p.downTime <= 0);
    if (this.tempestTime > 0) {
      this.tempestCrown.rotation.y -= dt * 4.5;
      this.tempestCrown.position.y = 0.72 + Math.sin(this.time * 6) * 0.06;
    }

    const ground = groundHeightAt(world, p.x, p.z, p.y + 0.1);
    if (Number.isFinite(ground) && p.y - ground < 40) {
      const h = p.y - ground;
      this.shadow.setEnabled(true);
      this.shadow.position.set(p.x, ground + 0.03, p.z);
      const s = Math.max(0.4, 1 - h / 40);
      this.shadow.scaling.set(s, s, s);
    } else {
      this.shadow.setEnabled(false);
    }
  }

  /** Hide the hero when the camera is squeezed right up against them. */
  setNear(near: boolean) { this.body.setEnabled(!near); }

  dispose() {
    for (const m of this.meshes) m.dispose();
    for (const n of [...this.nodes].reverse()) n.dispose();
    this.giantAura.dispose();
    this.tempestCrown.dispose();
    this.shadow.dispose();
    this.root.dispose();
  }
}
