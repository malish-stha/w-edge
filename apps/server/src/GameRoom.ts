import { Room, ServerError, type AuthContext, type Client } from "colyseus";
import {
  Buttons, CLASSES, CLASS_ARTS, COLOSSUS, DOWN_SECONDS, HP_REGEN, HP_REGEN_DELAY, LEVEL_XP, MANTLES, MAX_LEVEL, Mode, PATCH_RATE, TICK_RATE, UNLOCK_LEVELS,
  canEmote, createMoveState, createStepEvents, defaultMantlePathFor, defaultTechniqueFor, endsEmote, gearDef, levelForXp, pathsForMantle, startEmote, stepMovement, techniquesForClass,
  type Fx, type PingKind, type PingMessage, type World,
} from "@worlds-edge/shared";
import { authConfig, verifySession } from "./auth.ts";
import { Combat } from "./combat.ts";
import type { Store, StoredCharacter, StoredGear } from "./db.ts";
import { Enemies, type Host, type Spawn } from "./enemies.ts";
import { Outfits } from "./gear.ts";
import { Parties } from "./parties.ts";
import { carried, heldPlaces, onlineCharacters } from "./presence.ts";
import { MoveInput, Player, WorldState } from "./schema.ts";

const AUTOSAVE_MS = 20_000;
const RECONNECT_SECONDS = 20;
/** Seconds between one emote and the next. */
const EMOTE_WAIT = 0.4;
/** How long someone taking over their held place has to arrive before their party lets go of them. */
const TAKEOVER_SECONDS = 15;

let store: Store;
export function useStore(s: Store) { store = s; }

export interface JoinAuth { accountId: number; character: StoredCharacter; gear: StoredGear }

/** Server-only facts about a connected player. */
export interface Meta {
  characterId: number; lastHurt: number;
  /** When their emote began, and when it is over. */
  emoteAt: number; emoteUntil: number;
  /** A test character (see dev:kit), and whether its powers come straight back. */
  tester: boolean; tireless: boolean;
  /** Practice hits for a test character: seconds to the next one, or -1 when off. */
  spar: number;
}
/** A tireless test character still waits this long, so each use reads as its own. */
const TIRELESS_COOLDOWN = 0.5, TIRELESS_CHARGE_SECONDS = 2;
/** Practice hits: how often, how long the warning ring shows first, and how much they hurt. */
const SPAR_EVERY = 3, SPAR_WARNING = 0.8, SPAR_DAMAGE = 5;

/**
 * Everything the overworld and the dungeon share: sign-in on join, the input
 * loop (one input == one fixed step of the shared movement code), combat,
 * damage, XP, revives, parties and saving.
 */
export abstract class GameRoom extends Room<{ state: WorldState; input: MoveInput }> implements Host {
  inputs = this.defineInput(MoveInput, { bufferMaxSize: 32 });
  abstract readonly world: World;
  protected meta = new Map<string, Meta>();
  protected enemies!: Enemies;
  protected combat!: Combat;
  protected outfits = new Outfits({
    store: () => store,
    send: (sid, type, payload) => this.clientOf(sid)?.send(type, payload),
    notify: (sid, text) => this.notify(sid, text),
    player: (sid) => this.state.players.get(sid),
    inWorld: () => this.roomName === "world",
  });
  /** How long a downed player waits before recovering on their own. */
  protected downSeconds = DOWN_SECONDS;
  private pendingFx: Fx[] = [];
  /** When each downed player was last being revived (server seconds). */
  private lastRevived = new Map<string, number>();
  private unsubscribeParty?: () => void;
  /** Dropped players whose place is being given up, and who to tell once they're gone. */
  private givingUp = new Map<string, () => void>();

  /** Check the session token and that the character belongs to the account. */
  async onAuth(_client: Client, options: { characterId?: unknown }, context: AuthContext): Promise<JoinAuth> {
    const accountId = await verifySession(context.token);
    if (!accountId) throw new ServerError(401, "Please sign in again.");
    const characterId = Number(options?.characterId);
    if (!Number.isInteger(characterId)) throw new ServerError(400, "Choose a character.");
    let character = await store.getCharacter(characterId, accountId);
    if (!character) throw new ServerError(404, "Character not found.");
    this.checkJoin(character);
    // Back after a refresh: take over the place held for the old connection, then read what it saved.
    const giveUp = heldPlaces.get(characterId);
    if (giveUp) {
      await giveUp();
      character = await store.getCharacter(characterId, accountId);
      if (!character) throw new ServerError(404, "Character not found.");
    }
    if (onlineCharacters.has(characterId)) throw new ServerError(409, "That character is already in the world.");
    return { accountId, character, gear: await store.getGear(characterId) };
  }

