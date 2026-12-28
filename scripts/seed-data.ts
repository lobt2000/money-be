import bcrypt from "bcrypt";
import type pg from "pg";
import { transaction } from "../src/db/db.js";

/** For local development only: `npm run seed` refuses to run in production. */
export const DEMO_PASSWORD = "demo-password";
export const DEMO_USERS = [
  { id: "demo-anna", email: "anna@example.com", wallet: "4798811485900948", balance: 1000 },
  { id: "demo-borys", email: "borys@example.com", wallet: "2849708795244879", balance: 50 },
  { id: "demo-iryna", email: "iryna@example.com", wallet: "3449231059191161", balance: 0 },
] as const;

export async function seed(pool: pg.Pool): Promise<void> {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await transaction(pool, async (tx) => {
    for (const { id, email, wallet, balance } of DEMO_USERS) {
      const walletId = `${id}-wallet`;
      await tx.query("INSERT INTO wallets (id, wallet, balance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [
        walletId,
        wallet,
        balance,
      ]);
      await tx.query(
        `INSERT INTO users (id, email, password, wallet_id, is_verify)
         VALUES ($1, $2, $3, $4, true) ON CONFLICT DO NOTHING`,
        [id, email, hash, walletId],
      );
    }
    await tx.query(
      "INSERT INTO chat (chat_id, user1_id, user2_id) VALUES ('demo-chat', $1, $2) ON CONFLICT DO NOTHING",
      [DEMO_USERS[0].id, DEMO_USERS[1].id],
    );
    await tx.query(
      `INSERT INTO messages (message_id, chat_id, sender_id, text, send_date) VALUES
         ('demo-message-1', 'demo-chat', $1, 'Hi! Did you get the money for lunch?', now() - interval '1 day'),
         ('demo-message-2', 'demo-chat', $2, 'Not yet, could you send it again?', now() - interval '2 hours')
       ON CONFLICT DO NOTHING`,
      [DEMO_USERS[0].id, DEMO_USERS[1].id],
    );
  });
}
