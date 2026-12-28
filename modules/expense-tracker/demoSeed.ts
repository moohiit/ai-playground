import type { JWTPayload } from "@/lib/auth";
import {
  addGuestMember,
  contributeGoal,
  createAccount,
  createBudget,
  createExpense,
  createGoal,
  createGroup,
  createMoneyNote,
  createRecurring,
  createTodo,
  createTransfer,
  recordSettlementPayment,
  updatePrefs,
} from "./service";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  contributeGoalSchema,
  createAccountSchema,
  createBudgetSchema,
  createExpenseSchema,
  createGoalSchema,
  createGroupSchema,
  createMoneyNoteSchema,
  createRecurringSchema,
  createTodoSchema,
  createTransferSchema,
  settlePaymentSchema,
  updatePrefsSchema,
} from "./schemas";

/**
 * Sample data for a "Try the demo" account: two months of a salaried person's
 * money in Bengaluru, a trip with friends and a shared flat.
 *
 * Everything goes through the same service functions the app calls, with
 * inputs parsed by the same schemas, so balances, splits, the activity
 * timeline and every other derived figure are what real use would have
 * produced. None of those functions sends mail or asks the model, and their
 * pushes go nowhere: the account has no device registered and its group
 * members are guests.
 *
 * Dates hang off `today` (the visitor's local date), so the dashboard looks
 * current whenever the account is made.
 */

type ExpenseCategory = (typeof CATEGORIES)[number];
type IncomeCategory = (typeof INCOME_CATEGORIES)[number];

const DAY_MS = 86_400_000;

/**
 * Promise.all that waits for every promise before it fails. If seeding goes
 * wrong the caller deletes the account, and nothing may still be writing to
 * it when that happens.
 */
