import type { FastifyInstance, FastifyRequest } from "fastify";
import { AuthService, type AuthUser } from "./auth.service.js";

declare module "fastify" {
  interface FastifyInstance {
    auth: AuthService;
    /** Route hook: only signed-in users may continue. Sets `request.currentUser`. */
    authenticate(request: FastifyRequest): Promise<void>;
  }
  interface FastifyRequest {
    currentUser: AuthUser;
  }
}

export function registerAuth(app: FastifyInstance): void {
  app.decorate("auth", new AuthService(app));
  // Set by `authenticate` before any handler that reads it runs.
  app.decorateRequest("currentUser", null as unknown as AuthUser);
  app.decorate("authenticate", async (request: FastifyRequest) => {
    const token = /^Bearer (.+)$/i.exec(request.headers.authorization ?? "")?.[1] ?? "";
    request.currentUser = await app.auth.userFromToken(token, "access");
  });
}
