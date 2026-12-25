import { MONSTER_MODELS } from "./monster-models.ts";

/**
 * Combat tuning shared by server (resolution) and client (HUD, effects).
 * Every hit has separate HEALTH damage and GUARD damage: guard measures how
 * close an enemy is to being staggered, so a heavy hitter can break a guard
 * without taking a huge share of health.
 */

export const PLAYER_MAX_HP = 100;
/** Seconds a downed player waits before recovering at their safe spot. */
export const DOWN_SECONDS = 4;
/** Out-of-combat health regeneration. */
export const HP_REGEN = 6;
export const HP_REGEN_DELAY = 5;

export interface AttackProfile {
  /** Reach in metres from the player's chest. */
  reach: number;
  /** Half-angle of the hit cone in radians (ranged attacks use a narrow ray). */
  halfAngle: number;
  ranged: boolean;
  maxTargets: number;
  health: [number, number, number];
  guard: [number, number, number];
}

export const ATTACKS: Record<string, AttackProfile> = {
  saber: { reach: 3.0, halfAngle: 1.05, ranged: false, maxTargets: 3, health: [12, 12, 22], guard: [10, 10, 22] },
  archer: { reach: 45, halfAngle: 0.05, ranged: true, maxTargets: 1, health: [10, 10, 18], guard: [4, 4, 10] },
  vanguard: { reach: 2.6, halfAngle: 0.8, ranged: false, maxTargets: 3, health: [8, 8, 14], guard: [20, 20, 38] },
  lancer: { reach: 3.6, halfAngle: 0.45, ranged: false, maxTargets: 2, health: [11, 11, 20], guard: [8, 8, 18] },
};

/** Lancer: Horizon Break. A steep dive cracks armour; a shallow pass pierces a line of enemies. */
export const HORIZON_BREAK = {
  impactRadius: 5.5,
  impactHealth: (speed: number) => 8 + speed * 0.7,
  impactGuard: (speed: number, steep: number) => speed * (0.6 + steep * 1.4),
  /** Flying faster than this through enemies hits them. */
  pierceSpeed: 24,
  pierceRadius: 2.4,
  pierceHealth: (speed: number) => 10 + speed * 0.3,
  pierceGuard: 10,
  /** Each enemy can be pierced once per this many seconds. */
  pierceCooldown: 1,
};

export interface MantleSkill { name: string; cooldown: number; blurb: string }

/** Key 1 once the mantle is awakened at the shrine. */
export const MANTLE_SKILLS: Record<string, MantleSkill> = {
  tide: { name: "Undertow", cooldown: 8, blurb: "Drag nearby enemies together in front of you and interrupt their attacks." },
  storm: { name: "Chain Lightning", cooldown: 6, blurb: "Strike the nearest enemy; lightning jumps to two more." },
  titan: { name: "Titan Slam", cooldown: 8, blurb: "Slam the ground: heavy stagger to everything around you." },
};

/** Key 2: second mantle combat skill. */
export const MANTLE_SKILLS_2: Record<string, MantleSkill> = {
  tide: { name: "Focused Surge", cooldown: 7, blurb: "Fire a high-pressure current forward that cracks guard and pushes enemies." },
  storm: { name: "Static Burst", cooldown: 7, blurb: "Pulse storm energy to apply Static Marks that detonate on hit." },
  titan: { name: "Boulder Hurl", cooldown: 7, blurb: "Hurl heavy debris toward your target for strong guard damage." },
};

/** Key 3: mantle exploration & movement ability. */
export const MANTLE_EXPLORE: Record<string, MantleSkill> = {
  tide: { name: "Surface Ride", cooldown: 6, blurb: "Surge across the water or air, restoring stamina." },
  storm: { name: "Updraft", cooldown: 6, blurb: "Call a rising wind column beneath you and nearby allies." },
  titan: { name: "Peak Leap", cooldown: 6, blurb: "Leap high across cliffs and peaks, smashing on takeoff." },
};

/** Key F (or 5): third combat skill. */
export const MANTLE_SKILLS_3: Record<string, MantleSkill> = {
  tide: { name: "Tidecutter", cooldown: 9, blurb: "Throw a blade of sea, wide as a street, that cuts through everything ahead of you." },
  storm: { name: "Cyclone", cooldown: 11, blurb: "Loose a tornado that walks ahead of you, dragging enemies in and tearing at them." },
  titan: { name: "Stone Grasp", cooldown: 10, blurb: "A giant's hand breaks out of the ground, holds your target still and crushes it." },
};