  /** Room-specific join rules (throw a ServerError to refuse). */
  protected checkJoin(_character: StoredCharacter) { }
  /** E pressed (not held). */
  protected onInteract(_sid: string, _p: Player) { }
  /** Per-tick encounter logic. */
  protected tick(_dt: number) { }
  /** Where a character's position is saved from. */
  protected savedPosition(p: Player) { return { x: p.safeX, y: p.safeY, z: p.safeZ }; }
  /** Where a joining character appears. */
  protected spawnPoint(c: StoredCharacter) {
    return c.position ?? { x: this.world.spawn.x + (Math.random() - 0.5) * 8, y: this.world.spawn.y, z: this.world.spawn.z + (Math.random() - 0.5) * 8 };
  }

  protected setup(spawns: Spawn[]) {
    this.state = new WorldState();
    // Schema fields start undefined: give the encounter real defaults.
    Object.assign(this.state.boss, {
      phase: 0, hp: 0, maxHp: 0, armour: 0, maxArmour: 0, exposed: 0, anchorsLeft: 0,
      wave: -1, waveDirX: 0, waveDirZ: 1, slamX: 0, slamZ: 0, slamT: -1, sweepT: -1, objective: "", elapsed: 0,
    });
    this.patchRate = 1000 / PATCH_RATE;
    this.enemies = new Enemies(this, spawns);
    this.combat = new Combat(this, this.enemies);
    const ev = createStepEvents();

    this.setFixedTimestep((ctx) => {
      this.state.players.forEach((player, sid) => {
        for (const input of this.inputs.get(sid)) {
          const wasDown = player.downTime > 0;
          if (player.emote && endsEmote(input)) player.emote = "";
          stepMovement(player, input, ctx.dt, this.world, ev);
          if (ev.teleportedFrom) {
            const [fx, fy, fz] = ev.teleportedFrom;
            this.fx({
              t: "teleport", id: sid,
              from: [Math.round(fx * 10) / 10, Math.round(fy * 10) / 10, Math.round(fz * 10) / 10],
              to: [Math.round(player.x * 10) / 10, Math.round(player.y * 10) / 10, Math.round(player.z * 10) / 10],
              mantle: player.mantle,
            });
          }
          if (wasDown && player.downTime === 0) { player.hp = player.maxHp; player.reviveProgress = 0; }
          this.combat.step(sid, player, ctx.dt);
          this.combat.resolve(sid, player, ev, input.yaw, input.pitch);
          if (ev.ability1 && !this.combat.ability(sid, player) && !player.mantleAwakened) {
            this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
          }
          if (ev.ability2 && !this.combat.ability2(sid, player) && !player.mantleAwakened) {
            this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
          }
          if (ev.ability3 && !this.combat.explore(sid, player, input.yaw) && !player.mantleAwakened) {
            this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
          }
          if (ev.ability4) {
            const res = this.combat.ultimate(sid, player);
            if (res === "dormant") this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
            else if (res === "charge") this.notify(sid, `Ultimate needs 100% charge (${Math.floor(player.ultCharge)}%).`);
          }
          if (ev.ability5 && !this.combat.ability5(sid, player) && !player.mantleAwakened) {
            this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
          }
          this.combat.great(sid, player, ev.greatHeld);
          if (ev.art && !this.combat.art(sid, player, ev.art) && !player.mantleAwakened && ev.art !== 3) {
            this.notify(sid, "Your mantle is still dormant. Awaken it at the training-yard shrine (E).");
          }
          if (ev.interact) this.onInteract(sid, player);
          if ((input.buttons & Buttons.InteractHeld) !== 0) this.revive(sid, player, ctx.dt);
        }
        player.abilityCooldown = Math.max(0, player.abilityCooldown - ctx.dt);
        player.ability2Cooldown = Math.max(0, player.ability2Cooldown - ctx.dt);
        player.exploreCooldown = Math.max(0, player.exploreCooldown - ctx.dt);
        player.ability5Cooldown = Math.max(0, player.ability5Cooldown - ctx.dt);
        player.greatCooldown = Math.max(0, player.greatCooldown - ctx.dt);
        player.art1Cooldown = Math.max(0, player.art1Cooldown - ctx.dt);
        player.art2Cooldown = Math.max(0, player.art2Cooldown - ctx.dt);
        player.art3Cooldown = Math.max(0, player.art3Cooldown - ctx.dt);
        const meta = this.meta.get(sid);
        if (player.emote && (!canEmote(player) || this.now() > (meta?.emoteUntil ?? 0))) player.emote = "";
        if (meta?.tireless && authConfig.devLogin) {
          player.abilityCooldown = Math.min(player.abilityCooldown, TIRELESS_COOLDOWN);
          player.ability2Cooldown = Math.min(player.ability2Cooldown, TIRELESS_COOLDOWN);
          player.exploreCooldown = Math.min(player.exploreCooldown, TIRELESS_COOLDOWN);
          player.ability5Cooldown = Math.min(player.ability5Cooldown, TIRELESS_COOLDOWN);
          player.greatCooldown = Math.min(player.greatCooldown, TIRELESS_COOLDOWN);
          player.art1Cooldown = Math.min(player.art1Cooldown, TIRELESS_COOLDOWN);
          player.art2Cooldown = Math.min(player.art2Cooldown, TIRELESS_COOLDOWN);
          player.art3Cooldown = Math.min(player.art3Cooldown, TIRELESS_COOLDOWN);
          player.classCooldown = Math.min(player.classCooldown, TIRELESS_COOLDOWN);
          if (player.mantleAwakened) player.ultCharge = Math.min(100, player.ultCharge + (100 * ctx.dt) / TIRELESS_CHARGE_SECONDS);
        }
        if (meta && meta.spar >= 0 && authConfig.devLogin && player.downTime === 0) {
          const before = meta.spar;
          meta.spar -= ctx.dt;
          if (before >= SPAR_WARNING && meta.spar < SPAR_WARNING) this.fx({ t: "ring", x: player.x, y: player.y, z: player.z, r: 2.5, kind: "telegraph" });
          if (meta.spar < 0) { meta.spar = SPAR_EVERY; this.damagePlayer(sid, SPAR_DAMAGE, 0, 0, 0); }
        }
        if (meta && player.downTime === 0 && player.hp < player.maxHp && this.now() - meta.lastHurt > HP_REGEN_DELAY) {
          player.hp = Math.min(player.maxHp, player.hp + HP_REGEN * ctx.dt);
        }
      });
      // A revive only progresses while someone keeps holding E next to the downed player
      // (a short grace period absorbs network jitter between their inputs).
      const now = this.now();
      this.state.players.forEach((p, sid) => {
        if (p.reviveProgress > 0 && now - (this.lastRevived.get(sid) ?? 0) > 0.3) p.reviveProgress = 0;
      });
      this.tick(ctx.dt);
      this.enemies.update(ctx.dt);
      this.combat.settle();
      if (this.pendingFx.length) {
        this.broadcast("fx", this.pendingFx);
        this.pendingFx = [];
      }
    }, TICK_RATE);

    this.clock.setInterval(() => { void this.saveAll(); }, AUTOSAVE_MS);
    this.registerPartyMessages();
    this.registerGearMessages();
    this.onMessage("emote", (client, msg: { id?: unknown }) => {
      const p = this.state.players.get(client.sessionId), meta = this.meta.get(client.sessionId), now = this.now();
      if (!p || !meta || now - meta.emoteAt < EMOTE_WAIT) return;
      const lasts = startEmote(p, msg?.id);
      if (lasts !== null) { meta.emoteAt = now; meta.emoteUntil = now + lasts; }
    });
    this.registerDevMessages();
  }

