import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { categoryColor, categoryIcon } from "../lib/colors";
import { theme, useTheme } from "../lib/theme";

const SIZES = {
  sm: { box: 28, glyph: 14, radius: 9, font: 12 },
  md: { box: 40, glyph: 20, radius: 13, font: 13 },
  lg: { box: 52, glyph: 26, radius: 16, font: 15 },
} as const;

/**
 * A category's emoji in a rounded tile tinted with its colour. The tile is
 * decorative (screen readers skip it); pass `label` to show the name beside
 * it — `true` for the category itself, or any string.
 */
export function CategoryBadge({
  category,
  size = "md",
  label,
  style,
}: {
  category: string;
  size?: keyof typeof SIZES;
  label?: boolean | string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const s = SIZES[size];
  const color = categoryColor(category);
  const text = label === true ? category : label || null;

  const tile = (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width: s.box,
          height: s.box,
          borderRadius: s.radius,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: `${color}26`,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: `${color}55`,
          borderTopColor: `${color}99`,
        },
        text ? null : style,
      ]}
    >
      {/* Icons, not text: scaling them would spill out of the fixed tile. */}
      <Text allowFontScaling={false} style={{ fontSize: s.glyph, lineHeight: s.glyph * 1.25 }}>
        {categoryIcon(category)}
      </Text>
    </View>
  );

  if (!text) return tile;
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 10 }, style]}>
      {tile}
      <Text
        numberOfLines={1}
        style={{ flexShrink: 1, color: theme.ink.secondary, fontSize: s.font, fontWeight: "600" }}
      >
        {text}
      </Text>
    </View>
  );
}
