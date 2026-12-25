import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  Share,
  Text,
  View,
} from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";
import {
  Redirect,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { useAuth } from "../../lib/auth";
import type {
  Balance,
  Expense,
  Group,
  Member,
  Settlement,
  SettlementRecord,
  KnownPerson,
  PairBalance,
} from "../../lib/types";
import {
  AppBackground,
  GradientButton,
  Input,
  KeyboardAwareScreen,
} from "../../components/ui";
import { GroupReportView } from "../../components/GroupReportView";
import { GroupActivityView } from "../../components/GroupActivityView";
import { GroupSettingsSheet } from "../../components/GroupSettingsSheet";
import { WEB_BASE_URL } from "../../lib/api";
import { formatMoney } from "../../lib/currency";
import { formatDay } from "../../lib/dates";
import { getBaseCurrency } from "../../lib/prefs";
import { headlineMoney, toDaySections } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { theme, useTheme } from "../../lib/theme";

import { Glass, GlassButton, GlassSegmented } from "../../components/glass";
import { Avatar } from "../../components/Avatar";
import { EmptyState } from "../../components/EmptyState";
import { SkeletonCard, SkeletonList } from "../../components/Skeleton";
import { celebrate } from "../../components/Celebrate";
import { MyPosition, settleKey } from "../../components/group/MyPosition";
import { PayEditor } from "../../components/group/PayEditor";
import { DayHeader, GroupExpenseRow } from "../../components/group/GroupExpenseRow";
import { MembersCard, PairPicker } from "../../components/group/Members";
type Tab = "active" | "settled" | "report" | "activity";
const GROUP_TABS = [
  { id: "active", label: "Active" },
  { id: "settled", label: "Settled" },
  { id: "report", label: "Report" },
  { id: "activity", label: "Activity" },
] as const satisfies readonly { id: Tab; label: string }[];

// Groups are single-currency in practice (v1); format amounts with the
// currency most of the group's expenses were entered in, instead of a
// hardcoded ₹ that mislabels non-INR groups.
function dominantCurrency(expenses: { currency?: string }[]): string {
  const counts = new Map<string, number>();
  for (const e of expenses) {
    const c = e.currency ?? "INR";
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "INR";
}

// Outline bell / bell-off (Feather's paths). The app has no icon font, and
// react-native-svg is already a dependency, so the two glyphs are drawn inline.
function BellIcon({ off, color }: { off: boolean; color: string }) {
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {off ? (
        <>
          <Path d="M13.73 21a2 2 0 0 1-3.46 0" />
          <Path d="M18.63 13A17.89 17.89 0 0 1 18 8" />
          <Path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14" />
          <Path d="M18 8a6 6 0 0 0-9.33-5" />
          <Line x1={1} y1={1} x2={23} y2={23} />
        </>
      ) : (
        <>
          <Path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <Path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </>
      )}
    </Svg>
  );
}

// Gear, plus and chevron — same approach as the bell (Feather's paths).
function GearIcon({ color }: { color: string }) {
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Circle cx={12} cy={12} r={3} />
      <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Svg>
  );
}

function PlusIcon({ color }: { color: string }) {
  return (
    <Svg
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Line x1={12} y1={5} x2={12} y2={19} />
      <Line x1={5} y1={12} x2={19} y2={12} />
    </Svg>
  );
}

