import type { SplitMode } from "./types";

export type SplitValue = { memberId: string; value: number };

/**
 * Client-side mirror of calculateSplits in modules/expense-tracker/balance.ts.
 *
 * The server is authoritative — this exists so the add-expense form can show
 * what each member will owe as the user types, rather than after a round trip.
 * Keep the two in step: the rounding rule (each part rounded to cents as it is
 * allocated, the last member taking the residue) is what guarantees the parts
 * sum to exactly the amount, and a divergence here would quietly promise a
 * different division from the one that gets saved.
 */
export function calculateSplits(
  amount: number,
  splitAmong: { memberId: string; name: string }[],
  mode: SplitMode = "equal",
  values?: SplitValue[]
): { memberId: string; name: string; amount: number }[] {
  if (splitAmong.length === 0) return [];
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const byId = new Map((values ?? []).map((v) => [v.memberId, v.value]));

  // `items` values are already per-member amounts (splitValuesFromItems), as
  // on the server. Treating them as weights here showed a preview that
  // differed from what was saved.
  if (mode === "exact" || mode === "items") {
    return splitAmong.map((m) => ({
      memberId: m.memberId,
      name: m.name,
      amount: round2(byId.get(m.memberId) ?? 0),
    }));
  }

  const weights = splitAmong.map((m) =>
    mode === "equal" ? 1 : Math.max(0, byId.get(m.memberId) ?? 0)
  );
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const effective = totalWeight > 0 ? weights : splitAmong.map(() => 1);
  const effectiveTotal = totalWeight > 0 ? totalWeight : splitAmong.length;

  let allocated = 0;
  return splitAmong.map((m, i) => {
    const isLast = i === splitAmong.length - 1;
    const amt = isLast
      ? round2(amount - allocated)
      : round2((effective[i] / effectiveTotal) * amount);
    allocated = round2(allocated + amt);
    return { memberId: m.memberId, name: m.name, amount: amt };
  });
}

/**
 * Mirror of splitValuesFromItems in modules/expense-tracker/balance.ts — see
 * the note on calculateSplits above for why a copy exists and what must stay
 * in step. The server recomputes this on save; this is for the live preview.
 */
export function splitValuesFromItems(
  amount: number,
  items: { price: number; quantity?: number; assignedTo?: string[] }[],
  splitAmong: { memberId: string }[]
): SplitValue[] {
  const ids = splitAmong.map((m) => m.memberId);
  if (ids.length === 0) return [];

  const totals = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const item of items) {
    // A discount line may carry a negative price; quantity never should.
    const line = item.price * Math.max(0, item.quantity ?? 1);
    // Only assignees who are actually in the split — a member removed from
    // splitAmong after assigning must not keep a share of the line.
    const owners = (item.assignedTo ?? []).filter((id) => totals.has(id));
    const share = owners.length > 0 ? owners : ids;
    const each = line / share.length;
    for (const id of share) totals.set(id, (totals.get(id) ?? 0) + each);
  }

  // Tax, tip, service and any discount follow what each person ordered: the
  // whole bill is scaled in proportion to their lines. Sharing the leftover
  // equally made the ₹100 coffee pay the same tax as the ₹900 meal, and let a
  // discount push a light eater below zero. Someone whose lines net to
  // nothing pays nothing. With no usable lines at all, split equally.
  const weights = ids.map((id) => Math.max(0, totals.get(id) ?? 0));
  const weightTotal = weights.reduce((s, w) => s + w, 0);
  const raw = ids.map((_, i) =>
    weightTotal > 0 ? (weights[i] / weightTotal) * amount : amount / ids.length
  );

  // Round each part to cents, then put the leftover cent or two on the
  // biggest share — never on someone who owes nothing, which could leave them
  // at -0.01.
  const values = raw.map((r) => Math.round(r * 100) / 100);
  const drift =
    Math.round((amount - values.reduce((s, v) => s + v, 0)) * 100) / 100;
  if (drift !== 0) {
    let k = 0;
    for (let i = 1; i < raw.length; i++) if (raw[i] > raw[k]) k = i;
    values[k] = Math.round((values[k] + drift) * 100) / 100;
  }
  return ids.map((id, i) => ({ memberId: id, value: values[i] }));
}

export const SPLIT_MODES: { id: SplitMode; label: string }[] = [
  { id: "equal", label: "Equally" },
  { id: "shares", label: "By shares" },
  { id: "exact", label: "Exact amounts" },
  { id: "percent", label: "By percent" },
  { id: "items", label: "By item" },
];

export const SPLIT_HINT: Record<SplitMode, string> = {
  equal: "",
  shares: "Shares per person (a couple counting double is 2)",
  exact: "Amount per person",
  percent: "Percent per person",
  items: "Tap the people each line is for — anything left unassigned is shared",
};

/** Short label for a non-equal split, shown on expense rows. */
export const SPLIT_LABEL: Record<SplitMode, string> = {
  equal: "equally",
  shares: "by shares",
  exact: "exact amounts",
  percent: "by percent",
  items: "by item",
};
