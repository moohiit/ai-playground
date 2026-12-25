import { Compass, Leaf, Telescope, TriangleAlert } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { headlineMoney } from "../../ui";
import type { Forecast } from "./types";

/**
 * The month-end outlook in plain words. Secondary to the hero: small, and
 * only rose when spending has actually passed the budget — a projection
 * that might go over is a gentle amber nudge.
 */
export function ForecastNote({ forecast, base }: { forecast: Forecast; base: string }) {
  const now = new Date();
  const lastDay = forecast.daysInMonth ?? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthEnd = `${lastDay} ${now.toLocaleDateString("en-IN", { month: "short" })}`;
  const budget = forecast.overallBudget;
  const hasBudget = budget != null && budget > 0;
  const overNow = hasBudget && forecast.monthToDate > budget;
  const mayGoOver = hasBudget && !overNow && (forecast.projectedVsBudget ?? 0) > 0;

  const tone = overNow ? "over" : mayGoOver ? "nudge" : hasBudget ? "fine" : "plain";
  const Icon = overNow ? TriangleAlert : mayGoOver ? Compass : hasBudget ? Leaf : Telescope;

  return (
    <section
      aria-label="Month-end outlook"
      className="glass relative flex items-start gap-3 overflow-hidden rounded-2xl px-4 py-3.5"
    >
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.07]",
          tone === "over" && "text-[#ff8fab]",
          tone === "nudge" && "text-amber-300",
          tone === "fine" && "text-[#5cf2b5]",
          tone === "plain" && "text-brand-300"
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
          Month-end outlook
        </p>
        <p className="mt-0.5 text-sm text-zinc-200">
          At this pace you&rsquo;ll spend about{" "}
          <strong
            className={cn("font-semibold tabular-nums", tone === "over" ? "text-[#ff6b8a]" : "text-zinc-50")}
          >
            {headlineMoney(forecast.projectedTotal, base)}
          </strong>{" "}
          by {monthEnd}.
        </p>
        {hasBudget && (
          <p
            className={cn(
              "mt-0.5 text-xs",
              tone === "over" && "text-[#ff8fab]",
              tone === "nudge" && "text-amber-300",
              tone === "fine" && "text-[#5cf2b5]"
            )}
          >
            {overNow
              ? `You've already gone ${headlineMoney(forecast.monthToDate - budget, base)} past your ${headlineMoney(budget, base)} budget.`
              : mayGoOver
                ? `That's about ${headlineMoney(forecast.projectedVsBudget ?? 0, base)} more than your ${headlineMoney(budget, base)} budget. Easing off a little keeps you inside it.`
                : `Comfortably inside your ${headlineMoney(budget, base)} budget.`}
          </p>
        )}
        {forecast.upcomingRecurring > 0 && (
          <p className="mt-0.5 text-xs text-zinc-400">
            Plus {headlineMoney(forecast.upcomingRecurring, base)} in recurring bills still due.
          </p>
        )}
      </div>
    </section>
  );
}
