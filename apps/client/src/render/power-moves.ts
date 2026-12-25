import { ART, GRASP, GREAT, KING, SEVER, WINDUP, type ClassArtKind, type SkillFxKind } from "@worlds-edge/shared";
import { SWINGS, SWING_FPS } from "./combos.ts";
import { MOMENTS, MOMENT_FPS, type MomentName } from "./moments.ts";
import { CLIPS, CLIP_CHANNELS, CLIP_FPS } from "./signatures.ts";

/**
 * Key poses for every power move, timed around the instant the blow lands.
 *
 * Drawn the way fight animation is: a fast coil, a held breath while the
 * tension builds, a snap to contact with almost no in-between, then a pose
 * worth freezing on. `at` is −1 at the key press and 0 at contact, whatever
 * the wind-up lasts; after contact it is in seconds.
 *
 * A key is a pose of the whole body, but the body never moves as one piece:
 * see `PowerPose.between`. The class arts and the ordinary three-hit combos were
 * keyed in Blender instead, and are played back frame by frame (signatures.ts,
 * combos.ts); so is everything a hero does between the blows (moments.ts).
 */
/** One blow of a class's combo: "saber-1" to "archer-3", or "saber-1b" from its second string. */
export type SwingName = `${"saber" | "vanguard" | "lancer" | "archer"}-${1 | 2 | 3}${"" | "b"}`;
export type MoveName = SkillFxKind | SwingName | MomentName | "crater" | "gather-spear" | "gather-moon" | "gather-peak";

/**
 * One pose, in radians and metres. Arms: x negative swings forward and up
 * (−1.57 level, −3 overhead), z away from the body. Legs: x positive goes back.
 */
export interface Pose {
  /** Height of the hips above standing, and how far they lead the feet. */
  y: number; z: number;
  pitch: number; yaw: number; roll: number; head: number;
  aLx: number; aLz: number; eL: number;
  aRx: number; aRz: number; eR: number;
  lL: number; lR: number; kL: number; kR: number;
  cape: number;
  /** Stretch along the spine (volume is kept by squeezing the sides). */
  s: number;
  /** Angle of the blade or shaft to the forearm. */
  grip: number;
  /** How far a bow is drawn. */
  draw: number;
}
export const REST: Pose = {
  y: 0, z: 0, pitch: 0.05, yaw: 0, roll: 0, head: 0, aLx: -0.3, aLz: -0.25, eL: -0.5, aRx: -0.3, aRz: 0.25, eR: -0.5,
  lL: -0.25, lR: 0.25, kL: 0.35, kR: 0.2, cape: 0.4, s: 1, grip: 2.4, draw: 0,
};
const CHANNELS = Object.keys(REST) as Array<keyof Pose>;

/**
 * How each part follows the body: `late`, seconds it trails the hips by on the
 * way into a pose; `whip`, how much of a strike it holds back for the end (all
 * parts land together); `spring`, how far past the mark it carries on after one.
 */
const FOLLOW: Record<keyof Pose, { late: number; whip: number; spring: number }> = (() => {
  const f = (late: number, whip: number, spring: number) => ({ late, whip, spring });
  return {
    y: f(0, 4, 0), z: f(0, 3.4, 0.03), pitch: f(0, 4, 0.08), yaw: f(0.012, 4, 0.06), roll: f(0.03, 4.5, 0.12), head: f(0.05, 5.5, 0.16),
    // Out before across, so the hands travel on curves; and never both arms at once.
    aLx: f(0.045, 5.5, 0.1), aLz: f(0.03, 3.6, 0.13), eL: f(0.075, 6, 0.16), aRx: f(0.025, 5, 0.08), aRz: f(0.045, 3.4, 0.11), eR: f(0.06, 6, 0.14),
    lL: f(0, 3.6, 0), lR: f(0.02, 4.4, 0), kL: f(0.02, 4, 0), kR: f(0.035, 4.6, 0), cape: f(0.09, 6, 0.4), s: f(0, 5, 0.35), grip: f(0.08, 6.5, 0.12), draw: f(0, 5, 0),
  };
})();

/** `snap` barely moves, then is simply there: each part has its own share of it, above. */
type Ease = "out" | "in" | "inOut" | "snap";
interface Key { at: number; ease: Ease; pose: Pose }
interface Move {
  keys: Key[];
  /** Seconds after contact until control returns to the ordinary pose. */
  end: number;
  /** How much the held coil trembles. */
  strain: number;
  /** Seconds after contact between which the body goes on straining. */
  labour?: [number, number];
  /** Stays in its last pose until something else takes over: a great power being held. */
  holds?: boolean;
}

const key = (at: number, ease: Ease, pose: Partial<Pose>): Key => ({ at, ease, pose: { ...REST, ...pose } });
const move = (strain: number, end: number, ...keys: Key[]): Move => ({ strain, end, keys });
const TURN = Math.PI * 2;

const SLAM_HIT: Partial<Pose> = { y: -0.46, z: 0.15, pitch: 0.92, head: -0.55, aLx: -1.25, aLz: 0.12, eL: 0, aRx: -1.25, aRz: -0.12, eR: 0, lL: -1.25, kL: 1.45, lR: 0.55, kR: 0.8, cape: 1.5, s: 0.9, grip: 3 };
const LANDED: Partial<Pose> = { y: -0.55, z: 0.1, pitch: 0.55, yaw: -0.25, head: -0.5, aLx: 0.75, aLz: -1.05, eL: -0.2, aRx: -0.75, aRz: 0.2, eR: 0, lL: -1.35, kL: 1.7, lR: 0.35, kR: 1.5, cape: 1.6, s: 0.9, grip: 2.9 };