/** Key R (or 6): great power. Hold to gather it, let go to throw it. */
export const MANTLE_GREATS: Record<string, MantleSkill> = {
  tide: { name: "Drowned Moon", cooldown: 16, blurb: "Hold to gather a moon of seawater, let go to throw it. It drags enemies in, then bursts and heals allies." },
  storm: { name: "Skybreaker", cooldown: 16, blurb: "Hold to grow a spear of lightning, let go to throw it. Where it lands, the sky comes down." },
  titan: { name: "Falling Peak", cooldown: 16, blurb: "Hold to lift a mountaintop over your head, let go to bring it down on them." },
};
/** Great powers: seconds to gather fully, the longest one can be held, how far it's thrown, and its strength on a mere tap (1 = full). */
export const GREAT = { gather: 1.5, hold: 4, range: 32, least: 0.35 };
/** Strength of a great power gathered for `s` seconds. */
export const greatPower = (s: number) => GREAT.least + (1 - GREAT.least) * Math.min(1, Math.max(0, s / GREAT.gather));
/** Seconds each great power is in the air, and how long it then lingers before its last blow. */
export const GREAT_FLIGHT = { spear: 0.32, moon: 0.55, peak: 0.7 };
export const GREAT_LINGER = { spear: 0.75, moon: 2.2, peak: 0 };
/** Radius of a great power's last blow. */
export const greatRadius = (skill: "spear" | "moon" | "peak", k: number) => (skill === "spear" ? 4 + 4 * k : skill === "moon" ? 6 + 5 * k : 5 + 5 * k);
/** The tidal blade: metres covered, metres a second, and half its width. */
export const CUTTER = { reach: 26, speed: 42, half: 6 };
/** The walking tornado: seconds it lasts, metres a second, and its reach. */
export const CYCLONE = { life: 4.5, speed: 5.5, radius: 3.6 };
/** The stone hand: how far off it can rise, how long it holds, and its reach. */
export const GRASP = { range: 24, hold: 0.8, radius: 3.6 };

