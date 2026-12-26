"""
Things the class arts call up: the head of the Old Leviathan, one leaf of the
Closing Gates, and the last arrow of the Falling Sky. Modelled in Blender 5,
drawn by apps/client/src/render/spirits.ts.

  blender -b -P scripts/blender/arts.py -- [--still FOLDER]

Written in the game's space: x right, y up, z forward, in metres. Every corner
carries a number for what it is made of: 0 hide, wood or shaft; 1 bone, iron or
steel; 2 light. Writes apps/client/public/anim/arts.json.
"""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
option = lambda name: ARGS[ARGS.index(name) + 1] if name in ARGS else None
random.seed(4)
HIDE, BONE, LIGHT = 0, 1, 2
models = {}

class Shape:
    def __init__(self, name): self.v, self.f = [], []; models[name] = self
    def add(self, points, faces, stuff, at=None):
        base = len(self.v); at = at or Matrix()
        self.v += [at @ Vector(p) for p in points]
        self.f += [([base + i for i in face], stuff) for face in faces]
    def loft(self, rings, stuff, at=None, caps=(True, True)):
        """Rings of the same number of points, joined up."""
        n = len(rings[0]); points = [p for r in rings for p in r]; faces = []
        for r in range(len(rings) - 1):
            for i in range(n): j = (i + 1) % n; faces.append((r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i))
        if caps[0]: faces.append(tuple(range(n)))
        if caps[1]: faces.append(tuple((len(rings) - 1) * n + i for i in range(n)))
        self.add(points, faces, stuff, at)
    def horn(self, path, stuff, sides=6):
        """A tapering spike along (point, radius) pairs."""
        rings = []
        for i, (p, r) in enumerate(path):
            p = Vector(p); a, b = Vector(path[max(0, i - 1)][0]), Vector(path[min(len(path) - 1, i + 1)][0]); d = (b - a).normalized()
            s = d.orthogonal().normalized(); u = d.cross(s)
            rings.append([p + (s * math.cos(k / sides * math.tau) + u * math.sin(k / sides * math.tau)) * max(r, 0.004) for k in range(sides)])
        self.loft(rings, stuff)
    def box(self, lo, hi, stuff, chamfer=0.0):
        x0, y0, z0 = lo; x1, y1, z1 = hi; c = chamfer
        ring = lambda y, k: [(x0 + k, y, z0), (x1 - k, y, z0), (x1, y, z0 + k), (x1, y, z1 - k), (x1 - k, y, z1), (x0 + k, y, z1), (x0, y, z1 - k), (x0, y, z0 + k)]
        self.loft([ring(y0, c + 0.001), ring(y1, c + 0.001)], stuff)

# --- Old Leviathan: skull and jaw, the neck one metre round at z = 0 ----------------------------------------------------

skull, jaw = Shape("skull"), Shape("jaw")
def slice_(z, rx, top, bottom, mid, n=14, sharp=1.0):
    """An egg cut across: `top` above the middle, `bottom` below; the crown comes to a ridge."""
    out = []
    for i in range(n):
        a = i / n * math.tau; s, c = math.sin(a), math.cos(a)
        up = top * (c ** sharp if c > 0 else 0) if c > 0 else bottom * c
        out.append((s * rx * (1 - 0.18 * max(0, c) ** 2), mid + up, z))
    return out
skull.loft([slice_(-0.7, 0.92, 0.95, 0.9, 0), slice_(-0.1, 1.05, 1.08, 0.7, 0.02), slice_(0.5, 1.26, 1.12, 0.36, 0.06), slice_(1.0, 1.2, 1.0, 0.2, 0.08),
            slice_(1.5, 0.9, 0.7, 0.14, 0.08), slice_(2.1, 0.68, 0.46, 0.12, 0.04), slice_(2.8, 0.6, 0.42, 0.12, 0), slice_(3.3, 0.5, 0.4, 0.14, -0.04), slice_(3.6, 0.24, 0.2, 0.12, -0.08)], HIDE)
