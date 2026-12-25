import { memo } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { haptic } from "../lib/haptics";
import { theme, useTheme } from "../lib/theme";
import { Delete } from "../lib/icons";

export type PadKey = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "0" | "back";

const ROWS: readonly (readonly PadKey[])[] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "back"],
];

/**
 * One key applied to the typed amount. The text stays a string so a
 * half-typed "12." survives; the rules mirror parseAmount, so whatever the
 * pad produces is always a valid amount (or empty).
 */
export function applyPadKey(
  value: string,
  key: PadKey,
  { decimals = 2, maxDigits = 9 }: { decimals?: number; maxDigits?: number } = {}
): string {
  if (key === "back") return value.slice(0, -1);
  if (key === ".") {
    if (decimals === 0 || value.includes(".")) return value;
    return value === "" ? "0." : `${value}.`;
  }
  const [whole, frac] = value.split(".");
  if (frac !== undefined) return frac.length >= decimals ? value : value + key;
  if (whole === "0") return key;
  return whole.length >= maxDigits ? value : value + key;
}

const KEY_LABEL: Record<PadKey, string> = {
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
  "0": "0",
  ".": "Decimal point",
  back: "Delete",
};

const PadButton = memo(function PadButton({
  k,
  disabled,
  onKey,
  onClear,
}: {
  k: PadKey;
  disabled?: boolean;
  onKey: (k: PadKey) => void;
  onClear: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const lit = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const glow = useAnimatedStyle(() => ({ opacity: lit.value }));

  return (
    <Pressable
      style={{ flex: 1 }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={KEY_LABEL[k]}
      accessibilityHint={k === "back" ? "Long press to clear the amount" : undefined}
      onPressIn={() => {
        lit.value = 1;
        if (!reduce) scale.value = withSpring(0.92, theme.spring);
      }}
      onPressOut={() => {
        lit.value = withTiming(0, { duration: 180 });
        scale.value = withSpring(1, theme.spring);
      }}
      onPress={() => {
        haptic.select();
        onKey(k);
      }}
      onLongPress={
        k === "back"
          ? () => {
              haptic.press();
              onClear();
            }
          : undefined
      }
    >
      <Animated.View
        style={[
          styles.key,
          {
            backgroundColor: t.glass.fill,
            borderColor: t.glass.stroke,
            borderTopColor: t.glass.rim,
          },
          animated,
          disabled && { opacity: 0.4 },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: t.glass.selected }, glow]}
        />
        {k === "back" ? (
          <Delete size={24} color={t.ink.secondary} strokeWidth={2} />
        ) : (
          <Text
            // The pad is a fixed grid; scaling the glyphs would spill them out.
            allowFontScaling={false}
            style={[styles.keyText, { color: t.ink.primary }]}
          >
            {k}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

/**
 * A calculator-style keypad for money: digits, a decimal point and
 * backspace (long-press clears). Each key gives a light selection tick.
 * Used in place of the system keyboard so the amount is always one thumb
 * away and never covered.
 */
export function NumberPad({
  value,
  onChange,
  decimals = 2,
  maxDigits = 9,
  disabled,
  style,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Digits allowed after the point; 0 disables the "." key. */
  decimals?: number;
  /** Digits allowed before the point. */
  maxDigits?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ gap: 10 }, style]}>
      {ROWS.map((row) => (
        <View key={row.join("")} style={{ flexDirection: "row", gap: 10 }}>
          {row.map((k) => (
            <PadButton
              key={k}
              k={k}
              disabled={disabled || (k === "." && decimals === 0)}
              onKey={(key) => onChange(applyPadKey(value, key, { decimals, maxDigits }))}
              onClear={() => onChange("")}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  key: {
    height: 56,
    borderRadius: theme.radius.md,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  keyText: { fontSize: 26, fontWeight: "500", fontVariant: ["tabular-nums"] },
});
