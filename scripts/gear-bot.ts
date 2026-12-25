/**
 * Headless gear check against a running dev server (uses test accounts and the
 * dev messages): find a first weapon, wear and compare gear, visit the
 * outfitter, set off charms, and find it all still there after signing back in.
 *
 * Usage: npx tsx scripts/gear-bot.ts [http://localhost:2567]
 */
import { Client, Callbacks, type Room } from "@colyseus/sdk";
import {
  Buttons, OUTFITTER, PLAYER_MAX_HP, ROOM_WORLD, STEP_SECONDS, UNLOCK_LEVELS, gearDef, gearStats,
  type CharacterSummary, type Fx, type GearState, type LootMessage,
} from "@worlds-edge/shared";

const base = (process.argv[2] ?? "http://localhost:2567").replace(/^ws/, "http");
const results: string[] = [];
const check = (ok: boolean, what: string) => { results.push(`${ok ? "✔" : "✖"} ${what}`); console.log(results.at(-1)); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms = 2500) { for (let t = 0; t < ms; t += 25) { if (ok()) return true; await sleep(25); } return ok(); }

async function api<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const res = await fetch(`${base}/api${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) } });
  const body = await res.json();
  if (!res.ok) throw new Error(`${path}: ${body.error}`);
  return body as T;
}

const account = `outfit${Date.now().toString(36)}`;
const { token } = await api<{ token: string }>("/auth/dev", { method: "POST", body: JSON.stringify({ player: account }) });
const { character } = await api<{ character: CharacterSummary }>("/characters", {
  method: "POST", token,
  body: JSON.stringify({
    name: `Kit ${account.replace(/[^a-z]/g, "").slice(-6)}`, origin: "harbourfolk", classId: "saber", mantle: "storm",
    appearance: { skin: "#e9b48a", hair: "#2b2f3a", outfit: "#2ec4b6" },
  }),
});

const client = new Client(base);
client.auth.token = token;
let room!: Room, state: any, me: any, input: any;
let gear: GearState | null = null;
let fx: Fx[] = [], notices: string[] = [], loot: LootMessage[] = [], forged: string[] = [];

async function join() {
  gear = null;
  room = await client.joinOrCreate(ROOM_WORLD, { characterId: character.id });
  await new Promise<void>((r) => Callbacks.get(room).onAdd("players" as never, (_p: unknown, k: unknown) => { if (k === room.sessionId) r(); }, true));
  state = room.state; me = state.players.get(room.sessionId);
  room.onMessage("fx", (list: Fx[]) => fx.push(...list));
  room.onMessage("notice", (t: string) => notices.push(t));
  room.onMessage("gear", (g: GearState) => { gear = g; });
  room.onMessage("loot", (l: LootMessage) => loot.push(l));
  room.onMessage("forged", (m: { id: string }) => forged.push(m.id));
  input = room.input({ mode: "reliable" });
  room.send("gear:get");
  await until(() => !!gear);
}
async function send(n: number, make: () => { moveZ?: number; yaw?: number; buttons?: number } = () => ({})) {
  for (let i = 0; i < n; i++) {
    const c = make();
    input.data.moveX = 0; input.data.moveZ = c.moveZ ?? 0;
    input.data.yaw = Math.fround(c.yaw ?? 0); input.data.pitch = 0; input.data.buttons = c.buttons ?? 0;
    input.send();
    await sleep(1000 * STEP_SECONDS);
  }
}
async function teleport(x: number, y: number, z: number) { room.send("dev:teleport", { x, y, z }); await send(15); }
const item = (id: string) => gear!.items.find((i) => i.id === id);
const give = async (msg: object) => { const n = loot.length; room.send("dev:loot", msg); await until(() => loot.length > n); };
const equip = async (slot: "weapon" | "armour" | "charm", id: string) => { room.send("gear:equip", { slot, id }); await until(() => gear!.equipped[slot] === id, 800); };
const yawTo = (x: number, z: number) => Math.atan2(x - me.x, z - me.z);
let tick = 0;

await join();
check(gear!.items.length === 0 && gear!.marks === 0 && me.maxHp === PLAYER_MAX_HP, "a new character starts with nothing");

// 1. The first kill always gives a weapon, worn straight away.
await teleport(150, 22, -282);
for (let i = 0; i < 30 * 25 && !loot.length; i++) {
  let best: any = null, bestD = 45;
  state.enemies.forEach((e: any) => { if (e.kind === "wretch" && e.state !== 6) { const d = Math.hypot(e.x - me.x, e.z - me.z); if (d < bestD) { best = e; bestD = d; } } });
  if (!best) break;
  await send(1, () => ({ yaw: yawTo(best.x, best.z), moveZ: bestD > 2.4 ? 100 : 0, buttons: bestD < 3.4 && tick++ % 3 === 0 ? Buttons.AttackPressed : 0 }));
}
const first = loot[0];
check(!!first?.item && gearDef(first.item.id)?.slot === "weapon" && gearDef(first.item.id)?.classId === "saber", `the first kill drops a weapon for your class (${first?.item?.id})`);
check(!!first?.worn && gear!.equipped.weapon === first.item?.id && first.marks > 0 && gear!.marks === first.marks, `it goes straight on, with ${first?.marks} marks`);

// 2. Wearing things: what you own, in the right slot, for your class.
await teleport(OUTFITTER.x + 2, OUTFITTER.y + 0.5, OUTFITTER.z);
await give({ id: "stormcoat", quality: 1, level: 1 });
check(gear!.equipped.armour === "stormcoat" && await until(() => me.maxHp === gearStats(gear!).maxHp) && me.maxHp > PLAYER_MAX_HP, `armour raises health (${me.maxHp})`);
await give({ id: "stormcoat", quality: 1, level: 1 });
check(loot.at(-1)!.gained === "spare" && loot.at(-1)!.marks > 0 && gear!.items.filter((i) => i.id === "stormcoat").length === 1, `a spare copy becomes ${loot.at(-1)!.marks} marks`);
await give({ id: "windline-bow", quality: 3, level: 5 });
await equip("weapon", "windline-bow");
await equip("weapon", "drowned-saber");
await equip("weapon", "stormcoat");
check(gear!.equipped.weapon === first.item?.id, "another class's weapon, an unowned one and a coat are all refused as weapons");

// 3. A heavier weapon hits harder: the same first swing at the dummy, bare-handed and armed.
await give({ id: "gullwing-saber", quality: 3, level: 5 });
async function swing() {
  await teleport(-66, 4, 36.2);
  await send(45);
  const n = fx.length;
  await send(1, () => ({ yaw: yawTo(-66, 38), buttons: Buttons.AttackPressed }));
  await send(12);
  return (fx.slice(n).find((f) => f.t === "hit") as { n: number } | undefined)?.n ?? 0;
}
await equip("weapon", "");
const bare = await swing();
await equip("weapon", "gullwing-saber");
const armed = await swing();
check(bare === 12 && armed === Math.round(12 * gearStats(gear!).health), `a masterwork saber turns ${bare} damage into ${armed}`);

// 4. The outfitter: only there, only from level 3, only with the money.
room.send("gear:temper", { id: "stormcoat" });
check(await until(() => notices.some((n) => n.includes("Visit the outfitter"))), "tempering is refused away from the outfitter");
await teleport(OUTFITTER.x + 2, OUTFITTER.y + 0.5, OUTFITTER.z);
room.send("gear:temper", { id: "stormcoat" });
check(await until(() => notices.some((n) => n.includes(`level ${UNLOCK_LEVELS.services} and up`))), `…and below level ${UNLOCK_LEVELS.services}`);
room.send("dev:xp", { amount: 120 });
await until(() => me.level >= 3);
room.send("gear:temper", { id: "stormcoat" });
if (gear!.marks < 40) check(await until(() => notices.some((n) => n.includes("costs 40 marks"))), "…and without the marks");
await give({ marks: 500 });
const marks = gear!.marks, before = item("stormcoat")!.level;
for (let i = 0; i < 6; i++) room.send("gear:temper", { id: "stormcoat" });
await until(() => notices.some((n) => n.startsWith("Reach level 4")));
check(item("stormcoat")!.level === 3 && gear!.marks === marks - (before === 1 ? 40 + 55 : 55), `hammering the button tempers to your level and no further (level ${item("stormcoat")!.level}, ${gear!.marks} marks left)`);
room.send("gear:buy", { id: "drowned-heart" });
check(await until(() => notices.some((n) => n.includes("costs 6 rim tokens"))), "the Colossus's gear costs tokens");
await give({ tokens: 13 });
for (let i = 0; i < 3; i++) room.send("gear:buy", { id: "drowned-heart" });
room.send("gear:buy", { id: "gull-feather" });
await until(() => forged.includes("drowned-heart"));
await sleep(200);
check(gear!.tokens === 7 && !!item("drowned-heart") && !item("gull-feather"), "buying it three times over charges once, and wild gear isn't for sale");

// 5. Charms.
await equip("charm", "drowned-heart");
room.send("dev:down");
check(await until(() => fx.some((f) => f.t === "charm" && f.charm === "drowned-heart")) && me.downTime === 0 && me.hp >= 1, "the Heart of the Colossus catches a fatal blow");
room.send("dev:down");
check(await until(() => me.downTime > 0), "…but not twice in a row");
await send(30 * 5);
check(me.hp === me.maxHp && me.downTime === 0, "recovering restores full armoured health");

// 6. All of it is still there after leaving.
const kept = JSON.stringify(gear);
await room.leave();
await join();
check(JSON.stringify(gear) === kept && me.maxHp === gearStats(gear!).maxHp && me.hp === me.maxHp, "everything is still owned and worn after signing back in");

await room.leave();
const failed = results.filter((r) => r.startsWith("✖")).length;
console.log(failed ? `${failed} check(s) failed` : "all gear checks passed");
process.exit(failed ? 1 : 0);
