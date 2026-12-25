import type { Scene } from "@babylonjs/core/scene.js";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

/** One cross-section of a lofted shape: an ellipse (rx × rz) at height y, optionally off-centre. */
export interface Ring { y: number; rx: number; rz: number; x?: number; z?: number }

export interface LoftOptions {
  sides?: number;
  /** Angles covered, in radians from +z toward +x (default: all the way round). */
  arc?: [number, number];
  /** 2 = ellipse; higher = squarer with rounded corners. */
  power?: number;
  capTop?: boolean;
  capBottom?: boolean;
  /** Painted light: brightness at the bottom and top of the shape. */
  tone?: [number, number];
}

/** What a part is made of, which decides how it takes the light (see rim-light.ts). */
export const Surface = { plain: 0, metal: 1, cloth: 2, leather: 3 } as const;
export type SurfaceKind = (typeof Surface)[keyof typeof Surface];
/** Colours that are always the same stuff, whoever wears them. */
const KNOWN: Record<string, SurfaceKind> = {
  "#c3ccd6": Surface.metal, "#7f8a98": Surface.metal, "#e0ac3f": Surface.metal, "#e8eef5": Surface.metal, "#dfe6ee": Surface.metal,
  "#4c545c": Surface.metal, "#96603c": Surface.metal, // the anchors' iron and rust
  "#6b4630": Surface.leather, "#432c20": Surface.leather, "#3a3f4d": Surface.cloth,
};

