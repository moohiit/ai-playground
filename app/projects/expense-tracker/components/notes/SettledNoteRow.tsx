import type { ReactNode } from "react";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { cn, formatDay } from "../../../../../lib/utils";
import { Avatar } from "../../ui";

/** The parts of a money note this row reads. */
export type SettledNote = {
  direction: "lent" | "borrowed";
  personName: string;
  amount: number;
  currency: string;
  description: string;
  settledAt: string | null;
  linkedUserId?: string | null;
};

/**
 * One settled money note as a compact row: a small avatar, the name, the
 * amount and a muted line such as "Shirt, comb… · settled 14 Oct". It has
 * no buttons of its own: `onOpen` makes the row open the editor, and
 * `menu` is the ⋯ menu (Reopen, Delete…).
 */
export function SettledNoteRow({
  note,
  busy,
  onOpen,
  menu,
}: {
  note: SettledNote;
  /** Dimmed while a change to this note is being saved. */
  busy?: boolean;
  /** Left out for a note someone else wrote: there is nothing to edit. */
  onOpen?: () => void;
  menu: ReactNode;
}) {
  const lent = note.direction === "lent";
  const amount = formatMoney(note.amount, note.currency);
  const what = note.description?.trim() || (lent ? "You lent" : "You borrowed");
  const when = note.settledAt
    ? `settled ${formatDay(note.settledAt, { day: "numeric", month: "short" })}`
    : "settled";

  const body = (
    <>
      <Avatar name={note.personName} id={note.linkedUserId ?? undefined} size="sm" decorative />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-200">
            {note.personName}
          </span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-300">{amount}</span>
        </span>
        {/* Two spans so a long description is the part that gets cut, never the date. */}
        <span className="mt-0.5 flex text-xs text-zinc-400">
          <span className="truncate">{what}</span>
          <span className="shrink-0">&nbsp;· {when}</span>
        </span>
      </span>
    </>
  );
  const layout = "flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-2 pl-3 text-left";

  return (
    <li className={cn("flex items-center gap-1 pr-1 transition-opacity", busy && "opacity-50")}>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          disabled={busy}
          aria-label={`Edit the settled note with ${note.personName}: ${amount}, ${what}, ${when}`}
          className={cn(
            layout,
            "outline-none transition-colors hover:bg-white/[0.04] focus-visible:bg-white/[0.06]"
          )}
        >
          {body}
        </button>
      ) : (
        <div className={layout}>{body}</div>
      )}
      {menu}
    </li>
  );
}
