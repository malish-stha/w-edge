import type { Scene } from "@babylonjs/core/scene.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import type { CharacterLook } from "./character.ts";
import { Sculpt, Surface, paintMaterial, rgb, shade } from "./sculpt.ts";

/** Metals and leathers shared by every hero. */
export const STEEL = "#c3ccd6", STEEL_DARK = "#7f8a98", GOLD = "#e0ac3f", LEATHER = "#6b4630", LEATHER_DARK = "#432c20", INK = "#23262f";

/** Length from shoulder to elbow and from hip to knee: the lower limbs hang from joints there. */
export const ELBOW = 0.32;
export const KNEE = 0.38;

export interface HeroParts {
  meshes: Mesh[];
  nodes: TransformNode[];
  foreL: TransformNode; foreR: TransformNode;
  shinL: TransformNode; shinR: TransformNode;
}

type Joints = { body: TransformNode; head: TransformNode; armL: TransformNode; armR: TransformNode; legL: TransformNode; legR: TransformNode };

/**
 * Sculpts a hero onto the rig's joints: a body in class armour, a head with a
 * face and a hairstyle, and two-part arms and legs. One mesh per joint.
 */
export function buildHero(scene: Scene, look: CharacterLook, j: Joints): HeroParts {
  const meshes: Mesh[] = [];
  const nodes: TransformNode[] = [];
  const add = (s: Sculpt, name: string, parent: TransformNode) => { meshes.push(s.build(name, scene, parent)); };
  const joint = (name: string, parent: TransformNode, y: number) => {
    const n = new TransformNode(name, scene);
    n.parent = parent;
    n.position.y = y;
    nodes.push(n);
    return n;
  };
  const cloth = look.outfit, clothDark = shade(cloth, 0.62), clothLight = shade(cloth, 1.18);
  const skin = look.skin;
  const cls = look.classId;
  const heavy = cls === "vanguard", plated = heavy || cls === "lancer";

  // --- Torso -------------------------------------------------------------------------
  const torso = new Sculpt([cloth, clothDark, clothLight]);
  torso.loft([
    { y: -0.3, rx: 0.17, rz: 0.13 }, { y: -0.2, rx: 0.195, rz: 0.145 }, { y: -0.08, rx: 0.175, rz: 0.13 },
    { y: 0.08, rx: 0.2, rz: 0.145 }, { y: 0.24, rx: 0.255, rz: 0.175, z: 0.01 }, { y: 0.36, rx: 0.265, rz: 0.165 },
    { y: 0.44, rx: 0.19, rz: 0.125 }, { y: 0.48, rx: 0.1, rz: 0.09 },
  ], cloth, { sides: 14 });
  torso.loft([{ y: 0.42, rx: 0.085, rz: 0.08 }, { y: 0.56, rx: 0.075, rz: 0.075 }], skin, { sides: 10, tone: [0.7, 0.9] });
  // A coat skirt that flares over the thighs, split at the front, with a trimmed hem.
  const skirtLength = cls === "archer" ? -0.4 : cls === "saber" ? -0.52 : -0.42;
  const skirt: [number, number] = [0.42, Math.PI * 2 - 0.42];
  torso.loft([
    { y: -0.12, rx: 0.19, rz: 0.142 }, { y: -0.26, rx: 0.235, rz: 0.185 }, { y: skirtLength, rx: 0.285, rz: 0.24, z: -0.01 },
  ], cloth, { sides: 14, arc: skirt, capTop: false, capBottom: false, tone: [0.72, 0.95] });
  torso.loft([
    { y: skirtLength + 0.02, rx: 0.288, rz: 0.243, z: -0.01 }, { y: skirtLength - 0.035, rx: 0.296, rz: 0.252, z: -0.01 },
  ], plated ? STEEL_DARK : GOLD, { sides: 14, arc: skirt, capTop: false, capBottom: false });
  // Belt, buckle and a pouch.
  torso.loft([{ y: -0.17, rx: 0.212, rz: 0.164 }, { y: -0.155, rx: 0.218, rz: 0.17 }, { y: -0.095, rx: 0.21, rz: 0.162 }, { y: -0.08, rx: 0.2, rz: 0.152 }], LEATHER_DARK, { sides: 14 });
  torso.block(0, -0.125, 0.165, 0.11, 0.085, 0.035, GOLD);
  torso.block(-0.19, -0.19, 0.06, 0.09, 0.11, 0.12, LEATHER);

  if (cls === "saber") {
    // Duellist: crossed lapels, a sash and one ornate pauldron.
    torso.loft([
      { y: 0.02, rx: 0.2, rz: 0.158 }, { y: 0.24, rx: 0.262, rz: 0.19, z: 0.008 }, { y: 0.4, rx: 0.235, rz: 0.158 },
    ], clothDark, { sides: 6, arc: [-0.55, 0.55], capTop: false, capBottom: false });
    torso.at(0, 0.14, 0, 0, 0, 0.72, () => {
      torso.loft([{ y: -0.045, rx: 0.262, rz: 0.19 }, { y: 0.045, rx: 0.262, rz: 0.19 }], GOLD, { sides: 14, capTop: false, capBottom: false });
    });
    pauldron(torso, -1, 0.13, STEEL, GOLD, 2);
  } else if (cls === "archer") {
    // Ranger: leather jerkin, chest strap and a lowered hood.
    torso.loft([
      { y: -0.06, rx: 0.186, rz: 0.142 }, { y: 0.1, rx: 0.212, rz: 0.158 }, { y: 0.25, rx: 0.263, rz: 0.186, z: 0.01 }, { y: 0.33, rx: 0.262, rz: 0.178 },
    ], LEATHER, { sides: 14, capTop: false, capBottom: false });
    torso.at(0, 0.14, 0, 0, 0, -0.75, () => {
      torso.loft([{ y: -0.028, rx: 0.268, rz: 0.195 }, { y: 0.028, rx: 0.268, rz: 0.195 }], LEATHER_DARK, { sides: 14, capTop: false, capBottom: false });
    });
    torso.block(0.02, 0.15, 0.2, 0.06, 0.06, 0.025, GOLD);
    torso.at(0, 0.45, -0.06, -0.35, 0, 0, () => {
      torso.loft([{ y: -0.06, rx: 0.2, rz: 0.15 }, { y: 0.02, rx: 0.225, rz: 0.19 }, { y: 0.09, rx: 0.17, rz: 0.15 }, { y: 0.07, rx: 0.12, rz: 0.1 }], clothDark, { sides: 12, capTop: false, capBottom: false });
    });
    pauldron(torso, 1, 0.105, LEATHER, LEATHER_DARK, 1);
  } else if (heavy) {
    // Guardian: breastplate with a crest, gorget and big layered shoulders.
    torso.loft([
      { y: -0.05, rx: 0.195, rz: 0.15 }, { y: 0.1, rx: 0.232, rz: 0.178 }, { y: 0.25, rx: 0.292, rz: 0.222, z: 0.015 },
      { y: 0.36, rx: 0.288, rz: 0.2 }, { y: 0.43, rx: 0.21, rz: 0.15 },
    ], STEEL, { sides: 14, tone: [0.7, 1.06] });
    torso.loft([{ y: 0.42, rx: 0.15, rz: 0.13 }, { y: 0.5, rx: 0.145, rz: 0.13 }, { y: 0.53, rx: 0.16, rz: 0.145 }], STEEL_DARK, { sides: 12, capTop: false, capBottom: false });
    torso.loft([{ y: 0.06, rx: 0.02, rz: 0.012, z: 0.2 }, { y: 0.2, rx: 0.075, rz: 0.014, z: 0.232 }, { y: 0.32, rx: 0.02, rz: 0.012, z: 0.218 }], GOLD, { sides: 4 });
    pauldron(torso, -1, 0.17, STEEL, GOLD, 3);
    pauldron(torso, 1, 0.17, STEEL, GOLD, 3);
  } else {
    // Lancer: a half-cuirass of scales and swept, wing-like shoulders.
    for (let i = 0; i < 3; i++) {
      torso.loft([
        { y: 0.02 + i * 0.1, rx: 0.2 + i * 0.03, rz: 0.158 + i * 0.016 }, { y: 0.15 + i * 0.1, rx: 0.222 + i * 0.03, rz: 0.176 + i * 0.012 },
      ], i % 2 ? STEEL_DARK : STEEL, { sides: 14, capTop: false, capBottom: false });
    }
    torso.loft([{ y: 0.33, rx: 0.285, rz: 0.2 }, { y: 0.43, rx: 0.2, rz: 0.14 }], clothLight, { sides: 14, capTop: false, capBottom: false });
    for (const s of [-1, 1]) {
      pauldron(torso, s, 0.125, STEEL, GOLD, 2);
      torso.spike(s * 0.34, 0.46, -0.03, -0.35, 0, -s * 0.95, 0.24, 0.05, GOLD, -0.06, 0.45);
    }
  }
  if (cls === "archer") {
    // Quiver on the back with a spread of fletched arrows.
    torso.at(0.1, 0.12, -0.24, 0.12, 0, -0.42, () => {
      torso.loft([{ y: -0.28, rx: 0.06, rz: 0.06 }, { y: 0.22, rx: 0.085, rz: 0.085 }, { y: 0.25, rx: 0.095, rz: 0.095 }], LEATHER, { sides: 10 });
      torso.loft([{ y: 0.12, rx: 0.088, rz: 0.088 }, { y: 0.16, rx: 0.09, rz: 0.09 }], GOLD, { sides: 10, capTop: false, capBottom: false });
      for (const [x, z, h] of [[-0.035, 0.02, 0.17], [0.035, 0.015, 0.2], [0, -0.035, 0.15], [0.01, 0.045, 0.13]]) {
        torso.block(x, 0.26 + h / 2, z, 0.014, h, 0.014, "#e3c598");
        torso.block(x, 0.25 + h, z, 0.05, 0.1, 0.012, "#f2f4f8");
        torso.block(x, 0.25 + h, z, 0.012, 0.1, 0.05, clothLight);
      }
    });
  }
  // --- Origin touches on the body ----------------------------------------------------
  if (look.origin === "stonekin") {
    for (const s of [-1, 1]) {
      torso.spike(s * 0.27, 0.42, -0.08, -0.3, 0, -s * 0.6, 0.26, 0.055, "#9ee6e0", 0, 0.8);
      torso.spike(s * 0.2, 0.42, -0.13, -0.6, 0, -s * 0.3, 0.2, 0.042, "#c5f5ef", 0, 0.8);
    }
  } else if (look.origin === "harbourfolk") {
    torso.loft([{ y: 0.4, rx: 0.17, rz: 0.15 }, { y: 0.45, rx: 0.195, rz: 0.178, z: 0.01 }, { y: 0.51, rx: 0.175, rz: 0.16, z: 0.01 }, { y: 0.54, rx: 0.12, rz: 0.11 }], "#d9c27a", { sides: 12, capTop: false, capBottom: false });
  }
  add(torso, "torso", j.body);

  add(buildHead(look), "head", j.head);

  // --- Arms --------------------------------------------------------------------------
  const arm = (side: -1 | 1, pivot: TransformNode) => {
    const upper = new Sculpt([cloth, clothDark, clothLight]);
    const sleeve = heavy ? STEEL_DARK : cloth;
    upper.loft([
      { y: 0.07, rx: 0.05, rz: 0.05 }, { y: 0.04, rx: 0.088, rz: 0.09 }, { y: -0.05, rx: 0.094, rz: 0.094 },
      { y: -0.2, rx: 0.078, rz: 0.078 }, { y: -ELBOW, rx: 0.066, rz: 0.066 },
    ], sleeve, { sides: 10 });
    upper.ball(0, -ELBOW, 0, 0.068, 0.068, 0.068, heavy ? STEEL : clothDark, 8);
    add(upper, `upperArm${side}`, pivot);
    const fore = joint(`fore${side < 0 ? "L" : "R"}`, pivot, -ELBOW);
    const lower = new Sculpt([cloth, clothDark, clothLight]);
    const glove = plated ? STEEL : LEATHER;
    lower.loft([{ y: 0.02, rx: 0.062, rz: 0.062 }, { y: -0.12, rx: 0.06, rz: 0.06 }], sleeve, { sides: 10 });
    lower.loft([
      { y: -0.06, rx: 0.09, rz: 0.09 }, { y: -0.09, rx: 0.084, rz: 0.084 }, { y: -0.22, rx: 0.06, rz: 0.062 }, { y: -0.25, rx: 0.056, rz: 0.06 },
    ], glove, { sides: 10, tone: [0.8, 1.06] });
    lower.loft([{ y: -0.045, rx: 0.09, rz: 0.09 }, { y: -0.075, rx: 0.095, rz: 0.095 }], plated ? GOLD : LEATHER_DARK, { sides: 10, capTop: false, capBottom: false });
    // A closed mitten of a fist with a thumb.
    lower.ball(0, -0.305, 0.008, 0.058, 0.072, 0.07, plated ? STEEL_DARK : heavy ? STEEL_DARK : cls === "saber" ? skin : LEATHER_DARK, 8);
    lower.ball(-side * 0.045, -0.285, 0.045, 0.024, 0.04, 0.026, plated ? STEEL_DARK : cls === "saber" ? skin : LEATHER_DARK, 6);
    add(lower, `foreArm${side}`, fore);
    return fore;
  };
  const foreL = arm(-1, j.armL), foreR = arm(1, j.armR);

  // --- Legs --------------------------------------------------------------------------
  const leg = (side: -1 | 1, pivot: TransformNode) => {
    const trousers = "#3a3f4d";
    const upper = new Sculpt([cloth, clothDark, clothLight]);
    upper.loft([
      { y: 0.08, rx: 0.09, rz: 0.1 }, { y: 0, rx: 0.112, rz: 0.12 }, { y: -0.18, rx: 0.1, rz: 0.106 }, { y: -KNEE, rx: 0.076, rz: 0.08 },
    ], trousers, { sides: 10 });
    if (plated) upper.loft([{ y: -0.06, rx: 0.122, rz: 0.132 }, { y: -0.24, rx: 0.108, rz: 0.12 }], STEEL_DARK, { sides: 6, arc: [-1.2, 1.2], capTop: false, capBottom: false });
    upper.ball(0, -KNEE, 0.008, 0.078, 0.078, 0.082, plated ? STEEL : LEATHER, 8);
    add(upper, `thigh${side}`, pivot);
    const shin = joint(`shin${side < 0 ? "L" : "R"}`, pivot, -KNEE);
    const boot = plated ? STEEL : LEATHER;
    const lower = new Sculpt([cloth, clothDark, clothLight]);
    lower.loft([{ y: 0.02, rx: 0.072, rz: 0.076 }, { y: -0.12, rx: 0.076, rz: 0.084, z: -0.008 }], trousers, { sides: 10 });
    lower.loft([
      { y: -0.07, rx: 0.1, rz: 0.106 }, { y: -0.1, rx: 0.094, rz: 0.1, z: -0.006 }, { y: -0.24, rx: 0.07, rz: 0.076 }, { y: -0.34, rx: 0.072, rz: 0.09, z: 0.01 },
    ], boot, { sides: 10, tone: [0.78, 1.06] });
    lower.loft([{ y: -0.05, rx: 0.1, rz: 0.106 }, { y: -0.085, rx: 0.106, rz: 0.112 }], plated ? GOLD : LEATHER_DARK, { sides: 10, capTop: false, capBottom: false });
    // Foot: a rounded toe reaching forward, on a dark sole.
    lower.loft([{ y: -0.4, rx: 0.076, rz: 0.142, z: 0.05 }, { y: -0.345, rx: 0.074, rz: 0.13, z: 0.045 }, { y: -0.29, rx: 0.058, rz: 0.07, z: 0.01 }], boot, { sides: 10, power: 2.6, tone: [0.7, 0.95] });
    lower.loft([{ y: -0.415, rx: 0.08, rz: 0.148, z: 0.05 }, { y: -0.39, rx: 0.082, rz: 0.15, z: 0.05 }], INK, { sides: 10, power: 2.6 });
    add(lower, `shinMesh${side}`, shin);
    return shin;
  };
  const shinL = leg(-1, j.legL), shinR = leg(1, j.legR);

  return { meshes, nodes, foreL, foreR, shinL, shinR };
}