type Keyed = Exclude<MoveName, ClassArtKind | SwingName | MomentName>;
const MOVES: Record<Keyed, Move> = {
  // --- Titan ---------------------------------------------------------------------
  /** Crouch, leap with both fists overhead, hammer the ground. */
  slam: move(0.3, 0.62,
    key(-0.72, "out", { y: -0.36, pitch: 0.5, aLx: 0.95, aRx: 0.95, eL: -0.3, eR: -0.3, lL: -0.8, kL: 1.3, lR: -0.2, kR: 1.1, s: 0.88 }),
    key(-0.3, "out", { y: 1.55, pitch: -0.5, head: 0.2, aLx: -2.95, aLz: 0.18, eL: -0.6, aRx: -2.95, aRz: -0.18, eR: -0.6, lL: 0.5, kL: 1.3, lR: 0.85, kR: 1.5, cape: 1.5, s: 1.12, grip: 2.2 }),
    key(-0.16, "inOut", { y: 1.62, pitch: -0.62, head: 0.3, aLx: -3.15, aLz: 0.2, eL: -0.75, aRx: -3.15, aRz: -0.2, eR: -0.75, lL: 0.65, kL: 1.45, lR: 0.95, kR: 1.6, cape: 1.1, s: 1.06, grip: 2.1 }),
    key(0, "snap", SLAM_HIT),
    key(0.3, "out", { ...SLAM_HIT, y: -0.42, pitch: 0.84, s: 0.97, cape: 0.7 })),
  /** Tear a boulder out of the ground, heave it up, throw with the whole body. */
  hurl: move(0.5, 0.5,
    key(-0.7, "out", { y: -0.42, pitch: 1, head: -0.3, aLx: -1, aLz: -0.25, eL: -0.1, aRx: -1, aRz: 0.25, eR: -0.1, lL: -0.7, kL: 1.4, lR: 0.1, kR: 1.1, s: 0.92 }),
    key(-0.22, "out", { y: 0.12, z: -0.12, pitch: -0.42, yaw: 0.35, aLx: -2.85, aLz: -0.12, eL: -0.45, aRx: -2.85, aRz: 0.12, eR: -0.45, lL: -0.55, kL: 0.3, lR: 0.55, kR: 0.5, s: 1.08, grip: 2.2 }),
    key(0, "snap", { y: -0.2, z: 0.3, pitch: 0.66, yaw: -0.35, head: -0.45, aLx: -1.35, aLz: -0.1, eL: 0, aRx: -1.35, aRz: 0.1, eR: 0, lL: -1.15, kL: 1, lR: 0.85, kR: 0.25, cape: 1.4, s: 1.05, grip: 3 }),
    key(0.22, "out", { y: -0.24, z: 0.34, pitch: 0.8, yaw: -0.5, head: -0.5, aLx: -0.7, aLz: -0.3, eL: -0.2, aRx: -0.6, aRz: -0.2, eR: -0.2, lL: -1.15, kL: 1.05, lR: 0.9, kR: 0.3, cape: 0.9, grip: 2.8 })),
  /** Curl in on the power, shake with it, burst open and roar. */
  colossal: move(1, 0.95,
    key(-0.82, "out", { y: -0.28, pitch: 0.55, head: 0.3, aLx: -0.9, aLz: 0.55, eL: -1.6, aRx: -0.9, aRz: -0.55, eR: -1.6, lL: -0.6, kL: 1, lR: -0.1, kR: 0.8, s: 0.94 }),
    key(-0.1, "inOut", { y: -0.5, pitch: 0.92, head: 0.35, aLx: -0.8, aLz: 0.75, eL: -2, aRx: -0.8, aRz: -0.75, eR: -2, lL: -0.85, kL: 1.5, lR: -0.35, kR: 1.3, cape: 0.8, s: 0.84 }),
    key(0, "snap", { y: 0.22, pitch: -0.42, head: -0.6, aLx: -0.35, aLz: -1.75, eL: -1.15, aRx: -0.35, aRz: 1.75, eR: -1.15, lL: -0.5, kL: 0.35, lR: 0.4, kR: 0.35, cape: 1.7, s: 1.14 }),
    key(0.55, "out", { y: -0.12, pitch: -0.3, head: -0.5, aLx: -0.25, aLz: -1.35, eL: -1.35, aRx: -0.25, aRz: 1.35, eR: -1.35, lL: -0.5, kL: 0.5, lR: 0.4, kR: 0.45, cape: 1.1 })),
  leap: move(0, 0.55,
    key(0, "snap", { y: -0.3, pitch: 0.4, aLx: 0.6, aRx: 0.5, lL: -0.9, kL: 1.5, lR: 0, kR: 1.2, s: 0.84 }),
    key(0.1, "out", { y: 0.25, pitch: 0.12, yaw: -0.4, head: -0.55, aLx: 0.45, aLz: -0.35, eL: -1.2, aRx: -3.05, aRz: 0.05, eR: 0, lL: -1.35, kL: 1.8, lR: 0.35, kR: 0.15, cape: 1.6, s: 1.2, grip: 3 }),
    key(0.4, "out", { y: 0.12, pitch: 0.2, yaw: -0.3, head: -0.5, aLx: 0.4, aLz: -0.4, eL: -1, aRx: -2.9, aRz: 0.08, eR: -0.1, lL: -1.1, kL: 1.5, lR: 0.35, kR: 0.3, cape: 1.4, s: 1.05, grip: 3 })),

  // --- Storm ---------------------------------------------------------------------
  /** Draw the charge back to the shoulder, then drive the palm at the target. */
  chain: move(0.4, 0.42,
    key(-0.45, "out", { y: -0.16, z: -0.12, pitch: -0.1, yaw: 0.95, aLx: -1.45, aLz: 0.15, eL: 0, aRx: -0.5, aRz: 0.9, eR: -1.9, lL: -0.5, kL: 0.6, lR: 0.5, kR: 0.7, s: 0.96 }),
    key(0, "snap", { y: -0.18, z: 0.28, pitch: 0.24, yaw: -0.75, head: -0.1, aLx: 0.7, aLz: -0.5, eL: -0.8, aRx: -1.72, aRz: 0.62, eR: 0, lL: -1, kL: 0.95, lR: 0.85, kR: 0.15, cape: 1.4, s: 1.05, grip: 3.05 }),
    key(0.22, "out", { y: -0.14, z: 0.2, pitch: 0.12, yaw: -0.6, aLx: 0.6, aLz: -0.45, eL: -0.8, aRx: -1.85, aRz: 0.5, eR: -0.1, lL: -0.9, kL: 0.85, lR: 0.8, kR: 0.2, cape: 0.9, grip: 3 })),
  /** Fold around the charge, then fling it out in every direction. */
  static: move(0.8, 0.52,
    key(-0.5, "out", { y: -0.3, pitch: 0.6, head: 0.2, aLx: -1, aLz: 0.8, eL: -1.7, aRx: -1, aRz: -0.8, eR: -1.7, lL: -0.7, kL: 1.3, lR: -0.2, kR: 1.1, s: 0.86 }),
    key(0, "snap", { y: 0.75, pitch: -0.4, head: -0.4, aLx: -0.3, aLz: -1.95, eL: 0, aRx: -0.3, aRz: 1.95, eR: 0, lL: 0.25, kL: 0.5, lR: 0.55, kR: 0.9, cape: 1.8, s: 1.18, grip: 1.6 }),
    key(0.28, "inOut", { y: 0.62, pitch: -0.3, head: -0.3, aLx: -0.25, aLz: -1.7, eL: -0.2, aRx: -0.25, aRz: 1.7, eR: -0.2, lL: 0.2, kL: 0.6, lR: 0.45, kR: 0.9, cape: 1.3, s: 1.04, grip: 1.6 })),
  /** Rise with one hand to the sky, then bring the whole storm down with it. */
  tempest: move(0.7, 0.95,
    key(-0.72, "out", { y: -0.3, pitch: 0.4, aLx: 0.5, aLz: -0.6, eL: -0.6, aRx: 0.4, aRz: 0.6, eR: -0.8, lL: -0.6, kL: 1.2, lR: 0, kR: 1, s: 0.9 }),
    key(-0.4, "out", { y: 1.5, pitch: -0.22, yaw: 0.35, head: -0.6, aLx: 0.3, aLz: -0.85, eL: -0.4, aRx: -3.05, aRz: 0.12, eR: 0, lL: 0.1, kL: 0.5, lR: 0.4, kR: 1, cape: 1.7, s: 1.15, grip: 3.1 }),
    key(-0.1, "inOut", { y: 1.75, pitch: -0.4, yaw: 0.6, head: -0.65, aLx: 0.35, aLz: -1, eL: -0.4, aRx: -3.35, aRz: 0.2, eR: -0.25, lL: 0.2, kL: 0.7, lR: 0.5, kR: 1.2, cape: 1.5, s: 1.08, grip: 3 }),
    key(0, "snap", { y: -0.5, z: 0.15, pitch: 0.7, yaw: -0.45, head: -0.45, aLx: 1.1, aLz: -0.9, eL: -0.2, aRx: -1.05, aRz: 0.1, eR: 0, lL: -1.3, kL: 1.6, lR: 0.4, kR: 1.4, cape: 1.8, s: 0.92, grip: 3 }),
    key(0.5, "out", { y: -0.46, z: 0.12, pitch: 0.58, yaw: -0.35, head: -0.5, aLx: 0.85, aLz: -0.85, eL: -0.3, aRx: -0.95, aRz: 0.12, eR: -0.1, lL: -1.25, kL: 1.55, lR: 0.4, kR: 1.4, cape: 0.8, grip: 2.9 })),
  updraft: move(0, 0.6,
    key(0, "snap", { y: -0.3, pitch: 0.3, aLx: 0.5, aLz: -0.8, aRx: 0.5, aRz: 0.8, lL: -0.7, kL: 1.3, lR: 0, kR: 1.1, s: 0.86 }),
    key(0.26, "out", { y: 0.5, yaw: TURN * 0.8, pitch: -0.1, head: -0.4, aLx: -1.9, aLz: -1.35, eL: 0, aRx: -1.9, aRz: 1.35, eR: 0, lL: 0.1, kL: 0.3, lR: 0.3, kR: 0.8, cape: 1.7, s: 1.18 }),
    key(0.48, "out", { y: 0.2, yaw: TURN, pitch: 0, head: -0.3, aLx: -1.5, aLz: -1.3, eL: -0.2, aRx: -1.5, aRz: 1.3, eR: -0.2, lL: 0.1, kL: 0.3, lR: 0.25, kR: 0.7, cape: 1.3 })),

  // --- Tide ----------------------------------------------------------------------
  /** Reach out and take hold of the current, then haul it in with both fists. */
  undertow: move(0.3, 0.45,
    key(-0.45, "out", { y: -0.05, z: 0.22, pitch: 0.42, head: -0.3, aLx: -1.55, aLz: -0.75, eL: 0, aRx: -1.55, aRz: 0.75, eR: 0, lL: -0.85, kL: 0.8, lR: 0.7, kR: 0.2, cape: 0.9, s: 1.06, grip: 3 }),
    key(0, "snap", { y: -0.32, z: -0.3, pitch: -0.34, yaw: 0.3, head: 0.1, aLx: 0.6, aLz: -0.35, eL: -1.9, aRx: 0.6, aRz: 0.35, eR: -1.9, lL: -0.95, kL: 0.7, lR: 0.25, kR: 1.2, cape: 0.2, s: 0.95 }),
    key(0.26, "out", { y: -0.28, z: -0.24, pitch: -0.24, yaw: 0.22, aLx: 0.45, aLz: -0.35, eL: -1.7, aRx: 0.45, aRz: 0.35, eR: -1.7, lL: -0.85, kL: 0.7, lR: 0.25, kR: 1.1 })),
  /** Both hands cup the pressure at the hip, then drive it out ahead. */
  surge: move(1, 0.6,
    key(-0.5, "out", { y: -0.3, z: -0.18, pitch: 0.2, yaw: 1.05, head: 0, aLx: -0.55, aLz: 0.95, eL: -0.9, aRx: 0.55, aRz: 0.2, eR: -1.3, lL: -0.8, kL: 1, lR: 0.45, kR: 1, s: 0.93 }),
    key(-0.14, "inOut", { y: -0.36, z: -0.24, pitch: 0.24, yaw: 1.25, head: 0, aLx: -0.45, aLz: 1.05, eL: -1, aRx: 0.75, aRz: 0.2, eR: -1.4, lL: -0.85, kL: 1.1, lR: 0.45, kR: 1.1, s: 0.9 }),
    key(0, "snap", { y: -0.26, z: 0.32, pitch: 0.34, yaw: 0, head: -0.25, aLx: -1.85, aLz: 0.3, eL: 0, aRx: -1.85, aRz: -0.3, eR: 0, lL: -1.15, kL: 1.05, lR: 0.95, kR: 0.1, cape: 1.8, s: 1.06, grip: 3 }),
    key(0.36, "out", { y: -0.28, z: 0.16, pitch: 0.2, head: -0.15, aLx: -1.75, aLz: 0.28, eL: -0.1, aRx: -1.75, aRz: -0.28, eR: -0.1, lL: -1.05, kL: 1.05, lR: 0.85, kR: 0.2, cape: 1.5, grip: 3 })),
  /** Raise the sea with open arms, then throw it forward. */
  riptide: move(0.6, 0.95,
    key(-0.74, "out", { y: -0.42, pitch: 0.75, head: 0.1, aLx: 0.7, aLz: -0.75, eL: 0, aRx: 0.7, aRz: 0.75, eR: 0, lL: -0.9, kL: 1.5, lR: 0, kR: 1.3, s: 0.9 }),
    key(-0.24, "inOut", { y: 0.9, z: -0.15, pitch: -0.36, head: -0.5, aLx: -2.6, aLz: -0.65, eL: -0.15, aRx: -2.6, aRz: 0.65, eR: -0.15, lL: 0, kL: 0.4, lR: 0.4, kR: 0.8, cape: 1.6, s: 1.16, grip: 2.8 }),
    key(-0.1, "inOut", { y: 1, z: -0.22, pitch: -0.5, head: -0.45, aLx: -2.95, aLz: -0.55, eL: -0.35, aRx: -2.95, aRz: 0.55, eR: -0.35, lL: 0.1, kL: 0.5, lR: 0.5, kR: 0.9, cape: 1.3, s: 1.1, grip: 2.6 }),
    key(0, "snap", { y: -0.2, z: 0.35, pitch: 0.6, head: -0.5, aLx: -1.6, aLz: -0.2, eL: 0, aRx: -1.6, aRz: 0.2, eR: 0, lL: -1.2, kL: 1.1, lR: 0.95, kR: 0.2, cape: 1.9, s: 1.04, grip: 3 }),
    key(0.5, "out", { y: -0.22, z: 0.25, pitch: 0.42, head: -0.4, aLx: -1.5, aLz: -0.35, eL: -0.1, aRx: -1.5, aRz: 0.35, eR: -0.1, lL: -1.1, kL: 1.05, lR: 0.9, kR: 0.3, cape: 1.4, grip: 3 })),
  surface: move(0, 0.65,
    key(0, "snap", { y: -0.2, pitch: 0.3, yaw: 0.3, aLx: 0.6, aRx: 0.6, lL: -0.6, kL: 1.1, lR: 0.3, kR: 0.9, s: 0.9 }),
    key(0.12, "out", { y: -0.1, z: 0.1, pitch: 0.5, yaw: -0.95, roll: 0.22, head: -0.25, aLx: -0.6, aLz: -1.5, eL: -0.1, aRx: 0.4, aRz: 1.35, eR: -0.1, lL: -0.75, kL: 0.95, lR: 0.6, kR: 0.85, cape: 1.8, s: 1.06 }),
    key(0.45, "inOut", { y: -0.05, pitch: 0.42, yaw: -0.8, roll: -0.16, head: -0.2, aLx: -0.7, aLz: -1.35, eL: -0.1, aRx: 0.3, aRz: 1.45, eR: -0.1, lL: -0.65, kL: 0.85, lR: 0.55, kR: 0.8, cape: 1.5 })),

  /** Wound right round to one side, then the whole body opens in a single flat sweep. */
  cutter: move(0.5, 0.55,
    key(-0.4, "out", { y: -0.3, z: -0.14, pitch: 0.24, yaw: 1.5, head: 0, aLx: -1.3, aLz: 0.7, eL: -0.5, aRx: -1.1, aRz: 1.2, eR: -0.6, lL: -0.8, kL: 1.1, lR: 0.5, kR: 1.1, s: 0.93, grip: 2.9 }),
    key(0, "snap", { y: -0.26, z: 0.3, pitch: 0.3, yaw: -0.8, roll: 0.1, head: -0.2, aLx: -0.9, aLz: -1.5, eL: 0, aRx: -1.6, aRz: 0.9, eR: 0, lL: -1.2, kL: 1.15, lR: 0.95, kR: 0.15, cape: 1.9, s: 1.05, grip: 3.1 }),
    key(0.26, "out", { y: -0.26, z: 0.26, pitch: 0.26, yaw: -1.35, roll: 0.08, head: -0.15, aLx: -0.5, aLz: -1.55, eL: -0.1, aRx: -1.35, aRz: 0.4, eR: 0, lL: -1.15, kL: 1.1, lR: 0.95, kR: 0.2, cape: 1.2, grip: 3 })),
  moon: move(0, 0.6,
    key(-0.35, "out", { y: 0.1, z: -0.26, pitch: -0.5, head: -0.2, aLx: -3.1, aLz: -0.35, eL: -0.6, aRx: -3.1, aRz: 0.35, eR: -0.6, lL: -0.4, kL: 0.3, lR: 0.5, kR: 0.7, cape: 0.6, s: 1.1, grip: 2.6 }),
    key(0, "snap", { y: -0.24, z: 0.36, pitch: 0.62, head: -0.5, aLx: -1.5, aLz: -0.2, eL: 0, aRx: -1.5, aRz: 0.2, eR: 0, lL: -1.2, kL: 1.1, lR: 0.95, kR: 0.2, cape: 1.8, s: 1.04, grip: 3 }),
    key(0.3, "out", { y: -0.24, z: 0.3, pitch: 0.4, head: -0.4, aLx: -1.45, aLz: -0.7, eL: -0.2, aRx: -1.45, aRz: 0.7, eR: -0.2, lL: -1.1, kL: 1.05, lR: 0.9, kR: 0.3, cape: 1.1, grip: 2.9 })),
  /** The globe is held up on open hands, swaying with its weight. */
  "gather-moon": { ...move(0.25, 9,
    key(-0.82, "out", { y: -0.34, pitch: 0.5, head: 0.1, aLx: -0.4, aLz: -0.9, eL: -0.3, aRx: -0.4, aRz: 0.9, eR: -0.3, lL: -0.75, kL: 1.3, lR: 0, kR: 1.1, s: 0.92 }),
    key(-0.35, "inOut", { y: -0.02, pitch: -0.16, head: -0.45, aLx: -2.7, aLz: -0.6, eL: -0.35, aRx: -2.7, aRz: 0.6, eR: -0.35, lL: -0.35, kL: 0.4, lR: 0.35, kR: 0.4, cape: 1, s: 1.05, grip: 2.7 }),
    key(0, "inOut", { y: -0.04, pitch: -0.26, head: -0.5, aLx: -2.95, aLz: -0.5, eL: -0.25, aRx: -2.95, aRz: 0.5, eR: -0.25, lL: -0.5, kL: 0.5, lR: 0.45, kR: 0.5, cape: 1.4, s: 1.07, grip: 2.7 })), holds: true },

  // --- Newer storm and titan powers ---------------------------------------------------------
  /** Round once with both arms out, then fling the wind away. */
  cyclone: move(0.3, 0.6,
    key(-0.55, "out", { y: -0.34, pitch: 0.4, yaw: 0.9, aLx: -0.6, aLz: 0.6, eL: -1.2, aRx: 0.3, aRz: 0.5, eR: -1.2, lL: -0.7, kL: 1.2, lR: 0, kR: 1, s: 0.9 }),
    key(0, "in", { y: 0.3, z: 0.15, yaw: 0.9 - TURN - 0.9, pitch: 0.1, head: -0.2, aLx: -1.5, aLz: -1.4, eL: 0, aRx: -1.5, aRz: 1.4, eR: 0, lL: -0.3, kL: 0.5, lR: 0.5, kR: 0.7, cape: 1.8, s: 1.12, grip: 2.6 }),
    key(0.12, "out", { y: -0.24, z: 0.32, yaw: -TURN - 0.5, pitch: 0.4, head: -0.3, aLx: 0.5, aLz: -1.1, eL: -0.2, aRx: -1.7, aRz: 0.3, eR: 0, lL: -1.15, kL: 1.1, lR: 0.9, kR: 0.2, cape: 1.7, s: 1.03, grip: 3 }),
    key(0.34, "out", { y: -0.22, z: 0.26, yaw: -TURN - 0.4, pitch: 0.3, head: -0.3, aLx: 0.45, aLz: -1, eL: -0.3, aRx: -1.8, aRz: 0.3, eR: -0.1, lL: -1.1, kL: 1.05, lR: 0.9, kR: 0.3, cape: 1, grip: 2.9 })),
  /** A javelin throw: weight back, then everything through the shoulder. */
  spear: move(0, 0.6,
    key(-0.4, "out", { y: -0.12, z: -0.32, pitch: -0.42, yaw: 1.15, head: 0, aLx: -1.7, aLz: 0.25, eL: 0, aRx: -2.6, aRz: 0.75, eR: -1.1, lL: -0.7, kL: 0.3, lR: 0.55, kR: 1.1, cape: 0.5, s: 1.04, grip: 2.2 }),
    key(0, "snap", { y: -0.26, z: 0.42, pitch: 0.66, yaw: -0.85, head: -0.35, aLx: 0.9, aLz: -0.7, eL: -0.6, aRx: -1.35, aRz: -0.1, eR: 0, lL: -1.3, kL: 1.15, lR: 1.05, kR: 0.1, cape: 1.9, s: 1.06, grip: 3.05 }),
    key(0.3, "out", { y: -0.28, z: 0.36, pitch: 0.72, yaw: -1.05, head: -0.35, aLx: 0.8, aLz: -0.8, eL: -0.6, aRx: -0.8, aRz: -0.35, eR: -0.1, lL: -1.25, kL: 1.15, lR: 1, kR: 0.2, cape: 1.1, grip: 3 })),
  "gather-spear": { ...move(0.45, 9,
    key(-0.8, "out", { y: -0.24, pitch: 0.3, yaw: 0.4, aLx: -0.6, aLz: -0.4, eL: -0.8, aRx: -0.9, aRz: 0.5, eR: -1.3, lL: -0.6, kL: 1, lR: 0.2, kR: 0.9, s: 0.95 }),
    key(-0.45, "out", { y: -0.06, z: -0.1, pitch: -0.18, yaw: 0.75, head: -0.05, aLx: -1.5, aLz: 0.1, eL: -0.1, aRx: -2.85, aRz: 0.35, eR: -0.35, lL: -0.65, kL: 0.5, lR: 0.5, kR: 0.6, cape: 1, s: 1.04, grip: 2.4 }),
    key(0, "inOut", { y: -0.14, z: -0.18, pitch: -0.28, yaw: 0.95, head: -0.05, aLx: -1.62, aLz: 0.2, eL: 0, aRx: -2.95, aRz: 0.45, eR: -0.3, lL: -0.85, kL: 0.6, lR: 0.6, kR: 0.9, cape: 1.5, s: 1.05, grip: 2.4 })), holds: true },
  /** Plant a hand on the earth, feel for them, and make a fist. */
  grasp: move(0.4, GRASP.hold + 0.45,
    key(-0.5, "out", { y: 0.15, pitch: -0.3, yaw: 0.3, head: 0.1, aLx: 0.3, aLz: -0.7, eL: -0.6, aRx: -3, aRz: 0.2, eR: -0.5, lL: -0.7, kL: 1.3, lR: 0.4, kR: 0.4, s: 1.1, grip: 2.4 }),
    key(0, "snap", { ...LANDED, pitch: 0.72, head: -0.65, aRx: -1, aRz: 0.05 }),
    key(0.28, "out", { ...LANDED, y: -0.42, pitch: 0.4, yaw: 0, head: -0.45, aLx: 0.5, aRx: -1.5, aRz: 0.05, eR: -0.35, s: 0.98, cape: 0.8 }),
    key(GRASP.hold, "snap", { y: -0.2, z: -0.05, pitch: -0.12, yaw: 0.25, head: -0.2, aLx: 0.45, aLz: -0.8, eL: -0.5, aRx: -1.25, aRz: 0.2, eR: -1.75, lL: -0.9, kL: 0.9, lR: 0.55, kR: 0.7, cape: 1.4, s: 1.05, grip: 1.9 })),
  peak: move(0, 0.75,
    key(-0.4, "out", { y: 0.05, z: -0.3, pitch: -0.55, head: 0, aLx: -3.2, aLz: -0.25, eL: -0.7, aRx: -3.2, aRz: 0.25, eR: -0.7, lL: -0.35, kL: 0.4, lR: 0.55, kR: 0.9, cape: 0.6, s: 1.12, grip: 2.4 }),
    key(0, "snap", { ...SLAM_HIT, y: -0.32, z: 0.3, pitch: 0.8 }),
    key(0.45, "out", { ...SLAM_HIT, y: -0.36, z: 0.25, pitch: 0.66, head: -0.6, s: 0.98, cape: 0.7 })),
  /** Tear it loose from below, then get under it and lift with everything there is. */
  "gather-peak": { ...move(1, 9,
    key(-0.8, "out", { y: -0.48, pitch: 0.95, head: -0.4, aLx: -0.9, aLz: -0.4, eL: -0.1, aRx: -0.9, aRz: 0.4, eR: -0.1, lL: -0.95, kL: 1.6, lR: -0.2, kR: 1.4, s: 0.88 }),
    key(-0.45, "in", { y: -0.3, pitch: 0.15, head: -0.3, aLx: -2.4, aLz: -0.45, eL: -1.1, aRx: -2.4, aRz: 0.45, eR: -1.1, lL: -0.8, kL: 1.3, lR: 0.1, kR: 1.1, cape: 0.8, s: 0.92, grip: 2.4 }),
    key(0, "inOut", { y: -0.12, pitch: -0.14, head: -0.35, aLx: -3, aLz: -0.4, eL: -0.35, aRx: -3, aRz: 0.4, eR: -0.35, lL: -0.7, kL: 0.8, lR: 0.4, kR: 0.7, cape: 1.4, s: 0.98, grip: 2.4 })), holds: true },

  // --- Forbidden arts ------------------------------------------------------------------
  // Contact is the moment it's let go. What follows, up to the last blow, is still part of the performance.
  /** Calls one star to each hand, brings them together over the head against all their strength, and throws. */
  twin: move(0.55, 1.15,
    key(-0.9, "out", { y: -0.34, pitch: 0.42, head: 0.05, aLx: 0.35, aLz: -0.55, eL: -0.7, aRx: 0.35, aRz: 0.55, eR: -0.7, lL: -0.75, kL: 1.25, lR: 0.05, kR: 1.05, s: 0.9 }),
    key(-0.72, "out", { y: 0.04, z: -0.05, pitch: -0.24, head: -0.25, aLx: -1.1, aLz: -1.5, eL: -0.05, aRx: -1.1, aRz: 1.5, eR: -0.05, lL: -0.4, kL: 0.4, lR: 0.45, kR: 0.5, cape: 1.2, s: 1.08 }),
    key(-0.32, "in", { y: -0.1, z: -0.08, pitch: -0.3, head: -0.45, aLx: -2.75, aLz: 0.12, eL: -0.75, aRx: -2.75, aRz: -0.12, eR: -0.75, lL: -0.6, kL: 0.75, lR: 0.5, kR: 0.75, cape: 1.6, s: 0.98 }),
    key(-0.15, "inOut", { y: -0.04, z: -0.12, pitch: -0.36, head: -0.5, aLx: -2.95, aLz: -0.12, eL: -0.2, aRx: -2.95, aRz: 0.12, eR: -0.2, lL: -0.6, kL: 0.6, lR: 0.5, kR: 0.6, cape: 1.4, s: 1.08 }),
    key(-0.05, "out", { y: -0.12, z: -0.36, pitch: -0.52, yaw: 0.7, head: -0.1, aLx: -1.6, aLz: 0.1, eL: -0.1, aRx: -3, aRz: 0.55, eR: -0.9, lL: -0.85, kL: 0.4, lR: 0.55, kR: 1.2, cape: 0.5, s: 1.05 }),
    key(0, "snap", { y: -0.32, z: 0.46, pitch: 0.62, yaw: -0.75, head: -0.4, aLx: 0.95, aLz: -0.8, eL: -0.5, aRx: -1.5, aRz: 0.02, eR: 0, lL: -1.35, kL: 1.2, lR: 1.05, kR: 0.1, cape: 2, s: 1.08, grip: 3 }),
    key(0.7, "out", { y: -0.28, z: 0.36, pitch: 0.42, yaw: -0.6, head: -0.3, aLx: 0.8, aLz: -0.7, eL: -0.6, aRx: -1.62, aRz: 0.08, eR: -0.08, lL: -1.2, kL: 1.15, lR: 0.95, kR: 0.25, cape: 1.2, grip: 3 }),
    // The open hand closes, and it goes off.
    key(ART.twin.lead, "snap", { y: -0.22, z: 0.2, pitch: 0.2, yaw: -0.25, head: -0.2, aLx: 0.7, aLz: -0.7, eL: -0.6, aRx: -1.35, aRz: 0.15, eR: -1.2, lL: -1, kL: 1, lR: 0.8, kR: 0.4, cape: 1.7, s: 1.03 })),
  /** One arm goes up to call them down out of the sky; the hand closes, and the arm falls like a gavel. */
  verdict: { ...move(0.2, ART.verdict.lead + 0.62,
    key(-0.45, "out", { y: -0.32, pitch: 0.4, yaw: 0.5, head: 0.1, aLx: -0.5, aLz: -0.6, eL: -0.6, aRx: -0.4, aRz: -0.7, eR: -1, lL: -0.7, kL: 1.2, lR: 0.1, kR: 1, s: 0.9 }),
    key(0, "snap", { y: 0.05, z: 0, pitch: -0.22, yaw: -0.3, head: -0.4, aLx: 0.35, aLz: -0.75, eL: -0.25, aRx: -3.05, aRz: 0.12, eR: 0, lL: -0.35, kL: 0.2, lR: 0.35, kR: 0.2, cape: 1.6, s: 1.12, grip: 3.05 }),
    key(ART.verdict.lead - 0.42, "inOut", { y: 0, z: -0.04, pitch: -0.28, yaw: -0.2, head: -0.45, aLx: 0.45, aLz: -0.85, eL: -0.3, aRx: -2.95, aRz: 0.25, eR: -0.28, lL: -0.5, kL: 0.35, lR: 0.45, kR: 0.35, cape: 1.3, s: 1.06, grip: 2.8 }),
    key(ART.verdict.lead - 0.12, "out", { y: 0.12, z: -0.16, pitch: -0.42, yaw: 0.35, head: -0.35, aLx: -0.7, aLz: -0.6, eL: -0.3, aRx: -3.25, aRz: 0.35, eR: -0.7, lL: -0.45, kL: 0.3, lR: 0.5, kR: 0.4, cape: 0.8, s: 1.13, grip: 2.5 }),
    key(ART.verdict.lead, "snap", { y: -0.42, z: 0.3, pitch: 0.6, yaw: -0.65, head: -0.5, aLx: 0.9, aLz: -0.9, eL: -0.3, aRx: -0.85, aRz: 0.1, eR: 0, lL: -1.3, kL: 1.5, lR: 0.7, kR: 0.75, cape: 2, s: 0.93, grip: 3 }),
    key(ART.verdict.lead + 0.4, "out", { y: -0.38, z: 0.25, pitch: 0.48, yaw: -0.6, head: -0.45, aLx: 0.75, aLz: -0.8, eL: -0.35, aRx: -0.75, aRz: 0.15, eR: -0.1, lL: -1.2, kL: 1.4, lR: 0.65, kR: 0.8, cape: 0.9, grip: 3 })), labour: [0.25, ART.verdict.lead - 0.15] },
  /** Drawn from the hip, up and across; back down through it; then perfect stillness, and the blade goes home. */
  sever: move(0.35, ART.sever.lead + 0.6,
    key(-0.4, "out", { y: -0.36, z: -0.1, pitch: 0.5, yaw: 1.25, head: -0.15, aLx: -0.75, aLz: 0.5, eL: -0.9, aRx: -0.6, aRz: -0.9, eR: -1.1, lL: -0.9, kL: 1.3, lR: 0.4, kR: 1.1, s: 0.9, grip: 2.7 }),
    key(0, "snap", { y: -0.16, z: 0.34, pitch: 0.12, yaw: -0.9, roll: -0.1, head: -0.1, aLx: 0.6, aLz: -0.9, eL: -0.3, aRx: -2.35, aRz: 1.1, eR: 0, lL: -1.2, kL: 1.05, lR: 0.95, kR: 0.1, cape: 1.9, s: 1.1, grip: 3.1 }),
    key(SEVER.second - 0.1, "out", { y: 0.05, z: 0.2, pitch: -0.2, yaw: -1.2, head: 0.1, aLx: -0.2, aLz: -0.9, eL: -0.6, aRx: -3, aRz: 1, eR: -0.7, lL: -0.8, kL: 0.7, lR: 0.7, kR: 0.5, cape: 1.3, s: 1.08, grip: 2.4 }),
    key(SEVER.second, "snap", { y: -0.42, z: 0.4, pitch: 0.62, yaw: 0.75, roll: 0.12, head: -0.35, aLx: 0.8, aLz: -1.1, eL: -0.2, aRx: -0.7, aRz: -0.75, eR: 0, lL: -1.4, kL: 1.5, lR: 0.95, kR: 0.35, cape: 2, s: 1.04, grip: 3.1 }),
    key(ART.sever.lead - 0.2, "out", { y: -0.4, z: 0.36, pitch: 0.56, yaw: 0.8, roll: 0.1, head: -0.1, aLx: 0.6, aLz: -0.9, eL: -0.4, aRx: -0.55, aRz: -0.8, eR: -0.1, lL: -1.35, kL: 1.45, lR: 0.9, kR: 0.4, cape: 0.5, grip: 3.1 }),
    key(ART.sever.lead, "snap", { y: -0.12, z: 0.05, pitch: 0.12, yaw: 0.35, head: 0.25, aLx: -0.25, aLz: 0.3, eL: -1.2, aRx: -0.15, aRz: -0.55, eR: -1.3, lL: -0.5, kL: 0.6, lR: 0.4, kR: 0.4, cape: 1.6, grip: 2.2 })),
  /** Reaches into the air, takes an edge in each hand, and hauls it open. */
  mirror: { ...move(0.2, ART.mirror.lead + 0.62,
    key(-0.45, "out", { y: -0.14, z: -0.2, pitch: -0.05, head: 0, aLx: -0.8, aLz: -0.3, eL: -1.7, aRx: -0.8, aRz: 0.3, eR: -1.7, lL: -0.5, kL: 0.8, lR: 0.4, kR: 0.8, s: 0.94 }),
    key(0, "snap", { y: -0.14, z: 0.3, pitch: 0.34, head: -0.25, aLx: -1.55, aLz: 0.16, eL: -0.1, aRx: -1.55, aRz: -0.16, eR: -0.1, lL: -1, kL: 0.95, lR: 0.8, kR: 0.25, cape: 1.6, s: 1.06 }),
    key(0.45, "in", { y: -0.2, z: 0.12, pitch: 0.2, head: -0.2, aLx: -1.5, aLz: -0.35, eL: -0.85, aRx: -1.5, aRz: 0.35, eR: -0.85, lL: -0.95, kL: 1.05, lR: 0.75, kR: 0.5, cape: 1.1, s: 0.96 }),
    key(ART.mirror.lead - 0.1, "in", { y: -0.3, z: -0.2, pitch: -0.2, head: -0.1, aLx: -1.45, aLz: -1.05, eL: -1.15, aRx: -1.45, aRz: 1.05, eR: -1.15, lL: -1.05, kL: 1.15, lR: 0.55, kR: 0.95, cape: 0.8, s: 0.93 }),
    key(ART.mirror.lead, "snap", { y: 0.02, z: 0.25, pitch: -0.28, head: -0.3, aLx: -1.15, aLz: -1.75, eL: 0, aRx: -1.15, aRz: 1.75, eR: 0, lL: -0.9, kL: 0.6, lR: 0.8, kR: 0.2, cape: 2, s: 1.12, grip: 2.7 }),
    key(ART.mirror.lead + 0.4, "out", { y: -0.08, z: 0.16, pitch: -0.12, head: -0.2, aLx: -0.9, aLz: -1.4, eL: -0.15, aRx: -0.9, aRz: 1.4, eR: -0.15, lL: -0.75, kL: 0.65, lR: 0.65, kR: 0.35, cape: 1, s: 1.02 })), labour: [0.1, ART.mirror.lead - 0.02] },
  /** Cupped hands, then a lift that takes the whole body; it's pulled down out of the sky with both arms. */
  sunfall: move(0.7, 1.75,
    key(-0.9, "out", { y: -0.3, pitch: 0.36, head: 0.1, aLx: -1, aLz: 0.25, eL: -0.95, aRx: -1, aRz: -0.25, eR: -0.95, lL: -0.6, kL: 1.15, lR: 0, kR: 1, s: 0.93 }),
    key(-0.62, "inOut", { y: -0.42, z: 0.02, pitch: 0.2, head: -0.35, aLx: -2.1, aLz: -0.3, eL: -1.35, aRx: -2.1, aRz: 0.3, eR: -1.35, lL: -0.9, kL: 1.5, lR: 0, kR: 1.3, cape: 0.8, s: 0.88, grip: 2.5 }),
    key(-0.12, "inOut", { y: 0.04, z: -0.06, pitch: -0.3, head: -0.5, aLx: -2.95, aLz: -0.45, eL: -0.15, aRx: -2.95, aRz: 0.45, eR: -0.15, lL: -0.4, kL: 0.35, lR: 0.4, kR: 0.4, cape: 1.6, s: 1.12, grip: 2.7 }),
    key(0, "out", { y: 0.2, z: -0.22, pitch: -0.55, head: -0.5, aLx: -3.25, aLz: -0.55, eL: -0.3, aRx: -3.25, aRz: 0.55, eR: -0.3, lL: -0.3, kL: 0.5, lR: 0.6, kR: 0.8, cape: 1, s: 1.15, grip: 2.6 }),
    key(0.45, "inOut", { y: 0.06, z: -0.16, pitch: -0.45, head: -0.45, aLx: -3.1, aLz: -0.6, eL: -0.35, aRx: -3.1, aRz: 0.6, eR: -0.35, lL: -0.4, kL: 0.5, lR: 0.5, kR: 0.7, cape: 1.2, s: 1.1, grip: 2.6 }),
    key(0.62, "snap", { ...SLAM_HIT, y: -0.36, z: 0.3, pitch: 0.75 }),
    // Braced against the light.
    key(ART.sunfall.lead, "out", { ...SLAM_HIT, y: -0.36, z: 0.2, pitch: 0.55, head: -0.5 }),
    key(ART.sunfall.lead + 0.16, "out", { y: -0.3, z: -0.25, pitch: 0.12, yaw: 0.45, head: 0.25, aLx: -1.75, aLz: 0.55, eL: -1.5, aRx: 0.5, aRz: 0.8, eR: -0.4, lL: -0.95, kL: 0.8, lR: 0.7, kR: 1, cape: 2.1, s: 0.97 }),
    key(1.55, "inOut", { y: -0.24, z: -0.2, pitch: 0.1, yaw: 0.4, head: 0.1, aLx: -1.5, aLz: 0.4, eL: -1.4, aRx: 0.4, aRz: 0.7, eR: -0.4, lL: -0.85, kL: 0.75, lR: 0.65, kR: 0.85, cape: 1.2 })),
  /** Wakes him with a fist to the ground, and from then on he does what they do. */
  king: move(0.6, ART.king.lead + 0.75,
    key(-0.4, "out", { y: 0.3, pitch: -0.4, head: 0.1, aLx: -2.6, aLz: -0.3, eL: -0.5, aRx: -3, aRz: 0.25, eR: -0.7, lL: -0.6, kL: 1.4, lR: 0.5, kR: 1, cape: 1.3, s: 1.14 }),
    key(0, "snap", LANDED),
    key(0.42, "out", { ...LANDED, y: -0.5, pitch: 0.45, s: 0.98, cape: 0.7 }),
    key(0.78, "inOut", { y: -0.12, z: -0.1, pitch: 0, yaw: 0.6, head: -0.1, aLx: -1.4, aLz: 0.1, eL: -0.2, aRx: -0.6, aRz: 0.9, eR: -1.3, lL: -0.7, kL: 0.6, lR: 0.55, kR: 0.7, cape: 1 }),
    key(KING.first - 0.13, "out", { y: -0.14, z: -0.34, pitch: -0.28, yaw: 1.25, head: 0, aLx: -1.65, aLz: 0.3, eL: 0, aRx: -0.2, aRz: 1.35, eR: -1.7, lL: -0.9, kL: 0.4, lR: 0.5, kR: 1.15, cape: 0.6, s: 1.03, grip: 2.2 }),
    key(KING.first, "snap", { y: -0.36, z: 0.48, pitch: 0.6, yaw: -0.95, head: -0.35, aLx: 0.9, aLz: -0.7, eL: -0.9, aRx: -1.25, aRz: -0.05, eR: 0, lL: -1.4, kL: 1.3, lR: 1.05, kR: 0.1, cape: 2, s: 1.08, grip: 2.9 }),
    key(KING.first + 0.18, "out", { y: -0.38, z: 0.44, pitch: 0.62, yaw: -1, head: -0.35, aLx: 0.85, aLz: -0.7, eL: -0.9, aRx: -1.2, aRz: 0, eR: 0, lL: -1.35, kL: 1.3, lR: 1, kR: 0.2, cape: 1.1, s: 1.05, grip: 2.9 }),
    key(ART.king.lead - 0.28, "inOut", { y: 0.12, z: -0.24, pitch: -0.5, head: -0.1, aLx: -3.15, aLz: -0.12, eL: -0.6, aRx: -3.15, aRz: 0.12, eR: -0.6, lL: -0.5, kL: 0.4, lR: 0.6, kR: 0.8, cape: 0.8, s: 1.13, grip: 2.3 }),
    key(ART.king.lead - 0.1, "out", { y: 0.2, z: -0.3, pitch: -0.6, head: 0, aLx: -3.3, aLz: -0.12, eL: -0.8, aRx: -3.3, aRz: 0.12, eR: -0.8, lL: -0.45, kL: 0.5, lR: 0.65, kR: 0.95, cape: 0.6, s: 1.16, grip: 2.2 }),
    key(ART.king.lead, "snap", { ...SLAM_HIT, z: 0.25 }),
    key(ART.king.lead + 0.45, "out", { ...SLAM_HIT, y: -0.42, z: 0.2, pitch: 0.78, head: -0.6, s: 0.98, cape: 0.7 })),

  // --- Class counters ----------------------------------------------------------------
  /** One full turn with the blade at arm's length, ending low. */
  riposte: move(0, 0.55,
    key(0, "snap", { y: -0.16, pitch: 0.12, yaw: 1.1, aLx: -0.6, aLz: -0.6, aRx: -1.45, aRz: 1.3, eR: -0.2, lL: -0.6, kL: 0.8, lR: 0.5, kR: 0.7, grip: 3 }),
    key(0.17, "inOut", { y: -0.24, z: 0.25, pitch: 0.3, yaw: 1.1 - TURN - 1.6, head: -0.1, aLx: 0.4, aLz: -1.1, eL: -0.2, aRx: -1.5, aRz: 0.9, eR: 0, lL: -1.1, kL: 1.15, lR: 0.9, kR: 0.2, cape: 1.7, s: 1.03, grip: 3.05 }),
    key(0.36, "out", { y: -0.3, z: 0.28, pitch: 0.36, yaw: 0.8 - TURN - 1.6, head: -0.2, aLx: 0.45, aLz: -1, eL: -0.3, aRx: -1.35, aRz: 1, eR: 0, lL: -1.15, kL: 1.2, lR: 0.9, kR: 0.25, cape: 0.8, grip: 3 })),
  /** Everything caught on the shield goes back out through it. */
  breakwater: move(0, 0.5,
    key(0, "snap", { y: -0.24, z: -0.1, pitch: 0.05, yaw: 0.5, aLx: -0.9, aLz: 0.5, eL: -0.9, aRx: 0.5, aRz: 0.5, lL: -0.6, kL: 0.9, lR: 0.5, kR: 0.8, s: 0.93 }),
    key(0.05, "snap", { y: -0.24, z: 0.42, pitch: 0.38, yaw: -0.35, head: -0.2, aLx: -1.85, aLz: 0.35, eL: 0, aRx: 0.9, aRz: 0.6, eR: -0.4, lL: -1.2, kL: 1.1, lR: 0.95, kR: 0.1, cape: 1.7, s: 1.06, grip: 2.2 }),
    key(0.32, "out", { y: -0.24, z: 0.3, pitch: 0.28, yaw: -0.28, head: -0.15, aLx: -1.75, aLz: 0.35, eL: -0.1, aRx: 0.7, aRz: 0.55, eR: -0.4, lL: -1.1, kL: 1.05, lR: 0.9, kR: 0.2, cape: 0.9, grip: 2.2 })),

  /** What a steep dive leaves behind: one knee, one fist, and a crater. */
  crater: move(0, 0.75, key(0, "snap", LANDED), key(0.42, "out", { ...LANDED, y: -0.5, s: 0.98, cape: 0.6 })),
};

