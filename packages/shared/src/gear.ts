import { BESTIARY, ENEMY_KINDS, PLAYER_MAX_HP } from "./combat.ts";

/**
 * Gear: a weapon, armour and one charm. Weapons and armour have predictable
 * numbers that follow from the item, its level and its quality (never a random
 * roll); charms change how a move behaves instead.
 *
 * A character keeps at most one of each item. Finding a better copy improves the
 * one they have; a copy that adds nothing is broken down into marks.
 *
 * Two currencies: harbour marks (from any fight) pay for the outfitter's work,
 * and rim tokens (from the Colossus) buy a particular reward.
 */

export type GearSlot = "weapon" | "armour" | "charm";
export const GEAR_SLOTS: GearSlot[] = ["weapon", "armour", "charm"];

export interface GearDef {
  id: string;
  slot: GearSlot;
  name: string;
  /** Only this class can use it. */
  classId?: string;
  /** "wild": dropped by creatures. "colossus": the dungeon's own. */
  source: "wild" | "colossus";
  blurb: string;
  /** Weapons: share of the item's power that goes to health and to guard damage. */
  edge?: { health: number; guard: number };
  /** Armour: share of the item's power that goes to health and to damage reduction. */
  shell?: { hp: number; cut: number };
}

/** An item a character has. Quality 1 to 4; level 1 to 6. Charms have neither (always 3 and 1). */
export interface OwnedGear { id: string; quality: number; level: number }
export type Equipped = Record<GearSlot, string>;

/** Everything about one character's gear. */
export interface GearState {
  marks: number;
  tokens: number;
  equipped: Equipped;
  items: OwnedGear[];
}

export const QUALITY_NAMES = ["", "Plain", "Fine", "Masterwork", "Drowned"] as const;
/** The highest level the outfitter can temper to; the Colossus's own gear is one above it. */
export const WILD_GEAR_LEVEL = 5;
export const COLOSSUS_GEAR_LEVEL = 6;

const KEEN = { health: 1.2, guard: 0.3 }, EVEN = { health: 0.8, guard: 0.8 }, HEAVY = { health: 0.35, guard: 1.5 };

