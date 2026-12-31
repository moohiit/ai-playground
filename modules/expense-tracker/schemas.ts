import { z } from "zod";
import { SchemaType, type Schema } from "@google/generative-ai";
import { SUPPORTED_CURRENCIES } from "./currencies";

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

/**
 * Expense categories that are no longer offered but may still arrive from an
 * older app build. "Other" became "Miscellaneous" (Dec 2026); the service
 * rewrites it on save via normalizeExpenseCategory, so nothing new is stored
 * under it.
 */
export const LEGACY_EXPENSE_CATEGORIES = ["Other"] as const;

/**
 * The category to store on an expense. Anything that is not an expense
 * category becomes "Miscellaneous": the retired "Other", and an income
 * category that an older app build can send after scanning a "money
 * received" screenshot (it reads the category but not the direction).
 */
export function normalizeExpenseCategory<T extends string | null | undefined>(category: T): T {
  if (!category) return category;
  return ((CATEGORIES as readonly string[]).includes(category) ? category : "Miscellaneous") as T;
}

// Phase 1A: income categories are a separate set so spending reports don't fragment.
export const INCOME_CATEGORIES = [
  "Salary",
  "Business",
  "Investments",
  "Freelance",
  "Gifts",
  "Refunds",
  "Other",
] as const;

export const createGroupSchema = z
  .object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).default(""),
    // Optional: a group can start with just its creator — a trip with
    // friends who have no account is set up first and filled with guests.
    // Invitees were never added at creation anyway (they are invited), so
    // requiring one bought nothing.
    memberEmails: z.array(z.string().email()).max(50).default([]),
  })
  .strict();

export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  })
  .strict();

export const addMemberSchema = z
  .object({
    email: z.string().email(),
  })
  .strict();

// Category is validated against the right set in a refine (depends on `direction`).
const ALL_CATEGORIES = [...CATEGORIES, ...INCOME_CATEGORIES] as const;
const DIRECTIONS = ["expense", "income"] as const;
const SPLIT_MODES = ["equal", "shares", "exact", "percent", "items"] as const;

const expenseObjectSchema = z
  .object({
    type: z.enum(["personal", "group"]),
    direction: z.enum(DIRECTIONS).default("expense"),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    accountId: z.string().nullish(),
    groupId: z.string().optional(),
    paidBy: z.object({
      id: z.string().min(1),
      name: z.string().min(1),
    }),
    amount: z.number().positive("Amount must be positive"),
    description: z.string().min(1).max(500),
    category: z.enum(ALL_CATEGORIES),
    date: z.string().refine((d) => !isNaN(Date.parse(d)), "Invalid date"),
    splitAmong: z
      .array(
        z.object({
          memberId: z.string().min(1),
          name: z.string().min(1),
        })
      )
      .optional(),
    // How the amount is divided. "equal" needs no values and stays the
    // default, so every existing caller keeps working untouched.
    // "items" derives each member's share from the receipt lines assigned to
    // them; the server computes the values, the client never sends them.
    splitMode: z.enum(SPLIT_MODES).default("equal"),
    splitValues: z
      .array(
        z.object({
          memberId: z.string().min(1),
          value: z.number().min(0),
        })
      )
      .optional(),
    items: z
      .array(
        z.object({
          name: z.string().max(200),
          // Bounded so one mistyped line can't produce absurd shares; a
          // discount line may be negative.
          quantity: z.number().positive().max(10_000).default(1),
          price: z.number().min(-10_000_000).max(10_000_000),
          assignedTo: z.array(z.string()).max(100).optional(),
        })
      )
      .optional(),
    // Tax, service, tip, fees — discounts negative — listed apart from the
    // items. Optional: apps up to 1.17 never send them, and without them an
    // item split divides exactly as before. With them, items + charges must
    // come to the amount (checked in the service, against what is stored).
    charges: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(80),
          amount: z.number().min(-10_000_000).max(10_000_000),
        })
      )
      .max(30)
      .optional(),
    // Create only: also post this expense again every period from the next
    // one on (a recurring rule; for a group, with the same payer and split).
    repeat: z.enum(["weekly", "monthly", "yearly"]).optional(),
  })
  .strict();

