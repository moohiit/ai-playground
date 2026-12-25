"use client";

import { useMemo, type ReactNode } from "react";
import { Lock, Pencil, Repeat, Trash2 } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { currencySymbol, formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { CategoryBadge, DayHeader, RowMenu, groupByDay, type RowMenuItem } from "../../ui";
import { rowMyShare, type Expense } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The expense list, grouped by day under sticky headers. A day's total is
 * what it cost me (personal rows in full, my split of group rows), with
 * income shown beside it. Tapping a row edits it; ⋯ has Edit, Repeat, Delete.
 */
export function ExpenseDayList({
  expenses,
  base,
  userId,
  busy,
  onEdit,
  onRepeat,
  onDelete,
}: {
  expenses: Expense[];
  base: string;
  userId?: string;
  /** A refetch is under way: dim the rows rather than swap in placeholders. */
  busy?: boolean;
  onEdit: (e: Expense) => void;
  onRepeat: (e: Expense) => void;
  onDelete: (e: Expense) => void;
}) {
  const days = useMemo(() => groupByDay(expenses, (e) => e.date), [expenses]);

  return (
    <div
      aria-busy={busy || undefined}
      className={cn("flex flex-col gap-4 transition-opacity duration-200", busy && "opacity-60")}
    >
      {days.map((day) => {
        let spent = 0;
        let income = 0;
        for (const e of day.items) {
          const amount = e.amountBase ?? e.amount;
          if (e.direction === "income") income += amount;
          else spent += rowMyShare(e, userId) ?? amount;
        }
        return (
          <div key={day.key || "none"}>
            <DayHeader
              label={day.label}
              currency={base}
              right={<DayTotal spent={round2(spent)} income={round2(income)} base={base} />}
            />
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {day.items.map((e) => (
                <ExpenseRow
                  key={e._id}
                  expense={e}
                  base={base}
                  userId={userId}
                  onEdit={() => onEdit(e)}
                  onRepeat={() => onRepeat(e)}
                  onDelete={() => onDelete(e)}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function DayTotal({ spent, income, base }: { spent: number; income: number; base: string }) {
  if (spent <= 0 && income <= 0) return null;
  return (
    <span className="flex items-baseline gap-2 text-xs font-medium tabular-nums">
      {spent > 0 && (
        <span className="text-zinc-300">
          <span className="sr-only">Spent </span>
          {formatMoney(spent, base)}
        </span>
      )}
      {income > 0 && (
        <span className="text-[#5cf2b5]">
          <span className="sr-only">Income </span>+{formatMoney(income, base)}
        </span>
      )}
    </span>
  );
}

function ExpenseRow({
  expense: e,
  base,
  userId,
  onEdit,
  onRepeat,
  onDelete,
}: {
  expense: Expense;
  base: string;
  userId?: string;
  onEdit: () => void;
  onRepeat: () => void;
  onDelete: () => void;
}) {
  const income = e.direction === "income";
  const share = rowMyShare(e, userId);
  // Settled rows are part of a recorded settlement; the API refuses to edit
  // or delete them, so only Repeat is offered.
  const locked = !!e.settledAt;
  const amount = e.amountBase ?? e.amount;
  const foreign = !!e.currency && e.currency !== base;
  const splitNames = e.splitAmong?.map((m) => m.name) ?? [];
  const paidByMe = !!userId && e.paidBy?.id === userId;

  const who = income
    ? "Income"
    : e.type === "group"
      ? paidByMe
        ? "You paid"
        : `${e.paidBy?.name ?? "Someone"} paid`
      : "Personal";

  const content: ReactNode = (
    <>
      <CategoryBadge category={e.category} size="md" decorative />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[15px] font-medium text-zinc-100">{e.description}</span>
          {locked && <LockIcon />}
        </span>
        <span
          className="truncate text-xs text-zinc-400"
          title={splitNames.length > 0 ? `Split among ${splitNames.join(", ")}` : undefined}
        >
          {e.category} · {who}
          {e.type === "group" && splitNames.length > 0 && (
            <>
              <span className="sm:hidden"> · {splitNames.length} people</span>
              <span className="hidden sm:inline"> · with {splitNames.join(", ")}</span>
            </>
          )}
          {locked && e.settledAt && (
            <>
              {" · settled "}
              {new Date(e.settledAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
            </>
          )}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end text-right">
        <span
          className={cn(
            "text-[15px] font-semibold tabular-nums",
            income ? "text-[#5cf2b5]" : "text-zinc-50"
          )}
        >
          {income ? "+" : ""}
          {formatMoney(amount, base)}
        </span>
        {foreign && (
          <span className="text-[10px] tabular-nums text-zinc-400">
            {currencySymbol(e.currency!)}
            {e.amount.toFixed(2)} {e.currency}
          </span>
        )}
        {share !== null &&
          (share === 0 ? (
            <span className="text-[11px] text-zinc-400">not yours</span>
          ) : (
            <span className="text-[11px] tabular-nums">
              <span className="font-semibold text-emerald-300">{formatMoney(share, base)}</span>{" "}
              <span className="text-zinc-400">yours</span>
            </span>
          ))}
      </span>
    </>
  );

  const items: RowMenuItem[] = locked
    ? [
        { label: "Repeat", icon: <Repeat />, onSelect: onRepeat },
        { label: "Settled · locked", icon: <Lock />, onSelect: () => {}, disabled: true },
      ]
    : [
        { label: "Edit", icon: <Pencil />, onSelect: onEdit },
        { label: "Repeat", icon: <Repeat />, onSelect: onRepeat },
        { label: "Delete", icon: <Trash2 />, onSelect: onDelete, destructive: true },
      ];

  const inner = "flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 pl-3 text-left";

  return (
    <li className="splitzy-fade-in">
      <div className="flex items-center rounded-2xl border border-white/[0.06] bg-white/[0.035] pr-1 transition-colors hover:bg-white/[0.06]">
        {locked ? (
          <div className={inner}>{content}</div>
        ) : (
          <button
            type="button"
            onClick={onEdit}
            className={cn(inner, "transition-transform active:scale-[0.99]")}
          >
            <span className="sr-only">Edit </span>
            {content}
          </button>
        )}
        <RowMenu label={`Actions for ${e.description}`} title={e.description} items={items} />
      </div>
    </li>
  );
}

function LockIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label="Settled"
      className="shrink-0 text-zinc-500"
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
