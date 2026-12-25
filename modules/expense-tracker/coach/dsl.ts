// The coach's query language: a small, fixed set of read-only questions the
// planner model may ask about the user's data. The model only ever chooses
// from these shapes; the server validates them here and runs them itself
// (execute.ts), always scoped to the caller. Pure — no DB, no LLM.

import { z } from "zod";
import { SchemaType, type Schema } from "@google/generative-ai";
import { CATEGORIES, INCOME_CATEGORIES } from "../schemas";

export const MAX_QUERIES = 4;
export const MAX_FOLLOWUPS = 3;
export const MAX_ACTIONS = 2;

export const QUERY_OPS = ["spend", "top", "balances", "budgets", "goals", "recurring"] as const;
export const PERIODS = [
  "this_month",
  "last_month",
  "this_week",
  "last_week",
  "last_7_days",
  "last_30_days",
  "last_90_days",
  "this_year",
  "last_year",
  "all_time",
  "custom",
] as const;
export const GROUP_BY = [
  "none",
  "category",
  "month",
  "week",
  "day",
  "merchant",
  "group",
  "payer",
] as const;
export const MEASURES = ["mine", "total"] as const;
export const ACTION_KINDS = ["set_budget", "create_goal", "add_recurring", "add_expense"] as const;
export const CADENCES = ["weekly", "monthly", "yearly"] as const;

export type QueryOp = (typeof QUERY_OPS)[number];
export type Period = (typeof PERIODS)[number];
export type GroupBy = (typeof GROUP_BY)[number];
export type Measure = (typeof MEASURES)[number];
export type ActionKind = (typeof ACTION_KINDS)[number];

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A day from the model: "2026-11-30" or a datetime like "2026-11-30T23:59:59Z". */
const dayField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().slice(0, 10) : v),
  z.string().regex(ISO_DAY)
);
/** A month from the model: "2026-11", or the month of a day it sent instead. */
const monthField = z.preprocess(
  (v) => (typeof v === "string" && /^\d{4}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 7) : v),
  z.string().regex(ISO_MONTH)
);

/** A field the model got wrong is dropped, not fatal: the rest of the query still runs. */
const soft = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);
const shortText = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(max));

const rawQuerySchema = z.object({
  op: z.enum(QUERY_OPS),
  period: soft(z.enum(PERIODS)),
  from: soft(dayField),
  to: soft(dayField),
  category: soft(shortText(40)),
  text: soft(shortText(60)),
  group: soft(shortText(60)),
  person: soft(shortText(60)),
  direction: soft(z.enum(["expense", "income"])),
  groupBy: soft(z.enum(GROUP_BY)),
  measure: soft(z.enum(MEASURES)),
  limit: soft(
    z.coerce
      .number()
      .finite()
      .transform((n) => Math.max(1, Math.min(10, Math.round(n))))
  ),
  month: soft(monthField),
});

export type CoachQuery = {
  op: QueryOp;
  period: Period;
  /** Inclusive YYYY-MM-DD bounds, resolved from `period`; null = open-ended. */
  from: string | null;
  to: string | null;
  /** Human label for the range, e.g. "in Nov 2026", "this month", "all time". */
  rangeLabel: string;
  category?: string;
  text?: string;
  group?: string;
  person?: string;
  direction: "expense" | "income";
  groupBy: GroupBy;
  measure: Measure;
  limit: number;
  month?: string;
};

const EXPENSE_CATS = CATEGORIES as readonly string[];
const INCOME_CATS = INCOME_CATEGORIES as readonly string[];

/**
 * Map what the model wrote onto a real category. Exact (case-insensitive)
 * first, then a unique partial match. Null when nothing fits — the caller then
 * searches for the word as text instead (the text filter also matches category).
 */
export function matchCategory(raw: string, direction: "expense" | "income"): string | null {
  const list = direction === "income" ? INCOME_CATS : EXPENSE_CATS;
  const want = raw.trim().toLowerCase();
  if (!want) return null;
  const exact = list.find((c) => c.toLowerCase() === want);
  if (exact) return exact;
  if (direction === "expense" && want === "other") return "Miscellaneous";
  const partial = list.filter(
    (c) => c.toLowerCase().includes(want) || want.includes(c.toLowerCase())
  );
  if (partial.length === 1) return partial[0];
  // "Food" → "Food & Groceries": the first word of a category is its name.
  const byLead = list.filter((c) => c.toLowerCase().split(/[\s&,]+/)[0] === want);
  return byLead.length === 1 ? byLead[0] : null;
}

