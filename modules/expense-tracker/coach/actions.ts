// Turns the planner's action proposals into requests the client can send
// after the user taps Confirm. The server never runs them. Each body is
// checked against the same zod schema its route uses, the request targets the
// right record (PATCH an existing budget rather than POST a duplicate), and the
// path must match a fixed allowlist. Pure: the caller supplies the context.

import { randomBytes } from "crypto";
import {
  createBudgetSchema,
  createExpenseSchema,
  createGoalSchema,
  createRecurringSchema,
  updateBudgetSchema,
  updateGoalSchema,
  updateRecurringSchema,
} from "../schemas";
import { isSupportedCurrency } from "../currencies";
import { goalProgress } from "../goal";
import { dayLabel, matchCategory, parseDay, type ActionProposal } from "./dsl";
import { money, plural, round2 } from "./format";
import { matchByName } from "./names";
import type { CoachAction } from "./types";

export const ACTION_PATH =
  /^\/api\/projects\/expense-tracker\/(budgets|goals|recurring|expenses)(\/[a-f0-9]{24})?$/;
const API = "/api/projects/expense-tracker";
const MAX_AMOUNT = 1_000_000_000;

export type ActionContext = {
  today: string;
  base: string;
  user: { id: string; name: string };
  budgets: { id: string; scope: "overall" | "category"; category: string | null; amount: number }[];
  goals: { id: string; name: string; target: number; deadline: string | null }[];
  recurring: { id: string; description: string; amount: number; cadence: string; category: string }[];
  groups: {
    id: string;
    name: string;
    currency: string;
    /** The user's own name inside this group (what a payer entry should say). */
    myName: string;
    activeMembers: number;
  }[];
};

export type BuiltActions = {
  actions: CoachAction[];
  /** Why a requested action could not be prepared, for the answer to explain. */
  problems: string[];
};

const OVERALL = new Set(["overall", "total", "all", "monthly", "everything", "overall budget"]);
const CADENCE_NOUN = { weekly: "week", monthly: "month", yearly: "year" } as const;

