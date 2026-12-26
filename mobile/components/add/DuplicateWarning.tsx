import { useEffect } from "react";
import { AccessibilityInfo, ActivityIndicator, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { Tap } from "../Tap";
import { formatMoney } from "../../lib/currency";
import { dayLabel } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { TriangleAlert } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import type { SimilarEntry, SimilarExpense, SimilarMatch } from "../../lib/types";

/**
 * Duplicate warning. Double entries are easy to make (a pasted bank SMS,
 * several entries at once, a scanned receipt), so before a NEW entry is
 * saved the server is asked whether it is already there: same amount, a day
 * either side, a similar description, in the same place (your own entries,
 * or the same group). See modules/expense-tracker/duplicates.ts.
 */

type AuthFetch = (path: string, opts?: RequestInit) => Promise<Response>;

/** How long Save waits for the answer before saving anyway. */
export const SIMILAR_TIMEOUT_MS = 1500;

/**
 * The saved expenses these entries seem to repeat: at most one per entry,
 * `index` pointing into `entries`. Fails open — an error, a refusal or no
 * answer in time is "nothing found", so a save is never held up by it.
 */
export async function findSimilar(
  authFetch: AuthFetch,
  entries: SimilarEntry[],
  timeoutMs = SIMILAR_TIMEOUT_MS
): Promise<SimilarMatch[]> {
  if (entries.length === 0) return [];
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<SimilarMatch[]>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve([]);
    }, timeoutMs);
  });
  const asked = (async (): Promise<SimilarMatch[]> => {
    try {
      const res = await authFetch("/api/projects/expense-tracker/expenses/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: entries.slice(0, 10) }),
        signal: abort.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { matches?: unknown };
      if (!Array.isArray(data?.matches)) return [];
      return (data.matches as SimilarMatch[]).filter(
        (m) =>
          m &&
          Number.isInteger(m.index) &&
          m.index >= 0 &&
          m.index < entries.length &&
          !!m.expense &&
          typeof m.expense.amount === "number"
      );
    } catch {
      return [];
    }
  })();
  try {
    return await Promise.race([asked, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

/** What makes two entries "the same one" to this check, for telling when a form has changed. */
export function similarKey(e: SimilarEntry): string {
  return [
    e.amount,
    e.date,
    e.description.trim().toLowerCase(),
    e.direction ?? "expense",
    e.groupId ?? "",
    e.currency ?? "",
  ].join("|");
}

/** "Uber · ₹340 · today", plus the group when it is in one. */
export function matchLine(m: SimilarExpense): string {
  const day = dayLabel(m.date);
  const when = day === "Today" || day === "Yesterday" ? day.toLowerCase() : day;
  const money = formatMoney(m.amount, m.currency || "INR").replace(/\.00$/, "");
  return [m.description, money, when, m.groupName].filter(Boolean).join(" · ");
}

/**
 * Shown over the add form in place of the Save button when the entry looks
 * like one already saved. "Add anyway" saves it without asking again.
 */
export function DuplicateWarning({
  match,
  busy,
  onAddAnyway,
  onCancel,
}: {
  match: SimilarExpense;
  busy?: boolean;
  onAddAnyway: () => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const line = matchLine(match);

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `Looks like you already added this. ${line}. Add anyway, or cancel.`
    );
  }, [line]);

  return (
    <Animated.View
      entering={reduce ? undefined : FadeInDown.duration(220)}
      accessibilityRole="alert"
      style={[styles.card, { backgroundColor: t.glass.sheet, borderColor: `${t.accent.amber}88` }]}
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ marginTop: 1 }}>
          <TriangleAlert size={20} color={t.accent.amber} strokeWidth={2.25} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: t.ink.primary, fontSize: 15, fontWeight: "700" }}>
            Looks like you already added this
          </Text>
          <Text style={{ color: t.ink.secondary, fontSize: 13, lineHeight: 18 }}>{line}</Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Tap
          onPress={() => {
            haptic.select();
            onCancel();
          }}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          accessibilityHint="Goes back to the form without saving"
          style={({ pressed }) => [
            styles.button,
            {
              paddingHorizontal: 18,
              borderWidth: StyleSheet.hairlineWidth * 2,
              borderColor: t.glass.stroke,
              opacity: busy ? 0.5 : pressed ? 0.7 : 1,
            },
          ]}
        >
          <Text style={{ color: t.ink.secondary, fontSize: 15, fontWeight: "600" }}>Cancel</Text>
        </Tap>
        <Tap
          onPress={() => {
            haptic.press();
            onAddAnyway();
          }}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Add anyway"
          accessibilityState={{ busy: !!busy, disabled: !!busy }}
          style={({ pressed }) => [
            styles.button,
            { flex: 1, backgroundColor: t.accent.indigo, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={t.ink.onAccent} />
          ) : (
            <Text style={{ color: t.ink.onAccent, fontSize: 15, fontWeight: "700" }}>Add anyway</Text>
          )}
        </Tap>
      </View>
    </Animated.View>
  );
}

/** The small flag on a row of the review sheet. It never blocks "Save all". */
export function AlreadyAddedTag({ match }: { match: SimilarExpense }) {
  const t = useTheme();
  const line = matchLine(match);
  return (
    <View
      accessible
      accessibilityLabel={`Already added? ${line}`}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}
    >
      <View style={{ marginTop: 2 }}>
        <TriangleAlert size={13} color={t.accent.amber} strokeWidth={2.25} />
      </View>
      <Text style={{ flex: 1, color: t.accent.amber, fontSize: 12, lineHeight: 17 }}>
        <Text style={{ fontWeight: "700" }}>Already added?</Text> {line}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 12,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  button: {
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
