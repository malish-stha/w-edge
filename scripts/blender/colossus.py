"""
The Drowned Colossus's animations, made in Blender 5 and played by
apps/client/src/render/colossus.ts.

  blender -b -P scripts/blender/colossus.py -- [--blend FILE] [--audit AUDIT.PY]

Builds a rig (hips, chest, head, and arms that stretch), keys each move pose to
pose, checks where and when the blows land, and writes
apps/client/public/anim/colossus.json. --blend saves the scene, with stand-in
blocks, to look at in Blender.

Poses are written in the game's own space: x right, y up, z out of its chest
toward the entry platform; metres, seconds, degrees. Blender's space is the same
with y and z swapped, which also turns left-handed into right-handed.
"""
import bpy, json, math, os, sys
from bpy_extras.anim_utils import action_get_channelbag_for_slot
from mathutils import Quaternion, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
option = lambda name: ARGS[ARGS.index(name) + 1] if name in ARGS else None
FPS = 30

swap = lambda v: Vector((v[0], v[2], v[1]))
swap_turn = lambda q: Quaternion((q.w, -q.x, -q.z, -q.y))  # its own inverse
def turn(pitch=0, yaw=0, roll=0):
    """Lean forward, turn toward +x, tip toward -x."""
    axis = lambda a, d: Quaternion(a, math.radians(d))
    return axis((0, 1, 0), yaw) @ axis((1, 0, 0), pitch) @ axis((0, 0, 1), roll)

# --- The rig --------------------------------------------------------------------------------------

JOINTS = {"root": (0, 0, -1), "hips": (0, 7, -1), "chest": (0, 10.5, -1), "head": (0, 23, -0.7)}
SHOULDER = {"R": Vector((10.5, 21, -0.6)), "L": Vector((-10.5, 21, -0.6))}
ELBOW = {"R": Vector((14.2, 12.4, 0.2)), "L": Vector((-14.2, 12.4, 0.2))}
HAND = {"R": Vector((12.2, 3.4, 3.4)), "L": Vector((-12.2, 3.4, 3.4))}
CONTROLS = ["hips", "chest", "head", "elbow.L", "hand.L", "elbow.R", "hand.R"]
"""Half a fist's height: a slam stops this far above the platform (y 8)."""
FIST = 2.6

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
rig = bpy.data.objects.new("Colossus", bpy.data.armatures.new("Colossus"))
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
def bone(name, head, parent=None, tail=None):
    b = rig.data.edit_bones.new(name)
    b.head = swap(head)
    b.tail = swap(tail) if tail is not None else b.head + Vector((0, 1, 0))  # controls rest square to the world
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

# --- Moves ----------------------------------------------------------------------------------------

