// Shapes shared by the coach's executor, card builders, chat store and route.
// Type-only: safe to import from anywhere.

import type { ActionKind, GroupBy, Measure } from "./dsl";

// ── Query results (what the executor returns; compact JSON for the answer model) ──

type ResultBase = {
  /** Set when the query could not be answered (e.g. no group by that name). */
  note?: string;
};

export type SpendBucket = { label: string; total: number; count: number };

export type SpendResult = ResultBase & {
  op: "spend";
  /** What was measured, e.g. "Swiggy", "Food & Groceries", "spending". */
  subject: string;
  range: string;
  currency: string;
  measure: Measure;
  direction: "expense" | "income";
  groupBy: GroupBy;
  /** Groups the filter matched, when a group was named. */
  groups?: string[];
  person?: string;
  total: number;
  count: number;
  /** Breakdown rows: chronological for month/week/day, largest first otherwise. */
  buckets?: SpendBucket[];
  /** Whatever the breakdown left out, so the rows still add up to `total`. */
  others?: { total: number; count: number; buckets: number };
  /** True when there were more rows than the executor reads in one go. */
  truncated?: boolean;
};

export type TopItem = {
  description: string;
  amount: number;
  date: string;
  category: string;
  group?: string;
};

export type TopResult = ResultBase & {
  op: "top";
  subject: string;
  range: string;
  currency: string;
  measure: Measure;
  direction: "expense" | "income";
  groups?: string[];
  items: TopItem[];
};

export type BalancesResult = ResultBase & {
  op: "balances";
  currency: string;
  /** Set when the balances are inside one group. */
  group?: string;
  owedToYou: number;
  youOwe: number;
  /** owedToYou - youOwe. */
  net: number;
  /** Positive = they owe you; negative = you owe them. */
  people: { name: string; net: number }[];
  /** A group's minimal settle-up plan ("You" is the user). */
  transfers?: { from: string; to: string; amount: number }[];
  /** Across groups: where each balance comes from. */
  byGroup?: { group: string; net: number }[];
};

export type BudgetsResult = ResultBase & {
  op: "budgets";
  month: string;
  currency: string;
  items: {
    name: string;
    limit: number;
    spent: number;
    remaining: number;
    /** Spent / limit, as a percentage. */
    pct: number;
    status: "ok" | "warn" | "over";
  }[];
  /** Budgets track personal expenses only. */
  totalSpent: number;
};

export type GoalsResult = ResultBase & {
  op: "goals";
  currency: string;
  items: {
    name: string;
    target: number;
    saved: number;
    remaining: number;
    pct: number;
    deadline: string | null;
    monthlyNeeded: number | null;
    complete: boolean;
  }[];
};

export type RecurringResult = ResultBase & {
  op: "recurring";
  currency: string;
  items: {
    description: string;
    /** In the base currency. */
    amount: number;
    /** When the rule is kept in another currency: its own amount and code. */
    original?: { amount: number; currency: string };
    cadence: "weekly" | "monthly" | "yearly";
    nextDate: string;
    active: boolean;
    direction: "expense" | "income";
    category: string;
    group?: string;
  }[];
  /** Active expense rules expressed per month (weekly × 52/12, yearly ÷ 12). */
  monthlyTotal: number;
};

export type QueryResult =
  | SpendResult
  | TopResult
  | BalancesResult
  | BudgetsResult
  | GoalsResult
  | RecurringResult;

// ── Cards (built from results, never from model output) ──

export type StatCard = {
  kind: "stat";
  label: string;
  value: number;
  currency: string;
  sub?: string;
};

export type BarsCard = {
  kind: "bars";
  title: string;
  currency: string;
  items: { label: string; value: number }[];
};

export type ListCard = {
  kind: "list";
  title: string;
  currency: string;
  items: { label: string; value: number; sub?: string }[];
};

export type CoachCard = StatCard | BarsCard | ListCard;

// ── Actions (proposals the client sends itself after the user confirms) ──

export type CoachAction = {
  id: string;
  kind: ActionKind;
  title: string;
  lines: string[];
  request: {
    method: "POST" | "PATCH";
    path: string;
    body: Record<string, unknown>;
  };
  status: "pending" | "done" | "dismissed";
};

// ── Stream events (one JSON object per NDJSON line) ──

export type CoachStreamEvent =
  | { type: "chat"; chatId: string; title: string }
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "cards"; cards: CoachCard[] }
  | { type: "actions"; actions: CoachAction[] }
  | { type: "followups"; items: string[] }
  | { type: "done"; messageId: string }
  | { type: "error"; message: string };

// ── Saved chats ──

export type CoachChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  cards?: CoachCard[];
  actions?: CoachAction[];
  followups?: string[];
  createdAt: Date;
};
