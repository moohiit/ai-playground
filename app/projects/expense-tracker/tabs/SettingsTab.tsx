"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Settings } from "lucide-react";
import { BrowserNotifications } from "../components/BrowserNotifications";
import { cn } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { invalidatePrefs } from "../prefs";
import {
  SUPPORTED_CURRENCIES,
  currencySymbol,
} from "../../../../modules/expense-tracker/currencies";
import { showAlert, confirmDialog } from "../dialog";
import { Avatar, EmptyState, Skeleton } from "../ui";
import { ActionButton, TabHeader } from "../components/tabs/TabChrome";
import {
  disableLock,
  enableLock,
  isLockEnabled,
  lockSupport,
  verifyLock,
  type LockSupport,
} from "../components/shell/webLock";

type Prefs = {
  baseCurrency: string;
  locale: string;
  weekStart: number;
  upiId?: string | null;
  /** Missing from servers that predate the weekly check-in. */
  weeklyCheckinPush?: boolean;
};

export function SettingsTab() {
  const { authFetch, user, logout } = useAuth();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingBase, setSavingBase] = useState(false);
  const [savingWeek, setSavingWeek] = useState(false);
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [upiText, setUpiText] = useState("");
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiNote, setUpiNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const loadPrefs = useCallback(() => {
    setLoading(true);
    authFetch("/api/projects/expense-tracker/prefs")
      .then((r) => r.json())
      .then((d) => {
        setPrefs(d.prefs ?? null);
        setUpiText(d.prefs?.upiId ?? "");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [authFetch]);

  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);

  async function patch(body: Record<string, unknown>) {
    const res = await authFetch("/api/projects/expense-tracker/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Failed to save");
    return data.prefs as Prefs;
  }

  async function changeBase(next: string) {
    if (!prefs || next === prefs.baseCurrency) return;
    setSavingBase(true);
    setNote(null);
    const prev = prefs.baseCurrency;
    try {
      const updated = await patch({ baseCurrency: next });
      setPrefs(updated);
      // Every other tab reads the base currency from the session cache.
      invalidatePrefs();
      setNote(
        `Done — everything now shows in ${next}. Your existing entries were converted from ${prev}.`
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't change base currency.");
    } finally {
      setSavingBase(false);
    }
  }

  async function saveUpi() {
    if (!prefs) return;
    const next = upiText.trim();
    if (next === (prefs.upiId ?? "")) return;
    setSavingUpi(true);
    setUpiNote(null);
    try {
      const updated = await patch({ upiId: next || null });
      setPrefs(updated);
      setUpiText(updated.upiId ?? "");
      setUpiNote(
        next
          ? "Saved — friends who owe you in rupee groups can now pay you by UPI in one tap."
          : "Removed. Nobody will see a UPI ID for you."
      );
    } catch (e) {
      setUpiNote(e instanceof Error ? e.message : "Couldn't save your UPI ID.");
    } finally {
      setSavingUpi(false);
    }
  }

  async function changeWeekStart(next: 0 | 1) {
    if (!prefs || next === prefs.weekStart) return;
    setSavingWeek(true);
    try {
      const updated = await patch({ weekStart: next });
      setPrefs(updated);
    } catch {
      /* keep previous */
    } finally {
      setSavingWeek(false);
    }
  }

  async function toggleCheckinPush() {
    if (!prefs) return;
    const next = !(prefs.weeklyCheckinPush ?? true);
    setSavingCheckin(true);
    setPrefs({ ...prefs, weeklyCheckinPush: next });
    try {
      setPrefs(await patch({ weeklyCheckinPush: next }));
    } catch {
      setPrefs((p) => (p ? { ...p, weeklyCheckinPush: !next } : p));
    } finally {
      setSavingCheckin(false);
    }
  }

  async function deleteAccount() {
    if (
      !await confirmDialog(
        "Permanently delete your account and all your data? Your personal expenses are deleted; groups you created pass to another member, or are deleted if no one else is in them. This cannot be undone."
      )
    )
      return;
    setDeleting(true);
    try {
      const res = await authFetch("/api/auth/account", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Failed to delete account");
      logout();
      window.location.href = "/login";
    } catch (e) {
      showAlert(e instanceof Error ? e.message : "Failed to delete account");
      setDeleting(false);
    }
  }

  if (loading && !prefs) {
    return (
      <div role="status" aria-label="Loading settings" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass rounded-2xl p-5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="mt-2 h-3 w-full max-w-md" />
            <Skeleton className="mt-4 h-11 w-48 rounded-xl" />
          </div>
        ))}
        <span className="sr-only">Loading settings…</span>
      </div>
    );
  }

  if (!prefs) {
    return (
      <div className="glass rounded-[28px]">
        <EmptyState
          icon={<Settings />}
          title="Couldn't load your settings"
          text="Check your connection and try again."
          action={{ label: "Try again", onClick: loadPrefs }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <TabHeader title="Settings" subtitle="Make Splitzy work the way you like." />

      {/* Base currency */}
      <SettingCard
        title="Base currency"
        description="Every total and report shows in this currency. Changing it converts all your existing entries at today's exchange rates."
      >
        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={prefs.baseCurrency}
              disabled={savingBase}
              onChange={(e) => changeBase(e.target.value)}
              aria-label="Base currency"
              className="min-h-[44px] appearance-none rounded-xl border border-zinc-800 bg-zinc-950/70 py-2 pl-3 pr-9 text-sm font-medium text-zinc-100 outline-none transition-colors hover:border-zinc-600 focus:border-brand-500 disabled:opacity-50"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {currencySymbol(c)} {c}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            />
          </div>
          {savingBase && (
            <span role="status" className="text-xs text-zinc-400">Converting your entries…</span>
          )}
        </div>
        {note && (
          <p role="status" className="mt-3 rounded-xl bg-brand-500/15 px-3 py-2 text-xs text-brand-200">
            {note}
          </p>
        )}
      </SettingCard>

      {/* Browser notifications */}
      <SettingCard
        title="Browser notifications"
        description="Get group activity, reminders and budget alerts in this browser, even when Splitzy isn't open. Set separately for each browser you use."
      >
        <BrowserNotifications />
      </SettingCard>

      {/* App lock for this browser */}
      {user && (
        <SettingCard
          title="App lock"
          description="Ask for Face ID, Touch ID or your device's screen lock when Splitzy opens in this browser, and after 30 seconds away. Set separately for each browser you use."
        >
          <AppLockSetting userId={user.userId} />
        </SettingCard>
      )}

      {/* Weekly AI check-in push */}
      <SettingCard
        title="Weekly check-in"
        description="Every Monday morning, a short note from your AI coach about last week's spending, on your phone and in browsers where notifications are on. It still shows on Home either way."
      >
        <PrefSwitch
          label="Weekly check-in notification"
          on={prefs.weeklyCheckinPush ?? true}
          busy={savingCheckin}
          onToggle={toggleCheckinPush}
        />
      </SettingCard>

      {/* Week start */}
      <SettingCard
        title="Week starts on"
        description="Used by weekly views and reports."
      >
        <div role="radiogroup" aria-label="Week starts on" className="inline-flex gap-1 rounded-xl bg-black/20 p-1">
          {([
            [1, "Monday"],
            [0, "Sunday"],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              role="radio"
              aria-checked={prefs.weekStart === val}
              disabled={savingWeek}
              onClick={() => changeWeekStart(val)}
              className={cn(
                "min-h-[44px] rounded-lg px-5 text-sm font-medium transition-all disabled:opacity-50",
                prefs.weekStart === val
                  ? "glass-active text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        title="UPI ID (optional)"
        description="Only people who owe you in a rupee group see it, on their Settle up row, so they can pay you in one tap."
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={upiText}
            onChange={(e) => setUpiText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && saveUpi()}
            placeholder="name@okhdfcbank"
            autoComplete="off"
            spellCheck={false}
            aria-label="UPI ID"
            className="min-h-[44px] w-64 max-w-full rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none"
          />
          <ActionButton
            onClick={saveUpi}
            disabled={savingUpi || upiText.trim() === (prefs.upiId ?? "")}
          >
            {savingUpi ? "Saving…" : "Save"}
          </ActionButton>
        </div>
        {upiNote && <p role="status" className="mt-2 text-xs text-zinc-300">{upiNote}</p>}
      </SettingCard>

      {/* Account / danger zone */}
      <section
        aria-labelledby="settings-account"
        className="glass relative overflow-hidden rounded-2xl p-5"
        style={{ borderColor: "rgba(255, 107, 138, 0.28)" }}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#ff6b8a]/50 to-transparent" />
        <div className="flex items-center gap-3">
          {user && <Avatar name={user.name || user.email} id={user.userId} size="lg" decorative />}
          <div className="min-w-0">
            <h3 id="settings-account" className="text-base font-semibold text-zinc-100">
              {user?.name || "Account"}
            </h3>
            {user?.email && (
              <p className="truncate text-xs text-zinc-400">Signed in as {user.email}</p>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ActionButton variant="glass" onClick={logout}>
            Log out
          </ActionButton>
          <ActionButton variant="danger" onClick={deleteAccount} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete account"}
          </ActionButton>
        </div>
        <p className="mt-3 max-w-prose text-[11px] text-zinc-400">
          Deleting your account permanently removes your personal expenses. Groups
          you created pass to another member, or are deleted if no one else is in
          them. This cannot be undone.
        </p>
      </section>
    </div>
  );
}

/**
 * App lock for this browser (see components/shell/webLock). Turning it on
 * saves a passkey on the device; turning it off asks for the same check
 * first, so only the owner can remove it.
 */
function AppLockSetting({ userId }: { userId: string }) {
  const [support, setSupport] = useState<LockSupport | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setOn(isLockEnabled(userId));
    lockSupport().then(setSupport);
  }, [userId]);

  async function toggle() {
    setBusy(true);
    setNote(null);
    if (on) {
      if (await verifyLock(userId)) {
        disableLock(userId);
        setOn(false);
        setNote(
          "App lock is off. The “Splitzy app lock” passkey stays on this device until you remove it in your Passwords settings."
        );
      } else {
        setNote("Unlock first to turn this off.");
      }
    } else if (await enableLock(userId)) {
      setOn(true);
      setNote("On. This browser will ask the next time Splitzy opens.");
    } else {
      setNote("That didn’t finish. Try again.");
    }
    setBusy(false);
  }

  if (support === null) return <p className="text-sm text-zinc-500">Checking this browser…</p>;
  if (support !== "ok" && !on) {
    return (
      <p className="text-sm text-zinc-400">
        {support === "insecure"
          ? "Not available here: it needs a secure (https) connection."
          : "Not available here: this browser or device has no Face ID, Touch ID or screen lock that websites can use."}
      </p>
    );
  }
  return (
    <div>
      <PrefSwitch label="App lock" on={on} busy={busy} onToggle={toggle} />
      <p role="status" className="mt-2 min-h-[1rem] text-xs leading-relaxed text-zinc-400">
        {note ?? ""}
      </p>
    </div>
  );
}

/** An iPhone-style switch with a 44px tap target, matching BrowserNotifications. */
function PrefSwitch({
  label,
  on,
  busy,
  onToggle,
}: {
  label: string;
  on: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        aria-busy={busy}
        disabled={busy}
        onClick={onToggle}
        className="group relative -ml-1 inline-flex h-11 w-[60px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className={cn(
            "relative block h-[30px] w-[50px] rounded-full transition-colors duration-200 motion-reduce:transition-none group-focus-visible:ring-2 group-focus-visible:ring-brand-400/70",
            on
              ? "bg-gradient-to-r from-brand-500 to-fuchsia-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
              : "bg-white/[0.12] ring-1 ring-inset ring-white/10"
          )}
        >
          <span
            className={cn(
              "absolute top-[3px] h-6 w-6 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.3)] transition-[left] duration-200 motion-reduce:transition-none",
              on ? "left-[23px]" : "left-[3px]"
            )}
          />
        </span>
      </button>
      <span className="text-sm text-zinc-300" aria-hidden="true">
        {on ? "On" : "Off"}
      </span>
    </div>
  );
}

function SettingCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="glass relative overflow-hidden rounded-2xl p-5">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-400/50 to-transparent" />
      <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
      <p className="mb-4 mt-0.5 max-w-prose text-xs leading-relaxed text-zinc-400">{description}</p>
      {children}
    </section>
  );
}
