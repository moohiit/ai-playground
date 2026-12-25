"use client";

import { useState } from "react";
import { ChevronUp, Ellipsis, Sparkles } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { CategoryBadge } from "../../ui";

// Tile captions; the full name is the button's accessible name and tooltip.
// Soft hyphens (\u00ad) let the long ones break cleanly onto a second line.
const SHORT: Record<string, string> = {
  "Food & Groceries": "Groceries",
  "Dining Out & Delivery": "Dining out",
  "Rent & Housing": "Rent",
  "Home & Household": "Home",
  "Mobile & Internet": "Mobile",
  "Travel & Trips": "Travel",
  "Clothing & Footwear": "Clothing",
  "Electronics & Gadgets": "Gadgets",
  "Cosmetics & Personal Care": "Personal care",
  "Fitness & Sports": "Fitness",
  "Kids & Family": "Kids",
  Entertainment: "Entertain\u00adment",
  Subscriptions: "Subscrip\u00adtions",
  "EMI & Loans": "EMI & loans",
  "Taxes & Fees": "Taxes",
  "Gifts & Donations": "Gifts",
  Miscellaneous: "Misc",
  Investments: "Invest\u00adments",
};

/** Tiles shown before "More": three rows of four on a phone, two of six above. */
const COLLAPSED = 11;

/**
 * Categories as a grid of icon tiles. Long lists fold to the first rows plus
 * the current pick, with a More tile for the rest.
 */
export function CategoryGrid({
  categories,
  value,
  onChange,
  autoPicked,
}: {
  categories: readonly string[];
  value: string;
  onChange: (category: string) => void;
  /** The pick came from the person's history rather than a tap. */
  autoPicked?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const foldable = categories.length > COLLAPSED + 1;
  let shown: readonly string[] = categories;
  if (foldable && !expanded) {
    const head = categories.slice(0, COLLAPSED);
    shown = head.includes(value) || !categories.includes(value)
      ? head
      : [...categories.slice(0, COLLAPSED - 1), value];
  }

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span id="splitzy-category-label" className="text-[11px] uppercase tracking-[0.18em] text-zinc-400">
          Category
        </span>
        {autoPicked && (
          <span className="inline-flex items-center gap-1 text-[11px] text-brand-300" aria-live="polite">
            <Sparkles aria-hidden="true" className="h-3 w-3" />
            Picked from your history
          </span>
        )}
      </div>
      <div
        role="group"
        aria-labelledby="splitzy-category-label"
        className="grid grid-cols-4 gap-2 sm:grid-cols-6"
      >
        {shown.map((c) => {
          const on = c === value;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChange(c)}
              aria-pressed={on}
              aria-label={c}
              title={c}
              className={cn(
                "flex min-h-[72px] flex-col items-center justify-start gap-1.5 rounded-2xl border px-1 pb-1.5 pt-2 transition-all duration-200 active:scale-95 motion-reduce:transition-none",
                on
                  ? "glass-active !border-transparent"
                  : "!border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.07]"
              )}
            >
              <CategoryBadge category={c} size="md" decorative />
              <span
                aria-hidden="true"
                className={cn(
                  "line-clamp-2 w-full text-center text-[10.5px] font-medium leading-tight [hyphens:manual]",
                  on ? "text-white" : "text-zinc-300"
                )}
              >
                {SHORT[c] ?? c}
              </span>
            </button>
          );
        })}
        {foldable && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? "Show fewer categories" : "Show all categories"}
            className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed !border-white/15 bg-white/[0.02] px-1 text-zinc-300 transition-colors hover:bg-white/[0.07]"
          >
            <span
              aria-hidden="true"
              className="grid h-9 w-9 place-items-center rounded-[12px] bg-white/[0.06] leading-none"
            >
              {expanded ? <ChevronUp className="h-[18px] w-[18px]" /> : <Ellipsis className="h-[18px] w-[18px]" />}
            </span>
            <span className="text-[10.5px] font-medium">
              {expanded ? "Fewer" : `${categories.length - shown.length} more`}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
