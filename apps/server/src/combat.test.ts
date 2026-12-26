import assert from "node:assert/strict";
import { test } from "node:test";
import { FINISHER_WINDUP, CLASS_ARTS, MANTLE_ARTS, NO_GEAR, WINDUP, createMoveState, createStepEvents, getWorld, type Fx, type GearStats, type StepEvents } from "@worlds-edge/shared";
import { Combat } from "./combat.ts";
import { Enemies, type Host } from "./enemies.ts";
import { Player, WorldState } from "./schema.ts";

/** One player and some creatures on the training yard, with the clock in the test's hands. */
function ring(classId: string, charm: string, gear: Partial<GearStats> = {}, spawns = [{ kind: "wretch", x: -60, z: 32, y: 3.4, leash: 0 }]) {
  const state = new WorldState();
  const fx: Fx[] = [];
  const clock = { now: 100 };
  const host: Host = {
    state, world: getWorld(),
    now: () => clock.now, fx: (e) => fx.push(e),
    damagePlayer: () => { }, awardXp: () => { },
    gear: () => ({ ...NO_GEAR, ...gear, charm }),
    slain: (sid) => combat.onSlain(sid, state.players.get(sid)!),
    guardBroken: (sid) => combat.onGuardBroken(sid, state.players.get(sid)!),
  };
  const enemies = new Enemies(host, spawns);
  const combat = new Combat(host, enemies);
  const p = new Player();
  Object.assign(p, createMoveState({ x: -60, y: 3.4, z: 30 }), {
    classId, mantle: "storm", level: 1, hp: 50, maxHp: 100, stamina: 20, ultCharge: 0, guarding: 0,
    classCharge: 0, classCooldown: 0, ability2Cooldown: 0, exploreCooldown: 0, giant: 0, technique: "", mantlePath: "",
  });
  state.players.set("me", p);
  /** One step of input, looking down the z axis at the first creature. */
  const act = (ev: Partial<StepEvents>, pitch = 0) => { combat.step("me", p, 1 / 30); combat.resolve("me", p, { ...createStepEvents(), ...ev }, 0, pitch); };
  /** Let `s` seconds pass, so a blow that was winding up lands. */
  const wait = (s: number) => { clock.now += s; combat.settle(); };
  return { state, fx, clock, combat, enemies, p, act, wait, foe: () => state.enemies.get("e0")! };
}

test("a weapon scales health and guard damage separately", () => {
  const bare = ring("saber", ""), armed = ring("saber", "", { health: 1.5, guard: 2 });
  for (const r of [bare, armed]) r.act({ attack: 1 });
  assert.equal(bare.foe().hp, 45 - 12);
  assert.equal(armed.foe().hp, 45 - 18);
  assert.equal(bare.foe().guard, 20 - 10);
  assert.equal(armed.foe().guard, 0);
});

test("Echo Hilt keeps a parry open longer", () => {
  for (const [charm, held] of [["", false], ["echo-hilt", true]] as const) {
    const r = ring("saber", charm);
    r.act({ secondary: true });
    r.clock.now += 0.85;
    assert.equal(r.combat.interceptDamage("me", r.p), held);
  }
});

test("Lingering Crest holds the barrier briefly after release", () => {
  for (const [charm, held] of [["", false], ["lingering-crest", true]] as const) {
    const r = ring("vanguard", charm);
    r.act({ secondary: true, secondaryHeld: true });
    r.act({});
    r.clock.now += 0.8;
    assert.equal(r.combat.interceptDamage("me", r.p), held);
    r.clock.now += 1;
    assert.equal(r.combat.interceptDamage("me", r.p), false);
  }
});

test("Lodestar Fletching: arrows last, and the first survives one Crossfire", () => {
  for (const [charm, first] of [["", 0], ["lodestar-fletching", 1]] as const) {
    const r = ring("archer", charm);
    r.act({ secondary: true }, 0.4);
    assert.equal(r.p.classCharge, 1);
    r.clock.now += 25;
    r.act({});
    assert.equal(r.p.classCharge, first, "after 25 seconds");
    if (!first) continue;
    r.act({ attack: 1 });
    assert.equal(r.p.classCharge, 1, "after the first Crossfire");
    r.act({ attack: 1 });
    assert.equal(r.p.classCharge, 0, "after the second");
  }
});

