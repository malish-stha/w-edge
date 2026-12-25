"""
The stage the heroes' moves are made on: a stand-in with the game's own joints,
and what turns a table of poses into keys, checks them and bakes them. Used by
signatures.py (the class arts), combos.py (the ordinary three-hit combos) and
moments.py (dodges, landings, falls and everything else between the blows).
"""
import bpy, json, math, os, sys
from bpy_extras.anim_utils import action_get_channelbag_for_slot
from mathutils import Euler, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
option = lambda name: ARGS[ARGS.index(name) + 1] if name in ARGS else None
TURN = math.tau
LEAN = 0.95  # the same as in character.ts
REST = dict(y=0, z=0, pitch=0.05, yaw=0, roll=0, head=0, aLx=-0.3, aLz=-0.25, eL=-0.5, aRx=-0.3, aRz=0.25, eR=-0.5,
            lL=-0.25, lR=0.25, kL=0.35, kR=0.2, cape=0.4, s=1, grip=2.4, draw=0)
# Which control holds each channel: bone, property, axis, and the sign Blender's space gives it.
HOLD = {"y": ("body", "location", 2, 1), "z": ("body", "location", 1, 1), "pitch": ("body", "rotation_euler", 0, -1), "yaw": ("body", "rotation_euler", 2, -1), "roll": ("body", "rotation_euler", 1, -1),
        "head": ("head", "rotation_euler", 0, -1), "grip": ("weapon", "rotation_euler", 0, -1), "cape": ("extra", "location", 0, 1), "s": ("extra", "location", 1, 1), "draw": ("extra", "location", 2, 1)}
for s in "LR":
    HOLD |= {f"a{s}x": (f"arm.{s}", "rotation_euler", 0, -1), f"a{s}z": (f"arm.{s}", "rotation_euler", 1, -1), f"e{s}": (f"fore.{s}", "rotation_euler", 0, -1), f"l{s}": (f"leg.{s}", "rotation_euler", 0, -1), f"k{s}": (f"shin.{s}", "rotation_euler", 0, -1)}
# Frames each channel trails the hips by on the way into a pose. The two arms differ, so they never move as one.
LAG = dict(y=0, z=0, pitch=0, yaw=0, roll=1, lL=0, lR=1, kL=1, kR=1, head=2, aLx=3, aLz=2, eL=4, aRx=1, aRz=2, eR=2, grip=3, cape=3, s=0, draw=0)

# --- The stand-in: the game's joints (see character.ts and hero.ts), every bone's axes the world's ------------

swap = lambda v: Vector((v[0], v[2], v[1]))
UPPER, SHIN = 0.31, 0.4
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rig = bpy.data.objects.new("Hero", bpy.data.armatures.new("Hero"))
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
JOINTS = {"root": ((0, 0, 0), None), "body": ((0, 1, 0), "root"), "head": ((0, 1.48, 0), "body"), "extra": ((0, 0, 0), "root")}
for s, k in (("L", -1), ("R", 1)):
    JOINTS |= {f"arm.{s}": ((k * 0.34, 1.38, 0), "body"), f"fore.{s}": ((k * 0.34, 1.38 - UPPER, 0), f"arm.{s}"), f"leg.{s}": ((k * 0.13, 0.78, 0), "body"), f"shin.{s}": ((k * 0.13, 0.4, 0), f"leg.{s}"), f"foot.{s}": ((k * 0.13, 0, 0), f"shin.{s}")}
JOINTS["weapon"] = ((0.34, 1.38 - 0.62, 0.05), "fore.R")
for name, (at, parent) in JOINTS.items():
    b = rig.data.edit_bones.new(name); b.head = swap(at); b.tail = b.head + Vector((0, 0.12, 0))
    if parent: b.parent = rig.data.edit_bones[parent]
bpy.ops.object.mode_set(mode="POSE")
for b in rig.pose.bones: b.rotation_mode = "YXZ"

names = list(REST)

