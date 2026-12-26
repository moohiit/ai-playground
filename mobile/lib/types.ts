// Client-side mirrors of the API response shapes. These intentionally cover
// only what the app renders. If you later extract the zod schemas from
// modules/expense-tracker into a shared, server-dep-free package, import the
// inferred types here instead.

export type ExpenseType = "personal" | "group";
export type Direction = "expense" | "income";

export type AccountKind = "cash" | "bank" | "card" | "wallet";

export type Account = {
  _id: string;
  name: string;
  kind: AccountKind;
  currency: string;
  openingBalance: number;
  balance: number;
  archived: boolean;
};

export type Goal = {
  _id: string;
  name: string;
  deadline: string | null;
  linkedAccountId: string | null;
  target: number;
  saved: number;
  remaining: number;
  pct: number;
  complete: boolean;
  monthsLeft: number | null;
  monthlyNeeded: number | null;
};

export type RecurringRule = {
  _id: string;
  template: {
    amount: number;
    currency: string;
    category: string;
    description: string;
    direction: Direction;
  };
  cadence: "weekly" | "monthly" | "yearly";
  nextRunAt: string;
  autoPost: boolean;
  active: boolean;
  endDate: string | null;
  due: boolean;
  /** Set on a group rule: the group it posts into. */
  groupName?: string | null;
};

/** How a group expense is divided; see modules/expense-tracker/balance.ts. */
export type SplitMode = "equal" | "shares" | "exact" | "percent" | "items";

/** A receipt line. `assignedTo` drives the "by item" split. */
export type ExpenseItem = {
  name: string;
  quantity: number;
  price: number;
  assignedTo?: string[];
};

export type Expense = {
  _id: string;
  type: ExpenseType;
  direction?: Direction;
  currency?: string;
  amountBase?: number;
  accountId?: string | null;
  groupId?: string;
  paidBy: { id: string; name: string };
  amount: number;
  description: string;
  category: string;
  date: string;
  splitAmong?: { memberId: string; name: string }[];
  splits: { memberId: string; name: string; amount: number }[];
  // How `splits` was derived. Absent on rows written before unequal splits
  // existed — those are equal.
  splitMode?: SplitMode;
  splitValues?: { memberId: string; value: number }[];
  items?: ExpenseItem[];
  /** Tax, service, tip, fees and discounts (negative) listed apart from the items. */
  charges?: BillCharge[];
  isSettlement?: boolean;
  // Set once the row has been swept into a settlement batch. Settled rows are
  // history: the API refuses to edit or delete them.
  settledAt?: string | null;
};

export type ExpenseListResponse = {
  expenses: Expense[];
  total: number;
  page: number;
  totalPages: number;
};

export type Member = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  isGuest?: boolean;
  // Only ever set on the viewer's own row: they've silenced this group's
  // notifications. Absent (= false) on rows written before muting existed.
  muted?: boolean;
};

export type Group = {
  _id: string;
  name: string;
  description?: string;
  createdBy: string;
  members: Member[];
  shareId?: string | null;
  /** The currency the group's money is kept in; null on older groups. */
  currency?: string | null;
  // Newest expense recorded in the group; null when it has none yet. The list
  // API sorts on this, so the most recently used group comes back first.
  lastExpenseAt?: string | null;
  // Members who asked the creator to delete the group (only the creator can).
  deleteRequests?: { userId: string; name: string; requestedAt: string }[];
};

export type Balance = {
  memberId: string;
  name: string;
  totalPaid: number;
  totalOwed: number;
  netBalance: number;
};

export type Settlement = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  // When the creditor last nudged this debtor; null/absent if never. The API
  // refuses a second reminder inside 24 hours, so the client greys it out.
  remindedAt?: string | null;
  /** The creditor's UPI ID — sent only on the viewer's own debts, in INR groups. */
  toUpi?: string;
};

export type SettlementTransfer = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  paidAt: string;
};

export type SettlementRecord = {
  settlementId: string;
  settledAt: string;
  expenses: Expense[];
  // Settle-up payments actually made before the batch closed. Empty for
  // batches closed with no individual payments, and for pre-existing batches
  // recorded before settlements were tracked — both fall back to the plan
  // recomputed from Paid − Share.
  transfers?: SettlementTransfer[];
};

export type CategoryStat = {
  category: string;
  total: number;
  // The viewer's slice of that category — personal rows in full, group rows
  // only for their split.
  myShare: number;
  count: number;
};
export type MonthStat = {
  year: number;
  month: number;
  total: number;
  // The viewer's slice of that month — personal rows in full, group rows only
  // for their split.
  myShare: number;
  count: number;
};
export type DayStat = { day: number; total: number; count: number };
export type GroupStat = {
  groupId: string;
  groupName: string;
  total: number;
  myShare: number;
  count: number;
};
export type PayerStat = { id: string; name: string; total: number; count: number };

