import { ApiError } from "./apiError";
import { connectDB } from "./db";
import { Usage } from "@/models/Usage";
import { User } from "@/models/User";
import {
  currentMonthRange,
  getMonthlyLimit,
  isProjectSlug,
  PROJECT_LABELS,
  SYSTEM_AI_ACTIONS,
  type ProjectSlug,
} from "./limits";
import { DEMO_DAILY_AI_REQUESTS, isDemoUser } from "./demo";

// Every refusal a demo account gets from here ends with this sentence. It is
// also how logAiUsage recognises one: see there.
const DEMO_REFUSAL_ENDING = "Create a free account for your own allowance.";

function isDemoRefusal(message: string | undefined): boolean {
  return !!message && message.endsWith(DEMO_REFUSAL_ENDING);
}

function startOfUtcDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Enforces the per-user monthly request budget for a given project's AI
 * endpoints. Call at the start of an AI-invocation route, after requireAuth.
 * Throws ApiError(429) when the user has hit their limit.
 *
 * A demo account has a small limit of its own (its monthlyLimitOverrides) and
 * is also held to one daily allowance that all demo accounts share.
 */
export async function requireAiUsageSlot(
  userId: string,
  slug: ProjectSlug
): Promise<void> {
  if (!isProjectSlug(slug)) {
    throw new Error(`requireAiUsageSlot: unknown project slug "${slug}"`);
  }

  await connectDB();

  const user = await User.findById(userId, {
    monthlyLimitOverrides: 1,
    isDemo: 1,
  }).lean();
  const demo = user?.isDemo === true;

  const limit = getMonthlyLimit(
    slug,
    (user?.monthlyLimitOverrides as
      | Map<string, number>
      | Record<string, number>
      | null
      | undefined) ?? null
  );

  const { start, end } = currentMonthRange();
  // System-written entries (the weekly check-in) are logged for visibility
  // but are not requests the user made, so they don't use up their allowance.
  const count = await Usage.countDocuments({
    userId,
    projectSlug: slug,
    action: { $nin: SYSTEM_AI_ACTIONS },
    createdAt: { $gte: start, $lt: end },
  });

  if (count >= limit) {
    throw new ApiError(
      429,
      demo
        ? `The demo account's ${PROJECT_LABELS[slug]} allowance (${limit} requests) is used up. ${DEMO_REFUSAL_ENDING}`
        : `You've reached this month's ${PROJECT_LABELS[slug]} limit (${limit} requests). The counter resets on the 1st.`
    );
  }

  // Demo accounts cost nothing to make, so their own small limits bound one
  // visitor, not all of them. One allowance per day is shared by them all.
  if (demo) {
    const today = await Usage.countDocuments({
      demo: true,
      createdAt: { $gte: startOfUtcDay() },
    });
    if (today >= DEMO_DAILY_AI_REQUESTS) {
      throw new ApiError(
        429,
        `The demo's shared AI allowance for today is used up. ${DEMO_REFUSAL_ENDING}`
      );
    }
  }
}

/**
 * Records an AI invocation. Call in both success and failure paths so the
 * monthly counter reflects all calls a user made, including the failed ones
 * (matches how hosted AI platforms bill).
 */
export async function logAiUsage(opts: {
  userId?: string | null;
  clientKey: string;
  slug: ProjectSlug;
  action: string;
  latencyMs: number;
  success: boolean;
  errorMessage?: string;
  tokensUsed?: number;
}): Promise<void> {
  try {
    await connectDB();
    // `demo` marks what counts against the allowance demo accounts share:
    // every request one of them was let through for, failed ones included.
    // A request refused above never reached the model, and a visitor pressing
    // the button again after "used up" must not spend the others' share.
    // System-written entries (the weekly check-in) are not requests at all.
    const demo =
      !SYSTEM_AI_ACTIONS.includes(opts.action) &&
      !isDemoRefusal(opts.errorMessage) &&
      (await isDemoUser(opts.userId));
    await Usage.create({
      projectSlug: opts.slug,
      action: opts.action,
      clientKey: opts.clientKey,
      userId: opts.userId ?? undefined,
      latencyMs: opts.latencyMs,
      success: opts.success,
      errorMessage: opts.errorMessage,
      tokensUsed: opts.tokensUsed,
      ...(demo ? { demo: true } : {}),
    });
  } catch (err) {
    console.warn("[usage] failed to log", err);
  }
}
