/**
 * Player movement: walking, jumping, take-off, flight, hover, climb, descend,
 * boost, dive, dodge, landing, sea skimming and safe-spot recovery.
 *
 * This is the ONE implementation of movement. The server runs it to decide what
 * really happened; the client runs it to predict its own player instantly and to
 * replay unacknowledged inputs after a correction. Keep it deterministic: no
 * Date/Math.random, no reading anything that isn't in `state`, `input` or the world.
 */
import * as C from "./constants.ts";
import { raycast, type Box, type World } from "./world.ts";

export const Mode = { Ground: 0, Air: 1, Flight: 2, Dive: 3 } as const;
export type Mode = (typeof Mode)[keyof typeof Mode];

export const Buttons = {
  JumpHeld: 1,
  JumpPressed: 2,
  Descend: 4,
  Boost: 8,
  DodgePressed: 16,
  AttackPressed: 32,
  Ability1Pressed: 64,
  InteractPressed: 128,
  /** E held down (reviving a teammate). */
  InteractHeld: 256,
  /** Right mouse button tapped/pressed (class signature mechanic / guard stance). */
  SecondaryPressed: 512,
  /** Right mouse button held (Vanguard guard stance / Breakwater). */
  SecondaryHeld: 1024,
  /** Key 2: second mantle skill. */
  Ability2Pressed: 2048,
  /** Key 3: mantle exploration ability. */
  Ability3Pressed: 4096,
  /** Key 4: mantle ultimate (requires 100% ultimate charge). */
  Ability4Pressed: 8192,
  /** Double-tap Shift: instant directional blink teleport. */
  TeleportPressed: 16384,
  /** Key F or 5: third mantle combat skill. */
  Ability5Pressed: 32768,
  /** Key R or 6 held down: gathering a great power, thrown when it's let go. */
  GreatHeld: 65536,
  /** Keys Z and X, or 7 and 8: the mantle's two forbidden arts. */
  Art1Pressed: 131072,
  Art2Pressed: 262144,
  /** Key B or 9: the class's own art. */
  Art3Pressed: 524288,
} as const;

/** What happened during one step that the server must resolve (hits, skills, interactions). */
export interface StepEvents {
  /** 1–3 when a basic attack started this step (position in the combo), else 0. */
  attack: number;
  ability1: boolean;
  ability2: boolean;
  ability3: boolean;
  ability4: boolean;
  ability5: boolean;
  greatHeld: boolean;
  /** Which art was called for: 1 or 2 the mantle's, 3 the class's (0: none). */
  art: number;
  interact: boolean;
  secondary: boolean;
  secondaryHeld: boolean;
  /** Speed of a dive or fast flight that slammed into the ground this step, else 0. */
  impactSpeed: number;
  /** 0 (flat) to 1 (vertical) for that impact. */
  impactSteep: number;
  /** Origin coordinates if double-Shift teleport fired this step, else null. */
  teleportedFrom: [number, number, number] | null;
}

export function createStepEvents(): StepEvents {
  return { attack: 0, ability1: false, ability2: false, ability3: false, ability4: false, ability5: false, greatHeld: false, art: 0, interact: false, secondary: false, secondaryHeld: false, impactSpeed: 0, impactSteep: 0, teleportedFrom: null };
}

function clearEvents(e: StepEvents) {
  e.attack = 0; e.ability1 = false; e.ability2 = false; e.ability3 = false; e.ability4 = false; e.ability5 = false; e.greatHeld = false; e.art = 0; e.interact = false; e.secondary = false; e.secondaryHeld = false; e.impactSpeed = 0; e.impactSteep = 0; e.teleportedFrom = null;
}

/** Shared scratch for callers that don't care about events (client prediction). */
const ignoredEvents = createStepEvents();

