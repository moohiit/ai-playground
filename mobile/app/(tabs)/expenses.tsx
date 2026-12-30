import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  LayoutAnimation,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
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
import { categoryIcon } from "../../lib/colors";
import { exportExpensesCsv } from "../../lib/csv";
import { formatMoney, currencySymbol } from "../../lib/currency";
import { formatDay, localISODate } from "../../lib/dates";
import { headlineMoney, toDaySections, type DaySection } from "../../lib/format";
import { showActions, type ActionOption } from "../../lib/actions";
import { haptic } from "../../lib/haptics";
import { getBaseCurrency, getPrefs } from "../../lib/prefs";
import {
  SMART_SEARCH_HINT,
  parseSmartSearch,
  removeSmartPhrase,
  withoutSmartKinds,
  type SmartChip,
  type SmartChipKind,
  type SmartSearchOptions,
} from "../../lib/smartSearch";
import { theme, useTheme, darkTheme, lightTheme, type Theme } from "../../lib/theme";

import { Glass } from "../../components/glass";
import { CategoryBadge } from "../../components/CategoryBadge";
import { EmptyState } from "../../components/EmptyState";
import { Skeleton, SkeletonList } from "../../components/Skeleton";
import { SwipeRow, type SwipeAction } from "../../components/SwipeRow";

import { Tap } from "../../components/Tap";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Lock,
  Pencil,
  ReceiptText,
  Repeat,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from "../../lib/icons";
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

const baseAmount = (e: Expense) => e.amountBase ?? e.amount;

/**
 * The filters the list, the totals above it and the CSV export all send, so
 * the three always describe the same rows.
 */
type SharedFilters = {
  category: string;
  q: string;
  dateFrom: string | null;
  dateTo: string | null;
  amountMin?: number;
  amountMax?: number;
  mine: boolean;
};

function setSharedFilters(params: URLSearchParams, f: SharedFilters) {
  if (f.category) params.set("category", f.category);
  if (f.q) params.set("q", f.q);
  if (f.dateFrom) params.set("dateFrom", f.dateFrom);
  if (f.dateTo) params.set("dateTo", f.dateTo);
  if (f.amountMin !== undefined) params.set("amountMin", String(f.amountMin));
  if (f.amountMax !== undefined) params.set("amountMax", String(f.amountMax));
  if (f.mine) params.set("mine", "true");
}

