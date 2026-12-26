"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, Check, EyeOff, Handshake, ListChecks, PartyPopper, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useAuth } from "../../../../lib/authContext";
import { formatMoney } from "../../../../modules/expense-tracker/currencies";
import { cn, formatDay } from "../../../../lib/utils";
import { showAlert, confirmDialog } from "../dialog";
import type { KnownPerson } from "../types";
import { Avatar, EmptyState, RowMenu, Skeleton, SkeletonList, headlineMoney } from "../ui";
import { ActionButton, FormPanel, ListLabel, TabHeader } from "../components/tabs/TabChrome";
import { CollapsibleCard, ShowAllRow } from "../components/notes/CollapsibleCard";
import { DueChips } from "../components/notes/DueChips";
import { SettledNoteRow } from "../components/notes/SettledNoteRow";
import {
  DONE_PREVIEW,
  SETTLED_PREVIEW,
  TODO_SECTIONS,
  dueText,
  groupNotes,
  groupTodos,
  storedDay,
  type TodoSectionId,
} from "../components/notes/organize";

type MoneyNote = {
  _id: string;
  direction: "lent" | "borrowed";
  personName: string;
  amount: number;
  currency: string;
  description: string;
  givenOn: string;
  dueBy: string | null;
  settledAt: string | null;
  overdue: boolean;
  /** Set when the note is linked to a real Splitzy account. */
  linkedUserId?: string | null;
  linkedName?: string | null;
  linkedEmail?: string | null;
  /** Written by someone else about the viewer. The server has already flipped
   *  it: direction is from the viewer's side, personName is the other person. */
  mirrored?: boolean;
  ownerName?: string | null;
  remindedAt?: string | null;
  /** Linked, but the linked person has not accepted it yet. */
  linkPending?: boolean;
  /** Owner's view: the linked person hid (declined) it. */
  hiddenByLinked?: boolean;
  /** Sent by the server; used only to order the lists. */
  createdAt?: string;
};