export const GEAR: GearDef[] = [
  // Weapons: each class finds a keen, an even and a heavy one.
  { id: "gullwing-saber", slot: "weapon", classId: "saber", source: "wild", name: "Gullwing Saber", blurb: "Light and quick to bite.", edge: KEEN },
  { id: "harbour-saber", slot: "weapon", classId: "saber", source: "wild", name: "Harbour Guard Saber", blurb: "A steady blade for any fight.", edge: EVEN },
  { id: "wreckers-cutlass", slot: "weapon", classId: "saber", source: "wild", name: "Wrecker's Cutlass", blurb: "Heavy enough to open a guard.", edge: HEAVY },
  { id: "windline-bow", slot: "weapon", classId: "archer", source: "wild", name: "Windline Bow", blurb: "Its arrows fly true and deep.", edge: KEEN },
  { id: "dockyard-bow", slot: "weapon", classId: "archer", source: "wild", name: "Dockyard Bow", blurb: "Plain yew, well strung.", edge: EVEN },
  { id: "harpoon-bow", slot: "weapon", classId: "archer", source: "wild", name: "Harpoon Bow", blurb: "Throws barbed iron that cracks shells.", edge: HEAVY },
  { id: "breakwater-axe", slot: "weapon", classId: "vanguard", source: "wild", name: "Breakwater Blade", blurb: "Sharper than a shieldbearer needs.", edge: KEEN },
  { id: "gatewarden-arms", slot: "weapon", classId: "vanguard", source: "wild", name: "Gatewarden's Arms", blurb: "Sword and shield in balance.", edge: EVEN },
  { id: "anchor-arms", slot: "weapon", classId: "vanguard", source: "wild", name: "Anchorhead Arms", blurb: "Every blow lands like a mooring stone.", edge: HEAVY },
  { id: "skysplit-lance", slot: "weapon", classId: "lancer", source: "wild", name: "Skysplit Lance", blurb: "A needle point for fast passes.", edge: KEEN },
  { id: "patrol-lance", slot: "weapon", classId: "lancer", source: "wild", name: "Rim Patrol Lance", blurb: "Trusted by every sky patrol.", edge: EVEN },
  { id: "keelbreaker-lance", slot: "weapon", classId: "lancer", source: "wild", name: "Keelbreaker Lance", blurb: "Made for the steepest dives.", edge: HEAVY },

  // Armour.
  { id: "stormcoat", slot: "armour", source: "wild", name: "Oiled Stormcoat", blurb: "Warm, thick, and good for a long day out.", shell: { hp: 1.25, cut: 0 } },
  { id: "sailors-mail", slot: "armour", source: "wild", name: "Sailor's Mail", blurb: "Fine rings over a padded coat.", shell: { hp: 0.8, cut: 0.3 } },
  { id: "hullplate", slot: "armour", source: "wild", name: "Hullplate Harness", blurb: "Ship's iron, cut to fit.", shell: { hp: 0.3, cut: 0.6 } },

  // Charms: what they do is in the server's combat rules, keyed by id.
  { id: "echo-hilt", slot: "charm", classId: "saber", source: "wild", name: "Echo Hilt", blurb: "Your parry stays open half again as long." },
  { id: "lodestar-fletching", slot: "charm", classId: "archer", source: "wild", name: "Lodestar Fletching", blurb: "Planted arrows last twice as long, and the first one survives its first Crossfire." },
  { id: "lingering-crest", slot: "charm", classId: "vanguard", source: "wild", name: "Lingering Crest", blurb: "Your barrier holds for a moment after you let go." },
  { id: "falcon-weight", slot: "charm", classId: "lancer", source: "wild", name: "Falcon Weight", blurb: "Dive impacts reach further, and striking something gives back stamina to climb again." },
  { id: "tidebound-shell", slot: "charm", source: "wild", name: "Tidebound Shell", blurb: "Every ten seconds it soaks up half a blow, then your next finishing strike or dive lets it out as a wave." },
  { id: "gull-feather", slot: "charm", source: "wild", name: "Gull Feather", blurb: "Each creature you help bring down restores stamina." },
  { id: "ember-heart", slot: "charm", source: "wild", name: "Ember Heart", blurb: "Each creature you help bring down restores health." },
  { id: "revivers-knot", slot: "charm", source: "wild", name: "Reviver's Knot", blurb: "You revive teammates almost twice as fast." },

  // The Drowned Colossus's own.
  { id: "drowned-saber", slot: "weapon", classId: "saber", source: "colossus", name: "Undertow, the Drowned Saber", blurb: "Cold water never quite leaves its edge.", edge: { health: 1, guard: 0.9 } },
  { id: "drowned-bow", slot: "weapon", classId: "archer", source: "colossus", name: "Farsong, the Drowned Bow", blurb: "Strung with a chain-link from the first anchor.", edge: { health: 1, guard: 0.9 } },
  { id: "drowned-arms", slot: "weapon", classId: "vanguard", source: "colossus", name: "Leviathan's Rest", blurb: "A shield cut from the giant's own plate.", edge: { health: 1, guard: 0.9 } },
  { id: "drowned-lance", slot: "weapon", classId: "lancer", source: "colossus", name: "Skyanchor, the Drowned Lance", blurb: "It wants to fall.", edge: { health: 1, guard: 0.9 } },
  { id: "drowned-plate", slot: "armour", source: "colossus", name: "Plate of the Drowned", blurb: "Barnacled, dented, and older than the harbour.", shell: { hp: 1, cut: 0.45 } },
  { id: "drowned-heart", slot: "charm", source: "colossus", name: "Heart of the Colossus", blurb: "Once every ninety seconds, a blow that would down you leaves you standing and staggers what's near." },
  { id: "breakers-bell", slot: "charm", source: "colossus", name: "Breaker's Bell", blurb: "Breaking a guard rings out a fifth of your ultimate." },
];

const BY_ID = new Map(GEAR.map((g) => [g.id, g]));
export function gearDef(id: string): GearDef | undefined { return BY_ID.get(id); }

