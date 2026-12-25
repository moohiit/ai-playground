"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Trash2, TriangleAlert, Users } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";
import { CATEGORIES, INCOME_CATEGORIES } from "../../../../../modules/expense-tracker/schemas";
import { currencySymbol } from "../../../../../modules/expense-tracker/currencies";
import { CategoryBadge, celebrate, dayLabel } from "../../ui";
import { emitExpenseSaved } from "../shell/events";
import { sanitizeAmount } from "./amount";
import { AlreadyAddedTag, findSimilar, type SimilarExpense } from "./DuplicateWarning";
import {
  expenseBody,
  isGroupDraft,
  splitSummary,
  type AiDraft,
  type AiDraftMember,
} from "./smartDraft";

type ReviewGroup = {
  _id: string;
  name: string;
  members: { userId: string; name: string; isActive: boolean }[];
};

type Row = {
  key: string;
  draft: AiDraft;
  amount: string;
  description: string;
  category: string;
  paidBy?: AiDraftMember;
  error?: string;
};

const toRow = (d: AiDraft, i: number): Row => ({
  key: `${i}-${d.description ?? ""}-${d.amount ?? ""}`,
  draft: d,
  amount: d.amount != null ? String(d.amount) : "",
  description: d.description ?? "",
  category: d.category ?? "Miscellaneous",
  paidBy: d.paidBy,
});

const fieldClass =
  "min-h-[44px] rounded-xl border !border-white/10 bg-zinc-950/60 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:!border-brand-400/70 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

/**
 * Several entries read from one AI-box message ("coffee 120, uber 340…" or a
 * few pasted SMS): each can be fixed or dropped, then "Save all" posts them
 * one by one to the same endpoint, with the same body, as the add sheet.
 */
