/**
 * Smart entry: what the AI box in the add form understands.
 *
 * - A note: "250 coffee yesterday".
 * - Several at once: "coffee 120, uber 340, groceries 1800", or one per line.
 * - A shared expense: "dinner 1200 with Rahul and Priya, I paid". The model is
 *   shown the user's groups by display name (the user as "me") and answers
 *   with NAMES; the names are resolved to members here, never trusted as ids.
 * - A pasted bank SMS or UPI message. Account, card and reference numbers,
 *   balances, phone numbers and emails are removed before the text leaves
 *   the server, and again from whatever description comes back.
 *
 * Nothing is saved: the result is up to 10 drafts the user confirms, plus
 * short warnings about anything left for them to pick.
 */
import { completeJSON } from "@/lib/llm";
import { SPLITZY_FALLBACK_MODELS, SPLITZY_GEMINI_ONLY, SPLITZY_MODEL } from "./aiModels";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  geminiNlSchema,
  nlEntryResultSchema,
  nlResultSchema,
  type NlEntryResult,
} from "./schemas";
import { NL_SYSTEM_PROMPT, nlPrompt, type NlPromptGroup } from "./prompts";
import { isSupportedCurrency } from "./currencies";

export const MAX_DRAFTS = 10;
const MAX_GROUPS = 15;
const MAX_MEMBERS_SHOWN = 25;
const MAX_WARNINGS = 8;

// ── Types ───────────────────────────────────────────

export type DraftMember = { memberId: string; name: string };
export type DraftSplitMode = "equal" | "exact" | "percent" | "shares";

/**
 * One parsed entry. The personal fields are the shape /parse has always
 * returned; a group entry adds where it goes and how it is divided. Member
 * ids are group member userIds (a guest's is "guest:…"), as createExpense
 * expects. `paidBy` is left out when the payer named couldn't be matched.
 */
export type EntryDraft = {
  type: "personal" | "group";
  direction: "expense" | "income";
  amount: number;
  currency: string;
  category: string;
  description: string;
  date: string;
  groupId?: string;
  groupName?: string;
  paidBy?: DraftMember;
  splitAmong?: DraftMember[];
  splitMode?: DraftSplitMode;
  splitValues?: { memberId: string; value: number }[];
};

export type SmartEntryResult = {
  drafts: EntryDraft[];
  warnings: string[];
  /** drafts[0]: what apps up to 1.17 read. */
  draft: EntryDraft;
};

export type EntryMember = {
  userId: string;
  name: string;
  isActive?: boolean;
  isGuest?: boolean;
};

export type EntryGroup = {
  _id: { toString(): string };
  name: string;
  createdBy: string;
  currency?: string | null;
  members: EntryMember[];
};

/** Carries an HTTP status, so handleRouteError answers with the message. */
export class SmartEntryError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SmartEntryError";
    this.status = status;
  }
}

// ── Text clean-up (what may leave the server) ───────

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** XX1234, **1234, XXXX-1234: a masked account or card number. */
const MASKED_NUMBER = /[Xx*•]{2,}[-\s]?\d{2,}/g;
/** "A/c 1234", "Card ending 4321", "account no. 5566". */
const ACCOUNT_NUMBER =
  /\b(a\/c|acct|account|card|ending)(?:\s*(?:no\.?|number|num|with|in)\b)?\s*[:#.-]?\s*\d{3,}/gi;
/** "UPI Ref 123456789012", "Ref No. AB12345", "RRN 1234567", "Txn ID: …". */
const REFERENCE =
  /\b(?:upi\s+)?(?:ref|reference|rrn|utr|txn|transaction)\b(?:\s*(?:no|number|id|ref)\b\.?)*\s*[:#.-]?\s*[A-Za-z0-9]*\d[A-Za-z0-9]{5,}/gi;
/** "Avl Bal Rs 10,000", "Available balance is INR 5,000.00", "credit limit Rs 50,000". */
const BALANCE =
  /\b(?:avl\.?|avail(?:able)?\.?|total|clear|closing)?\s*(?:bal(?:ance)?|lmt|limit)\b\.?\s*(?:is|:|-|of)?\s*(?:inr|rs\.?|₹)?\s*-?[\d,]+(?:\.\d+)?/gi;
/** An Indian mobile number, with or without +91 and a space in the middle. */
const PHONE = /(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g;
/** Any run of 9+ digits: account numbers, references, phone numbers. */
const LONG_DIGITS = /\d{9,}/g;

function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").trim())
    .filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== ""))
    .join("\n")
    .trim();
}

