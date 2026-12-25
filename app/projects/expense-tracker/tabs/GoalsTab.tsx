"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Flag, PartyPopper, Pencil, TreePalm, Trash2 } from "lucide-react";
import { cn } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { showAlert, confirmDialog } from "../dialog";
import { EmptyState, Ring, RowMenu, Skeleton, celebrate, headlineMoney } from "../ui";
import {
  ActionButton,
  FormPanel,
  ListLabel,
  TabHeader,
  TextToggle,
} from "../components/tabs/TabChrome";

type Goal = {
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
  archived: boolean;
};
type AccountLite = { _id: string; name: string };

const OWED = "#5cf2b5";
const DONE_COLORS: [string, string] = [OWED, "#5ee7ff"];

export function GoalsTab() {
  const { authFetch } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [accounts, setAccounts] = useState<AccountLite[]>([]);
  const [base, setBase] = useState("INR");
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the form is editing an existing goal rather than adding one.
  const [editing, setEditing] = useState<Goal | null>(null);
  // The list route drops archived goals unless asked for them by name.
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/goals${showArchived ? "?archived=true" : ""}`
      );
      const data = await res.json().catch(() => ({}));
      setGoals(data.goals ?? []);
    } catch {
      // network failure — keep last list
    } finally {
      setLoading(false);
    }
  }, [authFetch, showArchived]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/prefs")
      .then((r) => r.json())
      .then((d) => d.prefs?.baseCurrency && setBase(d.prefs.baseCurrency))
      .catch(() => {});
    authFetch("/api/projects/expense-tracker/accounts")
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts ?? []))
      .catch(() => {});
  }, [authFetch]);

  const [busyId, setBusyId] = useState<string | null>(null);

  /** Positive adds to the goal; negative takes money back out. */
  async function contribute(g: Goal, amount: number): Promise<boolean> {
    if (busyId) return false;
    if (!Number.isFinite(amount) || amount === 0) {
      showAlert("Enter an amount above zero");
      return false;
    }
    setBusyId(g._id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/goals/${g._id}/contribute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? (amount > 0 ? "Couldn't add that amount" : "Couldn't take that amount out"));
        await load();
        return false;
      }
      // The route returns the stored goal; fall back to our own sum if not.
      const savedNow =
        typeof data.goal?.savedAmount === "number" ? data.goal.savedAmount : g.saved + amount;
      const target = typeof data.goal?.target === "number" ? data.goal.target : g.target;
      if (amount > 0 && !g.complete && target > 0 && savedNow >= target) {
        celebrate({ message: `${g.name}: goal reached!` });
      }
      await load();
      return true;
    } catch {
      showAlert("Network error — nothing was saved.");
      return false;
    } finally {
      setBusyId(null);
    }
  }
  async function remove(g: Goal) {
    if (busyId) return;
    if (!await confirmDialog(`Delete "${g.name}"? Its progress goes with it.`)) return;
    setBusyId(g._id);
    try {
      await authFetch(`/api/projects/expense-tracker/goals/${g._id}`, { method: "DELETE" });
      await load();
    } catch {
      showAlert("Network error — goal not deleted.");
    } finally {
      setBusyId(null);
    }
  }

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }

  const active = goals.filter((g) => !g.archived);
  const totalSaved = active.reduce((s, g) => s + g.saved, 0);
  const totalTarget = active.reduce((s, g) => s + g.target, 0);

  return (
    <div className="flex flex-col gap-6">
      <TabHeader
        title="Savings goals"
        subtitle={
          active.length > 0 && totalTarget > 0
            ? `${headlineMoney(totalSaved, base)} saved of ${headlineMoney(totalTarget, base)} across ${active.length} ${active.length === 1 ? "goal" : "goals"}.`
            : "Pick a target, chip in when you can, and see what to put aside each month."
        }
        actions={
          <ActionButton
            onClick={() => (showAdd && !editing ? setShowAdd(false) : openAdd())}
            aria-expanded={showAdd && !editing}
          >
            <span aria-hidden="true">+</span> New goal
          </ActionButton>
        }
      />

      {showAdd && (
        // Keyed so picking Edit while the form is already open reloads the
        // prefill instead of keeping the previous goal's values.
        <GoalForm
          key={editing?._id ?? "new"}
          editing={editing}
          accounts={accounts}
          onClose={() => { setShowAdd(false); setEditing(null); }}
          onSaved={() => { setShowAdd(false); setEditing(null); load(); }}
        />
      )}

      <ListLabel
        right={
          <TextToggle pressed={showArchived} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Hide archived" : "Show archived"}
          </TextToggle>
        }
      >
        {showArchived ? "All goals" : "Active goals"}
      </ListLabel>

      {loading ? (
        <div role="status" aria-label="Loading goals" className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="glass flex items-center gap-4 rounded-2xl p-5">
              <Skeleton circle className="h-24 w-24" />
              <div className="flex flex-1 flex-col gap-2.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
          <span className="sr-only">Loading goals…</span>
        </div>
      ) : goals.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<TreePalm />}
            title={showArchived ? "No goals here" : "No savings goals yet"}
            text="An emergency fund, a Goa trip, a new phone — give it a name and a target, and watch the ring fill up."
            action={showAdd ? undefined : { label: "Start a goal", onClick: openAdd }}
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {goals.map((g) => (
            <GoalCard
              key={g._id}
              goal={g}
              base={base}
              busy={busyId === g._id}
              onContribute={contribute}
              onEdit={() => { setEditing(g); setShowAdd(true); }}
              onDelete={() => remove(g)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function GoalCard({
  goal: g,
  base,
  busy,
  onContribute,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  base: string;
  busy: boolean;
  onContribute: (g: Goal, amount: number) => Promise<boolean>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [amount, setAmount] = useState("");
  const amountId = useId();
  const pct = Math.round(g.pct * 100);
  const linked = !!g.linkedAccountId;
  const canChipIn = !linked && !g.archived;
  const left = Math.max(0, g.target - g.saved);
  const parsed = parseFloat(amount);
  const valid = Number.isFinite(parsed) && parsed > 0;

  async function submit(sign: 1 | -1) {
    if (!valid) return;
    if (await onContribute(g, sign * parsed)) setAmount("");
  }

  return (
    <div
      className={cn(
        "glass relative flex flex-col gap-4 rounded-2xl p-5",
        g.archived && "opacity-60"
      )}
      style={g.complete && !g.archived ? { borderColor: "rgba(92, 242, 181, 0.4)" } : undefined}
    >
      <div className="absolute right-2 top-2">
        <RowMenu
          label={`Actions for ${g.name}`}
          title={g.name}
          items={[
            { label: "Edit goal", icon: <Pencil />, onSelect: onEdit },
            { label: "Delete goal", icon: <Trash2 />, destructive: true, onSelect: onDelete },
          ]}
        />
      </div>
      <div className="flex items-center gap-4 pr-10">
        <Ring
          value={Math.min(g.pct, 1)}
          size="md"
          colors={g.complete ? DONE_COLORS : undefined}
          label={`${g.name}: ${pct}% saved`}
        >
          {g.complete ? (
            <PartyPopper aria-hidden="true" className="h-8 w-8 text-[#5cf2b5]" />
          ) : (
            <span className="text-lg font-semibold tabular-nums text-white">{pct}%</span>
          )}
        </Ring>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate font-semibold text-zinc-100">{g.name}</h3>
            {g.archived && (
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                archived
              </span>
            )}
            {linked && (
              <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-medium text-brand-300">
                linked
              </span>
            )}
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-zinc-50">
            {headlineMoney(g.saved, base)}
            <span className="ml-1 text-xs font-normal text-zinc-400">
              of {headlineMoney(g.target, base)}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">
            {g.complete ? (
              <span className="font-medium text-[#5cf2b5]">Goal reached — well done!</span>
            ) : (
              <>
                {formatMoney(left, base)} to go
                {g.deadline && (
                  <>
                    {" "}by{" "}
                    {new Date(g.deadline).toLocaleDateString("en-US", {
                      month: "short",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </>
                )}
              </>
            )}
          </div>
          {g.monthlyNeeded != null && !g.complete && (
            <div className="mt-1 text-xs font-medium text-amber-300">
              Put aside {formatMoney(g.monthlyNeeded, base)} a month
            </div>
          )}
        </div>
      </div>

      {canChipIn && (
        <div className="flex flex-col gap-2">
          {!g.complete && left > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Quick amounts">
              {[500, 1000, 5000]
                .filter((n) => n < left)
                .map((n) => (
                  <Chip key={n} onClick={() => setAmount(String(n))}>
                    +{headlineMoney(n, base)}
                  </Chip>
                ))}
              <Chip onClick={() => setAmount(String(Math.round(left * 100) / 100))}>
                <Flag aria-hidden="true" className="h-3.5 w-3.5" />
                Finish it
              </Chip>
            </div>
          )}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!g.complete) submit(1);
            }}
          >
            <label htmlFor={amountId} className="sr-only">
              Amount for {g.name}
            </label>
            <input
              id={amountId}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none"
            />
            {g.saved > 0 && (
              <ActionButton
                variant="glass"
                disabled={!valid || busy}
                onClick={() => submit(-1)}
                className="shrink-0 px-3"
                aria-label={`Take money out of ${g.name}`}
              >
                Withdraw
              </ActionButton>
            )}
            {!g.complete && (
              <ActionButton
                type="submit"
                disabled={!valid || busy}
                className="shrink-0 px-4"
                aria-label={`Add money to ${g.name}`}
              >
                {busy ? "…" : "Add"}
              </ActionButton>
            )}
          </form>
        </div>
      )}
      {linked && (
        <p className="text-[11px] text-zinc-400">Follows a linked account’s balance.</p>
      )}
    </div>
  );
}

function Chip({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.1] hover:text-white"
    >
      {children}
    </button>
  );
}

function GoalForm({
  editing,
  accounts,
  onClose,
  onSaved,
}: {
  editing: Goal | null;
  accounts: AccountLite[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [name, setName] = useState(editing?.name ?? "");
  const [target, setTarget] = useState(editing ? String(editing.target) : "");
  // A linked goal's progress is its account balance, never a typed number.
  const [saved, setSaved] = useState(
    editing ? (editing.linkedAccountId ? "" : String(editing.saved)) : "0"
  );
  const [deadline, setDeadline] = useState(editing?.deadline ?? "");
  const [linkedAccountId, setLinkedAccountId] = useState(editing?.linkedAccountId ?? "");
  const [archived, setArchived] = useState(editing?.archived ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), target: useId(), deadline: useId(), account: useId(), saved: useId() };

  async function submit() {
    if (!name.trim()) return setError("Give your goal a name");
    const t = parseFloat(target);
    if (!t || t <= 0) return setError("Enter a target above zero");
    setSaving(true);
    setError(null);
    try {
      // updateGoalSchema has no linkedAccountId — how a goal is funded is fixed
      // once it exists, so an edit sends only the fields PATCH accepts. Both
      // payload schemas are strict, and only the update one takes `archived` —
      // a freshly created goal is always active.
      const body = editing
        ? {
            name: name.trim(),
            target: t,
            deadline: deadline || null,
            archived,
            ...(editing.linkedAccountId ? {} : { savedAmount: parseFloat(saved) || 0 }),
          }
        : {
            name: name.trim(),
            target: t,
            savedAmount: linkedAccountId ? 0 : parseFloat(saved) || 0,
            deadline: deadline || undefined,
            linkedAccountId: linkedAccountId || undefined,
          };
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/goals/${editing._id}`
          : "/api/projects/expense-tracker/goals",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Couldn't save the goal");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the goal");
      setSaving(false);
    }
  }

  const input = "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";
  const labelCls = "mb-1 block text-[11px] uppercase tracking-wider text-zinc-400";
  const linkedName = accounts.find((a) => a._id === linkedAccountId)?.name;

  return (
    <FormPanel title={editing ? "Edit goal" : "New savings goal"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div>
          <label htmlFor={ids.name} className={labelCls}>Name</label>
          <input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" className={input} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.target} className={labelCls}>Target</label>
            <input id={ids.target} type="number" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 50000" className={input} />
          </div>
          <div>
            <label htmlFor={ids.deadline} className={labelCls}>By (optional)</label>
            <input id={ids.deadline} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={input} />
          </div>
        </div>
        {editing ? (
          linkedAccountId ? (
            <div className="rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-zinc-400">
              Follows <span className="text-zinc-200">{linkedName ?? "a linked account"}</span> — this can't change after the goal is created.
            </div>
          ) : null
        ) : (
          <div>
            <label htmlFor={ids.account} className={labelCls}>Track with an account (optional)</label>
            <select id={ids.account} value={linkedAccountId} onChange={(e) => setLinkedAccountId(e.target.value)} className={input}>
              <option value="">No — I'll add money myself</option>
              {accounts.map((a) => (
                <option key={a._id} value={a._id}>{a.name}</option>
              ))}
            </select>
          </div>
        )}
        {!linkedAccountId && (
          <div>
            <label htmlFor={ids.saved} className={labelCls}>
              {editing ? "Saved so far" : "Already saved (optional)"}
            </label>
            <input
              id={ids.saved}
              type="number"
              inputMode="decimal"
              value={saved}
              onChange={(e) => setSaved(e.target.value)}
              placeholder="0"
              className={input}
            />
          </div>
        )}
        {editing && (
          <div>
            <span className={labelCls}>Status</span>
            <div role="radiogroup" aria-label="Goal status" className="flex gap-2">
              {(
                [
                  [false, "Active"],
                  [true, "Archived"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={archived === value}
                  onClick={() => setArchived(value)}
                  className={cn(
                    "min-h-[44px] flex-1 rounded-xl px-3 py-1.5 text-sm font-medium transition-all",
                    archived === value
                      ? "glass-active text-white"
                      : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-zinc-400">
              Archiving keeps the goal's progress but tucks it out of the list.
            </p>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-[#ff8fab]">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <ActionButton variant="glass" onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save goal" : "Add goal"}
          </ActionButton>
        </div>
      </form>
    </FormPanel>
  );
}
