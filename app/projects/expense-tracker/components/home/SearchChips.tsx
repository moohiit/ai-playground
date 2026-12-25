import { X } from "lucide-react";
import type { SmartChip } from "../../../../../modules/expense-tracker/smartSearch";

/**
 * What smart search understood from the search box ("Last month",
 * "Over ₹500"), as small chips under it. Removing one takes its words back
 * out of the search text.
 */
export function SearchChips({
  chips,
  onRemove,
}: {
  chips: SmartChip[];
  onRemove: (chip: SmartChip) => void;
}) {
  return (
    <>
      {/* Always mounted, so a screen reader hears the filters change while typing. */}
      <p role="status" className="sr-only">
        {chips.length > 0
          ? `Search understood: ${chips.map((c) => c.label).join(", ")}`
          : ""}
      </p>
      {chips.length > 0 && (
        <ul
          aria-label="Filters from your search"
          className="splitzy-fade-in flex flex-wrap items-center gap-1.5"
        >
          {chips.map((c) => (
            <li key={`${c.kind}-${c.start}`}>
              {/* 30px tall to look small; the ::before stretches the tap area to 44px. */}
              <button
                type="button"
                onClick={() => onRemove(c)}
                title={`From “${c.phrase}”`}
                aria-label={`${c.label}, from your search. Remove`}
                className="glass-active relative inline-flex min-h-[30px] items-center gap-1 rounded-full border border-transparent pl-3 pr-2 text-xs font-medium text-white transition-opacity before:absolute before:inset-x-0 before:-inset-y-[7px] hover:opacity-80"
              >
                <span className="max-w-[15rem] truncate">{c.label}</span>
                <X size={13} strokeWidth={2.5} aria-hidden="true" className="shrink-0 opacity-70" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
