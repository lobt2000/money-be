import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after } from "node:test";
import type { InjectOptions } from "fastify";
import pg from "pg";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db/db.js";
import { migrate } from "../src/db/migrate.js";
import type { Mail } from "../src/shared/mailer.js";

const PASSWORD = "correct horse";
const server = { host: "localhost", port: Number(process.env.TEST_DB_PORT), user: "postgres", password: "postgres" };

export async function createTestPool(): Promise<pg.Pool> {
  assert.ok(process.env.TEST_DB_PORT, "Run the tests with `npm test`");
  const database = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ ...server, database: "postgres" });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  const pool = createPool({ ...server, database });
  pool.on("error", () => {});
  after(() => pool.end());
  return pool;
}

export async function createTestApp() {
  const pool = await createTestPool();
  await migrate(pool);

  const mails: Mail[] = [];
  const mailer = { send: async (mail: Mail) => void mails.push(mail) };
  const config = { ...loadConfig({}), bcryptRounds: 4 };
  const app = await buildApp({ config, pool, mailer, logger: false });
  after(() => app.close());

  const call = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    options: { token?: string; body?: InjectOptions["payload"] } = {},
  ) => {
    const response = await app.inject({
      method,
      url: `/api/v1${path}`,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
      payload: options.body,
    });
    return { status: response.statusCode, body: response.body ? response.json() : undefined };
  };

  const lastMailToken = () => new URL(mails.at(-1)!.text.split(": ").at(-1)!).searchParams.get("token")!;

  const login = async (email: string, password = PASSWORD): Promise<string> => {
    const { status, body } = await call("POST", "/auth/login", { body: { email, password } });
    assert.equal(status, 200, JSON.stringify(body));
    return body.accessToken;
  };

  /** A verified, signed-in user with the given balance. */
  const createUser = async (balance = 0) => {
    const email = `${randomUUID()}@example.com`;
    assert.equal((await call("POST", "/auth/register", { body: { email, password: PASSWORD } })).status, 201);
    assert.equal((await call("POST", "/auth/verifyUser", { body: { token: lastMailToken() } })).status, 200);
    const token = await login(email);
    const { body: user } = await call("GET", "/user", { token });
    if (balance) await pool.query("UPDATE wallets SET balance = $1 WHERE id = $2", [balance, user.wallet_id]);
    return { token, email, id: user.id as string, wallet: user.wallet as string, walletId: user.wallet_id as string };
  };

  const balanceOf = async (token: string): Promise<number> => (await call("GET", "/wallet", { token })).body.balance;

  return { app, pool, mails, call, login, lastMailToken, createUser, balanceOf, PASSWORD };
}