export function canUse(def: GearDef, classId: string): boolean {
  return !def.classId || def.classId === classId;
}

/** Everything a class can find, in the order it's listed. */
export function gearForClass(classId: string, slot?: GearSlot): GearDef[] {
  return GEAR.filter((g) => canUse(g, classId) && (!slot || g.slot === slot));
}

// --- What an item does ---------------------------------------------------------------

/** Percentages for weapons and damage reduction, points for health. */
export interface ItemStats { health: number; guard: number; hp: number; cut: number }

const power = (level: number, quality: number) => 4 * level + 4 * quality;

export function itemStats(item: OwnedGear): ItemStats {
  const def = BY_ID.get(item.id), p = power(item.level, item.quality);
  return {
    health: Math.round((def?.edge?.health ?? 0) * p),
    guard: Math.round((def?.edge?.guard ?? 0) * p),
    hp: Math.round((def?.shell?.hp ?? 0) * p),
    cut: Math.round((def?.shell?.cut ?? 0) * p),
  };
}

/** A character's gear, added up. Multipliers are 1 with nothing equipped. */
export interface GearStats { health: number; guard: number; maxHp: number; taken: number; charm: string }
export const NO_GEAR: GearStats = { health: 1, guard: 1, maxHp: PLAYER_MAX_HP, taken: 1, charm: "" };

export function gearStats(state: Pick<GearState, "equipped" | "items">): GearStats {
  const out = { ...NO_GEAR };
  for (const slot of GEAR_SLOTS) {
    const item = state.items.find((i) => i.id === state.equipped[slot]);
    if (!item) continue;
    if (slot === "charm") { out.charm = item.id; continue; }
    const s = itemStats(item);
    out.health += s.health / 100;
    out.guard += s.guard / 100;
    out.maxHp += s.hp;
    out.taken -= s.cut / 100;
  }
  return out;
}

// --- Finding things ----------------------------------------------------------------------

/** How dangerous a creature is, 1 to 4 (0: it carries nothing). */
export function lootTier(kind: string): number {
  if (kind === "wretch") return 1;
  if (kind === "hullbreaker") return 2;
  return BESTIARY[kind]?.tier ?? 0;
}

/** Marks a copy is worth when it adds nothing to the one you have. */
export function salvageMarks(item: OwnedGear): number {
  return gearDef(item.id)?.slot === "charm" ? 20 : 4 * item.level + 6 * item.quality;
}

/** Add a found item to what's owned. `gained`: "new", "better" than the old copy, or a "spare" worth marks. */
export function combine(items: OwnedGear[], found: OwnedGear): { item: OwnedGear; gained: "new" | "better" | "spare"; marks: number } {
  const old = items.find((i) => i.id === found.id);
  if (!old) return { item: { ...found }, gained: "new", marks: 0 };
  const item = { id: old.id, quality: Math.max(old.quality, found.quality), level: Math.max(old.level, found.level) };
  if (item.quality === old.quality && item.level === old.level) return { item: old, gained: "spare", marks: salvageMarks(found) };
  return { item, gained: "better", marks: 0 };
}

type Rand = () => number;
const pick = <T>(list: T[], rand: Rand) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];

function wildItem(def: GearDef, tier: number, level: number, minQuality: number, rand: Rand): OwnedGear {
  if (def.slot === "charm") return { id: def.id, quality: 3, level: 1 };
  const r = rand() + 0.05 * (tier - 1);
  return { id: def.id, quality: Math.max(minQuality, r < 0.6 ? 1 : r < 0.9 ? 2 : 3), level };
}

export interface Finder { classId: string; level: number; items: OwnedGear[]; /** Kills since the last item. */ dry: number }

/** Chance that a creature carries an item: rises with each kill that didn't. */
export function dropChance(kind: string, dry: number): number {
  const tier = lootTier(kind);
  if (!tier) return 0;
  return Math.min(1, 0.1 + 0.03 * tier + (ENEMY_KINDS[kind]?.ai === "hullbreaker" ? 0.3 : 0) + 0.05 * dry);
}