/** A forbidden art: a scene of its own, from the first word of it to the last blow. */
export type ArtKind = "twin" | "verdict" | "sever" | "mirror" | "sunfall" | "king" | ClassArtKind;
export type ClassArtKind = "echoes" | "volley" | "gates" | "leviathan";
export interface Art extends MantleSkill {
  skill: ArtKind;
  /** How far off it can be sent, and the reach of its last blow. */
  range: number; radius: number;
  /** Seconds from the moment it's let go to its last blow. */
  lead: number;
}
/** Keys Z and X (or 7 and 8): two forbidden arts for each mantle. */
export const MANTLE_ARTS: Record<string, [Art, Art]> = {
  storm: [
    { skill: "twin", name: "Twin Eclipse", cooldown: 26, range: 34, radius: 9, lead: 0.95, blurb: "Drive a red star and a blue one together, and throw the violet hole they leave. It swallows everything on its way." },
    { skill: "verdict", name: "Red Verdict", cooldown: 28, range: 34, radius: 8, lead: 1.8, blurb: "The sky turns red and bells of light stack up over your target. When the last one closes, the column falls." },
  ],
  tide: [
    { skill: "sever", name: "Horizon Cut", cooldown: 24, range: 30, radius: 8, lead: 1.05, blurb: "Draw two lines across the world. Nothing moves for a breath, then everything along them comes apart." },
    { skill: "mirror", name: "Broken Mirror", cooldown: 28, range: 10, radius: 12, lead: 1.35, blurb: "Take hold of the air in front of you and pull until it cracks like glass, then let it shatter over them." },
  ],
  titan: [
    { skill: "sunfall", name: "Day's End", cooldown: 28, range: 34, radius: 10, lead: 1, blurb: "Raise a small sun over your head and drop it. The ground where it lands goes on burning." },
    { skill: "king", name: "Ember King", cooldown: 30, range: 26, radius: 8.5, lead: 2.4, blurb: "Wake a giant of black rock and fire beside your target. It strikes once with a fist, then with both." },
  ],
};
/** Key B (or 9): the one art that belongs to the weapon, not the mantle. */
export const CLASS_ARTS: Record<string, Art> = {
  saber: { skill: "echoes", name: "Five Echoes", cooldown: 22, range: 24, radius: 5.5, lead: 1.25, blurb: "Five copies of you cut through the target from five sides, faster and faster. You come down last, from above." },
  archer: { skill: "volley", name: "Falling Sky", cooldown: 24, range: 40, radius: 8, lead: 2.3, blurb: "Loose one arrow into the clouds. A thousand come back down, and then one the size of a mast." },
  vanguard: { skill: "gates", name: "Closing Gates", cooldown: 22, range: 26, radius: 6.5, lead: 1.15, blurb: "Two harbour gates rise out of the ground on either side of your target, hold it between them, and slam." },
  lancer: { skill: "leviathan", name: "Old Leviathan", cooldown: 24, range: 32, radius: 7.5, lead: 1.35, blurb: "Something from under the falls follows your thrust out, climbs over the target, and comes down with its mouth open." },
};
export const ART: Record<ArtKind, Art> = Object.fromEntries([...Object.values(MANTLE_ARTS).flat(), ...Object.values(CLASS_ARTS)].map((a) => [a.skill, a])) as Record<ArtKind, Art>;
export const isArt = (skill: string): skill is ArtKind => skill in ART;
/** The violet star: seconds in the air (it hangs there for the rest of its lead), and how near it swallows. */
export const TWIN = { flight: 0.6, near: 3.6 };
/** Half the width of the cut, and when its second line is drawn. */
export const SEVER = { half: 7.5, second: 0.34 };
/** Seconds the ground burns after the sun has landed, and how far out. */
export const SUNFALL = { burn: 5, radius: 7.5 };
/** The giant's first fist: when, and its reach. */
export const KING = { first: 1.2, radius: 5.5 };
/** When each echo cuts, closer and closer together. */
export const ECHOES = { cuts: [0.14, 0.31, 0.46, 0.58, 0.68] };
/** The rain of arrows: when it starts and stops, and the time between hits. */
export const VOLLEY = { first: 0.75, until: 1.9, every: 0.15 };
/** Seconds the gates take to stand up. */
export const GATES = { rise: 0.42 };
/** Seconds the serpent's body goes on pouring through after the bite. */
export const LEVIATHAN = { through: 0.55 };

/** Key 4: mantle ultimate (requires 100 ultimate charge). */
export const MANTLE_ULTIMATES: Record<string, { name: string; blurb: string }> = {
  tide: { name: "Riptide", blurb: "Raise a massive wave that drags enemies in, heals allies, and launches them forward." },
  storm: { name: "Tempest Crown", blurb: "Detonate all static marks; for 8 s all allied hits arc lightning." },
  titan: { name: "Colossal Form", blurb: "Grow to giant size for 8 s; strikes deal heavy stagger and massive guard damage." },
};

export interface MantlePathDef {
  id: string;
  mantle: "storm" | "tide" | "titan";
  name: string;
  effect: string;
}

export const MANTLE_PATHS: MantlePathDef[] = [
  { id: "arc", mantle: "storm", name: "Arc Conductor", effect: "Chain Lightning jumps to 5 foes and Tempest Crown lasts 12 s." },
  { id: "overcharge", mantle: "storm", name: "Overcharge", effect: "Static Burst applies 2 marks and static detonations deal double damage." },
  { id: "maelstrom", mantle: "tide", name: "Wide Maelstrom", effect: "Undertow and Riptide pull +50% wider and Undertow mends nearby allies." },
  { id: "breaker", mantle: "tide", name: "Focused Breaker", effect: "Focused Surge and Undertow deal +60% guard damage and boost allies." },
  { id: "juggernaut", mantle: "titan", name: "Juggernaut", effect: "Titan Slam and Colossal Form deal +50% stagger and last 11 s." },
  { id: "catapult", mantle: "titan", name: "Seismic Hurl", effect: "Boulder Hurl explodes in a 7 m blast and Peak Leap slams nearby foes." },
];

export function pathsForMantle(mantle: string): MantlePathDef[] {
  return MANTLE_PATHS.filter((p) => p.mantle === mantle);
}

