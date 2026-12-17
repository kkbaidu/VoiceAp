import { useState } from "react";
import type { z } from "zod";
import { ApiError } from "./api";

/**
 * Small form helper: validates with the same zod schema the API uses,
 * then shows field errors from either the schema or the server.
 */
export function useForm<S extends z.ZodType>(schema: S) {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(values: unknown, action: (data: z.infer<S>) => Promise<void>) {
    setError(null);
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const f: Record<string, string> = {};
      for (const i of parsed.error.issues) f[String(i.path[0] ?? "_")] ??= i.message;
      setFieldErrors(f);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await action(parsed.data);
    } catch (e) {
      if (e instanceof ApiError) {
        setFieldErrors(e.fields);
        if (!Object.keys(e.fields).length) setError(e.message);
      } else {
        setError("Something went wrong. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  /** Call when a field changes, so its old error disappears while the user fixes it. */
  function clear(field: string) {
    setError(null);
    setFieldErrors((f) => {
      if (!(field in f)) return f;
      const { [field]: _, ...rest } = f;
      return rest;
    });
  }

  return { fieldErrors, error, setError, busy, submit, clear };
}
