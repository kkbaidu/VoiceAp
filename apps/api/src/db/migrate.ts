/**
 * Minimal forward-only migration runner: applies db/migrations/*.sql in name order,
 * each in its own transaction, and records them in schema_migrations.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createSql, type Sql } from "./client.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

export async function migrate(sql: Sql, log: (m: string) => void = console.log): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const applied = new Set((await sql<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const text = await readFile(path.join(dir, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    log(`applied ${file}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sql = createSql(process.env.DATABASE_URL ?? "");
  migrate(sql)
    .then(() => console.log("migrations up to date"))
    .catch((err) => { console.error(err); process.exitCode = 1; })
    .finally(() => sql.end());
}
