/**
 * Persistence. Uses Postgres when DATABASE_URL is set; otherwise PGlite, an
 * in-process Postgres (WASM) stored under ./data, so local development needs no
 * database install. Both run the same SQL.
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  defaultMantlePathFor, defaultTechniqueFor,
  type CharacterDraft, type CharacterSummary, type Equipped, type GearState, type OwnedGear,
} from "@worlds-edge/shared";

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

const MIGRATION = /* sql */ `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);
CREATE TABLE IF NOT EXISTS characters (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  origin TEXT NOT NULL,
  class_id TEXT NOT NULL,
  mantle TEXT NOT NULL,
  appearance JSONB NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  pos_x REAL, pos_y REAL, pos_z REAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE characters ADD COLUMN IF NOT EXISTS mantle_awakened BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS colossus_clears INTEGER NOT NULL DEFAULT 0;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS technique TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN IF NOT EXISTS mantle_path TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN IF NOT EXISTS quest_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS tester BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS marks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS weapon TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN IF NOT EXISTS armour TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN IF NOT EXISTS charm TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS character_items (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  quality INTEGER NOT NULL,
  level INTEGER NOT NULL,
  found_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (character_id, item_id)
);
CREATE TABLE IF NOT EXISTS dungeon_clears (
  run_id TEXT NOT NULL,
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, character_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS characters_name_unique ON characters (lower(name));
CREATE INDEX IF NOT EXISTS characters_account ON characters (account_id);
`;

/**
 * PGlite is single-process: two servers opening the same folder corrupt it.
 * Refuse to start if another live process holds the lock.
 */
function lockDataDir(lockFile: string): () => void {
  if (existsSync(lockFile)) {
    const pid = Number(readFileSync(lockFile, "utf8"));
    let alive = false;
    try { if (pid && pid !== process.pid) { process.kill(pid, 0); alive = true; } } catch { /* not running: stale lock */ }
    if (alive) {
      throw new Error(`Another server (process ${pid}) is already using ${lockFile.replace(/\.lock$/, "")}. Stop it, or set DATA_DIR to a different folder.`);
    }
  }
  writeFileSync(lockFile, String(process.pid));
  const release = () => { try { if (readFileSync(lockFile, "utf8") === String(process.pid)) unlinkSync(lockFile); } catch { /* already gone */ } };
  process.once("exit", release);
  return release;
}

export async function openSql(): Promise<Sql> {
  let sql: Sql;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "0" ? undefined : process.env.DATABASE_URL.includes("localhost") ? undefined : { rejectUnauthorized: false },
      max: 5,
    });
    sql = {
      async query(text, params) { return (await pool.query(text, params as unknown[])).rows; },
      async exec(text) { await pool.query(text); },
      async close() { await pool.end(); },
    };
    console.log("Database: Postgres");
  } else {
    const dir = resolve(process.env.DATA_DIR ?? "data", "pglite");
    mkdirSync(dir, { recursive: true });
    const releaseLock = lockDataDir(`${dir}.lock`);
    const { PGlite } = await import("@electric-sql/pglite");
    const db = await PGlite.create(dir);
    sql = {
      async query<T>(text: string, params?: unknown[]) { return (await db.query<T>(text, params)).rows; },
      async exec(text) { await db.exec(text); },
      async close() { await db.close(); releaseLock(); },
    };
    console.log(`Database: PGlite at ${dir}`);
  }
  await sql.exec(MIGRATION);
  return sql;
}

interface CharacterRow {
  id: number;
  account_id: number;
  name: string;
  origin: string;
  class_id: string;
  mantle: string;
  appearance: CharacterDraft["appearance"];
  level: number;
  xp: number;
  mantle_awakened: boolean;
  technique: string;
  mantle_path: string;
  quest_step: number;
  tester: boolean;
  pos_x: number | null;
  pos_y: number | null;
  pos_z: number | null;
  updated_at: Date | string;
}

export interface StoredCharacter extends CharacterSummary {
  accountId: number;
  xp: number;
  mantleAwakened: boolean;
  questStep: number;
  position: { x: number; y: number; z: number } | null;
}

export interface Progress {
  x: number; y: number; z: number;
  xp: number;
  level: number;
  mantleAwakened: boolean;
  technique: string;
  mantlePath: string;
  questStep: number;
}

