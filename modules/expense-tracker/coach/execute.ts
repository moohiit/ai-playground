// Runs the planner's validated queries against the caller's own data.
//
// Scope is fixed here, never taken from the model: personal entries the user
// created, plus group entries in groups where they are still an active member.
// "How much did I spend" follows getSummary's "my share" rule — a personal
// entry counts in full, a group entry only for the user's split — and every
// figure is converted to the user's base currency the same way getSummary does.

import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import type { JWTPayload } from "@/lib/auth";
import { Budget, Expense, Goal, Group, RecurringRule, UserPrefs } from "../models";
import { DEFAULT_PREFS } from "../schemas";
import { convert } from "../rates";
import { getBudgets, getGroupBalances, getMyBalances, listGoals } from "../service";
import {
  dayLabel,
  isoDay,
  monthLabel,
  parseDay,
  weekStartOf,
  type CoachQuery,
} from "./dsl";
import { round2 } from "./format";
import { escapeRegex, matchByName } from "./names";
import type { ActionContext } from "./actions";
import type {
  BalancesResult,
  BudgetsResult,
  GoalsResult,
  QueryResult,
  RecurringResult,
  SpendBucket,
  SpendResult,
  TopResult,
} from "./types";

/** Rows read per spend/top query. Far above any real user's range; a guard, not a feature. */
const MAX_ROWS = 20_000;
const MAX_CATEGORICAL_BUCKETS = 10;
const MAX_TIME_BUCKETS: Record<string, number> = { month: 24, week: 16, day: 62 };

export type CoachGroup = {
  id: string;
  oid: mongoose.Types.ObjectId;
  name: string;
  currency: string;
  /** Multiply a stored group amount by this to get the user's base currency. */
  rateToBase: number;
  myName: string;
  activeMembers: number;
};

export type CoachDataContext = {
  auth: JWTPayload;
  base: string;
  weekStart: number;
  today: string;
  groups: CoachGroup[];
};

/**
 * Groups the user is an active member of, with each group's currency and its
 * rate into the user's base. Read-only: a group with no currency yet falls
 * back to its creator's base without writing it (getSummary fills it in).
 */
export async function loadCoachGroups(auth: JWTPayload, base: string): Promise<CoachGroup[]> {
  await connectDB();
  const groups = await Group.find({
    members: { $elemMatch: { userId: auth.userId, isActive: { $ne: false } } },
  })
    .select("name currency createdBy members")
    .lean();

  const missing = Array.from(new Set(groups.filter((g) => !g.currency).map((g) => g.createdBy)));
  const creatorBase = new Map<string, string>();
  if (missing.length) {
    const prefs = await UserPrefs.find({ userId: { $in: missing } }).select("userId baseCurrency").lean();
    for (const p of prefs) creatorBase.set(p.userId, p.baseCurrency);
  }

  const rates = new Map<string, number>();
  const rateFor = async (cur: string) => {
    if (cur === base) return 1;
    if (!rates.has(cur)) rates.set(cur, await convert(1, cur, base).catch(() => 1));
    return rates.get(cur)!;
  };

  const out: CoachGroup[] = [];
  for (const g of groups) {
    const currency = g.currency ?? creatorBase.get(g.createdBy) ?? DEFAULT_PREFS.baseCurrency;
    const me = g.members.find((m) => m.userId === auth.userId);
    out.push({
      id: g._id.toString(),
      oid: g._id,
      name: g.name,
      currency,
      rateToBase: await rateFor(currency),
      myName: me?.name || auth.name || "Me",
      // Same rule createExpense uses when it splits among "everyone".
      activeMembers: g.members.filter((m) => m.isActive).length,
    });
  }
  return out;
}

// ── spend / top ──────────────────────────────────────

type Row = {
  type: "personal" | "group";
  groupId: mongoose.Types.ObjectId | null;
  paidBy?: { id: string; name: string };
  amount: number;
  amountBase?: number | null;
  description: string;
  category: string;
  date: Date;
  splits?: { memberId: string; amount: number }[];
};

type Valued = { row: Row; value: number; group?: CoachGroup };

