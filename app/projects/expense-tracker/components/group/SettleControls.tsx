"use client";

import { useId, useState } from "react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import type { Settlement } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Identifies one transfer of the settle-up plan. */
export const settleKey = (s: Settlement) => `${s.from.id}→${s.to.id}`;

/** Reminders are rate-limited server-side to one per 24h per debt. */
export function recentlyReminded(at?: string | null): boolean {
  return !!at && Date.now() - new Date(at).getTime() < DAY_MS;
}

/**
 * Opens the phone's UPI app with payee, amount and a note filled in. Only
 * present on the viewer's own debts in INR groups (the server sends toUpi).
 */
export function upiHref(s: Settlement, groupName: string): string | null {
  if (!s.toUpi) return null;
  return `upi://pay?pa=${encodeURIComponent(s.toUpi)}&pn=${encodeURIComponent(
    s.to.name
  )}&am=${s.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Splitzy · ${groupName}`)}`;
}

export const actionBtn =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";

/**
 * "Pay via UPI". Desktop browsers have no UPI handler, hence the ID beside
 * it from sm up when `showId` is set.
 */
export function UpiPayLink({
  settlement: s,
  groupName,
  onStart,
  showId = false,
  primary = false,
}: {
  settlement: Settlement;
  groupName: string;
  /** The link was followed; the page offers to record the payment on return. */
  onStart: (s: Settlement) => void;
  showId?: boolean;
  primary?: boolean;
}) {
  const href = upiHref(s, groupName);
  if (!href) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <a
        href={href}
        onClick={() => onStart(s)}
        aria-label={`Pay ${s.to.name} ${formatMoney(s.amount, "INR")} via UPI`}
        className={cn(
          actionBtn,
          primary
            ? "bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 text-white shadow-lg shadow-brand-500/30"
            : "bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
        )}
      >
        <UpiIcon />
        Pay via UPI
      </a>
      {showId && (
        <span className="hidden font-mono text-[11px] text-zinc-400 sm:inline" title="UPI ID">
          {s.toUpi}
        </span>
      )}
    </span>
  );
}

/**
 * The amount editor behind "Settle": pre-filled with the full figure; lower
 * it to record a part-payment. The row stays, smaller, until it's all paid.
 */
export function SettleAmountForm({
  settlement: s,
  cur,
  busy,
  onSubmit,
  onCancel,
  className,
}: {
  settlement: Settlement;
  cur: string;
  /** Another payment is being recorded. */
  busy: boolean;
  onSubmit: (amount: number) => void;
  onCancel: () => void;
  className?: string;
}) {
  const inputId = useId();
  const errorId = useId();
  const [amountText, setAmountText] = useState(() => String(Math.round(s.amount * 100) / 100));
  const parsed = Number(amountText);
  const valid = Number.isFinite(parsed) && parsed > 0 && parsed <= s.amount + 0.005;
  const showError = !valid && amountText !== "";

  return (
    <form
      className={cn(
        "splitzy-fade-in flex basis-full flex-wrap items-center gap-2 rounded-2xl bg-white/[0.04] p-2.5",
        className
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit(Math.min(Math.round(parsed * 100) / 100, s.amount));
      }}
    >
      <label className="text-xs text-zinc-300" htmlFor={inputId}>
        Amount paid
      </label>
      <input
        id={inputId}
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0.01"
        max={s.amount}
        autoFocus
        value={amountText}
        onChange={(e) => setAmountText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            // Close the editor, not a sheet or page underneath.
            e.stopPropagation();
            onCancel();
          }
        }}
        aria-invalid={showError || undefined}
        aria-describedby={showError ? errorId : undefined}
        className="min-h-[44px] w-32 rounded-xl bg-black/30 px-3 font-mono text-sm text-zinc-100 outline-none ring-1 ring-white/10 focus:ring-2 focus:ring-emerald-400/60"
      />
      <button
        type="submit"
        disabled={!valid || busy}
        className={cn(actionBtn, "bg-emerald-400 text-black shadow-lg shadow-emerald-500/20")}
      >
        Record
      </button>
      <button
        type="button"
        onClick={onCancel}
        className={cn(actionBtn, "font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100")}
      >
        Cancel
      </button>
      {showError && (
        <span id={errorId} className="basis-full text-xs text-[#ff6b8a]">
          Between 0.01 and {formatMoney(s.amount, cur)}
        </span>
      )}
      {valid && parsed < s.amount - 0.005 && (
        <span className="basis-full text-xs text-zinc-400">
          Part-payment: {formatMoney(s.amount - parsed, cur)} stays owed.
        </span>
      )}
    </form>
  );
}

function UpiIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4 20-7z" />
    </svg>
  );
}
