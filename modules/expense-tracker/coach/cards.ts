// Cards are built here, deterministically, from the executed query results —
// never from model output — so every number on a card is a real figure.

import { dayLabel, monthLabel } from "./dsl";
import { capitalize, money, plural } from "./format";
import type {
  BalancesResult,
  BudgetsResult,
  CoachCard,
  GoalsResult,
  QueryResult,
  RecurringResult,
  SpendResult,
  TopResult,
} from "./types";

export const MAX_CARDS = 3;
const MAX_BARS = 6;
const MAX_LIST = 5;

const TIME_DIMS = new Set(["month", "week", "day"]);
const DIM_LABEL: Record<string, string> = {
  category: "category",
  month: "month",
  week: "week",
  day: "day",
  merchant: "merchant",
  group: "group",
  payer: "who paid",
};

function rangeSuffix(range: string): string {
  return range === "all time" ? " · all time" : ` ${range}`;
}

/** "Spent on Swiggy", "Income", "Spent in Goa trip with Rahul". */
function spendHeadline(r: SpendResult | TopResult): string {
  const named = r.subject !== "spending" && r.subject !== "income";
  const what =
    r.direction === "income"
      ? named
        ? `${r.subject} income`
        : "Income"
      : named
        ? `Spent on ${r.subject}`
        : "Spent";
  const inGroup = r.groups?.length ? ` in ${r.groups.join(", ")}` : "";
  const withPerson = r.op === "spend" && r.person ? ` with ${r.person}` : "";
  return `${what}${inGroup}${withPerson}`;
}

function spendCard(r: SpendResult): CoachCard | null {
  if (r.groupBy === "none" || !r.buckets) {
    const parts = [plural(r.count, "transaction")];
    if (r.measure === "total" && r.direction === "expense") parts.push("whole bills");
    return {
      kind: "stat",
      label: `${spendHeadline(r)}${rangeSuffix(r.range)}`,
      value: r.total,
      currency: r.currency,
      sub: parts.join(" · "),
    };
  }
  if (r.buckets.length === 0) return null;
  const rows = TIME_DIMS.has(r.groupBy)
    ? r.buckets.slice(-MAX_BARS)
    : r.buckets.slice(0, MAX_BARS);
  return {
    kind: "bars",
    title: `${spendHeadline(r)} by ${DIM_LABEL[r.groupBy] ?? r.groupBy}${rangeSuffix(r.range)}`,
    currency: r.currency,
    items: rows.map((b) => ({ label: b.label, value: b.total })),
  };
}

function topCard(r: TopResult, thisYear: number): CoachCard | null {
  if (r.items.length === 0) return null;
  const named = r.subject !== "spending" && r.subject !== "income";
  const noun = r.direction === "income" ? "income" : "expenses";
  return {
    kind: "list",
    title: `Biggest ${named ? `${r.subject} ` : ""}${noun}${rangeSuffix(r.range)}`,
    currency: r.currency,
    items: r.items.slice(0, MAX_LIST).map((it) => ({
      label: it.description,
      value: it.amount,
      sub: [
        dayLabel(it.date, it.date.startsWith(String(thisYear))),
        it.category,
        it.group,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  };
}

function balancesCard(r: BalancesResult): CoachCard {
  if (r.group) {
    const transfers = r.transfers ?? [];
    if (transfers.length === 0) {
      return {
        kind: "stat",
        label: `Balances in ${r.group}`,
        value: 0,
        currency: r.currency,
        sub: "Everyone is settled up",
      };
    }
    return {
      kind: "list",
      title: `Settle up in ${r.group}`,
      currency: r.currency,
      items: transfers.slice(0, MAX_LIST).map((t) => ({
        label: `${t.from} → ${t.to}`,
        value: t.amount,
      })),
    };
  }
  if (r.people.length === 0) {
    return {
      kind: "stat",
      label: "Balances",
      value: 0,
      currency: r.currency,
      sub: "You're all settled up",
    };
  }
  return {
    kind: "list",
    title: "Who owes whom",
    currency: r.currency,
    items: r.people.slice(0, MAX_LIST).map((p) => ({
      label: p.name,
      value: Math.abs(p.net),
      sub: p.net > 0 ? "owes you" : "you owe",
    })),
  };
}

function budgetsCard(r: BudgetsResult): CoachCard | null {
  if (r.items.length === 0) return null;
  const rows = [...r.items].sort((a, b) => b.pct - a.pct).slice(0, MAX_LIST);
  return {
    kind: "list",
    title: `Budgets · ${monthLabel(r.month)}`,
    currency: r.currency,
    items: rows.map((b) => ({
      label: b.name,
      value: b.spent,
      sub: `of ${money(b.limit, r.currency)} · ${b.pct}%${b.status === "over" ? " · over" : ""}`,
    })),
  };
}

function goalsCard(r: GoalsResult): CoachCard | null {
  if (r.items.length === 0) return null;
  return {
    kind: "list",
    title: "Savings goals",
    currency: r.currency,
    items: r.items.slice(0, MAX_LIST).map((g) => ({
      label: g.name,
      value: g.saved,
      sub: [
        `of ${money(g.target, r.currency)}`,
        `${g.pct}%`,
        g.deadline ? `by ${dayLabel(g.deadline)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  };
}

function recurringCard(r: RecurringResult, thisYear: number): CoachCard | null {
  const rows = r.items.filter((it) => it.active);
  if (rows.length === 0) return null;
  return {
    kind: "list",
    title: "Recurring bills",
    currency: r.currency,
    items: rows.slice(0, MAX_LIST).map((it) => ({
      label: it.description,
      value: it.amount,
      sub: `${capitalize(it.cadence)} · next ${dayLabel(it.nextDate, it.nextDate.startsWith(String(thisYear)))}`,
    })),
  };
}

export function cardFor(r: QueryResult, thisYear: number): CoachCard | null {
  if (r.note) return null;
  switch (r.op) {
    case "spend":
      return spendCard(r);
    case "top":
      return topCard(r, thisYear);
    case "balances":
      return balancesCard(r);
    case "budgets":
      return budgetsCard(r);
    case "goals":
      return goalsCard(r);
    case "recurring":
      return recurringCard(r, thisYear);
  }
}

/** At most MAX_CARDS, one per result, in query order. */
export function buildCards(results: QueryResult[], today: string): CoachCard[] {
  const thisYear = Number(today.slice(0, 4));
  const cards: CoachCard[] = [];
  for (const r of results) {
    if (cards.length >= MAX_CARDS) break;
    const card = cardFor(r, thisYear);
    if (card) cards.push(card);
  }
  return cards;
}
