import { Engine } from "@babylonjs/core/Engines/engine.js";
import { Scene } from "@babylonjs/core/scene.js";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import {
  EMOTES, canEmote,
  ART, BossPhase, COLOSSUS, GREAT_FLIGHT, GREAT_LINGER, ENEMY_SIZE, isArt, EnemyState, MANTLES, MANTLE_ULTIMATES, Mode, ORIGIN_QUESTS, RIM_Z, SEA_LEVEL, SHRINE, UNLOCK_LEVELS,
  OUTFITTER, atOutfitter, defaultTechniqueFor, gearDef, getWorld, groundHeightAt, pathsForMantle, randomDraft, raycast, techniqueDisplay, techniquesForClass,
  type CharacterDraft, type CharacterSummary, type Fx, type LootMessage, type EmoteId, type PingKind, type PingMessage, type SkillFxKind, type World,
} from "@worlds-edge/shared";
import { ColossusRig } from "./render/colossus.ts";
import { Dressing, tintClouds } from "./render/dressing.ts";
import { Atmosphere } from "./render/atmosphere.ts";
import { Ambience } from "./render/ambience.ts";
import "./render/shaders.ts";
import { FOG_DENSITY, buildEnvironment, buildWorldMesh } from "./render/environment.ts";
import { Daylight, TIME_SETTINGS, type TimeSetting } from "./render/daylight.ts";
import { installRimLight, updateRimLight } from "./render/rim-light.ts";
import { CharacterRig, lookKey, type CharacterLook, type FlightFxEvent } from "./render/character.ts";
import type { MomentName } from "./render/moments.ts";
import { EnemyRig } from "./render/enemy.ts";
import { EmoteWheel } from "./emote-wheel.ts";
import { Effects, SKILL_HEX } from "./render/effects.ts";
import { isGreat } from "./render/spectacle.ts";
import { artLasts } from "./render/arts.ts";
import { hasEnd, windOf } from "./audio/powers.ts";
import { FINISH_INK, INK } from "./render/ink.ts";
import { Fracture } from "./render/fracture.ts";
import { FollowCamera } from "./render/camera.ts";
import { Impact, type ImpactTier, type InkLook } from "./render/impact.ts";
import { Afterimages } from "./render/afterimage.ts";
import { Input } from "./input.ts";
import { Audio, type SoundName } from "./audio/audio.ts";
import type { Mood } from "./audio/music.ts";
import { loadSettings, type Quality } from "./settings.ts";
import { SettingsPanel } from "./settings-panel.ts";
import { GearPanel, gearIcon, rank } from "./gear-panel.ts";
import { TestPanel } from "./test-panel.ts";
import { paintAhead } from "./paint-ahead.ts";
import { currentObjective, placeAt } from "./objectives.ts";
import { Hud, type CompassMark } from "./hud.ts";
import { Api, ApiError } from "./api.ts";
import { googleSignOut, renderGoogleButton } from "./google.ts";
import { Menus, describe } from "./menus.ts";
import {
  DungeonRedirect, OfflineSession, OnlineSession,
  type EnemyView, type OnlinePlayerInfo, type Place, type PlayerView, type Roster, type Session,
} from "./session.ts";

// --- Settings ----------------------------------------------------------------

const params = new URLSearchParams(location.search);

const settings = loadSettings();
interface QualityPreset { scale: number; maxScale: number; antialias: boolean; rings: number; segments: number; clouds: boolean; octaves: number }
const QUALITY: Record<Quality, QualityPreset> = {
  // Hardware scaling > 1 renders fewer pixels and upscales: the biggest win on integrated GPUs.
  low: { scale: 1.5, maxScale: 2.5, antialias: false, rings: 40, segments: 64, clouds: true, octaves: 2 },
  medium: { scale: 1, maxScale: 2, antialias: false, rings: 64, segments: 112, clouds: true, octaves: 4 },
  high: { scale: 1 / Math.min(2, window.devicePixelRatio || 1), maxScale: 1.5, antialias: true, rings: 96, segments: 160, clouds: true, octaves: 5 },
};
const qualityName = (["low", "medium", "high"] as const).find((q) => q === params.get("quality")) ?? settings.quality;
const quality = QUALITY[qualityName];

function serverUrl(): string | null {
  if (params.has("offline")) return null;
  const fromParam = params.get("server");
  if (fromParam) return fromParam;
  const fromEnv = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (fromEnv) return fromEnv;
  if (import.meta.env.DEV) return `ws://${location.hostname}:2567`;
  return null;
}

// --- Engine and scene ------------------------------------------------------------

const canvas = document.getElementById("game") as HTMLCanvasElement;
const engine = new Engine(canvas, quality.antialias, {
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: "high-performance",
}, false);
let scaling = quality.scale;
engine.setHardwareScalingLevel(scaling);

installRimLight();
const scene = new Scene(engine);
scene.skipPointerMovePicking = true;
// Same fog as the world shader, for everything drawn with standard materials (props, characters).
scene.fogMode = Scene.FOGMODE_EXP2;
scene.fogDensity = FOG_DENSITY;

// Sky light from above plus the sun or moon; the world clock (render/daylight.ts) moves and colours them.
const light = new HemisphericLight("sky", new Vector3(0.1, 1, 0.2), scene);
light.specular = Color3.Black();
const sun = new DirectionalLight("sun", new Vector3(-0.4, -0.62, -0.68), scene);
sun.specular = Color3.Black();
const daylight = new Daylight(scene, sun, light);
const forcedTime = params.get("time") as TimeSetting | null;

/** The static geometry currently shown: the overworld, or a dungeon arena. */
let world: World = getWorld();
let worldMesh = buildWorldMesh(scene, world);
const env = buildEnvironment(scene, daylight, { ...quality, graded: qualityName !== "low" });
const dressing = new Dressing(scene);
dressing.setWorld(world);
const follow = new FollowCamera(scene, world);
scene.activeCamera = follow.camera;
const atmosphere = new Atmosphere(scene, follow.camera, sun, qualityName);
const impact = new Impact(scene, follow);
const fracture = new Fracture(scene, follow);
const ghosts = new Afterimages(scene, qualityName !== "low", { low: 5, medium: 9, high: 14 }[qualityName]);
CharacterRig.graded = qualityName !== "low";
/** How fast the fight is running this frame: near nothing at the instant a power move lands. */
let pace = 1;
const ambience = new Ambience(scene, qualityName);
ambience.setWorld(world, true);
// Solid models throw shadows; flat ground only shows them; clouds do neither.
dressing.onMesh = (mesh, model) => {
  if (model.includes("/cloud_")) return;
  if (/hex_grass$|floor_|patch-|grass|flower/.test(model)) atmosphere.addReceiver(mesh);
  else atmosphere.addCaster(mesh);
};
/** Character and monster meshes already throwing shadows. */
const shadowed = new WeakSet<object>();
function castRigShadows() {
  if (!atmosphere.shadowsOn) return;
  const roots = [...rigs.values(), ...enemyRigs.values()].map((r) => r.root);
  if (preview) roots.push(preview.rig.root);
  for (const root of roots) {
    for (const mesh of root.getChildMeshes(false)) {
      if (shadowed.has(mesh) || !mesh.isVisible || mesh.name.includes("shadow")) continue;
      shadowed.add(mesh);
      atmosphere.addCaster(mesh);
    }
  }
}

function setWorld(next: World) {
  if (next === world) return;
  worldMesh.dispose(false, true);
  world = next;
  worldMesh = buildWorldMesh(scene, next);
  follow.world = next;
  dressing.setWorld(next);
  env.setCoasts(next === getWorld());
  daylight.mood = next === getWorld() ? "world" : "storm";
  ambience.setWorld(next, next === getWorld());
}

const audio = new Audio(settings);
daylight.onThunder = () => audio.play("thunder", null, 0, 0.8);
/** Buttons answer the mouse. */
document.addEventListener("pointerover", (e) => {
  const b = (e.target as Element).closest?.("button, .choice, select");
  if (b && !b.contains(e.relatedTarget as Node | null)) audio.play("hover");
});
document.addEventListener("click", (e) => { if ((e.target as Element).closest?.("button, .choice")) audio.play("click"); });

const input = new Input(canvas);
input.forceActive = params.has("test");
const hud = new Hud();
hud.restoreHelp();
const menus = new Menus();
const settingsPanel = new SettingsPanel(settings, qualityName, applySettings);
menus.onSettings = () => settingsPanel.open(() => {});
const menu = document.getElementById("menu") as HTMLDivElement;
const url = serverUrl();
const api = url ? new Api(url) : null;

function applySettings() {
  audio.setVolumes(settings);
  input.sensitivity = settings.sensitivity;
  input.invertY = settings.invertY;
  follow.baseFov = (settings.fov * Math.PI) / 180;
  follow.shakeScale = settings.shake;
  impact.style = settings.impact;
  fracture.strength = settings.impact === "off" ? 0 : settings.impact === "soft" ? 0.45 : 1;
  hud.damageNumbers = settings.damageNumbers;
}
applySettings();

input.on("KeyH", () => hud.toggleHelp());
window.addEventListener("keydown", (e) => {
  if (e.code === "F3") { e.preventDefault(); hud.toggleDebug(); }
});
window.addEventListener("resize", () => engine.resize());

// --- App state ------------------------------------------------------------------------

type Phase = "title" | "create" | "playing";
let phase: Phase = "title";
let session: Session | null = null;
const rigs = new Map<string, CharacterRig>();
let preview: { rig: CharacterRig; look: CharacterLook; since: number } | null = null;
const PREVIEW_SPOT = { x: -66, y: 3.4, z: 24 };

const enemyRigs = new Map<string, EnemyRig>();
let colossusRig: ColossusRig | null = null;
const effects = new Effects(scene, follow.camera, qualityName);
effects.arts.onGloom = effects.spectacle.onGloom = (amount: number, hex: string, seconds: number, x: number, z: number) => {
  // Felt in full nearby, not at all from across the island.
  const at = follow.camera.position, near = Math.min(1, Math.max(0, 1.5 - Math.hypot(x - at.x, z - at.z) / 60));
  if (near > 0.05) daylight.dim(amount * near, hex, seconds);
};
effects.spectacle.onFull = (id, x, y, z) => {
  const mine = id === session?.self()?.id;
  audio.play("full", mine ? null : { x, y, z }, 0, mine ? 1 : 0.5);
  if (mine) follow.punch(0.14, 0.03);
};
effects.arts.groundAt = effects.spectacle.groundAt = (x: number, y: number, z: number) => Math.max(SEA_LEVEL, groundHeightAt(world, x, z, y));
// The picture itself breaks for whoever did it; for the rest, only up close.
effects.arts.onCrack = (id, x, y, z, lead) => fracture.crack(id, x, y, z, lead, id === session?.self()?.id ? 40 : 13);
effects.arts.onShatter = (id) => fracture.shatter(id);
effects.arts.onPart = (id, x, y, z, angles) => fracture.part(x, y, z, angles, id === session?.self()?.id ? 70 : 22);
effects.arts.onBeat = (skill, id, x, y, z, strength) => {
  const at = { x, y, z };
  if (skill === "twin") audio.play("merge", at);
  else if (skill === "verdict") audio.play("toll", at, Math.round((strength - 0.12) / 0.03));
  else if (skill === "sever") audio.play("line", at);
  else if (skill === "mirror") audio.play("rift", at, Math.min(1, (strength - 0.25) * 4));
  else if (skill === "echoes") audio.play("also:cut", at, Math.round((strength - 0.16) / 0.05));
  else if (skill === "volley") audio.play("also:rain", at);
  else if (skill === "gates") audio.play("also:rise", at);
  else if (skill === "leviathan") audio.play("also:breach", at);
  else { audio.play("slam", at, 0.9); if (id === session?.self()?.id) { land(2, x, y + 1.2, z, SKILL_HEX.king, [], INK.slam); return; } }
  quake(x, y, z, strength * 0.5, 45);
};
/** Copies of whoever is casting, for the Five Echoes. */
effects.arts.own.onEcho = (id, echo) => { const rig = rigs.get(id); if (rig) ghosts.send(rig.root, echo); };
/** Latest positions by player id, for placing effects that name a player. */
const playerPos = new Map<string, { x: number; y: number; z: number; facing: number }>();

