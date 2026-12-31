import mongoose, { Schema, type Model, type Types } from "mongoose";

export type MemberDoc = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  // Guest members have no account: a synthetic userId (`guest:...`) and no email.
  isGuest?: boolean;
  // This member has switched off pushes about activity in this group. Direct
  // messages to them (a personal "please settle", being removed) still land.
  muted?: boolean;
};

export type GroupDoc = {
  _id: Types.ObjectId;
  name: string;
  description: string;
  createdBy: string;
  members: MemberDoc[];
  // Phase 4B: random token for a public read-only "who owes whom" link (null = off).
  shareId: string | null;
  // The currency the group's money is kept in: every group row's amountBase,
  // its balances, plan and payments. Fixed at creation (the creator's base
  // then); older groups get it on first use. Null only on those older groups.
  currency?: string | null;
  // When the daily job last suggested settling up; it waits 30 days before
  // saying so again.
  settleNudgedAt?: Date | null;
  // Members who asked the creator to delete the group. Only the creator can
  // delete; this is how everyone else says "we are done with this one".
  deleteRequests?: { userId: string; name: string; requestedAt: Date }[];
  createdAt: Date;
  updatedAt: Date;
};

const memberSchema = new Schema<MemberDoc>(
  {
    userId: { type: String, required: true },
    name: { type: String, required: true },
    email: { type: String, default: "" },
    isActive: { type: Boolean, default: true },
    isGuest: { type: Boolean, default: false },
    muted: { type: Boolean, default: false },
  },
  { _id: false }
);

