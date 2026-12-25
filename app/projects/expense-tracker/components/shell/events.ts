// Window events that tie the Splitzy shell to the tabs. Anything may dispatch
// or listen; these helpers only keep the names and detail shapes in one place.

export const OPEN_ADD_EVENT = "splitzy:open-add";
export const GROUP_CONTEXT_EVENT = "splitzy:group-context";
export const EXPENSE_SAVED_EVENT = "splitzy:expense-saved";
export const NAVIGATE_EVENT = "splitzy:navigate";

export type AddPrefillDetail = {
  description?: string;
  amount?: number;
  category?: string;
  currency?: string;
  type?: "personal" | "group";
  direction?: "expense" | "income";
};

export type OpenAddDetail = { groupId?: string; prefill?: AddPrefillDetail };
export type GroupContextDetail = { groupId: string | null };
export type ExpenseSavedDetail = { groupId?: string };
export type NavigateDetail = { tab: string };

function emit<T>(name: string, detail: T) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<T>(name, { detail }));
}

/** Opens the add sheet, optionally inside a group or with fields filled in. */
export function openAddSheet(detail: OpenAddDetail = {}) {
  emit(OPEN_ADD_EVENT, detail);
}

/** The group page calls this when it opens (id) and closes (null). */
export function setGroupContext(groupId: string | null) {
  emit<GroupContextDetail>(GROUP_CONTEXT_EVENT, { groupId });
}

export function emitExpenseSaved(detail: ExpenseSavedDetail = {}) {
  emit(EXPENSE_SAVED_EVENT, detail);
}

export function navigateTo(tab: string) {
  emit<NavigateDetail>(NAVIGATE_EVENT, { tab });
}

/** Adds a typed window listener and returns its remover. */
export function onSplitzyEvent<T>(name: string, handler: (detail: T) => void): () => void {
  const listener = (e: Event) => handler(((e as CustomEvent<T>).detail ?? {}) as T);
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}