// ── Dates ─────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function utc(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d));
}

export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return utc(y, m - 1, d);
}

/** "2026-11-03" → "3 Nov 2026" (year dropped when `omitYear`). */
export function dayLabel(s: string, omitYear = false): string {
  const d = parseDay(s);
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return omitYear ? base : `${base} ${d.getUTCFullYear()}`;
}

/** "2026-11" → "Nov 2026". */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** First day of the week containing `d`, for weekStart 0 (Sun) or 1 (Mon). */
export function weekStartOf(d: Date, weekStart: number): Date {
  const back = (d.getUTCDay() - weekStart + 7) % 7;
  return utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back);
}

function lastDayOfMonth(y: number, m: number): Date {
  return utc(y, m + 1, 0);
}

/** "2026-11" → its first and last day. */
export function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  return { from: isoDay(utc(y, m - 1, 1)), to: isoDay(lastDayOfMonth(y, m - 1)) };
}

function customLabel(from: string | null, to: string | null): string {
  if (from && to) {
    const f = parseDay(from);
    const t = parseDay(to);
    // A whole calendar month reads as "in Nov 2026".
    if (
      f.getUTCDate() === 1 &&
      f.getUTCFullYear() === t.getUTCFullYear() &&
      f.getUTCMonth() === t.getUTCMonth() &&
      t.getUTCDate() === lastDayOfMonth(t.getUTCFullYear(), t.getUTCMonth()).getUTCDate()
    ) {
      return `in ${MONTHS[f.getUTCMonth()]} ${f.getUTCFullYear()}`;
    }
    if (from === to) return `on ${dayLabel(from)}`;
    return `from ${dayLabel(from)} to ${dayLabel(to)}`;
  }
  if (from) return `since ${dayLabel(from)}`;
  if (to) return `up to ${dayLabel(to)}`;
  return "all time";
}

/** The client's local date, trusted only within two days of the server's (UTC) date. */
export function resolveToday(clientToday: string | undefined, now = new Date()): string {
  const server = isoDay(now);
  if (!clientToday || !ISO_DAY.test(clientToday)) return server;
  const t = parseDay(clientToday);
  // Rejects dates like 2026-02-31 that Date.UTC would roll into March.
  if (isoDay(t) !== clientToday) return server;
  return Math.abs(t.getTime() - parseDay(server).getTime()) <= 2 * 86_400_000 ? clientToday : server;
}

/** Resolve a period against `today` (YYYY-MM-DD) into inclusive day bounds. */
export function resolveRange(
  period: Period,
  today: string,
  weekStart: number,
  custom?: { from?: string; to?: string }
): { from: string | null; to: string | null; label: string } {
  const t = parseDay(today);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  const days = (n: number) => isoDay(utc(y, m, t.getUTCDate() - n));
  switch (period) {
    case "this_month":
      return { from: isoDay(utc(y, m, 1)), to: today, label: "this month" };
    case "last_month":
      return {
        from: isoDay(utc(y, m - 1, 1)),
        to: isoDay(lastDayOfMonth(y, m - 1)),
        label: `in ${monthLabel(isoDay(utc(y, m - 1, 1)).slice(0, 7))}`,
      };
    case "this_week":
      return { from: isoDay(weekStartOf(t, weekStart)), to: today, label: "this week" };
    case "last_week": {
      const start = weekStartOf(t, weekStart);
      const prev = utc(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - 7);
      const end = utc(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - 1);
      return { from: isoDay(prev), to: isoDay(end), label: "last week" };
    }
    case "last_7_days":
      return { from: days(6), to: today, label: "in the last 7 days" };
    case "last_30_days":
      return { from: days(29), to: today, label: "in the last 30 days" };
    case "last_90_days":
      return { from: days(89), to: today, label: "in the last 90 days" };
    case "this_year":
      return { from: `${y}-01-01`, to: today, label: `in ${y}` };
    case "last_year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `in ${y - 1}` };
    case "custom": {
      let from = custom?.from ?? null;
      let to = custom?.to ?? null;
      if (from && to && from > to) [from, to] = [to, from];
      if (!from && !to) return { from: null, to: null, label: "all time" };
      return { from, to, label: customLabel(from, to) };
    }
    case "all_time":
    default:
      return { from: null, to: null, label: "all time" };
  }
}

