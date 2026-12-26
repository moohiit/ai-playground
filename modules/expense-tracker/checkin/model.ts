import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * One weekly AI check-in per user per week (weekStart = that week's Monday).
 * Written once, by whichever comes first: the Monday cron or the user opening
 * Home. Every later load reads it back, so the model is asked once a week.
 */
export type WeeklyCheckinDoc = {
  _id: Types.ObjectId;
  userId: string;
  /** Monday of the Mon–Sun week, YYYY-MM-DD. */
  weekStart: string;
  currency: string;
  headline: string;
  body: string;
  highlights: {
    label: string;
    value: number;
    currency: string;
    change?: number | null;
    direction: "up" | "down" | "flat";
  }[];
  tip: string | null;
  /** "fallback" text is upgraded to the model's on a later load, a few tries at most. */
  source: "ai" | "fallback";
  /** The numbers the text was written from (CheckinFacts), so it can be rewritten without recounting. */
  facts: Record<string, unknown>;
  aiAttempts: number;
  lastAttemptAt: Date | null;
  /** Set when the Monday push went out; claimed atomically so it goes once. */
  pushedAt: Date | null;
  generatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

const highlightSchema = new Schema(
  {
    label: { type: String, required: true },
    value: { type: Number, required: true },
    currency: { type: String, required: true },
    change: { type: Number, default: null },
    direction: { type: String, enum: ["up", "down", "flat"], required: true },
  },
  { _id: false }
);

const weeklyCheckinSchema = new Schema<WeeklyCheckinDoc>(
  {
    userId: { type: String, required: true },
    weekStart: { type: String, required: true },
    currency: { type: String, required: true },
    headline: { type: String, required: true },
    body: { type: String, required: true },
    highlights: { type: [highlightSchema], default: [] },
    tip: { type: String, default: null },
    source: { type: String, enum: ["ai", "fallback"], required: true },
    facts: { type: Schema.Types.Mixed, default: {} },
    aiAttempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    pushedAt: { type: Date, default: null },
    generatedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

weeklyCheckinSchema.index({ userId: 1, weekStart: 1 }, { unique: true });
// Old weeks are never shown again; keep about six months.
weeklyCheckinSchema.index({ createdAt: 1 }, { expireAfterSeconds: 183 * 24 * 3600 });

export const WeeklyCheckin: Model<WeeklyCheckinDoc> =
  (mongoose.models.WeeklyCheckin as Model<WeeklyCheckinDoc>) ||
  mongoose.model<WeeklyCheckinDoc>("WeeklyCheckin", weeklyCheckinSchema);