/**
 * Split values have to describe the people the expense is actually split with,
 * and — for exact and percent — add up. Checked here so a malformed split can
 * never reach calculateSplits, where it would silently distort balances.
 *
 * Only runs when the request carries enough to judge: a PATCH that changes the
 * amount without resending the values is completed by the service against the
 * stored row.
 */
function refineSplitValues(
  val: {
    splitMode?: string;
    splitValues?: { memberId: string; value: number }[];
    splitAmong?: { memberId: string }[];
    amount?: number;
  },
  ctx: z.RefinementCtx
) {
  const mode = val.splitMode ?? "equal";
  // "items" carries no values — the server derives them from the assigned
  // receipt lines, so there is nothing here to check.
  if (mode === "equal" || mode === "items") return;

  const values = val.splitValues;
  if (!values || values.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `A ${mode} split needs a value for each member`,
      path: ["splitValues"],
    });
    return;
  }

  if (val.splitAmong) {
    const provided = new Set(values.map((v) => v.memberId));
    const missing = val.splitAmong.filter((m) => !provided.has(m.memberId));
    if (missing.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Every member in the split needs a value",
        path: ["splitValues"],
      });
      return;
    }
  }

  const total = values.reduce((s, v) => s + v.value, 0);

  if (mode === "shares" && total <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "At least one share must be greater than 0",
      path: ["splitValues"],
    });
  }

  // A cent of tolerance: these arrive from inputs the user typed.
  if (mode === "percent" && Math.abs(total - 100) > 0.01) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Percentages must add up to 100 (they add up to ${Math.round(total * 100) / 100})`,
      path: ["splitValues"],
    });
  }

  if (mode === "exact" && val.amount !== undefined && Math.abs(total - val.amount) > 0.01) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `The amounts must add up to ${val.amount} (they add up to ${Math.round(total * 100) / 100})`,
      path: ["splitValues"],
    });
  }
}

// Validate the category against the right set, given the (possibly partial) direction.
// `currentType`/`currentDirection` let updates fall back to the stored values.
function refineDirectionCategory(
  val: { type?: string; direction?: string; category?: string },
  ctx: z.RefinementCtx
) {
  if (val.direction === "income") {
    if (val.type !== undefined && val.type !== "personal") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Income must be a personal entry",
        path: ["type"],
      });
    }
    if (
      val.category !== undefined &&
      !(INCOME_CATEGORIES as readonly string[]).includes(val.category)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Choose an income category",
        path: ["category"],
      });
    }
  } else if (val.direction === "expense" || val.direction === undefined) {
    if (
      val.category !== undefined &&
      val.direction !== undefined &&
      !(CATEGORIES as readonly string[]).includes(val.category) &&
      !(LEGACY_EXPENSE_CATEGORIES as readonly string[]).includes(val.category)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Choose an expense category",
        path: ["category"],
      });
    }
  }
}

export const createExpenseSchema = expenseObjectSchema
  .superRefine(refineDirectionCategory)
  .superRefine(refineSplitValues);

// PATCH: every field optional. Category/direction consistency is re-validated in the
// service against the stored row, since a partial update may omit `direction`.
// No defaults either: a field left out keeps its stored value. (zod 4's
// .partial() keeps .default() values, which would turn an edited income into
// an expense and reset a custom split to equal.)
export const updateExpenseSchema = expenseObjectSchema
  .extend({
    direction: z.enum(DIRECTIONS).optional(),
    splitMode: z.enum(SPLIT_MODES).optional(),
  })
  .partial()
  .superRefine(refineDirectionCategory)
  .superRefine(refineSplitValues);

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

const isoDate = z
  .string()
  .refine((d) => !isNaN(Date.parse(d)), "Invalid date")
  .optional();

// Smart search (Dec 2026): "over 500", "between 100 and 500". An inclusive
// bound on the amount a row shows (amountBase, else amount). Optional, so a
// client that never sends one — the app in Play today — is unaffected. An
// empty value means "no bound", not zero.
const amountBound = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.coerce.number().finite().min(0).max(1e12).optional()
);

export const expenseFilterSchema = z.object({
  groupId: z.string().optional(),
  type: z.enum(["personal", "group"]).optional(),
  direction: z.enum(["expense", "income", "all"]).optional(),
  category: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  dateFrom: isoDate,
  dateTo: isoDate,
  amountMin: amountBound,
  amountMax: amountBound,
  settled: z.enum(["true", "false", "all"]).optional().default("false"),
  // "true" narrows to entries I carry a share of — my personal entries plus
  // group entries I am split into. Group spend split only among other members
  // is filtered out.
  mine: z.enum(["true", "false"]).optional().default("false"),
  // Settle-up payments (member repaying member) are balance entries, not
  // spending. getSummary has always excluded them, so the list excludes them
  // too — otherwise the rows and the totals describe different sets. The
  // group detail screen opts back in: there they are meaningful and undoable.
  includeSettlements: z.enum(["true", "false"]).optional().default("false"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(20),
});

export type ExpenseFilter = z.infer<typeof expenseFilterSchema>;

export const reportFilterSchema = z.object({
  groupId: z.string().optional(),
  category: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  dateFrom: isoDate,
  dateTo: isoDate,
  // Mirrors expenseFilterSchema, so the totals cover the same rows as the list.
  amountMin: amountBound,
  amountMax: amountBound,
  settled: z.enum(["true", "false", "all"]).optional().default("all"),
  scope: z.enum(["all", "personal", "group"]).optional().default("all"),
  // Mirrors expenseFilterSchema.mine so a filtered list and its summary agree.
  mine: z.enum(["true", "false"]).optional().default("false"),
});

export type ReportFilter = z.infer<typeof reportFilterSchema>;

export const DEFAULT_PREFS = {
  baseCurrency: "INR",
  locale: "en-IN",
  weekStart: 1,
} as const;

// Phase 0 scaffold for Phase 1B (multi-currency). All fields optional so the client can
// PATCH a single preference. `baseCurrency` validated as an ISO-4217-style 3-letter code.
export const updatePrefsSchema = z
  .object({
    baseCurrency: z
      .string()
      .transform((s) => s.toUpperCase())
      .pipe(z.enum(SUPPORTED_CURRENCIES, { message: "Unsupported currency" }))
      .optional(),
    locale: z.string().min(2).max(35).optional(),
    weekStart: z.union([z.literal(0), z.literal(1)]).optional(),
    // A UPI ID looks like name@bank. Empty string or null clears it.
    upiId: z
      .union([
        z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/, "That doesn't look like a UPI ID (e.g. name@okhdfcbank)"),
        z.literal(""),
        z.null(),
      ])
      .transform((v) => (v ? v : null))
      .optional(),
    // Monday's weekly AI check-in push (on unless turned off).
    weeklyCheckinPush: z.boolean().optional(),
  })
  .strict();

export type UpdatePrefsInput = z.infer<typeof updatePrefsSchema>;

// ── Accounts / wallets (Phase 1C) ──────────────────

export const ACCOUNT_KINDS = ["cash", "bank", "card", "wallet"] as const;

export const createAccountSchema = z
  .object({
    name: z.string().min(1).max(60),
    kind: z.enum(ACCOUNT_KINDS).default("bank"),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    openingBalance: z.number().default(0),
  })
  .strict();

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = z
  .object({
    name: z.string().min(1).max(60).optional(),
    kind: z.enum(ACCOUNT_KINDS).optional(),
    openingBalance: z.number().optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const createTransferSchema = z
  .object({
    fromAccountId: z.string().min(1),
    toAccountId: z.string().min(1),
    amount: z.number().positive("Amount must be positive"),
    date: z.string().refine((d) => !isNaN(Date.parse(d)), "Invalid date"),
    note: z.string().max(200).default(""),
  })
  .strict()
  .refine((v) => v.fromAccountId !== v.toAccountId, {
    message: "Pick two different accounts",
    path: ["toAccountId"],
  });

export type CreateTransferInput = z.infer<typeof createTransferSchema>;

// ── Budgets (Phase 2A) ─────────────────────────────

export const createBudgetSchema = z
  .object({
    scope: z.enum(["overall", "category"]),
    category: z.enum([...CATEGORIES, ...LEGACY_EXPENSE_CATEGORIES]).nullish(),
    amount: z.number().positive("Amount must be positive"),
    rollover: z.boolean().default(false),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.scope === "category" && !val.category) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pick a category for a category budget",
        path: ["category"],
      });
    }
  });

export type CreateBudgetInput = z.infer<typeof createBudgetSchema>;

export const updateBudgetSchema = z
  .object({
    amount: z.number().positive().optional(),
    rollover: z.boolean().optional(),
  })
  .strict();

export type UpdateBudgetInput = z.infer<typeof updateBudgetSchema>;

// "YYYY-MM"; defaults are applied by the service when omitted.
// Month is validated as 01–12 — \d{2} alone accepted "2026-13", which
// Date.UTC silently rolled into January of the next year.
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM")
  .optional();

// ── Recurring rules (Phase 2B) ─────────────────────

const isoDateRequired = z
  .string()
  .refine((d) => !isNaN(Date.parse(d)), "Invalid date");

export const createRecurringSchema = z
  .object({
    amount: z.number().positive("Amount must be positive"),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    category: z.enum(ALL_CATEGORIES),
    description: z.string().min(1).max(200),
    direction: z.enum(["expense", "income"]).default("expense"),
    accountId: z.string().nullish(),
    cadence: z.enum(["weekly", "monthly", "yearly"]).default("monthly"),
    startDate: isoDateRequired,
    autoPost: z.boolean().default(false),
    endDate: isoDateRequired.nullish(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const ok =
      val.direction === "income"
        ? (INCOME_CATEGORIES as readonly string[]).includes(val.category)
        : (CATEGORIES as readonly string[]).includes(val.category);
    if (!ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Choose a valid ${val.direction} category`,
        path: ["category"],
      });
    }
  });