export function defaultMantlePathFor(mantle: string): string {
  return pathsForMantle(mantle)[0]?.id ?? "";
}

export interface ClassMechanic {
  name: string;
  control: string;
  blurb: string;
}

export const CLASS_MECHANICS: Record<string, ClassMechanic> = {
  saber: { name: "Return Stroke", control: "RMB", blurb: "Parry an incoming attack to capture a fragment, then press RMB again to release it." },
  archer: { name: "Crossfire", control: "RMB", blurb: "Plant arrows in terrain with RMB, reposition, then fire (LMB) to strike from two angles." },
  vanguard: { name: "Breakwater", control: "RMB", blurb: "Hold RMB to guard and plant your shield; catch a hit and release to launch allies & disrupt foes." },
  lancer: { name: "Horizon Break", control: "Dive / RMB", blurb: "Steep dives crack armour; fast passes pierce lines. RMB vaults off nearby foes or shields." },
};

export interface TechniqueDef {
  id: string;
  classId: "saber" | "archer" | "lancer" | "vanguard";
  name: string;
  effect: string;
  rewards: string;
  mantleNames: Record<"storm" | "tide" | "titan", string>;
}

export const TECHNIQUES: TechniqueDef[] = [
  // Saber
  {
    id: "riposte-dash", classId: "saber", name: "Riposte Dash",
    effect: "Release the captured fragment as a dash through the target.",
    rewards: "Staying close and countering immediately.",
    mantleNames: { storm: "Arc Riposte", tide: "Riptide Lunge", titan: "Breaker Dash" },
  },
  {
    id: "held-edge", classId: "saber", name: "Held Edge",
    effect: "Store up to two fragments and release them together as one heavy strike.",
    rewards: "Patience and saving damage for an exposed phase.",
    mantleNames: { storm: "Twin Charge", tide: "Swell Edge", titan: "Crushing Edge" },
  },
  {
    id: "cover-parry", classId: "saber", name: "Cover Parry",
    effect: "Parry an attack aimed at a nearby ally.",
    rewards: "Staying near teammates and reading attacks on them.",
    mantleNames: { storm: "Grounding Guard", tide: "Eddy Parry", titan: "Aegis Intercept" },
  },
  // Archer
  {
    id: "twin-line", classId: "archer", name: "Twin Line",
    effect: "Link two planted arrows so the trigger shot crosses between them.",
    rewards: "Moving around the arena to find shooting angles.",
    mantleNames: { storm: "Static Link", tide: "Current Line", titan: "Anchor Line" },
  },
  {
    id: "net", classId: "archer", name: "Net",
    effect: "Link up to three planted arrows into a trap.",
    rewards: "Predicting where enemies will move.",
    mantleNames: { storm: "Storm Net", tide: "Whirlpool Snare", titan: "Pinning Net" },
  },
  {
    id: "relay", classId: "archer", name: "Relay",
    effect: "A teammate's heavy attack triggers a planted arrow.",
    rewards: "Timing shots around the party.",
    mantleNames: { storm: "Thunder Relay", tide: "Surge Relay", titan: "Quake Relay" },
  },
  // Lancer
  {
    id: "long-dive", classId: "lancer", name: "Long Dive",
    effect: "Steeper dives keep building momentum for a bigger armour-cracking impact.",
    rewards: "Climbing high before committing.",
    mantleNames: { storm: "Skyfall Bolt", tide: "Plunge Surge", titan: "Meteor Dive" },
  },
  {
    id: "skimmer", classId: "lancer", name: "Skimmer",
    effect: "Shallow passes keep part of their momentum, so passes can chain.",
    rewards: "Staying low and constantly moving.",
    mantleNames: { storm: "Spark Skim", tide: "Wave Skim", titan: "Ram Skim" },
  },
  {
    id: "vault", classId: "lancer", name: "Vault",
    effect: "Convert momentum into a vault off an enemy or an ally's shield, then strike again.",
    rewards: "Using teammates' setups.",
    mantleNames: { storm: "Gale Vault", tide: "Crest Vault", titan: "Sky Vault" },
  },
  // Vanguard
  {
    id: "bulwark", classId: "vanguard", name: "Bulwark",
    effect: "The planted shield lasts longer and covers more allies.",
    rewards: "Holding a position for the party.",
    mantleNames: { storm: "Storm Bastion", tide: "Tide Wall", titan: "Iron Bulwark" },
  },
  {
    id: "recoil", classId: "vanguard", name: "Recoil",
    effect: "Release stored force as a forward shockwave that damages guard.",
    rewards: "Aggressive timing.",
    mantleNames: { storm: "Thunder Recoil", tide: "Breaker Surge", titan: "Seismic Recoil" },
  },
  {
    id: "launch-pad", classId: "vanguard", name: "Launch Pad",
    effect: "Released force launches allies further and gives them a brief boost.",
    rewards: "Setting up a teammate's dive.",
    mantleNames: { storm: "Updraft Pad", tide: "Geyser Launch", titan: "Catapult Guard" },
  },
];

