import { NextResponse } from "next/server";
import { findSimilarExpenses } from "@/modules/expense-tracker/service";
import { similarExpensesSchema } from "@/modules/expense-tracker/duplicates";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getRateLimitKey } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

// Duplicate warning: for each entry about to be saved, the saved expense it
// seems to repeat, if any. Reads only, and never the model. A POST so the
// descriptions stay out of URLs and logs. Clients treat any failure here as
// "no match" and save as normal.
export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);

    // One check per save (or per review list), so this is generous for a
    // person and still a ceiling for a script.
    const limit = rateLimit(
      `expense-tracker-similar:${getRateLimitKey(req, auth.userId)}`,
      60,
      60 * 1000
    );
    if (!limit.allowed) {
      throw new ApiError(429, "Too many checks — try again in a minute");
    }

    const body = await req.json().catch(() => null);
    const parsed = similarExpensesSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }

    const matches = await findSimilarExpenses(parsed.data.entries, auth);
    return NextResponse.json({ matches });
  } catch (err) {
    return handleRouteError(err);
  }
}
