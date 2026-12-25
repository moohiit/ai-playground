import { useEffect } from "react";
import {
  StyleSheet,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { theme, useTheme } from "../lib/theme";
import { Glass } from "./glass";

/**
 * A placeholder block with a soft light sweeping across it — the stand-in
 * for content that is still loading. Static under reduced motion. Hidden
 * from screen readers; the card/list wrappers announce "Loading" once.
 */
export function Skeleton({
  width = "100%",
  height = 14,
  radius = 8,
  style,
}: {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const w = useSharedValue(0);
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    t.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1, false);
    return () => cancelAnimation(t);
  }, [reduce, t]);

  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -w.value + t.value * w.value * 2 }],
  }));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e: LayoutChangeEvent) => {
        w.value = e.nativeEvent.layout.width;
      }}
      style={[
        {
          width,
          height,
          borderRadius: radius,
          overflow: "hidden",
          backgroundColor: "rgba(255,255,255,0.07)",
        },
        style,
      ]}
    >
      {reduce ? null : (
        <Animated.View style={[StyleSheet.absoluteFill, sweep]}>
          <LinearGradient
            colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.13)", "rgba(255,255,255,0)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
}

/** One list row: icon tile, two lines of text, an amount on the right. */
export function SkeletonRow({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }, style]}>
      <Skeleton width={40} height={40} radius={13} />
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton width="62%" height={13} />
        <Skeleton width="38%" height={10} />
      </View>
      <Skeleton width={64} height={14} />
    </View>
  );
}

/** A glass card in its loading state: a label, a big number and a few lines. */
export function SkeletonCard({
  lines = 2,
  style,
}: {
  lines?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      style={style}
    >
      <Glass radius={theme.radius.lg} style={{ padding: 18, gap: 12 }}>
        <Skeleton width="34%" height={11} />
        <Skeleton width="58%" height={28} radius={10} />
        {Array.from({ length: Math.max(0, lines) }, (_, i) => (
          <Skeleton key={i} width={i % 2 === 0 ? "88%" : "70%"} height={11} />
        ))}
      </Glass>
    </View>
  );
}

/** A glass list of placeholder rows, optionally under a day-header bar. */
export function SkeletonList({
  rows = 5,
  header = true,
  style,
}: {
  rows?: number;
  header?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      style={[{ gap: 10 }, style]}
    >
      {header ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 }}>
          <Skeleton width={84} height={12} />
          <Skeleton width={56} height={12} />
        </View>
      ) : null}
      <Glass radius={theme.radius.lg} style={{ paddingHorizontal: 14, paddingVertical: 2 }}>
        {Array.from({ length: Math.max(1, rows) }, (_, i) => (
          <SkeletonRow
            key={i}
            style={
              i > 0
                ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.glass.stroke }
                : undefined
            }
          />
        ))}
      </Glass>
    </View>
  );
}