test("Falcon Weight widens a dive and gives back stamina only when it strikes", () => {
  const far = [{ kind: "wretch", x: -60, z: 37.6, y: 3.4, leash: 0 }];
  const plain = ring("lancer", "", {}, far), falcon = ring("lancer", "falcon-weight", {}, far), miss = ring("lancer", "falcon-weight", {}, [{ ...far[0], z: 60 }]);
  for (const r of [plain, falcon, miss]) r.act({ impactSpeed: 20, impactSteep: 0.5 });
  assert.equal(plain.foe().hp, 45);
  assert.ok(falcon.foe().hp < 45);
  assert.deepEqual([plain, falcon, miss].map((r) => r.p.stamina), [20, 55, 20]);
});

test("Tidebound Shell halves a blow, then gives it back with a finishing strike", () => {
  const r = ring("saber", "tidebound-shell", {}, [{ kind: "wretch", x: -60, z: 25.5, y: 3.4, leash: 0 }]);
  const finish = () => { r.act({ attack: 3 }); r.wait(FINISHER_WINDUP.saber); };
  finish();
  assert.equal(r.foe().hp, 45, "nothing stored, and the creature is behind us");
  assert.equal(r.combat.soften("me", r.p, 20), 10);
  assert.equal(r.combat.soften("me", r.p, 20), 20, "not again so soon");
  r.act({ attack: 1 });
  assert.equal(r.foe().hp, 45, "a light blow doesn't release it");
  finish();
  assert.equal(r.foe().hp, 45 - 30);
  finish();
  assert.equal(r.foe().hp, 45 - 30, "only once");
  r.clock.now += 11;
  assert.equal(r.combat.soften("me", r.p, 20), 10);
});

test("Heart of the Colossus catches one fall, and answers once every creature has moved", () => {
  const r = ring("saber", "drowned-heart");
  r.p.hp = 0;
  assert.ok(r.combat.standFast("me", r.p));
  assert.equal(r.p.hp, 1);
  assert.equal(r.foe().guard, 20);
  r.combat.settle();
  assert.equal(r.foe().guard, 0);
  assert.equal(r.combat.standFast("me", r.p), false);
  r.clock.now += 91;
  assert.ok(r.combat.standFast("me", r.p));
});

test("Gull Feather and Ember Heart answer a kill; Breaker's Bell a broken guard", () => {
  const change = (charm: string, health: number, guard: number) => {
    const r = ring("saber", charm);
    r.enemies.hit("e0", "me", r.p.x, r.p.z, health, guard);
    return [r.p.stamina - 20, r.p.hp - 50, r.p.ultCharge];
  };
  assert.deepEqual(change("", 99, 0), [0, 0, 0]);
  assert.deepEqual(change("gull-feather", 99, 0), [30, 0, 0]);
  assert.deepEqual(change("ember-heart", 99, 0), [0, 12, 0]);
  assert.deepEqual(change("breakers-bell", 1, 99), [0, 0, 20]);
});

test("a power move lands when its wind-up ends, not when the key is pressed", () => {
  const r = ring("saber", "");
  r.act({ attack: 3 });
  assert.equal(r.foe().hp, 45, "still swinging");
  r.wait(FINISHER_WINDUP.saber);
  assert.equal(r.foe().hp, 45 - 22);

  const t = ring("saber", "");
  Object.assign(t.p, { mantle: "titan", mantleAwakened: 1, abilityCooldown: 0 });
  assert.ok(t.combat.ability("me", t.p));
  assert.equal(t.combat.ability("me", t.p), false, "and it can't be started twice");
  assert.deepEqual(t.fx.map((f) => f.t), ["windup"]);
  t.wait(WINDUP.slam! / 2);
  assert.equal(t.foe().hp, 45);
  t.wait(WINDUP.slam! / 2);
  assert.equal(t.foe().hp, 45 - 14);
  assert.ok(t.fx.some((f) => f.t === "hit" && f.by === "me" && f.heavy));
});

test("falling mid wind-up loses the blow, and an ultimate gives its charge back", () => {
  const r = ring("saber", "");
  Object.assign(r.p, { mantle: "titan", mantleAwakened: 1, ultCharge: 100 });
  assert.equal(r.combat.ultimate("me", r.p), "ok");
  assert.equal(r.p.ultCharge, 0);
  r.p.downTime = 4;
  r.wait(0.1);
  assert.equal(r.p.ultCharge, 100);
  r.p.downTime = 0;
  r.wait(1);
  assert.equal(r.foe().hp, 45);
});

