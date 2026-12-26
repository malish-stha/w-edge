import { Effect } from "@babylonjs/core/Materials/effect.js";

/**
 * Hand-written shaders for the sky, sea, waterfall, clouds and world mesh.
 * They all take their colours from the world clock (render/daylight.ts).
 */

/** Fog that glows toward the sun, and the final colour-space step shared by every shader here. */
const COMMON = /* glsl */ `
uniform vec3 fogColor;
uniform vec3 glowColor;
uniform vec3 sunDir;
uniform float fogDensity;
/** 1 when a grading pass follows (it expects linear light). */
uniform float linearOut;
vec3 applyFog(vec3 color, float dist, vec3 viewDir) {
  float f = clamp(1.0 - exp(-pow(dist * fogDensity, 2.0)), 0.0, 1.0);
  float sunward = pow(max(dot(viewDir, sunDir), 0.0), 6.0);
  return mix(color, mix(fogColor, glowColor, sunward * 0.55), f);
}
vec4 finish(vec3 c, float a) {
  return vec4(linearOut > 0.5 ? pow(max(c, vec3(0.0)), vec3(2.2)) : c, a);
}`;

const NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
/** Value noise with its slope: x = value, yz = gradient. */
vec3 noised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2(k1, k2) + k4 * u.yx));
}
float noise(vec2 p) { return noised(p).x; }
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < OCTAVES; i++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    a *= 0.5;
  }
  return v;
}`;

Effect.ShadersStore["worldVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec4 color;
uniform mat4 worldViewProjection;
varying vec4 vColor;
varying vec3 vWorld;
void main() {
  gl_Position = worldViewProjection * vec4(position, 1.0);
  vColor = color;
  vWorld = position;
}`;

Effect.ShadersStore["worldFragmentShader"] = /* glsl */ `
precision highp float;
varying vec4 vColor;
varying vec3 vWorld;
uniform vec3 cameraPos;
${COMMON}
void main() {
  // Slightly darken surfaces near the waterline so islands sit in the sea.
  vec3 c = vColor.rgb * mix(0.78, 1.0, smoothstep(-2.0, 3.0, vWorld.y));
  vec3 d = vWorld - cameraPos;
  gl_FragColor = finish(applyFog(c, length(d), normalize(d)), 1.0);
}`;

/** The swell, shared by the vertex shader (height) and fragment shader (slope). */
const SWELL = /* glsl */ `
// x = height, yz = slope
vec3 swell(vec2 p, float t) {
  vec3 w = vec3(0.0);
  vec2 d; float k, ph;
  d = vec2(0.80, 0.60);  k = 0.085; ph = dot(p, d) * k + t * 0.85; w += vec3(sin(ph), d * k * cos(ph)) * 0.42;
  d = vec2(-0.45, 0.89); k = 0.140; ph = dot(p, d) * k + t * 1.15; w += vec3(sin(ph), d * k * cos(ph)) * 0.24;
  d = vec2(0.98, -0.20); k = 0.230; ph = dot(p, d) * k + t * 1.50; w += vec3(sin(ph), d * k * cos(ph)) * 0.13;
  d = vec2(-0.75, -0.66); k = 0.390; ph = dot(p, d) * k + t * 1.95; w += vec3(sin(ph), d * k * cos(ph)) * 0.07;
  return w;
}`;

