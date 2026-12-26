import { useEffect, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { celebrate } from "../Celebrate";
import { CategoryBadge } from "../CategoryBadge";
import { Tap } from "../Tap";
import { GradientButton } from "../ui";
import { ChoiceChip } from "../screens/ChoiceChip";
import { SheetFrame } from "../screens/SheetFrame";
import { currencySymbol, parseAmount } from "../../lib/currency";
import { dayLabel } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { ChevronDown, ChevronUp, Trash2, TriangleAlert, Users } from "../../lib/icons";
import { useTheme, type Theme } from "../../lib/theme";
import { CATEGORIES, INCOME_CATEGORIES, type Group, type SimilarExpense } from "../../lib/types";
import { AlreadyAddedTag, findSimilar } from "./DuplicateWarning";
import { expenseBody, splitSummary, type DraftMember, type SmartDraft } from "./smartDraft";

type Row = {
  key: string;
  draft: SmartDraft;
  amount: string;
  description: string;
  category: string;
  paidBy?: DraftMember;
  error?: string;
};

const toRow = (d: SmartDraft, i: number): Row => ({
  key: `${i}-${d.description}-${d.amount}`,
  draft: d,
  amount: String(d.amount),
  description: d.description,
  category: d.category,
  paidBy: d.paidBy,
});

/**
 * Several entries read from one AI-box message ("coffee 120, uber 340…" or a
 * few pasted SMS): each can be fixed or dropped, then "Save all" posts them
 * one by one to the same endpoint, with the same body, as the add form.
 */
export function ReviewDraftsSheet({
  drafts,
  warnings,
  groups,
  me,
  authFetch,
  onClose,
  onSaved,
}: {
  drafts: SmartDraft[];
  warnings: string[];
  groups: Group[];
  me: { userId?: string; name?: string };
  authFetch: (path: string, opts?: RequestInit) => Promise<Response>;
  onClose: () => void;
  /** Everything saved: the caller leaves the add screen, which refreshes the one below. */
  onSaved: (count: number) => void;
}) {
  const t = useTheme();
  const [rows, setRows] = useState<Row[]>(() => drafts.map(toRow));
  const [picking, setPicking] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [savedSoFar, setSavedSoFar] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);

  // Duplicate flags: every draft is checked once, when the sheet opens,
  // against what is already saved. A flag is a hint on its row ("Already
  // added?") and never blocks Save all; it goes once the row's amount or
  // description is changed, since it was about the row as read.
  const [flags, setFlags] = useState<
    Record<string, { amount: string; description: string; match: SimilarExpense }>
  >({});
  useEffect(() => {
    let alive = true;
    const asked = rows.filter((r) => {
      const amt = parseAmount(r.amount);
      return !!amt && amt > 0 && /^\d{4}-\d{2}-\d{2}/.test(r.draft.date ?? "");
    });
    // Nothing waits on this, so it may take longer than a Save would allow.
    findSimilar(
      authFetch,
      asked.map((r) => ({
        amount: parseAmount(r.amount),
        date: r.draft.date.slice(0, 10),
        description: r.description,
        direction: r.draft.direction === "income" ? "income" : "expense",
        groupId:
          r.draft.type === "group" && r.draft.direction !== "income" ? r.draft.groupId : undefined,
        currency: r.draft.currency,
      })),
      8000
    ).then((matches) => {
      if (!alive || matches.length === 0) return;
      const found: typeof flags = {};
      for (const m of matches) {
        const r = asked[m.index];
        if (r) found[r.key] = { amount: r.amount, description: r.description, match: m.expense };
      }
      setFlags(found);
      AccessibilityInfo.announceForAccessibility(
        matches.length === 1
          ? "1 entry may already be added. It is marked in the list."
          : `${matches.length} entries may already be added. They are marked in the list.`
      );
    });
    return () => {
      alive = false;
    };
    // Once, for the drafts as they were read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch, error: undefined } : r)));
  }

  function remove(key: string) {
    haptic.select();
    const next = rows.filter((r) => r.key !== key);
    if (next.length === 0) return onClose();
    setRows(next);
  }

  function check(r: Row): string | undefined {
    const amt = parseAmount(r.amount);
    if (!amt || amt <= 0) return "Enter an amount above 0";
    if (!r.description.trim()) return "Add a description";
    if (r.draft.type === "group" && !r.paidBy) return "Pick who paid";
    return undefined;
  }

  async function saveAll() {
    if (saving) return;
    const checked = rows.map((r) => ({ ...r, error: check(r) }));
    if (checked.some((r) => r.error)) {
      setRows(checked);
      haptic.warning();
      setBanner("Fix the highlighted entries first.");
      AccessibilityInfo.announceForAccessibility("Some entries need fixing before saving.");
      return;
    }
    setBanner(null);
    setSaving(true);
    const failed: Row[] = [];
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      setProgress(i + 1);
      try {
        const res = await authFetch("/api/projects/expense-tracker/expenses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            expenseBody(
              r.draft,
              {
                amount: parseAmount(r.amount),
                description: r.description,
                category: r.category,
                paidBy: r.paidBy,
              },
              me
            )
          ),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error ?? `Couldn't save (${res.status})`);
        ok++;
      } catch (e) {
        failed.push({ ...r, error: e instanceof Error ? e.message : "Couldn't save" });
      }
    }
    setSaving(false);
    const total = savedSoFar + ok;
    if (failed.length === 0) {
      celebrate({ kind: "glow", message: total === 1 ? "1 entry added" : `${total} entries added` });
      onSaved(total);
      return;
    }
    haptic.warning();
    setSavedSoFar(total);
    setRows(failed);
    const msg =
      ok > 0
        ? `${ok} saved. ${failed.length} didn't — see below, then try again.`
        : `${failed.length === 1 ? "It" : "They"} didn't save — see below, then try again.`;
    setBanner(msg);
    AccessibilityInfo.announceForAccessibility(msg);
  }

  const n = rows.length;
  const label = saving
    ? `Saving ${progress} of ${n}…`
    : savedSoFar > 0
      ? `Try again · ${n}`
      : `Save all ${n}`;

  return (
    <SheetFrame
      visible
      title={`Review ${n} ${n === 1 ? "entry" : "entries"}`}
      subtitle="Read from your text. Fix anything, then save."
      onClose={saving ? () => undefined : onClose}
      scroll={false}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ gap: 10, paddingBottom: 4 }}
      >
        {warnings.length > 0 && <Notice t={t} lines={warnings} />}
        {banner && <Notice t={t} lines={[banner]} tone="error" />}

        {rows.map((r) => {
          const amt = parseAmount(r.amount);
          const group = r.draft.type === "group" ? groups.find((g) => g._id === r.draft.groupId) : undefined;
          const categories: readonly string[] =
            r.draft.direction === "income" ? INCOME_CATEGORIES : CATEGORIES;
          const open = picking === r.key;
          const flag = flags[r.key];
          const flagged =
            flag && flag.amount === r.amount && flag.description === r.description ? flag.match : null;
          return (
            <View
              key={r.key}
              style={[
                styles.card,
                {
                  backgroundColor: t.glass.fillStrong,
                  borderColor: r.error ? `${t.accent.rose}99` : t.glass.stroke,
                },
              ]}
            >
              <View style={styles.line}>
                <Tap
                  onPress={() => {
                    haptic.select();
                    setPicking(open ? null : r.key);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Category, ${r.category}. Change`}
                  accessibilityState={{ expanded: open }}
                  style={({ pressed }) => [styles.catButton, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <CategoryBadge category={r.category} size="md" />
                  {open ? (
                    <ChevronUp size={14} color={t.ink.muted} strokeWidth={2.5} />
                  ) : (
                    <ChevronDown size={14} color={t.ink.muted} strokeWidth={2.5} />
                  )}
                </Tap>
                <TextInput
                  value={r.description}
                  onChangeText={(v) => update(r.key, { description: v })}
                  placeholder="Description"
                  placeholderTextColor={t.ink.placeholder}
                  selectionColor={t.accent.indigo}
                  keyboardAppearance={t.scheme}
                  accessibilityLabel="Description"
                  editable={!saving}
                  style={[styles.input, { flex: 1, color: t.ink.primary, borderColor: t.glass.stroke }]}
                />
                <Tap
                  onPress={() => remove(r.key)}
                  disabled={saving}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r.description || "this entry"}`}
                  style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Trash2 size={18} color={t.ink.muted} strokeWidth={2} />
                </Tap>
              </View>

              <View style={styles.line}>
                <View style={[styles.amountBox, { borderColor: t.glass.stroke }]}>
                  <Text style={{ color: t.ink.secondary, fontSize: 15, fontWeight: "600" }}>
                    {currencySymbol(r.draft.currency).trim()}
                  </Text>
                  <TextInput
                    value={r.amount}
                    onChangeText={(v) => update(r.key, { amount: v })}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={t.ink.placeholder}
                    selectionColor={t.accent.indigo}
                    keyboardAppearance={t.scheme}
                    accessibilityLabel={`Amount in ${r.draft.currency}`}
                    editable={!saving}
                    style={{
                      flex: 1,
                      color: t.ink.primary,
                      fontSize: 16,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                      paddingVertical: 0,
                    }}
                  />
                </View>
                <Text numberOfLines={1} style={{ flex: 1, color: t.ink.muted, fontSize: 12 }}>
                  {dayLabel(r.draft.date)}
                  {r.draft.direction === "income" ? " · Income" : ` · ${r.category}`}
                </Text>
              </View>

              {r.draft.type === "group" && (
                <View style={{ gap: 6 }}>
                  <View style={[styles.line, { gap: 6 }]}>
                    <Users size={14} color={t.accent.violet} strokeWidth={2.25} />
                    <Text numberOfLines={1} style={{ color: t.ink.primary, fontSize: 13, fontWeight: "700" }}>
                      {r.draft.groupName ?? group?.name ?? "Group"}
                    </Text>
                  </View>
                  <Text style={{ color: t.ink.secondary, fontSize: 12, lineHeight: 17 }}>
                    {splitSummary(r.draft, Number.isFinite(amt) ? amt : r.draft.amount, me.userId, r.paidBy)}
                  </Text>
                  {!r.paidBy && group && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={{ gap: 6 }}
                    >
                      {group.members
                        .filter((m) => m.isActive)
                        .map((m) => (
                          <ChoiceChip
                            key={m.userId}
                            label={m.userId === me.userId ? "You paid" : `${m.name.split(" ")[0]} paid`}
                            active={false}
                            onPress={() => update(r.key, { paidBy: { memberId: m.userId, name: m.name } })}
                          />
                        ))}
                    </ScrollView>
                  )}
                </View>
              )}

              {open && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 6 }}
                >
                  {categories.map((c) => (
                    <ChoiceChip
                      key={c}
                      label={c}
                      category={c}
                      active={r.category === c}
                      onPress={() => {
                        update(r.key, { category: c });
                        setPicking(null);
                      }}
                    />
                  ))}
                </ScrollView>
              )}

              {flagged && <AlreadyAddedTag match={flagged} />}

              {r.error && (
                <Text accessibilityRole="alert" style={{ color: t.accent.rose, fontSize: 12, fontWeight: "600" }}>
                  {r.error}
                </Text>
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={{ paddingTop: 4 }}>
        <GradientButton label={label} onPress={saveAll} loading={saving} disabled={n === 0} />
      </View>
    </SheetFrame>
  );
}

function Notice({ t, lines, tone = "warning" }: { t: Theme; lines: string[]; tone?: "warning" | "error" }) {
  const color = tone === "error" ? t.accent.rose : t.accent.amber;
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      style={[styles.card, { backgroundColor: t.glass.fillStrong, borderColor: `${color}66`, gap: 6 }]}
    >
      {lines.map((line) => (
        <View key={line} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
          <View style={{ marginTop: 1 }}>
            <TriangleAlert size={14} color={color} strokeWidth={2.25} />
          </View>
          <Text style={{ flex: 1, color: t.ink.primary, fontSize: 12, lineHeight: 17 }}>{line}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 12,
    gap: 10,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  catButton: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  input: {
    minHeight: 44,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  amountBox: {
    width: 140,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
});
