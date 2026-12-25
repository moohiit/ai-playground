"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../../../../../lib/authContext";
import { CategoryBadge } from "../../ui";
import { shortMoney } from "./amount";

export type RecentEntry = {
  description: string;
  amount: number;
  category: string;
  currency: string;
  direction: "expense" | "income";
};

const MAX_CHIPS = 8;

/**
 * The person's latest entries, newest first, one per description (so a daily
 * chai shows once). Fetched once per sheet; empty until it loads or if it fails.
 */
export function useRecentEntries(enabled: boolean): RecentEntry[] {
  const { authFetch } = useAuth();
  const [entries, setEntries] = useState<RecentEntry[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authFetch("/api/projects/expense-tracker/expenses?limit=40&page=1&direction=all&settled=all")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !Array.isArray(d?.expenses)) return;
        const seen = new Set<string>();
        const out: RecentEntry[] = [];
        for (const e of d.expenses as Record<string, unknown>[]) {
          const description = typeof e.description === "string" ? e.description.trim() : "";
          const amount = Number(e.amount);
          const key = description.toLowerCase();
          if (!description || !(amount > 0) || seen.has(key)) continue;
          seen.add(key);
          out.push({
            description,
            amount,
            category: typeof e.category === "string" ? e.category : "",
            currency: typeof e.currency === "string" ? e.currency : "INR",
            direction: e.direction === "income" ? "income" : "expense",
          });
        }
        setEntries(out);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return entries;
}

/** One-tap repeats of recent entries, in a row that scrolls sideways. */
export function RecentChips({
  entries,
  direction,
  onPick,
}: {
  entries: RecentEntry[];
  direction: "expense" | "income";
  onPick: (entry: RecentEntry) => void;
}) {
  const list = entries.filter((e) => e.direction === direction).slice(0, MAX_CHIPS);
  if (list.length === 0) return null;
  return (
    <div>
      <div id="splitzy-recent-label" className="mb-2 text-[11px] uppercase tracking-[0.18em] text-zinc-400">
        Recent
      </div>
      <ul
        aria-labelledby="splitzy-recent-label"
        className="-mx-5 flex snap-x gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden"
      >
        {list.map((e) => {
          const money = shortMoney(e.amount, e.currency);
          return (
            <li key={e.description.toLowerCase()} className="shrink-0 snap-start">
              <button
                type="button"
                onClick={() => onPick(e)}
                aria-label={`Use ${e.description}, ${money}`}
                className="glass flex min-h-[44px] items-center gap-2 rounded-full py-1 pl-1.5 pr-3.5 text-sm transition-transform duration-200 active:scale-95 motion-reduce:transition-none"
              >
                <CategoryBadge category={e.category || "Miscellaneous"} size="sm" decorative className="!rounded-full" />
                <span className="max-w-[9rem] truncate font-medium text-zinc-100">{e.description}</span>
                <span className="tabular-nums text-zinc-400">{money}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
