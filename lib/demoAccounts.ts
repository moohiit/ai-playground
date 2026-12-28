import { randomBytes } from "crypto";
import { connectDB } from "./db";
import { signToken, type JWTPayload } from "./auth";
import { DEMO_AI_LIMITS, DEMO_EMAIL_DOMAIN, DEMO_NAME, DEMO_TTL_MS } from "./demo";
import { User } from "@/models/User";
import { Usage } from "@/models/Usage";
import { PdfDocument } from "@/models/PdfDocument";
import { PdfChunk } from "@/models/PdfChunk";
import { YoutubeVideo } from "@/models/YoutubeVideo";
import { YoutubeChunk } from "@/models/YoutubeChunk";
import { DebtReminder, Group, GroupInvite } from "@/modules/expense-tracker/models";
import { deleteAccount } from "@/modules/expense-tracker/service";
import { seedDemoData, type DemoSeedSummary } from "@/modules/expense-tracker/demoSeed";

// The life of a demo account: made here, filled with sample data, and removed
// here once its day is up. The limits and the guard live in lib/demo.ts (kept
// apart so the tracker's service can import the guard without a cycle).

export type CreatedDemoAccount = {
  token: string;
  user: { id: string; name: string; email: string };
  expiresAt: Date;
  seeded: DemoSeedSummary;
};

/**
 * Make one demo account and fill it. `today` is the visitor's local date
 * (YYYY-MM-DD), which the sample data is dated from.
 *
 * If the sample data cannot be written the account is taken down again, so a
 * failure never leaves a half-filled one behind, and the error is rethrown.
 */
export async function createDemoAccount(opts: { today: string }): Promise<CreatedDemoAccount> {
  await connectDB();
  const expiresAt = new Date(Date.now() + DEMO_TTL_MS);

  const user = await User.create({
    name: DEMO_NAME,
    // Random, so one visitor cannot guess another's; on a domain reserved
    // for names that never resolve, so mail to it cannot be delivered.
    email: `demo-${randomBytes(8).toString("hex")}@${DEMO_EMAIL_DOMAIN}`,
    // Not a password hash at all, so no password matches it: the only way
    // into a demo account is the token handed out below.
    passwordHash: `!demo-${randomBytes(16).toString("hex")}`,
    emailVerified: true,
    isDemo: true,
    demoExpiresAt: expiresAt,
    monthlyLimitOverrides: DEMO_AI_LIMITS,
  });

  const id = user._id.toString();
  const auth: JWTPayload = {
    userId: id,
    email: user.email,
    name: user.name,
    tv: user.tokenVersion ?? 0,
  };

  let seeded: DemoSeedSummary;
  try {
    seeded = await seedDemoData(auth, { today: opts.today });
  } catch (err) {
    await removeDemoAccount(id).catch((cleanupErr) =>
      console.error(
        "[demo] could not remove a half-made account",
        id,
        cleanupErr instanceof Error ? cleanupErr.message : cleanupErr
      )
    );
    throw err;
  }

  return {
    token: signToken(auth),
    user: { id, name: user.name, email: user.email },
    expiresAt,
    seeded,
  };
}

/**
 * Remove a demo account and everything it made. Returns false, and touches
 * nothing, if the id is not a demo account.
 *
 * The tracker's own deleteAccount does most of it. What it leaves, because an
 * ordinary account keeps them or cannot have them, is cleared first: while
 * the account row still exists a failed attempt is simply found again by the
 * next cleanup, whereas rows left behind after it is gone would be orphans
 * nothing ever looks for.
 */
export async function removeDemoAccount(userId: string): Promise<boolean> {
  await connectDB();
  const user = await User.findOne({ _id: userId, isDemo: true })
    .select("name email")
    .lean();
  if (!user) return false;

  const ownGroupIds = (
    await Group.find({ createdBy: userId }).select("_id").lean()
  ).map((g) => g._id);

  await Promise.all([
    // PDF Chat and YouTube Q&A keep their documents outside the tracker.
    PdfChunk.deleteMany({ userId }),
    PdfDocument.deleteMany({ userId }),
    YoutubeChunk.deleteMany({ userId }),
    YoutubeVideo.deleteMany({ userId }),
    // Rows that hang off the account's groups rather than off the account.
    DebtReminder.deleteMany({
      $or: [
        { groupId: { $in: ownGroupIds } },
        { debtorId: userId },
        { creditorId: userId },
      ],
    }),
    GroupInvite.deleteMany({ groupId: { $in: ownGroupIds } }),
    // The AI usage log keeps its rows (they are the shared daily count), and
    // deleteAccount takes the account id off them. The limiter key they were
    // written under carries the same id, so that goes too.
    Usage.updateMany({ userId }, { $set: { clientKey: "demo" } }),
  ]);

  await deleteAccount({ userId, email: user.email, name: user.name });
  return true;
}

export type DemoCleanupResult = { found: number; removed: number; failed: number };

/**
 * Remove demo accounts whose day is up, oldest first, at most `limit` of
 * them. Bounded so it can ride along on a visitor's request or the daily
 * cron: it also stops starting new ones at `deadline` (ms since epoch). One
 * account failing is logged and does not stop the rest; it stays expired, so
 * the next run picks it up again.
 */
export async function cleanupExpiredDemoAccounts(
  limit: number,
  opts: { deadline?: number; concurrency?: number } = {}
): Promise<DemoCleanupResult> {
  await connectDB();
  const expired = await User.find({ isDemo: true, demoExpiresAt: { $lte: new Date() } })
    .sort({ demoExpiresAt: 1 })
    .limit(Math.max(0, limit))
    .select("_id")
    .lean();

  const result: DemoCleanupResult = { found: expired.length, removed: 0, failed: 0 };
  let next = 0;
  async function worker() {
    while (next < expired.length) {
      if (opts.deadline && Date.now() >= opts.deadline) return;
      const id = expired[next++]._id.toString();
      try {
        if (await removeDemoAccount(id)) result.removed++;
      } catch (err) {
        result.failed++;
        console.error("[demo] cleanup failed for", id, err instanceof Error ? err.message : err);
      }
    }
  }
  const workers = Math.min(Math.max(1, opts.concurrency ?? 3), expired.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return result;
}