function dayStartUtc(s: string): Date {
  return parseDay(s);
}

function dayEndUtc(s: string): Date {
  const d = parseDay(s);
  return new Date(d.getTime() + 86_400_000 - 1);
}

/** Resolve the group filter. Undefined = no group named; [] = named but none matched. */
function groupsFor(q: CoachQuery, ctx: CoachDataContext): CoachGroup[] | undefined {
  if (!q.group) return undefined;
  return matchByName(ctx.groups, q.group, (g) => g.name);
}

function subjectOf(q: CoachQuery): string {
  return q.text ?? q.category ?? (q.direction === "income" ? "income" : "spending");
}

async function loadRows(
  q: CoachQuery,
  ctx: CoachDataContext,
  matched: CoachGroup[] | undefined
): Promise<{ rows: Valued[]; truncated: boolean }> {
  const uid = ctx.auth.userId;
  const and: Record<string, unknown>[] = [];

  if (matched) {
    and.push({ groupId: { $in: matched.map((g) => g.oid) } });
  } else {
    and.push({
      $or: [
        { createdBy: uid, type: "personal" },
        { groupId: { $in: ctx.groups.map((g) => g.oid) } },
      ],
    });
  }
  // Settle-up payments move money back; they are never spending.
  and.push({ isSettlement: { $ne: true } });

  if (q.direction === "income") {
    and.push({ direction: "income" });
  } else {
    and.push({ $or: [{ direction: "expense" }, { direction: { $exists: false } }, { direction: null }] });
  }
  if (q.measure === "mine") {
    and.push({ $or: [{ type: "personal", createdBy: uid }, { "splits.memberId": uid }] });
  }
  if (q.category) {
    and.push(
      q.category === "Miscellaneous" && q.direction === "expense"
        ? { category: { $in: ["Miscellaneous", "Other"] } }
        : { category: q.category }
    );
  }
  if (q.text) {
    const rx = new RegExp(escapeRegex(q.text), "i");
    and.push({ $or: [{ description: rx }, { "items.name": rx }, { category: rx }] });
  }
  if (q.person) {
    const rx = new RegExp(escapeRegex(q.person), "i");
    and.push({ type: "group", $or: [{ "paidBy.name": rx }, { "splitAmong.name": rx }, { "splits.name": rx }] });
  }
  if (q.from || q.to) {
    const date: Record<string, Date> = {};
    if (q.from) date.$gte = dayStartUtc(q.from);
    if (q.to) date.$lte = dayEndUtc(q.to);
    and.push({ date });
  }

  const docs = (await Expense.find({ $and: and })
    .select("type groupId paidBy amount amountBase description category date splits")
    .sort({ date: -1 })
    .limit(MAX_ROWS + 1)
    .lean()) as unknown as Row[];

  const byId = new Map(ctx.groups.map((g) => [g.id, g]));
  const rows: Valued[] = [];
  for (const row of docs.slice(0, MAX_ROWS)) {
    const group = row.type === "group" && row.groupId ? byId.get(row.groupId.toString()) : undefined;
    if (row.type === "group" && !group) continue; // not one of the user's groups
    const k = group ? group.rateToBase : 1;
    const baseAmt = (row.amountBase ?? row.amount) * k;
    const ratio = row.amount > 0 ? baseAmt / row.amount : 1;
    let value = baseAmt;
    if (q.measure === "mine" && row.type === "group") {
      const part = (row.splits ?? []).find((s) => s.memberId === ctx.auth.userId);
      value = part ? part.amount * ratio : 0;
    }
    if (q.measure === "mine" && value <= 0) continue;
    rows.push({ row, value, group });
  }
  return { rows, truncated: docs.length > MAX_ROWS };
}

