import { z } from "zod";

/**
 * "Looks like you already added this": the rule that calls a new entry a
 * likely repeat of a saved one. Double entries are easy to make now (a pasted
 * bank SMS, several entries at once, a scanned receipt). Pure, so it can be
 * tested without a database: findSimilarExpenses (service.ts) loads the
 * candidate rows and hands them here.
 *
 * A saved row matches an entry when all of these hold:
 * - same scope: the caller's own personal entries, or the entry's group, which
 *   the caller must be an active member of;
 * - same direction, same amount (within a paisa) and, where both say, the
 *   same currency;
 * - the day before, the same day or the day after;
 * - a similar description once case, spacing and punctuation are ignored:
 *   equal, one holding the other as whole words, or both empty.
 * Settle-up payments never match: they are balance entries, not spending.
 */

export const MAX_SIMILAR_ENTRIES = 10;

// What POST /expenses/similar accepts. Not strict: the check is advisory, so
// a newer client sending one more field must not turn it into an error.
export const similarExpensesSchema = z.object({
  entries: z
    .array(
      z.object({
        amount: z.number().positive("Amount must be positive").max(1e12),
        date: z
          .string()
          .refine(
            (d) => /^\d{4}-\d{2}-\d{2}/.test(d) && !isNaN(Date.parse(d.slice(0, 10))),
            "date must be YYYY-MM-DD"
          )
          .transform((d) => d.slice(0, 10)),
        description: z.string().max(500).nullish().transform((d) => d ?? ""),
        direction: z.enum(["expense", "income"]).nullish().transform((d) => d ?? "expense"),
        groupId: z.string().max(64).nullish(),
        currency: z.string().max(8).nullish(),
      })
    )
    .min(1, "Nothing to check")
    .max(MAX_SIMILAR_ENTRIES, `Check at most ${MAX_SIMILAR_ENTRIES} entries at a time`),
});

export type SimilarEntry = {
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  direction?: "expense" | "income" | null;
  /** Set for a group expense; absent for a personal entry. */
  groupId?: string | null;
  currency?: string | null;
};

/** A saved expense: as much of it as the rule reads. */
export type SavedEntry = {
  type: "personal" | "group";
  /** Absent on rows written before income existed: those are expenses. */
  direction?: "expense" | "income" | null;
  groupId?: unknown;
  createdBy: string;
  amount: number;
  currency?: string | null;
  description: string;
  date: Date | string;
  isSettlement?: boolean | null;
  createdAt?: Date | string | null;
};

/** Whose rows count: the caller's own, and the groups they are active in. */
export type SimilarScope = { userId: string; groupIds: ReadonlySet<string> };

const DAY_MS = 86_400_000;

/**
 * The calendar day as a number. A stored date is UTC midnight of the day the
 * expense happened, and a client sends that day as YYYY-MM-DD, so both are
 * read in UTC.
 */
export function dayNumber(date: Date | string): number | null {
  const ms = date instanceof Date ? date.getTime() : Date.parse(date);
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : null;
}

/** Case, accents, punctuation and spacing ignored: "UBER  Ride!" → "uber ride". */
export function normalizeDescription(text: string): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * How alike two descriptions are: 2 when equal (or both empty), 1 when one
 * holds the other as whole words ("uber" in "uber ride", never "tea" in
 * "steak"), 0 otherwise.
 */
export function descriptionLikeness(a: string, b: string): 0 | 1 | 2 {
  const x = normalizeDescription(a);
  const y = normalizeDescription(b);
  if (x === y) return 2;
  if (!x || !y) return 0;
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `) ? 1 : 0;
}

const paise = (n: number) => Math.round(n * 100);

function inScope(entry: SimilarEntry, saved: SavedEntry, scope: SimilarScope): boolean {
  if (entry.groupId) {
    return (
      scope.groupIds.has(entry.groupId) &&
      saved.type === "group" &&
      saved.groupId != null &&
      String(saved.groupId) === entry.groupId
    );
  }
  return saved.type === "personal" && saved.createdBy === scope.userId;
}

/** Days apart, or null when the two are not a match. */
function daysApart(entry: SimilarEntry, saved: SavedEntry, scope: SimilarScope): number | null {
  if (saved.isSettlement) return null;
  if (!inScope(entry, saved, scope)) return null;
  if ((entry.direction ?? "expense") !== (saved.direction ?? "expense")) return null;
  if (!Number.isFinite(entry.amount) || !Number.isFinite(saved.amount)) return null;
  if (Math.abs(paise(entry.amount) - paise(saved.amount)) > 1) return null;
  if (
    entry.currency &&
    saved.currency &&
    entry.currency.toUpperCase() !== saved.currency.toUpperCase()
  ) {
    return null;
  }
  const a = dayNumber(entry.date);
  const b = dayNumber(saved.date);
  if (a === null || b === null || Math.abs(a - b) > 1) return null;
  return Math.abs(a - b);
}

export function isSimilar(entry: SimilarEntry, saved: SavedEntry, scope: SimilarScope): boolean {
  return daysApart(entry, saved, scope) !== null && descriptionLikeness(entry.description, saved.description) > 0;
}

/**
 * The saved row an entry most likely repeats: the same words before words
 * that only overlap, the same day before a neighbouring one, then the row
 * added most recently. Null when nothing matches.
 */
export function closestMatch<T extends SavedEntry>(
  entry: SimilarEntry,
  saved: readonly T[],
  scope: SimilarScope
): T | null {
  let best: { row: T; rank: [number, number, number] } | null = null;
  for (const row of saved) {
    const apart = daysApart(entry, row, scope);
    if (apart === null) continue;
    const likeness = descriptionLikeness(entry.description, row.description);
    if (likeness === 0) continue;
    const added = row.createdAt ? new Date(row.createdAt).getTime() || 0 : 0;
    const rank: [number, number, number] = [likeness, -apart, added];
    if (
      !best ||
      rank[0] > best.rank[0] ||
      (rank[0] === best.rank[0] &&
        (rank[1] > best.rank[1] || (rank[1] === best.rank[1] && rank[2] > best.rank[2])))
    ) {
      best = { row, rank };
    }
  }
  return best?.row ?? null;
}

/** At most one match per entry, in the order the entries were sent. */
export function findMatches<T extends SavedEntry>(
  entries: readonly SimilarEntry[],
  saved: readonly T[],
  scope: SimilarScope
): { index: number; expense: T }[] {
  const out: { index: number; expense: T }[] = [];
  entries.forEach((entry, index) => {
    const expense = closestMatch(entry, saved, scope);
    if (expense) out.push({ index, expense });
  });
  return out;
}

/**
 * The stored days a match for this entry can fall on: UTC midnight of the
 * day before, through the end of the day after.
 */
export function similarWindow(date: string): { from: Date; to: Date } | null {
  const day = dayNumber(date.slice(0, 10));
  if (day === null) return null;
  return { from: new Date((day - 1) * DAY_MS), to: new Date((day + 2) * DAY_MS - 1) };
}

/** What a client is told about the row an entry seems to repeat. */
export type SimilarMatch = {
  index: number;
  expense: {
    _id: string;
    description: string;
    amount: number;
    currency: string;
    date: string;
    type: "personal" | "group";
    groupName?: string;
  };
};
