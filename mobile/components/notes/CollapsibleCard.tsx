import type { ReactNode } from "react";
import { StyleSheet, Text, View, type TextStyle } from "react-native";
import { haptic } from "../../lib/haptics";
import { ChevronDown, ChevronUp } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { Glass } from "../glass";
import { Tap } from "../Tap";

// Same look as SectionLabel (components/screens/ScreenHeader), so a heading
// inside a card and one above a card read as the same thing.
const LABEL: TextStyle = {
  fontSize: 11,
  fontWeight: "700",
  letterSpacing: 1,
  textTransform: "uppercase",
};

/** "Overdue · 2" above a card of rows. `tone` colours it, e.g. for overdue. */
export function SectionHeading({
  label,
  count,
  tone,
}: {
  label: string;
  count: number;
  tone?: string;
}) {
  const theme = useTheme();
  return (
    <View style={{ paddingHorizontal: 4, minHeight: 24, justifyContent: "center" }}>
      <Text
        accessibilityRole="header"
        accessibilityLabel={`${label}, ${count}`}
        style={[LABEL, { color: tone ?? theme.ink.muted }]}
      >
        {`${label} · ${count}`}
      </Text>
    </View>
  );
}

export type CollapsibleAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/**
 * A card that is one row until it is opened: "Settled · 11" with a chevron.
 * Tapping the row shows or hides the rows under it. `action` puts a text
 * button in the header, e.g. "Clear done".
 */
export function CollapsibleCard({
  label,
  count,
  open,
  onToggle,
  action,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  action?: CollapsibleAction;
  children: ReactNode;
}) {
  const theme = useTheme();
  const Chevron = open ? ChevronUp : ChevronDown;
  const chevron = <Chevron size={18} color={theme.ink.muted} strokeWidth={2.25} />;
  const toggle = () => {
    haptic.select();
    onToggle();
  };

  return (
    <Glass radius={theme.radius.lg}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${count}`}
          accessibilityState={{ expanded: open }}
          accessibilityHint={open ? "Hides the list" : "Shows the list"}
          onPress={toggle}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingLeft: 16,
            paddingRight: action ? 8 : 16,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text numberOfLines={1} style={[LABEL, { flex: 1, color: theme.ink.muted }]}>
            {`${label} · ${count}`}
          </Text>
          {action ? null : chevron}
        </Tap>
        {action ? (
          <>
            <Tap
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel ?? action.label}
              accessibilityState={{ disabled: !!action.disabled }}
              disabled={action.disabled}
              onPress={() => {
                haptic.press();
                action.onPress();
              }}
              style={({ pressed }) => ({
                minHeight: 44,
                paddingHorizontal: 10,
                justifyContent: "center",
                opacity: action.disabled ? 0.45 : pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ color: theme.accent.violet, fontSize: 12, fontWeight: "700" }}>
                {action.label}
              </Text>
            </Tap>
            {/* A second way to toggle by touch; screen readers use the label. */}
            <Tap
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              onPress={toggle}
              style={({ pressed }) => ({
                width: 46,
                minHeight: 52,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              {chevron}
            </Tap>
          </>
        ) : null}
      </View>
      {open ? (
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.glass.stroke }}>
          {children}
        </View>
      ) : null}
    </Glass>
  );
}

/** The last row of a long list: "Show all 42". */
export function ShowAllRow({ count, onPress }: { count: number; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`Show all ${count}`}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({
        minHeight: 48,
        alignItems: "center",
        justifyContent: "center",
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.glass.stroke,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: theme.accent.violet, fontSize: 13, fontWeight: "700" }}>
        {`Show all ${count}`}
      </Text>
    </Tap>
  );
}
