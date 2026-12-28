import type pg from "pg";
import type { Queryable } from "../../db/db.js";
import { AppError } from "../../shared/errors.js";

export interface Wallet {
  id: string;
  wallet: string;
  balance: number;
}

const COLUMNS = "id, wallet, balance::float8 AS balance";

export async function getWallet(db: Queryable, id: string): Promise<Wallet | undefined> {
  return (await db.query<Wallet>(`SELECT ${COLUMNS} FROM wallets WHERE id = $1`, [id])).rows[0];
}

export async function getWalletByNumber(db: Queryable, wallet: string): Promise<Wallet | undefined> {
  return (await db.query<Wallet>(`SELECT ${COLUMNS} FROM wallets WHERE wallet = $1`, [wallet])).rows[0];
}

/** Locks wallets until the transaction ends, always in id order so that two payments cannot deadlock. */
export async function lockWallets(tx: pg.PoolClient, ids: string[]): Promise<Map<string, Wallet>> {
  const { rows } = await tx.query<Wallet>(`SELECT ${COLUMNS} FROM wallets WHERE id = ANY($1) ORDER BY id FOR UPDATE`, [
    ids,
  ]);
  return new Map(rows.map((wallet) => [wallet.id, wallet]));
}

/** Adds `amount` (negative to take money) to a locked wallet and returns the new balance. */
export async function changeBalance(tx: pg.PoolClient, wallet: Wallet, amount: number, error: string): Promise<number> {
  const { rows } = await tx.query<{ balance: number }>(
    `UPDATE wallets SET balance = balance + $2::numeric
     WHERE id = $1 AND balance + $2::numeric >= 0
     RETURNING balance::float8 AS balance`,
    [wallet.id, amount],
  );
  if (!rows[0]) throw new AppError(400, error);
  return rows[0].balance;
}

export function assertWholeCents(amount: number): void {
  if (Number(amount.toFixed(2)) !== amount) throw new AppError(400, "Amount can have at most two decimal places");
}
