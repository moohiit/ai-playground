import type { CSSProperties } from "react";
import { cn } from "../../../../lib/utils";

/**
 * A placeholder bar with a light sweeping across it (.splitzy-skeleton in
 * globals.css; static under reduced motion). Size it with className, e.g.
 * <Skeleton className="h-4 w-32" />. Hidden from screen readers: wrap a
 * group of them in SkeletonCard/SkeletonList, or give the container
 * aria-busy, so "Loading" is announced once.
 */
export function Skeleton({
  className,
  circle = false,
  style,
}: {
  className?: string;
  circle?: boolean;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("splitzy-skeleton block", circle ? "rounded-full" : "rounded-lg", className)}
      style={style}
    />
  );
}

/** A glass card of placeholder lines, standing in for a stat or chart card. */
export function SkeletonCard({
  lines = 3,
  className,
  label = "Loading",
}: {
  lines?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("glass rounded-2xl p-5", className)}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-8 w-40 rounded-xl" />
      <div className="mt-5 flex flex-col gap-2.5">
        {Array.from({ length: Math.max(0, lines) }, (_, i) => (
          <Skeleton key={i} className="h-3" style={{ width: `${88 - ((i * 23) % 45)}%` }} />
        ))}
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  );
}

/** Rows shaped like expense rows: badge, two lines, an amount. */
export function SkeletonList({
  rows = 5,
  className,
  label = "Loading",
}: {
  rows?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: Math.max(0, rows) }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 rounded-2xl bg-white/[0.035] px-3.5 py-3"
          // Later rows fade, as if the list trails off.
          style={{ opacity: Math.max(0.35, 1 - i * 0.12) }}
        >
          <Skeleton className="h-9 w-9 shrink-0 rounded-[12px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3.5" style={{ width: `${70 - ((i * 17) % 30)}%` }} />
            <Skeleton className="h-2.5" style={{ width: `${42 - ((i * 11) % 18)}%` }} />
          </div>
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
