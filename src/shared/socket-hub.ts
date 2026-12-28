import type { WebSocket } from "ws";

/** Open sockets per user. One user may have several tabs. In-memory: one server instance only. */
export class SocketHub {
  readonly #sockets = new Map<string, Set<WebSocket>>();

  add(userId: string, socket: WebSocket): void {
    const sockets = this.#sockets.get(userId) ?? new Set();
    sockets.add(socket);
    this.#sockets.set(userId, sockets);

    socket.once("close", () => {
      sockets.delete(socket);
      if (sockets.size === 0 && this.#sockets.get(userId) === sockets) this.#sockets.delete(userId);
    });
  }

  send(userId: string, payload: unknown): void {
    const data = JSON.stringify(payload);
    for (const socket of this.#sockets.get(userId) ?? []) socket.send(data);
  }

  get userCount(): number {
    return this.#sockets.size;
  }
}
