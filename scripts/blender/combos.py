"""
The ordinary three-hit combos, one for each weapon. Keyed in Blender 5 on the
stage in fight.py, baked for apps/client/src/render/power-moves.ts.

  blender -b -P scripts/blender/combos.py -- [--audit AUDIT.PY]

A basic attack answers the button at once, so there is hardly any wind-up: three
frames to coil, two to contact. The weight is in what follows. Each blow is
thrown from where the last one ended, so its follow-through is the next one's
wind-up, and the feet change places as the fighter walks in. Left alone, every
blow comes back to the class's guard. Writes apps/client/src/render/combos.ts.

Each class has two strings of three and throws them by turns: "saber-2b" is the
second blow of the saber's second string. Both keep the same time, since the
server decides when a blow lands. Units as in signatures.py.
"""
import json, math, os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fight import DRAWN, LOOSED, QUIVER, READY, REST, ROOT, aimed, names, on_string, perform

FPS = 60
F = 1 / FPS
TURN = math.tau
LEAD = 5 * F  # the server lands hits 1 and 2 at once: this is about when the news of it arrives

A, S = "auto", "strike"
MOVES = {
    # --- Saber: down across them, back up through them, and then from above ------------------------------------
    "saber-1": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.1, pitch=0.06, yaw=0.55, aLx=-1, aLz=0, eL=-0.7, aRx=-1.9, aRz=0.7, eR=-1.1, lL=-0.4, kL=0.5, lR=0.4, kR=0.5, grip=2)),
        (-2 * F, A, dict(y=-0.16, z=-0.14, pitch=-0.02, yaw=1.05, roll=0.1, head=0.02, aLx=-1.4, aLz=0.1, eL=-0.2, aRx=-2.45, aRz=1.1, eR=-1.5, lL=-0.5, kL=0.55, lR=0.5, kR=0.85, cape=0.6, s=0.97, grip=1.75)),
        (0, S, dict(y=-0.26, z=0.42, pitch=0.36, yaw=-0.5, roll=-0.1, head=-0.22, aLx=0.4, aLz=-0.9, eL=-0.4, aRx=-1.7, aRz=0.45, eR=0, lL=-1.2, kL=1.1, lR=1, kR=0.1, cape=1.8, s=1.07, grip=2.95)),
        (3 * F, S, dict(y=-0.3, z=0.46, pitch=0.46, yaw=-1.15, roll=-0.16, head=-0.25, aLx=0.85, aLz=-0.95, eL=-0.35, aRx=-0.85, aRz=-0.95, eR=-0.05, lL=-1.25, kL=1.2, lR=1, kR=0.12, cape=1.9, s=1.04, grip=3.1)),
        (7 * F, A, dict(y=-0.29, z=0.44, pitch=0.44, yaw=-1.28, roll=-0.17, head=-0.2, aLx=0.75, aLz=-0.95, eL=-0.45, aRx=-0.7, aRz=-1.2, eR=-0.3, lL=-1.2, kL=1.15, lR=1, kR=0.16, cape=1.3, s=0.99, grip=3)),
        (15 * F, A, dict(y=-0.24, z=0.32, pitch=0.34, yaw=-1.12, roll=-0.12, head=-0.12, aLx=0.45, aLz=-0.75, eL=-0.7, aRx=-0.65, aRz=-1.05, eR=-0.6, lL=-1, kL=1, lR=0.85, kR=0.3, cape=0.8, grip=2.7)),
        (27 * F, A, dict(y=-0.14, z=0.1, pitch=0.18, yaw=-0.2, head=0, aLx=-0.4, aLz=-0.2, eL=-1, aRx=-0.8, aRz=-0.2, eR=-0.7, lL=-0.65, kL=0.65, lR=0.55, kR=0.4, cape=0.6, grip=1.8)),
        (0.62, A, READY["saber"]),
    ]),
    # The right foot comes through, and the blade with it: hip to sky.
    "saber-2": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.24, z=0.2, pitch=0.36, yaw=-1.15, roll=-0.1, head=-0.1, aLx=0.2, aLz=-0.5, eL=-0.8, aRx=-0.62, aRz=-1.05, eR=-0.7, lL=-0.6, kL=1, lR=0.3, kR=0.8, cape=0.7, grip=2.7)),
        (-2 * F, A, dict(y=-0.34, z=0.05, pitch=0.44, yaw=-1.4, roll=-0.12, head=-0.12, aLx=-0.6, aLz=0.1, eL=-1, aRx=-0.4, aRz=-1.25, eR=-0.95, lL=-0.2, kL=1.1, lR=-0.2, kR=1.3, cape=0.6, s=0.93, grip=2.5)),
        (0, S, dict(y=-0.16, z=0.42, pitch=0.14, yaw=0.15, roll=0.08, head=-0.15, aLx=0.2, aLz=-1, eL=-0.4, aRx=-1.12, aRz=-0.3, eR=0, lL=0.95, kL=0.15, lR=-1.1, kR=0.95, cape=1.8, s=1.1, grip=3.05)),
        (3 * F, S, dict(y=-0.08, z=0.42, pitch=-0.14, yaw=0.95, roll=0.16, head=-0.02, aLx=0.65, aLz=-1.1, eL=-0.3, aRx=-2.05, aRz=1.05, eR=0, lL=0.95, kL=0.08, lR=-0.95, kR=0.7, cape=1.9, s=1.12, grip=3.12)),
        (7 * F, A, dict(y=-0.09, z=0.38, pitch=-0.2, yaw=1.12, roll=0.17, head=0.02, aLx=0.55, aLz=-1.05, eL=-0.45, aRx=-2.65, aRz=0.95, eR=-0.35, lL=0.9, kL=0.12, lR=-0.9, kR=0.68, cape=1.3, s=1.04, grip=2.8)),
        (15 * F, A, dict(y=-0.12, z=0.26, pitch=-0.1, yaw=0.9, roll=0.1, head=0, aLx=0.1, aLz=-0.7, eL=-0.8, aRx=-2.5, aRz=0.75, eR=-0.8, lL=0.7, kL=0.35, lR=-0.75, kR=0.7, cape=0.8, grip=2.35)),
        (28 * F, A, dict(y=-0.1, z=0.08, pitch=0.06, yaw=0.45, head=0, aLx=-0.5, aLz=-0.1, eL=-1, aRx=-1.4, aRz=0.35, eR=-0.85, lL=0.05, kL=0.5, lR=-0.1, kR=0.55, cape=0.6, grip=1.85)),
        (0.62, A, READY["saber"]),
    ]),
    # Off the ground, blade behind the head, and straight down through them.
    "saber-3": (0.15, 0.72, [
        (-0.15, A, dict(y=-0.2, z=0.15, pitch=0.1, yaw=0.7, aLx=-0.8, aLz=-0.3, eL=-0.8, aRx=-2.6, aRz=0.6, eR=-0.8, lL=0.1, kL=1, lR=-0.4, kR=1.1, cape=0.7, s=0.92, grip=2.2)),
        (-3 * F, A, dict(y=0.72, z=0.05, pitch=-0.5, yaw=0.22, head=0.18, aLx=-2.9, aLz=0.2, eL=-1, aRx=-3.05, aRz=-0.05, eR=-1.1, lL=0.3, kL=1.2, lR=0.85, kR=1.55, cape=1.3, s=1.14, grip=1.9)),
        (0, S, dict(y=-0.4, z=0.36, pitch=0.74, yaw=-0.2, head=-0.45, aLx=-1.05, aLz=0.2, eL=0, aRx=-1.1, aRz=-0.1, eR=0, lL=-1.3, kL=1.4, lR=0.88, kR=0.3, cape=2, s=0.9, grip=2.75)),
        (4 * F, A, dict(y=-0.45, z=0.38, pitch=0.86, yaw=-0.26, head=-0.5, aLx=-0.85, aLz=0.18, eL=-0.05, aRx=-0.9, aRz=-0.12, eR=0, lL=-1.35, kL=1.55, lR=0.88, kR=0.36, cape=1.3, s=0.93, grip=2.72)),
        (15 * F, A, dict(y=-0.4, z=0.32, pitch=0.68, yaw=-0.24, head=-0.42, aLx=-0.8, aLz=0.14, eL=-0.15, aRx=-0.85, aRz=-0.12, eR=-0.05, lL=-1.22, kL=1.38, lR=0.82, kR=0.36, cape=0.7, grip=2.72)),
        # Up off the front foot, the blade turned over to be clean.
        (28 * F, A, dict(y=-0.16, z=0.14, pitch=0.2, yaw=0.2, head=0, aLx=-0.35, aLz=-0.3, eL=-0.9, aRx=-0.6, aRz=0.75, eR=-0.2, lL=-0.75, kL=0.75, lR=0.55, kR=0.4, cape=0.9, grip=2.7)),
        (0.72, A, READY["saber"]),
    ]),

    # --- Lancer: a lunge from the hip, a stab from the shoulder, and then right round ---------------------------
    "lancer-1": (LEAD, 0.62, [
        (-LEAD, A, aimed(1.5, y=-0.16, z=-0.05, pitch=0.16, yaw=0.5, aLx=-1.2, aLz=0.4, eL=-0.3, aRx=0.3, aRz=0.25, eR=-0.9, lL=-0.55, kL=0.7, lR=0.4, kR=0.65)),
        (-2 * F, A, aimed(1.52, y=-0.28, z=-0.26, pitch=0.12, yaw=0.72, roll=0.05, head=-0.02, aLx=-1.4, aLz=0.55, eL=-0.1, aRx=0.95, aRz=0.3, eR=-1.55, lL=-0.75, kL=0.85, lR=0.35, kR=1.1, cape=0.5, s=0.93)),
        (0, S, aimed(1.57, y=-0.38, z=0.62, pitch=0.5, yaw=-0.62, roll=-0.06, head=-0.42, aLx=0.95, aLz=-0.55, eL=-0.35, aRx=-2.05, aRz=0.55, eR=0, lL=-1.4, kL=1.3, lR=1.15, kR=0, cape=2, s=1.14)),
        (4 * F, A, aimed(1.6, y=-0.4, z=0.68, pitch=0.55, yaw=-0.75, roll=-0.08, head=-0.45, aLx=1.1, aLz=-0.65, eL=-0.25, aRx=-2.1, aRz=0.66, eR=0, lL=-1.45, kL=1.38, lR=1.15, kR=0.02, cape=1.5, s=1.06)),
        (9 * F, A, aimed(1.6, y=-0.36, z=0.56, pitch=0.44, yaw=-0.6, roll=-0.05, head=-0.36, aLx=0.7, aLz=-0.45, eL=-0.5, aRx=-1.85, aRz=0.52, eR=-0.2, lL=-1.3, kL=1.25, lR=1.05, kR=0.12, cape=1)),
        # Snatched back as fast as it went in.
        (15 * F, A, aimed(1.5, y=-0.24, z=0.22, pitch=0.24, yaw=0.05, head=-0.12, aLx=-0.6, aLz=0.1, eL=-0.6, aRx=-0.8, aRz=0.3, eR=-0.9, lL=-0.95, kL=1, lR=0.7, kR=0.45, cape=0.7)),
        (28 * F, A, aimed(1.45, y=-0.16, z=0.04, pitch=0.18, yaw=0.45, head=0, aLx=-1.1, aLz=0.35, eL=-0.4, aRx=0, aRz=0.25, eR=-0.75, lL=-0.65, kL=0.7, lR=0.5, kR=0.55, cape=0.5)),
        (0.62, A, READY["lancer"]),
    ]),
    # A step through with the other foot; the shaft goes up over the shoulder and comes down like a javelin.
    "lancer-2": (LEAD, 0.62, [
        (-LEAD, A, aimed(1.4, y=-0.2, z=0.12, pitch=0.14, yaw=0.35, aLx=-1, aLz=0.1, eL=-0.4, aRx=-1.6, aRz=0.7, eR=-1.4, lL=-0.5, kL=0.8, lR=0.2, kR=0.9)),
        (-2 * F, A, aimed(1.38, y=-0.04, z=-0.1, pitch=-0.2, yaw=0.8, roll=0.12, head=0.05, aLx=-1.75, aLz=0.25, eL=0, aRx=-2.5, aRz=0.85, eR=-1.9, lL=0.05, kL=0.45, lR=-0.4, kR=1.35, cape=0.6, s=1.05)),
        (0, S, aimed(1.82, y=-0.3, z=0.58, pitch=0.56, yaw=-0.75, roll=-0.1, head=-0.42, aLx=0.9, aLz=-0.8, eL=-0.4, aRx=-1.95, aRz=0.6, eR=0, lL=1.1, kL=0, lR=-1.35, kR=1.25, cape=2, s=1.1)),
        (4 * F, A, aimed(1.92, y=-0.34, z=0.62, pitch=0.64, yaw=-0.9, roll=-0.12, head=-0.46, aLx=1.05, aLz=-0.9, eL=-0.3, aRx=-1.85, aRz=0.72, eR=0, lL=1.1, kL=0.02, lR=-1.42, kR=1.38, cape=1.4, s=1.03)),
        (9 * F, A, aimed(1.86, y=-0.3, z=0.5, pitch=0.5, yaw=-0.7, roll=-0.08, head=-0.36, aLx=0.7, aLz=-0.8, eL=-0.5, aRx=-1.7, aRz=0.7, eR=-0.15, lL=1, kL=0.15, lR=-1.25, kR=1.25, cape=1)),
        # It swings out wide as they come up: the start of the turn.
        (15 * F, A, dict(y=-0.2, z=0.26, pitch=0.24, yaw=0.2, head=-0.1, aLx=-0.1, aLz=-0.5, eL=-0.7, aRx=-1.35, aRz=1.05, eR=-0.3, lL=0.7, kL=0.45, lR=-0.85, kR=1, cape=0.8, grip=2.9)),
        (28 * F, A, aimed(1.45, y=-0.15, z=0.06, pitch=0.18, yaw=0.5, head=0, aLx=-1, aLz=0.2, eL=-0.5, aRx=-0.35, aRz=0.45, eR=-0.7, lL=0, kL=0.6, lR=-0.05, kR=0.7, cape=0.5)),
        (0.62, A, READY["lancer"]),
    ]),
    # The spear carries them right round: one turn at full reach, low to stop it.
    "lancer-3": (0.15, 0.74, [
        (-0.15, A, dict(y=-0.14, z=0.1, pitch=0.16, yaw=0.9, aLx=-0.5, aLz=0.1, eL=-0.7, aRx=-1.35, aRz=1.2, eR=-0.3, lL=0.2, kL=0.9, lR=-0.4, kR=1.1, cape=0.6, s=0.94, grip=2.95)),
        (-4 * F, A, dict(y=0.06, z=0, pitch=0.02, yaw=1.75, roll=0.08, head=0, aLx=-1.1, aLz=0.45, eL=-0.5, aRx=-1.4, aRz=1.5, eR=-0.35, lL=-0.35, kL=0.9, lR=0.4, kR=1, cape=0.8, s=1.02, grip=3)),
        (0, S, dict(y=0.16, z=0.22, pitch=0.22, yaw=-0.5, roll=0.16, head=-0.05, aLx=0.5, aLz=-1.2, eL=-0.2, aRx=-1.5, aRz=0.55, eR=0, lL=-0.8, kL=0.8, lR=0.7, kR=0.7, cape=2, s=1.06, grip=3.05)),
        (5 * F, A, dict(y=0.14, z=0.26, pitch=0.22, yaw=-math.pi - 0.4, roll=0.1, head=0, aLx=0.4, aLz=-1.35, eL=-0.15, aRx=-1.5, aRz=0.9, eR=0, lL=-0.5, kL=0.9, lR=0.5, kR=1, cape=2, s=1.04, grip=3.08)),
        (11 * F, A, dict(y=-0.32, z=0.26, pitch=0.36, yaw=-TURN - 0.45, roll=-0.06, head=-0.18, aLx=0.6, aLz=-1.05, eL=-0.3, aRx=-1.35, aRz=0.62, eR=0, lL=-1.2, kL=1.25, lR=0.95, kR=0.3, cape=1.7, s=0.95, grip=3.02)),
        (15 * F, A, dict(y=-0.34, z=0.26, pitch=0.4, yaw=-TURN - 0.75, roll=-0.1, head=-0.2, aLx=0.7, aLz=-1.05, eL=-0.3, aRx=-1.2, aRz=0.35, eR=0, lL=-1.22, kL=1.3, lR=0.95, kR=0.32, cape=1.2, s=0.97, grip=3.0)),
        (24 * F, A, dict(y=-0.3, z=0.22, pitch=0.3, yaw=-TURN - 0.55, head=-0.14, aLx=0.4, aLz=-0.8, eL=-0.5, aRx=-1.1, aRz=0.4, eR=-0.15, lL=-1.1, kL=1.15, lR=0.85, kR=0.35, cape=0.8, grip=2.9)),
        (0.74, A, {**READY["lancer"], "yaw": READY["lancer"]["yaw"] - TURN}),
    ]),

    # --- Vanguard: over the shield, with the shield, and then through ---------------------------------------------
    "vanguard-1": (LEAD, 0.64, [
        (-LEAD, A, dict(y=-0.14, z=-0.02, pitch=0.08, yaw=0.5, aLx=-1.1, aLz=0.5, eL=-0.7, aRx=-2.2, aRz=0.55, eR=-1.3, lL=-0.5, kL=0.65, lR=0.4, kR=0.55, grip=1.9)),
        (-2 * F, A, dict(y=-0.06, z=-0.16, pitch=-0.22, yaw=0.85, roll=0.08, head=0.05, aLx=-1.45, aLz=0.6, eL=-0.5, aRx=-2.95, aRz=0.5, eR=-1.45, lL=-0.65, kL=0.4, lR=0.5, kR=0.9, cape=0.6, s=1.06, grip=1.65)),
        (0, S, dict(y=-0.34, z=0.4, pitch=0.5, yaw=-0.45, roll=-0.08, head=-0.3, aLx=-0.35, aLz=-0.15, eL=-1, aRx=-1.6, aRz=0.35, eR=0, lL=-1.25, kL=1.3, lR=0.95, kR=0.2, cape=1.8, s=0.98, grip=2.75)),
        (3 * F, S, dict(y=-0.42, z=0.44, pitch=0.68, yaw=-0.7, roll=-0.12, head=-0.36, aLx=-0.1, aLz=-0.3, eL=-1.1, aRx=-0.75, aRz=-0.2, eR=0, lL=-1.32, kL=1.48, lR=0.95, kR=0.3, cape=1.8, s=0.92, grip=2.85)),
        (7 * F, A, dict(y=-0.4, z=0.42, pitch=0.64, yaw=-0.76, roll=-0.12, head=-0.34, aLx=-0.2, aLz=-0.2, eL=-1.1, aRx=-0.6, aRz=-0.32, eR=-0.1, lL=-1.3, kL=1.42, lR=0.95, kR=0.3, cape=1.2, s=0.98, grip=2.8)),
        (15 * F, A, dict(y=-0.32, z=0.26, pitch=0.42, yaw=0.0, roll=-0.02, head=-0.2, aLx=-0.6, aLz=0.35, eL=-1.1, aRx=-0.2, aRz=0, eR=-0.5, lL=-1.05, kL=1.2, lR=0.75, kR=0.5, cape=0.7, grip=2.6)),
        (28 * F, A, dict(y=-0.18, z=0.06, pitch=0.2, yaw=0.25, head=0, aLx=-0.9, aLz=0.45, eL=-0.8, aRx=-0.6, aRz=0.45, eR=-1, lL=-0.7, kL=0.8, lR=0.5, kR=0.5, cape=0.5, grip=1.7)),
        (0.64, A, READY["vanguard"]),
    ]),
    # The whole of them behind the shield, off the back foot.
    "vanguard-2": (LEAD, 0.64, [
        (-LEAD, A, dict(y=-0.3, z=0.05, pitch=0.3, yaw=0.2, aLx=-0.8, aLz=0.45, eL=-1.1, aRx=0, aRz=0.2, eR=-0.7, lL=-0.7, kL=1.1, lR=0.4, kR=0.95, grip=2.4)),
        (-2 * F, A, dict(y=-0.36, z=-0.16, pitch=0.2, yaw=-0.75, roll=-0.08, head=-0.05, aLx=-0.35, aLz=0.35, eL=-1.7, aRx=-0.5, aRz=0.5, eR=-0.9, lL=-0.55, kL=1.2, lR=0.15, kR=1.3, cape=0.6, s=0.9, grip=2.2)),
        (0, S, dict(y=-0.24, z=0.62, pitch=0.4, yaw=0.62, roll=0.1, head=-0.3, aLx=-1.95, aLz=0.1, eL=0, aRx=0.75, aRz=0.6, eR=-0.6, lL=-1.3, kL=1.15, lR=1.1, kR=0, cape=2, s=1.1, grip=2.3)),
        (4 * F, A, dict(y=-0.27, z=0.68, pitch=0.46, yaw=0.72, roll=0.12, head=-0.34, aLx=-2, aLz=0.05, eL=0, aRx=0.9, aRz=0.7, eR=-0.5, lL=-1.35, kL=1.25, lR=1.1, kR=0.02, cape=1.4, s=1.04, grip=2.3)),
        (9 * F, A, dict(y=-0.26, z=0.54, pitch=0.38, yaw=0.6, roll=0.09, head=-0.28, aLx=-1.85, aLz=0.1, eL=-0.15, aRx=0.6, aRz=0.65, eR=-0.7, lL=-1.25, kL=1.2, lR=1, kR=0.12, cape=1, grip=2.3)),
        (15 * F, A, dict(y=-0.2, z=0.28, pitch=0.22, yaw=0.8, head=-0.1, aLx=-1.4, aLz=0.35, eL=-0.5, aRx=-0.5, aRz=1, eR=-0.8, lL=-0.95, kL=1, lR=0.75, kR=0.4, cape=0.7, grip=2.4)),
        (28 * F, A, dict(y=-0.16, z=0.06, pitch=0.16, yaw=0.4, head=0, aLx=-1.05, aLz=0.45, eL=-0.7, aRx=-0.8, aRz=0.6, eR=-1.1, lL=-0.65, kL=0.75, lR=0.48, kR=0.5, cape=0.5, grip=1.8)),
        (0.64, A, READY["vanguard"]),
    ]),
    # Shield aside, a stride in, and a flat cleave from the hips that nearly takes them with it.
    "vanguard-3": (0.16, 0.76, [
        (-0.16, A, dict(y=-0.16, z=0.1, pitch=0.16, yaw=0.95, aLx=-1.3, aLz=0.35, eL=-0.5, aRx=-0.9, aRz=1.1, eR=-0.8, lL=-0.6, kL=0.9, lR=0.5, kR=0.6, grip=2.5)),
        (-3 * F, A, dict(y=-0.2, z=-0.16, pitch=0.08, yaw=1.5, roll=0.08, head=0, aLx=-1.35, aLz=0.45, eL=-0.35, aRx=-1.35, aRz=1.6, eR=-0.85, lL=-0.6, kL=0.5, lR=0.55, kR=1.05, cape=0.5, s=0.95, grip=2.6)),
        (0, S, dict(y=-0.3, z=0.42, pitch=0.34, yaw=-0.7, roll=-0.1, head=-0.15, aLx=0.6, aLz=-0.85, eL=-0.5, aRx=-1.6, aRz=0.4, eR=0, lL=-1.28, kL=1.2, lR=1, kR=0.12, cape=1.9, s=1.06, grip=3.05)),
        (4 * F, S, dict(y=-0.32, z=0.42, pitch=0.42, yaw=-1.6, roll=-0.18, head=-0.12, aLx=0.85, aLz=-1, eL=-0.3, aRx=-1.35, aRz=-0.6, eR=0, lL=-1.25, kL=1.2, lR=1, kR=0.18, cape=1.9, s=1.02, grip=3.08)),
        (8 * F, A, dict(y=-0.33, z=0.4, pitch=0.44, yaw=-1.85, roll=-0.2, head=-0.1, aLx=0.9, aLz=-1.05, eL=-0.3, aRx=-1.2, aRz=-0.85, eR=-0.15, lL=-1.22, kL=1.2, lR=1, kR=0.2, cape=1.3, s=0.98, grip=3)),
        (18 * F, A, dict(y=-0.28, z=0.28, pitch=0.32, yaw=-1.5, roll=-0.12, head=-0.06, aLx=0.5, aLz=-0.7, eL=-0.6, aRx=-0.95, aRz=-0.8, eR=-0.5, lL=-1.05, kL=1.05, lR=0.88, kR=0.3, cape=0.7, grip=2.7)),
        (31 * F, A, dict(y=-0.18, z=0.08, pitch=0.18, yaw=-0.3, head=0, aLx=-0.6, aLz=0.1, eL=-0.9, aRx=-0.8, aRz=0.1, eR=-0.9, lL=-0.7, kL=0.75, lR=0.55, kR=0.42, cape=0.6, grip=1.9)),
        (0.76, A, READY["vanguard"]),
    ]),

    # --- Archer: two quick ones, and one worth waiting for -----------------------------------------------------------
    "archer-1": (3 * F, 0.62, [
        (-3 * F, A, {**DRAWN, "y": -0.06, "aRx": DRAWN["aRx"] - 0.1, "draw": 1, "lL": -0.4, "kL": 0.3, "lR": 0.4, "kR": 0.25}),
        (0, A, {**DRAWN, "y": -0.08, "z": 0.05, "s": 1.03, "lL": -0.5, "kL": 0.35, "lR": 0.45, "kR": 0.25}),
        (2 * F, S, {**LOOSED, "y": -0.08, "z": -0.02, "pitch": -0.1, "roll": 0.05, "lL": -0.5, "kL": 0.3, "lR": 0.45, "kR": 0.35, "cape": 1.4, "s": 1.05}),
        (6 * F, A, {**LOOSED, "y": -0.06, "pitch": -0.06, "aLz": -1.46, "aLx": -0.3, "aRx": -1.2, "aRz": 1.3, "eR": -1.7, "lL": -0.45, "kL": 0.35, "lR": 0.42, "kR": 0.3, "cape": 0.9}),
        (11 * F, A, {**QUIVER, "y": -0.06, "pitch": 0.02, "lL": -0.42, "kL": 0.4, "lR": 0.4, "kR": 0.3, "cape": 0.6}),
        (17 * F, A, {**READY["archer"], "yaw": 1.25, "aRx": READY["archer"]["aRx"] - 0.15}),
        (0.62, A, READY["archer"]),
    ]),
    # Dropped low with the bow laid over, loosed from under the first.
    "archer-2": (3 * F, 0.62, [
        (-3 * F, A, {**DRAWN, "y": -0.2, "pitch": 0.08, "roll": 0.1, "draw": 1, "lL": -0.8, "kL": 0.95, "lR": 0.5, "kR": 0.8, "grip": 2.7}),
        (0, A, {**DRAWN, "y": -0.32, "z": 0.12, "pitch": 0.1, "roll": 0.16, "s": 1, "lL": -1.05, "kL": 1.2, "lR": 0.7, "kR": 0.85, "grip": 2.85, "cape": 1}),
        (2 * F, S, {**LOOSED, "y": -0.3, "z": 0.04, "pitch": 0, "roll": 0.2, "aRx": -0.2, "aRz": 1.75, "eR": -0.9, "lL": -1.05, "kL": 1.15, "lR": 0.7, "kR": 0.85, "cape": 1.5, "s": 1.05, "grip": 2.9}),
        (6 * F, A, {**LOOSED, "y": -0.28, "z": 0.04, "pitch": 0.02, "roll": 0.14, "aLz": -1.46, "aLx": -0.25, "aRx": -1.1, "aRz": 1.5, "eR": -1.5, "lL": -1, "kL": 1.12, "lR": 0.68, "kR": 0.8, "cape": 0.9, "grip": 2.75}),
        (11 * F, A, {**QUIVER, "y": -0.2, "pitch": 0.06, "roll": 0.05, "lL": -0.8, "kL": 0.9, "lR": 0.6, "kR": 0.65, "cape": 0.6}),
        (17 * F, A, {**READY["archer"], "y": -0.12, "yaw": 1.25, "aRx": READY["archer"]["aRx"] - 0.15, "lL": -0.55, "kL": 0.6, "lR": 0.45, "kR": 0.45}),
        (0.62, A, READY["archer"]),
    ]),
    # A hop to set the feet, the bow raised and brought down onto them as it bends, and everything let go at once.
    "archer-3": (0.2, 0.72, [
        (-0.2, A, {**on_string(yaw=1.2, aLx=-0.95, aLz=-0.95, eL=-1.5, grip=2.4, draw=0.1), "y": 0.05, "pitch": -0.12, "lL": -0.3, "kL": 0.7, "lR": 0.3, "kR": 0.8}),
        (-6 * F, A, {**DRAWN, "y": -0.12, "z": -0.1, "pitch": -0.16, "head": -0.05, "lL": -0.7, "kL": 0.5, "lR": 0.55, "kR": 0.75, "s": 1.03, "cape": 0.9}),
        (-2 * F, A, {**DRAWN, "y": -0.16, "z": -0.14, "pitch": -0.12, "yaw": 1.42, "head": -0.05, "lL": -0.75, "kL": 0.55, "lR": 0.55, "kR": 0.85, "s": 1.06, "draw": 1.5, "cape": 0.7}),
        (0, A, {**DRAWN, "y": -0.16, "z": -0.1, "pitch": -0.1, "yaw": 1.42, "s": 1.02, "lL": -0.75, "kL": 0.55, "lR": 0.55, "kR": 0.8}),
        (2 * F, S, {**LOOSED, "y": -0.2, "z": -0.26, "pitch": -0.24, "yaw": 1.5, "roll": 0.1, "aLz": -1.7, "aRx": 0.1, "aRz": 1.9, "eR": -0.4, "lL": -0.95, "kL": 0.45, "lR": 0.6, "kR": 1.05, "cape": 2, "s": 1.1}),
        (6 * F, A, {**LOOSED, "y": -0.2, "z": -0.3, "pitch": -0.2, "yaw": 1.5, "roll": 0.08, "aLz": -1.62, "aRx": 0.15, "aRz": 1.75, "eR": -0.45, "lL": -0.92, "kL": 0.5, "lR": 0.6, "kR": 1.05, "cape": 1.3, "s": 1.03}),
        (17 * F, A, {**LOOSED, "y": -0.14, "z": -0.18, "pitch": -0.08, "yaw": 1.4, "aLx": -0.3, "aLz": -1.3, "eL": -0.2, "aRx": -0.6, "aRz": 1.2, "eR": -1.2, "lL": -0.7, "kL": 0.5, "lR": 0.5, "kR": 0.75, "cape": 0.7}),
        (26 * F, A, {**QUIVER, "y": -0.08, "z": -0.05, "lL": -0.5, "kL": 0.45, "lR": 0.42, "kR": 0.5, "cape": 0.6}),
        (0.72, A, READY["archer"]),
    ]),
    # === The second string: every other combo, so no fight is the same three blows over and over =================

    # --- Saber: a backhand, a low cut back, and a leaping turn that never stops --------------------------------
    "saber-1b": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.12, pitch=0.12, yaw=-0.2, aLx=-0.6, aLz=0, eL=-0.9, aRx=-1, aRz=-0.6, eR=-1, lL=-0.5, kL=0.6, lR=0.4, kR=0.5, grip=2.3)),
        (-2 * F, A, dict(y=-0.2, z=-0.08, pitch=0.16, yaw=-0.95, roll=-0.08, head=-0.04, aLx=0.2, aLz=-0.5, eL=-0.8, aRx=-1.15, aRz=-1.2, eR=-1.1, lL=-0.35, kL=0.75, lR=0.3, kR=0.9, cape=0.6, s=0.96, grip=2.5)),
        (0, S, dict(y=-0.22, z=0.42, pitch=0.2, yaw=0.25, roll=0.08, head=-0.1, aLx=0.2, aLz=-1, eL=-0.4, aRx=-1.5, aRz=0, eR=0, lL=0.95, kL=0.15, lR=-1.15, kR=1.05, cape=1.8, s=1.06, grip=3.05)),
        (3 * F, S, dict(y=-0.24, z=0.45, pitch=0.14, yaw=1, roll=0.14, head=-0.06, aLx=0.6, aLz=-1.15, eL=-0.3, aRx=-1.5, aRz=1.25, eR=0, lL=0.95, kL=0.15, lR=-1.15, kR=1.05, cape=1.9, s=1.04, grip=3.1)),
        (7 * F, A, dict(y=-0.23, z=0.42, pitch=0.1, yaw=1.2, roll=0.15, head=-0.04, aLx=0.6, aLz=-1.1, eL=-0.4, aRx=-1.35, aRz=1.6, eR=-0.1, lL=0.9, kL=0.2, lR=-1.1, kR=1.05, cape=1.3, grip=3)),
        (15 * F, A, dict(y=-0.2, z=0.28, pitch=0.12, yaw=1.05, roll=0.08, head=0, aLx=0.1, aLz=-0.7, eL=-0.8, aRx=-1.1, aRz=1.3, eR=-0.5, lL=0.7, kL=0.4, lR=-0.85, kR=0.9, cape=0.8, grip=2.8)),
        (28 * F, A, dict(y=-0.12, z=0.08, pitch=0.12, yaw=0.5, head=0, aLx=-0.5, aLz=0, eL=-1, aRx=-0.9, aRz=0.5, eR=-0.7, lL=0, kL=0.5, lR=-0.05, kR=0.55, cape=0.6, grip=2)),
        (0.62, A, READY["saber"]),
    ]),
    "saber-2b": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.3, z=0.2, pitch=0.24, yaw=1.05, aLx=-0.2, aLz=-0.4, eL=-0.9, aRx=-1, aRz=1.3, eR=-0.6, lL=0.3, kL=1.1, lR=-0.7, kR=1.2, cape=0.7, grip=2.8)),
        (-2 * F, A, dict(y=-0.42, z=0.08, pitch=0.4, yaw=1.4, roll=0.08, head=-0.14, aLx=-0.9, aLz=0.1, eL=-0.7, aRx=-0.75, aRz=1.6, eR=-0.8, lL=-0.6, kL=1.55, lR=-0.3, kR=1.5, cape=0.6, s=0.92, grip=2.7)),
        (0, S, dict(y=-0.44, z=0.4, pitch=0.46, yaw=-0.25, roll=-0.08, head=-0.3, aLx=0.4, aLz=-1, eL=-0.3, aRx=-1.15, aRz=0.25, eR=0, lL=-1.45, kL=1.55, lR=1.05, kR=0.35, cape=1.8, s=1, grip=3.05)),
        (3 * F, S, dict(y=-0.42, z=0.44, pitch=0.44, yaw=-1.1, roll=-0.14, head=-0.28, aLx=0.8, aLz=-1.1, eL=-0.3, aRx=-1.05, aRz=-0.9, eR=0, lL=-1.45, kL=1.55, lR=1.05, kR=0.35, cape=1.9, s=1.02, grip=3.1)),
        (7 * F, A, dict(y=-0.4, z=0.42, pitch=0.4, yaw=-1.3, roll=-0.15, head=-0.24, aLx=0.75, aLz=-1.05, eL=-0.4, aRx=-1, aRz=-1.2, eR=-0.25, lL=-1.38, kL=1.48, lR=1, kR=0.38, cape=1.3, grip=3)),
        (15 * F, A, dict(y=-0.3, z=0.3, pitch=0.3, yaw=-1.1, roll=-0.1, head=-0.14, aLx=0.4, aLz=-0.75, eL=-0.7, aRx=-0.85, aRz=-1.05, eR=-0.6, lL=-1.1, kL=1.15, lR=0.85, kR=0.4, cape=0.8, grip=2.7)),
        (28 * F, A, dict(y=-0.14, z=0.08, pitch=0.18, yaw=-0.1, head=0, aLx=-0.4, aLz=-0.2, eL=-1, aRx=-0.85, aRz=-0.1, eR=-0.7, lL=-0.65, kL=0.65, lR=0.52, kR=0.42, cape=0.6, grip=1.9)),
        (0.62, A, READY["saber"]),
    ]),
    "saber-3b": (0.15, 0.74, [
        (-0.15, A, dict(y=-0.2, z=0.15, pitch=0.22, yaw=-1.2, aLx=0.4, aLz=-0.8, eL=-0.6, aRx=-0.9, aRz=-1.1, eR=-0.7, lL=-0.7, kL=1.1, lR=0.3, kR=1, cape=0.8, s=0.92, grip=2.7)),
        (-4 * F, A, dict(y=0.42, z=0.1, pitch=0.1, yaw=-3.4, roll=-0.12, head=0, aLx=-0.3, aLz=-0.9, eL=-1, aRx=-1.2, aRz=0.9, eR=-0.9, lL=-0.9, kL=1.5, lR=0.3, kR=1.3, cape=1.7, s=1.06, grip=2.8)),
        (0, S, dict(y=0.34, z=0.36, pitch=0.24, yaw=0.15 - TURN, roll=-0.16, head=-0.1, aLx=0.5, aLz=-1.25, eL=-0.2, aRx=-1.6, aRz=0.5, eR=0, lL=-0.8, kL=1.1, lR=0.8, kR=0.7, cape=2, s=1.1, grip=3.05)),
        (4 * F, S, dict(y=0.12, z=0.42, pitch=0.3, yaw=-1.1 - TURN, roll=-0.18, head=-0.12, aLx=0.8, aLz=-1.2, eL=-0.2, aRx=-1.4, aRz=-0.5, eR=0, lL=-1, kL=1, lR=0.95, kR=0.5, cape=2, s=1.05, grip=3.1)),
        (9 * F, A, dict(y=-0.4, z=0.42, pitch=0.44, yaw=-1.55 - TURN, roll=-0.16, head=-0.2, aLx=0.85, aLz=-1.1, eL=-0.3, aRx=-1.05, aRz=-1, eR=-0.1, lL=-1.4, kL=1.5, lR=1, kR=0.35, cape=1.5, s=0.93, grip=3.05)),
        (18 * F, A, dict(y=-0.34, z=0.34, pitch=0.36, yaw=-1.35 - TURN, roll=-0.12, head=-0.16, aLx=0.6, aLz=-0.9, eL=-0.5, aRx=-0.95, aRz=-1, eR=-0.35, lL=-1.22, kL=1.3, lR=0.9, kR=0.38, cape=0.8, grip=2.85)),
        (31 * F, A, dict(y=-0.16, z=0.12, pitch=0.2, yaw=-0.2 - TURN, head=0, aLx=-0.4, aLz=-0.2, eL=-0.9, aRx=-0.85, aRz=-0.1, eR=-0.7, lL=-0.7, kL=0.7, lR=0.55, kR=0.42, cape=0.7, grip=2)),
        (0.74, A, {**READY["saber"], "yaw": READY["saber"]["yaw"] - TURN}),
    ]),

    # --- Lancer: reap the legs, bring the shaft over the top, then up with it and straight down ------------------
    "lancer-1b": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.2, pitch=0.2, yaw=0.8, aLx=-0.9, aLz=0.3, eL=-0.6, aRx=-0.6, aRz=0.9, eR=-0.7, lL=-0.5, kL=0.8, lR=0.35, kR=0.75, grip=2.6)),
        (-2 * F, A, dict(y=-0.3, z=-0.12, pitch=0.26, yaw=1.35, roll=0.06, head=-0.06, aLx=-1.2, aLz=0.5, eL=-0.4, aRx=-0.8, aRz=1.4, eR=-0.7, lL=-0.5, kL=0.95, lR=0.3, kR=1.15, cape=0.5, s=0.94, grip=2.55)),
        (0, S, dict(y=-0.36, z=0.36, pitch=0.36, yaw=-0.15, roll=-0.06, head=-0.2, aLx=0.4, aLz=-0.8, eL=-0.5, aRx=-1.2, aRz=0.3, eR=0, lL=-1.3, kL=1.35, lR=1, kR=0.3, cape=1.8, s=1.04, grip=2.62)),
        (3 * F, S, dict(y=-0.36, z=0.4, pitch=0.36, yaw=-0.95, roll=-0.12, head=-0.2, aLx=0.7, aLz=-0.95, eL=-0.4, aRx=-1.15, aRz=-0.55, eR=0, lL=-1.3, kL=1.35, lR=1, kR=0.3, cape=1.9, s=1.02, grip=2.64)),
        (7 * F, A, dict(y=-0.34, z=0.38, pitch=0.32, yaw=-1.15, roll=-0.12, head=-0.18, aLx=0.65, aLz=-0.9, eL=-0.5, aRx=-1.15, aRz=-0.8, eR=-0.15, lL=-1.25, kL=1.3, lR=0.98, kR=0.32, cape=1.3, grip=2.62)),
        (15 * F, A, dict(y=-0.24, z=0.24, pitch=0.22, yaw=-0.7, roll=-0.06, head=-0.1, aLx=0, aLz=-0.4, eL=-0.7, aRx=-1.5, aRz=-0.5, eR=-0.7, lL=-1, kL=1, lR=0.75, kR=0.4, cape=0.8, grip=2.5)),
        (28 * F, A, aimed(1.2, y=-0.16, z=0.06, pitch=0.18, yaw=0.3, head=0, aLx=-0.95, aLz=0.3, eL=-0.5, aRx=-0.4, aRz=0.15, eR=-0.8, lL=-0.65, kL=0.7, lR=0.5, kR=0.5, cape=0.5)),
        (0.62, A, READY["lancer"]),
    ]),
    "lancer-2b": (LEAD, 0.62, [
        (-LEAD, A, dict(y=-0.14, z=0.1, pitch=0.1, yaw=-0.4, aLx=-1, aLz=0, eL=-0.7, aRx=-2, aRz=-0.1, eR=-0.9, lL=-0.5, kL=0.8, lR=0.2, kR=0.9, grip=2.2)),
        (-2 * F, A, dict(y=0.02, z=-0.08, pitch=-0.26, yaw=0.45, roll=0.08, head=0.08, aLx=-2.4, aLz=0.2, eL=-0.5, aRx=-2.9, aRz=0.35, eR=-1, lL=0.1, kL=0.4, lR=-0.4, kR=1.3, cape=0.7, s=1.08, grip=2.05)),
        (0, S, dict(y=-0.3, z=0.42, pitch=0.48, yaw=-0.2, roll=-0.06, head=-0.34, aLx=-0.6, aLz=0, eL=-0.4, aRx=-1.7, aRz=0.15, eR=0, lL=1.05, kL=0.15, lR=-1.3, kR=1.3, cape=1.9, s=1, grip=2.85)),
        (3 * F, S, dict(y=-0.4, z=0.46, pitch=0.68, yaw=-0.4, roll=-0.1, head=-0.42, aLx=-0.1, aLz=-0.4, eL=-0.6, aRx=-1.2, aRz=0, eR=0, lL=1.05, kL=0.25, lR=-1.42, kR=1.52, cape=1.9, s=0.94, grip=2.85)),
        (7 * F, A, dict(y=-0.4, z=0.44, pitch=0.64, yaw=-0.45, roll=-0.1, head=-0.4, aLx=0, aLz=-0.45, eL=-0.7, aRx=-1.12, aRz=0, eR=-0.05, lL=1.02, kL=0.28, lR=-1.38, kR=1.48, cape=1.2, s=0.99, grip=2.8)),
        (15 * F, A, dict(y=-0.28, z=0.28, pitch=0.42, yaw=0, head=-0.22, aLx=-0.5, aLz=0, eL=-0.7, aRx=-0.95, aRz=0.25, eR=-0.4, lL=0.75, kL=0.5, lR=-1.05, kR=1.2, cape=0.8, grip=2.5)),
        (28 * F, A, aimed(1.45, y=-0.15, z=0.06, pitch=0.2, yaw=0.45, head=0, aLx=-1, aLz=0.3, eL=-0.5, aRx=-0.2, aRz=0.3, eR=-0.7, lL=0, kL=0.6, lR=-0.05, kR=0.65, cape=0.5)),
        (0.62, A, READY["lancer"]),
    ]),
    "lancer-3b": (0.15, 0.78, [
        (-0.15, A, aimed(1.2, y=-0.24, z=0.1, pitch=0.2, yaw=0.4, aLx=-1, aLz=0.2, eL=-0.6, aRx=-1.4, aRz=0.5, eR=-1, lL=-0.9, kL=1.4, lR=-0.2, kR=1.5, cape=0.6, s=0.88)),
        (-3 * F, A, aimed(2.2, y=0.95, z=0.1, pitch=-0.4, yaw=0.5, roll=0.06, head=0.35, aLx=-2.5, aLz=0.2, eL=-0.4, aRx=-3, aRz=0.35, eR=-0.9, lL=0.5, kL=1.5, lR=0.8, kR=1.7, cape=1.4, s=1.16)),
        (0, S, aimed(2.35, y=0.05, z=0.5, pitch=0.6, yaw=-0.45, roll=-0.06, head=-0.3, aLx=0.5, aLz=-0.9, eL=-0.4, aRx=-1.75, aRz=0.3, eR=0, lL=-1.3, kL=1.45, lR=0.9, kR=0.6, cape=2, s=1.08)),
        (4 * F, A, aimed(2.4, y=-0.5, z=0.52, pitch=0.78, yaw=-0.5, roll=-0.08, head=-0.4, aLx=0.6, aLz=-1, eL=-0.4, aRx=-1.6, aRz=0.3, eR=-0.1, lL=-1.5, kL=1.75, lR=0.85, kR=0.75, cape=1.6, s=0.88)),
        (17 * F, A, aimed(2.35, y=-0.46, z=0.46, pitch=0.68, yaw=-0.4, roll=-0.05, head=-0.36, aLx=0.4, aLz=-0.8, eL=-0.6, aRx=-1.5, aRz=0.3, eR=-0.25, lL=-1.38, kL=1.6, lR=0.82, kR=0.65, cape=0.8)),
        (31 * F, A, aimed(1.6, y=-0.2, z=0.16, pitch=0.26, yaw=0.3, head=-0.05, aLx=-0.8, aLz=0.2, eL=-0.6, aRx=-0.3, aRz=0.4, eR=-0.9, lL=-0.8, kL=0.85, lR=0.55, kR=0.5, cape=0.6)),
        (0.78, A, READY["lancer"]),
    ]),

    # --- Vanguard: out from behind the shield, round with the edge of it, and down with everything ----------------
    "vanguard-1b": (LEAD, 0.64, [
        (-LEAD, A, dict(y=-0.16, pitch=0.16, yaw=-0.1, aLx=-1.1, aLz=0.4, eL=-0.8, aRx=-0.9, aRz=-0.4, eR=-1.2, lL=-0.6, kL=0.75, lR=0.4, kR=0.55, grip=2.3)),
        (-2 * F, A, dict(y=-0.26, z=-0.1, pitch=0.24, yaw=-0.85, roll=-0.08, head=-0.08, aLx=-1, aLz=0.35, eL=-0.9, aRx=-1.05, aRz=-1.1, eR=-1.3, lL=-0.4, kL=0.9, lR=0.3, kR=1, cape=0.5, s=0.94, grip=2.5)),
        (0, S, dict(y=-0.24, z=0.42, pitch=0.24, yaw=0.3, roll=0.08, head=-0.14, aLx=-0.2, aLz=-0.6, eL=-0.9, aRx=-1.5, aRz=0, eR=0, lL=0.9, kL=0.2, lR=-1.15, kR=1.1, cape=1.8, s=1.05, grip=3.05)),
        (3 * F, S, dict(y=-0.26, z=0.45, pitch=0.18, yaw=1.05, roll=0.14, head=-0.08, aLx=0.2, aLz=-0.9, eL=-0.7, aRx=-1.45, aRz=1.2, eR=0, lL=0.92, kL=0.2, lR=-1.18, kR=1.12, cape=1.9, s=1.03, grip=3.1)),
        (7 * F, A, dict(y=-0.25, z=0.42, pitch=0.16, yaw=1.22, roll=0.14, head=-0.06, aLx=0.2, aLz=-0.85, eL=-0.8, aRx=-1.3, aRz=1.5, eR=-0.15, lL=0.9, kL=0.22, lR=-1.12, kR=1.08, cape=1.2, grip=3)),
        (15 * F, A, dict(y=-0.22, z=0.28, pitch=0.16, yaw=0.95, roll=0.06, head=0, aLx=-0.4, aLz=-0.2, eL=-0.9, aRx=-1.05, aRz=1.2, eR=-0.6, lL=0.65, kL=0.45, lR=-0.85, kR=0.95, cape=0.7, grip=2.6)),
        (28 * F, A, dict(y=-0.16, z=0.08, pitch=0.16, yaw=0.45, head=0, aLx=-0.85, aLz=0.35, eL=-0.8, aRx=-0.9, aRz=0.65, eR=-1.1, lL=-0.1, kL=0.6, lR=0.05, kR=0.6, cape=0.5, grip=1.8)),
        (0.64, A, READY["vanguard"]),
    ]),
    "vanguard-2b": (LEAD, 0.64, [
        (-LEAD, A, dict(y=-0.3, z=0.1, pitch=0.3, yaw=-0.2, aLx=-0.4, aLz=0, eL=-1.3, aRx=-0.6, aRz=0.9, eR=-0.7, lL=-0.4, kL=1.1, lR=-0.2, kR=1.1, grip=2.4)),
        (-2 * F, A, dict(y=-0.42, z=-0.05, pitch=0.44, yaw=-0.7, roll=-0.12, head=-0.12, aLx=0.35, aLz=-0.2, eL=-1.5, aRx=-0.4, aRz=0.9, eR=-0.9, lL=-0.6, kL=1.5, lR=-0.2, kR=1.5, cape=0.5, s=0.86, grip=2.2)),
        # Up under the chin with it, both feet nearly off the ground.
        (0, S, dict(y=0.05, z=0.5, pitch=-0.02, yaw=0.5, roll=0.1, head=-0.1, aLx=-1.9, aLz=0.15, eL=-0.5, aRx=0.6, aRz=0.8, eR=-0.6, lL=-0.85, kL=0.5, lR=0.7, kR=0.1, cape=2, s=1.14, grip=2.3)),
        (4 * F, A, dict(y=0.09, z=0.56, pitch=-0.16, yaw=0.62, roll=0.12, head=-0.02, aLx=-2.4, aLz=0.1, eL=-0.45, aRx=0.75, aRz=0.85, eR=-0.5, lL=-0.75, kL=0.4, lR=0.72, kR=0.12, cape=1.6, s=1.1, grip=2.3)),
        (9 * F, A, dict(y=-0.06, z=0.46, pitch=-0.04, yaw=0.55, roll=0.08, head=-0.04, aLx=-2.15, aLz=0.2, eL=-0.6, aRx=0.4, aRz=0.8, eR=-0.7, lL=-0.8, kL=0.65, lR=0.65, kR=0.25, cape=1.1, grip=2.3)),
        (15 * F, A, dict(y=-0.16, z=0.26, pitch=0.12, yaw=0.6, head=0, aLx=-1.6, aLz=0.4, eL=-0.7, aRx=-0.4, aRz=0.9, eR=-0.9, lL=-0.8, kL=0.85, lR=0.6, kR=0.4, cape=0.7, grip=2.2)),
        (28 * F, A, dict(y=-0.15, z=0.06, pitch=0.15, yaw=0.38, head=0, aLx=-1.1, aLz=0.45, eL=-0.7, aRx=-0.8, aRz=0.55, eR=-1.1, lL=-0.63, kL=0.73, lR=0.46, kR=0.5, cape=0.5, grip=1.7)),
        (0.64, A, READY["vanguard"]),
    ]),
    "vanguard-3b": (0.16, 0.8, [
        (-0.16, A, dict(y=-0.3, z=0.1, pitch=0.26, yaw=0.3, aLx=-0.8, aLz=0.2, eL=-1, aRx=-1.6, aRz=0.6, eR=-1.2, lL=-1, kL=1.5, lR=-0.4, kR=1.6, cape=0.6, s=0.87, grip=2)),
        (-3 * F, A, dict(y=0.62, z=0.1, pitch=-0.42, yaw=0.35, head=0.2, aLx=-1.7, aLz=-0.6, eL=-0.6, aRx=-3.1, aRz=0.1, eR=-1.2, lL=-0.2, kL=1.3, lR=0.75, kR=1.6, cape=1.3, s=1.13, grip=1.7)),
        (0, S, dict(y=-0.46, z=0.42, pitch=0.78, yaw=-0.3, roll=-0.05, head=-0.45, aLx=0.5, aLz=-1, eL=-0.5, aRx=-1.1, aRz=0, eR=0, lL=-1.5, kL=1.7, lR=0.75, kR=0.95, cape=2, s=0.86, grip=2.8)),
        (4 * F, A, dict(y=-0.52, z=0.44, pitch=0.9, yaw=-0.36, roll=-0.06, head=-0.5, aLx=0.6, aLz=-1.05, eL=-0.5, aRx=-0.92, aRz=-0.05, eR=0, lL=-1.55, kL=1.85, lR=0.72, kR=1.1, cape=1.4, s=0.9, grip=2.78)),
        (18 * F, A, dict(y=-0.46, z=0.38, pitch=0.7, yaw=-0.3, roll=-0.04, head=-0.4, aLx=0.2, aLz=-0.7, eL=-0.8, aRx=-0.85, aRz=0, eR=-0.1, lL=-1.38, kL=1.6, lR=0.72, kR=0.9, cape=0.7, grip=2.7)),
        (32 * F, A, dict(y=-0.2, z=0.14, pitch=0.26, yaw=0.15, head=-0.05, aLx=-0.7, aLz=0.2, eL=-0.9, aRx=-0.6, aRz=0.5, eR=-0.8, lL=-0.8, kL=0.9, lR=0.5, kR=0.5, cape=0.6, grip=2.1)),
        (0.8, A, READY["vanguard"]),
    ]),

    # --- Archer: leaning out for the angle, off both feet, and from one knee -------------------------------------------
    "archer-1b": (3 * F, 0.62, [
        (-3 * F, A, {**DRAWN, "y": -0.12, "roll": -0.1, "draw": 1, "lL": -0.7, "kL": 0.8, "lR": 0.45, "kR": 0.3, "grip": 2.1}),
        (0, A, {**DRAWN, "y": -0.2, "z": 0.06, "roll": -0.2, "s": 1.02, "lL": -0.9, "kL": 1, "lR": 0.6, "kR": 0.2, "grip": 1.95, "cape": 0.9}),
        (2 * F, S, {**LOOSED, "y": -0.18, "z": -0.02, "pitch": -0.08, "roll": -0.25, "aRx": -0.7, "aRz": 1.75, "eR": -1.1, "lL": -0.88, "kL": 0.95, "lR": 0.6, "kR": 0.25, "cape": 1.5, "s": 1.05, "grip": 1.9}),
        (6 * F, A, {**LOOSED, "y": -0.16, "pitch": -0.04, "roll": -0.18, "aLz": -1.46, "aLx": -0.28, "aRx": -1.3, "aRz": 1.3, "eR": -1.7, "lL": -0.8, "kL": 0.85, "lR": 0.55, "kR": 0.28, "cape": 0.9, "grip": 2.1}),
        (11 * F, A, {**QUIVER, "y": -0.12, "pitch": 0.02, "roll": -0.06, "lL": -0.6, "kL": 0.65, "lR": 0.5, "kR": 0.3, "cape": 0.6}),
        (17 * F, A, {**READY["archer"], "yaw": 1.25, "aRx": READY["archer"]["aRx"] - 0.15}),
        (0.62, A, READY["archer"]),
    ]),
    "archer-2b": (3 * F, 0.62, [
        (-3 * F, A, {**DRAWN, "y": 0.12, "pitch": -0.06, "draw": 1, "lL": -0.7, "kL": 1.1, "lR": 0.1, "kR": 1.1, "s": 1.05}),
        (0, A, {**DRAWN, "y": 0.34, "z": 0.05, "pitch": -0.08, "s": 1.05, "lL": -0.95, "kL": 1.5, "lR": 0.2, "kR": 1.5, "cape": 1.4}),
        (2 * F, S, {**LOOSED, "y": 0.36, "z": -0.04, "pitch": -0.16, "roll": 0.08, "aRx": -0.3, "aRz": 1.75, "eR": -0.9, "lL": -0.9, "kL": 1.3, "lR": 0.35, "kR": 1.4, "cape": 1.8, "s": 1.07}),
        (7 * F, A, {**LOOSED, "y": 0.18, "z": -0.05, "pitch": -0.08, "aLz": -1.46, "aLx": -0.25, "aRx": -1.1, "aRz": 1.5, "eR": -1.5, "lL": -0.6, "kL": 0.7, "lR": 0.35, "kR": 0.8, "cape": 1.6}),
        (11 * F, A, {**QUIVER, "y": -0.2, "pitch": 0.1, "lL": -0.75, "kL": 1.1, "lR": 0.3, "kR": 1.05, "cape": 1, "s": 0.93}),
        (18 * F, A, {**READY["archer"], "y": -0.12, "yaw": 1.25, "aRx": READY["archer"]["aRx"] - 0.15, "lL": -0.5, "kL": 0.6, "lR": 0.4, "kR": 0.5}),
        (0.62, A, READY["archer"]),
    ]),
    "archer-3b": (0.2, 0.76, [
        (-0.2, A, {**on_string(yaw=1.2, aLx=-0.7, aLz=-0.95, eL=-1.5, grip=2.4, draw=0.1), "y": -0.2, "pitch": 0.1, "lL": -0.7, "kL": 1, "lR": 0.2, "kR": 1.1}),
        (-6 * F, A, {**DRAWN, "y": -0.45, "z": -0.05, "pitch": 0.02, "head": -0.04, "lL": -1.4, "kL": 1.45, "lR": 0.2, "kR": 1.6, "s": 0.96, "cape": 0.8}),
        (-2 * F, A, {**DRAWN, "y": -0.48, "z": -0.1, "pitch": -0.06, "yaw": 1.42, "head": -0.04, "lL": -1.42, "kL": 1.45, "lR": 0.18, "kR": 1.62, "s": 1.03, "draw": 1.5, "cape": 0.6}),
        (0, A, {**DRAWN, "y": -0.48, "z": -0.06, "pitch": -0.04, "yaw": 1.42, "lL": -1.42, "kL": 1.45, "lR": 0.18, "kR": 1.62}),
        (2 * F, S, {**LOOSED, "y": -0.46, "z": -0.2, "pitch": -0.2, "yaw": 1.52, "roll": 0.06, "aLz": -1.72, "aRx": 0.15, "aRz": 1.9, "eR": -0.35, "lL": -1.45, "kL": 1.3, "lR": 0.15, "kR": 1.62, "cape": 2, "s": 1.1}),
        (7 * F, A, {**LOOSED, "y": -0.46, "z": -0.22, "pitch": -0.16, "yaw": 1.5, "roll": 0.05, "aLz": -1.62, "aRx": 0.2, "aRz": 1.7, "eR": -0.45, "lL": -1.42, "kL": 1.35, "lR": 0.16, "kR": 1.62, "cape": 1.3, "s": 1.02}),
        (19 * F, A, {**LOOSED, "y": -0.36, "z": -0.1, "pitch": 0, "yaw": 1.35, "aLx": -0.3, "aLz": -1.25, "eL": -0.3, "aRx": -0.7, "aRz": 1.1, "eR": -1.3, "lL": -1.2, "kL": 1.3, "lR": 0.3, "kR": 1.3, "cape": 0.7}),
        (29 * F, A, {**QUIVER, "y": -0.14, "lL": -0.6, "kL": 0.7, "lR": 0.4, "kR": 0.6, "cape": 0.6}),
        (0.76, A, READY["archer"]),
    ]),
}

