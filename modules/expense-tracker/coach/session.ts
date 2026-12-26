// Glue between the coach route and the brain: the NDJSON stream for the
// chat client, and the plain { reply } answer for the v1.17 app.

import type { JWTPayload } from "@/lib/auth";
import { GeminiError } from "@/lib/llm";
import type { CoachInput } from "../schemas";
import { coachTurn, defaultCoachDeps, type CoachDeps } from "./brain";
import { saveCoachReply } from "./chats";
import { encodeEvent } from "./ndjson";
import type { CoachAction, CoachCard, CoachStreamEvent } from "./types";

const GENERIC_ERROR = "The coach couldn't answer right now. Please try again.";

function friendlyError(err: unknown): string {
  return err instanceof GeminiError ? err.message : GENERIC_ERROR;
}

/**
 * Stream one turn as NDJSON: chat → status* → delta+ → cards? → actions? →
 * followups? → done, or an `error` line and the end. The chat line goes out
 * at once, before the planner runs. The chat and the user's question are
 * already saved (beginCoachTurn); the answer is saved before `done`, so
 * `messageId` always names a stored message.
 *
 * Stop: when the client aborts (the request's signal, or the stream being
 * cancelled), Gemini reading stops and only the text already sent is saved,
 * with no cards, actions or follow-ups. An empty partial saves nothing.
 */
export function coachTurnStream(opts: {
  auth: JWTPayload;
  chatId: string;
  title: string;
  message: string;
  history: { role: "user" | "assistant"; content: string }[];
  today?: string;
  /** The request's signal: fires when the client goes away. */
  signal?: AbortSignal;
  onFinish: (ok: boolean, error?: string) => void;
  /** Tests swap the data side and the chat store; the route never does. */
  deps?: CoachDeps;
  save?: typeof saveCoachReply;
}): ReadableStream<Uint8Array> {
  const save = opts.save ?? saveCoachReply;
  const encoder = new TextEncoder();
  const stop = new AbortController();
  if (opts.signal?.aborted) stop.abort();
  else opts.signal?.addEventListener("abort", () => stop.abort(), { once: true });

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      let sentText = "";
      const send = (event: CoachStreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeEvent(event)));
          if (event.type === "delta") sentText += event.text;
        } catch {
          open = false; // the client went away
          stop.abort();
        }
      };

      send({ type: "chat", chatId: opts.chatId, title: opts.title });
      try {
        let final: {
          text: string;
          cards: CoachCard[];
          actions: CoachAction[];
          followups: string[];
        } | null = null;
        for await (const ev of coachTurn(
          {
            auth: opts.auth,
            message: opts.message,
            history: opts.history,
            today: opts.today,
            allowActions: true,
            signal: stop.signal,
          },
          opts.deps ?? defaultCoachDeps
        )) {
          if (stop.signal.aborted) break;
          if (ev.type === "final") final = ev;
          else send(ev);
        }
        if (stop.signal.aborted) throw new Error("Stopped by the user");
        if (!final) throw new Error("Coach turn ended without an answer");

        if (final.cards.length) send({ type: "cards", cards: final.cards });
        if (final.actions.length) send({ type: "actions", actions: final.actions });
        if (final.followups.length) send({ type: "followups", items: final.followups });

        const messageId = await save(opts.chatId, opts.auth.userId, {
          content: final.text,
          cards: final.cards,
          actions: final.actions,
          followups: final.followups,
        });
        send({ type: "done", messageId });
        opts.onFinish(true);
      } catch (err) {
        if (stop.signal.aborted) {
          // Stopped: keep what the user already saw, nothing they didn't.
          const partial = sentText.trim();
          if (partial) {
            await save(opts.chatId, opts.auth.userId, {
              content: partial,
              cards: [],
              actions: [],
              followups: [],
            }).catch((e) => console.error("[coach] saving a stopped answer failed:", e));
          }
          opts.onFinish(false, "Stopped by the user");
        } else {
          console.error("[coach] turn failed:", err);
          send({ type: "error", message: friendlyError(err) });
          opts.onFinish(false, err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (open) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    },
    cancel() {
      stop.abort();
    },
  });
}

/**
 * The Play-store v1.17 body: the whole conversation in, `{ reply }` out. Runs
 * the same brain without saving a chat and without action cards (that app
 * cannot show them).
 */
export async function legacyCoachReply(
  input: CoachInput,
  auth: JWTPayload,
  deps: CoachDeps = defaultCoachDeps
): Promise<{ reply: string }> {
  const turns = input.messages;
  let last = turns.length - 1;
  while (last >= 0 && turns[last].role !== "user") last--;
  if (last < 0) return { reply: "Ask me anything about your spending." };

  let reply = "";
  for await (const ev of coachTurn(
    {
      auth,
      message: turns[last].content,
      history: turns.slice(0, last),
      allowActions: false,
    },
    deps
  )) {
    if (ev.type === "final") reply = ev.text;
  }
  return { reply: reply.trim() };
}
