import nodemailer from "nodemailer";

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

/** Keeps sent mail in memory. Used by tests. */
export function memoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return { sent, async send(mail) { sent.push(mail); } };
}
