import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "../../../../lib/utils";

export type EmptyStateAction = { label: string; onClick: () => void };

/**
 * A friendly "nothing here yet": a glowing glass orb holding a Lucide icon,
 * a title, a line of text and one primary button.
 */
export function EmptyState({
  icon = <Sparkles />,
  title,
  text,
  action,
  secondaryAction,
  compact = false,
  className,
}: {
  /** A Lucide icon element, e.g. <Wallet />; the orb sizes and tints it. */
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  /** Smaller orb and padding, for use inside a card. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "splitzy-pop-in flex flex-col items-center text-center",
        compact ? "gap-2 px-4 py-6" : "gap-3 px-6 py-10",
        className
      )}
    >
      <div className={cn("splitzy-empty-orb glass relative grid place-items-center rounded-full", compact ? "h-16 w-16" : "h-24 w-24")}>
        <span
          aria-hidden="true"
          className={cn(
            "relative grid place-items-center leading-none text-brand-200",
            compact ? "[&_svg]:h-7 [&_svg]:w-7" : "[&_svg]:h-10 [&_svg]:w-10"
          )}
        >
          {icon}
        </span>
      </div>
      <h3 className={cn("mt-1 font-semibold text-zinc-100", compact ? "text-sm" : "text-base")}>
        {title}
      </h3>
      {text && (
        <p className={cn("max-w-xs leading-relaxed text-zinc-400", compact ? "text-xs" : "text-sm")}>
          {text}
        </p>
      )}
      {(action || secondaryAction) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="min-h-[44px] rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition-transform active:scale-[0.97]"
            >
              {action.label}
            </button>
          )}
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
