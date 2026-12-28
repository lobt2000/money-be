import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { migrate } from "../src/db/migrate.js";
import { loadConfig } from "../src/config.js";
import { createTestPool } from "./helpers.js";

test("migrations keep the data of a v1 database and run once", async () => {
  const pool = await createTestPool();
  await pool.query(await readFile(new URL("../src/db/migrations/001_initial.sql", import.meta.url), "utf8"));
  await pool.query(`
    INSERT INTO wallets VALUES ('w1', 1000.1, '4798811485900948'), ('w2', NULL, '2849708795244879');
    INSERT INTO users VALUES ('u1', 'a@example.com', 'x', 'w1', true), ('u2', 'b@example.com', 'x', 'w2', NULL);
    INSERT INTO history (id, amount, action, wallet_id, status, date)
      VALUES ('h1', 10, 'deposit', 'w1', 'Success', '9/10/2024, 1:09:06 PM'),
             ('h2', 10, 'deposit', 'w1', 'Success', '10/2/2024, 1:09:06 AM');
    INSERT INTO chat VALUES ('c1', 'u1', 'u2', 'm1'), ('c2', 'u2', 'u1', 'm2');
    INSERT INTO messages VALUES ('m1', 'Hi', '9/10/2024, 1:09:06 PM', 'c1', 'u1'),
                                ('m2', 'Hello', '9/10/2024, 1:09:14 PM', 'c2', 'u2');
  `);

  assert.deepEqual(await migrate(pool), ["001_initial.sql", "002_types_and_constraints.sql"]);
  assert.deepEqual(await migrate(pool), []);

  const wallets = await pool.query("SELECT balance::float8 AS balance FROM wallets ORDER BY id");
  assert.deepEqual(wallets.rows, [{ balance: 1000.1 }, { balance: 0 }]);
  const history = await pool.query("SELECT id FROM history ORDER BY date DESC");
  assert.deepEqual(history.rows, [{ id: "h2" }, { id: "h1" }]);
  const messages = await pool.query("SELECT DISTINCT chat_id FROM messages");
  assert.deepEqual(messages.rows, [{ chat_id: "c1" }]);
});

test("two instances starting together both succeed", async () => {
  const pool = await createTestPool();
  const results = await Promise.all([migrate(pool), migrate(pool)]);
  assert.deepEqual(results.map((applied) => applied.length).sort(), [0, 2]);
});

test("production refuses to start without its settings", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production" }), /JWT_SECRET is required/);
  assert.throws(() => loadConfig({ JWT_SECRET: "short" }), /at least 32/);
});
