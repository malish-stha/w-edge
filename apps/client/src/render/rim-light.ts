import type { Scene } from "@babylonjs/core/scene.js";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine.js";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
import type { SubMesh } from "@babylonjs/core/Meshes/subMesh.js";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer.js";
import type { Material } from "@babylonjs/core/Materials/material.js";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines.js";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase.js";
import { RegisterMaterialPlugin } from "@babylonjs/core/Materials/materialPluginManager.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { PBRBaseMaterial } from "@babylonjs/core/Materials/PBR/pbrBaseMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Daylight } from "./daylight.ts";

/** Values every lit surface shares, refreshed once a frame. */
const shared = { sunDir: new Vector3(0, 1, 0), rim: new Color3(0.4, 0.45, 0.5), glow: new Color3(1, 0.9, 0.7), sky: new Color3(0.5, 0.7, 0.9), ground: new Color3(0.3, 0.3, 0.3), wetline: 0 };

export function updateRimLight(day: Daylight) {
  shared.sunDir.copyFrom(day.sunDir);
  // Edges catch the sky, warmed by the sun.
  Color3.LerpToRef(day.skyColor, day.glow, 0.4, shared.rim);
  shared.rim.scaleToRef(0.42 - day.night * 0.1, shared.rim);
  shared.glow.copyFrom(day.glow);
  shared.sky.copyFrom(day.horizon); shared.ground.copyFrom(day.groundColor);
  // Spray keeps rock wet a little way up from the sea; in the storm everything is.
  shared.wetline = day.mood === "storm" ? 90 : 3.2;
}

/**
 * What every lit material shares: a soft rim light, so characters, monsters and
 * trees stand out from what's behind them, and haze that glows toward the sun,
 * so distant islands melt into the light. Then what each is made of: polished
 * but scuffed metal that mirrors the sky, cloth with a soft bloom at its edges
 * and no shine, leather with a dull one, and rock that's dark and glossy where
 * it's wet. All worked out from the shapes: no textures, and no extra draws.
 */
