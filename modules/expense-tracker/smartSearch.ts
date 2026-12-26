/**
 * Smart search for the expenses list (Dec 2026): "swiggy last month",
 * "food over 500". Plain string matching, no AI: it runs as the person types,
 * and the AI allowance is far too small to spend on a search box.
 *
 * The rule throughout: when in doubt, a word stays free text. Free text is
 * what the search box did before this existed, so leaving a word alone is
 * never worse than it was, while a wrongly guessed filter hides rows the
 * person was looking for. Text in double quotes is always left alone.
 *
 * Pure and import-free so the web client can use it directly;
 * mobile/lib/smartSearch.ts is a copy — keep them in step.
 */

export type SmartChipKind = "date" | "category" | "amount" | "type" | "direction";

export type SmartChip = {
  kind: SmartChipKind;
  /** What it was understood as: "Last month", "Over ₹500". */
  label: string;
  /** The exact piece of the search text it came from. */
  phrase: string;
  /** Where that piece sits in the search text. */
  start: number;
  end: number;
};

export type SmartSearch = {
  /** The words nothing claimed, for the ordinary text search. */
  text: string;
  /** Calendar days (YYYY-MM-DD), both inclusive. */
  date?: { from: string; to: string; label: string };
  category?: string;
  /** Inclusive bounds. "over 500" is 500.01: stored money has two decimals. */
  amountMin?: number;
  amountMax?: number;
  type?: "personal" | "group";
  /** Typed ("income"), or implied by the category (Salary is income). */
  direction?: "expense" | "income";
  /** One per understood phrase, in the order typed. */
  chips: SmartChip[];
};

export type SmartSearchOptions = {
  /** The device's local calendar day, YYYY-MM-DD. */
  today: string;
  /** 0 = weeks start on Sunday, 1 = Monday (the default). */
  weekStart?: 0 | 1;
  /** CATEGORIES and INCOME_CATEGORIES, passed in so this file imports nothing. */
  categories: readonly string[];
  incomeCategories: readonly string[];
  /** For amount labels. Defaults to ₹. */
  currencySymbol?: string;
};

/** The search box placeholder, shared so web and app say the same thing. */
export const SMART_SEARCH_HINT = "Try ‘swiggy last month’ or ‘over 500’";

// ── Words ───────────────────────────────────────────

type Tok = {
  /** Lowercased, without the punctuation around it. Empty for quoted text. */
  w: string;
  /** What it contributes to the free text if nothing claims it. */
  text: string;
  start: number;
  end: number;
};

function tokenize(input: string): Tok[] {
  const out: Tok[] = [];
  // A double-quoted run is one literal token; everything else splits on spaces.
  const re = /["“][^"”]*["”]?|\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    if (raw[0] === '"' || raw[0] === "“") {
      const inner = raw.replace(/^["“]/, "").replace(/["”]$/, "").trim();
      if (inner) out.push({ w: "", text: inner, start, end });
      continue;
    }
    const lower = raw.toLowerCase();
    const w = lower.replace(/^[('‘\[]+/, "").replace(/[)'’\],;:!?.]+$/, "");
    out.push({ w: w || lower, text: raw, start, end });
  }
  return out;
}

const wordAt = (toks: Tok[], i: number): string => (i >= 0 && i < toks.length ? toks[i].w : "");

// ── Calendar days ───────────────────────────────────
// Plain year/month/day arithmetic on UTC, so the device's time zone and
// daylight saving never move a day.

type Ymd = { y: number; m: number; d: number }; // m is 0–11

const DAY_MS = 86400000;
const toMs = (v: Ymd) => Date.UTC(v.y, v.m, v.d);
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const validYmd = (y: number, m: number, d: number) =>
  m >= 0 && m <= 11 && d >= 1 && d <= daysIn(y, m);
const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const iso = (v: Ymd) => `${v.y}-${pad2(v.m + 1)}-${pad2(v.d)}`;

