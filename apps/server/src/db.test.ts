import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openSql, Store, type Sql } from "./db.ts";

// A real (in-process) Postgres in a throwaway folder, whatever the environment says.
const dir = mkdtempSync(join(tmpdir(), "worlds-edge-test-"));
let sql: Sql, store: Store, account = 0, count = 0;

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.DATA_DIR = dir;
  sql = await openSql();
  store = new Store(sql);
  account = await store.accountFor("test", "gear");
});
after(async () => { await sql.close(); rmSync(dir, { recursive: true, force: true }); });

async function character() {
  const c = await store.createCharacter(account, {
    name: `Gear ${"abcdefghij"[count++]}`, origin: "skyborn", classId: "archer", mantle: "storm",
    appearance: { skin: "#e9b48a", hair: "#2b2f3a", outfit: "#2ec4b6" },
  });
  return c.id;
}

test("a new character owns nothing", async () => {
  assert.deepEqual(await store.getGear(await character()), { marks: 0, tokens: 0, clears: 0, equipped: { weapon: "", armour: "", charm: "" }, items: [] });
});

test("a better copy improves the item and a worse one never harms it", async () => {
  const id = await character();
  await store.grantLoot(id, 5, { id: "stormcoat", quality: 2, level: 3 });
  await store.grantLoot(id, 5, { id: "stormcoat", quality: 1, level: 4 });
  await store.grantLoot(id, 5, null);
  const g = await store.getGear(id);
  assert.deepEqual(g.items, [{ id: "stormcoat", quality: 2, level: 4 }]);
  assert.equal(g.marks, 15);
});

test("a clear pays once per run, however often it's claimed", async () => {
  const id = await character();
  const loot = { marks: 40, tokens: 6, item: { id: "drowned-bow", quality: 4, level: 6 } };
  const results = await Promise.all([1, 2, 3].map(() => store.grantClear("run-1", id, 200, loot)));
  assert.deepEqual(results.filter((r) => r !== null), [200]);
  assert.equal(await store.grantClear("run-2", id, 200, { ...loot, item: null }), 400);
  const g = await store.getGear(id);
  assert.deepEqual([g.marks, g.tokens, g.clears, g.items.length], [80, 12, 2, 1]);
});

test("tempering takes the marks and raises the item together", async () => {
  const id = await character();
  await store.grantLoot(id, 100, { id: "dockyard-bow", quality: 1, level: 1 });
  assert.equal(await store.temperItem(id, "hullplate", 2, 40), false, "not owned");
  assert.equal(await store.temperItem(id, "dockyard-bow", 3, 40), false, "skips a level");
  assert.equal(await store.temperItem(id, "dockyard-bow", 2, 101), false, "too dear");
  const twice = await Promise.all([store.temperItem(id, "dockyard-bow", 2, 40), store.temperItem(id, "dockyard-bow", 2, 40)]);
  assert.equal(twice.filter(Boolean).length, 1);
  const g = await store.getGear(id);
  assert.deepEqual([g.marks, g.items[0].level], [60, 2]);
});

test("tokens buy an item once and never go below zero", async () => {
  const id = await character();
  await store.grantLoot(id, 0, null, 10);
  const plate = { id: "drowned-plate", quality: 4, level: 6 };
  const twice = await Promise.all([store.buyItem(id, plate, 9), store.buyItem(id, plate, 9)]);
  assert.equal(twice.filter(Boolean).length, 1);
  assert.equal(await store.buyItem(id, { id: "breakers-bell", quality: 4, level: 1 }, 6), false);
  const g = await store.getGear(id);
  assert.deepEqual([g.tokens, g.items], [1, [plate]]);
});

test("what's worn is remembered, and goes with the character", async () => {
  const id = await character();
  await store.grantLoot(id, 0, { id: "gull-feather", quality: 3, level: 1 });
  await store.saveEquipped(id, { weapon: "", armour: "", charm: "gull-feather" });
  assert.equal((await store.getGear(id)).equipped.charm, "gull-feather");
  assert.ok(await store.deleteCharacter(id, account));
  assert.deepEqual((await store.getGear(id)).items, []);
});
