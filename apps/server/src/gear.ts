import {
  GEAR, GEAR_SLOTS, WILD_GEAR_LEVEL, NO_GEAR, UNLOCK_LEVELS, atOutfitter, canUse, colossusItem, combine, gearDef, gearStats, rollClear, rollKill, tempering, tokenPrice,
  type GearSlot, type GearState, type GearStats, type LootMessage, type OwnedGear,
} from "@worlds-edge/shared";
import type { Store, StoredGear } from "./db.ts";
import type { Player } from "./schema.ts";

interface Owner {
  characterId: number;
  classId: string;
  gear: StoredGear;
  stats: GearStats;
  /** Kills since the last item. */
  dry: number;
  /** Changes run one after another, so each one sees the result of the last. */
  queue: Promise<void>;
}

export interface GearHost {
  store(): Store;
  send(sid: string, type: string, payload: unknown): void;
  notify(sid: string, text: string): void;
  player(sid: string): Player | undefined;
  /** Gear can only be swapped, tempered and bought in the open world. */
  inWorld(): boolean;
}

/**
 * What each connected player owns and wears. The database is written first and
 * the player told second, so nothing is ever shown that could be lost.
 */
export class Outfits {
  private owners = new Map<string, Owner>();

  constructor(private host: GearHost) { }

  join(sid: string, p: Player, characterId: number, gear: StoredGear) {
    this.owners.set(sid, { characterId, classId: p.classId, gear, stats: gearStats(gear), dry: 0, queue: Promise.resolve() });
    p.maxHp = this.stats(sid).maxHp;
    p.hp = p.maxHp;
  }

  /** Wait for anything still being written, then let go. */
  async leave(sid: string) {
    await this.owners.get(sid)?.queue;
    this.owners.delete(sid);
  }

  stats(sid: string): GearStats { return this.owners.get(sid)?.stats ?? NO_GEAR; }

  /** Send a player everything they own. */
  show(sid: string) {
    const o = this.owners.get(sid);
    if (!o) return;
    const { marks, tokens, equipped, items } = o.gear;
    this.host.send(sid, "gear", { marks, tokens, equipped, items } satisfies GearState);
  }

  private change(sid: string, work: (o: Owner) => Promise<void>): Promise<void> {
    const o = this.owners.get(sid);
    if (!o) return Promise.resolve();
    o.queue = o.queue.then(() => work(o)).catch((err) => {
      console.error(`Gear change failed for character ${o.characterId}:`, err);
      this.host.notify(sid, "That didn't go through. Try again in a moment.");
    });
    return o.queue;
  }

  private refresh(sid: string, o: Owner) {
    o.stats = gearStats(o.gear);
    const p = this.host.player(sid);
    if (p) { p.maxHp = o.stats.maxHp; p.hp = Math.min(p.hp, p.maxHp); }
    this.show(sid);
  }

  /** Keep `item` in memory the way the database just did. */
  private keep(o: Owner, item: OwnedGear) {
    const i = o.gear.items.findIndex((g) => g.id === item.id);
    if (i < 0) o.gear.items.push(item); else o.gear.items[i] = item;
  }

  // --- Rewards -------------------------------------------------------------------

  kill(sid: string, kind: string, at: { x: number; y: number; z: number }) {
    void this.change(sid, async (o) => {
      const level = this.host.player(sid)?.level ?? 1;
      const roll = rollKill(kind, { classId: o.classId, level, items: o.gear.items, dry: o.dry });
      if (!roll.marks && !roll.item) return;
      const found = roll.item ? combine(o.gear.items, roll.item) : null;
      const marks = roll.marks + (found?.marks ?? 0);
      await this.host.store().grantLoot(o.characterId, marks, found && found.gained !== "spare" ? found.item : null);
      o.dry = found ? 0 : o.dry + 1;
      this.received(sid, o, marks, 0, roll.item, found, at);
    });
  }

  /** The Colossus's hoard. Returns the character's new XP, or null if this run was already rewarded. */
  async clear(sid: string, runId: string, xp: number, at: { x: number; y: number; z: number }): Promise<number | null> {
    let total: number | null = null;
    await this.change(sid, async (o) => {
      const level = this.host.player(sid)?.level ?? 1;
      const roll = rollClear({ classId: o.classId, level, items: o.gear.items, dry: o.dry }, o.gear.clears === 0);
      const found = combine(o.gear.items, roll.item);
      const marks = roll.marks + found.marks;
      total = await this.host.store().grantClear(runId, o.characterId, xp, { marks, tokens: roll.tokens, item: found.gained === "spare" ? null : found.item });
      if (total === null) return;
      o.gear.clears++;
      this.received(sid, o, marks, roll.tokens, roll.item, found, at);
    });
    return total;
  }

