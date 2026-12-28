import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runDueRecurring, runDailyGroupJobs } from "@/modules/expense-tracker/service";
import { connectDB } from "@/lib/db";
import { RecurringRule } from "@/modules/expense-tracker/models";
import { getUserPushConfig, notifyBillsDue } from "@/modules/expense-tracker/push";
import { runWeeklyCheckinPush } from "@/modules/expense-tracker/checkin/cron";
import { cleanupExpiredDemoAccounts } from "@/lib/demoAccounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Constant-time string compare (length leak only) to avoid timing side-channels
// on the shared-secret check.
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// Daily Vercel Cron (see vercel.json). Materializes due autoPost recurring rules for
// ALL users. Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`. This endpoint
// FAILS CLOSED: if CRON_SECRET isn't configured, nobody can trigger it — an unset env
// var must never leave a run-recurring-for-all-users endpoint publicly callable.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[cron/recurring] CRON_SECRET is not set — refusing to run");
    return NextResponse.json({ error: "Cron not configured" }, { status: 503 });
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cronStarted = Date.now();
  try {
    const now = new Date();
    const result = await runDueRecurring(now);

    // Notify users with due non-autoPost rules (bills they need to confirm)
    try {
      await connectDB();
      const dueRules = await RecurringRule.find({
        autoPost: false,
        active: true,
        nextRunAt: { $lte: now },
      }).lean();

      const byUser = new Map<string, typeof dueRules>();
      for (const rule of dueRules) {
        if (!byUser.has(rule.userId)) byUser.set(rule.userId, []);
        byUser.get(rule.userId)!.push(rule);
      }

      await Promise.all(
        Array.from(byUser.entries()).map(async ([userId, rules]) => {
          const config = await getUserPushConfig(userId);
          if (!config) return;
          await notifyBillsDue(config, rules);
        })
      );
    } catch (err) {
      console.error("[cron/recurring] push notifications failed", err);
    }

    // Group nudges ride the same daily tick: Monday digest, week-old debts,
    // month-old unsettled groups. Isolated so a failure here never masks the
    // recurring run above.
    let groupJobs: Awaited<ReturnType<typeof runDailyGroupJobs>> | null = null;
    try {
      groupJobs = await runDailyGroupJobs(now);
    } catch (err) {
      console.error("[cron/recurring] group jobs failed", err);
    }

    // Monday's weekly AI check-in push, last so it gets whatever time is
    // left: it stops starting new users after ~25s (sooner if the jobs above
    // were slow) to stay inside maxDuration. Anyone not reached sees the
    // check-in on Home instead. Isolated like the group jobs.
    let weeklyCheckins: Awaited<ReturnType<typeof runWeeklyCheckinPush>> | null = null;
    try {
      weeklyCheckins = await runWeeklyCheckinPush(now, {
        deadline: Math.min(Date.now() + 25_000, cronStarted + 42_000),
      });
    } catch (err) {
      console.error("[cron/recurring] weekly check-ins failed", err);
    }

    // "Try the demo" accounts past their day. Last, so it never takes time
    // from the jobs above; it stops starting new ones a few seconds short of
    // maxDuration, and whatever is left is still expired tomorrow (and is
    // also cleared a few at a time whenever someone starts a new demo).
    let demoCleanup: Awaited<ReturnType<typeof cleanupExpiredDemoAccounts>> | null = null;
    try {
      demoCleanup = await cleanupExpiredDemoAccounts(60, {
        deadline: cronStarted + 50_000,
      });
    } catch (err) {
      console.error("[cron/recurring] demo cleanup failed", err);
    }

    return NextResponse.json({ ok: true, ...result, groupJobs, weeklyCheckins, demoCleanup });
  } catch (err) {
    console.error("[cron/recurring]", err);
    return NextResponse.json({ error: "Cron run failed" }, { status: 500 });
  }
}
