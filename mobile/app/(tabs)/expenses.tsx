import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/auth";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  type Expense,
  type ExpenseListResponse,
  type Summary,
} from "../../lib/types";
import { AppBackground, Input } from "../../components/ui";
import { categoryColor } from "../../lib/colors";
import { exportExpensesCsv } from "../../lib/csv";
import { formatMoney, currencySymbol } from "../../lib/currency";
import { formatDay, localISODate } from "../../lib/dates";
import { getBaseCurrency } from "../../lib/prefs";

type ViewMode = "all" | "personal" | "group";
type DirectionFilter = "expense" | "income" | "all";
type RangeKey = "all" | "month" | "30d" | "7d";
const PAGE_SIZE = 25;

const RANGES: { key: RangeKey; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "month", label: "This month" },
  { key: "30d", label: "Last 30d" },
  { key: "7d", label: "Last 7d" },
];

// My-share as a percentage of the filtered total — "—" when nothing matched.
const sharePct = (m: number, total: number) =>
  total > 0 ? `${Math.round((m / total) * 100)}%` : "—";

// A calendar day (YYYY-MM-DD), like Reports sends. Local midnight as an ISO
// instant is the previous day in UTC east of Greenwich, and the server snaps
// dateFrom to the UTC day, so "This month" used to start on the 30th/31st.
function rangeToDateFrom(range: RangeKey): string | null {
  if (range === "all") return null;
  const now = new Date();
  if (range === "month") {
    return localISODate(new Date(now.getFullYear(), now.getMonth(), 1));
  }
  const days = range === "7d" ? 7 : 30;
  const from = new Date(now);
  from.setDate(from.getDate() - (days - 1));
  return localISODate(from);
}

