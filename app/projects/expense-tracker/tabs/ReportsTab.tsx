"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { ChartColumn, SearchX } from "lucide-react";
import { cn, formatDay, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { ExportPdfButton, type ReportFilters } from "../components/ExportPdf";
import { categoryColor, personalVsGroupSlices } from "../colors";
import { formatMoney, currencySymbol } from "../../../../modules/expense-tracker/currencies";
import { getBaseCurrency } from "../prefs";
import type { Summary } from "../types";
import { CategoryBadge, EmptyState, Skeleton, categoryIcon, headlineMoney } from "../ui";
import { openAddSheet } from "../components/shell/events";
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



const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type QuickRange = "all" | "this-month" | "last-30" | "last-90" | "this-year";

const QUICK_RANGES: { id: QuickRange; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "this-month", label: "This month" },
  { id: "last-30", label: "Last 30 days" },
  { id: "last-90", label: "Last 90 days" },
  { id: "this-year", label: "This year" },
];

type Scope = "all" | "personal" | "group";

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "All expenses" },
  { id: "personal", label: "Personal only" },
  { id: "group", label: "Groups only" },
];

function quickRangeToDates(r: QuickRange): { from: string; to: string } {
  if (r === "all") return { from: "", to: "" };
  const now = new Date();
  const to = localISODate(now);
  const start = new Date(now);
  if (r === "this-month") start.setDate(1);
  else if (r === "last-30") start.setDate(start.getDate() - 30);
  else if (r === "last-90") start.setDate(start.getDate() - 90);
  else if (r === "this-year") start.setMonth(0, 1);
  return { from: localISODate(start), to };
}

// `reportBase` is set on each ReportsTab render so the formatter sub-components
// below (charts/tables) can read the active base currency without threading it
// through every component. getSummary returns all amounts already in base.
let reportBase = "INR";
const fmt = (n: number) => formatMoney(n, reportBase);
/** Whole units for the big figures: ₹1,26,864 rather than ₹1,26,864.09. */
const big = (n: number) => headlineMoney(n, reportBase);

// Recharts tooltips as small glass cards.
const TOOLTIP_STYLE = {
  backgroundColor: "rgba(12, 13, 26, 0.92)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  borderRadius: 12,
  fontSize: 12,
  color: "#e4e4e7",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.18), 0 12px 32px -12px rgba(0,0,0,0.8)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
} as const;

