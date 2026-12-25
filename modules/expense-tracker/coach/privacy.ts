// Everything the coach sends to Gemini passes through scrubForLLM. Users type
// (and paste bank SMS into) descriptions, so a phone, card or account number
// can sit in an expense label; it must never leave for the model.
// Display names and amounts are fine and are left alone.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// A UPI handle: name@bank, no dot after the @ (emails are handled first).
const UPI = /\b[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}\b/g;
// Masked account / card tails as banks print them: XX1234, xxxx5678, **4321.
const MASKED = /(?:\b[Xx]{2,}|\*{2,})[\s-]?\d{3,6}\b/g;
// Ten or more digits, optionally split by single spaces or dashes: phone,
// card and account numbers. Amounts never get that long; dates stay at 8.
const LONG_NUMBER = /(?<!\d)\+?\d(?:[ -]?\d){9,}(?!\d)/g;

export function scrubForLLM(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(UPI, "[upi]")
    .replace(MASKED, "[account]")
    .replace(LONG_NUMBER, "[number]");
}
