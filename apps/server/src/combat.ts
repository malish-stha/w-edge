/**
 * Resolving what players do to enemies: basic attacks, class signature
 * mechanics (Return Stroke, Crossfire, Breakwater, Horizon Break), signature
 * techniques, and mantle skills.
 */
import {
  ART, ATTACKS, CLASS_ARTS, CUTTER, CYCLONE, ECHOES, GATES, LEVIATHAN, VOLLEY, ENEMY_SIZE, FINISHER_WINDUP, GRASP, GREAT, GREAT_FLIGHT, GREAT_LINGER, HORIZON_BREAK, KING, MANTLE_ARTS, MANTLE_EXPLORE, MANTLE_GREATS, MANTLE_SKILLS,
  MANTLE_SKILLS_2, MANTLE_SKILLS_3, Mode, SEA_LEVEL, SEVER, SUNFALL, TWIN, UNLOCK_LEVELS, WINDUP, boulderFlight, greatPower, greatRadius, groundHeightAt, raycast, type ArtKind, type SkillFxKind, type StepEvents,
} from "@worlds-edge/shared";

const activeTech = (p: Player) => (p.level >= UNLOCK_LEVELS.technique ? p.technique : "");
const activePath = (p: Player) => (p.level >= UNLOCK_LEVELS.upgradePath ? p.mantlePath : "");
import type { Enemies, HitOptions } from "./enemies.ts";
import type { Host } from "./enemies.ts";
import type { Player } from "./schema.ts";

const r1 = (n: number) => Math.round(n * 10) / 10;

interface PlantedArrow { x: number; y: number; z: number; at: number; /** Already used once (Lodestar Fletching). */ spent?: boolean }

interface SaberState { parryUntil: number }

interface VanguardState { wasHeld: boolean; plantedUntil: number }

/** A power move on its way down. `lost` runs instead of `land` if its owner falls first. */
interface Blow { sid: string; p: Player; at: number; land: (yaw: number, pitch: number) => void; lost?: () => void }

/** A power that stays in the world for a while: it acts every `every` seconds, then ends. */
interface Zone { sid: string; next: number; every: number; until: number; tick: (now: number) => void; end?: () => void }

export class Combat {
  /** Per player, per enemy: when they may be pierced again. */
  private pierceReady = new Map<string, Map<string, number>>();
  private saber = new Map<string, SaberState>();
  private arrows = new Map<string, PlantedArrow[]>();
  private vanguard = new Map<string, VanguardState>();
  private staticMarks = new Map<string, number>();
  private tempestUntil = new Map<string, number>();
  private giantUntil = new Map<string, number>();

  constructor(private host: Host, private enemies: Enemies) { }

  forget(sid: string) {
    this.pierceReady.delete(sid);
    this.saber.delete(sid);
    this.arrows.delete(sid);
    this.vanguard.delete(sid);
    this.tempestUntil.delete(sid);
    this.giantUntil.delete(sid);
    this.charmReady.delete(sid);
    this.stored.delete(sid);
    this.lingerUntil.delete(sid);
    this.aim.delete(sid);
    this.blows = this.blows.filter((b) => b.sid !== sid);
    this.zones = this.zones.filter((z) => z.sid !== sid);
    this.gathering.delete(sid);
    this.arts.delete(sid);
  }

  // --- Power moves land when their swing does ---------------------------------------

  private blows: Blow[] = [];
  /** Where each player was last looking, for blows that land between inputs. */
  private aim = new Map<string, { yaw: number; pitch: number }>();

  /** Tell everyone the move has begun, and land it after its wind-up. */
  private windUp(sid: string, p: Player, skill: SkillFxKind, land: Blow["land"], lost?: Blow["lost"]) {
    const s = WINDUP[skill] ?? 0;
    this.host.fx({ t: "windup", id: sid, skill, s });
    this.blows.push({ sid, p, at: this.host.now() + s, land, lost });
  }

  private landBlows() {
    const now = this.host.now();
    if (!this.blows.length) return;
    const due = this.blows.filter((b) => b.p.downTime > 0 || b.at <= now + 1e-6);
    this.blows = this.blows.filter((b) => !due.includes(b));
    for (const b of due) {
      if (b.p.downTime > 0) { b.lost?.(); continue; }
      const aim = this.aim.get(b.sid) ?? { yaw: b.p.facing, pitch: 0 };
      b.land(aim.yaw, aim.pitch);
    }
  }

  // --- Charms: gear that changes what a move does ----------------------------------

  /** When each once-in-a-while charm is ready again, by player. */
  private charmReady = new Map<string, number>();
  /** Force held in a Tidebound Shell. */
  private stored = new Map<string, number>();
  /** How long a Vanguard's barrier outlasts the hold (Lingering Crest). */
  private lingerUntil = new Map<string, number>();

  private wears(sid: string, charm: string) { return this.host.gear(sid).charm === charm; }

  /** Before a blow lands: a Tidebound Shell soaks up half of one. */
  soften(sid: string, p: Player, amount: number): number {
    const now = this.host.now();
    if (!this.wears(sid, "tidebound-shell") || (this.charmReady.get(sid) ?? 0) > now) return amount;
    this.charmReady.set(sid, now + 10);
    this.stored.set(sid, Math.min(60, amount));
    this.host.fx({ t: "charm", id: sid, charm: "tidebound-shell", x: r1(p.x), y: r1(p.y + 1.2), z: r1(p.z) });
    return amount / 2;
  }

