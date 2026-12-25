/**
 * The test character: unlock it, become every class with every mantle, use every
 * power and check each one takes effect, then sign in again and find it as it was.
 *
 * Usage: npx tsx scripts/kit-bot.ts [http://localhost:2567] [saber|tide|...]
 */
import { Client, Callbacks, type Room } from "@colyseus/sdk";
import {
  ART, Buttons, CLASSES, CLASS_ARTS, GEAR, MANTLES, MANTLE_ARTS, MANTLE_EXPLORE, WINDUP, MANTLE_GREATS, MANTLE_SKILLS, MANTLE_SKILLS_2, MANTLE_SKILLS_3, MANTLE_ULTIMATES, ROOM_WORLD, STEP_SECONDS,
  canUse, gearDef, pathsForMantle, techniquesForClass, type CharacterSummary, type Fx, type GearState,
} from "@worlds-edge/shared";

const base = (process.argv[2] ?? "http://localhost:2567").replace(/^ws/, "http");
const failures: string[] = [];
const check = (ok: boolean, what: string) => { console.log(`${ok ? "✔" : "✖"} ${what}`); if (!ok) failures.push(what); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api<T>(path: string, token = "", body?: unknown): Promise<T> {
  const res = await fetch(`${base}/api${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json();
  if (!res.ok) throw new Error(`${path}: ${out.error}`);
  return out as T;
}

class Tester {
  room!: Room;
  fx: Fx[] = [];
  gear!: GearState;
  private input!: ReturnType<Room["input"]>;
  constructor(private token: string, private character: CharacterSummary) {}
  get state() { return this.room.state as any; }
  get me() { return this.state.players.get(this.room.sessionId); }
  async join() {
    const client = new Client(base);
    client.auth.token = this.token;
    this.room = await client.joinOrCreate(ROOM_WORLD, { characterId: this.character.id });
    for (const type of ["party", "notice", "loot"]) this.room.onMessage(type, () => {});
    this.room.onMessage("fx", (list: Fx[]) => this.fx.push(...list));
    this.room.onMessage("gear", (g: GearState) => { this.gear = g; });
    await new Promise<void>((r) => Callbacks.get(this.room).onAdd("players" as never, (_p: unknown, k: unknown) => { if (k === this.room.sessionId) r(); }, true));
    this.input = this.room.input({ mode: "reliable" });
    this.room.send("gear:get");
  }
  async steps(n: number, buttons = 0, yaw = 0, pitch = 0) {
    for (let i = 0; i < n; i++) {
      Object.assign(this.input.data as any, { moveX: 0, moveZ: 0, yaw, pitch, buttons });
      this.input.send();
      await sleep(1000 * STEP_SECONDS);
    }
  }
  /** Press once, wait, and return the effects of our own that followed. */
  async use(buttons: number, wait = 40, pitch = 0) {
    this.fx.length = 0;
    await this.steps(1, buttons, 0, pitch);
    await this.steps(wait, 0, 0, pitch);
    return this.fx.slice();
  }
  async kit(msg: object) { this.room.send("dev:kit", msg); await this.steps(8); }
  /** Two metres in front of the training dummy at (-66, 38). */
  /** How far to look up or down at that dummy: a Storm tester's Updraft lifts everyone near it. */
  get atDummy() { return Math.atan2(4.3 - (this.me.y + 1.4), 2.2); }
  async toDummy() { this.room.send("dev:teleport", { x: -66, y: 3.6, z: 35.8 }); await this.steps(14); }
}
/** Only our own: the other testers fight in the same yard. */
const lands = (t: Tester) => t.fx.some((f) => f.t === "hit" && f.by === t.room.sessionId);
const skills = (list: Fx[]) => list.flatMap((f) => (f.t === "skill" ? [f.skill as string] : []));

/** What each key sets off, per mantle. */
const POWERS: Record<string, string[]> = {
  tide: ["undertow", "surge", "surface", "riptide", "cutter", "moon"], storm: ["chain", "static", "updraft", "tempest", "cyclone", "spear"], titan: ["slam", "hurl", "leap", "colossal", "grasp", "peak"],
};
const KEYS = [Buttons.Ability1Pressed, Buttons.Ability2Pressed, Buttons.Ability3Pressed, Buttons.Ability4Pressed, Buttons.Ability5Pressed];
const nameOf = (mantle: string, i: number) => [MANTLE_SKILLS, MANTLE_SKILLS_2, MANTLE_EXPLORE, MANTLE_ULTIMATES, MANTLE_SKILLS_3, MANTLE_GREATS][i][mantle].name;

const account = `kit${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
async function hero(label: string, classId: string, mantle: string) {
  const { token } = await api<{ token: string }>("/auth/dev", "", { player: `${account}${label}` });
  const name = `Kit ${`${account}${label}`.replace(/[^a-z]/g, "").slice(-9)}`;
  const { character } = await api<{ character: CharacterSummary }>("/characters", token, { name, origin: "skyborn", classId, mantle, appearance: { skin: "#e9b48a", hair: "#2b2f3a", outfit: "#669bbc" } });
  const t = new Tester(token, character);
  await t.join();
  return { t, token, character };
}

// Each mantle in turn, played by a tester of its own so they run side by side.
const only = process.argv[3];
if (only && !POWERS[only] && !CLASSES.some((c) => c.id === only)) throw new Error(`No mantle or class called "${only}"`);
const mantleRuns = Object.keys(POWERS).filter((m) => !only || m === only).map(async (mantle, n) => {
  const { t } = await hero(`m${"abc"[n]}`, "saber", "storm");
  await t.kit({ classId: "archer" });
  if (n === 0) check(t.me.classId === "saber" && !t.me.mantleAwakened, "an ordinary character can't switch class");
  await t.kit({ unlock: true, mantle });
  for (const path of pathsForMantle(mantle)) {
    await t.kit({ mantlePath: path.id });
    if (t.me.mantlePath !== path.id) check(false, `${path.name} can be chosen`);
    for (const [i, key] of KEYS.entries()) {
      await t.toDummy();
      for (let k = 0; k < 90 && i === 3 && t.me.ultCharge < 100; k++) await t.steps(1);
      const seen = await t.use(key, i === 3 ? 60 : 45);
      check(skills(seen).includes(POWERS[mantle][i]) && (i === 2 || lands(t)), `${nameOf(mantle, i)} (${path.name})${i === 2 ? "" : " lands on the dummy"}`);
    }
    // The great power, held until full and then let go; and the first time also just tapped.
    for (const hold of path === pathsForMantle(mantle)[0] ? [54, 2] : [54]) {
      await t.toDummy();
      t.fx.length = 0;
      for (let i = 0; i < hold; i++) await t.steps(1, Buttons.GreatHeld, 0, t.atDummy);
      for (let i = 0; i < 130 && !t.fx.some((f) => f.t === "climax" && f.id === t.room.sessionId); i++) await t.steps(1, 0, 0, t.atDummy);
      await t.steps(4);
      const thrown = t.fx.find((f) => f.t === "skill" && f.id === t.room.sessionId && f.skill === POWERS[mantle][5]), last = t.fx.find((f) => f.t === "climax" && f.id === t.room.sessionId);
      const k = thrown?.t === "skill" ? thrown.k ?? 0 : 0;
      check(!!last && lands(t) && (hold > 50 ? k === 1 : k > 0 && k < 0.6), `${nameOf(mantle, 5)} (${path.name}) ${hold > 50 ? "held" : "tapped"}: thrown at ${Math.round(k * 100)}% and lands on the dummy`);
    }
  }
  // The forbidden arts, each through to its last blow.
  for (const [i, art] of MANTLE_ARTS[mantle].entries()) {
    await t.toDummy();
    t.fx.length = 0;
    await t.steps(1, i ? Buttons.Art2Pressed : Buttons.Art1Pressed, 0, t.atDummy);
    const mine = (f: Fx) => "id" in f && f.id === t.room.sessionId, longest = Math.ceil((WINDUP[art.skill]! + ART[art.skill].lead + 1.5) / STEP_SECONDS);
    for (let k = 0; k < longest && !t.fx.some((f) => f.t === "climax" && mine(f)); k++) await t.steps(1, 0, 0, t.atDummy);
    await t.steps(4);
    const let_ = t.fx.some((f) => f.t === "skill" && mine(f) && f.skill === art.skill), last = t.fx.some((f) => f.t === "climax" && mine(f) && f.skill === art.skill);
    check(let_ && last && lands(t), `${art.name} is called, lands its last blow and hits the dummy`);
    await t.steps(20);
  }
  await t.room.leave();
});

// Each class in turn: the combo, its right-mouse skill and every technique.
const classRuns = CLASSES.filter((c) => !only || c.id === only).map(async ({ id: classId, name }, n) => {
  const { t, token, character } = await hero(`c${"abcd"[n]}`, classId === "saber" ? "lancer" : "saber", "titan");
  await t.kit({ unlock: true, classId });
  for (let i = 0; i < 60 && (!t.gear || t.gear.items.length < GEAR.length); i++) await t.steps(1);
  await t.steps(8);
  check(t.me.classId === classId && t.gear.items.length === GEAR.length, `${name}: switched on the spot, with all ${t.gear.items.length} pieces of gear`);
  check(!!t.gear.equipped.weapon && canUse(gearDef(t.gear.equipped.weapon)!, classId), `${name}: holds a weapon it can use (${gearDef(t.gear.equipped.weapon)?.name})`);
  await t.toDummy();
  t.fx.length = 0;
  for (let i = 0; i < 60; i++) await t.steps(1, i % 3 ? 0 : Buttons.AttackPressed);
  check(t.fx.filter((f) => f.t === "hit").length >= 3, `${name}: the combo hits (${t.fx.filter((f) => f.t === "hit").length})`);
  if (classId === "saber" || classId === "vanguard") await t.kit({ spar: true });
  for (const tech of techniquesForClass(classId)) {
    await t.kit({ technique: tech.id });
    await t.toDummy();
    let ok = t.me.technique === tech.id;
    if (classId === "saber") {
      // Parry a practice hit, then send it back.
      // (The press that follows the parry may already be on its way when we hear of it.)
      for (let i = 0; i < 5 && t.me.classCharge > 0; i++) await t.use(Buttons.SecondaryPressed, 25); // left over from the last one
      await t.toDummy();
      t.fx.length = 0;
      const back = () => skills(t.fx).includes("riposte");
      for (let i = 0; i < 260 && t.me.classCharge === 0 && !back(); i++) await t.steps(1, t.me.classCooldown === 0 ? Buttons.SecondaryPressed : 0);
      const parried = t.fx.some((f) => f.t === "parry");
      if (!back()) await t.steps(1, Buttons.SecondaryPressed);
      await t.steps(12);
      ok &&= parried && back();
    } else if (classId === "vanguard") {
      await t.steps(1, Buttons.SecondaryPressed | Buttons.SecondaryHeld);
      for (let i = 0; i < 160 && t.me.classCharge === 0; i++) await t.steps(1, Buttons.SecondaryHeld);
      ok &&= t.me.classCharge > 0 && skills(await t.use(0, 12)).includes("breakwater");
    } else if (classId === "archer") {
      for (let i = 0; i < (tech.id === "net" ? 3 : tech.id === "twin-line" ? 2 : 1); i++) await t.use(Buttons.SecondaryPressed, 18, -0.1 - i * 0.15);
      if (tech.id === "relay") {
        // A teammate's heavy blow sets it off; here the teammate is a Titan slamming the same dummy.
        const { t: mate } = await hero("mate", "lancer", "titan");
        await mate.kit({ unlock: true });
        await mate.toDummy();
        // Any other tester's heavy blow springs it as well, so it may be gone before the mate gets there: plant another.
        let sprung = false;
        for (let tries = 0; tries < 4 && !sprung; tries++) {
          if (!t.me.classCharge) await t.use(Buttons.SecondaryPressed, 18, -0.1);
          t.fx.length = 0;
          await Promise.all([mate.use(Buttons.Ability1Pressed), t.steps(40)]);
          sprung = t.fx.some((f) => f.t === "crossfire") && t.me.classCharge === 0;
        }
        ok &&= sprung;
        await mate.room.leave();
      } else {
        const planted = t.me.classCharge;
        ok &&= planted > 0 && (await t.use(Buttons.AttackPressed, 25)).some((f) => f.t === "crossfire");
      }
    } else {
      ok &&= (await t.use(Buttons.SecondaryPressed, 20)).some((f) => f.t === "vault");
    }
    check(ok, `${name}: ${tech.name}`);
  }
  if (classId === "saber" || classId === "vanguard") await t.kit({ spar: false });

  // Out and back in: still what it last was, and still a test character.
  const last = MANTLES[n % MANTLES.length].id;
  await t.kit({ mantle: last });
  const technique = t.me.technique;
  await t.room.leave();
  await sleep(500);
  const { characters } = await api<{ characters: CharacterSummary[] }>("/characters", token);
  const kept = characters.find((c) => c.id === character.id)!;
  check(kept.tester && kept.classId === classId && kept.mantle === last && kept.level === 5, `${name}: saved as a level ${kept.level} ${kept.mantle} ${kept.classId}`);
  await t.join();
  check(t.me.classId === classId && t.me.mantle === last && t.me.technique === technique && t.me.mantleAwakened === 1, `${name}: signs back in as it left`);
  // The weapon's own art, through to its last blow.
  {
    const art = CLASS_ARTS[classId], mine = (f: Fx) => "id" in f && f.id === t.room.sessionId && "skill" in f && f.skill === art.skill;
    await t.toDummy();
    t.fx.length = 0;
    await t.steps(1, Buttons.Art3Pressed, 0, t.atDummy);
    const longest = Math.ceil((WINDUP[art.skill]! + art.lead + 1.5) / STEP_SECONDS);
    for (let k = 0; k < longest && !t.fx.some((f) => f.t === "climax" && mine(f)); k++) await t.steps(1, 0, 0, t.atDummy);
    await t.steps(4);
    check(t.fx.some((f) => f.t === "skill" && mine(f)) && t.fx.some((f) => f.t === "climax" && mine(f)) && lands(t), `${art.name} is called, lands its last blow and hits the dummy`);
    await t.steps(20);
  }
  if (n === 0) {
    await t.kit({ tireless: false });
    await t.toDummy();
    await t.use(Buttons.Art1Pressed, 100);
    await t.toDummy();
    await t.use(Buttons.Art3Pressed, 60);
    await t.toDummy();
    await t.use(Buttons.Ability1Pressed, 10);
    check(t.me.abilityCooldown > 2, "real cooldowns can be switched back on");
    // Every key comes back in the time it says: a second and a half off the clock is a second and a half off the cooldown.
    const timers = ["abilityCooldown", "ability2Cooldown", "exploreCooldown", "ability5Cooldown", "greatCooldown", "art1Cooldown", "art3Cooldown"], names = ["1", "2", "3", "F", "R", "Z", "B"];
    for (const key of [Buttons.Ability2Pressed, Buttons.Ability3Pressed, Buttons.Ability5Pressed]) await t.use(key, 6);
    await t.steps(2, Buttons.GreatHeld);
    await t.steps(15);
    const before = timers.map((k) => t.me[k] as number), from = performance.now();
    await t.steps(45);
    const passed = (performance.now() - from) / 1000;
    for (const [i, k] of timers.entries()) {
      const rate = (before[i] - t.me[k]) / passed;
      check(t.me[k] > 0 && Math.abs(rate - 1) < 0.15, `key ${names[i]} cools down at the stated speed (${rate.toFixed(2)}×)`);
    }
  }
  await t.room.leave();
});

await Promise.all([...mantleRuns, ...classRuns]);
console.log(failures.length ? `\n${failures.length} checks failed` : "\nAll test-character checks passed");
process.exit(failures.length ? 1 : 0);
