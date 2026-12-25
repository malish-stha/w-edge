/**
 * Browser check of gear and loot, with screenshots: a real first drop, the gear
 * panel by keyboard and mouse, and the outfitter. Needs dev server + client.
 * Usage: npx tsx scripts/gear-smoke.ts <outDir> [http://localhost:5173/] [browserPath]
 */
import { BROWSER_ARGS } from "./browser-args.ts";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "shots";
const base = process.argv[3] ?? "http://localhost:5173/";
const exe = process.argv[4] ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const tag = Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 4);
const errors: string[] = [];
const check = (ok: boolean, what: string) => { console.log(`${ok ? "✔" : "✖"} ${what}`); if (!ok) errors.push(what); };

const browser = await chromium.launch({ executablePath: exe, headless: true, args: BROWSER_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(8000);
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("GL Driver")) errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${base}?test`);
await page.waitForSelector("#dev-account", { timeout: 15000 });
await page.fill("#dev-account", `kit${tag}`);
await page.click("text=Continue with test account");
await page.waitForSelector("#char-name");
await page.fill("#char-name", `Kit ${tag}`);
for (const c of ["Harbourfolk", "Saber", "Storm"]) await page.click(`.choice:text-is("${c}")`);
await page.click("text=Create and play");
await page.waitForSelector("#hud:not([hidden])", { timeout: 15000 });
await page.waitForTimeout(500);

const we = <T>(fn: string, ...args: unknown[]) => page.evaluate(([f, a]) => (window as any).__we[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>;
const shot = (name: string) => page.screenshot({ path: `${out}/${name}.png` });
const gear = () => we<any>("gear");
async function until(ok: () => Promise<boolean>, ms = 3000) { for (let t = 0; t < ms; t += 100) { if (await ok()) return true; await page.waitForTimeout(100); } return ok(); }

// The empty panel explains where gear comes from.
await page.keyboard.press("KeyI");
check(await page.isVisible("#gear-panel") && ((await page.textContent("#gear-body"))?.includes("first creature you bring down") ?? false), "I opens the gear panel, which says where to start");
await page.keyboard.press("KeyI");
check(!await page.isVisible("#gear-panel"), "I closes it again");

// A real kill: walk up to the nearest wretch and fight it.
await we("teleport", 150, 22, -282);
await page.waitForTimeout(900);
for (let i = 0; i < 90 && !(await gear()).items.length; i++) {
  const me = await we<any>("self");
  const near = (await we<any[]>("enemies")).filter((e) => e.kind === "wretch" && e.state !== 6).map((e) => ({ ...e, d: Math.hypot(e.x - me.x, e.z - me.z) })).sort((a, b) => a.d - b.d)[0];
  if (!near) break;
  if (near.d > 3) { await we("teleport", near.x + 1.6, near.y + 0.3, near.z + 1.6); await page.waitForTimeout(180); }
  const at = await we<any>("self");
  await we("look", Math.atan2(near.x - at.x, near.z - at.z), -0.2);
  await page.keyboard.press("KeyF");
  await page.waitForTimeout(230);
}
check(await until(async () => await page.locator("#finds .find").count() > 0) && (await gear()).equipped.weapon !== "", "the first kill shows its weapon, and you're wearing it");
await page.waitForTimeout(250);
await shot("g1-first-drop");
check((await we<any>("audio")).heard.loot > 0, "finding something has its own sound");

// Compare and wear, with the mouse.
await we("teleport", -60, 4, 24);
for (const m of [{ id: "sailors-mail", quality: 1, level: 1 }, { id: "stormcoat", quality: 3, level: 2 }, { id: "tidebound-shell" }]) await we("send", "dev:loot", m);
await until(async () => (await gear()).items.length === 4);
const before = (await we<any>("self")).maxHp;
await page.keyboard.press("KeyI");
check(await page.locator('[data-item="stormcoat"] .compare .up').count() > 0, "a better coat shows what it would add");
await shot("g2-panel");
await page.click('[data-key="wear-stormcoat"]');
check(await until(async () => (await we<any>("self")).maxHp > before) && await page.locator('[data-item="stormcoat"].worn').count() === 1, "Wear puts it on and raises health");
check(await page.locator(".temper:not([disabled])").count() === 0, "nothing can be bought away from the outfitter");
await page.keyboard.press("Escape");
check(!await page.isVisible("#gear-panel"), "Esc closes the panel");

// The outfitter.
await we("send", "dev:xp", { amount: 120 });
await we("send", "dev:loot", { marks: 200, tokens: 6 });
await we("teleport", -71.5, 4, 24);
await we("look", -Math.PI / 2, -0.1);
await page.waitForTimeout(1500);
check((await page.textContent("#prompt"))?.includes("Visit the outfitter") ?? false, "the outfitter offers to help");
await shot("g3-outfitter");
await page.keyboard.press("KeyE");
await page.waitForSelector("#gear-panel:not([hidden])");
await page.click('[data-key="temper-stormcoat"]');
check(await until(async () => (await gear()).items.find((i: any) => i.id === "stormcoat").level === 3), "tempering raises it a level");
await page.waitForTimeout(150);
await shot("g4-tempered");
await page.click('[data-key="buy-breakers-bell"]');
check(await until(async () => (await gear()).tokens === 0) && (await gear()).items.some((i: any) => i.id === "breakers-bell"), "rim tokens trade for the Colossus's gear");
check((await we<any>("audio")).heard.forge > 0, "the anvil rings");

await browser.close();
console.log(errors.length ? `${errors.length} problem(s):\n${[...new Set(errors)].join("\n")}` : "all gear browser checks passed");
process.exit(errors.length ? 1 : 0);
