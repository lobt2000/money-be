import type { FastifyBaseLogger } from "fastify";
import nodemailer from "nodemailer";
import type { Config } from "../config.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export function createMailer(config: Config, log: FastifyBaseLogger): Mailer {
  const { host, port, user, pass, from } = config.mail;

  if (!user || !pass) {
    if (config.production) throw new Error("MAILER_USER and MAILER_PASS are required in production");
    return {
      send: async (mail) => log.info(`Mail is not configured. Would send to ${mail.to}: ${mail.text}`),
    };
  }

  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  return {
    send: async (mail) => {
      await transport.sendMail({ from, ...mail });
    },
  };
}
