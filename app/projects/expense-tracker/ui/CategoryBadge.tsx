import type { ReactNode } from "react";
import { cn } from "../../../../lib/utils";
import { categoryColor, categoryIcon } from "../colors";

export type CategoryBadgeSize = "sm" | "md" | "lg";

const ICON: Record<CategoryBadgeSize, number> = { sm: 14, md: 18, lg: 24 };

const TILE: Record<CategoryBadgeSize, string> = {
  sm: "h-7 w-7 rounded-lg text-[14px]",
  md: "h-9 w-9 rounded-[12px] text-[18px]",
  lg: "h-12 w-12 rounded-[16px] text-[24px]",
};

const LABEL: Record<CategoryBadgeSize, string> = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
};

/** "#rrggbb"/"#rgb" with an alpha; anything else is mixed with transparent. */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * A category's Lucide icon in a rounded glass tile tinted with its colour, with an
 * optional label beside it. Without a label the tile is announced as the
 * category name; pass `decorative` when the name is already shown nearby.
 */
export function CategoryBadge({
  category,
  size = "md",
  label,
  decorative = false,
  className,
}: {
  category: string;
  size?: CategoryBadgeSize;
  /** true shows the category name; a node shows that instead. */
  label?: boolean | ReactNode;
  decorative?: boolean;
  className?: string;
}) {
  const color = categoryColor(category);
  const Icon = categoryIcon(category);
  const text = label === true ? category : label || null;
  const tile = (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center leading-none",
        TILE[size],
        !text && className
      )}
      style={{
        background: `linear-gradient(180deg, ${withAlpha(color, 0.3)}, ${withAlpha(color, 0.12)})`,
        border: `1px solid ${withAlpha(color, 0.38)}`,
        boxShadow: `inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 6px 16px -8px ${withAlpha(color, 0.6)}`,
      }}
      {...(text || decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": category })}
    >
      {/* currentColor: tinted per category; light mode darkens it (globals.css). */}
      <Icon className="cat-icon" style={{ width: ICON[size], height: ICON[size] }} strokeWidth={2} />
    </span>
  );
  if (!text) return tile;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      {tile}
      <span className={cn("truncate font-medium text-zinc-200", LABEL[size])}>{text}</span>
    </span>
  );
}
