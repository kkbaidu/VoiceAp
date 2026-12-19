import type { MediaPurpose } from "@voiceap/shared";
import type { Queryable, Sql } from "../db/client.js";
import type { Storage } from "./storage.js";

type Purpose = MediaPurpose | "link";
/** Small photos for feeds (students pay for data); the bigger one loads when opened. */
export const VARIANTS: Record<Purpose, readonly string[]> = { post: ["feed", "full"], avatar: ["avatar"], banner: ["banner"], link: ["link"] };
export const filePath = (key: string, variant: string) => `${key}/${variant}.webp`;

const BATCH = 50;
const SAVING_MS = 3_600_000;
const RETRY_MS = 10 * 60_000;

/**
 * Save a photo's files, then whatever makes them count (`record`). Until that's done they're down for deletion,
 * so a crash or an outage halfway leaves nothing behind.
 */
export async function saveFiles<T>(d: { sql: Sql; storage: Storage }, f: { key: string; purpose: Purpose; files: Record<string, Buffer> }, now: Date, record: (tx: Queryable) => Promise<T>): Promise<T> {
  await d.sql`INSERT INTO files_to_delete (key, purpose, delete_after) VALUES (${f.key}, ${f.purpose}, ${new Date(now.getTime() + SAVING_MS)})`;
  try {
    // Waits for all of them even if one fails, so none is still on its way when the clean-up comes.
    const saved = await Promise.allSettled(Object.entries(f.files).map(([variant, data]) => d.storage.put(filePath(f.key, variant), data)));
    const problem = saved.find((s) => s.status === "rejected");
    if (problem) throw problem.reason;
    return await d.sql.begin(async (tx) => {
      const kept = await tx`DELETE FROM files_to_delete WHERE key = ${f.key} RETURNING key`;
      if (!kept.length) throw new Error("Saving a photo took too long; its files are gone");
      return record(tx);
    }) as T;
  } catch (e) {
    await d.sql`UPDATE files_to_delete SET delete_after = ${new Date(now.getTime() + RETRY_MS)} WHERE key = ${f.key}`.catch(() => {});
    throw e;
  }
}

/**
 * Delete the files that must go: all that are due, or just `only`. One that fails stays listed and is tried again
 * in ten minutes. Throws the first problem, after trying the rest of its batch.
 */
export async function deleteFiles(d: { sql: Sql; storage: Storage }, now: Date, only?: string[]): Promise<void> {
  if (only && !only.length) return;
  for (;;) {
    const due = await d.sql<{ key: string; purpose: Purpose }[]>`
      SELECT key, purpose FROM files_to_delete WHERE delete_after <= ${now} ${only ? d.sql`AND key IN ${d.sql(only)}` : d.sql``}
      ORDER BY delete_after LIMIT ${BATCH}`;
    if (!due.length) return;
    const problems: unknown[] = [];
    const done: string[] = [];
    // Deleting a file twice is harmless, so two servers may work on the same ones.
    await Promise.all(due.map(async (f) => {
      try {
        for (const variant of VARIANTS[f.purpose]) await d.storage.remove(filePath(f.key, variant));
        done.push(f.key);
      } catch (e) { problems.push(e); }
    }));
    if (done.length) await d.sql`DELETE FROM files_to_delete WHERE key IN ${d.sql(done)}`;
    if (problems.length) {
      const failed = due.map((f) => f.key).filter((k) => !done.includes(k));
      await d.sql`UPDATE files_to_delete SET delete_after = ${new Date(now.getTime() + RETRY_MS)} WHERE key IN ${d.sql(failed)}`;
      throw problems[0];
    }
  }
}
