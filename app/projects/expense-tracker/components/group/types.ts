import type { SplitMode } from "../../../../../modules/expense-tracker/balance";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { headlineMoney } from "../../ui";

export type Member = {
  userId: string;
  email: string;
  name: string;
  isActive: boolean;
  isGuest?: boolean;
  // Per-member notification preference for this group.
  muted?: boolean;
};

export type Group = {
  _id: string;
  name: string;
  description: string;
  createdBy: string;
  members: Member[];
  shareId?: string | null;
  // Members who asked the creator to delete the group (only the creator can).
  deleteRequests?: { userId: string; name: string; requestedAt: string }[];
};

export type Balance = {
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
  // When the creditor last nudged the debtor about this transfer; null/absent
  // if never. Reminders are rate-limited to one per 24h server-side.
  remindedAt?: string | null;
  /** The creditor's UPI ID — sent only on the viewer's own debts, in INR groups. */
  toUpi?: string;
};

export type Expense = {
  _id: string;
  splitMode?: SplitMode;
  paidBy: { id: string; name: string };
  amount: number;
  currency?: string;
  // Amount frozen in base currency at write time; absent on pre-multi-currency
  // rows, which fall back to `amount`.
  amountBase?: number;
  description: string;
  category: string;
  date: string;
  splitAmong: { memberId: string; name: string }[];
  splits: { memberId: string; name: string; amount: number }[];
  isSettlement?: boolean;
};

export type SettlementTransfer = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  paidAt: string;
};

export type SettlementRecord = {
  settlementId: string;
  settledAt: string;
  expenses: Expense[];
  // Settle-up payments actually made before the batch closed. Empty for
  // batches closed with no individual payments, and for pre-existing batches
  // recorded before settlements were tracked — both fall back to the plan
  // recomputed from Paid − Share.
  transfers?: SettlementTransfer[];
};

export type ActivityRow = {
  _id: string;
  actorId: string;
  actorName: string;
  kind: string;
  text: string;
  at: string;
};

/** Guests have no account; the server gives them "guest:…" ids. */
export function isGuestId(id: string): boolean {
  return id.startsWith("guest:");
}

/**
 * Whole units for headline figures, but paise are kept under 1 so a tiny
 * debt never reads as "You owe ₹0".
 */
export function bigMoney(amount: number, currency: string): string {
  return Math.abs(amount) < 1 ? formatMoney(amount, currency) : headlineMoney(amount, currency);
}

export const MINT = "#5cf2b5";
export const ROSE = "#ff6b8a";