/** One fixed step of player input. Field names match the server's input schema. */
export interface MoveInput {
  /** Strafe, -100 (left) to 100 (right). */
  moveX: number;
  /** Forward/back, -100 (back) to 100 (forward). */
  moveZ: number;
  /** Camera yaw in radians. */
  yaw: number;
  /** Camera pitch in radians, positive looks up. */
  pitch: number;
  /** Bitmask of {@link Buttons}. */
  buttons: number;
}

/** Everything movement reads or writes. Field names match the server's player schema. */
export interface MoveState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  mode: number;
  stamina: number;
  /** 1 after stamina runs dry, until it recovers to STAMINA_RECOVER. Boost and dive are locked meanwhile. */
  exhausted: number;
  /** Body facing in radians (yaw). */
  facing: number;
  dodgeTime: number;
  dodgeCooldown: number;
  dodgeX: number;
  dodgeZ: number;
  teleportCooldown: number;
  safeX: number; safeY: number; safeZ: number;
  /** Seconds left in the current attack's active window (drives the swing animation). */
  attackTime: number;
  /** Seconds until another attack can start. */
  attackCooldown: number;
  /** Position in the 3-hit combo of the last attack (1–3). */
  attackCombo: number;
  /** Seconds left to continue the combo. */
  comboWindow: number;
  /** Seconds until a downed player recovers at their safe spot (0 = up). Set by the server. */
  downTime: number;
  /** Character level (Boost & Dive unlock at level 2). */
  level: number;
}

export function createMoveState(spawn: { x: number; y: number; z: number }): MoveState {
  return {
    x: spawn.x, y: spawn.y, z: spawn.z,
    vx: 0, vy: 0, vz: 0,
    mode: Mode.Air,
    stamina: C.STAMINA_MAX,
    exhausted: 0,
    facing: Math.PI,
    dodgeTime: 0, dodgeCooldown: 0, dodgeX: 0, dodgeZ: 0, teleportCooldown: 0,
    safeX: spawn.x, safeY: spawn.y, safeZ: spawn.z,
    attackTime: 0, attackCooldown: 0, attackCombo: 0, comboWindow: 0,
    downTime: 0,
    level: 5,
  };
}

const ATTACK_ACTIVE = 0.22;
const ATTACK_RECOVERY = [0.32, 0.32, 0.55];
const COMBO_WINDOW = 0.75;
const ATTACK_LUNGE = 5;
/** Slamming into the ground faster than this counts as an impact (the Lancer's dive strike). */
export const IMPACT_MIN_SPEED = 22;

const EPS = 1e-4;
/** Longest distance moved in one collision sub-step, so fast dives can't tunnel through thin walls. */
const MAX_SUBSTEP_DIST = 0.4;

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

/** Move a 2D vector toward a target by at most maxDelta (length), in place on the returned tuple. */
function approach2(x: number, z: number, tx: number, tz: number, maxDelta: number): [number, number] {
  const dx = tx - x;
  const dz = tz - z;
  const len = Math.hypot(dx, dz);
  if (len <= maxDelta || len < 1e-9) return [tx, tz];
  const k = maxDelta / len;
  return [x + dx * k, z + dz * k];
}

/** Camera-relative wish direction on the horizontal plane, length 0..1. */
export function wishDirection(input: MoveInput): [number, number] {
  const ix = Math.max(-100, Math.min(100, input.moveX)) / 100;
  const iz = Math.max(-100, Math.min(100, input.moveZ)) / 100;
  const s = Math.sin(input.yaw);
  const c = Math.cos(input.yaw);
  // forward = (sin yaw, cos yaw), right = (cos yaw, -sin yaw)
  let wx = s * iz + c * ix;
  let wz = c * iz - s * ix;
  const len = Math.hypot(wx, wz);
  if (len > 1) { wx /= len; wz /= len; }
  return [wx, wz];
}

