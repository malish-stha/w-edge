"""
The Ember King, the giant a Titan can wake: his body and his one scene, made in
Blender 5 and played by apps/client/src/render/ember-king.ts.

  blender -b -P scripts/blender/ember-king.py -- [--blend FILE] [--audit AUDIT.PY] [--still FILE.PNG]

His body is a molten core under a crust that has cooled and split: every part is
an egg shape cut into plates, with a gap between each and the next. He tears
himself out of the ground to the waist, strikes once with his right fist, then
with both, and falls apart. Writes apps/client/public/anim/ember-king.json.

Everything is written in the game's own space: x right, y up, z out of his chest
toward the target; metres, seconds, degrees. Blender's space is the same with y
and z swapped, which also turns left-handed into right-handed.
"""
import bpy, bmesh, json, math, os, random, sys
from bpy_extras.anim_utils import action_get_channelbag_for_slot
from mathutils import Quaternion, Vector, kdtree

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
option = lambda name: ARGS[ARGS.index(name) + 1] if name in ARGS else None
FPS = 30
"""When each blow lands, and where: the same numbers as KING and ART.king in packages/shared/src/combat.ts."""
FIRST, LAST, REACH = 1.2, 2.4, 6.5
LENGTH = 3.6

swap = lambda v: Vector((v[0], v[2], v[1]))
swap_turn = lambda q: Quaternion((q.w, -q.x, -q.z, -q.y))  # its own inverse
def turn(pitch=0, yaw=0, roll=0):
    """Lean forward, turn toward +x, tip toward -x."""
    axis = lambda a, d: Quaternion(a, math.radians(d))
    return axis((0, 1, 0), yaw) @ axis((1, 0, 0), pitch) @ axis((0, 0, 1), roll)

# --- The body -------------------------------------------------------------------------------------

random.seed(11)
def sphere(n, wobble=0.0):
    """Points spread evenly over a unit sphere."""
    out = []
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n; r = math.sqrt(1 - y * y); a = i * 2.39996 + random.uniform(-wobble, wobble)
        out.append(Vector((math.cos(a) * r, y + random.uniform(-wobble, wobble) * 0.4, math.sin(a) * r)).normalized())
    return out

def hull(points, outer=0):
    """The convex solid round some points, with near-flat faces merged: vertices, triangles, and which vertices were among the first `outer` points."""
    bm = bmesh.new()
    for p in points: bm.verts.new(p)
    tree = kdtree.KDTree(len(points))
    for i, p in enumerate(points): tree.insert(p, i)
    tree.balance()
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(14), verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    result = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], [1 if tree.find(v.co)[1] < outer else 0 for v in bm.verts]
    bm.free()
    return result

plates, cores = {}, {}
def crust(part, centre, size, count, shape=lambda v: v, thick=0.26, gap=0.1, skip=None):
    """An egg of `size` cut into `count` plates over a molten core."""
    centre, size = Vector(centre), Vector(size)
    seeds, dust = sphere(count, 0.35), sphere(count * 46)
    tree = kdtree.KDTree(count)
    for i, s in enumerate(seeds): tree.insert(s, i)
    tree.balance()
    cells = [[] for _ in seeds]
    for d in dust: cells[tree.find(d)[1]].append(d)
    place = lambda v, k: centre + shape(Vector((v.x * size.x, v.y * size.y, v.z * size.z)) * k)
    for s, cell in zip(seeds, cells):
        if len(cell) < 6 or (skip and skip(s)): continue
        lift, tight = random.uniform(-0.03, 0.09), gap * random.uniform(0.75, 1.4)
        shrunk = [(p.lerp(s, tight)).normalized() for p in cell]
        plates.setdefault(part, []).append((*hull([place(p, 1 + lift) for p in shrunk] + [place(p, 1 + lift - thick) for p in shrunk], len(shrunk)), random.random()))
    ball = [place(p, 0.86) for p in sphere(90)]
    cores.setdefault(part, []).append(hull(ball))

def shard(part, foot, tip, width, sides=5):
    """A spike of black rock."""
    foot, tip = Vector(foot), Vector(tip); up = (tip - foot).normalized()
    a = up.orthogonal().normalized(); b = up.cross(a); spin = random.random() * 6
    ring = lambda at, r: [at + (a * math.cos(spin + i / sides * math.tau) + b * math.sin(spin + i / sides * math.tau)) * r * random.uniform(0.8, 1.2) for i in range(sides)]
    plates.setdefault(part, []).append((*hull([tip] + ring(foot.lerp(tip, 0.45), width * 0.66) + ring(foot, width), 1 + sides), random.random()))

