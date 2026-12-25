import { Pressable, Text, View } from "react-native";
import { categoryColor, iconInk } from "../../lib/colors";
import { haptic } from "../../lib/haptics";
import type { LucideIcon } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { CategoryBadge } from "../CategoryBadge";
import { Glass } from "../glass";

import { Tap } from "../Tap";
/**
 * A selectable glass chip for filters and pickers. With `category` it leads
 * with that category's icon tile and lights up in the category's colour.
 * 36px tall, with hit slop to a 44px target.
 */
export function ChoiceChip({
  label,
  active,
  onPress,
  category,
  icon: Icon,
  tone,
  disabled,
  capitalize,
  sublabel,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  /** Shows the category's icon and uses its colour when selected. */
  category?: string;
  /** A Lucide icon before the label, for chips that aren't categories. */
  icon?: LucideIcon;
  /** Accent when selected; defaults to the category colour or violet. */
  tone?: string;
  disabled?: boolean;
  capitalize?: boolean;
  /** A second, smaller line, e.g. an account's balance. */
  sublabel?: string;
}) {
  const theme = useTheme();
  const color = tone ?? (category ? categoryColor(category) : theme.accent.violet);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={sublabel ? `${label}, ${sublabel}` : label}
      accessibilityState={{ selected: active, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => {
        if (!active) haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: disabled ? 0.4 : pressed ? 0.8 : 1 })}
    >
      <Glass
        radius={theme.radius.pill}
        variant="clear"
        tint={active ? `${color}30` : undefined}
        style={{
          minHeight: 36,
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          paddingLeft: category ? 4 : 14,
          paddingRight: 14,
          paddingVertical: sublabel ? 5 : 0,
          borderWidth: active ? 1 : 0,
          borderColor: active ? `${color}88` : "transparent",
        }}
      >
        {category ? <CategoryBadge category={category} size="sm" style={{ borderRadius: 14 }} /> : null}
        {Icon ? (
          <Icon size={15} color={iconInk(color, theme.scheme)} strokeWidth={2.25} />
        ) : null}
        <View>
          <Text
            numberOfLines={1}
            style={{
              color: active ? theme.ink.primary : theme.ink.secondary,
              fontSize: 13,
              fontWeight: active ? "700" : "600",
              textTransform: capitalize ? "capitalize" : "none",
            }}
          >
            {label}
          </Text>
          {sublabel ? (
            <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 11 }}>
              {sublabel}
            </Text>
          ) : null}
        </View>
      </Glass>
    </Tap>
  );
}
