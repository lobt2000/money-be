import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { transaction } from "../../db/db.js";
import { AppError } from "../../shared/errors.js";
import { Amount, Balance, Digits16 } from "../../shared/schemas.js";
import { addHistory } from "../history/history.service.js";
import { assertWholeCents, changeBalance, getWallet, lockWallets } from "./wallet.service.js";

const TransferBody = Type.Object({ amount: Amount, card: Digits16 });
const WalletSchema = Type.Object({ id: Type.String(), wallet: Type.String(), balance: Type.Number() });

export const walletRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addHook("preHandler", app.authenticate);

  /** Moves money between a card and the wallet. No card provider is connected: the card is only recorded. */
  const transfer = (walletId: string, action: "deposit" | "withdrawal", amount: number, card: string) => {
    assertWholeCents(amount);
    const change = action === "deposit" ? amount : -amount;

    return transaction(app.pool, async (tx) => {
      const wallet = (await lockWallets(tx, [walletId])).get(walletId);
      if (!wallet) throw new AppError(404, "Wallet not found");
      const balance = await changeBalance(tx, wallet, change, "Amount is bigger than your balance");
      // Only the last digits are kept: a full card number has no place in a history table.
      const maskedCard = `**** ${card.slice(-4)}`;
      await addHistory(tx, { wallet_id: walletId, action, amount: change, status: "Success", card: maskedCard });
      return { balance };
    });
  };

  app.get("/", { schema: { response: { 200: WalletSchema } } }, async (request) => {
    const wallet = await getWallet(app.pool, request.currentUser.wallet_id);
    if (!wallet) throw new AppError(404, "Wallet not found");
    return wallet;
  });

  app.put("/deposit", { schema: { body: TransferBody, response: { 200: Balance } } }, (request) =>
    transfer(request.currentUser.wallet_id, "deposit", request.body.amount, request.body.card),
  );

  app.put("/withdrawal", { schema: { body: TransferBody, response: { 200: Balance } } }, (request) =>
    transfer(request.currentUser.wallet_id, "withdrawal", request.body.amount, request.body.card),
  );
};
