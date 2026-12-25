// Shared report-filter controls. These lived in app/(tabs)/reports.tsx, but
// expo-router route files shouldn't carry extra exports, and importing them
// from components/ created an app → components → app cycle.
import { Text, View } from "react-native";
import { localISODate, formatDay } from "../lib/dates";
import { theme, useTheme } from "../lib/theme";
import { ChoiceChip } from "./screens/ChoiceChip";
import { PickerField } from "./screens/SheetFrame";

export type QuickRange =
  | "all"
  | "this-month"
  | "last-30"
  | "last-90"
  | "this-year"
  | "custom";

export function quickRangeToDates(r: QuickRange): { from: string; to: string } {
  if (r === "all" || r === "custom") return { from: "", to: "" };
  const now = new Date();
  const to = localISODate(now);
  const start = new Date(now);
  if (r === "this-month") start.setDate(1);
  else if (r === "last-30") start.setDate(start.getDate() - 30);
  else if (r === "last-90") start.setDate(start.getDate() - 90);
  else if (r === "this-year") start.setMonth(0, 1);
  return { from: localISODate(start), to };
}

export function DateField({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text
        style={{
          color: theme.ink.muted,
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 0.9,
          textTransform: "uppercase",
        }}
      >
        {label}
      </Text>
      <PickerField
        value={value ? formatDay(value) : ""}
        placeholder="Any date"
        onPress={onPress}
        accessibilityLabel={`${label} date`}
      />
    </View>
  );
}

/** A filter chip. Pass `category` to lead with that category's icon. */
export function Chip({
  label,
  active,
  onPress,
  category,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  category?: string;
}) {
  return (
    <ChoiceChip label={label} active={active} onPress={onPress} category={category} capitalize />
  );
}