export type CreateRecurringInput = z.infer<typeof createRecurringSchema>;

export const updateRecurringSchema = z
  .object({
    amount: z.number().positive().optional(),
    description: z.string().min(1).max(200).optional(),
    category: z.enum(ALL_CATEGORIES).optional(),
    cadence: z.enum(["weekly", "monthly", "yearly"]).optional(),
    autoPost: z.boolean().optional(),
    active: z.boolean().optional(),
    endDate: isoDateRequired.nullish(),
  })
  .strict();

export type UpdateRecurringInput = z.infer<typeof updateRecurringSchema>;

// ── Savings goals (Phase 4) ────────────────────────

export const createGoalSchema = z
  .object({
    name: z.string().min(1).max(80),
    target: z.number().positive("Target must be positive"),
    savedAmount: z.number().min(0).default(0),
    deadline: isoDate, // optional YYYY-MM-DD
    linkedAccountId: z.string().nullish(),
  })
  .strict();

export type CreateGoalInput = z.infer<typeof createGoalSchema>;

export const updateGoalSchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    target: z.number().positive().optional(),
    savedAmount: z.number().min(0).optional(),
    deadline: isoDate.nullable(),
    archived: z.boolean().optional(),
  })
  .strict();

export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

export const contributeGoalSchema = z
  .object({ amount: z.number().refine((n) => n !== 0, "Amount can't be zero") })
  .strict();