  /** A finishing strike or a dive lets the stored blow out. */
  private releaseShell(sid: string, p: Player) {
    const force = this.stored.get(sid);
    if (!force || !this.wears(sid, "tidebound-shell")) return;
    this.stored.delete(sid);
    this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y + 0.3), z: r1(p.z), r: 6, kind: "tide" });
    for (const [id] of this.enemies.near(p.x, p.y + 0.8, p.z, 6)) this.enemies.hit(id, sid, p.x, p.z, 10 + force, 15 + force, { heavy: true });
  }

  /** The Heart of the Colossus refuses to let its bearer fall. Returns true if it caught them. */
  standFast(sid: string, p: Player): boolean {
    const now = this.host.now();
    if (!this.wears(sid, "drowned-heart") || (this.charmReady.get(sid) ?? 0) > now) return false;
    this.charmReady.set(sid, now + 90);
    p.hp = 1;
    this.host.fx({ t: "charm", id: sid, charm: "drowned-heart", x: r1(p.x), y: r1(p.y + 1.2), z: r1(p.z) });
    this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y + 0.3), z: r1(p.z), r: 8, kind: "titan" });
    this.after.push(() => {
      for (const [id] of this.enemies.near(p.x, p.y + 0.8, p.z, 8)) this.enemies.hit(id, sid, p.x, p.z, 10, 80, { heavy: true });
    });
    return true;
  }

  /** Blows that answer an enemy's attack wait until every enemy has finished its turn. */
  private after: Array<() => void> = [];
  settle() {
    this.landBlows();
    this.runZones();
    for (const [sid, g] of this.gathering) {
      if (g.p.downTime > 0 || this.host.now() - g.at > GREAT.hold + 1) this.lose(sid);
    }
    for (const strike of this.after.splice(0)) strike();
  }

  onSlain(sid: string, p: Player) {
    if (p.downTime > 0) return;
    if (this.wears(sid, "gull-feather")) p.stamina = Math.min(100, p.stamina + 30);
    if (this.wears(sid, "ember-heart")) p.hp = Math.min(p.maxHp, p.hp + 12);
  }

  onGuardBroken(sid: string, p: Player) {
    if (this.wears(sid, "breakers-bell")) p.ultCharge = Math.min(100, p.ultCharge + 20);
  }

  /** Advance per-step class timers. The mantle's cooldowns are counted down by the room, once per tick. */
  step(sid: string, p: Player, dt: number) {
    p.classCooldown = Math.max(0, p.classCooldown - dt);
    const now = this.host.now();
    p.giant = (this.giantUntil.get(sid) ?? 0) > now ? 1 : 0;
    if (p.classId === "saber") {
      const s = this.saber.get(sid);
      p.guarding = s && s.parryUntil > now ? 1 : 0;
    }
    const list = this.arrows.get(sid);
    if (list?.length) {
      const life = this.wears(sid, "lodestar-fletching") ? 36 : 18;
      const fresh = list.filter((a) => now - a.at < life);
      if (fresh.length !== list.length) {
        this.arrows.set(sid, fresh);
        p.classCharge = fresh.length;
      }
    }
  }

  /** Resolve everything one step of input produced for one player. */
  resolve(sid: string, p: Player, ev: StepEvents, yaw: number, pitch: number) {
    this.aim.set(sid, { yaw, pitch });
    if (p.downTime > 0) {
      p.guarding = 0;
      return;
    }
    if (ev.attack === 3) this.blows.push({ sid, p, at: this.host.now() + (FINISHER_WINDUP[p.classId] ?? 0), land: (y, t) => this.attack(sid, p, 3, y, t) });
    else if (ev.attack) this.attack(sid, p, ev.attack, yaw, pitch);
    this.resolveSecondary(sid, p, ev, yaw, pitch);
    if (p.classId === "lancer") {
      if (ev.impactSpeed) this.impact(sid, p, ev.impactSpeed, ev.impactSteep);
      this.pierce(sid, p);
    }
  }

  /**
   * Called before a player takes damage. Returns true if a Saber parry or
   * Vanguard Breakwater absorbed the hit.
   */
  interceptDamage(sid: string, p: Player): boolean {
    const now = this.host.now();

    // 1. Saber Return Stroke parry (self, or nearby Saber with Cover Parry).
    let parrier: { sid: string; p: Player } | null = null;
    if (p.classId === "saber" && (this.saber.get(sid)?.parryUntil ?? 0) > now) {
      parrier = { sid, p };
    } else {
      this.host.state.players.forEach((other, osid) => {
        if (parrier || other.classId !== "saber" || activeTech(other) !== "cover-parry" || other.downTime > 0) return;
        if ((this.saber.get(osid)?.parryUntil ?? 0) <= now) return;
        if (Math.hypot(other.x - p.x, other.y - p.y, other.z - p.z) <= 8) parrier = { sid: osid, p: other };
      });
    }
    if (parrier) {
      const cap = activeTech(parrier.p) === "held-edge" ? 2 : 1;
      parrier.p.classCharge = Math.min(cap, parrier.p.classCharge + 1);
      parrier.p.classCooldown = 0;
      const st = this.saber.get(parrier.sid);
      if (st) st.parryUntil = 0;
      parrier.p.guarding = 0;
      parrier.p.ultCharge = Math.min(100, parrier.p.ultCharge + 14);
      this.host.fx({ t: "parry", id: parrier.sid, stored: parrier.p.classCharge });
      return true;
    }

    // 2. Vanguard Breakwater guard stance (self, or nearby ally behind Bulwark).
    let guardian: { sid: string; p: Player } | null = null;
    if (p.classId === "vanguard" && this.guards(sid, p)) {
      guardian = { sid, p };
    } else {
      this.host.state.players.forEach((other, osid) => {
        if (guardian || other.classId !== "vanguard" || !this.guards(osid, other) || other.downTime > 0) return;
        const cover = activeTech(other) === "bulwark" ? 7.5 : 4.5;
        if (Math.hypot(other.x - p.x, other.y - p.y, other.z - p.z) <= cover) guardian = { sid: osid, p: other };
      });
    }
    if (guardian) {
      const cap = activeTech(guardian.p) === "bulwark" ? 2 : 1;
      guardian.p.classCharge = Math.min(cap, guardian.p.classCharge + 1);
      guardian.p.ultCharge = Math.min(100, guardian.p.ultCharge + 14);
      this.host.fx({ t: "parry", id: guardian.sid, stored: guardian.p.classCharge });
      return true;
    }

    return false;
  }

  /** A Vanguard's barrier is up while held, and a moment longer with a Lingering Crest. */
  private guards(sid: string, p: Player) {
    return p.guarding === 1 || (this.lingerUntil.get(sid) ?? 0) > this.host.now();
  }

  private resolveSecondary(sid: string, p: Player, ev: StepEvents, yaw: number, pitch: number) {
    const now = this.host.now();
    switch (p.classId) {
      case "saber": {
        if (!ev.secondary) return;
        if (p.classCharge > 0) {
          this.releaseReturnStroke(sid, p, yaw, pitch);
          return;
        }
        if (p.classCooldown > 0) return;
        this.saber.set(sid, { parryUntil: now + (this.wears(sid, "echo-hilt") ? 1 : 0.65) });
        p.guarding = 1;
        p.classCooldown = 1.2;
        this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y + 0.8), z: r1(p.z), r: 1.8, kind: "shrine" });
        break;
      }
      case "archer": {
        if (!ev.secondary || p.classCooldown > 0) return;
        const cp = Math.cos(pitch);
        const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
        const origin = { x: p.x, y: p.y + 1.2, z: p.z };
        const wall = raycast(this.host.world, origin, dir, 40);
        const dist = Math.min(wall, 32);
        const ax = origin.x + dir.x * dist;
        const ay = origin.y + dir.y * dist;
        const az = origin.z + dir.z * dist;
        const list = this.arrows.get(sid) ?? [];
        const tech = activeTech(p);
        const max = tech === "net" ? 3 : tech === "twin-line" ? 2 : 1;
        while (list.length >= max) list.shift();
        list.push({ x: ax, y: ay, z: az, at: now });
        this.arrows.set(sid, list);
        p.classCharge = list.length;
        p.classCooldown = 0.45;
        this.host.fx({ t: "shot", from: [r1(origin.x), r1(origin.y), r1(origin.z)], to: [r1(ax), r1(ay), r1(az)] });
        this.host.fx({ t: "pin", x: r1(ax), y: r1(ay), z: r1(az), kind: "arrow" });
        break;
      }
      case "vanguard": {
        let st = this.vanguard.get(sid);
        if (!st) { st = { wasHeld: false, plantedUntil: 0 }; this.vanguard.set(sid, st); }
        if (ev.secondaryHeld || ev.secondary) {
          p.guarding = 1;
          if (!st.wasHeld) {
            st.plantedUntil = now + (activeTech(p) === "bulwark" ? 4.5 : 2.5);
            this.host.fx({ t: "pin", x: r1(p.x + Math.sin(p.facing) * 1.4), y: r1(p.y + 0.9), z: r1(p.z + Math.cos(p.facing) * 1.4), kind: "shield" });
          }
          st.wasHeld = true;
        } else if (st.wasHeld) {
          st.wasHeld = false;
          p.guarding = 0;
          if (this.wears(sid, "lingering-crest")) this.lingerUntil.set(sid, now + 1.2);
          const tech = activeTech(p);
          if (p.classCharge > 0 || tech === "recoil" || tech === "launch-pad") {
            this.releaseBreakwater(sid, p);
          }
        }
        break;
      }
      case "lancer": {
        if (!ev.secondary || p.classCooldown > 0) return;
        const nearEnemy = this.enemies.near(p.x, p.y + 0.8, p.z, 4.5)[0];
        let allyShield = false;
        this.host.state.players.forEach((other, osid) => {
          if (osid !== sid && other.classId === "vanguard" && other.guarding === 1 && Math.hypot(other.x - p.x, other.y - p.y, other.z - p.z) <= 5) {
            allyShield = true;
          }
        });
        const isVault = activeTech(p) === "vault";
        if (!nearEnemy && !allyShield && !isVault) return;
        p.classCooldown = 2.0;
        p.mode = Mode.Flight;
        p.vy = Math.max(p.vy, 14) + (isVault ? 4 : 0);
        p.vx += Math.sin(yaw) * 6;
        p.vz += Math.cos(yaw) * 6;
        p.stamina = Math.min(100, p.stamina + 25);
        this.host.fx({ t: "vault", id: sid });
        if (nearEnemy) {
          this.enemies.hit(nearEnemy[0], sid, p.x, p.z, isVault ? 18 : 12, 20);
        }
        break;
      }
    }
  }

  private releaseReturnStroke(sid: string, p: Player, yaw: number, _pitch: number) {
    const charges = Math.max(1, p.classCharge);
    p.classCharge = 0;
    p.guarding = 0;
    const tech = activeTech(p);
    const isDash = tech === "riposte-dash";
    const isHeld = tech === "held-edge";
    const mult = isHeld && charges >= 2 ? 2.4 : charges;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);

    if (isDash) {
      p.vx += fx * 26;
      p.vz += fz * 26;
      p.facing = yaw;
    }

    const reach = isDash ? 7.5 : 4.5;
    const health = 26 * mult;
    const guard = (p.mantle === "titan" ? 44 : 24) * mult;
    const opts: HitOptions = { heavy: p.mantle === "titan" || mult >= 2, weak: true };

    const cx = p.x + fx * (isDash ? 3 : 2), cz = p.z + fz * (isDash ? 3 : 2);
    this.host.fx({
      t: "ring", x: r1(cx), y: r1(p.y + 0.6), z: r1(cz), r: reach * 0.65,
      kind: p.mantle === "tide" ? "tide" : p.mantle === "titan" ? "titan" : "impact",
    });
    this.host.fx({
      t: "skill", id: sid, skill: "riposte",
      x: r1(p.x), y: r1(p.y + 0.8), z: r1(p.z), tx: r1(cx), ty: r1(p.y + 0.8), tz: r1(cz),
      facing: p.facing, r: reach,
    });

    const hitIds: string[] = [];
    for (const [id] of this.enemies.near(cx, p.y + 0.8, cz, reach)) {
      this.hitWithRelay(id, sid, p.x, p.z, health, guard, opts);
      if (p.mantle === "tide") this.enemies.pull(id, cx, cz);
      hitIds.push(id);
    }

    if (p.mantle === "storm" && hitIds.length > 0) {
      const pts = [r1(p.x), r1(p.y + 1.2), r1(p.z)];
      for (const id of hitIds.slice(0, 3)) {
        const e = this.host.state.enemies.get(id);
        if (e) pts.push(r1(e.x), r1(e.y + ENEMY_SIZE[e.kind].height / 2), r1(e.z));
      }
      this.host.fx({ t: "bolt", pts });
    }
  }

  private releaseBreakwater(sid: string, p: Player) {
    const charges = p.classCharge;
    p.classCharge = 0;
    p.classCooldown = 1.6;
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    const tech = activeTech(p);
    const isLaunch = tech === "launch-pad";
    const isRecoil = tech === "recoil";
    const radius = tech === "bulwark" ? 7.5 : 6.0;
    const cx = p.x + fx * 2.5, cz = p.z + fz * 2.5;

    this.host.fx({ t: "breakwater", x: r1(cx), y: r1(p.y + 0.3), z: r1(cz), r: radius, mantle: p.mantle });
    this.host.fx({
      t: "skill", id: sid, skill: "breakwater",
      x: r1(p.x), y: r1(p.y + 0.4), z: r1(p.z), tx: r1(cx), ty: r1(p.y + 0.4), tz: r1(cz),
      facing: p.facing, r: radius,
    });

    // Launch nearby allies toward safety or into an aerial dive.
    const allyRadius = isLaunch ? 8.5 : 6.0;
    const pushH = isLaunch ? 20 : 12;
    const pushY = isLaunch ? 16 : 11;
    this.host.state.players.forEach((other, osid) => {
      if (osid === sid || other.downTime > 0) return;
      if (Math.hypot(other.x - p.x, other.y - p.y, other.z - p.z) <= allyRadius) {
        other.vx += fx * pushH;
        other.vz += fz * pushH;
        other.vy = Math.max(other.vy, pushY);
        other.mode = Mode.Flight;
        if (isLaunch) other.stamina = Math.min(100, other.stamina + 40);
      }
    });

    // Disrupt enemies in front.
    const mult = Math.max(1, charges);
    const dmg = (charges > 0 ? 18 : 8) * mult;
    const guard = ((charges > 0 ? 36 : 18) + (isRecoil ? 34 : 0) + (p.mantle === "titan" ? 20 : 0)) * mult;
    for (const [id] of this.enemies.near(cx, p.y + 0.8, cz, radius)) {
      this.hitWithRelay(id, sid, p.x, p.z, dmg, guard, { heavy: charges > 0 || isRecoil });
      if (p.mantle === "tide") this.enemies.pull(id, cx + fx * 4, cz + fz * 4);
    }
  }

  private hitWithRelay(id: string, attacker: string, fromX: number, fromZ: number, health: number, guard: number, opts: HitOptions = {}, grantUlt = true) {
    const p = this.host.state.players.get(attacker);
    const now = this.host.now();
    if (p && (this.giantUntil.get(attacker) ?? 0) > now) {
      health *= 1.8;
      guard *= activePath(p) === "juggernaut" ? 3.0 : 2.5;
      opts = { ...opts, heavy: true };
    }
    const marks = this.staticMarks.get(id) ?? 0;
    if (marks > 0 && p?.mantle === "storm") {
      this.staticMarks.set(id, marks - 1);
      health += activePath(p) === "overcharge" ? 20 : 10;
    }

    const res = this.enemies.hit(id, attacker, fromX, fromZ, health, guard, opts);
    if (p && grantUlt && res.dealt > 0) {
      p.ultCharge = Math.min(100, p.ultCharge + (res.weak || res.killed ? 9 : 4.5));
    }

    // Tempest Crown: all allied hits arc lightning to a nearby enemy.
    if (p && !res.killed) {
      let tempestActive = false;
      this.tempestUntil.forEach((until) => { if (until > now) tempestActive = true; });
      const target = this.host.state.enemies.get(id);
      if (tempestActive && target) {
        const ty = target.y + ENEMY_SIZE[target.kind].height / 2;
        const arc = this.enemies.near(target.x, ty, target.z, 10).find(([eid]) => eid !== id);
        if (arc) {
          const ae = arc[1];
          const aey = ae.y + ENEMY_SIZE[ae.kind].height / 2;
          this.host.fx({ t: "bolt", pts: [r1(target.x), r1(ty), r1(target.z), r1(ae.x), r1(aey), r1(ae.z)] });
          this.enemies.hit(arc[0], attacker, target.x, target.z, 12, 8);
        }
      }
    }

    // Relay technique: any heavy hit triggers nearby Archers' planted arrows onto that enemy.
    if (opts.heavy && !res.killed) {
      const target = this.host.state.enemies.get(id);
      if (!target) return res;
      const ty = target.y + ENEMY_SIZE[target.kind].height / 2;
      this.arrows.forEach((list, archerSid) => {
        if (archerSid === attacker || !list.length) return;
        const archer = this.host.state.players.get(archerSid);
        if (!archer || activeTech(archer) !== "relay") return;
        const a = list.shift()!;
        if (Math.hypot(a.x - target.x, a.y - ty, a.z - target.z) > 40) return;
        archer.classCharge = list.length;
        this.host.fx({ t: "crossfire", pts: [r1(a.x), r1(a.y), r1(a.z), r1(target.x), r1(ty), r1(target.z)], mantle: archer.mantle });
        this.enemies.hit(id, archerSid, a.x, a.z, 22, 18, { weak: true });
      });
    }
    return res;
  }

  private attack(sid: string, p: Player, combo: number, yaw: number, pitch: number) {
    const prof = ATTACKS[p.classId] ?? ATTACKS.lancer;
    const health = prof.health[combo - 1];
    const guard = prof.guard[combo - 1];
    const cx = p.x, cy = p.y + 1.2, cz = p.z;
    const heavy = combo === 3;
    if (heavy) this.releaseShell(sid, p);

    if (prof.ranged) {
      const cp = Math.cos(pitch);
      const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
      const wall = raycast(this.host.world, { x: cx, y: cy, z: cz }, dir, prof.reach);
      let best: { id: string; along: number } | null = null;
      this.host.state.enemies.forEach((e, id) => {
        if (e.state === 6) return;
        const size = ENEMY_SIZE[e.kind];
        const ex = e.x - cx, ey = e.y + size.height / 2 - cy, ez = e.z - cz;
        const along = ex * dir.x + ey * dir.y + ez * dir.z;
        if (along < 0 || along - size.radius > wall) return;
        const off = Math.hypot(ex - dir.x * along, ey - dir.y * along, ez - dir.z * along);
        if (off < size.radius + 0.5 && (!best || along < best.along)) best = { id, along };
      });
      const hit = best as { id: string; along: number } | null;
      const dist = hit ? hit.along : wall;
      const tx = cx + dir.x * dist, ty = cy + dir.y * dist, tz = cz + dir.z * dist;
      this.host.fx({ t: "shot", from: [r1(cx), r1(cy), r1(cz)], to: [r1(tx), r1(ty), r1(tz)] });
      if (hit) this.hitWithRelay(hit.id, sid, p.x, p.z, health, guard, { heavy });

      // Crossfire: trigger any planted arrows toward the target point.
      const planted = this.arrows.get(sid);
      if (planted?.length) {
        const pts: number[] = [];
        let crossfireBonus = false;
        for (const a of planted) {
          pts.push(r1(a.x), r1(a.y), r1(a.z), r1(tx), r1(ty), r1(tz));
          if (hit) {
            const d1x = tx - cx, d1y = ty - cy, d1z = tz - cz;
            const d2x = tx - a.x, d2y = ty - a.y, d2z = tz - a.z;
            const l1 = Math.hypot(d1x, d1y, d1z) || 1;
            const l2 = Math.hypot(d2x, d2y, d2z) || 1;
            const dot = (d1x * d2x + d1y * d2y + d1z * d2z) / (l1 * l2);
            if (dot < 0.92) crossfireBonus = true; // >= ~23 degrees between angles
            const extraHealth = crossfireBonus ? 18 : 10;
            const extraGuard = (crossfireBonus ? 16 : 8) + (p.mantle === "titan" ? 14 : 0);
            this.enemies.hit(hit.id, sid, a.x, a.z, extraHealth, extraGuard, {
              weak: crossfireBonus,
              heavy: p.mantle === "titan",
            });
            if (p.mantle === "tide") this.enemies.pull(hit.id, a.x, a.z);
          }
        }
        // Twin Line / Net also link the planted anchors together and damage enemies near the trap.
        const tech = activeTech(p);
        if ((tech === "twin-line" || tech === "net") && planted.length >= 2) {
          for (let i = 0; i + 1 < planted.length; i++) {
            const a = planted[i], b = planted[i + 1];
            pts.push(r1(a.x), r1(a.y), r1(a.z), r1(b.x), r1(b.y), r1(b.z));
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, mz = (a.z + b.z) / 2;
            for (const [eid] of this.enemies.near(mx, my, mz, Math.hypot(b.x - a.x, b.z - a.z) * 0.55 + 2)) {
              if (eid === hit?.id) continue;
              this.enemies.hit(eid, sid, mx, mz, 12, 12);
              if (p.mantle === "tide") this.enemies.pull(eid, mx, mz);
            }
          }
        }
        this.host.fx({ t: "crossfire", pts, mantle: p.mantle });
        if (p.mantle === "storm" && hit) {
          const chain = this.enemies.near(tx, ty, tz, 9).find(([eid]) => eid !== hit.id);
          if (chain) {
            const ce = chain[1];
            const cey = ce.y + ENEMY_SIZE[ce.kind].height / 2;
            this.host.fx({ t: "bolt", pts: [r1(tx), r1(ty), r1(tz), r1(ce.x), r1(cey), r1(ce.z)] });
            this.enemies.hit(chain[0], sid, tx, tz, 14, 10);
          }
        }
        // The first arrow planted holds through one Crossfire with Lodestar Fletching.
        const first = planted[0];
        planted.length = 0;
        if (first && !first.spent && this.wears(sid, "lodestar-fletching")) planted.push({ ...first, spent: true });
        p.classCharge = planted.length;
      }
      return;
    }

    // Melee: a cone in front, measured on the horizontal plane with some vertical tolerance.
    const targets: Array<[string, number]> = [];
    this.host.state.enemies.forEach((e, id) => {
      if (e.state === 6) return;
      const size = ENEMY_SIZE[e.kind];
      const dx = e.x - p.x, dz = e.z - p.z;
      const d = Math.hypot(dx, dz) - size.radius;
      if (d > prof.reach) return;
      if (p.y + 1.2 < e.y - 1 || p.y > e.y + size.height + 1.5) return;
      let off = Math.atan2(dx, dz) - yaw;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      if (Math.abs(off) <= prof.halfAngle || d < 0.4) targets.push([id, d]);
    });
    targets.sort((a, b) => a[1] - b[1]);
    for (const [id] of targets.slice(0, prof.maxTargets)) {
      this.hitWithRelay(id, sid, p.x, p.z, health, guard, { heavy });
    }
  }

  /** Steep dives crack armour; Long Dive amplifies steep high-speed slams. */
  private impact(sid: string, p: Player, speed: number, steep: number) {
    const hb = HORIZON_BREAK;
    const isLong = activeTech(p) === "long-dive";
    const falcon = this.wears(sid, "falcon-weight");
    const radius = hb.impactRadius + (isLong ? 1.5 : 0) + (falcon ? 2 : 0);
    this.releaseShell(sid, p);
    const mult = isLong && steep > 0.65 ? 1.45 : 1;
    this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y), z: r1(p.z), r: radius, kind: "impact" });
    const struck = this.enemies.near(p.x, p.y + 0.5, p.z, radius);
    if (falcon && struck.length) p.stamina = Math.min(100, p.stamina + 35);
    for (const [id] of struck) {
      this.hitWithRelay(id, sid, p.x, p.z, hb.impactHealth(speed) * mult, hb.impactGuard(speed, steep) * mult, { heavy: steep > 0.6 });
    }
  }

  /** Shallow, fast passes pierce every enemy you fly through; Skimmer chains momentum. */
  private pierce(sid: string, p: Player) {
    if (p.mode !== Mode.Flight && p.mode !== Mode.Dive) return;
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    const hb = HORIZON_BREAK;
    if (speed < hb.pierceSpeed) return;
    const now = this.host.now();
    let ready = this.pierceReady.get(sid);
    if (!ready) { ready = new Map(); this.pierceReady.set(sid, ready); }
    let piercedAny = false;
    for (const [id] of this.enemies.near(p.x, p.y + 0.9, p.z, hb.pierceRadius)) {
      if ((ready.get(id) ?? 0) > now) continue;
      ready.set(id, now + hb.pierceCooldown);
      piercedAny = true;
      this.enemies.hit(id, sid, p.x - p.vx, p.z - p.vz, hb.pierceHealth(speed), hb.pierceGuard);
    }
    if (piercedAny && activeTech(p) === "skimmer") {
      p.stamina = Math.min(100, p.stamina + 15);
      const scale = Math.min(38, speed + 4) / (speed || 1);
      p.vx *= scale; p.vz *= scale;
    }
  }

  /** Mantle skill on key 1. Returns false when it can't be used yet. */
  ability(sid: string, p: Player): boolean {
    if (!p.mantleAwakened || p.abilityCooldown > 0 || p.downTime > 0) return false;
    const skill = MANTLE_SKILLS[p.mantle];
    if (!skill) return false;
    if (p.mantle === "storm" && !this.enemies.near(p.x, p.y + 1.3, p.z, 22).length) { p.abilityCooldown = 0.5; return false; }
    p.abilityCooldown = skill.cooldown;
    this.windUp(sid, p, p.mantle === "tide" ? "undertow" : p.mantle === "storm" ? "chain" : "slam", () => this.landAbility(sid, p));
    return true;
  }

  private landAbility(sid: string, p: Player) {
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    if (p.mantle === "tide") {
      const path = activePath(p);
      const wide = path === "maelstrom";
      const breaker = path === "breaker";
      const radius = wide ? 20 : 14;
      const px = p.x + fx * 4, pz = p.z + fz * 4;
      this.host.fx({ t: "ring", x: r1(px), y: r1(p.y), z: r1(pz), r: radius, kind: "tide" });
      this.host.fx({ t: "skill", id: sid, skill: "undertow", x: r1(px), y: r1(p.y), z: r1(pz), facing: p.facing, r: radius });
      for (const [id] of this.enemies.near(p.x, p.y + 0.5, p.z, radius)) {
        this.enemies.pull(id, px, pz);
        this.hitWithRelay(id, sid, p.x, p.z, 5, breaker ? 24 : 15);
      }
      if (wide || breaker) {
        this.host.state.players.forEach((ally) => {
          if (ally.downTime > 0 || Math.hypot(ally.x - p.x, ally.y - p.y, ally.z - p.z) > 12) return;
          if (wide) ally.hp = Math.min(ally.maxHp, ally.hp + 10);
          if (breaker) ally.stamina = Math.min(100, ally.stamina + 25);
        });
      }
    } else if (p.mantle === "storm") {
      const jumps = activePath(p) === "arc" ? 5 : 3;
      const pts = [r1(p.x), r1(p.y + 1.3), r1(p.z)];
      const struck = new Set<string>();
      let from = { x: p.x, y: p.y + 1.3, z: p.z };
      for (let i = 0; i < jumps; i++) {
        const next = this.enemies.near(from.x, from.y, from.z, i === 0 ? 22 : 11).find(([id]) => !struck.has(id));
        if (!next) break;
        const [id, e] = next;
        struck.add(id);
        const ey = e.y + ENEMY_SIZE[e.kind].height / 2;
        pts.push(r1(e.x), r1(ey), r1(e.z));
        this.staticMarks.set(id, Math.min(4, (this.staticMarks.get(id) ?? 0) + 1));
        this.hitWithRelay(id, sid, from.x, from.z, i === 0 ? 22 : 14, 12);
        from = { x: e.x, y: ey, z: e.z };
      }
      if (struck.size) this.host.fx({ t: "bolt", pts });
      else p.abilityCooldown = 0.5; // it got away

      this.host.fx({ t: "skill", id: sid, skill: "chain", x: r1(p.x), y: r1(p.y + 1.1), z: r1(p.z), tx: r1(from.x), ty: r1(from.y), tz: r1(from.z), facing: p.facing, r: 8 });
    } else if (p.mantle === "titan") {
      const guard = activePath(p) === "juggernaut" ? 85 : 55;
      this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y), z: r1(p.z), r: 6.5, kind: "titan" });
      this.host.fx({ t: "skill", id: sid, skill: "slam", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: p.facing, r: 6.5 });
      for (const [id] of this.enemies.near(p.x, p.y + 0.5, p.z, 6.5)) {
        this.hitWithRelay(id, sid, p.x, p.z, 14, guard, { heavy: true });
      }
    }
  }

  /** Second mantle combat skill on key 2 (unlocks at level 4). */
  ability2(sid: string, p: Player): boolean {
    if (!p.mantleAwakened || p.level < UNLOCK_LEVELS.secondSkill || p.ability2Cooldown > 0 || p.downTime > 0) return false;
    const skill = MANTLE_SKILLS_2[p.mantle];
    if (!skill) return false;
    p.ability2Cooldown = skill.cooldown;
    this.windUp(sid, p, p.mantle === "tide" ? "surge" : p.mantle === "storm" ? "static" : "hurl", (yaw, pitch) => this.landAbility2(sid, p, yaw, pitch));
    return true;
  }

  private landAbility2(sid: string, p: Player, yaw: number, pitch: number) {
    const path = activePath(p);

    if (p.mantle === "storm") {
      const addMarks = path === "overcharge" ? 2 : 1;
      const pts = [r1(p.x), r1(p.y + 1.2), r1(p.z)];
      this.host.fx({ t: "skill", id: sid, skill: "static", x: r1(p.x), y: r1(p.y + 0.9), z: r1(p.z), facing: p.facing, r: 12 });
      for (const [id, e] of this.enemies.near(p.x, p.y + 0.8, p.z, 12)) {
        this.staticMarks.set(id, Math.min(4, (this.staticMarks.get(id) ?? 0) + addMarks));
        const ey = e.y + ENEMY_SIZE[e.kind].height / 2;
        pts.push(r1(e.x), r1(ey), r1(e.z), r1(p.x), r1(p.y + 1.2), r1(p.z));
        this.hitWithRelay(id, sid, p.x, p.z, 16, 18);
      }
      if (pts.length > 3) this.host.fx({ t: "bolt", pts });
    } else if (p.mantle === "tide") {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const guard = path === "breaker" ? 72 : 45;
      const toX = p.x + fx * 15, toZ = p.z + fz * 15;
      this.host.fx({ t: "crossfire", pts: [r1(p.x), r1(p.y + 1.1), r1(p.z), r1(toX), r1(p.y + 1.1), r1(toZ)], mantle: "tide" });
      this.host.fx({ t: "ring", x: r1(p.x + fx * 6), y: r1(p.y + 0.3), z: r1(p.z + fz * 6), r: 6, kind: "tide" });
      this.host.fx({ t: "skill", id: sid, skill: "surge", x: r1(p.x), y: r1(p.y + 1.1), z: r1(p.z), tx: r1(toX), ty: r1(p.y + 1.1), tz: r1(toZ), facing: yaw, r: 7.5 });
      for (const [id] of this.enemies.near(p.x + fx * 7, p.y + 0.8, p.z + fz * 7, 7.5)) {
        this.enemies.pull(id, toX, toZ);
        this.hitWithRelay(id, sid, p.x, p.z, 18, guard, { heavy: true });
      }
      this.host.state.players.forEach((ally, asid) => {
        if (asid !== sid && ally.downTime <= 0 && Math.hypot(ally.x - p.x, ally.z - p.z) < 9) {
          ally.vx += fx * 8; ally.vz += fz * 8;
        }
      });
    } else if (p.mantle === "titan") {
      const origin = { x: p.x, y: p.y + 1.4, z: p.z };
      const { x: tx, y: ty, z: tz } = this.aimAt(p, yaw, pitch, 24), dist = Math.hypot(tx - origin.x, ty - origin.y, tz - origin.z);
      const radius = path === "catapult" ? 7.0 : 4.5;
      this.host.fx({ t: "boulder", from: [r1(origin.x), r1(origin.y), r1(origin.z)], to: [r1(tx), r1(ty), r1(tz)], r: radius });
      this.host.fx({ t: "skill", id: sid, skill: "hurl", x: r1(origin.x), y: r1(origin.y), z: r1(origin.z), tx: r1(tx), ty: r1(ty), tz: r1(tz), facing: yaw, r: radius });
      // The rock has to get there first. Once it's thrown it lands, whatever happens to the thrower.
      const crash = () => { for (const [id] of this.enemies.near(tx, ty, tz, radius)) this.hitWithRelay(id, sid, p.x, p.z, 26, 45, { heavy: true }); };
      this.blows.push({ sid, p, at: this.host.now() + boulderFlight(dist), land: crash, lost: crash });
    }
  }

  /** Mantle exploration & movement ability on key 3. */
  explore(sid: string, p: Player, yaw: number): boolean {
    if (!p.mantleAwakened || p.exploreCooldown > 0 || p.downTime > 0) return false;
    const skill = MANTLE_EXPLORE[p.mantle];
    if (!skill) return false;
    p.exploreCooldown = skill.cooldown;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);

    if (p.mantle === "storm") {
      // Updraft: lift player and nearby allies into flight.
      this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y), z: r1(p.z), r: 7, kind: "shrine" });
      this.host.fx({ t: "skill", id: sid, skill: "updraft", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: yaw, r: 7 });
      this.host.state.players.forEach((ally) => {
        if (ally.downTime > 0 || Math.hypot(ally.x - p.x, ally.y - p.y, ally.z - p.z) > 7) return;
        ally.mode = Mode.Flight;
        ally.vy = Math.max(ally.vy, 18);
        ally.stamina = Math.min(100, ally.stamina + 35);
      });
    } else if (p.mantle === "tide") {
      // Surface Ride: surge forward along bearing (extra speed near water).
      const onWater = p.y < SEA_LEVEL + 4;
      const boost = onWater ? 28 : 22;
      p.mode = Mode.Flight;
      p.vx = fx * boost;
      p.vz = fz * boost;
      p.vy = Math.max(p.vy, onWater ? 4 : 6);
      p.stamina = Math.min(100, p.stamina + 35);
      this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y), z: r1(p.z), r: 5, kind: "tide" });
      this.host.fx({ t: "skill", id: sid, skill: "surface", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: yaw, r: 5 });
    } else if (p.mantle === "titan") {
      // Peak Leap: giant bound across cliffs.
      p.mode = Mode.Flight;
      p.vy = Math.max(p.vy, 17);
      p.vx += fx * 18;
      p.vz += fz * 18;
      p.stamina = Math.min(100, p.stamina + 30);
      this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y), z: r1(p.z), r: 5.5, kind: "titan" });
      this.host.fx({ t: "skill", id: sid, skill: "leap", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: yaw, r: 5.5 });
      if (activePath(p) === "catapult") {
        for (const [id] of this.enemies.near(p.x, p.y + 0.5, p.z, 6)) {
          this.hitWithRelay(id, sid, p.x, p.z, 14, 35, { heavy: true });
        }
      }
    }
    return true;
  }

  /** Mantle ultimate on key 4 (spends 100 ultimate charge). */
  ultimate(sid: string, p: Player): "ok" | "dormant" | "charge" {
    if (!p.mantleAwakened) return "dormant";
    if (p.ultCharge < 100 || p.downTime > 0) return "charge";
    p.ultCharge = 0;
    // Falling before it lands gives the charge back.
    this.windUp(sid, p, p.mantle === "tide" ? "riptide" : p.mantle === "storm" ? "tempest" : "colossal", () => this.landUltimate(sid, p), () => { p.ultCharge = 100; });
    return "ok";
  }

  private landUltimate(sid: string, p: Player) {
    const now = this.host.now();
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    const path = activePath(p);

    if (p.mantle === "storm") {
      const duration = path === "arc" ? 12 : 8;
      this.tempestUntil.set(sid, now + duration);
      const pts = [r1(p.x), r1(p.y + 1.5), r1(p.z)];
      const list = this.enemies.near(p.x, p.y + 1, p.z, 28).slice(0, 6);
      for (const [id, e] of list) {
        const marks = this.staticMarks.get(id) ?? 0;
        this.staticMarks.delete(id);
        const markBonus = marks * (path === "overcharge" ? 36 : 18);
        const ey = e.y + ENEMY_SIZE[e.kind].height / 2;
        pts.push(r1(e.x), r1(ey), r1(e.z));
        this.hitWithRelay(id, sid, p.x, p.z, 55 + markBonus, 35, { heavy: true }, false);
      }
      this.host.fx({ t: "skill", id: sid, skill: "tempest", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: p.facing, r: 16 });
      if (pts.length > 3) this.host.fx({ t: "bolt", pts });
    } else if (p.mantle === "tide") {
      const wide = path === "maelstrom";
      const radius = wide ? 28 : 20;
      const px = p.x + fx * 8, pz = p.z + fz * 8;
      this.host.fx({ t: "ring", x: r1(px), y: r1(p.y + 0.3), z: r1(pz), r: radius, kind: "tide" });
      this.host.fx({ t: "skill", id: sid, skill: "riptide", x: r1(p.x), y: r1(p.y), z: r1(p.z), tx: r1(px), ty: r1(p.y), tz: r1(pz), facing: p.facing, r: radius });
      for (const [id] of this.enemies.near(p.x, p.y + 1, p.z, radius)) {
        this.enemies.pull(id, px, pz);
        this.hitWithRelay(id, sid, p.x, p.z, 45, 55, { heavy: true }, false);
      }
      this.host.state.players.forEach((ally) => {
        if (ally.downTime > 0 || Math.hypot(ally.x - p.x, ally.y - p.y, ally.z - p.z) > radius) return;
        ally.hp = Math.min(ally.maxHp, ally.hp + 35);
        ally.stamina = 100;
        ally.vx += fx * 14;
        ally.vz += fz * 14;
        ally.vy = Math.max(ally.vy, 9);
        ally.mode = Mode.Flight;
      });
    } else if (p.mantle === "titan") {
      const duration = path === "juggernaut" ? 11 : 8;
      this.giantUntil.set(sid, now + duration);
      p.giant = 1;
      this.host.fx({ t: "ring", x: r1(p.x), y: r1(p.y + 0.3), z: r1(p.z), r: 9.5, kind: "titan" });
      this.host.fx({ t: "skill", id: sid, skill: "colossal", x: r1(p.x), y: r1(p.y), z: r1(p.z), facing: p.facing, r: 9.5 });
      for (const [id] of this.enemies.near(p.x, p.y + 1, p.z, 9.5)) {
        this.hitWithRelay(id, sid, p.x, p.z, 48, 85, { heavy: true }, false);
      }
    }
  }

  // --- Powers that linger ------------------------------------------------------------

  private zones: Zone[] = [];

  private runZones() {
    if (!this.zones.length) return;
    const now = this.host.now(), over: Zone[] = [];
    for (const z of this.zones) {
      while (z.next <= now + 1e-6 && z.next < z.until - 1e-6) { z.tick(z.next); z.next += z.every; }
      if (now >= z.until - 1e-6) over.push(z);
    }
    if (!over.length) return;
    this.zones = this.zones.filter((z) => !over.includes(z));
    for (const z of over) z.end?.();
  }

  /** What a player is aiming at: the monster under or closest to their crosshair (the nearer one if there are several), else the ground they look at. Always on the ground. */
  private aimAt(p: Player, yaw: number, pitch: number, range: number): { x: number; y: number; z: number } {
    const cp = Math.cos(pitch), dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
    const eye = { x: p.x, y: p.y + 1.4, z: p.z };
    let best: { x: number; y: number; z: number } | null = null, least = 0.24;
    for (const [, e] of this.enemies.near(eye.x, eye.y, eye.z, range)) {
      const dx = e.x - eye.x, dy = e.y + ENEMY_SIZE[e.kind].height / 2 - eye.y, dz = e.z - eye.z, d = Math.hypot(dx, dy, dz) || 1;
      // A big or close body is easier to point at.
      const off = Math.max(0, Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y + dz * dir.z) / d))) - Math.atan2(ENEMY_SIZE[e.kind].radius, d));
      if (off < least && raycast(this.host.world, eye, { x: dx / d, y: dy / d, z: dz / d }, d) >= d - ENEMY_SIZE[e.kind].radius - 0.5) { least = off; best = { x: e.x, y: e.y, z: e.z }; }
    }
    const reach = Math.max(2, raycast(this.host.world, eye, dir, range) - 0.3);
    const at = best ?? { x: eye.x + dir.x * reach, y: eye.y + dir.y * reach, z: eye.z + dir.z * reach };
    const floor = this.floor(at.x, at.y + 1, at.z);
    // On the ground beneath the point, unless it's a creature in the air: then at its own height.
    return { x: at.x, y: best && best.y - floor > 2 ? best.y : floor, z: at.z };
  }

  private floor(x: number, y: number, z: number) { return Math.max(SEA_LEVEL, groundHeightAt(this.host.world, x, z, y)); }

  private strikeAll(sid: string, x: number, y: number, z: number, r: number, health: number, guard: number, opts: HitOptions = {}, builds = true) {
    for (const [id] of this.enemies.near(x, y, z, r)) this.hitWithRelay(id, sid, x, z, health, guard, opts, builds);
  }

  /** Third mantle combat skill on F (unlocks at level 3). */
  ability5(sid: string, p: Player): boolean {
    if (!p.mantleAwakened || p.level < UNLOCK_LEVELS.thirdSkill || p.ability5Cooldown > 0 || p.downTime > 0) return false;
    const skill = MANTLE_SKILLS_3[p.mantle];
    if (!skill) return false;
    p.ability5Cooldown = skill.cooldown;
    this.windUp(sid, p, p.mantle === "tide" ? "cutter" : p.mantle === "storm" ? "cyclone" : "grasp", (yaw, pitch) => this.landAbility5(sid, p, yaw, pitch));
    return true;
  }

  private landAbility5(sid: string, p: Player, yaw: number, pitch: number) {
    const now = this.host.now(), x = p.x, y = p.y, z = p.z;
    if (p.mantle === "tide") {
      // Each body is cut as the blade reaches it.
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      this.host.fx({ t: "skill", id: sid, skill: "cutter", x: r1(x), y: r1(y + 1), z: r1(z), facing: yaw, r: CUTTER.reach });
      const cut = new Set<string>(), start = now;
      this.zones.push({
        sid, next: now, every: 1 / 30, until: now + CUTTER.reach / CUTTER.speed,
        tick: (at) => {
          const far = (at - start) * CUTTER.speed + 2;
          for (const [id, e] of this.enemies.near(x + fx * CUTTER.reach / 2, y + 1, z + fz * CUTTER.reach / 2, CUTTER.reach / 2 + CUTTER.half)) {
            const ahead = (e.x - x) * fx + (e.z - z) * fz, side = Math.abs((e.x - x) * fz - (e.z - z) * fx), body = ENEMY_SIZE[e.kind].radius;
            if (cut.has(id) || ahead < -body || ahead > far + body || side > CUTTER.half + body || Math.abs(e.y + ENEMY_SIZE[e.kind].height / 2 - y - 1) > ENEMY_SIZE[e.kind].height / 2 + 2.5) continue;
            cut.add(id);
            this.hitWithRelay(id, sid, x, z, 28, 34, { heavy: true });
          }
        },
      });
    } else if (p.mantle === "storm") {
      const to = this.aimAt(p, yaw, pitch, 22), d = Math.hypot(to.x - x, to.z - z);
      const dx = d > 1 ? (to.x - x) / d : Math.sin(yaw), dz = d > 1 ? (to.z - z) / d : Math.cos(yaw);
      const sx = x + dx * 2.5, sz = z + dz * 2.5;
      let floor = this.floor(sx, y + 1.5, sz);
      this.host.fx({ t: "skill", id: sid, skill: "cyclone", x: r1(sx), y: r1(floor), z: r1(sz), facing: Math.round(Math.atan2(dx, dz) * 1000) / 1000, r: CYCLONE.radius });
      let n = 0;
      this.zones.push({
        sid, next: now, every: 0.25, until: now + CYCLONE.life,
        tick: (at) => {
          const far = (at - now) * CYCLONE.speed, cx = sx + dx * far, cz = sz + dz * far;
          floor = this.floor(cx, floor + 3, cz);
          const hurt = n++ % 2 === 0;
          for (const [id] of this.enemies.near(cx, floor + 1.5, cz, CYCLONE.radius)) {
            // Held just ahead, so they're carried along inside it.
            this.enemies.pull(id, cx + dx * 1.2, cz + dz * 1.2);
            if (!hurt) continue;
            if (n % 4 === 1) this.staticMarks.set(id, Math.min(4, (this.staticMarks.get(id) ?? 0) + 1));
            this.enemies.hit(id, sid, cx, cz, 7, 7);
          }
        },
      });
    } else if (p.mantle === "titan") {
      const to = this.aimAt(p, yaw, pitch, GRASP.range);
      this.host.fx({ t: "skill", id: sid, skill: "grasp", x: r1(x), y: r1(y), z: r1(z), tx: r1(to.x), ty: r1(to.y), tz: r1(to.z), facing: yaw, r: GRASP.radius });
      this.strikeAll(sid, to.x, to.y + 1, to.z, GRASP.radius, 8, 15);
      this.zones.push({
        sid, next: now, every: 0.2, until: now + GRASP.hold,
        tick: () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, GRASP.radius)) this.enemies.pull(id, to.x, to.z); },
        end: () => {
          this.climax(sid, "grasp", to, GRASP.radius, 1);
          this.strikeAll(sid, to.x, to.y + 1, to.z, GRASP.radius, 34, 65, { heavy: true });
        },
      });
    }
  }

  private climax(sid: string, skill: SkillFxKind, at: { x: number; y: number; z: number }, r: number, k: number) {
    this.host.fx({ t: "climax", id: sid, skill, x: r1(at.x), y: r1(at.y), z: r1(at.z), r: r1(r), k: Math.round(k * 100) / 100 });
  }

  /** A forbidden art on Z or X (unlocks at level 5), or the class's own on B (level 4, with or without a mantle). */
  art(sid: string, p: Player, which: number): boolean {
    const own = which === 3, art = own ? CLASS_ARTS[p.classId] : MANTLE_ARTS[p.mantle]?.[which - 1];
    const slot = own ? "art3Cooldown" : which === 1 ? "art1Cooldown" : "art2Cooldown";
    if (!art || (!own && !p.mantleAwakened) || p.level < (own ? UNLOCK_LEVELS.classArt : UNLOCK_LEVELS.arts) || p[slot] > 0 || p.downTime > 0 || this.arts.has(sid)) return false;
    p[slot] = art.cooldown;
    this.arts.add(sid);
    this.windUp(sid, p, art.skill, (yaw, pitch) => { this.arts.delete(sid); this.landArt(sid, p, art.skill, yaw, pitch); }, () => {
      this.arts.delete(sid);
      p[slot] = 2;
      this.host.fx({ t: "gather", id: sid, skill: art.skill, s: 0 });
    });
    return true;
  }
  /** Who is in the middle of calling one up: one at a time. */
  private arts = new Set<string>();

  /** Once it's been let go an art runs its course, whatever happens to whoever called it. */
  private landArt(sid: string, p: Player, skill: ArtKind, yaw: number, pitch: number) {
    const now = this.host.now(), { range, radius: r, lead } = ART[skill], x = p.x, y = p.y, z = p.z;
    let to = this.aimAt(p, yaw, pitch, range);
    if (skill === "mirror") to = { x: x + Math.sin(yaw) * range, y, z: z + Math.cos(yaw) * range };
    this.host.fx({ t: "skill", id: sid, skill, x: r1(x), y: r1(y), z: r1(z), tx: r1(to.x), ty: r1(to.y), tz: r1(to.z), facing: Math.round(yaw * 1000) / 1000, r });
    const zone = (every: number, first: number, until: number, tick: Zone["tick"], end?: Zone["end"]) => this.zones.push({ sid, every, next: now + first, until: now + until, tick, end });
    const heavy = { heavy: true };
    if (skill === "twin") {
      const hit = new Set<string>(), sy = y + 3;
      zone(1 / 30, 0, TWIN.flight, (at) => {
        const u = Math.min(1, (at - now) / TWIN.flight), cx = x + (to.x - x) * u, cy = sy + (to.y + 1.5 - sy) * u, cz = z + (to.z - z) * u;
        for (const [id] of this.enemies.near(cx, cy, cz, TWIN.near)) {
          this.enemies.pull(id, to.x, to.z);
          if (hit.has(id)) continue;
          hit.add(id);
          this.hitWithRelay(id, sid, cx, cz, 30, 30, heavy);
        }
      });
      zone(0.1, TWIN.flight, lead, () => { for (const [id] of this.enemies.near(to.x, to.y + 1.5, to.z, r)) this.enemies.pull(id, to.x, to.z); }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1.5, to.z, r, 105, 110, heavy);
      });
    } else if (skill === "verdict") {
      // Whoever stands under the bells can't walk out from under them.
      zone(0.3, 0.2, lead, () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) this.enemies.pull(id, to.x, to.z); }, () => {
        this.climax(sid, skill, to, r, 1);
        for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) {
          const marks = this.staticMarks.get(id) ?? 0;
          this.staticMarks.delete(id);
          this.hitWithRelay(id, sid, to.x, to.z, 130 + marks * 10, 110, heavy);
        }
      });
    } else if (skill === "sever") {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      zone(1, Infinity, lead, () => { }, () => {
        this.climax(sid, skill, to, r, 1);
        for (const [id, e] of this.enemies.near(x + fx * range / 2, y + 1, z + fz * range / 2, range / 2 + SEVER.half)) {
          const ahead = (e.x - x) * fx + (e.z - z) * fz, side = Math.abs((e.x - x) * fz - (e.z - z) * fx), body = ENEMY_SIZE[e.kind].radius;
          if (ahead < -body || ahead > range + body || side > SEVER.half + body) continue;
          this.hitWithRelay(id, sid, x, z, 125, 85, heavy);
        }
      });
    } else if (skill === "mirror") {
      zone(0.25, 0.25, lead, () => {
        for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) { this.enemies.pull(id, to.x, to.z); this.enemies.hit(id, sid, to.x, to.z, 3, 6); }
      }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 95, 160, heavy);
      });
    } else if (skill === "sunfall") {
      zone(1, Infinity, lead, () => { }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 105, 100, heavy);
        const start = this.host.now();
        this.zones.push({ sid, every: 0.5, next: start + 0.5, until: start + SUNFALL.burn, tick: () => { for (const [id] of this.enemies.near(to.x, to.y + 0.8, to.z, SUNFALL.radius)) this.enemies.hit(id, sid, to.x, to.z, 5, 4); } });
      });
    } else if (skill === "echoes") {
      // Each echo comes through once; whoever is being cut stays where they are.
      for (const at of ECHOES.cuts) zone(10, at, at + 0.05, () => {
        for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) { this.enemies.pull(id, to.x, to.z); this.enemies.hit(id, sid, to.x, to.z, 7, 7); }
      });
      zone(0.2, 0.75, lead, () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) this.enemies.pull(id, to.x, to.z); }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 70, 75, heavy);
      });
    } else if (skill === "volley") {
      zone(VOLLEY.every, VOLLEY.first, VOLLEY.until, () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) this.enemies.hit(id, sid, to.x, to.z, 4, 5); });
      zone(1, Infinity, lead, () => { }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 72, 80, heavy);
      });
    } else if (skill === "gates") {
      // Nobody walks out from between them once they're up.
      zone(0.2, GATES.rise, lead, () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) this.enemies.pull(id, to.x, to.z); }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 95, 180, heavy);
      });
    } else if (skill === "leviathan") {
      zone(1, Infinity, lead, () => { }, () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 90, 85, heavy);
        const start = this.host.now();
        this.zones.push({ sid, every: 0.18, next: start + 0.18, until: start + LEVIATHAN.through, tick: () => { for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r * 0.7)) { this.enemies.pull(id, to.x, to.z); this.enemies.hit(id, sid, to.x, to.z, 8, 6); } } });
      });
    } else {
      zone(10, KING.first, lead, () => this.strikeAll(sid, to.x, to.y + 1, to.z, KING.radius, 45, 55, heavy), () => {
        this.climax(sid, skill, to, r, 1);
        this.strikeAll(sid, to.x, to.y + 1, to.z, r, 90, 120, heavy);
      });
    }
  }

  /** Who is holding a great power, and since when. */
  private gathering = new Map<string, { p: Player; at: number }>();

  private lose(sid: string) {
    const g = this.gathering.get(sid);
    if (!g) return;
    this.gathering.delete(sid);
    g.p.greatCooldown = 2;
    this.host.fx({ t: "gather", id: sid, skill: this.greatOf(g.p), s: 0 });
  }

  private greatOf(p: Player) { return p.mantle === "tide" ? "moon" : p.mantle === "storm" ? "spear" : "peak"; }

  /** Great power on R (unlocks at level 5): gathers while the key is held, and is thrown when it's let go. */
  great(sid: string, p: Player, held: boolean) {
    const g = this.gathering.get(sid), now = this.host.now();
    if (!g) {
      const skill = MANTLE_GREATS[p.mantle];
      if (!held || !skill || !p.mantleAwakened || p.level < UNLOCK_LEVELS.great || p.greatCooldown > 0 || p.downTime > 0) return;
      this.gathering.set(sid, { p, at: now });
      this.host.fx({ t: "gather", id: sid, skill: this.greatOf(p), s: GREAT.gather });
      return;
    }
    if (p.downTime > 0) { this.lose(sid); return; }
    if (held && now - g.at < GREAT.hold) return;
    this.gathering.delete(sid);
    p.greatCooldown = MANTLE_GREATS[p.mantle].cooldown;
    const k = greatPower(now - g.at), kind = this.greatOf(p);
    this.windUp(sid, p, kind, (yaw, pitch) => this.throwGreat(sid, p, kind, k, yaw, pitch));
  }

  private throwGreat(sid: string, p: Player, skill: "spear" | "moon" | "peak", k: number, yaw: number, pitch: number) {
    const to = this.aimAt(p, yaw, pitch, GREAT.range), r = greatRadius(skill, k), lands = this.host.now() + GREAT_FLIGHT[skill];
    this.host.fx({ t: "skill", id: sid, skill, x: r1(p.x), y: r1(p.y), z: r1(p.z), tx: r1(to.x), ty: r1(to.y), tz: r1(to.z), facing: yaw, r: r1(r), k: Math.round(k * 100) / 100 });
    // Once it's in the air it lands, whatever happens to whoever threw it.
    this.zones.push({
      sid, next: Infinity, every: 1, until: lands, tick: () => { }, end: () => {
        if (skill === "peak") {
          this.climax(sid, skill, to, r, k);
          this.strikeAll(sid, to.x, to.y + 1, to.z, r, 85 * k, 120 * k, { heavy: true });
          return;
        }
        if (skill === "spear") {
          this.strikeAll(sid, to.x, to.y + 1, to.z, 3, 18 * k, 20 * k);
          this.zones.push({
            sid, next: Infinity, every: 1, until: lands + GREAT_LINGER.spear, tick: () => { }, end: () => {
              this.climax(sid, skill, to, r, k);
              for (const [id] of this.enemies.near(to.x, to.y + 1, to.z, r)) {
                // Lightning goes to lightning: every mark it finds adds to the blow.
                const marks = this.staticMarks.get(id) ?? 0;
                this.staticMarks.delete(id);
                this.hitWithRelay(id, sid, to.x, to.z, 75 * k + marks * 10, 70 * k, { heavy: true });
              }
            },
          });
          return;
        }
        let n = 0;
        this.zones.push({
          sid, next: lands, every: 0.25, until: lands + GREAT_LINGER.moon,
          tick: () => {
            const hurt = n++ % 2 === 0;
            for (const [id] of this.enemies.near(to.x, to.y + 1.5, to.z, r)) {
              this.enemies.pull(id, to.x, to.z);
              if (hurt) this.enemies.hit(id, sid, to.x, to.z, 5 * k, 6 * k);
            }
          },
          end: () => {
            this.climax(sid, skill, to, r, k);
            this.strikeAll(sid, to.x, to.y + 1.5, to.z, r, 60 * k, 75 * k, { heavy: true });
            this.host.state.players.forEach((ally) => {
              if (ally.downTime <= 0 && Math.hypot(ally.x - to.x, ally.y - to.y, ally.z - to.z) <= r + 2) ally.hp = Math.min(ally.maxHp, ally.hp + 25 * k);
            });
          },
        });
      },
    });
  }
}