function bucketKey(v: Valued, q: CoachQuery, ctx: CoachDataContext): { key: string; label: string } {
  const d = new Date(v.row.date);
  const thisYear = ctx.today.slice(0, 4);
  switch (q.groupBy) {
    case "category": {
      const c = v.row.category === "Other" && q.direction === "expense" ? "Miscellaneous" : v.row.category;
      return { key: c, label: c };
    }
    case "month": {
      const ym = isoDay(d).slice(0, 7);
      return { key: ym, label: monthLabel(ym) };
    }
    case "week": {
      const start = isoDay(weekStartOf(d, ctx.weekStart));
      return { key: start, label: `Week of ${dayLabel(start, start.startsWith(thisYear))}` };
    }
    case "day": {
      const day = isoDay(d);
      return { key: day, label: dayLabel(day, day.startsWith(thisYear)) };
    }
    case "merchant": {
      const label = v.row.description.replace(/\s+/g, " ").trim() || "(no description)";
      return { key: label.toLowerCase(), label };
    }
    case "group":
      return v.group ? { key: v.group.id, label: v.group.name } : { key: "personal", label: "Personal" };
    case "payer": {
      const mine = v.row.type === "personal" || v.row.paidBy?.id === ctx.auth.userId;
      return mine
        ? { key: "you", label: "You" }
        : { key: v.row.paidBy?.id ?? "?", label: v.row.paidBy?.name ?? "Someone" };
    }
    default:
      return { key: "all", label: "All" };
  }
}

async function runSpend(q: CoachQuery, ctx: CoachDataContext): Promise<SpendResult> {
  const matched = groupsFor(q, ctx);
  const base: SpendResult = {
    op: "spend",
    subject: subjectOf(q),
    range: q.rangeLabel,
    currency: ctx.base,
    measure: q.measure,
    direction: q.direction,
    groupBy: q.groupBy,
    total: 0,
    count: 0,
  };
  if (matched) base.groups = matched.map((g) => g.name);
  if (q.person) base.person = q.person;
  if (matched && matched.length === 0) {
    return { ...base, note: `No group of yours matches "${q.group}".` };
  }

  const { rows, truncated } = await loadRows(q, ctx, matched);
  let total = 0;
  for (const r of rows) total += r.value;
  const out: SpendResult = { ...base, total: round2(total), count: rows.length };
  if (truncated) out.truncated = true;
  if (q.groupBy === "none") return out;

  const map = new Map<string, SpendBucket & { key: string }>();
  for (const r of rows) {
    const { key, label } = bucketKey(r, q, ctx);
    const b = map.get(key) ?? { key, label, total: 0, count: 0 };
    b.total += r.value;
    b.count += 1;
    map.set(key, b);
  }
  const buckets = Array.from(map.values());
  let kept: typeof buckets;
  if (q.groupBy in MAX_TIME_BUCKETS) {
    buckets.sort((a, b) => a.key.localeCompare(b.key));
    kept = buckets.slice(-MAX_TIME_BUCKETS[q.groupBy]);
  } else {
    buckets.sort((a, b) => b.total - a.total);
    kept = buckets.slice(0, MAX_CATEGORICAL_BUCKETS);
  }
  const dropped = buckets.filter((b) => !kept.includes(b));
  out.buckets = kept.map((b) => ({ label: b.label, total: round2(b.total), count: b.count }));
  if (dropped.length) {
    out.others = {
      total: round2(dropped.reduce((s, b) => s + b.total, 0)),
      count: dropped.reduce((s, b) => s + b.count, 0),
      buckets: dropped.length,
    };
  }
  return out;
}

async function runTop(q: CoachQuery, ctx: CoachDataContext): Promise<TopResult> {
  const matched = groupsFor(q, ctx);
  const base: TopResult = {
    op: "top",
    subject: subjectOf(q),
    range: q.rangeLabel,
    currency: ctx.base,
    measure: q.measure,
    direction: q.direction,
    items: [],
  };
  if (matched) base.groups = matched.map((g) => g.name);
  if (matched && matched.length === 0) {
    return { ...base, note: `No group of yours matches "${q.group}".` };
  }
  const { rows } = await loadRows(q, ctx, matched);
  rows.sort((a, b) => b.value - a.value);
  base.items = rows.slice(0, q.limit).map((r) => {
    const item: TopResult["items"][number] = {
      description: r.row.description,
      amount: round2(r.value),
      date: isoDay(new Date(r.row.date)),
      category: r.row.category,
    };
    if (r.group) item.group = r.group.name;
    return item;
  });
  return base;
}

