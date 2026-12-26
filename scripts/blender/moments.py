"""
Everything a hero does between the blows: dodges, landings, taking a hit, going
down and getting up again, what they get up to when nobody needs them, and the
emotes on the wheel (packages/shared/src/emotes.ts). Keyed
in Blender 5 on the stage in fight.py, played by apps/client/src/render/character.ts.

  blender -b -P scripts/blender/moments.py -- [--audit AUDIT.PY] [--still FOLDER]

Units as in signatures.py. Two kinds of pose:
  - standing ones, where the game puts the lower foot on the ground itself;
  - `free` ones, tumbling or lying down, where `y` is how far the lowest part of
    the whole body is off the ground. The height of the hips is worked out here.
Writes apps/client/src/render/moments.ts.
"""
import json, math, os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fight import DRAWN, READY, REST, ROOT, aimed, names, on_string, perform

FPS = 30
F = 1 / FPS
TURN = math.tau
A = "auto"

# How they stand when there is nothing to do (character.ts, Mode.Ground).
STAND = dict(pitch=0, aLx=0, aLz=-0.13, eL=-0.3, aRx=0, aRz=0.13, eR=-0.3, lL=0, lR=0, kL=0.1, kR=0.1, cape=0.15)
def free(**pose): return {**pose, "free": True}
def standing(aim, **pose): return aimed(aim, **{**STAND, **pose})

def mirrored(pose):
    """The same pose the other way round."""
    out = dict(pose)
    for a in ("yaw", "roll"):
        if a in pose: out[a] = -pose[a]
    for l, r, sign in (("aLx", "aRx", 1), ("aLz", "aRz", -1), ("eL", "eR", 1), ("lL", "lR", 1), ("kL", "kR", 1)):
        out[l], out[r] = sign * pose[r], sign * pose[l]
    return out

# Curled up small, chin in.
BALL = dict(head=0.5, aLx=-1.3, aLz=0.25, eL=-1.5, aRx=-1.2, aRz=-0.2, eR=-1.5, lL=-2.15, kL=2.3, lR=-1.95, kR=2.2, cape=0.7, s=0.93, grip=1.7)
# Flat on their front, one arm thrown out ahead.
PRONE = dict(y=0, pitch=1.5, roll=0.1, head=0.05, aLx=-2.5, aLz=-0.5, eL=-0.5, aRx=-0.35, aRz=0.75, eR=-0.35, lL=0.06, kL=0.1, lR=-0.1, kR=0.35, cape=0.1, grip=0.45)
# Down on one knee and one fist.
FIST = dict(y=-0.52, z=0.1, pitch=0.72, yaw=-0.2, head=-0.35, aLx=0.6, aLz=-1.2, eL=-0.3, aRx=-0.95, aRz=0.1, eR=0, lL=-1.5, kL=1.75, lR=0.2, kR=1.7, cape=1.8, s=0.88)

SIDE = [
    (-2 * F, A, free(y=0, pitch=0.2, yaw=0.1, roll=-0.35, aLx=-0.4, aLz=-0.9, eL=-0.5, aRx=-0.5, aRz=0.2, eR=-0.9, lL=-0.5, kL=0.9, lR=-1, kR=1.6, cape=0.7, s=0.92, grip=2.2)),
    (0, A, free(y=0.1, pitch=0.25, roll=-1.15, aLx=-0.7, aLz=-1.7, eL=-0.2, aRx=-0.9, aRz=0.9, eR=-0.4, lL=0, kL=0.5, lR=-1, kR=1.7, cape=1.4, s=1.08, grip=2.4)),
    (2 * F, A, free(y=0.34, pitch=0.3, roll=-2.6, aLx=-1.1, aLz=-0.8, eL=-1.1, aRx=-1, aRz=0.5, eR=-1.2, lL=-1.3, kL=1.8, lR=-1.5, kR=2, cape=1.5, grip=2)),
    (4 * F, A, free(y=0.36, pitch=0.3, roll=-4.1, aLx=-1.1, aLz=-0.7, eL=-1.2, aRx=-1, aRz=0.6, eR=-1.1, lL=-1.5, kL=2, lR=-1.2, kR=1.8, cape=1.4, grip=2)),
    (6 * F, A, free(y=0.2, pitch=0.3, roll=-5.5, aLx=-0.7, aLz=-1.1, eL=-0.5, aRx=-0.6, aRz=1.2, eR=-0.4, lL=-0.7, kL=0.9, lR=-0.6, kR=1.3, cape=1.5, s=1.06, grip=2.3)),
    # One foot down, sliding to a stop on the other.
    (8 * F, A, free(y=0, pitch=0.5, yaw=-0.25, roll=0.12 - TURN, head=-0.35, aLx=0.3, aLz=-1.2, eL=-0.4, aRx=-0.6, aRz=1, eR=-0.5, lL=-1.5, kL=1.7, lR=-0.4, kR=1.5, cape=1.4, s=0.9, grip=2.4)),
    (11 * F, A, free(y=0, pitch=0.4, yaw=-0.2, roll=0.06 - TURN, head=-0.28, aLx=0.2, aLz=-0.9, eL=-0.6, aRx=-0.5, aRz=0.7, eR=-0.6, lL=-1.3, kL=1.45, lR=-0.2, kR=1.2, cape=0.8, grip=2.4)),
    (17 * F, A, free(y=0, **{**STAND, "roll": -TURN})),
]
# The rolls look the other way round when mirrored, but the weapon stays in the right hand: only the body turns over.

# --- The jig: eight beats at 150 to the minute, a pose on each beat and one between ---------------------------------

BEAT = 12 * F
def step(**pose): return {**STAND, "head": -0.1, "cape": 0.6, **pose}
# Down on the beat, up and kicking off it, one arm over the head and the other on the hip.
DOWN = step(pitch=0.1, aLx=-2.5, aLz=-0.5, eL=-0.7, aRx=0.25, aRz=0.6, eR=-1.3, lL=-0.35, kL=0.75, lR=-0.15, kR=0.65, s=0.93)
KICK = step(y=0.2, pitch=-0.12, yaw=0.22, roll=0.08, aLx=-2.8, aLz=-0.35, eL=-0.3, aRx=0.25, aRz=0.7, eR=-1.4, lL=-1.25, kL=0.3, lR=0.12, kR=0.15, s=1.06)
CROSS = step(pitch=0.06, yaw=-0.18, aLx=-2.6, aLz=-0.45, eL=-0.5, aRx=0.25, aRz=0.65, eR=-1.35, lL=-0.6, kL=1, lR=-0.05, kR=0.45, s=0.96)
KICK2 = {**KICK, "y": 0.16, "yaw": 0.1, "lL": -0.95, "kL": 0.15}
WIDE = dict(aLx=-0.25, aLz=-1.5, eL=-0.15, aRx=-0.25, aRz=1.5, eR=-0.15)
CLAP = dict(aLx=-1.75, aLz=0.42, eL=-0.45, aRx=-1.75, aRz=-0.42, eR=-0.45)
JIG = [
    (0, DOWN), (0.5, KICK), (1, CROSS), (1.5, KICK2),
    (2, mirrored({**REST, **DOWN})), (2.5, mirrored({**REST, **KICK})), (3, mirrored({**REST, **CROSS})), (3.5, mirrored({**REST, **KICK2})),
    # Once round on the toes with the arms out.
    (4, step(pitch=0.08, yaw=-0.35, **{**WIDE, "aLz": -0.8, "aRz": 0.8}, lL=-0.4, kL=0.7, lR=0, kR=0.5, s=0.94)),
    (4.5, step(y=0.14, yaw=1.5, **WIDE, lL=-0.3, kL=0.5, lR=0.1, kR=0.1, cape=1.2, s=1.05)),
    (5, step(yaw=3.3, roll=0.05, **WIDE, lL=-0.1, kL=0.2, lR=-0.7, kR=1.3, cape=1.5, s=1.03)),
    (5.5, step(y=0.1, yaw=5.1, **WIDE, lL=-0.6, kL=1.2, lR=0.1, kR=0.1, cape=1.4, s=1.04)),
    # Two claps, and a star jump to finish.
    (6, step(pitch=0.22, yaw=TURN, head=0, **CLAP, lL=-0.55, kL=1, lR=-0.3, kR=0.95, s=0.92)),
    (6.5, step(pitch=0, yaw=TURN, **{**CLAP, "aLz": -0.5, "aRz": 0.5}, lL=-0.25, kL=0.35, lR=0, kR=0.3, s=1.02)),
    (7, step(pitch=0.3, yaw=TURN, head=0, **CLAP, lL=-0.8, kL=1.4, lR=-0.5, kR=1.35, s=0.88)),
    (7.5, step(y=0.62, pitch=-0.18, yaw=TURN, aLx=-2.6, aLz=-0.75, eL=-0.1, aRx=-2.6, aRz=0.75, eR=-0.1, lL=-0.75, kL=0.9, lR=0.55, kR=0.9, cape=1.6, s=1.13)),
]
# Breathing, and looking about, on the ground: one knee up, leaning back on a hand.
SAT = free(y=0, pitch=-0.2, yaw=0.12, head=0.05, aLx=0.62, aLz=-0.42, eL=-0.08, aRx=-0.95, aRz=0.16, eR=-0.5, lL=-1.42, kL=0.12, lR=-2.2, kR=1.55, cape=0.1)