jaw.loft([slice_(-0.2, 0.86, 0.12, 0.55, -0.12), slice_(0.5, 1.0, 0.08, 0.52, -0.14), slice_(1.2, 0.78, 0.06, 0.4, -0.12), slice_(2.1, 0.55, 0.06, 0.3, -0.08), slice_(2.7, 0.44, 0.08, 0.3, -0.04), slice_(3.05, 0.2, 0.08, 0.16, 0.02)], HIDE)
# The mouth is lit from inside.
skull.loft([slice_(0.3, 0.9, 0.05, 0.1, -0.24), slice_(1.4, 0.7, 0.05, 0.06, -0.06), slice_(3.0, 0.4, 0.05, 0.06, -0.12)], LIGHT)
jaw.loft([slice_(0.2, 0.78, 0.1, 0.05, -0.04), slice_(1.2, 0.6, 0.1, 0.05, -0.06), slice_(2.5, 0.32, 0.1, 0.05, 0)], LIGHT)
for side in (-1, 1):
    # Teeth: long at the front, short at the back, and none of them straight.
    for i in range(9):
        k = i / 8; z = 3.35 - k * 2.3; x = side * (0.34 + 0.5 * k ** 0.8 + (0.12 if k > 0.75 else 0)); long = (0.72 if i == 1 else 0.34 + 0.16 * (i % 2)) * (1 - 0.35 * k)
        skull.horn([((x, 0.02, z), 0.095), ((x * 1.03, -long * 0.55, z - 0.02), 0.06), ((x * 0.97, -long, z - 0.12), 0.0)], BONE, 5)
    for i in range(8):
        k = i / 7; z = 2.95 - k * 2.0; x = side * (0.24 + 0.44 * k ** 0.8); long = (0.62 if i == 0 else 0.28 + 0.12 * (i % 2)) * (1 - 0.3 * k)
        jaw.horn([((x, -0.04, z), 0.085), ((x * 1.05, long * 0.55, z), 0.055), ((x * 1.0, long, z - 0.1), 0.0)], BONE, 5)
    # Eyes under a heavy brow.
    skull.loft([[(side * (0.98 + 0.05 * d) , 0.42 + math.sin(a / 8 * math.tau) * r, 1.12 + math.cos(a / 8 * math.tau) * r * 1.5) for a in range(8)] for d, r in ((-1, 0.17), (0.6, 0.15), (1.4, 0.06))], LIGHT)
    skull.horn([((side * 0.6, 0.62, 1.95), 0.05), ((side * 0.93, 0.74, 1.4), 0.16), ((side * 1.16, 0.84, 0.8), 0.2), ((side * 1.3, 1.1, 0.1), 0.13), ((side * 1.5, 1.4, -0.5), 0.0)], BONE, 6)
    # Two great horns, swept back.
    skull.horn([((side * 0.55, 0.95, 0.35), 0.28), ((side * 0.95, 1.6, -0.35), 0.24), ((side * 1.2, 2.05, -1.4), 0.17), ((side * 1.05, 2.2, -2.5), 0.09), ((side * 0.7, 2.55, -3.3), 0.0)], BONE, 7)
    # A frill: five rays with skin stretched between them.
    rays = [(-0.95, 2.5), (-0.45, 2.75), (0.05, 2.5), (0.5, 2.0), (0.95, 1.35)]; tips = []
    root = Vector((side * 0.95, 0.05, -0.05))
    for lift, long in rays:
        d = Vector((side * math.cos(lift) * 0.8, math.sin(lift) if lift > 0 else math.sin(lift) * 0.8, -0.75)).normalized(); tip = root + d * long; tips.append((root + d * 0.3, root + d * long * 0.62, tip))
        skull.horn([(root, 0.11), (root + d * long * 0.5, 0.07), (tip, 0.0)], BONE, 5)
    for (a0, a1, a2), (b0, b1, b2) in zip(tips, tips[1:]):
        dip = (a1 + b1) / 2 + ((a2 + b2) / 2 - (a1 + b1) / 2) * 0.55
        skull.add([a0, a1, a2, dip, b2, b1, b0], [(0, 1, 5, 6), (1, 2, 3), (1, 3, 5), (3, 4, 5)], LIGHT)
    # Barbels.
    skull.horn([((side * 0.45, -0.02, 3.1), 0.07), ((side * 1.0, 0.1, 3.0), 0.05), ((side * 1.6, 0.5, 2.2), 0.035), ((side * 2.0, 0.55, 1.0), 0.02), ((side * 2.5, 0.9, 0.0), 0.0)], LIGHT, 5)
    skull.horn([((side * 0.2, 0.42, 3.42), 0.09), ((side * 0.24, 0.6, 3.2), 0.0)], BONE, 5)
