import mongoose, { Schema, type Model } from "mongoose";

/**
 * One counter of lib/sharedRateLimit.ts: how many times `_id` (for example
 * "login-ip:203.0.113.7") was seen in the window that ends at `resetAt`.
 * MongoDB deletes a counter soon after its window ends (TTL index below), so
 * the collection only ever holds the windows still running.
 */
export type RateLimitHitDoc = {
  _id: string;
  count: number;
  resetAt: Date;
};

const rateLimitHitSchema = new Schema<RateLimitHitDoc>(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false }
);

rateLimitHitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitHit: Model<RateLimitHitDoc> =
  (mongoose.models.RateLimitHit as Model<RateLimitHitDoc>) ||
  mongoose.model<RateLimitHitDoc>("RateLimitHit", rateLimitHitSchema);
