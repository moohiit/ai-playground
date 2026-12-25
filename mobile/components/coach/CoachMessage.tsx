import { useEffect } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import type { CoachAction } from "../../lib/coachStream";
import { haptic } from "../../lib/haptics";
import { Sparkles } from "../../lib/icons";
import { useTheme } from "../../lib/theme";
import { Glass } from "../glass";
import { Tap } from "../Tap";
import { BRAND_GRADIENT } from "../ui";
import { ActionCard } from "./ActionCard";
import { CoachCards } from "./CoachCards";
import type { ActionRun, CoachMessage as Msg } from "./useCoachChat";

/**
 * One turn of the conversation. A reply that hasn't started shows the
 * coach's status with a light sweeping across it; then the text streams in,
 * and cards, action cards and follow-ups sit underneath.
 */
export function CoachMessage({
  message,
  latest,
  busy,
  actionRuns,
  onConfirm,
  onDismiss,
  onOpen,
  onFollowup,
}: {
  message: Msg;
  /** The newest assistant reply: only it offers follow-ups. */
  latest: boolean;
  busy: boolean;
  actionRuns: Record<string, ActionRun>;
  onConfirm: (action: CoachAction) => void;
  onDismiss: (action: CoachAction) => void;
  onOpen: (route: string) => void;
  onFollowup: (text: string) => void;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();

  if (message.role === "user") {
    return (
      <Animated.View entering={reduce ? undefined : FadeInDown.duration(260)} style={{ alignItems: "flex-end" }}>
        <View style={{ maxWidth: "85%", borderRadius: 20, borderBottomRightRadius: 6, overflow: "hidden" }}>
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Text
            accessibilityLabel={`You: ${message.content}`}
            style={{ color: "#fff", fontSize: 15, lineHeight: 21, paddingHorizontal: 14, paddingVertical: 10 }}
          >
            {message.content}
          </Text>
        </View>
      </Animated.View>
    );
  }

  const waiting = message.streaming && !message.content;
  const cards = message.cards ?? [];
  const actions = message.actions ?? [];
  const followups = latest && !busy ? message.followups ?? [] : [];

  return (
    <Animated.View
      entering={reduce ? undefined : FadeInDown.duration(260)}
      style={{ alignItems: "flex-start", gap: 8 }}
    >
      {waiting ? (
        <StatusLine text={message.status} />
      ) : (
        <Glass radius={20} style={{ maxWidth: "88%", borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
          <Text
            // Read as one piece; the finished reply is announced once by the screen.
            accessibilityLabel={`Coach: ${message.content}${message.stopped ? ". Stopped" : ""}`}
            style={{ color: theme.ink.primary, fontSize: 15, lineHeight: 21 }}
          >
            {message.content}
            {message.streaming ? <Text style={{ color: theme.accent.violet }}> ▍</Text> : null}
          </Text>
          {message.stopped ? (
            <Text style={{ color: theme.ink.muted, fontSize: 11, marginTop: 4 }}>Stopped</Text>
          ) : null}
        </Glass>
      )}

      {cards.length > 0 || actions.length > 0 ? (
        <View style={{ width: "92%", gap: 8 }}>
          <CoachCards cards={cards} />
          {actions.map((a) => (
            <ActionCard
              key={a.id}
              action={a}
              run={actionRuns[a.id]}
              onConfirm={() => onConfirm(a)}
              onDismiss={() => onDismiss(a)}
              onOpen={onOpen}
            />
          ))}
        </View>
      ) : null}

      {followups.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
          {followups.map((f, i) => (
            <Tap
              key={`${i}-${f}`}
              accessibilityRole="button"
              accessibilityLabel={`Ask: ${f}`}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => {
                haptic.select();
                onFollowup(f);
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1, maxWidth: "100%" })}
            >
              <Glass
                radius={theme.radius.pill}
                variant="clear"
                tint={`${theme.accent.violet}1c`}
                style={{
                  minHeight: 36,
                  justifyContent: "center",
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderWidth: 1,
                  borderColor: `${theme.accent.violet}40`,
                }}
              >
                <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>{f}</Text>
              </Glass>
            </Tap>
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}

/** "Looking at your expenses…" with a soft light sweeping across; still under reduced motion. */
function StatusLine({ text }: { text?: string }) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const width = useSharedValue(0);
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    t.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1, false);
    return () => cancelAnimation(t);
  }, [reduce, t]);

  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -width.value + t.value * width.value * 2 }],
  }));

  const label = text || "Thinking…";
  const shine = theme.scheme === "light" ? "rgba(139,92,246,0.18)" : "rgba(255,255,255,0.16)";

  return (
    <Glass
      radius={20}
      style={{ maxWidth: "88%", borderBottomLeftRadius: 6 }}
    >
      <View
        accessible
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        onLayout={(e: LayoutChangeEvent) => {
          width.value = e.nativeEvent.layout.width;
        }}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12 }}
      >
        <Sparkles size={14} color={theme.accent.violet} strokeWidth={2.25} />
        <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.secondary, fontSize: 14 }}>
          {label}
        </Text>
        {reduce ? null : (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, sweep]}>
            <LinearGradient
              colors={["rgba(255,255,255,0)", shine, "rgba(255,255,255,0)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
      </View>
    </Glass>
  );
}
