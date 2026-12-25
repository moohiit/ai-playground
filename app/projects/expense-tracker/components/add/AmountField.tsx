"use client";

import {
  forwardRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import {
  SUPPORTED_CURRENCIES,
  currencySymbol,
} from "../../../../../modules/expense-tracker/currencies";
import { groupAmount, pressKey, sanitizeAmount, type PadKey } from "./amount";

type Props = {
  value: string;
  onChange: (next: string) => void;
  currency: string;
  onCurrencyChange: (code: string) => void;
  /** Phones get the number pad instead of the system keyboard. */
  phone: boolean;
  padOpen: boolean;
  onPadOpenChange: (open: boolean) => void;
  /** "Next" on the pad: close it and move on to the description. */
  onNext: () => void;
  tone: "expense" | "income";
  /** Desktop: the input to focus when the sheet opens. */
  inputRef?: Ref<HTMLInputElement>;
};

/** Font size steps down as the figure grows so long amounts still fit. */
function sizeFor(len: number): string {
  if (len <= 6) return "text-[52px]";
  if (len <= 9) return "text-[44px]";
  if (len <= 12) return "text-[36px]";
  return "text-[30px]";
}

/**
 * The amount as one big centred figure with a currency pill above it. On
 * phones a custom number pad drives it (the field is read-only, so iOS keeps
 * its keyboard away); on larger screens it is a normal text field.
 * The wrapper ref spans figure and pad, so the sheet can tell when focus
 * moves somewhere else and fold the pad away.
 */
export const AmountField = forwardRef<HTMLDivElement, Props>(function AmountField(
  { value, onChange, currency, onCurrencyChange, phone, padOpen, onPadOpenChange, onNext, tone, inputRef },
  ref
) {
  const [focused, setFocused] = useState(false);
  const grouped = groupAmount(value);
  // Desktop shows the raw text while editing (no caret jumps), grouped otherwise.
  const shown = phone || !focused ? grouped : value;
  const symbol = currencySymbol(currency).trim();

  function press(key: PadKey) {
    try {
      navigator.vibrate?.(5);
    } catch {
      /* not supported */
    }
    onChange(pressKey(value, key));
  }

  // A hardware keyboard still works on the phone figure.
  function onPhoneKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (/^\d$/.test(e.key)) press(e.key as PadKey);
    else if (e.key === "." || e.key === ",") press(".");
    else if (e.key === "Backspace") press("back");
    else if (e.key === "Delete") press("clear");
    else return;
    e.preventDefault();
  }

  return (
    <div ref={ref} className="flex flex-col items-center">
      <div className="flex items-center gap-2">
        <label htmlFor="splitzy-amount" className="text-[11px] uppercase tracking-[0.18em] text-zinc-400">
          Amount
        </label>
        <div className="relative">
          <select
            value={currency}
            onChange={(e) => onCurrencyChange(e.target.value)}
            aria-label="Currency"
            className="min-h-[32px] appearance-none rounded-full border !border-white/10 bg-white/[0.06] py-1 pl-3 pr-7 text-xs font-semibold text-zinc-200 outline-none transition-colors hover:bg-white/[0.1] focus-visible:ring-2 focus-visible:ring-brand-400/60 [&>option]:bg-zinc-900 [&>option]:text-white"
          >
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400"
          />
        </div>
      </div>

      <div
        className={cn(
          "mt-1 flex max-w-full items-baseline justify-center gap-1 font-semibold tabular-nums tracking-tight",
          sizeFor(shown.length),
          tone === "income" ? "text-[#5cf2b5]" : "text-zinc-50"
        )}
      >
        <span aria-hidden="true" className="text-[0.6em] font-medium text-zinc-400">
          {symbol}
        </span>
        {phone ? (
          // A button, not a field: iOS shows no keyboard, and the forced
          // 16px field size on phones doesn't shrink the figure.
          <button
            type="button"
            id="splitzy-amount"
            onClick={() => {
              (document.activeElement as HTMLElement | null)?.blur?.();
              onPadOpenChange(true);
            }}
            onKeyDown={onPhoneKey}
            aria-label={`Amount, ${value ? `${symbol}${grouped}` : "empty"}`}
            aria-describedby="splitzy-amount-hint"
            aria-expanded={padOpen}
            className="relative inline-flex min-h-[44px] items-center whitespace-pre rounded-xl px-1 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60"
          >
            {shown || <span className="text-zinc-600">0</span>}
            {padOpen && (
              <span
                aria-hidden="true"
                className="ml-0.5 inline-block h-[0.8em] w-[3px] animate-pulse rounded-full bg-brand-400 motion-reduce:animate-none"
              />
            )}
          </button>
        ) : (
          // Grows with its text: the hidden twin sizes the grid cell the input fills.
          <span className="inline-grid min-w-0">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1 whitespace-pre px-0.5">
              {shown || "0"}
            </span>
            <input
              id="splitzy-amount"
              ref={inputRef}
              value={shown}
              placeholder="0"
              autoComplete="off"
              inputMode="decimal"
              onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(sanitizeAmount(e.target.value))}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              className="col-start-1 row-start-1 w-full min-w-0 bg-transparent px-0.5 text-center caret-brand-400 outline-none placeholder:text-zinc-600 [font-size:inherit]"
            />
          </span>
        )}
      </div>
      {phone && (
        <span id="splitzy-amount-hint" className="sr-only">
          Opens the number pad.
        </span>
      )}
      <span aria-live="polite" className="sr-only">
        {value ? `${symbol}${grouped}` : ""}
      </span>

      {phone && padOpen && <NumberPad onPress={press} onNext={onNext} />}
    </div>
  );
});

