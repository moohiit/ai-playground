import { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { formatDay, localISODate } from "../../../lib/dates";
import { formatMoney, parseAmount } from "../../../lib/currency";
import {
  AppBackground,
  GradientButton,
  Input,
  KeyboardAwareScreen,
} from "../../../components/ui";
import type { KnownPerson, MoneyNote } from "../../../lib/types";
import { headlineMoney } from "../../../lib/format";
import { haptic } from "../../../lib/haptics";
import { showActions } from "../../../lib/actions";
import { theme, useTheme } from "../../../lib/theme";
import { Bell, CalendarDays, Check, CircleCheckBig, Handshake, PartyPopper, Plus } from "../../../lib/icons";
import { Glass, GlassSegmented } from "../../../components/glass";
import { Avatar } from "../../../components/Avatar";
import { celebrate } from "../../../components/Celebrate";
import { EmptyState } from "../../../components/EmptyState";
import { SkeletonList } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import {
  ClearLink,
  FIELD_CLASS,
  PickerField,
  SheetField,
  SheetFrame,
} from "../../../components/screens/SheetFrame";
import { Tap } from "../../../components/Tap";
import { CollapsibleCard, SectionHeading, ShowAllRow } from "../../../components/notes/CollapsibleCard";
import { DueChips } from "../../../components/notes/DueChips";
import { SettledNoteRow } from "../../../components/notes/SettledNoteRow";
import {
  DONE_PREVIEW,
  SETTLED_PREVIEW,
  TODO_SECTIONS,
  dueText,
  groupNotes,
  groupTodos,
  storedDay,
  type TodoSectionId,
} from "../../../components/notes/organize";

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

const shortDate = (iso: string) => formatDay(iso, { day: "numeric", month: "short" });

const DAY_MS = 24 * 60 * 60 * 1000;
// The server refuses a second nudge inside 24h; mirror that so the button
// reads "Reminded" instead of failing on press.
const remindedRecently = (n: MoneyNote) => {
  if (!n.remindedAt) return false;
  const at = Date.parse(n.remindedAt);
  return !Number.isNaN(at) && Date.now() - at < DAY_MS;
};

export default function NotesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { authFetch } = useAuth();
  const [view, setView] = useState<"notes" | "todos">("notes");
  const [notes, setNotes] = useState<MoneyNote[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // add/edit-note sheet — editingId set means the sheet is editing that note
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [direction, setDirection] = useState<"lent" | "borrowed">("lent");
  const [personName, setPersonName] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [givenOn, setGivenOn] = useState(localISODate(new Date()));
  const [dueBy, setDueBy] = useState("");
  const [picker, setPicker] = useState<"given" | "due" | null>(null);
  const [saving, setSaving] = useState(false);
  // Optional link to a Splitzy account. `linkedBefore` is what the note had
  // when the editor opened, so clearing the field can be sent as null.
  const [linkedEmail, setLinkedEmail] = useState("");
  const [linkedBefore, setLinkedBefore] = useState("");
  const [linkFocused, setLinkFocused] = useState(false);
  const [people, setPeople] = useState<KnownPerson[]>([]);
  const peopleRequested = useRef(false);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  // todo input
  const [todoText, setTodoText] = useState("");
  // Optional due date on a new to-do; only the editor had one before.
  const [todoDue, setTodoDue] = useState("");
  const [newTodoPicker, setNewTodoPicker] = useState(false);
  const [addingTodo, setAddingTodo] = useState(false);
  // inline to-do editor — one row at a time
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [editTodoText, setEditTodoText] = useState("");
  const [editTodoDue, setEditTodoDue] = useState("");
  const [todoPicker, setTodoPicker] = useState(false);
  const [savingTodo, setSavingTodo] = useState(false);

  // Settled notes and done to-dos start folded away behind one row each.
  // These last while the screen is open; nothing is stored.
  const [settledOpen, setSettledOpen] = useState(false);
  const [settledAll, setSettledAll] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [doneAll, setDoneAll] = useState(false);
  const [clearingDone, setClearingDone] = useState(false);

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
    }
  }, [authFetch]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load().finally(() => setLoading(false));
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  function resetForm() {
    setEditingId(null);
    setDirection("lent");
    setPersonName("");
    setAmount("");
    setDescription("");
    setGivenOn(localISODate(new Date()));
    setDueBy("");
    setLinkedEmail("");
    setLinkedBefore("");
    setLinkFocused(false);
  }

  // Suggestions for the link field. Fetched the first time the sheet opens;
  // a failure just means no suggestions, and the next open tries again.
  async function loadPeople() {
    if (peopleRequested.current) return;
    peopleRequested.current = true;
    try {
      const res = await authFetch("/api/projects/expense-tracker/people");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        peopleRequested.current = false;
        return;
      }
      setPeople(Array.isArray(data.people) ? data.people : []);
    } catch {
      peopleRequested.current = false;
    }
  }

  function openAdd() {
    resetForm();
    setShowAdd(true);
    loadPeople();
  }

  function openEdit(n: MoneyNote) {
    // Someone else's note about you — theirs to change, not yours.
    if (n.mirrored) return;
    const linked = n.linkedEmail ?? "";
    setLinkedEmail(linked);
    setLinkedBefore(linked);
    setLinkFocused(false);
    loadPeople();
    setEditingId(n._id);
    setDirection(n.direction);
    setPersonName(n.personName);
    setAmount(String(n.amount));
    setDescription(n.description ?? "");
    setGivenOn(n.givenOn.slice(0, 10));
    setDueBy(n.dueBy ? n.dueBy.slice(0, 10) : "");
    setShowAdd(true);
  }

  async function saveNote() {
    if (saving) return;
    const amt = parseAmount(amount);
    if (!personName.trim()) return showAlert("Who was the money given to?");
    if (!amt || amt <= 0) return showAlert("Enter a valid amount");
    const email = linkedEmail.trim();
    const body: Record<string, unknown> = {
      direction,
      personName: personName.trim(),
      amount: amt,
      description: description.trim(),
      givenOn,
      dueBy: dueBy || null,
    };
    if (!editingId) {
      if (email) body.linkedEmail = email;
    } else if (email.toLowerCase() !== linkedBefore.trim().toLowerCase()) {
      // PATCH: only when the link actually changed; null unlinks.
      body.linkedEmail = email || null;
    }
    setSaving(true);
    try {
      const res = await authFetch(
        editingId
          ? `/api/projects/expense-tracker/notes/${editingId}`
          : "/api/projects/expense-tracker/notes",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(
          "Error",
          data.error ?? `Couldn't save the note (HTTP ${res.status})`
        );
        return;
      }
      haptic.success();
      resetForm();
      setShowAdd(false);
      load();
    } catch {
      showAlert("Error", "Network error — note not saved.");
    } finally {
      setSaving(false);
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
      if (!res.ok) showAlert("Error", "Couldn't update the note");
      else if (!n.settledAt) {
        celebrate({
          kind: "glow",
          message:
            n.direction === "lent"
              ? `${n.personName} paid you back`
              : `Paid back ${n.personName}. Debt cleared!`,
        });
      }
      await load();
    } catch {
      showAlert("Error", "Network error.");
    } finally {
      setBusyId(null);
    }
  }

  function confirmDeleteNote(n: MoneyNote) {
    showAlert("Delete note", `Delete the note for ${n.personName}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(
              `/api/projects/expense-tracker/notes/${n._id}`,
              { method: "DELETE" }
            );
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the note.");
          }
        },
      },
    ]);
  }

  async function remindNote(n: MoneyNote) {
    if (remindingId) return;
    setRemindingId(n._id);
    try {
      const res = await authFetch(
        `/api/projects/expense-tracker/notes/${n._id}/remind`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(
          "Error",
          data.error ?? `Couldn't send the reminder (HTTP ${res.status})`
        );
        return;
      }
      haptic.success();
      showAlert("Reminder sent", `${n.personName} has been nudged.`);
      await load();
    } catch {
      showAlert("Error", "Network error — reminder not sent.");
    } finally {
      setRemindingId(null);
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
        showAlert("Error", data.error ?? `Couldn't accept the note (HTTP ${res.status})`);
        return;
      }
      await load();
    } catch {
      showAlert("Error", "Network error — note not accepted.");
    } finally {
      setBusyId(null);
    }
  }

  function confirmHideNote(n: MoneyNote) {
    const owner = n.ownerName || n.personName;
    const pending = n.linkPending === true;
    showAlert(
      pending ? "Decline this note?" : "Hide this note?",
      pending
        ? `It won't count in your balances and leaves your list. ${owner} will see that you declined.`
        : `It disappears from your list. ${owner} keeps their copy.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: pending ? "Decline" : "Hide",
          style: "destructive",
          onPress: async () => {
            setBusyId(n._id);
            try {
              const res = await authFetch(
                `/api/projects/expense-tracker/notes/${n._id}/hide`,
                { method: "POST" }
              );
              const data = await res.json().catch(() => ({}));
              if (!res.ok) {
                showAlert(
                  "Error",
                  data.error ?? `Couldn't hide the note (HTTP ${res.status})`
                );
                return;
              }
              await load();
            } catch {
              showAlert("Error", "Network error — note not hidden.");
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  }

  function startEditTodo(t: TodoItem) {
    setEditingTodoId(t._id);
    setEditTodoText(t.text);
    setEditTodoDue(t.dueDate ? t.dueDate.slice(0, 10) : "");
    setTodoPicker(false);
  }

  function cancelEditTodo() {
    setEditingTodoId(null);
    setTodoPicker(false);
  }

  async function saveTodoEdit() {
    if (savingTodo || !editingTodoId) return;
    const text = editTodoText.trim();
    if (!text) return;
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
        showAlert(
          "Error",
          data.error ?? `Couldn't save the to-do (HTTP ${res.status})`
        );
        return;
      }
      setEditingTodoId(null);
      setTodoPicker(false);
      await load();
    } catch {
      showAlert("Error", "Network error — to-do not saved.");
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
        showAlert("Error", data.error ?? "Failed to add");
        return;
      }
      haptic.success();
      setTodoDue("");
      setNewTodoPicker(false);
      setTodoText("");
      load();
    } catch {
      showAlert("Error", "Network error — to-do not added.");
    } finally {
      setAddingTodo(false);
    }
  }

  async function toggleTodo(t: TodoItem) {
    if (busyId) return;
    setBusyId(t._id);
    // Ticking off the last open to-do (of a few) earns a small glow.
    const clearsList = !t.done && todos.length > 1 && todos.every((x) => x.done || x._id === t._id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/todos/${t._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: !t.done }),
      });
      if (res.ok && clearsList) celebrate({ kind: "glow", message: "All done. Nice work!" });
      else if (res.ok && !t.done) haptic.success();
      await load();
    } catch {
      showAlert("Error", "Network error.");
    } finally {
      setBusyId(null);
    }
  }

  function confirmDeleteTodo(t: TodoItem) {
    showAlert("Delete to-do", `Delete "${t.text}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(
              `/api/projects/expense-tracker/todos/${t._id}`,
              { method: "DELETE" }
            );
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the to-do.");
          }
        },
      },
    ]);
  }

  function confirmClearDone() {
    if (clearingDone) return;
    const done = todos.filter((t) => t.done);
    if (done.length === 0) return;
    showAlert(
      "Clear done to-dos?",
      done.length === 1
        ? "This deletes 1 done to-do. You can't undo it."
        : `This deletes ${done.length} done to-dos. You can't undo it.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear", style: "destructive", onPress: () => clearDone(done) },
      ]
    );
  }

  // One by one with the same call a single delete uses, so a failure half
  // way leaves the rest in place and can be reported.
  async function clearDone(done: TodoItem[]) {
    if (clearingDone) return;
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
    if (failed === 0) {
      haptic.success();
    } else if (failed === done.length) {
      showAlert("Couldn't clear them", "None of the done to-dos were deleted. Check your connection and try again.");
    } else {
      showAlert(
        "Some are still here",
        `${failed} of ${done.length} done to-dos couldn't be deleted. Try again.`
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
  const owedToMe = totalsByCurrency("lent");
  const iOwe = totalsByCurrency("borrowed");

  // Same matching as the group invite field: name or address, whichever the
  // user remembers. Capped low — the sheet is already tall with a keyboard up.
  const linkSuggestions = useMemo(() => {
    const q = linkedEmail.trim().toLowerCase();
    const pool = q
      ? people.filter(
          (p) =>
            p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
        )
      : people;
    // Nothing to suggest once the field already holds that exact address.
    return pool.filter((p) => p.email.toLowerCase() !== q).slice(0, 4);
  }, [people, linkedEmail]);

  function noteMenu(n: MoneyNote) {
    if (n.mirrored) {
      // Someone else's note: all you can do is take it off your list. Open
      // ones have that button on the card; a settled row has no buttons.
      if (!n.settledAt) return;
      showActions(
        n.personName,
        [
          {
            label: n.linkPending ? "Decline note" : "Hide note",
            destructive: true,
            onPress: () => confirmHideNote(n),
          },
        ],
        `Added by ${n.ownerName || n.personName}`
      );
      return;
    }
    showActions(n.personName, [
      { label: "Edit note", onPress: () => openEdit(n) },
      { label: n.settledAt ? "Reopen" : n.direction === "lent" ? "Mark returned" : "Mark repaid", onPress: () => toggleSettled(n) },
      { label: "Delete note", destructive: true, onPress: () => confirmDeleteNote(n) },
    ]);
  }

  const today = localISODate();
  const openTodos = todos.filter((t) => !t.done).length;
  const todoGroups = useMemo(() => groupTodos(todos, today), [todos, today]);
  const settledShown = settledAll ? noteGroups.settled : noteGroups.settled.slice(0, SETTLED_PREVIEW);
  const doneShown = doneAll ? todoGroups.done : todoGroups.done.slice(0, DONE_PREVIEW);

  const renderNote = (n: MoneyNote) => (
    <NoteCard
      key={n._id}
      n={n}
      busy={busyId === n._id}
      reminding={remindingId === n._id}
      onSettle={() => toggleSettled(n)}
      onEdit={() => openEdit(n)}
      onMenu={() => noteMenu(n)}
      onRemind={() => remindNote(n)}
      onHide={() => confirmHideNote(n)}
      onAccept={() => acceptNote(n)}
    />
  );

  // One to-do row; `section` is the list it sits in. Swaps to the inline
  // editor while that row is being edited.
  const renderTodo = (t: TodoItem, section: TodoSectionId, withDivider: boolean) => {
    const overdue = section === "overdue";
    const due = storedDay(t.dueDate);
    // The Today heading already says when; every other row names its day.
    const dueLine = due && section !== "today" ? dueText(due, today) : "";
    const divider = withDivider
      ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.glass.stroke }
      : null;
    // Being deleted by "Clear done": leave it alone until that finishes.
    const clearing = clearingDone && t.done;

    if (editingTodoId === t._id) {
      return (
        <View key={t._id} style={[{ padding: 12, gap: 10, backgroundColor: "rgba(99,102,241,0.08)" }, divider]}>
          <Input
            value={editTodoText}
            onChangeText={setEditTodoText}
            onSubmitEditing={saveTodoEdit}
            placeholder="What needs doing?"
            accessibilityLabel="Edit to-do"
            returnKeyType="done"
            autoFocus
            className={FIELD_CLASS}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <PickerField
                value={editTodoDue ? `Due ${formatDay(editTodoDue)}` : ""}
                icon={CalendarDays}
                placeholder="Due date (optional)"
                onPress={() => setTodoPicker(true)}
                accessibilityLabel="Due date"
              />
            </View>
            {editTodoDue !== "" && <ClearLink onPress={() => setEditTodoDue("")} />}
          </View>
          {todoPicker && (
            <DateTimePicker
              value={editTodoDue ? new Date(editTodoDue) : new Date()}
              mode="date"
              onChange={(_, d) => {
                setTodoPicker(false);
                if (d) setEditTodoDue(localISODate(d));
              }}
            />
          )}
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <HeaderButton compact label="Cancel" disabled={savingTodo} onPress={cancelEditTodo} />
            <HeaderButton
              compact
              prominent
              label={savingTodo ? "…" : "Save"}
              disabled={savingTodo || !editTodoText.trim()}
              onPress={saveTodoEdit}
              accessibilityLabel="Save to-do"
            />
          </View>
        </View>
      );
    }

    return (
      <View key={t._id} style={[{ flexDirection: "row", alignItems: "center", paddingRight: 6 }, divider]}>
        <Tap
          accessibilityRole="checkbox"
          accessibilityState={{ checked: t.done, busy: busyId === t._id || clearing, disabled: clearing }}
          accessibilityLabel={`${t.text}${due ? `, ${dueText(due, today)}` : ""}${overdue ? ", overdue" : ""}`}
          accessibilityHint="Double-tap to tick off. Long-press for more."
          disabled={clearing}
          onPress={() => toggleTodo(t)}
          onLongPress={() =>
            showActions(t.text, [
              { label: "Edit", onPress: () => startEditTodo(t) },
              { label: "Delete", destructive: true, onPress: () => confirmDeleteTodo(t) },
            ])
          }
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 14,
            paddingVertical: 12,
            minHeight: 56,
            opacity: clearing ? 0.35 : t.done ? 0.55 : pressed ? 0.8 : 1,
          })}
        >
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1.5,
              borderColor: t.done ? theme.money.owed : overdue ? theme.money.owe : theme.ink.muted,
              backgroundColor: t.done ? `${theme.money.owed}33` : "transparent",
            }}
          >
            {t.done && <Check size={14} color={theme.money.owed} strokeWidth={3} />}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={{
                color: t.done ? theme.ink.muted : theme.ink.primary,
                fontSize: 15,
                textDecorationLine: t.done ? "line-through" : "none",
              }}
            >
              {t.text}
            </Text>
            {dueLine !== "" && (
              <Text
                style={{
                  marginTop: 2,
                  fontSize: 12,
                  fontWeight: overdue ? "700" : "400",
                  color: overdue ? theme.money.owe : theme.ink.muted,
                }}
              >
                {dueLine}
              </Text>
            )}
          </View>
        </Tap>
        <HeaderButton
          compact
          label="Edit"
          disabled={clearing}
          onPress={() => startEditTodo(t)}
          accessibilityLabel={`Edit ${t.text}`}
        />
      </View>
    );
  };

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Notes & To-dos"
        subtitle={view === "notes" ? "Money you've lent or borrowed" : openTodos > 0 ? `${openTodos} money ${openTodos === 1 ? "chore" : "chores"} to do` : "Money chores to remember"}
        onBack={() => router.back()}
        right={
          view === "notes" ? (
            <HeaderButton label="Note" icon={Plus} prominent onPress={openAdd} accessibilityLabel="Add money note" />
          ) : undefined
        }
      />

      {/* Section switcher */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
        <GlassSegmented
          options={[
            { id: "notes", label: "Money notes" },
            { id: "todos", label: openTodos > 0 ? `To-dos · ${openTodos}` : "To-dos" },
          ]}
          value={view}
          onChange={setView}
        />
      </View>

      <KeyboardAwareScreen
        contentContainerStyle={{ padding: 16, paddingTop: 10, paddingBottom: 132, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />
        }
      >
        {loading && notes.length === 0 && todos.length === 0 ? (
          <SkeletonList rows={4} header={false} />
        ) : view === "notes" ? (
          <>
            {(owedToMe.length > 0 || iOwe.length > 0) && (
              <View style={{ flexDirection: "row", gap: 10 }}>
                {owedToMe.length > 0 && (
                  <Glass radius={theme.radius.lg} tint={`${theme.money.owed}14`} style={{ flex: 1, padding: 14 }}>
                    <View accessible accessibilityLabel={`Owed to you: ${owedToMe.map(([c, v]) => formatMoney(v, c)).join(" plus ")}`}>
                      <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
                        Owed to you
                      </Text>
                      <Text adjustsFontSizeToFit numberOfLines={2} style={{ marginTop: 4, color: theme.money.owed, fontSize: 22, fontWeight: "800" }}>
                        {owedToMe.map(([c, v]) => headlineMoney(v, c)).join(" + ")}
                      </Text>
                    </View>
                  </Glass>
                )}
                {iOwe.length > 0 && (
                  <Glass radius={theme.radius.lg} tint={`${theme.money.owe}14`} style={{ flex: 1, padding: 14 }}>
                    <View accessible accessibilityLabel={`You owe: ${iOwe.map(([c, v]) => formatMoney(v, c)).join(" plus ")}`}>
                      <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
                        You owe
                      </Text>
                      <Text adjustsFontSizeToFit numberOfLines={2} style={{ marginTop: 4, color: theme.money.owe, fontSize: 22, fontWeight: "800" }}>
                        {iOwe.map(([c, v]) => headlineMoney(v, c)).join(" + ")}
                      </Text>
                    </View>
                  </Glass>
                )}
              </View>
            )}

            {/* Money notes */}
            {notes.length === 0 ? (
              <EmptyState
                icon={Handshake}
                title="No money notes yet"
                text="Lent cash to a friend or borrowed some? Note it with a return date, and remind them in one tap."
                action={{ label: "Add a note", onPress: openAdd }}
                tone={theme.money.owed}
              />
            ) : (
              <>
                {noteGroups.theyOwe.length > 0 && (
                  <>
                    <SectionLabel>{`They owe you · ${noteGroups.theyOwe.length}`}</SectionLabel>
                    {noteGroups.theyOwe.map(renderNote)}
                  </>
                )}
                {noteGroups.youOwe.length > 0 && (
                  <>
                    <SectionLabel>{`You owe · ${noteGroups.youOwe.length}`}</SectionLabel>
                    {noteGroups.youOwe.map(renderNote)}
                  </>
                )}
                {openNotes.length === 0 && (
                  <EmptyState
                    compact
                    icon={PartyPopper}
                    title="All square"
                    text="Nobody owes anybody right now."
                    action={{ label: "Add a note", onPress: openAdd }}
                    tone={theme.money.owed}
                  />
                )}
                {noteGroups.settled.length > 0 && (
                  <CollapsibleCard
                    label="Settled"
                    count={noteGroups.settled.length}
                    open={settledOpen}
                    onToggle={() => setSettledOpen((v) => !v)}
                  >
                    {settledShown.map((n, i) => (
                      <SettledNoteRow
                        key={n._id}
                        note={n}
                        busy={busyId === n._id}
                        divider={i > 0}
                        onPress={() => (n.mirrored ? noteMenu(n) : openEdit(n))}
                        onLongPress={() => noteMenu(n)}
                      />
                    ))}
                    {noteGroups.settled.length > settledShown.length && (
                      <ShowAllRow count={noteGroups.settled.length} onPress={() => setSettledAll(true)} />
                    )}
                  </CollapsibleCard>
                )}
                <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
                  Tap a note to edit · long-press for more
                </Text>
              </>
            )}
          </>
        ) : (
          <>
            {/* To-dos */}
            <Glass radius={theme.radius.lg} style={{ padding: 12, gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  value={todoText}
                  onChangeText={setTodoText}
                  onSubmitEditing={addTodo}
                  placeholder="e.g. Remind Rahul about the 2000"
                  accessibilityLabel="New to-do"
                  returnKeyType="done"
                  className={`flex-1 ${FIELD_CLASS}`}
                />
                <HeaderButton
                  label={addingTodo ? "…" : "Add"}
                  prominent
                  disabled={addingTodo || !todoText.trim()}
                  onPress={addTodo}
                  accessibilityLabel="Add to-do"
                />
              </View>
              <DueChips
                value={todoDue}
                today={today}
                onChange={(day) => {
                  setTodoDue(day);
                  setNewTodoPicker(false);
                }}
                // A second tap puts the picker away again without choosing.
                onPick={() => setNewTodoPicker((v) => !v)}
              />
            </Glass>
            {newTodoPicker && (
              <DateTimePicker
                value={todoDue ? new Date(todoDue) : new Date()}
                mode="date"
                onChange={(_, d) => {
                  setNewTodoPicker(false);
                  if (d) setTodoDue(localISODate(d));
                }}
              />
            )}

            {todos.length === 0 ? (
              <EmptyState
                compact
                icon={CircleCheckBig}
                title="Nothing to do. Nice."
                text="Jot down money chores like paying a bill or collecting ₹500 from a friend, with a due date if it helps."
                tone={theme.money.owed}
              />
            ) : (
              <>
                {openTodos === 0 && (
                  <EmptyState
                    compact
                    icon={PartyPopper}
                    title="All done"
                    text="Nothing left on your list."
                    tone={theme.money.owed}
                  />
                )}
                {TODO_SECTIONS.map((section) => {
                  // Done is the folded card below.
                  if (section.id === "done") return null;
                  const items = todoGroups[section.id];
                  if (items.length === 0) return null;
                  const warn = section.id === "overdue";
                  return (
                    <View key={section.id} style={{ gap: 6 }}>
                      <SectionHeading
                        label={section.label}
                        count={items.length}
                        tone={warn ? theme.money.owe : undefined}
                      />
                      <Glass radius={theme.radius.lg} tint={warn ? `${theme.money.owe}14` : undefined}>
                        {items.map((t, i) => renderTodo(t, section.id, i > 0))}
                      </Glass>
                    </View>
                  );
                })}
                {todoGroups.done.length > 0 && (
                  <CollapsibleCard
                    label="Done"
                    count={todoGroups.done.length}
                    open={doneOpen}
                    onToggle={() => setDoneOpen((v) => !v)}
                    action={{
                      label: clearingDone ? "Clearing…" : "Clear done",
                      onPress: confirmClearDone,
                      disabled: clearingDone,
                      accessibilityLabel: "Clear done to-dos",
                    }}
                  >
                    {doneShown.map((t, i) => renderTodo(t, "done", i > 0))}
                    {todoGroups.done.length > doneShown.length && (
                      <ShowAllRow count={todoGroups.done.length} onPress={() => setDoneAll(true)} />
                    )}
                  </CollapsibleCard>
                )}
                <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
                  Tap to tick off · long-press for more
                </Text>
              </>
            )}
          </>
        )}
      </KeyboardAwareScreen>

      {/* Add / edit note sheet. Scrolls, and "handled" taps let a link
          suggestion take the tap while the keyboard is open. */}
      <SheetFrame
        visible={showAdd}
        title={editingId ? "Edit money note" : "New money note"}
        subtitle={editingId ? undefined : "Keep track of cash that changed hands."}
        onClose={() => setShowAdd(false)}
      >
        <GlassSegmented
          options={[
            { id: "lent", label: "I gave money" },
            { id: "borrowed", label: "I took money" },
          ]}
          value={direction}
          onChange={setDirection}
        />

        <SheetField label={direction === "lent" ? "Given to" : "Taken from"}>
          <Input
            value={personName}
            onChangeText={setPersonName}
            placeholder="Their name"
            accessibilityLabel={direction === "lent" ? "Given to" : "Taken from"}
            className={FIELD_CLASS}
          />
        </SheetField>

        <SheetField label="Link to a Splitzy user (optional)" hint="They'll see this note in their own list and can be reminded.">
          <Input
            value={linkedEmail}
            onChangeText={setLinkedEmail}
            onFocus={() => setLinkFocused(true)}
            // Delayed so a tap on a suggestion lands before the list
            // unmounts — otherwise the blur removes it mid-press.
            onBlur={() => setTimeout(() => setLinkFocused(false), 150)}
            placeholder="Their email"
            accessibilityLabel="Their Splitzy email"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            className={FIELD_CLASS}
          />
          {linkFocused && linkSuggestions.length > 0 && (
            <Glass radius={theme.radius.sm}>
              {linkSuggestions.map((p, i) => (
                <Pressable
                  key={p.userId}
                  accessibilityRole="button"
                  accessibilityLabel={`Link ${p.name}, ${p.email}`}
                  onPress={() => {
                    haptic.select();
                    setLinkedEmail(p.email);
                    if (!personName.trim()) setPersonName(p.name);
                    setLinkFocused(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 12,
                    minHeight: 48,
                    borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: theme.glass.stroke,
                  }}
                >
                  <Avatar name={p.name} seed={p.userId} size="sm" decorative />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: theme.ink.primary, fontSize: 14 }}>{p.name}</Text>
                    <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 11 }}>{p.email}</Text>
                  </View>
                </Pressable>
              ))}
            </Glass>
          )}
        </SheetField>

        <SheetField label="Amount">
          <Input
            value={amount}
            onChangeText={setAmount}
            placeholder="e.g. 2000"
            keyboardType="decimal-pad"
            accessibilityLabel="Amount"
            className={`${FIELD_CLASS} text-lg`}
          />
        </SheetField>
        <SheetField label="What for? (optional)">
          <Input
            value={description}
            onChangeText={setDescription}
            placeholder="e.g. concert tickets"
            accessibilityLabel="What for"
            className={FIELD_CLASS}
          />
        </SheetField>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <SheetField label="Given on">
              <PickerField value={formatDay(givenOn)} placeholder="Pick a date" onPress={() => setPicker("given")} accessibilityLabel="Given on" />
            </SheetField>
          </View>
          <View style={{ flex: 1 }}>
            <SheetField label="Return by" right={dueBy ? <ClearLink onPress={() => setDueBy("")} /> : undefined}>
              <PickerField value={dueBy ? formatDay(dueBy) : ""} placeholder="Optional" onPress={() => setPicker("due")} accessibilityLabel="Return by" />
            </SheetField>
          </View>
        </View>

        {picker && (
          <DateTimePicker
            value={
              picker === "given"
                ? new Date(givenOn)
                : dueBy
                ? new Date(dueBy)
                : new Date()
            }
            mode="date"
            onChange={(_, d) => {
              setPicker(null);
              if (!d) return;
              if (picker === "given") setGivenOn(localISODate(d));
              else setDueBy(localISODate(d));
            }}
          />
        )}

        <GradientButton label="Save note" onPress={saveNote} loading={saving} />
      </SheetFrame>
    </SafeAreaView>
  );
}