// ── balances ─────────────────────────────────────────

async function runBalances(q: CoachQuery, ctx: CoachDataContext): Promise<BalancesResult> {
  const personRx = q.person ? new RegExp(escapeRegex(q.person), "i") : null;

  if (q.group) {
    const matched = matchByName(ctx.groups, q.group, (g) => g.name);
    if (matched.length === 0) {
      return {
        op: "balances",
        currency: ctx.base,
        owedToYou: 0,
        youOwe: 0,
        net: 0,
        people: [],
        note: `No group of yours matches "${q.group}".`,
      };
    }
    const g = matched[0];
    const { settlements, currency } = await getGroupBalances(g.id, ctx.auth);
    const me = ctx.auth.userId;
    const who = (p: { id: string; name: string }) => (p.id === me ? "You" : p.name);
    let transfers = settlements.map((s) => ({ from: who(s.from), to: who(s.to), amount: round2(s.amount) }));
    if (personRx) transfers = transfers.filter((t) => personRx.test(t.from) || personRx.test(t.to));
    const people = new Map<string, number>();
    let owedToYou = 0;
    let youOwe = 0;
    for (const s of settlements) {
      if (s.to.id === me) {
        owedToYou += s.amount;
        people.set(s.from.name, (people.get(s.from.name) ?? 0) + s.amount);
      } else if (s.from.id === me) {
        youOwe += s.amount;
        people.set(s.to.name, (people.get(s.to.name) ?? 0) - s.amount);
      }
    }
    const result: BalancesResult = {
      op: "balances",
      currency,
      group: g.name,
      owedToYou: round2(owedToYou),
      youOwe: round2(youOwe),
      net: round2(owedToYou - youOwe),
      people: Array.from(people, ([name, net]) => ({ name, net: round2(net) }))
        .filter((p) => !personRx || personRx.test(p.name))
        .sort((a, b) => Math.abs(b.net) - Math.abs(a.net)),
      transfers: transfers.sort((a, b) => b.amount - a.amount),
    };
    if (matched.length > 1) {
      result.note = `"${q.group}" also matches ${matched.slice(1).map((m) => m.name).join(", ")}; showing ${g.name}.`;
    }
    return result;
  }

  const all = await getMyBalances(ctx.auth);
  const people = all.byPerson
    .map((p) => ({ name: p.name, net: round2(p.net) }))
    .filter((p) => !personRx || personRx.test(p.name));
  return {
    op: "balances",
    currency: ctx.base,
    owedToYou: all.owedToMe,
    youOwe: all.iOwe,
    net: all.net,
    people,
    byGroup: all.byGroup.map((g) => ({ group: g.groupName, net: g.net })),
    ...(personRx && people.length === 0 ? { note: `No open balance with anyone called "${q.person}".` } : {}),
  };
}

// ── budgets / goals / recurring ─────────────────────

async function runBudgets(q: CoachQuery, ctx: CoachDataContext): Promise<BudgetsResult> {
  const res = await getBudgets(q.month, ctx.auth);
  return {
    op: "budgets",
    month: res.month,
    currency: ctx.base,
    totalSpent: res.totalSpent,
    items: res.budgets.map((b) => ({
      name: b.scope === "overall" ? "Overall" : b.category ?? "Category",
      limit: b.limit,
      spent: b.spent,
      remaining: b.remaining,
      pct: Math.round(b.pct * 100),
      status: b.status,
    })),
    ...(res.budgets.length === 0 ? { note: "No budgets are set." } : {}),
  };
}

async function runGoals(_q: CoachQuery, ctx: CoachDataContext): Promise<GoalsResult> {
  const goals = await listGoals(ctx.auth);
  return {
    op: "goals",
    currency: ctx.base,
    items: goals.map((g) => ({
      name: g.name,
      target: g.target,
      saved: g.saved,
      remaining: g.remaining,
      pct: Math.round(g.pct * 100),
      deadline: g.deadline,
      monthlyNeeded: g.monthlyNeeded,
      complete: g.complete,
    })),
    ...(goals.length === 0 ? { note: "No savings goals yet." } : {}),
  };
}

