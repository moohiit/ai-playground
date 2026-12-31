import { connectDB } from "@/lib/db";
import { completeJSON, GeminiError } from "@/lib/llm";
import { SPLITZY_FALLBACK_MODELS, SPLITZY_GEMINI_ONLY, SPLITZY_MODEL } from "../aiModels";
import type { JWTPayload } from "@/lib/auth";
import { getSummary } from "../service";
import { WeeklyCheckin, type WeeklyCheckinDoc } from "./model";
import { CHECKIN_SYSTEM_PROMPT, buildCheckinPrompt, geminiCheckinSchema } from "./prompt";
import {
  acceptModelText,
  buildFacts,
  buildHighlights,
  fallbackText,
  lastFullWeekStart,
  weekRanges,
  type CheckinDTO,
  type CheckinFacts,
  type CheckinText,
  type WeekTotals,
} from "./core";

/** One model call, for logAiUsage. */
export type AiCall = {
  ok: boolean;
  latencyMs: number;
  error?: string;
  /** The model was busy or out of quota: stop asking for a while. */
  busy?: boolean;
};

export type CheckinResult = { checkin: CheckinDTO | null; ai: AiCall | null };

/** Fallback text is retried on a later load, at most this often and this many times. */
const AI_RETRY_AFTER_MS = 60 * 60 * 1000;
const AI_MAX_ATTEMPTS = 3;

/** The cron has no JWT; getSummary only reads the user id from it. */
export function authForUser(userId: string): JWTPayload {
  return { userId, email: "", name: "" };
}

/**
 * One week of spending through the same summary Reports and Home use: the
 * user's personal expenses in full plus their split of group ones, settled or
 * not, converted to their base currency. Income and settle-up payments stay out.
 */
async function weekTotals(
  auth: JWTPayload,
  from: string,
  to: string
): Promise<{ currency: string; totals: WeekTotals }> {
  const s = await getSummary(
    { scope: "all", settled: "all", mine: "false", dateFrom: from, dateTo: to },
    auth
  );
  return {
    currency: s.currency,
    totals: {
      total: s.myShare,
      count: s.myCount,
      byCategory: s.byCategory.map((c) => ({ category: c.category, amount: c.myShare })),
    },
  };
}

async function writeText(
  facts: CheckinFacts,
  retryBudgetMs: number
): Promise<{ text: CheckinText; source: "ai" | "fallback"; ai: AiCall }> {
  const started = Date.now();
  try {
    const raw = await completeJSON<unknown>(buildCheckinPrompt(facts), geminiCheckinSchema, {
      system: CHECKIN_SYSTEM_PROMPT,
      temperature: 0.3,
      maxOutputTokens: 320,
      retryBudgetMs,
      model: SPLITZY_MODEL,
      fallbackModels: SPLITZY_FALLBACK_MODELS,
      geminiOnly: SPLITZY_GEMINI_ONLY,
    });
    const text = acceptModelText(raw, facts);
    const latencyMs = Date.now() - started;
    if (text) return { text, source: "ai", ai: { ok: true, latencyMs } };
    return {
      text: fallbackText(facts),
      source: "fallback",
      ai: { ok: false, latencyMs, error: "Check-in text failed validation" },
    };
  } catch (err) {
    return {
      text: fallbackText(facts),
      source: "fallback",
      ai: {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
        busy: err instanceof GeminiError,
      },
    };
  }
}

type StoredText = Pick<
  WeeklyCheckinDoc,
  "weekStart" | "headline" | "body" | "highlights" | "tip" | "generatedAt"
>;

export function toCheckinDTO(doc: StoredText): CheckinDTO {
  return {
    weekStart: doc.weekStart,
    headline: doc.headline,
    body: doc.body,
    highlights: (doc.highlights ?? []).slice(0, 3).map((h) => ({
      label: h.label,
      value: h.value,
      currency: h.currency,
      ...(typeof h.change === "number" ? { change: h.change } : {}),
      direction: h.direction,
    })),
    ...(doc.tip ? { tip: doc.tip } : {}),
    generatedAt: new Date(doc.generatedAt).toISOString(),
  };
}

function storedFacts(doc: WeeklyCheckinDoc): CheckinFacts | null {
  const f = doc.facts as Partial<CheckinFacts> | undefined;
  return f && typeof f.total === "number" && typeof f.currency === "string" && Array.isArray(f.top)
    ? (f as CheckinFacts)
    : null;
}