export function techniquesForClass(classId: string): TechniqueDef[] {
  return TECHNIQUES.filter((t) => t.classId === classId);
}

export function defaultTechniqueFor(classId: string): string {
  return techniquesForClass(classId)[0]?.id ?? "";
}

export function techniqueDisplay(id: string, classId: string, mantle: string): { def: TechniqueDef | undefined; title: string } {
  const list = techniquesForClass(classId);
  const def = list.find((t) => t.id === id) ?? list[0];
  if (!def) return { def: undefined, title: "Signature technique" };
  const m = mantle as "storm" | "tide" | "titan";
  const mantleName = def.mantleNames[m];
  return { def, title: mantleName ? `${mantleName} (${def.name})` : def.name };
}

export const SHRINE = { x: -45, y: 3.4, z: 30, radius: 6 };

// --- Enemies -----------------------------------------------------------------

export const EnemyState = {
  Idle: 0,
  Chase: 1,
  /** Winding up an attack: the warning players react to. */
  Telegraph: 2,
  Attack: 3,
  /** Guard broken: takes extra damage, can't act. */
  Stagger: 4,
  /** Hullbreaker after a charge: back exposed. */
  Exposed: 5,
  Dead: 6,
} as const;

export type EnemyAi = "wretch" | "hullbreaker" | "flyer" | "sea";

export interface EnemyKind {
  name: string;
  hp: number;
  guard: number;
  xp: number;
  speed: number;
  aggroRange: number;
  respawnSeconds: number;
  /** Which GLB in /monsters/<model>.glb renders this kind (absent = procedural rig). */
  model?: string;
  ai?: EnemyAi;
}

export const ENEMY_KINDS: Record<string, EnemyKind> = {
  wretch: { name: "Reef Wretch", hp: 45, guard: 20, xp: 12, speed: 5, aggroRange: 18, respawnSeconds: 20, model: "glub", ai: "wretch" },
  hullbreaker: { name: "Hullbreaker", hp: 220, guard: 90, xp: 60, speed: 3, aggroRange: 22, respawnSeconds: 45, model: "ember-golem", ai: "hullbreaker" },
  /** Training-yard target: never attacks, resets when left alone. */
  dummy: { name: "Training dummy", hp: 400, guard: 60, xp: 0, speed: 0, aggroRange: 0, respawnSeconds: 0 },
  /** Drowned Colossus: the chain anchors (phase 1) and the heart (phases 3–4). Run by the dungeon. */
  anchor: { name: "Anchor", hp: 110, guard: 0, xp: 0, speed: 0, aggroRange: 0, respawnSeconds: 0 },
  heart: { name: "Drowned Colossus", hp: 1200, guard: 380, xp: 0, speed: 0, aggroRange: 0, respawnSeconds: 0 },
};

/** Rough body sizes for hit tests and effects. */
export const ENEMY_SIZE: Record<string, { radius: number; height: number }> = {
  wretch: { radius: 0.8, height: 1.1 },
  hullbreaker: { radius: 1.6, height: 2.8 },
  dummy: { radius: 0.6, height: 1.9 },
  anchor: { radius: 1.2, height: 3.5 },
  heart: { radius: 4.2, height: 8 },
};

/**
 * The bestiary of the Broken Isles: which monster model plays which creature,
 * how tough it is (tier 1 = starter isle … 4 = the far isles), and how it fights.
 * Each isle has its own residents (see ISLE_SPAWNS in the server), so the danger
 * rises the further you fly from First Harbour.
 */