export default function ExpensesScreen() {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  const { authFetch, user } = useAuth();
  const router = useRouter();
  const reduceMotion = useReducedMotion();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [incomeAmount, setIncomeAmount] = useState(0);
  const [netAmount, setNetAmount] = useState(0);
  // What the filter chips are set to. The list uses `view`, `direction` and
  // `category` below, which smart search can override.
  const [viewPick, setView] = useState<ViewMode>("all");
  const [directionPick, setDirection] = useState<DirectionFilter>("expense");
  const [categoryPick, setCategory] = useState<string>("");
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
  // False until the first fetch lands, so the first paint is a skeleton and
  // not "₹0.00 · No expenses".
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [base, setBase] = useState("INR");
  const [weekStart, setWeekStart] = useState<0 | 1>(1);

  // Smart search: "swiggy last month over 200" is read into filters by plain
  // code (lib/smartSearch.ts — no AI, so it is instant and free). Whatever it
  // understands wins over the matching filter chips for as long as the words
  // are in the box; the leftover words are the ordinary text search.
  const today = localISODate();
  const baseSymbol = currencySymbol(base);
  const smartOpts = useMemo<SmartSearchOptions>(
    () => ({
      today,
      weekStart,
      categories: CATEGORIES,
      incomeCategories: INCOME_CATEGORIES,
      currencySymbol: baseSymbol,
    }),
    [today, weekStart, baseSymbol]
  );
  const smart = useMemo(
    () => parseSmartSearch(debouncedSearch, smartOpts),
    [debouncedSearch, smartOpts]
  );
  const view: ViewMode = smart.type ?? viewPick;
  const direction: DirectionFilter = smart.direction ?? directionPick;
  const category = smart.category ?? categoryPick;
  const dateFrom = smart.date ? smart.date.from : rangeToDateFrom(range);
  const dateTo = smart.date ? smart.date.to : null;
  const searchText = smart.text.slice(0, 100); // the API's limit on q
  const { amountMin, amountMax } = smart;

  // Only the latest in-flight fetch may write state — changing a filter on
  // page > 1 fires two overlapping requests (stale-page + page-reset), and a
  // slow early response would otherwise overwrite the newer one.
  const fetchSeqRef = useRef(0);

  const fetchExpenses = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const shared: SharedFilters = {
      category,
      q: searchText,
      dateFrom,
      dateTo,
      amountMin,
      amountMax,
      mine,
    };
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      page: String(page),
    });
    if (view !== "all") params.set("type", view);
    params.set("direction", direction);
    params.set("settled", settled);
    setSharedFilters(params, shared);

    // Summary is direction-agnostic so Income/Net always reflect the full picture.
    const summaryParams = new URLSearchParams({ scope: view, settled });
    setSharedFilters(summaryParams, shared);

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
  }, [
    view,
    direction,
    category,
    searchText,
    dateFrom,
    dateTo,
    amountMin,
    amountMax,
    settled,
    mine,
    page,
    authFetch,
  ]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchExpenses().finally(() => {
        setLoading(false);
        setLoaded(true);
      });
    }, [fetchExpenses])
  );

  // Debounce the search box so we don't fire a request on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    getBaseCurrency(authFetch).then(setBase);
    // "this week" in the search box starts on the day the person chose.
    getPrefs(authFetch).then((p) => {
      if (p?.weekStart === 0 || p?.weekStart === 1) setWeekStart(p.weekStart);
    });
  }, [authFetch]);

  // Say what the search was understood as, for anyone not looking at the chips.
  const understood = smart.chips.map((c) => c.label).join(", ");
  useEffect(() => {
    if (understood) AccessibilityInfo.announceForAccessibility(`Search understood: ${understood}`);
  }, [understood]);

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
    const params = new URLSearchParams();
    if (view !== "all") params.set("type", view);
    params.set("direction", direction);
    params.set("settled", settled);
    setSharedFilters(params, {
      category,
      q: searchText,
      dateFrom,
      dateTo,
      amountMin,
      amountMax,
      mine,
    });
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

  // A fresh entry with the same what/where/how-much, dated today. A group row
  // opens inside its group so the split defaults to that group's members.
  function handleRepeat(e: Expense) {
    const draft: Partial<Expense> = {
      type: e.type === "group" && e.groupId ? "group" : "personal",
      direction: e.direction ?? "expense",
      amount: e.amount,
      currency: e.currency ?? base,
      description: e.description,
      category: e.category,
    };
    router.push({
      pathname: "/add-expense",
      params:
        e.type === "group" && e.groupId
          ? { prefill: JSON.stringify(draft), groupId: e.groupId }
          : { prefill: JSON.stringify(draft) },
    });
  }

  async function deleteNow(e: Expense) {
    const index = expenses.findIndex((x) => x._id === e._id);
    // Any fetch already in flight still holds this row; don't let it land.
    fetchSeqRef.current++;
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpenses((prev) => prev.filter((x) => x._id !== e._id));
    setTotal((t) => Math.max(0, t - 1));
    try {
      const res = await authFetch(`/api/projects/expense-tracker/expenses/${e._id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      haptic.success();
      // The last row of a later page: step back rather than show an empty page.
      if (page > 1 && expenses.length === 1) setPage((p) => Math.max(1, p - 1));
      else fetchExpenses();
    } catch {
      haptic.warning();
      if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setExpenses((prev) => {
        if (prev.some((x) => x._id === e._id)) return prev;
        const at = Math.min(Math.max(0, index), prev.length);
        return [...prev.slice(0, at), e, ...prev.slice(at)];
      });
      setTotal((t) => t + 1);
      showAlert("Couldn't delete", `"${e.description}" is back in the list. Try again.`);
    }
  }

  function handleDelete(e: Expense) {
    showAlert("Delete expense", `Delete "${e.description}"? This can't be undone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteNow(e) },
    ]);
  }

  // Settled rows are part of a recorded settlement — the API refuses to edit
  // or delete them, so don't offer actions that can only fail.
  const isLocked = (e: Expense) => !!e.settledAt;
  const canRepeat = (e: Expense) => !e.isSettlement;

  function openMenu(e: Expense) {
    const options: ActionOption[] = [];
    if (!isLocked(e)) options.push({ label: "Edit", onPress: () => handleEdit(e) });
    if (canRepeat(e)) options.push({ label: "Repeat today", onPress: () => handleRepeat(e) });
    if (!isLocked(e)) options.push({ label: "Delete", destructive: true, onPress: () => handleDelete(e) });
    const lockNote = isLocked(e)
      ? `Settled ${new Date(e.settledAt!).toLocaleDateString()} — part of a recorded settlement, so it can't be edited or deleted.`
      : undefined;
    if (options.length === 0) {
      showAlert(e.description, lockNote);
      return;
    }
    showActions(e.description, options, lockNote);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Filters behind the "Filters" toggle — search and range stay in view. A
  // group the search is currently speaking for is not counted: it shows as a
  // chip under the search box instead.
  const panelFilterCount =
    (!smart.type && viewPick !== "all" ? 1 : 0) +
    (!smart.direction && directionPick !== "expense" ? 1 : 0) +
    (!smart.category && categoryPick !== "" ? 1 : 0) +
    (settled !== "false" ? 1 : 0) +
    (mine ? 1 : 0);
  const hasFilters = panelFilterCount > 0 || search !== "" || range !== "all";

  // New text for the search box, applied at once rather than after the
  // typing debounce: it came from a tap, so there is nothing to wait for.
  function applySearch(next: string) {
    setSearch(next);
    setDebouncedSearch(next.trim());
  }

  function clearFilters() {
    haptic.select();
    setView("all");
    setDirection("expense");
    setCategory("");
    applySearch("");
    setRange("all");
    setSettled("false");
    setMine(false);
  }

  function removeSearchChip(chip: SmartChip) {
    applySearch(removeSmartPhrase(search, chip));
  }

  // Picking a filter chip while the search is speaking for that group hands
  // the group back: the words that pinned it leave the search box, and the
  // pick applies.
  function releaseFromSearch(kinds: SmartChipKind[]): string {
    const next = withoutSmartKinds(search, kinds, smartOpts);
    if (next !== search) applySearch(next);
    return next;
  }

  function pickView(v: ViewMode) {
    if (smart.type) releaseFromSearch(["type"]);
    setView(v);
  }

  function pickDirection(d: DirectionFilter) {
    if (smart.direction) {
      const next = releaseFromSearch(["direction"]);
      // A category brings its own flow (Salary is income). If that still
      // disagrees with the pick, the category has to go too.
      const implied = parseSmartSearch(next, smartOpts).direction;
      if (implied && implied !== d) applySearch(withoutSmartKinds(next, ["category"], smartOpts));
    }
    setDirection(d);
  }

  function pickCategory(c: string) {
    if (smart.category) releaseFromSearch(["category"]);
    setCategory(c);
  }

  function pickRange(r: RangeKey) {
    if (smart.date) releaseFromSearch(["date"]);
    setRange(r);
  }

  // Headline follows the active flow filter so it matches the listed rows.
  const headline =
    direction === "income"
      ? { label: "Total income", value: incomeAmount }
      : direction === "all"
        ? { label: "Net (income − spend)", value: netAmount }
        : { label: hasFilters ? "Filtered total" : "Total expenses", value: totalAmount };

  // Day totals follow the flow filter too: spend, income, or net of both.
  const sections = useMemo(
    () =>
      toDaySections(
        expenses,
        (e) => e.date,
        (e) =>
          direction === "all" && e.direction !== "income" ? -baseAmount(e) : baseAmount(e)
      ),
    [expenses, direction]
  );

  const listHeader = (
    <View style={{ gap: 12, marginBottom: 8 }}>
      {!loaded ? (
        <Glass radius={theme.radius.lg} style={{ padding: 18, gap: 12 }}>
          <Skeleton width="36%" height={11} />
          <Skeleton width="55%" height={30} radius={10} />
          <Skeleton width="70%" height={11} />
        </Glass>
      ) : (
        <Glass radius={theme.radius.lg} tint="rgba(99,102,241,0.08)" style={{ padding: 18 }}>
          <Text style={styles.eyebrow}>{headline.label}</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              marginTop: 4,
              fontSize: 32,
              fontWeight: "800",
              letterSpacing: -0.5,
              fontVariant: ["tabular-nums"],
              color: direction === "income" ? theme.money.owed : theme.ink.primary,
            }}
          >
            {direction === "income" ? "+" : ""}
            {headlineMoney(headline.value, base)}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 }}>
            <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>
              {total} {total === 1 ? "entry" : "entries"} · {view}
              {mine ? " · only mine" : ""}
            </Text>
            {loading ? (
              <ActivityIndicator size="small" color={theme.ink.muted} accessibilityLabel="Updating" />
            ) : null}
          </View>
          {/* My share of the same filtered rows: personal entries in full,
              group entries only for my split. */}
          {direction === "expense" && (
            <View style={[styles.divided, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.money.owed }} />
              <Text style={{ color: theme.money.owed, fontSize: 15, fontWeight: "700" }}>
                {formatMoney(myShareAmount, base)}
              </Text>
              <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>my share</Text>
              <Text style={{ color: theme.ink.muted, fontSize: 12 }}>
                · {sharePct(myShareAmount, totalAmount)} of total
              </Text>
            </View>
          )}
          {/* Net only means something next to income; with none it's just
              spend with a minus sign, which reads like an alarm. */}
          {incomeAmount > 0 && (
            <View style={[styles.divided, { flexDirection: "row", gap: 16 }]}>
              <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>
                Income{" "}
                <Text style={{ color: theme.money.owed, fontWeight: "700" }}>
                  {formatMoney(incomeAmount, base)}
                </Text>
              </Text>
              <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>
                Net{" "}
                <Text
                  style={{
                    color: netAmount < 0 ? theme.money.owe : theme.money.owed,
                    fontWeight: "700",
                  }}
                >
                  {formatMoney(netAmount, base)}
                </Text>
              </Text>
            </View>
          )}
        </Glass>
      )}

      {/* Search */}
      <Glass radius={theme.radius.md} style={{ paddingHorizontal: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 }}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Search size={16} color={theme.ink.muted} strokeWidth={2.25} />
          </View>
          <Input
            value={search}
            onChangeText={setSearch}
            placeholder={SMART_SEARCH_HINT}
            accessibilityLabel="Search expenses"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={{ flex: 1, paddingVertical: 10, fontSize: 14 }}
          />
          {search !== "" && (
            <Pressable
              onPress={() => applySearch("")}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={12}
            >
              <X size={16} color={theme.ink.secondary} strokeWidth={2.5} />
            </Pressable>
          )}
        </View>
      </Glass>

      {/* What the search was understood as. Tapping one takes its words back out. */}
      {smart.chips.length > 0 && (
        <Animated.View
          entering={reduceMotion ? undefined : FadeInDown.duration(180)}
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
        >
          {smart.chips.map((c) => (
            <SearchChip
              key={`${c.kind}-${c.start}`}
              label={c.label}
              onRemove={() => removeSearchChip(c)}
            />
          ))}
        </Animated.View>
      )}

      {/* Filters toggle + date range, always in reach */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
        style={{ marginHorizontal: -16 }}
      >
        <Chip
          label={panelFilterCount > 0 ? `Filters · ${panelFilterCount}` : "Filters"}
          icon={showFilters ? ChevronUp : ChevronDown}
          active={showFilters || panelFilterCount > 0}
          expanded={showFilters}
          onPress={() => setShowFilters((s) => !s)}
        />
        {smart.date ? <FromSearch what="Dates" /> : null}
        {RANGES.map((r) => (
          <Chip
            key={r.key}
            label={r.label}
            active={!smart.date && range === r.key}
            dimmed={!!smart.date}
            onPress={() => pickRange(r.key)}
          />
        ))}
        {hasFilters && <Chip label="Clear all" onPress={clearFilters} active={false} />}
      </ScrollView>

      {showFilters && (
        <Animated.View entering={FadeInDown.duration(220)}>
          <Glass radius={theme.radius.lg} style={{ padding: 14, gap: 12 }}>
            <FilterRow label="Show" fromSearch={!!smart.type}>
              {(["all", "personal", "group"] as const).map((v) => (
                <Chip
                  key={v}
                  label={v === "all" ? "All" : v === "personal" ? "Personal" : "Group"}
                  active={view === v}
                  dimmed={!!smart.type}
                  onPress={() => pickView(v)}
                />
              ))}
            </FilterRow>

            <FilterRow label="Flow" fromSearch={!!smart.direction}>
              {([
                ["expense", "Expense"],
                ["income", "Income"],
                ["all", "All flows"],
              ] as const).map(([val, label]) => (
                <Chip
                  key={val}
                  label={label}
                  active={direction === val}
                  dimmed={!!smart.direction}
                  onPress={() => pickDirection(val)}
                />
              ))}
            </FilterRow>

            <FilterRow label="Status">
              {([
                ["false", "Active"],
                ["true", "Settled"],
                ["all", "All"],
              ] as const).map(([val, label]) => (
                <Chip
                  key={val}
                  label={label}
                  active={settled === val}
                  onPress={() => setSettled(val)}
                />
              ))}
            </FilterRow>

            <FilterRow label="Whose">
              <Chip label="Everyone" active={!mine} onPress={() => setMine(false)} />
              <Chip label="Only mine" active={mine} onPress={() => setMine((m) => !m)} />
            </FilterRow>

            <View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={styles.filterLabel}>Category</Text>
                {smart.category ? <FromSearch /> : null}
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}
                style={{ marginHorizontal: -14, marginTop: 8 }}
              >
                <Chip
                  label="All categories"
                  active={category === ""}
                  dimmed={!!smart.category}
                  onPress={() => pickCategory("")}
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
                ).map((c, i) => (
                  <Chip
                    key={`${c}-${i}`}
                    label={c}
                    icon={categoryIcon(c)}
                    active={category === c}
                    dimmed={!!smart.category}
                    onPress={() => pickCategory(c)}
                  />
                ))}
              </ScrollView>
            </View>
          </Glass>
        </Animated.View>
      )}
    </View>
  );

  const flowSign = direction === "income" ? "+" : "";

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 pb-2 pt-2">
        <Text
          accessibilityRole="header"
          style={{ color: theme.ink.primary, fontSize: 22, fontWeight: "800" }}
        >
          Expenses
        </Text>
        <Tap
          onPress={handleExportCsv}
          disabled={exporting || total === 0}
          accessibilityRole="button"
          accessibilityLabel="Export as CSV"
          accessibilityState={{ disabled: exporting || total === 0, busy: exporting }}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          style={({ pressed }) => ({
            minHeight: 32,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingHorizontal: 14,
            borderRadius: theme.radius.pill,
            borderWidth: 1,
            borderColor: theme.glass.stroke,
            backgroundColor: theme.glass.fill,
            opacity: exporting || total === 0 ? 0.4 : pressed ? 0.6 : 1,
          })}
        >
          {exporting ? null : <Download size={13} color={theme.ink.secondary} strokeWidth={2.5} />}
          <Text style={{ color: theme.ink.secondary, fontSize: 12, fontWeight: "700" }}>
            {exporting ? "Exporting…" : "CSV"}
          </Text>
        </Tap>
      </View>

      <SectionList<Expense, DaySection<Expense>>
        sections={sections}
        keyExtractor={(e) => e._id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 132 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent.violet}
          />
        }
        ListHeaderComponent={listHeader}
        renderSectionHeader={({ section }) => (
          <DayHeader
            title={section.title}
            count={section.data.length}
            total={section.total}
            sign={direction === "all" ? (section.total >= 0 ? "+" : "") : flowSign}
            tone={
              direction === "income" || (direction === "all" && section.total > 0)
                ? theme.money.owed
                : theme.ink.secondary
            }
            base={base}
            flow={direction}
          />
        )}
        renderItem={({ item, index }) => (
          <Animated.View entering={FadeInDown.duration(280).delay(Math.min(index, 8) * 30)}>
            <ExpenseRow
              expense={item}
              base={base}
              userId={user?.userId}
              locked={isLocked(item)}
              leftActions={
                canRepeat(item)
                  ? [{ label: "Repeat", icon: Repeat, color: theme.accent.indigo, onPress: () => handleRepeat(item) }]
                  : undefined
              }
              rightActions={
                isLocked(item)
                  ? undefined
                  : [
                      { label: "Edit", icon: Pencil, color: "#3b82f6", onPress: () => handleEdit(item) },
                      { label: "Delete", icon: Trash2, color: theme.money.owe, onPress: () => handleDelete(item) },
                    ]
              }
              onPress={() => (isLocked(item) ? openMenu(item) : handleEdit(item))}
              onLongPress={() => openMenu(item)}
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          !loaded || loading ? (
            <SkeletonList rows={6} />
          ) : hasFilters ? (
            <Glass radius={theme.radius.lg}>
              <EmptyState
                icon={Search}
                title="Nothing matches"
                text="Try a different search, range or filter."
                action={{ label: "Clear filters", onPress: clearFilters }}
                compact
              />
            </Glass>
          ) : (
            <Glass radius={theme.radius.lg}>
              <EmptyState
                icon={ReceiptText}
                title="No expenses yet"
                text="Add one and it shows up here, grouped by day. Settled entries live under Filters › Status."
                action={{ label: "Add your first expense", onPress: () => router.push("/add-expense") }}
                tone={theme.accent.cyan}
              />
            </Glass>
          )
        }
        ListFooterComponent={
          total > PAGE_SIZE ? (
            <Glass radius={theme.radius.md} style={{ marginTop: 8 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 8,
                  paddingVertical: 6,
                }}
              >
                <PageBtn
                  label="Prev"
                  leading={ChevronLeft}
                  accessibilityLabel="Previous page"
                  disabled={page <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                />
                <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>
                  Page {page} of {totalPages}
                </Text>
                <PageBtn
                  label="Next"
                  trailing={ChevronRight}
                  accessibilityLabel="Next page"
                  disabled={page >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                />
              </View>
            </Glass>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

/**
 * Marks a filter group the search box is currently speaking for: "from
 * search", or "Dates from search" where there is no label beside it.
 */
function FromSearch({ what }: { what?: string }) {
  const theme = useTheme();
  return (
    <View style={{ justifyContent: "center" }}>
      <Text style={{ color: theme.accent.violet, fontSize: 11, fontWeight: "600" }}>
        {what ? `${what} from search` : "from search"}
      </Text>
    </View>
  );
}

function FilterRow({
  label,
  fromSearch = false,
  children,
}: {
  label: string;
  /** The search box named this filter, so it wins while those words are there. */
  fromSearch?: boolean;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={styles.filterLabel}>{label}</Text>
        {fromSearch ? <FromSearch /> : null}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>{children}</View>
    </View>
  );
}

/** One thing smart search understood. Tapping it takes those words back out. */
function SearchChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const theme = useTheme();
  return (
    <Tap
      onPress={() => {
        haptic.select();
        onRemove();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, from your search`}
      accessibilityHint="Removes it from the search"
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        minHeight: 30,
        maxWidth: "100%",
        paddingLeft: 12,
        paddingRight: 8,
        borderRadius: theme.radius.pill,
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: "rgba(139,124,255,0.6)",
        backgroundColor: "rgba(139,124,255,0.2)",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 12, fontWeight: "700" }}
      >
        {label}
      </Text>
      <X size={13} color={theme.ink.secondary} strokeWidth={2.5} />
    </Tap>
  );
}

function Chip({
  label,
  icon,
  active,
  dimmed = false,
  expanded,
  onPress,
}: {
  label: string;
  icon?: LucideIcon;
  active: boolean;
  /**
   * The search box is speaking for this chip's group. It still works:
   * picking it takes the words back out of the search.
   */
  dimmed?: boolean;
  expanded?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Tap
      onPress={() => {
        haptic.select();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={dimmed ? "Set by your search. Choosing this replaces it." : undefined}
      accessibilityState={expanded === undefined ? { selected: active } : { expanded }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 34,
        paddingHorizontal: 13,
        borderRadius: theme.radius.pill,
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: active ? "rgba(139,124,255,0.6)" : theme.glass.stroke,
        backgroundColor: active ? "rgba(139,124,255,0.2)" : theme.glass.fill,
        opacity: pressed ? 0.7 : dimmed ? 0.45 : 1,
      })}
    >
      {icon
        ? (() => {
            const Icon = icon;
            return <Icon size={14} color={active ? theme.ink.primary : theme.ink.secondary} />;
          })()
        : null}
      <Text
        style={{
          color: active ? theme.ink.primary : theme.ink.secondary,
          fontSize: 12,
          fontWeight: active ? "700" : "600",
        }}
      >
        {label}
      </Text>
    </Tap>
  );
}

function PageBtn({
  label,
  leading: Leading,
  trailing: Trailing,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  /** Decorative Lucide icons either side of the label, e.g. chevrons. */
  leading?: LucideIcon;
  trailing?: LucideIcon;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Tap
      onPress={() => {
        haptic.select();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => ({
        minHeight: 44,
        minWidth: 72,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 2,
        borderRadius: theme.radius.pill,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      {Leading ? <Leading size={16} color={theme.ink.primary} strokeWidth={2.25} /> : null}
      <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>{label}</Text>
      {Trailing ? <Trailing size={16} color={theme.ink.primary} strokeWidth={2.25} /> : null}
    </Tap>
  );
}

/** Sticky day header: "Today" on the left, the day's total on the right. */
function DayHeader({
  title,
  count,
  total,
  sign,
  tone,
  base,
  flow,
}: {
  title: string;
  count: number;
  total: number;
  sign: string;
  tone: string;
  base: string;
  flow: DirectionFilter;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  const what = flow === "income" ? "received" : flow === "all" ? "net" : "spent";
  const amount = `${sign}${formatMoney(total, base)}`;
  // A dark wash under dark-scheme ink; in light mode the pill is white frost,
  // so the near-black date and total stay readable.
  const pillTint = theme.scheme === "light" ? theme.glass.fillStrong : "rgba(8,9,20,0.55)";
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${title}, ${what} ${amount}, ${count} ${count === 1 ? "entry" : "entries"}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingTop: 10,
        paddingBottom: 8,
      }}
    >
      <Glass native radius={theme.radius.pill} tint={pillTint} style={styles.dayPill}>
        <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "700" }}>{title}</Text>
      </Glass>
      <Glass native radius={theme.radius.pill} tint={pillTint} style={styles.dayPill}>
        <Text style={{ color: tone, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
          {amount}
        </Text>
      </Glass>
    </View>
  );
}

function ExpenseRow({
  expense: e,
  base,
  userId,
  locked,
  leftActions,
  rightActions,
  onPress,
  onLongPress,
}: {
  expense: Expense;
  base: string;
  userId?: string;
  locked: boolean;
  leftActions?: SwipeAction[];
  rightActions?: SwipeAction[];
  onPress: () => void;
  onLongPress: () => void;
}) {
  const theme = useTheme();
  const income = e.direction === "income";
  const splitNames =
    e.splitAmong && e.splitAmong.length > 0
      ? e.splitAmong.map((m) => m.name).join(", ")
      : null;

  // What this row cost me. Splits are stored in the entry currency, so scale
  // by the same base/entry ratio the headline amount uses. Personal entries
  // are wholly mine and need no "share" line at all.
  const myShare = (() => {
    if (e.type !== "group" || income || !userId) return null;
    const part = e.splits?.find((sp) => sp.memberId === userId);
    if (!part) return 0;
    const ratio = e.amount > 0 ? (e.amountBase ?? e.amount) / e.amount : 1;
    return part.amount * ratio;
  })();

  const amountText = `${income ? "+" : ""}${formatMoney(baseAmount(e), base)}`;
  const foreign = e.currency && e.currency !== base;
  const payer = userId && e.paidBy.id === userId ? "You" : e.paidBy.name;
  const tag = income ? "Income" : e.type === "group" ? "Group" : null;

  const a11y = [
    e.description,
    income ? `received ${amountText}` : amountText,
    e.category,
    `paid by ${payer}`,
    tag,
    myShare !== null ? (myShare > 0 ? `your share ${formatMoney(myShare, base)}` : "not your share") : null,
    splitNames ? `split with ${splitNames}` : null,
    locked && e.settledAt ? `settled ${formatDay(e.settledAt)}, locked` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <SwipeRow
      accessibilityLabel={a11y}
      accessibilityHint={locked ? "Settled entries can't be edited" : "Opens the editor"}
      onPress={onPress}
      leftActions={leftActions}
      rightActions={rightActions}
      style={{ marginBottom: 8 }}
    >
      <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350}>
        {({ pressed }) => (
          <Glass
            radius={theme.radius.md}
            tint={pressed ? "rgba(255,255,255,0.05)" : undefined}
            style={{ paddingHorizontal: 12, paddingVertical: 12 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <CategoryBadge category={e.category} size="md" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                  {e.description}
                </Text>
                <Text numberOfLines={1} style={{ marginTop: 2, color: theme.ink.secondary, fontSize: 12 }}>
                  {e.category} · {payer}
                </Text>
                {splitNames ? (
                  <Text numberOfLines={1} style={{ marginTop: 1, color: theme.ink.muted, fontSize: 12 }}>
                    Split: {splitNames}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: "flex-end", maxWidth: "42%" }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: income ? theme.money.owed : theme.ink.primary,
                    fontSize: 15,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {amountText}
                </Text>
                {foreign ? (
                  <Text style={{ color: theme.ink.muted, fontSize: 11 }}>
                    {currencySymbol(e.currency!)}
                    {e.amount.toFixed(2)} {e.currency}
                  </Text>
                ) : null}
                {myShare !== null ? (
                  <Text
                    style={{
                      marginTop: 1,
                      fontSize: 12,
                      fontWeight: "600",
                      color: myShare > 0 ? theme.money.owed : theme.ink.muted,
                    }}
                  >
                    {myShare > 0 ? `${formatMoney(myShare, base)} mine` : "not yours"}
                  </Text>
                ) : null}
                <View style={{ flexDirection: "row", gap: 4, marginTop: 4 }}>
                  {tag ? (
                    <View
                      style={{
                        borderRadius: theme.radius.pill,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        backgroundColor: income ? "rgba(92,242,181,0.14)" : "rgba(139,124,255,0.18)",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: "700",
                          letterSpacing: 0.4,
                          textTransform: "uppercase",
                          color: income ? theme.money.owed : "#c4bcff",
                        }}
                      >
                        {tag}
                      </Text>
                    </View>
                  ) : null}
                  {locked ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                      <Lock size={10} color={theme.ink.muted} strokeWidth={2.5} />
                      <Text style={{ fontSize: 11, color: theme.ink.muted }}>Settled</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          </Glass>
        )}
      </Pressable>
    </SwipeRow>
  );
}

// Built once per appearance; components pick theirs with STYLES[theme.scheme].
const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    eyebrow: {
      color: theme.ink.secondary,
      fontSize: 12,
      fontWeight: "700",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    divided: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.glass.stroke,
    },
    filterLabel: {
      color: theme.ink.secondary,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    dayPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
  });
const STYLES = { dark: makeStyles(darkTheme), light: makeStyles(lightTheme) } as const;