/** The character being played and where to return after a dungeon. */
let current: { character: CharacterSummary; worldRoomId: string } | null = null;
let roster: Roster | null = null;
let pendingInvite: string | null = null;
let pendingReady: string | null = null;
let partyPanelOpen = false;
let techPanelOpen = false;
let lockedEnemyId: string | null = null;
let onlinePlayersList: OnlinePlayerInfo[] = [];
let pingDownAt = 0;
let prevSelfPos: { x: number; y: number; z: number } | null = null;
let prevSelfTpCd = 0;
let lastLocalTpAt = 0;
/** Frames since start, for occasional work in the render loop. */
let shadowScan = 0;
/** Consecutive slow frame-rate windows (see adaptResolution). */
let slowWindows = 0;

function clearRigs() {
  for (const rig of rigs.values()) { ghosts.forget(rig.root); rig.dispose(); }
  for (const rig of enemyRigs.values()) rig.dispose();
  rigs.clear();
  enemyRigs.clear();
  colossusRig?.dispose();
  colossusRig = null;
  effects.clear();
  fracture.clear();
  playerPos.clear();
  prevSelfPos = null;
  prevSelfTpCd = 0;
}

/** What each level opens up, shown as you reach it. */
const LEVEL_NEWS: Record<number, string> = {
  [UNLOCK_LEVELS.boostDive]: "Hold Shift to boost, look down to dive",
  [UNLOCK_LEVELS.technique]: "A third mantle skill answers to F. Choose a technique with K, and visit the outfitter in the training yard",
  [UNLOCK_LEVELS.secondSkill]: "Your second mantle skill answers to 2, and your weapon's own art to B",
  [UNLOCK_LEVELS.upgradePath]: "Hold R to gather a great power. Z and X call the forbidden arts. Choose a mantle path with K. The Colossus will see you now",
};

/** What charms say when they act: words, colour, sound. */
const CHARM_SHOWS: Record<string, [string, string, SoundName]> = {
  "tidebound-shell": ["BLOW STORED", "#74d3e6", "tide"],
  "drowned-heart": ["THE HEART HOLDS", "#c3a6ff", "guardBreak"],
};
/** Plain, fine, masterwork, drowned (matches .q1 to .q4 in the stylesheet). */
const QUALITY_HEX = ["", "#dfe6e4", "#74d3e6", "#f2c265", "#c3a6ff"];

/** Something of yours came out of a fight. */
function showLoot(l: LootMessage) {
  const me = session?.self();
  if (!me) return;
  if (l.tokens) hud.found({ icon: "tokens", quality: 4, title: `${l.tokens} rim tokens`, line: `And ${l.marks} harbour marks`, hint: "The outfitter in the training yard trades them for the Colossus's own gear" });
  else if (l.marks) hud.popup(l.x, l.y, l.z, `+${l.marks} marks`, "marks");
  const def = l.item && gearDef(l.item.id);
  if (!l.item || !def) return;
  if (l.gained === "spare") { hud.found({ icon: gearIcon(def), quality: 1, title: def.name, line: "A copy no better than yours, broken down for marks", hint: "" }); return; }
  effects.loot(l.x, l.y, l.z, QUALITY_HEX[l.item.quality], l.item.quality, homeToSelf);
  audio.play("loot", null, l.item.quality - 1);
  hud.found({
    icon: gearIcon(def), quality: l.item.quality, title: def.name,
    line: def.slot === "charm" ? def.blurb : `${rank(l.item)}${l.gained === "better" ? ", better than the one you had" : ""}`,
    hint: l.worn ? "You're wearing it. Press I to see your gear" : session?.place === "colossus" ? "Press I to see it" : "Press I to compare and wear it",
  });
}

const at3 = (p: [number, number, number]) => ({ x: p[0], y: p[1], z: p[2] });

/** How far the camera steps back for an art. */
const ART_ROOM: Partial<Record<SkillFxKind, number>> = { sever: 0.7, mirror: 0.7, king: 1.9, echoes: 1, volley: 1.7, gates: 1.1, leviathan: 1.6 };
/** How long your own swing stays frozen as an ordinary blow lands. */
const feel = { stall: 0, thrownAt: -1e9, artUntil: 0 };
const ULTIMATES: ReadonlySet<SkillFxKind> = new Set(["riptide", "tempest", "colossal"]);

/** The monster a blow at (x, y, z) struck. */
function struckRig(x: number, y: number, z: number): EnemyRig | null {
  let best: EnemyRig | null = null, near = 9;
  for (const rig of enemyRigs.values()) {
    const p = rig.root.position, d = (p.x - x) ** 2 + (p.z - z) ** 2 + ((p.y - y) * 0.4) ** 2;
    if (d < near) { near = d; best = rig; }
  }
  return best;
}

/** One of your power moves lands: stop the world, ink the frame, throw the camera. */
function land(tier: ImpactTier, x: number, y: number, z: number, hex: string, struck: EnemyRig[], look: InkLook | null = null, power = !!look?.paper) {
  const me = session?.self(), own = me && rigs.get(me.id);
  audio.play("smash", null, power ? -tier : tier);
  if (tier > 1) audio.hush(tier * 0.09);
  impact.hit(tier, x, y, z, hex, [...(own ? [own.root] : []), ...struck.slice(0, 5).map((r) => r.root)], look);
}
const selfChest = new Vector3(), heartLean = new Vector3();
const homeToSelf = () => { const s = session?.self(); return s ? selfChest.set(s.x, s.y + 1.2, s.z) : null; };

/** Shake the camera for something heavy landing at (x, y, z), less the further away it is. */
function quake(x: number, y: number, z: number, strength: number, range: number) {
  const s = session?.self();
  if (!s) return;
  const near = 1 - Math.hypot(x - s.x, y - s.y, z - s.z) / range;
  if (near > 0) follow.punch(strength * near);
}

/** Whoever was close enough to have landed a blow at (x, y, z). */
function nearestFoe(x: number, y: number, z: number) {
  let best: { x: number; z: number } | null = null, near = 9;
  for (const e of session?.enemies() ?? []) {
    if (e.kind === "dummy" || e.state === EnemyState.Dead) continue;
    // One in the middle of a blow is likelier than one standing by.
    const d = Math.hypot(e.x - x, (e.y - y) * 0.5, e.z - z) - (e.state === EnemyState.Attack ? 4 : 0);
    if (d < near) { near = d; best = e; }
  }
  return best;
}

