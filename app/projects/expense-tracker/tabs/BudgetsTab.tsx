"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PartyPopper, Pencil, Target, Trash2 } from "lucide-react";
import { cn } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { getBaseCurrency } from "../prefs";
import { confirmDialog } from "../dialog";
import {
  CategoryBadge,
  EmptyState,
  Ring,
  RowMenu,
  Skeleton,
  categoryIcon,
  headlineMoney,
} from "../ui";
import { ActionButton, FormPanel, ListLabel } from "../components/tabs/TabChrome";
import { AskCoachLink, budgetQuestion } from "../components/shell/AskCoachLink";
import {
  cameInUnderBudget,
  celebrateUnderBudgetOnce,
  useCurrentMonth,
} from "../components/tabs/monthCelebration";

type BudgetItem = {
  _id: string;
  scope: "overall" | "category";
  category: string | null;
  amount: number;
  limit: number;
  spent: number;
  remaining: number;
  pct: number;
  status: "ok" | "warn" | "over";
};

const OWED = "#5cf2b5";
const OWE = "#ff6b8a";

// Calm brand arc while on track, amber near the limit, rose once it's hit.
const RING_COLORS: Record<BudgetItem["status"], [string, string]> = {
  ok: ["#8b7cff", "#5ee7ff"],
  warn: ["#ffc46b", "#ff9b6b"],
  over: [OWE, "#ff8fab"],
};
const STATUS_TEXT: Record<BudgetItem["status"], string> = {
  ok: "text-[#5cf2b5]",
  warn: "text-amber-300",
  over: "text-[#ff8fab]",
};

function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
function monthName(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
}
function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** Days left in the current local month, counting today. */
function daysLeftThisMonth() {
  const d = new Date();
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return last - d.getDate() + 1;
}

