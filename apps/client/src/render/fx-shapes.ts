import type { Scene } from "@babylonjs/core/scene.js";
import { Effect } from "@babylonjs/core/Materials/effect.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder.js";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder.js";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder.js";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Constants } from "@babylonjs/core/Engines/constants.js";

/**
 * Big shapes made of light: `wave` spreads along the ground, `warn` marks where
 * a blow will land (and fills until it does), `slash` is a blade's crescent,
 * `dome` a burst of force, `pillar` a rushing column, `halo` a standing ring,
 * `burst` an inked star at the point of contact, `crack` broken ground that
 * glows and cools, `swell` a wall of sea, `rune` a circle of turning signs
 * (`power` 1 storm, 2 tide, 3 titan; a fraction on top draws finer lines, for big ones), `vortex` water going down a drain,
 * `funnel` a tornado, `orb` a ball of swirling sea, `spear` a shaft of lightning
 * along +z, `scar` ground that stays burnt (or soaked) long after.
 *
 * For the forbidden arts: `star` a small fierce ball of coloured light, `sun` a
 * ball of boiling fire (`power` 0–1 lets it crust over and go out), `corona` the
 * flames round it, `blast` and `column` fire painted in flat colours that tears
 * into holes as it goes, `flame` a tongue of the same standing on the ground,
 * `cut` a line drawn across the world, `bell` a cage of turning signs, `pane` a
 * splinter of glass.
 */
const SHAPES = ["wave", "warn", "slash", "dome", "pillar", "halo", "burst", "crack", "swell", "rune", "vortex", "funnel", "orb", "spear", "scar", "star", "sun", "corona", "blast", "column", "flame", "cut", "bell", "pane"] as const;
export type FxShape = (typeof SHAPES)[number];
/** Painted fire hides what is behind it. */
const SOLID: ReadonlySet<FxShape> = new Set(["sun", "blast", "column", "flame"]);
const FLAT: ReadonlySet<FxShape> = new Set(["wave", "warn", "halo", "crack", "rune", "vortex", "scar"]);