/** Turn the server's effect batch into visuals and HUD feedback. */
function handleFx(list: Fx[]) {
  const me = session?.self(), selfId = me?.id;
  /** What your own power moves did in this batch, which decides how hard the screen reacts. */
  const own = { rigs: [] as EnemyRig[], x: 0, y: 0, z: 0, near: Infinity, hits: 0, heavy: 0, broke: false, skill: null as Extract<Fx, { t: "skill" }> | null, climax: null as Extract<Fx, { t: "climax" }> | null };
  for (const f of list) {
    switch (f.t) {
      case "hit": {
        const mine = f.by === selfId;
        // The blade's own path says which way they're knocked and where the sparks go.
        const hand = rigs.get(f.by), swung = hand?.power.combo && hand.power.t < 0.15 ? hand.cut : null;
        effects.hit(f.x, f.y, f.z, { weak: !!f.weak, blocked: !!f.blocked, broke: !!f.broke, heavy: !!f.heavy, cut: swung });
        if (!f.heavy && hand) {
          const from = playerPos.get(f.by), l = from ? Math.hypot(f.x - from.x, f.z - from.z) || 1 : 1;
          if (from) struckRig(f.x, f.y - 1.5, f.z)?.jolt((f.x - from.x) / l + (swung?.x ?? 0) * 0.9, (f.z - from.z) / l + (swung?.z ?? 0) * 0.9);
        }
        if (f.heavy) {
          const rig = struckRig(f.x, f.y - 1.5, f.z), from = playerPos.get(f.by);
          if (rig && from) rig.strike(from.x, from.z);
        }
        if (mine) {
          own.hits++;
          // The blow nearest you is the one the screen centres on.
          const near = me ? Math.hypot(f.x - me.x, f.z - me.z) : 0;
          if (near < own.near) { own.near = near; own.x = f.x; own.y = f.y; own.z = f.z; }
          if (f.heavy) own.heavy++;
          const rig = struckRig(f.x, f.y - 1.5, f.z);
          if (rig) own.rigs.push(rig);
        }
        if (mine && f.broke) own.broke = true;
        audio.play(f.broke ? "guardBreak" : f.blocked ? "blocked" : "hit", f, f.weak ? 1 : 0, mine ? 1 : 0.6);
        if (mine) {
          const big = f.weak || f.broke;
          if (!f.heavy) {
            feel.stall = big ? 0.09 : f.blocked ? 0.03 : 0.055;
            // The view is knocked along with them.
            follow.punch(big ? 0.17 : 0.07, big ? 0.035 : 0.014, swung ? (swung.x * Math.cos(input.yaw) - swung.z * Math.sin(input.yaw)) * -0.011 : 0);
          }
          if (!f.blocked) { audio.play("tick", null, f.weak ? 1 : 0); hud.hitMarker(!!(big || f.heavy)); }
        }
        hud.popup(f.x, f.y, f.z, f.weak ? `${f.n} WEAK POINT` : f.blocked ? `${f.n} blocked` : String(f.n), f.weak ? "weak" : f.blocked ? "blocked" : "");
        if (f.broke) hud.popup(f.x, f.y + 0.5, f.z, "GUARD BREAK", "broke");
        break;
      }
      case "hurt": {
        const p = playerPos.get(f.id);
        if (p) { hud.popup(p.x, p.y + 2, p.z, `-${f.n}`, "hurt"); effects.hurt(p.x, p.y + 1.2, p.z); audio.play("hurt", p); }
        const hurt = session?.players().find((q) => q.id === f.id), foe = p ? nearestFoe(p.x, p.y, p.z) : null;
        if (p && hurt) {
          // Knocked away from whoever did it; from in front, if there is no telling.
          const ahead = { x: -Math.sin(p.facing), z: -Math.cos(p.facing) };
          rigs.get(f.id)?.flinch(foe ? p.x - foe.x : ahead.x, foe ? p.z - foe.z : ahead.z, f.n / Math.max(1, hurt.maxHp));
        }
        if (f.id === selfId) { hud.hurtFlash(); follow.punch(0.2, 0.02); }
        break;
      }
      case "shot": effects.shot(f.from, f.to); audio.play("shot", at3(f.from)); break;
      case "ring": 
        effects.ring(f.x, f.y, f.z, f.r, f.kind);
        if (f.kind === "telegraph") audio.play("warn", f, f.r);
        else if (f.kind === "tide") audio.play("tide", f);
        else if (f.kind === "revive") audio.play("revive", f);
        else if (f.kind !== "shrine") audio.play("shock", f, f.r);
        if (f.kind === "impact" || f.kind === "titan") quake(f.x, f.y, f.z, Math.min(0.5, 0.06 + f.r * 0.03), 18 + f.r * 3);
        break;
      case "bolt": effects.bolt(f.pts); audio.play("bolt", { x: f.pts[0], y: f.pts[1], z: f.pts[2] }, 0, 0.6); break;
      case "kill":
        effects.kill(f.x, f.y, f.z, f.xp ? homeToSelf : null);
        audio.play("kill", f);
        hud.popup(f.x, f.y, f.z, f.xp ? `+${f.xp} XP` : "", "xp");
        break;
      case "level": {
        const at = playerPos.get(f.id);
        rigs.get(f.id)?.cheer();
        if (at) { effects.levelUp(at.x, at.y, at.z); audio.play("level", f.id === selfId ? null : at); }
        if (f.id === selfId) hud.titleCard(`Level ${f.level}`, LEVEL_NEWS[f.level] ?? "", "level");
        else { const p = playerPos.get(f.id); if (p) hud.popup(p.x, p.y + 2.4, p.z, "Level up!", "xp"); }
        break;
      }
      case "down": { const p = playerPos.get(f.id); if (p) for (const e of enemyRigs.values()) if (Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z) < 16) e.gloat(); if (p) audio.play("down", f.id === selfId ? null : p); break; }
      case "parry": {
        const p = playerPos.get(f.id), rig = rigs.get(f.id);
        rig?.play(rig.key.startsWith("vanguard") ? "brace" : "deflect");
        if (p) { hud.popup(p.x, p.y + 2.2, p.z, f.stored > 1 ? `STORED ×${f.stored}` : "PARRY!", "weak"); effects.parry(p.x, p.y + 1.3, p.z); audio.play("parry", p); }
        if (f.id === selfId) { feel.stall = 0.12; follow.punch(0.15, 0.05); }
        break;
      }
      case "pin": effects.pin(f.x, f.y, f.z, f.kind); audio.play(f.kind === "arrow" ? "shot" : "blocked", f); break;
      case "crossfire": effects.crossfire(f.pts, f.mantle); audio.play("also:crossfire", { x: f.pts[0], y: f.pts[1], z: f.pts[2] }); break;
      case "breakwater":
        effects.ring(f.x, f.y, f.z, f.r, f.mantle === "tide" ? "tide" : f.mantle === "titan" ? "titan" : "impact");
        audio.play("surge", f);
        break;
      case "vault": {
        const p = playerPos.get(f.id);
        rigs.get(f.id)?.play("vault");
        if (p) hud.popup(p.x, p.y + 2.2, p.z, "VAULT!", "xp");
        if (p) audio.play("jump", p);
        break;
      }
      case "charm": {
        const c = CHARM_SHOWS[f.charm];
        if (c) { effects.charm(f.x, f.y, f.z, c[1]); hud.popup(f.x, f.y + 1.2, f.z, c[0], "weak"); audio.play(c[2], f); }
        if (f.id === selfId && f.charm === "drowned-heart") follow.punch(0.35, 0.05);
        break;
      }
      case "boulder": effects.boulder(f.from, f.to, f.r); break;
      case "teleport":
        if (f.id !== selfId || performance.now() - lastLocalTpAt > 600) {
          effects.teleport(f.from, f.to, f.mantle);
          audio.play("blink", at3(f.to));
        }
        break;
      case "windup": {
        rigs.get(f.id)?.windUp(f.skill, f.s);
        effects.charge(f.id, f.skill, f.s, () => playerPos.get(f.id));
        audio.play(windOf(f.skill), f.id === selfId ? null : playerPos.get(f.id) ?? null, Math.max(0.12, f.s));
        if (f.id === selfId && ULTIMATES.has(f.skill)) {
          follow.closeUp(f.s);
          hud.cutIn(MANTLE_ULTIMATES[me!.mantle]?.name ?? "", SKILL_HEX[f.skill]);
        }
        if (isArt(f.skill)) {
          if (f.skill === "sunfall") audio.play("roar", f.id === selfId ? null : playerPos.get(f.id) ?? null, f.s);
          if (f.id === selfId) {
            hud.cutIn(ART[f.skill].name, SKILL_HEX[f.skill]);
            follow.stepBack(ART_ROOM[f.skill] ?? 1.35, artLasts(f.skill) + 0.7);
            feel.artUntil = performance.now() + artLasts(f.skill) * 1000 + 500;
          }
        }
        break;
      }
      case "gather": {
        const on = f.s > 0;
        rigs.get(f.id)?.gather(f.skill, on);
        if (on && isGreat(f.skill)) effects.spectacle.gather(f.id, f.skill, () => playerPos.get(f.id));
        else { effects.spectacle.drop(f.id); effects.arts.drop(f.id); }
        if (on) audio.play("gather", f.id === selfId ? null : playerPos.get(f.id) ?? null, f.skill === "spear" ? 1 : f.skill === "moon" ? 2 : 3, f.id === selfId ? 1 : 0.5);
        if (f.id === selfId) { hud.gathering(on); follow.stepBack(on ? 1 : 0); if (!on) feel.artUntil = 0; }
        break;
      }
      case "climax": {
        if (isArt(f.skill)) effects.arts.climax(f); else effects.spectacle.climax(f);
        if (hasEnd(f.skill)) audio.play(`end:${f.skill}`, f);
        if (f.id === selfId) own.climax = f;
        quake(f.x, f.y, f.z, 0.2 + 0.35 * f.k, 25 + f.r * 3);
        break;
      }
      case "skill": {
        if (f.id === selfId && isGreat(f.skill)) { hud.gathering(false); follow.stepBack(0.8, GREAT_FLIGHT[f.skill] + GREAT_LINGER[f.skill] + 0.8); }
        rigs.get(f.id)?.triggerSkill(f.skill);
        effects.skillFx(f);
        audio.play(`go:${f.skill}`, f);
        if (f.id === selfId) {
          own.skill = f;
          follow.release();
          follow.punch(0.16, 0.03);
        } else if (f.skill === "slam" || f.skill === "colossal" || f.skill === "tempest") quake(f.x, f.y, f.z, 0.3, 35);
        break;
      }
    }
  }
  const { skill, hits, heavy, climax } = own;
  const at = hits ? { x: own.x, y: own.y - 0.4, z: own.z } : null;
  if (skill?.skill === "hurl") feel.thrownAt = performance.now();
  if (climax && isArt(climax.skill)) {
    feel.artUntil = 0;
    land(3, climax.x, climax.y + 1.5, climax.z, SKILL_HEX[climax.skill], own.rigs, INK[climax.skill]);
  }
  // What an art does on the way to its last blow leaves the screen alone, so that the last blow has it to itself.
  else if (performance.now() < feel.artUntil) return;
  else if (climax && isGreat(climax.skill)) land(3, climax.x, climax.y + 1.5, climax.z, SKILL_HEX[climax.skill], own.rigs, INK[climax.skill]);
  else if (climax) land(2, climax.x, climax.y + 1.5, climax.z, SKILL_HEX[climax.skill], own.rigs, INK[climax.skill]);
  else if (skill && ULTIMATES.has(skill.skill)) land(3, skill.x, skill.y + 1.2, skill.z, SKILL_HEX[skill.skill], own.rigs, INK[skill.skill]);
  // A slam always has the ground to hit; the rest need someone in the way.
  else if (skill && (at || skill.skill === "slam") && skill.skill !== "grasp") land(2, at?.x ?? skill.x, at?.y ?? skill.y + 0.6, at?.z ?? skill.z, SKILL_HEX[skill.skill], own.rigs, INK[skill.skill]);
  // A thrown boulder gets there a moment after the throw.
  else if (at && heavy && performance.now() - feel.thrownAt < 800) { feel.thrownAt = -1e9; audio.play("end:hurl", at); land(2, at.x, at.y, at.z, SKILL_HEX.hurl, own.rigs, INK.hurl); }
  else if (at && (heavy || own.broke)) land(own.broke || heavy > 2 ? 2 : 1, at.x, at.y, at.z, "#ffb04d", own.rigs, FINISH_INK[me?.classId ?? ""] ?? null);
}

function setPreview(look: CharacterLook | null) {
  if (preview && look && lookKey(preview.look) === lookKey(look)) return;
  preview?.rig.dispose();
  preview = look ? { rig: new CharacterRig(scene, look), look: { ...look }, since: performance.now() } : null;
}

const draftLook = (d: Omit<CharacterDraft, "name">): CharacterLook & { mantle: string } => ({
  classId: d.classId, origin: d.origin, skin: d.appearance.skin, hair: d.appearance.hair, outfit: d.appearance.outfit, mantle: d.mantle,
});

// --- Screens --------------------------------------------------------------------------------

async function boot() {
  if (!api || !url) { showSignIn(); return; }
  menus.loading("Connecting to First Harbour…");
  let config: Awaited<ReturnType<Api["config"]>>;
  try {
    config = await api.config();
  } catch {
    menus.message("The game server isn't reachable right now.", [
      { label: "Try again", primary: true, run: () => void boot() },
      { label: "Fly solo", run: () => void playSolo() },
    ]);
    return;
  }
  if (api.sessionToken) {
    try { await showCharacters(); return; }
    catch (err) { if (!(err instanceof ApiError && err.status === 401)) console.warn(err); }
  }
  showSignIn(config);
}

function showSignIn(config?: { googleClientId: string | null; devLogin: boolean }, error?: string) {
  phase = "title";
  setPreview(null);
  const slot = menus.signIn({
    googleSlot: !!config?.googleClientId,
    devLogin: !!config?.devLogin,
    error: error ?? (api ? undefined : "No game server is configured, so you can only fly solo."),
    onDev: async (player) => { await api!.signInDev(player); await showCharacters(); },
    onSolo: () => void playSolo(),
  });
  if (slot && config?.googleClientId) {
    renderGoogleButton(slot, config.googleClientId, async (credential) => {
      menus.loading("Signing in…");
      try { await api!.signInWithGoogle(credential); await showCharacters(); }
      catch (err) { showSignIn(config, (err as Error).message); }
    }).catch((err) => { slot.textContent = (err as Error).message; });
  }
}

