import { View } from "react-native";
import { haptic } from "../../lib/haptics";
import { CalendarDays, X } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { ChoiceChip } from "../screens/ChoiceChip";
import { Tap } from "../Tap";
import { dueLabel, shiftDay } from "./organize";

/**
 * Quick due dates for a new to-do: Today, Tomorrow, or pick one. The chosen
 * date is the lit chip; tapping it again, or the ×, removes it.
 *
 * `value` and `today` are local "YYYY-MM-DD" days ("" for no date).
 */
export function DueChips({
  value,
  today,
  onChange,
  onPick,
}: {
  value: string;
  today: string;
  onChange: (day: string) => void;
  /** Opens the screen's date picker. */
  onPick: () => void;
}) {
  const theme = useTheme();
  const tomorrow = shiftDay(today, 1);
  const other = value !== "" && value !== today && value !== tomorrow;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <ChoiceChip
        label="Today"
        active={value === today}
        onPress={() => onChange(value === today ? "" : today)}
      />
      <ChoiceChip
        label="Tomorrow"
        active={value === tomorrow}
        onPress={() => onChange(value === tomorrow ? "" : tomorrow)}
      />
      <ChoiceChip
        label={other ? dueLabel(value, today) : "Pick a date"}
        icon={CalendarDays}
        active={other}
        onPress={onPick}
      />
      {value !== "" ? (
        // An icon, not the word "Clear": the three chips fill the row on most phones.
        <Tap
          accessibilityRole="button"
          accessibilityLabel="Clear due date"
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          onPress={() => {
            haptic.select();
            onChange("");
          }}
          style={({ pressed }) => ({
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.glass.fillStrong,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <X size={15} color={theme.ink.secondary} strokeWidth={2.5} />
        </Tap>
      ) : null}
    </View>
  );
}
