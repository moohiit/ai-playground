import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getRateLimitKey } from "@/lib/rateLimit";
import { logAiUsage } from "@/lib/usageLimit";
import { ensureCheckin } from "@/modules/expense-tracker/checkin/service";
import { resolveToday } from "@/modules/expense-tracker/checkin/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PROJECT_SLUG = "expense-tracker";
const ACTION = "checkin";

// Last week's AI check-in for Home: { checkin } or { checkin: null } when last
// week had too few expenses. `today` is the device's local date (YYYY-MM-DD).
// The model is asked once per user per week and the result stored, so this
// does not take a slot of the monthly AI allowance; calls are still logged.
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    const clientKey = getRateLimitKey(req, auth.userId);

    // Home asks on every visit; a stored check-in is one cheap read.
    const limit = rateLimit(`expense-tracker-checkin:${clientKey}`, 60, 60 * 60 * 1000);
    if (!limit.allowed) {
      throw new ApiError(429, "Too many check-in requests. Try again later.");
    }

    const today = resolveToday(new URL(req.url).searchParams.get("today"));
    const { checkin, ai } = await ensureCheckin(auth, today, { ai: true, retryBudgetMs: 8000 });

    if (ai) {
      logAiUsage({
        userId: auth.userId,
        clientKey,
        slug: PROJECT_SLUG,
        action: ACTION,
        success: ai.ok,
        latencyMs: ai.latencyMs,
        errorMessage: ai.error,
      }).catch(() => {});
    }

    return NextResponse.json({ checkin });
  } catch (err) {
    return handleRouteError(err);
  }
}