Effect.ShadersStore["fxShapeVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float k;
varying vec2 vUV; varying vec3 vWorld; varying vec3 vNormalW;
void main() {
  vec3 at = position;
#if defined(BLAST) || defined(COLUMN)
  // Billows, bigger as it grows.
  float swell = sin(at.x * 5.0 + time * 3.0) * sin(at.y * 4.0 - time * 5.0) + sin(at.z * 6.0 - time * 4.0) * 0.7;
  at += normal * swell * (0.05 + 0.07 * k);
#endif
#ifdef SUN
  at += normal * (sin(at.x * 9.0 + time * 4.0) * sin(at.y * 8.0 - time * 3.0) * sin(at.z * 7.0 + time * 5.0)) * 0.035;
#endif
#ifdef FUNNEL
  // The column leans and writhes; its foot stays where it stands.
  float up = position.y;
  at.xz += vec2(sin(up * 4.0 - time * 3.1), cos(up * 3.3 - time * 2.6)) * 0.22 * up;
#endif
  vec4 wp = world * vec4(at, 1.0);
  vWorld = wp.xyz; vUV = uv;
  vNormalW = mat3(world) * normal;
  gl_Position = viewProjection * wp;
}`;
Effect.ShadersStore["fxShapeFragmentShader"] = /* glsl */ `
precision highp float;
varying vec2 vUV; varying vec3 vWorld; varying vec3 vNormalW;
uniform vec3 cameraPos; uniform vec3 color; uniform float k; uniform float time; uniform float power; uniform float linearOut; uniform float amount;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
/** Noise that meets itself after per cells across, so it wraps round a column without a seam. */
float wrapped(vec2 p, float per) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  return mix(mix(h(vec2(x0, i.y)), h(vec2(x1, i.y)), f.x), mix(h(vec2(x0, i.y + 1.0)), h(vec2(x1, i.y + 1.0)), f.x), f.y); }
vec2 turned(vec2 p, float a) { float s = sin(a), c = cos(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
float ink(float x, float w) { return smoothstep(w, w * 0.4, abs(x)); }
/** Distance outside an n-sided figure whose sides are r from the middle. */
float sided(vec2 p, float n, float r) { float s = 6.28318 / n, a = atan(p.y, p.x); return cos(floor(0.5 + a / s) * s - a) * length(p) - r; }
/** One invented sign, drawn from a few strokes in a unit square. */
float sign_(vec2 q, float id) {
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
  float a = step(0.35, h(vec2(id, 1.0))) * ink(q.x - 0.5, 0.11);
  a = max(a, step(0.5, h(vec2(id, 2.0))) * ink(q.y - 0.78, 0.09) * step(0.16, q.x) * step(q.x, 0.84));
  a = max(a, step(0.45, h(vec2(id, 3.0))) * ink(q.y - 0.24, 0.09) * step(0.16, q.x) * step(q.x, 0.84));
  a = max(a, step(0.4, h(vec2(id, 4.0))) * ink((q.x - 0.5) * 0.8 + (q.y - 0.5) * (h(vec2(id, 5.0)) > 0.5 ? 0.6 : -0.6), 0.09));
  return max(a, step(0.62, h(vec2(id, 6.0))) * ink(length(q - 0.5) - 0.3, 0.08));
}
/** Noise over a ball, with no seam: three flat layers leaning on its normal. */
float ball(vec3 m, float s, float t) {
  vec3 w = abs(m); w /= w.x + w.y + w.z;
  return n(m.yz * s + vec2(t, 3.0)) * w.x + n(m.zx * s + vec2(7.0, -t)) * w.y + n(m.xy * s + vec2(-t, 11.0)) * w.z;
}
/** Fire as it is painted: four flat colours, hottest first. */
vec3 painted(float heat, vec3 base) {
  vec3 hot = vec3(1.0, 0.98, 0.86), mid = mix(base, vec3(1.0, 0.86, 0.35), 0.62);
  return heat > 0.72 ? hot : heat > 0.5 ? mid : heat > 0.26 ? base : base * vec3(0.72, 0.34, 0.3);
}
void main() {
  vec3 c = color; float a = 0.0; float light = 1.0;
#if defined(CORONA) || defined(WAVE) || defined(WARN) || defined(HALO) || defined(BURST) || defined(CRACK) || defined(RUNE) || defined(VORTEX) || defined(SCAR)
  vec2 p = vUV * 2.0 - 1.0; float d = length(p);
  float ang = atan(p.y, p.x) / 6.28318 + 0.5;
  if (d > 1.0) discard;
#endif
#ifdef WAVE
  float head = mix(0.12, 0.97, 1.0 - pow(1.0 - k, 2.4));
  float band = smoothstep(head - 0.42, head, d) * smoothstep(head + 0.03, head - 0.01, d);
  float streaks = n(vec2(ang * 46.0, d * 3.0 - k * 4.0)) * 0.6 + n(vec2(ang * 18.0, d * 7.0)) * 0.4;
  float rim = smoothstep(0.07, 0.0, abs(d - head));
  a = (band * band * (0.18 + 0.95 * streaks) + rim * 0.9) * pow(1.0 - k, 1.1);
  a += 0.6 * pow(max(1.0 - d * 2.6, 0.0), 2.0) * pow(max(1.0 - k * 3.0, 0.0), 2.0);
  c = mix(c, vec3(1.0), rim * 0.55);
#endif
#ifdef WARN
  float inside = smoothstep(k + 0.02, k - 0.02, d);
  float stripes = smoothstep(0.35, 0.65, abs(fract((p.x + p.y) * 4.0 * power - time * 0.8) - 0.5) * 2.0);
  float edge = smoothstep(0.055, 0.0, abs(d - 0.965));
  a = 0.14 + inside * (0.2 + 0.14 * stripes) + edge * 0.95 + smoothstep(0.03, 0.0, abs(d - k)) * 0.5;
  a *= smoothstep(0.0, 0.08, k) * (0.82 + 0.18 * sin(time * 22.0));
  c = mix(c, vec3(1.0, 0.86, 0.6), edge * 0.35);
  light = 0.35;
#endif
#ifdef HALO
  float ring = smoothstep(0.07, 0.0, abs(d - 0.9));
  float beat = fract(time * 0.7);
  a = ring * 0.85 + smoothstep(0.1, 0.0, abs(d - beat * 0.9)) * (1.0 - beat) * 0.6 + (1.0 - d) * 0.1;
  a *= min(1.0, (1.0 - k) * 6.0);
#endif
#ifdef BURST
  // Drawn, not simulated: a white star with a coloured edge and an ink outline that tears open from the middle.
  float turn = ang * 11.0 + power, tip = 1.0 - abs(fract(turn) - 0.5) * 2.0;
  float reach = (0.34 + 0.62 * h(vec2(floor(turn), power)) * tip) * min(1.0, 0.55 + k * 5.0);
  float hole = smoothstep(0.3, 1.0, k) * reach * (0.75 + 0.5 * n(vec2(ang * 30.0, power)));
  if (d > reach || d < hole) discard;
  float in1 = step(d, reach * 0.9 - 0.015), in2 = step(d, reach * 0.66);
  c = mix(vec3(0.02, 0.015, 0.04), mix(c, vec3(1.0), in2), in1);
  a = 1.0; light = in1 * 0.35;
#endif
#ifdef CRACK
  float grow = min(1.0, 0.25 + k * 16.0);
  float bend = n(vec2(d * 6.0, floor(ang * 9.0) + power)) - 0.5;
  float ray = abs(fract(ang * 9.0 + bend * 0.8 + power) - 0.5) * 0.7 * d;
  float fork = abs(fract(ang * 23.0 + (n(vec2(d * 11.0, power + 4.0)) - 0.5) * 1.8) - 0.5) * 0.27 * d + smoothstep(0.35, 0.1, d);
  float end = grow * (0.55 + 0.45 * h(vec2(floor(ang * 9.0 + bend * 0.8 + power), power)));
  float w = 0.036 * (1.0 - d / max(end, 0.01)) + 0.004;
  float line = max(smoothstep(w, w * 0.55, ray), smoothstep(w * 0.5, w * 0.2, fork) * 0.9) * step(d, end);
  float heat = pow(1.0 - k, 2.5);
  float scorch = pow(max(1.0 - d * 1.15, 0.0), 1.5) * 0.45;
  a = max(line, scorch) * smoothstep(1.0, 0.65, k);
  c = mix(vec3(0.05, 0.04, 0.045), mix(c, vec3(1.0), 0.5 * heat), line * heat);
  light = line * heat * 0.6;
#endif
#ifdef RUNE
  // Drawn outward from the middle, then every ring turns its own way.
  float open = smoothstep(0.0, 1.0, min(1.0, k * 7.0)), gone = smoothstep(0.8, 1.0, k);
  float spin = time * 0.5, fine = fract(power) / 0.9, sign0 = floor(power), w = mix(1.0, 0.3, fine), n0 = floor(mix(22.0, 44.0, fine));
  a = ink(d - 0.965, 0.016 * w) + ink(d - 0.925, 0.007 * w) + ink(d - 0.7, 0.012 * w) + ink(d - 0.3, 0.012 * w);
  vec2 q = turned(p, spin); float cells = fract(atan(q.y, q.x) / 6.28318 + 0.5) * n0;
  a += sign_(vec2(fract(cells) * mix(1.5, 1.15, fine) - mix(0.25, 0.075, fine), (d - 0.735) / mix(0.155, 0.12, fine)), floor(cells) + sign0 * 31.0) * mix(1.0, 0.75, fine);
  q = turned(p, -spin * 1.7);
  float inner = fract(atan(q.y, q.x) / 6.28318 + 0.5);
  if (sign0 < 1.5) { // storm: two sharp stars, crossed
    a += ink(sided(q, 3.0, 0.345), 0.012 * w) * step(d, 0.7) + ink(sided(-q, 3.0, 0.345), 0.012 * w) * step(d, 0.7);
  } else if (sign0 < 2.5) { // tide: waves running round, and crescents
    a += ink(d - 0.52 - 0.055 * sin(inner * 6.28318 * 9.0 + time * 3.0), 0.016 * w) + ink(d - 0.43 - 0.04 * sin(inner * 6.28318 * 9.0 - time * 2.2), 0.011 * w);
    a += ink(length(q - vec2(0.05, 0.0)) - 0.17, 0.02) * step(length(q - vec2(0.12, 0.0)), 0.21);
  } else { // titan: squares set in squares, like cut stone
    a += ink(sided(q, 4.0, 0.49), 0.016 * w) + ink(sided(turned(q, 0.785), 4.0, 0.49), 0.016 * w) + ink(sided(turned(p, spin), 4.0, 0.13), 0.02 * w);
  }
  float dots = abs(fract(fract(ang - spin * 0.12) * 44.0) - 0.5);
  a += step(dots, 0.16) * ink(d - 0.655, 0.014) * 0.8;
  float haze = pow(max(1.0 - abs(d - 0.8) * 3.2, 0.0), 2.0) * 0.16 + (1.0 - d) * 0.07;
  float edge = smoothstep(open + 0.02, open - 0.02, d), lit = smoothstep(0.1, 0.0, abs(d - open)) * step(open, 0.99);
  a = (min(a, 1.0) * 0.95 + haze + lit * 0.6) * edge * (1.0 - gone);
  c = mix(c, vec3(1.0), min(1.0, a) * 0.45 + gone * 0.4);
#endif
#ifdef VORTEX
  vec2 q = turned(p, 3.4 * log(d + 0.06) + time * 5.0);
  float arms = n(q * 5.0 + 9.0) * 0.6 + n(q * 11.0) * 0.4;
  float foam = smoothstep(0.52, 0.72, arms);
  float into = smoothstep(0.0, 0.16, d);
  a = (0.5 + 0.5 * foam) * smoothstep(1.0, 0.72, d + (arms - 0.5) * 0.25) * smoothstep(0.0, 0.1, k) * smoothstep(1.0, 0.88, k);
  c = mix(color * vec3(0.06, 0.2, 0.34), color, arms * into);
  c = mix(c, vec3(1.0), foam * into * 0.85);
  light = 0.2;
#endif
#ifdef FLAME
  // One clump of cartoon fire: three tongues, each with a paler one inside it.
  float x = vUV.x * 2.0 - 1.0, y = vUV.y, beat = time * 3.0 + power;
  float live = smoothstep(0.0, 0.08, k) * smoothstep(1.0, 0.72, k), outer = 0.0, inner = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i), tall = (0.62 + 0.34 * h(vec2(f, floor(power)))) * live * (0.86 + 0.14 * sin(beat * (1.3 + f * 0.4) + f * 2.0));
    // Teardrops: narrow at the foot, full a quarter of the way up, drawn out to a point that whips about.
    float r = y / max(tall, 0.01), q = r / 0.62, cx = (f - 1.0) * 0.5 + sin(beat * 1.2 + f * 2.4 - y * 5.0) * 0.3 * r * r;
    float wide = 0.23 * pow(max(0.0, 1.0 - r), 0.9) * (0.65 + 1.0 * smoothstep(0.0, 0.32, r)), core = 0.13 * pow(max(0.0, 1.0 - q), 0.9) * (0.65 + 1.0 * smoothstep(0.0, 0.32, q));
    outer = max(outer, step(abs(x - cx), wide)); inner = max(inner, step(abs(x - cx), core));
  }
  a = outer; c = mix(color, vec3(1.0, 0.84, 0.3), inner);
  c = mix(c, vec3(1.0, 0.97, 0.8), inner * step(y, 0.13 * live + 0.05 * sin(beat + x * 9.0)));
  light = 0.15;
#endif
#ifdef CUT
  // Drawn in a tenth of a second, then it simply hangs there. uv.x runs along it.
  float x = vUV.x, bow = (x - 0.5) * (x - 0.5) * 0.5 - 0.06, y = (vUV.y - 0.5) * 2.0 + bow;
  float drawn = clamp(k * power, 0.0, 1.0), taper = pow(max(0.0, 1.0 - pow(abs(x * 2.0 - 1.0), 2.2)), 0.8);
  float core = step(abs(y), 0.055 * taper), halo_ = exp(-abs(y) / (0.1 * taper + 0.001)) * 0.8;
  float spark = smoothstep(0.05, 0.0, abs(x - fract(time * 0.9))) * 0.6;
  a = (core + halo_ * (0.8 + spark)) * step(x, drawn) * step(0.002, taper) * smoothstep(1.0, 0.93, k);
  c = mix(color, vec3(1.0), clamp(core + halo_ * 0.4, 0.0, 1.0));
#endif
#ifdef SCAR
  float jag = n(vec2(cos(ang * 6.28318), sin(ang * 6.28318)) * 3.0 + power) * 0.3 + n(p * 7.0 + power) * 0.2;
  float patch_ = smoothstep(1.06, 0.62, d + jag);
  float vein = smoothstep(0.07, 0.0, abs(n(p * 5.0 + power * 3.0) - 0.5)) * smoothstep(0.85, 0.3, d);
  float heat = pow(1.0 - k, 1.6) * (0.75 + 0.25 * sin(time * 3.0 + d * 9.0));
  a = max(patch_ * 0.7, vein * heat) * smoothstep(1.0, 0.7, k) * smoothstep(0.0, 0.03, k);
  c = mix(color * 0.05 + 0.015, mix(color, vec3(1.0), 0.35), vein * heat);
  light = vein * heat * 0.7;
#endif
#ifdef SWELL
  float u = vUV.x, v = vUV.y;
  float flow = n(vec2(u * 12.0, v * 4.0 - time * 3.2));
  float foam = step(0.8, v + (n(vec2(u * 26.0, v * 7.0 + time * 2.4)) - 0.5) * 0.5);
  float comb = step(0.68, n(vec2(u * 38.0, v * 1.6 - time * 2.6))) * step(0.25, v);
  c = mix(color * vec3(0.12, 0.32, 0.5), color, clamp(v * 0.75 + flow * 0.4 - 0.1, 0.0, 1.0));
  c = mix(c, vec3(1.0), max(foam * 0.95, comb * 0.55));
  a = 0.9 * smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u) * smoothstep(1.0, 0.72, k);
  a *= smoothstep(1.5, 5.0, distance(cameraPos, vWorld));
  light = 0.12;
