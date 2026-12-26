"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  Archive, ArrowLeft, ArrowRight, Check, Handshake, PartyPopper, Pencil, ReceiptText, SearchX,
  UserRoundCheck,
} from "lucide-react";
import { cn, formatDay } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { AddExpenseModal } from "./AddExpenseModal";
import { GroupReport } from "./GroupReport";
import { GroupSettingsModal } from "./GroupSettingsModal";
import { getBaseCurrency } from "../prefs";
import type { PairBalance } from "../types";
import type { KnownPerson } from "../types";
import { showAlert, confirmDialog } from "../dialog";
import {
  Avatar,
  AvatarStack,
  CategoryBadge,
  EmptyState,
  SkeletonList,
  celebrate,
  headlineMoney,
  withViewTransition,
} from "../ui";
import { YourPosition } from "./group/YourPosition";
import {
  SettleAmountForm,
  UpiPayLink,
  actionBtn,
  recentlyReminded,
  settleKey,
} from "./group/SettleControls";
import { GroupExpenseList } from "./group/GroupExpenseList";
import { GroupActivityView } from "./group/GroupActivity";
import { GroupDetailSkeleton } from "./group/GroupDetailSkeleton";
import { AskCoachLink, groupQuestion } from "./shell/AskCoachLink";
import {
  EXPENSE_SAVED_EVENT,
  onSplitzyEvent,
  openAddSheet,
  setGroupContext,
  type AddPrefillDetail,
  type ExpenseSavedDetail,
} from "./shell/events";
import {
  MINT,
  ROSE,
  isGuestId,
  type Balance,
  type Expense,
  type Group,
  type Member,
  type Settlement,
  type SettlementRecord,
  type SettlementTransfer,
} from "./group/types";

type Tab = "active" | "history" | "report" | "activity";
type Props = { groupId: string; onBack: () => void };

const PAGE_SIZE = 10;