export const windupOf = (name: MoveName) =>
  name.startsWith("gather-") ? GREAT.gather : name in SWINGS ? SWINGS[name].lead : name in MOMENTS ? MOMENTS[name as MomentName].lead : WINDUP[name as SkillFxKind] ?? 0;

const EASE: Record<Exclude<Ease, "snap">, (t: number) => number> = {
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t ** 3,
  inOut: (t) => t * t * (3 - 2 * t),
};

interface Clip { fps: number; lead: number; end: number; blows: number[]; frames: number[][]; free?: true; armed?: true; stay?: true; round?: number }
const clips = new Map<string, Clip>([[CLIPS, CLIP_FPS], [SWINGS, SWING_FPS], [MOMENTS, MOMENT_FPS]].flatMap(([set, fps]) =>
  Object.entries(set as typeof SWINGS).map(([name, c]): [string, Clip] => [name, { ...c, fps: fps as number, end: (c.frames.length - 1) / (fps as number) - c.lead }])));
/** Seconds one blow takes to flow out of the one before it. */
const HANDOVER = 0.055;
const around = (from: number, to: number) => { const d = (to - from) % TURN; return from + (d > Math.PI ? d - TURN : d < -Math.PI ? d + TURN : d); };
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Plays one power move at a time and says what shape the body is in. */
export class PowerPose {
  private move: Move | null = null;
  private clip: Clip | null = null;
  name: MoveName | null = null;
  /** Seconds since contact (negative while winding up). */
  t = 0;
  private windup = 0;
  private held = 0;
  /** The blow has landed: until then the pose waits at contact, in case the message is late. */
  private landed = true;
  private readonly now: Pose = { ...REST };
  /** The pose a held power leaves off in, which the throw carries on from. */
  private before: Pose | null = null;
  /** How much of the body the last blow still had when this one took over. */
  private taken = 0;
  /** An ordinary blow rather than a power: the legs can go on running under it. */
  combo = false;
  /** 0–1: how much of the body this move has hold of. */
  weight = 0;
  /** 0–1 for the two or three frames round a blow: arms and weapon are drawn out along their path. */
  smear = 0;

