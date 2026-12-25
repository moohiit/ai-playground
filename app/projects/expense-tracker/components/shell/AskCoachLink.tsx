"use client";

import { Sparkles } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { COACH_PREFILL_KEY } from "../../tabs/CoachTab";
import { navigateTo } from "./events";

/** What the shortcut on a budget that is close to its limit, or past it, asks. */
export function budgetQuestion(name: string, status: "warn" | "over"): string {
  return status === "over"
    ? `Why am I over my ${name} budget this month?`
    : `Will I stay within my ${name} budget this month?`;
}

/** What the shortcut on a group page asks. */
export function groupQuestion(groupName: string): string {
  return `Summarise ${groupName}: who paid what and who owes whom`;
}

/**
 * Opens the Coach tab with a question in the box, ready to check and send:
 * the same hand-over as the weekly check-in card (home/CheckinCard.tsx).
 */
export function askCoach(question: string) {
  try {
    sessionStorage.setItem(COACH_PREFILL_KEY, question);
  } catch {
    /* the coach just opens empty */
  }
  navigateTo("Coach");
}

/** A small, quiet "Ask coach" text link. */
export function AskCoachLink({
  question,
  label = "Ask coach",
  ariaLabel,
  className,
}: {
  question: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => askCoach(question)}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.05] hover:text-brand-200",
        className
      )}
    >
      <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}
