import type { Scene } from "@babylonjs/core/scene.js";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Constants } from "@babylonjs/core/Engines/constants.js";

/** Soft round glow, hot streak, ragged puff of dust or spray, four-pointed glint. */
export type Shape = "glow" | "streak" | "puff" | "glint";
const SHAPE_ID: Record<Shape, number> = { glow: 0, streak: 1, puff: 2, glint: 3 };

export type Rgb = [number, number, number];
const cache = new Map<string, Rgb>();
export function rgbOf(hex: string): Rgb {
  let c = cache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    cache.set(hex, c);
  }
  return c;
}

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Half-length vector for streaks; zero for billboards. */
  ax: number; ay: number; az: number;
  /** Streaks that point along their own motion: half-length per m/s. */
  stretch: number;
  r: number; g: number; b: number; a: number;
  size: number; grow: number;
  t: number; life: number;
  gravity: number; drag: number;
  shape: number; add: number; seed: number;
  rot: number; spin: number;
  home: (() => Vector3 | null) | null;
}

export interface Burst {
  x: number; y: number; z: number;
  count: number;
  hex: string;
  /** Some particles take this colour instead. */
  hex2?: string;
  shape?: Shape;
  /** Metres per second, up to. */
  speed?: number;
  /** Main direction (unit); particles fan out from it by `spread` (0 = straight, 1 = every way). */
  dir?: [number, number, number];
  spread?: number;
  /** Start anywhere within this radius. */
  radius?: number;
  flat?: boolean;
  size?: number;
  /** Size at the end, as a multiple of the start. */
  grow?: number;
  life?: number;
  gravity?: number;
  drag?: number;
  alpha?: number;
  /** 1 = light, 0 = matter (dust, smoke, spray). */
  glow?: number;
  stretch?: number;
  spin?: number;
  /** Particles curve toward this point and are gone when they reach it. */
  home?: () => Vector3 | null;
}

