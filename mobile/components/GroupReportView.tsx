import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../lib/auth";
import { localISODate } from "../lib/dates";
import { CATEGORIES, type Summary } from "../lib/types";
import { exportGroupReportPdf } from "../lib/pdf";
import { ReportBody } from "./ReportBody";
import { Chip, DateField, quickRangeToDates } from "./reportControls";
import { getBaseCurrency } from "../lib/prefs";
import { EmptyState } from "./EmptyState";
import { ChartColumn } from "../lib/icons";
import { SkeletonCard } from "./Skeleton";

import { Glass } from "./glass";
type Show = "false" | "true" | "all";
type QuickRange =
  | "all"
  | "this-month"
  | "last-30"
  | "last-90"
  | "this-year"
  | "custom";

const SHOWS: { id: Show; label: string; sub: string }[] = [
  { id: "false", label: "Unsettled", sub: "Active only" },
  { id: "true", label: "Settled", sub: "Past settled" },
  { id: "all", label: "All", sub: "Everything" },
];

const QUICK: { id: QuickRange; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "this-month", label: "This month" },
  { id: "last-30", label: "Last 30d" },
  { id: "last-90", label: "Last 90d" },
  { id: "this-year", label: "This year" },
];

export function GroupReportView({
  groupId,
  groupName,
}: {
  groupId: string;
  groupName: string;
}) {
  const { user, authFetch } = useAuth();
  const [show, setShow] = useState<Show>("all");
  const [quickRange, setQuickRange] = useState<QuickRange>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  // Same two filters the Expenses tab offers: narrow to entries I carry a
  // share of, and to a single category.
  const [mine, setMine] = useState(false);
  const [category, setCategory] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  // Summary amounts come back in the viewer's base currency; without this the
  // group report rendered everything as INR for non-INR users.
  const [baseCurrency, setBaseCurrency] = useState("INR");
  const currencyFromServer = useRef(false);

  useFocusEffect(
    useCallback(() => {
      // Only a fallback until the summary names the group's currency.
      getBaseCurrency(authFetch).then((c) => {
        if (!currencyFromServer.current) setBaseCurrency(c);
      });
    }, [authFetch])
  );

  const fetchSummary = useCallback(async () => {
    const params = new URLSearchParams({ groupId, settled: show });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (mine) params.set("mine", "true");
    if (category) params.set("category", category);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/reports/summary?${params}`
      );
      if (!res.ok) return; // keep last good state (401/500 body is not a Summary)
      const data = (await res.json()) as Summary & { currency?: string };
      if (typeof data?.totalAmount === "number") setSummary(data);
      // A group's report is in the group's currency, which the server names.
      if (typeof data?.currency === "string") {
        currencyFromServer.current = true;
        setBaseCurrency(data.currency);
      }
    } catch {
      // keep last good state
    }
  }, [groupId, show, dateFrom, dateTo, mine, category, authFetch]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchSummary().finally(() => setLoading(false));
    }, [fetchSummary])
  );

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

  async function handleExport() {
    setExporting(true);
    try {
      if (!summary) return;
      await exportGroupReportPdf({
        summary,
        authFetch,
        groupId,
        groupName,
        userName: user?.name,
        baseCurrency,
        filters: {
          settled: show,
          category,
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

  return (
    <View className="gap-4">
      {/* Filters card */}
      <Glass className="gap-4 p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-[13px] uppercase tracking-wider text-zinc-500">
            Filters
          </Text>
          {summary && summary.totalCount > 0 && (
            <Pressable
              onPress={handleExport}
              disabled={exporting}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Export report as PDF"
              className="rounded-full border border-brand-500/50 bg-brand-500/10 px-3.5 py-2"
            >
              <Text className="text-xs font-semibold text-brand-400">
                {exporting ? "Exporting…" : "Export PDF"}
              </Text>
            </Pressable>
          )}
        </View>

        <View className="gap-2">
          <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
            Show
          </Text>
          <View className="flex-row gap-2">
            {SHOWS.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setShow(s.id)}
                className={`flex-1 rounded-xl border px-2 py-2 ${
                  show === s.id
                    ? "border-brand-500/60 bg-brand-500/10"
                    : "border-white/10 bg-zinc-900/40"
                }`}
              >
                <Text
                  className={`text-xs font-semibold ${
                    show === s.id ? "text-brand-300" : "text-zinc-300"
                  }`}
                >
                  {s.label}
                </Text>
                <Text className="mt-0.5 text-[11px] text-zinc-500">{s.sub}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
            Whose
          </Text>
          <View className="flex-row gap-2">
            <Chip label="Everyone" active={!mine} onPress={() => setMine(false)} />
            <Chip label="Only mine" active={mine} onPress={() => setMine(true)} />
          </View>
        </View>

        <View className="gap-2">
          <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
            Category
          </Text>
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
            {CATEGORIES.map((c) => (
              <Chip
                key={c}
                label={c}
                active={category === c}
                onPress={() => setCategory(c)}
              />
            ))}
          </ScrollView>
        </View>

        <View className="gap-2">
          <Text className="text-[12px] uppercase tracking-wider text-zinc-500">
            Time range
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {QUICK.map((q) => (
              <Chip
                key={q.id}
                label={q.label}
                active={quickRange === q.id}
                onPress={() => applyQuick(q.id)}
              />
            ))}
          </View>
        </View>

        <View className="flex-row gap-3">
          <DateField label="From" value={dateFrom} onPress={() => setPicker("from")} />
          <DateField label="To" value={dateTo} onPress={() => setPicker("to")} />
        </View>
      </Glass>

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
        <View style={{ gap: 12 }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={4} />
        </View>
      ) : !summary || summary.totalCount === 0 ? (
        <Glass>
          <EmptyState
            compact
            icon={ChartColumn}
            title="No data for this filter"
            text="Try a wider time range, another category or Everyone."
          />
        </Glass>
      ) : (
        <ReportBody summary={summary} baseCurrency={baseCurrency} />
      )}
    </View>
  );
}
