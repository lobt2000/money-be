import { createHash, randomInt, randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import type { FastifyInstance } from "fastify";
import { transaction } from "../../db/db.js";
import { AppError } from "../../shared/errors.js";

type TokenUse = "access" | "verify" | "reset";

export interface TokenPayload {
  id: string;
  use: TokenUse;
  /** Fingerprint of the password hash: changing the password ends every token issued before it. */
  pwd: string;
}

export interface AuthUser {
  id: string;
  email: string;
  password: string;
  wallet_id: string;
  is_verify: boolean;
}

const LIFETIME: Record<TokenUse, string> = { access: "1d", verify: "2d", reset: "30m" };
const USER_COLUMNS = "id, email, password, wallet_id, is_verify";

const fingerprint = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
const newWalletNumber = () => Array.from({ length: 16 }, () => randomInt(10)).join("");

export class AuthService {
  /** Compared against when the email is unknown, so both cases take the same time. */
  readonly #dummyHash: Promise<string>;

  constructor(private readonly app: FastifyInstance) {
    this.#dummyHash = this.#hash(randomUUID());
  }

  async register(email: string, password: string): Promise<void> {
    if (await this.#findByEmail(email)) throw new AppError(409, "This email is already registered. Please sign in");

    const user: AuthUser = {
      id: randomUUID(),
      email: email.toLowerCase(),
      password: await this.#hash(password),
      wallet_id: randomUUID(),
      is_verify: false,
    };

    await transaction(this.app.pool, async (tx) => {
      await tx.query("INSERT INTO wallets (id, wallet, balance) VALUES ($1, $2, 0)", [
        user.wallet_id,
        newWalletNumber(),
      ]);
      await tx.query("INSERT INTO users (id, email, password, wallet_id, is_verify) VALUES ($1, $2, $3, $4, false)", [
        user.id,
        user.email,
        user.password,
        user.wallet_id,
      ]);
    });

    await this.#sendLink(user, "verify");
  }

  async login(email: string, password: string): Promise<string> {
    const user = await this.#findByEmail(email);
    const matches = await bcrypt.compare(password, user?.password ?? (await this.#dummyHash));

    if (!user || !matches) throw new AppError(401, "Invalid email or password");
    if (!user.is_verify) throw new AppError(403, "Please verify your email first");
    return this.#sign(user, "access");
  }

  async verifyEmail(token: string): Promise<void> {
    const user = await this.userFromToken(token, "verify");
    await this.app.pool.query("UPDATE users SET is_verify = true WHERE id = $1", [user.id]);
  }

  /** Silent when there is nothing to send, so it does not reveal who has an account. */
  async resendVerification(email: string): Promise<void> {
    const user = await this.#findByEmail(email);
    if (user && !user.is_verify) await this.#sendLink(user, "verify");
  }

  async forgetPassword(email: string): Promise<void> {
    const user = await this.#findByEmail(email);
    if (user) await this.#sendLink(user, "reset");
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const user = await this.userFromToken(token, "reset");
    // The reset link was received by email, which proves the address as well.
    await this.app.pool.query("UPDATE users SET password = $1, is_verify = true WHERE id = $2", [
      await this.#hash(password),
      user.id,
    ]);
  }

  async deleteAccount(user: AuthUser): Promise<void> {
    await transaction(this.app.pool, async (tx) => {
      // Same lock order as the payments: the wallet first, then its transactions.
      await tx.query("SELECT 1 FROM wallets WHERE id = $1 FOR UPDATE", [user.wallet_id]);
      const { rows } = await tx.query<{ id: string }>(
        `UPDATE transactions SET status = 'Cancel'
         WHERE status = 'Pending' AND id IN (SELECT transact_id FROM history WHERE wallet_id = $1)
         RETURNING id`,
        [user.wallet_id],
      );
      await tx.query("UPDATE history SET status = 'Cancel' WHERE transact_id = ANY($1)", [rows.map((row) => row.id)]);
      await tx.query("DELETE FROM users WHERE id = $1", [user.id]);
      await tx.query("DELETE FROM wallets WHERE id = $1", [user.wallet_id]);
    });
  }

  /** The user a token belongs to. Throws 401 if it is expired, of another kind, or outdated. */
  async userFromToken(token: string, use: TokenUse): Promise<AuthUser> {
    let payload: TokenPayload;
    try {
      payload = this.app.jwt.verify<TokenPayload>(token);
    } catch {
      throw new AppError(401, use === "access" ? "Please sign in" : "This link is invalid or has expired");
    }

    const { rows } = await this.app.pool.query<AuthUser>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [
      payload.id,
    ]);
    const user = rows[0];
    if (!user || payload.use !== use || payload.pwd !== fingerprint(user.password)) {
      throw new AppError(401, use === "access" ? "Please sign in" : "This link is invalid or has expired");
    }
    return user;
  }

  async #findByEmail(email: string): Promise<AuthUser | undefined> {
    const { rows } = await this.app.pool.query<AuthUser>(
      `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    return rows[0];
  }

  #hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.app.config.bcryptRounds);
  }

  #sign(user: AuthUser, use: TokenUse): string {
    const payload: TokenPayload = { id: user.id, use, pwd: fingerprint(user.password) };
    return this.app.jwt.sign(payload, { expiresIn: LIFETIME[use] });
  }

  async #sendLink(user: AuthUser, use: "verify" | "reset"): Promise<void> {
    const page = use === "verify" ? "verification" : "reset-password";
    const link = `${this.app.config.clientUrl}/${page}?token=${this.#sign(user, use)}`;
    const [subject, intro] =
      use === "verify"
        ? ["Confirm your email", "Open this link to confirm your email"]
        : ["Reset your password", "Open this link to choose a new password. It works for 30 minutes"];

    try {
      await this.app.mailer.send({
        to: user.email,
        subject,
        text: `${intro}: ${link}`,
        html: `<p>${intro}:</p><p><a href="${link}">${link}</a></p>`,
      });
    } catch (error) {
      // The account exists either way, and the user can ask for another email.
      this.app.log.error({ err: error }, `Could not send the ${use} email`);
    }
  }
}