export interface Beast {
  model: string;
  name: string;
  ai: EnemyAi;
  tier: 1 | 2 | 3 | 4;
  /** Body height in metres (defaults by AI). */
  height?: number;
}

export const BESTIARY: Record<string, Beast> = {
  // Wretch isle (tier 1)
  slime: { model: "slime", name: "Tidepool Slime", ai: "wretch", tier: 1, height: 0.9 },
  "green-blob": { model: "green-blob", name: "Kelp Blob", ai: "wretch", tier: 1, height: 1.2 },
  // Pinecrest and the castaway camp (tier 2)
  mushnub: { model: "mushnub", name: "Pine Mushnub", ai: "wretch", tier: 2, height: 1.5 },
  "green-spiky-blob": { model: "green-spiky-blob", name: "Burr Blob", ai: "wretch", tier: 2, height: 1.6 },
  armabee: { model: "armabee", name: "Thornbee", ai: "flyer", tier: 2 },
  cactoro: { model: "cactoro", name: "Driftspine", ai: "wretch", tier: 2, height: 1.6 },
  hywirl: { model: "hywirl", name: "Whirlwing", ai: "flyer", tier: 2 },
  "manta-ray": { model: "manta-ray", name: "Gale Ray", ai: "sea", tier: 2, height: 1.3 },
  jellyfish: { model: "jellyfish", name: "Drift Jelly", ai: "sea", tier: 2, height: 1.4 },
  // Ember spire, the farmstead and Darkwood (tier 3)
  "blue-demon": { model: "blue-demon", name: "Cinder Fiend", ai: "wretch", tier: 3, height: 1.9 },
  demon: { model: "demon", name: "Ember Imp", ai: "flyer", tier: 3 },
  orc: { model: "orc", name: "Field Raider", ai: "wretch", tier: 3, height: 1.8 },
  goleling: { model: "goleling", name: "Hay Goleling", ai: "flyer", tier: 3 },
  ghost: { model: "ghost", name: "Darkwood Wisp", ai: "flyer", tier: 3 },
  ninja: { model: "ninja", name: "Shade", ai: "wretch", tier: 3, height: 1.7 },
  shark: { model: "shark", name: "Reef Shark", ai: "sea", tier: 3, height: 2 },
  dragon: { model: "dragon", name: "Wind Drake", ai: "flyer", tier: 3, height: 2 },
  // Smuggler's cove, Palm reach and Wreck spire (tier 4)
  "orc-skull": { model: "orc-skull", name: "Barrow Knight", ai: "hullbreaker", tier: 4, height: 2.4 },
  "ninja-2": { model: "ninja-2", name: "Cove Cutthroat", ai: "wretch", tier: 4, height: 2 },
  "orc-2": { model: "orc-2", name: "Smuggler", ai: "wretch", tier: 4, height: 2 },
  tribal: { model: "tribal", name: "Gullrider", ai: "flyer", tier: 4 },
  "cactoro-2": { model: "cactoro-2", name: "Spinebloom", ai: "wretch", tier: 4, height: 2.1 },
  frog: { model: "frog", name: "Mire Toad", ai: "wretch", tier: 4, height: 1.7 },
  dino: { model: "dino", name: "Reef Saurian", ai: "hullbreaker", tier: 4, height: 2.4 },
  squidle: { model: "squidle", name: "Wreck Squidle", ai: "flyer", tier: 4 },
  "fish-4": { model: "fish-4", name: "Deep Lurker", ai: "wretch", tier: 4, height: 2 },
  "mushroom-king": { model: "mushroom-king", name: "Barnacle King", ai: "hullbreaker", tier: 4, height: 2.6 },
};

