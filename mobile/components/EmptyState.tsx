import { useEffect, useId } from "react";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { theme, useTheme } from "../lib/theme";
import { Glass, GlassButton } from "./glass";

export type EmptyAction = { label: string; onPress: () => void };

/**
 * A friendly "nothing here yet": a large emoji in a glowing glass circle, a
 * title, a line of help and at most one primary action. The emoji floats
 * gently unless the OS asks for reduced motion.
 */
export function EmptyState({
  emoji,
  title,
  text,
  action,
  tone = theme.accent.violet,
  compact,
  style,
}: {
  emoji: string;
  title: string;
  text?: string;
  action?: EmptyAction;
  /** Colour of the glow behind the circle. */
  tone?: string;
  /** Smaller circle and padding, for use inside a card or tab. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const gradientId = `empty-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const circle = compact ? 76 : 104;
  const glow = circle * 1.9;
  const bob = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    bob.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(bob);
  }, [reduce, bob]);

  const floating = useAnimatedStyle(() => ({
    transform: [{ translateY: -5 * bob.value }],
  }));

  return (
    <View
      style={[
        { alignItems: "center", paddingVertical: compact ? 20 : 36, paddingHorizontal: 24 },
        style,
      ]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ width: glow, height: glow, alignItems: "center", justifyContent: "center", marginVertical: -(glow - circle) / 2 }}
      >
        <Svg width={glow} height={glow} style={{ position: "absolute" }}>
          <Defs>
            <RadialGradient id={gradientId} cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={tone} stopOpacity={0.45} />
              <Stop offset="55%" stopColor={tone} stopOpacity={0.12} />
              <Stop offset="100%" stopColor={tone} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={glow} height={glow} fill={`url(#${gradientId})`} />
        </Svg>
        <Animated.View style={floating}>
          <Glass
            native
            radius={circle / 2}
            tint={`${tone}1f`}
            style={{ width: circle, height: circle, alignItems: "center", justifyContent: "center" }}
          >
            <Text allowFontScaling={false} style={{ fontSize: circle * 0.44, lineHeight: circle * 0.56 }}>
              {emoji}
            </Text>
          </Glass>
        </Animated.View>
      </View>

      <Text
        accessibilityRole="header"
        style={{
          marginTop: compact ? 14 : 20,
          color: theme.ink.primary,
          fontSize: compact ? 16 : 19,
          fontWeight: "700",
          textAlign: "center",
        }}
      >
        {title}
      </Text>
      {text ? (
        <Text
          style={{
            marginTop: 6,
            maxWidth: 300,
            color: theme.ink.secondary,
            fontSize: compact ? 13 : 14,
            lineHeight: compact ? 18 : 20,
            textAlign: "center",
          }}
        >
          {text}
        </Text>
      ) : null}
      {action ? (
        <GlassButton
          prominent
          size="lg"
          label={action.label}
          onPress={action.onPress}
          style={{ marginTop: compact ? 16 : 22 }}
        />
      ) : null}
    </View>
  );
}