  /** Begin. `windup` counts down to contact; `known` = contact comes when the clock says so (your own combo). */
  start(name: MoveName, windup = windupOf(name), known = false) {
    this.clip = clips.get(name) ?? null;
    this.combo = name in SWINGS;
    // One blow of a combo is thrown from wherever the last left the body, not from a standing start.
    this.taken = this.combo && this.move ? this.weight : 0;
    this.before = this.holding || this.taken ? { ...this.now } : null;
    if (this.before && this.clip) this.before.yaw = around(this.clip.frames[0][CLIP_CHANNELS.indexOf("yaw")] / 1000, this.before.yaw);
    this.move = this.clip ? { keys: [], end: this.clip.end, strain: 0 } : MOVES[name as Keyed];
    this.name = name;
    this.windup = windup;
    this.t = -windup;
    this.landed = known || windup === 0;
    this.weight = windup === 0 ? 1 : this.taken;
    this.smear = 0;
    this.leaving = 0;
  }

  /** The server says it has landed. */
  land(name: MoveName) {
    if (this.name !== name || !this.move) { this.start(name, 0); return; }
    this.landed = true;
    if (this.t < 0) this.t = 0;
  }

  stop() { this.move = null; this.clip = null; this.combo = false; this.before = null; this.name = null; this.weight = 0; this.smear = 0; }

