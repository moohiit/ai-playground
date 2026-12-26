import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/auth";
import type { MyBalances, Summary } from "../../lib/types";
import { Donut } from "../../components/Donut";
import { AppBackground } from "../../components/ui";
import { categoryColor, personalVsGroupSlices } from "../../lib/colors";
import { formatMoney } from "../../lib/currency";
import { formatDay, localISODate } from "../../lib/dates";
import { headlineMoney } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { getBaseCurrency } from "../../lib/prefs";

import { Glass, GlassSegmented } from "../../components/glass";
import { Avatar } from "../../components/Avatar";
import { CategoryBadge } from "../../components/CategoryBadge";
import { EmptyState } from "../../components/EmptyState";
import { SkeletonCard, SkeletonList } from "../../components/Skeleton";
import { HomeHero } from "../../components/home/HomeHero";
import {
  InsightCarousel,
  insightCards,
  type Insights,
  type Subscription,
} from "../../components/home/InsightCarousel";
import { ForecastCard, type Forecast } from "../../components/home/ForecastCard";
import { NetFlowCard } from "../../components/home/NetFlowCard";
import { CheckinCard } from "../../components/home/CheckinCard";
import { theme, useTheme } from "../../lib/theme";
import { ArrowRight, WifiOff } from "../../lib/icons";

import { Tap } from "../../components/Tap";
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// My-share as a share of the overall figure — "—" when there is nothing spent.
const sharePct = (mine: number, total: number) =>
  total > 0 ? `${Math.round((mine / total) * 100)}%` : "—";

// Scope switcher for the breakdown below the hero. "Active" (unsettled) is the
// default view; "All time" is everything; "Settled" is what's already been settled.
const VIEW_TABS = [
  { id: "active", label: "Active" },
  { id: "all", label: "All time" },
  { id: "settled", label: "Settled" },
] as const;
type ViewId = (typeof VIEW_TABS)[number]["id"];
const SCOPE_LABEL: Record<ViewId, string> = {
  active: "Active spend",
  all: "All-time spend",
  settled: "Settled spend",
};

