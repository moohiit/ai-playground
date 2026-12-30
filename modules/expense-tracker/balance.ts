import type { ExpenseDoc } from "./models";

export type MemberBalance = {
  memberId: string;
  name: string;
  totalPaid: number;
  totalOwed: number;
  netBalance: number;
};

export type Settlement = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
};

/**
 * How an expense is divided among the members it is split with.
 *
 * - `equal`   — the same amount each (the historical behaviour, still default)
 * - `shares`  — weights, e.g. a couple counting double: 2 / 1 / 1
 * - `exact`   — an amount per member, entered directly
 * - `percent` — a percentage per member, summing to 100
 *
 * Leaving someone out entirely is not a mode: drop them from `splitAmong`.
 */
export type SplitMode = "equal" | "shares" | "exact" | "percent" | "items";

export type SplitValue = { memberId: string; value: number };

// ── Split by item ────────────────────────────────────
//
// mobile/lib/splits.ts carries an exact copy of everything in this section
// (the Expo app cannot import from here); the web imports it directly. Change
// one, change the other — scratch tests run both on the same bills.

/**
 * A receipt line. `price` is the price of ONE unit — everywhere: the scan
 * prompt asks for it, both clients edit it, and a line always costs
 * `price × quantity`.
 */
export type ItemLine = { price: number; quantity?: number; assignedTo?: string[] };

/**
 * A bill-level charge kept apart from the items: tax/GST, service charge,
 * tip, delivery or packaging fees, a printed round-off — and discounts, as
 * negative amounts. Shared by what each person had (see splitValuesFromItems).
 */
export type BillCharge = { label: string; amount: number };

/**
 * How far items + charges may sit from the amount, in currency units, once
 * charges are listed: a printed round-off, a paisa lost turning a line total
 * into a unit price. Anything further means a line or a charge is wrong.
 */
export const ITEM_SPLIT_TOLERANCE = 1;

/** What one line costs: unit price × quantity. */
export function lineTotal(item: ItemLine): number {
  // A discount line may carry a negative price; quantity never should.
  return item.price * Math.max(0, item.quantity ?? 1);
}

/** The lines added up, to the cent. */
export function itemsTotal(items: ItemLine[]): number {
  return round2(items.reduce((s, it) => s + lineTotal(it), 0));
}

/** The charges added up (discounts subtract), to the cent. */
export function chargesTotal(charges: BillCharge[] | undefined): number {
  return round2((charges ?? []).reduce((s, c) => s + c.amount, 0));
}

/** amount − (items + charges), to the cent: what the listed bill leaves out. */
export function itemChargesGap(
  amount: number,
  items: ItemLine[],
  charges: BillCharge[] | undefined
): number {
  return round2(amount - itemsTotal(items) - chargesTotal(charges));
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
  const listed = round2(amount - gap);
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
 * bill with no charges listed — every expense saved before they existed —
 * divides exactly as it always did. If the lines exceed the total, as with a
 * discount, the same proportion scales everyone down.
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
    const own = round2(Math.max(0, subs.get(v.memberId) ?? 0));
    return { memberId: v.memberId, items: own, charges: round2(v.value - own), total: v.value };
  });
}

/**
 * Share `amount` out in whole cents, in proportion to `weights` (which must
 * not all be zero). Everyone first gets their exact share rounded down; the
 * cents left over go one each to the people whose shares were cut the most.
 * So the parts sum to exactly `amount`, nobody is more than a cent from their
 * exact share, and a zero weight gets exactly zero — never a stray cent, never
 * a negative one. On a tie the later member gets the cent, which keeps an even
 * three-way split of 100 at 33.33 / 33.33 / 33.34, as it always was.
 *
 * mobile/lib/splits.ts has an exact copy; tests/splits.test.ts checks the two
 * agree.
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

/**
 * Divide `amount` among `splitAmong`.
 *
 * For the proportional modes (equal, shares, percent) the parts sum to exactly
 * `amount` and none is negative: see shareInCents. The last member used to
 * take whatever rounding left over, which could be -0.01 (0.02 among four) or
 * a cent for someone on 0%. For `exact` and `items` the values are already
 * amounts (the schema checks exact ones sum), so nothing is adjusted.
 */