function fromMs(t: number): Ymd {
  const d = new Date(t);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

const addDays = (v: Ymd, n: number): Ymd => fromMs(toMs(v) + n * DAY_MS);

/** Same day of the month n months away, pulled back to the month's last day. */
function addMonths(v: Ymd, n: number): Ymd {
  const total = v.y * 12 + v.m + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  return { y, m, d: Math.min(v.d, daysIn(y, m)) };
}

function parseYmd(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const v = { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
  return validYmd(v.y, v.m, v.d) ? v : null;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTH_INDEX = new Map<string, number>();
MONTH_NAMES.forEach((name, i) => {
  MONTH_INDEX.set(name.toLowerCase(), i);
  MONTH_INDEX.set(name.slice(0, 3).toLowerCase(), i);
});
MONTH_INDEX.set("sept", 8);

const monthOf = (w: string): number => MONTH_INDEX.get(w) ?? -1;

// Month words that are just as often something else: "may" the verb, "Jan"
// and "Mar" in names ("Jan Aushadhi"). They count only with a year, a day,
// or "in" / "this" / "last" beside them.
const SHY_MONTHS = new Set(["may", "mar", "jan"]);

const isYear = (w: string) => /^20\d{2}$/.test(w);

function dayOf(w: string): number {
  const m = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(w);
  if (!m) return 0;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : 0;
}

/** A day and month with no year: its latest occurrence not after today. */
function latestDay(m: number, d: number, today: Ymd): Ymd | null {
  for (let y = today.y; y >= today.y - 4; y--) {
    if (validYmd(y, m, d) && toMs({ y, m, d }) <= toMs(today)) return { y, m, d };
  }
  return null;
}

const THIS_WORDS = new Set(["this", "current"]);
const LAST_WORDS = new Set(["last", "previous", "prev", "past"]);
const DATE_PREPS = new Set(["in", "on", "during", "for"]);

type Unit = "day" | "week" | "month" | "year";
const UNITS = new Map<string, Unit>([
  ["d", "day"],
  ["day", "day"],
  ["days", "day"],
  ["w", "week"],
  ["wk", "week"],
  ["wks", "week"],
  ["week", "week"],
  ["weeks", "week"],
  ["mo", "month"],
  ["mos", "month"],
  ["month", "month"],
  ["months", "month"],
  ["y", "year"],
  ["yr", "year"],
  ["yrs", "year"],
  ["year", "year"],
  ["years", "year"],
]);
const UNIT_LIMIT: Record<Unit, number> = { day: 3660, week: 520, month: 240, year: 20 };

const COUNT_WORDS = new Map<string, number>([
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["eleven", 11],
  ["twelve", 12],
]);

function countOf(w: string): number {
  if (/^\d{1,4}$/.test(w)) return Number(w);
  return COUNT_WORDS.get(w) ?? 0;
}

type DateHit = { len: number; from: Ymd; to: Ymd; label: string };

/**
 * A date phrase starting at token j. `prep` is the "in" / "on" / "for" just
 * before it, if there was one.
 */
function dateCore(
  toks: Tok[],
  j: number,
  today: Ymd,
  weekStart: 0 | 1,
  prep: string
): DateHit | null {
  const a = wordAt(toks, j);
  const b = wordAt(toks, j + 1);
  const c = wordAt(toks, j + 2);
  if (!a) return null;

  const span = (len: number, from: Ymd, to: Ymd, label: string): DateHit => ({ len, from, to, label });
  const monthSpan = (y: number, m: number, len: number, label?: string) =>
    span(len, { y, m, d: 1 }, { y, m, d: daysIn(y, m) }, label ?? `${MONTH_NAMES[m]} ${y}`);
  const yearSpan = (y: number, len: number, label?: string) =>
    span(len, { y, m: 0, d: 1 }, { y, m: 11, d: 31 }, label ?? `${y}`);
  const oneDay = (v: Ymd, len: number, label?: string) =>
    span(len, v, v, label ?? `${v.d} ${MONTH_NAMES[v.m].slice(0, 3)} ${v.y}`);
  const weekOf = (v: Ymd): Ymd => {
    const dow = new Date(toMs(v)).getUTCDay();
    return addDays(v, -((dow - weekStart + 7) % 7));
  };

  if (a === "today") return oneDay(today, 1, "Today");
  if (a === "yesterday") return oneDay(addDays(today, -1), 1, "Yesterday");

  if (THIS_WORDS.has(a)) {
    if (b === "week") {
      const s = weekOf(today);
      return span(2, s, addDays(s, 6), "This week");
    }
    if (b === "month") return monthSpan(today.y, today.m, 2, "This month");
    if (b === "year") return yearSpan(today.y, 2, "This year");
    const m = monthOf(b);
    return m >= 0 ? monthSpan(today.y, m, 2) : null;
  }

  if (LAST_WORDS.has(a)) {
    if (b === "week") {
      const s = addDays(weekOf(today), -7);
      return span(2, s, addDays(s, 6), "Last week");
    }
    if (b === "month") {
      const p = addMonths({ y: today.y, m: today.m, d: 1 }, -1);
      return monthSpan(p.y, p.m, 2, "Last month");
    }
    if (b === "year") return yearSpan(today.y - 1, 2, "Last year");
    const m = monthOf(b);
    // "last november": the latest one that is already over.
    if (m >= 0) return monthSpan(m < today.m ? today.y : today.y - 1, m, 2);

    // "last 7 days", "last 30d", "last two weeks": that long, ending today.
    const rolling = (n: number, unit: Unit, len: number): DateHit | null => {
      if (n < 1 || n > UNIT_LIMIT[unit]) return null;
      const from =
        unit === "day"
          ? addDays(today, -(n - 1))
          : unit === "week"
            ? addDays(today, -(7 * n - 1))
            : addDays(addMonths(today, unit === "month" ? -n : -12 * n), 1);
      return span(len, from, today, `Last ${n} ${unit}${n === 1 ? "" : "s"}`);
    };
    const compact = /^(\d{1,4})([a-z]+)$/.exec(b);
    if (compact) {
      const unit = UNITS.get(compact[2]);
      return unit ? rolling(Number(compact[1]), unit, 2) : null;
    }
    const n = countOf(b);
    const unit = UNITS.get(c);
    return n && unit ? rolling(n, unit, 3) : null;
  }

  if (a === "year" && isYear(b)) return yearSpan(Number(b), 2);

  // "12 dec", "12th december 2026"
  const day = dayOf(a);
  if (day) {
    const m = monthOf(b);
    if (m >= 0) {
      if (isYear(c)) {
        return validYmd(Number(c), m, day) ? oneDay({ y: Number(c), m, d: day }, 3) : null;
      }
      const v = latestDay(m, day, today);
      return v ? oneDay(v, 2) : null;
    }
  }

  // "november", "nov 2026", "dec 12"
  const month = monthOf(a);
  if (month >= 0) {
    if (isYear(b)) return monthSpan(Number(b), month, 2);
    const d = dayOf(b);
    if (d) {
      if (isYear(c) && validYmd(Number(c), month, d)) {
        return oneDay({ y: Number(c), m: month, d }, 3);
      }
      const v = isYear(c) ? null : latestDay(month, d, today);
      if (v) return oneDay(v, 2);
    }
    if (SHY_MONTHS.has(a) && prep !== "in" && prep !== "during") return null;
    // No year: the latest such month that has started.
    return monthSpan(month <= today.m ? today.y : today.y - 1, month, 1);
  }

  // "12/12/2026", "12-12-2026", "12.12.2026", "12/12/26": day first. A date
  // with no year ("24/7") is too easily something else.
  const dmy = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(a);
  if (dmy) {
    if (dmy[4].length === 2 && dmy[2] !== "/") return null;
    const y = dmy[4].length === 2 ? 2000 + Number(dmy[4]) : Number(dmy[4]);
    const m = Number(dmy[3]) - 1;
    const d = Number(dmy[1]);
    return y >= 2000 && y <= 2099 && validYmd(y, m, d) ? oneDay({ y, m, d }, 1) : null;
  }
  const ymd = /^(20\d{2})-(\d{1,2})-(\d{1,2})$/.exec(a);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]) - 1;
    const d = Number(ymd[3]);
    return validYmd(y, m, d) ? oneDay({ y, m, d }, 1) : null;
  }

  // A bare "2026" is just a number; "in 2026" is a year.
  if ((prep === "in" || prep === "during") && isYear(a)) return yearSpan(Number(a), 1);

  return null;
}