const groupSchema = new Schema<GroupDoc>(
  {
    name: { type: String, required: true },
    description: { type: String, default: "" },
    createdBy: { type: String, required: true, index: true },
    members: { type: [memberSchema], default: [] },
    shareId: { type: String, default: null, index: true },
    currency: { type: String, default: null },
    settleNudgedAt: { type: Date, default: null },
    deleteRequests: {
      type: [
        new Schema(
          {
            userId: { type: String, required: true },
            name: { type: String, required: true },
            requestedAt: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

groupSchema.index({ "members.userId": 1 });

export const Group: Model<GroupDoc> =
  (mongoose.models.Group as Model<GroupDoc>) ||
  mongoose.model<GroupDoc>("Group", groupSchema);

export type SplitEntry = {
  memberId: string;
  name: string;
  amount: number;
};

export type ExpenseItem = {
  name: string;
  quantity: number;
  price: number;
  // Members this line is for, when the bill is split by item. Empty means
  // shared by everyone in the split — the natural reading for a service
  // charge, and for anything the user did not bother to assign.
  assignedTo?: string[];
};

/**
 * A bill-level charge kept apart from the items: tax/GST, service charge,
 * tip, delivery or packaging fees, a round-off — and discounts, as negative
 * amounts. An item split shares them by what each person had (balance.ts).
 */
export type ExpenseCharge = { label: string; amount: number };

export type ExpenseDoc = {
  _id: Types.ObjectId;
  type: "personal" | "group";
  direction: "expense" | "income";
  groupId: Types.ObjectId | null;
  createdBy: string;
  paidBy: { id: string; name: string };
  amount: number;
  // Phase 1B: currency the amount was entered in, and the amount converted to the
  // creator's base currency (frozen at write). Pre-1B rows lack both → treated as
  // base-currency at read time (amountBase falls back to amount).
  currency: string;
  amountBase: number;
  // Phase 1C: which personal account/wallet the money moved through (optional).
  accountId: Types.ObjectId | null;
  // Phase 2B: links a transaction generated from a recurring rule back to it.
  recurringId: Types.ObjectId | null;
  // Individual settle-up: a payment recorded between two group members
  // (payer's paid ↑, receiver's share ↑ — nets offset). Part of balance math
  // but EXCLUDED from spending reports/budgets/insights (money moving back,
  // not new spending).
  isSettlement: boolean;
  description: string;
  category: string;
  date: Date;
  splitAmong: { memberId: string; name: string }[];
  splits: SplitEntry[];
  // How `splits` was derived, kept so editing an expense reopens the form on
  // the same basis rather than silently reverting it to an equal division.
  // Absent on rows written before unequal splits existed — those are equal.
  splitMode?: "equal" | "shares" | "exact" | "percent" | "items";
  splitValues?: { memberId: string; value: number }[];
  items: ExpenseItem[];
  // Absent on rows written before charges were listed: those are item lines
  // only, and divide exactly as before.
  charges?: ExpenseCharge[];
  receiptUrl: string | null;
  rawExtraction: Record<string, unknown> | null;
  settledAt: Date | null;
  settlementId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const splitEntrySchema = new Schema<SplitEntry>(
  {
    memberId: { type: String, required: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false }
);

const expenseItemSchema = new Schema<ExpenseItem>(
  {
    name: { type: String, required: true },
    quantity: { type: Number, default: 1 },
    price: { type: Number, required: true },
    assignedTo: { type: [String], default: [] },
  },
  { _id: false }
);

const expenseSchema = new Schema<ExpenseDoc>(
  {
    type: { type: String, enum: ["personal", "group"], required: true },
    // Phase 1A: income tracking. Defaults to "expense"; pre-existing rows with no
    // field are treated as "expense" at read time (no migration required).
    direction: {
      type: String,
      enum: ["expense", "income"],
      default: "expense",
      index: true,
    },
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "Group",
      default: null,
      index: true,
    },
    createdBy: { type: String, required: true, index: true },
    paidBy: {
      id: { type: String, required: true },
      name: { type: String, required: true },
    },
    amount: { type: Number, required: true },
    currency: { type: String, default: "INR" },
    amountBase: { type: Number, default: null },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      default: null,
      index: true,
    },
    recurringId: {
      type: Schema.Types.ObjectId,
      ref: "RecurringRule",
      default: null,
    },
    isSettlement: { type: Boolean, default: false },
    description: { type: String, required: true },
    category: { type: String, required: true, index: true },
    date: { type: Date, required: true, index: true },
    splitAmong: [
      {
        memberId: { type: String, required: true },
        name: { type: String, required: true },
        _id: false,
      },
    ],
    splits: { type: [splitEntrySchema], default: [] },
    splitMode: {
      type: String,
      enum: ["equal", "shares", "exact", "percent", "items"],
      default: "equal",
    },
    splitValues: {
      type: [
        {
          memberId: { type: String, required: true },
          value: { type: Number, required: true },
          _id: false,
        },
      ],
      default: [],
    },
    items: { type: [expenseItemSchema], default: [] },
    charges: {
      type: [
        {
          label: { type: String, required: true },
          amount: { type: Number, required: true },
          _id: false,
        },
      ],
      default: [],
    },
    receiptUrl: { type: String, default: null },
    rawExtraction: { type: Schema.Types.Mixed, default: null },
    settledAt: { type: Date, default: null, index: true },
    settlementId: { type: String, default: null },
  },
  { timestamps: true }
);

expenseSchema.index({ date: -1, groupId: 1 });
// The queries actually run. buildExpenseQuery and getSummary both scope by
// owner or by group and then filter on settled/date; without these, every
// dashboard summary was a collection scan.
expenseSchema.index({ createdBy: 1, type: 1, settledAt: 1, date: -1 });
expenseSchema.index({ groupId: 1, settledAt: 1, date: -1 });
// The "only mine" filter matches a member inside the splits array.
expenseSchema.index({ "splits.memberId": 1, date: -1 });
// listGroups aggregates the newest expense per group.
expenseSchema.index({ groupId: 1, createdAt: -1 });

export const Expense: Model<ExpenseDoc> =
  (mongoose.models.Expense as Model<ExpenseDoc>) ||
  mongoose.model<ExpenseDoc>("Expense", expenseSchema);

// Per-user preferences for the expense tracker. Scaffolded in Phase 0 so Phase 1B
// (multi-currency) has a home for `baseCurrency`. `baseCurrency` defaults to "INR" for
// continuity with the current ₹-hardcoded UI; Phase 1B replaces the implicit default with
// an explicit onboarding selection (Decision D-3: user picks, no silent INR assumption).
export type UserPrefsDoc = {
  _id: Types.ObjectId;
  userId: string;
  baseCurrency: string;
  /** Target of an in-flight base-currency switch; null when settled. */
  pendingBaseCurrency?: string | null;
  locale: string;
  weekStart: number; // 0 = Sunday, 1 = Monday
  expoPushToken: string | null;
  /** Optional UPI ID (VPA). Shown only to people who owe this user in a
   *  group, on their settle-up row, so they can pay in one tap. */
  upiId?: string | null;
  /** Monday's weekly AI check-in push. Missing (older rows) means on. */
  weeklyCheckinPush?: boolean;
  /**
   * IANA time zone ("Europe/London") the user's app or browser reported, so
   * the weekly check-in comes on their own Monday. Missing means Asia/Kolkata.
   */
  timeZone?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const userPrefsSchema = new Schema<UserPrefsDoc>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    baseCurrency: { type: String, default: "INR" },
    upiId: { type: String, default: null },
    // Set while a base-currency switch is in flight, cleared when it lands.
    // Its presence means the money may be half-converted, and getPrefs uses
    // it to finish the job on the next read.
    pendingBaseCurrency: { type: String, default: null },
    locale: { type: String, default: "en-IN" },
    weekStart: { type: Number, default: 1 },
    expoPushToken: { type: String, default: null },
    weeklyCheckinPush: { type: Boolean, default: true },
    timeZone: { type: String, default: null },
  },
  { timestamps: true }
);

export const UserPrefs: Model<UserPrefsDoc> =
  (mongoose.models.UserPrefs as Model<UserPrefsDoc>) ||
  mongoose.model<UserPrefsDoc>("UserPrefs", userPrefsSchema);

// Phase 1C: accounts / wallets (personal-only, D-6). Balances are tracked in the
// user's BASE currency — openingBalance is entered in base, and transaction sums use
// `amountBase`. Per-account foreign currency is a future enhancement (1C.2); the
// `currency` field is stored for forward-compatibility and defaults to the base.
export type AccountKind = "cash" | "bank" | "card" | "wallet";

export type AccountDoc = {
  _id: Types.ObjectId;
  userId: string;
  name: string;
  kind: AccountKind;
  currency: string;
  openingBalance: number;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const accountSchema = new Schema<AccountDoc>(
  {
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    kind: {
      type: String,
      enum: ["cash", "bank", "card", "wallet"],
      default: "bank",
    },
    currency: { type: String, default: "INR" },
    openingBalance: { type: Number, default: 0 },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Account: Model<AccountDoc> =
  (mongoose.models.Account as Model<AccountDoc>) ||
  mongoose.model<AccountDoc>("Account", accountSchema);

// A transfer moves money between two of the user's accounts. It is NOT spending or
// income — it lives in its own collection so it never appears in expense/income
// reports, but it does affect account balances. `amount` is in the base currency.
export type TransferDoc = {
  _id: Types.ObjectId;
  userId: string;
  fromAccountId: Types.ObjectId;
  toAccountId: Types.ObjectId;
  amount: number;
  /** Currency the stored figure is in; null on rows written before this existed. */
  currency?: string | null;
  date: Date;
  note: string;
  createdAt: Date;
  updatedAt: Date;
};

const transferSchema = new Schema<TransferDoc>(
  {
    userId: { type: String, required: true, index: true },
    fromAccountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    toAccountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    amount: { type: Number, required: true },
    // Which currency the stored figure is in. Without it a base-currency
    // switch cannot tell a converted row from an unconverted one, so an
    // interrupted switch could never be safely retried.
    currency: { type: String, default: null },
    date: { type: Date, required: true },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

export const Transfer: Model<TransferDoc> =
  (mongoose.models.Transfer as Model<TransferDoc>) ||
  mongoose.model<TransferDoc>("Transfer", transferSchema);

// Phase 2A: monthly budgets (personal-only, D-6). `amount` is in the user's base
// currency. scope "overall" caps total monthly spending; scope "category" caps one
// category. One budget per (user, scope, category) — enforced by a unique index.
export type BudgetScope = "overall" | "category";

export type BudgetDoc = {
  _id: Types.ObjectId;
  userId: string;
  scope: BudgetScope;
  category: string | null;
  amount: number;
  /** Currency the stored figure is in; null on rows written before this existed. */
  currency?: string | null;
  period: "monthly";
  rollover: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const budgetSchema = new Schema<BudgetDoc>(
  {
    userId: { type: String, required: true, index: true },
    scope: { type: String, enum: ["overall", "category"], required: true },
    category: { type: String, default: null },
    amount: { type: Number, required: true },
    // Which currency the stored figure is in — see the note on TransferDoc.
    currency: { type: String, default: null },
    period: { type: String, enum: ["monthly"], default: "monthly" },
    rollover: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// One overall budget + one budget per category per user.
budgetSchema.index({ userId: 1, scope: 1, category: 1 }, { unique: true });

export const Budget: Model<BudgetDoc> =
  (mongoose.models.Budget as Model<BudgetDoc>) ||
  mongoose.model<BudgetDoc>("Budget", budgetSchema);

// Phase 2B: recurring rules (rent, subscriptions, EMIs). Personal-only (D-6). The
// `template` is the transaction to create each period. `nextRunAt` is the next due
// date; `autoPost` rules are materialized by the daily cron, others wait for the
// user to confirm. Generated expenses carry `recurringId` back to the rule.
export type RecurringCadence = "weekly" | "monthly" | "yearly";

export type RecurringTemplate = {
  amount: number;
  currency: string;
  category: string;
  description: string;
  direction: "expense" | "income";
  accountId: Types.ObjectId | null;
  // Group rules (D-9): post into this group with the same payer and split.
  groupId?: Types.ObjectId | null;
  paidBy?: { id: string; name: string } | null;
  splitAmong?: { memberId: string; name: string }[];
  splitMode?: "equal" | "shares" | "exact" | "percent";
  splitValues?: { memberId: string; value: number }[];
};

export type RecurringRuleDoc = {
  _id: Types.ObjectId;
  userId: string;
  template: RecurringTemplate;
  cadence: RecurringCadence;
  nextRunAt: Date;
  lastRunAt: Date | null;
  autoPost: boolean;
  active: boolean;
  endDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const recurringTemplateSchema = new Schema<RecurringTemplate>(
  {
    amount: { type: Number, required: true },
    currency: { type: String, default: "INR" },
    category: { type: String, required: true },
    description: { type: String, required: true },
    direction: { type: String, enum: ["expense", "income"], default: "expense" },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", default: null },
    groupId: { type: Schema.Types.ObjectId, ref: "Group", default: null },
    paidBy: {
      type: new Schema({ id: String, name: String }, { _id: false }),
      default: null,
    },
    splitAmong: {
      type: [new Schema({ memberId: String, name: String }, { _id: false })],
      default: [],
    },
    splitMode: {
      type: String,
      enum: ["equal", "shares", "exact", "percent"],
      default: "equal",
    },
    splitValues: {
      type: [new Schema({ memberId: String, value: Number }, { _id: false })],
      default: [],
    },
  },
  { _id: false }
);

const recurringRuleSchema = new Schema<RecurringRuleDoc>(
  {
    userId: { type: String, required: true, index: true },
    template: { type: recurringTemplateSchema, required: true },
    cadence: {
      type: String,
      enum: ["weekly", "monthly", "yearly"],
      default: "monthly",
    },
    nextRunAt: { type: Date, required: true, index: true },
    lastRunAt: { type: Date, default: null },
    autoPost: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    endDate: { type: Date, default: null },
  },
  { timestamps: true }
);

export const RecurringRule: Model<RecurringRuleDoc> =
  (mongoose.models.RecurringRule as Model<RecurringRuleDoc>) ||
  mongoose.model<RecurringRuleDoc>("RecurringRule", recurringRuleSchema);

// Phase 4: savings goals (personal, base currency). Either manual (`savedAmount` the
// user tops up) or linked to an account (progress = that account's live balance).
export type GoalDoc = {
  _id: Types.ObjectId;
  userId: string;
  name: string;
  target: number;
  savedAmount: number;
  /** Currency the stored figure is in; null on rows written before this existed. */
  currency?: string | null;
  deadline: Date | null;
  linkedAccountId: Types.ObjectId | null;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const goalSchema = new Schema<GoalDoc>(
  {
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    target: { type: Number, required: true },
    savedAmount: { type: Number, default: 0 },
    // Which currency the stored figure is in — see the note on TransferDoc.
    currency: { type: String, default: null },
    deadline: { type: Date, default: null },
    linkedAccountId: { type: Schema.Types.ObjectId, ref: "Account", default: null },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Goal: Model<GoalDoc> =
  (mongoose.models.Goal as Model<GoalDoc>) ||
  mongoose.model<GoalDoc>("Goal", goalSchema);

// Phase 4 (last): warranty / return-window tracker. Linked to a receipt-scanned
// expense via expenseId (optional). returnByDate tracks the store's return window;
// warrantyExpiresAt tracks the manufacturer warranty end date. Both are optional so
// the user can track either, neither, or both.
export type WarrantyDoc = {
  _id: Types.ObjectId;
  userId: string;
  expenseId: Types.ObjectId | null;
  label: string;
  purchaseDate: Date;
  returnByDate: Date | null;
  warrantyExpiresAt: Date | null;
  notes: string;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const warrantySchema = new Schema<WarrantyDoc>(
  {
    userId: { type: String, required: true, index: true },
    expenseId: { type: Schema.Types.ObjectId, ref: "Expense", default: null },
    label: { type: String, required: true },
    purchaseDate: { type: Date, required: true },
    returnByDate: { type: Date, default: null },
    warrantyExpiresAt: { type: Date, default: null },
    notes: { type: String, default: "" },
    archived: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

export const Warranty: Model<WarrantyDoc> =
  (mongoose.models.Warranty as Model<WarrantyDoc>) ||
  mongoose.model<WarrantyDoc>("Warranty", warrantySchema);

// Money notes: informal lent/borrowed money tracked OUTSIDE the ledger —
// "gave Rahul 2000 for the concert, he'll return it by the 15th". Not an
// expense (it's expected back) and not a group split (the other person needs
// no account). settledAt records when it was actually returned/paid back.
export type MoneyNoteDoc = {
  _id: Types.ObjectId;
  userId: string;
  direction: "lent" | "borrowed";
  personName: string;
  amount: number;
  currency: string;
  description: string;
  givenOn: Date;
  dueBy: Date | null;
  settledAt: Date | null;
  // The other person, when they have an account. They then see this note in
  // their own list — mirrored, read-only — and it counts in their balances.
  linkedUserId?: string | null;
  // The linked person removed it from their list. The owner's copy is
  // untouched; it just stops showing up, and counting, on the other side.
  hiddenByLinked?: boolean;
  /** Linked but not yet accepted by the linked person. Until they accept it
   *  does not count in their balances and cannot be reminded about. Notes
   *  linked before consent existed have no flag and count as accepted. */
  linkPending?: boolean;
  remindedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const moneyNoteSchema = new Schema<MoneyNoteDoc>(
  {
    userId: { type: String, required: true, index: true },
    direction: { type: String, enum: ["lent", "borrowed"], default: "lent" },
    personName: { type: String, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "INR" },
    description: { type: String, default: "" },
    givenOn: { type: Date, required: true },
    dueBy: { type: Date, default: null },
    settledAt: { type: Date, default: null, index: true },
    linkedUserId: { type: String, default: null, index: true },
    hiddenByLinked: { type: Boolean, default: false },
    linkPending: { type: Boolean, default: false },
    remindedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const MoneyNote: Model<MoneyNoteDoc> =
  (mongoose.models.MoneyNote as Model<MoneyNoteDoc>) ||
  mongoose.model<MoneyNoteDoc>("MoneyNote", moneyNoteSchema);

// Simple personal to-do list (money chores: "pay electricity bill",
// "ask Rahul for the 2000 back").
export type TodoDoc = {
  _id: Types.ObjectId;
  userId: string;
  text: string;
  done: boolean;
  doneAt: Date | null;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const todoSchema = new Schema<TodoDoc>(
  {
    userId: { type: String, required: true, index: true },
    text: { type: String, required: true },
    done: { type: Boolean, default: false, index: true },
    doneAt: { type: Date, default: null },
    dueDate: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Todo: Model<TodoDoc> =
  (mongoose.models.Todo as Model<TodoDoc>) ||
  mongoose.model<TodoDoc>("Todo", todoSchema);

// Group invites: adding a registered user to a group no longer adds them
// directly — it creates a pending invite the invitee must accept (in-app
// banner + push notification) or reject. Guests (no account) are exempt.
// groupName/invitedBy.name are denormalized for display without extra joins.
export type GroupInviteDoc = {
  _id: Types.ObjectId;
  groupId: Types.ObjectId;
  groupName: string;
  invitedUserId: string;
  invitedEmail: string;
  invitedBy: { id: string; name: string };
  /** Set when the invite is for a guest: accepting takes over their place
   *  and every expense recorded for them. */
  guestId?: string | null;
  guestName?: string | null;
  status: "pending" | "accepted" | "rejected";
  respondedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const groupInviteSchema = new Schema<GroupInviteDoc>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "Group",
      required: true,
      index: true,
    },
    groupName: { type: String, required: true },
    invitedUserId: { type: String, required: true, index: true },
    invitedEmail: { type: String, required: true },
    invitedBy: {
      id: { type: String, required: true },
      name: { type: String, required: true },
    },
    guestId: { type: String, default: null },
    guestName: { type: String, default: null },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
      index: true,
    },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const GroupInvite: Model<GroupInviteDoc> =
  (mongoose.models.GroupInvite as Model<GroupInviteDoc>) ||
  mongoose.model<GroupInviteDoc>("GroupInvite", groupInviteSchema);

// ── Group settlement batches ────────────────────────
//
// A settled batch used to be described only by the expenses carrying its
// settlementId. Individual settle-up payments (member repays member) were
// swept into that batch as isSettlement expenses, which distorted the
// per-member Paid/Share table — a member who paid and was repaid showed a net
// of zero. Those payment rows are now removed when the batch closes and the
// money movement is recorded here instead, so history keeps both the true
// spend figures and a record of how the group actually squared up.
export type SettlementTransfer = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  paidAt: Date;
};

export type GroupSettlementDoc = {
  _id: Types.ObjectId;
  groupId: Types.ObjectId;
  settlementId: string;
  settledAt: Date;
  settledBy: string;
  // Payments actually recorded before the batch closed. Empty when the group
  // was closed straight from "Mark as Settled" with no individual settle-ups.
  transfers: SettlementTransfer[];
  // Set when the batch is reopened. The record is KEPT rather than deleted so
  // "settled on the 9th, reopened on the 21st by Mohit" survives — deleting it
  // would erase who closed the window in the first place.
  reopenedAt?: Date | null;
  reopenedBy?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const settlementTransferSchema = new Schema<SettlementTransfer>(
  {
    from: {
      id: { type: String, required: true },
      name: { type: String, required: true },
    },
    to: {
      id: { type: String, required: true },
      name: { type: String, required: true },
    },
    amount: { type: Number, required: true },
    paidAt: { type: Date, required: true },
  },
  { _id: false }
);

const groupSettlementSchema = new Schema<GroupSettlementDoc>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "Group",
      required: true,
      index: true,
    },
    settlementId: { type: String, required: true, unique: true },
    settledAt: { type: Date, required: true },
    settledBy: { type: String, required: true },
    transfers: { type: [settlementTransferSchema], default: [] },
    reopenedAt: { type: Date, default: null },
    reopenedBy: { type: String, default: null },
  },
  { timestamps: true }
);

export const GroupSettlement: Model<GroupSettlementDoc> =
  (mongoose.models.GroupSettlement as Model<GroupSettlementDoc>) ||
  mongoose.model<GroupSettlementDoc>("GroupSettlement", groupSettlementSchema);

// ── Debt reminders ──────────────────────────────────
// One row per (group, debtor, creditor): when the creditor last pressed
// "Remind", and when the daily job last nudged on its own. Both are rate
// limits — a person can be asked once a day, the job asks once a week.
export type DebtReminderDoc = {
  _id: Types.ObjectId;
  groupId: Types.ObjectId;
  debtorId: string;
  creditorId: string;
  manualAt: Date | null;
  autoAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const debtReminderSchema = new Schema<DebtReminderDoc>(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "Group", required: true },
    debtorId: { type: String, required: true },
    creditorId: { type: String, required: true },
    manualAt: { type: Date, default: null },
    autoAt: { type: Date, default: null },
  },
  { timestamps: true }
);

debtReminderSchema.index(
  { groupId: 1, debtorId: 1, creditorId: 1 },
  { unique: true }
);

export const DebtReminder: Model<DebtReminderDoc> =
  (mongoose.models.DebtReminder as Model<DebtReminderDoc>) ||
  mongoose.model<DebtReminderDoc>("DebtReminder", debtReminderSchema);

// One browser that agreed to receive push. A user can have several (laptop,
// work PC); an endpoint identifies a browser profile, so it is unique, and a
// different account signing in on the same browser takes it over.
export type WebPushSubscriptionDoc = {
  _id: Types.ObjectId;
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent: string;
  createdAt: Date;
  updatedAt: Date;
};

const webPushSubscriptionSchema = new Schema<WebPushSubscriptionDoc>(
  {
    userId: { type: String, required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: "" },
  },
  { timestamps: true }
);

export const WebPushSubscription: Model<WebPushSubscriptionDoc> =
  (mongoose.models.WebPushSubscription as Model<WebPushSubscriptionDoc>) ||
  mongoose.model<WebPushSubscriptionDoc>("WebPushSubscription", webPushSubscriptionSchema);

// ── Group activity: who did what, kept after the notification is gone ──

export type GroupActivityDoc = {
  _id: Types.ObjectId;
  groupId: Types.ObjectId;
  actorId: string;
  actorName: string;
  /** expense-added | expense-edited | expense-removed | payment | settled |
   *  reopened | member-joined | member-left | member-removed | guest-added */
  kind: string;
  /** What happened, without the actor: `added "Dinner" — 900 INR`. Amounts
   *  are rendered in the group's currency when the event is recorded. */
  text: string;
  createdAt: Date;
};

const groupActivitySchema = new Schema<GroupActivityDoc>(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "Group", required: true },
    actorId: { type: String, required: true },
    actorName: { type: String, required: true },
    kind: { type: String, required: true },
    text: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
// The timeline reads one group's newest entries.
groupActivitySchema.index({ groupId: 1, createdAt: -1 });

export const GroupActivity: Model<GroupActivityDoc> =
  (mongoose.models.GroupActivity as Model<GroupActivityDoc>) ||
  mongoose.model<GroupActivityDoc>("GroupActivity", groupActivitySchema);

// ── Client error log: crashes and errors reported by the apps (Dec 2026) ──

export type ClientErrorDoc = {
  _id: Types.ObjectId;
  userId: string | null;
  platform: string;
  appVersion: string | null;
  message: string;
  stack: string | null;
  componentStack: string | null;
  screen: string | null;
  fatal: boolean;
  createdAt: Date;
};

const clientErrorSchema = new Schema<ClientErrorDoc>(
  {
    userId: { type: String, default: null },
    platform: { type: String, required: true },
    appVersion: { type: String, default: null },
    message: { type: String, required: true },
    stack: { type: String, default: null },
    componentStack: { type: String, default: null },
    screen: { type: String, default: null },
    fatal: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
// Kept 30 days, then MongoDB removes them on its own.
clientErrorSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const ClientError: Model<ClientErrorDoc> =
  (mongoose.models.ClientError as Model<ClientErrorDoc>) ||
  mongoose.model<ClientErrorDoc>("ClientError", clientErrorSchema);
