"use client";

import { useEffect, useMemo, useState, useCallback, useId, useRef } from "react";
import { Leaf, ReceiptText, SearchX } from "lucide-react";
import { cn, localISODate } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../../modules/expense-tracker/schemas";
import { currencySymbol } from "../../../../modules/expense-tracker/currencies";
import {
  SMART_SEARCH_HINT,
  parseSmartSearch,
  removeSmartPhrase,
  withoutSmartKinds,
  type SmartChip,
  type SmartChipKind,
  type SmartSearchOptions,
} from "../../../../modules/expense-tracker/smartSearch";
import { AddExpenseModal } from "../components/AddExpenseModal";
import { getBaseCurrency, getPrefs } from "../prefs";
import type { MyBalances } from "../types";
import { showAlert, confirmDialog } from "../dialog";
import { EmptyState, Skeleton, SkeletonList } from "../ui";
import { HomeHero } from "../components/home/HomeHero";
import { ForecastNote } from "../components/home/ForecastNote";
import { CheckinCard } from "../components/home/CheckinCard";
import { InsightCarousel } from "../components/home/InsightCarousel";
import { BreakdownPanel } from "../components/home/BreakdownPanel";
import { ListSummary } from "../components/home/ListSummary";
import { SearchChips } from "../components/home/SearchChips";
import { ExpenseDayList } from "../components/home/ExpenseDayList";
import { EXPENSE_SAVED_EVENT, openAddSheet } from "../components/home/events";
import type {
  Breakdown,
  Expense,
  Forecast,
  Insights,
  Subscription,
} from "../components/home/types";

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

