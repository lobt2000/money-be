import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "./helpers.js";

const { pool, call, createUser, balanceOf } = await createTestApp();
type User = Awaited<ReturnType<typeof createUser>>;

const CARD = "4242424242424242";
const pay = (from: User, to: User, amount: number) =>
  call("PUT", "/transaction/transact", { token: from.token, body: { wallet: to.wallet, amount, comment: "Lunch" } });
const setStatus = (user: User, transact_id: string, status: string, extra = {}) =>
  call("PUT", "/transaction/statusUpdate", { token: user.token, body: { transact_id, status, ...extra } });
const latest = async (user: User) => (await call("GET", "/history", { token: user.token })).body.items[0];

test("deposit and withdrawal change the balance and are recorded", async () => {
  const user = await createUser();
  const deposit = await call("PUT", "/wallet/deposit", { token: user.token, body: { amount: 0.1, card: CARD } });
  assert.deepEqual(deposit.body, { balance: 0.1 });
  await call("PUT", "/wallet/deposit", { token: user.token, body: { amount: 0.2, card: CARD } });
  assert.equal(await balanceOf(user.token), 0.3);

  const withdrawal = await call("PUT", "/wallet/withdrawal", { token: user.token, body: { amount: 0.3, card: CARD } });
  assert.deepEqual(withdrawal.body, { balance: 0 });

  const entry = await latest(user);
  assert.equal(entry.action, "withdrawal");
  assert.equal(entry.amount, -0.3);
  assert.equal(entry.card, "**** 4242");
});

test("invalid amounts and cards are rejected", async () => {
  const user = await createUser(100);
  for (const body of [
    { amount: -50, card: CARD },
    { amount: 0, card: CARD },
    { amount: 1.001, card: CARD },
    { amount: 10, card: "1234" },
    { amount: 10, card: "abcdabcdabcdabcd" },
  ]) {
    assert.equal((await call("PUT", "/wallet/deposit", { token: user.token, body })).status, 400);
  }
  const tooMuch = await call("PUT", "/wallet/withdrawal", { token: user.token, body: { amount: 100.01, card: CARD } });
  assert.equal(tooMuch.status, 400);
  assert.equal(await balanceOf(user.token), 100);
});

test("money moves only when the reciever accepts", async () => {
  const [sender, reciever] = [await createUser(100), await createUser(5)];
  assert.equal((await pay(sender, reciever, 40)).status, 201);
  assert.equal(await balanceOf(sender.token), 100);

  const entry = await latest(reciever);
  assert.equal(entry.status, "Pending");
  assert.equal(entry.comment, "Lunch");
  assert.equal(entry.wallet, sender.wallet);

  assert.deepEqual((await setStatus(reciever, entry.transact_id, "Success")).body, { balance: 45 });
  assert.equal(await balanceOf(sender.token), 60);
  assert.equal((await latest(sender)).status, "Success");
});

test("a declined payment moves nothing", async () => {
  const [sender, reciever] = [await createUser(100), await createUser()];
  await pay(sender, reciever, 40);
  const { transact_id } = await latest(reciever);
  assert.equal((await setStatus(reciever, transact_id, "Cancel")).status, 200);
  assert.equal((await setStatus(reciever, transact_id, "Success")).status, 409);
  assert.equal(await balanceOf(sender.token), 100);
});

test("payments to oneself, to unknown wallets and above the balance are rejected", async () => {
  const [sender, reciever] = [await createUser(10), await createUser()];
  assert.equal((await pay(sender, sender, 1)).status, 400);
  assert.equal((await pay(sender, { ...reciever, wallet: "0000000000000000" }, 1)).status, 404);
  assert.equal((await pay(sender, reciever, 11)).status, 400);
  assert.equal((await pay(sender, reciever, -5)).status, 400);
});

test("the sender cannot accept, the reciever cannot revert, others see nothing", async () => {
  const [sender, reciever, stranger] = [await createUser(100), await createUser(), await createUser()];
  await pay(sender, reciever, 40);
  const { transact_id } = await latest(reciever);

  assert.equal((await setStatus(sender, transact_id, "Success")).status, 403);
  assert.equal((await setStatus(stranger, transact_id, "Success")).status, 404);
  await setStatus(reciever, transact_id, "Success");
  assert.equal((await setStatus(reciever, transact_id, "Revert")).status, 403);
  assert.equal(await balanceOf(reciever.token), 40);
});

test("the amount and the wallet in a status update are ignored", async () => {
  const [sender, reciever, victim] = [await createUser(100), await createUser(), await createUser(500)];
  await pay(sender, reciever, 1);
  const { transact_id } = await latest(reciever);
  await setStatus(reciever, transact_id, "Success", { amount: 500, wallet: victim.wallet });
  assert.equal(await balanceOf(victim.token), 500);
  assert.equal(await balanceOf(reciever.token), 1);
});

