"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Pause, Pencil, Play, Repeat, Trash2 } from "lucide-react";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { SUPPORTED_CURRENCIES, formatMoney } from "../../../../modules/expense-tracker/currencies";
import { showAlert, confirmDialog } from "../dialog";
import {
  CategoryBadge,
  EmptyState,
  RowMenu,
  SkeletonList,
  categoryIcon,
  dayLabel,
  headlineMoney,
} from "../ui";
import { ActionButton, FormPanel, TabHeader } from "../components/tabs/TabChrome";

type Rule = {
  _id: string;
  template: {
    amount: number;
    currency: string;
    category: string;
    description: string;
    direction: "expense" | "income";
    accountId: string | null;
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

type AccountLite = { _id: string; name: string };

const fmtDate = (s: string) =>
  new Date(s).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const CADENCE_LABEL: Record<Rule["cadence"], string> = {
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};

// What one occurrence costs per month, to sum rules of mixed cadence.
const PER_MONTH: Record<Rule["cadence"], number> = {
  weekly: 52 / 12,
  monthly: 1,
  yearly: 1 / 12,
};

export function RecurringTab() {
  const { authFetch } = useAuth();
  const [rules, setRules] = useState<Rule[]>([]);
  const [accounts, setAccounts] = useState<AccountLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the form is editing an existing rule rather than adding one.
  const [editing, setEditing] = useState<Rule | null>(null);
  // Rule id with an in-flight mutation — a double-click on "Post now" would
  // otherwise post the same occurrence twice.
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/recurring");
      const data = await res.json().catch(() => ({}));
      setRules(data.recurring ?? []);
    } catch {
      // network failure — keep the last list
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Accounts only feed the picker and the "posts to" label — a failure here
  // must not stop the rules themselves from rendering.
  useEffect(() => {
    authFetch("/api/projects/expense-tracker/accounts")
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts ?? []))
      .catch(() => {});
  }, [authFetch]);

  async function post(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/recurring/${id}/post`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn’t post this bill");
      }
      await load();
    } catch {
      showAlert("Network error — the bill was not posted.");
    } finally {
      setBusyId(null);
    }
  }
  async function toggleActive(r: Rule) {
    if (busyId) return;
    setBusyId(r._id);
    try {
      await authFetch(`/api/projects/expense-tracker/recurring/${r._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !r.active }),
      });
      await load();
    } catch {
      showAlert("Network error — rule not updated.");
    } finally {
      setBusyId(null);
    }
  }
  async function remove(id: string) {
    if (busyId) return;
    if (!await confirmDialog("Delete this recurring bill? Anything it already posted stays.")) return;
    setBusyId(id);
    try {
      await authFetch(`/api/projects/expense-tracker/recurring/${id}`, { method: "DELETE" });
      await load();
    } catch {
      showAlert("Network error — rule not deleted.");
    } finally {
      setBusyId(null);
    }
  }

  const dueCount = rules.filter((r) => r.due && r.active && !r.autoPost).length;
  // A monthly figure only when every active bill shares one currency — there
  // is no conversion here, and a mixed sum would be made up. Group rules post
  // the whole bill, not the user's share, so they stay out of it.
  const activeBills = rules.filter(
    (r) => r.active && r.template.direction === "expense" && !r.groupName
  );
  const billCurrencies = new Set(activeBills.map((r) => r.template.currency));
  const monthlyBills =
    activeBills.length > 0 && billCurrencies.size === 1
      ? {
          total: activeBills.reduce((s, r) => s + r.template.amount * PER_MONTH[r.cadence], 0),
          currency: activeBills[0].template.currency,
        }
      : null;

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <TabHeader
        title="Recurring & subscriptions"
        subtitle={
          <>
            Rent, EMIs and subscriptions — posted for you, or waiting for a tap.
            {dueCount > 0 && (
              <span className="ml-1 font-medium text-amber-300">
                {dueCount === 1 ? "1 bill is due now." : `${dueCount} bills are due now.`}
              </span>
            )}
          </>
        }
        actions={
          <ActionButton
            onClick={() => (showAdd && !editing ? setShowAdd(false) : openAdd())}
            aria-expanded={showAdd && !editing}
          >
            <span aria-hidden="true">+</span> Add recurring
          </ActionButton>
        }
      />

      {monthlyBills && (
        <div className="glass flex items-center gap-4 rounded-2xl px-5 py-4">
          <Repeat aria-hidden="true" className="h-6 w-6 shrink-0 text-brand-300" />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Your bills each month
            </div>
            <div className="text-2xl font-semibold tabular-nums tracking-tight text-zinc-50">
              ≈ {headlineMoney(monthlyBills.total, monthlyBills.currency)}
            </div>
          </div>
          <div className="ml-auto text-right text-xs text-zinc-400">
            {activeBills.length} active {activeBills.length === 1 ? "bill" : "bills"}
          </div>
        </div>
      )}

      {showAdd && (
        <RuleForm
          // Remount when the target changes so the fields re-initialize from
          // the rule being edited instead of keeping the previous one's values.
          key={editing?._id ?? "new"}
          editing={editing}
          accounts={accounts}
          onClose={() => { setShowAdd(false); setEditing(null); }}
          onSaved={() => { setShowAdd(false); setEditing(null); load(); }}
        />
      )}

      {loading && rules.length === 0 ? (
        <SkeletonList rows={4} label="Loading recurring bills" />
      ) : rules.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<Repeat />}
            title="No repeating bills yet"
            text="Add rent, an EMI or a subscription like Netflix once — Splitzy remembers it every week, month or year."
            action={showAdd ? undefined : { label: "Add a recurring bill", onClick: openAdd }}
          />
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-busy={loading || undefined}>
          {rules.map((r) => {
            const income = r.template.direction === "income";
            const dueNow = r.due && r.active;
            return (
              <li
                key={r._id}
                className={cn(
                  "glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl py-3 pl-4 pr-2",
                  !r.active && "opacity-60"
                )}
                style={dueNow ? { borderColor: "rgba(251, 191, 36, 0.45)" } : undefined}
              >
                <CategoryBadge category={r.template.category} size="md" decorative />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold text-zinc-100">{r.template.description}</span>
                    {r.groupName && (
                      <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-medium text-brand-300">
                        {r.groupName}
                      </span>
                    )}
                    {income && (
                      <span className="rounded-full bg-[#5cf2b5]/10 px-2 py-0.5 text-[10px] font-medium text-[#5cf2b5]">income</span>
                    )}
                    {r.autoPost && (
                      <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-medium text-brand-300">auto</span>
                    )}
                    {!r.active && (
                      <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-zinc-300">paused</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-400">
                    {r.template.category} · {CADENCE_LABEL[r.cadence].toLowerCase()} ·{" "}
                    {r.active ? (
                      dueNow ? (
                        <span className="font-medium text-amber-300">due now</span>
                      ) : (
                        `next ${dayLabel(r.nextRunAt) || fmtDate(r.nextRunAt)}`
                      )
                    ) : (
                      "paused"
                    )}
                    {r.endDate && <span> · ends {fmtDate(r.endDate)}</span>}
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-base font-semibold tabular-nums",
                    income ? "text-[#5cf2b5]" : "text-zinc-100"
                  )}
                >
                  {income ? "+" : ""}
                  {formatMoney(r.template.amount, r.template.currency)}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {dueNow && !r.autoPost && (
                    <button
                      type="button"
                      onClick={() => post(r._id)}
                      disabled={busyId !== null}
                      className="min-h-[44px] rounded-xl bg-amber-400/15 px-3 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/25 disabled:opacity-50"
                    >
                      {busyId === r._id ? "Posting…" : "Post now"}
                    </button>
                  )}
                  <RowMenu
                    label={`Actions for ${r.template.description}`}
                    title={r.template.description}
                    items={[
                      {
                        label: r.active ? "Pause" : "Resume",
                        icon: r.active ? <Pause /> : <Play />,
                        disabled: busyId !== null,
                        onSelect: () => toggleActive(r),
                      },
                      {
                        label: "Edit",
                        icon: <Pencil />,
                        onSelect: () => { setEditing(r); setShowAdd(true); },
                      },
                      {
                        label: "Delete",
                        icon: <Trash2 />,
                        destructive: true,
                        disabled: busyId !== null,
                        onSelect: () => remove(r._id),
                      },
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RuleForm({
  editing,
  accounts,
  onClose,
  onSaved,
}: {
  editing: Rule | null;
  accounts: AccountLite[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [direction, setDirection] = useState<"expense" | "income">(editing?.template.direction ?? "expense");
  const [amount, setAmount] = useState(editing ? String(editing.template.amount) : "");
  const [currency, setCurrency] = useState(editing?.template.currency ?? "INR");
  const [category, setCategory] = useState<string>(editing?.template.category ?? CATEGORIES[0]);
  const [description, setDescription] = useState(editing?.template.description ?? "");
  const [cadence, setCadence] = useState<"weekly" | "monthly" | "yearly">(editing?.cadence ?? "monthly");
  // For an existing rule the start date is its next run — fixed context, since
  // the update endpoint cannot move it.
  const [startDate, setStartDate] = useState(editing ? editing.nextRunAt.slice(0, 10) : localISODate());
  const [endDate, setEndDate] = useState(editing?.endDate ? editing.endDate.slice(0, 10) : "");
  const [accountId, setAccountId] = useState(editing?.template.accountId ?? "");
  const [autoPost, setAutoPost] = useState(editing?.autoPost ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = {
    amount: useId(),
    category: useId(),
    description: useId(),
    account: useId(),
    cadence: useId(),
    start: useId(),
    end: useId(),
    endHint: useId(),
  };

  const categoryList = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
  // An archived account is missing from the picker list but the rule still
  // posts to it, so fall back to a neutral label instead of "no account".
  const editingAccount = accountId
    ? accounts.find((a) => a._id === accountId)?.name ?? "an account"
    : null;

  useEffect(() => {
    if (editing) return;
    authFetch("/api/projects/expense-tracker/prefs")
      .then((r) => r.json())
      .then((d) => d.prefs?.baseCurrency && setCurrency(d.prefs.baseCurrency))
      .catch(() => {});
  }, [authFetch, editing]);

  function changeDirection(d: "expense" | "income") {
    setDirection(d);
    const list = d === "income" ? INCOME_CATEGORIES : CATEGORIES;
    setCategory((c) => ((list as readonly string[]).includes(c) ? c : list[0]));
  }

  async function submit() {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) return setError("Enter an amount above zero");
    if (!description.trim()) return setError("Add a short description, like “Rent”");
    // An end date before the first/next run leaves the rule with no occurrences
    // at all — the engine just retires it on the next sweep.
    if (endDate && endDate < startDate) {
      return setError(editing ? "End date is before the next run" : "End date is before the start date");
    }
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/recurring/${editing._id}`
          : "/api/projects/expense-tracker/recurring",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          // Direction, currency, start date and account are fixed once a rule
          // exists — the update endpoint accepts none of them.
          body: JSON.stringify(
            editing
              ? {
                  amount: amt,
                  category,
                  description: description.trim(),
                  cadence,
                  autoPost,
                  endDate: endDate || null,
                }
              : {
                  amount: amt,
                  currency,
                  category,
                  description: description.trim(),
                  direction,
                  cadence,
                  startDate,
                  autoPost,
                  accountId: accountId || null,
                  endDate: endDate || null,
                }
          ),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Couldn't save the rule");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the rule");
      setSaving(false);
    }
  }

  const input = "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";
  const labelCls = "mb-1 block text-[11px] uppercase tracking-wider text-zinc-400";

  return (
    <FormPanel
      title={editing ? `Edit ${editing.template.description}` : "New recurring bill"}
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editing ? (
          <div className="rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-zinc-400">
            <span className="capitalize text-zinc-200">{editing.template.direction}</span> ·{" "}
            {editing.template.currency} · next {fmtDate(editing.nextRunAt)} · posts to{" "}
            {editingAccount ?? "no account"}
            <div className="mt-0.5 text-[11px] text-zinc-500">
              To change these, delete the rule and add it again.
            </div>
          </div>
        ) : (
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-2">
            {(["expense", "income"] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={direction === d}
                onClick={() => changeDirection(d)}
                className={cn(
                  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold capitalize transition-all",
                  direction === d
                    ? d === "income"
                      ? "bg-[#5cf2b5]/15 text-[#5cf2b5]"
                      : "glass-active text-white"
                    : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
                )}
              >
                {d === "income" ? (
                  <>
                    <ArrowDownLeft aria-hidden="true" className="h-4 w-4" /> Income
                  </>
                ) : (
                  <>
                    <ArrowUpRight aria-hidden="true" className="h-4 w-4" /> Expense
                  </>
                )}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.amount} className={labelCls}>Amount</label>
            <div className="flex">
              <input
                id={ids.amount}
                type="number"
                inputMode="decimal"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={cn(input, !editing && "rounded-r-none")}
              />
              {!editing && (
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  aria-label="Currency"
                  className="min-h-[44px] rounded-r-xl border border-l-0 border-zinc-800 bg-zinc-900/80 px-2 text-xs text-zinc-300 focus:border-brand-500 focus:outline-none"
                >
                  {SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
            </div>
          </div>
          <div>
            <label htmlFor={ids.category} className={labelCls}>Category</label>
            <div className="flex items-center gap-2">
              <CategoryBadge category={category} size="md" decorative />
              <select id={ids.category} value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
                {categoryList.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div>
          <label htmlFor={ids.description} className={labelCls}>Description</label>
          <input id={ids.description} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Netflix, Rent, Car EMI" className={input} />
        </div>

        {!editing && accounts.length > 0 && (
          <div>
            <label htmlFor={ids.account} className={labelCls}>
              Account <span className="normal-case text-zinc-500">(each bill moves its balance)</span>
            </label>
            <select id={ids.account} value={accountId} onChange={(e) => setAccountId(e.target.value)} className={input}>
              <option value="">No account</option>
              {accounts.map((a) => (
                <option key={a._id} value={a._id}>{a.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={ids.cadence} className={labelCls}>Repeats</label>
            <select id={ids.cadence} value={cadence} onChange={(e) => setCadence(e.target.value as typeof cadence)} className={input}>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
              <option value="yearly">Every year</option>
            </select>
          </div>
          {!editing && (
            <div>
              <label htmlFor={ids.start} className={labelCls}>Starts on</label>
              <input id={ids.start} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={input} />
            </div>
          )}
          <div>
            <label htmlFor={ids.end} className={labelCls}>
              Ends on <span className="normal-case text-zinc-500">(optional)</span>
            </label>
            <input
              id={ids.end}
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-describedby={ids.endHint}
              className={input}
            />
          </div>
        </div>
        <p id={ids.endHint} className="-mt-1 text-[11px] text-zinc-500">
          The last day a bill can post — the rule pauses itself after that.
        </p>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl bg-white/[0.04] px-3 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={autoPost}
            onChange={(e) => setAutoPost(e.target.checked)}
            className="h-5 w-5 accent-brand-500"
          />
          <span>
            Post it for me automatically
            <span className="block text-[11px] text-zinc-500">
              Otherwise it waits here with a “Post now” button.
            </span>
          </span>
        </label>

        {error && <p role="alert" className="text-xs text-[#ff8fab]">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <ActionButton variant="glass" onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Add rule"}
          </ActionButton>
        </div>
      </form>
    </FormPanel>
  );
}
