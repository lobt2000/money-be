import pg from "pg";
import type { Config } from "../config.js";

/** Anything that can run a query: the pool itself, or one client inside a transaction. */
export type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

export function createPool(config: Config["db"]): pg.Pool {
  return new pg.Pool({ ...config, max: 10 });
}

/**
 * Runs `work` in a transaction. Every statement must go through the client it receives:
 * queries sent to the pool would run on another connection, outside the transaction.
 */
export async function transaction<T>(pool: pg.Pool, work: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
