/**
 * Send one real email through Resend, to check the key, the domain and delivery:
 *   pnpm mail:test <address>
 * Works whatever MAIL_PROVIDER says. delivered@resend.dev is Resend's own address for tests.
 */
import { loadConfig } from "./config.js";
import { ResendError, resendMailer } from "./lib/resend.js";

const to = process.argv[2];
if (!to?.includes("@")) {
  console.error("Usage: pnpm mail:test <address>");
  process.exit(1);
}
const { RESEND_API_KEY, MAIL_FROM } = loadConfig();
if (!RESEND_API_KEY) {
  console.error("Add your key to apps/api/.env first: RESEND_API_KEY=re_…");
  process.exit(1);
}
try {
  await resendMailer(RESEND_API_KEY, MAIL_FROM).send({
    to,
    subject: "VoiceAp test email",
    text: "Email from VoiceAp works.\n\nIf this landed in spam, mark it as \"not spam\" and check the domain's SPF, DKIM and DMARC records.",
  });
  console.log(`Resend accepted the email to ${to}, from ${MAIL_FROM}. Check that it arrives, and not in spam.`);
} catch (e) {
  console.error(e instanceof ResendError ? e.message : `Couldn't reach Resend: ${(e as Error).message}`);
  if (e instanceof ResendError && e.status === 403) console.error("\nMAIL_FROM must use a domain verified at resend.com/domains.");
  if (e instanceof ResendError && e.status === 401) console.error("\nCheck RESEND_API_KEY in apps/api/.env.");
  process.exitCode = 1;
}