export type ContributeGoalInput = z.infer<typeof contributeGoalSchema>;

// ── Warranty / return-window tracker (Phase 4) ─────

const isoDateOpt = z
  .string()
  .refine((d) => !isNaN(Date.parse(d)), "Invalid date")
  .nullish()
  .transform((v) => v ?? null);

export const createWarrantySchema = z
  .object({
    label: z.string().min(1).max(200),
    purchaseDate: z
      .string()
      .refine((d) => !isNaN(Date.parse(d)), "Invalid date"),
    returnByDate: isoDateOpt,
    warrantyExpiresAt: isoDateOpt,
    notes: z.string().max(500).default(""),
    expenseId: z.string().nullish().transform((v) => v ?? null),
  })
  .strict();

export type CreateWarrantyInput = z.infer<typeof createWarrantySchema>;

export const updateWarrantySchema = z
  .object({
    label: z.string().min(1).max(200).optional(),
    purchaseDate: z
      .string()
      .refine((d) => !isNaN(Date.parse(d)), "Invalid date")
      .optional(),
    returnByDate: isoDateOpt,
    warrantyExpiresAt: isoDateOpt,
    notes: z.string().max(500).optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export type UpdateWarrantyInput = z.infer<typeof updateWarrantySchema>;

export const geminiReceiptSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    kind: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["receipt", "payment"],
      description:
        "payment: a payment confirmation screen from a UPI, wallet or bank app. receipt: a bill, invoice or receipt.",
    },
    direction: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["expense", "income"],
      description: "income only for a payment received; expense for everything else",
    },
    vendor: {
      type: SchemaType.STRING,
      description:
        "Receipt: the store or vendor name. Payment: the name of who was paid, or of who paid for money received. Never a UPI ID or a phone number.",
    },
    date: {
      type: SchemaType.STRING,
      description: "Receipt or payment date in YYYY-MM-DD format",
    },
    items: {
      type: SchemaType.ARRAY,
      description:
        "Things bought, one per line. Never tax, service charge, tip, fees or discounts. Empty for a payment.",
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING },
          quantity: { type: SchemaType.NUMBER, description: "How many; 1 if not shown" },
          price: {
            type: SchemaType.NUMBER,
            description: "Price of ONE unit (the rate), not the line amount",
          },
          lineTotal: {
            type: SchemaType.NUMBER,
            description: "The amount printed for the whole line (quantity × unit price)",
          },
        },
        required: ["name", "quantity", "price", "lineTotal"],
      },
    },
    charges: {
      type: SchemaType.ARRAY,
      description:
        "Bill-level lines that are not items: tax/GST/VAT, service charge, tip, delivery or packaging fees, round-off, and discounts. Empty if there are none.",
      items: {
        type: SchemaType.OBJECT,
        properties: {
          label: { type: SchemaType.STRING, description: "As printed, e.g. CGST 2.5%, Service charge, Discount" },
          amount: {
            type: SchemaType.NUMBER,
            description: "Amount added to the bill; NEGATIVE for discounts and a downward round-off",
          },
        },
        required: ["label", "amount"],
      },
    },
    total: {
      type: SchemaType.NUMBER,
      description: "Receipt: the grand total actually paid, as printed. Payment: the amount, positive.",
    },
    category: {
      type: SchemaType.STRING,
      description: `One of: ${CATEGORIES.join(", ")}. For a payment received, one of: ${INCOME_CATEGORIES.join(", ")}`,
    },
    note: {
      type: SchemaType.STRING,
      description: "Payment only: the message typed with the payment. Leave out when there is none.",
    },
  },
  required: ["kind", "direction", "vendor", "date", "items", "charges", "total", "category"],
};

