import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { iconInk } from "../../lib/colors";
import type { LucideIcon } from "../../lib/icons";
import { useTheme } from "../../lib/theme";

/**
 * A glass icon tile tinted with an accent, in the same family as
 * CategoryBadge: the colour at low alpha, a brighter top rim. Give it a
 * Lucide icon (drawn in the accent) or any other children. Decorative.
 */
export function IconTile({
  color,
  size = 44,
  icon: Icon,
  children,
  style,
}: {
  color: string;
  size?: number;
  icon?: LucideIcon;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const radius = Math.round(size * 0.32);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: `${color}2b`,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: `${color}55`,
          borderTopColor: `${color}aa`,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={["rgba(255,255,255,0.16)", "rgba(255,255,255,0)"]}
        locations={[0, 0.6]}
        style={StyleSheet.absoluteFill}
      />
      {Icon ? (
        <Icon size={Math.round(size * 0.48)} color={iconInk(color, theme.scheme)} strokeWidth={2} />
      ) : (
        children
      )}
    </View>
  );
}