async function allSettledOrThrow<T extends readonly unknown[]>(
  promises: readonly [...{ [K in keyof T]: Promise<T[K]> }]
): Promise<T> {
  const settled = await Promise.allSettled(promises);
  const failed = settled.find((r) => r.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
  return settled.map((r) => (r as PromiseFulfilledResult<unknown>).value) as unknown as T;
}

/**
 * Run `jobs` a few at a time: quick, without a burst of connections. After a
 * failure no new job starts, and the error is thrown once those in flight
 * have finished.
 */
async function pooled(jobs: (() => Promise<unknown>)[], size: number): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | null = null;
  async function worker() {
    while (next < jobs.length && !failure) {
      try {
        await jobs[next++]();
      } catch (error) {
        failure ??= { error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
}

export type DemoSeedSummary = {
  accounts: number;
  transfers: number;
  personalExpenses: number;
  incomes: number;
  budgets: number;
  goals: number;
  groups: number;
  groupExpenses: number;
  settlementPayments: number;
  recurringRules: number;
  todos: number;
  moneyNotes: number;
};

export async function seedDemoData(
  auth: JWTPayload,
  opts: { today: string }
): Promise<DemoSeedSummary> {
  const base = Date.parse(`${opts.today}T00:00:00.000Z`);
  if (Number.isNaN(base)) throw new Error(`seedDemoData: bad date "${opts.today}"`);
  const todayDate = new Date(base);
  const year = todayDate.getUTCFullYear();
  const month = todayDate.getUTCMonth();
  const dayOfMonth = todayDate.getUTCDate();

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  /** `n` days ago; negative is ahead. */
  const day = (n: number) => iso(new Date(base - n * DAY_MS));
  /**
   * `n` days ago, but never earlier than the 1st of this month. The budgets
   * are monthly, so what they show depends on which side of the 1st an
   * expense falls; these land in the current month on any day it is made.
   */
  const thisMonth = (n: number) => day(Math.min(n, dayOfMonth - 1));
  /** The 1st of this month (0), last month (-1), next month (1). */
  const firstOf = (offset: number) => iso(new Date(Date.UTC(year, month + offset, 1)));

  const me = { id: auth.userId, name: auth.name };

  // ── Preferences first: everything below reads the base currency ──
  await updatePrefs(
    updatePrefsSchema.parse({
      baseCurrency: "INR",
      locale: "en-IN",
      weekStart: 1,
      weeklyCheckinPush: false,
    }),
    auth
  );

  // ── Things that depend on nothing else ──
  const [bank, cash, goa, flat, goal] = await allSettledOrThrow([
    createAccount(
      createAccountSchema.parse({ name: "HDFC Savings", kind: "bank", openingBalance: 42500 }),
      auth
    ),
    createAccount(
      createAccountSchema.parse({ name: "Cash", kind: "cash", openingBalance: 3000 }),
      auth
    ),
    createGroup(
      createGroupSchema.parse({
        name: "Goa Trip",
        description: "Long weekend in North Goa with the college gang",
      }),
      auth
    ),
    createGroup(
      createGroupSchema.parse({
        name: "Flat 302",
        description: "Shared bills for the flat",
      }),
      auth
    ),
    createGoal(
      createGoalSchema.parse({
        name: "Ladakh bike trip",
        target: 80000,
        savedAmount: 32000,
        deadline: iso(new Date(Date.UTC(year, month + 6, 1))),
      }),
      auth
    ),
    // Budgets are judged against this month's spending. Dining is the one
    // that is nearly used up (3,640 of 4,000); see the pinned rows below.
    createBudget(createBudgetSchema.parse({ scope: "overall", amount: 55000 }), auth),
    createBudget(
      createBudgetSchema.parse({
        scope: "category",
        category: "Dining Out & Delivery",
        amount: 4000,
      }),
      auth
    ),
    createBudget(
      createBudgetSchema.parse({
        scope: "category",
        category: "Food & Groceries",
        amount: 9000,
      }),
      auth
    ),
    createTodo(
      createTodoSchema.parse({ text: "Pay the electricity bill", dueDate: day(-3) }),
      auth
    ),
    createTodo(
      createTodoSchema.parse({ text: "Collect Goa trip dues from Kabir" }),
      auth
    ),
    createMoneyNote(
      createMoneyNoteSchema.parse({
        direction: "lent",
        personName: "Vikram",
        amount: 2500,
        description: "Concert tickets, he pays back after salary day",
        givenOn: day(16),
        dueBy: day(-10),
      }),
      auth
    ),
  ]);

  const bankId = bank._id.toString();
  const cashId = cash._id.toString();

  // ── Personal money ──
  type Row = {
    date: string;
    description: string;
    amount: number;
    account?: "cash";
  } & (
    | { category: ExpenseCategory; income?: undefined }
    | { category: IncomeCategory; income: true }
  );

  const rows: Row[] = [
    // Income
    { date: firstOf(0), description: "Salary credit", amount: 85000, category: "Salary", income: true },
    { date: firstOf(-1), description: "Salary credit", amount: 85000, category: "Salary", income: true },

    // Rent, on the 1st
    { date: firstOf(0), description: "House rent - 2BHK Koramangala", amount: 18000, category: "Rent & Housing" },
    { date: firstOf(-1), description: "House rent - 2BHK Koramangala", amount: 18000, category: "Rent & Housing" },

    // Dining this month: 3,640 against a 4,000 budget
    { date: thisMonth(1), description: "Swiggy - Behrouz Biryani", amount: 485, category: "Dining Out & Delivery" },
    { date: thisMonth(3), description: "Zomato - Domino's", amount: 620, category: "Dining Out & Delivery" },
    { date: thisMonth(6), description: "Dinner at Social, Indiranagar", amount: 1450, category: "Dining Out & Delivery" },
    { date: thisMonth(9), description: "Third Wave Coffee", amount: 340, category: "Dining Out & Delivery" },
    { date: thisMonth(12), description: "Swiggy - Meghana Foods", amount: 745, category: "Dining Out & Delivery" },
    // Dining before that. 31 days back is always an earlier month.
    { date: day(33), description: "Zomato - Truffles", amount: 560, category: "Dining Out & Delivery" },
    { date: day(44), description: "Team dinner at Toit", amount: 2650, category: "Dining Out & Delivery" },
    { date: day(52), description: "Zomato - Paradise Biryani", amount: 640, category: "Dining Out & Delivery" },

    // Groceries this month: 4,995 against a 9,000 budget
    { date: thisMonth(0), description: "Zepto - milk, bread, eggs", amount: 512, category: "Food & Groceries" },
    { date: thisMonth(2), description: "BigBasket weekly groceries", amount: 2148, category: "Food & Groceries" },
    { date: thisMonth(5), description: "Vegetables - HAL market", amount: 460, category: "Food & Groceries", account: "cash" },
    { date: thisMonth(8), description: "DMart monthly stock-up", amount: 1875, category: "Food & Groceries" },
    // Groceries before that
    { date: day(34), description: "BigBasket weekly groceries", amount: 1964, category: "Food & Groceries" },
    { date: day(41), description: "DMart monthly stock-up", amount: 2210, category: "Food & Groceries" },
    { date: day(49), description: "Vegetables - HAL market", amount: 380, category: "Food & Groceries", account: "cash" },
    { date: day(56), description: "Zepto - snacks and juice", amount: 620, category: "Food & Groceries" },

    // Bills
    { date: day(4), description: "Electricity bill - BESCOM", amount: 1340, category: "Utilities" },
    { date: day(36), description: "Electricity bill - BESCOM", amount: 1185, category: "Utilities" },
    { date: day(7), description: "Airtel Fiber broadband", amount: 999, category: "Mobile & Internet" },
    { date: day(37), description: "Airtel Fiber broadband", amount: 999, category: "Mobile & Internet" },
    { date: day(15), description: "Jio prepaid recharge", amount: 299, category: "Mobile & Internet" },

    // Getting around
    { date: day(2), description: "Uber to office", amount: 284, category: "Transport" },
    { date: day(10), description: "Namma Metro card top-up", amount: 500, category: "Transport" },
    { date: day(27), description: "Auto to MG Road", amount: 120, category: "Transport", account: "cash" },
    { date: day(45), description: "Ola to the airport", amount: 890, category: "Transport" },
    { date: day(6), description: "Petrol - Indian Oil", amount: 1500, category: "Fuel" },
    { date: day(29), description: "Petrol - HP", amount: 1400, category: "Fuel" },

    // Three monthly charges and no rule for them: Insights offers to track it
    { date: day(1), description: "Spotify Premium", amount: 119, category: "Subscriptions" },
    { date: day(30), description: "Spotify Premium", amount: 119, category: "Subscriptions" },
    { date: day(59), description: "Spotify Premium", amount: 119, category: "Subscriptions" },

    // The rest of life
    { date: day(13), description: "Amazon - boAt earphones", amount: 1499, category: "Electronics & Gadgets" },
    { date: day(18), description: "Myntra - running shoes", amount: 2799, category: "Clothing & Footwear" },
    { date: day(40), description: "Decathlon - gym t-shirts", amount: 1198, category: "Clothing & Footwear" },
    { date: day(22), description: "Apollo Pharmacy", amount: 465, category: "Health" },
    { date: day(47), description: "Dental check-up", amount: 1200, category: "Health" },
    { date: day(9), description: "Cult.fit monthly pass", amount: 1250, category: "Fitness & Sports" },
    { date: day(20), description: "PVR - movie tickets", amount: 780, category: "Entertainment" },
    { date: day(48), description: "BookMyShow - stand-up night", amount: 999, category: "Entertainment" },
    { date: day(26), description: "Birthday gift for Ananya", amount: 1500, category: "Gifts & Donations" },
    { date: day(31), description: "Urban Company - deep cleaning", amount: 899, category: "Home & Household" },
    { date: day(14), description: "Haircut", amount: 350, category: "Cosmetics & Personal Care", account: "cash" },
    { date: day(17), description: "Udemy - system design course", amount: 449, category: "Education" },
  ];

  const personalJobs = rows.map(
    (r) => () =>
      createExpense(
        createExpenseSchema.parse({
          type: "personal",
          direction: r.income ? "income" : "expense",
          paidBy: me,
          amount: r.amount,
          description: r.description,
          category: r.category,
          date: r.date,
          accountId: r.account === "cash" ? cashId : bankId,
        }),
        auth
      )
  );

  // ── Groups ──
  // Members and expenses go in one after another within a group: adding a
  // member rewrites the group, and the activity timeline should read in the
  // order things happened.
  type Split =
    | { mode: "equal"; among?: string[] }
    | { mode: "exact" | "percent" | "shares"; values: Record<string, number> };
  type GroupRow = {
    date: string;
    description: string;
    amount: number;
    category: ExpenseCategory;
    paidBy: string;
    split: Split;
  };

  async function fillGroup(
    groupId: string,
    guestNames: string[],
    groupRows: GroupRow[]
  ): Promise<Record<string, { id: string; name: string }>> {
    const people: Record<string, { id: string; name: string }> = { You: me };
    for (const name of guestNames) {
      const group = await addGuestMember(groupId, name, auth);
      const guest = group.members.find((m) => m.isGuest && m.name === name);
      if (!guest) throw new Error(`seedDemoData: guest "${name}" was not added`);
      people[name] = { id: guest.userId, name: guest.name };
    }
    const member = (key: string) => {
      const p = people[key];
      if (!p) throw new Error(`seedDemoData: unknown member "${key}"`);
      return p;
    };

    for (const r of groupRows) {
      const among =
        r.split.mode === "equal"
          ? (r.split.among ?? Object.keys(people)).map(member)
          : Object.keys(r.split.values).map(member);
      await createExpense(
        createExpenseSchema.parse({
          type: "group",
          groupId,
          paidBy: member(r.paidBy),
          amount: r.amount,
          description: r.description,
          category: r.category,
          date: r.date,
          splitAmong: among.map((p) => ({ memberId: p.id, name: p.name })),
          splitMode: r.split.mode,
          ...(r.split.mode === "equal"
            ? {}
            : {
                splitValues: Object.entries(r.split.values).map(([key, value]) => ({
                  memberId: member(key).id,
                  value,
                })),
              }),
        }),
        auth
      );
    }
    return people;
  }

  const goaRows: GroupRow[] = [
    {
      date: day(21),
      description: "Flight tickets BLR - GOI",
      amount: 22400,
      category: "Travel & Trips",
      paidBy: "You",
      split: { mode: "equal" },
    },
    {
      date: day(12),
      description: "Airbnb villa in Anjuna, 3 nights",
      amount: 18000,
      category: "Travel & Trips",
      paidBy: "Rahul",
      split: { mode: "equal" },
    },
    {
      date: day(12),
      description: "Scooter rentals",
      amount: 3200,
      category: "Transport",
      paidBy: "Priya",
      split: { mode: "equal" },
    },
    {
      date: day(11),
      description: "Dinner at Thalassa",
      amount: 6480,
      category: "Dining Out & Delivery",
      paidBy: "You",
      split: { mode: "percent", values: { You: 25, Rahul: 30, Priya: 20, Kabir: 25 } },
    },
    {
      date: day(11),
      description: "Beach shack drinks",
      amount: 2750,
      category: "Dining Out & Delivery",
      paidBy: "Kabir",
      split: { mode: "exact", values: { You: 600, Rahul: 900, Priya: 500, Kabir: 750 } },
    },
    {
      date: day(10),
      description: "Water sports at Calangute",
      amount: 5400,
      category: "Entertainment",
      paidBy: "Priya",
      // Rahul sat this one out.
      split: { mode: "equal", among: ["You", "Priya", "Kabir"] },
    },
    {
      date: day(10),
      description: "Groceries and snacks for the villa",
      amount: 2400,
      category: "Food & Groceries",
      paidBy: "Kabir",
      split: { mode: "shares", values: { You: 1, Rahul: 2, Priya: 1, Kabir: 2 } },
    },
    {
      date: day(9),
      description: "Cab to Dabolim airport",
      amount: 1600,
      category: "Transport",
      paidBy: "You",
      split: { mode: "equal" },
    },
  ];

  const flatRows: GroupRow[] = [
    {
      date: day(5),
      description: "WiFi and DTH recharge",
      amount: 1498,
      category: "Mobile & Internet",
      paidBy: "Sneha",
      split: { mode: "equal" },
    },
    {
      date: day(3),
      description: "Cook's salary",
      amount: 4000,
      category: "Home & Household",
      paidBy: "You",
      split: { mode: "equal" },
    },
    {
      date: day(1),
      description: "Blinkit - cleaning supplies",
      amount: 1260,
      category: "Home & Household",
      paidBy: "Sneha",
      split: { mode: "equal" },
    },
  ];

  const goaId = goa._id.toString();
  const flatId = flat._id.toString();

  await allSettledOrThrow([
    pooled(personalJobs, 12),
    createTransfer(
      createTransferSchema.parse({
        fromAccountId: bankId,
        toAccountId: cashId,
        amount: 5000,
        date: day(19),
        note: "ATM withdrawal",
      }),
      auth
    ),
    createRecurring(
      createRecurringSchema.parse({
        amount: 18000,
        category: "Rent & Housing",
        description: "House rent - 2BHK Koramangala",
        accountId: bankId,
        cadence: "monthly",
        startDate: firstOf(1),
        autoPost: false,
      }),
      auth
    ),
    contributeGoal(goal._id.toString(), contributeGoalSchema.parse({ amount: 8000 }), auth),
    fillGroup(goaId, ["Rahul", "Priya", "Kabir"], goaRows).then((people) =>
      // Priya has paid back part of what she owes.
      recordSettlementPayment(
        goaId,
        settlePaymentSchema.parse({
          fromMemberId: people.Priya.id,
          toMemberId: me.id,
          amount: 3000,
        }),
        auth
      )
    ),
    fillGroup(flatId, ["Sneha"], flatRows),
  ]);

  const incomes = rows.filter((r) => r.income).length;
  return {
    accounts: 2,
    transfers: 1,
    personalExpenses: rows.length - incomes,
    incomes,
    budgets: 3,
    goals: 1,
    groups: 2,
    groupExpenses: goaRows.length + flatRows.length,
    settlementPayments: 1,
    recurringRules: 1,
    todos: 2,
    moneyNotes: 1,
  };
}