// ── Natural-language entry (Phase 3) ───────────────

// Smart entry: a note, several entries at once, or a pasted bank SMS / UPI
// message. Apps up to 1.17 send only { text } — still valid.
export const parseTextSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(2, "Type a little more")
      .max(1500, "That's too long — keep it under 1,500 characters"),
    // The group the add form is on, if any: offered to the model first.
    groupId: z.string().max(64).optional(),
    // The caller's local date, so "yesterday" is their yesterday.
    today: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();

export const coachSchema = z
  .object({
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(1000),
        })
      )
      .min(1)
      .max(20),
  })
  .strict();

export type CoachInput = z.infer<typeof coachSchema>;

// Coach v2: the client sends only the new message; earlier turns come from the
// saved chat. `coachSchema` above is the Play-store v1.17 body and still works.
export const coachChatRequestSchema = z.object({
  chatId: z.string().trim().min(1).max(64).nullish(),
  message: z.string().trim().min(1, "Type a question").max(1000, "Keep it under 1000 characters"),
  today: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "today must be YYYY-MM-DD")
    .optional(),
});

export type CoachChatRequest = z.infer<typeof coachChatRequestSchema>;

export const coachActionStatusSchema = z.object({
  actionId: z.string().trim().min(1).max(64),
  status: z.enum(["done", "dismissed"]),
});

