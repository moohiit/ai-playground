import type { CoachStreamEvent } from "./types";

export const NDJSON_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";

/**
 * One event per line. JSON.stringify escapes newlines inside strings, so a
 * reply that contains line breaks still occupies exactly one line here.
 */
export function encodeEvent(event: CoachStreamEvent): string {
  return `${JSON.stringify(event)}\n`;
}
