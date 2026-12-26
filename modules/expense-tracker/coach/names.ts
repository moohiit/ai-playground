// Resolving a name the user typed ("goa", "Rahul") against real group and
// people names. Case-insensitive; exact beats prefix beats partial.

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function matchByName<T>(items: T[], query: string, nameOf: (t: T) => string): T[] {
  const q = norm(query);
  if (!q) return [];
  const exact = items.filter((t) => norm(nameOf(t)) === q);
  if (exact.length) return exact;
  const prefix = items.filter((t) => norm(nameOf(t)).startsWith(q));
  if (prefix.length) return prefix;
  const partial = items.filter((t) => {
    const n = norm(nameOf(t));
    return n.includes(q) || (n.length >= 3 && q.includes(n));
  });
  if (partial.length) return partial;
  // Every word of the query appears in the name: "goa 2026" → "Goa trip 2026".
  const words = q.split(" ").filter((w) => w.length >= 2);
  if (words.length < 2) return [];
  return items.filter((t) => {
    const n = norm(nameOf(t));
    return words.every((w) => n.includes(w));
  });
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
