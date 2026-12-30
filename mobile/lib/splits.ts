import type { BillCharge, ExpenseItem, SplitMode } from "./types";

export type SplitValue = { memberId: string; value: number };

/**
 * Client-side mirror of calculateSplits in modules/expense-tracker/balance.ts.
 *
 * The server is authoritative — this exists so the add-expense form can show
 * what each member will owe as the user types, rather than after a round trip.
 * Keep the two in step: a divergence here would quietly promise a different
 * division from the one that gets saved. tests/splits.test.ts at the repo
 * root runs both copies on the same inputs.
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
  const parts = shareInCents(amount, totalWeight > 0 ? weights : splitAmong.map(() => 1));
  return splitAmong.map((m, i) => ({ memberId: m.memberId, name: m.name, amount: parts[i] }));
}

/**
 * Exact copy of shareInCents in modules/expense-tracker/balance.ts: share
 * `amount` out in whole cents in proportion to `weights` — everyone's exact
 * share rounded down, then the leftover cents one each to those cut the most
 * (the later member on a tie). Parts sum to the amount, a zero weight gets
 * zero, and nothing goes negative.
 */
export function shareInCents(amount: number, weights: number[]): number[] {
  const sign = amount < 0 ? -1 : 1;
  const cents = Math.round(Math.abs(amount) * 100);
  const weightTotal = weights.reduce((s, w) => s + w, 0);
  const exact = weights.map((w) => (w / weightTotal) * cents);
  // A hair of slack so floating point's 2.9999999 for 3 rounds down to 3.
  const parts = exact.map((x) => Math.floor(x + 1e-7));
  let left = cents - parts.reduce((s, p) => s + p, 0);
  const order = exact
    .map((x, i) => ({ i, cut: x - parts[i] }))
    .sort((a, b) => b.cut - a.cut || b.i - a.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k].i] += 1;
  return parts.map((p) => (p === 0 ? 0 : (sign * p) / 100));
}

// ── Split by item ────────────────────────────────────
//
// An exact copy of the "Split by item" section of
// modules/expense-tracker/balance.ts — see the note on calculateSplits above
// for why a copy exists. The server recomputes all of it on save; this is for
// the live preview and the checks before saving. Scratch tests run both
// copies on the same bills and expect identical results.

/**
 * A receipt line. `price` is the price of ONE unit — everywhere: the scan
 * prompt asks for it, both clients edit it, and a line always costs
 * `price × quantity`.
 */
export type ItemLine = { price: number; quantity?: number; assignedTo?: string[] };

/**
 * How far items + charges may sit from the amount, in currency units, once
 * charges are listed: a printed round-off, a paisa lost turning a line total
 * into a unit price. Anything further means a line or a charge is wrong.
 */
export const ITEM_SPLIT_TOLERANCE = 1;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What one line costs: unit price × quantity. */
export function lineTotal(item: ItemLine): number {
  // A discount line may carry a negative price; quantity never should.
  return item.price * Math.max(0, item.quantity ?? 1);
}

/** The lines added up, to the cent. */
export function itemsTotal(items: ItemLine[]): number {
  return r2(items.reduce((s, it) => s + lineTotal(it), 0));
}

/** The charges added up (discounts subtract), to the cent. */
export function chargesTotal(charges: BillCharge[] | undefined): number {
  return r2((charges ?? []).reduce((s, c) => s + c.amount, 0));
}

/** amount − (items + charges), to the cent: what the listed bill leaves out. */
export function itemChargesGap(
  amount: number,
  items: ItemLine[],
  charges: BillCharge[] | undefined
): number {
  return r2(amount - itemsTotal(items) - chargesTotal(charges));
}

/**
 * Why an item split can't be saved as it stands, or null when it can.
 *
 * Only a bill that lists its charges is checked: then items + charges are the
 * whole bill and must come to the amount. Without charges the lines may
 * differ from the amount as they always could — tax and tip were never
 * listed — and the whole amount follows each person's lines.
 */
export function itemChargesProblem(
  amount: number,
  items: ItemLine[],
  charges: BillCharge[] | undefined
): string | null {
  if (!charges || charges.length === 0) return null;
  const gap = itemChargesGap(amount, items, charges);
  if (Math.abs(gap) <= ITEM_SPLIT_TOLERANCE + 1e-9) return null;
  const listed = r2(amount - gap);
  return `Items and charges must add up to the amount: they come to ${listed.toFixed(
    2
  )}, the amount is ${amount.toFixed(2)}`;
}