export function ReviewDrafts({
  drafts,
  warnings,
  groups,
  onClose,
  onDone,
}: {
  drafts: AiDraft[];
  warnings: string[];
  groups: ReviewGroup[];
  onClose: () => void;
  /** Everything saved (and announced): close the add sheet too. */
  onDone: () => void;
}) {
  const { authFetch, user } = useAuth();
  const [rows, setRows] = useState<Row[]>(() => drafts.map(toRow));
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [savedSoFar, setSavedSoFar] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);
  savingRef.current = saving;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Focus moves in once; Escape closes this list, not the add sheet under it.
  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!savingRef.current) closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Duplicate flags: every draft is checked once, when the list opens, against
  // what is already saved. A flag is a hint on its row ("Already added?") and
  // never blocks Save all; it goes once the row's amount or description is
  // changed, since it was about the row as read.
  const [flags, setFlags] = useState<
    Record<string, { amount: string; description: string; match: SimilarExpense }>
  >({});
  useEffect(() => {
    let alive = true;
    const asked = rows.filter((r) => {
      const amt = parseFloat(r.amount);
      return Number.isFinite(amt) && amt > 0 && /^\d{4}-\d{2}-\d{2}/.test(r.draft.date ?? "");
    });
    // Nothing waits on this, so it may take longer than a Save would allow.
    findSimilar(
      authFetch,
      asked.map((r) => ({
        amount: parseFloat(r.amount),
        date: (r.draft.date ?? "").slice(0, 10),
        description: r.description,
        direction: r.draft.direction === "income" ? "income" : "expense",
        groupId: isGroupDraft(r.draft) ? r.draft.groupId : undefined,
        currency: r.draft.currency,
      })),
      8000
    ).then((matches) => {
      if (!alive || matches.length === 0) return;
      const found: typeof flags = {};
      for (const m of matches) {
        const r = asked[m.index];
        if (r) found[r.key] = { amount: r.amount, description: r.description, match: m.expense };
      }
      setFlags(found);
    });
    return () => {
      alive = false;
    };
    // Once, for the drafts as they were read.
  }, []);

  function update(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch, error: undefined } : r)));
  }

  function remove(key: string) {
    const next = rows.filter((r) => r.key !== key);
    if (next.length === 0) return onClose();
    setRows(next);
  }

  function check(r: Row): string | undefined {
    const amt = parseFloat(r.amount);
    if (!Number.isFinite(amt) || amt <= 0) return "Enter an amount above 0";
    if (!r.description.trim()) return "Add a description";
    if (isGroupDraft(r.draft) && !r.paidBy) return "Pick who paid";
    return undefined;
  }

  async function saveAll() {
    if (saving) return;
    const checked = rows.map((r) => ({ ...r, error: check(r) }));
    if (checked.some((r) => r.error)) {
      setRows(checked);
      setBanner("Fix the highlighted entries first.");
      return;
    }
    setBanner(null);
    setSaving(true);
    const failed: Row[] = [];
    const savedGroups = new Set<string>();
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      setProgress(i + 1);
      try {
        const res = await authFetch("/api/projects/expense-tracker/expenses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            expenseBody(
              r.draft,
              {
                amount: parseFloat(r.amount),
                description: r.description,
                category: r.category,
                paidBy: r.paidBy,
              },
              { userId: user?.userId, name: user?.name }
            )
          ),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error ?? `Couldn't save (${res.status})`);
        ok++;
        savedGroups.add(isGroupDraft(r.draft) ? r.draft.groupId! : "");
      } catch (e) {
        failed.push({ ...r, error: e instanceof Error ? e.message : "Couldn't save" });
      }
    }
    setSaving(false);

    // The same refresh a save from the sheet triggers: one group's page, or everything.
    if (ok > 0) {
      const only = savedGroups.size === 1 ? [...savedGroups][0] : "";
      emitExpenseSaved(only ? { groupId: only } : {});
    }
    const total = savedSoFar + ok;
    if (failed.length === 0) {
      try {
        navigator.vibrate?.(12);
      } catch {
        /* not supported */
      }
      celebrate({ kind: "glow", message: total === 1 ? "1 entry added" : `${total} entries added` });
      onDone();
      return;
    }
    setSavedSoFar(total);
    setRows(failed);
    setBanner(
      ok > 0
        ? `${ok} saved. ${failed.length} didn't — see below, then try again.`
        : `${failed.length === 1 ? "It" : "They"} didn't save — see below, then try again.`
    );
  }

  const n = rows.length;
  const saveLabel = saving
    ? `Saving ${progress} of ${n}…`
    : savedSoFar > 0
      ? `Try again · ${n}`
      : `Save all ${n}`;

  return createPortal(
    <div
      className="splitzy splitzy-fade-in fixed inset-0 z-[10000] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="splitzy-review-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="glass-sheet sheet-safe splitzy-sheet-up relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] outline-none sm:rounded-3xl"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-1.5 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[0.18em] text-brand-300">Read from your text</div>
            <h2 id="splitzy-review-title" className="text-lg font-semibold text-zinc-50">
              Review {n} {n === 1 ? "entry" : "entries"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100 disabled:opacity-40"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-1 sm:px-6">
          <div aria-live="polite" className="flex flex-col gap-2">
            {warnings.length > 0 && (
              <ul className="flex flex-col gap-1 rounded-2xl border !border-amber-400/30 bg-amber-400/[0.07] px-3 py-2">
                {warnings.map((w) => (
                  <li key={w} className="flex items-start gap-1.5 text-xs text-amber-300">
                    <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}
            {banner && (
              <p role="alert" className="rounded-xl border !border-[#ff6b8a]/30 bg-[#ff6b8a]/10 px-3 py-2 text-xs text-[#ff8fa6]">
                {banner}
              </p>
            )}
          </div>

          <ul className="mt-2 flex flex-col gap-2.5">
            {rows.map((r) => {
              const group = isGroupDraft(r.draft)
                ? groups.find((g) => g._id === r.draft.groupId)
                : undefined;
              const categories: readonly string[] =
                r.draft.direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
              const amt = parseFloat(r.amount);
              const label = r.description || "this entry";
              const flag = flags[r.key];
              const flagged =
                flag && flag.amount === r.amount && flag.description === r.description
                  ? flag.match
                  : null;
              return (
                <li
                  key={r.key}
                  className={cn(
                    "glass flex flex-col gap-2.5 rounded-2xl p-3",
                    r.error && "!border-[#ff6b8a]/50"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <label className="relative inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-xl focus-within:ring-2 focus-within:ring-brand-400/60">
                      <CategoryBadge category={r.category} size="md" decorative />
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-zinc-400" />
                      {/* The badge is the picker: a native select laid over it. */}
                      <select
                        value={r.category}
                        onChange={(e) => update(r.key, { category: e.target.value })}
                        disabled={saving}
                        aria-label={`Category for ${label}`}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      >
                        {(categories.includes(r.category) ? categories : [...categories, r.category]).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <input
                      type="text"
                      value={r.description}
                      onChange={(e) => update(r.key, { description: e.target.value })}
                      disabled={saving}
                      aria-label="Description"
                      placeholder="Description"
                      className={cn(fieldClass, "min-w-0 flex-1")}
                    />
                    <button
                      type="button"
                      onClick={() => remove(r.key)}
                      disabled={saving}
                      aria-label={`Remove ${label}`}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-[#ff8fa6] disabled:opacity-40"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className={cn(fieldClass, "flex w-36 shrink-0 items-center gap-1.5 focus-within:!border-brand-400/70")}>
                      <span className="text-zinc-400">{currencySymbol(r.draft.currency ?? "INR").trim()}</span>
                      <span className="sr-only">Amount in {r.draft.currency ?? "INR"}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={r.amount}
                        onChange={(e) => update(r.key, { amount: sanitizeAmount(e.target.value) })}
                        disabled={saving}
                        placeholder="0"
                        className="min-w-0 flex-1 bg-transparent font-semibold tabular-nums text-zinc-50 outline-none"
                      />
                    </label>
                    <span className="min-w-0 truncate text-xs text-zinc-400">
                      {dayLabel(r.draft.date ?? "")}
                      {r.draft.direction === "income" ? " · Income" : ` · ${r.category}`}
                    </span>
                  </div>

                  {isGroupDraft(r.draft) && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                        <Users aria-hidden="true" className="h-3.5 w-3.5 text-brand-300" />
                        <span className="truncate">{r.draft.groupName ?? group?.name ?? "Group"}</span>
                      </div>
                      <p className="text-xs leading-relaxed text-zinc-400">
                        {splitSummary(r.draft, Number.isFinite(amt) ? amt : r.draft.amount ?? 0, user?.userId, r.paidBy)}
                      </p>
                      {!r.paidBy && group && (
                        <div role="group" aria-label="Who paid?" className="flex flex-wrap gap-1.5">
                          {group.members
                            .filter((m) => m.isActive)
                            .map((m) => (
                              <button
                                key={m.userId}
                                type="button"
                                onClick={() => update(r.key, { paidBy: { memberId: m.userId, name: m.name } })}
                                className="inline-flex min-h-[40px] items-center rounded-full border !border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] active:scale-95 motion-reduce:transition-none"
                              >
                                {m.userId === user?.userId ? "You paid" : `${m.name.split(" ")[0]} paid`}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {flagged && <AlreadyAddedTag match={flagged} />}

                  {r.error && (
                    <p role="alert" className="text-xs font-medium text-[#ff8fa6]">
                      {r.error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {saving && (
          <div className="h-0.5 w-full bg-white/[0.06]" aria-hidden="true">
            <div
              className="h-full bg-gradient-to-r from-brand-500 to-fuchsia-500 transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${Math.round((progress / Math.max(n, 1)) * 100)}%` }}
            />
          </div>
        )}
        <div className="flex items-center gap-3 border-t !border-white/10 bg-[#0a0b16]/70 px-5 py-3 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-[48px] rounded-2xl border !border-white/10 px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={saveAll}
            disabled={saving || n === 0}
            aria-live="polite"
            className="relative ml-auto inline-flex min-h-[48px] flex-1 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_30px_-12px_rgba(139,124,255,0.8)] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none sm:min-w-[200px] sm:flex-none"
          >
            <span className="tabular-nums">{saveLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
