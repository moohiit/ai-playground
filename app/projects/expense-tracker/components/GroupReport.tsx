"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { ChartColumn } from "lucide-react";
import { CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { ExportPdfButton } from "./ExportPdf";
import { formatMoney, currencySymbol } from "../../../../modules/expense-tracker/currencies";
import { getBaseCurrency } from "../prefs";
import type { Summary } from "../types";
import {
  Avatar,
  CategoryBadge,
  EmptyState,
  Skeleton,
  SkeletonCard,
  categoryIcon,
  headlineMoney,
} from "../ui";
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  ComposedChart,
  Line,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";



const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// getSummary returns every amount already converted to the viewer's base
// currency, so hardcoding ₹ mislabelled every figure for a non-INR user.
// Module-scoped and set on each render, matching ReportsTab.
let reportBase = "INR";
const fmt = (n: number) => formatMoney(n, reportBase);
// Headline cards drop the paise; the exact figure is in the tooltip.
const big = (n: number) => (Math.abs(n) < 1 ? fmt(n) : headlineMoney(n, reportBase));

function pct(part: number, total: number) {
  if (total <= 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}

const CHART_COLORS = [
  "#818cf8", "#34d399", "#fbbf24", "#f87171", "#a78bfa",
  "#f472b6", "#22d3ee", "#fb923c", "#2dd4bf", "#c084fc",
];

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

type Scope = "unsettled" | "settled" | "all";
type QuickRange = "all" | "this-month" | "last-30" | "last-90" | "this-year";

const SCOPE_OPTIONS: { id: Scope; label: string; hint: string }[] = [
  { id: "unsettled", label: "Unsettled", hint: "Active expenses only" },
  { id: "settled", label: "Settled", hint: "Past, settled expenses" },
  { id: "all", label: "All", hint: "Everything in this group" },
];

const QUICK_RANGES: { id: QuickRange; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "this-month", label: "This month" },
  { id: "last-30", label: "Last 30 days" },
  { id: "last-90", label: "Last 90 days" },
  { id: "this-year", label: "This year" },
];

function quickRangeToDates(r: QuickRange): { from: string; to: string } {
  if (r === "all") return { from: "", to: "" };
  const now = new Date();
  const to = localISODate(now);
  const start = new Date(now);
  if (r === "this-month") {
    start.setDate(1);
  } else if (r === "last-30") {
    start.setDate(start.getDate() - 30);
  } else if (r === "last-90") {
    start.setDate(start.getDate() - 90);
  } else if (r === "this-year") {
    start.setMonth(0, 1);
  }
  return { from: localISODate(start), to };
}

type Props = {
  groupId: string;
  groupName: string;
};

export function GroupReport({ groupId, groupName }: Props) {
  const { authFetch } = useAuth();
  // "all" matches mobile's GroupReportView and reportFilterSchema's own
  // default — the two clients used to open the same tab on different data.
  const [scope, setScope] = useState<Scope>("all");
  const [quickRange, setQuickRange] = useState<QuickRange>("all");
  // Same two filters the Expenses tab offers: narrow to entries I carry a
  // share of, and to a single category.
  const [mine, setMine] = useState(false);
  const [category, setCategory] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [base, setBase] = useState("INR");
  const currencyFromServer = useRef(false);
  reportBase = base;

  useEffect(() => {
    // Only a fallback until the summary names the group's currency — a late
    // answer here must not relabel group figures in the viewer's currency.
    getBaseCurrency(authFetch).then((c) => {
      if (!currencyFromServer.current) setBase(c);
    });
  }, [authFetch]);


  function applyQuickRange(r: QuickRange) {
    setQuickRange(r);
    const { from, to } = quickRangeToDates(r);
    setDateFrom(from);
    setDateTo(to);
  }

  function clearDates() {
    setQuickRange("all");
    setDateFrom("");
    setDateTo("");
  }

  function onCustomFrom(v: string) {
    setDateFrom(v);
    setQuickRange("all");
  }
  function onCustomTo(v: string) {
    setDateTo(v);
    setQuickRange("all");
  }

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ groupId });
    params.set(
      "settled",
      scope === "unsettled" ? "false" : scope === "settled" ? "true" : "all"
    );
    if (mine) params.set("mine", "true");
    if (category) params.set("category", category);
    // getSummary combines `settled` and the date range without conflict, and
    // mobile has always sent both. Suppressing the range in the unsettled
    // scope meant the PDF header claimed a range the figures never honoured.
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    const res = await authFetch(
      `/api/projects/expense-tracker/reports/summary?${params}`
    );
    const data = await res.json();
    setSummary(data);
    // A group's report is in the group's currency, which the server names.
    if (typeof data?.currency === "string") {
      currencyFromServer.current = true;
      setBase(data.currency);
    }
    setLoading(false);
  }, [groupId, scope, dateFrom, dateTo, mine, category]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const scopeLabel = useMemo(
    () => SCOPE_OPTIONS.find((s) => s.id === scope)?.label ?? "All",
    [scope]
  );

  const dateRangeLabel = useMemo(() => {
    if (quickRange !== "all") {
      return QUICK_RANGES.find((q) => q.id === quickRange)?.label ?? "Custom";
    }
    if (dateFrom || dateTo) return `${dateFrom || "…"} → ${dateTo || "…"}`;
    return "All time";
  }, [quickRange, dateFrom, dateTo]);

  return (
    <div className="flex flex-col gap-6">
      <div className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-gradient-to-b from-zinc-900/60 to-zinc-950/40 p-5 backdrop-blur-sm">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-500/60 to-transparent" />

        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-fuchsia-400/90">
              Report scope
            </div>
            <h3 className="text-base font-semibold text-zinc-100">
              {groupName}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              {scopeLabel} · {dateRangeLabel}
            </p>
          </div>
          {summary && summary.totalCount > 0 && (
            <ExportPdfButton
              summary={summary}
              groupId={groupId}
              groupName={groupName}
              base={base}
              filters={{
                settled:
                  scope === "unsettled" ? "false" : scope === "settled" ? "true" : "all",
                category,
                mine,
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
              }}
            />
          )}
        </div>

        <div className="mb-4">
          <div className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">
            Show
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {SCOPE_OPTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setScope(s.id)}
                aria-pressed={scope === s.id}
                className={cn(
                  "min-h-[44px] rounded-xl border px-3 py-2 text-left transition-all",
                  scope === s.id
                    ? "border-brand-500/60 bg-brand-500/15 shadow-[0_0_20px_-5px_rgba(99,102,241,0.5)]"
                    : "border-zinc-800 bg-zinc-900/40 hover:-translate-y-0.5 hover:border-zinc-600"
                )}
              >
                <div
                  className={cn(
                    "text-sm font-semibold",
                    scope === s.id ? "text-brand-500" : "text-zinc-200"
                  )}
                >
                  {s.label}
                </div>
                <div className="text-[11px] text-zinc-400">{s.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <div className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">
              Whose
            </div>
            <div className="flex gap-2">
              {([[false, "Everyone"], [true, "Only mine"]] as const).map(
                ([val, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setMine(val)}
                    aria-pressed={mine === val}
                    className={cn(
                      "min-h-[44px] rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-all",
                      mine === val
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                        : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                    )}
                  >
                    {label}
                  </button>
                )
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">
              Category
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Category"
              className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-xs font-medium text-zinc-200 outline-none transition-colors hover:border-zinc-600 focus:border-brand-500/60"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[11px] uppercase tracking-wider text-zinc-400">
              Time range
            </div>
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={clearDates}
                className="-mr-2 min-h-[44px] rounded-xl px-2 text-xs text-zinc-400 transition-colors hover:text-zinc-200"
              >
                Clear
              </button>
            )}
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            {QUICK_RANGES.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => applyQuickRange(q.id)}
                aria-pressed={quickRange === q.id}
                className={cn(
                  "min-h-[44px] rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-all",
                  quickRange === q.id
                    ? "border-fuchsia-500/60 bg-fuchsia-500/15 text-fuchsia-300 shadow-[0_0_15px_-5px_rgba(232,121,249,0.5)]"
                    : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:-translate-y-0.5 hover:border-zinc-600 hover:text-zinc-200"
                )}
              >
                {q.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="group-report-from" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
                From
              </label>
              <input
                id="group-report-from"
                type="date"
                value={dateFrom}
                onChange={(e) => onCustomFrom(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </div>
            <div>
              <label htmlFor="group-report-to" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
                To
              </label>
              <input
                id="group-report-to"
                type="date"
                value={dateTo}
                onChange={(e) => onCustomTo(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div aria-busy="true" className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="glass rounded-2xl p-5" aria-hidden="true">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-3 h-7 w-28 rounded-xl" />
                <Skeleton className="mt-2 h-3 w-16" />
              </div>
            ))}
          </div>
          <SkeletonCard lines={5} label="Loading report" className="h-72 rounded-3xl" />
        </div>
      ) : !summary || summary.totalCount === 0 ? (
        <ReportEmpty scope={scope} groupName={groupName} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <HeroStat
              label={`Total · ${scopeLabel}`}
              value={big(summary.totalAmount)}
              exact={fmt(summary.totalAmount)}
              hint={`${summary.totalCount} entries`}
              accent="from-brand-500/40"
            />
            <HeroStat
              label="My Share"
              value={big(summary.myShare)}
              exact={fmt(summary.myShare)}
              hint={`${pct(summary.myShare, summary.totalAmount)} of total`}
              accent="from-fuchsia-500/40"
              emphasized
            />
            <HeroStat
              label="Paid by Me"
              value={big(summary.paidByMe)}
              exact={fmt(summary.paidByMe)}
              hint={`${pct(summary.paidByMe, summary.totalAmount)} of total`}
              accent="from-emerald-500/40"
            />
            <HeroStat
              label="Paid by Others"
              value={big(summary.paidByOthers)}
              exact={fmt(summary.paidByOthers)}
              hint={`${pct(summary.paidByOthers, summary.totalAmount)} of total`}
              accent="from-amber-500/40"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <MiniStat
              label="Avg / Day"
              value={fmt(summary.averagePerDay)}
              mine={fmt(summary.myAveragePerDay)}
              hint={`${summary.daysCovered} days covered`}
            />
            <MiniStat
              label="Avg / Transaction"
              value={fmt(summary.averagePerTransaction)}
              mine={fmt(summary.myAveragePerTransaction)}
              hint={`${summary.totalCount} entries · ${summary.myCount} include me`}
            />
            <MiniStat
              label="Largest Single Expense"
              value={summary.largest ? fmt(summary.largest.amount) : "—"}
              hint={
                summary.largest
                  ? `${summary.largest.description} · ${new Date(
                      summary.largest.date
                    ).toLocaleDateString()}`
                  : "No data"
              }
            />
          </div>

          {summary.topPayers.length > 0 && (
            <ChartPanel title="Top Payers in this Group" accent="from-emerald-500/40">
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-zinc-400 sm:text-[11px]">
                      <th className="pb-2 text-left font-semibold">Member</th>
                      <th className="pb-2 text-right font-semibold">Entries</th>
                      <th className="pb-2 text-right font-semibold">Total Paid</th>
                      <th className="hidden pb-2 pl-4 text-left font-semibold sm:table-cell">
                        Share
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.topPayers.map((p, i) => {
                      const pctPaid = (p.total / summary.totalAmount) * 100;
                      return (
                        <tr
                          key={p.id}
                          className="splitzy-fade-in border-t border-zinc-800/60"
                          style={{ animationDelay: `${i * 40}ms` }}
                        >
                          <td className="py-2.5 text-zinc-200">
                            <span className="flex min-w-0 items-center gap-2">
                              <Avatar name={p.name} id={p.id} size="xs" decorative />
                              <span className="truncate">{p.name}</span>
                            </span>
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-zinc-400">
                            {p.count}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-zinc-100">
                            {fmt(p.total)}
                          </td>
                          <td className="hidden w-1/3 py-2.5 pl-4 sm:table-cell">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800/80">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-brand-500"
                                  style={{ width: `${pctPaid}%` }}
                                />
                              </div>
                              <span className="text-[11px] tabular-nums text-zinc-400">
                                {pctPaid.toFixed(0)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </ChartPanel>
          )}

          <ChartPanel title="Spending by Day of Week" accent="from-cyan-500/40">
            {summary.byDayOfWeek.some((d) => d.total > 0) ? (
              <ResponsiveContainer width="100%" height={180}>
                <BarChart
                  data={summary.byDayOfWeek.map((d) => ({
                    label: DOW[d.day],
                    total: d.total,
                  }))}
                >
                  <defs>
                    <linearGradient
                      id="grpDowGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#0891b2" stopOpacity={0.6} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#71717a", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#71717a", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${currencySymbol(reportBase)}${v}`}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(34,211,238,0.08)" }}
                    contentStyle={{
                      backgroundColor: "#09090b",
                      border: "1px solid #27272a",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    formatter={(val: number) => fmt(val)}
                  />
                  <Bar
                    dataKey="total"
                    fill="url(#grpDowGradient)"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-zinc-400">No data</p>
            )}
          </ChartPanel>

          <div className="grid gap-6 lg:grid-cols-2">
            <ChartPanel title="By Category" accent="from-brand-500/40">
              {summary.byCategory.length > 0 ? (
                <div className="flex flex-col items-center gap-4">
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie
                        data={summary.byCategory}
                        dataKey="total"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        innerRadius={40}
                        strokeWidth={2}
                        stroke="#0a0a0a"
                      >
                        {summary.byCategory.map((_, i) => (
                          <Cell
                            key={i}
                            fill={CHART_COLORS[i % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#09090b",
                          border: "1px solid #27272a",
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        formatter={(val: number) => fmt(val)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap justify-center gap-3">
                    {summary.byCategory.map((c, i) => (
                      <div
                        key={c.category}
                        className="flex items-center gap-1.5 text-xs"
                      >
                        <div
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              CHART_COLORS[i % CHART_COLORS.length],
                          }}
                        />
                        <span className="text-zinc-300">
                          {(() => {
                            const Icon = categoryIcon(c.category);
                            return <Icon aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />;
                          })()}
                          {c.category}
                        </span>
                        <span className="font-mono tabular-nums text-zinc-300">
                          {fmt(c.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">No data</p>
              )}
            </ChartPanel>

            <ChartPanel title="Monthly Trend" accent="from-fuchsia-500/40">
              {summary.byMonth.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  {/* Overall as bars with my share overlaid as a line — both on
                      one axis, so the gap between them is readable at a glance. */}
                  <ComposedChart
                    data={summary.byMonth.map((m) => ({
                      label: `${MONTH_NAMES[m.month - 1]} ${m.year}`,
                      total: m.total,
                      myShare: m.myShare,
                    }))}
                  >
                    <defs>
                      <linearGradient
                        id="groupBarGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#a78bfa" stopOpacity={0.95} />
                        <stop offset="100%" stopColor="#6366f1" stopOpacity={0.6} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#71717a", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "#71717a", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${currencySymbol(reportBase)}${v}`}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(99,102,241,0.08)" }}
                      contentStyle={{
                        backgroundColor: "#09090b",
                        border: "1px solid #27272a",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                      formatter={(val: number) => fmt(val)}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }}
                      formatter={(v) => (v === "total" ? "Overall" : "My share")}
                    />
                    <Bar
                      dataKey="total"
                      fill="url(#groupBarGradient)"
                      radius={[6, 6, 0, 0]}
                    />
                    <Line
                      type="monotone"
                      dataKey="myShare"
                      stroke="#34d399"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#34d399" }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-xs text-zinc-400">Not enough data</p>
              )}
            </ChartPanel>
          </div>

          <ChartPanel title="Category Breakdown" accent="from-emerald-500/40">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-zinc-400 sm:text-[11px]">
                    <th className="pb-2 text-left font-semibold">Category</th>
                    <th className="pb-2 text-right font-semibold">Count</th>
                    <th className="pb-2 text-right font-semibold">Total</th>
                    <th className="pb-2 text-right font-semibold">My share</th>
                    <th className="hidden pb-2 text-right font-semibold sm:table-cell">%</th>
                    <th className="hidden pb-2 pl-4 text-left font-semibold sm:table-cell">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byCategory.map((c, i) => {
                    const pct = (c.total / summary.totalAmount) * 100;
                    return (
                      <tr
                        key={c.category}
                        className="splitzy-fade-in border-t border-zinc-800/60"
                        style={{ animationDelay: `${i * 40}ms` }}
                      >
                        <td className="py-2.5">
                          <CategoryBadge category={c.category} size="sm" label className="max-w-[11rem]" />
                        </td>
                        <td className="py-2.5 text-right tabular-nums text-zinc-400">
                          {c.count}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-zinc-100">
                          {fmt(c.total)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-emerald-300">
                          {fmt(c.myShare)}
                        </td>
                        <td className="hidden py-2.5 text-right tabular-nums text-zinc-400 sm:table-cell">
                          {pct.toFixed(1)}%
                        </td>
                        <td className="hidden w-1/4 py-2.5 pl-4 sm:table-cell">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/80">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  CHART_COLORS[i % CHART_COLORS.length],
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ChartPanel>
        </>
      )}
    </div>
  );
}

function ReportEmpty({ scope, groupName }: { scope: Scope; groupName: string }) {
  const message =
    scope === "unsettled"
      ? `No unsettled expenses in ${groupName} for this range.`
      : scope === "settled"
      ? `No settled expenses in ${groupName} for this range.`
      : `No expenses found for ${groupName} in this range.`;
  return (
    <div className="glass rounded-3xl">
      <EmptyState icon={<ChartColumn />} title="Nothing to chart yet" text={`${message} Try a wider range or another filter.`} />
    </div>
  );
}

function HeroStat({
  label,
  value,
  exact,
  hint,
  accent,
  emphasized,
}: {
  label: string;
  value: string;
  /** The figure with paise, for the tooltip. */
  exact?: string;
  hint?: string;
  accent?: string;
  emphasized?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border bg-gradient-to-b from-zinc-900/60 to-zinc-950/40 p-5 backdrop-blur-sm transition-all hover:-translate-y-0.5",
        emphasized
          ? "border-fuchsia-500/40 shadow-[0_15px_40px_-15px_rgba(232,121,249,0.4)]"
          : "border-zinc-800/80"
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r to-transparent",
          accent ?? "from-brand-500/40"
        )}
      />
      <div className="text-[11px] uppercase tracking-wider text-zinc-400">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-bold tabular-nums tracking-tight",
          emphasized ? "text-gradient-brand" : "text-zinc-100"
        )}
        title={exact}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-zinc-400">{hint}</div>}
    </div>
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
  // The same figure restricted to the viewer's own share, shown beneath.
  mine?: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4 backdrop-blur-sm">
      <div className="text-[10px] uppercase tracking-wider text-zinc-400">
        {label}
      </div>
      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-zinc-100">
        {value}
      </div>
      {mine && (
        <div className="mt-1 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
            {mine}
          </span>
          <span className="text-[11px] text-zinc-400">mine</span>
        </div>
      )}
      {hint && (
        <div className="mt-1 line-clamp-1 text-[11px] text-zinc-400">{hint}</div>
      )}
    </div>
  );
}

function ChartPanel({
  title,
  accent,
  children,
}: {
  title: string;
  accent?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-xl border border-zinc-800/80 bg-gradient-to-b from-zinc-900/60 to-zinc-950/40 p-5 backdrop-blur-sm">
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r to-transparent",
          accent ?? "from-brand-500/40"
        )}
      />
      <h3 className="mb-4 text-sm font-semibold text-zinc-100">{title}</h3>
      {children}
    </section>
  );
}