class RimLight extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "RimLight", 210, { RIMLIGHT: false, SURFACES: false, STONE: false });
    this._enable(true);
  }
  getClassName() { return "RimLight"; }
  isCompatible() { return true; }
  prepareDefinesBeforeAttributes(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh) {
    (defines as unknown as Record<string, boolean>).SURFACES = mesh.isVerticesDataPresent("surface");
    (defines as unknown as Record<string, boolean>).STONE = !!this._material.metadata?.stone;
  }
  getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (mesh.isVerticesDataPresent("surface")) attributes.push("surface");
  }
  prepareDefines(defines: MaterialDefines) {
    // Unlit effects (glows, water, spells) keep their own look.
    const m = this._material as StandardMaterial;
    (defines as unknown as Record<string, boolean>).RIMLIGHT = m.alpha >= 1 && !(m.emissiveColor && m.emissiveColor.r + m.emissiveColor.g + m.emissiveColor.b > 1.2);
  }
  getUniforms() {
    return {
      ubo: [{ name: "rimSunDir", size: 3, type: "vec3" }, { name: "rimColor", size: 3, type: "vec3" }, { name: "rimGlow", size: 3, type: "vec3" }, { name: "rimSky", size: 3, type: "vec3" }, { name: "rimGround", size: 4, type: "vec4" }],
      fragment: "#ifdef RIMLIGHT\nuniform vec3 rimSunDir; uniform vec3 rimColor; uniform vec3 rimGlow; uniform vec3 rimSky; uniform vec4 rimGround;\n#endif",
    };
  }
  bindForSubMesh(buffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine, _subMesh: SubMesh) {
    buffer.updateVector3("rimSunDir", shared.sunDir);
    buffer.updateColor3("rimColor", shared.rim);
    buffer.updateColor3("rimGlow", shared.glow);
    buffer.updateColor3("rimSky", shared.sky);
    buffer.updateFloat4("rimGround", shared.ground.r, shared.ground.g, shared.ground.b, shared.wetline);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") return {
      CUSTOM_VERTEX_DEFINITIONS: "#ifdef SURFACES\nattribute vec2 surface; varying vec2 vSurface;\n#endif",
      CUSTOM_VERTEX_MAIN_END: "#ifdef SURFACES\nvSurface = surface;\n#endif",
    };
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: /* glsl */ `
#ifdef SURFACES
varying vec2 vSurface;
#endif
#ifdef STONE
float wetHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float wetNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wetHash(i), wetHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(wetHash(i + vec3(0.0, 1.0, 0.0)), wetHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(wetHash(i + vec3(0.0, 0.0, 1.0)), wetHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(wetHash(i + vec3(0.0, 1.0, 1.0)), wetHash(i + vec3(1.0)), f.x), f.y), f.z); }
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: /* glsl */ `
#ifdef RIMLIGHT
#ifdef PBR
#define RIM_OUT finalColor
#else
#define RIM_OUT color
#endif
  {
    // Work in display colours, whether or not a grading pass follows.
    vec3 lit = RIM_OUT.rgb;
#ifdef IMAGEPROCESSINGPOSTPROCESS
    lit = pow(max(lit, vec3(0.0)), vec3(1.0 / 2.2));
#endif
    // The packs' textures are deep and heavily saturated: open up the shadows a little.
    lit = pow(max(lit, vec3(0.0)), vec3(0.80));
    lit = mix(vec3(dot(lit, vec3(0.3, 0.59, 0.11))), lit, 0.86);
    vec3 rimV = normalize(vEyePosition.xyz - vPositionW);
    float rimDist = distance(vEyePosition.xyz, vPositionW);
#if defined(NORMAL) && (defined(SURFACES) || defined(STONE))
    vec3 facing = normalize(normalW); if (dot(facing, rimV) < 0.0) facing = -facing;
    vec3 mirror = reflect(-rimV, facing);
    float grazing = 1.0 - clamp(dot(facing, rimV), 0.0, 1.0), sunSpot = max(dot(mirror, rimSunDir), 0.0);
    // What it would mirror: sky above, a dark band at the horizon, the ground below.
    vec3 around = mix(rimGround.rgb * 0.55, rimSky * 1.12, smoothstep(-0.12, 0.42, mirror.y));
    around = mix(around, rimGlow, 0.35 * smoothstep(0.2, 1.0, sunSpot));
#ifdef SURFACES
    float kind = floor(vSurface.x + 0.5), worn = clamp(vSurface.y, 0.0, 1.0);
    if (kind == 1.0) {
      float polish = 1.0 - worn * 0.75;
      // Dark where it mirrors the ground, light where it mirrors the sky, with a hard line between.
      float up = smoothstep(-0.30, 0.05, mirror.y) * 0.45 + smoothstep(0.25, 0.75, mirror.y) * 0.55;
      vec3 metal = lit * mix(vec3(0.30, 0.31, 0.36), vec3(0.90, 0.93, 0.98), up);
      vec3 dull = lit * mix(vec3(0.72), vec3(0.58, 0.51, 0.45), worn);
      lit = mix(dull, metal, 0.35 + 0.55 * polish);
      lit += rimGlow * pow(sunSpot, 42.0) * 0.55 * polish;
      // Edges rubbed bright.
      lit += lit * pow(grazing, 3.0) * 0.35;
    } else if (kind == 2.0) {
      // Light catches the nap: brightest where you look along it.
      lit *= 0.93 - worn * 0.10;
      lit += (lit * 0.36 + rimSky * 0.05) * pow(grazing, 1.8);
    } else if (kind == 3.0) {
      lit *= 0.94 - worn * 0.12;
      lit += rimGlow * pow(sunSpot, 9.0) * 0.16 * (1.0 - worn * 0.6);
    }
#endif
#ifdef STONE
    float patchy = wetNoise(vPositionW * 0.55) * 0.65 + wetNoise(vPositionW * vec3(1.9, 0.5, 1.9)) * 0.35;
    float wet = smoothstep(rimGround.w + 2.5, rimGround.w - 1.5, vPositionW.y + (patchy - 0.5) * 3.0);
    wet *= smoothstep(140.0, 60.0, rimDist);
    if (wet > 0.01) {
      // Water runs down in streaks and lies on the ledges.
      float film = wet * smoothstep(0.38, 0.62, patchy + max(facing.y, 0.0) * 0.18);
      lit *= mix(vec3(1.0), vec3(0.66, 0.70, 0.75), wet * 0.6 + film * 0.4);
      lit += around * film * (0.13 + 0.6 * pow(grazing, 3.0));
      lit += rimGlow * pow(sunSpot, 26.0) * film * 0.5;
    }
#endif
#endif
#ifdef NORMAL
    float edge = pow(1.0 - clamp(abs(dot(normalize(normalW), rimV)), 0.0, 1.0), 3.0);
    float upward = 0.45 + 0.55 * clamp(normalW.y * 0.5 + 0.5, 0.0, 1.0);
    lit += rimColor * edge * upward * smoothstep(260.0, 20.0, rimDist) * (0.35 + lit);
#endif
    float sunward = pow(max(dot(-rimV, rimSunDir), 0.0), 6.0);
    float haze = clamp(1.0 - exp(-pow(rimDist / 1300.0, 2.0)), 0.0, 1.0);
    lit = mix(lit, rimGlow, haze * sunward * 0.55);
#ifdef IMAGEPROCESSINGPOSTPROCESS
    lit = pow(lit, vec3(2.2));
#endif
    RIM_OUT.rgb = lit;
  }
#endif`,
    };
  }
}

let registered = false;
/** Call once, before any material is created. */
export function installRimLight() {
  if (registered) return;
  registered = true;
  RegisterMaterialPlugin("RimLight", (material) => (material instanceof StandardMaterial || material instanceof PBRBaseMaterial ? new RimLight(material) : null));
}