export default function ExpensesScreen() {
  const { authFetch, user } = useAuth();
  const router = useRouter();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [incomeAmount, setIncomeAmount] = useState(0);
  const [netAmount, setNetAmount] = useState(0);
  const [view, setView] = useState<ViewMode>("all");
  const [direction, setDirection] = useState<DirectionFilter>("expense");
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [range, setRange] = useState<RangeKey>("all");
  const [settled, setSettled] = useState<"false" | "true" | "all">("false");
  // "Only mine" narrows the list to entries I carry a share of — group spend
  // split among other members drops out of both the rows and the totals.
  const [mine, setMine] = useState(false);
  const [myShareAmount, setMyShareAmount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [base, setBase] = useState("INR");

  // Only the latest in-flight fetch may write state — changing a filter on
  // page > 1 fires two overlapping requests (stale-page + page-reset), and a
  // slow early response would otherwise overwrite the newer one.
  const fetchSeqRef = useRef(0);

  const fetchExpenses = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const dateFrom = rangeToDateFrom(range);
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      page: String(page),
    });
    if (view !== "all") params.set("type", view);
    params.set("direction", direction);
    if (category) params.set("category", category);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (dateFrom) params.set("dateFrom", dateFrom);
    params.set("settled", settled);
    if (mine) params.set("mine", "true");

    // Summary is direction-agnostic so Income/Net always reflect the full picture.
    const summaryParams = new URLSearchParams({ scope: view, settled });
    if (mine) summaryParams.set("mine", "true");
    if (category) summaryParams.set("category", category);
    if (debouncedSearch) summaryParams.set("q", debouncedSearch);
    if (dateFrom) summaryParams.set("dateFrom", dateFrom);

    try {
      const [expRes, sumRes] = await Promise.all([
        authFetch(`/api/projects/expense-tracker/expenses?${params}`),
        authFetch(`/api/projects/expense-tracker/reports/summary?${summaryParams}`),
      ]);
      const expData: ExpenseListResponse = await expRes.json().catch(() => ({}));
      const sumData: Summary = await sumRes.json().catch(() => ({}));
      if (seq !== fetchSeqRef.current) return; // superseded by a newer fetch
      setExpenses(expData.expenses ?? []);
      setTotal(expData.total ?? 0);
      setTotalAmount(sumData.totalAmount ?? 0);
      setMyShareAmount(sumData.myShare ?? 0);
      setIncomeAmount(sumData.incomeAmount ?? 0);
      setNetAmount(sumData.netAmount ?? 0);
    } catch {
      // keep last good state on transient errors
    }
  }, [view, direction, category, debouncedSearch, range, settled, mine, page, authFetch]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchExpenses().finally(() => setLoading(false));
    }, [fetchExpenses])
  );

  // Debounce the search box so we don't fire a request on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    getBaseCurrency(authFetch).then(setBase);
  }, [authFetch]);

  useEffect(() => {
    setPage(1);
  }, [view, direction, category, debouncedSearch, range, settled, mine]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchExpenses();
    setRefreshing(false);
  }, [fetchExpenses]);

  async function handleExportCsv() {
    if (exporting || total === 0) return;
    setExporting(true);
    const dateFrom = rangeToDateFrom(range);
    const params = new URLSearchParams();
    if (view !== "all") params.set("type", view);
    params.set("direction", direction);
    if (category) params.set("category", category);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (dateFrom) params.set("dateFrom", dateFrom);
    params.set("settled", settled);
    if (mine) params.set("mine", "true");
    try {
      await exportExpensesCsv({ authFetch, params });
    } catch {
      showAlert("Export failed", "Could not export expenses. Try again.");
    } finally {
      setExporting(false);
    }
  }

  function handleEdit(e: Expense) {
    router.push({
      pathname: "/add-expense",
      params: { expense: JSON.stringify(e) },
    });
  }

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
            fetchExpenses();
          } catch {
            showAlert("Error", "Failed to delete expense");
          }
        },
      },
    ]);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters =
    view !== "all" ||
    direction !== "expense" ||
    category !== "" ||
    search !== "" ||
    range !== "all" ||
    settled !== "false" ||
    mine;

  // Headline follows the active flow filter so it matches the listed rows.
  const headline =
    direction === "income"
      ? { label: "Total Income", value: incomeAmount }
      : direction === "all"
        ? { label: "Net (income − spend)", value: netAmount }
        : { label: hasFilters ? "Filtered Total" : "Total Expenses", value: totalAmount };

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 pb-2 pt-2">
        <Text className="text-xl font-bold text-zinc-50">Expenses</Text>
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={handleExportCsv}
            disabled={exporting || total === 0}
            className={`rounded-lg border border-white/10 bg-zinc-900/40 px-3 py-1.5 ${
              exporting || total === 0 ? "opacity-40" : ""
            }`}
          >
            <Text className="text-xs font-semibold text-zinc-300">
              {exporting ? "Exporting…" : "CSV"}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => router.push("/add-expense")}
            className="rounded-lg bg-brand-600 px-3 py-1.5"
          >
            <Text className="text-xs font-semibold text-white">+ New</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        data={expenses}
        keyExtractor={(e) => e._id}
        contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 8 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#6366f1"
          />
        }
        ListHeaderComponent={
          <View className="mb-2 gap-4">
            <View className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-5">
              <Text className="text-[13px] uppercase tracking-wider text-zinc-500">
                {headline.label}
              </Text>
              <Text
                className={`mt-1 text-3xl font-bold ${
                  direction === "income" ? "text-emerald-400" : "text-zinc-50"
                }`}
              >
                {direction === "income" ? "+" : ""}
                {formatMoney(headline.value, base)}
              </Text>
              <Text className="mt-0.5 text-xs text-zinc-500">
                {total} {total === 1 ? "entry" : "entries"} · {view}
                {mine ? " · only mine" : ""}
              </Text>
              {/* My share of the same filtered rows: personal entries in full,
                  group entries only for my split. */}
              {direction === "expense" && (
                <View className="mt-3 flex-row items-center gap-1.5 border-t border-white/5 pt-3">
                  <View
                    style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#34d399" }}
                  />
                  <Text className="text-base font-bold text-emerald-300">
                    {formatMoney(myShareAmount, base)}
                  </Text>
                  <Text className="text-xs text-zinc-400">my share</Text>
                  <Text className="text-xs text-zinc-600">
                    · {sharePct(myShareAmount, totalAmount)} of total
                  </Text>
                </View>
              )}
              <View className="mt-3 flex-row gap-4 border-t border-white/5 pt-3">
                <Text className="text-xs text-zinc-400">
                  Income{" "}
                  <Text className="font-semibold text-emerald-400">
                    {formatMoney(incomeAmount, base)}
                  </Text>
                </Text>
                <Text className="text-xs text-zinc-400">
                  Net{" "}
                  <Text
                    className={`font-semibold ${
                      netAmount < 0 ? "text-red-400" : "text-emerald-400"
                    }`}
                  >
                    {formatMoney(netAmount, base)}
                  </Text>
                </Text>
              </View>
            </View>

            <View className="gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-[13px] uppercase tracking-wider text-zinc-500">
                  Filters
                </Text>
                {hasFilters && (
                  <Pressable
                    onPress={() => {
                      setView("all");
                      setDirection("expense");
                      setCategory("");
                      setSearch("");
                      setRange("all");
                      setSettled("false");
                      setMine(false);
                    }}
                    hitSlop={8}
                  >
                    <Text className="text-xs text-zinc-400">Clear</Text>
                  </Pressable>
                )}
              </View>

              <View className="flex-row items-center gap-2 rounded-lg border border-white/10 bg-zinc-900/40 px-3">
                <Input
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search description, items, category…"
                  placeholderTextColor="#52525b"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  className="flex-1 py-2 text-sm text-zinc-200"
                />
                {search !== "" && (
                  <Pressable onPress={() => setSearch("")} hitSlop={8}>
                    <Text className="text-base text-zinc-500">✕</Text>
                  </Pressable>
                )}
              </View>

              <View className="flex-row gap-2">
                {(["all", "personal", "group"] as const).map((v) => (
                  <Chip key={v} label={v} active={view === v} onPress={() => setView(v)} />
                ))}
              </View>

              <View className="flex-row gap-2">
                {([
                  ["expense", "Expense"],
                  ["income", "Income"],
                  ["all", "All flows"],
                ] as const).map(([val, label]) => (
                  <Chip
                    key={val}
                    label={label}
                    active={direction === val}
                    onPress={() => setDirection(val)}
                  />
                ))}
              </View>

              <View className="flex-row gap-2">
                {([
                  ["false", "Active"],
                  ["settled-true", "Settled"],
                  ["all", "All"],
                ] as const).map(([key, label]) => {
                  const val = key === "settled-true" ? "true" : key;
                  return (
                    <Chip
                      key={key}
                      label={label}
                      active={settled === val}
                      onPress={() => setSettled(val as "false" | "true" | "all")}
                    />
                  );
                })}
              </View>

              <View className="flex-row gap-2">
                <Chip
                  label="Only mine"
                  active={mine}
                  onPress={() => setMine((m) => !m)}
                />
                <Chip
                  label="Everyone"
                  active={!mine}
                  onPress={() => setMine(false)}
                />
              </View>

              <View className="flex-row flex-wrap gap-2">
                {RANGES.map((r) => (
                  <Chip
                    key={r.key}
                    label={r.label}
                    active={range === r.key}
                    onPress={() => setRange(r.key)}
                  />
                ))}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <Chip
                  label="All categories"
                  active={category === ""}
                  onPress={() => setCategory("")}
                />
                {/* Income rows carry their own categories (Salary, Refund…),
                    which were absent from this picker — so filtering income by
                    category was impossible. Offer whichever set the active
                    flow filter can actually produce. */}
                {(direction === "income"
                  ? INCOME_CATEGORIES
                  : direction === "all"
                    ? [...CATEGORIES, ...INCOME_CATEGORIES]
                    : CATEGORIES
                ).map((c) => (
                  <Chip
                    key={c}
                    label={c}
                    active={category === c}
                    onPress={() => setCategory(c)}
                  />
                ))}
              </ScrollView>

            </View>
          </View>
        }
        renderItem={({ item, index }) => (
          <Animated.View entering={FadeInDown.duration(300).delay(Math.min(index, 8) * 40)}>
            <ExpenseCard
              expense={item}
              base={base}
              userId={user?.userId}
              onEdit={() => handleEdit(item)}
              onDelete={() => handleDelete(item)}
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          loading ? (
            <View className="items-center py-16">
              <ActivityIndicator color="#6366f1" />
            </View>
          ) : (
            <View className="items-center rounded-2xl border border-white/10 bg-white/[0.03] py-12">
              <Text className="text-sm text-zinc-400">No expenses found.</Text>
            </View>
          )
        }
        ListFooterComponent={
          total > PAGE_SIZE ? (
            <View className="mt-3 flex-row items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <PageBtn
                label="‹ Prev"
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              />
              <Text className="text-xs text-zinc-400">
                Page {page} of {totalPages}
              </Text>
              <PageBtn
                label="Next ›"
                disabled={page >= totalPages}
                onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              />
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-lg border px-3 py-1.5 ${
        active
          ? "border-brand-500/60 bg-brand-500/15"
          : "border-white/10 bg-zinc-900/40"
      }`}
    >
      <Text
        className={`text-xs font-medium capitalize ${
          active ? "text-brand-400" : "text-zinc-400"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function PageBtn({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`rounded-lg border px-3 py-1.5 ${
        disabled ? "border-white/5 opacity-40" : "border-white/10 bg-zinc-900/40"
      }`}
    >
      <Text className="text-xs font-medium text-zinc-300">{label}</Text>
    </Pressable>
  );
}

function ExpenseCard({
  expense: e,
  base,
  userId,
  onEdit,
  onDelete,
}: {
  expense: Expense;
  base: string;
  userId?: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const splitNames =
    e.splitAmong && e.splitAmong.length > 0
      ? e.splitAmong.map((m) => m.name).join(", ")
      : null;

  // What this row cost me. Splits are stored in the entry currency, so scale
  // by the same base/entry ratio the headline amount uses. Personal entries
  // are wholly mine and need no "share" line at all.
  const myShare = (() => {
    if (e.type !== "group" || e.direction === "income" || !userId) return null;
    const part = e.splits?.find((sp) => sp.memberId === userId);
    if (!part) return 0;
    const ratio = e.amount > 0 ? (e.amountBase ?? e.amount) / e.amount : 1;
    return part.amount * ratio;
  })();

  return (
    <View className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <Text className="font-medium text-zinc-100" numberOfLines={1}>
            {e.description}
          </Text>
          <Text className="mt-0.5 text-xs text-zinc-500">
            {formatDay(e.date)} · {e.paidBy.name}
          </Text>
        </View>
        <View className="items-end">
          <Text
            className={`text-base font-semibold ${
              e.direction === "income" ? "text-emerald-400" : "text-zinc-100"
            }`}
          >
            {e.direction === "income" ? "+" : ""}
            {formatMoney(e.amountBase ?? e.amount, base)}
          </Text>
          {e.currency && e.currency !== base && (
            <Text className="text-[10px] text-zinc-500">
              {currencySymbol(e.currency)}
              {e.amount.toFixed(2)} {e.currency}
            </Text>
          )}
          {myShare !== null && (
            <Text
              className={`mt-0.5 text-[13px] font-semibold ${
                myShare > 0 ? "text-emerald-300" : "text-zinc-600"
              }`}
            >
              {myShare > 0 ? `${formatMoney(myShare, base)} mine` : "not yours"}
            </Text>
          )}
          <View
            className={`mt-1 rounded-full px-2 py-0.5 ${
              e.direction === "income"
                ? "bg-emerald-500/15"
                : e.type === "group"
                  ? "bg-brand-500/15"
                  : "bg-zinc-800/60"
            }`}
          >
            <Text
              className={`text-[12px] font-medium uppercase ${
                e.direction === "income"
                  ? "text-emerald-400"
                  : e.type === "group"
                    ? "text-brand-400"
                    : "text-zinc-400"
              }`}
            >
              {e.direction === "income" ? "income" : e.type}
            </Text>
          </View>
        </View>
      </View>

      <View className="mt-3 flex-row flex-wrap items-center gap-2">
        <View
          className="rounded-md border px-2 py-0.5"
          style={{
            borderColor: `${categoryColor(e.category)}66`,
            backgroundColor: `${categoryColor(e.category)}22`,
          }}
        >
          <Text className="text-[13px]" style={{ color: categoryColor(e.category) }}>
            {e.category}
          </Text>
        </View>
        {splitNames && (
          <Text className="flex-1 text-[13px] text-zinc-500" numberOfLines={1}>
            Split: {splitNames}
          </Text>
        )}
      </View>

      {/* Settled rows are part of a recorded settlement — the API refuses to
          edit or delete them, so don't offer actions that can only fail. */}
      <View className="mt-3 flex-row items-center justify-end gap-4 border-t border-white/5 pt-3">
        {e.settledAt ? (
          <Text className="text-[12px] text-zinc-600">
            Settled {new Date(e.settledAt).toLocaleDateString()} · locked
          </Text>
        ) : (
          <>
            <Pressable onPress={onEdit} hitSlop={8}>
              <Text className="text-xs font-medium text-zinc-400">Edit</Text>
            </Pressable>
            <Pressable onPress={onDelete} hitSlop={8}>
              <Text className="text-xs font-medium text-red-400">Delete</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}
