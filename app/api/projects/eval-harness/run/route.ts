import { NextResponse } from "next/server";
import { runSuite, getAvailableProjects } from "@/modules/eval-harness/service";
import { runSuiteInputSchema } from "@/modules/eval-harness/schemas";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getClientKey, getRateLimitKey } from "@/lib/rateLimit";
import { requireAuth } from "@/lib/auth";
import { logAiUsage, requireAiUsageSlot } from "@/lib/usageLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const PROJECT_SLUG = "eval-harness";
const ACTION = "run";

export async function POST(req: Request) {
  const started = Date.now();
  const clientKey = getClientKey(req);
  let userId: string | null = null;

  try {
    const auth = await requireAuth(req);
    userId = auth.userId;

    const limit = rateLimit(
      `${PROJECT_SLUG}:${getRateLimitKey(req, userId)}`,
      3,
      60 * 60 * 1000
    );
    if (!limit.allowed) {
      throw new ApiError(429, "Rate limit exceeded (evals are expensive). Try again later.");
    }

    await requireAiUsageSlot(userId, PROJECT_SLUG);

    const body = await req.json().catch(() => null);
    const parsed = runSuiteInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }

    const result = await runSuite(parsed.data.projectSlug);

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

// The list of suites is fixed and calls no model, so it needs no sign-in.
export async function GET() {
  return NextResponse.json({ projects: getAvailableProjects() });
}
