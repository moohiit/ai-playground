import type { ReactNode } from "react";
import { cn } from "../../../../lib/utils";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";

/**
 * Sticky date header for a day-grouped list ("Today · ₹1,240.00"). Pair it
 * with groupByDay(). Sticky only works when no ancestor between it and the
 * scrolling element has overflow set (a card with overflow-hidden stops it).
 * `within="page"` clears the desktop section bar; use "sheet" inside a
 * scrolling modal.
 */
export function DayHeader({
  label,
  total,
  currency = "INR",
  within = "page",
  right,
  className,
}: {
  label: string;
  /** Day total; omit to show nothing on the right. */
  total?: number;
  currency?: string;
  within?: "page" | "sheet";
  /** Replaces the total, e.g. a count or a custom figure. */
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "splitzy-day-header sticky z-10 flex min-h-[32px] items-center justify-between gap-3 rounded-xl px-3 py-1.5",
        within === "page" ? "top-[env(safe-area-inset-top)] sm:top-[80px]" : "top-0",
        className
      )}
    >
      <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-zinc-300">{label}</h3>
      {right ?? (total !== undefined && (
        <span className="text-xs font-medium tabular-nums text-zinc-400">
          {formatMoney(total, currency)}
        </span>
      ))}
    </div>
  );
}
