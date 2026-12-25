"""
The four class arts (key B): how each hero moves through theirs. Keyed in
Blender 5 on a stand-in with the game's own joints, baked for
apps/client/src/render/power-moves.ts.

  blender -b -P scripts/blender/signatures.py -- [--audit AUDIT.PY] [--still FOLDER]

Pose to pose, in the snappy style of the rest of the game: a fast coil, a hold,
one or two frames to contact, a pose worth freezing on. On the way into every
pose the hips lead, then the head and arms, the forearms, and the weapon last;
on a strike they all arrive together. Writes apps/client/src/render/signatures.ts.

Channels and units are those of `Pose` in power-moves.ts: radians, metres; an
arm's x negative swings it forward and up, a leg's x positive takes it back.
"""
import bpy, json, math, os, sys
from bpy_extras.anim_utils import action_get_channelbag_for_slot
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
option = lambda name: ARGS[ARGS.index(name) + 1] if name in ARGS else None
FPS = 30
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

# Every move: seconds of wind-up, seconds until control goes back, and its poses as (time, how it is reached, pose).
MOVES = {
    # The blade levelled at the eye; then six cuts, each from where the last one ended, one right round; off the ground; down.
    "echoes": (0.36, 1.95, [
        (-0.36, "auto", dict(pitch=0.1)),
        (-0.2, "auto", dict(y=-0.3, z=-0.16, pitch=0.16, yaw=1.2, head=0.04, aLx=-1.5, aLz=0.1, eL=-0.05, aRx=-1.75, aRz=1.35, eR=-1.7, lL=-0.95, kL=1.05, lR=0.55, kR=0.95, cape=0.7, s=0.95, grip=1.9)),
        (-0.05, "auto", dict(y=-0.36, z=-0.24, pitch=0.12, yaw=1.38, head=0.02, aLx=-1.55, aLz=0.16, eL=0, aRx=-1.8, aRz=1.5, eR=-1.95, lL=-1, kL=1.1, lR=0.6, kR=1.05, cape=0.5, s=0.93, grip=1.75)),
        (0, "strike", dict(y=-0.28, z=0.5, pitch=0.42, yaw=-0.75, head=-0.3, aLx=0.9, aLz=-0.75, eL=-0.4, aRx=-1.6, aRz=0.3, eR=0, lL=-1.4, kL=1.25, lR=1.05, kR=0.1, cape=2, s=1.1, grip=3.1)),
        (0.14, "strike", dict(y=-0.2, z=0.3, pitch=0.24, yaw=-1.35, roll=-0.12, head=-0.1, aLx=0.4, aLz=-1.2, eL=-0.5, aRx=-1.45, aRz=-0.75, eR=-0.1, lL=-1.1, kL=1, lR=0.9, kR=0.3, cape=1.7, s=1.03, grip=3.05)),
        (0.31, "strike", dict(y=-0.1, z=0.22, pitch=-0.05, yaw=0.95, roll=0.16, head=-0.15, aLx=0.6, aLz=-0.9, eL=-0.7, aRx=-2.2, aRz=1.35, eR=0, lL=-0.8, kL=0.7, lR=0.8, kR=0.35, cape=1.8, s=1.06, grip=3.1)),
        (0.46, "strike", dict(y=-0.34, z=0.36, pitch=0.6, yaw=-0.95, roll=-0.1, head=-0.4, aLx=0.8, aLz=-1, eL=-0.3, aRx=-0.8, aRz=-0.5, eR=0, lL=-1.35, kL=1.35, lR=0.95, kR=0.25, cape=1.9, s=1.02, grip=3.05)),
        (0.58, "strike", dict(y=0.12, z=0.2, pitch=0.1, yaw=-TURN - 0.2, head=-0.1, aLx=-0.9, aLz=-1.5, eL=-0.1, aRx=-1.5, aRz=1.4, eR=0, lL=-0.6, kL=0.8, lR=0.6, kR=0.7, cape=2, s=1.08, grip=3.05)),
        (0.68, "strike", dict(y=-0.05, z=0.24, pitch=-0.32, yaw=-TURN - 0.7, roll=0.1, head=-0.35, aLx=0.8, aLz=-0.8, eL=-0.5, aRx=-2.85, aRz=0.5, eR=0, lL=-0.85, kL=0.5, lR=0.85, kR=0.2, cape=1.9, s=1.12, grip=3.1)),
        (0.8, "auto", dict(y=-0.34, z=0.05, pitch=0.42, yaw=-TURN, head=-0.35, aLx=0.5, aLz=-0.6, eL=-0.6, aRx=-0.2, aRz=0.6, eR=-0.7, lL=-0.85, kL=1.4, lR=-0.1, kR=1.2, cape=0.9, s=0.86, grip=2.6)),
        (0.98, "auto", dict(y=1.75, z=0.05, pitch=-0.42, yaw=-TURN + 0.2, head=0.05, aLx=-2.85, aLz=0.15, eL=-0.8, aRx=-3, aRz=-0.05, eR=-0.9, lL=0.35, kL=1.2, lR=0.8, kR=1.5, cape=1.5, s=1.15, grip=2.1)),
        (1.14, "auto", dict(y=1.85, z=0, pitch=-0.6, yaw=-TURN + 0.26, head=0.2, aLx=-3.05, aLz=0.2, eL=-1, aRx=-3.2, aRz=-0.05, eR=-1.15, lL=0.55, kL=1.4, lR=1, kR=1.6, cape=1, s=1.08, grip=1.9)),
        (1.25, "strike", dict(y=-0.46, z=0.36, pitch=0.82, yaw=-TURN - 0.2, head=-0.5, aLx=-1.05, aLz=0.2, eL=0, aRx=-1.1, aRz=-0.1, eR=0, lL=-1.3, kL=1.45, lR=0.85, kR=0.35, cape=2, s=0.9, grip=2.8)),
        (1.36, "auto", dict(y=-0.5, z=0.36, pitch=0.9, yaw=-TURN - 0.26, head=-0.52, aLx=-0.92, aLz=0.16, eL=0, aRx=-0.96, aRz=-0.12, eR=0, lL=-1.35, kL=1.55, lR=0.85, kR=0.4, cape=1.1, s=0.94, grip=2.75)),
        (1.6, "auto", dict(y=-0.44, z=0.3, pitch=0.68, yaw=-TURN - 0.2, head=-0.45, aLx=-0.8, aLz=0.1, eL=-0.1, aRx=-0.9, aRz=-0.1, eR=-0.05, lL=-1.25, kL=1.4, lR=0.8, kR=0.4, cape=0.6, grip=2.75)),
        # The blade is flicked clean on the way up.
        (1.76, "auto", dict(y=-0.1, z=0.1, pitch=0.16, yaw=-TURN + 0.3, head=0.05, aLx=0.2, aLz=-0.5, eL=-0.5, aRx=-0.5, aRz=1.15, eR=-0.1, lL=-0.6, kL=0.6, lR=0.4, kR=0.3, cape=0.9, grip=2.9)),
        (1.95, "auto", dict(yaw=-TURN)),
    ]),
    # Down on one knee, the bow almost straight up, everything into the draw. Then nothing to do but watch it, and give the word.
    "volley": (0.55, 2.95, [
        (-0.55, "auto", dict(pitch=0.1, draw=0)),
        (-0.34, "auto", dict(y=-0.42, z=-0.05, pitch=-0.05, yaw=0.95, head=-0.4, aLx=-2.3, aLz=0.05, eL=-0.15, aRx=-2.1, aRz=0.2, eR=-1, lL=-1.3, kL=1.45, lR=0.25, kR=1.5, cape=0.6, s=0.95, draw=0.15)),
        (-0.1, "auto", dict(y=-0.46, z=-0.12, pitch=-0.34, yaw=1.2, head=-0.5, aLx=-2.55, aLz=0.15, eL=0, aRx=-2.15, aRz=1.2, eR=-2.1, lL=-1.35, kL=1.5, lR=0.3, kR=1.55, cape=0.8, s=1.05, draw=0.95)),
        (-0.034, "auto", dict(y=-0.46, z=-0.14, pitch=-0.38, yaw=1.25, head=-0.5, aLx=-2.6, aLz=0.15, eL=0, aRx=-2.15, aRz=1.3, eR=-2.2, lL=-1.35, kL=1.5, lR=0.3, kR=1.55, cape=0.8, s=1.07, draw=1)),
        (0, "strike", dict(y=-0.4, z=0.02, pitch=-0.16, yaw=1.0, head=-0.65, aLx=-2.75, aLz=0.05, eL=0, aRx=-1.3, aRz=2.1, eR=-0.3, lL=-1.3, kL=1.4, lR=0.3, kR=1.45, cape=1.8, s=1.14)),
        (0.12, "auto", dict(y=-0.4, z=0.04, pitch=-0.1, yaw=0.95, head=-0.68, aLx=-2.85, aLz=0, eL=-0.05, aRx=-0.6, aRz=2.0, eR=-0.15, lL=-1.3, kL=1.4, lR=0.3, kR=1.45, cape=1.5, s=1.04)),
        (0.45, "auto", dict(y=-0.36, z=0, pitch=-0.12, yaw=0.8, head=-0.62, aLx=-2.5, aLz=-0.1, eL=-0.2, aRx=-0.2, aRz=1.2, eR=-0.4, lL=-1.25, kL=1.35, lR=0.3, kR=1.35, cape=0.9)),
        # Up off the knee, the bow coming down as the free hand goes up.
        (1.0, "auto", dict(y=-0.05, z=-0.04, pitch=-0.2, yaw=0.25, head=-0.6, aLx=-0.9, aLz=-0.7, eL=-0.4, aRx=-1.6, aRz=0.9, eR=-0.7, lL=-0.55, kL=0.5, lR=0.4, kR=0.45, cape=0.9)),
        (1.6, "auto", dict(y=0, z=-0.06, pitch=-0.26, yaw=0.1, head=-0.55, aLx=0.3, aLz=-0.9, eL=-0.4, aRx=-2.95, aRz=0.25, eR=-0.15, lL=-0.4, kL=0.25, lR=0.4, kR=0.25, cape=1.3, s=1.05)),
        (2.15, "auto", dict(y=0.05, z=-0.18, pitch=-0.42, yaw=0.4, head=-0.45, aLx=0.45, aLz=-1, eL=-0.4, aRx=-3.25, aRz=0.4, eR=-0.55, lL=-0.4, kL=0.25, lR=0.5, kR=0.45, cape=1.1, s=1.12)),
        (2.3, "strike", dict(y=-0.36, z=0.34, pitch=0.5, yaw=-0.6, head=-0.45, aLx=0.95, aLz=-1, eL=-0.2, aRx=-1.05, aRz=0.1, eR=0, lL=-1.3, kL=1.35, lR=0.9, kR=0.35, cape=2, s=0.95)),
        (2.42, "auto", dict(y=-0.4, z=0.34, pitch=0.58, yaw=-0.68, head=-0.5, aLx=1.05, aLz=-1.05, eL=-0.15, aRx=-0.85, aRz=0.05, eR=0, lL=-1.35, kL=1.45, lR=0.9, kR=0.4, cape=1.2, s=0.97)),
        (2.7, "auto", dict(y=-0.3, z=0.25, pitch=0.36, yaw=-0.45, head=-0.4, aLx=0.6, aLz=-0.8, eL=-0.3, aRx=-0.8, aRz=0.15, eR=-0.15, lL=-1.05, kL=1.1, lR=0.75, kR=0.4, cape=0.7)),
        (2.95, "auto", dict()),
    ]),
    # He gets both hands under them, hauls until his back bows, forces them wide, and brings his palms together.
    "gates": (0.5, 1.95, [
        (-0.5, "auto", dict(pitch=0.1)),
        (-0.28, "auto", dict(y=-0.5, z=0.1, pitch=1.02, head=-0.45, aLx=-0.95, aLz=-0.75, eL=-0.15, aRx=-0.95, aRz=0.7, eR=-0.15, lL=-1.1, kL=1.6, lR=-0.35, kR=1.45, cape=0.5, s=0.9, grip=2.6)),
        (-0.04, "auto", dict(y=-0.55, z=0.06, pitch=1.12, head=-0.4, aLx=-1, aLz=-0.6, eL=-0.35, aRx=-1, aRz=0.55, eR=-0.35, lL=-1.2, kL=1.75, lR=-0.45, kR=1.6, cape=0.4, s=0.86, grip=2.6)),
        (0, "strike", dict(y=-0.45, z=0, pitch=0.78, head=-0.45, aLx=-1, aLz=-0.95, eL=-0.5, aRx=-1, aRz=0.9, eR=-0.45, lL=-1.1, kL=1.55, lR=-0.25, kR=1.4, cape=1.2, s=0.94, grip=2.6)),
        (0.42, "auto", dict(y=0.02, z=-0.14, pitch=-0.36, head=-0.35, aLx=-1.2, aLz=-1.85, eL=-0.55, aRx=-1.15, aRz=1.8, eR=-0.5, lL=-0.6, kL=0.45, lR=0.45, kR=0.5, cape=1.6, s=1.12, grip=2.4)),
        (0.55, "auto", dict(y=-0.04, z=-0.1, pitch=-0.26, head=-0.3, aLx=-1.15, aLz=-1.65, eL=-0.7, aRx=-1.1, aRz=1.6, eR=-0.65, lL=-0.65, kL=0.55, lR=0.45, kR=0.55, cape=1.1, s=1.03, grip=2.4)),
        (0.98, "auto", dict(y=0, z=-0.26, pitch=-0.48, head=-0.1, aLx=-0.9, aLz=-2.0, eL=-0.35, aRx=-0.85, aRz=1.95, eR=-0.3, lL=-0.7, kL=0.4, lR=0.5, kR=0.75, cape=0.8, s=1.1, grip=2.3)),
        (1.08, "auto", dict(y=0, z=-0.28, pitch=-0.52, head=-0.05, aLx=-0.85, aLz=-2.1, eL=-0.3, aRx=-0.8, aRz=2.05, eR=-0.25, lL=-0.7, kL=0.4, lR=0.5, kR=0.8, cape=0.7, s=1.12, grip=2.3)),
        (1.15, "strike", dict(y=-0.3, z=0.36, pitch=0.46, head=-0.35, aLx=-1.62, aLz=0.3, eL=-0.05, aRx=-1.55, aRz=-0.28, eR=-0.05, lL=-1.3, kL=1.25, lR=0.95, kR=0.2, cape=2.1, s=0.94, grip=2.7)),
        (1.26, "auto", dict(y=-0.34, z=0.4, pitch=0.56, head=-0.4, aLx=-1.5, aLz=0.36, eL=0, aRx=-1.45, aRz=-0.34, eR=0, lL=-1.35, kL=1.35, lR=0.95, kR=0.25, cape=1.2, s=0.97, grip=2.7)),
        (1.55, "auto", dict(y=-0.28, z=0.28, pitch=0.36, head=-0.3, aLx=-1.4, aLz=0.2, eL=-0.15, aRx=-1.3, aRz=-0.16, eR=-0.2, lL=-1.15, kL=1.15, lR=0.8, kR=0.3, cape=0.7, grip=2.6)),
        (1.95, "auto", dict()),
    ]),
    # The spear trails behind, down where it sleeps; one rising thrust calls it out; then the point leads it up, over, and down.
    "leviathan": (0.45, 2.15, [
        (-0.45, "auto", dict(pitch=0.1)),
        (-0.24, "auto", dict(y=-0.42, z=-0.16, pitch=0.42, yaw=1.35, head=-0.2, aLx=-1.3, aLz=0.35, eL=-0.3, aRx=0.75, aRz=0.75, eR=-0.35, lL=-1.05, kL=1.4, lR=0.45, kR=1.2, cape=0.6, s=0.92, grip=2.75)),
        (-0.04, "auto", dict(y=-0.48, z=-0.24, pitch=0.5, yaw=1.6, head=-0.2, aLx=-1.25, aLz=0.5, eL=-0.4, aRx=0.95, aRz=0.85, eR=-0.4, lL=-1.1, kL=1.5, lR=0.45, kR=1.35, cape=0.45, s=0.89, grip=2.75)),
        (0, "strike", dict(y=-0.1, z=0.46, pitch=0.06, yaw=-0.85, head=-0.4, aLx=1, aLz=-0.6, eL=-0.4, aRx=-2.05, aRz=0.35, eR=0, lL=-1.2, kL=0.95, lR=1.05, kR=0.05, cape=2.1, s=1.14, grip=3.08)),
        (0.12, "auto", dict(y=-0.06, z=0.48, pitch=-0.02, yaw=-1, head=-0.42, aLx=1.1, aLz=-0.7, eL=-0.3, aRx=-2.25, aRz=0.28, eR=0, lL=-1.15, kL=0.9, lR=1.05, kR=0.05, cape=1.5, s=1.06, grip=3.05)),
        # The point draws the arch it follows.
        (0.5, "auto", dict(y=0.02, z=0.1, pitch=-0.18, yaw=-0.2, head=-0.5, aLx=0.2, aLz=-1, eL=-0.5, aRx=-2.8, aRz=0.75, eR=-0.1, lL=-0.6, kL=0.45, lR=0.55, kR=0.3, cape=1.2, s=1.04, grip=2.95)),
        (0.82, "auto", dict(y=-0.32, z=0, pitch=0.2, yaw=0.25, head=-0.5, aLx=-1.9, aLz=-0.1, eL=-1, aRx=-2.4, aRz=0.5, eR=-1, lL=-0.8, kL=1.35, lR=0, kR=1.2, cape=0.8, s=0.88, grip=2.6)),
        (1.06, "auto", dict(y=1.5, z=-0.02, pitch=-0.46, yaw=0.3, head=-0.05, aLx=-2.95, aLz=0.18, eL=-0.7, aRx=-3.05, aRz=-0.02, eR=-0.8, lL=0.3, kL=1.15, lR=0.8, kR=1.45, cape=1.4, s=1.16, grip=2.2)),
        (1.24, "auto", dict(y=1.6, z=-0.05, pitch=-0.62, yaw=0.36, head=0.1, aLx=-3.15, aLz=0.22, eL=-0.9, aRx=-3.25, aRz=-0.02, eR=-1, lL=0.5, kL=1.35, lR=0.95, kR=1.6, cape=0.9, s=1.09, grip=2)),
        (1.35, "strike", dict(y=-0.52, z=0.3, pitch=0.86, yaw=-0.2, head=-0.55, aLx=-0.95, aLz=0.25, eL=-0.1, aRx=-0.85, aRz=-0.08, eR=0, lL=-1.35, kL=1.6, lR=0.6, kR=1.15, cape=2.1, s=0.88, grip=2.7)),
        (1.47, "auto", dict(y=-0.56, z=0.3, pitch=0.95, yaw=-0.25, head=-0.58, aLx=-0.85, aLz=0.22, eL=-0.05, aRx=-0.75, aRz=-0.1, eR=0, lL=-1.4, kL=1.7, lR=0.6, kR=1.25, cape=1.2, s=0.93, grip=2.65)),
        (1.8, "auto", dict(y=-0.48, z=0.26, pitch=0.7, yaw=-0.2, head=-0.5, aLx=-0.8, aLz=0.2, eL=-0.15, aRx=-0.75, aRz=-0.05, eR=-0.1, lL=-1.25, kL=1.5, lR=0.55, kR=1.05, cape=0.6, grip=2.65)),
        (2.15, "auto", dict()),
    ]),
}

