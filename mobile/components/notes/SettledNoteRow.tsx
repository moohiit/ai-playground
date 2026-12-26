import { StyleSheet, Text, View } from "react-native";
import { formatMoney } from "../../lib/currency";
import { formatDay } from "../../lib/dates";
import { useTheme } from "../../lib/theme";
import type { MoneyNote } from "../../lib/types";
import { Avatar } from "../Avatar";
import { Tap } from "../Tap";

/**
 * One settled money note as a compact row: a small avatar, the name, the
 * amount and a muted line such as "Shirt, comb… · settled 14 Oct". It has
 * no buttons of its own; the screen decides what a tap and a long-press do.
 */
export function SettledNoteRow({
  note,
  busy,
  divider,
  onPress,
  onLongPress,
}: {
  note: MoneyNote;
  /** Dimmed while a change to this note is being saved. */
  busy?: boolean;
  /** A hairline above the row; off for the first row. */
  divider?: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const theme = useTheme();
  const lent = note.direction === "lent";
  const amount = formatMoney(note.amount, note.currency);
  const what = note.description?.trim() || (lent ? "You lent" : "You borrowed");
  const when = note.settledAt
    ? `settled ${formatDay(note.settledAt, { day: "numeric", month: "short" })}`
    : "settled";

  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${note.personName}, ${lent ? "paid you back" : "you paid back"} ${amount}, ${what}, ${when}`}
      accessibilityHint={
        note.mirrored ? "Shows what you can do with this note" : "Opens the note editor. Long-press for more."
      }
      accessibilityState={{ busy: !!busy }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 54,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        borderTopColor: theme.glass.stroke,
        opacity: busy ? 0.45 : pressed ? 0.65 : 1,
      })}
    >
      <Avatar name={note.personName} seed={note.linkedUserId ?? note.personName} size="sm" decorative />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>
            {note.personName}
          </Text>
          <Text style={{ color: theme.ink.secondary, fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
            {amount}
          </Text>
        </View>
        {/* Two Texts so a long description is the part that gets cut, never the date. */}
        <View style={{ flexDirection: "row", marginTop: 1 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.muted, fontSize: 12 }}>
            {what}
          </Text>
          <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 12 }}>
            {` · ${when}`}
          </Text>
        </View>
      </View>
    </Tap>
  );
}
