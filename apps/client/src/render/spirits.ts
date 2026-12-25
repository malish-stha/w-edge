import type { Scene } from "@babylonjs/core/scene.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import "@babylonjs/core/Meshes/thinInstanceMesh.js";
import "@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration.js";
import "@babylonjs/core/Shaders/ShadersInclude/instancesVertex.js";

/** Written by scripts/blender/arts.py: positions, normals, what each corner is made of, triangles. */
interface Model { p: number[]; n: number[]; s: number[]; i: number[] }
type ModelName = "skull" | "jaw" | "gate" | "arrow";
export type Models = Record<ModelName, Model>;

let loading: Promise<Models> | null = null;
export const loadSpirits = () => (loading ??= fetch(`${import.meta.env.BASE_URL}anim/arts.json`).then((r) => {
  if (!r.ok) throw new Error(`arts.json: ${r.status}`);
  return r.json() as Promise<Models>;
}).catch((err) => { loading = null; throw err; }));

Effect.ShadersStore["spiritVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv; attribute float stuff;
#include<instancesDeclaration>
uniform mat4 viewProjection;
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying vec2 vUV; varying float vS;
void main() {
  #include<instancesVertex>
  vec4 wp = finalWorld * vec4(position, 1.0);
  vN = mat3(finalWorld) * normal; vW = wp.xyz; vL = position; vUV = uv; vS = stuff;
  gl_Position = viewProjection * wp;
}`;
Effect.ShadersStore["spiritFragmentShader"] = /* glsl */ `
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying vec2 vUV; varying float vS;
uniform vec3 cameraPos; uniform vec3 sunDir; uniform vec3 hide; uniform vec3 bone; uniform vec3 glow;
uniform float time; uniform float gone; uniform float heat; uniform float linearOut; uniform float grain;
float h(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main() {
  // It goes the way paper burns: from holes that spread, with a bright edge.
  float worn = n(vL * 2.3 + 5.0) * 0.7 + n(vL * 6.1) * 0.3;
  if (worn < gone * 1.05) discard;
  float edge = gone > 0.001 ? smoothstep(0.1, 0.0, worn - gone * 1.05) : 0.0;
  vec3 v = normalize(cameraPos - vW), nrm = normalize(vN);
  if (dot(nrm, v) < 0.0) nrm = -nrm;
  float lit = dot(nrm, sunDir) * 0.5 + 0.5, tone = lit > 0.72 ? 1.3 : lit > 0.42 ? 0.92 : 0.58; // three flat tones, like the rest of the painted things
  float rim = smoothstep(0.55, 0.8, 1.0 - max(0.0, dot(nrm, v)));
  vec3 c;
  if (vS > 2.5) { // scales: rows of arcs, each half a scale along from the last, with paler plates underneath
    vec2 p = vec2(vUV.y * 14.0, vUV.x * 2.4); float row = floor(p.y); p.x += mod(row, 2.0) * 0.5;
    vec2 q = vec2(fract(p.x) - 0.5, fract(p.y)); float arc = length(vec2(q.x * 1.15, q.y - 0.15));
    float line = smoothstep(0.1, 0.02, abs(arc - 0.62)), under = smoothstep(0.13, 0.08, abs(vUV.y - 0.5));
    float wave = 0.5 + 0.5 * sin(vUV.x * 1.3 - time * 14.0);
    c = hide * tone * (0.8 + 0.5 * h(vec3(floor(p.x), row, 1.0)));
    c = mix(c, mix(hide, glow, 0.45) * tone * (0.75 + 0.35 * step(0.18, fract(vUV.x * 1.9))), under);
    c += glow * line * (1.0 - under) * (0.18 + 0.75 * wave * wave * wave);
  } else if (vS > 1.5) c = mix(glow, vec3(1.0), 0.25 + 0.3 * sin(time * 9.0 + vL.z * 2.0) * grain + heat * 0.4) * (0.85 + 0.25 * tone);
  else if (vS > 0.5) c = bone * tone * (0.9 + 0.2 * n(vL * 9.0)) + glow * 0.1;
  else c = hide * tone * (0.8 + 0.4 * n(vL * vec3(7.0, 1.6, 7.0)));
  c += glow * rim * (vS > 1.5 && vS < 2.5 ? 0.0 : 0.75 + heat);
  c = mix(c, mix(glow, vec3(1.0), 0.55), clamp(edge + heat * 0.35, 0.0, 1.0));
  if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2)) * (1.0 + 0.35 * step(1.5, vS) * step(vS, 2.5));
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Hues { hide: string; bone: string; glow: string }
const templates = new WeakMap<Scene, Map<ModelName, Mesh>>();

function template(scene: Scene, models: Models, name: ModelName): Mesh {
  let all = templates.get(scene);
  if (!all) templates.set(scene, (all = new Map()));
  let mesh = all.get(name);
  if (!mesh) {
    const m = models[name], data = new VertexData();
    data.positions = m.p; data.normals = m.n; data.indices = m.i; data.uvs = new Array((m.p.length / 3) * 2).fill(0);
    mesh = new Mesh(`spirit-${name}`, scene);
    data.applyToMesh(mesh);
    mesh.setVerticesData("stuff", m.s, false, 1);
    mesh.isPickable = false;
    mesh.applyFog = false; // the shader has none, and saying so keeps it to one variant, warmed at the title screen
    mesh.setEnabled(false);
    all.set(name, mesh);
  }
  return mesh;
}

/** One spirit's paint. `gone` 0–1 burns it away, `heat` 0–1 turns it toward white. */
export class Paint {
  readonly material: ShaderMaterial;
  constructor(scene: Scene, hues: Hues, graded: boolean) {
    this.material = new ShaderMaterial("spirit", scene, { vertex: "spirit", fragment: "spirit" }, {
      attributes: ["position", "normal", "uv", "stuff"],
      uniforms: ["world", "viewProjection", "cameraPos", "sunDir", "hide", "bone", "glow", "time", "gone", "heat", "linearOut", "grain"],
    });
    this.material.backFaceCulling = false;
    for (const k of ["hide", "bone", "glow"] as const) this.material.setColor3(k, Color3.FromHexString(hues[k]));
    this.material.setFloat("linearOut", graded ? 1 : 0);
    this.material.setFloat("grain", 1);
    this.set(0, 0);
    this.light(Vector3.ZeroReadOnly, Vector3.UpReadOnly, 0);
  }
  set(gone: number, heat: number) { this.material.setFloat("gone", gone); this.material.setFloat("heat", heat); }
  light(eye: Vector3, sun: Vector3, time: number) { this.material.setVector3("cameraPos", eye); this.material.setVector3("sunDir", sun); this.material.setFloat("time", time % 600); }
}

function dress(scene: Scene, models: Models, name: ModelName, parent: TransformNode | null, paint: Paint): Mesh {
  const mesh = template(scene, models, name).clone(`spirit-${name}`, parent, true)!;
  mesh.material = paint.material;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.applyFog = false;
  mesh.setEnabled(true);
  return mesh;
}

/** One solid thing with its own paint. */
export class Spirit {
  readonly root: TransformNode;
  readonly paint: Paint;
  constructor(scene: Scene, models: Models, readonly name: ModelName, hues: Hues, graded: boolean) {
    this.root = new TransformNode(`spirit-${name}`, scene);
    this.root.rotationQuaternion = null;
    this.paint = new Paint(scene, hues, graded);
    dress(scene, models, name, this.root, this.paint);
  }
  dispose() { this.root.dispose(false); this.paint.material.dispose(); }
}

/** Many small arrows in one draw: in the air, then standing where they fell. */
export class Quiver {
  readonly mesh: Mesh;
  readonly paint: Paint;
  private readonly data: Float32Array;
  constructor(scene: Scene, models: Models, readonly most: number, hues: Hues, graded: boolean) {
    this.paint = new Paint(scene, hues, graded);
    this.mesh = dress(scene, models, "arrow", null, this.paint);
    this.mesh.makeGeometryUnique();
    this.data = new Float32Array(most * 16);
    this.mesh.thinInstanceSetBuffer("matrix", this.data, 16, false);
  }
  /** Point at (x, y, z), flying along `dir`, `long` metres from end to end. */
  put(i: number, x: number, y: number, z: number, turn: Quaternion, long: number) { Matrix.ComposeToRef(scaled.setAll(long), turn, spot.set(x, y, z), made); made.copyToArray(this.data, i * 16); }
  hide(i: number) { this.data.fill(0, i * 16, i * 16 + 16); }
  draw() { this.mesh.thinInstanceBufferUpdated("matrix"); }
  dispose() { this.mesh.dispose(false, false); this.paint.material.dispose(); }
}
const scaled = new Vector3(), spot = new Vector3(), made = new Matrix();

/** The turn that takes +z along a direction, crown up. */
export function along(dir: Vector3, out = new Quaternion()): Quaternion {
  const f = dir.normalizeToNew(), up = Math.abs(f.y) > 0.98 ? Vector3.RightReadOnly : Vector3.UpReadOnly, r = Vector3.Cross(up, f).normalize(), u = Vector3.Cross(f, r);
  return Quaternion.RotationQuaternionFromAxisToRef(r, u, f, out);
}

const RIBS = 46, SIDES = 12, GAP = 0.5;
/**
 * The Old Leviathan: a head that follows a path and the body that follows the
 * head. The path is measured once, so it keeps its speed whatever the bends, and
 * its back stays its back all the way over the top.
 */
export class Serpent {
  readonly head = new Vector3();
  readonly length: number;
  readonly paint: Paint;
  private readonly points: Vector3[] = [];
  private readonly backs: Vector3[] = [];
  private readonly step: number;
  private readonly body: Mesh;
  private readonly skull: TransformNode;
  private readonly jaw: TransformNode;
  private readonly positions = new Float32Array((RIBS * (SIDES + 1) + RIBS * 4) * 3);
  private readonly normals = new Float32Array(this.positions.length);
  /** `bends`: the points it passes through. */
  constructor(scene: Scene, models: Models, bends: Vector3[], private size: number, hues: Hues, graded: boolean) {
    // Evenly spaced points along a smooth curve through the bends.
    const rough: Vector3[] = [];
    for (let i = 0; i < bends.length - 1; i++) for (let k = 0; k < 40; k++) rough.push(Vector3.CatmullRom(bends[Math.max(0, i - 1)], bends[i], bends[i + 1], bends[Math.min(bends.length - 1, i + 2)], k / 40));
    rough.push(bends[bends.length - 1].clone());
    const far = [0];
    for (let i = 1; i < rough.length; i++) far.push(far[i - 1] + Vector3.Distance(rough[i], rough[i - 1]));
    this.length = far[far.length - 1];
    const count = Math.ceil(this.length / 0.4); this.step = this.length / count;
    for (let i = 0, at = 0; i <= count; i++) {
      const want = i * this.step;
      while (at < far.length - 2 && far[at + 1] < want) at++;
      this.points.push(Vector3.Lerp(rough[at], rough[at + 1], Math.min(1, (want - far[at]) / Math.max(1e-6, far[at + 1] - far[at]))));
    }
    // The back is carried along the curve, never twisting more than the curve itself does.
    let back = new Vector3(0, 0, 0);
    this.points.forEach((p, i) => {
      const t = this.points[Math.min(count, i + 1)].subtract(this.points[Math.max(0, i - 1)]).normalize();
      if (!i) back = Math.abs(t.y) > 0.9 ? bends[1].subtract(bends[bends.length - 2]).normalize() : Vector3.UpReadOnly.clone();
      back = back.subtract(t.scale(Vector3.Dot(back, t))).normalize();
      this.backs.push(back.clone());
      void p;
    });
    this.paint = new Paint(scene, hues, graded);
    const indices: number[] = [], uvs: number[] = [], stuff: number[] = [], ring = SIDES + 1;
    for (let i = 0; i < RIBS; i++) for (let k = 0; k <= SIDES; k++) {
      uvs.push(i * GAP, k / SIDES); stuff.push(3);
      if (i && k) { const a = i * ring + k, b = a - ring; indices.push(a, a - 1, b, b, a - 1, b - 1); }
    }
    // A sail down the back: a strip of points, every third one tall.
    for (let i = 0; i < RIBS; i++) { const o = RIBS * ring + i * 4; for (let k = 0; k < 4; k++) { uvs.push(i * GAP, 0); stuff.push(k === 1 || k === 3 ? 2 : 1); } if (i) indices.push(o, o - 4, o - 3, o, o - 3, o + 1); }
    const data = new VertexData();
    data.positions = this.positions; data.normals = this.normals; data.uvs = uvs; data.indices = indices;
    this.body = new Mesh("spirit-serpent", scene);
    data.applyToMesh(this.body, true);
    this.body.setVerticesData("stuff", stuff, false, 1);
    this.body.material = this.paint.material; this.body.isPickable = false; this.body.applyFog = false; this.body.alwaysSelectAsActiveMesh = true;
    this.skull = new TransformNode("spirit-head", scene); this.skull.rotationQuaternion = new Quaternion(); this.skull.scaling.setAll(size);
    this.jaw = new TransformNode("spirit-jaw", scene); this.jaw.parent = this.skull; this.jaw.position.set(0, -0.12, -0.1);
    dress(scene, models, "skull", this.skull, this.paint); dress(scene, models, "jaw", this.jaw, this.paint);
    this.pose(0, 0, 0);
  }

  /** How far along it is nearest to a point. */
  nearest(p: Vector3): number { let best = 0, d = Infinity; this.points.forEach((q, i) => { const e = Vector3.DistanceSquared(p, q); if (e < d) { d = e; best = i; } }); return best * this.step; }

  private at(s: number, point: Vector3, dir: Vector3, back: Vector3) {
    const n = this.points.length - 1, f = Math.max(0, Math.min(n - 0.001, s / this.step)), i = Math.floor(f), k = f - i;
    Vector3.LerpToRef(this.points[i], this.points[i + 1], k, point);
    this.points[i + 1].subtractToRef(this.points[i], dir); dir.normalize();
    Vector3.LerpToRef(this.backs[i], this.backs[i + 1], k, back); back.normalize();
  }

  /** The head `s` metres along, its mouth `open` (radians), its body swaying as it swims. */
  pose(s: number, open: number, time: number) {
    const p = new Vector3(), d = new Vector3(), b = new Vector3(), side = new Vector3(), ring = SIDES + 1, P = this.positions, N = this.normals;
    const sway = (x: number, i: number) => Math.sin(x * 0.75 - time * 9) * 0.55 * this.size * Math.min(1, i / 9);
    for (let i = 0; i < RIBS; i++) {
      const where = s - i * GAP * this.size;
      this.at(where, p, d, b); Vector3.CrossToRef(b, d, side);
      // Before its beginning there is nothing: the body is drawn together to a point there.
      const u = i / (RIBS - 1), born = Math.max(0, Math.min(1, where / 1.5)), girth = this.size * born * (i < 3 ? 0.96 : 1) * (0.94 + 0.2 * Math.sin(Math.min(1, u * 3) * Math.PI)) * (1 - u ** 2.4) + 0.01;
      const off = sway(where, i); p.addInPlaceFromFloats(side.x * off, side.y * off, side.z * off);
      for (let k = 0; k <= SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), o = (i * ring + k) * 3;
        const nx = b.x * c + side.x * q, ny = b.y * c + side.y * q, nz = b.z * c + side.z * q;
        N[o] = nx; N[o + 1] = ny; N[o + 2] = nz;
        P[o] = p.x + nx * girth; P[o + 1] = p.y + ny * girth; P[o + 2] = p.z + nz * girth;
      }
      const tall = girth * (i % 3 === 1 ? 1.95 : i % 3 === 2 ? 1.45 : 1.2);
      for (let k = 0; k < 4; k++) {
        const o = (RIBS * ring + i * 4 + k) * 3, r = k === 1 ? tall : girth * 0.9, lag = k === 1 ? 0.45 * this.size : 0;
        P[o] = p.x + b.x * r - d.x * lag; P[o + 1] = p.y + b.y * r - d.y * lag; P[o + 2] = p.z + b.z * r - d.z * lag;
        N[o] = side.x; N[o + 1] = side.y; N[o + 2] = side.z;
      }
    }
    this.body.updateVerticesData(VertexBuffer.PositionKind, P);
    this.body.updateVerticesData(VertexBuffer.NormalKind, N);
    this.at(s, this.head, d, b); Vector3.CrossToRef(b, d, side);
    this.skull.position.copyFrom(this.head);
    Quaternion.RotationQuaternionFromAxisToRef(side, b, d, this.skull.rotationQuaternion!);
    this.jaw.rotation.x = open;
    this.head.addInPlaceFromFloats(d.x * 2 * this.size, d.y * 2 * this.size, d.z * 2 * this.size);
  }

  /** Where it is, and which way it is going, `s` metres along. */
  spot(s: number): [Vector3, Vector3] { const p = new Vector3(), d = new Vector3(), b = new Vector3(); this.at(s, p, d, b); return [p, d]; }

  dispose() { this.body.dispose(); this.skull.dispose(false); this.paint.material.dispose(); }
}
