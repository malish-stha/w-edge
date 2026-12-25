import type { Scene } from "@babylonjs/core/scene.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Constants } from "@babylonjs/core/Engines/constants.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Echo } from "./class-arts.ts";

Effect.ShadersStore["ghostVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec3 normal;
uniform mat4 world; uniform mat4 viewProjection;
varying vec3 vN; varying vec3 vP;
void main() { vec4 at = world * vec4(position, 1.0); vN = mat3(world) * normal; vP = at.xyz; gl_Position = viewProjection * at; }`;
Effect.ShadersStore["ghostFragmentShader"] = /* glsl */ `
precision highp float;
varying vec3 vN; varying vec3 vP;
uniform vec3 cameraPos; uniform vec3 color; uniform float k; uniform float linearOut; uniform float body;
void main() {
  float edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPos - vP)));
  // Two flat tones, like cel paint: a bright outline over a thin wash.
  float a = (mix(0.16, 0.5, body) + 0.62 * smoothstep(0.45, 0.62, edge)) * (1.0 - k) * (1.0 - k);
  vec3 c = mix(color, vec3(1.0), smoothstep(0.78, 0.88, edge) * 0.7);
  // An echo is solid enough to have a lit side and a dark one.
  float lit = dot(normalize(vN), normalize(vec3(0.35, 0.8, 0.3)));
  c = mix(c, c * (lit > 0.45 ? 1.12 : lit > -0.15 ? 0.66 : 0.34), body * (1.0 - smoothstep(0.55, 0.7, edge)));
  a *= mix(1.0, 1.25, body);
  if (linearOut > 0.5) c = pow(c, vec3(2.2));
  a = min(a, 1.0);
  gl_FragColor = vec4(c * a, a * mix(0.25, 0.8, body));
}`;

interface Ghost { mesh: Mesh; material: ShaderMaterial; t: number; life: number; echo: Echo | null }
/** What a figure is made of, worked out once. */
interface Model { parts: Mesh[]; vertices: number; idle: Ghost[]; positions: Float32Array; normals: Float32Array }

/**
 * Copies of a fighter left hanging in the air behind a fast move. Each is one
 * mesh with the pose baked in, so a trail of five costs five draw calls.
 */
export class Afterimages {
  private models = new Map<TransformNode, Model>();
  private live: Array<{ model: Model; ghost: Ghost }> = [];

  constructor(private scene: Scene, private graded: boolean, private most: number) {}

  private model(root: TransformNode): Model {
    let m = this.models.get(root);
    if (!m) {
      const parts = root.getChildMeshes(false).filter((p): p is Mesh => p instanceof Mesh && p.getTotalVertices() > 0 && p.isEnabled() && !!p.material && p.material.alpha >= 1 && !p.name.includes("shadow"));
      const vertices = parts.reduce((n, p) => n + p.getTotalVertices(), 0);
      m = { parts, vertices, idle: [], positions: new Float32Array(vertices * 3), normals: new Float32Array(vertices * 3) };
      this.models.set(root, m);
    }
    return m;
  }

  private build(m: Model): Ghost {
    const mesh = new Mesh("fx-ghost", this.scene);
    const indices: number[] = [];
    let base = 0;
    for (const p of m.parts) { for (const i of p.getIndices() ?? []) indices.push(base + i); base += p.getTotalVertices(); }
    mesh.setVerticesData(VertexBuffer.PositionKind, m.positions, true, 3);
    mesh.setVerticesData(VertexBuffer.NormalKind, m.normals, true, 3);
    mesh.setIndices(indices);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    const material = new ShaderMaterial("fx-ghost", this.scene, { vertex: "ghost", fragment: "ghost" }, {
      attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "cameraPos", "color", "k", "linearOut", "body"], needAlphaBlending: true,
    });
    material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.zOffset = 14; // a copy never covers the fighter who left it
    material.setFloat("linearOut", this.graded ? 1 : 0);
    mesh.material = material;
    return { mesh, material, t: 0, life: 1, echo: null };
  }

  /** Leave one copy of `root` as it stands now. */
  leave(root: TransformNode, hex: string, life = 0.28) { if (this.live.length < this.most) this.copy(root, hex, life, null); }

  /** Send a copy off on business of its own, brighter than the ones left behind. */
  send(root: TransformNode, echo: Echo) { this.copy(root, echo.hex, echo.life, echo); }

  private copy(root: TransformNode, hex: string, life: number, echo: Echo | null) {
    const m = this.model(root);
    if (!m.vertices) return;
    let o = 0;
    // An echo is kept as it stands to its own feet, to be put down anywhere.
    const home = echo ? root.computeWorldMatrix(true).clone().invert() : null;
    for (const p of m.parts) {
      const from = p.getVerticesData(VertexBuffer.PositionKind), nor = p.getVerticesData(VertexBuffer.NormalKind);
      const w = (home ? p.computeWorldMatrix(true).multiply(home) : p.computeWorldMatrix(true)).m;
      if (from && nor) for (let i = 0; i < from.length; i += 3, o += 3) {
        const x = from[i], y = from[i + 1], z = from[i + 2], a = nor[i], b = nor[i + 1], c = nor[i + 2];
        m.positions[o] = x * w[0] + y * w[4] + z * w[8] + w[12];
        m.positions[o + 1] = x * w[1] + y * w[5] + z * w[9] + w[13];
        m.positions[o + 2] = x * w[2] + y * w[6] + z * w[10] + w[14];
        m.normals[o] = a * w[0] + b * w[4] + c * w[8];
        m.normals[o + 1] = a * w[1] + b * w[5] + c * w[9];
        m.normals[o + 2] = a * w[2] + b * w[6] + c * w[10];
      }
    }
    const ghost = m.idle.pop() ?? this.build(m);
    ghost.mesh.updateVerticesData(VertexBuffer.PositionKind, m.positions);
    ghost.mesh.updateVerticesData(VertexBuffer.NormalKind, m.normals);
    ghost.mesh.setEnabled(true);
    ghost.material.setColor3("color", Color3.FromHexString(hex));
    ghost.material.setFloat("k", 0);
    ghost.material.setFloat("body", echo ? 1 : 0);
    ghost.t = 0; ghost.life = life; ghost.echo = echo;
    ghost.mesh.rotation.y = echo?.facing ?? 0; ghost.mesh.scaling.setAll(echo?.scale ?? 1);
    if (echo) ghost.mesh.position.copyFrom(echo.from); else ghost.mesh.position.setAll(0);
    this.live.push({ model: m, ghost });
  }

  update(dt: number, camera: Vector3) {
    this.live = this.live.filter(({ model, ghost }) => {
      ghost.t += dt;
      if (ghost.t >= ghost.life) { ghost.mesh.setEnabled(false); model.idle.push(ghost); return false; }
      const e = ghost.echo;
      // There in a blink; and it only starts to fade once it has arrived.
      if (e) { const u = Math.min(1, ghost.t / e.dash); Vector3.LerpToRef(e.from, e.to, 1 - (1 - u) ** 2, ghost.mesh.position); }
      ghost.material.setFloat("k", e ? Math.max(0, (ghost.t - e.dash) / Math.max(0.01, ghost.life - e.dash)) : ghost.t / ghost.life);
      ghost.material.setVector3("cameraPos", camera);
      return true;
    });
  }

  /** The figure is gone: free its copies. */
  forget(root: TransformNode) {
    const m = this.models.get(root);
    if (!m) return;
    this.live = this.live.filter((l) => { if (l.model !== m) return true; m.idle.push(l.ghost); return false; });
    for (const g of m.idle) { g.material.dispose(); g.mesh.dispose(); }
    this.models.delete(root);
  }
}