function dateAt(toks: Tok[], i: number, today: Ymd | null, weekStart: 0 | 1): DateHit | null {
  if (!today) return null;
  const a = wordAt(toks, i);
  if (DATE_PREPS.has(a)) {
    // "in november", "on 12 dec": the little word goes with the date.
    const hit = dateCore(toks, i + 1, today, weekStart, a);
    return hit ? { ...hit, len: hit.len + 1 } : null;
  }
  return dateCore(toks, i, today, weekStart, "");
}

// ── Amounts ─────────────────────────────────────────

// 500, 1,500, 1,50,000, ₹500, rs.500, 5k, 1.5lakh
const NUMBER = /^(?:₹|rs\.?|inr)?(\d{1,3}(?:,\d{2,3})*,\d{3}|\d+)(\.\d{1,3})?(k|lakhs?|lacs?|crores?|cr)?$/;
const SCALE = new Map<string, number>([
  ["k", 1e3],
  ["thousand", 1e3],
  ["lakh", 1e5],
  ["lakhs", 1e5],
  ["lac", 1e5],
  ["lacs", 1e5],
  ["crore", 1e7],
  ["crores", 1e7],
  ["cr", 1e7],
]);
const CURRENCY_WORDS = new Set(["₹", "rs", "inr"]);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * `word` as an amount ("500", "₹1,500", "5k"), using the token at `next` when
 * it is a scale word ("1.5 lakh"). `extra` is how many tokens after the word
 * were used.
 */
