import { useEffect } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewProps,
} from "react-native-keyboard-controller";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { theme } from "../lib/theme";
import { Glass, GlassButton } from "./glass";

export const BRAND_GRADIENT = ["#6366f1", "#7c3aed", "#db2777"] as const;

/**
 * Text input with a FORCED light text color.
 *
 * NativeWind (v4) does not reliably apply `text-*` color classes to the typed
 * text of a `<TextInput>` on Android — the text falls back to near-black and is
 * invisible on our dark background. Setting `color` via the `style` prop always
 * wins, so every input stays legible regardless of NativeWind's quirks. Callers
 * keep passing `className` for layout/border; only the text color is pinned.
 */
export function Input({
  className,
  style,
  ...props
}: TextInputProps & { className?: string }) {
  return (
    <TextInput
      selectionColor="#6366f1"
      {...props}
      // Placed AFTER {...props} so it overrides the dim per-screen values
      // (#71717a / #52525b) that were nearly invisible on the dark background.
      // zinc-200 is near-white so the hint is clearly visible; the typed text
      // below is pure-ish white (#f4f4f5), a touch brighter still.
      placeholderTextColor="#e4e4e7"
      className={className}
      style={[{ color: "#f4f4f5" }, style]}
    />
  );
}

/**
 * Screen wrapper that keeps the focused input above the keyboard on BOTH
 * platforms (auto-scrolls it into view). Drop-in replacement for a
 * `KeyboardAvoidingView` + `ScrollView` pairing. Requires `<KeyboardProvider>`
 * at the app root (see app/_layout.tsx).
 */
export function KeyboardAwareScreen({
  children,
  ...props
}: KeyboardAwareScrollViewProps) {
  return (
    <KeyboardAwareScrollView
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...props}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

/** One slowly drifting glow of the aurora. */
function AuroraBlob({
  id,
  color,
  size,
  from,
  to,
  duration,
  opacity,
}: {
  id: string;
  color: string;
  size: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  duration: number;
  opacity: number;
}) {
  const reduce = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    t.value = withRepeat(
      withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
  }, [reduce, duration, t]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: from.x + (to.x - from.x) * t.value },
      { translateY: from.y + (to.y - from.y) * t.value },
      { scale: 1 + 0.1 * t.value },
    ],
  }));
  return (
    <Animated.View style={[{ position: "absolute", width: size, height: size }, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={color} stopOpacity={opacity} />
            <Stop offset="100%" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The aurora every screen sits on: four glows (indigo, cyan, pink, violet)
 * drifting slowly over near-black, which is what gives the glass panes
 * something to refract. Motion stops when the OS asks for reduced motion.
 * Drop as the first child of a screen; render content above it.
 */
export function AppBackground() {
  const { width: w, height: h } = useWindowDimensions();
  const big = Math.max(w, h);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg }]}>
      <AuroraBlob
        id="aurora-indigo"
        color={theme.accent.indigo}
        size={big * 0.95}
        from={{ x: -big * 0.35, y: -big * 0.3 }}
        to={{ x: -big * 0.1, y: -big * 0.18 }}
        duration={19000}
        opacity={0.42}
      />
      <AuroraBlob
        id="aurora-cyan"
        color={theme.accent.cyan}
        size={big * 0.7}
        from={{ x: w - big * 0.35, y: h * 0.12 }}
        to={{ x: w - big * 0.55, y: h * 0.22 }}
        duration={23000}
        opacity={0.18}
      />
      <AuroraBlob
        id="aurora-pink"
        color={theme.accent.pink}
        size={big * 0.75}
        from={{ x: w - big * 0.25, y: -big * 0.25 }}
        to={{ x: w - big * 0.45, y: -big * 0.12 }}
        duration={27000}
        opacity={0.2}
      />
      <AuroraBlob
        id="aurora-violet"
        color={theme.accent.violet}
        size={big * 0.9}
        from={{ x: -big * 0.2, y: h - big * 0.35 }}
        to={{ x: w * 0.1, y: h - big * 0.5 }}
        duration={31000}
        opacity={0.22}
      />
      {/* Keeps long lists legible: the lower half settles toward black. */}
      <LinearGradient
        colors={["rgba(4,5,11,0)", "rgba(4,5,11,0.55)"]}
        start={{ x: 0, y: 0.35 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/** Primary action button: the brand aurora under glass, with a spring and a haptic. */
export function GradientButton({
  label,
  onPress,
  disabled,
  loading,
  size = "lg",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  size?: "lg" | "sm";
}) {
  return (
    <GlassButton
      prominent
      size={size}
      label={loading ? undefined : label}
      icon={loading ? <ActivityIndicator color="#fff" /> : undefined}
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={onPress}
    />
  );
}

/** A hero pane: glass with a faint indigo wash. */
export function GradientHero({ children }: { children: React.ReactNode }) {
  return (
    <Glass radius={theme.radius.lg} tint="rgba(99,102,241,0.10)" style={{ padding: 20 }}>
      {children}
    </Glass>
  );
}
