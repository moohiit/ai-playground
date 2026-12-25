"use client";

import { useCallback, useEffect, useId, useState } from "react";
import {
  ArrowLeftRight, ArrowRight, Banknote, CreditCard, Landmark, Pencil, Trash2, Undo2, Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { showAlert, confirmDialog } from "../dialog";
import { EmptyState, RowMenu, Skeleton, SkeletonList, dayLabel, headlineMoney } from "../ui";
import { ActionButton, FormPanel, ListLabel, TextToggle } from "../components/tabs/TabChrome";

type Account = {
  _id: string;
  name: string;
  kind: "cash" | "bank" | "card" | "wallet";
  currency: string;
  openingBalance: number;
  balance: number;
  archived: boolean;
};

// The transfers endpoint resolves both account names server-side — the account
// list here can't, since it hides archived accounts older transfers point at.
type Transfer = {
  _id: string;
  fromAccountId: string;
  toAccountId: string;
  fromName: string;
  toName: string;
  amount: number;
  date: string;
  note: string;
};

const KINDS: { id: Account["kind"]; label: string; icon: LucideIcon }[] = [
  { id: "bank", label: "Bank", icon: Landmark },
  { id: "cash", label: "Cash", icon: Banknote },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "wallet", label: "Wallet", icon: Wallet },
];

const kindMeta = (k: string) => KINDS.find((x) => x.id === k) ?? KINDS[0];

const FIELD =
  "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";

