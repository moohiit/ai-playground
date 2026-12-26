import type { Direction, ScanResult } from "../../lib/types";

export type ScanFill = {
  /** A payment screenshot, not a bill: nothing to split by item. */
  payment: boolean;
  direction: Direction;
  /** A receipt's shop; a payment's payee, then what it was for: "Rahul Sharma · Dinner". */
  description: string;
};

/**
 * What a scan fills in besides the amount, the date, the category and the
 * lines (lib/splits.ts reads those). Mirrors the web add sheet.
 */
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