class Move:
    """
    A key's `ease` says how the control arrives there: AUTO glides in, STRIKE
    keeps speeding up until it lands, THROUGH keeps the speed it already has.
    """
    def __init__(self, name, length, loop=False, hit=None):
        self.name, self.length, self.loop, self.hit = name, length, loop, hit
        self.keys = {c: [] for c in CONTROLS}
        self.aim = [(0, 0)]

    def body(self, t, hips=(0, 0, 0), pitch=0, yaw=0, roll=0, ease="AUTO", lag=0.0):
        """The hips lead and the chest follows `lag` seconds later."""
        self.keys["hips"].append((t, (Vector(hips), turn(pitch * 0.2, yaw * 0.25, roll * 0.3)), ease))
        self.keys["chest"].append((min(self.length, t + lag), turn(pitch * 0.8, yaw * 0.75, roll * 0.7), ease))
        return self

    def head(self, t, pitch=0, yaw=0, roll=0, ease="AUTO"):
        self.keys["head"].append((t, turn(pitch, yaw, roll), ease)); return self

    def hand(self, s, t, at=None, bend=None, ease="AUTO", late=0.07):
        """A fist, its elbow trailing it. `bend` pushes the elbow off the straight line; no position means at rest."""
        side = 1 if s == "R" else -1
        if at is None: at, elbow = HAND[s], ELBOW[s]
        else:
            at = Vector(at)
            elbow = SHOULDER[s].lerp(at, 0.5) + Vector(bend if bend is not None else (side * 3, 0, -1.5))
        self.keys[f"hand.{s}"].append((t, at, ease))
        still = ease != "AUTO" or t in (0, self.length)
        self.keys[f"elbow.{s}"].append((t if still else min(self.length, t + late), elbow, ease))
        return self

    def rest(self, t):
        self.body(t).head(t).hand("L", t).hand("R", t); return self

    def bake(self):
        action = bpy.data.actions.new(self.name)
        action.use_fake_user = True
        rig.animation_data_create().action = action
        arrivals = {}
        for control, keys in self.keys.items():
            pose, rest = rig.pose.bones[control], rig.data.bones[control].head_local
            last = None
            for t, value, ease in sorted(keys, key=lambda k: k[0]):
                frame = round(t * FPS)
                arrivals[control, frame] = ease
                if control.startswith(("hand", "elbow")):
                    pose.location = swap(value) - rest
                    pose.keyframe_insert("location", frame=frame)
                    continue
                if control == "hips":
                    pose.location = swap(value[0]); pose.keyframe_insert("location", frame=frame)
                    value = value[1]
                q = swap_turn(value)
                if last and q.dot(last) < 0: q.negate()
                pose.rotation_quaternion = last = q
                pose.keyframe_insert("rotation_quaternion", frame=frame)
        for fc in action_get_channelbag_for_slot(action, rig.animation_data.action_slot).fcurves:
            control = fc.data_path.split('"')[1]
            for k in fc.keyframe_points:
                k.interpolation = "BEZIER"; k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
            for a, b in zip(fc.keyframe_points, list(fc.keyframe_points)[1:]):
                ease = arrivals[control, round(b.co.x)]
                if ease == "STRIKE": a.interpolation, a.easing = "QUAD", "EASE_IN"
                elif ease == "THROUGH": a.interpolation = "LINEAR"
            if self.loop: fc.modifiers.new("CYCLES")  # the ends share one tangent
            fc.update()
        self.action = action
        return self

moves = []
def move(*args, **kw):
    moves.append(Move(*args, **kw)); return moves[-1]

# Standing: a slow breath, the weight rolling from leg to leg, arms swinging a beat behind.
m = move("idle", 6, loop=True)
for t, side in ((0, 0), (1.5, 1), (3, 0), (4.5, -1), (6, 0)):
    breath = 1 if side else 0
    m.body(t, (side * 0.35, -0.2 * breath, 0), pitch=1.6 * breath, yaw=side * 2.2, roll=-side * 1.6, lag=0 if t in (0, 6) else 0.15)
    m.head(t, pitch=-1.5 * breath, yaw=-side * 3)
for s, k, late in (("R", 1, 0), ("L", -1, 0.3)):
    for t, out, fwd, up in ((0, 0, 0.5, 0), (1.9, k * 0.5, 1.1, 0.4), (3.3, 0, 0, 0), (4.9, -k * 0.5, -0.9, 0.4), (6, 0, 0.5, 0)):
        m.hand(s, t if t in (0, 6) else t + late, HAND[s] + Vector((out, up, fwd)), ELBOW[s] - SHOULDER[s].lerp(HAND[s], 0.5))