function amountFrom(word: string, toks: Tok[], next: number): { value: number; extra: number } | null {
  const m = NUMBER.exec(word);
  if (!m) return null;
  let value = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
  let extra = 0;
  if (m[3]) {
    value *= SCALE.get(m[3]) ?? 1;
  } else {
    const scale = SCALE.get(wordAt(toks, next));
    if (scale) {
      value *= scale;
      extra = 1;
    }
  }
  value = round2(value);
  return Number.isFinite(value) && value <= 1e12 ? { value, extra } : null;
}

/** An amount starting at token i, allowing "rs 500". */
function amountAt(toks: Tok[], i: number): { value: number; len: number } | null {
  let j = i;
  if (CURRENCY_WORDS.has(wordAt(toks, j))) j++;
  const hit = amountFrom(wordAt(toks, j), toks, j + 1);
  return hit ? { value: hit.value, len: j - i + 1 + hit.extra } : null;
}

type Op = "gt" | "gte" | "lt" | "lte";

const SYMBOL_OPS = new Map<string, Op>([
  [">", "gt"],
  [">=", "gte"],
  ["≥", "gte"],
  ["<", "lt"],
  ["<=", "lte"],
  ["≤", "lte"],
]);

// Longest first, so "more than" is tried before any one-word form.
const WORD_OPS: [string[], Op][] = [
  [["more", "than"], "gt"],
  [["greater", "than"], "gt"],
  [["higher", "than"], "gt"],
  [["less", "than"], "lt"],
  [["lower", "than"], "lt"],
  [["at", "least"], "gte"],
  [["at", "most"], "lte"],
  [["up", "to"], "lte"],
  [["over"], "gt"],
  [["above"], "gt"],
  [["under"], "lt"],
  [["below"], "lt"],
  [["atleast"], "gte"],
  [["minimum"], "gte"],
  [["atmost"], "lte"],
  [["upto"], "lte"],
  [["maximum"], "lte"],
];

const BETWEEN_JOINS = new Set(["and", "to", "-", "–", "&"]);