/** Layered shoulder armour; `side` is -1 (left) or 1 (right). */
function pauldron(s: Sculpt, side: number, size: number, plate: string, trim: string, layers: number) {
  s.at(side * 0.33, 0.42, 0, 0, 0, -side * 0.42, () => {
    for (let i = 0; i < layers; i++) {
      const r = size * (1 - i * 0.07), y = -i * size * 0.42;
      s.loft([
        { y: y + size * 0.62, rx: r * 0.25, rz: r * 0.3 }, { y: y + size * 0.48, rx: r * 0.72, rz: r * 0.82 },
        { y: y + size * 0.15, rx: r, rz: r * 1.12 }, { y: y - size * 0.18, rx: r * 1.06, rz: r * 1.18 },
      ], plate, { sides: 12, capBottom: false, tone: [0.76, 1.08] });
      s.loft([{ y: y - size * 0.14, rx: r * 1.08, rz: r * 1.2 }, { y: y - size * 0.25, rx: r * 1.09, rz: r * 1.21 }], trim, { sides: 12, capTop: false, capBottom: false });
    }
  });
}

/** Head, face, hair and head-dress. The face looks along +z. */
function buildHead(look: CharacterLook): Sculpt {
  const { skin, hair, classId: cls, origin } = look;
  const s = new Sculpt();
  s.loft([
    { y: 0.03, rx: 0.075, rz: 0.075, z: 0.045 }, { y: 0.06, rx: 0.125, rz: 0.125, z: 0.035 }, { y: 0.13, rx: 0.172, rz: 0.168, z: 0.012 },
    { y: 0.24, rx: 0.192, rz: 0.19 }, { y: 0.34, rx: 0.186, rz: 0.19 }, { y: 0.43, rx: 0.14, rz: 0.15, z: -0.01 }, { y: 0.47, rx: 0.05, rz: 0.06, z: -0.01 },
  ], skin, { sides: 16, tone: [0.88, 1.04] });
  // Ears, nose and a hint of a mouth.
  for (const side of [-1, 1]) {
    s.ball(side * 0.192, 0.22, -0.005, 0.022, 0.045, 0.034, shade(skin, 0.92), 6);
    // Eyes: white, iris and highlight, with a brow that gives a determined look.
    s.ball(side * 0.078, 0.232, 0.168, 0.036, 0.044, 0.018, "#fbfaf5", 8, [0.95, 1]);
    s.ball(side * 0.074, 0.229, 0.18, 0.023, 0.033, 0.013, "#2c3a52", 8, [0.8, 1]);
    s.ball(side * 0.074 + 0.009, 0.243, 0.191, 0.008, 0.01, 0.004, "#ffffff", 6, [1, 1]);
    s.at(side * 0.08, 0.296, 0.176, -0.12, side * 0.3, side * 0.16, () => { s.block(0, 0, 0, 0.082, 0.02, 0.02, shade(hair, 0.8)); });
  }
  s.ball(0, 0.178, 0.19, 0.018, 0.024, 0.02, shade(skin, 0.96), 6);
  s.block(0, 0.112, 0.169, 0.058, 0.01, 0.012, shade(skin, 0.6));

  // Hair: a cap over the crown and back of the head, then a style per class.
  const hairDark = shade(hair, 0.8), hairLight = shade(hair, 1.15);
  s.loft([
    { y: 0.33, rx: 0.206, rz: 0.208, z: -0.004 }, { y: 0.4, rx: 0.19, rz: 0.196, z: -0.006 }, { y: 0.465, rx: 0.13, rz: 0.14, z: -0.012 }, { y: 0.5, rx: 0.04, rz: 0.05, z: -0.015 },
  ], hair, { sides: 14, capBottom: false });
  s.loft([
    { y: 0.08, rx: 0.165, rz: 0.17, z: -0.02 }, { y: 0.2, rx: 0.204, rz: 0.208, z: -0.012 }, { y: 0.36, rx: 0.206, rz: 0.21, z: -0.004 },
  ], hair, { sides: 12, arc: [1.25, Math.PI * 2 - 1.25], capTop: false, capBottom: false, tone: [0.7, 1] });
  /** Locks along the hairline: [angle around the head, length, sideways lean]. */
  const fringe = (locks: Array<[number, number, number]>, y = 0.415) => {
    for (const [a, len, lean] of locks) {
      s.spike(Math.sin(a) * 0.165, y, Math.cos(a) * 0.17, Math.PI - 0.42, a, lean, len, 0.052, a > 0 ? hairLight : hair, -0.03, 0.5);
    }
  };
  if (cls === "saber") {
    // Windswept spikes.
    fringe([[-0.95, 0.2, 0.3], [-0.5, 0.17, 0.35], [-0.08, 0.14, 0.45], [0.42, 0.2, 0.4], [0.95, 0.22, 0]]);
    for (const [x, z, rx, rz, len] of [[-0.08, 0.05, -0.35, 0.55, 0.2], [0.07, 0.04, -0.5, -0.35, 0.24], [0, -0.05, -0.95, 0.1, 0.27], [-0.12, -0.07, -1.05, 0.65, 0.22], [0.12, -0.08, -1.1, -0.6, 0.24], [0, -0.13, -1.5, 0, 0.25]]) {
      s.spike(x, 0.43, z, rx, 0, rz, len, 0.07, z > 0 ? hairLight : hair, -0.05, 0.7);
    }
  } else if (cls === "archer") {
    // Side-swept fringe and a long tied-back tail.
    fringe([[-1.05, 0.26, 0.1], [-0.6, 0.2, 0.55], [-0.2, 0.17, 0.75], [0.3, 0.15, 0.8], [1.0, 0.26, -0.1]]);
    s.ball(0, 0.4, -0.215, 0.05, 0.05, 0.045, GOLD, 8);
    s.spike(0, 0.42, -0.23, Math.PI + 0.5, 0, 0, 0.5, 0.085, hair, -0.14, 0.75);
    s.spike(0.03, 0.4, -0.225, Math.PI + 0.42, 0.2, 0.08, 0.4, 0.06, hairDark, -0.1, 0.75);
  } else if (cls === "vanguard") {
    // Short, brushed-up crop with a steel circlet.
    for (let i = -2; i <= 2; i++) s.spike(i * 0.062, 0.42, 0.1 - Math.abs(i) * 0.02, 0.12, 0, -i * 0.16, 0.13, 0.05, i % 2 ? hairLight : hair, -0.05, 0.9);
    s.loft([{ y: 0.33, rx: 0.212, rz: 0.214 }, { y: 0.375, rx: 0.212, rz: 0.214 }], STEEL, { sides: 16, capTop: false, capBottom: false });
    s.block(0, 0.36, 0.216, 0.06, 0.075, 0.02, GOLD);
  } else {
    // Long hair past the shoulders and a winged headband.
    fringe([[-1.0, 0.3, 0.05], [-0.45, 0.17, 0.3], [0.45, 0.17, -0.3], [1.0, 0.3, -0.05]]);
    for (const [x, len, r] of [[-0.11, 0.42, 0.075], [0, 0.5, 0.09], [0.11, 0.42, 0.075]]) s.spike(x, 0.3, -0.17, Math.PI + 0.16, 0, x * 0.5, len, r, x ? hairDark : hair, -0.04, 0.6);
    s.loft([{ y: 0.335, rx: 0.212, rz: 0.214 }, { y: 0.365, rx: 0.212, rz: 0.214 }], GOLD, { sides: 16, capTop: false, capBottom: false });
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) s.spike(side * 0.212, 0.35, -0.02 - i * 0.03, -0.9 + i * 0.28, 0, -side * 0.18, 0.2 - i * 0.035, 0.03, "#f4f6fa", -0.02, 0.4);
  }

  if (origin === "skyborn") {
    // Feather crest.
    for (const [x, len, tip] of [[-0.055, 0.3, "#cfe9ff"], [0, 0.38, "#ffffff"], [0.055, 0.3, "#cfe9ff"]] as const) {
      s.spike(x, 0.45, -0.08, -0.85, 0, -x * 5, len, 0.042, tip, -0.1, 0.35);
    }
  } else if (origin === "stonekin") {
    s.spike(-0.08, 0.41, 0.13, 0.35, 0, 0.3, 0.13, 0.03, "#9ee6e0");
    s.spike(0.08, 0.41, 0.13, 0.35, 0, -0.3, 0.13, 0.03, "#9ee6e0");
    s.ball(0, 0.335, 0.196, 0.026, 0.032, 0.014, "#bff7f0", 6);
  }
  return s;
}

