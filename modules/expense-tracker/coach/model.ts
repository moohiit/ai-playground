import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { CoachChatMessage } from "./types";

// Saved Spending Coach conversations. Kept small on purpose: the newest
// MAX_CHATS_PER_USER per user and the last MAX_MESSAGES_PER_CHAT per chat
// (chats.ts enforces both). Cards and actions are stored as the server built
// them, so a reopened chat shows exactly what was shown live.

export const MAX_CHATS_PER_USER = 30;
export const MAX_MESSAGES_PER_CHAT = 60;

export type CoachChatDoc = {
  _id: Types.ObjectId;
  userId: string;
  title: string;
  messages: CoachChatMessage[];
  createdAt: Date;
  updatedAt: Date;
};

const coachMessageSchema = new Schema<CoachChatMessage>(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, default: "" },
    cards: { type: Schema.Types.Mixed, default: undefined },
    actions: { type: Schema.Types.Mixed, default: undefined },
    followups: { type: [String], default: undefined },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const coachChatSchema = new Schema<CoachChatDoc>(
  {
    userId: { type: String, required: true },
    title: { type: String, required: true },
    messages: { type: [coachMessageSchema], default: [] },
  },
  { timestamps: true }
);

// The chat list (newest first) and the per-user pruning both read this way.
coachChatSchema.index({ userId: 1, updatedAt: -1 });

export const CoachChat: Model<CoachChatDoc> =
  (mongoose.models.CoachChat as Model<CoachChatDoc>) ||
  mongoose.model<CoachChatDoc>("CoachChat", coachChatSchema);
