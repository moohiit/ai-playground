"use client";

import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../../../../lib/utils";

/**
 * A glass card that is one row until it is opened: "Settled · 11" with a
 * chevron. The whole header toggles it; `action` (e.g. "Clear done") sits
 * in the header and keeps its own click.
 */
export function CollapsibleCard({
  label,
  count,
  open,
  onToggle,
  action,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  /** A control shown in the header, before the chevron. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const panelId = useId();
  return (
    <section className="glass overflow-hidden rounded-2xl">
      <div className="relative flex min-h-[48px] items-center gap-1 pl-4 pr-3">
        <h3 className="min-w-0 flex-1">
          {/* The ::after stretches the button over the whole header, chevron
              included, so the row is one target. */}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            className="w-full py-2 text-left text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400 outline-none transition-colors after:absolute after:inset-0 after:rounded-2xl hover:text-zinc-200 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-400/70"
          >
            {label} · {count}
          </button>
        </h3>
        {action && <div className="relative z-[1] shrink-0">{action}</div>}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-180"
          )}
        />
      </div>
      {open && (
        <div id={panelId} className="border-t border-white/[0.06]">
          {children}
        </div>
      )}
    </section>
  );
}

/** The last row of a long list: "Show all 42". */
export function ShowAllRow({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[44px] w-full border-t border-white/[0.06] px-3 text-xs font-medium text-brand-300 transition-colors hover:bg-white/[0.05] hover:text-brand-200"
    >
      Show all {count}
    </button>
  );
}