/** Health, guard, XP and speed by tier, for each way of fighting. */
const TIER_STATS: Record<EnemyAi, Array<Pick<EnemyKind, "hp" | "guard" | "xp" | "speed" | "aggroRange">>> = {
  wretch: [
    { hp: 40, guard: 18, xp: 10, speed: 4.6, aggroRange: 14 },
    { hp: 70, guard: 28, xp: 20, speed: 5, aggroRange: 17 },
    { hp: 100, guard: 40, xp: 30, speed: 5.3, aggroRange: 18 },
    { hp: 135, guard: 52, xp: 40, speed: 5.6, aggroRange: 19 },
  ],
  flyer: [
    { hp: 40, guard: 16, xp: 12, speed: 6, aggroRange: 16 },
    { hp: 60, guard: 24, xp: 22, speed: 6.5, aggroRange: 20 },
    { hp: 85, guard: 32, xp: 30, speed: 7, aggroRange: 22 },
    { hp: 115, guard: 44, xp: 42, speed: 7.4, aggroRange: 24 },
  ],
  sea: [
    { hp: 40, guard: 16, xp: 10, speed: 5, aggroRange: 16 },
    { hp: 60, guard: 22, xp: 18, speed: 5.5, aggroRange: 18 },
    { hp: 140, guard: 55, xp: 38, speed: 6, aggroRange: 20 },
    { hp: 180, guard: 70, xp: 50, speed: 6.4, aggroRange: 22 },
  ],
  hullbreaker: [
    { hp: 160, guard: 60, xp: 40, speed: 3, aggroRange: 18 },
    { hp: 190, guard: 72, xp: 50, speed: 3.2, aggroRange: 20 },
    { hp: 220, guard: 85, xp: 60, speed: 3.4, aggroRange: 22 },
    { hp: 260, guard: 100, xp: 75, speed: 3.6, aggroRange: 22 },
  ],
};

const DEFAULT_HEIGHT: Record<EnemyAi, number> = { wretch: 1.35, flyer: 1.5, sea: 1.2, hullbreaker: 2.3 };

for (const [id, beast] of Object.entries(BESTIARY)) {
  if (!MONSTER_MODELS[beast.model]) continue;
  const stats = TIER_STATS[beast.ai][beast.tier - 1];
  ENEMY_KINDS[id] = {
    name: beast.name, ...stats,
    respawnSeconds: beast.ai === "hullbreaker" ? 40 : 22,
    model: beast.model, ai: beast.ai,
  };
  const height = beast.height ?? DEFAULT_HEIGHT[beast.ai];
  ENEMY_SIZE[id] = { radius: Math.max(0.6, height * 0.55), height };
}

// --- Effects the server broadcasts (one batch per tick) ------------------------

export type SkillFxKind =
  | "undertow" | "chain" | "slam"
  | "surge" | "static" | "hurl"
  | "surface" | "updraft" | "leap"
  | "riptide" | "tempest" | "colossal"
  | "cutter" | "cyclone" | "grasp"
  | "moon" | "spear" | "peak"
  | ArtKind
  | "riposte" | "breakwater";

/**
 * Seconds between pressing a power move and the blow landing. The server waits
 * this long before it deals the damage, and the animation spends it winding up,
 * so the hit happens when the fist (or bolt, or wave) arrives.
 */
export const WINDUP: Partial<Record<SkillFxKind, number>> = {
  chain: 0.2, static: 0.26, tempest: 0.62,
  undertow: 0.24, surge: 0.26, riptide: 0.62,
  slam: 0.32, hurl: 0.3, colossal: 0.62,
  cutter: 0.26, cyclone: 0.3, grasp: 0.3,
  spear: 0.18, moon: 0.2, peak: 0.24,
  twin: 1.5, verdict: 0.5, sever: 0.42, mirror: 0.5, sunfall: 1.7, king: 0.55,
  echoes: 0.36, volley: 0.55, gates: 0.5, leviathan: 0.45,
};
/** The same for the third hit of each class's combo. */
export const FINISHER_WINDUP: Record<string, number> = { saber: 0.15, archer: 0.2, vanguard: 0.16, lancer: 0.15 };

/** Seconds a hurled boulder spends in the air over `d` metres. */
export const boulderFlight = (d: number) => Math.max(0.14, Math.min(0.45, d / 55));