  /** Skip the hold and give the body back (the player has moved on). */
  hurry() { if (this.move) this.t = Math.max(this.t, this.move.end - 0.2); }

  /** Let the body go again, wherever it has got to. */
  letGo(seconds = 0.14) { if (this.move && !this.leaving) this.leaving = this.leaveFor = seconds; }
  private leaving = 0;
  private leaveFor = 0.14;

  get goingOff() { return this.leaving > 0; }
  /** For a clip that goes round: when its lap begins. */
  private get lapFrom() { const c = this.clip; return c?.round === undefined ? null : c.round / c.fps - c.lead; }
  /** Seconds into the lap of a clip that goes round (−1: not there yet, or it doesn't). */
  get lap() { const from = this.lapFrom; return from === null || this.t < from ? -1 : this.t - from; }
  /** Join in part way: straight to the lap. */
  skipIn() { this.t = this.lapFrom ?? this.t; }

  /** A great power is up in the air over their head. */
  get holding() { return this.move?.holds === true; }
  get active() { return this.move !== null; }
  get windingUp() { return this.move !== null && this.t < 0; }
  /** Made in Blender, where the feet were already put on the ground. */
  get filmed() { return this.clip !== null; }
  /** The height is that of the hips themselves: tumbling or lying down, it isn't the feet that are on the ground. */
  get free() { return this.clip?.free === true; }
  /** 0–1: slower to take hold of the weapon than of the body, and quicker to give it back. */
  get hold() { const m = this.move; return m ? Math.min(1, (this.t + this.windup) / 0.22, this.clip?.stay ? 1 : (m.end - this.t) / 0.5) : 0; }
  /** Says how the weapon is held (everything but some of the moments does). */
  get armed() { return this.clip === null || !(this.name! in MOMENTS) || this.clip.armed === true; }
  /** 0–1 through the wind-up. */
  get charge() { return this.windup > 0 ? Math.min(1, 1 + this.t / this.windup) : 1; }

