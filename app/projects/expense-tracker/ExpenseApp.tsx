"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "../../../lib/utils";
import { useAuth } from "../../../lib/authContext";
import { Dashboard } from "./tabs/Dashboard";
import { GroupsTab } from "./tabs/GroupsTab";
import { AccountsTab } from "./tabs/AccountsTab";
import { BudgetsTab } from "./tabs/BudgetsTab";
import { RecurringTab } from "./tabs/RecurringTab";
import { GoalsTab } from "./tabs/GoalsTab";
import { CoachTab } from "./tabs/CoachTab";
import { ReportsTab } from "./tabs/ReportsTab";
import { SettingsTab } from "./tabs/SettingsTab";
import { WarrantyTab } from "./tabs/WarrantyTab";
import { NotesTab } from "./tabs/NotesTab";
import { DialogHost } from "./dialog";
import { CelebrateHost } from "./ui/celebrate";
import { prefersReducedMotion, withViewTransition } from "./ui";
import { PushBanner } from "./components/PushBanner";
import { AddExpenseModal, type AddExpensePrefill } from "./components/AddExpenseModal";
import { AddFab } from "./components/shell/AddFab";
import { FirstRunIntro } from "./components/shell/FirstRunIntro";
import { HomeScreenTip } from "./components/shell/HomeScreenTip";
import { AndroidAppTip } from "./components/shell/AndroidAppTip";
import { WhatsNew } from "./components/shell/WhatsNew";
import { AppLock } from "./components/shell/AppLock";
import { useAnySheetOpen } from "./components/shell/useAnySheetOpen";
import {
  GROUP_CONTEXT_EVENT,
  NAVIGATE_EVENT,
  OPEN_ADD_EVENT,
  onSplitzyEvent,
  type GroupContextDetail,
  type NavigateDetail,
  type OpenAddDetail,
} from "./components/shell/events";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../modules/expense-tracker/schemas";
import { SUPPORTED_CURRENCIES } from "../../../modules/expense-tracker/currencies";
import { installWebErrorReporting, setWebScreen } from "./errorReporting";

const TABS = [
  { id: "Dashboard", icon: DashboardIcon },
  { id: "Accounts", icon: AccountsIcon },
  { id: "Budgets", icon: BudgetsIcon },
  { id: "Goals", icon: GoalsIcon },
  { id: "Recurring", icon: RecurringIcon },
  { id: "Coach", icon: CoachIcon },
  { id: "Groups", icon: GroupsIcon },
  { id: "Reports", icon: ReportsIcon },
  { id: "Warranties", icon: WarrantyIcon },
  { id: "Notes", icon: NotesIcon },
  { id: "Settings", icon: SettingsIcon },
] as const;
type Tab = (typeof TABS)[number]["id"];

// The phone tab bar shows these four plus More (the rest live in a sheet).
const PHONE_TABS = ["Dashboard", "Groups", "Budgets", "Notes"] as const;

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const validGroupId = (id: unknown): string | undefined =>
  typeof id === "string" && OBJECT_ID.test(id) ? id : undefined;

/** A "splitzy:open-add" prefill reduced to fields the sheet can actually save. */
function cleanPrefill(raw: unknown, inGroup: boolean): AddExpensePrefill | undefined {
  if (!raw || typeof raw !== "object") return inGroup ? { type: "group", direction: "expense" } : undefined;
  const r = raw as Record<string, unknown>;
  const out: AddExpensePrefill = {};
  if (r.direction === "expense" || r.direction === "income") out.direction = r.direction;
  if (r.type === "personal" || r.type === "group") out.type = r.type;
  // Inside a group it can only be a group expense.
  if (inGroup) {
    out.type = "group";
    out.direction = "expense";
  }
  if (typeof r.description === "string" && r.description.trim()) {
    out.description = r.description.slice(0, 200);
  }
  const amount = Number(r.amount);
  if (Number.isFinite(amount) && amount > 0) out.amount = Math.round(amount * 100) / 100;
  const categories: readonly string[] = out.direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
  if (typeof r.category === "string" && categories.includes(r.category)) out.category = r.category;
  if (typeof r.currency === "string" && (SUPPORTED_CURRENCIES as readonly string[]).includes(r.currency)) {
    out.currency = r.currency;
  }
  if (typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) out.date = r.date;
  return Object.keys(out).length > 0 ? out : undefined;
}