test("the sender can revert only the latest payment, and only unspent money", async () => {
  const [sender, reciever] = [await createUser(100), await createUser()];
  await pay(sender, reciever, 30);
  const { transact_id } = await latest(reciever);
  await setStatus(reciever, transact_id, "Success");

  await call("PUT", "/wallet/withdrawal", { token: reciever.token, body: { amount: 10, card: CARD } });
  assert.equal((await setStatus(sender, transact_id, "Revert")).status, 400);
  await call("PUT", "/wallet/deposit", { token: reciever.token, body: { amount: 10, card: CARD } });
  assert.deepEqual((await setStatus(sender, transact_id, "Revert")).body, { balance: 100 });
  assert.equal(await balanceOf(reciever.token), 0);

  await pay(sender, reciever, 30);
  const second = (await latest(reciever)).transact_id;
  await setStatus(reciever, second, "Success");
  await call("PUT", "/wallet/deposit", { token: sender.token, body: { amount: 1, card: CARD } });
  assert.equal((await setStatus(sender, second, "Revert")).status, 409);
});

test("parallel requests cannot spend or accept the same money twice", async () => {
  const [sender, reciever] = [await createUser(100), await createUser()];
  const withdrawals = await Promise.all(
    Array.from({ length: 10 }, () =>
      call("PUT", "/wallet/withdrawal", { token: sender.token, body: { amount: 30, card: CARD } }),
    ),
  );
  assert.equal(withdrawals.filter((response) => response.status === 200).length, 3);
  assert.equal(await balanceOf(sender.token), 10);

  await pay(sender, reciever, 5);
  const { transact_id } = await latest(reciever);
  const accepts = await Promise.all(Array.from({ length: 8 }, () => setStatus(reciever, transact_id, "Success")));
  assert.equal(accepts.filter((response) => response.status === 200).length, 1);
  assert.equal(await balanceOf(reciever.token), 5);
  assert.equal(await balanceOf(sender.token), 5);
});

test("crossing payments accepted at the same time do not deadlock", async () => {
  const [a, b] = [await createUser(100), await createUser(100)];
  await Promise.all(Array.from({ length: 5 }, () => Promise.all([pay(a, b, 1), pay(b, a, 1)])));
  const incoming = async (user: User) =>
    (await call("GET", "/history", { token: user.token })).body.items.filter(
      (item: { action: string }) => item.action === "income",
    );
  const [toA, toB] = [await incoming(a), await incoming(b)];
  const responses = await Promise.all([
    ...toA.map((item: { transact_id: string }) => setStatus(a, item.transact_id, "Success")),
    ...toB.map((item: { transact_id: string }) => setStatus(b, item.transact_id, "Success")),
  ]);
  assert.ok(responses.every((response) => response.status === 200));
  assert.equal((await balanceOf(a.token)) + (await balanceOf(b.token)), 200);
});

test("a failed step rolls back the whole payment", async () => {
  const [sender, reciever] = [await createUser(100), await createUser()];
  await pay(sender, reciever, 40);
  const { transact_id } = await latest(reciever);
  await pool.query(`ALTER TABLE history ADD CONSTRAINT no_success CHECK (status <> 'Success') NOT VALID`);
  try {
    assert.equal((await setStatus(reciever, transact_id, "Success")).status, 500);
  } finally {
    await pool.query("ALTER TABLE history DROP CONSTRAINT no_success");
  }
  assert.equal(await balanceOf(sender.token), 100);
  assert.equal(await balanceOf(reciever.token), 0);
});

test("history is private, paged and searchable by id", async () => {
  const [user, stranger] = [await createUser(), await createUser()];
  for (let amount = 1; amount <= 3; amount++) {
    await call("PUT", "/wallet/deposit", { token: user.token, body: { amount, card: CARD } });
  }
  const page = (n: number) => call("GET", `/history?limit=2&page=${n}`, { token: user.token });
  const [first, second] = [(await page(0)).body, (await page(1)).body];
  assert.deepEqual(
    first.items.map((item: { amount: number }) => item.amount),
    [3, 2],
  );
  assert.equal(first.has_more, true);
  assert.deepEqual(
    second.items.map((item: { amount: number }) => item.amount),
    [1],
  );
  assert.equal(second.has_more, false);

  const { id } = first.items[0];
  assert.equal((await call("GET", `/history/search?id=${id}`, { token: user.token })).body.length, 1);
  assert.equal((await call("GET", `/history/search?id=${id}`, { token: stranger.token })).body.length, 0);
});