# The slam, straight ahead with the right fist; the game turns and mirrors it toward the platform.
# Weight drops onto the far leg, the fist climbs overhead and hangs, then the whole body throws it.
m = move("slam", 4.4, hit=2.5).rest(0)
m.body(0.5, (-1.4, -0.9, 0.3), pitch=5, yaw=-8, roll=6, lag=0.1).body(1.5, (-0.9, 0.3, -1.6), pitch=-9, yaw=20, roll=5, lag=0.13)
m.body(2.2, (-0.7, 0.5, -1.9), pitch=-12, yaw=24, roll=4, lag=0).body(2.5, (0.9, -1.2, 1.8), pitch=12, yaw=-15, roll=-4, ease="STRIKE")
m.body(2.7, (1, -1.5, 2), pitch=14, yaw=-17, roll=-5).body(3.2, (0.6, -0.9, 1.2), pitch=9, yaw=-11, roll=-3, lag=0.05).body(4.0, (-0.1, 0.15, -0.2), pitch=-1.5, yaw=2, lag=0.1).body(4.4)
m.head(0.5, pitch=4, yaw=8).head(1.6, pitch=8, yaw=-14).head(2.2, pitch=12, yaw=-18).head(2.5, pitch=2, yaw=8, ease="STRIKE").head(2.75, pitch=10, yaw=10).head(3.4, pitch=3, yaw=5).head(4.4)
m.hand("R", 0.5, (14, 2.4, -2.5)).hand("R", 1.5, (15, 34, -9), (4, -1, 1)).hand("R", 2.2, (9, 41, -7), (5, 0, 2))
m.hand("R", 2.4, (4, 37, 24), (2, 7, -3), "STRIKE").hand("R", 2.5, (0, 8 + FIST, 42), (1, 11, 0), "THROUGH")
m.hand("R", 2.6, (0, 8 + FIST - 0.5, 42), (1, 7, 0)).hand("R", 3.1, (0, 8 + FIST - 0.4, 41.6), (1, 5, 0)).hand("R", 3.45, (3, 14, 32), (4, 3, 0)).hand("R", 4.05, (13.4, 2.6, 5), (3, 0, -1)).hand("R", 4.4)
m.hand("L", 0.55, (-13.4, 3.4, 5)).hand("L", 1.6, (-15.5, 6.5, 8)).hand("L", 2.2, (-15, 8, 9.5)).hand("L", 2.5, (-16.5, 7, -5), ease="STRIKE").hand("L", 2.8, (-17, 8, -7)).hand("L", 3.6, (-13, 3.2, 1)).hand("L", 4.4)
m.aim = [(0, 0), (0.5, 0), (1.5, 0.75), (2.2, 1), (3.1, 1), (4.05, 0), (4.4, 0)]

# The sweep: it coils to its right, then both arms scythe a full circle between them.
def arc(m, s, t0, t1, a0, a1, r0, r1, y0, y1, ease):
    for i in range(1, 4):
        k = i / 3; a = math.radians(a0 + (a1 - a0) * k); r = r0 + (r1 - r0) * k; y = y0 + (y1 - y0) * k
        at = Vector((math.sin(a) * r, y, math.cos(a) * r))
        trail = math.radians(a0 + (a1 - a0) * k + 26)
        elbow = Vector((math.sin(trail) * r * 0.55, (y + 21) * 0.5, math.cos(trail) * r * 0.55))
        t = t0 + (t1 - t0) * (math.sqrt(k) if ease == "STRIKE" else k)
        m.hand(s, t, at, elbow - SHOULDER[s].lerp(at, 0.5), "THROUGH")
