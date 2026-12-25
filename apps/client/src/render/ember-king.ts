import type { Scene } from "@babylonjs/core/scene.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

type Part = "hips" | "chest" | "head" | "upper" | "fore" | "fist";
interface Solid { v: number[]; f: number[]; o?: number[]; r?: number }
/** Written by scripts/blender/ember-king.py. */
interface King {
  fps: number; arm: number;
  joints: Record<"hips" | "chest" | "head", [number, number, number]>; shoulder: Record<"L" | "R", [number, number, number]>;
  /** Hips move 0–2; hips, chest and head turns 3–14; left elbow and hand 15–20, right 21–26. */
  frames: number[][];
  plates: Record<Part, Solid[]>; cores: Record<Part, Solid[]>;
}

let loading: Promise<King> | null = null;
export const loadKing = () => (loading ??= fetch(`${import.meta.env.BASE_URL}anim/ember-king.json`).then((r) => {
  if (!r.ok) throw new Error(`ember-king.json: ${r.status}`);
  return r.json() as Promise<King>;
}).catch((err) => { loading = null; throw err; }));

Effect.ShadersStore["emberVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec3 middle; attribute vec2 uv;
uniform mat4 world; uniform mat4 viewProjection; uniform float apart; uniform float time;
varying vec3 vNormalW; varying vec3 vWorld; varying vec3 vLocal; varying vec2 vKind; varying float vSeed;
void main() {
  // uv.x: 0 crust, 1 core. uv.y: whole part a seed, the fraction how far a corner is from the heat.
  float seed = floor(uv.y) / 64.0;
  vec3 at = position;
  if (uv.x < 0.5) {
    // Coming together, and coming apart: every plate drifts off along its own line, shrinking.
    float gone = clamp(apart * 1.7 - seed * 0.7, 0.0, 1.0);
    vec3 way = normalize(middle + vec3(0.001, 0.2, 0.0));
    at = mix(position, middle, gone * 0.75) + way * gone * (1.5 + 3.0 * seed) + way * 0.035 * sin(time * 2.4 + seed * 40.0);
  } else at *= 1.0 - 0.65 * clamp(apart * 1.4, 0.0, 1.0);
  vec4 wp = world * vec4(at, 1.0);
  vWorld = wp.xyz; vLocal = position; vNormalW = mat3(world) * normal; vKind = vec2(uv.x, fract(uv.y) * 2.0); vSeed = seed;
  gl_Position = viewProjection * wp;
}`;
Effect.ShadersStore["emberFragmentShader"] = /* glsl */ `
precision highp float;
varying vec3 vNormalW; varying vec3 vWorld; varying vec3 vLocal; varying vec2 vKind; varying float vSeed;
uniform vec3 cameraPos; uniform vec3 sunDir; uniform float time; uniform float apart; uniform float floorY; uniform float linearOut; uniform float rage;
float h(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
vec3 molten(float t) { return t > 0.72 ? vec3(1.0, 0.95, 0.7) : t > 0.42 ? vec3(1.0, 0.74, 0.2) : vec3(1.0, 0.42, 0.07); }
void main() {
  vec3 nrm = normalize(vNormalW), v = normalize(cameraPos - vWorld);
  float pulse = 0.5 + 0.5 * sin(time * 3.0 + vWorld.y * 0.7), low = smoothstep(3.5, 0.0, vWorld.y - floorY);
  vec3 c;
  if (vKind.x > 0.5) c = molten(n(vLocal * 2.6 + vec3(0.0, -time * 1.3, time * 0.4)) * 0.85 + 0.16 * pulse + rage * 0.3);
  else {
    float lit = max(0.0, dot(nrm, sunDir)), rim = pow(1.0 - max(0.0, dot(nrm, v)), 3.0);
    c = mix(vec3(0.085, 0.07, 0.068), vec3(0.15, 0.125, 0.12), vSeed) * (0.55 + 0.95 * lit) * (0.86 + 0.28 * n(vLocal * 5.0));
    c += vec3(1.0, 0.42, 0.12) * rim * 0.24;                                       // his own light, round the edge of him
    c += vec3(1.0, 0.36, 0.06) * low * (0.3 + 0.4 * max(0.0, -nrm.y));              // and the pit's, from below
    float hot = 1.0 - vKind.y;                                                     // plates glow where they were torn
    c = mix(c, molten(hot * 0.75 + 0.1 * pulse), smoothstep(0.3, 0.85, hot + rage * 0.2));
  }
  if (vKind.x < 0.5 && apart > 0.3 && n(vLocal * 3.0 + 7.0) < (apart - 0.3) * 1.5) discard;
  if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2)) * (vKind.x > 0.5 ? 1.5 : 1.0);
  gl_FragColor = vec4(c, 1.0);
}`;

const ORDER: Part[] = ["hips", "chest", "head", "upper", "fore", "fist"];

/** One part as one mesh: crust and core together, flat-sided, each corner knowing the middle of its plate. */
function build(scene: Scene, part: Part, king: King): Mesh {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], middles: number[] = [], indices: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (const [kind, list] of [[0, king.plates[part]], [1, king.cores[part]]] as const) for (const s of list) {
    const count = s.v.length / 3, mid = [0, 0, 0];
    for (let i = 0; i < s.v.length; i++) mid[i % 3] += s.v[i] / count;
    for (let t = 0; t < s.f.length; t += 3) {
      const [i, j, k] = [s.f[t], s.f[t + 1], s.f[t + 2]];
      Vector3.FromArrayToRef(s.v, i * 3, a); Vector3.FromArrayToRef(s.v, j * 3, b); Vector3.FromArrayToRef(s.v, k * 3, c);
      const nrm = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
      // Outward, whichever way round it was written.
      if (nrm.x * (a.x - mid[0]) + nrm.y * (a.y - mid[1]) + nrm.z * (a.z - mid[2]) < 0) nrm.scaleInPlace(-1);
      for (const q of [i, j, k]) {
        positions.push(s.v[q * 3], s.v[q * 3 + 1], s.v[q * 3 + 2]); normals.push(nrm.x, nrm.y, nrm.z); middles.push(...mid);
        uvs.push(kind, Math.floor((s.r ?? 0) * 63) + (s.o?.[q] ?? 0) * 0.5);
        indices.push(indices.length);
      }
    }
  }
  const mesh = new Mesh(`ember-${part}`, scene), data = new VertexData();
  data.positions = positions; data.normals = normals; data.uvs = uvs; data.indices = indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData("middle", middles, false, 3);
  mesh.isPickable = false;
  mesh.setEnabled(false);
  return mesh;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/**
 * The Ember King himself: made and moved in Blender, assembled here. There is
 * one of him for every Titan who has called, up to the few that fit in a fight.
 */
export class EmberKing {
  readonly root: TransformNode;
  /** Where his head and each fist are, in the world. */
  readonly head = new Vector3();
  readonly fists = { L: new Vector3(), R: new Vector3() };
  t = 0;
  private bones: TransformNode[] = [];
  private arms: Record<"L" | "R", { upper: TransformNode; fore: TransformNode; fist: TransformNode }>;
  private material: ShaderMaterial;
  private frame: number[];

  private static models = new WeakMap<Scene, Record<Part, Mesh>>();
  static ready(scene: Scene, king: King) {
    let m = this.models.get(scene);
    if (!m) { m = Object.fromEntries(ORDER.map((p) => [p, build(scene, p, king)])) as Record<Part, Mesh>; this.models.set(scene, m); }
    return m;
  }

  constructor(scene: Scene, private king: King, x: number, y: number, z: number, facing: number, scale: number, graded: boolean) {
    const models = EmberKing.ready(scene, king);
    this.material = new ShaderMaterial("ember", scene, { vertex: "ember", fragment: "ember" }, {
      attributes: ["position", "normal", "uv", "middle"], uniforms: ["world", "viewProjection", "cameraPos", "sunDir", "time", "apart", "floorY", "linearOut", "rage"],
    });
    this.material.backFaceCulling = false;
    const node = (name: string, parent: TransformNode | null) => { const n = new TransformNode(name, scene); n.parent = parent; n.rotationQuaternion = new Quaternion(); return n; };
    const dress = (part: Part, parent: TransformNode) => { const m = models[part].clone(`ember-${part}`, parent, true)!; m.material = this.material; m.setEnabled(true); m.alwaysSelectAsActiveMesh = true; };
    this.root = node("ember-king", null);
    this.root.position.set(x, y, z);
    this.root.rotationQuaternion = null;
    this.root.rotation.y = facing;
    this.root.scaling.setAll(scale);
    let parent = this.root, from = [0, 0, 0];
    for (const j of ["hips", "chest", "head"] as const) {
      const n = node(j, parent), at = king.joints[j];
      n.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      dress(j, n);
      this.bones.push(n); parent = n; from = at;
    }
    const arm = () => { const a = { upper: node("upper", this.root), fore: node("fore", this.root), fist: node("fist", this.root) }; dress("upper", a.upper); dress("fore", a.fore); dress("fist", a.fist); return a; };
    this.arms = { L: arm(), R: arm() };
    this.frame = new Array(king.frames[0].length).fill(0);
    this.material.setFloat("floorY", y);
    this.material.setFloat("linearOut", graded ? 1 : 0);
    this.pose(0, 1, 0);
  }

  get length() { return (this.king.frames.length - 1) / this.king.fps; }

  /** Take the pose at `t` seconds, `apart` of the way to pieces. */
  pose(t: number, apart: number, rage: number) {
    this.t = t;
    const f = Math.max(0, Math.min(this.king.frames.length - 1.001, t * this.king.fps)), i = Math.floor(f), k = f - i, a = this.king.frames[i], b = this.king.frames[i + 1];
    for (let c = 0; c < a.length; c++) this.frame[c] = a[c] + (b[c] - a[c]) * k;
    const v = this.frame, hips = this.king.joints.hips;
    this.bones[0].position.set(hips[0] + v[0], hips[1] + v[1], hips[2] + v[2]);
    this.bones.forEach((n, j) => { const o = 3 + j * 4; n.rotationQuaternion!.set(v[o], v[o + 1], v[o + 2], v[o + 3]).normalize(); });
    this.root.computeWorldMatrix(true);
    for (const n of this.bones) n.computeWorldMatrix(true);
    const chest = this.bones[1], base = this.king.joints.chest, up = Vector3.UpReadOnly, inverse = this.root.getWorldMatrix().clone().invert();
    for (const [s, o] of [["L", 15], ["R", 21]] as const) {
      const at = this.king.shoulder[s], arm = this.arms[s];
      const shoulder = Vector3.TransformCoordinates(Vector3.TransformCoordinates(new Vector3(at[0] - base[0], at[1] - base[1], at[2] - base[2]), chest.getWorldMatrix()), inverse);
      const elbow = new Vector3(v[o], v[o + 1], v[o + 2]), hand = new Vector3(v[o + 3], v[o + 4], v[o + 5]);
      const lay = (n: TransformNode, p: Vector3, q: Vector3) => {
        const d = q.subtract(p), l = d.length() || 1;
        n.position.copyFrom(p);
        Quaternion.FromUnitVectorsToRef(up, d.scaleInPlace(1 / l), n.rotationQuaternion!);
        // Stretched, he thins, but never to a stick.
        const s_ = l / this.king.arm, w = Math.max(0.8, Math.min(1.12, 1 / Math.sqrt(s_)));
        n.scaling.set(w, s_, w);
      };
      lay(arm.upper, shoulder, elbow); lay(arm.fore, elbow, hand);
      arm.fist.position.copyFrom(hand);
      arm.fist.rotationQuaternion!.copyFrom(arm.fore.rotationQuaternion!).multiplyInPlace(Quaternion.RotationAxis(Vector3.Right(), -1.2));
      Vector3.TransformCoordinatesToRef(hand, this.root.getWorldMatrix(), this.fists[s]);
    }
    Vector3.TransformCoordinatesFromFloatsToRef(0, 0.9, 0, this.bones[2].getWorldMatrix(), this.head);
    this.material.setFloat("apart", clamp(apart));
    this.material.setFloat("rage", rage);
  }

  light(camera: Vector3, sun: Vector3, time: number) {
    this.material.setVector3("cameraPos", camera); this.material.setVector3("sunDir", sun); this.material.setFloat("time", time % 600);
  }

  dispose() { this.root.dispose(false); this.material.dispose(); }
}
