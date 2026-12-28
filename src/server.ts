import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/db.js";
import { migrate } from "./db/migrate.js";

const config = loadConfig();
const pool = createPool(config.db);
const app = await buildApp({ config, pool });

// Without a listener, a dropped idle connection would crash the process.
pool.on("error", (error) => app.log.error({ err: error }, "Idle database connection failed"));
app.addHook("onClose", () => pool.end());

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

try {
  const applied = await migrate(pool);
  if (applied.length > 0) app.log.info(`Applied migrations: ${applied.join(", ")}`);
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, "The server could not start");
  await app.close();
  process.exit(1);
}
