import type { z } from "zod";
import { ApiError } from "./errors.js";

/** Parse untrusted input with a zod schema or throw a 422 with field messages. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      fields[key] ??= issue.message;
    }
    throw new ApiError(422, "validation_failed", "Some fields need fixing.", { fields });
  }
  return result.data;
}
