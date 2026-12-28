// Runs all test files in parallel against one throwaway PostgreSQL. Each file creates its own database.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { startEmbeddedDb } from "./embedded-db.js";

const files = process.argv.slice(2);
if (files.length === 0) {
  files.push(
    ...readdirSync("test")
      .filter((file) => file.endsWith(".test.ts"))
      .map((file) => `test/${file}`),
  );
}

const db = await startEmbeddedDb();
try {
  process.exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--test", "--test-concurrency=4", "--test-timeout=60000", ...files],
      { stdio: "inherit", env: { ...process.env, TEST_DB_PORT: String(db.config.port) } },
    );
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
} finally {
  await db.stop();
}
