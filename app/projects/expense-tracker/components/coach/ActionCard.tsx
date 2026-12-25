"use client";

import { Check, Loader2, ReceiptText, Repeat, Target, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import type { ActionRun } from "./useCoachChat";
import type { CoachAction, CoachActionKind } from "./stream";

const KIND: Record<CoachActionKind, { icon: LucideIcon; tab: string; place: string }> = {
  set_budget: { icon: Wallet, tab: "Budgets", place: "Budgets" },
  create_goal: { icon: Target, tab: "Goals", place: "Goals" },
  add_recurring: { icon: Repeat, tab: "Recurring", place: "Recurring" },
  add_expense: { icon: ReceiptText, tab: "Home", place: "Home" },
};

/**
 * Something the coach offers to do: what it is, the details, and Confirm /
 * Dismiss. Nothing is saved until Confirm.
 */
export function ActionCard({
  action,
  run,
  onConfirm,
  onDismiss,
  onOpen,
}: {
  action: CoachAction;
  run?: ActionRun;
  onConfirm: () => void;
  onDismiss: () => void;
  /** Opens the screen the action changed. */
  onOpen?: (tab: string) => void;
}) {
  const kind = KIND[action.kind];
  const Icon = kind.icon;
  const running = run?.phase === "running";
  const titleId = `coach-action-${action.id}`;

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "splitzy-pop-in w-full rounded-2xl px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]",
        action.status === "done"
          ? "bg-emerald-500/[0.08] ring-1 ring-emerald-400/25"
          : action.status === "dismissed"
            ? "bg-white/[0.04]"
            : "bg-white/[0.07] ring-1 ring-brand-400/25"
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/35 to-fuchsia-500/25 text-brand-200"
        >
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p
            id={titleId}
            className={cn(
              "text-sm font-semibold",
              action.status === "dismissed" ? "text-zinc-400 line-through decoration-zinc-500/60" : "text-zinc-100"
            )}
          >
            {action.title}
          </p>
          {action.lines.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs leading-relaxed text-zinc-400">
              {action.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {action.status === "done" ? (
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <p role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Check aria-hidden="true" className="h-4 w-4" />
            Done
          </p>
          {onOpen && (
            <button
              type="button"
              onClick={() => onOpen(kind.tab)}
              className="min-h-[44px] rounded-xl px-3 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.06] hover:text-brand-200"
            >
              Open {kind.place}
            </button>
          )}
        </div>
      ) : action.status === "dismissed" ? (
        <p className="mt-2 text-xs text-zinc-500">Dismissed</p>
      ) : (
        <>
          {run?.phase === "error" && (
            <p role="alert" className="mt-2.5 text-xs leading-relaxed text-rose-300">
              {run.message}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onConfirm}
              disabled={running}
              aria-label={`Confirm: ${action.title}`}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-br from-brand-500 to-brand-600 px-4 text-sm font-semibold text-white shadow-[0_8px_20px_-12px_rgba(99,102,241,0.9)] transition-transform active:scale-[0.97] disabled:opacity-60 motion-reduce:active:scale-100"
            >
              {running && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}
              {running ? "Saving…" : "Confirm"}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              disabled={running}
              aria-label={`Dismiss: ${action.title}`}
              className="min-h-[44px] rounded-xl bg-white/[0.06] px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
            >
              Dismiss
            </button>
          </div>
        </>
      )}
    </section>
  );
}
