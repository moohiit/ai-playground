"use client";

import { useMemo } from "react";
import { Pencil, Repeat, Trash2, Undo2 } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { SPLIT_LABEL } from "../../splits";
import { Avatar, AvatarStack, CategoryBadge, DayHeader, RowMenu, groupByDay } from "../../ui";
import { MINT, isGuestId, type Expense } from "./types";

/**
 * A group's expenses bucketed by day under sticky glass headers, each day
 * with its total in the group's currency. Settle-up payments are listed but
 * don't count towards a day's spending.
 */
export function GroupExpenseList({
  expenses,
  userId,
  cur,
  guestIds,
  onEdit,
  onRepeat,
  onDelete,
}: {
  expenses: Expense[];
  userId?: string;
  /** The group's currency: day totals sum amountBase. */
  cur: string;
  guestIds: Set<string>;
  onEdit: (e: Expense) => void;
  onRepeat: (e: Expense) => void;
  onDelete: (e: Expense) => void;
}) {
  const days = useMemo(
    () =>
      groupByDay(
        expenses,
        (e) => e.date,
        (e) => (e.isSettlement ? 0 : (e.amountBase ?? e.amount))
      ),
    [expenses]
  );

  let index = 0;
  return (
    <div className="flex flex-col gap-4">
      {days.map((day) => {
        const spending = day.items.some((e) => !e.isSettlement);
        return (
          <section key={day.key || "none"} aria-label={day.label} className="flex flex-col gap-2">
            <DayHeader
              label={day.label}
              total={spending ? day.total : undefined}
              currency={cur}
            />
            <ul className="flex flex-col gap-2">
              {day.items.map((e) => (
                <li key={e._id}>
                  <ExpenseRow
                    expense={e}
                    index={index++}
                    userId={userId}
                    guestIds={guestIds}
                    onEdit={() => onEdit(e)}
                    onRepeat={() => onRepeat(e)}
                    onDelete={() => onDelete(e)}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ExpenseRow({
  expense: e,
  index,
  userId,
  guestIds,
  onEdit,
  onRepeat,
  onDelete,
}: {
  expense: Expense;
  index: number;
  userId?: string;
  guestIds: Set<string>;
  onEdit: () => void;
  onRepeat: () => void;
  onDelete: () => void;
}) {
  // Rows show the amount as entered — label it with the row's own currency.
  const money = (n: number) => formatMoney(n, e.currency ?? "INR");
  // The viewer's slice of the split — 0 when the split leaves them out.
  const myShare = userId ? (e.splits?.find((sp) => sp.memberId === userId)?.amount ?? 0) : 0;
  const payer = e.paidBy.id === userId ? "You" : e.paidBy.name;
  const guest = (id: string) => guestIds.has(id) || isGuestId(id);

  const body = (
    <>
      <CategoryBadge category={e.isSettlement ? "Settlement" : e.category} size="md" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-sm font-medium text-zinc-100">{e.description}</span>
        {e.isSettlement ? (
          <span className="flex items-center gap-1.5 text-xs text-zinc-400">
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: MINT, background: "rgba(92, 242, 181, 0.12)" }}
            >
              Payment
            </span>
            Settle-up payment
          </span>
        ) : (
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-400">
            <Avatar name={e.paidBy.name} id={e.paidBy.id} guest={guest(e.paidBy.id)} size="xs" decorative />
            <span className="min-w-0 truncate">
              <span className="font-medium text-zinc-200">{payer}</span> paid
            </span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="sr-only">split between</span>
            <AvatarStack
              people={e.splitAmong.map((m) => ({ name: m.name, id: m.memberId, guest: guest(m.memberId) }))}
              max={4}
              size="xs"
            />
            {e.splitMode && e.splitMode !== "equal" && (
              <span className="text-zinc-500">{SPLIT_LABEL[e.splitMode]}</span>
            )}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="text-sm font-semibold tabular-nums text-zinc-50">{money(e.amount)}</span>
        {!e.isSettlement && (
          <span
            className={cn("text-[11px] tabular-nums", myShare > 0 ? "font-semibold" : "text-zinc-500")}
            style={myShare > 0 ? { color: MINT } : undefined}
          >
            {myShare > 0 ? `${money(myShare)} mine` : "not yours"}
          </span>
        )}
      </span>
    </>
  );

  return (
    <div
      className="splitzy-fade-in flex items-center gap-1 rounded-2xl bg-white/[0.04] pr-1 transition-colors hover:bg-white/[0.06]"
      style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
    >
      {e.isSettlement ? (
        <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3.5">{body}</div>
      ) : (
        // Tapping a row edits it, as in the app; the ⋯ menu holds the rest.
        <button
          type="button"
          onClick={onEdit}
          className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-2xl py-3 pl-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
        >
          <span className="sr-only">Edit: </span>
          {body}
        </button>
      )}
      <RowMenu
        label={`Actions for ${e.description}`}
        title={e.description}
        items={
          e.isSettlement
            ? [{ label: "Undo payment", icon: <Undo2 />, destructive: true, onSelect: onDelete }]
            : [
                { label: "Edit", icon: <Pencil />, onSelect: onEdit },
                { label: "Repeat", icon: <Repeat />, onSelect: onRepeat },
                { label: "Delete", icon: <Trash2 />, destructive: true, onSelect: onDelete },
              ]
        }
      />
    </div>
  );
}
