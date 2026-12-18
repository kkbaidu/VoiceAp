import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/** Where image files live. Disk in development; an R2/S3 version with the same methods replaces it at launch (ADR-0011). */
export interface Storage {
  put(path: string, data: Buffer): Promise<void>;
  get(path: string): Promise<Buffer | null>;
  remove(path: string): Promise<void>;
}

/** "<key>/<variant>.webp" only, so a path can never leave the media folder. */
const SAFE = /^[A-Za-z0-9_-]{20,64}\/[a-z]{2,10}\.webp$/;
const check = (path: string) => {
  if (!SAFE.test(path)) throw new Error("Unsafe media path");
  return path;
};

export function diskStorage(dir: string): Storage {
  const root = resolve(dir);
  return {
    async put(path, data) {
      const file = join(root, check(path));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, data);
    },
    async get(path) {
      try {
        return await readFile(join(root, check(path)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async remove(path) {
      await rm(join(root, check(path)), { force: true });
    },
  };
}

/** For tests. */
export function memoryStorage(): Storage & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    async put(path, data) { files.set(check(path), data); },
    async get(path) { return files.get(check(path)) ?? null; },
    async remove(path) { files.delete(check(path)); },
  };
}