/** What one player gets for helping to bring a creature down. The very first find is always a weapon. */
export function rollKill(kind: string, who: Finder, rand: Rand = Math.random): { marks: number; item: OwnedGear | null } {
  const tier = lootTier(kind);
  if (!tier) return { marks: 0, item: null };
  const big = ENEMY_KINDS[kind]?.ai === "hullbreaker" ? 2 : 1;
  const marks = (2 * tier + Math.floor(rand() * (tier + 1))) * big;
  const first = who.items.length === 0;
  if (!first && rand() >= dropChance(kind, who.dry)) return { marks, item: null };
  const r = rand();
  const slot: GearSlot = first || r < 0.4 ? "weapon" : r < 0.8 || tier < 2 ? "armour" : "charm";
  const def = pick(gearForClass(who.classId, slot).filter((g) => g.source === "wild"), rand);
  // Never above your own level, so nothing you find has to wait.
  const level = Math.max(1, Math.min(WILD_GEAR_LEVEL, who.level, tier + 1));
  return { marks, item: wildItem(def, tier, level, 1, rand) };
}

export const CLEAR_TOKENS = 3;
export const FIRST_CLEAR_TOKENS = 6;

/** The Colossus's hoard: always tokens, marks and an item; sometimes one of its own. */
export function rollClear(who: Finder, firstClear: boolean, rand: Rand = Math.random): { marks: number; tokens: number; item: OwnedGear } {
  const tokens = firstClear ? FIRST_CLEAR_TOKENS : CLEAR_TOKENS;
  const marks = 40;
  if (rand() < 0.3) {
    const own = gearForClass(who.classId).filter((g) => g.source === "colossus");
    const missing = own.filter((g) => !who.items.some((i) => i.id === g.id));
    return { tokens, marks, item: colossusItem(pick(missing.length ? missing : own, rand)) };
  }
  const def = pick(gearForClass(who.classId).filter((g) => g.source === "wild"), rand);
  return { tokens, marks, item: wildItem(def, 4, Math.min(WILD_GEAR_LEVEL, who.level), 2, rand) };
}

// --- The outfitter ---------------------------------------------------------------------------

/** The outfitter's corner of the training yard, by the weapon racks. */
export const OUTFITTER = { x: -73.5, y: 3.4, z: 24, radius: 5 };

export function atOutfitter(p: { x: number; y: number; z: number }): boolean {
  return Math.hypot(p.x - OUTFITTER.x, p.z - OUTFITTER.z) < OUTFITTER.radius && Math.abs(p.y - OUTFITTER.y) < 4;
}

/** The item as it comes from the Colossus. */
export function colossusItem(def: GearDef): OwnedGear {
  return def.slot === "charm" ? { id: def.id, quality: 4, level: 1 } : { id: def.id, quality: 4, level: COLOSSUS_GEAR_LEVEL };
}

/** Rim tokens for one of the Colossus's own items (0: not for sale). */
export function tokenPrice(def: GearDef): number {
  return def.source !== "colossus" ? 0 : def.slot === "charm" ? 6 : 9;
}

/** The next tempering of an item, or why there isn't one. */
export function tempering(item: OwnedGear, characterLevel: number): { cost: number; next: OwnedGear } | { reason: string } {
  const def = gearDef(item.id);
  if (!def || def.slot === "charm") return { reason: "Charms can't be tempered" };
  if (item.level >= WILD_GEAR_LEVEL) return { reason: "As strong as it gets" };
  if (item.level >= characterLevel) return { reason: `Reach level ${item.level + 1} to temper further` };
  const next = { ...item, level: item.level + 1 };
  return { cost: 15 * next.level + 10 * item.quality, next };
}

// --- Messages ------------------------------------------------------------------------------------

/** "loot": something was just earned at a spot in the world (only its owner hears of it). */
export interface LootMessage {
  x: number; y: number; z: number;
  marks: number;
  tokens: number;
  /** The item as it now stands in your collection. */
  item: OwnedGear | null;
  gained: "new" | "better" | "spare" | null;
  /** It was put on straight away, because that slot was empty. */
  worn: boolean;
}