  sample(dt: number): Pose | null {
    const m = this.move;
    if (!m) return null;
    this.t += dt;
    if (m.holds) {
      if (this.t > 0) this.held += dt; else this.held = 0;
      if (this.held > GREAT.hold) { this.stop(); return null; }
      this.t = Math.min(this.t, 0);
    } else if (!this.landed && this.t > 0) {
      // Late news: hold at contact, but not for ever.
      if (this.t > 0.4) { this.stop(); return null; }
    }
    const stays = this.clip?.stay === true;
    if (this.clip?.round !== undefined) { const lap = m.end - this.lapFrom!; while (this.t >= m.end) this.t -= lap; }
    else if (stays) this.t = Math.min(this.t, m.end);
    else if (this.t >= m.end) { this.stop(); return null; }
    if (this.leaving && (this.leaving -= dt) <= 0) { this.stop(); return null; }
    const t = this.landed ? this.t : Math.min(this.t, -0.001);
    if (this.clip) { this.play(this.clip, t, this.now); this.handOver(); } else this.between(m, t);
    // Muscles shake as the coil tightens.
    if ((this.t < 0 || m.holds) && m.strain) {
      const shake = m.strain * this.charge ** 2 * 0.045, beat = this.t + this.held;
      this.now.yaw += Math.sin(beat * 95) * shake;
      this.now.roll += Math.sin(beat * 121 + 1) * shake * 0.7;
      this.now.y += Math.sin(beat * 143) * shake * 0.5;
    }
    if (m.labour && this.t > m.labour[0] && this.t < m.labour[1]) {
      const pull = 0.03 * ((this.t - m.labour[0]) / (m.labour[1] - m.labour[0])) ** 1.5;
      this.now.yaw += Math.sin(this.t * 97) * pull; this.now.roll += Math.sin(this.t * 123) * pull; this.now.aLx += Math.sin(this.t * 139) * pull * 1.6; this.now.aRx += Math.cos(this.t * 131) * pull * 1.6;
    }
    // Take the body over fast, and give it back gently.
    const into = this.before && !this.combo ? 1 : this.windup > 0 ? Math.min(1, (this.t + this.windup) / Math.min(0.07, this.windup * 0.4)) : 1;
    this.weight = Math.min(Math.max(this.taken, into), stays ? 1 : Math.min(1, (m.end - this.t) / 0.2));
    if (this.leaving) this.weight *= this.leaving / this.leaveFor;
    return this.now;
  }