export function GroupDetail({ groupId, onBack }: Props) {
  const { authFetch, user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [activeAmount, setActiveAmount] = useState(0);
  const [activeMine, setActiveMine] = useState(0);
  // Quick toggle on the Active tab: only rows I carry a share of.
  const [onlyMine, setOnlyMine] = useState(false);
  // Pairwise view: the expenses two members share, and what that leaves
  // between them specifically.
  const [pairA, setPairA] = useState<string | null>(null);
  const [pairB, setPairB] = useState<string | null>(null);
  const [pair, setPair] = useState<PairBalance | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [baseCurrency, setBaseCurrency] = useState("INR");
  const [page, setPage] = useState(1);
  const [settlementHistory, setSettlementHistory] = useState<SettlementRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState(false);
  const [tab, setTab] = useState<Tab>("active");
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  // Set when the group has just become fully settled: how many expenses
  // moved to history, for the empty list's wording.
  const [justSettled, setJustSettled] = useState<number | null>(null);
  // Bumped when an expense is saved from the global add sheet, so the
  // Activity tab picks up the new entry too.
  const [savedTick, setSavedTick] = useState(0);
  const [newMember, setNewMember] = useState("");
  // People already sharing a group with you — so adding a flatmate is a click
  // rather than typing their address again.
  const [people, setPeople] = useState<KnownPerson[]>([]);
  // Suggestions belong to the invite field, so they appear while it has focus
  // and get out of the way otherwise.
  const [memberFocused, setMemberFocused] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [newGuest, setNewGuest] = useState("");
  const [addingGuest, setAddingGuest] = useState(false);
  const [shareId, setShareId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Group settings modal: rename, members, mute, share link, delete.
  const [showSettings, setShowSettings] = useState(false);

  const shareUrl =
    typeof window !== "undefined" && shareId
      ? // Always the public domain: Android only opens Splitzy for links on
        // aiplayground.mohitpatel.org (assetlinks.json), so a link copied
        // while browsing the vercel.app address never opened the app.
        // Local development keeps its own origin so links stay testable.
        `${
          /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
            ? window.location.origin
            : "https://aiplayground.mohitpatel.org"
        }/share/${shareId}`
      : "";

  const [shareBusy, setShareBusy] = useState(false);

  // Balances, the settle-up plan and the Active/my-share totals are all
  // base-currency figures (calculateBalances works on amountBase); only the
  // expense rows themselves carry an entry-currency amount. Labelling the
  // former with the group's entry currency showed a base number under a
  // foreign symbol.
  const baseMoney = (n: number) => formatMoney(n, baseCurrency);
  // With a pair selected the list narrows to what those two share; otherwise
  // it is the group's active window as before.
  const visibleExpenses = pair ? pair.expenses : expenses;
  const guestIds = useMemo(
    () => new Set((group?.members ?? []).filter((m) => m.isGuest).map((m) => m.userId)),
    [group]
  );

  // Matching on name and address, because people search for whichever they
  // remember. Capped so the list never pushes the form off-screen.
  const suggestions = useMemo(() => {
    const q = newMember.trim().toLowerCase();
    const pool = q
      ? people.filter(
          (p) =>
            p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
        )
      : people;
    return pool.slice(0, 6);
  }, [people, newMember]);

  async function toggleShare() {
    if (shareBusy) return;
    setShareBusy(true);
    try {
      if (shareId) {
        const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/share`, { method: "DELETE" });
        // Only report sharing as off if the server actually revoked it —
        // otherwise the UI would say "off" while the public link still works.
        if (!res.ok) {
          showAlert("Couldn't turn off sharing — try again.");
          return;
        }
        setShareId(null);
        return;
      }
      const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/share`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (data.shareId) {
        setShareId(data.shareId);
      } else {
        showAlert("Couldn't create the share link — try again.");
      }
    } catch {
      showAlert("Network error — sharing was not changed.");
    } finally {
      setShareBusy(false);
    }
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  // Only the latest in-flight fetch may write state (rapid pagination
  // clicks fire overlapping requests; a slow early page could win).
  const fetchSeqRef = useRef(0);

  const fetchAll = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    // try/finally so a network error or non-JSON response can't strand the
    // loading skeleton forever (setLoading(false) always runs).
    try {
      const [gRes, bRes, eRes, sRes] = await Promise.all([
        authFetch(`/api/projects/expense-tracker/groups/${groupId}`),
        authFetch(`/api/projects/expense-tracker/reports/balances/${groupId}`),
        authFetch(
          // includeSettlements: this screen shows settle-up payments as their
          // own badged rows with an Undo action, unlike the global list.
          `/api/projects/expense-tracker/expenses?groupId=${groupId}&limit=${PAGE_SIZE}&page=${page}&settled=false&includeSettlements=true${
            onlyMine ? "&mine=true" : ""
          }`
        ),
        authFetch(
          `/api/projects/expense-tracker/reports/summary?groupId=${groupId}&settled=false${
            onlyMine ? "&mine=true" : ""
          }`
        ),
      ]);
      const [gData, bData, eData, sData] = await Promise.all([
        gRes.json().catch(() => ({})),
        bRes.json().catch(() => ({})),
        eRes.json().catch(() => ({})),
        sRes.json().catch(() => ({})),
      ]);
      if (seq !== fetchSeqRef.current) return; // superseded by a newer fetch
      setGroup(gData.group ?? null);
      setPairA((prev) => prev ?? user?.userId ?? null);
      setShareId(gData.group?.shareId ?? null);
      setBalances(bData.balances ?? []);
      setSettlements(bData.settlements ?? []);
      setExpenses(eData.expenses ?? []);
      setExpenseTotal(eData.total ?? 0);
      setActiveAmount(sData.totalAmount ?? 0);
      setActiveMine(sData.myShare ?? 0);
      // Balances, the plan, payments and the active totals are all in the
      // GROUP's currency; label with it. Older servers did not send one.
      setBaseCurrency(bData.currency ?? (await getBaseCurrency(authFetch)));

      const pRes = await authFetch(
        `/api/projects/expense-tracker/people?excludeGroupId=${groupId}`
      );
      if (pRes.ok) {
        const pData = await pRes.json().catch(() => ({}));
        setPeople(pData.people ?? []);
      }
    } catch {
      if (seq === fetchSeqRef.current) setGroup(null); // "not found / failed" state
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [groupId, page, onlyMine]);

  // A deep page can vanish when the filter narrows the list — go back to 1.
  useEffect(() => {
    setPage(1);
  }, [onlyMine]);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/history`
      );
      const data = await res.json().catch(() => ({}));
      setSettlementHistory(data.history ?? []);
    } catch {
      // keep whatever history we had; the tab shows its empty state otherwise
    } finally {
      setHistoryLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (tab === "history") fetchHistory();
  }, [tab, fetchHistory]);

  // While this page is open the global + button adds to this group.
  useEffect(() => {
    setGroupContext(groupId);
    return () => setGroupContext(null);
  }, [groupId]);

  // The global add sheet saves outside this component; refresh after it.
  const fetchAllRef = useRef(fetchAll);
  fetchAllRef.current = fetchAll;
  useEffect(
    () =>
      onSplitzyEvent<ExpenseSavedDetail>(EXPENSE_SAVED_EVENT, (detail) => {
        // A save into another group leaves this page as is.
        if (detail.groupId && detail.groupId !== groupId) return;
        setJustSettled(null);
        setSavedTick((t) => t + 1);
        void fetchAllRef.current();
      }),
    [groupId]
  );

  /** Opens the global add sheet on this group, optionally pre-filled. */
  function openAdd(prefill?: AddPrefillDetail) {
    openAddSheet(prefill ? { groupId, prefill } : { groupId });
  }

  /** The same expense again, dated today. */
  function repeatExpense(e: Expense) {
    openAdd({
      type: "group",
      amount: e.amount,
      ...(e.currency ? { currency: e.currency } : {}),
      category: e.category,
      description: e.description,
    });
  }

  function switchTab(next: Tab) {
    if (next === tab) return;
    withViewTransition(() => setTab(next));
  }

  async function handleAddMember() {
    if (addingMember) return;
    if (!newMember.trim()) return;
    setAddingMember(true);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newMember.trim() }),
      });
      if (!res.ok) {
        // Most common failure: the email isn't registered. Keep the input so
        // the user can correct it instead of silently pretending success.
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn't send the invite");
        return;
      }
      showAlert(
        `Invite sent to ${newMember.trim()} — they'll join once they accept it.`
      );
      setNewMember("");
      fetchAll();
    } catch {
      showAlert("Network error — invite not sent.");
    } finally {
      setAddingMember(false);
    }
  }

  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);

  async function handleRemoveMember(m: Member) {
    if (removingMemberId) return;
    if (
      !await confirmDialog(
        `Remove ${m.name} from the group?\n\nTheir past expenses and balances stay recorded — if they have any, they'll be marked as "left" and excluded from new expenses. Re-adding them brings them back.`
      )
    )
      return;
    setRemovingMemberId(m.userId);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/members?memberId=${encodeURIComponent(m.userId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn't remove member");
        return;
      }
      fetchAll();
    } catch {
      showAlert("Network error — member not removed.");
    } finally {
      setRemovingMemberId(null);
    }
  }

  async function handleAddGuest() {
    if (addingGuest) return;
    const name = newGuest.trim();
    if (!name) return;
    setAddingGuest(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/guests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Failed to add guest");
      setNewGuest("");
      fetchAll();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Failed to add guest");
    } finally {
      setAddingGuest(false);
    }
  }

  const [reopening, setReopening] = useState(false);

  async function confirmReopen(rec: SettlementRecord) {
    const count = rec.expenses.length;
    const total = rec.expenses.reduce(
      (sum, e) => sum + (e.amountBase ?? e.amount),
      0
    );
    const payments = rec.transfers?.length ?? 0;
    if (
      !await confirmDialog(
        `Reopen this settlement?\n\n${count} ${
          count === 1 ? "expense" : "expenses"
        } worth ${formatMoney(total, baseCurrency)} go back to Active, and the ` +
          `settle-up payments recorded at the time are restored.` +
          (payments > 0
            ? `\n\n${payments} payment${payments === 1 ? "" : "s"} will reappear as settlement rows.`
            : "") +
          `\n\nEveryone in the group is notified.`
      )
    )
      return;
    setReopening(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/reopen`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? "Couldn't reopen that settlement");
        return;
      }
      setJustSettled(null);
      switchTab("active");
      await fetchAll();
    } catch {
      showAlert("Network error — nothing was reopened.");
    } finally {
      setReopening(false);
    }
  }

  // Fetch the pair whenever both ends are chosen. Server-side because the
  // list here is paginated and the answer must cover the whole group.
  // `balances` changes on every refresh, so an edit or delete updates it too.
  useEffect(() => {
    if (!pairA || !pairB || pairA === pairB) {
      setPair(null);
      return;
    }
    let cancelled = false;
    authFetch(
      `/api/projects/expense-tracker/groups/${groupId}/between?a=${pairA}&b=${pairB}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && typeof d.net === "number") setPair(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authFetch, groupId, pairA, pairB, balances]);

  /** First click picks one end, the next picks the other; clicking a chosen
   *  member releases that end so it can be reassigned. */
  function selectPairMember(id: string) {
    if (pairA === id) return setPairA(null);
    if (pairB === id) return setPairB(null);
    if (!pairA) return setPairA(id);
    setPairB(id);
  }

  /** Folding the picker away also clears the pair, so the list goes back to
   *  the whole group. */
  function togglePairPicker() {
    if (pairOpen || pair) {
      setPairOpen(false);
      setPairA(user?.userId ?? null);
      setPairB(null);
    } else {
      setPairOpen(true);
    }
  }

  async function handleDeleteExpense(e: Expense) {
    const ok = await confirmDialog(
      e.isSettlement
        ? "Undo this payment?\n\nThe amount it paid off is owed again."
        : "Delete this expense?",
      e.isSettlement
        ? { title: "Undo payment", confirmText: "Undo", destructive: true }
        : { confirmText: "Delete", destructive: true }
    );
    if (!ok) return;
    // Gone from the list at once; a refused delete brings it back.
    const wasLastOnPage = expenses.length === 1 && page > 1;
    setExpenses((list) => list.filter((x) => x._id !== e._id));
    setPair((p) => (p ? { ...p, expenses: p.expenses.filter((x) => x._id !== e._id) } : p));
    setExpenseTotal((t) => Math.max(0, t - 1));
    try {
      const res = await authFetch(`/api/projects/expense-tracker/expenses/${e._id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        fetchAll();
        showAlert(data.error ?? "Couldn't delete that expense");
        return;
      }
    } catch {
      fetchAll();
      showAlert("Network error — nothing was deleted.");
      return;
    }
    // Removing the last row on a page leaves the user stranded on an empty
    // page whose pagination control is itself hidden. Step back first; the
    // page change refetches, so don't also call fetchAll.
    if (wasLastOnPage) setPage((p) => p - 1);
    else fetchAll();
  }

  async function handleInviteGuest(
    guest: { userId: string; name: string },
    email: string
  ): Promise<boolean> {
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/guests/${encodeURIComponent(guest.userId)}/claim`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? "Couldn't send the invite");
        return false;
      }
      showAlert(
        `Invite sent. When they accept, they take over everything recorded for ${guest.name}.`
      );
      return true;
    } catch {
      showAlert("Network error — invite not sent.");
      return false;
    }
  }

  async function handleLeave() {
    const isCreator = user?.userId === group?.createdBy;
    if (
      !await confirmDialog(
        isCreator
          ? "Leave this group? It passes to another member, who can then manage it. Your past expenses stay in it."
          : "Leave this group? Your past expenses stay in it; you won't see or be notified about it any more."
      )
    )
      return;
    const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/leave`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    // Refused while you still owe or are owed — the message says how much.
    if (!res.ok) {
      showAlert(data.error ?? "Couldn't leave this group");
      return;
    }
    onBack();
  }

  async function handleDeleteGroup() {
    if (!await confirmDialog("Delete this group and all its expenses? This cannot be undone."))
      return;
    const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}`, {
      method: "DELETE",
    });
    // Only the creator may delete a group. Navigating back regardless made a
    // refused delete look like it had worked, until the group reappeared.
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showAlert(data.error ?? "Couldn't delete this group");
      return;
    }
    onBack();
  }

  /** Resolves true once the server accepted the name, so the settings modal
   *  knows whether to leave its edit field open. */
  async function renameGroup(rawName: string): Promise<boolean> {
    if (!group) return false;
    const name = rawName.trim();
    if (!name || name === group.name) return false;
    try {
      const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn't rename the group");
        return false;
      }
      // Reflect the new name at once; the refetch below confirms it.
      setGroup((g) => (g ? { ...g, name } : g));
      fetchAll();
      return true;
    } catch {
      showAlert("Network error — group not renamed.");
      return false;
    }
  }

  // The pencil opens Settings, where renaming is an inline field. It used to
  // call the browser's prompt(), the last system dialog left in the app.
  function handleRenameGroup() {
    if (group) setShowSettings(true);
  }

  const [deleteRequestBusy, setDeleteRequestBusy] = useState(false);
  const creatorName =
    group?.members.find((m) => m.userId === group?.createdBy)?.name ?? "the creator";

  /** A non-creator cannot delete the group; they can ask the creator to. */
  async function handleRequestDelete() {
    if (deleteRequestBusy) return;
    if (
      !await confirmDialog(
        `Ask ${creatorName} to delete this group?\n\nOnly they can delete it. They'll get a notification with your request.`,
        { title: "Request deletion", confirmText: "Send request" }
      )
    )
      return;
    setDeleteRequestBusy(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/delete-request`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't send the request (HTTP ${res.status})`);
        return;
      }
      showAlert(`${creatorName} has been notified.`, "Request sent");
      fetchAll();
    } catch {
      showAlert("Network error — request not sent.");
    } finally {
      setDeleteRequestBusy(false);
    }
  }

  /** Same endpoint for both roles: a member withdraws their own request, the
   *  creator dismisses every pending one. */
  async function handleClearDeleteRequests() {
    if (deleteRequestBusy) return;
    const isCreator = user?.userId === group?.createdBy;
    setDeleteRequestBusy(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/delete-request`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(
          data.error ??
            `Couldn't ${isCreator ? "dismiss the requests" : "withdraw the request"} (HTTP ${res.status})`
        );
        return;
      }
      fetchAll();
    } catch {
      showAlert(
        isCreator
          ? "Network error — requests not dismissed."
          : "Network error — request not withdrawn."
      );
    } finally {
      setDeleteRequestBusy(false);
    }
  }

  const [payingKey, setPayingKey] = useState<string | null>(null);

  // "Pay via UPI" hands off to a UPI app; there is no callback. When the tab
  // becomes visible again, offer to record the payment that was just made.
  const pendingUpi = useRef<Settlement | null>(null);
  useEffect(() => {
    function onBack() {
      if (document.visibilityState !== "visible" || !pendingUpi.current) return;
      const s = pendingUpi.current;
      pendingUpi.current = null;
      void handleSettlePayment(s, s.amount);
    }
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  });

  async function handleSettlePayment(s: Settlement, amount: number) {
    if (payingKey) return;
    // Anything short of the full row is a part-payment: the row stays, smaller.
    const partial = s.amount - amount > 0.005;
    if (
      !await confirmDialog(
        partial
          ? `Record that ${s.from.name} paid ${s.to.name} ${baseMoney(amount)} of ${baseMoney(s.amount)}?\n\n${s.from.name} will still owe ${baseMoney(s.amount - amount)}. Original expenses stay untouched.`
          : `Record that ${s.from.name} paid ${s.to.name} ${baseMoney(s.amount)}?\n\nTheir balances offset and this row disappears.${
              settlements.length === 1
                ? " This is the last outstanding transfer, so the active expenses will move to settled history."
                : " Original expenses stay untouched."
            }`
      )
    )
      return;
    setPayingKey(settleKey(s));
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/settle-payment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fromMemberId: s.from.id,
            toMemberId: s.to.id,
            amount,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? "Couldn't record the payment");
        return;
      }
      if (data.autoSettled) {
        // That was the last payment: everything moved to settled history.
        setJustSettled(data.settlement?.expenseCount ?? 0);
        setPage(1);
        celebrate({ kind: "confetti", message: "All square!" });
      } else {
        celebrate({
          kind: "glow",
          message: partial ? "Part-payment recorded" : "Payment recorded",
        });
      }
      fetchAll();
    } catch {
      showAlert("Network error — payment not recorded.");
    } finally {
      setPayingKey(null);
    }
  }

  const [remindingKey, setRemindingKey] = useState<string | null>(null);

  async function handleRemind(s: Settlement) {
    if (remindingKey) return;
    setRemindingKey(settleKey(s));
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/remind`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ debtorId: s.from.id }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't send the reminder (HTTP ${res.status})`);
        return;
      }
      showAlert(
        `Reminder sent — ${s.from.name} has been nudged to settle ${baseMoney(s.amount)}.`
      );
      // Refetch so the new remindedAt arrives and the row flips to "Reminded".
      fetchAll();
    } catch {
      showAlert("Network error — reminder not sent.");
    } finally {
      setRemindingKey(null);
    }
  }

  const muted = group?.members.find((m) => m.userId === user?.userId)?.muted ?? false;
  const [muteBusy, setMuteBusy] = useState(false);

  async function handleToggleMute() {
    if (muteBusy || !group) return;
    const next = !muted;
    setMuteBusy(true);
    // Optimistic flip on the local member row; reverted below if the server
    // refuses, since a stale bell would misreport what notifications do.
    const applyMuted = (value: boolean) =>
      setGroup((g) =>
        g
          ? {
              ...g,
              members: g.members.map((m) =>
                m.userId === user?.userId ? { ...m, muted: value } : m
              ),
            }
          : g
      );
    applyMuted(next);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/mute`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ muted: next }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        applyMuted(!next);
        showAlert(data.error ?? `Couldn't update notifications for this group (HTTP ${res.status})`);
        return;
      }
      fetchAll();
    } catch {
      applyMuted(!next);
      showAlert("Network error — notification setting not changed.");
    } finally {
      setMuteBusy(false);
    }
  }

  async function handleSettle() {
    // With debts still open, settling writes them off. Say which, so nobody
    // closes the books thinking it records the payments.
    const open = settlements
      .map((s) => `• ${s.from.name} → ${s.to.name}: ${baseMoney(s.amount)}`)
      .join("\n");
    if (
      !await confirmDialog(
        settlements.length > 0
          ? `Settle all current expenses? These debts are still open and will be closed WITHOUT a payment being recorded:\n\n${open}\n\nOnly do this if they were paid outside the app or are being written off.`
          : "Settle all current expenses? They will move to settled history and balances will reset."
      )
    )
      return;
    setSettling(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/settle`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Settlement failed");
      // The empty list then says how many expenses moved to history.
      setJustSettled(data.expenseCount ?? 0);
      celebrate({ kind: "confetti", message: "All square!" });
      setPage(1);
      fetchAll();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Settlement failed");
    } finally {
      setSettling(false);
    }
  }

  if (loading && !group) return <GroupDetailSkeleton />;
  if (!group) {
    return (
      <EmptyState
        icon={<SearchX />}
        title="Group not found"
        text="It may have been deleted, or you're no longer a member."
        action={{ label: "Back to groups", onClick: onBack }}
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(expenseTotal / PAGE_SIZE));
  // A pair result covers the whole group in one response, so paging controls
  // would be describing a list that is not paginated.
  const showPagination = !pair && expenseTotal > PAGE_SIZE;
  const rangeStart = expenseTotal === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(expenseTotal, page * PAGE_SIZE);
  const isCreator = user?.userId === group.createdBy;
  const deleteRequests = group.deleteRequests ?? [];
  // Only the creator can act on these, so only they get the gear badge.
  const pendingDeleteRequests = isCreator ? deleteRequests.length : 0;
  const activeMembers = group.members.filter((m) => m.isActive);
  const settingsLabel =
    pendingDeleteRequests > 0
      ? "Group settings — members asked you to delete this group"
      : "Group settings";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to groups"
            className="group -ml-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-zinc-400 transition-colors hover:text-zinc-100"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
            Groups
          </button>
          {/* Adding goes through the global + button (and the list's Add
              button); share, members and delete live in the settings modal. */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleToggleMute}
              disabled={muteBusy}
              title={muted ? "Unmute notifications for this group" : "Mute notifications for this group"}
              aria-label={muted ? "Unmute notifications for this group" : "Mute notifications for this group"}
              aria-pressed={muted}
              className={cn(
                "glass inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                muted ? "text-zinc-500" : "text-zinc-200 hover:text-white"
              )}
            >
              {muted ? <BellOffIcon /> : <BellIcon />}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title={settingsLabel}
              aria-label={settingsLabel}
              aria-haspopup="dialog"
              className="glass relative inline-flex h-11 w-11 items-center justify-center rounded-full text-zinc-200 transition-colors hover:text-white"
            >
              <GearIcon />
              {/* The creator has no other cue that someone asked for deletion. */}
              {pendingDeleteRequests > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#0b0c18]"
                />
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="flex items-center gap-1 text-[28px] font-bold leading-tight tracking-tight text-zinc-50 sm:text-3xl">
            <span className="min-w-0 break-words">{group.name}</span>
            {isCreator && (
              <button
                type="button"
                onClick={handleRenameGroup}
                title="Rename group"
                aria-label="Rename group"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-brand-300"
              >
                <Pencil aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </h2>
          {group.description && (
            <p className="text-sm text-zinc-400">{group.description}</p>
          )}
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            aria-haspopup="dialog"
            aria-label={`${activeMembers.length} ${
              activeMembers.length === 1 ? "member" : "members"
            }: ${activeMembers.map((m) => m.name).join(", ")}. Manage members`}
            className="-ml-1 inline-flex min-h-[44px] w-fit items-center gap-2.5 rounded-full px-1 pr-3 transition-colors hover:bg-white/[0.05]"
          >
            <AvatarStack
              people={activeMembers.map((m) => ({ name: m.name, id: m.userId, guest: m.isGuest }))}
              max={5}
              size="sm"
            />
            <span className="text-xs font-medium text-zinc-400">
              {activeMembers.length} {activeMembers.length === 1 ? "member" : "members"}
            </span>
          </button>
        </div>
      </header>

      <nav aria-label="Group sections" className="glass relative flex gap-1 rounded-2xl p-1.5">
        {(
          [
            { key: "active", label: "Active", icon: ActiveIcon },
            { key: "history", label: "Settled", icon: HistoryIcon },
            { key: "report", label: "Report", icon: ReportIcon },
            { key: "activity", label: "Activity", icon: ActivityIcon },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => switchTab(t.key)}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "relative flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-medium transition-all sm:flex-none sm:gap-2 sm:px-4",
              tab === t.key
                ? "glass-active text-white"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            )}
          >
            <t.icon />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      <div key={tab} className="flex flex-col gap-6">
        {tab === "active" && (
          <>
            <YourPosition
              settlements={settlements}
              members={group.members}
              userId={user?.userId}
              cur={baseCurrency}
              groupName={group.name}
              hasExpenses={expenseTotal > 0 || activeAmount > 0}
              payingKey={payingKey}
              onSettlePayment={handleSettlePayment}
              onUpiStart={(s) => {
                pendingUpi.current = s;
              }}
              onRemind={handleRemind}
              remindingKey={remindingKey}
            />

            {settlements.length > 0 && (
              <SettleUpSection
                settlements={settlements}
                settling={settling}
                onSettle={handleSettle}
                // The server refuses a debtor closing the books on their own
                // debt; don't offer them the button.
                canSettleAll={
                  user?.userId === group.createdBy ||
                  settlements.some((s) => s.to.id === user?.userId)
                }
                onSettlePayment={handleSettlePayment}
                onUpiStart={(s) => {
                  pendingUpi.current = s;
                }}
                groupName={group.name}
                payingKey={payingKey}
                onRemind={handleRemind}
                remindingKey={remindingKey}
                userId={user?.userId}
                cur={baseCurrency}
                guestIds={guestIds}
              />
            )}

            <MembersSection
              members={group.members}
              balances={balances}
              cur={baseCurrency}
              userId={user?.userId}
              onManage={() => setShowSettings(true)}
              // A quiet way into the coach, under the balances it will explain.
              footer={
                expenseTotal > 0 || activeAmount > 0 ? (
                  <div className="mt-1 flex justify-end">
                    <AskCoachLink
                      question={groupQuestion(group.name)}
                      label="Ask coach for a summary"
                      ariaLabel={`Ask coach for a summary of ${group.name}`}
                      className="-mb-3 -mr-2"
                    />
                  </div>
                ) : null
              }
            />

            {activeMembers.length > 1 && (
              <section className="glass flex flex-col gap-3 rounded-3xl p-4 sm:p-5">
                <h3>
                  <button
                    type="button"
                    onClick={togglePairPicker}
                    aria-expanded={pairOpen || !!pair}
                    aria-controls="pair-picker"
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60"
                  >
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-zinc-100">Between two members</span>
                      <span className="text-xs font-normal text-zinc-400">
                        {pair
                          ? `${pair.memberA.name} and ${pair.memberB.name}`
                          : "What any two people have between them"}
                      </span>
                    </span>
                    <ChevronDownIcon
                      className={cn(
                        "shrink-0 text-zinc-400 transition-transform duration-200",
                        (pairOpen || pair) && "rotate-180"
                      )}
                    />
                  </button>
                </h3>
                {(pairOpen || pair) && (
                  <div id="pair-picker" className="splitzy-fade-in flex flex-col gap-3">
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Pick two members">
                      {activeMembers.map((m) => {
                        const isA = pairA === m.userId;
                        const isB = pairB === m.userId;
                        const ring = isA
                          ? "rgba(139, 124, 255, 0.7)"
                          : isB
                            ? "rgba(92, 242, 181, 0.6)"
                            : "rgba(255, 255, 255, 0.08)";
                        return (
                          <button
                            key={m.userId}
                            type="button"
                            onClick={() => selectPairMember(m.userId)}
                            aria-pressed={isA || isB}
                            className={cn(
                              "inline-flex min-h-[44px] items-center gap-2 rounded-full py-1 pl-1.5 pr-3.5 text-sm font-medium transition-all active:scale-[0.97]",
                              isA || isB
                                ? "bg-white/[0.1] text-zinc-50"
                                : "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100"
                            )}
                            style={{ boxShadow: `inset 0 0 0 1px ${ring}` }}
                          >
                            <Avatar name={m.name} id={m.userId} guest={m.isGuest} size="sm" decorative />
                            {m.userId === user?.userId ? `${m.name} (you)` : m.name}
                          </button>
                        );
                      })}
                    </div>

                    {pair ? (
                      <div className="flex flex-col gap-1 rounded-2xl bg-white/[0.04] p-3.5" aria-live="polite">
                        <div
                          className="text-lg font-semibold tracking-tight"
                          style={{ color: Math.abs(pair.net) < 0.01 ? undefined : MINT }}
                        >
                          {Math.abs(pair.net) < 0.01
                            ? "They're square"
                            : pair.net > 0
                              ? `${pair.memberB.name} owes ${pair.memberA.name} ${baseMoney(pair.net)}`
                              : `${pair.memberA.name} owes ${pair.memberB.name} ${baseMoney(-pair.net)}`}
                        </div>
                        <div className="text-sm text-zinc-300">
                          {pair.expenseCount}{" "}
                          {pair.expenseCount === 1 ? "expense" : "expenses"} together
                          · {baseMoney(pair.total)}
                        </div>
                        <div className="text-xs text-zinc-400">
                          {pair.memberA.name} {baseMoney(pair.shareA)} ·{" "}
                          {pair.memberB.name} {baseMoney(pair.shareB)}
                        </div>
                        {/* The group plan nets debts through other people, so it
                            can differ from what is directly between two members. */}
                        <div className="mt-1 text-[11px] text-zinc-500">
                          Only expenses one of them paid for the other. The Settle Up
                          plan above may route this through someone else.
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-400">
                        Pick two members to see what they have between them.
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Bottom room on phones so the global + button never sits on the
                last row or the pagination. */}
            <section aria-labelledby="group-expenses-title" className="flex flex-col gap-3 pb-20 sm:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h3
                  id="group-expenses-title"
                  className="flex items-center gap-2 text-base font-semibold text-zinc-100"
                >
                  {pair ? "Shared expenses" : "Active expenses"}
                  <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-300">
                    {pair ? visibleExpenses.length : expenseTotal}
                  </span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {/* Settling is otherwise only reachable from the Settle Up
                      panel, which is hidden once every balance is square. */}
                  {settlements.length === 0 && expenses.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSettle}
                      disabled={settling}
                      className={cn(actionBtn, "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25")}
                    >
                      {settling ? "Settling…" : "Mark all settled"}
                    </button>
                  )}
                  {!pair && (
                    <button
                      type="button"
                      onClick={() => setOnlyMine((v) => !v)}
                      aria-pressed={onlyMine}
                      className={cn(
                        actionBtn,
                        "font-medium",
                        onlyMine
                          ? "bg-emerald-400/15 text-emerald-200"
                          : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100"
                      )}
                    >
                      {onlyMine && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
                      Only mine
                    </button>
                  )}
                  {/* sm and up; on phones the global + button adds. */}
                  <button
                    type="button"
                    onClick={() => openAdd()}
                    className={cn(
                      actionBtn,
                      "hidden bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-4 text-sm text-white shadow-lg shadow-brand-500/30 hover:brightness-110 sm:inline-flex"
                    )}
                  >
                    <PlusIcon />
                    Add expense
                  </button>
                </div>
              </div>

              {!pair && expenseTotal > 0 && (
                <dl className="grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-white/[0.04] px-4 py-3">
                    <dt className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                      {onlyMine ? "Total · with me" : "Active total"}
                    </dt>
                    <dd
                      className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight text-zinc-50 sm:text-2xl"
                      title={baseMoney(activeAmount)}
                    >
                      {headlineMoney(activeAmount, baseCurrency)}
                    </dd>
                  </div>
                  <div className="rounded-2xl bg-white/[0.04] px-4 py-3">
                    <dt className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                      Your share
                    </dt>
                    <dd
                      className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl"
                      style={{ color: MINT }}
                      title={baseMoney(activeMine)}
                    >
                      {headlineMoney(activeMine, baseCurrency)}
                    </dd>
                  </div>
                </dl>
              )}

              {showPagination && (
                <p className="text-xs text-zinc-400">
                  Showing {rangeStart}–{rangeEnd} of {expenseTotal}
                </p>
              )}

              {visibleExpenses.length === 0 ? (
                <div className="glass rounded-3xl">
                  {pair ? (
                    <EmptyState
                      compact
                      icon={<Handshake />}
                      title="Nothing shared yet"
                      text={`${pair.memberA.name} and ${pair.memberB.name} have no expenses together.`}
                    />
                  ) : onlyMine ? (
                    <EmptyState
                      compact
                      icon={<UserRoundCheck />}
                      title="Nothing of yours here"
                      text="No active expenses include you."
                      action={{ label: "Show everyone's", onClick: () => setOnlyMine(false) }}
                    />
                  ) : justSettled !== null ? (
                    <EmptyState
                      icon={<PartyPopper />}
                      title="All square!"
                      text={`${justSettled} ${
                        justSettled === 1 ? "expense" : "expenses"
                      } moved to Settled. A fresh start for ${group.name}.`}
                      action={{ label: "Add an expense", onClick: () => openAdd() }}
                      secondaryAction={{ label: "View settled", onClick: () => switchTab("history") }}
                    />
                  ) : (
                    <EmptyState
                      icon={<ReceiptText />}
                      title="No active expenses"
                      text="Add one and Splitzy works out who owes whom. Settled ones are kept under Settled."
                      action={{ label: "Add an expense", onClick: () => openAdd() }}
                      secondaryAction={{ label: "View settled", onClick: () => switchTab("history") }}
                    />
                  )}
                </div>
              ) : (
                <GroupExpenseList
                  expenses={visibleExpenses}
                  userId={user?.userId}
                  cur={baseCurrency}
                  guestIds={guestIds}
                  onEdit={(e) => setEditingExpense(e)}
                  onRepeat={repeatExpense}
                  onDelete={handleDeleteExpense}
                />
              )}

              {showPagination && (
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onChange={setPage}
                />
              )}
            </section>
          </>
        )}

        {tab === "history" && (
          historyLoading && settlementHistory.length === 0 ? (
            <SkeletonList rows={4} label="Loading settled history" />
          ) : (
            <SettledHistoryView
              history={settlementHistory}
              base={baseCurrency}
              onReopen={confirmReopen}
              reopening={reopening}
            />
          )
        )}

        {tab === "report" && (
          <GroupReport groupId={groupId} groupName={group.name} />
        )}

        {tab === "activity" && (
          <GroupActivityView groupId={groupId} userId={user?.userId} refreshKey={savedTick} />
        )}
      </div>

      {showSettings && (
        <GroupSettingsModal
          onClose={() => setShowSettings(false)}
          viewerId={user?.userId}
          creatorId={group.createdBy}
          groupName={group.name}
          onRename={renameGroup}
          members={group.members}
          onRemoveMember={handleRemoveMember}
          removingId={removingMemberId}
          suggestions={suggestions}
          suggestionsOpen={memberFocused}
          setSuggestionsOpen={setMemberFocused}
          newMember={newMember}
          setNewMember={setNewMember}
          onAddMember={handleAddMember}
          addingMember={addingMember}
          newGuest={newGuest}
          setNewGuest={setNewGuest}
          onAddGuest={handleAddGuest}
          addingGuest={addingGuest}
          muted={muted}
          muteBusy={muteBusy}
          onToggleMute={handleToggleMute}
          shareId={shareId}
          shareUrl={shareUrl}
          shareBusy={shareBusy}
          onToggleShare={toggleShare}
          onCopyShare={copyShare}
          copied={copied}
          deleteRequests={deleteRequests}
          deleteRequestBusy={deleteRequestBusy}
          onDeleteGroup={handleDeleteGroup}
          onRequestDelete={handleRequestDelete}
          onLeave={handleLeave}
          onInviteGuest={handleInviteGuest}
          onClearDeleteRequests={handleClearDeleteRequests}
        />
      )}

      {editingExpense && (
        <AddExpenseModal
          editExpense={{ ...editingExpense, type: "group", groupId }}
          onClose={() => setEditingExpense(null)}
          // The modal announces the save (splitzy:expense-saved), which
          // refetches this page; no second fetch here.
          onSaved={() => setEditingExpense(null)}
        />
      )}
    </div>
  );
}

/** Read-only on the Active tab: who is in the group and where each stands.
 *  Inviting, adding guests and removing members happen in the settings modal. */
function MembersSection({
  members,
  balances,
  cur,
  userId,
  onManage,
  footer,
}: {
  members: Member[];
  balances: Balance[];
  cur: string;
  userId?: string;
  onManage: () => void;
  /** Shown under the member chips, e.g. the "Ask coach" link. */
  footer?: React.ReactNode;
}) {
  const money = (n: number) => formatMoney(n, cur);
  const activeCount = members.filter((m) => m.isActive).length;
  return (
    <section aria-labelledby="group-members-title" className="glass rounded-3xl p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="group-members-title" className="text-sm font-semibold text-zinc-100">
          Members <span className="font-normal text-zinc-400">· {activeCount}</span>
        </h3>
        <button
          type="button"
          onClick={onManage}
          aria-haspopup="dialog"
          className="-mr-2 inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.05] hover:text-brand-200"
        >
          Manage
        </button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {members.map((m) => {
          const bal = balances.find((b) => b.memberId === m.userId);
          const net = bal?.netBalance ?? 0;
          const tone = !m.isActive
            ? "rgba(255, 255, 255, 0.05)"
            : net > 0.01
              ? "rgba(92, 242, 181, 0.32)"
              : net < -0.01
                ? "rgba(255, 107, 138, 0.32)"
                : "rgba(255, 255, 255, 0.08)";
          return (
            <li
              key={m.userId}
              className={cn(
                "flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.04] py-1 pl-1 pr-3",
                !m.isActive && "opacity-60"
              )}
              style={{ boxShadow: `inset 0 0 0 1px ${tone}` }}
            >
              <Avatar name={m.name} id={m.userId} guest={m.isGuest} size="sm" decorative />
              <span className="min-w-0 break-words text-sm text-zinc-200">
                {m.name}
                {m.userId === userId && <span className="text-zinc-500"> (you)</span>}
              </span>
              {m.isGuest && (
                <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-zinc-300">
                  guest
                </span>
              )}
              {!m.isActive && (
                <span className="rounded-full bg-amber-400/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-amber-300">
                  left
                </span>
              )}
              {bal && (
                <span
                  className="whitespace-nowrap text-xs font-semibold tabular-nums"
                  style={{ color: net > 0.01 ? MINT : net < -0.01 ? ROSE : "#a1a1aa" }}
                >
                  {net > 0.01 ? "+" : ""}
                  {money(net)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {footer}
    </section>
  );
}

function SettleUpSection({
  settlements,
  settling,
  onSettle,
  canSettleAll,
  onSettlePayment,
  onUpiStart,
  groupName,
  payingKey,
  onRemind,
  remindingKey,
  userId,
  cur,
  guestIds,
}: {
  settlements: Settlement[];
  settling: boolean;
  onSettle: () => void;
  /** Creator, or someone owed money — the only people who may close the books on open debts. */
  canSettleAll: boolean;
  /** `amount` may be less than the row: a part-payment. */
  onSettlePayment: (s: Settlement, amount: number) => void;
  /** A "Pay via UPI" link was followed for this row. */
  onUpiStart: (s: Settlement) => void;
  groupName: string;
  payingKey: string | null;
  onRemind: (s: Settlement) => void;
  remindingKey: string | null;
  userId?: string;
  cur: string;
  guestIds: Set<string>;
}) {
  const money = (n: number) => formatMoney(n, cur);
  // The row whose "Settle" was pressed; its editor records all or part.
  const [editingKey, setEditingKey] = useState<string | null>(null);
  // The viewer's own transfers already sit in the position card above, so
  // the whole plan starts folded away; the viewer's toggle wins after that.
  const [open, setOpen] = useState(false);
  const count = settlements.length;
  const guest = (id: string) => guestIds.has(id) || isGuestId(id);
  const nameOf = (p: { id: string; name: string }) => (p.id === userId ? "You" : p.name);

  return (
    <section aria-labelledby="settle-up-title" className="glass relative overflow-hidden rounded-3xl p-4 sm:p-5">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/70 to-transparent"
      />
      <div className="flex items-center justify-between gap-3">
        <h3 id="settle-up-title" className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="settle-up-rows"
            className="flex min-h-[44px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="1" x2="12" y2="23" />
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
              Settle Up
              <ChevronDownIcon
                className={cn("text-amber-200/70 transition-transform duration-200", open && "rotate-180")}
              />
            </span>
            <span className="text-xs font-normal text-zinc-400">
              {count} {count === 1 ? "payment settles" : "payments settle"} everyone up
            </span>
          </button>
        </h3>
        {canSettleAll && (
          <button
            type="button"
            onClick={(e) => {
              // Settling is not a request to fold or unfold the panel.
              e.stopPropagation();
              onSettle();
            }}
            disabled={settling}
            className={cn(actionBtn, "bg-amber-400 px-4 text-black shadow-lg shadow-amber-500/25")}
          >
            {settling ? "Settling…" : "Mark as Settled"}
          </button>
        )}
      </div>
      <ul id="settle-up-rows" hidden={!open} className={cn(open && "mt-3 flex flex-col gap-2")}>
        {settlements.map((s, i) => {
          const rowKey = settleKey(s);
          // Only the creditor can nudge, and only a real account can be
          // notified — guests have no inbox to nudge.
          const canRemind = !!userId && s.to.id === userId && !isGuestId(s.from.id);
          const reminded = recentlyReminded(s.remindedAt);
          const editing = editingKey === rowKey;
          return (
            <li
              key={rowKey}
              className="splitzy-fade-in flex flex-col gap-2.5 rounded-2xl bg-white/[0.04] p-3"
              style={{ animationDelay: `${i * 50}ms` }}
            >
              {/* Names are never cut short: on a phone "SUSHANT SIN… → Y…"
                  hid who pays whom. On a phone the payer shares the first
                  line with the amount and "pays → payee" gets the whole
                  second line; from sm up it is one line that wraps if it must. */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm sm:flex sm:flex-wrap sm:gap-x-2">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Avatar name={s.from.name} id={s.from.id} guest={guest(s.from.id)} size="sm" decorative />
                  <span className="min-w-0 break-words font-medium" style={{ color: ROSE }}>
                    {nameOf(s.from)}
                  </span>
                </span>
                <span className="whitespace-nowrap font-semibold tabular-nums text-zinc-50 sm:order-last sm:ml-auto sm:pl-2">
                  {money(s.amount)}
                </span>
                <span className="col-span-2 inline-flex min-w-0 items-center gap-2">
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-zinc-400">
                    {s.from.id === userId ? "pay" : "pays"}
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-zinc-500">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                  <Avatar name={s.to.name} id={s.to.id} guest={guest(s.to.id)} size="sm" decorative />
                  <span className="min-w-0 break-words font-medium" style={{ color: MINT }}>
                    {/* "Sandeep pays you", not "pays You". */}
                    {s.to.id === userId ? "you" : s.to.name}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingKey(editing ? null : rowKey)}
                  disabled={payingKey !== null}
                  aria-expanded={editing}
                  title={`Record that ${s.from.name} paid ${s.to.name} — all of it or part`}
                  className={cn(actionBtn, "bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25")}
                >
                  {payingKey === rowKey ? "Recording…" : "Settle"}
                </button>
                {s.from.id === userId && (
                  <UpiPayLink settlement={s} groupName={groupName} onStart={onUpiStart} showId />
                )}
                {canRemind && (
                  <button
                    type="button"
                    onClick={() => onRemind(s)}
                    disabled={reminded || remindingKey !== null}
                    title={
                      reminded
                        ? `${s.from.name} was reminded in the last 24 hours`
                        : `Remind ${s.from.name} to settle up`
                    }
                    className={cn(actionBtn, "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25")}
                  >
                    {remindingKey === rowKey ? "…" : reminded ? "Reminded" : "Remind"}
                  </button>
                )}
              </div>
              {editing && (
                <SettleAmountForm
                  settlement={s}
                  cur={cur}
                  busy={payingKey !== null}
                  onCancel={() => setEditingKey(null)}
                  onSubmit={(amount) => {
                    setEditingKey(null);
                    onSettlePayment(s, amount);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SettledHistoryView({
  history,
  base,
  onReopen,
  reopening,
}: {
  history: SettlementRecord[];
  base: string;
  onReopen: (rec: SettlementRecord) => void;
  reopening: boolean;
}) {
  if (history.length === 0) {
    return (
      <div className="glass rounded-3xl">
        <EmptyState
          icon={<Archive />}
          title="No settled history yet"
          text="When the group settles up, each closed batch is kept here with who paid whom."
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {history.map((record, i) => (
        <section
          key={record.settlementId}
          className="splitzy-pop-in relative overflow-hidden rounded-xl border border-zinc-800/80 bg-gradient-to-b from-zinc-900/60 to-zinc-950/40 p-3 backdrop-blur-sm sm:p-5"
          style={{ animationDelay: `${i * 50}ms` }}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/60 to-transparent" />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">
              Settled on{" "}
              {new Date(record.settledAt).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </h3>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-400 ring-1 ring-emerald-500/30">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {record.expenses.length} expenses
              </span>
              {/* Only the newest batch can go back — reviving an older one
                  while newer settlements exist would interleave two closed
                  periods into one active window. */}
              {i === 0 && (
                <button
                  onClick={() => onReopen(record)}
                  disabled={reopening}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                >
                  {reopening ? "Reopening…" : "Reopen"}
                </button>
              )}
            </div>
          </div>

          <SettlementSummary
            expenses={record.expenses}
            transfers={record.transfers}
            base={base}
          />
        </section>
      ))}
    </div>
  );
}

function SettlementSummary({
  expenses,
  transfers,
  base,
}: {
  expenses: Expense[];
  transfers?: SettlementTransfer[];
  base: string;
}) {
  // Base-currency figures throughout, matching calculateBalances and the live
  // Settle Up panel — splits are stored in the entry currency, so they are
  // scaled by the same base/entry ratio.
  const total = expenses.reduce((sum, e) => sum + (e.amountBase ?? e.amount), 0);
  const money = (n: number) => formatMoney(n, base);

  const members = new Map<string, { name: string; paid: number; share: number }>();
  for (const e of expenses) {
    const baseAmt = e.amountBase ?? e.amount;
    const ratio = e.amount > 0 ? baseAmt / e.amount : 1;
    const payerId = e.paidBy?.id ?? e.paidBy?.name;
    if (!members.has(payerId)) {
      members.set(payerId, { name: e.paidBy.name, paid: 0, share: 0 });
    }
    members.get(payerId)!.paid += baseAmt;

    for (const s of e.splits ?? []) {
      if (!members.has(s.memberId)) {
        members.set(s.memberId, { name: s.name, paid: 0, share: 0 });
      }
      members.get(s.memberId)!.share += s.amount * ratio;
    }
  }

  const sorted = Array.from(members.values()).sort(
    (a, b) => b.paid - b.share - (a.paid - a.share)
  );

  // Minimal-transfer plan recomputed from Paid − Share (greedy
  // largest-creditor/largest-debtor matching — same as the active settle).
  const creditors = sorted
    .filter((m) => m.paid - m.share > 0.01)
    .map((m) => ({ name: m.name, amt: m.paid - m.share }));
  const debtors = sorted
    .filter((m) => m.share - m.paid > 0.01)
    .map((m) => ({ name: m.name, amt: m.share - m.paid }))
    .sort((a, b) => b.amt - a.amt);
  const plan: { from: string; to: string; amount: number }[] = [];
  let ci = 0;
  let di = 0;
  while (di < debtors.length && ci < creditors.length) {
    const x = Math.min(debtors[di].amt, creditors[ci].amt);
    plan.push({
      from: debtors[di].name,
      to: creditors[ci].name,
      amount: Math.round(x * 100) / 100,
    });
    debtors[di].amt -= x;
    creditors[ci].amt -= x;
    if (debtors[di].amt < 0.01) di++;
    if (creditors[ci].amt < 0.01) ci++;
  }

  const settledVia =
    transfers && transfers.length > 0
      ? transfers.map((t) => ({
          from: t.from.name,
          to: t.to.name,
          amount: t.amount,
        }))
      : plan;

  return (
    <div className="flex flex-col gap-3">
      <div className="text-[11px] text-zinc-500">
        Total:{" "}
        <span className="font-semibold tabular-nums text-zinc-200">
          {money(total)}
        </span>
      </div>

      {/* Who paid whom in this settlement. Batches closed after settle-up
          payments were tracked carry the real transfers; older ones fall back
          to the plan recomputed from Paid − Share. */}
      {settledVia.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-400/90">
            Settled via
          </div>
          {settledVia.map((p, i) => (
            <div
              key={`${p.from}→${p.to}-${i}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-zinc-950/40 px-2.5 py-1.5"
            >
              <div className="min-w-0 flex-1 text-[11px] leading-snug">
                <span className="text-red-400">{p.from}</span>
                <ArrowRight aria-hidden="true" className="mx-1 inline h-3 w-3 align-[-2px] text-zinc-600" />
                <span className="sr-only"> to </span>
                <span className="text-emerald-400">{p.to}</span>
              </div>
              <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums text-zinc-200">
                {money(p.amount)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Compact grid table (app-style) — fits phone widths without the
          oversized monospace look; numbers never wrap. */}
      <div className="overflow-hidden rounded-lg border border-zinc-800/60">
        <div className="grid grid-cols-[minmax(64px,1.2fr)_1fr_1fr_1.1fr] gap-x-2 border-b border-zinc-800/60 bg-zinc-900/60 px-2.5 py-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
          <span>Member</span>
          <span className="text-right">Paid</span>
          <span className="text-right">Share</span>
          <span className="text-right">Net</span>
        </div>
        {sorted.map((m) => {
          const net = m.paid - m.share;
          return (
            <div
              key={m.name}
              className="grid grid-cols-[minmax(64px,1.2fr)_1fr_1fr_1.1fr] items-center gap-x-2 px-2.5 py-1.5 text-[11px] tabular-nums odd:bg-white/[0.015]"
            >
              <span className="truncate text-zinc-200">{m.name}</span>
              <span className="whitespace-nowrap text-right text-zinc-400">{money(m.paid)}</span>
              <span className="whitespace-nowrap text-right text-zinc-400">{money(m.share)}</span>
              <span
                className={cn(
                  "whitespace-nowrap text-right font-semibold",
                  net > 0.01
                    ? "text-emerald-400"
                    : net < -0.01
                    ? "text-red-400"
                    : "text-zinc-500"
                )}
              >
                {net > 0 ? "+" : ""}{money(net)}
              </span>
            </div>
          );
        })}
        <div className="grid grid-cols-[minmax(64px,1.2fr)_1fr_1fr_1.1fr] gap-x-2 border-t border-zinc-700/60 bg-zinc-900/40 px-2.5 py-1.5 text-[11px] tabular-nums">
          <span className="font-semibold text-zinc-200">Total</span>
          <span className="whitespace-nowrap text-right font-semibold text-zinc-200">{money(total)}</span>
          <span className="whitespace-nowrap text-right font-semibold text-zinc-200">
            {money(sorted.reduce((s, m) => s + m.share, 0))}
          </span>
          <span className="text-right text-zinc-500">—</span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {expenses.map((e) => (
          <div
            key={e._id}
            className="flex items-center gap-3 rounded-2xl bg-white/[0.035] px-3 py-2 text-xs"
          >
            <CategoryBadge category={e.isSettlement ? "Settlement" : e.category} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-zinc-200">{e.description}</span>
              <span className="truncate text-zinc-400">
                Paid by {e.paidBy.name} ·{" "}
                {formatDay(e.date)} ·{" "}
                {e.splitAmong.map((m) => m.name).join(", ")}
              </span>
            </div>
            <span className="shrink-0 tabular-nums text-zinc-200">
              {formatMoney(e.amount, e.currency ?? base)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  const pages = pageNumbers(page, totalPages);
  return (
    <div className="flex items-center justify-center gap-1 rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 backdrop-blur-sm">
      <PageBtn disabled={page === 1} onClick={() => onChange(page - 1)} aria-label="Previous">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </PageBtn>
      {pages.map((p, i) =>
        p === "…" ? (
          <span key={`e-${i}`} className="px-2 text-xs text-zinc-600">
            …
          </span>
        ) : (
          <PageBtn key={p} active={p === page} onClick={() => onChange(p)}>
            {p}
          </PageBtn>
        )
      )}
      <PageBtn
        disabled={page === totalPages}
        onClick={() => onChange(page + 1)}
        aria-label="Next"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </PageBtn>
    </div>
  );
}

function PageBtn({
  active,
  disabled,
  onClick,
  children,
  ...rest
}: {
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-medium transition-all",
        active
          ? "border-brand-500/60 bg-brand-500/15 text-brand-500 shadow-[0_0_15px_-5px_rgba(99,102,241,0.6)]"
          : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200",
        disabled &&
          "cursor-not-allowed opacity-40 hover:border-zinc-800 hover:text-zinc-400"
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function pageNumbers(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "…")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("…");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push("…");
  pages.push(total);
  return pages;
}

function ActiveIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 9-9 9.74 9.74 0 0 0-7 3" />
      <path d="M3 4v5h5" />
      <path d="M12 7v5l4 2" />
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function ReportIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
      <path d="M22 12A10 10 0 0 0 12 2v10z" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function BellOffIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      <path d="M18.63 13A17.89 17.89 0 0 1 18 8" />
      <path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14" />
      <path d="M18 8a6 6 0 0 0-9.33-5" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}
