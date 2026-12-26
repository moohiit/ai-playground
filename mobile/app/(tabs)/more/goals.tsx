import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import type { Account, Goal } from "../../../lib/types";
import { AppBackground, GradientButton, Input } from "../../../components/ui";
import { formatMoney, parseAmount } from "../../../lib/currency";
import { formatDay, localISODate } from "../../../lib/dates";
import { headlineMoney } from "../../../lib/format";
import { haptic } from "../../../lib/haptics";
import { showActions } from "../../../lib/actions";
import { theme, useTheme } from "../../../lib/theme";
import { Flag, PartyPopper, PenLine, Plus, Sprout } from "../../../lib/icons";
import { Glass, GlassSegmented } from "../../../components/glass";
import { Ring } from "../../../components/Ring";
import { EmptyState } from "../../../components/EmptyState";
import { celebrate } from "../../../components/Celebrate";
import { SkeletonCard } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import {
  ClearLink,
  FIELD_CLASS,
  PickerField,
  SheetField,
  SheetFrame,
} from "../../../components/screens/SheetFrame";
import { ChoiceChip } from "../../../components/screens/ChoiceChip";

import { Tap } from "../../../components/Tap";
// The list route can return archived goals (?archived=true); the shared Goal
// type predates the flag, so widen it here.
type GoalRow = Goal & { archived: boolean };

const MINT: readonly [string, string] = [theme.money.owed, "#34d399"];

function reached(name: string) {
  celebrate({ message: `${name}: goal reached!` });
}

