import { randomUUID } from "node:crypto";
import type pg from "pg";
import { transaction } from "../../db/db.js";
import { AppError } from "../../shared/errors.js";
import { addHistory, type MoneyStatus } from "../history/history.service.js";
import { assertWholeCents, changeBalance, getWalletByNumber, lockWallets } from "../wallet/wallet.service.js";

export type StatusUpdate = Exclude<MoneyStatus, "Pending">;

/** Asks for a payment. No money moves until the reciever accepts it. */
export async function requestPayment(
  pool: pg.Pool,
  senderWalletId: string,
  payment: { amount: number; wallet: string; comment: string },
): Promise<{ balance: number }> {
  const { amount, comment } = payment;
  assertWholeCents(amount);

  return transaction(pool, async (tx) => {
    const target = await getWalletByNumber(tx, payment.wallet);
    if (!target) throw new AppError(404, "There is no wallet with this number");
    if (target.id === senderWalletId) throw new AppError(400, "You cannot send money to yourself");

    const wallets = await lockWallets(tx, [senderWalletId, target.id]);
    const sender = wallets.get(senderWalletId);
    const reciever = wallets.get(target.id);
    if (!sender || !reciever) throw new AppError(404, "Wallet not found");
    if (amount > sender.balance) throw new AppError(400, "Amount is bigger than your balance");

    const transact_id = randomUUID();
    const common = { status: "Pending" as const, comment, transact_id };
    const senderEntry = await addHistory(tx, {
      ...common,
      wallet_id: sender.id,
      action: "payment",
      amount: -amount,
      wallet: reciever.wallet,
    });
    const recieverEntry = await addHistory(tx, {
      ...common,
      wallet_id: reciever.id,
      action: "income",
      amount,
      wallet: sender.wallet,
    });
    await tx.query(
      "INSERT INTO transactions (id, reciever_id, sender_id, amount, status) VALUES ($1, $2, $3, $4, 'Pending')",
      [transact_id, recieverEntry, senderEntry, amount],
    );
    return { balance: sender.balance };
  });
}

/**
 * The reciever accepts or declines a pending payment; the sender may take back their latest one.
 * Amount and wallets come from the stored transaction, never from the request.
 */
export async function updatePaymentStatus(
  pool: pg.Pool,
  walletId: string,
  transactId: string,
  status: StatusUpdate,
): Promise<{ balance: number }> {
  return transaction(pool, async (tx) => {
    const { rows } = await tx.query<{ sender_entry: string; sender: string; reciever: string }>(
      `SELECT s.id AS sender_entry, s.wallet_id AS sender, r.wallet_id AS reciever
       FROM transactions t
       JOIN history s ON s.id = t.sender_id
       JOIN history r ON r.id = t.reciever_id
       WHERE t.id = $1`,
      [transactId],
    );
    const parties = rows[0];
    if (!parties || (walletId !== parties.sender && walletId !== parties.reciever)) {
      throw new AppError(404, "Transaction not found");
    }

    const allowed = status === "Revert" ? parties.sender : parties.reciever;
    if (walletId !== allowed) throw new AppError(403, "You cannot do this with this transaction");

    const wallets = await lockWallets(tx, [parties.sender, parties.reciever]);
    const sender = wallets.get(parties.sender);
    const reciever = wallets.get(parties.reciever);
    if (!sender || !reciever) throw new AppError(409, "The other wallet no longer exists");

    // Read after the locks: a parallel request may have just finished with this transaction.
    const current = (
      await tx.query<{ status: MoneyStatus; amount: number }>(
        "SELECT status, amount::float8 AS amount FROM transactions WHERE id = $1 FOR UPDATE",
        [transactId],
      )
    ).rows[0]!;
    if (current.status !== (status === "Revert" ? "Success" : "Pending")) {
      throw new AppError(409, "This transaction has already been processed");
    }

    let recieverBalance = reciever.balance;
    let senderBalance = sender.balance;

    if (status === "Success") {
      senderBalance = await changeBalance(tx, sender, -current.amount, "The sender does not have enough money");
      recieverBalance = await changeBalance(tx, reciever, current.amount, "The payment could not be completed");
    } else if (status === "Revert") {
      await assertLatestEntry(tx, sender.id, parties.sender_entry);
      recieverBalance = await changeBalance(tx, reciever, -current.amount, "The money has already been spent");
      senderBalance = await changeBalance(tx, sender, current.amount, "The payment could not be reverted");
    }

    await tx.query("UPDATE transactions SET status = $1 WHERE id = $2", [status, transactId]);
    await tx.query("UPDATE history SET status = $1 WHERE transact_id = $2", [status, transactId]);
    return { balance: walletId === sender.id ? senderBalance : recieverBalance };
  });
}

async function assertLatestEntry(tx: pg.PoolClient, walletId: string, entryId: string): Promise<void> {
  const { rows } = await tx.query<{ id: string }>(
    "SELECT id FROM history WHERE wallet_id = $1 ORDER BY date DESC, id LIMIT 1",
    [walletId],
  );
  if (rows[0]?.id !== entryId) throw new AppError(409, "Only your latest payment can be reverted");
}