const PAD: { key: PadKey; label: ReactNode; aria?: string }[] = [
  { key: "1", label: "1" },
  { key: "2", label: "2" },
  { key: "3", label: "3" },
  { key: "4", label: "4" },
  { key: "5", label: "5" },
  { key: "6", label: "6" },
  { key: "7", label: "7" },
  { key: "8", label: "8" },
  { key: "9", label: "9" },
  { key: ".", label: ".", aria: "Decimal point" },
  { key: "0", label: "0" },
  { key: "00", label: "00", aria: "Double zero" },
];

function NumberPad({ onPress, onNext }: { onPress: (k: PadKey) => void; onNext: () => void }) {
  const keyClass =
    "flex min-h-[50px] select-none items-center justify-center rounded-2xl border !border-white/[0.08] bg-white/[0.06] text-[22px] font-medium text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-[transform,background-color] duration-150 touch-manipulation active:scale-95 active:bg-white/[0.14] motion-reduce:transition-none";
  // Keeps focus where it is: a tap on a key must not blur the figure.
  const keep = (e: MouseEvent) => e.preventDefault();
  return (
    <div
      role="group"
      aria-label="Number pad"
      className="splitzy-fade-in mt-3 grid w-full grid-cols-4 gap-2"
    >
      <div className="col-span-3 grid grid-cols-3 gap-2">
        {PAD.map((k) => (
          <button
            key={k.key}
            type="button"
            onMouseDown={keep}
            onClick={() => onPress(k.key)}
            aria-label={k.aria}
            className={keyClass}
          >
            {k.label}
          </button>
        ))}
      </div>
      <div className="grid grid-rows-4 gap-2">
        <button type="button" onMouseDown={keep} onClick={() => onPress("back")} aria-label="Delete last digit" className={keyClass}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
            <path d="m18 9-6 6M12 9l6 6" />
          </svg>
        </button>
        <button type="button" onMouseDown={keep} onClick={() => onPress("clear")} aria-label="Clear amount" className={cn(keyClass, "text-sm font-semibold text-zinc-300")}>
          C
        </button>
        <button
          type="button"
          onMouseDown={keep}
          onClick={onNext}
          className="row-span-2 flex select-none flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-b from-brand-500 to-fuchsia-500 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_24px_-10px_rgba(139,124,255,0.8)] transition-transform duration-150 touch-manipulation active:scale-95 motion-reduce:transition-none"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 6 9 17l-5-5" />
          </svg>
          Next
        </button>
      </div>
    </div>
  );
}