const CAPE_ROWS = 8, CAPE_COLS = 7;

/**
 * A cape simulated as a hanging chain of rows: each row trails the one above
 * with a little delay, so it swings through turns, streams in flight and
 * ripples in the wind.
 */
export class Cape {
  readonly mesh: Mesh;
  private positions = new Float32Array(CAPE_ROWS * CAPE_COLS * 3);
  private normals = new Float32Array(CAPE_ROWS * CAPE_COLS * 3);
  private indices: number[] = [];
  private lift = new Float32Array(CAPE_ROWS).fill(0.1);
  private sway = new Float32Array(CAPE_ROWS);
  private t = 0;

  constructor(scene: Scene, parent: TransformNode, hex: string, private length = 1.02) {
    const colors: number[] = [], surfaces: number[] = [];
    const top = rgb(shade(hex, 0.78)), low = rgb(shade(hex, 0.6)), trim = rgb(GOLD);
    for (let r = 0; r < CAPE_ROWS; r++) {
      const k = r / (CAPE_ROWS - 1);
      for (let c = 0; c < CAPE_COLS; c++) {
        const hem = r === CAPE_ROWS - 1;
        const fold = 1 - 0.12 * (c % 2);
        const col = hem ? trim : [0, 1, 2].map((i) => (top[i] + (low[i] - top[i]) * k) * fold);
        colors.push(col[0], col[1], col[2], 1);
        surfaces.push(hem ? Surface.metal : Surface.cloth, 0.2 + k * 0.5);
        if (r && c) {
          const i = r * CAPE_COLS + c;
          this.indices.push(i, i - 1, i - CAPE_COLS - 1, i, i - CAPE_COLS - 1, i - CAPE_COLS);
        }
      }
    }
    this.mesh = new Mesh("cape", scene);
    const data = new VertexData();
    data.positions = this.positions; data.normals = this.normals; data.indices = this.indices; data.colors = colors;
    data.applyToMesh(this.mesh, true);
    this.mesh.setVerticesData("surface", surfaces, false, 2);
    this.mesh.material = paintMaterial(scene);
    this.mesh.parent = parent;
    this.mesh.position.set(0, 0.43, -0.13);
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true; // bounds aren't refreshed as it moves
    this.shape(0);
  }