function groupDigits(int: string, indian: boolean): string {
  if (int.length <= 3) return int;
  const parts = [int.slice(-3)];
  let rest = int.slice(0, -3);
  const step = indian ? 2 : 3;
  while (rest.length > step) {
    parts.unshift(rest.slice(-step));
    rest = rest.slice(0, -step);
  }
  if (rest) parts.unshift(rest);
  return parts.join(",");
}

function money(value: number, symbol: string): string {
  const [int, frac] = (Number.isInteger(value) ? String(value) : value.toFixed(2)).split(".");
  return `${symbol}${groupDigits(int, symbol === "₹")}${frac ? `.${frac}` : ""}`;
}

type AmountHit = { len: number; min?: number; max?: number; label: string };

function amountPhraseAt(toks: Tok[], i: number, symbol: string): AmountHit | null {
  const a = wordAt(toks, i);
  if (!a) return null;

  const bound = (op: Op, value: number, len: number): AmountHit => {
    const m = money(value, symbol);
    if (op === "gt") return { len, min: round2(value + 0.01), label: `Over ${m}` };
    if (op === "gte") return { len, min: value, label: `${m} or more` };
    if (op === "lt") return { len, max: Math.max(0, round2(value - 0.01)), label: `Under ${m}` };
    return { len, max: value, label: `Up to ${m}` };
  };
  const range = (x: number, y: number, len: number): AmountHit => {
    const lo = Math.min(x, y);
    const hi = Math.max(x, y);
    return { len, min: lo, max: hi, label: `${money(lo, symbol)} to ${money(hi, symbol)}` };
  };

  if (a === "between") {
    // "between 100 and 500"
    const first = amountAt(toks, i + 1);
    if (first) {
      const join = i + 1 + first.len;
      if (BETWEEN_JOINS.has(wordAt(toks, join))) {
        const second = amountAt(toks, join + 1);
        if (second) return range(first.value, second.value, join + 1 + second.len - i);
      }
      return null;
    }
    // "between 100-500"
    const pair = /^([^-–]+)[-–]([^-–]+)$/.exec(wordAt(toks, i + 1));
    if (pair) {
      const lo = amountFrom(pair[1], toks, -1);
      const hi = amountFrom(pair[2], toks, i + 2);
      if (lo && hi) return range(lo.value, hi.value, 2 + hi.extra);
    }
    return null;
  }

  // ">500", ">= 500", "<200"
  const sym = /^(>=|<=|>|<|≥|≤)(.*)$/.exec(a);
  if (sym) {
    const op = SYMBOL_OPS.get(sym[1]);
    if (!op) return null;
    if (sym[2]) {
      const hit = amountFrom(sym[2], toks, i + 1);
      return hit ? bound(op, hit.value, 1 + hit.extra) : null;
    }
    const hit = amountAt(toks, i + 1);
    return hit ? bound(op, hit.value, 1 + hit.len) : null;
  }

  // "over 500", "more than 5k", "at least 1.5 lakh"
  for (const [words, op] of WORD_OPS) {
    if (words.every((w, k) => wordAt(toks, i + k) === w)) {
      const hit = amountAt(toks, i + words.length);
      if (hit) return bound(op, hit.value, words.length + hit.len);
    }
  }
  return null;
}

// ── Categories ──────────────────────────────────────

/** Which category a phrase names, as an expense and / or as income. */
type CategoryHit = { expense?: string; income?: string };