export function calculateSplits(
  amount: number,
  splitAmong: { memberId: string; name: string }[],
  mode: SplitMode = "equal",
  values?: SplitValue[]
): { memberId: string; name: string; amount: number }[] {
  if (splitAmong.length === 0) return [];

  const byId = new Map((values ?? []).map((v) => [v.memberId, v.value]));

  if (mode === "exact" || mode === "items") {
    return splitAmong.map((m) => ({
      memberId: m.memberId,
      name: m.name,
      amount: round2(byId.get(m.memberId) ?? 0),
    }));
  }

  // Weight per member for the proportional modes. `equal` is the same
  // calculation with every weight at 1, which keeps one code path for the
  // rounding rule rather than two that could drift apart.
  const weights = splitAmong.map((m) =>
    mode === "equal" ? 1 : Math.max(0, byId.get(m.memberId) ?? 0)
  );
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  // Every weight zero (or missing) would divide by zero; fall back to equal
  // rather than handing the whole amount to the last member.
  const parts = shareInCents(amount, totalWeight > 0 ? weights : splitAmong.map(() => 1));
  return splitAmong.map((m, i) => ({ memberId: m.memberId, name: m.name, amount: parts[i] }));
}

/**
 * Running balances per member, in the group's base-currency terms.
 *
 * Every figure is taken from `amountBase` — the amount frozen in base currency
 * at write time — with split amounts (stored in the ENTRY currency) scaled by
 * the same base/entry ratio getSummary uses. Summing the raw `amount` fields
 * added dollars to rupees in any group where two members entered expenses in
 * different currencies, and the settle-up plan derived from those balances
 * then told people to pay meaningless sums. For a single-currency group the
 * ratio is 1 and nothing changes.
 */
export function calculateBalances(expenses: ExpenseDoc[]): MemberBalance[] {
  const map = new Map<
    string,
    { name: string; totalPaid: number; totalOwed: number }
  >();

  for (const exp of expenses) {
    if (exp.type !== "group") continue;

    const baseAmt = exp.amountBase ?? exp.amount;
    const ratio = exp.amount > 0 ? baseAmt / exp.amount : 1;

    const payerId = exp.paidBy.id;
    if (!map.has(payerId)) {
      map.set(payerId, { name: exp.paidBy.name, totalPaid: 0, totalOwed: 0 });
    }
    map.get(payerId)!.totalPaid += baseAmt;

    for (const split of exp.splits) {
      if (!map.has(split.memberId)) {
        map.set(split.memberId, {
          name: split.name,
          totalPaid: 0,
          totalOwed: 0,
        });
      }
      map.get(split.memberId)!.totalOwed += split.amount * ratio;
    }
  }

  return Array.from(map.entries()).map(([memberId, data]) => ({
    memberId,
    name: data.name,
    totalPaid: round2(data.totalPaid),
    totalOwed: round2(data.totalOwed),
    netBalance: round2(data.totalPaid - data.totalOwed),
  }));
}

export function calculateSettlements(balances: MemberBalance[]): Settlement[] {
  const debtors = balances
    .filter((b) => b.netBalance < -0.01)
    .map((b) => ({ id: b.memberId, name: b.name, amount: -b.netBalance }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter((b) => b.netBalance > 0.01)
    .map((b) => ({ id: b.memberId, name: b.name, amount: b.netBalance }))
    .sort((a, b) => b.amount - a.amount);

  const settlements: Settlement[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const transfer = Math.min(debtors[i].amount, creditors[j].amount);
    if (transfer > 0.01) {
      settlements.push({
        from: { id: debtors[i].id, name: debtors[i].name },
        to: { id: creditors[j].id, name: creditors[j].name },
        amount: round2(transfer),
      });
    }

    debtors[i].amount -= transfer;
    creditors[j].amount -= transfer;

    if (debtors[i].amount < 0.01) i++;
    if (creditors[j].amount < 0.01) j++;
  }

  return settlements;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
