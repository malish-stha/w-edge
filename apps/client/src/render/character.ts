import type { Scene } from "@babylonjs/core/scene.js";
import type { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder.js";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Mode, SEA_LEVEL, WINDUP, groundHeightAt, type SkillFxKind, type World } from "@worlds-edge/shared";
import type { PlayerView } from "../session.ts";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { BladeTrail } from "./blade-trail.ts";
import { GUARDS } from "./combos.ts";
import { MOMENTS, type MomentName } from "./moments.ts";
import { PowerPose, REST, windupOf, type MoveName, type Pose, type SwingName } from "./power-moves.ts";
import { Cape, ELBOW, KNEE, GOLD, LEATHER_DARK, STEEL, STEEL_DARK, buildHero } from "./hero.ts";
import { Sculpt } from "./sculpt.ts";

interface MatOptions { alpha?: number; glow?: number; twoSided?: boolean }

/** Shared, frozen materials: characters with the same colours reuse them. */
/** How much of the body's lean the legs take back, so planted feet stay down (as in scripts/blender/signatures.py). */
const LEAN = 0.95;
/** The bow upright when the arm that holds it is straight out to the side. */
const BOW_LEVEL = Math.PI / 2 - 0.16;
/** Hilt and point of each class's blade, up from the fist. The mark in the air reaches a little past the steel. */
const BLADES: Record<string, [number, number]> = { saber: [0.3, 1.42], vanguard: [0.12, 1.08], lancer: [1.05, 2.2] };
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

const CUTS: ReadonlySet<string> = new Set(["saber-1", "saber-2", "vanguard-1", "lancer-2", "saber-1b", "saber-2b", "vanguard-1b", "lancer-1b", "lancer-2b"]);
/** Moments that end when they walk off, and how far in each must be first. */
const STANDING: Partial<Record<MomentName, number>> = {
  land: 0, "land-hard": 0.2, skid: 0.1, "reel-f": 0.1, "reel-b": 0.1, rise: 0.55, kneel: 0, cheer: 0, deflect: 0.1, brace: 0.1,
  "idle-stretch": 0, "idle-saber": 0, "idle-lancer": 0, "idle-vanguard": 0, "idle-archer": 0,
  wave: 0, dance: 0, laugh: 0, sit: 0, bow: 0, taunt: 0, point: 0,
};
/** What they need both hands for: weapons go on the back, or down on the ground beside them. */
const HANDS_FREE: ReadonlySet<string> = new Set(["wave", "dance", "laugh", "bow", "taunt", "point"]);
type Place = "back" | "ground";
type Spot = { at: [number, number, number]; turn: [number, number, number] };
/** `back` is measured from the hips, `ground` from the feet. */
const PUT: Record<string, Record<Place, Spot>> = {
  sword: { back: { at: [0.3, 0.52, -0.3], turn: [3.67, Math.PI / 2, 0] }, ground: { at: [0.72, 0.05, -0.35], turn: [0, Math.PI / 2 + 0.2, Math.PI / 2] } },
  spear: { back: { at: [-0.24, -0.33, -0.32], turn: [0.47, Math.PI / 2, 0] }, ground: { at: [0.78, 0.05, -0.55], turn: [0, Math.PI / 2 + 0.08, Math.PI / 2] } },
  bow: { back: { at: [0, 0.14, -0.3], turn: [0.55, Math.PI / 2, 0] }, ground: { at: [0.75, 0.05, 0.25], turn: [0, Math.PI / 2 + 0.2, Math.PI / 2] } },
  shield: { back: { at: [0, 0.12, -0.36], turn: [0, -Math.PI / 2, 0] }, ground: { at: [-0.95, 0.08, 0.1], turn: [0, 0.4, -Math.PI / 2] } },
};
/** What is done with the face of the shield. */
const SHIELDED: ReadonlySet<string> = new Set(["breakwater", "vanguard-2", "vanguard-2b", "brace"]);
const ONE = Vector3.One();
const M = Array.from({ length: 6 }, () => new Matrix());
const EDGE: Record<string, string> = { saber: "#8fd8ff", lancer: "#ffd48a", vanguard: "#ffdc9c" };
const FINISH_EDGE: Record<string, string> = { saber: "#4fb4ff", lancer: "#ffb43d", vanguard: "#ff9a4a" };
const MANTLE_EDGE: Record<string, string> = { storm: "#7fc8ff", tide: "#3fe0d8", titan: "#ff9b3d" };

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
  /** The point leads, rather than the edge. */
  thrust: boolean;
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
  /** 0–1: how far a runner's legs are their own during a blow. */
  private stride = 0;
  private lastCombo = 0;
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
  /** Every blow, mantle skill and ultimate takes over the whole body. */
  readonly power = new PowerPose();
  /** Seconds until a finishing blow comes down. */
  private cutIn = -1;
  /** Which blow of the combo they are on. */
  private blow = 1;
  private tempestTime = 0;
  /** Dodges, landings, falls, cheers: whatever isn't a blow, and gives way to one. */
  readonly moment = new PowerPose();
  /** Dodging, but it isn't known yet which way. */
  private dodging = 0;
  /** They go on looking the way they were: a dodge back or aside keeps its eyes on the enemy until they move on. */
  private holdFacing = false;
  private lastDown = 0;
  /** Seconds since they last ran flat out. */
  private sinceSprint = 9;
  /** Seconds with nothing to do, and when they'll find something. */
  private idle = 0;
  private restless = 5 + Math.random() * 6;
  private fidgets = Math.random() < 0.5 ? 0 : 1;
  /** Where they are glancing, standing about. */
  private glance = 0;
  private glanceFor = 0;
  /** Knocked by a blow, or sinking into a landing: springs laid over whatever else they are doing. */
  private knock = { x: 0, z: 0, v: 0, k: 0 };
  private dip = { k: 0, v: 0 };
  /** Which string of three the next blows are from. */
  private second = true;
  /** The last emote seen to begin (−1: they have only just come into view). */
  private emoteSeen = -1;
  private emoting = false;
  /** Where the weapons are, and 0–1 for how much of them is showing while they change place. */
  private kept: Place | "hand" = "hand";
  private shown = 1;
  private readonly kit: Array<{ node: TransformNode; hand: TransformNode; at: Vector3; put: Record<Place, Spot> }> = [];
  /** Where the friend is who they are helping up. */
  helping: { x: number; z: number } | null = null;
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

    for (const [put, tool] of Object.entries({ sword: this.sword, spear: this.spear, bow: this.bow, shield: this.shield })) if (tool) this.kit.push({ node: tool, hand: tool.parent as TransformNode, at: tool.position.clone(), put: PUT[put] });
    if (BLADES[look.classId]) this.mark = new BladeTrail(scene);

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

  /** Throw one blow of the combo. Says how long it winds up. */
  swing(combo: number, p: { mantle: string; classCharge: number; giant: boolean }): number {
    this.blow = combo;
    this.combatHold = 1.6;
    this.takeUp("hand", true);
    if (combo === 1) this.second = !this.second;
    const name = `${this.classId}-${combo}${this.second ? "b" : ""}` as SwingName, windup = windupOf(name);
    // A power that is still winding up keeps the body; anything already spent gives it back.
    if (this.power.active && !this.power.combo && this.power.t > 0) this.power.stop();
    if (!this.power.active || this.power.combo) this.power.start(name, windup, true);
    // A cut is seen (and heard) from the start of its arc; a thrust or a bash when it gets there.
    this.cutIn = Math.max(0.001, windup - (this.classId === "archer" ? 0 : CUTS.has(name) || combo === 3 ? 0.045 : 0.014));
    const charged = p.classCharge > 0 || p.giant;
    this.mark?.begin(charged ? MANTLE_EDGE[p.mantle] ?? "#ffd36b" : (combo === 3 ? FINISH_EDGE : EDGE)[this.classId] ?? "#ffffff", combo === 3, CharacterRig.graded);
    return windup;
  }

  /** Do something between the blows, unless a blow or a power has the body. */
  play(name: MomentName) {
    if (this.power.active && name !== "down") return;
    if (this.moment.name === "down" && name !== "rise") return;
    this.moment.start(name, windupOf(name), true);
  }

  /** Move the weapons, to wherever is wanted of them. */
  private takeUp(place: Place | "hand", now = false) {
    if (this.kept === place) return;
    this.kept = place; this.shown = now ? 1 : 0;
    for (const { node, hand, at } of this.kit) {
      node.parent = place === "hand" ? hand : place === "back" ? this.body : this.root;
      node.position.copyFrom(at); node.rotation.setAll(0); node.scaling.setAll(Math.max(0.01, this.shown));
    }
  }

  /** Put the weapons away for as long as an emote wants both hands: they shrink out of one place and into the other. */
  private putAway(p: PlayerView, dt: number) {
    const name = this.moment.goingOff ? "" : this.moment.name ?? "";
    const want = name === "sit" ? "ground" : HANDS_FREE.has(name) ? "back" : "hand";
    // Needed in earnest, they are simply there.
    if (this.kept !== "hand" && (this.power.active || p.guarding || p.attackTime > 0)) this.takeUp("hand", true);
    else if (want !== this.kept) { if ((this.shown -= dt / 0.09) <= 0) this.takeUp(want); }
    else this.shown = Math.min(1, this.shown + dt / 0.12);
    for (const { node } of this.kit) node.scaling.setAll(Math.max(0.01, this.shown));
  }

  /** For filming: the next combo is from the second string. */
  nextString() { this.second = false; }

  /** Raise a cheer, if they are standing about. */
  cheer() { if (this.lastMode === Mode.Ground && this.lastDown <= 0) this.play("cheer"); }

  /** Struck by something that pushes along (x, z) in the world; `share` is how much of their health it took. */
  flinch(x: number, z: number, share: number) {
    const l = Math.hypot(x, z) || 1, s = Math.sin(this.facing), c = Math.cos(this.facing);
    this.knock = { x: (x * c - z * s) / l, z: (x * s + z * c) / l, v: 0, k: 0.45 + Math.min(0.55, share * 3) };
    this.combatHold = Math.max(this.combatHold, 1);
    if (share > 0.08 && this.still && !this.moment.active) this.play(this.knock.z < 0 ? "reel-f" : "reel-b");
  }
  private still = true;

  /** Follow the blade through the time since the last frame, in steps small enough that a fast cut stays a curve. */
  private sweep(dt: number) {
    const mark = this.mark, tool = this.sword ?? this.spear, reach = BLADES[this.classId];
    if (!mark || !tool || !reach) return;
    mark.tick(dt);
    this.root.computeWorldMatrix(true);
    const base = this.root.position, now = { x: base.x, y: base.y, z: base.z, by: this.body.position.y, bz: this.body.position.z }, was = this.wasAt;
    this.wasAt = now;
    const t = this.power.t;
    if (was && dt > 0 && this.power.combo && t - dt < 0.3 && Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) < 3) {
      const steps = Math.max(1, Math.min(16, Math.ceil(dt / 0.0016))), root = this.root.getWorldMatrix(), size = this.body.scaling;
      for (let i = 1; i <= steps; i++) {
        const k = i / steps, ago = dt * (1 - k), at = t - ago;
        this.power.at(at, this.probe);
        const q = this.probe;
        Matrix.ComposeToRef(ONE, Quaternion.RotationYawPitchRoll(0, q.grip - q.eR, 0), tool.position, M[0]);
        Matrix.ComposeToRef(ONE, Quaternion.RotationYawPitchRoll(0, q.eR, 0), this.foreR.position, M[1]);
        Matrix.ComposeToRef(ONE, Quaternion.RotationYawPitchRoll(0, q.aRx, q.aRz), this.armR.position, M[2]);
        const run = 1 - 0.4 * this.stride;
        Matrix.ComposeToRef(size, Quaternion.RotationYawPitchRoll(q.yaw * run, q.pitch, q.roll), new Vector3(0, was.by + (now.by - was.by) * k, was.bz + (now.bz - was.bz) * k), M[3]);
        M[0].multiplyToRef(M[1], M[4]); M[4].multiplyToRef(M[2], M[5]); M[5].multiplyToRef(M[3], M[4]); M[4].multiplyToRef(root, M[5]);
        const hilt = Vector3.TransformCoordinates(new Vector3(0, reach[0], 0), M[5]), point = Vector3.TransformCoordinates(new Vector3(0, reach[1], 0), M[5]);
        const back = 1 - k;
        for (const v of [hilt, point]) { v.x -= (now.x - was.x) * back; v.y -= (now.y - was.y) * back; v.z -= (now.z - was.z) * back; }
        const pace = this.point ? Vector3.Distance(point, this.point) / (dt / steps) : 0;
        // Only the cut leaves a mark: not the wind-up, nor the way back to guard. A thrust has its own lines, and a shield no edge.
        const cuts = this.blow === 3 ? at > -0.055 && at < 0.26 : at > -0.036 && at < 0.1 && CUTS.has(this.power.name!);
        const strength = cuts ? smooth((pace - 9) / 16) : 0;
        if (strength > 0 || this.cutting) mark.add(hilt, point, this.cutting ? strength : 0, ago);
        this.cutting = strength > 0;
        if (this.point && at <= 0.02 && pace > 9) this.cut = point.subtract(this.point).normalize();
        this.point = point;
      }
    } else this.point = null;
    mark.draw();
  }
  /** Painted for the low, or lit for the high, quality settings (see `Effects`). */
  static graded = true;
  private readonly probe: Pose = { ...REST };
  private wasAt: { x: number; y: number; z: number; by: number; bz: number } | null = null;
  private point: Vector3 | null = null;
  private cutting = false;
  /** Which way the point was going as the last blow landed. */
  cut: Vector3 | null = null;
  private mark?: BladeTrail;

  update(p: PlayerView, dt: number, world: World, onSwing?: (ev: SwingEvent) => void, onFlight?: (ev: FlightFxEvent) => void) {
    this.time += dt;
    const safeDt = Math.max(0.001, dt);
    const hSpeed = Math.hypot(p.vx, p.vz);
    const speed = Math.hypot(p.vx, p.vy, p.vz);

    const went = { x: p.x - this.root.position.x, z: p.z - this.root.position.z };
    this.root.position.set(p.x, p.y, p.z);
    this.moments(p, dt, hSpeed, went);
    this.putAway(p, dt);
    const targetScale = p.giant ? 1.85 : 1;
    const sc = damp(this.root.scaling.x, targetScale, 8, dt);
    this.root.scaling.set(sc, sc, sc);
    // A blow turns them to face it at once.
    const facing = this.helping && this.moment.name === "kneel" ? Math.atan2(this.helping.x - p.x, this.helping.z - p.z) : p.facing;
    if (!this.holdFacing) this.facing += shortestAngle(this.facing, facing) * (1 - Math.exp(-(this.power.combo && this.power.t < 0.03 ? 60 : 12) * dt));
    this.root.rotation.y = this.facing;
    const turnRate = shortestAngle(this.prevFacing, p.facing) / safeDt;
    this.prevFacing = p.facing;

    const isFlying = p.mode === Mode.Flight || p.mode === Mode.Dive;
    const wasFlying = this.lastMode === Mode.Flight || this.lastMode === Mode.Dive;
    if (isFlying && !wasFlying) {
      this.takeoffTime = 0.42;
      if (p.downTime <= 0) this.play("takeoff");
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
    if (p.mode === Mode.Ground && this.lastMode !== Mode.Ground && !crater && p.downTime <= 0) this.touchDown(-this.lastVy, hSpeed);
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
      const combo = p.attackCombo || 1, coil = combo === 3 ? this.swing(3, p) : (this.swing(combo, p), 0);
      if (coil) onSwing?.({
        classId: this.classId, combo, coil, thrust: false, x: p.x, y: p.y + 1.15 * sc, z: p.z,
        facing: p.facing, mantle: p.mantle, charged: p.classCharge > 0 || p.giant,
      });
    }
    if (this.cutIn >= 0 && (this.cutIn -= dt) < 0 && p.downTime <= 0) {
      onSwing?.({
        classId: this.classId, combo: this.blow, thrust: this.classId === "lancer" && this.blow < 3 && !CUTS.has(this.power.name ?? ""), x: p.x, y: p.y + 1.15 * sc, z: p.z,
        facing: p.facing, mantle: p.mantle, charged: p.classCharge > 0 || p.giant,
      });
    }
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
    const isAttacking = (this.power.combo && this.power.t < 0.25) || p.attackTime > 0;
    const inCombat = isAttacking || p.guarding || airAiming || this.combatHold > 0;
    const airCombat = isFlying && p.downTime <= 0 && (inCombat || this.castTime > 0);
    if (airCombat) {
      const combatPitch = (this.classId === "archer" && inCombat) ? 0.08 : p.guarding ? 0.28 : 0.36;
      bodyPitch = Math.min(bodyPitch, combatPitch);
      legBack = Math.max(legBack, 0.38);
      legStagger = Math.max(legStagger, 0.36);
      capeLift = Math.max(capeLift, 0.78);
    }

    if (p.guarding && p.downTime <= 0) {
      elbowL = elbowR = 0;
      if (p.mode === Mode.Ground) { legStagger = Math.max(legStagger, 0.4); kneeL = 0.5; bob -= 0.06; }
      if (this.classId === "vanguard") {
        armLX = -1.3; armLZ = 0.85; shieldRotY = 1.48; bodyYaw = -0.2;
      } else if (this.classId === "saber") {
        armRX = -1.35; armRZ = -0.75; swordRotX = 2.0; swordRotZ = 0.85; bodyYaw = 0.25;
      }
    } else if ((this.combatHold > 0 || airAiming) && p.downTime <= 0) {
      // On guard: what every blow comes back to.
      const g = GUARDS[this.classId as keyof typeof GUARDS] ?? GUARDS.lancer;
      bodyYaw = g.yaw;
      armLX = g.aLx; armLZ = g.aLz; elbowL = g.eL; armRX = g.aRx; armRZ = g.aRz; elbowR = g.eR;
      swordRotX = spearRotX = g.grip; spearY = -0.6; shieldRotY = 0.9;
      bowRotX = Math.PI / 2; bowRotZ = BOW_LEVEL; bowPull = g.draw; showArrow = g.draw > 0.02;
      if (p.mode === Mode.Ground && hSpeed < 1.5) {
        bodyPitch = g.pitch; legSwing = 0; legBack = -LEAN * g.pitch; legStagger = (g.lR - g.lL) / 1.1; kneeL = g.kL; kneeR = g.kR;
        bodyY = this.planted(this.pitch, 1) - 0.012 + Math.sin(this.time * 2.6) * 0.012;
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
        if (!this.moment.active) { bodyPitch += 0.32; bodyRoll += dir * 0.28; }
      }
    }

    // Keep active melee thrust/guard level in aerial combat (Archer keeps upright level hover aim at 0.08).
    if (isFlying && p.downTime <= 0 && (isAttacking || p.guarding)) {
      const levelFix = Math.max(0, bodyPitch * 0.85);
      if (this.classId === "lancer") armRX -= levelFix;
      else if (this.classId === "vanguard") {
        armLX -= levelFix * 0.75;
        if (isAttacking) armRX -= levelFix * 0.55;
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
      bodyPitch = 1.45; bodyY = 0.2; bodyRoll = 0;
      kneeL = 0.5; kneeR = 0.15; elbowL = elbowR = -0.4;
      legSwing = 0; legBack = 0; legStagger = 0; armLX = -0.2; armRX = -0.2; armLZ = -1.2; armRZ = 1.2;
    }

    // Apply body, head look-ahead & limb transforms
    const r = 10;
    this.bodyYaw = shortestAngle(0, this.bodyYaw); // after a spin, or a somersault
    if (this.pitch < -Math.PI || this.pitch > 3.4) this.pitch = shortestAngle(0, this.pitch);
    if (p.dodgeTime <= 0) this.roll = shortestAngle(0, this.roll);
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
    this.head.rotation.y = damp(this.head.rotation.y, this.glance - this.bodyYaw * yawTrack - Math.max(-0.35, Math.min(0.35, this.roll * 0.4)), 18, dt);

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
    else if (this.power.t > 0.12 && ((p.mode === Mode.Ground && hSpeed > 5 && !this.power.combo) || p.guarding || (this.power.combo && p.dodgeTime > 0))) this.power.hurry();
    const struck = this.power.sample(dt), mover = struck ? this.power : this.moment;
    if (struck && this.moment.active && this.moment.t > 0) this.moment.letGo(0.05);
    const between = this.moment.sample(dt), pose = struck ?? between, w = pose ? mover.weight : 0;
    this.body.position.z = damp(this.body.position.z, 0, 14, dt);
    let stretch = 1.002; // never quite even: bodies that squash need a different shader, and switching to it mid-blow would stutter
    if (pose) {
      const set = (n: TransformNode, axis: "x" | "y" | "z", v: number, by = w) => { n.rotation[axis] += (v - n.rotation[axis]) * by; };
      // Someone holding a great power can still walk (or fly) with it: their legs stay their own.
      const lean = p.mode === Mode.Ground && !mover.filmed && pose.y <= 0.1 ? LEAN * Math.max(0, pose.pitch) : 0;
      // An ordinary blow is thrown on the run as well: above the hips it's all there, below them the stride carries on.
      this.stride = damp(this.stride, mover.combo && p.mode === Mode.Ground ? smooth((hSpeed - 5.6) / 1.6) : 0, 16, dt);
      const swinging = mover.combo, run = this.stride;
      const legs = mover.holding && (hSpeed > 1.2 || p.mode !== Mode.Ground) ? w * 0.15 : swinging ? w * (p.mode === Mode.Ground ? 1 - run : 0.55) : w;
      if (swinging) { pose.yaw *= 1 - 0.4 * run; pose.z *= 1 - run; pose.pitch *= 1 - 0.35 * run; }
      // The short way round, so a somersault that is over isn't undone.
      this.pitch += ((w < 1 ? shortestAngle(this.pitch, pose.pitch) : pose.pitch - this.pitch)) * w;
      this.bodyYaw += ((w < 1 ? shortestAngle(0, pose.yaw) : pose.yaw) - this.bodyYaw) * w;
      if (p.dodgeTime <= 0 || mover === this.moment) this.roll += (w < 1 ? shortestAngle(this.roll, pose.roll) : pose.roll - this.roll) * w;
      this.body.rotation.set(this.pitch, this.bodyYaw, this.roll);
      set(this.head, "x", pose.head);
      set(this.head, "y", -Math.max(-0.9, Math.min(0.9, shortestAngle(0, pose.yaw) * 0.72)));
      set(this.armL, "x", pose.aLx); set(this.armL, "z", pose.aLz); set(this.foreL, "x", pose.eL);
      set(this.armR, "x", pose.aRx); set(this.armR, "z", pose.aRz); set(this.foreR, "x", pose.eR);
      set(this.legL, "x", pose.lL - lean, legs); set(this.legR, "x", pose.lR - lean, legs);
      set(this.shinL, "x", pose.kL, legs); set(this.shinR, "x", pose.kR, legs);
      stretch = 1 + (pose.s - 1) * w;
      const grounded = p.mode === Mode.Ground;
      const y = mover.free ? 1 + pose.y : grounded ? this.planted(this.pitch, stretch) + Math.max(0, pose.y) : 1 + pose.y;
      this.body.position.y += (y - this.body.position.y) * w;
      this.body.position.z += (pose.z - this.body.position.z) * w;
      if (mover === this.moment && mover.armed) {
        // Eased from the way this class carries its weapon, and back to it.
        const g = w * mover.hold, held = (carried: number) => (g < 1 ? carried + shortestAngle(carried, pose.grip) * g : pose.grip);
        swordRotX = this.grip.sword = held(swordRotX);
        spearRotX = this.grip.spear = held(spearRotX);
        spearY += (-0.6 - spearY) * g;
      } else if (mover.armed) {
        const turn = (now: number) => (w < 1 ? shortestAngle(now, pose.grip) : pose.grip - now) * w;
        swordRotX = this.grip.sword += turn(this.grip.sword);
        spearRotX = this.grip.spear += turn(this.grip.spear);
        swordRotZ = 0; spearY = -0.6; armRate = 40;
      }
      if (pose.draw > 0.02 || mover.name === "volley") { bowRotX = Math.PI / 2; bowPull = pose.draw; showArrow = pose.draw > 0.02; }
      if ((swinging || mover.name === "idle-archer") && this.bow) { bowRotX = Math.PI / 2; bowRotZ = BOW_LEVEL + pose.grip - 2.4; this.grip.bow += (bowRotX - this.grip.bow) * w; this.bow.rotation.z += (bowRotZ - this.bow.rotation.z) * w; bowPull = pose.draw; showArrow = pose.draw > 0.02; }
      if (SHIELDED.has(mover.name ?? "")) shieldRotY = 1.48;
    }
    // A blow taken rocks them, whatever they were doing.
    const { knock, dip } = this;
    if (Math.abs(knock.k) + Math.abs(knock.v) > 0.002 && p.downTime <= 0) {
      this.body.rotation.x += knock.z * knock.k * 0.42; this.body.rotation.z -= knock.x * knock.k * 0.42;
      this.head.rotation.x -= knock.z * knock.k * 0.3;
      this.body.position.x = knock.x * knock.k * 0.14; this.body.position.z += knock.z * knock.k * 0.14;
    } else this.body.position.x = 0;
    if (dip.k > 0.001 && p.mode === Mode.Ground) this.body.position.y -= dip.k;
    // Drawn out along its path for a frame or two, the way a fast blow is painted.
    const smear = pose ? 1.002 + 0.34 * mover.smear * w : 1.002, slim = 1 / Math.sqrt(smear);
    this.armR.scaling.set(slim, smear, slim);
    this.armL.scaling.set(1 / Math.sqrt(1 + (smear - 1) * 0.5), 1 + (smear - 1) * 0.5, 1 / Math.sqrt(1 + (smear - 1) * 0.5));
    const thin = 1 / Math.sqrt(stretch);
    this.body.scaling.set(thin, stretch, thin);

    // Apply weapon articulation (the elbow bend is cancelled out, so weapons keep the angle the pose asks for)
    if (this.sword) {
      if (Math.abs(this.grip.sword - swordRotX) > 4) this.grip.sword = swordRotX - shortestAngle(this.grip.sword, swordRotX); // twirled
      this.grip.sword = damp(this.grip.sword, swordRotX, armRate, dt);
      this.sword.rotation.x = this.grip.sword - this.foreR.rotation.x;
      this.sword.rotation.z = damp(this.sword.rotation.z, swordRotZ, armRate, dt);
      if (this.swordGlow) this.swordGlow.setEnabled(p.downTime <= 0 && (p.classCharge > 0 || p.guarding || isAttacking || this.power.active));
    }
    if (this.spear) {
      if (Math.abs(this.grip.spear - spearRotX) > 4) this.grip.spear = spearRotX - shortestAngle(this.grip.spear, spearRotX);
      this.grip.spear = damp(this.grip.spear, spearRotX, armRate, dt);
      this.spear.rotation.x = this.grip.spear - this.foreR.rotation.x;
      this.spear.position.y = damp(this.spear.position.y, spearY + ELBOW, armRate, dt);
      if (this.lanceCone) {
        const fast = (p.mode === Mode.Dive || (p.mode === Mode.Flight && speed >= 22)) && p.downTime <= 0;
        this.lanceCone.setEnabled(fast || (this.power.combo && this.blow < 3 && !CUTS.has(this.power.name!) && this.power.t > -0.006 && this.power.t < 0.1));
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
    this.sweep(dt);
    if (this.shield) {
      this.shield.rotation.y = damp(this.shield.rotation.y, shieldRotY, armRate, dt);
      // Turned to face them it is held upright, whatever the arm is doing.
      this.shield.rotation.z = shieldRotY > 1.4 ? -(this.pitch + this.armL.rotation.x + this.foreL.rotation.x) : damp(this.shield.rotation.z, 0, 14, dt);
      this.shieldBarrier?.setEnabled(p.guarding && p.downTime <= 0);
      this.shieldChargeGlow?.setEnabled(p.classCharge > 0 && p.downTime <= 0);
    }

    if (this.kept !== "hand") for (const { node, put } of this.kit) { const s = put[this.kept]; node.position.set(...s.at); node.rotation.set(...s.turn); }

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

  /** Notice what calls for more than a pose: a dodge, a fall, a stop, or nothing at all for a while. */
  private moments(p: PlayerView, dt: number, hSpeed: number, went: { x: number; z: number }) {
    const m = this.moment, down = p.downTime > 0;
    for (const s of [this.knock, this.dip]) for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.008) {
      const h = Math.min(left, 0.008);
      s.v += (-210 * s.k - 17 * s.v) * h; s.k += s.v * h;
    }
    if (down && this.lastDown <= 0) this.play("down");
    else if (!down && this.lastDown > 0) { if (p.mode === Mode.Ground) this.play("rise"); else m.letGo(); }
    this.lastDown = p.downTime;

    // A dodge on foot, once it is plain which way it is going.
    if (p.dodgeTime > 0 && this.lastDodgeTime <= 0 && p.mode === Mode.Ground && !down) this.dodging = 0.08;
    if (this.dodging > 0) {
      const quick = Math.hypot(went.x, went.z) > 14 * dt && dt > 0;
      this.dodging -= dt;
      if (quick || this.dodging <= 0) {
        const way = quick ? shortestAngle(this.facing, Math.atan2(went.x, went.z)) : 0, side = Math.abs(way);
        this.dodging = 0;
        // Blows are left behind: getting out of the way comes first.
        if (this.power.combo) this.power.stop();
        this.play(side < 0.8 ? "dodge-f" : side > 2.3 ? "dodge-b" : way > 0 ? "dodge-r" : "dodge-l");
        this.holdFacing = side >= 0.8;
      }
    }

    const ground = p.mode === Mode.Ground && !down, busy = this.power.active || p.guarding || p.attackTime > 0 || this.castTime > 0;
    this.sinceSprint = ground && hSpeed > 9.6 && p.dodgeTime <= 0 ? 0 : this.sinceSprint + dt;
    if (ground && !busy && !m.active && this.sinceSprint < 0.14 && hSpeed < 6.5 && p.dodgeTime <= 0) { this.play("skid"); this.sinceSprint = 9; }
    this.still = ground && hSpeed < 1.5;
    if (!ground || busy || (hSpeed > 2 && p.dodgeTime <= 0 && !(m.active && m.t < 0.2))) this.holdFacing = false;

    // Something for the fun of it, once everyone has been told.
    if (p.emoteCount !== this.emoteSeen) {
      const late = this.emoteSeen < 0;
      this.emoteSeen = p.emoteCount;
      if (p.emote && p.emote in MOMENTS) { this.play(p.emote as MomentName); this.emoting = true; if (late) m.skipIn(); }
    }
    if (this.emoting && !p.emote) { this.emoting = false; if (m.name && (HANDS_FREE.has(m.name) || m.name === "sit" || m.name === "cheer")) m.letGo(0.28); }

    // On one knee for as long as it takes.
    if (this.helping && this.still && !busy && !m.active) this.play("kneel");
    if (m.name === "kneel" && !this.helping) m.letGo(0.25);

    // Nothing doing: they look about, and now and then find something to do with their hands.
    const loose = this.still && !busy && !this.helping && this.combatHold <= 0 && hSpeed < 0.2 && p.dodgeTime <= 0 && !p.emote;
    this.idle = loose ? this.idle + dt : 0;
    if (this.idle > this.restless && !m.active) {
      this.idle = 0; this.restless = 9 + Math.random() * 9;
      const own = `idle-${this.classId}` as MomentName;
      this.play(this.fidgets++ % 2 === 0 && own in MOMENTS ? own : "idle-stretch");
    }
    this.glanceFor -= dt;
    if (this.glanceFor <= 0) { this.glanceFor = 1.2 + Math.random() * 2.6; this.glance = this.idle > 1.5 && Math.random() < 0.65 ? (Math.random() - 0.5) * 1.5 : 0; }
    if (!loose || m.active) this.glance = 0;

    if (!m.active || m.name === "down") return;
    if (down || p.teleportCooldown > this.lastTeleportCd + 0.5) { m.letGo(0.06); return; }
    const until = STANDING[m.name as MomentName], idling = m.name!.startsWith("idle-");
    if (until !== undefined && m.t > until && (!ground || hSpeed > 2.2)) m.letGo();
    else if (HANDS_FREE.has(m.name!) || m.name === "sit") { if (busy) m.letGo(0.1); }
    else if (idling && (busy || this.combatHold > 0)) m.letGo(0.1);
    else if (m.name!.startsWith("dodge-") && m.t > 0.26 && (hSpeed > 4 || busy)) m.letGo(0.16);
    else if ((m.name === "takeoff" || m.name === "vault") && (ground || p.mode === Mode.Dive || p.dodgeTime > 0)) m.letGo(0.08);
  }

  /** Feet on the ground after coming down at `fall` m/s. */
  private touchDown(fall: number, hSpeed: number) {
    if (fall < 3) return;
    // On the move a long drop is rolled out of; standing, the knees take it.
    if (hSpeed > 5) { if (fall > 13) this.play("dodge-f"); else this.dip = { k: 0.02, v: Math.min(3.4, fall * 0.28) }; }
    else this.play(fall > 13 ? "land-hard" : "land");
  }

  /** Hide the hero when the camera is squeezed right up against them. */
  setNear(near: boolean) { this.body.setEnabled(!near); }

  dispose() {
    this.mark?.dispose();
    for (const m of this.meshes) m.dispose();
    for (const n of [...this.nodes].reverse()) n.dispose();
    this.giantAura.dispose();
    this.tempestCrown.dispose();
    this.shadow.dispose();
    this.root.dispose();
  }
}