function overlaps(b: Box, x: number, y: number, z: number): boolean {
  return (
    x + C.PLAYER_HALF_WIDTH > b.minX && x - C.PLAYER_HALF_WIDTH < b.maxX &&
    y + C.PLAYER_HEIGHT > b.minY && y < b.maxY &&
    z + C.PLAYER_HALF_WIDTH > b.minZ && z - C.PLAYER_HALF_WIDTH < b.maxZ
  );
}

function blockedAt(boxes: Box[], x: number, y: number, z: number): boolean {
  for (const b of boxes) if (overlaps(b, x, y, z)) return true;
  return false;
}

interface Hits { ground: boolean; ceiling: boolean; wall: boolean }

/**
 * Sweep the player's box through the world one axis at a time (x, z, then y),
 * stopping at solid boxes. Walking players step up low ledges automatically.
 */
function moveAndCollide(s: MoveState, dx: number, dy: number, dz: number, world: World, canStep: boolean): Hits {
  const hits: Hits = { ground: false, ceiling: false, wall: false };

  // Broad phase: only boxes near the swept volume.
  const hw = C.PLAYER_HALF_WIDTH + 1;
  const loX = Math.min(s.x, s.x + dx) - hw, hiX = Math.max(s.x, s.x + dx) + hw;
  const loY = Math.min(s.y, s.y + dy) - 1, hiY = Math.max(s.y, s.y + dy) + C.PLAYER_HEIGHT + C.STEP_HEIGHT + 1;
  const loZ = Math.min(s.z, s.z + dz) - hw, hiZ = Math.max(s.z, s.z + dz) + hw;
  const near: Box[] = [];
  for (const b of world.boxes) {
    if (b.maxX < loX || b.minX > hiX || b.maxY < loY || b.minY > hiY || b.maxZ < loZ || b.minZ > hiZ) continue;
    near.push(b);
  }

  const dist = Math.hypot(dx, dy, dz);
  const steps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP_DIST));
  const sx = dx / steps, sy = dy / steps, sz = dz / steps;

  for (let i = 0; i < steps; i++) {
    // Horizontal axes.
    for (const axis of ["x", "z"] as const) {
      const d = axis === "x" ? sx : sz;
      if (d === 0) continue;
      const before = s[axis];
      s[axis] = before + d;
      for (const b of near) {
        if (!overlaps(b, s.x, s.y, s.z)) continue;
        const rise = b.maxY - s.y;
        if (canStep && rise > 0 && rise <= C.STEP_HEIGHT && !blockedAt(near, s.x, b.maxY + EPS, s.z)) {
          s.y = b.maxY + EPS;
          continue;
        }
        hits.wall = true;
        if (d > 0) s[axis] = (axis === "x" ? b.minX : b.minZ) - C.PLAYER_HALF_WIDTH - EPS;
        else s[axis] = (axis === "x" ? b.maxX : b.maxZ) + C.PLAYER_HALF_WIDTH + EPS;
        if (axis === "x") s.vx = 0; else s.vz = 0;
      }
    }
    // Vertical axis.
    if (sy !== 0) {
      s.y += sy;
      for (const b of near) {
        if (!overlaps(b, s.x, s.y, s.z)) continue;
        if (sy < 0) { s.y = b.maxY + EPS; hits.ground = true; }
        else { s.y = b.minY - C.PLAYER_HEIGHT - EPS; hits.ceiling = true; }
        s.vy = 0;
      }
    }
  }
  return hits;
}

function respawn(s: MoveState) {
  s.x = s.safeX; s.y = s.safeY + 0.5; s.z = s.safeZ;
  s.vx = 0; s.vy = 0; s.vz = 0;
  s.mode = Mode.Air;
  s.dodgeTime = 0;
}

/**
 * Advance one player by one fixed step. Mutates `s`. Things the server has to
 * resolve (attacks, skills, impacts) are reported in `events`.
 */