const REMIND_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type TodoItem = {
  _id: string;
  text: string;
  done: boolean;
  dueDate: string | null;
  // Sent by the server; used only to order the lists.
  doneAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const shortDate = (iso: string) => formatDay(iso, { day: "numeric", month: "short" });

const FIELD =
  "w-full min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none";

export function NotesTab() {
  const { authFetch } = useAuth();
  const [view, setView] = useState<"notes" | "todos">("notes");
  const [notes, setNotes] = useState<MoneyNote[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // note form — editingId set means the form is editing that note
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [direction, setDirection] = useState<"lent" | "borrowed">("lent");
  const [personName, setPersonName] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [givenOn, setGivenOn] = useState(todayLocal());
  const [dueBy, setDueBy] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  // Optional link to a real Splitzy account. originalLinkedEmail remembers what
  // the note had when the edit opened, so clearing it can be sent as null.
  const [linkedEmail, setLinkedEmail] = useState("");
  const [originalLinkedEmail, setOriginalLinkedEmail] = useState("");
  const [people, setPeople] = useState<KnownPerson[]>([]);
  const [linkFocused, setLinkFocused] = useState(false);
  const peopleRequested = useRef(false);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  // todo form
  const [todoText, setTodoText] = useState("");
  // Optional due date on a new to-do; only the editor had one before.
  const [todoDue, setTodoDue] = useState("");
  const [addingTodo, setAddingTodo] = useState(false);
  // inline to-do editor — one row at a time
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [editTodoText, setEditTodoText] = useState("");
  const [editTodoDue, setEditTodoDue] = useState("");
  const [savingTodo, setSavingTodo] = useState(false);
  const todoInputRef = useRef<HTMLInputElement>(null);

  // Settled notes and done to-dos start folded away behind one row each.
  // These last while the tab is open; nothing is stored.
  const [settledOpen, setSettledOpen] = useState(false);
  const [settledAll, setSettledAll] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [doneAll, setDoneAll] = useState(false);
  const [clearingDone, setClearingDone] = useState(false);
  const noteFormRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [nRes, tRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/notes"),
        authFetch("/api/projects/expense-tracker/todos"),
      ]);
      const nData = await nRes.json().catch(() => ({}));
      const tData = await tRes.json().catch(() => ({}));
      setNotes(nData.notes ?? []);
      setTodos(tData.todos ?? []);
    } catch {
      // keep last state
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // People the viewer already shares a group with — fetched once, the first
  // time the note form opens. Suggestions are a convenience, so a failure is
  // silent: the field still takes any address typed by hand.
  useEffect(() => {
    if (!showAdd || peopleRequested.current) return;
    peopleRequested.current = true;
    (async () => {
      try {
        const res = await authFetch("/api/projects/expense-tracker/people");
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          peopleRequested.current = false; // let the next open retry
          return;
        }
        setPeople(Array.isArray(data.people) ? data.people : []);
      } catch {
        peopleRequested.current = false;
      }
    })();
  }, [showAdd, authFetch]);

  // Matching on name and address, capped so the list stays short.
  const linkSuggestions = useMemo(() => {
    const q = linkedEmail.trim().toLowerCase();
    const pool = q
      ? people.filter(
          (p) =>
            p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
        )
      : people;
    return pool.slice(0, 6);
  }, [people, linkedEmail]);

  function resetNoteForm() {
    setEditingId(null);
    setDirection("lent");
    setPersonName("");
    setAmount("");
    setDescription("");
    setGivenOn(todayLocal());
    setDueBy("");
    setLinkedEmail("");
    setOriginalLinkedEmail("");
  }

  // The form sits above the list. Editing a note from far down (a settled
  // row, say) would open it off screen, so bring it into view.
  useEffect(() => {
    if (!showAdd || !editingId) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    noteFormRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [showAdd, editingId]);

  function openEditNote(n: MoneyNote) {
    if (n.mirrored) return; // someone else's note — read-only here
    setLinkedEmail(n.linkedEmail ?? "");
    setOriginalLinkedEmail(n.linkedEmail ?? "");
    setEditingId(n._id);
    setDirection(n.direction);
    setPersonName(n.personName);
    setAmount(String(n.amount));
    setDescription(n.description ?? "");
    setGivenOn(n.givenOn.slice(0, 10));
    setDueBy(n.dueBy ? n.dueBy.slice(0, 10) : "");
    setShowAdd(true);
  }

  async function addNote() {
    if (savingNote) return;
    const amt = parseFloat(amount);
    if (!personName.trim()) {
      return showAlert(direction === "lent" ? "Who did you give the money to?" : "Who did you take the money from?");
    }
    if (!Number.isFinite(amt) || amt <= 0) return showAlert("Enter an amount above zero");
    // linkedEmail: the address when there is one; null only when an edit
    // cleared an existing link; otherwise left out of the body entirely.
    const email = linkedEmail.trim();
    const link: { linkedEmail?: string | null } = email
      ? { linkedEmail: email }
      : editingId && originalLinkedEmail
      ? { linkedEmail: null }
      : {};
    setSavingNote(true);
    try {
      const res = await authFetch(
        editingId
          ? `/api/projects/expense-tracker/notes/${editingId}`
          : "/api/projects/expense-tracker/notes",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            direction,
            personName: personName.trim(),
            amount: amt,
            description: description.trim(),
            givenOn,
            dueBy: dueBy || null,
            ...link,
          }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? `Couldn't save the note (HTTP ${res.status})`);
        return;
      }
      resetNoteForm();
      setShowAdd(false);
      load();
    } catch {
      showAlert("Network error — note not saved.");
    } finally {
      setSavingNote(false);
    }
  }

  async function toggleSettled(n: MoneyNote) {
    if (busyId) return;
    setBusyId(n._id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/notes/${n._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settled: !n.settledAt }),
      });
      if (!res.ok) showAlert("Couldn't update the note");
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteNote(id: string) {
    if (busyId) return;
    if (!await confirmDialog("Delete this money note?")) return;
    setBusyId(id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/notes/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) showAlert("Couldn't delete the note");
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  async function remindNote(n: MoneyNote) {
    if (busyId || remindingId) return;
    setRemindingId(n._id);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/notes/${n._id}/remind`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't send the reminder (HTTP ${res.status})`);
        return;
      }
      showAlert(`We've given ${n.personName} a gentle nudge.`, "Reminder sent");
      await load();
    } catch {
      showAlert("Network error — reminder not sent.");
    } finally {
      setRemindingId(null);
    }
  }

  // Mirrored notes belong to whoever wrote them — the viewer can only take
  // one off their own list.
  async function hideNote(n: MoneyNote) {
    if (busyId) return;
    const owner = n.ownerName || n.personName;
    const pending = n.linkPending === true;
    if (
      !(await confirmDialog(
        pending
          ? `It won't count in your balances and leaves your list. ${owner} will see that you declined.`
          : `It disappears from your list. ${owner} keeps their copy.`,
        pending
          ? { title: "Decline this note?", confirmText: "Decline" }
          : { title: "Hide this note?", confirmText: "Hide" }
      ))
    )
      return;
    setBusyId(n._id);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/notes/${n._id}/hide`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't hide the note (HTTP ${res.status})`);
        return;
      }
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  // A note someone linked to you counts in your balances only once you say
  // it is right.
  async function acceptNote(n: MoneyNote) {
    if (busyId) return;
    setBusyId(n._id);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/notes/${n._id}/accept`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't accept the note (HTTP ${res.status})`);
        return;
      }
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  function openEditTodo(t: TodoItem) {
    setEditingTodoId(t._id);
    setEditTodoText(t.text);
    setEditTodoDue(t.dueDate ? t.dueDate.slice(0, 10) : "");
  }

  function cancelEditTodo() {
    setEditingTodoId(null);
    setEditTodoText("");
    setEditTodoDue("");
  }

  async function saveTodo() {
    if (!editingTodoId || savingTodo) return;
    const text = editTodoText.trim();
    if (!text) return; // an empty to-do is not a to-do
    setSavingTodo(true);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/todos/${editingTodoId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, dueDate: editTodoDue || null }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error ?? `Couldn't save the to-do (HTTP ${res.status})`);
        return;
      }
      cancelEditTodo();
      await load();
    } catch {
      showAlert("Network error — to-do not saved.");
    } finally {
      setSavingTodo(false);
    }
  }

  async function addTodo() {
    if (addingTodo) return;
    const text = todoText.trim();
    if (!text) return;
    setAddingTodo(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, dueDate: todoDue || null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert(data.error ?? "Failed to add");
        return;
      }
      setTodoText("");
      setTodoDue("");
      load();
    } catch {
      showAlert("Network error — to-do not added.");
    } finally {
      setAddingTodo(false);
    }
  }

  async function toggleTodo(t: TodoItem) {
    if (busyId) return;
    setBusyId(t._id);
    try {
      await authFetch(`/api/projects/expense-tracker/todos/${t._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: !t.done }),
      });
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteTodo(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      await authFetch(`/api/projects/expense-tracker/todos/${id}`, {
        method: "DELETE",
      });
      await load();
    } catch {
      showAlert("Network error.");
    } finally {
      setBusyId(null);
    }
  }

  // One by one with the same call a single delete uses, so a failure half
  // way leaves the rest in place and can be reported.
  async function clearDone() {
    if (clearingDone || busyId) return;
    const done = todos.filter((t) => t.done);
    if (done.length === 0) return;
    const ok = await confirmDialog(
      done.length === 1
        ? "This deletes 1 done to-do. You can't undo it."
        : `This deletes ${done.length} done to-dos. You can't undo it.`,
      { title: "Clear done to-dos?", confirmText: "Clear", destructive: true }
    );
    if (!ok) return;
    setClearingDone(true);
    if (editingTodoId && done.some((t) => t._id === editingTodoId)) cancelEditTodo();
    let failed = 0;
    for (const t of done) {
      try {
        const res = await authFetch(`/api/projects/expense-tracker/todos/${t._id}`, {
          method: "DELETE",
        });
        // 404: already deleted somewhere else, which is where it was headed.
        if (!res.ok && res.status !== 404) failed += 1;
      } catch {
        failed += 1;
      }
    }
    await load();
    setClearingDone(false);
    if (failed === done.length) {
      showAlert(
        "None of the done to-dos were deleted. Check your connection and try again.",
        "Couldn't clear them"
      );
    } else if (failed > 0) {
      showAlert(
        `${failed} of ${done.length} done to-dos couldn't be deleted. Try again.`,
        "Some are still here"
      );
    }
  }

  const openNotes = notes.filter((n) => !n.settledAt);
  // They owe you / You owe / Settled, each already in order.
  const noteGroups = useMemo(() => groupNotes(notes), [notes]);
  // Notes are recorded in whatever currency the money changed hands in, and
  // there is no conversion here — adding them into one number and labelling
  // it with the first note's currency invented a figure. Total per currency
  // instead; single-currency users see exactly what they saw before.
  const totalsByCurrency = (direction: "lent" | "borrowed") => {
    const by = new Map<string, number>();
    for (const n of openNotes) {
      if (n.direction !== direction) continue;
      const c = n.currency || "INR";
      by.set(c, (by.get(c) ?? 0) + n.amount);
    }
    return [...by.entries()].sort((a, b) => b[1] - a[1]);
  };
  const openTodoCount = todos.filter((t) => !t.done).length;
  const today = todayLocal();
  const todoGroups = useMemo(() => groupTodos(todos, today), [todos, today]);
  const settledShown = settledAll ? noteGroups.settled : noteGroups.settled.slice(0, SETTLED_PREVIEW);
  const doneShown = doneAll ? todoGroups.done : todoGroups.done.slice(0, DONE_PREVIEW);
  const outstandingLent = totalsByCurrency("lent");
  const outstandingBorrowed = totalsByCurrency("borrowed");

  function openNewNote() {
    // Always open a blank form — reusing a half-finished edit here would
    // silently PATCH the wrong note.
    resetNoteForm();
    setShowAdd(true);
  }

  if (loading) {
    return (
      <div role="status" aria-label="Loading notes" className="flex flex-col gap-6">
        <Skeleton className="h-12 w-full max-w-xs rounded-2xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-64" />
        </div>
        <SkeletonList rows={3} label="Loading notes" />
      </div>
    );
  }

  const renderNote = (n: MoneyNote) => (
    <NoteRow
      key={n._id}
      n={n}
      busy={busyId === n._id}
      reminding={remindingId === n._id}
      onSettle={() => toggleSettled(n)}
      onEdit={() => openEditNote(n)}
      onDelete={() => deleteNote(n._id)}
      onRemind={() => remindNote(n)}
      onHide={() => hideNote(n)}
      onAccept={() => acceptNote(n)}
    />
  );

  // One to-do row; `section` is the list it sits in. Swaps to the inline
  // editor while that row is being edited.
  const renderTodo = (t: TodoItem, section: TodoSectionId) => {
    const overdue = section === "overdue";
    const due = storedDay(t.dueDate);
    // The Today heading already says when; every other row names its day.
    const dueLine = due && section !== "today" ? dueText(due, today) : "";
    // Being deleted by "Clear done": leave it alone until that finishes.
    const clearing = clearingDone && t.done;

    if (editingTodoId === t._id) {
      return (
        <li
          key={t._id}
          className="flex flex-col gap-2 bg-brand-500/10 px-3 py-2.5"
          onKeyDown={(e) => {
            // Enter saves from the fields only — on Cancel / Clear it must
            // stay that button's own click.
            if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
              e.preventDefault();
              saveTodo();
            }
            if (e.key === "Escape") cancelEditTodo();
          }}
        >
          <input
            autoFocus
            value={editTodoText}
            onChange={(e) => setEditTodoText(e.target.value)}
            maxLength={300}
            aria-label="To-do text"
            className={FIELD}
          />
          <div className="flex flex-wrap items-end justify-between gap-2">
            <label className="text-xs text-zinc-400">
              Due date (optional)
              <span className="mt-1 flex items-center gap-2">
                <input
                  type="date"
                  value={editTodoDue}
                  onChange={(e) => setEditTodoDue(e.target.value)}
                  className={cn(FIELD, "w-auto")}
                />
                {editTodoDue && (
                  <button
                    type="button"
                    onClick={() => setEditTodoDue("")}
                    className="min-h-[44px] rounded-lg px-2 text-xs font-medium text-zinc-400 hover:text-zinc-200"
                  >
                    Clear
                  </button>
                )}
              </span>
            </label>
            <div className="flex items-center gap-2">
              <ActionButton
                variant="glass"
                onClick={cancelEditTodo}
                disabled={savingTodo}
                className="px-3 text-xs"
              >
                Cancel
              </ActionButton>
              <ActionButton
                onClick={saveTodo}
                disabled={savingTodo || !editTodoText.trim()}
                className="px-4 text-xs"
              >
                {savingTodo ? "Saving…" : "Save"}
              </ActionButton>
            </div>
          </div>
        </li>
      );
    }

    return (
      <li
        key={t._id}
        className={cn(
          "flex items-center gap-1 py-1 pl-1 pr-1 transition-opacity",
          clearing ? "opacity-40" : t.done && "opacity-60"
        )}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={t.done}
          aria-label={t.done ? `Mark "${t.text}" as not done` : `Mark "${t.text}" as done`}
          onClick={() => toggleTodo(t)}
          disabled={busyId !== null || clearing}
          className="group inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl disabled:opacity-60"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full border transition-colors",
              t.done ? "text-[#04050b]" : "text-transparent group-hover:text-zinc-500"
            )}
            style={
              t.done
                ? { background: "#5cf2b5", borderColor: "#5cf2b5" }
                : { borderColor: "rgba(255,255,255,0.28)" }
            }
          >
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        </button>
        <span className="min-w-0 flex-1 py-2">
          <span
            className={cn("block text-sm", t.done ? "text-zinc-500 line-through" : "text-zinc-100")}
          >
            {t.text}
          </span>
          {dueLine && (
            <span
              className={cn(
                "mt-0.5 block text-[11px]",
                overdue ? "font-medium text-[#ff8fab]" : "text-zinc-400"
              )}
            >
              {dueLine}
            </span>
          )}
        </span>
        <RowMenu
          label={`Actions for "${t.text}"`}
          title={t.text}
          items={[
            {
              label: "Edit",
              icon: <Pencil />,
              disabled: busyId !== null || savingTodo || clearing,
              onSelect: () => openEditTodo(t),
            },
            {
              label: "Delete",
              icon: <Trash2 />,
              destructive: true,
              disabled: busyId !== null || clearing,
              onSelect: () => deleteTodo(t._id),
            },
          ]}
        />
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Section switcher */}
      <div role="group" aria-label="Show" className="glass flex w-full max-w-xs gap-1 rounded-2xl p-1">
        {(
          [
            ["notes", "Money notes"],
            ["todos", "To-dos"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={cn(
              "min-h-[44px] flex-1 rounded-xl text-sm font-semibold transition-colors",
              view === v ? "glass-active text-white" : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            {label}
            {v === "todos" && openTodoCount > 0 && (
              <span className="ml-1.5 rounded-full bg-white/[0.12] px-1.5 py-0.5 text-[10px] tabular-nums">
                {openTodoCount}
                <span className="sr-only"> open</span>
              </span>
            )}
          </button>
        ))}
      </div>

      {view === "notes" && (
      <>
      {/* ── Money notes ── */}
      <TabHeader
        title="Money notes"
        subtitle="Lent a friend ₹500 or borrowed for a ticket? Note it so nobody forgets."
        actions={
          <ActionButton
            onClick={() => {
              if (showAdd) { setShowAdd(false); setEditingId(null); }
              else openNewNote();
            }}
            aria-expanded={showAdd}
          >
            {showAdd ? "Close" : <><span aria-hidden="true">+</span> New note</>}
          </ActionButton>
        }
      />

      {(outstandingLent.length > 0 || outstandingBorrowed.length > 0) && (
        <div className="flex flex-wrap gap-3">
          {outstandingLent.length > 0 && (
            <div
              className="glass min-w-[150px] flex-1 rounded-2xl px-4 py-3"
              style={{ borderColor: "rgba(92, 242, 181, 0.35)" }}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Owed to you
              </div>
              <div
                className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-[#5cf2b5]"
                title={outstandingLent.map(([c, v]) => formatMoney(v, c)).join(" + ")}
              >
                {outstandingLent.map(([c, v]) => headlineMoney(v, c)).join(" + ")}
              </div>
            </div>
          )}
          {outstandingBorrowed.length > 0 && (
            <div
              className="glass min-w-[150px] flex-1 rounded-2xl px-4 py-3"
              style={{ borderColor: "rgba(255, 107, 138, 0.35)" }}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                You owe
              </div>
              <div
                className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-[#ff8fab]"
                title={outstandingBorrowed.map(([c, v]) => formatMoney(v, c)).join(" + ")}
              >
                {outstandingBorrowed.map(([c, v]) => headlineMoney(v, c)).join(" + ")}
              </div>
            </div>
          )}
        </div>
      )}

      {showAdd && (
        <div ref={noteFormRef} className="scroll-mt-20">
        <FormPanel
          title={editingId ? "Edit money note" : "New money note"}
          onClose={() => { setShowAdd(false); setEditingId(null); }}
        >
          <div role="radiogroup" aria-label="Which way the money went" className="mb-3 flex gap-1 rounded-xl bg-black/20 p-1">
            {(
              [
                ["lent", "I gave money"],
                ["borrowed", "I took money"],
              ] as const
            ).map(([d, label]) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={direction === d}
                onClick={() => setDirection(d)}
                className={cn(
                  "min-h-[44px] flex-1 rounded-lg text-sm font-medium transition-colors",
                  direction === d ? "glass-active text-white" : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={personName}
              onChange={(e) => setPersonName(e.target.value)}
              placeholder={direction === "lent" ? "Given to (name)" : "Taken from (name)"}
              aria-label={direction === "lent" ? "Given to" : "Taken from"}
              className={FIELD}
            />
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount"
              aria-label="Amount"
              className={FIELD}
            />
            <div className="sm:col-span-2">
              <label htmlFor="note-linked-email" className="text-xs text-zinc-400">
                Link to a Splitzy user (optional)
              </label>
              <input
                id="note-linked-email"
                type="email"
                autoComplete="off"
                value={linkedEmail}
                onChange={(e) => setLinkedEmail(e.target.value)}
                placeholder="their@email.com"
                onFocus={() => setLinkFocused(true)}
                // Delayed so a click on a suggestion registers before the list
                // unmounts — otherwise blur removes it mid-click.
                onBlur={() => setTimeout(() => setLinkFocused(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && linkFocused && linkSuggestions.length > 0) {
                    e.stopPropagation();
                    setLinkFocused(false);
                  }
                }}
                className={cn(FIELD, "mt-1")}
              />
              {/* Suggestions narrow as you type, so the field still accepts an
                  address nobody in your groups has. */}
              {linkFocused && linkSuggestions.length > 0 && (
                <div className="mt-1 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/95">
                  {linkSuggestions.map((p, i) => (
                    <button
                      key={p.userId}
                      type="button"
                      onClick={() => {
                        setLinkedEmail(p.email);
                        if (!personName.trim()) setPersonName(p.name);
                        setLinkFocused(false);
                      }}
                      className={cn(
                        "flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-brand-500/10",
                        i > 0 && "border-t border-zinc-800/60"
                      )}
                    >
                      <Avatar name={p.name} id={p.userId} size="sm" decorative />
                      <span className="min-w-0">
                        <span className="block text-sm text-zinc-200">{p.name}</span>
                        <span className="block truncate text-[11px] text-zinc-400">
                          {p.email}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1 text-[11px] text-zinc-400">
                They&apos;ll see it in their own list, and you can send a reminder.
              </p>
            </div>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What for? (e.g. concert tickets)"
              aria-label="What for"
              className={cn(FIELD, "sm:col-span-2")}
            />
            <label className="text-xs text-zinc-400">
              Given on
              <input
                type="date"
                value={givenOn}
                onChange={(e) => setGivenOn(e.target.value)}
                className={cn(FIELD, "mt-1")}
              />
            </label>
            <label className="text-xs text-zinc-400">
              Promised return by (optional)
              <input
                type="date"
                value={dueBy}
                onChange={(e) => setDueBy(e.target.value)}
                className={cn(FIELD, "mt-1")}
              />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <ActionButton
              variant="glass"
              onClick={() => { setShowAdd(false); setEditingId(null); }}
            >
              Cancel
            </ActionButton>
            <ActionButton onClick={addNote} disabled={savingNote}>
              {savingNote ? "Saving…" : "Save note"}
            </ActionButton>
          </div>
        </FormPanel>
        </div>
      )}

      {notes.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<Handshake />}
            title="No money notes yet"
            text="Keep a friendly record of money you've lent or borrowed — and nudge them when it's due."
            action={showAdd ? undefined : { label: "Add a money note", onClick: openNewNote }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {noteGroups.theyOwe.length > 0 && (
            <section className="flex flex-col gap-2">
              <ListLabel>They owe you · {noteGroups.theyOwe.length}</ListLabel>
              {noteGroups.theyOwe.map(renderNote)}
            </section>
          )}
          {noteGroups.youOwe.length > 0 && (
            <section className="flex flex-col gap-2">
              <ListLabel>You owe · {noteGroups.youOwe.length}</ListLabel>
              {noteGroups.youOwe.map(renderNote)}
            </section>
          )}
          {openNotes.length === 0 && (
            <div className="glass rounded-2xl">
              <EmptyState
                compact
                icon={<PartyPopper />}
                title="All square"
                text="Nobody owes anybody right now."
                action={showAdd ? undefined : { label: "Add a note", onClick: openNewNote }}
              />
            </div>
          )}
          {noteGroups.settled.length > 0 && (
            <CollapsibleCard
              label="Settled"
              count={noteGroups.settled.length}
              open={settledOpen}
              onToggle={() => setSettledOpen((v) => !v)}
            >
              <ul className="divide-y divide-white/[0.06]">
                {settledShown.map((n) => (
                  <SettledNoteRow
                    key={n._id}
                    note={n}
                    busy={busyId === n._id}
                    onOpen={n.mirrored ? undefined : () => openEditNote(n)}
                    menu={
                      <RowMenu
                        label={`More actions for the settled note with ${n.personName}`}
                        title={n.personName}
                        items={
                          n.mirrored
                            ? // Someone else's note: all you can do is take it off your list.
                              [
                                {
                                  label: n.linkPending ? "Decline note" : "Hide note",
                                  icon: <EyeOff />,
                                  destructive: true,
                                  disabled: busyId !== null,
                                  onSelect: () => hideNote(n),
                                },
                              ]
                            : [
                                {
                                  label: "Edit note",
                                  icon: <Pencil />,
                                  disabled: busyId !== null,
                                  onSelect: () => openEditNote(n),
                                },
                                {
                                  label: "Reopen",
                                  icon: <RotateCcw />,
                                  disabled: busyId !== null,
                                  onSelect: () => toggleSettled(n),
                                },
                                {
                                  label: "Delete note",
                                  icon: <Trash2 />,
                                  destructive: true,
                                  disabled: busyId !== null,
                                  onSelect: () => deleteNote(n._id),
                                },
                              ]
                        }
                      />
                    }
                  />
                ))}
              </ul>
              {noteGroups.settled.length > settledShown.length && (
                <ShowAllRow count={noteGroups.settled.length} onClick={() => setSettledAll(true)} />
              )}
            </CollapsibleCard>
          )}
        </div>
      )}

      </>
      )}

      {view === "todos" && (
      <>
      {/* ── To-dos ── */}
      <TabHeader
        title="To-do list"
        subtitle={
          openTodoCount > 0
            ? `${openTodoCount} money ${openTodoCount === 1 ? "chore" : "chores"} left — bills to pay, people to remind.`
            : "Money chores — bills to pay, people to remind."
        }
      />

      <form
        className="glass flex flex-col gap-2 rounded-2xl p-2"
        onSubmit={(e) => {
          e.preventDefault();
          addTodo();
        }}
      >
        <div className="flex gap-2">
          <input
            ref={todoInputRef}
            value={todoText}
            onChange={(e) => setTodoText(e.target.value)}
            placeholder="e.g. Remind Rahul about the ₹2,000"
            aria-label="New to-do"
            className={cn(FIELD, "min-w-0 flex-1")}
          />
          <ActionButton type="submit" disabled={addingTodo || !todoText.trim()}>
            {addingTodo ? "Adding…" : "Add"}
          </ActionButton>
        </div>
        <DueChips value={todoDue} today={today} onChange={setTodoDue} />
      </form>

      {todos.length === 0 ? (
        <div className="glass rounded-[28px]">
          <EmptyState
            icon={<ListChecks />}
            title="All clear"
            text="Nothing on your list. Jot down a bill to pay or someone to remind, and tick it off when it's done."
            action={{ label: "Add a to-do", onClick: () => todoInputRef.current?.focus() }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {openTodoCount === 0 && (
            <div className="glass rounded-2xl">
              <EmptyState
                compact
                icon={<PartyPopper />}
                title="All done"
                text="Nothing left on your list."
              />
            </div>
          )}
          {TODO_SECTIONS.map((section) => {
            // Done is the folded card below.
            if (section.id === "done") return null;
            const items = todoGroups[section.id];
            if (items.length === 0) return null;
            const warn = section.id === "overdue";
            return (
              <section key={section.id} className="flex flex-col gap-2">
                <ListLabel>
                  <span className={warn ? "text-[#ff9fb4]" : undefined}>
                    {section.label} · {items.length}
                  </span>
                </ListLabel>
                <ul
                  className="glass divide-y divide-white/[0.06] overflow-hidden rounded-2xl"
                  style={warn ? { borderColor: "rgba(255, 107, 138, 0.45)" } : undefined}
                >
                  {items.map((t) => renderTodo(t, section.id))}
                </ul>
              </section>
            );
          })}
          {todoGroups.done.length > 0 && (
            <CollapsibleCard
              label="Done"
              count={todoGroups.done.length}
              open={doneOpen}
              onToggle={() => setDoneOpen((v) => !v)}
              action={
                <button
                  type="button"
                  onClick={clearDone}
                  disabled={clearingDone || busyId !== null}
                  aria-label="Clear done to-dos"
                  className="min-h-[44px] rounded-xl px-2.5 text-xs font-medium text-brand-300 transition-colors hover:bg-white/[0.05] hover:text-brand-200 disabled:opacity-50"
                >
                  {clearingDone ? "Clearing…" : "Clear done"}
                </button>
              }
            >
              <ul className="divide-y divide-white/[0.06]">
                {doneShown.map((t) => renderTodo(t, "done"))}
              </ul>
              {todoGroups.done.length > doneShown.length && (
                <ShowAllRow count={todoGroups.done.length} onClick={() => setDoneAll(true)} />
              )}
            </CollapsibleCard>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}

function NoteRow({
  n,
  busy,
  reminding,
  onSettle,
  onEdit,
  onDelete,
  onRemind,
  onHide,
  onAccept,
}: {
  n: MoneyNote;
  busy: boolean;
  reminding: boolean;
  onSettle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemind: () => void;
  onHide: () => void;
  onAccept: () => void;
}) {
  const lent = n.direction === "lent";
  const mirrored = n.mirrored === true;
  const pending = n.linkPending === true;
  // Only your own open loans to a real account that has accepted the note.
  const canRemind =
    !mirrored && lent && !n.settledAt && !!n.linkedUserId && !pending;
  const remindedRecently =
    !!n.remindedAt &&
    Date.now() - new Date(n.remindedAt).getTime() < REMIND_COOLDOWN_MS;
  return (
    <div
      className={cn("glass rounded-2xl py-3 pl-4 pr-2", n.settledAt && "opacity-70")}
      style={
        !n.settledAt && n.overdue ? { borderColor: "rgba(255, 107, 138, 0.45)" } : undefined
      }
    >
      {/* Phones: the buttons get their own line under the details. Side by
          side they squeezed the details into a one-word-wide column. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-start gap-3 sm:flex-1">
          <Avatar
            name={n.personName}
            id={n.linkedUserId ?? undefined}
            size="md"
            decorative
            className="mt-0.5"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-zinc-100">{n.personName}</span>
              {!mirrored && n.linkedUserId && (
                <span
                  title={n.linkedEmail ?? undefined}
                  className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-300"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-2.5 w-2.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
                    <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
                  </svg>
                  on Splitzy
                </span>
              )}
              {!mirrored && n.linkedUserId && pending && (
                <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                  {n.hiddenByLinked
                    ? `${n.linkedName ?? "They"} declined`
                    : `Waiting for ${n.linkedName ?? "them"} to accept`}
                </span>
              )}
              {mirrored && (
                <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
                  Added by {n.ownerName || n.personName}
                </span>
              )}
              <span className={cn("font-medium", lent ? "text-[#5cf2b5]" : "text-[#ff8fab]")}>
                {lent ? "owes you" : "you owe"} {formatMoney(n.amount, n.currency)}
              </span>
              {n.overdue && (
                <span className="rounded-full bg-[#ff6b8a]/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#ff9fb4]">
                  overdue
                </span>
              )}
              {n.settledAt && (
                <span className="rounded-full bg-[#5cf2b5]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#5cf2b5]">
                  settled {shortDate(n.settledAt)}
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              {n.description && <>{n.description} · </>}
              given {shortDate(n.givenOn)}
              {n.dueBy && <> · promised by {shortDate(n.dueBy)}</>}
            </div>
          </div>
        </div>
        {mirrored ? (
          // Someone else's note about you: nothing here can change it. A new
          // one waits for you to accept it (then it counts in your balances)
          // or decline it (it leaves your list); an accepted one can be hidden.
          <div className="flex shrink-0 items-center justify-end gap-2">
            {pending && !n.settledAt && (
              <button
                type="button"
                onClick={onAccept}
                disabled={busy}
                className="min-h-[44px] rounded-xl bg-[#5cf2b5]/15 px-3 text-xs font-semibold text-[#5cf2b5] transition-colors hover:bg-[#5cf2b5]/25 disabled:opacity-50"
              >
                {busy ? "…" : "Accept"}
              </button>
            )}
            <button
              type="button"
              onClick={onHide}
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-white/[0.05] px-3 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-zinc-100 disabled:opacity-50"
            >
              {busy ? "…" : pending ? "Decline" : "Hide"}
            </button>
          </div>
        ) : (
          <div className="ml-auto flex items-center justify-end gap-1.5 sm:shrink-0">
            {canRemind && (
              <button
                type="button"
                onClick={onRemind}
                disabled={busy || reminding || remindedRecently}
                title={remindedRecently ? "Already reminded in the last 24 hours" : undefined}
                className={cn(
                  "inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-amber-400/15 px-3 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/25 disabled:opacity-50",
                  remindedRecently && "cursor-not-allowed"
                )}
              >
                {reminding ? (
                  "…"
                ) : remindedRecently ? (
                  <>
                    Reminded <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    <Bell aria-hidden="true" className="h-3.5 w-3.5" /> Remind
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onSettle}
              disabled={busy}
              className={cn(
                "min-h-[44px] rounded-xl px-3 text-xs font-semibold transition-colors disabled:opacity-50",
                n.settledAt
                  ? "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.09] hover:text-zinc-100"
                  : "bg-[#5cf2b5]/15 text-[#5cf2b5] hover:bg-[#5cf2b5]/25"
              )}
            >
              {busy ? "…" : n.settledAt ? "Reopen" : lent ? "Mark returned" : "Mark repaid"}
            </button>
            <RowMenu
              label={`More actions for the note with ${n.personName}`}
              title={n.personName}
              items={[
                { label: "Edit note", icon: <Pencil />, disabled: busy, onSelect: onEdit },
                {
                  label: "Delete note",
                  icon: <Trash2 />,
                  destructive: true,
                  disabled: busy,
                  onSelect: onDelete,
                },
              ]}
            />
          </div>
        )}
      </div>
    </div>
  );
}
