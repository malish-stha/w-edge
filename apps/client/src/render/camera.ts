import type { Scene } from "@babylonjs/core/scene.js";
import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { RIM_Z, SEA_LEVEL, raycast, type World } from "@worlds-edge/shared";

/** Third-person orbit camera that keeps a stable horizon and stays out of walls. */
export class FollowCamera {
  readonly camera: TargetCamera;
  private target = new Vector3();
  private distance = 8;
  private shake = 0;
  private shakeT = 0;
  private kick = 0;
  /** Tilt after a heavy blow: a spring that rings and settles. */
  private roll = 0;
  private rollT = 0;
  /** 0–1: how far the camera has moved in on the hero for an ultimate. */
  private drama = 0;
  private dramaFor = 0;
  private fov = 1;
  /** Player settings: how strongly the camera shakes (0–1) and its resting field of view. */
  shakeScale = 1;
  baseFov = 1.0;
  /** How close the camera has been squeezed to the character. */
  get reach() { return this.distance; }

  /** Collision geometry for keeping the camera out of walls; swapped when changing rooms. */
  world: World;

  constructor(scene: Scene, world: World) {
    this.world = world;
    this.camera = new TargetCamera("cam", new Vector3(0, 10, -10), scene);
    this.camera.minZ = 0.2;
    this.camera.maxZ = 6000;
    this.camera.fov = 1.0;
  }

  /** The point the camera orbits, pushed ahead along the view by `ahead` × 100 m (to centre shadows on what's visible). */
  focusAhead(ahead: number): Vector3 {
    const fwd = this.target.subtract(this.camera.position);
    fwd.y = 0;
    const len = fwd.length();
    return len > 0.01 ? this.target.add(fwd.scale((ahead * 100) / len)) : this.target.clone();
  }

  /** Draw back to give a great power room, for `seconds` at most (0 returns to normal). */
  stepBack(amount: number, seconds = 5) { this.room = amount; this.roomFor = seconds; }
  private room = 0;
  private roomFor = 0;
  private back = 0;

  /** Shake for hits, slams and ultimates; `fov` also snaps the view in for a moment. */
  punch(amount: number, fov = 0, roll = 0) {
    if (roll) { this.roll = roll * this.shakeScale; this.rollT = 0; }
    this.shake = Math.min(0.6, Math.max(this.shake, amount));
    this.kick = Math.max(this.kick, fov);
  }

  /** Move in low and to one side while an ultimate winds up; `release` lets go. */
  closeUp(seconds: number) { this.dramaFor = seconds; }
  release() { this.dramaFor = 0; }

  /** Metres to look lower than usual, for as long as this is set: at someone sitting, or showing off, with nothing to aim at. */
  lower = 0;
  private low = 0;

  update(px: number, py: number, pz: number, yaw: number, pitch: number, zoom: number, speed: number, dt: number) {
    // Follow a point cleanly above the head & feather crest so the center crosshair doesn't occlude them.
    const k = 1 - Math.exp(-18 * dt);
    this.dramaFor = Math.max(0, this.dramaFor - dt);
    const close = this.dramaFor > 0;
    this.drama += ((close ? 1 : 0) - this.drama) * (1 - Math.exp(-(close ? 7 : 9) * dt));
    const drama = this.drama * this.shakeScale;
    yaw += drama * 0.6;
    pitch = pitch + (0.16 - pitch) * drama * 0.75;
    this.roomFor -= dt;
    const wanted = this.roomFor > 0 ? this.room : 0;
    this.back += (wanted - this.back) * (1 - Math.exp(-(wanted > this.back ? 3.2 : 2.2) * dt));
    this.low += (this.lower - this.low) * (1 - Math.exp(-3.5 * dt));
    const ty = py + 2.35 - this.low - drama * 0.55 + this.back * 1.1;
    this.target.x += (px - this.target.x) * k;
    this.target.y += (ty - this.target.y) * k;
    this.target.z += (pz - this.target.z) * k;
    if (Vector3.DistanceSquared(this.target, new Vector3(px, ty, pz)) > 400) this.target.set(px, ty, pz);

    // Pull back a little and widen FOV slightly at flight/dive speeds for velocity feel.
    const desired = (zoom + Math.min(6, speed * 0.08)) * (1 - 0.45 * drama) * (1 + 0.5 * this.back);
    const targetFov = this.baseFov + Math.min(0.22, Math.max(0, speed - 12) * 0.0058);
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-5 * dt));
    this.kick *= Math.exp(-13 * dt);
    this.camera.fov = this.fov - this.kick * this.shakeScale;
    const cp = Math.cos(pitch);
    const dir = { x: -Math.sin(yaw) * cp, y: -Math.sin(pitch), z: -Math.cos(yaw) * cp };
    const origin = { x: this.target.x, y: this.target.y, z: this.target.z };
    const hit = raycast(this.world, origin, dir, desired);
    const allowed = Math.max(0.8, hit - 0.3);
    // Snap in when blocked, ease back out when clear.
    this.distance = allowed < this.distance && hit < desired ? allowed : allowed < this.distance ? this.distance + (allowed - this.distance) * (1 - Math.exp(-12 * dt)) : this.distance + (allowed - this.distance) * (1 - Math.exp(-4 * dt));

    this.shakeT += dt * 42;
    this.shake *= Math.exp(-8 * dt);
    // Two uneven sines per axis: rough, but never a visible loop. A steady tremble sets in at diving speed.
    const amp = (this.shake + Math.max(0, speed - 32) * 0.0011) * this.shakeScale, t = this.shakeT;
    const jx = (Math.sin(t * 1.3) + Math.sin(t * 2.17 + 1)) * 0.55 * amp;
    const sy = (Math.cos(t * 1.9) + Math.sin(t * 2.63 + 2)) * 0.5 * amp;
    const sx = jx * Math.cos(yaw), sz = -jx * Math.sin(yaw);

    const pos = this.camera.position;
    pos.set(origin.x + dir.x * this.distance + sx, origin.y + dir.y * this.distance + sy, origin.z + dir.z * this.distance + sz);
    if (pos.z > RIM_Z && pos.y < SEA_LEVEL + 0.5) pos.y = SEA_LEVEL + 0.5;
    this.camera.setTarget(this.target);
    this.rollT += dt;
    this.camera.rotation.z = this.roll * Math.exp(-7 * this.rollT) * Math.cos(this.rollT * 26);
  }
}