async function showCharacters(error?: string) {
  phase = "title";
  setPreview(null);
  const { characters, max } = await api!.characters();
  if (characters.length === 0) { showCreate(false); return; }
  menus.characters({
    list: characters,
    max,
    error,
    onPlay: (c) => play(c),
    onDelete: async (c) => { await api!.deleteCharacter(c.id); await showCharacters(); },
    onCreate: () => showCreate(true),
    onSignOut: () => void signOut(),
  });
}

function showCreate(canGoBack: boolean) {
  phase = "create";
  menus.create({
    canGoBack,
    onChange: (d) => setPreview(draftLook(d)),
    onSubmit: async (d) => { const c = await api!.createCharacter(d); await play(c); },
    onBack: () => void showCharacters(),
  });
}

/** Join the overworld (or a specific room), following the server back into a live dungeon if needed. */
async function connect(c: CharacterSummary, target?: { roomId: string; place: Place }): Promise<OnlineSession> {
  try {
    return await OnlineSession.connect(url!, api!.sessionToken!, c.id, target);
  } catch (err) {
    if (err instanceof DungeonRedirect) {
      hud.notice("Your party is still in the Drowned Colossus — rejoining.");
      return OnlineSession.connect(url!, api!.sessionToken!, c.id, { roomId: err.roomId, place: "colossus" });
    }
    throw err;
  }
}

async function play(c: CharacterSummary) {
  menus.loading(`Entering First Harbour as ${c.name}…`);
  try {
    const online = await connect(c);
    current = { character: c, worldRoomId: online.place === "world" ? online.roomId : "" };
    enterWorld(online, `${c.name} · ${describe(c)}`);
  } catch (err) {
    const message = (err as Error).message || "Couldn't join the world.";
    await showCharacters(message).catch(() => showSignIn(undefined, message));
  }
}

async function playSolo() {
  const draft = randomDraft();
  current = null;
  enterWorld(new OfflineSession("Traveller", draftLook(draft), url ? "not signed in" : "no server configured"), "Solo flight");
}

/** Wire a session's server events to the HUD, menus and transfers. */
function attach(s: Session) {
  testPanel.reset();
  s.onFx = handleFx;
  s.onNotice = (text) => {
    if (/^Level \d/.test(text)) return; // the level-up card says it
    hud.notice(text);
    audio.play("notice");
  };
  s.onParty = (r) => {
    roster = r;
    effects.setRally(r?.rally ?? null);
    if (partyPanelOpen) renderPartyPanel();
  };
  s.onPing = (ping: PingMessage) => {
    effects.ping(ping.x, ping.y, ping.z, ping.kind);
    audio.play("ping", ping);
    hud.addPing(ping);
  };
  s.onOnlinePlayers = (list) => {
    onlinePlayersList = list;
    if (partyPanelOpen) renderPartyPanel();
  };
  s.onInvite = (from) => {
    pendingInvite = from;
    audio.play("notice");
    hud.notice(`${from} invites you to their party. Press Y to join or N to decline.`);
  };
  s.onReadyCheck = (leader) => {
    pendingReady = leader;
    audio.play("notice");
    hud.notice(`${leader} is ready to face the Drowned Colossus. Press Y when you're ready.`);
  };
  s.onGear = () => gearPanel.render();
  s.onLoot = showLoot;
  s.onForged = (id) => { audio.play("forge"); gearPanel.flash(id); };
  s.onTransfer = (roomId, kind) => void transfer(roomId, kind);
  s.onCleared = (time, xp) => {
    for (const rig of rigs.values()) rig.cheer();
    hud.titleCard("The Colossus falls", `${time}, +${xp} XP`, "victory");
    audio.play("victory");
  };
  if (s instanceof OnlineSession) {
    roster = s.roster;
    const c = current?.character;
    s.onDisconnect = (last, reason) => {
      clearRigs();
      setWorld(getWorld());
      session = new OfflineSession(c?.name ?? "Traveller", c ? draftLook(c) : draftLook(randomDraft()), `${reason}. Use the menu to rejoin.`, s.place === "world" ? last : undefined);
      hud.notice(`Connection lost: ${reason}. You're flying solo until you rejoin from the menu.`);
    };
  }
}

function enterWorld(s: Session, title: string) {
  document.getElementById("fade")!.classList.remove("on");
  visited.clear();
  hereId = "";
  session = s;
  attach(s);
  setWorld(s.world);
  phase = "playing";
  setPreview(null);
  menus.hide();
  hud.show(title);
  input.lock();
  canvas.focus();
  // Pointer lock can be refused (no recent click); the menu then offers a button to start.
  setTimeout(() => { if (phase === "playing" && !input.locked && !partyPanelOpen && !gearPanel.isOpen && !testPanel.isOpen && !settingsPanel.isOpen) menu.hidden = false; }, 300);
  document.getElementById("menu-test")!.hidden = !canTest();
  if (canTest()) hud.notice("Press T to switch between every class, mantle and power");
}

/** Move between the overworld and a dungeon: leave this room, join the next. */
async function transfer(roomId: string, kind: "world" | "colossus") {
  if (!current || !(session instanceof OnlineSession)) return;
  const fade = document.getElementById("fade")!;
  fade.classList.add("on");
  const from = session;
  wheel.close();
  if (from.place === "world") current.worldRoomId = from.roomId;
  pendingReady = null;
  session = null;
  clearRigs();
  await from.dispose();
  hud.clearCards();
  hereId = "";
  try {
    const target = kind === "colossus" ? { roomId, place: "colossus" as const } : { roomId: roomId || current.worldRoomId, place: "world" as const };
    const next = await connect(current.character, target);
    if (next.place === "world") current.worldRoomId = next.roomId;
    session = next;
    attach(next);
    setWorld(next.world);
    if (next.place === "colossus") hud.titleCard("The Drowned Colossus", "Break the anchors that hold it upright", "boss");
  } catch (err) {
    hud.notice(`Couldn't get there: ${(err as Error).message}. Rejoining the world.`);
    const back = await connect(current.character).catch(() => null);
    if (back) { session = back; attach(back); setWorld(back.world); }
    else await leaveWorld().then(() => showCharacters("Lost the connection.")).catch(() => boot());
  } finally {
    fade.classList.remove("on");
  }
}

async function leaveWorld() {
  phase = "title";
  wheel.close();
  menu.hidden = true;
  closePartyPanel(false);
  closeTechPanel(false);
  closeGearPanel(false);
  closeTestPanel(false);
  hud.hide();
  const s = session;
  session = null;
  roster = null;
  lockedEnemyId = null;
  onlinePlayersList = [];
  pendingInvite = null;
  pendingReady = null;
  clearRigs();
  setWorld(getWorld());
  if (document.pointerLockElement) document.exitPointerLock();
  await s?.dispose();
}

// --- Party panel (P) and quick replies (Y / N) -----------------------------------------

const partyPanel = document.getElementById("party-panel") as HTMLDivElement;
/** Players already invited from the panel (kept across refreshes). */
const invited = new Set<string>();
let partyPanelRendered = 0;

function renderPartyPanel() {
  partyPanelRendered = performance.now();
  const s = session;
  const members = document.getElementById("party-members")!;
  const nearby = document.getElementById("party-nearby")!;
  const selfId = s instanceof OnlineSession ? s.sessionId : "";
  const isLeader = !!roster?.members.find((m) => m.sessionId === selfId)?.leader;
  const leaderMember = roster?.members.find((m) => m.leader);
  const myRoomId = s instanceof OnlineSession ? s.roomId : null;

  members.replaceChildren(...(roster?.members ?? []).map((m) => {
    const li = document.createElement("li");
    li.className = "character";
    const where = m.sessionId === selfId ? "You" : m.roomId === myRoomId ? "Same world" : m.roomId ? "Other world" : "Away";
    li.innerHTML = `<span class="who"><strong class="${m.leader ? "leader" : ""}"></strong><small>${where}</small></span>`;
    li.querySelector("strong")!.textContent = m.name;
    if (isLeader && m.sessionId !== selfId) {
      const promote = document.createElement("button");
      promote.className = "secondary";
      promote.textContent = "Promote";
      promote.onclick = () => (session as OnlineSession).send("party:promote", { characterId: m.id });
      li.append(promote);
    }
    return li;
  }));
  document.getElementById("party-empty")!.hidden = !!roster;
  (document.getElementById("party-leave") as HTMLButtonElement).hidden = !roster;
  (document.getElementById("party-leader-tools") as HTMLDivElement).hidden = !(roster && isLeader);
  const joinLeaderBtn = document.getElementById("party-join-leader") as HTMLButtonElement;
  joinLeaderBtn.hidden = !(roster && !isLeader && s instanceof OnlineSession && s.place === "world" && leaderMember?.roomId && leaderMember.roomId !== s.roomId);

  const inPartyNames = new Set((roster?.members ?? []).map((m) => m.name));
  const inParty = new Set((roster?.members ?? []).map((m) => m.sessionId));
  const others = (s?.players() ?? []).filter((p) => !p.isSelf && !inParty.has(p.id));
  const me = s?.self();
  others.sort((a, b) => (me ? Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z) : 0));
  const rows: HTMLLIElement[] = others.slice(0, 12).map((p) => {
    const li = document.createElement("li");
    li.className = "character";
    const dist = me ? Math.round(Math.hypot(p.x - me.x, p.z - me.z)) : 0;
    li.innerHTML = `<span class="who"><strong></strong><small>Level ${p.level} · ${dist} m away</small></span>`;
    li.querySelector("strong")!.textContent = p.name;
    const invite = document.createElement("button");
    invite.className = "secondary";
    invite.textContent = invited.has(p.id) ? "Invited" : "Invite";
    invite.disabled = invited.has(p.id);
    invite.onclick = () => { (session as OnlineSession).send("party:invite", { sessionId: p.id }); invited.add(p.id); invite.disabled = true; invite.textContent = "Invited"; };
    li.append(invite);
    return li;
  });
  const localNames = new Set(others.map((p) => p.name));
  for (const op of onlinePlayersList) {
    if (localNames.has(op.name) || inPartyNames.has(op.name) || op.inParty) continue;
    const li = document.createElement("li");
    li.className = "character";
    li.innerHTML = `<span class="who"><strong></strong><small>Level ${op.level} · other world copy</small></span>`;
    li.querySelector("strong")!.textContent = op.name;
    const invite = document.createElement("button");
    invite.className = "secondary";
    const key = `char:${op.id}`;
    invite.textContent = invited.has(key) ? "Invited" : "Invite";
    invite.disabled = invited.has(key);
    invite.onclick = () => { (session as OnlineSession).send("party:invite", { characterId: op.id }); invited.add(key); invite.disabled = true; invite.textContent = "Invited"; };
    li.append(invite);
    rows.push(li);
  }
  nearby.replaceChildren(...rows);
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = s instanceof OnlineSession ? "No other players online right now." : "Parties need the game server.";
    nearby.append(li);
  }
}