/**
 * Each member's share of the lines alone, before any charge (unrounded).
 *
 * Each line is divided among the members it was assigned to; a line assigned
 * to nobody is shared by everyone, which is the right reading for a service
 * charge and a forgiving default for anything the user did not get round to.
 */
export function itemSubtotals(items: ItemLine[], ids: string[]): Map<string, number> {
  const totals = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return totals;
  for (const item of items) {
    const line = lineTotal(item);
    // Only assignees who are actually in the split — a member removed from
    // splitAmong after assigning must not keep a share of the line.
    const owners = (item.assignedTo ?? []).filter((id) => totals.has(id));
    const share = owners.length > 0 ? owners : ids;
    const each = line / share.length;
    for (const id of share) totals.set(id, (totals.get(id) ?? 0) + each);
  }
  return totals;
}

/**
 * Turn assigned receipt lines into an exact amount per member.
 *
 * Charges follow what each person had: everyone pays their lines plus the
 * same fraction of every charge, sub × (1 + C/S) — which is the whole amount
 * shared in proportion to the lines, sub / S × amount. That is what is
 * computed, and rounded once, so listing the charges changes nothing about
 * the numbers: it only lets the bill be checked (itemChargesProblem) and each
 * person's share of tax, tip and discount be shown (itemSplitBreakdown). A
 * bill with no charges listed divides exactly as it always did.
 */
export function splitValuesFromItems(
  amount: number,
  items: ItemLine[],
  splitAmong: { memberId: string }[]
): SplitValue[] {
  const ids = splitAmong.map((m) => m.memberId);
  if (ids.length === 0) return [];

  const totals = itemSubtotals(items, ids);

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

/** One member's item-split share, as shown: their lines, their part of the charges, and the total they owe. */
export type ItemShare = { memberId: string; items: number; charges: number; total: number };

/**
 * Each member's share split into what they had and their part of the
 * charges, for display. `total` is exactly splitValuesFromItems — the one
 * rounding — and `charges` is simply the rest of it, so the parts on screen
 * always add up to what is saved.
 */
export function itemSplitBreakdown(
  amount: number,
  items: ItemLine[],
  splitAmong: { memberId: string }[]
): ItemShare[] {
  const ids = splitAmong.map((m) => m.memberId);
  const subs = itemSubtotals(items, ids);
  return splitValuesFromItems(amount, items, splitAmong).map((v) => {
    const own = r2(Math.max(0, subs.get(v.memberId) ?? 0));
    return { memberId: v.memberId, items: own, charges: r2(v.value - own), total: v.value };
  });
}

// ── Item split: the form's checks (app only) ─────────

/** Lines nobody in the split has been given — saving waits for them. A free line needs no one. */
export function unassignedItems(items: ItemLine[], memberIds: string[]): number[] {
  const inSplit = new Set(memberIds);
  const out: number[] = [];
  items.forEach((it, i) => {
    if (lineTotal(it) === 0) return;
    if (!(it.assignedTo ?? []).some((id) => inSplit.has(id))) out.push(i);
  });
  return out;
}

/**
 * Lines and charges from a scan, ready for the form. `price` is the unit
 * price (the server makes sure of it); lines start unassigned.
 */
export function itemsFromScan(raw: unknown): { items: ExpenseItem[]; charges: BillCharge[] } {
  const r = (raw ?? {}) as { items?: unknown; charges?: unknown };
  const items: ExpenseItem[] = Array.isArray(r.items)
    ? r.items
        .map((x) => x as Partial<ExpenseItem>)
        .filter((it) => typeof it.price === "number" && Number.isFinite(it.price))
        .map((it) => ({
          name: String(it.name ?? "").trim() || "Item",
          quantity:
            typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : 1,
          price: it.price as number,
          assignedTo: [],
        }))
    : [];
  const charges: BillCharge[] = Array.isArray(r.charges)
    ? r.charges
        .map((x) => x as Partial<BillCharge>)
        .filter((c) => typeof c.amount === "number" && Number.isFinite(c.amount) && c.amount !== 0)
        .map((c) => ({ label: String(c.label ?? "").trim() || "Charge", amount: c.amount as number }))
    : [];
  return { items, charges };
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
  items: "Tap who had each item — tax, service and tip follow what each person had",
};

/** Short label for a non-equal split, shown on expense rows. */
export const SPLIT_LABEL: Record<SplitMode, string> = {
  equal: "equally",
  shares: "by shares",
  exact: "exact amounts",
  percent: "by percent",
  items: "by item",
};