  // --- Host interface used by enemies and combat ---------------------------------

  now() { return this.clock.currentTime / 1000; }
  fx(e: Fx) { this.pendingFx.push(e); }

  damagePlayer(sid: string, amount: number, knockX: number, knockZ: number, power: number) {
    const p = this.state.players.get(sid);
    const meta = this.meta.get(sid);
    if (!p || !meta || p.downTime > 0) return;
    if (this.combat.interceptDamage(sid, p)) return;
    meta.lastHurt = this.now();
    p.emote = "";
    amount = Math.max(1, Math.round(this.combat.soften(sid, p, amount * this.gear(sid).taken)));
    p.hp = Math.max(0, p.hp - amount);
    p.vx += knockX * power; p.vz += knockZ * power; p.vy = Math.max(p.vy, 5);
    if (p.mode === Mode.Ground) p.mode = Mode.Air;
    this.fx({ t: "hurt", id: sid, n: amount });
    if (p.hp === 0 && !this.combat.standFast(sid, p)) {
      p.downTime = this.downSeconds;
      p.vx = 0; p.vz = 0;
      this.fx({ t: "down", id: sid });
      this.notify(sid, `You're down. A teammate can revive you (hold E), or you'll recover in ${this.downSeconds} seconds.`);
    }
  }

  gear(sid: string) { return this.outfits.stats(sid); }

  slain(sid: string, kind: string, x: number, y: number, z: number) {
    const p = this.state.players.get(sid);
    if (p) this.combat.onSlain(sid, p);
    this.outfits.kill(sid, kind, { x, y, z });
  }

