// Weekly AI check-in: the pure parts. Week boundaries, last week vs the week
// before, the highlight pills, the deterministic fallback text and the checks
// on what the model wrote. No database, no network, so it can be tested on
// fixtures (and imported anywhere without dragging server code along).

import { formatMoney } from "../currencies";

export type CheckinDirection = "up" | "down" | "flat";

export type CheckinHighlight = {
  label: string;
  value: number;
  currency: string;
  /** Percent change vs the week before. Absent when there is nothing to compare with. */
  change?: number;
  direction: CheckinDirection;
};

/** What GET /checkin returns. */
export type CheckinDTO = {
  /** Monday (YYYY-MM-DD) of the Mon–Sun week this is about. */
  weekStart: string;
  headline: string;
  body: string;
  highlights: CheckinHighlight[];
  tip?: string;
  generatedAt: string;
};

export type CheckinText = { headline: string; body: string; tip?: string };

/** Fewer expenses than this last week and there is nothing worth saying. */
export const MIN_EXPENSES = 3;
export const HEADLINE_MAX = 70;
const BODY_MAX = 240;
const TIP_MAX = 140;
const DAY_MS = 86_400_000;

// ── Dates ──────────────────────────────────────────

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day as UTC midnight, or null ("2026-02-30" is null). */
export function parseISODay(s: unknown): Date | null {
  if (typeof s !== "string") return null;
  const m = ISO_DAY.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
    ? d
    : null;
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = parseISODay(day);
  if (!d) throw new Error(`Not a day: ${day}`);
  return isoDay(new Date(d.getTime() + n * DAY_MS));
}

/**
 * The caller's local date, if it is believable: within two days of the
 * server's (every time zone is within a day of UTC; the slack covers a clock
 * that is a little off). Anything else, or nothing, means the UTC date. Stops
 * a client from asking for arbitrary old weeks, each of which costs a model call.
 */
export function resolveToday(input: unknown, now: Date = new Date()): string {
  const server = isoDay(now);
  const d = parseISODay(input);
  if (!d) return server;
  const serverDay = parseISODay(server)!;
  return Math.abs(d.getTime() - serverDay.getTime()) <= 2 * DAY_MS ? isoDay(d) : server;
}

/** Monday of the last full Mon–Sun week before `today` (which may itself be a Monday). */
export function lastFullWeekStart(today: string): string {
  const d = parseISODay(today);
  if (!d) throw new Error(`Not a day: ${today}`);
  const sinceMonday = (d.getUTCDay() + 6) % 7; // Mon 0 … Sun 6
  return isoDay(new Date(d.getTime() - (sinceMonday + 7) * DAY_MS));
}

/** Both weeks as inclusive day ranges, for getSummary's dateFrom/dateTo. */
export function weekRanges(weekStart: string) {
  return {
    last: { from: weekStart, to: addDays(weekStart, 6) },
    before: { from: addDays(weekStart, -7), to: addDays(weekStart, -1) },
  };
}

// ── Time zones ─────────────────────────────────────

/** For anyone whose time zone is not known: most users are in India. */
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

/** One date formatter per known zone: the cron asks for many users at once. */
const dayFormats = new Map<string, Intl.DateTimeFormat>();

function dayFormat(tz: unknown): Intl.DateTimeFormat | null {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return null;
  const cached = dayFormats.get(tz);
  if (cached) return cached;
  try {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(tz, f);
    return f;
  } catch {
    return null; // not a zone; not cached, so junk input cannot grow the map
  }
}

/** An IANA time zone name this runtime knows, such as "Europe/London". */
export function isTimeZone(tz: unknown): tz is string {
  return dayFormat(tz) !== null;
}

