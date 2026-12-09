"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { SUPPORTED_CURRENCIES, currencySymbol, formatMoney } from "../../../../modules/expense-tracker/currencies";
import {
  calculateSplits,
  splitValuesFromItems,
  type SplitMode,
} from "../../../../modules/expense-tracker/balance";
import {
  suggestCategory,
  type CategoryMemory,
} from "../../../../modules/expense-tracker/categoryMemory";
import type { ExpenseItem } from "../../../../modules/expense-tracker/models";
import { SPLIT_HINT, SPLIT_MODES } from "../splits";
import { getBaseCurrency } from "../prefs";

type Direction = "expense" | "income";

type Group = {
  _id: string;
  name: string;
  members: { userId: string; name: string; email: string; isActive: boolean }[];
  /** The currency the group's money is kept in; null on older groups. */
  currency?: string | null;
};

type AccountLite = { _id: string; name: string; kind: string };

type EditExpense = {
  _id: string;
  type: "personal" | "group";
  direction?: Direction;
  currency?: string;
  accountId?: string | null;
  groupId?: string;
  paidBy: { id: string; name: string };
  amount: number;
  description: string;
  category: string;
  date: string;
  splitAmong?: { memberId: string; name: string }[];
  splitMode?: SplitMode;
  splitValues?: { memberId: string; value: number }[];
  items?: ExpenseItem[];
};

// A draft to pre-populate a NEW entry (e.g. parsed from natural language). Not edit mode.
type Prefill = {
  type?: "personal" | "group";
  direction?: Direction;
  amount?: number;
  currency?: string;
  category?: string;
  description?: string;
  date?: string;
};

type Props = {
  onClose: () => void;
  onSaved: () => void;
  preselectedGroupId?: string;
  editExpense?: EditExpense;
  prefill?: Prefill;
};