// Everyday words for a category, beyond its own name. Deliberately short:
// only words that mean the category and little else. Anything not here still
// finds the category through the ordinary text search, which matches names.
const CATEGORY_ALIASES: [string, string][] = [
  ["food", "Food & Groceries"],
  ["groceries", "Food & Groceries"],
  ["grocery", "Food & Groceries"],
  ["dining", "Dining Out & Delivery"],
  ["dining out", "Dining Out & Delivery"],
  ["eating out", "Dining Out & Delivery"],
  ["food delivery", "Dining Out & Delivery"],
  ["restaurants", "Dining Out & Delivery"],
  ["rent", "Rent & Housing"],
  ["housing", "Rent & Housing"],
  ["household", "Home & Household"],
  ["utility", "Utilities"],
  ["transportation", "Transport"],
  ["petrol", "Fuel"],
  ["diesel", "Fuel"],
  ["travel", "Travel & Trips"],
  ["trips", "Travel & Trips"],
  ["clothing", "Clothing & Footwear"],
  ["clothes", "Clothing & Footwear"],
  ["footwear", "Clothing & Footwear"],
  ["electronics", "Electronics & Gadgets"],
  ["gadgets", "Electronics & Gadgets"],
  ["cosmetics", "Cosmetics & Personal Care"],
  ["personal care", "Cosmetics & Personal Care"],
  ["medical", "Health"],
  ["healthcare", "Health"],
  ["fitness", "Fitness & Sports"],
  ["sports", "Fitness & Sports"],
  ["kids", "Kids & Family"],
  ["subscription", "Subscriptions"],
  ["emi", "EMI & Loans"],
  ["emis", "EMI & Loans"],
  ["loans", "EMI & Loans"],
  ["tax", "Taxes & Fees"],
  ["taxes", "Taxes & Fees"],
  ["gifts", "Gifts & Donations"],
  ["donations", "Gifts & Donations"],
  ["misc", "Miscellaneous"],
  ["investment", "Investments"],
];

// Category names too vague to act on by themselves. ("Other" is also what
// old expense rows are still filed under.)
const VAGUE_NAMES = new Set(["other"]);

const CATEGORY_JOINS = new Set(["&", "and"]);

/** "Food & Groceries", "food and groceries", "food&groceries" → "food groceries". */
function categoryKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " ")
    .split(/\s+/)
    .filter((p) => p && p !== "and")
    .join(" ");
}

type CategoryIndex = { byKey: Map<string, CategoryHit>; maxTokens: number };

let cachedIndex: {
  categories: readonly string[];
  incomeCategories: readonly string[];
  index: CategoryIndex;
} | null = null;

function categoryIndex(
  categories: readonly string[],
  incomeCategories: readonly string[]
): CategoryIndex {
  if (
    cachedIndex &&
    cachedIndex.categories === categories &&
    cachedIndex.incomeCategories === incomeCategories
  ) {
    return cachedIndex.index;
  }
  const byKey = new Map<string, CategoryHit>();
  const add = (key: string, name: string, income: boolean) => {
    if (!key || VAGUE_NAMES.has(key)) return;
    const hit = byKey.get(key) ?? {};
    // First come, first kept: a category's own name outranks an alias.
    if (income) hit.income = hit.income ?? name;
    else hit.expense = hit.expense ?? name;
    byKey.set(key, hit);
  };
  for (const name of categories) add(categoryKey(name), name, false);
  for (const name of incomeCategories) add(categoryKey(name), name, true);
  for (const [alias, name] of CATEGORY_ALIASES) {
    if (categories.includes(name)) add(alias, name, false);
    else if (incomeCategories.includes(name)) add(alias, name, true);
  }
  let maxWords = 1;
  for (const key of byKey.keys()) maxWords = Math.max(maxWords, key.split(" ").length);
  // Room for the "&" / "and" the person may type between the words.
  const index = { byKey, maxTokens: maxWords * 2 - 1 };
  cachedIndex = { categories, incomeCategories, index };
  return index;
}

function categoryAt(
  toks: Tok[],
  i: number,
  index: CategoryIndex
): { len: number; hit: CategoryHit; strong: boolean } | null {
  for (let len = Math.min(index.maxTokens, toks.length - i); len >= 1; len--) {
    const words: string[] = [];
    for (let k = i; k < i + len; k++) words.push(toks[k].w);
    if (words.some((w) => !w)) continue; // quoted text is never a category
    if (CATEGORY_JOINS.has(words[0]) || CATEGORY_JOINS.has(words[len - 1])) continue;
    const key = categoryKey(words.join(" "));
    const hit = index.byKey.get(key);
    // A name of two or more words is unmistakable. A single word ("food")
    // needs checking against its neighbours — see parseSmartSearch.
    if (hit) return { len, hit, strong: key.includes(" ") };
  }
  return null;
}

