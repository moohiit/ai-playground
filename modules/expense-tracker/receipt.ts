import {
  CATEGORIES,
  INCOME_CATEGORIES,
  type ReceiptResult,
  type ScannedReceipt,
} from "./schemas";
import { chargesTotal, itemsTotal } from "./balance";
import { scrubForLLM } from "./coach/privacy";
import { descriptionLikeness } from "./duplicates";
import { cleanDescription, extractBankDate, sanitizeForModel } from "./smartEntry";

/**
 * Scans, cleaned up before any client sees them: a receipt, or a payment
 * confirmation screen from a UPI, wallet or bank app. Pure, so it can be
 * tested without the model: scanReceipt (service.ts) parses the reply and
 * hands it here.
 */

// ── Privacy ─────────────────────────────────────────
//
// A photo of a bill or a payment screen shows UPI IDs, phone numbers,
// transaction / UTR / reference ids and account or card tails. The prompt
// tells the model to leave them out; this makes sure, on every string that
// goes back. It is the AI box's and the coach's own clean-up (smartEntry.ts,
// coach/privacy.ts), in the order a screenshot needs.

/** What scrubForLLM writes where it removed something. */
const SCRUB_MARK = /\[(?:email|upi|account|number)\]/g;
/**
 * An id as a payment screen labels it, letters and all: "UPI transaction ID
 * 4123…", "Google transaction ID CICAgKDx…", "Reference no: AX12…". The SMS
 * patterns in smartEntry.ts want a digit followed by five more characters.
 */
