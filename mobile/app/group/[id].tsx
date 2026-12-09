import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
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
  BRAND_GRADIENT,
  GradientButton,
  Input,
  KeyboardAwareScreen,
} from "../../components/ui";
import { GroupReportView } from "../../components/GroupReportView";
import { GroupActivityView } from "../../components/GroupActivityView";
import { GroupSettingsSheet } from "../../components/GroupSettingsSheet";
import { WEB_BASE_URL } from "../../lib/api";
import { formatMoney } from "../../lib/currency";
import { SPLIT_LABEL } from "../../lib/splits";
import { formatDay } from "../../lib/dates";
import { getBaseCurrency } from "../../lib/prefs";

type Tab = "active" | "settled" | "report" | "activity";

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
      width={26}
      height={26}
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
  const [fabPressed, setFabPressed] = useState(false);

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
  }, [authFetch, groupId, pairA, pairB]);

  // Settle-up rows are listed here but are not spending — the Total beside
  // this count excludes them, so the count must too.
  const spendCount = expenses.filter((e) => !e.isSettlement).length;

  // Settle Up panel: open by default only when the plan involves the viewer —
  // otherwise it is other people's business and just pushes the expenses
  // down. null = untouched, so the default can follow the data as it loads;
  // once tapped, the explicit choice wins.
  const [settleOpen, setSettleOpen] = useState<boolean | null>(null);
  const settleInvolvesMe = settlements.some(
    (s) => s.from.id === user?.userId || s.to.id === user?.userId
  );
  const settleExpanded = settleOpen ?? settleInvolvesMe;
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
    showAlert("Delete expense", `Delete "${e.description}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(`/api/projects/expense-tracker/expenses/${e._id}`, {
              method: "DELETE",
            });
            if (!res.ok) throw new Error();
            fetchAll();
          } catch {
            showAlert("Error", "Failed to delete");
          }
        },
      },
    ]);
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
              showAlert("Settled", `Cleared ${data.expenseCount} expenses.`);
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
                showAlert(
                  "All square",
                  `That was the last payment — ${data.settlement?.expenseCount ?? 0} expenses moved to settled history.`
                );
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
  const [payEditKey, setPayEditKey] = useState<string | null>(null);
  const [payAmountText, setPayAmountText] = useState("");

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

  if (notFound) {
    return (
      <SafeAreaView className="flex-1" edges={["top"]}>
        <AppBackground />
        <View className="px-5 py-3">
          <Pressable
            // A cold-start tap on a push has no screen to go back to.
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/groups")
            }
            hitSlop={12}
          >
            <Text className="text-sm text-zinc-400">← Groups</Text>
          </Pressable>
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-base font-semibold text-zinc-100">Group not found</Text>
          <Text className="mt-2 text-center text-sm text-zinc-500">
            It may have been deleted, or you're no longer a member.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text className="text-sm text-zinc-400">← Groups</Text>
        </Pressable>
        <Pressable
          className="flex-1 flex-row items-center justify-center gap-1.5 px-3"
          disabled={user?.userId !== group?.createdBy}
          onPress={openRename}
        >
          <Text className="text-center text-base font-semibold text-zinc-100" numberOfLines={1}>
            {group?.name ?? "Group"}
          </Text>
          {user?.userId === group?.createdBy && (
            <Text className="text-xs text-zinc-500">✎</Text>
          )}
        </Pressable>
        <Pressable
          onPress={toggleMute}
          disabled={muting}
          hitSlop={12}
          className="mr-3"
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute group notifications" : "Mute group notifications"}
        >
          {/* zinc-500 when muted, zinc-200 otherwise — hex because SVG props
              take colours, not classes. */}
          <BellIcon off={muted} color={muted ? "#71717a" : "#e4e4e7"} />
        </Pressable>
        <Pressable
          onPress={() => setSettingsVisible(true)}
          disabled={!group}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Group settings"
        >
          <GearIcon color="#e4e4e7" />
        </Pressable>
      </View>

      <View className="flex-row gap-1 px-4 pb-2">
        {(["active", "settled", "report", "activity"] as const).map((t) => (
          <Pressable
            key={t}
            onPress={() => setTab(t)}
            className={`flex-1 items-center rounded-lg py-2 ${
              tab === t ? "bg-brand-600" : "bg-zinc-900/40"
            }`}
          >
            <Text
              className={`text-xs font-medium capitalize ${
                tab === t ? "text-white" : "text-zinc-400"
              }`}
            >
              {t}
            </Text>
          </Pressable>
        ))}
      </View>

      <KeyboardAwareScreen
        contentContainerStyle={{
          padding: 16,
          paddingTop: 8,
          gap: 14,
          // Room for the add-expense FAB so it never covers the last row.
          paddingBottom: tab === "active" ? 96 + insets.bottom : 16,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366f1" />
        }
      >
        {loading && !group ? (
          <View className="items-center py-16">
            <ActivityIndicator color="#6366f1" />
          </View>
        ) : tab === "active" ? (
          <>
            {/* Members + balances. Read-only here — adding and removing
                people lives in the settings sheet. */}
            <View className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-sm font-semibold text-zinc-100">Members</Text>
                <Pressable
                  onPress={() => setSettingsVisible(true)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Manage members"
                >
                  <Text className="text-xs font-semibold text-brand-400">Manage</Text>
                </Pressable>
              </View>
              <View className="flex-row flex-wrap gap-2">
                {group?.members.map((m) => {
                  const bal = balances.find((b) => b.memberId === m.userId);
                  const net = bal?.netBalance ?? 0;
                  return (
                    <View
                      key={m.userId}
                      className={`flex-row items-center gap-2 rounded-lg border border-white/10 bg-zinc-950/50 px-3 py-2 ${
                        m.isActive ? "" : "opacity-60"
                      }`}
                    >
                      <Text className="text-sm text-zinc-200">{m.name}</Text>
                      {m.isGuest && (
                        <Text className="rounded-full border border-zinc-700 bg-zinc-800/60 px-1.5 py-0.5 text-[9px] uppercase text-zinc-400">
                          guest
                        </Text>
                      )}
                      {!m.isActive && (
                        <Text className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] uppercase text-amber-400">
                          left
                        </Text>
                      )}
                      {bal && (
                        <Text
                          className={`text-xs font-medium ${
                            net > 0.01
                              ? "text-emerald-400"
                              : net < -0.01
                              ? "text-red-400"
                              : "text-zinc-500"
                          }`}
                        >
                          {net > 0 ? "+" : ""}{baseMoney(net)}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Settle up */}
            {settlements.length > 0 && (
              <View className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                <View className="flex-row items-center justify-between gap-3">
                  {/* The title area toggles the panel; "Mark as Settled" is a
                      sibling, not a child, so tapping it never collapses. */}
                  <Pressable
                    onPress={() => setSettleOpen(!settleExpanded)}
                    hitSlop={8}
                    className="flex-1 flex-row items-center gap-1.5"
                    accessibilityRole="button"
                    accessibilityState={{ expanded: settleExpanded }}
                    accessibilityLabel={
                      settleExpanded ? "Collapse Settle Up" : "Expand Settle Up"
                    }
                  >
                    <Text className="text-sm font-semibold text-amber-300">Settle Up</Text>
                    <ChevronIcon up={settleExpanded} color="#fcd34d" />
                  </Pressable>
                  {/* The server refuses a debtor closing the books on their
                      own debt; only the creator or someone owed sees this. */}
                  {(user?.userId === group?.createdBy ||
                    settlements.some((s) => s.to.id === user?.userId)) && (
                    <Pressable
                      onPress={handleSettle}
                      disabled={settling}
                      className={`rounded-lg bg-amber-500 px-3 py-1.5 ${
                        settling ? "opacity-60" : ""
                      }`}
                    >
                      <Text className="text-xs font-semibold text-black">
                        {settling ? "Settling…" : "Mark as Settled"}
                      </Text>
                    </Pressable>
                  )}
                </View>
                {!settleExpanded ? (
                  <Pressable onPress={() => setSettleOpen(true)} className="mt-2">
                    <Text className="text-[13px] text-zinc-400">{settleSummary}</Text>
                  </Pressable>
                ) : (
                <>
                <View className="mt-3 gap-2">
                  {settlements.map((s) => {
                    const rowKey = `${s.from.id}→${s.to.id}`;
                    // Only the person owed can nudge, and only someone with
                    // an account can be nudged.
                    const canRemind =
                      s.to.id === user?.userId && !s.from.id.startsWith("guest:");
                    const recentlyReminded =
                      !!s.remindedAt &&
                      Date.now() - new Date(s.remindedAt).getTime() < 24 * 60 * 60 * 1000;
                    const remindDisabled = recentlyReminded || remindingKey !== null;
                    const payN = Number(payAmountText.replace(",", "."));
                    const payValid =
                      Number.isFinite(payN) && payN > 0 && payN <= s.amount + 0.005;
                    return (
                      <View
                        // A minimal-transfer plan never repeats a payer→payee pair.
                        key={rowKey}
                        className="gap-2 rounded-lg border border-amber-500/20 bg-zinc-950/40 px-3 py-2"
                      >
                      <View className="flex-row items-center gap-2">
                        <Text className="shrink text-sm text-red-400" numberOfLines={1}>
                          {s.from.name}
                        </Text>
                        <Text className="text-zinc-500">→</Text>
                        <Text className="shrink text-sm text-emerald-400" numberOfLines={1}>
                          {s.to.name}
                        </Text>
                        <Text className="ml-auto text-sm text-zinc-100">
                          {baseMoney(s.amount)}
                        </Text>
                        {!!s.toUpi && s.from.id === user?.userId && (
                          <Pressable
                            onPress={() => payViaUpi(s)}
                            disabled={payingKey !== null}
                            className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1"
                            accessibilityLabel={`Pay ${s.to.name} via UPI`}
                          >
                            <Text className="text-[11px] font-semibold text-sky-300">UPI</Text>
                          </Pressable>
                        )}
                        {canRemind && (
                          <Pressable
                            onPress={() => sendReminder(s)}
                            disabled={remindDisabled}
                            className={`rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 ${
                              remindDisabled ? "opacity-50" : ""
                            }`}
                          >
                            <Text className="text-[11px] font-semibold text-amber-300">
                              {remindingKey === rowKey
                                ? "…"
                                : recentlyReminded
                                ? "Reminded"
                                : "Remind"}
                            </Text>
                          </Pressable>
                        )}
                        <Pressable
                          onPress={() => {
                            if (payEditKey === rowKey) {
                              setPayEditKey(null);
                              return;
                            }
                            setPayEditKey(rowKey);
                            setPayAmountText(String(Math.round(s.amount * 100) / 100));
                          }}
                          disabled={payingKey !== null}
                          accessibilityState={{ expanded: payEditKey === rowKey }}
                          className={`rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 ${
                            payingKey !== null ? "opacity-50" : ""
                          }`}
                        >
                          <Text className="text-[11px] font-semibold text-emerald-300">
                            {payingKey === rowKey ? "…" : "Settle"}
                          </Text>
                        </Pressable>
                      </View>
                      {payEditKey === rowKey && (
                        <View className="flex-row flex-wrap items-center gap-2">
                          <Text className="text-[11px] text-zinc-400">Amount paid</Text>
                          <TextInput
                            value={payAmountText}
                            onChangeText={setPayAmountText}
                            keyboardType="decimal-pad"
                            autoFocus
                            selectTextOnFocus
                            accessibilityLabel={`Amount ${s.from.name} paid ${s.to.name}`}
                            className="w-24 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                          />
                          <Pressable
                            onPress={() => {
                              if (!payValid) return;
                              setPayEditKey(null);
                              confirmSettlePayment(
                                s,
                                Math.min(Math.round(payN * 100) / 100, s.amount)
                              );
                            }}
                            disabled={!payValid || payingKey !== null}
                            className={`rounded-md bg-emerald-500 px-2.5 py-1 ${
                              payValid ? "" : "opacity-40"
                            }`}
                          >
                            <Text className="text-[11px] font-semibold text-black">Record</Text>
                          </Pressable>
                          <Pressable onPress={() => setPayEditKey(null)} hitSlop={8}>
                            <Text className="text-[11px] text-zinc-400">Cancel</Text>
                          </Pressable>
                          {!payValid && payAmountText !== "" && (
                            <Text className="basis-full text-[11px] text-red-400">
                              Between 0.01 and {baseMoney(s.amount)}
                            </Text>
                          )}
                        </View>
                      )}
                      </View>
                    );
                  })}
                </View>

                {/* Calculation details */}
                <View className="mt-4 border-t border-amber-500/20 pt-3">
                  <Text className="mb-2 text-[13px] uppercase tracking-wider text-amber-300/80">
                    How it's calculated
                  </Text>
                  <View className="flex-row border-b border-white/10 pb-1" style={{ gap: 8 }}>
                    <Text style={{ flex: 1 }} className="text-[12px] uppercase text-zinc-500">Member</Text>
                    <Text style={{ width: 58 }} className="text-right text-[12px] uppercase text-zinc-500">Paid</Text>
                    <Text style={{ width: 58 }} className="text-right text-[12px] uppercase text-zinc-500">Share</Text>
                    <Text style={{ width: 66 }} className="text-right text-[12px] uppercase text-zinc-500">Net</Text>
                  </View>
                  {balances.map((b) => (
                    <View key={b.memberId} className="flex-row border-b border-white/5 py-1.5" style={{ gap: 8 }}>
                      <Text style={{ flex: 1 }} className="text-xs text-zinc-200" numberOfLines={1}>
                        {b.name}
                      </Text>
                      <Text style={{ width: 58 }} className="text-right text-[13px] text-zinc-300">
                        {baseMoney(b.totalPaid)}
                      </Text>
                      <Text style={{ width: 58 }} className="text-right text-[13px] text-zinc-300">
                        {baseMoney(b.totalOwed)}
                      </Text>
                      <Text
                        style={{ width: 66 }}
                        className={`text-right text-[13px] ${
                          b.netBalance > 0.01
                            ? "text-emerald-400"
                            : b.netBalance < -0.01
                            ? "text-red-400"
                            : "text-zinc-500"
                        }`}
                      >
                        {b.netBalance > 0 ? "+" : ""}{baseMoney(b.netBalance)}
                      </Text>
                    </View>
                  ))}
                  <Text className="mt-2 text-[12px] leading-4 text-zinc-500">
                    Net = Paid − Share. Positive → owed to them; negative → they
                    owe. The plan above settles everyone with the fewest transfers.
                  </Text>
                </View>
                </>
                )}
              </View>
            )}

            {/* Active expenses */}
            {/* Between two members */}
            {(group?.members.filter((m) => m.isActive).length ?? 0) > 1 && (
              <View className="gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
                  Between two members
                </Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {group!.members
                    .filter((m) => m.isActive)
                    .map((m) => {
                      const isA = pairA === m.userId;
                      const isB = pairB === m.userId;
                      return (
                        <Pressable
                          key={m.userId}
                          onPress={() => selectPairMember(m.userId)}
                          className={`rounded-lg border px-2.5 py-1.5 ${
                            isA
                              ? "border-brand-500/60 bg-brand-500/15"
                              : isB
                                ? "border-emerald-500/50 bg-emerald-500/15"
                                : "border-white/10 bg-zinc-900/40"
                          }`}
                        >
                          <Text
                            className={`text-xs font-medium ${
                              isA
                                ? "text-brand-300"
                                : isB
                                  ? "text-emerald-300"
                                  : "text-zinc-400"
                            }`}
                          >
                            {m.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                </View>

                {pair ? (
                  <View className="gap-1 border-t border-white/5 pt-2">
                    <Text className="text-sm text-zinc-300">
                      {pair.expenseCount}{" "}
                      {pair.expenseCount === 1 ? "expense" : "expenses"} together
                      · {baseMoney(pair.total)}
                    </Text>
                    <Text className="text-[12px] text-zinc-500">
                      {pair.memberA.name} {baseMoney(pair.shareA)} ·{" "}
                      {pair.memberB.name} {baseMoney(pair.shareB)}
                    </Text>
                    <Text
                      className={`mt-1 text-base font-bold ${
                        Math.abs(pair.net) < 0.01
                          ? "text-zinc-400"
                          : "text-emerald-300"
                      }`}
                    >
                      {Math.abs(pair.net) < 0.01
                        ? "They're square"
                        : pair.net > 0
                          ? `${pair.memberB.name} owes ${pair.memberA.name} ${baseMoney(pair.net)}`
                          : `${pair.memberA.name} owes ${pair.memberB.name} ${baseMoney(-pair.net)}`}
                    </Text>
                    {/* The group plan nets debts through other people, so it
                        can differ from what is directly between two members. */}
                    <Text className="text-[11px] text-zinc-600">
                      Only expenses one of them paid for the other. The Settle Up
                      plan above may route this through someone else.
                    </Text>
                  </View>
                ) : (
                  <Text className="text-[12px] text-zinc-500">
                    Tap two members to see what they have between them.
                  </Text>
                )}
              </View>
            )}

            <View className="flex-row items-start justify-between">
              <View className="flex-1 gap-2">
                <View className="flex-row items-center gap-2">
                  <Text className="text-sm font-semibold text-zinc-100">
                    {pair
                      ? `Shared expenses (${pairExpenses.length})`
                      : `Active Expenses (${spendCount}${
                          listTruncated ? ` of ${expenseTotal}` : ""
                        })`}
                  </Text>
                  {/* Settling was only reachable from the Settle Up panel,
                      which is hidden once every balance is square — leaving a
                      group that had already paid each other back with no way
                      to close the window. */}
                  {settlements.length === 0 && spendCount > 0 && (
                    <Pressable
                      onPress={handleSettle}
                      disabled={settling}
                      className={`rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 ${
                        settling ? "opacity-60" : ""
                      }`}
                    >
                      <Text className="text-[12px] font-semibold text-amber-300">
                        {settling ? "Settling…" : "Mark all settled"}
                      </Text>
                    </Pressable>
                  )}
                </View>
                <Pressable
                  onPress={() => setOnlyMine((v) => !v)}
                  hitSlop={6}
                  className={`self-start rounded-lg border px-2.5 py-1 ${
                    onlyMine
                      ? "border-emerald-500/50 bg-emerald-500/15"
                      : "border-white/10 bg-zinc-900/40"
                  }`}
                >
                  <Text
                    className={`text-[12px] font-medium ${
                      onlyMine ? "text-emerald-300" : "text-zinc-400"
                    }`}
                  >
                    {onlyMine ? "✓ Only mine" : "Only mine"}
                  </Text>
                </Pressable>
              </View>
              <View className="items-end">
                <Text className="text-sm font-semibold text-indigo-300">
                  Total: {baseMoney(activeTotal)}
                </Text>
                <View className="mt-0.5 flex-row items-center gap-1.5">
                  <View
                    style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#34d399" }}
                  />
                  <Text className="text-[13px] font-semibold text-emerald-300">
                    {baseMoney(activeMine)}
                  </Text>
                  <Text className="text-[11px] text-zinc-500">mine</Text>
                </View>
              </View>
            </View>

            {visibleExpenses.length === 0 ? (
              <View className="items-center rounded-2xl border border-white/10 bg-white/[0.03] py-10">
                <Text className="text-sm text-zinc-400">
                  {onlyMine
                    ? "No active expenses include you."
                    : "All cleared! No unsettled expenses."}
                </Text>
              </View>
            ) : (
              visibleExpenses.map((e) => (
                <View
                  key={e._id}
                  className={`rounded-2xl border p-4 ${
                    e.isSettlement
                      ? "border-emerald-500/20 bg-emerald-500/[0.04]"
                      : "border-white/10 bg-white/[0.04]"
                  }`}
                >
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="shrink font-medium text-zinc-100" numberOfLines={1}>
                          {e.isSettlement ? "↔ " : ""}{e.description}
                        </Text>
                        {e.isSettlement && (
                          <Text className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] uppercase text-emerald-400">
                            settlement
                          </Text>
                        )}
                      </View>
                      {/* A settle-up row's `date` is the instant it was
                          recorded (recordSettlementPayment writes new Date()),
                          so it renders in local time; a real expense's date is
                          the UTC-midnight day the user picked. */}
                      <Text className="mt-0.5 text-xs text-zinc-500">
                        {e.isSettlement
                          ? `Recorded ${new Date(e.date).toLocaleDateString()}`
                          : `Paid by ${e.paidBy.name} · ${formatDay(e.date)} · split ${e.splitAmong?.length ?? 0} ways${
                              e.splitMode && e.splitMode !== "equal"
                                ? ` (${SPLIT_LABEL[e.splitMode]})`
                                : ""
                            }`}
                      </Text>
                      {!e.isSettlement && e.splitAmong && e.splitAmong.length > 0 && (
                        <Text className="mt-0.5 text-[13px] text-zinc-600" numberOfLines={2}>
                          Split: {e.splitAmong.map((m) => m.name).join(", ")}
                        </Text>
                      )}
                    </View>
                    <View className="items-end">
                      <Text className="text-base font-semibold text-zinc-100">
                        {money(e.amount)}
                      </Text>
                      {!e.isSettlement && (
                        <Text
                          className={`mt-0.5 text-[13px] font-semibold ${
                            rowShare(e, user?.userId) > 0
                              ? "text-emerald-300"
                              : "text-zinc-600"
                          }`}
                        >
                          {rowShare(e, user?.userId) > 0
                            ? `${money(rowShare(e, user?.userId))} mine`
                            : "not yours"}
                        </Text>
                      )}
                    </View>
                  </View>
                  <View className="mt-3 flex-row justify-end gap-4 border-t border-white/5 pt-3">
                    {!e.isSettlement && (
                    <Pressable
                      hitSlop={8}
                      onPress={() =>
                        router.push({
                          pathname: "/add-expense",
                          params: { expense: JSON.stringify(e), groupId },
                        })
                      }
                    >
                      <Text className="text-xs font-medium text-zinc-400">Edit</Text>
                    </Pressable>
                    )}
                    <Pressable hitSlop={8} onPress={() => handleDelete(e)}>
                      <Text className="text-xs font-medium text-red-400">
                        {e.isSettlement ? "Undo" : "Delete"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}

            {listTruncated && !pair && (
              <Pressable
                onPress={loadOlder}
                disabled={loadingMore}
                className="items-center rounded-xl border border-white/10 py-3"
                accessibilityRole="button"
              >
                <Text className="text-[13px] text-zinc-300">
                  {loadingMore
                    ? "Loading…"
                    : `Load older expenses (${expenseTotal - expenses.length} more)`}
                </Text>
              </Pressable>
            )}

            {/* Share link and Delete group moved to the settings sheet (gear). */}
          </>
        ) : tab === "settled" ? (
          history.length === 0 ? (
            <View className="items-center rounded-2xl border border-white/10 bg-white/[0.03] py-12">
              <Text className="text-sm text-zinc-400">No settlement history yet.</Text>
            </View>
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

      {/* Add expense — floating, Active tab only. Position and size live on a
          plain View with an OBJECT style: NativeWind wraps Pressable and drops
          function styles (style={({ pressed }) => …}), which left this button
          with no size at all — it rendered, invisibly, as nothing. The shadow
          is on the outer view because the inner one clips to round the
          gradient, and a clipped view loses its iOS shadow. */}
      {tab === "active" && (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            right: 20,
            bottom: insets.bottom + 20,
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: BRAND_GRADIENT[1],
            shadowColor: "#000",
            shadowOpacity: 0.35,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
            elevation: 8,
            opacity: fabPressed ? 0.85 : 1,
          }}
        >
          <Pressable
            onPress={() =>
              router.push({ pathname: "/add-expense", params: { groupId } })
            }
            onPressIn={() => setFabPressed(true)}
            onPressOut={() => setFabPressed(false)}
            accessibilityRole="button"
            accessibilityLabel="Add expense"
            style={{ flex: 1, borderRadius: 28, overflow: "hidden" }}
          >
            <LinearGradient
              colors={BRAND_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
            >
              <PlusIcon color="#ffffff" />
            </LinearGradient>
          </Pressable>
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

/** What one group row costs the viewer — their slice of the split, 0 when the
 *  split leaves them out. Amounts here are already in the group's currency. */
function rowShare(e: Expense, userId?: string): number {
  if (!userId) return 0;
  return e.splits?.find((sp) => sp.memberId === userId)?.amount ?? 0;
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
    .map((m) => ({ name: m.name, amt: m.paid - m.share }))
    .sort((a, b) => b.amt - a.amt);
  const debtors = members
    .filter((m) => m.share - m.paid > 0.01)
    .map((m) => ({ name: m.name, amt: m.share - m.paid }))
    .sort((a, b) => b.amt - a.amt);
  const plan: { from: string; to: string; amount: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const x = Math.min(debtors[i].amt, creditors[j].amt);
    plan.push({
      from: debtors[i].name,
      to: creditors[j].name,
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
          to: t.to.name,
          amount: t.amount,
        }))
      : plan;

  return (
    <View className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-zinc-100">
          {new Date(record.settledAt).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </Text>
        <View className="flex-row items-center gap-3">
          <Text className="text-xs text-emerald-400">
            {record.expenses.length} expenses · {money(total)}
          </Text>
          {onReopen && (
            <Pressable
              onPress={onReopen}
              disabled={reopening}
              hitSlop={6}
              className={`rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 ${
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
              <Text className="flex-1 text-xs" numberOfLines={1}>
                <Text className="text-red-400">{p.from}</Text>
                <Text className="text-zinc-600"> → </Text>
                <Text className="text-emerald-400">{p.to}</Text>
              </Text>
              <Text className="text-xs font-semibold text-zinc-200">
                {money(p.amount)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Member calculation table */}
      <View className="overflow-hidden rounded-xl border border-white/10">
        <View className="flex-row bg-zinc-900/60 px-3 py-2" style={{ gap: 8 }}>
          <Text style={{ flex: 1 }} className="text-[12px] uppercase text-zinc-500">Member</Text>
          <Text style={{ width: 58 }} className="text-right text-[12px] uppercase text-zinc-500">Paid</Text>
          <Text style={{ width: 58 }} className="text-right text-[12px] uppercase text-zinc-500">Share</Text>
          <Text style={{ width: 64 }} className="text-right text-[12px] uppercase text-zinc-500">Net</Text>
        </View>
        {members.map((m) => {
          const net = m.paid - m.share;
          return (
            <View key={m.id} className="flex-row border-t border-white/5 px-3 py-2" style={{ gap: 8 }}>
              <Text style={{ flex: 1 }} className="text-xs text-zinc-200" numberOfLines={1}>
                {m.name}
              </Text>
              <Text style={{ width: 58 }} className="text-right text-[13px] text-zinc-300">
                {money(m.paid)}
              </Text>
              <Text style={{ width: 58 }} className="text-right text-[13px] text-zinc-300">
                {money(m.share)}
              </Text>
              <Text
                style={{ width: 64 }}
                className={`text-right text-[13px] ${
                  net > 0.01
                    ? "text-emerald-400"
                    : net < -0.01
                    ? "text-red-400"
                    : "text-zinc-500"
                }`}
              >
                {net > 0 ? "+" : ""}{money(net)}
              </Text>
            </View>
          );
        })}
        <View className="flex-row border-t border-white/10 bg-zinc-900/40 px-3 py-2" style={{ gap: 8 }}>
          <Text style={{ flex: 1 }} className="text-xs font-semibold text-zinc-200">Total</Text>
          <Text style={{ width: 58 }} className="text-right text-[13px] font-semibold text-zinc-200">
            {money(total)}
          </Text>
          <Text style={{ width: 58 }} className="text-right text-[13px] font-semibold text-zinc-200">
            {money(totalShare)}
          </Text>
          <Text style={{ width: 64 }} className="text-right text-[13px] text-zinc-500">—</Text>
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
    </View>
  );
}
