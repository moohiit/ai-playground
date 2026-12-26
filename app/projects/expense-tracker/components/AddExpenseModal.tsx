"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { SUPPORTED_CURRENCIES, formatMoney } from "../../../../modules/expense-tracker/currencies";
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
import { Avatar, AvatarStack } from "../ui";
import { AiFill, type AiDraft } from "./add/AiFill";
import { ReviewDrafts } from "./add/ReviewDrafts";
import { isGroupDraft } from "./add/smartDraft";
import { AmountField } from "./add/AmountField";
import { CategoryGrid } from "./add/CategoryGrid";
import { RecentChips, useRecentEntries, type RecentEntry } from "./add/RecentChips";
import { amountText, shortMoney } from "./add/amount";
import { ItemSplit, ItemSplitOffer } from "./add/ItemSplit";
import {
  cleanItemSplit,
  itemSplitBlocker,
  itemsFromScan,
  type BillCharge,
} from "./add/ItemSplitModel";
import {
  DuplicateWarning,
  findSimilar,
  similarKey,
  type SimilarEntry,
  type SimilarExpense,
} from "./add/DuplicateWarning";
import { scanFill } from "./add/scanResult";
import { emitExpenseSaved } from "./shell/events";
import { PHONE_QUERY, useMediaQuery } from "./shell/useAnySheetOpen";

type Direction = "expense" | "income";

type Group = {
  _id: string;
  name: string;
  members: {
    userId: string;
    name: string;
    email: string;
    isActive: boolean;
    isGuest?: boolean;
  }[];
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
  charges?: BillCharge[];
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
export type AddExpensePrefill = Prefill;

type Props = {
  onClose: () => void;
  onSaved: () => void;
  preselectedGroupId?: string;
  editExpense?: EditExpense;
  prefill?: Prefill;
};

const isCurrency = (c: unknown): c is string =>
  typeof c === "string" && (SUPPORTED_CURRENCIES as readonly string[]).includes(c);

const fieldLabel = "mb-2 block text-[11px] uppercase tracking-[0.18em] text-zinc-400";
const inputClass =
  "min-h-[44px] w-full rounded-xl border !border-white/10 bg-zinc-950/60 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:!border-brand-400/70 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

function chipClass(on: boolean, extra?: string) {
  return cn(
    "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-all duration-200 active:scale-95 motion-reduce:transition-none",
    on
      ? "glass-active !border-transparent text-white"
      : "!border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100",
    extra
  );
}

/** The local date `days` before today as "YYYY-MM-DD". */
function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return localISODate(d);
}

