import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { localISODate } from "../../../lib/dates";
import { CATEGORIES, type Summary } from "../../../lib/types";
import { exportFullReportPdf } from "../../../lib/pdf";
import { AppBackground, Input } from "../../../components/ui";
import { ReportBody } from "../../../components/ReportBody";
import { getBaseCurrency } from "../../../lib/prefs";
import {
  Chip,
  DateField,
  quickRangeToDates,
  type QuickRange,
} from "../../../components/reportControls";

import { Glass, GlassSegmented } from "../../../components/glass";
import { EmptyState } from "../../../components/EmptyState";
import { SkeletonCard, SkeletonList } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import { headlineMoney } from "../../../lib/format";
import { haptic } from "../../../lib/haptics";
import { theme, useTheme } from "../../../lib/theme";
import { ChartColumn, ChevronDown, ChevronUp, FileText, Search, X } from "../../../lib/icons";
type Scope = "all" | "personal" | "group";
type Settled = "all" | "false" | "true";

const SETTLED: { id: Settled; label: string }[] = [
  { id: "all", label: "All" },
  { id: "false", label: "Active" },
  { id: "true", label: "Settled" },
];

const QUICK: { id: QuickRange; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "this-month", label: "This month" },
  { id: "last-30", label: "Last 30d" },
  { id: "last-90", label: "Last 90d" },
  { id: "this-year", label: "This year" },
];

