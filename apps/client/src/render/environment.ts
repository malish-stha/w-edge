import type { Scene } from "@babylonjs/core/scene.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder.js";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { ISLES, RIM_Z, SEA_LEVEL, isleRadius, type World } from "@worlds-edge/shared";
import type { Daylight } from "./daylight.ts";

/** Same haze for the custom shaders and the scene's standard materials. */
export const FOG_DENSITY = 1 / 1500;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Baked face brightness: sunlit top, two lit sides, two shaded sides, dark bottom.
const FACES: { shade: number; corners: number[][] }[] = [
  { shade: 1.0, corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] }, // top
  { shade: 0.5, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] }, // bottom
  { shade: 0.88, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] }, // +z
  { shade: 0.7, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] }, // -z
  { shade: 0.8, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] }, // +x
  { shade: 0.64, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] }, // -x
];

/** The whole static world as one merged mesh with baked flat shading. */
export function buildWorldMesh(scene: Scene, world: World): Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let seed = 1;
  const jitter = () => {
    seed = (seed * 16807) % 2147483647;
    return 0.95 + (seed / 2147483647) * 0.1;
  };

  for (const b of world.boxes) {
    // Colliders and skinned blocks are drawn with pack models (render/dressing.ts), never as boxes.
    if (b.hidden) continue;
    const [r, g, bl] = hexToRgb(b.color);
    const vary = jitter(); // painted colour variation per block
    const glow = b.tag === "beacon" || b.tag === "shrine" || b.tag === "gate" ? 1.25 : 1;
    const xs = [b.minX, b.maxX], ys = [b.minY, b.maxY], zs = [b.minZ, b.maxZ];
    for (const face of FACES) {
      const base = positions.length / 3;
      for (const [cx, cy, cz] of face.corners) {
        positions.push(xs[cx], ys[cy], zs[cz]);
        const k = face.shade * vary * glow;
        colors.push(Math.min(1, r * k), Math.min(1, g * k), Math.min(1, bl * k), 1);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const mesh = new Mesh("world", scene);
  // Everything in the world is drawn with pack models; boxes only show if one is left visible.
  if (!positions.length) {
    mesh.setEnabled(false);
    return mesh;
  }
  const data = new VertexData();
  data.positions = positions;
  data.colors = colors;
  data.indices = indices;
  data.applyToMesh(mesh, false);

  const mat = new ShaderMaterial("worldMat", scene, { vertex: "world", fragment: "world" }, {
    attributes: ["position", "color"],
    uniforms: ["worldViewProjection", "cameraPos", "fogColor", "glowColor", "sunDir", "fogDensity", "linearOut"],
  });
  mat.backFaceCulling = false;
  mat.setFloat("fogDensity", FOG_DENSITY);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}

export interface Environment {
  /** `world` is the current static world mesh (overworld or dungeon arena). */
  update(cameraPos: Vector3, timeSeconds: number, world: Mesh): void;
  /** Surf and shallows around the overworld's islands (off in dungeon arenas). */
  setCoasts(on: boolean): void;
}

/** Rings of the sea's grid: dense around the camera, reaching the horizon. */
function buildOceanGrid(scene: Scene, rings: number, segments: number): Mesh {
  const positions: number[] = [0, 0, 0], indices: number[] = [];
  const inner = 1.2, outer = 3000;
  for (let r = 0; r < rings; r++) {
    const radius = inner * (outer / inner) ** (r / (rings - 1));
    for (let s = 0; s < segments; s++) {
      const a = ((s + (r % 2) * 0.5) / segments) * Math.PI * 2;
      positions.push(Math.sin(a) * radius, 0, Math.cos(a) * radius);
    }
  }
  const at = (r: number, s: number) => 1 + r * segments + (s % segments);
  for (let s = 0; s < segments; s++) indices.push(0, at(0, s), at(0, s + 1));
  for (let r = 0; r + 1 < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = at(r, s), b = at(r, s + 1), c = at(r + 1, s), d = at(r + 1, s + 1);
      if (r % 2) indices.push(a, c, b, b, c, d); else indices.push(a, c, d, a, d, b);
    }
  }
  const mesh = new Mesh("ocean", scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}

/** Sky dome, ocean that follows the camera, and the waterfall curtain at the rim. */
export function buildEnvironment(scene: Scene, day: Daylight, detail: { rings: number; segments: number; clouds: boolean; octaves: number; graded: boolean }): Environment {
  const COMMON = ["fogColor", "glowColor", "sunDir", "fogDensity", "linearOut"];
  const octaves = `#define OCTAVES ${detail.octaves}`;

  // Sky.
  const sky = CreateSphere("sky", { diameter: 9000, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
  const skyMat = new ShaderMaterial("skyMat", scene, { vertex: "sky", fragment: "sky" }, {
    attributes: ["position"],
    uniforms: ["worldViewProjection", ...COMMON, "zenithColor", "sunColor", "cloudLit", "cloudShade", "time", "stars", "night", "cover"],
    defines: detail.clouds ? [octaves, "#define CLOUDS"] : [octaves],
  });
  skyMat.disableDepthWrite = true;
  sky.material = skyMat;
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.renderingGroupId = 0;

  const ocean = buildOceanGrid(scene, detail.rings, detail.segments);
  const oceanMat = new ShaderMaterial("oceanMat", scene, { vertex: "ocean", fragment: "ocean" }, {
    attributes: ["position"],
    uniforms: ["world", "viewProjection", "time", "cameraPos", "rimZ", ...COMMON, "isles", "coasts", "zenithColor", "sunColor", "deepColor", "shallowColor", "foamColor", "sunPower"],
    defines: [`#define ISLE_COUNT ${ISLES.length}`, octaves],
  });
  oceanMat.setFloat("rimZ", RIM_Z);
  oceanMat.setArray4("isles", ISLES.flatMap((isle, i) => [isle.x, isle.z, isleRadius(i), i * 1.7 + 0.3]));
  oceanMat.setFloat("coasts", 1);
  oceanMat.backFaceCulling = false;
  ocean.material = oceanMat;
  ocean.position.y = SEA_LEVEL;
  ocean.isPickable = false;
  ocean.alwaysSelectAsActiveMesh = true;

  // Waterfall curtain where the ocean spills over the World's Edge.
  const fall = CreatePlane("waterfall", { width: 6000, height: 300, sideOrientation: Mesh.DOUBLESIDE }, scene);
  fall.position.set(0, SEA_LEVEL - 150, RIM_Z);
  const fallMat = new ShaderMaterial("fallMat", scene, { vertex: "waterfall", fragment: "waterfall" }, {
    attributes: ["position", "uv"],
    uniforms: ["world", "viewProjection", "time", "cameraPos", ...COMMON, "shallowColor", "foamColor"],
    defines: [octaves],
    needAlphaBlending: true,
  });
  fallMat.backFaceCulling = false;
  fall.material = fallMat;
  fall.isPickable = false;
  fall.freezeWorldMatrix();

  const foam = new Color3();
  for (const m of [skyMat, oceanMat, fallMat]) {
    m.setFloat("fogDensity", FOG_DENSITY);
    m.setFloat("linearOut", detail.graded ? 1 : 0);
  }
  return {
    setCoasts(on) {
      oceanMat.setFloat("coasts", on ? 1 : 0);
    },
    update(cameraPos, t, world) {
      ocean.position.x = cameraPos.x;
      ocean.position.z = cameraPos.z;
      // Foam is white, tinted by whatever light there is.
      Color3.LerpToRef(day.cloudLit, Color3.White(), 0.45 * (1 - day.night), foam);
      const worldMat = world.material as ShaderMaterial | null;
      for (const m of [skyMat, oceanMat, fallMat, worldMat]) {
        if (!m) continue;
        m.setColor3("fogColor", day.horizon);
        m.setColor3("glowColor", day.glow);
        m.setVector3("sunDir", day.sunDir);
        m.setFloat("time", t);
        m.setVector3("cameraPos", cameraPos);
        m.setColor3("zenithColor", day.zenith);
        m.setColor3("sunColor", day.sunColor);
        m.setColor3("deepColor", day.deep);
        m.setColor3("shallowColor", day.shallow);
        m.setColor3("foamColor", foam);
      }
      if (worldMat) worldMat.setFloat("linearOut", detail.graded ? 1 : 0);
      skyMat.setColor3("cloudLit", day.cloudLit);
      skyMat.setColor3("cloudShade", day.cloudShade);
      skyMat.setFloat("stars", day.stars);
      skyMat.setFloat("night", day.night);
      skyMat.setFloat("cover", day.cover);
      oceanMat.setFloat("sunPower", 1 - day.night * 0.45);
    },
  };
}
