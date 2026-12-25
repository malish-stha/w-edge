/**
 * Make a test character on a running server (or top up the one the account has;
 * its ordinary characters are left alone): level 5,
 * mantle awakened, every piece of gear, and T in game to switch between all powers.
 *
 * Usage: npm run tester [account name, "tester" by default] [http://localhost:2567]
 */
import { Client, Callbacks } from "@colyseus/sdk";
import { GEAR, NAME_MAX, ROOM_WORLD, type CharacterSummary, type GearState } from "@worlds-edge/shared";

const account = process.argv[2] ?? "tester", base = (process.argv[3] ?? "http://localhost:2567").replace(/^ws/, "http");
let token = "";
async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}/api${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  return out as T;
}
try {
  ({ token } = await api<{ token: string }>("/auth/dev", { player: account }));
  const { characters } = await api<{ characters: CharacterSummary[] }>("/characters");
  const character = characters.find((c) => c.tester) ?? (await api<{ character: CharacterSummary }>("/characters", {
    name: `Tester ${account === "tester" ? "" : account}`.trim().slice(0, NAME_MAX), origin: "skyborn", classId: "saber", mantle: "storm",
    appearance: { skin: "#e9b48a", hair: "#2b2f3a", outfit: "#2ec4b6" },
  })).character;
  const client = new Client(base);
  client.auth.token = token;
  const room = await client.joinOrCreate(ROOM_WORLD, { characterId: character.id });
  let gear: GearState | null = null;
  for (const type of ["fx", "party", "notice", "loot"]) room.onMessage(type, () => {});
  room.onMessage("gear", (g: GearState) => { gear = g; });
  await new Promise<void>((r) => Callbacks.get(room).onAdd("players" as never, (_p: unknown, k: unknown) => { if (k === room.sessionId) r(); }, true));
  room.send("dev:kit", { unlock: true });
  const me = () => (room.state as any).players.get(room.sessionId);
  const ready = () => !!gear && gear.items.length === GEAR.length && !!gear.equipped.weapon && me().mantleAwakened === 1;
  for (let i = 0; i < 100 && !ready(); i++) await new Promise((r) => setTimeout(r, 100));
  if (!ready()) throw new Error("the server didn't unlock everything. Is it running the latest code?");
  await room.leave();
  console.log(`Ready. Sign in with the test account "${account}", play "${character.name}" and press T.`);
  process.exit(0);
} catch (err) {
  console.error(`Couldn't make the test character: ${(err as Error).message}`);
  process.exit(1);
}