# A saw of plates down the crown.
for i in range(6):
    z = 2.0 - i * 0.55; h = 0.28 + 0.13 * i; y = (0.5, 0.68, 0.98, 1.12, 1.1, 1.0)[i]
    skull.add([(-0.07, y, z + 0.24), (0.07, y, z + 0.24), (0.07, y, z - 0.3), (-0.07, y, z - 0.3), (0, y + h, z - 0.42)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 3, 2, 1)], BONE)

# --- One leaf of the gates: it stands on y = 0, its edge that meets the other at x = 0, its face toward +z -----------------------

gate = Shape("gate"); WIDE, TALL, THICK = 3.4, 8.0, 0.34
arch = lambda x: 5.6 + 2.4 * math.sqrt(max(0, 1 - (x / (WIDE * 1.12)) ** 2))  # taller where they meet
for i in range(6):
    x0, x1 = i * WIDE / 6 + 0.03, (i + 1) * WIDE / 6 - 0.03; y0, y1 = arch(x0), arch(x1); d = random.uniform(-0.03, 0.03)
    c = 0.05
    ring = lambda k: [(x0 + c, k[0], -THICK / 2 + d), (x1 - c, k[1], -THICK / 2 + d), (x1, k[1], -THICK / 2 + c + d), (x1, k[1], THICK / 2 - c + d), (x1 - c, k[1], THICK / 2 + d), (x0 + c, k[0], THICK / 2 + d), (x0, k[0], THICK / 2 - c + d), (x0, k[0], -THICK / 2 + c + d)]
    gate.loft([ring((-1.0, -1.0)), ring((y0, y1))], HIDE)
# The frame: a post at the back, an iron edge at the front, and a rim that follows the arch.
gate.box((WIDE - 0.1, -1, -0.38), (WIDE + 0.36, arch(WIDE) + 0.5, 0.38), BONE, 0.08)
gate.horn([((WIDE + 0.13, arch(WIDE) + 0.45, 0), 0.36), ((WIDE + 0.13, arch(WIDE) + 0.75, 0), 0.26), ((WIDE + 0.13, arch(WIDE) + 1.5, 0), 0.0)], BONE, 8)
for i in range(8):
    a, b = i * WIDE / 8, (i + 1) * WIDE / 8
    gate.loft([[(x, arch(x) + dy, z) for dy, z in ((-0.16, -0.3), (0.14, -0.3), (0.14, 0.3), (-0.16, 0.3))] for x in (a, b)], BONE)
# Three bands with rivets, thicker toward the hinge.
for y in (1.0, 3.3, 5.3):
    gate.loft([[(x, y - h, -THICK / 2 - 0.09), (x, y + h, -THICK / 2 - 0.09), (x, y + h, THICK / 2 + 0.09), (x, y - h, THICK / 2 + 0.09)] for x, h in ((0.02, 0.13), (1.6, 0.17), (WIDE, 0.26))], BONE)
    for k in range(5):
        for s in (-1, 1): gate.horn([((0.35 + k * 0.68, y, s * (THICK / 2 + 0.07)), 0.09), ((0.35 + k * 0.68, y, s * (THICK / 2 + 0.17)), 0.05)], LIGHT, 6)
