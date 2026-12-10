/**
 * "Smarter categories" (Dec 2026): pick the category a description has always
 * had in this person's own history — Swiggy was Dining Out last time, so it
 * starts there this time. Pure and dependency-free so the web form can import
 * it directly; mobile/lib/categoryMemory.ts is a copy — keep them in step.
 */
export type CategoryMemory = {
  /** Whole normalised description → category. */
  exact: Record<string, string>;
  /** First meaningful word → category, when that word is consistent. */
  word: Record<string, string>;
};

const STOP = new Set(["the", "for", "and", "with", "from", "paid", "bill", "to", "at", "of", "on", "in"]);

export function normaliseDescription(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-zऀ-ॿ\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function firstWord(normalised: string): string | null {
  for (const w of normalised.split(" ")) if (w.length >= 3 && !STOP.has(w)) return w;
  return null;
}

/** Build the memory from past (description, category) pairs, newest first. */
export function buildCategoryMemory(
  rows: { description: string; category: string }[],
  allowed: readonly string[]
): CategoryMemory {
  const exact = new Map<string, Map<string, number>>();
  const word = new Map<string, Map<string, number>>();
  const bump = (m: Map<string, Map<string, number>>, k: string, c: string) => {
    const inner = m.get(k) ?? new Map<string, number>();
    inner.set(c, (inner.get(c) ?? 0) + 1);
    m.set(k, inner);
  };
  for (const r of rows) {
    if (!allowed.includes(r.category)) continue;
    const n = normaliseDescription(r.description);
    if (!n) continue;
    bump(exact, n, r.category);
    const w = firstWord(n);
    if (w) bump(word, w, r.category);
  }
  // Keep a key only when one category clearly dominates it.
  const settle = (m: Map<string, Map<string, number>>, minUses: number) => {
    const out: Record<string, string> = {};
    for (const [k, counts] of m) {
      let best = "";
      let bestN = 0;
      let total = 0;
      for (const [c, n] of counts) {
        total += n;
        if (n > bestN) {
          best = c;
          bestN = n;
        }
      }
      if (total >= minUses && bestN / total >= 0.6) out[k] = best;
      if (Object.keys(out).length >= 600) break;
    }
    return out;
  };
  return { exact: settle(exact, 1), word: settle(word, 2) };
}

/** The remembered category for what is being typed, or null. */
export function suggestCategory(description: string, memory: CategoryMemory | null): string | null {
  if (!memory) return null;
  const n = normaliseDescription(description);
  if (n.length < 3) return null;
  if (memory.exact[n]) return memory.exact[n];
  const w = firstWord(n);
  return w ? memory.word[w] ?? null : null;
}
