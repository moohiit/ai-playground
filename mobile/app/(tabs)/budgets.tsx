import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { showAlert } from "../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { useAuth } from "../../lib/auth";
import { CATEGORIES } from "../../lib/types";
import { AppBackground, GradientButton, Input } from "../../components/ui";
import { formatMoney, parseAmount } from "../../lib/currency";
import { categoryColor } from "../../lib/colors";
import { getBaseCurrency } from "../../lib/prefs";
import { headlineMoney } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { showActions } from "../../lib/actions";
import { type Theme, theme, useTheme } from "../../lib/theme";
import { ChevronLeft, ChevronRight, Pencil, Plus, Sparkles, Target, Trash2, Trophy } from "../../lib/icons";
import { Glass, GlassSegmented } from "../../components/glass";
import { CategoryBadge } from "../../components/CategoryBadge";
import { EmptyState } from "../../components/EmptyState";
import { Ring } from "../../components/Ring";
import { SkeletonCard, SkeletonList } from "../../components/Skeleton";
import { SwipeRow } from "../../components/SwipeRow";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../components/screens/ScreenHeader";
import { FIELD_CLASS, SheetField, SheetFrame } from "../../components/screens/SheetFrame";
import { ChoiceChip } from "../../components/screens/ChoiceChip";
import { ProgressBar } from "../../components/screens/ProgressBar";
import { celebrateOnce, readMoment, writeMoment } from "../../components/screens/celebrateOnce";

import { Tap } from "../../components/Tap";
import { AskCoachLink, budgetQuestion, useAskCoach } from "../../components/AskCoachLink";
type BudgetItem = {
  _id: string;
  scope: "overall" | "category";
  category: string | null;
  limit: number;
  spent: number;
  remaining: number;
  pct: number;
  status: "ok" | "warn" | "over";
};

// The server's warn threshold (modules/expense-tracker/budget.ts).
const WARN_AT = 0.8;

// Per appearance: the light set uses darker shades so the text stays readable.
const statusColor = (t: Theme, status: BudgetItem["status"]) =>
  ({ ok: t.money.owed, warn: t.accent.amber, over: t.money.owe })[status];

function thisMonth() {
  // LOCAL month — with getUTC* an IST user opening this on the 1st before
  // 05:30 landed on the previous month (and "next" was disabled for the
  // actual current month). Ported from the web fix.
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
function monthName(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
}
/** Days left in the current month, today included. */
function daysLeftThisMonth() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return last - now.getDate() + 1;
}
const withinEvery = (items: BudgetItem[]) => items.length > 0 && items.every((b) => b.remaining >= 0);
/** What to ask the coach about a budget that is close to its limit or past it this month; null otherwise. */
function coachQuestion(b: BudgetItem, current: boolean): string | null {
  if (!current || b.status === "ok") return null;
  return budgetQuestion(b.scope === "overall" ? "overall" : b.category ?? "category", b.status);
}

