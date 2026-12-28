import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { Amount, Balance, Digits16 } from "../../shared/schemas.js";
import { requestPayment, updatePaymentStatus } from "./transaction.service.js";

const PaymentBody = Type.Object({
  wallet: Digits16,
  amount: Amount,
  comment: Type.String({ maxLength: 255, default: "" }),
});

const StatusBody = Type.Object({
  transact_id: Type.String({ minLength: 1, maxLength: 255 }),
  status: Type.Union([Type.Literal("Success"), Type.Literal("Cancel"), Type.Literal("Revert")]),
});

export const transactionRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.put("/transact", { schema: { body: PaymentBody, response: { 201: Balance } } }, async (request, reply) =>
    reply.code(201).send(await requestPayment(app.pool, request.currentUser.wallet_id, request.body)),
  );

  app.put("/statusUpdate", { schema: { body: StatusBody, response: { 200: Balance } } }, (request) =>
    updatePaymentStatus(app.pool, request.currentUser.wallet_id, request.body.transact_id, request.body.status),
  );
};