const techPanel = document.getElementById("tech-panel") as HTMLDivElement;

function renderTechPanel() {
  const self = session?.self();
  if (!self) return;
  const list = document.getElementById("tech-list")!;
  const pathList = document.getElementById("path-list")!;
  const intro = document.getElementById("tech-intro")!;
  intro.textContent = `Customise your ${self.classId} signature technique and ${MANTLES.find((m) => m.id === self.mantle)?.name ?? self.mantle} mantle upgrade path.`;
  const techLocked = self.level < UNLOCK_LEVELS.technique;
  const pathLocked = self.level < UNLOCK_LEVELS.upgradePath;
  list.replaceChildren(...techniquesForClass(self.classId).map((t) => {
    const li = document.createElement("li");
    li.className = "character";
    const { title } = techniqueDisplay(t.id, self.classId, self.mantle);
    const active = self.technique === t.id;
    li.innerHTML = `<span class="who"><strong></strong><small></small></span>`;
    li.querySelector("strong")!.textContent = title;
    li.querySelector("small")!.textContent = `${t.effect} Rewards: ${t.rewards}`;
    const btn = document.createElement("button");
    btn.className = active && !techLocked ? "primary" : "secondary";
    btn.textContent = techLocked ? `Lv ${UNLOCK_LEVELS.technique}` : active ? "Equipped" : "Equip";
    btn.disabled = techLocked || active || !(session instanceof OnlineSession);
    btn.onclick = () => {
      if (session instanceof OnlineSession) {
        session.send("technique:set", { id: t.id });
        hud.notice(`Equipped ${title}.`);
        closeTechPanel();
      }
    };
    li.append(btn);
    return li;
  }));
  pathList.replaceChildren(...pathsForMantle(self.mantle).map((p) => {
    const li = document.createElement("li");
    li.className = "character";
    const active = self.mantlePath === p.id;
    li.innerHTML = `<span class="who"><strong></strong><small></small></span>`;
    li.querySelector("strong")!.textContent = p.name;
    li.querySelector("small")!.textContent = p.effect;
    const btn = document.createElement("button");
    btn.className = active && !pathLocked ? "primary" : "secondary";
    btn.textContent = pathLocked ? `Lv ${UNLOCK_LEVELS.upgradePath}` : active ? "Active" : "Select";
    btn.disabled = pathLocked || active || !(session instanceof OnlineSession);
    btn.onclick = () => {
      if (session instanceof OnlineSession) {
        session.send("mantle-path:set", { id: p.id });
        hud.notice(`Selected ${p.name}.`);
        closeTechPanel();
      }
    };
    li.append(btn);
    return li;
  }));
}

function openTechPanel() {
  if (phase !== "playing") return;
  techPanelOpen = true;
  partyPanelOpen = false;
  partyPanel.hidden = true;
  testPanel.close();
  gearPanel.close();
  menu.hidden = true;
  renderTechPanel();
  audio.play("open");
  techPanel.hidden = false;
  if (document.pointerLockElement) document.exitPointerLock();
}

function closeTechPanel(relock = true) {
  if (techPanelOpen) audio.play("close");
  techPanelOpen = false;
  techPanel.hidden = true;
  if (relock && phase === "playing") { input.lock(); canvas.focus(); }
}

input.on("KeyK", () => (techPanelOpen ? closeTechPanel() : openTechPanel()));
document.getElementById("tech-close")!.addEventListener("click", () => closeTechPanel());
document.getElementById("menu-tech")!.addEventListener("click", () => openTechPanel());

// --- Emotes (hold J, or the key under Esc) ---

const wheel = new EmoteWheel();
wheel.onTurn = () => audio.play("hover");
wheel.onClose = (id) => {
  input.borrowed = null;
  if (!id) { audio.play("close"); return; }
  const self = session?.self();
  if (self && canEmote(self)) { audio.play("click"); session!.emote(id); } else hud.notice("Stand still on the ground to emote.");
};
for (const key of ["KeyJ", "Backquote"]) {
  input.on(key, () => {
    if (wheel.isOpen) { wheel.close(); return; }
    if (phase !== "playing" || !session || !input.locked || (session.self()?.downTime ?? 1) > 0) return;
    input.borrowed = { move: (x, y) => wheel.move(x, y), button: (n) => (n === 0 ? wheel.choose() : wheel.close()), digit: (n) => wheel.choose(n - 1) };
    wheel.open();
    audio.play("open");
  });
  input.on(`${key}:up`, () => wheel.release());
}
// Walking off closes it; so does anything that takes the mouse away.
for (const key of ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyQ"]) input.on(key, () => wheel.close());
document.addEventListener("pointerlockchange", () => { if (!input.locked) wheel.close(); });
window.addEventListener("blur", () => wheel.close());

/** Which part of whose emote was last heard. */
const heardEmote = new Map<string, string>();
/** The jig's tune goes with the steps, a bar at a time, and stops when they do. */
const BAR = 0.8;
function emoteSound(p: PlayerView, rig: CharacterRig) {
  const n = EMOTES.findIndex((e) => e.id === p.emote);
  const lap = p.emote === "dance" && rig.moment.name === "dance" ? rig.moment.lap : -1, bar = lap < 0 ? -1 : Math.floor(lap / BAR);
  const now = `${p.emoteCount}:${bar}`, was = heardEmote.get(p.id);
  if (now === was) return;
  heardEmote.set(p.id, now);
  if (was === undefined || n < 0) return;
  if (bar >= 0) audio.play("jig", p.isSelf ? null : p, bar, p.isSelf ? 1 : 0.8);
  else if (!was.startsWith(`${p.emoteCount}:`) && p.emote !== "dance") audio.play("emote", p.isSelf ? null : p, n, p.isSelf ? 1 : 0.8);
}

// --- Test characters only: any power, at once (T) ---

const canTest = () => session instanceof OnlineSession && !!current?.character.tester;
const testPanel = new TestPanel({
  self: () => session?.self(),
  inDungeon: () => session?.place === "colossus",
  send: (type, payload) => { if (session instanceof OnlineSession) session.send(type, payload); },
  close: () => closeTestPanel(),
});

function openTestPanel() {
  if (phase !== "playing" || !canTest()) return;
  partyPanelOpen = techPanelOpen = false;
  partyPanel.hidden = techPanel.hidden = menu.hidden = true;
  gearPanel.close();
  testPanel.open();
  audio.play("open");
  if (document.pointerLockElement) document.exitPointerLock();
}

function closeTestPanel(relock = true) {
  if (testPanel.isOpen) audio.play("close");
  testPanel.close();
  if (relock && phase === "playing") { input.lock(); canvas.focus(); }
}

input.on("KeyT", () => (testPanel.isOpen ? closeTestPanel() : openTestPanel()));
window.addEventListener("keydown", (e) => { if (e.code === "Escape" && testPanel.isOpen) closeTestPanel(); });
document.getElementById("test-close")!.addEventListener("click", () => closeTestPanel());
document.getElementById("menu-test")!.addEventListener("click", () => openTestPanel());

// --- Gear (I, or E at the outfitter) ---

const withOutfitter = () => { const p = session?.self(); return session?.place === "world" && !!p && p.downTime <= 0 && atOutfitter(p); };
const gearPanel = new GearPanel({
  gear: () => session?.gear ?? null,
  self: () => session?.self(),
  atOutfitter: withOutfitter,
  inDungeon: () => session?.place === "colossus",
  send: (type, payload) => { if (session instanceof OnlineSession) session.send(type, payload); },
});

function openGearPanel() {
  if (phase !== "playing" || !session) return;
  partyPanelOpen = techPanelOpen = false;
  partyPanel.hidden = techPanel.hidden = menu.hidden = true;
  testPanel.close();
  gearPanel.open();
  document.getElementById("finds")!.replaceChildren(); // it's all in the panel
  audio.play("open");
  if (document.pointerLockElement) document.exitPointerLock();
}

function closeGearPanel(relock = true) {
  if (gearPanel.isOpen) audio.play("close");
  gearPanel.close();
  if (relock && phase === "playing") { input.lock(); canvas.focus(); }
}

input.on("KeyI", () => (gearPanel.isOpen ? closeGearPanel() : openGearPanel()));
input.on("KeyE", () => { if (atCounter && !gearPanel.isOpen) openGearPanel(); });
window.addEventListener("keydown", (e) => { if (e.code === "Escape" && gearPanel.isOpen) closeGearPanel(); });
document.getElementById("gear-close")!.addEventListener("click", () => closeGearPanel());
document.getElementById("menu-gear")!.addEventListener("click", () => openGearPanel());

function openPartyPanel() {
  if (phase !== "playing") return;
  partyPanelOpen = true;
  techPanelOpen = false;
  techPanel.hidden = true;
  testPanel.close();
  gearPanel.close();
  menu.hidden = true;
  if (session instanceof OnlineSession) session.send("party:online");
  renderPartyPanel();
  audio.play("open");
  partyPanel.hidden = false;
  if (document.pointerLockElement) document.exitPointerLock();
}

function toggleLockOn(cycle = false) {
  const s = session;
  const self = s?.self();
  if (!s || !self) return;
  if (lockedEnemyId && !cycle) { lockedEnemyId = null; return; }
  const enemies = s.enemies().filter((e) => e.state !== EnemyState.Dead && Math.hypot(e.x - self.x, e.y - self.y, e.z - self.z) <= 45);
  const cp = Math.cos(input.pitch);
  const fx = Math.sin(input.yaw) * cp, fy = Math.sin(input.pitch), fz = Math.cos(input.yaw) * cp;
  const visible = enemies.filter((e) => {
    const h = ENEMY_SIZE[e.kind]?.height ?? 1.5;
    const r = ENEMY_SIZE[e.kind]?.radius ?? 1;
    const dx = e.x - self.x, dy = e.y + h * 0.5 - (self.y + 1.2), dz = e.z - self.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    if ((dx * fx + dy * fy + dz * fz) / d < 0.35) return false;
    return raycast(world, { x: self.x, y: self.y + 1.2, z: self.z }, { x: dx / d, y: dy / d, z: dz / d }, d) >= d - r - 0.5;
  }).sort((a, b) => Math.hypot(a.x - self.x, a.z - self.z) - Math.hypot(b.x - self.x, b.z - self.z));
  if (!visible.length) { lockedEnemyId = null; return; }
  const idx = lockedEnemyId ? visible.findIndex((e) => e.id === lockedEnemyId) : -1;
  lockedEnemyId = visible[(idx + 1) % visible.length].id;
}

function sendContextPing(isHold: boolean) {
  if (!(session instanceof OnlineSession)) return;
  const self = session.self();
  if (!self) return;
  if (isHold) {
    session.send("ping", { kind: "rally" as PingKind, x: self.x, y: self.y, z: self.z });
    return;
  }
  const cp = Math.cos(input.pitch);
  const dir = { x: Math.sin(input.yaw) * cp, y: Math.sin(input.pitch), z: Math.cos(input.yaw) * cp };
  const ox = self.x, oy = self.y + 1.3, oz = self.z;
  // Check downed ally near aim.
  const downed = session.players().find((p) => {
    if (p.isSelf || p.downTime <= 0) return false;
    const dx = p.x - ox, dy = p.y + 0.6 - oy, dz = p.z - oz;
    const along = dx * dir.x + dy * dir.y + dz * dir.z;
    return along > 0 && along < 45 && Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along) < 2.2;
  });
  if (downed) { session.send("ping", { kind: "revive", x: downed.x, y: downed.y, z: downed.z }); return; }
  // Check enemy near aim or locked target.
  const aimed = (lockedEnemyId ? session.enemies().find((e) => e.id === lockedEnemyId) : undefined) ?? session.enemies().find((e) => {
    if (e.state === EnemyState.Dead) return false;
    const size = ENEMY_SIZE[e.kind] ?? { radius: 1, height: 1.5 };
    const dx = e.x - ox, dy = e.y + size.height * 0.5 - oy, dz = e.z - oz;
    const along = dx * dir.x + dy * dir.y + dz * dir.z;
    return along > 0 && along < 50 && Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along) < size.radius + 1.2;
  });
  if (aimed) {
    const kind: PingKind = aimed.state === EnemyState.Exposed || aimed.state === EnemyState.Stagger ? "weak" : "target";
    session.send("ping", { kind, x: aimed.x, y: aimed.y + (ENEMY_SIZE[aimed.kind]?.height ?? 1.5), z: aimed.z, targetId: aimed.id });
    return;
  }
  const hit = Math.min(45, raycast(world, { x: ox, y: oy, z: oz }, dir, 45));
  session.send("ping", { kind: "ping", x: ox + dir.x * hit, y: oy + dir.y * hit, z: oz + dir.z * hit });
}