function greeting(d = new Date()) {
  const h = d.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

export default function Dashboard() {
  const theme = useTheme();
  const { user, authFetch, logout } = useAuth();
  const router = useRouter();

  const [summary, setSummary] = useState<Summary | null>(null);
  const [activeSummary, setActiveSummary] = useState<Summary | null>(null);
  const [settledSummary, setSettledSummary] = useState<Summary | null>(null);
  const [view, setView] = useState<ViewId>("active");
  const [personalActive, setPersonalActive] = useState<Summary | null>(null);
  const [groupActive, setGroupActive] = useState<Summary | null>(null);
  const [lastPersonalSettle, setLastPersonalSettle] = useState<string | null>(null);
  const [owed, setOwed] = useState<MyBalances | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [settling, setSettling] = useState(false);
  // The user's base currency — every dashboard number is a base-currency
  // amount (getSummary aggregates on amountBase), so hardcoding ₹ showed
  // rupees to USD/EUR-base users.
  const [base, setBase] = useState("INR");
  const fmt = (n: number) => formatMoney(n, base);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [trackingKey, setTrackingKey] = useState<string | null>(null);

  const fetchPrefs = useCallback(() => {
    getBaseCurrency(authFetch).then(setBase);
  }, [authFetch]);

  const fetchForecast = useCallback(() => {
    return authFetch(`/api/projects/expense-tracker/forecast?today=${localISODate()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.projectedTotal === "number") setForecast(d);
      })
      .catch(() => {});
  }, [authFetch]);

  const fetchInsights = useCallback(() => {
    return authFetch("/api/projects/expense-tracker/insights")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        // Never store an error payload — the render assumes these arrays exist.
        if (d && Array.isArray(d.subscriptions) && Array.isArray(d.anomalies))
          setInsights(d);
      })
      .catch(() => {});
  }, [authFetch]);

  async function trackSubscription(s: Subscription) {
    setTrackingKey(s.key);
    try {
      const res = await authFetch("/api/projects/expense-tracker/recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Anomaly/subscription amounts come from getInsights in the user's
          // base currency — a hardcoded "INR" here created wrong-currency
          // rules for non-INR users.
          amount: s.amount, currency: base, category: s.category, description: s.description,
          direction: "expense", cadence: s.cadence, startDate: s.nextDate, autoPost: false,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        haptic.warning();
        showAlert("Error", data.error ?? "Couldn't track this subscription");
        return;
      }
      haptic.success();
      fetchInsights();
    } catch {
      haptic.warning();
      showAlert("Error", "Network error — subscription not tracked.");
    } finally {
      setTrackingKey(null);
    }
  }

  const fetchSummary = useCallback(async () => {
    try {
      // One request for all five summary variants and the settle history —
      // this screen used to open with six round trips.
      const res = await authFetch("/api/projects/expense-tracker/reports/dashboard");
      if (!res.ok) return; // keep the last good state
      const data = await res.json().catch(() => null);
      // Only store payloads that look like a Summary — a 401/500 body parsed
      // here used to crash the render (`undefined.toFixed`). On failure we
      // keep the last good state instead.
      const asSummary = (d: unknown): Summary | null =>
        d && typeof (d as Summary).totalAmount === "number"
          ? (d as Summary)
          : null;
      const all = asSummary(data?.all);
      const act = asSummary(data?.active);
      const set = asSummary(data?.settled);
      const pAct = asSummary(data?.personalActive);
      const gAct = asSummary(data?.groupActive);
      if (all) setSummary(all);
      if (act) setActiveSummary(act);
      if (set) setSettledSummary(set);
      if (pAct) setPersonalActive(pAct);
      if (gAct) setGroupActive(gAct);
      setLastPersonalSettle(data?.lastPersonalSettle ?? null);

      const owedRes = await authFetch(
        "/api/projects/expense-tracker/reports/my-balances"
      );
      if (owedRes.ok) {
        const b = await owedRes.json().catch(() => null);
        if (b && typeof b.net === "number") setOwed(b);
      }
    } catch {
      // keep last good state
    }
  }, [authFetch]);

  function handleSettlePersonal() {
    // settlePersonal sweeps every active personal row, income included, while
    // summary.totalCount counts spending only — the confirmation used to
    // promise fewer entries than it settled.
    const count =
      (personalActive?.totalCount ?? 0) + (personalActive?.incomeCount ?? 0);
    if (count === 0) return;
    showAlert(
      "Settle personal expenses",
      `Mark all ${count} active personal ${count === 1 ? "entry" : "entries"} as settled? Income entries are included. They move to settled history.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Settle",
          onPress: async () => {
            setSettling(true);
            try {
              const res = await authFetch(
                "/api/projects/expense-tracker/personal/settle",
                { method: "POST" }
              );
              const data = await res.json();
              if (!res.ok) throw new Error(data.error ?? "Settle failed");
              haptic.success();
              showAlert("Settled", `Cleared ${data.expenseCount} personal expenses.`);
              await fetchSummary();
            } catch (err) {
              showAlert("Error", err instanceof Error ? err.message : "Failed");
            } finally {
              setSettling(false);
            }
          },
        },
      ]
    );
  }

  const loadAll = useCallback(() => {
    fetchPrefs();
    return Promise.all([fetchSummary(), fetchForecast(), fetchInsights()]);
  }, [fetchSummary, fetchForecast, fetchInsights, fetchPrefs]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchPrefs();
      fetchForecast();
      fetchInsights();
      fetchSummary().finally(() => setLoading(false));
    }, [fetchSummary, fetchForecast, fetchInsights, fetchPrefs])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }, [loadAll]);

  const retry = () => {
    setLoading(true);
    loadAll().finally(() => setLoading(false));
  };

  // The breakdown reflects the selected scope tab. Falls back to the
  // all-time summary until the scoped fetch resolves.
  const cur =
    (view === "active" ? activeSummary : view === "settled" ? settledSummary : summary) ??
    summary;

  // "This month" for the hero: my share of everything dated this month,
  // settled or not, from the all-time summary's byMonth series.
  const now = new Date();
  const monthRow = summary?.byMonth?.find(
    (m) => m.year === now.getFullYear() && m.month === now.getMonth() + 1
  );
  const monthMine = monthRow?.myShare ?? monthRow?.total ?? forecast?.monthToDate ?? 0;

  // All-time group my-share: getSummary's myShare is personal-in-full plus my
  // split of every group entry, so subtracting personalTotal leaves the group part.
  const groupAllTimeMine = Math.max(0, (summary?.myShare ?? 0) - (summary?.personalTotal ?? 0));

  const topCats = cur?.byCategory?.slice(0, 5) ?? [];
  const maxCat = topCats[0]?.total ?? 0;
  // Group spend is split into the part that is mine and the part other members
  // carry, so the donut answers "how much of this was actually me?".
  const pvg = cur ? personalVsGroupSlices(cur) : [];

  const cards = insightCards(insights, forecast != null && forecast.overallBudget == null);
  const showForecast =
    forecast != null && (forecast.projectedTotal > 0 || forecast.monthToDate > 0);
  const firstName = user?.name?.split(/\s+/)[0] ?? "";

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 pb-2 pt-2">
        <View className="flex-1 flex-row items-center gap-3">
          {user ? <Avatar name={user.name} seed={user.userId} size="md" decorative /> : null}
          <View className="flex-1">
            <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>{greeting(now)}</Text>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={{ color: theme.ink.primary, fontSize: 22, fontWeight: "800" }}
            >
              {firstName || "Home"}
            </Text>
          </View>
        </View>
        <Tap
          onPress={logout}
          accessibilityRole="button"
          accessibilityLabel="Log out"
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          style={({ pressed }) => ({
            minHeight: 32,
            justifyContent: "center",
            paddingHorizontal: 14,
            borderRadius: theme.radius.pill,
            borderWidth: 1,
            borderColor: theme.glass.stroke,
            backgroundColor: theme.glass.fill,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={{ color: theme.ink.secondary, fontSize: 12, fontWeight: "600" }}>Log out</Text>
        </Tap>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 8, paddingBottom: 132, gap: 16 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.violet} />
        }
      >
        {loading && !summary ? (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={1} />
            <SkeletonList rows={4} header={false} />
          </>
        ) : !summary ? (
          <Glass>
            <EmptyState
              icon={WifiOff}
              title="Couldn’t load your dashboard"
              text="Check your connection and give it another go."
              action={{ label: "Try again", onPress: retry }}
              compact
            />
          </Glass>
        ) : (
          <>
            <Animated.View entering={FadeInDown.duration(400)}>
              <HomeHero
                base={base}
                spent={monthMine}
                budget={forecast?.overallBudget ?? null}
                budgetSpent={forecast?.monthToDate ?? null}
                owed={owed}
                onOpenGroups={() => router.push("/groups")}
                onOpenBudgets={() => router.push("/budgets")}
              />
            </Animated.View>

            {/* Last week's AI check-in: fetches by itself, absent until it has one. */}
            <CheckinCard />

            {cards.length > 0 && (
              <Animated.View entering={FadeInDown.duration(400).delay(60)}>
                <InsightCarousel
                  cards={cards}
                  base={base}
                  monthSpent={forecast?.monthToDate ?? 0}
                  trackingKey={trackingKey}
                  onTrack={trackSubscription}
                  onOpenBudgets={() => router.push("/budgets")}
                />
              </Animated.View>
            )}

            {showForecast && (
              <Animated.View entering={FadeInDown.duration(400).delay(100)}>
                <ForecastCard forecast={forecast!} base={base} />
              </Animated.View>
            )}

            {/* Breakdown by scope */}
            <Animated.View entering={FadeInDown.duration(400).delay(140)} style={{ gap: 12, marginTop: 6 }}>
              <Text
                accessibilityRole="header"
                style={{ marginLeft: 4, color: theme.ink.primary, fontSize: 17, fontWeight: "700" }}
              >
                Breakdown
              </Text>
              <GlassSegmented options={VIEW_TABS} value={view} onChange={setView} />

              <Glass className="p-4">
                <Text className="text-[12px] uppercase tracking-wider" style={{ color: theme.ink.secondary }}>
                  {SCOPE_LABEL[view]} · my share
                </Text>
                {/* What this scope actually cost *me* (personal entries in full
                    + only my split of every group entry). Overall — the same
                    entries including every other member's share — sits beside
                    it so both numbers stay comparable. */}
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    marginTop: 2,
                    color: theme.money.owed,
                    fontSize: 26,
                    fontWeight: "800",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {headlineMoney(cur!.myShare, base)}
                </Text>
                <Text className="mt-0.5 text-xs" style={{ color: theme.ink.secondary }}>
                  {cur!.totalCount} entries · {cur!.daysCovered} days
                  {view === "settled" && lastPersonalSettle
                    ? ` · last ${shortDate(lastPersonalSettle)}`
                    : ""}
                </Text>
                <View className="mt-3 flex-row gap-3 border-t border-white/10 pt-3">
                  <View className="flex-1">
                    <Text className="text-[11px] uppercase tracking-wider text-zinc-400">
                      Overall
                    </Text>
                    <Text className="mt-0.5 text-base font-bold text-indigo-300">
                      {fmt(cur!.totalAmount)}
                    </Text>
                    <Text className="text-[11px] text-zinc-400">incl. all members</Text>
                  </View>
                  <View className="flex-1">
                    <Text className="text-[11px] uppercase tracking-wider text-zinc-400">
                      Your share
                    </Text>
                    <Text className="mt-0.5 text-base font-bold text-emerald-300">
                      {sharePct(cur!.myShare, cur!.totalAmount)}
                    </Text>
                    <Text className="text-[11px] text-zinc-400">of overall</Text>
                  </View>
                </View>
              </Glass>
            </Animated.View>

            {/* Only with income in this scope: otherwise "net" is just spend with a minus sign. */}
            {cur!.incomeAmount > 0 && (
              <Animated.View entering={FadeInDown.duration(400).delay(160)}>
                <NetFlowCard
                  income={cur!.incomeAmount}
                  spent={cur!.totalAmount}
                  net={cur!.netAmount}
                  base={base}
                />
              </Animated.View>
            )}

            {/* Stat tiles */}
            <Animated.View
              entering={FadeInDown.duration(400).delay(160)}
              style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
            >
              <Stat
                label="Others’ share"
                value={fmt(Math.max(0, cur!.totalAmount - cur!.myShare))}
              />
              <Stat label="Paid by me" value={fmt(cur!.paidByMe)} />
              <Stat
                label="Avg / day"
                value={fmt(cur!.averagePerDay)}
                mine={fmt(cur!.myAveragePerDay ?? 0)}
              />
              <Stat
                label="Avg / entry"
                value={fmt(cur!.averagePerTransaction)}
                mine={fmt(cur!.myAveragePerTransaction ?? 0)}
              />
            </Animated.View>

            {/* Active vs Total breakdown */}
            <Panel title="Active vs total">
              <Legend />

              <View>
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm font-semibold text-zinc-100">
                    Personal <Text className="text-[12px] font-normal text-zinc-400">· all yours</Text>
                  </Text>
                  {(personalActive?.totalCount ?? 0) > 0 && (
                    <Pressable
                      onPress={handleSettlePersonal}
                      disabled={settling}
                      accessibilityRole="button"
                      accessibilityLabel="Settle personal expenses"
                      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5"
                    >
                      <Text className="text-[13px] font-semibold text-amber-300">
                        {settling ? "Settling…" : "Settle"}
                      </Text>
                    </Pressable>
                  )}
                </View>
                <View className="mt-1.5 flex-row gap-3">
                  <MiniStat
                    label="Active"
                    value={fmt(personalActive?.totalAmount ?? 0)}
                    hint={`${personalActive?.totalCount ?? 0} entries${
                      lastPersonalSettle ? ` · since ${shortDate(lastPersonalSettle)}` : ""
                    }`}
                  />
                  <MiniStat label="Total" value={fmt(summary.personalTotal)} />
                </View>
              </View>

              <View className="my-3 h-px bg-white/5" />

              <View>
                <Text className="text-sm font-semibold text-zinc-100">Group</Text>
                <View className="mt-1.5 flex-row gap-3">
                  <MiniStat
                    label="Active"
                    value={fmt(groupActive?.totalAmount ?? 0)}
                    mine={fmt(groupActive?.myShare ?? 0)}
                    hint={`${groupActive?.totalCount ?? 0} entries`}
                  />
                  <MiniStat
                    label="Total"
                    value={fmt(summary.groupTotal)}
                    mine={fmt(groupAllTimeMine)}
                  />
                </View>
              </View>

              <View className="my-3 h-px bg-white/5" />

              <View className="flex-row gap-3">
                <MiniStat
                  label="Active · all"
                  value={fmt(activeSummary?.totalAmount ?? 0)}
                  mine={fmt(activeSummary?.myShare ?? 0)}
                />
                <MiniStat
                  label="Total · all"
                  value={fmt(summary.totalAmount)}
                  mine={fmt(summary.myShare)}
                />
              </View>
            </Panel>

            {cur!.largest && (
              <Panel title="Largest expense">
                <View className="flex-row items-center gap-3">
                  <CategoryBadge category={cur!.largest.category} size="md" />
                  <View className="flex-1">
                    <Text className="font-medium text-zinc-100" numberOfLines={1}>
                      {cur!.largest.description}
                    </Text>
                    <Text className="mt-0.5 text-xs text-zinc-400">
                      {cur!.largest.category} · {formatDay(cur!.largest.date)}
                    </Text>
                  </View>
                  <Text className="font-semibold text-zinc-100">
                    {fmt(cur!.largest.amount)}
                  </Text>
                </View>
              </Panel>
            )}

            {/* Personal vs Group */}
            {pvg.length > 0 && (
              <Panel title="Personal vs Group">
                <View className="items-center gap-4">
                  <Donut data={pvg.map((d) => ({ value: d.value, color: d.color }))} size={150} />
                  {/* One row per slice — three labels no longer fit side by side
                      on a phone once the group slice is split. */}
                  <View className="w-full gap-2">
                    {pvg.map((d) => (
                      <View
                        key={d.label}
                        className="flex-row items-center justify-between gap-2"
                      >
                        <View className="flex-1 flex-row items-center gap-1.5">
                          <View
                            style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color }}
                          />
                          <Text className="text-xs text-zinc-400" numberOfLines={1}>
                            {d.label}
                          </Text>
                        </View>
                        <Text className="text-xs font-semibold text-zinc-200">
                          {fmt(d.value)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              </Panel>
            )}

            {/* Top categories */}
            {topCats.length > 0 && (
              <Panel title="Top categories">
                <View className="gap-3">
                  {topCats.map((c) => (
                    <View
                      key={c.category}
                      accessible
                      accessibilityLabel={`${c.category}, ${fmt(c.total)}`}
                      className="flex-row items-center gap-3"
                    >
                      <CategoryBadge category={c.category} size="sm" />
                      <View className="flex-1">
                        <View className="flex-row justify-between gap-2">
                          <Text className="flex-1 text-xs text-zinc-300" numberOfLines={1}>
                            {c.category}
                          </Text>
                          <Text className="text-xs text-zinc-300">{fmt(c.total)}</Text>
                        </View>
                        <View className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                          <View
                            className="h-full rounded-full"
                            style={{
                              width: `${maxCat > 0 ? (c.total / maxCat) * 100 : 0}%`,
                              backgroundColor: categoryColor(c.category),
                            }}
                          />
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
                <Pressable
                  onPress={() => router.push("/more/reports")}
                  accessibilityRole="link"
                  hitSlop={{ top: 12, bottom: 12 }}
                  className="mt-3 flex-row items-center gap-1 self-start"
                >
                  <Text className="text-xs font-medium text-brand-400">Full reports</Text>
                  <ArrowRight size={12} color={theme.scheme === "dark" ? "#818cf8" : "#4338ca"} strokeWidth={2.5} />
                </Pressable>
              </Panel>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const STAT_ACCENTS = ["#818cf8", "#34d399", "#fbbf24", "#f472b6"];

function Stat({
  label,
  value,
  mine,
}: {
  label: string;
  value: string;
  // The same figure restricted to the viewer's own share, shown beneath.
  mine?: string;
}) {
  // Deterministic accent per label so tiles get varied color without randomness.
  const accent =
    STAT_ACCENTS[
      Math.abs(label.split("").reduce((a, c) => a + c.charCodeAt(0), 0)) %
        STAT_ACCENTS.length
    ];
  return (
    <Glass className="min-w-[45%] flex-1 overflow-hidden p-4">
      <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: accent }} />
      <Text className="text-[12px] uppercase tracking-wider text-zinc-400">
        {label}
      </Text>
      <Text className="mt-1 text-lg font-bold text-zinc-50" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {mine !== undefined && (
        <View className="mt-1 flex-row items-center gap-1.5">
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: MINE_COLOR }} />
          <Text className="text-[13px] font-semibold" style={{ color: MINE_COLOR }}>
            {mine}
          </Text>
          <Text className="text-[11px] text-zinc-400">mine</Text>
        </View>
      )}
    </Glass>
  );
}

// Overall (indigo) vs my share (emerald) — the same two colours the Active vs
// total legend explains, so the pair reads the same way in every tile.
const MINE_COLOR = "#34d399";
const OVERALL_COLOR = "#818cf8";

function Legend() {
  return (
    <View className="mb-3 flex-row items-center gap-4">
      {[
        { label: "Overall", color: OVERALL_COLOR },
        { label: "My share", color: MINE_COLOR },
      ].map((l) => (
        <View key={l.label} className="flex-row items-center gap-1.5">
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: l.color }} />
          <Text className="text-[12px] text-zinc-400">{l.label}</Text>
        </View>
      ))}
    </View>
  );
}

function MiniStat({
  label,
  value,
  mine,
  hint,
}: {
  label: string;
  value: string;
  mine?: string;
  hint?: string;
}) {
  return (
    <View className="flex-1 rounded-xl border border-white/10 bg-zinc-950/40 p-3">
      <Text className="text-[12px] uppercase tracking-wider text-zinc-400">{label}</Text>
      <Text className="mt-0.5 text-base font-bold" style={{ color: OVERALL_COLOR }}>
        {value}
      </Text>
      {mine !== undefined && (
        <View className="mt-1 flex-row items-center gap-1.5">
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: MINE_COLOR }} />
          <Text className="text-[13px] font-semibold" style={{ color: MINE_COLOR }}>
            {mine}
          </Text>
          <Text className="text-[11px] text-zinc-400">mine</Text>
        </View>
      )}
      {hint && <Text className="mt-0.5 text-[12px] text-zinc-400">{hint}</Text>}
    </View>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.duration(400).delay(180)}>
      <Glass className="p-4">
        <Text accessibilityRole="header" className="mb-3 text-sm font-semibold text-zinc-100">
          {title}
        </Text>
        {children}
      </Glass>
    </Animated.View>
  );
}
