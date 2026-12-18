import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createSql } from "./db/client.js";
import { smtpMailer } from "./lib/mailer.js";
import { sweepRemovedPhotos, sweepUnusedMedia } from "./lib/media.js";
import { diskStorage } from "./lib/storage.js";

const config = loadConfig();
const sql = createSql(config.DATABASE_URL);
const storage = diskStorage(config.MEDIA_DIR);
const app = buildApp({ config, sql, storage, mailer: smtpMailer(config.SMTP_URL, config.MAIL_FROM) });

const sweep = () => Promise.all([sweepUnusedMedia(sql, storage, new Date()), sweepRemovedPhotos(sql, storage, new Date())]).catch((e) => app.log.error(e, "media sweep failed"));
const sweepTimer = setInterval(sweep, 3_600_000);
void sweep();

const shutdown = async () => { clearInterval(sweepTimer); await app.close(); await sql.end(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: "0.0.0.0" });
