import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Switch, Text, View } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { formatDay, localISODate } from "../../../lib/dates";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  type Account,
  type Direction,
  type RecurringRule,
} from "../../../lib/types";
import { SUPPORTED_CURRENCIES, currencySymbol, formatMoney, parseAmount } from "../../../lib/currency";
import { AppBackground, GradientButton, Input } from "../../../components/ui";
import { headlineMoney } from "../../../lib/format";
import { haptic } from "../../../lib/haptics";
import { showActions } from "../../../lib/actions";
import { theme, useTheme } from "../../../lib/theme";
import { AlarmClock, Plus, Repeat } from "../../../lib/icons";
import { Glass, GlassSegmented } from "../../../components/glass";
import { CategoryBadge } from "../../../components/CategoryBadge";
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
import { ChoiceChip } from "../../../components/screens/ChoiceChip";

import { Tap } from "../../../components/Tap";
// The shared RecurringRule type has no template.accountId, but the API returns
// one and every posted occurrence moves that account's balance — edit mode has
// to be able to name it.
type Rule = RecurringRule & {
  template: RecurringRule["template"] & { accountId: string | null };
};

const fmtDate = (s: string) =>
  new Date(s).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const CADENCE_LABEL = { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" } as const;
// Rough monthly weight of one occurrence, for the "about ₹X a month" line.
const PER_MONTH = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 } as const;