/**
 * The text as the model may see it. Emails, phone numbers and long digit runs
 * go from everything; a bank message also loses account and card numbers,
 * references and balances (a balance is also the number a model most often
 * mistakes for the amount).
 */
export function sanitizeForModel(text: string, bankMessage: boolean): string {
  let s = text.replace(/\r\n?/g, "\n").replace(EMAIL, " ").replace(MASKED_NUMBER, "XX");
  if (bankMessage) {
    s = s
      .replace(REFERENCE, " ")
      .replace(BALANCE, " ")
      .replace(ACCOUNT_NUMBER, "$1 XX");
  }
  s = s.replace(PHONE, " ").replace(LONG_DIGITS, " ");
  // The note is quoted in the prompt; it must not be able to close the quote.
  s = s.replace(/"{3,}/g, '"');
  return tidy(s);
}

const STRONG_BANK_VERB = /\b(debited|credited|withdrawn|deducted)\b/i;
const BANK_VERB = /\b(spent|sent|received|paid|transferred|refunded)\b/i;
const BANK_MARKER =
  /\b(a\/c|acct|vpa|rrn|utr|neft|imps|rtgs|avl|txn)\b|\bref\b(?:\s*no)?\.?\s*[:#-]?\s*[A-Za-z]*\d|\b(?:your|to|from)\s+(?:a\/c|acct|account)\b|[Xx*•]{2,}\d{2,}|\bcard\s+(?:ending|no\b|xx)/i;

const CURRENCY_AMOUNT = /(?:\brs\.?|\binr|₹)\s*[\d,]+/i;

/**
 * A bank SMS or a UPI app's message, as opposed to a note someone typed:
 * "salary 85000 credited" is a note; "Rs.450.00 debited from A/c XX1234…" is
 * not. Needs the bank's vocabulary AND its furniture (an account, a
 * reference, a masked number) or a long sentence with a currency figure.
 */
export function looksLikeBankMessage(text: string): boolean {
  const verb = STRONG_BANK_VERB.test(text) || BANK_VERB.test(text);
  if (!verb) return false;
  if (BANK_MARKER.test(text)) return true;
  return STRONG_BANK_VERB.test(text) && CURRENCY_AMOUNT.test(text) && text.length >= 40;
}

const OTP = /\b(otp|one[\s-]?time\s+pass(?:word|code)|verification\s+code|security\s+code)\b/i;

/** An OTP message: money hasn't moved yet, so there is nothing to record. */
export function isOtpMessage(text: string): boolean {
  return OTP.test(text) && !STRONG_BANK_VERB.test(text);
}

const MONEY_MOVED = /\b(debited|credited|spent|paid|sent|received|withdrawn|deducted|refunded|transferred)\b/i;
const PROMO_SIGNALS = [
  /\b(?:use|promo|coupon)\s+code\b/i,
  /\bflat\s+(?:rs\.?|inr|₹)?\s*[\d,]+%?\s*off\b/i,
  /\b\d{1,2}\s*%\s*off\b/i,
  /\bcashback\b/i,
  /\bt\s*&\s*c\b/i,
  /\b(?:limited[-\s]period|hurry|offer ends|valid till|shop now|order now|apply now|click|download)\b/i,
  /\bpre[-\s]?approved\b/i,
  /https?:\/\/|\bbit\.ly\b/i,
];

/**
 * An offer or advert, with no money moved. Two signs at least, or one in a
 * long message, so "pizza 400 with 20% off" is still a note.
 */
export function isPromoMessage(text: string): boolean {
  if (MONEY_MOVED.test(text)) return false;
  const signs = PROMO_SIGNALS.filter((re) => re.test(text)).length;
  return signs >= 2 || (signs === 1 && text.length >= 90);
}

const NUMBER_WORDS =
  /\b(hundred|thousand|lakh|lac|crore|grand|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;

/** Some figure to read an amount from; without one the model is not asked. */
export function hasAmount(text: string): boolean {
  return /\d/.test(text) || NUMBER_WORDS.test(text);
}

// ── Bank dates (day first) ──────────────────────────

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  if (m < 1 || m > 12 || d < 1 || d > 31 || year < 2000 || year > 2100) return null;
  const dt = new Date(Date.UTC(year, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * The one date a bank message carries, read day first as Indian banks write
 * it: 12-12-26, 12/12/2026, 12.12.26, 12Dec26, 12-Dec-2026, 12 Dec 2026.
 * Null when there is none or more than one.
 */
export function extractBankDate(text: string): string | null {
  const found = new Set<string>();
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const d = isoDate(+m[1], +m[2], +m[3]);
    if (d) found.add(d);
  }
  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/g)) {
    const d = isoDate(+m[3], +m[2], +m[1]);
    if (d) found.add(d);
  }
  for (const m of text.matchAll(
    /\b(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s,']*(\d{4}|\d{2})\b/gi
  )) {
    const d = isoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    if (d) found.add(d);
  }
  return found.size === 1 ? [...found][0] : null;
}

// ── Descriptions ────────────────────────────────────

const BANK_NOISE =
  /\b(?:upi|vpa|imps|neft|rtgs|pos|ecom|info|trf|txn|ref|a\/c|acct|towards|debited|credited|via)\b[:/-]?/gi;

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

/**
 * A label safe to show and store. Never an email, a masked or long number,
 * or a UPI handle's domain; from a bank message, never a reference, balance
 * or the rails' jargon either.
 */
export function cleanDescription(
  raw: string,
  opts: { bankMessage: boolean; direction: "expense" | "income"; category: string }
): string {
  let s = (raw ?? "").replace(EMAIL, " ");
  let fromHandle = false;
  // "swiggy@icici" → "swiggy"; "swiggy.instamart@axl" → "swiggy instamart"
  s = s.replace(/([A-Za-z0-9._-]+)@[A-Za-z0-9.-]+/g, (_m, local: string) => {
    fromHandle = true;
    return local.replace(/[._-]+/g, " ");
  });
  s = s.replace(MASKED_NUMBER, " ").replace(PHONE, " ");
  if (opts.bankMessage) {
    s = s
      .replace(REFERENCE, " ")
      .replace(BALANCE, " ")
      .replace(ACCOUNT_NUMBER, " ")
      .replace(BANK_NOISE, " ")
      .replace(/\d{4,}/g, " ")
      .replace(/^\s*(?:to|from|by|at|paid to|sent to)\b/i, " ");
  } else {
    s = s.replace(/\d{6,}/g, " ");
  }
  s = s
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-:,.;/|#]+|[\s\-:,.;/|#]+$/g, "")
    .trim();
  const shouting = s.length > 3 && s === s.toUpperCase() && /[A-Z]/.test(s);
  if ((opts.bankMessage || fromHandle) && (shouting || s === s.toLowerCase())) s = titleCase(s);
  // "dinner" → "Dinner"; a first word with capitals of its own ("iPhone") stays.
  const firstWord = s.split(" ")[0] ?? "";
  if (firstWord && firstWord === firstWord.toLowerCase()) s = s.charAt(0).toUpperCase() + s.slice(1);
  const max = opts.bankMessage ? 60 : 200;
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, "").trim() || s.slice(0, max);
  if (s) return s;
  if (opts.bankMessage) return opts.direction === "income" ? "Money received" : "Bank payment";
  return opts.category;
}

// ── Names ───────────────────────────────────────────

function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ME_WORDS = new Set(["me", "i", "myself", "self", "mine", "you", "yourself", "my self"]);
const EVERYONE_WORDS = new Set([
  "everyone", "everybody", "all", "all of us", "us", "the group", "group",
  "whole group", "the whole group", "all members", "everyone else", "team",
]);

export const isMe = (name: string) => ME_WORDS.has(norm(name));
export const isEveryone = (name: string) => EVERYONE_WORDS.has(norm(name));

export type MemberMatch =
  | { kind: "match"; member: EntryMember }
  | { kind: "ambiguous"; members: EntryMember[] }
  | { kind: "none" };

/** Each query word starts a word of the name, in order: "rah", "rahul s". */
function prefixWords(query: string[], name: string[]): boolean {
  let j = 0;
  for (const q of query) {
    while (j < name.length && !name[j].startsWith(q)) j++;
    if (j === name.length) return false;
    j++;
  }
  return true;
}

/**
 * A name as written → one member of the group, case-insensitively: the whole
 * name, then the first name, then any whole word (a surname), then word
 * prefixes ("Rah", "Rahul S"), then any part of three letters or more. The
 * first rule that finds anyone decides; two people there is ambiguous.
 * "me" is the user. Guests are members like any other.
 */
export function matchMember(raw: string, members: EntryMember[], meId: string): MemberMatch {
  const q = norm(raw);
  if (!q) return { kind: "none" };
  if (ME_WORDS.has(q)) {
    const me = members.find((m) => m.userId === meId);
    return me ? { kind: "match", member: me } : { kind: "none" };
  }
  if (q.length < 2) return { kind: "none" };
  const qWords = q.split(" ");
  const named = members.map((m) => {
    const full = norm(m.name);
    return { m, full, words: full.split(" ").filter(Boolean) };
  });
  const rules: ((x: (typeof named)[number]) => boolean)[] = [
    (x) => x.full === q,
    (x) => x.words[0] === q,
    (x) => qWords.length === 1 && x.words.includes(q),
    (x) => prefixWords(qWords, x.words),
    (x) => q.length >= 3 && x.full.includes(q),
  ];
  for (const rule of rules) {
    const hits = named.filter(rule);
    if (hits.length === 1) return { kind: "match", member: hits[0].m };
    if (hits.length > 1) return { kind: "ambiguous", members: hits.map((h) => h.m) };
  }
  return { kind: "none" };
}

export type GroupMatch =
  | { kind: "match"; group: EntryGroup }
  | { kind: "ambiguous"; groups: EntryGroup[] }
  | { kind: "none" };

/** A group's name as written → one of the user's groups, by the same rules. */
export function matchGroup(raw: string, groups: EntryGroup[]): GroupMatch {
  const q = norm(raw);
  if (!q) return { kind: "none" };
  const qWords = q.split(" ");
  const named = groups.map((g) => {
    const full = norm(g.name);
    return { g, full, words: full.split(" ").filter(Boolean) };
  });
  const rules: ((x: (typeof named)[number]) => boolean)[] = [
    (x) => x.full === q,
    (x) => x.full.startsWith(q) && q.length >= 2,
    (x) => prefixWords(qWords, x.words),
    (x) => q.length >= 3 && (x.full.includes(q) || (x.full.length >= 3 && q.includes(x.full))),
  ];
  for (const rule of rules) {
    const hits = named.filter(rule);
    if (hits.length === 1) return { kind: "match", group: hits[0].g };
    if (hits.length > 1) return { kind: "ambiguous", groups: hits.map((h) => h.g) };
  }
  return { kind: "none" };
}

const activeMembers = (g: EntryGroup) => g.members.filter((m) => m.isActive !== false);
const idOf = (g: EntryGroup) => g._id.toString();

/** "Rahul", "Rahul and Priya", "Rahul, Priya and Amit". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Whether the note itself names this group (rather than the model guessing it). */
function textNamesGroup(text: string, group: EntryGroup): boolean {
  const t = ` ${norm(text)} `;
  const full = norm(group.name);
  if (full && t.includes(` ${full} `)) return true;
  const first = full.split(" ")[0];
  return !!first && first.length >= 3 && t.includes(` ${first} `);
}

// ── Splits ──────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100;

type SplitResult =
  | { ok: true; mode: DraftSplitMode; among: EntryMember[]; values?: { memberId: string; value: number }[] }
  | { ok: false; warning: string };

/**
 * The model's per-person values → a split createExpense will accept, or a
 * reason to fall back to an equal one. One person left out of an exact or
 * percent split gets the remainder; percentages that are really a ratio
 * (3 and 2) become shares.
 */
function resolveSplitValues(
  mode: Exclude<DraftSplitMode, "equal">,
  raw: { name: string; value: number }[],
  among: EntryMember[],
  everyoneByDefault: boolean,
  members: EntryMember[],
  amount: number,
  meId: string,
  currency: string
): SplitResult {
  const byId = new Map<string, number>();
  const valued: EntryMember[] = [];
  for (const v of raw) {
    if (!Number.isFinite(v.value) || v.value < 0) continue;
    const r = matchMember(v.name, members, meId);
    if (r.kind !== "match") continue;
    if (!byId.has(r.member.userId)) valued.push(r.member);
    byId.set(r.member.userId, round2((byId.get(r.member.userId) ?? 0) + v.value));
  }
  if (byId.size === 0) return { ok: false, warning: "Couldn't read the split — check it" };

  // The values name the people: with nobody listed, they are the split;
  // anyone valued but not listed joins it.
  const ids = new Set(everyoneByDefault ? [] : among.map((m) => m.userId));
  for (const m of valued) ids.add(m.userId);
  const people = members.filter((m) => ids.has(m.userId));
  const missing = people.filter((m) => !byId.has(m.userId));
  const total = round2([...byId.values()].reduce((s, v) => s + v, 0));

  let finalMode: DraftSplitMode = mode;
  if (mode === "percent") {
    if (missing.length === 1 && total < 100) byId.set(missing[0].userId, round2(100 - total));
    else if (missing.length > 0) return { ok: false, warning: "The percentages didn't cover everyone — check the split" };
    else if (Math.abs(total - 100) > 0.01) {
      if (total <= 0) return { ok: false, warning: "Couldn't read the split — check it" };
      finalMode = "shares";
    }
  } else if (mode === "exact") {
    if (missing.length === 1 && total < amount) byId.set(missing[0].userId, round2(amount - total));
    else if (missing.length > 0) return { ok: false, warning: "The amounts didn't cover everyone — check the split" };
    else if (Math.abs(total - amount) > 0.01) {
      return {
        ok: false,
        warning: `The amounts add up to ${total.toLocaleString("en-IN")} ${currency}, not ${amount.toLocaleString("en-IN")} — check the split`,
      };
    }
  } else {
    if (missing.length > 0) return { ok: false, warning: "Not everyone had a share — check the split" };
    if (total <= 0) return { ok: false, warning: "Couldn't read the shares — check the split" };
  }

  return {
    ok: true,
    mode: finalMode,
    among: people,
    values: people.map((m) => ({ memberId: m.userId, value: byId.get(m.userId) ?? 0 })),
  };
}

/**
 * "60/40", "2:1", "50/30/20" in the note, when the model named a split mode
 * but gave no values. Only a note with exactly one such ratio is read, and
 * its numbers go to the user first, then the others in the order written.
 */
export function ratioFromText(text: string): number[] | null {
  const hits = text.match(/(?<![\d.])\d{1,3}(?:\.\d+)?%?(?:\s*[/:]\s*\d{1,3}(?:\.\d+)?%?)+(?![\d.])/g) ?? [];
  if (hits.length !== 1) return null;
  const nums = hits[0].split(/[/:]/).map((p) => parseFloat(p.replace("%", "")));
  return nums.length >= 2 && nums.every((n) => Number.isFinite(n) && n >= 0) ? nums : null;
}

// ── One entry ───────────────────────────────────────

type Context = {
  text: string;
  meId: string;
  baseCurrency: string;
  today: string;
  bankMessage: boolean;
  /** Current group first, then most recently used. */
  groups: EntryGroup[];
  currentGroupId?: string;
  currencies: Map<string, string>;
};

function normalizeCategory(raw: string | null | undefined, direction: "expense" | "income"): string {
  const list: readonly string[] = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
  const want = (raw ?? "").trim().toLowerCase();
  const hit = list.find((c) => c.toLowerCase() === want);
  if (hit) return hit;
  return direction === "income" ? "Other" : "Miscellaneous";
}

function normalizeDate(raw: string | null | undefined, today: string): string {
  const d = (raw ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) ? d : today;
}

function buildDraft(e: NlEntryResult, ctx: Context): { draft: EntryDraft | null; warnings: string[] } {
  const warnings: string[] = [];
  const amount = round2(Number(e.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { draft: null, warnings };

  const direction: "expense" | "income" = e.direction === "income" ? "income" : "expense";
  const category = normalizeCategory(e.category, direction);
  const date = normalizeDate(e.date, ctx.today);
  const code = (e.currency ?? "").trim().toUpperCase();
  const named = code && isSupportedCurrency(code) && code !== ctx.baseCurrency ? code : null;
  const description = cleanDescription(e.description ?? "", {
    bankMessage: ctx.bankMessage,
    direction,
    category,
  });

  const personal: EntryDraft = {
    type: "personal",
    direction,
    amount,
    currency: named ?? ctx.baseCurrency,
    category,
    description,
    date,
  };

  if (ctx.bankMessage || direction === "income" || ctx.groups.length === 0) {
    return { draft: personal, warnings };
  }

  const groupName = (e.group ?? "").trim();
  const withRaw = (e.splitWith ?? []).map((s) => s.trim()).filter(Boolean);
  const payerRaw = (e.paidBy ?? "").trim();
  const people = [payerRaw, ...withRaw].filter((n) => n && !isMe(n) && !isEveryone(n));
  const mode = (["exact", "percent", "shares"] as const).find((m) => m === e.splitMode);
  const shared =
    !!groupName || people.length > 0 || withRaw.some(isEveryone) || !!mode;
  if (!shared) return { draft: personal, warnings };

  // Which group: the one the model named, unless the note never named it
  // and another group has everyone mentioned while this one doesn't.
  const fits = (g: EntryGroup) =>
    people.every((n) => matchMember(n, activeMembers(g), ctx.meId).kind === "match");
  const firstFit = () => ctx.groups.find(fits) ?? null;
  let group: EntryGroup | null = null;
  if (groupName) {
    const gm = matchGroup(groupName, ctx.groups);
    if (gm.kind === "match") group = gm.group;
    else if (gm.kind === "ambiguous") {
      group = gm.groups.find((g) => idOf(g) === ctx.currentGroupId) ?? null;
      if (!group) {
        warnings.push(
          `"${groupName}" could be ${listNames(gm.groups.map((g) => g.name))} — added as personal; switch it to the right group`
        );
        return { draft: personal, warnings };
      }
    } else {
      warnings.push(`Couldn't find a group called "${groupName}" — added as personal`);
      return { draft: personal, warnings };
    }
    if (people.length > 0 && !fits(group) && !textNamesGroup(ctx.text, group)) {
      group = firstFit() ?? group;
    }
  } else if (people.length > 0) {
    group = firstFit();
    if (!group) {
      warnings.push(`Couldn't find a group with ${listNames(people)} — added as personal`);
      return { draft: personal, warnings };
    }
  } else {
    group =
      ctx.groups.find((g) => idOf(g) === ctx.currentGroupId) ??
      (ctx.groups.length === 1 ? ctx.groups[0] : null);
    if (!group) {
      warnings.push(`Which group is "${description}" for? Added as personal — switch it to a group`);
      return { draft: personal, warnings };
    }
  }

  const members = activeMembers(group);
  const currency = ctx.currencies.get(idOf(group)) ?? ctx.baseCurrency;
  if (named && named !== currency) {
    warnings.push(`${group.name} is kept in ${currency} — check the amount`);
  }

  // Who paid. Not said → the user, as the form assumes.
  let paidBy: DraftMember | undefined;
  const payer: MemberMatch =
    !payerRaw || isMe(payerRaw)
      ? matchMember("me", members, ctx.meId)
      : isEveryone(payerRaw)
        ? { kind: "none" }
        : matchMember(payerRaw, members, ctx.meId);
  if (payer.kind === "match") paidBy = { memberId: payer.member.userId, name: payer.member.name };
  else if (payer.kind === "ambiguous") {
    warnings.push(
      `${payerRaw} could be ${listNames(payer.members.map((m) => m.name))} in ${group.name} — pick who paid`
    );
  } else {
    warnings.push(`Couldn't find ${payerRaw || "you"} in ${group.name} — pick who paid`);
  }

  // Who shares it. Nobody named, or "everyone" → every active member.
  const everyoneByDefault = withRaw.length === 0 || withRaw.some(isEveryone);
  let among: EntryMember[] = members;
  if (!everyoneByDefault) {
    const picked = new Set<string>();
    let missed = 0;
    for (const n of withRaw) {
      const r = matchMember(n, members, ctx.meId);
      if (r.kind === "match") picked.add(r.member.userId);
      else {
        missed++;
        warnings.push(
          r.kind === "ambiguous"
            ? `${n} could be ${listNames(r.members.map((m) => m.name))} in ${group.name} — tick the right one`
            : `Couldn't find ${n} in ${group.name}`
        );
      }
    }
    among = members.filter((m) => picked.has(m.userId));
    // A split down to one person because a name didn't match is no split.
    if (among.length === 0 || (missed > 0 && among.length < 2)) among = members;
  }

  let splitMode: DraftSplitMode = "equal";
  let splitValues: { memberId: string; value: number }[] | undefined;
  if (mode) {
    // The model named the mode but not the values: read a ratio off the note.
    let rawValues = e.splitValues ?? [];
    const ratio = rawValues.length === 0 && mode !== "exact" ? ratioFromText(ctx.text) : null;
    if (ratio) {
      const order = ["me", ...withRaw.filter((n) => !isMe(n) && !isEveryone(n))];
      if (order.length === ratio.length) rawValues = order.map((name, i) => ({ name, value: ratio[i] }));
    }
    const r = resolveSplitValues(
      mode,
      rawValues,
      among,
      everyoneByDefault,
      members,
      amount,
      ctx.meId,
      currency
    );
    if (r.ok) {
      splitMode = r.mode;
      splitValues = r.values;
      among = r.among;
    } else {
      warnings.push(`${r.warning}; split equally for now`);
    }
  }

  return {
    draft: {
      type: "group",
      direction: "expense",
      amount,
      currency,
      category,
      description,
      date,
      groupId: idOf(group),
      groupName: group.name,
      ...(paidBy ? { paidBy } : {}),
      splitAmong: among.map((m) => ({ memberId: m.userId, name: m.name })),
      splitMode,
      ...(splitValues ? { splitValues } : {}),
    },
    warnings,
  };
}

// ── The whole request ───────────────────────────────

export type SmartEntryInput = {
  text: string;
  userId: string;
  baseCurrency: string;
  /** The user's active groups, most recently used first. Not called for a bank message. */
  loadGroups: () => Promise<EntryGroup[]>;
  /** A group's currency; older groups have none stored. */
  currencyOf: (group: EntryGroup) => string | Promise<string>;
  currentGroupId?: string;
  /** The caller's local date, YYYY-MM-DD. */
  today?: string;
  /** The model call; replaced in tests. */
  ask?: (prompt: string) => Promise<unknown>;
};

// Exactly one model call per request, whatever the input. Every model has its
// own free daily quota, so the fallbacks keep parsing working when the main
// model is busy or its day is used up (see ./aiModels).
const askGemini = (prompt: string) =>
  completeJSON<unknown>(prompt, geminiNlSchema, {
    system: NL_SYSTEM_PROMPT,
    temperature: 0.1,
    maxOutputTokens: 2048,
    model: SPLITZY_MODEL,
    fallbackModels: SPLITZY_FALLBACK_MODELS,
    geminiOnly: SPLITZY_GEMINI_ONLY,
  });

export async function parseSmartEntry(input: SmartEntryInput): Promise<SmartEntryResult> {
  const text = input.text.trim();
  const today =
    input.today && /^\d{4}-\d{2}-\d{2}$/.test(input.today)
      ? input.today
      : new Date().toISOString().slice(0, 10);

  if (isOtpMessage(text)) {
    throw new SmartEntryError(
      400,
      "That's an OTP message, not a payment, so there's nothing to add. Never share an OTP."
    );
  }
  if (isPromoMessage(text)) {
    throw new SmartEntryError(
      400,
      "That looks like an offer, not a payment, so there's nothing to add."
    );
  }
  if (!hasAmount(text)) {
    throw new SmartEntryError(400, "Add an amount, e.g. \"250 coffee\"");
  }

  const bankMessage = looksLikeBankMessage(text);
  const forModel = sanitizeForModel(text, bankMessage);

  // The current group first, then the most recently used: at most 15.
  let groups: EntryGroup[] = [];
  if (!bankMessage) {
    const all = await input.loadGroups();
    const current = all.find((g) => idOf(g) === input.currentGroupId);
    groups = (current ? [current, ...all.filter((g) => g !== current)] : all).slice(0, MAX_GROUPS);
  }
  const currencies = new Map<string, string>();
  for (const g of groups) currencies.set(idOf(g), await input.currencyOf(g));

  const promptGroups: NlPromptGroup[] = groups.map((g) => ({
    name: g.name.replace(/[\r\n]+/g, " "),
    currency: currencies.get(idOf(g)) ?? input.baseCurrency,
    current: idOf(g) === input.currentGroupId,
    members: activeMembers(g)
      .slice(0, MAX_MEMBERS_SHOWN)
      .map((m) => (m.userId === input.userId ? "me" : m.name.replace(/[\r\n,]+/g, " "))),
  }));

  const raw = await (input.ask ?? askGemini)(
    nlPrompt({
      text: forModel,
      today,
      baseCurrency: input.baseCurrency,
      groups: promptGroups,
      bankMessage,
    })
  );

  const parsed = nlResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SmartEntryError(422, "Couldn't understand that — try rephrasing, e.g. \"250 coffee\"");
  }
  const entries = parsed.data.entries
    .map((e) => nlEntryResultSchema.safeParse(e))
    .flatMap((r) => (r.success ? [r.data] : []));

  const warnings: string[] = [];
  if (entries.length > MAX_DRAFTS) {
    warnings.push(`Only the first ${MAX_DRAFTS} entries were read`);
  }

  const ctx: Context = {
    text,
    meId: input.userId,
    baseCurrency: input.baseCurrency,
    today,
    bankMessage,
    groups,
    currentGroupId: input.currentGroupId,
    currencies,
  };
  const built = entries.slice(0, MAX_DRAFTS).map((e) => buildDraft(e, ctx));
  const drafts = built.flatMap((b) => (b.draft ? [b.draft] : []));

  if (drafts.length === 0) {
    if (bankMessage || parsed.data.notATransaction) {
      throw new SmartEntryError(
        400,
        "That message doesn't record a payment, so there's nothing to add."
      );
    }
    throw new SmartEntryError(422, "Couldn't find an amount in that — try \"250 coffee yesterday\"");
  }

  // Several entries: say which one a warning is about.
  for (const b of built) {
    if (!b.draft) continue;
    for (const w of b.warnings) warnings.push(drafts.length > 1 ? `${b.draft.description}: ${w}` : w);
  }
  if (built.length > drafts.length) {
    warnings.push(`Skipped ${built.length - drafts.length} without an amount`);
  }

  // A bank message's own date beats the model's reading of it.
  if (bankMessage && drafts.length === 1) {
    const d = extractBankDate(text);
    if (d && d <= today) drafts[0].date = d;
  }

  return {
    drafts,
    warnings: [...new Set(warnings)].slice(0, MAX_WARNINGS),
    draft: drafts[0],
  };
}
