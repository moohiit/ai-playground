// Saved coach chats: create/append for the coach route, and the list / read /
// delete / action-status operations behind /coach/chats. Every read and write
// is keyed on the caller's userId; anything else is a 404.

import { randomUUID } from "crypto";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { ApiError } from "@/lib/apiError";
import type { JWTPayload } from "@/lib/auth";
import { CoachChat, MAX_CHATS_PER_USER, MAX_MESSAGES_PER_CHAT } from "./model";
import type { CoachAction, CoachCard, CoachChatMessage } from "./types";

/** Turns of earlier conversation handed to the model with each new question. */
export const HISTORY_TURNS = 10;
const TITLE_MAX = 60;
const PREVIEW_MAX = 120;

const notFound = () => new ApiError(404, "Chat not found");

function chatObjectId(id: string): mongoose.Types.ObjectId {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw notFound();
  return new mongoose.Types.ObjectId(id);
}

export function chatTitle(message: string): string {
  const s = message.replace(/\s+/g, " ").trim();
  if (s.length <= TITLE_MAX) return s;
  const cut = s.slice(0, TITLE_MAX - 1);
  const atWord = cut.lastIndexOf(" ");
  return `${(atWord > 30 ? cut.slice(0, atWord) : cut).trimEnd()}…`;
}

function preview(text: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length <= PREVIEW_MAX ? s : `${s.slice(0, PREVIEW_MAX - 1).trimEnd()}…`;
}

/** Plain JSON for a stored message, without empty optional fields. */
function toClientMessage(m: CoachChatMessage) {
  const out: Record<string, unknown> = {
    id: m.id,
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
  };
  if (m.cards?.length) out.cards = m.cards;
  if (m.actions?.length) out.actions = m.actions;
  if (m.followups?.length) out.followups = m.followups;
  return out;
}

/**
 * "Try again" after a failed answer resends the same question to the same
 * chat. When the chat ends with that exact question and no reply after it,
 * the saved copy is reused instead of adding a duplicate.
 */
export function isRetryOf(
  messages: { role: "user" | "assistant"; content: string }[],
  message: string
): boolean {
  const last = messages[messages.length - 1];
  return last?.role === "user" && last.content === message;
}

/**
 * Open (or create) the chat for a new question and save the question to it.
 * Returns the turns before it, for the model. Throws 404 for a chat that is
 * missing or belongs to someone else — before any streaming starts.
 */
export async function beginCoachTurn(
  auth: JWTPayload,
  chatId: string | undefined | null,
  message: string
): Promise<{
  chatId: string;
  title: string;
  history: { role: "user" | "assistant"; content: string }[];
}> {
  await connectDB();
  const userMsg: CoachChatMessage = {
    id: randomUUID(),
    role: "user",
    content: message,
    createdAt: new Date(),
  };

  if (chatId) {
    const _id = chatObjectId(chatId);
    // One extra, in case the last message is this same question being retried.
    const chat = await CoachChat.findOne(
      { _id, userId: auth.userId },
      { title: 1, messages: { $slice: -(HISTORY_TURNS + 1) } }
    ).lean();
    if (!chat) throw notFound();
    const recent = (chat.messages ?? []).map((m) => ({ role: m.role, content: m.content }));
    const retry = isRetryOf(recent, message);
    if (!retry) {
      await CoachChat.updateOne(
        { _id, userId: auth.userId },
        { $push: { messages: { $each: [userMsg], $slice: -MAX_MESSAGES_PER_CHAT } } }
      );
    }
    return {
      chatId: chat._id.toString(),
      title: chat.title,
      history: (retry ? recent.slice(0, -1) : recent).slice(-HISTORY_TURNS),
    };
  }

  const title = chatTitle(message);
  const chat = await CoachChat.create({ userId: auth.userId, title, messages: [userMsg] });
  await pruneChats(auth.userId);
  return { chatId: chat._id.toString(), title, history: [] };
}

/** Keep the newest MAX_CHATS_PER_USER chats. */
async function pruneChats(userId: string) {
  const stale = await CoachChat.find({ userId })
    .sort({ updatedAt: -1 })
    .skip(MAX_CHATS_PER_USER)
    .select("_id")
    .lean();
  if (stale.length) {
    await CoachChat.deleteMany({ userId, _id: { $in: stale.map((c) => c._id) } });
  }
}

/** Save the finished answer; returns its message id. */
export async function saveCoachReply(
  chatId: string,
  userId: string,
  reply: { content: string; cards: CoachCard[]; actions: CoachAction[]; followups: string[] }
): Promise<string> {
  await connectDB();
  const msg: CoachChatMessage = {
    id: randomUUID(),
    role: "assistant",
    content: reply.content,
    createdAt: new Date(),
  };
  if (reply.cards.length) msg.cards = reply.cards;
  if (reply.actions.length) msg.actions = reply.actions;
  if (reply.followups.length) msg.followups = reply.followups;
  await CoachChat.updateOne(
    { _id: chatObjectId(chatId), userId },
    { $push: { messages: { $each: [msg], $slice: -MAX_MESSAGES_PER_CHAT } } }
  );
  return msg.id;
}

export async function listCoachChats(auth: JWTPayload) {
  await connectDB();
  const chats = await CoachChat.find(
    { userId: auth.userId },
    { title: 1, updatedAt: 1, messages: { $slice: -1 } }
  )
    .sort({ updatedAt: -1 })
    .limit(MAX_CHATS_PER_USER)
    .lean();
  return {
    chats: chats.map((c) => ({
      _id: c._id.toString(),
      title: c.title,
      preview: preview(c.messages?.[c.messages.length - 1]?.content ?? ""),
      updatedAt: c.updatedAt,
    })),
  };
}

export async function getCoachChat(id: string, auth: JWTPayload) {
  await connectDB();
  const chat = await CoachChat.findOne({ _id: chatObjectId(id), userId: auth.userId }).lean();
  if (!chat) throw notFound();
  return {
    chat: {
      _id: chat._id.toString(),
      title: chat.title,
      messages: (chat.messages ?? []).map(toClientMessage),
    },
  };
}

export async function deleteCoachChat(id: string, auth: JWTPayload) {
  await connectDB();
  const res = await CoachChat.deleteOne({ _id: chatObjectId(id), userId: auth.userId });
  if (res.deletedCount === 0) throw notFound();
  return { deleted: true as const };
}

/** Record what the user did with a proposed action card. */
export async function setCoachActionStatus(
  id: string,
  actionId: string,
  status: "done" | "dismissed",
  auth: JWTPayload
) {
  await connectDB();
  const chat = await CoachChat.findOne({ _id: chatObjectId(id), userId: auth.userId });
  if (!chat) throw notFound();
  let found = false;
  for (const m of chat.messages) {
    const action = (m.actions ?? []).find((a) => a.id === actionId);
    if (action) {
      action.status = status;
      found = true;
      break;
    }
  }
  if (!found) throw new ApiError(404, "Action not found");
  // actions are Mixed: tell mongoose they changed. Leave updatedAt alone so
  // confirming a card does not reorder the chat list.
  chat.markModified("messages");
  await chat.save({ timestamps: false });
  return { ok: true as const };
}