export function AddExpenseModal({ onClose, onSaved, preselectedGroupId, editExpense, prefill }: Props) {
  // Opened from inside a group detail: the group is fixed — hide the
  // expense/income + personal/group toggles and the group picker.
  const lockedToGroup = !editExpense && !!preselectedGroupId;
  const { authFetch, user } = useAuth();
  const isEdit = !!editExpense;
  const [direction, setDirection] = useState<Direction>(
    editExpense?.direction ?? prefill?.direction ?? "expense"
  );
  const [type, setType] = useState<"personal" | "group">(
    editExpense?.type ?? prefill?.type ?? (preselectedGroupId ? "group" : "personal")
  );
  const categoryList = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;

  // Income is personal-only and uses its own category set; keep state consistent
  // when the user flips direction.
  function changeDirection(d: Direction) {
    setDirection(d);
    if (d === "income") {
      setType("personal");
      setCategory((c) =>
        (INCOME_CATEGORIES as readonly string[]).includes(c)
          ? c
          : INCOME_CATEGORIES[0]
      );
    } else {
      setCategory((c) =>
        (CATEGORIES as readonly string[]).includes(c) ? c : CATEGORIES[0]
      );
    }
  }
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState(editExpense?.groupId ?? preselectedGroupId ?? "");
  const [paidByName, setPaidByName] = useState(editExpense?.paidBy?.name ?? "");
  const [paidById, setPaidById] = useState(editExpense?.paidBy?.id ?? user?.userId ?? "");
  const [amount, setAmount] = useState(
    editExpense ? String(editExpense.amount) : prefill?.amount != null ? String(prefill.amount) : ""
  );
  const [currency, setCurrency] = useState(editExpense?.currency ?? prefill?.currency ?? "INR");
  const [accounts, setAccounts] = useState<AccountLite[]>([]);
  const [accountId, setAccountId] = useState(editExpense?.accountId ?? "");
  const [description, setDescription] = useState(editExpense?.description ?? prefill?.description ?? "");
  const [category, setCategory] = useState(editExpense?.category ?? prefill?.category ?? CATEGORIES[0]);

  // Smarter categories: as the description is typed, pick the category it
  // has always had in this person's history — until they choose one
  // themselves. Never on an edit or a prefilled (AI) draft.
  const [catMemory, setCatMemory] = useState<CategoryMemory | null>(null);
  const categoryTouched = useRef(isEdit || !!prefill?.category);
  const [autoCategory, setAutoCategory] = useState(false);
  useEffect(() => {
    if (categoryTouched.current) return;
    authFetch("/api/projects/expense-tracker/category-memory")
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => m && setCatMemory(m))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (categoryTouched.current || direction !== "expense") return;
    const s = suggestCategory(description, catMemory);
    if (s) {
      setCategory(s);
      setAutoCategory(true);
    }
  }, [description, catMemory, direction]);
  // New expenses only: also post it again each period (a recurring rule).
  const [repeat, setRepeat] = useState<"" | "weekly" | "monthly" | "yearly">("");
  const [date, setDate] = useState(
    editExpense
      ? new Date(editExpense.date).toISOString().slice(0, 10)
      : prefill?.date ?? localISODate()
  );
  const [presentMembers, setPresentMembers] = useState<Set<string>>(
    () => new Set(editExpense?.splitAmong?.map((m) => m.memberId) ?? [])
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    editExpense?.splitMode ?? "equal"
  );
  // Kept as text, keyed by member: a partially typed "1." must survive a
  // re-render, which a number state would round away mid-keystroke.
  // Receipt lines, kept so a bill can be divided by what each person had.
  // Scanning used to extract these and throw them away.
  const [items, setItems] = useState<ExpenseItem[]>(
    () => editExpense?.items ?? []
  );
  const [splitInputs, setSplitInputs] = useState<Record<string, string>>(() => {
    const seed: Record<string, string> = {};
    for (const v of editExpense?.splitValues ?? []) {
      seed[v.memberId] = String(v.value);
    }
    return seed;
  });
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/groups")
      .then((r) => r.json())
      .then((d) => setGroups(d.groups ?? []))
      // Surface the failure: without groups, editing a group expense shows an
      // empty dropdown and looks like data loss rather than a fetch error.
      .catch(() => setError("Couldn't load your groups — close and retry."));
  }, []);

  // A new entry's currency: the selected group's (a group's money is kept in
  // one currency, and a USD-based member typing 500 for an INR bill would
  // otherwise record $500), else the user's base. Never overrides a prefill,
  // an edit, or a currency the user picked themselves.
  const currencyTouched = useRef(false);
  const groupCurrency = type === "group" ? groups.find((g) => g._id === groupId)?.currency : null;
  useEffect(() => {
    if (isEdit || prefill?.currency || currencyTouched.current) return;
    if (groupCurrency) {
      setCurrency(groupCurrency);
      return;
    }
    getBaseCurrency(authFetch).then((c) => {
      if (!currencyTouched.current) setCurrency(c);
    });
  }, [groupCurrency]);

  // Load accounts so personal entries can be assigned to a wallet.
  useEffect(() => {
    authFetch("/api/projects/expense-tracker/accounts")
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const selectedGroup = groups.find((g) => g._id === groupId);

  useEffect(() => {
    if (selectedGroup) {
      if (!isEdit || presentMembers.size === 0) {
        const ids = new Set(
          selectedGroup.members.filter((m) => m.isActive).map((m) => m.userId)
        );
        setPresentMembers(ids);
      }
      const firstActive = selectedGroup.members.find((m) => m.isActive);
      if (!paidById && firstActive) {
        setPaidById(firstActive.userId);
        setPaidByName(firstActive.name);
      }
    }
  }, [selectedGroup]);

  function toggleItemMember(index: number, memberId: string) {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== index) return it;
        const current = it.assignedTo ?? [];
        return {
          ...it,
          assignedTo: current.includes(memberId)
            ? current.filter((m) => m !== memberId)
            : [...current, memberId],
        };
      })
    );
  }

  function toggleMember(id: string) {
    setPresentMembers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await authFetch("/api/projects/expense-tracker/scan", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      const r = data.result;
      if (Array.isArray(r.items)) {
        setItems(
          r.items.map((it: ExpenseItem) => ({
            name: it.name,
            quantity: it.quantity ?? 1,
            price: it.price,
            assignedTo: [],
          }))
        );
      }
      setAmount(String(r.total));
      setDescription(r.vendor);
      setCategory(r.category);
      if (r.date) setDate(r.date);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  // The members the split actually applies to, in the order the API will see.
  const splitMembers = useMemo(() => {
    if (!selectedGroup) return [];
    const chosen = selectedGroup.members.filter(
      (m) => m.isActive && presentMembers.has(m.userId)
    );
    const list =
      chosen.length > 0
        ? chosen
        : selectedGroup.members.filter((m) => m.isActive);
    return list.map((m) => ({ memberId: m.userId, name: m.name }));
  }, [selectedGroup, presentMembers]);

  const splitValues = useMemo(() => {
    if (splitMode === "items") {
      return splitValuesFromItems(parseFloat(amount) || 0, items, splitMembers);
    }
    return splitMembers.map((m) => ({
      memberId: m.memberId,
      value: Number(splitInputs[m.memberId] ?? "") || 0,
    }));
  }, [amount, items, splitMode, splitMembers, splitInputs]);

  // What each member would actually owe, shown live so the numbers are never a
  // surprise after saving — and so a percentage split reads in real money.
  const splitPreview = useMemo(() => {
    const amt = parseFloat(amount) || 0;
    const map = new Map<string, string>();
    if (splitMode === "equal" || amt <= 0 || splitMembers.length === 0) return map;
    for (const part of calculateSplits(amt, splitMembers, splitMode, splitValues)) {
      map.set(part.memberId, formatMoney(part.amount, currency));
    }
    return map;
  }, [amount, currency, splitMembers, splitMode, splitValues]);

  // Mirrors the server's rules so the user is told before the round trip.
  const splitStatus = useMemo(() => {
    const total = splitValues.reduce((sum, v) => sum + v.value, 0);
    const amt = parseFloat(amount) || 0;
    if (splitMode === "items") {
      const unassigned = items.filter(
        (it) => (it.assignedTo?.length ?? 0) === 0
      ).length;
      return {
        ok: true,
        message:
          unassigned > 0
            ? `${unassigned} line${unassigned === 1 ? "" : "s"} unassigned — shared by everyone`
            : "Every line is assigned",
      };
    }
    if (splitMode === "shares") {
      return total > 0
        ? { ok: true, message: `${total} share${total === 1 ? "" : "s"} in total` }
        : { ok: false, message: "At least one share must be above 0" };
    }
    if (splitMode === "percent") {
      const off = Math.round((100 - total) * 100) / 100;
      return Math.abs(off) <= 0.01
        ? { ok: true, message: "Adds up to 100%" }
        : {
            ok: false,
            message: off > 0 ? `${off}% left to assign` : `${-off}% over 100%`,
          };
    }
    const off = Math.round((amt - total) * 100) / 100;
    return Math.abs(off) <= 0.01
      ? { ok: true, message: `Adds up to ${formatMoney(amt, currency)}` }
      : {
          ok: false,
          message:
            off > 0
              ? `${formatMoney(off, currency)} left to assign`
              : `${formatMoney(-off, currency)} over the total`,
        };
  }, [amount, currency, splitMode, splitValues]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    // type="number" happily submits negatives/zero/partial garbage —
    // validate before sending (a -100 income silently shrank totals).
    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter an amount greater than 0");
      return;
    }
    if (direction === "expense" && type === "group" && !groupId) {
      setError("Select a group for this expense");
      return;
    }
    // Saving a group expense before the groups fetch resolves would silently
    // replace the real payer with the current user and drop the saved split
    // (both are derived from selectedGroup below). Block until it's loaded —
    // mobile has always guarded this.
    if (type === "group" && groupId && !selectedGroup) {
      setError("Group details are still loading — try again in a second");
      return;
    }
    if (type === "group" && splitMode !== "equal" && !splitStatus.ok) {
      setError(splitStatus.message);
      return;
    }
    setSaving(true);
    setError(null);

    try {
      const splitAmong =
        type === "group" && selectedGroup
          ? selectedGroup.members
              .filter((m) => presentMembers.has(m.userId))
              .map((m) => ({ memberId: m.userId, name: m.name }))
          : undefined;

      const payer =
        type === "group" && selectedGroup
          ? {
              id: paidById,
              name:
                selectedGroup.members.find((m) => m.userId === paidById)?.name ??
                paidByName,
            }
          : { id: user?.userId, name: user?.name || paidByName || "Me" };

      const url = isEdit
        ? `/api/projects/expense-tracker/expenses/${editExpense._id}`
        : "/api/projects/expense-tracker/expenses";

      const res = await authFetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: direction === "income" ? "personal" : type,
          direction,
          currency,
          accountId:
            direction === "income" || type === "personal" ? accountId || null : null,
          groupId: direction === "expense" && type === "group" ? groupId : undefined,
          paidBy: payer,
          amount: amt,
          description,
          category,
          date,
          splitAmong,
          items: items.length > 0 ? items : undefined,
          splitMode: type === "group" ? splitMode : undefined,
          // An item split's values are the server's to derive.
          splitValues:
            type === "group" && splitMode !== "equal" && splitMode !== "items"
              ? splitValues
              : undefined,
          repeat: !isEdit && direction === "expense" && repeat ? repeat : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      // Portalled to <body>, so it carries .splitzy itself for the glass
      // styles. On iPhone it is a bottom sheet; centred from sm up.
      className="splitzy fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-sheet sheet-safe relative flex max-h-[94dvh] w-full max-w-lg animate-fade-up flex-col overflow-hidden rounded-t-[28px] sm:max-h-[90dvh] sm:rounded-3xl"
      >
        {/* iPhone grab handle */}
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />

        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5 sm:px-6 sm:py-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-brand-500/90">
              {isEdit ? "Update" : "Quick add"}
            </div>
            <h2 className="text-lg font-semibold text-zinc-100">
              {isEdit ? "Edit Expense" : "Add Expense"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 text-zinc-500 transition-colors hover:border-zinc-700 hover:text-zinc-200"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form
          id="expense-form"
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
        >
          <div className="flex flex-col gap-4">
            {lockedToGroup && selectedGroup && (
              <div className="rounded-lg border border-brand-500/30 bg-brand-500/[0.07] px-3 py-2">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Adding to group
                </div>
                <div className="text-sm font-semibold text-white">
                  {selectedGroup.name}
                </div>
              </div>
            )}
            {!lockedToGroup && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["expense", "Expense"],
                  ["income", "Income"],
                ] as const
              ).map(([d, label]) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => changeDirection(d)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-semibold transition-all",
                    direction === d
                      ? d === "income"
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-400 shadow-[0_0_20px_-5px_rgba(16,185,129,0.5)]"
                        : "border-brand-500/60 bg-brand-500/15 text-brand-500 shadow-[0_0_20px_-5px_rgba(99,102,241,0.5)]"
                      : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            )}

            {direction === "expense" && !lockedToGroup && (
              <div className="flex gap-2">
                {(["personal", "group"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={cn(
                      "flex-1 rounded-lg border px-3 py-2 text-xs font-medium capitalize transition-all",
                      type === t
                        ? "border-brand-500/60 bg-brand-500/15 text-brand-500 shadow-[0_0_20px_-5px_rgba(99,102,241,0.5)]"
                        : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}

            {direction === "expense" && type === "group" && (
              <>
                {!lockedToGroup && (
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                    Group
                  </label>
                  <select
                    value={groupId}
                    onChange={(e) => setGroupId(e.target.value)}
                    // Explicit option colors: some browsers render native option
                    // lists with their own bg, making the selected text invisible.
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-white transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 [&>option]:bg-zinc-900 [&>option]:text-white"
                  >
                    <option value="">Select group...</option>
                    {groups.map((g) => (
                      <option key={g._id} value={g._id}>
                        {g.name} ({g.members.length} members)
                      </option>
                    ))}
                  </select>
                </div>
                )}

                {selectedGroup && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                        Paid by
                      </label>
                      <select
                        value={paidById}
                        onChange={(e) => {
                          setPaidById(e.target.value);
                          setPaidByName(
                            selectedGroup.members.find(
                              (m) => m.userId === e.target.value
                            )?.name ?? ""
                          );
                        }}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                      >
                        {selectedGroup.members
                          // Members who left can't pay NEW expenses, but keep
                          // the current payer listed when editing an old one.
                          .filter((m) => m.isActive || m.userId === paidById)
                          .map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.name}
                              {!m.isActive ? " (left)" : ""}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                        Split among
                        <span className="ml-1 normal-case text-zinc-600">
                          (uncheck absent members)
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {selectedGroup.members
                          .filter((m) => m.isActive)
                          .map((m) => {
                            const on = presentMembers.has(m.userId);
                            return (
                              <label
                                key={m.userId}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-all",
                                  on
                                    ? "border-brand-500/60 bg-brand-500/15 text-brand-500"
                                    : "border-zinc-800 bg-zinc-900/40 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300"
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={() => toggleMember(m.userId)}
                                  className="sr-only"
                                />
                                <span
                                  className={cn(
                                    "inline-flex h-3 w-3 items-center justify-center rounded-sm border",
                                    on
                                      ? "border-brand-500 bg-brand-500 text-white"
                                      : "border-zinc-600"
                                  )}
                                >
                                  {on && (
                                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M20 6 9 17l-5-5" />
                                    </svg>
                                  )}
                                </span>
                                {m.name}
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                        How to divide it
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SPLIT_MODES.filter(
                          (m) => m.id !== "items" || items.length > 0
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setSplitMode(m.id)}
                            className={cn(
                              "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-all",
                              splitMode === m.id
                                ? "border-brand-500/60 bg-brand-500/15 text-brand-500"
                                : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                            )}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {splitMode === "items" && (
                      <div>
                        <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                          {SPLIT_HINT.items}
                        </label>
                        <div className="flex flex-col gap-3">
                          {items.map((it, idx) => (
                            <div key={`${it.name}-${idx}`} className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate text-sm text-zinc-200">
                                  {it.name}
                                  {it.quantity > 1 ? ` ×${it.quantity}` : ""}
                                </span>
                                <span className="font-mono text-sm tabular-nums text-zinc-400">
                                  {formatMoney(it.price * (it.quantity || 1), currency)}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {splitMembers.map((m) => {
                                  const on = it.assignedTo?.includes(m.memberId) ?? false;
                                  return (
                                    <button
                                      key={m.memberId}
                                      type="button"
                                      onClick={() => toggleItemMember(idx, m.memberId)}
                                      className={cn(
                                        "rounded-md border px-2 py-1 text-xs transition-all",
                                        on
                                          ? "border-brand-500/60 bg-brand-500/15 text-brand-500"
                                          : "border-zinc-800 bg-zinc-900/40 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300"
                                      )}
                                    >
                                      {m.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                          <p className="text-xs text-zinc-500">{splitStatus.message}</p>
                          <div className="flex flex-col gap-1 border-t border-zinc-800/60 pt-2">
                            {splitMembers.map((m) => (
                              <div key={m.memberId} className="flex justify-between">
                                <span className="text-xs text-zinc-400">{m.name}</span>
                                <span className="font-mono text-xs font-semibold tabular-nums text-emerald-300">
                                  {splitPreview.get(m.memberId) ?? ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {splitMode !== "equal" && splitMode !== "items" && (
                      <div>
                        <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                          {SPLIT_HINT[splitMode]}
                        </label>
                        <div className="flex flex-col gap-1.5">
                          {splitMembers.map((m) => (
                            <div key={m.memberId} className="flex items-center gap-3">
                              <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">
                                {m.name}
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={splitInputs[m.memberId] ?? ""}
                                onChange={(e) =>
                                  setSplitInputs((prev) => ({
                                    ...prev,
                                    [m.memberId]: e.target.value,
                                  }))
                                }
                                placeholder="0"
                                className="w-24 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-right text-sm text-zinc-200 focus:border-brand-500 focus:outline-none"
                              />
                              <span className="w-24 text-right font-mono text-xs tabular-nums text-zinc-500">
                                {splitPreview.get(m.memberId) ?? ""}
                              </span>
                            </div>
                          ))}
                          <p
                            className={cn(
                              "text-xs",
                              splitStatus.ok ? "text-zinc-500" : "text-amber-400"
                            )}
                          >
                            {splitStatus.message}
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {type === "personal" && (
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                  Your name <span className="normal-case text-zinc-600">(optional)</span>
                </label>
                <input
                  type="text"
                  value={paidByName}
                  onChange={(e) => setPaidByName(e.target.value)}
                  placeholder="e.g. Mohit"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                  Amount
                </label>
                <div className="relative flex">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                    {currencySymbol(currency)}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    required
                    className="w-full rounded-l-lg border border-r-0 border-zinc-800 bg-zinc-950/70 px-3 py-2 pl-8 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                  />
                  <select
                    value={currency}
                    onChange={(e) => {
                      currencyTouched.current = true;
                      setCurrency(e.target.value);
                    }}
                    aria-label="Currency"
                    className="rounded-r-lg border border-zinc-800 bg-zinc-900/80 px-2 text-xs font-medium text-zinc-300 outline-none transition-colors hover:border-zinc-600 focus:border-brand-500"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                  Date
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
              </div>
            </div>

            {!isEdit && direction === "expense" && (
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                  Repeat
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["", "Never"],
                      ["weekly", "Weekly"],
                      ["monthly", "Monthly"],
                      ["yearly", "Yearly"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setRepeat(val)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        repeat === val
                          ? "border-brand-500/60 bg-brand-500/15 text-brand-300"
                          : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {repeat && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    {type === "group"
                      ? "Posted again into this group with the same payer and split, and the people in it are told. Manage it under Recurring."
                      : "Posted again automatically. Manage it under Recurring."}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Groceries"
                required
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => {
                  categoryTouched.current = true;
                  setAutoCategory(false);
                  setCategory(e.target.value);
                }}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              >
                {categoryList.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {autoCategory && (
                <p className="mt-1 text-[11px] text-brand-300">✨ Picked from your history</p>
              )}
            </div>

            {(direction === "income" || type === "personal") && accounts.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
                  Account <span className="normal-case text-zinc-600">(optional)</span>
                </label>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                >
                  <option value="">No account</option>
                  {accounts.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {direction === "expense" && (
            <label
              className={cn(
                "group relative flex cursor-pointer flex-col items-center gap-2 overflow-hidden rounded-lg border border-dashed border-zinc-700 bg-zinc-900/40 p-4 text-center transition-colors hover:border-brand-500/60 hover:bg-brand-500/5",
                scanning && "pointer-events-none opacity-70"
              )}
            >
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleScan}
                disabled={scanning}
              />
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500/10 text-brand-500 ring-1 ring-brand-500/30 transition-transform group-hover:scale-110">
                {scanning ? (
                  <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                    <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                )}
              </div>
              <div className="text-xs font-medium text-zinc-300">
                {scanning ? "Scanning receipt..." : "Upload receipt image"}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Auto-fill with Gemini Vision
              </div>
            </label>
            )}

            {error && (
              <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                {error}
              </p>
            )}
          </div>
        </form>

        <div className="flex items-center justify-end gap-3 border-t border-zinc-800/80 bg-zinc-950/95 px-6 py-4 backdrop-blur">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="expense-form"
            disabled={saving || !amount || !description}
            className="group relative inline-flex items-center gap-2 overflow-hidden rounded-lg bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-brand-500/30 transition-transform hover:scale-[1.03] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            <span className="relative">
              {saving ? "Saving..." : isEdit ? "Update Expense" : "Save Expense"}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