function toCharacter(r: CharacterRow): StoredCharacter {
  const classId = r.class_id as StoredCharacter["classId"];
  const mantle = r.mantle as StoredCharacter["mantle"];
  return {
    id: r.id,
    accountId: r.account_id,
    name: r.name,
    origin: r.origin as StoredCharacter["origin"],
    classId,
    mantle,
    appearance: typeof r.appearance === "string" ? JSON.parse(r.appearance) : r.appearance,
    level: r.level,
    xp: r.xp,
    mantleAwakened: r.mantle_awakened,
    technique: r.technique || defaultTechniqueFor(classId),
    mantlePath: r.mantle_path || defaultMantlePathFor(mantle),
    questStep: r.quest_step ?? 0,
    tester: r.tester,
    updatedAt: new Date(r.updated_at).toISOString(),
    position: r.pos_x === null || r.pos_y === null || r.pos_z === null ? null : { x: r.pos_x, y: r.pos_y, z: r.pos_z },
  };
}

/** What a character owns and how often they've beaten the Colossus. */
export interface StoredGear extends GearState { clears: number }

/**
 * Upsert for a found item, keeping the best of both copies. `from` names the
 * rows that decide whether (and for whom) the grant happens.
 */
const keepItem = (from: string, id: string, quality: string, level: string) =>
  `INSERT INTO character_items (character_id, item_id, quality, level)
   SELECT ${from}, ${id}::text, ${quality}::int, ${level}::int FROM ${from.split(".")[0]} WHERE ${id}::text IS NOT NULL
   ON CONFLICT (character_id, item_id) DO UPDATE
     SET quality = GREATEST(character_items.quality, EXCLUDED.quality), level = GREATEST(character_items.level, EXCLUDED.level)`;

export class NameTakenError extends Error { }

export class Store {
  constructor(private sql: Sql) { }

  /** Find or create the account for an identity provider subject. Returns the account id. */
  async accountFor(provider: string, subject: string): Promise<number> {
    const rows = await this.sql.query<{ id: number }>(
      `INSERT INTO accounts (provider, subject) VALUES ($1, $2)
       ON CONFLICT (provider, subject) DO UPDATE SET last_login_at = now()
       RETURNING id`,
      [provider, subject],
    );
    return rows[0].id;
  }

  async listCharacters(accountId: number): Promise<StoredCharacter[]> {
    const rows = await this.sql.query<CharacterRow>(
      `SELECT * FROM characters WHERE account_id = $1 ORDER BY updated_at DESC`, [accountId],
    );
    return rows.map(toCharacter);
  }

  async countCharacters(accountId: number): Promise<number> {
    const rows = await this.sql.query<{ n: number }>(`SELECT count(*)::int AS n FROM characters WHERE account_id = $1`, [accountId]);
    return rows[0].n;
  }

  async createCharacter(accountId: number, d: CharacterDraft): Promise<StoredCharacter> {
    try {
      const rows = await this.sql.query<CharacterRow>(
        `INSERT INTO characters (account_id, name, origin, class_id, mantle, appearance, technique, mantle_path)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING *`,
        [accountId, d.name, d.origin, d.classId, d.mantle, JSON.stringify(d.appearance), defaultTechniqueFor(d.classId), defaultMantlePathFor(d.mantle)],
      );
      return toCharacter(rows[0]);
    } catch (err) {
      if (String((err as { code?: string }).code) === "23505") throw new NameTakenError("That name is taken.");
      throw err;
    }
  }

  async getCharacter(id: number, accountId: number): Promise<StoredCharacter | null> {
    const rows = await this.sql.query<CharacterRow>(
      `SELECT * FROM characters WHERE id = $1 AND account_id = $2`, [id, accountId],
    );
    return rows[0] ? toCharacter(rows[0]) : null;
  }

  /** Test characters only: change what a character is. Marks them as one for good. */
  async saveTester(id: number, classId: string, mantle: string): Promise<void> {
    await this.sql.query(`UPDATE characters SET tester = true, class_id = $2, mantle = $3 WHERE id = $1`, [id, classId, mantle]);
  }

  async deleteCharacter(id: number, accountId: number): Promise<boolean> {
    const rows = await this.sql.query(`DELETE FROM characters WHERE id = $1 AND account_id = $2 RETURNING id`, [id, accountId]);
    return rows.length > 0;
  }

