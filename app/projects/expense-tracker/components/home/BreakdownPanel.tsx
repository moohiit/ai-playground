"use client";

import { useId, useState } from "react";
import { ChartPie } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { headlineMoney } from "../../ui";
import type { Breakdown } from "./types";

/**
 * Personal / group / all totals folded into one quiet row. The summary and
 * the Settle button stay visible; the full figures open on demand.
 */
export function BreakdownPanel({
  breakdown: b,
  base,
  onSettle,
  settling,
}: {
  breakdown: Breakdown;
  base: string;
  onSettle: () => void;
  settling: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const canSettle = b.personalActiveCount + b.personalActiveIncome > 0;

  return (
    <section aria-label="Active totals" className="glass rounded-3xl">
      <div className="flex items-center gap-2 p-2 pl-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 text-left"
        >
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-brand-300"
          >
            <ChartPie className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Active totals</span>
            <span className="block truncate text-xs text-zinc-400">
              Personal {headlineMoney(b.personalActive, base)} · Group{" "}
              {headlineMoney(b.groupActive, base)}
            </span>
          </span>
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
        </button>
        {canSettle && (
          <button
            type="button"
            onClick={onSettle}
            disabled={settling}
            aria-label="Settle all active personal entries"
            className="min-h-[44px] shrink-0 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/20 disabled:opacity-50"
          >
            {settling ? "Settling…" : "Settle personal"}
          </button>
        )}
      </div>

      {open && (
        <div id={panelId} className="splitzy-fade-in border-t border-white/[0.06] px-4 pb-4 pt-3">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-brand-400" /> Overall
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> My share
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Block
              title="Personal · all yours"
              base={base}
              activeAmount={b.personalActive}
              activeCount={b.personalActiveCount}
              totalAmount={b.personalTotal}
              since={b.lastPersonalSettle}
            />
            <Block
              title="Group"
              base={base}
              activeAmount={b.groupActive}
              activeCount={b.groupActiveCount}
              activeMine={b.groupActiveMine}
              totalAmount={b.groupTotal}
              totalMine={b.groupTotalMine}
            />
            <Block
              title="All"
              base={base}
              activeAmount={b.personalActive + b.groupActive}
              activeCount={b.personalActiveCount + b.groupActiveCount}
              activeMine={b.personalActiveMine + b.groupActiveMine}
              totalAmount={b.personalTotal + b.groupTotal}
              totalMine={b.allTotalMine}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function Block({
  title,
  base,
  activeAmount,
  activeCount,
  activeMine,
  totalAmount,
  totalMine,
  since,
}: {
  title: string;
  base: string;
  activeAmount: number;
  activeCount: number;
  activeMine?: number;
  totalAmount: number;
  totalMine?: number;
  since?: string | null;
}) {
  return (
    <div className="rounded-2xl bg-white/[0.035] p-3">
      <h3 className="text-xs font-semibold text-zinc-200">{title}</h3>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <Figure
          label="Active"
          overall={formatMoney(activeAmount, base)}
          mine={activeMine === undefined ? undefined : formatMoney(activeMine, base)}
          hint={`${activeCount} ${activeCount === 1 ? "entry" : "entries"}${
            since
              ? ` · since ${new Date(since).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
              : ""
          }`}
        />
        <Figure
          label="Total"
          overall={formatMoney(totalAmount, base)}
          mine={totalMine === undefined ? undefined : formatMoney(totalMine, base)}
          hint="all time"
        />
      </div>
    </div>
  );
}

// Overall (brand) vs my share (emerald), matching the legend above.
function Figure({
  label,
  overall,
  mine,
  hint,
}: {
  label: string;
  overall: string;
  mine?: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wider text-zinc-400">{label}</div>
      <div className="mt-0.5 text-sm font-bold tabular-nums text-brand-300 [overflow-wrap:anywhere] sm:text-base">
        {overall}
      </div>
      {mine !== undefined && (
        <div className="mt-0.5 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
          <span className="text-xs font-semibold tabular-nums text-emerald-300 [overflow-wrap:anywhere]">
            {mine}
          </span>
          <span className="text-[11px] text-zinc-400">mine</span>
        </div>
      )}
      {hint && <div className="mt-0.5 text-[11px] text-zinc-400">{hint}</div>}
    </div>
  );
}
