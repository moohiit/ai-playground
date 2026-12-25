import { currencySymbol } from "../currencies";

/** Compact money for card subtitles and action lines: ₹1,250 or $12.50. */
export function money(amount: number, currency: string): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  const whole = Math.abs(abs - Math.round(abs)) < 0.005;
  const text = abs.toLocaleString(currency === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
  return `${sign}${currencySymbol(currency)}${text}`;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Sentence-case the first letter: "in Nov 2026" stays, "spending" → "Spending". */
export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
