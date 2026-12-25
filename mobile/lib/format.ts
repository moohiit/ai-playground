import { formatMoney } from "./currency";
import { localISODate } from "./dates";

/**
 * Money for big headline numbers: whole units, no paise — ₹1,26,864 rather
 * than ₹1,26,864.09. Rows and totals that people reconcile keep formatMoney.
 */
export function headlineMoney(amount: number, currency = "INR"): string {
  if (!Number.isFinite(amount)) return formatMoney(0, currency).replace(/\.00$/, "");
  // Round away from zero symmetrically, so -2.5 and 2.5 match in size.
  const whole = Math.sign(amount) * Math.round(Math.abs(amount));
  return formatMoney(whole === 0 ? 0 : whole, currency).replace(/\.00$/, "");
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// A stored day (an expense's date) is UTC midnight of the day the person
// picked; read its UTC parts or anyone west of UTC sees the previous day.
const STORED_DAY = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?(Z|\+00:00))?$/;

/**
 * YYYY-MM-DD for grouping. Stored days ("2026-12-21" or UTC-midnight ISO)
 * keep their calendar day; real timestamps (createdAt, activity `at`) and
 * Date objects land on the person's local day.
 */
export function dayKey(date: string | Date): string {
  if (typeof date === "string") {
    if (STORED_DAY.test(date)) return date.slice(0, 10);
    const d = new Date(date);
    return Number.isNaN(d.getTime()) ? "" : localISODate(d);
  }
  return Number.isNaN(date.getTime()) ? "" : localISODate(date);
}

/** "Today", "Yesterday", otherwise "Mon 21 Dec" (plus the year when it isn't this year). */
export function dayLabel(date: string | Date): string {
  const key = dayKey(date);
  if (!key) return "";
  const now = new Date();
  if (key === localISODate(now)) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === localISODate(yesterday)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  // Weekday from the calendar day itself, independent of the device zone.
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const label = `${weekday} ${d} ${MONTHS[m - 1]}`;
  return y === now.getFullYear() ? label : `${label} ${y}`;
}

export type DaySection<T> = {
  /** YYYY-MM-DD */
  key: string;
  /** "Today", "Yesterday", "Mon 21 Dec" … */
  title: string;
  /** Sum of getAmount over the day's items; 0 when no getAmount is given. */
  total: number;
  data: T[];
};

/**
 * Groups items by day for a SectionList. Sections come in the order their
 * first item appears, so pass the list already sorted (newest first).
 */
export function toDaySections<T>(
  items: readonly T[],
  getDate: (item: T) => string | Date,
  getAmount?: (item: T) => number
): DaySection<T>[] {
  const byKey = new Map<string, DaySection<T>>();
  for (const item of items) {
    const raw = getDate(item);
    const key = dayKey(raw);
    let section = byKey.get(key);
    if (!section) {
      section = { key, title: key ? dayLabel(raw) : "No date", total: 0, data: [] };
      byKey.set(key, section);
    }
    section.data.push(item);
    if (getAmount) {
      const n = getAmount(item);
      // Rounded to paise as it goes, so 0.1 + 0.2 shows as 0.30, not 0.30000000000000004.
      if (Number.isFinite(n)) section.total = Math.round((section.total + n) * 100) / 100;
    }
  }
  return [...byKey.values()];
}