  guardBroken(sid: string) {
    const p = this.state.players.get(sid);
    if (p) this.combat.onGuardBroken(sid, p);
  }

  awardXp(sid: string, amount: number) {
    const p = this.state.players.get(sid);
    if (!p || amount <= 0) return;
    this.setXp(sid, p, Math.min(65535, p.xp + amount));
  }

  protected setXp(sid: string, p: Player, xp: number) {
    const before = p.level;
    p.xp = xp;
    p.level = levelForXp(p.xp);
    if (p.level > before) {
      const m = this.meta.get(sid);
      if (m) Parties.updateLevel(m.characterId, p.level);
      this.fx({ t: "level", id: sid, level: p.level });
      const unlocks: string[] = [];
      if (before < UNLOCK_LEVELS.boostDive && p.level >= UNLOCK_LEVELS.boostDive) unlocks.push("Boost & Dive (Shift)");
      if (before < UNLOCK_LEVELS.technique && p.level >= UNLOCK_LEVELS.technique) unlocks.push("Signature Techniques (K)");
      if (before < UNLOCK_LEVELS.thirdSkill && p.level >= UNLOCK_LEVELS.thirdSkill) unlocks.push("Third Mantle Skill (F)");
      if (before < UNLOCK_LEVELS.secondSkill && p.level >= UNLOCK_LEVELS.secondSkill) unlocks.push("Second Mantle Skill (2)");
      if (before < UNLOCK_LEVELS.classArt && p.level >= UNLOCK_LEVELS.classArt) unlocks.push(`${CLASS_ARTS[p.classId]?.name ?? "Class Art"} (B)`);
      if (before < UNLOCK_LEVELS.upgradePath && p.level >= UNLOCK_LEVELS.upgradePath) unlocks.push("Mantle Upgrade Paths (K) & Drowned Colossus gate");
      if (before < UNLOCK_LEVELS.great && p.level >= UNLOCK_LEVELS.great) unlocks.push("Great Power (hold R)");
      if (before < UNLOCK_LEVELS.arts && p.level >= UNLOCK_LEVELS.arts) unlocks.push("Forbidden Arts (Z, X)");
      this.notify(sid, unlocks.length
        ? `Level ${p.level}${p.level >= MAX_LEVEL ? " (max)" : ""}! Unlocked: ${unlocks.join(", ")}.`
        : `Level ${p.level}!`);
      void this.save(sid);
    }
  }

  notify(sid: string, text: string) {
    this.clientOf(sid)?.send("notice", text);
  }

  protected clientOf(sid: string) {
    return this.clients.find((c) => c.sessionId === sid);
  }

  protected sessionOfCharacter(characterId: number): string | null {
    for (const [sid, m] of this.meta) if (m.characterId === characterId) return sid;
    return null;
  }

  // --- Revives ------------------------------------------------------------------------

  private revive(sid: string, p: Player, dt: number) {
    if (p.downTime > 0) return;
    let target: { sid: string; p: Player; d: number } | null = null;
    this.state.players.forEach((other, osid) => {
      if (osid === sid || other.downTime <= 0) return;
      const d = Math.hypot(other.x - p.x, other.y - p.y, other.z - p.z);
      if (d <= COLOSSUS.reviveRange && (!target || d < target.d)) target = { sid: osid, p: other, d };
    });
    const t = target as { sid: string; p: Player } | null;
    if (!t) return;
    this.lastRevived.set(t.sid, this.now());
    t.p.reviveProgress = Math.min(1, t.p.reviveProgress + (dt / COLOSSUS.reviveSeconds) * (this.gear(sid).charm === "revivers-knot" ? 1.8 : 1));
    if (t.p.reviveProgress >= 1) {
      t.p.downTime = 0;
      t.p.reviveProgress = 0;
      t.p.hp = Math.ceil(t.p.maxHp / 2);
      p.ultCharge = Math.min(100, p.ultCharge + 20);
      this.fx({ t: "ring", x: t.p.x, y: t.p.y, z: t.p.z, r: 3, kind: "revive" });
      this.notify(t.sid, `${p.name} revived you.`);
      this.notify(sid, `You revived ${t.p.name}.`);
    }
  }

  // --- Parties --------------------------------------------------------------------------

