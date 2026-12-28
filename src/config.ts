import { randomBytes } from "node:crypto";

export interface Config {
  production: boolean;
  host: string;
  port: number;
  /** Public URL of the web client: used in email links and as the CORS origin. */
  clientUrl: string;
  jwtSecret: string;
  bcryptRounds: number;
  db: { host: string; port: number; user: string; password: string; database: string };
  mail: { host: string; port: number; user?: string; pass?: string; from: string };
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): Config {
  const production = env.NODE_ENV === "production";

  const required = (name: string, devDefault: string): string => {
    const value = env[name];
    if (value) return value;
    if (production) throw new Error(`Environment variable ${name} is required in production`);
    return devDefault;
  };
  const integer = (name: string, fallback: number): number => {
    const value = env[name] ? Number(env[name]) : fallback;
    if (!Number.isInteger(value) || value < 0) throw new Error(`Environment variable ${name} must be an integer`);
    return value;
  };

  // Without a configured secret, dev sessions simply end when the server restarts.
  const jwtSecret = required("JWT_SECRET", randomBytes(32).toString("hex"));
  if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters long");

  return {
    production,
    host: env.HOST || (production ? "0.0.0.0" : "localhost"),
    port: integer("PORT", 3000),
    clientUrl: required("CLIENT_URL", "http://localhost:4200").replace(/\/+$/, ""),
    jwtSecret,
    bcryptRounds: integer("BCRYPT_ROUNDS", 10),
    db: {
      host: required("DB_HOST", "localhost"),
      port: integer("DB_PORT", 5432),
      user: required("DB_USER", "postgres"),
      password: required("DB_PASS", "postgres"),
      database: required("DB_NAME", "money"),
    },
    mail: {
      host: env.MAILER_HOST || "smtp.ethereal.email",
      port: integer("MAILER_PORT", 587),
      user: env.MAILER_USER || undefined,
      pass: env.MAILER_PASS || undefined,
      from: env.MAILER_FROM || "Money <no-reply@money.example>",
    },
  };
}