/** Points down when collapsed, flips up when expanded. */
function ChevronIcon({ up, color }: { up: boolean; color: string }) {
  return (
    <Svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={up ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
    </Svg>
  );
}

export default function GroupDetailScreen() {
  // `tab` comes from a tapped notification (lib/notificationRoute.ts).
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const groupId = id ?? "";
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const th = useTheme();

  const [group, setGroup] = useState<Group | null>(null);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [activeTotal, setActiveTotal] = useState(0);
  const [activeMine, setActiveMine] = useState(0);
  const [expenseTotal, setExpenseTotal] = useState(0);
  // Quick toggle on the Active tab: only rows I carry a share of.
  const [onlyMine, setOnlyMine] = useState(false);
  // Pairwise view: the expenses two members share, and what that leaves
  // between them specifically.
  const [pairA, setPairA] = useState<string | null>(null);
  const [pairB, setPairB] = useState<string | null>(null);
  const [pair, setPair] = useState<PairBalance | null>(null);
  // Bumped after a delete so the pair view refetches what the two now share.
  const [pairNonce, setPairNonce] = useState(0);
  const [baseCurrency, setBaseCurrency] = useState("INR");
  const [history, setHistory] = useState<SettlementRecord[]>([]);
  const [tab, setTab] = useState<Tab>(
    initialTab === "settled" || initialTab === "report" || initialTab === "activity"
      ? initialTab
      : "active"
  );
  const [loading, setLoading] = useState(true);
  // The group was deleted, or the viewer was removed from it — typically
  // reached by tapping an old notification. Web says "Group not found";
  // this screen used to render an empty "All cleared!" with an add button.
  const [notFound, setNotFound] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [settling, setSettling] = useState(false);
  const [newMember, setNewMember] = useState("");
  // People already sharing a group with you — so adding a flatmate is a tap
  // rather than typing their address again.
  const [people, setPeople] = useState<KnownPerson[]>([]);
  // Suggestions belong to the invite field, so they appear while it has focus
  // and get out of the way otherwise.
  const [memberFocused, setMemberFocused] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [newGuest, setNewGuest] = useState("");
  const [addingGuest, setAddingGuest] = useState(false);
  const [shareId, setShareId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  const cur = dominantCurrency(expenses);
  const money = (n: number) => formatMoney(n, cur);
  // Balances, the settle-up plan and the Active/my-share totals are all
  // base-currency figures (calculateBalances works on amountBase); only the
  // expense rows themselves carry an entry-currency amount. Labelling the
  // former with the group's entry currency showed a base number under a
  // foreign symbol.
  const baseMoney = (n: number) => formatMoney(n, baseCurrency);

  async function shareSplit() {
    if (sharing) return;
    setSharing(true);
    try {
      let id = shareId;
      if (!id) {
        const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/share`, { method: "POST" });
        id = res.ok ? ((await res.json().catch(() => ({})))?.shareId ?? null) : null;
        if (id) setShareId(id);
      }
      if (!id) return showAlert("Couldn't create share link");
      const url = `${WEB_BASE_URL}/share/${id}`;
      await Share.share({ message: `Here's our bill split: ${url}` });
    } catch {
      showAlert("Error", "Couldn't share the link — try again.");
    } finally {
      setSharing(false);
    }
  }

  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);

  function confirmRemoveMember(m: Member) {
    showAlert(
      `Remove ${m.name}?`,
      "Their past expenses and balances stay recorded — if they have any, they'll be marked as \"left\" and excluded from new expenses. Re-adding them brings them back.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            setRemovingMemberId(m.userId);
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/groups/${groupId}/members?memberId=${encodeURIComponent(m.userId)}`,
                { method: "DELETE" }
              );
              if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                showAlert("Error", data.error ?? "Couldn't remove member");
                return;
              }
              fetchAll();
            } catch {
              showAlert("Error", "Network error — member not removed.");
            } finally {
              setRemovingMemberId(null);
            }
          },
        },
      ]
    );
  }

  function stopSharing() {
    showAlert("Turn off sharing", "The public link will stop working.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Turn off", style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(`/api/projects/expense-tracker/groups/${groupId}/share`, { method: "DELETE" });
            // Only report sharing as off if the server revoked it — otherwise
            // the public link would still work while the UI says it's off.
            if (!res.ok) throw new Error();
            setShareId(null);
          } catch {
            showAlert("Error", "Couldn't turn off sharing — try again.");
          }
        },
      },
    ]);
  }

  // Fetch the pair whenever both ends are chosen. Server-side because the
  // list here is capped at 100 rows and the answer must cover the group.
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
  }, [authFetch, groupId, pairA, pairB, pairNonce]);

  // Settle-up rows are listed here but are not spending — the Total beside
  // this count excludes them, so the count must too.
  const spendCount = expenses.filter((e) => !e.isSettlement).length;

  // Settle Up panel: open by default only when someone owes the viewer (it
  // holds their Remind buttons). The viewer's own debts already sit in the
  // position card at the top with Pay and Settle, and anything else is other
  // people's business that just pushes the expenses down. null = untouched,
  // so the default can follow the data as it loads; once tapped, the
  // explicit choice wins.
  const [settleOpen, setSettleOpen] = useState<boolean | null>(null);
  const settleOwedToMe = settlements.some((s) => s.to.id === user?.userId);
  const settleExpanded = settleOpen ?? settleOwedToMe;
  const myNet =
    balances.find((b) => b.memberId === user?.userId)?.netBalance ?? 0;
  const settleSummary = `${settlements.length} ${
    settlements.length === 1 ? "payment" : "payments"
  } to settle · ${
    myNet < -0.01
      ? `you owe ${baseMoney(-myNet)}`
      : myNet > 0.01
        ? `you're owed ${baseMoney(myNet)}`
        : "you're all square"
  }`;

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
  // The list is fetched 100 at a time. In a busier group the count would
  // otherwise read "100" forever while the total beside it covered everything.
  const listTruncated = expenseTotal > expenses.length;
  const [loadingMore, setLoadingMore] = useState(false);

  /** Append the next 100 older rows. Rows that arrived meanwhile shift the
   *  pages, so anything already shown is skipped rather than duplicated. */
  async function loadOlder() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = Math.floor(expenses.length / 100) + 1;
      const res = await authFetch(
        `/api/projects/expense-tracker/expenses?groupId=${groupId}&limit=100&page=${page}&settled=false&includeSettlements=true${
          onlyMine ? "&mine=true" : ""
        }`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert("Error", data.error ?? "Couldn't load older expenses");
        return;
      }
      setExpenses((prev) => {
        const seen = new Set(prev.map((x) => x._id));
        return [...prev, ...((data.expenses ?? []) as Expense[]).filter((x) => !seen.has(x._id))];
      });
      if (typeof data.total === "number") setExpenseTotal(data.total);
    } catch {
      showAlert("Error", "Network error — try again.");
    } finally {
      setLoadingMore(false);
    }
  }
  // With a pair selected the list narrows to what those two share; otherwise
  // it is the group's active window as before.
  const pairExpenses = pair?.expenses ?? [];
  const visibleExpenses = pair ? pairExpenses : expenses;
  // Day sections for the list. A day's total is its spending in the group
  // currency; settle-up payments are not spending, so they add nothing.
  const daySections = useMemo(
    () =>
      toDaySections(
        pair ? pair.expenses : expenses,
        (e) => e.date,
        (e) => (e.isSettlement ? 0 : (e.amountBase ?? e.amount))
      ),
    [pair, expenses]
  );

  /** First tap picks one end, the next picks the other; tapping a chosen
   *  member releases that end so it can be reassigned. */
  function selectPairMember(id: string) {
    if (pairA === id) return setPairA(null);
    if (pairB === id) return setPairB(null);
    if (!pairA) return setPairA(id);
    setPairB(id);
  }

  const fetchAll = useCallback(async () => {
    try {
      const [gRes, bRes, eRes, sRes, hRes] = await Promise.all([
        authFetch(`/api/projects/expense-tracker/groups/${groupId}`),
        authFetch(`/api/projects/expense-tracker/reports/balances/${groupId}`),
        authFetch(
          // includeSettlements: this screen shows settle-up payments as their
          // own badged rows with an Undo action, unlike the global list.
          `/api/projects/expense-tracker/expenses?groupId=${groupId}&limit=100&settled=false&includeSettlements=true${
            onlyMine ? "&mine=true" : ""
          }`
        ),
        authFetch(
          `/api/projects/expense-tracker/reports/summary?groupId=${groupId}&settled=false${
            onlyMine ? "&mine=true" : ""
          }`
        ),
        authFetch(`/api/projects/expense-tracker/groups/${groupId}/history`),
      ]);
      if (gRes.status === 404 || gRes.status === 403) {
        setNotFound(true);
        setGroup(null);
        return;
      }
      const [g, b, e, s, h] = await Promise.all([
        gRes.json(), bRes.json(), eRes.json(), sRes.json(), hRes.json(),
      ]);
      setNotFound(false);
      setGroup(g.group ?? null);
      setPairA((prev) => prev ?? user?.userId ?? null);
      setShareId(g.group?.shareId ?? null);
      setBalances(b.balances ?? []);
      setSettlements(b.settlements ?? []);
      setExpenses(e.expenses ?? []);
      setExpenseTotal(e.total ?? 0);
      setActiveTotal(s.totalAmount ?? 0);
      setActiveMine(s.myShare ?? 0);
      // Balances, the plan, payments and the active totals are all in the
      // GROUP's currency; label with it. Older servers did not send one.
      setBaseCurrency(b.currency ?? (await getBaseCurrency(authFetch)));

      const pRes = await authFetch(
        `/api/projects/expense-tracker/people?excludeGroupId=${groupId}`
      );
      if (pRes.ok) {
        const pData = await pRes.json().catch(() => ({}));
        setPeople(pData.people ?? []);
      }
      setHistory(h.history ?? []);
    } catch {
      // keep last good state
    }
  }, [groupId, onlyMine, authFetch]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchAll().finally(() => setLoading(false));
    }, [fetchAll])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchAll();
    setRefreshing(false);
  }, [fetchAll]);

  function handleDelete(e: Expense) {
    const payment = !!e.isSettlement;
    showAlert(
      payment ? "Undo payment" : "Delete expense",
      payment
        ? `Undo "${e.description}"? The amount it paid off is owed again.`
        : `Delete "${e.description}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: payment ? "Undo" : "Delete",
          style: "destructive",
          onPress: () => void deleteNow(e),
        },
      ]
    );
  }

  /** Put a row back where it was, unless a refresh already brought it back. */
  function restoreRow(list: Expense[], e: Expense, at: number): Expense[] {
    if (at < 0 || list.some((x) => x._id === e._id)) return list;
    const next = [...list];
    next.splice(Math.min(at, next.length), 0, e);
    return next;
  }

  // The row leaves the list at once; if the server refuses, it goes back
  // where it was. Balances only move once the server has agreed (fetchAll).
  async function deleteNow(e: Expense) {
    const at = expenses.findIndex((x) => x._id === e._id);
    const pairAt = pair?.expenses.findIndex((x) => x._id === e._id) ?? -1;
    setExpenses((prev) => prev.filter((x) => x._id !== e._id));
    if (at >= 0) setExpenseTotal((t) => Math.max(0, t - 1));
    setPair((p) => (p ? { ...p, expenses: p.expenses.filter((x) => x._id !== e._id) } : p));
    try {
      const res = await authFetch(`/api/projects/expense-tracker/expenses/${e._id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      setPairNonce((n) => n + 1);
      fetchAll();
    } catch {
      setExpenses((prev) => restoreRow(prev, e, at));
      if (at >= 0) setExpenseTotal((t) => t + 1);
      setPair((p) => (p ? { ...p, expenses: restoreRow(p.expenses, e, pairAt) } : p));
      haptic.warning();
      showAlert("Error", e.isSettlement ? "Couldn't undo the payment" : "Failed to delete");
    }
  }

  function editExpense(e: Expense) {
    router.push({
      pathname: "/add-expense",
      params: { expense: JSON.stringify(e), groupId },
    });
  }

  // A fresh copy for today: same group, amount, currency, words and category.
  // Who paid and the split are chosen again on the form.
  function repeatExpense(e: Expense) {
    router.push({
      pathname: "/add-expense",
      params: {
        groupId,
        prefill: JSON.stringify({
          type: "group",
          direction: "expense",
          amount: e.amount,
          currency: e.currency,
          description: e.description,
          category: e.category,
        }),
      },
    });
  }

  function handleSettle() {
    // With debts still open, settling writes them off. Say which, so nobody
    // closes the books thinking it records the payments.
    const open = settlements
      .map((s) => `• ${s.from.name} → ${s.to.name}: ${baseMoney(s.amount)}`)
      .join("\n");
    showAlert(
      "Settle up",
      settlements.length > 0
        ? `These debts are still open and will be closed WITHOUT a payment being recorded:\n\n${open}\n\nOnly do this if they were paid outside the app or are being written off.`
        : "Settle all active expenses? They move to settled history and balances reset.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Settle",
          onPress: async () => {
            setSettling(true);
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/groups/${groupId}/settle`,
                { method: "POST" }
              );
              const data = await res.json();
              if (!res.ok) throw new Error(data.error ?? "Settlement failed");
              celebrate({ kind: "confetti", message: "All square! 🎉" });
              fetchAll();
            } catch (err) {
              showAlert(
                "Error",
                err instanceof Error ? err.message : "Settlement failed"
              );
            } finally {
              setSettling(false);
            }
          },
        },
      ]
    );
  }

  async function handleAddMember() {
    const email = newMember.trim();
    if (!email) return;
    setAddingMember(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to send invite");
      showAlert(
        "Invite sent",
        `${email} will join once they accept the invite (they'll get a notification).`
      );
      setNewMember("");
      fetchAll();
    } catch (err) {
      showAlert("Error", err instanceof Error ? err.message : "Failed");
    } finally {
      setAddingMember(false);
    }
  }

  async function handleAddGuest() {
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
      showAlert("Error", err instanceof Error ? err.message : "Failed");
    } finally {
      setAddingGuest(false);
    }
  }

  const [reopening, setReopening] = useState(false);

  function confirmReopen(rec: SettlementRecord) {
    const count = rec.expenses.length;
    const total = rec.expenses.reduce(
      (sum, e) => sum + (e.amountBase ?? e.amount),
      0
    );
    showAlert(
      "Reopen this settlement",
      `${count} ${count === 1 ? "expense" : "expenses"} worth ${formatMoney(
        total,
        baseCurrency
      )} go back to Active, and the settle-up payments recorded at the time are restored.${
        (rec.transfers?.length ?? 0) > 0
          ? `\n\n${rec.transfers!.length} payment${
              rec.transfers!.length === 1 ? "" : "s"
            } will reappear as settlement rows.`
          : ""
      }\n\nEveryone in the group is notified.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reopen",
          style: "destructive",
          onPress: async () => {
            setReopening(true);
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/groups/${groupId}/reopen`,
                { method: "POST" }
              );
              const data = await res.json().catch(() => ({}));
              if (!res.ok) {
                showAlert("Couldn't reopen", data.error ?? "Try again.");
                return;
              }
              setTab("active");
              await fetchAll();
            } catch {
              showAlert("Error", "Network error — nothing was reopened.");
            } finally {
              setReopening(false);
            }
          },
        },
      ]
    );
  }

  // Record an individual "X paid Y" settlement payment for one transfer row.
  const [payingKey, setPayingKey] = useState<string | null>(null);

  function confirmSettlePayment(s: Settlement, amount: number) {
    // Anything short of the full row is a part-payment: the row stays, smaller.
    const partial = s.amount - amount > 0.005;
    showAlert(
      "Record payment",
      partial
        ? `${s.from.name} paid ${s.to.name} ${baseMoney(amount)} of ${baseMoney(s.amount)}?\n\n${s.from.name} will still owe ${baseMoney(s.amount - amount)}. Original expenses stay untouched.`
        : `${s.from.name} paid ${s.to.name} ${baseMoney(s.amount)}?\n\nTheir balances offset and this row disappears.${
            settlements.length === 1
              ? " This is the last outstanding transfer, so the active expenses will move to settled history."
              : " Original expenses stay untouched."
          }`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Record",
          onPress: async () => {
            const rowKey = `${s.from.id}→${s.to.id}`;
            setPayingKey(rowKey);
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
                showAlert("Error", data.error ?? "Couldn't record the payment");
                return;
              }
              if (data.autoSettled) {
                // The last payment closed the round: everything moved to Settled.
                celebrate({ kind: "confetti", message: "All square! 🎉" });
              } else {
                haptic.success();
              }
              fetchAll();
            } catch {
              showAlert("Error", "Network error — payment not recorded.");
            } finally {
              setPayingKey(null);
            }
          },
        },
      ]
    );
  }

  // Nudge a debtor to pay up. Only offered to the creditor, and only for
  // members with an account — a guest has nothing to be notified on.
  const [remindingKey, setRemindingKey] = useState<string | null>(null);

  // "Pay via UPI" hands off to a UPI app with no callback. When the app comes
  // back to the foreground, offer to record the payment that was just made.
  const pendingUpi = useRef<Settlement | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || !pendingUpi.current) return;
      const s = pendingUpi.current;
      pendingUpi.current = null;
      confirmSettlePayment(s, s.amount);
    });
    return () => sub.remove();
  });

  async function payViaUpi(s: Settlement) {
    if (!s.toUpi) return;
    const url = `upi://pay?pa=${encodeURIComponent(s.toUpi)}&pn=${encodeURIComponent(
      s.to.name
    )}&am=${s.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      `Splitzy · ${group?.name ?? "group"}`
    )}`;
    try {
      pendingUpi.current = s;
      await Linking.openURL(url);
    } catch {
      pendingUpi.current = null;
      showAlert("No UPI app found", `Pay ${s.to.name} at ${s.toUpi} from any UPI app.`);
    }
  }

  // The settle-up row whose "Settle" was tapped, and the amount being
  // recorded. Pre-filled with the full figure; lower it for a part-payment.
  // The position card's editor is keyed "me:<row>" so only the editor whose
  // button was tapped opens (and takes focus).
  const [payEditKey, setPayEditKey] = useState<string | null>(null);
  const [payAmountText, setPayAmountText] = useState("");

  function toggleEditor(s: Settlement, where: "position" | "panel") {
    const key = `${where === "position" ? "me:" : ""}${settleKey(s)}`;
    if (payEditKey === key) {
      setPayEditKey(null);
      return;
    }
    setPayEditKey(key);
    setPayAmountText(String(Math.round(s.amount * 100) / 100));
  }

  function editorFor(s: Settlement) {
    return (
      <PayEditor
        settlement={s}
        value={payAmountText}
        onChange={setPayAmountText}
        busy={payingKey !== null}
        money={baseMoney}
        onRecord={(amount) => {
          setPayEditKey(null);
          confirmSettlePayment(s, amount);
        }}
        onCancel={() => setPayEditKey(null)}
      />
    );
  }

  async function sendReminder(s: Settlement) {
    const rowKey = `${s.from.id}→${s.to.id}`;
    setRemindingKey(rowKey);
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
        showAlert("Error", data.error ?? `Couldn't send the reminder (HTTP ${res.status})`);
        return;
      }
      showAlert(
        "Reminder sent",
        `${s.from.name} has been nudged to settle ${baseMoney(s.amount)}.`
      );
      fetchAll();
    } catch {
      showAlert("Error", "Network error — reminder not sent.");
    } finally {
      setRemindingKey(null);
    }
  }

  const [renameVisible, setRenameVisible] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [renaming, setRenaming] = useState(false);

  async function handleRename() {
    if (renaming) return;
    const name = renameText.trim();
    if (!name) return showAlert("Enter a group name");
    setRenaming(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert("Error", data.error ?? "Couldn't rename the group");
        return;
      }
      setRenameVisible(false);
      fetchAll();
    } catch {
      showAlert("Error", "Network error — group not renamed.");
    } finally {
      setRenaming(false);
    }
  }

  function handleDeleteGroup() {
    showAlert(
      "Delete group",
      "Delete this group and ALL its expenses? This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/groups/${groupId}`,
                { method: "DELETE" }
              );
              // Don't navigate away on failure — the group still exists.
              if (!res.ok) throw new Error();
              // The button lives in the settings sheet; close it so the
              // modal is not left presenting over the screen being popped.
              setSettingsVisible(false);
              router.back();
            } catch {
              showAlert("Error", "Failed to delete group");
            }
          },
        },
      ]
    );
  }

  // Group settings sheet (name, members, notifications, share link, deletion).
  const [settingsVisible, setSettingsVisible] = useState(false);

  function openRename() {
    setRenameText(group?.name ?? "");
    setRenameVisible(true);
  }

  // Only the creator can delete a group; everyone else can ask them to.
  const creatorName =
    group?.members.find((m) => m.userId === group.createdBy)?.name ??
    "the creator";
  const [deleteRequestBusy, setDeleteRequestBusy] = useState(false);

  /** POST files the viewer's request. DELETE withdraws it — or, for the
   *  creator, clears everyone's. Resolves true when the server accepted. */
  async function sendDeleteRequest(method: "POST" | "DELETE"): Promise<boolean> {
    if (deleteRequestBusy) return false;
    setDeleteRequestBusy(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/delete-request`,
        { method }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(
          "Error",
          data.error ??
            `Couldn't ${
              method === "POST" ? "send the request" : "update the request"
            } (HTTP ${res.status})`
        );
        return false;
      }
      if (Array.isArray(data.deleteRequests)) {
        setGroup((g) => (g ? { ...g, deleteRequests: data.deleteRequests } : g));
      }
      fetchAll();
      return true;
    } catch {
      showAlert("Error", "Network error — try again.");
      return false;
    } finally {
      setDeleteRequestBusy(false);
    }
  }

  function confirmLeave() {
    const isCreator = user?.userId === group?.createdBy;
    showAlert(
      "Leave group",
      isCreator
        ? "It passes to another member, who can then manage it. Your past expenses stay in it."
        : "Your past expenses stay in it; you won't see or be notified about it any more.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/groups/${groupId}/leave`,
                { method: "POST" }
              );
              const data = await res.json().catch(() => ({}));
              // Refused while you still owe or are owed — the message says how much.
              if (!res.ok) {
                showAlert("Can't leave yet", data.error ?? "Couldn't leave this group");
                return;
              }
              setSettingsVisible(false);
              router.canGoBack() ? router.back() : router.replace("/groups");
            } catch {
              showAlert("Error", "Network error — try again.");
            }
          },
        },
      ]
    );
  }

  function confirmRequestDelete() {
    showAlert(
      "Ask to delete this group?",
      `${creatorName} will be notified that you'd like this group deleted. Only they can delete it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send request",
          onPress: async () => {
            if (await sendDeleteRequest("POST")) {
              showAlert("Request sent", `${creatorName} has been notified.`);
            }
          },
        },
      ]
    );
  }

  // Per-member notification mute. The flag lives on the viewer's own member
  // row; it is flipped locally first so the bell responds at once.
  const muted =
    group?.members.find((m) => m.userId === user?.userId)?.muted ?? false;
  const [muting, setMuting] = useState(false);

  function setLocalMuted(value: boolean) {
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
  }

  async function toggleMute() {
    if (muting) return;
    const next = !muted;
    setMuting(true);
    setLocalMuted(next);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/groups/${groupId}/mute`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ muted: next }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLocalMuted(!next);
        showAlert("Error", data.error ?? `Couldn't update notifications (HTTP ${res.status})`);
        return;
      }
      fetchAll();
    } catch {
      setLocalMuted(!next);
      showAlert("Error", "Network error — notifications not updated.");
    } finally {
      setMuting(false);
    }
  }

  if (!user) return <Redirect href="/login" />;

  // A cold-start tap on a push has no screen to go back to.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/groups"));

  if (notFound) {
    return (
      <SafeAreaView className="flex-1" edges={["top"]}>
        <AppBackground />
        <View className="px-5 py-3">
          <Pressable
            onPress={goBack}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back to Groups"
          >
            <Text className="text-sm text-zinc-300">← Groups</Text>
          </Pressable>
        </View>
        <View className="flex-1 justify-center px-4 pb-16">
          <EmptyState
            emoji="🔍"
            title="Group not found"
            text="It may have been deleted, or you're no longer a member."
            action={{ label: "Back to Groups", onPress: goBack }}
          />
        </View>
      </SafeAreaView>
    );
  }

  const me = user.userId;
  const addExpense = () => router.push({ pathname: "/add-expense", params: { groupId } });
  const activeMembers = group?.members.filter((m) => m.isActive) ?? [];
  // The server refuses a debtor closing the books on their own debt; only
  // the creator or someone owed sees "Mark as Settled".
  const canMarkSettled = me === group?.createdBy || settlements.some((s) => s.to.id === me);

  // The Active tab is a flat list of scroll-view children, so each day's
  // header can be one of its sticky indices.
  const activeNodes: ReactElement[] = [];
  const stickyIndices: number[] = [];

  if (tab === "active" && group) {
    activeNodes.push(
      <MyPosition
        key="position"
        userId={me}
        settlements={settlements}
        net={myNet}
        currency={baseCurrency}
        hasSpend={spendCount > 0}
        payingKey={payingKey}
        onUpi={payViaUpi}
        onSettle={(s) => toggleEditor(s, "position")}
        isEditing={(s) => payEditKey === `me:${settleKey(s)}`}
        editorFor={editorFor}
      />
    );

    activeNodes.push(
      <MembersCard
        key="members"
        members={group.members}
        balances={balances}
        userId={me}
        money={baseMoney}
        onManage={() => setSettingsVisible(true)}
      />
    );

    if (settlements.length > 0) {
      activeNodes.push(
        <Glass key="settle" tint="rgba(255,196,107,0.07)" style={{ padding: 16 }}>
          <View className="flex-row items-center justify-between gap-3">
            {/* The title area toggles the panel; "Mark as Settled" is a
                sibling, not a child, so tapping it never collapses. */}
            <Pressable
              onPress={() => {
                haptic.select();
                setSettleOpen(!settleExpanded);
              }}
              hitSlop={8}
              className="flex-1 flex-row items-center gap-1.5"
              style={{ minHeight: 36 }}
              accessibilityRole="button"
              accessibilityState={{ expanded: settleExpanded }}
              accessibilityLabel={settleExpanded ? "Collapse Settle Up" : "Expand Settle Up"}
            >
              <Text className="text-sm font-semibold text-amber-300">🤝 Settle Up</Text>
              <ChevronIcon up={settleExpanded} color="#fcd34d" />
            </Pressable>
            {canMarkSettled && (
              <Pressable
                onPress={handleSettle}
                disabled={settling}
                hitSlop={6}
                accessibilityRole="button"
                className={`justify-center rounded-full bg-amber-400 px-3.5 ${
                  settling ? "opacity-60" : ""
                }`}
                style={{ minHeight: 36 }}
              >
                <Text className="text-xs font-bold text-black">
                  {settling ? "Settling…" : "Mark as Settled"}
                </Text>
              </Pressable>
            )}
          </View>
          {!settleExpanded ? (
            <Pressable
              onPress={() => setSettleOpen(true)}
              className="mt-2"
              accessibilityRole="button"
              accessibilityHint="Shows the settle-up plan"
            >
              <Text className="text-[13px] text-zinc-300">{settleSummary}</Text>
            </Pressable>
          ) : (
            <>
              <View className="mt-3 gap-2">
                {settlements.map((s) => {
                  const rowKey = settleKey(s);
                  // Only the person owed can nudge, and only someone with
                  // an account can be nudged.
                  const canRemind = s.to.id === me && !s.from.id.startsWith("guest:");
                  const recentlyReminded =
                    !!s.remindedAt &&
                    Date.now() - new Date(s.remindedAt).getTime() < 24 * 60 * 60 * 1000;
                  const remindDisabled = recentlyReminded || remindingKey !== null;
                  return (
                    <View
                      key={rowKey}
                      className="gap-2.5 rounded-2xl border border-amber-500/20 bg-black/20 px-3 py-3"
                    >
                      {/* Names get a line of their own — squeezed beside the
                          amount and buttons they read as "Sandeep… → Shree…". */}
                      <View
                        accessible
                        accessibilityLabel={`${s.from.name} pays ${s.to.name}`}
                        className="flex-row flex-wrap items-center gap-x-2 gap-y-1"
                      >
                        <Avatar name={s.from.name} seed={s.from.id} size="xs" decorative />
                        <Text className="text-sm font-semibold" style={{ color: th.money.owe }}>
                          {s.from.name}
                        </Text>
                        <Text className="text-zinc-400">→</Text>
                        <Avatar name={s.to.name} seed={s.to.id} size="xs" decorative />
                        <Text className="text-sm font-semibold" style={{ color: th.money.owed }}>
                          {s.to.name}
                        </Text>
                      </View>
                      <View className="flex-row flex-wrap items-center gap-2">
                        <Text
                          className="mr-auto text-[16px] font-bold text-zinc-50"
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {baseMoney(s.amount)}
                        </Text>
                        {!!s.toUpi && s.from.id === me && (
                          <RowAction
                            label="UPI"
                            tone={th.accent.cyan}
                            onPress={() => payViaUpi(s)}
                            disabled={payingKey !== null}
                            accessibilityLabel={`Pay ${s.to.name} via UPI`}
                          />
                        )}
                        {canRemind && (
                          <RowAction
                            label={
                              remindingKey === rowKey
                                ? "…"
                                : recentlyReminded
                                  ? "Reminded"
                                  : "Remind"
                            }
                            tone={th.accent.amber}
                            onPress={() => sendReminder(s)}
                            disabled={remindDisabled}
                            dim={remindDisabled}
                            accessibilityLabel={
                              recentlyReminded
                                ? `${s.from.name} was reminded in the last day`
                                : `Remind ${s.from.name} to pay`
                            }
                          />
                        )}
                        <RowAction
                          label={payingKey === rowKey ? "…" : "Settle"}
                          tone={th.money.owed}
                          onPress={() => toggleEditor(s, "panel")}
                          disabled={payingKey !== null}
                          dim={payingKey !== null}
                          expanded={payEditKey === rowKey}
                          accessibilityLabel={`Record a payment from ${s.from.name} to ${s.to.name}`}
                        />
                      </View>
                      {payEditKey === rowKey && editorFor(s)}
                    </View>
                  );
                })}
              </View>

              {/* Calculation details */}
              <View className="mt-4 border-t border-amber-500/20 pt-3">
                <Text className="mb-2 text-[13px] uppercase tracking-wider text-amber-300/90">
                  How it's calculated
                </Text>
                {/* Two lines per member — name and net, then paid and
                    share. Four fixed columns could not fit an iPhone:
                    amounts like ₹3,842.00 wrapped onto a second line. */}
                {balances.map((b) => (
                  <CalcRow
                    key={b.memberId}
                    name={b.name}
                    seed={b.memberId}
                    paid={baseMoney(b.totalPaid)}
                    share={baseMoney(b.totalOwed)}
                    net={b.netBalance}
                    netText={`${b.netBalance > 0 ? "+" : ""}${baseMoney(b.netBalance)}`}
                  />
                ))}
                <Text className="mt-2 text-[12px] leading-4 text-zinc-400">
                  Net = Paid − Share. Positive → owed to them; negative → they
                  owe. The plan above settles everyone with the fewest transfers.
                </Text>
              </View>
            </>
          )}
        </Glass>
      );
    }

    if (activeMembers.length > 1) {
      activeNodes.push(
        <PairPicker
          key="pair"
          members={activeMembers}
          pairA={pairA}
          pairB={pairB}
          onSelect={selectPairMember}
          pair={pair}
          money={baseMoney}
          userId={me}
        />
      );
    }

    activeNodes.push(
      <View key="list-head" className="flex-row items-start justify-between gap-3 pt-1">
        <View className="flex-1 gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text accessibilityRole="header" className="text-base font-semibold text-zinc-50">
              {pair
                ? `Shared expenses (${pairExpenses.length})`
                : `Active Expenses (${spendCount}${listTruncated ? ` of ${expenseTotal}` : ""})`}
            </Text>
            {/* Settling was only reachable from the Settle Up panel, which is
                hidden once every balance is square — leaving a group that
                had already paid each other back with no way to close the
                window. */}
            {settlements.length === 0 && spendCount > 0 && (
              <Pressable
                onPress={handleSettle}
                disabled={settling}
                hitSlop={6}
                accessibilityRole="button"
                className={`justify-center rounded-full border border-amber-500/40 bg-amber-500/10 px-3 ${
                  settling ? "opacity-60" : ""
                }`}
                style={{ minHeight: 32 }}
              >
                <Text className="text-[12px] font-semibold text-amber-300">
                  {settling ? "Settling…" : "Mark all settled"}
                </Text>
              </Pressable>
            )}
          </View>
          <Pressable
            onPress={() => {
              haptic.select();
              setOnlyMine((v) => !v);
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ selected: onlyMine }}
            accessibilityLabel="Only expenses I'm part of"
            className={`self-start justify-center rounded-full border px-3 ${
              onlyMine
                ? "border-emerald-500/50 bg-emerald-500/15"
                : "border-white/10 bg-white/[0.04]"
            }`}
            style={{ minHeight: 32 }}
          >
            <Text
              className={`text-[12px] font-medium ${
                onlyMine ? "text-emerald-300" : "text-zinc-300"
              }`}
            >
              {onlyMine ? "✓ Only mine" : "Only mine"}
            </Text>
          </Pressable>
        </View>
        <View className="items-end">
          <Text className="text-[11px] uppercase tracking-wider text-zinc-400">Total</Text>
          <Text
            style={{
              color: th.ink.primary,
              fontSize: 22,
              fontWeight: "800",
              fontVariant: ["tabular-nums"],
            }}
          >
            {headlineMoney(activeTotal, baseCurrency)}
          </Text>
          <View className="mt-0.5 flex-row items-center gap-1.5">
            <View
              style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: th.money.owed }}
            />
            <Text
              style={{
                color: th.money.owed,
                fontSize: 13,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {headlineMoney(activeMine, baseCurrency)}
            </Text>
            <Text className="text-[11px] text-zinc-400">mine</Text>
          </View>
        </View>
      </View>
    );

    if (visibleExpenses.length === 0) {
      activeNodes.push(
        <Glass key="empty">
          {pair ? (
            <EmptyState
              compact
              emoji="🤝"
              title="Nothing between them"
              text="These two don't share any active expenses."
            />
          ) : onlyMine ? (
            <EmptyState
              compact
              emoji="🙌"
              title="Nothing of yours here"
              text="No active expenses include you."
            />
          ) : history.length > 0 ? (
            <EmptyState
              compact
              emoji="✅"
              title="All cleared!"
              text="No unsettled expenses. Earlier rounds are under Settled."
              action={{ label: "Add an expense", onPress: addExpense }}
            />
          ) : (
            <EmptyState
              compact
              emoji="🧾"
              title="No expenses yet"
              text="Add the first bill and Splitzy works out who owes whom."
              action={{ label: "Add an expense", onPress: addExpense }}
            />
          )}
        </Glass>
      );
    } else {
      for (const sec of daySections) {
        stickyIndices.push(activeNodes.length);
        activeNodes.push(
          <DayHeader
            key={`day-${sec.key}`}
            title={sec.title}
            total={sec.total > 0 ? headlineMoney(sec.total, baseCurrency) : undefined}
          />
        );
        activeNodes.push(
          // Pulled up a little: a day's rows sit closer to their own header
          // than the screen's usual gap.
          <View key={`rows-${sec.key}`} style={{ gap: 8, marginTop: -6 }}>
            {sec.data.map((e) => (
              <GroupExpenseRow
                key={e._id}
                expense={e}
                userId={me}
                money={money}
                onEdit={editExpense}
                onRepeat={repeatExpense}
                onDelete={handleDelete}
              />
            ))}
          </View>
        );
      }
    }

    if (listTruncated && !pair) {
      activeNodes.push(
        <Pressable
          key="older"
          onPress={loadOlder}
          disabled={loadingMore}
          accessibilityRole="button"
          className="items-center justify-center rounded-full border border-white/10 bg-white/[0.04] px-4"
          style={{ minHeight: 44 }}
        >
          <Text className="text-[13px] text-zinc-200">
            {loadingMore
              ? "Loading…"
              : `Load older expenses (${expenseTotal - expenses.length} more)`}
          </Text>
        </Pressable>
      );
    }
  }

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back to Groups"
        >
          <Text className="text-sm text-zinc-300">← Groups</Text>
        </Pressable>
        <Pressable
          className="flex-1 flex-row items-center justify-center gap-1.5 px-3"
          disabled={me !== group?.createdBy}
          onPress={openRename}
          accessibilityRole={me === group?.createdBy ? "button" : "header"}
          accessibilityLabel={group?.name ?? "Group"}
          accessibilityHint={me === group?.createdBy ? "Renames the group" : undefined}
        >
          <Text className="text-center text-base font-semibold text-zinc-50" numberOfLines={1}>
            {group?.name ?? "Group"}
          </Text>
          {me === group?.createdBy && <Text className="text-xs text-zinc-400">✎</Text>}
        </Pressable>
        <Pressable
          onPress={toggleMute}
          disabled={muting}
          hitSlop={12}
          className="mr-3"
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute group notifications" : "Mute group notifications"}
        >
          {/* Theme ink rather than hex: SVG props take colours, not classes,
              and a fixed light grey vanished in light mode. */}
          <BellIcon off={muted} color={muted ? th.ink.muted : th.ink.secondary} />
        </Pressable>
        <Pressable
          onPress={() => setSettingsVisible(true)}
          disabled={!group}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Group settings"
        >
          <GearIcon color={th.ink.secondary} />
        </Pressable>
      </View>

      <View className="px-4 pb-2">
        <GlassSegmented
          options={GROUP_TABS}
          value={tab}
          onChange={setTab}
        />
      </View>

      <KeyboardAwareScreen
        contentContainerStyle={{
          padding: 16,
          paddingTop: 8,
          gap: 14,
          // Room for the add-expense button so it never covers the last row.
          paddingBottom: tab === "active" ? 104 + insets.bottom : 24,
        }}
        stickyHeaderIndices={stickyIndices.length > 0 ? stickyIndices : undefined}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366f1" />
        }
      >
        {loading && !group ? (
          <View style={{ gap: 14 }}>
            <SkeletonCard lines={1} />
            <SkeletonCard lines={2} />
            <SkeletonList rows={4} />
          </View>
        ) : tab === "active" ? (
          group ? (
            activeNodes
          ) : (
            <Glass>
              <EmptyState
                compact
                emoji="📡"
                title="Couldn't load this group"
                text="Check your connection, then try again."
                action={{ label: "Try again", onPress: () => void onRefresh() }}
              />
            </Glass>
          )
        ) : tab === "settled" ? (
          history.length === 0 ? (
            <Glass>
              <EmptyState
                compact
                emoji="📜"
                title="No settlement history yet"
                text="When the group settles up, each round is kept here with who paid whom."
              />
            </Glass>
          ) : (
            history.map((rec, i) => (
              <SettlementCard
                key={rec.settlementId}
                record={rec}
                baseCurrency={baseCurrency}
                // Only the newest batch can go back — reviving an older one
                // while newer settlements exist would interleave two closed
                // periods into one active window.
                onReopen={i === 0 ? () => confirmReopen(rec) : undefined}
                reopening={reopening}
              />
            ))
          )
        ) : tab === "report" ? (
          <GroupReportView groupId={groupId} groupName={group?.name ?? "Group"} />
        ) : (
          <GroupActivityView groupId={groupId} />
        )}
      </KeyboardAwareScreen>

      {/* Add expense — floating, Active tab only. A glow sits behind the
          button rather than a shadow on it: GlassButton clips to its pill,
          and a clipped view loses its iOS shadow. The glow is inset so it
          stays hidden when the button springs smaller on press. No Android
          elevation: that would draw the glow above the button. */}
      {tab === "active" && (
        <View
          pointerEvents="box-none"
          style={{ position: "absolute", right: 20, bottom: insets.bottom + 18 }}
        >
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 4,
              bottom: 4,
              left: 10,
              right: 10,
              borderRadius: theme.radius.pill,
              backgroundColor: th.accent.indigo,
              shadowColor: th.accent.indigo,
              shadowOpacity: 0.6,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
            }}
          />
          <GlassButton
            prominent
            size="lg"
            icon={<PlusIcon color="#ffffff" />}
            label="Add expense"
            accessibilityLabel="Add expense"
            onPress={addExpense}
          />
        </View>
      )}

      <GroupSettingsSheet
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        group={group}
        userId={user?.userId}
        creatorName={creatorName}
        onRename={openRename}
        removingMemberId={removingMemberId}
        onRemoveMember={confirmRemoveMember}
        newMember={newMember}
        onChangeNewMember={setNewMember}
        memberFocused={memberFocused}
        onMemberFocusChange={setMemberFocused}
        suggestions={suggestions}
        addingMember={addingMember}
        onAddMember={handleAddMember}
        newGuest={newGuest}
        onChangeNewGuest={setNewGuest}
        addingGuest={addingGuest}
        onAddGuest={handleAddGuest}
        muted={muted}
        muting={muting}
        onToggleMute={toggleMute}
        shareId={shareId}
        sharing={sharing}
        onShare={shareSplit}
        onStopSharing={stopSharing}
        onDeleteGroup={handleDeleteGroup}
        deleteRequestBusy={deleteRequestBusy}
        onRequestDelete={confirmRequestDelete}
        onLeave={confirmLeave}
        onInviteGuest={async (guest, email) => {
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
              showAlert("Couldn't invite", data.error ?? "Try again.");
              return false;
            }
            showAlert(
              "Invite sent",
              `When they accept, they take over everything recorded for ${guest.name}.`
            );
            return true;
          } catch {
            showAlert("Error", "Network error — invite not sent.");
            return false;
          }
        }}
        onWithdrawDeleteRequest={() => void sendDeleteRequest("DELETE")}
        onDismissDeleteRequests={() => void sendDeleteRequest("DELETE")}
      />

      {/* Rename group — declared after the settings sheet so it presents on
          top when opened from the sheet's "Rename" row. */}
      <Modal
        visible={renameVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setRenameVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <View className="flex-1 justify-end bg-black/60">
            <View className="rounded-t-3xl border-t border-white/10 bg-zinc-950 px-5 pb-10 pt-5">
              <Text className="mb-4 text-base font-bold text-zinc-100">
                Rename group
              </Text>
              <Input
                value={renameText}
                onChangeText={setRenameText}
                placeholder="Group name"
                autoFocus
                className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
              />
              <View className="mt-4 gap-2">
                <GradientButton
                  label="Save name"
                  onPress={handleRename}
                  loading={renaming}
                />
                <Pressable
                  onPress={() => setRenameVisible(false)}
                  className="items-center py-2"
                >
                  <Text className="text-sm text-zinc-500">Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

/** A small tinted capsule for a settle-up row's actions (UPI, Remind, Settle). */
function RowAction({
  label,
  tone,
  onPress,
  disabled,
  dim,
  expanded,
  accessibilityLabel,
}: {
  label: string;
  tone: string;
  onPress: () => void;
  disabled?: boolean;
  dim?: boolean;
  expanded?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, expanded }}
      style={{
        minHeight: 36,
        paddingHorizontal: 12,
        justifyContent: "center",
        borderRadius: theme.radius.pill,
        borderWidth: 1,
        borderColor: `${tone}66`,
        backgroundColor: `${tone}1f`,
        opacity: dim ? 0.5 : 1,
      }}
    >
      <Text style={{ color: tone, fontSize: 12, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

/** Per-member Paid / Share / Net for a settled batch (mirrors the web summary). */
function settlementMembers(expenses: Expense[]) {
  const map = new Map<string, { id: string; name: string; paid: number; share: number }>();
  for (const e of expenses) {
    // Base-currency figures, matching calculateBalances — splits are stored in
    // the entry currency, so scale them by the same base/entry ratio.
    const baseAmt = e.amountBase ?? e.amount;
    const ratio = e.amount > 0 ? baseAmt / e.amount : 1;
    const pid = e.paidBy?.id ?? e.paidBy?.name ?? "?";
    if (!map.has(pid)) map.set(pid, { id: pid, name: e.paidBy?.name ?? "-", paid: 0, share: 0 });
    map.get(pid)!.paid += baseAmt;
    for (const s of e.splits ?? []) {
      if (!map.has(s.memberId)) map.set(s.memberId, { id: s.memberId, name: s.name, paid: 0, share: 0 });
      map.get(s.memberId)!.share += s.amount * ratio;
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => b.paid - b.share - (a.paid - a.share)
  );
}

/** Minimal-transfer plan for a settled batch, recomputed from Paid − Share
 *  (greedy largest-creditor/largest-debtor matching — same as active settle). */
function settlementPlan(
  members: { id: string; name: string; paid: number; share: number }[]
) {
  const creditors = members
    .filter((m) => m.paid - m.share > 0.01)
    .map((m) => ({ id: m.id, name: m.name, amt: m.paid - m.share }))
    .sort((a, b) => b.amt - a.amt);
  const debtors = members
    .filter((m) => m.share - m.paid > 0.01)
    .map((m) => ({ id: m.id, name: m.name, amt: m.share - m.paid }))
    .sort((a, b) => b.amt - a.amt);
  const plan: { from: string; fromId?: string; to: string; toId?: string; amount: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const x = Math.min(debtors[i].amt, creditors[j].amt);
    plan.push({
      from: debtors[i].name,
      fromId: debtors[i].id,
      to: creditors[j].name,
      toId: creditors[j].id,
      amount: Math.round(x * 100) / 100,
    });
    debtors[i].amt -= x;
    creditors[j].amt -= x;
    if (debtors[i].amt < 0.01) i++;
    if (creditors[j].amt < 0.01) j++;
  }
  return plan;
}

function SettlementCard({
  record,
  baseCurrency,
  onReopen,
  reopening,
}: {
  record: SettlementRecord;
  baseCurrency: string;
  onReopen?: () => void;
  reopening?: boolean;
}) {
  const th = useTheme();
  const total = record.expenses.reduce((s, e) => s + (e.amountBase ?? e.amount), 0);
  const members = settlementMembers(record.expenses);
  const totalShare = members.reduce((s, m) => s + m.share, 0);
  const plan = settlementPlan(members);
  // Every figure in this card is base-currency (see settlementMembers), so it
  // is labelled with the viewer's base rather than the batch's entry currency.
  const money = (n: number) => formatMoney(n, baseCurrency);
  const settledVia =
    record.transfers && record.transfers.length > 0
      ? record.transfers.map((t) => ({
          from: t.from.name,
          fromId: t.from.id as string | undefined,
          to: t.to.name,
          toId: t.to.id as string | undefined,
          amount: t.amount,
        }))
      : plan;

  return (
    <Glass className="p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-zinc-100">
          {new Date(record.settledAt).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </Text>
        <View className="flex-row items-center gap-3">
          <Text className="text-xs text-emerald-300">
            {record.expenses.length} expenses · {headlineMoney(total, baseCurrency)}
          </Text>
          {onReopen && (
            <Pressable
              onPress={onReopen}
              disabled={reopening}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Reopen this settlement"
              className={`rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 ${
                reopening ? "opacity-50" : ""
              }`}
            >
              <Text className="text-[12px] font-semibold text-amber-300">
                {reopening ? "…" : "Reopen"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Who paid whom in this settlement. Batches closed after settle-up
          payments were tracked carry the real transfers; older ones fall back
          to the plan recomputed from Paid − Share. */}
      {settledVia.length > 0 && (
        <View className="mb-3 gap-1.5">
          <Text className="text-[11px] uppercase tracking-wider text-amber-400/90">
            Settled via
          </Text>
          {settledVia.map((p, i) => (
            <View
              key={`${p.from}→${p.to}-${i}`}
              className="flex-row items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-zinc-950/40 px-3 py-2"
            >
              <View className="flex-1 flex-row items-center gap-1.5">
                <Avatar name={p.from} seed={p.fromId} size="xs" decorative />
                <Text className="shrink text-xs" numberOfLines={1}>
                  <Text style={{ color: th.money.owe }}>{p.from}</Text>
                  <Text className="text-zinc-500"> → </Text>
                  <Text style={{ color: th.money.owed }}>{p.to}</Text>
                </Text>
                <Avatar name={p.to} seed={p.toId} size="xs" decorative />
              </View>
              <Text className="text-xs font-semibold text-zinc-200">
                {money(p.amount)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Member calculation table */}
      <View className="overflow-hidden rounded-xl border border-white/10 px-3">
        {members.map((m) => {
          const net = m.paid - m.share;
          return (
            <CalcRow
              key={m.id}
              name={m.name}
              seed={m.id}
              paid={money(m.paid)}
              share={money(m.share)}
              net={net}
              netText={`${net > 0 ? "+" : ""}${money(net)}`}
            />
          );
        })}
        <View className="flex-row items-center justify-between gap-3 py-2">
          <Text className="text-[13px] font-semibold text-zinc-200">Total</Text>
          <Text
            className="flex-1 text-right text-[12px] font-semibold text-zinc-300"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            Paid {money(total)} · Share {money(totalShare)}
          </Text>
        </View>
      </View>

      {/* Expense details */}
      <View className="mt-3 gap-2">
        {record.expenses.map((e) => (
          <View
            key={e._id}
            className="flex-row items-start justify-between gap-3 rounded-lg border border-white/5 bg-zinc-950/40 px-3 py-2"
          >
            <View className="flex-1">
              <Text className="text-xs text-zinc-200" numberOfLines={1}>
                {e.description}
              </Text>
              <Text className="mt-0.5 text-[12px] text-zinc-500" numberOfLines={1}>
                Paid by {e.paidBy.name} · {formatDay(e.date)}
                {e.splitAmong && e.splitAmong.length > 0
                  ? ` · ${e.splitAmong.map((m) => m.name).join(", ")}`
                  : ""}
              </Text>
            </View>
            <Text className="text-xs text-zinc-300">{money(e.amount)}</Text>
          </View>
        ))}
      </View>
    </Glass>
  );
}

/**
 * One member in a "how it's calculated" table: name and net on the first
 * line, what they paid and their share beneath. Built for a phone's width —
 * no amount ever wraps mid-number.
 */
function CalcRow({
  name,
  seed,
  paid,
  share,
  net,
  netText,
}: {
  name: string;
  /** Member id, so the face matches the one used elsewhere in the group. */
  seed?: string;
  paid: string;
  share: string;
  net: number;
  netText: string;
}) {
  return (
    <View className="border-b border-white/5 py-2">
      <View className="flex-row items-center justify-between gap-3">
        <Avatar name={name} seed={seed} size="xs" decorative />
        <Text className="flex-1 text-[13px] font-medium text-zinc-100" numberOfLines={1}>
          {name}
        </Text>
        <Text
          numberOfLines={1}
          className={`text-[14px] font-bold ${
            net > 0.01 ? "text-emerald-400" : net < -0.01 ? "text-red-400" : "text-zinc-500"
          }`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {netText}
        </Text>
      </View>
      <Text
        className="mt-0.5 text-[12px] text-zinc-400"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{ fontVariant: ["tabular-nums"], paddingLeft: 34 }}
      >
        Paid {paid} · Share {share}
      </Text>
    </View>
  );
}