# --- The stand-in: the game's joints (see character.ts and hero.ts), every bone's axes the world's ------------

swap = lambda v: Vector((v[0], v[2], v[1]))
UPPER, SHIN = 0.31, 0.4
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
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
            late = 0 if how == "strike" or n in (0, len(poses) - 1) or (n + 1 < len(poses) and poses[n + 1][1] == "strike" and gap < 5) else min(LAG[channel], max(0, gap // 3))
            if frame + late in used: continue
            used.add(frame + late)
            whole = {**REST, **pose}; value = whole[channel]
            # Legs hang from a body that leans: turned back by most of it, both feet stay down.
            if channel in ("lL", "lR") and whole["y"] <= 0.1: value -= LEAN * max(0, whole["pitch"])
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

names, baked, problems = list(REST), {}, []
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
        exec(open(option("--audit")).read())
        scene.frame_start, scene.frame_end = 0, len(rows) - 1
        audit("Hero", engine="godot", loop=False)

path = os.path.join(ROOT, "apps/client/src/render/signatures.ts")
with open(path, "w", newline="\n", encoding="utf8") as f:
    f.write("// Generated by scripts/blender/signatures.py. Edit the poses there.\n")
    f.write('import type { ClassArtKind } from "@worlds-edge/shared";\n\n')
    f.write(f"export const CLIP_FPS = {FPS};\n/** What each number in a frame is. */\nexport const CLIP_CHANNELS = {json.dumps(names)} as const;\n")
    f.write("/** The class arts, frame by frame: `lead` seconds of wind-up, then on to the end; the frames each blow lands on. Thousandths of a radian or metre. */\n")
    f.write("export const CLIPS: Record<ClassArtKind, { lead: number; blows: number[]; frames: number[][] }> = {\n")
    for name, rows in baked.items():
        windup = MOVES[name][0]
        blows = [round((t + windup) * FPS) for t, how, _ in MOVES[name][2] if how == "strike"]
        f.write(f"  {name}: {{ lead: {windup}, blows: {json.dumps(blows)}, frames: [\n")
        for r in rows: f.write("    [" + ",".join(str(round(v * 1000)) for v in r) + "],\n")
        f.write("  ] },\n")
    f.write("};\n")
print("wrote", path, os.path.getsize(path) // 1024, "KB")
for p in problems: print("PROBLEM", p)

# --- Stills ----------------------------------------------------------------------------------------------------

if option("--still"):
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
sys.exit(1 if problems else 0)
