import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createSql } from "./db/client.js";
import { smtpMailer } from "./lib/mailer.js";
import { sweepRemovedPhotos, sweepUnusedMedia } from "./lib/media.js";
import { expoPush } from "./lib/push.js";
import { checkPushReceipts, every, sendPushes } from "./lib/push-worker.js";
import { diskStorage } from "./lib/storage.js";

const config = loadConfig();
const sql = createSql(config.DATABASE_URL);
const storage = diskStorage(config.MEDIA_DIR);
const app = buildApp({ config, sql, storage, mailer: smtpMailer(config.SMTP_URL, config.MAIL_FROM) });

const sweep = () => Promise.all([sweepUnusedMedia(sql, storage, new Date()), sweepRemovedPhotos(sql, storage, new Date())]).catch((e) => app.log.error(e, "media sweep failed"));
const sweepTimer = setInterval(sweep, 3_600_000);
void sweep();

const stopPush: (() => Promise<void>)[] = [];
if (config.PUSH_PROVIDER === "expo") {
  const push = expoPush(config.EXPO_ACCESS_TOKEN);
  stopPush.push(
    every(3_000, () => sendPushes(sql, push, new Date()), (e) => app.log.error(e, "push sending failed")),
    every(5 * 60_000, () => checkPushReceipts(sql, push, new Date()), (e) => app.log.error(e, "push receipts failed")),
  );
}

const shutdown = async () => { clearInterval(sweepTimer); await Promise.all(stopPush.map((stop) => stop())); await app.close(); await sql.end(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: "0.0.0.0" });
