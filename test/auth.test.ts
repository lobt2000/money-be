import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "./helpers.js";

const { app, pool, mails, call, login, lastMailToken, createUser, PASSWORD } = await createTestApp();

test("a user registers, verifies the email and signs in", async () => {
  const body = { email: "New.User@example.com", password: PASSWORD };
  assert.equal((await call("POST", "/auth/register", { body })).status, 201);
  assert.equal(mails.at(-1)?.to, "new.user@example.com");

  assert.equal((await call("POST", "/auth/login", { body })).status, 403);
  await call("POST", "/auth/verifyUser", { body: { token: lastMailToken() } });
  const token = await login("new.user@EXAMPLE.com");

  const profile = await call("GET", "/user", { token });
  assert.equal(profile.body.email, "new.user@example.com");
  assert.match(profile.body.wallet, /^\d{16}$/);
  assert.equal(profile.body.balance, 0);
  assert.equal("password" in profile.body, false);
});

test("registration rejects a taken email, a bad email and a short password", async () => {
  const user = await createUser();
  const register = (email: string, password: string) =>
    call("POST", "/auth/register", { body: { email, password } }).then((response) => response.status);

  assert.equal(await register(user.email.toUpperCase(), PASSWORD), 409);
  assert.equal(await register("not-an-email", PASSWORD), 400);
  assert.equal(await register("short@example.com", "1234567"), 400);
});

test("a wrong password and an unknown email look the same", async () => {
  const user = await createUser();
  const wrong = await call("POST", "/auth/login", { body: { email: user.email, password: "wrong password" } });
  const unknown = await call("POST", "/auth/login", { body: { email: "nobody@example.com", password: "wrong" } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
});

test("a user id can no longer be used to verify an account", async () => {
  await call("POST", "/auth/register", { body: { email: "unverified@example.com", password: PASSWORD } });
  const { rows } = await pool.query("SELECT id FROM users WHERE email = 'unverified@example.com'");
  assert.equal((await call("POST", "/auth/verifyUser", { body: { id: rows[0].id } })).status, 400);
  assert.equal((await call("POST", "/auth/verifyUser", { body: { token: rows[0].id } })).status, 401);
});

test("a password reset works once and signs out every session", async () => {
  const user = await createUser();
  await call("POST", "/auth/forgetPassword", { body: { email: user.email } });
  const token = lastMailToken();

  const reset = (password: string) => call("POST", "/auth/resetPassword", { body: { token, password } });
  assert.equal((await reset("a new password")).status, 200);
  assert.equal((await reset("another password")).status, 401);

  assert.equal((await call("GET", "/user", { token: user.token })).status, 401);
  await login(user.email, "a new password");
});

test("tokens only work for their own purpose", async () => {
  const user = await createUser();
  await call("POST", "/auth/forgetPassword", { body: { email: user.email } });
  const resetToken = lastMailToken();

  assert.equal((await call("GET", "/user", { token: resetToken })).status, 401);
  assert.equal(
    (await call("POST", "/auth/resetPassword", { body: { token: user.token, password: "a new password" } })).status,
    401,
  );
});

test("forgetPassword and resendVerification do not reveal who is registered", async () => {
  const sent = mails.length;
  for (const path of ["/auth/forgetPassword", "/auth/resendVerification"]) {
    assert.equal((await call("POST", path, { body: { email: "nobody@example.com" } })).status, 200);
  }
  assert.equal(mails.length, sent);
});

test("a verification email can be requested again", async () => {
  const body = { email: "resend@example.com", password: PASSWORD };
  await call("POST", "/auth/register", { body });
  const sent = mails.length;
  await call("POST", "/auth/resendVerification", { body: { email: body.email } });
  assert.equal(mails.length, sent + 1);
  assert.equal((await call("POST", "/auth/verifyUser", { body: { token: lastMailToken() } })).status, 200);
});

test("every private route needs a token", async () => {
  const routes = [
    ["GET", "/user"],
    ["GET", "/user/forChat"],
    ["GET", "/wallet"],
    ["PUT", "/wallet/deposit"],
    ["PUT", "/wallet/withdrawal"],
    ["PUT", "/transaction/transact"],
    ["PUT", "/transaction/statusUpdate"],
    ["GET", "/history"],
    ["GET", "/history/search?id=1"],
    ["GET", "/chat"],
    ["GET", "/chat/message/1"],
    ["DELETE", "/chat/1"],
    ["DELETE", "/auth/delete"],
  ] as const;
  for (const [method, path] of routes) {
    const { status } = await call(method, path, { body: method === "PUT" ? {} : undefined });
    assert.ok(status === 401 || status === 400, `${method} ${path} answered ${status}`);
    assert.notEqual((await call(method, path, { token: "forged.token.value" })).status, 200);
  }
});

test("deleting an account removes the user, the wallet and pending payments", async () => {
  const sender = await createUser(100);
  const reciever = await createUser();
  await call("PUT", "/transaction/transact", { token: sender.token, body: { wallet: reciever.wallet, amount: 10 } });

  assert.equal((await call("DELETE", "/auth/delete", { token: sender.token })).status, 204);
  assert.equal((await call("GET", "/user", { token: sender.token })).status, 401);
  assert.equal((await pool.query("SELECT 1 FROM wallets WHERE id = $1", [sender.walletId])).rowCount, 0);
  const history = await call("GET", "/history", { token: reciever.token });
  assert.equal(history.body.items[0].status, "Cancel");
});

test("unexpected errors do not leak details", async () => {
  const failing = app.auth.login;
  app.auth.login = async () => {
    throw new Error("relation users does not exist");
  };
  const { status, body } = await call("POST", "/auth/login", { body: { email: "a@example.com", password: "x" } });
  app.auth.login = failing;
  assert.equal(status, 500);
  assert.doesNotMatch(JSON.stringify(body), /relation/);
});