#endif
#ifdef SLASH
  // uv.x runs along the cut, uv.y from the inside of the crescent to its edge.
  float cel = step(1.5, power);
  float head = mix(k * 1.75, min(1.75, k * 4.2), cel), x = vUV.x, y = vUV.y;
  float tail = smoothstep(head - 1.0, head, x) * step(x, head);
  float taper = 1.0 - pow(abs(x * 2.0 - 1.0), 3.0);
  // Widest just behind the point, closing to a hair at both ends.
  float point = smoothstep(0.0, 0.3, min(head, 1.0) - x + 0.02);
  float thin = mix(0.92, 0.05, tail * taper * point);
  float body = smoothstep(thin, 1.0, y);
  float grain = n(vec2(x * 5.0, y * 16.0));
  float edge = smoothstep(0.82, 1.0, y);
  a = tail * taper * (body * (0.45 + 0.6 * grain) + edge * 0.8) * (1.0 - k * k);
  c = mix(c, vec3(1.0), clamp(edge * 0.75 + body * body * 0.15, 0.0, 1.0));
  if (cel > 0.5) {
    // A finishing cut is painted: flat colour, a white edge, dry-brush ink, and it breaks up instead of fading.
    float ink = step(0.63, n(vec2(x * 2.6, y * 26.0))) * step(y, 0.78);
    c = mix(mix(color, vec3(1.0), step(0.76 - 0.25 * grain, y)), vec3(0.02, 0.02, 0.05), ink);
    a = step(thin, y) * step(0.04, tail * taper) * step(smoothstep(0.35, 1.0, k), n(vec2(x * 9.0, y * 7.0)) * 0.9 + 0.08);
    light = 0.45 * (1.0 - ink);
  }