/**
 * Validate the planner's queries. Invalid ones are dropped (not the whole
 * plan); at most MAX_QUERIES survive. Defaults are applied so the executor
 * never has to guess.
 */
export function normalizeQueries(
  raw: unknown,
  ctx: { today: string; weekStart: number }
): CoachQuery[] {
  if (!Array.isArray(raw)) return [];
  const out: CoachQuery[] = [];
  for (const item of raw) {
    if (out.length >= MAX_QUERIES) break;
    const parsed = rawQuerySchema.safeParse(item);
    if (!parsed.success) continue;
    const q = parsed.data;
    const direction = q.direction ?? "expense";

    // A named month arrives as `month`; explicit days win over it.
    const monthRange =
      q.month && q.op !== "budgets" && !q.from && !q.to ? monthBounds(q.month) : null;
    const custom = monthRange ?? { from: q.from, to: q.to };
    const hasCustom = Boolean(custom.from || custom.to);
    const period: Period =
      q.period && !(q.period === "all_time" && hasCustom)
        ? q.period
        : hasCustom
          ? "custom"
          : "all_time";
    const range = resolveRange(period, ctx.today, ctx.weekStart, custom);

    let category: string | undefined;
    let text = q.text;
    if (q.category) {
      const hit = matchCategory(q.category, direction);
      if (hit) category = hit;
      // Unknown category: search for the word instead (text also matches category).
      else if (!text) text = q.category;
    }

    out.push({
      op: q.op,
      period,
      from: range.from,
      to: range.to,
      rangeLabel: range.label,
      category,
      text,
      group: q.group,
      person: q.person,
      direction,
      groupBy: q.op === "spend" ? q.groupBy ?? "none" : "none",
      // Income is always personal and wholly the user's, so "mine" covers it.
      measure: q.measure ?? "mine",
      limit: q.limit ?? 5,
      month: q.month,
    });
  }
  return out;
}

/** A short "what I'm doing" line for the client while a query runs. */
export function statusFor(q: CoachQuery): string {
  const subject = q.text ?? q.category;
  const inGroup = q.group ? ` in ${q.group}` : "";
  const range = q.rangeLabel === "all time" ? "" : ` ${q.rangeLabel}`;
  const income = q.direction === "income";
  switch (q.op) {
    case "spend": {
      const what = subject ?? (income ? "your income" : "your spending");
      const by =
        q.groupBy === "none" ? "" : ` by ${q.groupBy === "payer" ? "who paid" : q.groupBy}`;
      return `Checking ${what}${inGroup}${range}${by}`;
    }
    case "top":
      return `Finding your biggest ${subject ? `${subject} ` : ""}${income ? "income" : "expenses"}${inGroup}${range}`;
    case "balances":
      if (q.group) return `Checking balances in ${q.group}`;
      if (q.person) return `Checking what you and ${q.person} owe`;
      return "Checking who owes whom";
    case "budgets":
      return "Checking your budgets";
    case "goals":
      return "Checking your savings goals";
    case "recurring":
      return "Checking your recurring bills";
  }
}

// ── Planner output ────────────────────────────────────

/** What the planner may propose doing. Raw: validated and resolved in actions.ts. */
export type ActionProposal = {
  kind: ActionKind;
  category?: string;
  amount?: number;
  amountChange?: number;
  name?: string;
  target?: number;
  deadline?: string;
  description?: string;
  cadence?: (typeof CADENCES)[number];
  startDate?: string;
  date?: string;
  direction?: "expense" | "income";
  group?: string;
  currency?: string;
};

