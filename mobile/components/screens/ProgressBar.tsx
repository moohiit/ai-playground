import { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { theme, useTheme } from "../../lib/theme";

/**
 * A slim progress bar with a gradient fill that eases to its value, the
 * linear sibling of Ring. Past 1 it is full and rose; with `warnAt` it turns
 * amber from that fraction. Decorative: say the numbers in nearby text.
 */
export function ProgressBar({
  value,
  colors,
  warnAt,
  height = 8,
  style,
}: {
  value: number;
  colors?: readonly [string, string];
  warnAt?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const target = Math.min(safe, 1);
  const [from, to] =
    safe > 1
      ? [theme.money.owe, theme.money.owe]
      : warnAt !== undefined && safe >= warnAt
        ? [theme.accent.amber, theme.money.owe]
        : (colors ?? [theme.accent.cyan, theme.accent.violet]);

  const progress = useSharedValue(reduce ? target : 0);
  useEffect(() => {
    progress.value = reduce
      ? target
      : withTiming(target, { duration: 800, easing: Easing.out(Easing.cubic) });
  }, [target, reduce, progress]);

  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          height,
          borderRadius: height / 2,
          overflow: "hidden",
          backgroundColor: "rgba(255,255,255,0.08)",
        },
        style,
      ]}
    >
      {target > 0 ? (
        <Animated.View style={[{ height: "100%", borderRadius: height / 2, overflow: "hidden", minWidth: height }, fill]}>
          <LinearGradient
            colors={[from, to]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}