// One transaction as the model reads it. People and groups come back as the
// names written in the note; smartEntry.ts resolves them to members.
const geminiNlEntrySchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    amount: { type: SchemaType.NUMBER, description: "Numeric amount" },
    currency: {
      type: SchemaType.STRING,
      description: `Optional ISO code, one of: ${SUPPORTED_CURRENCIES.join(", ")}`,
    },
    direction: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["expense", "income"],
    },
    category: {
      type: SchemaType.STRING,
      description: `One of: ${[...CATEGORIES, ...INCOME_CATEGORIES].join(", ")}`,
    },
    description: { type: SchemaType.STRING },
    date: { type: SchemaType.STRING, description: "YYYY-MM-DD" },
    group: {
      type: SchemaType.STRING,
      description: "Shared expenses only: the group's name as listed. Omit for personal entries.",
    },
    paidBy: {
      type: SchemaType.STRING,
      description: 'Shared expenses only: "me" or the payer\'s name as written',
    },
    splitWith: {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
      description: 'Shared expenses only: "me", names as written, or "everyone"',
    },
    splitMode: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["equal", "exact", "percent", "shares"],
    },
    splitValues: {
      type: SchemaType.ARRAY,
      description:
        "Required when splitMode is exact, percent or shares: one { name, value } per person in splitWith",
      items: {
        type: SchemaType.OBJECT,
        properties: {
          name: { type: SchemaType.STRING },
          value: { type: SchemaType.NUMBER },
        },
        required: ["name", "value"],
      },
    },
  },
  required: ["amount", "direction", "category", "description", "date"],
};

export const geminiNlSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    entries: { type: SchemaType.ARRAY, items: geminiNlEntrySchema },
    notATransaction: {
      type: SchemaType.STRING,
      description: "Only when nothing should be recorded (an OTP, an offer, a reminder): a short reason",
    },
  },
  required: ["entries"],
};

// Lenient on purpose: one malformed entry is dropped, not the whole reply.
export const nlEntryResultSchema = z.object({
  amount: z.number(),
  currency: z.string().nullish(),
  direction: z.string().nullish(),
  category: z.string().nullish(),
  description: z.string().nullish(),
  date: z.string().nullish(),
  group: z.string().nullish(),
  paidBy: z.string().nullish(),
  splitWith: z.array(z.string()).nullish(),
  splitMode: z.string().nullish(),
  splitValues: z.array(z.object({ name: z.string(), value: z.number() })).nullish(),
});

export type NlEntryResult = z.infer<typeof nlEntryResultSchema>;

export const nlResultSchema = z.object({
  entries: z.array(z.unknown()).default([]),
  notATransaction: z.string().nullish(),
});

export type NlResult = z.infer<typeof nlResultSchema>;

