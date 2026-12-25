import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useReducedMotion } from "react-native-reanimated";
import { haptic } from "../../lib/haptics";
import { ChevronLeft, type LucideIcon } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { Glass } from "../glass";
import { BRAND_GRADIENT } from "../ui";

import { Tap } from "../Tap";
/** A round glass back button with a full 44px target. */
export function BackButton({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      <Glass
        native
        interactive
        radius={22}
        style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      >
        <ChevronLeft size={24} color={theme.ink.primary} strokeWidth={2.25} style={{ marginLeft: -2 }} />
      </Glass>
    </Tap>
  );
}

/**
 * The top of a screen: an optional back button, a large title with a line
 * of context under it, and room for one or two header buttons. `icon` puts
 * a small accent glyph before the title.
 */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  right,
  icon: Icon,
  iconColor,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  /** A decorative Lucide icon before the title. */
  icon?: LucideIcon;
  /** Defaults to the violet accent. */
  iconColor?: string;
}) {
  const theme = useTheme();
  const titleSize = onBack ? 24 : 30;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 10,
      }}
    >
      {onBack ? <BackButton onPress={onBack} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {Icon ? (
            <Icon
              size={Math.round(titleSize * 0.8)}
              color={iconColor ?? theme.accent.violet}
              strokeWidth={2.25}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          ) : null}
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: theme.ink.primary,
              fontSize: titleSize,
              fontWeight: "800",
              letterSpacing: -0.5,
            }}
          >
            {title}
          </Text>
        </View>
        {subtitle ? (
          <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 12, marginTop: 1 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{right}</View> : null}
    </View>
  );
}

/**
 * A capsule button for screen headers and card actions: glass, at least
 * 44px tall, with a light press haptic. `prominent` lights it with the
 * brand gradient for the screen's main action.
 */
export function HeaderButton({
  label,
  icon: Icon,
  onPress,
  prominent,
  disabled,
  tone,
  compact,
  accessibilityLabel,
  style,
}: {
  label: string;
  /** A Lucide icon before the label (decorative; the label is read out). */
  icon?: LucideIcon;
  onPress: () => void;
  prominent?: boolean;
  disabled?: boolean;
  /** A colour washed through the glass, e.g. amber for "Post now". */
  tone?: string;
  /** A smaller capsule for inside cards; still a 44px target via hitSlop. */
  compact?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const height = compact ? 34 : 44;
  const slop = (44 - height) / 2;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={slop > 0 ? { top: slop, bottom: slop, left: 4, right: 4 } : undefined}
      onPress={() => {
        haptic.press();
        onPress();
      }}
      style={({ pressed }) => [
        {
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale: pressed && !reduce ? 0.96 : 1 }],
        },
        style,
      ]}
    >
      <View style={{ borderRadius: theme.radius.pill, overflow: "hidden" }}>
        {prominent ? (
          <LinearGradient
            colors={BRAND_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {/* In-card buttons repeat down a list, so they are drawn rather than real glass. */}
        <Glass
          native={!compact}
          interactive
          radius={theme.radius.pill}
          variant={prominent ? "clear" : "regular"}
          tint={!prominent && tone ? `${tone}2e` : undefined}
          style={{
            minHeight: height,
            paddingHorizontal: compact ? 12 : 16,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
          }}
        >
          {Icon ? (
            <Icon
              size={compact ? 13 : 15}
              color={!prominent && tone ? tone : theme.ink.primary}
              strokeWidth={2.5}
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              color: !prominent && tone ? tone : theme.ink.primary,
              fontSize: compact ? 12 : 13,
              fontWeight: "700",
            }}
          >
            {label}
          </Text>
        </Glass>
      </View>
    </Tap>
  );
}

/** A small uppercase label over a group of rows, with an optional action on the right. */
export function SectionLabel({
  children,
  action,
}: {
  children: string;
  action?: { label: string; onPress: () => void };
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 4,
        minHeight: 28,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{
          color: theme.ink.muted,
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 1,
          textTransform: "uppercase",
        }}
      >
        {children}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            haptic.select();
            action.onPress();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 12, right: 8 }}
        >
          <Text style={{ color: theme.accent.violet, fontSize: 12, fontWeight: "700" }}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
