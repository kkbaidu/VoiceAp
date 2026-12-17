import type { ApiErrorCode } from "@voiceap/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "That") => new ApiError(404, "not_found", `${what} was not found.`);
