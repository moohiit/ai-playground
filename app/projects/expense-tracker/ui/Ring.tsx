"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { cn } from "../../../../lib/utils";
import { useReducedMotion } from "./motion";

export type RingSize = "sm" | "md" | "lg" | "xl";

const DIMENSIONS: Record<RingSize, { px: number; stroke: number }> = {
  sm: { px: 56, stroke: 6 },
  md: { px: 96, stroke: 9 },
  lg: { px: 140, stroke: 12 },
  xl: { px: 184, stroke: 14 },
};

const OVER: [string, string] = ["#ff6b8a", "#ff8fab"];

/**
 * A progress ring: `value` is a fraction (0.42 = 42%). At or past 1 the ring
 * closes; past 1 it turns rose. Children sit in the centre. The arc sweeps
 * in on mount unless the user prefers reduced motion.
 */
export function Ring({
  value,
  size = "md",
  thickness,
  colors = ["#8b7cff", "#5ee7ff"],
  label,
  children,
  className,
}: {
  value: number;
  size?: RingSize | number;
  thickness?: number;
  /** Gradient start and end for the arc while under 1. */
  colors?: [string, string];
  /** Spoken description, e.g. "62% of the monthly budget used". */
  label?: string;
  children?: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  // useId gives ":r1:", and colons inside url(#…) are not resolved reliably.
  const gradientId = `ring${useId().replace(/:/g, "")}`;
  const [drawn, setDrawn] = useState(false);

  // One frame at zero, then the real value, so the stroke transition plays.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const dims = typeof size === "number" ? { px: size, stroke: Math.max(4, Math.round(size / 11)) } : DIMENSIONS[size];
  const px = dims.px;
  const stroke = thickness ?? dims.stroke;
  const r = (px - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const over = safe > 1;
  const fraction = Math.min(1, safe);
  const shown = drawn || reduced ? fraction : 0;
  const [from, to] = over ? OVER : colors;
  const pct = Math.round(safe * 100);

  return (
    <div
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: px, height: px }}
    >
      <svg
        width={px}
        height={px}
        viewBox={`0 0 ${px} ${px}`}
        role="img"
        aria-label={label ?? `${pct}%`}
        className="absolute inset-0 -rotate-90"
        style={over ? { filter: "drop-shadow(0 0 10px rgba(255, 107, 138, 0.45))" } : undefined}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle
          cx={px / 2}
          cy={px / 2}
          r={r}
          fill="none"
          stroke="rgba(255, 255, 255, 0.09)"
          strokeWidth={stroke}
        />
        {fraction > 0 && (
          <circle
            cx={px / 2}
            cy={px / 2}
            r={r}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - shown)}
            style={{
              transition: reduced
                ? undefined
                : "stroke-dashoffset 1.1s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.4s ease",
            }}
          />
        )}
      </svg>
      {children != null && <div className="relative flex flex-col items-center text-center">{children}</div>}
    </div>
  );
}
