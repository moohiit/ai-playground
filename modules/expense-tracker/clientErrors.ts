import { z } from "zod";
import { connectDB } from "@/lib/db";
import { ClientError } from "./models";

/**
 * The apps' own crash and error log (chosen over Sentry, Dec 2026): small,
 * free, and enough to know what broke, where, and on which version. Native
 * crashes still show up in Play vitals.
 */
export const clientErrorSchema = z
  .object({
    platform: z.enum(["ios", "android", "web"]),
    appVersion: z.string().max(40).nullish(),
    message: z.string().min(1).max(1000),
    stack: z.string().max(4000).nullish(),
    componentStack: z.string().max(4000).nullish(),
    screen: z.string().max(200).nullish(),
    fatal: z.boolean().default(false),
  })
  .strict();

export type ClientErrorInput = z.infer<typeof clientErrorSchema>;

// A crash loop must not flood the log: per reporter, at most 20 a minute
// (per server instance — enough to keep one bad device from filling it).
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const seen = new Map<string, { start: number; count: number }>();

export async function logClientError(
  input: ClientErrorInput,
  reporter: { userId: string | null; key: string }
): Promise<{ logged: boolean }> {
  const now = Date.now();
  const slot = seen.get(reporter.key);
  if (!slot || now - slot.start > WINDOW_MS) {
    seen.set(reporter.key, { start: now, count: 1 });
  } else if (++slot.count > MAX_PER_WINDOW) {
    return { logged: false };
  }
  if (seen.size > 5000) seen.clear();

  await connectDB();
  await ClientError.create({
    userId: reporter.userId,
    platform: input.platform,
    appVersion: input.appVersion ?? null,
    message: input.message,
    stack: input.stack ?? null,
    componentStack: input.componentStack ?? null,
    screen: input.screen ?? null,
    fatal: input.fatal,
  });
  return { logged: true };
}
