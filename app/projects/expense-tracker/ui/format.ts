import { formatMoney } from "../../../../modules/expense-tracker/currencies";

/**
 * Big headline figures drop the paise: (126864.09, "INR") → "₹1,26,864".
 * Rounds half away from zero so -2.5 shows as -₹3, like +2.5 shows ₹3.
 */
export function headlineMoney(amount: number, currency = "INR"): string {
  if (!Number.isFinite(amount)) return formatMoney(0, currency).replace(/\.00$/, "");
  const whole = Math.sign(amount) * Math.round(Math.abs(amount));
  // `+ 0` turns -0 into 0 so a rounded "-₹0" can't appear.
  return formatMoney(whole + 0, currency).replace(/\.00$/, "");
}

export type DateInput = string | number | Date;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Ymd = { y: number; m: number; d: number };

/**
 * The calendar day a value belongs to. Stored days (an expense's `date`)
 * are UTC midnight of the picked day, so for those — and for bare
 * "YYYY-MM-DD" strings — the UTC parts are the day; reading them in local
 * time would show the previous day west of UTC. Any other instant
 * (createdAt, activity stamps) is read in local time.
 */
function toYmd(input: DateInput): Ymd | null {
  if (typeof input === "string") {
    const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
    if (bare) return { y: +bare[1], m: +bare[2] - 1, d: +bare[3] };
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const utcMidnight =
    typeof input !== "number" &&
    !(input instanceof Date) &&
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;
  return utcMidnight
    ? { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate() }
    : { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
}

function keyOf({ y, m, d }: Ymd): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function localYmd(date: Date, offsetDays = 0): Ymd {
  const shifted = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays);
  return { y: shifted.getFullYear(), m: shifted.getMonth(), d: shifted.getDate() };
}

/** "YYYY-MM-DD" of the day `date` falls on; "" when it isn't a valid date. */
export function dayKey(date: DateInput): string {
  const ymd = toYmd(date);
  return ymd ? keyOf(ymd) : "";
}

/** "Today", "Yesterday", "Tomorrow", else "Mon 21 Dec" (plus the year when it isn't this year). */
export function dayLabel(date: DateInput, now: Date = new Date()): string {
  const ymd = toYmd(date);
  if (!ymd) return "";
  const key = keyOf(ymd);
  if (key === keyOf(localYmd(now))) return "Today";
  if (key === keyOf(localYmd(now, -1))) return "Yesterday";
  if (key === keyOf(localYmd(now, 1))) return "Tomorrow";
  // Weekday from the calendar parts, so it can't drift with the time zone.
  const weekday = WEEKDAYS[new Date(Date.UTC(ymd.y, ymd.m, ymd.d)).getUTCDay()];
  const base = `${weekday} ${ymd.d} ${MONTHS[ymd.m]}`;
  return ymd.y === now.getFullYear() ? base : `${base} ${ymd.y}`;
}

export type DayGroup<T> = {
  /** "YYYY-MM-DD" ("" for items without a valid date). */
  key: string;
  /** "Today", "Yesterday", "Mon 21 Dec"… */
  label: string;
  items: T[];
  /** Sum of getAmount over the day's items; 0 when getAmount isn't given. */
  total: number;
};

/**
 * Buckets items by day for sticky date headers. Groups come out in the order
 * their first item appears and keep the items' order, so a list already
 * sorted newest-first stays that way.
 */
export function groupByDay<T>(
  items: readonly T[],
  getDate: (item: T) => DateInput,
  getAmount?: (item: T) => number
): DayGroup<T>[] {
  const now = new Date();
  const groups = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const raw = getDate(item);
    const key = dayKey(raw);
    let group = groups.get(key);
    if (!group) {
      group = { key, label: key ? dayLabel(raw, now) : "No date", items: [], total: 0 };
      groups.set(key, group);
    }
    group.items.push(item);
    if (getAmount) {
      const amount = getAmount(item);
      if (Number.isFinite(amount)) group.total += amount;
    }
  }
  const result = Array.from(groups.values());
  // Summing paise as floats leaves 0.30000000000000004-style tails.
  for (const group of result) group.total = Math.round(group.total * 100) / 100;
  return result;
}