def aimed(aim, **pose):
    """The pose with the weapon pointing `aim` (0 straight up, 1.57 level ahead), whatever the arm and the back are doing."""
    return {**pose, "grip": aim - pose["aRx"] - pose.get("pitch", REST["pitch"])}

# --- Archer: where the string is ---------------------------------------------------------------------------

ARM, FORE = 0.32, 0.3
def turn(x, y, z): return Euler((x, y, z), "ZXY").to_matrix()  # Babylon's order: z, then x, then y
def nock(pose):
    """The point of the string the arrow sits on, with the bow at the end of this arm (see character.ts)."""
    arm, fore, bow = turn(pose["aLx"], 0, pose["aLz"]), turn(pose["eL"], 0, 0), turn(math.pi / 2 - pose["eL"], 0, math.pi / 2 - 0.16)
    string = Vector((0, 0, -0.16 - 0.44 * pose["draw"]))
    return Vector((-0.34, 0.38, 0)) + arm @ (Vector((0, -ARM, 0)) + fore @ (Vector((0.04, ARM - 0.62, 0.06)) + bow @ string))
def hand(x, z, e): return Vector((0.34, 0.38, 0)) + turn(x, 0, z) @ (Vector((0, -ARM, 0)) + turn(e, 0, 0) @ Vector((0, -FORE, 0)))
def elbow(x, z): return Vector((0.34, 0.38, 0)) + turn(x, 0, z) @ Vector((0, -ARM, 0))
def on_string(**pose):
    """The same pose with the right hand put on the string: elbow high and behind it."""
    to = nock(pose)
    def cost(v): return (hand(*v) - to).length * 20 + max(0, v[2] + 0.02) * 9 + max(0, -2.7 - v[2]) * 9 - elbow(v[0], v[1]).y * 0.35 + elbow(v[0], v[1]).z * 0.35
    best = min(((x, z, e) for x in (-2.4, -1.6, -0.8, 0) for z in (-1.4, -0.7, 0, 0.7, 1.4) for e in (-2.2, -1.4, -0.6)), key=cost)
    step = 0.4
    while step > 0.002:
        near = min((tuple(best[i] + (d if i == n else 0) for i in range(3)) for n in range(3) for d in (-step, step)), key=cost)
        if cost(near) < cost(best): best = near
        else: step *= 0.6
    gap = (hand(*best) - to).length
    if gap > 0.12: print(f"note: the hand is {gap:.2f} m off the string at draw {pose['draw']}")
    return {**pose, "aRx": best[0], "aRz": best[1], "eR": best[2]}

# --- Guards ------------------------------------------------------------------------------------------------------

READY = {
    # Blade up in front, the off hand ready behind it.
    "saber": aimed(0.75, y=-0.1, pitch=0.12, yaw=0.32, head=0, aLx=-0.7, aLz=0.1, eL=-1.1, aRx=-0.85, aRz=0.15, eR=-0.7, lL=-0.5, kL=0.55, lR=0.42, kR=0.45),
    # The point at their throat, both hands on the shaft.
    "lancer": aimed(1.5, y=-0.14, pitch=0.16, yaw=0.5, head=0, aLx=-1.15, aLz=0.4, eL=-0.35, aRx=0.1, aRz=0.25, eR=-0.7, lL=-0.6, kL=0.65, lR=0.45, kR=0.55),
    # Behind the shield, sword cocked over the shoulder.
    "vanguard": aimed(0.35, y=-0.14, pitch=0.14, yaw=0.3, head=0, aLx=-0.95, aLz=0.45, eL=-0.7, aRx=-0.9, aRz=0.5, eR=-1.2, lL=-0.6, kL=0.7, lR=0.42, kR=0.5),
    # Side on, an arrow already on the string.
    "archer": on_string(y=-0.08, pitch=0.06, yaw=1.1, head=0, aLx=-0.6, aLz=-0.85, eL=-1.6, lL=-0.4, kL=0.45, lR=0.35, kR=0.35, grip=2.4, draw=0.1),
}
DRAWN = on_string(pitch=-0.02, yaw=1.35, head=-0.02, aLx=-0.12, aLz=-1.5, eL=0, grip=2.4, draw=1.42)
# The string gone, the hand thrown back past the ear by it.
LOOSED = dict(yaw=1.42, head=-0.02, aLx=-0.16, aLz=-1.56, eL=0, aRx=-0.5, aRz=1.55, eR=-1.3, grip=2.4)
# Over the shoulder for the next one, eyes still on them.
QUIVER = dict(yaw=1.25, aLx=-0.3, aLz=-1.2, eL=-0.3, aRx=-2.75, aRz=0.6, eR=-2.1, grip=2.4)