export function ReportsTab() {
  const { authFetch } = useAuth();
  const [quickRange, setQuickRange] = useState<QuickRange>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  // Everything the summary endpoint can filter on, so the report (and the PDF
  // built from it) can answer the same questions the Expenses tab can.
  const [settled, setSettled] = useState<"all" | "false" | "true">("all");
  const [category, setCategory] = useState("");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  // The filters the shown summary was built with. The last report stays on
  // screen while the next one loads, so the PDF must describe that one.
  const [summaryFilters, setSummaryFilters] = useState<ReportFilters>({});
  const [loading, setLoading] = useState(true);
  // Filters can change faster than reports load; only the latest one lands.
  const requestRef = useRef(0);
  const [base, setBase] = useState("INR");
  reportBase = base;

  useEffect(() => {
    getBaseCurrency(authFetch).then(setBase);
  }, [authFetch]);

  function applyQuick(r: QuickRange) {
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

  const fetchSummary = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ settled, scope });
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (category) params.set("category", category);
      if (debouncedSearch) params.set("q", debouncedSearch);
      if (mine) params.set("mine", "true");
      const res = await authFetch(
        `/api/projects/expense-tracker/reports/summary?${params}`
      );
      // Only store a real summary — a 500/error body stored blindly would
      // crash the charts (summary.byCategory would be undefined).
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (request !== requestRef.current) return;
        if (data && Array.isArray(data.byCategory)) {
          setSummary(data);
          setSummaryFilters({
            scope,
            settled,
            category,
            q: debouncedSearch,
            mine,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
          });
        }
      }
    } catch {
      // keep last good summary
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [dateFrom, dateTo, scope, settled, category, debouncedSearch, mine, authFetch]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  // Don't refetch the whole report on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const filtered =
    quickRange !== "all" ||
    !!dateFrom ||
    !!dateTo ||
    scope !== "all" ||
    settled !== "all" ||
    !!category ||
    mine ||
    !!search.trim();

  function clearAllFilters() {
    clearDates();
    setScope("all");
    setSettled("all");
    setCategory("");
    setMine(false);
    setSearch("");
    setDebouncedSearch("");
  }

  const rangeLabel = useMemo(() => {
    if (quickRange !== "all") {
      return QUICK_RANGES.find((q) => q.id === quickRange)?.label ?? "Custom";
    }
    if (dateFrom || dateTo) return `${dateFrom || "…"} → ${dateTo || "…"}`;
    return "All time";
  }, [quickRange, dateFrom, dateTo]);

  return (
    <div className="flex flex-col gap-6">
      <FilterBar
        quickRange={quickRange}
        applyQuick={applyQuick}
        dateFrom={dateFrom}
        dateTo={dateTo}
        setDateFrom={(v) => {
          setDateFrom(v);
          setQuickRange("all");
        }}
        setDateTo={(v) => {
          setDateTo(v);
          setQuickRange("all");
        }}
        clearDates={clearDates}
        rangeLabel={rangeLabel}
        scope={scope}
        setScope={setScope}
        settled={settled}
        setSettled={setSettled}
        category={category}
        setCategory={setCategory}
        mine={mine}
        setMine={setMine}
        search={search}
        setSearch={setSearch}
        right={
          summary && summary.totalCount > 0 ? (
            <ExportPdfButton summary={summary} base={base} filters={summaryFilters} />
          ) : null
        }
      />

      {loading && !summary ? (
        <SkeletonReport />
      ) : !summary || summary.totalCount === 0 ? (
        <div className="glass rounded-[28px]" aria-busy={loading || undefined}>
          {filtered ? (
            <EmptyState
              icon={<SearchX />}
              title="Nothing matches these filters"
              text="Try a wider date range, or clear the filters to see everything."
              action={{ label: "Clear filters", onClick: clearAllFilters }}
              secondaryAction={{ label: "Add an expense", onClick: () => openAddSheet() }}
            />
          ) : (
            <EmptyState
              icon={<ChartColumn />}
              title="Your charts will live here"
              text="Add a few expenses and you'll see where the money goes — by category, by day and by month."
              action={{ label: "Add an expense", onClick: () => openAddSheet() }}
            />
          )}
        </div>
      ) : (
        <div
          className={cn(
            "flex flex-col gap-6 transition-opacity duration-200",
            loading && "opacity-60"
          )}
          aria-busy={loading || undefined}
        >
          <HeroStats summary={summary} />
          <InsightsRow summary={summary} />

          <div className="grid gap-6 lg:grid-cols-2">
            {scope === "all" ? (
              <PersonalVsGroupCard summary={summary} />
            ) : (
              <ScopeBadgeCard scope={scope} summary={summary} />
            )}
            <DayOfWeekCard summary={summary} />
          </div>

          {scope !== "personal" && summary.byGroup.length > 0 && (
            <TopGroupsCard summary={summary} />
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <CategoryPieCard summary={summary} />
            <MonthlyTrendCard summary={summary} />
          </div>

          <CategoryBreakdownCard summary={summary} />
        </div>
      )}
    </div>
  );
}

function FilterBar({
  quickRange,
  applyQuick,
  dateFrom,
  dateTo,
  setDateFrom,
  setDateTo,
  clearDates,
  rangeLabel,
  scope,
  setScope,
  settled,
  setSettled,
  category,
  setCategory,
  mine,
  setMine,
  search,
  setSearch,
  right,
}: {
  quickRange: QuickRange;
  applyQuick: (r: QuickRange) => void;
  dateFrom: string;
  dateTo: string;
  setDateFrom: (v: string) => void;
  setDateTo: (v: string) => void;
  clearDates: () => void;
  rangeLabel: string;
  scope: Scope;
  setScope: (s: Scope) => void;
  settled: "all" | "false" | "true";
  setSettled: (v: "all" | "false" | "true") => void;
  category: string;
  setCategory: (v: string) => void;
  mine: boolean;
  setMine: (v: boolean) => void;
  search: string;
  setSearch: (v: string) => void;
  right?: React.ReactNode;
}) {
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400/60 to-transparent" />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-50">Reports</h2>
          <div className="text-xs text-zinc-400" aria-live="polite">{rangeLabel}</div>
        </div>
        {right}
      </div>
      <div role="group" aria-label="Which expenses" className="mb-3 inline-flex flex-wrap rounded-xl bg-black/20 p-1">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setScope(s.id)}
            aria-pressed={scope === s.id}
            className={cn(
              "min-h-[40px] rounded-lg px-3 text-xs font-medium transition",
              scope === s.id
                ? "bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-500/30"
                : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search description, items, category…"
          aria-label="Search expenses"
          className="min-h-[44px] min-w-[220px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500/60 focus:outline-none"
        />
        <div className="inline-flex rounded-xl bg-black/20 p-1">
          {([
            ["all", "All"],
            ["false", "Active"],
            ["true", "Settled"],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setSettled(val)}
              aria-pressed={settled === val}
              className={cn(
                "min-h-[40px] rounded-lg px-3 text-xs font-medium transition",
                settled === val
                  ? "bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-500/30"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-xl bg-black/20 p-1">
          {([
            [false, "Everyone"],
            [true, "Only mine"],
          ] as const).map(([val, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setMine(val)}
              aria-pressed={mine === val}
              className={cn(
                "min-h-[40px] rounded-lg px-3 text-xs font-medium transition",
                mine === val
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Category"
          className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 text-sm font-medium text-zinc-200 outline-none transition-colors hover:border-zinc-600 focus:border-brand-500/60"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {QUICK_RANGES.map((q) => (
          <button
            key={q.id}
            type="button"
            onClick={() => applyQuick(q.id)}
            aria-pressed={quickRange === q.id}
            className={cn(
              "min-h-[40px] rounded-full px-3.5 text-xs font-medium transition-all",
              quickRange === q.id
                ? "bg-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_18px_-6px_rgba(232,121,249,0.7)]"
                : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.09] hover:text-zinc-100"
            )}
          >
            {q.label}
          </button>
        ))}
        {(dateFrom || dateTo) && (
          <button
            type="button"
            onClick={clearDates}
            className="min-h-[40px] rounded-full px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            Clear dates
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="reports-from" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
            From
          </label>
          <input
            id="reports-from"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>
        <div>
          <label htmlFor="reports-to" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-400">
            To
          </label>
          <input
            id="reports-to"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>
      </div>
    </div>
  );
}

function HeroStats({ summary }: { summary: Summary }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Total spent"
        value={big(summary.totalAmount)}
        hint={`${summary.totalCount} ${summary.totalCount === 1 ? "entry" : "entries"}`}
        accent="from-brand-500/40"
        tooltip="Gross sum of every expense (incl. amounts paid by others in groups)"
      />
      <StatCard
        label="My share"
        value={big(summary.myShare)}
        hint={`${pct(summary.myShare, summary.totalAmount)} of total`}
        accent="from-fuchsia-500/40"
        emphasized
        tooltip="What was really yours — your part of group splits plus all personal expenses"
      />
      <StatCard
        label="Paid by me"
        value={big(summary.paidByMe)}
        hint={`${pct(summary.paidByMe, summary.totalAmount)} of total`}
        accent="from-emerald-500/40"
        tooltip="Cash you laid out (regardless of who owes what)"
      />
      <StatCard
        label="Paid by others"
        value={big(summary.paidByOthers)}
        hint={`${pct(summary.paidByOthers, summary.totalAmount)} of total`}
        accent="from-amber-500/40"
        tooltip="Group expenses other members paid for"
      />
      {/* getSummary has always returned these; only mobile showed them, so the
          web report described spending as if nothing came in. */}
      {summary.incomeAmount > 0 && (
        <>
          <StatCard
            label="Income"
            value={big(summary.incomeAmount)}
            hint={`${summary.incomeCount} entries`}
            accent="from-emerald-500/40"
          />
          <StatCard
            label="Net flow"
            value={big(summary.netAmount)}
            hint="Income − spend"
            accent={
              summary.netAmount < 0
                ? "from-red-500/40"
                : "from-emerald-500/40"
            }
          />
        </>
      )}
    </div>
  );
}

function InsightsRow({ summary }: { summary: Summary }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <MiniStat
        label="Average a day"
        value={fmt(summary.averagePerDay)}
        mine={fmt(summary.myAveragePerDay)}
        hint={`${summary.daysCovered} days covered`}
        icon={
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        }
      />
      <MiniStat
        label="Average an entry"
        value={fmt(summary.averagePerTransaction)}
        mine={fmt(summary.myAveragePerTransaction)}
        hint={`${summary.totalCount} entries · ${summary.myCount} include me`}
        icon={
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="1" x2="12" y2="23" />
            <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
          </svg>
        }
      />
      <MiniStat
        label="Biggest single expense"
        value={summary.largest ? fmt(summary.largest.amount) : "—"}
        hint={
          summary.largest
            ? `${summary.largest.description} · ${formatDay(summary.largest.date)}`
            : "No data"
        }
        icon={
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="12 2 19 21 12 17 5 21 12 2" />
          </svg>
        }
      />
    </div>
  );
}

function PersonalVsGroupCard({ summary }: { summary: Summary }) {
  // The group slice splits into my share and what the other members carry —
  // personal spend is mine by definition, so it stays one slice.
  const data = personalVsGroupSlices(summary).map((d) => ({
    name: d.label,
    value: d.value,
    color: d.color,
  }));
  const has = data.length > 0;
  return (
    <ChartPanel title="Personal vs group" accent="from-emerald-500/40">
      {has ? (
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
          <ResponsiveContainer width="100%" height={180}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                cx="50%"
                cy="50%"
                outerRadius={70}
                innerRadius={40}
                strokeWidth={2}
                stroke="rgba(4,5,11,0.9)"
              >
                {data.map((d, i) => (
                  <Cell key={i} fill={d.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(val: number) => fmt(val)}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex w-full flex-col gap-2 sm:max-w-[180px]">
            {data.map((d) => (
              <div
                key={d.name}
                className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: d.color }}
                  />
                  <span className="text-zinc-300">{d.name}</span>
                </div>
                <span className="font-mono tabular-nums text-zinc-100">
                  {fmt(d.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-zinc-400">Nothing to chart for this selection.</p>
      )}
    </ChartPanel>
  );
}

function ScopeBadgeCard({
  scope,
  summary,
}: {
  scope: Scope;
  summary: Summary;
}) {
  const isPersonal = scope === "personal";
  const total = isPersonal ? summary.personalTotal : summary.groupTotal;
  const label = isPersonal ? "Personal only" : "Groups only";
  const accent = isPersonal ? "from-emerald-500/40" : "from-brand-500/40";
  const dotColor = isPersonal ? "#34d399" : "#818cf8";

  return (
    <ChartPanel title={label} accent={accent}>
      <div className="flex h-[180px] flex-col items-center justify-center gap-3">
        <span
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: dotColor }}
        />
        <div className="text-3xl font-semibold tabular-nums tracking-tight text-zinc-50">
          {big(total)}
        </div>
        <div className="text-xs text-zinc-500">
          {summary.totalCount} {isPersonal ? "personal" : "group"} entries
          {isPersonal
            ? ""
            : ` · your share ${fmt(summary.myShare)}`}
        </div>
      </div>
    </ChartPanel>
  );
}

function DayOfWeekCard({ summary }: { summary: Summary }) {
  const data = summary.byDayOfWeek.map((d) => ({
    label: DOW[d.day],
    total: d.total,
  }));
  const has = data.some((d) => d.total > 0);
  return (
    <ChartPanel title="Which days you spend" accent="from-cyan-500/40">
      {has ? (
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={data}>
            <defs>
              <linearGradient id="dowGradient" x1="0" y1="0" x2="0" y2="1">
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
              contentStyle={TOOLTIP_STYLE}
              formatter={(val: number) => fmt(val)}
            />
            <Bar
              dataKey="total"
              fill="url(#dowGradient)"
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <p className="text-sm text-zinc-400">Nothing to chart for this selection.</p>
      )}
    </ChartPanel>
  );
}

function TopGroupsCard({ summary }: { summary: Summary }) {
  const max = Math.max(...summary.byGroup.map((g) => g.total), 1);
  return (
    <ChartPanel title="Top groups" accent="from-brand-500/40">
      <div className="overflow-x-auto">
        {/* The share bar is the first thing to go on a phone — the figures
            beside it must stay readable without a sideways scroll. */}
        <table className="w-full text-xs sm:text-sm">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-zinc-500 sm:text-[11px]">
              <th className="pb-2 text-left font-semibold">Group</th>
              <th className="pb-2 text-right font-semibold">Entries</th>
              <th className="pb-2 text-right font-semibold">Total</th>
              <th className="pb-2 text-right font-semibold">My Share</th>
              <th className="hidden pb-2 pl-4 text-left font-semibold sm:table-cell">
                Share of Total
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.byGroup.map((g, i) => (
              <tr
                key={g.groupId}
                className="animate-fade-up border-t border-zinc-800/60"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <td className="py-2.5 text-zinc-200">{g.groupName}</td>
                <td className="py-2.5 text-right tabular-nums text-zinc-400">
                  {g.count}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums text-zinc-100">
                  {fmt(g.total)}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums text-fuchsia-300">
                  {fmt(g.myShare)}
                </td>
                <td className="hidden w-1/3 py-2.5 pl-4 sm:table-cell">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/80">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500"
                      style={{ width: `${(g.total / max) * 100}%` }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartPanel>
  );
}

const LEGEND_PREVIEW = 6;

function CategoryPieCard({ summary }: { summary: Summary }) {
  const [showAll, setShowAll] = useState(false);
  const ranked = [...summary.byCategory].sort((x, y) => y.total - x.total);
  const total = ranked.reduce((s, c) => s + c.total, 0);
  const shown = showAll ? ranked : ranked.slice(0, LEGEND_PREVIEW);
  return (
    <ChartPanel title="By category" accent="from-brand-500/40">
      {ranked.length > 0 ? (
        <div className="flex flex-col gap-5">
          <div className="relative">
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie
                  data={ranked}
                  dataKey="total"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  outerRadius={96}
                  innerRadius={66}
                  paddingAngle={ranked.length > 1 ? 2 : 0}
                  cornerRadius={6}
                  strokeWidth={0}
                >
                  {ranked.map((c) => (
                    <Cell key={c.category} fill={categoryColor(c.category)} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(val: number) => fmt(val)}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11px] uppercase tracking-wider text-zinc-400">Total</span>
              <span className="text-xl font-semibold tabular-nums text-zinc-50">{big(total)}</span>
            </div>
          </div>
          <div>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Top categories
            </h4>
            <ol className="flex flex-col gap-2.5">
              {shown.map((c) => {
                const share = total > 0 ? c.total / total : 0;
                return (
                  <li key={c.category} className="flex items-center gap-3">
                    <CategoryBadge category={c.category} size="sm" decorative />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate text-zinc-200">{c.category}</span>
                        <span className="shrink-0 tabular-nums text-zinc-100">{fmt(c.total)}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(2, share * 100)}%`,
                              backgroundColor: categoryColor(c.category),
                            }}
                          />
                        </div>
                        <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-zinc-400">
                          {Math.round(share * 100)}%
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {ranked.length > LEGEND_PREVIEW && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                aria-expanded={showAll}
                className="mt-2 min-h-[44px] rounded-xl px-3 text-xs font-medium text-brand-300 transition-colors hover:bg-white/[0.05] hover:text-brand-200"
              >
                {showAll ? "Show fewer" : `Show all ${ranked.length} categories`}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="text-sm text-zinc-400">Nothing to chart for this selection.</p>
      )}
    </ChartPanel>
  );
}

function MonthlyTrendCard({ summary }: { summary: Summary }) {
  return (
    <ChartPanel title="Month by month" accent="from-fuchsia-500/40">
      {summary.byMonth.length > 0 ? (
        <ResponsiveContainer width="100%" height={250}>
          {/* Overall as bars with my share overlaid as a line — both on one
              axis, so the gap between them is readable at a glance. */}
          <ComposedChart
            data={summary.byMonth.map((m) => ({
              label: `${MONTH_NAMES[m.month - 1]} ${m.year}`,
              total: m.total,
              myShare: m.myShare,
            }))}
          >
            <defs>
              <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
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
              contentStyle={TOOLTIP_STYLE}
              formatter={(val: number) => fmt(val)}
            />
            <Legend
              wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }}
              formatter={(v) => (v === "total" ? "Overall" : "My share")}
            />
            <Bar dataKey="total" fill="url(#barGradient)" radius={[6, 6, 0, 0]} />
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
        <p className="text-sm text-zinc-400">Nothing to chart for this selection.</p>
      )}
    </ChartPanel>
  );
}

function CategoryBreakdownCard({ summary }: { summary: Summary }) {
  return (
    <ChartPanel title="Category breakdown" accent="from-emerald-500/40">
      <div className="overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-zinc-500 sm:text-[11px]">
              <th className="pb-2 text-left font-semibold">Category</th>
              <th className="pb-2 text-right font-semibold">Count</th>
              <th className="pb-2 text-right font-semibold">Total</th>
              <th className="pb-2 text-right font-semibold">My Share</th>
              <th className="hidden pb-2 text-right font-semibold sm:table-cell">
                % of Total
              </th>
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
                  className="animate-fade-up border-t border-zinc-800/60"
                  style={{ animationDelay: `${i * 40}ms` }}
                >
                  <td className="py-2 pr-2 text-zinc-200">
                    <CategoryBadge category={c.category} size="sm" label />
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
                          backgroundColor: categoryColor(c.category),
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
  );
}

function StatCard({
  label,
  value,
  hint,
  accent,
  emphasized,
  tooltip,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
  emphasized?: boolean;
  tooltip?: string;
}) {
  return (
    <div
      className="glass group relative overflow-hidden rounded-2xl p-5"
      style={
        emphasized
          ? {
              borderColor: "rgba(232, 121, 249, 0.4)",
              boxShadow:
                "inset 0 1px 0 rgba(255,255,255,0.24), 0 15px 40px -15px rgba(232,121,249,0.45)",
            }
          : undefined
      }
      title={tooltip}
    >
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r to-transparent",
          accent ?? "from-brand-500/40"
        )}
      />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums tracking-tight",
          emphasized ? "text-gradient-brand" : "text-zinc-100"
        )}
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
  icon,
}: {
  label: string;
  value: string;
  // The same figure restricted to the viewer's own share, shown beneath.
  mine?: string;
  hint?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            {label}
          </div>
          <div className="mt-1 text-base font-semibold tabular-nums text-zinc-100">
            {value}
          </div>
          {mine && (
            <div className="mt-1 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="text-sm font-semibold tabular-nums text-emerald-300">
                {mine}
              </span>
              <span className="text-[11px] text-zinc-400">mine</span>
            </div>
          )}
          {hint && (
            <div className="mt-1 line-clamp-1 text-[11px] text-zinc-400">
              {hint}
            </div>
          )}
        </div>
        <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300">
          {icon}
        </span>
      </div>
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
    <section className="glass relative overflow-hidden rounded-2xl p-5">
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r to-transparent",
          accent ?? "from-brand-500/40"
        )}
      />
      <h3 className="mb-4 text-base font-semibold text-zinc-100">{title}</h3>
      {children}
    </section>
  );
}

function SkeletonReport() {
  return (
    <div role="status" aria-label="Loading your report" className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass rounded-2xl p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-7 w-28 rounded-xl" />
            <Skeleton className="mt-2 h-3 w-16" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="glass rounded-2xl p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-5 w-24" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass flex items-center justify-center rounded-2xl p-6">
          <Skeleton circle className="h-48 w-48" />
        </div>
        <div className="glass flex items-end gap-3 rounded-2xl p-6">
          {[40, 70, 55, 90, 65, 80].map((h, i) => (
            <Skeleton key={i} className="flex-1 rounded-t-lg" style={{ height: `${h * 2}px` }} />
          ))}
        </div>
      </div>
      <span className="sr-only">Loading your report…</span>
    </div>
  );
}

function pct(part: number, total: number) {
  if (total <= 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}