Effect.ShadersStore["oceanVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
varying vec3 vWorld;
${SWELL}
void main() {
  vec4 wp = world * vec4(position, 1.0);
  // Waves flatten out where the grid gets too coarse to carry them.
  wp.y += (swell(wp.xz, time).x - 0.25) * 0.55 * smoothstep(420.0, 60.0, length(position.xz));
  vWorld = wp.xyz;
  gl_Position = viewProjection * wp;
}`;

Effect.ShadersStore["oceanFragmentShader"] = /* glsl */ `
precision highp float;
uniform vec3 cameraPos;
uniform float rimZ;
uniform float time;
uniform vec3 zenithColor;
uniform vec3 sunColor;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 foamColor;
uniform float sunPower;
/** Island outlines (x, z, radius, wobble seed), matching the terrain's hex outlines. */
uniform vec4 isles[ISLE_COUNT];
/** 1 in the overworld (coasts, harbour), 0 in dungeon arenas. */
uniform float coasts;
varying vec3 vWorld;
${COMMON}
${NOISE}
${SWELL}

float wobble(float a, float seed) {
  return 1.0 + 0.07 * sin(a * 3.0 + seed) + 0.05 * sin(a * 5.0 + seed * 2.3) + 0.03 * sin(a * 9.0 + seed * 4.1);
}

/** Metres from the nearest coast (negative inside land). */
float coastDistance(vec2 p) {
  float d = 1e4;
  for (int i = 0; i < ISLE_COUNT; i++) {
    vec2 q = p - isles[i].xy;
    float r = isles[i].z * wobble(atan(q.y, q.x), isles[i].w);
    d = min(d, length(q) - r);
  }
  // First Harbour: a rounded square island with the dock shelf on its south side.
  vec2 h = abs(p) / vec2(118.0, 102.0);
  float f = pow(pow(h.x, 2.4) + pow(h.y, 2.4), 1.0 / 2.4);
  float hw = pow(wobble(atan(p.y, p.x), 0.7), 1.0 / 2.4);
  d = min(d, (f - hw) * 108.0);
  float shelfHalf = 86.0 - 28.0 * pow(clamp((p.y - 86.0) / 40.0, 0.0, 1.0), 2.0);
  vec2 s = vec2(abs(p.x) - shelfHalf, max(86.0 - p.y, p.y - 126.0));
  d = min(d, length(max(s, 0.0)) + min(max(s.x, s.y), 0.0));
  return d;
}

void main() {
  if (vWorld.z < rimZ) discard;
  vec2 p = vWorld.xz;
  vec3 toPoint = vWorld - cameraPos;
  float dist = length(toPoint);
  vec3 v = -toPoint / dist;
  float near = smoothstep(560.0, 40.0, dist);

  // Swell plus two drifting layers of chop; detail fades with distance so it never shimmers.
  vec3 w = swell(p, time);
  vec3 n1 = noised(p * 0.32 + vec2(time * 0.55, time * 0.38));
  vec3 n2 = noised(p * 0.95 - vec2(time * 0.8, -time * 0.5));
  vec2 slope = w.yz * mix(0.35, 1.0, near) + (n1.yz * 0.11 + n2.yz * 0.09 * near) * mix(0.35, 1.0, near);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  // Broad patches of lighter and darker water.
  float patchy = noise(p * 0.006 + time * 0.01) * 0.6 + noise(p * 0.021) * 0.4;
  vec3 c = mix(deepColor * 0.82, mix(deepColor, shallowColor, 0.38), patchy);
  // Light shining through the crests.
  float crest = smoothstep(0.1, 0.85, w.x);
  c += shallowColor * crest * 0.16 * (0.4 + sunPower) * near;

  float foam = 0.0;
  float bubbles = n2.x * 0.6 + noise(p * 2.3 + time * 0.4) * 0.4;
  if (coasts > 0.5) {
    float d = coastDistance(p);
    float shallow = smoothstep(46.0, 1.0, d);
    c = mix(c, shallowColor, shallow * 0.82);
    // Sandbars and light caustics in the shallows.
    float caustic = pow(1.0 - abs(noise(p * 0.7 + time * 0.35) - noise(p * 0.7 - time * 0.3 + 9.0)), 9.0);
    c += vec3(0.5, 0.62, 0.5) * caustic * shallow * 0.3 * near * sunPower;
    // Lines of surf roll in and break up into froth.
    float wander = noise(p * 0.06) * 5.0;
    float roll = fract((d + wander) * 0.085 + time * 0.11);
    float line = smoothstep(0.0, 0.08, roll) * smoothstep(0.42, 0.1, roll);
    foam = line * smoothstep(26.0, 3.0, d) * smoothstep(0.28, 0.62, bubbles + 0.25 * smoothstep(12.0, 0.0, d));
    foam = max(foam, smoothstep(3.2, 0.2, d + (bubbles - 0.5) * 2.5));
  }
  // White horses out at sea.
  foam = max(foam, smoothstep(0.42, 0.78, w.x) * smoothstep(0.52, 0.8, bubbles) * 0.55 * near);

  // The sky in the water, stronger at a grazing angle.
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  float sunward = pow(max(dot(normalize(vec3(r.x, r.y * 0.6, r.z)), sunDir), 0.0), 6.0);
  vec3 skyRef = mix(mix(fogColor, glowColor, sunward * 0.6), zenithColor, smoothstep(0.02, 0.55, r.y));
  float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  c = mix(c, skyRef, clamp(fresnel, 0.0, 0.82));

  // A glittering road toward the sun or moon.
  float spec = max(dot(r, sunDir), 0.0);
  float sparkle = pow(spec, 420.0) * 2.6 + pow(spec, 60.0) * 0.32 * smoothstep(0.45, 0.8, n2.x + n1.x * 0.3);
  c += sunColor * sparkle * sunPower;

  // The sea races, brightens and froths as it nears the edge of the world.
  float toRim = smoothstep(170.0, 0.0, vWorld.z - rimZ);
  float rush = noise(vec2(p.x * 0.35, p.y * 0.05 + time * 1.6));
  foam = max(foam, toRim * toRim * smoothstep(0.35, 0.75, rush + toRim * 0.35));
  c = mix(c, foamColor, foam * 0.92);
  gl_FragColor = finish(applyFog(c, dist, -v), 1.0);
}`;

Effect.ShadersStore["waterfallVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec2 vUV;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  vWorld = wp.xyz;
  vUV = uv;
  gl_Position = viewProjection * wp;
}`;

Effect.ShadersStore["waterfallFragmentShader"] = /* glsl */ `
precision highp float;
uniform vec3 cameraPos;
uniform float time;
uniform vec3 shallowColor;
uniform vec3 foamColor;
varying vec3 vWorld;
varying vec2 vUV;
${COMMON}
${NOISE}
void main() {
  // Sheets of falling water: long streaks at two speeds, breaking into spray further down.
  float drop = -vWorld.y;
  float sway = noise(vec2(vWorld.x * 0.02, drop * 0.01 + time * 0.2)) * 6.0;
  float broad = noise(vec2((vWorld.x + sway) * 0.10, vWorld.y * 0.012 + time * 0.42));
  float fine = noise(vec2((vWorld.x + sway) * 0.55, vWorld.y * 0.035 + time * 1.15));
  float hair = noise(vec2(vWorld.x * 1.9, vWorld.y * 0.05 + time * 1.7));
  float streak = broad * 0.45 + fine * 0.35 + hair * 0.2;
  vec3 c = mix(shallowColor * 0.92, foamColor, smoothstep(0.3, 0.72, streak));
  c = mix(c, foamColor, smoothstep(14.0, 0.0, drop) * 0.75);
  float alpha = mix(0.96, 0.0, smoothstep(30.0, 262.0, drop + broad * 60.0));
  vec3 d = vWorld - cameraPos;
  gl_FragColor = finish(applyFog(c, length(d) * 0.6, normalize(d)), alpha);
}`;

/** The Colossus's wave (render/breaker.ts). uv.x climbs from foot to lip; uv.y runs over the lip and down the back. */
Effect.ShadersStore["breakerVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float rise;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUV;
varying float vAlong;
void main() {
  vec3 at = position;
  // The crest runs unevenly along its length and rolls as it comes.
  float up = uv.x, lift = sin(at.x * 0.11 + time * 1.3) * 0.5 + sin(at.x * 0.29 - time * 2.1) * 0.28;
  at.z += lift * (0.6 + up * 1.7) + sin(at.x * 0.045) * 2.2;
  // The lip and the foot stay at the heights the wave really reaches.
  at.y += sin(at.x * 0.5 + time * 3.0) * 0.22 * up * (1.0 - up) * 4.0;
  at.y = mix(-1.5, at.y, rise);
  vec4 wp = world * vec4(at, 1.0);
  vWorld = wp.xyz; vUV = uv; vAlong = position.x;
  vNormalW = mat3(world) * normal;
  gl_Position = viewProjection * wp;
}`;

Effect.ShadersStore["breakerFragmentShader"] = /* glsl */ `
precision highp float;
uniform vec3 cameraPos;
uniform float time;
uniform float rise;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 foamColor;
uniform vec3 sunColor;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUV;
varying float vAlong;
${COMMON}
${NOISE}
void main() {
  vec3 view = vWorld - cameraPos;
  float dist = length(view); view /= dist;
  vec3 n = normalize(vNormalW);
  if (dot(n, view) > 0.0) n = -n;
  float up = clamp(vUV.x, 0.0, 1.0);
  // Water drawn up the face: ribs that lean and climb.
  float pull = fbm(vec2(vAlong * 0.16 + up * 0.8, up * 1.5 - time * 0.9));
  float ribs = noise(vec2(vAlong * 0.75 + pull * 3.0, up * 2.2 - time * 1.6));
  vec3 c = mix(deepColor * 1.15, shallowColor * 1.25, smoothstep(0.05, 0.95, up + (pull - 0.5) * 0.5));
  c *= 0.78 + 0.4 * max(dot(n, sunDir), 0.0) + ribs * 0.16;
#ifdef THROUGH
  // Thin water near the lip lets the light through.
  c += shallowColor * sunColor * smoothstep(0.45, 0.95, up) * (0.35 + 0.5 * pow(max(dot(view, sunDir), 0.0), 3.0));
#endif
  float fres = pow(1.0 - max(dot(n, -view), 0.0), 4.0);
  c = mix(c, glowColor, fres * 0.35);
  float foam = smoothstep(0.80, 0.97, up + (pull - 0.5) * 0.35);
  foam = max(foam, smoothstep(0.2, 0.0, up + (pull - 0.5) * 0.22) * 0.9);
#ifdef FINE
  // Lace torn across the face, stretched the way the water moves.
  vec2 q = vec2(vAlong * 1.7 + pull * 5.0, up * 9.0 - time * 3.0);
  float lace = 1.0 - abs(noise(q) - noise(q * 1.9 + 4.7)) * 5.0;
  foam = max(foam, smoothstep(0.5, 0.95, lace) * (0.25 + 0.5 * up));
#endif
  c = mix(c, foamColor, clamp(foam, 0.0, 1.0));
  // The warning, the same at every quality: the heights to clear.
  float beat = 0.8 + 0.2 * sin(time * 9.0);
  float line = smoothstep(0.045, 0.012, abs(up - 0.015)) + smoothstep(0.03, 0.01, abs(vUV.y - 0.53));
  c = applyFog(c, dist * 0.55, view);
  c = mix(c, vec3(1.0, 0.36, 0.2), clamp(line, 0.0, 1.0) * beat * rise);
  gl_FragColor = finish(c, 1.0);
}`;

Effect.ShadersStore["skyVertexShader"] = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore["skyFragmentShader"] = /* glsl */ `
precision highp float;
uniform vec3 zenithColor;
uniform vec3 sunColor;
uniform vec3 cloudLit;
uniform vec3 cloudShade;
uniform float time;
uniform float stars;
uniform float night;
uniform float cover;
varying vec3 vDir;
${COMMON}
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float sun = max(dot(d, sunDir), 0.0);

  // Horizon to zenith, with light pooling around the sun and along the horizon beneath it.
  vec3 c = mix(fogColor, zenithColor, pow(smoothstep(-0.02, 0.75, h), 0.62));
  float low = exp(-max(h, 0.0) * 5.0);
  c = mix(c, glowColor, pow(sun, 6.0) * 0.55 * (0.3 + 0.7 * low));
  c += glowColor * pow(sun, 48.0) * 0.28;

  // Stars and a pale river of them across the night.
  if (stars > 0.01 && h > 0.0) {
    vec2 sp = d.xz / (h + 0.35) * 42.0;
    vec2 cell = floor(sp);
    float pick = hash21(cell);
    vec2 at = vec2(hash21(cell + 3.1), hash21(cell + 7.7)) * 0.7 + 0.15;
    float twinkle = 0.65 + 0.35 * sin(time * (1.5 + pick * 3.0) + pick * 40.0);
    float star = step(0.72, pick) * smoothstep(0.13, 0.0, length(fract(sp) - at)) * twinkle * (0.35 + 0.65 * fract(pick * 13.0));
    float river = exp(-pow(dot(d, normalize(vec3(0.7, 0.25, -0.5))) * 3.4, 2.0)) * fbm(d.xz * 5.0 + d.y * 3.0);
    c += (vec3(0.85, 0.92, 1.0) * star * 1.2 + vec3(0.32, 0.38, 0.62) * river * 0.55) * stars * smoothstep(0.02, 0.25, h);
  }

  // The disc: a blazing sun by day, a cool moon with dark seas by night.
  float disc = smoothstep(0.99935, 0.9996, sun);
  vec3 discColor = mix(sunColor * 3.2, vec3(0.92, 0.95, 1.05) * (0.78 + 0.22 * noise(d.xy * 90.0)), night);
  float moonDisc = smoothstep(0.9993, 0.99945, sun);
  c = mix(c, discColor, mix(disc, moonDisc, night) * smoothstep(-0.03, 0.02, h));

  // Clouds on a high, curving ceiling, lit from the sun's side.
#ifdef CLOUDS
  if (h > 0.015) {
    vec2 cp = d.xz / (h + 0.16) * 1.15 + vec2(time * 0.0042, time * 0.0025);
    float shape = fbm(cp) * 0.72 + fbm(cp * 2.7 - time * 0.004) * 0.28;
    float edge = 1.0 - cover;
    float density = smoothstep(edge, edge + 0.26, shape);
    if (density > 0.003) {
      // How much cloud lies between here and the sun.
      vec2 toSun = normalize(sunDir.xz - d.xz * 0.6 + 0.0001) * 0.11;
      float thick = smoothstep(edge - 0.04, edge + 0.34, fbm(cp + toSun) * 0.72 + fbm((cp + toSun) * 2.7 - time * 0.004) * 0.28);
      vec3 cloud = mix(cloudLit, cloudShade, clamp(thick * 0.85 + density * 0.15, 0.0, 1.0));
      cloud += sunColor * pow(sun, 7.0) * (1.0 - density) * 0.55; // silver lining
      float fade = smoothstep(0.015, 0.2, h);
      c = mix(c, mix(fogColor, cloud, fade), density * 0.94 * fade);
    }
  }
#endif

  // Below the horizon: haze, so the sea of cloud under the rim has no floor.
  c = mix(c, mix(fogColor, zenithColor, 0.12), smoothstep(0.0, -0.12, h));
  gl_FragColor = finish(c, 1.0);
}`;