Effect.ShadersStore["fxParticlesVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 color;
attribute vec3 kind;
uniform mat4 viewProjection;
varying vec2 vUV; varying vec4 vColor; varying vec3 vKind;
void main() {
  vUV = uv; vColor = color; vKind = kind;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore["fxParticlesFragmentShader"] = /* glsl */ `
precision highp float;
varying vec2 vUV; varying vec4 vColor; varying vec3 vKind;
uniform float linearOut;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec2 p = vUV;
  float d = length(p), a; vec3 c = vColor.rgb;
  if (vKind.x < 0.5) { a = pow(max(1.0 - d, 0.0), 1.6); c += vec3(0.6) * pow(max(1.0 - d * 1.8, 0.0), 2.0) * vKind.z; }
  else if (vKind.x < 1.5) {
    float across = max(1.0 - abs(p.x), 0.0), along = max(1.0 - p.y * p.y, 0.0);
    a = pow(across, 1.5) * along; c += vec3(0.8) * pow(across, 5.0) * along * vKind.z;
  } else if (vKind.x < 2.5) {
    float e = n(p * 2.2 + vKind.y * 37.0) * 0.6 + n(p * 5.0 + vKind.y * 17.0) * 0.4;
    a = smoothstep(1.0, 0.25, d + (0.5 - e) * 0.9);
    c *= 0.86 + 0.28 * smoothstep(-0.7, 0.7, p.y);
  } else {
    float r = max(1.0 - d, 0.0);
    a = clamp(0.045 / (abs(p.x * p.y) * 9.0 + 0.045), 0.0, 1.0) * r * r + pow(r, 6.0);
    c += vec3(0.7) * pow(r, 4.0);
  }
  a *= vColor.a;
  if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2));
  gl_FragColor = vec4(c * a, a * (1.0 - vKind.z));
}`;

/**
 * Every spark, puff of dust, light trail and lightning bolt in the game, in one
 * mesh and one draw call. Quads are turned to the camera on the CPU; light and
 * matter share the draw through premultiplied blending.
 */
export class Particles {
  private live: Particle[] = [];
  private pool: Particle[] = [];
  private mesh: Mesh;
  private pos: Float32Array; private col: Float32Array; private kind: Float32Array;
  /** Scales every burst's count (lower quality throws fewer). */
  readonly density: number;

  constructor(scene: Scene, private capacity: number, density: number, graded: boolean) {
    this.density = density;
    const verts = capacity * 4;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    this.kind = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2), indices = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) {
      uv.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      const v = i * 4;
      indices.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    const mesh = new Mesh("fx-particles", scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, this.pos, true, 3);
    mesh.setVerticesData(VertexBuffer.UVKind, uv, false, 2);
    mesh.setVerticesData(VertexBuffer.ColorKind, this.col, true, 4);
    mesh.setVerticesData("kind", this.kind, true, 3);
    mesh.setIndices(indices);
    const m = new ShaderMaterial("fx-particles", scene, { vertex: "fxParticles", fragment: "fxParticles" }, {
      attributes: ["position", "uv", "color", "kind"], uniforms: ["viewProjection", "linearOut"], needAlphaBlending: true,
    });
    m.setFloat("linearOut", graded ? 1 : 0);
    m.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    mesh.material = m;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.hasVertexAlpha = true;
    this.mesh = mesh;
  }

  get count() { return this.live.length; }

  private take(): Particle | null {
    if (this.live.length >= this.capacity) return null;
    const p = this.pool.pop() ?? ({} as Particle);
    this.live.push(p);
    return p;
  }

  burst(b: Burst) {
    const n = Math.max(1, Math.round(b.count * this.density));
    const c1 = rgbOf(b.hex), c2 = b.hex2 ? rgbOf(b.hex2) : c1;
    const spread = b.spread ?? 1, speed = b.speed ?? 4, size = b.size ?? 0.2, life = b.life ?? 0.5;
    for (let i = 0; i < n; i++) {
      const p = this.take();
      if (!p) return;
      // A random direction, pulled toward `dir`.
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      let dx = Math.cos(th) * s, dy = b.flat ? 0.12 + Math.random() * 0.2 : u, dz = Math.sin(th) * s;
      if (b.flat) { dx = Math.cos(th); dz = Math.sin(th); }
      const ox = dx, oz = dz, oy = dy;
      if (b.dir) {
        dx = b.dir[0] + dx * spread; dy = b.dir[1] + dy * spread; dz = b.dir[2] + dz * spread;
        const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      }
      const v = speed * (0.35 + Math.random() * 0.65), rad = (b.radius ?? 0) * Math.sqrt(Math.random());
      const c = Math.random() < 0.5 ? c1 : c2;
      p.x = b.x + ox * rad; p.y = b.y + (b.flat ? 0 : oy * rad); p.z = b.z + oz * rad;
      p.vx = dx * v; p.vy = dy * v; p.vz = dz * v;
      p.ax = p.ay = p.az = 0;
      p.stretch = b.stretch ?? (b.shape === "streak" ? 0.03 : 0);
      p.r = c[0]; p.g = c[1]; p.b = c[2]; p.a = b.alpha ?? 1;
      p.size = size * (0.6 + Math.random() * 0.8); p.grow = b.grow ?? (b.shape === "puff" ? 2.4 : 0.15);
      p.t = 0; p.life = life * (0.6 + Math.random() * 0.7);
      p.gravity = b.gravity ?? 0; p.drag = b.drag ?? 2;
      p.shape = SHAPE_ID[b.shape ?? "glow"]; p.add = b.glow ?? (b.shape === "puff" ? 0 : 1);
      p.seed = Math.random(); p.rot = Math.random() * 6.28; p.spin = (Math.random() - 0.5) * (b.spin ?? 2);
      p.home = b.home ?? null;
    }
  }

  /** A still line of light between two points that thins and fades. */
  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, hex: string, width: number, life: number, alpha = 1) {
    const p = this.take();
    if (!p) return;
    const c = rgbOf(hex);
    p.x = (ax + bx) / 2; p.y = (ay + by) / 2; p.z = (az + bz) / 2;
    p.vx = p.vy = p.vz = 0;
    // The glow tapers at both ends, so reach a little past them.
    p.ax = (bx - ax) * 0.56; p.ay = (by - ay) * 0.56; p.az = (bz - az) * 0.56;
    p.stretch = 0; p.r = c[0]; p.g = c[1]; p.b = c[2]; p.a = alpha;
    p.size = width; p.grow = 0.2; p.t = 0; p.life = life; p.gravity = 0; p.drag = 0;
    p.shape = SHAPE_ID.streak; p.add = 1; p.seed = 0; p.rot = 0; p.spin = 0; p.home = null;
  }

  update(dt: number, camera: TargetCamera) {
    const cam = camera.position;
    const m = camera.getViewMatrix().m;
    const rx = m[0], ry = m[4], rz = m[8], ux = m[1], uy = m[5], uz = m[9];
    const { pos, col, kind } = this;
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i];
      p.t += dt;
      let gone = p.t >= p.life;
      if (p.home && !gone) {
        const h = p.home();
        const k = p.t / p.life;
        if (h && k > 0.25) {
          const dx = h.x - p.x, dy = h.y - p.y, dz = h.z - p.z, d = Math.hypot(dx, dy, dz) || 1;
          if (d < 0.5) gone = true;
          const pull = 18 + 60 * k, turn = 1 - Math.exp(-9 * dt);
          p.vx += ((dx / d) * pull - p.vx) * turn; p.vy += ((dy / d) * pull - p.vy) * turn; p.vz += ((dz / d) * pull - p.vz) * turn;
        }
      }
      if (gone) {
        this.pool.push(p);
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        i--;
        continue;
      }
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rot += p.spin * dt;
      const k = p.t / p.life;
      const size = p.size * (1 + (p.grow - 1) * (p.grow > 1 ? Math.sqrt(k) : k));
      // Light snaps on; dust swells in. Both fade out.
      const alpha = p.a * Math.min(1, k * (p.add > 0.5 ? 40 : 9)) * (p.add > 0.5 ? 1 - k * k : (1 - k) * (1 - k * 0.3));

      let sx: number, sy: number, sz: number, lx: number, ly: number, lz: number;
      const st = p.stretch;
      if (st > 0 || p.shape === 1) {
        lx = p.ax + p.vx * st; ly = p.ay + p.vy * st; lz = p.az + p.vz * st;
        const cx = cam.x - p.x, cy = cam.y - p.y, cz = cam.z - p.z;
        sx = ly * cz - lz * cy; sy = lz * cx - lx * cz; sz = lx * cy - ly * cx;
        const l = size / (Math.hypot(sx, sy, sz) || 1);
        sx *= l; sy *= l; sz *= l;
      } else {
        const co = Math.cos(p.rot) * size, si = Math.sin(p.rot) * size;
        sx = rx * co + ux * si; sy = ry * co + uy * si; sz = rz * co + uz * si;
        lx = ux * co - rx * si; ly = uy * co - ry * si; lz = uz * co - rz * si;
      }
      const o = n * 12;
      pos[o] = p.x - sx - lx; pos[o + 1] = p.y - sy - ly; pos[o + 2] = p.z - sz - lz;
      pos[o + 3] = p.x + sx - lx; pos[o + 4] = p.y + sy - ly; pos[o + 5] = p.z + sz - lz;
      pos[o + 6] = p.x + sx + lx; pos[o + 7] = p.y + sy + ly; pos[o + 8] = p.z + sz + lz;
      pos[o + 9] = p.x - sx + lx; pos[o + 10] = p.y - sy + ly; pos[o + 11] = p.z - sz + lz;
      for (let v = 0; v < 4; v++) {
        const c = n * 16 + v * 4, e = o + v * 3;
        col[c] = p.r; col[c + 1] = p.g; col[c + 2] = p.b; col[c + 3] = alpha;
        kind[e] = p.shape; kind[e + 1] = p.seed; kind[e + 2] = p.add;
      }
      n++;
    }
    this.mesh.setEnabled(n > 0);
    if (!n) return;
    this.mesh.position.copyFrom(cam); // sorts last among see-through things (the shader ignores it)
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, col);
    this.mesh.updateVerticesData("kind", kind);
    const sub = this.mesh.subMeshes[0];
    sub.indexCount = n * 6;
    // A part-drawn mesh needs its own bounds for depth sorting.
    sub.setBoundingInfo(this.mesh.getBoundingInfo());
  }

  clear() {
    this.pool.push(...this.live);
    this.live = [];
    this.mesh.setEnabled(false);
  }
}