export default function ReportsTab() {
  const theme = useTheme();
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const [scope, setScope] = useState<Scope>("all");
  const [quickRange, setQuickRange] = useState<QuickRange>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  // Everything the summary endpoint can filter on, so the report (and the PDF
  // built from it) can answer the same questions the Expenses tab can.
  const [settled, setSettled] = useState<Settled>("all");
  const [category, setCategory] = useState("");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [baseCurrency, setBaseCurrency] = useState("INR");
  // The everyday filters (search, date range) stay out; the rest fold away.
  const [moreFilters, setMoreFilters] = useState(false);

  // One place builds the query so the on-screen report and the exported PDF
  // can never drift apart.
  const filterParams = useCallback(() => {
    const params = new URLSearchParams({ settled, scope });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (category) params.set("category", category);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (mine) params.set("mine", "true");
    return params;
  }, [scope, settled, dateFrom, dateTo, category, debouncedSearch, mine]);

  const fetchSummary = useCallback(async () => {
    const params = filterParams();
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/reports/summary?${params}`
      );
      if (!res.ok) return; // keep last good state (401/500 body is not a Summary)
      const data = (await res.json()) as Summary;
      if (typeof data?.totalAmount === "number") setSummary(data);
    } catch {
      // keep last good state
    }
  }, [filterParams, authFetch]);

  // Fetch base currency once on mount
  const fetchPrefs = useCallback(async () => {
    try {
      setBaseCurrency(await getBaseCurrency(authFetch));
    } catch {
      // keep default INR
    }
  }, [authFetch]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchPrefs();
      fetchSummary().finally(() => setLoading(false));
    }, [fetchSummary, fetchPrefs])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchSummary();
    setRefreshing(false);
  }, [fetchSummary]);

  // Don't refetch the whole report on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Filters behind "More filters", counted so the fold says what it hides.
  const hiddenActive =
    (scope !== "all" ? 1 : 0) +
    (settled !== "all" ? 1 : 0) +
    (mine ? 1 : 0) +
    (category !== "" ? 1 : 0) +
    (dateFrom !== "" || dateTo !== "" ? 1 : 0);

  const hasFilters =
    scope !== "all" ||
    settled !== "all" ||
    category !== "" ||
    search !== "" ||
    mine ||
    quickRange !== "all" ||
    dateFrom !== "" ||
    dateTo !== "";

  function clearFilters() {
    setScope("all");
    setSettled("all");
    setCategory("");
    setSearch("");
    setMine(false);
    setQuickRange("all");
    setDateFrom("");
    setDateTo("");
  }

  function applyQuick(r: QuickRange) {
    setQuickRange(r);
    const { from, to } = quickRangeToDates(r);
    setDateFrom(from);
    setDateTo(to);
  }

  function onPickDate(_: unknown, date?: Date) {
    const which = picker;
    setPicker(null);
    if (!date || !which) return;
    const iso = localISODate(date);
    if (which === "from") setDateFrom(iso);
    else setDateTo(iso);
    setQuickRange("custom");
  }

  async function exportPdf() {
    if (!summary) return;
    setExporting(true);
    try {
      await exportFullReportPdf({
        summary,
        authFetch,
        userName: user?.name,
        baseCurrency,
        filters: {
          scope,
          settled,
          category,
          q: debouncedSearch,
          mine,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      });
    } catch {
      // share cancelled / unavailable
    } finally {
      setExporting(false);
    }
  }

  const rangeLabel = QUICK.find((q) => q.id === quickRange)?.label ?? "Custom range";

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Reports"
        subtitle={
          summary && summary.totalCount > 0
            ? `${headlineMoney(summary.totalAmount, baseCurrency)} · ${rangeLabel.toLowerCase()}`
            : "Charts, trends and PDF export"
        }
        onBack={() => router.back()}
        right={
          summary && summary.totalCount > 0 ? (
            <HeaderButton
              label={exporting ? "Preparing…" : "PDF"}
              icon={FileText}
              disabled={exporting}
              onPress={exportPdf}
              accessibilityLabel="Export this report as PDF"
            />
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 14 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />
        }
      >
        <Glass radius={theme.radius.pill} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 16, paddingRight: 6, minHeight: 46 }}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Search size={16} color={theme.ink.muted} strokeWidth={2.25} />
          </View>
          <Input
            value={search}
            onChangeText={setSearch}
            placeholder="Search description, items, category…"
            accessibilityLabel="Search expenses"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 py-2.5 text-[15px] text-zinc-200"
          />
          {search !== "" && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setSearch("")}
              style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
            >
              <X size={16} color={theme.ink.muted} strokeWidth={2.5} />
            </Pressable>
          )}
        </Glass>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
          {QUICK.map((q) => (
            <Chip key={q.id} label={q.label} active={quickRange === q.id} onPress={() => applyQuick(q.id)} />
          ))}
        </ScrollView>

        <SectionLabel
          action={
            hasFilters
              ? { label: "Clear all", onPress: clearFilters }
              : undefined
          }
        >
          Filters
        </SectionLabel>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: moreFilters }}
          accessibilityLabel={`More filters${hiddenActive > 0 ? `, ${hiddenActive} on` : ""}`}
          onPress={() => {
            haptic.select();
            setMoreFilters((v) => !v);
          }}
        >
          <Glass radius={theme.radius.md} style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>
              {moreFilters ? "Fewer filters" : "More filters"}
              {hiddenActive > 0 ? (
                <Text style={{ color: theme.accent.violet }}>{`  · ${hiddenActive} on`}</Text>
              ) : null}
            </Text>
            {moreFilters ? (
              <ChevronUp size={18} color={theme.ink.muted} strokeWidth={2.25} />
            ) : (
              <ChevronDown size={18} color={theme.ink.muted} strokeWidth={2.25} />
            )}
          </Glass>
        </Pressable>

        {moreFilters && (
          <View style={{ gap: 12 }}>
            <GlassSegmented
              options={[
                { id: "all", label: "All" },
                { id: "personal", label: "Personal" },
                { id: "group", label: "Group" },
              ]}
              value={scope}
              onChange={setScope}
            />
            <GlassSegmented options={SETTLED} value={settled} onChange={setSettled} />
            <GlassSegmented
              options={[
                { id: "everyone", label: "Everyone" },
                { id: "mine", label: "Only mine" },
              ]}
              value={mine ? "mine" : "everyone"}
              onChange={(id) => setMine(id === "mine")}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
            >
              <Chip
                label="All categories"
                active={category === ""}
                onPress={() => setCategory("")}
              />
              {CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  category={c}
                  active={category === c}
                  onPress={() => setCategory(c)}
                />
              ))}
            </ScrollView>

            <View style={{ flexDirection: "row", gap: 12 }}>
              <DateField label="From" value={dateFrom} onPress={() => setPicker("from")} />
              <DateField label="To" value={dateTo} onPress={() => setPicker("to")} />
            </View>
          </View>
        )}

        {picker && (
          <DateTimePicker
            value={
              picker === "from" && dateFrom
                ? new Date(dateFrom)
                : picker === "to" && dateTo
                ? new Date(dateTo)
                : new Date()
            }
            mode="date"
            onChange={onPickDate}
          />
        )}

        {loading && !summary ? (
          <>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <SkeletonCard lines={0} style={{ flex: 1 }} />
              <SkeletonCard lines={0} style={{ flex: 1 }} />
            </View>
            <SkeletonCard lines={3} />
            <SkeletonList rows={4} header={false} />
          </>
        ) : !summary || summary.totalCount === 0 ? (
          hasFilters ? (
            <EmptyState
              compact
              icon={Search}
              title="Nothing matches"
              text="Try a wider date range or fewer filters."
              action={{ label: "Clear filters", onPress: clearFilters }}
              tone={theme.accent.cyan}
            />
          ) : (
            <EmptyState
              icon={ChartColumn}
              title="No spending to chart yet"
              text="Add a few expenses and your charts, trends and top categories show up here."
              action={{ label: "Add an expense", onPress: () => router.push("/expenses" as never) }}
              tone={theme.accent.indigo}
            />
          )
        ) : (
          <ReportBody summary={summary} baseCurrency={baseCurrency} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
