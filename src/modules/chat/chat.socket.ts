import type { FastifyInstance } from "fastify";

const JOIN_TIMEOUT_MS = 10_000;
const PING_INTERVAL_MS = 30_000;

/**
 * GET /ws. The first message must be {"meta":"join","token":"<access token>"}: browsers cannot set
 * headers on a WebSocket, and a token in the URL would end up in logs.
 */
export async function chatSocket(app: FastifyInstance): Promise<void> {
  app.get("/ws", { websocket: true }, (socket) => {
    const joinTimer = setTimeout(() => socket.close(4401, "Join timeout"), JOIN_TIMEOUT_MS);
    // Keeps proxies from closing a quiet connection.
    const pingTimer = setInterval(() => socket.ping(), PING_INTERVAL_MS);

    socket.on("error", (error) => app.log.warn({ err: error }, "WebSocket error"));
    socket.once("close", () => {
      clearTimeout(joinTimer);
      clearInterval(pingTimer);
    });

    socket.once("message", async (data) => {
      try {
        const { token } = JSON.parse(data.toString()) as { token?: unknown };
        const user = await app.auth.userFromToken(String(token), "access");
        clearTimeout(joinTimer);
        if (socket.readyState !== socket.OPEN) return;
        app.sockets.add(user.id, socket);
        socket.send(JSON.stringify({ event: "joined" }));
      } catch {
        socket.close(4401, "Unauthorized");
      }
    });
  });
}