export function AddExpenseModal({ onClose, onSaved, preselectedGroupId, editExpense, prefill }: Props) {
  const { authFetch, user } = useAuth();
  const isEdit = !!editExpense;
  // Opened inside a group: the group is preselected and the
  // expense/income + personal/group toggles and the group picker are hidden,
  // until "Change" lets the person pick something else.
  const [lockedToGroup, setLockedToGroup] = useState(!editExpense && !!preselectedGroupId);
  // Read now, not after mount: phones get the number pad and must never
  // flash the desktop field (and its keyboard). The sheet only ever renders
  // on the client.
  const phone = useMediaQuery(PHONE_QUERY, true);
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
  const [groupsLoaded, setGroupsLoaded] = useState(false);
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
  // Phones: the number pad is up for a fresh entry, folded for edits and
  // drafts that already carry an amount.
  const [padOpen, setPadOpen] = useState(!isEdit && !(prefill?.amount && prefill.amount > 0));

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

  function pickCategory(c: string) {
    categoryTouched.current = true;
    setAutoCategory(false);
    setCategory(c);
  }

  // New expenses only: also post it again each period (a recurring rule).
  const [repeat, setRepeat] = useState<"" | "weekly" | "monthly" | "yearly">("");
  const [date, setDate] = useState(
    editExpense
      ? new Date(editExpense.date).toISOString().slice(0, 10)
      : prefill?.date ?? localISODate()
  );
  const today = useMemo(() => daysAgo(0), []);
  const yesterday = useMemo(() => daysAgo(1), []);
  const [presentMembers, setPresentMembers] = useState<Set<string>>(
    () => new Set(editExpense?.splitAmong?.map((m) => m.memberId) ?? [])
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    editExpense?.splitMode ?? "equal"
  );
  // Receipt lines, kept so a bill can be divided by what each person had.
  // Scanning used to extract these and throw them away.
  const [items, setItems] = useState<ExpenseItem[]>(
    () => editExpense?.items ?? []
  );
  // Tax, service, tip, fees and discounts from the bill, kept apart from the
  // items and shared by what each person had.
  const [charges, setCharges] = useState<BillCharge[]>(() => editExpense?.charges ?? []);
  // After a scan: offer the item split in a group, never force it.
  const [itemOffer, setItemOffer] = useState(false);
  // Kept as text, keyed by member: a partially typed "1." must survive a
  // re-render, which a number state would round away mid-keystroke.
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
  // Duplicate warning: the saved expense this new entry seems to repeat,
  // shown in place of Save until "Add anyway" or "Cancel". `dupeAccepted` is
  // the entry "Add anyway" was said for, so a retry does not ask again.
  const [dupe, setDupe] = useState<SimilarExpense | null>(null);
  const dupeAccepted = useRef<string | null>(null);
  // The warning is about the entry as it was: change the entry and it goes.
  useEffect(() => {
    setDupe(null);
  }, [amount, description, date, direction, type, groupId, currency]);

  const recent = useRecentEntries(!isEdit);
  const sheetRef = useRef<HTMLDivElement>(null);
  const amountAreaRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/groups")
      .then((r) => r.json())
      .then((d) => setGroups(d.groups ?? []))
      // Surface the failure: without groups, editing a group expense shows an
      // empty picker and looks like data loss rather than a fetch error.
      .catch(() => setError("Couldn't load your groups — close and retry."))
      .finally(() => setGroupsLoaded(true));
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

  function pickCurrency(c: string) {
    currencyTouched.current = true;
    setCurrency(c);
  }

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

  // Move focus into the sheet: straight to the amount on a computer; on a
  // phone the sheet itself, so no keyboard jumps up over the number pad.
  useEffect(() => {
    if (!isEdit && !window.matchMedia(PHONE_QUERY).matches) amountInputRef.current?.focus();
    else sheetRef.current?.focus({ preventScroll: true });
  }, []);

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

  // The currency a draft or a repeat may set: a group's money stays in the
  // group's currency.
  function applyCurrency(c: string | undefined) {
    if (!isCurrency(c)) return;
    if (direction === "expense" && type === "group" && groupCurrency) return;
    pickCurrency(c);
  }

  // The AI box. One draft fills the form: a group draft also switches to its
  // group and sets the payer, who's in and the split with the setters their
  // chips use; a personal expense keeps a group the person already chose;
  // income can't be in a group. Several drafts open a review list.
  const [review, setReview] = useState<{ key: number; drafts: AiDraft[]; warnings: string[] } | null>(null);
  // A group draft waits here until its group is the selected one.
  const pendingGroupDraft = useRef<AiDraft | null>(null);

  function applyGroupDraft(d: AiDraft) {
    if (d.paidBy) {
      setPaidById(d.paidBy.memberId);
      setPaidByName(d.paidBy.name);
    }
    if (d.splitAmong && d.splitAmong.length > 0) {
      setPresentMembers(new Set(d.splitAmong.map((m) => m.memberId)));
    }
    setSplitMode(d.splitMode ?? "equal");
    if (d.splitValues && d.splitValues.length > 0) {
      setSplitInputs(Object.fromEntries(d.splitValues.map((v) => [v.memberId, String(v.value)])));
    }
  }

  // Runs after the group's own reset above (effects run in order), so the
  // draft's payer and split are what stay.
  useEffect(() => {
    const d = pendingGroupDraft.current;
    if (!d || !selectedGroup || selectedGroup._id !== d.groupId) return;
    pendingGroupDraft.current = null;
    applyGroupDraft(d);
  }, [selectedGroup]);

  function applyDraft(d: AiDraft) {
    const toGroup = isGroupDraft(d) && groups.some((g) => g._id === d.groupId);
    const dir: Direction = toGroup ? "expense" : d.direction === "income" ? "income" : "expense";
    if (dir === "income" && lockedToGroup) setLockedToGroup(false);
    if (toGroup && lockedToGroup && d.groupId !== groupId) setLockedToGroup(false);
    if (dir !== direction) changeDirection(dir);
    if (typeof d.amount === "number" && d.amount > 0) setAmount(amountText(d.amount));
    if (d.description) setDescription(d.description);
    const list: readonly string[] = dir === "income" ? INCOME_CATEGORIES : CATEGORIES;
    if (d.category && list.includes(d.category)) pickCategory(d.category);
    if (toGroup && d.groupId) {
      // The group's own currency, without marking it as the user's pick.
      if (isCurrency(d.currency)) setCurrency(d.currency);
      setType("group");
      if (groupId === d.groupId && selectedGroup) applyGroupDraft(d);
      else {
        pendingGroupDraft.current = d;
        setGroupId(d.groupId);
      }
    } else if (isCurrency(d.currency) && !(dir === "expense" && type === "group" && groupCurrency)) {
      pickCurrency(d.currency);
    }
    if (d.date && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) setDate(d.date);
    setPadOpen(false);
  }

  // A Recent chip: what and how much again, but today (the date stays).
  function applyRecent(r: RecentEntry) {
    setDescription(r.description);
    setAmount(amountText(r.amount));
    if ((categoryList as readonly string[]).includes(r.category)) pickCategory(r.category);
    applyCurrency(r.currency);
    setPadOpen(false);
    setError(null);
  }

  function amountNext() {
    setPadOpen(false);
    descRef.current?.focus();
  }

  // Phones: fold the number pad as soon as focus goes anywhere else.
  function onFormFocus(e: FocusEvent<HTMLFormElement>) {
    if (padOpen && !amountAreaRef.current?.contains(e.target as Node)) setPadOpen(false);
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
      // A receipt, or a payment screenshot (GPay, PhonePe, Paytm…): for that,
      // who was paid plus the typed note, and which way the money went.
      const fill = scanFill(r);
      // Unit-priced lines and the bill's charges, ready to split by item. A
      // payment has neither, so there is nothing to offer.
      const bill = itemsFromScan(r);
      setItems(bill.items);
      setCharges(bill.charges);
      setItemOffer(!fill.payment && bill.items.length >= 2 && splitMode !== "items");
      if (fill.payment && splitMode === "items") setSplitMode("equal");
      // Money received is income, and income is personal: leave the group.
      if (fill.direction === "income" && direction !== "income") {
        if (lockedToGroup) setLockedToGroup(false);
        changeDirection("income");
      }
      setAmount(amountText(Number(r.total)));
      setDescription(fill.description);
      // The scan's category, not a guess from the vendor name's history.
      const scanCategories: readonly string[] =
        fill.direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
      if (r.category && scanCategories.includes(r.category)) pickCategory(r.category);
      if (r.date) setDate(r.date);
      setPadOpen(false);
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
      // Every item needs someone, and listed charges must add up with them.
      const bill = cleanItemSplit(items, charges);
      const blocker = itemSplitBlocker(
        amt,
        bill.items,
        bill.charges,
        splitMembers.map((m) => m.memberId),
        currency
      );
      return { ok: !blocker, message: blocker ?? "Every item is assigned" };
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
  }, [amount, charges, currency, items, splitMembers, splitMode, splitValues]);

  // `addAnyway`: the duplicate warning's own button — save without asking.
  async function handleSubmit(e?: FormEvent, addAnyway = false) {
    e?.preventDefault();
    if (saving) return;
    // The amount is free text — validate before sending (a -100 income
    // silently shrank totals once).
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

    // A new entry: ask first whether it is already there (same amount, a day
    // either side, a similar description, in the same place). A match shows
    // the warning in place of Save. No answer within 1.5 s, or an error, and
    // it saves as normal.
    if (!isEdit) {
      const entry: SimilarEntry = {
        amount: amt,
        date,
        description,
        direction,
        groupId: direction === "expense" && type === "group" ? groupId : undefined,
        currency,
      };
      const key = similarKey(entry);
      if (addAnyway) dupeAccepted.current = key;
      else if (dupeAccepted.current !== key) {
        const [match] = await findSimilar(authFetch, [entry]);
        if (match) {
          setDupe(match.expense);
          setSaving(false);
          return;
        }
      }
    }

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
      // Lines and charges as they are stored (blank rows dropped, names filled).
      const bill = cleanItemSplit(items, charges);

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
          // Both sent empty on an edit that removed them all, so they clear.
          items:
            bill.items.length > 0 || (editExpense?.items?.length ?? 0) > 0
              ? bill.items
              : undefined,
          charges:
            bill.charges.length > 0 || (editExpense?.charges?.length ?? 0) > 0
              ? bill.charges
              : undefined,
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
      // Every save, wherever this sheet was opened: the Dashboard and the
      // group page refetch on it.
      emitExpenseSaved({
        groupId: direction === "expense" && type === "group" && groupId ? groupId : undefined,
      });
      try {
        navigator.vibrate?.(12);
      } catch {
        /* not supported */
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
      // Back to the form, where the error shows; "Add anyway" is remembered.
      setDupe(null);
    }
  }

  if (typeof document === "undefined") return null;

  const amt = parseFloat(amount) || 0;
  const title = isEdit
    ? direction === "income"
      ? "Edit income"
      : "Edit expense"
    : direction === "income"
      ? "Add income"
      : "Add expense";
  const saveLabel = saving
    ? "Saving…"
    : isEdit
      ? amt > 0
        ? `Update · ${shortMoney(amt, currency)}`
        : "Update"
      : amt > 0
        ? `Save ${shortMoney(amt, currency)}`
        : direction === "income"
          ? "Save income"
          : "Save expense";

  return createPortal(
    <div
      // Portalled to <body>, so it carries .splitzy itself for the glass
      // styles. On iPhone it is a bottom sheet; centred from sm up.
      className="splitzy splitzy-fade-in fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="splitzy-add-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "glass-sheet sheet-safe relative flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] outline-none sm:max-h-[90dvh] sm:rounded-3xl",
          phone ? "splitzy-sheet-up" : "splitzy-pop-in"
        )}
      >
        {/* iPhone grab handle */}
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />

        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-1.5 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <div className="truncate text-[11px] uppercase tracking-[0.18em] text-brand-300">
              {lockedToGroup && selectedGroup
                ? selectedGroup.name
                : isEdit
                  ? "Update"
                  : "Quick add"}
            </div>
            <h2 id="splitzy-add-title" className="text-lg font-semibold text-zinc-50">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form
          id="expense-form"
          onSubmit={handleSubmit}
          onFocusCapture={onFormFocus}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-2 sm:px-6"
        >
          <div className="flex flex-col gap-5">
            {lockedToGroup && (
              <div className="flex items-center gap-3 rounded-2xl border !border-brand-400/30 bg-brand-500/[0.08] py-1.5 pl-3 pr-1.5">
                {selectedGroup ? (
                  <AvatarStack
                    people={selectedGroup.members
                      .filter((m) => m.isActive)
                      .map((m) => ({ name: m.name, id: m.userId, guest: m.isGuest }))}
                    max={3}
                    size="xs"
                  />
                ) : (
                  <span className="h-5 w-12 animate-pulse rounded-full bg-white/10 motion-reduce:animate-none" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">Adding to group</div>
                  <div className="truncate text-sm font-semibold text-white">
                    {selectedGroup?.name ?? "Loading…"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLockedToGroup(false)}
                  className="min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.06] hover:text-brand-50"
                >
                  Change
                </button>
              </div>
            )}

            {!isEdit && (
              <AiFill
                onDraft={applyDraft}
                onDrafts={(drafts, warnings) => setReview({ key: Date.now(), drafts, warnings })}
                groupId={
                  direction === "expense" && type === "group" && groupId
                    ? groupId
                    : preselectedGroupId
                }
              />
            )}
            {/* Several entries from the AI box: reviewed, then saved
                together; saving all closes this sheet as a save does. */}
            {review && (
              <ReviewDrafts
                key={review.key}
                drafts={review.drafts}
                warnings={review.warnings}
                groups={groups}
                onClose={() => setReview(null)}
                onDone={() => {
                  setReview(null);
                  onSaved();
                }}
              />
            )}

            {!isEdit && <RecentChips entries={recent} direction={direction} onPick={applyRecent} />}

            {!lockedToGroup && (
              <div className={cn("grid gap-2", direction === "expense" ? "grid-cols-2" : "grid-cols-1")}>
                <Segmented
                  label="Expense or income"
                  value={direction}
                  options={[
                    ["expense", "Expense"],
                    ["income", "Income"],
                  ]}
                  onChange={changeDirection}
                />
                {direction === "expense" && (
                  <Segmented
                    label="Personal or group"
                    value={type}
                    options={[
                      ["personal", "Personal"],
                      ["group", "Group"],
                    ]}
                    onChange={setType}
                  />
                )}
              </div>
            )}

            <div className="glass rounded-[24px] px-3 pb-3 pt-3">
              <AmountField
                ref={amountAreaRef}
                inputRef={amountInputRef}
                value={amount}
                onChange={(v) => {
                  setAmount(v);
                  if (error) setError(null);
                }}
                currency={currency}
                onCurrencyChange={pickCurrency}
                phone={phone}
                padOpen={padOpen}
                onPadOpenChange={setPadOpen}
                onNext={amountNext}
                tone={direction}
              />
            </div>

            <div>
              <label htmlFor="splitzy-description" className={fieldLabel}>
                Description
              </label>
              <input
                id="splitzy-description"
                ref={descRef}
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={direction === "income" ? "e.g. December salary" : "e.g. Groceries"}
                required
                enterKeyHint="done"
                className={inputClass}
              />
            </div>

            <CategoryGrid
              key={direction}
              categories={categoryList}
              value={category}
              onChange={pickCategory}
              autoPicked={autoCategory}
            />

            {direction === "expense" && type === "group" && (
              <>
                {!lockedToGroup && (
                  <div>
                    <span id="splitzy-group-label" className={fieldLabel}>
                      Group
                    </span>
                    {groups.length === 0 ? (
                      <p className="text-sm text-zinc-400">
                        {groupsLoaded
                          ? "You're not in a group yet. Create one under Groups."
                          : "Loading your groups…"}
                      </p>
                    ) : (
                      <div
                        role="group"
                        aria-labelledby="splitzy-group-label"
                        className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden"
                      >
                        {groups.map((g) => (
                          <button
                            key={g._id}
                            type="button"
                            aria-pressed={groupId === g._id}
                            onClick={() => setGroupId(g._id)}
                            className={chipClass(groupId === g._id, "shrink-0 pl-1.5")}
                          >
                            <Avatar name={g.name} id={g._id} size="sm" decorative />
                            <span className="max-w-[10rem] truncate">{g.name}</span>
                            <span className="text-xs text-zinc-400">{g.members.filter((m) => m.isActive).length}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedGroup && (
                  <>
                    {itemOffer && splitMode !== "items" && items.length >= 2 && (
                      <ItemSplitOffer
                        count={items.length}
                        onAccept={() => {
                          setSplitMode("items");
                          setItemOffer(false);
                        }}
                        onDismiss={() => setItemOffer(false)}
                      />
                    )}

                    <div>
                      <span id="splitzy-payer-label" className={fieldLabel}>
                        Paid by
                      </span>
                      <div role="group" aria-labelledby="splitzy-payer-label" className="flex flex-wrap gap-2">
                        {selectedGroup.members
                          // Members who left can't pay NEW expenses, but keep
                          // the current payer listed when editing an old one.
                          .filter((m) => m.isActive || m.userId === paidById)
                          .map((m) => {
                            const on = paidById === m.userId;
                            return (
                              <button
                                key={m.userId}
                                type="button"
                                aria-pressed={on}
                                onClick={() => {
                                  setPaidById(m.userId);
                                  setPaidByName(m.name);
                                }}
                                className={chipClass(on, "pl-1.5")}
                              >
                                <Avatar name={m.name} id={m.userId} guest={m.isGuest} size="sm" decorative />
                                <span className="max-w-[9rem] truncate">
                                  {m.name}
                                  {m.userId === user?.userId ? " (you)" : ""}
                                  {!m.isActive ? " (left)" : ""}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </div>

                    <div>
                      <span id="splitzy-among-label" className={fieldLabel}>
                        Split among
                        <span className="ml-1 normal-case tracking-normal text-zinc-500">
                          (untick anyone who wasn&apos;t there)
                        </span>
                      </span>
                      <div role="group" aria-labelledby="splitzy-among-label" className="flex flex-wrap gap-2">
                        {selectedGroup.members
                          .filter((m) => m.isActive)
                          .map((m) => {
                            const on = presentMembers.has(m.userId);
                            return (
                              <label
                                key={m.userId}
                                className={cn(
                                  chipClass(on, "cursor-pointer pl-1.5 focus-within:ring-2 focus-within:ring-brand-400/60"),
                                  !on && "text-zinc-400"
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={() => toggleMember(m.userId)}
                                  className="sr-only"
                                />
                                <span className="relative">
                                  <Avatar
                                    name={m.name}
                                    id={m.userId}
                                    guest={m.isGuest}
                                    size="sm"
                                    decorative
                                    className={cn(!on && "opacity-40 grayscale")}
                                  />
                                  {on && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-[#5cf2b5] text-[#04050b] ring-2 ring-[#0a0b16]"
                                    >
                                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M20 6 9 17l-5-5" />
                                      </svg>
                                    </span>
                                  )}
                                </span>
                                <span className="max-w-[9rem] truncate">{m.name}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    <div>
                      <span id="splitzy-mode-label" className={fieldLabel}>
                        How to divide it
                      </span>
                      <div role="group" aria-labelledby="splitzy-mode-label" className="flex flex-wrap gap-2">
                        {SPLIT_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={splitMode === m.id}
                            onClick={() => {
                              setSplitMode(m.id);
                              if (m.id === "items") setItemOffer(false);
                            }}
                            className={chipClass(splitMode === m.id)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {splitMode === "items" && (
                      <div>
                        <p className="mb-3 text-xs text-zinc-400">{SPLIT_HINT.items}</p>
                        <ItemSplit
                          items={items}
                          charges={charges}
                          onItemsChange={setItems}
                          onChargesChange={setCharges}
                          people={splitMembers.map((m) => ({
                            memberId: m.memberId,
                            name: m.name,
                            guest: selectedGroup.members.find((x) => x.userId === m.memberId)?.isGuest,
                          }))}
                          meId={user?.userId}
                          amount={parseFloat(amount) || 0}
                          currency={currency}
                          onUseAmount={(n) => setAmount(amountText(n))}
                        />
                      </div>
                    )}

                    {splitMode !== "equal" && splitMode !== "items" && (
                      <div>
                        <span className={fieldLabel}>{SPLIT_HINT[splitMode]}</span>
                        <div className="flex flex-col gap-2">
                          {splitMembers.map((m) => (
                            <div key={m.memberId} className="flex items-center gap-3">
                              <Avatar name={m.name} id={m.memberId} size="sm" decorative />
                              <label
                                htmlFor={`split-${m.memberId}`}
                                className="min-w-0 flex-1 truncate text-sm text-zinc-200"
                              >
                                {m.name}
                              </label>
                              <input
                                id={`split-${m.memberId}`}
                                type="number"
                                inputMode="decimal"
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
                                className={cn(inputClass, "w-24 text-right")}
                              />
                              <span className="w-20 text-right font-mono text-xs tabular-nums text-zinc-400">
                                {splitPreview.get(m.memberId) ?? ""}
                              </span>
                            </div>
                          ))}
                          <p
                            className={cn(
                              "text-xs",
                              splitStatus.ok ? "text-zinc-400" : "text-amber-300"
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

            <div>
              <label htmlFor="splitzy-date" className={fieldLabel}>
                Date
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={date === today}
                  onClick={() => setDate(today)}
                  className={chipClass(date === today)}
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-pressed={date === yesterday}
                  onClick={() => setDate(yesterday)}
                  className={chipClass(date === yesterday)}
                >
                  Yesterday
                </button>
                <input
                  id="splitzy-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className={cn(inputClass, "w-auto min-w-[150px] flex-1 [color-scheme:dark]")}
                />
              </div>
            </div>

            {(direction === "income" || type === "personal") && accounts.length > 0 && (
              <div>
                <span id="splitzy-account-label" className={fieldLabel}>
                  Account <span className="normal-case tracking-normal text-zinc-500">(optional)</span>
                </span>
                <div role="group" aria-labelledby="splitzy-account-label" className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={!accountId}
                    onClick={() => setAccountId("")}
                    className={chipClass(!accountId)}
                  >
                    No account
                  </button>
                  {accounts.map((a) => (
                    <button
                      key={a._id}
                      type="button"
                      aria-pressed={accountId === a._id}
                      onClick={() => setAccountId(a._id)}
                      className={chipClass(accountId === a._id)}
                    >
                      <span className="max-w-[10rem] truncate">{a.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!isEdit && direction === "expense" && (
              <div>
                <span id="splitzy-repeat-label" className={fieldLabel}>
                  Repeat
                </span>
                <div role="group" aria-labelledby="splitzy-repeat-label" className="flex flex-wrap gap-2">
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
                      aria-pressed={repeat === val}
                      onClick={() => setRepeat(val)}
                      className={chipClass(repeat === val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {repeat && (
                  <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
                    {type === "group"
                      ? "Posted again into this group with the same payer and split, and the people in it are told. Manage it under Recurring."
                      : "Posted again automatically. Manage it under Recurring."}
                  </p>
                )}
              </div>
            )}

            {type === "personal" && (
              <div>
                <label htmlFor="splitzy-your-name" className={fieldLabel}>
                  Your name <span className="normal-case tracking-normal text-zinc-500">(optional)</span>
                </label>
                <input
                  id="splitzy-your-name"
                  type="text"
                  value={paidByName}
                  onChange={(e) => setPaidByName(e.target.value)}
                  placeholder="e.g. Mohit"
                  className={inputClass}
                />
              </div>
            )}

            {direction === "expense" && (
              <label
                className={cn(
                  "group relative flex min-h-[60px] cursor-pointer items-center gap-3 rounded-2xl border border-dashed !border-white/15 bg-white/[0.03] px-3.5 py-3 transition-colors hover:!border-brand-400/50 hover:bg-brand-500/[0.06] focus-within:ring-2 focus-within:ring-brand-400/60",
                  scanning && "pointer-events-none opacity-70"
                )}
              >
                {/* sr-only, not hidden: the picker stays reachable by keyboard. */}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={handleScan}
                  disabled={scanning}
                />
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-400/30 transition-transform group-hover:scale-105 motion-reduce:transition-none">
                  {scanning ? (
                    <svg className="animate-spin motion-reduce:animate-none" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-zinc-100">
                    {scanning ? "Reading your image…" : "Scan a receipt or payment screenshot"}
                  </span>
                  <span className="block text-[11px] text-zinc-400">
                    A bill, or a GPay, PhonePe or Paytm payment screen
                  </span>
                </span>
              </label>
            )}

            {error && (
              <p role="alert" className="rounded-xl border !border-[#ff6b8a]/30 bg-[#ff6b8a]/10 px-3 py-2 text-xs text-[#ff8fa6]">
                {error}
              </p>
            )}
          </div>
        </form>

        {/* Duplicate warning: takes the place of Save until it is answered. */}
        {dupe && (
          <div className="border-t !border-white/10 bg-[#0a0b16]/70 px-5 py-3 sm:px-6 sm:py-4">
            <DuplicateWarning
              match={dupe}
              busy={saving}
              onAddAnyway={() => void handleSubmit(undefined, true)}
              onCancel={() => setDupe(null)}
            />
          </div>
        )}
        <div
          className={cn(
            "flex items-center gap-3 border-t !border-white/10 bg-[#0a0b16]/70 px-5 py-3 sm:px-6 sm:py-4",
            dupe && "hidden"
          )}
        >
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] rounded-2xl border !border-white/10 px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="expense-form"
            disabled={saving || !amount || !description}
            className="group relative ml-auto inline-flex min-h-[48px] flex-1 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_30px_-12px_rgba(139,124,255,0.8)] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:min-w-[200px] sm:flex-none"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full motion-reduce:hidden" />
            <span className="relative tabular-nums">{saveLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, ReactNode])[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl border !border-white/10 bg-white/[0.04] p-1"
    >
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(v)}
            className={cn(
              "min-h-[44px] rounded-xl px-3 text-sm font-semibold transition-all duration-200 motion-reduce:transition-none",
              on
                ? cn("glass-active", v === "income" ? "text-[#5cf2b5]" : "text-white")
                : "text-zinc-400 hover:text-zinc-100"
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}