export type Summary = {
  totalAmount: number;
  totalCount: number;
  incomeAmount: number;
  incomeCount: number;
  netAmount: number;
  myShare: number;
  // Entries the viewer is part of — the denominator for myAveragePerTransaction.
  myCount: number;
  paidByMe: number;
  paidByOthers: number;
  personalTotal: number;
  groupTotal: number;
  averagePerDay: number;
  averagePerTransaction: number;
  // The same averages restricted to the viewer's own share.
  myAveragePerDay: number;
  myAveragePerTransaction: number;
  daysCovered: number;
  largest: {
    description: string;
    amount: number;
    date: string;
    paidBy: string;
    category: string;
  } | null;
  byCategory: CategoryStat[];
  byMonth: MonthStat[];
  byDayOfWeek: DayStat[];
  byGroup: GroupStat[];
  topPayers?: PayerStat[];
};

// Mirrors CATEGORIES in modules/expense-tracker/schemas.ts. "Other" was
// retired for Miscellaneous (Dec 2026); the server still accepts it.
export const CATEGORIES = [
  "Food & Groceries",
  "Dining Out & Delivery",
  "Rent & Housing",
  "Home & Household",
  "Utilities",
  "Mobile & Internet",
  "Transport",
  "Fuel",
  "Travel & Trips",
  "Shopping",
  "Clothing & Footwear",
  "Electronics & Gadgets",
  "Cosmetics & Personal Care",
  "Health",
  "Fitness & Sports",
  "Insurance",
  "Education",
  "Kids & Family",
  "Pets",
  "Entertainment",
  "Subscriptions",
  "EMI & Loans",
  "Taxes & Fees",
  "Gifts & Donations",
  "Miscellaneous",
] as const;

export const INCOME_CATEGORIES = [
  "Salary",
  "Business",
  "Investments",
  "Freelance",
  "Gifts",
  "Refunds",
  "Other",
] as const;

/** Cross-group "do I owe anyone right now" rollup, in the viewer's base currency. */
export type MyBalances = {
  owedToMe: number;
  iOwe: number;
  net: number;
  byPerson: { id: string; name: string; net: number }[];
  byGroup: {
    groupId: string;
    groupName: string;
    net: number;
    owedToMe: number;
    iOwe: number;
  }[];
  /** The part of the totals above that comes from money notes (already included). */
  notes?: { owedToMe: number; iOwe: number };
};

/**
 * A personal "I lent / I borrowed" note. A MIRRORED note was written by someone
 * else about the viewer: the server has already flipped `direction` to the
 * viewer's side and put the other person's name in `personName`.
 */
export type MoneyNote = {
  _id: string;
  direction: "lent" | "borrowed";
  personName: string;
  amount: number;
  currency: string;
  description: string;
  givenOn: string;
  dueBy: string | null;
  settledAt: string | null;
  overdue: boolean;
  linkedUserId?: string | null;
  linkedName?: string | null;
  linkedEmail?: string | null;
  mirrored?: boolean;
  ownerName?: string | null;
  remindedAt?: string | null;
  /** Linked, but the linked person has not accepted it yet. */
  linkPending?: boolean;
  /** Owner's view: the linked person hid (declined) it. */
  hiddenByLinked?: boolean;
};

/** Someone the viewer already shares a group with, for member suggestions. */
export type KnownPerson = {
  userId: string;
  name: string;
  email: string;
  sharedGroups: number;
};

/** What two group members have between them: shared expenses and the debt. */
export type PairBalance = {
  memberA: { id: string; name: string };
  memberB: { id: string; name: string };
  expenseCount: number;
  total: number;
  shareA: number;
  shareB: number;
  /** Positive = memberB owes memberA. */
  net: number;
  expenses: Expense[];
};

/**
 * A bill-level charge kept apart from the items: tax/GST, service charge,
 * tip, delivery or packaging fees, a round-off — and discounts, as negative
 * amounts. Shared by what each person had; see lib/splits.ts.
 */
export type BillCharge = { label: string; amount: number };

/**
 * What POST /scan returns, besides the lines and charges (lib/splits.ts reads
 * those). A scan is a receipt, or a payment confirmation screen from a UPI,
 * wallet or bank app: for a payment `vendor` is who was paid (or who paid,
 * when `direction` is "income"), `total` the amount, and `note` the message
 * typed with it. A server from before payments were read sends neither
 * `kind` nor `direction`: that is a receipt.
 */
export type ScanResult = {
  kind?: "receipt" | "payment";
  direction?: Direction;
  vendor?: string;
  date?: string;
  total?: number;
  category?: string;
  note?: string;
};

/** Duplicate warning: one entry to check with POST /expenses/similar. */
export type SimilarEntry = {
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  direction?: Direction;
  /** Set for a group expense only. */
  groupId?: string;
  currency?: string;
};

/** Duplicate warning: the saved expense an entry seems to repeat. */
export type SimilarExpense = {
  _id: string;
  description: string;
  amount: number;
  currency: string;
  date: string;
  type: ExpenseType;
  groupName?: string;
};

/** `index` points into the entries that were sent. */
export type SimilarMatch = { index: number; expense: SimilarExpense };