input.on("Tab", () => toggleLockOn(true));
input.on("KeyV", () => toggleLockOn(false));
input.on("MiddleMouse", () => { pingDownAt = performance.now(); });
input.on("MiddleMouse:up", () => { if (pingDownAt) { sendContextPing(performance.now() - pingDownAt >= 350); pingDownAt = 0; } });
input.on("KeyG", () => { pingDownAt = performance.now(); });
input.on("KeyG:up", () => { if (pingDownAt) { sendContextPing(performance.now() - pingDownAt >= 350); pingDownAt = 0; } });
document.getElementById("party-rally")!.addEventListener("click", () => {
  if (session instanceof OnlineSession) session.send("party:rally", {});
});
document.getElementById("party-clear-rally")!.addEventListener("click", () => {
  if (session instanceof OnlineSession) session.send("party:rally", { clear: true });
});
document.getElementById("party-join-leader")!.addEventListener("click", () => {
  if (session instanceof OnlineSession) { session.send("party:join-leader"); closePartyPanel(false); }
});
document.getElementById("party-invite-form")!.addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = document.getElementById("party-invite-name") as HTMLInputElement;
  const name = inp.value.trim();
  if (name && session instanceof OnlineSession) {
    session.send("party:invite", { name });
    inp.value = "";
  }
});

function closePartyPanel(relock = true) {
  partyPanelOpen = false;
  partyPanel.hidden = true;
  if (relock && phase === "playing") { input.lock(); canvas.focus(); }
}

input.on("KeyP", () => (partyPanelOpen ? closePartyPanel() : openPartyPanel()));
input.on("KeyY", () => {
  if (!(session instanceof OnlineSession)) return;
  if (pendingInvite) { session.send("party:accept"); pendingInvite = null; }
  else if (pendingReady) { session.send("party:ready"); hud.notice("You're ready."); pendingReady = null; }
});
input.on("KeyN", () => {
  if (!(session instanceof OnlineSession) || !pendingInvite) return;
  session.send("party:decline");
  hud.notice(`You declined ${pendingInvite}'s invitation.`);
  pendingInvite = null;
});
document.getElementById("party-close")!.addEventListener("click", () => closePartyPanel());
document.getElementById("party-leave")!.addEventListener("click", () => {
  if (session instanceof OnlineSession) session.send("party:leave");
});
document.getElementById("menu-party")!.addEventListener("click", () => openPartyPanel());
document.getElementById("menu-dungeon")!.addEventListener("click", () => {
  if (session instanceof OnlineSession && session.place === "colossus") session.send("dungeon:leave");
  menu.hidden = true;
});

async function signOut() {
  await leaveWorld();
  api?.setToken(null);
  googleSignOut();
  await boot();
}

// In-game menu: appears whenever the mouse is released (Esc).
document.addEventListener("pointerlockchange", () => {
  if (phase !== "playing") return;
  menu.hidden = input.locked || partyPanelOpen || techPanelOpen || gearPanel.isOpen || testPanel.isOpen || settingsPanel.isOpen;
  (document.getElementById("menu-dungeon") as HTMLButtonElement).hidden = !(session instanceof OnlineSession && session.place === "colossus");
});
document.getElementById("menu-resume")!.addEventListener("click", () => { input.lock(); canvas.focus(); });
document.getElementById("menu-characters")!.addEventListener("click", async () => {
  await leaveWorld();
  if (api?.sessionToken) await showCharacters().catch(() => boot());
  else await boot();
});
document.getElementById("menu-signout")!.addEventListener("click", () => void signOut());
document.getElementById("menu-settings")!.addEventListener("click", () => {
  menu.hidden = true;
  settingsPanel.open(() => { if (phase === "playing" && !input.locked) menu.hidden = false; });
});

// --- Frame loop -------------------------------------------------------------------------

let last = performance.now();
let fpsWindowStart = last;
let fpsFrames = 0;
const startTime = last;

function project(x: number, y: number, z: number) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const p = Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), follow.camera.viewport.toGlobal(w, h));
  if (p.z < 0 || p.z > 1) return null;
  return { x: p.x, y: p.y };
}

/** Lower the render resolution when the frame rate drops, raise it when there's headroom. */
function adaptResolution(now: number) {
  fpsFrames++;
  if (now - fpsWindowStart < 2000) return;
  const fps = (fpsFrames * 1000) / (now - fpsWindowStart);
  fpsFrames = 0;
  fpsWindowStart = now;
  // Slow twice in a row: shadows go first (they cost geometry, which fewer pixels don't save).
  slowWindows = fps < 40 ? slowWindows + 1 : 0;
  if (slowWindows >= 2 && atmosphere.shadowsOn) { atmosphere.disableShadows(); slowWindows = 0; return; }
  if (fps < 45 && scaling < quality.maxScale) scaling = Math.min(quality.maxScale, scaling + 0.25);
  else if (fps > 58 && scaling > quality.scale) scaling = Math.max(quality.scale, scaling - 0.25);
  else return;
  engine.setHardwareScalingLevel(scaling);
}

/** E would open the outfitter's trade (nothing more pressing is in reach). */
let atCounter = false;

/** What pressing E would do right now, shown as a prompt. */
function contextPrompt(s: Session, self: PlayerView, players: PlayerView[]): { key?: string; text: string } | null {
  atCounter = false;
  if (s.kind !== "online") return null;
  if (self.downTime > 0) return { text: self.reviveProgress > 0 ? `Being revived… ${Math.round(self.reviveProgress * 100)}%` : "Down — hold on for a revive" };
  // A downed player nearby.
  const downed = players.find((p) => !p.isSelf && p.downTime > 0 && Math.hypot(p.x - self.x, p.y - self.y, p.z - self.z) <= COLOSSUS.reviveRange);
  if (downed) return { key: "Hold E", text: downed.reviveProgress > 0 ? `Reviving ${downed.name}… ${Math.round(downed.reviveProgress * 100)}%` : `Revive ${downed.name}` };
  if (pendingInvite) return { key: "Y", text: `Join ${pendingInvite}'s party (N to decline)` };
  if (pendingReady) return { key: "Y", text: `Ready to face the Drowned Colossus` };

  if (s.place === "world") {
    const q = ORIGIN_QUESTS[self.origin];
    if (q && self.questStep === 0 && Math.hypot(self.x - q.target.x, self.z - q.target.z) < q.target.radius && Math.abs(self.y - q.target.y) < 6) {
      return { key: "E", text: q.step0Text };
    }
    const atShrine = Math.hypot(self.x - SHRINE.x, self.z - SHRINE.z) < SHRINE.radius && Math.abs(self.y - SHRINE.y) < 4;
    if (atShrine && (!self.mantleAwakened || self.questStep === 1)) {
      const mName = MANTLES.find((m) => m.id === self.mantle)?.name ?? "your";
      return { key: "E", text: self.questStep === 1 && self.mantleAwakened ? `Complete ${q?.title ?? "origin quest"}` : `Awaken the ${mName} mantle` };
    }
    if (withOutfitter()) { atCounter = true; return { key: "E", text: "Visit the outfitter" }; }
    const g = COLOSSUS.gate;
    if (Math.hypot(self.x - g.x, self.z - g.z) < g.radius && Math.abs(self.y - g.y) < 6) {
      if (self.level < COLOSSUS.minLevel) return { text: `The Drowned Colossus — reach level ${COLOSSUS.minLevel} to enter` };
      const leader = roster?.members.find((m) => m.leader);
      if (roster && leader?.sessionId !== self.id) return { text: `Waiting for ${leader?.name ?? "your leader"} to lead the party in` };
      return { key: "E", text: roster ? "Lead your party into the Drowned Colossus" : "Enter the Drowned Colossus (alone)" };
    }
  } else if (s.place === "colossus" && s.boss()?.phase === BossPhase.Cleared) {
    const e = COLOSSUS.entry;
    if (Math.hypot(self.x - e.x, self.z - e.z) < 12 && Math.abs(self.y - e.y) < 4) return { key: "E", text: "Return to the world" };
  }
  return null;
}

/** A character's footwork and flight: dust, streaks and gusts. */
function moved(p: PlayerView, ev: FlightFxEvent) {
  effects.flightFx(ev);
  const speed = Math.hypot(ev.vx, ev.vz);
  switch (ev.kind) {
    case "step": audio.play("step", ev, Math.min(1, speed / 11), p.isSelf ? 1 : 0.5); break;
    case "land": case "crater": audio.play("land", ev, Math.min(1, Math.max(0, -ev.vy - 5) / 28)); break;
    case "takeoff": case "dodge": audio.play(ev.kind, ev); break;
    case "cast": audio.play("cast", ev); break;
  }
  if (p.isSelf && ev.kind === "crater") land(ev.vy < -26 ? 2 : 1, ev.x, ev.y + 0.5, ev.z, "#ffd9a0", []);
  else if (p.isSelf && ev.kind === "land" && ev.vy < -9) follow.punch(Math.min(0.28, -ev.vy * 0.011));
}

/** Flying low over open water tears up spray. */
function skim(p: PlayerView, dt: number) {
  const h = p.y - SEA_LEVEL, speed = Math.hypot(p.vx, p.vz);
  if (h > 5 || speed < 11 || p.z < RIM_Z || world !== getWorld() || Math.random() > dt * 38) return;
  if (groundHeightAt(world, p.x, p.z, p.y + 0.1) > SEA_LEVEL + 0.1) return;
  effects.skim(p.x, SEA_LEVEL, p.z, p.vx, p.vz, h);
  audio.play("skim", p, 0, 1 - h / 6);
}

