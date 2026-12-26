import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BESTIARY, CLEAR_TOKENS, FIRST_CLEAR_TOKENS, GEAR, NO_GEAR, OUTFITTER, WILD_GEAR_LEVEL,
  canUse, colossusItem, combine, dropChance, gearDef, gearForClass, gearStats, getWorld, groundHeightAt,
  itemStats, rollClear, rollKill, tempering, tokenPrice, type OwnedGear,
} from "./index.ts";

/** A repeatable stand-in for Math.random. */
function seeded(seed: number) {
  let a = seed;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return (a >>> 0) / 4294967296; };
}
const CLASSES = ["saber", "archer", "vanguard", "lancer"];

test("every class can fill each slot from the wild and from the Colossus", () => {
  assert.equal(new Set(GEAR.map((g) => g.id)).size, GEAR.length);
  for (const c of CLASSES) {
    for (const slot of ["weapon", "armour", "charm"] as const) {
      const list = gearForClass(c, slot);
      assert.ok(list.some((g) => g.source === "wild"), `${c} ${slot} wild`);
      assert.ok(list.some((g) => g.source === "colossus"), `${c} ${slot} colossus`);
    }
  }
});

test("stats grow with level and quality, and stay within the health field", () => {
  for (const def of GEAR.filter((g) => g.slot !== "charm")) {
    const total = (i: OwnedGear) => { const s = itemStats(i); return s.health + s.guard + s.hp + s.cut; };
    for (let q = 1; q <= 4; q++) for (let l = 1; l < 6; l++) {
      assert.ok(total({ id: def.id, quality: q, level: l + 1 }) > total({ id: def.id, quality: q, level: l }));
      if (q > 1) assert.ok(total({ id: def.id, quality: q, level: l }) > total({ id: def.id, quality: q - 1, level: l }));
    }
    const best = gearStats({ equipped: { weapon: "", armour: "", charm: "", [def.slot]: def.id }, items: [{ id: def.id, quality: 4, level: 6 }] });
    assert.ok(best.maxHp <= 255 && best.taken > 0.6 && best.health <= 1.6);
  }
});

test("no gear changes nothing, and unowned gear counts for nothing", () => {
  assert.deepEqual(gearStats({ equipped: { weapon: "", armour: "", charm: "" }, items: [] }), NO_GEAR);
  assert.deepEqual(gearStats({ equipped: { weapon: "gullwing-saber", armour: "", charm: "drowned-heart" }, items: [] }), NO_GEAR);
});

test("a better copy improves the item; a useless one becomes marks", () => {
  const have: OwnedGear[] = [{ id: "stormcoat", quality: 2, level: 3 }];
  assert.equal(combine(have, { id: "hullplate", quality: 1, level: 1 }).gained, "new");
  assert.deepEqual(combine(have, { id: "stormcoat", quality: 1, level: 5 }), { item: { id: "stormcoat", quality: 2, level: 5 }, gained: "better", marks: 0 });
  const spare = combine(have, { id: "stormcoat", quality: 2, level: 2 });
  assert.equal(spare.gained, "spare");
  assert.ok(spare.marks > 0);
});

test("drops suit the finder: their class, never above their level, weapon first", () => {
  const rand = seeded(7);
  for (const classId of CLASSES) {
    assert.equal(gearDef(rollKill("wretch", { classId, level: 1, items: [], dry: 0 }, rand).item!.id)!.slot, "weapon");
    for (const kind of [...Object.keys(BESTIARY), "hullbreaker"]) for (let level = 1; level <= 5; level++) {
      const { item, marks } = rollKill(kind, { classId, level, items: [{ id: "stormcoat", quality: 1, level: 1 }], dry: 99 }, rand);
      assert.ok(marks > 0 && item && item.level <= level);
      const def = gearDef(item.id)!;
      assert.ok(canUse(def, classId) && def.source === "wild");
    }
  }
  assert.deepEqual(rollKill("dummy", { classId: "saber", level: 5, items: [], dry: 99 }, rand), { marks: 0, item: null });
  assert.equal(dropChance("heart", 50), 0);
  assert.equal(dropChance("wretch", 20), 1);
});

test("the Colossus always pays tokens, more the first time, and its gear can be bought", () => {
  const rand = seeded(3);
  let own = 0;
  for (let n = 0; n < 2000; n++) {
    const r = rollClear({ classId: "archer", level: 5, items: [], dry: 0 }, false, rand);
    assert.equal(r.tokens, CLEAR_TOKENS);
    const def = gearDef(r.item.id)!;
    assert.ok(canUse(def, "archer"));
    if (def.source === "colossus") own++;
  }
  assert.ok(own > 500 && own < 700, `${own} of 2000 were the Colossus's own`);
  assert.equal(rollClear({ classId: "archer", level: 5, items: [], dry: 0 }, true, rand).tokens, FIRST_CLEAR_TOKENS);
  for (const def of GEAR) assert.equal(tokenPrice(def) > 0, def.source === "colossus");
});

test("tempering stops at your level, then at the wild limit", () => {
  const item = { id: "hullplate", quality: 2, level: 2 };
  assert.ok("reason" in tempering(item, 2));
  const step = tempering(item, 3);
  assert.ok("cost" in step && step.cost > 0 && step.next.level === 3);
  assert.ok("reason" in tempering({ ...item, level: WILD_GEAR_LEVEL }, 5));
  assert.ok("reason" in tempering(colossusItem(gearDef("drowned-plate")!), 5));
  assert.ok("reason" in tempering({ id: "gull-feather", quality: 3, level: 1 }, 5));
});

test("the outfitter stands on open ground", () => {
  const w = getWorld();
  assert.ok(Math.abs(groundHeightAt(w, OUTFITTER.x, OUTFITTER.z, 200) - OUTFITTER.y) < 0.3);
});
