"use client";

import { useEffect, useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { dayLabel } from "../../ui";
import { shortMoney } from "./amount";

/**
 * Duplicate warning. Double entries are easy to make (a pasted bank SMS,
 * several entries at once, a scanned receipt), so before a NEW entry is
 * saved the server is asked whether it is already there: same amount, a day
 * either side, a similar description, in the same place (your own entries,
 * or the same group). See modules/expense-tracker/duplicates.ts.
 */

export type SimilarEntry = {
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  direction?: "expense" | "income";
  /** Set for a group expense only. */
  groupId?: string;
  currency?: string;
};

export type SimilarExpense = {
  _id: string;
  description: string;
  amount: number;
  currency: string;
  date: string;
  type: "personal" | "group";
  groupName?: string;
};

export type SimilarMatch = { index: number; expense: SimilarExpense };

type AuthFetch = (url: string, opts?: RequestInit) => Promise<Response>;

/** How long Save waits for the answer before saving anyway. */
export const SIMILAR_TIMEOUT_MS = 1500;

/**
 * The saved expenses these entries seem to repeat: at most one per entry,
 * `index` pointing into `entries`. Fails open — an error, a refusal or no
 * answer in time is "nothing found", so a save is never held up by it.
 */
export async function findSimilar(
  authFetch: AuthFetch,
  entries: SimilarEntry[],
  timeoutMs = SIMILAR_TIMEOUT_MS
): Promise<SimilarMatch[]> {
  if (entries.length === 0) return [];
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<SimilarMatch[]>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve([]);
    }, timeoutMs);
  });
  const asked = (async (): Promise<SimilarMatch[]> => {
    try {
      const res = await authFetch("/api/projects/expense-tracker/expenses/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: entries.slice(0, 10) }),
        signal: abort.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { matches?: unknown };
      if (!Array.isArray(data?.matches)) return [];
      return (data.matches as SimilarMatch[]).filter(
        (m) =>
          m &&
          Number.isInteger(m.index) &&
          m.index >= 0 &&
          m.index < entries.length &&
          !!m.expense &&
          typeof m.expense.amount === "number"
      );
    } catch {
      return [];
    }
  })();
  try {
    return await Promise.race([asked, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

/** What makes two entries "the same one" to this check, for telling when a form has changed. */
export function similarKey(e: SimilarEntry): string {
  return [e.amount, e.date, e.description.trim().toLowerCase(), e.direction ?? "expense", e.groupId ?? "", e.currency ?? ""].join("|");
}

/** "Uber · ₹340 · today", plus the group when it is in one. */
export function matchLine(m: SimilarExpense): string {
  const day = dayLabel(m.date);
  const when = /^(Today|Yesterday|Tomorrow)$/.test(day) ? day.toLowerCase() : day;
  return [m.description, shortMoney(m.amount, m.currency || "INR"), when, m.groupName]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Shown in the add sheet in place of Save when the entry looks like one
 * already saved. "Add anyway" saves it without asking again.
 */
export function DuplicateWarning({
  match,
  busy,
  onAddAnyway,
  onCancel,
}: {
  match: SimilarExpense;
  busy?: boolean;
  onAddAnyway: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Save, which had the focus, is gone: move it to the safe choice. Escape
  // answers the warning, not the whole sheet under it.
  useEffect(() => {
    cancelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!busyRef.current) onCancelRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div
      role="alert"
      className="splitzy-fade-in rounded-2xl border !border-amber-400/30 bg-amber-400/[0.07] p-3.5"
    >
      <div className="flex gap-2.5">
        <TriangleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-50">Looks like you already added this</p>
          <p className="mt-0.5 break-words text-xs leading-relaxed text-zinc-300">{matchLine(match)}</p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-[44px] rounded-xl border !border-white/10 px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onAddAnyway}
          disabled={busy}
          className="min-h-[44px] flex-1 rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 px-4 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
        >
          {busy ? "Saving…" : "Add anyway"}
        </button>
      </div>
    </div>
  );
}

/** The small flag on a row of the review list. It never blocks "Save all". */
export function AlreadyAddedTag({ match }: { match: SimilarExpense }) {
  return (
    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-amber-300">
      <TriangleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">
        <span className="font-semibold">Already added?</span> {matchLine(match)}
      </span>
    </p>
  );
}