#endif
#if defined(DOME) || defined(PILLAR) || defined(FUNNEL) || defined(ORB) || defined(SPEAR) || defined(STAR) || defined(SUN) || defined(BLAST) || defined(COLUMN) || defined(BELL) || defined(PANE)
  vec3 v = normalize(cameraPos - vWorld);
  float facing = abs(dot(normalize(vNormalW), v));
#endif
#ifdef DOME
  float shell = pow(1.0 - facing, 2.2);
  float crackle = smoothstep(0.55, 0.8, n(vUV * vec2(14.0, 9.0) + vec2(time * 0.6, -time * 3.0)));
  a = (shell * 0.9 + crackle * 0.35 * (1.0 - k) + 0.07) * pow(1.0 - k, 1.3);
  c = mix(c, vec3(1.0), shell * shell * 0.6);
#endif
#ifdef FUNNEL
  // Bands of dust and light climbing as they go round.
  float up = vUV.y, u = vUV.x;
  float band = wrapped(vec2(u * 7.0 + up * 5.0 - time * 7.0, up * 9.0 - time * 1.5), 7.0) * 0.62 + wrapped(vec2(u * 19.0 + up * 8.0 - time * 17.0, up * 20.0 - time * 4.0), 19.0) * 0.38;
  float body = smoothstep(0.34, 0.66, band);
  a = (0.22 + 0.72 * body) * smoothstep(0.0, 0.5, facing) * smoothstep(0.0, 0.05, up) * smoothstep(1.0, 0.72, up);
  a *= smoothstep(0.0, 0.08, k) * smoothstep(1.0, 0.86, k) * smoothstep(1.0, 5.0, distance(cameraPos, vWorld));
  c = mix(color * vec3(0.24, 0.3, 0.42), color, body);
  c = mix(c, vec3(1.0), smoothstep(0.62, 0.8, band) * 0.8);
  light = 0.3 + 0.4 * smoothstep(0.62, 0.8, band);