export function AccountsTab() {
  const { authFetch } = useAuth();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [base, setBase] = useState("INR");
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the form is editing an existing account rather than adding one.
  const [editing, setEditing] = useState<Account | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  // The list route drops archived accounts unless asked for them by name.
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const [res, transferRes] = await Promise.all([
        authFetch(
          `/api/projects/expense-tracker/accounts${showArchived ? "?archived=true" : ""}`
        ),
        authFetch("/api/projects/expense-tracker/transfers"),
      ]);
      const data = await res.json().catch(() => ({}));
      const transferData = await transferRes.json().catch(() => ({}));
      setAccounts(data.accounts ?? []);
      setTransfers(transferData.transfers ?? []);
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
  }, [authFetch]);

  // Archived accounts are ones the user stopped using: they stay out of net
  // worth and out of transfers even while the list is showing them.
  const active = accounts.filter((a) => !a.archived);
  const netWorth = active.reduce((s, a) => s + a.balance, 0);

  function closeForm() {
    setShowAdd(false);
    setEditing(null);
  }

  function openEdit(a: Account) {
    setEditing(a);
    setShowAdd(true);
  }

  async function handleDelete(id: string, name: string) {
    if (
      !await confirmDialog(
        `Delete "${name}"? Its transactions stay but become unassigned, and its transfers are removed.`
      )
    )
      return;
    const res = await authFetch(`/api/projects/expense-tracker/accounts/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showAlert(data.error ?? "Couldn't delete that account");
      return;
    }
    load();
  }

  async function handleDeleteTransfer(t: Transfer) {
    if (
      !await confirmDialog(
        `Undo the ${formatMoney(t.amount, base)} transfer from ${t.fromName} to ${t.toName}? Both balances go back to what they were.`
      )
    )
      return;
    // Without the check a refusal fell through to load() and the row simply
    // reappeared — mobile alerts, so the two clients disagreed on the same
    // destructive action.
    const res = await authFetch(`/api/projects/expense-tracker/transfers/${t._id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showAlert(data.error ?? "Couldn't undo that transfer");
      return;
    }
    load();
  }

  function openAdd() {
    // Always open a blank form — reusing a half-finished edit here would
    // silently PATCH the wrong account.
    setEditing(null);
    setShowAdd(true);
  }

  const canTransfer = active.length >= 2;

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Net worth"
        aria-busy={loading || undefined}
        className="glass relative overflow-hidden rounded-[28px] p-5 sm:p-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full opacity-50 blur-3xl"
          style={{
            background: `radial-gradient(circle, ${
              netWorth < 0 ? "rgba(255,107,138,0.45)" : "rgba(92,242,181,0.35)"
            }, transparent 70%)`,
          }}
        />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Net worth
            </div>
            {loading && accounts.length === 0 ? (
              <Skeleton className="mt-2 h-10 w-48 rounded-xl" />
            ) : (
              <div
                className={cn(
                  "mt-1 text-4xl font-semibold tabular-nums tracking-tight",
                  netWorth < 0 ? "text-[#ff8fab]" : "text-zinc-50"
                )}
                title={formatMoney(netWorth, base)}
              >
                {headlineMoney(netWorth, base)}
              </div>
            )}
            <div className="mt-1 text-sm text-zinc-400">
              Across {active.length} active {active.length === 1 ? "account" : "accounts"}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              onClick={() => (showAdd && !editing ? closeForm() : openAdd())}
              aria-expanded={showAdd && !editing}
            >
              <span aria-hidden="true">+</span> Add account
            </ActionButton>
            <ActionButton
              variant="glass"
              onClick={() => setShowTransfer((v) => !v)}
              disabled={!canTransfer}
              aria-expanded={showTransfer && canTransfer}
              title={canTransfer ? undefined : "Add two accounts to move money between them"}
            >
              <ArrowLeftRight aria-hidden="true" className="h-4 w-4" /> Transfer
            </ActionButton>
          </div>
        </div>
      </section>

      {showAdd && (
        // Remount on a different record so the fields re-initialise — clicking
        // Edit on a second account while the form is open would otherwise keep
        // the first one's values and save them onto the second.
        <AccountForm
          key={editing?._id ?? "new"}
          editing={editing}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            load();
          }}
        />
      )}

      {showTransfer && canTransfer && (
        <TransferForm
          accounts={active}
          base={base}
          onClose={() => setShowTransfer(false)}
          onSaved={() => {
            setShowTransfer(false);
            load();
          }}
        />
      )}

      <ListLabel
        right={
          <TextToggle pressed={showArchived} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Hide archived" : "Show archived"}
          </TextToggle>
        }
      >
        {showArchived ? "All accounts" : "Active accounts"}
      </ListLabel>

      {loading ? (
        <div role="status" aria-label="Loading accounts" className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="glass flex flex-col gap-3 rounded-2xl p-5">
              <div className="flex items-center gap-3">
                <Skeleton className="h-11 w-11 rounded-[14px]" />
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3 w-14" />
                </div>
              </div>
              <Skeleton className="h-7 w-36 rounded-xl" />
            </div>
          ))}
          <span className="sr-only">Loading accounts…</span>
        </div>
      ) : accounts.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<Landmark />}
            title={showArchived ? "No accounts here" : "No accounts yet"}
            text="Add your bank, cash, card or wallet to see every balance — and your net worth — in one place."
            action={showAdd ? undefined : { label: "Add your first account", onClick: openAdd }}
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {accounts.map((a) => {
            const meta = kindMeta(a.kind);
            const KindIcon = meta.icon;
            return (
              <div
                key={a._id}
                className={cn("glass relative rounded-2xl p-5", a.archived && "opacity-60")}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-white/[0.07] text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                    >
                      <KindIcon className="h-6 w-6" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-zinc-100">{a.name}</span>
                        {a.archived && (
                          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            archived
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">{meta.label}</div>
                    </div>
                  </div>
                  <RowMenu
                    label={`Actions for ${a.name}`}
                    title={a.name}
                    className="-mr-3 -mt-3"
                    items={[
                      { label: "Edit account", icon: <Pencil />, onSelect: () => openEdit(a) },
                      {
                        label: "Delete account",
                        icon: <Trash2 />,
                        destructive: true,
                        onSelect: () => handleDelete(a._id, a.name),
                      },
                    ]}
                  />
                </div>
                <div
                  className={cn(
                    "mt-4 text-2xl font-semibold tabular-nums tracking-tight",
                    a.balance < 0 ? "text-[#ff8fab]" : "text-zinc-50"
                  )}
                >
                  {formatMoney(a.balance, base)}
                </div>
                <div className="mt-0.5 text-xs text-zinc-400">
                  Started at {formatMoney(a.openingBalance, base)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <section className="flex flex-col gap-3">
        <ListLabel>Transfer history</ListLabel>
        {loading ? (
          <SkeletonList rows={2} label="Loading transfers" />
        ) : transfers.length === 0 ? (
          <div className="glass rounded-2xl">
            <EmptyState
              compact
              icon={<ArrowLeftRight />}
              title="No transfers yet"
              text={
                canTransfer
                  ? "Paid a credit card from your bank, or topped up a wallet? Record it here."
                  : "Once you have two accounts, you can move money between them here."
              }
              action={
                canTransfer && !showTransfer
                  ? { label: "Make a transfer", onClick: () => setShowTransfer(true) }
                  : undefined
              }
            />
          </div>
        ) : (
          <ul className="glass divide-y divide-white/[0.06] rounded-2xl">
            {transfers.map((t) => (
              <li key={t._id} className="flex items-center justify-between gap-3 py-2 pl-5 pr-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-zinc-100">
                    {t.fromName}{" "}
                    <ArrowRight aria-hidden="true" className="inline h-3.5 w-3.5 align-[-2px] text-zinc-400" />
                    <span className="sr-only">to</span> {t.toName}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-zinc-400">
                    {dayLabel(t.date)}
                    {t.note ? ` · ${t.note}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="text-sm font-semibold tabular-nums text-zinc-100">
                    {formatMoney(t.amount, base)}
                  </span>
                  <RowMenu
                    label={`Actions for the transfer from ${t.fromName} to ${t.toName}`}
                    title={`${t.fromName} → ${t.toName}`}
                    items={[
                      {
                        label: "Undo transfer",
                        icon: <Undo2 />,
                        destructive: true,
                        onSelect: () => handleDeleteTransfer(t),
                      },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AccountForm({
  editing,
  onClose,
  onSaved,
}: {
  editing: Account | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [name, setName] = useState(editing?.name ?? "");
  const [kind, setKind] = useState<Account["kind"]>(editing?.kind ?? "bank");
  const [opening, setOpening] = useState(editing ? String(editing.openingBalance) : "0");
  const [archived, setArchived] = useState(editing?.archived ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) return setError("Give the account a name");
    setSaving(true);
    setError(null);
    try {
      const openingBalance = parseFloat(opening) || 0;
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/accounts/${editing._id}`
          : "/api/projects/expense-tracker/accounts",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            // Both payload schemas are strict, and only the update one takes
            // `archived` — a freshly created account is always active.
            editing
              ? { name: name.trim(), kind, openingBalance, archived }
              : { name: name.trim(), kind, openingBalance }
          ),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Failed to save account");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save account");
      setSaving(false);
    }
  }

  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "Add account"} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. HDFC Savings"
            className={FIELD}
          />
        </Labeled>
        <Labeled label="Opening balance">
          <input
            type="number"
            step="0.01"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            className={FIELD}
          />
          <span className="mt-1 block text-[11px] text-zinc-400">
            Use a minus sign for money owed, e.g. -4500 on a credit card.
          </span>
        </Labeled>
      </div>
      <Labeled label="Type" group>
        <div role="radiogroup" aria-label="Account type" className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={kind === k.id}
              onClick={() => setKind(k.id)}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium transition-all",
                kind === k.id
                  ? "glass-active text-white"
                  : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
              )}
            >
              <k.icon aria-hidden="true" className="h-4 w-4" /> {k.label}
            </button>
          ))}
        </div>
      </Labeled>
      {editing && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Status" group>
            <div role="radiogroup" aria-label="Account status" className="flex gap-2">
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
                    "min-h-[44px] flex-1 rounded-xl px-3 text-sm font-medium transition-all",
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
              Archiving keeps the account's history but leaves it out of net worth and transfers.
            </p>
          </Labeled>
          {/* Currency is fixed once the account exists — the update endpoint
              won't take it — but it decides how the balances read. */}
          <Labeled label="Currency" group>
            <div className="flex min-h-[44px] items-center rounded-xl bg-white/[0.04] px-3 text-sm text-zinc-400">
              {editing.currency}
            </div>
          </Labeled>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-[#ff8fab]">{error}</p>}
      <FormActions
        saving={saving}
        onClose={onClose}
        onSubmit={submit}
        label={editing ? "Save account" : "Add account"}
      />
    </FormCard>
  );
}

function TransferForm({
  accounts,
  base,
  onClose,
  onSaved,
}: {
  accounts: Account[];
  base: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [from, setFrom] = useState(accounts[0]?._id ?? "");
  const [to, setTo] = useState(accounts[1]?._id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(localISODate());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (from === to) return setError("Pick two different accounts");
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) return setError("Enter an amount above zero");
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch("/api/projects/expense-tracker/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromAccountId: from, toAccountId: to, amount: amt, date, note }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Transfer failed");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transfer failed");
      setSaving(false);
    }
  }

  return (
    <FormCard title={`Move money (${base})`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled label="From">
          <select
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={FIELD}
          >
            {accounts.map((a) => (
              <option key={a._id} value={a._id}>
                {a.name} ({formatMoney(a.balance, base)})
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="To">
          <select
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={FIELD}
          >
            {accounts.map((a) => (
              <option key={a._id} value={a._id}>
                {a.name} ({formatMoney(a.balance, base)})
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Amount">
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className={FIELD}
          />
        </Labeled>
        <Labeled label="Date">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={FIELD}
          />
        </Labeled>
      </div>
      <Labeled label="Note (optional)">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Credit card payment"
          className={FIELD}
        />
      </Labeled>
      {error && <p role="alert" className="text-xs text-[#ff8fab]">{error}</p>}
      <FormActions saving={saving} onClose={onClose} onSubmit={submit} label="Transfer" />
    </FormCard>
  );
}

function FormCard({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <FormPanel title={title} onClose={onClose}>
      <div className="flex flex-col gap-3">{children}</div>
    </FormPanel>
  );
}

/** Wraps a field so its label is tied to it; `group` for a set of buttons. */
function Labeled({
  label,
  children,
  group,
}: {
  label: string;
  children: React.ReactNode;
  group?: boolean;
}) {
  const id = useId();
  const text = "mb-1 block text-[11px] uppercase tracking-wider text-zinc-400";
  if (group) {
    return (
      <div role="group" aria-labelledby={id}>
        <span id={id} className={text}>
          {label}
        </span>
        {children}
      </div>
    );
  }
  return (
    <label className="block">
      <span className={text}>{label}</span>
      {children}
    </label>
  );
}

function FormActions({
  saving,
  onClose,
  onSubmit,
  label,
}: {
  saving: boolean;
  onClose: () => void;
  onSubmit: () => void;
  label: string;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <ActionButton variant="glass" onClick={onClose}>
        Cancel
      </ActionButton>
      <ActionButton onClick={onSubmit} disabled={saving}>
        {saving ? "Saving…" : label}
      </ActionButton>
    </div>
  );
}
