import { ActivityIndicator, Text, View } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import type { CoachAction, CoachActionKind } from "../../lib/coachStream";
import { haptic } from "../../lib/haptics";
import { Check, ReceiptText, Repeat, Target, Wallet, type LucideIcon } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { Glass, GlassButton } from "../glass";
import { Tap } from "../Tap";
import type { ActionRun } from "./useCoachChat";

/** Where each kind of action lands, for the "Open" link once it is done. */
export const ACTION_ROUTES: Record<CoachActionKind, { icon: LucideIcon; route: string; place: string }> = {
  set_budget: { icon: Wallet, route: "/budgets", place: "Budgets" },
  create_goal: { icon: Target, route: "/more/goals", place: "Goals" },
  add_recurring: { icon: Repeat, route: "/more/recurring", place: "Recurring" },
  add_expense: { icon: ReceiptText, route: "/expenses", place: "Expenses" },
};

/**
 * Something the coach offers to do: what it is, the details, and Confirm /
 * Dismiss. Nothing is saved until Confirm.
 */
export function ActionCard({
  action,
  run,
  onConfirm,
  onDismiss,
  onOpen,
}: {
  action: CoachAction;
  run?: ActionRun;
  onConfirm: () => void;
  onDismiss: () => void;
  /** Opens the screen the action changed. */
  onOpen?: (route: string) => void;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const kind = ACTION_ROUTES[action.kind];
  const Icon = kind.icon;
  const running = run?.phase === "running";
  const done = action.status === "done";
  const dismissed = action.status === "dismissed";

  return (
    <Animated.View entering={reduce ? undefined : FadeIn.duration(220)} style={{ width: "100%" }}>
      <Glass
        radius={theme.radius.md}
        tint={done ? `${theme.accent.mint}1a` : dismissed ? undefined : `${theme.accent.violet}14`}
        style={{
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 10,
          borderWidth: 1,
          borderColor: done ? `${theme.accent.mint}55` : dismissed ? "transparent" : `${theme.accent.violet}44`,
          opacity: dismissed ? 0.75 : 1,
        }}
      >
        <View
          accessible
          accessibilityLabel={[action.title, ...action.lines, done ? "Done" : dismissed ? "Dismissed" : ""]
            .filter(Boolean)
            .join(". ")}
          style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: `${theme.accent.violet}26`,
            }}
          >
            <Icon size={18} color={theme.accent.violet} strokeWidth={2.25} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={{
                color: dismissed ? theme.ink.muted : theme.ink.primary,
                fontSize: 15,
                fontWeight: "700",
                textDecorationLine: dismissed ? "line-through" : "none",
              }}
            >
              {action.title}
            </Text>
            {action.lines.map((l, i) => (
              <Text key={i} style={{ color: theme.ink.secondary, fontSize: 13, lineHeight: 18, marginTop: i === 0 ? 3 : 1 }}>
                {l}
              </Text>
            ))}
          </View>
        </View>

        {done ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Check size={16} color={theme.money.owed} strokeWidth={2.75} />
              <Text style={{ color: theme.money.owed, fontSize: 13, fontWeight: "700" }}>Done</Text>
            </View>
            {onOpen ? (
              <Tap
                accessibilityRole="button"
                accessibilityLabel={`Open ${kind.place}`}
                hitSlop={{ top: 10, bottom: 10, left: 12, right: 8 }}
                onPress={() => {
                  haptic.select();
                  onOpen(kind.route);
                }}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 28, justifyContent: "center" })}
              >
                <Text style={{ color: theme.accent.violet, fontSize: 13, fontWeight: "700" }}>Open {kind.place}</Text>
              </Tap>
            ) : null}
          </View>
        ) : dismissed ? null : (
          <>
            {run?.phase === "error" ? (
              <Text accessibilityLiveRegion="polite" style={{ color: theme.money.owe, fontSize: 13, lineHeight: 18 }}>
                {run.message}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <GlassButton
                prominent
                label={running ? undefined : "Confirm"}
                icon={running ? <ActivityIndicator color={theme.ink.onAccent} /> : undefined}
                accessibilityLabel={running ? "Saving" : `Confirm: ${action.title}`}
                disabled={running}
                onPress={onConfirm}
                style={{ flex: 1 }}
              />
              <GlassButton
                label="Dismiss"
                accessibilityLabel={`Dismiss: ${action.title}`}
                disabled={running}
                onPress={onDismiss}
              />
            </View>
          </>
        )}
      </Glass>
    </Animated.View>
  );
}