# Each part is modelled about its own joint. Shoulders stand wider than anything else: he reads as a wedge from afar.
wedge = lambda v: Vector((v.x * (0.78 + 0.16 * v.y), v.y, v.z * (0.86 + 0.09 * v.y)))
crust("hips", (0, 0.1, 0), (2.1, 2.0, 1.6), 22)
crust("chest", (0, 2.0, 0), (2.75, 2.35, 1.75), 40, wedge)
crust("chest", (0, 4.05, 0.1), (0.95, 0.75, 0.9), 9)
for side in (-1, 1):
    for i in range(4): shard("chest", (side * (0.5 + i * 0.5), 3.5 - i * 0.12, -1.1), (side * (0.75 + i * 0.75), 5.3 - i * 0.45, -2.5), 0.34 - i * 0.03)
# The head: a mask of rock with a crown of shards. What burns behind it is drawn by the game.
crust("head", (0, 0.85, 0.12), (0.82, 1.02, 0.86), 13, thick=0.3, gap=0.13, skip=lambda s: s.y > 0.55 or (s.z > 0.5 and abs(s.y - 0.12) < 0.24))
for i in range(9):
    a = (i / 9) * math.tau + 0.17; tall = 1.75 if i % 2 else 1.15
    shard("head", (math.sin(a) * 0.72, 1.35, math.cos(a) * 0.72), (math.sin(a) * 1.24, 1.5 + tall, math.cos(a) * 1.24), 0.24)
# Arms lie along +y, a unit of 3.2 m from joint to joint; the game stretches them between shoulder, elbow and fist.
ARM = 3.2
crust("upper", (0, 0.35, 0), (1.25, 1.25, 1.25), 16)
crust("upper", (0, 1.95, 0), (0.82, 1.45, 0.82), 12)
crust("fore", (0, 1.55, 0), (0.98, 1.75, 0.98), 18, lambda v: Vector((v.x * (0.9 + 0.14 * v.y), v.y, v.z * (0.9 + 0.14 * v.y))))
shard("fore", (0, 0.3, -0.5), (0, -1.0, -1.35), 0.36)
crust("fist", (0, 0, 0), (1.3, 1.15, 1.35), 15, lambda v: Vector((max(-1.08, min(1.08, v.x)), max(-0.95, min(0.95, v.y)), max(-1.1, min(1.1, v.z)))))
for i in range(4): shard("fist", (-0.78 + i * 0.52, 0.5, 0.75), (-0.88 + i * 0.58, 0.95, 1.55), 0.27)

# --- The rig --------------------------------------------------------------------------------------

JOINTS = {"root": (0, 0, 0), "hips": (0, 0.6, 0), "chest": (0, 2.0, 0), "head": (0, 6.5, 0.25)}
SHOULDER = {"R": Vector((3.0, 5.0, 0)), "L": Vector((-3.0, 5.0, 0))}
ELBOW = {"R": Vector((4.4, 2.3, 0.5)), "L": Vector((-4.4, 2.3, 0.5))}
HAND = {"R": Vector((3.7, 0.6, 2.9)), "L": Vector((-3.7, 0.6, 2.9))}
CONTROLS = ["hips", "chest", "head", "elbow.L", "hand.L", "elbow.R", "hand.R"]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
rig = bpy.data.objects.new("Ember King", bpy.data.armatures.new("Ember King"))
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
def bone(name, head, parent=None, tail=None):
    b = rig.data.edit_bones.new(name)
    b.head = swap(head); b.tail = swap(tail) if tail is not None else b.head + Vector((0, 1, 0))
    if parent: b.parent = rig.data.edit_bones[parent]
bone("root", JOINTS["root"]); bone("hips", JOINTS["hips"], "root"); bone("chest", JOINTS["chest"], "hips"); bone("head", JOINTS["head"], "chest")
for s in "LR":
    bone(f"elbow.{s}", ELBOW[s], "root"); bone(f"hand.{s}", HAND[s], "root")
    bone(f"upper.{s}", SHOULDER[s], "chest", ELBOW[s]); bone(f"fore.{s}", ELBOW[s], f"elbow.{s}", HAND[s])
