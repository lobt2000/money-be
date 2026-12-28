// Starts the API with a throwaway PostgreSQL and demo data. Everything is gone when it stops.
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";
import { startEmbeddedDb } from "./embedded-db.js";
import { DEMO_USERS, seed } from "./seed-data.js";

const db = await startEmbeddedDb();
await db.createDatabase("money");
const config = { ...loadConfig(), db: { ...db.config, database: "money" } };

const pool = createPool(config.db);
pool.on("error", () => {});
await migrate(pool);
await seed(pool);

const app = await buildApp({ config, pool });
await app.listen({ host: config.host, port: config.port });
app.log.info(`Demo users: ${DEMO_USERS.map((user) => user.email).join(", ")}. Password: see scripts/seed-data.ts`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
    await db.stop();
    process.exit(0);
  });
}