  private received(sid: string, o: Owner, marks: number, tokens: number, item: OwnedGear | null, found: ReturnType<typeof combine> | null, at: { x: number; y: number; z: number }) {
    o.gear.marks += marks;
    o.gear.tokens += tokens;
    if (found && found.gained !== "spare") this.keep(o, found.item);
    // A first weapon or armour goes straight on: there's nothing to weigh it against.
    const slot = item && gearDef(item.id)!.slot;
    let worn = false;
    if (slot && this.host.inWorld() && !o.gear.equipped[slot]) {
      o.gear.equipped[slot] = item.id;
      worn = true;
      void this.change(sid, () => this.host.store().saveEquipped(o.characterId, o.gear.equipped));
    }
    this.refresh(sid, o);
    this.host.send(sid, "loot", { ...at, marks, tokens, item: found?.item ?? null, gained: found?.gained ?? null, worn } satisfies LootMessage);
  }

  /** Test accounts only: hand over currency or an item. */
  grant(sid: string, marks: number, tokens: number, item: OwnedGear | null) {
    void this.change(sid, async (o) => {
      const found = item ? combine(o.gear.items, item) : null;
      const total = marks + (found?.marks ?? 0);
      await this.host.store().grantLoot(o.characterId, total, found?.item ?? null, tokens);
      const p = this.host.player(sid);
      this.received(sid, o, total, tokens, item, found, { x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0 });
    });
  }

  /** Test characters only: own everything at its best, and put on what suits `classId`. */
  outfit(sid: string, classId: string) {
    void this.change(sid, async (o) => {
      o.classId = classId;
      for (const def of GEAR) {
        const { item, gained } = combine(o.gear.items, def.source === "colossus" ? colossusItem(def) : { id: def.id, quality: 3, level: def.slot === "charm" ? 1 : WILD_GEAR_LEVEL });
        if (gained === "spare") continue;
        await this.host.store().grantLoot(o.characterId, 0, item);
        this.keep(o, item);
      }
      const equipped = { ...o.gear.equipped };
      for (const slot of ["weapon", "armour"] as const) {
        const worn = gearDef(equipped[slot]);
        if (!worn || !canUse(worn, classId)) equipped[slot] = GEAR.find((g) => g.slot === slot && g.source === "colossus" && canUse(g, classId))?.id ?? "";
      }
      const charm = gearDef(equipped.charm);
      if (charm && !canUse(charm, classId)) equipped.charm = "";
      await this.host.store().saveEquipped(o.characterId, equipped);
      o.gear.equipped = equipped;
      this.refresh(sid, o);
    });
  }

  // --- Choices ------------------------------------------------------------------------

  /** Wear an item, or take off whatever is in a slot. */
  equip(sid: string, slot: unknown, id: unknown) {
    if (!GEAR_SLOTS.includes(slot as GearSlot) || typeof id !== "string") return;
    if (!this.host.inWorld()) { this.host.notify(sid, "Change your gear outside the dungeon."); return; }
    void this.change(sid, async (o) => {
      const def = gearDef(id);
      if (id && (!def || def.slot !== slot || !canUse(def, o.classId) || !o.gear.items.some((i) => i.id === id))) return;
      if (o.gear.equipped[slot as GearSlot] === id) return;
      const equipped = { ...o.gear.equipped, [slot as GearSlot]: id };
      await this.host.store().saveEquipped(o.characterId, equipped);
      o.gear.equipped = equipped;
      this.refresh(sid, o);
    });
  }

  /** Why the outfitter won't serve this player right now, or null. */
  private refusal(sid: string): string | null {
    const p = this.host.player(sid);
    if (!p || !this.host.inWorld() || !atOutfitter(p)) return "Visit the outfitter in the training yard for that.";
    if (p.level < UNLOCK_LEVELS.services) return `The outfitter works for level ${UNLOCK_LEVELS.services} and up.`;
    return null;
  }

  temper(sid: string, id: unknown) {
    const no = this.refusal(sid);
    if (no) { this.host.notify(sid, no); return; }
    void this.change(sid, async (o) => {
      const item = o.gear.items.find((i) => i.id === id);
      if (!item) return;
      const step = tempering(item, this.host.player(sid)?.level ?? 1);
      if ("reason" in step) { this.host.notify(sid, `${step.reason}.`); return; }
      if (!await this.host.store().temperItem(o.characterId, item.id, step.next.level, step.cost)) {
        this.host.notify(sid, `Tempering that costs ${step.cost} marks.`);
        return;
      }
      o.gear.marks -= step.cost;
      this.keep(o, step.next);
      this.refresh(sid, o);
      this.host.send(sid, "forged", { id: item.id });
    });
  }

  buy(sid: string, id: unknown) {
    const no = this.refusal(sid);
    if (no) { this.host.notify(sid, no); return; }
    void this.change(sid, async (o) => {
      const def = typeof id === "string" ? gearDef(id) : undefined;
      const cost = def ? tokenPrice(def) : 0;
      if (!def || !cost || !canUse(def, o.classId) || o.gear.items.some((i) => i.id === def.id)) return;
      const item = colossusItem(def);
      if (!await this.host.store().buyItem(o.characterId, item, cost)) {
        this.host.notify(sid, `${def.name} costs ${cost} rim tokens.`);
        return;
      }
      o.gear.tokens -= cost;
      this.keep(o, item);
      this.refresh(sid, o);
      this.host.send(sid, "forged", { id: item.id });
    });
  }
}