  /** Out of the last blow and into this one. */
  private handOver() {
    if (!this.before || !this.combo) return;
    const e = clamp((this.t + this.windup) / HANDOVER), k = 1 - e * e * (3 - 2 * e);
    if (k <= 0) { this.before = null; return; }
    for (const c of CHANNELS) this.now[c] += (this.before[c] - this.now[c]) * k;
  }

  /** The pose `t` seconds from contact, for working out where a blade was between two frames. */
  at(t: number, into: Pose) { if (this.clip) { const smear = this.smear; this.play(this.clip, t, into); this.smear = smear; } }

  /** Where a move made in Blender is, `t` seconds after contact. */
  private play(c: Clip, t: number, into: Pose) {
    const f = Math.max(0, Math.min(c.frames.length - 1.001, (t + c.lead) * c.fps)), i = Math.floor(f), a = c.frames[i], b = c.frames[i + 1];
    for (let n = 0; n < CLIP_CHANNELS.length; n++) into[CLIP_CHANNELS[n]] = (a[n] + (b[n] - a[n]) * (f - i)) / 1000;
    this.smear = 0;
    const slow = c.fps / 30;
    for (const blow of c.blows) this.smear = Math.max(this.smear, f <= blow ? clamp((f - blow + 1.6 * slow) / (1.2 * slow)) : clamp(1 - (f - blow) / (1.8 * slow)));
  }