async function runRecurring(_q: CoachQuery, ctx: CoachDataContext): Promise<RecurringResult> {
  await connectDB();
  // Read directly rather than via getRecurring, which posts due bills as a side effect.
  const rules = await RecurringRule.find({ userId: ctx.auth.userId }).sort({ nextRunAt: 1 }).lean();
  const groupName = new Map(ctx.groups.map((g) => [g.id, g.name]));
  const rates = new Map<string, number>();
  let monthlyTotal = 0;
  const items: RecurringResult["items"] = [];
  for (const r of rules) {
    const t = r.template;
    const cur = t.currency || ctx.base;
    if (!rates.has(cur)) {
      rates.set(cur, cur === ctx.base ? 1 : await convert(1, cur, ctx.base).catch(() => 1));
    }
    const amount = round2(t.amount * rates.get(cur)!);
    const ended = r.endDate ? new Date(r.endDate) < parseDay(ctx.today) : false;
    const active = r.active !== false && !ended;
    const item: RecurringResult["items"][number] = {
      description: t.description,
      amount,
      cadence: r.cadence,
      nextDate: isoDay(new Date(r.nextRunAt)),
      active,
      direction: t.direction ?? "expense",
      category: t.category,
    };
    if (cur !== ctx.base) item.original = { amount: t.amount, currency: cur };
    if (t.groupId) item.group = groupName.get(t.groupId.toString()) ?? "a group";
    items.push(item);
    if (active && item.direction === "expense") {
      monthlyTotal += r.cadence === "weekly" ? (amount * 52) / 12 : r.cadence === "yearly" ? amount / 12 : amount;
    }
  }
  items.sort((a, b) => Number(b.active) - Number(a.active) || a.nextDate.localeCompare(b.nextDate));
  return {
    op: "recurring",
    currency: ctx.base,
    items,
    monthlyTotal: round2(monthlyTotal),
    ...(rules.length === 0 ? { note: "No recurring bills set up." } : {}),
  };
}

export async function runQuery(q: CoachQuery, ctx: CoachDataContext): Promise<QueryResult> {
  await connectDB();
  switch (q.op) {
    case "spend":
      return runSpend(q, ctx);
    case "top":
      return runTop(q, ctx);
    case "balances":
      return runBalances(q, ctx);
    case "budgets":
      return runBudgets(q, ctx);
    case "goals":
      return runGoals(q, ctx);
    case "recurring":
      return runRecurring(q, ctx);
  }
}

/** What actions.ts needs to pick the right request: the user's existing records. */
export async function loadActionContext(ctx: CoachDataContext): Promise<ActionContext> {
  await connectDB();
  const uid = ctx.auth.userId;
  const [budgets, goals, rules] = await Promise.all([
    Budget.find({ userId: uid }).select("scope category amount").lean(),
    Goal.find({ userId: uid, archived: false }).select("name target deadline").lean(),
    RecurringRule.find({ userId: uid }).select("template cadence").lean(),
  ]);
  return {
    today: ctx.today,
    base: ctx.base,
    user: { id: uid, name: ctx.auth.name || "Me" },
    budgets: budgets.map((b) => ({
      id: b._id.toString(),
      scope: b.scope,
      category: b.category,
      amount: b.amount,
    })),
    goals: goals.map((g) => ({
      id: g._id.toString(),
      name: g.name,
      target: g.target,
      deadline: g.deadline ? isoDay(new Date(g.deadline)) : null,
    })),
    recurring: rules
      // Group rules are edited from the group; only offer to update personal ones.
      .filter((r) => !r.template.groupId)
      .map((r) => ({
        id: r._id.toString(),
        description: r.template.description,
        amount: r.template.amount,
        cadence: r.cadence,
        category: r.template.category,
      })),
    groups: ctx.groups.map((g) => ({
      id: g.id,
      name: g.name,
      currency: g.currency,
      myName: g.myName,
      activeMembers: g.activeMembers,
    })),
  };
}