/** The date (YYYY-MM-DD) it is in `timeZone` at `now`; an unknown zone counts as India. */
export function localDate(now: Date, timeZone: string | null | undefined): string {
  const parts = (dayFormat(timeZone) ?? dayFormat(DEFAULT_TIME_ZONE)!).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The Monday it is somewhere on Earth at `now`, or null. Clocks run from
 * UTC-12 to UTC+14, so at most three dates are current at once and only one
 * of them can be a Monday. The daily cron (01:00 UTC) finds one on its Monday
 * and Tuesday runs: east of UTC-1 it is Monday on the first, west of it on
 * the second.
 */
export function mondaySomewhere(now: Date): string | null {
  const candidates = [-12, 0, 14].map((h) => isoDay(new Date(now.getTime() + h * 3_600_000)));
  return candidates.find((d) => parseISODay(d)!.getUTCDay() === 1) ?? null;
}

/** The user's own date at `now` if it is a Monday there, else null. */
export function mondayFor(now: Date, timeZone: string | null | undefined): string | null {
  const day = localDate(now, timeZone);
  return parseISODay(day)!.getUTCDay() === 1 ? day : null;
}

/**
 * Which time zone to store for a user, or null to leave it as it is: the one
 * the device reports, when it is a real zone and not already stored. Nothing
 * is guessed from the IP address (the privacy policy says we do not collect
 * location).
 */
export function timeZoneToStore(stored: string | null | undefined, device: unknown): string | null {
  return isTimeZone(device) && device !== stored ? device : null;
}

// ── Numbers ────────────────────────────────────────

/** One week of spending: the user's personal expenses plus their share of group ones, in base currency. */
export type WeekTotals = {
  total: number;
  /** Expenses that cost the user something. */
  count: number;
  byCategory: { category: string; amount: number }[];
};

export type CategoryMove = {
  category: string;
  amount: number;
  prevAmount: number;
  delta: number;
  change?: number;
  direction: CheckinDirection;
};

/** Everything the text is written from. Stored with the check-in. */
export type CheckinFacts = {
  weekStart: string;
  weekEnd: string;
  currency: string;
  total: number;
  count: number;
  prevTotal: number;
  prevCount: number;
  change?: number;
  direction: CheckinDirection;
  /** Last week's biggest categories, largest first (up to 3). */
  top: CategoryMove[];
  /** The category that rose the most in money terms, if any rose. */
  rise?: CategoryMove;
  /** The category that fell the most in money terms, if any fell. */
  drop?: CategoryMove;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Whole percent change, or undefined when the week before had nothing to compare with. */
export function pctChange(cur: number, prev: number): number | undefined {
  if (!(prev > 0)) return undefined;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Up / down, or flat when the move is under 3% (or under one unit of money). */
export function directionOf(cur: number, prev: number): CheckinDirection {
  const diff = cur - prev;
  if (Math.abs(diff) < 1) return "flat";
  if (prev > 0 && Math.abs(diff) / prev < 0.03) return "flat";
  return diff > 0 ? "up" : "down";
}

function move(category: string, amount: number, prevAmount: number): CategoryMove {
  return {
    category,
    amount: round2(amount),
    prevAmount: round2(prevAmount),
    delta: round2(amount - prevAmount),
    change: pctChange(amount, prevAmount),
    direction: directionOf(amount, prevAmount),
  };
}

/** Last week against the week before; null when last week had too few expenses. */
export function buildFacts(
  weekStart: string,
  currency: string,
  last: WeekTotals,
  before: WeekTotals
): CheckinFacts | null {
  if (last.count < MIN_EXPENSES) return null;

  const cur = new Map<string, number>();
  const prev = new Map<string, number>();
  for (const c of last.byCategory) if (c.amount > 0) cur.set(c.category, (cur.get(c.category) ?? 0) + c.amount);
  for (const c of before.byCategory) if (c.amount > 0) prev.set(c.category, (prev.get(c.category) ?? 0) + c.amount);

  const moves = Array.from(new Set([...cur.keys(), ...prev.keys()])).map((cat) =>
    move(cat, cur.get(cat) ?? 0, prev.get(cat) ?? 0)
  );
  const byName = (a: CategoryMove, b: CategoryMove) => a.category.localeCompare(b.category);

  const top = moves
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount || byName(a, b))
    .slice(0, 3);
  // Only worth naming when the week before had spending to compare against.
  const comparable = before.count > 0;
  const rise = comparable
    ? moves.filter((m) => m.direction === "up").sort((a, b) => b.delta - a.delta || byName(a, b))[0]
    : undefined;
  const drop = comparable
    ? moves.filter((m) => m.direction === "down").sort((a, b) => a.delta - b.delta || byName(a, b))[0]
    : undefined;

  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    currency,
    total: round2(last.total),
    count: last.count,
    prevTotal: round2(before.total),
    prevCount: before.count,
    change: pctChange(last.total, before.total),
    direction: directionOf(last.total, before.total),
    top,
    ...(rise ? { rise } : {}),
    ...(drop ? { drop } : {}),
  };
}

/** Up to three pills: the week's total, then what moved most (or the biggest categories). */
export function buildHighlights(f: CheckinFacts): CheckinHighlight[] {
  const out: CheckinHighlight[] = [
    pill("Total spent", f.total, f.currency, f.change, f.direction),
  ];
  const used = new Set<string>();
  for (const m of [f.rise, f.drop, ...f.top]) {
    if (!m || used.has(m.category) || out.length >= 3) continue;
    used.add(m.category);
    out.push(pill(m.category, m.amount, f.currency, m.change, m.direction));
  }
  return out;
}

function pill(
  label: string,
  value: number,
  currency: string,
  change: number | undefined,
  direction: CheckinDirection
): CheckinHighlight {
  return { label, value: round2(value), currency, ...(change !== undefined ? { change } : {}), direction };
}

// ── Text ───────────────────────────────────────────

/** Money for sentences: whole units, the way Home shows headline figures ("₹4,250"). */
export function money(amount: number, currency: string): string {
  const whole = Math.sign(amount) * Math.round(Math.abs(amount));
  return formatMoney(whole + 0, currency).replace(/\.00$/, "");
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The text when the model is busy, fails, or writes something unusable. */
export function fallbackText(f: CheckinFacts): CheckinText {
  const m = (n: number) => money(n, f.currency);
  const pct = f.change !== undefined ? Math.abs(f.change) : undefined;

  const headline =
    f.prevTotal <= 0 || pct === undefined
      ? `You spent ${m(f.total)} last week`
      : f.direction === "up"
        ? `You spent ${m(f.total)} last week, up ${pct}%`
        : f.direction === "down"
          ? `You spent ${m(f.total)} last week, down ${pct}%`
          : `You spent ${m(f.total)} last week, about the same`;

  const first =
    f.prevTotal > 0
      ? `That was across ${plural(f.count, "expense", "expenses")}, against ${m(f.prevTotal)} the week before.`
      : `That was across ${plural(f.count, "expense", "expenses")}.`;
  const second = f.rise
    ? `${f.rise.category} rose the most, to ${m(f.rise.amount)}.`
    : f.top[0]
      ? `${f.top[0].category} was your biggest category at ${m(f.top[0].amount)}.`
      : "";

  const tip =
    f.rise && f.rise.direction === "up" && f.direction === "up"
      ? `Keep an eye on ${f.rise.category} this week.`
      : undefined;

  return { headline, body: [first, second].filter(Boolean).join(" "), ...(tip ? { tip } : {}) };
}

/** The first sentence, for a push body. */
export function firstSentence(text: string): string {
  const t = text.trim();
  const m = /[.!?](?=\s+[A-Z₹$€£¥]|\s*$)/.exec(t);
  const s = m ? t.slice(0, m.index + 1) : t;
  return s.length > 178 ? `${s.slice(0, 177).trimEnd()}…` : s;
}

function splitSentences(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest) {
    const m = /[.!?](?=\s+[A-Z₹$€£¥]|\s*$)/.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    out.push(rest.slice(0, m.index + 1).trim());
    rest = rest.slice(m.index + 1).trim();
  }
  return out.filter(Boolean);
}

/** Emoji out, whitespace collapsed, wrapping quotes dropped. */
export function cleanLine(s: unknown): string {
  if (typeof s !== "string") return "";
  return s
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .trim();
}

type AllowedNumbers = { money: Set<number>; percent: Set<number>; any: Set<number> };

/**
 * Every figure the text may use. Money must be one of the facts' amounts and
 * a percent one of its changes; a bare number may also be a count, one of
 * the week's dates ("14 to 20 Dec 2026", which the prompt states) or a small
 * number like "two categories".
 */
function allowedNumbers(f: CheckinFacts): AllowedNumbers {
  const money = new Set<number>([0]);
  const percent = new Set<number>([0]);
  const any = new Set<number>([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const add = (set: Set<number>, n: number | undefined) => {
    if (n === undefined || !Number.isFinite(n)) return;
    const v = Math.abs(Math.round(n));
    set.add(v);
    any.add(v);
  };
  add(money, f.total);
  add(money, f.prevTotal);
  add(money, f.total - f.prevTotal);
  add(percent, f.change);
  add(any, f.count);
  add(any, f.prevCount);
  for (const m of [...f.top, f.rise, f.drop]) {
    if (!m) continue;
    add(money, m.amount);
    add(money, m.prevAmount);
    add(money, m.delta);
    add(percent, m.change);
  }
  for (let i = 0; i < 7; i++) {
    const d = parseISODay(addDays(f.weekStart, i))!;
    add(any, d.getUTCDate());
    add(any, d.getUTCFullYear());
  }
  return { money, percent, any };
}

/** Each figure in a sentence and what it is: "₹1,23,456" is money 123456, "17%" a percent. */
function figuresIn(text: string): { kind: keyof AllowedNumbers; value: number }[] {
  const out: { kind: keyof AllowedNumbers; value: number }[] = [];
  const rx = /([₹$€£¥]|\bFr\s?|\bRs\.?\s?|\b[A-Z]{3}\s)?(\d[\d,]*(?:\.\d+)?)(\s?%|\s?per\s?cent)?/g;
  for (const m of text.matchAll(rx)) {
    const value = Math.round(Number(m[2].replace(/,/g, "")));
    out.push({ kind: m[1] ? "money" : m[3] ? "percent" : "any", value });
  }
  return out;
}

/**
 * The model's text if it is usable, otherwise null. Usable means the right
 * shape and length, and no figure that is not in the facts: a check-in that
 * gets your own money wrong is worse than a plain one.
 */
export function acceptModelText(raw: unknown, f: CheckinFacts): CheckinText | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const headline = cleanLine(r.headline).replace(/[.!]+$/, "").trim();
  const sentences = splitSentences(cleanLine(r.body)).slice(0, 2);
  const body = sentences.join(" ");
  const tipRaw = cleanLine(r.tip);

  if (headline.length < 8 || headline.length > HEADLINE_MAX) return null;
  if (body.length < 12 || body.length > BODY_MAX) return null;

  const allowed = allowedNumbers(f);
  const honest = (s: string) => figuresIn(s).every((x) => allowed[x.kind].has(x.value));
  if (!honest(headline) || !honest(body)) return null;

  const tip =
    tipRaw && tipRaw.length >= 8 && tipRaw.length <= TIP_MAX && honest(tipRaw)
      ? splitSentences(tipRaw)[0]
      : undefined;
  return { headline, body, ...(tip ? { tip } : {}) };
}