type Rgb = [number, number, number];
const TAU = Math.PI * 2;

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** A lighter (k > 1) or darker (k < 1) version of a colour. */
export function shade(hex: string, k: number): string {
  const c = rgb(hex).map((v) => Math.round(Math.max(0, Math.min(1, v * k)) * 255));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** The one material every sculpted part shares; colour lives in the vertices. */
const paint = new WeakMap<Scene, StandardMaterial>();
export function paintMaterial(scene: Scene): StandardMaterial {
  let m = paint.get(scene);
  if (!m) {
    m = new StandardMaterial("sculpt", scene);
    m.diffuseColor = new Color3(0.9, 0.9, 0.9);
    m.emissiveColor = new Color3(0.13, 0.13, 0.14);
    m.specularColor = Color3.Black();
    // Skirts, capes and hair are open shells: draw and light both sides.
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    m.freeze();
    paint.set(scene, m);
  }
  return m;
}

/**
 * Builds a smooth low-poly mesh out of lofted tubes, balls and plates. Many
 * shapes in many colours end up as one mesh with painted vertices, so a whole
 * torso with armour, belt and trim is a single draw call.
 */
export class Sculpt {
  private positions: number[] = [];
  private colors: number[] = [];
  /** Two numbers a vertex: what it's made of, and how worn it is there. */
  private surfaces: number[] = [];
  private made: SurfaceKind = Surface.plain;
  private indices: number[] = [];
  private matrix: Matrix | null = null;
  private tmp = new Vector3();

  /** `cloth`: the colours that are woven, for this piece. */
  constructor(private cloth: string[] = []) {}

  private stuff(hex: string) { this.made = this.cloth.includes(hex) ? Surface.cloth : (KNOWN[hex] ?? Surface.plain); return rgb(hex); }

  /** Everything added inside `fn` is moved and turned by the given transform. */
  at(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void): this {
    const before = this.matrix;
    const local = Matrix.RotationYawPitchRoll(ry, rx, rz).multiply(Matrix.Translation(x, y, z));
    this.matrix = before ? local.multiply(before) : local;
    fn();
    this.matrix = before;
    return this;
  }

  private vertex(x: number, y: number, z: number, c: Rgb, k: number): number {
    if (this.matrix) {
      Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, this.matrix, this.tmp);
      this.positions.push(this.tmp.x, this.tmp.y, this.tmp.z);
    } else this.positions.push(x, y, z);
    this.colors.push(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1);
    // Scuffs and grime, thicker toward the bottom of a part; the same every time it's built.
    const grit = Math.sin(x * 91.7 + y * 47.3 + z * 73.1) * 43758.5;
    this.surfaces.push(this.made, Math.min(1, Math.max(0, (grit - Math.floor(grit)) * 0.75 + (1 - k) * 0.9)));
    return this.positions.length / 3 - 1;
  }

  /** A triangle wound so its normal points away from `from` (an inside point, by vertex index average). */
  private face(a: number, b: number, c: number, inside: number[]) {
    const p = this.positions;
    const ax = p[a * 3] - p[b * 3], ay = p[a * 3 + 1] - p[b * 3 + 1], az = p[a * 3 + 2] - p[b * 3 + 2];
    const cx = p[c * 3] - p[b * 3], cy = p[c * 3 + 1] - p[b * 3 + 1], cz = p[c * 3 + 2] - p[b * 3 + 2];
    const nx = ay * cz - az * cy, ny = az * cx - ax * cz, nz = ax * cy - ay * cx;
    const mx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3 - inside[0];
    const my = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3 - inside[1];
    const mz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3 - inside[2];
    if (nx * mx + ny * my + nz * mz >= 0) this.indices.push(a, b, c);
    else this.indices.push(a, c, b);
  }

  private inside(x: number, y: number, z: number): number[] {
    if (!this.matrix) return [x, y, z];
    Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, this.matrix, this.tmp);
    return [this.tmp.x, this.tmp.y, this.tmp.z];
  }

  /** A tube through the given cross-sections (listed bottom to top or top to bottom). */
  loft(rings: Ring[], hex: string, { sides = 10, arc, power = 2, capTop = true, capBottom = true, tone = [0.84, 1.04] }: LoftOptions = {}): this {
    const c = this.stuff(hex);
    const closed = !arc;
    const [a0, a1] = arc ?? [0, TAU];
    const columns = closed ? sides : sides + 1;
    const yMin = Math.min(...rings.map((r) => r.y)), yMax = Math.max(...rings.map((r) => r.y));
    const point = (r: Ring, i: number): [number, number, number] => {
      const a = a0 + ((a1 - a0) * i) / sides;
      const s = Math.sin(a), co = Math.cos(a);
      const e = 2 / power;
      return [
        (r.x ?? 0) + Math.sign(s) * Math.abs(s) ** e * r.rx,
        r.y,
        (r.z ?? 0) + Math.sign(co) * Math.abs(co) ** e * r.rz,
      ];
    };
    const toneAt = (y: number) => tone[0] + (tone[1] - tone[0]) * (yMax > yMin ? (y - yMin) / (yMax - yMin) : 1);
    const base = this.positions.length / 3;
    for (const r of rings) for (let i = 0; i < columns; i++) this.vertex(...point(r, i), c, toneAt(r.y));
    for (let j = 0; j + 1 < rings.length; j++) {
      const r = rings[j], q = rings[j + 1];
      const mid = this.inside(((r.x ?? 0) + (q.x ?? 0)) / 2, (r.y + q.y) / 2, ((r.z ?? 0) + (q.z ?? 0)) / 2);
      for (let i = 0; i < sides; i++) {
        const n = closed ? (i + 1) % sides : i + 1;
        const a = base + j * columns + i, b = base + j * columns + n;
        const d = a + columns, e = b + columns;
        this.face(a, b, e, mid);
        this.face(a, e, d, mid);
      }
    }
    const cap = (r: Ring, other: Ring) => {
      const inside = this.inside(other.x ?? 0, other.y, other.z ?? 0);
      const centre = this.vertex(r.x ?? 0, r.y, r.z ?? 0, c, toneAt(r.y));
      const edge = Array.from({ length: columns }, (_, i) => this.vertex(...point(r, i), c, toneAt(r.y)));
      for (let i = 0; i < sides; i++) this.face(centre, edge[i], edge[closed ? (i + 1) % sides : i + 1], inside);
    };
    const first = rings[0], last = rings[rings.length - 1];
    const [bottom, top] = first.y <= last.y ? [first, last] : [last, first];
    const next = (r: Ring) => (r === first ? rings[1] : rings[rings.length - 2]);
    if (capBottom) cap(bottom, next(bottom));
    if (capTop) cap(top, next(top));
    return this;
  }

  /** One four-cornered sheet, seen from both sides, shaded from its first edge's colour to its last's. */
  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], from: string, to = from): this {
    const lo = this.stuff(from), hi = rgb(to);
    const i = [this.vertex(...a, lo, 1), this.vertex(...b, lo, 1), this.vertex(...c, hi, 1), this.vertex(...d, hi, 1)];
    this.indices.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    return this;
  }

  /** An ellipsoid. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, hex: string, sides = 10, tone: [number, number] = [0.84, 1.04]): this {
    const steps = Math.max(4, Math.round(sides * 0.6));
    const rings: Ring[] = [];
    for (let j = 0; j <= steps; j++) {
      const a = -Math.PI / 2 + (Math.PI * j) / steps;
      const w = Math.max(0.02, Math.cos(a));
      rings.push({ y: y + Math.sin(a) * ry, rx: rx * w, rz: rz * w, x, z });
    }
    return this.loft(rings, hex, { sides, capTop: false, capBottom: false, tone });
  }

  /** A block with rounded corners, centred on (x, y, z). */
  block(x: number, y: number, z: number, w: number, h: number, d: number, hex: string, tone?: [number, number]): this {
    const b = Math.min(w, h, d) * 0.22;
    return this.loft([
      { y: y - h / 2, rx: w / 2 - b, rz: d / 2 - b, x, z },
      { y: y - h / 2 + b, rx: w / 2, rz: d / 2, x, z },
      { y: y + h / 2 - b, rx: w / 2, rz: d / 2, x, z },
      { y: y + h / 2, rx: w / 2 - b, rz: d / 2 - b, x, z },
    ], hex, { sides: 12, power: 5, tone });
  }

  /** A tapering curved spike or lock of hair from a base to a tip, bending by `bend` along the way. */
  spike(x: number, y: number, z: number, rx: number, ry: number, rz: number, length: number, r: number, hex: string, bend = 0, flat = 1): this {
    return this.at(x, y, z, rx, ry, rz, () => {
      this.loft([
        { y: -r * 0.3, rx: r * 0.7, rz: r * 0.7 * flat },
        { y: length * 0.22, rx: r, rz: r * flat, z: bend * 0.05 },
        { y: length * 0.6, rx: r * 0.66, rz: r * 0.66 * flat, z: bend * 0.36 },
        { y: length, rx: r * 0.04, rz: r * 0.04, z: bend },
      ], hex, { sides: 6, tone: [0.86, 1.1] });
    });
  }

  /** A domed plate in the y–z plane (shields): an outline fanned from a raised centre, facing -x. */
  plate(outline: Array<[number, number]>, bulge: number, thickness: number, hex: string, scale = 1): this {
    const c = this.stuff(hex);
    const inside = this.inside(1, 0, 0);
    const outside = this.inside(-1, 0, 0);
    const mid = (k: number, x: number) => outline.map(([z, y]) => this.vertex(x, y * scale * k, z * scale * k, c, 0.92 + 0.12 * (y > 0 ? 1 : 0)));
    const centre = this.vertex(-bulge, 0, 0, c, 1.08);
    const inner = mid(0.55, -bulge * 0.8), rim = mid(1, 0), back = mid(1, thickness), hub = this.vertex(thickness, 0, 0, c, 0.6);
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.face(centre, inner[i], inner[j], inside);
      this.face(inner[i], rim[i], rim[j], inside);
      this.face(inner[i], rim[j], inner[j], inside);
      this.face(rim[i], back[i], back[j], this.inside(0, 0, 0));
      this.face(rim[i], back[j], rim[j], this.inside(0, 0, 0));
      this.face(hub, back[i], back[j], outside);
    }
    return this;
  }

  build(name: string, scene: Scene, parent: TransformNode | null, material = paintMaterial(scene)): Mesh {
    const data = new VertexData();
    data.positions = this.positions;
    data.indices = this.indices;
    data.colors = this.colors;
    const normals: number[] = [];
    VertexData.ComputeNormals(this.positions, this.indices, normals);
    data.normals = normals;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    if (this.surfaces.some((v, i) => i % 2 === 0 && v)) mesh.setVerticesData("surface", this.surfaces, false, 2);
    mesh.material = material;
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.hasVertexAlpha = false;
    return mesh;
  }
}
