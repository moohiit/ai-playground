import type { mongo } from "mongoose";
import { connectDB } from "./db";
import { RateLimitHit, type RateLimitHitDoc } from "@/models/RateLimitHit";
import { rateLimit, type RateLimitResult } from "./rateLimit";

/**
 * The update that counts one hit, as a single atomic MongoDB operation: a
 * window still running gets one more, an ended or missing one starts again
 * at 1. (An absent `resetAt` compares lower than any date, so a new counter
 * starts a fresh window.)
 */
export function hitUpdate(now: Date, windowMs: number) {
  const running = { $gt: ["$resetAt", now] };
  return [
    {
      $set: {
        count: { $cond: [running, { $add: ["$count", 1] }, 1] },
        resetAt: {
          $cond: [running, "$resetAt", new Date(now.getTime() + windowMs)],
        },
      },
    },
  ];
}

/**
 * A fixed-window limiter whose counters live in MongoDB, so every server
 * instance counts against the same allowance.
 *
 * lib/rateLimit.ts keeps its counters in the memory of one instance. On
 * Vercel each instance, and each cold start, has its own, so a caller whose
 * requests land on several instances gets several allowances. That is fine
 * for the AI routes' burst limits, not for guessing passwords.
 *
 * Every call counts, the refused ones included. If the database cannot be
 * reached, the per-instance limiter answers instead: a database blip must not
 * lock everyone out, and the route needs the database to go on anyway.
 */
export async function sharedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: Date = new Date()
): Promise<RateLimitResult> {
  try {
    await connectDB();
    // The driver's collection, typed with this model's string _id. One
    // atomic update per hit; Mongoose's own update casting is not wanted.
    const counters = RateLimitHit.collection as unknown as mongo.Collection<RateLimitHitDoc>;
    const doc = await counters.findOneAndUpdate(
      { _id: key },
      hitUpdate(now, windowMs),
      { upsert: true, returnDocument: "after" }
    );
    const count: unknown = doc?.count;
    const resetAt: unknown = doc?.resetAt;
    if (typeof count !== "number" || !(resetAt instanceof Date)) {
      throw new Error("the counter came back in an unexpected shape");
    }
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAt: resetAt.getTime(),
    };
  } catch (err) {
    console.warn(
      "[rateLimit] shared counter unavailable, using this instance's own:",
      err instanceof Error ? err.message : err
    );
    return rateLimit(key, limit, windowMs);
  }
}
