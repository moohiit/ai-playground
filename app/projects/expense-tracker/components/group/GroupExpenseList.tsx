"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, Pencil, Repeat, Trash2, Undo2 } from "lucide-react";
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

/** At most this many names on a row's split line; the rest fold into "+N more". */
const SPLIT_NAMES_SHOWN = 4;
/** Avatars drawn beside those names. */
const SPLIT_FACES_SHOWN = 3;

/**
 * Short labels for the people sharing an expense: "You" for the viewer (put
 * first), otherwise the first name, or the full name when two people in the
 * split share a first name ("Sandeep Singh" and "Sushant Singh" both draw
 * "SS" avatars, so the names are what tell them apart).
 */
export function splitNames(
  people: { memberId: string; name: string }[],
  userId?: string
): string[] {
  const first = (name: string) => name.trim().split(/\s+/)[0] || name.trim();
  const seen = new Map<string, number>();
  for (const p of people) {
    const key = first(p.name).toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const label = (p: { memberId: string; name: string }) =>
    p.memberId === userId
      ? "You"
      : (seen.get(first(p.name).toLowerCase()) ?? 0) > 1
        ? p.name.trim()
        : first(p.name);
  const me = people.filter((p) => p.memberId === userId);
  const others = people.filter((p) => p.memberId !== userId);
  return [...me, ...others].map(label);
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

  // Who shares it. Initials alone can't say (two people can both be "SS"),
  // so the row prints the names and unfolds to each person's amount.
  const [open, setOpen] = useState(false);
  const sharesId = useId();
  const people = e.splitAmong ?? [];
  const names = splitNames(people, userId);
  const shown = names.slice(0, SPLIT_NAMES_SHOWN);
  const hidden = names.length - shown.length;
  const shareOf = (id: string) => e.splits?.find((sp) => sp.memberId === id)?.amount;
  // "You" leads, as on the names line.
  const shares = [
    ...people.filter((m) => m.memberId === userId),
    ...people.filter((m) => m.memberId !== userId),
  ].map((m) => ({ ...m, amount: shareOf(m.memberId) }));
  // What a mouse sees on hover: every name with its share.
  const hoverText = shares
    .map((m) => {
      const who = m.memberId === userId ? "You" : m.name;
      return m.amount === undefined ? who : `${who} ${money(m.amount)}`;
    })
    .join(" · ");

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
          <span className="flex min-w-0 items-center gap-x-1.5 text-xs text-zinc-400">
            <Avatar name={e.paidBy.name} id={e.paidBy.id} guest={guest(e.paidBy.id)} size="xs" decorative />
            <span className="min-w-0 break-words">
              <span className="font-medium text-zinc-200">{payer}</span> paid
            </span>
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

  const hasSplit = !e.isSettlement && people.length > 0;

  return (
    <div
      className="splitzy-fade-in rounded-2xl bg-white/[0.04] transition-colors hover:bg-white/[0.06]"
      style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
    >
      <div className="flex items-center gap-1 pr-1">
        {e.isSettlement ? (
          <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3.5">{body}</div>
        ) : (
          // Tapping a row edits it, as in the app; the ⋯ menu holds the rest.
          <button
            type="button"
            onClick={onEdit}
            className={cn(
              "flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-2xl pl-3.5 pt-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70",
              hasSplit ? "pb-1" : "pb-3"
            )}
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

      {hasSplit && (
        <>
          {/* Its own button, under the text column: a row can't hold a button
              inside its Edit button. Hover shows the amounts; a tap unfolds them. */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={sharesId}
            title={hoverText}
            className="flex min-h-[36px] w-full min-w-0 items-center gap-1.5 rounded-2xl pb-2.5 pl-[3.875rem] pr-3 pt-1 text-left text-xs text-zinc-400 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
          >
            <span className="shrink-0 text-zinc-500">Split</span>
            {/* Faces for the first few, in the same order as the names; the
                names line carries the "+N more", so no count bubble here. */}
            <AvatarStack
              people={shares
                .slice(0, SPLIT_FACES_SHOWN)
                .map((m) => ({ name: m.name, id: m.memberId, guest: guest(m.memberId) }))}
              max={SPLIT_FACES_SHOWN}
              size="xs"
              className="shrink-0"
            />
            <span className="min-w-0 flex-1 break-words text-zinc-200">
              <span className="sr-only">between </span>
              {shown.join(", ")}
              {hidden > 0 && <span className="text-zinc-400"> +{hidden} more</span>}
              {e.splitMode && e.splitMode !== "equal" && (
                <span className="text-zinc-500"> · {SPLIT_LABEL[e.splitMode]}</span>
              )}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform duration-200",
                open && "rotate-180"
              )}
            />
            <span className="sr-only">{open ? "Hide each share" : "Show each share"}</span>
          </button>
          <ul
            id={sharesId}
            hidden={!open}
            className={cn(open && "flex flex-col gap-1.5 pb-3 pl-[3.875rem] pr-4 text-xs")}
          >
            {shares.map((m) => (
              <li key={m.memberId} className="flex items-center gap-2">
                <Avatar name={m.name} id={m.memberId} guest={guest(m.memberId)} size="xs" decorative />
                <span className="min-w-0 flex-1 break-words text-zinc-200">
                  {m.memberId === userId ? "You" : m.name}
                  {guest(m.memberId) && <span className="text-zinc-500"> (guest)</span>}
                </span>
                {m.amount !== undefined && (
                  <span className="shrink-0 tabular-nums text-zinc-200">{money(m.amount)}</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
