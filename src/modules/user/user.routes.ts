import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { type Static, Type } from "@sinclair/typebox";

const Profile = Type.Object({
  id: Type.String(),
  email: Type.String(),
  wallet_id: Type.String(),
  wallet: Type.String(),
  balance: Type.Number(),
});

const ChatCandidate = Type.Object({ id: Type.String(), wallet: Type.String() });

export const userRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/", { schema: { response: { 200: Profile } } }, async (request) => {
    const { rows } = await app.pool.query<Static<typeof Profile>>(
      `SELECT u.id, u.email, u.wallet_id, w.wallet, w.balance::float8 AS balance
       FROM users u JOIN wallets w ON w.id = u.wallet_id
       WHERE u.id = $1`,
      [request.currentUser.id],
    );
    return rows[0]!;
  });

  /** People the current user has no chat with yet. */
  app.get("/forChat", { schema: { response: { 200: Type.Array(ChatCandidate) } } }, async (request) => {
    const { rows } = await app.pool.query<Static<typeof ChatCandidate>>(
      `SELECT u.id, w.wallet
       FROM users u JOIN wallets w ON w.id = u.wallet_id
       WHERE u.id <> $1 AND u.is_verify AND NOT EXISTS (
         SELECT 1 FROM chat c
         WHERE (c.user1_id = $1 AND c.user2_id = u.id) OR (c.user2_id = $1 AND c.user1_id = u.id)
       )
       ORDER BY w.wallet`,
      [request.currentUser.id],
    );
    return rows;
  });
};
