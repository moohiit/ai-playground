import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { headlineMoney } from "../../ui";

/** Up to 99,99,99,999 — far past any real bill, short of float trouble. */
const MAX_INT_DIGITS = 9;

export type PadKey =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "00" | "." | "back" | "clear";

/** The amount text after one key on the number pad: at most two decimals. */
export function pressKey(raw: string, key: PadKey): string {
  if (key === "clear") return "";
  if (key === "back") return raw.slice(0, -1);
  if (key === ".") {
    if (raw.includes(".")) return raw;
    return raw === "" ? "0." : `${raw}.`;
  }
  const dot = raw.indexOf(".");
  if (dot !== -1) {
    const room = 2 - (raw.length - dot - 1);
    return room > 0 ? raw + key.slice(0, room) : raw;
  }
  const next = (raw + key).replace(/^0+(?=\d)/, "");
  return next.length > MAX_INT_DIGITS ? raw : next;
}

/** Typed or pasted text reduced to a valid amount: digits, one dot, two decimals. */
export function sanitizeAmount(text: string): string {
  let s = text.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
  const [intPart, frac] = s.split(".");
  const int = intPart.replace(/^0+(?=\d)/, "").slice(0, MAX_INT_DIGITS);
  if (frac === undefined) return int;
  return `${int || "0"}.${frac.slice(0, 2)}`;
}

/** "125000.5" → "1,25,000.5": lakh grouping, decimals kept as typed. */
export function groupAmount(raw: string): string {
  if (!raw) return "";
  const [int, frac] = raw.split(".");
  const grouped = Number(int || "0").toLocaleString("en-IN", { maximumFractionDigits: 0 });
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** A stored amount as editable text: 3115.6 → "3115.6", 250 → "250". */
export function amountText(n: number): string {
  return Number.isFinite(n) && n > 0 ? String(Math.round(n * 100) / 100) : "";
}

/** Whole amounts without paise (headlineMoney); anything with paise in full. */
export function shortMoney(n: number, currency: string): string {
  return Math.round(n * 100) % 100 === 0 ? headlineMoney(n, currency) : formatMoney(n, currency);
}