bpy.ops.object.mode_set(mode="POSE")
for s in "LR":
    for part, target in ((f"upper.{s}", f"elbow.{s}"), (f"fore.{s}", f"hand.{s}")):
        c = rig.pose.bones[part].constraints.new("STRETCH_TO")
        c.target, c.subtarget, c.rest_length = rig, target, rig.data.bones[part].length
for b in rig.pose.bones: b.rotation_mode = "QUATERNION"

# --- His scene ------------------------------------------------------------------------------------

keys = {c: [] for c in CONTROLS}
def body(t, hips=(0, 0, 0), pitch=0, yaw=0, roll=0, ease="AUTO", lag=0.05):
    """The hips lead and the chest follows `lag` seconds later."""
    keys["hips"].append((t, (Vector(hips), turn(pitch * 0.2, yaw * 0.3, roll * 0.3)), ease))
    keys["chest"].append((min(LENGTH, t + (0 if ease != "AUTO" else lag)), turn(pitch * 0.8, yaw * 0.7, roll * 0.7), ease))
def head(t, pitch=0, yaw=0, roll=0, ease="AUTO"): keys["head"].append((t, turn(pitch, yaw, roll), ease))
def hand(s, t, at, bend=None, ease="AUTO", late=0.05):
    """A fist, its elbow trailing it; `bend` pushes the elbow off the straight line."""
    side = 1 if s == "R" else -1
    at = Vector(at)
    keys[f"hand.{s}"].append((t, at, ease))
    elbow = SHOULDER[s].lerp(at, 0.5) + Vector(bend if bend is not None else (side * 1.3, 0.3, -0.6))
    keys[f"elbow.{s}"].append((t if ease != "AUTO" or t in (0, LENGTH) else min(LENGTH, t + late), elbow, ease))

# Under the ground, folded over.
body(0, (0, -8.6, 0), pitch=34); head(0, pitch=30)
hand("R", 0, (3.4, -3.2, 2.0), (0.6, -1, 0)); hand("L", 0, (-3.4, -3.2, 2.0), (-0.6, -1, 0))
# The fists break through first, one after the other, and take hold; then he hauls himself up between them.
hand("L", 0.13, (-3.7, 3.4, 2.8), (-0.8, 1.2, -0.4)); hand("L", 0.27, (-3.9, 0.7, 3.0), (-1.2, 1.4, -0.4), "STRIKE")
hand("R", 0.2, (3.7, 3.6, 2.8), (0.8, 1.2, -0.4)); hand("R", 0.34, (3.9, 0.7, 3.0), (1.2, 1.4, -0.4), "STRIKE")
body(0.24, (0, -6.4, 0.2), pitch=40); body(0.58, (0, 0.55, -0.1), pitch=-9); body(0.72, (0, 0.1, 0), pitch=2)
head(0.3, pitch=34); head(0.66, pitch=-26); head(0.8, pitch=-8)
hand("L", 0.52, (-3.9, 0.7, 3.0), (-1.7, 0.9, -0.3))
hand("R", 0.52, (3.9, 0.8, 2.9), (1.7, 0.9, -0.3))
# One: the right fist goes right back behind him, the left arm out in front to aim. It hangs there three frames.
body(0.92, (0.35, -0.2, -0.75), pitch=-13, yaw=38, roll=-7); body(1.05, (0.38, -0.25, -0.85), pitch=-15, yaw=42, roll=-8, lag=0)
head(0.95, pitch=4, yaw=-34); head(1.06, pitch=6, yaw=-38)
hand("R", 0.9, (4.6, 6.6, -3.1), (2.0, -0.8, -0.8)); hand("R", 1.05, (4.7, 7.1, -3.7), (2.1, -0.7, -0.8))
hand("L", 0.88, (-2.7, 4.6, 4.2), (-1.4, -0.7, 0)); hand("L", 1.06, (-2.5, 4.9, 4.5), (-1.4, -0.7, 0))
body(FIRST, (-0.25, -0.75, 1.5), pitch=36, yaw=-34, roll=5, ease="STRIKE"); head(FIRST, pitch=-6, yaw=20, ease="STRIKE")
hand("R", FIRST, (0.25, 0.95, REACH), (1.5, 1.0, -0.4), "STRIKE"); hand("L", FIRST + 0.03, (-4.7, 4.4, -2.4), (-1.4, 0.4, -0.6))
body(FIRST + 0.13, (-0.28, -0.85, 1.6), pitch=39, yaw=-37, roll=5, lag=0); head(FIRST + 0.13, pitch=-2, yaw=22)
hand("R", FIRST + 0.13, (0.3, 0.72, REACH + 0.1), (1.5, 1.0, -0.4))
# Two: he drags it back, both arms go up past his head and his spine bows away. Held longer: this is the one that matters.
body(1.72, (0, 0.55, -0.7), pitch=-20, yaw=0); body(2.1, (0, 0.85, -1.05), pitch=-29); body(2.2, (0, 0.88, -1.1), pitch=-30, lag=0)
head(1.75, pitch=-12); head(2.2, pitch=16)
for s, k, late in (("R", 1, 0), ("L", -1, 0.05)):
    hand(s, 1.62 + late, (k * 4.6, 6.4, 2.6), (k * 1.6, -0.4, 0.4)); hand(s, 2.05 + late, (k * 1.55, 11.3, -2.5), (k * 1.6, -0.6, 0.4)); hand(s, 2.2, (k * 1.5, 11.6, -2.9), (k * 1.7, -0.6, 0.4))
    hand(s, LAST, (k * 1.35, 1.0, REACH), (k * 1.8, 1.2, 0), "STRIKE")
    hand(s, LAST + 0.14, (k * 1.45, 0.6, REACH + 0.1), (k * 1.9, 1.0, 0)); hand(s, LAST + 0.45, (k * 1.6, 0.75, REACH), (k * 1.9, 0.8, 0))