// What the model returns. Lenient where it can be: a reply without charges or
// line totals is still a usable receipt (scanReceipt normalizes it), a reply
// without `kind` is a receipt, and a payment may leave out its (empty) items.
export const receiptResultSchema = z.object({
  kind: z.string().nullish(),
  direction: z.string().nullish(),
  vendor: z.string(),
  date: z.string(),
  items: z
    .array(
      z.object({
        name: z.string(),
        quantity: z.number(),
        price: z.number(),
        lineTotal: z.number().nullish(),
      })
    )
    .nullish()
    .transform((i) => i ?? []),
  charges: z
    .array(z.object({ label: z.string(), amount: z.number() }))
    .nullish()
    .transform((c) => c ?? []),
  total: z.number(),
  category: z.string(),
  note: z.string().nullish(),
});

export type ReceiptResult = z.infer<typeof receiptResultSchema>;

/**
 * What POST /scan returns. `vendor`, `date`, `items[{name, quantity, price}]`,
 * `total` and `category` are what apps up to 1.17 read, unchanged; `price` is
 * the unit price, so a line costs price × quantity. `charges` is new: tax,
 * service, tip, fees and discounts (negative), never mixed into the items.
 *
 * `kind` and `direction` are new too. A "payment" is a payment confirmation
 * screen from a UPI, wallet or bank app: `vendor` is who was paid (or who
 * paid, when `direction` is "income"), `total` the amount, `category` one of
 * the income categories for money received, `items` and `charges` empty, and
 * `note` the message typed with the payment, when it adds something.
 */
export type ScannedReceipt = {
  kind: "receipt" | "payment";
  direction: "expense" | "income";
  vendor: string;
  date: string;
  items: { name: string; quantity: number; price: number }[];
  charges: { label: string; amount: number }[];
  total: number;
  category: string;
  note?: string;
};

// ── Money notes + to-dos ────────────────────────────

export const createMoneyNoteSchema = z
  .object({
    direction: z.enum(["lent", "borrowed"]).default("lent"),
    personName: z.string().min(1, "Who was it given to?").max(100),
    amount: z.number().positive("Amount must be positive"),
    currency: z.string().optional(),
    description: z.string().max(500).default(""),
    givenOn: isoDateRequired,
    dueBy: isoDateOpt,
    // Email of a registered user to link the note to.
    linkedEmail: z.string().email("That doesn't look like an email").optional(),
  })
  .strict();

export type CreateMoneyNoteInput = z.infer<typeof createMoneyNoteSchema>;

export const updateMoneyNoteSchema = z
  .object({
    direction: z.enum(["lent", "borrowed"]).optional(),
    personName: z.string().min(1).max(100).optional(),
    amount: z.number().positive().optional(),
    currency: z.string().optional(),
    description: z.string().max(500).optional(),
    givenOn: isoDateRequired.optional(),
    dueBy: isoDateOpt.optional(),
    settled: z.boolean().optional(),
    // null unlinks.
    linkedEmail: z.string().email("That doesn't look like an email").nullable().optional(),
  })
  .strict();

export type UpdateMoneyNoteInput = z.infer<typeof updateMoneyNoteSchema>;

export const createTodoSchema = z
  .object({
    text: z.string().min(1, "Write something to do").max(300),
    dueDate: isoDateOpt,
  })
  .strict();

export type CreateTodoInput = z.infer<typeof createTodoSchema>;

export const updateTodoSchema = z
  .object({
    text: z.string().min(1).max(300).optional(),
    done: z.boolean().optional(),
    dueDate: isoDateOpt.optional(),
  })
  .strict();

export type UpdateTodoInput = z.infer<typeof updateTodoSchema>;

// ── Individual settle-up payment ─────────────────────

export const settlePaymentSchema = z
  .object({
    fromMemberId: z.string().min(1),
    toMemberId: z.string().min(1),
    amount: z.number().positive("Amount must be positive"),
  })
  .strict();

export type SettlePaymentInput = z.infer<typeof settlePaymentSchema>;

export const muteGroupSchema = z.object({ muted: z.boolean() }).strict();

export const remindDebtSchema = z
  .object({ debtorId: z.string().min(1, "debtorId is required") })
  .strict();
