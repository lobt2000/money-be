import { type Static, type TSchema, Type } from "@sinclair/typebox";

export const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

export const ErrorSchema = Type.Object({
  statusCode: Type.Integer(),
  error: Type.String(),
  message: Type.String(),
});

export const MessageOnly = Type.Object({ message: Type.String() });
export const IdParams = Type.Object({ id: Type.String({ minLength: 1, maxLength: 255 }) });
export const Balance = Type.Object({ balance: Type.Number() });

export const Digits16 = Type.String({ pattern: "^[0-9]{16}$" });
export const Amount = Type.Number({ exclusiveMinimum: 0, maximum: 1_000_000 });

export type BalanceType = Static<typeof Balance>;