#endif
#ifdef ORB
  // A globe of sea: dark in the middle, bright at the rim, foam streaming round it.
  vec3 m = normalize(vNormalW);
  vec2 q = turned(m.xz, time * 1.8 + m.y * 3.0);
  float stream = n(q * 3.2 + m.y * vec2(5.0, 3.0)) * 0.6 + n(q * 8.0 - m.y * 9.0 + time) * 0.4;
  float foam = smoothstep(0.56, 0.66, stream), rim = pow(1.0 - facing, 2.4);
  c = mix(color * vec3(0.05, 0.2, 0.36), color * vec3(0.4, 0.75, 0.95), smoothstep(0.25, 0.7, stream));
  c = mix(c, vec3(1.0), clamp(foam * 0.75 + rim * 0.9, 0.0, 1.0));
  a = 0.93; light = 0.1 + rim * 0.5;
#endif
#ifdef SPEAR
  float flick = n(vec2(vUV.x * 6.0 + time * 9.0, vUV.y * 14.0 - time * 26.0));
  float hot = smoothstep(0.45, 0.95, facing + (flick - 0.5) * 0.5);
  c = mix(color, vec3(1.0), hot);
  a = 0.5 + 0.5 * hot; light = 0.55;
#endif
#ifdef STAR
  // White-hot in the middle, its own colour at the rim, the light round it dragged into a whirl.
  vec3 m = normalize(vNormalW);
  float whirl = ball(vec3(turned(m.xz, time * 5.0 + m.y * 4.0), m.y).xzy, 3.4, time * 2.0);
  if (power > 1.5) {
    // Grown into a hole: nothing inside but slow bands of violet, and a burning rim.
    float band = ball(vec3(turned(m.xz, m.y * 5.0 + time * 1.6), m.y).xzy, 2.6, time * 0.8), rim = 1.0 - facing;
    c = mix(color * 0.035, color * 0.5, smoothstep(0.5, 0.72, band));
    c = mix(c, color * 1.1, step(0.66, band) * 0.7);
    c = mix(c, color, smoothstep(0.42, 0.72, rim + (whirl - 0.5) * 0.3)); c = mix(c, vec3(1.0, 0.94, 1.0), smoothstep(0.7, 0.9, rim + (whirl - 0.5) * 0.2));
    a = smoothstep(1.0, 0.9, k); light = 0.0;
  } else {
    float hot = smoothstep(0.7, 1.02, facing + (whirl - 0.5) * 0.4);
    c = mix(color * 0.85, vec3(1.0), hot);
    c = mix(c, color * 0.22, step(0.58, whirl) * (1.0 - hot) * 0.85);
    a = smoothstep(0.0, 0.25, facing) * smoothstep(1.0, 0.85, k); light = 0.1 + 0.5 * hot;
  }
#endif
#ifdef SUN
  vec3 m = normalize(vNormalW);
  float boil = ball(m, 3.2, time * 0.55) * 0.6 + ball(m, 8.0, -time * 0.9) * 0.4;
  float heat = smoothstep(0.24, 0.66, boil) * 0.75 + 0.22 * pow(1.0 - facing, 1.6);
  c = painted(heat, color);
  c = mix(c, vec3(1.0, 0.98, 0.84), step(0.9, 1.0 - facing));
  // Going out: black crust closes over it, cracks last.
  float crust = step(ball(m, 2.6, 4.0) * 0.7 + abs(ball(m, 5.0, 9.0) - 0.5) * 1.6, power * 1.5);
  c = mix(c, vec3(0.07, 0.045, 0.04) * (0.7 + 0.6 * facing), crust * step(0.01, power));
  a = 1.0; light = 0.0;