const validAmount = (n: number | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;

/**
 * The first usable figure. Models file the number under `amount` or `target`
 * interchangeably, and often fill the other with 0 rather than leaving it
 * out, so a zero means "not given", never "the answer".
 */
const firstFigure = (...ns: (number | undefined)[]): number | undefined => ns.find(validAmount);

/**
 * Money figures the user typed: "5,000", "₹5000", "5k", "1.5 lakh". Used only
 * when the planner dropped the figure and the message has exactly one, so
 * there is nothing to guess between.
 */
export function figuresInMessage(message: string): number[] {
  const out: number[] = [];
  const rx = /(?<!\w)(?<!\d\.)(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?\s*(k|lakhs?|lacs?|crores?|cr)?(?![\w%])/gi;
  for (const m of message.matchAll(rx)) {
    const base = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
    const unit = (m[3] ?? "").toLowerCase();
    const scale = unit === "k" ? 1e3 : unit.startsWith("la") ? 1e5 : unit.startsWith("cr") ? 1e7 : 1;
    const n = base * scale;
    if (validAmount(n)) out.push(n);
  }
  return out;
}

function newId(): string {
  return randomBytes(6).toString("hex");
}

function finish(
  kind: CoachAction["kind"],
  title: string,
  lines: string[],
  method: "POST" | "PATCH",
  path: string,
  body: Record<string, unknown>,
  makeId: () => string
): CoachAction | string {
  if (!ACTION_PATH.test(path)) return `internal: path ${path} is not allowed`;
  return {
    id: makeId(),
    kind,
    title: title.slice(0, 80),
    lines: lines.filter(Boolean),
    request: { method, path, body },
    status: "pending",
  };
}

function firstIssue(err: { issues: { message: string }[] }): string {
  return err.issues[0]?.message ?? "invalid details";
}

function setBudget(p: ActionProposal, ctx: ActionContext, makeId: () => string): CoachAction | string {
  const raw = p.category?.trim();
  const overall = !raw || OVERALL.has(raw.toLowerCase());
  const category = overall ? null : matchCategory(raw!, "expense");
  if (!overall && !category) return `I couldn't tell which category "${raw}" is, so no budget was prepared.`;
  const name = overall ? "Overall" : category!;

  const existing = ctx.budgets.find((b) =>
    overall ? b.scope === "overall" : b.scope === "category" && b.category === category
  );
  // Models sometimes file the figure under `target`; for a budget it can only mean the limit.
  let amount = firstFigure(p.amount, p.target);
  if (amount === undefined && p.amountChange) {
    if (!existing) return `There is no ${name} budget yet to change by ${money(p.amountChange, ctx.base)}; tell me the full monthly amount instead.`;
    amount = existing.amount + p.amountChange;
  }
  if (!validAmount(amount)) return `The ${name} budget needs an amount above zero.`;
  amount = round2(amount);

  if (existing) {
    if (Math.abs(existing.amount - amount) < 0.005) {
      return `The ${name} budget is already ${money(amount, ctx.base)} a month.`;
    }
    const body = { amount };
    const ok = updateBudgetSchema.safeParse(body);
    if (!ok.success) return `Budget: ${firstIssue(ok.error)}`;
    return finish(
      "set_budget",
      `${amount > existing.amount ? "Raise" : "Lower"} ${name} budget`,
      [`${name} · monthly budget`, `${money(existing.amount, ctx.base)} → ${money(amount, ctx.base)} a month`],
      "PATCH",
      `${API}/budgets/${existing.id}`,
      body,
      makeId
    );
  }

  const body: Record<string, unknown> = overall
    ? { scope: "overall", amount, rollover: false }
    : { scope: "category", category, amount, rollover: false };
  const ok = createBudgetSchema.safeParse(body);
  if (!ok.success) return `Budget: ${firstIssue(ok.error)}`;
  return finish(
    "set_budget",
    `Set ${name} budget`,
    [`${name} · monthly budget`, `${money(amount, ctx.base)} a month`],
    "POST",
    `${API}/budgets`,
    body,
    makeId
  );
}

function createGoal(p: ActionProposal, ctx: ActionContext, makeId: () => string): CoachAction | string {
  const name = (p.name ?? p.description)?.slice(0, 80);
  if (!name) return "A savings goal needs a name.";
  const target = firstFigure(p.target, p.amount);
  if (!validAmount(target)) return `The goal "${name}" needs a target amount above zero.`;
  const deadline = p.deadline && p.deadline > ctx.today ? p.deadline : undefined;

  const lines = [`Target ${money(target, ctx.base)}`];
  if (deadline) {
    const plan = goalProgress(target, 0, parseDay(deadline), parseDay(ctx.today));
    lines.push(`By ${dayLabel(deadline)}`);
    if (plan.monthlyNeeded) lines.push(`About ${money(Math.ceil(plan.monthlyNeeded), ctx.base)} a month`);
  } else {
    lines.push("No deadline");
  }

  const existing = matchByName(ctx.goals, name, (g) => g.name).find(
    (g) => g.name.trim().toLowerCase() === name.trim().toLowerCase()
  );
  if (existing) {
    const body: Record<string, unknown> = { target: round2(target) };
    if (deadline) body.deadline = deadline;
    const ok = updateGoalSchema.safeParse(body);
    if (!ok.success) return `Goal: ${firstIssue(ok.error)}`;
    lines[0] = `Target ${money(existing.target, ctx.base)} → ${money(target, ctx.base)}`;
    return finish("create_goal", `Update goal: ${existing.name}`, lines, "PATCH", `${API}/goals/${existing.id}`, body, makeId);
  }

  const body: Record<string, unknown> = { name, target: round2(target) };
  if (deadline) body.deadline = deadline;
  const ok = createGoalSchema.safeParse(body);
  if (!ok.success) return `Goal: ${firstIssue(ok.error)}`;
  return finish("create_goal", `New goal: ${name}`, lines, "POST", `${API}/goals`, body, makeId);
}

function pickCategory(raw: string | undefined, direction: "expense" | "income"): string {
  const hit = raw ? matchCategory(raw, direction) : null;
  return hit ?? (direction === "income" ? "Other" : "Miscellaneous");
}

function pickCurrency(raw: string | undefined, home: string): string | undefined {
  return raw && raw !== home && isSupportedCurrency(raw) ? raw : undefined;
}

function addRecurring(p: ActionProposal, ctx: ActionContext, makeId: () => string): CoachAction | string {
  const description = (p.description ?? p.name)?.slice(0, 200);
  if (!description) return "A recurring bill needs a name, like Rent or Netflix.";
  const rawAmount = firstFigure(p.amount, p.target);
  if (!validAmount(rawAmount)) return `The recurring bill "${description}" needs an amount above zero.`;
  const amount = round2(rawAmount);
  const direction = p.direction ?? "expense";
  const category = pickCategory(p.category, direction);
  const cadence = p.cadence ?? "monthly";
  const startDate = p.startDate ?? ctx.today;
  const currency = pickCurrency(p.currency, ctx.base);
  const shown = currency ?? ctx.base;

  const lines = [
    `${money(amount, shown)} every ${CADENCE_NOUN[cadence]}`,
    `${category} · ${direction === "income" ? "income" : "expense"}`,
  ];

  const existing = ctx.recurring.find(
    (r) => r.description.trim().toLowerCase() === description.trim().toLowerCase()
  );
  if (existing) {
    const body: Record<string, unknown> = { amount, cadence, category };
    const ok = updateRecurringSchema.safeParse(body);
    if (!ok.success) return `Recurring: ${firstIssue(ok.error)}`;
    lines[0] = `${money(existing.amount, shown)} → ${money(amount, shown)} every ${CADENCE_NOUN[cadence]}`;
    return finish("add_recurring", `Update recurring: ${existing.description}`, lines, "PATCH", `${API}/recurring/${existing.id}`, body, makeId);
  }

  const body: Record<string, unknown> = {
    amount,
    category,
    description,
    direction,
    cadence,
    startDate,
    autoPost: false,
  };
  if (currency) body.currency = currency;
  const ok = createRecurringSchema.safeParse(body);
  if (!ok.success) return `Recurring: ${firstIssue(ok.error)}`;
  lines.push(`First due ${dayLabel(startDate)} · you confirm each one`);
  return finish("add_recurring", `Add recurring: ${description}`, lines, "POST", `${API}/recurring`, body, makeId);
}

function addExpense(p: ActionProposal, ctx: ActionContext, makeId: () => string): CoachAction | string {
  const direction = p.direction ?? "expense";
  const category = pickCategory(p.category, direction);
  const description = (p.description ?? p.name ?? category).slice(0, 500);
  const rawAmount = firstFigure(p.amount, p.target);
  if (!validAmount(rawAmount)) return `"${description}" needs an amount above zero.`;
  const amount = round2(rawAmount);
  const date = p.date ?? ctx.today;
  const noun = direction === "income" ? "income" : "expense";

  if (p.group) {
    if (direction === "income") return "Income can only be logged as a personal entry, not in a group.";
    const matches = matchByName(ctx.groups, p.group, (g) => g.name);
    if (matches.length === 0) return `I couldn't find a group called "${p.group}", so nothing was prepared.`;
    if (matches.length > 1) {
      return `"${p.group}" matches more than one group (${matches.map((g) => g.name).join(", ")}); say which one.`;
    }
    const g = matches[0];
    const currency = pickCurrency(p.currency, g.currency);
    const body: Record<string, unknown> = {
      type: "group",
      direction: "expense",
      groupId: g.id,
      paidBy: { id: ctx.user.id, name: g.myName },
      amount,
      description,
      category,
      date,
    };
    if (currency) body.currency = currency;
    const ok = createExpenseSchema.safeParse(body);
    if (!ok.success) return `Expense: ${firstIssue(ok.error)}`;
    return finish(
      "add_expense",
      `Add to ${g.name}: ${description}`,
      [
        `${money(amount, currency ?? g.currency)} · ${category}`,
        `${dayLabel(date)} · you paid`,
        `Split equally among ${plural(g.activeMembers, "member")}`,
      ],
      "POST",
      `${API}/expenses`,
      body,
      makeId
    );
  }

  const currency = pickCurrency(p.currency, ctx.base);
  const body: Record<string, unknown> = {
    type: "personal",
    direction,
    paidBy: { id: ctx.user.id, name: ctx.user.name },
    amount,
    description,
    category,
    date,
  };
  if (currency) body.currency = currency;
  const ok = createExpenseSchema.safeParse(body);
  if (!ok.success) return `Expense: ${firstIssue(ok.error)}`;
  return finish(
    "add_expense",
    `Log ${noun}: ${description}`,
    [`${money(amount, currency ?? ctx.base)} · ${category}`, `${dayLabel(date)} · personal ${noun}`],
    "POST",
    `${API}/expenses`,
    body,
    makeId
  );
}

export function buildActions(
  proposals: ActionProposal[],
  ctx: ActionContext,
  makeId: () => string = newId,
  /** The user's own words, to recover a figure the planner left out. */
  message?: string
): BuiltActions {
  const actions: CoachAction[] = [];
  const problems: string[] = [];
  const typed = message ? figuresInMessage(message) : [];
  for (const proposal of proposals) {
    const missing =
      firstFigure(proposal.amount, proposal.target) === undefined && !proposal.amountChange;
    const p =
      missing && typed.length === 1 && proposals.length === 1
        ? { ...proposal, amount: typed[0] }
        : proposal;
    const built =
      p.kind === "set_budget"
        ? setBudget(p, ctx, makeId)
        : p.kind === "create_goal"
          ? createGoal(p, ctx, makeId)
          : p.kind === "add_recurring"
            ? addRecurring(p, ctx, makeId)
            : addExpense(p, ctx, makeId);
    if (typeof built === "string") {
      if (!built.startsWith("internal:")) problems.push(built);
    } else {
      actions.push(built);
    }
  }
  return { actions, problems };
}
