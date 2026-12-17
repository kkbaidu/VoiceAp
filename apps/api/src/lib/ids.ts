import { v7 } from "uuid";

/** Time-ordered UUIDv7, so IDs sort by creation time (used for feed cursors). */
export const newId = (): string => v7();
