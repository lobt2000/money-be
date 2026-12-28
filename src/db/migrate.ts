import { readdir, readFile } from "node:fs/promises";
import type pg from "pg";
import { transaction } from "./db.js";

const MIGRATIONS = new URL("./migrations/", import.meta.url);
const LOCK_ID = 727_001;

/** Applies each file in ./migrations once, in name order. Never drops data. */
export async function migrate(pool: pg.Pool): Promise<string[]> {
  const files = (await readdir(MIGRATIONS)).filter((file) => file.endsWith(".sql")).sort();

  return transaction(pool, async (tx) => {
    // Two instances starting together must not run the same migration twice.
    await tx.query("SELECT pg_advisory_xact_lock($1)", [LOCK_ID]);
    await tx.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await tx.query<{ name: string }>("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((row) => row.name));
    const pending = files.filter((file) => !done.has(file));

    for (const file of pending) {
      await tx.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    }
    return pending;
  });
}
