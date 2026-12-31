import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getRateLimitKey } from "@/lib/rateLimit";
import { logAiUsage } from "@/lib/usageLimit";
import { isDemoUser } from "@/lib/demo";
import { ensureCheckin } from "@/modules/expense-tracker/checkin/service";
import { resolveToday } from "@/modules/expense-tracker/checkin/core";
import { rememberTimeZone } from "@/modules/expense-tracker/timeZone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PROJECT_SLUG = "expense-tracker";
const ACTION = "checkin";

// Last week's AI check-in for Home: { checkin } or { checkin: null } when last
// week had too few expenses. `today` is the device's local date (YYYY-MM-DD)
// and `tz` its IANA time zone, kept so Monday's push follows the user's clock.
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

    const params = new URL(req.url).searchParams;
    const today = resolveToday(params.get("today"));
    // This is the one AI call no allowance stands in front of, and Home makes
    // it by itself. A demo account gets the computed text instead of the
    // model's, or every visitor who tried the demo would cost a request.
    const useAi = !(await isDemoUser(auth.userId));
    // A demo account gets no push, so its zone is never needed.
    if (useAi) await rememberTimeZone(auth.userId, params.get("tz"));
    const { checkin, ai } = await ensureCheckin(auth, today, { ai: useAi, retryBudgetMs: 8000 });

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
