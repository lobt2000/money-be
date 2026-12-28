import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type pg from "pg";
import type { Config } from "./config.js";
import { registerAuth } from "./modules/auth/auth.plugin.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { chatRoutes } from "./modules/chat/chat.routes.js";
import { chatSocket } from "./modules/chat/chat.socket.js";
import { historyRoutes } from "./modules/history/history.routes.js";
import { transactionRoutes } from "./modules/transaction/transaction.routes.js";
import { userRoutes } from "./modules/user/user.routes.js";
import { walletRoutes } from "./modules/wallet/wallet.routes.js";
import { createMailer, type Mailer } from "./shared/mailer.js";
import { SocketHub } from "./shared/socket-hub.js";

declare module "fastify" {
  interface FastifyInstance {
    config: Config;
    pool: pg.Pool;
    mailer: Mailer;
    sockets: SocketHub;
  }
}

export interface AppOptions {
  config: Config;
  pool: pg.Pool;
  mailer?: Mailer;
  logger?: FastifyServerOptions["logger"];
}

export async function buildApp({ config, pool, mailer, logger = true }: AppOptions): Promise<FastifyInstance> {
  // Behind a hosting proxy, the client's address (used for rate limits) is in X-Forwarded-For.
  const app = Fastify({ logger, trustProxy: config.production ? (_address, hop) => hop < 1 : false });

  app.decorate("config", config);
  app.decorate("pool", pool);
  app.decorate("mailer", mailer ?? createMailer(config, app.log));
  app.decorate("sockets", new SocketHub());

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode < 500) return reply.code(statusCode).send(error);

    request.log.error({ err: error }, "Unexpected error");
    return reply.code(500).send(new Error("Something went wrong. Please try again later"));
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: new URL(config.clientUrl).origin,
    methods: ["GET", "POST", "PUT", "DELETE"],
  });
  await app.register(rateLimit, { max: config.production ? 300 : 10_000, timeWindow: "1 minute" });
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  registerAuth(app);

  app.get("/health", async () => {
    await pool.query("SELECT 1");
    return { status: "ok" };
  });
  await app.register(chatSocket);
  await app.register(authRoutes, { prefix: "/api/v1/auth" });
  await app.register(userRoutes, { prefix: "/api/v1/user" });
  await app.register(walletRoutes, { prefix: "/api/v1/wallet" });
  await app.register(transactionRoutes, { prefix: "/api/v1/transaction" });
  await app.register(historyRoutes, { prefix: "/api/v1/history" });
  await app.register(chatRoutes, { prefix: "/api/v1/chat" });

  return app;
}
