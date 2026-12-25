import { useEffect } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { GlassView } from "expo-glass-effect";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";
import { useKeyboardState } from "react-native-keyboard-controller";
import { haptic } from "../lib/haptics";
import { theme, useTheme } from "../lib/theme";
import { hasNativeGlass } from "./glass";

const SIZE = 60;
const GAP = 14;

/**
 * Distance from the bottom of the window to the top of the native tab bar.
 *
 * The bar is native (NativeTabs), so its height never reaches JS; these are
 * the platform's own figures:
 * - iOS 26: a floating Liquid Glass capsule about 62pt tall, lifted off the
 *   home indicator (or 16pt off the edge on home-button phones).
 * - Older iOS: the classic 49pt bar on top of the home-indicator inset.
 * - iPadOS 18+: the tab bar lives at the top, so nothing to clear.
 * - Android: the Material 3 navigation bar is 80dp, padded by the system
 *   navigation-bar inset.
 */
export function tabBarClearance(insets: EdgeInsets): number {
  if (Platform.OS === "android") return insets.bottom + 80;
  if (Platform.OS !== "ios") return insets.bottom;
  const major = parseInt(String(Platform.Version), 10) || 0;
  if (Platform.isPad && major >= 18) return insets.bottom;
  if (major >= 26) return Math.max(insets.bottom, 16) + 62;
  return insets.bottom + 49;
}

/**
 * The one way in for a new entry: a brand-gradient glass "+" floating above
 * the tab bar on every tab. It springs on press, ticks a haptic, and steps
 * aside (fades and shrinks) while the keyboard is up or when `hidden`.
 */
export function AddFab({ onPress, hidden }: { onPress: () => void; hidden?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardState((s) => s.isVisible);
  const reduce = useReducedMotion();
  const show = !hidden && !keyboardUp;

  const shown = useSharedValue(reduce ? 1 : 0);
  const press = useSharedValue(1);
  const turn = useSharedValue(0);

  useEffect(() => {
    shown.value = reduce
      ? withTiming(show ? 1 : 0, { duration: 120 })
      : withSpring(show ? 1 : 0, { damping: 16, stiffness: 220, mass: 0.7 });
  }, [show, reduce, shown]);

  const outer = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [
      { translateY: (1 - shown.value) * 24 },
      { scale: (0.6 + 0.4 * shown.value) * press.value },
    ],
  }));
  const glyph = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 90}deg` }],
  }));

  return (
    <Animated.View
      pointerEvents={show ? "box-none" : "none"}
      style={[
        styles.anchor,
        { bottom: tabBarClearance(insets) + GAP, right: insets.right + 20 },
        outer,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add expense"
        accessibilityHint="Opens a new expense or income entry"
        accessibilityElementsHidden={!show}
        importantForAccessibility={show ? "auto" : "no-hide-descendants"}
        hitSlop={6}
        onPressIn={() => {
          if (reduce) return;
          press.value = withSpring(0.9, theme.spring);
          turn.value = withSpring(1, theme.spring);
        }}
        onPressOut={() => {
          press.value = withSpring(1, theme.spring);
          turn.value = withSpring(0, theme.spring);
        }}
        onPress={() => {
          haptic.press();
          onPress();
        }}
        style={styles.shadow}
      >
        <View style={styles.circle}>
          <LinearGradient
            colors={t.brandGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {hasNativeGlass ? (
            <GlassView
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { borderRadius: SIZE / 2 }]}
              glassEffectStyle="clear"
              isInteractive
            />
          ) : (
            // Drawn rim where the real material is missing: light on the top
            // edge fading down, as on the other glass controls.
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(255,255,255,0.38)", "rgba(255,255,255,0.06)", "rgba(255,255,255,0)"]}
              locations={[0, 0.45, 1]}
              style={StyleSheet.absoluteFill}
            />
          )}
          <View pointerEvents="none" style={styles.rim} />
          <Animated.View pointerEvents="none" style={[styles.plus, glyph]}>
            <View style={styles.barH} />
            <View style={styles.barV} />
          </Animated.View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", width: SIZE, height: SIZE },
  shadow: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    shadowColor: "#7c3aed",
    shadowOpacity: 0.55,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  circle: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  rim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: SIZE / 2,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: "rgba(255,255,255,0.22)",
    borderTopColor: "rgba(255,255,255,0.55)",
  },
  plus: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  barH: { position: "absolute", width: 24, height: 3, borderRadius: 2, backgroundColor: "#fff" },
  barV: { position: "absolute", width: 3, height: 24, borderRadius: 2, backgroundColor: "#fff" },
});
