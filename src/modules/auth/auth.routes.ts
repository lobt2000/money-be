import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { MessageOnly } from "../../shared/schemas.js";

const Email = Type.String({ format: "email", maxLength: 255 });
// bcrypt ignores everything after 72 bytes.
const NewPassword = Type.String({ minLength: 8, maxLength: 72 });
const Token = Type.String({ minLength: 1, maxLength: 2000 });

const success = { message: "success" };

export const authRoutes: FastifyPluginAsyncTypebox = async (app) => {
  // Slows down password guessing and email flooding.
  const config = { rateLimit: { max: app.config.production ? 10 : 1000, timeWindow: "1 minute" } };

  app.post(
    "/register",
    { config, schema: { body: Type.Object({ email: Email, password: NewPassword }), response: { 201: MessageOnly } } },
    async (request, reply) => {
      await app.auth.register(request.body.email, request.body.password);
      return reply.code(201).send(success);
    },
  );

  app.post(
    "/login",
    {
      config,
      schema: {
        body: Type.Object({ email: Email, password: Type.String({ maxLength: 200 }) }),
        response: { 200: Type.Object({ accessToken: Type.String() }) },
      },
    },
    async (request) => ({ accessToken: await app.auth.login(request.body.email, request.body.password) }),
  );

  app.post(
    "/verifyUser",
    { config, schema: { body: Type.Object({ token: Token }), response: { 200: MessageOnly } } },
    async (request) => {
      await app.auth.verifyEmail(request.body.token);
      return success;
    },
  );

  app.post(
    "/resendVerification",
    { config, schema: { body: Type.Object({ email: Email }), response: { 200: MessageOnly } } },
    async (request) => {
      await app.auth.resendVerification(request.body.email);
      return success;
    },
  );

  app.post(
    "/forgetPassword",
    { config, schema: { body: Type.Object({ email: Email }), response: { 200: MessageOnly } } },
    async (request) => {
      await app.auth.forgetPassword(request.body.email);
      return success;
    },
  );

  app.post(
    "/resetPassword",
    {
      config,
      schema: { body: Type.Object({ token: Token, password: NewPassword }), response: { 200: MessageOnly } },
    },
    async (request) => {
      await app.auth.resetPassword(request.body.token, request.body.password);
      return success;
    },
  );

  app.delete("/delete", { preHandler: app.authenticate }, async (request, reply) => {
    await app.auth.deleteAccount(request.currentUser);
    return reply.code(204).send();
  });
};
