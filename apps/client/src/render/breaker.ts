import type { Scene } from "@babylonjs/core/scene.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { COLOSSUS } from "@worlds-edge/shared";
import type { Daylight } from "./daylight.ts";
import type { Particles } from "./particles.ts";
import { FOG_DENSITY } from "./environment.ts";

export type BreakerQuality = "low" | "medium" | "high";
/**
 * Low drops the fine foam, the light through the crest and most of the spray.
 * What never changes is the warning: the two bright lines a player reads to go
 * over the wave or under it.
 */
const DETAIL = {
  low: { cells: 40, octaves: 1, defines: [] as string[], spray: 3 },
  medium: { cells: 72, octaves: 2, defines: ["#define FINE"], spray: 8 },
  high: { cells: 110, octaves: 3, defines: ["#define FINE", "#define THROUGH"], spray: 14 },
};
const SPAN = 220;
/** The face from foot to lip, over, and down the back: [height 0–1, forward metres]. */
const PROFILE: Array<[number, number]> = [
  [0, 3.6], [0.06, 2.3], [0.16, 1.1], [0.3, 0.2], [0.46, -0.3], [0.62, -0.2], [0.76, 0.5], [0.88, 1.7], [0.96, 3.1], [1, 4.3], [0.93, 4.9],
  [1.01, 3.4], [0.99, 1.6], [0.9, -0.4], [0.72, -2.2], [0.46, -3.6], [0.2, -4.6], [0, -5.2],
];

/** The Colossus's wave: a wall of sea that crosses the arena between the two safe heights. */
export class Breaker {
  private mesh: Mesh;
  private mat: ShaderMaterial;
  private detail: (typeof DETAIL)[BreakerQuality];
  private t = 0;
  private rise = 0;
  private foam = new Color3();

  constructor(scene: Scene, private day: Daylight, private particles: Particles, quality: BreakerQuality) {
    const d = (this.detail = DETAIL[quality]);
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [], normals: number[] = [];
    const w = COLOSSUS.wave, h = w.bandHigh - w.bandLow, rows = PROFILE.length;
    for (let c = 0; c <= d.cells; c++) for (let q = 0; q < rows; q++) {
      const [up, fwd] = PROFILE[q];
      positions.push(-SPAN / 2 + (SPAN * c) / d.cells, w.bandLow + h * up, fwd);
      uvs.push(up, q / (rows - 1));
    }
    for (let c = 0; c < d.cells; c++) for (let q = 0; q + 1 < rows; q++) {
      const a = c * rows + q, b = a + rows;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
    VertexData.ComputeNormals(positions, indices, normals);
    this.mesh = new Mesh("wave", scene);
    const data = new VertexData();
    Object.assign(data, { positions, indices, normals, uvs });
    data.applyToMesh(this.mesh);
    this.mat = new ShaderMaterial("breaker", scene, { vertex: "breaker", fragment: "breaker" }, {
      attributes: ["position", "normal", "uv"],
      uniforms: ["world", "viewProjection", "time", "rise", "cameraPos", "fogColor", "glowColor", "sunDir", "fogDensity", "linearOut", "deepColor", "shallowColor", "foamColor", "sunColor"],
      defines: [`#define OCTAVES ${d.octaves}`, ...d.defines],
    });
    this.mat.backFaceCulling = false;
    this.mat.setFloat("fogDensity", FOG_DENSITY);
    this.mat.setFloat("linearOut", quality === "low" ? 0 : 1);
    this.mesh.material = this.mat;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    // Drawn once out of sight, so the first wave doesn't make the game wait for its shader.
    this.mesh.position.y = -500;
  }

  /** `at` is how far across the arena it is (0–1), or less than 0 when there's no wave. */
  update(at: number, dirX: number, dirZ: number, camera: Vector3, dt: number) {
    this.t += dt;
    const shown = at >= 0;
    if (this.t > 1 || shown) this.mesh.setEnabled(shown);
    // It climbs out of the sea, and sinks back at the far side.
    this.rise = shown ? Math.min(1, at / 0.09, (1 - at) / 0.06) : 0;
    this.bind(camera);
    if (!shown) return;
    const front = -95 + 190 * at;
    this.mesh.position.set(dirX * front, 0, dirZ * front);
    this.mesh.rotation.y = Math.atan2(dirX, dirZ);
    const w = COLOSSUS.wave, lip = w.bandLow + (w.bandHigh - w.bandLow) * this.rise;
    for (let i = 0; i < this.detail.spray; i++) {
      const side = (Math.random() - 0.5) * 130, high = i % 3 !== 0;
      this.particles.burst({
        x: dirX * (front + (high ? 4 : 3.6)) + dirZ * side, z: dirZ * (front + (high ? 4 : 3.6)) - dirX * side, y: high ? lip : 0.4,
        count: 1, hex: "#f4fdff", hex2: "#c5eef5", shape: "puff", dir: [dirX * 0.9, high ? 0.7 : 0.35, dirZ * 0.9], spread: 0.35, speed: high ? 11 : 8, size: high ? 0.9 : 1.3, grow: 2.4, life: 0.95, gravity: high ? 11 : 4, alpha: 0.55,
      });
    }
  }

  private bind(camera: Vector3) {
    const m = this.mat, day = this.day;
    Color3.LerpToRef(day.cloudLit, Color3.White(), 0.6, this.foam);
    m.setFloat("time", this.t); m.setFloat("rise", this.rise);
    m.setVector3("cameraPos", camera); m.setVector3("sunDir", day.sunDir);
    m.setColor3("fogColor", day.horizon); m.setColor3("glowColor", day.glow); m.setColor3("sunColor", day.sunColor);
    m.setColor3("deepColor", day.deep); m.setColor3("shallowColor", day.shallow); m.setColor3("foamColor", this.foam);
  }

  dispose() { this.mesh.dispose(); this.mat.dispose(); }
}