export function Dashboard() {
  const { authFetch, user } = useAuth();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [myShareAmount, setMyShareAmount] = useState(0);
  const [incomeAmount, setIncomeAmount] = useState(0);
  const [netAmount, setNetAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  // False until the first list request finishes: placeholders then, and
  // dimmed rows (not placeholders) on later refetches.
  const [listReady, setListReady] = useState(false);
  // What the filter chips are set to. The list uses `view`, `direction` and
  // `category` below, which smart search can override.
  const [viewPick, setView] = useState<ViewMode>("all");
  const [directionPick, setDirection] = useState<DirectionFilter>("expense");
  const [categoryPick, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [range, setRange] = useState<RangeKey>("all");
  const [page, setPage] = useState(1);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [forecastFailed, setForecastFailed] = useState(false);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [trackingKey, setTrackingKey] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [owed, setOwed] = useState<MyBalances | null>(null);
  const [breakdownTried, setBreakdownTried] = useState(false);
  const [settling, setSettling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [base, setBase] = useState("INR");
  const [weekStart, setWeekStart] = useState<0 | 1>(1);
  const [settled, setSettled] = useState<"false" | "true" | "all">("false");
  // True when the last analytics fetch failed — the figures on screen are
  // stale rather than real, and the banner says so.
  const [loadError, setLoadError] = useState(false);
  // "Only mine" narrows the list to entries I carry a share of — group spend
  // split among other members drops out of both the rows and the totals.
  const [mine, setMine] = useState(false);
  // Phones fold the filter chips away behind a button; 640px and up always shows them.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activityId = useId();
  const filtersId = useId();

  // Smart search: "swiggy last month over 200" is read into filters by plain
  // code (modules/expense-tracker/smartSearch.ts — no AI, so it is instant
  // and free). Whatever it understands wins over the matching filter chips
  // for as long as the words are in the box; the leftover words are the
  // ordinary text search.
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

  // Monotonic sequence for list fetches: changing a filter while on page > 1
  // fires two overlapping requests (stale-page + page-reset). Only the latest
  // request may write state, or a slow early response overwrites a newer one.
  const fetchSeqRef = useRef(0);

  const fetchExpenses = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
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

    // Summary is intentionally direction-agnostic so the Expense/Income/Net
    // figures always show the full picture regardless of the list's direction filter.
    const summaryParams = new URLSearchParams({ scope: view, settled });
    setSharedFilters(summaryParams, shared);

    try {
      const [expRes, sumRes] = await Promise.all([
        authFetch(`/api/projects/expense-tracker/expenses?${params}`),
        authFetch(`/api/projects/expense-tracker/reports/summary?${summaryParams}`),
      ]);
      const [expData, sumData] = await Promise.all([
        expRes.json().catch(() => ({})),
        sumRes.json().catch(() => ({})),
      ]);
      if (seq !== fetchSeqRef.current) return; // superseded by a newer fetch
      if (expRes.ok) {
        setExpenses(expData.expenses ?? []);
        setTotal(expData.total ?? 0);
      }
      // Only a real summary may overwrite the figures. Writing `?? 0` from an
      // error body showed a confident 0.00 across the dashboard — visually
      // identical to an account with no spending — and hid the Settle button.
      if (sumRes.ok && typeof sumData.totalAmount === "number") {
        setTotalAmount(sumData.totalAmount);
        setMyShareAmount(sumData.myShare ?? 0);
        setIncomeAmount(sumData.incomeAmount ?? 0);
        setNetAmount(sumData.netAmount ?? 0);
        setLoadError(false);
      } else {
        setLoadError(true);
      }
    } catch {
      // leave the last good state in place
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
        setListReady(true);
      }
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

  const fetchBreakdown = useCallback(async () => {
    // One request for every summary variant this card needs — it used to take
    // four, and the dashboard as a whole six.
    try {
      const res = await authFetch("/api/projects/expense-tracker/reports/dashboard");
      const data = await res.json().catch(() => ({}));
      const all = data.all ?? {};
      const p = data.personalActive ?? {};
      const g = data.groupActive ?? {};
      // Keep the last good breakdown rather than replacing it with zeros.
      if (!res.ok || typeof all.totalAmount !== "number") {
        setLoadError(true);
        return;
      }
      setBreakdown({
        personalTotal: all.personalTotal ?? 0,
        groupTotal: all.groupTotal ?? 0,
        personalActive: p.totalAmount ?? 0,
        personalActiveCount: p.totalCount ?? 0,
        personalActiveIncome: p.incomeCount ?? 0,
        groupActive: g.totalAmount ?? 0,
        groupActiveCount: g.totalCount ?? 0,
        personalActiveMine: p.myShare ?? 0,
        groupActiveMine: g.myShare ?? 0,
        // all-time myShare is personal-in-full + my group splits, so the group
        // part is what is left after taking personalTotal out.
        groupTotalMine: Math.max(0, (all.myShare ?? 0) - (all.personalTotal ?? 0)),
        allTotalMine: all.myShare ?? 0,
        lastPersonalSettle: data.lastPersonalSettle ?? null,
      });

      const owedRes = await authFetch(
        "/api/projects/expense-tracker/reports/my-balances"
      );
      if (owedRes.ok) {
        const b = await owedRes.json().catch(() => null);
        if (b && typeof b.net === "number") setOwed(b);
      }
    } finally {
      // After a failure the placeholders go away instead of shimmering forever.
      setBreakdownTried(true);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchExpenses();
  }, [fetchExpenses]);

  useEffect(() => {
    fetchBreakdown().catch(() => {});
  }, [fetchBreakdown]);

  useEffect(() => {
    getBaseCurrency(authFetch).then(setBase);
    // "this week" in the search box starts on the day the person chose.
    getPrefs(authFetch).then((p) => {
      if (p?.weekStart === 0 || p?.weekStart === 1) setWeekStart(p.weekStart);
    });
  }, [authFetch]);

  const fetchForecast = useCallback(() => {
    authFetch(`/api/projects/expense-tracker/forecast?today=${localISODate()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        // An { error } body is truthy, so the card rendered and formatted
        // undefined amounts as "NaN".
        if (d && typeof d.projectedTotal === "number") {
          setForecast(d);
          setForecastFailed(false);
        } else {
          setForecastFailed(true);
        }
      })
      .catch(() => setForecastFailed(true));
  }, [authFetch]);

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  const fetchInsights = useCallback(() => {
    authFetch("/api/projects/expense-tracker/insights")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        // Never store an error payload — the render below assumes these
        // arrays exist, so an { error } body used to throw and take the whole
        // page down. Mobile has always guarded this; web had not.
        if (d && Array.isArray(d.subscriptions) && Array.isArray(d.anomalies)) {
          setInsights(d);
        }
      })
      .catch(() => {});
  }, [authFetch]);

  useEffect(() => {
    fetchInsights();
  }, [fetchInsights]);

  // Everything a saved/deleted expense can affect: the list, the
  // personal/group breakdown (incl. the Settle button count), the month
  // forecast, and insights. Refreshing only the list left the rest stale.
  // Coalesced, because an edit saved here also arrives as the global
  // splitzy:expense-saved event.
  const fetchersRef = useRef({ fetchExpenses, fetchBreakdown, fetchForecast, fetchInsights });
  fetchersRef.current = { fetchExpenses, fetchBreakdown, fetchForecast, fetchInsights };
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshAll = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      const f = fetchersRef.current;
      f.fetchExpenses();
      f.fetchBreakdown().catch(() => {});
      f.fetchForecast();
      f.fetchInsights();
    }, 60);
  }, []);

  // The global + sheet lives in the app shell; refetch whenever it saves.
  useEffect(() => {
    window.addEventListener(EXPENSE_SAVED_EVENT, refreshAll);
    return () => {
      window.removeEventListener(EXPENSE_SAVED_EVENT, refreshAll);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [refreshAll]);

  async function trackSubscription(sub: Subscription) {
    setTrackingKey(sub.key);
    try {
      const res = await authFetch("/api/projects/expense-tracker/recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: sub.amount,
          currency: base,
          category: sub.category,
          description: sub.description,
          direction: "expense",
          cadence: sub.cadence,
          startDate: sub.nextDate,
          autoPost: false,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Couldn't start tracking that one. Try again in a moment.");
        return;
      }
      fetchInsights();
    } catch {
      // leave it listed
    } finally {
      setTrackingKey(null);
    }
  }

  // Debounce the search box so we don't fire a request on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [view, direction, category, debouncedSearch, range, settled, mine]);

  // Search is always on screen, so the Filters badge counts only the chips —
  // and not a chip group the search is currently speaking for.
  const activeChipFilters = [
    !smart.type && viewPick !== "all",
    !smart.direction && directionPick !== "expense",
    !smart.category && categoryPick !== "",
    !smart.date && range !== "all",
    settled !== "false",
    mine,
  ].filter(Boolean).length;
  const hasActiveFilters = activeChipFilters > 0 || search !== "";

  // New text for the search box, applied at once rather than after the
  // typing debounce: it came from a tap, so there is nothing to wait for.
  function applySearch(next: string) {
    setSearch(next);
    setDebouncedSearch(next.trim());
  }

  function clearFilters() {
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

  async function handleSettlePersonal() {
    // settlePersonal sweeps every active personal row, income included, while
    // summary.totalCount counts spending only — the confirmation used to
    // promise fewer entries than it settled.
    const count =
      (breakdown?.personalActiveCount ?? 0) + (breakdown?.personalActiveIncome ?? 0);
    if (count === 0) return;
    if (
      !await confirmDialog(
        `Settle all ${count} active personal ${count === 1 ? "entry" : "entries"}? Income entries are included. They move to settled history.`
      )
    )
      return;
    setSettling(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/personal/settle`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Settlement failed");
      setPage(1);
      await Promise.all([fetchBreakdown(), fetchExpenses()]);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Settlement failed");
    } finally {
      setSettling(false);
    }
  }

  // Optimistic: the row leaves at once and comes back if the server says no.
  async function handleDelete(e: Expense) {
    if (
      !await confirmDialog(`Delete “${e.description}”?`, {
        title: "Delete expense",
        confirmText: "Delete",
        destructive: true,
      })
    )
      return;
    const index = expenses.findIndex((x) => x._id === e._id);
    const lastOnPage = expenses.length === 1 && page > 1;
    setExpenses((list) => list.filter((x) => x._id !== e._id));
    setTotal((t) => Math.max(0, t - 1));

    const rollback = (message: string) => {
      setExpenses((list) => {
        if (list.some((x) => x._id === e._id)) return list;
        const next = [...list];
        next.splice(index < 0 ? 0 : Math.min(index, next.length), 0, e);
        return next;
      });
      // Resync the count and anything else that moved meanwhile.
      fetchExpenses();
      showAlert(message);
    };

    try {
      const res = await authFetch(`/api/projects/expense-tracker/expenses/${e._id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        rollback(data.error ?? "Couldn't delete the expense");
        return;
      }
      if (lastOnPage) setPage((p) => Math.max(1, p - 1));
      refreshAll();
    } catch {
      rollback("Network error — expense not deleted.");
    }
  }

  function handleRepeat(e: Expense) {
    openAddSheet({
      type: e.type,
      direction: e.direction ?? "expense",
      amount: e.amount,
      currency: e.currency,
      category: e.category,
      description: e.description,
      groupId: e.type === "group" ? e.groupId : undefined,
    });
  }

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
      const res = await authFetch(
        `/api/projects/expense-tracker/expenses/export?${params}`
      );
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `expenses-${localISODate()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showPagination = total > PAGE_SIZE;
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, page * PAGE_SIZE);
  const hasHistory = (breakdown?.personalTotal ?? 0) + (breakdown?.groupTotal ?? 0) > 0;

  return (
    <div className="flex flex-col gap-5">
      {loadError && (
        <div
          role="status"
          className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          Couldn&rsquo;t refresh your analytics. The figures below are the last
          ones that loaded, not current.
        </div>
      )}

      <HomeHero
        forecast={forecast}
        forecastFailed={forecastFailed}
        owed={owed}
        owedLoading={!owed && !breakdownTried}
        base={base}
      />

      {/* Last week's AI check-in: loads by itself, absent until it has one. */}
      <CheckinCard />

      {forecast &&
        (forecast.monthToDate > 0 || forecast.projectedTotal > 0 || forecast.upcomingRecurring > 0) && (
          <ForecastNote forecast={forecast} base={base} />
        )}

      {insights && (
        <InsightCarousel
          insights={insights}
          base={base}
          trackingKey={trackingKey}
          onTrack={trackSubscription}
        />
      )}

      {breakdown ? (
        <BreakdownPanel
          breakdown={breakdown}
          base={base}
          onSettle={handleSettlePersonal}
          settling={settling}
        />
      ) : (
        !breakdownTried && <Skeleton className="h-16 w-full rounded-3xl" />
      )}

      <section aria-labelledby={activityId} className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <h2 id={activityId} className="text-lg font-semibold tracking-tight text-zinc-50">
            Activity
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors sm:hidden",
                filtersOpen || activeChipFilters > 0
                  ? "glass-active text-white"
                  : "border border-white/10 bg-white/[0.05] text-zinc-300"
              )}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              Filters
              {activeChipFilters > 0 && (
                <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-white/20 px-1 text-[11px] tabular-nums">
                  {activeChipFilters}
                  <span className="sr-only"> active</span>
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting || total === 0}
              title="Export the filtered expenses as CSV"
              aria-label={exporting ? "Exporting CSV" : "Export the filtered expenses as CSV"}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-semibold text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
              </svg>
              {exporting ? "Exporting…" : "CSV"}
            </button>
          </div>
        </div>

        <div className="glass flex flex-col gap-3 rounded-3xl p-3 sm:p-4">
          <div className="relative">
            <svg
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
              width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={SMART_SEARCH_HINT}
              aria-label="Search expenses"
              className={cn(
                "min-h-[44px] w-full appearance-none rounded-2xl border border-white/10 bg-white/[0.05] py-2 pl-10 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 hover:border-white/20 focus:border-brand-400/60 [&::-webkit-search-cancel-button]:hidden",
                // Room for the clear button only once there is something to
                // clear; empty, the hint needs the width on a phone.
                search ? "pr-11" : "pr-3"
              )}
            />
            {search && (
              <button
                type="button"
                onClick={() => applySearch("")}
                aria-label="Clear search"
                className="absolute right-0.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center text-zinc-400 transition-colors hover:text-zinc-100"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>

          <SearchChips chips={smart.chips} onRemove={removeSearchChip} />

          <div
            id={filtersId}
            className={cn(
              "flex-wrap items-center gap-x-4 gap-y-3",
              filtersOpen ? "flex splitzy-fade-in" : "hidden",
              "sm:flex"
            )}
          >
            <FilterGroup label="Type" fromSearch={!!smart.type}>
              {(["all", "personal", "group"] as const).map((v) => (
                <FilterChip key={v} active={view === v} onClick={() => pickView(v)}>
                  {v}
                </FilterChip>
              ))}
            </FilterGroup>

            <FilterGroup label="Flow" fromSearch={!!smart.direction}>
              {([
                ["expense", "Expense"],
                ["income", "Income"],
                ["all", "All"],
              ] as const).map(([val, label]) => (
                <FilterChip key={val} active={direction === val} onClick={() => pickDirection(val)}>
                  {label}
                </FilterChip>
              ))}
            </FilterGroup>

            <FilterGroup label="Status">
              {([
                ["false", "Active"],
                ["true", "Settled"],
                ["all", "All"],
              ] as const).map(([val, label]) => (
                <FilterChip key={val} active={settled === val} onClick={() => setSettled(val)}>
                  {label}
                </FilterChip>
              ))}
            </FilterGroup>

            <FilterGroup label="Share">
              <FilterChip active={!mine} onClick={() => setMine(false)}>
                Everyone
              </FilterChip>
              <FilterChip active={mine} onClick={() => setMine(true)}>
                Only mine
              </FilterChip>
            </FilterGroup>

            <FilterGroup label="When" fromSearch={!!smart.date}>
              {RANGES.map((r) => (
                <FilterChip
                  key={r.key}
                  active={!smart.date && range === r.key}
                  onClick={() => pickRange(r.key)}
                >
                  {r.label}
                </FilterChip>
              ))}
            </FilterGroup>

            <div className="flex items-center gap-2">
              <span className="hidden text-[11px] uppercase tracking-wider text-zinc-400 sm:inline">
                Category
              </span>
              {smart.category && <FromSearch />}
              <select
                value={category}
                onChange={(e) => pickCategory(e.target.value)}
                aria-label={smart.category ? "Category, set by your search" : "Category"}
                className={cn(
                  "min-h-[44px] rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 outline-none transition-colors hover:border-white/20 focus:border-brand-400/60 sm:min-h-[36px]",
                  smart.category && "opacity-50"
                )}
              >
                <option value="">All categories</option>
                {/* Income rows carry their own categories (Salary, Refund…),
                    which were absent from this picker — so filtering income by
                    category was impossible. Offer whichever set the active flow
                    filter can actually produce. */}
                {(direction === "income"
                  ? INCOME_CATEGORIES
                  : direction === "all"
                    ? [...CATEGORIES, ...INCOME_CATEGORIES]
                    : CATEGORIES
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3 text-xs font-semibold text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 sm:min-h-[36px]"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
                Clear filters
              </button>
            )}
          </div>
        </div>

        {listReady && (
          <ListSummary
            direction={direction}
            totalAmount={totalAmount}
            myShareAmount={myShareAmount}
            incomeAmount={incomeAmount}
            netAmount={netAmount}
            count={total}
            base={base}
          />
        )}

        {!listReady ? (
          <SkeletonList rows={6} label="Loading expenses" />
        ) : expenses.length === 0 ? (
          loading ? (
            <SkeletonList rows={4} label="Loading expenses" />
          ) : (
            <div className="glass rounded-3xl">
              {hasActiveFilters ? (
                <EmptyState
                  icon={<SearchX />}
                  title="Nothing matches"
                  text="Try a different search, or clear the filters to see everything."
                  action={{ label: "Clear filters", onClick: clearFilters }}
                  secondaryAction={{ label: "Add an expense", onClick: () => openAddSheet() }}
                />
              ) : hasHistory ? (
                <EmptyState
                  icon={<Leaf />}
                  title="All caught up"
                  text="No active expenses right now. Everything older is in settled history."
                  action={{ label: "Add an expense", onClick: () => openAddSheet() }}
                  secondaryAction={{ label: "Show settled", onClick: () => setSettled("true") }}
                />
              ) : (
                <EmptyState
                  icon={<ReceiptText />}
                  title="No expenses yet"
                  text="Add your first one and Splitzy will start showing where your money goes."
                  action={{ label: "Add your first expense", onClick: () => openAddSheet() }}
                />
              )}
            </div>
          )
        ) : (
          <ExpenseDayList
            expenses={expenses}
            base={base}
            userId={user?.userId}
            busy={loading}
            onEdit={setEditingExpense}
            onRepeat={handleRepeat}
            onDelete={handleDelete}
          />
        )}

        {listReady && showPagination && (
          <Pagination
            page={page}
            totalPages={totalPages}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            total={total}
            onChange={setPage}
          />
        )}
      </section>

      {editingExpense && (
        <AddExpenseModal
          editExpense={editingExpense}
          onClose={() => setEditingExpense(null)}
          onSaved={() => {
            setEditingExpense(null);
            refreshAll();
          }}
        />
      )}
    </div>
  );
}

/** Marks a filter group the search box is currently speaking for. */
function FromSearch() {
  return (
    <span aria-hidden="true" className="whitespace-nowrap text-[11px] font-medium text-brand-300">
      from search
    </span>
  );
}

function FilterGroup({
  label,
  fromSearch = false,
  children,
}: {
  label: string;
  /**
   * The search box named this filter ("last month"), so it wins while those
   * words are there. The chips dim and show what the search chose; picking
   * one takes the words back out of the search.
   */
  fromSearch?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={fromSearch ? `${label}, set by your search` : label}
      className="flex items-center gap-2"
    >
      <span aria-hidden="true" className="hidden text-[11px] uppercase tracking-wider text-zinc-400 sm:inline">
        {label}
      </span>
      {fromSearch && <FromSearch />}
      <div className={cn("flex flex-wrap gap-1.5", fromSearch && "opacity-50")}>{children}</div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "min-h-[44px] rounded-full border px-3.5 text-xs font-medium capitalize transition-all duration-300 sm:min-h-[34px]",
        active
          ? "glass-active border-transparent text-white"
          : "border-white/10 bg-white/[0.04] text-zinc-300 backdrop-blur-md hover:bg-white/[0.08] hover:text-zinc-100"
      )}
    >
      {children}
    </button>
  );
}

function Pagination({
  page,
  totalPages,
  rangeStart,
  rangeEnd,
  total,
  onChange,
}: {
  page: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  onChange: (p: number) => void;
}) {
  const pages = pageNumbers(page, totalPages);

  return (
    <nav
      aria-label="Expense pages"
      className="glass flex items-center justify-between gap-3 rounded-2xl px-3 py-2 sm:px-4"
    >
      <div className="text-xs text-zinc-400">
        <span className="font-mono text-zinc-200">
          {rangeStart}–{rangeEnd}
        </span>{" "}
        of <span className="font-mono text-zinc-200">{total}</span>
      </div>
      <div className="flex items-center gap-1">
        <PageBtn
          disabled={page === 1}
          onClick={() => onChange(page - 1)}
          aria-label="Previous page"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </PageBtn>
        {/* Phones get "3 / 12"; the numbered buttons don't fit beside the arrows. */}
        <span className="px-2 text-xs tabular-nums text-zinc-300 sm:hidden">
          {page} / {totalPages}
        </span>
        <span className="hidden items-center gap-1 sm:flex">
          {pages.map((p, i) =>
            p === "…" ? (
              <span key={`ellipsis-${i}`} aria-hidden="true" className="px-2 text-xs text-zinc-500">
                …
              </span>
            ) : (
              <PageBtn
                key={p}
                active={p === page}
                onClick={() => onChange(p)}
                aria-label={`Page ${p}`}
                aria-current={p === page ? "page" : undefined}
              >
                {p}
              </PageBtn>
            )
          )}
        </span>
        <PageBtn
          disabled={page === totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="Next page"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </PageBtn>
      </div>
    </nav>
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
        "inline-flex h-11 min-w-[44px] items-center justify-center rounded-xl px-2 text-xs font-medium transition-all",
        active
          ? "glass-active text-white"
          : "text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100",
        disabled && "cursor-not-allowed opacity-40 hover:bg-transparent hover:text-zinc-300"
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function pageNumbers(current: number, total: number): (number | "…")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | "…")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("…");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push("…");
  pages.push(total);
  return pages;
}
