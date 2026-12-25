import type { Scene } from "@babylonjs/core/scene.js";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture.js";
import { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess.js";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { FollowCamera } from "./camera.ts";

/** What is drawn round the blow: forks of lightning, brush strokes going round, broken ground, a burst, a blade's crescents, five cuts, rain, teeth, two slabs closing, splinters. */
const MOTIFS = ["none", "bolts", "swirl", "cracks", "star", "slash", "cuts", "rain", "jaws", "slabs", "shards"] as const;
export type Motif = (typeof MOTIFS)[number];
/** How one power's inked frame is printed: its paper and ink, its motif, whether a circle of signs is drawn round the blow, and the angles of any cuts through it. */
export interface InkLook { paper?: string; ink?: string; motif?: Motif; circle?: boolean; cuts?: [number, number] }
/** How bold impact frames are: inked frames, only lines and colour, or nothing on screen. */
export type ImpactStyle = "full" | "soft" | "off";
/** 1 a finishing blow, 2 a power move, 3 an ultimate. */
export type ImpactTier = 1 | 2 | 3;

interface Shape {
  /** Seconds the world stands still, then how long it takes to get back to speed, and from what speed. */
  stop: number; ease: number; slow: number;
  /** Camera: shake, snap-in, tilt. */
  shake: number; kick: number; roll: number;
  /** Seconds of paper-and-ink, then of its negative. */
  ink: number; negative: number;
  /** Seconds the page takes to burn away from where the blow landed. */
  burn: number;
  /** Seconds the lines and colour split take to clear. */
  clear: number;
}
const TIERS: Record<ImpactTier, Shape> = {
  1: { stop: 0.075, ease: 0.07, slow: 0.4, shake: 0.2, kick: 0.05, roll: 0.018, ink: 0.034, negative: 0, burn: 0.045, clear: 0.16 },
  2: { stop: 0.125, ease: 0.14, slow: 0.25, shake: 0.34, kick: 0.09, roll: 0.035, ink: 0.036, negative: 0.05, burn: 0.085, clear: 0.26 },
  3: { stop: 0.17, ease: 0.34, slow: 0.2, shake: 0.52, kick: 0.14, roll: 0.055, ink: 0.05, negative: 0.068, burn: 0.12, clear: 0.42 },
};
/**
 * Whole-screen flashes keep at least this far apart, so even a flurry of power
 * moves stays under the three a second that can trigger photosensitive seizures.
 */
const FLASH_GAP = 1.0;

Effect.ShadersStore["impactFragmentShader"] = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler; uniform sampler2D mask;
uniform vec2 centre; uniform vec2 texel; uniform float aspect;
uniform vec3 tint; uniform float ink; uniform float negative; uniform float window;
uniform float lines; uniform float zoom; uniform float split; uniform float seed;
uniform vec3 paperHue; uniform vec3 inkHue; uniform float circle; uniform vec3 cuts; uniform float motif; uniform float burn;
float h(float n) { return fract(sin(n * 91.3458 + seed) * 47453.5453); }
float v2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 a = i.xyxy + vec4(0.0, 0.0, 1.0, 1.0);
  return mix(mix(h(a.x + a.y * 57.0), h(a.z + a.y * 57.0), f.x), mix(h(a.x + a.w * 57.0), h(a.z + a.w * 57.0), f.x), f.y); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
/** Wedges of ink raking in from the edge of the frame. */
float rake(float ang, float d, float count, float thick, float from) {
  float s = floor(ang * count), f = abs(fract(ang * count) - 0.5) * 2.0;
  float here = step(1.0 - thick, h(s)), start = from + h(s + 7.0) * 0.38;
  float w = clamp((d - start) * (1.6 + 2.0 * h(s + 3.0)), 0.0, 1.0);
  return here * smoothstep(w, w - 0.12, f) * step(start, d);
}
float thin(float x, float w) { return smoothstep(w, w * 0.4, abs(x)); }
/** A circle of ticks and signs, printed square to the page. */
float emblem(vec2 q, float d, float ang) {
  float a = thin(d - 0.36, 0.004) + thin(d - 0.345, 0.0018) + thin(d - 0.29, 0.0026) + thin(d - 0.12, 0.002);
  float s = floor(ang * 32.0), f = fract(ang * 32.0) - 0.5, r = (d - 0.3175) / 0.02;
  a += step(abs(r), 1.0) * max(step(abs(f), 0.07) * step(0.3, h(s)), step(abs(r - (h(s + 3.0) - 0.5)), 0.16) * step(abs(f), 0.27));
  for (int i = 0; i < 3; i++) { float t = 1.0472 * float(i) + seed; a += thin(q.x * cos(t) + q.y * sin(t), 0.0016) * step(d, 0.29) * step(0.12, d); }
  return min(a, 1.0);
}
/** A blade's path right across the page, thick in the middle. */
float blade(vec2 q, float t) { float along = q.x * cos(t) + q.y * sin(t), off = q.y * cos(t) - q.x * sin(t); return step(abs(off), 0.011 * max(0.0, 1.0 - along * along * 0.9)); }
vec2 spun(vec2 q, float t) { return vec2(q.x * cos(t) + q.y * sin(t), q.y * cos(t) - q.x * sin(t)); }
/** A crooked line outwards: how far off it a point is, given how far along. */
float crook(float along, float key) { return (abs(fract(along * 4.3 + h(key)) - 0.5) - 0.25) * 0.16 * (0.4 + h(key + 2.0)) + (abs(fract(along * 11.0 + h(key + 5.0)) - 0.5) - 0.25) * 0.05; }
/** Ink a motif adds (x) and paper it clears first (y). */
vec2 drawn(vec2 q, float d, float ang, float dry) {
  vec2 m = vec2(0.0);
  if (motif < 1.5) { // forks of lightning, each with a twig, cut out in paper with an inked edge
    for (int i = 0; i < 6; i++) {
      float k = float(i), t = 1.0472 * k + 0.7 * h(k + 40.0); vec2 p = spun(q, t);
      if (p.x < 0.0) continue;
      float off = abs(p.y - crook(p.x, k)), w = 0.026 * (1.0 - p.x * 0.75);
      vec2 b = spun(p - vec2(0.24, crook(0.24, k)), h(k + 9.0) > 0.5 ? 0.62 : -0.62); float twig = b.x > 0.0 && b.x < 0.4 ? abs(b.y - crook(b.x, k + 20.0) * 0.6) : 9.0;
      m.x = max(m.x, max(step(off, w * 1.7), step(twig, 0.018 * (1.0 - b.x * 2.4)))); m.y = max(m.y, max(step(off, w), step(twig, 0.009 * (1.0 - b.x * 2.4))));
    }
  } else if (motif < 2.5) { // a wet brush going round
    float a = ang * 3.0 + 0.62 * log(d + 0.03), s = floor(a), f = fract(a), fat = 0.28 + 0.34 * h(mod(s, 3.0) + 11.0);
    float hair = v2(vec2(f * 26.0 + s * 9.0, d * 5.0)), body = smoothstep(fat, fat - 0.05, f) * step(0.12, d);
    m.x = body * step(mix(0.12, 0.74, smoothstep(fat * 0.35, fat, f)), hair);
    m.y = body * (1.0 - m.x) + smoothstep(fat, fat + 0.02, f) * smoothstep(fat + 0.1, fat + 0.06, f) * step(0.12, d) * 0.999;
  } else if (motif < 3.5) { // the ground broken in plates, drawn lying down
    vec2 g = vec2(q.x, q.y * 2.3); float r = length(g), t = atan(g.y, g.x) / 6.28318 + 0.5;
    float a = t * 11.0 + (v2(vec2(r * 7.0, floor(t * 11.0))) - 0.5) * 0.5, rib = abs(fract(a) - 0.5) * 2.0, w = 0.4 * exp(-r * 1.6);
    float ringed = r * 5.0 + h(floor(a + 0.5) + 60.0) * 0.8;
    m.x = max(smoothstep(1.0 - w, 1.0 - w + 0.05, rib), step(abs(fract(ringed) - 0.5), 0.045) * step(r, 1.0) * step(0.1, r));
    m.x = max(m.x, step(fract(ringed), 0.4 * h(floor(ringed) * 3.0 + floor(a + 0.5))) * step(0.25, r) * step(0.3, dry));
  } else if (motif < 4.5) { // a burst with points of every length
    float s = floor(ang * 22.0), f = abs(fract(ang * 22.0) - 0.5) * 2.0, tip = 0.2 + 0.34 * h(s) + 0.22 * step(0.8, h(s + 4.0)), edge = mix(tip, 0.13, pow(f, 0.7));
    m.y = step(d, edge); m.x = step(d, edge + 0.028) + step(d, 0.62) * step(edge + 0.06, d) * step(0.55, h(s + 8.0)) * step(f, 0.35) * step(0.35, dry);
  } else if (motif < 5.5) { // a blade's crescents
    for (int i = 0; i < 3; i++) {
      float k = float(i); vec2 p = spun(q, 0.5 + k * 0.42 + h(k + 30.0) * 0.4) + vec2(0.0, 0.3 + 0.07 * k); float t = p.x / 0.62, arc = length(p) - 0.42 - 0.05 * k, w = 0.075 * (1.0 - t * t) * (1.0 - k * 0.25);
      float on = step(arc, w) * step(-w * 0.25, arc) * step(0.0, p.y);
      m.x = max(m.x, max(on * step(0.24, dry + arc * 3.0), step(abs(arc - w * 0.4), w * 0.9 + 0.01) * step(0.0, p.y) * (1.0 - on))); m.y = max(m.y, on * step(k, 0.5) * step(arc, w * 0.55));
    }
  } else if (motif < 6.5) { // five cuts and the great one down through them
    float t[5]; t[0] = 0.35; t[1] = -0.5; t[2] = 0.95; t[3] = 0.02; t[4] = -1.15;
    for (int i = 0; i < 5; i++) { vec2 p = spun(q, t[i]); float w = 0.015 * max(0.0, 1.0 - p.x * p.x * 1.6); m.x = max(m.x, step(abs(p.y), w * 1.9)); m.y = max(m.y, step(abs(p.y), w)); }
    vec2 p = spun(q, 1.51); float w = 0.075 * max(0.0, 1.0 - p.x * p.x * 0.55); m.x = max(m.x, step(abs(p.y), w * 1.25)); m.y = max(m.y, step(abs(p.y), w * step(0.2, dry + 0.3 - abs(p.y) * 2.0)));
  } else if (motif < 7.5) { // rain, and the one great shaft
    vec2 p = spun(q, 1.36); float s = floor(p.y * 34.0), f = abs(fract(p.y * 34.0) - 0.5), run = fract(p.x * (0.9 + h(s)) + h(s + 3.0));
    m.x = step(0.42, h(s + 6.0)) * step(run, 0.62) * step(f, 0.42 * run + 0.03) * step(0.07, abs(p.y));
    float w = 0.05 + 0.02 * step(0.0, -p.x) * 0.0; m.y = step(abs(p.y), w); m.x = max(m.x, step(abs(p.y), w + 0.016));
    m.x = max(m.x, step(abs(length(vec2(q.x, q.y * 3.2)) - 0.34), 0.03 * dry + 0.006));
  } else if (motif < 8.5) { // jaws closing from above and below
    float x = q.x * 6.4, s = floor(x), f = abs(fract(x) - 0.5) * 2.0, up = q.y + q.x * q.x * 0.22, dn = -q.y + q.x * q.x * 0.22;
    float top = 0.36 - (0.2 + 0.14 * h(s)) * (1.0 - f), bottom = 0.34 - (0.18 + 0.12 * h(s + 9.0)) * (1.0 - abs(fract(x + 0.5) - 0.5) * 2.0);
    m.x = max(step(top, up), step(bottom, dn)); m.y = max(step(0.36, up), step(0.34, dn)); // gums are paper, teeth are ink
    m.x = max(m.x * (1.0 - m.y), max(step(0.375, up), step(0.355, dn)) * step(0.45, dry));
  } else if (motif < 9.5) { // two slabs, and the light that is all that's left between them
    float crack = 0.035 + 0.05 * v2(vec2(q.y * 9.0, 3.0)) + 0.06 * exp(-q.y * q.y * 30.0), away = abs(q.x) - crack;
    float band = step(abs(abs(q.y - 0.02) - 0.27), 0.035), plank = step(abs(fract(abs(q.x) * 7.0) - 0.5), 0.04) * (1.0 - band), rivet = band * step(length(vec2(fract(abs(q.x) * 9.0) - 0.5, (abs(q.y - 0.02) - 0.27) * 9.0)), 0.16);
    m.x = step(0.0, away); m.y = step(away, 0.0) + step(0.0, away) * max(max(plank, rivet), step(abs(abs(abs(q.y - 0.02) - 0.27) - 0.045), 0.004)) + step(abs(away - 0.02), 0.005);
  } else { // splinters flying outwards
    for (int i = 0; i < 12; i++) {
      float k = float(i), t = 0.5236 * k + h(k + 50.0) * 0.4, r = 0.2 + 0.4 * h(k + 70.0), size = 0.05 + 0.12 * h(k + 80.0); vec2 p = spun(q - vec2(cos(t), sin(t)) * r, t + (h(k + 90.0) - 0.5) * 1.4);
      float e = abs(p.x) / size + abs(p.y + p.x * 0.25) / (size * 0.36); m.x = max(m.x, step(e, 1.25)); m.y = max(m.y, step(e, 1.0) * step(p.y, size * 0.1));
    }
  }
  return m;
}
void main() {
  vec2 dir = vUV - centre; vec2 q = vec2(dir.x * aspect, dir.y);
  float d = length(q), ang = atan(q.y, q.x) / 6.28318 + 0.5;
  vec3 col = vec3(0.0);
  float jig = h(floor(vUV.x * 640.0) + floor(vUV.y * 360.0) * 13.0);
  for (int i = 0; i < 7; i++) {
    float k = (float(i) + jig) / 7.0;
    vec2 p = vUV - dir * zoom * k;
    vec2 o = dir * split * (0.4 + d);
    col += vec3(texture2D(textureSampler, p + o).r, texture2D(textureSampler, p).g, texture2D(textureSampler, p - o).b);
  }
  col /= 7.0;
  if (lines > 0.001) {
    float l = max(rake(ang, d, 90.0, 0.32, 0.42), rake(ang + 0.37, d, 210.0, 0.22, 0.5) * 0.7);
    col = mix(col, mix(vec3(1.0), tint, 0.25), l * lines);
  }
  if (ink > 0.001) {
    vec3 raw = texture2D(textureSampler, vUV).rgb;
    float l = luma(raw), t = 1.5;
    float gx = luma(texture2D(textureSampler, vUV + vec2(texel.x * t, 0.0)).rgb) - luma(texture2D(textureSampler, vUV - vec2(texel.x * t, 0.0)).rgb);
    float gy = luma(texture2D(textureSampler, vUV + vec2(0.0, texel.y * t)).rgb) - luma(texture2D(textureSampler, vUV - vec2(0.0, texel.y * t)).rgb);
    float edge = smoothstep(0.1, 0.24, length(vec2(gx, gy)));
    float fig = texture2D(mask, vUV).r;
    float halo = max(max(texture2D(mask, vUV + texel * vec2(5.0, 0.0)).r, texture2D(mask, vUV - texel * vec2(5.0, 0.0)).r),
                     max(texture2D(mask, vUV + texel * vec2(0.0, 5.0)).r, texture2D(mask, vUV - texel * vec2(0.0, 5.0)).r));
    // Scenery is only hinted at, and burns away near the blow.
    float scene = max(edge * 0.85, smoothstep(0.26, 0.16, l)) * smoothstep(0.12, 0.6, d);
    float near = window < 1.0 ? 0.4 : 1.0; // a small burst needs its lines close in
    // A dry brush: the strokes break up along their length.
    float dry = v2(vec2(ang * 420.0, d * 7.0)) * 0.7 + v2(vec2(ang * 900.0, d * 15.0)) * 0.3;
    float dark = max(scene, max(rake(ang, d / near, 64.0, 0.5, 0.2), rake(ang + 0.21, d / near, 170.0, 0.4, 0.3)) * step(0.24, dry));
    if (motif > 0.5) { vec2 m = drawn(q / near, d / near, ang, dry); dark = mix(max(dark * smoothstep(0.18, 0.55, d / near), m.x), 0.0, min(m.y, 1.0)); }
    dark *= 1.0 - step(0.4, halo); // a clean line of paper round every figure
    // Figures are solid ink, with a few lines left open to say which way they face.
    if (fig > 0.4) dark = 1.0 - smoothstep(0.3, 0.42, length(vec2(gx, gy))) * 0.85;
    if (circle > 0.5 && fig < 0.4) dark = max(dark * (motif > 0.5 ? 1.0 : smoothstep(0.24, 0.62, d)), emblem(q, d, ang));
    if (cuts.z > 0.5) { float b = max(blade(q, cuts.x), blade(q, cuts.y)); dark = mix(dark, fig > 0.4 ? 0.0 : 1.0, b); }
    vec3 paper = paperHue, black = inkHue;
    // The paper takes a second colour in dots, like cheap print, thicker toward the edges.
    vec2 grid = spun(q, 0.7854) * 74.0; float tone = smoothstep(0.16, 1.0, d / near) * 0.62 + 0.16 * step(0.5, v2(q * 5.0 + 20.0));
    float dots = step(length(fract(grid) - 0.5), tone * 0.62) * (1.0 - step(0.4, halo));
    vec3 art = mix(mix(paper, mix(tint, paper, 0.3), dots * 0.8), black, dark);
    vec3 deep = luma(paper) > luma(black) ? black : paper; // the second frame is always light on dark
    vec3 other = mix(mix(tint * 0.16, deep, 0.6), mix(tint, vec3(1.0), fig > 0.4 ? 0.72 : 0.12), dark);
    art = mix(art, other, negative);
    // A finishing blow inks only a jagged burst around itself.
    float torn = window * (0.72 + 0.5 * h(floor(ang * 26.0)) * (1.0 - abs(fract(ang * 26.0) - 0.5) * 2.0));
    // And it burns off from the middle, with a hot edge.
    float hole = burn > 0.0 ? burn * 1.5 * near * (0.7 + 0.6 * v2(vec2(ang * 34.0, 1.0)) * (0.5 + v2(q * 11.0))) - 0.08 : -1.0;
    art = mix(mix(tint, vec3(1.0), 0.45), art, smoothstep(0.0, 0.03 + 0.05 * burn, d - hole));
    col = mix(col, art, ink * step(d, torn) * step(hole, d));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * The moment of contact. Freezes the fight, prints a frame or two of ink, then
 * lets everything go at once: lines, a colour split, a jolt of the camera.
 * Costs nothing between blows, since the extra pass is only attached during one.
 */
export class Impact {
  style: ImpactStyle = "full";
  private pass: PostProcess;
  private attached = false;
  private mask: RenderTargetTexture;
  private maskMaterial: StandardMaterial;
  private warmed = new WeakSet<AbstractMesh>();
  /** Frames left of drawing things out of sight so their shaders are ready (see ShapePool.warm). */
  private warmPass = 4;
  private warmMask = 0;
  private shape: Shape | null = null;
  private t = 0;
  private inked = false;
  private local = false;
  private at = new Vector3();
  private tint = new Color3(1, 1, 1);
  private seed = 0;
  private look: InkLook | null = null;
  private readonly paper = new Color3(1, 1, 1);
  private readonly dark = new Color3(0, 0, 0);
  private lastFlash = -10;
  private clock = 0;
  private figures: TransformNode[] = [];
  /** Stop at this many seconds into the next impact and stay there (for tests). */
  held: number | null = null;
  /** Counts impacts by tier, and inked frames shown (for tests). */
  readonly seen = { 1: 0, 2: 0, 3: 0, inked: 0 };

  constructor(private scene: Scene, private follow: FollowCamera) {
    const engine = scene.getEngine();
    // Fighters as flat white shapes, for the silhouettes.
    this.mask = new RenderTargetTexture("impact-mask", { ratio: 0.5 }, scene, false);
    this.mask.clearColor = new Color4(0, 0, 0, 1);
    this.mask.renderList = [];
    // This is drawn before the scene works out where anything is, so bring the pose up to date first.
    this.mask.onBeforeRenderObservable.add(() => { for (const m of this.mask.renderList ?? []) m.computeWorldMatrix(true); });
    const flat = new StandardMaterial("impact-mask", scene);
    flat.disableLighting = true;
    flat.emissiveColor = Color3.White();
    flat.diffuseColor = Color3.Black();
    flat.specularColor = Color3.Black();
    flat.fogEnabled = false;
    flat.backFaceCulling = false;
    this.maskMaterial = flat;
    const centre = new Vector3();
    this.pass = new PostProcess("impact", "impact", {
      uniforms: ["centre", "texel", "aspect", "tint", "ink", "negative", "window", "lines", "zoom", "split", "seed", "paperHue", "inkHue", "circle", "cuts", "motif", "burn"],
      samplers: ["mask"], size: 1, samplingMode: Texture.BILINEAR_SAMPLINGMODE, engine,
    });
    this.pass.onApply = (e) => {
      const s = this.shape;
      const w = engine.getRenderWidth(), h = engine.getRenderHeight();
      Vector3.ProjectToRef(this.at, Matrix.IdentityReadOnly, scene.getTransformMatrix(), this.follow.camera.viewport.toGlobal(w, h), centre);
      const seen = centre.z > 0 && centre.z < 1;
      e.setFloat2("centre", seen ? Math.max(-0.2, Math.min(1.2, centre.x / w)) : 0.5, seen ? Math.max(-0.2, Math.min(1.2, 1 - centre.y / h)) : 0.45);
      e.setFloat2("texel", 1 / w, 1 / h);
      e.setFloat("aspect", w / h);
      e.setColor3("tint", this.tint);
      e.setTexture("mask", this.mask);
      const frames = s && this.inked ? s.ink + s.negative : 0;
      const inInk = !!s && this.inked && this.t < frames + s.burn;
      // The second frame is drawn afresh, so its strokes don't line up with the first's.
      e.setFloat("seed", this.seed + (inInk && this.t >= s!.ink && s!.negative > 0 ? 3.7 : 0));
      e.setFloat("burn", inInk ? Math.max(0, (this.t - frames) / s!.burn) : 0);
      e.setFloat("motif", MOTIFS.indexOf(this.look?.motif ?? "none"));
      e.setFloat("ink", inInk ? 1 : 0);
      e.setFloat("negative", inInk && s!.negative > 0 && this.t >= s!.ink ? 1 : 0);
      e.setFloat("window", this.local ? 0.4 : 9);
      const look = this.look;
      if (!look?.paper) Color3.LerpToRef(Color3.White(), this.tint, 0.06, this.paper);
      e.setColor3("paperHue", this.paper);
      if (look?.ink) e.setColor3("inkHue", this.dark); else e.setFloat3("inkHue", 0.015, 0.012, 0.03);
      e.setFloat("circle", look?.circle ? 1 : 0);
      e.setFloat3("cuts", look?.cuts?.[0] ?? 0, look?.cuts?.[1] ?? 0, look?.cuts ? 1 : 0);
      const k = s ? Math.max(0, 1 - Math.max(0, this.t - frames) / s.clear) : 0;
      const strength = s ? s.kick / 0.14 : 0;
      e.setFloat("lines", inInk ? 0 : k * k * Math.min(0.85, 0.35 + strength * 0.5));
      e.setFloat("zoom", inInk ? 0 : k * k * k * (0.05 + 0.13 * strength));
      e.setFloat("split", inInk ? 0 : k * k * 0.03 * (0.4 + strength));
    };
  }

  /** Solid parts of a figure: no glows, shadows or barriers. */
  private solid(root: TransformNode): AbstractMesh[] {
    return root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0 && m.material && m.material.alpha >= 1 && !m.material.needAlphaBlending() && !m.name.includes("shadow"));
  }

  /** Get a new figure's silhouette ready ahead of time, so the first impact doesn't stutter. */
  warm(root: TransformNode) {
    for (const m of this.solid(root)) {
      if (this.warmed.has(m)) continue;
      this.warmed.add(m);
      this.mask.setMaterialForRendering(m, this.maskMaterial);
      this.maskMaterial.forceCompilation(m);
      if (!this.shape) { this.mask.renderList!.push(m); this.warmMask = 6; }
    }
  }

  /** A blow lands at (x, y, z). `figures` are cut out as silhouettes in the inked frames. */
  hit(tier: ImpactTier, x: number, y: number, z: number, hex: string, figures: TransformNode[], look: InkLook | null = null) {
    // A bigger blow takes over from a smaller one, never the reverse.
    if (this.shape && this.t < this.shape.stop + 0.05 && TIERS[tier].stop <= this.shape.stop) return;
    this.seen[tier]++;
    const s = (this.shape = TIERS[tier]);
    this.t = 0;
    this.at.set(x, y, z);
    this.tint = Color3.FromHexString(hex);
    this.look = look;
    if (look?.paper) this.paper.copyFrom(Color3.FromHexString(look.paper));
    if (look?.ink) this.dark.copyFrom(Color3.FromHexString(look.ink));
    this.seed = Math.random() * 10;
    this.figures = figures;
    this.local = tier === 1;
    this.follow.punch(s.shake, s.kick, s.roll * (Math.random() < 0.5 ? -1 : 1));
    this.inked = this.style === "full" && this.clock - this.lastFlash >= (this.local ? FLASH_GAP * 0.5 : FLASH_GAP);
    if (this.inked) {
      this.lastFlash = this.clock;
      this.seen.inked++;
      this.mask.renderList = this.figures.flatMap((r) => this.solid(r)).filter((m) => m.isEnabled());
      for (const r of this.figures) this.warm(r);
      this.drawMask(true);
    }
    if (this.style !== "off" && this.pass.isReady()) this.attach(true);
  }

  /** Forget the last flash, so the next one is sure to be inked (for tests). */
  reprint() { this.shape = null; this.lastFlash = -10; }

  private drawMask(on: boolean) {
    const list = this.scene.customRenderTargets, i = list.indexOf(this.mask);
    if (on && i < 0) list.push(this.mask);
    else if (!on) { this.mask.renderList = []; if (i >= 0) list.splice(i, 1); }
  }

  private attach(on: boolean) {
    if (on === this.attached) return;
    this.attached = on;
    if (on) this.follow.camera.attachPostProcess(this.pass);
    else this.follow.camera.detachPostProcess(this.pass);
  }

  /** Call once a frame with real time. Returns how fast the fight should run (1 = normal). */
  update(dt: number): number {
    this.clock += dt;
    const s = this.shape;
    if (!s) {
      if (this.warmPass > 0 && this.pass.isReady()) this.attach(--this.warmPass > 0);
      if (this.warmMask > 0) this.drawMask(--this.warmMask > 0);
      return 1;
    }
    this.t = this.held ?? this.t + dt;
    const frames = this.inked ? s.ink + s.negative + s.burn : 0;
    // The jolt comes back once as everything lets go.
    if (this.t >= s.stop && this.t - dt < s.stop) this.follow.punch(s.shake * 0.7, s.kick * 0.4);
    if (this.t > frames) this.drawMask(false);
    if (this.t > Math.max(frames + s.clear, s.stop + s.ease)) { this.attach(false); this.shape = null; return 1; }
    if (this.t < s.stop) return 0.03;
    const k = Math.min(1, (this.t - s.stop) / s.ease);
    return s.slow + (1 - s.slow) * k * k;
  }
}
