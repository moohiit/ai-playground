"use client";

import { useEffect, useState } from "react";
import { celebrate } from "../../ui";

/** "YYYY-MM" of the local calendar month. */
export function localMonth(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// setTimeout overflows past 2^31-1 ms (~24.8 days) and fires at once.
const MAX_TIMEOUT = 2_147_483_647;

/**
 * The current local month, kept fresh: it flips at midnight on the 1st, and
 * is re-read whenever the page comes back into view, since iPhone Safari
 * freezes timers on a backgrounded tab.
 */
export function useCurrentMonth(): string {
  const [month, setMonth] = useState(localMonth);

  useEffect(() => {
    const refresh = () => setMonth(localMonth());
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const wait = next.getTime() - now.getTime() + 1000;
    const timer = wait < MAX_TIMEOUT ? window.setTimeout(refresh, wait) : undefined;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [month]);

  return month;
}

type BudgetOutcome = { status: "ok" | "warn" | "over" };

/**
 * A month "came in under budget" when it is over, something was spent in it
 * (so months before the user started don't count), and no budget reached
 * its limit — the same line the "over" status draws.
 */
export function cameInUnderBudget(
  month: string,
  currentMonth: string,
  budgets: readonly BudgetOutcome[],
  totalSpent: number
): boolean {
  return (
    month < currentMonth &&
    budgets.length > 0 &&
    totalSpent > 0 &&
    budgets.every((b) => b.status !== "over")
  );
}

// Fallback when storage is unavailable (private mode, quota), so one visit
// still celebrates only once.
const celebratedThisSession = new Set<string>();

/** Confetti for an under-budget month, at most once per month per user. */
export function celebrateUnderBudgetOnce(userId: string, month: string, monthName: string): void {
  const key = `splitzy:under-budget:${userId}:${month}`;
  if (celebratedThisSession.has(key)) return;
  celebratedThisSession.add(key);
  try {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, String(Date.now()));
  } catch {
    // Storage blocked: the in-memory set above still stops repeats.
  }
  celebrate({ message: `Under budget in ${monthName} 🎉` });
}
