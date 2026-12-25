import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useAuth } from "../../../lib/auth";
import { AppBackground, BRAND_GRADIENT, Input } from "../../../components/ui";
import { haptic } from "../../../lib/haptics";
import { theme, useTheme } from "../../../lib/theme";
import {
  ArrowUp,
  ChevronRight,
  Compass,
  Repeat,
  Scissors,
  Sparkles,
  Target,
  type LucideIcon,
} from "../../../lib/icons";
import { Glass } from "../../../components/glass";
import { EmptyState } from "../../../components/EmptyState";
import { HeaderButton, ScreenHeader } from "../../../components/screens/ScreenHeader";

import { Tap } from "../../../components/Tap";
type Msg = { role: "user" | "assistant"; content: string };

const STARTERS: { icon: LucideIcon; text: string }[] = [
  { icon: Compass, text: "Where is most of my money going?" },
  { icon: Scissors, text: "Where can I cut spending?" },
  { icon: Target, text: "Am I on track for my budget?" },
  { icon: Repeat, text: "Which subscriptions should I review?" },
];

export default function CoachScreen() {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const router = useRouter();
  const reduce = useReducedMotion();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // RN 0.88: ScrollView is a function component; its ref is the instance type.
  const scrollRef = useRef<ScrollViewInstance>(null);

  async function send(text: string) {
    const content = text.trim();
    if (!content || sending) return;
    const next = [...messages, { role: "user" as const, content }];
    setMessages(next);
    setInput("");
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reduce }), 50);
    try {
      const res = await authFetch("/api/projects/expense-tracker/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-12) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Coach is unavailable");
      setMessages((m) => [...m, { role: "assistant", content: data.reply }]);
      AccessibilityInfo.announceForAccessibility(`Coach: ${data.reply}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Coach is unavailable";
      setMessages((m) => [...m, { role: "assistant", content: msg }]);
      AccessibilityInfo.announceForAccessibility(msg);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reduce }), 50);
    }
  }

  const canSend = !sending && input.trim().length > 0;

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Coach"
        icon={Sparkles}
        subtitle="Answers from your own numbers"
        onBack={() => router.back()}
        right={
          messages.length > 0 && !sending ? (
            <HeaderButton label="New chat" onPress={() => setMessages([])} />
          ) : undefined
        }
      />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 80 : 0}
      >
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
          {messages.length === 0 ? (
            <View style={{ gap: 10 }}>
              <EmptyState
                icon={Sparkles}
                title="Ask your money coach"
                text="Ask about your spending, budgets or where to save. I only look at your own data."
                tone={theme.accent.violet}
              />
              <Text
                style={{
                  color: theme.ink.muted,
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 0.9,
                  textTransform: "uppercase",
                  paddingHorizontal: 4,
                }}
              >
                Try one of these
              </Text>
              {STARTERS.map((s) => (
                <Tap
                  key={s.text}
                  accessibilityRole="button"
                  accessibilityLabel={`Ask: ${s.text}`}
                  onPress={() => {
                    haptic.select();
                    send(s.text);
                  }}
                  style={({ pressed }) => ({ transform: [{ scale: pressed && !reduce ? 0.98 : 1 }] })}
                >
                  <Glass radius={theme.radius.md} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 52 }}>
                    <s.icon size={18} color={theme.accent.violet} strokeWidth={2} />
                    <Text style={{ flex: 1, color: theme.ink.primary, fontSize: 14 }}>{s.text}</Text>
                    <ChevronRight size={18} color={theme.ink.muted} strokeWidth={2} />
                  </Glass>
                </Tap>
              ))}
            </View>
          ) : (
            messages.map((m, i) => (
              <Animated.View
                key={i}
                entering={reduce ? undefined : FadeInDown.duration(260)}
                style={{ alignItems: m.role === "user" ? "flex-end" : "flex-start" }}
              >
                {m.role === "user" ? (
                  <View style={{ maxWidth: "85%", borderRadius: 20, borderBottomRightRadius: 6, overflow: "hidden" }}>
                    <LinearGradient
                      colors={BRAND_GRADIENT}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <Text
                      accessibilityLabel={`You: ${m.content}`}
                      style={{ color: "#fff", fontSize: 15, lineHeight: 21, paddingHorizontal: 14, paddingVertical: 10 }}
                    >
                      {m.content}
                    </Text>
                  </View>
                ) : (
                  <Glass radius={20} style={{ maxWidth: "88%", borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
                    <Text
                      accessibilityLabel={`Coach: ${m.content}`}
                      style={{ color: theme.ink.primary, fontSize: 15, lineHeight: 21 }}
                    >
                      {m.content}
                    </Text>
                  </Glass>
                )}
              </Animated.View>
            ))
          )}
          {sending && (
            <View style={{ alignItems: "flex-start" }}>
              <Glass radius={20} style={{ borderBottomLeftRadius: 6, paddingHorizontal: 16, paddingVertical: 14 }}>
                <TypingDots />
              </Glass>
            </View>
          )}
        </ScrollView>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
          <Glass native radius={theme.radius.pill} style={{ flex: 1, minHeight: 46, paddingHorizontal: 16, justifyContent: "center" }}>
            <Input
              value={input}
              onChangeText={setInput}
              onSubmitEditing={() => send(input)}
              placeholder="Ask your coach…"
              accessibilityLabel="Message to coach"
              editable={!sending}
              returnKeyType="send"
              className="py-2.5 text-[15px] text-zinc-100"
            />
          </Glass>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            onPress={() => {
              haptic.press();
              send(input);
            }}
            disabled={!canSend}
            style={{ width: 46, height: 46, borderRadius: 23, overflow: "hidden", opacity: canSend ? 1 : 0.45 }}
          >
            <LinearGradient
              colors={BRAND_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
            >
              <ArrowUp size={20} color={theme.ink.onAccent} strokeWidth={2.75} />
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Three dots that pulse in turn while the coach writes; still under reduced motion. */
function TypingDots() {
  return (
    <View
      accessible
      accessibilityLabel="Coach is thinking"
      accessibilityLiveRegion="polite"
      style={{ flexDirection: "row", gap: 6, alignItems: "center", height: 10 }}
    >
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 160} />
      ))}
    </View>
  );
}

function Dot({ delay }: { delay: number }) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    t.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 320, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 320, easing: Easing.in(Easing.quad) })
        ),
        -1,
        false
      )
    );
    return () => cancelAnimation(t);
  }, [reduce, delay, t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.35 + 0.65 * t.value,
    transform: [{ translateY: -3 * t.value }],
  }));
  return (
    <Animated.View
      style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.ink.secondary }, style]}
    />
  );
}
