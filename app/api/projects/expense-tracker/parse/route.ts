import { NextResponse } from "next/server";
import { parseNaturalExpense } from "@/modules/expense-tracker/service";
import { parseTextSchema } from "@/modules/expense-tracker/schemas";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getRateLimitKey } from "@/lib/rateLimit";
import { logAiUsage, requireAiUsageSlot } from "@/lib/usageLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PROJECT_SLUG = "expense-tracker";
const ACTION = "parse";

// Smart entry: text → up to 10 drafts (not saved; the client confirms them).
// Calls Gemini, so it's rate-limited and metered exactly like /scan — without this
// any authenticated user could burn unbounded LLM quota.
export async function POST(req: Request) {
  const started = Date.now();
  // Keyed by account once auth resolves; the IP is only a fallback for
  // callers that never authenticate.
  let clientKey = getRateLimitKey(req);
  let userId: string | null = null;

  try {
    const auth = await requireAuth(req);
    clientKey = getRateLimitKey(req, auth.userId);
    userId = auth.userId;

    const limit = rateLimit(
      `expense-tracker-parse:${clientKey}`,
      30,
      60 * 60 * 1000
    );
    if (!limit.allowed) {
      throw new ApiError(429, "Quick-add rate limit exceeded — try again later");
    }

    await requireAiUsageSlot(userId, PROJECT_SLUG);

    const body = await req.json().catch(() => null);
    const parsed = parseTextSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }
    // { drafts, warnings, draft }: draft is drafts[0], what apps up to 1.17 read.
    const result = await parseNaturalExpense(parsed.data.text, auth, {
      groupId: parsed.data.groupId,
      today: parsed.data.today,
    });

    logAiUsage({
      userId,
      clientKey,
      slug: PROJECT_SLUG,
      action: ACTION,
      success: true,
      latencyMs: Date.now() - started,
    }).catch(() => {});

    return NextResponse.json(result);
  } catch (err) {
    logAiUsage({
      userId,
      clientKey,
      slug: PROJECT_SLUG,
      action: ACTION,
      success: false,
      latencyMs: Date.now() - started,
      errorMessage: err instanceof Error ? err.message : String(err),
    }).catch(() => {});
    return handleRouteError(err);
  }
}