/** Where you've been lately, so a place announces itself once and not at every step over its border. */
const visited = new Map<string, number>();
let hereId = "";

/** The compass, the current objective and the names of places. */
function guide(s: Session, self: PlayerView, now: number) {
  const inWorld = s.place !== "colossus";
  // Quests live on the server, so flying solo has none.
  const objective = inWorld && s.kind === "online" && self.downTime <= 0 ? currentObjective(self, world) : null;
  hud.updateObjective(objective, self, project);
  if (!inWorld) return;
  const marks: CompassMark[] = [{ id: "edge", icon: "edge", kind: "edge", x: self.x, z: self.z > RIM_Z ? RIM_Z - 4000 : self.z + 4000 }];
  if (objective?.id !== "awaken" && objective?.id !== "quest1") marks.push({ id: "shrine", icon: "shrine", kind: "place", x: SHRINE.x, z: SHRINE.z });
  if (self.level >= UNLOCK_LEVELS.services) marks.push({ id: "outfitter", icon: "outfitter", kind: "place", x: OUTFITTER.x, z: OUTFITTER.z });
  if (objective) marks.push({ id: "goal", icon: "objective", kind: "goal", x: objective.at.x, z: objective.at.z });
  if (roster?.rally) marks.push({ id: "rally", icon: "rally", kind: "ally", x: roster.rally.x, z: roster.rally.z });
  for (const m of roster?.members ?? []) {
    const at = m.sessionId && m.sessionId !== self.id ? playerPos.get(m.sessionId) : null;
    if (m.sessionId && at) marks.push({ id: m.sessionId, icon: "ally", kind: "ally", x: at.x, z: at.z });
  }
  hud.updateCompass(self, input.yaw, marks);

  const here = placeAt(world, self.x, self.y, self.z);
  if (here && here.id !== hereId && now - (visited.get(here.id) ?? -1e9) > 240000) {
    hud.titleCard(here.name, here.line);
    if (visited.size) audio.play("discover");
  }
  if (here) { hereId = here.id; visited.set(here.id, now); }
}

/** What you had last frame, to notice what's new. */
let had: { mode: number; hp: number; ult: number; awakened: boolean; quest: number } | null = null;
let pulseAt = 0, fightUntil = 0;

/** Sounds that follow from your own state, and the music that suits the moment. */
function scoreFrame(s: Session, self: PlayerView, enemies: EnemyView[], now: number) {
  if (had) {
    if (self.mode === Mode.Air && had.mode === Mode.Ground && self.vy > 1) audio.play("jump");
    if (self.ultCharge >= 100 && had.ult < 100 && self.mantleAwakened) audio.play("ready");
    if (self.mantleAwakened && !had.awakened) audio.play("awaken");
    else if (self.questStep > had.quest) audio.play("quest");
    if (self.hp > 0 && self.hp < self.maxHp * 0.3 && self.downTime <= 0 && now > pulseAt) { audio.play("pulse"); pulseAt = now + 1050; }
  }
  had = { mode: self.mode, hp: self.hp, ult: self.ultCharge, awakened: self.mantleAwakened, quest: self.questStep };

  const hunted = enemies.some((e) => e.kind !== "dummy" && (e.state === EnemyState.Chase || e.state === EnemyState.Telegraph || e.state === EnemyState.Attack) && Math.hypot(e.x - self.x, e.y - self.y, e.z - self.z) < 24);
  if (hunted) fightUntil = now + 6000;
  const boss = s.boss();
  let mood: Mood = daylight.night > 0.6 ? "night" : "explore";
  if (boss) mood = boss.phase === BossPhase.Cleared ? "explore" : "boss";
  else if (now < fightUntil) mood = "combat";
  audio.setMood(mood);
}

/** Slow motion, for filming. */
let testPace = 1;
/** When each player last left a copy of themselves behind. */
const trails = new Map<string, number>();
const MANTLE_GHOST: Record<string, string> = { storm: "#7fc8ff", tide: "#3fd0e8", titan: "#ff9b3d" };

/** Moves too fast to follow leave after-images. */
function trail(p: PlayerView, rig: CharacterRig, dt: number) {
  const m = rig.power, speed = Math.hypot(p.vx, p.vy, p.vz);
  const striking = m.active && m.name !== "crater" && !(m.combo && !/3b?$/.test(m.name ?? "")) && ((m.t > -0.07 && m.t < 0.09) || (m.windingUp && m.charge < 0.5));
  const every = striking ? 0.022 : p.dodgeTime > 0 || p.teleportCooldown > 0 && speed > 45 ? 0.045 : p.mode === Mode.Dive && speed > 26 ? 0.09 : 0;
  const since = (trails.get(p.id) ?? 1) + dt;
  if (!every || since < every || dt <= 0) { trails.set(p.id, since); return; }
  trails.set(p.id, 0);
  ghosts.leave(rig.root, MANTLE_GHOST[p.mantle] ?? "#cfe6ff", striking ? 0.24 : 0.3);
}

function frameWorld(now: number, dt: number) {
  /** Time as the fighters feel it. The camera, your aim and the network never slow down. */
  const act = dt * pace * testPace;
  const s = session!;
  s.frame(now, () => input.sample());
  const players = s.players();
  const seen = new Set<string>();
  for (const p of players) {
    seen.add(p.id);
    let rig = rigs.get(p.id), fresh = false;
    if (rig && rig.key !== lookKey(p)) { ghosts.forget(rig.root); rig.dispose(); rig = undefined; }
    if (!rig) { rig = new CharacterRig(scene, p); rigs.set(p.id, rig); fresh = true; }
    // On one knee by a friend who is being helped up.
    rig.helping = p.downTime > 0 ? null : players.find((o) => o !== p && o.downTime > 0 && o.reviveProgress > 0 && Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) < COLOSSUS.reviveRange) ?? null;
    // Your own swing freezes for an instant when it connects.
    // (News of the hit can beat the blade there: then the freeze waits for it.)
    const early = rig.power.combo && rig.power.t < 0;
    const rigDt = p.isSelf && feel.stall > 0 && !early ? act * 0.06 : act;
    rig.update(p, rigDt, world, (ev) => {
      effects.swing(ev);
      if (ev.coil) { audio.play("charge", ev, ev.coil, p.isSelf ? 0.7 : 0.4); return; }
      if (ev.combo === 3 && ev.classId !== "archer") audio.play("slice", ev, 0, p.isSelf ? 1 : 0.6);
      if (ev.classId !== "archer") audio.play(ev.thrust ? "thrust" : ev.classId === "vanguard" && ev.combo === 2 ? "bash" : "swing", ev, ev.combo, p.isSelf ? 1 : 0.6);
    }, (ev) => moved(p, ev));
    trail(p, rig, act);
    emoteSound(p, rig);
    if (fresh) ghosts.leave(rig.root, "#000000", 1); // unseen: builds what the first real one needs
    if (p.isSelf) rig.setNear(follow.reach < 1.25);
    skim(p, dt);
  }
  const mine = rigs.get(s.self()?.id ?? "")?.power;
  if (!(mine?.combo && mine.t < 0)) feel.stall -= dt;
  for (const [id, rig] of rigs) if (!seen.has(id)) { ghosts.forget(rig.root); trails.delete(id); heardEmote.delete(id); rig.dispose(); rigs.delete(id); }
  for (const p of players) playerPos.set(p.id, { x: p.x, y: p.y, z: p.z, facing: p.facing });

  const enemies = s.enemies();
  const seenEnemies = new Set<string>();
  const cam = follow.camera.position;
  for (const e of enemies) {
    seenEnemies.add(e.id);
    let rig = enemyRigs.get(e.id);
    if (!rig) { rig = new EnemyRig(scene, e.kind); enemyRigs.set(e.id, rig); }
    rig.update(e, act, Math.hypot(e.x - cam.x, e.z - cam.z), pace < 0.1 ? 1 : 0);
  }
  for (const [id, rig] of enemyRigs) if (!seenEnemies.has(id)) { rig.dispose(); enemyRigs.delete(id); }

  // Keep the open party panel current (people come and go, distances change).
  if (partyPanelOpen && now - partyPanelRendered > 1000) renderPartyPanel();
  gearPanel.tick();
  testPanel.update();
  // A test character is whatever it last switched to.
  const being = session?.self();
  if (being && current?.character.tester && (being.classId !== current.character.classId || being.mantle !== current.character.mantle)) {
    Object.assign(current.character, { classId: being.classId, mantle: being.mantle });
    hud.show(`${current.character.name} · ${describe(current.character)}`);
  }

  const boss = s.boss();
  if (boss && !colossusRig) colossusRig = new ColossusRig({ scene, dressing, effects, day: daylight, quality: qualityName, thud: quake });
  if (boss) colossusRig?.update(boss, enemies, s.self() ?? null, follow.camera.position, dt);
  if (boss && colossusRig && boss.phase < BossPhase.Flight) {
    // The heart sits in a chest that breathes and leans.
    const heart = enemies.find((e) => e.kind === "heart"), rig = heart && enemyRigs.get(heart.id);
    if (rig) rig.root.position.addInPlace(colossusRig.heartShift(heartLean));
  }
  hud.updateBoss(boss, dt);

  const self = s.self();
  let lockedEnemy: EnemyView | null = null;
  if (self) {
    if (lockedEnemyId) {
      const cand = enemies.find((e) => e.id === lockedEnemyId && e.state !== EnemyState.Dead) ?? null;
      if (cand) {
        const size = ENEMY_SIZE[cand.kind] ?? { radius: 1, height: 1.5 };
        const dx = cand.x - self.x, dy = cand.y + size.height * 0.5 - (self.y + 1.2), dz = cand.z - self.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const los = d <= 45 && raycast(world, { x: self.x, y: self.y + 1.2, z: self.z }, { x: dx / d, y: dy / d, z: dz / d }, d) >= d - size.radius - 0.6;
        if (los) {
          lockedEnemy = cand;
          if (now - input.lastLookAt > 180) {
            const targetYaw = Math.atan2(dx, dz);
            const targetPitch = Math.atan2(dy, Math.hypot(dx, dz));
            let dyaw = (targetYaw - input.yaw) % (Math.PI * 2);
            if (dyaw > Math.PI) dyaw -= Math.PI * 2;
            if (dyaw < -Math.PI) dyaw += Math.PI * 2;
            const k = 1 - Math.exp(-8 * dt);
            input.yaw += dyaw * k;
            input.pitch += (targetPitch - input.pitch) * k * 0.6;
          }
        } else {
          lockedEnemyId = null;
        }
      } else {
        lockedEnemyId = null;
      }
    }
    const selfNow = s.self();
    if (selfNow) {
      if (selfNow.teleportCooldown > prevSelfTpCd + 0.5 && prevSelfPos) {
        audio.play("blink");
        effects.teleport([prevSelfPos.x, prevSelfPos.y, prevSelfPos.z], [selfNow.x, selfNow.y, selfNow.z], selfNow.mantle);
        follow.punch(0.16);
        lastLocalTpAt = performance.now();
      }
      prevSelfTpCd = selfNow.teleportCooldown;
      prevSelfPos = { x: selfNow.x, y: selfNow.y, z: selfNow.z };
    }
    const speed = Math.hypot(self.vx, self.vy, self.vz);
    follow.lower = self.emote === "sit" ? 1.45 : self.emote ? 0.85 : 0;
    follow.update(self.x, self.y, self.z, input.yaw, input.pitch, input.zoom, speed, dt);
    effects.wind(speed, self.vx, self.vy, self.vz, dt);
    scoreFrame(s, self, enemies, now);
    audio.listen(self.x, self.y + 1.5, self.z, input.yaw);
    audio.surroundings({ speed, altitude: self.y - SEA_LEVEL, toRim: self.z - RIM_Z, night: daylight.night, place: s.place === "colossus" ? "dungeon" : "world", diving: self.mode === Mode.Dive });
    hud.update(self, s.kind === "online", dt);
    guide(s, self, now);
    hud.setPrompt(contextPrompt(s, self, players));
    if (wheel.isOpen) { if (self.downTime > 0) wheel.close(); else wheel.allow(canEmote(self)); }
    hud.updateParty(roster, players, self.id);
  }
  effects.update(act, dt);
  ghosts.update(act, follow.camera.position);
  hud.setStatus(s.status());
  hud.updateLabels(players, project);
  hud.updateEnemyBars(enemies, cam.x, cam.y, cam.z, project, roster?.targetId ?? null);
  hud.updateLock(lockedEnemy, project);
  hud.updatePings(dt, roster?.rally ?? null, self, project);
  hud.updatePopups(dt, project);
  if (hud.debugVisible && self) {
    hud.setDebug(
      `fps ${engine.getFps().toFixed(0)}  scale ${scaling.toFixed(2)}  quality ${qualityName}\n` +
      `meshes ${scene.getActiveMeshes().length}  tris ${(scene.getActiveIndices() / 3000).toFixed(0)}k  players ${players.length}  areas ${dressing.loadedAreas}\n` +
      `pos ${self.x.toFixed(1)}, ${self.y.toFixed(1)}, ${self.z.toFixed(1)}`,
    );
  }
}

