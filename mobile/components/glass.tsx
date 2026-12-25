import type { ReactNode } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { haptic } from "../lib/haptics";
import { theme, useTheme, type Theme } from "../lib/theme";

/**
 * Real Liquid Glass only where iOS 26 offers it — and only when the API is
 * actually present (some iOS 26 betas shipped without it and crashed on use).
 * Everywhere else the panes are drawn: a blur on older iOS, a translucent
 * fill on Android (its real-time blur is costly and uneven across devices).
 */
const NATIVE_GLASS = (() => {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
})();

export const hasNativeGlass = NATIVE_GLASS;

type GlassProps = {
  children?: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** A colour washed through the glass, e.g. an accent at low alpha. */
  tint?: ColorValue;
  /** "clear" is the lighter, more see-through variant. */
  variant?: "regular" | "clear";
  /** iOS 26: the glass reacts to touch (lensing, shimmer). */
  interactive?: boolean;
  /**
   * Real Liquid Glass (iOS 26) / blur. Apple reserves the material for the
   * layer that floats ABOVE content — bars, buttons, controls, sheets — so
   * only those opt in. Content cards (the default) are drawn: a translucent
   * pane with a lit rim, which is cheap in long lists and lets the aurora
   * show through.
   */
  native?: boolean;
};

/** The glass surface itself, drawn behind a pane's content. */
function GlassLayer({
  radius,
  tint,
  variant = "regular",
  interactive,
  native,
  bare,
}: Pick<GlassProps, "radius" | "tint" | "variant" | "interactive" | "native"> & {
  /**
   * Only the lit rim, no frost: for glass laid over a brand gradient in light
   * mode, where a white fill would wash out the gradient and its white label.
   */
  bare?: boolean;
}) {
  const t = useTheme();
  // Over a saturated gradient the dark set's white rim reads in both schemes.
  if (bare) return <GlassRim radius={radius} t={theme} />;
  if (native && NATIVE_GLASS) {
    return (
      <GlassView
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        glassEffectStyle={variant}
        tintColor={tint}
        isInteractive={interactive}
      />
    );
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius }]}>
      {native && Platform.OS === "ios" ? (
        <BlurView
          style={StyleSheet.absoluteFill}
          intensity={variant === "clear" ? 24 : 40}
          tint={t.glass.blurTint}
        />
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor:
                native && variant !== "clear" ? t.glass.fillStrong : t.glass.fill,
            },
          ]}
        />
      )}
      {tint ? <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null}
      <GlassRim radius={radius} t={t} />
    </View>
  );
}

/** The rim: light catching the top edge, fading down the pane, and its outline. */
function GlassRim({ radius, t }: { radius?: number; t: Theme }) {
  return (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={t.glass.sheen}
        locations={[0, 0.35, 1]}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius,
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: t.glass.stroke,
            borderTopColor: t.glass.rim,
          },
        ]}
      />
    </>
  );
}

/** A glass pane. Use for cards, sheets and grouped rows. */
export function Glass({
  children,
  className,
  style,
  radius = theme.radius.lg,
  tint,
  variant,
  interactive,
  native,
}: GlassProps) {
  return (
    <View className={className} style={[{ borderRadius: radius, overflow: "hidden" }, style]}>
      <GlassLayer
        radius={radius}
        tint={tint}
        variant={variant}
        interactive={interactive}
        native={native}
      />
      {children}
    </View>
  );
}

/**
 * A pressable glass button with a spring and a light haptic. `prominent`
 * adds the brand aurora behind the glass for primary actions.
 */
export function GlassButton({
  label,
  icon,
  onPress,
  disabled,
  prominent,
  size = "md",
  style,
  accessibilityLabel,
}: {
  label?: string;
  icon?: ReactNode;
  onPress?: PressableProps["onPress"];
  disabled?: boolean;
  prominent?: boolean;
  size?: "sm" | "md" | "lg";
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const pad = size === "lg" ? 16 : size === "sm" ? 8 : 12;
  const font = size === "lg" ? 15 : size === "sm" ? 12 : 14;
  // Light glass would frost over the gradient; there it gets only the rim.
  const bare = prominent && t.scheme === "light";

  return (
    <Animated.View style={[animated, { opacity: disabled ? 0.5 : 1 }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        // Small and medium buttons are under 44pt tall; the slop makes up the rest.
        hitSlop={size === "lg" ? undefined : size === "sm" ? 8 : 4}
        onPressIn={() => {
          if (!reduce) scale.value = withSpring(0.96, theme.spring);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, theme.spring);
        }}
        onPress={(e) => {
          haptic.press();
          onPress?.(e);
        }}
      >
        <View style={{ borderRadius: theme.radius.pill, overflow: "hidden" }}>
          {prominent ? (
            <LinearGradient
              colors={t.brandGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <GlassLayer
            radius={theme.radius.pill}
            variant={prominent ? "clear" : "regular"}
            interactive
            native
            bare={bare}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              paddingVertical: pad,
              paddingHorizontal: pad + 8,
            }}
          >
            {icon}
            {label ? (
              <Text
                style={{
                  color: prominent ? t.ink.onAccent : t.ink.primary,
                  fontWeight: "700",
                  fontSize: font,
                }}
              >
                {label}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** A small glass capsule for tags, filters and status. */
export function GlassPill({
  label,
  active,
  onPress,
  tone,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  /** Accent colour when active. */
  tone?: string;
}) {
  const t = useTheme();
  const color = tone ?? t.accent.violet;
  const body = (
    <Glass
      native
      radius={theme.radius.pill}
      variant="clear"
      tint={active ? `${color}33` : undefined}
      style={{ paddingHorizontal: 14, paddingVertical: 7 }}
    >
      <Text
        style={{
          color: active ? t.ink.primary : t.ink.secondary,
          fontSize: 12,
          fontWeight: active ? "700" : "500",
        }}
      >
        {label}
      </Text>
    </Glass>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      // The capsule is about 30pt tall; reach 44 without changing its look.
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      onPress={() => {
        haptic.select();
        onPress();
      }}
    >
      {body}
    </Pressable>
  );
}

/**
 * A glass segmented control: one native-glass capsule, the selected segment
 * lit from inside. Selecting is a light haptic tick.
 */
export function GlassSegmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const t = useTheme();
  const light = t.scheme === "light";
  return (
    <Glass native radius={theme.radius.pill} style={{ padding: 4 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => {
                if (!on) haptic.select();
                onChange(o.id);
              }}
              style={[
                {
                  flex: 1,
                  borderRadius: theme.radius.pill,
                  paddingVertical: 9,
                  backgroundColor: on ? t.glass.selected : "transparent",
                  borderWidth: on ? StyleSheet.hairlineWidth * 2 : 0,
                  borderColor: t.glass.selectedRim,
                },
                // In daylight the lit segment lifts off the capsule, as UIKit's does.
                on && light ? styles.liftedSegment : null,
              ]}
            >
              <Text
                style={{
                  textAlign: "center",
                  fontSize: 13,
                  fontWeight: on ? "700" : "600",
                  color: on ? t.ink.primary : t.ink.muted,
                }}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  liftedSegment: {
    shadowColor: "#1e2246",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
});
