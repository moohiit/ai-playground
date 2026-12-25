import { useEffect, useId, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, G, LinearGradient, Stop } from "react-native-svg";
import { theme, useTheme } from "../lib/theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * A progress ring (e.g. spend against budget). `value` is a fraction: 0.4
 * draws 40%, 1 a full ring; past 1 the ring is full and turns rose. The arc
 * sweeps in on mount and eases to new values; reduced motion jumps there.
 * Children sit in the centre.
 */
export function Ring({
  value,
  size = 148,
  stroke = 12,
  colors,
  warnAt,
  trackColor = "rgba(255,255,255,0.08)",
  duration = 900,
  children,
  accessibilityLabel,
  style,
}: {
  value: number;
  size?: number;
  stroke?: number;
  /** Gradient along the arc while under 1. Default cyan → violet. */
  colors?: readonly [string, string];
  /** From this fraction (e.g. 0.85) the arc turns amber, before going rose past 1. */
  warnAt?: number;
  trackColor?: string;
  duration?: number;
  children?: ReactNode;
  /** e.g. "Spent 72% of budget". Without it the ring is decorative. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const target = Math.min(safe, 1);
  const over = safe > 1;
  const [from, to] = over
    ? [theme.money.owe, theme.money.owe]
    : warnAt !== undefined && safe >= warnAt
      ? [theme.accent.amber, theme.money.owe]
      : (colors ?? [theme.accent.cyan, theme.accent.violet]);

  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const progress = useSharedValue(reduce ? target : 0);

  useEffect(() => {
    progress.value = reduce
      ? target
      : withTiming(target, { duration, easing: Easing.out(Easing.cubic) });
  }, [target, reduce, duration, progress]);

  const arc = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progress.value),
  }));

  const gradientId = `ring-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const percent = Math.round(safe * 100);

  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "progressbar" : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        accessibilityLabel ? { min: 0, max: Math.max(100, percent), now: percent } : undefined
      }
      style={[{ width: size, height: size }, style]}
    >
      <Svg
        width={size}
        height={size}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <G rotation={-90} originX={size / 2} originY={size / 2}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={trackColor}
            strokeWidth={stroke}
            fill="none"
          />
          {/* A round cap would leave a dot at 0, so the arc only draws when there is some. */}
          {target > 0 ? (
            <AnimatedCircle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={`url(#${gradientId})`}
              strokeWidth={stroke}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              animatedProps={arc}
            />
          ) : null}
        </G>
      </Svg>
      <View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
      >
        {children}
      </View>
    </View>
  );
}
