import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { WebSocket } from "ws";
import { createTestApp } from "./helpers.js";

const { app, call, createUser } = await createTestApp();
await app.listen({ host: "127.0.0.1", port: 0 });
const { port } = app.server.address() as { port: number };
type User = Awaited<ReturnType<typeof createUser>>;

const openChat = (from: User, to: User) =>
  call("POST", "/chat/create", { token: from.token, body: { user_reciever_id: to.id } });
const send = (from: User, chat_id: string, text: string, extra = {}) =>
  call("POST", "/chat/message/add", { token: from.token, body: { chat_id, text, ...extra } });

async function join(token: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await once(socket, "open");
  const answer = Promise.race([once(socket, "message"), once(socket, "close")]);
  socket.send(JSON.stringify({ meta: "join", token }));
  const [first] = await answer;
  return { socket, first: String(first) };
}

test("two people share one chat, whoever opens it", async () => {
  const [a, b] = [await createUser(), await createUser()];
  const first = await openChat(a, b);
  const second = await openChat(b, a);
  assert.equal(first.status, 201);
  assert.equal(first.body.last_message, null);
  assert.equal(second.body.chat_id, first.body.chat_id);
  assert.equal((await openChat(a, a)).status, 400);
  assert.equal((await openChat(a, { ...b, id: "nobody" })).status, 404);
});

test("forChat hides only the people one already has a chat with", async () => {
  const [a, b, c] = [await createUser(), await createUser(), await createUser()];
  await openChat(a, b);
  const candidates = async (user: User) =>
    (await call("GET", "/user/forChat", { token: user.token })).body.map((item: { id: string }) => item.id);
  assert.ok(!(await candidates(a)).includes(b.id));
  assert.ok((await candidates(c)).includes(b.id));
  assert.ok(!(await candidates(c)).includes(c.id));
});

test("messages are paged and the active chat comes first", async () => {
  const [a, b, c] = [await createUser(), await createUser(), await createUser()];
  const { chat_id } = (await openChat(a, b)).body;
  const other = (await openChat(a, c)).body.chat_id;
  await send(a, other, "older");
  for (const text of ["1", "2", "3"]) await send(a, chat_id, text);

  const page = async (n: number) =>
    (await call("GET", `/chat/message/${chat_id}?limit=2&page=${n}`, { token: b.token })).body;
  const texts = (body: { messages: { text: string }[] }) => body.messages.map((message) => message.text);
  assert.deepEqual(texts(await page(0)), ["2", "3"]);
  assert.equal((await page(0)).has_more, true);
  assert.deepEqual(texts(await page(1)), ["1"]);
  assert.equal((await page(1)).has_more, false);

  const chats = (await call("GET", "/chat", { token: a.token })).body;
  assert.deepEqual(
    chats.map((chat: { chat_id: string }) => chat.chat_id),
    [chat_id, other],
  );
  assert.equal(chats[0].last_message.text, "3");
});

test("only participants can read, write or delete, and the sender cannot be forged", async () => {
  const [a, b, stranger] = [await createUser(), await createUser(), await createUser()];
  const { chat_id } = (await openChat(a, b)).body;

  assert.equal((await call("GET", `/chat/message/${chat_id}`, { token: stranger.token })).status, 404);
  assert.equal((await send(stranger, chat_id, "hello")).status, 404);
  assert.equal((await call("DELETE", `/chat/${chat_id}`, { token: stranger.token })).status, 404);
  assert.equal((await send(a, chat_id, "it is me", { sender_id: b.id })).body.sender_id, a.id);
  assert.equal((await send(a, chat_id, "   ")).status, 400);
  assert.equal((await call("DELETE", `/chat/${chat_id}`, { token: b.token })).status, 204);
  assert.equal((await call("GET", "/chat", { token: a.token })).body.length, 0);
});

test("a new message reaches the reciever's socket, and nobody else's", async () => {
  const [a, b, stranger] = [await createUser(), await createUser(), await createUser()];
  const { chat_id } = (await openChat(a, b)).body;
  const [recieverSocket, strangerSocket] = [await join(b.token), await join(stranger.token)];
  assert.match(recieverSocket.first, /joined/);

  let leaked = false;
  strangerSocket.socket.on("message", () => (leaked = true));
  const incoming = once(recieverSocket.socket, "message");
  await send(a, chat_id, "ping");
  const event = JSON.parse(String((await incoming)[0]));
  assert.equal(event.event, "get_message");
  assert.equal(event.message.text, "ping");
  assert.equal(leaked, false);

  for (const { socket } of [recieverSocket, strangerSocket]) {
    socket.close();
    await once(socket, "close");
  }
});

test("sockets need a valid token and are forgotten when they close", async () => {
  const user = await createUser();
  assert.equal((await join("not a token")).first, "4401");
  assert.equal((await join(user.id)).first, "4401");

  const before = app.sockets.userCount;
  const { socket } = await join(user.token);
  assert.equal(app.sockets.userCount, before + 1);
  socket.close();
  await once(socket, "close");
  while (app.sockets.userCount > before) await new Promise((resolve) => setTimeout(resolve, 10));
});
