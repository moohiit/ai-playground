import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import {
  ITEM_SPLIT_TOLERANCE,
  itemChargesGap,
  lineTotal,
  type BillCharge,
  type ItemLine,
} from "../../../../../modules/expense-tracker/balance";
import type { ExpenseItem } from "../../../../../modules/expense-tracker/models";

/**
 * The web form's side of "split by item". The maths is the server's own
 * (modules/expense-tracker/balance.ts, imported as is); these are the form's
 * checks and the scan hand-off, kept in step with the app's copies in
 * mobile/lib/splits.ts and mobile/components/add/ItemSplit.tsx.
 */

export type { BillCharge };

/** Money without ".00" — receipts are mostly whole rupees. */
export const itemMoney = (n: number, currency: string) =>
  formatMoney(n, currency).replace(/\.00$/, "");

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
          quantity: typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : 1,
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

/**
 * The lines and charges as they should be saved: a nameless line gets a
 * name, a nameless charge a label (the database requires both), and empty
 * rows left behind by "Add" are dropped.
 */
export function cleanItemSplit(
  items: ExpenseItem[],
  charges: BillCharge[]
): { items: ExpenseItem[]; charges: BillCharge[] } {
  return {
    items: items
      .filter((it) => it.name.trim() || it.price !== 0)
      .map((it, i) => ({ ...it, name: it.name.trim() || `Item ${i + 1}` })),
    charges: charges
      .filter((c) => c.amount !== 0)
      .map((c) => ({ ...c, label: c.label.trim() || (c.amount < 0 ? "Discount" : "Charge") })),
  };
}

/**
 * Why the item split can't be saved yet, said for the person — or null.
 *
 * Unassigned items are this form's rule (the server still shares them with
 * everyone, as apps up to 1.17 expect); charges that don't add up with the
 * items are the server's rule too, checked here first so the message comes
 * before the round trip.
 */
export function itemSplitBlocker(
  amount: number,
  items: ExpenseItem[],
  charges: BillCharge[],
  memberIds: string[],
  currency: string
): string | null {
  if (items.length === 0 && charges.length === 0) {
    return "Add the items from the bill, or scan it";
  }
  const open = unassignedItems(items, memberIds);
  if (open.length === 1) {
    return `Nobody has "${items[open[0]].name || "an item"}" yet — tap who had it`;
  }
  if (open.length > 1) return `${open.length} items aren't assigned yet — tap who had each`;
  if (charges.length > 0 && amount > 0) {
    const gap = itemChargesGap(amount, items, charges);
    if (Math.abs(gap) > ITEM_SPLIT_TOLERANCE + 1e-9) {
      return `Items and charges come to ${formatMoney(amount - gap, currency)}, but the amount is ${formatMoney(amount, currency)}`;
    }
  }
  return null;
}