const rawActionSchema = z.object({
  kind: z.enum(ACTION_KINDS),
  category: soft(shortText(40)),
  amount: soft(z.number().finite()),
  amountChange: soft(z.number().finite()),
  name: soft(shortText(80)),
  target: soft(z.number().finite()),
  deadline: soft(dayField),
  description: soft(shortText(200)),
  cadence: soft(z.enum(CADENCES)),
  startDate: soft(dayField),
  date: soft(dayField),
  direction: soft(z.enum(["expense", "income"])),
  group: soft(shortText(60)),
  currency: soft(z.string().regex(/^[A-Za-z]{3}$/).transform((s) => s.toUpperCase())),
});

export function normalizeActionProposals(raw: unknown): ActionProposal[] {
  if (!Array.isArray(raw)) return [];
  const out: ActionProposal[] = [];
  for (const item of raw) {
    if (out.length >= MAX_ACTIONS) break;
    const parsed = rawActionSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export function normalizeFollowups(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const s = item.replace(/\s+/g, " ").trim();
    if (s.length < 3 || s.length > 90) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= MAX_FOLLOWUPS) break;
  }
  return out;
}

export type CoachPlan = {
  queries: CoachQuery[];
  actions: ActionProposal[];
  followups: string[];
};

export function normalizePlan(
  raw: unknown,
  ctx: { today: string; weekStart: number }
): CoachPlan {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    queries: normalizeQueries(obj.queries, ctx),
    actions: normalizeActionProposals(obj.actions),
    followups: normalizeFollowups(obj.followups),
  };
}

// ── Gemini response schema for the planner ───────────

const str = (description: string): Schema => ({ type: SchemaType.STRING, description });
const strEnum = (values: readonly string[], description: string): Schema => ({
  type: SchemaType.STRING,
  format: "enum",
  enum: [...values],
  description,
});
const num = (description: string): Schema => ({ type: SchemaType.NUMBER, description });

export const geminiCoachPlanSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    queries: {
      type: SchemaType.ARRAY,
      maxItems: MAX_QUERIES,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          op: strEnum(QUERY_OPS, "Which data to read"),
          period: strEnum(
            PERIODS,
            "Date range. custom = a named month (set month) or specific dates (set from and to)"
          ),
          from: str("First day YYYY-MM-DD, with period custom"),
          to: str("Last day YYYY-MM-DD, with period custom"),
          category: str("Exact category name from the list, if the user named one"),
          text: str("Merchant or description words to match, e.g. Swiggy"),
          group: str("Group name, if the user named a group"),
          person: str("Person's name, if the user named someone"),
          direction: strEnum(["expense", "income"], "expense unless the user asks about income"),
          groupBy: strEnum(GROUP_BY, "Breakdown for spend queries"),
          measure: strEnum(MEASURES, "mine = the user's own share (default); total = whole group bill"),
          limit: { type: SchemaType.INTEGER, description: "How many rows for top, 1-10" },
          month: str("YYYY-MM: the named month for period custom, or the budget month"),
        },
        required: ["op", "period"],
      },
    },
    actions: {
      type: SchemaType.ARRAY,
      maxItems: MAX_ACTIONS,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          kind: strEnum(ACTION_KINDS, "What to prepare"),
          category: str("Category name, or overall for an overall budget"),
          amount: num("The money amount: the new monthly budget limit, the expense, or the bill"),
          amountChange: num("Budget change when the user says raise/cut by X (negative to cut)"),
          name: str("Goal name"),
          target: num("Savings goal target (create_goal only)"),
          deadline: str("Goal deadline YYYY-MM-DD"),
          description: str("Short label for an expense or bill"),
          cadence: strEnum(CADENCES, "How often a recurring bill repeats"),
          startDate: str("YYYY-MM-DD of the next recurring bill"),
          date: str("YYYY-MM-DD of an expense"),
          direction: strEnum(["expense", "income"], "expense unless money came in"),
          group: str("Group name for a shared expense"),
          currency: str("3-letter code only if the user named a non-base currency"),
        },
        required: ["kind"],
      },
    },
    followups: {
      type: SchemaType.ARRAY,
      maxItems: MAX_FOLLOWUPS,
      items: str("A short next question the user might ask, under 60 characters"),
    },
  },
  required: ["queries", "actions", "followups"],
};
