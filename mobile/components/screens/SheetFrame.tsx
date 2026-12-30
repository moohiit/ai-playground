import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "../../lib/haptics";
import type { LucideIcon } from "../../lib/icons";
import { theme, useTheme } from "../../lib/theme";
import { Glass } from "../glass";

const RADIUS = 30;

/**
 * A glass bottom sheet: grabber, title, Close, then the content (scrolling
 * when it is taller than the screen). The backdrop closes it and is its own
 * screen-reader element, so the sheet's fields stay reachable one by one.
 */
export function SheetFrame({
  visible,
  title,
  subtitle,
  onClose,
  children,
  scroll = true,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Off when the content scrolls itself or is a fixed size. */
  scroll?: boolean;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const body = { gap: 12, paddingHorizontal: 20, paddingBottom: 8 } as const;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduce ? "fade" : "slide"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
          />
          {/* The bottom corners sit below the screen edge, so only the top is rounded.
              The pane follows the phone's scheme: it was always dark, which put the
              light theme's near-black title on a near-black sheet. */}
          <Glass
            radius={RADIUS}
            tint={theme.glass.sheet}
            style={{
              maxHeight: "92%",
              marginBottom: -RADIUS,
              paddingBottom: RADIUS + Math.max(insets.bottom, 12),
            }}
          >
            <View style={{ flexShrink: 1 }}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  alignSelf: "center",
                  width: 38,
                  height: 5,
                  borderRadius: 3,
                  marginTop: 8,
                  backgroundColor:
                    theme.scheme === "light" ? "rgba(20,22,50,0.18)" : "rgba(255,255,255,0.22)",
                }}
              />
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingLeft: 20,
                  paddingRight: 8,
                  paddingTop: 6,
                  paddingBottom: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    accessibilityRole="header"
                    numberOfLines={2}
                    style={{ color: theme.ink.primary, fontSize: 18, fontWeight: "800" }}
                  >
                    {title}
                  </Text>
                  {subtitle ? (
                    <Text style={{ color: theme.ink.secondary, fontSize: 12, marginTop: 2 }}>
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  onPress={() => {
                    haptic.select();
                    onClose();
                  }}
                  style={{ minWidth: 64, minHeight: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ color: theme.ink.secondary, fontSize: 14, fontWeight: "600" }}>
                    Close
                  </Text>
                </Pressable>
              </View>
              {scroll ? (
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  style={{ flexGrow: 0, flexShrink: 1 }}
                  contentContainerStyle={body}
                >
                  {children}
                </ScrollView>
              ) : (
                <View style={body}>{children}</View>
              )}
            </View>
          </Glass>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A labelled group inside a sheet. */
export function SheetField({
  label,
  hint,
  right,
  children,
}: {
  label: string;
  hint?: string;
  /** e.g. a "Clear" link beside the label. */
  right?: ReactNode;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text
          style={{
            color: theme.ink.muted,
            fontSize: 11,
            fontWeight: "700",
            letterSpacing: 0.9,
            textTransform: "uppercase",
          }}
        >
          {label}
        </Text>
        {right}
      </View>
      {children}
      {hint ? <Text style={{ color: theme.ink.muted, fontSize: 11, lineHeight: 15 }}>{hint}</Text> : null}
    </View>
  );
}

/** The small "Clear" link used beside optional date fields. */
export function ClearLink({ onPress, label = "Clear" }: { onPress: () => void; label?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }}
    >
      <Text style={{ color: theme.accent.violet, fontSize: 12, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

/** A tappable glass field that shows a value, e.g. a date that opens a picker. */
export function PickerField({
  value,
  placeholder,
  onPress,
  accessibilityLabel,
  icon: Icon,
}: {
  value: string;
  placeholder: string;
  onPress: () => void;
  accessibilityLabel?: string;
  /** A decorative Lucide icon before the value, e.g. a calendar. */
  icon?: LucideIcon;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: value || placeholder }}
      onPress={() => {
        haptic.select();
        onPress();
      }}
    >
      <Glass
        radius={theme.radius.sm}
        style={[
          { minHeight: 48, paddingHorizontal: 16, justifyContent: "center" },
          Icon ? { flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 10 } : null,
        ]}
      >
        {Icon ? <Icon size={16} color={value ? theme.ink.secondary : theme.ink.muted} strokeWidth={2} /> : null}
        <Text style={{ color: value ? theme.ink.primary : theme.ink.muted, fontSize: 15 }}>
          {value || placeholder}
        </Text>
      </Glass>
    </Pressable>
  );
}

/** Class names for a glass text field, shared so every sheet's inputs match. */
export const FIELD_CLASS =
  "rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-base text-zinc-100";
