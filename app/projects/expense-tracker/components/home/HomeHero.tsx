"use client";

import { useId, useMemo, useState } from "react";
import { Leaf, Sparkles, Zap } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { Avatar, AvatarStack, Ring, Skeleton, headlineMoney } from "../../ui";
import type { MyBalances } from "../../types";
import { navigateTo } from "./events";
import type { Forecast } from "./types";
import { useCountUp } from "./useCountUp";

const OWED = "#5cf2b5";
const OWE = "#ff6b8a";

/** Long figures step down a size so they stay inside the ring. */
function figureSize(text: string): string {
  if (text.length <= 7) return "text-[32px]";
  if (text.length <= 9) return "text-[27px]";
  return "text-[22px]";
}

/**
 * "This month": one ring for spend against the overall monthly budget (or,
 * without a budget, how far through the month we are), the figure counting
 * up in the middle, and the owe/owed line under it.
 */
export function HomeHero({
  forecast,
  forecastFailed,
  owed,
  owedLoading,
  base,
}: {
  forecast: Forecast | null;
  /** The forecast request failed, so stop showing the placeholder. */
  forecastFailed: boolean;
  owed: MyBalances | null;
  /** Balances are still on their way; false with no `owed` means they failed. */
  owedLoading: boolean;
  base: string;
}) {
  const titleId = useId();
  const now = useMemo(() => new Date(), []);
  const day = forecast?.daysElapsed ?? now.getDate();
  const daysInMonth =
    forecast?.daysInMonth ?? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthName = now.toLocaleDateString("en-IN", { month: "long" });
  const spent = forecast?.monthToDate ?? 0;
  const budget = forecast?.overallBudget ?? null;
  const hasBudget = budget != null && budget > 0;
  const monthFraction = Math.min(1, day / daysInMonth);
  const ratio = hasBudget ? spent / budget : monthFraction;
  const animated = useCountUp(spent);
  const loading = !forecast && !forecastFailed;

  const shownFigure = forecast ? headlineMoney(animated, base) : "—";
  const finalFigure = forecast ? headlineMoney(spent, base) : "not available";
  const pct = Math.round(ratio * 100);

  // Amber as the budget nears its end; Ring itself turns rose once it's past.
  const ringColors: [string, string] | undefined = !hasBudget
    ? ["#5ee7ff", OWED]
    : ratio >= 0.9 && ratio <= 1
      ? ["#ffc46b", "#ff9b6b"]
      : undefined;
  const ringLabel = hasBudget
    ? `${pct}% of your ${headlineMoney(budget, base)} monthly budget spent`
    : `${Math.round(monthFraction * 100)}% of ${monthName} gone. No monthly budget set.`;

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      className="glass relative overflow-hidden rounded-[28px] p-5 sm:p-6"
    >
      {/* Soft glow behind the ring, tinted by how the month is going. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full opacity-60 blur-3xl sm:left-36"
        style={{
          background:
            hasBudget && ratio > 1
              ? "radial-gradient(circle, rgba(255,107,138,0.35), transparent 70%)"
              : "radial-gradient(circle, rgba(139,124,255,0.38), rgba(94,231,255,0.12) 55%, transparent 72%)",
        }}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-zinc-50">
            This month
          </h2>
          <p className="text-xs text-zinc-400">{monthName} · your personal spending</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium tabular-nums text-zinc-300">
          Day {day} of {daysInMonth}
        </span>
      </div>

      <div className="relative mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-8">
        {loading ? (
          <Skeleton circle className="h-[184px] w-[184px] shrink-0" />
        ) : (
          <Ring value={ratio} size="xl" colors={ringColors} label={ringLabel}>
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-400">
              Spent
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "font-semibold leading-tight tabular-nums text-zinc-50 [text-shadow:0_0_22px_rgba(139,124,255,0.45)]",
                figureSize(headlineMoney(spent, base))
              )}
            >
              {shownFigure}
            </span>
            <span className="sr-only">{finalFigure}</span>
            <span className="text-xs tabular-nums text-zinc-400">
              {hasBudget ? `of ${headlineMoney(budget, base)}` : "so far"}
            </span>
          </Ring>
        )}

        <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-1.5 text-center sm:items-start sm:text-left">
          {loading ? (
            <>
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3.5 w-56" />
              <span className="sr-only">Loading this month&rsquo;s figures…</span>
            </>
          ) : !forecast ? (
            <p className="text-sm text-zinc-400">
              Couldn&rsquo;t load this month&rsquo;s spending just now. The ring shows how
              far through {monthName} we are.
            </p>
          ) : hasBudget ? (
            <BudgetStatus
              spent={spent}
              budget={budget}
              ratio={ratio}
              monthFraction={monthFraction}
              daysLeft={Math.max(1, daysInMonth - day + 1)}
              base={base}
            />
          ) : (
            <>
              <p className="text-base font-semibold text-zinc-100">No monthly budget yet</p>
              <p className="max-w-xs text-sm text-zinc-400">
                The ring shows how far through {monthName} we are. Set a budget and it
                will track your spending instead.
              </p>
              <button
                type="button"
                onClick={() => navigateTo("Budgets")}
                className="mt-2 min-h-[44px] rounded-xl border border-white/10 bg-white/[0.07] px-4 text-sm font-semibold text-zinc-100 transition-all hover:bg-white/[0.12] active:scale-[0.97]"
              >
                Set a monthly budget
              </button>
            </>
          )}
        </div>
      </div>

      {owed ? (
        <BalanceStrip owed={owed} base={base} />
      ) : (
        owedLoading && <Skeleton className="relative mt-5 h-[52px] w-full rounded-2xl" />
      )}
    </section>
  );
}

function BudgetStatus({
  spent,
  budget,
  ratio,
  monthFraction,
  daysLeft,
  base,
}: {
  spent: number;
  budget: number;
  ratio: number;
  monthFraction: number;
  daysLeft: number;
  base: string;
}) {
  const left = budget - spent;
  if (left < 0) {
    return (
      <>
        <p className="text-base font-semibold" style={{ color: OWE }}>
          {headlineMoney(-left, base)} over budget
        </p>
        <p className="max-w-xs text-sm text-zinc-400">
          You&rsquo;ve spent {Math.round(ratio * 100)}% of your {headlineMoney(budget, base)}{" "}
          budget. Holding back on extras for the rest of the month will help.
        </p>
      </>
    );
  }
  // Spending no faster than the month is passing counts as on track.
  const onTrack = ratio <= monthFraction + 0.02;
  return (
    <>
      <p className="text-base font-semibold" style={{ color: OWED }}>
        {headlineMoney(left, base)} left to spend
      </p>
      <p className="max-w-xs text-sm text-zinc-400">
        {daysLeft > 1
          ? `About ${headlineMoney(left / daysLeft, base)} a day for the next ${daysLeft} days.`
          : "Last day of the month."}
      </p>
      <span
        className={cn(
          "mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
          onTrack ? "bg-[#5cf2b5]/10 text-[#5cf2b5]" : "bg-amber-400/10 text-amber-300"
        )}
      >
        {onTrack ? (
          <Leaf aria-hidden="true" className="h-3.5 w-3.5" />
        ) : (
          <Zap aria-hidden="true" className="h-3.5 w-3.5" />
        )}
        {onTrack ? "Nicely on track" : "Spending a little fast"}
      </span>
    </>
  );
}

function Chevron({ open }: { open?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0 text-zinc-500 transition-transform duration-300", open && "rotate-90")}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

/** "You owe ₹x · You're owed ₹y", tapping through to Groups, with who's who on demand. */
function BalanceStrip({ owed, base }: { owed: MyBalances; base: string }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const any = owed.iOwe > 0 || owed.owedToMe > 0;
  const groups = owed.byGroup.length;
  const notesOwed = owed.notes?.owedToMe ?? 0;
  const notesOwe = owed.notes?.iOwe ?? 0;
  const footnoteText = [
    groups > 0 ? `across ${groups} ${groups === 1 ? "group" : "groups"}` : null,
    notesOwed > 0 || notesOwe > 0
      ? `includes ${[
          notesOwed > 0 && `${formatMoney(notesOwed, base)} owed to you`,
          notesOwe > 0 && `${formatMoney(notesOwe, base)} you owe`,
        ]
          .filter(Boolean)
          .join(" and ")} from money notes`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const footnote = footnoteText && footnoteText[0].toUpperCase() + footnoteText.slice(1);

  return (
    <div className="relative mt-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.04]">
      <button
        type="button"
        onClick={() => navigateTo("Groups")}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.06]"
      >
        {any ? (
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm text-zinc-300">
            <span>
              You owe{" "}
              <strong
                className="font-semibold tabular-nums"
                style={{ color: owed.iOwe > 0 ? OWE : undefined }}
              >
                {headlineMoney(owed.iOwe, base)}
              </strong>
            </span>
            <span aria-hidden="true" className="text-zinc-600">
              ·
            </span>
            <span>
              You&rsquo;re owed{" "}
              <strong
                className="font-semibold tabular-nums"
                style={{ color: owed.owedToMe > 0 ? OWED : undefined }}
              >
                {headlineMoney(owed.owedToMe, base)}
              </strong>
            </span>
          </span>
        ) : (
          <span className="flex-1 text-sm text-zinc-300">
            All settled up with everyone{" "}
            <Sparkles aria-hidden="true" className="inline h-3.5 w-3.5 align-[-2px] text-brand-300" />
          </span>
        )}
        <span className="sr-only">. Open Groups</span>
        <Chevron />
      </button>

      {owed.byPerson.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={open ? "Hide who owes what" : `See who owes what (${owed.byPerson.length})`}
            className="flex min-h-[44px] w-full items-center justify-between gap-3 border-t border-white/[0.06] px-4 text-xs text-zinc-400 transition-colors hover:text-zinc-200"
          >
            <span className="flex items-center gap-2.5">
              <AvatarStack
                people={owed.byPerson.map((p) => ({ name: p.name, id: p.id }))}
                max={4}
                size="xs"
              />
              <span>{open ? "Hide" : "See who"}</span>
            </span>
            <Chevron open={open} />
          </button>
          {open && (
            <ul id={listId} className="splitzy-fade-in flex flex-col gap-2 px-4 pb-3 pt-1">
              {owed.byPerson.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5">
                  <Avatar name={p.name} id={p.id} size="sm" decorative />
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">{p.name}</span>
                  <span
                    className="text-sm font-semibold tabular-nums"
                    style={{ color: p.net > 0 ? OWED : OWE }}
                  >
                    {p.net > 0 ? "owes you " : "you owe "}
                    {formatMoney(Math.abs(p.net), base)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {footnote && (
        <p className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-zinc-400">
          {footnote}
        </p>
      )}
    </div>
  );
}
