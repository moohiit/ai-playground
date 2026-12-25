import type { ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

/**
 * A glass icon tile tinted with an accent, in the same family as
 * CategoryBadge: the colour at low alpha, a brighter top rim. Give it an
 * emoji or an SVG icon. Decorative.
 */
export function IconTile({
  color,
  size = 44,
  emoji,
  children,
  style,
}: {
  color: string;
  size?: number;
  emoji?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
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
      {emoji ? (
        <Text allowFontScaling={false} style={{ color: "#fff", fontSize: size * 0.48, lineHeight: size * 0.6 }}>
          {emoji}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}