/** A ring with an awakened mantle and three wretches ahead: 4, 8 and 12 metres off. */
function awakened(mantle: string, level = 5) {
  const r = ring("saber", "", {}, [36, 38, 42].map((z) => ({ kind: "wretch", x: -60, z, y: 3.4, leash: 0 })));
  Object.assign(r.p, { mantle, level, mantleAwakened: 1, y: 3.4, abilityCooldown: 0, ability5Cooldown: 0, greatCooldown: 0, art1Cooldown: 0, art2Cooldown: 0, art3Cooldown: 0 });
  r.combat.resolve("me", r.p, createStepEvents(), 0, -0.05);
  /** Let time pass a tick at a time, as the server does. */
  const run = (s: number) => { for (let i = 0; i < Math.round(s * 30); i++) r.wait(1 / 30); };
  const foes = () => ["e0", "e1", "e2"].map((id) => r.state.enemies.get(id)!);
  const lost = () => foes().map((e) => 45 - e.hp);
  return { ...r, run, foes, lost, of: (t: Fx["t"]) => r.fx.filter((f) => f.t === t) };
}

test("Tidecutter cuts everyone in its path once, the near ones first", () => {
  const r = awakened("tide");
  assert.equal(r.combat.ability5("me", r.p), true);
  assert.deepEqual(r.lost(), [0, 0, 0]);
  r.run(WINDUP.cutter! + 0.1);
  assert.ok(r.lost()[0] > 0 && r.lost()[2] === 0, `near ${r.lost()[0]}, far ${r.lost()[2]}`);
  r.run(1);
  assert.deepEqual(r.lost(), [28, 28, 28]);
});

test("Cyclone wears enemies down for as long as it lasts, then stops", () => {
  const r = awakened("storm");
  r.combat.ability5("me", r.p);
  r.run(2);
  const early = r.lost()[0];
  assert.ok(early > 0);
  r.run(6);
  const after = r.lost();
  r.run(3);
  assert.deepEqual(r.lost(), after);
});

test("Stone Grasp holds, then crushes", () => {
  const r = awakened("titan");
  r.combat.ability5("me", r.p);
  r.run(WINDUP.grasp! + 0.1);
  assert.equal(r.lost()[0], 8);
  assert.equal(r.of("climax").length, 0);
  r.run(1);
  assert.equal(r.of("climax").length, 1);
  assert.ok(r.lost()[0] >= 42);
});

test("the third skill and the great power wait for their levels", () => {
  const r = awakened("tide", 2);
  assert.equal(r.combat.ability5("me", r.p), false);
  r.p.level = 4;
  r.combat.great("me", r.p, true);
  assert.equal(r.of("gather").length, 0);
});

for (const [mantle, skill] of [["tide", "moon"], ["storm", "spear"], ["titan", "peak"]] as const) {
  test(`a great power (${skill}) hits harder and wider the longer it's gathered`, () => {
    const [tap, full] = [0.05, 1.6].map((held) => {
      const r = awakened(mantle);
      r.foes().forEach((e) => { e.hp = 1000; });
      r.combat.great("me", r.p, true);
      r.run(held);
      assert.equal(r.of("skill").length, 0, "nothing is thrown while it's held");
      r.combat.great("me", r.p, false);
      r.run(4);
      assert.equal(r.of("climax").length, 1);
      const c = r.of("climax")[0] as Extract<Fx, { t: "climax" }>;
      assert.equal(c.skill, skill);
      return { hurt: 1000 - r.foes()[0].hp, r: c.r };
    });
    assert.ok(full.hurt > tap.hurt * 1.8, `${full.hurt} against ${tap.hurt}`);
    assert.ok(full.r > tap.r + 1);
  });
}

test("a great power is thrown by itself when held too long, and lost if you fall", () => {
  const long = awakened("titan");
  for (let i = 0; i < 150; i++) { long.combat.great("me", long.p, true); long.run(1 / 30); }
  assert.equal(long.of("skill").length, 1);
  const fell = awakened("titan");
  fell.combat.great("me", fell.p, true);
  fell.run(0.5);
  fell.p.downTime = 5;
  fell.run(2);
  assert.equal(fell.of("skill").length, 0);
  assert.deepEqual(fell.of("gather").map((f) => f.t === "gather" && f.s), [1.5, 0]);
});

test("Drowned Moon heals allies near where it bursts", () => {
  const r = awakened("tide");
  r.p.z = 34;
  r.combat.great("me", r.p, true);
  r.run(1.6);
  r.combat.great("me", r.p, false);
  r.run(4);
  assert.equal(r.p.hp, 75);
});

test("a boulder aimed level still finds the creature in front", () => {
  const r = awakened("titan");
  r.combat.ability2("me", r.p);
  r.run(2);
  assert.ok(r.lost()[0] > 0);
});