/** Creation preview: turns slowly, alternating an idle stance and a flight pose. */
function framePreview(now: number, dt: number) {
  document.getElementById("fade")!.classList.remove("on");
  const p = preview!;
  const t = (now - p.since) / 1000;
  const flying = Math.floor(t / 3.5) % 2 === 1;
  const facing = Math.PI + Math.sin(t * 0.5) * 0.9;
  const view: PlayerView = {
    id: "preview", name: "", isSelf: true, away: false, ...p.look,
    x: PREVIEW_SPOT.x, y: PREVIEW_SPOT.y + (flying ? 1.2 : 0), z: PREVIEW_SPOT.z,
    vx: flying ? Math.sin(facing) * 9 : 0, vy: 0, vz: flying ? Math.cos(facing) * 9 : 0,
    facing, mode: flying ? Mode.Flight : Mode.Ground, stamina: 100, exhausted: 0,
    dodgeTime: 0, teleportCooldown: 0, mantle: "", attackTime: 0, attackCombo: 0, downTime: 0, hp: 1, maxHp: 1, level: 1, xp: 0, mantleAwakened: false,
    abilityCooldown: 0, ability2Cooldown: 0, exploreCooldown: 0, ability5Cooldown: 0, greatCooldown: 0, art1Cooldown: 0, art2Cooldown: 0, art3Cooldown: 0, ultCharge: 0, giant: false,
    technique: defaultTechniqueFor(p.look.classId), mantlePath: "", questStep: 2,
    guarding: false, classCharge: 0, classCooldown: 0,
    party: "", reviveProgress: 0, emote: "", emoteCount: 0,
  };
  p.rig.update(view, dt, world);
  // Camera in front of the character, shifted so it sits right of the creation panel.
  const yaw = 0.25;
  const wide = canvas.clientWidth > 700;
  const shift = wide ? 1.3 : 0;
  const cx = PREVIEW_SPOT.x - Math.cos(yaw) * shift;
  const cz = PREVIEW_SPOT.z + Math.sin(yaw) * shift;
  follow.update(cx, PREVIEW_SPOT.y - 0.5, cz, yaw, -0.12, wide ? 5 : 6.5, 0, dt);
}

/** The views behind the title: [where to look, yaw, pitch, distance, turn per second]. */
const TITLE_SHOTS: Array<[number, number, number, number, number, number, number]> = [
  [20, 16, -10, Math.PI - 0.55, -0.16, 74, 0.012],
  [140, 20, -290, Math.PI + 0.5, -0.12, 58, -0.014],
  [0, 26, RIM_Z + 60, Math.PI - 0.3, -0.2, 90, 0.012],
];
const SHOT_SECONDS = 16;

/** Title: slow aerial shots, dipping to dark between them. */
function titleShot(now: number, dt: number) {
  const t = (now - startTime) / 1000, n = Math.floor(t / SHOT_SECONDS), into = t % SHOT_SECONDS;
  const [x, y, z, yaw, pitch, zoom, turn] = TITLE_SHOTS[n % TITLE_SHOTS.length];
  document.getElementById("fade")!.classList.toggle("on", into > SHOT_SECONDS - 0.4 || (n > 0 && into < 0.15));
  follow.update(x, y, z, yaw + (into - SHOT_SECONDS / 2) * turn, pitch, zoom - into * 0.5, 0, dt);
}

engine.runRenderLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  pace = impact.update(dt);
  fracture.update(dt);

  if (phase === "playing" && session) frameWorld(now, dt);
  else if (preview) framePreview(now, dt);
  else if (phase === "title") titleShot(now, dt);
  if (phase !== "playing") {
    had = null;
    audio.setMood("title");
    audio.surroundings({ speed: 0, altitude: 20, toRim: 1400, night: daylight.night, place: "menu", diving: false });
  }

  const time = (now - startTime) / 1000;
  if (daylight.mood !== "storm") daylight.mood = phase === "create" ? "studio" : "world";
  // The title always has its sunset; in the world the player's choice holds.
  daylight.setting = forcedTime && forcedTime in TIME_SETTINGS ? forcedTime : phase === "title" ? "golden" : settings.time;
  daylight.update(dt);
  updateRimLight(daylight);
  tintClouds(daylight.cloudLit, daylight.cloudShade);
  env.update(follow.camera.position, time, worldMesh);
  dressing.update(follow.camera.position, time);
  atmosphere.update(follow.focusAhead(atmosphere.shadows ? 0.3 : 0));
  ambience.update(follow.camera.position, time, daylight.night);
  if (++shadowScan % 20 === 0) castRigShadows();
  if (shadowScan % 60 === 0) for (const r of [...rigs.values(), ...enemyRigs.values()]) impact.warm(r.root);
  adaptResolution(now);
  scene.render();
});

// Automated tests (?test): a small handle for driving the game without a mouse.
if (params.has("test")) {
  (window as unknown as Record<string, unknown>).__we = {
    audio: () => ({ running: audio.running, mood: audio.currentMood, heard: audio.heard }),
    teleport: (x: number, y: number, z: number) => (session as OnlineSession | null)?.devTeleport?.(x, y, z),
    self: () => session?.self(),
    impacts: () => ({ ...impact.seen, pace }),
    /** Print one power's impact frame and hold it `t` seconds in; null lets go. */
    ink: (skill: SkillFxKind | null, t: number) => {
      impact.held = skill ? t : null;
      const s = session?.self(); if (!skill || !s) return;
      const x = s.x + Math.sin(input.yaw) * 5, z = s.z + Math.cos(input.yaw) * 5, near = [...enemyRigs.values()].sort((a, b) => Vector3.DistanceSquared(a.root.position, rigs.get(s.id)!.root.position) - Vector3.DistanceSquared(b.root.position, rigs.get(s.id)!.root.position));
      impact.style = "full"; impact.reprint(); impact.hit(3, x, s.y + 1.4, z, SKILL_HEX[skill], [rigs.get(s.id)!.root, ...near.slice(0, 2).map((r) => r.root)], INK[skill]);
    },
    /** Throw one blow of the combo in slow motion. */
    act: (combo: number, slow: number) => { const s = session?.self(); testPace = slow; if (combo === -1 && s) rigs.get(s.id)?.nextString(); else if (s && combo) rigs.get(s.id)?.swing(combo, s); },
    emote: (id: EmoteId) => session?.emote(id),
    /** What the other heroes in view are up to. */
    others: () => (session?.players() ?? []).filter((p) => !p.isSelf).map((p) => ({ emote: p.emote, moment: rigs.get(p.id)?.moment.name ?? null })),
    hurt: () => (session as OnlineSession | null)?.send?.("dev:down"),
    /** One moment between the blows, in slow motion. */
    moment: (name: MomentName | null, slow: number) => { const s = session?.self(), rig = s && rigs.get(s.id); testPace = slow; if (name) rig?.play(name); },
    pose: () => { const r = rigs.get(session?.self()?.id ?? ""); return r ? { name: r.power.name, t: r.power.t, moment: r.moment.name, mt: r.moment.t } : null; },
    enemies: () => session?.enemies(),
    look: (yaw: number, pitch: number) => { input.yaw = yaw; input.pitch = pitch; },
    send: (type: string, payload?: unknown) => (session as OnlineSession | null)?.send?.(type, payload),
    boss: () => session?.boss() ?? null,
    gait: (id: string) => enemyRigs.get(id)?.gait() ?? null,
    place: () => session?.place ?? null,
    gear: () => session?.gear ?? null,
    roster: () => roster,
    players: () => session?.players() ?? [],
    template: (model: string) => {
      const m = scene.getMeshByName(model);
      if (!m) return null;
      const b = m.getBoundingInfo().boundingBox;
      return { min: b.minimum.asArray().map((v) => +v.toFixed(2)), max: b.maximum.asArray().map((v) => +v.toFixed(2)), pos: m.position.asArray(), rot: m.rotationQuaternion?.asArray() ?? m.rotation.asArray(), scale: m.scaling.asArray(), parent: m.parent?.name ?? null };
    },
    hide: (prefix: string) => { for (const m of scene.meshes) if (m.name.startsWith(prefix)) m.setEnabled(false); },
    active: () => scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m) => m.name),
    /** Dressing meshes: name, enabled, instance count, world bounds (for checking the environment). */
    dressing: () => scene.meshes.filter((m) => m.name.includes(":")).map((m) => {
      const b = m.getBoundingInfo().boundingBox;
      return { name: m.name, enabled: m.isEnabled(), count: (m as unknown as { thinInstanceCount: number }).thinInstanceCount, min: b.minimumWorld.asArray().map(Math.round), max: b.maximumWorld.asArray().map(Math.round) };
    }),
  };
}

paintAhead();
void boot();
