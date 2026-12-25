import type { Scene } from "@babylonjs/core/scene.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Constants } from "@babylonjs/core/Engines/constants.js";

/**
 * The mark a blade leaves in the air: a ribbon through every place it has just
 * been, painted in flat colour with a white edge, that shrinks towards the
 * path of the point as it goes. `CharacterRig.sweep` works out where the blade
 * was between frames, so the curve is true however fast the cut.
 */
Effect.ShadersStore["bladeTrailVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec2 uv2;
uniform mat4 world; uniform mat4 viewProjection;
varying vec2 vUV; varying vec2 vLook;
void main() { vUV = uv; vLook = uv2; gl_Position = viewProjection * world * vec4(position, 1.0); }`;
Effect.ShadersStore["bladeTrailFragmentShader"] = /* glsl */ `
precision highp float;
varying vec2 vUV; varying vec2 vLook;
uniform vec3 color; uniform float heavy; uniform float linearOut;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  // vUV.x: metres along the cut. vUV.y: hilt to point. vLook: age 0 to 1, and how fast the blade was going.
  float age = vLook.x, y = vUV.y;
  float brush = n(vec2(vUV.x * 1.3, y * 20.0)), grain = n(vec2(vUV.x * 5.0, y * 9.0));
  float inner = max(mix(0.12, 1.0, pow(age, 0.75)), 1.0 - vLook.y);
  float a = smoothstep(inner - 0.02, inner + 0.05, y + (brush - 0.5) * 0.34 * (1.0 - y));
  a *= step(age, 0.999) * smoothstep(0.0, 0.12, vLook.y) * step(smoothstep(0.55, 1.0, age), grain + 0.05);
  float rim = step(mix(0.86, 0.95, age) - 0.12 * heavy * grain, y);
  vec3 c = mix(color * (0.72 + 0.5 * y), vec3(1.0), rim);
  // Dry-brush ink through a finishing cut.
  float ink = heavy * step(0.66, brush) * (1.0 - rim) * step(0.3, y);
  c = mix(c, vec3(0.03, 0.03, 0.07), ink);
  a *= mix(0.62 + 0.3 * heavy, 1.0, rim);
  if (a < 0.01) discard;
  if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2));
  gl_FragColor = vec4(c * a, a * (1.0 - 0.4 * (1.0 - ink)));
}`;

const MOST = 90;

export class BladeTrail {
  readonly mesh: Mesh;
  private material: ShaderMaterial;
  private count = 0;
  private readonly points = new Float32Array(MOST * 6);
  private readonly born = new Float32Array(MOST);
  private readonly strength = new Float32Array(MOST);
  private readonly along = new Float32Array(MOST);
  private readonly uv = new Float32Array(MOST * 4);
  private readonly look = new Float32Array(MOST * 4);
  private readonly shown = new Float32Array(MOST * 6);
  private now = 0;
  private life = 0.16;

  constructor(scene: Scene) {
    const mesh = this.mesh = new Mesh("bladeTrail", scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, this.shown, true);
    mesh.setVerticesData(VertexBuffer.UVKind, this.uv, true, 2);
    mesh.setVerticesData(VertexBuffer.UV2Kind, this.look, true, 2);
    const index: number[] = [];
    for (let i = 0; i < MOST - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    mesh.setIndices(index);
    const m = this.material = new ShaderMaterial("bladeTrail", scene, { vertex: "bladeTrail", fragment: "bladeTrail" }, {
      attributes: ["position", "uv", "uv2"], uniforms: ["world", "viewProjection", "color", "heavy", "linearOut"], needAlphaBlending: true,
    });
    m.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.setColor3("color", Color3.White()).setFloat("heavy", 0).setFloat("linearOut", scene.activeCamera?._postProcesses.some(Boolean) ? 1 : 0);
    mesh.material = m;
    mesh.applyFog = false;
    mesh.isPickable = false;
    // Always drawn, if only as a speck: its bounds never matter and its shader is ready before the first cut.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
  }

  /** A new cut. */
  begin(hex: string, heavy: boolean, graded: boolean) {
    this.life = heavy ? 0.24 : 0.17;
    this.material.setColor3("color", Color3.FromHexString(hex)).setFloat("heavy", heavy ? 1 : 0).setFloat("linearOut", graded ? 1 : 0);
  }

  /** The blade was here, `ago` seconds before the end of this frame. `strength` 0–1: 0 leaves no mark. */
  add(hilt: Vector3, point: Vector3, strength: number, ago: number) {
    if (this.count === MOST) {
      this.points.copyWithin(0, 6); this.born.copyWithin(0, 1); this.strength.copyWithin(0, 1); this.along.copyWithin(0, 1);
      this.count--;
    }
    const i = this.count++, o = i * 6;
    this.points[o] = hilt.x; this.points[o + 1] = hilt.y; this.points[o + 2] = hilt.z;
    this.points[o + 3] = point.x; this.points[o + 4] = point.y; this.points[o + 5] = point.z;
    this.born[i] = this.now - ago;
    this.strength[i] = strength;
    this.along[i] = i ? this.along[i - 1] + Math.hypot(point.x - this.points[o - 3], point.y - this.points[o - 2], point.z - this.points[o - 1]) : 0;
  }

  /** Call once a frame, before `add`: the ribbon is redrawn by `draw`. */
  tick(dt: number) { this.now += dt; }

  draw() {
    if (this.count && this.now - this.born[this.count - 1] > this.life) { this.count = 0; this.now = 0; this.shown.fill(0); this.look.fill(0); this.send(); }
    if (!this.count) return;
    for (let i = 0; i < MOST; i++) {
      const j = Math.min(i, this.count - 1), age = Math.max(0, Math.min(1, (this.now - this.born[j]) / this.life));
      for (let k = 0; k < 6; k++) this.shown[i * 6 + k] = this.points[j * 6 + k];
      this.uv.set([this.along[j], 0, this.along[j], 1], i * 4);
      this.look.set([age, this.strength[j], age, this.strength[j]], i * 4);
    }
    this.send();
  }

  private send() {
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.shown);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.uv);
    this.mesh.updateVerticesData(VertexBuffer.UV2Kind, this.look);
  }

  dispose() { this.material.dispose(); this.mesh.dispose(); }
}