  /**
   * Between two poses. On the way into one the hips go first, and everything
   * further out sets off a little later and still arrives in time; in a strike
   * each joint lets go after the one before it, like a whip; and after a strike
   * whatever was moving swings on past its mark and comes back.
   */
  private between(m: Move, t: number) {
    const time = (k: Key) => (k.at < 0 ? k.at * this.windup : k.at);
    let i = 0;
    while (i < m.keys.length && time(m.keys[i]) <= t) i++;
    const b = m.keys[Math.min(i, m.keys.length - 1)], a = i > 0 ? m.keys[i - 1] : null;
    const from = a ? time(a) : -this.windup, span = time(b) - from, since = t - from, moving = a !== null && a !== b && span > 1e-4;
    for (const c of CHANNELS) {
      if (!a) { this.now[c] = b.pose[c]; continue; }
      const f = FOLLOW[c], late = b.ease === "snap" ? 0 : Math.min(f.late, span * 0.3), u = moving ? clamp((since - late) / (span - late)) : 1;
      this.now[c] = a.pose[c] + (b.pose[c] - a.pose[c]) * (b.ease === "snap" ? u ** f.whip : EASE[b.ease](u));
    }
    if (!a && this.before && span > 1e-4) {
      const e = EASE.out(clamp(since / span));
      for (const c of CHANNELS) this.now[c] = this.before[c] + (this.now[c] - this.before[c]) * e;
    }
    this.smear = moving && b.ease === "snap" ? clamp((since - span + 0.055) / 0.04) : 0;
    if (a?.ease !== "snap") return;
    // What the last strike threw forward is still swinging.
    this.smear = Math.max(this.smear, clamp(1 - since / 0.045));
    const was = m.keys[i - 2]?.pose ?? REST, swing = Math.sin(since * 21) * Math.exp(-since * 8.5);
    for (const c of CHANNELS) this.now[c] += Math.max(-1.6, Math.min(1.6, a.pose[c] - was[c])) * FOLLOW[c].spring * swing;
  }
}