export default function GoalsScreen() {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const router = useRouter();
  // null until the first answer arrives, so first load shows placeholders.
  const [goals, setGoals] = useState<GoalRow[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [base, setBase] = useState("INR");
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the sheet is editing an existing goal rather than adding one.
  const [editing, setEditing] = useState<GoalRow | null>(null);
  const [contributeTo, setContributeTo] = useState<GoalRow | null>(null);
  // The list route drops archived goals unless asked for them by name.
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const [gRes, aRes, pRes] = await Promise.all([
        authFetch(
          `/api/projects/expense-tracker/goals${showArchived ? "?archived=true" : ""}`
        ),
        authFetch("/api/projects/expense-tracker/accounts"),
        authFetch("/api/projects/expense-tracker/prefs"),
      ]);
      setGoals((await gRes.json().catch(() => ({}))).goals ?? []);
      setAccounts((await aRes.json().catch(() => ({}))).accounts ?? []);
      const p = await pRes.json().catch(() => ({}));
      if (p.prefs?.baseCurrency) setBase(p.prefs.baseCurrency);
    } catch {
      /* keep */
      setGoals((g) => g ?? []);
    }
  }, [authFetch, showArchived]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }
  function openEdit(g: GoalRow) {
    setEditing(g);
    setShowAdd(true);
  }

  function confirmDelete(g: GoalRow) {
    showAlert("Delete goal", `Delete "${g.name}"? The money you saved isn't touched.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try {
          const res = await authFetch(`/api/projects/expense-tracker/goals/${g._id}`, { method: "DELETE" });
          if (!res.ok) throw new Error();
          load();
        } catch {
          showAlert("Error", "Couldn't delete the goal.");
        }
      } },
    ]);
  }

  const canContribute = (g: GoalRow) => !g.linkedAccountId && !g.complete && !g.archived;

  function menu(g: GoalRow) {
    showActions(g.name, [
      ...(canContribute(g) ? [{ label: "Add money", onPress: () => setContributeTo(g) }] : []),
      { label: "Edit goal", onPress: () => openEdit(g) },
      { label: "Delete goal", destructive: true, onPress: () => confirmDelete(g) },
    ]);
  }

  const list = goals ?? [];
  const active = list.filter((g) => !g.archived);
  const totalSaved = active.reduce((s, g) => s + g.saved, 0);
  const totalTarget = active.reduce((s, g) => s + g.target, 0);
  const done = active.filter((g) => g.complete).length;

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Goals"
        subtitle="Save for the things that matter"
        onBack={() => router.back()}
        right={<HeaderButton label="Add" icon={Plus} prominent onPress={openAdd} accessibilityLabel="Add goal" />}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />}
      >
        {goals === null ? (
          <>
            <SkeletonCard lines={1} />
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </>
        ) : (
          <>
            {active.length > 0 && totalTarget > 0 && (
              <Glass radius={theme.radius.xl} tint="rgba(92,242,181,0.08)" style={{ padding: 20, flexDirection: "row", alignItems: "center", gap: 18 }}>
                <Ring
                  value={totalSaved / totalTarget}
                  size={104}
                  stroke={10}
                  colors={[theme.accent.cyan, theme.money.owed]}
                  accessibilityLabel={`Saved ${Math.round((totalSaved / totalTarget) * 100)}% across your goals`}
                >
                  <Text style={{ color: theme.ink.primary, fontSize: 20, fontWeight: "800" }}>
                    {Math.round(Math.min(totalSaved / totalTarget, 9.99) * 100)}%
                  </Text>
                </Ring>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
                    Saved so far
                  </Text>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 28, fontWeight: "800", marginTop: 4 }}>
                    {headlineMoney(totalSaved, base)}
                  </Text>
                  <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>of {headlineMoney(totalTarget, base)}</Text>
                  <Text style={{ color: theme.money.owed, fontSize: 13, fontWeight: "700", marginTop: 6 }}>
                    {done > 0
                      ? `${done} of ${active.length} ${active.length === 1 ? "goal" : "goals"} reached`
                      : `${active.length} ${active.length === 1 ? "goal" : "goals"} in progress`}
                  </Text>
                </View>
              </Glass>
            )}

            <SectionLabel
              action={{
                label: showArchived ? "Hide archived" : "Show archived",
                onPress: () => setShowArchived((v) => !v),
              }}
            >
              {showArchived ? "All goals" : "Active goals"}
            </SectionLabel>

            {list.length === 0 ? (
              <EmptyState
                icon={Sprout}
                title="No savings goals yet"
                text="Pick something to save for, like an emergency fund, a trip or a new phone, and watch it fill up."
                action={{ label: "Start a goal", onPress: openAdd }}
                tone={theme.money.owed}
              />
            ) : (
              <>
                {list.map((g) => (
                  <GoalCard
                    key={g._id}
                    g={g}
                    base={base}
                    onOpen={() => openEdit(g)}
                    onMenu={() => menu(g)}
                    onContribute={canContribute(g) ? () => setContributeTo(g) : undefined}
                  />
                ))}
                <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
                  Tap a goal to edit or archive it · long-press for more
                </Text>
              </>
            )}
          </>
        )}
      </ScrollView>

      <GoalSheet
        visible={showAdd}
        editing={editing}
        accounts={accounts}
        base={base}
        onClose={() => { setShowAdd(false); setEditing(null); }}
        onSaved={() => { setShowAdd(false); setEditing(null); load(); }}
      />
      <ContributeSheet
        goal={contributeTo}
        base={base}
        onClose={() => setContributeTo(null)}
        onSaved={() => { setContributeTo(null); load(); }}
      />
    </SafeAreaView>
  );
}

function GoalCard({ g, base, onOpen, onMenu, onContribute }: {
  g: GoalRow; base: string; onOpen: () => void; onMenu: () => void; onContribute?: () => void;
}) {
  const theme = useTheme();
  const linked = !!g.linkedAccountId;
  const pct = Math.round(g.pct * 100);
  const deadline = g.deadline
    ? new Date(g.deadline).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
    : null;
  const label = `${g.name}${g.archived ? ", archived" : ""}${g.complete ? ", goal reached" : ""}. ${formatMoney(g.saved, base)} of ${formatMoney(g.target, base)} saved, ${pct} percent.${
    deadline ? ` Target date ${deadline}.` : ""
  }`;
  return (
    <Glass
      radius={theme.radius.lg}
      tint={g.complete ? `${theme.money.owed}14` : undefined}
      style={{ opacity: g.archived ? 0.65 : 1 }}
    >
      <Tap
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the goal editor"
        onPress={onOpen}
        onLongPress={onMenu}
        style={({ pressed }) => ({ padding: 16, flexDirection: "row", alignItems: "center", gap: 16, opacity: pressed ? 0.85 : 1 })}
      >
        <Ring value={g.pct} size={64} stroke={7} colors={g.complete ? MINT : undefined}>
          {g.complete ? (
            <PartyPopper size={24} color={theme.money.owed} strokeWidth={2} />
          ) : (
            <Text allowFontScaling={false} style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "800" }}>
              {`${pct}%`}
            </Text>
          )}
        </Ring>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 16, fontWeight: "700" }}>
              {g.name}
            </Text>
            {g.archived && <Badge label="Archived" color={theme.ink.muted} />}
            {g.complete && <Badge label="Reached" color={theme.money.owed} />}
            {linked && <Badge label="Linked" color={theme.accent.violet} />}
          </View>
          <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 3 }}>
            <Text style={{ color: theme.ink.primary, fontSize: 17, fontWeight: "800" }}>{headlineMoney(g.saved, base)}</Text>
            {"  "}of {headlineMoney(g.target, base)}
          </Text>
          <Text style={{ color: theme.ink.muted, fontSize: 12, marginTop: 3 }}>
            {g.complete
              ? "You did it. Time to enjoy it."
              : `${headlineMoney(Math.max(0, g.remaining), base)} to go`}
            {deadline ? ` · by ${deadline}` : ""}
            {g.monthlyNeeded != null && !g.complete ? ` · ${headlineMoney(g.monthlyNeeded, base)}/mo` : ""}
          </Text>
          {linked && !g.complete ? (
            <Text style={{ color: theme.ink.muted, fontSize: 11, marginTop: 3 }}>Grows with its linked account balance.</Text>
          ) : null}
        </View>
      </Tap>
      {/* Tapping the card opens the edit sheet, so contributing needs its own target. */}
      {onContribute ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14, marginTop: -4, flexDirection: "row" }}>
          <HeaderButton
            compact
            label="Add money"
            icon={Plus}
            tone={theme.money.owed}
            onPress={onContribute}
            accessibilityLabel={`Add money to ${g.name}`}
          />
        </View>
      ) : null}
    </Glass>
  );
}

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View
      style={{
        borderRadius: 999,
        paddingHorizontal: 7,
        paddingVertical: 2,
        backgroundColor: `${color}22`,
        borderWidth: 1,
        borderColor: `${color}55`,
      }}
    >
      <Text style={{ color, fontSize: 10, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

function ContributeSheet({ goal, base, onClose, onSaved }: {
  goal: GoalRow | null; base: string; onClose: () => void; onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (goal) setAmount(""); }, [goal]);

  async function submit() {
    const amt = parseAmount(amount);
    if (!amt || amt <= 0) return showAlert("Enter a valid amount");
    if (!goal) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/goals/${goal._id}/contribute`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: amt }),
      });
      if (!res.ok) throw new Error("failed");
      const data = await res.json().catch(() => ({}));
      // The route returns the stored goal (savedAmount, target); fall back to
      // our own sum if it ever doesn't.
      const savedNow = typeof data.goal?.savedAmount === "number" ? data.goal.savedAmount : goal.saved + amt;
      const target = typeof data.goal?.target === "number" ? data.goal.target : goal.target;
      if (!goal.complete && target > 0 && savedNow >= target) reached(goal.name);
      else haptic.success();
      onSaved();
    } catch {
      showAlert("Couldn't update goal");
    } finally {
      setBusy(false);
    }
  }

  const left = goal ? Math.max(0, goal.target - goal.saved) : 0;

  return (
    <SheetFrame
      visible={!!goal}
      onClose={onClose}
      title={`Add to ${goal?.name ?? "goal"}`}
      subtitle={
        goal
          ? `${formatMoney(goal.saved, base)} of ${formatMoney(goal.target, base)} saved · ${formatMoney(left, base)} to go`
          : undefined
      }
    >
      <SheetField label="Amount" hint="Use a minus sign to take money out.">
        <Input value={amount} onChangeText={setAmount} placeholder="e.g. 2000" keyboardType="numbers-and-punctuation" autoFocus
          accessibilityLabel="Amount to add"
          className={`${FIELD_CLASS} text-lg`} />
      </SheetField>
      {left > 0 ? (
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {[500, 1000, 5000].filter((n) => n < left).map((n) => (
            <ChoiceChip key={n} label={`+${headlineMoney(n, base)}`} active={false} onPress={() => setAmount(String(n))} />
          ))}
          <ChoiceChip label={`Finish it (${headlineMoney(left, base)})`} icon={Flag} active={false} onPress={() => setAmount(String(Math.round(left * 100) / 100))} />
        </View>
      ) : null}
      <GradientButton label="Update goal" onPress={submit} loading={busy} />
    </SheetFrame>
  );
}

