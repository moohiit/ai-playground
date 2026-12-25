import { formatMoney } from "../../../../../modules/expense-tracker/currencies";

/**
 * What the AI box's /parse returns, one per entry (see
 * modules/expense-tracker/smartEntry.ts). Member ids are group member
 * userIds, as the add form uses them. `paidBy` is missing when the payer
 * named in the text couldn't be matched — the user picks.
 */
export type AiDraftMember = { memberId: string; name: string };
export type AiSplitMode = "equal" | "exact" | "percent" | "shares";

export type AiDraft = {
  type?: "personal" | "group";
  direction?: "expense" | "income";
  amount?: number;
  currency?: string;
  category?: string;
  description?: string;
  date?: string;
  groupId?: string;
  groupName?: string;
  paidBy?: AiDraftMember;
  splitAmong?: AiDraftMember[];
  splitMode?: AiSplitMode;
  splitValues?: { memberId: string; value: number }[];
};

export type ParseResponse = {
  drafts?: AiDraft[];
  warnings?: string[];
  /** drafts[0]; all that apps up to 1.17 read. */
  draft?: AiDraft;
  error?: string;
};

/** Every draft in a /parse reply, old shape included. */
export function draftsOf(data: ParseResponse): AiDraft[] {
  if (Array.isArray(data.drafts) && data.drafts.length > 0) return data.drafts;
  return data.draft ? [data.draft] : [];
}

/** A draft that goes into a group (income never does). */
export const isGroupDraft = (d: AiDraft) =>
  d.type === "group" && d.direction !== "income" && !!d.groupId;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The split values to save. An exact split follows an amount edited after
 * parsing, keeping each person's proportion, so it still adds up.
 */
export function valuesFor(d: AiDraft, amount: number) {
  const values = d.splitValues ?? [];
  if (d.splitMode !== "exact" || values.length === 0) return values;
  const total = values.reduce((s, v) => s + v.value, 0);
  if (total <= 0 || Math.abs(total - amount) <= 0.01) return values;
  let left = round2(amount);
  return values.map((v, i) => {
    const value = i === values.length - 1 ? round2(left) : round2((v.value * amount) / total);
    left -= value;
    return { memberId: v.memberId, value };
  });
}

/** The body the add sheet posts for a new entry, built from a reviewed draft. */
export function expenseBody(
  d: AiDraft,
  edits: { amount: number; description: string; category: string; paidBy?: AiDraftMember },
  me: { userId?: string; name?: string }
) {
  const group = isGroupDraft(d);
  const mode = d.splitMode ?? "equal";
  const payer = edits.paidBy ?? d.paidBy;
  return {
    type: group ? "group" : "personal",
    direction: d.direction ?? "expense",
    currency: d.currency,
    accountId: null,
    groupId: group ? d.groupId : undefined,
    paidBy:
      group && payer
        ? { id: payer.memberId, name: payer.name }
        : { id: me.userId, name: me.name || "Me" },
    amount: edits.amount,
    description: edits.description.trim(),
    category: edits.category,
    date: d.date,
    splitAmong: group ? d.splitAmong : undefined,
    splitMode: group ? mode : undefined,
    splitValues: group && mode !== "equal" ? valuesFor(d, edits.amount) : undefined,
  };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "You paid · split equally: You, Rahul, Priya" — or each person's share. */
export function splitSummary(
  d: AiDraft,
  amount: number,
  meId: string | undefined,
  paidBy?: AiDraftMember
): string {
  const who = (m: AiDraftMember) => (m.memberId === meId ? "You" : firstName(m.name));
  const payer = paidBy ?? d.paidBy;
  const paid = payer ? `${who(payer)} paid` : "Who paid?";
  const among = d.splitAmong ?? [];
  const mode = d.splitMode ?? "equal";
  if (mode === "equal") {
    const names = among.length <= 4 ? among.map(who).join(", ") : `${among.length} people`;
    return `${paid} · split equally: ${names}`;
  }
  const values = new Map(valuesFor(d, amount).map((v) => [v.memberId, v.value]));
  const parts = among.map((m) => {
    const v = values.get(m.memberId) ?? 0;
    const shown =
      mode === "percent"
        ? `${v}%`
        : mode === "exact"
          ? formatMoney(v, d.currency ?? "INR").replace(/\.00$/, "")
          : `${v} share${v === 1 ? "" : "s"}`;
    return `${who(m)} ${shown}`;
  });
  return `${paid} · ${parts.join(" · ")}`;
}