// ── Personal / group, income / expense ──────────────

type Keyword =
  | { kind: "type"; value: "personal" | "group"; label: string }
  | { kind: "direction"; value: "expense" | "income"; label: string };

const KEYWORDS = new Map<string, Keyword>([
  ["personal", { kind: "type", value: "personal", label: "Personal" }],
  ["group", { kind: "type", value: "group", label: "Group" }],
  ["groups", { kind: "type", value: "group", label: "Group" }],
  ["income", { kind: "direction", value: "income", label: "Income" }],
  ["expense", { kind: "direction", value: "expense", label: "Expenses" }],
  ["expenses", { kind: "direction", value: "expense", label: "Expenses" }],
  ["spending", { kind: "direction", value: "expense", label: "Expenses" }],
]);

// ── The parser ──────────────────────────────────────

type Found = { from: number; to: number } & (
  | { kind: "literal" }
  | { kind: "date"; label: string; dateFrom: string; dateTo: string }
  | { kind: "amount"; label: string; min?: number; max?: number }
  | { kind: "type"; label: string; value: "personal" | "group" }
  | { kind: "direction"; label: string; value: "expense" | "income" }
  | { kind: "category"; hit: CategoryHit; strong: boolean }
);

/** The longest phrase that starts at token i, if any. */
function phraseAt(
  toks: Tok[],
  i: number,
  today: Ymd | null,
  weekStart: 0 | 1,
  symbol: string,
  index: CategoryIndex
): Found | null {
  const a = toks[i].w;
  if (!a) return null; // quoted

  // "income tax" is something people pay, not income.
  if (a === "income" && /^tax(es)?$/.test(wordAt(toks, i + 1))) {
    return { from: i, to: i + 2, kind: "literal" };
  }

  let best: Found | null = null;
  const offer = (f: Found | null) => {
    if (f && (!best || f.to - f.from > best.to - best.from)) best = f;
  };

  const date = dateAt(toks, i, today, weekStart);
  if (date) {
    offer({
      from: i,
      to: i + date.len,
      kind: "date",
      label: date.label,
      dateFrom: iso(date.from),
      dateTo: iso(date.to),
    });
  }
  const amount = amountPhraseAt(toks, i, symbol);
  if (amount) {
    offer({
      from: i,
      to: i + amount.len,
      kind: "amount",
      label: amount.label,
      min: amount.min,
      max: amount.max,
    });
  }
  const category = categoryAt(toks, i, index);
  if (category) {
    offer({ from: i, to: i + category.len, kind: "category", hit: category.hit, strong: category.strong });
  }
  const keyword = KEYWORDS.get(a);
  if (keyword) offer({ from: i, to: i + 1, ...keyword });

  return best;
}

