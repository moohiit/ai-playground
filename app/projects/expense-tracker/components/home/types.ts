// Shapes the Home tab reads from the API. Moved out of Dashboard.tsx so the
// home components can share them.

export type Expense = {
  _id: string;
  type: "personal" | "group";
  direction?: "expense" | "income";
  currency?: string;
  amountBase?: number;
  groupId?: string;
  paidBy: { id: string; name: string };
  amount: number;
  description: string;
  category: string;
  date: string;
  splitAmong?: { memberId: string; name: string }[];
  splits: { memberId: string; name: string; amount: number }[];
  // Set once the row has been swept into a settlement batch. Settled rows are
  // history: the API refuses to edit or delete them.
  settledAt?: string | null;
};

export type Subscription = {
  key: string;
  description: string;
  category: string;
  cadence: "weekly" | "monthly" | "yearly";
  amount: number;
  occurrences: number;
  lastDate: string;
  nextDate: string;
  priceChange: number | null;
};

export type Anomaly = {
  _id: string;
  description: string;
  category: string;
  amount: number;
  date: string;
  median: number;
  ratio: number;
};

export type Insights = { subscriptions: Subscription[]; anomalies: Anomaly[] };

/** GET /forecast: this month's personal spending and its run-rate projection. */
export type Forecast = {
  projectedTotal: number;
  monthToDate: number;
  upcomingRecurring: number;
  overallBudget: number | null;
  projectedVsBudget: number | null;
  daysElapsed?: number;
  daysInMonth?: number;
  remainingDays?: number;
  dailyRate?: number;
};

export type Breakdown = {
  personalTotal: number;
  groupTotal: number;
  personalActive: number;
  personalActiveCount: number;
  // Income rows are settled alongside spending, so the confirmation counts both.
  personalActiveIncome: number;
  groupActive: number;
  groupActiveCount: number;
  // My-share twins of the figures above: personal entries count in full, group
  // entries only for my split, so these are what the spend actually cost me.
  personalActiveMine: number;
  groupActiveMine: number;
  groupTotalMine: number;
  allTotalMine: number;
  lastPersonalSettle: string | null;
};

// What a single row cost me. Splits are stored in the entry currency, so scale
// them by the same base/entry ratio the displayed amount uses. Personal rows are
// wholly mine and return null — there is no "share" to show.
export function rowMyShare(e: Expense, userId?: string): number | null {
  if (e.type !== "group" || e.direction === "income" || !userId) return null;
  const part = e.splits?.find((sp) => sp.memberId === userId);
  if (!part) return 0;
  const ratio = e.amount > 0 ? (e.amountBase ?? e.amount) / e.amount : 1;
  return part.amount * ratio;
}