type AddRequest = { key: number; groupId?: string; prefill?: AddExpensePrefill };

function MoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
      <circle cx="5" cy="12" r="1.2" />
    </svg>
  );
}

/** Four glows drifting behind the app — see .splitzy-aurora in globals.css. */
function Aurora() {
  return (
    <div className="splitzy-aurora" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}

export function ExpenseApp() {
  const { user, loading, logout } = useAuth();

  // Splitzy's own error log: report crashes, tagged with the open tab.
  useEffect(() => {
    installWebErrorReporting();
  }, []);
  const [tab, setTab] = useState<Tab>("Dashboard");
  // iPhone: the More sheet behind the fifth tab.
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    setWebScreen(tab);
  }, [tab]);
  // A clicked notification names a tab and, for group pushes, a group.
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  // The tab content's entrance: none after a View Transition (that already
  // animated the swap), a quick fade where the browser has no transitions.
  // Opacity only: a transform here would re-anchor `fixed` children.
  const [enterClass, setEnterClass] = useState("splitzy-fade-in");
  const switchTab = useCallback((id: Tab) => {
    const viewTransition =
      typeof document !== "undefined" &&
      typeof document.startViewTransition === "function" &&
      !prefersReducedMotion();
    withViewTransition(() => {
      setEnterClass(viewTransition ? "" : "splitzy-fade-in");
      setTab(id);
      setMoreOpen(false);
    });
  }, []);

  // The one add sheet, opened by the + button, the intro, or any tab via
  // "splitzy:open-add". The group page reports the group it shows
  // ("splitzy:group-context") so the + adds straight into it.
  const [addRequest, setAddRequest] = useState<AddRequest | null>(null);
  const [groupContext, setGroupContext] = useState<string | null>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const groupContextRef = useRef(groupContext);
  groupContextRef.current = groupContext;
  const openAdd = useCallback((detail: OpenAddDetail = {}) => {
    const groupId =
      validGroupId(detail.groupId) ??
      // Some callers tuck the group into the prefill instead.
      validGroupId((detail.prefill as { groupId?: unknown } | undefined)?.groupId) ??
      (tabRef.current === "Groups" ? groupContextRef.current ?? undefined : undefined);
    setMoreOpen(false);
    setAddRequest({ key: Date.now(), groupId, prefill: cleanPrefill(detail.prefill, !!groupId) });
  }, []);
  const closeAdd = useCallback(() => setAddRequest(null), []);

  useEffect(() => {
    const offOpen = onSplitzyEvent<OpenAddDetail>(OPEN_ADD_EVENT, (d) => openAdd(d ?? {}));
    const offGroup = onSplitzyEvent<GroupContextDetail>(GROUP_CONTEXT_EVENT, (d) =>
      setGroupContext(validGroupId(d?.groupId) ?? null)
    );
    const offNav = onSplitzyEvent<NavigateDetail & { groupId?: string }>(NAVIGATE_EVENT, (d) => {
      const name = d?.tab === "Home" ? "Dashboard" : d?.tab;
      const match = TABS.find((t) => t.id === name);
      if (!match) return;
      const group = validGroupId(d.groupId);
      if (group) setOpenGroupId(group);
      switchTab(match.id);
    });
    return () => {
      offOpen();
      offGroup();
      offNav();
    };
  }, [openAdd, switchTab]);

  const anySheetOpen = useAnySheetOpen();
  const [introVisible, setIntroVisible] = useState(false);

  // The More sheet closes on Escape like every other sheet.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  useEffect(() => {
    const go = (tabName: string | null, group: string | null) => {
      const match = TABS.find((t) => t.id === tabName);
      if (!match) return;
      setTab(match.id);
      setOpenGroupId(group && /^[a-f0-9]{24}$/i.test(group) ? group : null);
    };

    // Opened fresh from a notification: /projects/expense-tracker?tab=…&group=…
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab")) {
      go(params.get("tab"), params.get("group"));
      // One-shot: drop the params so a reload doesn't jump back here.
      window.history.replaceState(null, "", window.location.pathname);
    }

    // Already open: the service worker focuses this tab and says where to go.
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "splitzy-navigate") go(e.data.tab ?? null, e.data.group ?? null);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-500">
        <Spinner /> Loading...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="splitzy">
      <Aurora />
      <div className="glass relative overflow-hidden rounded-3xl p-12 text-center">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500/10 blur-3xl" />
        <div className="relative">
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-500/30 bg-brand-500/10">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-brand-500">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <p className="mb-5 text-sm text-zinc-300">
            Sign in to track your expenses, create groups, and view reports.
          </p>
          <a
            href={`/login?redirect=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname : "/")}`}
            className="group relative inline-flex items-center gap-2 overflow-hidden rounded-lg bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-500/30 transition-transform hover:scale-[1.03]"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            Sign in / Create account
            <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </a>
        </div>
      </div>
      </div>
    );
  }

  return (
    // Liquid Glass (redesign, Dec 2026): an aurora fixed behind the app, and a
    // glass tab bar — floating at the bottom on phones, sticky at the top on
    // larger screens. pb-28 keeps the last card clear of the phone bar.
    <div className="splitzy splitzy-app relative flex flex-col gap-6">
      <Aurora />

      {/* Tablet and desktop: every section in one sticky glass bar. */}
      <nav
        aria-label="Splitzy sections"
        // Named so a View Transition leaves the bars in place and only the
        // page content cross-fades.
        style={{ viewTransitionName: "splitzy-topnav" }}
        className="glass sticky top-3 z-40 hidden gap-1 overflow-x-auto rounded-2xl p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex"
      >
        {TABS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            onClick={() => switchTab(id)}
            aria-current={tab === id ? "page" : undefined}
            className={cn(
              "relative flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all duration-300",
              tab === id
                ? "glass-active text-white"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            )}
          >
            <Icon />
            <span>{id}</span>
          </button>
        ))}
      </nav>

      {/* iPhone: a glass tab bar docked to the bottom edge — four
          sections and More, like the app — with the rest in a sheet. */}
      <nav
        aria-label="Splitzy sections"
        style={{ viewTransitionName: "splitzy-tabbar" }}
        className="splitzy-tabbar glass fixed inset-x-0 z-40 flex px-2 pt-1.5 sm:hidden"
      >
        {PHONE_TABS.map((id) => {
          const Icon = TABS.find((t) => t.id === id)!.icon;
          return (
            <button
              key={id}
              onClick={() => switchTab(id)}
              aria-current={tab === id ? "page" : undefined}
              className={cn(
                "flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10.5px] font-semibold transition-all duration-300",
                tab === id ? "glass-active text-white" : "text-zinc-400 active:scale-95"
              )}
            >
              <Icon />
              <span>{id === "Dashboard" ? "Home" : id}</span>
            </button>
          );
        })}
        <button
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          className={cn(
            "flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10.5px] font-semibold transition-all duration-300",
            moreOpen || !PHONE_TABS.includes(tab as (typeof PHONE_TABS)[number])
              ? "glass-active text-white"
              : "text-zinc-400 active:scale-95"
          )}
        >
          <MoreIcon />
          <span>{PHONE_TABS.includes(tab as (typeof PHONE_TABS)[number]) ? "More" : tab}</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-30 sm:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
          <div
            role="dialog"
            aria-label="More sections"
            onClick={(e) => e.stopPropagation()}
            className="splitzy-sheet glass-strong absolute inset-x-3 bottom-[calc(max(calc(env(safe-area-inset-bottom)-16px),6px)+60px)] animate-fade-up rounded-[28px] p-3"
          >
            <div className="grid grid-cols-3 gap-2">
              {TABS.filter((t) => !PHONE_TABS.includes(t.id as (typeof PHONE_TABS)[number])).map(
                ({ id, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => switchTab(id)}
                    aria-current={tab === id ? "page" : undefined}
                    className={cn(
                      "flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl text-xs font-medium transition-all",
                      tab === id
                        ? "glass-active text-white"
                        : "bg-white/[0.04] text-zinc-300 active:scale-95"
                    )}
                  >
                    <Icon />
                    <span>{id}</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Outside the keyed wrapper below, so switching tabs does not remount it. */}
      {tab === "Dashboard" && <PushBanner />}

      <div key={tab} className={enterClass || undefined}>
        {tab === "Dashboard" && <Dashboard />}
        {tab === "Accounts" && <AccountsTab />}
        {tab === "Budgets" && <BudgetsTab />}
        {tab === "Goals" && <GoalsTab />}
        {tab === "Recurring" && <RecurringTab />}
        {tab === "Coach" && <CoachTab />}
        {tab === "Groups" && (
          <GroupsTab openGroupId={openGroupId} onOpened={() => setOpenGroupId(null)} />
        )}
        {tab === "Reports" && <ReportsTab />}
        {tab === "Warranties" && <WarrantyTab />}
        {tab === "Notes" && <NotesTab />}
        {tab === "Settings" && <SettingsTab />}
      </div>
      {/* Room to scroll the last row out from under the floating +. */}
      <div aria-hidden="true" className="h-14 shrink-0 sm:h-16" />
      {/* Not on Notes: it has its own add buttons, and the + covered the rows' menus. */}
      {!anySheetOpen && !moreOpen && !addRequest && tab !== "Notes" && (
        <AddFab
          onPress={() => openAdd()}
          label={tab === "Groups" && groupContext ? "Add an expense to this group" : "Add an expense"}
        />
      )}

      {addRequest && (
        <AddExpenseModal
          key={addRequest.key}
          preselectedGroupId={addRequest.groupId}
          prefill={addRequest.prefill}
          onClose={closeAdd}
          onSaved={closeAdd}
        />
      )}

      <FirstRunIntro
        userId={user.userId}
        suppressed={!!addRequest}
        onAddExpense={() => openAdd()}
        onGoToGroups={() => switchTab("Groups")}
        onVisibleChange={setIntroVisible}
      />
      <HomeScreenTip suppressed={anySheetOpen || moreOpen || !!addRequest || introVisible} />
      <AndroidAppTip aboveTabBar suppressed={anySheetOpen || moreOpen || !!addRequest || introVisible} />
      {/* Once per release, on Home, for people who were already using Splitzy. */}
      <WhatsNew
        userId={user.userId}
        introVisible={introVisible}
        suppressed={anySheetOpen || moreOpen || !!addRequest || introVisible || tab !== "Dashboard"}
      />

      <DialogHost />
      <CelebrateHost />
      {/* Face ID / screen-lock cover, for people who turned App lock on here. */}
      <AppLock userId={user.userId} onSignOut={logout} />
    </div>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function DashboardIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="9" />
      <rect x="14" y="3" width="7" height="5" />
      <rect x="14" y="12" width="7" height="9" />
      <rect x="3" y="16" width="7" height="5" />
    </svg>
  );
}

function AccountsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function BudgetsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
      <path d="M22 12A10 10 0 0 0 12 2v10z" />
    </svg>
  );
}

function RecurringIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 2.1 21 6l-4 3.9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <path d="M7 21.9 3 18l4-3.9" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

function GoalsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function CoachIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function GroupsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function ReportsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  );
}

function WarrantyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function NotesIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}
