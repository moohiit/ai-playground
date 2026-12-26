/**
 * What POST /scan returns, as much of it as the add sheet reads besides the
 * lines and charges (those go through itemsFromScan). A scan is a receipt, or
 * a payment confirmation screen from a UPI, wallet or bank app: for a payment
 * `vendor` is who was paid (or who paid, when `direction` is "income"),
 * `total` the amount, and `note` the message typed with it. Servers before
 * payments were read send neither `kind` nor `direction`: that is a receipt.
 */
export type ScanResult = {
  kind?: "receipt" | "payment";
  direction?: "expense" | "income";
  vendor?: string;
  date?: string;
  total?: number;
  category?: string;
  note?: string;
};

export type ScanFill = {
  /** A payment screenshot, not a bill: nothing to split by item. */
  payment: boolean;
  direction: "expense" | "income";
  /** A receipt's shop; a payment's payee, then what it was for: "Rahul Sharma · Dinner". */
  description: string;
};

export function scanFill(raw: unknown): ScanFill {
  const r = (raw ?? {}) as ScanResult;
  const payment = r.kind === "payment";
  const vendor = typeof r.vendor === "string" ? r.vendor.trim() : "";
  const note = payment && typeof r.note === "string" ? r.note.trim() : "";
  return {
    payment,
    direction: payment && r.direction === "income" ? "income" : "expense",
    description: vendor && note ? `${vendor} · ${note}` : vendor || note,
  };
}
