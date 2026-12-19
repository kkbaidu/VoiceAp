/**
 * Check the photo bucket: save, read and delete one small test file, and make sure strangers can't read it.
 *   pnpm storage:test
 * Works whatever STORAGE_PROVIDER says.
 */
import { randomBytes } from "node:crypto";
import { loadConfig, s3Options } from "./config.js";
import { filePath } from "./lib/files.js";
import { newMediaKey } from "./lib/media.js";
import { StorageError, s3Storage } from "./lib/s3.js";

const o = s3Options(loadConfig());
if (!o) {
  console.error("Fill in S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in apps/api/.env first.");
  process.exit(1);
}
const storage = s3Storage(o);
const path = filePath(newMediaKey(), "feed");
const data = randomBytes(50_000);
const step = async (name: string, ok: () => Promise<boolean>) => {
  if (!(await ok())) throw new Error(`${name}: failed`);
  console.log(`✓ ${name}`);
};
try {
  await step("Save a file", async () => { await storage.put(path, data); return true; });
  try {
    await step("Read it back unchanged", async () => (await storage.get(path))?.equals(data) ?? false);
    await step("Strangers can't read it at this address", async () => !(await fetch(`${o.endpoint}/${o.bucket}/${path}`, { signal: AbortSignal.timeout(10_000) })).ok);
  } finally {
    await step("Delete it", async () => { await storage.remove(path); return true; });
  }
  await step("It's gone", async () => (await storage.get(path)) === null);
  console.log(`\nThe bucket "${o.bucket}" is ready. Keep its public access and file versioning off.`);
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  if (e instanceof StorageError && e.status === 403) console.error("  Check the two keys, and that they may read, write, delete and list in this bucket.");
  if (e instanceof StorageError && e.code === "NoSuchBucket") console.error("  Check S3_BUCKET and S3_ENDPOINT.");
  process.exitCode = 1;
}