# Teeth that lock into the other leaf's.
for k in range(6): gate.box((-0.34, 0.35 + k * 1.2, -0.2), (0.05, 0.85 + k * 1.2, 0.2), BONE, 0.05)
# On each face half of a wave in a ring: closed, the two leaves make it whole.
for s in (-1, 1):
    z = s * (THICK / 2 + 0.06)
    for r, w in ((1.25, 0.11), (0.95, 0.05)):
        arc = [(math.sin(a / 14 * math.pi), math.cos(a / 14 * math.pi)) for a in range(15)]
        for (sa, ca), (sb, cb) in zip(arc, arc[1:]):
            gate.add([(sa * (r - w) + 0.02, 4.3 + ca * (r - w), z), (sa * (r + w) + 0.02, 4.3 + ca * (r + w), z), (sb * (r + w) + 0.02, 4.3 + cb * (r + w), z), (sb * (r - w) + 0.02, 4.3 + cb * (r - w), z)], [(0, 1, 2, 3)], LIGHT)
    for k in range(3):
        y = 3.85 + k * 0.42; pts = [(0.04 + i * 0.1, y + 0.13 * math.sin(i * 1.05 + k)) for i in range(8 if k != 1 else 9)]
        for (xa, ya), (xb, yb) in zip(pts, pts[1:]): gate.add([(xa, ya - 0.06, z), (xa, ya + 0.06, z), (xb, yb + 0.06, z), (xb, yb - 0.06, z)], [(0, 1, 2, 3)], LIGHT)

# --- The last arrow: one metre long, its point at the origin, its tail toward -z ----------------------------------------------------

arrow = Shape("arrow")
arrow.horn([((0, 0, -1.0), 0.012), ((0, 0, -0.97), 0.018), ((0, 0, -0.5), 0.016), ((0, 0, -0.2), 0.017)], HIDE, 8)
arrow.loft([[(math.cos(k / 4 * math.tau) * rx, math.sin(k / 4 * math.tau) * ry, z) for k in range(4)] for z, rx, ry in ((-0.13, 0.03, 0.018), (-0.19, 0.085, 0.012), (-0.15, 0.06, 0.024), (-0.05, 0.026, 0.016), (0, 0.001, 0.001))], BONE)
arrow.horn([((0, 0, -0.24), 0.026), ((0, 0, -0.21), 0.03), ((0, 0, -0.12), 0.024)], BONE, 8)
for k in range(3):
    a = k / 3 * math.tau + 0.5; d = Vector((math.cos(a), math.sin(a), 0)); at = lambda r, z: d * r + Vector((0, 0, z))
    for i in range(5):
        z = -0.96 + i * 0.05
        arrow.add([at(0.012, z), at(0.012, z + 0.046), at(0.075 - i * 0.008, z + 0.012), at(0.082 - i * 0.008, z - 0.034)], [(0, 1, 2, 3)], LIGHT)
for z in (-0.68, -0.62, -0.3): arrow.horn([((0, 0, z - 0.008), 0.022), ((0, 0, z + 0.008), 0.022)], LIGHT, 8)

# --- Write -------------------------------------------------------------------------------------------------------------------------------

