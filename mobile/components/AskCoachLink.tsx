import { useCallback } from "react";
import { Text, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { haptic } from "../lib/haptics";
import { Sparkles } from "../lib/icons";
import { useTheme } from "../lib/theme";
import { Tap } from "./Tap";

/** What the shortcut on a budget that is close to its limit, or past it, asks. */
export function budgetQuestion(name: string, status: "warn" | "over"): string {
  return status === "over"
    ? `Why am I over my ${name} budget this month?`
    : `Will I stay within my ${name} budget this month?`;
}

/** What the shortcut on a group screen asks. */
export function groupQuestion(groupName: string): string {
  return `Summarise ${groupName}: who paid what and who owes whom`;
}

/**
 * Opens the coach with a question in the box, ready to check and send: the
 * same hand-over as the weekly check-in card (components/home/CheckinCard.tsx).
 */
export function useAskCoach(): (question: string) => void {
  const router = useRouter();
  return useCallback(
    (question: string) => {
      haptic.select();
      router.push({ pathname: "/more/coach", params: { q: question } });
    },
    [router]
  );
}

/** A small, quiet "Ask coach" text link. */
export function AskCoachLink({
  question,
  label = "Ask coach",
  accessibilityLabel,
  style,
}: {
  question: string;
  label?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const ask = useAskCoach();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint="Opens the coach with the question ready to send"
      onPress={() => ask(question)}
      // The link is about 20pt tall; the slop brings the target to 44.
      hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
      style={({ pressed }) => [
        {
          alignSelf: "flex-start",
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          opacity: pressed ? 0.6 : 1,
        },
        style,
      ]}
    >
      <Sparkles size={14} color={t.accent.violet} strokeWidth={2.25} />
      <Text style={{ color: t.accent.violet, fontSize: 13, fontWeight: "700" }}>{label}</Text>
    </Tap>
  );
}