const SCREEN_ID =
  /\b(?:(?:upi|google|bank|wallet)\s+)?(?:transaction|txn|reference|ref|utr|rrn)\.?\s*(?:id|no|number)\b\.?\s*[:#-]?\s*[A-Za-z0-9]+/gi;

const squash = (s: string) => s.replace(/\s+/g, "");

/**
 * The text with nothing private in it. Text that had nothing private comes
 * back exactly as given (trimmed), so an ordinary receipt reads as before.
 */
export function stripPrivate(text: string): string {
  const given = (text ?? "").trim();
  if (!given) return "";
  // UPI IDs and emails go whole, before the phone pattern can take the
  // number out of "9876543210@ybl" and leave the "@ybl".
  let s = given
    .split(/(\s+)/)
    .map((word) => (word.includes("@") ? scrubForLLM(word).replace(SCRUB_MARK, " ") : word))
    .join("");
  s = s.replace(SCREEN_ID, " ");
  // References with the words that label them, account and card numbers,
  // masked tails, phone numbers, any run of nine digits or more.
  s = sanitizeForModel(s, true);
  // And what is left of the long numbers: ones written with spaces or dashes.
  s = scrubForLLM(s).replace(SCRUB_MARK, " ");
  if (squash(s) === squash(given)) return given;
  // Tidy what the removals left behind: the "XX" sanitizeForModel puts for a
  // masked number, empty brackets, a "+" that led a phone number, and
  // punctuation that sat between two things now gone.
  return s
    .replace(/\bXX\b/g, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/(^|\s)\+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*[,;:.](?:\s*[,;:.])+/g, ",")
    .replace(/,(?=[^\s\d])/g, ", ")
    .replace(/^[\s\-:,.;/|#]+|[\s\-:,;/|#]+$/g, "")
    .trim();
}

/**
 * Who a payment went to (or came from), as a description to show and store.
 * Where the screen gave only a UPI ID, cleanDescription keeps its name part
 * ("swiggy@icici" → "Swiggy") and never the number or the bank.
 */
function payeeLabel(raw: string, direction: "expense" | "income"): string {
  const stripped = stripPrivate(raw);
  const from = /\p{L}{2,}/u.test(stripped) ? stripped : raw ?? "";
  return cleanDescription(from, { bankMessage: true, direction, category: "" });
}

/** The app's own filler, not something the payer typed. */
const APP_FILLER =
  /^(?:(?:payment|paid|sent|money sent|transfer(?:red)?)\s+)?(?:from|via|using|through|by|with|on)\s+(?:google pay|g ?pay|phone ?pe|paytm|bhim|upi|amazon pay|cred|whatsapp|mobikwik|freecharge)\s*[.!]*$/i;

/** The message typed with a payment, when it adds something to the payee. */
function paymentNote(
  raw: string | null | undefined,
  payee: string,
  direction: "expense" | "income"
): string | undefined {
  const stripped = stripPrivate(raw ?? "");
  if (!stripped || APP_FILLER.test(stripped)) return undefined;
  const note = cleanDescription(stripped, { bankMessage: false, direction, category: "" })
    .slice(0, 80)
    .trim();
  if (!/[\p{L}\p{N}]{2,}/u.test(note)) return undefined;
  if (descriptionLikeness(note, payee) === 2) return undefined;
  return note;
}

/**
 * A real YYYY-MM-DD. The model is asked for one; when it copies the date as
 * printed instead ("25 Dec 2026", "25/12/2026") that is read day first, as
 * bills and payment apps here write it. Today when there is nothing usable.
 */
function scanDate(raw: string, today: string): string {
  const s = (raw ?? "").trim();
  const day = s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const at = new Date(`${day}T00:00:00Z`);
    if (!isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day) return day;
  }
  return extractBankDate(s) ?? today;
}

// Labels that take money off the bill. The model is told to send these
// negative; this catches the ones it doesn't.
const DISCOUNT_LABEL =
  /discount|coupon|promo|offer|saving|cashback|voucher|waiver|\boff\b|\bless\b/i;

const round2 = (n: number) => Math.round(n * 100) / 100;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The reply made safe to fill a form with:
 *
 * - `price` is always the unit price, so a line costs price × quantity — the
 *   rule the split maths and both clients use. Where a line's printed total
 *   disagrees with price × quantity (a model reading "2 x Naan 120" may hand
 *   back 120 as the rate), the printed total wins, unless that takes the bill
 *   further from its printed total than the prices as given.
 * - Tax, service, tip, fees and discounts are `charges`, never items; a
 *   negative "item" is a discount and moves there; a discount left positive
 *   turns negative. Zero lines and zero charges are dropped.
 * - The category is one of ours and the date is a real YYYY-MM-DD: a
 *   near-miss like "Dining" matched no option in the pickers and silently
 *   recategorised the expense.
 * - No string carries a UPI ID, phone number, reference id or account tail.
 *
 * A payment screen (`kind: "payment"`) is simpler: who was paid — or who
 * paid, for money received — as `vendor`, the amount as `total`, the day, a
 * category from the right list for its direction, the typed message as
 * `note`, and no items or charges.
 */
export function normalizeReceipt(r: ReceiptResult, today: string): ScannedReceipt {
  if ((r.kind ?? "").trim().toLowerCase() === "payment") return normalizePayment(r, today);

  const charges: ScannedReceipt["charges"] = [];
  for (const c of r.charges ?? []) {
    if (!finite(c.amount) || c.amount === 0) continue;
    const label = stripPrivate(c.label).slice(0, 80) || "Charge";
    const amount = DISCOUNT_LABEL.test(label) ? -Math.abs(c.amount) : c.amount;
    charges.push({ label, amount: round2(amount) });
  }

  type Line = { name: string; quantity: number; price: number; printed: number | null };
  const lines: Line[] = [];
  for (const it of r.items ?? []) {
    if (!finite(it.price)) continue;
    const name = stripPrivate(it.name).slice(0, 200) || "Item";
    const quantity = finite(it.quantity) && it.quantity > 0 ? Math.min(it.quantity, 10_000) : 1;
    const printed = finite(it.lineTotal) ? it.lineTotal : null;
    if (it.price < 0 || (printed !== null && printed < 0)) {
      charges.push({
        label: name.slice(0, 80),
        amount: round2(-Math.abs(printed ?? it.price * quantity)),
      });
      continue;
    }
    lines.push({ name, quantity, price: it.price, printed });
  }

  const asGiven = lines.map((l) => ({ name: l.name, quantity: l.quantity, price: round2(l.price) }));
  const fromPrinted = lines.map((l) =>
    l.printed !== null && l.printed > 0 && Math.abs(l.price * l.quantity - l.printed) > 0.01
      ? { name: l.name, quantity: l.quantity, price: round2(l.printed / l.quantity) }
      : { name: l.name, quantity: l.quantity, price: round2(l.price) }
  );

  const printedTotal = finite(r.total) && r.total > 0 ? round2(r.total) : 0;
  const target = printedTotal - chargesTotal(charges);
  const items = (
    printedTotal > 0 &&
    Math.abs(itemsTotal(asGiven) - target) < Math.abs(itemsTotal(fromPrinted) - target)
      ? asGiven
      : fromPrinted
  ).filter((it) => it.price * it.quantity !== 0);

  const listed = round2(itemsTotal(items) + chargesTotal(charges));
  return {
    kind: "receipt",
    direction: "expense",
    vendor: stripPrivate(r.vendor),
    date: scanDate(r.date, today),
    items,
    charges: charges.slice(0, 30),
    // A receipt whose total the model missed is still the sum of its parts.
    total: printedTotal > 0 ? printedTotal : listed > 0 ? listed : 0,
    category: (CATEGORIES as readonly string[]).includes(r.category) ? r.category : "Miscellaneous",
  };
}

function normalizePayment(r: ReceiptResult, today: string): ScannedReceipt {
  const direction = (r.direction ?? "").trim().toLowerCase() === "income" ? "income" : "expense";
  const categories: readonly string[] = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
  const payee = payeeLabel(r.vendor, direction);
  const typed = paymentNote(r.note, payee, direction);
  // No name on the screen (or only a number): what it was for says more than
  // the stand-in label does, so the message becomes the description.
  const nameless = payee === cleanDescription("", { bankMessage: true, direction, category: "" });
  const vendor = nameless && typed ? typed : payee;
  const note = nameless ? undefined : typed;
  return {
    kind: "payment",
    direction,
    vendor,
    date: scanDate(r.date, today),
    items: [],
    charges: [],
    total: finite(r.total) ? round2(Math.abs(r.total)) : 0,
    category: categories.includes(r.category)
      ? r.category
      : direction === "income"
        ? "Other"
        : "Miscellaneous",
    ...(note ? { note } : {}),
  };
}
