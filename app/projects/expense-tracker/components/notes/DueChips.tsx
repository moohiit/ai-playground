"use client";

import { CalendarDays, X } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { dueLabel, shiftDay } from "./organize";

// Same look as the date chips in the add-expense sheet.
function chip(on: boolean) {
  return cn(
    "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-all duration-200 active:scale-95 motion-reduce:transition-none",
    on
      ? "glass-active !border-transparent text-white"
      : "!border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100"
  );
}

function openPicker(input: HTMLInputElement) {
  try {
    input.showPicker?.();
  } catch {
    // Not allowed or not supported: the field still works by typing.
  }
}

/**
 * Quick due dates for a new to-do: Today, Tomorrow, or pick one. The chosen
 * date is the lit chip; pressing it again, or the ×, removes it.
 *
 * `value` and `today` are local "YYYY-MM-DD" days ("" for no date).
 */
export function DueChips({
  value,
  today,
  onChange,
}: {
  value: string;
  today: string;
  onChange: (day: string) => void;
}) {
  const tomorrow = shiftDay(today, 1);
  const other = value !== "" && value !== today && value !== tomorrow;
  const otherLabel = other ? dueLabel(value, today) : "";
  return (
    <div role="group" aria-label="Due date" className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        aria-pressed={value === today}
        onClick={() => onChange(value === today ? "" : today)}
        className={chip(value === today)}
      >
        Today
      </button>
      <button
        type="button"
        aria-pressed={value === tomorrow}
        onClick={() => onChange(value === tomorrow ? "" : tomorrow)}
        className={chip(value === tomorrow)}
      >
        Tomorrow
      </button>
      {/* The browser's own date field lies invisibly over the chip, so a tap
          lands on it and opens the picker on every phone. */}
      <span
        className={cn(
          chip(other),
          "relative focus-within:ring-2 focus-within:ring-brand-400/70"
        )}
      >
        <CalendarDays aria-hidden="true" className="h-4 w-4" />
        <span aria-hidden="true">{other ? otherLabel : "Pick a date"}</span>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onClick={(e) => openPicker(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === " ") {
              e.preventDefault();
              openPicker(e.currentTarget);
            }
          }}
          aria-label={other ? `Due ${otherLabel}. Pick another date` : "Pick a due date"}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
      {value !== "" && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear due date"
          title="Clear due date"
          className="inline-grid h-11 w-8 place-items-center rounded-full text-zinc-400 transition-colors hover:text-zinc-100"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