  /** `lift`: how far it streams back (radians); `sway`: sideways lean; `wind`: 0..1 flutter. */
  update(lift: number, sway: number, wind: number, dt: number) {
    this.t += dt * (3 + wind * 9);
    for (let r = 0; r < CAPE_ROWS; r++) {
      const above = r ? this.lift[r - 1] : lift, aboveSway = r ? this.sway[r - 1] : sway;
      const k = 1 - Math.exp(-dt * (r ? 26 - r * 1.6 : 12));
      this.lift[r] += (above - this.lift[r]) * k;
      this.sway[r] += (aboveSway - this.sway[r]) * k;
    }
    this.shape(wind);
  }

  private shape(wind: number) {
    const step = this.length / (CAPE_ROWS - 1);
    let y = 0, z = 0, x = 0;
    for (let r = 0; r < CAPE_ROWS; r++) {
      const k = r / (CAPE_ROWS - 1);
      if (r) {
        const a = this.lift[r] + Math.sin(this.t - r * 0.85) * (0.03 + wind * 0.2) * k;
        y -= Math.cos(a) * step;
        z -= Math.sin(a) * step;
        x += Math.sin(this.sway[r]) * step;
      }
      const half = 0.21 + 0.2 * Math.sqrt(k);
      for (let c = 0; c < CAPE_COLS; c++) {
        const u = (c / (CAPE_COLS - 1)) * 2 - 1;
        const i = (r * CAPE_COLS + c) * 3;
        // Folds deepen toward the hem; the edges wrap slightly round the shoulders.
        const fold = (c % 2 ? 0.035 : -0.02) * k + Math.sin(this.t * 0.8 + c * 1.3 - r * 0.6) * 0.025 * wind * k;
        this.positions[i] = x + u * half;
        this.positions[i + 1] = y;
        this.positions[i + 2] = z + u * u * 0.07 * (1 - k) + fold;
      }
    }
    VertexData.ComputeNormals(this.positions, this.indices, this.normals);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.normals);
  }

  dispose() { this.mesh.dispose(); }
}
