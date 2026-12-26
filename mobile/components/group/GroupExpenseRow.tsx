import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { Expense } from "../../lib/types";
import { SPLIT_LABEL } from "../../lib/splits";
import { showActions } from "../../lib/actions";
import { theme, useTheme } from "../../lib/theme";
import { Pencil, Repeat, Trash2, Undo2 } from "../../lib/icons";
import { Avatar } from "../Avatar";
import { CategoryBadge } from "../CategoryBadge";
import { Glass } from "../glass";
import { SwipeRow, type SwipeAction } from "../SwipeRow";

/** What one group row costs the viewer — their slice of the split, 0 when the
 *  split leaves them out. Amounts here are already in the group's currency. */
export function rowShare(e: Expense, userId?: string): number {
  if (!userId) return 0;
  return e.splits?.find((sp) => sp.memberId === userId)?.amount ?? 0;
}

/**
 * A day's heading in the group's expense list: "Today", "Yesterday",
 * "Mon 21 Dec", with the day's spending on the right. Drawn on glass because
 * it sticks to the top while that day's rows scroll beneath it.
 */
export function DayHeader({ title, total }: { title: string; total?: string }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={total ? `${title}, ${total} spent` : title}
      style={{ paddingVertical: 2 }}
    >
      <Glass
        native
        radius={theme.radius.pill}
        // Android draws glass as a light wash; rows sliding under a stuck
        // header need something darker behind the label to stay legible.
        tint={Platform.OS === "android" ? t.glass.sheet : undefined}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 16,
          paddingVertical: 8,
        }}
      >
        <Text style={{ color: t.ink.primary, fontSize: 13, fontWeight: "700" }}>{title}</Text>
        {total ? (
          <Text
            style={{
              color: t.ink.secondary,
              fontSize: 13,
              fontWeight: "600",
              fontVariant: ["tabular-nums"],
            }}
          >
            {total}
          </Text>
        ) : null}
      </Glass>
    </View>
  );
}

const EDIT_BLUE = "#3b82f6";

/**
 * One active-window row: category tile, who paid, the amount and the
 * viewer's slice. Tap edits; swipe right repeats, swipe left edits or
 * deletes; a long press offers the same as a menu. Settle-up payments can
 * only be undone.
 */
export function GroupExpenseRow({
  expense: e,
  userId,
  money,
  onEdit,
  onRepeat,
  onDelete,
}: {
  expense: Expense;
  userId?: string;
  /** Formats a row amount (entry currency, i.e. the group's usual one). */
  money: (n: number) => string;
  onEdit: (e: Expense) => void;
  onRepeat: (e: Expense) => void;
  onDelete: (e: Expense) => void;
}) {
  const t = useTheme();
  const [pressed, setPressed] = useState(false);
  const settlement = !!e.isSettlement;
  const share = rowShare(e, userId);
  const paidByMe = !!userId && e.paidBy?.id === userId;
  const ways = e.splitAmong?.length ?? 0;
  const mode =
    e.splitMode && e.splitMode !== "equal" ? ` (${SPLIT_LABEL[e.splitMode]})` : "";

  const repeat: SwipeAction = {
    label: "Repeat",
    icon: Repeat,
    color: t.accent.indigo,
    onPress: () => onRepeat(e),
  };
  const edit: SwipeAction = { label: "Edit", icon: Pencil, color: EDIT_BLUE, onPress: () => onEdit(e) };
  const del: SwipeAction = settlement
    ? { label: "Undo", icon: Undo2, color: t.money.owe, onPress: () => onDelete(e) }
    : { label: "Delete", icon: Trash2, color: t.money.owe, onPress: () => onDelete(e) };

  function openMenu() {
    showActions(
      e.description,
      settlement
        ? [{ label: "Undo payment", destructive: true, onPress: () => onDelete(e) }]
        : [
            { label: "Edit", onPress: () => onEdit(e) },
            { label: "Repeat", onPress: () => onRepeat(e) },
            { label: "Delete", destructive: true, onPress: () => onDelete(e) },
          ]
    );
  }
  // A settle-up row has nothing to edit, so a tap opens its one option.
  const onPress = settlement ? openMenu : () => onEdit(e);

  const sub = settlement
    ? `Settle-up payment · recorded ${new Date(e.date).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })}`
    : `${paidByMe ? "You paid" : `Paid by ${e.paidBy.name}`} · split ${ways} ${
        ways === 1 ? "way" : "ways"
      }${mode}`;

  const a11y = settlement
    ? `Settle-up payment, ${e.description}, ${money(e.amount)}`
    : `${e.description}, ${money(e.amount)}, ${
        paidByMe ? "you paid" : `paid by ${e.paidBy.name}`
      }, ${share > 0 ? `your share ${money(share)}` : "not yours"}`;

  return (
    <SwipeRow
      accessibilityLabel={a11y}
      accessibilityHint={settlement ? "Opens options" : "Opens the expense to edit"}
      onPress={onPress}
      leftActions={settlement ? undefined : [repeat]}
      rightActions={settlement ? [del] : [edit, del]}
    >
      <Pressable
        onPress={onPress}
        onLongPress={openMenu}
        delayLongPress={350}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{ opacity: pressed ? 0.82 : 1 }}
      >
        <Glass
          radius={theme.radius.md}
          tint={settlement ? "rgba(92,242,181,0.06)" : undefined}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}
        >
          <CategoryBadge category={settlement ? "Settlement" : e.category} size="md" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text
                numberOfLines={1}
                style={{ flexShrink: 1, color: t.ink.primary, fontSize: 15, fontWeight: "600" }}
              >
                {e.description}
              </Text>
              {settlement && (
                <Text className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] uppercase text-emerald-300">
                  settlement
                </Text>
              )}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 }}>
              {!settlement && e.paidBy?.name ? (
                <Avatar name={e.paidBy.name} seed={e.paidBy.id} size="xs" decorative />
              ) : null}
              <Text numberOfLines={1} style={{ flexShrink: 1, color: t.ink.muted, fontSize: 12 }}>
                {sub}
              </Text>
            </View>
            {!settlement && ways > 0 && (
              // Two lines, so a split of three or four people still shows every name.
              <Text numberOfLines={2} style={{ marginTop: 2, color: t.ink.muted, fontSize: 12 }}>
                Split: {e.splitAmong!.map((m) => (m.memberId === userId ? "You" : m.name)).join(", ")}
              </Text>
            )}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text
              style={{
                color: t.ink.primary,
                fontSize: 15,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {money(e.amount)}
            </Text>
            {!settlement && (
              <Text
                style={{
                  marginTop: 2,
                  fontSize: 12,
                  fontWeight: "600",
                  color: share > 0 ? t.money.owed : t.ink.muted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {share > 0 ? `${money(share)} mine` : "not yours"}
              </Text>
            )}
          </View>
        </Glass>
      </Pressable>
    </SwipeRow>
  );
}