m = move("sweep", 3.9, hit=2.2).rest(0)
m.body(0.45, (1.2, -0.7, 0), pitch=3, yaw=-10, roll=-5, lag=0.1).body(1.5, (-1.3, -0.9, -0.6), pitch=6, yaw=34, roll=5, lag=0.12).body(1.95, (-1.5, -1.1, -0.8), pitch=8, yaw=39, roll=6)
m.body(2.4, (1.6, -0.6, 0.6), pitch=6, yaw=-36, roll=-6, ease="STRIKE").body(2.65, (1.8, -0.7, 0.7), pitch=7, yaw=-41, roll=-7).body(3.4, (0.2, 0.1, 0), yaw=4, lag=0.08).body(3.9)
m.head(0.45, yaw=8).head(1.6, pitch=4, yaw=-30).head(1.95, pitch=5, yaw=-33).head(2.4, pitch=3, yaw=22, ease="STRIKE").head(2.75, pitch=5, yaw=28).head(3.5, yaw=-3).head(3.9)
m.hand("R", 0.45, (13, 4, 8)).hand("R", 1.5, (20, 19, -9), (3, 3, -2)).hand("R", 1.93, (21.5, 20, -11), (3, 3, -2))
arc(m, "R", 1.93, 2.2, 117, 0, 24, 27, 20, 12, "STRIKE"); arc(m, "R", 2.2, 2.42, 0, -95, 27, 23, 12, 13, "THROUGH")
m.hand("R", 2.8, (-17, 14, -7), (6, 4, 8)).hand("R", 3.3, (6, 9, 16)).hand("R", 3.9)
m.hand("L", 0.5, (-14, 4, -2)).hand("L", 1.5, (-7, 16, 15), (-4, 1, 1)).hand("L", 1.93, (-5, 17, 17), (-4, 1, 1))
arc(m, "L", 1.93, 2.2, -16, -180, 18, 27, 17, 12, "STRIKE"); arc(m, "L", 2.2, 2.42, -180, -262, 27, 23, 12, 14, "THROUGH")
m.hand("L", 2.8, (20, 15, -7), (-6, 4, -8)).hand("L", 3.3, (-6, 14, -18), (-4, 2, -4)).hand("L", 3.9)

# Calling the wave: both fists climb together, then drive into the sea. The left one is a beat late on the way up.
m = move("call", 3.6, hit=2.0).rest(0)
m.body(0.45, (0, -1.3, 0.6), pitch=9, lag=0.1).body(1.4, (0, 0.8, -1.3), pitch=-10, yaw=3, lag=0.1).body(1.75, (0, 1, -1.5), pitch=-12, yaw=3).body(2.0, (0, -2, 1.2), pitch=12, yaw=-2, ease="STRIKE")
m.body(2.2, (0, -2.4, 1.4), pitch=14, yaw=-2).body(2.8, (0, -1.4, 0.8), pitch=8, lag=0.08).body(3.6)
m.head(0.45, pitch=8).head(1.45, pitch=-14).head(1.75, pitch=-17).head(2.0, pitch=8, ease="STRIKE").head(2.3, pitch=14).head(2.9, pitch=-3).head(3.6)
for s, k, late in (("R", 1, 0), ("L", -1, 0.1)):
    m.hand(s, 0.45 + late, (k * 15, 1.5, 2)).hand(s, 1.4 + late, (k * 14, 37 - late * 20, -2), (k * 4, 0, 3)).hand(s, 1.75, (k * 13, 39 - late * 20, -3), (k * 4, 0, 3))
    m.hand(s, 2.0, (k * 13, 0, 15), (k * 4, 7, 2), "STRIKE").hand(s, 2.15, (k * 13, -2.5, 15.5), (k * 4, 4, 2)).hand(s, 2.75 + late, (k * 13, -2, 14), (k * 4, 3, 1)).hand(s, 3.6)

# An anchor snaps: a jerk away, then it catches itself.
m = move("flinch", 1.5).rest(0)
m.body(0.13, (-1, -0.4, -1), pitch=-9, yaw=13, roll=5, ease="STRIKE").body(0.45, (0.5, -0.6, 0.4), pitch=5, yaw=-5, roll=-3, lag=0.06).body(0.9, (-0.2, 0, 0), pitch=-1, yaw=1, lag=0.06).body(1.5)
m.head(0.2, pitch=-16, yaw=-14).head(0.55, pitch=9, yaw=7).head(1.0, pitch=-2).head(1.5)
m.hand("R", 0.23, (17, 8, -3)).hand("R", 0.65, (11.5, 2.6, 6)).hand("R", 1.5).hand("L", 0.3, (-15, 9, 9)).hand("L", 0.75, (-12, 2.8, 1)).hand("L", 1.5)

