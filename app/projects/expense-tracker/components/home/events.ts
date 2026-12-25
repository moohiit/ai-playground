// Window events the Home tab uses to talk to the app shell (ExpenseApp owns
// the global add sheet and the tab state).

/** A draft for a NEW entry. groupId is passed along for repeats of group rows. */
export type AddPrefill = {
  type?: "personal" | "group";
  direction?: "expense" | "income";
  amount?: number;
  currency?: string;
  category?: string;
  description?: string;
  date?: string;
  groupId?: string;
};

export const OPEN_ADD_EVENT = "splitzy:open-add";
export const NAVIGATE_EVENT = "splitzy:navigate";
export const EXPENSE_SAVED_EVENT = "splitzy:expense-saved";

export function openAddSheet(prefill?: AddPrefill): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_ADD_EVENT, { detail: prefill ? { prefill } : {} }));
}

export function navigateTo(tab: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { tab } }));
}
