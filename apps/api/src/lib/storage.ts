import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/** Where image files live. Disk in development, a private bucket online (s3.ts, ADR-0023). */
export interface Storage {
  put(path: string, data: Buffer): Promise<void>;
  get(path: string): Promise<Buffer | null>;
  remove(path: string): Promise<void>;
}

/** "<key>/<variant>.webp" only, so a path can never leave the media folder. */
const SAFE = /^[A-Za-z0-9_-]{20,64}\/[a-z]{2,10}\.webp$/;
export const checkPath = (path: string) => {
  if (!SAFE.test(path)) throw new Error("Unsafe media path");
  return path;
};

export function diskStorage(dir: string): Storage {
  const root = resolve(dir);
  return {
    async put(path, data) {
      const file = join(root, checkPath(path));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, data);
    },
    async get(path) {
      try {
        return await readFile(join(root, checkPath(path)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async remove(path) {
      await rm(join(root, checkPath(path)), { force: true });
    },
  };
}

/** For tests. */
export function memoryStorage(): Storage & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    async put(path, data) { files.set(checkPath(path), data); },
    async get(path) { return files.get(checkPath(path)) ?? null; },
    async remove(path) { files.delete(checkPath(path)); },
  };
}