  private registerPartyMessages() {
    Parties.registerRoom(this.roomId, (sid, type, payload) => this.clientOf(sid)?.send(type, payload));
    this.unsubscribeParty = Parties.subscribe((affected) => this.refreshParty(affected));

    this.onMessage("party:invite", (client, msg: { sessionId?: string; characterId?: number; name?: string }) => {
      const from = this.meta.get(client.sessionId);
      if (!from) return;
      let toId: number | null = null;
      if (typeof msg?.characterId === "number") toId = msg.characterId;
      else if (msg?.sessionId) toId = this.meta.get(msg.sessionId)?.characterId ?? null;
      else if (typeof msg?.name === "string") toId = Parties.findByName(msg.name);
      if (!toId) { this.notify(client.sessionId, "That player isn't online right now."); return; }
      const error = Parties.invite(from.characterId, toId);
      if (error) { this.notify(client.sessionId, error); return; }
      Parties.sendTo(toId, "party:invite", { from: Parties.nameOf(from.characterId) });
      this.notify(client.sessionId, `Invitation sent to ${Parties.nameOf(toId)}.`);
    });
    this.onMessage("party:online", (client) => {
      const me = this.meta.get(client.sessionId);
      if (me) client.send("party:online", Parties.onlinePlayers(me.characterId));
    });
    this.onMessage("party:accept", (client) => {
      const me = this.meta.get(client.sessionId);
      if (!me) return;
      const error = Parties.accept(me.characterId);
      if (error) { this.notify(client.sessionId, error); return; }
      for (const id of Parties.members(me.characterId)) {
        Parties.sendTo(id, "notice", id === me.characterId ? "You joined the party." : `${Parties.nameOf(me.characterId)} joined the party.`);
      }
    });
    this.onMessage("party:decline", (client) => {
      const me = this.meta.get(client.sessionId);
      if (me) Parties.decline(me.characterId);
    });
    this.onMessage("party:leave", (client) => {
      const me = this.meta.get(client.sessionId);
      if (!me) return;
      const others = Parties.members(me.characterId).filter((id) => id !== me.characterId);
      Parties.leave(me.characterId);
      this.notify(client.sessionId, "You left the party.");
      for (const id of others) {
        Parties.sendTo(id, "notice", `${Parties.nameOf(me.characterId)} left the party.`);
      }
    });
    this.onMessage("party:promote", (client, msg: { characterId?: number }) => {
      const me = this.meta.get(client.sessionId);
      if (!me || typeof msg?.characterId !== "number") return;
      const error = Parties.promote(me.characterId, msg.characterId);
      if (error) { this.notify(client.sessionId, error); return; }
      const newName = Parties.nameOf(msg.characterId);
      for (const id of Parties.members(me.characterId)) {
        Parties.sendTo(id, "notice", `${newName} is now the party leader.`);
      }
    });
    this.onMessage("party:join-leader", (client) => {
      const me = this.meta.get(client.sessionId);
      if (!me || this.roomName !== "world") return;
      const loc = Parties.leaderLocation(me.characterId);
      if (!loc || loc.roomId === this.roomId || loc.roomName !== "world") {
        this.notify(client.sessionId, "Your leader isn't in another world copy right now.");
        return;
      }
      Parties.markTransfer([me.characterId]);
      client.send("transfer", { roomId: loc.roomId, kind: "world" });
    });
    this.onMessage("party:rally", (client, msg: { x?: number; y?: number; z?: number; clear?: boolean }) => {
      const me = this.meta.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!me || !p) return;
      const rally = msg?.clear ? null : {
        x: Math.round((Number.isFinite(msg?.x) ? msg.x! : p.x) * 10) / 10,
        y: Math.round((Number.isFinite(msg?.y) ? msg.y! : p.y) * 10) / 10,
        z: Math.round((Number.isFinite(msg?.z) ? msg.z! : p.z) * 10) / 10,
      };
      const error = Parties.setRally(me.characterId, rally);
      if (error) { this.notify(client.sessionId, error); return; }
      for (const id of Parties.members(me.characterId)) {
        Parties.sendTo(id, "notice", rally ? `${p.name} set a rally point.` : `${p.name} cleared the rally point.`);
      }
    });
    this.onMessage("party:target", (client, msg: { targetId?: string | null }) => {
      const me = this.meta.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!me || !p) return;
      const targetId = typeof msg?.targetId === "string" && msg.targetId ? msg.targetId : null;
      const error = Parties.setTarget(me.characterId, targetId);
      if (error) { this.notify(client.sessionId, error); return; }
      const e = targetId ? this.state.enemies.get(targetId) : undefined;
      if (e) {
        const ping: PingMessage = { id: `t-${Date.now()}`, from: p.name, kind: "target", x: e.x, y: e.y, z: e.z, targetId: targetId! };
        for (const id of Parties.members(me.characterId)) {
          const msid = this.sessionOfCharacter(id);
          if (msid) this.clientOf(msid)?.send("ping", ping);
        }
      }
    });
    this.onMessage("ping", (client, msg: { kind?: PingKind; x?: number; y?: number; z?: number; targetId?: string }) => {
      const me = this.meta.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!me || !p || ![msg?.x, msg?.y, msg?.z].every(Number.isFinite)) return;
      const kind: PingKind = msg.kind === "weak" || msg.kind === "revive" || msg.kind === "target" || msg.kind === "rally" ? msg.kind : "ping";
      if (kind === "rally" && Parties.isLeader(me.characterId) && Parties.partyId(me.characterId)) {
        Parties.setRally(me.characterId, { x: msg.x!, y: msg.y!, z: msg.z! });
      }
      if ((kind === "target" || kind === "weak") && msg.targetId && Parties.isLeader(me.characterId) && Parties.partyId(me.characterId)) {
        Parties.setTarget(me.characterId, msg.targetId);
      }
      const ping: PingMessage = {
        id: `${client.sessionId}-${Date.now()}`,
        from: p.name,
        kind,
        x: Math.round(msg.x! * 10) / 10,
        y: Math.round(msg.y! * 10) / 10,
        z: Math.round(msg.z! * 10) / 10,
        targetId: typeof msg.targetId === "string" ? msg.targetId : undefined,
      };
      const recipients = Parties.members(me.characterId);
      for (const id of recipients) {
        const msid = this.sessionOfCharacter(id);
        if (msid) this.clientOf(msid)?.send("ping", ping);
      }
    });
  }

  /** Push the roster to party members in this room and update their party ids. */
  private refreshParty(affected: number[]) {
    for (const id of affected) {
      const sid = this.sessionOfCharacter(id);
      if (!sid) continue;
      const p = this.state.players.get(sid);
      if (p) p.party = Parties.partyId(id);
      this.clientOf(sid)?.send("party", Parties.roster(id));
    }
  }

  private registerGearMessages() {
    this.onMessage("gear:get", (client) => this.outfits.show(client.sessionId));
    this.onMessage("gear:equip", (client, msg: { slot?: unknown; id?: unknown }) => this.outfits.equip(client.sessionId, msg?.slot, msg?.id));
    this.onMessage("gear:temper", (client, msg: { id?: unknown }) => this.outfits.temper(client.sessionId, msg?.id));
    this.onMessage("gear:buy", (client, msg: { id?: unknown }) => this.outfits.buy(client.sessionId, msg?.id));
    // Test accounts only: currency, or an item at a given quality and level.
    this.onMessage("dev:loot", (client, msg: { marks?: number; tokens?: number; id?: string; quality?: number; level?: number }) => {
      if (!authConfig.devLogin) return;
      const n = (v: unknown, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number(v)) || 0));
      const item = typeof msg?.id === "string" && gearDef(msg.id) ? { id: msg.id, quality: n(msg.quality, 1, 4), level: n(msg.level, 1, 6) } : null;
      this.outfits.grant(client.sessionId, n(msg?.marks, 0, 9999), n(msg?.tokens, 0, 99), item);
    });
  }

  private registerDevMessages() {
    // Test accounts only: jump to a spot, or gain XP (for playtests and automated checks).
    this.onMessage("dev:teleport", (client, msg: { x: number; y: number; z: number }) => {
      if (!authConfig.devLogin) return;
      const p = this.state.players.get(client.sessionId);
      if (!p || ![msg?.x, msg?.y, msg?.z].every(Number.isFinite)) return;
      p.x = msg.x; p.y = msg.y; p.z = msg.z; p.vx = p.vy = p.vz = 0; p.mode = Mode.Air;
    });
    this.onMessage("dev:xp", (client, msg: { amount: number }) => {
      if (!authConfig.devLogin) return;
      const p = this.state.players.get(client.sessionId);
      if (p && Number.isFinite(msg?.amount)) this.awardXp(client.sessionId, Math.max(0, Math.min(5000, msg.amount)));
    });
    this.onMessage("dev:charge", (client) => {
      const p = this.state.players.get(client.sessionId);
      if (authConfig.devLogin && p) p.ultCharge = 100;
    });
    // Turn a character into a test character (unlock), then switch its class, mantle, technique and path at will.
    this.onMessage("dev:kit", (client, msg: { unlock?: boolean; classId?: string; mantle?: string; technique?: string; mantlePath?: string; tireless?: boolean; spar?: boolean }) => {
      const sid = client.sessionId, p = this.state.players.get(sid), meta = this.meta.get(sid);
      if (!authConfig.devLogin || !p || !meta || !msg) return;
      if (msg.unlock === true) {
        meta.tester = meta.tireless = true;
        p.mantleAwakened = 1;
        p.xp = Math.max(p.xp, LEVEL_XP[MAX_LEVEL - 1]);
        p.level = levelForXp(p.xp);
      }
      if (!meta.tester) return;
      if (typeof msg.tireless === "boolean") meta.tireless = msg.tireless;
      if (typeof msg.spar === "boolean") meta.spar = msg.spar ? SPAR_EVERY : -1;
      const classId = CLASSES.find((c) => c.id === msg.classId)?.id ?? p.classId, mantle = MANTLES.find((m) => m.id === msg.mantle)?.id ?? p.mantle;
      if (msg.unlock === true || classId !== p.classId || mantle !== p.mantle) {
        this.combat.forget(sid); // nothing half-finished carries over
        p.guarding = p.classCharge = p.classCooldown = p.giant = 0;
        if (classId !== p.classId) p.technique = defaultTechniqueFor(classId);
        if (mantle !== p.mantle) p.mantlePath = defaultMantlePathFor(mantle);
        p.classId = classId;
        p.mantle = mantle;
        this.outfits.outfit(sid, classId);
      }
      if (techniquesForClass(classId).some((t) => t.id === msg.technique)) p.technique = msg.technique!;
      if (pathsForMantle(mantle).some((m) => m.id === msg.mantlePath)) p.mantlePath = msg.mantlePath!;
      void store.saveTester(meta.characterId, p.classId, p.mantle).catch((err) => console.error("Could not save the test character:", err));
      void this.save(sid);
      Parties.updateLevel(meta.characterId, p.level);
    });
    this.onMessage("dev:down", (client) => {
      if (authConfig.devLogin) this.damagePlayer(client.sessionId, 9999, 0, 0, 0);
    });
    this.onMessage("dev:boss", (client, msg: { hp?: number }) => {
      if (!authConfig.devLogin) return;
      this.devBoss(client.sessionId, msg);
    });
    this.onMessage("technique:set", (client, msg: { id?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || typeof msg?.id !== "string") return;
      if (p.level < UNLOCK_LEVELS.technique) {
        this.notify(client.sessionId, `Reach level ${UNLOCK_LEVELS.technique} to equip signature techniques.`);
        return;
      }
      if (this.roomName !== "world") {
        this.notify(client.sessionId, "Swap your signature technique outside the dungeon.");
        return;
      }
      const valid = techniquesForClass(p.classId).find((t) => t.id === msg.id);
      if (!valid) return;
      p.technique = valid.id;
      void this.save(client.sessionId);
    });
    this.onMessage("mantle-path:set", (client, msg: { id?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || typeof msg?.id !== "string") return;
      if (p.level < UNLOCK_LEVELS.upgradePath) {
        this.notify(client.sessionId, `Reach level ${UNLOCK_LEVELS.upgradePath} to choose a mantle upgrade path.`);
        return;
      }
      if (this.roomName !== "world") {
        this.notify(client.sessionId, "Swap your mantle upgrade path outside the dungeon.");
        return;
      }
      const valid = pathsForMantle(p.mantle).find((m) => m.id === msg.id);
      if (!valid) return;
      p.mantlePath = valid.id;
      void this.save(client.sessionId);
    });
  }

  /** Test accounts only: adjust the encounter (dungeon overrides). */
  protected devBoss(_sid: string, _msg: { hp?: number }) { }

  // --- Joining, leaving, saving -------------------------------------------------------

  onJoin(client: Client) {
    const { character, gear } = client.auth as JoinAuth;
    // Two sign-ins at the same moment both pass the check in onAuth; only the first gets in.
    if (onlineCharacters.has(character.id)) throw new ServerError(409, "That character is already in the world.");
    onlineCharacters.add(character.id);
    this.meta.set(client.sessionId, { characterId: character.id, lastHurt: -100, emoteAt: -100, emoteUntil: 0, tester: character.tester, tireless: character.tester, spar: -1 });

    const player = new Player();
    const spawn = this.spawnPoint(character);
    Object.assign(player, createMoveState({ x: spawn.x, y: spawn.y + 0.5, z: spawn.z }));
    player.name = character.name;
    player.classId = character.classId;
    player.origin = character.origin;
    player.mantle = character.mantle;
    player.skin = character.appearance.skin;
    player.hair = character.appearance.hair;
    player.outfit = character.appearance.outfit;
    player.xp = character.xp;
    player.level = levelForXp(character.xp);
    player.mantleAwakened = character.mantleAwakened ? 1 : 0;
    player.technique = character.technique || defaultTechniqueFor(character.classId);
    player.mantlePath = character.mantlePath || defaultMantlePathFor(character.mantle);
    player.questStep = character.questStep ?? 0;
    player.guarding = 0;
    player.classCharge = 0;
    player.classCooldown = 0;
    player.abilityCooldown = 0;
    player.ability2Cooldown = 0;
    player.exploreCooldown = 0;
    player.ability5Cooldown = 0;
    player.greatCooldown = 0;
    player.art1Cooldown = 0;
    player.art2Cooldown = 0;
    player.art3Cooldown = 0;
    player.ultCharge = 0;
    player.giant = 0;
    // Schema fields start undefined: give every server-owned number a real value.
    player.reviveProgress = 0;
    player.emote = "";
    player.emoteCount = 0;
    player.away = 0;
    player.party = Parties.partyId(character.id);
    this.outfits.join(client.sessionId, player, character.id, gear); // sets health from armour
    const before = carried.get(character.id);
    if (before) {
      carried.delete(character.id);
      Object.assign(player, before, { hp: Math.min(before.hp, player.maxHp) });
      this.meta.get(client.sessionId)!.lastHurt = this.now();
    }
    this.state.players.set(client.sessionId, player);
    Parties.arrive(character.id, character.name, { roomId: this.roomId, sessionId: client.sessionId, roomName: this.roomName, level: player.level });
    this.refreshParty([character.id]);
    console.log(`[${this.roomName} ${this.roomId}] ${player.name} joined (${this.clients.length}/${this.maxClients})`);
  }

  /** Connection lost without leaving: hold their place briefly so they can reconnect. */
  async onDrop(client: Client) {
    const sid = client.sessionId, player = this.state.players.get(sid), meta = this.meta.get(sid);
    if (!player || !meta) return; // never got in
    player.away = 1;
    const place = this.allowReconnection(client, RECONNECT_SECONDS);
    place.catch(() => { }); // running out is normal; onLeave follows
    let gone: Promise<void> | undefined;
    heldPlaces.set(meta.characterId, () => gone ??= new Promise((done) => {
      this.givingUp.set(sid, done);
      if ("reject" in place) place.reject(false); // otherwise they never finished joining, and onLeave is already on its way
    }));
    await this.save(sid);
  }

  onReconnect(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) player.away = 0;
    const meta = this.meta.get(client.sessionId);
    if (meta) heldPlaces.delete(meta.characterId);
    console.log(`[${this.roomName} ${this.roomId}] ${player?.name ?? client.sessionId} reconnected`);
  }

  async onLeave(client: Client) {
    const done = this.givingUp.get(client.sessionId);
    this.givingUp.delete(client.sessionId);
    await this.save(client.sessionId);
    await this.outfits.leave(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    this.state.players.delete(client.sessionId);
    const meta = this.meta.get(client.sessionId);
    this.meta.delete(client.sessionId);
    this.combat.forget(client.sessionId);
    if (meta) {
      const id = meta.characterId;
      if (done && player) {
        const { hp, downTime, ultCharge, abilityCooldown, ability2Cooldown, exploreCooldown, ability5Cooldown, greatCooldown, art1Cooldown, art2Cooldown, art3Cooldown, classCooldown } = player;
        carried.set(id, { hp, downTime, ultCharge, abilityCooldown, ability2Cooldown, exploreCooldown, ability5Cooldown, greatCooldown, art1Cooldown, art2Cooldown, art3Cooldown, classCooldown });
        // Coming straight back, so they keep their party, unless they never arrive.
        Parties.markTransfer([id]);
        setTimeout(() => { Parties.giveUpOn(id); if (!onlineCharacters.has(id)) carried.delete(id); }, TAKEOVER_SECONDS * 1000);
      }
      heldPlaces.delete(id);
      onlineCharacters.delete(id);
      Parties.depart(id);
    }
    done?.();
    console.log(`[${this.roomName} ${this.roomId}] ${player?.name ?? client.sessionId} left`);
  }

  async onDispose() {
    Parties.unregisterRoom(this.roomId);
    this.unsubscribeParty?.();
    await this.saveAll();
  }

  protected async save(sessionId: string) {
    const meta = this.meta.get(sessionId);
    const p = this.state.players.get(sessionId);
    if (!meta || !p) return;
    try {
      const pos = this.savedPosition(p);
      await store.saveProgress(meta.characterId, { ...pos, xp: p.xp, level: p.level, mantleAwakened: p.mantleAwakened === 1, technique: p.technique, mantlePath: p.mantlePath, questStep: p.questStep });
    } catch (err) {
      console.error(`Could not save character ${meta.characterId}:`, err);
    }
  }

  protected async saveAll() {
    await Promise.all([...this.meta.keys()].map((sid) => this.save(sid)));
  }
}