export function stepMovement(s: MoveState, input: MoveInput, dt: number, world: World, events: StepEvents = ignoredEvents): void {
  clearEvents(events);

  // Downed: no control; fall, then recover at the safe spot.
  if (s.downTime > 0) {
    s.downTime = Math.max(0, s.downTime - dt);
    if (s.downTime === 0) { respawn(s); return; }
    input = { moveX: 0, moveZ: 0, yaw: input.yaw, pitch: 0, buttons: 0 };
    if (s.mode === Mode.Flight || s.mode === Mode.Dive) s.mode = Mode.Air;
  }

  const b = input.buttons;
  const jumpHeld = (b & Buttons.JumpHeld) !== 0;
  const jumpPressed = (b & Buttons.JumpPressed) !== 0;
  const descend = (b & Buttons.Descend) !== 0;
  const boostHeld = (b & Buttons.Boost) !== 0;
  const dodgePressed = (b & Buttons.DodgePressed) !== 0;
  const teleportPressed = (b & Buttons.TeleportPressed) !== 0;
  const [wx, wz] = wishDirection(input);
  const hasWish = wx !== 0 || wz !== 0;
  let drain = 0;

  s.dodgeCooldown = Math.max(0, s.dodgeCooldown - dt);
  s.teleportCooldown = Math.max(0, s.teleportCooldown - dt);

  // Double-Shift Teleportation: instant wall-safe blink along camera aim (or flat ahead when grounded).
  if (teleportPressed && s.teleportCooldown <= 0 && s.exhausted === 0 && s.stamina >= C.TELEPORT_COST) {
    const pitch = s.mode === Mode.Ground && input.pitch < 0 && input.pitch > -0.45 ? 0 : input.pitch;
    const cp = Math.cos(pitch);
    const dirX = Math.sin(input.yaw) * cp;
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(input.yaw) * cp;
    const hit = raycast(world, { x: s.x, y: s.y + 1.0, z: s.z }, { x: dirX, y: dirY, z: dirZ }, C.TELEPORT_DISTANCE + 0.8);
    const travel = Math.max(0, hit - 0.85);
    if (travel > 1.0) {
      events.teleportedFrom = [s.x, s.y, s.z];
      const beforeY = s.y;
      const th = moveAndCollide(s, dirX * travel, dirY * travel, dirZ * travel, world, true);
      if (dirY > 0.05 && !th.ground && s.mode === Mode.Ground) s.mode = Mode.Air;
      else if (s.y > beforeY + 0.6 && s.mode === Mode.Ground) s.mode = Mode.Air;
      s.facing = input.yaw;
      s.stamina -= C.TELEPORT_COST;
      s.teleportCooldown = C.TELEPORT_COOLDOWN;
    }
  }

  // Dodge: a short burst in the movement direction (or facing), costing stamina.
  if (dodgePressed && s.dodgeCooldown <= 0 && s.stamina >= C.DODGE_COST) {
    let dx = wx, dz = wz;
    if (!hasWish) { dx = Math.sin(s.facing); dz = Math.cos(s.facing); }
    const len = Math.hypot(dx, dz) || 1;
    s.dodgeX = dx / len; s.dodgeZ = dz / len;
    s.dodgeTime = C.DODGE_TIME;
    s.dodgeCooldown = C.DODGE_COOLDOWN;
    s.stamina -= C.DODGE_COST;
  }

  // Basic attack: a three-hit combo with a small lunge toward where the camera looks.
  s.attackTime = Math.max(0, s.attackTime - dt);
  s.attackCooldown = Math.max(0, s.attackCooldown - dt);
  s.comboWindow = Math.max(0, s.comboWindow - dt);
  if ((b & Buttons.AttackPressed) !== 0 && s.attackCooldown <= 0) {
    s.attackCombo = s.comboWindow > 0 ? (s.attackCombo % 3) + 1 : 1;
    s.attackTime = ATTACK_ACTIVE;
    s.attackCooldown = ATTACK_RECOVERY[s.attackCombo - 1];
    s.comboWindow = s.attackCooldown + COMBO_WINDOW;
    s.facing = input.yaw;
    if (s.mode !== Mode.Dive) {
      s.vx += Math.sin(input.yaw) * ATTACK_LUNGE;
      s.vz += Math.cos(input.yaw) * ATTACK_LUNGE;
    }
    events.attack = s.attackCombo;
  }
  if ((b & Buttons.Ability1Pressed) !== 0) events.ability1 = true;
  if ((b & Buttons.Ability2Pressed) !== 0) events.ability2 = true;
  if ((b & Buttons.Ability3Pressed) !== 0) events.ability3 = true;
  if ((b & Buttons.Ability4Pressed) !== 0) events.ability4 = true;
  if ((b & Buttons.Ability5Pressed) !== 0) events.ability5 = true;
  if ((b & Buttons.GreatHeld) !== 0) events.greatHeld = true;
  if ((b & Buttons.Art1Pressed) !== 0) events.art = 1;
  else if ((b & Buttons.Art2Pressed) !== 0) events.art = 2;
  else if ((b & Buttons.Art3Pressed) !== 0) events.art = 3;
  if ((b & Buttons.InteractPressed) !== 0) events.interact = true;
  if ((b & Buttons.SecondaryPressed) !== 0) events.secondary = true;
  if ((b & Buttons.SecondaryHeld) !== 0) events.secondaryHeld = true;

  const canBoost = s.level >= 2 && boostHeld && s.exhausted === 0 && s.stamina > 0;

  switch (s.mode) {
    case Mode.Ground: {
      const speed = boostHeld ? C.RUN_SPEED : C.WALK_SPEED;
      [s.vx, s.vz] = approach2(s.vx, s.vz, wx * speed, wz * speed, C.GROUND_ACCEL * dt);
      s.vy -= C.GRAVITY * dt;
      if (jumpPressed) { s.vy = C.JUMP_VELOCITY; s.mode = Mode.Air; }
      break;
    }
    case Mode.Air: {
      if (hasWish) {
        [s.vx, s.vz] = approach2(s.vx, s.vz, wx * C.WALK_SPEED, wz * C.WALK_SPEED, C.AIR_ACCEL * dt);
      }
      s.vy = Math.max(s.vy - C.GRAVITY * dt, -C.MAX_FALL_SPEED);
      // Space again in midair takes off.
      if (jumpPressed) { s.mode = Mode.Flight; s.vy = Math.max(s.vy, 2); }
      break;
    }
    case Mode.Flight:
    case Mode.Dive: {
      if (canBoost && input.pitch < C.DIVE_PITCH) s.mode = Mode.Dive;
      else if (s.mode === Mode.Dive) s.mode = Mode.Flight; // keeps its momentum, which decays below

      if (s.mode === Mode.Dive) {
        const cp = Math.cos(input.pitch);
        const dirX = Math.sin(input.yaw) * cp;
        const dirY = Math.sin(input.pitch);
        const dirZ = Math.cos(input.yaw) * cp;
        const current = Math.hypot(s.vx, s.vy, s.vz);
        const speed = Math.min(C.DIVE_MAX_SPEED, current + (C.DIVE_ACCEL + C.GRAVITY * -dirY) * dt);
        // Steering eases the direction toward the camera; speed is applied in full.
        const steer = Math.min(1, 8 * dt);
        let hx = dirX, hy = dirY, hz = dirZ;
        if (current > 1e-6) {
          hx = s.vx / current + (dirX - s.vx / current) * steer;
          hy = s.vy / current + (dirY - s.vy / current) * steer;
          hz = s.vz / current + (dirZ - s.vz / current) * steer;
          const hl = Math.hypot(hx, hy, hz) || 1;
          hx /= hl; hy /= hl; hz /= hl;
        }
        s.vx = hx * speed; s.vy = hy * speed; s.vz = hz * speed;
        drain += C.DIVE_DRAIN;
      } else {
        const target = canBoost && hasWish ? C.BOOST_SPEED : C.FLIGHT_SPEED;
        const targetVy = jumpHeld ? C.CLIMB_SPEED : descend ? -C.DESCEND_SPEED : 0;
        const accel = hasWish || jumpHeld || descend ? C.FLIGHT_ACCEL : C.HOVER_DRAG * C.FLIGHT_SPEED;
        [s.vx, s.vz] = approach2(s.vx, s.vz, wx * target, wz * target, accel * dt);
        s.vy = approach(s.vy, targetVy, accel * dt);
        if (canBoost && hasWish) drain += C.BOOST_DRAIN;
      }
      break;
    }
  }

  // Stamina: drains while boosting or diving, recovers otherwise.
  if (drain > 0) s.stamina = Math.max(0, s.stamina - drain * dt);
  else s.stamina = Math.min(C.STAMINA_MAX, s.stamina + C.STAMINA_REGEN * dt);
  if (s.stamina <= 0) s.exhausted = 1;
  else if (s.exhausted === 1 && s.stamina >= C.STAMINA_RECOVER) s.exhausted = 0;

  // Dodge burst overrides horizontal velocity while active.
  let mvx = s.vx, mvz = s.vz;
  if (s.dodgeTime > 0) {
    mvx = s.dodgeX * C.DODGE_SPEED;
    mvz = s.dodgeZ * C.DODGE_SPEED;
    s.dodgeTime = Math.max(0, s.dodgeTime - dt);
  }

  const speedBefore = Math.hypot(s.vx, s.vy, s.vz);
  const vyBefore = s.vy;
  const hits = moveAndCollide(s, mvx * dt, s.vy * dt, mvz * dt, world, s.mode === Mode.Ground);

  if (hits.ground) {
    if (s.mode === Mode.Air) s.mode = Mode.Ground;
    else if (s.mode === Mode.Flight || s.mode === Mode.Dive) {
      if (speedBefore >= IMPACT_MIN_SPEED && vyBefore < 0) {
        events.impactSpeed = speedBefore;
        events.impactSteep = Math.min(1, -vyBefore / speedBefore);
      }
      // A slow or deliberate (descend held) approach lands; a fast one skims the surface.
      if (descend || speedBefore < C.LAND_SPEED) s.mode = Mode.Ground;
      else s.mode = Mode.Flight;
    }
  } else if (s.mode === Mode.Ground) {
    s.mode = Mode.Air; // walked off a ledge
  }

  // The sea: fliers skim it, anyone else who falls in goes back to safety.
  if (s.z > C.RIM_Z && s.y < C.SEA_LEVEL + C.SKIM_HEIGHT) {
    if (s.mode === Mode.Flight || s.mode === Mode.Dive) {
      s.y = C.SEA_LEVEL + C.SKIM_HEIGHT;
      if (s.vy < 0) s.vy = 0;
      if (s.mode === Mode.Dive) s.mode = Mode.Flight;
    } else if (s.y < C.SEA_LEVEL - 0.5) {
      respawn(s);
      return;
    }
  }
  if (s.y < C.KILL_Y) { respawn(s); return; }

  // Facing follows horizontal motion; in a dive it follows the camera.
  // Powers go where you look, so the body turns to throw them.
  const casting = (b & (Buttons.Ability1Pressed | Buttons.Ability2Pressed | Buttons.Ability4Pressed | Buttons.Ability5Pressed | Buttons.GreatHeld)) !== 0;
  if (s.mode === Mode.Dive || s.attackTime > 0 || casting) s.facing = input.yaw;
  else if (Math.hypot(mvx, mvz) > 0.5) s.facing = Math.atan2(mvx, mvz);

  // Remember a safe spot to return to (only when it moved meaningfully, to save bandwidth).
  if (s.mode === Mode.Ground && Math.hypot(s.x - s.safeX, s.y - s.safeY, s.z - s.safeZ) > 3) {
    s.safeX = s.x; s.safeY = s.y; s.safeZ = s.z;
  }
}