#endif
#ifdef CORONA
  // Tongues of flame licking outward from a ball half this size.
  float lick = wrapped(vec2(ang * 26.0, d * 3.4 - time * 2.6), 26.0) * 0.6 + wrapped(vec2(ang * 11.0 + 3.0, d * 2.0 - time * 1.5), 11.0) * 0.4;
  float out_ = (d - 0.5) * 2.0, tall = lick - out_ * 1.25;
  float body = step(0.18, tall), inner = step(0.34, tall);
  a = max(body * step(0.4, d), pow(max(0.0, 1.0 - d), 1.5) * 0.55);
  c = mix(color, vec3(1.0, 0.86, 0.4), inner);
  light = 0.75; a *= smoothstep(1.0, 0.86, k);
#endif
#if defined(BLAST) || defined(COLUMN)
  float rise = time * 1.6;
#ifdef BLAST
  vec3 m = normalize(vNormalW);
  float body = ball(m, 3.4, rise * 0.4 + power) * 0.62 + ball(m, 8.5, -rise * 0.7 + power) * 0.38, core = facing;
  float solid = 1.0;
#else
  float up = vUV.y;
  float body = wrapped(vec2(vUV.x * 7.0 + power, up * 5.0 - rise * 2.4), 7.0) * 0.58 + wrapped(vec2(vUV.x * 17.0 + power, up * 11.0 - rise * 4.0), 17.0) * 0.42, core = facing;
  float solid = smoothstep(1.0, 0.7, up);
#endif
  float cooling = smoothstep(0.1, 0.95, k);
  float heat = clamp((body - 0.34) * 2.7 + core * 0.3 - cooling * 0.7 + (1.0 - smoothstep(0.0, 0.1, k)) * 0.8, 0.0, 1.0);
  c = painted(heat, color);
  // It doesn't fade: holes open in it and spread.
  float tear = smoothstep(0.12, 0.92, k) * 1.05;
  a = step(tear, body * 0.85 + 0.16) * step(0.02, solid - (1.0 - body) * (1.0 - solid));
  light = 0.25 * heat;
  a *= mix(0.25, 1.0, smoothstep(2.0, 9.0, distance(cameraPos, vWorld))); // never walls in someone standing inside it
#endif
#ifdef BELL
  // Rings of signs and the wires that hang between them.
  float open = smoothstep(0.0, 0.12, k), gone = smoothstep(0.94, 1.0, k), up = vUV.y, turnBy = time * 0.12 * (power > 1.0 ? -1.0 : 1.0);
  float u = fract(vUV.x + turnBy), cells = u * 26.0;
  a = ink(up - 0.03, 0.03) + ink(up - 0.3, 0.012) + ink(up - 0.62, 0.014) + ink(up - 0.97, 0.03);
  a += sign_(vec2(fract(cells) * 1.4 - 0.2, (up - 0.07) / 0.2), floor(cells) + 31.0) * 0.95;
  a += ink(abs(fract(u * 13.0) - 0.5) - 0.48, 0.03) * step(0.3, up) * 0.55;
  a += ink(abs(fract(u * 26.0 + up * 6.0) - 0.5) - 0.46, 0.03) * step(0.62, up) * 0.4;
  a = min(1.0, a) * 0.95 + 0.07 * (1.0 - facing);
  a *= step(up, open * 1.02) * (1.0 - gone) * (0.55 + 0.45 * step(0.0, dot(vNormalW, v)));
  c = mix(color, vec3(1.0, 0.9, 0.75), clamp(a, 0.0, 1.0) * 0.4 + gone);
#endif
#ifdef PANE
  float edge = step(min(min(vUV.x, vUV.y), 1.0 - vUV.x - vUV.y), 0.05);
  float glare = step(0.6, fract(vUV.x * 1.3 + vUV.y * 0.8 + facing * 2.4));
  a = (0.16 + 0.5 * glare * facing + edge * 0.85) * smoothstep(1.0, 0.6, k);
  c = mix(color, vec3(1.0), max(edge, glare * 0.7)); light = 0.6;
#endif
#ifdef PILLAR
  float up = vUV.y;
  float rush = n(vec2(vUV.x * 14.0 + up * 3.0 + time * 1.4, up * 3.0 - time * 5.5)) * 0.65 + n(vec2(vUV.x * 30.0 - time, up * 9.0 - time * 8.0)) * 0.35;
  a = smoothstep(0.32, 0.78, rush) * smoothstep(0.02, 0.45, facing) * smoothstep(1.0, 0.45, up) * smoothstep(0.0, 0.04, up) * (1.0 - k * k);
  a *= 0.8 * smoothstep(1.5, 9.0, distance(cameraPos, vWorld)); // never blinds someone standing in it
  c = mix(c, vec3(1.0), smoothstep(0.62, 0.9, rush) * 0.6);
