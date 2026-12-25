import { NextResponse } from "next/server";
import { coachChatRequestSchema, coachSchema } from "@/modules/expense-tracker/schemas";
import { beginCoachTurn } from "@/modules/expense-tracker/coach/chats";
import { coachTurnStream, legacyCoachReply } from "@/modules/expense-tracker/coach/session";
import { NDJSON_CONTENT_TYPE } from "@/modules/expense-tracker/coach/ndjson";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getRateLimitKey } from "@/lib/rateLimit";
import { logAiUsage, requireAiUsageSlot } from "@/lib/usageLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PROJECT_SLUG = "expense-tracker";
const ACTION = "coach";

// Spending Coach. A turn plans read-only queries over the user's own data,
// runs them server-side, and streams an answer grounded in the results, with
// cards, proposed actions and follow-ups (modules/expense-tracker/coach).
//
// Two bodies:
// - { chatId?, message, today? } → NDJSON stream, saved to a chat.
// - { messages: [...] } (Play app v1.17) → JSON { reply }, nothing saved.
//
// Auth, rate-limit, quota and validation errors are plain JSON before any
// streaming; the first stream line ({"type":"chat"}) goes out at once, so
// anything after that, including Gemini being out of quota, is an error line.
// One question is one usage slot, though it makes two Gemini calls.
export async function POST(req: Request) {
  const started = Date.now();
  // Keyed by account once auth resolves; the IP is only a fallback for
  // callers that never authenticate.
  let clientKey = getRateLimitKey(req);
  let userId: string | null = null;
  const log = (success: boolean, errorMessage?: string) =>
    logAiUsage({
      userId,
      clientKey,
      slug: PROJECT_SLUG,
      action: ACTION,
      success,
      latencyMs: Date.now() - started,
      ...(errorMessage ? { errorMessage } : {}),
    }).catch(() => {});

  try {
    const auth = await requireAuth(req);
    clientKey = getRateLimitKey(req, auth.userId);
    userId = auth.userId;

    const limit = rateLimit(
      `expense-tracker-coach:${clientKey}`,
      20,
      60 * 60 * 1000
    );
    if (!limit.allowed) {
      throw new ApiError(429, "Coach rate limit exceeded — try again later");
    }

    await requireAiUsageSlot(userId, PROJECT_SLUG);

    const body = await req.json().catch(() => null);

    if (body && typeof body === "object" && "messages" in body) {
      const parsed = coachSchema.safeParse(body);
      if (!parsed.success) {
        throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
      }
      const result = await legacyCoachReply(parsed.data, auth);
      log(true);
      return NextResponse.json(result);
    }

    const parsed = coachChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }
    const { chatId, title, history } = await beginCoachTurn(
      auth,
      parsed.data.chatId,
      parsed.data.message
    );

    const stream = coachTurnStream({
      auth,
      chatId,
      title,
      message: parsed.data.message,
      history,
      today: parsed.data.today,
      // Fires when the user taps Stop (the client aborts the request).
      signal: req.signal,
      onFinish: (ok, error) => log(ok, error),
    });

    return new Response(stream, {
      headers: {
        "Content-Type": NDJSON_CONTENT_TYPE,
        // iOS holds back the start of a response while it sniffs the type.
        "X-Content-Type-Options": "nosniff",
        // no-transform keeps compression from buffering the stream.
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    log(false, err instanceof Error ? err.message : String(err));
    return handleRouteError(err);
  }
}
