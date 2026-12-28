import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";
import { DEMO_USERS, seed } from "./seed-data.js";

const config = loadConfig();
if (config.production) throw new Error("The demo data must not be loaded into a production database");

const pool = createPool(config.db);
try {
  await migrate(pool);
  await seed(pool);
  console.log(`Demo users: ${DEMO_USERS.map((user) => user.email).join(", ")}. Password: see scripts/seed-data.ts`);
} finally {
  await pool.end();
}
