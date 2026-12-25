import { useEffect, useRef, type ReactNode } from "react";
import {
  Pressable,
  Text,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  type SharedValue,
} from "react-native-reanimated";
import { haptic } from "../lib/haptics";
import type { LucideIcon } from "../lib/icons";
import { theme, useTheme } from "../lib/theme";

export type SwipeAction = {
  label: string;
  /** A Lucide icon drawn in white in the coloured bubble. */
  icon?: LucideIcon;
  /** Bubble colour, e.g. theme.money.owe for delete. */
  color: string;
  onPress: () => void;
};

const ACTION_WIDTH = 76;

// One open row at a time, as in Mail: opening a row closes the last one.
let openRow: SwipeableMethods | null = null;

function ActionButton({
  action,
  progress,
  onPress,
}: {
  action: SwipeAction;
  progress: SharedValue<number>;
  onPress: () => void;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const Icon = action.icon;
  // The row above is translucent glass, so the actions stay invisible until
  // the row starts to move, then grow in with it.
  const reveal = useAnimatedStyle(() => {
    const p = Math.min(Math.max(progress.value, 0), 1);
    return {
      opacity: p,
      transform: [{ scale: reduce ? 1 : 0.6 + 0.4 * p }],
    };
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      onPress={onPress}
      style={{ width: ACTION_WIDTH, alignItems: "center", justifyContent: "center" }}
    >
      <Animated.View style={[{ alignItems: "center", gap: 5 }, reveal]}>
        {Icon ? (
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: action.color,
            }}
          >
            <Icon size={20} color={theme.ink.onAccent} strokeWidth={2.25} />
          </View>
        ) : null}
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={
            Icon
              ? { color: theme.ink.primary, fontSize: 11, fontWeight: "600" }
              : {
                  color: "#ffffff",
                  fontSize: 12,
                  fontWeight: "700",
                  backgroundColor: action.color,
                  borderRadius: 999,
                  overflow: "hidden",
                  paddingHorizontal: 12,
                  paddingVertical: 12,
                }
          }
        >
          {action.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function ActionPanel({
  actions,
  progress,
  methods,
}: {
  actions: readonly SwipeAction[];
  progress: SharedValue<number>;
  methods: SwipeableMethods;
}) {
  // Hidden from screen readers: the same actions are on the row itself (see
  // SwipeRow), and these stay focusable while invisible otherwise.
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row" }}
    >
      {actions.map((a, i) => (
        <ActionButton
          key={`${a.label}-${i}`}
          action={a}
          progress={progress}
          onPress={() => {
            methods.close();
            a.onPress();
          }}
        />
      ))}
    </View>
  );
}

/**
 * A row with actions behind it: swipe right to reveal `leftActions`, left
 * for `rightActions`. A light tick when actions open; the row closes again
 * after one is tapped.
 *
 * Screen readers can't swipe, so always pass `accessibilityLabel`: the row
 * becomes one element whose actions (and `onPress` as the default action)
 * are offered through the VoiceOver actions rotor / TalkBack actions menu.
 * That groups the row's content, so put any secondary buttons in the actions.
 */
export function SwipeRow({
  children,
  leftActions,
  rightActions,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  enabled = true,
  radius = theme.radius.md,
  style,
}: {
  children: ReactNode;
  leftActions?: readonly SwipeAction[];
  rightActions?: readonly SwipeAction[];
  /** The row's main tap, offered to screen readers as the default action. */
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  enabled?: boolean;
  /** Corner radius of the row, so the actions are clipped to the same shape. */
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const ref = useRef<SwipeableMethods>(null);
  const left = leftActions ?? [];
  const right = rightActions ?? [];
  const all = [...left, ...right];

  useEffect(
    () => () => {
      if (openRow && openRow === ref.current) openRow = null;
    },
    []
  );

  const a11yActions = [
    ...(onPress ? [{ name: "activate" as const }] : []),
    ...all.map((a, i) => ({ name: `swipe-action-${i}`, label: a.label })),
  ];
  const onA11yAction = (e: AccessibilityActionEvent) => {
    const name = e.nativeEvent.actionName;
    if (name === "activate") {
      onPress?.();
      return;
    }
    const match = /^swipe-action-(\d+)$/.exec(name);
    if (match) all[Number(match[1])]?.onPress();
  };

  const grouped = !!accessibilityLabel;
  const container = {
    accessible: grouped,
    accessibilityLabel,
    accessibilityHint,
    accessibilityRole: grouped && onPress ? ("button" as const) : undefined,
    accessibilityActions: grouped ? a11yActions : undefined,
    onAccessibilityAction: grouped ? onA11yAction : undefined,
    style,
  };

  if (all.length === 0 || !enabled) {
    return <View {...container}>{children}</View>;
  }

  return (
    <View {...container}>
      <ReanimatedSwipeable
        ref={ref}
        friction={1}
        overshootFriction={8}
        leftThreshold={ACTION_WIDTH / 2}
        rightThreshold={ACTION_WIDTH / 2}
        containerStyle={{ borderRadius: radius }}
        onSwipeableWillOpen={() => {
          haptic.select();
          if (openRow && openRow !== ref.current) openRow.close();
          openRow = ref.current;
        }}
        onSwipeableClose={() => {
          if (openRow === ref.current) openRow = null;
        }}
        renderLeftActions={
          left.length > 0
            ? (progress, _translation, methods) => (
                <ActionPanel actions={left} progress={progress} methods={methods} />
              )
            : undefined
        }
        renderRightActions={
          right.length > 0
            ? (progress, _translation, methods) => (
                <ActionPanel actions={right} progress={progress} methods={methods} />
              )
            : undefined
        }
      >
        {children}
      </ReanimatedSwipeable>
    </View>
  );
}