function GoalSheet({ visible, editing, accounts, base, onClose, onSaved }: {
  visible: boolean; editing: GoalRow | null; accounts: Account[]; base: string; onClose: () => void; onSaved: () => void;
}) {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [saved, setSaved] = useState("");
  const [deadline, setDeadline] = useState("");
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [archived, setArchived] = useState(false);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPicker(false);
    if (editing) {
      setName(editing.name);
      setTarget(String(editing.target));
      // A linked goal's progress is its account balance, never a typed number.
      setSaved(editing.linkedAccountId ? "" : String(editing.saved));
      setDeadline(editing.deadline ?? "");
      setLinkedAccountId(editing.linkedAccountId ?? "");
      setArchived(editing.archived);
    } else {
      setName(""); setTarget(""); setSaved(""); setDeadline(""); setLinkedAccountId("");
      setArchived(false);
    }
  }, [visible, editing]);

  async function submit() {
    if (!name.trim()) return showAlert("Enter a name");
    const t = parseAmount(target);
    if (!t || t <= 0) return showAlert("Enter a target");
    setBusy(true);
    try {
      // updateGoalSchema has no linkedAccountId — how a goal is funded is fixed
      // once it exists, so an edit sends only the fields PATCH accepts. Both
      // payload schemas are strict, and only the update one knows about
      // `archived` — a new goal is always active.
      const savedAmount = parseAmount(saved) || 0;
      const body = editing
        ? {
            name: name.trim(),
            target: t,
            deadline: deadline || null,
            archived,
            ...(editing.linkedAccountId ? {} : { savedAmount }),
          }
        : {
            name: name.trim(),
            target: t,
            savedAmount: linkedAccountId ? 0 : savedAmount,
            deadline: deadline || undefined,
            linkedAccountId: linkedAccountId || undefined,
          };
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/goals/${editing._id}`
          : "/api/projects/expense-tracker/goals",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Failed");
      }
      // Typing in a "saved so far" that meets the target counts as reaching it.
      if (editing && !editing.linkedAccountId && !editing.complete && !archived && savedAmount >= t) {
        reached(name.trim());
      } else {
        haptic.success();
      }
      onSaved();
    } catch (e) {
      showAlert(
        editing ? "Couldn't update goal" : "Couldn't add goal",
        e instanceof Error ? e.message : ""
      );
    } finally {
      setBusy(false);
    }
  }

  const linkedName = accounts.find((a) => a._id === linkedAccountId)?.name;

  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      title={editing ? "Edit goal" : "New savings goal"}
      subtitle={editing ? undefined : `What are you saving for? Amounts in ${base}.`}
    >
      <SheetField label="Name">
        <Input value={name} onChangeText={setName} placeholder="e.g. Emergency fund, Goa trip" accessibilityLabel="Goal name"
          className={FIELD_CLASS} />
      </SheetField>
      <SheetField label="Target">
        <Input value={target} onChangeText={setTarget} placeholder="e.g. 100000" keyboardType="decimal-pad" accessibilityLabel="Target amount"
          className={`${FIELD_CLASS} text-lg`} />
      </SheetField>
      <SheetField
        label="Deadline (optional)"
        hint="With a deadline we'll show how much to save each month."
        right={deadline ? <ClearLink onPress={() => setDeadline("")} /> : undefined}
      >
        <PickerField
          value={deadline ? formatDay(deadline) : ""}
          placeholder="No deadline"
          onPress={() => setPicker(true)}
          accessibilityLabel="Deadline"
        />
      </SheetField>
      {editing ? (
        linkedAccountId ? (
          <SheetField label="Tracked via account" hint="How a goal is funded is fixed once it exists.">
            <Glass radius={theme.radius.sm} style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
              <Text style={{ color: theme.ink.primary, fontSize: 14 }}>{linkedName ?? "Linked account"}</Text>
            </Glass>
          </SheetField>
        ) : null
      ) : (
        <SheetField
          label="Track via account (optional)"
          hint={linkedAccountId ? "The goal follows this account's balance." : "Manual goals grow when you add money."}
        >
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            <ChoiceChip label="Manual" icon={PenLine} active={linkedAccountId === ""} onPress={() => setLinkedAccountId("")} />
            {accounts.map((a) => (
              <ChoiceChip key={a._id} label={a.name} active={linkedAccountId === a._id} onPress={() => setLinkedAccountId(a._id)} />
            ))}
          </ScrollView>
        </SheetField>
      )}
      {!linkedAccountId && (
        <SheetField label={editing ? "Saved so far" : "Already saved (optional)"}>
          <Input value={saved} onChangeText={setSaved} placeholder="0"
            keyboardType="decimal-pad" accessibilityLabel={editing ? "Saved so far" : "Already saved"}
            className={FIELD_CLASS} />
        </SheetField>
      )}
      {editing && (
        <SheetField label="Status" hint="Archiving keeps the goal's progress but drops it out of the list.">
          <GlassSegmented
            options={[
              { id: "active", label: "Active" },
              { id: "archived", label: "Archived" },
            ]}
            value={archived ? "archived" : "active"}
            onChange={(id) => setArchived(id === "archived")}
          />
        </SheetField>
      )}
      <GradientButton label={editing ? "Save goal" : "Create goal"} onPress={submit} loading={busy} />

      {picker && (
        <DateTimePicker
          value={deadline ? new Date(deadline) : new Date()}
          mode="date"
          onChange={(_, d) => {
            setPicker(false);
            if (d) setDeadline(localISODate(d));
          }}
        />
      )}
    </SheetFrame>
  );
}