def finish(shape):
    """Tidied, triangulated, and split where it is sharp: positions, normals and stuff for each corner, and triangles."""
    swap = lambda p: Vector((p[0], p[2], p[1]))
    bm = bmesh.new(); stuff = bm.faces.layers.int.new("stuff")
    verts = [bm.verts.new(swap(p)) for p in shape.v]
    for face, s in shape.f:
        f = bm.faces.new([verts[i] for i in dict.fromkeys(face)]); f[stuff] = s
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.normal_update()
    corners, out, tris = {}, ([], [], []), []
    for f in bm.faces:
        tri = []
        for v in f.verts:
            n = sum((g.normal * g.calc_area() for g in v.link_faces if g.normal.dot(f.normal) > 0.8), Vector()).normalized()
            key = (v.index if v.index >= 0 else id(v), tuple(round(c, 2) for c in n), f[stuff], tuple(round(c, 3) for c in v.co))
            if key not in corners:
                corners[key] = len(corners); p, q = swap(v.co), swap(n)
                out[0].extend(round(c, 3) for c in p); out[1].extend(round(c, 2) for c in q); out[2].append(f[stuff])
            tri.append(corners[key])
        tris += [tri[0], tri[2], tri[1]]
    bm.free()
    return dict(p=out[0], n=out[1], s=out[2], i=tris)
done = {name: finish(s) for name, s in models.items()}
path = os.path.join(ROOT, "apps/client/public/anim/arts.json")
with open(path, "w", newline="\n") as f: json.dump(done, f, separators=(",", ":"))
for name, m in done.items(): print(f"{name}: {len(m['s'])} corners, {len(m['i']) // 3} triangles")
print("wrote", path, os.path.getsize(path) // 1024, "KB")

if option("--still"):
    folder = os.path.abspath(option("--still")); os.makedirs(folder, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene
    colours = {"skull": ((0.02, 0.13, 0.12), (0.75, 0.8, 0.66), (0.3, 1, 0.75)), "gate": ((0.16, 0.1, 0.05), (0.3, 0.31, 0.34), (1, 0.85, 0.45)), "arrow": ((0.2, 0.25, 0.1), (0.7, 0.75, 0.6), (0.8, 1, 0.35))}; colours["jaw"] = colours["skull"]
    objects = {}
    for name, m in done.items():
        me = bpy.data.meshes.new(name); p = m["p"]
        me.from_pydata([(p[i], p[i + 2], p[i + 1]) for i in range(0, len(p), 3)], [], [tuple(m["i"][t:t + 3]) for t in range(0, len(m["i"]), 3)])
        for k, c in enumerate(colours[name]):
            mat = bpy.data.materials.new(f"{name}{k}"); mat.use_nodes = True; b = mat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = 0.5
            if k == 2: b.inputs["Emission Color"].default_value = (*c, 1); b.inputs["Emission Strength"].default_value = 1.6
            me.materials.append(mat)
        for poly in me.polygons: poly.material_index = m["s"][me.loops[poly.loop_start].vertex_index]
        o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); objects[name] = o
    twin = bpy.data.objects.new("twin", objects["gate"].data); twin.scale.x = -1; scene.collection.objects.link(twin); objects["twin"] = twin
    scene.render.engine = "BLENDER_EEVEE"; scene.render.resolution_x, scene.render.resolution_y = 520, 420
    scene.world = bpy.data.worlds.new("w"); scene.world.use_nodes = True; scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.3, 0.38, 0.46, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 4; sun.rotation_euler = (0.7, 0.3, 0.9); scene.collection.objects.link(sun)
    def shot(file, shown, eye, at):
        for n, o in objects.items(): o.hide_render = n not in shown
        cam.location = (eye[0], eye[2], eye[1]); cam.rotation_euler = (Vector((at[0], at[2], at[1])) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{folder}/{file}.png"; bpy.ops.render.render(write_still=True)
    objects["jaw"].rotation_euler.x = -0.55; objects["jaw"].location = (0, 0.2, -0.3)
    shot("1", ("skull", "jaw"), (6.5, 2.2, 7), (0, 0.3, 0.6)); shot("2", ("skull", "jaw"), (0.5, 1.2, 11), (0, 0.4, 0)); shot("3", ("gate", "twin"), (4, 4.5, 15), (0, 3.8, 0)); shot("4", ("arrow",), (0.7, 0.45, 0.45), (0, 0, -0.45))
