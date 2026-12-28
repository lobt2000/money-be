import { randomUUID } from "node:crypto";
import type pg from "pg";
import { type Queryable, transaction } from "../../db/db.js";
import { AppError } from "../../shared/errors.js";

export interface Message {
  message_id: string;
  chat_id: string;
  sender_id: string;
  text: string;
  send_date: Date;
}

export interface Chat {
  chat_id: string;
  user1_id: string;
  user2_id: string;
  wallet_1: string;
  wallet_2: string;
  last_message: Message | null;
}

const MESSAGE_COLUMNS = "message_id, chat_id, sender_id, text, send_date";

/** Chats of a user, the most recently active first. */
export async function listChats(db: Queryable, userId: string, chatId: string | null = null): Promise<Chat[]> {
  const { rows } = await db.query<Chat>(
    `SELECT c.chat_id, c.user1_id, c.user2_id, w1.wallet AS wallet_1, w2.wallet AS wallet_2,
            CASE WHEN m.message_id IS NULL THEN NULL ELSE to_jsonb(m) END AS last_message
     FROM chat c
     JOIN users u1 ON u1.id = c.user1_id JOIN wallets w1 ON w1.id = u1.wallet_id
     JOIN users u2 ON u2.id = c.user2_id JOIN wallets w2 ON w2.id = u2.wallet_id
     LEFT JOIN LATERAL (
       SELECT ${MESSAGE_COLUMNS} FROM messages WHERE chat_id = c.chat_id ORDER BY send_date DESC, message_id LIMIT 1
     ) m ON true
     WHERE $1 IN (c.user1_id, c.user2_id) AND ($2::text IS NULL OR c.chat_id = $2)
     ORDER BY m.send_date DESC NULLS FIRST`,
    [userId, chatId],
  );
  return rows;
}

/** Opens the chat between two people, or returns the one they already have. */
export async function createChat(pool: pg.Pool, userId: string, otherId: string): Promise<Chat> {
  if (userId === otherId) throw new AppError(400, "You cannot start a chat with yourself");

  return transaction(pool, async (tx) => {
    const other = await tx.query("SELECT 1 FROM users WHERE id = $1", [otherId]);
    if (other.rowCount === 0) throw new AppError(404, "User not found");

    await tx.query("INSERT INTO chat (chat_id, user1_id, user2_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [
      randomUUID(),
      userId,
      otherId,
    ]);
    const { rows } = await tx.query<{ chat_id: string }>(
      "SELECT chat_id FROM chat WHERE (user1_id = $1 AND user2_id = $2) OR (user1_id = $2 AND user2_id = $1)",
      [userId, otherId],
    );
    return (await listChats(tx, userId, rows[0]!.chat_id))[0]!;
  });
}

/** One page of messages, oldest first. Page 0 holds the newest ones. */
export async function listMessages(db: Queryable, userId: string, chatId: string, page: number, limit: number) {
  await getOtherParticipant(db, userId, chatId);
  const { rows } = await db.query<Message>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
     WHERE chat_id = $1 ORDER BY send_date DESC, message_id LIMIT $2 OFFSET $3`,
    [chatId, limit + 1, page * limit],
  );
  return { messages: rows.slice(0, limit).reverse(), has_more: rows.length > limit };
}

export async function addMessage(db: Queryable, userId: string, chatId: string, text: string) {
  const recieverId = await getOtherParticipant(db, userId, chatId);
  const { rows } = await db.query<Message>(
    `INSERT INTO messages (message_id, chat_id, sender_id, text, send_date)
     VALUES ($1, $2, $3, $4, clock_timestamp()) RETURNING ${MESSAGE_COLUMNS}`,
    [randomUUID(), chatId, userId, text],
  );
  return { message: rows[0]!, recieverId };
}

export async function deleteChat(db: Queryable, userId: string, chatId: string): Promise<void> {
  await getOtherParticipant(db, userId, chatId);
  await db.query("DELETE FROM chat WHERE chat_id = $1", [chatId]);
}

/** Also the access check: a chat the user is not part of looks like one that does not exist. */
async function getOtherParticipant(db: Queryable, userId: string, chatId: string): Promise<string> {
  const { rows } = await db.query<{ user1_id: string; user2_id: string }>(
    "SELECT user1_id, user2_id FROM chat WHERE chat_id = $1 AND $2 IN (user1_id, user2_id)",
    [chatId, userId],
  );
  const chat = rows[0];
  if (!chat) throw new AppError(404, "Chat not found");
  return chat.user1_id === userId ? chat.user2_id : chat.user1_id;
}