baked, problems = perform(MOVES, FPS)

path = os.path.join(ROOT, "apps/client/src/render/combos.ts")
with open(path, "w", newline="\n", encoding="utf8") as f:
    f.write("// Generated by scripts/blender/combos.py. Edit the poses there.\n\n")
    f.write(f"export const SWING_FPS = {FPS};\n")
    f.write("/** How each class stands between blows. */\n")
    f.write("export const GUARDS = " + json.dumps({k: {n: round({**REST, **v}[n], 3) for n in names} for k, v in READY.items()}, indent=2) + " as const;\n")
    f.write("/** Every blow of every combo, frame by frame: laid out like CLIPS in signatures.ts. Thousandths of a radian or metre. */\n")
    f.write("export const SWINGS: Record<string, { lead: number; blows: number[]; frames: number[][] }> = {\n")
    for name, rows in baked.items():
        windup = MOVES[name][0]
        blows = [round((t + windup) * FPS) for t, how, _ in MOVES[name][2] if how == "strike"][:1]
        f.write(f'  "{name}": {{ lead: {round(windup, 4)}, blows: {json.dumps(blows)}, frames: [\n')
        for r in rows: f.write("    [" + ",".join(str(round(v * 1000)) for v in r) + "],\n")
        f.write("  ] },\n")
    f.write("};\n")
print("wrote", path, os.path.getsize(path) // 1024, "KB")
sys.exit(1 if problems else 0)