#endif
  a = clamp(a, 0.0, 1.0) * amount;
  if (a < 0.004) discard;
  if (linearOut > 0.5) c = pow(max(c, vec3(0.0)), vec3(2.2));
  gl_FragColor = vec4(c * a, a * (1.0 - light));
}`;

/** The crescent a blade leaves: a flat arc around the origin, open toward +z. */
function crescent(scene: Scene): Mesh {
  const steps = 26, inner = 0.42, half = 1.95;
  const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, a = -half + u * half * 2;
    for (const [v, r] of [[0, inner], [0.5, (inner + 1) / 2], [1, 1]]) {
      positions.push(Math.sin(a) * r, 0, Math.cos(a) * r); uvs.push(u, v); normals.push(0, 1, 0);
    }
    if (i < steps) for (let j = 0; j < 2; j++) { const o = i * 3 + j; indices.push(o, o + 1, o + 3, o + 1, o + 4, o + 3); }
  }
  const mesh = new Mesh("fx-slash", scene), data = new VertexData();
  data.positions = positions; data.uvs = uvs; data.normals = normals; data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}

/** A breaking wave facing +z: two units wide, one high, its lip curling over. */
function breaker(scene: Scene): Mesh {
  const across = 20, up = 9, positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= across; i++) for (let j = 0; j <= up; j++) {
    const u = i / across, v = j / up, x = u * 2 - 1, a = v * 2.15, tall = 1 - 0.45 * x * x;
    positions.push(x, Math.sin(a) * tall, (1 - Math.cos(a)) * 0.34 * tall - 0.35 * x * x);
    uvs.push(u, v); normals.push(0, 0, 1);
    if (i < across && j < up) { const o = i * (up + 1) + j; indices.push(o, o + 1, o + up + 1, o + 1, o + up + 2, o + up + 1); }
  }
  const mesh = new Mesh("fx-swell", scene), data = new VertexData();
  data.positions = positions; data.uvs = uvs; data.normals = normals; data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}

/** A square two wide and one high, standing on its lower edge. */
function standing(scene: Scene): Mesh {
  const mesh = new Mesh("fx-flame", scene), data = new VertexData();
  data.positions = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]; data.uvs = [0, 0, 1, 0, 1, 1, 0, 1]; data.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]; data.indices = [0, 1, 2, 0, 2, 3];
  data.applyToMesh(mesh);
  return mesh;
}
/** A three-cornered splinter. */
function splinter(scene: Scene): Mesh {
  const mesh = new Mesh("fx-pane", scene), data = new VertexData();
  data.positions = [-0.5, -0.7, 0, 0.62, -0.25, 0, -0.1, 1, 0]; data.uvs = [0, 0, 1, 0, 0, 1]; data.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]; data.indices = [0, 1, 2];
  data.applyToMesh(mesh);
  return mesh;
}

/** A tapering shape turned round the y axis, `[radius, height]` from the foot up (or along +z with lie). */
function turnedShape(name: string, profile: Array<[number, number]>, sides: number, scene: Scene, lie = false): Mesh {
  const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [], w = sides + 1;
  profile.forEach(([r, y], j) => {
    const [r0, y0] = profile[Math.max(0, j - 1)], [r1, y1] = profile[Math.min(profile.length - 1, j + 1)], l = Math.hypot(r1 - r0, y1 - y0) || 1;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), out = (y1 - y0) / l, up = -(r1 - r0) / l;
      if (lie) { positions.push(s * r, c * r, y); normals.push(s * out, c * out, up); }
      else { positions.push(s * r, y, c * r); normals.push(s * out, up, c * out); }
      uvs.push(i / sides, j / (profile.length - 1));
      if (i < sides && j < profile.length - 1) { const o = j * w + i; indices.push(o, o + 1, o + w, o + 1, o + w + 1, o + w); }
    }
  });
  const mesh = new Mesh(name, scene), data = new VertexData();
  data.positions = positions; data.uvs = uvs; data.normals = normals; data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}
/** A long tapering tail, a shaft, a flared head and a point: one unit from end to end, held at the middle. */
const SPEAR: Array<[number, number]> = [[0, -0.5], [0.012, -0.3], [0.018, 0.05], [0.02, 0.2], [0.062, 0.235], [0.05, 0.28], [0.03, 0.38], [0, 0.5]];
/** The column of a verdict: a wide foot, a waist, and a head that opens out. */
const COLUMN: Array<[number, number]> = [[1.25, 0], [0.92, 0.05], [0.74, 0.14], [0.66, 0.35], [0.7, 0.6], [0.86, 0.82], [1.15, 1]];
const BELL: Array<[number, number]> = [[1, 0], [0.86, 0.12], [0.72, 0.3], [0.62, 0.55], [0.46, 0.8], [0.16, 1]];
const FUNNEL: Array<[number, number]> = Array.from({ length: 13 }, (_, i) => [0.3 + 0.7 * (i / 12) ** 1.6, i / 12]);

export interface ShapeFx {
  mesh: Mesh; material: ShaderMaterial; shape: FxShape;
  t: number; life: number;
  /** Runs each frame with progress 0–1. */
  step: ((k: number, dt: number) => void) | null;
}

export interface ShapeOptions { hex: string; life: number; power?: number; step?: (k: number, dt: number) => void }

/** Pools the light shapes, so a busy fight allocates nothing after the first few seconds. */
export class ShapePool {
  private templates = new Map<FxShape, Mesh>();
  private idle = new Map<FxShape, ShapeFx[]>();
  private live: ShapeFx[] = [];
  private time = 0;

  constructor(private scene: Scene, private graded: boolean) {}

  private template(shape: FxShape): Mesh {
    let t = this.templates.get(shape);
    if (!t) {
      const s = this.scene;
      t = shape === "slash" ? crescent(s)
        : shape === "swell" ? breaker(s)
        : shape === "burst" || shape === "corona" ? CreatePlane(`fx-${shape}`, { size: 2 }, s)
        : shape === "cut" ? CreatePlane("fx-cut", { width: 2, height: 1 }, s)
        : shape === "flame" ? standing(s)
        : shape === "pane" ? splinter(s)
        : shape === "column" ? turnedShape("fx-column", COLUMN, 22, s)
        : shape === "bell" ? turnedShape("fx-bell", BELL, 26, s)
        : shape === "star" || shape === "sun" || shape === "blast" ? CreateSphere(`fx-${shape}`, { diameter: 2, segments: shape === "star" ? 10 : 18 }, s)
        : shape === "spear" ? turnedShape("fx-spear", SPEAR, 8, s, true)
        : shape === "funnel" ? turnedShape("fx-funnel", FUNNEL, 28, s)
        : shape === "orb" ? CreateSphere("fx-orb", { diameter: 2, segments: 16 }, s)
        : shape === "dome" ? CreateSphere("fx-dome", { diameter: 2, segments: 20 }, s)
        : shape === "pillar" ? CreateCylinder("fx-pillar", { height: 1, diameterTop: 2.5, diameterBottom: 1.8, tessellation: 20, cap: Mesh.NO_CAP }, s)
        : CreateGround(`fx-${shape}`, { width: 2, height: 2 }, s);
      t.setEnabled(false);
      this.templates.set(shape, t);
    }
    return t;
  }

  spawn(shape: FxShape, x: number, y: number, z: number, o: ShapeOptions): ShapeFx {
    let fx = this.idle.get(shape)?.pop();
    if (!fx) {
      const mesh = this.template(shape).clone(`fx-${shape}`, null, true)!;
      const material = new ShaderMaterial(`fx-${shape}`, this.scene, { vertex: "fxShape", fragment: "fxShape" }, {
        attributes: ["position", "normal", "uv"],
        uniforms: ["world", "viewProjection", "cameraPos", "color", "k", "time", "power", "linearOut", "amount"],
        defines: [`#define ${shape.toUpperCase()}`], needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
      material.backFaceCulling = false;
      // Blended meshes never write depth unless told to, and then half of a ball shows its far wall over its near one.
      material.disableDepthWrite = !SOLID.has(shape);
      material.forceDepthWrite = SOLID.has(shape);
      material.setFloat("linearOut", this.graded ? 1 : 0);
      // Marks on the ground sit just above it, whatever its bumps.
      if (FLAT.has(shape)) material.zOffset = -6;
      if (shape === "burst" || shape === "corona") mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      if (shape === "flame") mesh.billboardMode = Mesh.BILLBOARDMODE_Y;
      mesh.material = material;
      mesh.isPickable = false;
      fx = { mesh, material, shape, t: 0, life: 1, step: null };
    }
    fx.mesh.setEnabled(true);
    fx.mesh.position.set(x, y, z);
    fx.mesh.rotation.set(0, 0, 0);
    fx.mesh.scaling.set(1, 1, 1);
    fx.t = 0; fx.life = o.life; fx.step = o.step ?? null;
    fx.material.setColor3("color", Color3.FromHexString(o.hex));
    fx.material.setFloat("power", o.power ?? 1);
    fx.material.setFloat("k", 0);
    fx.material.setFloat("amount", 1);
    fx.material.setFloat("time", this.time);
    fx.step?.(0, 0);
    this.live.push(fx);
    return fx;
  }

  /**
   * Draw one of each shape out of sight, so the first big blow doesn't stutter:
   * graphics drivers finish preparing a shader only when something uses it.
   */
  warm() {
    for (const shape of SHAPES) {
      this.spawn(shape, 0, -500, 0, { hex: "#ffffff", life: 0.5 }).mesh.alwaysSelectAsActiveMesh = true;
    }
  }

  /** End a shape early (it goes back to the pool on the next update). */
  stop(fx: ShapeFx) { fx.life = 0; }

  update(dt: number, camera: Vector3) {
    this.time = (this.time + dt) % 600;
    for (let i = 0; i < this.live.length; i++) {
      const fx = this.live[i];
      fx.t += dt;
      if (fx.t >= fx.life) {
        fx.mesh.setEnabled(false);
        const list = this.idle.get(fx.shape);
        if (list) list.push(fx); else this.idle.set(fx.shape, [fx]);
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        i--;
        continue;
      }
      const k = Number.isFinite(fx.life) ? fx.t / fx.life : 0;
      fx.step?.(k, dt);
      fx.material.setFloat("k", k);
      fx.material.setFloat("time", this.time);
      fx.material.setVector3("cameraPos", camera);
    }
  }

  clear() { for (const fx of this.live) fx.life = 0; }
}