export default function BudgetsScreen() {
  const theme = useTheme();
  const { authFetch, user } = useAuth();
  const askCoach = useAskCoach();
  const [month, setMonth] = useState(thisMonth());
  // null until the first answer, so the screen shows placeholders, not "no budgets".
  const [budgets, setBudgets] = useState<BudgetItem[] | null>(null);
  const [totalSpent, setTotalSpent] = useState(0);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [base, setBase] = useState("INR");
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  // Set while the sheet is editing an existing budget rather than adding one.
  const [editing, setEditing] = useState<BudgetItem | null>(null);
  // A finished month the person stayed under every budget in, noticed on open.
  const [lastMonthWin, setLastMonthWin] = useState<string | null>(null);
  const lastMonthChecked = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [bRes, baseCur] = await Promise.all([
        authFetch(`/api/projects/expense-tracker/budgets?month=${month}`),
        getBaseCurrency(authFetch),
      ]);
      const bData = await bRes.json().catch(() => ({}));
      setBudgets(bData.budgets ?? []);
      setTotalSpent(typeof bData.totalSpent === "number" ? bData.totalSpent : 0);
      setLoadedMonth(month);
      setBase(baseCur);
    } catch {
      // keep last good
      setBudgets((b) => b ?? []);
      setLoadedMonth(month);
    }
  }, [authFetch, month]);

  // Once per month per person: if last month ended under every budget, say so.
  const checkLastMonth = useCallback(async () => {
    if (!user) return;
    const prev = shiftMonth(thisMonth(), -1);
    if (lastMonthChecked.current === prev) return;
    lastMonthChecked.current = prev;
    const key = `budget.${user.userId}.${prev}`;
    if (await readMoment(key)) return;
    try {
      const res = await authFetch(`/api/projects/expense-tracker/budgets?month=${prev}`);
      if (!res.ok) {
        lastMonthChecked.current = null;
        return;
      }
      const d = await res.json().catch(() => ({}));
      const items: BudgetItem[] = d.budgets ?? [];
      // No spending at all (a brand-new account) is not a win worth a party.
      if (withinEvery(items) && (d.totalSpent ?? 0) > 0) {
        setLastMonthWin(prev);
        celebrateOnce(key, { message: `Under budget all ${monthName(prev)}`, icon: Trophy });
      } else {
        writeMoment(key, "checked");
      }
    } catch {
      lastMonthChecked.current = null;
    }
  }, [authFetch, user]);

  useFocusEffect(
    useCallback(() => {
      load();
      checkLastMonth();
    }, [load, checkLastMonth])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const current = month === thisMonth();
  const shown = loadedMonth === month ? budgets : null;
  const finishedWin = !current && !!shown && withinEvery(shown) && totalSpent > 0;

  // Browsing to a finished month that went well counts as seeing it.
  useEffect(() => {
    if (finishedWin && user) {
      celebrateOnce(`budget.${user.userId}.${month}`, {
        message: `Under budget all ${monthName(month)}`,
        icon: Trophy,
      });
    }
  }, [finishedWin, month, user]);

  const list = shown ?? [];
  const overall = list.find((b) => b.scope === "overall");
  const cats = list.filter((b) => b.scope === "category");
  const used = new Set(cats.map((b) => b.category));

  function openAdd() {
    setEditing(null);
    setShowAdd(true);
  }
  function openEdit(b: BudgetItem) {
    setEditing(b);
    setShowAdd(true);
  }

  function confirmDelete(b: BudgetItem) {
    const name = b.scope === "overall" ? "overall" : b.category ?? "this";
    showAlert("Delete budget", `Remove the ${name} budget? Your spending stays as it is.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(`/api/projects/expense-tracker/budgets/${b._id}`, { method: "DELETE" });
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the budget.");
          }
        },
      },
    ]);
  }

  function menu(b: BudgetItem) {
    showActions(b.scope === "overall" ? "Overall budget" : b.category ?? "Budget", [
      { label: "Change limit", onPress: () => openEdit(b) },
      { label: "Delete budget", destructive: true, onPress: () => confirmDelete(b) },
    ]);
  }

  function askCoachAction(b: BudgetItem) {
    const question = coachQuestion(b, current);
    if (!question) return undefined;
    return [
      { label: "Ask coach", icon: Sparkles, color: theme.accent.violet, onPress: () => askCoach(question) },
    ];
  }

  const next = () => {
    if (!current) {
      haptic.select();
      setMonth((m) => shiftMonth(m, 1));
    }
  };
  const prev = () => {
    haptic.select();
    setMonth((m) => shiftMonth(m, -1));
  };

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Budgets"
        subtitle="Monthly limits that keep you on track"
        right={<HeaderButton label="Add" icon={Plus} prominent onPress={openAdd} accessibilityLabel="Add budget" />}
      />

      {/* Month switcher */}
      <View style={{ alignItems: "center", paddingBottom: 6 }}>
        <Glass native radius={theme.radius.pill} style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={prev}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronLeft size={22} color={theme.ink.secondary} strokeWidth={2.25} />
          </Pressable>
          <Text
            accessibilityRole="header"
            style={{ minWidth: 140, textAlign: "center", color: theme.ink.primary, fontSize: 14, fontWeight: "700" }}
          >
            {current ? `This month · ${monthName(month)}` : monthLabel(month)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityState={{ disabled: current }}
            disabled={current}
            onPress={next}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronRight size={22} color={current ? "rgba(255,255,255,0.18)" : theme.ink.secondary} strokeWidth={2.25} />
          </Pressable>
        </Glass>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 6, paddingBottom: 132, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />}
      >
        {shown === null ? (
          <>
            <SkeletonCard lines={2} />
            <SkeletonList rows={3} header={false} />
          </>
        ) : list.length === 0 ? (
          <EmptyState
            icon={Target}
            title={current ? "No budgets yet" : `No budgets to show for ${monthName(month)}`}
            text="Set a monthly cap, overall or for one category, and you'll see how much is left before you overspend."
            action={{ label: "Create a budget", onPress: openAdd }}
            tone={theme.accent.cyan}
          />
        ) : (
          <>
            {finishedWin ? (
              <WinBanner title="Under budget" text={`You stayed within every budget in ${monthLabel(month)}. Nicely done.`} />
            ) : current && lastMonthWin ? (
              <WinBanner title={`${monthName(lastMonthWin)}: under budget`} text="Every budget held last month. Keep the streak going." />
            ) : null}

            {overall ? (
              <OverallHero
                b={overall}
                base={base}
                current={current}
                onPress={() => openEdit(overall)}
                onLongPress={() => menu(overall)}
              />
            ) : (
              <CombinedHero items={cats} base={base} current={current} onAddOverall={openAdd} />
            )}

            {cats.length > 0 && <SectionLabel>{`By category · ${cats.length}`}</SectionLabel>}
            {cats.map((b) => (
              <SwipeRow
                key={b._id}
                accessibilityLabel={budgetLabel(b, base)}
                accessibilityHint="Opens the limit editor"
                onPress={() => openEdit(b)}
                // The row is one element to a screen reader, so the "Ask
                // coach" link inside it is offered here as an action too.
                leftActions={askCoachAction(b)}
                rightActions={[
                  { label: "Edit", icon: Pencil, color: theme.accent.indigo, onPress: () => openEdit(b) },
                  { label: "Delete", icon: Trash2, color: theme.money.owe, onPress: () => confirmDelete(b) },
                ]}
              >
                <Pressable onPress={() => openEdit(b)} onLongPress={() => menu(b)}>
                  <CategoryRow b={b} base={base} current={current} />
                </Pressable>
              </SwipeRow>
            ))}
            <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
              Tap to change a limit · swipe or long-press for more
            </Text>
          </>
        )}
      </ScrollView>

      <BudgetSheet
        visible={showAdd}
        editing={editing}
        hasOverall={!!overall}
        used={used}
        base={base}
        onClose={() => { setShowAdd(false); setEditing(null); }}
        onSaved={() => { setShowAdd(false); setEditing(null); load(); }}
      />
    </SafeAreaView>
  );
}

function budgetLabel(b: BudgetItem, base: string) {
  const name = b.scope === "overall" ? "Overall budget" : `${b.category ?? "Category"} budget`;
  const left =
    b.remaining < 0
      ? `${formatMoney(Math.abs(b.remaining), base)} over`
      : `${formatMoney(b.remaining, base)} left`;
  return `${name}: ${formatMoney(b.spent, base)} of ${formatMoney(b.limit, base)} spent, ${left}, ${Math.round(b.pct * 100)} percent`;
}

function WinBanner({ title, text }: { title: string; text: string }) {
  const theme = useTheme();
  return (
    <Glass radius={theme.radius.lg} tint={`${theme.money.owed}1f`} style={{ padding: 16, flexDirection: "row", gap: 12, alignItems: "center" }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Trophy size={30} color={theme.accent.amber} strokeWidth={1.75} />
      </View>
      <View style={{ flex: 1 }} accessible accessibilityLabel={`${title}. ${text}`}>
        <Text style={{ color: theme.money.owed, fontSize: 16, fontWeight: "800" }}>{title}</Text>
        <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>{text}</Text>
      </View>
    </Glass>
  );
}

/** Microcopy under the big number: how the month is going in plain words. */
function paceLine(remaining: number, status: BudgetItem["status"], current: boolean, base: string) {
  if (remaining < 0) return current ? "Over the limit. Time to slow down." : "Went over this month.";
  if (!current) return "Stayed within the limit.";
  const perDay = remaining / daysLeftThisMonth();
  const daily = `About ${headlineMoney(perDay, base)} a day for the rest of the month.`;
  return status === "warn" ? `Getting close. ${daily}` : `On track. ${daily}`;
}

function OverallHero({ b, base, current, onPress, onLongPress }: {
  b: BudgetItem; base: string; current: boolean; onPress: () => void; onLongPress: () => void;
}) {
  const theme = useTheme();
  const askCoach = useAskCoach();
  const over = b.remaining < 0;
  // Close to the limit or past it, this month: offer the coach.
  const question = coachQuestion(b, current);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={budgetLabel(b, base)}
      accessibilityHint="Opens the limit editor"
      // The card is one element to a screen reader, so the "Ask coach" link
      // inside it is offered as an action too.
      accessibilityActions={question ? [{ name: "ask-coach", label: "Ask coach" }] : undefined}
      onAccessibilityAction={(e) => {
        if (question && e.nativeEvent.actionName === "ask-coach") askCoach(question);
      }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
    >
      <Glass radius={theme.radius.xl} tint="rgba(99,102,241,0.10)" style={{ padding: 20 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
          <Ring value={b.pct} size={132} stroke={12} warnAt={WARN_AT}>
            <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "600" }}>spent</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 22, fontWeight: "800", maxWidth: 100 }}>
              {Math.round(b.pct * 100)}%
            </Text>
          </Ring>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
              Overall budget
            </Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 30, fontWeight: "800", letterSpacing: -0.6, marginTop: 4 }}>
              {headlineMoney(b.spent, base)}
            </Text>
            <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>of {headlineMoney(b.limit, base)}</Text>
            <Text style={{ color: over ? theme.money.owe : theme.money.owed, fontSize: 15, fontWeight: "700", marginTop: 8 }}>
              {over ? `${headlineMoney(Math.abs(b.remaining), base)} over` : `${headlineMoney(b.remaining, base)} left`}
            </Text>
          </View>
        </View>
        <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 14 }}>
          {paceLine(b.remaining, b.status, current, base)}
        </Text>
        {question ? <AskCoachLink question={question} style={{ marginTop: 10 }} /> : null}
      </Glass>
    </Tap>
  );
}

function CombinedHero({ items, base, current, onAddOverall }: {
  items: BudgetItem[]; base: string; current: boolean; onAddOverall: () => void;
}) {
  const theme = useTheme();
  const limit = items.reduce((s, b) => s + b.limit, 0);
  const spent = items.reduce((s, b) => s + b.spent, 0);
  const onTrack = items.filter((b) => b.remaining >= 0).length;
  const value = limit > 0 ? spent / limit : 0;
  return (
    <Glass radius={theme.radius.xl} tint="rgba(94,231,255,0.07)" style={{ padding: 20 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
        <Ring
          value={value}
          size={112}
          stroke={11}
          warnAt={WARN_AT}
          accessibilityLabel={`Spent ${Math.round(value * 100)}% across your category budgets`}
        >
          <Text style={{ color: theme.ink.primary, fontSize: 20, fontWeight: "800" }}>{Math.round(value * 100)}%</Text>
        </Ring>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
            Across {items.length} {items.length === 1 ? "category" : "categories"}
          </Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 28, fontWeight: "800", marginTop: 4 }}>
            {headlineMoney(spent, base)}
          </Text>
          <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>of {headlineMoney(limit, base)}</Text>
          <Text style={{ color: onTrack === items.length ? theme.money.owed : theme.accent.amber, fontSize: 13, fontWeight: "700", marginTop: 6 }}>
            {onTrack === items.length ? "All within limits" : `${onTrack} of ${items.length} within limits`}
          </Text>
        </View>
      </View>
      {current ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAddOverall}
          hitSlop={{ top: 10, bottom: 10 }}
          style={{ marginTop: 14, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4 }}
        >
          <Plus size={14} color={theme.accent.violet} strokeWidth={2.5} />
          <Text style={{ color: theme.accent.violet, fontSize: 13, fontWeight: "700" }}>
            Add an overall monthly cap
          </Text>
        </Pressable>
      ) : null}
    </Glass>
  );
}

function CategoryRow({ b, base, current }: { b: BudgetItem; base: string; current: boolean }) {
  const theme = useTheme();
  const title = b.category ?? "Category";
  const over = b.remaining < 0;
  const question = coachQuestion(b, current);
  return (
    <Glass radius={theme.radius.md} style={{ padding: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <CategoryBadge category={title} size="md" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
              {title}
            </Text>
            <Text style={{ color: statusColor(theme, b.status), fontSize: 12, fontWeight: "700" }}>
              {Math.round(b.pct * 100)}%
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginTop: 2 }}>
            <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>
              <Text style={{ color: theme.ink.primary, fontWeight: "700" }}>{formatMoney(b.spent, base)}</Text>
              {" "}of {formatMoney(b.limit, base)}
            </Text>
            <Text style={{ color: over ? theme.money.owe : theme.ink.secondary, fontSize: 12, fontWeight: over ? "700" : "500" }}>
              {over ? `${formatMoney(Math.abs(b.remaining), base)} over` : `${formatMoney(b.remaining, base)} left`}
            </Text>
          </View>
        </View>
      </View>
      <ProgressBar
        value={b.pct}
        warnAt={WARN_AT}
        colors={[`${categoryColor(title)}aa`, categoryColor(title)]}
        style={{ marginTop: 12 }}
      />
      {question ? (
        <AskCoachLink
          question={question}
          accessibilityLabel={`Ask coach about the ${title} budget`}
          style={{ marginTop: 10 }}
        />
      ) : null}
    </Glass>
  );
}

function BudgetSheet({ visible, editing, hasOverall, used, base, onClose, onSaved }: {
  visible: boolean; editing: BudgetItem | null; hasOverall: boolean; used: Set<string | null>;
  base: string; onClose: () => void; onSaved: () => void;
}) {
  const theme = useTheme();
  const { authFetch } = useAuth();
  // When editing a category budget its own category is still "available" —
  // it's taken by the very budget being edited.
  const available = CATEGORIES.filter((c) => !used.has(c) || c === editing?.category);
  const [scope, setScope] = useState<"overall" | "category">("category");
  const [category, setCategory] = useState<string>(available[0] ?? "");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      if (editing) {
        setScope(editing.scope);
        setCategory(editing.category ?? "");
        setAmount(String(editing.limit));
      } else {
        setScope(hasOverall ? "category" : "overall");
        setCategory(available[0] ?? "");
        setAmount("");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, editing]);

  async function submit() {
    const amt = parseAmount(amount);
    if (!amt || amt <= 0) return showAlert("Enter a valid amount");
    if (scope === "category" && !category) return showAlert("Pick a category");
    setSaving(true);
    try {
      // Scope and category are fixed once a budget exists — the update
      // endpoint only takes the limit. Delete and re-add to move a budget.
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/budgets/${editing._id}`
          : "/api/projects/expense-tracker/budgets",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editing
              ? { amount: amt }
              : { scope, category: scope === "category" ? category : undefined, amount: amt }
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
        editing ? "Couldn't update budget" : "Couldn't add budget",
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
      title={
        editing
          ? `Edit ${editing.scope === "overall" ? "overall" : editing.category} budget`
          : "New monthly budget"
      }
      subtitle={editing ? "Only the limit can change. Delete and re-add to move it." : `Amounts in ${base}`}
    >
      {/* Scope is fixed for an existing budget — only the limit changes. */}
      {!editing && !hasOverall && (
        <SheetField label="What to cap">
          <GlassSegmented
            options={[
              { id: "overall", label: "Everything" },
              { id: "category", label: "One category" },
            ]}
            value={scope}
            onChange={setScope}
          />
        </SheetField>
      )}

      {!editing && scope === "category" && (
        <SheetField
          label="Category"
          hint={hasOverall ? "You already have an overall budget, so this one caps a single category." : undefined}
        >
          {available.length === 0 ? (
            <Text style={{ color: theme.ink.muted, fontSize: 13 }}>Every category already has a budget.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {available.map((c) => (
                <ChoiceChip key={c} label={c} category={c} active={category === c} onPress={() => setCategory(c)} />
              ))}
            </ScrollView>
          )}
        </SheetField>
      )}

      <SheetField label="Monthly limit">
        <Input
          value={amount}
          onChangeText={setAmount}
          placeholder="e.g. 15000"
          keyboardType="decimal-pad"
          accessibilityLabel="Monthly limit"
          className={`${FIELD_CLASS} text-lg`}
        />
      </SheetField>

      <GradientButton
        label={editing ? "Save limit" : "Create budget"}
        onPress={submit}
        loading={saving}
      />
    </SheetFrame>
  );
}