body(LAST, (0, -1.25, 2.0), pitch=52, ease="STRIKE"); head(LAST, pitch=-16, ease="STRIKE")
body(LAST + 0.14, (0, -1.55, 2.1), pitch=56, lag=0); body(LAST + 0.45, (0, -1.35, 2.0), pitch=50); head(LAST + 0.2, pitch=2); head(LAST + 0.5, pitch=10)
# The fire goes out of him: he settles forward and sinks where he struck.
body(LENGTH, (0.2, -4.6, 1.7), pitch=62, roll=-9); head(LENGTH, pitch=30, roll=-10)
hand("R", LENGTH, (2.4, -1.6, 5.7), (1.4, -0.6, 0)); hand("L", LENGTH, (-2.6, -1.9, 5.5), (-1.4, -0.6, 0))

action = bpy.data.actions.new("wake")
rig.animation_data_create().action = action
arrivals = {}
for control, track in keys.items():
    pose, rest, last = rig.pose.bones[control], rig.data.bones[control].head_local, None
    for t, value, ease in sorted(track, key=lambda k: k[0]):
        frame = round(t * FPS); arrivals[control, frame] = ease
        if control.startswith(("hand", "elbow")):
            pose.location = swap(value) - rest; pose.keyframe_insert("location", frame=frame); continue
        if control == "hips":
            pose.location = swap(value[0]); pose.keyframe_insert("location", frame=frame); value = value[1]
        q = swap_turn(value)
        if last and q.dot(last) < 0: q.negate()
        pose.rotation_quaternion = last = q; pose.keyframe_insert("rotation_quaternion", frame=frame)
for fc in action_get_channelbag_for_slot(action, rig.animation_data.action_slot).fcurves:
    control = fc.data_path.split('"')[1]
    for k in fc.keyframe_points: k.interpolation = "BEZIER"; k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
    for a, b in zip(fc.keyframe_points, list(fc.keyframe_points)[1:]):
        if arrivals[control, round(b.co.x)] == "STRIKE": a.interpolation, a.easing = "CUBIC", "EASE_IN"
    fc.update()

# --- Bake, check, write ---------------------------------------------------------------------------

frames, problems = [], []
for f in range(round(LENGTH * FPS) + 1):
    scene.frame_set(f); row = []
    for name in ("hips", "chest", "head"):
        p = rig.pose.bones[name]; q = swap_turn(p.matrix_basis.to_quaternion())
        if name == "hips": row += [round(v, 3) for v in swap(p.matrix_basis.to_translation())]
        row += [round(v, 4) for v in (q.x, q.y, q.z, q.w)]
    for name in CONTROLS[3:]: row += [round(v, 2) for v in swap(rig.pose.bones[name].matrix.to_translation())]
    frames.append(row)
