/**
 * What happens when a player refreshes the page: their connection drops and
 * they sign in fresh, while the server is still holding their old place.
 *
 * Usage: npx tsx scripts/rejoin-bot.ts [http://localhost:2567]
 */
import { Client, Callbacks, type Room } from "@colyseus/sdk";
import { Buttons, COLOSSUS, ROOM_WORLD, STEP_SECONDS, type CharacterSummary } from "@worlds-edge/shared";

const base = (process.argv[2] ?? "http://localhost:2567").replace(/^ws/, "http");
const failures: string[] = [];
const check = (ok: boolean, what: string) => { console.log(`${ok ? "✔" : "✖"} ${what}`); if (!ok) failures.push(what); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number, step = 50) {
  for (let t = 0; t < ms && !cond(); t += step) await sleep(step);
  return cond();
}
async function api<T>(path: string, body: unknown, token = ""): Promise<T> {
  const res = await fetch(`${base}/api${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${path}: ${out.error}`);
  return out as T;
}

class Bot {
  room!: Room;
  token = "";
  character!: CharacterSummary;
  messages: Array<[string, any]> = [];
  private input!: ReturnType<Room["input"]>;
  constructor(readonly label: string) {}
  get state() { return this.room.state as any; }
  get me() { return this.state.players.get(this.room.sessionId); }
  last(type: string) { return [...this.messages].reverse().find(([t]) => t === type)?.[1]; }

  async create() {
    const account = `${this.label}${Date.now().toString(36)}`;
    ({ token: this.token } = await api<{ token: string }>("/auth/dev", { player: account }));
    const name = `${this.label} ${account.replace(/[^a-z]/g, "").slice(-5)}`;
    ({ character: this.character } = await api<{ character: CharacterSummary }>("/characters", { name, origin: "skyborn", classId: "saber", mantle: "storm", appearance: { skin: "#e9b48a", hair: "#2b2f3a", outfit: "#669bbc" } }, this.token));
  }
  /** Sign in the way a freshly loaded page does: a new client that knows nothing of the last one. */
  open(roomId?: string): Promise<Room> {
    const client = new Client(base), options = { characterId: this.character.id };
    client.auth.token = this.token;
    return roomId ? client.joinById(roomId, options) : client.joinOrCreate(ROOM_WORLD, options);
  }
  async join(roomId?: string) { await this.use(await this.open(roomId)); }
  async use(room: Room) {
    this.room = room;
    for (const type of ["party", "party:invite", "ready-check", "transfer", "gear", "fx", "notice", "loot"]) room.onMessage(type, (m: unknown) => this.messages.push([type, m]));
    await new Promise<void>((r) => Callbacks.get(room).onAdd("players" as never, (_p: unknown, k: unknown) => { if (k === room.sessionId) r(); }, true));
    this.input = room.input({ mode: "reliable" });
  }
  /** Close the page: the socket goes, nobody says goodbye, and nothing tries to reconnect. */
  async closePage() {
    this.room.reconnection.enabled = false;
    void this.room.leave(false);
    await sleep(150);
  }
  press(buttons = 0) { Object.assign(this.input.data as any, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons }); this.input.send(); }
}
async function run(bots: Bot[], steps: number) {
  for (let i = 0; i < steps; i++) { for (const b of bots) b.press(); await sleep(1000 * STEP_SECONDS); }
}
const copies = (watcher: Bot, name: string) => [...watcher.state.players.values()].filter((p: any) => p.name === name).length;

const party = [new Bot("Ann"), new Bot("Bea"), new Bot("Cal"), new Bot("Dov")], [a, b] = party;
await Promise.all(party.map((p) => p.create()));
for (const p of party) await p.join();
for (const p of party.slice(1)) {
  a.room.send("party:invite", { sessionId: p.room.sessionId });
  await until(() => !!p.last("party:invite"), 2000);
  p.room.send("party:accept");
  await until(() => !!p.me.party, 2000);
}
for (const p of party) p.room.send("dev:xp", { amount: 500 });
b.room.send("dev:charge");
await run(party, 12);
check(party.every((p) => p.me.party && p.me.party === a.me.party) && b.me.ultCharge === 100, "four players are in a party, one with a charged ultimate");