# The plate breaks: thrown back, arms flung wide, then it folds and braces.
BRACE = {"R": Vector((10.5, 5, 9)), "L": Vector((-11.5, 3, 7.5))}
SAG = dict(hips=(0.4, -1.8, 0.4), pitch=9, yaw=-4, roll=-3)
m = move("break", 1.9).rest(0)
m.body(0.13, (0, 0.3, -1.6), pitch=-14, yaw=5, ease="STRIKE").body(0.35, (0, 0.1, -1.9), pitch=-16, yaw=6).body(1.1, (0.5, -2.3, 0.7), pitch=12, yaw=-5, roll=-4, lag=0.1).body(1.9, **SAG)
m.head(0.2, pitch=-24).head(0.4, pitch=-27, roll=4).head(1.25, pitch=22, roll=-5).head(1.9, pitch=15, roll=-4)
for s, k, late in (("R", 1, 0), ("L", -1, 0.08)):
    m.hand(s, 0.2 + late, (k * 23, 19, -5), (0, 3, 2)).hand(s, 0.45 + late, (k * 24, 22, -7), (0, 3, 2)).hand(s, 1.15 + late, BRACE[s] + Vector((0, -1, 0.6)), (k * 4, 1, 1)).hand(s, 1.9, BRACE[s], (k * 4, 1.5, 1))

# Exposed: heaving for breath on its braced arms.
m = move("exposed", 2.4, loop=True)
for t, k in ((0, 0), (1.0, 1), (2.4, 0)):
    m.body(t, (0.4, -1.8 + k * 0.7, 0.4), pitch=9 - k * 5, yaw=-4 + k * 2, roll=-3, lag=0).head(t + k * 0.12, pitch=15 - k * 8, roll=-4)
    for s, d in (("R", 1), ("L", -1)): m.hand(s, t + (0.17 * k if s == "L" else 0), BRACE[s], (d * (4 + k * 0.8), 1.5 + k * 0.8, 1))

# The end: a last reach for the sky, then the weight goes out of it and it settles.
m = move("fall", 4.2).rest(0)
m.body(0.3, (0, 0.6, -1.2), pitch=-10, ease="STRIKE").body(1.0, (0.2, 0.7, -1.4), pitch=-12, yaw=5).body(2.1, (0.8, -4.4, 1), pitch=15, yaw=-6, roll=-6, ease="STRIKE").body(2.4, (0.8, -3.9, 0.9), pitch=13, yaw=-5, roll=-5).body(4.2, (0.8, -4.3, 1), pitch=15, yaw=-6, roll=-6)
m.head(0.4, pitch=-20).head(1.1, pitch=-24).head(2.2, pitch=26, roll=-8).head(2.55, pitch=20, roll=-7).head(4.2, pitch=25, roll=-9)
m.hand("R", 0.4, (17, 14, 6)).hand("R", 1.1, (12, 38, 6), (4, 0, 3)).hand("R", 2.0, (15, 0, 13), (4, 4, 0), "STRIKE").hand("R", 2.5, (15.5, -3.4, 13), (3, 1, 0)).hand("R", 4.2, (15.5, -4, 13), (3, 0, 0))
m.hand("L", 0.6, (-15, 7, 7)).hand("L", 1.2, (-16, 9, 8)).hand("L", 2.2, (-16, -1, 9), (-3, 2, 0), "STRIKE").hand("L", 2.7, (-16, -4, 9), (-3, 0, 0)).hand("L", 4.2, (-16, -4.4, 9), (-3, 0, 0))

# --- Bake, check, write ---------------------------------------------------------------------------

def lookup(keys, t):
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if t0 <= t <= t1:
            k = (t - t0) / (t1 - t0); k = k * k * (3 - 2 * k)
            return v0 + (v1 - v0) * k
    return keys[-1][1]

