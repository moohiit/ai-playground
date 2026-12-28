import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { rateLimit, getClientKey } from "@/lib/rateLimit";
import {
  DEMO_ACCOUNTS_PER_CLIENT_PER_HOUR,
  DEMO_MAX_LIVE_ACCOUNTS,
} from "@/lib/demo";
import { cleanupExpiredDemoAccounts, createDemoAccount } from "@/lib/demoAccounts";
import { resolveToday } from "@/modules/expense-tracker/checkin/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Seeding is a couple of hundred small writes: a few seconds against a
// distant database, with room to spare for a cold start.
export const maxDuration = 30;

// "Try the demo": one request, no email, and the visitor is signed in to a
// private account filled with sample data. It answers in the same shape as
// /api/auth/login, plus `demo` and `expiresAt`. What such an account may not
// do is enforced where each action lives (see lib/demo.ts).
//
// The body is optional: { today: "YYYY-MM-DD" } is the visitor's local date,
// so the sample data is dated from their today and not the server's.
export async function POST(req: Request) {
  try {
    const limit = rateLimit(
      `demo:${getClientKey(req)}`,
      DEMO_ACCOUNTS_PER_CLIENT_PER_HOUR,
      60 * 60 * 1000
    );
    if (!limit.allowed) {
      throw new ApiError(
        429,
        "You've started a few demos in the last hour. Please try again later, or create a free account."
      );
    }

    const body = (await req.json().catch(() => null)) as { today?: unknown } | null;
    const today = resolveToday(body?.today);

    await connectDB();

    // Take a few expired accounts down while we are here, so they go even on
    // a day the cron is late. Alongside the rest, not before it: expired
    // accounts are not counted below, so the visitor need not wait for this.
    const tidying = cleanupExpiredDemoAccounts(3).catch((err) => {
      console.error("[auth/demo] cleanup failed", err instanceof Error ? err.message : err);
    });

    try {
      const live = await User.countDocuments({
        isDemo: true,
        demoExpiresAt: { $gt: new Date() },
      });
      if (live >= DEMO_MAX_LIVE_ACCOUNTS) {
        throw new ApiError(
          503,
          "The demo is busy right now. Please try again in a little while, or create a free account."
        );
      }

      let created: Awaited<ReturnType<typeof createDemoAccount>>;
      try {
        created = await createDemoAccount({ today });
      } catch (err) {
        // The half-made account is already gone (createDemoAccount removes it).
        console.error("[auth/demo] could not set up a demo account", err);
        throw new ApiError(
          500,
          "Couldn't set up the demo just now. Please try again, or create a free account."
        );
      }

      return NextResponse.json({
        token: created.token,
        user: {
          ...created.user,
          isDemo: true,
          demoExpiresAt: created.expiresAt.toISOString(),
        },
        demo: true,
        expiresAt: created.expiresAt.toISOString(),
      });
    } finally {
      // Nothing may still be running when the function returns.
      await tidying;
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
