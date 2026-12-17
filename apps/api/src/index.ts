import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createSql } from "./db/client.js";
import { smtpMailer } from "./lib/mailer.js";

const config = loadConfig();
const sql = createSql(config.DATABASE_URL);
const app = buildApp({ config, sql, mailer: smtpMailer(config.SMTP_URL, config.MAIL_FROM) });

const shutdown = async () => { await app.close(); await sql.end(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: "0.0.0.0" });
