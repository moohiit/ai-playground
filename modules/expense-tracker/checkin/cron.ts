import { connectDB } from "@/lib/db";
import { logAiUsage } from "@/lib/usageLimit";
import { UserPrefs, WebPushSubscription } from "../models";
import { getPushConfigs, notifyWeeklyCheckin } from "../push";
import { WeeklyCheckin } from "./model";
import { authForUser, ensureCheckin } from "./service";
import { firstSentence, lastFullWeekStart, mondayFor, mondaySomewhere } from "./core";

/** Users looked at per run. Anyone not reached gets the check-in on Home instead. */
const MAX_USERS = 100;
/** Two at a time: quick enough, and gentle on the model's per-minute limit. */
const WORKERS = 2;
/** Per model call; the lazy path on Home allows a little more. */
const AI_BUDGET_MS = 5000;
/**
 * Model calls per run. The free tier counts requests per model per day (500
 * on the model Splitzy uses first, 20 on its backups; see ../aiModels), and
 * this job runs first thing in the morning. Past this many, people get the
 * plain computed text in their push and the model's words when they next open
 * Home, so most of the day's allowance is left for the coach, quick add and
 * receipt scans.
 */
const MAX_AI_CALLS = 60;

export type WeeklyCheckinRun =
  | { ran: false; reason: string }
  | {
      ran: true;
      weekStart: string;
      candidates: number;
      queued: number;
      processed: number;
      sent: number;
      quiet: number;
      fallback: number;
      failed: number;
      /** Queued but not started before the deadline: they see it on Home. */
      notReached: number;
      aiStopped: boolean;
    };

function shuffle<T>(xs: T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * On each user's own Monday: write last week's check-in for everyone who can
 * get a push and has not turned the weekly one off, and send it. The daily
 * cron runs at 01:00 UTC, so it is Monday for people east of UTC-1 on its
 * Monday run (06:30 in India) and for people west of it on its Tuesday run
 * (Monday afternoon or evening in the Americas). The zone is the one stored
 * in their prefs (see ../timeZone.ts), else India's.
 *
 * Rides the daily cron, which other jobs share, so it stops starting new
 * users at `deadline` (ms since epoch) and takes at most MAX_USERS. Each push
 * is claimed on the stored check-in first, so a second run the same day
 * sends nothing twice.
 */
export async function runWeeklyCheckinPush(
  now: Date,
  opts: { deadline: number }
): Promise<WeeklyCheckinRun> {
  // Every user who is on a Monday right now is on this same date.
  const monday = mondaySomewhere(now);
  if (!monday) return { ran: false, reason: "not Monday in any time zone" };
  const today: string = monday;
  await connectDB();
  const weekStart = lastFullWeekStart(today);

  // Reachable (a phone token or a subscribed browser) and not opted out.
  // A missing preference means on.
  const [phonePrefs, webUserIds] = await Promise.all([
    UserPrefs.find({ expoPushToken: { $nin: [null, ""] }, weeklyCheckinPush: { $ne: false } })
      .select("userId timeZone")
      .lean(),
    WebPushSubscription.distinct("userId") as Promise<string[]>,
  ]);
  const webPrefs = await UserPrefs.find({ userId: { $in: webUserIds } })
    .select("userId timeZone weeklyCheckinPush")
    .lean();
  const webOptedOut = new Set(
    webPrefs.filter((p) => p.weeklyCheckinPush === false).map((p) => p.userId)
  );
  const timeZones = new Map<string, string | null | undefined>(
    [...webPrefs, ...phonePrefs].map((p) => [p.userId, p.timeZone])
  );
  // Only those for whom it is Monday now; the rest are reached on the run
  // that falls on their Monday.
  const candidates = new Set<string>(
    [
      ...phonePrefs.map((p) => p.userId),
      ...webUserIds.filter((id) => !webOptedOut.has(id)),
    ].filter((id) => mondayFor(now, timeZones.get(id)) === today)
  );
  const done = new Set(
    (await WeeklyCheckin.distinct("userId", {
      weekStart,
      pushedAt: { $ne: null },
      userId: { $in: Array.from(candidates) },
    })) as string[]
  );
  // Shuffled, so past the cap it is not the same users left out every week.
  const queue = shuffle(Array.from(candidates).filter((id) => !done.has(id))).slice(0, MAX_USERS);
  const configs = await getPushConfigs(queue);

  const stats = { processed: 0, sent: 0, quiet: 0, fallback: 0, failed: 0 };
  let aiOn = true;
  let aiCalls = 0;
  let next = 0;

  async function worker() {
    while (next < queue.length && Date.now() < opts.deadline) {
      const userId = queue[next++];
      stats.processed++;
      const config = configs.get(userId);
      if (!config) continue;
      try {
        const { checkin, ai } = await ensureCheckin(authForUser(userId), today, {
          ai: aiOn,
          retryBudgetMs: AI_BUDGET_MS,
        });
        if (ai) {
          if (++aiCalls >= MAX_AI_CALLS) aiOn = false;
          logAiUsage({
            userId,
            clientKey: "cron",
            slug: "expense-tracker",
            action: "checkin",
            success: ai.ok,
            latencyMs: ai.latencyMs,
            errorMessage: ai.error,
          }).catch(() => {});
          // Busy or out of quota: the rest get the plain text now and the
          // model's words when they next open Home.
          if (ai.busy) aiOn = false;
          if (!ai.ok) stats.fallback++;
        }
        if (!checkin) {
          stats.quiet++;
          continue;
        }
        const claimed = await WeeklyCheckin.updateOne(
          { userId, weekStart, pushedAt: null },
          { $set: { pushedAt: new Date() } }
        );
        if (claimed.modifiedCount !== 1) continue;
        await notifyWeeklyCheckin(config, checkin.headline, firstSentence(checkin.body));
        stats.sent++;
      } catch (err) {
        stats.failed++;
        console.error("[checkin/cron] user failed", err instanceof Error ? err.message : err);
      }
    }
  }

  await Promise.all(Array.from({ length: WORKERS }, worker));

  return {
    ran: true,
    weekStart,
    candidates: candidates.size,
    queued: queue.length,
    ...stats,
    notReached: queue.length - stats.processed,
    aiStopped: !aiOn,
  };
}