function NoteCard({
  n,
  busy,
  reminding,
  onSettle,
  onEdit,
  onMenu,
  onRemind,
  onHide,
  onAccept,
}: {
  n: MoneyNote;
  busy: boolean;
  reminding: boolean;
  onSettle: () => void;
  onEdit: () => void;
  onMenu: () => void;
  onRemind: () => void;
  onHide: () => void;
  onAccept: () => void;
}) {
  const theme = useTheme();
  const lent = n.direction === "lent";
  // Written by someone else about the viewer: read-only. A new one waits to
  // be accepted (then it counts in balances) or declined.
  const mirrored = n.mirrored === true;
  const pending = n.linkPending === true;
  const canRemind =
    !mirrored && lent && !n.settledAt && !!n.linkedUserId && !pending;
  const reminded = remindedRecently(n);
  const tone = n.settledAt ? theme.ink.muted : lent ? theme.money.owed : theme.money.owe;
  const amountText = `${lent ? "owes you" : "you owe"} ${formatMoney(n.amount, n.currency)}`;
  const meta = [
    n.description || null,
    `given ${shortDate(n.givenOn)}`,
    n.dueBy ? `promised by ${shortDate(n.dueBy)}` : null,
    n.settledAt ? `settled ${shortDate(n.settledAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const info = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Avatar name={n.personName} seed={n.linkedUserId ?? n.personName} size="md" decorative />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "700" }}>
            {n.personName}
          </Text>
          {!mirrored && !!n.linkedUserId && <Pill label="on Splitzy" color={theme.accent.violet} />}
          {!mirrored && !!n.linkedUserId && pending && (
            <Pill
              label={n.hiddenByLinked ? `${n.linkedName ?? "They"} declined` : `Waiting for ${n.linkedName ?? "them"} to accept`}
              color={theme.accent.amber}
            />
          )}
          {mirrored && <Pill label={`Added by ${n.ownerName || n.personName}`} color={theme.ink.secondary} />}
          {n.overdue && <Pill label="Overdue" color={theme.money.owe} />}
        </View>
        <Text style={{ marginTop: 2, color: tone, fontSize: 15, fontWeight: "700" }}>{amountText}</Text>
        <Text numberOfLines={2} style={{ marginTop: 2, color: theme.ink.muted, fontSize: 12 }}>{meta}</Text>
      </View>
    </View>
  );

  return (
    <Glass
      radius={theme.radius.lg}
      tint={n.settledAt ? undefined : n.overdue ? `${theme.money.owe}14` : `${tone}0d`}
      style={{ opacity: n.settledAt ? 0.7 : 1 }}
    >
      {mirrored ? (
        <View accessible accessibilityLabel={`${n.personName}, ${amountText}, ${meta}`} style={{ padding: 14 }}>
          {info}
        </View>
      ) : (
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`${n.personName}, ${amountText}${n.overdue ? ", overdue" : ""}, ${meta}`}
          accessibilityHint="Opens the note editor"
          onPress={onEdit}
          onLongPress={onMenu}
          style={({ pressed }) => ({ padding: 14, opacity: pressed ? 0.85 : 1 })}
        >
          {info}
        </Tap>
      )}
      <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
        {mirrored ? (
          <>
            {pending && !n.settledAt && (
              <HeaderButton
                compact
                label={busy ? "…" : "Accept"}
                tone={theme.money.owed}
                disabled={busy}
                onPress={onAccept}
                accessibilityLabel={`Accept note from ${n.ownerName || n.personName}`}
              />
            )}
            <HeaderButton
              compact
              label={busy ? "…" : pending ? "Decline" : "Hide"}
              disabled={busy}
              onPress={onHide}
            />
          </>
        ) : (
          <>
            {canRemind && (
              <HeaderButton
                compact
                label={reminding ? "…" : reminded ? "Reminded" : "Remind"}
                icon={reminded ? undefined : Bell}
                tone={theme.accent.amber}
                disabled={reminding || reminded}
                onPress={onRemind}
                accessibilityLabel={reminded ? "Reminded in the last day" : `Remind ${n.personName}`}
              />
            )}
            <HeaderButton
              compact
              label={busy ? "…" : n.settledAt ? "Reopen" : lent ? "Returned" : "Repaid"}
              tone={n.settledAt ? undefined : theme.money.owed}
              disabled={busy}
              onPress={onSettle}
              accessibilityLabel={n.settledAt ? `Reopen note for ${n.personName}` : lent ? `${n.personName} returned the money` : `I repaid ${n.personName}`}
            />
          </>
        )}
      </View>
    </Glass>
  );
}

function Pill({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: `${color}22`, borderWidth: 1, borderColor: `${color}55` }}>
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}
