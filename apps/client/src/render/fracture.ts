import type { Scene } from "@babylonjs/core/scene.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { FollowCamera } from "./camera.ts";

Effect.ShadersStore["fractureFragmentShader"] = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 centre; uniform float aspect; uniform float seed;
uniform float grow; uniform float bend; uniform float burst; uniform float glow;
uniform vec4 cuts; uniform float seam;
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p + seed) * 43758.5453); }
const float ROUND = 13.0;
void main() {
  vec2 q = (vUV - centre) * vec2(aspect, 1.0);
  float d = length(q);
  vec2 at = vUV;
  float line = 0.0, chip = 0.0;
  if (grow > 0.0) {
    // Splinters: cells drawn out along the rays, so every crack runs away from the hands.
    vec2 p = vec2((atan(q.y, q.x) / 6.28318 + 0.5) * ROUND, log(d + 0.03) * 1.35);
    vec2 i = floor(p), f = fract(p), id = vec2(0.0), near = vec2(0.0);
    float best = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), c = vec2(mod(i.x + g.x, ROUND), i.y + g.y), r = g + 0.12 + 0.76 * h2(c) - f;
      float e = dot(r, r);
      if (e < best) { best = e; near = r; id = c; }
    }
    float edge = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), c = vec2(mod(i.x + g.x, ROUND), i.y + g.y), r = g + 0.12 + 0.76 * h2(c) - f;
      if (dot(r - near, r - near) > 0.0001) edge = min(edge, dot(0.5 * (near + r), normalize(r - near)));
    }
    vec2 roll = h2(id + 5.0) - 0.5;
    chip = step(d, grow * (0.62 + 0.6 * h2(id + 9.0).x));
    // Near the hands a crack is a hair; toward the edge of sight it gapes.
    float thick = 0.0011 + 0.0019 * d;
    line = smoothstep(thick, thick * 0.35, edge * (d + 0.03) * 0.5) * chip;
    float here = chip * smoothstep(0.02, 0.16, d);
    at += roll * bend * here * (0.5 + d) + normalize(q + 0.0001) / vec2(aspect, 1.0) * burst * here * (0.25 + 1.5 * h2(id + 2.0).y);
    chip *= roll.x;
  }
  // Two blades through one point: each half slides along the line that parts it.
  float parted = 0.0;
  for (int n = 0; n < 2; n++) {
    float t = n == 0 ? cuts.x : cuts.y, slip = n == 0 ? cuts.z : cuts.w;
    if (abs(slip) < 0.00001) continue;
    vec2 along = vec2(cos(t), sin(t)); float off = q.y * along.x - q.x * along.y;
    at += along / vec2(aspect, 1.0) * slip * sign(off);
    parted = max(parted, smoothstep(seam + 0.0012, seam * 0.4, abs(off)));
  }
  vec2 fringe = (at - vUV) * 0.16; fringe *= min(1.0, (grow > 0.0 ? 0.006 : 0.0016) / (length(fringe) + 0.0001));
  at = 1.0 - abs(1.0 - abs(at)); // past the edge the picture folds back rather than smearing
  vec3 col = vec3(texture2D(textureSampler, at + fringe).r, texture2D(textureSampler, at).g, texture2D(textureSampler, at - fringe).b);
  col *= 1.0 + chip * min(1.0, bend * 9.0) * 0.55;
  col = mix(col, vec3(1.0), clamp(max(line * glow, parted * step(0.0005, seam)), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const clamp = (v: number) => Math.max(0, Math.min(1, v));

interface Glass { id: string; at: Vector3; t: number; lead: number; shattered: number; strength: number }
interface Parting { at: Vector3; angles: [number, number]; t: number; strength: number }

/**
 * The picture itself breaking: cracking like glass and then flying apart, or
 * cut along two lines whose halves slip past each other. One extra pass, only
 * attached while something is broken.
 */
export class Fracture {
  private pass: PostProcess;
  private attached = false;
  private glass: Glass | null = null;
  private parting: Parting | null = null;
  /** Frames left of drawing it while nothing is broken: enough to overlap the impact pass doing the same, since the two are used together. */
  private warm = 60;
  private seed = 1;
  /** 0–1: the player's own setting for how much the screen may be thrown about. */
  strength = 1;

  constructor(scene: Scene, private follow: FollowCamera) {
    const engine = scene.getEngine(), centre = new Vector3();
    this.pass = new PostProcess("fracture", "fracture", { uniforms: ["centre", "aspect", "seed", "grow", "bend", "burst", "glow", "cuts", "seam"], size: 1, samplingMode: Texture.BILINEAR_SAMPLINGMODE, engine });
    this.pass.onApply = (e) => {
      const w = engine.getRenderWidth(), h = engine.getRenderHeight(), g = this.glass, c = this.parting, at = g?.at ?? c?.at;
      if (at) Vector3.ProjectToRef(at, Matrix.IdentityReadOnly, scene.getTransformMatrix(), this.follow.camera.viewport.toGlobal(w, h), centre);
      const seen = !!at && centre.z > 0 && centre.z < 1;
      e.setFloat2("centre", seen ? centre.x / w : 0.5, seen ? 1 - centre.y / h : 0.5);
      e.setFloat("aspect", w / h);
      e.setFloat("seed", this.seed);
      const u = g ? clamp(g.t / g.lead) : 0, s = seen ? (g?.strength ?? c?.strength ?? 0) * this.strength : 0;
      // The cracks jump, wait, and jump again, the way ice goes.
      const steps = u < 0.12 ? u / 0.12 * 0.35 : u < 0.4 ? 0.35 + (u - 0.12) * 0.12 : u < 0.5 ? 0.38 + (u - 0.4) * 4 : u < 0.78 ? 0.78 + (u - 0.5) * 0.15 : 0.82 + (u - 0.78) * 4.5;
      const fly = g && g.shattered >= 0 ? clamp(g.shattered / 0.5) : 0;
      e.setFloat("grow", g && s > 0 ? steps * 1.35 + (fly > 0 ? 1 : 0) : 0);
      e.setFloat("bend", g ? (0.018 + 0.075 * u * u) * s * (1 - fly) ** 2 : 0);
      e.setFloat("burst", g && fly > 0 ? -0.34 * (1 - (1 - fly) ** 3) * (1 - fly) * s : 0);
      e.setFloat("glow", g ? s * (1 - fly) ** 1.5 * 0.95 : 0);
      const p = c && s > 0 ? c.t : 9, slip = p < 0 ? 0 : p < 0.07 ? p / 0.07 : p < 0.34 ? 1 : p < 0.62 ? 1 - ((p - 0.34) / 0.28) ** 3 : 0;
      e.setFloat4("cuts", c?.angles[0] ?? 0, c?.angles[1] ?? 0, 0.07 * slip * s, -0.045 * slip * s);
      e.setFloat("seam", 0.012 * slip * s);
    };
  }

  /** How strongly something at `at` breaks the picture for whoever is watching from here. */
  private felt(at: Vector3, range: number) { return clamp(1.6 - (Vector3.Distance(at, this.follow.camera.position) / range) * 1.2); }

  /** Space at (x, y, z) starts to crack at `id`'s hands, and gives way `lead` seconds from now. Seen from within `range` metres. */
  crack(id: string, x: number, y: number, z: number, lead: number, range: number) {
    const at = new Vector3(x, y, z), strength = this.felt(at, range);
    if (strength <= 0) return;
    this.seed = Math.random() * 9;
    this.glass = { id, at, t: 0, lead, shattered: -1, strength };
  }
  shatter(id: string) { if (this.glass?.id === id) { this.glass.t = this.glass.lead; this.glass.shattered = 0; } }

  /** Part the picture along two lines through (x, y, z), at these angles on the screen. */
  part(x: number, y: number, z: number, angles: [number, number], range: number) {
    const at = new Vector3(x, y, z), strength = this.felt(at, range);
    // It gives as the inked frame clears, or nobody would see it go.
    if (strength > 0) this.parting = { at, angles, t: -0.2, strength };
  }

  /** `dt` in real seconds: it goes on moving while a blow holds the fight still. */
  update(dt: number) {
    const g = this.glass, c = this.parting;
    if (g) {
      g.t += dt;
      if (g.shattered >= 0) g.shattered += dt;
      if (g.shattered > 0.5 || g.t > g.lead + 1) this.glass = null;
    }
    if (c && (c.t += dt) > 0.7) this.parting = null;
    if (this.warm > 0 && this.pass.isReady()) this.warm--;
    const on = !!(this.glass || this.parting || this.warm > 0) && this.pass.isReady();
    if (on === this.attached) return;
    this.attached = on;
    if (on) this.follow.camera.attachPostProcess(this.pass);
    else this.follow.camera.detachPostProcess(this.pass);
  }

  clear() { this.glass = null; this.parting = null; }
}