out, problems = {}, []
for m in moves:
    m.bake()
    frames = []
    for f in range(round(m.length * FPS) + 1):
        scene.frame_set(f)
        row = []
        for name in ("hips", "chest", "head"):
            # Relative to its parent, so the game can add its own turn on top.
            p = rig.pose.bones[name]
            q = swap_turn(p.matrix_basis.to_quaternion())
            if name == "hips": row += [round(v, 3) for v in swap(p.matrix_basis.to_translation())]
            row += [round(v, 4) for v in (q.x, q.y, q.z, q.w)]
        for name in CONTROLS[3:]:
            row += [round(v, 2) for v in swap(rig.pose.bones[name].matrix.to_translation())]
        row.append(round(lookup(m.aim, f / FPS), 3))
        frames.append(row)
    out[m.name] = {"length": m.length, "loop": m.loop, "hit": m.hit, "frames": frames}
    hand = lambda f: Vector(frames[f][24:27])
    speed = [(hand(f) - hand(f - 1)).length * FPS for f in range(1, len(frames))]
    if m.loop:
        gap = max(abs(a - b) for a, b in zip(frames[0], frames[-1]))
        if gap > 0.01: problems.append(f"{m.name}: loop doesn't close ({gap:.3f})")
    if m.hit:
        h = round(m.hit * FPS); fastest = speed.index(max(speed)) + 1
        print(f"{m.name}: lands at frame {h}, fist {tuple(round(v, 1) for v in hand(h))}, fastest at frame {fastest} ({max(speed):.0f} m/s)")
        if not h - 3 <= fastest <= h + 3: problems.append(f"{m.name}: the fist is fastest at frame {fastest}, not as it lands ({h})")
    if m.name == "slam" and (hand(75) - Vector((0, 8 + FIST, 42))).length > 0.1: problems.append(f"slam lands at {hand(75)}")
    if not m.loop and m.name not in ("break", "fall"):
        if max(abs(a - b) for a, b in zip(frames[-1][:23], out["idle"]["frames"][0][:23])) > 0.6: problems.append(f"{m.name}: doesn't return to rest")

if option("--audit"):
    exec(open(option("--audit")).read())
    for m in moves:
        rig.animation_data.action = m.action
        scene.frame_start, scene.frame_end = 0, round(m.length * FPS)
        print(f"--- {m.name}"); audit("Colossus", engine="godot", loop=m.loop)

path = os.path.join(ROOT, "apps/client/public/anim/colossus.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w", newline="\n") as f:
    json.dump({"fps": FPS, "joints": JOINTS, "shoulder": {s: list(v) for s, v in SHOULDER.items()}, "moves": out}, f, separators=(",", ":"))
print("wrote", path, os.path.getsize(path) // 1024, "KB")
for p in problems: print("PROBLEM", p)

if option("--blend"):
    for name, at, size in (("hips", (0, 7.5, -1), (12, 3, 7)), ("chest", (0, 15, -1), (11, 12, 7)), ("chest", (0, 21, -1), (18, 4, 7)), ("head", (0, 25.5, -0.5), (5, 5, 5)), ("hand.R", HAND["R"], (5, 5, 5)), ("hand.L", HAND["L"], (5, 5, 5))):
        bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
        bpy.ops.mesh.primitive_cube_add(size=1, location=swap(at)); block = bpy.context.object
        block.scale = swap(size); block.name = f"stand-in {name}"
        world = block.matrix_basis.copy()
        block.parent, block.parent_type, block.parent_bone = rig, "BONE", name
        rest = rig.matrix_world @ rig.data.bones[name].matrix_local; rest.translation = rig.data.bones[name].tail_local
        block.matrix_parent_inverse = rest.inverted(); block.matrix_basis = world
        bpy.context.view_layer.objects.active = rig
    rig.animation_data.action = bpy.data.actions["slam"]
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(option("--blend")))
sys.exit(1 if problems else 0)