def perform(MOVES, FPS):
    """Key every move, check it, bake it: {move: a row of numbers for each frame}, and what is wrong with them."""
    scene.render.fps = FPS
    # --- Key ------------------------------------------------------------------------------------------

    rig.animation_data_create()
    actions = {}
    for name, (windup, end, poses) in MOVES.items():
        action = bpy.data.actions.new(name); actions[name] = action
        rig.animation_data.action = action
        for b in rig.pose.bones: b.location = (0, 0, 0); b.rotation_euler = (0, 0, 0)
        struck = {}
        for channel, (bone, prop, axis, sign) in HOLD.items():
            used = set()
            for n, (t, how, pose) in enumerate(poses):
                frame = round((t + windup) * FPS)
                # Never late for a strike, nor for the last frame, nor so late that the next pose is on top of it.
                gap = min(round((poses[n + 1][0] - t) * FPS) if n + 1 < len(poses) else 0, 99)
                late = 0 if how == "strike" or n in (0, len(poses) - 1) or (n + 1 < len(poses) and poses[n + 1][1] == "strike" and gap < 5 * FPS // 30) else min(LAG[channel] * FPS // 30, max(0, gap // 3))
                if frame + late in used: continue
                used.add(frame + late)
                whole = {**REST, **pose}; value = whole[channel]
                # Legs hang from a body that leans: turned back by most of it, both feet stay down.
                if channel in ("lL", "lR") and whole["y"] <= 0.1 and not whole.get("free"): value -= LEAN * max(0, whole["pitch"])
                value *= sign
                target = rig.pose.bones[bone]; v = getattr(target, prop); v[axis] = value
                target.keyframe_insert(prop, index=axis, frame=frame + late)
                struck[bone, prop, axis, frame + late] = how == "strike"
        for fc in action_get_channelbag_for_slot(action, rig.animation_data.action_slot).fcurves:
            bone = fc.data_path.split('"')[1]; prop = fc.data_path.rsplit(".", 1)[1]
            for k in fc.keyframe_points: k.interpolation = "BEZIER"; k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
            for a, b in zip(fc.keyframe_points, list(fc.keyframe_points)[1:]):
                if struck[bone, prop, fc.array_index, round(b.co.x)]: a.interpolation, a.easing = "QUART", "EASE_IN"
            fc.update()

    # --- Bake and check -------------------------------------------------------------------------------------

    baked, problems = {}, []
    def ground():
        """How far the body must rise or sink for the lower foot to rest on the floor, as the game works it out."""
        bpy.context.view_layer.update()
        return min(rig.pose.bones[f"foot.{s}"].matrix.translation.z for s in "LR")
    for name, (windup, end, poses) in MOVES.items():
        rig.animation_data.action = actions[name]
        rows = []
        for f in range(round((windup + end) * FPS) + 1):
            scene.frame_set(f); row = []
            for c in names:
                bone, prop, axis, sign = HOLD[c]
                row.append(round(getattr(rig.pose.bones[bone], prop)[axis] * sign, 3))
            rows.append(row)
        baked[name] = rows
        for t, how, _ in poses:
            if how != "strike": continue
            h = round((t + windup) * FPS)
            speed = lambda f: sum(abs(rows[f][names.index(c)] - rows[f - 1][names.index(c)]) for c in ("yaw", "aRx", "aRz", "aLx", "aLz", "eR", "pitch"))
            near = [f for f in range(max(1, h - 2), min(len(rows), h + 2))]
            top = max(near, key=speed)
            print(f"{name}: contact at frame {h}, fastest at {top} ({speed(top) * FPS:.0f} rad/s)")
            if top not in (h, h - 1): problems.append(f"{name} is fastest at frame {top}, not at contact ({h})")
        if option("--audit"):
            exec(open(option("--audit")).read(), globals())
            scene.frame_start, scene.frame_end = 0, len(rows) - 1
            audit("Hero", engine="godot", loop=False)
    if option("--still"): stills(MOVES, FPS, actions, baked)
    for p in problems: print("PROBLEM", p)
    return baked, problems

def stills(MOVES, FPS, actions, baked):
    folder = os.path.abspath(option("--still")); os.makedirs(folder, exist_ok=True)
    def paint(name, c):
        m = bpy.data.materials.new(name); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*c, 1); return m
    skin, left, right, steel = paint("body", (0.35, 0.42, 0.55)), paint("left", (0.2, 0.5, 0.8)), paint("right", (0.85, 0.35, 0.2)), paint("steel", (0.8, 0.82, 0.85))
    bpy.ops.object.mode_set(mode="OBJECT")
    def part(bone, size, at, mat):
        bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = swap(size); o.data.materials.append(mat)
        o.parent, o.parent_type, o.parent_bone = rig, "BONE", bone; o.location = swap(at) - Vector((0, 0.12, 0)); return o
    part("body", (0.4, 0.62, 0.22), (0, 0.12, 0), skin); part("head", (0.24, 0.28, 0.26), (0, 0.16, 0.02), skin); part("head", (0.08, 0.06, 0.1), (0, 0.14, 0.17), steel)
    for s, m in (("L", left), ("R", right)):
        part(f"arm.{s}", (0.11, UPPER, 0.11), (0, -UPPER / 2, 0), m); part(f"fore.{s}", (0.09, 0.31, 0.09), (0, -0.155, 0), m)
        part(f"leg.{s}", (0.14, 0.38, 0.14), (0, -0.19, 0), m); part(f"shin.{s}", (0.11, 0.4, 0.11), (0, -0.2, 0), m); part(f"foot.{s}", (0.1, 0.07, 0.26), (0, 0.02, 0.05), m)
    tool = part("weapon", (0.04, 1.4, 0.07), (0, 0.6, 0), steel)
    scene.render.engine = "BLENDER_WORKBENCH"; scene.display.shading.color_type = "MATERIAL"
    for m, c in ((skin, (0.35, 0.42, 0.55)), (left, (0.2, 0.5, 0.8)), (right, (0.85, 0.35, 0.2)), (steel, (0.85, 0.87, 0.9))): m.diffuse_color = (*c, 1)
    scene.render.resolution_x, scene.render.resolution_y = 200, 230
    bpy.ops.mesh.primitive_plane_add(size=9); floor = bpy.context.object; g = paint("floor", (0.1, 0.12, 0.12)); g.diffuse_color = (0.3, 0.34, 0.33, 1); floor.data.materials.append(g)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = 4.4
    for name, (windup, end, poses) in MOVES.items():
        rig.animation_data.action = actions[name]
        for view, eye in (("side", (-6, 1.6, 0.4)), ("game", (1.6, 2.6, -6))):
            cam.location = swap(eye); cam.rotation_euler = (swap((0, 1.55, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            for t, *_ in poses[1:-1]:
                fr = round((t + windup) * FPS); scene.frame_set(fr); rig.location.z = 0
                bpy.context.view_layer.update()
                lift = max(0, baked[name][fr][0]); body = rig.pose.bones["body"]
                rig.location.z = -min((rig.matrix_world @ rig.pose.bones[f"foot.{s}"].matrix).translation.z for s in "LR") + 0.03 + lift
                scene.render.filepath = f"{folder}/{name}-{view}-{fr:03d}.png"; bpy.ops.render.render(write_still=True)