export type Fx =
  /** Damage to an enemy by player `by`. `weak`: hit a weak point; `blocked`: hit a shield; `broke`: guard broken; `heavy`: a power move. */
  | { t: "hit"; x: number; y: number; z: number; n: number; by: string; weak?: 1; blocked?: 1; broke?: 1; heavy?: 1 }
  /** Someone starts a power move that lands in `s` seconds. */
  | { t: "windup"; id: string; skill: SkillFxKind; s: number }
  /** Someone starts gathering a great power, full after `s` seconds (0: they lost hold of it). */
  | { t: "gather"; id: string; skill: SkillFxKind; s: number }
  /** The last blow of a power that lingers: the sky on the spear, the moon bursting, the hand closing. `k`: its strength, 0–1. */
  | { t: "climax"; id: string; skill: SkillFxKind; x: number; y: number; z: number; r: number; k: number }
  /** Damage to a player. */
  | { t: "hurt"; id: string; n: number }
  | { t: "shot"; from: [number, number, number]; to: [number, number, number] }
  | { t: "ring"; x: number; y: number; z: number; r: number; kind: "impact" | "tide" | "titan" | "shrine" | "telegraph" | "revive" }
  | { t: "bolt"; pts: number[] }
  | { t: "down"; id: string }
  | { t: "kill"; x: number; y: number; z: number; xp: number }
  | { t: "level"; id: string; level: number }
  | { t: "parry"; id: string; stored: number }
  | { t: "pin"; x: number; y: number; z: number; kind: "arrow" | "shield" }
  | { t: "crossfire"; pts: number[]; mantle: string }
  | { t: "breakwater"; x: number; y: number; z: number; r: number; mantle: string }
  | { t: "vault"; id: string }
  /** A charm did its work for this player. */
  | { t: "charm"; id: string; charm: string; x: number; y: number; z: number }
  | { t: "boulder"; from: [number, number, number]; to: [number, number, number]; r: number }
  | { t: "teleport"; id: string; from: [number, number, number]; to: [number, number, number]; mantle: string }
  | { t: "skill"; id: string; skill: SkillFxKind; x: number; y: number; z: number; tx?: number; ty?: number; tz?: number; facing: number; r: number; /** Strength of a great power, 0–1. */ k?: number };

export type PingKind = "ping" | "weak" | "revive" | "target" | "rally";

export interface PingMessage {
  id: string;
  from: string;
  kind: PingKind;
  x: number;
  y: number;
  z: number;
  targetId?: string;
}

// --- Progression ---------------------------------------------------------------

/** Total XP needed to reach each level (index = level - 1). Proposed playtest values. */
export const LEVEL_XP = [0, 40, 120, 260, 450];
export const MAX_LEVEL = LEVEL_XP.length;

export const UNLOCK_LEVELS = {
  boostDive: 2,
  technique: 3,
  thirdSkill: 3,
  /** The outfitter tempers and trades from here on. */
  services: 3,
  secondSkill: 4,
  /** The weapon's own art: it needs no mantle. */
  classArt: 4,
  upgradePath: 5,
  great: 5,
  arts: 5,
  colossus: 5,
} as const;

export interface OriginQuest {
  title: string;
  step0Text: string;
  step1Text: string;
  reward: string;
  xp: number;
  target: { x: number; y: number; z: number; radius: number };
}

export const ORIGIN_QUESTS: Record<string, OriginQuest> = {
  harbourfolk: {
    title: "Chart the Harbour",
    step0Text: "Recover the flight chart at the eastern dock",
    step1Text: "Bring the chart to the training-yard shrine",
    reward: "Harbour Pennant",
    xp: 45,
    target: { x: 54, y: 1.2, z: 154, radius: 7 },
  },
  skyborn: {
    title: "Repair the Wind Beacon",
    step0Text: "Reach the wind beacon on the upper terrace",
    step1Text: "Return to the training-yard shrine",
    reward: "Glider Charm",
    xp: 45,
    target: { x: 0, y: 44, z: -86, radius: 8 },
  },
  stonekin: {
    title: "Guild Memorial",
    step0Text: "Retrieve the guild memorial on the quarry terrace",
    step1Text: "Return the memorial to the training-yard shrine",
    reward: "Carved Stone Brooch",
    xp: 45,
    target: { x: -22, y: 14, z: -76, radius: 7 },
  },
};

export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) level = i + 1;
  return level;
}

/** Progress through the current level, 0..1 (1 at max level). */
export function levelProgress(xp: number): number {
  const level = levelForXp(xp);
  if (level >= MAX_LEVEL) return 1;
  const from = LEVEL_XP[level - 1], to = LEVEL_XP[level];
  return (xp - from) / (to - from);
}
