import nodemailer from "nodemailer";
import { ApiError } from "./errors.js";

export interface Mail { to: string; subject: string; text: string }
export interface Mailer { send(mail: Mail): Promise<void> }

export function smtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return { async send(mail) { await transport.sendMail({ from, ...mail }); } };
}

/**
 * Send without waiting: a slower answer would give away which addresses have accounts, and by now the thing the
 * email is about has already happened.
 */
export const mailLater = (mailer: Mailer, log: { error(e: unknown, message: string): void }, mail: Mail) =>
  void mailer.send(mail).catch((e) => log.error(e, "couldn't send an account email"));

/** Send a code someone is waiting for. If it can't go out, undo what was saved for it and tell them, instead of leaving them waiting. */
export async function mailCode(mailer: Mailer, log: { error(e: unknown, message: string): void }, mail: Mail, undo: () => PromiseLike<unknown>) {
  try {
    await mailer.send(mail);
  } catch (e) {
    log.error(e, "couldn't send a code");
    await undo();
    throw new ApiError(503, "internal_error", "We couldn't send your code. Try again in a few minutes.");
  }
}

/** Keeps sent mail in memory. Used by tests. */
export function memoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return { sent, async send(mail) { sent.push(mail); } };
}