export function BudgetsTab() {
  const { authFetch, user } = useAuth();
  // LOCAL month — with getUTC* an IST user opening this on the 1st before
  // 05:30 landed on the previous month (and "next" was disabled for the
  // actual current month). The hook also flips it when the month ends.
  const currentMonth = useCurrentMonth();
  const [month, setMonth] = useState(currentMonth);
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  // The month the loaded budgets belong to, and its total personal spend.
  const [loaded, setLoaded] = useState<{ month: string; totalSpent: number } | null>(null);
  const [base, setBase] = useState("INR");
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the form is editing an existing budget rather than adding one.
  const [editing, setEditing] = useState<BudgetItem | null>(null);
  // Months can be stepped faster than they load; only the latest answer lands.
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/budgets?month=${month}`);
      const data = await res.json().catch(() => ({}));
      if (request !== requestRef.current) return;
      setBudgets(data.budgets ?? []);
      setLoaded(
        res.ok
          ? { month, totalSpent: typeof data.totalSpent === "number" ? data.totalSpent : 0 }
          : null
      );
    } catch {
      // network failure — keep the last list
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [authFetch, month]);

  // Also reload when the month rolls over, so a view left open on the month
  // that just ended shows its final numbers.
  useEffect(() => {
    load();
  }, [load, currentMonth]);

  useEffect(() => {
    getBaseCurrency(authFetch).then(setBase);
  }, [authFetch]);

  const overall = budgets.find((b) => b.scope === "overall");
  const categoryBudgets = budgets.filter((b) => b.scope === "category");
  const usedCategories = new Set(categoryBudgets.map((b) => b.category));
  const isCurrent = month === currentMonth;
  const finished = month < currentMonth;

  const underBudget =
    !loading &&
    loaded?.month === month &&
    cameInUnderBudget(month, currentMonth, budgets, loaded.totalSpent);

  const userId = user?.userId;
  useEffect(() => {
    if (underBudget && userId) celebrateUnderBudgetOnce(userId, month, monthName(month));
  }, [underBudget, userId, month]);

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }
  function openEdit(b: BudgetItem) {
    setEditing(b);
    setShowAdd(true);
  }

  async function handleDelete(b: BudgetItem) {
    const name = b.scope === "overall" ? "your overall monthly budget" : `the ${b.category} budget`;
    if (!await confirmDialog(`Delete ${name}? Your spending stays as it is.`)) return;
    await authFetch(`/api/projects/expense-tracker/budgets/${b._id}`, { method: "DELETE" });
    load();
  }

  const menuFor = (b: BudgetItem, title: string) => (
    <RowMenu
      label={`Actions for the ${title} budget`}
      title={`${title} budget`}
      items={[
        { label: "Change limit", icon: <Pencil />, onSelect: () => openEdit(b) },
        { label: "Delete budget", icon: <Trash2 />, destructive: true, onSelect: () => handleDelete(b) },
      ]}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <ArrowBtn
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            dir="left"
            label={`Previous month, ${monthLabel(shiftMonth(month, -1))}`}
          />
          <div className="min-w-[150px] text-center">
            <h2 className="text-base font-semibold text-zinc-50" aria-live="polite">
              {monthLabel(month)}
            </h2>
            {underBudget && (
              <span
                className="splitzy-pop-in mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-[#5cf2b5]"
                style={{
                  borderColor: "rgba(92, 242, 181, 0.45)",
                  background: "rgba(92, 242, 181, 0.12)",
                  boxShadow: "0 0 18px -4px rgba(92, 242, 181, 0.55)",
                }}
              >
                Under budget
                <PartyPopper aria-hidden="true" className="h-3 w-3" />
              </span>
            )}
          </div>
          <ArrowBtn
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            dir="right"
            disabled={month >= currentMonth}
            label={`Next month, ${monthLabel(shiftMonth(month, 1))}`}
          />
          {!isCurrent && (
            <button
              type="button"
              onClick={() => setMonth(currentMonth)}
              className="ml-1 inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              Back to this month
            </button>
          )}
        </div>
        <ActionButton
          onClick={() => (showAdd && !editing ? setShowAdd(false) : openAdd())}
          aria-expanded={showAdd && !editing}
        >
          <span aria-hidden="true">+</span> Add budget
        </ActionButton>
      </div>

      {showAdd && (
        <BudgetForm
          // The form seeds its state in useState initialisers, which do not
          // re-run on prop change — without a key, clicking Edit on a second
          // budget while the form is already open kept the first one's amount
          // and PATCHed it onto the second.
          key={editing?._id ?? "new"}
          editing={editing}
          hasOverall={!!overall}
          usedCategories={usedCategories}
          onClose={() => { setShowAdd(false); setEditing(null); }}
          onSaved={() => {
            setShowAdd(false);
            setEditing(null);
            load();
          }}
        />
      )}

      {loading && budgets.length === 0 ? (
        <BudgetsSkeleton />
      ) : budgets.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<Target />}
            title="No budgets yet"
            text="Set a monthly cap, or one per category like Groceries or Dining Out. We'll warn you at 80% so there are no surprises."
            action={showAdd ? undefined : { label: "Set a monthly budget", onClick: openAdd }}
          />
        </div>
      ) : (
        <div
          className={cn(
            "flex flex-col gap-5 transition-opacity duration-200",
            loading && "opacity-60"
          )}
          aria-busy={loading || undefined}
        >
          {overall ? (
            <OverallCard
              budget={overall}
              base={base}
              month={month}
              isCurrent={isCurrent}
              finished={finished}
              underBudget={underBudget}
              menu={menuFor(overall, "overall")}
            />
          ) : (
            <button
              type="button"
              onClick={openAdd}
              className="glass flex min-h-[64px] items-center gap-3 rounded-2xl px-5 py-4 text-left transition-transform active:scale-[0.99] motion-reduce:active:scale-100"
              style={{ borderStyle: "dashed" }}
            >
              <Target aria-hidden="true" className="h-6 w-6 shrink-0 text-brand-300" />
              <span>
                <span className="block text-sm font-semibold text-zinc-100">Add an overall cap</span>
                <span className="block text-xs text-zinc-400">
                  One limit for everything you spend in a month.
                </span>
              </span>
            </button>
          )}
          {categoryBudgets.length > 0 && (
            <section className="flex flex-col gap-3">
              <ListLabel>By category</ListLabel>
              <div className="grid gap-3 sm:grid-cols-2">
                {categoryBudgets.map((b) => (
                  <CategoryBudgetCard
                    key={b._id}
                    budget={b}
                    base={base}
                    isCurrent={isCurrent}
                    menu={menuFor(b, b.category ?? "category")}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function OverallCard({
  budget: b,
  base,
  month,
  isCurrent,
  finished,
  underBudget,
  menu,
}: {
  budget: BudgetItem;
  base: string;
  month: string;
  isCurrent: boolean;
  finished: boolean;
  underBudget: boolean;
  menu: React.ReactNode;
}) {
  const titleId = useId();
  const pct = Math.round(b.pct * 100);
  // "over" starts at 100%, so the limit can be reached with nothing over it.
  const over = b.status === "over";
  const overBy = Math.max(0, -b.remaining);
  const daysLeft = daysLeftThisMonth();

  let note: string;
  if (finished) {
    note = underBudget
      ? `You stayed under budget in ${monthName(month)}. Nicely done!`
      : over
        ? `${monthName(month)} ${
            overBy > 0 ? `went ${headlineMoney(overBy, base)} over` : "hit the limit"
          }. Every month is a fresh start.`
        : `${monthName(month)} is closed.`;
  } else if (over) {
    note = "You've reached the limit. Go easy on the extras until the 1st.";
  } else if (isCurrent) {
    const perDay = b.remaining / daysLeft;
    note =
      daysLeft === 1
        ? `${headlineMoney(b.remaining, base)} to spend on the last day of the month.`
        : `About ${headlineMoney(perDay, base)} a day for the ${daysLeft} days left.`;
  } else {
    note = `${pct}% of the limit used.`;
  }

  return (
    <section
      aria-labelledby={titleId}
      className="glass relative overflow-hidden rounded-[28px] p-5 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full opacity-50 blur-3xl sm:left-32"
        style={{
          background: `radial-gradient(circle, ${
            over ? "rgba(255,107,138,0.5)" : b.status === "warn" ? "rgba(255,196,107,0.45)" : "rgba(139,124,255,0.5)"
          }, transparent 70%)`,
        }}
      />
      <div className="absolute right-2 top-2">{menu}</div>
      <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:gap-8">
        <Ring
          value={b.pct}
          size="lg"
          colors={RING_COLORS[b.status]}
          label={`${pct}% of the ${headlineMoney(b.limit, base)} monthly budget spent`}
        >
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Spent</span>
          <span className="text-2xl font-semibold tabular-nums text-white">
            {headlineMoney(b.spent, base)}
          </span>
          <span className="text-xs tabular-nums text-zinc-400">of {headlineMoney(b.limit, base)}</span>
        </Ring>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h3 id={titleId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            Monthly budget
          </h3>
          <p
            className={cn(
              "mt-2 text-3xl font-semibold tabular-nums tracking-tight",
              over ? "text-[#ff8fab]" : "text-zinc-50"
            )}
          >
            {overBy > 0
              ? `${headlineMoney(overBy, base)} over`
              : over
                ? "Limit reached"
                : `${headlineMoney(b.remaining, base)} left`}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{note}</p>
          <p className={cn("mt-3 text-xs font-semibold tabular-nums", STATUS_TEXT[b.status])}>
            {pct}% used
          </p>
          {/* Close to the limit or past it, this month: offer the coach. */}
          {isCurrent && b.status !== "ok" && (
            <AskCoachLink
              question={budgetQuestion("overall", b.status)}
              ariaLabel="Ask coach about the overall budget"
              className="-mb-2 mt-1 sm:-ml-2"
            />
          )}
        </div>
      </div>
    </section>
  );
}

function CategoryBudgetCard({
  budget: b,
  base,
  isCurrent,
  menu,
}: {
  budget: BudgetItem;
  base: string;
  isCurrent: boolean;
  menu: React.ReactNode;
}) {
  const title = b.category ?? "Category";
  const pct = Math.round(b.pct * 100);
  const over = b.remaining < 0;

  return (
    <div
      className="glass flex items-center gap-4 rounded-2xl py-3 pl-4 pr-2"
      style={b.status === "over" ? { borderColor: "rgba(255, 107, 138, 0.4)" } : undefined}
    >
      <Ring
        value={b.pct}
        size="sm"
        colors={RING_COLORS[b.status]}
        label={`${title}: ${pct}% of budget used`}
      >
        <CategoryBadge category={title} size="sm" decorative />
      </Ring>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-semibold text-zinc-100">{title}</span>
          <span className={cn("shrink-0 text-xs font-semibold tabular-nums", STATUS_TEXT[b.status])}>
            {pct}%
          </span>
        </div>
        <div className="mt-0.5 text-sm tabular-nums text-zinc-200">
          {formatMoney(b.spent, base)}
          <span className="text-zinc-500"> of {headlineMoney(b.limit, base)}</span>
        </div>
        <div className={cn("mt-0.5 text-xs", over ? "text-[#ff8fab]" : "text-zinc-400")}>
          {over
            ? `${formatMoney(Math.abs(b.remaining), base)} over`
            : b.status === "warn"
              ? `Only ${formatMoney(b.remaining, base)} left`
              : `${formatMoney(b.remaining, base)} left`}
        </div>
        {isCurrent && b.status !== "ok" && (
          <AskCoachLink
            question={budgetQuestion(title, b.status)}
            ariaLabel={`Ask coach about the ${title} budget`}
            className="-mb-3 -ml-2"
          />
        )}
      </div>
      {menu}
    </div>
  );
}

function BudgetsSkeleton() {
  return (
    <div role="status" aria-label="Loading budgets" className="flex flex-col gap-5">
      <div className="glass flex flex-col items-center gap-5 rounded-[28px] p-6 sm:flex-row sm:gap-8">
        <Skeleton circle className="h-[140px] w-[140px]" />
        <div className="flex w-full flex-1 flex-col items-center gap-3 sm:items-start">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-8 w-44 rounded-xl" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass flex items-center gap-4 rounded-2xl p-4">
            <Skeleton circle className="h-14 w-14" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">Loading budgets…</span>
    </div>
  );
}

function BudgetForm({
  editing,
  hasOverall,
  usedCategories,
  onClose,
  onSaved,
}: {
  editing: BudgetItem | null;
  hasOverall: boolean;
  usedCategories: Set<string | null>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  // When editing a category budget its own category is still "available" —
  // it's taken by the very budget being edited.
  const availableCategories = CATEGORIES.filter(
    (c) => !usedCategories.has(c) || c === editing?.category
  );
  const [scope, setScope] = useState<"overall" | "category">(
    editing ? editing.scope : hasOverall ? "category" : "overall"
  );
  const [category, setCategory] = useState<string>(
    editing?.category ?? availableCategories[0] ?? ""
  );
  const [amount, setAmount] = useState(editing ? String(editing.limit) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountId = useId();
  const categoryId = useId();

  async function submit() {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) return setError("Enter a limit above zero");
    if (scope === "category" && !category) return setError("Pick a category");
    setSaving(true);
    setError(null);
    try {
      // Scope and category are fixed once a budget exists — the update
      // endpoint only takes the limit. Delete and re-add to move a budget.
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/budgets/${editing._id}`
          : "/api/projects/expense-tracker/budgets",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editing
              ? { amount: amt }
              : {
                  scope,
                  category: scope === "category" ? category : undefined,
                  amount: amt,
                }
          ),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Couldn't save the budget");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the budget");
      setSaving(false);
    }
  }

  const field =
    "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";

  return (
    <FormPanel
      title={
        editing
          ? `Change the ${editing.scope === "overall" ? "overall" : editing.category} limit`
          : "New monthly budget"
      }
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {/* Scope is fixed for an existing budget — only the limit changes. */}
        {!editing && (
          <div role="radiogroup" aria-label="Budget type" className="flex gap-2">
            <ScopeBtn active={scope === "overall"} disabled={hasOverall} onClick={() => setScope("overall")}>
              Overall {hasOverall && "(already set)"}
            </ScopeBtn>
            <ScopeBtn active={scope === "category"} onClick={() => setScope("category")}>
              One category
            </ScopeBtn>
          </div>
        )}

        {!editing && scope === "category" && (
          <div>
            <label htmlFor={categoryId} className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
              Category
            </label>
            <div className="flex items-center gap-2">
              {category && <CategoryBadge category={category} size="md" decorative />}
              <select
                id={categoryId}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={field}
              >
                {availableCategories.length === 0 ? (
                  <option value="">Every category already has a budget</option>
                ) : (
                  availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        )}

        <div>
          <label htmlFor={amountId} className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
            Monthly limit
          </label>
          <input
            id={amountId}
            type="number"
            inputMode="decimal"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 15000"
            autoFocus={!!editing}
            className={field}
          />
        </div>

        {error && (
          <p role="alert" className="text-xs text-[#ff8fab]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <ActionButton variant="glass" onClick={onClose}>
            Cancel
          </ActionButton>
          <ActionButton
            type="submit"
            disabled={saving || (!editing && scope === "category" && availableCategories.length === 0)}
          >
            {saving ? "Saving…" : editing ? "Save limit" : "Add budget"}
          </ActionButton>
        </div>
      </form>
    </FormPanel>
  );
}

function ScopeBtn({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "min-h-[44px] flex-1 rounded-xl px-3 py-2 text-sm font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40",
        active ? "glass-active text-white" : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
      )}
    >
      {children}
    </button>
  );
}

function ArrowBtn({
  onClick,
  dir,
  disabled,
  label,
}: {
  onClick: () => void;
  dir: "left" | "right";
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="glass inline-flex h-11 w-11 items-center justify-center rounded-full text-zinc-300 transition-[transform,color] hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 disabled:active:scale-100 motion-reduce:active:scale-100"
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
      </svg>
    </button>
  );
}