test("a great power thrown at something in the air bursts there, not on the ground below", () => {
  const r = awakened("titan");
  Object.assign(r.foes()[0], { x: r.p.x, y: r.p.y + 11, z: r.p.z + 10 });
  r.combat.resolve("me", r.p, createStepEvents(), 0, Math.PI / 4);
  r.combat.great("me", r.p, true);
  r.run(1.6);
  r.combat.great("me", r.p, false);
  r.run(2);
  const last = r.of("climax")[0];
  assert.ok(last.t === "climax" && last.y > r.p.y + 9);
});

for (const [mantle, arts] of Object.entries(MANTLE_ARTS)) for (const [i, art] of arts.entries()) {
  test(`${art.name} (${art.skill}) winds up, is let go, and strikes when it says it will`, () => {
    const r = awakened(mantle);
    r.foes().forEach((e) => { e.hp = 1000; });
    assert.equal(r.combat.art("me", r.p, i + 1), true);
    assert.equal(r.combat.art("me", r.p, 2 - i), false, "one at a time");
    r.run(WINDUP[art.skill]! - 0.1);
    assert.equal(r.of("skill").length, 0);
    assert.deepEqual(r.foes().map((e) => e.hp), [1000, 1000, 1000]);
    r.run(0.2);
    const cast = r.of("skill")[0] as Extract<Fx, { t: "skill" }>;
    assert.equal(cast.skill, art.skill);
    r.run(art.lead - 0.2);
    assert.equal(r.of("climax").length, 0);
    r.run(0.2);
    assert.equal(r.of("climax").length, 1);
    const lost = r.foes().map((e) => 1000 - e.hp);
    assert.ok(lost.some((n) => n >= 90), `lost ${lost}`);
    r.run(8);
    assert.equal(r.of("climax").length, 1);
    assert.equal(r.combat.art("me", r.p, i + 1), false, "still cooling down");
  });
}

for (const [classId, art] of Object.entries(CLASS_ARTS)) {
  test(`${art.name} (${classId}) needs no mantle, and lands its last blow on time`, () => {
    const r = awakened("tide", 4);
    Object.assign(r.p, { classId, mantleAwakened: 0 });
    r.foes().forEach((e) => { e.hp = 1000; });
    assert.equal(r.combat.art("me", r.p, 3), true);
    assert.equal(r.p.art3Cooldown, art.cooldown);
    r.run(WINDUP[art.skill]! + 0.1);
    assert.equal((r.of("skill")[0] as Extract<Fx, { t: "skill" }>).skill, art.skill);
    r.run(art.lead - 0.2);
    assert.equal(r.of("climax").length, 0);
    r.run(0.2);
    assert.equal(r.of("climax").length, 1);
    assert.ok(r.foes().some((e) => 1000 - e.hp >= 90), `lost ${r.foes().map((e) => 1000 - e.hp)}`);
    r.run(6);
    const all = Math.max(...r.foes().map((e) => 1000 - e.hp));
    assert.ok(all >= 95 && all <= 155, `${all} in all`);
    assert.equal(r.combat.art("me", r.p, 3), false, "still cooling down");
  });
}

test("a class's own art waits for level 4 and leaves the mantle's alone", () => {
  const r = awakened("storm", 3);
  assert.equal(r.combat.art("me", r.p, 3), false);
  r.p.level = 5;
  assert.equal(r.combat.art("me", r.p, 3), true);
  assert.equal(r.p.art1Cooldown, 0);
  assert.equal(r.p.art2Cooldown, 0);
});

test("a forbidden art waits for level 5, and falling before it's let go costs only a moment", () => {
  const r = awakened("titan", 4);
  assert.equal(r.combat.art("me", r.p, 1), false);
  r.p.level = 5;
  assert.equal(r.combat.art("me", r.p, 1), true);
  r.run(0.5);
  r.p.downTime = 4;
  r.run(3);
  assert.equal(r.of("skill").length, 0);
  assert.ok(r.p.art1Cooldown <= 2);
  assert.ok(r.of("gather").some((f) => f.t === "gather" && f.skill === "sunfall" && f.s === 0), "everyone is told it came apart");
});

test("the ground goes on burning where the sun fell", () => {
  const r = awakened("titan");
  r.foes().forEach((e) => { e.hp = 1000; });
  r.combat.art("me", r.p, 1);
  r.run(WINDUP.sunfall! + 1.1);
  const after = r.foes().map((e) => e.hp);
  r.run(3);
  assert.ok(r.foes().some((e, i) => e.hp < after[i]));
});