/** A check-in written from the fallback gets a few more chances at the model's words. */
async function maybeUpgrade(
  doc: WeeklyCheckinDoc,
  retryBudgetMs: number
): Promise<{ doc: WeeklyCheckinDoc; ai: AiCall | null }> {
  const facts = storedFacts(doc);
  const now = new Date();
  const attempts = doc.aiAttempts ?? 0;
  if (
    doc.source !== "fallback" ||
    !facts ||
    attempts >= AI_MAX_ATTEMPTS ||
    (doc.lastAttemptAt && now.getTime() - new Date(doc.lastAttemptAt).getTime() < AI_RETRY_AFTER_MS)
  ) {
    return { doc, ai: null };
  }
  // Claim the attempt first, so two loads at once ask the model once.
  const claim = await WeeklyCheckin.updateOne(
    { _id: doc._id, source: "fallback", aiAttempts: attempts },
    { $inc: { aiAttempts: 1 }, $set: { lastAttemptAt: now } }
  );
  if (claim.modifiedCount !== 1) return { doc, ai: null };

  const written = await writeText(facts, retryBudgetMs);
  if (written.source !== "ai") return { doc, ai: written.ai };
  const updated = await WeeklyCheckin.findOneAndUpdate(
    { _id: doc._id },
    {
      $set: {
        headline: written.text.headline,
        body: written.text.body,
        tip: written.text.tip ?? null,
        source: "ai",
        generatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  ).lean();
  return { doc: updated ?? doc, ai: written.ai };
}

// Home on two devices at once would otherwise ask the model twice.
const inflight = new Map<string, Promise<CheckinResult>>();

/**
 * Last week's check-in for this user, written on first ask and read back
 * after that. `today` is the user's local date (YYYY-MM-DD, already checked).
 * Null when last week had fewer than MIN_EXPENSES expenses; nothing is stored
 * then, so expenses added later still count.
 *
 * `ai: false` writes the fallback text without asking the model (the cron
 * does that once the model is busy); a later load upgrades it.
 */
export function ensureCheckin(
  auth: JWTPayload,
  today: string,
  opts: { ai: boolean; retryBudgetMs?: number }
): Promise<CheckinResult> {
  const weekStart = lastFullWeekStart(today);
  const key = `${auth.userId}:${weekStart}`;
  const running = inflight.get(key);
  if (running) return running.then((r) => ({ checkin: r.checkin, ai: null }));
  const job = load(auth, weekStart, opts).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function load(
  auth: JWTPayload,
  weekStart: string,
  opts: { ai: boolean; retryBudgetMs?: number }
): Promise<CheckinResult> {
  await connectDB();
  const userId = auth.userId;
  const budget = opts.retryBudgetMs ?? 8000;

  const existing = await WeeklyCheckin.findOne({ userId, weekStart }).lean();
  if (existing) {
    if (!opts.ai) return { checkin: toCheckinDTO(existing), ai: null };
    const { doc, ai } = await maybeUpgrade(existing, budget);
    return { checkin: toCheckinDTO(doc), ai };
  }

  const ranges = weekRanges(weekStart);
  const [last, before] = await Promise.all([
    weekTotals(auth, ranges.last.from, ranges.last.to),
    weekTotals(auth, ranges.before.from, ranges.before.to),
  ]);
  const facts = buildFacts(weekStart, last.currency, last.totals, before.totals);
  if (!facts) return { checkin: null, ai: null };

  const written = opts.ai
    ? await writeText(facts, budget)
    : { text: fallbackText(facts), source: "fallback" as const, ai: null };
  const now = new Date();
  const fresh = {
    userId,
    weekStart,
    currency: facts.currency,
    headline: written.text.headline,
    body: written.text.body,
    highlights: buildHighlights(facts),
    tip: written.text.tip ?? null,
    source: written.source,
    facts,
    aiAttempts: written.ai ? 1 : 0,
    lastAttemptAt: written.ai ? now : null,
    pushedAt: null,
    generatedAt: now,
  };

  // Insert only if nobody beat us to it; either way return what is stored.
  let saved: WeeklyCheckinDoc | null = null;
  try {
    saved = await WeeklyCheckin.findOneAndUpdate(
      { userId, weekStart },
      { $setOnInsert: fresh },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    ).lean();
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    saved = await WeeklyCheckin.findOne({ userId, weekStart }).lean();
  }
  return { checkin: toCheckinDTO(saved ?? fresh), ai: written.ai };
}
