import { buildApp } from "./app.js";
import { loadConfig, s3Options } from "./config.js";
import { createSql } from "./db/client.js";
import { smtpMailer } from "./lib/mailer.js";
import { resendMailer } from "./lib/resend.js";
import { sweepRemovedPhotos, sweepUnusedMedia } from "./lib/media.js";
import { eraseClosedAccounts } from "./lib/accounts.js";
import { sweepAttempts } from "./lib/password-guard.js";
import { sweepWebSignIns } from "./lib/web-codes.js";
import { remindOverdueCases } from "./lib/cases.js";
import { eraseDeletedVoices } from "./lib/erase.js";
import { fetchLinks, sweepLinks } from "./lib/links.js";
import { webFetcher } from "./lib/web.js";
import { expoPush } from "./lib/push.js";
import { checkPushReceipts, every, sendPushes } from "./lib/push-worker.js";
import { openaiScanner } from "./lib/openai.js";
import { scanPhotos } from "./lib/photo-scan.js";
import { deleteFiles } from "./lib/files.js";
import { s3Storage } from "./lib/s3.js";
import { diskStorage } from "./lib/storage.js";

const config = loadConfig();
const sql = createSql(config.DATABASE_URL);
const storage = config.STORAGE_PROVIDER === "s3" ? s3Storage(s3Options(config)!) : diskStorage(config.MEDIA_DIR);
const web = webFetcher();
const mailer = config.MAIL_PROVIDER === "resend" ? resendMailer(config.RESEND_API_KEY!, config.MAIL_FROM) : smtpMailer(config.SMTP_URL, config.MAIL_FROM);
const app = buildApp({ config, sql, storage, web, mailer });

const sweep = () => Promise.all([sweepUnusedMedia(sql, storage, new Date()), sweepRemovedPhotos(sql, storage, new Date()), sweepLinks(sql, storage, new Date()), eraseClosedAccounts({ sql, storage, secret: config.OTP_SECRET }, new Date()), eraseDeletedVoices(sql, storage, new Date()), sql`DELETE FROM data_exports WHERE created_at < ${new Date(Date.now() - 86_400_000)}`, sweepAttempts(sql, new Date()), sweepWebSignIns(sql, new Date())]).catch((e) => app.log.error(e, "cleanup failed"));
const sweepTimer = setInterval(sweep, 3_600_000);
void sweep();

const stopJobs = [
  every(5 * 60_000, () => deleteFiles({ sql, storage }, new Date()), (e) => app.log.error(e, "deleting photo files failed")),
  every(60_000, () => remindOverdueCases(sql, new Date()), (e) => app.log.error(e, "case reminders failed")),
  every(2_000, () => fetchLinks({ sql, storage, web }, new Date()), (e) => app.log.error(e, "link previews failed")),
];
if (config.PHOTO_SCAN === "openai") {
  const scanner = openaiScanner(config.OPENAI_API_KEY!);
  stopJobs.push(every(3_000, () => scanPhotos({ sql, storage, scanner }, new Date()), (e) => app.log.error(e, "photo scan failed")));
}
if (config.PUSH_PROVIDER === "expo") {
  const push = expoPush(config.EXPO_ACCESS_TOKEN);
  stopJobs.push(
    every(3_000, () => sendPushes(sql, push, new Date()), (e) => app.log.error(e, "push sending failed")),
    every(5 * 60_000, () => checkPushReceipts(sql, push, new Date()), (e) => app.log.error(e, "push receipts failed")),
  );
}

const shutdown = async () => { clearInterval(sweepTimer); await Promise.all(stopJobs.map((stop) => stop())); await app.close(); await sql.end(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: "0.0.0.0" });
