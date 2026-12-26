import { SchemaType, type Schema } from "@google/generative-ai";
import { money, type CheckinFacts, type CategoryMove } from "./core";

// The model only puts words around numbers worked out here. It never sees an
// expense description, a name, an email or an id: just category names,
// amounts, counts and percents.

export const CHECKIN_SYSTEM_PROMPT = `You write a short weekly spending check-in for Splitzy, a personal expense tracker.

Rules:
- Use ONLY the figures given. Copy money amounts exactly as written (symbol and commas included). Never invent, add up or round numbers yourself.
- The reader sees this on the Monday after the week it describes. Call that week "last week" and the one before it "the week before". Never say "this week" about these figures; "this week" only means the week ahead, in the tip.
- When the week before had no spending, do not call the total up or down.
- headline: at most 60 characters, no full stop at the end. Lead with what changed.
- body: one or two short sentences, at most 200 characters in total.
- tip: one practical, specific sentence for the week ahead, at most 110 characters. Use an empty string if there is nothing useful to say.
- Speak to the reader as "you". Warm, plain and calm. Never shame, never lecture, no exclamation marks.
- Spending going down is good news; spending going up is worth a gentle note, not alarm.
- No emoji, no markdown, no greetings, no sign-off.`;

export const geminiCheckinSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    headline: { type: SchemaType.STRING },
    body: { type: SchemaType.STRING },
    tip: { type: SchemaType.STRING },
  },
  required: ["headline", "body", "tip"],
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayName(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function changeWords(change: number | undefined, direction: string): string {
  if (change === undefined) return "nothing the week before";
  if (direction === "flat") return "about the same";
  return `${direction === "up" ? "up" : "down"} ${Math.abs(change)}%`;
}

export function buildCheckinPrompt(f: CheckinFacts): string {
  const m = (n: number) => money(n, f.currency);
  const cat = (c: CategoryMove) =>
    `- ${c.category}: ${m(c.amount)} (week before ${m(c.prevAmount)}, ${changeWords(c.change, c.direction)})`;

  const lines = [
    `Week: Monday ${dayName(f.weekStart)} to Sunday ${dayName(f.weekEnd)}. Currency: ${f.currency}.`,
    `Spent last week: ${m(f.total)} across ${f.count} expenses.`,
    f.prevCount > 0
      ? `Week before: ${m(f.prevTotal)} across ${f.prevCount} expenses.`
      : "Week before: no spending recorded.",
    `Change: ${changeWords(f.change, f.direction)}.`,
    "Biggest categories last week:",
    ...f.top.map(cat),
  ];
  if (f.rise) lines.push(`Rose the most: ${f.rise.category}, ${m(f.rise.prevAmount)} to ${m(f.rise.amount)}.`);
  if (f.drop) lines.push(`Fell the most: ${f.drop.category}, ${m(f.drop.prevAmount)} to ${m(f.drop.amount)}.`);
  lines.push("", "Write the check-in as JSON with headline, body and tip.");
  return lines.join("\n");
}