def going_round(lead_in, cycle, period, turn=0.0):
    """
    Keys for a clip that goes round: the way in, the cycle, and enough of it over again that
    the curves at both ends of the part that repeats are the same curves.
    """
    keys = list(lead_in) + [(at, A, pose) for at, pose in cycle]
    again = [(at + period, A, {**pose, "yaw": pose.get("yaw", 0) + turn}) for at, pose in cycle]
    return keys + again[:max(4, len(cycle) // 2)]
# The part that goes round: from, and how long (seconds).
ROUND = {"dance": (BEAT, 8 * BEAT), "sit": (3.2, 6.4)}

MOVES = {
    # --- Dodges: the server slides them for 0.22 s; the body makes something of it ---------------------------------
    # Over the shoulder and straight back onto the feet.
    "dodge-f": (2 * F, 0.56, [
        (-2 * F, A, free(y=0, pitch=0.55, aLx=-1.3, aLz=0, eL=-0.5, aRx=-1.1, aRz=0.1, eR=-0.6, lL=-1.3, kL=1.5, lR=-0.4, kR=1.1, cape=0.8, s=0.95, grip=2)),
        (0, A, free(y=0.04, pitch=1.5, head=0.45, aLx=-2.3, aLz=0.1, eL=-0.7, aRx=-2.1, aRz=-0.1, eR=-0.8, lL=-1, kL=1.3, lR=-0.7, kR=1.5, cape=1.2, grip=1.8)),
        (2 * F, A, free(y=0, pitch=2.9, **BALL)),
        (4 * F, A, free(y=0, pitch=4.4, **BALL)),
        (6 * F, A, free(y=0, pitch=5.7, **{**BALL, "head": 0.2, "lL": -1.95, "kL": 1.8, "lR": -1.3, "kR": 2.1, "aLx": -1, "eL": -0.9})),
        (8 * F, A, free(y=0, pitch=TURN + 0.5, head=-0.3, aLx=-0.2, aLz=-0.8, eL=-0.6, aRx=-0.4, aRz=0.7, eR=-0.6, lL=-1.8, kL=1.75, lR=-0.7, kR=1.75, cape=1.3, s=0.92, grip=2.3)),
        (11 * F, A, free(y=0, pitch=TURN + 0.32, head=-0.2, aLx=-0.1, aLz=-0.5, eL=-0.7, aRx=-0.3, aRz=0.45, eR=-0.6, lL=-1.15, kL=1.15, lR=-0.1, kR=0.9, cape=0.8, grip=2.4)),
        (17 * F, A, free(y=0, **{**STAND, "pitch": TURN + 0.05})),
    ]),
    # Away from them without looking away: a backflip.
    "dodge-b": (2 * F, 0.6, [
        (-2 * F, A, free(y=0, pitch=0.1, aLx=0.7, aLz=-0.4, eL=-0.3, aRx=0.7, aRz=0.4, eR=-0.3, lL=-1.1, kL=1.7, lR=-0.9, kR=1.6, cape=0.4, s=0.88, grip=2.4)),
        (0, A, free(y=0.12, pitch=-0.75, head=-0.35, aLx=-2.7, aLz=-0.2, eL=-0.2, aRx=-2.6, aRz=0.25, eR=-0.2, lL=0.15, kL=0.25, lR=0.3, kR=0.5, cape=1.2, s=1.13, grip=2.6)),
        (2 * F, A, free(y=0.42, pitch=-2.2, head=-0.25, aLx=-2.5, aLz=-0.35, eL=-0.4, aRx=-2.3, aRz=0.4, eR=-0.5, lL=-1.2, kL=1.2, lR=-0.8, kR=1.3, cape=1.7, s=1.05, grip=2.4)),
        (4 * F, A, free(y=0.52, pitch=-3.75, head=0, aLx=-1.2, aLz=-0.6, eL=-0.9, aRx=-1.1, aRz=0.6, eR=-0.9, lL=-1.75, kL=1.9, lR=-1.5, kR=1.9, cape=1.7, grip=2.2)),
        (6 * F, A, free(y=0.36, pitch=-5.05, head=0.1, aLx=-0.7, aLz=-1.1, eL=-0.5, aRx=-0.6, aRz=1.1, eR=-0.4, lL=-1.3, kL=1.1, lR=-0.9, kR=1.1, cape=1.8, s=1.05, grip=2.3)),
        (8 * F, A, free(y=0, pitch=0.6 - TURN, head=-0.4, aLx=0.3, aLz=-1.15, eL=-0.4, aRx=0.1, aRz=1.1, eR=-0.4, lL=-1.75, kL=1.7, lR=-0.75, kR=1.75, cape=1.6, s=0.87, grip=2.4)),
        (11 * F, A, free(y=0, pitch=0.45 - TURN, head=-0.3, aLx=0.2, aLz=-0.9, eL=-0.5, aRx=0, aRz=0.85, eR=-0.5, lL=-1.45, kL=1.45, lR=-0.5, kR=1.4, cape=0.9, grip=2.4)),
        (18 * F, A, free(y=0, **{**STAND, "pitch": 0.04 - TURN})),
    ]),
    # Off one foot, over sideways, down on the other.
    "dodge-r": (2 * F, 0.57, SIDE),
    "dodge-l": (2 * F, 0.57, [(t, how, free(**mirrored({**REST, **{k: v for k, v in p.items() if k != "free"}}))) for t, how, p in SIDE]),

    # --- Coming down and stopping ------------------------------------------------------------------------------------
    "land": (F, 0.4, [
        (-F, A, dict(pitch=0.1, aLx=-0.3, aLz=-0.8, eL=-0.5, aRx=-0.3, aRz=0.8, eR=-0.5, lL=-0.5, kL=0.7, lR=-0.1, kR=0.5, cape=1.2, s=1.04)),
        (F, A, dict(pitch=0.36, head=-0.2, aLx=0.35, aLz=-0.7, eL=-0.4, aRx=0.3, aRz=0.7, eR=-0.4, lL=-0.95, kL=1.45, lR=-0.45, kR=1.35, cape=1.3, s=0.9)),
        (4 * F, A, dict(pitch=0.28, head=-0.16, aLx=0.2, aLz=-0.45, eL=-0.45, aRx=0.18, aRz=0.45, eR=-0.45, lL=-0.75, kL=1.1, lR=-0.3, kR=0.95, cape=0.7)),
        (12 * F, A, STAND),
    ]),
    "land-hard": (F, 0.8, [
        (-F, A, dict(pitch=0.2, aLx=-0.6, aLz=-1, eL=-0.3, aRx=-1.4, aRz=0.6, eR=-0.6, lL=-0.8, kL=0.9, lR=0.1, kR=0.9, cape=1.6, s=1.06)),
        (F, A, FIST),
        (7 * F, A, {**FIST, "pitch": 0.68, "s": 0.97, "cape": 0.7, "aLx": 0.45, "aLz": -1}),
        (14 * F, A, dict(y=-0.2, pitch=0.3, yaw=-0.1, head=-0.1, aLx=0, aLz=-0.4, eL=-0.5, aRx=-0.4, aRz=0.3, eR=-0.5, lL=-0.95, kL=1.05, lR=0.3, kR=0.9, cape=0.5)),
        (24 * F, A, STAND),
    ]),
    # Pulled up short: heels in, leaning back against it.
    "skid": (2 * F, 0.44, [
        (-2 * F, A, dict(pitch=0.1, yaw=0.1, aLx=-0.4, aLz=-0.3, eL=-0.9, aRx=0.3, aRz=0.3, eR=-0.9, lL=-0.6, kL=0.4, lR=0.4, kR=0.8, cape=1)),
        (F, A, dict(pitch=-0.28, yaw=0.5, roll=0.06, head=0.12, aLx=-0.8, aLz=-0.9, eL=-0.4, aRx=0.4, aRz=0.9, eR=-0.6, lL=-0.85, kL=0.25, lR=-0.15, kR=1.05, cape=0.2, s=0.96)),
        (5 * F, A, dict(pitch=-0.2, yaw=0.42, roll=0.04, head=0.08, aLx=-0.55, aLz=-0.7, eL=-0.5, aRx=0.25, aRz=0.7, eR=-0.6, lL=-0.7, kL=0.3, lR=-0.05, kR=0.9, cape=0.9)),
        (13 * F, A, STAND),
    ]),

    # --- In the air ---------------------------------------------------------------------------------------------------------
    # Taking off: wound up, straight as an arrow, one full turn, and the arms thrown wide.
    "takeoff": (2 * F, 0.6, [
        (-2 * F, A, dict(y=0.12, pitch=0.35, yaw=-0.3, head=-0.3, aLx=-0.6, aLz=0.1, eL=-1, aRx=-0.6, aRz=-0.1, eR=-1, lL=-1.2, kL=1.8, lR=-0.9, kR=1.7, cape=0.6, s=0.88)),
        (F, A, dict(y=0.2, pitch=-0.05, yaw=1.6, head=-0.25, aLx=0.15, aLz=0, eL=-0.1, aRx=0.15, aRz=0, eR=-0.1, lL=0.15, kL=0.05, lR=0.2, kR=0.1, cape=0.3, s=1.16)),
        (6 * F, A, dict(y=0.14, pitch=0.05, yaw=5, head=-0.2, aLx=0.1, aLz=-0.2, eL=-0.15, aRx=0.1, aRz=0.2, eR=-0.15, lL=0.1, kL=0.1, lR=0.25, kR=0.3, cape=0.5, s=1.08)),
        (10 * F, A, dict(y=0.1001, pitch=-0.1, yaw=TURN, head=-0.1, aLx=-0.3, aLz=-1.45, eL=-0.15, aRx=-0.3, aRz=1.45, eR=-0.15, lL=-0.35, kL=0.8, lR=0.3, kR=0.6, cape=1.2, s=1.02)),
        (18 * F, A, dict(y=0.1001, pitch=0.15, yaw=TURN, aLx=0.1, aLz=-0.44, eL=-0.5, aRx=0.1, aRz=0.44, eR=-0.5, lL=0.05, kL=0.42, lR=0.25, kR=0.7, cape=0.6)),
    ]),
    # Thrown up off an enemy: a front somersault.
    "vault": (F, 0.62, [
        (-F, A, dict(y=0.12, pitch=0.2, aLx=-2.6, aLz=-0.2, eL=-0.3, aRx=-2.4, aRz=0.2, eR=-0.3, lL=-0.3, kL=0.6, lR=0.4, kR=0.5, cape=0.8, s=1.12, grip=2)),
        (3 * F, A, dict(y=0.12, pitch=1.9, **BALL)),
        (7 * F, A, dict(y=0.12, pitch=4.3, **BALL)),
        (11 * F, A, dict(y=0.12, pitch=TURN - 0.1, head=-0.1, aLx=-0.8, aLz=-1.2, eL=-0.3, aRx=-1.6, aRz=0.7, eR=-0.8, lL=-0.9, kL=1.1, lR=0.3, kR=0.9, cape=1.6, s=1.06, grip=2)),
        (18 * F, A, dict(y=0.1001, pitch=TURN + 0.1, aLx=-0.3, aLz=-0.6, eL=-0.6, aRx=-0.3, aRz=0.5, eR=-0.6, lL=-0.2, kL=0.5, lR=0.3, kR=0.5, cape=0.8, grip=2.2)),
    ]),

    # --- Taking it -----------------------------------------------------------------------------------------------------------
    "reel-f": (F, 0.52, [
        (-F, A, dict(pitch=0, aLx=-0.4, aLz=-0.4, aRx=-0.3, aRz=0.4, lL=-0.2, kL=0.3, lR=0.2, kR=0.3)),
        (F, A, dict(z=-0.12, pitch=-0.46, yaw=0.4, roll=-0.1, head=-0.3, aLx=-1.1, aLz=-0.9, eL=-0.6, aRx=-0.8, aRz=1.1, eR=-0.4, lL=-0.75, kL=0.3, lR=0.5, kR=0.45, cape=0.1, s=0.95)),
        (5 * F, A, dict(z=-0.2, pitch=-0.24, yaw=0.3, roll=-0.06, head=0.1, aLx=-0.6, aLz=-0.8, eL=-0.7, aRx=-0.4, aRz=0.9, eR=-0.5, lL=-0.6, kL=0.7, lR=0.6, kR=0.6, cape=0.8)),
        (15 * F, A, STAND),
    ]),
    "reel-b": (F, 0.52, [
        (-F, A, dict(pitch=0.1, aLx=0.2, aLz=-0.4, aRx=0.2, aRz=0.4, lL=-0.2, kL=0.3, lR=0.2, kR=0.3)),
        (F, A, dict(z=0.14, pitch=0.55, yaw=-0.3, roll=0.08, head=-0.4, aLx=0.9, aLz=-0.9, eL=-0.3, aRx=0.7, aRz=1, eR=-0.3, lL=-0.95, kL=0.8, lR=0.6, kR=0.4, cape=1.3, s=0.96)),
        (5 * F, A, dict(z=0.22, pitch=0.4, yaw=-0.2, roll=0.04, head=-0.1, aLx=0.3, aLz=-0.8, eL=-0.5, aRx=0.2, aRz=0.8, eR=-0.5, lL=-1, kL=1.05, lR=0.55, kR=0.5, cape=0.8)),
        (15 * F, A, STAND),
    ]),
    # A parry: the blow turned aside with a snap of the wrist.
    "deflect": (F, 0.5, [
        (-F, A, dict(y=-0.12, pitch=0.1, yaw=-0.3, aLx=-0.8, aLz=0, eL=-1, aRx=-1.35, aRz=-0.75, eR=-0.6, lL=-0.6, kL=0.7, lR=0.4, kR=0.5, grip=2)),
        (F, A, dict(y=-0.16, z=-0.12, pitch=-0.14, yaw=0.8, roll=0.12, head=0, aLx=0.2, aLz=-1, eL=-0.5, aRx=-2.1, aRz=1.1, eR=-0.15, lL=-0.8, kL=0.75, lR=0.5, kR=0.7, cape=1.3, s=1.06, grip=2.9)),
        (5 * F, A, dict(y=-0.16, z=-0.14, pitch=-0.1, yaw=0.9, roll=0.12, head=0, aLx=0.15, aLz=-0.9, eL=-0.6, aRx=-2.2, aRz=1.15, eR=-0.3, lL=-0.75, kL=0.75, lR=0.5, kR=0.7, cape=0.8, grip=2.8)),
        (15 * F, A, READY["saber"]),
    ]),
    # Caught on the shield: driven back a step, and holding.
    "brace": (F, 0.46, [
        (-F, A, dict(y=-0.2, z=0.05, pitch=0.2, yaw=-0.2, aLx=-1.4, aLz=0.7, eL=-0.1, aRx=-0.2, aRz=0.6, eR=-0.8, lL=-0.8, kL=0.9, lR=0.5, kR=0.6, grip=2)),
        (F, A, dict(y=-0.34, z=-0.3, pitch=-0.06, yaw=-0.45, roll=-0.06, head=0.12, aLx=-1, aLz=0.75, eL=-0.9, aRx=0.5, aRz=0.9, eR=-0.6, lL=-1.1, kL=0.9, lR=0.35, kR=1.35, cape=0.1, s=0.9, grip=2.2)),
        (5 * F, A, dict(y=-0.32, z=-0.24, pitch=0.14, yaw=-0.35, roll=-0.04, head=0, aLx=-1.15, aLz=0.75, eL=-0.6, aRx=0.3, aRz=0.8, eR=-0.7, lL=-1.05, kL=1.1, lR=0.45, kR=1.05, cape=0.8, grip=2.1)),
        (14 * F, A, dict(y=-0.15, pitch=0.12, yaw=-0.2, aLx=-1.3, aLz=0.8, eL=-0.1, aRx=-0.2, aRz=0.5, eR=-0.7, lL=-0.5, kL=0.5, lR=0.35, kR=0.45, grip=2.1)),
    ]),

    # --- Down, and up again ----------------------------------------------------------------------------------------------------
    # Rocked back, the knees go, a moment upright on them, and over.
    "down": (F, 1.1, [
        (-F, A, aimed(1.2, **free(y=0, pitch=-0.1, aLx=-0.6, aLz=-0.6, aRx=-0.5, aRz=0.6, lL=-0.2, kL=0.4, lR=0.2, kR=0.3))),
        (3 * F, A, aimed(1.3, **free(y=0, z=-0.08, pitch=-0.34, yaw=0.25, head=-0.4, aLx=-0.9, aLz=-1, eL=-0.5, aRx=-0.5, aRz=0.9, eR=-0.5, lL=-0.2, kL=0.7, lR=0.3, kR=0.7, cape=0.3))),
        (8 * F, A, aimed(2, **free(y=0, pitch=0, yaw=0.15, head=0.25, aLx=0, aLz=-0.35, eL=-0.4, aRx=0, aRz=0.35, eR=-0.4, lL=0.05, kL=1.6, lR=0, kR=1.55, cape=0.8, s=0.95))),
        (13 * F, A, aimed(2, **free(y=0, pitch=0.2, yaw=0.08, head=0.45, aLx=-0.2, aLz=-0.2, eL=-0.3, aRx=-0.15, aRz=0.2, eR=-0.3, lL=-0.1, kL=1.7, lR=-0.12, kR=1.65, cape=0.3))),
        (19 * F, A, aimed(1.75, **free(y=0, pitch=1.05, roll=0.06, head=0.1, aLx=-1.7, aLz=-0.35, eL=-0.5, aRx=-0.6, aRz=0.6, eR=-0.4, lL=-0.1, kL=0.75, lR=-0.2, kR=0.8, cape=0.9))),
        (22 * F, A, free(**{**PRONE, "pitch": 1.56, "cape": 0.6, "s": 1.03})),
        (25 * F, A, free(**{**PRONE, "pitch": 1.46, "y": 0.02})),
        (33 * F, A, free(**PRONE)),
    ]),
    "rise": (F, 1.15, [
        (-F, A, free(**PRONE)),
        (6 * F, A, aimed(1.6, **free(y=0, pitch=1.15, roll=0.04, head=0.15, aLx=-1.5, aLz=-0.25, eL=-0.5, aRx=-1.4, aRz=0.35, eR=-0.5, lL=-0.6, kL=1.1, lR=-0.75, kR=1.6, cape=0.2, s=0.97))),
        (14 * F, A, aimed(1.5, **free(y=0, pitch=0.6, yaw=0.1, head=0, aLx=-1.4, aLz=0.1, eL=-0.5, aRx=-0.9, aRz=0.35, eR=-0.4, lL=-2.05, kL=1.75, lR=-0.6, kR=1.65, cape=0.3, s=0.95))),
        (18 * F, A, aimed(1.5, **free(y=0, pitch=0.62, yaw=0.08, head=0.1, aLx=-1.3, aLz=0.12, eL=-0.55, aRx=-0.85, aRz=0.35, eR=-0.4, lL=-2, kL=1.7, lR=-0.55, kR=1.62, cape=0.2, s=0.93))),
        (26 * F, A, aimed(1.9, **free(y=0, pitch=0.2, head=-0.15, aLx=-0.3, aLz=-0.2, eL=-0.5, aRx=-0.3, aRz=0.25, eR=-0.5, lL=-0.6, kL=0.65, lR=0, kR=0.35, cape=0.4, s=1.03))),
        (34 * F, A, aimed(2.1, **free(y=0, **STAND))),
    ]),
    # Down on one knee beside a friend, both hands on them.
    "kneel": (6 * F, 0.5, [
        (-6 * F, A, STAND),
        (0, A, dict(y=-0.4, pitch=0.42, yaw=-0.1, head=0.12, aLx=-1, aLz=0.05, eL=-0.5, aRx=-0.9, aRz=0, eR=-0.6, lL=-1.5, kL=1.6, lR=0.1, kR=1.6, cape=0.5, s=0.96)),
        (6 * F, A, dict(y=-0.42, pitch=0.5, yaw=-0.05, head=0.18, aLx=-1.1, aLz=0.12, eL=-0.4, aRx=-1.05, aRz=-0.08, eR=-0.45, lL=-1.5, kL=1.62, lR=0.12, kR=1.62, cape=0.2)),
        (15 * F, A, dict(y=-0.42, pitch=0.46, yaw=-0.05, head=0.18, aLx=-1.08, aLz=0.12, eL=-0.42, aRx=-1.02, aRz=-0.08, eR=-0.47, lL=-1.5, kL=1.62, lR=0.12, kR=1.62, cape=0.15)),
    ]),

    # --- Winning ------------------------------------------------------------------------------------------------------------------
    # Up off the ground with it held high, then twice more for good measure.
    "cheer": (4 * F, 1.75, [
        (-4 * F, A, STAND),
        (0, A, standing(1.6, y=-0.2, pitch=0.4, head=0, aLx=0.4, aLz=-0.4, eL=-0.9, aRx=0.3, aRz=0.4, eR=-1, lL=-0.9, kL=1.45, lR=-0.5, kR=1.4, cape=0.4, s=0.87)),
        (5 * F, A, standing(0.1, y=0.55, pitch=-0.2, yaw=0.15, head=-0.2, aLx=-2.7, aLz=-0.35, eL=-0.2, aRx=-3, aRz=0.2, eR=0, lL=-0.4, kL=1.3, lR=0.4, kR=1.4, cape=1.3, s=1.14)),
        (11 * F, A, standing(0.1, y=-0.1, pitch=0.12, yaw=0.1, head=-0.3, aLx=-2.5, aLz=-0.4, eL=-0.5, aRx=-2.8, aRz=0.25, eR=-0.3, lL=-0.65, kL=0.95, lR=-0.1, kR=0.8, cape=1.3, s=0.92)),
        (16 * F, A, standing(0.3, pitch=0.05, yaw=0.2, head=-0.2, aLx=-1.5, aLz=-0.3, eL=-1.7, aRx=-1.9, aRz=0.35, eR=-1.4, lL=-0.3, kL=0.35, lR=0.2, kR=0.3, cape=0.5)),
        (21 * F, A, standing(0, pitch=-0.14, yaw=0.05, head=-0.2, aLx=-2.7, aLz=-0.3, eL=-0.3, aRx=-3.05, aRz=0.15, eR=0, lL=-0.2, kL=0.12, lR=0.25, kR=0.1, cape=0.8, s=1.05)),
        (27 * F, A, standing(0.3, pitch=0.05, yaw=0.2, head=-0.2, aLx=-1.5, aLz=-0.3, eL=-1.7, aRx=-1.9, aRz=0.35, eR=-1.4, lL=-0.3, kL=0.35, lR=0.2, kR=0.3, cape=0.5)),
        (32 * F, A, standing(0, pitch=-0.16, yaw=0, head=-0.22, aLx=-2.75, aLz=-0.3, eL=-0.2, aRx=-3.1, aRz=0.12, eR=0, lL=-0.2, kL=0.1, lR=0.25, kR=0.08, cape=0.8, s=1.06)),
        (41 * F, A, standing(0.05, pitch=-0.12, yaw=0, head=-0.18, aLx=-2.6, aLz=-0.3, eL=-0.3, aRx=-3, aRz=0.15, eR=-0.1, lL=-0.2, kL=0.12, lR=0.22, kR=0.1, cape=0.5)),
        (52 * F, A, standing(2.2)),
    ]),

    # --- Because they feel like it: the emote wheel ------------------------------------------------------------------------------
    # The weapon is put away first (character.ts), so both hands are free.
    "wave": (4 * F, 1.7, [
        (-4 * F, A, STAND),
        (4 * F, A, {**STAND, "pitch": -0.06, "yaw": -0.1, "roll": 0.05, "head": -0.12, "aLx": 0.25, "aLz": -0.55, "eL": -1.25, "aRx": -2.8, "aRz": 0.2, "eR": -0.35, "lL": -0.12, "lR": 0.14, "s": 1.05}),
        (10 * F, A, {**STAND, "pitch": -0.06, "yaw": -0.05, "roll": -0.05, "head": -0.1, "aLx": 0.25, "aLz": -0.6, "eL": -1.3, "aRx": -2.75, "aRz": 0.95, "eR": -0.2, "lL": -0.12, "lR": 0.14, "s": 1.02}),
        (16 * F, A, {**STAND, "pitch": -0.05, "yaw": -0.1, "roll": 0.05, "head": -0.1, "aLx": 0.25, "aLz": -0.56, "eL": -1.3, "aRx": -2.8, "aRz": 0.1, "eR": -0.4, "lL": -0.12, "lR": 0.14, "s": 1.03}),
        (22 * F, A, {**STAND, "pitch": -0.06, "yaw": -0.05, "roll": -0.05, "head": -0.1, "aLx": 0.25, "aLz": -0.6, "eL": -1.3, "aRx": -2.75, "aRz": 0.9, "eR": -0.2, "lL": -0.12, "lR": 0.14, "s": 1.02}),
        (28 * F, A, {**STAND, "pitch": -0.05, "yaw": -0.1, "roll": 0.04, "head": -0.1, "aLx": 0.25, "aLz": -0.56, "eL": -1.3, "aRx": -2.8, "aRz": 0.15, "eR": -0.4, "lL": -0.12, "lR": 0.14, "s": 1.03}),
        (34 * F, A, {**STAND, "pitch": -0.05, "yaw": -0.06, "roll": -0.03, "head": -0.08, "aLx": 0.2, "aLz": -0.5, "eL": -1.1, "aRx": -2.6, "aRz": 0.7, "eR": -0.3, "lL": -0.1, "lR": 0.12}),
        (51 * F, A, STAND),
    ]),
    # An arm thrown wide, a foot drawn back, and all the way down.
    "bow": (4 * F, 2.1, [
        (-4 * F, A, STAND),
        (6 * F, A, {**STAND, "pitch": -0.12, "yaw": -0.15, "head": -0.15, "aLx": -0.2, "aLz": -0.9, "eL": -0.3, "aRx": -1.7, "aRz": 1.05, "eR": -0.2, "lL": -0.15, "kL": 0.1, "lR": 0.15, "s": 1.05}),
        (17 * F, A, {**STAND, "pitch": 1.02, "yaw": 0.1, "head": 0.3, "aLx": 0.55, "aLz": -1.25, "eL": -0.15, "aRx": -0.75, "aRz": -0.5, "eR": -1.7, "lL": -0.4, "kL": 0.18, "lR": 0.5, "kR": 0.5, "cape": 0.25, "s": 0.97}),
        (34 * F, A, {**STAND, "pitch": 1.08, "yaw": 0.1, "head": 0.34, "aLx": 0.6, "aLz": -1.3, "eL": -0.15, "aRx": -0.72, "aRz": -0.5, "eR": -1.72, "lL": -0.4, "kL": 0.2, "lR": 0.5, "kR": 0.52, "cape": 0.04, "s": 0.97}),
        (48 * F, A, {**STAND, "pitch": -0.04, "yaw": 0.02, "head": -0.1, "aLx": -0.05, "aLz": -0.35, "eL": -0.4, "aRx": -0.5, "aRz": 0.3, "eR": -0.7, "lL": -0.1, "lR": 0.12, "s": 1.02}),
        (63 * F, A, STAND),
    ]),
    # Head back, holding their sides; then it doubles them over.
    "laugh": (4 * F, 2.8, [
        (-4 * F, A, STAND),
        *((( 5 + 5 * i) * F, A, {**STAND, "pitch": (-0.3, -0.16)[i % 2], "yaw": 0.06, "head": (-0.42, -0.26)[i % 2], "aLx": -0.62, "aLz": 0.5, "eL": (-1.5, -1.62)[i % 2], "aRx": -0.62, "aRz": -0.5, "eR": (-1.62, -1.5)[i % 2], "lL": -0.2, "kL": (0.15, 0.4)[i % 2], "lR": 0.08, "kR": (0.1, 0.35)[i % 2], "s": (1.04, 0.95)[i % 2]}) for i in range(6)),
        (40 * F, A, {**STAND, "pitch": 0.75, "yaw": -0.1, "head": 0.2, "aLx": -0.75, "aLz": 0.45, "eL": -1.4, "aRx": -1.7, "aRz": 0.35, "eR": -1.2, "lL": -0.45, "kL": 0.65, "lR": 0.1, "kR": 0.55, "s": 0.94}),
        # A slap on the knee, and another.
        (45 * F, A, {**STAND, "pitch": 0.95, "yaw": -0.2, "head": 0.28, "aLx": -0.7, "aLz": 0.45, "eL": -1.4, "aRx": -0.95, "aRz": -0.05, "eR": -0.35, "lL": -0.45, "kL": 0.8, "lR": 0.1, "kR": 0.7, "s": 0.92}),
        (51 * F, A, {**STAND, "pitch": 0.7, "yaw": -0.1, "head": 0.1, "aLx": -0.75, "aLz": 0.45, "eL": -1.4, "aRx": -1.65, "aRz": 0.35, "eR": -1.1, "lL": -0.45, "kL": 0.6, "lR": 0.1, "kR": 0.5, "s": 0.98}),
        (56 * F, A, {**STAND, "pitch": 0.92, "yaw": -0.2, "head": 0.28, "aLx": -0.7, "aLz": 0.45, "eL": -1.4, "aRx": -0.95, "aRz": -0.05, "eR": -0.35, "lL": -0.45, "kL": 0.8, "lR": 0.1, "kR": 0.7, "s": 0.93}),
        (68 * F, A, {**STAND, "pitch": 0.06, "head": -0.1, "aLx": -0.2, "aLz": -0.2, "eL": -0.6, "aRx": -0.3, "aRz": 0.2, "eR": -0.6, "s": 1.03}),
        (84 * F, A, STAND),
    ]),
    # Look, over there!
    "point": (4 * F, 2.0, [
        (-4 * F, A, STAND),
        (4 * F, A, {**STAND, "pitch": -0.05, "yaw": 0.45, "head": 0, "aLx": -0.2, "aLz": -0.3, "eL": -0.8, "aRx": -0.7, "aRz": 0.35, "eR": -2, "lL": -0.05, "kL": 0.35, "lR": 0.05, "kR": 0.4, "s": 0.96}),
        (9 * F, A, {**STAND, "pitch": 0.2, "yaw": -0.6, "head": -0.18, "aLx": 0.35, "aLz": -0.6, "eL": -0.9, "aRx": -1.85, "aRz": 0.5, "eR": 0, "lL": 0.45, "kL": 0.25, "lR": -0.55, "kR": 0.6, "cape": 0.8, "s": 1.05}),
        (14 * F, A, {**STAND, "pitch": 0.15, "yaw": -0.52, "head": -0.15, "aLx": 0.28, "aLz": -0.58, "eL": -1.2, "aRx": -1.74, "aRz": 0.45, "eR": -0.05, "lL": 0.42, "kL": 0.2, "lR": -0.5, "kR": 0.55}),
        (24 * F, A, {**STAND, "pitch": 0.13, "yaw": -0.52, "head": -0.14, "aLx": 0.28, "aLz": -0.6, "eL": -1.25, "aRx": -1.6, "aRz": 0.45, "eR": -0.35, "lL": 0.4, "kL": 0.2, "lR": -0.46, "kR": 0.5}),
        (29 * F, A, {**STAND, "pitch": 0.2, "yaw": -0.58, "head": -0.16, "aLx": 0.3, "aLz": -0.6, "eL": -1.2, "aRx": -1.84, "aRz": 0.48, "eR": 0, "lL": 0.44, "kL": 0.22, "lR": -0.54, "kR": 0.6, "s": 1.03}),
        (43 * F, A, {**STAND, "pitch": 0.15, "yaw": -0.52, "head": -0.14, "aLx": 0.28, "aLz": -0.6, "eL": -1.25, "aRx": -1.74, "aRz": 0.45, "eR": -0.05, "lL": 0.42, "kL": 0.2, "lR": -0.5, "kR": 0.55}),
        (60 * F, A, STAND),
    ]),
    # Come on, then: twice with the hand, and the arms thrown open.
    "taunt": (4 * F, 2.3, [
        (-4 * F, A, STAND),
        (6 * F, A, {**STAND, "pitch": -0.06, "yaw": -0.5, "head": -0.14, "aLx": 0.28, "aLz": -0.6, "eL": -1.25, "aRx": -1.5, "aRz": 0.4, "eR": -0.1, "lL": 0.25, "kL": 0.25, "lR": -0.35, "kR": 0.3, "s": 1.02}),
        (12 * F, A, {**STAND, "pitch": -0.14, "yaw": -0.42, "head": -0.2, "aLx": 0.28, "aLz": -0.62, "eL": -1.3, "aRx": -1.15, "aRz": 0.35, "eR": -1.75, "lL": 0.25, "kL": 0.3, "lR": -0.35, "kR": 0.35, "s": 0.99}),
        (17 * F, A, {**STAND, "pitch": -0.06, "yaw": -0.5, "head": -0.14, "aLx": 0.28, "aLz": -0.6, "eL": -1.25, "aRx": -1.5, "aRz": 0.4, "eR": -0.15, "lL": 0.25, "kL": 0.25, "lR": -0.35, "kR": 0.3, "s": 1.02}),
        (23 * F, A, {**STAND, "pitch": -0.14, "yaw": -0.42, "head": -0.2, "aLx": 0.28, "aLz": -0.62, "eL": -1.3, "aRx": -1.15, "aRz": 0.35, "eR": -1.75, "lL": 0.25, "kL": 0.3, "lR": -0.35, "kR": 0.35, "s": 0.99}),
        (34 * F, A, {**STAND, "pitch": -0.24, "yaw": -0.1, "head": -0.3, "aLx": -0.35, "aLz": -1.35, "eL": -0.35, "aRx": -0.35, "aRz": 1.35, "eR": -0.35, "lL": 0.22, "kL": 0.12, "lR": -0.35, "kR": 0.12, "cape": 0.7, "s": 1.06}),
        (50 * F, A, {**STAND, "pitch": -0.2, "yaw": -0.1, "head": -0.27, "aLx": -0.3, "aLz": -1.25, "eL": -0.4, "aRx": -0.3, "aRz": 1.25, "eR": -0.4, "lL": 0.22, "kL": 0.14, "lR": -0.33, "kR": 0.14, "s": 1.03}),
        (69 * F, A, STAND),
    ]),
    "dance": (6 * F, None, going_round([(-6 * F, A, STAND)], [(at * BEAT, pose) for at, pose in JIG], 8 * BEAT, TURN)),
    "sit": (4 * F, None, going_round([
        (-4 * F, A, free(y=0, **STAND)),
        (5 * F, A, free(y=0, pitch=0.5, head=-0.1, aLx=0.1, aLz=-0.5, eL=-0.5, aRx=-0.5, aRz=0.4, eR=-0.6, lL=-1.5, kL=1.6, lR=-1.2, kR=1.75, cape=0.7, s=0.95)),
        (12 * F, A, free(y=0, pitch=0.05, head=0.1, aLx=0.6, aLz=-0.5, eL=-0.3, aRx=-0.7, aRz=0.4, eR=-0.4, lL=-1.75, kL=1.1, lR=-2.1, kR=1.7, cape=0.9, s=0.92)),
        (18 * F, A, SAT),
    ], [(1.6, {**SAT, "pitch": -0.22, "s": 1.012}), (3.2, {**SAT, "head": 0}), (4.8, {**SAT, "pitch": -0.225, "head": -0.12, "s": 1.014, "aRx": -0.98}), (6.4, {**SAT, "head": -0.1, "yaw": 0.08}),
        (7.2, {**SAT, "pitch": -0.21, "head": 0.02, "yaw": 0.1, "s": 1.01})], 6.4)),

    # --- Nothing to do --------------------------------------------------------------------------------------------------------------
    # A long stretch, up on the toes, and a shake of the shoulders.
    "idle-stretch": (6 * F, 2.5, [
        (-6 * F, A, standing(2)),
        (4 * F, A, standing(1, pitch=0.1, head=0.1, aLx=-1.4, aLz=0.15, eL=-1.2, aRx=-1.4, aRz=-0.1, eR=-1.2, cape=0.2, s=0.97)),
        (16 * F, A, standing(0.15, pitch=-0.2, yaw=0.05, head=-0.3, aLx=-3, aLz=0.05, eL=-0.3, aRx=-3, aRz=0, eR=-0.3, lL=0.08, kL=0.02, lR=0.16, kR=0.02, cape=0.1, s=1.09)),
        (28 * F, A, standing(0.1, pitch=-0.18, yaw=0.05, roll=0.2, head=-0.28, aLx=-3.05, aLz=0.1, eL=-0.2, aRx=-3, aRz=0.05, eR=-0.25, lL=0.08, kL=0.02, lR=0.16, kR=0.05, cape=0.1, s=1.1)),
        (38 * F, A, standing(0.2, pitch=-0.14, yaw=-0.05, roll=-0.17, head=-0.22, aLx=-2.95, aLz=0, eL=-0.3, aRx=-3, aRz=-0.05, eR=-0.25, lL=0.05, kL=0.05, lR=0.14, kR=0.02, cape=0.1, s=1.08)),
        (48 * F, A, standing(1.4, pitch=0.16, head=0.2, aLx=-0.6, aLz=-0.7, eL=-0.6, aRx=-0.6, aRz=0.7, eR=-0.6, lL=-0.15, kL=0.35, lR=0, kR=0.3, cape=0.3, s=0.94)),
        (56 * F, A, standing(2, pitch=0.02, roll=0.07, head=0.05, aLx=0.15, aLz=-0.35, eL=-0.4, aRx=0.1, aRz=0.35, eR=-0.4)),
        (62 * F, A, standing(2.1, pitch=0, roll=-0.06, head=0, aLx=0.05, aLz=-0.25, eL=-0.4, aRx=0.12, aRz=0.28, eR=-0.4)),
        (75 * F, A, standing(2.25)),
    ]),
    # Twice round the wrist, and up on the shoulder.
    "idle-saber": (6 * F, 2.5, [
        (-6 * F, A, dict(**{**STAND, "grip": 2.25})),
        (3 * F, A, {**STAND, "pitch": 0.04, "yaw": 0.12, "head": 0.1, "aRx": -1.1, "aRz": 0.45, "eR": -0.7, "lL": -0.2, "kL": 0.2, "lR": 0.15, "grip": 2.4}),
        (10 * F, A, {**STAND, "pitch": 0.02, "yaw": 0.16, "head": 0.1, "aRx": -1.2, "aRz": 0.5, "eR": -0.6, "lL": -0.2, "kL": 0.15, "lR": 0.2, "grip": 2.4 + TURN * 0.8}),
        (17 * F, A, {**STAND, "pitch": 0, "yaw": 0.18, "head": 0.05, "aRx": -1.25, "aRz": 0.5, "eR": -0.8, "aLx": -0.1, "aLz": -0.3, "eL": -0.6, "lL": -0.2, "kL": 0.12, "lR": 0.22, "grip": 2.4 + TURN * 1.75}),
        # It lands on the shoulder, and the hip goes out.
        (24 * F, A, {**STAND, "pitch": -0.06, "yaw": 0.25, "roll": -0.05, "head": -0.04, "aRx": -0.85, "aRz": 0.35, "eR": -1.85, "aLx": 0.25, "aLz": -0.6, "eL": -1.3, "lL": -0.3, "kL": 0.25, "lR": 0.15, "kR": 0.02, "grip": TURN * 2 + 0.12}),
        (50 * F, A, {**STAND, "pitch": -0.07, "yaw": 0.22, "roll": -0.06, "head": -0.06, "aRx": -0.8, "aRz": 0.38, "eR": -1.88, "aLx": 0.27, "aLz": -0.6, "eL": -1.32, "lL": -0.3, "kL": 0.28, "lR": 0.15, "kR": 0.02, "grip": TURN * 2 + 0.1}),
        (62 * F, A, {**STAND, "pitch": 0.03, "aRx": -0.5, "aRz": 0.3, "eR": -0.6, "grip": TURN * 2 + 1.7}),
        (75 * F, A, {**STAND, "grip": TURN * 2 + 2.25}),
    ]),
    # Spun overhead, brought down, and stood on its butt with a thump.
    "idle-lancer": (6 * F, 2.7, [
        (-6 * F, A, {**STAND, "grip": 0.26}),
        (6 * F, A, aimed(0.1, **{**STAND, "pitch": -0.04, "yaw": 0.1, "head": -0.1, "aRx": -2.5, "aRz": 0.2, "eR": -0.4, "lL": -0.3, "kL": 0.2, "lR": 0.25, "aLx": -0.3, "aLz": -0.5})),
        (15 * F, A, aimed(0.1 + TURN * 0.9, **{**STAND, "pitch": -0.06, "yaw": 0.14, "head": -0.2, "aRx": -2.95, "aRz": 0.1, "eR": -0.1, "lL": -0.35, "kL": 0.2, "lR": 0.3, "aLx": -0.2, "aLz": -0.8, "s": 1.04})),
        (24 * F, A, aimed(TURN * 2, **{**STAND, "pitch": -0.04, "yaw": 0.1, "head": -0.15, "aRx": -2.7, "aRz": 0.15, "eR": -0.3, "lL": -0.3, "kL": 0.2, "lR": 0.3, "aLx": -0.2, "aLz": -0.7, "s": 1.03})),
        (30 * F, A, aimed(TURN * 2 + 0.05, **{**STAND, "pitch": 0.08, "yaw": 0.05, "head": 0, "aRx": -0.75, "aRz": 0.35, "eR": -0.75, "lL": -0.25, "kL": 0.35, "lR": 0.2, "kR": 0.25, "aLx": 0, "aLz": -0.4, "s": 0.95})),
        (36 * F, A, aimed(TURN * 2, **{**STAND, "pitch": 0, "yaw": 0.16, "roll": -0.05, "head": -0.05, "aRx": -0.85, "aRz": 0.4, "eR": -0.75, "lL": -0.2, "kL": 0.15, "lR": 0.12, "aLx": 0.25, "aLz": -0.6, "eL": -1.3})),
        (62 * F, A, aimed(TURN * 2, **{**STAND, "pitch": -0.02, "yaw": 0.14, "roll": -0.06, "head": -0.08, "aRx": -0.83, "aRz": 0.4, "eR": -0.75, "lL": -0.2, "kL": 0.16, "lR": 0.12, "aLx": 0.26, "aLz": -0.6, "eL": -1.32})),
        (81 * F, A, {**STAND, "grip": 0.26 + TURN * 2}),
    ]),
    # Shield up, and two good knocks on it with the pommel hand.
    "idle-vanguard": (6 * F, 2.1, [
        (-6 * F, A, {**STAND, "grip": 2.1}),
        (6 * F, A, aimed(0.5, **{**STAND, "pitch": 0.06, "yaw": 0.2, "head": 0, "aLx": -1.1, "aLz": 0.35, "eL": -0.7, "aRx": -1, "aRz": 0.7, "eR": -0.9, "lL": -0.4, "kL": 0.35, "lR": 0.3, "kR": 0.2})),
        (10 * F, A, aimed(0.75, **{**STAND, "pitch": 0.12, "yaw": -0.05, "head": 0.05, "aLx": -1.15, "aLz": 0.45, "eL": -0.75, "aRx": -1.25, "aRz": -0.35, "eR": -0.55, "lL": -0.4, "kL": 0.42, "lR": 0.3, "kR": 0.25, "s": 0.97})),
        (16 * F, A, aimed(0.45, **{**STAND, "pitch": 0.05, "yaw": 0.22, "head": 0, "aLx": -1.1, "aLz": 0.35, "eL": -0.7, "aRx": -1, "aRz": 0.75, "eR": -0.95, "lL": -0.4, "kL": 0.35, "lR": 0.3, "kR": 0.2})),
        (20 * F, A, aimed(0.75, **{**STAND, "pitch": 0.14, "yaw": -0.08, "head": 0.05, "aLx": -1.15, "aLz": 0.45, "eL": -0.75, "aRx": -1.25, "aRz": -0.38, "eR": -0.55, "lL": -0.42, "kL": 0.45, "lR": 0.3, "kR": 0.25, "s": 0.96})),
        (28 * F, A, aimed(0.1, **{**STAND, "pitch": -0.1, "yaw": 0.12, "head": -0.12, "aLx": -0.7, "aLz": 0.1, "eL": -0.9, "aRx": -2.8, "aRz": 0.25, "eR": -0.15, "lL": -0.35, "kL": 0.2, "lR": 0.3, "kR": 0.1, "s": 1.05})),
        (42 * F, A, aimed(0.1, **{**STAND, "pitch": -0.08, "yaw": 0.12, "head": -0.1, "aLx": -0.65, "aLz": 0.1, "eL": -0.9, "aRx": -2.7, "aRz": 0.25, "eR": -0.2, "lL": -0.35, "kL": 0.2, "lR": 0.3, "kR": 0.1, "s": 1.03})),
        (63 * F, A, {**STAND, "grip": 2.1}),
    ]),
    # Picks something out a long way off, draws on it, and thinks better of it.
    "idle-archer": (8 * F, 2.7, [
        (-8 * F, A, {**READY["archer"], "yaw": 0.6, "draw": 0}),
        (4 * F, A, {**READY["archer"], "y": 0, "draw": 0.1, "lL": -0.3, "kL": 0.2, "lR": 0.3, "kR": 0.2}),
        (16 * F, A, {**DRAWN, "pitch": -0.1, "head": -0.1, "lL": -0.4, "kL": 0.2, "lR": 0.4, "kR": 0.2, "s": 1.02}),
        (44 * F, A, {**DRAWN, "pitch": -0.14, "yaw": 1.38, "head": -0.12, "lL": -0.4, "kL": 0.2, "lR": 0.4, "kR": 0.22, "s": 1.03}),
        (56 * F, A, {**READY["archer"], "y": 0, "draw": 0.1, "lL": -0.3, "kL": 0.2, "lR": 0.3, "kR": 0.2}),
        (81 * F, A, {**READY["archer"], "yaw": 0.5, "draw": 0}),
    ]),
}

MOVES = {n: (lead, poses[-1][0] if end is None else end, poses) for n, (lead, end, poses) in MOVES.items()}
baked, problems = perform({n: (lead, end, [(t, how, {k: v for k, v in p.items()}) for t, how, p in poses]) for n, (lead, end, poses) in MOVES.items()}, FPS)

# --- How high the hips are, when it isn't a foot that is on the ground ------------------------------------------------------

def lowest(row):
    """The lowest point of the body below its middle: head, back, chest, knees and feet (joints as in character.ts)."""
    v = dict(zip(names, row)); points = [(0, 0.93, 0.02), (0, 0.72, -0.2), (0, 0.72, 0.2)]
    for k in (-1, 1): points += [(k * 0.3, 0.38, -0.12), (k * 0.3, 0.38, 0.12), (k * 0.17, -0.2, -0.14), (k * 0.17, -0.1, 0.14)]
    for k, s in ((-1, "L"), (1, "R")):
        a, b = v[f"l{s}"], v[f"l{s}"] + v[f"k{s}"]
        ky, kz = -0.22 - 0.38 * math.cos(a), -0.38 * math.sin(a)
        points += [(k * 0.13, ky - 0.05, kz), (k * 0.13, ky, kz + 0.06)]
        points += [(k * 0.13, ky - 0.4 * math.cos(b) - z * math.sin(b), kz - 0.4 * math.sin(b) + z * math.cos(b)) for z in (-0.09, 0.18)]
    cr, sr, cp, sp = math.cos(v["roll"]), math.sin(v["roll"]), math.cos(v["pitch"]), math.sin(v["pitch"])
    return min((x * sr + y * cr) * v["s"] * cp - z * sp for x, y, z in points)

hips = names.index("y")
LEAPS = {"dodge-b": (1, 10, 0.75), "dodge-r": (1, 10, 0.55), "dodge-l": (1, 10, 0.55)}  # frames in the air, and how high
for name, (lead, end, poses) in MOVES.items():
    if not poses[0][2].get("free"): continue
    rows = baked[name]
    for row in rows: row[hips] = max(0, row[hips]) - lowest(row) - 1
    if name not in LEAPS: continue
    # Thrown through the air, the hips keep to one curve, whatever the arms and legs are up to.
    off, on, high = LEAPS[name]; a, b = rows[off][hips], rows[on][hips]
    for f in range(off, on):
        u = (f - off) / (on - off)
        rows[f][hips] = max(a + (b - a) * u + 4 * high * u * (1 - u), -lowest(rows[f]) - 1)

# What goes round is cut where it comes back to where it began.
for name, (start, period) in ROUND.items():
    rows, a = baked[name], round((MOVES[name][0] + start) * FPS); b = a + round(period * FPS)
    gap = max(abs(math.remainder(y - x, TURN) if c in ("yaw", "pitch", "roll") else y - x) for c, x, y in zip(names, rows[a], rows[b]))
    print(f"{name}: goes round from frame {a} to {b}, {gap:.4f} apart")
    if gap > 0.02: print("PROBLEM", name, "jumps as it goes round"); problems.append(name)
    del rows[b + 1:]

ARMED = {n for n, (_, _, poses) in MOVES.items() if any("grip" in p for _, _, p in poses)}
path = os.path.join(ROOT, "apps/client/src/render/moments.ts")
with open(path, "w", newline="\n", encoding="utf8") as f:
    f.write("// Generated by scripts/blender/moments.py. Edit the poses there.\n\n")
    f.write("export type MomentName = " + " | ".join(json.dumps(n) for n in MOVES) + ";\n")
    f.write(f"export const MOMENT_FPS = {FPS};\n")
    f.write("/**\n * What a hero does between the blows, frame by frame: laid out like CLIPS in signatures.ts. `free`: the height is that\n"
            " * of the hips themselves, not of the feet. `armed`: it says how the weapon is held. `stay`: held until something ends it.\n"
            " * `round`: the frame it goes back to from the last one, over and over.\n */\n")
    f.write("export const MOMENTS: Record<MomentName, { lead: number; blows: number[]; free?: true; armed?: true; stay?: true; round?: number; frames: number[][] }> = {\n")
    for name, rows in baked.items():
        flags = "".join(f" {k}: true," for k, on in (("free", MOVES[name][2][0][2].get("free")), ("armed", name in ARMED), ("stay", name in ("down", "kneel") or name in ROUND)) if on)
        if name in ROUND: flags += f" round: {round((MOVES[name][0] + ROUND[name][0]) * FPS)},"
        f.write(f'  "{name}": {{ lead: {round(MOVES[name][0], 4)}, blows: [],{flags} frames: [\n')
        for r in rows: f.write("    [" + ",".join(str(round(v * 1000)) for v in r) + "],\n")
        f.write("  ] },\n")
    f.write("};\n")
print("wrote", path, os.path.getsize(path) // 1024, "KB")
sys.exit(1 if problems else 0)
