import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { IdParams, Nullable } from "../../shared/schemas.js";
import { findHistory, listHistory } from "./history.service.js";

const HistorySchema = Type.Object({
  id: Type.String(),
  amount: Type.Number(),
  action: Type.String(),
  wallet_id: Type.String(),
  status: Type.String(),
  date: Type.Unsafe<Date>({ type: "string", format: "date-time" }),
  card: Nullable(Type.String()),
  wallet: Nullable(Type.String()),
  comment: Nullable(Type.String()),
  transact_id: Nullable(Type.String()),
});

const PageQuery = Type.Object({
  page: Type.Integer({ minimum: 0, default: 0 }),
  limit: Type.Integer({ minimum: 1, maximum: 100, default: 30 }),
});

/** Both routes only ever return entries of the signed-in user's own wallet. */
export const historyRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get(
    "/",
    {
      schema: {
        querystring: PageQuery,
        response: { 200: Type.Object({ items: Type.Array(HistorySchema), has_more: Type.Boolean() }) },
      },
    },
    (request) => listHistory(app.pool, request.currentUser.wallet_id, request.query.page, request.query.limit),
  );

  app.get("/search", { schema: { querystring: IdParams, response: { 200: Type.Array(HistorySchema) } } }, (request) =>
    findHistory(app.pool, request.currentUser.wallet_id, request.query.id),
  );
};