// A second tab while the first is really open.
check(await b.open().then(() => false, (e) => /already in the world/.test(e.message)), "a second tab is still refused while the first is connected");

// Refresh in the world.
const { party: partyId, xp } = b.me;
b.room.send("dev:down");
await until(() => b.me.downTime > 0, 1500);
await b.closePage();
check(await until(() => copies(a, b.character.name) === 1 && [...a.state.players.values()].some((p: any) => p.name === b.character.name && p.away === 1), 1500), "others see the dropped player as away");
const t0 = Date.now();
await b.join();
check(Date.now() - t0 < 2000, `a refreshed page gets straight back in (${Date.now() - t0} ms)`);
await until(() => copies(a, b.character.name) === 1, 1000);
check(copies(a, b.character.name) === 1, "there is only one of them");
check(b.me.xp === xp && b.me.level >= COLOSSUS.minLevel, "progress up to the last moment is kept");
check(b.me.party === partyId && a.last("party").members.length === 4, "they are still in their party");
check(b.me.ultCharge === 100, "their ultimate is still charged");
check(b.me.downTime > 0 && b.me.hp === 0, "refreshing doesn't get a downed player back up");
for (let i = 0; i < 400 && b.me.downTime > 0; i++) await run([b], 1);
await until(() => b.me.hp > 0, 1000);
check(b.me.hp > 0, "…but they recover as usual");

// Two tabs opened at once after a drop.
await b.closePage();
const both = await Promise.allSettled([b.open(), b.open()]);
const won = both.filter((r) => r.status === "fulfilled") as Array<PromiseFulfilledResult<Room>>;
check(won.length === 1, `of two sign-ins at the same moment, one gets in (${won.length})`);
await b.use(won[0].value);
check(await until(() => copies(a, b.character.name) === 1, 1500), "and there is still only one of them");

// Refresh in a full dungeon.
const gate = COLOSSUS.gate;
for (const [i, p] of party.entries()) p.room.send("dev:teleport", { x: gate.x + i, y: gate.y + 1, z: gate.z + 4 });
await run(party, 20);
a.press(Buttons.InteractPressed);
await until(() => party.slice(1).every((p) => !!p.last("ready-check")), 2000);
for (const p of party.slice(1)) p.room.send("party:ready");
check(await until(() => party.every((p) => !!p.last("transfer")), 3000), "all four are sent to the dungeon");
const dungeon = a.last("transfer").roomId as string;
for (const p of party) await p.room.leave();
for (const p of party) await p.join(dungeon);
await b.closePage();
const redirected = await b.open().then(() => "", (e) => String(e.message));
check(redirected.includes(`dungeon:${dungeon}`), "signing in points them back to the dungeon");
check(await b.join(dungeon).then(() => true, (e) => { console.log("  ", e.message); return false; }), "a refreshed page gets back into a full dungeon");
check(await until(() => a.state.players.size === 4, 1500) && b.me.party === partyId, "all four are there, still one party");

// The last one left refreshes: the dungeon has to wait for them.
for (const p of party.filter((p) => p !== b)) await p.room.leave();
b.room.send("dev:boss", { hp: 0.5 });
await run([b], 8);
const hp = b.state.boss.hp;
await b.closePage();
await b.join(dungeon);
check(b.room.roomId === dungeon && b.state.boss.hp === hp && hp < b.state.boss.maxHp, "a player alone in a dungeon comes back to it as they left it");

// Closing the page for good still ends in leaving.
const [e, f] = [new Bot("Eve"), new Bot("Fay")];
await e.create(); await f.create();
await e.join(); await f.join();
await f.closePage();
check(copies(e, f.character.name) === 1, "a dropped player's place is held");
await sleep(20_500);
check(copies(e, f.character.name) === 0, "someone who doesn't come back is gone after 20 seconds");
await e.room.leave();

console.log(failures.length ? `${failures.length} FAILED` : "all rejoin checks passed");
process.exit(failures.length ? 1 : 0);