for s, at, hits in (("R", 24, (FIRST, LAST)), ("L", 18, (LAST,))):
    fist = lambda f: Vector(frames[f][at:at + 3])
    for hit in hits:
        h = round(hit * FPS); near = range(h - 12, h + 6); speed = {f: (fist(f) - fist(f - 1)).length * FPS for f in near}
        top = max(speed, key=speed.get)
        print(f"fist {s} at frame {h}: {tuple(round(v, 1) for v in fist(h))}, fastest at frame {top} ({speed[top]:.0f} m/s)")
        if top != h: problems.append(f"fist {s} is fastest at frame {top}, not as it lands ({h})")
        if abs(fist(h).z - REACH) > 0.05: problems.append(f"fist {s} lands at {fist(h)}")
for part, list_ in plates.items(): print(f"{part}: {len(list_)} plates, {sum(len(p[1]) for p in list_)} triangles")

if option("--audit"):
    exec(open(option("--audit")).read())
    scene.frame_start, scene.frame_end = 0, round(LENGTH * FPS)
    audit("Ember King", engine="godot", loop=False)

flat = lambda verts: [round(c, 3) for v in verts for c in v]
path = os.path.join(ROOT, "apps/client/public/anim/ember-king.json")
with open(path, "w", newline="\n") as f:
    json.dump({"fps": FPS, "arm": ARM, "joints": JOINTS, "shoulder": {s: list(v) for s, v in SHOULDER.items()}, "frames": frames,
        "plates": {p: [{"v": flat(v), "f": [i for t in fs for i in t], "o": o, "r": round(r, 3)} for v, fs, o, r in l] for p, l in plates.items()},
        "cores": {p: [{"v": flat(v), "f": [i for t in fs for i in t]} for v, fs, _ in l] for p, l in cores.items()}}, f, separators=(",", ":"))
print("wrote", path, os.path.getsize(path) // 1024, "KB")
for p in problems: print("PROBLEM", p)

if option("--blend") or option("--still"):
    def paint(name, colour, glow=0.0):
        m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*colour, 1); b.inputs["Roughness"].default_value = 0.85
        if glow: b.inputs["Emission Color"].default_value = (*colour, 1); b.inputs["Emission Strength"].default_value = glow
        return m
    rock, fire = paint("crust", (0.03, 0.024, 0.022)), paint("core", (1.0, 0.33, 0.03), 3.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    for source, material in ((plates, rock), (cores, fire)):
        for part, list_ in source.items():
            for bone_name in ([f"{part}.L", f"{part}.R"] if part in ("upper", "fore") else ["hand.L", "hand.R"] if part == "fist" else [part]):
                bm = bmesh.new()
                for verts, faces, *_ in list_:
                    made = [bm.verts.new(swap(v) if part not in ("upper", "fore") else (v.x, v.y, v.z)) for v in verts]
                    for t in faces: bm.faces.new([made[i] for i in t])
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
                mesh = bpy.data.meshes.new(f"{part} {material.name}"); bm.to_mesh(mesh); bm.free(); mesh.materials.append(material)
                o = bpy.data.objects.new(f"{bone_name} {material.name}", mesh); scene.collection.objects.link(o)
                o.parent, o.parent_type, o.parent_bone = rig, "BONE", bone_name
                o.location = (0, -rig.data.bones[bone_name].length, 0)
    if option("--still"):
        scene.render.engine = "BLENDER_EEVEE"; scene.render.resolution_x, scene.render.resolution_y = 480, 400
        scene.world = bpy.data.worlds.new("w"); scene.world.use_nodes = True; scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.42, 0.5, 1)
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
        cam.location = swap((17, 6.5, 9)); cam.rotation_euler = (swap((0, 4.6, 1.5)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        light = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); light.data.energy = 3; light.rotation_euler = (0.7, 0.3, 0.9); scene.collection.objects.link(light)
        for f in (6, 14, 20, 31, 34, 36, 40, 52, 66, 70, 72, 85):
            scene.frame_set(f); scene.render.filepath = f"{os.path.abspath(option('--still'))}-{f:03d}.png"; bpy.ops.render.render(write_still=True)
    if option("--blend"): bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(option("--blend")))
sys.exit(1 if problems else 0)