export default function RecurringScreen() {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const router = useRouter();
  // null until the first answer, so first load shows placeholders.
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the sheet is editing an existing rule rather than adding one.
  const [editing, setEditing] = useState<Rule | null>(null);
  // Rule id with an in-flight post/toggle — blocks double-taps that would
  // post the same occurrence twice.
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [rRes, aRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/recurring"),
        authFetch("/api/projects/expense-tracker/accounts"),
      ]);
      const rData = await rRes.json().catch(() => ({}));
      const aData = await aRes.json().catch(() => ({}));
      setRules(rData.recurring ?? []);
      setAccounts(aData.accounts ?? []);
    } catch {
      /* keep */
      setRules((r) => r ?? []);
    }
  }, [authFetch]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  async function post(id: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/recurring/${id}/post`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert("Error", data.error ?? "Failed to post");
      } else {
        haptic.success();
      }
      await load();
    } catch {
      showAlert("Error", "Network error — the bill was not posted.");
    } finally {
      setBusyId(null);
    }
  }
  async function toggle(r: Rule) {
    if (busyId) return;
    setBusyId(r._id);
    try {
      const res = await authFetch(`/api/projects/expense-tracker/recurring/${r._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !r.active }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert("Error", data.error ?? "Failed to update rule");
      }
      await load();
    } catch {
      showAlert("Error", "Network error — rule not updated.");
    } finally {
      setBusyId(null);
    }
  }
  function confirmDelete(r: Rule) {
    showAlert("Delete rule", `Stop repeating "${r.template.description}"? Bills it already posted stay.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(`/api/projects/expense-tracker/recurring/${r._id}`, { method: "DELETE" });
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the rule.");
          }
        },
      },
    ]);
  }

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }
  function openEdit(r: Rule) {
    setEditing(r);
    setShowAdd(true);
  }
  function menu(r: Rule) {
    showActions(r.template.description, [
      ...(r.due && r.active && !r.autoPost ? [{ label: "Post now", onPress: () => post(r._id) }] : []),
      { label: "Edit", onPress: () => openEdit(r) },
      { label: r.active ? "Pause" : "Resume", onPress: () => toggle(r) },
      { label: "Delete", destructive: true, onPress: () => confirmDelete(r) },
    ]);
  }

  const list = rules ?? [];
  const live = list.filter((r) => r.active && r.template.direction === "expense");
  const dueCount = list.filter((r) => r.active && r.due && !r.autoPost).length;
  // Only add up bills when they share a currency — no conversion happens here.
  const currencies = new Set(live.map((r) => r.template.currency));
  const monthly =
    currencies.size === 1
      ? live.reduce((s, r) => s + r.template.amount * PER_MONTH[r.cadence], 0)
      : null;

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Recurring"
        subtitle="Bills and income that repeat"
        onBack={() => router.back()}
        right={<HeaderButton label="Add" icon={Plus} prominent onPress={openAdd} accessibilityLabel="Add recurring rule" />}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />}
      >
        {rules === null ? (
          <SkeletonList rows={4} header={false} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Repeat}
            title="Nothing repeating yet"
            text="Add rent, a subscription or your salary once. Splitzy reminds you when it's due, or posts it for you."
            action={{ label: "Add a recurring bill", onPress: openAdd }}
            tone={theme.accent.amber}
          />
        ) : (
          <>
            {(monthly !== null && monthly > 0) || dueCount > 0 ? (
              <Glass radius={theme.radius.xl} tint="rgba(255,196,107,0.08)" style={{ padding: 18 }}>
                {monthly !== null && monthly > 0 ? (
                  <>
                    <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
                      Bills each month
                    </Text>
                    <Text style={{ color: theme.ink.primary, fontSize: 30, fontWeight: "800", marginTop: 4 }}>
                      ≈ {headlineMoney(monthly, [...currencies][0])}
                    </Text>
                    <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>
                      across {live.length} active {live.length === 1 ? "bill" : "bills"}
                    </Text>
                  </>
                ) : null}
                {dueCount > 0 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: monthly ? 10 : 0 }}>
                    <AlarmClock size={14} color={theme.accent.amber} strokeWidth={2.25} />
                    <Text style={{ flexShrink: 1, color: theme.accent.amber, fontSize: 13, fontWeight: "700" }}>
                      {dueCount} {dueCount === 1 ? "bill is" : "bills are"} due. Post when paid.
                    </Text>
                  </View>
                ) : null}
              </Glass>
            ) : null}

            <SectionLabel>{`Your rules · ${list.length}`}</SectionLabel>
            {list.map((r) => (
              <RuleCard
                key={r._id}
                r={r}
                busy={busyId === r._id}
                anyBusy={busyId !== null}
                onOpen={() => openEdit(r)}
                onMenu={() => menu(r)}
                onPost={() => post(r._id)}
                onToggle={() => toggle(r)}
                onDelete={() => confirmDelete(r)}
              />
            ))}
            <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
              Tap a rule to edit it · long-press for more
            </Text>
          </>
        )}
      </ScrollView>

      <RuleSheet
        visible={showAdd}
        editing={editing}
        accounts={accounts}
        onClose={() => { setShowAdd(false); setEditing(null); }}
        onSaved={() => { setShowAdd(false); setEditing(null); load(); }}
      />
    </SafeAreaView>
  );
}

function RuleCard({ r, busy, anyBusy, onOpen, onMenu, onPost, onToggle, onDelete }: {
  r: Rule; busy: boolean; anyBusy: boolean;
  onOpen: () => void; onMenu: () => void; onPost: () => void; onToggle: () => void; onDelete: () => void;
}) {
  const theme = useTheme();
  const income = r.template.direction === "income";
  const due = r.due && r.active;
  const amount = `${income ? "+" : ""}${formatMoney(r.template.amount, r.template.currency)}`;
  const when = r.active ? `next ${fmtDate(r.nextRunAt)}` : "paused";
  return (
    <Glass
      radius={theme.radius.lg}
      tint={due ? "rgba(255,196,107,0.08)" : undefined}
      style={{ opacity: r.active ? 1 : 0.6 }}
    >
      <Tap
        accessibilityRole="button"
        accessibilityLabel={`${r.template.description}, ${amount}, ${CADENCE_LABEL[r.cadence]}, ${r.template.category}, ${when}${due ? ", due now" : ""}${r.autoPost ? ", posts automatically" : ""}`}
        accessibilityHint="Opens the rule editor"
        onPress={onOpen}
        onLongPress={onMenu}
        style={({ pressed }) => ({ padding: 14, flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.85 : 1 })}
      >
        <CategoryBadge category={r.template.category} size="md" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
              {r.template.description}
            </Text>
            {!!r.groupName && <Tag label={r.groupName} color={theme.accent.violet} />}
            {r.autoPost && <Tag label="Auto" color={theme.accent.cyan} />}
            {!r.active && <Tag label="Paused" color={theme.ink.muted} />}
            {due && <Tag label="Due" color={theme.accent.amber} />}
          </View>
          <Text numberOfLines={2} style={{ color: theme.ink.muted, fontSize: 12, marginTop: 3 }}>
            {CADENCE_LABEL[r.cadence]} · {when}
            {r.endDate ? ` · ends ${fmtDate(r.endDate)}` : ""}
          </Text>
        </View>
        <Text style={{ color: income ? theme.money.owed : theme.ink.primary, fontSize: 15, fontWeight: "700" }}>
          {amount}
        </Text>
      </Tap>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
        {due && !r.autoPost && (
          <HeaderButton
            compact
            label={busy ? "Posting…" : "Post now"}
            tone={theme.accent.amber}
            disabled={anyBusy}
            onPress={onPost}
            accessibilityLabel={`Post ${r.template.description} now`}
          />
        )}
        <HeaderButton
          compact
          label={r.active ? "Pause" : "Resume"}
          disabled={anyBusy}
          onPress={onToggle}
          accessibilityLabel={`${r.active ? "Pause" : "Resume"} ${r.template.description}`}
        />
        <HeaderButton
          compact
          label="Delete"
          tone={theme.money.owe}
          onPress={onDelete}
          accessibilityLabel={`Delete ${r.template.description}`}
        />
      </View>
    </Glass>
  );
}

function Tag({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: `${color}22`, borderWidth: 1, borderColor: `${color}55` }}>
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

function RuleSheet({ visible, editing, accounts, onClose, onSaved }: {
  visible: boolean; editing: Rule | null; accounts: Account[];
  onClose: () => void; onSaved: () => void;
}) {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const [direction, setDirection] = useState<Direction>("expense");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [description, setDescription] = useState("");
  const [cadence, setCadence] = useState<"weekly" | "monthly" | "yearly">("monthly");
  const [startDate, setStartDate] = useState(localISODate());
  const [endDate, setEndDate] = useState("");
  const [accountId, setAccountId] = useState("");
  const [picking, setPicking] = useState<"start" | "end" | null>(null);
  const [autoPost, setAutoPost] = useState(false);
  const [saving, setSaving] = useState(false);

  const categoryList = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
  // An archived account is missing from the picker list but the rule still
  // posts to it, so fall back to a neutral label instead of "no account".
  const editingAccountId = editing?.template.accountId ?? null;
  const editingAccount = editingAccountId
    ? accounts.find((a) => a._id === editingAccountId)?.name ?? "an account"
    : null;

  useEffect(() => {
    if (!visible) return;
    setPicking(null);
    if (editing) {
      setDirection(editing.template.direction);
      setAmount(String(editing.template.amount));
      setCurrency(editing.template.currency);
      setCategory(editing.template.category);
      setDescription(editing.template.description);
      setCadence(editing.cadence);
      setStartDate(editing.nextRunAt.slice(0, 10));
      setEndDate(editing.endDate ? editing.endDate.slice(0, 10) : "");
      setAutoPost(editing.autoPost);
      setAccountId(editing.template.accountId ?? "");
      return;
    }
    setDirection("expense");
    setAmount("");
    setCategory(CATEGORIES[0]);
    setDescription("");
    setCadence("monthly");
    setStartDate(localISODate());
    setEndDate("");
    setAutoPost(false);
    setAccountId("");
    authFetch("/api/projects/expense-tracker/prefs")
      .then((r) => r.json())
      .then((d) => d.prefs?.baseCurrency && setCurrency(d.prefs.baseCurrency))
      .catch(() => {});
  }, [visible, editing, authFetch]);

  function changeDirection(d: Direction) {
    setDirection(d);
    const list = d === "income" ? INCOME_CATEGORIES : CATEGORIES;
    setCategory((c) => ((list as readonly string[]).includes(c) ? c : list[0]));
  }

  async function submit() {
    const amt = parseAmount(amount);
    if (!amt || amt <= 0) return showAlert("Enter a valid amount");
    if (!description.trim()) return showAlert("Enter a description");
    // An end date before the first/next run leaves the rule with no occurrences
    // at all — the engine just retires it on the next sweep.
    if (endDate && endDate < startDate) {
      return showAlert(editing ? "End date is before the next run" : "End date is before the start date");
    }
    setSaving(true);
    try {
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/recurring/${editing._id}`
          : "/api/projects/expense-tracker/recurring",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          // Direction, currency, start date and account are fixed once a rule
          // exists — the update endpoint accepts none of them.
          body: JSON.stringify(
            editing
              ? {
                  amount: amt, category, description: description.trim(),
                  cadence, autoPost, endDate: endDate || null,
                }
              : {
                  amount: amt, currency, category, description: description.trim(),
                  direction, cadence, startDate, autoPost,
                  accountId: accountId || null,
                  endDate: endDate || null,
                }
          ),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Failed");
      }
      haptic.success();
      onSaved();
    } catch (e) {
      showAlert(
        editing ? "Couldn't update rule" : "Couldn't add rule",
        e instanceof Error ? e.message : ""
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      title={editing ? "Edit recurring rule" : "New recurring rule"}
      subtitle={editing ? undefined : "Set it once, and it comes back on schedule."}
    >
      {editing ? (
        <Glass radius={theme.radius.sm} style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 3 }}>
          <Text style={{ color: theme.ink.primary, fontSize: 13 }}>
            <Text style={{ textTransform: "capitalize" }}>{editing.template.direction}</Text> · {editing.template.currency} · next {fmtDate(editing.nextRunAt)}
          </Text>
          <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>Posts to {editingAccount ?? "no account"}</Text>
          <Text style={{ color: theme.ink.muted, fontSize: 11 }}>Delete and re-add the rule to change these.</Text>
        </Glass>
      ) : (
        <GlassSegmented
          options={[
            { id: "expense", label: "Expense" },
            { id: "income", label: "Income" },
          ]}
          value={direction}
          onChange={changeDirection}
        />
      )}

      <SheetField label="Amount">
        <Input value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" accessibilityLabel="Amount"
          className={`${FIELD_CLASS} text-lg`} />
      </SheetField>

      {!editing && (
        <SheetField label="Currency">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            {SUPPORTED_CURRENCIES.map((c) => (
              <ChoiceChip key={c} label={`${currencySymbol(c)} ${c}`} active={currency === c} onPress={() => setCurrency(c)} />
            ))}
          </ScrollView>
        </SheetField>
      )}

      <SheetField label="Description">
        <Input value={description} onChangeText={setDescription} placeholder={direction === "income" ? "e.g. Salary" : "e.g. Netflix, Rent"} accessibilityLabel="Description"
          className={FIELD_CLASS} />
      </SheetField>

      <SheetField label="Category">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
          {categoryList.map((c) => (
            <ChoiceChip key={c} label={c} category={c} active={category === c} onPress={() => setCategory(c)} />
          ))}
        </ScrollView>
      </SheetField>

      {!editing && accounts.length > 0 && (
        <SheetField label="Account" hint="Each posted bill moves this account’s balance.">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            <ChoiceChip label="No account" active={accountId === ""} onPress={() => setAccountId("")} />
            {accounts.map((a) => (
              <ChoiceChip key={a._id} label={a.name} active={accountId === a._id} onPress={() => setAccountId(a._id)} />
            ))}
          </ScrollView>
        </SheetField>
      )}

      <SheetField label="Repeats">
        <GlassSegmented
          options={[
            { id: "weekly", label: "Weekly" },
            { id: "monthly", label: "Monthly" },
            { id: "yearly", label: "Yearly" },
          ]}
          value={cadence}
          onChange={setCadence}
        />
      </SheetField>

      {!editing && (
        <SheetField label="Starts on">
          <PickerField value={formatDay(startDate)} placeholder="Pick a date" onPress={() => setPicking("start")} accessibilityLabel="Starts on" />
        </SheetField>
      )}

      <SheetField
        label="Ends on"
        hint="Last day a bill can post. The rule pauses itself once it passes."
        right={endDate ? <ClearLink onPress={() => setEndDate("")} /> : undefined}
      >
        <PickerField value={endDate ? formatDay(endDate) : ""} placeholder="No end date" onPress={() => setPicking("end")} accessibilityLabel="Ends on" />
      </SheetField>

      {picking && (
        <DateTimePicker
          value={new Date(picking === "end" && endDate ? endDate : startDate)}
          mode="date"
          onChange={(_, d) => {
            const field = picking;
            setPicking(null);
            if (!d) return;
            if (field === "end") setEndDate(localISODate(d));
            else setStartDate(localISODate(d));
          }}
        />
      )}

      <Glass radius={theme.radius.sm} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, minHeight: 56 }}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>Post it for me</Text>
          <Text style={{ color: theme.ink.muted, fontSize: 11, marginTop: 1 }}>Adds the entry automatically each period.</Text>
        </View>
        <Switch
          accessibilityLabel="Auto-post each period"
          value={autoPost}
          onValueChange={setAutoPost}
          trackColor={{ true: theme.accent.indigo }}
        />
      </Glass>

      <GradientButton label={editing ? "Save changes" : "Add rule"} onPress={submit} loading={saving} />
    </SheetFrame>
  );
}
