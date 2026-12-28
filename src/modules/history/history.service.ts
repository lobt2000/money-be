import { randomUUID } from "node:crypto";
import type { Queryable } from "../../db/db.js";

export type MoneyStatus = "Pending" | "Cancel" | "Revert" | "Success";
export type MoneyAction = "deposit" | "withdrawal" | "payment" | "income";

export interface HistoryItem {
  id: string;
  amount: number;
  action: MoneyAction;
  wallet_id: string;
  status: MoneyStatus;
  date: Date;
  card: string | null;
  wallet: string | null;
  comment: string | null;
  transact_id: string | null;
}

export type NewHistoryItem = Pick<HistoryItem, "wallet_id" | "action" | "amount" | "status"> &
  Partial<Pick<HistoryItem, "card" | "wallet" | "comment" | "transact_id">>;

const COLUMNS = "id, amount::float8 AS amount, action, wallet_id, status, date, card, wallet, comment, transact_id";

export async function addHistory(db: Queryable, item: NewHistoryItem): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO history (id, amount, action, wallet_id, status, date, card, wallet, comment, transact_id)
     VALUES ($1, $2, $3, $4, $5, clock_timestamp(), $6, $7, $8, $9)`,
    [
      id,
      item.amount,
      item.action,
      item.wallet_id,
      item.status,
      item.card ?? null,
      item.wallet ?? null,
      item.comment ?? null,
      item.transact_id ?? null,
    ],
  );
  return id;
}

export async function listHistory(db: Queryable, walletId: string, page: number, limit: number) {
  const { rows } = await db.query<HistoryItem>(
    `SELECT ${COLUMNS} FROM history WHERE wallet_id = $1 ORDER BY date DESC, id LIMIT $2 OFFSET $3`,
    // One extra row tells whether there is another page.
    [walletId, limit + 1, page * limit],
  );
  return { items: rows.slice(0, limit), has_more: rows.length > limit };
}

export async function findHistory(db: Queryable, walletId: string, id: string): Promise<HistoryItem[]> {
  const { rows } = await db.query<HistoryItem>(`SELECT ${COLUMNS} FROM history WHERE wallet_id = $1 AND id = $2`, [
    walletId,
    id,
  ]);
  return rows;
}