export function parseSmartSearch(input: string, opts: SmartSearchOptions): SmartSearch {
  const toks = tokenize(input);
  const today = parseYmd(opts.today);
  const weekStart = opts.weekStart === 0 ? 0 : 1;
  const symbol = opts.currencySymbol ?? "₹";
  const index = categoryIndex(opts.categories, opts.incomeCategories);

  // 1. Left to right, claim the longest phrase at each word.
  const found: Found[] = [];
  for (let i = 0; i < toks.length; ) {
    const f = phraseAt(toks, i, today, weekStart, symbol, index);
    if (f) {
      found.push(f);
      i = f.to;
    } else {
      i++;
    }
  }

  // 2. One of each. A second date, or a bound that contradicts the first,
  //    stays as typed.
  const result: SmartSearch = { text: "", chips: [] };
  const kept: Found[] = [];
  let typedDirection: "expense" | "income" | undefined;
  for (const f of found) {
    if (f.kind === "date") {
      if (result.date) continue;
      result.date = { from: f.dateFrom, to: f.dateTo, label: f.label };
    } else if (f.kind === "amount") {
      const min = f.min ?? result.amountMin;
      const max = f.max ?? result.amountMax;
      if (f.min !== undefined && result.amountMin !== undefined) continue;
      if (f.max !== undefined && result.amountMax !== undefined) continue;
      if (min !== undefined && max !== undefined && min > max) continue;
      if (f.min !== undefined) result.amountMin = f.min;
      if (f.max !== undefined) result.amountMax = f.max;
    } else if (f.kind === "type") {
      if (result.type) continue;
      result.type = f.value;
    } else if (f.kind === "direction") {
      if (typedDirection) continue;
      typedDirection = f.value;
    } else {
      continue; // categories are settled below; literals stay text
    }
    kept.push(f);
  }

  // 3. The category. A single word counts only when it does not lean on a
  //    free-text word: "food over 500" is the category, but "dog food" and
  //    "health insurance" are descriptions, and searching them as text is
  //    what always happened. Two different categories in one search, or one
  //    that cannot go with the typed "income" / "expenses", is no category.
  const understood = new Array<boolean>(toks.length).fill(false);
  for (const f of kept) for (let k = f.from; k < f.to; k++) understood[k] = true;
  const clear = (k: number) => k < 0 || k >= toks.length || understood[k];

  const named: { f: Found; name: string; income: boolean }[] = [];
  for (const f of found) {
    if (f.kind !== "category") continue;
    if (!f.strong && !(clear(f.from - 1) && clear(f.to))) continue;
    const { expense, income } = f.hit;
    const name = typedDirection
      ? typedDirection === "income"
        ? income
        : expense
      : expense && income
        ? undefined
        : expense ?? income;
    if (name) named.push({ f, name, income: name === income });
  }
  let impliedDirection: "expense" | "income" | undefined;
  if (named.length > 0 && named.every((n) => n.name === named[0].name)) {
    result.category = named[0].name;
    impliedDirection = named[0].income ? "income" : "expense";
    kept.push(named[0].f);
  }

  const direction = typedDirection ?? impliedDirection;
  if (direction) result.direction = direction;

  // 4. Chips for what was understood; everything else is the text search.
  kept.sort((x, y) => x.from - y.from);
  const claimed = new Array<boolean>(toks.length).fill(false);
  for (const f of kept) {
    if (f.kind === "literal") continue;
    for (let k = f.from; k < f.to; k++) claimed[k] = true;
    const start = toks[f.from].start;
    const end = toks[f.to - 1].end;
    const label = f.kind === "category" ? result.category ?? "" : f.label;
    result.chips.push({ kind: f.kind, label, phrase: input.slice(start, end), start, end });
  }
  result.text = toks
    .filter((_, k) => !claimed[k])
    .map((t) => t.text)
    .join(" ");

  return result;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The search text with one chip's phrase taken out. Tolerates the text having
 * changed since the chip was made (the parse is debounced): the phrase is
 * then looked up again as whole words.
 */
export function removeSmartPhrase(
  input: string,
  chip: Pick<SmartChip, "phrase" | "start" | "end">
): string {
  let start = chip.start;
  if (input.slice(start, chip.end) !== chip.phrase) {
    start = -1;
    for (let at = input.indexOf(chip.phrase); at >= 0; at = input.indexOf(chip.phrase, at + 1)) {
      const before = at === 0 || /\s/.test(input[at - 1]);
      const after = at + chip.phrase.length;
      if (before && (after === input.length || /\s/.test(input[after]))) {
        start = at;
        break;
      }
    }
    if (start < 0) return input;
  }
  return tidy(`${input.slice(0, start)} ${input.slice(start + chip.phrase.length)}`);
}

/** The search text with every understood phrase of these kinds taken out. */
export function withoutSmartKinds(
  input: string,
  kinds: readonly SmartChipKind[],
  opts: SmartSearchOptions
): string {
  const chips = parseSmartSearch(input, opts).chips.filter((c) => kinds.includes(c.kind));
  if (chips.length === 0) return input;
  let out = input;
  // Back to front, so earlier offsets stay true.
  for (let k = chips.length - 1; k >= 0; k--) {
    out = `${out.slice(0, chips[k].start)} ${out.slice(chips[k].end)}`;
  }
  return tidy(out);
}