  /**
   * Record a dungeon clear and grant its XP, currency and item in ONE statement, so the reward
   * can't be claimed twice for the same run (reconnecting, double messages).
   * Returns the character's new XP, or null if this run was already rewarded.
   */
  async grantClear(runId: string, characterId: number, xp: number, loot: { marks: number; tokens: number; item: OwnedGear | null }): Promise<number | null> {
    const rows = await this.sql.query<{ xp: number }>(
      `WITH ins AS (
         INSERT INTO dungeon_clears (run_id, character_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING RETURNING character_id
       ), kept AS (
         ${keepItem("ins.character_id", "$6", "$7", "$8")}
       )
       UPDATE characters SET xp = LEAST(xp + $3, 65535), colossus_clears = colossus_clears + 1,
         marks = marks + $4, tokens = tokens + $5, updated_at = now()
       WHERE id IN (SELECT character_id FROM ins)
       RETURNING xp`,
      [runId, characterId, xp, loot.marks, loot.tokens, loot.item?.id ?? null, loot.item?.quality ?? 0, loot.item?.level ?? 0],
    );
    return rows[0]?.xp ?? null;
  }

  // --- Gear: every change is one statement, so it happens completely or not at all ---

  async getGear(characterId: number): Promise<StoredGear> {
    const [[c], items] = await Promise.all([
      this.sql.query<{ marks: number; tokens: number; weapon: string; armour: string; charm: string; colossus_clears: number }>(
        `SELECT marks, tokens, weapon, armour, charm, colossus_clears FROM characters WHERE id = $1`, [characterId]),
      this.sql.query<{ item_id: string; quality: number; level: number }>(
        `SELECT item_id, quality, level FROM character_items WHERE character_id = $1 ORDER BY found_at`, [characterId]),
    ]);
    return {
      marks: c?.marks ?? 0, tokens: c?.tokens ?? 0, clears: c?.colossus_clears ?? 0,
      equipped: { weapon: c?.weapon ?? "", armour: c?.armour ?? "", charm: c?.charm ?? "" },
      items: items.map((i) => ({ id: i.item_id, quality: i.quality, level: i.level })),
    };
  }

  /** Marks and perhaps an item from a kill. */
  async grantLoot(characterId: number, marks: number, item: OwnedGear | null, tokens = 0): Promise<void> {
    await this.sql.query(
      `WITH who AS (
         UPDATE characters SET marks = marks + $2, tokens = tokens + $6 WHERE id = $1 RETURNING id
       )
       ${keepItem("who.id", "$3", "$4", "$5")}`,
      [characterId, marks, item?.id ?? null, item?.quality ?? 0, item?.level ?? 0, tokens],
    );
  }

  /** Pay marks to raise an item one level. False if they can't afford it or it isn't at the expected level. */
  async temperItem(characterId: number, itemId: string, toLevel: number, cost: number): Promise<boolean> {
    const rows = await this.sql.query(
      `WITH paid AS (
         UPDATE characters SET marks = marks - $4
         WHERE id = $1 AND marks >= $4
           AND EXISTS (SELECT 1 FROM character_items WHERE character_id = $1 AND item_id = $2 AND level = $3 - 1)
         RETURNING id
       )
       UPDATE character_items SET level = $3
       WHERE character_id IN (SELECT id FROM paid) AND item_id = $2 RETURNING item_id`,
      [characterId, itemId, toLevel, cost],
    );
    return rows.length > 0;
  }

  /** Pay rim tokens for an item. False if they can't afford it or already have it. */
  async buyItem(characterId: number, item: OwnedGear, cost: number): Promise<boolean> {
    const rows = await this.sql.query(
      `WITH paid AS (
         UPDATE characters SET tokens = tokens - $5
         WHERE id = $1 AND tokens >= $5
           AND NOT EXISTS (SELECT 1 FROM character_items WHERE character_id = $1 AND item_id = $2)
         RETURNING id
       )
       INSERT INTO character_items (character_id, item_id, quality, level)
       SELECT id, $2, $3::int, $4::int FROM paid RETURNING item_id`,
      [characterId, item.id, item.quality, item.level, cost],
    );
    return rows.length > 0;
  }

  async saveEquipped(characterId: number, e: Equipped): Promise<void> {
    await this.sql.query(`UPDATE characters SET weapon = $2, armour = $3, charm = $4 WHERE id = $1`, [characterId, e.weapon, e.armour, e.charm]);
  }

  async saveProgress(id: number, p: Progress): Promise<void> {
    await this.sql.query(
      `UPDATE characters SET pos_x = $2, pos_y = $3, pos_z = $4, xp = $5, level = $6, mantle_awakened = $7, technique = $8, mantle_path = $9, quest_step = $10, updated_at = now()
       WHERE id = $1`,
      [id, p.x, p.y, p.z, p.xp, p.level, p.mantleAwakened, p.technique, p.mantlePath, p.questStep],
    );
  }
}
