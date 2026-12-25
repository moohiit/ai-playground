/**
 * Sorting and grouping for the Notes & To-dos screen.
 *
 * Pure functions with no imports, so they can be tested on their own. The
 * web client keeps an identical copy in
 * app/projects/expense-tracker/components/notes/organize.ts: change both
 * together so the two screens stay in the same order.
 *
 * Days are "YYYY-MM-DD" strings. A stored day (a note's dueBy, a to-do's
 * dueDate) is UTC midnight of the day the person picked, so its first ten
 * characters are that day in every time zone. `today` is always passed in,
 * as the device's local day.
 */

export type NoteLike = {
  _id: string;
  direction: "lent" | "borrowed";
  givenOn: string;
  dueBy: string | null;
  settledAt: string | null;
  createdAt?: string;
};

export type TodoLike = {
  _id: string;
  done: boolean;
  dueDate: string | null;
  doneAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

const STORED_DAY = /^\d{4}-\d{2}-\d{2}/;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day of a stored day; "" when there is none. */
export function storedDay(iso: string | null | undefined): string {
  return typeof iso === "string" && STORED_DAY.test(iso) ? iso.slice(0, 10) : "";
}

/** The day `days` after (or before) `day`. Calendar maths only, no time zone. */
export function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** "Today", "Tomorrow", "Yesterday", else "Sat 27 Dec" (with the year when it is not this year). */
export function dueLabel(day: string, today: string): string {
  if (!STORED_DAY.test(day)) return "";
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  if (day === shiftDay(today, -1)) return "Yesterday";
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const label = `${weekday} ${d} ${MONTHS[m - 1]}`;
  return y === Number(today.slice(0, 4)) ? label : `${label} ${y}`;
}

/** The line under a to-do: "Due today", "Due tomorrow", "Due Sat 27 Dec". */
export function dueText(day: string, today: string): string {
  const label = dueLabel(day, today);
  if (!label) return "";
  const relative = label === "Today" || label === "Tomorrow" || label === "Yesterday";
  return `Due ${relative ? label.toLowerCase() : label}`;
}

/** Milliseconds of a real timestamp; 0 when it is missing or unreadable. */
function stamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

/** Most recently created first. Ids grow with time, so they settle a tie. */
function newestFirst(a: { _id: string; createdAt?: string }, b: { _id: string; createdAt?: string }): number {
  const byCreated = stamp(b.createdAt) - stamp(a.createdAt);
  if (byCreated !== 0) return byCreated;
  return a._id < b._id ? 1 : a._id > b._id ? -1 : 0;
}

/** Earlier day first. */
function byDay(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ── Money notes ─────────────────────────────────────

/** Settled rows shown before "Show all". */
export const SETTLED_PREVIEW = 30;

/** Most recently given first, then most recently written down. */
function newestNoteFirst(a: NoteLike, b: NoteLike): number {
  return byDay(storedDay(b.givenOn), storedDay(a.givenOn)) || newestFirst(a, b);
}

/**
 * Open notes: overdue first (oldest due date first), then the rest with a
 * due date (soonest first), then notes with no due date (newest first).
 *
 * Every overdue note is due before every note that is not, so the first two
 * rules together are simply "earliest due date first".
 */
export function sortOpenNotes<T extends NoteLike>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => {
    const dueA = storedDay(a.dueBy);
    const dueB = storedDay(b.dueBy);
    if (dueA && dueB) return byDay(dueA, dueB) || newestNoteFirst(a, b);
    if (dueA) return -1;
    if (dueB) return 1;
    return newestNoteFirst(a, b);
  });
}

/** Settled notes: most recently settled first. */
export function sortSettledNotes<T extends NoteLike>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => stamp(b.settledAt) - stamp(a.settledAt) || newestFirst(a, b));
}

export type NoteGroups<T> = {
  /** Open notes where the other person owes the viewer. */
  theyOwe: T[];
  /** Open notes where the viewer owes the other person. */
  youOwe: T[];
  settled: T[];
};

/** Splits notes into the screen's three lists, each already in order. */
export function groupNotes<T extends NoteLike>(notes: readonly T[]): NoteGroups<T> {
  const open = notes.filter((n) => !n.settledAt);
  return {
    theyOwe: sortOpenNotes(open.filter((n) => n.direction === "lent")),
    youOwe: sortOpenNotes(open.filter((n) => n.direction === "borrowed")),
    settled: sortSettledNotes(notes.filter((n) => !!n.settledAt)),
  };
}

// ── To-dos ──────────────────────────────────────────

export type TodoSectionId = "overdue" | "today" | "upcoming" | "nodate" | "done";

/** The sections in the order they are shown. Empty ones are skipped. */
export const TODO_SECTIONS: readonly { id: TodoSectionId; label: string }[] = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "nodate", label: "No date" },
  { id: "done", label: "Done" },
];

/** Done rows shown before "Show all". */
export const DONE_PREVIEW = 30;

/**
 * Which section a to-do belongs in. A done to-do is always "done", whatever
 * its date. One due today is "today": it is overdue only from tomorrow.
 */
export function todoSection(todo: TodoLike, today: string): TodoSectionId {
  if (todo.done) return "done";
  const due = storedDay(todo.dueDate);
  if (!due) return "nodate";
  if (due < today) return "overdue";
  if (due === today) return "today";
  return "upcoming";
}

export type TodoGroups<T> = Record<TodoSectionId, T[]>;

/**
 * Splits to-dos into sections, each in order: overdue oldest first, upcoming
 * soonest first, done most recently done first, the rest newest first.
 */
export function groupTodos<T extends TodoLike>(todos: readonly T[], today: string): TodoGroups<T> {
  const groups: TodoGroups<T> = { overdue: [], today: [], upcoming: [], nodate: [], done: [] };
  for (const todo of todos) groups[todoSection(todo, today)].push(todo);

  const byDue = (a: T, b: T) => byDay(storedDay(a.dueDate), storedDay(b.dueDate)) || newestFirst(a, b);
  // Older rows have no doneAt; their last change is the closest thing to it.
  const doneAt = (t: T) => stamp(t.doneAt) || stamp(t.updatedAt);
  groups.overdue.sort(byDue);
  groups.today.sort(newestFirst);
  groups.upcoming.sort(byDue);
  groups.nodate.sort(newestFirst);
  groups.done.sort((a, b) => doneAt(b) - doneAt(a) || newestFirst(a, b));
  return groups;
}
